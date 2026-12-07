// S2 "Fix It in Production" content versions (BR-13). Content: src/content/s2FixItInProduction.ts.
//
//   npm run content:s2 --prefix backend -- status
//   npm run content:s2 --prefix backend -- draft                       (creates the next version as a draft)
//   npm run content:s2 --prefix backend -- publish --approver <email>  (an administrator approves the latest draft)
//
// Publishing retires the previously published version in the same transaction. Existing
// submissions keep the version they used; new submissions must use the new version.

import { parseArgs } from "node:util";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const usage = "Usage: content:s2 -- status | draft | publish --approver <administrator email>";
let command: string;
let approver: string | undefined;
try {
  const { values, positionals } = parseArgs({ options: { approver: { type: "string" } }, allowPositionals: true, strict: true });
  command = positionals[0] ?? "";
  approver = values.approver?.trim().toLowerCase();
  if (positionals.length !== 1 || !["status", "draft", "publish"].includes(command)) fail(usage);
  if (command === "publish" && !approver) fail(`publish needs --approver <administrator email>.\n${usage}`);
} catch (error) {
  fail(`${(error as Error).message}\n${usage}`);
}

const { config } = await import("../src/config");
const { db, sqlite } = await import("../src/db/client");
const { eq, asc } = await import("drizzle-orm");
const { simulations, simulationVersions, users } = await import("../src/db/schema");
const { createDraftVersion, latestDraft, publishVersion, ContentVersionError } = await import("../src/services/contentVersions");
const { S2_CODE, s2Content } = await import("../src/content/s2FixItInProduction");

try {
  console.log(`Database: ${config.databasePath}`);
  if (command === "status") {
    const rows = db
      .select({ number: simulationVersions.versionNumber, status: simulationVersions.status, starterUrl: simulationVersions.starterUrl, brief: simulationVersions.brief })
      .from(simulationVersions)
      .innerJoin(simulations, eq(simulationVersions.simulationId, simulations.id))
      .where(eq(simulations.code, S2_CODE))
      .orderBy(asc(simulationVersions.versionNumber))
      .all();
    if (rows.length === 0) console.log("S2 has no versions yet.");
    for (const r of rows) {
      const kind = r.brief.startsWith("PLACEHOLDER") ? "placeholder content" : r.brief === s2Content.brief ? "current content file" : "other content";
      console.log(`  S2 version ${r.number}: ${r.status} (${kind}, starter ${r.starterUrl})`);
    }
  } else if (command === "draft") {
    const result = createDraftVersion(db, S2_CODE, s2Content);
    const messages = {
      created: `Created S2 version ${result.versionNumber} as a draft. An administrator publishes it with:\n  npm run content:s2 --prefix backend -- publish --approver <administrator email>`,
      draft_updated: `Updated the unpublished draft S2 version ${result.versionNumber} with the current content. It is still a draft.`,
      draft_exists: `S2 version ${result.versionNumber} is already a draft with this content. Nothing was changed.`,
      already_published: `S2 version ${result.versionNumber} is already published with this content. Nothing was changed.`,
    };
    console.log(messages[result.outcome]);
  } else {
    const draft = latestDraft(db, S2_CODE);
    if (!draft) fail("S2 has no draft version. Create one first: npm run content:s2 --prefix backend -- draft");
    const admin = db.select().from(users).where(eq(users.email, approver!)).get();
    if (!admin) fail(`No account for ${approver}.`);
    const result = publishVersion(db, draft.id, admin.id);
    console.log(
      `Published S2 version ${result.versionNumber}, approved by ${approver}.` +
        (result.retiredVersionId ? " The previously published version is now retired." : ""),
    );
  }
} catch (error) {
  console.error(error instanceof ContentVersionError ? error.message : error);
  process.exitCode = 1;
} finally {
  sqlite.close();
}
