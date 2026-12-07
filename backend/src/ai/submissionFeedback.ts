import { z } from "zod";
import type { LevelDescriptors } from "../db/schema";
import { AiError } from "./errors";
import { findVerdictViolations, sharedRules } from "./guardrails";
import { PLACEHOLDER_FEEDBACK_LABEL } from "./placeholderLabel";
import type { StructuredModel } from "./model";

// Per-submission feedback (Journey 2): one level, evidence and suggestion for each
// criterion of the published rubric of the exact simulation version (BR-3).
// There is no overall score, ranking or readiness verdict (BR-4), and no next steps:
// the three next steps belong to the readiness summary (BR-8, see nextSteps.ts).

export const rubricLevels = ["Not yet demonstrated", "Developing", "Meets junior expectations", "Strong"] as const;

export type RubricCriterionForAi = {
  code: string; // e.g. "A-2"
  name: string;
  skillArea: string;
  levelDescriptors: LevelDescriptors;
};

export type CodeFile = { path: string; content: string };

export type SubmissionForAi = {
  simulation: { code: string; title: string; brief: string; requiredDeliverables: string[] };
  rubric: RubricCriterionForAi[];
  writtenDeliverables: Record<string, string>;
  codeFiles: CodeFile[];
  aiUse: { used: boolean; description: string | null };
};

export type CriterionFeedback = {
  criterionCode: string;
  level: 0 | 1 | 2 | 3;
  evidence: string;
  suggestion: string;
  confidence: "high" | "low";
};

/** Size limits keep requests predictable in cost and protect against oversized input. */
export const submissionLimits = {
  maxCodeFiles: 40,
  maxFileChars: 30_000,
  maxTotalChars: 120_000,
  maxDeliverableChars: 10_000,
  maxPathLength: 200,
} as const;

const inputSchema = z.object({
  simulation: z.object({
    code: z.string().min(1),
    title: z.string().min(1),
    brief: z.string().trim().min(1, "brief is empty"),
    requiredDeliverables: z.array(z.string().min(1)),
  }),
  rubric: z
    .array(
      z.object({
        code: z.string().min(1),
        name: z.string().min(1),
        skillArea: z.string().min(1),
        levelDescriptors: z.object({
          notYetDemonstrated: z.string().trim().min(1),
          developing: z.string().trim().min(1),
          meets: z.string().trim().min(1),
          strong: z.string().trim().min(1),
        }),
      }),
    )
    .min(1, "rubric has no criteria"),
  writtenDeliverables: z.record(z.string(), z.string().max(submissionLimits.maxDeliverableChars)),
  codeFiles: z
    .array(
      z.object({
        path: z
          .string()
          .min(1)
          .max(submissionLimits.maxPathLength)
          .regex(/^[^\0\r\n]+$/, "invalid file path"),
        content: z.string().max(submissionLimits.maxFileChars),
      }),
    )
    .max(submissionLimits.maxCodeFiles),
  aiUse: z.object({ used: z.boolean(), description: z.string().nullable() }),
});

/** Checks the input before anything is sent to the model. Throws AiError("invalid_input"). */
export function validateSubmissionInput(input: SubmissionForAi): void {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AiError("invalid_input", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  }
  const codes = input.rubric.map((c) => c.code);
  if (new Set(codes).size !== codes.length) throw new AiError("invalid_input", "duplicate rubric criteria");

  const missing = input.simulation.requiredDeliverables.filter((name) => !input.writtenDeliverables[name]?.trim());
  if (missing.length) throw new AiError("invalid_input", `missing deliverables: ${missing.join(", ")}`);

  const total =
    input.codeFiles.reduce((sum, f) => sum + f.content.length, 0) +
    Object.values(input.writtenDeliverables).reduce((sum, text) => sum + text.length, 0);
  if (total > submissionLimits.maxTotalChars) {
    throw new AiError("invalid_input", `submission too large (${total} characters)`);
  }
  if (input.codeFiles.length === 0 && Object.keys(input.writtenDeliverables).length === 0) {
    throw new AiError("invalid_input", "nothing to evaluate");
  }
}

