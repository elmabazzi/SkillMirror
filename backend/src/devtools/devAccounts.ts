import { and, eq } from "drizzle-orm";
import type { Auth } from "../auth/auth";
import { accounts, sessions, users } from "../db/schema";
import type { Db } from "../db/types";
import type { UserRole } from "../models";
import { assertNotProduction, DevToolError } from "./devData";

// DEVELOPMENT ONLY: one local account per role, created by `npm run db:seed-dev`.
// Never imported by the application.
//
// - Emails and roles are constants here: never taken from arguments or the environment.
// - Existing accounts are never promoted or edited. The only change ever made to an
//   existing account is the opt-in password reset, and only when it still has its
//   expected role and no deletion request.
// - Passwords are hashed with Better Auth's own function, once PER ACCOUNT (each gets
//   its own salt). Hashing and verifying are async, and better-sqlite3 transactions are
//   synchronous, so: step 1 reads, verifies and hashes outside any transaction; step 2
//   writes in one synchronous transaction that re-checks the state before each write
//   (the same pattern as services/submissions.ts).
// - The password and the hashes are never logged or returned.

export const DEV_ACCOUNTS = [
  { email: "student@skillmirror.test", role: "student" },
  { email: "author@skillmirror.test", role: "content_author" },
  { email: "admin@skillmirror.test", role: "administrator" },
] as const satisfies readonly { email: string; role: UserRole }[];

/** Same limits as createAuth (minPasswordLength / maxPasswordLength). */
export const DEV_PASSWORD_MIN = 10;
export const DEV_PASSWORD_MAX = 128;

const CREDENTIAL = "credential";

export type PasswordFunctions = {
  hash: (password: string) => Promise<string>;
  verify: (input: { hash: string; password: string }) => Promise<boolean>;
};

export type DevAccountOutcome =
  | "created"
  | "unchanged"
  | "password_reset"
  | "wrong_role"
  | "deletion_requested"
  | "password_differs"
  | "no_password"
  | "changed_meanwhile";

export type DevAccountResult = {
  email: string;
  role: UserRole;
  outcome: DevAccountOutcome;
  /** The account's actual role, for wrong_role. */
  actualRole?: UserRole;
};

type Expected = (typeof DEV_ACCOUNTS)[number];

/** What step 1 decided for one account, with the state it saw (for the re-checks in step 2). */
export type PlannedAction =
  | { kind: "report"; account: Expected; outcome: DevAccountOutcome; actualRole?: UserRole }
  | { kind: "create"; account: Expected; hash: string }
  | { kind: "reset"; account: Expected; userId: number; credentialId: number; seenHash: string; hash: string }
  | { kind: "add_credential"; account: Expected; userId: number; hash: string };

export type DevAccountPlan = { actions: PlannedAction[] };

export type DevAccountOptions = {
  password: string | undefined;
  resetPasswords?: boolean;
  env?: NodeJS.ProcessEnv;
};

/** The password must be set and fit Better Auth's length limits. */
export function validateDevPassword(password: string | undefined): string {
  if (password === undefined || password.trim() === "") {
    throw new DevToolError(
      "DEV_ACCOUNT_PASSWORD is not set, so the development accounts were not created.\n" +
        `Add a line DEV_ACCOUNT_PASSWORD=<${DEV_PASSWORD_MIN}–${DEV_PASSWORD_MAX} characters> to backend/.env ` +
        "(local development only; never reuse a real password), then run `npm run db:seed-dev --prefix backend` again.",
    );
  }
  if (password.length < DEV_PASSWORD_MIN || password.length > DEV_PASSWORD_MAX) {
    throw new DevToolError(
      `DEV_ACCOUNT_PASSWORD must be ${DEV_PASSWORD_MIN}–${DEV_PASSWORD_MAX} characters long (the sign-in limits). ` +
        "Change it in backend/.env and run the seed again.",
    );
  }
  return password;
}

function findUser(db: Db, email: string) {
  return db
    .select({ id: users.id, role: users.role, deletionRequestedAt: users.deletionRequestedAt })
    .from(users)
    .where(eq(users.email, email))
    .get();
}

function findCredential(db: Db, userId: number) {
  return db
    .select({ id: accounts.id, password: accounts.password })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, CREDENTIAL)))
    .get();
}

/**
 * Step 1 (async, read-only): decides what to do for each dev account. Verifies existing
 * passwords and hashes the password separately for every account that needs a hash.
 */
