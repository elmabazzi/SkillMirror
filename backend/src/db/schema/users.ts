import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Registered accounts. Visitors and summary viewers have no account (rules-and-flows §2).
// Also Better Auth's "user" model (src/auth): passwords live in `accounts`, sessions in `sessions`.
export const userRoles = ["student", "content_author", "administrator"] as const;

export const users = sqliteTable(
  "users",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    email: text("email").notNull().unique(),
    // Never accepted from a client: sign-up always creates a student; staff are created by a CLI script.
    role: text("role", { enum: userRoles }).notNull().default("student"),
    // BR-2: users must confirm they are at least 18.
    ageConfirmedAt: integer("age_confirmed_at", { mode: "timestamp" }).notNull(),
    // Journey 1: terms and privacy notice accepted at sign-up.
    termsAcceptedAt: integer("terms_accepted_at", { mode: "timestamp" }).notNull(),
    // BR-12: deletion completes within 30 days; share links stop working immediately.
    deletionRequestedAt: integer("deletion_requested_at", { mode: "timestamp" }),

    // --- Required by Better Auth's user model --------------------------------------
    // These were added with ALTER TABLE ADD COLUMN (migration 0001), which in SQLite
    // cannot add table CHECKs or expression defaults. Rebuilding `users` instead is
    // unsafe: dropping it inside the migration transaction would cascade-delete every
    // student's data. So the rules below are enforced in code (docs/data-model.md §4).
    //
    // `name` and `image` are never collected (data minimisation): always '' and NULL.
    name: text("name").notNull().default(""),
    image: text("image"),
    // Always false until email verification exists (deferred: no email provider yet).
    emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
    // The SQL default 0 exists only so the column could be added to existing rows;
    // every insert gets the real time (the library sets it; $defaultFn covers our own inserts).
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`0`)
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`0`)
      .$defaultFn(() => new Date()),
  },
  () => [check("users_role_check", sql`role IN ('student', 'content_author', 'administrator')`)],
);
