import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { completedStatus, dashboard, sim } from "../test/flowFixtures";
import { admin, apiError, author, fakeApi, renderAt, signedInAs, signedOut, student } from "../test/render";

// The student dashboard: data straight from GET /api/dashboard, and every page state.

function setup(dash = dashboard()) {
  const api = fakeApi({
    "GET /api/auth/me": signedInAs(student),
    "GET /api/snapshots/status": completedStatus,
    "GET /api/dashboard": dash,
  });
  renderAt("/dashboard");
  return api;
}

const card = (code: string) => screen.getByRole("listitem", { name: new RegExp(`${code}: TEST ${code} title`) });

describe("student dashboard", () => {
  test("a personal welcome, the career path, the snapshot date and S2 as the current simulation", async () => {
    setup();
    expect(await screen.findByRole("heading", { level: 1, name: "Welcome back" })).toBeInTheDocument();
    expect(screen.getByText("student@example.test", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText(/Your dashboard · Junior Frontend Developer/)).toBeInTheDocument();
    expect(screen.getByText("Completed on 7 December 2026")).toBeInTheDocument();
    expect(screen.getByText("Now: S2 · TEST S2 title")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Open S2$/ })).toHaveAttribute("href", "/simulations/2");
  });

  test("S1, S2 and S3 cards show their real availability; only available ones link anywhere", async () => {
    setup();
    await screen.findByRole("heading", { level: 1, name: "Welcome back" });
    for (const code of ["S1", "S3"]) {
      const c = card(code);
      expect(c).toHaveTextContent("Not available yet");
      expect(within(c).queryByRole("link")).toBeNull();
      expect(c).not.toHaveTextContent("Attempts remaining");
    }
    const s2 = card("S2");
    expect(s2).toHaveTextContent("Available · current");
    expect(within(s2).getByText("Attempts used").nextElementSibling).toHaveTextContent("0 of 3");
    expect(within(s2).getByText("Attempts remaining").nextElementSibling).toHaveTextContent("3");
    expect(s2).toHaveTextContent("No submissions yet.");
    expect(within(s2).getByRole("link", { name: "Open S2: TEST S2 title" })).toHaveAttribute("href", "/simulations/2");
  });

  test("attempts used and the latest submission's state come from the API, in words", async () => {
    setup(
      dashboard([
        sim(1, "S1"),
        sim(2, "S2", { available: true, attemptsUsed: 2, attemptsRemaining: 1, latestSubmission: { id: 9, attemptNumber: 2, status: "feedback_ready" } }),
        sim(3, "S3"),
      ]),
    );
    await screen.findByRole("heading", { level: 1, name: "Welcome back" });
    const s2 = card("S2");
    expect(within(s2).getByText("Attempts used").nextElementSibling).toHaveTextContent("2 of 3");
    expect(within(s2).getByText("Attempts remaining").nextElementSibling).toHaveTextContent("1");
    expect(s2).toHaveTextContent("Attempt 2: Feedback ready");
    expect(s2).toHaveTextContent("an estimate, not a grade");
    expect(screen.getByText("2 of 3 attempts used")).toBeInTheDocument();
    // No scores, totals or verdicts anywhere (BR-4).
    expect(screen.getByRole("main")).not.toHaveTextContent(/score|%|pass|fail|job-ready/i);
  });

  test("evaluating and failed evaluations are shown as text", async () => {
    setup(
      dashboard([
        sim(1, "S1", { available: true, attemptsUsed: 1, attemptsRemaining: 2, latestSubmission: { id: 1, attemptNumber: 1, status: "evaluating" } }),
        sim(2, "S2", { available: true, attemptsUsed: 1, attemptsRemaining: 2, latestSubmission: { id: 2, attemptNumber: 1, status: "evaluation_failed" } }),
      ]),
    );
    await screen.findByRole("heading", { level: 1, name: "Welcome back" });
    expect(card("S1")).toHaveTextContent("Attempt 1: Feedback in progress");
    expect(card("S2")).toHaveTextContent("Attempt 1: Feedback couldn't be prepared");
  });

  test("with every attempt used, no simulation is 'current'", async () => {
    setup(dashboard([sim(2, "S2", { available: true, attemptsUsed: 3, attemptsRemaining: 0 })]));
    await screen.findByRole("heading", { level: 1, name: "Welcome back" });
    expect(screen.getByText("No simulation is open to you right now.")).toBeInTheDocument();
    expect(card("S2")).toHaveTextContent(/^.*Available(?! · current)/);
    expect(within(card("S2")).getByRole("link", { name: "View S2: TEST S2 title" })).toBeInTheDocument();
  });

  test("empty: no career path or no simulations → a calm message, no cards", async () => {
    setup({ body: { status: "ok", careerPath: null, snapshotCompleted: true, simulations: [] } });
    expect(await screen.findByRole("heading", { name: "Nothing to start yet" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Open/ })).toBeNull();
  });

  test("loading, then an error with the API's message, then 'Try again' works", async () => {
    const api = fakeApi({
      "GET /api/auth/me": signedInAs(student),
      "GET /api/snapshots/status": completedStatus,
      "GET /api/dashboard": ({ call }) => (call === 1 ? apiError(500, "internal_error", "Something went wrong. Please try again.") : dashboard()),
    });
    renderAt("/dashboard");
    expect(await screen.findByText("Loading your dashboard…")).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Welcome back" })).toBeInTheDocument();
    expect(api.callsTo("GET /api/dashboard")).toHaveLength(2);
  });
});

