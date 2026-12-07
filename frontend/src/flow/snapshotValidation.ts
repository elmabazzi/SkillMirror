import type { SnapshotAnswers, SnapshotGoal } from "../api/flow";

// The career snapshot's rules, with the same messages as the API (backend
// services/snapshots.ts and routes/student.ts). The API checks everything again.

export const MAX_INTERESTS = 2000;
export const MAX_WEEKLY_HOURS = 168;

export type SnapshotForm = {
  interests: string;
  goal: SnapshotGoal | null;
  /** As typed. */
  weeklyHours: string;
  /** Skill area id → rating (1–4). */
  ratings: Record<number, number>;
};

export const emptySnapshotForm = (): SnapshotForm => ({ interests: "", goal: null, weeklyHours: "", ratings: {} });

/** API field names: "interests", "goal", "weeklyHours", "ratings.<skillAreaId>". */
export type SnapshotErrors = Record<string, string>;

export const messages = {
  interestsMissing: "Tell us about your interests and motivations.",
  interestsTooLong: "Use at most 2,000 characters.",
  goalMissing: "Choose a goal.",
  hours: "Enter a whole number of hours from 0 to 168.",
  rating: (area: string) => `Choose a rating for ${area}.`,
} as const;

/** "6" → 6; anything that isn't a whole number from 0 to 168 → null. */
export function parseWeeklyHours(value: string): number | null {
  const text = value.trim();
  if (!/^\d{1,3}$/.test(text)) return null;
  const hours = Number(text);
  return hours <= MAX_WEEKLY_HOURS ? hours : null;
}

export function validateSnapshot(form: SnapshotForm, skillAreas: readonly { id: number; name: string }[]): SnapshotErrors {
  const errors: SnapshotErrors = {};
  const interests = form.interests.trim();
  if (!interests) errors.interests = messages.interestsMissing;
  else if (interests.length > MAX_INTERESTS) errors.interests = messages.interestsTooLong;
  if (!form.goal) errors.goal = messages.goalMissing;
  if (parseWeeklyHours(form.weeklyHours) === null) errors.weeklyHours = messages.hours;
  for (const area of skillAreas) {
    if (!form.ratings[area.id]) errors[`ratings.${area.id}`] = messages.rating(area.name);
  }
  return errors;
}

/** The exact request body. Call only after validateSnapshot() found nothing. Never includes a user id. */
export function toRequestBody(form: SnapshotForm, skillAreas: readonly { id: number }[]): SnapshotAnswers {
  return {
    interests: form.interests.trim(),
    goal: form.goal as SnapshotGoal,
    weeklyHours: parseWeeklyHours(form.weeklyHours) as number,
    ratings: skillAreas.map((area) => ({ skillAreaId: area.id, rating: form.ratings[area.id] as number })),
  };
}

/** The element an error links to (ErrorSummary) and focuses. Unknown fields → null. */
export function fieldIdFor(field: string): string | null {
  if (field === "interests") return "snapshot-interests";
  if (field === "goal") return "snapshot-goal-explore";
  if (field === "weeklyHours") return "snapshot-hours";
  const rating = /^ratings\.(\d+)$/.exec(field);
  if (rating) return `snapshot-rating-${rating[1]}-1`;
  return null;
}

/** The order errors are listed in: the page's order (interests, goal, hours, then skill areas). */
export function orderedErrors(errors: SnapshotErrors, skillAreas: readonly { id: number }[]): [string, string][] {
  const order = ["interests", "goal", "weeklyHours", ...skillAreas.map((a) => `ratings.${a.id}`)];
  const known = order.filter((f) => errors[f]).map((f) => [f, errors[f]!] as [string, string]);
  const rest = Object.entries(errors).filter(([f]) => !order.includes(f));
  return [...known, ...rest];
}
