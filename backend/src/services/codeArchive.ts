import { unzipSync } from "fflate";
import { type CodeFile, submissionLimits } from "../ai/submissionFeedback";

// Turns a submitted code archive (uploaded ZIP or downloaded GitHub archive) into the
// text files the AI evaluation reads. Used at submission time (so a problem is found
// before an attempt is used) and again at evaluation time, with the same result.
//
// Safety:
// - nothing is written to disk from the archive; files are read in memory only
// - absolute paths, ".." segments and other odd paths are refused
// - each entry's declared size is checked BEFORE it is decompressed; fflate never
//   decompresses past the declared size, so a "ZIP bomb" cannot use more memory
// - limits on entries and sizes; the per-file, file-count and total limits are the AI
//   service's own (submissionLimits), so every accepted submission can be evaluated

export const archiveLimits = {
  maxEntries: 500,
  /** Bytes; UTF-8 needs at most 4 bytes per character. */
  maxFileBytes: submissionLimits.maxFileChars * 4,
  maxTotalUncompressedBytes: 20 * 1024 * 1024,
} as const;

/** Only text sources a junior frontend task consists of. */
const SOURCE_EXTENSIONS = new Set([".html", ".css", ".js", ".jsx", ".ts", ".tsx", ".json", ".md"]);
/** Folders with installed, generated or version-control files. */
const SKIPPED_FOLDERS = new Set(["node_modules", ".git", "dist", "build", "coverage", ".next", ".vite"]);
/** Generated files that would only waste the size budget. */
const SKIPPED_FILES = new Set(["package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml"]);

export class ArchiveError extends Error {
  constructor(readonly publicMessage: string) {
    super(publicMessage);
    this.name = "ArchiveError";
  }
}

function extension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** Splits and checks an archive path. Returns null for directory entries. */
function safeSegments(rawName: string): string[] | null {
  if (rawName.endsWith("/")) return null;
  const name = rawName.replace(/\\/g, "/");
  if (name.startsWith("/") || /^[a-zA-Z]:/.test(name) || /[\0\r\n]/.test(name)) {
    throw new ArchiveError("The ZIP file contains an unsafe file path.");
  }
  const segments = name.split("/").filter((s) => s !== "" && s !== ".");
  if (segments.some((s) => s === "..")) throw new ArchiveError("The ZIP file contains an unsafe file path.");
  return segments;
}

/** Text files of the archive, ready for the AI evaluation. Throws ArchiveError with a student-facing message. */
export function extractCodeFiles(bytes: Uint8Array): CodeFile[] {
  if (!isZip(bytes)) throw new ArchiveError("This is not a valid ZIP file.");

  const kept: { segments: string[]; name: string }[] = [];
  let entries = 0;
  let declaredTotal = 0;
  let problem: string | undefined;

  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(bytes, {
      filter: (file) => {
        if (problem) return false;
        entries += 1;
        if (entries > archiveLimits.maxEntries) {
          problem = `The ZIP file has more than ${archiveLimits.maxEntries} entries. Remove installed or generated folders.`;
          return false;
        }
        let segments: string[] | null;
        try {
          segments = safeSegments(file.name);
        } catch (error) {
          problem = (error as ArchiveError).publicMessage;
          return false;
        }
        if (!segments || segments.length === 0) return false;
        const fileName = segments.at(-1)!;
        if (segments.some((s) => SKIPPED_FOLDERS.has(s)) || SKIPPED_FILES.has(fileName)) return false;
        if (!SOURCE_EXTENSIONS.has(extension(fileName))) return false;

        if (file.originalSize > archiveLimits.maxFileBytes) {
          problem = `The file ${segments.join("/")} is too large to review (over ${submissionLimits.maxFileChars.toLocaleString("en")} characters).`;
          return false;
        }
        declaredTotal += file.originalSize;
        if (declaredTotal > archiveLimits.maxTotalUncompressedBytes) {
          problem = "The ZIP file is too large once unpacked.";
          return false;
        }
        kept.push({ segments, name: file.name });
        return true;
      },
    });
  } catch {
    throw new ArchiveError("The ZIP file could not be read. Create it again and re-upload it.");
  }
  if (problem) throw new ArchiveError(problem);

  // GitHub archives (and many hand-made ZIPs) put everything in one top folder: drop it.
  const firstTop = kept[0]?.segments[0];
  const sharedTop = kept.length > 0 && kept.every((k) => k.segments.length > 1 && k.segments[0] === firstTop);

  const decoder = new TextDecoder("utf-8", { fatal: true });
  const files: CodeFile[] = [];
  for (const { segments, name } of kept) {
    const filePath = (sharedTop ? segments.slice(1) : segments).join("/");
    if (filePath.length > submissionLimits.maxPathLength) {
      throw new ArchiveError(`The file path ${filePath.slice(0, 60)}… is too long.`);
    }
    let content: string;
    try {
      content = decoder.decode(raw[name]!);
    } catch {
      throw new ArchiveError(`The file ${filePath} is not a UTF-8 text file.`);
    }
    if (content.length > submissionLimits.maxFileChars) {
      throw new ArchiveError(`The file ${filePath} is too large to review (over ${submissionLimits.maxFileChars.toLocaleString("en")} characters).`);
    }
    files.push({ path: filePath, content });
  }

  if (files.length === 0) {
    throw new ArchiveError("No source files found. Include your HTML, CSS, JavaScript or TypeScript files.");
  }
  if (files.length > submissionLimits.maxCodeFiles) {
    throw new ArchiveError(
      `The ZIP file has ${files.length} source files; the limit is ${submissionLimits.maxCodeFiles}. Include only the project's own source files.`,
    );
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return files;
}

/** Characters the AI evaluation will read; must stay within submissionLimits.maxTotalChars with the deliverables. */
export function totalChars(files: CodeFile[], writtenDeliverables: Record<string, string>): number {
  return (
    files.reduce((sum, f) => sum + f.content.length, 0) +
    Object.values(writtenDeliverables).reduce((sum, text) => sum + text.length, 0)
  );
}
