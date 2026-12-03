import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { APIConnectionTimeoutError, AuthenticationError, RateLimitError } from "openai/core/error";
import { z } from "zod";
import { config } from "../config";
import { AiError, redactSecrets, setAdminLogger } from "./errors";
import { createOpenAiModel, getStructuredModel, isRetryable, toAiError } from "./model";

const FAKE_KEY = "sk-fake-for-tests"; // obviously not a real key

/** A canned Responses API reply containing `json` as the model's text output. */
function responsesApiReply(json: unknown) {
  return {
    id: "resp_test",
    object: "response",
    created_at: 0,
    status: "completed",
    model: "test-model",
    output: [
      {
        type: "message",
        id: "msg_test",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text: JSON.stringify(json), annotations: [] }],
      },
    ],
    parallel_tool_calls: false,
    tool_choice: "auto",
    tools: [],
  };
}

describe("OpenAI model adapter", () => {
  it("sends a strict structured-output request with store: false, server-side key only", async () => {
    let sent: { url: string; headers: Headers; body: Record<string, any> } | undefined;
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      sent = { url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
      return new Response(JSON.stringify(responsesApiReply({ answer: "ok" })), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;

    const model = createOpenAiModel({ apiKey: FAKE_KEY, model: "test-model", timeoutMs: 5000, maxOutputTokens: 1234, maxRetries: 0, fetch: fakeFetch });
    const result = await model.generate({ name: "test_format", schema: z.object({ answer: z.string() }), instructions: "rules", input: "data" });

    assert.deepEqual(result, { answer: "ok" });
    assert.ok(sent);
    assert.match(sent.url, /\/responses$/);
    assert.equal(sent.headers.get("authorization"), `Bearer ${FAKE_KEY}`);
    assert.equal(sent.body.store, false);
    assert.equal(sent.body.model, "test-model");
    assert.equal(sent.body.max_output_tokens, 1234);
    assert.equal(sent.body.instructions, "rules");
    assert.equal(sent.body.text.format.type, "json_schema");
    assert.equal(sent.body.text.format.strict, true);
  });

  it("maps a 429 from OpenAI to a safe rate_limited error", async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ error: { message: `quota exceeded for key ${FAKE_KEY}` } }), { status: 429, headers: { "content-type": "application/json" } })) as typeof fetch;
    const model = createOpenAiModel({ apiKey: FAKE_KEY, model: "m", timeoutMs: 5000, maxOutputTokens: 100, maxRetries: 0, fetch: fakeFetch });
    await assert.rejects(
      model.generate({ name: "x", schema: z.object({ a: z.string() }), instructions: "", input: "" }),
      (error: unknown) => error instanceof AiError && error.code === "rate_limited" && !error.safeMessage.includes("sk-"),
    );
  });
});

describe("toAiError", () => {
  it("maps provider errors to safe codes", () => {
    assert.equal(toAiError(new APIConnectionTimeoutError()).code, "timeout");
    assert.equal(toAiError(new RateLimitError(429, undefined, "slow down", new Headers())).code, "rate_limited");
    assert.equal(toAiError(new AuthenticationError(401, undefined, "bad key", new Headers())).code, "not_configured");
    assert.equal(toAiError(new Error("boom")).code, "provider_error");
  });

  it("never puts provider details into the safe message", () => {
    const error = toAiError(new AuthenticationError(401, undefined, `Incorrect API key provided: ${FAKE_KEY}`, new Headers()));
    assert.ok(!JSON.stringify(error.toSafeJson()).includes("sk-"));
    assert.deepEqual(Object.keys(error.toSafeJson()), ["status", "code", "message"]);
  });
});

describe("getStructuredModel", () => {
  it("reports not_configured when OPENAI_API_KEY is missing", () => {
    const saved = config.openai.apiKey;
    config.openai.apiKey = undefined;
    try {
      assert.throws(() => getStructuredModel(), (e: unknown) => e instanceof AiError && e.code === "not_configured");
    } finally {
      config.openai.apiKey = saved;
    }
  });
});

