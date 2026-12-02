#!/usr/bin/env node
// Verify catalog/references.json against a shared reference checkout directory, including the
// representative no-stage Jeff FX renders and Pixel VFX Codex registry/renders.
//
//   node tools/verify-reference-catalog.mjs --root work/reference                      # full mode
//   node tools/verify-reference-catalog.mjs --root "G:/personal ai project/code-fx/work/reference" \
//     --upstream-root "G:/personal ai project/code-fx/references/pixelfx"             # main shared root
//   node tools/verify-reference-catalog.mjs --root work/reference --upstream-root work/reference/pixelfx \
//     --only pixelfx jeff-fx-forge pixel-vfx-codex                                    # subset mode
//   node tools/verify-reference-catalog.mjs --root work/reference --no-samples --json
//
// Full mode (default) requires all 46 reference checkouts (45 external + Pixelfx upstream). Subset
// mode (--only ...) still validates the complete catalog data for all 47 projects / 1,743 entries /
// 244 duplicate mappings, but only requires local checkouts (origin + HEAD + sourcePath) for the
// listed projects; the rest are reported as skipped.
//
// --root           shared checkout directory holding the external <projectId> checkouts
// --upstream-root  Pixelfx upstream checkout (default: references/pixelfx relative to the repo root,
//                  falling back to <root>/pixelfx; subset runs prefer <root>/pixelfx when present)
// --only ID...     subset mode: project ids that must have a valid local checkout
// --catalog        catalog file (default: catalog/references.json)
// --samples        render the Jeff/Codex sample frames and compare them to the catalog records
//                  (default: on; --no-samples disables)
// --json           print the machine-readable report instead of the human summary
// --json-out FILE  also write the machine-readable report to FILE
//
// No network, no npm dependencies. This tool never writes source files or samples.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import vm from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = { root: join(ROOT, "work", "reference"), upstreamRoot: null, catalog: join(ROOT, "catalog", "references.json"), samples: true, json: false, jsonOut: null, only: [] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--root") opt.root = resolve(process.cwd(), argv[++i] ?? "");
  else if (a === "--upstream-root") opt.upstreamRoot = resolve(process.cwd(), argv[++i] ?? "");
  else if (a === "--catalog") opt.catalog = resolve(process.cwd(), argv[++i] ?? "");
  else if (a === "--json-out") opt.jsonOut = resolve(process.cwd(), argv[++i] ?? "");
  else if (a === "--only") while (argv[i + 1] && !argv[i + 1].startsWith("-")) opt.only.push(argv[++i]);
  else if (a === "--no-samples") opt.samples = false;
  else if (a === "--json") opt.json = true;
  else if (a === "-h" || a === "--help") {
    console.log("usage: node tools/verify-reference-catalog.mjs [--root DIR] [--upstream-root DIR] [--only ID...] [--catalog FILE] [--json] [--json-out FILE] [--no-samples]");
    process.exit(0);
  } else { console.error("unknown option " + a); process.exit(2); }
}

const errors = [];
const warnings = [];
const checks = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);
const ok = (name, detail = "") => checks.push({ name, ok: true, detail });
const bad = (name, detail = "") => { checks.push({ name, ok: false, detail }); err(`${name}: ${detail}`); };
const expected = (name, cond, detail = "") => (cond ? ok(name, detail) : bad(name, detail));
const isHttp = (v) => typeof v === "string" && /^https?:\/\//.test(v);
const shaRe = /^[0-9a-f]{40}$/;
const styles = new Set(["pixel", "cartoon", "realistic", "other", "unknown"]);
const uses = new Set(["native", "adapt", "offline-preview", "official-preview", "index-only", "duplicate", "blocked"]);
const statuses = new Set(["available", "reference-only", "blocked"]);

