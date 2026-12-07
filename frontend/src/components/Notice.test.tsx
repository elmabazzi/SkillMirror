import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Notice } from "./Notice";
import { NOTICE_DURATIONS, NOTICE_FADE_MS, type NoticeTone } from "./noticeTiming";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

function reducedMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({ matches: reduce && query.includes("reduce"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
}

describe("Notice", () => {
  test.each([
    ["success", 4500, "status"],
    ["info", 5000, "status"],
    ["error", 8000, "alert"],
  ] as const)("%s closes on its own after %i ms, then fades (role %s)", (tone: NoticeTone, ms, role) => {
    const onDismiss = vi.fn();
    render(<Notice message="Saved." tone={tone} onDismiss={onDismiss} />);
    expect(NOTICE_DURATIONS[tone]).toBe(ms);
    expect(screen.getByRole(role)).toHaveTextContent("Saved.");

    advance(ms - 1);
    expect(screen.getByRole(role)).not.toHaveClass("notice--leaving");
    advance(1);
    expect(screen.getByRole(role)).toHaveClass("notice--leaving"); // fading out
    expect(onDismiss).not.toHaveBeenCalled();
    advance(NOTICE_FADE_MS);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  test("an error is announced as an alert, with an 'Error:' prefix for screen readers", () => {
    render(<Notice message="Couldn't save." tone="error" onDismiss={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Error: Couldn't save.");
  });

  test("the X closes it at once (after the fade), and no timer fires later", () => {
    const onDismiss = vi.fn();
    render(<Notice message="Saved." onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss message" }));
    advance(NOTICE_FADE_MS);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    advance(10_000);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  test("with reduced motion it closes without a fade", () => {
    reducedMotion(true);
    const onDismiss = vi.fn();
    render(<Notice message="Saved." onDismiss={onDismiss} />);
    advance(NOTICE_DURATIONS.success);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  test("unmounting clears its timers", () => {
    const onDismiss = vi.fn();
    const { unmount } = render(<Notice message="Saved." onDismiss={onDismiss} />);
    unmount();
    advance(20_000);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  test("a replacement (new key) starts its own full time; the old timer is gone", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<Notice key="a" message="First." onDismiss={first} />);
    advance(4000);
    rerender(<Notice key="b" message="Second." tone="error" onDismiss={second} />);
    advance(1000); // the first notice's 4.5 s would have passed
    expect(first).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).not.toHaveClass("notice--leaving");
    advance(NOTICE_DURATIONS.error - 1000);
    advance(NOTICE_FADE_MS);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  test("hovering or focusing pauses it; leaving restarts the full time", () => {
    const onDismiss = vi.fn();
    render(<Notice message="Saved." onDismiss={onDismiss} />);
    const box = screen.getByRole("status").firstElementChild as HTMLElement;

    fireEvent.pointerEnter(box);
    advance(20_000);
    expect(screen.getByRole("status")).not.toHaveClass("notice--leaving");
    fireEvent.pointerLeave(box);

    fireEvent.focus(screen.getByRole("button", { name: "Dismiss message" }));
    advance(20_000);
    expect(screen.getByRole("status")).not.toHaveClass("notice--leaving");
    fireEvent.blur(screen.getByRole("button", { name: "Dismiss message" }));

    advance(NOTICE_DURATIONS.success);
    advance(NOTICE_FADE_MS);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
