import { describe, expect, test } from "vitest";
import {
  emptySubmissionForm,
  fieldIdFor,
  isGithubRepoUrl,
  MAX_ZIP_BYTES,
  messages,
  type SubmissionForm,
  toFormData,
  validateSubmission,
} from "./submissionValidation";

// The same rules and messages as the API (backend services/submissions.ts).

const required = ["bug_notes", "pr_description"];
const zip = (name = "work.zip", size = 1000) => {
  const file = new File(["x"], name, { type: "application/zip" });
  Object.defineProperty(file, "size", { value: size });
  return file;
};
const valid = (patch: Partial<SubmissionForm> = {}): SubmissionForm => ({
  ...emptySubmissionForm(required),
  codeKind: "repository",
  repoUrl: " https://github.com/test-user/test-repo ",
  deliverables: { bug_notes: " notes ", pr_description: "pr" },
  aiUsed: "no",
  ...patch,
});
const entries = (data: FormData) => Object.fromEntries([...data.entries()].map(([k, v]) => [k, typeof v === "string" ? v : `file:${v.name}`]));

describe("validateSubmission", () => {
  test("an empty form: code, every deliverable and the AI declaration", () => {
    expect(validateSubmission(emptySubmissionForm(required), required)).toEqual({
      code: messages.codeMissing,
      "writtenDeliverables.bug_notes": messages.deliverableMissing,
      "writtenDeliverables.pr_description": messages.deliverableMissing,
      aiUsed: messages.aiUsedMissing,
    });
  });

  test("a valid form has no errors", () => {
    expect(validateSubmission(valid(), required)).toEqual({});
    expect(validateSubmission(valid({ codeKind: "zip", zip: zip() }), required)).toEqual({});
  });

  test("GitHub links follow the API's pattern", () => {
    for (const ok of ["https://github.com/a/b", "https://github.com/a-b/c.d_e/", "https://github.com/a/b.git"]) expect(isGithubRepoUrl(ok)).toBe(true);
    for (const bad of ["http://github.com/a/b", "https://gitlab.com/a/b", "https://github.com/a", "https://github.com/a/b/tree/main", "https://github.com/a/.hidden"])
      expect(isGithubRepoUrl(bad)).toBe(false);
    expect(validateSubmission(valid({ repoUrl: "https://gitlab.com/a/b" }), required)).toEqual({ repoUrl: messages.repoInvalid });
    expect(validateSubmission(valid({ repoUrl: "  " }), required)).toEqual({ code: messages.codeMissing });
  });

  test("ZIP: chosen, a .zip, at most 10 MB", () => {
    expect(validateSubmission(valid({ codeKind: "zip", zip: null }), required)).toEqual({ code: messages.codeMissing });
    expect(validateSubmission(valid({ codeKind: "zip", zip: zip("work.rar") }), required)).toEqual({ zip: messages.zipType });
    expect(validateSubmission(valid({ codeKind: "zip", zip: zip("a.zip", MAX_ZIP_BYTES) }), required)).toEqual({});
    expect(validateSubmission(valid({ codeKind: "zip", zip: zip("a.zip", MAX_ZIP_BYTES + 1) }), required)).toEqual({ zip: "The ZIP file is larger than 10 MB." });
  });

  test("deliverables: required after trimming, at most 10,000 characters", () => {
    expect(validateSubmission(valid({ deliverables: { bug_notes: "   ", pr_description: "x".repeat(10_000) } }), required)).toEqual({
      "writtenDeliverables.bug_notes": messages.deliverableMissing,
    });
    expect(validateSubmission(valid({ deliverables: { bug_notes: "a", pr_description: "x".repeat(10_001) } }), required)).toEqual({
      "writtenDeliverables.pr_description": "Use at most 10,000 characters.",
    });
  });

  test("AI use: a description is required when AI was used, at most 2,000 characters", () => {
    expect(validateSubmission(valid({ aiUsed: "yes", aiUseDescription: " " }), required)).toEqual({ aiUseDescription: messages.aiDescriptionMissing });
    expect(validateSubmission(valid({ aiUsed: "yes", aiUseDescription: "x".repeat(2_001) }), required)).toEqual({ aiUseDescription: "Use at most 2,000 characters." });
    expect(validateSubmission(valid({ aiUsed: "no", aiUseDescription: "" }), required)).toEqual({});
  });
});

describe("toFormData", () => {
  test("a repository: only the link, trimmed answers, no AI description when not used, no user id", () => {
    expect(entries(toFormData(valid({ zip: zip(), aiUseDescription: "left over" }), 20, required))).toEqual({
      simulationVersionId: "20",
      writtenDeliverables: JSON.stringify({ bug_notes: "notes", pr_description: "pr" }),
      aiUsed: "false",
      repoUrl: "https://github.com/test-user/test-repo",
    });
  });

  test("a ZIP: only the file (never both), and the AI description when used", () => {
    expect(entries(toFormData(valid({ codeKind: "zip", zip: zip(), aiUsed: "yes", aiUseDescription: " explained " }), 20, required))).toEqual({
      simulationVersionId: "20",
      writtenDeliverables: JSON.stringify({ bug_notes: "notes", pr_description: "pr" }),
      aiUsed: "true",
      aiUseDescription: "explained",
      zip: "file:work.zip",
    });
  });
});

describe("fieldIdFor", () => {
  test("API fields map to the form's elements; others are form-level", () => {
    expect(fieldIdFor("code", { codeKind: null })).toBe("submission-code-repository");
    expect(fieldIdFor("code", { codeKind: "zip" })).toBe("submission-zip");
    expect(fieldIdFor("repoUrl", { codeKind: "repository" })).toBe("submission-repo");
    expect(fieldIdFor("writtenDeliverables.bug_notes", { codeKind: null })).toBe("submission-deliverable-bug_notes");
    expect(fieldIdFor("aiUsed", { codeKind: null })).toBe("submission-ai-no");
    expect(fieldIdFor("simulationVersionId", { codeKind: null })).toBeNull();
    expect(fieldIdFor("form", { codeKind: null })).toBeNull();
  });
});
