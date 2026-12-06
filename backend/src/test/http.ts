// TEST-ONLY: starts the real Express app on a random local port with an in-memory
// database and a test Better Auth instance, and offers a small request helper.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { StructuredModel } from "../ai/model";
import { createApp } from "../app";
import { type AuthOptions, createAuth } from "../auth/auth";
import { accounts, users } from "../db/schema";
import type { Db } from "../db/types";
import type { UserRole } from "../models";
import { defaultRateLimits, type RateLimits } from "../auth/rateLimit";
import { EvaluationRunner } from "../services/evaluationRunner";
import type { FetchLike } from "../services/github";
import { createTestDb, FakeModel } from "./helpers";

export const TEST_AUTH_SECRET = "TEST-ONLY-secret-TEST-ONLY-secret-0123456789";
export const TEST_ORIGIN = "http://localhost:5173";
export const TEST_PASSWORD = "correct-horse-battery";

export type TestResponse = {
  status: number;
  body: any;
  headers: Headers;
  setCookies: string[];
  /** "sm.session_token=…" when the response set a session cookie. */
  sessionCookie?: string;
};

type RequestOptions = {
  body?: unknown;
  /** Multipart form (submissions). */
  form?: FormData;
  rawBody?: string;
  cookie?: string;
  /** Origin header; pass null to send none. Defaults to the allowed test origin. */
  origin?: string | null;
  headers?: Record<string, string>;
};

export type TestServerOptions = {
  rateLimits?: Partial<RateLimits>;
  auth?: AuthOptions;
  /** The AI model used for evaluations. Default: a FakeModel with no answers (evaluation fails). */
  model?: StructuredModel;
  /** Fake GitHub download. Default: every download fails. */
  fetchImpl?: FetchLike;
  maxUploadBytes?: number;
};

export async function startTestServer(options: TestServerOptions = {}) {
  const db = createTestDb();
  const auth = createAuth(db, {
    secret: TEST_AUTH_SECRET,
    baseURL: "http://localhost:3000",
    trustedOrigins: [TEST_ORIGIN],
    secureCookies: false,
    ...options.auth,
  });
  // Generous limits by default so only the rate-limit tests hit them.
  const generous = Object.fromEntries(
    Object.entries(defaultRateLimits).map(([name, limit]) => [name, { ...limit, max: 1000 }]),
  ) as RateLimits;
  const rateLimits: RateLimits = { ...generous, ...options.rateLimits };
  const uploadsPath = await mkdtemp(path.join(os.tmpdir(), "skillmirror-test-uploads-"));
  let model: StructuredModel = options.model ?? new FakeModel();
  const runner = new EvaluationRunner({ db, getModel: () => model, uploadsPath, log: () => {} });
  const app = createApp({
    db,
    auth,
    allowedOrigins: [TEST_ORIGIN],
    rateLimits,
    getModel: () => model,
    runner,
    uploadsPath,
    maxUploadBytes: options.maxUploadBytes ?? 1024 * 1024,
    fetchImpl: options.fetchImpl ?? (async () => new Response("Not Found", { status: 404 })),
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  async function request(method: string, path: string, opts: RequestOptions = {}): Promise<TestResponse> {
    const headers: Record<string, string> = { ...opts.headers };
    const origin = opts.origin === undefined ? TEST_ORIGIN : opts.origin;
    if (origin !== null) headers.origin = origin;
    if (opts.cookie) headers.cookie = opts.cookie;
    let body: string | FormData | undefined;
    if (opts.form !== undefined) {
      body = opts.form; // fetch sets the multipart content type
    } else if (opts.rawBody !== undefined) {
      body = opts.rawBody;
      headers["content-type"] ??= "application/json";
    } else if (opts.body !== undefined) {
      body = JSON.stringify(opts.body);
      headers["content-type"] = "application/json";
    }
    const res = await fetch(baseUrl + path, { method, headers, body, redirect: "manual" });
    const text = await res.text();
    const setCookies = res.headers.getSetCookie();
    const session = setCookies.find((c) => c.startsWith("sm.session_token="));
    return {
      status: res.status,
      body: text ? JSON.parse(text) : undefined,
      headers: res.headers,
      setCookies,
      sessionCookie: session?.split(";")[0],
    };
  }

  const signUpBody = (email: string, extra: Record<string, unknown> = {}) => ({
    email,
    password: TEST_PASSWORD,
    ageConfirmed: true,
    termsAccepted: true,
    ...extra,
  });

  /** Signs up a student and returns the session cookie. */
  async function signUpStudent(email: string) {
    const res = await request("POST", "/api/auth/sign-up", { body: signUpBody(email) });
    if (res.status !== 201 || !res.sessionCookie) throw new Error(`sign-up failed: ${res.status} ${JSON.stringify(res.body)}`);
    return { cookie: res.sessionCookie, user: res.body.user as { id: number; email: string; role: UserRole } };
  }

  async function signIn(email: string, password = TEST_PASSWORD) {
    const res = await request("POST", "/api/auth/sign-in", { body: { email, password } });
    if (res.status !== 200 || !res.sessionCookie) throw new Error(`sign-in failed: ${res.status} ${JSON.stringify(res.body)}`);
    return { cookie: res.sessionCookie, user: res.body.user };
  }

  async function close() {
    server.close();
    await once(server, "close");
    await rm(uploadsPath, { recursive: true, force: true });
  }

  /** Replaces the AI model for the following evaluations. */
  const setModel = (next: StructuredModel) => {
    model = next;
  };

  return { db, auth, runner, uploadsPath, baseUrl, request, signUpBody, signUpStudent, signIn, setModel, close };
}

/**
 * Creates an account directly (as the future staff CLI script will), hashing the
 * password with the library's own hash function, in one transaction.
 */
export async function createAccountWithPassword(
  db: Db,
  auth: ReturnType<typeof createAuth>,
  { email, role, password = TEST_PASSWORD }: { email: string; role: UserRole; password?: string },
) {
  const hash = await (await auth.$context).password.hash(password);
  const now = new Date();
  return db.transaction((tx) => {
    const user = tx.insert(users).values({ email, role, ageConfirmedAt: now, termsAcceptedAt: now }).returning().get();
    tx.insert(accounts).values({ userId: user.id, accountId: String(user.id), providerId: "credential", password: hash }).run();
    return user;
  });
}
