// Checks whether the OpenAI API key in backend/.env works, without generating feedback.
//
//   npm run ai:check --prefix backend                 # 1 free request (GET /v1/models), no generation
//   npm run ai:check --prefix backend -- --credits    # + 1 minimal request to detect missing credits
//
// The key itself is never printed.

import { checkOpenAiKey } from "../src/ai/keyCheck";
import { config } from "../src/config";

const checkCredits = process.argv.includes("--credits");

const result = await checkOpenAiKey({ apiKey: config.openai.apiKey, model: config.openai.model, checkCredits });

const icons: Record<string, string> = {
  valid: "OK",
  valid_with_credits: "OK",
  invalid_key: "INVALID KEY",
  no_credits: "NO CREDITS",
  not_configured: "NOT CONFIGURED",
  permission_denied: "NO PERMISSION",
  rate_limited: "TRY AGAIN",
  error: "INCONCLUSIVE",
};

console.log(`OpenAI key check (${checkCredits ? "key + credits" : "key only, no generation"})`);
console.log(`Result:   ${icons[result.status]} (${result.status})`);
console.log(`Meaning:  ${result.message}`);
console.log(`Model:    ${config.openai.model}${result.modelAvailable === null ? "" : result.modelAvailable ? " (available)" : " (NOT available to this key)"}`);
console.log(`Requests: ${result.requestsMade} sent to OpenAI`);
if (result.details) console.log(`Details:  ${result.details}`);
if (result.status === "valid" && !checkCredits) {
  console.log("Tip:      add -- --credits to also check credits (one minimal request; free if the account has none).");
}

process.exitCode = result.status === "valid" || result.status === "valid_with_credits" ? 0 : 1;
