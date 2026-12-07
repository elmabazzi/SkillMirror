import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { dashboard } from "../test/flowFixtures";
import { apiError, fakeApi, renderAt, signedInAs, student } from "../test/render";

// <RequireSnapshot> (BR-1) on the /dashboard.

const questions = {
  body: {
    status: "ok",
    careerPath: { id: 1, name: "Junior Frontend Developer" },
    skillAreas: [{ id: 11, name: "HTML & semantics" }],
    goals: ["explore", "internship", "first_job"],
    completed: false,
  },
};

describe("RequireSnapshot (BR-1)", () => {
  test("without a snapshot the student is sent to /snapshot, keeping a one-off notice", async () => {
    const api = fakeApi({
      "GET /api/auth/me": signedInAs(student),
      "GET /api/snapshots/status": { body: { status: "ok", completed: false, completedAt: null } },
      "GET /api/snapshots/questions": questions,
    });
    renderAt("/dashboard", { notice: "Your account is ready, and you're signed in." });
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/snapshot$/));
    expect(await screen.findByRole("heading", { level: 1, name: "Where are you starting from?" })).toBeInTheDocument();
    expect(
      screen.getAllByRole("status").some((el) => el.textContent?.includes("Your account is ready, and you're signed in.")),
    ).toBe(true);
    expect(api.callsTo("GET /api/snapshots/status")).toHaveLength(1);
  });

  test("with a completed snapshot the page opens", async () => {
    fakeApi({
      "GET /api/auth/me": signedInAs(student),
      "GET /api/snapshots/status": { body: { status: "ok", completed: true, completedAt: "2026-12-07T10:00:00.000Z" } },
      "GET /api/dashboard": dashboard(),
    });
    renderAt("/dashboard");
    expect(await screen.findByRole("heading", { level: 1, name: "Welcome back" })).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/dashboard");
  });

  test("if the status can't be loaded: the API's message and 'Try again'", async () => {
    fakeApi({
      "GET /api/auth/me": signedInAs(student),
      "GET /api/snapshots/status": ({ call }) =>
        call === 1
          ? apiError(500, "internal_error", "Something went wrong. Please try again.")
          : { body: { status: "ok", completed: true, completedAt: "2026-12-07T10:00:00.000Z" } },
      "GET /api/dashboard": dashboard(),
    });
    renderAt("/dashboard");
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Welcome back" })).toBeInTheDocument();
  });
});
