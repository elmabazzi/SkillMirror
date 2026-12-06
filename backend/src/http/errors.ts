import type { ErrorRequestHandler, RequestHandler } from "express";
import { AiError } from "../ai/errors";

// One error shape for every API response: { status: "error", code, message, errors? }.
// Messages are written for students; internal details (library, provider or SQL text,
// stack traces) are only ever logged on the server.

export type FieldError = { field: string; message: string };

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly publicMessage: string;
  readonly fieldErrors?: FieldError[];
  readonly headers?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    publicMessage: string,
    options: { fieldErrors?: FieldError[]; headers?: Record<string, string>; cause?: unknown } = {},
  ) {
    super(`${code}: ${publicMessage}`, { cause: options.cause });
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.publicMessage = publicMessage;
    this.fieldErrors = options.fieldErrors;
    this.headers = options.headers;
  }
}

export const unauthorized = () => new ApiError(401, "unauthorized", "Please sign in to continue.");
export const forbidden = () => new ApiError(403, "forbidden", "You don't have access to this.");

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ status: "error", code: "not_found", message: "Not found" });
};

type Logger = (message: string, error: unknown) => void;

export function createErrorHandler(log: Logger = (message, error) => console.error(message, error)): ErrorRequestHandler {
  return (error, _req, res, _next) => {
    if (error instanceof ApiError) {
      if (error.headers) res.set(error.headers);
      res.status(error.status).json({
        status: "error",
        code: error.code,
        message: error.publicMessage,
        ...(error.fieldErrors ? { errors: error.fieldErrors } : {}),
      });
      return;
    }
    if (error instanceof AiError) {
      res.status(503).json(error.toSafeJson());
      return;
    }
    // express.json(): malformed JSON or a body over the size limit.
    const type = (error as { type?: unknown }).type;
    if (type === "entity.parse.failed") {
      res.status(400).json({ status: "error", code: "invalid_json", message: "The request body is not valid JSON." });
      return;
    }
    if (type === "entity.too.large") {
      res.status(413).json({ status: "error", code: "payload_too_large", message: "The request is too large." });
      return;
    }
    log("Unhandled API error:", error);
    res.status(500).json({ status: "error", code: "internal_error", message: "Something went wrong. Please try again." });
  };
}
