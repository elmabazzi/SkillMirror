import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { eq } from "drizzle-orm";
import { AiError } from "../ai/errors";
import { checkNextSteps, type GeneratedNextStep } from "../ai/nextSteps";
import { nextSteps, readinessSummaries } from "../db/schema";
import { addSubmission, createTestDb, FakeModel, item, seedTestContent } from "../test/helpers";
import { evaluateSubmission } from "./evaluation";
import { buildGapAnalysis, classifySkillArea, type SkillAreaAnalysis } from "./gapAnalysis";
import { generateNextStepsForSummary } from "./nextSteps";

const isAiError = (code: string) => (e: unknown) => e instanceof AiError && e.code === code;
const codeFiles = [{ path: "TEST_ONLY/x.ts", content: "TEST ONLY" }];

describe("classifySkillArea (rules-and-flows §6)", () => {
  const cases: [number | null, number[], number | null, string][] = [
    [3, [], null, "not_assessed"],
    [2, [2, 3], 2, "strength"],
    [2, [1, 2], 1, "gap"], // average 1.5 rounded down
    [4, [1], 1, "blind_spot"], // self 4 -> 3 on the 0-3 scale, 2+ above 1
    [3, [1], 1, "gap"], // self 3 -> 2, only 1 above
    [4, [2], 2, "strength"],
    [null, [0], 0, "gap"],
  ];
  for (const [self, levels, demonstrated, status] of cases) {
    it(`self ${self}, levels [${levels}] -> ${status}`, () => {
      assert.deepEqual(classifySkillArea(self, levels), { demonstratedLevel: demonstrated, status });
    });
  }
});

const area = (name: string, status: SkillAreaAnalysis["status"]): SkillAreaAnalysis => ({
  skillAreaId: 0, name, selfRating: null, demonstratedLevel: status === "strength" ? 2 : 1, status, evidence: [],
});
const step = (skillArea: string, kind: GeneratedNextStep["kind"], extra: Partial<GeneratedNextStep> = {}): GeneratedNextStep => ({
  skillArea, kind, action: "TEST ONLY action", outcome: "You're done when TEST ONLY.", timeEstimate: "About 2 hours", resource: null, ...extra,
});

