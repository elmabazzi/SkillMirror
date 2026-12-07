import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { attempts, completedStatus, overview, rubric, version } from "../test/flowFixtures";
import { admin, apiError, author, fakeApi, renderAt, signedInAs, signedOut, student } from "../test/render";

// The simulation page: the student sees only the published version; staff get a
// read-only TEST MODE that can preview drafts. Placeholder test data only.

const studentHandlers = {
  "GET /api/auth/me": signedInAs(student),
  "GET /api/snapshots/status": completedStatus,
  "GET /api/simulations/2": overview(),
  "GET /api/simulations/2/versions/20": version(20, 1, "published", "TEST published summary."),
  "GET /api/simulations/2/versions/20/rubric": rubric(20),
  "GET /api/simulations/2/attempts": attempts(1, { status: "evaluating" }),
};

describe("simulation page (student)", () => {
  test("overview, the full brief, deliverables, the starter download and attempts remaining", async () => {
    fakeApi(studentHandlers);
    renderAt("/simulations/2");
    expect(await screen.findByRole("heading", { level: 1, name: "TEST Fix it" })).toBeInTheDocument();
    expect(screen.getByText("Simulation S2")).toBeInTheDocument();
    expect(screen.getByText("TEST published summary.")).toBeInTheDocument();

    const brief = screen.getByRole("article", { name: "Task brief" });
    expect(within(brief).getByRole("heading", { level: 2, name: "Your role" })).toBeInTheDocument();
    expect(within(brief).getByRole("heading", { level: 2, name: "Message from your team lead" })).toBeInTheDocument();
    expect(within(brief).getByText("junior developer", { selector: "strong" })).toBeInTheDocument();
    expect(within(brief).getByText("search", { selector: "code" })).toBeInTheDocument();
    expect(brief.querySelector("blockquote")).toHaveTextContent("TEST ONLY: please fix the search box.");
    const criteria = within(brief).getAllByRole("list")[0]!;
    expect(criteria.tagName).toBe("OL");
    expect(within(criteria).getByText("Labels are visible.")).toBeInTheDocument();

    const download = screen.getByRole("link", { name: /Download the starter project/ });
    expect(download).toHaveAttribute("href", "/starters/test-starter.zip");
    expect(download).toHaveAttribute("download", "test-starter.zip");
    const handIn = screen.getByRole("region", { name: "What you hand in" });
    expect(handIn).toHaveTextContent("Bug notes");
    expect(handIn).toHaveTextContent("Pull request description");
    expect(handIn).toHaveTextContent("AI-use declaration");

    const attemptsCard = screen.getByRole("region", { name: "Your attempts" });
    expect(attemptsCard).toHaveTextContent("2 of 3 evaluated attempts remaining");
    expect(attemptsCard).toHaveTextContent("Attempt 1: Feedback in progress");
    // Attempt 1 is still being evaluated: no new submission, a link to its status instead.
    expect(within(attemptsCard).getByRole("link", { name: "Check its status for attempt 1" })).toHaveAttribute("href", "/submissions/5");
    const submit = screen.getByRole("region", { name: "Submit your work" });
    expect(submit).toHaveTextContent("Your previous submission has no feedback yet");
    expect(within(submit).queryByRole("link")).toBeNull();
    expect(screen.queryByText(/TEST MODE/)).toBeNull();
  });

  test("the full rubric: every criterion with its four levels", async () => {
    fakeApi(studentHandlers);
    renderAt("/simulations/2");
    const section = await screen.findByRole("region", { name: /the rubric/ });
    for (const code of ["A-1", "F-1"]) {
      const criterion = within(section).getByRole("heading", { level: 3, name: `${code} TEST criterion ${code}` }).closest("li")!;
      const terms = within(criterion as HTMLElement).getAllByRole("term");
      expect(terms.map((t) => t.textContent)).toEqual(["0Not yet demonstrated", "1Developing", "2Meets junior expectations", "3Strong"]);
      for (let level = 0; level < 4; level++) expect(criterion).toHaveTextContent(`TEST ${code} level ${level} description`);
    }
    expect(section).toHaveTextContent("an estimate, not a grade");
  });

  test("a starter link that isn't a local ZIP is never offered (no outside site)", async () => {
    const outside = version(20, 1, "published") as { body: { version: Record<string, unknown> } };
    outside.body.version.starterUrl = "https://example.com/skillmirror-placeholder-starter";
    fakeApi({ ...studentHandlers, "GET /api/simulations/2/versions/20": outside });
    renderAt("/simulations/2");
    const start = await screen.findByRole("region", { name: "Start the task" });
    expect(within(start).queryByRole("link")).toBeNull();
    expect(start).toHaveTextContent("isn't available for download yet");
    expect(document.querySelector('a[href*="example.com"]')).toBeNull();
  });

  test("brief text is never rendered as HTML", async () => {
    fakeApi(studentHandlers);
    renderAt("/simulations/2");
    const brief = await screen.findByRole("article", { name: "Task brief" });
    expect(brief.querySelector("img")).toBeNull();
    expect(brief).toHaveTextContent("<img src=x onerror=alert(1)> stays text");
  });

  test("draft visibility: a student only asks for the published version; ?version= and the versions list are never used", async () => {
    const api = fakeApi(studentHandlers);
    renderAt("/simulations/2?version=21");
    await screen.findByRole("heading", { level: 1, name: "TEST Fix it" });
    const paths = api.calls.map((c) => c.path);
    expect(paths).not.toContain("/api/simulations/2/versions");
    expect(paths.some((p) => p.includes("/versions/21"))).toBe(false);
    expect(paths).toContain("/api/simulations/2/versions/20");
  });

  test("not published yet → a calm message with the way back, no brief", async () => {
    const api = fakeApi({ ...studentHandlers, "GET /api/simulations/2": overview(null) });
    renderAt("/simulations/2");
    expect(await screen.findByRole("heading", { name: "S2 isn't available yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to your dashboard" })).toHaveAttribute("href", "/dashboard");
    expect(api.calls.some((c) => c.path.includes("/versions"))).toBe(false);
  });

  test("ready to submit: a link to the submission form for the next attempt", async () => {
    fakeApi({ ...studentHandlers, "GET /api/simulations/2/attempts": attempts(1, { status: "feedback_ready" }) });
    renderAt("/simulations/2");
    const submit = await screen.findByRole("region", { name: "Submit your work" });
    expect(within(submit).getByRole("link", { name: "Submit attempt 2" })).toHaveAttribute("href", "/simulations/2/submit");
    expect(within(screen.getByRole("region", { name: "Your attempts" })).getByRole("link", { name: "View the feedback for attempt 1" })).toHaveAttribute(
      "href",
      "/submissions/5/feedback",
    );
  });

  test("no attempts left → no submission note offering more", async () => {
    fakeApi({ ...studentHandlers, "GET /api/simulations/2/attempts": attempts(3, { status: "feedback_ready" }) });
    renderAt("/simulations/2");
    const card = await screen.findByRole("region", { name: "Submit your work" });
    expect(card).toHaveTextContent("You've used every evaluated attempt");
    expect(within(card).queryByRole("link")).toBeNull();
    expect(screen.getByRole("region", { name: "Your attempts" })).toHaveTextContent("0 of 3 evaluated attempts remaining");
  });

  test("a load error shows the API's message and 'Try again' reloads", async () => {
    fakeApi({
      ...studentHandlers,
      "GET /api/simulations/2": ({ call }) => (call === 1 ? apiError(404, "not_found", "We couldn't find that.") : overview()),
    });
    renderAt("/simulations/2");
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't find that.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "TEST Fix it" })).toBeInTheDocument();
  });

  test("an invalid id is 'not found' without calling the API", async () => {
    const api = fakeApi({ "GET /api/auth/me": signedInAs(student), "GET /api/snapshots/status": completedStatus });
    renderAt("/simulations/abc");
    expect(await screen.findByRole("heading", { name: "We couldn't find this simulation" })).toBeInTheDocument();
    expect(api.calls.some((c) => c.path.startsWith("/api/simulations"))).toBe(false);
  });
});

