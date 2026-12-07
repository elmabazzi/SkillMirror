import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { attempts, completedStatus, overview, submissionDetails, version } from "../test/flowFixtures";
import { admin, apiError, author, type FakeAnswer, fakeApi, renderAt, signedInAs, signedOut, student } from "../test/render";

// The submission form against a fake API: one multipart POST with exactly the chosen
// code source, every state, and errors mapped onto fields. Placeholder data only.

const base = {
  "GET /api/auth/me": signedInAs(student),
  "GET /api/snapshots/status": completedStatus,
  "GET /api/simulations/2": overview(),
  "GET /api/simulations/2/versions/20": version(20, 1, "published"),
  "GET /api/simulations/2/attempts": attempts(0),
  "GET /api/submissions/5": submissionDetails(),
};
const accepted: FakeAnswer = { status: 202, body: { status: "ok", submissionId: 5, attemptNumber: 1, submissionStatus: "evaluating" } };

function setup(handlers: Parameters<typeof fakeApi>[0] = {}) {
  const api = fakeApi({ ...base, ...handlers });
  renderAt("/simulations/2/submit");
  return { api, user: userEvent.setup() };
}

const form = () => screen.findByRole("form", { name: "Submit your work" });
const submitButton = () => screen.getByRole("button", { name: /Submit attempt|Sending your work/ });

