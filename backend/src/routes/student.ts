import { Router } from "express";
import { z } from "zod";
import { currentUser, requireRole } from "../auth/middleware";
import { roleGroups } from "../auth/permissions";
import { snapshotGoals } from "../db/schema";
import type { Db } from "../db/types";
import { ApiError, type FieldError } from "../http/errors";
import { attemptCounts, listAttempts } from "../services/attempts";
import type { EvaluationRunner } from "../services/evaluationRunner";
import { getCareerPath, getSnapshot, listSimulations } from "../services/simulations";
import {
  completeSnapshot,
  getSnapshotQuestions,
  MAX_INTERESTS_CHARS,
  MAX_RATING,
  MAX_WEEKLY_HOURS,
  MIN_RATING,
} from "../services/snapshots";

// Flow 1 steps 1–2: the career snapshot, its status and the student's dashboard.
// Students only; mounted behind requireAuth.

// Strict: any field not listed (for example `userId`) is rejected. The user is the session's.
const ratingSchema = z.strictObject(
  {
    skillAreaId: z.number({ error: "Choose a skill area." }).int({ error: "Choose a skill area." }).positive({ error: "Choose a skill area." }),
    rating: z
      .number({ error: "Choose a rating from 1 to 4." })
      .int({ error: "Choose a rating from 1 to 4." })
      .min(MIN_RATING, { error: "Choose a rating from 1 to 4." })
      .max(MAX_RATING, { error: "Choose a rating from 1 to 4." }),
  },
  { error: (issue) => (issue.code === "unrecognized_keys" ? "This field is not allowed." : "Choose a rating from 1 to 4.") },
);

const snapshotBody = z.strictObject(
  {
    interests: z
      .string({ error: "Tell us about your interests and motivations." })
      .trim()
      .min(1, { error: "Tell us about your interests and motivations." })
      .max(MAX_INTERESTS_CHARS, { error: "Use at most 2,000 characters." }),
    goal: z.enum(snapshotGoals, { error: "Choose a goal." }),
    weeklyHours: z
      .number({ error: "Enter a whole number of hours from 0 to 168." })
      .int({ error: "Enter a whole number of hours from 0 to 168." })
      .min(0, { error: "Enter a whole number of hours from 0 to 168." })
      .max(MAX_WEEKLY_HOURS, { error: "Enter a whole number of hours from 0 to 168." }),
    // More entries than any path has skill areas is never valid; the service checks the exact set.
    ratings: z.array(ratingSchema, { error: "Rate every skill area." }).max(50, { error: "Rate each skill area once." }),
  },
  { error: (issue) => (issue.code === "unrecognized_keys" ? "This field is not allowed." : "Send the snapshot as JSON.") },
);

/** 422 with one field error per problem; a rating's errors point at `ratings.<skillAreaId>`. */
function parseSnapshotBody(body: unknown) {
  const result = snapshotBody.safeParse(body ?? {});
  if (result.success) return result.data;
  const ratings = (body as { ratings?: unknown } | undefined)?.ratings;
  const fieldOf = (path: PropertyKey[]): string => {
    if (path[0] === "ratings" && typeof path[1] === "number" && Array.isArray(ratings)) {
      const id = (ratings[path[1]] as { skillAreaId?: unknown } | undefined)?.skillAreaId;
      return Number.isInteger(id) && (id as number) > 0 ? `ratings.${id}` : "ratings";
    }
    return path.map(String).join(".") || "body";
  };
  const errors: FieldError[] = [];
  for (const issue of result.error.issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        errors.push({ field: issue.path.length === 0 ? key : fieldOf(issue.path), message: "This field is not allowed." });
      }
    } else {
      errors.push({ field: fieldOf(issue.path), message: issue.message });
    }
  }
  throw new ApiError(422, "validation_failed", "Your snapshot wasn't saved. Check the highlighted answers.", { fieldErrors: errors });
}

export function createStudentRouter(db: Db, runner: EvaluationRunner) {
  const router = Router();
  const studentOnly = requireRole(roleGroups.student);

  router.get("/api/snapshots/status", studentOnly, (req, res) => {
    const user = currentUser(req);
    const path = getCareerPath(db);
    const snapshot = path ? getSnapshot(db, user.id, path.id) : null;
    res.json({ status: "ok", completed: snapshot !== null, completedAt: snapshot?.completedAt ?? null });
  });

  // What the snapshot form needs: skill areas come from the database, never the client.
  router.get("/api/snapshots/questions", studentOnly, (req, res) => {
    res.json({ status: "ok", ...getSnapshotQuestions(db, currentUser(req).id) });
  });

  // Saves the snapshot and every rating in one transaction (Journey 1, BR-1).
  // The answers are never returned, here or by any other endpoint (BR-9).
  router.post("/api/snapshots", studentOnly, (req, res) => {
    const answers = parseSnapshotBody(req.body);
    const { completedAt } = completeSnapshot(db, currentUser(req).id, answers);
    res.status(201).json({ status: "ok", completed: true, completedAt });
  });

  router.get("/api/dashboard", studentOnly, (req, res) => {
    const user = currentUser(req);
    const path = getCareerPath(db);
    const snapshot = path ? getSnapshot(db, user.id, path.id) : null;
    const simulations = listSimulations(db).map((sim) => {
      const attempts = listAttempts(db, user.id, sim.id);
      const latest = attempts.at(-1);
      return {
        id: sim.id,
        code: sim.code,
        title: sim.title,
        available: sim.available,
        ...attemptCounts(attempts.length),
        latestSubmission: latest
          ? {
              id: latest.submissionId,
              attemptNumber: latest.attemptNumber,
              status: runner.statusOf({ id: latest.submissionId, evaluatedAt: latest.evaluatedAt }),
            }
          : null,
      };
    });
    // Progress only: no totals, scores or readiness verdicts (BR-4).
    res.json({
      status: "ok",
      careerPath: path ? { id: path.id, name: path.name } : null,
      snapshotCompleted: snapshot !== null,
      simulations,
    });
  });

  return router;
}
