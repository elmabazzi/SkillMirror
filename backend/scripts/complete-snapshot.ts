// DEVELOPMENT ONLY. Gives an existing STUDENT account a completed career snapshot,
// with a self-rating for every skill area, so it can start simulations (BR-1).
// The snapshot screens are not built yet; this stands in for them locally.
// Safe to run again: a student who already has a snapshot is left unchanged.
// Refuses to run when NODE_ENV=production.
//
//   npm run dev:complete-snapshot --prefix backend -- student@example.com
//   npm run dev:complete-snapshot --prefix backend -- --email student@example.com

import { parseArgs } from "node:util";
import { assertNotProduction, DevToolError } from "../src/devtools/devData";

try {
  // Checked before the database file is opened.
  assertNotProduction();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const { values, positionals } = parseArgs({ options: { email: { type: "string" } }, allowPositionals: true, strict: false });
const email = (typeof values.email === "string" ? values.email : positionals[0]) ?? "";
if (!email.trim()) {
  console.error("Give the student's email address:");
  console.error("  npm run dev:complete-snapshot --prefix backend -- student@example.com");
  process.exit(1);
}

const { config } = await import("../src/config");
// Loading the config reads backend/.env: check again before the database file is opened.
try {
  assertNotProduction();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
const { db, sqlite } = await import("../src/db/client");
const { completeDevSnapshot } = await import("../src/devtools/devData");

try {
  migrate(db, { migrationsFolder: config.migrationsFolder });
  const result = completeDevSnapshot(db, email);
  if (result.created) {
    console.log(`Completed career snapshot created for ${result.email} (${result.ratings} skill ratings, PLACEHOLDER answers).`);
    console.log("Reload the dashboard: S2 can now be started.");
  } else {
    console.log(`${result.email} already has a completed career snapshot (${result.ratings} skill ratings). Nothing was changed.`);
  }
} catch (error) {
  console.error(error instanceof DevToolError ? error.message : error);
  process.exitCode = 1;
} finally {
  sqlite.close();
}
