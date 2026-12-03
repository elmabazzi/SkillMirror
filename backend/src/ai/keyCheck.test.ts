import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkOpenAiKey } from "./keyCheck";

const FAKE_KEY = "sk-fake-for-tests"; // obviously not a real key

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "x-request-id": "req_test" } });

const modelsList = json(200, { object: "list", data: [{ id: "gpt-5-mini", object: "model", created: 0, owned_by: "openai" }] });
const invalidKey = json(401, { error: { message: `Incorrect API key provided: ${FAKE_KEY}.`, type: "invalid_request_error", param: null, code: "invalid_api_key" } });
const noCredits = json(429, {
  error: {
    message: "You have no credits remaining. Add credits to continue using the API at https://platform.openai.com/settings/organization/billing/.",
    type: "insufficient_quota",
    param: null,
    code: "credit_balance_exhausted",
  },
});
const rateLimited = json(429, { error: { message: "Rate limit reached.", type: "requests", param: null, code: "rate_limit_exceeded" } });
const accepted = json(200, {
  id: "resp_test", object: "response", created_at: 0, status: "incomplete", model: "gpt-5-mini",
  output: [], parallel_tool_calls: false, tool_choice: "auto", tools: [],
});

/** Fake OpenAI: answers per endpoint and records which endpoints were called. */
function fakeOpenAi(routes: { models?: () => Response; responses?: () => Response }) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string | URL | Request) => {
    const path = new URL(String(url)).pathname;
    calls.push(path);
    if (path.endsWith("/models") && routes.models) return routes.models();
    if (path.endsWith("/responses") && routes.responses) return routes.responses();
    throw new Error(`unexpected request to ${path}`);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

describe("checkOpenAiKey: key only (default, no generation)", () => {
  it("valid key: one free request to /models and nothing else", async () => {
    const api = fakeOpenAi({ models: () => modelsList.clone() });
    const result = await checkOpenAiKey({ apiKey: FAKE_KEY, model: "gpt-5-mini", fetch: api.fetchImpl });
    assert.equal(result.status, "valid");
    assert.equal(result.modelAvailable, true);
    assert.equal(result.requestsMade, 1);
    assert.deepEqual(api.calls, ["/v1/models"], "must not call /responses (no generation)");
  });

  it("invalid key: reported as invalid_key after one request, key not echoed", async () => {
    const api = fakeOpenAi({ models: () => invalidKey.clone() });
    const result = await checkOpenAiKey({ apiKey: FAKE_KEY, model: "gpt-5-mini", fetch: api.fetchImpl });
    assert.equal(result.status, "invalid_key");
    assert.deepEqual(api.calls, ["/v1/models"]);
    assert.ok(!JSON.stringify(result).includes(FAKE_KEY));
    assert.match(result.details ?? "", /HTTP 401/);
  });

  it("reports when the configured model is not available to the key", async () => {
    const api = fakeOpenAi({ models: () => modelsList.clone() });
    const result = await checkOpenAiKey({ apiKey: FAKE_KEY, model: "some-other-model", fetch: api.fetchImpl });
    assert.equal(result.status, "valid");
    assert.equal(result.modelAvailable, false);
  });

  it("no key: no request at all", async () => {
    const api = fakeOpenAi({});
    const result = await checkOpenAiKey({ apiKey: undefined, model: "gpt-5-mini", fetch: api.fetchImpl });
    assert.equal(result.status, "not_configured");
    assert.equal(result.requestsMade, 0);
    assert.deepEqual(api.calls, []);
  });

  it("does not retry on a temporary rate limit (inconclusive)", async () => {
    const api = fakeOpenAi({ models: () => rateLimited.clone() });
    const result = await checkOpenAiKey({ apiKey: FAKE_KEY, model: "gpt-5-mini", fetch: api.fetchImpl });
    assert.equal(result.status, "rate_limited");
    assert.equal(api.calls.length, 1);
  });
});

describe("checkOpenAiKey: with --credits (opt-in)", () => {
  it("valid key without credits: no_credits after exactly two requests", async () => {
    const api = fakeOpenAi({ models: () => modelsList.clone(), responses: () => noCredits.clone() });
    const result = await checkOpenAiKey({ apiKey: FAKE_KEY, model: "gpt-5-mini", checkCredits: true, fetch: api.fetchImpl });
    assert.equal(result.status, "no_credits");
    assert.equal(result.requestsMade, 2);
    assert.deepEqual(api.calls, ["/v1/models", "/v1/responses"], "no retry of the quota error");
    assert.match(result.details ?? "", /insufficient_quota\/credit_balance_exhausted/);
  });

  it("valid key with credits: valid_with_credits", async () => {
    const api = fakeOpenAi({ models: () => modelsList.clone(), responses: () => accepted.clone() });
    const result = await checkOpenAiKey({ apiKey: FAKE_KEY, model: "gpt-5-mini", checkCredits: true, fetch: api.fetchImpl });
    assert.equal(result.status, "valid_with_credits");
    assert.equal(result.requestsMade, 2);
  });

  it("invalid key: stops after /models and never sends the credit request", async () => {
    const api = fakeOpenAi({ models: () => invalidKey.clone(), responses: () => accepted.clone() });
    const result = await checkOpenAiKey({ apiKey: FAKE_KEY, model: "gpt-5-mini", checkCredits: true, fetch: api.fetchImpl });
    assert.equal(result.status, "invalid_key");
    assert.deepEqual(api.calls, ["/v1/models"]);
  });

  it("sends the smallest possible request, without storing it", async () => {
    let body: Record<string, unknown> = {};
    const api = fakeOpenAi({ models: () => modelsList.clone() });
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith("/responses")) {
        body = JSON.parse(String(init?.body));
        return accepted.clone();
      }
      return api.fetchImpl(url, init);
    }) as typeof fetch;
    await checkOpenAiKey({ apiKey: FAKE_KEY, model: "gpt-5-mini", checkCredits: true, fetch: fetchImpl });
    assert.equal(body.max_output_tokens, 16);
    assert.equal(body.store, false);
    assert.equal(body.input, "Reply with OK.");
  });
});
