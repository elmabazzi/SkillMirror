import { type RequestHandler, Router } from "express";
import multer from "multer";
import { currentUser, requireRole } from "../auth/middleware";
import { roleGroups } from "../auth/permissions";
import { rateLimit, type RateLimits } from "../auth/rateLimit";
import type { Db } from "../db/types";
import { ApiError } from "../http/errors";
import { attemptCounts, listAttempts } from "../services/attempts";
import type { EvaluationRunner } from "../services/evaluationRunner";
import { getOverview, getReadableVersion, getRubric, getSimulation, listSimulations, listVersions, notFound, versionDetails } from "../services/simulations";
import { createSubmission, type SubmissionDeps } from "../services/submissions";
import { idParam } from "./params";

// Flow 1 steps 3–6: simulation list and overview, the brief and rubric of a version,
// the student's attempts, and creating a submission. Mounted behind requireAuth.

export function createSimulationsRouter(db: Db, runner: EvaluationRunner, deps: SubmissionDeps, limits: RateLimits) {
  const router = Router();
  const readers = requireRole(roleGroups.studentOrStaff);
  const studentOnly = requireRole(roleGroups.student);
  const staffOnly = requireRole(roleGroups.staff);

  router.get("/api/simulations", readers, (_req, res) => {
    res.json({ status: "ok", simulations: listSimulations(db) });
  });

  router.get("/api/simulations/:simulationId", readers, (req, res) => {
    res.json({ status: "ok", simulation: getOverview(db, idParam(req, "simulationId")) });
  });

  // Test mode: content authors and administrators list every version (drafts included) to
  // preview them with the two endpoints below. Students get 403 (they only see published versions).
  router.get("/api/simulations/:simulationId/versions", staffOnly, (req, res) => {
    res.json({ status: "ok", versions: listVersions(db, idParam(req, "simulationId")) });
  });

  router.get("/api/simulations/:simulationId/versions/:versionId", readers, (req, res) => {
    const version = getReadableVersion(db, currentUser(req), idParam(req, "simulationId"), idParam(req, "versionId"));
    res.json({ status: "ok", version: versionDetails(version) });
  });

  router.get("/api/simulations/:simulationId/versions/:versionId/rubric", readers, (req, res) => {
    const version = getReadableVersion(db, currentUser(req), idParam(req, "simulationId"), idParam(req, "versionId"));
    res.json({ status: "ok", rubric: getRubric(db, version.id) });
  });

  router.get("/api/simulations/:simulationId/attempts", studentOnly, (req, res) => {
    const user = currentUser(req);
    const simulation = getSimulation(db, idParam(req, "simulationId"));
    if (!simulation) throw notFound();
    const attempts = listAttempts(db, user.id, simulation.id);
    res.json({
      status: "ok",
      ...attemptCounts(attempts.length),
      attempts: attempts.map((a) => ({
        submissionId: a.submissionId,
        attemptNumber: a.attemptNumber,
        versionNumber: a.versionNumber,
        submittedAt: a.submittedAt,
        evaluatedAt: a.evaluatedAt,
        status: runner.statusOf({ id: a.submissionId, evaluatedAt: a.evaluatedAt }),
      })),
    });
  });

  router.post(
    "/api/simulations/:simulationId/submissions",
    studentOnly,
    rateLimit({ ...limits.submit, key: (req) => `submit:${currentUser(req).id}` }),
    requireMultipart,
    uploadZip(deps.maxUploadBytes),
    async (req, res) => {
      const user = currentUser(req);
      const file = (req as { file?: Express.Multer.File }).file;
      const created = await createSubmission(deps, user.id, idParam(req, "simulationId"), {
        fields: { ...(req.body as Record<string, unknown> | undefined) },
        zip: file ? new Uint8Array(file.buffer) : undefined,
      });
      runner.start(created.submissionId); // background; the page polls GET /api/submissions/:id
      res.status(202).json({ status: "ok", submissionId: created.submissionId, attemptNumber: created.attemptNumber, submissionStatus: "evaluating" });
    },
  );

  return router;
}

const requireMultipart: RequestHandler = (req, _res, next) => {
  if (req.is("multipart/form-data")) return next();
  next(new ApiError(415, "unsupported_media_type", "Send the submission as a form (multipart/form-data)."));
};

/** One optional file field, "zip", kept in memory (never written as uploaded). */
function uploadZip(maxBytes: number): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 10, fieldSize: 100_000, parts: 11 },
  }).single("zip");
  return (req, res, next) => {
    upload(req, res, (error: unknown) => {
      if (!error) return next();
      if (error instanceof multer.MulterError) {
        const message =
          error.code === "LIMIT_FILE_SIZE"
            ? `The ZIP file is larger than ${Math.round(maxBytes / (1024 * 1024))} MB.`
            : error.code === "LIMIT_UNEXPECTED_FILE"
              ? "Only one ZIP file, in the field \"zip\", can be uploaded."
              : "The form could not be read. Check the fields and try again.";
        return next(
          new ApiError(422, "validation_failed", "Your submission wasn't sent. Fix the highlighted items and try again. No attempt was used.", {
            fieldErrors: [{ field: error.code === "LIMIT_FILE_SIZE" ? "zip" : (error.field ?? "form"), message }],
          }),
        );
      }
      next(error);
    });
  };
}
