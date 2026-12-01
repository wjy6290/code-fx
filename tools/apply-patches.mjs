#!/usr/bin/env node
// Apply code-fx's two upstream patches into the sandbox. Idempotent: it copies our patched versions over the
// upstream files and verifies each patch marker is present, so a fresh `node tools/setup.mjs` always ends in the
// same state.
//
//   node tools/apply-patches.mjs           # apply + verify
//   node tools/apply-patches.mjs --check   # verify only (exit 1 if a patch is missing)
//
// Why full files instead of a .patch: both files are small (353 / 226 lines), upstream moves slowly, and a plain
// copy cannot half-apply. NOTICE.md credits the upstream license.

import { existsSync, copyFileSync, readFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export const PATCHES = [
  {
    name: "painter-guard",
    from: join(ROOT, "patches", "painter.js"),
    to: join(ROOT, "work", "pixelfx-sandbox", "src", "core", "painter.js"),
    // a NaN coordinate used to spin `Painter.line()` in an unbounded loop with no stack
    marker: "code-fx patch (not upstream)",
  },
  {
    name: "check-strict",
    from: join(ROOT, "patches", "check.mjs"),
    to: join(ROOT, "work", "pixelfx-sandbox", "tools", "check.mjs"),
    // warnings fail the run, and one-shots must be gone by duration - 0.15s (end-pop)
    marker: "code-fx patch: `--strict`",
  },
];

export function applyPatches({ check = false, log = () => {} } = {}) {
  const out = { applied: [], already: [], missing: [] };
  for (const p of PATCHES) {
    if (!existsSync(p.to)) {
      out.missing.push(p.name + " (sandbox missing; run `node tools/setup.mjs` first)");
      continue;
    }
    const wanted = readFileSync(p.from, "utf8");
    const current = readFileSync(p.to, "utf8");
    // compare contents, not a marker: when we edit a patch, the sandbox must pick the edit up
    if (current === wanted) {
      out.already.push(p.name);
      continue;
    }
    if (check) {
      out.missing.push(p.name + " (sandbox copy differs from patches/; run `node tools/apply-patches.mjs`)");
      continue;
    }
    mkdirSync(dirname(p.to), { recursive: true });
    copyFileSync(p.from, p.to);
    if (!readFileSync(p.to, "utf8").includes(p.marker)) {
      out.missing.push(p.name + " (copied but marker not found: patches/ and sandbox disagree)");
      continue;
    }
    out.applied.push(p.name);
    log(`[patches] applied ${p.name} -> ${p.to.replace(ROOT + "\\", "").replace(ROOT + "/", "")}`);
  }
  return out;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const check = process.argv.includes("--check");
  const out = applyPatches({ check, log: console.log });
  for (const n of out.already) console.log(`[patches] already applied: ${n}`);
  if (out.missing.length) {
    console.error("[patches] MISSING:\n  " + out.missing.join("\n  "));
    process.exit(1);
  }
  console.log(
    `[patches] ${check ? "verified" : "ok"}: ${out.applied.length} applied now, ${out.already.length} already there`
  );
}