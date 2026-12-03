// Local check of the OpenAI integration with the REAL API (costs a few cents).
//
//   npm run ai:try --prefix backend                  # per-submission feedback (1 API call)
//   npm run ai:try --prefix backend -- --next-steps  # also the summary's 3 next steps (4-5 calls)
//
// Uses a temporary in-memory database with TEST-ONLY placeholder content: it never
// reads or writes backend/data/skillmirror.db, and none of this is real SkillMirror
// simulation content (the real S1-S3 rubrics are still to be written).

import { AiError } from "../src/ai/errors";
import { getStructuredModel } from "../src/ai/model";
import { config } from "../src/config";
import { readinessSummaries } from "../src/db/schema";
import { evaluateSubmission } from "../src/services/evaluation";
import { generateNextStepsForSummary } from "../src/services/nextSteps";
import { addSubmission, createTestDb, seedTestContent } from "../src/test/helpers";

// TEST ONLY sample work, modelled on the brand book's S2 example: a sign-up form whose
// submit control is a clickable <div>, which keyboard users cannot reach.
const sampleCode = [
  {
    path: "TEST_ONLY/SignupForm.tsx",
    content: `export function SignupForm({ onSubmit }: { onSubmit: () => void }) {
  return (
    <form>
      <label htmlFor="email">Email</label>
      <input id="email" type="email" />
      <div className="button" onClick={onSubmit}>Sign up</div>
    </form>
  );
}`,
  },
];

const levelNames = ["Not yet demonstrated", "Developing", "Meets junior expectations", "Strong"];

async function main() {
  console.log(`Model: ${config.openai.model}`);
  console.log("Using TEST-ONLY placeholder rubric and content (not real SkillMirror content).\n");

  const model = getStructuredModel(); // throws not_configured without OPENAI_API_KEY
  const db = createTestDb();
  const seed = seedTestContent(db);

  const s1 = addSubmission(db, seed, "S1");
  const result = await evaluateSubmission(db, model, { submissionId: s1.id, codeFiles: sampleCode, random: () => 1 });

  console.log("AI-assisted feedback (an estimate, not a grade)");
  console.log("================================================");
  for (const f of result.feedback) {
    console.log(`\n${f.criterionCode}: ${levelNames[f.level]}${f.confidence === "low" ? "  [low confidence -> human review]" : ""}`);
    console.log(`  ${f.evidence}`);
    console.log(`  Try this: ${f.suggestion}`);
  }
  console.log(`\nQueued for human review: ${result.reviewsCreated.lowConfidence} low-confidence item(s)`);

  if (process.argv.includes("--next-steps")) {
    for (const sim of ["S2", "S3"] as const) {
      const s = addSubmission(db, seed, sim);
      await evaluateSubmission(db, model, { submissionId: s.id, codeFiles: sampleCode, random: () => 1 });
    }
    const summary = db.insert(readinessSummaries).values({ userId: seed.user.id, careerPathId: seed.careerPath.id }).returning().get();
    const steps = await generateNextStepsForSummary(db, model, summary.id);
    console.log("\nReadiness summary: three next steps");
    console.log("===================================");
    for (const s of steps) {
      console.log(`\nNext step ${s.position} of 3 (${s.kind}, ${s.skillArea}): ${s.action}`);
      console.log(`  ${s.outcome}`);
      console.log(`  ${s.timeEstimate}${s.resource ? ` | ${s.resource}` : ""}`);
    }
  }
}

main().catch((error: unknown) => {
  if (error instanceof AiError) {
    // This is a local admin tool, so it shows the redacted details too.
    // Students would only ever see error.safeMessage.
    console.error(`\nStudents would see: "${error.safeMessage}"`);
    console.error(`Code: ${error.code}${error.details ? ` (${error.details})` : ""}`);
    if (error.adminMessage) console.error(`What to do: ${error.adminMessage}`);
    if (error.code === "not_configured") console.error("Copy backend/.env.example to backend/.env and set OPENAI_API_KEY.");
    if (error.requestId) console.error(`OpenAI request id: ${error.requestId}`);
  } else {
    console.error("\nUnexpected error:", error instanceof Error ? error.message : error);
  }
  process.exitCode = 1;
});
