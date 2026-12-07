import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { PLACEHOLDER_FEEDBACK_LABEL, PlaceholderEvaluator } from "../ai/placeholderEvaluator";
import { s2Content, S2_CONTENT_ID, s2StarterUrl } from "../content/s2FixItInProduction";
import { simulations, simulationVersionCriteria, simulationVersions, submissions, users } from "../db/schema";
import type { Db } from "../db/types";
import { completeDevSnapshot, seedDevContent } from "../devtools/devData";
import { s2RubricCodes } from "../devtools/placeholderContent";
import { createTestDb } from "../test/helpers";
import { startTestServer } from "../test/http";
import { extractCodeFiles } from "./codeArchive";
import { ContentVersionError, createDraftVersion, latestDraft, publishVersion } from "./contentVersions";

const testEnv = { NODE_ENV: "test" } as NodeJS.ProcessEnv;
const starterZipPath = path.resolve(import.meta.dirname, "../../../frontend/public/starters", `${S2_CONTENT_ID}.zip`);

function addUser(db: Db, email: string, role: "student" | "content_author" | "administrator") {
  const now = new Date();
  return db.insert(users).values({ email, role, ageConfirmedAt: now, termsAcceptedAt: now }).returning().get();
}

function s2Versions(db: Db) {
  const s2 = db.select().from(simulations).where(eq(simulations.code, "S2")).get()!;
  return db.select().from(simulationVersions).where(eq(simulationVersions.simulationId, s2.id)).all();
}

describe("the real S2 content", () => {
  test("uses exactly the S2 rubric criteria with four non-empty level descriptors each (BR-3)", () => {
    assert.deepEqual(Object.keys(s2Content.levelDescriptors).sort(), [...s2RubricCodes].sort());
    for (const levels of Object.values(s2Content.levelDescriptors)) {
      assert.deepEqual(Object.keys(levels).sort(), ["developing", "meets", "notYetDemonstrated", "strong"]);
      for (const text of Object.values(levels)) assert.ok(text.trim().length > 40, text);
    }
  });

  test("is real content: no placeholder label, fictional scenario (BR-14), AI-use and submission rules stated", () => {
    const all = [s2Content.summary, s2Content.brief, ...Object.values(s2Content.levelDescriptors).flatMap(Object.values)].join("\n");
    assert.doesNotMatch(all, /PLACEHOLDER|TEST ONLY/);
    assert.match(s2Content.brief, /fictional/);
    assert.match(s2Content.brief, /AI tools/);
    assert.match(s2Content.brief, /Not both/);
    assert.match(s2Content.brief, /three evaluated attempts/);
    assert.match(s2Content.brief, /no timer/i);
    assert.match(s2Content.brief, /an estimate, not a grade/);
    assert.doesNotMatch(all, /\bscore\b|pass\/fail|job-ready|hire/i, "no verdicts in the content (BR-4)");
    assert.deepEqual(s2Content.requiredDeliverables, ["bug_notes", "pr_description"]);
    assert.equal(s2Content.starterUrl, s2StarterUrl);
  });

  test("the starter ZIP exists and is accepted by the submission checks as it is", () => {
    const files = extractCodeFiles(new Uint8Array(readFileSync(starterZipPath)));
    const paths = files.map((f) => f.path).sort();
    assert.ok(paths.includes("src/lib/filterProducts.ts"), paths.join(", "));
    assert.ok(paths.includes("src/lib/filterProducts.test.ts"));
    assert.ok(!paths.some((p) => /AUTHOR-NOTES|node_modules/.test(p)), "the answer key is never in the starter");
    assert.ok(files.length <= 25, "room for the student's own files within the 40-file limit");
  });
});

