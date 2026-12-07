import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../api/client";

// Loads one API resource for a screen, with loading, error and retry. Each load can be
// cancelled (leaving the page, or "Try again"), so a late answer never overwrites a newer
// one. Only the API's own student-facing message is shown, never raw error details.

export type ApiResource<T> =
  | { status: "loading"; data?: undefined; error?: undefined; reload: () => void }
  | { status: "ready"; data: T; error?: undefined; reload: () => void }
  | { status: "error"; data?: undefined; error: string; reload: () => void };

export const GENERIC_ERROR = "Something went wrong. Please try again.";

type Loaded<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "error"; error: string };

/** `load` should be stable (a module function or a useCallback). */
export function useApiResource<T>(load: (signal: AbortSignal) => Promise<T>): ApiResource<T> {
  const [state, setState] = useState<Loaded<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ status: "ready", data });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: "error", error: error instanceof ApiError ? error.message : GENERIC_ERROR });
      });
    return () => controller.abort();
  }, [load, attempt]);

  // "Try again" shows the loading state again; the first load starts in it.
  const reload = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  return { ...state, reload } as ApiResource<T>;
}
