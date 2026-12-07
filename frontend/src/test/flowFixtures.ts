// TEST-ONLY fake API answers for the dashboard and simulation screens. The content is
// placeholder text, not real simulation content.
import type { FakeAnswer } from "./render";

export const completedStatus: FakeAnswer = { body: { status: "ok", completed: true, completedAt: "2026-12-07T10:00:00.000Z" } };

export const sim = (id: number, code: string, overrides: Record<string, unknown> = {}) => ({
  id,
  code,
  title: `TEST ${code} title`,
  available: false,
  maxAttempts: 3,
  attemptsUsed: 0,
  attemptsRemaining: 3,
  latestSubmission: null,
  ...overrides,
});

export const dashboard = (simulations: unknown[] = [sim(1, "S1"), sim(2, "S2", { available: true }), sim(3, "S3")]): FakeAnswer => ({
  body: { status: "ok", careerPath: { id: 1, name: "Junior Frontend Developer" }, snapshotCompleted: true, simulations },
});

export const testBrief = [
  "## Your role",
  "",
  "You are a **junior developer** at a TEST ONLY company.",
  "",
  "## Message from your team lead",
  "",
  "> TEST ONLY: please fix the `search` box.",
  "",
  "## Expected behaviour (acceptance criteria)",
  "",
  "1. **Search ignores case.**",
  "2. Accessibility:",
  "   - Labels are visible.",
  "",
  "- <img src=x onerror=alert(1)> stays text",
].join("\n");

export const overview = (published: { id: number; versionNumber: number } | null = { id: 20, versionNumber: 1 }): FakeAnswer => ({
  body: {
    status: "ok",
    simulation: {
      id: 2,
      code: "S2",
      title: "TEST Fix it",
      available: published !== null,
      publishedVersion: published ? { ...published, publishedAt: "2026-11-01T10:00:00.000Z", summary: "TEST published summary." } : null,
    },
  },
});

export const version = (id: number, versionNumber: number, status: string, summary = `TEST summary of version ${versionNumber}.`): FakeAnswer => ({
  body: {
    status: "ok",
    version: {
      id,
      simulationId: 2,
      versionNumber,
      status,
      publishedAt: status === "draft" ? null : "2026-11-01T10:00:00.000Z",
      summary,
      brief: testBrief,
      starterUrl: "/starters/test-starter.zip",
      requiredDeliverables: ["bug_notes", "pr_description"],
    },
  },
});

const levels = ["Not yet demonstrated", "Developing", "Meets junior expectations", "Strong"];
export const rubric = (versionId: number, codes = ["A-1", "F-1"]): FakeAnswer => ({
  body: {
    status: "ok",
    rubric: {
      versionId,
      levels: levels.map((label, level) => ({ level, label })),
      criteria: codes.map((code) => ({
        code,
        name: `TEST criterion ${code}`,
        skillArea: "TEST area",
        levels: levels.map((label, level) => ({ level, label, description: `TEST ${code} level ${level} description` })),
      })),
    },
  },
});

export const attempts = (used = 0, latest?: { status: string }): FakeAnswer => ({
  body: {
    status: "ok",
    maxAttempts: 3,
    attemptsUsed: used,
    attemptsRemaining: 3 - used,
    attempts: latest
      ? [{ submissionId: 5, attemptNumber: used, versionNumber: 1, submittedAt: "2026-12-07T10:00:00.000Z", evaluatedAt: null, status: latest.status }]
      : [],
  },
});

export const submissionDetails = (overrides: Record<string, unknown> = {}): FakeAnswer => ({
  body: {
    status: "ok",
    submission: {
      id: 5,
      status: "evaluating",
      error: null,
      attemptNumber: 1,
      simulation: { id: 2, code: "S2", title: "TEST Fix it" },
      version: { id: 20, versionNumber: 1 },
      submittedAt: "2026-12-07T10:00:00.000Z",
      evaluatedAt: null,
      code: { kind: "repository", repoUrl: "https://github.com/test-user/test-repo" },
      writtenDeliverables: { bug_notes: "TEST notes", pr_description: "TEST pr" },
      aiUseDeclaration: { used: false, description: null },
      ...overrides,
    },
  },
});

export const PLACEHOLDER_LABEL = "PLACEHOLDER — development evaluation, not real AI feedback.";
const criteria = ["A-1", "A-2", "F-1", "HT-1", "J-1", "Q-1", "Q-2", "W-1"];
const levelLabels = ["Not yet demonstrated", "Developing", "Meets junior expectations", "Strong"];

export const feedback = ({ placeholder = false, reported = [] as string[], attemptsUsed = 1 } = {}): FakeAnswer => ({
  body: {
    status: "ok",
    feedback: {
      submissionId: 5,
      label: "AI-assisted feedback — an estimate, not a grade",
      placeholder,
      placeholderLabel: placeholder ? PLACEHOLDER_LABEL : null,
      items: criteria.map((code, i) => ({
        feedbackItemId: 100 + i,
        criterionCode: code,
        criterionName: `TEST criterion ${code}`,
        skillArea: "TEST area",
        level: i % 4,
        levelLabel: levelLabels[i % 4],
        evidence: `${placeholder ? `${PLACEHOLDER_LABEL} ` : ""}TEST evidence for ${code}`,
        tryThis: `${placeholder ? `${PLACEHOLDER_LABEL} ` : ""}TEST try this for ${code}`,
        strongLooksLike: `TEST strong for ${code}`,
        reported: reported.includes(code),
      })),
      aiUseDeclaration: { used: true, description: "TEST explanation" },
      attemptsUsed,
      attemptsRemaining: 3 - attemptsUsed,
    },
  },
});
