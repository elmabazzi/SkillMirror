import { Router } from "express";
import type { Auth } from "../auth/auth";
import { requireAuth } from "../auth/middleware";
import { originCheck } from "../auth/originCheck";
import { defaultRateLimits, type RateLimits } from "../auth/rateLimit";
import type { Db } from "../db/types";
import { notFoundHandler } from "../http/errors";
import { createPublicAuthRouter, createSignedInAuthRouter } from "./auth";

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
  rateLimits?: RateLimits;
};

export function createApiRouter({ db, auth, allowedOrigins, rateLimits = defaultRateLimits }: ApiOptions) {
  const api = Router();

  api.use("/api", originCheck(allowedOrigins));
  api.use(createPublicAuthRouter(db, auth, rateLimits));

  api.use(
    "/api",
    requireAuth(db, (headers) => auth.api.getSession({ headers })),
  );
  api.use(createSignedInAuthRouter(auth));

  api.use("/api", notFoundHandler);
  return api;
}
