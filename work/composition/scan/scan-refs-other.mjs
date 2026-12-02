#!/usr/bin/env node
// scan-refs-other.mjs —— refs-engines（其余 36 个 2D/3D/动画/工具/学习参考项目）交付自检。
//
// 用法（在仓库/worktree 根目录）：
//   node work/composition/scan/scan-refs-other.mjs            # 结构校验 + 本地检出复核（若 work/reference/ 存在）
//   node work/composition/scan/scan-refs-other.mjs --no-files # 仅结构校验，不访问本地检出
//   node work/composition/scan/scan-refs-other.mjs --strict   # 本地检出 HEAD 与记录 commit 不一致也算错误（默认仅警告）
//
// 校验内容：
//   projects：36 条齐全且唯一、必填字段、枚举值、commit 为 40 位 SHA、catalog 对齐（若快照存在）、
//             checked.samplePaths 非空且（本地检出存在时）路径真实存在；
//   assets  ：id 唯一、格式 <projectId>:<effectId>、projectId 在 projects 内、commit 与项目一致、
//             category/style/depth/arrangement 枚举、evidence>=1、evidence.path 存在且 lines 合法（本地检出时核实行数）、
//             choreographed 结构一致性（本项目无 choreographed）；
//   输出    ：按 section / disposition / status 的统计，资产按 category/depth/style 统计，runtime 证据计数。
//
// 依赖：仅 Node 内置模块（>=18），Windows/macOS/Linux 均可跑。

import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const DATA = join(ROOT, "work", "composition", "data");
const REF = join(ROOT, "work", "reference");
const CATALOG = join(ROOT, "work", "tmp", "composition", "catalog-checkpoint.json");
const args = new Set(process.argv.slice(2));
const NO_FILES = args.has("--no-files");
const STRICT = args.has("--strict");

const EXPECTED_IDS = [
  // 2d (8)
  "pixi", "phaser", "tsparticles", "canvas-confetti", "proton", "phenomenon", "pixi-filters", "pixi-particles",
  // 3d (11)
  "three", "babylon", "playcanvas", "postprocessing", "regl", "ogl", "three-nebula", "three-quarks", "vfx-js", "shader-particle-engine", "the-forge",
  // anim (4)
  "lottie", "spine", "rive", "rive-react",
  // tools (3)
  "effekseer", "particle-editor", "phaser-particle-editor",
  // learn (10)
  "thebookofshaders", "3d-shaders", "awesome-creative", "keijiro-skinner", "keijiro-kino", "keijiro-kino-glitch", "keijiro-noise", "keijiro-klak", "awesome-unity-shader", "shaders",
];
const REF_KEY = { rive: "rive-flutter" }; // catalog id rive ↔ 本地检出目录 rive-flutter
const SECTION = new Set(["pixel", "2d", "3d", "anim", "tools", "learn"]);
const STATUS = new Set(["available", "reference-only", "blocked"]);
const DISPOSITION = new Set(["asset-library", "engine", "editor", "tutorial", "collection", "duplicate", "shader-lib", "demo"]);
const STYLE = new Set(["pixel", "cartoon", "realistic", "other", "unknown"]);
const CATEGORY = new Set(["overall", "layered", "choreographed", "unverified"]);
const DEPTH = new Set(["source", "batch", "sample"]);
const ARRANGEMENT = new Set(["multi", "single", "none"]);
const SHA_RE = /^[0-9a-f]{40}$/;
const LINES_RE = /^\d+(-\d+)?$/;
const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const isNonEmptyStr = (v) => typeof v === "string" && v.trim().length > 0;

