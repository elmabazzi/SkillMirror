import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { strToU8, zipSync } from "fflate";
import { simulations, simulationVersions, skillAreas, submissions } from "../db/schema";
import type { Db } from "../db/types";
import { seedDevContent } from "../devtools/devData";
import { startTestServer } from "../test/http";

// What students can and cannot see of simulation versions (BR-13, docs/flow-1.md §4):
// retired versions, simulations without a published version (S1 and S3 in v1), and
// drafts in listings and overviews. Content is the development placeholder seed
// (S2 v1 published; S1 and S3 have no version). Extra versions here are TEST-ONLY.

type Server = Awaited<ReturnType<typeof startTestServer>>;
const DEV = {} as NodeJS.ProcessEnv;
const DRAFT_MARK = "TEST-ONLY-DRAFT-CONTENT";

const simByCode = (db: Db, code: string) => db.select().from(simulations).where(eq(simulations.code, code)).get()!;

function addVersion(db: Db, simulationId: number, versionNumber: number, status: "draft" | "published" | "retired") {
  return db
    .insert(simulationVersions)
    .values({
      simulationId,
      versionNumber,
      status,
      summary: `${DRAFT_MARK} summary v${versionNumber}`,
      brief: `${DRAFT_MARK} brief v${versionNumber}`,
      starterUrl: "https://example.test/draft-starter",
      requiredDeliverables: ["pr_description"],
      publishedAt: status === "draft" ? null : new Date(),
    })
    .returning()
    .get();
}

function submissionForm(versionId: number | null, deliverables: Record<string, string>) {
  const form = new FormData();
  if (versionId !== null) form.append("simulationVersionId", String(versionId));
  form.append("writtenDeliverables", JSON.stringify(deliverables));
  form.append("aiUsed", "false");
  form.append("zip", new Blob([new Uint8Array(zipSync({ "src/app.js": strToU8("console.log('TEST ONLY');") }))]), "code.zip");
  return form;
}

const s2Deliverables = { bug_notes: "TEST ONLY notes", pr_description: "TEST ONLY description" };

