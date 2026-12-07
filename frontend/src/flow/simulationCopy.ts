import type { IconName } from "../components/Icon";
import type { SubmissionStatus, VersionStatus } from "../api/flow";

// Wording shared by the dashboard and the simulation screens. Progress only: nothing here
// is a score, a total or a verdict (BR-4).

/** The latest submission's state, in words, with an icon so colour is never the only signal. */
export const submissionStatusText: Record<SubmissionStatus, { label: string; detail: string; icon: IconName }> = {
  evaluating: { label: "Feedback in progress", detail: "Your AI-assisted feedback is being prepared.", icon: "clock" },
  evaluation_failed: {
    label: "Feedback couldn't be prepared",
    detail: "This didn't use an extra attempt. You'll be able to try the evaluation again.",
    icon: "alert",
  },
  feedback_ready: { label: "Feedback ready", detail: "AI-assisted feedback: an estimate, not a grade.", icon: "feedback" },
};

/** Names of the written deliverables (the API's keys). Unknown keys are shown as they are. */
const deliverableNames: Record<string, string> = {
  bug_notes: "Bug notes",
  pr_description: "Pull request description",
};
export const deliverableName = (key: string) => deliverableNames[key] ?? key;

/** What each written deliverable should contain (as the S2 brief asks). */
const deliverableHints: Record<string, string> = {
  bug_notes:
    "For each problem: what the customer sees, the steps to reproduce it, the expected and actual result, the cause (file and function) and how you fixed it.",
  pr_description:
    "A short summary; what you changed and why; how you tested it (automated tests and by hand, including the keyboard); your assumptions and open questions; anything you noticed but didn't fix.",
};
export const deliverableHint = (key: string) => deliverableHints[key];

export const versionStatusLabel: Record<VersionStatus, string> = {
  draft: "Draft",
  published: "Published",
  retired: "Retired",
};

export const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });
export const formatDate = (iso: string | null) => (iso ? dateFormat.format(new Date(iso)) : null);
