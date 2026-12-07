// TEST-ONLY: renders the real routes and guards (AppRoutes) at a path, over a fake API.
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { vi } from "vitest";
import { AppRoutes } from "../App";
import type { SessionUser } from "../api/auth";
import { LocationProbe } from "./LocationProbe";

/** One fake answer: JSON with a status, a network failure, or a request that never answers. */
export type FakeAnswer = { status?: number; body?: unknown } | "network-error" | "pending";
type Handler = FakeAnswer | ((request: { body: unknown; call: number }) => FakeAnswer | Promise<FakeAnswer>);

export type FakeCall = { method: string; path: string; body: unknown };

export const student: SessionUser = { id: 1, email: "student@example.test", role: "student" };
export const author: SessionUser = { id: 2, email: "author@example.test", role: "content_author" };
export const admin: SessionUser = { id: 3, email: "admin@example.test", role: "administrator" };

export const signedInAs = (user: SessionUser): FakeAnswer => ({ body: { status: "ok", user } });
export const signedOut: FakeAnswer = { status: 401, body: { status: "error", code: "unauthorized", message: "Please sign in to continue." } };
export const apiError = (status: number, code: string, message: string, errors?: { field: string; message: string }[]): FakeAnswer => ({
  status,
  body: { status: "error", code, message, ...(errors ? { errors } : {}) },
});

/**
 * Installs a fake fetch. Keys are "METHOD /path". A request without a handler fails the
 * test. Returns the recorded calls.
 */
export function fakeApi(handlers: Record<string, Handler>) {
  const calls: FakeCall[] = [];
  const counts = new Map<string, number>();
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const path = new URL(String(input), "http://localhost").pathname;
    const key = `${method} ${path}`;
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body instanceof FormData ? formEntries(init.body) : undefined;
    calls.push({ method, path, body });
    const handler = handlers[key];
    if (handler === undefined) throw new Error(`No fake answer for ${key}`);
    const call = (counts.get(key) ?? 0) + 1;
    counts.set(key, call);
    const answer = typeof handler === "function" ? await handler({ body, call }) : handler;
    if (answer === "network-error") throw new TypeError("Failed to fetch");
    if (answer === "pending") return new Promise<Response>(() => {});
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, callsTo: (key: string) => calls.filter((c) => `${c.method} ${c.path}` === key) };
}

/** A FormData body as a plain object; files become { file: name, size, type }. */
function formEntries(form: FormData) {
  const entries: Record<string, unknown> = {};
  form.forEach((value, key) => {
    entries[key] = typeof value === "string" ? value : { file: value.name, size: value.size, type: value.type };
  });
  return entries;
}

export function renderAt(path: string, state?: unknown) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: path.split("?")[0], search: path.includes("?") ? `?${path.split("?")[1]}` : "", state }]}>
      <AppRoutes />
      <LocationProbe />
    </MemoryRouter>,
  );
}
