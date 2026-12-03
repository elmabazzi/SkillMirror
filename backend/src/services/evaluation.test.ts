import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { eq } from "drizzle-orm";
import { AiError } from "../ai/errors";
import { feedbackItems, reviews, submissions } from "../db/schema";
import { addSubmission, createTestDb, FakeModel, item, seedTestContent } from "../test/helpers";
import { evaluateSubmission, reportFeedbackItem } from "./evaluation";

const codeFiles = [{ path: "TEST_ONLY/Form.tsx", content: "<div onClick={submit}>Send</div>" }];
const isAiError = (code: string) => (e: unknown) => e instanceof AiError && e.code === code;

function setup() {
  const db = createTestDb();
  const seed = seedTestContent(db);
  const submission = addSubmission(db, seed, "S1"); // TEST ONLY S1 rubric: HT-1, A-1
  return { db, seed, submission };
}

describe("evaluateSubmission", () => {
  it("saves one feedback item per rubric criterion and marks the submission evaluated", async () => {
    const { db, submission } = setup();
    const model = new FakeModel({ criteria: [item("HT-1", 2), item("A-1", 1)] });
    const result = await evaluateSubmission(db, model, { submissionId: submission.id, codeFiles, random: () => 0.5 });

    const rows = db.select().from(feedbackItems).where(eq(feedbackItems.submissionId, submission.id)).all();
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map((r) => r.level).sort(), [1, 2]);
    assert.ok(rows.every((r) => r.comment.includes("\n\nTry this: ")));
    assert.ok(db.select().from(submissions).where(eq(submissions.id, submission.id)).get()!.evaluatedAt);
    assert.equal(result.reviewsCreated.lowConfidence, 0);
  });

  it("only sends this submission's rubric to the model", async () => {
    const { db, submission } = setup();
    const model = new FakeModel({ criteria: [item("HT-1", 2), item("A-1", 1)] });
    await evaluateSubmission(db, model, { submissionId: submission.id, codeFiles, random: () => 0.5 });
    const payload = JSON.parse(model.requests[0]!.input);
    assert.deepEqual(payload.rubric.map((c: { criterion_code: string }) => c.criterion_code).sort(), ["A-1", "HT-1"]);
    assert.equal(JSON.stringify(payload).includes("student@example.test"), false); // no personal data sent
  });

  it("queues low-confidence items and random spot checks for human review (BR-6)", async () => {
    const { db, submission } = setup();
    const model = new FakeModel({ criteria: [item("HT-1", 2), item("A-1", 0, "low")] });
    await evaluateSubmission(db, model, { submissionId: submission.id, codeFiles, spotCheckRate: 0.1, random: () => 0.05 });
    const queued = db.select().from(reviews).where(eq(reviews.submissionId, submission.id)).all();
    assert.deepEqual(queued.map((r) => r.reason).sort(), ["low_confidence", "spot_check"]);
    assert.ok(queued.find((r) => r.reason === "low_confidence")!.feedbackItemId);
  });

  it("skips the spot check when the random draw is above the rate", async () => {
    const { db, submission } = setup();
    const model = new FakeModel({ criteria: [item("HT-1", 2), item("A-1", 2)] });
    const result = await evaluateSubmission(db, model, { submissionId: submission.id, codeFiles, spotCheckRate: 0.1, random: () => 0.5 });
    assert.equal(result.reviewsCreated.spotCheck, false);
    assert.equal(db.select().from(reviews).all().length, 0);
  });

  it("writes nothing when the AI answer is invalid twice", async () => {
    const { db, submission } = setup();
    const bad = { criteria: [item("HT-1", 2)] }; // A-1 missing
    await assert.rejects(evaluateSubmission(db, new FakeModel(bad, bad), { submissionId: submission.id, codeFiles }), isAiError("invalid_output"));
    assert.equal(db.select().from(feedbackItems).all().length, 0);
    assert.equal(db.select().from(submissions).where(eq(submissions.id, submission.id)).get()!.evaluatedAt, null);
  });

  it("refuses to evaluate the same submission twice", async () => {
    const { db, submission } = setup();
    await evaluateSubmission(db, new FakeModel({ criteria: [item("HT-1", 2), item("A-1", 2)] }), { submissionId: submission.id, codeFiles, random: () => 1 });
    const second = new FakeModel({ criteria: [item("HT-1", 3), item("A-1", 3)] });
    await assert.rejects(evaluateSubmission(db, second, { submissionId: submission.id, codeFiles }), isAiError("already_evaluated"));
    assert.equal(second.requests.length, 0);
    assert.equal(db.select().from(feedbackItems).all().length, 2);
  });

  it("returns not_found for unknown submissions", async () => {
    const db = createTestDb();
    await assert.rejects(evaluateSubmission(db, new FakeModel(), { submissionId: 999, codeFiles }), isAiError("not_found"));
  });

  it("leaves the submission unevaluated when OpenAI fails, so it can be retried", async () => {
    const { db, submission } = setup();
    await assert.rejects(
      evaluateSubmission(db, new FakeModel(new AiError("rate_limited")), { submissionId: submission.id, codeFiles }),
      isAiError("rate_limited"),
    );
    assert.equal(db.select().from(submissions).where(eq(submissions.id, submission.id)).get()!.evaluatedAt, null);
  });
});

describe("reportFeedbackItem (BR-6)", () => {
  it("creates one open 'reported' review per feedback item", async () => {
    const { db, submission } = setup();
    const result = await evaluateSubmission(db, new FakeModel({ criteria: [item("HT-1", 2), item("A-1", 1)] }), { submissionId: submission.id, codeFiles, random: () => 1 });
    const itemId = result.feedback[0]!.feedbackItemId;
    const first = reportFeedbackItem(db, itemId);
    const again = reportFeedbackItem(db, itemId);
    assert.equal(first.reviewId, again.reviewId);
    const rows = db.select().from(reviews).all();
    assert.deepEqual(rows.map((r) => [r.reason, r.feedbackItemId]), [["reported", itemId]]);
  });
});
