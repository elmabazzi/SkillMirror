import { eq } from "drizzle-orm";
import type { StructuredModel } from "../ai/model";
import { type GeneratedNextStep, generateNextSteps } from "../ai/nextSteps";
import { nextSteps } from "../db/schema";
import type { Db } from "../db/types";
import { buildGapAnalysis, loadSummaryOwner } from "./gapAnalysis";

// Generates the three next steps of a readiness summary (Journey 3, BR-7, BR-8).
// This is separate from per-submission feedback: it runs once all three simulations
// have evaluated submissions, using the calculated skill-gap analysis.

export type SavedNextStep = GeneratedNextStep & { id: number; position: number; skillAreaId: number };

/**
 * Builds the gap analysis (enforcing BR-7), asks the model for exactly three steps,
 * validates them (BR-8) and saves them. Positions 1, 2 and 3 are written together in
 * one transaction, replacing any earlier steps of the summary: there are always
 * either three steps or none.
 */
export async function generateNextStepsForSummary(db: Db, model: StructuredModel, summaryId: number): Promise<SavedNextStep[]> {
  const summary = loadSummaryOwner(db, summaryId);
  const analysis = buildGapAnalysis(db, summary.userId, summary.careerPathId);
  const steps = await generateNextSteps(model, analysis);
  const areaIdByName = new Map(analysis.map((a) => [a.name, a.skillAreaId]));

  return db.transaction((tx) => {
    tx.delete(nextSteps).where(eq(nextSteps.summaryId, summaryId)).run();
    return steps.map((step, index) => {
      const skillAreaId = areaIdByName.get(step.skillArea)!;
      const row = tx
        .insert(nextSteps)
        .values({
          summaryId,
          careerPathId: summary.careerPathId,
          position: index + 1,
          kind: step.kind,
          skillAreaId,
          action: step.action,
          outcome: step.outcome,
          timeEstimate: step.timeEstimate,
          resource: step.resource,
        })
        .returning({ id: nextSteps.id })
        .get();
      return { ...step, id: row.id, position: index + 1, skillAreaId };
    });
  });
}
