import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { AiError } from "./errors";
import { findVerdictViolations } from "./guardrails";
import type { StructuredModel } from "./model";
import {
  EvaluatorConfigError,
  PLACEHOLDER_FEEDBACK_LABEL,
  PlaceholderEvaluator,
  placeholderFeedback,
  selectEvaluator,
} from "./placeholderEvaluator";
import { buildFeedbackSchema, generateSubmissionFeedback, type SubmissionForAi } from "./submissionFeedback";

const s2Codes = ["A-1", "A-2", "F-1", "HT-1", "J-1", "Q-1", "Q-2", "W-1"];
const dev = { NODE_ENV: "development" } as NodeJS.ProcessEnv;

const realModel: StructuredModel = { generate: async () => assert.fail("the real model must not be called") };

function submission(codeFiles: SubmissionForAi["codeFiles"], deliverables: Record<string, string>): SubmissionForAi {
  return {
    simulation: { code: "S2", title: "TEST ONLY S2", brief: "TEST ONLY brief.", requiredDeliverables: ["bug_notes", "pr_description"] },
    rubric: s2Codes.map((code) => ({
      code,
      name: `TEST ONLY ${code}`,
      skillArea: "TEST ONLY area",
      levelDescriptors: { notYetDemonstrated: "a", developing: "b", meets: "c", strong: "d" },
    })),
    writtenDeliverables: deliverables,
    codeFiles,
    aiUse: { used: false, description: null },
  };
}

const goodFiles = [
  { path: "src/lib/filterProducts.ts", content: "export const norm = (q: string) => q.trim().toLowerCase();" },
  { path: "src/lib/filterProducts.test.ts", content: "test('x', () => {});" },
  { path: "src/components/FilterPanel.tsx", content: '<fieldset><button aria-pressed="true">Outdoor</button><label htmlFor="q">Search</label></fieldset>' },
];
const longText = "TEST ONLY ".repeat(40);

describe("selectEvaluator: an explicit setting, never a fallback", () => {
  test("the default and AI_EVALUATOR=openai use the real model", () => {
    for (const env of [{}, { AI_EVALUATOR: "openai" }, { AI_EVALUATOR: "  OpenAI " }]) {
      const choice = selectEvaluator(env as NodeJS.ProcessEnv, () => realModel);
      assert.equal(choice.kind, "openai");
      assert.equal(choice.getModel(), realModel);
    }
  });

  test("without an API key the real model fails with 'not configured': there is no placeholder fallback", () => {
    const choice = selectEvaluator({} as NodeJS.ProcessEnv, () => {
      throw new AiError("not_configured", "OPENAI_API_KEY is not set");
    });
    assert.equal(choice.kind, "openai");
    assert.throws(() => choice.getModel(), (e) => e instanceof AiError && e.code === "not_configured");
  });

  test("AI_EVALUATOR=dev-placeholder outside production gives the placeholder evaluator", () => {
    for (const NODE_ENV of [undefined, "development", "test"]) {
      const choice = selectEvaluator({ AI_EVALUATOR: "dev-placeholder", NODE_ENV } as NodeJS.ProcessEnv, () => realModel);
      assert.equal(choice.kind, "dev-placeholder");
      assert.ok(choice.getModel() instanceof PlaceholderEvaluator);
    }
  });

  test("production refuses the placeholder evaluator, however it is spelled", () => {
    for (const NODE_ENV of ["production", "Production", " production "]) {
      assert.throws(
        () => selectEvaluator({ AI_EVALUATOR: "dev-placeholder", NODE_ENV } as NodeJS.ProcessEnv, () => realModel),
        (e) => e instanceof EvaluatorConfigError && /refused when NODE_ENV=production/.test(e.message),
      );
    }
    assert.throws(() => new PlaceholderEvaluator({ NODE_ENV: "production" } as NodeJS.ProcessEnv), EvaluatorConfigError);
  });

  test("an unknown value stops start-up instead of guessing", () => {
    for (const value of ["placeholder", "fake", "true"]) {
      assert.throws(() => selectEvaluator({ AI_EVALUATOR: value } as NodeJS.ProcessEnv, () => realModel), EvaluatorConfigError);
    }
  });

  test("a placeholder created in development refuses to answer once NODE_ENV is production", async () => {
    const env = { NODE_ENV: "development" } as NodeJS.ProcessEnv;
    const model = new PlaceholderEvaluator(env);
    env.NODE_ENV = "production";
    await assert.rejects(
      generateSubmissionFeedback(model, submission(goodFiles, { bug_notes: longText, pr_description: longText })),
      (e) => e instanceof AiError && e.code === "not_configured",
    );
  });

  test("it answers only per-submission feedback requests", async () => {
    const model = new PlaceholderEvaluator(dev);
    await assert.rejects(
      model.generate({ name: "skillmirror_next_steps", schema: buildFeedbackSchema(["F-1"]), instructions: "", input: "{}" }),
      (e) => e instanceof AiError && e.code === "not_configured",
    );
  });
});

