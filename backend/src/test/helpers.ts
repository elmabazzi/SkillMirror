// TEST-ONLY helpers. Everything seeded here is placeholder data for automated tests.
// It is NOT SkillMirror content: the real briefs, level descriptors and starter files
// for S1-S3 are still to be written by content authors (docs/business.md §2.3).

import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { z } from "zod";
import type { StructuredModel, StructuredRequest } from "../ai/model";
import * as schema from "../db/schema";
import type { Db } from "../db/types";

/** A fresh in-memory database with the real migrations applied and foreign keys on. */
export function createTestDb(): Db {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, "../../drizzle") });
  return db;
}

const placeholder = (code: string) => ({
  notYetDemonstrated: `TEST ONLY placeholder descriptor (${code}, level 0)`,
  developing: `TEST ONLY placeholder descriptor (${code}, level 1)`,
  meets: `TEST ONLY placeholder descriptor (${code}, level 2)`,
  strong: `TEST ONLY placeholder descriptor (${code}, level 3)`,
});

/**
 * Seeds TEST-ONLY content: one career path, three skill areas, four criteria (codes and
 * names from rules-and-flows §5/§6), three simulations with one published version each,
 * placeholder descriptors and briefs, one student with a completed snapshot.
 */
export function seedTestContent(db: Db) {
  const now = new Date();
  const user = db.insert(schema.users).values({ email: "student@example.test", ageConfirmedAt: now, termsAcceptedAt: now }).returning().get();
  const path_ = db.insert(schema.careerPaths).values({ name: "TEST ONLY career path" }).returning().get();

  const area = (name: string) => db.insert(schema.skillAreas).values({ careerPathId: path_.id, name }).returning().get();
  const html = area("HTML & semantics");
  const a11y = area("Accessibility");
  const data = area("Working with data & UI states");

  const criterion = (skillAreaId: number, code: string, name: string) =>
    db.insert(schema.rubricCriteria).values({ skillAreaId, code, name }).returning().get();
  const ht1 = criterion(html.id, "HT-1", "Semantic HTML");
  const a1 = criterion(a11y.id, "A-1", "Accessible names, labels and contrast");
  const a2 = criterion(a11y.id, "A-2", "Keyboard operability and visible focus");
  const s1 = criterion(data.id, "S-1", "Async data & UI states (loading/empty/error)");

  const simulation = (code: string, criteria: { id: number; code: string }[]) => {
    const sim = db.insert(schema.simulations).values({ careerPathId: path_.id, code, title: `TEST ONLY simulation ${code}` }).returning().get();
    const version = db
      .insert(schema.simulationVersions)
      .values({
        simulationId: sim.id,
        versionNumber: 1,
        status: "published",
        brief: `TEST ONLY brief for ${code}. Not real SkillMirror content.`,
        starterUrl: "https://example.test/starter",
        requiredDeliverables: ["pr_description"],
        publishedAt: now,
      })
      .returning()
      .get();
    for (const c of criteria) {
      db.insert(schema.simulationVersionCriteria).values({ simulationVersionId: version.id, criterionId: c.id, levelDescriptors: placeholder(c.code) }).run();
    }
    return { sim, version };
  };
  const S1 = simulation("S1", [ht1, a1]);
  const S2 = simulation("S2", [a2]);
  const S3 = simulation("S3", [s1]);

  const snapshot = db
    .insert(schema.snapshots)
    .values({ userId: user.id, careerPathId: path_.id, interests: "TEST ONLY", goal: "explore", weeklyHours: 5, completedAt: now })
    .returning()
    .get();
  // Self-ratings (1-4): confident in accessibility, modest elsewhere.
  for (const [skillAreaId, rating] of [[html.id, 2], [a11y.id, 4], [data.id, 2]] as const) {
    db.insert(schema.snapshotRatings).values({ snapshotId: snapshot.id, skillAreaId, careerPathId: path_.id, rating }).run();
  }

  return { user, careerPath: path_, areas: { html, a11y, data }, criteria: { ht1, a1, a2, s1 }, sims: { S1, S2, S3 }, snapshot };
}

/** Inserts a submission (not yet evaluated) for the seeded student. */
export function addSubmission(db: Db, seed: ReturnType<typeof seedTestContent>, simCode: "S1" | "S2" | "S3", attemptNumber = 1) {
  const { sim, version } = seed.sims[simCode];
  return db
    .insert(schema.submissions)
    .values({
      userId: seed.user.id,
      simulationId: sim.id,
      simulationVersionId: version.id,
      attemptNumber,
      repoUrl: "https://example.test/repo",
      writtenDeliverables: { pr_description: "TEST ONLY pull request description." },
      aiUsed: false,
    })
    .returning()
    .get();
}

/** A fake model that returns queued answers (or throws queued errors) and records requests. */
export class FakeModel implements StructuredModel {
  readonly requests: StructuredRequest<z.ZodType>[] = [];
  readonly #answers: unknown[];

  constructor(...answers: unknown[]) {
    this.#answers = answers;
  }

  async generate<Schema extends z.ZodType>(request: StructuredRequest<Schema>): Promise<z.infer<Schema>> {
    this.requests.push(request);
    if (this.#answers.length === 0) throw new Error("FakeModel: no more answers queued");
    const next = this.#answers.shift();
    if (next instanceof Error) throw next;
    // Like the real SDK, answers must match the schema.
    return request.schema.parse(next) as z.infer<Schema>;
  }
}

/** A valid feedback item for the fake model. */
export const item = (criterion_code: string, level: number, confidence: "high" | "low" = "high") => ({
  criterion_code,
  level,
  evidence: `TEST ONLY evidence for ${criterion_code}: the form uses a clickable div instead of a button.`,
  suggestion: `TEST ONLY suggestion for ${criterion_code}: replace the div with a button element.`,
  confidence,
});
