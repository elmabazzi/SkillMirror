import { and, asc, desc, eq, inArray } from "drizzle-orm";
import {
  type LevelDescriptors,
  rubricCriteria,
  simulations,
  simulationVersionCriteria,
  simulationVersions,
  submissions,
  users,
} from "../db/schema";
import type { Db } from "../db/types";
import { getCareerPath } from "./simulations";

// Simulation versioning (BR-13, rules-and-flows §2 "Publish a simulation version"):
// - published versions are never edited; a change is a NEW version, created as a draft
// - an administrator approves (publishes) a draft; publishing retires the previous
//   published version in the same transaction (data-model §4)
// - a new version keeps the simulation's rubric criteria (BR-3: only its level
//   descriptors are new), so feedback stays comparable across versions
// Used by `npm run content:s2` (scripts/s2-content.ts) and, in development only, by the seed.

export class ContentVersionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContentVersionError";
  }
}

export type VersionContent = {
  summary: string;
  brief: string;
  starterUrl: string;
  requiredDeliverables: string[];
  /** Level descriptors keyed by criterion code (e.g. "F-1"). */
  levelDescriptors: Record<string, LevelDescriptors>;
};

function findSimulation(db: Db, simulationCode: string) {
  const path = getCareerPath(db);
  const simulation = path
    ? db
        .select()
        .from(simulations)
        .where(and(eq(simulations.careerPathId, path.id), eq(simulations.code, simulationCode)))
        .get()
    : undefined;
  if (!simulation) throw new ContentVersionError(`Simulation ${simulationCode} does not exist. Create the career path and simulations first.`);
  return simulation;
}

/** Codes of a version's rubric, in code order. */
function rubricCodes(db: Db, versionId: number): string[] {
  return db
    .select({ code: rubricCriteria.code })
    .from(simulationVersionCriteria)
    .innerJoin(rubricCriteria, eq(simulationVersionCriteria.criterionId, rubricCriteria.id))
    .where(eq(simulationVersionCriteria.simulationVersionId, versionId))
    .orderBy(asc(rubricCriteria.code))
    .all()
    .map((r) => r.code);
}

function sameContent(version: typeof simulationVersions.$inferSelect, content: VersionContent): boolean {
  return (
    version.summary === content.summary &&
    version.brief === content.brief &&
    version.starterUrl === content.starterUrl &&
    JSON.stringify(version.requiredDeliverables) === JSON.stringify(content.requiredDeliverables)
  );
}

function checkContent(content: VersionContent): void {
  const problems: string[] = [];
  if (!content.summary.trim()) problems.push("the summary is empty");
  if (!content.brief.trim()) problems.push("the brief is empty");
  // The website serves starters itself (frontend/public/starters/): a local ZIP path only.
  if (!/^\/starters\/[a-z0-9][a-z0-9-]*\.zip$/.test(content.starterUrl)) problems.push("the starter URL must be a local ZIP such as /starters/<name>.zip");
  if (content.requiredDeliverables.length === 0 || content.requiredDeliverables.some((d) => !/^[a-z][a-z0-9_]*$/.test(d))) {
    problems.push("required deliverables must be non-empty snake_case names");
  }
  for (const [code, levels] of Object.entries(content.levelDescriptors)) {
    if (Object.values(levels).some((text) => !text.trim())) problems.push(`a level descriptor of ${code} is empty`);
  }
  if (problems.length) throw new ContentVersionError(`The content is not complete: ${problems.join("; ")}.`);
}

export type DraftResult = {
  outcome: "created" | "draft_updated" | "draft_exists" | "already_published";
  versionId: number;
  versionNumber: number;
};

/**
 * Creates the next version of a simulation as a DRAFT, with its rubric, in one transaction.
 * The rubric must use exactly the criteria of the currently published version (BR-3).
 * Idempotent: if a draft or the published version already has this content, nothing is created.
 * If the latest version is an unpublished draft with other content, that draft is UPDATED in
 * place: students never saw it and nothing can refer to it (checked), so BR-13 (published
 * versions are never edited) is kept.
 */
