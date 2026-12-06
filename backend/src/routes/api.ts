import { Router } from "express";
import type { Auth } from "../auth/auth";
import { requireAuth } from "../auth/middleware";
import { originCheck } from "../auth/originCheck";
import { defaultRateLimits, type RateLimits } from "../auth/rateLimit";
import type { Db } from "../db/types";
import { notFoundHandler } from "../http/errors";
import type { EvaluationRunner } from "../services/evaluationRunner";
import type { SubmissionDeps } from "../services/submissions";
import { createPublicAuthRouter, createSignedInAuthRouter } from "./auth";
import { createSimulationsRouter } from "./simulations";
import { createStudentRouter } from "./student";
import { createSubmissionsRouter } from "./submissions";

// Everything under /api. Closed by default:
//   1. our Origin check on every state-changing request (also sign-up and sign-in)
//   2. the only public routes: sign-up and sign-in
//   3. requireAuth for everything after that point — a new router added below is
//      protected automatically, and an unknown /api path answers 401 without a session
//   4. role checks per route (auth/permissions.ts); other students' records answer 404

export type ApiOptions = {
  db: Db;
  auth: Auth;
  allowedOrigins: readonly string[];
  runner: EvaluationRunner;
  submissionDeps: SubmissionDeps;
  rateLimits?: RateLimits;
};

export function createApiRouter({ db, auth, allowedOrigins, runner, submissionDeps, rateLimits = defaultRateLimits }: ApiOptions) {
  const api = Router();

  api.use("/api", originCheck(allowedOrigins));
  api.use(createPublicAuthRouter(db, auth, rateLimits));

  api.use(
    "/api",
    requireAuth(db, (headers) => auth.api.getSession({ headers })),
  );
  api.use(createSignedInAuthRouter(auth));
  api.use(createStudentRouter(db, runner));
  api.use(createSimulationsRouter(db, runner, submissionDeps, rateLimits));
  api.use(createSubmissionsRouter(db, runner, rateLimits));

  api.use("/api", notFoundHandler);
  return api;
}
