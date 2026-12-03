// Errors from the AI feedback pipeline. Each has a stable `code` and a `safeMessage`
// that may be shown to users or returned by an API. Provider details, prompts and
// keys never appear in `safeMessage`; the original error is kept in `cause` for
// server-side logs only.

export type AiErrorCode =
  | "not_configured" // no OPENAI_API_KEY
  | "invalid_input" // submission or rubric data cannot be evaluated
  | "not_found" // submission, summary or rubric missing
  | "already_evaluated" // submission already has feedback
  | "prerequisites_missing" // e.g. BR-7: summary needs all three simulations evaluated
  | "rate_limited" // provider rate limit or quota
  | "timeout" // provider did not answer in time
  | "provider_error" // any other provider failure
  | "refused" // the model refused to answer
  | "invalid_output"; // the model answer broke the rules after a retry

const safeMessages: Record<AiErrorCode, string> = {
  not_configured: "AI-assisted feedback is not available right now.",
  invalid_input: "This submission cannot be evaluated. Check that all required parts are included.",
  not_found: "The requested item could not be found.",
  already_evaluated: "This submission already has feedback.",
  prerequisites_missing: "Some required steps are not complete yet.",
  rate_limited: "AI-assisted feedback is busy. Please try again in a few minutes.",
  timeout: "AI-assisted feedback took too long. Please try again.",
  provider_error: "AI-assisted feedback is temporarily unavailable. Please try again later.",
  refused: "AI-assisted feedback could not be generated for this submission. It will be reviewed by a person.",
  invalid_output: "AI-assisted feedback could not be generated reliably. Please try again later.",
};

export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly safeMessage: string;
  /** Details for server logs only (never send to clients). */
  readonly details?: string;

  constructor(code: AiErrorCode, details?: string, options?: { cause?: unknown }) {
    super(`${code}${details ? `: ${details}` : ""}`, options);
    this.name = "AiError";
    this.code = code;
    this.safeMessage = safeMessages[code];
    this.details = details;
  }

  /** A response body that is safe to return from an HTTP endpoint. */
  toSafeJson() {
    return { status: "error", code: this.code, message: this.safeMessage };
  }
}
