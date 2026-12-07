import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { completedStatus, feedback, PLACEHOLDER_LABEL, submissionDetails } from "../test/flowFixtures";
import { admin, apiError, author, fakeApi, renderAt, signedInAs, student } from "../test/render";

// The feedback page: every criterion with its level, evidence, suggestion and "strong"
// description; the AI-assisted label; the placeholder banner; reporting; no score (BR-4).

const ready = submissionDetails({ status: "feedback_ready", evaluatedAt: "2026-12-07T10:01:00.000Z" });
const base = { "GET /api/auth/me": signedInAs(student), "GET /api/snapshots/status": completedStatus, "GET /api/submissions/5": ready };
const codes = ["A-1", "A-2", "F-1", "HT-1", "J-1", "Q-1", "Q-2", "W-1"];
const card = (code: string) => screen.getByRole("listitem", { name: `${code} TEST criterion ${code}` });

describe("feedback page", () => {
  test("the AI-assisted label, all eight criteria with level, evidence, try this and strong work", async () => {
    fakeApi({ ...base, "GET /api/submissions/5/feedback": feedback() });
    renderAt("/submissions/5/feedback");
    expect(await screen.findByText("AI-assisted feedback — an estimate, not a grade.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "TEST Fix it" })).toBeInTheDocument();
    const list = screen.getByRole("region", { name: "Feedback by criterion" }).querySelector("ol")!;
    expect(within(list).getAllByRole("listitem")).toHaveLength(8);
    for (const [i, code] of codes.entries()) {
      const c = card(code);
      expect(c).toHaveTextContent(["Not yet demonstrated", "Developing", "Meets junior expectations", "Strong"][i % 4]!);
      expect(within(c).getByRole("heading", { name: "What we saw" }).nextElementSibling).toHaveTextContent(`TEST evidence for ${code}`);
      expect(within(c).getByRole("heading", { name: "Try this next" }).nextElementSibling).toHaveTextContent(`TEST try this for ${code}`);
      expect(within(c).getByRole("heading", { name: "What strong work looks like" }).nextElementSibling).toHaveTextContent(`TEST strong for ${code}`);
    }
    expect(screen.queryByRole("note", { name: "Placeholder feedback" })).toBeNull();
  });

  test("attempts used and remaining, and a link to submit again", async () => {
    fakeApi({ ...base, "GET /api/submissions/5/feedback": feedback({ attemptsUsed: 2 }) });
    renderAt("/submissions/5/feedback");
    const attempts = await screen.findByRole("region", { name: "Your attempts" });
    expect(within(attempts).getByText("Used").nextElementSibling).toHaveTextContent("2");
    expect(within(attempts).getByText("Remaining").nextElementSibling).toHaveTextContent("1");
    expect(within(attempts).getByRole("link", { name: "Submit another attempt" })).toHaveAttribute("href", "/simulations/2/submit");
    expect(within(attempts).getByRole("link", { name: "Back to your dashboard" })).toHaveAttribute("href", "/dashboard");
  });

  test("no attempts left: no 'submit another attempt'", async () => {
    fakeApi({ ...base, "GET /api/submissions/5/feedback": feedback({ attemptsUsed: 3 }) });
    renderAt("/submissions/5/feedback");
    await screen.findByRole("region", { name: "Your attempts" });
    expect(screen.queryByRole("link", { name: "Submit another attempt" })).toBeNull();
  });

  test("no total, average, percentage, verdict or certificate", async () => {
    fakeApi({ ...base, "GET /api/submissions/5/feedback": feedback() });
    renderAt("/submissions/5/feedback");
    await screen.findByRole("region", { name: "Feedback by criterion" });
    const text = screen.getByRole("main").textContent ?? "";
    expect(text).not.toMatch(/score|total|average|%|\bpass(ed)?\b|\bfail(ed)?\b|job-ready|hire(able)?\b|employab/i);
    expect(text).toMatch(/not a hiring decision or a certificate/);
  });

  test("placeholder feedback: a prominent banner with the API's label", async () => {
    fakeApi({ ...base, "GET /api/submissions/5/feedback": feedback({ placeholder: true }) });
    renderAt("/submissions/5/feedback");
    const banner = await screen.findByRole("note", { name: "Placeholder feedback" });
    expect(banner).toHaveTextContent(PLACEHOLDER_LABEL);
    // The banner comes before the feedback itself.
    expect(banner.compareDocumentPosition(screen.getByRole("region", { name: "Feedback by criterion" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("reporting an item: one request, then 'Reported'; already reported items show it", async () => {
    const api = fakeApi({
      ...base,
      "GET /api/submissions/5/feedback": feedback({ reported: ["A-2"] }),
      "POST /api/feedback/100/report": { status: 201, body: { status: "ok", reviewId: 1, alreadyReported: false } },
    });
    renderAt("/submissions/5/feedback");
    await screen.findByRole("region", { name: "Feedback by criterion" });
    expect(card("A-2")).toHaveTextContent("Reported. A person will review this comment.");
    expect(within(card("A-2")).queryByRole("button")).toBeNull();

    await userEvent.click(within(card("A-1")).getByRole("button", { name: "Report this comment about A-1" }));
    expect(await within(card("A-1")).findByRole("status")).toHaveTextContent("Reported. A person will review this comment.");
    expect(api.callsTo("POST /api/feedback/100/report")).toHaveLength(1);
    expect(api.calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  test("a failed report shows the API's message and can be tried again", async () => {
    const api = fakeApi({
      ...base,
      "GET /api/submissions/5/feedback": feedback(),
      "POST /api/feedback/100/report": ({ call }) =>
        call === 1 ? apiError(429, "rate_limited", "Too many attempts. Please wait a few minutes and try again.") : { status: 201, body: { status: "ok", reviewId: 1, alreadyReported: false } },
    });
    renderAt("/submissions/5/feedback");
    await screen.findByRole("region", { name: "Feedback by criterion" });
    await userEvent.click(within(card("A-1")).getByRole("button", { name: "Report this comment about A-1" }));
    expect(await within(card("A-1")).findByRole("alert")).toHaveTextContent("Too many attempts.");
    await userEvent.click(within(card("A-1")).getByRole("button", { name: "Report this comment about A-1" }));
    expect(await within(card("A-1")).findByRole("status")).toHaveTextContent("Reported.");
    expect(api.callsTo("POST /api/feedback/100/report")).toHaveLength(2);
  });

  test("another student's submission: the API answers 404, and only its message is shown", async () => {
    fakeApi({ ...base, "GET /api/submissions/5": apiError(404, "not_found", "We couldn't find that.") });
    renderAt("/submissions/5/feedback");
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't find that.");
    expect(screen.queryByRole("region", { name: "Feedback by criterion" })).toBeNull();
  });

  test.each([author, admin])("staff ($role) can't open feedback", async (user) => {
    const api = fakeApi({ "GET /api/auth/me": signedInAs(user) });
    renderAt("/submissions/5/feedback");
    expect(await screen.findByRole("heading", { name: "This area is for students" })).toBeInTheDocument();
    await waitFor(() => expect(api.calls.some((c) => c.path.startsWith("/api/submissions"))).toBe(false));
  });
});
