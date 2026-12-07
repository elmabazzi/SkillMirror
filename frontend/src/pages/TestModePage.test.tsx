import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { completedStatus } from "../test/flowFixtures";
import { admin, author, fakeApi, renderAt, signedInAs, signedOut, student } from "../test/render";

// Staff entry to test mode, and who may open it.

const list = {
  body: {
    status: "ok",
    simulations: [
      { id: 1, code: "S1", title: "TEST S1", available: false, publishedVersion: null },
      { id: 2, code: "S2", title: "TEST S2", available: true, publishedVersion: { id: 20, versionNumber: 1 } },
    ],
  },
};

describe("test mode list", () => {
  test.each([author, admin])("$role: every simulation with its published version and a preview link", async (user) => {
    fakeApi({ "GET /api/auth/me": signedInAs(user), "GET /api/simulations": list });
    renderAt("/test-mode");
    expect(await screen.findByRole("heading", { level: 1, name: "Preview simulations" })).toBeInTheDocument();
    expect(screen.getByText("Test mode · read-only")).toBeInTheDocument();
    const s2 = screen.getByRole("heading", { name: "S2: TEST S2" }).closest("li")!;
    expect(s2).toHaveTextContent("Published: version 1");
    expect(within(s2).getByRole("link", { name: "Preview S2: TEST S2" })).toHaveAttribute("href", "/simulations/2");
    expect(screen.getByRole("heading", { name: "S1: TEST S1" }).closest("li")).toHaveTextContent("Not published");
    // The header links staff to test mode, never to the student dashboard.
    expect(screen.getByRole("link", { name: "Test mode" })).toHaveAttribute("href", "/test-mode");
    expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull();
  });

  test("students get 'This area is for staff' and the API is not asked", async () => {
    const api = fakeApi({ "GET /api/auth/me": signedInAs(student), "GET /api/snapshots/status": completedStatus });
    renderAt("/test-mode");
    expect(await screen.findByRole("heading", { name: "This area is for staff" })).toBeInTheDocument();
    expect(api.callsTo("GET /api/simulations")).toHaveLength(0);
  });

  test("signed out → sign-in", async () => {
    fakeApi({ "GET /api/auth/me": signedOut });
    renderAt("/test-mode");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/sign-in?next=%2Ftest-mode"));
  });
});