if (!existsSync(opt.catalog)) { console.error(`catalog not found: ${opt.catalog}`); process.exit(2); }
const catalog = JSON.parse(readFileSync(opt.catalog, "utf8"));
const projects = catalog.projects ?? [];
const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
const referenceIds = projects.filter((p) => p.id !== "code-fx").map((p) => p.id);
const selected = opt.only.length ? new Set(opt.only) : null;
if (selected) {
  const unknown = [...selected].filter((id) => !byId[id]);
  if (unknown.length) { console.error(`unknown --only project id(s): ${unknown.join(", ")}`); process.exit(2); }
  if (!selected.size) { console.error("--only needs at least one project id"); process.exit(2); }
}
const requireCheckout = (p) => (p.id === "code-fx" ? true : !selected || selected.has(p.id));
const skippedIds = [];
const upstream = opt.upstreamRoot ?? (
  selected?.has("pixelfx") && existsSync(join(opt.root, "pixelfx")) ? join(opt.root, "pixelfx")
    : existsSync(join(ROOT, "references", "pixelfx")) ? join(ROOT, "references", "pixelfx")
      : join(opt.root, "pixelfx")
);
const checkoutDir = (p) => (p.id === "code-fx" ? ROOT : p.id === "pixelfx" ? upstream : join(opt.root, p.id));
const gitOut = (dir, args) => spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
const gitLine = (dir, args) => { const r = gitOut(dir, args); return r.status === 0 ? r.stdout.trim() : null; };
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 16);

