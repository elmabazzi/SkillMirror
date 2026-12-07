// DEVELOPMENT ONLY. Inserts placeholder Junior Frontend Developer content (career path,
// skill areas, rubric criteria, S1–S3 and one published S2 version) into the local
// database, and one local account per role (student, content author, administrator),
// so the Flow 1 screens can be tried. Safe to run again: existing content and existing
// accounts are not changed. Refuses to run when NODE_ENV=production.
// It also creates the real S2 content as a draft version (never published by the seed).
//
//   npm run db:seed-dev --prefix backend
//   npm run db:seed-dev --prefix backend -- --no-accounts           (content only)
//   npm run db:seed-dev --prefix backend -- --reset-dev-passwords   (after changing DEV_ACCOUNT_PASSWORD)
//
// The accounts' password comes from DEV_ACCOUNT_PASSWORD in backend/.env (git-ignored);
// it is never printed. All placeholder text is labelled "PLACEHOLDER — not real content."
// (src/devtools/placeholderContent.ts).

import { parseArgs } from "node:util";
import { assertNotProduction, DevToolError } from "../src/devtools/devData";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

try {
  // Checked before anything else is loaded.
  assertNotProduction();
} catch (error) {
  fail((error as Error).message);
}

let flags: { noAccounts: boolean; resetPasswords: boolean };
try {
  const { values } = parseArgs({
    options: { "no-accounts": { type: "boolean" }, "reset-dev-passwords": { type: "boolean" } },
    strict: true,
    allowPositionals: false,
  });
  flags = { noAccounts: values["no-accounts"] === true, resetPasswords: values["reset-dev-passwords"] === true };
} catch (error) {
  fail(`${(error as Error).message}\nOptions: --no-accounts, --reset-dev-passwords`);
}
if (flags.noAccounts && flags.resetPasswords) fail("Use either --no-accounts or --reset-dev-passwords, not both.");

// Loading the config reads backend/.env; check again in case NODE_ENV=production is set
// there. Both checks run before the database file is opened.
const { config } = await import("../src/config");
const { createAuth, MIN_SECRET_LENGTH } = await import("../src/auth/auth");
try {
  assertNotProduction();
} catch (error) {
  fail((error as Error).message);
}
if (!flags.noAccounts && (!config.auth.secret || config.auth.secret.length < MIN_SECRET_LENGTH)) {
  fail(
    "BETTER_AUTH_SECRET is not set (at least 32 characters), so the development accounts cannot be created.\n" +
      "Set it in backend/.env (see .env.example), or run with --no-accounts to seed the content only.",
  );
}

const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
const { db, sqlite } = await import("../src/db/client");
const { repairPlaceholderStarterUrl, seedDevContent } = await import("../src/devtools/devData");

const describe = (r: { email: string; role: string; outcome: string; actualRole?: string }) => {
  const who = `${r.email} (${r.role})`;
  switch (r.outcome) {
    case "created":
      return `  created         ${who}`;
    case "unchanged":
      return `  unchanged       ${who}`;
    case "password_reset":
      return `  password reset  ${who} (its sessions were ended)`;
    case "wrong_role":
      return `  ⚠ not changed   ${r.email} exists as ${r.actualRole}, not ${r.role}. The seed never changes roles.`;
    case "deletion_requested":
      return `  ⚠ not changed   ${who} has a deletion request and cannot sign in.`;
    case "password_differs":
      return `  ⚠ not changed   ${who}: its password differs from DEV_ACCOUNT_PASSWORD. Run with --reset-dev-passwords to update it.`;
    case "no_password":
      return `  ⚠ not changed   ${who} has no password. Run with --reset-dev-passwords to set one.`;
    default:
      return `  ⚠ not changed   ${who} changed while the seed was running. Run the seed again.`;
  }
};

try {
  migrate(db, { migrationsFolder: config.migrationsFolder });
  const result = seedDevContent(db);
  const repaired = repairPlaceholderStarterUrl(db);
  console.log(`Database: ${config.databasePath}`);
  if (result.created) {
    console.log("Placeholder content created (PLACEHOLDER — not real content):");
    console.log(`  career path "Junior Frontend Developer", ${result.skillAreas} skill areas, ${result.criteria} rubric criteria`);
    console.log(`  ${result.simulations} simulations; S2 "Fix It in Production" version 1 is published (S1 and S3 are not available yet)`);
  } else {
    console.log('The "Junior Frontend Developer" career path already exists. Nothing was changed.');
  }
  if (repaired > 0) console.log(`Repaired the S2 starter download link (${repaired} version): it now points to the real local starter ZIP.`);

  // The real S2 content (src/content/s2FixItInProduction.ts) as a new DRAFT version.
  // Publishing needs an administrator's approval (BR-13), so the seed never publishes it.
  const { createDraftVersion } = await import("../src/services/contentVersions");
  const { S2_CODE, s2Content } = await import("../src/content/s2FixItInProduction");
  const draft = createDraftVersion(db, S2_CODE, s2Content);
  if (draft.outcome === "already_published") {
    console.log(`S2 version ${draft.versionNumber} (the real "Fix It in Production" content) is published.`);
  } else {
    console.log(
      `S2 version ${draft.versionNumber} (the real "Fix It in Production" content) is a draft. An administrator approves it with:
` +
        "  npm run content:s2 --prefix backend -- publish --approver admin@skillmirror.test",
    );
  }

  if (flags.noAccounts) {
    console.log("Development accounts skipped (--no-accounts).");
  } else {
    const { seedDevAccounts } = await import("../src/devtools/devAccounts");
    const results = await seedDevAccounts(db, createAuth(db), {
      password: process.env.DEV_ACCOUNT_PASSWORD,
      resetPasswords: flags.resetPasswords,
    });
    console.log("Development accounts (password: DEV_ACCOUNT_PASSWORD in backend/.env):");
    for (const r of results) console.log(describe(r));
    console.log("Sign in at http://localhost:5173/sign-in. The student starts without a career snapshot.");
  }
} catch (error) {
  console.error(error instanceof DevToolError ? error.message : error);
  process.exitCode = 1;
} finally {
  sqlite.close();
}
