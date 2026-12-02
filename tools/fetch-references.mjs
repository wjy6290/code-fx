#!/usr/bin/env node
// Fetch reference projects on demand (docs/07). Nothing here is vendored into the repo:
// everything lands in work/reference/ (gitignored) and can be deleted at any time.
//
//   node tools/fetch-references.mjs --list
//   node tools/fetch-references.mjs --only pixelfx jeff-fx-forge
//   node tools/fetch-references.mjs --category pixel
//   node tools/fetch-references.mjs --all --depth 1
//   node tools/fetch-references.mjs --only jeff-fx-forge --pinned --out work/reference
//   node tools/fetch-references.mjs --only pixi --proxy http://127.0.0.1:11047   # flaky network
//
// Default: shallow clone (depth 1) of the default branch. Existing checkouts are verified
// (origin URL + HEAD) but never modified unless --update or --pinned asks for it.
// --pinned reads the locked commit SHA per project from catalog/references.json and checks
// that exact commit out (shallow SHA fetch), so every checkout is bit-for-bit reproducible.
//
// Local changes in an existing checkout are never thrown away: if HEAD already matches the pinned
// SHA the checkout is left completely untouched; otherwise the tool first proves that the user's
// staged / unstaged / untracked paths do not overlap the files that differ between the two commits,
// then switches with a plain `git checkout --detach` (which carries the exact index and worktree
// changes over). Overlapping targets are refused; the checkout stays where it was and the command
// to reproduce the pinned version in an empty directory is printed.

import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_OUT = join(ROOT, "work", "reference");
const DEFAULT_CATALOG = join(ROOT, "catalog", "references.json");

