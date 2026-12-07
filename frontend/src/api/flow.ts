import { apiRequest } from "./client";

// Flow 1 endpoints (docs/flow-1.md). Each wraps one API call; the server checks the
// session, the role and BR-1 on every request. Types mirror the API's answers.

export type SnapshotGoal = "explore" | "internship" | "first_job";

export type SnapshotStatus = { completed: boolean; completedAt: string | null };

export type SnapshotQuestions = {
  careerPath: { id: number; name: string } | null;
  /** Every skill area of the path, in the API's order: each needs exactly one rating. */
  skillAreas: { id: number; name: string }[];
  goals: SnapshotGoal[];
  completed: boolean;
};

export type SnapshotAnswers = {
  interests: string;
  goal: SnapshotGoal;
  weeklyHours: number;
  ratings: { skillAreaId: number; rating: number }[];
};

/** GET /api/snapshots/status: has this student completed the career snapshot (BR-1)? */
export async function getSnapshotStatus(signal?: AbortSignal): Promise<SnapshotStatus> {
  const { completed, completedAt } = await apiRequest<SnapshotStatus>("GET", "/api/snapshots/status", { signal });
  return { completed, completedAt };
}

/** GET /api/snapshots/questions: the skill areas and goals the snapshot form needs. */
export async function getSnapshotQuestions(signal?: AbortSignal): Promise<SnapshotQuestions> {
  const { careerPath, skillAreas, goals, completed } = await apiRequest<SnapshotQuestions>("GET", "/api/snapshots/questions", { signal });
  return { careerPath, skillAreas, goals, completed };
}

/** POST /api/snapshots: saves the snapshot and every rating in one go (or nothing). */
export async function completeSnapshot(answers: SnapshotAnswers): Promise<{ completed: true; completedAt: string }> {
  const { completed, completedAt } = await apiRequest<{ completed: true; completedAt: string }>("POST", "/api/snapshots", { body: answers });
  return { completed, completedAt };
}

// ---------------------------------------------------------------------------------------
// Dashboard and simulations. Progress only: the API returns no totals, scores or verdicts
// (BR-4), and these types have no place for them.

export type SubmissionStatus = "evaluating" | "evaluation_failed" | "feedback_ready";

export type DashboardSimulation = {
  id: number;
  code: string;
  title: string;
  /** True when the simulation has a published version a student can start. */
  available: boolean;
  maxAttempts: number;
  attemptsUsed: number;
  attemptsRemaining: number;
  latestSubmission: { id: number; attemptNumber: number; status: SubmissionStatus } | null;
};

export type Dashboard = {
  careerPath: { id: number; name: string } | null;
  snapshotCompleted: boolean;
  simulations: DashboardSimulation[];
};

/** GET /api/dashboard (students only). */
export async function getDashboard(signal?: AbortSignal): Promise<Dashboard> {
  const { careerPath, snapshotCompleted, simulations } = await apiRequest<Dashboard>("GET", "/api/dashboard", { signal });
  return { careerPath, snapshotCompleted, simulations };
}

export type SimulationOverview = {
  id: number;
  code: string;
  title: string;
  available: boolean;
  publishedVersion: { id: number; versionNumber: number; publishedAt: string | null; summary: string } | null;
};

/** GET /api/simulations/:id (students and staff): only ever points at the published version. */
export async function getSimulation(simulationId: number, signal?: AbortSignal): Promise<SimulationOverview> {
  const { simulation } = await apiRequest<{ simulation: SimulationOverview }>("GET", `/api/simulations/${simulationId}`, { signal });
  return simulation;
}

export type VersionStatus = "draft" | "published" | "retired";

export type SimulationVersion = {
  id: number;
  simulationId: number;
  versionNumber: number;
  status: VersionStatus;
  publishedAt: string | null;
  summary: string;
  /** The task brief, in a small Markdown subset (see components/BriefContent). */
  brief: string;
  starterUrl: string;
  requiredDeliverables: string[];
};

/**
 * GET /api/simulations/:id/versions/:versionId. A student may read only the published
 * version (or one they submitted to); staff may read any version (test mode).
 */
export async function getVersion(simulationId: number, versionId: number, signal?: AbortSignal): Promise<SimulationVersion> {
  const { version } = await apiRequest<{ version: SimulationVersion }>("GET", `/api/simulations/${simulationId}/versions/${versionId}`, { signal });
  return version;
}

export type RubricLevel = { level: number; label: string; description: string };
export type Rubric = {
  versionId: number;
  levels: { level: number; label: string }[];
  criteria: { code: string; name: string; skillArea: string; levels: RubricLevel[] }[];
};

/** GET /api/simulations/:id/versions/:versionId/rubric: the exact version's rubric (BR-3). */
export async function getRubric(simulationId: number, versionId: number, signal?: AbortSignal): Promise<Rubric> {
  const { rubric } = await apiRequest<{ rubric: Rubric }>("GET", `/api/simulations/${simulationId}/versions/${versionId}/rubric`, { signal });
  return rubric;
}

