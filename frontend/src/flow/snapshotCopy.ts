import type { ChoiceOption } from "../components/FormFields";
import type { SnapshotGoal } from "../api/flow";

// The career snapshot's wording in one place (Journey 1, brand voice §7: honest,
// encouraging, clear). It is a self-perception, not an assessment: nothing is scored.

export const snapshotCopy = {
  pageTitle: "Career snapshot",
  eyebrow: "Career snapshot · about 10 minutes",
  title: "Where are you starting from?",
  lead: "A short reflection on your interests, your goal and how you see your skills today. It's your own view, not a test: nothing here is scored. Later, it's the starting point your simulation feedback is compared with.",
  before: {
    title: "Before you start",
    once: "You complete the snapshot once, so take your time.",
    next: "Next, you'll try a realistic task and get AI-assisted, rubric-based feedback: an estimate, not a grade.",
  },
  interests: {
    title: "What draws you to frontend development?",
    hint: "Your interests and motivations, in your own words.",
  },
  goal: { title: "What's your goal right now?" },
  hours: {
    title: "How much time can you give it each week?",
    hint: "A rough estimate is fine. Whole hours from 0 to 168.",
    suffix: "hours a week",
  },
  ratings: {
    title: "How would you rate yourself today?",
    hint: "There are no right answers. Your honest view helps you see your gaps later.",
    questionPrefix: "How would you rate yourself in",
  },
  progressTitle: "Your progress",
  submit: "Save my snapshot",
  submitBusy: "Saving your snapshot…",
  errorTitle: "Your snapshot wasn't saved",
  saved: "Your career snapshot is saved. This is your starting point.",
} as const;

/** The 1–4 self-rating scale, lowest first. */
export const ratingLabels = ["Just starting", "Some practice", "Comfortable", "Confident"] as const;

export const goalOptions: readonly ChoiceOption<SnapshotGoal>[] = [
  { value: "explore", title: "Explore the role", description: "See whether frontend development suits you." },
  { value: "internship", title: "Prepare for an internship", description: "Practise the kind of work an internship involves." },
  { value: "first_job", title: "Prepare for my first job", description: "Get ready for a junior frontend role." },
];
