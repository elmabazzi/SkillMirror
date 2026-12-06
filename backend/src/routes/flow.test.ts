import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { strToU8, zipSync } from "fflate";
import { AiError } from "../ai/errors";
import type { StructuredModel, StructuredRequest } from "../ai/model";
import { feedbackItems, reviews, simulationVersionCriteria, simulationVersions, snapshotRatings, snapshots, submissions } from "../db/schema";
import type { Db } from "../db/types";
import { FakeModel, item, seedTestContent } from "../test/helpers";
import { createAccountWithPassword, startTestServer } from "../test/http";

// Flow 1 (docs/flow-1.md): dashboard, simulations, submissions, evaluation, feedback.
// Uses TEST-ONLY placeholder content (test/helpers.ts): S2's rubric is [A-2] and its
// only required deliverable is "pr_description". The AI model is always a fake.

type Server = Awaited<ReturnType<typeof startTestServer>>;
type Seed = ReturnType<typeof seedTestContent>;

const answer = (level = 1) => ({ criteria: [item("A-2", level)] });

function zipOf(files: Record<string, string | Uint8Array>): Uint8Array {
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, content]) => [name, typeof content === "string" ? strToU8(content) : content])));
}
const goodZip = () => zipOf({ "project/src/Form.jsx": "export function Form() { return <button>Send</button>; }" });

type FormInput = {
  versionId?: number | string;
  zip?: Uint8Array | null;
  zipField?: string;
  repoUrl?: string;
  deliverables?: unknown;
  aiUsed?: string | null;
  aiUseDescription?: string;
  extra?: Record<string, string>;
};

function submissionForm(input: FormInput): FormData {
  const form = new FormData();
  if (input.versionId !== undefined) form.append("simulationVersionId", String(input.versionId));
  if (input.repoUrl !== undefined) form.append("repoUrl", input.repoUrl);
  const deliverables = input.deliverables === undefined ? { pr_description: "  TEST ONLY: fixed the submit button.  " } : input.deliverables;
  form.append("writtenDeliverables", typeof deliverables === "string" ? deliverables : JSON.stringify(deliverables));
  if (input.aiUsed !== null) form.append("aiUsed", input.aiUsed ?? "false");
  if (input.aiUseDescription !== undefined) form.append("aiUseDescription", input.aiUseDescription);
  for (const [k, v] of Object.entries(input.extra ?? {})) form.append(k, v);
  const zip = input.zip === undefined ? (input.repoUrl === undefined ? goodZip() : null) : input.zip;
  if (zip) form.append(input.zipField ?? "zip", new Blob([new Uint8Array(zip)], { type: "application/zip" }), "code.zip");
  return form;
}

/** A completed snapshot with a rating for every skill area of the path (BR-1). */
function completeSnapshot(db: Db, seed: Seed, userId: number) {
  db.transaction((tx) => {
    const snap = tx
      .insert(snapshots)
      .values({ userId, careerPathId: seed.careerPath.id, interests: "TEST ONLY", goal: "explore", weeklyHours: 5, completedAt: new Date() })
      .returning()
      .get();
    for (const area of Object.values(seed.areas)) {
      tx.insert(snapshotRatings).values({ snapshotId: snap.id, skillAreaId: area.id, careerPathId: seed.careerPath.id, rating: 2 }).run();
    }
  });
}

async function setup(options: Parameters<typeof startTestServer>[0] = {}) {
  const s = await startTestServer(options);
  const seed = seedTestContent(s.db);
  const S2 = seed.sims.S2;
  const student = await s.signUpStudent("a@example.test");
  completeSnapshot(s.db, seed, student.user.id);

  const submit = (input: FormInput = {}, cookie = student.cookie, simulationId: number | string = S2.sim.id) =>
    s.request("POST", `/api/simulations/${simulationId}/submissions`, { cookie, form: submissionForm({ versionId: S2.version.id, ...input }) });

  /** Submits valid work and waits for its evaluation. */
  const submitAndEvaluate = async (cookie = student.cookie) => {
    const res = await submit({}, cookie);
    assert.equal(res.status, 202, JSON.stringify(res.body));
    await s.runner.settled(res.body.submissionId);
    return res.body.submissionId as number;
  };

  const submissionCount = () => s.db.select().from(submissions).all().length;
  return { s, seed, S2, student, submit, submitAndEvaluate, submissionCount };
}

