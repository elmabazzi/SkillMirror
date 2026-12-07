import { randomBytes } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { PLACEHOLDER_FEEDBACK_LABEL } from "../ai/placeholderLabel";
import { parseFeedbackComment, rubricLevels, submissionLimits } from "../ai/submissionFeedback";
import {
  feedbackItems,
  reviews,
  rubricCriteria,
  simulations,
  simulationVersionCriteria,
  simulationVersions,
  skillAreas,
  submissions,
} from "../db/schema";
import type { Db } from "../db/types";
import { ApiError, type FieldError } from "../http/errors";
import { toId } from "../http/ids";
import { ArchiveError, extractCodeFiles, totalChars } from "./codeArchive";
import { archivePath, type EvaluationRunner } from "./evaluationRunner";
import { attemptCounts, MAX_ATTEMPTS } from "./attempts";
import { canonicalRepoUrl, downloadGithubArchive, type FetchLike, parseGithubRepoUrl, RepositoryError } from "./github";
import { getSnapshot, notFound, snapshotRequired } from "./simulations";

// Submitting work for a simulation (flow-1 steps 5–6) and reading it back (steps 7–9).
//
// Automatic validation runs completely BEFORE anything is stored, so a rejected
// submission never uses an attempt (BR-5). Checks, in order:
//   1. the simulation exists                                      → 404
//   2. the student has a completed snapshot (BR-1)                → 409 snapshot_required
//   3. the form fields can be read; the version is this simulation's
//      (404) and its currently published version (BR-13)         → 409 version_changed
//   4. no earlier submission is still waiting for evaluation      → 409 evaluation_pending
//   5. fewer than three submissions so far (BR-5)                 → 409 attempt_limit
//   6. exactly one of repository link / ZIP; all required written deliverables;
//      AI-use declaration (BR-11)                                 → 422 validation_failed
//   7. the code can be downloaded/read, is safe and fits the AI limits → 422
// The student's id always comes from the session, never from the form.

export const FEEDBACK_LABEL = "AI-assisted feedback — an estimate, not a grade";
export const MAX_AI_USE_DESCRIPTION = 2000;

const ALLOWED_FIELDS = new Set(["simulationVersionId", "repoUrl", "writtenDeliverables", "aiUsed", "aiUseDescription"]);

export type SubmissionForm = {
  fields: Record<string, unknown>;
  /** The uploaded ZIP file, if any. */
  zip?: Uint8Array;
};

export type SubmissionDeps = {
  db: Db;
  uploadsPath: string;
  maxUploadBytes: number;
  githubTimeoutMs: number;
  fetchImpl: FetchLike;
};

