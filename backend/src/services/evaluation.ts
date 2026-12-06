import { and, asc, eq, isNull } from "drizzle-orm";
import { AiError } from "../ai/errors";
import type { StructuredModel } from "../ai/model";
import {
  type CodeFile,
  type CriterionFeedback,
  formatFeedbackComment,
  generateSubmissionFeedback,
  type SubmissionForAi,
} from "../ai/submissionFeedback";
import { config } from "../config";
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

// Runs AI-assisted, rubric-based feedback for one stored submission (Journey 2)
// and saves it. Started in the background by services/evaluationRunner.ts, which
// reads the code files from the stored archive (services/codeArchive.ts).

export type EvaluateSubmissionOptions = {
  submissionId: number;
  codeFiles: CodeFile[];
  /** BR-6 spot-check sampling; defaults to config.spotCheckRate (10%). */
  spotCheckRate?: number;
  /** Injectable randomness for tests. */
  random?: () => number;
};

export type EvaluationResult = {
  submissionId: number;
  feedback: (CriterionFeedback & { feedbackItemId: number })[];
  reviewsCreated: { lowConfidence: number; spotCheck: boolean };
};

/** Loads everything the model needs from the database (rubric of the exact version, BR-3/BR-13). */
export function loadSubmissionForAi(db: Db, submissionId: number, codeFiles: CodeFile[]) {
  const submission = db.select().from(submissions).where(eq(submissions.id, submissionId)).get();
  if (!submission) throw new AiError("not_found", `submission ${submissionId}`);
  if (submission.evaluatedAt) throw new AiError("already_evaluated", `submission ${submissionId}`);

  const version = db
    .select({
      id: simulationVersions.id,
      brief: simulationVersions.brief,
      requiredDeliverables: simulationVersions.requiredDeliverables,
      code: simulations.code,
      title: simulations.title,
    })
    .from(simulationVersions)
    .innerJoin(simulations, eq(simulationVersions.simulationId, simulations.id))
    .where(eq(simulationVersions.id, submission.simulationVersionId))
    .get();
  if (!version) throw new AiError("not_found", `simulation version ${submission.simulationVersionId}`);

  const rubric = db
    .select({
      criterionId: rubricCriteria.id,
      code: rubricCriteria.code,
      name: rubricCriteria.name,
      skillArea: skillAreas.name,
      levelDescriptors: simulationVersionCriteria.levelDescriptors,
    })
    .from(simulationVersionCriteria)
    .innerJoin(rubricCriteria, eq(simulationVersionCriteria.criterionId, rubricCriteria.id))
    .innerJoin(skillAreas, eq(rubricCriteria.skillAreaId, skillAreas.id))
    .where(eq(simulationVersionCriteria.simulationVersionId, version.id))
    .orderBy(asc(rubricCriteria.code))
    .all();
  if (rubric.length === 0) throw new AiError("invalid_input", `simulation version ${version.id} has no published rubric`);

  const input: SubmissionForAi = {
    simulation: {
      code: version.code,
      title: version.title,
      brief: version.brief,
      requiredDeliverables: version.requiredDeliverables,
    },
    rubric: rubric.map(({ code, name, skillArea, levelDescriptors }) => ({ code, name, skillArea, levelDescriptors })),
    writtenDeliverables: submission.writtenDeliverables,
    codeFiles,
    aiUse: { used: submission.aiUsed, description: submission.aiUseDescription },
  };
  return { submission, simulationVersionId: version.id, rubric, input };
}

/**
 * Evaluates a submission with the AI model and stores the result.
 * Nothing is written unless the whole answer passes validation; then, in one transaction:
 * - one feedback_items row per rubric criterion (level 0-3 + "evidence / Try this" comment)
 * - submissions.evaluated_at
 * - a "low_confidence" review for each low-confidence item (BR-6)
 * - a random "spot_check" review for about 10% of evaluations (BR-6)
 * If evaluation fails, the submission stays unevaluated and can be evaluated again later.
 */
export async function evaluateSubmission(db: Db, model: StructuredModel, options: EvaluateSubmissionOptions): Promise<EvaluationResult> {
  const { submissionId, codeFiles, spotCheckRate = config.spotCheckRate, random = Math.random } = options;
  const { simulationVersionId, rubric, input } = loadSubmissionForAi(db, submissionId, codeFiles);

  const feedback = await generateSubmissionFeedback(model, input);
  const criterionIdByCode = new Map(rubric.map((c) => [c.code, c.criterionId]));
  const spotCheck = random() < spotCheckRate;

  return db.transaction((tx) => {
    // Re-check inside the transaction: another process may have evaluated it meanwhile.
    const updated = tx
      .update(submissions)
      .set({ evaluatedAt: new Date() })
      .where(and(eq(submissions.id, submissionId), isNull(submissions.evaluatedAt)))
      .run();
    if (updated.changes !== 1) throw new AiError("already_evaluated", `submission ${submissionId}`);

    const saved = feedback.map((item) => {
      const row = tx
        .insert(feedbackItems)
        .values({
          submissionId,
          simulationVersionId,
          criterionId: criterionIdByCode.get(item.criterionCode)!,
          level: item.level,
          comment: formatFeedbackComment(item),
        })
        .returning({ id: feedbackItems.id })
        .get();
      return { ...item, feedbackItemId: row.id };
    });

    const lowConfidence = saved.filter((item) => item.confidence === "low");
    for (const item of lowConfidence) {
      tx.insert(reviews).values({ submissionId, feedbackItemId: item.feedbackItemId, reason: "low_confidence" }).run();
    }
    if (spotCheck) {
      tx.insert(reviews).values({ submissionId, reason: "spot_check" }).run();
    }

    return { submissionId, feedback: saved, reviewsCreated: { lowConfidence: lowConfidence.length, spotCheck } };
  });
}

/**
 * BR-6: a student reports one AI feedback item for human review.
 * The caller must check that the item belongs to the signed-in student
 * (POST /api/feedback/:feedbackItemId/report does, in routes/submissions.ts).
 */
export function reportFeedbackItem(db: Db, feedbackItemId: number): { reviewId: number; alreadyReported: boolean } {
  const item = db
    .select({ id: feedbackItems.id, submissionId: feedbackItems.submissionId })
    .from(feedbackItems)
    .where(eq(feedbackItems.id, feedbackItemId))
    .get();
  if (!item) throw new AiError("not_found", `feedback item ${feedbackItemId}`);

  const open = db
    .select({ id: reviews.id })
    .from(reviews)
    .where(and(eq(reviews.feedbackItemId, item.id), eq(reviews.reason, "reported"), isNull(reviews.resolvedAt)))
    .get();
  if (open) return { reviewId: open.id, alreadyReported: true }; // already waiting for a reviewer

  const row = db
    .insert(reviews)
    .values({ submissionId: item.submissionId, feedbackItemId: item.id, reason: "reported" })
    .returning({ id: reviews.id })
    .get();
  return { reviewId: row.id, alreadyReported: false };
}