// ---------------------------------------------------------------- catalog structure
expected("schemaVersion=1", catalog.schemaVersion === 1);
expected("47 projects", projects.length === 47, `got ${projects.length}`);
expected("46 reference projects + 1 self project", projects.filter((p) => p.id !== "code-fx").length === 46 && !!byId["code-fx"]);
for (const id of ["pixelfx", "jeff-fx-forge", "pixel-vfx-codex", "code-fx", "pixel-composer", "pixel-water-demo"]) expected(`project ${id} present`, !!byId[id]);
const projectIds = new Set();
let discovered = 0, withSourcePath = 0, withSourceUrl = 0, withPreviewUrl = 0;
const useCounts = { native: 0, adapt: 0, offlinePreview: 0, officialPreview: 0, indexOnly: 0, duplicate: 0, blocked: 0 };
const allEffectKeys = new Set();
for (const p of projects) {
  if (projectIds.has(p.id)) err(`duplicate project id ${p.id}`);
  projectIds.add(p.id);
  for (const f of ["id", "repo", "commit", "status", "effects"]) if (!(f in p)) err(`${p.id}: missing project field ${f}`);
  if (!statuses.has(p.status)) err(`${p.id}: bad status ${p.status}`);
  if (p.commit !== null && !shaRe.test(p.commit)) err(`${p.id}: commit is not 40-hex (${p.commit})`);
  if (p.repo !== null && !isHttp(p.repo)) err(`${p.id}: repo is not an URL (${p.repo})`);
  expected(`${p.id}: commit pinned`, p.id === "code-fx" ? !!p.commit : !!p.commit && shaRe.test(p.commit));
  const needs = requireCheckout(p);
  if (!needs) skippedIds.push(p.id);
  const dir = checkoutDir(p);
  const checkoutUsable = p.localCheckout?.status === "usable";
  if (needs && !checkoutUsable) err(`${p.id}: localCheckout is not marked usable (${p.localCheckout?.status ?? "missing"})`);
  if (needs && !existsSync(dir)) err(`${p.id}: required checkout missing at ${dir}`);
  if (needs && existsSync(dir)) {
    if (p.id === "code-fx") {
      // The self project lives in this repository: the catalogued commit is the baseline commit that
      // contains the self effects, which must be an ancestor of the current branch (not necessarily HEAD).
      const anc = gitOut(dir, ["merge-base", "--is-ancestor", p.commit, "HEAD"]);
      if (anc.status !== 0) err(`${p.id}: catalog commit ${p.commit} is not an ancestor of HEAD`);
      else ok(`${p.id}: self effects baseline commit is in history`, p.commit.slice(0, 8));
    } else {
      const head = gitLine(dir, ["rev-parse", "HEAD"]);
      if (head !== p.commit) err(`${p.id}: checkout HEAD ${head} != catalog commit ${p.commit}`);
      const remote = gitLine(dir, ["remote", "get-url", "origin"]);
      const norm = (u) => (u || "").toLowerCase().replace(/\.git$/, "").replace(/\/+$/, "");
      if (norm(remote) !== norm(p.repo)) err(`${p.id}: checkout origin ${remote} != ${p.repo}`);
      ok(`${p.id}: checkout HEAD+origin`, `${head?.slice(0, 8)} @ ${dir}`);
    }
  }
  const seen = new Set();
  const recomputed = { discovered: 0, native: 0, adapt: 0, offlinePreview: 0, officialPreview: 0, indexOnly: 0, duplicate: 0, blocked: 0, withPreviewUrl: 0, withSourcePath: 0, withSourceUrl: 0 };
  for (const e of p.effects ?? []) {
    for (const f of ["id", "name", "style", "sourcePath"]) if (!e[f]) err(`${p.id}/${e.id ?? "?"}: missing effect field ${f}`);
    if (seen.has(e.id)) err(`${p.id}: duplicate effect id ${e.id}`);
    seen.add(e.id);
    const key = `${p.id}:${e.id}`;
    if (allEffectKeys.has(key)) err(`duplicate connection key ${key}`);
    allEffectKeys.add(key);
    if (!styles.has(e.style)) err(`${key}: bad style ${e.style}`);
    if (!uses.has(e.recommendedUse)) err(`${key}: bad recommendedUse ${e.recommendedUse}`);
    if (e.previewUrl && !isHttp(e.previewUrl)) err(`${key}: bad previewUrl`);
    // Static provenance URL: always checked from repo/commit/sourcePath, even for skipped projects.
    if (e.sourcePath) {
      const ownUrl = `${p.repo}/blob/${p.commit}/${e.sourcePath}`;
      if (e.sourceUrl !== ownUrl) err(`${key}: sourceUrl is not its own pinned blob (${e.sourceUrl})`);
    }
    // Local checkout existence is only required for selected projects.
    if (e.sourcePath && needs && checkoutUsable && !existsSync(join(dir, e.sourcePath))) err(`${key}: sourcePath missing in checkout: ${e.sourcePath}`);
    if (e.recommendedUse === "duplicate") {
      if (!e.canonicalEffectId) err(`${key}: duplicate without canonicalEffectId`);
      const target = byId[e.canonicalEffectId?.split(":")[0]]?.effects.find((x) => `${e.canonicalEffectId.split(":")[0]}:${x.id}` === e.canonicalEffectId);
      if (!target) err(`${key}: canonicalEffectId does not resolve: ${e.canonicalEffectId}`);
      else {
        const targetProject = byId[e.canonicalEffectId.split(":")[0]];
        const canonDir = checkoutDir(targetProject);
        if (needs && requireCheckout(targetProject) && checkoutUsable && existsSync(join(canonDir, target.sourcePath))) ok(`${key}: canonical target exists`);
        const canonUrl = `${targetProject.repo}/blob/${targetProject.commit}/${target.sourcePath}`;
        if (e.canonicalUrl !== canonUrl) err(`${key}: canonicalUrl mismatch (${e.canonicalUrl})`);
      }
    } else if (e.canonicalUrl !== undefined) err(`${key}: canonicalUrl on a non-duplicate entry`);
    if (e.previewUrl) recomputed.withPreviewUrl++;
    if (e.sourcePath) recomputed.withSourcePath++;
    if (e.sourceUrl) recomputed.withSourceUrl++;
    recomputed.discovered++;
    recomputed[({ native: "native", adapt: "adapt", "offline-preview": "offlinePreview", "official-preview": "officialPreview", "index-only": "indexOnly", duplicate: "duplicate", blocked: "blocked" })[e.recommendedUse]]++;
  }
  if (p.effects?.length && JSON.stringify(recomputed) !== JSON.stringify(p.stats)) err(`${p.id}: stats mismatch`);
  discovered += recomputed.discovered;
  withSourcePath += recomputed.withSourcePath;
  withSourceUrl += recomputed.withSourceUrl;
  withPreviewUrl += recomputed.withPreviewUrl;
  for (const k of Object.keys(useCounts)) useCounts[k] += recomputed[k];
}
expected("1743 unique entry keys", allEffectKeys.size === 1743, `got ${allEffectKeys.size}`);
expected("summary totals", catalog.summary?.effectsDiscovered === discovered && JSON.stringify(catalog.summary?.byRecommendedUse) === JSON.stringify(useCounts));
expected("summary playable/link/index", catalog.summary?.playableNative === useCounts.native && catalog.summary?.linkEntries === useCounts.officialPreview && catalog.summary?.indexOnlyEntries === useCounts.indexOnly);
expected("two pixelfx connection keys", !!byId.pixelfx && ["lightning/lightning-strike", "moves/fireball-throw"].every((id) => byId.pixelfx.effects.some((e) => e.id === id) && catalog.summary.connectionKeys?.[`pixelfx:${id}`] === true));