/** A model whose answers wait until released, to observe the "evaluating" state. */
class GatedModel implements StructuredModel {
  release!: () => void;
  readonly #gate = new Promise<void>((resolve) => (this.release = resolve));
  constructor(private readonly inner: StructuredModel) {}
  async generate<S extends import("zod").ZodType>(request: StructuredRequest<S>) {
    await this.#gate;
    return this.inner.generate(request);
  }
}

describe("closed by default and roles", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  let authorCookie: string;
  let adminCookie: string;
  before(async () => {
    ctx = await setup({ model: new FakeModel(answer()) });
    await createAccountWithPassword(ctx.s.db, ctx.s.auth, { email: "author@example.test", role: "content_author" });
    await createAccountWithPassword(ctx.s.db, ctx.s.auth, { email: "admin@example.test", role: "administrator" });
    authorCookie = (await ctx.s.signIn("author@example.test")).cookie;
    adminCookie = (await ctx.s.signIn("admin@example.test")).cookie;
  });
  after(() => ctx.s.close());

  const endpoints = (sim: number, version: number, submission: number, feedbackItem: number) =>
    [
      ["GET", "/api/dashboard"],
      ["GET", "/api/snapshots/status"],
      ["GET", "/api/simulations"],
      ["GET", `/api/simulations/${sim}`],
      ["GET", `/api/simulations/${sim}/versions/${version}`],
      ["GET", `/api/simulations/${sim}/versions/${version}/rubric`],
      ["GET", `/api/simulations/${sim}/attempts`],
      ["POST", `/api/simulations/${sim}/submissions`],
      ["GET", `/api/submissions/${submission}`],
      ["POST", `/api/submissions/${submission}/evaluate`],
      ["GET", `/api/submissions/${submission}/feedback`],
      ["POST", `/api/feedback/${feedbackItem}/report`],
    ] as const;

  test("every Flow 1 endpoint answers 401 without a session", async () => {
    const id = await ctx.submitAndEvaluate();
    const itemId = ctx.s.db.select().from(feedbackItems).get()!.id;
    for (const [method, url] of endpoints(ctx.S2.sim.id, ctx.S2.version.id, id, itemId)) {
      const res = await ctx.s.request(method, url);
      assert.equal(res.status, 401, `${method} ${url}`);
    }
  });

  test("staff get 403 on student-only endpoints and cannot submit", async () => {
    const id = ctx.s.db.select().from(submissions).get()!.id;
    const itemId = ctx.s.db.select().from(feedbackItems).get()!.id;
    const studentOnly = endpoints(ctx.S2.sim.id, ctx.S2.version.id, id, itemId).filter(
      ([, url]) => !/^\/api\/simulations(\/\d+(\/versions\/\d+(\/rubric)?)?)?$/.test(url),
    );
    assert.equal(studentOnly.length, 8);
    for (const cookie of [authorCookie, adminCookie]) {
      for (const [method, url] of studentOnly) {
        const res = await ctx.s.request(method, url, { cookie, form: method === "POST" ? submissionForm({ versionId: ctx.S2.version.id }) : undefined });
        assert.equal(res.status, 403, `${method} ${url}`);
      }
    }
    assert.equal(ctx.submissionCount(), 1, "staff created no submission");
  });

  test("staff can read simulations, versions (including drafts) and rubrics in test mode", async () => {
    const draft = ctx.s.db
      .insert(simulationVersions)
      .values({ simulationId: ctx.S2.sim.id, versionNumber: 2, status: "draft", brief: "TEST ONLY draft", starterUrl: "https://example.test/s", requiredDeliverables: ["pr_description"] })
      .returning()
      .get();
    for (const cookie of [authorCookie, adminCookie]) {
      assert.equal((await ctx.s.request("GET", "/api/simulations", { cookie })).status, 200);
      assert.equal((await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}`, { cookie })).status, 200);
      const version = await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}/versions/${draft.id}`, { cookie });
      assert.equal(version.status, 200);
      assert.equal(version.body.version.status, "draft");
      assert.equal((await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}/versions/${draft.id}/rubric`, { cookie })).status, 200);
    }
    // Students never see a draft they did not submit against.
    assert.equal((await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}/versions/${draft.id}`, { cookie: ctx.student.cookie })).status, 404);
  });
});

