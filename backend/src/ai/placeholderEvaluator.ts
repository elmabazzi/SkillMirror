import type { z } from "zod";
import { AiError } from "./errors";
import { getStructuredModel, type StructuredModel, type StructuredRequest } from "./model";
import { PLACEHOLDER_FEEDBACK_LABEL } from "./placeholderLabel";

// ============================================================================
//  DEVELOPMENT-ONLY PLACEHOLDER EVALUATOR — NOT REAL AI FEEDBACK
// ============================================================================
// Lets Flow 1 be tried end to end locally while the OpenAI account has no credits.
// - Chosen only with AI_EVALUATOR=dev-placeholder (selectEvaluator below). The default
//   is the real OpenAI model, and there is never a fallback from one to the other.
// - Refuses to run when NODE_ENV=production: at start-up and again on every request.
// - Implements the same StructuredModel interface as the real model, so its answers go
//   through the same schema, rubric check, no-verdict guardrails (BR-4) and single save
//   transaction as real feedback (services/evaluation.ts).
// - Deterministic: the level of each criterion comes from simple, visible signals in the
//   submission (for example "is there a test file?"). It does not judge quality.
// - Every evidence and suggestion text starts with PLACEHOLDER_FEEDBACK_LABEL.

export { PLACEHOLDER_FEEDBACK_LABEL };

export const EVALUATOR_SETTING = "AI_EVALUATOR";
export const PLACEHOLDER_EVALUATOR = "dev-placeholder";

export class EvaluatorConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EvaluatorConfigError";
  }
}

const isProduction = (env: NodeJS.ProcessEnv) => env.NODE_ENV?.trim().toLowerCase() === "production";

export type EvaluatorChoice = { kind: "openai" | "dev-placeholder"; getModel: () => StructuredModel };

/**
 * Reads AI_EVALUATOR once at start-up:
 * - unset or "openai" → the real OpenAI model (without a key, evaluations fail with "not configured")
 * - "dev-placeholder" → the placeholder evaluator, only outside production
 * Anything else, or the placeholder in production, throws: the server must not start.
 */
export function selectEvaluator(env: NodeJS.ProcessEnv = process.env, openAi: () => StructuredModel = getStructuredModel): EvaluatorChoice {
  const value = env[EVALUATOR_SETTING]?.trim().toLowerCase() || "openai";
  if (value === "openai") return { kind: "openai", getModel: openAi };
  if (value === PLACEHOLDER_EVALUATOR) {
    if (isProduction(env)) {
      throw new EvaluatorConfigError(
        `${EVALUATOR_SETTING}=${PLACEHOLDER_EVALUATOR} is for local development only and is refused when NODE_ENV=production.`,
      );
    }
    const model = new PlaceholderEvaluator(env);
    return { kind: "dev-placeholder", getModel: () => model };
  }
  throw new EvaluatorConfigError(`${EVALUATOR_SETTING} must be "openai" or "${PLACEHOLDER_EVALUATOR}" (got "${env[EVALUATOR_SETTING]}").`);
}

type FeedbackInput = {
  rubric: { criterion_code: string; criterion: string }[];
  student_submission: {
    written_deliverables: Record<string, string>;
    code_files: { path: string; content: string }[];
  };
};

type Signals = {
  codeFiles: number;
  testFiles: number;
  allCode: string;
  deliverables: Record<string, string>;
};

/** A signal per criterion: what it looks for, and the tip shown either way. */
type Check = { looksFor: string; found: (s: Signals) => boolean; needsCode: boolean; tip: string };

const has = (pattern: RegExp) => (s: Signals) => pattern.test(s.allCode);

