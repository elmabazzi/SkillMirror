// Packs the S2 starter project (content/s2-fix-it-in-production/starter/) into
// frontend/public/starters/<content id>.zip, which the brief links to (starter_url).
// Reproducible: files in sorted order with a fixed timestamp, so the same sources give
// the same ZIP. Installed and generated folders are left out.
//
//   npm run content:pack-starter --prefix backend

import { readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { zipSync, type Zippable } from "fflate";
import { S2_CONTENT_ID } from "../src/content/s2FixItInProduction";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const sourceDir = path.join(repoRoot, "content/s2-fix-it-in-production/starter");
const outFile = path.join(repoRoot, "frontend/public/starters", `${S2_CONTENT_ID}.zip`);
const SKIP = new Set(["node_modules", "dist", ".vite", "coverage", "package-lock.json"]);
const FOLDER = "fernbrook-shop";
const FIXED_DATE = new Date("2026-01-01T00:00:00Z");

function collect(dir: string, prefix: string, files: [string, Uint8Array][]) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const name = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) collect(full, name, files);
    else files.push([name, readFileSync(full)]);
  }
}

const files: [string, Uint8Array][] = [];
collect(sourceDir, FOLDER, files);
const zippable: Zippable = {};
for (const [name, bytes] of files) zippable[name] = [bytes, { mtime: FIXED_DATE }];
mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, zipSync(zippable, { level: 9 }));
console.log(`Packed ${files.length} files into ${path.relative(repoRoot, outFile)}`);