describe("dashboard, snapshot status and simulations", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  let noSnapshot: string;
  before(async () => {
    ctx = await setup({ model: new FakeModel(answer()) });
    noSnapshot = (await ctx.s.signUpStudent("new@example.test")).cookie;
  });
  after(() => ctx.s.close());

  test("snapshot status reflects the student's own snapshot (BR-1)", async () => {
    const yes = await ctx.s.request("GET", "/api/snapshots/status", { cookie: ctx.student.cookie });
    assert.equal(yes.body.completed, true);
    assert.ok(yes.body.completedAt);
    const no = await ctx.s.request("GET", "/api/snapshots/status", { cookie: noSnapshot });
    assert.deepEqual(no.body, { status: "ok", completed: false, completedAt: null });
  });

  test("the dashboard lists S1–S3 with attempts and no score of any kind", async () => {
    const res = await ctx.s.request("GET", "/api/dashboard", { cookie: noSnapshot });
    assert.equal(res.status, 200);
    assert.equal(res.body.snapshotCompleted, false);
    assert.deepEqual(res.body.simulations.map((s: { code: string }) => s.code), ["S1", "S2", "S3"]);
    for (const sim of res.body.simulations) {
      assert.equal(sim.available, true);
      assert.equal(sim.attemptsUsed, 0);
      assert.equal(sim.attemptsRemaining, 3);
      assert.equal(sim.latestSubmission, null);
    }
    assertNoVerdictKeys(res.body);

    const id = await ctx.submitAndEvaluate();
    const after = await ctx.s.request("GET", "/api/dashboard", { cookie: ctx.student.cookie });
    const s2 = after.body.simulations.find((s: { code: string }) => s.code === "S2");
    assert.deepEqual(s2.latestSubmission, { id, attemptNumber: 1, status: "feedback_ready" });
    assert.equal(s2.attemptsRemaining, 2);
  });

  test("overview shows the published version, its summary and availability", async () => {
    ctx.s.db.update(simulationVersions).set({ summary: "TEST ONLY summary" }).where(eq(simulationVersions.id, ctx.S2.version.id)).run();
    const res = await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}`, { cookie: noSnapshot });
    assert.equal(res.status, 200);
    assert.equal(res.body.simulation.available, true);
    assert.equal(res.body.simulation.publishedVersion.id, ctx.S2.version.id);
    assert.equal(res.body.simulation.publishedVersion.summary, "TEST ONLY summary");
    assert.equal(res.body.simulation.brief, undefined, "the brief is not part of the overview");
  });

  test("unknown or malformed ids answer 404", async () => {
    for (const url of ["/api/simulations/999", "/api/simulations/abc", "/api/simulations/1e3", `/api/simulations/${ctx.S2.sim.id}/versions/999`]) {
      assert.equal((await ctx.s.request("GET", url, { cookie: ctx.student.cookie })).status, 404, url);
    }
  });

  test("the brief and rubric need a completed snapshot (BR-1)", async () => {
    for (const suffix of ["", "/rubric"]) {
      const res = await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}/versions/${ctx.S2.version.id}${suffix}`, { cookie: noSnapshot });
      assert.equal(res.status, 409);
      assert.equal(res.body.code, "snapshot_required");
    }
  });

  test("the brief returns the version's content; a version of another simulation is 404", async () => {
    const res = await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}/versions/${ctx.S2.version.id}`, { cookie: ctx.student.cookie });
    assert.equal(res.status, 200);
    assert.match(res.body.version.brief, /TEST ONLY brief for S2/);
    assert.deepEqual(res.body.version.requiredDeliverables, ["pr_description"]);
    const wrong = await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}/versions/${ctx.seed.sims.S1.version.id}`, { cookie: ctx.student.cookie });
    assert.equal(wrong.status, 404);
  });

  test("the rubric is the exact version's, with all four levels described (BR-3)", async () => {
    const res = await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}/versions/${ctx.S2.version.id}/rubric`, { cookie: ctx.student.cookie });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.rubric.criteria.map((c: { code: string }) => c.code), ["A-2"]);
    const levels = res.body.rubric.criteria[0].levels;
    assert.deepEqual(levels.map((l: { label: string }) => l.label), ["Not yet demonstrated", "Developing", "Meets junior expectations", "Strong"]);
    assert.ok(levels.every((l: { description: string }) => l.description.length > 0));
  });
});

describe("submission validation: nothing stored, no attempt used", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  let fetched: { url: string; init: RequestInit }[] = [];
  let githubResponse: () => Response = () => new Response("Not Found", { status: 404 });
  before(async () => {
    ctx = await setup({
      fetchImpl: async (url, init) => {
        fetched.push({ url, init });
        return githubResponse();
      },
    });
  });
  after(() => ctx.s.close());

  const expect422 = async (input: FormInput, field: string) => {
    const res = await ctx.submit(input);
    assert.equal(res.status, 422, JSON.stringify(res.body));
    assert.equal(res.body.code, "validation_failed");
    assert.ok(res.body.errors.some((e: { field: string }) => e.field === field), `expected field ${field}: ${JSON.stringify(res.body.errors)}`);
    assert.match(res.body.message, /No attempt was used/);
    assert.equal(ctx.submissionCount(), 0);
  };

  test("needs a completed snapshot (BR-1)", async () => {
    const other = await ctx.s.signUpStudent("nosnap@example.test");
    const res = await ctx.submit({}, other.cookie);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, "snapshot_required");
    assert.equal(ctx.submissionCount(), 0);
  });

  test("must be a multipart form", async () => {
    const res = await ctx.s.request("POST", `/api/simulations/${ctx.S2.sim.id}/submissions`, {
      cookie: ctx.student.cookie,
      body: { simulationVersionId: ctx.S2.version.id, repoUrl: "https://github.com/a/b" },
    });
    assert.equal(res.status, 415);
  });

  test("unknown simulation or a version of another simulation → 404", async () => {
    assert.equal((await ctx.submit({}, ctx.student.cookie, 999)).status, 404);
    assert.equal((await ctx.submit({ versionId: ctx.seed.sims.S1.version.id })).status, 404);
    assert.equal(ctx.submissionCount(), 0);
  });

  test("a version that is not the published one → 409 version_changed (BR-13)", async () => {
    const draft = ctx.s.db
      .insert(simulationVersions)
      .values({ simulationId: ctx.S2.sim.id, versionNumber: 9, status: "draft", brief: "TEST ONLY", starterUrl: "https://example.test/s", requiredDeliverables: ["pr_description"] })
      .returning()
      .get();
    const res = await ctx.submit({ versionId: draft.id });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, "version_changed");
  });

  test("missing version id", () => expect422({ versionId: "" }, "simulationVersionId"));
  test("both a repository link and a ZIP", () => expect422({ repoUrl: "https://github.com/a/b", zip: goodZip() }, "code"));
  test("neither a repository link nor a ZIP", () => expect422({ zip: null }, "code"));
  for (const url of [
    "http://github.com/a/b",
    "https://gitlab.com/a/b",
    "https://github.com/a",
    "https://github.com/a/b/tree/main",
    "https://github.com.evil.example/a/b",
    "https://user@github.com/a/b",
    "https://github.com/a/..",
    "file:///etc/passwd",
  ]) {
    test(`rejects the repository link ${url} without fetching anything`, async () => {
      fetched = [];
      await expect422({ repoUrl: url, zip: null }, "repoUrl");
      assert.equal(fetched.length, 0);
    });
  }
  test("missing required written deliverable", () => expect422({ deliverables: {} }, "writtenDeliverables.pr_description"));
  test("blank required written deliverable", () => expect422({ deliverables: { pr_description: "   " } }, "writtenDeliverables.pr_description"));
  test("unknown written deliverable", () => expect422({ deliverables: { pr_description: "x", essay: "y" } }, "writtenDeliverables.essay"));
  test("written deliverable over the AI limit", () => expect422({ deliverables: { pr_description: "x".repeat(10_001) } }, "writtenDeliverables.pr_description"));
  test("unreadable written deliverables", () => expect422({ deliverables: "{not json" }, "writtenDeliverables"));
  test("AI-use declaration missing (BR-11)", () => expect422({ aiUsed: null }, "aiUsed"));
  test("AI used without a description (BR-11)", () => expect422({ aiUsed: "true", aiUseDescription: "  " }, "aiUseDescription"));
  test("a userId field cannot be sent (own work only)", () => expect422({ extra: { userId: "999" } }, "userId"));
  test("not a ZIP file", () => expect422({ zip: strToU8("plain text") }, "zip"));
  test("ZIP with a path-traversal entry", () => expect422({ zip: zipOf({ "../evil.js": "x", "src/a.js": "y" }) }, "zip"));
  test("ZIP with an absolute path", () => expect422({ zip: zipOf({ "/etc/a.js": "x" }) }, "zip"));
  test("ZIP without source files", () => expect422({ zip: zipOf({ "image.png": new Uint8Array([1, 2, 3]), "node_modules/x/index.js": "x" }) }, "zip"));
  test("ZIP with a source file over the AI per-file limit", () => expect422({ zip: zipOf({ "src/big.js": "x".repeat(30_001) }) }, "zip"));
  test("ZIP with more source files than the AI limit", () =>
    expect422({ zip: zipOf(Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`src/f${i}.js`, "x"]))) }, "zip"));
  test("code + deliverables over the AI total limit", () =>
    expect422({ zip: zipOf(Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`src/f${i}.js`, "x".repeat(25_000)]))) }, "zip"));
  test("ZIP with a non-UTF-8 source file", () => expect422({ zip: zipOf({ "src/a.js": new Uint8Array([0xff, 0xfe, 0xfd]) }) }, "zip"));
  test("ZIP over the upload size limit", () => expect422({ zip: new Uint8Array(1024 * 1024 + 1) }, "zip"));
  test("file in an unexpected form field", () => expect422({ zipField: "other" }, "other"));

  test("a missing or private GitHub repository", async () => {
    fetched = [];
    githubResponse = () => new Response("Not Found", { status: 404 });
    await expect422({ repoUrl: "https://github.com/someone/missing", zip: null }, "repoUrl");
    assert.equal(fetched.length, 1);
    assert.equal(fetched[0]!.url, "https://codeload.github.com/someone/missing/zip/HEAD");
    assert.equal(fetched[0]!.init.redirect, "manual");
  });

  test("a GitHub redirect is not followed", async () => {
    githubResponse = () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } });
    await expect422({ repoUrl: "https://github.com/someone/moved", zip: null }, "repoUrl");
  });

  test("a GitHub archive over the size limit", async () => {
    githubResponse = () => new Response(new Uint8Array(1024 * 1024 + 10), { status: 200 });
    await expect422({ repoUrl: "https://github.com/someone/huge", zip: null }, "repoUrl");
  });
});

describe("submitting, evaluation and feedback", () => {
  test("a valid ZIP is stored, evaluated and its feedback returned without any score (BR-3, BR-4, BR-11)", async () => {
    const ctx = await setup({ model: new FakeModel(answer(1)) });
    try {
      const res = await ctx.submit({ aiUsed: "true", aiUseDescription: "TEST ONLY: asked an assistant about focus styles." });
      assert.equal(res.status, 202);
      assert.equal(res.body.attemptNumber, 1);
      const id = res.body.submissionId;
      assert.ok(existsSync(path.join(ctx.s.uploadsPath, `${id}.zip`)));

      const row = ctx.s.db.select().from(submissions).where(eq(submissions.id, id)).get()!;
      assert.equal(row.userId, ctx.student.user.id);
      assert.equal(row.zipPath, `${id}.zip`);
      assert.equal(row.repoUrl, null);
      assert.deepEqual(row.writtenDeliverables, { pr_description: "TEST ONLY: fixed the submit button." });
      assert.equal(row.aiUsed, true);

      await ctx.s.runner.settled(id);
      const detail = await ctx.s.request("GET", `/api/submissions/${id}`, { cookie: ctx.student.cookie });
      assert.equal(detail.body.submission.status, "feedback_ready");
      assert.deepEqual(detail.body.submission.code, { kind: "zip" });

      const fb = await ctx.s.request("GET", `/api/submissions/${id}/feedback`, { cookie: ctx.student.cookie });
      assert.equal(fb.status, 200);
      assert.equal(fb.body.feedback.label, "AI-assisted feedback — an estimate, not a grade");
      assert.equal(fb.body.feedback.items.length, 1);
      const [only] = fb.body.feedback.items;
      assert.equal(only.criterionCode, "A-2");
      assert.equal(only.level, 1);
      assert.equal(only.levelLabel, "Developing");
      assert.match(only.evidence, /TEST ONLY evidence/);
      assert.match(only.tryThis, /TEST ONLY suggestion/);
      assert.equal(only.strongLooksLike, "TEST ONLY placeholder descriptor (A-2, level 3)");
      assert.equal(only.reported, false);
      assert.deepEqual(fb.body.feedback.aiUseDeclaration, { used: true, description: "TEST ONLY: asked an assistant about focus styles." });
      assert.equal(fb.body.feedback.attemptsUsed, 1);
      assert.equal(fb.body.feedback.attemptsRemaining, 2);
      assertNoVerdictKeys(fb.body);
    } finally {
      await ctx.s.close();
    }
  });

  test("the model only receives the code, the task, the rubric and the written work (no personal data)", async () => {
    const model = new FakeModel(answer());
    const ctx = await setup({ model });
    try {
      await ctx.submitAndEvaluate();
      const sent = model.requests[0]!.input;
      assert.ok(sent.includes("export function Form()"));
      assert.ok(!sent.includes("a@example.test"));
      assert.ok(!sent.includes("project/"), "the shared top folder is removed from paths");
    } finally {
      await ctx.s.close();
    }
  });

  test("a public GitHub repository is downloaded from codeload.github.com and stored canonically", async () => {
    const fetched: string[] = [];
    const ctx = await setup({
      model: new FakeModel(answer()),
      fetchImpl: async (url) => {
        fetched.push(url);
        return new Response(goodZip(), { status: 200, headers: { "content-type": "application/zip" } });
      },
    });
    try {
      const res = await ctx.submit({ repoUrl: "https://github.com/Student-1/fix-it.git", zip: null });
      assert.equal(res.status, 202, JSON.stringify(res.body));
      assert.deepEqual(fetched, ["https://codeload.github.com/Student-1/fix-it/zip/HEAD"]);
      const row = ctx.s.db.select().from(submissions).where(eq(submissions.id, res.body.submissionId)).get()!;
      assert.equal(row.repoUrl, "https://github.com/Student-1/fix-it");
      assert.equal(row.zipPath, null);
      await ctx.s.runner.settled(res.body.submissionId);
      const detail = await ctx.s.request("GET", `/api/submissions/${res.body.submissionId}`, { cookie: ctx.student.cookie });
      assert.deepEqual(detail.body.submission.code, { kind: "repository", repoUrl: "https://github.com/Student-1/fix-it" });
      assert.equal(detail.body.submission.status, "feedback_ready");
    } finally {
      await ctx.s.close();
    }
  });

  test("shows 'evaluating' while the AI works; feedback is not ready until then", async () => {
    const gated = new GatedModel(new FakeModel(answer()));
    const ctx = await setup({ model: gated });
    try {
      const res = await ctx.submit();
      const id = res.body.submissionId;
      const during = await ctx.s.request("GET", `/api/submissions/${id}`, { cookie: ctx.student.cookie });
      assert.equal(during.body.submission.status, "evaluating");
      const early = await ctx.s.request("GET", `/api/submissions/${id}/feedback`, { cookie: ctx.student.cookie });
      assert.equal(early.status, 409);
      assert.equal(early.body.code, "feedback_not_ready");
      const retry = await ctx.s.request("POST", `/api/submissions/${id}/evaluate`, { cookie: ctx.student.cookie });
      assert.equal(retry.status, 409);
      assert.equal(retry.body.code, "evaluation_running");
      gated.release();
      await ctx.s.runner.settled(id);
      assert.equal((await ctx.s.request("GET", `/api/submissions/${id}`, { cookie: ctx.student.cookie })).body.submission.status, "feedback_ready");
    } finally {
      await ctx.s.close();
    }
  });

  test("a failed evaluation keeps the attempt; the student retries instead of resubmitting (BR-5)", async () => {
    const ctx = await setup({ model: new FakeModel(new AiError("not_configured", "OPENAI_API_KEY is not set")) });
    try {
      const res = await ctx.submit();
      const id = res.body.submissionId;
      await ctx.s.runner.settled(id);

      const failed = await ctx.s.request("GET", `/api/submissions/${id}`, { cookie: ctx.student.cookie });
      assert.equal(failed.body.submission.status, "evaluation_failed");
      assert.deepEqual(failed.body.submission.error, { code: "ai_unavailable", message: "AI-assisted feedback is not available right now." });
      assert.equal(ctx.s.db.select().from(feedbackItems).all().length, 0, "nothing saved");

      const second = await ctx.submit();
      assert.equal(second.status, 409);
      assert.equal(second.body.code, "evaluation_pending");

      ctx.s.setModel(new FakeModel(answer()));
      const retry = await ctx.s.request("POST", `/api/submissions/${id}/evaluate`, { cookie: ctx.student.cookie });
      assert.equal(retry.status, 202);
      await ctx.s.runner.settled(id);
      assert.equal((await ctx.s.request("GET", `/api/submissions/${id}`, { cookie: ctx.student.cookie })).body.submission.status, "feedback_ready");

      const attempts = await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}/attempts`, { cookie: ctx.student.cookie });
      assert.equal(attempts.body.attemptsUsed, 1);
      const again = await ctx.s.request("POST", `/api/submissions/${id}/evaluate`, { cookie: ctx.student.cookie });
      assert.equal(again.status, 409);
      assert.equal(again.body.code, "already_evaluated");
    } finally {
      await ctx.s.close();
    }
  });

  test("a provider failure message never reaches the student", async () => {
    const ctx = await setup({ model: new FakeModel(new Error("secret provider detail sk-abcdef123456")) });
    try {
      const res = await ctx.submit();
      await ctx.s.runner.settled(res.body.submissionId);
      const detail = await ctx.s.request("GET", `/api/submissions/${res.body.submissionId}`, { cookie: ctx.student.cookie });
      assert.equal(detail.body.submission.status, "evaluation_failed");
      assert.ok(!JSON.stringify(detail.body).includes("secret provider detail"));
    } finally {
      await ctx.s.close();
    }
  });
});