// Tips are written for S2 "Fix It in Production" but stay generic enough for any frontend task.
const checks: Record<string, Check> = {
  "F-1": {
    looksFor: "source files together with at least one test file",
    found: (s) => s.codeFiles > 0 && s.testFiles > 0,
    needsCode: true,
    tip: "Go through each acceptance criterion in the brief and check it by hand in the running app, including the edge cases.",
  },
  "HT-1": {
    looksFor: "native elements such as button, label, ul or li, main and a heading",
    found: has(/<(button|label|ul|ol|main|h1|fieldset)\b/),
    needsCode: true,
    tip: "Replace clickable span or div elements with button elements, and show the products as a list.",
  },
  "A-1": {
    looksFor: "labels or accessible names (label, htmlFor, aria-label, aria-live)",
    found: has(/<label\b|htmlFor=|aria-label|aria-live|aria-pressed/),
    needsCode: true,
    tip: "Give every input a visible label, and check that the selected category is shown by more than colour.",
  },
  "A-2": {
    looksFor: "keyboard-operable controls and a visible focus style (button, :focus-visible)",
    found: has(/<button\b|:focus-visible/),
    needsCode: true,
    tip: "Use only the keyboard: reach every control with Tab, use it with Enter or Space, and check that focus is always visible.",
  },
  "J-1": {
    looksFor: "search text normalisation (toLowerCase, trim) and test files",
    found: (s) => /toLowerCase|toLocaleLowerCase|\.trim\(\)/.test(s.allCode) && s.testFiles > 0,
    needsCode: true,
    tip: "For each bug, first write a test that shows the bug on the old code, then fix the cause and check that the test now succeeds.",
  },
  "Q-1": {
    looksFor: "code without leftover console.log or debugger statements",
    found: (s) => s.codeFiles > 0 && !/console\.log\(|\bdebugger\b/.test(s.allCode),
    needsCode: true,
    tip: "Read your diff as a reviewer would: clear names, small functions, and no leftover debugging code.",
  },
  "Q-2": {
    looksFor: "test files next to the changed code",
    found: (s) => s.testFiles > 0,
    needsCode: true,
    tip: "Keep the pull request focused on the ticket, and say in the description what you deliberately left out.",
  },
  "W-1": {
    looksFor: "bug notes and a pull request description of at least 300 characters each",
    found: (s) => ["bug_notes", "pr_description"].every((name) => (s.deliverables[name]?.trim().length ?? 0) >= 300),
    needsCode: false,
    tip: "For each bug, give the steps to reproduce, the expected and actual result, the cause and the fix.",
  },
};

const fallbackCheck: Check = {
  looksFor: "source files",
  found: (s) => s.codeFiles > 0,
  needsCode: true,
  tip: "Compare your work with this criterion's level descriptors in the rubric.",
};

function signalsOf(input: FeedbackInput): Signals {
  const files = input.student_submission.code_files;
  return {
    codeFiles: files.length,
    testFiles: files.filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f.path)).length,
    allCode: files.map((f) => f.content).join("\n"),
    deliverables: input.student_submission.written_deliverables,
  };
}

/** Deterministic, clearly labelled feedback for every criterion of the rubric. Never a score or verdict. */
export function placeholderFeedback(input: FeedbackInput) {
  const signals = signalsOf(input);
  return {
    criteria: input.rubric.map(({ criterion_code: code }) => {
      const check = checks[code] ?? fallbackCheck;
      const noCode = check.needsCode && signals.codeFiles === 0;
      const found = !noCode && check.found(signals);
      const level = noCode ? 0 : found ? 2 : 1;
      const observation = noCode
        ? "No source files were found, so nothing could be checked for this criterion."
        : found
          ? `A simple automatic check found ${check.looksFor}.`
          : `A simple automatic check did not find ${check.looksFor}.`;
      return {
        criterion_code: code,
        level,
        evidence: `${PLACEHOLDER_FEEDBACK_LABEL} ${observation} The level is an example chosen from this signal only; nobody reviewed the quality of the work.`,
        suggestion: `${PLACEHOLDER_FEEDBACK_LABEL} ${check.tip}`,
        confidence: "high" as const,
      };
    }),
  };
}

/** The development-only StructuredModel. It answers per-submission feedback requests only. */
export class PlaceholderEvaluator implements StructuredModel {
  /** Feedback validation requires every text of this model to carry the placeholder label. */
  readonly isPlaceholder = true;
  readonly #env: NodeJS.ProcessEnv;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    if (isProduction(env)) throw new EvaluatorConfigError("The placeholder evaluator cannot be created when NODE_ENV=production.");
    this.#env = env;
  }

  async generate<Schema extends z.ZodType>(request: StructuredRequest<Schema>): Promise<z.infer<Schema>> {
    // Checked again on every request, in case NODE_ENV changed after start-up.
    if (isProduction(this.#env) || isProduction(process.env)) {
      throw new AiError("not_configured", "placeholder evaluator refused: NODE_ENV=production");
    }
    if (request.name !== "skillmirror_submission_feedback") {
      throw new AiError("not_configured", `placeholder evaluator does not support "${request.name}"`);
    }
    const input = JSON.parse(request.input) as FeedbackInput;
    // Like the real SDK, the answer must match the requested schema.
    return request.schema.parse(placeholderFeedback(input)) as z.infer<Schema>;
  }
}
