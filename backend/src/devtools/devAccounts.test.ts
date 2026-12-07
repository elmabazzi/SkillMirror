import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { createAuth } from "../auth/auth";
import { accounts, sessions, users } from "../db/schema";
import type { Db } from "../db/types";
import { createTestDb } from "../test/helpers";
import { createAccountWithPassword, startTestServer, TEST_AUTH_SECRET } from "../test/http";
import {
  applyDevAccountPlan,
  DEV_ACCOUNTS,
  type PasswordFunctions,
  planDevAccounts,
  seedDevAccounts,
} from "./devAccounts";
import { DevToolError } from "./devData";

// TEST-ONLY passwords; the real one lives only in the developer's git-ignored backend/.env.
const PASSWORD = "TEST-ONLY-dev-password";
const NEW_PASSWORD = "TEST-ONLY-new-dev-password";
const DEV = {} as NodeJS.ProcessEnv;

function setup() {
  const db = createTestDb();
  const auth = createAuth(db, { secret: TEST_AUTH_SECRET, baseURL: "http://localhost:3000", trustedOrigins: [], secureCookies: false });
  return { db, auth };
}

/** Better Auth's own password functions, with a counter on hash(). */
async function countingPasswords(auth: ReturnType<typeof createAuth>) {
  const ctx = await auth.$context;
  const counter = { hashes: 0 };
  const passwords: PasswordFunctions = {
    hash: async (p) => {
      counter.hashes += 1;
      return ctx.password.hash(p);
    },
    verify: (input) => ctx.password.verify(input),
  };
  return { passwords, counter, ctx };
}

const run = async (db: Db, passwords: PasswordFunctions, password = PASSWORD, resetPasswords = false) =>
  applyDevAccountPlan(db, await planDevAccounts(db, passwords, { password, resetPasswords, env: DEV }));

const snapshotRows = (db: Db) => ({
  users: db.select().from(users).all(),
  accounts: db.select().from(accounts).all(),
  sessions: db.select().from(sessions).all(),
});

const hashOf = (db: Db, email: string) =>
  db.select({ password: accounts.password }).from(accounts).innerJoin(users, eq(accounts.userId, users.id)).where(eq(users.email, email)).get()?.password;

const outcomes = (results: { email: string; outcome: string }[]) => Object.fromEntries(results.map((r) => [r.email, r.outcome]));

function addSession(db: Db, userId: number) {
  db.insert(sessions).values({ token: `TEST-ONLY-${userId}-${Math.random()}`, userId, expiresAt: new Date(Date.now() + 86_400_000) }).run();
}

describe("dev accounts: guards", () => {
  for (const nodeEnv of ["production", " Production "]) {
    test(`refuses NODE_ENV=${JSON.stringify(nodeEnv)} and writes nothing`, async () => {
      const { db, auth } = setup();
      await assert.rejects(seedDevAccounts(db, auth, { password: PASSWORD, env: { NODE_ENV: nodeEnv } as NodeJS.ProcessEnv }), /Refusing to run/);
      assert.equal(db.select().from(users).all().length, 0);
    });
  }

  for (const [label, password] of [
    ["missing", undefined],
    ["blank", "   "],
    ["9 characters", "x".repeat(9)],
    ["129 characters", "x".repeat(129)],
  ] as const) {
    test(`password ${label} → DevToolError, nothing written`, async () => {
      const { db, auth } = setup();
      await assert.rejects(seedDevAccounts(db, auth, { password, env: DEV }), DevToolError);
      assert.equal(db.select().from(users).all().length, 0);
      assert.equal(db.select().from(accounts).all().length, 0);
    });
  }

  test("the missing-password message explains what to do and contains no password", async () => {
    const { db, auth } = setup();
    await assert.rejects(seedDevAccounts(db, auth, { password: undefined, env: DEV }), (error: Error) => {
      assert.match(error.message, /DEV_ACCOUNT_PASSWORD/);
      assert.match(error.message, /backend\/\.env/);
      return true;
    });
  });
});

