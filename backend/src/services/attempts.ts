import { and, asc, eq } from "drizzle-orm";
import { simulationVersions, submissions } from "../db/schema";
import type { Db } from "../db/types";

// BR-5: at most three evaluated submissions per student per simulation, counted
// across versions. Submissions rejected by validation are never stored, so they
// never use an attempt. "Attempts used" is calculated, not stored (data-model §5).
export const MAX_ATTEMPTS = 3;

export type Attempt = {
  submissionId: number;
  attemptNumber: number;
  versionId: number;
  versionNumber: number;
  submittedAt: Date;
  evaluatedAt: Date | null;
};

/** The student's own submissions for one simulation, oldest first. */
export function listAttempts(db: Db, userId: number, simulationId: number): Attempt[] {
  return db
    .select({
      submissionId: submissions.id,
      attemptNumber: submissions.attemptNumber,
      versionId: submissions.simulationVersionId,
      versionNumber: simulationVersions.versionNumber,
      submittedAt: submissions.submittedAt,
      evaluatedAt: submissions.evaluatedAt,
    })
    .from(submissions)
    .innerJoin(simulationVersions, eq(submissions.simulationVersionId, simulationVersions.id))
    .where(and(eq(submissions.userId, userId), eq(submissions.simulationId, simulationId)))
    .orderBy(asc(submissions.attemptNumber))
    .all();
}

export function attemptCounts(used: number) {
  return { maxAttempts: MAX_ATTEMPTS, attemptsUsed: used, attemptsRemaining: Math.max(0, MAX_ATTEMPTS - used) };
}
