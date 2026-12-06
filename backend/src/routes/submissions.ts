import { Router } from "express";
import { currentUser, requireRole } from "../auth/middleware";
import { roleGroups } from "../auth/permissions";
import { rateLimit, type RateLimits } from "../auth/rateLimit";
import type { Db } from "../db/types";
import { ApiError } from "../http/errors";
import { reportFeedbackItem } from "../services/evaluation";
import type { EvaluationRunner } from "../services/evaluationRunner";
import { assertOwnFeedbackItem, getFeedback, getOwnSubmission, submissionDetails } from "../services/submissions";
import { idParam } from "./params";

// Flow 1 steps 7–9: the student's own submission, its evaluation, feedback and reports.
// Students only, and only their own records: everything is looked up by
// (id, signed-in user id), and another student's record answers 404.

export function createSubmissionsRouter(db: Db, runner: EvaluationRunner, limits: RateLimits) {
  const router = Router();
  const studentOnly = requireRole(roleGroups.student);

  router.get("/api/submissions/:submissionId", studentOnly, (req, res) => {
    res.json({ status: "ok", submission: submissionDetails(db, runner, currentUser(req).id, idParam(req, "submissionId")) });
  });

  // Not in docs/flow-1.md: needed so a failed evaluation can be retried without a new attempt.
  router.post(
    "/api/submissions/:submissionId/evaluate",
    studentOnly,
    rateLimit({ ...limits.evaluate, key: (req) => `evaluate:${currentUser(req).id}` }),
    (req, res) => {
      const { submission } = getOwnSubmission(db, currentUser(req).id, idParam(req, "submissionId"));
      if (submission.evaluatedAt) throw new ApiError(409, "already_evaluated", "This submission already has feedback.");
      if (!runner.start(submission.id)) throw new ApiError(409, "evaluation_running", "This submission is already being evaluated.");
      res.status(202).json({ status: "ok", submissionStatus: "evaluating" });
    },
  );

  router.get("/api/submissions/:submissionId/feedback", studentOnly, (req, res) => {
    res.json({ status: "ok", feedback: getFeedback(db, currentUser(req).id, idParam(req, "submissionId")) });
  });

  router.post(
    "/api/feedback/:feedbackItemId/report",
    studentOnly,
    rateLimit({ ...limits.report, key: (req) => `report:${currentUser(req).id}` }),
    (req, res) => {
      const feedbackItemId = idParam(req, "feedbackItemId");
      assertOwnFeedbackItem(db, currentUser(req).id, feedbackItemId);
      const { reviewId, alreadyReported } = reportFeedbackItem(db, feedbackItemId);
      res.status(alreadyReported ? 200 : 201).json({ status: "ok", reviewId, alreadyReported });
    },
  );

  return router;
}