const validationFailed = (fieldErrors: FieldError[]) =>
  new ApiError(422, "validation_failed", "Your submission wasn't sent. Fix the highlighted items and try again. No attempt was used.", {
    fieldErrors,
  });

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Validates and stores a submission. Returns the new submission id and attempt number. */
export async function createSubmission(
  deps: SubmissionDeps,
  userId: number,
  simulationId: number,
  form: SubmissionForm,
): Promise<{ submissionId: number; attemptNumber: number }> {
  const { db } = deps;

  // 1–2. Simulation and snapshot (BR-1).
  const simulation = db.select().from(simulations).where(eq(simulations.id, simulationId)).get();
  if (!simulation) throw notFound();
  if (!getSnapshot(db, userId, simulation.careerPathId)) throw snapshotRequired();

  // 3. Fields and version (BR-13).
  const errors: FieldError[] = [];
  for (const key of Object.keys(form.fields)) {
    if (!ALLOWED_FIELDS.has(key)) errors.push({ field: key, message: "This field is not allowed." });
  }
  const versionId = toId(text(form.fields.simulationVersionId));
  if (versionId === null) throw validationFailed([...errors, { field: "simulationVersionId", message: "The simulation version is missing." }]);
  const version = db
    .select()
    .from(simulationVersions)
    .where(and(eq(simulationVersions.id, versionId), eq(simulationVersions.simulationId, simulation.id)))
    .get();
  if (!version) throw notFound();
  if (version.status !== "published") {
    throw new ApiError(409, "version_changed", "This simulation has been updated. Read the latest brief and rubric, then submit again. No attempt was used.");
  }

  // 4–5. Pending evaluation and attempt limit (BR-5).
  assertCanSubmit(db, userId, simulation.id);

  // 6. Code source, written deliverables and AI-use declaration.
  const repoUrlText = text(form.fields.repoUrl)?.trim() ?? "";
  const hasZip = form.zip !== undefined;
  const repoRef = repoUrlText ? parseGithubRepoUrl(repoUrlText) : null;
  if (repoUrlText && hasZip) {
    errors.push({ field: "code", message: "Submit either a GitHub repository link or a ZIP file, not both." });
  } else if (!repoUrlText && !hasZip) {
    errors.push({ field: "code", message: "Add a GitHub repository link or a ZIP file of your code." });
  } else if (repoUrlText && !repoRef) {
    errors.push({ field: "repoUrl", message: "Use a public GitHub link like https://github.com/your-name/your-repo." });
  }

  const deliverables = parseDeliverables(text(form.fields.writtenDeliverables), version.requiredDeliverables, errors);

  const aiUsedText = text(form.fields.aiUsed);
  const aiUsed = aiUsedText === "true" ? true : aiUsedText === "false" ? false : null;
  if (aiUsed === null) errors.push({ field: "aiUsed", message: "Tell us whether you used AI tools for this task." });
  const description = text(form.fields.aiUseDescription)?.trim() ?? "";
  if (aiUsed === true && !description) {
    errors.push({ field: "aiUseDescription", message: "Describe how you used AI tools." });
  }
  if (description.length > MAX_AI_USE_DESCRIPTION) {
    errors.push({ field: "aiUseDescription", message: `Use at most ${MAX_AI_USE_DESCRIPTION.toLocaleString("en")} characters.` });
  }
  if (errors.length > 0) throw validationFailed(errors);

  // 7. The code itself (download or upload), checked exactly as evaluation will read it.
  let archive: Uint8Array;
  try {
    archive = repoRef
      ? await downloadGithubArchive(repoRef, { fetchImpl: deps.fetchImpl, maxBytes: deps.maxUploadBytes, timeoutMs: deps.githubTimeoutMs })
      : form.zip!;
  } catch (error) {
    if (error instanceof RepositoryError) throw validationFailed([{ field: "repoUrl", message: error.publicMessage }]);
    throw error;
  }
  let codeFiles;
  try {
    codeFiles = extractCodeFiles(archive);
  } catch (error) {
    if (error instanceof ArchiveError) throw validationFailed([{ field: repoRef ? "repoUrl" : "zip", message: error.publicMessage }]);
    throw error;
  }
  const size = totalChars(codeFiles, deliverables!);
  if (size > submissionLimits.maxTotalChars) {
    throw validationFailed([
      {
        field: repoRef ? "repoUrl" : "zip",
        message: `Your code and written answers are too long to review (${size.toLocaleString("en")} characters; the limit is ${submissionLimits.maxTotalChars.toLocaleString("en")}). Include only the files you changed or need.`,
      },
    ]);
  }

  // Store: archive to a temporary file, the row in one transaction, then the final file name.
  await mkdir(deps.uploadsPath, { recursive: true });
  const tmpPath = path.join(deps.uploadsPath, `tmp-${randomBytes(12).toString("hex")}.zip`);
  await writeFile(tmpPath, archive);
  let created: { submissionId: number; attemptNumber: number };
  try {
    created = db.transaction((tx) => {
      // Re-check inside the transaction: another request may have submitted meanwhile.
      assertCanSubmit(tx as unknown as Db, userId, simulation.id);
      const used = tx.select({ n: count() }).from(submissions).where(and(eq(submissions.userId, userId), eq(submissions.simulationId, simulation.id))).get()!.n;
      const row = tx
        .insert(submissions)
        .values({
          userId,
          simulationId: simulation.id,
          simulationVersionId: version.id,
          attemptNumber: used + 1,
          repoUrl: repoRef ? canonicalRepoUrl(repoRef) : null,
          zipPath: repoRef ? null : "pending",
          writtenDeliverables: deliverables!,
          aiUsed: aiUsed!,
          aiUseDescription: aiUsed ? description : null,
        })
        .returning({ id: submissions.id, attemptNumber: submissions.attemptNumber })
        .get();
      // zip_path holds the archive's file name inside UPLOADS_PATH (uploads only).
      if (!repoRef) tx.update(submissions).set({ zipPath: `${row.id}.zip` }).where(eq(submissions.id, row.id)).run();
      return { submissionId: row.id, attemptNumber: row.attemptNumber };
    });
  } catch (error) {
    await rm(tmpPath, { force: true });
    if (error instanceof ApiError) throw error;
    if (String((error as Error).message).includes("UNIQUE constraint failed")) {
      throw new ApiError(409, "evaluation_pending", "You already submitted this task a moment ago. Wait for its feedback.");
    }
    throw error;
  }

  try {
    await rename(tmpPath, archivePath(deps.uploadsPath, created.submissionId));
  } catch (error) {
    // Without its code the submission could never be evaluated: undo it, so no attempt is lost.
    db.delete(submissions).where(eq(submissions.id, created.submissionId)).run();
    await rm(tmpPath, { force: true });
    throw error;
  }
  return created;
}

