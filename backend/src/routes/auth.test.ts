import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { eq, sql } from "drizzle-orm";
import { accounts, sessions, users, verifications } from "../db/schema";
import { createAccountWithPassword, startTestServer, TEST_ORIGIN, TEST_PASSWORD } from "../test/http";

// Sign-up, sign-in, sign-out, session checks and the security rules around them.
// Also covers every check of the Better Auth compatibility spike.

type Server = Awaited<ReturnType<typeof startTestServer>>;

function cookieAttributes(setCookies: string[]) {
  const raw = setCookies.find((c) => c.startsWith("sm.session_token="));
  assert.ok(raw, `no session cookie in ${JSON.stringify(setCookies)}`);
  return raw;
}

describe("sign-up", () => {
  let s: Server;
  before(async () => (s = await startTestServer()));
  after(() => s.close());

  test("creates a student with an integer id, server-set timestamps and empty library fields", async () => {
    const before = Date.now();
    const res = await s.request("POST", "/api/auth/sign-up", { body: s.signUpBody("new@example.test") });
    assert.equal(res.status, 201);
    assert.deepEqual(Object.keys(res.body.user).sort(), ["email", "id", "role"]);
    assert.equal(res.body.user.role, "student");
    assert.equal(typeof res.body.user.id, "number");

    const row = s.db.select().from(users).where(eq(users.email, "new@example.test")).get()!;
    assert.equal(row.id, res.body.user.id);
    assert.equal(row.role, "student");
    assert.equal(row.name, "");
    assert.equal(row.image, null);
    assert.equal(row.emailVerified, false);
    assert.equal(row.deletionRequestedAt, null);
    for (const date of [row.ageConfirmedAt, row.termsAcceptedAt, row.createdAt]) {
      assert.ok(date.getTime() >= before - 1000, "timestamp set by the server at sign-up");
    }
  });

  test("stores only a hash of the password, in accounts", async () => {
    const { user } = await s.signUpStudent("hash@example.test");
    const account = s.db.select().from(accounts).where(eq(accounts.userId, user.id)).get()!;
    assert.equal(account.providerId, "credential");
    assert.ok(account.password && account.password.length > 60);
    assert.ok(!account.password.includes(TEST_PASSWORD));
  });

  test("signs the student in with a secure session cookie and stores no IP or user agent", async () => {
    const res = await s.request("POST", "/api/auth/sign-up", {
      body: s.signUpBody("cookie@example.test"),
      headers: { "user-agent": "TestBrowser/1.0", "x-forwarded-for": "203.0.113.7" },
    });
    const raw = cookieAttributes(res.setCookies);
    assert.match(raw, /HttpOnly/i);
    assert.match(raw, /SameSite=Lax/i);
    assert.match(raw, /Path=\//);
    assert.match(raw, /Max-Age=604800/);
    const me = await s.request("GET", "/api/auth/me", { cookie: res.sessionCookie });
    assert.equal(me.status, 200);
    const session = s.db.select().from(sessions).where(eq(sessions.userId, res.body.user.id)).get()!;
    assert.equal(session.ipAddress, null);
    assert.equal(session.userAgent, null);
  });

  test("normalises the email (trimmed, lower case)", async () => {
    const res = await s.request("POST", "/api/auth/sign-up", { body: s.signUpBody("  Mixed.Case@Example.TEST ") });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.email, "mixed.case@example.test");
  });

  for (const extra of [{ role: "administrator" }, { role: "student" }, { name: "Ana" }, { image: "x" }, { isAdmin: true }]) {
    test(`rejects the unknown field ${Object.keys(extra)[0]}=${JSON.stringify(Object.values(extra)[0])} and creates nothing`, async () => {
      const email = `extra-${Object.keys(extra)[0]}-${String(Object.values(extra)[0])}@example.test`;
      const res = await s.request("POST", "/api/auth/sign-up", { body: s.signUpBody(email, extra) });
      assert.equal(res.status, 422);
      assert.equal(res.body.code, "validation_failed");
      assert.deepEqual(res.body.errors, [{ field: Object.keys(extra)[0], message: "This field is not allowed." }]);
      assert.equal(res.sessionCookie, undefined);
      assert.equal(s.db.select().from(users).where(eq(users.email, email)).get(), undefined);
    });
  }

  const invalid: [string, Record<string, unknown>, string][] = [
    ["age not confirmed", { ageConfirmed: false }, "ageConfirmed"],
    ["age confirmation missing", { ageConfirmed: undefined }, "ageConfirmed"],
    ["age confirmation as a string", { ageConfirmed: "true" }, "ageConfirmed"],
    ["terms not accepted", { termsAccepted: false }, "termsAccepted"],
    ["terms acceptance missing", { termsAccepted: undefined }, "termsAccepted"],
    ["invalid email", { email: "not-an-email" }, "email"],
    ["password too short", { password: "short" }, "password"],
    ["password too long", { password: "x".repeat(129) }, "password"],
  ];
  for (const [name, change, field] of invalid) {
    test(`rejects ${name} with 422 and creates nothing`, async () => {
      const count = s.db.select({ n: sql<number>`count(*)` }).from(users).get()!.n;
      const res = await s.request("POST", "/api/auth/sign-up", { body: { ...s.signUpBody("invalid@example.test"), ...change } });
      assert.equal(res.status, 422);
      assert.ok(res.body.errors.some((e: { field: string }) => e.field === field), JSON.stringify(res.body.errors));
      assert.equal(s.db.select({ n: sql<number>`count(*)` }).from(users).get()!.n, count);
    });
  }

  test("rejects a non-object body and malformed JSON", async () => {
    assert.equal((await s.request("POST", "/api/auth/sign-up", { body: ["x"] })).status, 422);
    const malformed = await s.request("POST", "/api/auth/sign-up", { rawBody: "{not json" });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.code, "invalid_json");
  });

  test("answers a duplicate email (in any letter case) with a neutral 409", async () => {
    await s.signUpStudent("dup@example.test");
    for (const email of ["dup@example.test", "DUP@Example.test"]) {
      const res = await s.request("POST", "/api/auth/sign-up", { body: s.signUpBody(email) });
      assert.equal(res.status, 409);
      assert.deepEqual(res.body, { status: "error", code: "email_unavailable", message: "An account with this email can't be created." });
    }
  });
});

