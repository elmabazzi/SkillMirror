import { act, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { NOTICE_DURATIONS, NOTICE_FADE_MS } from "./noticeTiming";
import { SiteLayout } from "./SiteLayout";

// SiteHeader needs the session; these tests are about the layout's notice only.
vi.mock("./SiteHeader", () => ({ SiteHeader: () => null }));

afterEach(() => vi.useRealTimers());

function renderWithNotice(state: unknown) {
  const router = createMemoryRouter(
    [{ element: <SiteLayout />, children: [{ path: "/page", element: <main id="main">Page</main> }] }],
    { initialEntries: [{ pathname: "/page", state }] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe("SiteLayout notices", () => {
  test("a success notice closes on its own and is removed from the history entry (no return after reload)", () => {
    vi.useFakeTimers();
    const router = renderWithNotice({ notice: "Saved.", other: 1 });
    expect(screen.getByRole("status")).toHaveTextContent("Saved.");
    act(() => vi.advanceTimersByTime(NOTICE_DURATIONS.success));
    act(() => vi.advanceTimersByTime(NOTICE_FADE_MS));
    expect(screen.queryByText("Saved.")).not.toBeInTheDocument();
    expect(router.state.location.state).toEqual({ other: 1 });
    expect(router.state.location.pathname).toBe("/page");
  });

  test("noticeTone 'error' shows an alert; the X closes it", () => {
    vi.useFakeTimers();
    const router = renderWithNotice({ notice: "Couldn't save.", noticeTone: "error" });
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't save.");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss message" }));
    act(() => vi.advanceTimersByTime(NOTICE_FADE_MS));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(router.state.location.state).toBeNull();
  });

  test("an unknown tone falls back to success", () => {
    renderWithNotice({ notice: "Done.", noticeTone: "loud" });
    expect(screen.getByRole("status")).toHaveTextContent("Done.");
  });
});
