import { and, asc, eq } from "drizzle-orm";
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
import { ApiError } from "../http/errors";
import { getCareerPath } from "../services/simulations";
import { completeSnapshot } from "../services/snapshots";
import {
  CAREER_PATH_NAME,
  OLD_PLACEHOLDER_STARTER_URL,
  PLACEHOLDER_STARTER_URL,
  placeholderLevelDescriptors,
  placeholderSnapshot,
  s2Brief,
  s2RequiredDeliverables,
  s2RubricCodes,
  s2Summary,
  simulationTitles,
  skillProfile,
} from "./placeholderContent";

// Development-only database helpers behind `npm run db:seed-dev` and
// `npm run dev:complete-snapshot`. Never imported by the application.
// Both are idempotent, run in one transaction each, and refuse to run in production.

export class DevToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DevToolError";
  }
}

/** Refuses to run when NODE_ENV is "production". */
export function assertNotProduction(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV?.trim().toLowerCase() === "production") {
    throw new DevToolError("Refusing to run: NODE_ENV is \"production\". This tool is for local development only.");
  }
}

export type SeedResult =
  | { created: true; careerPathId: number; skillAreas: number; criteria: number; simulations: number; s2VersionId: number }
  | { created: false; careerPathId: number };

/**
 * Inserts the placeholder Junior Frontend Developer content: the path, its 8 skill
 * areas and 11 criteria, S1–S3, and one published S2 version with its rubric.
 * If the career path already exists, nothing is changed (it may be real content).
 */
export function seedDevContent(db: Db, env: NodeJS.ProcessEnv = process.env): SeedResult {
  assertNotProduction(env);

  return db.transaction((tx) => {
    const existing = tx.select().from(careerPaths).where(eq(careerPaths.name, CAREER_PATH_NAME)).get();
    if (existing) return { created: false, careerPathId: existing.id };

    const path = tx.insert(careerPaths).values({ name: CAREER_PATH_NAME }).returning().get();
    const criterionIds = new Map<string, number>();
    for (const { area, criteria } of skillProfile) {
      const skillArea = tx.insert(skillAreas).values({ careerPathId: path.id, name: area }).returning().get();
      for (const { code, name } of criteria) {
        const row = tx.insert(rubricCriteria).values({ skillAreaId: skillArea.id, code, name }).returning().get();
        criterionIds.set(code, row.id);
      }
    }

    let s2VersionId = 0;
    for (const { code, title } of simulationTitles) {
      const sim = tx.insert(simulations).values({ careerPathId: path.id, code, title }).returning().get();
      if (code !== "S2") continue; // S1 and S3 have no content yet: shown as "not available"
      const version = tx
        .insert(simulationVersions)
        .values({
          simulationId: sim.id,
          versionNumber: 1,
          status: "published",
          publishedAt: new Date(),
          summary: s2Summary,
          brief: s2Brief,
          starterUrl: PLACEHOLDER_STARTER_URL,
          requiredDeliverables: s2RequiredDeliverables,
        })
        .returning()
        .get();
      for (const criterionCode of s2RubricCodes) {
        tx.insert(simulationVersionCriteria)
          .values({
            simulationVersionId: version.id,
            criterionId: criterionIds.get(criterionCode)!,
            levelDescriptors: placeholderLevelDescriptors(criterionCode),
          })
          .run();
      }
      s2VersionId = version.id;
    }

    return {
      created: true,
      careerPathId: path.id,
      skillAreas: skillProfile.length,
      criteria: criterionIds.size,
      simulations: simulationTitles.length,
      s2VersionId,
    };
  });
}

/**
 * Earlier seeds gave S2 version 1 a starter link to example.com, so "Download the starter
 * project" left the site. Points such rows at the real local starter ZIP. Only that exact
 * old development value is changed (never real content, never any other field).
 * Returns how many versions were repaired.
 */
export function repairPlaceholderStarterUrl(db: Db, env: NodeJS.ProcessEnv = process.env): number {
  assertNotProduction(env);
  return db
    .update(simulationVersions)
    .set({ starterUrl: PLACEHOLDER_STARTER_URL })
    .where(eq(simulationVersions.starterUrl, OLD_PLACEHOLDER_STARTER_URL))
    .run().changes;
}

export type SnapshotResult = { created: boolean; userId: number; email: string; ratings: number };

/**
 * Gives an existing student account a completed career snapshot (BR-1): the snapshot
 * and one self-rating for EVERY skill area of the path, in one transaction
 * (data-model §4 "Complete snapshot"). Does nothing if the student already has one.
 */
export function completeDevSnapshot(db: Db, rawEmail: string, env: NodeJS.ProcessEnv = process.env): SnapshotResult {
  assertNotProduction(env);

  const email = rawEmail.trim().toLowerCase();
  if (!email) throw new DevToolError("Give the student's email address, e.g. student@example.com.");

  const user = db.select().from(users).where(eq(users.email, email)).get();
  if (!user) {
    throw new DevToolError(`No account for ${email}. Sign up first (see README, "Prepare a local database for Flow 1"), then run this again.`);
  }
  if (user.role !== "student") throw new DevToolError(`Only student accounts can have a snapshot (${email} is ${user.role}).`);
  if (user.deletionRequestedAt) throw new DevToolError(`${email} has requested account deletion; no snapshot is created.`);

  const path = getCareerPath(db);
  const areas = path
    ? db.select({ id: skillAreas.id }).from(skillAreas).where(eq(skillAreas.careerPathId, path.id)).orderBy(asc(skillAreas.id)).all()
    : [];
  if (!path || areas.length === 0) {
    throw new DevToolError("There is no simulation content yet. Run `npm run db:seed-dev --prefix backend` first.");
  }

  // The same service as POST /api/snapshots: one transaction, every skill area rated once.
  try {
    completeSnapshot(db, user.id, {
      interests: placeholderSnapshot.interests,
      goal: placeholderSnapshot.goal,
      weeklyHours: placeholderSnapshot.weeklyHours,
      ratings: areas.map((area) => ({ skillAreaId: area.id, rating: placeholderSnapshot.rating })),
    });
  } catch (error) {
    if (!(error instanceof ApiError && error.code === "snapshot_exists")) throw error;
    const existing = db
      .select({ id: snapshots.id })
      .from(snapshots)
      .where(and(eq(snapshots.userId, user.id), eq(snapshots.careerPathId, path.id)))
      .get()!;
    const ratings = db.select().from(snapshotRatings).where(eq(snapshotRatings.snapshotId, existing.id)).all().length;
    return { created: false, userId: user.id, email, ratings };
  }
  return { created: true, userId: user.id, email, ratings: areas.length };
}
