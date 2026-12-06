import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { describe, test } from "node:test";
import express from "express";
import { users } from "../db/schema";
import { createErrorHandler } from "../http/errors";
import type { UserRole } from "../models";
import { createTestDb } from "../test/helpers";
import { requireAuth, requireRole, type SessionLookup } from "./middleware";
import { roleGroups } from "./permissions";
import { rateLimit } from "./rateLimit";
import { toUserId } from "./userId";

describe("toUserId", () => {
  test("accepts positive integers and plain decimal strings", () => {
    assert.equal(toUserId("1"), 1);
    assert.equal(toUserId("42"), 42);
    assert.equal(toUserId(7), 7);
    assert.equal(toUserId("9007199254740991"), Number.MAX_SAFE_INTEGER);
  });

  for (const bad of ["", "0", "-1", "01", "1e3", "1.5", " 1", "1 ", "0x10", "abc", "9007199254740993", "12345678901234567", 0, -1, 1.5, Number.NaN, Infinity, null, undefined, {}, [1], true]) {
    test(`rejects ${JSON.stringify(bad) ?? String(bad)}`, () => assert.equal(toUserId(bad), null));
  }
});

/** A tiny app with requireAuth + requireRole and a fake session lookup. */
async function protectedApp(sessionUserId: unknown, roles: readonly UserRole[] = roleGroups.anySignedIn) {
  const db = createTestDb();
  const now = new Date();
  const seed = (email: string, role: UserRole) =>
    db.insert(users).values({ email, role, ageConfirmedAt: now, termsAcceptedAt: now }).returning().get();
  seed("student@example.test", "student"); // id 1
  seed("author@example.test", "content_author"); // id 2
  seed("admin@example.test", "administrator"); // id 3

  const logs: string[] = [];
  const getSession: SessionLookup = async () => (sessionUserId === "none" ? null : { user: { id: sessionUserId } });
  const app = express();
  app.get("/protected", requireAuth(db, getSession, (m) => logs.push(m)), requireRole(roles), (req, res) => {
    res.json({ id: req.user!.id, role: req.user!.role });
  });
  app.use(createErrorHandler());
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/protected`);
  const body = await res.json();
  server.close();
  return { status: res.status, body, logs };
}

describe("requireAuth", () => {
  test("converts the library's string id to our numeric id", async () => {
    const res = await protectedApp("1");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { id: 1, role: "student" });
  });

  test("no session → 401", async () => {
    assert.equal((await protectedApp("none")).status, 401);
  });

  for (const bad of ["abc", "0", "1e3", "01", "9007199254740993", -1, 1.5, {}, null]) {
    test(`a malformed session user id ${JSON.stringify(bad)} → 401, logged, never queried`, async () => {
      const res = await protectedApp(bad);
      assert.equal(res.status, 401);
      assert.equal(res.logs.length, 1);
    });
  }

  test("a valid id with no matching user → 401", async () => {
    assert.equal((await protectedApp("999")).status, 401);
  });
});

describe("requireRole", () => {
  test("student-only routes refuse staff (403)", async () => {
    assert.equal((await protectedApp("1", roleGroups.student)).status, 200);
    assert.equal((await protectedApp("2", roleGroups.student)).status, 403);
    assert.equal((await protectedApp("3", roleGroups.student)).status, 403);
  });

  test("staff-only routes refuse students (403)", async () => {
    assert.equal((await protectedApp("1", roleGroups.staff)).status, 403);
    assert.equal((await protectedApp("2", roleGroups.staff)).status, 200);
    assert.equal((await protectedApp("3", roleGroups.staff)).status, 200);
  });

  test("student-or-staff routes allow all three roles", async () => {
    for (const id of ["1", "2", "3"]) assert.equal((await protectedApp(id, roleGroups.studentOrStaff)).status, 200);
  });

  test("the 403 body is generic", async () => {
    const res = await protectedApp("2", roleGroups.student);
    assert.deepEqual(res.body, { status: "error", code: "forbidden", message: "You don't have access to this." });
  });
});

describe("rateLimit", () => {
  test("allows max requests per window, then 429 until the window resets", async () => {
    let time = 0;
    const limiter = rateLimit({ max: 2, windowMs: 1000, key: () => "k", now: () => time });
    const run = () =>
      new Promise<unknown>((resolve) => limiter({} as never, {} as never, (error?: unknown) => resolve(error)));
    assert.equal(await run(), undefined);
    assert.equal(await run(), undefined);
    const blocked = (await run()) as { status: number; headers: Record<string, string> };
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers["Retry-After"], "1");
    time = 1000;
    assert.equal(await run(), undefined);
  });
});