describe("versioning (BR-13): a draft, then an administrator's approval", () => {
  function setup() {
    const db = createTestDb();
    seedDevContent(db, testEnv); // placeholder S2 version 1, published
    return db;
  }

  test("creates the next version as a draft with the published criteria, once", () => {
    const db = setup();
    const first = createDraftVersion(db, "S2", s2Content);
    assert.equal(first.outcome, "created");
    assert.equal(first.versionNumber, 2);
    const v2 = s2Versions(db).find((v) => v.id === first.versionId)!;
    assert.equal(v2.status, "draft");
    assert.equal(v2.publishedAt, null);
    assert.equal(v2.approvedBy, null);
    assert.equal(db.select().from(simulationVersionCriteria).where(eq(simulationVersionCriteria.simulationVersionId, v2.id)).all().length, 8);
    // Version 1 is untouched.
    assert.equal(s2Versions(db).find((v) => v.versionNumber === 1)!.status, "published");

    assert.equal(createDraftVersion(db, "S2", s2Content).outcome, "draft_exists");
    assert.equal(s2Versions(db).length, 2);
  });

  test("an unpublished draft is updated in place when the content changes; a published version never is", () => {
    const db = setup();
    const first = createDraftVersion(db, "S2", s2Content);
    const changed = { ...s2Content, summary: `${s2Content.summary} (revised)`, levelDescriptors: { ...s2Content.levelDescriptors, "W-1": { ...s2Content.levelDescriptors["W-1"]!, strong: "Revised strong descriptor for W-1, long enough to be meaningful." } } };
    const updated = createDraftVersion(db, "S2", changed);
    assert.deepEqual(updated, { outcome: "draft_updated", versionId: first.versionId, versionNumber: 2 });
    const v2 = s2Versions(db).find((v) => v.id === first.versionId)!;
    assert.equal(v2.status, "draft");
    assert.match(v2.summary, /\(revised\)$/);
    const rows = db.select().from(simulationVersionCriteria).where(eq(simulationVersionCriteria.simulationVersionId, v2.id)).all();
    assert.equal(rows.length, 8);
    assert.ok(rows.some((r) => r.levelDescriptors.strong.startsWith("Revised strong descriptor")));
    assert.equal(s2Versions(db).length, 2, "no extra version");
    // Version 1 (published) is never touched.
    assert.doesNotMatch(s2Versions(db).find((v) => v.versionNumber === 1)!.summary, /revised/);
  });

  test("refuses a rubric that differs from the published criteria", () => {
    const db = setup();
    const { "W-1": _dropped, ...fewer } = s2Content.levelDescriptors;
    assert.throws(() => createDraftVersion(db, "S2", { ...s2Content, levelDescriptors: fewer }), ContentVersionError);
    // The starter must be a local ZIP the website serves, never an outside link.
    for (const starterUrl of ["https://example.com/starter", "/starters/x.exe", "/other/x.zip", ""]) {
      assert.throws(() => createDraftVersion(db, "S2", { ...s2Content, starterUrl }), /starter URL must be a local ZIP/);
    }
    assert.throws(
      () => createDraftVersion(db, "S2", { ...s2Content, levelDescriptors: { ...fewer, "C-1": s2Content.levelDescriptors["W-1"]! } }),
      ContentVersionError,
    );
    assert.equal(s2Versions(db).length, 1, "nothing was created");
  });

  test("only an active administrator can publish; students and content authors cannot", () => {
    const db = setup();
    const draft = createDraftVersion(db, "S2", s2Content);
    for (const role of ["student", "content_author"] as const) {
      const user = addUser(db, `${role}@example.test`, role);
      assert.throws(() => publishVersion(db, draft.versionId, user.id), /Only an active administrator/);
    }
    const leaving = addUser(db, "leaving-admin@example.test", "administrator");
    db.update(users).set({ deletionRequestedAt: new Date() }).where(eq(users.id, leaving.id)).run();
    assert.throws(() => publishVersion(db, draft.versionId, leaving.id), /Only an active administrator/);
    assert.equal(s2Versions(db).find((v) => v.id === draft.versionId)!.status, "draft");
  });

  test("publishing retires the previous version in the same step and records the approver", () => {
    const db = setup();
    const admin = addUser(db, "admin@example.test", "administrator");
    const draft = createDraftVersion(db, "S2", s2Content);
    const result = publishVersion(db, draft.versionId, admin.id);
    const versions = s2Versions(db);
    assert.deepEqual(versions.map((v) => [v.versionNumber, v.status]).sort(), [[1, "retired"], [2, "published"]]);
    const v2 = versions.find((v) => v.versionNumber === 2)!;
    assert.equal(v2.approvedBy, admin.id);
    assert.ok(v2.publishedAt);
    assert.equal(result.retiredVersionId, versions.find((v) => v.versionNumber === 1)!.id);

    assert.throws(() => publishVersion(db, draft.versionId, admin.id), /only a draft can be published/);
    assert.equal(latestDraft(db, "S2"), null);
    assert.equal(createDraftVersion(db, "S2", s2Content).outcome, "already_published");
  });
});

