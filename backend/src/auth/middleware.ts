import { fromNodeHeaders } from "better-auth/node";
import { eq } from "drizzle-orm";
import type { Request, RequestHandler } from "express";
import { users } from "../db/schema";
import type { Db } from "../db/types";
import { forbidden, unauthorized } from "../http/errors";
import type { UserRole } from "../models";
import { toUserId } from "./userId";

// Who is signed in. The session comes from Better Auth; the role and the deletion
// flag are always read fresh from our own users table, so a role change or a
// deletion request takes effect on the very next request.

export type AuthUser = { id: number; email: string; role: UserRole };

declare global {
  namespace Express {
    interface Request {
      /** Set by requireAuth. Database code must use only this numeric id. */
      user?: AuthUser;
    }
  }
}

/** Resolves the session for a request's headers (auth.api.getSession in production). */
export type SessionLookup = (headers: Headers) => Promise<{ user: { id: unknown } } | null>;

type Log = (message: string) => void;

export function requireAuth(db: Db, getSession: SessionLookup, log: Log = (m) => console.warn(m)): RequestHandler {
  return async (req, _res, next) => {
    const session = await getSession(fromNodeHeaders(req.headers));
    if (!session) return next(unauthorized());

    const id = toUserId(session.user.id);
    if (id === null) {
      // Should never happen; never let a malformed id reach a query.
      log("[SkillMirror auth] session with a malformed user id was refused");
      return next(unauthorized());
    }

    const user = db
      .select({ id: users.id, email: users.email, role: users.role, deletionRequestedAt: users.deletionRequestedAt })
      .from(users)
      .where(eq(users.id, id))
      .get();
    // BR-12: after a deletion request the account's sessions no longer work.
    if (!user || user.deletionRequestedAt) return next(unauthorized());

    req.user = { id: user.id, email: user.email, role: user.role };
    next();
  };
}

/** Allows only the given roles. Must run after requireAuth. */
export function requireRole(roles: readonly UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };
}

/** The signed-in user inside a handler behind requireAuth. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