describe("sign-in", () => {
  let s: Server;
  before(async () => {
    s = await startTestServer();
    await s.signUpStudent("student@example.test");
  });
  after(() => s.close());

  test("signs in with the right password and returns only id, email and role", async () => {
    const res = await s.request("POST", "/api/auth/sign-in", { body: { email: " Student@Example.test ", password: TEST_PASSWORD } });
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body.user).sort(), ["email", "id", "role"]);
    assert.match(cookieAttributes(res.setCookies), /HttpOnly/i);
  });

  test("gives exactly the same 401 answer for a wrong password and an unknown email", async () => {
    const wrong = await s.request("POST", "/api/auth/sign-in", { body: { email: "student@example.test", password: "wrong-password-1" } });
    const unknown = await s.request("POST", "/api/auth/sign-in", { body: { email: "nobody@example.test", password: "wrong-password-1" } });
    for (const res of [wrong, unknown]) {
      assert.equal(res.status, 401);
      assert.deepEqual(res.body, { status: "error", code: "invalid_credentials", message: "Email or password is incorrect." });
      assert.equal(res.sessionCookie, undefined);
    }
  });

  test("rejects extra fields and missing fields with 422", async () => {
    const extra = await s.request("POST", "/api/auth/sign-in", { body: { email: "student@example.test", password: TEST_PASSWORD, role: "administrator" } });
    assert.equal(extra.status, 422);
    assert.equal((await s.request("POST", "/api/auth/sign-in", { body: { email: "student@example.test" } })).status, 422);
  });

  test("creates a new session on every sign-in", async () => {
    const a = await s.signIn("student@example.test");
    const b = await s.signIn("student@example.test");
    assert.notEqual(a.cookie, b.cookie);
  });

  test("refuses an account with a deletion request (BR-12) and creates no session", async () => {
    const { user } = await s.signUpStudent("leaving@example.test");
    s.db.delete(sessions).where(eq(sessions.userId, user.id)).run();
    s.db.update(users).set({ deletionRequestedAt: new Date() }).where(eq(users.id, user.id)).run();
    const res = await s.request("POST", "/api/auth/sign-in", { body: { email: "leaving@example.test", password: TEST_PASSWORD } });
    assert.equal(res.status, 403);
    assert.equal(res.body.code, "account_deletion_requested");
    assert.equal(res.sessionCookie, undefined);
    assert.equal(s.db.select().from(sessions).where(eq(sessions.userId, user.id)).all().length, 0);
    // A wrong password still gets the generic answer, so the state is not revealed without the password.
    const wrong = await s.request("POST", "/api/auth/sign-in", { body: { email: "leaving@example.test", password: "wrong-password-1" } });
    assert.equal(wrong.status, 401);
  });

  test("staff accounts created with the library's hash can sign in and keep their role", async () => {
    await createAccountWithPassword(s.db, s.auth, { email: "admin@example.test", role: "administrator" });
    const { cookie } = await s.signIn("admin@example.test");
    const me = await s.request("GET", "/api/auth/me", { cookie });
    assert.equal(me.body.user.role, "administrator");
  });
});