describe("dev accounts: creation", () => {
  test("creates exactly the three accounts with server-defined roles and a Better Auth hash each", async () => {
    const { db, auth } = setup();
    const { passwords, counter, ctx } = await countingPasswords(auth);
    const results = await run(db, passwords);
    assert.deepEqual(outcomes(results), {
      "student@skillmirror.test": "created",
      "author@skillmirror.test": "created",
      "admin@skillmirror.test": "created",
    });

    const rows = db.select().from(users).all();
    assert.deepEqual(
      rows.map((u) => [u.email, u.role]),
      DEV_ACCOUNTS.map((a) => [a.email, a.role]),
    );
    for (const u of rows) {
      assert.ok(u.ageConfirmedAt instanceof Date && u.termsAcceptedAt instanceof Date);
      assert.equal(u.name, "");
      assert.equal(u.image, null);
      assert.equal(u.emailVerified, false);
      assert.equal(u.deletionRequestedAt, null);
      const creds = db.select().from(accounts).where(eq(accounts.userId, u.id)).all();
      assert.equal(creds.length, 1);
      assert.equal(creds[0]!.providerId, "credential");
      assert.equal(creds[0]!.accountId, String(u.id));
      assert.notEqual(creds[0]!.password, PASSWORD);
      assert.equal(await ctx.password.verify({ hash: creds[0]!.password!, password: PASSWORD }), true);
    }

    // One hash per account: three calls, three different salts and hashes.
    assert.equal(counter.hashes, 3);
    const hashes = db.select().from(accounts).all().map((a) => a.password!);
    assert.equal(new Set(hashes).size, 3);
    assert.equal(new Set(hashes.map((h) => h.split(":")[0])).size, 3);
  });

  test("is idempotent: a second run reports unchanged, hashes nothing and writes nothing", async () => {
    const { db, auth } = setup();
    const { passwords, counter } = await countingPasswords(auth);
    await run(db, passwords);
    const before = snapshotRows(db);
    counter.hashes = 0;
    const results = await run(db, passwords);
    assert.ok(results.every((r) => r.outcome === "unchanged"));
    assert.equal(counter.hashes, 0);
    assert.deepEqual(snapshotRows(db), before);
  });

  test("seedDevAccounts uses Better Auth's own functions end to end", async () => {
    const { db, auth } = setup();
    const results = await seedDevAccounts(db, auth, { password: PASSWORD, env: DEV });
    assert.equal(results.filter((r) => r.outcome === "created").length, 3);
    const ctx = await auth.$context;
    assert.equal(await ctx.password.verify({ hash: hashOf(db, "admin@skillmirror.test")!, password: PASSWORD }), true);
  });
});

