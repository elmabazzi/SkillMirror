import express from "express";
import type { Auth } from "./auth/auth";
import type { RateLimits } from "./auth/rateLimit";
import type { Db } from "./db/types";
import { createErrorHandler, notFoundHandler } from "./http/errors";
import { createApiRouter } from "./routes/api";
import { createHealthRouter } from "./routes/health";

// Builds the Express app from its parts, so tests can pass an in-memory database,
// and their own auth instance.
// src/index.ts passes the real ones.
// Public: GET /health, POST /api/auth/sign-up, POST /api/auth/sign-in. Everything
// else under /api requires a session (see routes/api.ts).

export type AppOptions = {
  db: Db;
  auth: Auth;
  allowedOrigins: readonly string[];
  rateLimits?: RateLimits;
};

export function createApp(options: AppOptions) {
  const { db, auth, allowedOrigins, rateLimits } = options;
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  app.use(createHealthRouter(db));
  app.use(createApiRouter({ db, auth, allowedOrigins, rateLimits }));

  app.use(notFoundHandler);
  app.use(createErrorHandler());
  return app;
}
