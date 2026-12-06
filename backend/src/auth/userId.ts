import { toId } from "../http/ids";

// Better Auth returns user IDs as strings ("1"), while our tables use integer IDs.
// Same strict rules as every other ID (http/ids.ts).
export const toUserId: (value: unknown) => number | null = toId;
