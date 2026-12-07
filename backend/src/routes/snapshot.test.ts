import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { simulations, simulationVersions, skillAreas, snapshotRatings, snapshots } from "../db/schema";
import { seedDevContent } from "../devtools/devData";
import { completeSnapshot } from "../services/snapshots";
import { createAccountWithPassword, startTestServer } from "../test/http";

// The career snapshot endpoints (Journey 1, BR-1): GET /api/snapshots/questions and
// POST /api/snapshots. Content is the development placeholder seed (8 skill areas,
// published S2), loaded into the in-memory test database.

type Server = Awaited<ReturnType<typeof startTestServer>>;

async function setup() {
  const s = await startTestServer();
  seedDevContent(s.db, {} as NodeJS.ProcessEnv);
  const areas = s.db.select({ id: skillAreas.id, name: skillAreas.name }).from(skillAreas).all();
  const s2 = s.db.select().from(simulations).where(eq(simulations.code, "S2")).get()!;
  const s2Version = s.db.select().from(simulationVersions).where(eq(simulationVersions.simulationId, s2.id)).get()!;
  return { s, areas, s2, s2Version };
}

const validBody = (areas: { id: number }[], overrides: Record<string, unknown> = {}) => ({
  interests: "I enjoy building interfaces people find easy to use.",
  goal: "internship",
  weeklyHours: 6,
  ratings: areas.map((a, i) => ({ skillAreaId: a.id, rating: (i % 4) + 1 })),
  ...overrides,
});

const counts = (s: Server) => ({
  snapshots: s.db.select().from(snapshots).all().length,
  ratings: s.db.select().from(snapshotRatings).all().length,
});

describe("snapshot endpoints: access", () => {
  let s: Server;
  let areas: { id: number; name: string }[];
  let authorCookie: string;
  let adminCookie: string;

  before(async () => {
    ({ s, areas } = await setup());
    await createAccountWithPassword(s.db, s.auth, { email: "author@example.test", role: "content_author" });
    await createAccountWithPassword(s.db, s.auth, { email: "admin@example.test", role: "administrator" });
    authorCookie = (await s.signIn("author@example.test")).cookie;
    adminCookie = (await s.signIn("admin@example.test")).cookie;
  });
  after(() => s.close());

  test("both endpoints answer 401 without a session", async () => {
    assert.equal((await s.request("GET", "/api/snapshots/questions")).status, 401);
    assert.equal((await s.request("POST", "/api/snapshots", { body: validBody(areas) })).status, 401);
    assert.deepEqual(counts(s), { snapshots: 0, ratings: 0 });
  });

  for (const role of ["content author", "administrator"] as const) {
    test(`a ${role} gets 403 on both endpoints and nothing is stored`, async () => {
      const cookie = role === "administrator" ? adminCookie : authorCookie;
      const get = await s.request("GET", "/api/snapshots/questions", { cookie });
      assert.equal(get.status, 403);
      assert.equal(get.body.code, "forbidden");
      const post = await s.request("POST", "/api/snapshots", { cookie, body: validBody(areas) });
      assert.equal(post.status, 403);
      assert.deepEqual(counts(s), { snapshots: 0, ratings: 0 });
    });
  }

  test("POST needs an allowed Origin like every state-changing request", async () => {
    const { cookie } = await s.signUpStudent("origin@example.test");
    for (const origin of [null, "https://evil.example"]) {
      const res = await s.request("POST", "/api/snapshots", { cookie, origin, body: validBody(areas) });
      assert.equal(res.status, 403, String(origin));
    }
    assert.deepEqual(counts(s), { snapshots: 0, ratings: 0 });
  });
});

describe("GET /api/snapshots/questions", () => {
  test("returns the path's skill areas from the database, the goals and the student's own status", async () => {
    const { s, areas } = await setup();
    try {
      const { cookie } = await s.signUpStudent("q@example.test");
      const res = await s.request("GET", "/api/snapshots/questions", { cookie });
      assert.equal(res.status, 200);
      assert.equal(res.body.careerPath.name, "Junior Frontend Developer");
      assert.deepEqual(res.body.skillAreas, areas);
      assert.equal(res.body.skillAreas.length, 8);
      assert.deepEqual(res.body.goals, ["explore", "internship", "first_job"]);
      assert.equal(res.body.completed, false);

      await s.request("POST", "/api/snapshots", { cookie, body: validBody(areas) });
      const after_ = await s.request("GET", "/api/snapshots/questions", { cookie });
      assert.equal(after_.body.completed, true);
      // The questions never echo the saved answers (BR-9).
      assert.ok(!JSON.stringify(after_.body).includes("easy to use"));
      assert.equal("ratings" in after_.body, false);

      // Another student's status is their own.
      const other = await s.signUpStudent("q2@example.test");
      assert.equal((await s.request("GET", "/api/snapshots/questions", { cookie: other.cookie })).body.completed, false);
    } finally {
      await s.close();
    }
  });

  test("with no content yet: no path, no skill areas, and saving is refused", async () => {
    const s = await startTestServer();
    try {
      const { cookie } = await s.signUpStudent("empty@example.test");
      const res = await s.request("GET", "/api/snapshots/questions", { cookie });
      assert.equal(res.status, 200);
      assert.equal(res.body.careerPath, null);
      assert.deepEqual(res.body.skillAreas, []);
      const post = await s.request("POST", "/api/snapshots", {
        cookie,
        body: { interests: "x", goal: "explore", weeklyHours: 1, ratings: [] },
      });
      assert.equal(post.status, 409);
      assert.equal(post.body.code, "snapshot_unavailable");
      assert.deepEqual(counts(s), { snapshots: 0, ratings: 0 });
    } finally {
      await s.close();
    }
  });
});

