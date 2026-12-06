import { isAPIError } from "better-auth/api";
import { fromNodeHeaders } from "better-auth/node";
import { eq } from "drizzle-orm";
import { type Response, Router } from "express";
import { z } from "zod";
import { type Auth, DELETION_REQUESTED } from "../auth/auth";
import { currentUser } from "../auth/middleware";
import { clientIp, defaultRateLimits, rateLimit, type RateLimits } from "../auth/rateLimit";
import { toUserId } from "../auth/userId";
import { users } from "../db/schema";
import type { Db } from "../db/types";
import { ApiError, type FieldError } from "../http/errors";

// The four authentication endpoints (docs/flow-1.md step 1, plan Part A).
// Sign-up and sign-in are public; sign-out and /me are mounted behind requireAuth.
// Better Auth does the password hashing, verification and session handling.

const INVALID_CREDENTIALS = new ApiError(401, "invalid_credentials", "Email or password is incorrect.");

const email = z
  .string({ error: "Enter your email address." })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "Enter a valid email address." }).max(254, { error: "Enter a valid email address." }));

// Strict: any field not listed here (for example `role` or `name`) is rejected.
const signUpBody = z.strictObject(
  {
    email,
    password: z
      .string({ error: "Enter a password." })
      .min(10, { error: "Use at least 10 characters." })
      .max(128, { error: "Use at most 128 characters." }),
    ageConfirmed: z.literal(true, { error: "Confirm that you are 18 or older." }),
    termsAccepted: z.literal(true, { error: "Accept the terms and privacy notice to continue." }),
  },
  { error: (issue) => (issue.code === "unrecognized_keys" ? "This field is not allowed." : "Send the sign-up form as JSON.") },
);

const signInBody = z.strictObject(
  {
    email,
    password: z.string({ error: "Enter your password." }).min(1, { error: "Enter your password." }).max(1024),
  },
  { error: (issue) => (issue.code === "unrecognized_keys" ? "This field is not allowed." : "Send the sign-in form as JSON.") },
);

function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body ?? {});
  if (result.success) return result.data;
  const errors: FieldError[] = [];
  for (const issue of result.error.issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) errors.push({ field: key, message: "This field is not allowed." });
    } else {
      errors.push({ field: issue.path.join(".") || "body", message: issue.message });
    }
  }
  throw new ApiError(422, "validation_failed", "Check the highlighted fields.", { fieldErrors: errors });
}

/** Forwards the library's Set-Cookie headers (session cookie set or cleared). */
function forwardCookies(res: Response, headers: Headers) {
  for (const cookie of headers.getSetCookie()) res.append("Set-Cookie", cookie);
}

function errorCode(error: unknown): string | undefined {
  return isAPIError(error) ? (error.body as { code?: string } | undefined)?.code : undefined;
}

function publicUser(db: Db, rawId: unknown) {
  const id = toUserId(rawId);
  if (id === null) throw new Error("Better Auth returned a malformed user id");
  const user = db.select({ id: users.id, email: users.email, role: users.role }).from(users).where(eq(users.id, id)).get();
  if (!user) throw new Error("Signed-in user not found");
  return user;
}

export function createPublicAuthRouter(db: Db, auth: Auth, limits: RateLimits = defaultRateLimits) {
  const router = Router();

  router.post(
    "/api/auth/sign-up",
    rateLimit({ ...limits.signUp, key: (req) => `sign-up:${clientIp(req)}` }),
    async (req, res) => {
      const body = parseBody(signUpBody, req.body);
      try {
        // Only email, password and an empty name reach the library. The role, age and
        // terms timestamps are set on the server by the user.create hook (auth.ts).
        const { headers, response } = await auth.api.signUpEmail({
          body: { email: body.email, password: body.password, name: "" },
          headers: fromNodeHeaders(req.headers),
          returnHeaders: true,
        });
        forwardCookies(res, headers);
        res.status(201).json({ status: "ok", user: publicUser(db, response.user.id) });
      } catch (error) {
        const code = errorCode(error);
        if (code?.startsWith("USER_ALREADY_EXISTS")) {
          // Without email verification this still tells that the email is taken;
          // the rate limit reduces the leak (known gap until email exists).
          throw new ApiError(409, "email_unavailable", "An account with this email can't be created.");
        }
        throw error;
      }
    },
  );

  router.post(
    "/api/auth/sign-in",
    rateLimit({
      ...limits.signIn,
      key: (req) => {
        const raw = (req.body as { email?: unknown } | undefined)?.email;
        const mail = typeof raw === "string" ? raw.trim().toLowerCase().slice(0, 254) : "";
        return `sign-in:${clientIp(req)}:${mail}`;
      },
    }),
    async (req, res) => {
      const body = parseBody(signInBody, req.body);
      try {
        const { headers, response } = await auth.api.signInEmail({
          body: { email: body.email, password: body.password },
          headers: fromNodeHeaders(req.headers),
          returnHeaders: true,
        });
        forwardCookies(res, headers);
        res.status(200).json({ status: "ok", user: publicUser(db, response.user.id) });
      } catch (error) {
        const code = errorCode(error);
        // Reached only with the correct password (BR-12).
        if (code === DELETION_REQUESTED) {
          throw new ApiError(403, "account_deletion_requested", "This account is being deleted and can no longer sign in.");
        }
        // Unknown email, wrong password or any other credential problem: one generic answer.
        if (isAPIError(error) && error.statusCode < 500) throw INVALID_CREDENTIALS;
        throw error;
      }
    },
  );

  return router;
}

/** Mounted behind requireAuth. */
export function createSignedInAuthRouter(auth: Auth) {
  const router = Router();

  router.post("/api/auth/sign-out", async (req, res) => {
    const { headers } = await auth.api.signOut({ headers: fromNodeHeaders(req.headers), returnHeaders: true });
    forwardCookies(res, headers);
    res.status(200).json({ status: "ok" });
  });

  router.get("/api/auth/me", (req, res) => {
    const { id, email: mail, role } = currentUser(req);
    res.status(200).json({ status: "ok", user: { id, email: mail, role } });
  });

  return router;
}