/** Curated in docs/07: key -> { repo, category, license, note } */
export const REFS = {
  // ---- pixel / code-driven VFX (our main line)
  pixelfx:            { repo: "patch-gg/pixelfx",                    category: "pixel", license: "MIT",        note: "上游：244 个代码特效 + 内核/工具链" },
  "jeff-fx-forge":    { repo: "jeffstudio-dev/Jeff-FX-forge",        category: "pixel", license: "MIT",        note: "武侠风 31 个纯 JS 像素战斗特效（最贴我们方向）" },
  "pixel-composer":   { repo: "Ttanasart-pt/Pixel-Composer",         category: "pixel", license: "MIT",        note: "节点式像素 VFX 编辑器" },
  "pixel-vfx-codex":  { repo: "888wing/pixel-vfx-codex",             category: "pixel", license: "MIT",        note: "138 个像素 VFX（64 再创作 + 74 原创）；LICENSE 正文 MIT（含 00GameDevs/pixel-plays 署名）；GitHub API SPDX 原始值 NOASSERTION 仅为检索线索" },
  spritefx:           { repo: "HoangLong256/spritefx",               category: "pixel", license: "MIT",        note: "JSON 规格 → 精灵表 + 规则审查" },
  beanfx:             { repo: "baenv/beanfx",                        category: "pixel", license: "MIT",        note: "AI 生成像素 VFX 的插件管线" },
  "pixelbolt":        { repo: "skulitom/Pixelbolt",                  category: "pixel", license: "MIT",        note: "JSON recipe → PNG/APNG/图集" },
  "sprite-glow":      { repo: "elringus/sprite-glow",                category: "pixel", license: "MIT",        note: "HDR outline 精灵发光（Unity）" },
  "pixelforge-ai":    { repo: "Suturobery/pixelforge-ai",            category: "pixel", license: "AGPL-3.0",   note: "本地像素工作室 + 244 个 pixelfx 特效（只参考思路）" },
  "pixel-water-demo": { repo: "winkidney/pixel-art-water-vfx-demo",  category: "pixel", license: "-",          note: "Godot 4 像素水特效 demo" },

  // ---- 2D cartoon / particles (web)
  pixi:               { repo: "pixijs/pixijs",                       category: "2d",    license: "MIT",        note: "2D WebGL 渲染引擎" },
  phaser:             { repo: "phaserjs/phaser",                     category: "2d",    license: "MIT",        note: "HTML5 游戏框架（粒子发射器）" },
  tsparticles:        { repo: "tsparticles/tsparticles",             category: "2d",    license: "MIT",        note: "可配置 Web 粒子" },
  "canvas-confetti":  { repo: "catdad/canvas-confetti",              category: "2d",    license: "ISC",        note: "高性能 Canvas 粒子范本" },
  proton:             { repo: "drawcall/Proton",                     category: "2d",    license: "MIT",        note: "轻量 JS 粒子库" },
  phenomenon:         { repo: "vaneenige/phenomenon",                category: "2d",    license: "MIT",        note: "2kB 低级 WebGL 粒子 API" },
  "pixi-filters":     { repo: "pixijs/filters",                      category: "2d",    license: "MIT",        note: "PixiJS 滤镜（发光/模糊/置换）" },
  "pixi-particles":   { repo: "pixijs-userland/particle-emitter",    category: "2d",    license: "MIT",        note: "PixiJS 粒子系统" },

  // ---- 3D / realistic web
  three:              { repo: "mrdoob/three.js",                     category: "3d",    license: "MIT",        note: "Web 3D 事实标准" },
  babylon:            { repo: "BabylonJS/Babylon.js",                category: "3d",    license: "Apache-2.0", note: "完整 3D 引擎" },
  playcanvas:         { repo: "playcanvas/engine",                   category: "3d",    license: "MIT",        note: "WebGPU/WebGL2 引擎" },
  postprocessing:     { repo: "pmndrs/postprocessing",               category: "3d",    license: "Zlib",       note: "three.js 后处理（Bloom/色调映射）" },
  regl:               { repo: "regl-project/regl",                   category: "3d",    license: "MIT",        note: "函数式 WebGL" },
  ogl:                { repo: "oframe/ogl",                          category: "3d",    license: "Unlicense", note: "极简 WebGL 库（README/package.json 声明 Unlicense；无 LICENSE 文件）" },
  "three-nebula":     { repo: "creativelifeform/three-nebula",       category: "3d",    license: "MIT",        note: "three.js 粒子系统" },
  "three-quarks":     { repo: "Alchemist0823/three.quarks",          category: "3d",    license: "MIT",        note: "three.js VFX/粒子引擎" },
  "vfx-js":           { repo: "fand/vfx-js",                         category: "3d",    license: "MIT",        note: "WebGL 特效封装" },
  "shader-particle-engine": { repo: "squarefeet/ShaderParticleEngine", category: "3d",  license: "MIT",        note: "GLSL 粒子引擎" },

  // ---- editors / toolchain
  effekseer:          { repo: "effekseer/Effekseer",                 category: "tools", license: "MIT",        note: "粒子编辑器 + 多引擎运行时" },
  "particle-editor":  { repo: "pixijs-userland/particle-emitter-editor",  category: "tools", license: "MIT",   note: "PIXI 粒子编辑器" },
  "phaser-particle-editor": { repo: "koreezgames/phaser3-particle-editor", category: "tools", license: "MIT",  note: "Phaser 粒子编辑器" },

  // ---- cartoon character / UI animation pipeline
  lottie:             { repo: "airbnb/lottie-web",                   category: "anim",  license: "MIT",        note: "AE → JSON → 运行时" },
  spine:              { repo: "EsotericSoftware/spine-runtimes",     category: "anim",  license: "-",          note: "2D 骨骼动画运行时" },
  rive:               { repo: "rive-app/rive-flutter",               category: "anim",  license: "MIT",        note: "Rive 运行时（矢量交互动画）" },
  "rive-react":       { repo: "rive-app/rive-react",                 category: "anim",  license: "MIT",        note: "Rive 的 React/Web 运行时" },

  // ---- learning / collections / Unity GPU VFX
  "thebookofshaders": { repo: "patriciogonzalezvivo/thebookofshaders", category: "learn", license: "-",      note: "着色器入门" },
  "3d-shaders":       { repo: "lettier/3d-game-shaders-for-beginners", category: "learn", license: "-",      note: "SSAO/DOF/光照教学" },
  "awesome-creative": { repo: "terkelg/awesome-creative-coding",     category: "learn", license: "-",          note: "创意编程合集" },
  "keijiro-skinner":  { repo: "keijiro/Skinner",                     category: "learn", license: "MIT",        note: "Unity 骨骼特效" },
  "keijiro-kino":     { repo: "keijiro/Kino",                        category: "learn", license: "MIT",        note: "Unity 后处理特效集" },
  "keijiro-noise":    { repo: "keijiro/NoiseShader",                 category: "learn", license: "MIT",        note: "噪声着色器库" },
  "keijiro-kino-glitch": { repo: "keijiro/KinoGlitch",               category: "learn", license: "MIT",        note: "Unity 故障风特效" },
  "keijiro-klak":     { repo: "keijiro/Klak",                        category: "learn", license: "MIT",        note: "Unity 创意编程库（GPU 粒子/驱动）" },
  shaders:            { repo: "shader-effects-inc/shaders",          category: "learn", license: "MIT",        note: "面向 agent 的 shader 集合（相关性待评估）" },
  "awesome-unity-shader": { repo: "QianMo/Awesome-Unity-Shader",     category: "learn", license: "-",          note: "Unity shader 合集" },
  "the-forge":        { repo: "ConfettiFX/The-Forge",                category: "learn", license: "Apache-2.0", note: "跨平台渲染框架" },
};

