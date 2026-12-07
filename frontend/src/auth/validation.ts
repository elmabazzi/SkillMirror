import { ApiError } from "../api/client";

// Checks before a form is sent. They match the API's own rules (backend routes/auth.ts)
// so students see the same messages either way; the API still checks everything.

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

// Deliberately simple: something@something.something, no spaces. The API decides.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function emailError(value: string): string | undefined {
  const email = value.trim();
  if (!email) return "Enter your email address.";
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) return "Enter a valid email address, like name@example.com.";
  return undefined;
}

export function newPasswordError(value: string): string | undefined {
  if (!value) return "Enter a password.";
  if (value.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (value.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  return undefined;
}

export type FieldErrors<F extends string> = Partial<Record<F, string>>;

/** Drops the fields without a problem. */
export function compactErrors<F extends string>(errors: Record<F, string | undefined>): FieldErrors<F> {
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => message)) as FieldErrors<F>;
}

/**
 * Splits a failed request into field errors (shown next to each field) and one message
 * for the whole form. Only the API's own student-facing messages are shown.
 */
export function readSubmitError<F extends string>(
  error: unknown,
  fields: readonly F[],
): { fieldErrors: FieldErrors<F>; message?: string } {
  if (!(error instanceof ApiError)) return { fieldErrors: {}, message: "Something went wrong. Please try again." };

  // The email can't be used for a new account: show it next to the email field.
  if (error.code === "email_unavailable" && (fields as readonly string[]).includes("email")) {
    return { fieldErrors: { email: error.message } as FieldErrors<F> };
  }

  const fieldErrors: FieldErrors<F> = {};
  const other: string[] = [];
  for (const { field, message } of error.fieldErrors) {
    if ((fields as readonly string[]).includes(field)) fieldErrors[field as F] ??= message;
    else other.push(message);
  }
  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  const message = other[0] ?? (hasFieldErrors ? undefined : error.message);
  return { fieldErrors, message };
}