describe("attempt limit (BR-5) and versions (BR-13)", () => {
  test("three evaluated attempts, then 409 attempt_limit; earlier attempts stay visible", async () => {
    const ctx = await setup({ model: new FakeModel(answer(0), answer(1), answer(2)) });
    try {
      const ids = [await ctx.submitAndEvaluate(), await ctx.submitAndEvaluate(), await ctx.submitAndEvaluate()];
      const fourth = await ctx.submit();
      assert.equal(fourth.status, 409);
      assert.equal(fourth.body.code, "attempt_limit");
      assert.equal(ctx.submissionCount(), 3);

      const attempts = await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}/attempts`, { cookie: ctx.student.cookie });
      assert.equal(attempts.body.maxAttempts, 3);
      assert.equal(attempts.body.attemptsRemaining, 0);
      assert.deepEqual(attempts.body.attempts.map((a: { submissionId: number }) => a.submissionId), ids);
      assert.deepEqual(attempts.body.attempts.map((a: { attemptNumber: number }) => a.attemptNumber), [1, 2, 3]);
      assert.ok(attempts.body.attempts.every((a: { status: string }) => a.status === "feedback_ready"));
      for (const id of ids) assert.equal((await ctx.s.request("GET", `/api/submissions/${id}/feedback`, { cookie: ctx.student.cookie })).status, 200);
    } finally {
      await ctx.s.close();
    }
  });

  test("the limit counts across versions; a changed version is refused; old versions stay readable", async () => {
    const ctx = await setup({ model: new FakeModel(answer(), answer(), answer()) });
    try {
      const first = await ctx.submitAndEvaluate();
      await ctx.submitAndEvaluate();

      // An administrator publishes version 2 (the previous one is retired).
      const v1 = ctx.S2.version;
      const v2 = ctx.s.db.transaction((tx) => {
        tx.update(simulationVersions).set({ status: "retired" }).where(eq(simulationVersions.id, v1.id)).run();
        const v = tx
          .insert(simulationVersions)
          .values({ simulationId: ctx.S2.sim.id, versionNumber: 2, status: "published", publishedAt: new Date(), brief: "TEST ONLY v2", starterUrl: "https://example.test/s", requiredDeliverables: ["pr_description"] })
          .returning()
          .get();
        tx.insert(simulationVersionCriteria).values({ simulationVersionId: v.id, criterionId: ctx.seed.criteria.a2.id, levelDescriptors: { notYetDemonstrated: "a", developing: "b", meets: "c", strong: "d" } }).run();
        return v;
      });

      const stale = await ctx.submit({ versionId: v1.id });
      assert.equal(stale.status, 409);
      assert.equal(stale.body.code, "version_changed");

      // The retired version the student used stays readable, with its own rubric (BR-13).
      assert.equal((await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}/versions/${v1.id}`, { cookie: ctx.student.cookie })).status, 200);
      const oldFeedback = await ctx.s.request("GET", `/api/submissions/${first}/feedback`, { cookie: ctx.student.cookie });
      assert.equal(oldFeedback.body.feedback.items[0].strongLooksLike, "TEST ONLY placeholder descriptor (A-2, level 3)");

      const third = await ctx.submit({ versionId: v2.id });
      assert.equal(third.status, 202);
      assert.equal(third.body.attemptNumber, 3);
      await ctx.s.runner.settled(third.body.submissionId);
      assert.equal((await ctx.submit({ versionId: v2.id })).body.code, "attempt_limit");
    } finally {
      await ctx.s.close();
    }
  });
});