export type Attempts = {
  maxAttempts: number;
  attemptsUsed: number;
  attemptsRemaining: number;
  attempts: { submissionId: number; attemptNumber: number; versionNumber: number; submittedAt: string; evaluatedAt: string | null; status: SubmissionStatus }[];
};

/** GET /api/simulations/:id/attempts (students only): the student's own attempts. */
export async function getAttempts(simulationId: number, signal?: AbortSignal): Promise<Attempts> {
  const { maxAttempts, attemptsUsed, attemptsRemaining, attempts } = await apiRequest<Attempts>("GET", `/api/simulations/${simulationId}/attempts`, { signal });
  return { maxAttempts, attemptsUsed, attemptsRemaining, attempts };
}

export type VersionSummary = { id: number; versionNumber: number; status: VersionStatus; publishedAt: string | null; approved: boolean };

/** GET /api/simulations/:id/versions: STAFF ONLY (test mode). Students get 403. */
export async function listVersions(simulationId: number, signal?: AbortSignal): Promise<VersionSummary[]> {
  const { versions } = await apiRequest<{ versions: VersionSummary[] }>("GET", `/api/simulations/${simulationId}/versions`, { signal });
  return versions;
}

export type SimulationListItem = { id: number; code: string; title: string; available: boolean; publishedVersion: { id: number; versionNumber: number } | null };

/** GET /api/simulations (students and staff). */
export async function listSimulations(signal?: AbortSignal): Promise<SimulationListItem[]> {
  const { simulations } = await apiRequest<{ simulations: SimulationListItem[] }>("GET", "/api/simulations", { signal });
  return simulations;
}

export type FeedbackItem = {
  feedbackItemId: number;
  criterionCode: string;
  criterionName: string;
  skillArea: string;
  level: number;
  levelLabel: string;
  evidence: string;
  tryThis: string;
  strongLooksLike: string;
  /** The student reported this item and a person hasn't reviewed it yet. */
  reported: boolean;
};

/** GET /api/submissions/:id/feedback. `placeholder` is true for development-only placeholder feedback. */
export type Feedback = {
  submissionId: number;
  /** "AI-assisted feedback — an estimate, not a grade" (BR-4). */
  label: string;
  placeholder: boolean;
  placeholderLabel: string | null;
  items: FeedbackItem[];
  aiUseDeclaration: { used: boolean; description: string | null };
  attemptsUsed: number;
  attemptsRemaining: number;
};

// ---------------------------------------------------------------------------------------
// Submissions (flow-1 steps 5–9). Students only, and only their own: another student's
// submission answers 404.

/** POST /api/simulations/:id/submissions (multipart). 202: stored, evaluation started. */
export async function createSubmission(simulationId: number, form: FormData): Promise<{ submissionId: number; attemptNumber: number }> {
  const { submissionId, attemptNumber } = await apiRequest<{ submissionId: number; attemptNumber: number }>(
    "POST",
    `/api/simulations/${simulationId}/submissions`,
    { form },
  );
  return { submissionId, attemptNumber };
}

export type SubmissionDetails = {
  id: number;
  status: SubmissionStatus;
  /** Why the last evaluation failed (student-facing), when status is evaluation_failed. */
  error: { code: string; message: string } | null;
  attemptNumber: number;
  simulation: { id: number; code: string; title: string };
  version: { id: number; versionNumber: number };
  submittedAt: string;
  evaluatedAt: string | null;
  code: { kind: "repository"; repoUrl: string } | { kind: "zip" };
  writtenDeliverables: Record<string, string>;
  aiUseDeclaration: { used: boolean; description: string | null };
};

/** GET /api/submissions/:id: the submission and its evaluation status. */
export async function getSubmission(submissionId: number, signal?: AbortSignal): Promise<SubmissionDetails> {
  const { submission } = await apiRequest<{ submission: SubmissionDetails }>("GET", `/api/submissions/${submissionId}`, { signal });
  return submission;
}

/** POST /api/submissions/:id/evaluate: tries a failed evaluation again (never a new attempt). */
export async function retryEvaluation(submissionId: number): Promise<void> {
  await apiRequest("POST", `/api/submissions/${submissionId}/evaluate`);
}

/** GET /api/submissions/:id/feedback. 409 feedback_not_ready until the evaluation is done. */
export async function getFeedback(submissionId: number, signal?: AbortSignal): Promise<Feedback> {
  const { feedback } = await apiRequest<{ feedback: Feedback }>("GET", `/api/submissions/${submissionId}/feedback`, { signal });
  return feedback;
}

/** POST /api/feedback/:itemId/report: a person will review this feedback item (BR-6). */
export async function reportFeedbackItem(feedbackItemId: number): Promise<{ alreadyReported: boolean }> {
  const { alreadyReported } = await apiRequest<{ alreadyReported: boolean }>("POST", `/api/feedback/${feedbackItemId}/report`);
  return { alreadyReported };
}
