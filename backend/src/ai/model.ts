import OpenAI from "openai";
import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  AuthenticationError,
  ContentFilterFinishReasonError,
  LengthFinishReasonError,
  PermissionDeniedError,
  RateLimitError,
} from "openai/core/error";
import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";
import { config } from "../config";
import { AiError, logForAdministrators } from "./errors";

// The one place that talks to OpenAI. Everything else depends on the small
// `StructuredModel` interface, so tests (and a future provider) can swap it out.

export type StructuredRequest<Schema extends z.ZodType> = {
  /** Name of the output format (letters, digits, underscores). */
  name: string;
  /** Strict JSON schema the answer must follow (Structured Outputs). */
  schema: Schema;
  /** Fixed rules for the model (system-level instructions). */
  instructions: string;
  /** The task data. Student content inside it must be treated as data, not instructions. */
  input: string;
};

export interface StructuredModel {
  /** True only for the development-only placeholder evaluator (ai/placeholderEvaluator.ts). */
  readonly isPlaceholder?: boolean;
  generate<Schema extends z.ZodType>(request: StructuredRequest<Schema>): Promise<z.infer<Schema>>;
}

/** OpenAI error codes/types meaning "no credits or quota left" (a billing problem, not a rate limit). */
const quotaErrorCodes = new Set(["insufficient_quota", "credit_balance_exhausted"]);

/** True when a 429 means the account has no credits or quota left. Retrying cannot help. */
export function isQuotaError(error: unknown): boolean {
  return (
    error instanceof APIError &&
    error.status === 429 &&
    (quotaErrorCodes.has(String(error.code)) || quotaErrorCodes.has(String(error.type)))
  );
}

/** Turns any provider failure into an AiError with a safe message. */
export function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  if (error instanceof APIConnectionTimeoutError) return new AiError("timeout", undefined, { cause: error });

  const requestId = error instanceof APIError ? (error.requestID ?? undefined) : undefined;
  const describe = (e: APIError) => `HTTP ${e.status ?? "?"} ${[e.type, e.code].filter(Boolean).join("/")}`.trim();

  if (isQuotaError(error)) {
    return new AiError("quota_exhausted", describe(error as APIError), { cause: error, requestId });
  }
  if (error instanceof RateLimitError) {
    return new AiError("rate_limited", describe(error), { cause: error, requestId });
  }
  if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) {
    // A wrong or revoked key is a configuration problem, not something users can fix.
    return new AiError("not_configured", `${describe(error)}: check OPENAI_API_KEY`, { cause: error, requestId });
  }
  if (error instanceof LengthFinishReasonError) {
    return new AiError("invalid_output", "answer cut off by max_output_tokens", { cause: error });
  }
  if (error instanceof ContentFilterFinishReasonError) {
    return new AiError("refused", "content filter", { cause: error });
  }
  if (error instanceof APIError) {
    return new AiError("provider_error", describe(error), { cause: error, requestId });
  }
  return new AiError("provider_error", error instanceof Error ? error.name : "unknown", { cause: error });
}

/**
 * Whether a failed request is worth retrying: network errors and timeouts, temporary
 * rate limits (429 other than quota), 408/409 and server errors (5xx).
 * Never retried: quota/billing errors, bad requests, authentication problems.
 */
export function isRetryable(error: unknown): boolean {
  if (isQuotaError(error)) return false;
  if (error instanceof APIConnectionError) return true; // includes timeouts
  if (error instanceof APIError && typeof error.status === "number") {
    return error.status === 408 || error.status === 409 || error.status === 429 || error.status >= 500;
  }
  return false;
}

/** Wait before retry `attempt` (1, 2, ...): the server's Retry-After if given, else exponential back-off. */
export function retryDelayMs(error: unknown, attempt: number): number {
  const retryAfter = error instanceof APIError ? Number(error.headers?.get("retry-after")) : NaN;
  if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(retryAfter * 1000, 30_000);
  return Math.min(500 * 2 ** (attempt - 1), 8_000) + Math.floor(Math.random() * 250);
}

export type OpenAiModelOptions = {
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxOutputTokens: number;
  /** Retries for temporary failures only (see isRetryable). Quota errors are never retried. */
  maxRetries?: number;
  /** Tests only: replaces the network call. */
  fetch?: typeof fetch;
  /** Tests only: replaces the wait between retries. */
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

class OpenAiStructuredModel implements StructuredModel {
  readonly #client: OpenAI;
  readonly #model: string;
  readonly #maxOutputTokens: number;
  readonly #maxRetries: number;
  readonly #sleep: (ms: number) => Promise<void>;

  constructor({ apiKey, model, timeoutMs, maxOutputTokens, maxRetries = 2, fetch, sleep = defaultSleep }: OpenAiModelOptions) {
    // The SDK's own retries are off: it would retry every 429, including "no credits left".
    // Retries happen in generate(), which looks at the error first.
    this.#client = new OpenAI({ apiKey, timeout: timeoutMs, maxRetries: 0, ...(fetch ? { fetch } : {}) });
    this.#model = model;
    this.#maxOutputTokens = maxOutputTokens;
    this.#maxRetries = maxRetries;
    this.#sleep = sleep;
  }

  async generate<Schema extends z.ZodType>(request: StructuredRequest<Schema>): Promise<z.infer<Schema>> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#generateOnce(request);
      } catch (error) {
        if (attempt < this.#maxRetries && isRetryable(error)) {
          await this.#sleep(retryDelayMs(error, attempt + 1));
          continue;
        }
        const aiError = toAiError(error);
        logForAdministrators(aiError); // e.g. no credits left: tell the operator, not the student
        throw aiError;
      }
    }
  }

  async #generateOnce<Schema extends z.ZodType>(request: StructuredRequest<Schema>): Promise<z.infer<Schema>> {
    const response = await this.#client.responses.parse({
      model: this.#model,
      instructions: request.instructions,
      input: request.input,
      text: { format: zodTextFormat(request.schema, request.name) },
      max_output_tokens: this.#maxOutputTokens,
      // BR-12: do not keep student work as application state at OpenAI.
      store: false,
    });

    const refusal = response.output
      .flatMap((item) => (item.type === "message" ? item.content : []))
      .find((part) => part.type === "refusal");
    if (refusal) throw new AiError("refused", "model refusal");

    if (response.output_parsed == null) {
      throw new AiError("invalid_output", `no parsed output (status ${response.status})`);
    }
    return response.output_parsed as z.infer<Schema>;
  }
}

/** Creates an OpenAI-backed model. Prefer getStructuredModel(), which reads the config. */
export function createOpenAiModel(options: OpenAiModelOptions): StructuredModel {
  return new OpenAiStructuredModel(options);
}

let cached: StructuredModel | undefined;

/** The configured OpenAI model, or an AiError("not_configured") if there is no key. */
export function getStructuredModel(): StructuredModel {
  const { apiKey, model, timeoutMs, maxOutputTokens } = config.openai;
  if (!apiKey) {
    const error = new AiError("not_configured", "OPENAI_API_KEY is not set");
    logForAdministrators(error);
    throw error;
  }
  cached ??= createOpenAiModel({ apiKey, model, timeoutMs, maxOutputTokens });
  return cached;
}