/** BR-5 rules for a new submission: nothing still unevaluated, and fewer than three attempts. */
function assertCanSubmit(db: Db, userId: number, simulationId: number) {
  const mine = and(eq(submissions.userId, userId), eq(submissions.simulationId, simulationId));
  const pending = db.select({ id: submissions.id }).from(submissions).where(and(mine, isNull(submissions.evaluatedAt))).get();
  if (pending) {
    throw new ApiError(
      409,
      "evaluation_pending",
      "Your previous submission for this simulation has no feedback yet. Wait for it, or try its evaluation again. No new attempt was used.",
    );
  }
  const used = db.select({ n: count() }).from(submissions).where(mine).get()!.n;
  if (used >= MAX_ATTEMPTS) {
    throw new ApiError(409, "attempt_limit", `You have used all ${MAX_ATTEMPTS} evaluated attempts for this simulation.`);
  }
}

function parseDeliverables(raw: string | undefined, required: string[], errors: FieldError[]): Record<string, string> | null {
  let parsed: unknown;
  try {
    parsed = raw === undefined ? {} : JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    errors.push({ field: "writtenDeliverables", message: "The written deliverables could not be read." });
    return null;
  }
  const values = parsed as Record<string, unknown>;
  const result: Record<string, string> = {};
  for (const key of Object.keys(values)) {
    if (!required.includes(key)) errors.push({ field: `writtenDeliverables.${key}`, message: "This is not a deliverable of this task." });
  }
  for (const name of required) {
    const value = typeof values[name] === "string" ? (values[name] as string).trim() : "";
    if (!value) {
      errors.push({ field: `writtenDeliverables.${name}`, message: "This written deliverable is required." });
    } else if (value.length > submissionLimits.maxDeliverableChars) {
      errors.push({
        field: `writtenDeliverables.${name}`,
        message: `Use at most ${submissionLimits.maxDeliverableChars.toLocaleString("en")} characters.`,
      });
    } else {
      result[name] = value;
    }
  }
  return result;
}

// --- Reading back (owner only) ------------------------------------------------------

/** The student's own submission, or a 404 (never a 403, so IDs cannot be probed). */
export function getOwnSubmission(db: Db, userId: number, submissionId: number) {
  const row = db
    .select({
      submission: submissions,
      simulation: { id: simulations.id, code: simulations.code, title: simulations.title },
      versionNumber: simulationVersions.versionNumber,
    })
    .from(submissions)
    .innerJoin(simulations, eq(submissions.simulationId, simulations.id))
    .innerJoin(simulationVersions, eq(submissions.simulationVersionId, simulationVersions.id))
    .where(and(eq(submissions.id, submissionId), eq(submissions.userId, userId)))
    .get();
  if (!row) throw notFound();
  return row;
}