// ---------------------------------------------------------------- expected counts / duplicates
const px = byId.pixelfx, jf = byId["jeff-fx-forge"], cx = byId["pixel-vfx-codex"], pf = byId["pixelforge-ai"], cf = byId["code-fx"], pw = byId["pixel-water-demo"];
expected("pixelfx 244", px?.effects.length === 244, `got ${px?.effects.length}`);
expected("jeff 31 = 11/4/16", jf?.effects.length === 31 && JSON.stringify(Object.fromEntries(["wuxia", "heavy", "fireworks"].map((c) => [c, jf.effects.filter((e) => e.category === c).length]))) === JSON.stringify({ wuxia: 11, heavy: 4, fireworks: 16 }));
expected("codex 138 = 64/28/10/12/12/12", cx?.effects.length === 138 && JSON.stringify(Object.fromEntries(["game", "ultimate", "mass", "scale", "twist", "armory"].map((k) => [k, cx.effects.filter((e) => e.pack === k).length]))) === JSON.stringify({ game: 64, ultimate: 28, mass: 10, scale: 12, twist: 12, armory: 12 }));
expected("code-fx 3", cf?.effects.length === 3);
expected("pixel-water-demo 11", pw?.effects.length === 11);
expected("pixelforge 244 duplicates -> pixelfx", pf?.effects.length === 244 && pf.effects.every((e) => e.recommendedUse === "duplicate" && e.canonicalEffectId?.startsWith("pixelfx:") && e.sourceUrl === `${pf.repo}/blob/${pf.commit}/${e.sourcePath}` && typeof e.canonicalUrl === "string"));
expected("license: codex MIT + API NOASSERTION record", cx?.license?.spdx === "MIT" && cx?.license?.apiSpdx === "NOASSERTION");
expected("license: ogl Unlicense", byId.ogl?.license?.spdx === "Unlicense");

// ---------------------------------------------------------------- fork the tool's --list for consistency
const list = spawnSync(process.execPath, [join(ROOT, "tools", "fetch-references.mjs"), "--list"], { encoding: "utf8" });
const listKeys = (list.stdout || "").split("\n").filter((l) => /^  \S/.test(l)).map((l) => l.trim().split(/\s+/)[0]);
expected("tool --list 46 keys", list.status === 0 && listKeys.length === 46, `got ${listKeys.length}`);
for (const k of listKeys) if (!byId[k]) err(`tool key ${k} missing from catalog`);
for (const p of projects) if (p.id !== "code-fx" && !listKeys.includes(p.id)) err(`catalog project ${p.id} missing from tool REFS`);

