#!/usr/bin/env node
// Jeff-FX-forge 31 项资产枚举 / 数据校验 / 运行时可复现脚本（零第三方依赖，Node >= 18，零浏览器）。
//
//   枚举 + 校验数据：
//     node work/composition/scan/scan-jeff.mjs
//     node work/composition/scan/scan-jeff.mjs --repo "<Jeff-FX-forge checkout>"
//
//   额外跑运行时验证（全部 31 项出帧 + 4 个指定样本早/中/晚帧、seed/主色板覆写、零舞台入口对比）：
//     node work/composition/scan/scan-jeff.mjs --render --out work/tmp/jeff-scan/scan-render
//
// 数据来源（项目工作树相对路径）：
//   work/composition/data/jeff-assets.json  (31 条资产)
//   work/composition/data/jeff-project.json (项目记录)
// 固定版本：commit 692db658bed853ffb4258f47852253ffcd51c8a9
//
// 退出码：0 = 全部通过；1 = 校验或运行时失败；2 = 用法/环境错误（例如找不到 checkout）。

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const WT = path.resolve(SCRIPT_DIR, "..", "..", ".."); // work/composition/scan -> 工作树根
const DATA_DIR = path.resolve(SCRIPT_DIR, "..", "data");
const FIXED_COMMIT = "692db658bed853ffb4258f47852253ffcd51c8a9";
const PROJECT_ID = "jeff-fx-forge";
const REPO_URL = "https://github.com/jeffstudio-dev/Jeff-FX-forge";
const EXPECTED_IDS = [
  "flying_dragon", "double_dragon", "dragon_claw", "kunai", "shuriken", "shuriken_lightning", "feibiao",
  "feibiao_volley", "lightning_lunge", "wind_blade_orb", "taiji_formation",
  "gatling_storm", "grenade_blaze", "grenade_frost", "grenade_thunder",
  "firework_sphere", "firework_willow", "firework_palm", "firework_ring", "firework_saturn", "firework_crossette",
  "firework_multibreak", "firework_crackle", "firework_strobe", "firework_heart", "firework_star", "firework_smile",
  "firework_text", "firework_fountain", "firework_fan", "firework_waterfall",
];
const SAMPLES = ["flying_dragon", "taiji_formation", "grenade_frost", "firework_willow"];
const DEMO_IDS = ["shuriken", "shuriken_lightning", "feibiao", "feibiao_volley", "lightning_lunge", "wind_blade_orb"];

const args = process.argv.slice(2);
const hasFlag = (f) => args.includes(f);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};

let failures = 0;
const fail = (msg) => { failures++; console.error(`ERROR ${msg}`); };
const ok = (msg) => console.log(`ok    ${msg}`);
const info = (msg) => console.log(`      ${msg}`);

function usageExit(msg) {
  console.error(`ERROR ${msg}`);
  console.error("usage: node work/composition/scan/scan-jeff.mjs [--repo <checkout>] [--render] [--out <dir>]");
  process.exit(2);
}

// ---------------------------------------------------------------- 1. locate the checkout
function findRepo() {
  const fromOpt = opt("--repo");
  const candidates = [];
  if (fromOpt) candidates.push(path.resolve(fromOpt));
  if (process.env.JEFF_FX_REPO) candidates.push(path.resolve(process.env.JEFF_FX_REPO));
  candidates.push(path.resolve(WT, "work", "reference", "jeff-fx-forge"));
  candidates.push(path.resolve(WT, "..", "..", "code-fx", "work", "reference", "jeff-fx-forge"));
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "src", "index.js"))) return c;
  }
  console.error("ERROR 找不到 Jeff-FX-forge checkout（需包含 src/index.js）。已尝试：");
  for (const c of candidates) console.error(`      - ${c}`);
  console.error("      修复：在项目主工作区共享目录或本工作树忽略目录里浅克隆固定版本：");
  console.error('        git init work/reference/jeff-fx-forge && git -C work/reference/jeff-fx-forge remote add origin ' + REPO_URL);
  console.error(`        git -C work/reference/jeff-fx-forge fetch --depth 1 origin ${FIXED_COMMIT}`);
  console.error("        git -C work/reference/jeff-fx-forge checkout FETCH_HEAD");
  console.error("      或显式指定：node work/composition/scan/scan-jeff.mjs --repo <path>");
  process.exit(2);
}

