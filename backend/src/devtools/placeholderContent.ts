// ============================================================================
//  DEVELOPMENT-ONLY PLACEHOLDER CONTENT — NOT REAL SKILLMIRROR CONTENT
// ============================================================================
// Used only by `npm run db:seed-dev` so the Flow 1 screens can be tried locally.
// The real S1–S3 briefs, level descriptors and starter files do not exist yet and
// are written by content authors (docs/business.md §2.3). Never ship this content.
//
// What comes from the documentation (not invented):
// - career path, the 8 skill areas and the 11 rubric criteria: rules-and-flows §5 and §6
// - the S1–S3 titles: rules-and-flows §7
// - which criteria the S2 rubric uses: rules-and-flows §5 (S2 column)
// - S2's written deliverables (bug notes, PR description): docs/flow-1.md step 5
// Everything else (summary, brief, level descriptors) is a visible placeholder. The starter
// link points at the real S2 starter ZIP that the website serves (content/s2-fix-it-in-production).

/** Every placeholder text starts with this label, so it is obvious in every screen. */
export const PLACEHOLDER = "PLACEHOLDER — not real content.";

export const CAREER_PATH_NAME = "Junior Frontend Developer";

/** Skill areas and their mapped criteria (rules-and-flows §6, names from §5). */
export const skillProfile = [
  { area: "HTML & semantics", criteria: [{ code: "HT-1", name: "Semantic HTML" }] },
  { area: "CSS & responsive layout", criteria: [{ code: "C-1", name: "CSS layout & responsiveness" }] },
  {
    area: "Accessibility",
    criteria: [
      { code: "A-1", name: "Accessible names, labels and contrast" },
      { code: "A-2", name: "Keyboard operability and visible focus" },
    ],
  },
  { area: "JavaScript & debugging", criteria: [{ code: "J-1", name: "JavaScript logic & debugging" }] },
  { area: "Working with data & UI states", criteria: [{ code: "S-1", name: "Async data & UI states (loading/empty/error)" }] },
  {
    area: "Code quality & working in existing code",
    criteria: [
      { code: "Q-1", name: "Code readability & structure" },
      { code: "Q-2", name: "Minimal, safe changes in an existing codebase" },
    ],
  },
  {
    area: "Professional communication",
    criteria: [
      { code: "W-1", name: "Written communication (PR description, bug notes, status update)" },
      { code: "W-2", name: "Handling ambiguity (stating assumptions, asking clarifying questions)" },
    ],
  },
  { area: "Delivering to requirements", criteria: [{ code: "F-1", name: "Meets acceptance criteria / functionality" }] },
] as const;

/** The three v1 simulations (rules-and-flows §7). */
export const simulationTitles = [
  { code: "S1", title: "Ship the Component" },
  { code: "S2", title: "Fix It in Production" },
  { code: "S3", title: "Wire Up the Feature" },
] as const;

/** S2's rubric: the ✅ cells of the S2 column in rules-and-flows §5. */
export const s2RubricCodes = ["F-1", "HT-1", "A-1", "A-2", "J-1", "Q-1", "Q-2", "W-1"] as const;

/** S2's written deliverables (docs/flow-1.md step 5: bug notes and a PR description). */
export const s2RequiredDeliverables = ["bug_notes", "pr_description"];

/**
 * The download link of version 1: the real S2 starter ZIP, served by the website from
 * frontend/public/starters/ (built by `content:pack-starter`). An outside link would
 * send students away from the site instead of downloading anything.
 */
export { s2StarterUrl as PLACEHOLDER_STARTER_URL } from "../content/s2FixItInProduction";

/** The link earlier seeds stored (a reserved example domain). `db:seed-dev` repairs it. */
export const OLD_PLACEHOLDER_STARTER_URL = "https://example.com/skillmirror-placeholder-starter";

export const s2Summary = `${PLACEHOLDER} Short overview of S2 "Fix It in Production". The real overview is still being written by the content team.`;

export const s2Brief = [
  PLACEHOLDER,
  "",
  "This stands in for the real S2 brief, which is still being written by the content team.",
  "The real brief will describe a fictional company and workplace scenario (BR-14), the ticket,",
  "the acceptance criteria, the starter files and a suggested time-box (there is no timer).",
  "",
  "For local development only: submit a ZIP of any small HTML/CSS/JavaScript project, plus",
  "bug notes and a pull request description.",
].join("\n");

const levelNames = ["Not yet demonstrated", "Developing", "Meets junior expectations", "Strong"] as const;

/** Visibly placeholder level descriptors for one criterion. */
export function placeholderLevelDescriptors(code: string) {
  const text = (level: number) => `${PLACEHOLDER} Level ${level} (${levelNames[level]}) descriptor for ${code}.`;
  return { notYetDemonstrated: text(0), developing: text(1), meets: text(2), strong: text(3) };
}

/** Values of the snapshot that dev:complete-snapshot creates. */
export const placeholderSnapshot = {
  interests: `${PLACEHOLDER} Created by dev:complete-snapshot for local development.`,
  goal: "explore" as const,
  weeklyHours: 5,
  /** Self-rating (1–4) given to every skill area. */
  rating: 2,
};