describe("ownership: students only see their own records", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  let other: string;
  let mine: number;
  let myItem: number;
  before(async () => {
    ctx = await setup({ model: new FakeModel(answer()) });
    mine = await ctx.submitAndEvaluate();
    myItem = ctx.s.db.select().from(feedbackItems).where(eq(feedbackItems.submissionId, mine)).get()!.id;
    const b = await ctx.s.signUpStudent("b@example.test");
    completeSnapshot(ctx.s.db, ctx.seed, b.user.id);
    other = b.cookie;
  });
  after(() => ctx.s.close());

  test("another student's submission, feedback, retry and report answer exactly like a missing one", async () => {
    const missing = await ctx.s.request("GET", "/api/submissions/999999", { cookie: other });
    for (const [method, url] of [
      ["GET", `/api/submissions/${mine}`],
      ["GET", `/api/submissions/${mine}/feedback`],
      ["POST", `/api/submissions/${mine}/evaluate`],
      ["POST", `/api/feedback/${myItem}/report`],
    ] as const) {
      const res = await ctx.s.request(method, url, { cookie: other });
      assert.equal(res.status, 404, `${method} ${url}`);
      assert.deepEqual(res.body, missing.body);
    }
    assert.equal(ctx.s.db.select().from(reviews).where(eq(reviews.reason, "reported")).all().length, 0);
  });

  test("another student's attempts and dashboard show only their own data", async () => {
    const attempts = await ctx.s.request("GET", `/api/simulations/${ctx.S2.sim.id}/attempts`, { cookie: other });
    assert.equal(attempts.body.attemptsUsed, 0);
    assert.deepEqual(attempts.body.attempts, []);
    const dash = await ctx.s.request("GET", "/api/dashboard", { cookie: other });
    assert.ok(dash.body.simulations.every((s: { latestSubmission: unknown }) => s.latestSubmission === null));
  });

  test("the owner can report a feedback item once; reporting again returns the same review (BR-6)", async () => {
    const first = await ctx.s.request("POST", `/api/feedback/${myItem}/report`, { cookie: ctx.student.cookie });
    assert.equal(first.status, 201);
    assert.equal(first.body.alreadyReported, false);
    const again = await ctx.s.request("POST", `/api/feedback/${myItem}/report`, { cookie: ctx.student.cookie });
    assert.equal(again.status, 200);
    assert.equal(again.body.alreadyReported, true);
    assert.equal(again.body.reviewId, first.body.reviewId);
    const rows = ctx.s.db.select().from(reviews).where(and(eq(reviews.reason, "reported"), eq(reviews.feedbackItemId, myItem))).all();
    assert.equal(rows.length, 1);
    const fb = await ctx.s.request("GET", `/api/submissions/${mine}/feedback`, { cookie: ctx.student.cookie });
    assert.equal(fb.body.feedback.items[0].reported, true);
  });

  test("a report needs the Origin check like every state-changing request", async () => {
    const res = await ctx.s.request("POST", `/api/feedback/${myItem}/report`, { cookie: ctx.student.cookie, origin: "https://evil.example" });
    assert.equal(res.status, 403);
  });
});