describe("POST /api/snapshots: validation (nothing stored)", () => {
  let s: Server;
  let areas: { id: number; name: string }[];
  let cookie: string;

  before(async () => {
    ({ s, areas } = await setup());
    cookie = (await s.signUpStudent("v@example.test")).cookie;
  });
  after(() => s.close());

  async function expect422(body: unknown, field: string) {
    const res = await s.request("POST", "/api/snapshots", { cookie, body });
    assert.equal(res.status, 422, JSON.stringify(res.body));
    assert.equal(res.body.code, "validation_failed");
    const fields = (res.body.errors as { field: string; message: string }[]).map((e) => e.field);
    assert.ok(fields.includes(field), `expected ${field} in ${JSON.stringify(res.body.errors)}`);
    for (const e of res.body.errors) assert.ok(e.message.length > 0);
    assert.deepEqual(counts(s), { snapshots: 0, ratings: 0 });
    return res;
  }

  const check422 = async (body: unknown, field: string): Promise<void> => {
    await expect422(body, field);
  };

  const ratingsWith = (index: number, change: Record<string, unknown> | null) =>
    areas.flatMap((a, i) => (i !== index ? [{ skillAreaId: a.id, rating: 2 }] : change === null ? [] : [{ skillAreaId: a.id, rating: 2, ...change }]));

  test("interests missing", () => check422(validBody(areas, { interests: undefined }), "interests"));
  test("interests blank", () => check422(validBody(areas, { interests: "   \n " }), "interests"));
  test("interests over 2,000 characters", () => check422(validBody(areas, { interests: "x".repeat(2001) }), "interests"));
  test("interests not a string", () => check422(validBody(areas, { interests: 42 }), "interests"));
  test("goal missing", () => check422(validBody(areas, { goal: undefined }), "goal"));
  test("goal not one of the three", () => check422(validBody(areas, { goal: "get_hired" }), "goal"));
  test("weekly hours missing", () => check422(validBody(areas, { weeklyHours: undefined }), "weeklyHours"));
  test("weekly hours negative", () => check422(validBody(areas, { weeklyHours: -1 }), "weeklyHours"));
  test("weekly hours fractional", () => check422(validBody(areas, { weeklyHours: 2.5 }), "weeklyHours"));
  test("weekly hours over 168", () => check422(validBody(areas, { weeklyHours: 169 }), "weeklyHours"));
  test("weekly hours as a string", () => check422(validBody(areas, { weeklyHours: "5" }), "weeklyHours"));
  test("ratings missing", () => check422(validBody(areas, { ratings: undefined }), "ratings"));

  test("one skill area not rated → that area's field, named in the message", async () => {
    const res = await expect422(validBody(areas, { ratings: ratingsWith(3, null) }), `ratings.${areas[3]!.id}`);
    const error = res.body.errors.find((e: { field: string }) => e.field === `ratings.${areas[3]!.id}`);
    assert.equal(error.message, `Choose a rating for ${areas[3]!.name}.`);
  });
  test("no ratings at all → one error per skill area", async () => {
    const res = await expect422(validBody(areas, { ratings: [] }), `ratings.${areas[0]!.id}`);
    assert.equal(res.body.errors.length, areas.length);
  });
  test("a skill area rated twice", () =>
    check422(validBody(areas, { ratings: [...ratingsWith(-1, null), { skillAreaId: areas[0]!.id, rating: 3 }] }), `ratings.${areas[0]!.id}`));
  test("rating 0", () => check422(validBody(areas, { ratings: ratingsWith(1, { rating: 0 }) }), `ratings.${areas[1]!.id}`));
  test("rating 5", () => check422(validBody(areas, { ratings: ratingsWith(1, { rating: 5 }) }), `ratings.${areas[1]!.id}`));
  test("rating fractional", () => check422(validBody(areas, { ratings: ratingsWith(2, { rating: 2.5 }) }), `ratings.${areas[2]!.id}`));
  test("a rating for an unknown skill area", () =>
    check422(validBody(areas, { ratings: [...ratingsWith(-1, null), { skillAreaId: 99_999, rating: 2 }] }), "ratings.99999"));
  test("an extra field in a rating", () => check422(validBody(areas, { ratings: ratingsWith(0, { note: "x" }) }), `ratings.${areas[0]!.id}`));
  test("a userId field cannot be sent (the user comes from the session)", () => check422(validBody(areas, { userId: 1 }), "userId"));
  test("any other unknown field", () => check422(validBody(areas, { score: 3 }), "score"));
  test("not a JSON object", () => check422([], "body"));

  test("several problems are reported together", async () => {
    const res = await expect422(validBody(areas, { interests: "", goal: "x", weeklyHours: -2 }), "interests");
    const fields = res.body.errors.map((e: { field: string }) => e.field);
    assert.deepEqual(fields.sort(), ["goal", "interests", "weeklyHours"]);
  });
});