const repo = findRepo();
const repoFile = (rel) => path.join(repo, ...rel.split("/"));
const url = (rel) => pathToFileURL(repoFile(rel)).href;
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const fmt = (v) => Number(v.toFixed(3));

let FX;
try {
  FX = await import(url("src/index.js"));
} catch (e) {
  usageExit(`checkout 存在但 src/index.js 无法加载：${e.message}`);
}

// ---------------------------------------------------------------- 2. enumerate presets from the checkout
const enumerated = FX.list().map((e) => ({ id: e.id, category: e.category, name: e.name, nameEn: e.name_en, layers: e.layers.map((l) => l.module) }));
const byCategory = {};
for (const e of enumerated) byCategory[e.category] = (byCategory[e.category] || 0) + 1;
const enumIds = enumerated.map((e) => e.id);

console.log(`== Jeff-FX-forge 枚举（${repo}）`);
info(`VERSION=${FX.VERSION}  list()=${enumerated.length}  wuxia=${byCategory.wuxia || 0} heavy=${byCategory.heavy || 0} fireworks=${byCategory.fireworks || 0}`);
if (enumerated.length !== 31) fail(`list() 数量 ${enumerated.length}，基线为 31`);
else ok("list() 总数 31");
if ((byCategory.wuxia || 0) !== 11 || (byCategory.heavy || 0) !== 4 || (byCategory.fireworks || 0) !== 16) {
  fail(`分类计数 ${JSON.stringify(byCategory)}，基线为 wuxia 11 / heavy 4 / fireworks 16`);
} else ok("分类计数 wuxia 11 / heavy 4 / fireworks 16");
const missing = EXPECTED_IDS.filter((id) => !enumIds.includes(id));
const extra = enumIds.filter((id) => !EXPECTED_IDS.includes(id));
if (missing.length) fail(`checkout 缺少预期 preset：${missing.join(", ")}`);
if (extra.length) fail(`checkout 出现额外 preset：${extra.join(", ")}`);
if (!missing.length && !extra.length) ok("31 个 preset id 与固定版本清单逐一致");

// 记录 checkout commit（浅克隆 detached HEAD）
let headCommit = null;
try {
  headCommit = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  info(`checkout HEAD = ${headCommit}`);
  if (headCommit !== FIXED_COMMIT) fail(`checkout HEAD ${headCommit} != 固定版本 ${FIXED_COMMIT}`);
  else ok("checkout HEAD 等于固定版本 SHA");
} catch {
  info("WARN 无法执行 git rev-parse（可能不在 git checkout 中），跳过 HEAD 校验");
}

// ---------------------------------------------------------------- 3. load + validate deliverable JSON
const assetsFile = path.join(DATA_DIR, "jeff-assets.json");
const projectFile = path.join(DATA_DIR, "jeff-project.json");
for (const f of [assetsFile, projectFile]) if (!fs.existsSync(f)) usageExit(`缺少交付数据文件：${f}`);
let assets, project;
try {
  assets = readJson(assetsFile);
  project = readJson(projectFile);
} catch (e) {
  usageExit(`交付 JSON 无法解析：${e.message}`);
}