const args = process.argv.slice(2);
const opt = {
  depth: "1",
  update: false,
  proxy: null,
  out: DEFAULT_OUT,
  list: false,
  all: false,
  only: [],
  categories: [],
  pinned: false,
  catalog: DEFAULT_CATALOG,
};
const fail = (msg) => { console.error("[refs] " + msg); process.exit(2); };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--list") opt.list = true;
  else if (a === "--all") opt.all = true;
  else if (a === "--depth") { const v = args[++i]; if (!v || v.startsWith("-")) fail("--depth needs a number"); opt.depth = v; }
  else if (a === "--update") opt.update = true;
  else if (a === "--proxy") { const v = args[++i]; if (!v) fail("--proxy needs a URL"); opt.proxy = v; }
  // path.resolve keeps Windows absolute paths (C:\...), paths containing spaces and
  // relative paths (resolved against the current working directory) working uniformly.
  else if (a === "--out") { const v = args[++i]; if (!v) fail("--out needs a directory"); opt.out = resolve(process.cwd(), v); }
  else if (a === "--pinned") opt.pinned = true;
  else if (a === "--catalog") { const v = args[++i]; if (!v) fail("--catalog needs a JSON file"); opt.catalog = resolve(process.cwd(), v); }
  else if (a === "--only") while (args[i + 1] && !args[i + 1].startsWith("-")) opt.only.push(args[++i]);
  else if (a === "--category") while (args[i + 1] && !args[i + 1].startsWith("-")) opt.categories.push(args[++i]);
  else if (a === "-h" || a === "--help") {
    console.log([
      "usage: node tools/fetch-references.mjs [--list] [--all] [--only key...] [--category pixel|2d|3d|tools|anim|learn]",
      "                                     [--depth 1] [--update] [--pinned [--catalog FILE]] [--out DIR] [--proxy URL]",
      "",
      "  --pinned   read each project's locked commit from catalog/references.json (default) and check out that exact SHA",
      "  --out DIR  clone destination; absolute paths, paths with spaces and relative paths all work (resolved via path.resolve)",
    ].join("\n"));
    process.exit(0);
  } else { console.error("unknown option " + a); process.exit(2); }
}

if (opt.list) {
  const byCat = {};
  for (const [key, r] of Object.entries(REFS)) (byCat[r.category] ??= []).push({ key, ...r });
  for (const [cat, list] of Object.entries(byCat)) {
    console.log(`\n# ${cat}`);
    for (const r of list) console.log(`  ${r.key.padEnd(24)} ${r.repo.padEnd(48)} ${r.license.padEnd(12)} ${r.note}`);
  }
  console.log(`\n${Object.keys(REFS).length} references. clone target: ${opt.out}/`);
  process.exit(0);
}

