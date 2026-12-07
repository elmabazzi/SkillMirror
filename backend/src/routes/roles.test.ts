import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { strToU8, zipSync } from "fflate";
import { feedbackItems, simulations, simulationVersions, skillAreas, snapshots, submissions, users } from "../db/schema";
import { DEV_ACCOUNTS, seedDevAccounts } from "../devtools/devAccounts";
import { seedDevContent } from "../devtools/devData";
import { s2RubricCodes } from "../devtools/placeholderContent";
import { FakeModel } from "../test/helpers";
import { startTestServer } from "../test/http";

// The role permission matrix (rules-and-flows §2, docs/flow-1.md §4), checked with the
// development accounts that `db:seed-dev` creates (student, content author, administrator),
// signed in through the real sign-in endpoint.
//
// What "staff-only" means in v1: there are no staff screens or staff endpoints yet. Staff
// differ from students only in test mode: they can read DRAFT versions and their rubrics,
// and read content without a snapshot. Students cannot. Staff in turn get 403 on every
// student-only endpoint, including a student's own records (no access to student data).

const PASSWORD = "TEST-ONLY-dev-password";
const DEV = {} as NodeJS.ProcessEnv;

type Server = Awaited<ReturnType<typeof startTestServer>>;

describe("role permission matrix with the seeded development accounts", () => {
  let s: Server;
  const cookies: Record<"student" | "author" | "admin" | "other", string> = { student: "", author: "", admin: "", other: "" };
  let s2Id: number;
  let publishedId: number;
  let draftId: number;
  let areas: { id: number }[];

  before(async () => {
    const criteria = s2RubricCodes.map((code) => ({
      criterion_code: code,
      level: 2,
      evidence: `TEST ONLY evidence for ${code}.`,
      suggestion: `TEST ONLY suggestion for ${code}.`,
      confidence: "high",
    }));
    s = await startTestServer({ model: new FakeModel({ criteria }) });
    seedDevContent(s.db, DEV);
    const results = await seedDevAccounts(s.db, s.auth, { password: PASSWORD, env: DEV });
    assert.ok(results.every((r) => r.outcome === "created"));

    cookies.student = (await s.signIn("student@skillmirror.test", PASSWORD)).cookie;
    cookies.author = (await s.signIn("author@skillmirror.test", PASSWORD)).cookie;
    cookies.admin = (await s.signIn("admin@skillmirror.test", PASSWORD)).cookie;
    cookies.other = (await s.signUpStudent("other-student@example.test")).cookie;

    const s2 = s.db.select().from(simulations).where(eq(simulations.code, "S2")).get()!;
    s2Id = s2.id;
    publishedId = s.db.select().from(simulationVersions).where(eq(simulationVersions.simulationId, s2.id)).get()!.id;
    // TEST-ONLY draft version of S2.
    draftId = s.db
      .insert(simulationVersions)
      .values({ simulationId: s2.id, versionNumber: 2, status: "draft", brief: "TEST ONLY draft", starterUrl: "https://example.test/s", requiredDeliverables: ["pr_description"] })
      .returning()
      .get().id;
    areas = s.db.select({ id: skillAreas.id }).from(skillAreas).all();
  });
  after(() => s.close());

  const snapshotBody = () => ({
    interests: "TEST ONLY interests",
    goal: "explore",
    weeklyHours: 4,
    ratings: areas.map((a) => ({ skillAreaId: a.id, rating: 2 })),
  });

  const submissionForm = () => {
    const form = new FormData();
    form.append("simulationVersionId", String(publishedId));
    form.append("writtenDeliverables", JSON.stringify({ bug_notes: "TEST ONLY notes", pr_description: "TEST ONLY description" }));
    form.append("aiUsed", "false");
    form.append("zip", new Blob([new Uint8Array(zipSync({ "src/app.js": strToU8("console.log('TEST ONLY');") }))]), "code.zip");
    return form;
  };

  const staff = [
    ["content author", "author", "content_author"],
    ["administrator", "admin", "administrator"],
  ] as const;

  test("each account signs in and /api/auth/me reports its server-defined role", async () => {
    for (const { email, role } of DEV_ACCOUNTS) {
      const key = role === "student" ? "student" : role === "content_author" ? "author" : "admin";
      const me = await s.request("GET", "/api/auth/me", { cookie: cookies[key] });
      assert.equal(me.status, 200);
      assert.deepEqual([me.body.user.email, me.body.user.role], [email, role]);
    }
  });

  test("a role can never be chosen at sign-up", async () => {
    const res = await s.request("POST", "/api/auth/sign-up", { body: s.signUpBody("wants-admin@example.test", { role: "administrator" }) });
    assert.equal(res.status, 422);
    assert.equal(s.db.select().from(users).where(eq(users.email, "wants-admin@example.test")).get(), undefined);
  });

  test("the seeded student starts without a snapshot: content needs one first (BR-1)", async () => {
    const status = await s.request("GET", "/api/snapshots/status", { cookie: cookies.student });
    assert.equal(status.body.completed, false);
    for (const url of [`/api/simulations/${s2Id}/versions/${publishedId}`, `/api/simulations/${s2Id}/versions/${publishedId}/rubric`]) {
      const res = await s.request("GET", url, { cookie: cookies.student });
      assert.equal(res.status, 409, url);
      assert.equal(res.body.code, "snapshot_required");
    }
  });

  for (const [label, key] of staff) {
    test(`${label}: 403 on the dashboard and all snapshot endpoints; no snapshot is ever stored`, async () => {
      const cookie = cookies[key];
      for (const [method, url] of [
        ["GET", "/api/dashboard"],
        ["GET", "/api/snapshots/status"],
        ["GET", "/api/snapshots/questions"],
        ["POST", "/api/snapshots"],
      ] as const) {
        const res = await s.request(method, url, { cookie, body: method === "POST" ? snapshotBody() : undefined });
        assert.equal(res.status, 403, `${method} ${url}`);
        assert.equal(res.body.code, "forbidden");
      }
      assert.equal(s.db.select().from(snapshots).all().length, 0);
    });

    test(`${label}: reads published and draft content in test mode, without a snapshot`, async () => {
      const cookie = cookies[key];
      for (const url of [
        "/api/simulations",
        `/api/simulations/${s2Id}`,
        `/api/simulations/${s2Id}/versions/${publishedId}`,
        `/api/simulations/${s2Id}/versions/${publishedId}/rubric`,
        `/api/simulations/${s2Id}/versions/${draftId}`,
        `/api/simulations/${s2Id}/versions/${draftId}/rubric`,
      ]) {
        assert.equal((await s.request("GET", url, { cookie })).status, 200, url);
      }
    });

    test(`${label}: cannot see attempts or submit (403, nothing stored)`, async () => {
      const cookie = cookies[key];
      assert.equal((await s.request("GET", `/api/simulations/${s2Id}/attempts`, { cookie })).status, 403);
      const res = await s.request("POST", `/api/simulations/${s2Id}/submissions`, { cookie, form: submissionForm() });
      assert.equal(res.status, 403);
      assert.equal(s.db.select().from(submissions).all().length, 0);
    });
  }

  describe("after the student completes the snapshot and submits S2", () => {
    let submissionId: number;
    let itemId: number;

    before(async () => {
      const snap = await s.request("POST", "/api/snapshots", { cookie: cookies.student, body: snapshotBody() });
      assert.equal(snap.status, 201, JSON.stringify(snap.body));
      const res = await s.request("POST", `/api/simulations/${s2Id}/submissions`, { cookie: cookies.student, form: submissionForm() });
      assert.equal(res.status, 202, JSON.stringify(res.body));
      submissionId = res.body.submissionId;
      await s.runner.settled(submissionId);
      itemId = s.db.select().from(feedbackItems).where(eq(feedbackItems.submissionId, submissionId)).get()!.id;
    });

    const studentData = () =>
      [
        ["GET", `/api/submissions/${submissionId}`],
        ["GET", `/api/submissions/${submissionId}/feedback`],
        ["POST", `/api/submissions/${submissionId}/evaluate`],
        ["POST", `/api/feedback/${itemId}/report`],
      ] as const;

    test("student: own dashboard, snapshot, content, attempts, submission and feedback", async () => {
      const cookie = cookies.student;
      const dash = await s.request("GET", "/api/dashboard", { cookie });
      assert.equal(dash.status, 200);
      assert.equal(dash.body.snapshotCompleted, true);
      assert.equal((await s.request("GET", "/api/snapshots/questions", { cookie })).body.completed, true);
      assert.equal((await s.request("GET", `/api/simulations/${s2Id}/versions/${publishedId}`, { cookie })).status, 200);
      assert.equal((await s.request("GET", `/api/simulations/${s2Id}/versions/${publishedId}/rubric`, { cookie })).status, 200);
      assert.equal((await s.request("GET", `/api/simulations/${s2Id}/attempts`, { cookie })).status, 200);
      assert.equal((await s.request("GET", `/api/submissions/${submissionId}`, { cookie })).status, 200);
      assert.equal((await s.request("GET", `/api/submissions/${submissionId}/feedback`, { cookie })).status, 200);
      // Already evaluated: the retry is refused for that reason, not for access.
      const retry = await s.request("POST", `/api/submissions/${submissionId}/evaluate`, { cookie });
      assert.equal(retry.status, 409);
      assert.equal(retry.body.code, "already_evaluated");
      assert.equal((await s.request("POST", `/api/feedback/${itemId}/report`, { cookie })).status, 201);
    });

    test("student: no staff-only reading (draft versions and their rubrics → 404)", async () => {
      for (const url of [`/api/simulations/${s2Id}/versions/${draftId}`, `/api/simulations/${s2Id}/versions/${draftId}/rubric`]) {
        assert.equal((await s.request("GET", url, { cookie: cookies.student })).status, 404, url);
      }
    });

    for (const [label, key] of staff) {
      test(`${label}: 403 on the student's submission, feedback, retry and report`, async () => {
        for (const [method, url] of studentData()) {
          const res = await s.request(method, url, { cookie: cookies[key] });
          assert.equal(res.status, 403, `${method} ${url}`);
          assert.ok(!JSON.stringify(res.body).includes("TEST ONLY"), "no student data in the answer");
        }
      });
    }

    test("another student: the seeded student's records answer 404, like missing ones", async () => {
      for (const [method, url] of studentData()) {
        const res = await s.request(method, url, { cookie: cookies.other });
        assert.equal(res.status, 404, `${method} ${url}`);
        assert.equal(res.body.code, "not_found");
      }
    });

    test("only the student has a snapshot; staff still have none", () => {
      const owners = s.db.select({ email: users.email }).from(snapshots).innerJoin(users, eq(snapshots.userId, users.id)).all();
      assert.deepEqual(owners.map((o) => o.email), ["student@skillmirror.test"]);
    });
  });
});