// ---------------------------------------------------------------------------
// Quota/billing errors vs temporary rate limits
// ---------------------------------------------------------------------------

/** OpenAI's real 429 body when the account has no credits (key details removed). */
const creditsExhaustedBody = {
  error: {
    message: "You have no credits remaining. Add credits to continue using the API at https://platform.openai.com/settings/organization/billing/.",
    type: "insufficient_quota",
    param: null,
    code: "credit_balance_exhausted",
  },
};
/** OpenAI's 429 body for the older "insufficient_quota" code. */
const insufficientQuotaBody = {
  error: { message: "You exceeded your current quota, please check your plan and billing details.", type: "insufficient_quota", param: null, code: "insufficient_quota" },
};
/** A temporary tokens-per-minute limit. */
const rateLimitBody = {
  error: { message: "Rate limit reached for gpt-5-mini on tokens per min (TPM).", type: "tokens", param: null, code: "rate_limit_exceeded" },
};

const jsonResponse = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "x-request-id": "req_test123", ...headers } });

/** A fake network that replays `responses` in order (the last one repeats) and counts calls. */
function fakeNetwork(...responses: (() => Response)[]) {
  const state = { calls: 0 };
  const fetchImpl = (async () => {
    const next = responses[Math.min(state.calls, responses.length - 1)]!;
    state.calls++;
    return next();
  }) as typeof fetch;
  return { state, fetchImpl };
}

function testModel(fetchImpl: typeof fetch, sleeps: number[] = [], maxRetries = 2) {
  return createOpenAiModel({
    apiKey: FAKE_KEY,
    model: "test-model",
    timeoutMs: 5000,
    maxOutputTokens: 100,
    maxRetries,
    fetch: fetchImpl,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
}

const request = { name: "x", schema: z.object({ answer: z.string() }), instructions: "rules", input: "data" };

/** Requires the promise to fail with an AiError and returns that error. */
async function rejection(promise: Promise<unknown>): Promise<AiError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof AiError, "expected an AiError");
    return error;
  }
  assert.fail("expected the request to fail");
}

/** Captures admin log lines during `fn`. */
async function captureAdminLog(fn: () => Promise<unknown>): Promise<string[]> {
  const lines: string[] = [];
  const previous = setAdminLogger((line) => lines.push(line));
  try {
    await fn().catch(() => undefined);
  } finally {
    setAdminLogger(previous);
  }
  return lines;
}

describe("quota and billing errors (429 insufficient_quota)", () => {
  for (const [label, body] of [
    ["credit_balance_exhausted", creditsExhaustedBody],
    ["insufficient_quota", insufficientQuotaBody],
  ] as const) {
    it(`${label}: fails fast without retrying`, async () => {
      const net = fakeNetwork(() => jsonResponse(429, body));
      const sleeps: number[] = [];
      await assert.rejects(testModel(net.fetchImpl, sleeps).generate(request), (e: unknown) => e instanceof AiError && e.code === "quota_exhausted");
      assert.equal(net.state.calls, 1, "a quota error must not be retried");
      assert.deepEqual(sleeps, []);
    });

    it(`${label}: neutral message for students, nothing about billing`, async () => {
      const net = fakeNetwork(() => jsonResponse(429, body));
      const error = await rejection(testModel(net.fetchImpl).generate(request));
      const publicJson = JSON.stringify(error.toSafeJson());
      assert.deepEqual(error.toSafeJson(), { status: "error", code: "ai_unavailable", message: "AI-assisted feedback is not available right now." });
      assert.doesNotMatch(publicJson, /credit|quota|billing|insufficient|sk-/i);
    });

    it(`${label}: one clear, redacted log line for administrators`, async () => {
      const net = fakeNetwork(() => jsonResponse(429, body));
      const lines = await captureAdminLog(() => testModel(net.fetchImpl).generate(request));
      assert.equal(lines.length, 1);
      assert.match(lines[0]!, /quota_exhausted/);
      assert.match(lines[0]!, /no API credits or quota left/);
      assert.match(lines[0]!, /platform\.openai\.com\/settings\/organization\/billing/);
      assert.match(lines[0]!, new RegExp(`HTTP 429 insufficient_quota/${label}`));
      assert.match(lines[0]!, /request id: req_test123/);
      assert.ok(!lines[0]!.includes(FAKE_KEY));
    });
  }
});