// ---- pinned commits: project id -> full 40-hex SHA, read from the committed catalog ----
let pinnedById = new Map();
if (opt.pinned) {
  if (!existsSync(opt.catalog)) fail(`--pinned needs a catalog file, not found: ${opt.catalog}`);
  let catalog;
  try { catalog = JSON.parse(readFileSync(opt.catalog, "utf8")); }
  catch (e) { fail(`cannot parse catalog ${opt.catalog}: ${e.message}`); }
  const projects = Array.isArray(catalog.projects) ? catalog.projects : [];
  if (!projects.length) fail(`catalog has no projects array: ${opt.catalog}`);
  pinnedById = new Map(projects.map((p) => [p.id, p.commit ?? null]));
  console.log(`[refs] pinned mode: ${opt.catalog} (${projects.length} projects)`);
}

let keys = opt.all ? Object.keys(REFS)
  : opt.only.length ? opt.only
  : Object.entries(REFS).filter(([, r]) => opt.categories.includes(r.category)).map(([k]) => k);
if (!keys.length) { console.error("nothing selected; use --list / --all / --only / --category"); process.exit(2); }
const unknown = keys.filter((k) => !REFS[k]);
if (unknown.length) { console.error("unknown reference key(s): " + unknown.join(", ")); process.exit(2); }

mkdirSync(opt.out, { recursive: true });

// ---- git helpers ----------------------------------------------------------------------
const config = () => (opt.proxy ? ["-c", "http.proxy=" + opt.proxy] : []);
const git = (extra, opts = {}) => spawnSync("git", [...config(), ...extra], { encoding: "utf8", ...opts });
const gitIn = (dir, extra, opts = {}) => git(["-C", dir, ...extra], opts);
const headSha = (dir) => {
  const r = gitIn(dir, ["rev-parse", "HEAD"]);
  return r.status === 0 ? r.stdout.trim() : null;
};
const originUrl = (dir) => {
  const r = gitIn(dir, ["remote", "get-url", "origin"]);
  return r.status === 0 ? r.stdout.trim() : null;
};
const normalizeRepo = (url) => (url || "")
  .trim().toLowerCase()
  .replace(/^git@github\.com:/, "https://github.com/")
  .replace(/\.git$/, "")
  .replace(/\/+$/, "");
const isDirty = (dir) => {
  const r = gitIn(dir, ["status", "--porcelain"]);
  return r.status === 0 && r.stdout.trim().length > 0;
};

/**
 * Check out an exact commit in an existing checkout without losing local changes.
 *
 * Safety model:
 * - HEAD already at the pinned SHA: leave the whole checkout (including ignored files) untouched.
 * - Before any switch, list the paths the target commit changes and the paths the user has touched
 *   (staged, unstaged, untracked and ignored). Refuse when any pair is the same path, an ancestor
 *   path (file vs directory) or a Windows/macOS case-insensitive collision; Git's own refusal to
 *   overwrite ignored files is kept as a second line of defence via --no-overwrite-ignore.
 * - The actual switch and every rollback use `git checkout --detach --no-overwrite-ignore`, so
 *   ignored files are never silently overwritten even when a pre-check is too weak.
 * - Before/after we compare git status, staged/unstaged diff bytes, untracked/ignored file hashes.
 *   A failed run reports the current HEAD, whether the user's bytes were verified as preserved, and
 *   that no stash/commit recovery record was created.
 */