// ---------------------------------------------------------------- samples
const sampleNotes = [];
async function renderJeff() {
  const ref = join(opt.root, "jeff-fx-forge");
  if (!existsSync(ref)) throw new Error(`jeff-fx-forge checkout missing at ${ref}`);
  const base = pathToFileURL(ref).href;
  const modules = {};
  const moduleNames = ["particles", "burst", "light", "ring", "glyph", "anqi", "lightning_thrust", "wind_orb", "taiji", "dragon", "dragon_claw", "gatling", "grenade"];
  const renderer = await import(`${base}/src/core/renderer.js`);
  for (const n of moduleNames) { const m = (await import(`${base}/src/modules/${n}.js`)).default; modules[m.id] = m; }
  const presets = [
    ...(await import(`${base}/src/presets/wuxia.js`)).default,
    ...(await import(`${base}/src/presets/heavy.js`)).default,
    ...(await import(`${base}/src/presets/fireworks.js`)).default,
  ];
  const results = [];
  const sampleIds = ["flying_dragon", "taiji_formation", "grenade_frost", "firework_willow"];
  const catalogSamples = jf.samples ?? [];
  for (const id of sampleIds) {
    const preset = presets.find((p) => p.id === id);
    if (!preset) { err(`jeff sample ${id}: preset missing from src/presets/*.js`); continue; }
    const job = renderer.makeJob(preset, modules);
    const recorded = catalogSamples.find((s) => s.id === id);
    if (!recorded) { err(`jeff sample ${id}: catalog sample record missing`); continue; }
    const frames = ["early", "mid", "late"].map((k) => recorded[k]?.frame);
    if (frames.some((f) => !Number.isInteger(f) || f < 0 || f >= job.frameCount)) {
      err(`jeff sample ${id}: recorded frame numbers are invalid (${frames.join(",")} for ${job.frameCount} frames)`);
      continue;
    }
    const rendered = frames.map((f) => { const r = job.frame(f); return { frame: f, opaque: r.opaque, sha: sha256(Buffer.from(r.pixels)) }; });
    const deterministic = rendered[1].sha === sha256(Buffer.from(job.frame(recorded.mid.frame).pixels));
    const rows = ["early", "mid", "late"].map((k, i) => ({
      key: k,
      frame: rendered[i].frame,
      opaque: rendered[i].opaque,
      expectedOpaque: recorded[k].opaque,
      sha: rendered[i].sha,
      expectedSha: recorded[k].rgbaSha,
      opaqueMatch: rendered[i].opaque === recorded[k].opaque,
      shaMatch: rendered[i].sha === recorded[k].rgbaSha,
    }));
    const dimsMatch = recorded.dims?.w === job.w && recorded.dims?.h === job.h && recorded.dims?.frames === job.frameCount && recorded.dims?.fps === job.fps &&
      Math.abs((recorded.dims?.durationSec ?? -1) - Math.round(job.totalSeconds() * 1000) / 1000) < 0.001;
    const catalogEffect = jf.effects.find((e) => e.id === id);
    const effectMatch = !catalogEffect || (catalogEffect.size?.[0] === job.w && catalogEffect.size?.[1] === job.h && Math.abs((catalogEffect.durationSec ?? -1) - Math.round(job.totalSeconds() * 1000) / 1000) < 0.01);
    results.push({ id, w: job.w, h: job.h, frames: job.frameCount, fps: job.fps, durationSec: Math.round(job.totalSeconds() * 1000) / 1000, rows, deterministic, dimsMatch, effectMatch });
    expected(`jeff ${id}: dims/timing match catalog sample record`, dimsMatch, JSON.stringify({ w: job.w, h: job.h, frames: job.frameCount, fps: job.fps, duration: Math.round(job.totalSeconds() * 1000) / 1000 }));
    expected(`jeff ${id}: effect size/duration match catalog entry`, effectMatch);
    for (const row of rows) expected(`jeff ${id} ${row.key} frame ${row.frame}: opaque=${row.opaque} sha=${row.sha}`, row.opaqueMatch && row.shaMatch, `expected opaque=${row.expectedOpaque} sha=${row.expectedSha}`);
    expected(`jeff ${id}: deterministic re-render`, deterministic);
  }
  return { stageFreeEntry: ["src/core/renderer.js", "src/modules/*.js (13)", "src/presets/*.js"], presetCount: presets.length, results };
}

