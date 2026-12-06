import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { config } from "../config";
import * as schema from "../db/schema";
import type { Db } from "../db/types";
import { toUserId } from "./userId";

// The only Better Auth instance factory. Better Auth hashes and verifies passwords,
// creates and validates sessions and signs the session cookie. SkillMirror never
// mounts its catch-all HTTP handler (auth.handler): our own routes in routes/auth.ts
// call auth.api.* directly, so no other library endpoint is reachable.
// Direct auth.api.* calls skip the library's origin check and rate limiter, so our
// own versions (originCheck.ts, rateLimit.ts) protect every route.

export const MIN_SECRET_LENGTH = 32;

/** Error code used when a user with a deletion request tries to sign in (BR-12). */
export const DELETION_REQUESTED = "ACCOUNT_DELETION_REQUESTED";

export type AuthOptions = {
  secret?: string;
  baseURL?: string;
  sessionTtlSeconds?: number;
  secureCookies?: boolean;
  trustedOrigins?: string[];
};

export function createAuth(db: Db, options: AuthOptions = {}) {
  const secret = options.secret ?? config.auth.secret;
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `BETTER_AUTH_SECRET is missing or shorter than ${MIN_SECRET_LENGTH} characters. ` +
        "Set it in backend/.env (see .env.example) and restart the server.",
    );
  }

  return betterAuth({
    secret,
    baseURL: options.baseURL ?? config.auth.baseURL,
    trustedOrigins: options.trustedOrigins ?? config.auth.allowedOrigins,
    telemetry: { enabled: false },
    // Expected failures ("Invalid password", "User not found") are normal; only real errors are logged.
    logger: { level: "error" },
    database: drizzleAdapter(db, { provider: "sqlite", schema }),

    emailAndPassword: {
      enabled: true,
      // Deferred until an email provider exists (no verification, no reset emails).
      requireEmailVerification: false,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      autoSignIn: true,
    },

    user: {
      modelName: "users",
      // input: false — none of these can be set through the library's API input.
      additionalFields: {
        role: { type: "string", input: false, required: false, defaultValue: "student" },
        ageConfirmedAt: { type: "date", input: false, required: false },
        termsAcceptedAt: { type: "date", input: false, required: false },
        deletionRequestedAt: { type: "date", input: false, required: false },
      },
    },
    session: {
      modelName: "sessions",
      // Fixed lifetime: the session ends this long after sign-in, whatever the activity.
      expiresIn: options.sessionTtlSeconds ?? config.auth.sessionTtlSeconds,
      disableSessionRefresh: true,
    },
    account: { modelName: "accounts" },
    verification: { modelName: "verifications" },

    advanced: {
      database: { generateId: "serial" },
      ipAddress: { disableIpTracking: true },
      cookiePrefix: "sm",
      // HttpOnly, SameSite=Lax and Path=/ are the library defaults; Secure in production.
      useSecureCookies: options.secureCookies ?? config.auth.secureCookies,
    },

    databaseHooks: {
      user: {
        create: {
          // Server-controlled values for every account created through the library.
          // The sign-up route has already checked the age and terms confirmations.
          before: async (user) => {
            const now = new Date();
            return {
              data: {
                ...user,
                role: "student",
                name: "",
                image: null,
                emailVerified: false,
                ageConfirmedAt: now,
                termsAcceptedAt: now,
              },
            };
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const userId = toUserId(session.userId);
            if (userId === null) throw new APIError("UNAUTHORIZED", { code: "INVALID_USER_ID" });
            const owner = db
              .select({ deletionRequestedAt: schema.users.deletionRequestedAt })
              .from(schema.users)
              .where(eq(schema.users.id, userId))
              .get();
            if (!owner) throw new APIError("UNAUTHORIZED", { code: "INVALID_USER_ID" });
            // BR-12: an account with a deletion request can no longer sign in.
            if (owner.deletionRequestedAt) {
              throw new APIError("FORBIDDEN", { code: DELETION_REQUESTED, message: "Account deletion requested" });
            }
            // Data minimisation: no IP address or browser details are stored.
            return { data: { ...session, ipAddress: null, userAgent: null } };
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