function pinExisting(dir, sha, repoUrl) {
  const head = headSha(dir);
  if (head === sha) {
    console.log(`[refs] pinned ${dir} @ ${sha}${isDirty(dir) ? " (local changes kept untouched)" : ""}`);
    return true;
  }
  const state = describeLocalState(dir);
  if (!state.ok) {
    console.error(`[refs] refusing to switch ${dir} from ${head} to ${sha}: cannot inspect local changes (${state.reason})`);
    console.error(`[refs]   checkout is still at ${head}; nothing was modified; recovery record created: none`);
    return false;
  }
  const failSwitch = (reason, extra = "") => {
    const current = headSha(dir);
    const now = snapshotLocalState(dir);
    const originalHeadVerified = current === head;
    const preserved = state.snapshot.ok && now.ok && originalHeadVerified && equalSnapshots(state.snapshot, now);
    console.error(`[refs] refusing to switch ${dir} from ${head} to ${sha}: ${reason}`);
    console.error(`[refs]   checkout is now at ${current ?? "unknown"} (expected ${head}; original HEAD verified: ${originalHeadVerified ? "yes" : "no"})`);
    console.error(`[refs]   user changes verified preserved: ${preserved ? "yes" : "no"}`);
    if (!now.ok) console.error(`[refs]   read blocker: ${now.reason}`);
    console.error(`[refs]   user paths: ${state.summary}`);
    console.error(`[refs]   recovery record created by this run: none (no stash/commit was made)`);
    if (extra) console.error(`[refs]   ${extra}`);
    console.error(`[refs]   reproduce the pinned version in an empty directory:`);
    console.error(`[refs]     git clone ${repoUrl} <new-empty-dir> && git -C <new-empty-dir> fetch --depth 1 origin ${sha} && git -C <new-empty-dir> checkout --detach ${sha}`);
    return false;
  };

  // Make sure the target object is available locally before touching the worktree.
  const have = gitIn(dir, ["cat-file", "-e", `${sha}^{commit}`]);
  if (have.status !== 0) {
    let f = gitIn(dir, ["fetch", "--depth", "1", "origin", sha]);
    if (f.status !== 0) f = gitIn(dir, ["fetch", "--depth", "1", "origin"]);
    if (f.status !== 0) return failSwitch(`cannot fetch target commit (${(f.stderr || "").trim()})`);
  }

  const diff = gitIn(dir, ["diff", "--name-only", "-z", head, sha]);
  if (diff.status !== 0) return failSwitch("cannot list the paths changed by the target commit");
  const targetChanged = splitZ(diff.stdout);
  const conflicts = pathConflicts(state.paths, targetChanged);
  if (conflicts.length) {
    return failSwitch(
      `local changes conflict with ${conflicts.length} path(s) changed by the target`,
      `conflicts: ${conflicts.slice(0, 8).map((c) => `${c.kind}: ${c.user} <-> ${c.target}`).join("; ")}${conflicts.length > 8 ? " …" : ""}`,
    );
  }
  if (!state.snapshot.ok) return failSwitch(`cannot snapshot local changes (${state.snapshot.reason})`);

  const before = state.snapshot;
  const c = gitIn(dir, ["checkout", "--detach", "--no-overwrite-ignore", "-q", sha]);
  if (c.status !== 0) {
    const current = headSha(dir);
    let rollbackNote = "";
    if (current !== head) {
      const rb = gitIn(dir, ["checkout", "--detach", "--no-overwrite-ignore", "-q", head]);
      rollbackNote = rb.status === 0 ? " rolled back to the original commit." : " WARNING: rollback failed.";
    }
    const now = snapshotLocalState(dir);
    const restored = now.ok && headSha(dir) === head && equalSnapshots(before, now);
    return failSwitch(
      `git checkout failed (${(c.stderr || "").trim()})${rollbackNote}`,
      restored ? "HEAD and all user bytes verified unchanged." : "WARNING: could not verify the original state; inspect `git status` / `git diff`.",
    );
  }
  const got = headSha(dir);
  const after = snapshotLocalState(dir);
  if (got !== sha || !after.ok || !equalSnapshots(before, after)) {
    const rb = gitIn(dir, ["checkout", "--detach", "--no-overwrite-ignore", "-q", head]);
    const rolled = snapshotLocalState(dir);
    const restored = rb.status === 0 && headSha(dir) === head && rolled.ok && equalSnapshots(before, rolled);
    return failSwitch(
      got !== sha ? `checkout ended at ${got}, expected ${sha}` : "user state changed unexpectedly during checkout",
      restored ? "rolled back to the original commit; staged/unstaged/untracked/ignored bytes verified unchanged." : "WARNING: run `git status` / `git diff` and inspect the recovery output above.",
    );
  }
  console.log(`[refs] pinned ${dir} @ ${sha} (staged/unstaged/untracked/ignored changes preserved)`);
  return true;
}

/** A user path and a target-changed path conflict when equal or one is an ancestor of the other. */
function pathConflicts(userPaths, targetPaths) {
  const fold = (s) => s.toLowerCase();
  const out = [];
  for (const user of userPaths) {
    for (const target of targetPaths) {
      const u = fold(user), t = fold(target);
      if (u === t) out.push({ user, target, kind: user === target ? "same path" : "case-insensitive same path" });
      else if (t.startsWith(u + "/")) out.push({ user, target, kind: "local path is an ancestor directory of target path" });
      else if (u.startsWith(t + "/")) out.push({ user, target, kind: "target path is an ancestor directory of local path" });
    }
  }
  return out;
}

