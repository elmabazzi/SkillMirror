import OpenAI from "openai";
import { APIError, AuthenticationError, PermissionDeniedError } from "openai/core/error";
import { redactSecrets } from "./errors";
import { isQuotaError } from "./model";

// Verifies the OpenAI API key without running SkillMirror's feedback pipeline.
//
// Level 1 (default): GET /v1/models. Free, no text generation, no credits needed.
//   It tells a valid key from an invalid one and shows whether the configured model
//   is available to the key.
// Level 2 (opt-in, checkCredits: true): one extra, minimal Responses request.
//   OpenAI has no endpoint that reports credits to an API key, so the only signal is
//   the "insufficient_quota" error. With no credits the request is rejected before
//   anything is generated (no cost); with credits it costs a tiny fraction of a cent.
//
// No SDK retries: every check makes at most one request per level.

export type KeyCheckStatus =
  | "not_configured" // no OPENAI_API_KEY
  | "valid" // key recognised (credits not checked)
  | "valid_with_credits" // key recognised and a minimal request was accepted
  | "invalid_key" // 401: wrong, revoked or mistyped key
  | "no_credits" // key recognised, but the account has no credits or quota
  | "permission_denied" // 403: key recognised but not allowed (project/model permissions)
  | "rate_limited" // temporary limit: try again later (inconclusive)
  | "error"; // network or OpenAI problem (inconclusive)

export type KeyCheckResult = {
  status: KeyCheckStatus;
  /** One plain-language sentence for the person running the check. */
  message: string;
  /** Whether the configured model is visible to this key (null if not checked). */
  modelAvailable: boolean | null;
  /** Number of requests sent to OpenAI (0, 1 or 2). */
  requestsMade: number;
  /** Redacted technical details (HTTP status, OpenAI error type/code, request id). */
  details?: string;
};

export type KeyCheckOptions = {
  apiKey: string | undefined;
  model: string;
  /** Also send one minimal request to detect missing credits. Default: false. */
  checkCredits?: boolean;
  timeoutMs?: number;
  /** Tests only: replaces the network call. */
  fetch?: typeof fetch;
};

function describe(error: unknown): string {
  if (error instanceof APIError) {
    const parts = [`HTTP ${error.status ?? "?"}`, [error.type, error.code].filter(Boolean).join("/")];
    if (error.requestID) parts.push(`request id ${error.requestID}`);
    return redactSecrets(parts.filter(Boolean).join(", "));
  }
  return redactSecrets(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
}

function fromError(error: unknown, requestsMade: number, modelAvailable: boolean | null): KeyCheckResult {
  const details = describe(error);
  if (error instanceof AuthenticationError) {
    return { status: "invalid_key", message: "OpenAI did not recognise this API key. Check that it is copied completely and has not been revoked.", modelAvailable, requestsMade, details };
  }
  if (isQuotaError(error)) {
    return { status: "no_credits", message: "The API key is valid, but the OpenAI account has no API credits or quota left. Feedback requests will be refused until credits are added.", modelAvailable, requestsMade, details };
  }
  if (error instanceof PermissionDeniedError) {
    return { status: "permission_denied", message: "The API key is recognised, but it is not allowed to do this. Check the key's project and model permissions.", modelAvailable, requestsMade, details };
  }
  if (error instanceof APIError && error.status === 429) {
    return { status: "rate_limited", message: "OpenAI is temporarily limiting requests. Wait a minute and run the check again.", modelAvailable, requestsMade, details };
  }
  return { status: "error", message: "The check could not reach a conclusion (network or OpenAI problem). Try again later.", modelAvailable, requestsMade, details };
}

/** Checks the API key. Makes 0 requests without a key, 1 by default, at most 2 with checkCredits. */
export async function checkOpenAiKey(options: KeyCheckOptions): Promise<KeyCheckResult> {
  const { apiKey, model, checkCredits = false, timeoutMs = 20_000, fetch } = options;
  if (!apiKey) {
    return { status: "not_configured", message: "OPENAI_API_KEY is not set. Copy backend/.env.example to backend/.env and add the key.", modelAvailable: null, requestsMade: 0 };
  }

  const client = new OpenAI({ apiKey, timeout: timeoutMs, maxRetries: 0, ...(fetch ? { fetch } : {}) });

  // Level 1: free, no generation.
  let modelAvailable: boolean;
  try {
    const page = await client.models.list();
    modelAvailable = page.data.some((m) => m.id === model);
  } catch (error) {
    return fromError(error, 1, null);
  }

  if (!checkCredits) {
    return {
      status: "valid",
      message: modelAvailable
        ? `The API key is valid and the model "${model}" is available. Credits were not checked.`
        : `The API key is valid, but the model "${model}" is not available to it. Credits were not checked.`,
      modelAvailable,
      requestsMade: 1,
    };
  }

  // Level 2 (opt-in): one minimal request; the smallest allowed output and no stored state.
  try {
    await client.responses.create({ model, input: "Reply with OK.", max_output_tokens: 16, store: false });
    return { status: "valid_with_credits", message: `The API key is valid and the account accepted a request to "${model}".`, modelAvailable, requestsMade: 2 };
  } catch (error) {
    return fromError(error, 2, modelAvailable);
  }
}