describe("sessions and sign-out", () => {
  let s: Server;
  before(async () => (s = await startTestServer()));
  after(() => s.close());

  test("/me answers 401 without a session, with garbage and with a tampered cookie", async () => {
    const { cookie } = await s.signUpStudent("me@example.test");
    const tampered = cookie.slice(0, -3) + (cookie.endsWith("AAA") ? "BBB" : "AAA");
    for (const c of [undefined, "sm.session_token=garbage", tampered]) {
      const res = await s.request("GET", "/api/auth/me", { cookie: c });
      assert.equal(res.status, 401);
      assert.equal(res.body.code, "unauthorized");
    }
  });

  test("/me returns the signed-in user's id, email and role only", async () => {
    const { cookie, user } = await s.signUpStudent("me2@example.test");
    const res = await s.request("GET", "/api/auth/me", { cookie });
    assert.deepEqual(res.body, { status: "ok", user: { id: user.id, email: "me2@example.test", role: "student" } });
  });

  test("sign-out deletes the session and clears the cookie; the old cookie stops working", async () => {
    const { cookie, user } = await s.signUpStudent("out@example.test");
    const res = await s.request("POST", "/api/auth/sign-out", { cookie });
    assert.equal(res.status, 200);
    assert.match(cookieAttributes(res.setCookies), /Max-Age=0/);
    assert.equal(s.db.select().from(sessions).where(eq(sessions.userId, user.id)).all().length, 0);
    assert.equal((await s.request("GET", "/api/auth/me", { cookie })).status, 401);
  });

  test("sign-out without a session is 401", async () => {
    assert.equal((await s.request("POST", "/api/auth/sign-out")).status, 401);
  });

  test("the session expiry is fixed: using the session does not extend it", async () => {
    const { cookie, user } = await s.signUpStudent("fixed@example.test");
    const read = () => s.db.select().from(sessions).where(eq(sessions.userId, user.id)).get()!;
    const first = read();
    assert.equal(first.expiresAt.getTime() - first.createdAt.getTime(), 7 * 24 * 60 * 60 * 1000);
    await sleep(1100); // timestamps are stored in whole seconds
    assert.equal((await s.request("GET", "/api/auth/me", { cookie })).status, 200);
    assert.equal(read().expiresAt.getTime(), first.expiresAt.getTime());
  });

  test("an expired session is refused", async () => {
    const { cookie, user } = await s.signUpStudent("expired@example.test");
    s.db.run(sql`UPDATE sessions SET created_at = created_at - 100, expires_at = created_at - 50 WHERE user_id = ${user.id}`);
    assert.equal((await s.request("GET", "/api/auth/me", { cookie })).status, 401);
  });

  test("an existing session stops working as soon as deletion is requested (BR-12)", async () => {
    const { cookie, user } = await s.signUpStudent("deleting@example.test");
    s.db.update(users).set({ deletionRequestedAt: new Date() }).where(eq(users.id, user.id)).run();
    assert.equal((await s.request("GET", "/api/auth/me", { cookie })).status, 401);
  });

  test("a role change applies on the next request (role read fresh from the database)", async () => {
    const { cookie, user } = await s.signUpStudent("promoted@example.test");
    s.db.update(users).set({ role: "content_author" }).where(eq(users.id, user.id)).run();
    assert.equal((await s.request("GET", "/api/auth/me", { cookie })).body.user.role, "content_author");
  });

  test("deleting a user deletes their sessions and accounts; verifications stay empty", async () => {
    const { user } = await s.signUpStudent("gone@example.test");
    s.db.delete(users).where(eq(users.id, user.id)).run();
    assert.equal(s.db.select().from(sessions).where(eq(sessions.userId, user.id)).all().length, 0);
    assert.equal(s.db.select().from(accounts).where(eq(accounts.userId, user.id)).all().length, 0);
    assert.equal(s.db.select().from(verifications).all().length, 0);
  });
});