describe("POST /api/snapshots: saving", () => {
  test("stores 1 snapshot and a rating for every skill area of the session's student; then BR-1 is lifted", async () => {
    const { s, areas, s2, s2Version } = await setup();
    try {
      const student = await s.signUpStudent("ok@example.test");
      const brief = () => s.request("GET", `/api/simulations/${s2.id}/versions/${s2Version.id}`, { cookie: student.cookie });
      assert.equal((await brief()).status, 409, "BR-1: the brief needs a snapshot");

      const body = validBody(areas, { interests: "  I like making forms work for everyone.  " });
      const res = await s.request("POST", "/api/snapshots", { cookie: student.cookie, body });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal(res.body.completed, true);
      assert.ok(!Number.isNaN(Date.parse(res.body.completedAt)));
      // Only the confirmation comes back, not the answers (BR-9).
      assert.deepEqual(Object.keys(res.body).sort(), ["completed", "completedAt", "status"]);

      const rows = s.db.select().from(snapshots).all();
      assert.equal(rows.length, 1);
      const snap = rows[0]!;
      assert.equal(snap.userId, student.user.id);
      assert.equal(snap.interests, "I like making forms work for everyone.");
      assert.equal(snap.goal, "internship");
      assert.equal(snap.weeklyHours, 6);
      const ratings = s.db.select().from(snapshotRatings).where(eq(snapshotRatings.snapshotId, snap.id)).all();
      assert.equal(ratings.length, 8);
      for (const [i, area] of areas.entries()) {
        assert.equal(ratings.find((r) => r.skillAreaId === area.id)?.rating, (i % 4) + 1);
      }

      const status = await s.request("GET", "/api/snapshots/status", { cookie: student.cookie });
      assert.equal(status.body.completed, true);
      assert.equal((await s.request("GET", "/api/dashboard", { cookie: student.cookie })).body.snapshotCompleted, true);
      assert.equal((await brief()).status, 200, "BR-1 lifted");
    } finally {
      await s.close();
    }
  });

  test("a second snapshot answers 409 snapshot_exists and changes nothing", async () => {
    const { s, areas } = await setup();
    try {
      const { cookie } = await s.signUpStudent("twice@example.test");
      assert.equal((await s.request("POST", "/api/snapshots", { cookie, body: validBody(areas) })).status, 201);
      const before_ = { snapshots: s.db.select().from(snapshots).all(), ratings: s.db.select().from(snapshotRatings).all() };

      const again = await s.request("POST", "/api/snapshots", {
        cookie,
        body: validBody(areas, { interests: "Changed my mind", goal: "first_job", ratings: areas.map((a) => ({ skillAreaId: a.id, rating: 4 })) }),
      });
      assert.equal(again.status, 409);
      assert.equal(again.body.code, "snapshot_exists");
      assert.deepEqual({ snapshots: s.db.select().from(snapshots).all(), ratings: s.db.select().from(snapshotRatings).all() }, before_);
    } finally {
      await s.close();
    }
  });

  test("two students each get their own snapshot", async () => {
    const { s, areas } = await setup();
    try {
      const a = await s.signUpStudent("a@example.test");
      const b = await s.signUpStudent("b@example.test");
      assert.equal((await s.request("POST", "/api/snapshots", { cookie: a.cookie, body: validBody(areas) })).status, 201);
      assert.equal((await s.request("POST", "/api/snapshots", { cookie: b.cookie, body: validBody(areas) })).status, 201);
      assert.deepEqual(counts(s), { snapshots: 2, ratings: 16 });
      assert.deepEqual(s.db.select({ userId: snapshots.userId }).from(snapshots).all().map((r) => r.userId).sort(), [a.user.id, b.user.id].sort());
    } finally {
      await s.close();
    }
  });
});

describe("completeSnapshot service: all or nothing", () => {
  test("a failure while saving the ratings rolls back the snapshot too", async () => {
    const { s, areas } = await setup();
    try {
      const { user } = await s.signUpStudent("atomic@example.test");
      // TEST-ONLY trigger: the database refuses the LAST rating, after the snapshot and
      // the other ratings were already inserted inside the transaction.
      const last = areas.at(-1)!.id;
      s.db.run(sql.raw(`CREATE TRIGGER test_fail_last_rating BEFORE INSERT ON snapshot_ratings WHEN NEW.skill_area_id = ${last} BEGIN SELECT RAISE(ABORT, 'test failure'); END`));
      const ratings = areas.map((a) => ({ skillAreaId: a.id, rating: 2 }));
      assert.throws(() => completeSnapshot(s.db, user.id, { interests: "x", goal: "explore", weeklyHours: 1, ratings }), /test failure/);
      assert.deepEqual(counts(s), { snapshots: 0, ratings: 0 });
    } finally {
      await s.close();
    }
  });
});
