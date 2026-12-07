import type { UserRole } from "../api/auth";

/**
 * Where each role goes after signing in or up. Students go to their dashboard (which
 * sends them to the career snapshot first, BR-1); staff go to simulation test mode.
 */
const homePaths: Record<UserRole, string> = {
  student: "/dashboard",
  content_author: "/test-mode",
  administrator: "/test-mode",
};

export function homePathFor(role: UserRole): string {
  return homePaths[role];
}

/**
 * The `next` query parameter, if it is safe to follow: a path on this site only.
 * Anything else is ignored, so a crafted link can't send someone to another website
 * after they sign in: other origins, protocol-relative "//host", backslashes and
 * control characters (browsers drop tabs and newlines, turning "/\t/host" into "//host"),
 * and the sign-in and sign-up pages themselves.
 */
export function safeNextPath(raw: string | null): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return null;
  for (const char of raw) {
    const code = char.charCodeAt(0);
    if (char === "\\" || code < 0x20 || code === 0x7f) return null;
  }
  if (/^\/sign-(in|up)(?:[/?#]|$)/.test(raw)) return null;
  return raw;
}
