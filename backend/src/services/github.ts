// Downloads the code of a public GitHub repository as a ZIP archive.
// Only links of the form https://github.com/<owner>/<repo> are accepted, and the
// archive is always fetched from one fixed host (codeload.github.com), with redirects
// refused, a timeout and a size cap, so a student-supplied link cannot make the
// server request anything else (SSRF).

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const GITHUB_REPO = /^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})\/?$/;

export class RepositoryError extends Error {
  constructor(readonly publicMessage: string) {
    super(publicMessage);
    this.name = "RepositoryError";
  }
}

/** Owner and repository name of a GitHub link, or null if the link is not accepted. */
export function parseGithubRepoUrl(url: string): { owner: string; repo: string } | null {
  const match = GITHUB_REPO.exec(url.trim());
  if (!match) return null;
  const owner = match[1]!;
  const repo = match[2]!.replace(/\.git$/, "");
  if (!repo || repo === "." || repo === ".." || repo.startsWith(".")) return null;
  return { owner, repo };
}

/** The canonical link stored with the submission. */
export function canonicalRepoUrl({ owner, repo }: { owner: string; repo: string }): string {
  return `https://github.com/${owner}/${repo}`;
}

export async function downloadGithubArchive(
  repoRef: { owner: string; repo: string },
  { fetchImpl, maxBytes, timeoutMs }: { fetchImpl: FetchLike; maxBytes: number; timeoutMs: number },
): Promise<Uint8Array> {
  const url = `https://codeload.github.com/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/zip/HEAD`;
  const unavailable = new RepositoryError(
    "We couldn't download this repository. Check that the link is right and the repository is public.",
  );

  let response: Response;
  try {
    response = await fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw unavailable;
  }
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw unavailable;
  }

  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body.cancel().catch(() => {});
    throw new RepositoryError(tooLarge(maxBytes));
  }

  // Read the body in chunks and stop as soon as it is over the cap.
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new RepositoryError(tooLarge(maxBytes));
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RepositoryError) throw error;
    throw unavailable;
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function tooLarge(maxBytes: number) {
  return `This repository is larger than ${Math.round(maxBytes / (1024 * 1024))} MB. Submit a ZIP of the project's source files instead.`;
}