describe("placeholder feedback", () => {
  test("goes through the real validation: one item per criterion, every text labelled, no verdicts (BR-4)", async () => {
    const feedback = await generateSubmissionFeedback(new PlaceholderEvaluator(dev), submission(goodFiles, { bug_notes: longText, pr_description: longText }));
    assert.deepEqual(feedback.map((f) => f.criterionCode), s2Codes);
    for (const item of feedback) {
      assert.ok(item.evidence.startsWith(PLACEHOLDER_FEEDBACK_LABEL), item.evidence);
      assert.ok(item.suggestion.startsWith(PLACEHOLDER_FEEDBACK_LABEL), item.suggestion);
      assert.match(item.evidence, /nobody reviewed the quality of the work/);
      assert.ok([0, 1, 2, 3].includes(item.level));
    }
    assert.deepEqual(findVerdictViolations(feedback.flatMap((f) => [f.evidence, f.suggestion])), []);
    assert.ok(feedback.every((f) => f.level === 2), "every signal is present in this submission");
  });

  test("is deterministic and follows simple visible signals", () => {
    const input = (files: typeof goodFiles, notes: string) => ({
      rubric: s2Codes.map((criterion_code) => ({ criterion_code, criterion: criterion_code })),
      student_submission: { written_deliverables: { bug_notes: notes, pr_description: notes }, code_files: files },
    });
    const a = placeholderFeedback(input(goodFiles, longText));
    assert.deepEqual(a, placeholderFeedback(input(goodFiles, longText)));

    const levels = (r: ReturnType<typeof placeholderFeedback>) => Object.fromEntries(r.criteria.map((c) => [c.criterion_code, c.level]));
    // No tests, no normalisation, short notes: those criteria drop to 1.
    const weak = levels(placeholderFeedback(input([{ path: "src/App.tsx", content: "<div onClick={f}>x</div>" }], "short")));
    assert.deepEqual(weak, { "A-1": 1, "A-2": 1, "F-1": 1, "HT-1": 1, "J-1": 1, "Q-1": 2, "Q-2": 1, "W-1": 1 });
    // No code at all: code criteria are 0, writing is still judged by its own signal.
    const none = levels(placeholderFeedback(input([], longText)));
    assert.equal(none["F-1"], 0);
    assert.equal(none["W-1"], 2);
  });

  test("never contains a total, a percentage or a readiness statement", () => {
    const text = JSON.stringify(placeholderFeedback({ rubric: s2Codes.map((c) => ({ criterion_code: c, criterion: c })), student_submission: { written_deliverables: {}, code_files: [] } }));
    assert.doesNotMatch(text, /(?:score|total|percent|grade|pass(?:ed)?|fail(?:s|ed)?|ready|hire[ds]?|rank(?:ed|ing)?)|%/i);
  });
});
