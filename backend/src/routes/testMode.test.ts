import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { PLACEHOLDER_FEEDBACK_LABEL, PlaceholderEvaluator } from "../ai/placeholderEvaluator";
import { checkPlaceholderLabel } from "../ai/submissionFeedback";
import { simulationVersionCriteria, simulationVersions, snapshotRatings, snapshots } from "../db/schema";
import { FakeModel, item, seedTestContent } from "../test/helpers";
import { createAccountWithPassword, startTestServer } from "../test/http";

// Staff test mode (list versions, preview drafts) and the placeholder feedback flag.

type Ctx = Awaited<ReturnType<typeof setup>>;

async function setup() {
  const s = await startTestServer();
  const seed = seedTestContent(s.db);
  const S2 = seed.sims.S2;
  // A draft version 2 of S2, as `content:s2 -- draft` would create it.
  const draft = s.db
    .insert(simulationVersions)
    .values({ simulationId: S2.sim.id, versionNumber: 2, status: "draft", brief: "TEST ONLY draft brief.", summary: "TEST ONLY draft summary.", starterUrl: "/starters/test.zip", requiredDeliverables: ["pr_description"] })
    .returning()
    .get();
  s.db.insert(simulationVersionCriteria).values({ simulationVersionId: draft.id, criterionId: seed.criteria.a2.id, levelDescriptors: { notYetDemonstrated: "TEST 0", developing: "TEST 1", meets: "TEST 2", strong: "TEST 3" } }).run();

  await createAccountWithPassword(s.db, s.auth, { email: "author@example.test", role: "content_author" });
  await createAccountWithPassword(s.db, s.auth, { email: "admin@example.test", role: "administrator" });
  const author = (await s.signIn("author@example.test")).cookie!;
  const admin = (await s.signIn("admin@example.test")).cookie!;
  const student = await s.signUpStudent("student-a@example.test");
  const snap = s.db.insert(snapshots).values({ userId: student.user.id, careerPathId: seed.careerPath.id, interests: "TEST ONLY", goal: "explore", weeklyHours: 5, completedAt: new Date() }).returning().get();
  for (const area of Object.values(seed.areas)) {
    s.db.insert(snapshotRatings).values({ snapshotId: snap.id, skillAreaId: area.id, careerPathId: seed.careerPath.id, rating: 2 }).run();
  }
  return { s, seed, S2, draft, author, admin, student: student.cookie! };
}

