#!/usr/bin/env node
// code-fx setup: prepare the local working copy of the pixelfx engine.
//
//   node tools/setup.mjs            # clone upstream if missing, then rebuild the sandbox and overlay our fx
//   node tools/setup.mjs --force    # rebuild the sandbox from scratch
//
// Layout this script maintains:
//   references/pixelfx        upstream checkout (read only; MIT)
//   work/pixelfx-sandbox      upstream copy + fx/** overlaid into src/fx (the working copy for render/check)
//
// Nothing here needs network after the first run.

import { existsSync, readdirSync, readFileSync, mkdirSync, rmSync, cpSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const UPSTREAM = join(ROOT, "references", "pixelfx");
const SANDBOX = join(ROOT, "work", "pixelfx-sandbox");
const FX = join(ROOT, "fx");
const REPO = "https://github.com/patch-gg/pixelfx.git";
const force = process.argv.includes("--force");

const say = (...a) => console.log(...a);
const die = (msg) => {
  console.error("\n[setup] " + msg + "\n");
  process.exit(1);
};

// ---- 1. upstream
if (!existsSync(join(UPSTREAM, "src", "core", "index.js"))) {
  if (existsSync(UPSTREAM)) die(`${relative(ROOT, UPSTREAM)} exists but is not a pixelfx checkout; remove it and rerun.`);
  say("[setup] cloning upstream pixelfx ->", relative(ROOT, UPSTREAM));
  mkdirSync(dirname(UPSTREAM), { recursive: true });
  const r = spawnSync("git", ["clone", "--depth", "1", REPO, UPSTREAM], { stdio: "inherit" });
  if (r.status !== 0) die("git clone failed (no network?). Clone it by hand into references/pixelfx and rerun.");
} else {
  say("[setup] upstream ok:", relative(ROOT, UPSTREAM));
}

// ---- 2. sandbox = upstream copy (no .git)
if (force && existsSync(SANDBOX)) {
  say("[setup] removing old sandbox");
  rmSync(SANDBOX, { recursive: true, force: true });
}
if (!existsSync(join(SANDBOX, "src", "core", "index.js"))) {
  say("[setup] copying upstream ->", relative(ROOT, SANDBOX));
  mkdirSync(SANDBOX, { recursive: true });
  cpSync(UPSTREAM, SANDBOX, { recursive: true, filter: (src) => !src.includes(`${join("pixelfx", ".git")}`) && !src.endsWith(".git") });
} else {
  say("[setup] sandbox ok:", relative(ROOT, SANDBOX));
}

// ---- 3. overlay our fx onto the sandbox
let overlaid = 0;
const collisions = [];
if (!existsSync(FX)) die("fx/ is missing");
for (const cat of readdirSync(FX)) {
  const dir = join(FX, cat);
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    continue; // a file, not a category
  }
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith(".js") || e.name.startsWith("_")) continue;
    const id = `${cat}/${e.name.slice(0, -3)}`;
    const dest = join(SANDBOX, "src", "fx", cat, e.name);
    const upstreamFile = join(UPSTREAM, "src", "fx", cat, e.name);
    if (existsSync(upstreamFile)) collisions.push(id);
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(join(dir, e.name), dest);
    overlaid++;
  }
}
say(`[setup] overlaid ${overlaid} of our effects into the sandbox` + (collisions.length ? `  ⚠ collisions: ${collisions.join(", ")}` : ""));

// ---- 3b. apply our two upstream patches (painter NaN guard, check --strict)
const { applyPatches } = await import("./apply-patches.mjs");
const patched = applyPatches({ log: say });
if (patched.missing.length) die("patches could not be applied:\n  " + patched.missing.join("\n  "));
say(`[setup] patches: ${patched.applied.length} applied, ${patched.already.length} already in place`);

// ---- 4. quick sanity: every overlay file loads and has meta
const broken = [];
for (const cat of readdirSync(FX)) {
  let entries;
  try {
    entries = readdirSync(join(FX, cat), { withFileTypes: true });
  } catch {
    continue;
  }
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith(".js") || e.name.startsWith("_")) continue;
    const file = join(FX, cat, e.name);
    const src = readFileSync(file, "utf8");
    if (!/export const meta/.test(src) || !/export (function|const) (draw|create)/.test(src)) broken.push(relative(ROOT, file));
  }
}
if (broken.length) die("these fx files are missing `export const meta` or draw/create:\n  " + broken.join("\n  "));

say("\n[setup] ready. next:");
say("  node gallery/build.mjs                       # rebuild the single-file gallery -> gallery/index.html");
say("  node work/pixelfx-sandbox/tools/render.mjs <id> --zoom 3   # contact sheet for any effect");
say("  node work/pixelfx-sandbox/tools/check.mjs <id>             # quality gate");