/** Output schema, built per rubric so the model can only name this rubric's criteria. */
export function buildFeedbackSchema(criterionCodes: string[]) {
  return z.object({
    criteria: z
      .array(
        z.object({
          criterion_code: z.enum(criterionCodes as [string, ...string[]]),
          level: z
            .number()
            .int()
            .min(0)
            .max(3)
            .describe("0 = Not yet demonstrated, 1 = Developing, 2 = Meets junior expectations, 3 = Strong"),
          evidence: z
            .string()
            .describe(
              "2-4 sentences: what the submission shows for this criterion, what works well and what is missing. Point to specific files, code or deliverables.",
            ),
          suggestion: z
            .string()
            .describe("One concrete, actionable improvement for this criterion. If the level is Strong, a way to go further."),
          confidence: z
            .enum(["high", "low"])
            .describe("low if the submission does not contain enough evidence to judge this criterion reliably"),
        }),
      )
      .describe("Exactly one item for every rubric criterion, in rubric order."),
  });
}

export const submissionFeedbackInstructions = `
${sharedRules}

Task: evaluate ONE student submission for a SkillMirror job simulation against its published rubric.

For every criterion in "rubric", and only those, return exactly one item:
- level: choose 0-3 using that criterion's own level descriptors (0 Not yet demonstrated, 1 Developing, 2 Meets junior expectations, 3 Strong).
- evidence: what the submission shows for this criterion. Mention what the student did well and what is missing, citing files, code or deliverables.
- suggestion: one concrete next action for this criterion only (a "Try this" tip). If the level is 3, suggest a way to go further.
- confidence: "low" when the submission does not contain enough evidence to judge the criterion reliably, for example when the relevant code is missing or the behaviour can only be checked by running it.

The brief explains the task and its acceptance criteria. Use it only through criteria that refer to it (for example "meets acceptance criteria"); it does not add new criteria.
If the evidence for a criterion is missing, choose level 0, say what is missing, and set confidence to "low".
The AI-use declaration is context only and never lowers a level.
Do not write a summary, an overall judgement or next steps for the whole simulation.
`.trim();

function buildInput(input: SubmissionForAi, previousProblems?: string[]): string {
  // JSON keeps student text clearly separated from the rules (it cannot "close" a section).
  const payload = {
    simulation: {
      code: input.simulation.code,
      title: input.simulation.title,
      brief: input.simulation.brief,
      required_deliverables: input.simulation.requiredDeliverables,
    },
    rubric: input.rubric.map((c) => ({
      criterion_code: c.code,
      criterion: c.name,
      skill_area: c.skillArea,
      level_descriptors: {
        "0 Not yet demonstrated": c.levelDescriptors.notYetDemonstrated,
        "1 Developing": c.levelDescriptors.developing,
        "2 Meets junior expectations": c.levelDescriptors.meets,
        "3 Strong": c.levelDescriptors.strong,
      },
    })),
    student_submission: {
      written_deliverables: input.writtenDeliverables,
      code_files: input.codeFiles,
      ai_use_declaration: input.aiUse.used
        ? { used_ai_tools: true, how: input.aiUse.description }
        : { used_ai_tools: false },
    },
    ...(previousProblems?.length
      ? { note_from_system: `Your previous answer was rejected: ${previousProblems.join("; ")}. Follow every rule.` }
      : {}),
  };
  return JSON.stringify(payload, null, 2);
}

