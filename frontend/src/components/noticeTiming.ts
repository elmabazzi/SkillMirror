// Notice tones and timings (Notice.tsx), in their own file so tests and pages can use them.

export type NoticeTone = "success" | "info" | "error";

/** How long each tone stays before it fades out on its own (errors longest, to be read). */
export const NOTICE_DURATIONS: Record<NoticeTone, number> = { success: 4500, info: 5000, error: 8000 };
/** The fade-out; matches --duration-base in tokens.css. Skipped with reduced motion. */
export const NOTICE_FADE_MS = 250;
