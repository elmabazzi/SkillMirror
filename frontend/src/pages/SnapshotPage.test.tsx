import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { dashboard } from "../test/flowFixtures";
import { apiError, type FakeAnswer, fakeApi, renderAt, signedInAs, student } from "../test/render";

// The /snapshot page against a fake API: every state, client and server validation, and
// exactly one POST with exactly the answers given.

const areas = [
  { id: 11, name: "HTML & semantics" },
  { id: 12, name: "CSS layout" },
  { id: 13, name: "JavaScript basics" },
];

const questions = (overrides: Record<string, unknown> = {}): FakeAnswer => ({
  body: {
    status: "ok",
    careerPath: { id: 1, name: "Junior Frontend Developer" },
    skillAreas: areas,
    goals: ["explore", "internship", "first_job"],
    completed: false,
    ...overrides,
  },
});

const saved: FakeAnswer = { status: 201, body: { status: "ok", completed: true, completedAt: "2026-12-07T10:00:00.000Z" } };
const completedStatus: FakeAnswer = { body: { status: "ok", completed: true, completedAt: "2026-12-07T10:00:00.000Z" } };

function setup(handlers: Parameters<typeof fakeApi>[0] = {}) {
  const api = fakeApi({
    "GET /api/auth/me": signedInAs(student),
    "GET /api/snapshots/questions": questions(),
    "GET /api/snapshots/status": completedStatus,
    "GET /api/dashboard": dashboard(),
    ...handlers,
  });
  renderAt("/snapshot");
  return { api, user: userEvent.setup() };
}

const form = () => screen.findByRole("form", { name: "Career snapshot" });
const submitButton = () => screen.getByRole("button", { name: "Save my snapshot" });

async function fillIn(user: ReturnType<typeof userEvent.setup>, { ratings = [2, 3, 1] } = {}) {
  await user.type(screen.getByLabelText("What draws you to frontend development?"), "  I like building interfaces.  ");
  await user.click(screen.getByRole("radio", { name: /Prepare for an internship/ }));
  await user.type(screen.getByLabelText("How much time can you give it each week?"), "6");
  for (const [index, area] of areas.entries()) {
    const rating = ratings[index];
    if (rating === undefined) continue;
    const group = screen.getByRole("group", { name: `How would you rate yourself in ${area.name}?` });
    await user.click(within(group).getAllByRole("radio")[rating - 1]);
  }
}