export async function planDevAccounts(db: Db, passwords: PasswordFunctions, options: DevAccountOptions): Promise<DevAccountPlan> {
  assertNotProduction(options.env ?? process.env);
  const password = validateDevPassword(options.password);
  const reset = options.resetPasswords === true;

  const actions: PlannedAction[] = [];
  for (const account of DEV_ACCOUNTS) {
    const user = findUser(db, account.email);
    if (!user) {
      actions.push({ kind: "create", account, hash: await passwords.hash(password) });
      continue;
    }
    if (user.role !== account.role) {
      actions.push({ kind: "report", account, outcome: "wrong_role", actualRole: user.role });
      continue;
    }
    if (user.deletionRequestedAt) {
      actions.push({ kind: "report", account, outcome: "deletion_requested" });
      continue;
    }
    const credential = findCredential(db, user.id);
    if (!credential?.password) {
      if (!reset) actions.push({ kind: "report", account, outcome: "no_password" });
      else if (!credential) actions.push({ kind: "add_credential", account, userId: user.id, hash: await passwords.hash(password) });
      else actions.push({ kind: "reset", account, userId: user.id, credentialId: credential.id, seenHash: "", hash: await passwords.hash(password) });
      continue;
    }
    const matches = await passwords.verify({ hash: credential.password, password }).catch(() => false);
    if (matches) actions.push({ kind: "report", account, outcome: "unchanged" });
    else if (!reset) actions.push({ kind: "report", account, outcome: "password_differs" });
    else {
      actions.push({
        kind: "reset",
        account,
        userId: user.id,
        credentialId: credential.id,
        seenHash: credential.password,
        hash: await passwords.hash(password),
      });
    }
  }
  return { actions };
}

/**
 * Step 2 (synchronous, one transaction): applies the plan. Before each write the state
 * seen in step 1 is checked again; if anything changed, that account is left alone and
 * reported as changed_meanwhile. A failing write rolls back everything.
 */
export function applyDevAccountPlan(db: Db, plan: DevAccountPlan): DevAccountResult[] {
  return db.transaction((tx) => {
    const t = tx as unknown as Db;
    const results: DevAccountResult[] = [];
    for (const action of plan.actions) {
      const { email, role } = action.account;
      const result = (outcome: DevAccountOutcome, actualRole?: UserRole) =>
        results.push({ email, role, outcome, ...(actualRole ? { actualRole } : {}) });

      if (action.kind === "report") {
        result(action.outcome, action.actualRole);
        continue;
      }

      if (action.kind === "create") {
        if (findUser(t, email)) {
          result("changed_meanwhile");
          continue;
        }
        const now = new Date();
        const user = tx
          .insert(users)
          .values({ email, role, ageConfirmedAt: now, termsAcceptedAt: now, name: "", image: null, emailVerified: false })
          .returning({ id: users.id })
          .get();
        tx.insert(accounts).values({ userId: user.id, accountId: String(user.id), providerId: CREDENTIAL, password: action.hash }).run();
        result("created");
        continue;
      }

      // reset / add_credential: the same user, still the expected role, no deletion request.
      const user = findUser(t, email);
      if (!user || user.id !== action.userId || user.role !== role || user.deletionRequestedAt) {
        result("changed_meanwhile");
        continue;
      }
      const credential = findCredential(t, user.id);
      if (action.kind === "reset") {
        if (!credential || credential.id !== action.credentialId || (credential.password ?? "") !== action.seenHash) {
          result("changed_meanwhile");
          continue;
        }
        tx.update(accounts).set({ password: action.hash, updatedAt: new Date() }).where(eq(accounts.id, credential.id)).run();
      } else {
        if (credential) {
          result("changed_meanwhile");
          continue;
        }
        tx.insert(accounts).values({ userId: user.id, accountId: String(user.id), providerId: CREDENTIAL, password: action.hash }).run();
      }
      // A new password ends the account's existing sessions, in the same transaction.
      tx.delete(sessions).where(eq(sessions.userId, user.id)).run();
      result("password_reset");
    }
    return results;
  });
}

/** Steps 1 and 2 with Better Auth's own password functions. */
export async function seedDevAccounts(db: Db, auth: Auth, options: DevAccountOptions): Promise<DevAccountResult[]> {
  assertNotProduction(options.env ?? process.env);
  const ctx = await auth.$context;
  const plan = await planDevAccounts(db, ctx.password, options);
  return applyDevAccountPlan(db, plan);
}