/**
 * Hash one enumerated local path WITHOUT silently treating unreadable files as verified.
 * - regular file: sha256 of its bytes (read errors such as EBUSY/EACCES/EPERM fail the snapshot)
 * - symlink: hash of the link target itself via readlink (the target need not be readable)
 * - expected deletion (present in git's --diff-filter=D set): missing is allowed (null)
 * - any other missing file, directory or special file: snapshot failure with path + error code
 */
function hashLocalPath(dir, relPath) {
  const abs = join(dir, relPath);
  let st;
  try {
    st = lstatSync(abs);
  } catch (e) {
    if (e.code === "ENOENT") return { ok: true, missing: true };
    return { ok: false, reason: `${relPath}: lstat failed (${e.code ?? e.message})` };
  }
  try {
    if (st.isSymbolicLink()) return { ok: true, value: `symlink:${readlinkSync(abs)}` };
    if (!st.isFile()) return { ok: false, reason: `${relPath}: not a regular file (${st.isDirectory() ? "directory" : "special file"})` };
    return { ok: true, value: createHash("sha256").update(readFileSync(abs)).digest("hex") };
  } catch (e) {
    return { ok: false, reason: `${relPath}: read failed (${e.code ?? e.message})` };
  }
}

/** git status entries + sha256 of every local changed/untracked/ignored file, for before/after comparison. */
function snapshotLocalState(dir, info = localPathInfo(dir)) {
  if (!info.ok) return { ok: false, reason: info.reason };
  const status = gitIn(dir, ["status", "--porcelain=v1"]);
  const staged = gitIn(dir, ["diff", "--cached", "--binary"]);
  const unstaged = gitIn(dir, ["diff", "--binary"]);
  if (status.status !== 0 || staged.status !== 0 || unstaged.status !== 0) return { ok: false, reason: "git status/diff failed" };
  const files = {};
  for (const p of info.paths) {
    const r = hashLocalPath(dir, p);
    if (!r.ok) return { ok: false, reason: r.reason };
    if (r.missing) {
      if (!info.deleted.has(p)) return { ok: false, reason: `${p}: enumerated local path disappeared (ENOENT)` };
      files[p] = null;
    } else {
      files[p] = r.value;
    }
  }
  return { ok: true, status: status.stdout, staged: staged.stdout, unstaged: unstaged.stdout, files };
}
const equalSnapshots = (a, b) => !!(a && b && a.ok && b.ok && a.status === b.status && a.staged === b.staged && a.unstaged === b.unstaged && JSON.stringify(a.files) === JSON.stringify(b.files));

/** Paths touched by the user (staged, unstaged, untracked incl. ignored) and expected deletions. */
function localPathInfo(dir) {
  const split = (r) => (r.status === 0 ? r.stdout.split("\0").filter(Boolean) : null);
  const unstaged = split(gitIn(dir, ["diff", "--name-only", "-z"]));
  const staged = split(gitIn(dir, ["diff", "--cached", "--name-only", "-z"]));
  const untracked = split(gitIn(dir, ["ls-files", "--others", "--exclude-standard", "-z"]));
  const ignored = split(gitIn(dir, ["ls-files", "--others", "--ignored", "--exclude-standard", "-z"]));
  const deletedUnstaged = split(gitIn(dir, ["diff", "--diff-filter=D", "--name-only", "-z"]));
  const deletedStaged = split(gitIn(dir, ["diff", "--cached", "--diff-filter=D", "--name-only", "-z"]));
  if (!unstaged || !staged || !untracked || !ignored || !deletedUnstaged || !deletedStaged) return { ok: false, reason: "cannot list local paths" };
  const paths = [...new Set([...unstaged, ...staged, ...untracked, ...ignored])].sort();
  const deleted = new Set([...deletedUnstaged, ...deletedStaged]);
  return {
    ok: true,
    paths,
    deleted,
    summary: paths.length
      ? `${paths.length} path(s): staged=${staged.length}, unstaged=${unstaged.length}, untracked=${untracked.length}, ignored=${ignored.length}`
      : "none (clean)",
  };
}

