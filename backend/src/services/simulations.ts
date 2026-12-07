import { and, asc, desc, eq } from "drizzle-orm";
import { rubricLevels } from "../ai/submissionFeedback";
import type { AuthUser } from "../auth/middleware";
import {
  careerPaths,
  rubricCriteria,
  simulations,
  simulationVersionCriteria,
  simulationVersions,
  skillAreas,
  snapshots,
  submissions,
} from "../db/schema";
import type { Db } from "../db/types";
import { ApiError } from "../http/errors";

// Read-only access to simulations, their versions and published rubrics (flow-1 steps 2–4).

/** v1 has one career path (Junior Frontend Developer); it is the first one. */
export function getCareerPath(db: Db) {
  return db.select().from(careerPaths).orderBy(asc(careerPaths.id)).limit(1).get() ?? null;
}

/** BR-1: has the student completed the career snapshot for this path? */
export function getSnapshot(db: Db, userId: number, careerPathId: number) {
  return (
    db
      .select({ completedAt: snapshots.completedAt })
      .from(snapshots)
      .where(and(eq(snapshots.userId, userId), eq(snapshots.careerPathId, careerPathId)))
      .get() ?? null
  );
}

export const snapshotRequired = () =>
  new ApiError(409, "snapshot_required", "Complete your career snapshot before starting a simulation.");

export const notFound = () => new ApiError(404, "not_found", "Not found");

/** The published version of a simulation (at most one, enforced by the database). */
export function getPublishedVersion(db: Db, simulationId: number) {
  return (
    db
      .select()
      .from(simulationVersions)
      .where(and(eq(simulationVersions.simulationId, simulationId), eq(simulationVersions.status, "published")))
      .get() ?? null
  );
}

export function listSimulations(db: Db) {
  const path = getCareerPath(db);
  if (!path) return [];
  return db
    .select({ id: simulations.id, code: simulations.code, title: simulations.title })
    .from(simulations)
    .where(eq(simulations.careerPathId, path.id))
    .orderBy(asc(simulations.code))
    .all()
    .map((sim) => {
      const published = getPublishedVersion(db, sim.id);
      return {
        ...sim,
        available: published !== null,
        publishedVersion: published ? { id: published.id, versionNumber: published.versionNumber } : null,
      };
    });
}

export function getSimulation(db: Db, simulationId: number) {
  return db.select().from(simulations).where(eq(simulations.id, simulationId)).get() ?? null;
}

export function getOverview(db: Db, simulationId: number) {
  const sim = getSimulation(db, simulationId);
  if (!sim) throw notFound();
  const published = getPublishedVersion(db, sim.id);
  return {
    id: sim.id,
    code: sim.code,
    title: sim.title,
    available: published !== null,
    publishedVersion: published
      ? { id: published.id, versionNumber: published.versionNumber, publishedAt: published.publishedAt, summary: published.summary }
      : null,
  };
}

/**
 * Every version of a simulation, newest first, for staff test mode (preview of drafts and
 * retired versions). Students never get this list (routes/simulations.ts: staff only).
 */
export function listVersions(db: Db, simulationId: number) {
  const sim = getSimulation(db, simulationId);
  if (!sim) throw notFound();
  return db
    .select({
      id: simulationVersions.id,
      versionNumber: simulationVersions.versionNumber,
      status: simulationVersions.status,
      publishedAt: simulationVersions.publishedAt,
      approvedBy: simulationVersions.approvedBy,
    })
    .from(simulationVersions)
    .where(eq(simulationVersions.simulationId, sim.id))
    .orderBy(desc(simulationVersions.versionNumber))
    .all()
    // Whether an administrator approved it; never who (no personal data in test mode).
    .map(({ approvedBy, ...v }) => ({ ...v, approved: approvedBy !== null }));
}

const isStaff = (user: AuthUser) => user.role === "content_author" || user.role === "administrator";

/**
 * A version the user may read, or a 404/409 ApiError.
 * - It must belong to the simulation in the URL.
 * - Staff (test mode, read-only) may read any version, including drafts.
 * - Students need a completed snapshot (BR-1) and may read the published version, or
 *   an older version they submitted against (to understand their earlier feedback, BR-13).
 */
export function getReadableVersion(db: Db, user: AuthUser, simulationId: number, versionId: number) {
  const row = db
    .select({ version: simulationVersions, careerPathId: simulations.careerPathId })
    .from(simulationVersions)
    .innerJoin(simulations, eq(simulationVersions.simulationId, simulations.id))
    .where(and(eq(simulationVersions.id, versionId), eq(simulationVersions.simulationId, simulationId)))
    .get();
  if (!row) throw notFound();
  if (isStaff(user)) return row.version;

  if (!getSnapshot(db, user.id, row.careerPathId)) throw snapshotRequired();
  if (row.version.status === "published") return row.version;
  const ownSubmission = db
    .select({ id: submissions.id })
    .from(submissions)
    .where(and(eq(submissions.userId, user.id), eq(submissions.simulationVersionId, versionId)))
    .get();
  if (ownSubmission) return row.version;
  throw notFound();
}

export function versionDetails(version: typeof simulationVersions.$inferSelect) {
  return {
    id: version.id,
    simulationId: version.simulationId,
    versionNumber: version.versionNumber,
    status: version.status,
    publishedAt: version.publishedAt,
    summary: version.summary,
    brief: version.brief,
    starterUrl: version.starterUrl,
    requiredDeliverables: version.requiredDeliverables,
  };
}

const levelKeys = ["notYetDemonstrated", "developing", "meets", "strong"] as const;

/** The published rubric of the exact version, with the four level descriptors (BR-3). */
export function getRubric(db: Db, versionId: number) {
  const criteria = db
    .select({
      code: rubricCriteria.code,
      name: rubricCriteria.name,
      skillArea: skillAreas.name,
      levelDescriptors: simulationVersionCriteria.levelDescriptors,
    })
    .from(simulationVersionCriteria)
    .innerJoin(rubricCriteria, eq(simulationVersionCriteria.criterionId, rubricCriteria.id))
    .innerJoin(skillAreas, eq(rubricCriteria.skillAreaId, skillAreas.id))
    .where(eq(simulationVersionCriteria.simulationVersionId, versionId))
    .orderBy(asc(rubricCriteria.code))
    .all();
  return {
    versionId,
    levels: rubricLevels.map((label, level) => ({ level, label })),
    criteria: criteria.map(({ code, name, skillArea, levelDescriptors }) => ({
      code,
      name,
      skillArea,
      levels: levelKeys.map((key, level) => ({ level, label: rubricLevels[level]!, description: levelDescriptors[key] })),
    })),
  };
}
