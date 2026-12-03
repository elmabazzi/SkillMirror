import OpenAI from "openai";
import {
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
import { AiError } from "./errors";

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
  generate<Schema extends z.ZodType>(request: StructuredRequest<Schema>): Promise<z.infer<Schema>>;
}

/** Turns any provider failure into an AiError with a safe message. */
export function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  if (error instanceof APIConnectionTimeoutError) return new AiError("timeout", undefined, { cause: error });
  if (error instanceof RateLimitError) return new AiError("rate_limited", "HTTP 429", { cause: error });
  if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) {
    // A wrong or revoked key is a configuration problem, not something users can fix.
    return new AiError("not_configured", `HTTP ${error.status}: check OPENAI_API_KEY`, { cause: error });
  }
  if (error instanceof LengthFinishReasonError) {
    return new AiError("invalid_output", "answer cut off by max_output_tokens", { cause: error });
  }
  if (error instanceof ContentFilterFinishReasonError) {
    return new AiError("refused", "content filter", { cause: error });
  }
  if (error instanceof APIError) {
    return new AiError("provider_error", `HTTP ${error.status ?? "?"}`, { cause: error });
  }
  return new AiError("provider_error", error instanceof Error ? error.name : "unknown", { cause: error });
}

export type OpenAiModelOptions = {
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxOutputTokens: number;
  /** Retries for transient network errors, 429s and 5xx responses. */
  maxRetries?: number;
  /** Tests only: replaces the network call. */
  fetch?: typeof fetch;
};

class OpenAiStructuredModel implements StructuredModel {
  readonly #client: OpenAI;
  readonly #model: string;
  readonly #maxOutputTokens: number;

  constructor({ apiKey, model, timeoutMs, maxOutputTokens, maxRetries = 2, fetch }: OpenAiModelOptions) {
    this.#client = new OpenAI({ apiKey, timeout: timeoutMs, maxRetries, ...(fetch ? { fetch } : {}) });
    this.#model = model;
    this.#maxOutputTokens = maxOutputTokens;
  }

  async generate<Schema extends z.ZodType>(request: StructuredRequest<Schema>): Promise<z.infer<Schema>> {
    try {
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
    } catch (error) {
      throw toAiError(error);
    }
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
  if (!apiKey) throw new AiError("not_configured", "OPENAI_API_KEY is not set");
  cached ??= createOpenAiModel({ apiKey, model, timeoutMs, maxOutputTokens });
  return cached;
}
