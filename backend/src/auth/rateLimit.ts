import type { Request, RequestHandler } from "express";
import { ApiError } from "../http/errors";

// A small fixed-window rate limiter kept in memory (one server process in v1).
// Better Auth's own limiter only covers its HTTP handler, which SkillMirror does not
// mount, so every sensitive route uses this instead. Every attempt counts, successful
// or not. Keys are kept only in memory and only until their window ends.

export type RateLimit = { max: number; windowMs: number };

export type RateLimitOptions = RateLimit & {
  /** Builds the bucket key, e.g. from the IP address and email. */
  key: (req: Request) => string;
  /** Injectable clock for tests. */
  now?: () => number;
};

export function rateLimit({ max, windowMs, key, now = Date.now }: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  let nextSweep = now() + windowMs;

  return (req, _res, next) => {
    const time = now();
    // Forget finished windows now and then, so the map cannot grow without limit.
    if (time >= nextSweep) {
      for (const [k, bucket] of buckets) if (bucket.resetAt <= time) buckets.delete(k);
      nextSweep = time + windowMs;
    }

    const k = key(req);
    let bucket = buckets.get(k);
    if (!bucket || bucket.resetAt <= time) {
      bucket = { count: 0, resetAt: time + windowMs };
      buckets.set(k, bucket);
    }
    bucket.count += 1;
    if (bucket.count <= max) return next();

    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - time) / 1000));
    next(
      new ApiError(429, "rate_limited", "Too many attempts. Please wait a few minutes and try again.", {
        headers: { "Retry-After": String(retryAfterSeconds) },
      }),
    );
  };
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** Limits per route group. Sign-in and sign-up per IP (+ email); the rest per signed-in user. */
export const defaultRateLimits = {
  signIn: { max: 10, windowMs: 15 * MINUTE },
  signUp: { max: 5, windowMs: HOUR },
  // AI calls cost money: submissions and evaluation retries are limited per student.
  submit: { max: 10, windowMs: HOUR },
  evaluate: { max: 5, windowMs: HOUR },
  report: { max: 20, windowMs: HOUR },
} satisfies Record<string, RateLimit>;

export type RateLimits = typeof defaultRateLimits;

/** The client's address as Express sees it (no proxy is trusted in v1). */
export const clientIp = (req: Request) => req.ip ?? req.socket.remoteAddress ?? "unknown";