describe("dev accounts: existing accounts are never promoted or edited", () => {
  test("an existing account with another role is reported and left alone, even with the reset flag", async () => {
    const { db, auth } = setup();
    const signedUp = await createAccountWithPassword(db, auth, { email: "author@skillmirror.test", role: "student", password: "TEST-ONLY-their-own" });
    const hashBefore = hashOf(db, "author@skillmirror.test");
    const { passwords, counter } = await countingPasswords(auth);
    const results = await run(db, passwords, PASSWORD, true);
    const author = results.find((r) => r.email === "author@skillmirror.test")!;
    assert.equal(author.outcome, "wrong_role");
    assert.equal(author.actualRole, "student");
    assert.equal(db.select().from(users).where(eq(users.id, signedUp.id)).get()!.role, "student");
    assert.equal(hashOf(db, "author@skillmirror.test"), hashBefore);
    assert.equal(counter.hashes, 2, "only the two created accounts were hashed");
  });

  test("an account with a deletion request is reported and left alone", async () => {
    const { db, auth } = setup();
    const { passwords } = await countingPasswords(auth);
    await run(db, passwords);
    db.update(users).set({ deletionRequestedAt: new Date() }).where(eq(users.email, "student@skillmirror.test")).run();
    const before = snapshotRows(db);
    const results = await run(db, passwords, NEW_PASSWORD, true);
    assert.equal(outcomes(results)["student@skillmirror.test"], "deletion_requested");
    assert.deepEqual(
      snapshotRows(db).accounts.find((a) => a.userId === before.users[0]!.id),
      before.accounts.find((a) => a.userId === before.users[0]!.id),
    );
  });

  test("a changed DEV_ACCOUNT_PASSWORD is reported; --reset-dev-passwords re-hashes per account and ends sessions", async () => {
    const { db, auth } = setup();
    const { passwords, counter, ctx } = await countingPasswords(auth);
    await run(db, passwords);
    const other = await createAccountWithPassword(db, auth, { email: "someone@example.test", role: "student" });
    const otherHash = hashOf(db, "someone@example.test");
    for (const u of db.select().from(users).all()) addSession(db, u.id);
    const before = snapshotRows(db);

    // Without the flag: warning only.
    counter.hashes = 0;
    const warned = await run(db, passwords, NEW_PASSWORD);
    assert.ok(warned.every((r) => r.outcome === "password_differs"));
    assert.equal(counter.hashes, 0);
    assert.deepEqual(snapshotRows(db), before);

    // With the flag: one new hash per account; their sessions end; nobody else is touched.
    const reset = await run(db, passwords, NEW_PASSWORD, true);
    assert.ok(reset.every((r) => r.outcome === "password_reset"));
    assert.equal(counter.hashes, 3);
    const hashes = DEV_ACCOUNTS.map((a) => hashOf(db, a.email)!);
    assert.equal(new Set(hashes).size, 3);
    for (const hash of hashes) {
      assert.equal(await ctx.password.verify({ hash, password: NEW_PASSWORD }), true);
      assert.equal(await ctx.password.verify({ hash, password: PASSWORD }), false);
    }
    const remaining = db.select().from(sessions).all();
    assert.deepEqual(remaining.map((s) => s.userId), [other.id]);
    assert.equal(hashOf(db, "someone@example.test"), otherHash);
    assert.deepEqual(
      db.select({ email: users.email, role: users.role }).from(users).all(),
      before.users.map((u) => ({ email: u.email, role: u.role })),
    );

    // Resetting one account only hashes once.
    db.update(accounts).set({ password: await ctx.password.hash("TEST-ONLY-elsewhere") }).where(eq(accounts.userId, before.users[1]!.id)).run();
    counter.hashes = 0;
    const one = await run(db, passwords, NEW_PASSWORD, true);
    assert.equal(outcomes(one)["author@skillmirror.test"], "password_reset");
    assert.equal(counter.hashes, 1);
  });

  test("an account without a password: reported, or given one with the reset flag", async () => {
    const { db, auth } = setup();
    const { passwords } = await countingPasswords(auth);
    await run(db, passwords);
    const admin = db.select().from(users).where(eq(users.email, "admin@skillmirror.test")).get()!;
    db.delete(accounts).where(eq(accounts.userId, admin.id)).run();
    assert.equal(outcomes(await run(db, passwords))["admin@skillmirror.test"], "no_password");
    assert.equal(outcomes(await run(db, passwords, PASSWORD, true))["admin@skillmirror.test"], "password_reset");
    assert.equal(db.select().from(accounts).where(eq(accounts.userId, admin.id)).all().length, 1);
  });
});