describe("simulation page access", () => {
  test("signed out → sign-in, then back to the simulation", async () => {
    fakeApi({ "GET /api/auth/me": signedOut });
    renderAt("/simulations/2");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/sign-in?next=%2Fsimulations%2F2"));
  });

  test("a student without a snapshot goes to /snapshot first (BR-1)", async () => {
    const api = fakeApi({
      "GET /api/auth/me": signedInAs(student),
      "GET /api/snapshots/status": { body: { status: "ok", completed: false, completedAt: null } },
      "GET /api/snapshots/questions": { body: { status: "ok", careerPath: null, skillAreas: [], goals: [], completed: false } },
    });
    renderAt("/simulations/2");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/snapshot$/));
    expect(api.calls.some((c) => c.path.startsWith("/api/simulations"))).toBe(false);
  });
});

describe("TEST MODE (content authors and administrators)", () => {
  const staffHandlers = (user: typeof author) => ({
    "GET /api/auth/me": signedInAs(user),
    "GET /api/simulations/2": overview(),
    "GET /api/simulations/2/versions": {
      body: {
        status: "ok",
        versions: [
          { id: 21, versionNumber: 2, status: "draft", publishedAt: null, approved: false },
          { id: 20, versionNumber: 1, status: "published", publishedAt: "2026-11-01T10:00:00.000Z", approved: true },
        ],
      },
    },
    "GET /api/simulations/2/versions/20": version(20, 1, "published"),
    "GET /api/simulations/2/versions/20/rubric": rubric(20),
    "GET /api/simulations/2/versions/21": version(21, 2, "draft"),
    "GET /api/simulations/2/versions/21/rubric": rubric(21, ["A-1", "F-1", "W-1"]),
  });

  test.each([author, admin])("$role: labelled TEST MODE, read-only, published version first, no attempts or submit", async (user) => {
    const api = fakeApi(staffHandlers(user));
    renderAt("/simulations/2");
    const banner = await screen.findByRole("region", { name: "Test mode" });
    expect(banner).toHaveTextContent("TEST MODE");
    expect(banner).toHaveTextContent("Read-only preview of version 1 (Published)");
    expect(screen.getByText("Test mode · S2 · version 1")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your attempts" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Submit your work" })).toBeNull();
    expect(screen.queryByRole("button", { name: /submit/i })).toBeNull();
    expect(api.callsTo("GET /api/simulations/2/attempts")).toHaveLength(0);
    expect(api.calls.every((c) => c.method === "GET")).toBe(true);
  });

  test("previewing a draft through the protected versions API", async () => {
    const api = fakeApi(staffHandlers(author));
    renderAt("/simulations/2");
    const select = await screen.findByRole("combobox", { name: "Version to preview" });
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Version 2 · Draft",
      "Version 1 · Published · published 1 November 2026",
    ]);
    await userEvent.selectOptions(select, "21");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/simulations/2?version=21"));
    expect(await screen.findByText("Read-only preview of", { exact: false })).toHaveTextContent("version 2 (Draft)");
    expect(await screen.findByRole("heading", { level: 3, name: "W-1 TEST criterion W-1" })).toBeInTheDocument();
    expect(api.callsTo("GET /api/simulations/2/versions/21")).toHaveLength(1);
    expect(api.callsTo("GET /api/simulations/2/versions")).not.toHaveLength(0);
  });

  test("a ?version= link opens that draft directly", async () => {
    fakeApi(staffHandlers(admin));
    renderAt("/simulations/2?version=21");
    expect(await screen.findByRole("region", { name: "Test mode" })).toHaveTextContent("version 2 (Draft)");
    expect(screen.getByText("TEST summary of version 2.")).toBeInTheDocument();
  });
});
