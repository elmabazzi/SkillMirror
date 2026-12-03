import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { AiError } from "../ai/errors";
import {
  feedbackItems,
  readinessSummaries,
  rubricCriteria,
  simulations,
  skillAreas,
  snapshotRatings,
  snapshots,
  submissions,
} from "../db/schema";
import type { Db } from "../db/types";

// Skill-gap analysis (docs/rules-and-flows.md §6). Calculated, never stored
// (docs/data-model.md §5). No AI is involved: the classification is a fixed rule.

export type SkillStatus = "strength" | "gap" | "blind_spot" | "not_assessed";

export type SkillAreaAnalysis = {
  skillAreaId: number;
  name: string;
  /** Self-rating from the snapshot, 1-4 (null if not rated). */
  selfRating: number | null;
  /** Average of the mapped criteria levels, rounded down (0-3); null when not assessed. */
  demonstratedLevel: number | null;
  status: SkillStatus;
  /** Feedback comments behind the demonstrated level (latest attempts only). */
  evidence: string[];
};

/**
 * §6 classification for one skill area.
 * - demonstrated = average of criterion levels (latest attempts), rounded down
 * - strength: demonstrated >= 2; gap: demonstrated < 2
 * - blind spot: self-rating (converted to 0-3) at least 2 levels above demonstrated
 * - not assessed: no evidence
 * A blind spot is always also below level 2, so it is reported as the more specific "blind_spot".
 */
export function classifySkillArea(selfRating: number | null, levels: number[]): { demonstratedLevel: number | null; status: SkillStatus } {
  if (levels.length === 0) return { demonstratedLevel: null, status: "not_assessed" };
  const demonstratedLevel = Math.floor(levels.reduce((a, b) => a + b, 0) / levels.length);
  if (selfRating !== null && selfRating - 1 >= demonstratedLevel + 2) return { demonstratedLevel, status: "blind_spot" };
  return { demonstratedLevel, status: demonstratedLevel >= 2 ? "strength" : "gap" };
}

/**
 * Builds the gap analysis for one student and career path.
 * BR-7: requires the snapshot and at least one evaluated submission for every
 * simulation of the path; otherwise throws AiError("prerequisites_missing").
 * BR-5: only the most recent evaluated attempt of each simulation counts.
 */
export function buildGapAnalysis(db: Db, userId: number, careerPathId: number): SkillAreaAnalysis[] {
  const snapshot = db
    .select({ id: snapshots.id })
    .from(snapshots)
    .where(and(eq(snapshots.userId, userId), eq(snapshots.careerPathId, careerPathId)))
    .get();
  if (!snapshot) throw new AiError("prerequisites_missing", "career snapshot not completed (BR-7)");

  const pathSimulations = db.select({ id: simulations.id, code: simulations.code }).from(simulations).where(eq(simulations.careerPathId, careerPathId)).all();
  if (pathSimulations.length === 0) throw new AiError("prerequisites_missing", "career path has no simulations");

  const latestSubmissionIds: number[] = [];
  const notEvaluated: string[] = [];
  for (const simulation of pathSimulations) {
    const latest = db
      .select({ id: submissions.id })
      .from(submissions)
      .where(and(eq(submissions.userId, userId), eq(submissions.simulationId, simulation.id), isNotNull(submissions.evaluatedAt)))
      .orderBy(desc(submissions.attemptNumber))
      .limit(1)
      .get();
    if (latest) latestSubmissionIds.push(latest.id);
    else notEvaluated.push(simulation.code);
  }
  if (notEvaluated.length) {
    throw new AiError("prerequisites_missing", `no evaluated submission for ${notEvaluated.join(", ")} (BR-7)`);
  }

  const levels = db
    .select({ skillAreaId: rubricCriteria.skillAreaId, level: feedbackItems.level, comment: feedbackItems.comment })
    .from(feedbackItems)
    .innerJoin(rubricCriteria, eq(feedbackItems.criterionId, rubricCriteria.id))
    .where(inArray(feedbackItems.submissionId, latestSubmissionIds))
    .all();

  const ratings = db
    .select({ skillAreaId: snapshotRatings.skillAreaId, rating: snapshotRatings.rating })
    .from(snapshotRatings)
    .where(eq(snapshotRatings.snapshotId, snapshot.id))
    .all();

  const areas = db.select({ id: skillAreas.id, name: skillAreas.name }).from(skillAreas).where(eq(skillAreas.careerPathId, careerPathId)).all();

  return areas.map((area) => {
    const areaLevels = levels.filter((l) => l.skillAreaId === area.id);
    const selfRating = ratings.find((r) => r.skillAreaId === area.id)?.rating ?? null;
    const { demonstratedLevel, status } = classifySkillArea(
      selfRating,
      areaLevels.map((l) => l.level),
    );
    return {
      skillAreaId: area.id,
      name: area.name,
      selfRating,
      demonstratedLevel,
      status,
      evidence: areaLevels.map((l) => l.comment),
    };
  });
}

/** Loads the summary's owner and career path, or throws AiError("not_found"). */
export function loadSummaryOwner(db: Db, summaryId: number) {
  const summary = db
    .select({ id: readinessSummaries.id, userId: readinessSummaries.userId, careerPathId: readinessSummaries.careerPathId })
    .from(readinessSummaries)
    .where(eq(readinessSummaries.id, summaryId))
    .get();
  if (!summary) throw new AiError("not_found", `readiness summary ${summaryId}`);
  return summary;
}