async function renderCodex() {
  const ref = join(opt.root, "pixel-vfx-codex");
  if (!existsSync(ref)) throw new Error(`pixel-vfx-codex checkout missing at ${ref}`);
  const read = (p) => readFileSync(join(ref, p), "utf8");
  vm.runInThisContext(read("engine/pxfx.js"), { filename: "engine/pxfx.js" });
  vm.runInThisContext(read("engine/kit.js"), { filename: "engine/kit.js" });
  const PXFX = globalThis.PXFX;
  const meta = JSON.parse(read("data/meta.json"));
  for (const e of meta) vm.runInThisContext(read(`fx/${e.id}.js`), { filename: `fx/${e.id}.js` });
  const defined = PXFX.all().map((d) => d.id).sort();
  expected("codex: 138 PXFX.define ids match registry", defined.length === 138 && JSON.stringify(defined) === JSON.stringify(meta.map((m) => m.id).sort()));
  const view = new PXFX.View(null, 240, 150);
  view.mode = "3d"; view.night = false; view.params = {}; view.tune = {};
  const sampleIds = ["fireball", "impact-frame", "sword-rain", "petal-blade-storm"];
  const catalogSamples = cx.samples ?? [];
  const results = [];
  for (const id of sampleIds) {
    const def = PXFX.get(id);
    if (!def) { err(`codex sample ${id}: PXFX.define missing`); continue; }
    const recorded = catalogSamples.find((s) => s.id === id);
    if (!recorded) { err(`codex sample ${id}: catalog sample record missing`); continue; }
    const recFrames = recorded.frames ?? [];
    if (recFrames.length !== 3 || recFrames.some((f) => typeof f.t !== "number" || typeof f.sha256 !== "string" || typeof f.changedPixels !== "number")) {
      err(`codex sample ${id}: catalog sample record must contain 3 frames with t/sha256/changedPixels`);
      continue;
    }
    if (recorded.mode && recorded.mode !== "3d 240x150") warn(`codex sample ${id}: catalog mode ${recorded.mode} (verifier renders 3d 240x150)`);
    const timing = PXFX.timing(def, {});
    const rendered = recFrames.map((rec) => {
      view.renderAt(def, PXFX.frameTime(rec.t, "3d"), timing);
      let changed = 0;
      const bg = view.pix[0] & 0xffffff;
      for (let i = 0; i < view.pix.length; i++) if ((view.pix[i] & 0xffffff) !== bg) changed++;
      return { t: rec.t, changed, expectedChanged: rec.changedPixels, sha: sha256(Buffer.from(view.pix.buffer, view.pix.byteOffset, view.pix.byteLength)), expectedSha: rec.sha256 };
    });
    view.renderAt(def, PXFX.frameTime(recFrames[1].t, "3d"), timing);
    const deterministic = sha256(Buffer.from(view.pix.buffer, view.pix.byteOffset, view.pix.byteLength)) === rendered[1].sha;
    const rows = rendered.map((r) => ({ ...r, changedMatch: r.changed === r.expectedChanged, shaMatch: r.sha === r.expectedSha }));
    results.push({ id, displaySec: Math.round(timing.length * 100) / 100, rows, deterministic });
    for (const [i, row] of rows.entries()) expected(`codex ${id} frame[${i}] t=${row.t}s: changedPixels=${row.changed} sha=${row.sha}`, row.changedMatch && row.shaMatch, `expected changedPixels=${row.expectedChanged} sha=${row.expectedSha}`);
    expected(`codex ${id}: deterministic re-render`, deterministic);
  }
  return { engine: ["engine/pxfx.js", "engine/kit.js"], registry: meta.length, results };
}

let jeffSamples = null, codexSamples = null;
if (opt.samples) {
  const wantJeff = !selected || selected.has("jeff-fx-forge");
  const wantCodex = !selected || selected.has("pixel-vfx-codex");
  if (wantJeff) {
    try { jeffSamples = await renderJeff(); } catch (e) { err(`jeff samples failed: ${e.message}`); }
  } else sampleNotes.push("jeff-fx-forge not in --only subset: Jeff samples skipped");
  if (wantCodex) {
    try { codexSamples = await renderCodex(); } catch (e) { err(`codex samples failed: ${e.message}`); }
  } else sampleNotes.push("pixel-vfx-codex not in --only subset: Codex samples skipped");
} else {
  sampleNotes.push("--no-samples: frame verification skipped");
}

