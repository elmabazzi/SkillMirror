import { and, asc, eq } from "drizzle-orm";
import { skillAreas, snapshotGoals, snapshotRatings, snapshots } from "../db/schema";
import type { Db } from "../db/types";
import { ApiError, type FieldError } from "../http/errors";
import { getCareerPath, getSnapshot } from "./simulations";

// The career snapshot (Journey 1, BR-1): interests, goal, weekly time and a self-rating
// for every skill area of the path. Self-perception only: never an assessment (BR-4).
// The answers are only ever written here; no endpoint returns them (BR-9).

export type SnapshotGoal = (typeof snapshotGoals)[number];

export type SnapshotAnswers = {
  interests: string;
  goal: SnapshotGoal;
  weeklyHours: number;
  ratings: { skillAreaId: number; rating: number }[];
};

export const MAX_INTERESTS_CHARS = 2000;
export const MAX_WEEKLY_HOURS = 168;
export const MIN_RATING = 1;
export const MAX_RATING = 4;

export const snapshotExists = () =>
  new ApiError(409, "snapshot_exists", "You've already completed your career snapshot.");

const snapshotUnavailable = () =>
  new ApiError(409, "snapshot_unavailable", "The career snapshot isn't available yet. Please try again later.");

const validationFailed = (fieldErrors: FieldError[]) =>
  new ApiError(422, "validation_failed", "Your snapshot wasn't saved. Check the highlighted answers.", { fieldErrors });

/** What the snapshot form needs: the path and its skill areas (from the database). */
export function getSnapshotQuestions(db: Db, userId: number) {
  const path = getCareerPath(db);
  if (!path) return { careerPath: null, skillAreas: [], goals: [...snapshotGoals], completed: false };
  return {
    careerPath: { id: path.id, name: path.name },
    skillAreas: listSkillAreas(db, path.id),
    goals: [...snapshotGoals],
    completed: getSnapshot(db, userId, path.id) !== null,
  };
}

function listSkillAreas(db: Db, careerPathId: number) {
  return db
    .select({ id: skillAreas.id, name: skillAreas.name })
    .from(skillAreas)
    .where(eq(skillAreas.careerPathId, careerPathId))
    .orderBy(asc(skillAreas.id))
    .all();
}

/**
 * Saves the snapshot and one rating for EVERY skill area of the path in one
 * transaction (data-model §4 "Complete snapshot"). One snapshot per student per path:
 * a second one answers 409 snapshot_exists, also when two requests race (unique key).
 * The caller has already checked the shape of the answers (types and ranges);
 * this checks them against the database and the field rules again.
 */
export function completeSnapshot(db: Db, userId: number, answers: SnapshotAnswers): { completedAt: Date } {
  const path = getCareerPath(db);
  if (!path) throw snapshotUnavailable();
  const areas = listSkillAreas(db, path.id);
  if (areas.length === 0) throw snapshotUnavailable();

  const errors = checkAnswers(answers, areas);
  if (errors.length > 0) throw validationFailed(errors);

  const completedAt = new Date();
  try {
    db.transaction((tx) => {
      const existing = tx
        .select({ id: snapshots.id })
        .from(snapshots)
        .where(and(eq(snapshots.userId, userId), eq(snapshots.careerPathId, path.id)))
        .get();
      if (existing) throw snapshotExists();

      const snapshot = tx
        .insert(snapshots)
        .values({
          userId,
          careerPathId: path.id,
          interests: answers.interests.trim(),
          goal: answers.goal,
          weeklyHours: answers.weeklyHours,
          completedAt,
        })
        .returning({ id: snapshots.id })
        .get();
      for (const { skillAreaId, rating } of answers.ratings) {
        tx.insert(snapshotRatings).values({ snapshotId: snapshot.id, skillAreaId, careerPathId: path.id, rating }).run();
      }
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw snapshotExists();
    throw error;
  }
  return { completedAt };
}

function checkAnswers(answers: SnapshotAnswers, areas: { id: number; name: string }[]): FieldError[] {
  const errors: FieldError[] = [];
  const interests = answers.interests.trim();
  if (!interests) errors.push({ field: "interests", message: "Tell us about your interests and motivations." });
  else if (interests.length > MAX_INTERESTS_CHARS) errors.push({ field: "interests", message: "Use at most 2,000 characters." });
  if (!snapshotGoals.includes(answers.goal)) errors.push({ field: "goal", message: "Choose a goal." });
  if (!Number.isInteger(answers.weeklyHours) || answers.weeklyHours < 0 || answers.weeklyHours > MAX_WEEKLY_HOURS) {
    errors.push({ field: "weeklyHours", message: "Enter a whole number of hours from 0 to 168." });
  }

  // Exactly one rating for every skill area of the path, nothing else.
  const known = new Set(areas.map((a) => a.id));
  const seen = new Set<number>();
  for (const { skillAreaId, rating } of answers.ratings) {
    const field = `ratings.${skillAreaId}`;
    if (!known.has(skillAreaId)) errors.push({ field, message: "This skill area isn't part of the career snapshot." });
    else if (seen.has(skillAreaId)) errors.push({ field, message: "Rate each skill area once." });
    else if (!Number.isInteger(rating) || rating < MIN_RATING || rating > MAX_RATING) errors.push({ field, message: "Choose a rating from 1 to 4." });
    seen.add(skillAreaId);
  }
  for (const area of areas) {
    if (!seen.has(area.id)) errors.push({ field: `ratings.${area.id}`, message: `Choose a rating for ${area.name}.` });
  }
  return errors;
}

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  const cause = (error as { cause?: { code?: unknown } })?.cause?.code;
  return [code, cause].some((c) => c === "SQLITE_CONSTRAINT_UNIQUE" || c === "SQLITE_CONSTRAINT_PRIMARYKEY");
}
