// Checks for the submission form: the same rules and messages as the API
// (backend services/submissions.ts, codeArchive.ts, github.ts), so the student sees the
// same thing either way. The API checks everything again; it is the authority. A rejected
// submission never uses an attempt (BR-5).

export const MAX_DELIVERABLE_CHARS = 10_000;
export const MAX_AI_DESCRIPTION_CHARS = 2_000;
/** The API's default upload limit (MAX_UPLOAD_MB). The API enforces its own value. */
export const MAX_ZIP_MB = 10;
export const MAX_ZIP_BYTES = MAX_ZIP_MB * 1024 * 1024;

export type CodeKind = "repository" | "zip";
export type AiChoice = "no" | "yes";

export type SubmissionForm = {
  codeKind: CodeKind | null;
  repoUrl: string;
  zip: File | null;
  deliverables: Record<string, string>;
  aiUsed: AiChoice | null;
  aiUseDescription: string;
};

/** Keyed by the API's field names: code, repoUrl, zip, writtenDeliverables.<key>, aiUsed, aiUseDescription. */
export type SubmissionErrors = Partial<Record<string, string>>;

export const emptySubmissionForm = (required: string[]): SubmissionForm => ({
  codeKind: null,
  repoUrl: "",
  zip: null,
  deliverables: Object.fromEntries(required.map((key) => [key, ""])),
  aiUsed: null,
  aiUseDescription: "",
});

// The API's pattern (backend services/github.ts): https://github.com/<owner>/<repo>
const GITHUB_REPO = /^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})\/?$/;

export function isGithubRepoUrl(url: string): boolean {
  const match = GITHUB_REPO.exec(url.trim());
  if (!match) return false;
  const repo = match[2]!.replace(/\.git$/, "");
  return Boolean(repo) && !repo.startsWith(".");
}

export const messages = {
  codeMissing: "Add a GitHub repository link or a ZIP file of your code.",
  repoInvalid: "Use a public GitHub link like https://github.com/your-name/your-repo.",
  zipType: "This is not a valid ZIP file.",
  zipTooLarge: `The ZIP file is larger than ${MAX_ZIP_MB} MB.`,
  deliverableMissing: "This written deliverable is required.",
  tooLong: (max: number) => `Use at most ${max.toLocaleString("en")} characters.`,
  aiUsedMissing: "Tell us whether you used AI tools for this task.",
  aiDescriptionMissing: "Describe how you used AI tools.",
} as const;

export function validateSubmission(form: SubmissionForm, required: string[]): SubmissionErrors {
  const errors: SubmissionErrors = {};
  if (form.codeKind === null) errors.code = messages.codeMissing;
  else if (form.codeKind === "repository") {
    if (!form.repoUrl.trim()) errors.code = messages.codeMissing;
    else if (!isGithubRepoUrl(form.repoUrl)) errors.repoUrl = messages.repoInvalid;
  } else if (!form.zip) errors.code = messages.codeMissing;
  else if (!form.zip.name.toLowerCase().endsWith(".zip")) errors.zip = messages.zipType;
  else if (form.zip.size > MAX_ZIP_BYTES) errors.zip = messages.zipTooLarge;

  for (const key of required) {
    const value = (form.deliverables[key] ?? "").trim();
    if (!value) errors[`writtenDeliverables.${key}`] = messages.deliverableMissing;
    else if (value.length > MAX_DELIVERABLE_CHARS) errors[`writtenDeliverables.${key}`] = messages.tooLong(MAX_DELIVERABLE_CHARS);
  }

  if (form.aiUsed === null) errors.aiUsed = messages.aiUsedMissing;
  else if (form.aiUsed === "yes") {
    const description = form.aiUseDescription.trim();
    if (!description) errors.aiUseDescription = messages.aiDescriptionMissing;
    else if (description.length > MAX_AI_DESCRIPTION_CHARS) errors.aiUseDescription = messages.tooLong(MAX_AI_DESCRIPTION_CHARS);
  }
  return errors;
}

/**
 * The multipart body, exactly as the API expects it. Only the chosen code source is sent
 * (never both); the AI-use description only when AI was used. No user id: the API takes
 * it from the session.
 */
export function toFormData(form: SubmissionForm, versionId: number, required: string[]): FormData {
  const data = new FormData();
  data.append("simulationVersionId", String(versionId));
  data.append("writtenDeliverables", JSON.stringify(Object.fromEntries(required.map((key) => [key, (form.deliverables[key] ?? "").trim()]))));
  data.append("aiUsed", form.aiUsed === "yes" ? "true" : "false");
  if (form.aiUsed === "yes") data.append("aiUseDescription", form.aiUseDescription.trim());
  if (form.codeKind === "repository") data.append("repoUrl", form.repoUrl.trim());
  if (form.codeKind === "zip" && form.zip) data.append("zip", form.zip, form.zip.name);
  return data;
}

/** The element each API field's error links to (ErrorSummary); null → a form-level message. */
export function fieldIdFor(field: string, form: Pick<SubmissionForm, "codeKind">): string | null {
  if (field === "code") return form.codeKind === "zip" ? "submission-zip" : form.codeKind === "repository" ? "submission-repo" : "submission-code-repository";
  if (field === "repoUrl") return "submission-repo";
  if (field === "zip") return "submission-zip";
  if (field === "aiUsed") return "submission-ai-no";
  if (field === "aiUseDescription") return "submission-ai-description";
  const deliverable = /^writtenDeliverables\.([a-z_]+)$/.exec(field);
  return deliverable ? `submission-deliverable-${deliverable[1]}` : null;
}

/** Errors in the order of the form, for the summary. */
export function orderedErrors(errors: SubmissionErrors, required: string[]): [string, string][] {
  const order = ["code", "repoUrl", "zip", ...required.map((k) => `writtenDeliverables.${k}`), "aiUsed", "aiUseDescription"];
  return order.flatMap((field) => (errors[field] ? [[field, errors[field]!] as [string, string]] : []));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
