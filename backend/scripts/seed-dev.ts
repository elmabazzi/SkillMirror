// DEVELOPMENT ONLY. Inserts placeholder Junior Frontend Developer content (career path,
// skill areas, rubric criteria, S1–S3 and one published S2 version) into the local
// database, so the Flow 1 screens can be tried. Safe to run again: if the career path
// already exists, nothing is changed. Refuses to run when NODE_ENV=production.
//
//   npm run db:seed-dev --prefix backend
//
// All placeholder text is labelled "PLACEHOLDER — not real content." (src/devtools/placeholderContent.ts).

import { assertNotProduction, DevToolError } from "../src/devtools/devData";

try {
  // Checked before the database file is opened.
  assertNotProduction();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
const { config } = await import("../src/config");
const { db, sqlite } = await import("../src/db/client");
const { seedDevContent } = await import("../src/devtools/devData");

try {
  migrate(db, { migrationsFolder: config.migrationsFolder });
  const result = seedDevContent(db);
  console.log(`Database: ${config.databasePath}`);
  if (result.created) {
    console.log("Placeholder content created (PLACEHOLDER — not real content):");
    console.log(`  career path "Junior Frontend Developer", ${result.skillAreas} skill areas, ${result.criteria} rubric criteria`);
    console.log(`  ${result.simulations} simulations; S2 "Fix It in Production" version 1 is published (S1 and S3 are not available yet)`);
    console.log("Next: sign up a student (see README, \"Prepare a local database for Flow 1\"), then run");
    console.log("  npm run dev:complete-snapshot --prefix backend -- <your email>");
  } else {
    console.log('The "Junior Frontend Developer" career path already exists. Nothing was changed.');
  }
} catch (error) {
  console.error(error instanceof DevToolError ? error.message : error);
  process.exitCode = 1;
} finally {
  sqlite.close();
}