export function submissionDetails(db: Db, runner: EvaluationRunner, userId: number, submissionId: number) {
  const { submission: s, simulation, versionNumber } = getOwnSubmission(db, userId, submissionId);
  const status = runner.statusOf(s);
  return {
    id: s.id,
    status,
    error: status === "evaluation_failed" ? (runner.lastError(s.id) ?? null) : null,
    attemptNumber: s.attemptNumber,
    simulation,
    version: { id: s.simulationVersionId, versionNumber },
    submittedAt: s.submittedAt,
    evaluatedAt: s.evaluatedAt,
    code: s.repoUrl ? { kind: "repository" as const, repoUrl: s.repoUrl } : { kind: "zip" as const },
    writtenDeliverables: s.writtenDeliverables,
    aiUseDeclaration: { used: s.aiUsed, description: s.aiUseDescription },
  };
}

/** Per-criterion feedback of the student's own evaluated submission (BR-3, BR-4, BR-11). */
export function getFeedback(db: Db, userId: number, submissionId: number) {
  const { submission: s } = getOwnSubmission(db, userId, submissionId);
  if (!s.evaluatedAt) throw new ApiError(409, "feedback_not_ready", "Feedback for this submission isn't ready yet.");

  const rows = db
    .select({
      feedbackItemId: feedbackItems.id,
      level: feedbackItems.level,
      comment: feedbackItems.comment,
      criterionCode: rubricCriteria.code,
      criterionName: rubricCriteria.name,
      skillArea: skillAreas.name,
      levelDescriptors: simulationVersionCriteria.levelDescriptors,
    })
    .from(feedbackItems)
    .innerJoin(rubricCriteria, eq(feedbackItems.criterionId, rubricCriteria.id))
    .innerJoin(skillAreas, eq(rubricCriteria.skillAreaId, skillAreas.id))
    .innerJoin(
      simulationVersionCriteria,
      and(
        eq(simulationVersionCriteria.simulationVersionId, feedbackItems.simulationVersionId),
        eq(simulationVersionCriteria.criterionId, feedbackItems.criterionId),
      ),
    )
    .where(eq(feedbackItems.submissionId, s.id))
    .orderBy(asc(rubricCriteria.code))
    .all();

  const openReports = new Set(
    db
      .select({ id: reviews.feedbackItemId })
      .from(reviews)
      .where(and(eq(reviews.submissionId, s.id), eq(reviews.reason, "reported"), isNull(reviews.resolvedAt)))
      .all()
      .map((r) => r.id),
  );
  const used = db.select({ n: count() }).from(submissions).where(and(eq(submissions.userId, userId), eq(submissions.simulationId, s.simulationId))).get()!.n;
  const { attemptsUsed, attemptsRemaining } = attemptCounts(used);

  // Development-only placeholder feedback carries its label on every text (validated before
  // saving, ai/submissionFeedback.ts checkPlaceholderLabel), so screens can show a banner.
  const placeholder = rows.length > 0 && rows.every((r) => r.comment.startsWith(PLACEHOLDER_FEEDBACK_LABEL));

  // Deliberately no total, average, percentage or verdict (BR-4).
  return {
    submissionId: s.id,
    label: FEEDBACK_LABEL,
    placeholder,
    placeholderLabel: placeholder ? PLACEHOLDER_FEEDBACK_LABEL : null,
    items: rows.map((r) => {
      const { evidence, tryThis } = parseFeedbackComment(r.comment);
      return {
        feedbackItemId: r.feedbackItemId,
        criterionCode: r.criterionCode,
        criterionName: r.criterionName,
        skillArea: r.skillArea,
        level: r.level,
        levelLabel: rubricLevels[r.level] ?? "",
        evidence,
        tryThis,
        strongLooksLike: r.levelDescriptors.strong,
        reported: openReports.has(r.feedbackItemId),
      };
    }),
    aiUseDeclaration: { used: s.aiUsed, description: s.aiUseDescription },
    attemptsUsed,
    attemptsRemaining,
  };
}

/** The feedback item, if it belongs to one of the student's own submissions; otherwise 404. */
export function assertOwnFeedbackItem(db: Db, userId: number, feedbackItemId: number) {
  const row = db
    .select({ id: feedbackItems.id })
    .from(feedbackItems)
    .innerJoin(submissions, eq(feedbackItems.submissionId, submissions.id))
    .where(and(eq(feedbackItems.id, feedbackItemId), eq(submissions.userId, userId)))
    .get();
  if (!row) throw notFound();
}
