#!/usr/bin/env node
// Verify catalog/references.json against a shared reference checkout directory, including the
// representative no-stage Jeff FX renders and Pixel VFX Codex registry/renders.
//
//   node tools/verify-reference-catalog.mjs --root work/reference
//   node tools/verify-reference-catalog.mjs --root "G:/personal ai project/code-fx/work/reference"
//   node tools/verify-reference-catalog.mjs --root work/reference --upstream-root references/pixelfx
//   node tools/verify-reference-catalog.mjs --root work/reference --no-samples --json
//
// --root           shared checkout directory holding the 45 external <projectId> checkouts
// --upstream-root  Pixelfx upstream checkout (default: references/pixelfx relative to repo root,
//                  falling back to <root>/pixelfx)
// --catalog        catalog file (default: catalog/references.json)
// --samples        render the Jeff/Codex sample frames (default: on; --no-samples disables)
// --json           print the machine-readable report instead of the human summary
//
// No network, no npm dependencies. Source files, samples and logs are never written by this tool.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import vm from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = { root: join(ROOT, "work", "reference"), upstreamRoot: null, catalog: join(ROOT, "catalog", "references.json"), samples: true, json: false, jsonOut: null };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--root") opt.root = resolve(process.cwd(), argv[++i] ?? "");
  else if (a === "--upstream-root") opt.upstreamRoot = resolve(process.cwd(), argv[++i] ?? "");
  else if (a === "--catalog") opt.catalog = resolve(process.cwd(), argv[++i] ?? "");
  else if (a === "--json-out") opt.jsonOut = resolve(process.cwd(), argv[++i] ?? "");
  else if (a === "--no-samples") opt.samples = false;
  else if (a === "--json") opt.json = true;
  else if (a === "-h" || a === "--help") {
    console.log("usage: node tools/verify-reference-catalog.mjs [--root DIR] [--upstream-root DIR] [--catalog FILE] [--json] [--json-out FILE] [--no-samples]");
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
const upstream = opt.upstreamRoot ?? (existsSync(join(ROOT, "references", "pixelfx")) ? join(ROOT, "references", "pixelfx") : join(opt.root, "pixelfx"));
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
  const dir = checkoutDir(p);
  const checkoutUsable = p.localCheckout?.status === "usable";
  if (!checkoutUsable) warn(`${p.id}: local checkout not marked usable (${p.localCheckout?.status ?? "no localCheckout"})`);
  if (checkoutUsable && !existsSync(dir)) err(`${p.id}: checkout missing at ${dir}`);
  if (checkoutUsable && existsSync(dir)) {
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
    if (e.sourcePath && checkoutUsable) {
      if (!existsSync(join(dir, e.sourcePath))) err(`${key}: sourcePath missing in checkout: ${e.sourcePath}`);
      const ownUrl = `${p.repo}/blob/${p.commit}/${e.sourcePath}`;
      if (e.sourceUrl !== ownUrl) err(`${key}: sourceUrl is not its own pinned blob (${e.sourceUrl})`);
    }
    if (e.recommendedUse === "duplicate") {
      if (!e.canonicalEffectId) err(`${key}: duplicate without canonicalEffectId`);
      const target = byId[e.canonicalEffectId?.split(":")[0]]?.effects.find((x) => `${e.canonicalEffectId.split(":")[0]}:${x.id}` === e.canonicalEffectId);
      if (!target) err(`${key}: canonicalEffectId does not resolve: ${e.canonicalEffectId}`);
      else {
        const targetProject = byId[e.canonicalEffectId.split(":")[0]];
        const canonDir = checkoutDir(targetProject);
        if (checkoutUsable && existsSync(join(canonDir, target.sourcePath))) ok(`${key}: canonical target exists`);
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
const sampleReports = [];
function renderJeff() {
  const ref = join(opt.root, "jeff-fx-forge");
  if (!existsSync(ref)) return { skipped: true, reason: "checkout missing" };
  const base = pathToFileURL(ref).href;
  const modules = {};
  const moduleNames = ["particles", "burst", "light", "ring", "glyph", "anqi", "lightning_thrust", "wind_orb", "taiji", "dragon", "dragon_claw", "gatling", "grenade"];
  const importAll = async () => {
    const renderer = await import(`${base}/src/core/renderer.js`);
    for (const n of moduleNames) { const m = (await import(`${base}/src/modules/${n}.js`)).default; modules[m.id] = m; }
    const presets = [
      ...(await import(`${base}/src/presets/wuxia.js`)).default,
      ...(await import(`${base}/src/presets/heavy.js`)).default,
      ...(await import(`${base}/src/presets/fireworks.js`)).default,
    ];
    return { renderer, presets };
  };
  return importAll().then(({ renderer, presets }) => {
    const results = [];
    const samples = ["flying_dragon", "taiji_formation", "grenade_frost", "firework_willow"];
    const catalogSamples = jf.samples ?? [];
    for (const id of samples) {
      const preset = presets.find((p) => p.id === id);
      if (!preset) throw new Error(`jeff preset missing: ${id}`);
      const job = renderer.makeJob(preset, modules);
      const frames = [0, Math.floor(job.frameCount / 2), job.frameCount - 1];
      const rendered = frames.map((f) => { const r = job.frame(f); return { frame: f, opaque: r.opaque, sha: sha256(Buffer.from(r.pixels)) }; });
      const again = sha256(Buffer.from(job.frame(frames[1]).pixels));
      const recorded = catalogSamples.find((s) => s.id === id);
      const catalogEffect = jf.effects.find((e) => e.id === id);
      const entry = {
        id,
        w: job.w, h: job.h, frames: job.frameCount, fps: job.fps,
        durationSec: Math.round(job.totalSeconds() * 1000) / 1000,
        early: rendered[0].opaque, mid: rendered[1].opaque, late: rendered[2].opaque,
        deterministic: again === rendered[1].sha,
        catalogMatch: !catalogEffect || (catalogEffect.size?.[0] === job.w && catalogEffect.size?.[1] === job.h && Math.abs((catalogEffect.durationSec ?? -1) - Math.round(job.totalSeconds() * 1000) / 1000) < 0.01),
        recordedMatch: !recorded || (recorded.dims?.w === job.w && recorded.dims?.h === job.h && recorded.dims?.frames === job.frameCount && recorded.dims?.durationSec === Math.round(job.totalSeconds() * 1000) / 1000),
      };
      results.push(entry);
      expected(`jeff sample ${id}: non-empty + deterministic`, entry.early + entry.mid + entry.late > 0 && entry.deterministic);
      expected(`jeff sample ${id}: catalog record matches`, entry.catalogMatch && entry.recordedMatch);
    }
    return { stageFreeEntry: ["src/core/renderer.js", "src/modules/*.js (13)", "src/presets/*.js"], presetCount: presets.length, results };
  });
}

function renderCodex() {
  const ref = join(opt.root, "pixel-vfx-codex");
  if (!existsSync(ref)) return { skipped: true, reason: "checkout missing" };
  const read = (p) => readFileSync(join(ref, p), "utf8");
  vm.runInThisContext(read("engine/pxfx.js"), { filename: "engine/pxfx.js" });
  vm.runInThisContext(read("engine/kit.js"), { filename: "engine/kit.js" });
  const PXFX = globalThis.PXFX;
  const fxFiles = readFileSync(join(ref, "data/meta.json"), "utf8");
  const meta = JSON.parse(fxFiles);
  for (const e of meta) vm.runInThisContext(read(`fx/${e.id}.js`), { filename: `fx/${e.id}.js` });
  const defined = PXFX.all().map((d) => d.id).sort();
  expected("codex: 138 PXFX.define ids match registry", defined.length === 138 && JSON.stringify(defined) === JSON.stringify(meta.map((m) => m.id).sort()));
  const view = new PXFX.View(null, 240, 150);
  view.mode = "3d"; view.night = false; view.params = {}; view.tune = {};
  const samples = ["fireball", "impact-frame", "sword-rain", "petal-blade-storm"];
  const rows = [];
  for (const id of samples) {
    const def = PXFX.get(id);
    const timing = PXFX.timing(def, {});
    const times = [0.25, 0.5, 0.75].map((k) => timing.length * k);
    const frames = times.map((t) => {
      view.renderAt(def, PXFX.frameTime(t, "3d"), timing);
      let changed = 0;
      const bg = view.pix[0] & 0xffffff;
      for (let i = 0; i < view.pix.length; i++) if ((view.pix[i] & 0xffffff) !== bg) changed++;
      return { t: Math.round(t * 1000) / 1000, changed, sha: sha256(Buffer.from(view.pix.buffer, view.pix.byteOffset, view.pix.byteLength)) };
    });
    view.renderAt(def, PXFX.frameTime(times[1], "3d"), timing);
    const deterministic = sha256(Buffer.from(view.pix.buffer, view.pix.byteOffset, view.pix.byteLength)) === frames[1].sha;
    const catalogEffect = cx.effects.find((e) => e.id === id);
    rows.push({ id, pack: catalogEffect?.pack ?? meta.find((m) => m.id === id)?.pack ?? "game", displaySec: Math.round(timing.length * 100) / 100, frames, deterministic });
    expected(`codex sample ${id}: non-empty + deterministic`, frames.every((f) => f.changed > 0) && deterministic);
  }
  return { engine: ["engine/pxfx.js", "engine/kit.js"], registry: meta.length, results: rows };
}

let jeffSamples = null, codexSamples = null;
if (opt.samples) {
  jeffSamples = await renderJeff();
  codexSamples = await renderCodex();
}

// ---------------------------------------------------------------- output
const report = {
  catalog: opt.catalog,
  root: opt.root,
  upstreamRoot: upstream,
  summary: { projects: projects.length, entries: allEffectKeys.size, checks: checks.length, errors: errors.length, warnings: warnings.length },
  useCounts,
  licences: { codex: cx?.license, ogl: byId.ogl?.license },
  jeff: jeffSamples && { presetCount: jeffSamples.presetCount ?? null, stageFreeEntry: jeffSamples.stageFreeEntry, results: jeffSamples.results },
  codex: codexSamples && { registry: codexSamples.registry, engine: codexSamples.engine, results: codexSamples.results },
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
  console.log(`projects: ${projects.length} | unique entries: ${allEffectKeys.size}`);
  console.log(`uses    : native ${useCounts.native}, adapt ${useCounts.adapt}, offline-preview ${useCounts.offlinePreview}, official-preview ${useCounts.officialPreview}, index-only ${useCounts.indexOnly}, duplicate ${useCounts.duplicate}, blocked ${useCounts.blocked}`);
  if (jeffSamples && !jeffSamples.skipped) {
    console.log(`\nJeff FX: no-stage entry (${jeffSamples.presetCount} presets via ${jeffSamples.stageFreeEntry.join(" + ")})`);
    for (const r of jeffSamples.results) console.log(`  ${r.id.padEnd(18)} ${r.w}x${r.h} ${r.durationSec}s @${r.fps}  early/mid/late opaque ${r.early}/${r.mid}/${r.late}  deterministic=${r.deterministic}  catalogMatch=${r.catalogMatch && r.recordedMatch}`);
  }
  if (codexSamples && !codexSamples.skipped) {
    console.log(`\nPixel VFX Codex: ${codexSamples.registry} registry entries via ${codexSamples.engine.join(" + ")}`);
    for (const r of codexSamples.results) console.log(`  ${r.id.padEnd(18)} pack=${r.pack} ${r.displaySec}s  changed pixels early/mid/late ${r.frames.map((f) => f.changed).join("/")}  deterministic=${r.deterministic}`);
  }
  if (warnings.length) { console.log(`\nWARNINGS (${warnings.length})`); for (const w of warnings) console.log("  - " + w); }
  if (errors.length) { console.log(`\nFAIL (${errors.length})`); for (const e of errors) console.log("  - " + e); }
  else console.log(`\nOK: ${checks.length} checks passed (${warnings.length} warning${warnings.length === 1 ? "" : "s"})`);
}
process.exit(errors.length ? 1 : 0);