export function createDraftVersion(db: Db, simulationCode: string, content: VersionContent): DraftResult {
  checkContent(content);
  const simulation = findSimulation(db, simulationCode);

  return db.transaction((tx) => {
    const versions = tx
      .select()
      .from(simulationVersions)
      .where(eq(simulationVersions.simulationId, simulation.id))
      .orderBy(desc(simulationVersions.versionNumber))
      .all();

    const published = versions.find((v) => v.status === "published");
    if (published && sameContent(published, content)) {
      return { outcome: "already_published", versionId: published.id, versionNumber: published.versionNumber };
    }
    const draft = versions.find((v) => v.status === "draft" && sameContent(v, content));
    if (draft) return { outcome: "draft_exists", versionId: draft.id, versionNumber: draft.versionNumber };

    const codes = Object.keys(content.levelDescriptors).sort();
    const latest = versions[0];
    const updateDraft = latest?.status === "draft" ? latest : undefined;
    if (updateDraft) {
      const used = tx.select({ id: submissions.id }).from(submissions).where(eq(submissions.simulationVersionId, updateDraft.id)).get();
      if (used) throw new ContentVersionError(`Draft version ${updateDraft.versionNumber} has submissions and cannot be changed.`);
    }
    if (published) {
      const current = rubricCodes(tx, published.id);
      if (JSON.stringify(current) !== JSON.stringify(codes)) {
        throw new ContentVersionError(
          `The rubric must keep the published criteria (${current.join(", ")}); the content has ${codes.join(", ")}.`,
        );
      }
    }
    const criteria = tx
      .select({ id: rubricCriteria.id, code: rubricCriteria.code })
      .from(rubricCriteria)
      .where(inArray(rubricCriteria.code, codes))
      .all();
    if (criteria.length !== codes.length) {
      const known = new Set(criteria.map((c) => c.code));
      throw new ContentVersionError(`Unknown rubric criteria: ${codes.filter((c) => !known.has(c)).join(", ")}.`);
    }

    if (updateDraft) {
      tx.update(simulationVersions)
        .set({
          summary: content.summary,
          brief: content.brief,
          starterUrl: content.starterUrl,
          requiredDeliverables: content.requiredDeliverables,
        })
        .where(eq(simulationVersions.id, updateDraft.id))
        .run();
      tx.delete(simulationVersionCriteria).where(eq(simulationVersionCriteria.simulationVersionId, updateDraft.id)).run();
      for (const criterion of criteria) {
        tx.insert(simulationVersionCriteria)
          .values({ simulationVersionId: updateDraft.id, criterionId: criterion.id, levelDescriptors: content.levelDescriptors[criterion.code]! })
          .run();
      }
      return { outcome: "draft_updated", versionId: updateDraft.id, versionNumber: updateDraft.versionNumber };
    }

    const versionNumber = (versions[0]?.versionNumber ?? 0) + 1;
    const version = tx
      .insert(simulationVersions)
      .values({
        simulationId: simulation.id,
        versionNumber,
        status: "draft",
        summary: content.summary,
        brief: content.brief,
        starterUrl: content.starterUrl,
        requiredDeliverables: content.requiredDeliverables,
      })
      .returning()
      .get();
    for (const criterion of criteria) {
      tx.insert(simulationVersionCriteria)
        .values({ simulationVersionId: version.id, criterionId: criterion.id, levelDescriptors: content.levelDescriptors[criterion.code]! })
        .run();
    }
    return { outcome: "created", versionId: version.id, versionNumber };
  });
}

export type PublishResult = { versionId: number; versionNumber: number; retiredVersionId: number | null };

/**
 * An administrator approves a draft: it becomes the published version, and the previous
 * published version is retired, in one transaction. Submissions keep the version they
 * used (BR-13); students can submit only to the new version from now on.
 */
export function publishVersion(db: Db, versionId: number, approverUserId: number): PublishResult {
  return db.transaction((tx) => {
    const approver = tx.select().from(users).where(eq(users.id, approverUserId)).get();
    if (!approver || approver.role !== "administrator" || approver.deletionRequestedAt) {
      throw new ContentVersionError("Only an active administrator can approve and publish a simulation version.");
    }
    const version = tx.select().from(simulationVersions).where(eq(simulationVersions.id, versionId)).get();
    if (!version) throw new ContentVersionError(`Version ${versionId} does not exist.`);
    if (version.status !== "draft") throw new ContentVersionError(`Version ${version.versionNumber} is ${version.status}; only a draft can be published.`);
    if (!version.summary.trim() || !version.brief.trim()) throw new ContentVersionError("A published version needs a summary and a brief.");
    if (rubricCodes(tx, version.id).length === 0) throw new ContentVersionError("A published version needs a rubric.");

    const previous = tx
      .select({ id: simulationVersions.id })
      .from(simulationVersions)
      .where(and(eq(simulationVersions.simulationId, version.simulationId), eq(simulationVersions.status, "published")))
      .get();
    // Retire first: at most one published version per simulation (partial unique index).
    if (previous) tx.update(simulationVersions).set({ status: "retired" }).where(eq(simulationVersions.id, previous.id)).run();
    tx.update(simulationVersions)
      .set({ status: "published", publishedAt: new Date(), approvedBy: approver.id })
      .where(eq(simulationVersions.id, version.id))
      .run();
    return { versionId: version.id, versionNumber: version.versionNumber, retiredVersionId: previous?.id ?? null };
  });
}

/** The latest draft of a simulation, if any. */
export function latestDraft(db: Db, simulationCode: string) {
  const simulation = findSimulation(db, simulationCode);
  return (
    db
      .select()
      .from(simulationVersions)
      .where(and(eq(simulationVersions.simulationId, simulation.id), eq(simulationVersions.status, "draft")))
      .orderBy(desc(simulationVersions.versionNumber))
      .get() ?? null
  );
}