async function fillIn(user: ReturnType<typeof userEvent.setup>, code: "repository" | "zip" = "repository") {
  if (code === "repository") {
    await user.click(screen.getByRole("radio", { name: /A public GitHub repository/ }));
    await user.type(screen.getByLabelText("GitHub repository link"), "https://github.com/test-user/test-repo");
  } else {
    await user.click(screen.getByRole("radio", { name: /A ZIP file/ }));
    await user.upload(screen.getByLabelText(/Choose a ZIP file/), new File(["PK"], "work.zip", { type: "application/zip" }));
  }
  await user.type(screen.getByLabelText("Bug notes"), "TEST bug notes");
  await user.type(screen.getByLabelText("Pull request description"), "TEST pull request");
  await user.click(screen.getByRole("radio", { name: /No, I didn't use AI tools/ }));
}

describe("submission form", () => {
  test("shows the attempt, the remaining attempts and that failed checks use no attempt", async () => {
    setup({ "GET /api/simulations/2/attempts": attempts(1, { status: "feedback_ready" }) });
    await form();
    expect(screen.getByText("Attempt 2 of 3", { exact: false })).toBeInTheDocument();
    const aside = screen.getByRole("complementary", { name: "About submitting" });
    expect(aside).toHaveTextContent("2 of 3 evaluated attempts remaining");
    expect(aside).toHaveTextContent("If something is wrong, nothing is stored and no attempt is used.");
    expect(screen.getByRole("button", { name: "Submit attempt 2" })).toBeInTheDocument();
  });

  test("an empty submit: summary, field errors, focus, and no request", async () => {
    const { api, user } = setup();
    await form();
    await user.click(submitButton());
    const summary = screen.getByRole("heading", { name: "Your submission wasn't sent" }).parentElement!;
    await waitFor(() => expect(summary).toHaveFocus());
    for (const message of [
      "Add a GitHub repository link or a ZIP file of your code.",
      "Tell us whether you used AI tools for this task.",
    ]) {
      expect(within(summary).getByRole("link", { name: message })).toBeInTheDocument();
    }
    expect(within(summary).getAllByRole("link", { name: "This written deliverable is required." })).toHaveLength(2);
    expect(screen.getByLabelText("Bug notes")).toHaveAccessibleDescription(expect.stringContaining("This written deliverable is required."));
    expect(api.callsTo("POST /api/simulations/2/submissions")).toHaveLength(0);
  });

  test("an invalid GitHub link is caught before sending", async () => {
    const { api, user } = setup();
    await form();
    await user.click(screen.getByRole("radio", { name: /A public GitHub repository/ }));
    await user.type(screen.getByLabelText("GitHub repository link"), "https://gitlab.com/a/b");
    await user.click(submitButton());
    expect(screen.getByLabelText("GitHub repository link")).toHaveAccessibleDescription(
      expect.stringContaining("Use a public GitHub link like https://github.com/your-name/your-repo."),
    );
    expect(api.callsTo("POST /api/simulations/2/submissions")).toHaveLength(0);
  });

  test("a repository: exactly one multipart POST with the link only, busy meanwhile, then the status page", async () => {
    let release!: (answer: FakeAnswer) => void;
    const { api, user } = setup({ "POST /api/simulations/2/submissions": () => new Promise<FakeAnswer>((r) => (release = r)) });
    await form();
    await fillIn(user);
    await user.click(submitButton());
    const busy = await screen.findByRole("button", { name: /Sending your work…/ });
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(/Sending and checking your work/).closest("[role=status]")).not.toBeNull();
    await user.click(busy);
    await user.keyboard("{Enter}");
    const posts = api.callsTo("POST /api/simulations/2/submissions");
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toEqual({
      simulationVersionId: "20",
      writtenDeliverables: JSON.stringify({ bug_notes: "TEST bug notes", pr_description: "TEST pull request" }),
      aiUsed: "false",
      repoUrl: "https://github.com/test-user/test-repo",
    });
    await act(async () => release(accepted));
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/submissions\/5$/));
    expect(await screen.findByText("Your work was received. Attempt 1 is now being evaluated.")).toBeInTheDocument();
  });

  test("a ZIP: the file is sent, never a link; it can be removed and chosen again", async () => {
    const { api, user } = setup({ "POST /api/simulations/2/submissions": accepted });
    await form();
    await user.click(screen.getByRole("radio", { name: /A public GitHub repository/ }));
    await user.type(screen.getByLabelText("GitHub repository link"), "https://github.com/test-user/left-over");
    await fillIn(user, "zip");
    expect(screen.getByText("work.zip", { selector: "strong" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove work.zip" }));
    expect(screen.queryByText("work.zip", { selector: "strong" })).toBeNull();
    await user.upload(screen.getByLabelText(/Choose a ZIP file/), new File(["PK"], "again.zip", { type: "application/zip" }));
    await user.click(submitButton());
    await waitFor(() => expect(api.callsTo("POST /api/simulations/2/submissions")).toHaveLength(1));
    const body = api.callsTo("POST /api/simulations/2/submissions")[0]!.body as Record<string, unknown>;
    expect(body.zip).toMatchObject({ file: "again.zip" });
    expect(body).not.toHaveProperty("repoUrl");
  });

  test("a ZIP over 10 MB is refused before sending", async () => {
    const { api, user } = setup();
    await form();
    await user.click(screen.getByRole("radio", { name: /A ZIP file/ }));
    const big = new File(["PK"], "big.zip", { type: "application/zip" });
    Object.defineProperty(big, "size", { value: 10 * 1024 * 1024 + 1 });
    await user.upload(screen.getByLabelText(/Choose a ZIP file/), big);
    await user.click(submitButton());
    expect(await screen.findAllByText("The ZIP file is larger than 10 MB.")).not.toHaveLength(0);
    expect(api.callsTo("POST /api/simulations/2/submissions")).toHaveLength(0);
  });

  test("AI used: the description becomes required and is sent", async () => {
    const { api, user } = setup({ "POST /api/simulations/2/submissions": accepted });
    await form();
    await fillIn(user);
    await user.click(screen.getByRole("radio", { name: /Yes, I used AI tools/ }));
    await user.click(submitButton());
    expect(screen.getByLabelText("How did you use them?")).toHaveAccessibleDescription(expect.stringContaining("Describe how you used AI tools."));
    await user.type(screen.getByLabelText("How did you use them?"), "TEST explained trim()");
    await user.click(submitButton());
    await waitFor(() => expect(api.callsTo("POST /api/simulations/2/submissions")).toHaveLength(1));
    expect(api.callsTo("POST /api/simulations/2/submissions")[0]!.body).toMatchObject({ aiUsed: "true", aiUseDescription: "TEST explained trim()" });
  });

  test("a server 422 shows the API's message and puts field errors on the fields; the form keeps the answers", async () => {
    const { user } = setup({
      "POST /api/simulations/2/submissions": apiError(422, "validation_failed", "Your submission wasn't sent. Fix the highlighted items and try again. No attempt was used.", [
        { field: "repoUrl", message: "We couldn't download this repository. Check that the link is right and the repository is public." },
      ]),
    });
    await form();
    await fillIn(user);
    await user.click(submitButton());
    expect(await screen.findByText("Your submission wasn't sent. Fix the highlighted items and try again. No attempt was used.")).toBeInTheDocument();
    expect(screen.getByLabelText("GitHub repository link")).toHaveAccessibleDescription(expect.stringContaining("We couldn't download this repository."));
    expect(screen.getByLabelText("GitHub repository link")).toHaveValue("https://github.com/test-user/test-repo");
    expect(screen.getByLabelText("Bug notes")).toHaveValue("TEST bug notes");
    expect(submitButton()).not.toHaveAttribute("aria-disabled", "true");
  });

  test("409 version_changed: the message and a link to the latest brief", async () => {
    const { user } = setup({
      "POST /api/simulations/2/submissions": apiError(409, "version_changed", "This simulation has been updated. Read the latest brief and rubric, then submit again. No attempt was used."),
    });
    await form();
    await fillIn(user);
    await user.click(submitButton());
    expect(await screen.findByText(/This simulation has been updated/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the latest brief and rubric" })).toHaveAttribute("href", "/simulations/2");
  });

  test("a network failure: a message, nothing lost, and the next try works", async () => {
    const { api, user } = setup({ "POST /api/simulations/2/submissions": ({ call }) => (call === 1 ? "network-error" : accepted) });
    await form();
    await fillIn(user);
    await user.click(submitButton());
    expect(await screen.findByText("We couldn't reach SkillMirror. Check your connection and try again.")).toBeInTheDocument();
    await user.click(submitButton());
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/submissions\/5$/));
    expect(api.callsTo("POST /api/simulations/2/submissions")).toHaveLength(2);
  });
});

describe("submission form: when submitting isn't possible", () => {
  test("a previous submission without feedback → its status, no form", async () => {
    setup({ "GET /api/simulations/2/attempts": attempts(1, { status: "evaluation_failed" }) });
    expect(await screen.findByRole("heading", { name: "Your previous submission has no feedback yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Check its status" })).toHaveAttribute("href", "/submissions/5");
    expect(screen.queryByRole("form")).toBeNull();
  });

  test("every attempt used → the latest feedback, no form", async () => {
    setup({ "GET /api/simulations/2/attempts": attempts(3, { status: "feedback_ready" }) });
    expect(await screen.findByRole("heading", { name: "You've used every evaluated attempt" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See your latest feedback" })).toHaveAttribute("href", "/submissions/5/feedback");
    expect(screen.queryByRole("form")).toBeNull();
  });

  test("not published → nothing to submit, and no draft is requested", async () => {
    const { api } = setup({ "GET /api/simulations/2": overview(null) });
    expect(await screen.findByRole("heading", { name: "S2 isn't available yet" })).toBeInTheDocument();
    expect(api.calls.some((c) => c.path.includes("/versions"))).toBe(false);
  });

  test("signed out → sign-in, then back to the form", async () => {
    fakeApi({ "GET /api/auth/me": signedOut });
    renderAt("/simulations/2/submit");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/sign-in?next=%2Fsimulations%2F2%2Fsubmit"));
  });

  test("without a snapshot → /snapshot (BR-1)", async () => {
    fakeApi({
      "GET /api/auth/me": signedInAs(student),
      "GET /api/snapshots/status": { body: { status: "ok", completed: false, completedAt: null } },
      "GET /api/snapshots/questions": { body: { status: "ok", careerPath: null, skillAreas: [], goals: [], completed: false } },
    });
    renderAt("/simulations/2/submit");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/snapshot$/));
  });

  test.each([author, admin])("staff ($role) stay read-only: no form, no request", async (user) => {
    const api = fakeApi({ "GET /api/auth/me": signedInAs(user) });
    renderAt("/simulations/2/submit");
    expect(await screen.findByRole("heading", { name: "This area is for students" })).toBeInTheDocument();
    expect(api.calls.some((c) => c.path.startsWith("/api/simulations"))).toBe(false);
  });
});