function readJson(rel) {
  const p = join(DATA, rel);
  if (!existsSync(p)) throw new Error(`数据文件不存在: work/composition/data/${rel}`);
  try {
    return JSON.parse(readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
  } catch (e) {
    throw new Error(`JSON 解析失败 ${rel}: ${e.message}`);
  }
}

// ---------- 读取数据 ----------
let projects, assets;
try {
  projects = readJson("reference-projects-other.json");
  assets = readJson("reference-assets-other.json");
} catch (e) {
  console.error("[FAIL] " + e.message);
  process.exit(1);
}
if (!Array.isArray(projects)) err("reference-projects-other.json 必须是数组");
if (!Array.isArray(assets)) err("reference-assets-other.json 必须是数组");

// catalog 快照（可选）：对齐项目 commit / enumeration.total
let catalog = null;
if (existsSync(CATALOG)) {
  try {
    catalog = JSON.parse(readFileSync(CATALOG, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    warn("catalog-checkpoint.json 存在但解析失败，跳过 catalog 对齐");
  }
}
const catById = catalog && Array.isArray(catalog.projects) ? Object.fromEntries(catalog.projects.map((p) => [p.id, p])) : null;

// ---------- projects 校验 ----------
const seen = new Set();
if (Array.isArray(projects)) {
  for (const [i, p] of projects.entries()) {
    const where = `projects[${i}]${p && p.id ? "(" + p.id + ")" : ""}`;
    if (!isObj(p)) { err(`${where} 不是对象`); continue; }
    for (const f of ["id", "repo", "commit", "status", "section", "license", "licenseEvidence", "disposition", "notes", "remaining"]) {
      if (!isNonEmptyStr(p[f])) err(`${where}.${f} 缺失或为空`);
    }
    if (isNonEmptyStr(p.id)) {
      if (seen.has(p.id)) err(`${where}.id 重复: ${p.id}`);
      seen.add(p.id);
    }
    if (!/^https:\/\/github\.com\/[^/]+\/[^/]+\/?$/.test(p.repo || "")) err(`${where}.repo 不是 GitHub 仓库 URL: ${p.repo}`);
    if (!SHA_RE.test(p.commit || "")) err(`${where}.commit 不是 40 位小写 SHA: ${p.commit}`);
    if (!STATUS.has(p.status)) err(`${where}.status 非法: ${p.status}`);
    if (!SECTION.has(p.section)) err(`${where}.section 非法: ${p.section}`);
    if (!DISPOSITION.has(p.disposition)) err(`${where}.disposition 非法: ${p.disposition}`);
    if (!isObj(p.enumeration)) err(`${where}.enumeration 缺失`);
    else {
      if (!Number.isInteger(p.enumeration.total) || p.enumeration.total < 0) err(`${where}.enumeration.total 必须是非负整数`);
      if (!isNonEmptyStr(p.enumeration.source)) err(`${where}.enumeration.source 缺失`);
      if (!isNonEmptyStr(p.enumeration.notes)) err(`${where}.enumeration.notes 缺失`);
    }
    if (!isObj(p.checked)) err(`${where}.checked 缺失`);
    else {
      if (!isNonEmptyStr(p.checked.scope)) err(`${where}.checked.scope 缺失`);
      if (!Array.isArray(p.checked.samplePaths) || !p.checked.samplePaths.length) err(`${where}.checked.samplePaths 必须是非空数组`);
      else for (const s of p.checked.samplePaths) if (!isNonEmptyStr(s) || /^([A-Za-z]:[\\/]|\/)/.test(s)) err(`${where}.checked.samplePaths 含非法/绝对路径: ${s}`);
      if (!Array.isArray(p.checked.commands) || !p.checked.commands.length) err(`${where}.checked.commands 必须是非空数组`);
    }
    if (catById) {
      const c = catById[p.id];
      if (c && c.commit && p.commit !== c.commit) err(`${where}.commit 与 catalog 不一致: ${p.commit} != ${c.commit}`);
      if (c && c.status === "available" && c.effects && p.enumeration.total !== c.effects.length) {
        err(`${where}.enumeration.total=${p.enumeration.total} 与 catalog effects=${c.effects.length} 不一致`);
      }
    }
  }
  if (projects.length !== 36) err(`项目条数应为 36，实际 ${projects.length}`);
  const expected = new Set(EXPECTED_IDS);
  for (const id of EXPECTED_IDS) if (!seen.has(id)) err(`缺少项目记录: ${id}`);
  for (const id of seen) if (!expected.has(id)) err(`出现清单外项目 ID: ${id}`);
}

// ---------- assets 校验 ----------
const assetIds = new Set();
const projById = new Map((projects || []).filter(isObj).map((p) => [p.id, p]));
if (Array.isArray(assets)) {
  for (const [i, a] of assets.entries()) {
    const where = `assets[${i}]${a && a.id ? "(" + a.id + ")" : ""}`;
    if (!isObj(a)) { err(`${where} 不是对象`); continue; }
    for (const f of ["id", "projectId", "effectId", "name", "style", "sourcePath", "commit", "category", "depth", "reason", "arrangement", "notes"]) {
      if (!isNonEmptyStr(a[f])) err(`${where}.${f} 缺失或为空`);
    }
    if (!Array.isArray(a.evidence) || !a.evidence.length) err(`${where}.evidence 必须是非空数组`);
    if (!Array.isArray(a.subEffects)) err(`${where}.subEffects 必须是数组`);
    if (!isObj(a.features)) err(`${where}.features 缺失`);
    if (typeof a.standalonePlayable !== "boolean") err(`${where}.standalonePlayable 必须是布尔`);
    if (!Number.isInteger(a.subEffectCount) || a.subEffectCount < 0) err(`${where}.subEffectCount 必须是非负整数`);
    if (!STYLE.has(a.style)) err(`${where}.style 非法: ${a.style}`);
    if (!CATEGORY.has(a.category)) err(`${where}.category 非法: ${a.category}`);
    if (!DEPTH.has(a.depth)) err(`${where}.depth 非法: ${a.depth}`);
    if (!ARRANGEMENT.has(a.arrangement)) err(`${where}.arrangement 非法: ${a.arrangement}`);
    if (!SHA_RE.test(a.commit || "")) err(`${where}.commit 不是 40 位 SHA`);
    if (isNonEmptyStr(a.id)) {
      if (assetIds.has(a.id)) err(`${where}.id 重复: ${a.id}`);
      assetIds.add(a.id);
      const [pid, ...rest] = a.id.split(":");
      if (pid !== a.projectId) err(`${where}.id 前缀应为 projectId(${a.projectId})，实际 ${pid}`);
      if (!rest.length || a.id !== `${a.projectId}:${a.effectId}`) err(`${where}.id 应为 "<projectId>:<effectId>"`);
    }
    if (isNonEmptyStr(a.sourcePath) && /^([A-Za-z]:[\\/]|\/)/.test(a.sourcePath)) err(`${where}.sourcePath 不能是绝对路径`);
    const proj = projById.get(a.projectId);
    if (!proj) err(`${where}.projectId 不在 projects 内: ${a.projectId}`);
    else if (a.commit !== proj.commit) err(`${where}.commit 与项目 record 不一致`);
    if (a.category !== "choreographed") {
      if (a.subEffectCount !== 0) err(`${where} 非 choreographed 但 subEffectCount=${a.subEffectCount}`);
      if (a.arrangement !== "none") err(`${where} 非 choreographed 但 arrangement=${a.arrangement}`);
      if (a.subEffects.length) err(`${where} 非 choreographed 但 subEffects 非空`);
    }
    if (isObj(a.features)) {
      if (!["pure", "sim", "other"].includes(a.features.form)) err(`${where}.features.form 非法`);
      for (const f of ["act", "drawBack"]) if (typeof a.features[f] !== "boolean") err(`${where}.features.${f} 必须是布尔`);
    }
    if (Array.isArray(a.evidence)) {
      for (const [j, ev] of a.evidence.entries()) {
        if (!isObj(ev)) { err(`${where}.evidence[${j}] 不是对象`); continue; }
        if (!["static", "runtime"].includes(ev.kind)) err(`${where}.evidence[${j}].kind 非法: ${ev.kind}`);
        if (!isNonEmptyStr(ev.path)) err(`${where}.evidence[${j}].path 缺失`);
        if (!LINES_RE.test(ev.lines || "")) err(`${where}.evidence[${j}].lines 非法: ${ev.lines}`);
        if (ev.kind === "runtime" && !isNonEmptyStr(ev.command)) err(`${where}.evidence[${j}] runtime 证据缺 command`);
      }
    }
    if (!a.definition) {
      // required §3 fields not covered above: previewUrl/canonicalEffectId must exist (nullable)
      if (!("previewUrl" in a)) err(`${where}.previewUrl 字段缺失（可为 null）`);
      if (!("canonicalEffectId" in a)) err(`${where}.canonicalEffectId 字段缺失（可为 null）`);
    }
  }
  if (!assets.length) warn("assets 为空数组（允许）");
}

// ---------- 本地检出复核（可选） ----------
const treeCache = new Map();
function lsTree(projId) {
  const key = REF_KEY[projId] ?? projId;
  const dir = join(REF, key);
  if (!existsSync(join(dir, ".git"))) return null;
  if (treeCache.has(key)) return treeCache.get(key);
  try {
    const p = projId;
    const proj = projById.get(p);
    let out;
    try {
      out = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
      if (out !== proj.commit) {
        const msg = `${p}: 本地检出 HEAD(${out.slice(0, 12)}) 与记录 commit(${proj.commit.slice(0, 12)}) 不一致（检出可能已更新）`;
        STRICT ? err(msg) : warn(msg);
        if (STRICT) { treeCache.set(key, null); return null; }
      }
      const files = execFileSync("git", ["-C", dir, "-c", "core.quotePath=false", "ls-tree", "-r", "HEAD", "--name-only"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      const set = new Set(files.split(/\r?\n/).filter(Boolean));
      treeCache.set(key, set);
      return set;
    } catch (e) {
      warn(`${p}: 本地检出 ls-tree 失败（${e.message.split("\n")[0]}），跳过文件存在性校验`);
      treeCache.set(key, null);
      return null;
    }
  } catch {
    treeCache.set(key, null);
    return null;
  }
}
function lineCountOf(projId, path) {
  const key = REF_KEY[projId] ?? projId;
  const dir = join(REF, key);
  try {
    const txt = execFileSync("git", ["-C", dir, "show", `HEAD:${path}`], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    return txt.split(/\r?\n/).length;
  } catch {
    return null;
  }
}
const TEXT_RE = /\.(ts|tsx|js|mjs|cjs|json|md|html|css|shader|hlsl|cginc|frag|vert|compute|glsl|wgsl|xml|yml|yaml|cs|cpp|h|c|mm|py|txt|lua|fsl|vs|fs|unity|asset|prefab)$/i;

if (!NO_FILES) {
  let checkedPaths = 0;
  let checkedEvidence = 0;
  for (const p of projects || []) {
    if (!isObj(p) || !isObj(p.checked) || !Array.isArray(p.checked.samplePaths)) continue;
    const set = lsTree(p.id);
    if (!set) continue;
    for (const sp of p.checked.samplePaths) {
      if (!isNonEmptyStr(sp)) continue;
      checkedPaths++;
      if (!set.has(sp)) err(`projects(${p.id}).checked.samplePaths 在 checkout 中不存在: ${sp}`);
    }
  }
  for (const a of assets || []) {
    if (!isObj(a) || !isObj(a.features)) continue;
    const set = lsTree(a.projectId);
    if (!set) continue;
    if (!set.has(a.sourcePath)) { err(`assets(${a.id}).sourcePath 在 checkout 中不存在: ${a.sourcePath}`); continue; }
    for (const ev of a.evidence || []) {
      if (!isObj(ev) || !isNonEmptyStr(ev.path)) continue;
      if (!set.has(ev.path)) { err(`assets(${a.id}).evidence.path 在 checkout 中不存在: ${ev.path}`); continue; }
      checkedEvidence++;
      if (!TEXT_RE.test(ev.path)) continue;
      const n = lineCountOf(a.projectId, ev.path);
      if (n == null) { warn(`assets(${a.id}).evidence.path 无法读取行数: ${ev.path}`); continue; }
      const max = Math.max(...String(ev.lines || "1").split("-").map(Number));
      if (max > n) err(`assets(${a.id}).evidence.lines=${ev.lines} 超出文件行数 ${n}: ${ev.path}`);
    }
  }
  if (checkedPaths || checkedEvidence) console.log(`[files] 本地检出复核: samplePaths ${checkedPaths} 个、evidence ${checkedEvidence} 条`);
}

// ---------- 统计输出 ----------
const bySection = {};
const byStatus = {};
const byDisposition = {};
for (const p of projects || []) {
  if (!isObj(p)) continue;
  bySection[p.section] ??= { projects: 0, effects: 0, withAssets: 0 };
  bySection[p.section].projects++;
  bySection[p.section].effects += Number.isInteger(p.enumeration?.total) ? p.enumeration.total : 0;
  if ((assets || []).some((a) => a.projectId === p.id)) bySection[p.section].withAssets++;
  byStatus[p.status] = (byStatus[p.status] || 0) + 1;
  byDisposition[p.disposition] = (byDisposition[p.disposition] || 0) + 1;
}
const byCat = {};
const byDepth = {};
const byStyle = {};
let runtimeEvidence = 0;
for (const a of assets || []) {
  if (!isObj(a)) continue;
  byCat[a.category] = (byCat[a.category] || 0) + 1;
  byDepth[a.depth] = (byDepth[a.depth] || 0) + 1;
  byStyle[a.style] = (byStyle[a.style] || 0) + 1;
  for (const ev of a.evidence || []) if (isObj(ev) && ev.kind === "runtime") runtimeEvidence++;
}
const totalEnum = (projects || []).reduce((s, p) => s + (Number.isInteger(p.enumeration?.total) ? p.enumeration.total : 0), 0);

console.log("\n=== refs-engines · reference-projects-other / reference-assets-other ===");
console.log(`projects: ${projects.length}/36 | assets: ${assets.length} | 项目枚举总数: ${totalEnum}`);
console.log("按 section:", JSON.stringify(bySection, null, 0));
console.log("按 status  :", JSON.stringify(byStatus));
console.log("按 disposition:", JSON.stringify(byDisposition));
console.log("assets 按 category:", JSON.stringify(byCat), "| depth:", JSON.stringify(byDepth), "| style:", JSON.stringify(byStyle));
console.log("runtime 证据条数:", runtimeEvidence);
if (assets.length) {
  const withAssets = new Set(assets.map((a) => a.projectId)).size;
  console.log(`有代表性资产的項目: ${withAssets}/${projects.length}`);
}

if (warnings.length) {
  console.log(`\n--- 警告 ${warnings.length} 条 ---`);
  for (const w of warnings.slice(0, 30)) console.log("  warn: " + w);
  if (warnings.length > 30) console.log(`  ... 其余 ${warnings.length - 30} 条略`);
}
if (errors.length) {
  console.log(`\n--- 错误 ${errors.length} 条 ---`);
  for (const e of errors.slice(0, 50)) console.log("  error: " + e);
  if (errors.length > 50) console.log(`  ... 其余 ${errors.length - 50} 条略`);
  console.log("\n[FAIL] refs-engines 数据自检未通过");
  process.exit(1);
}
console.log("\n[OK] refs-engines 数据自检通过（36 个项目 + " + assets.length + " 条代表性资产）");