async function studentWithSnapshot(s: Server, email: string) {
  const { cookie, user } = await s.signUpStudent(email);
  const areas = s.db.select({ id: skillAreas.id }).from(skillAreas).all();
  const res = await s.request("POST", "/api/snapshots", {
    cookie,
    body: { interests: "TEST ONLY", goal: "explore", weeklyHours: 3, ratings: areas.map((a) => ({ skillAreaId: a.id, rating: 2 })) },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { cookie, user };
}

describe("retired versions: only students who submitted against them can read them", () => {
  let s: Server;
  let s2Id: number;
  let v1Id: number;
  let v2Id: number;
  let submitter: { cookie: string; user: { id: number } };
  let newcomer: { cookie: string };

  before(async () => {
    s = await startTestServer();
    seedDevContent(s.db, DEV);
    const s2 = simByCode(s.db, "S2");
    s2Id = s2.id;
    v1Id = s.db.select().from(simulationVersions).where(eq(simulationVersions.simulationId, s2.id)).get()!.id;

    // The submitter submits against v1 (its evaluation fails: the default fake model has no answers).
    submitter = await studentWithSnapshot(s, "submitter@example.test");
    const res = await s.request("POST", `/api/simulations/${s2Id}/submissions`, { cookie: submitter.cookie, form: submissionForm(v1Id, s2Deliverables) });
    assert.equal(res.status, 202, JSON.stringify(res.body));
    await s.runner.settled(res.body.submissionId);

    // v1 is retired and v2 published, in one transaction (TEST-ONLY content).
    v2Id = s.db.transaction((tx) => {
      tx.update(simulationVersions).set({ status: "retired" }).where(eq(simulationVersions.id, v1Id)).run();
      return addVersion(tx as unknown as Db, s2Id, 2, "published").id;
    });

    newcomer = await studentWithSnapshot(s, "newcomer@example.test");
  });
  after(() => s.close());

  const urls = (versionId: number) => [`/api/simulations/${s2Id}/versions/${versionId}`, `/api/simulations/${s2Id}/versions/${versionId}/rubric`];

  test("a student who never submitted against the retired version gets 404 on it and on its rubric", async () => {
    for (const url of urls(v1Id)) {
      const res = await s.request("GET", url, { cookie: newcomer.cookie });
      assert.equal(res.status, 404, url);
      assert.equal(res.body.code, "not_found");
      assert.ok(!JSON.stringify(res.body).includes("PLACEHOLDER"), "no content of the retired version");
    }
  });

  test("the same student can read the new published version", async () => {
    for (const url of urls(v2Id)) assert.equal((await s.request("GET", url, { cookie: newcomer.cookie })).status, 200, url);
  });

  test("the student who submitted against the retired version can still read it and its rubric (BR-13)", async () => {
    const version = await s.request("GET", urls(v1Id)[0]!, { cookie: submitter.cookie });
    assert.equal(version.status, 200);
    assert.equal(version.body.version.id, v1Id);
    assert.equal(version.body.version.status, "retired");
    const rubric = await s.request("GET", urls(v1Id)[1]!, { cookie: submitter.cookie });
    assert.equal(rubric.status, 200);
    assert.equal(rubric.body.rubric.criteria.length, 8);
    // ...and the new published one.
    assert.equal((await s.request("GET", urls(v2Id)[0]!, { cookie: submitter.cookie })).status, 200);
  });

  test("access to a retired version is per student: the submitter's access does not extend to others", async () => {
    const third = await studentWithSnapshot(s, "third@example.test");
    assert.equal((await s.request("GET", urls(v1Id)[0]!, { cookie: third.cookie })).status, 404);
  });

  test("nobody can submit to the retired version (409 version_changed, nothing stored)", async () => {
    const before_ = s.db.select().from(submissions).all().length;
    for (const cookie of [newcomer.cookie, submitter.cookie]) {
      const res = await s.request("POST", `/api/simulations/${s2Id}/submissions`, { cookie, form: submissionForm(v1Id, s2Deliverables) });
      assert.equal(res.status, 409);
      assert.equal(res.body.code, "version_changed");
    }
    assert.equal(s.db.select().from(submissions).all().length, before_);
  });
});

describe("simulations without a published version (S1, S3): students cannot submit", () => {
  let s: Server;
  let student: { cookie: string; user: { id: number } };
  let s2VersionId: number;
  let s1DraftId: number;

  before(async () => {
    s = await startTestServer();
    seedDevContent(s.db, DEV);
    student = await studentWithSnapshot(s, "student@example.test");
    s2VersionId = s.db.select().from(simulationVersions).where(eq(simulationVersions.simulationId, simByCode(s.db, "S2").id)).get()!.id;
    // A TEST-ONLY draft of S1: S1 still has no published version.
    s1DraftId = addVersion(s.db, simByCode(s.db, "S1").id, 1, "draft").id;
  });
  after(() => s.close());

  const submissionCount = () => s.db.select().from(submissions).all().length;

  for (const code of ["S1", "S3"] as const) {
    test(`${code} is listed as not available, with no published version`, async () => {
      const sim = simByCode(s.db, code);
      const overview = await s.request("GET", `/api/simulations/${sim.id}`, { cookie: student.cookie });
      assert.equal(overview.status, 200);
      assert.equal(overview.body.simulation.available, false);
      assert.equal(overview.body.simulation.publishedVersion, null);
    });

    test(`${code}: no version id → 422; another simulation's published version → 404; nothing stored`, async () => {
      const sim = simByCode(s.db, code);
      const missing = await s.request("POST", `/api/simulations/${sim.id}/submissions`, { cookie: student.cookie, form: submissionForm(null, { pr_description: "x" }) });
      assert.equal(missing.status, 422);
      assert.ok(missing.body.errors.some((e: { field: string }) => e.field === "simulationVersionId"));

      const borrowed = await s.request("POST", `/api/simulations/${sim.id}/submissions`, { cookie: student.cookie, form: submissionForm(s2VersionId, s2Deliverables) });
      assert.equal(borrowed.status, 404);

      const unknown = await s.request("POST", `/api/simulations/${sim.id}/submissions`, { cookie: student.cookie, form: submissionForm(999_999, { pr_description: "x" }) });
      assert.equal(unknown.status, 404);
      assert.equal(submissionCount(), 0);
    });
  }

  test("S1's draft version cannot be submitted to (409 version_changed, no attempt used)", async () => {
    const s1 = simByCode(s.db, "S1");
    const res = await s.request("POST", `/api/simulations/${s1.id}/submissions`, { cookie: student.cookie, form: submissionForm(s1DraftId, { pr_description: "TEST ONLY" }) });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, "version_changed");
    assert.equal(submissionCount(), 0);
    const attempts = await s.request("GET", `/api/simulations/${s1.id}/attempts`, { cookie: student.cookie });
    assert.equal(attempts.body.attemptsUsed, 0);
  });

  test("S1's draft version and its rubric are not readable by the student (404)", async () => {
    const s1 = simByCode(s.db, "S1");
    for (const url of [`/api/simulations/${s1.id}/versions/${s1DraftId}`, `/api/simulations/${s1.id}/versions/${s1DraftId}/rubric`]) {
      assert.equal((await s.request("GET", url, { cookie: student.cookie })).status, 404, url);
    }
  });
});

describe("listings and overviews never expose drafts or unpublished content to students", () => {
  let s: Server;
  let student: { cookie: string };
  let draftIds: number[];

  before(async () => {
    s = await startTestServer();
    seedDevContent(s.db, DEV);
    student = await studentWithSnapshot(s, "student@example.test");
    // TEST-ONLY drafts: a new S2 draft next to the published v1, and a draft of S1 and of S3.
    draftIds = [
      addVersion(s.db, simByCode(s.db, "S2").id, 2, "draft").id,
      addVersion(s.db, simByCode(s.db, "S1").id, 1, "draft").id,
      addVersion(s.db, simByCode(s.db, "S3").id, 1, "draft").id,
    ];
  });
  after(() => s.close());

  /** Fails if a response mentions draft content or any draft version id. */
  function assertNoDraft(body: unknown, label: string) {
    const text = JSON.stringify(body);
    assert.ok(!text.includes(DRAFT_MARK), `${label} exposes draft content`);
    assert.ok(!text.includes('"draft"'), `${label} exposes a draft status`);
    // Version ids appear only as publishedVersion.id; none of them may be a draft's.
    const versionIds = collectVersionIds(body);
    for (const id of draftIds) assert.ok(!versionIds.includes(id), `${label} exposes draft version ${id}`);
  }

  function collectVersionIds(value: unknown, found: number[] = []): number[] {
    if (Array.isArray(value)) value.forEach((v) => collectVersionIds(v, found));
    else if (value && typeof value === "object") {
      for (const [key, v] of Object.entries(value)) {
        if (key === "publishedVersion" && v && typeof v === "object" && typeof (v as { id?: unknown }).id === "number") found.push((v as { id: number }).id);
        collectVersionIds(v, found);
      }
    }
    return found;
  }

  test("GET /api/simulations lists only the published S2 version; S1 and S3 are not available", async () => {
    const res = await s.request("GET", "/api/simulations", { cookie: student.cookie });
    assert.equal(res.status, 200);
    assertNoDraft(res.body, "listing");
    const byCode = Object.fromEntries(res.body.simulations.map((x: { code: string }) => [x.code, x]));
    assert.equal(byCode.S2.available, true);
    assert.equal(byCode.S2.publishedVersion.versionNumber, 1);
    for (const code of ["S1", "S3"]) {
      assert.equal(byCode[code].available, false);
      assert.equal(byCode[code].publishedVersion, null);
    }
  });

  test("each overview shows only the published version and its summary", async () => {
    for (const code of ["S1", "S2", "S3"]) {
      const sim = simByCode(s.db, code);
      const res = await s.request("GET", `/api/simulations/${sim.id}`, { cookie: student.cookie });
      assert.equal(res.status, 200);
      assertNoDraft(res.body, `overview ${code}`);
      if (code === "S2") {
        const published = s.db
          .select()
          .from(simulationVersions)
          .where(and(eq(simulationVersions.simulationId, sim.id), eq(simulationVersions.status, "published")))
          .get()!;
        assert.equal(res.body.simulation.publishedVersion.id, published.id);
        assert.ok(res.body.simulation.publishedVersion.summary.startsWith("PLACEHOLDER"));
      } else {
        assert.equal(res.body.simulation.publishedVersion, null);
      }
    }
  });

  test("the dashboard shows only availability; no draft is mentioned", async () => {
    const res = await s.request("GET", "/api/dashboard", { cookie: student.cookie });
    assert.equal(res.status, 200);
    assertNoDraft(res.body, "dashboard");
    const available = Object.fromEntries(res.body.simulations.map((x: { code: string; available: boolean }) => [x.code, x.available]));
    assert.deepEqual(available, { S1: false, S2: true, S3: false });
  });

  test("every draft version and its rubric answer 404 to the student", async () => {
    for (const id of draftIds) {
      const simId = s.db.select().from(simulationVersions).where(eq(simulationVersions.id, id)).get()!.simulationId;
      for (const url of [`/api/simulations/${simId}/versions/${id}`, `/api/simulations/${simId}/versions/${id}/rubric`]) {
        const res = await s.request("GET", url, { cookie: student.cookie });
        assert.equal(res.status, 404, url);
        assertNoDraft(res.body, url);
      }
    }
  });
});
