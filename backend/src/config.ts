import fs from "node:fs";
import path from "node:path";

// Settings come from environment variables, with defaults so a fresh clone runs without setup.
// Relative paths are resolved from the backend folder (npm scripts run there).

// Optional local secrets file (git-ignored). Variables already set in the environment win.
const envFile = path.resolve(".env");
if (fs.existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

function numberFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databasePath: path.resolve(process.env.DATABASE_PATH ?? "data/skillmirror.db"),
  migrationsFolder: path.resolve("drizzle"),

  // AI-assisted feedback (server-side only). Without a key the API still runs;
  // AI features report "not configured" instead of calling OpenAI.
  openai: {
    apiKey: process.env.OPENAI_API_KEY?.trim() || undefined,
    model: process.env.OPENAI_MODEL?.trim() || "gpt-5-mini",
    timeoutMs: numberFromEnv("OPENAI_TIMEOUT_MS", 90_000),
    maxOutputTokens: numberFromEnv("OPENAI_MAX_OUTPUT_TOKENS", 8_000),
  },

  // BR-6: share of evaluations randomly sent to human spot checks during the pilot.
  spotCheckRate: Math.min(1, Math.max(0, Number(process.env.AI_SPOT_CHECK_RATE ?? 0.1) || 0)),
};
