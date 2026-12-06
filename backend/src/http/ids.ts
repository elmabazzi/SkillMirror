// Database IDs arrive as strings (URL parameters, form fields, Better Auth user IDs).
// Every conversion goes through toId, so a malformed ID can never reach a query.

const DECIMAL_ID = /^[1-9][0-9]{0,15}$/;

/** A positive safe integer from a number or a plain decimal string; otherwise null. */
export function toId(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === "string" && DECIMAL_ID.test(value)) {
    const id = Number(value);
    return Number.isSafeInteger(id) ? id : null;
  }
  return null;
}
