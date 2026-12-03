import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findVerdictViolations } from "./guardrails";

describe("findVerdictViolations (BR-4: no scores, rankings or readiness verdicts)", () => {
  const forbidden = [
    "Overall score: 7/10.",
    "You scored 8 on this task.",
    "This is 85% of the rubric points.",
    "Your final grade is B.",
    "Your total score is high.",
    "You passed the simulation.",
    "Result: pass/fail = pass",
    "You are job-ready.",
    "This shows strong employability.",
    "You are ready for a junior job.",
    "A company would hire you.",
    "You are in the top 10% of students.",
    "You did better than most students.",
    "This work is certified.",
  ];
  for (const text of forbidden) {
    it(`rejects: ${text}`, () => {
      assert.notDeepEqual(findVerdictViolations([text]), []);
    });
  }

  const allowed = [
    "Set the card to width: 50% on small screens.",
    "You handled 2 of the 3 UI states.",
    "AI-assisted feedback. Treat it as a guide, not a grade.",
    "Your fix works, but the failing test in validation.test.ts still needs attention.",
    "Rubric criterion A-2 expects interactive elements to be keyboard-operable.",
    "Use a 3/4 aspect ratio for the product image.",
  ];
  for (const text of allowed) {
    it(`allows: ${text}`, () => {
      assert.deepEqual(findVerdictViolations([text]), []);
    });
  }
});