describe("dev accounts: the transaction re-checks what step 1 saw", () => {
  async function plannedReset() {
    const { db, auth } = setup();
    const { passwords } = await countingPasswords(auth);
    await run(db, passwords);
    const plan = await planDevAccounts(db, passwords, { password: NEW_PASSWORD, resetPasswords: true, env: DEV });
    assert.ok(plan.actions.every((a) => a.kind === "reset"));
    return { db, auth, plan };
  }

  test("role changed in between → changed_meanwhile, password kept", async () => {
    const { db, plan } = await plannedReset();
    const hash = hashOf(db, "author@skillmirror.test");
    db.update(users).set({ role: "student" }).where(eq(users.email, "author@skillmirror.test")).run();
    const results = applyDevAccountPlan(db, plan);
    assert.equal(outcomes(results)["author@skillmirror.test"], "changed_meanwhile");
    assert.equal(hashOf(db, "author@skillmirror.test"), hash);
    assert.equal(outcomes(results)["admin@skillmirror.test"], "password_reset");
  });

  test("deletion requested in between → changed_meanwhile, password kept", async () => {
    const { db, plan } = await plannedReset();
    const hash = hashOf(db, "student@skillmirror.test");
    db.update(users).set({ deletionRequestedAt: new Date() }).where(eq(users.email, "student@skillmirror.test")).run();
    assert.equal(outcomes(applyDevAccountPlan(db, plan))["student@skillmirror.test"], "changed_meanwhile");
    assert.equal(hashOf(db, "student@skillmirror.test"), hash);
  });

  test("password changed by someone else in between → changed_meanwhile, their change kept", async () => {
    const { db, auth, plan } = await plannedReset();
    const theirs = await (await auth.$context).password.hash("TEST-ONLY-changed-elsewhere");
    const admin = db.select().from(users).where(eq(users.email, "admin@skillmirror.test")).get()!;
    db.update(accounts).set({ password: theirs }).where(eq(accounts.userId, admin.id)).run();
    assert.equal(outcomes(applyDevAccountPlan(db, plan))["admin@skillmirror.test"], "changed_meanwhile");
    assert.equal(hashOf(db, "admin@skillmirror.test"), theirs);
  });

  test("email registered in between → changed_meanwhile, the new account untouched", async () => {
    const { db, auth } = setup();
    const { passwords } = await countingPasswords(auth);
    const plan = await planDevAccounts(db, passwords, { password: PASSWORD, env: DEV });
    const signedUp = await createAccountWithPassword(db, auth, { email: "admin@skillmirror.test", role: "student" });
    const results = applyDevAccountPlan(db, plan);
    assert.equal(outcomes(results)["admin@skillmirror.test"], "changed_meanwhile");
    assert.equal(db.select().from(users).where(eq(users.id, signedUp.id)).get()!.role, "student");
    assert.equal(db.select().from(users).all().length, 3);
  });

  test("a reset is all or nothing: if ending the sessions fails, the password is not changed", async () => {
    const { db, plan } = await plannedReset();
    const before = snapshotRows(db);
    for (const u of before.users) addSession(db, u.id);
    const withSessions = snapshotRows(db);
    // TEST-ONLY trigger: the database refuses to delete sessions.
    db.run(sql.raw("CREATE TRIGGER test_fail_session_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'test failure'); END"));
    assert.throws(() => applyDevAccountPlan(db, plan), /test failure/);
    assert.deepEqual(snapshotRows(db), withSessions);
  });
});

describe("dev accounts sign in through the real API", () => {
  test("each account signs in and /api/auth/me reports its role; a wrong password is refused", async () => {
    const s = await startTestServer();
    try {
      await seedDevAccounts(s.db, s.auth, { password: PASSWORD, env: DEV });
      for (const { email, role } of DEV_ACCOUNTS) {
        const { cookie } = await s.signIn(email, PASSWORD);
        const me = await s.request("GET", "/api/auth/me", { cookie });
        assert.equal(me.status, 200);
        assert.equal(me.body.user.email, email);
        assert.equal(me.body.user.role, role);
      }
      const wrong = await s.request("POST", "/api/auth/sign-in", { body: { email: "admin@skillmirror.test", password: "TEST-ONLY-wrong-password" } });
      assert.equal(wrong.status, 401);
    } finally {
      await s.close();
    }
  });
});
