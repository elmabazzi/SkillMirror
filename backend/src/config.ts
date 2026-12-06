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

function listFromEnv(name: string, fallback: string[]): string[] {
  const value = process.env[name]?.trim();
  if (!value) return fallback;
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

const isProduction = process.env.NODE_ENV === "production";

export const config = {
  isProduction,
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

  // Sign-in (Better Auth, server-side). The secret signs session cookies; it is checked
  // when the auth instance is created (src/auth/auth.ts), so the server refuses to start without it.
  auth: {
    secret: process.env.BETTER_AUTH_SECRET?.trim() || undefined,
    baseURL: process.env.BETTER_AUTH_URL?.trim() || `http://localhost:${process.env.PORT ?? 3000}`,
    sessionTtlSeconds: numberFromEnv("SESSION_TTL_DAYS", 7) * 24 * 60 * 60,
    // Browsers on these origins may send state-changing requests (our Origin check).
    allowedOrigins: listFromEnv("ALLOWED_ORIGINS", ["http://localhost:5173"]),
    // Secure cookies need HTTPS, so they are on only in production.
    secureCookies: isProduction,
  },

  // Flow 1 submissions. Code archives (uploaded ZIPs and downloaded GitHub archives)
  // are kept as <uploadsPath>/<submissionId>.zip so evaluation can be retried (git-ignored).
  submissions: {
    uploadsPath: path.resolve(process.env.UPLOADS_PATH ?? "data/uploads"),
    maxUploadBytes: numberFromEnv("MAX_UPLOAD_MB", 10) * 1024 * 1024,
    githubTimeoutMs: 20_000,
  },

  // BR-6: share of evaluations randomly sent to human spot checks during the pilot.
  spotCheckRate: Math.min(1, Math.max(0, Number(process.env.AI_SPOT_CHECK_RATE ?? 0.1) || 0)),
};
