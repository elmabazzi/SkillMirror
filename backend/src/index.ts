import { selectEvaluator } from "./ai/placeholderEvaluator";
import { createApp } from "./app";
import { createAuth } from "./auth/auth";
import { config } from "./config";
import { db, sqlite } from "./db/client";

let auth;
try {
  auth = createAuth(db);
} catch (error) {
  // e.g. BETTER_AUTH_SECRET missing: refuse to start, with a clear message.
  console.error(`Cannot start SkillMirror API: ${(error as Error).message}`);
  sqlite.close();
  process.exit(1);
}

// AI_EVALUATOR picks the evaluator once: the real OpenAI model (default) or, in local
// development only, the placeholder evaluator. Never a silent fallback between them.
let evaluator;
try {
  evaluator = selectEvaluator();
} catch (error) {
  console.error(`Cannot start SkillMirror API: ${(error as Error).message}`);
  sqlite.close();
  process.exit(1);
}
if (evaluator.kind === "dev-placeholder") {
  console.warn(
    "⚠ AI_EVALUATOR=dev-placeholder: submissions get PLACEHOLDER development feedback, not real AI feedback. Local development only.",
  );
}

const app = createApp({ db, auth, allowedOrigins: config.auth.allowedOrigins, getModel: evaluator.getModel });

const server = app.listen(config.port, () => {
  console.log(`SkillMirror API listening on http://localhost:${config.port}`);
  console.log(`Health check: http://localhost:${config.port}/health`);
});

// Close the server and the database cleanly on Ctrl+C or when stopped.
function shutdown() {
  server.close(() => {
    sqlite.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