// ---------------------------------------------------------------- output
const checkedReferenceIds = referenceIds.filter((id) => !selected || selected.has(id));
const skippedReferenceIds = referenceIds.filter((id) => selected && !selected.has(id));
const report = {
  mode: selected ? "subset" : "full",
  catalog: opt.catalog,
  root: opt.root,
  upstreamRoot: upstream,
  summary: {
    projects: projects.length,
    entries: allEffectKeys.size,
    checks: checks.length,
    errors: errors.length,
    warnings: warnings.length,
    checkedCheckouts: checkedReferenceIds.length + 1, // + the self project
    skippedCheckouts: skippedReferenceIds.length,
  },
  checkedProjects: selected ? [...selected] : ["<all 46 references>"],
  skippedProjects: skippedReferenceIds,
  useCounts,
  licences: { codex: cx?.license, ogl: byId.ogl?.license },
  jeff: jeffSamples && { presetCount: jeffSamples.presetCount ?? null, stageFreeEntry: jeffSamples.stageFreeEntry, results: jeffSamples.results },
  codex: codexSamples && { registry: codexSamples.registry, engine: codexSamples.engine, results: codexSamples.results },
  sampleNotes,
  checks,
  errors,
  warnings,
};
if (opt.jsonOut) writeFileSync(opt.jsonOut, JSON.stringify(report, null, 2) + "\n");
if (opt.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`catalog : ${opt.catalog}`);
  console.log(`refs    : ${opt.root} (pixelfx upstream: ${upstream})`);
  console.log(`mode    : ${report.mode}${selected ? ` (--only ${[...selected].join(" ")})` : " (all 46 references + self)"}`);
  console.log(`projects: ${projects.length} | unique entries: ${allEffectKeys.size}`);
  console.log(`checkouts: ${report.summary.checkedCheckouts} required / ${report.summary.skippedCheckouts} skipped`);
  if (selected) console.log(`checked : ${[...selected].join(", ")} (+ code-fx self)`);
  if (skippedReferenceIds.length) console.log(`skipped : ${skippedReferenceIds.join(", ")}`);
  console.log(`uses    : native ${useCounts.native}, adapt ${useCounts.adapt}, offline-preview ${useCounts.offlinePreview}, official-preview ${useCounts.officialPreview}, index-only ${useCounts.indexOnly}, duplicate ${useCounts.duplicate}, blocked ${useCounts.blocked}`);
  if (jeffSamples) {
    console.log(`\nJeff FX: no-stage entry (${jeffSamples.presetCount} presets via ${jeffSamples.stageFreeEntry.join(" + ")}) - frames compared to catalog sample records`);
    for (const r of jeffSamples.results) {
      const frames = r.rows.map((x) => `${x.key} f${x.frame} opaque=${x.opaque}${x.opaqueMatch && x.shaMatch ? "✓" : "✗"} sha=${x.sha}${x.shaMatch ? "✓" : ` (expected ${x.expectedSha})`}`).join("  ");
      console.log(`  ${r.id.padEnd(18)} ${r.w}x${r.h} ${r.durationSec}s @${r.fps}  ${frames}  deterministic=${r.deterministic}  recordMatch=${r.dimsMatch && r.effectMatch}`);
    }
  }
  if (codexSamples) {
    console.log(`\nPixel VFX Codex: ${codexSamples.registry} registry entries via ${codexSamples.engine.join(" + ")} - frames compared to catalog sample records`);
    for (const r of codexSamples.results) {
      const frames = r.rows.map((f, i) => `[${i}]t=${f.t}s changed=${f.changed}${f.changedMatch && f.shaMatch ? "✓" : "✗"} sha=${f.sha}${f.shaMatch ? "✓" : ` (expected ${f.expectedSha})`}`).join("  ");
      console.log(`  ${r.id.padEnd(18)} ${frames}  deterministic=${r.deterministic}`);
    }
  }
  for (const n of sampleNotes) console.log(`note    : ${n}`);
  if (warnings.length) { console.log(`\nWARNINGS (${warnings.length})`); for (const w of warnings) console.log("  - " + w); }
  if (errors.length) { console.log(`\nFAIL (${errors.length})`); for (const e of errors) console.log("  - " + e); }
  else console.log(`\nOK: ${checks.length} checks passed (${warnings.length} warning${warnings.length === 1 ? "" : "s"})`);
}
process.exit(errors.length ? 1 : 0);