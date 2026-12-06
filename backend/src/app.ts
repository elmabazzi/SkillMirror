import express from "express";
import type { StructuredModel } from "./ai/model";
import type { Auth } from "./auth/auth";
import type { RateLimits } from "./auth/rateLimit";
import { config } from "./config";
import type { Db } from "./db/types";
import { createErrorHandler, notFoundHandler } from "./http/errors";
import { createApiRouter } from "./routes/api";
import { createHealthRouter } from "./routes/health";
import { EvaluationRunner } from "./services/evaluationRunner";
import type { FetchLike } from "./services/github";
import type { SubmissionDeps } from "./services/submissions";

// Builds the Express app from its parts, so tests can pass an in-memory database,
// their own auth instance, a fake AI model and a fake GitHub download.
// src/index.ts passes the real ones.
// Public: GET /health, POST /api/auth/sign-up, POST /api/auth/sign-in. Everything
// else under /api requires a session (see routes/api.ts).

export type AppOptions = {
  db: Db;
  auth: Auth;
  allowedOrigins: readonly string[];
  /** The AI model; called per evaluation, so a missing key fails that evaluation only. */
  getModel: () => StructuredModel;
  rateLimits?: RateLimits;
  uploadsPath?: string;
  maxUploadBytes?: number;
  fetchImpl?: FetchLike;
  /** Pass one to observe evaluations (tests). */
  runner?: EvaluationRunner;
};

export function createApp(options: AppOptions) {
  const { db, auth, allowedOrigins, getModel, rateLimits } = options;
  const uploadsPath = options.uploadsPath ?? config.submissions.uploadsPath;
  const runner = options.runner ?? new EvaluationRunner({ db, getModel, uploadsPath });
  const submissionDeps: SubmissionDeps = {
    db,
    uploadsPath,
    maxUploadBytes: options.maxUploadBytes ?? config.submissions.maxUploadBytes,
    githubTimeoutMs: config.submissions.githubTimeoutMs,
    fetchImpl: options.fetchImpl ?? ((url, init) => fetch(url, init)),
  };

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  app.use(createHealthRouter(db));
  app.use(createApiRouter({ db, auth, allowedOrigins, runner, submissionDeps, rateLimits }));

  app.use(notFoundHandler);
  app.use(createErrorHandler());
  return app;
}