describe("closed by default", () => {
  let s: Server;
  let cookie: string;
  before(async () => {
    s = await startTestServer();
    ({ cookie } = await s.signUpStudent("closed@example.test"));
  });
  after(() => s.close());

  test("only /health, sign-up and sign-in answer without a session", async () => {
    assert.equal((await s.request("GET", "/health")).status, 200);
    for (const [method, path] of [
      ["GET", "/api/auth/me"],
      ["POST", "/api/auth/sign-out"],
      ["GET", "/api/simulations"],
      ["GET", "/api/anything"],
    ] as const) {
      assert.equal((await s.request(method, path)).status, 401, `${method} ${path}`);
    }
  });

  test("Better Auth's own endpoints are never reachable (handler not mounted)", async () => {
    for (const [method, path] of [
      ["GET", "/api/auth/get-session"],
      ["GET", "/api/auth/list-sessions"],
      ["POST", "/api/auth/sign-up/email"],
      ["POST", "/api/auth/sign-in/email"],
      ["POST", "/api/auth/update-user"],
      ["POST", "/api/auth/delete-user"],
      ["POST", "/api/auth/change-email"],
    ] as const) {
      assert.equal((await s.request(method, path)).status, 401, `${path} without a session`);
      assert.equal((await s.request(method, path, { cookie })).status, 404, `${path} with a session`);
    }
  });
});

describe("Origin check", () => {
  let s: Server;
  before(async () => (s = await startTestServer()));
  after(() => s.close());

  const signIn = (opts: { origin?: string | null; headers?: Record<string, string> }) =>
    s.request("POST", "/api/auth/sign-in", { body: { email: "x@example.test", password: "whatever-123" }, ...opts });

  test("refuses state-changing requests from a foreign origin or with no origin", async () => {
    for (const res of [await signIn({ origin: "https://evil.example" }), await signIn({ origin: null }), await signIn({ origin: "null" })]) {
      assert.equal(res.status, 403);
      assert.equal(res.body.code, "origin_not_allowed");
    }
    const signUp = await s.request("POST", "/api/auth/sign-up", { body: s.signUpBody("csrf@example.test"), origin: "https://evil.example" });
    assert.equal(signUp.status, 403);
    assert.equal(s.db.select().from(users).where(eq(users.email, "csrf@example.test")).get(), undefined);
  });

  test("uses the Referer's origin when Origin is missing", async () => {
    assert.equal((await signIn({ origin: null, headers: { referer: `${TEST_ORIGIN}/sign-in` } })).status, 401);
    assert.equal((await signIn({ origin: null, headers: { referer: "https://evil.example/page" } })).status, 403);
  });

  test("a cross-site sign-out does not end the session", async () => {
    const { cookie, user } = await s.signUpStudent("victim@example.test");
    assert.equal((await s.request("POST", "/api/auth/sign-out", { cookie, origin: "https://evil.example" })).status, 403);
    assert.equal(s.db.select().from(sessions).where(eq(sessions.userId, user.id)).all().length, 1);
  });

  test("GET requests need no Origin", async () => {
    const { cookie } = await s.signUpStudent("reader@example.test");
    assert.equal((await s.request("GET", "/api/auth/me", { cookie, origin: null })).status, 200);
  });
});

describe("rate limits", () => {
  test("sign-in: blocked after the limit per IP + email, even with the right password", async () => {
    const s = await startTestServer({
      rateLimits: { signIn: { max: 2, windowMs: 60_000 }, signUp: { max: 100, windowMs: 60_000 } },
    });
    try {
      await s.signUpStudent("limited@example.test");
      await s.signUpStudent("other@example.test");
      const attempt = (email: string, password: string) => s.request("POST", "/api/auth/sign-in", { body: { email, password } });
      assert.equal((await attempt("limited@example.test", "wrong-password-1")).status, 401);
      assert.equal((await attempt("LIMITED@example.test", "wrong-password-2")).status, 401);
      const blocked = await attempt("limited@example.test", TEST_PASSWORD);
      assert.equal(blocked.status, 429);
      assert.equal(blocked.body.code, "rate_limited");
      assert.ok(Number(blocked.headers.get("retry-after")) > 0);
      assert.equal(blocked.sessionCookie, undefined);
      // Another email from the same address has its own budget.
      assert.equal((await attempt("other@example.test", TEST_PASSWORD)).status, 200);
    } finally {
      await s.close();
    }
  });

  test("sign-up: blocked after the limit per IP", async () => {
    const s = await startTestServer({
      rateLimits: { signIn: { max: 100, windowMs: 60_000 }, signUp: { max: 1, windowMs: 60_000 } },
    });
    try {
      await s.signUpStudent("first@example.test");
      const res = await s.request("POST", "/api/auth/sign-up", { body: s.signUpBody("second@example.test") });
      assert.equal(res.status, 429);
      assert.equal(s.db.select().from(users).where(eq(users.email, "second@example.test")).get(), undefined);
    } finally {
      await s.close();
    }
  });
});
