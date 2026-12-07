import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import Database from "better-sqlite3";
import { verifyPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { strToU8, zipSync } from "fflate";
import {
  careerPaths,
  rubricCriteria,
  simulations,
  simulationVersionCriteria,
  simulationVersions,
  skillAreas,
  snapshotRatings,
  snapshots,
  users,
} from "../db/schema";
import type { Db } from "../db/types";
import { createTestDb, FakeModel } from "../test/helpers";
import { createAccountWithPassword, startTestServer, TEST_AUTH_SECRET } from "../test/http";
import { s2StarterUrl } from "../content/s2FixItInProduction";
import { assertNotProduction, completeDevSnapshot, DevToolError, repairPlaceholderStarterUrl, seedDevContent } from "./devData";
import { OLD_PLACEHOLDER_STARTER_URL, PLACEHOLDER, s2RubricCodes, skillProfile } from "./placeholderContent";

const PRODUCTION = { NODE_ENV: "production" } as NodeJS.ProcessEnv;
const DEV = {} as NodeJS.ProcessEnv;

const tableCounts = (db: Db) =>
  Object.fromEntries(
    ["career_paths", "skill_areas", "rubric_criteria", "simulations", "simulation_versions", "simulation_version_criteria", "snapshots", "snapshot_ratings"].map(
      (t) => [t, db.get<{ n: number }>(sql.raw(`SELECT count(*) AS n FROM ${t}`))!.n],
    ),
  );

function addUser(db: Db, email: string, role: "student" | "content_author" | "administrator" = "student") {
  const now = new Date();
  return db.insert(users).values({ email, role, ageConfirmedAt: now, termsAcceptedAt: now }).returning().get();
}

describe("db:seed-dev (seedDevContent)", () => {
  test("creates the documented skill profile, S1–S3 and one published S2 version", () => {
    const db = createTestDb();
    const result = seedDevContent(db, DEV);
    assert.equal(result.created, true);

    const path_ = db.select().from(careerPaths).get()!;
    assert.equal(path_.name, "Junior Frontend Developer");

    // 8 skill areas, 11 criteria, each criterion under the area rules-and-flows §6 maps it to.
    const areas = db.select().from(skillAreas).all();
    assert.equal(areas.length, 8);
    const criteria = db.select({ code: rubricCriteria.code, area: skillAreas.name }).from(rubricCriteria).innerJoin(skillAreas, eq(rubricCriteria.skillAreaId, skillAreas.id)).all();
    assert.equal(criteria.length, 11);
    for (const { area, criteria: expected } of skillProfile) {
      for (const c of expected) assert.equal(criteria.find((r) => r.code === c.code)?.area, area, c.code);
    }

    const sims = db.select().from(simulations).all();
    assert.deepEqual(sims.map((s) => [s.code, s.title]), [["S1", "Ship the Component"], ["S2", "Fix It in Production"], ["S3", "Wire Up the Feature"]]);

    const versions = db.select().from(simulationVersions).all();
    assert.equal(versions.length, 1, "only S2 has a version; S1 and S3 are not available");
    const v = versions[0]!;
    assert.equal(v.simulationId, sims.find((s) => s.code === "S2")!.id);
    assert.equal(v.status, "published");
    assert.ok(v.publishedAt);
    assert.deepEqual(v.requiredDeliverables, ["bug_notes", "pr_description"]);

    const rubric = db.select({ code: rubricCriteria.code, descriptors: simulationVersionCriteria.levelDescriptors }).from(simulationVersionCriteria).innerJoin(rubricCriteria, eq(simulationVersionCriteria.criterionId, rubricCriteria.id)).all();
    assert.deepEqual(rubric.map((r) => r.code).sort(), [...s2RubricCodes].sort());
  });

  test("labels every piece of invented text as a placeholder", () => {
    const db = createTestDb();
    seedDevContent(db, DEV);
    const v = db.select().from(simulationVersions).get()!;
    assert.ok(v.summary.startsWith(PLACEHOLDER));
    assert.ok(v.brief.startsWith(PLACEHOLDER));
    // The download is the real starter ZIP the website serves, never an outside site.
    assert.equal(v.starterUrl, s2StarterUrl);
    for (const { descriptors } of db.select({ descriptors: simulationVersionCriteria.levelDescriptors }).from(simulationVersionCriteria).all()) {
      for (const text of Object.values(descriptors)) assert.ok(text.startsWith(PLACEHOLDER), text);
    }
  });

  test("version 1's starter link is a ZIP the website actually serves", () => {
    const db = createTestDb();
    seedDevContent(db, DEV);
    const v = db.select().from(simulationVersions).get()!;
    assert.match(v.starterUrl, /^\/starters\/[a-z0-9-]+\.zip$/);
    assert.ok(existsSync(path.resolve(import.meta.dirname, "../../../frontend/public", `.${v.starterUrl}`)), v.starterUrl);
  });

  test("repairs the old example.com starter link of earlier seeds, and nothing else", () => {
    const db = createTestDb();
    seedDevContent(db, DEV);
    const v = db.select().from(simulationVersions).get()!;
    db.update(simulationVersions).set({ starterUrl: OLD_PLACEHOLDER_STARTER_URL }).where(eq(simulationVersions.id, v.id)).run();
    assert.equal(repairPlaceholderStarterUrl(db, DEV), 1);
    const repaired = db.select().from(simulationVersions).get()!;
    assert.deepEqual(repaired, { ...v, starterUrl: s2StarterUrl });
    assert.equal(repairPlaceholderStarterUrl(db, DEV), 0);
    assert.throws(() => repairPlaceholderStarterUrl(db, PRODUCTION), DevToolError);
  });

  test("is idempotent: a second run changes nothing", () => {
    const db = createTestDb();
    seedDevContent(db, DEV);
    const before = tableCounts(db);
    const again = seedDevContent(db, DEV);
    assert.equal(again.created, false);
    assert.deepEqual(tableCounts(db), before);
  });

  test("leaves an existing career path untouched (it may be real content)", () => {
    const db = createTestDb();
    db.insert(careerPaths).values({ name: "Junior Frontend Developer" }).run();
    assert.equal(seedDevContent(db, DEV).created, false);
    assert.equal(tableCounts(db).skill_areas, 0);
  });

  test("refuses to run in production and writes nothing", () => {
    const db = createTestDb();
    assert.throws(() => seedDevContent(db, PRODUCTION), DevToolError);
    assert.throws(() => assertNotProduction({ NODE_ENV: " Production " } as NodeJS.ProcessEnv), DevToolError);
    assert.equal(tableCounts(db).career_paths, 0);
  });
});

describe("dev:complete-snapshot (completeDevSnapshot)", () => {
  const seeded = () => {
    const db = createTestDb();
    seedDevContent(db, DEV);
    return db;
  };

  test("creates a completed snapshot with a valid rating for every skill area of the path", () => {
    const db = seeded();
    const student = addUser(db, "student@example.com");
    const result = completeDevSnapshot(db, "  Student@Example.com ", DEV);
    assert.deepEqual(result, { created: true, userId: student.id, email: "student@example.com", ratings: 8 });

    const snap = db.select().from(snapshots).where(eq(snapshots.userId, student.id)).get()!;
    assert.ok(snap.completedAt);
    assert.equal(snap.goal, "explore");
    assert.ok(snap.interests.startsWith(PLACEHOLDER));
    const ratings = db.select().from(snapshotRatings).where(eq(snapshotRatings.snapshotId, snap.id)).all();
    const areaIds = db.select({ id: skillAreas.id }).from(skillAreas).where(eq(skillAreas.careerPathId, snap.careerPathId)).all().map((a) => a.id);
    assert.deepEqual(ratings.map((r) => r.skillAreaId).sort(), areaIds.sort());
    assert.ok(ratings.every((r) => r.rating >= 1 && r.rating <= 4 && r.careerPathId === snap.careerPathId));
  });

  test("is idempotent: a second run changes nothing", () => {
    const db = seeded();
    addUser(db, "student@example.com");
    completeDevSnapshot(db, "student@example.com", DEV);
    const before = tableCounts(db);
    const again = completeDevSnapshot(db, "student@example.com", DEV);
    assert.equal(again.created, false);
    assert.equal(again.ratings, 8);
    assert.deepEqual(tableCounts(db), before);
  });

  test("only works for an existing student account", () => {
    const db = seeded();
    addUser(db, "author@example.com", "content_author");
    addUser(db, "admin@example.com", "administrator");
    const leaving = addUser(db, "leaving@example.com");
    db.update(users).set({ deletionRequestedAt: new Date() }).where(eq(users.id, leaving.id)).run();

    assert.throws(() => completeDevSnapshot(db, "nobody@example.com", DEV), /No account for nobody@example\.com\. Sign up first/);
    assert.throws(() => completeDevSnapshot(db, "author@example.com", DEV), /Only student accounts/);
    assert.throws(() => completeDevSnapshot(db, "admin@example.com", DEV), /Only student accounts/);
    assert.throws(() => completeDevSnapshot(db, "leaving@example.com", DEV), /deletion/);
    assert.throws(() => completeDevSnapshot(db, "   ", DEV), DevToolError);
    assert.equal(tableCounts(db).snapshots, 0);
  });

  test("asks for db:seed-dev first when there is no content", () => {
    const db = createTestDb();
    addUser(db, "student@example.com");
    assert.throws(() => completeDevSnapshot(db, "student@example.com", DEV), /npm run db:seed-dev --prefix backend/);
  });

  test("refuses to run in production and writes nothing", () => {
    const db = seeded();
    addUser(db, "student@example.com");
    assert.throws(() => completeDevSnapshot(db, "student@example.com", PRODUCTION), /production/);
    assert.equal(tableCounts(db).snapshots, 0);
  });
});

describe("seeded content works with the Flow 1 API", () => {
  test("sign up → complete snapshot → dashboard → brief → rubric → submit → feedback", async () => {
    const criteria = s2RubricCodes.map((code) => ({
      criterion_code: code,
      level: 2,
      evidence: `TEST ONLY evidence for ${code}.`,
      suggestion: `TEST ONLY suggestion for ${code}.`,
      confidence: "high",
    }));
    const s = await startTestServer({ model: new FakeModel({ criteria }) });
    try {
      seedDevContent(s.db, DEV);
      const { cookie } = await s.signUpStudent("student@example.com");

      const before = await s.request("GET", "/api/dashboard", { cookie });
      assert.equal(before.body.snapshotCompleted, false);
      assert.deepEqual(before.body.simulations.map((x: { code: string; available: boolean }) => [x.code, x.available]), [["S1", false], ["S2", true], ["S3", false]]);

      completeDevSnapshot(s.db, "student@example.com", DEV);
      const dash = await s.request("GET", "/api/dashboard", { cookie });
      assert.equal(dash.body.snapshotCompleted, true);
      assert.equal(dash.body.careerPath.name, "Junior Frontend Developer");

      const s2 = dash.body.simulations.find((x: { code: string }) => x.code === "S2");
      const overview = await s.request("GET", `/api/simulations/${s2.id}`, { cookie });
      const versionId = overview.body.simulation.publishedVersion.id;
      assert.ok(overview.body.simulation.publishedVersion.summary.startsWith(PLACEHOLDER));
      const brief = await s.request("GET", `/api/simulations/${s2.id}/versions/${versionId}`, { cookie });
      assert.equal(brief.status, 200);
      const rubric = await s.request("GET", `/api/simulations/${s2.id}/versions/${versionId}/rubric`, { cookie });
      assert.equal(rubric.body.rubric.criteria.length, 8);

      const form = new FormData();
      form.append("simulationVersionId", String(versionId));
      form.append("writtenDeliverables", JSON.stringify({ bug_notes: "TEST ONLY notes", pr_description: "TEST ONLY description" }));
      form.append("aiUsed", "false");
      form.append("zip", new Blob([new Uint8Array(zipSync({ "src/app.js": strToU8("console.log('TEST ONLY');") }))]), "code.zip");
      const submitted = await s.request("POST", `/api/simulations/${s2.id}/submissions`, { cookie, form });
      assert.equal(submitted.status, 202, JSON.stringify(submitted.body));
      await s.runner.settled(submitted.body.submissionId);
      const feedback = await s.request("GET", `/api/submissions/${submitted.body.submissionId}/feedback`, { cookie });
      assert.equal(feedback.body.feedback.items.length, 8);
      assert.ok(feedback.body.feedback.items.every((i: { strongLooksLike: string }) => i.strongLooksLike.startsWith(PLACEHOLDER)));
    } finally {
      await s.close();
    }
  });

  test("a staff account created like the staff CLI will cannot get a snapshot", async () => {
    const s = await startTestServer();
    try {
      seedDevContent(s.db, DEV);
      await createAccountWithPassword(s.db, s.auth, { email: "admin@example.com", role: "administrator" });
      assert.throws(() => completeDevSnapshot(s.db, "admin@example.com", DEV), /Only student accounts/);
    } finally {
      await s.close();
    }
  });
});

describe("command-line scripts (real database file)", () => {
  const backendDir = path.resolve(import.meta.dirname, "../..");
  const tsxCli = path.join(backendDir, "node_modules/tsx/dist/cli.mjs");
  let dir: string;
  let dbFile: string;

  before(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "skillmirror-devtools-"));
    dbFile = path.join(dir, "dev.db");
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  // Explicit TEST-ONLY values: variables already set win over a developer's backend/.env.
  const SCRIPT_PASSWORD = "TEST-ONLY-script-password";
  const run = (script: string, args: string[] = [], env: Record<string, string> = {}) => {
    const { NODE_ENV: _ignored, ...base } = process.env;
    const result = spawnSync(process.execPath, [tsxCli, script, ...args], {
      cwd: backendDir,
      env: { ...base, DATABASE_PATH: dbFile, BETTER_AUTH_SECRET: TEST_AUTH_SECRET, DEV_ACCOUNT_PASSWORD: SCRIPT_PASSWORD, ...env },
      encoding: "utf8",
      timeout: 60_000,
    });
    return { code: result.status, out: `${result.stdout}${result.stderr}` };
  };
  const query = <T>(sqlText: string, file = dbFile) => {
    const db = new Database(file, { readonly: true });
    try {
      return db.prepare(sqlText).get() as T;
    } finally {
      db.close();
    }
  };

  test("both scripts refuse production before creating the database file", () => {
    for (const script of ["scripts/seed-dev.ts", "scripts/complete-snapshot.ts"]) {
      const res = run(script, ["student@example.com"], { NODE_ENV: "production" });
      assert.equal(res.code, 1, res.out);
      assert.match(res.out, /Refusing to run/);
    }
    assert.equal(existsSync(dbFile), false);
  });

  test("seed-dev migrates a new database, seeds content and the three accounts, and changes nothing the second time", () => {
    const first = run("scripts/seed-dev.ts");
    assert.equal(first.code, 0, first.out);
    assert.match(first.out, /Placeholder content created/);
    for (const email of ["student@skillmirror.test", "author@skillmirror.test", "admin@skillmirror.test"]) {
      assert.match(first.out, new RegExp(`created\\s+${email.replaceAll(".", "\\.")}`));
    }
    assert.ok(!first.out.includes(SCRIPT_PASSWORD), "the password is never printed");
    const second = run("scripts/seed-dev.ts");
    assert.equal(second.code, 0, second.out);
    assert.match(second.out, /already exists\. Nothing was changed/);
    assert.equal((second.out.match(/unchanged\s+\S+@skillmirror\.test/g) ?? []).length, 3);
    // Placeholder version 1 (published) and the real S2 content as a draft: the seed never publishes it (BR-13).
    assert.equal(query<{ v: string }>("SELECT group_concat(version_number || ':' || status, ',') AS v FROM (SELECT * FROM simulation_versions ORDER BY id)").v, "1:published,2:draft");
    assert.match(first.out, /S2 version 2 .* is a draft\. An administrator approves it with/);
    assert.deepEqual(
      query<{ roles: string }>("SELECT group_concat(role, ',') AS roles FROM (SELECT role FROM users ORDER BY id)"),
      { roles: "student,content_author,administrator" },
    );
  });

  test("seed-dev --no-accounts seeds the content only", () => {
    const file = path.join(dir, "no-accounts.db");
    const res = run("scripts/seed-dev.ts", ["--no-accounts"], { DATABASE_PATH: file, DEV_ACCOUNT_PASSWORD: "" });
    assert.equal(res.code, 0, res.out);
    assert.match(res.out, /Development accounts skipped/);
    assert.equal(query<{ n: number }>("SELECT count(*) AS n FROM users", file).n, 0);
    assert.equal(query<{ n: number }>("SELECT count(*) AS n FROM simulation_versions WHERE status = 'draft'", file).n, 1);
  });

  test("seed-dev without DEV_ACCOUNT_PASSWORD: content seeded, no accounts, instructions, exit code 1", () => {
    const file = path.join(dir, "no-password.db");
    const res = run("scripts/seed-dev.ts", [], { DATABASE_PATH: file, DEV_ACCOUNT_PASSWORD: "" });
    assert.equal(res.code, 1, res.out);
    assert.match(res.out, /DEV_ACCOUNT_PASSWORD is not set/);
    assert.equal(query<{ n: number }>("SELECT count(*) AS n FROM users", file).n, 0);
    assert.equal(query<{ n: number }>("SELECT count(*) AS n FROM simulation_versions WHERE status = 'draft'", file).n, 1);
  });

  test("content:s2 publishes the draft only with an administrator's approval, retiring version 1", () => {
    // Uses the database seeded by the first test (three accounts, version 2 as a draft).
    const byStudent = run("scripts/s2-content.ts", ["publish", "--approver", "student@skillmirror.test"]);
    assert.equal(byStudent.code, 1, byStudent.out);
    assert.match(byStudent.out, /Only an active administrator/);
    const noApprover = run("scripts/s2-content.ts", ["publish"]);
    assert.equal(noApprover.code, 1);
    assert.match(noApprover.out, /needs --approver/);

    const ok = run("scripts/s2-content.ts", ["publish", "--approver", "admin@skillmirror.test"]);
    assert.equal(ok.code, 0, ok.out);
    assert.match(ok.out, /Published S2 version 2, approved by admin@skillmirror\.test\. The previously published version is now retired\./);
    assert.equal(query<{ v: string }>("SELECT group_concat(version_number || ':' || status, ',') AS v FROM (SELECT * FROM simulation_versions ORDER BY id)").v, "1:retired,2:published");
    assert.equal(
      query<{ ok: number }>("SELECT count(*) AS ok FROM simulation_versions v JOIN users u ON u.id = v.approved_by WHERE v.version_number = 2 AND u.role = 'administrator'").ok,
      1,
    );
    const status = run("scripts/s2-content.ts", ["status"]);
    assert.match(status.out, /S2 version 2: published \(current content file/);
    assert.equal(run("scripts/seed-dev.ts").code, 0, "the seed stays idempotent after publishing");
    assert.equal(query<{ n: number }>("SELECT count(*) AS n FROM simulation_versions").n, 2);
  });

  test("seed-dev rejects unknown options", () => {
    const res = run("scripts/seed-dev.ts", ["--make-admin"], { DATABASE_PATH: path.join(dir, "unknown.db") });
    assert.equal(res.code, 1);
    assert.match(res.out, /--no-accounts, --reset-dev-passwords/);
    assert.equal(existsSync(path.join(dir, "unknown.db")), false);
  });

  test("seed-dev warns about a changed password and --reset-dev-passwords updates it", async () => {
    const file = path.join(dir, "reset.db");
    assert.equal(run("scripts/seed-dev.ts", [], { DATABASE_PATH: file }).code, 0);
    const newPassword = "TEST-ONLY-changed-password";
    const warned = run("scripts/seed-dev.ts", [], { DATABASE_PATH: file, DEV_ACCOUNT_PASSWORD: newPassword });
    assert.equal(warned.code, 0, warned.out);
    assert.equal((warned.out.match(/password differs from DEV_ACCOUNT_PASSWORD/g) ?? []).length, 3);
    const reset = run("scripts/seed-dev.ts", ["--reset-dev-passwords"], { DATABASE_PATH: file, DEV_ACCOUNT_PASSWORD: newPassword });
    assert.equal(reset.code, 0, reset.out);
    assert.equal((reset.out.match(/password reset/g) ?? []).length, 3);
    assert.ok(!reset.out.includes(newPassword));
    const hash = query<{ password: string }>(
      "SELECT a.password FROM accounts a JOIN users u ON u.id = a.user_id WHERE u.email = 'author@skillmirror.test'",
      file,
    ).password;
    assert.equal(await verifyPassword({ hash, password: newPassword }), true);
  });

  test("complete-snapshot: clear error for an unknown email, then works (positional or --email) and is repeatable", () => {
    const missing = run("scripts/complete-snapshot.ts", ["student@example.com"]);
    assert.equal(missing.code, 1);
    assert.match(missing.out, /Sign up first/);

    const db = new Database(dbFile);
    db.prepare("INSERT INTO users (email, role, age_confirmed_at, terms_accepted_at) VALUES ('student@example.com', 'student', unixepoch(), unixepoch())").run();
    db.close();

    const created = run("scripts/complete-snapshot.ts", ["Student@Example.com"]);
    assert.equal(created.code, 0, created.out);
    assert.match(created.out, /created for student@example\.com \(8 skill ratings/);
    const again = run("scripts/complete-snapshot.ts", ["--email", "student@example.com"]);
    assert.equal(again.code, 0, again.out);
    assert.match(again.out, /already has a completed career snapshot/);
    assert.equal(query<{ n: number }>("SELECT count(*) AS n FROM snapshot_ratings").n, 8);

    const noEmail = run("scripts/complete-snapshot.ts");
    assert.equal(noEmail.code, 1);
    assert.match(noEmail.out, /Give the student's email address/);
  });
});
