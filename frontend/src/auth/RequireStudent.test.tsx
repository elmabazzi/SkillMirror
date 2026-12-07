import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { admin, author, fakeApi, renderAt, signedInAs, signedOut, student } from "../test/render";

// <RequireStudent> on /snapshot: navigation only (the API enforces every permission).

const questions = {
  body: {
    status: "ok",
    careerPath: { id: 1, name: "Junior Frontend Developer" },
    skillAreas: [{ id: 11, name: "HTML & semantics" }],
    goals: ["explore", "internship", "first_job"],
    completed: false,
  },
};

describe("RequireStudent", () => {
  test("shows a loading message while the session is checked", async () => {
    fakeApi({ "GET /api/auth/me": "pending" });
    renderAt("/snapshot");
    expect(await screen.findByText("Checking whether you're signed in…")).toBeInTheDocument();
  });

  test("signed out → sign-in, coming back to the page afterwards", async () => {
    const api = fakeApi({ "GET /api/auth/me": signedOut });
    renderAt("/snapshot");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/sign-in?next=%2Fsnapshot"));
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(api.callsTo("GET /api/snapshots/questions")).toHaveLength(0);
  });

  test.each([
    ["content author", author],
    ["administrator", admin],
  ])("a %s sees 'This area is for students' and no student data is requested", async (_label, user) => {
    const api = fakeApi({ "GET /api/auth/me": signedInAs(user) });
    renderAt("/snapshot");
    expect(await screen.findByRole("heading", { name: "This area is for students" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(api.callsTo("GET /api/snapshots/questions")).toHaveLength(0);
    expect(screen.getByTestId("location")).toHaveTextContent("/snapshot");
  });

  test("a student sees the page", async () => {
    fakeApi({ "GET /api/auth/me": signedInAs(student), "GET /api/snapshots/questions": questions });
    renderAt("/snapshot");
    expect(await screen.findByRole("heading", { level: 1, name: "Where are you starting from?" })).toBeInTheDocument();
  });

  test("the API can't be reached → an error with 'Try again', which checks again", async () => {
    fakeApi({
      "GET /api/auth/me": ({ call }) => (call === 1 ? "network-error" : signedInAs(student)),
      "GET /api/snapshots/questions": questions,
    });
    renderAt("/snapshot");
    expect(await screen.findByRole("heading", { name: "We couldn't check your sign-in" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't reach SkillMirror. Check your connection and try again.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Where are you starting from?" })).toBeInTheDocument();
  });
});