describe("rate limits on AI-related endpoints", () => {
  test("submissions are limited per student", async () => {
    const ctx = await setup({ rateLimits: { submit: { max: 1, windowMs: 60_000 } } });
    try {
      assert.equal((await ctx.submit({ zip: null })).status, 422);
      const blocked = await ctx.submit();
      assert.equal(blocked.status, 429);
      assert.equal(ctx.submissionCount(), 0);
    } finally {
      await ctx.s.close();
    }
  });

  test("evaluation retries are limited per student", async () => {
    const ctx = await setup({ rateLimits: { evaluate: { max: 1, windowMs: 60_000 } } });
    try {
      const res = await ctx.submit();
      await ctx.s.runner.settled(res.body.submissionId);
      const url = `/api/submissions/${res.body.submissionId}/evaluate`;
      assert.equal((await ctx.s.request("POST", url, { cookie: ctx.student.cookie })).status, 202);
      await ctx.s.runner.settled(res.body.submissionId);
      assert.equal((await ctx.s.request("POST", url, { cookie: ctx.student.cookie })).status, 429);
    } finally {
      await ctx.s.close();
    }
  });
});

/** BR-4: no total, score, percentage, ranking, pass/fail or readiness/hiring field anywhere. */
function assertNoVerdictKeys(value: unknown, at = "body") {
  if (Array.isArray(value)) return value.forEach((v, i) => assertNoVerdictKeys(v, `${at}[${i}]`));
  if (value && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      assert.ok(!/score|total|percent|average|rank|pass|fail|ready|readiness|hire|verdict|grade/i.test(key), `forbidden key ${at}.${key}`);
      assertNoVerdictKeys(v, `${at}.${key}`);
    }
  }
}