/** Checks the model answer against the rubric and the no-verdict rules. Returns problems (empty = valid). */
export function checkFeedback(rubricCodes: string[], items: CriterionFeedback[] | { criterionCode: string; level: number; evidence: string; suggestion: string }[]): string[] {
  const problems: string[] = [];
  const seen = items.map((i) => i.criterionCode);
  const missing = rubricCodes.filter((code) => !seen.includes(code));
  const extra = seen.filter((code) => !rubricCodes.includes(code));
  const duplicates = seen.filter((code, index) => seen.indexOf(code) !== index);
  if (missing.length) problems.push(`missing criteria ${missing.join(", ")}`);
  if (extra.length) problems.push(`criteria not in the rubric ${extra.join(", ")}`);
  if (duplicates.length) problems.push(`duplicate criteria ${duplicates.join(", ")}`);

  for (const item of items) {
    if (!Number.isInteger(item.level) || item.level < 0 || item.level > 3) {
      problems.push(`level for ${item.criterionCode} must be 0-3`);
    }
    if (!item.evidence.trim() || !item.suggestion.trim()) problems.push(`empty text for ${item.criterionCode}`);
    if (item.evidence.length > 1500 || item.suggestion.length > 800) problems.push(`text too long for ${item.criterionCode}`);
  }

  const violations = findVerdictViolations(items.flatMap((i) => [i.evidence, i.suggestion]));
  if (violations.length) problems.push(`forbidden content (${violations.join(", ")})`);
  return problems;
}

/**
 * The placeholder label must be on every text of the development-only evaluator and on no
 * text of a real model, so feedback responses can tell them apart reliably.
 */
export function checkPlaceholderLabel(model: Pick<StructuredModel, "isPlaceholder">, items: { evidence: string; suggestion: string }[]): string[] {
  const texts = items.flatMap((i) => [i.evidence, i.suggestion]);
  if (model.isPlaceholder) {
    return texts.every((t) => t.startsWith(PLACEHOLDER_FEEDBACK_LABEL)) ? [] : ["placeholder feedback without its label"];
  }
  return texts.some((t) => t.includes(PLACEHOLDER_FEEDBACK_LABEL)) ? ["the placeholder label is reserved for development feedback"] : [];
}

/**
 * Asks the model for rubric-based feedback and validates it. One retry is allowed
 * when the answer breaks a rule; after that, AiError("invalid_output") is thrown
 * and nothing should be saved.
 */
export async function generateSubmissionFeedback(model: StructuredModel, input: SubmissionForAi): Promise<CriterionFeedback[]> {
  validateSubmissionInput(input);
  const rubricCodes = input.rubric.map((c) => c.code);
  const schema = buildFeedbackSchema(rubricCodes);

  let problems: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const answer = await model.generate({
      name: "skillmirror_submission_feedback",
      schema,
      instructions: submissionFeedbackInstructions,
      input: buildInput(input, problems),
    });

    const items = answer.criteria.map((c) => ({
      criterionCode: c.criterion_code,
      level: c.level,
      evidence: c.evidence.trim(),
      suggestion: c.suggestion.trim(),
      confidence: c.confidence,
    }));
    problems = [...checkFeedback(rubricCodes, items), ...checkPlaceholderLabel(model, items)];
    if (problems.length === 0) {
      // Return in rubric order.
      return rubricCodes.map((code) => items.find((i) => i.criterionCode === code)! as CriterionFeedback);
    }
  }
  throw new AiError("invalid_output", problems.join("; "));
}

/** Text stored in feedback_items.comment, following the brand book §8 feedback format. */
export function formatFeedbackComment(item: Pick<CriterionFeedback, "evidence" | "suggestion">): string {
  return `${item.evidence}${TRY_THIS_SEPARATOR}${item.suggestion}`;
}

const TRY_THIS_SEPARATOR = "\n\nTry this: ";

/** The reverse of formatFeedbackComment. A comment without the separator is all evidence. */
export function parseFeedbackComment(comment: string): { evidence: string; tryThis: string | null } {
  const at = comment.lastIndexOf(TRY_THIS_SEPARATOR);
  if (at === -1) return { evidence: comment, tryThis: null };
  return { evidence: comment.slice(0, at), tryThis: comment.slice(at + TRY_THIS_SEPARATOR.length) };
}