describe("checkNextSteps (BR-8)", () => {
  const analysis = [area("A", "gap"), area("B", "blind_spot"), area("C", "strength"), area("D", "not_assessed")];

  it("accepts one step per gap plus stretch steps on strengths", () => {
    assert.deepEqual(checkNextSteps(analysis, [step("B", "blind_spot"), step("A", "gap"), step("C", "stretch")]), []);
  });
  it("requires exactly three steps", () => {
    assert.match(checkNextSteps(analysis, [step("B", "blind_spot"), step("A", "gap")]).join(), /exactly 3/);
  });
  it("rejects steps on not-assessed areas and mismatched kinds", () => {
    const problems = checkNextSteps(analysis, [step("D", "gap"), step("A", "stretch"), step("B", "blind_spot")]).join();
    assert.match(problems, /gap step on not_assessed/);
    assert.match(problems, /stretch step on non-strength/);
  });
  it("requires a 'You're done when' outcome and a time estimate with a unit", () => {
    const problems = checkNextSteps(analysis, [step("B", "blind_spot", { outcome: "Practise more." }), step("A", "gap", { timeEstimate: "soon" }), step("C", "stretch")]).join();
    assert.match(problems, /You're done when/);
    assert.match(problems, /time estimate/);
  });
  it("forbids stretch steps while three or more gaps exist", () => {
    const many = [area("A", "gap"), area("B", "gap"), area("E", "blind_spot"), area("C", "strength")];
    assert.match(checkNextSteps(many, [step("A", "gap"), step("B", "gap"), step("C", "stretch")]).join(), /no stretch/);
  });
  it("rejects verdict language", () => {
    assert.match(checkNextSteps(analysis, [step("B", "blind_spot", { action: "Become job-ready" }), step("A", "gap"), step("C", "stretch")]).join(), /forbidden/);
  });
});

/** Seeds TEST-ONLY data with all three simulations evaluated, plus a readiness summary. */
async function evaluatedStudent() {
  const db = createTestDb();
  const seed = seedTestContent(db);
  const run = async (sim: "S1" | "S2" | "S3", answer: unknown, attempt = 1) => {
    const s = addSubmission(db, seed, sim, attempt);
    await evaluateSubmission(db, new FakeModel(answer), { submissionId: s.id, codeFiles, random: () => 1 });
  };
  await run("S1", { criteria: [item("HT-1", 3), item("A-1", 1)] });
  await run("S2", { criteria: [item("A-2", 0)] });
  await run("S3", { criteria: [item("S-1", 0)] });
  await run("S3", { criteria: [item("S-1", 1)] }, 2); // BR-5: the latest attempt counts
  const summary = db.insert(readinessSummaries).values({ userId: seed.user.id, careerPathId: seed.careerPath.id }).returning().get();
  return { db, seed, summary };
}

describe("buildGapAnalysis", () => {
  it("uses the latest evaluated attempt and the snapshot self-ratings", async () => {
    const { db, seed } = await evaluatedStudent();
    const byName = Object.fromEntries(buildGapAnalysis(db, seed.user.id, seed.careerPath.id).map((a) => [a.name, a]));
    assert.equal(byName["HTML & semantics"]!.status, "strength"); // HT-1 level 3
    assert.equal(byName["Accessibility"]!.status, "blind_spot"); // levels 1,0 -> 0; self 4 -> 3
    assert.equal(byName["Working with data & UI states"]!.demonstratedLevel, 1); // attempt 2 (level 1), not attempt 1 (level 0)
  });

  it("requires all simulations to be evaluated (BR-7)", () => {
    const db = createTestDb();
    const seed = seedTestContent(db);
    assert.throws(() => buildGapAnalysis(db, seed.user.id, seed.careerPath.id), isAiError("prerequisites_missing"));
  });
});

describe("generateNextStepsForSummary", () => {
  const valid = {
    next_steps: [
      { skill_area: "Accessibility", kind: "blind_spot", action: "TEST ONLY keyboard practice", outcome: "You're done when TEST ONLY.", time_estimate: "About 3 hours", resource: null },
      { skill_area: "Working with data & UI states", kind: "gap", action: "TEST ONLY async states", outcome: "You're done when TEST ONLY.", time_estimate: "About 4 hours", resource: "TEST ONLY practice idea" },
      { skill_area: "HTML & semantics", kind: "stretch", action: "TEST ONLY stretch", outcome: "You're done when TEST ONLY.", time_estimate: "About 2 hours", resource: null },
    ],
  };

  it("saves exactly three steps with positions 1, 2 and 3", async () => {
    const { db, summary } = await evaluatedStudent();
    const saved = await generateNextStepsForSummary(db, new FakeModel(valid), summary.id);
    assert.deepEqual(saved.map((s) => s.position), [1, 2, 3]);
    const rows = db.select().from(nextSteps).where(eq(nextSteps.summaryId, summary.id)).all();
    assert.equal(rows.length, 3);
  });

  it("replaces earlier steps in one transaction when regenerated", async () => {
    const { db, summary } = await evaluatedStudent();
    await generateNextStepsForSummary(db, new FakeModel(valid), summary.id);
    await generateNextStepsForSummary(db, new FakeModel(valid), summary.id);
    assert.equal(db.select().from(nextSteps).all().length, 3);
  });

  it("keeps the previous three steps when the new answer is invalid", async () => {
    const { db, summary } = await evaluatedStudent();
    await generateNextStepsForSummary(db, new FakeModel(valid), summary.id);
    const two = { next_steps: valid.next_steps.slice(0, 2) };
    await assert.rejects(generateNextStepsForSummary(db, new FakeModel(two, two), summary.id), isAiError("invalid_output"));
    assert.equal(db.select().from(nextSteps).all().length, 3);
  });

  it("refuses to run before all simulations are evaluated (BR-7)", async () => {
    const db = createTestDb();
    const seed = seedTestContent(db);
    const summary = db.insert(readinessSummaries).values({ userId: seed.user.id, careerPathId: seed.careerPath.id }).returning().get();
    const model = new FakeModel();
    await assert.rejects(generateNextStepsForSummary(db, model, summary.id), isAiError("prerequisites_missing"));
    assert.equal(model.requests.length, 0);
  });
});
