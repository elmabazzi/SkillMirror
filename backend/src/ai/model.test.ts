import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { APIConnectionTimeoutError, AuthenticationError, RateLimitError } from "openai/core/error";
import { z } from "zod";
import { config } from "../config";
import { AiError } from "./errors";
import { createOpenAiModel, getStructuredModel, toAiError } from "./model";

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