describe("Flow 1 with the real S2 content and the placeholder evaluator", () => {
  test("invalid work uses no attempt; the starter submitted with notes gets labelled placeholder feedback", async () => {
    const s = await startTestServer({ model: new PlaceholderEvaluator(testEnv) });
    try {
      seedDevContent(s.db, testEnv);
      const admin = addUser(s.db, "admin@example.test", "administrator");
      publishVersion(s.db, createDraftVersion(s.db, "S2", s2Content).versionId, admin.id);
      const student = await s.signUpStudent("student@example.test");
      completeDevSnapshot(s.db, "student@example.test", testEnv);

      const s2 = s.db.select().from(simulations).where(eq(simulations.code, "S2")).get()!;
      const v2 = s.db
        .select()
        .from(simulationVersions)
        .where(and(eq(simulationVersions.simulationId, s2.id), eq(simulationVersions.status, "published")))
        .get()!;
      const brief = await s.request("GET", `/api/simulations/${s2.id}/versions/${v2.id}`, { cookie: student.cookie });
      assert.equal(brief.status, 200);
      assert.match(JSON.stringify(brief.body), /Fernbrook Supply Co\./);

      const form = (deliverables: Record<string, string>) => {
        const f = new FormData();
        f.append("simulationVersionId", String(v2.id));
        f.append("writtenDeliverables", JSON.stringify(deliverables));
        f.append("aiUsed", "false");
        f.append("zip", new Blob([readFileSync(starterZipPath)], { type: "application/zip" }), "fernbrook-shop.zip");
        return f;
      };
      const notes = "TEST ONLY notes. ".repeat(30);

      const invalid = await s.request("POST", `/api/simulations/${s2.id}/submissions`, { cookie: student.cookie, form: form({ pr_description: notes }) });
      assert.equal(invalid.status, 422);
      assert.equal(s.db.select().from(submissions).all().length, 0, "a rejected submission uses no attempt (BR-5)");

      const res = await s.request("POST", `/api/simulations/${s2.id}/submissions`, {
        cookie: student.cookie,
        form: form({ bug_notes: notes, pr_description: notes }),
      });
      assert.equal(res.status, 202, JSON.stringify(res.body));
      assert.equal(res.body.attemptNumber, 1);
      await s.runner.settled(res.body.submissionId);

      const fb = await s.request("GET", `/api/submissions/${res.body.submissionId}/feedback`, { cookie: student.cookie });
      assert.equal(fb.status, 200, JSON.stringify(fb.body));
      const items = fb.body.feedback.items as { criterionCode: string; level: number; evidence: string; tryThis: string }[];
      assert.deepEqual(items.map((i) => i.criterionCode).sort(), [...s2RubricCodes].sort());
      for (const item of items) {
        assert.ok(item.evidence.startsWith(PLACEHOLDER_FEEDBACK_LABEL), item.evidence);
        assert.ok(item.tryThis.startsWith(PLACEHOLDER_FEEDBACK_LABEL), item.tryThis);
      }
      // The unchanged starter does not normalise the search text yet.
      assert.equal(items.find((i) => i.criterionCode === "J-1")!.level, 1);
      assert.equal(fb.body.feedback.attemptsUsed, 1);
      assert.equal(fb.body.feedback.attemptsRemaining, 2);
    } finally {
      await s.close();
    }
  });
});