describe("dashboard access", () => {
  test("signed out → sign-in, coming back to the dashboard", async () => {
    fakeApi({ "GET /api/auth/me": signedOut });
    renderAt("/dashboard");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/sign-in?next=%2Fdashboard"));
  });

  test("without a snapshot → /snapshot (BR-1); the dashboard is never requested", async () => {
    const api = fakeApi({
      "GET /api/auth/me": signedInAs(student),
      "GET /api/snapshots/status": { body: { status: "ok", completed: false, completedAt: null } },
      "GET /api/snapshots/questions": { body: { status: "ok", careerPath: null, skillAreas: [], goals: [], completed: false } },
    });
    renderAt("/dashboard");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/snapshot$/));
    expect(api.callsTo("GET /api/dashboard")).toHaveLength(0);
  });

  test.each([author, admin])("staff ($role) see 'This area is for students'", async (user) => {
    const api = fakeApi({ "GET /api/auth/me": signedInAs(user) });
    renderAt("/dashboard");
    expect(await screen.findByRole("heading", { name: "This area is for students" })).toBeInTheDocument();
    expect(api.callsTo("GET /api/dashboard")).toHaveLength(0);
  });
});

describe("dashboard links into the journey", () => {
  test("a ready submission links to its feedback; one in progress to its status", async () => {
    fakeApi({
      "GET /api/auth/me": signedInAs(student),
      "GET /api/snapshots/status": completedStatus,
      "GET /api/dashboard": dashboard([
        sim(1, "S1", { available: true, attemptsUsed: 1, attemptsRemaining: 2, latestSubmission: { id: 7, attemptNumber: 1, status: "evaluating" } }),
        sim(2, "S2", { available: true, attemptsUsed: 1, attemptsRemaining: 2, latestSubmission: { id: 9, attemptNumber: 1, status: "feedback_ready" } }),
      ]),
    });
    renderAt("/dashboard");
    await screen.findByRole("heading", { level: 1, name: "Welcome back" });
    expect(screen.getByRole("link", { name: "Check status for S1 attempt 1" })).toHaveAttribute("href", "/submissions/7");
    expect(screen.getByRole("link", { name: "View feedback for S2 attempt 1" })).toHaveAttribute("href", "/submissions/9/feedback");
  });
});
