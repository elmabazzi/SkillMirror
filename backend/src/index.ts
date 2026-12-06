import { getStructuredModel } from "./ai/model";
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

const app = createApp({ db, auth, allowedOrigins: config.auth.allowedOrigins, getModel: getStructuredModel });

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