describe("staff test mode: GET /api/simulations/:id/versions", () => {
  let ctx: Ctx;
  before(async () => (ctx = await setup()));
  after(() => ctx.s.close());

  test("signed out → 401; students → 403 (they only ever see the published version)", async () => {
    const url = `/api/simulations/${ctx.S2.sim.id}/versions`;
    assert.equal((await ctx.s.request("GET", url)).status, 401);
    assert.equal((await ctx.s.request("GET", url, { cookie: ctx.student })).status, 403);
  });

  test("content authors and administrators list every version, drafts included, newest first, without who approved", async () => {
    for (const cookie of [ctx.author, ctx.admin]) {
      const res = await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}/versions`, { cookie });
      assert.equal(res.status, 200);
      assert.deepEqual(
        res.body.versions.map((v: { versionNumber: number; status: string }) => [v.versionNumber, v.status]),
        [[2, "draft"], [1, "published"]],
      );
      assert.ok(res.body.versions.every((v: Record<string, unknown>) => !("approvedBy" in v) && typeof v.approved === "boolean"));
    }
  });

  test("unknown or malformed simulation ids answer 404", async () => {
    assert.equal((await ctx.s.request("GET", "/api/simulations/9999/versions", { cookie: ctx.author })).status, 404);
    assert.equal((await ctx.s.request("GET", "/api/simulations/abc/versions", { cookie: ctx.author })).status, 404);
  });

  test("staff preview a draft's brief and rubric; a student gets 404 for the same draft", async () => {
    const base = `/api/simulations/${ctx.S2.sim.id}/versions/${ctx.draft.id}`;
    for (const cookie of [ctx.author, ctx.admin]) {
      const brief = await ctx.s.request("GET", base, { cookie });
      assert.equal(brief.status, 200);
      assert.equal(brief.body.version.status, "draft");
      assert.equal((await ctx.s.request("GET", `${base}/rubric`, { cookie })).status, 200);
    }
    assert.equal((await ctx.s.request("GET", base, { cookie: ctx.student })).status, 404);
    assert.equal((await ctx.s.request("GET", `${base}/rubric`, { cookie: ctx.student })).status, 404);
  });

  test("staff still cannot submit, even to a version they can preview", async () => {
    const form = new FormData();
    form.append("simulationVersionId", String(ctx.S2.version.id));
    const res = await ctx.s.request("POST", `/api/simulations/${ctx.S2.sim.id}/submissions`, { cookie: ctx.author, form });
    assert.equal(res.status, 403);
  });
});

describe("placeholder flag on feedback", () => {
  const zip = () => zipSync({ "project/src/Form.jsx": strToU8("export function Form() { return <button>Send</button>; }") });
  const form = (versionId: number) => {
    const f = new FormData();
    f.append("simulationVersionId", String(versionId));
    f.append("writtenDeliverables", JSON.stringify({ pr_description: "TEST ONLY: fixed the button." }));
    f.append("aiUsed", "false");
    f.append("zip", new Blob([new Uint8Array(zip())], { type: "application/zip" }), "code.zip");
    return f;
  };

  async function evaluateWith(model: ConstructorParameters<typeof FakeModel>[0] | PlaceholderEvaluator) {
    const ctx = await setup();
    ctx.s.setModel(model instanceof PlaceholderEvaluator ? model : new FakeModel(model));
    const res = await ctx.s.request("POST", `/api/simulations/${ctx.S2.sim.id}/submissions`, { cookie: ctx.student, form: form(ctx.S2.version.id) });
    assert.equal(res.status, 202, JSON.stringify(res.body));
    await ctx.s.runner.settled(res.body.submissionId);
    return { ctx, id: res.body.submissionId as number };
  }

  test("real (here: fake) AI feedback → placeholder: false", async () => {
    const { ctx, id } = await evaluateWith({ criteria: [item("A-2", 2)] });
    try {
      const fb = await ctx.s.request("GET", `/api/submissions/${id}/feedback`, { cookie: ctx.student });
      assert.equal(fb.status, 200);
      assert.equal(fb.body.feedback.placeholder, false);
      assert.equal(fb.body.feedback.placeholderLabel, null);
      assert.equal(fb.body.feedback.label, "AI-assisted feedback — an estimate, not a grade");
    } finally {
      await ctx.s.close();
    }
  });

  test("placeholder evaluator → placeholder: true with the exact label", async () => {
    const { ctx, id } = await evaluateWith(new PlaceholderEvaluator({ NODE_ENV: "test" } as NodeJS.ProcessEnv));
    try {
      const fb = await ctx.s.request("GET", `/api/submissions/${id}/feedback`, { cookie: ctx.student });
      assert.equal(fb.status, 200, JSON.stringify(fb.body));
      assert.equal(fb.body.feedback.placeholder, true);
      assert.equal(fb.body.feedback.placeholderLabel, PLACEHOLDER_FEEDBACK_LABEL);
    } finally {
      await ctx.s.close();
    }
  });

  test("a real model may not use the placeholder label (the answer is rejected, nothing is saved)", async () => {
    const fake = { ...item("A-2", 2), evidence: `${PLACEHOLDER_FEEDBACK_LABEL} TEST ONLY pretending.` };
    const { ctx, id } = await evaluateWith({ criteria: [fake] });
    try {
      const detail = await ctx.s.request("GET", `/api/submissions/${id}`, { cookie: ctx.student });
      assert.equal(detail.body.submission.status, "evaluation_failed");
      assert.equal((await ctx.s.request("GET", `/api/submissions/${id}/feedback`, { cookie: ctx.student })).status, 409);
    } finally {
      await ctx.s.close();
    }
  });

  test("checkPlaceholderLabel: both directions", () => {
    const labelled = { evidence: `${PLACEHOLDER_FEEDBACK_LABEL} a`, suggestion: `${PLACEHOLDER_FEEDBACK_LABEL} b` };
    const plain = { evidence: "a", suggestion: "b" };
    assert.deepEqual(checkPlaceholderLabel({ isPlaceholder: true }, [labelled]), []);
    assert.equal(checkPlaceholderLabel({ isPlaceholder: true }, [plain]).length, 1);
    assert.deepEqual(checkPlaceholderLabel({}, [plain]), []);
    assert.equal(checkPlaceholderLabel({}, [labelled]).length, 1);
  });
});
