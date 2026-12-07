import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { completedStatus, submissionDetails } from "../test/flowFixtures";
import { admin, apiError, author, fakeApi, renderAt, signedInAs, student } from "../test/render";
import { POLL_MS } from "./SubmissionStatusPage";

// The status page shows only what GET /api/submissions/:id confirms, asks again while the
// evaluation runs, and offers the retry (no new attempt) when it failed.

const me = { "GET /api/auth/me": signedInAs(student), "GET /api/snapshots/status": completedStatus };

afterEach(() => {
  vi.useRealTimers();
});

describe("submission status", () => {
  test("evaluating: received and checked are done, evaluation in progress, no feedback link, nothing invented", async () => {
    fakeApi({ ...me, "GET /api/submissions/5": submissionDetails() });
    renderAt("/submissions/5");
    expect(await screen.findByRole("heading", { level: 1, name: "Your work is being evaluated" })).toBeInTheDocument();
    const list = screen.getByRole("region", { name: "Progress" }).querySelector("ol")!;
    const items = within(list).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector("strong")!.textContent)).toEqual([
      "Submission received: Done",
      "Automatic checks passed: Done",
      "AI-assisted evaluation: In progress",
      "Feedback ready: Waiting",
    ]);
    expect(screen.getByRole("main")).not.toHaveTextContent(/%/);
    expect(screen.queryByRole("link", { name: "View your feedback" })).toBeNull();
    expect(screen.getByRole("link", { name: "Back to your dashboard" })).toHaveAttribute("href", "/dashboard");
    expect(screen.getByRole("region", { name: "What you submitted" })).toHaveTextContent("https://github.com/test-user/test-repo");
  });

  test("it asks again while evaluating, and shows the feedback link once the API says it's ready", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = fakeApi({
      ...me,
      "GET /api/submissions/5": ({ call }) => (call < 3 ? submissionDetails() : submissionDetails({ status: "feedback_ready", evaluatedAt: "2026-12-07T10:01:00.000Z" })),
    });
    renderAt("/submissions/5");
    await screen.findByRole("heading", { level: 1, name: "Your work is being evaluated" });
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(api.callsTo("GET /api/submissions/5")).toHaveLength(2);
    expect(screen.queryByRole("link", { name: "View your feedback" })).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(await screen.findByRole("heading", { level: 1, name: "Your feedback is ready" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View your feedback" })).toHaveAttribute("href", "/submissions/5/feedback");
    // Done: no more requests.
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS * 3));
    expect(api.callsTo("GET /api/submissions/5")).toHaveLength(3);
  });

  test("failed: the API's reason, 'no new attempt', and the retry starts the evaluation again", async () => {
    const api = fakeApi({
      ...me,
      "GET /api/submissions/5": ({ call }) =>
        call === 1 ? submissionDetails({ status: "evaluation_failed", error: { code: "ai_unavailable", message: "TEST: feedback is unavailable right now." } }) : submissionDetails(),
      "POST /api/submissions/5/evaluate": { status: 202, body: { status: "ok", submissionStatus: "evaluating" } },
    });
    renderAt("/submissions/5");
    expect(await screen.findByRole("heading", { level: 1, name: "The evaluation didn't finish" })).toBeInTheDocument();
    expect(screen.getByText("TEST: feedback is unavailable right now.")).toBeInTheDocument();
    expect(screen.getByText("This didn't use another attempt.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try the evaluation again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Your work is being evaluated" })).toBeInTheDocument();
    expect(api.callsTo("POST /api/submissions/5/evaluate")).toHaveLength(1);
  });

  test("a refused retry shows the API's message", async () => {
    fakeApi({
      ...me,
      "GET /api/submissions/5": submissionDetails({ status: "evaluation_failed" }),
      "POST /api/submissions/5/evaluate": apiError(429, "rate_limited", "Too many attempts. Please wait a few minutes and try again."),
    });
    renderAt("/submissions/5");
    await userEvent.click(await screen.findByRole("button", { name: "Try the evaluation again" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many attempts. Please wait a few minutes and try again.");
  });

  test("a load error → the API's message and 'Try again'; another student's submission is 'not found'", async () => {
    fakeApi({
      ...me,
      "GET /api/submissions/5": ({ call }) => (call === 1 ? apiError(404, "not_found", "We couldn't find that.") : submissionDetails()),
    });
    renderAt("/submissions/5");
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't find that.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Your work is being evaluated" })).toBeInTheDocument();
  });

  test.each([author, admin])("staff ($role) can't open a submission", async (user) => {
    const api = fakeApi({ "GET /api/auth/me": signedInAs(user) });
    renderAt("/submissions/5");
    expect(await screen.findByRole("heading", { name: "This area is for students" })).toBeInTheDocument();
    expect(api.callsTo("GET /api/submissions/5")).toHaveLength(0);
  });

  test("the feedback page of an unevaluated submission sends the student to the status page", async () => {
    fakeApi({
      ...me,
      "GET /api/submissions/5": submissionDetails(),
      "GET /api/submissions/5/feedback": apiError(409, "feedback_not_ready", "Feedback for this submission isn't ready yet."),
    });
    renderAt("/submissions/5/feedback");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/submissions\/5$/));
    expect(await screen.findByRole("heading", { level: 1, name: "Your work is being evaluated" })).toBeInTheDocument();
  });
});
