// The only place that talks to the SkillMirror API.
//
// Requests go to /api on the website's own origin (in development Vite forwards them
// to the API on :3000). The session lives in an HttpOnly cookie that the browser sends
// by itself: JavaScript never reads or stores it, and the frontend holds no secrets.

export type FieldError = { field: string; message: string };

/** Every failed request becomes an ApiError with a message written for students. */
export class ApiError extends Error {
  /** HTTP status; 0 when the API could not be reached. */
  readonly status: number;
  /** The API's error code, e.g. "invalid_credentials" or "validation_failed". */
  readonly code: string;
  /** Per-field problems (422 validation_failed). */
  readonly fieldErrors: FieldError[];

  constructor(status: number, code: string, message: string, fieldErrors: FieldError[] = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

const UNREACHABLE = "We couldn't reach SkillMirror. Check your connection and try again.";
const UNAVAILABLE = "SkillMirror isn't available right now. Please try again in a moment.";
const UNEXPECTED = "Something went wrong. Please try again.";

let unauthorizedListener: (() => void) | null = null;

/** Called when a request answers 401: the session has ended (expired or signed out elsewhere). */
export function setUnauthorizedListener(listener: (() => void) | null) {
  unauthorizedListener = listener;
}

type RequestOptions = {
  /** Sent as JSON. */
  body?: unknown;
  /**
   * Sent as multipart/form-data (file uploads). The browser sets the Content-Type with
   * its boundary, so no Content-Type header is set here. Not together with `body`.
   */
  form?: FormData;
  signal?: AbortSignal;
  /** A 401 is a normal answer here (session check, wrong password): don't report a lost session. */
  allowUnauthorized?: boolean;
};

export async function apiRequest<T>(method: "GET" | "POST", path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const body = options.form ?? (options.body === undefined ? undefined : JSON.stringify(options.body));

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body,
      credentials: "same-origin",
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error; // the caller cancelled; not a network problem
    throw new ApiError(0, "network_error", UNREACHABLE);
  }

  const data = await readJson(response);
  if (response.ok) return data as T;

  if (response.status === 401 && !options.allowUnauthorized) unauthorizedListener?.();
  throw toApiError(response.status, data);
}

async function readJson(response: Response): Promise<unknown> {
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) return undefined;
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

/** The API's error shape: { status: "error", code, message, errors? } (backend http/errors.ts). */
function toApiError(status: number, data: unknown): ApiError {
  if (isErrorBody(data)) {
    const fieldErrors = Array.isArray(data.errors) ? data.errors.filter(isFieldError) : [];
    return new ApiError(status, data.code, data.message, fieldErrors);
  }
  // No JSON error body: the API is down or a proxy answered (e.g. 502 while the API restarts).
  if (status >= 500) return new ApiError(status, "unavailable", UNAVAILABLE);
  return new ApiError(status, "unexpected", UNEXPECTED);
}

function isErrorBody(data: unknown): data is { code: string; message: string; errors?: unknown } {
  if (typeof data !== "object" || data === null) return false;
  const { code, message } = data as Record<string, unknown>;
  return typeof code === "string" && typeof message === "string" && message.length > 0;
}

function isFieldError(value: unknown): value is FieldError {
  if (typeof value !== "object" || value === null) return false;
  const { field, message } = value as Record<string, unknown>;
  return typeof field === "string" && typeof message === "string";
}
