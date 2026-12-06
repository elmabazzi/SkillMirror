import type { RequestHandler } from "express";
import { ApiError } from "../http/errors";

// CSRF protection for cookie-based sessions, together with SameSite=Lax cookies.
// Every state-changing request (anything but GET/HEAD/OPTIONS) must come from an
// allowed origin. The Origin header is used; if a browser omits it, the origin of
// the Referer header is used; a request with neither is refused.

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function originOf(value: string | undefined): string | null {
  if (!value || value === "null") return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function originCheck(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins.map((origin) => originOf(origin)).filter((o): o is string => o !== null));
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = originOf(req.get("origin")) ?? originOf(req.get("referer"));
    if (origin && allowed.has(origin)) return next();
    next(new ApiError(403, "origin_not_allowed", "This request was blocked for your security. Reload the page and try again."));
  };
}
