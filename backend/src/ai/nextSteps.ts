import { z } from "zod";
import type { SkillAreaAnalysis } from "../services/gapAnalysis";
import { AiError } from "./errors";
import { findVerdictViolations, sharedRules } from "./guardrails";
import type { StructuredModel } from "./model";

// The three next steps of the readiness summary (Journey 3, BR-8). Generated from the
// skill-gap analysis after all three simulations, never per submission.
// BR-8: exactly three; each tied to a specific gap or blind spot, with a concrete
// outcome ("You're done when...") and a time estimate. If fewer than three gaps exist,
// the remaining steps are "stretch" steps that build on strengths.

export type NextStepKind = "gap" | "blind_spot" | "stretch";

export type GeneratedNextStep = {
  skillArea: string;
  kind: NextStepKind;
  action: string;
  outcome: string;
  timeEstimate: string;
  resource: string | null;
};

export function buildNextStepsSchema(skillAreaNames: string[]) {
  return z.object({
    next_steps: z
      .array(
        z.object({
          skill_area: z.enum(skillAreaNames as [string, ...string[]]),
          kind: z.enum(["gap", "blind_spot", "stretch"]),
          action: z.string().describe("Short title of the step, e.g. 'Handle async UI states'."),
          outcome: z.string().describe("Concrete finish line, starting with \"You're done when\"."),
          time_estimate: z.string().describe("Realistic effort, e.g. 'About 3-4 hours'."),
          resource: z
            .string()
            .nullable()
            .describe("A suggested type of resource or practice (no invented URLs), or null."),
        }),
      )
      .describe("Exactly three next steps, most important first."),
  });
}

export const nextStepsInstructions = `
${sharedRules}

Task: write exactly THREE personalised next steps for a student's career readiness summary, based on their skill-gap analysis.

Each skill area has a status:
- "gap": demonstrated level below "Meets junior expectations";
- "blind_spot": the student rated themselves at least two levels higher than their work showed (also a gap);
- "strength": demonstrated level at "Meets junior expectations" or above;
- "not_assessed": no evidence. Never write a step for a not-assessed area.

Rules for the three steps:
- Steps of kind "gap" or "blind_spot" must target a skill area with exactly that status. Prefer blind spots and the lowest levels first.
- If there are at least three gap or blind-spot areas, all three steps target three different ones.
- If there are fewer than three, write one step for each of them, and make the remaining steps kind "stretch" on strength areas.
- action: a short, specific title. outcome: must start with "You're done when" and describe something the student can check themselves.
- time_estimate: a realistic duration with a unit (for example "About 3-4 hours").
- resource: a kind of resource or practice; never invent links. Use null if nothing fits.
Base every step on the evidence given. Do not mention scores, readiness for a job or hiring.
`.trim();

/** Checks three steps against BR-8 and the gap analysis. Returns problems (empty = valid). */
export function checkNextSteps(analysis: SkillAreaAnalysis[], steps: GeneratedNextStep[]): string[] {
  const problems: string[] = [];
  if (steps.length !== 3) problems.push(`expected exactly 3 next steps, got ${steps.length}`);

  const statusOf = new Map(analysis.map((a) => [a.name, a.status]));
  const gapAreas = analysis.filter((a) => a.status === "gap" || a.status === "blind_spot");
  const strengths = analysis.filter((a) => a.status === "strength");

  for (const step of steps) {
    const status = statusOf.get(step.skillArea);
    if (!status) problems.push(`unknown skill area "${step.skillArea}"`);
    else if (step.kind === "stretch" && status !== "strength") problems.push(`stretch step on non-strength "${step.skillArea}"`);
    else if (step.kind !== "stretch" && status !== step.kind) problems.push(`${step.kind} step on ${status} area "${step.skillArea}"`);

    if (!/^you['’]re done when\b/i.test(step.outcome.trim())) problems.push(`outcome must start with "You're done when"`);
    if (!/\d/.test(step.timeEstimate) || !/(minute|hour|day|week)/i.test(step.timeEstimate)) {
      problems.push(`time estimate needs a number and a unit ("${step.timeEstimate}")`);
    }
    if (!step.action.trim()) problems.push("empty action");
  }

  // Coverage of gaps (BR-8): one step per gap area when there are fewer than three,
  // otherwise three different gap areas. Remaining steps are stretch steps when strengths exist.
  const required = Math.min(3, gapAreas.length);
  const coveredGapAreas = new Set(steps.filter((s) => s.kind !== "stretch").map((s) => s.skillArea));
  if (coveredGapAreas.size < required) problems.push(`steps must cover ${required} different gap or blind-spot areas`);
  const stretchCount = steps.filter((s) => s.kind === "stretch").length;
  if (gapAreas.length >= 3 && stretchCount > 0) problems.push("no stretch steps while three or more gaps exist");
  if (gapAreas.length < 3 && strengths.length > 0 && stretchCount !== 3 - gapAreas.length) {
    problems.push(`expected ${3 - gapAreas.length} stretch step(s)`);
  }

  const violations = findVerdictViolations(steps.flatMap((s) => [s.action, s.outcome, s.resource ?? ""]));
  if (violations.length) problems.push(`forbidden content (${violations.join(", ")})`);
  return problems;
}

/** Generates and validates exactly three next steps (one retry on rule breaks). */
export async function generateNextSteps(model: StructuredModel, analysis: SkillAreaAnalysis[]): Promise<GeneratedNextStep[]> {
  const assessed = analysis.filter((a) => a.status !== "not_assessed");
  if (assessed.length === 0) throw new AiError("prerequisites_missing", "no assessed skill areas");

  const schema = buildNextStepsSchema(assessed.map((a) => a.name));
  let problems: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const payload = {
      skill_gap_analysis: analysis.map((a) => ({
        skill_area: a.name,
        status: a.status,
        self_rating_1_to_4: a.selfRating,
        demonstrated_level_0_to_3: a.demonstratedLevel,
        feedback_evidence: a.evidence,
      })),
      ...(problems.length ? { note_from_system: `Your previous answer was rejected: ${problems.join("; ")}. Follow every rule.` } : {}),
    };
    const answer = await model.generate({
      name: "skillmirror_next_steps",
      schema,
      instructions: nextStepsInstructions,
      input: JSON.stringify(payload, null, 2),
    });
    const steps: GeneratedNextStep[] = answer.next_steps.map((s) => ({
      skillArea: s.skill_area,
      kind: s.kind,
      action: s.action.trim(),
      outcome: s.outcome.trim(),
      timeEstimate: s.time_estimate.trim(),
      resource: s.resource?.trim() || null,
    }));
    problems = checkNextSteps(analysis, steps);
    if (problems.length === 0) return steps;
  }
  throw new AiError("invalid_output", problems.join("; "));
}
