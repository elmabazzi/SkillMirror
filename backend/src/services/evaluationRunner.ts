import { readFile } from "node:fs/promises";
import path from "node:path";
import { AiError } from "../ai/errors";
import type { StructuredModel } from "../ai/model";
import type { Db } from "../db/types";
import { extractCodeFiles } from "./codeArchive";
import { evaluateSubmission } from "./evaluation";

// Runs AI-assisted evaluation of a stored submission in the background, inside the
// server process (v1 has one process and no job queue). The HTTP request that created
// the submission returns at once; the student's page polls GET /api/submissions/:id.
//
// Status is derived, never stored (docs/data-model.md §5):
//   evaluated_at set            → feedback_ready
//   a run is in progress here   → evaluating
//   otherwise                   → evaluation_failed (retry with POST .../evaluate)
// After a server restart an unevaluated submission therefore shows "evaluation failed,
// try again": nothing is lost, and the attempt is kept (BR-5).

export type SubmissionStatus = "evaluating" | "evaluation_failed" | "feedback_ready";
export type PublicError = { code: string; message: string };

const GENERIC_FAILURE: PublicError = {
  code: "evaluation_failed",
  message: "AI-assisted feedback could not be generated. Please try again.",
};

export function archivePath(uploadsPath: string, submissionId: number): string {
  return path.join(uploadsPath, `${submissionId}.zip`);
}

export type EvaluationRunnerOptions = {
  db: Db;
  /** Returns the AI model; throws AiError("not_configured") without an API key. */
  getModel: () => StructuredModel;
  uploadsPath: string;
  log?: (message: string, error?: unknown) => void;
};

export class EvaluationRunner {
  readonly #running = new Map<number, Promise<void>>();
  readonly #lastError = new Map<number, PublicError>();
  readonly #options: EvaluationRunnerOptions;

  constructor(options: EvaluationRunnerOptions) {
    this.#options = options;
  }

  /** Starts evaluating unless a run for this submission is already in progress. */
  start(submissionId: number): boolean {
    if (this.#running.has(submissionId)) return false;
    this.#lastError.delete(submissionId);
    const run = this.#run(submissionId).finally(() => this.#running.delete(submissionId));
    this.#running.set(submissionId, run);
    return true;
  }

  isRunning(submissionId: number): boolean {
    return this.#running.has(submissionId);
  }

  /** The safe error of the last failed run, if this process still knows it. */
  lastError(submissionId: number): PublicError | undefined {
    return this.#lastError.get(submissionId);
  }

  statusOf(submission: { id: number; evaluatedAt: Date | null }): SubmissionStatus {
    if (submission.evaluatedAt) return "feedback_ready";
    return this.isRunning(submission.id) ? "evaluating" : "evaluation_failed";
  }

  /** Resolves when the current run (if any) has finished. For tests and shutdown. */
  async settled(submissionId: number): Promise<void> {
    await this.#running.get(submissionId);
  }

  async #run(submissionId: number): Promise<void> {
    const { db, getModel, uploadsPath, log = (m, e) => console.error(m, e) } = this.#options;
    try {
      const bytes = await readFile(archivePath(uploadsPath, submissionId));
      const codeFiles = extractCodeFiles(new Uint8Array(bytes));
      // Saves everything in one transaction, or nothing (services/evaluation.ts).
      await evaluateSubmission(db, getModel(), { submissionId, codeFiles });
    } catch (error) {
      if (error instanceof AiError) {
        if (error.code === "already_evaluated") return;
        // Key or credit problems are already logged for administrators by ai/model.ts.
        const { code, message } = error.toSafeJson();
        this.#lastError.set(submissionId, { code, message });
        return;
      }
      log(`[SkillMirror] evaluation of submission ${submissionId} failed`, error);
      this.#lastError.set(submissionId, GENERIC_FAILURE);
    }
  }
}
