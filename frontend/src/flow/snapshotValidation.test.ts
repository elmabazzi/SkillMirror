import { describe, expect, test } from "vitest";
import {
  emptySnapshotForm,
  fieldIdFor,
  messages,
  orderedErrors,
  parseWeeklyHours,
  type SnapshotForm,
  toRequestBody,
  validateSnapshot,
} from "./snapshotValidation";

const areas = [
  { id: 11, name: "HTML & semantics" },
  { id: 12, name: "Accessibility" },
];

const valid = (patch: Partial<SnapshotForm> = {}): SnapshotForm => ({
  interests: "  I like building forms that work for everyone.  ",
  goal: "internship",
  weeklyHours: "6",
  ratings: { 11: 2, 12: 4 },
  ...patch,
});

describe("validateSnapshot: the same rules and messages as the API", () => {
  test("a complete form has no errors", () => {
    expect(validateSnapshot(valid(), areas)).toEqual({});
  });

  test("an empty form reports every field, each skill area by name", () => {
    expect(validateSnapshot(emptySnapshotForm(), areas)).toEqual({
      interests: "Tell us about your interests and motivations.",
      goal: "Choose a goal.",
      weeklyHours: "Enter a whole number of hours from 0 to 168.",
      "ratings.11": "Choose a rating for HTML & semantics.",
      "ratings.12": "Choose a rating for Accessibility.",
    });
  });

  test.each([
    ["blank", "   \n  ", messages.interestsMissing],
    ["2,001 characters", "x".repeat(2001), messages.interestsTooLong],
  ])("interests %s", (_label, interests, message) => {
    expect(validateSnapshot(valid({ interests }), areas)).toEqual({ interests: message });
  });

  test("interests of exactly 2,000 characters (after trimming) are fine", () => {
    expect(validateSnapshot(valid({ interests: ` ${"x".repeat(2000)} ` }), areas)).toEqual({});
  });

  test.each(["-1", "2.5", "abc", "169", "", " ", "1e2", "0x10"])("weekly hours %j are refused", (weeklyHours) => {
    expect(validateSnapshot(valid({ weeklyHours }), areas)).toEqual({ weeklyHours: messages.hours });
  });

  test.each([
    ["0", 0],
    ["168", 168],
    [" 12 ", 12],
  ])("weekly hours %j are accepted as %d", (text, hours) => {
    expect(parseWeeklyHours(text)).toBe(hours);
    expect(validateSnapshot(valid({ weeklyHours: text }), areas)).toEqual({});
  });

  test("one unrated skill area is named", () => {
    expect(validateSnapshot(valid({ ratings: { 11: 3 } }), areas)).toEqual({ "ratings.12": "Choose a rating for Accessibility." });
  });
});

describe("toRequestBody", () => {
  test("builds exactly the API body: trimmed text, numbers, one rating per area in order, no user id", () => {
    const body = toRequestBody(valid(), areas);
    expect(body).toEqual({
      interests: "I like building forms that work for everyone.",
      goal: "internship",
      weeklyHours: 6,
      ratings: [
        { skillAreaId: 11, rating: 2 },
        { skillAreaId: 12, rating: 4 },
      ],
    });
    expect(Object.keys(body).sort()).toEqual(["goal", "interests", "ratings", "weeklyHours"]);
  });
});

describe("fieldIdFor and orderedErrors", () => {
  test("maps API field names to the elements errors link to", () => {
    expect(fieldIdFor("interests")).toBe("snapshot-interests");
    expect(fieldIdFor("goal")).toBe("snapshot-goal-explore");
    expect(fieldIdFor("weeklyHours")).toBe("snapshot-hours");
    expect(fieldIdFor("ratings.12")).toBe("snapshot-rating-12-1");
    expect(fieldIdFor("userId")).toBeNull();
    expect(fieldIdFor("ratings")).toBeNull();
  });

  test("lists errors in page order", () => {
    const ordered = orderedErrors({ "ratings.12": "b", weeklyHours: "h", interests: "i", "ratings.11": "a" }, areas);
    expect(ordered.map(([field]) => field)).toEqual(["interests", "weeklyHours", "ratings.11", "ratings.12"]);
  });
});