console.log(`== 校验数据（${path.relative(WT, DATA_DIR)}/）`);
const CATEGORIES = ["overall", "layered", "choreographed", "unverified"];
const DEPTHS = ["source", "batch", "sample"];
const STYLES = ["pixel", "cartoon", "realistic", "other", "unknown"];
const KINDS = ["static", "runtime"];
const requiredAssetKeys = ["id", "projectId", "effectId", "name", "style", "sourcePath", "commit", "category", "depth", "reason", "evidence", "standalonePlayable", "subEffectCount", "arrangement", "subEffects", "features", "notes", "previewUrl", "canonicalEffectId"];
const requiredFeatureKeys = ["form", "act", "drawBack", "drawPasses", "emitters", "additiveLight", "actor", "loop", "options"];
const seen = new Set();
const lineCache = new Map();
const fileLines = (rel) => {
  if (!lineCache.has(rel)) {
    const abs = repoFile(rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
    lineCache.set(rel, fs.readFileSync(abs, "utf8").split("\n").length);
  }
  return lineCache.get(rel);
};
const checkEvidence = (asset, ev, idx) => {
  const where = `${asset.id} evidence[${idx}]`;
  if (!ev || typeof ev !== "object") return fail(`${where} 不是对象`);
  if (!KINDS.includes(ev.kind)) return fail(`${where}.kind=${ev.kind} 不在 ${KINDS.join("|")}`);
  if (typeof ev.path !== "string" || !ev.path) return fail(`${where}.path 缺失`);
  if (typeof ev.lines !== "string" || !/^\d+(?:-\d+)?$/.test(ev.lines)) return fail(`${where}.lines=${JSON.stringify(ev.lines)} 不合法（应为 "42" 或 "12-34"）`);
  if (typeof ev.note !== "string" || !ev.note.trim()) return fail(`${where}.note 缺失`);
  const n = fileLines(ev.path);
  if (n === null) return fail(`${where}.path=${ev.path} 在 checkout 中不存在`);
  const [a0, b0] = ev.lines.split("-").map(Number);
  const a = a0, b = b0 ?? a0;
  if (!(a >= 1 && b >= a && b <= n)) fail(`${where}.lines=${ev.lines} 超出 ${ev.path}（共 ${n} 行）`);
};

if (!Array.isArray(assets)) usageExit("jeff-assets.json 顶层不是数组");
if (assets.length !== 31) fail(`assets 条数 ${assets.length}，基线 31`);
else ok("assets 条数 31");
const catCount = {};
for (const a of assets) {
  catCount[a.category] = (catCount[a.category] || 0) + 1;
  for (const k of requiredAssetKeys) if (!(k in a)) fail(`${a.id || "<no id>"} 缺字段 ${k}`);
  if (!a.id) { fail("存在无 id 的条目"); continue; }
  if (seen.has(a.id)) fail(`重复 id：${a.id}`);
  seen.add(a.id);
  if (a.id !== `${PROJECT_ID}:${a.effectId}`) fail(`${a.id} 不符合 "${PROJECT_ID}:<preset id>"`);
  if (a.projectId !== PROJECT_ID) fail(`${a.id}.projectId=${a.projectId}`);
  if (!enumIds.includes(a.effectId)) fail(`${a.id}.effectId 不在 checkout 枚举内`);
  if (!STYLES.includes(a.style)) fail(`${a.id}.style=${a.style}`);
  if (!CATEGORIES.includes(a.category)) fail(`${a.id}.category=${a.category}`);
  if (!DEPTHS.includes(a.depth)) fail(`${a.id}.depth=${a.depth}`);
  if (!/^[0-9a-f]{40}$/.test(a.commit)) fail(`${a.id}.commit 不是 40 位小写 SHA`);
  if (a.commit !== FIXED_COMMIT) fail(`${a.id}.commit != ${FIXED_COMMIT}`);
  if (typeof a.name !== "string" || !a.name.trim()) fail(`${a.id}.name 缺失`);
  if (typeof a.reason !== "string" || !a.reason.trim()) fail(`${a.id}.reason 缺失`);
  if (!Array.isArray(a.evidence) || a.evidence.length < 1) fail(`${a.id}.evidence 为空`);
  else a.evidence.forEach((ev, i) => checkEvidence(a, ev, i));
  if (typeof a.sourcePath !== "string" || fileLines(a.sourcePath) === null) fail(`${a.id}.sourcePath=${a.sourcePath} 在 checkout 中不存在`);
  const f = a.features || {};
  for (const k of requiredFeatureKeys) if (!(k in f)) fail(`${a.id}.features 缺字段 ${k}`);
  if (f.form != null && !["pure", "sim", "other"].includes(f.form)) fail(`${a.id}.features.form=${f.form}`);
  if (!["none", "single", "multi"].includes(a.arrangement)) fail(`${a.id}.arrangement=${a.arrangement}`);
  if (a.category === "choreographed") {
    if (!(a.subEffectCount >= 1)) fail(`${a.id} choreographed 但 subEffectCount=${a.subEffectCount}`);
    if (!Array.isArray(a.subEffects) || a.subEffects.length < 1) fail(`${a.id} choreographed 但 subEffects 为空`);
    if (a.arrangement === "none") fail(`${a.id} choreographed 但 arrangement=none`);
  } else {
    if (a.subEffectCount !== 0) fail(`${a.id} 非 choreographed 但 subEffectCount=${a.subEffectCount}`);
    if (a.arrangement !== "none") fail(`${a.id} 非 choreographed 但 arrangement=${a.arrangement}`);
    if (Array.isArray(a.subEffects) && a.subEffects.length) fail(`${a.id} 非 choreographed 但 subEffects 非空`);
  }
}
const assetEffectIds = assets.map((a) => a.effectId);
const missingInData = enumIds.filter((id) => !assetEffectIds.includes(id));
const extraInData = assetEffectIds.filter((id) => !enumIds.includes(id));
if (missingInData.length) fail(`数据缺少 preset：${missingInData.join(", ")}`);
if (extraInData.length) fail(`数据多出 preset：${extraInData.join(", ")}`);
if (!missingInData.length && !extraInData.length) ok("数据 31 条与 checkout 枚举一一对应");

const depthCount = {};
for (const a of assets) depthCount[a.depth] = (depthCount[a.depth] || 0) + 1;
ok(`分类统计 ${JSON.stringify(catCount)}；深度统计 ${JSON.stringify(depthCount)}`);

// project record
const requiredProjectKeys = ["id", "repo", "commit", "status", "section", "license", "licenseEvidence", "disposition", "enumeration", "checked", "notes", "remaining"];
for (const k of requiredProjectKeys) if (!(k in project)) fail(`project 缺字段 ${k}`);
if (project.id !== PROJECT_ID) fail(`project.id=${project.id}`);
if (project.repo !== REPO_URL) fail(`project.repo=${project.repo}`);
if (!/^[0-9a-f]{40}$/.test(project.commit || "")) fail("project.commit 不是 40 位 SHA");
if (project.commit !== FIXED_COMMIT) fail(`project.commit != ${FIXED_COMMIT}`);
if (project.enumeration?.total !== enumerated.length) fail(`project.enumeration.total=${project.enumeration?.total}，checkout 实际 ${enumerated.length}`);
if (!["available", "reference-only", "blocked"].includes(project.status)) fail(`project.status=${project.status}`);
if (!["pixel", "2d", "3d", "anim", "tools", "learn"].includes(project.section)) fail(`project.section=${project.section}`);
if (typeof project.remaining !== "string") fail("project.remaining 必须是字符串");
if (!project.notes || project.notes.length < 200) fail("project.notes 过短，应包含舞台依赖/最小入口/许可 NOTICE 摘要");
if (headCommit && project.commit !== headCommit) fail(`project.commit=${project.commit} != checkout HEAD ${headCommit}`);
if (!failures) ok("project 记录字段/commit/总数校验通过");

// ---------------------------------------------------------------- 4. optional runtime verification
async function renderRuntime() {
  const outDir = path.resolve(opt("--out") || path.join(WT, "work", "tmp", "jeff-scan", "scan-render"));
  fs.mkdirSync(outDir, { recursive: true });
  const { encodePNG } = await import(url("tools/png.mjs"));
  console.log(`== 运行时验证（零浏览器，输出 ${path.relative(WT, outDir)}/，Node ${process.version}）`);

  // 4.1 all 31: every frame renders, RGBA size correct, not all-empty
  const t0 = performance.now();
  const rows = [];
  for (const e of FX.list()) {
    const job = FX.makeJob(e.id);
    let opaqueFrames = 0, maxOpaque = 0, maxOpaqueFrame = -1, rgbaOk = true;
    for (let f = 0; f < job.frameCount; f++) {
      const r = job.frame(f);
      if (r.pixels.length !== job.w * job.h * 4) rgbaOk = false;
      if (r.opaque > 0) opaqueFrames++;
      if (r.opaque > maxOpaque) { maxOpaque = r.opaque; maxOpaqueFrame = f; }
    }
    rows.push({ id: e.id, w: job.w, h: job.h, frames: job.frameCount, fps: job.fps, seconds: fmt(job.totalSeconds()), opaqueFrames, maxOpaque, maxOpaqueFrame, rgbaOk });
  }
  for (const r of rows) info(`${r.id.padEnd(19)} ${String(r.w + "x" + r.h).padEnd(8)} ${String(r.frames).padStart(3)}f@${String(r.fps).padStart(2)}fps ${String(r.seconds).padStart(6)}s  nonEmpty ${r.opaqueFrames}/${r.frames}  maxOpaque ${r.maxOpaque} (f${r.maxOpaqueFrame})  rgba=${r.rgbaOk ? "ok" : "BAD"}`);
  const allOk = rows.length === 31 && rows.every((r) => r.opaqueFrames > 0 && r.rgbaOk);
  if (allOk) ok(`31/31 项 makeJob 出帧非空且 RGBA 长度 = w*h*4（${Math.round(performance.now() - t0)} ms）`);
  else fail("存在空帧或 RGBA 长度错误的 preset");

  // 4.2 four samples: early/mid/late + first/last non-empty frames, PNG + stats
  const summary = [];
  for (const id of SAMPLES) {
    const job = FX.makeJob(id);
    const picks = [0, Math.floor((job.frameCount - 1) / 2), job.frameCount - 1];
    const nonEmpty = [], opaqueByFrame = [];
    for (let f = 0; f < job.frameCount; f++) { const o = job.frame(f).opaque; opaqueByFrame.push(o); if (o > 0) nonEmpty.push(f); }
    const write = (f, tag) => {
      const r = job.frame(f);
      let nz = 0;
      for (let i = 3; i < r.pixels.length; i += 4) if (r.pixels[i] !== 0) nz++;
      const file = path.join(outDir, `${id}_${tag}_f${String(f).padStart(3, "0")}_${job.w}x${job.h}.png`);
      fs.writeFileSync(file, encodePNG(job.w, job.h, r.pixels));
      return { frame: f, tag, opaque: r.opaque, nonzero: nz, bbox: r.bbox, file: path.relative(WT, file) };
    };
    const picked = picks.map((f, i) => write(f, ["early", "mid", "late"][i]));
    const firstNE = nonEmpty[0], lastNE = nonEmpty[nonEmpty.length - 1];
    const extra = [];
    if (firstNE !== undefined) extra.push(write(firstNE, "first-nonempty"));
    if (lastNE !== undefined && lastNE !== firstNE) extra.push(write(lastNE, "last-nonempty"));

    // seed override
    const norm = FX.normalized(id);
    const baseHash = [], seedHash = [];
    const seeded = FX.makeJob(id, { globals: { seed: (norm.globals.seed | 0) + 7 } });
    for (let f = 0; f < job.frameCount; f++) { baseHash.push(sha256(job.frame(f).pixels)); seedHash.push(sha256(seeded.frame(f).pixels)); }
    const seedDiff = seedHash.filter((h, i) => h !== baseHash[i]).length;
    // palette_main override (same length red ramp)
    const main = norm.globals.palette_main;
    const n = Array.isArray(main) ? main.length : (FX.PALETTES[main] || FX.PALETTES.steel)[2].length;
    const ramp = Array.from({ length: n }, (_, i) => `#${Math.round((i / Math.max(1, n - 1)) * 255).toString(16).padStart(2, "0")}0000`);
    const pal = FX.makeJob(id, { globals: { palette_main: ramp } });
    let redBase = 0, redPal = 0, palDiff = 0;
    for (let f = 0; f < job.frameCount; f++) {
      const a = job.frame(f).pixels, b = pal.frame(f).pixels;
      if (sha256(a) !== sha256(b)) palDiff++;
      for (let i = 0; i < a.length; i += 4) {
        if (a[i + 3] > 0 && a[i] >= 150 && a[i + 1] < 80 && a[i + 2] < 80) redBase++;
        if (b[i + 3] > 0 && b[i] >= 150 && b[i + 1] < 80 && b[i + 2] < 80) redPal++;
      }
    }
    summary.push({ id, w: job.w, h: job.h, frames: job.frameCount, fps: job.fps, seconds: fmt(job.totalSeconds()), origin: job.origin.map(fmt), nonEmpty: nonEmpty.length, firstNE, lastNE, picked, extra, seedDefault: norm.globals.seed, seedDiff, paletteColors: n, paletteDiff: palDiff, redBase, redPal });
    info(`${id}: ${job.w}x${job.h} ${job.frameCount}f@${job.fps}fps ${fmt(job.totalSeconds())}s origin=[${job.origin.map(fmt).join(", ")}] nonEmpty=${nonEmpty.length}/${job.frameCount}`);
    for (const p of picked) info(`      ${p.tag.padEnd(5)} f${String(p.frame).padStart(3)} opaque=${String(p.opaque).padStart(5)} nonzeroAlpha=${String(p.nonzero).padStart(5)} bbox=[${p.bbox.join(",")}] → ${p.file}`);
    info(`      first/last non-empty f${firstNE}/f${lastNE}; seed ${norm.globals.seed}→+7 changed ${seedDiff}/${job.frameCount} frames; palette_main ${n} colors override changed ${palDiff}/${job.frameCount} frames, red-dominant ${redBase}→${redPal}`);
    const nonEmptyOk = nonEmpty.length > 0 && picked.some((p) => p.opaque > 0);
    if (!nonEmptyOk) fail(`${id} 出帧为空`);
    if (seedDiff === 0) fail(`${id} seed 覆写未改变任何帧`);
    if (palDiff === 0 || redPal <= redBase) fail(`${id} palette_main 覆写未生效`);
  }
  if (summary.every((s) => s.nonEmpty > 0 && s.seedDiff > 0 && s.paletteDiff > 0 && s.redPal > s.redBase)) ok("4 个样本：早/中/晚帧非空、seed+7 生效、palette_main 覆写生效");

  // 4.3 stage dependency + zero-stage entry parity
  const demo = FX.list().filter((e) => FX.hasDemo(e.id)).map((e) => e.id);
  if (JSON.stringify(demo) !== JSON.stringify(DEMO_IDS)) fail(`hasDemo=${JSON.stringify(demo)}，预期 ${JSON.stringify(DEMO_IDS)}`);
  else ok(`hasDemo() = ${demo.length} 项（舞台演示）：${demo.join(", ")}`);
  let noDemoThrew = false;
  try { FX.renderDemo("flying_dragon"); } catch (e) { noDemoThrew = /No demo staging/.test(String(e.message)); }
  if (noDemoThrew) ok("renderDemo('flying_dragon') 如预期抛 'No demo staging'（舞台只覆盖 6 项）");
  else fail("renderDemo('flying_dragon') 未按预期抛错");
  try { ok(`renderDemo('lightning_lunge') 舞台演示可用（${FX.renderDemo("lightning_lunge").frames.length} 帧）`); }
  catch (e) { fail(`renderDemo('lightning_lunge') 失败：${e.message}`); }

  // zero-stage entry: core/renderer + modules + presets, never imports src/index.js or src/stage
  const core = await import(url("src/core/renderer.js"));
  const MODULES = Object.fromEntries(await Promise.all(
    ["particles", "burst", "light", "ring", "glyph", "anqi", "lightning_thrust", "wind_orb", "taiji", "dragon", "dragon_claw", "gatling", "grenade"]
      .map(async (m) => [m, (await import(url(`src/modules/${m}.js`))).default]),
  ));
  const presetById = new Map();
  for (const f of ["wuxia", "heavy", "fireworks"]) for (const p of (await import(url(`src/presets/${f}.js`))).default) presetById.set(p.id, p);
  let parity = true;
  for (const id of SAMPLES) {
    const job = core.makeJob(presetById.get(id), MODULES);
    const h = [];
    for (let f = 0; f < job.frameCount; f++) h.push(sha256(job.frame(f).pixels));
    const viaCore = sha256(h.join(","));
    const j2 = FX.makeJob(id), h2 = [];
    for (let f = 0; f < j2.frameCount; f++) h2.push(sha256(j2.frame(f).pixels));
    const equal = viaCore === sha256(h2.join(","));
    if (!equal) parity = false;
    info(`zero-stage ${id.padEnd(19)} hashCore=${viaCore.slice(0, 16)} hashIndex=${sha256(h2.join(",")).slice(0, 16)} identical=${equal}`);
  }
  if (parity) ok("零舞台最小入口（core/renderer+modules+presets）与 src/index.js 路径逐帧哈希一致");
  else fail("零舞台入口与 src/index.js 出帧不一致");

  // JSON summary for notes
  fs.writeFileSync(path.join(outDir, "runtime-summary.json"), JSON.stringify({ node: process.version, version: FX.VERSION, total: enumerated.length, rows, samples: summary, demo }, null, 2) + "\n");
  info(`运行时摘要 → ${path.relative(WT, path.join(outDir, "runtime-summary.json"))}`);
}

if (hasFlag("--render")) {
  await renderRuntime();
} else {
  info("提示：加 --render 可复跑运行时验证（31 项出帧 + 4 样本早/中/晚帧 PNG + seed/主色板覆写 + 零舞台入口对比）");
}

// ---------------------------------------------------------------- 5. verdict
console.log("");
if (failures) {
  console.error(`结果：${failures} 项失败`);
  process.exit(1);
}
console.log(`结果：全部通过（${assets.length} 条资产，${path.relative(WT, repo)}）`);
process.exit(0);