// The starter project's download. Starters are ZIP files the website serves itself
// (frontend/public/starters/, built by `npm run content:pack-starter --prefix backend`).
// Only such a local path becomes a download link: anything else (an outside site, a
// leftover placeholder) is treated as "not available" rather than sending students away.

const LOCAL_STARTER = /^\/starters\/([a-z0-9][a-z0-9-]*\.zip)$/;

/** The link and the file name to save as, or null when the version has no usable starter. */
export function starterDownload(url: string): { href: string; filename: string } | null {
  const match = LOCAL_STARTER.exec(url);
  return match ? { href: url, filename: match[1]! } : null;
}
