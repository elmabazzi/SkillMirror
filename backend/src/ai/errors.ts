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
  | "rate_limited" // temporary provider rate limit (requests or tokens per minute)
  | "quota_exhausted" // OpenAI account has no credits or quota left (billing problem)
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
  // Deliberately the same neutral wording as not_configured: billing is not the student's concern.
  quota_exhausted: "AI-assisted feedback is not available right now.",
  timeout: "AI-assisted feedback took too long. Please try again.",
  provider_error: "AI-assisted feedback is temporarily unavailable. Please try again later.",
  refused: "AI-assisted feedback could not be generated for this submission. It will be reviewed by a person.",
  invalid_output: "AI-assisted feedback could not be generated reliably. Please try again later.",
};

/** What an administrator must do. Only for codes that need someone to act. */
const adminMessages: Partial<Record<AiErrorCode, string>> = {
  not_configured: "OpenAI is not configured: set a valid OPENAI_API_KEY in backend/.env and restart the server.",
  quota_exhausted:
    "OpenAI account has no API credits or quota left. Add credits or raise the usage limit at " +
    "https://platform.openai.com/settings/organization/billing/ - requests were not retried.",
};

/** Removes anything that looks like an API key, so text is safe to log. */
export function redactSecrets(text: string): string {
  return text.replace(/\bsk-[A-Za-z0-9_-]{6,}/g, "sk-[REDACTED]").replace(/\bBearer\s+\S+/gi, "Bearer [REDACTED]");
}

export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly safeMessage: string;
  /** Details for server logs only (never send to clients). Redacted. */
  readonly details?: string;
  /** What an administrator must do, for server logs only (never send to clients). */
  readonly adminMessage?: string;
  /** OpenAI request ID, useful for OpenAI support. Not secret, but server-side only. */
  readonly requestId?: string;

  constructor(code: AiErrorCode, details?: string, options?: { cause?: unknown; requestId?: string }) {
    const safeDetails = details === undefined ? undefined : redactSecrets(details);
    super(`${code}${safeDetails ? `: ${safeDetails}` : ""}`, options);
    this.name = "AiError";
    this.code = code;
    this.safeMessage = safeMessages[code];
    this.details = safeDetails;
    this.adminMessage = adminMessages[code];
    this.requestId = options?.requestId ?? undefined;
  }

  /**
   * A response body that is safe to return from an HTTP endpoint. Problems only an
   * administrator can fix (missing key, no credits) share one neutral public code,
   * so clients cannot tell a billing problem from a configuration problem.
   */
  toSafeJson() {
    const publicCode = this.code === "quota_exhausted" || this.code === "not_configured" ? "ai_unavailable" : this.code;
    return { status: "error", code: publicCode, message: this.safeMessage };
  }

  /** One redacted log line for administrators (server logs only). */
  toAdminLogLine(): string {
    const parts = [`[SkillMirror AI] ${this.code}`];
    if (this.adminMessage) parts.push(this.adminMessage);
    if (this.details) parts.push(`details: ${this.details}`);
    if (this.requestId) parts.push(`request id: ${this.requestId}`);
    return redactSecrets(parts.join(" | "));
  }
}

type Logger = (line: string) => void;
let adminLogger: Logger = (line) => console.error(line);

/** Tests can capture admin log lines; production writes them to stderr. */
export function setAdminLogger(logger: Logger): Logger {
  const previous = adminLogger;
  adminLogger = logger;
  return previous;
}

/** Writes errors that need an administrator (missing key, no credits) to the server log. */
export function logForAdministrators(error: AiError): void {
  if (error.adminMessage) adminLogger(error.toAdminLogLine());
}