/** Paths + a snapshot of their bytes. */
function describeLocalState(dir) {
  const info = localPathInfo(dir);
  if (!info.ok) return { ok: false, reason: info.reason, paths: [], summary: "unknown", snapshot: { ok: false, reason: info.reason } };
  const state = { ok: true, paths: info.paths, summary: info.summary };
  state.snapshot = snapshotLocalState(dir, info);
  return state;
}
const splitZ = (s) => (s ? s.split("\0").filter(Boolean) : []);

/** Fresh shallow checkout that contains exactly one commit (the pinned SHA). */
function clonePinned(dir, repoUrl, sha) {
  mkdirSync(dir, { recursive: true });
  const steps = [
    ["init", "-q", dir],
    ["-C", dir, "remote", "add", "origin", repoUrl],
    ["-C", dir, "fetch", "--depth", "1", "origin", sha],
    ["-C", dir, "checkout", "--detach", "-q", "FETCH_HEAD"],
  ];
  for (const s of steps) {
    const r = git(s, { stdio: "pipe" });
    if (r.status !== 0) {
      console.error(`[refs] pinned clone failed at "git ${s.join(" ")}": ${(r.stderr || "").toString().trim()}`);
      // Only remove a directory we created and that has no checkout yet.
      try { if (!headSha(dir)) rmSync(dir, { recursive: true, force: true }); } catch { /* keep dir */ }
      return false;
    }
  }
  const got = headSha(dir);
  if (got !== sha) { console.error(`[refs] pinned clone of ${repoUrl} ended at ${got}, expected ${sha}`); return false; }
  console.log(`[refs] pinned clone ${repoUrl} -> ${dir} @ ${sha}`);
  return true;
}

// ---- main loop ------------------------------------------------------------------------
let failed = 0;
let pinned = 0;
let fallback = 0;
for (const key of keys) {
  const { repo } = REFS[key];
  const repoUrl = `https://github.com/${repo}.git`;
  const dir = join(opt.out, key);
  const wanted = opt.pinned ? pinnedById.get(key) ?? null : null;
  if (opt.pinned && !wanted) {
    console.error(`[refs] no pinned commit for ${key} in ${opt.catalog}; falling back to default branch`);
    fallback++;
  }
  const exists = existsSync(dir);
  if (exists) {
    const url = originUrl(dir);
    if (!url) { console.error(`[refs] ${dir} exists but is not a git checkout; remove it and retry`); failed++; continue; }
    if (normalizeRepo(url) !== normalizeRepo(repoUrl)) {
      console.error(`[refs] remote mismatch for ${key}: ${url} != ${repoUrl}; not touching it`);
      failed++;
      continue;
    }
    if (wanted) { if (!pinExisting(dir, wanted, repoUrl)) failed++; else pinned++; continue; }
    const head = headSha(dir);
    if (opt.update) {
      const r = gitIn(dir, ["pull", "--ff-only"], { stdio: "inherit" });
      console.log(`[refs] updated ${key}` + (r.status ? " (pull failed)" : ""));
      if (r.status) failed++;
    } else {
      console.log(`[refs] exists, skipped: ${dir} @ ${head ?? "unknown"}  (use --update to pull, --pinned to lock)`);
    }
    continue;
  }
  if (wanted) {
    if (clonePinned(dir, repoUrl, wanted)) pinned++;
    else failed++;
    continue;
  }
  console.log(`[refs] cloning ${repo} -> ${dir}`);
  const r = spawnSync("git", [...config(), "clone", "--depth", opt.depth, repoUrl, dir], { stdio: "inherit" });
  if (r.status) {
    failed++;
    console.error(`[refs] FAILED ${repo}` + (opt.proxy ? "" : "  — network flaky? retry with: --proxy http://127.0.0.1:11047"));
  }
}
console.log(`\n[refs] done: ${keys.length - failed}/${keys.length} ok${opt.pinned ? `, ${pinned} pinned, ${fallback} unpinned` : ""} -> ${opt.out}/`);
process.exit(failed || fallback ? 1 : 0);