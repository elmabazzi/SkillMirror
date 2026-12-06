import { Router } from "express";
import { currentUser, requireRole } from "../auth/middleware";
import { roleGroups } from "../auth/permissions";
import type { Db } from "../db/types";
import { attemptCounts, listAttempts } from "../services/attempts";
import type { EvaluationRunner } from "../services/evaluationRunner";
import { getCareerPath, getSnapshot, listSimulations } from "../services/simulations";

// Flow 1 step 2: the student's dashboard and snapshot status. Students only; mounted behind requireAuth.

export function createStudentRouter(db: Db, runner: EvaluationRunner) {
  const router = Router();
  const studentOnly = requireRole(roleGroups.student);

  router.get("/api/snapshots/status", studentOnly, (req, res) => {
    const user = currentUser(req);
    const path = getCareerPath(db);
    const snapshot = path ? getSnapshot(db, user.id, path.id) : null;
    res.json({ status: "ok", completed: snapshot !== null, completedAt: snapshot?.completedAt ?? null });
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
