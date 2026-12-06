import type { UserRole } from "../models";

// Which roles may use which group of endpoints (rules-and-flows §2, docs/flow-1.md §4).
// Routes refer to these groups, so the mapping can be checked against the permission
// matrix in one place. Visitors (no session) are refused before any group applies.

export const roleGroups = {
  /** Real student journeys: own dashboard, submissions, feedback. */
  student: ["student"],
  /** Internal team: simulation test mode, review tools. */
  staff: ["content_author", "administrator"],
  /** Reading simulation content: students, and staff in test mode. */
  studentOrStaff: ["student", "content_author", "administrator"],
  /** Any signed-in account (e.g. /api/auth/me, sign-out). */
  anySignedIn: ["student", "content_author", "administrator"],
} as const satisfies Record<string, readonly UserRole[]>;
