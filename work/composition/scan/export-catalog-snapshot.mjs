// Export catalog/references.json from a specific Git object (the 03 handoff commit) to a temp path and verify the
// bytes/hash, so the extraction and mapping scripts receive an explicit, fixed input instead of searching ignored dirs.
//
//   node work/composition/scan/export-catalog-snapshot.mjs --commit <full SHA> [--out work/tmp/composition/catalog-verified.json] [--repo <main code-fx repo>]
//
// Default repo: sibling main checkout (resolve(WT, "..", "..", "code-fx")); path inside the repo: catalog/references.json.
// Prints the byte size and SHA-256; exits non-zero if the object cannot be read or is not valid JSON.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WT = path.resolve(HERE, "..", "..", "..");
const args = process.argv.slice(2);
const argOf = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const COMMIT = argOf("--commit", "");
if (!/^[0-9a-f]{40}$/i.test(COMMIT)) {
  console.error("export-catalog-snapshot: --commit must be the full 40-char handoff SHA");
  process.exit(2);
}
const repo = path.resolve(argOf("--repo", path.resolve(WT, "..", "..", "code-fx")));
const out = path.resolve(argOf("--out", path.join(WT, "work", "tmp", "composition", "catalog-verified.json")));
const file = "catalog/references.json";

let raw;
try {
  raw = execFileSync("git", ["-C", repo, "show", `${COMMIT}:${file}`], { maxBuffer: 256 * 1024 * 1024 });
} catch (e) {
  console.error(`export-catalog-snapshot: git show ${COMMIT}:${file} failed in ${repo}: ${e.message}`);
  process.exit(2);
}
const text = raw.toString("utf8").replace(/^\uFEFF/, "");
const json = JSON.parse(text);
const projects = json.projects ?? [];
const effects = projects.reduce((n, p) => n + (p.effects?.length ?? 0), 0);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, raw);
const sha256 = createHash("sha256").update(raw).digest("hex");
console.log(JSON.stringify({ repo, commit: COMMIT, file, out, bytes: raw.length, sha256, projects: projects.length, effects }, null, 2));
if (!projects.length) {
  console.error("export-catalog-snapshot: exported catalog has no projects");
  process.exit(1);
}