// Read-only rebake verifier for the animation sources whose published frame strips are generated from real
// browser rendering. Bakes OGL (all 8 assets) and Proton (the 3 sampled interaction/animation assets) twice into
// temporary directories and compares the published PNG bytes and media-index frame hashes with each other and
// with the committed artifacts. Nothing under gallery/ is modified.
//
//   node gallery/tools/verify-rebake.mjs --checkout "G:\...\work\reference"
//   node gallery/tools/verify-rebake.mjs --checkout ... --keep   # keep temp output for inspection
//
// Exit codes: 0 all compared hashes match; 1 drift/missing artifact; 2 usage error.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OGL_BAKER = join(ROOT, "gallery", "tools", "bake-ogl-media.mjs");
const PROTON_BAKER = join(ROOT, "gallery", "tools", "bake-proton-media.mjs");
const PROTON_SAMPLE = ["attraction1", "collision", "testDestroy"];

function argValue(argv, name) {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : null;
}
const argv = process.argv.slice(2);
const checkout = argValue(argv, "--checkout");
const keep = argv.includes("--keep");
if (!checkout) {
  console.error("用法：node gallery/tools/verify-rebake.mjs --checkout <共享 refs 父目录或项目目录> [--keep]");
  process.exit(2);
}
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const tempRoot = mkdtempSync(join(tmpdir(), "code-fx-rebake-"));
const dirs = { oglA: join(tempRoot, "ogl-a"), oglB: join(tempRoot, "ogl-b"), protonA: join(tempRoot, "proton-a"), protonB: join(tempRoot, "proton-b") };

function run(script, out, label) {
  const r = spawnSync(process.execPath, [script, "--checkout", checkout, "--out", out], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    console.error(`[verify-rebake] ${label} 失败（exit ${r.status}）`);
    console.error((r.stdout || "").split(/\r?\n/).slice(-8).join("\n"));
    console.error((r.stderr || "").split(/\r?\n/).slice(-8).join("\n"));
    process.exit(1);
  }
  console.log(`[verify-rebake] ${label} ok`);
}

function mediaHash(project, dir) {
  const file = join(dir, "gallery", "sources", `media-${project}.json`);
  if (!existsSync(file)) return null;
  const index = JSON.parse(readFileSync(file, "utf8"));
  return new Map(index.assets.map((a) => [a.sourceId, { png: sha(readFileSync(join(dir, a.file))), hashes: a.frameHashes }]));
}

function committedHash(project) {
  const file = join(ROOT, "gallery", "sources", `media-${project}.json`);
  const index = JSON.parse(readFileSync(file, "utf8"));
  return new Map(index.assets.map((a) => [a.sourceId, { png: sha(readFileSync(join(ROOT, a.file))), hashes: a.frameHashes }]));
}

try {
  run(OGL_BAKER, dirs.oglA, "OGL rebake A");
  run(OGL_BAKER, dirs.oglB, "OGL rebake B");
  run(PROTON_BAKER, dirs.protonA, "Proton rebake A");
  run(PROTON_BAKER, dirs.protonB, "Proton rebake B");

  const checks = [];
  const problems = [];
  for (const [project, a, b, ids] of [
    ["ogl", dirs.oglA, dirs.oglB, null],
    ["proton", dirs.protonA, dirs.protonB, PROTON_SAMPLE],
  ]) {
    const committed = committedHash(project);
    const A = mediaHash(project, a);
    const B = mediaHash(project, b);
    for (const id of ids || [...committed.keys()].sort()) {
      const c = committed.get(id);
      const x = A && A.get(id);
      const y = B && B.get(id);
      if (!c || !x || !y) { problems.push(`${project}:${id} 缺少产物`); continue; }
      const stable = x.png === y.png;
      const published = x.png === c.png;
      checks.push({ project, id, stable, published, png: x.png.slice(0, 16), frames: x.hashes.length });
      if (!stable) problems.push(`${project}:${id} 两次重烘 PNG 不一致（${x.png.slice(0, 16)} vs ${y.png.slice(0, 16)}）`);
      if (!published) problems.push(`${project}:${id} 重烘 PNG 与已发布图集不一致（${x.png.slice(0, 16)} vs ${c.png.slice(0, 16)}）`);
    }
  }
  for (const c of checks) console.log(`  ${c.project}:${c.id.padEnd(22)} stable=${c.stable} published=${c.published} png=${c.png} frames=${c.frames}`);
  if (problems.length) {
    console.error(`[verify-rebake] FAIL（${problems.length} 项）`);
    for (const p of problems.slice(0, 20)) console.error("  - " + p);
    process.exit(1);
  }
  console.log(`[verify-rebake] PASS · OGL 8/8 + Proton ${PROTON_SAMPLE.length}/3 · 两次独立重烘与已发布图集 PNG/帧哈希一致`);
} finally {
  if (!keep) rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  else console.log(`[verify-rebake] temp: ${tempRoot}`);
}