describe("temporary rate limits (429 rate_limit_exceeded)", () => {
  it("retries with back-off, then reports rate_limited", async () => {
    const net = fakeNetwork(() => jsonResponse(429, rateLimitBody));
    const sleeps: number[] = [];
    const lines = await captureAdminLog(() =>
      assert.rejects(testModel(net.fetchImpl, sleeps).generate(request), (e: unknown) => e instanceof AiError && e.code === "rate_limited"),
    );
    assert.equal(net.state.calls, 3, "1 attempt + 2 retries");
    assert.equal(sleeps.length, 2);
    assert.deepEqual(lines, [], "a temporary limit needs no administrator");
  });

  it("succeeds when a retry gets through", async () => {
    const net = fakeNetwork(() => jsonResponse(429, rateLimitBody), () => jsonResponse(200, responsesApiReply({ answer: "ok" })));
    assert.deepEqual(await testModel(net.fetchImpl).generate(request), { answer: "ok" });
    assert.equal(net.state.calls, 2);
  });

  it("honours the server's Retry-After header", async () => {
    const net = fakeNetwork(() => jsonResponse(429, rateLimitBody, { "retry-after": "2" }), () => jsonResponse(200, responsesApiReply({ answer: "ok" })));
    const sleeps: number[] = [];
    await testModel(net.fetchImpl, sleeps).generate(request);
    assert.deepEqual(sleeps, [2000]);
  });

  it("keeps a 'try again later' message for students", async () => {
    const net = fakeNetwork(() => jsonResponse(429, rateLimitBody));
    const error = await rejection(testModel(net.fetchImpl, [], 0).generate(request));
    assert.deepEqual(error.toSafeJson(), { status: "error", code: "rate_limited", message: "AI-assisted feedback is busy. Please try again in a few minutes." });
  });
});

describe("other retry decisions", () => {
  it("retries server errors (5xx)", async () => {
    const net = fakeNetwork(() => jsonResponse(503, { error: { message: "overloaded", type: "server_error", code: null } }), () => jsonResponse(200, responsesApiReply({ answer: "ok" })));
    assert.deepEqual(await testModel(net.fetchImpl).generate(request), { answer: "ok" });
    assert.equal(net.state.calls, 2);
  });

  it("does not retry bad requests (400) or invalid keys (401)", async () => {
    for (const [status, code] of [[400, "provider_error"], [401, "not_configured"]] as const) {
      const net = fakeNetwork(() => jsonResponse(status, { error: { message: "nope", type: "invalid_request_error", code: null } }));
      await assert.rejects(testModel(net.fetchImpl).generate(request), (e: unknown) => e instanceof AiError && e.code === code);
      assert.equal(net.state.calls, 1, `HTTP ${status} must not be retried`);
    }
  });

  it("classifies errors without a network", () => {
    assert.equal(isRetryable(new RateLimitError(429, creditsExhaustedBody.error, "x", new Headers())), false);
    assert.equal(isRetryable(new RateLimitError(429, rateLimitBody.error, "x", new Headers())), true);
    assert.equal(isRetryable(new APIConnectionTimeoutError()), true);
    assert.equal(isRetryable(new AuthenticationError(401, undefined, "x", new Headers())), false);
    assert.equal(toAiError(new RateLimitError(429, insufficientQuotaBody.error, "x", new Headers())).code, "quota_exhausted");
  });
});

describe("redactSecrets", () => {
  it("removes API keys and bearer tokens from log text", () => {
    const text = redactSecrets("key sk-proj-AbC123_xyz and Authorization: Bearer sk-live-999999 done");
    assert.doesNotMatch(text, /AbC123|999999/);
    assert.match(text, /sk-\[REDACTED\]/);
  });
});