describe("/snapshot: loading and states", () => {
  test("shows a loading message while the questions load", async () => {
    setup({ "GET /api/snapshots/questions": "pending" });
    expect(await screen.findByText("Loading your career snapshot…")).toBeInTheDocument();
  });

  test("the form shows one rating scale per skill area from the API, in its order and with its names", async () => {
    setup();
    await form();
    const groups = screen.getAllByRole("group", { name: /^How would you rate yourself in/ });
    expect(groups.map((g) => g.querySelector(".rating__subject")?.textContent)).toEqual(areas.map((a) => a.name));
    for (const group of groups) {
      expect(within(group).getAllByRole("radio").map((r) => r.getAttribute("value"))).toEqual(["1", "2", "3", "4"]);
    }
    for (const count of screen.getAllByText(/of 6 answered/)) expect(count).toHaveTextContent("0 of 6 answered");
    // BR-4: the student is told feedback is AI-assisted and an estimate, not a grade.
    expect(screen.getByText(/AI-assisted, rubric-based feedback: an estimate, not a grade/)).toBeInTheDocument();
  });

  test("a load error shows the API's message, and 'Try again' loads again", async () => {
    const { user } = setup({
      "GET /api/snapshots/questions": ({ call }) =>
        call === 1 ? apiError(503, "service_unavailable", "SkillMirror is busy. Please try again in a moment.") : questions(),
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("SkillMirror is busy. Please try again in a moment.");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await form()).toBeInTheDocument();
  });

  test.each([
    ["no career path", { careerPath: null, skillAreas: [] }],
    ["no skill areas", { skillAreas: [] }],
  ])("%s → 'not available yet', no form", async (_label, overrides) => {
    setup({ "GET /api/snapshots/questions": questions(overrides) });
    expect(await screen.findByRole("heading", { name: "The career snapshot isn't available yet" })).toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  test("already completed → a message and a link to the dashboard, no form", async () => {
    setup({ "GET /api/snapshots/questions": questions({ completed: true }) });
    expect(await screen.findByRole("heading", { name: "You've already completed your career snapshot" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to your dashboard" })).toHaveAttribute("href", "/dashboard");
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });
});

describe("/snapshot: client validation", () => {
  test("an empty submit lists every problem, focuses the summary and sends nothing", async () => {
    const { api, user } = setup();
    await form();
    await user.click(submitButton());

    const summary = await screen.findByRole("heading", { name: "Your snapshot wasn't saved" });
    const box = summary.parentElement as HTMLElement;
    await waitFor(() => expect(box).toHaveFocus());
    const links = within(box).getAllByRole("link").map((a) => a.textContent);
    expect(links).toEqual([
      "Tell us about your interests and motivations.",
      "Choose a goal.",
      "Enter a whole number of hours from 0 to 168.",
      ...areas.map((a) => `Choose a rating for ${a.name}.`),
    ]);
    // Each field shows its error too, linked to it.
    expect(screen.getByLabelText("What draws you to frontend development?")).toHaveAccessibleDescription(
      expect.stringContaining("Tell us about your interests and motivations."),
    );
    expect(api.callsTo("POST /api/snapshots")).toHaveLength(0);

    // A summary link moves focus to its field.
    await user.click(within(box).getByRole("link", { name: `Choose a rating for ${areas[1].name}.` }));
    expect(document.getElementById("snapshot-rating-12-1")).toHaveFocus();
  });

  test("fixing a field clears its error", async () => {
    const { user } = setup();
    await form();
    await user.click(submitButton());
    await screen.findByRole("link", { name: "Choose a goal." });
    await user.click(screen.getByRole("radio", { name: /Explore the role/ }));
    expect(screen.queryByRole("link", { name: "Choose a goal." })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Tell us about your interests and motivations." })).toBeInTheDocument();
  });

  test("a missing rating is named, and nothing is sent", async () => {
    const { api, user } = setup();
    await form();
    await fillIn(user, { ratings: [2, 3] });
    await user.click(submitButton());
    const links = await screen.findAllByRole("link", { name: /^Choose a rating/ });
    expect(links.map((a) => a.textContent)).toEqual(["Choose a rating for JavaScript basics."]);
    expect(api.callsTo("POST /api/snapshots")).toHaveLength(0);
  });

  test("weekly hours must be a whole number from 0 to 168", async () => {
    const { user } = setup();
    await form();
    await fillIn(user);
    const hours = screen.getByLabelText("How much time can you give it each week?");
    await user.clear(hours);
    await user.type(hours, "169");
    await user.click(submitButton());
    expect(await screen.findByRole("link", { name: "Enter a whole number of hours from 0 to 168." })).toBeInTheDocument();
  });
});

describe("/snapshot: saving", () => {
  test("the progress count follows the answers", async () => {
    const { user } = setup();
    await form();
    const count = () => screen.getAllByText(/of 6 answered/)[0];
    expect(count()).toHaveTextContent("0 of 6 answered");
    await fillIn(user, { ratings: [4] });
    expect(count()).toHaveTextContent("4 of 6 answered");
  });

  test("valid answers: exactly one POST with exactly this body, busy meanwhile, then /dashboard with the notice", async () => {
    let release!: (answer: FakeAnswer) => void;
    const { api, user } = setup({
      "POST /api/snapshots": () => new Promise<FakeAnswer>((resolve) => (release = resolve)),
    });
    await form();
    await fillIn(user);

    await user.click(submitButton());
    const busy = await screen.findByRole("button", { name: /Saving your snapshot…/ });
    expect(busy).toHaveAttribute("aria-disabled", "true");
    // A second click while saving sends nothing more.
    await user.click(busy);
    await user.keyboard("{Enter}");
    expect(api.callsTo("POST /api/snapshots")).toHaveLength(1);
    expect(api.callsTo("POST /api/snapshots")[0].body).toEqual({
      interests: "I like building interfaces.",
      goal: "internship",
      weeklyHours: 6,
      ratings: [
        { skillAreaId: 11, rating: 2 },
        { skillAreaId: 12, rating: 3 },
        { skillAreaId: 13, rating: 1 },
      ],
    });

    await act(async () => release(saved));
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/dashboard$/));
    expect(await screen.findByText("Your career snapshot is saved. This is your starting point.")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 1, name: "Welcome back" })).toBeInTheDocument();
    expect(api.callsTo("POST /api/snapshots")).toHaveLength(1);
  });

  test("a server 422 on ratings.<id> shows the error on that scale", async () => {
    const { user } = setup({
      "POST /api/snapshots": apiError(422, "validation_failed", "Please check the highlighted fields.", [
        { field: "ratings.12", message: "Choose a rating for CSS layout." },
      ]),
    });
    await form();
    await fillIn(user);
    await user.click(submitButton());
    const group = screen.getByRole("group", { name: "How would you rate yourself in CSS layout?" });
    await waitFor(() => expect(group).toHaveAccessibleDescription(expect.stringContaining("Choose a rating for CSS layout.")));
    expect(screen.getByRole("link", { name: "Choose a rating for CSS layout." })).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/snapshot");
  });

  test("409 snapshot_exists (saved in another tab) → 'already completed'", async () => {
    const { user } = setup({
      "POST /api/snapshots": apiError(409, "snapshot_exists", "You have already completed the career snapshot."),
    });
    await form();
    await fillIn(user);
    await user.click(submitButton());
    expect(await screen.findByRole("heading", { name: "You've already completed your career snapshot" })).toBeInTheDocument();
  });

  test("a network failure shows a message, keeps every answer, and the next try works", async () => {
    const { api, user } = setup({
      "POST /api/snapshots": ({ call }) => (call === 1 ? "network-error" : saved),
    });
    await form();
    await fillIn(user);
    await user.click(submitButton());
    const summary = await screen.findByRole("heading", { name: "Your snapshot wasn't saved" });
    expect(summary.parentElement).toHaveTextContent("We couldn't reach SkillMirror. Check your connection and try again.");
    expect(screen.getByLabelText("What draws you to frontend development?")).toHaveValue("  I like building interfaces.  ");
    expect(screen.getByRole("radio", { name: /Prepare for an internship/ })).toBeChecked();
    expect(screen.getByLabelText("How much time can you give it each week?")).toHaveValue("6");
    expect(submitButton()).not.toHaveAttribute("aria-disabled", "true");

    await user.click(submitButton());
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/dashboard$/));
    expect(api.callsTo("POST /api/snapshots")).toHaveLength(2);
  });

  test("another server error shows only the API's message", async () => {
    const { user } = setup({
      "POST /api/snapshots": apiError(500, "internal_error", "Something went wrong. Please try again."),
    });
    await form();
    await fillIn(user);
    await user.click(submitButton());
    const summary = await screen.findByRole("heading", { name: "Your snapshot wasn't saved" });
    expect(summary.parentElement).toHaveTextContent("Something went wrong. Please try again.");
  });
});
