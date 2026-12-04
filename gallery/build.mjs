#!/usr/bin/env node
// Build the single-file, multi-source gallery.
//
//   node tools/setup.mjs                                   # pixelfx upstream + sandbox + fx overlay
//   node gallery/build.mjs                                 # -> gallery/index.html + gallery/manifest.json
//   node gallery/build.mjs --reference-dir D:\shared\refs  # shared pinned checkouts (Jeff FX / Codex)
//   node gallery/build.mjs --catalog catalog/references.json
//   node gallery/build.mjs --no-minify                     # readable bundle for debugging
//
// Sources:
//   1. pixelfx scan (work/pixelfx-sandbox/src/fx, our fx/** already overlaid)  — legacy IDs kept
//   2. style/canvas2d/catalog.js + style/webgl2/catalog.js (or contract fixtures in gallery/fixtures/style)
//   3. Jeck FX / Pixel VFX Codex adapters in gallery/sources, pinned checkouts under --reference-dir
//   4. catalog/references.json (delivered by the reference-intake session) or the checked-in fixture
//
// Everything is inlined into one HTML file that opens from file://. External links are never fetched
// automatically. Code rendered into the page keeps its licence notices in the data payload and the
// template renders them in a dedicated licence section.

import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync, readdirSync, copyFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { registerHooks } from "node:module";
import * as esbuild from "esbuild";

import {
  CATEGORY_CN, PERSPECTIVE_CN, PERSPECTIVES, PREVIEW_CN, PROJECT_LABELS, STYLE_CN, STYLES, BASE_CATEGORIES,
  buildVariantGroups, computeCounts, decidePreviewMode, decorateEffect, manifestEffect, normalizeEffect, validateGallery, validHttpUrl, uid,
} from "./lib/model.mjs";
import { discoverEffectSources, validateEffectCoverage, validatePublishedOfflineData } from "./lib/effect-coverage.mjs";
import { readCatalog } from "./lib/catalog.mjs";

// 任务 23 的 afterimage 样板 import 仓库 fx/ 时使用沙箱布局 "../../core/index.js"；构建期在 Node 里
// 读取这些模块（校验样板接口）时按 runtime/core 解析，与 work/oblique/samples/test.mjs 的 module hook 一致。
// esbuild 打包时由下方 fxCorePlugin 做同样的解析（见 §6）。
const RUNTIME_CORE_HREF = new URL("../runtime/core/index.js", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    if (specifier.endsWith("core/index.js") && parent.includes("/fx/") && !parent.includes("/vendor/")) {
      return { url: RUNTIME_CORE_HREF, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), ".."));
const OUT = join(ROOT, "gallery");
const GEN = join(OUT, ".gen");
const SANDBOX = join(ROOT, "work", "pixelfx-sandbox");
const FX_DIR = join(SANDBOX, "src", "fx");
const CORE_DIR = join(SANDBOX, "src", "core");
const OUR_FX = join(ROOT, "fx");
const args = process.argv.slice(2);
const NO_MIN = args.includes("--no-minify");
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

// The unmodified gallery (commit 68ba18f, before this session) had these counts. Upstream adds effects over
// time; those additions are reported separately so "did we keep every existing effect?" stays answerable.
const LEGACY_BASELINE = { effects: 247, ours: 3, upstream: 244 };

// Shared beats for the two skills that have pixel/cartoon/realistic versions. Times come from the upstream
// pixelfx sources / act data and are repeated in the comparison view as absolute-time markers.
const ANCHOR_HINTS = {
  "pixelfx:lightning/lightning-strike": [
    { t: 0.76, label: "首击" },
    { t: 1.04, label: "复闪 1" },
    { t: 1.26, label: "复闪 2" },
  ],
  "pixelfx:moves/fireball-throw": [
    { t: 0.08, label: "蓄力" },
    { t: 0.95, label: "发射" },
    { t: 1.41, label: "命中" },
  ],
};

const die = (m) => {
  console.error("\n[gallery] " + m + "\n");
  process.exit(1);
};
const log = (...a) => console.log("[gallery]", ...a);
const warn = (...a) => console.warn("[gallery] WARN", ...a);
const p = (f) => pathToFileURL(f).href + "?v=" + Math.round(statSync(f).mtimeMs);
const lines = (f) => readFileSync(f, "utf8").replace(/\n$/, "").split(/\r?\n/).length;
const relPosixRaw = (from, to) => posix.relative(relative(ROOT, from).split("\\").join("/"), relative(ROOT, to).split("\\").join("/"));
// ESM import specifier: esbuild treats "file.js" as a bare package name, so same-directory imports need "./".
const relPosix = (from, to) => {
  const r = relPosixRaw(from, to);
  return r.startsWith(".") || r.startsWith("/") ? r : "./" + r;
};
const slugId = (s) => String(s || "").replace(/[^\w./-]+/g, "-");

if (!existsSync(join(CORE_DIR, "index.js"))) die("work/pixelfx-sandbox is missing. run `node tools/setup.mjs` first.");

// ---------------------------------------------------------------------------
// 0. inputs: shared reference checkouts, catalogue, style catalogues
// ---------------------------------------------------------------------------
const referenceDir = resolve(argValue("--reference-dir") || process.env.GALLERY_REFERENCE_DIR || join(ROOT, "work", "reference"));
const catalogCandidates = [
  argValue("--catalog") ? resolve(argValue("--catalog")) : null,
  join(ROOT, "catalog", "references.json"),
  join(OUT, "fixtures", "references.fixture.json"),
].filter(Boolean);
const catalogPath = catalogCandidates.find((f) => existsSync(f));
if (!catalogPath) {
  die(
    "找不到参考目录。期望 catalog/references.json（参考会话交付）或 gallery/fixtures/references.fixture.json（契约夹具）。\n" +
      "  参考会话的命令: git fetch origin codex/fx-reference-intake && git show origin/codex/fx-reference-intake:catalog/references.json > catalog/references.json\n" +
      "  或显式传入: node gallery/build.mjs --catalog <path>"
  );
}
if (argValue("--reference-dir") && !existsSync(referenceDir)) die(`--reference-dir 不存在: ${referenceDir}`);

const catalog = readCatalog(catalogPath);
log(`catalog: ${relative(ROOT, catalogPath)} (${catalog.fixture ? "fixture" : "delivered"} · ${catalog.projects.length} projects · ${catalog.projects.reduce((n, p) => n + p.effects.length, 0)} effects)`);

const STYLE_SOURCES = [
  {
    key: "canvas2d", style: "cartoon", label: "Canvas2D 卡通",
    real: join(ROOT, "style", "canvas2d", "catalog.js"),
    fixture: join(OUT, "fixtures", "style", "canvas2d.catalog.mjs"),
    sourcePath: "style/canvas2d/catalog.js",
  },
  {
    key: "webgl2", style: "realistic", label: "WebGL2 写实",
    real: join(ROOT, "style", "webgl2", "catalog.js"),
    fixture: join(OUT, "fixtures", "style", "webgl2.catalog.mjs"),
    sourcePath: "style/webgl2/catalog.js",
  },
];
const styleInputs = [];
for (const s of STYLE_SOURCES) {
  s.file = existsSync(s.real) ? s.real : s.fixture;
  s.fixtureUsed = s.file === s.fixture;
  if (!existsSync(s.file)) {
    die(
      `缺少风格注册表 ${relative(ROOT, s.real)}（应由风格会话交付），也没有契约夹具 ${relative(ROOT, s.fixture)}。\n` +
        `  修复: 合并 codex/fx-cartoon-effects / codex/fx-realistic-effects 分支，或保留 gallery/fixtures/style/。`
    );
  }
  const mod = await import(p(s.file));
  if (!Array.isArray(mod.entries) || !mod.entries.length) die(`${relative(ROOT, s.file)} 必须导出非空 entries 数组`);
  for (const e of mod.entries) {
    const missing = ["id", "name", "category", "duration", "loop", "size", "origin", "tags", "create"].filter((k) => e[k] === undefined);
    if (missing.length) die(`${relative(ROOT, s.file)} 条目 ${e.id || "?"} 缺少字段: ${missing.join(", ")}`);
    if (typeof e.create !== "function") die(`${relative(ROOT, s.file)} 条目 ${e.id} 的 create 不是函数`);
    if (!Array.isArray(e.size) || e.size.length !== 2 || !Array.isArray(e.origin) || e.origin.length !== 2) die(`${relative(ROOT, s.file)} 条目 ${e.id} 的 size/origin 必须是数值对`);
  }
  styleInputs.push({ ...s, entries: mod.entries, count: mod.entries.length });
  log(`style ${s.key}: ${relative(ROOT, s.file)} (${s.fixtureUsed ? "fixture" : "delivered"} · ${mod.entries.length} entries)`);
}

// 2b. 斜俯视视角（任务 22 的正式场景播放器 + 任务 23 的正式样板）。
//     registry 把样板源文件映射到稳定 UID；构建期同时 import 样板与场景模块，既校验接口，又把它们打包进页面。
const OBLIQUE_REGISTRY_PATH = join(OUT, "sources", "oblique.mjs");
if (!existsSync(OBLIQUE_REGISTRY_PATH)) {
  die("缺少斜俯视注册表 gallery/sources/oblique.mjs（每个斜俯视样板必须在同一交付中登记）");
}
const obliqueRegistry = await import(p(OBLIQUE_REGISTRY_PATH));
if (!Array.isArray(obliqueRegistry.entries) || !obliqueRegistry.entries.length) die("gallery/sources/oblique.mjs 必须导出非空 entries 数组");
for (const key of ["SAMPLES_MODULE", "SCENE_MODULE", "REGISTRY_PATH", "obliqueUid"]) {
  if (!obliqueRegistry[key]) die(`gallery/sources/oblique.mjs 缺少导出 ${key}`);
}
const obliqueSamplesFile = join(ROOT, obliqueRegistry.SAMPLES_MODULE);
const obliqueSceneFile = join(ROOT, obliqueRegistry.SCENE_MODULE);
if (!existsSync(obliqueSamplesFile)) die(`缺少任务 23 的正式样板入口 ${obliqueRegistry.SAMPLES_MODULE}（引入 597c391 样板提交）`);
if (!existsSync(obliqueSceneFile)) die(`缺少任务 22 的正式场景入口 ${obliqueRegistry.SCENE_MODULE}（引入 324b191 场景提交）`);
let obliqueSamples = [];
try {
  const mod = await import(p(obliqueSamplesFile));
  obliqueSamples = Array.isArray(mod.samples) ? mod.samples : [];
} catch (err) {
  die(`斜俯视样板导入失败（${obliqueRegistry.SAMPLES_MODULE}）:\n${err && err.stack ? err.stack : err}`);
}
if (obliqueSamples.length !== obliqueRegistry.entries.length) {
  die(`斜俯视样板数量 ${obliqueSamples.length} != 注册表 ${obliqueRegistry.entries.length} 条（新增样板必须同步登记）`);
}
const obliqueSamplesById = new Map(obliqueSamples.map((sample) => [sample.id, sample]));
if (obliqueSamplesById.size !== obliqueSamples.length) die("斜俯视样板 id 重复");
let obliqueSceneModule;
try {
  obliqueSceneModule = await import(p(obliqueSceneFile));
} catch (err) {
  die(`斜俯视场景播放器导入失败（${obliqueRegistry.SCENE_MODULE}）:\n${err && err.stack ? err.stack : err}`);
}
if (typeof obliqueSceneModule.createObliqueScene !== "function" || typeof obliqueSceneModule.DESIGN === "undefined") {
  die("斜俯视场景入口必须导出 createObliqueScene() 与 DESIGN（任务 22 的正式播放器）");
}
for (const entry of obliqueRegistry.entries) {
  const sample = obliqueSamplesById.get(entry.sampleId);
  if (!sample) die(`斜俯视注册表登记了 ${entry.sampleId}，但 samples 数组里没有该样板`);
  if (typeof sample.frameAt !== "function" || !(Number.isFinite(sample.duration) && sample.duration > 0)) {
    die(`斜俯视样板 ${entry.sampleId} 接口不完整（需要 frameAt() 与正数 duration）`);
  }
  const sourceFile = join(ROOT, "work", "oblique", "samples", "fx", entry.sampleId + ".mjs");
  if (!existsSync(sourceFile)) die(`斜俯视样板源文件缺失: work/oblique/samples/fx/${entry.sampleId}.mjs`);
  const expectedUid = obliqueRegistry.obliqueUid(entry.sampleId);
  if (expectedUid !== "code-fx:oblique/" + entry.sampleId) die(`斜俯视 UID 必须稳定为 code-fx:oblique/<sampleId>: ${expectedUid}`);
}
const OBLIQUE_DESIGN = obliqueSceneModule.DESIGN;
log(`oblique perspective: ${obliqueSamples.length} samples · scene ${OBLIQUE_DESIGN.width}×${OBLIQUE_DESIGN.height} · registry gallery/sources/oblique.mjs`);

// Source adapters (Jeff FX / Pixel VFX Codex). Missing adapter = hard error with preparation commands.
async function loadSourceAdapter(id) {
  const file = join(OUT, "sources", id + ".mjs");
  if (!existsSync(file)) die(`缺少来源适配器 gallery/sources/${id}.mjs`);
  const mod = await import(p(file));
  const checkoutDir = join(referenceDir, id);
  if (!existsSync(checkoutDir)) {
    die(
      `缺少 ${id} 的固定版本检出: ${checkoutDir}\n` +
        `  准备命令（参考会话的取源工具）:\n` +
        `    node tools/fetch-references.mjs --only ${id} --pinned --out work/reference\n` +
        `  或手动:\n` +
        `    git clone ${mod.REPO}.git "${checkoutDir}" && git -C "${checkoutDir}" checkout ${mod.PINNED_COMMIT}`
    );
  }
  let result;
  try {
    result = await mod.prepare({ root: ROOT, checkoutDir, expectCommit: mod.PINNED_COMMIT });
  } catch (e) {
    die(`来源 ${id} 准备失败:\n${e && e.message ? e.message : e}`);
  }
  if (!result || !Array.isArray(result.entries)) die(`来源 ${id} 的 prepare() 必须返回 { entries: [...] }`);
  return { id, file, module: mod, checkoutDir, ...result };
}
const jeffSource = await loadSourceAdapter("jeff-fx-forge");
const codexSource = await loadSourceAdapter("pixel-vfx-codex");
log(`jeff-fx-forge @ ${jeffSource.commit}: ${jeffSource.entries.length} presets` + (jeffSource.runtimeModule ? " (live)" : " (no runtime module!)"));
log(`pixel-vfx-codex @ ${codexSource.commit}: ${codexSource.entries.length} entries · offline ${codexSource.entries.filter((e) => e.offline).length}`);

// The original 8 Codex previews stay embedded as data URLs so a lone index.html copied into an empty
// directory still plays them. All newer batch media stays external (relative media/...).
const embeddedCodex = new Map();
{
  const legacyIndexPath = join(OUT, "previews", "pixel-vfx-codex", "index.json");
  if (existsSync(legacyIndexPath)) {
    const legacy = JSON.parse(readFileSync(legacyIndexPath, "utf8"));
    for (const a of legacy.assets || []) {
      const abs = resolve(ROOT, a.file);
      if (!existsSync(abs)) die(`内嵌离线预览缺失: ${a.file}（运行 node gallery/tools/bake-codex-previews.mjs）`);
      const buf = readFileSync(abs);
      if (buf.readUInt32BE(16) !== a.frames * a.width || buf.readUInt32BE(20) !== a.height) die(`内嵌离线预览尺寸不符: ${a.file}`);
      embeddedCodex.set("pixel-vfx-codex:" + a.id, {
        src: "data:image/png;base64," + buf.toString("base64"),
        embedded: true,
        width: a.width,
        height: a.height,
        frames: a.frames,
        fps: a.fps,
        duration: a.duration,
        loop: false,
        bytes: buf.length,
        cameraMode: "2d",
        sourcePath: a.sourcePath || null,
      });
    }
    log(`embedded offline previews (single-file safe): ${embeddedCodex.size} · ${( [...embeddedCodex.values()].reduce((n, a) => n + a.bytes, 0) / 1024).toFixed(0)} KB`);
  }
}

// ---------------------------------------------------------------------------
// 0b. published animation media (relative files loaded lazily by the page)
// ---------------------------------------------------------------------------
// Every source that ships pre-rendered animation writes a gallery/sources/media-*.json index and
// gallery/media/<project>/*.png frame strips. The single-file HTML references these files by relative URL
// (works from file:// and from the GitHub Pages project sub-path) instead of embedding base64, so a large
// animation library does not inflate index.html or resident memory.
function readPngHeader(file) {
  const buf = readFileSync(file);
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25] };
}
const SOURCES_DIR = join(OUT, "sources");
const mediaByUid = new Map();
const mediaInputs = [];
if (existsSync(SOURCES_DIR)) {
  for (const file of readdirSync(SOURCES_DIR).filter((f) => /^media-[a-z0-9-]+\.json$/.test(f)).sort()) {
    const abs = join(SOURCES_DIR, file);
    let idx;
    try {
      idx = JSON.parse(readFileSync(abs, "utf8"));
    } catch (err) {
      die(`${relative(ROOT, abs)} 不是合法 JSON: ${err.message}`);
    }
    if (!idx.projectId || !idx.project || !Array.isArray(idx.assets)) die(`${relative(ROOT, abs)} 缺少 projectId/project/assets`);
    const assets = [];
    for (const a of idx.assets) {
      if (embeddedCodex.has(a.uid)) continue; // the original 8 remain embedded for single-file playback
      if (!a.uid || !a.file || !a.width || !a.height || !a.frames || !a.fps) die(`${relative(ROOT, abs)} 的资产字段不完整: ${JSON.stringify(a).slice(0, 120)}`);
      const absFile = resolve(ROOT, a.file);
      if (!existsSync(absFile)) die(`动画媒体文件缺失: ${a.file}（运行 ${idx.generator || "对应烘焙脚本"} 重新生成，或删除该 media index）`);
      const png = readPngHeader(absFile);
      if (!png) die(`动画媒体不是 PNG: ${a.file}`);
      if (png.width !== a.frames * a.width || png.height !== a.height) {
        die(`动画媒体尺寸不符: ${a.file} 实际 ${png.width}×${png.height}，期望 ${a.frames * a.width}×${a.height}（frames×宽 × 高）`);
      }
      const src = relative(OUT, absFile).split("\\").join("/");
      const entry = { ...a, src, projectId: idx.projectId, project: idx.project, index: file };
      mediaByUid.set(a.uid, entry);
      assets.push(entry);
    }
    const publishedIds = new Set(assets.map((a) => a.sourceId));
    const creditLines = [];
    const seenCredits = new Set();
    const pushCredit = (line) => {
      if (!line || seenCredits.has(line)) return;
      seenCredits.add(line);
      creditLines.push(line);
    };
    const usedByPublished = (usedIn) => {
      if (!usedIn) return true;
      const list = Array.isArray(usedIn) ? usedIn : [usedIn];
      return list.some((id) => publishedIds.has(String(id).split(":").pop()));
    };
    for (const a of assets) {
      for (const c of a.assetLicenses || []) {
        pushCredit(`${a.sourceId}: ${c.title || "asset"} — 作者 ${c.creator || "未注明"} — ${c.license || "许可未注明"}${c.licenseUrl ? "（" + c.licenseUrl + "）" : ""}${c.sourceUrl ? " · " + c.sourceUrl : ""}`);
      }
      for (const c of a.credits || []) {
        const links = (c.links || []).map((l) => `${l.text} <${l.url}>`).join(", ");
        pushCredit(`${a.sourceId}: ${c.text || "credit"}${links ? " — " + links : ""}`);
      }
      for (const c of a.shapeCredits || []) {
        pushCredit(`${a.sourceId}: ${c.title || "shape"} — 作者 ${c.creator || "未注明"} — ${c.license || "许可未注明"}${c.licenseUrl ? "（" + c.licenseUrl + "）" : ""}${c.sourceUrl ? " · " + c.sourceUrl : ""}`);
      }
    }
    for (const c of [...(idx.project.assetCredits || []), ...(idx.project.iconCredits || [])]) {
      if (!usedByPublished(c.usedIn)) continue;
      pushCredit(`${c.title || "asset"} — 作者/提供者 ${c.creator || "未注明"} — ${c.license || "许可未注明"}${c.licenseUrl ? "（" + c.licenseUrl + "）" : ""}${c.sourceUrl ? " · " + c.sourceUrl : ""}${c.basis ? " · " + c.basis : ""}${c.replacedOriginal ? " · 原素材未发布：" + c.replacedOriginal : ""}`);
    }
    mediaInputs.push({
      projectId: idx.projectId,
      index: relative(ROOT, abs).split("\\").join("/"),
      commit: idx.project.commit || null,
      repo: idx.project.repo || null,
      license: idx.project.license || null,
      licenseText: idx.project.licenseText || null,
      attribution: idx.project.attribution || null,
      credits: creditLines,
      generator: idx.generator || null,
      assets: assets.length,
      frames: assets.reduce((n, a) => n + a.frames, 0),
      bytes: assets.reduce((n, a) => n + readFileSync(resolve(ROOT, a.file)).length, 0),
    });
    log(`animation media ${idx.projectId}: ${assets.length} assets · ${assets.reduce((n, a) => n + a.frames, 0)} frames · ${(mediaInputs.at(-1).bytes / 1024).toFixed(0)} KB`);
  }
}
if (!mediaByUid.size) warn("没有加载到任何 media-*.json 动画媒体索引（仅外链/索引构建）");

// ---------------------------------------------------------------------------
// 0b2. 早期离线媒体解码（在生成任何画廊产物之前）
// ---------------------------------------------------------------------------
// 读取 media-*.json / 内嵌预览后立即真正解码全部 PNG：未知关键块、IDAT 截断/损坏、帧布局不符
// 都在写 gallery/coverage、index.html、manifest.json 之前失败，避免产出 Chrome 无法解码的画廊。
const publishedOfflineAssets = {};
for (const [key, asset] of mediaByUid) publishedOfflineAssets[key] = { ...asset, embedded: false };
for (const [key, asset] of embeddedCodex) publishedOfflineAssets[key] = { ...asset, embedded: true };
const earlyOfflineErrors = validatePublishedOfflineData(publishedOfflineAssets, { root: ROOT });
if (earlyOfflineErrors.length) {
  die(
    "离线媒体解码校验失败（在生成画廊产物之前，PNG 必须可真正解码且帧布局=frames×width×height）：\n" +
      earlyOfflineErrors.slice(0, 30).map((item) => `  - [${item.code}] ${item.message}`).join("\n") +
      (earlyOfflineErrors.length > 30 ? `\n  …共 ${earlyOfflineErrors.length} 项` : "")
  );
}
log(`offline media early decode: ${Object.keys(publishedOfflineAssets).length} assets decoded (before any gallery artifact)`);

// ---------------------------------------------------------------------------
// 1. pixelfx scan (legacy path, untouched IDs)
// ---------------------------------------------------------------------------
const cats = readdirSync(FX_DIR)
  .filter((c) => !c.startsWith("_") && statSync(join(FX_DIR, c)).isDirectory())
  .sort();
const scanned = [];
for (const cat of cats) {
  for (const f of readdirSync(join(FX_DIR, cat)).sort()) {
    if (!f.endsWith(".js") || f.startsWith("_")) continue;
    scanned.push({ id: cat + "/" + f.slice(0, -3), cat, file: join(FX_DIR, cat, f) });
  }
}
if (!scanned.length) die("no effects found under " + relative(ROOT, FX_DIR));
const pixelfxEffects = [];
for (const e of scanned) {
  const mod = await import(p(e.file));
  const meta = { fps: 30, bg: "dark", loop: false, duration: 1, tags: [], options: {}, ...(mod.meta || {}) };
  if (!mod.meta) die(e.id + ": no `meta` export");
  if (!mod.draw && !mod.create) die(e.id + ": exports neither draw nor create");
  const ours = existsSync(join(OUR_FX, e.cat, e.id.split("/")[1] + ".js"));
  pixelfxEffects.push({
    id: e.id, cat: e.cat, file: e.file, mod, meta,
    sim: typeof mod.create === "function", act: !!mod.act, actor: !!meta.actor,
    source: ours ? "ours" : "upstream", lines: lines(e.file),
  });
}
const scannedUpstream = pixelfxEffects.filter((e) => e.source === "upstream").length;
const scannedOurs = pixelfxEffects.length - scannedUpstream;

// Read the previous manifest (committed build) before overwriting it: useful for the handover log.
let previousManifest = null;
try { previousManifest = JSON.parse(readFileSync(join(OUT, "manifest.json"), "utf8")); } catch { /* first build */ }

// ---------------------------------------------------------------------------
// 2. catalogue index + merge helpers
// ---------------------------------------------------------------------------
const catalogByUid = new Map();
for (const proj of catalog.projects) for (const eff of proj.effects) catalogByUid.set(proj.id + ":" + eff.id, { project: proj, effect: eff });

const projectMap = new Map();
for (const proj of catalog.projects) {
  projectMap.set(proj.id, {
    id: proj.id,
    name: proj.name || PROJECT_LABELS[proj.id] || proj.id,
    repo: proj.repo,
    commit: proj.commit,
    status: proj.status,
    category: proj.category || null,
    previewUrl: proj.previewUrl || null,
    reason: proj.reason || null,
    reviewStatus: proj.reviewStatus || null,
    catalogStats: proj.stats || null,
    catalogRaw: proj.raw || null,
    license: proj.license,
    licenseUrl: proj.licenseUrl,
    licenseEvidence: proj.licenseEvidence,
    notes: proj.notes,
    fixture: catalog.fixture,
    counts: { total: 0, live: 0, offline: 0, reuse: 0, link: 0, index: 0 },
  });
}
for (const id of ["pixelfx", "code-fx", "jeff-fx-forge", "pixel-vfx-codex"]) {
  if (!projectMap.has(id)) {
    const fallback = {
      pixelfx: { repo: "https://github.com/patch-gg/pixelfx", license: "MIT", status: "available" },
      "code-fx": { repo: "https://github.com/wjy6290/code-fx", license: "MIT", status: "available" },
      "jeff-fx-forge": { repo: jeffSource.module.REPO, license: "MIT", status: "available" },
      "pixel-vfx-codex": { repo: codexSource.module.REPO, license: "MIT", status: "available" },
    }[id];
    projectMap.set(id, {
      id, name: PROJECT_LABELS[id] || id, ...fallback,
      commit: id === "jeff-fx-forge" ? jeffSource.commit : id === "pixel-vfx-codex" ? codexSource.commit : null,
      fixture: true, counts: { total: 0, live: 0, offline: 0, reuse: 0, link: 0, index: 0 },
    });
    warn(`catalog 中没有项目 ${id}，使用内置项目元数据补齐（fixture 状态）`);
  }
}

// Apply catalogue metadata to a record (only fills gaps, or records duplicates/canonical relations).
function applyCatalog(effect) {
  const hit = catalogByUid.get(effect.uid);
  if (!hit) return effect;
  const { project, effect: eff } = hit;
  effect.catalog = { fixture: catalog.fixture, project: project.id, effectId: eff.id };
  if (!effect.name || effect.name === effect.sourceId) effect.name = eff.name || effect.name;
  if (eff.name && !effect.nameEn) effect.nameEn = eff.name;
  if (eff.desc && !effect.desc) effect.desc = eff.desc;
  if (eff.category && BASE_CATEGORIES.includes(eff.category) && (!effect.category || effect.category === "other")) effect.category = eff.category;
  for (const alias of [].concat(eff.aliases || [], eff.name ? [] : [])) if (alias && !effect.aliases.includes(alias)) effect.aliases.push(alias);
  for (const t of [].concat(eff.tags || [])) if (t && !effect.tags.includes(t)) effect.tags.push(t);
  if (eff.previewUrl && !effect.previewUrl) effect.previewUrl = eff.previewUrl;
  if (eff.sourcePath && !effect.sourcePath) effect.sourcePath = eff.sourcePath;
  if (eff.license && !effect.license) effect.license = eff.license;
  if (eff.referenceEffectId) effect.referenceEffectId = eff.referenceEffectId;
  if (eff.canonicalEffectId) effect.duplicateOf = eff.canonicalEffectId;
  if (eff.anchors) effect.anchors = eff.anchors;
  if (eff.samples) effect.samples = eff.samples;
  if (eff.adaptation) effect.adaptation = eff.adaptation;
  if (effect.projectId === "jeff-fx-forge" || effect.projectId === "pixel-vfx-codex" || effect.projectId === "pixelfx") effect.fixture = false;
  return effect;
}

const licenseOf = (projectId) => {
  const project = projectMap.get(projectId);
  return project && project.license ? { id: project.license, url: project.licenseUrl || null, project: projectId } : null;
};

// ---------------------------------------------------------------------------
// 3. build effect records
// ---------------------------------------------------------------------------
const effects = [];

// Resolve a duplicate/reuse chain to an entry that already has a player or baked frames.
function findPlayable(uid, seen = new Set()) {
  if (!uid || seen.has(uid)) return null;
  seen.add(uid);
  const e = effects.find((x) => x.uid === uid);
  if (!e) return null;
  if (e.preview === "live" || e.preview === "offline") return e;
  if (e.preview === "reuse") return findPlayable(e.reuseOf, seen);
  return null;
}

// 3a. pixelfx + our own effects (legacy IDs and tags preserved)
pixelfxEffects.forEach((e, index) => {
  const projectId = e.source === "ours" ? "code-fx" : "pixelfx";
  effects.push(
    applyCatalog(
      normalizeEffect({
        projectId,
        sourceId: e.id,
        id: e.id,
        uid: uid(projectId, e.id),
        name: e.meta.name || e.id,
        desc: e.meta.desc || "",
        style: "pixel",
        category: e.cat,
        // Upstream content tags stay untouched (order preserved) for manifest compatibility; the generated
        // feat tags only feed the UI filter vocabulary.
        contentTags: [...(e.meta.tags || [])],
        tags: [...(e.meta.tags || []), e.act ? "feat:act" : null, e.actor ? "feat:actor" : null].filter(Boolean),
        preview: "live",
        form: e.sim ? "sim" : "pure",
        loop: !!e.meta.loop,
        duration: e.meta.duration || 1,
        fps: e.meta.fps || 30,
        size: e.meta.size,
        origin: e.meta.origin,
        capabilities: { seed: true, palette: true },
        live: { kind: "pixelfx", index },
        sourcePath: (e.source === "ours" ? "fx/" : "work/pixelfx-sandbox/src/fx/") + e.id + ".js",
        license: licenseOf(projectId),
        source: e.source,
        lines: e.lines,
      })
    )
  );
});

// 3b. style registries: cartoon / realistic entries, linked back to the pixel original
styleInputs.forEach((s) => {
  s.entries.forEach((entry, index) => {
    const e = normalizeEffect({
      projectId: "code-fx",
      sourceId: entry.id,
      id: entry.id,
      uid: uid("code-fx", entry.id),
      name: entry.name,
      desc: entry.desc || "",
      style: s.style,
      category: entry.category,
      contentTags: [...(entry.tags || [])],
      tags: [...(entry.tags || []), s.key, "style-line"],
      preview: "live",
      form: "style",
      loop: !!entry.loop,
      duration: entry.duration,
      fps: entry.fps || 60,
      size: entry.size,
      origin: entry.origin,
      capabilities: entry.capabilities || { seed: true, palette: true },
      live: { kind: "style", source: s.key, index },
      referenceEffectId: entry.referenceEffectId || null,
      sourcePath: s.sourcePath,
      license: { id: "MIT", project: "code-fx" },
      fixture: s.fixtureUsed,
    });
    if (s.fixtureUsed) e.tags.push("fixture:yes");
    effects.push(applyCatalog(e));
  });
});

// 3b2. 斜俯视视角：每个样板一张独立实时播放卡片，风格仍为像素，视角独立于风格（perspective: oblique）。
//      标题/时长/横版原版关联取自样板导出；UID 由注册表固定为 code-fx:oblique/<sampleId>。
const obliqueEntries = obliqueRegistry.entries;
obliqueEntries.forEach((entry, index) => {
  const sample = obliqueSamplesById.get(entry.sampleId);
  const originX = Math.floor(OBLIQUE_DESIGN.width / 2);
  const originY = Math.floor(OBLIQUE_DESIGN.height / 2);
  const e = normalizeEffect({
    projectId: "code-fx",
    sourceId: "oblique/" + entry.sampleId,
    id: "oblique/" + entry.sampleId,
    uid: obliqueRegistry.obliqueUid(entry.sampleId),
    name: sample.name || entry.sampleId,
    desc: sample.description || "",
    style: "pixel",
    perspective: obliqueRegistry.PERSPECTIVE || "oblique",
    category: entry.category || "other",
    contentTags: [...(entry.tags || [])],
    tags: [...(entry.tags || [])],
    aliases: [...new Set([...(entry.aliases || []), sample.name].filter(Boolean))],
    preview: "live",
    form: "pure",
    loop: sample.loop === true,
    duration: sample.duration,
    fps: 30,
    size: [OBLIQUE_DESIGN.width, OBLIQUE_DESIGN.height],
    origin: [originX, originY],
    capabilities: { seed: true, palette: false },
    live: { kind: "oblique", sampleId: entry.sampleId, index },
    referenceEffectId: sample.referenceEffectId || null,
    sourcePath: "work/oblique/samples/fx/" + entry.sampleId + ".mjs",
    license: { id: "MIT", project: "code-fx" },
    fixture: false,
  });
  effects.push(applyCatalog(e));
});

// 3c. Jeff FX: native frames, live playback
jeffSource.entries.forEach((entry, index) => {
  const e = normalizeEffect({
    projectId: "jeff-fx-forge",
    sourceId: entry.sourceId,
    id: entry.id,
    uid: entry.id,
    name: entry.name,
    nameEn: entry.nameEn,
    desc: entry.desc || "",
    style: entry.style || "pixel",
    category: entry.category || "moves",
    contentTags: [...(entry.tags || [])],
    tags: entry.tags || [],
    preview: "live",
    form: "framejob",
    loop: !!entry.loop,
    duration: entry.duration,
    fps: entry.fps,
    size: entry.size,
    origin: entry.origin,
    capabilities: entry.capabilities || { seed: true, palette: true },
    live: { kind: "jeff", index },
    sourcePath: entry.sourcePath || null,
    license: { id: "MIT", project: "jeff-fx-forge", url: jeffSource.module.REPO + "/blob/" + jeffSource.commit + "/LICENSE" },
    fixture: catalog.fixture && false,
  });
  if (entry.referenceEffectId) e.referenceEffectId = entry.referenceEffectId;
  effects.push(applyCatalog(e));
});

// 3d. Pixel VFX Codex: every entry ships a baked offline animation strip when media is available.
const offlineAssets = {};
for (const entry of codexSource.entries) {
  const embedded = embeddedCodex.get(entry.id) || null;
  const media = embedded ? null : mediaByUid.get(entry.id);
  const offlineSpec = embedded || media;
  const preview = offlineSpec ? "offline" : decidePreviewMode({ recommendedUse: "adapt", previewUrl: entry.previewUrl });
  const e = normalizeEffect({
    projectId: "pixel-vfx-codex",
    sourceId: entry.sourceId,
    id: entry.id,
    uid: entry.id,
    name: entry.name,
    nameEn: entry.nameEn,
    desc: entry.desc || "",
    style: "pixel",
    category: entry.category || "other",
    contentTags: [...(entry.tags || [])],
    tags: entry.tags || [],
    preview,
    form: preview === "offline" ? "offline" : "index",
    loop: offlineSpec ? !!offlineSpec.loop : false,
    duration: offlineSpec ? offlineSpec.duration : entry.duration,
    fps: offlineSpec ? offlineSpec.fps : entry.fps,
    size: offlineSpec ? [offlineSpec.width, offlineSpec.height] : entry.size,
    origin: offlineSpec ? [Math.floor(offlineSpec.width / 2), Math.floor(offlineSpec.height / 2)] : entry.origin,
    capabilities: { seed: false, palette: false },
    previewUrl: entry.previewUrl || null,
    sourcePath: entry.sourcePath || null,
    offline: offlineSpec
      ? { src: offlineSpec.src, embedded: !!offlineSpec.embedded, width: offlineSpec.width, height: offlineSpec.height, frames: offlineSpec.frames, fps: offlineSpec.fps, duration: offlineSpec.duration, loop: !!offlineSpec.loop, cameraMode: "2d", projectId: "pixel-vfx-codex" }
      : null,
    license: { id: "MIT", project: "pixel-vfx-codex" },
  });
  if (offlineSpec) offlineAssets[e.uid] = offlineSpec;
  effects.push(applyCatalog(e));
}

// 3e. catalogue-only effects (other external projects): native/adapt/offline/index recommendations from the
// catalogue decide the preview mode. Live playback is only wired for the sources above; everything else keeps
// an official link when the catalogue has one, otherwise a pinned source index.
const NATIVE_UNMATCHED = [];
for (const proj of catalog.projects) {
  for (const eff of proj.effects) {
    const key = proj.id + ":" + eff.id;
    if (effects.some((e) => e.uid === key)) continue;
    const category = BASE_CATEGORIES.includes(eff.category) ? eff.category : "other";
    const use = eff.recommendedUse || "adapt";
    const media = mediaByUid.get(key);
    // Duplicate catalogue records may reuse an existing playable canonical entry (e.g. PixelForge → Pixelfx)
    // instead of a media file; the duplicate keeps its own name/source/licence and only references the player.
    const canonical = use === "duplicate" ? findPlayable(eff.canonicalEffectId) : null;
    // The catalogue's recommendedUse is kept in adaptation; the outward mode follows the resources we can
    // actually offer here. offline-preview without baked frames and without a usable URL is an index entry,
    // not a fake "official link". Duplicates/index-only keep their index fallback.
    let preview;
    if (media) preview = "offline";
    else if (canonical && canonical.preview === "live") preview = "reuse";
    else preview = decidePreviewMode({ recommendedUse: use, previewUrl: eff.previewUrl, duplicate: use === "duplicate" });
    if (use === "native") NATIVE_UNMATCHED.push(key);
    const name = eff.nameZh || eff.name || eff.id;
    effects.push(
      normalizeEffect({
        projectId: proj.id,
        sourceId: eff.id,
        id: key,
        uid: key,
        name,
        nameEn: eff.nameEn || eff.name || "",
        desc: eff.notes || eff.desc || "",
        style: eff.style,
        category,
        contentTags: [...(eff.tags || []), ...(eff.schools || []), eff.pack || null, eff.originKind || null].filter(Boolean),
        tags: [...(eff.tags || []), ...(eff.schools || []), eff.pack || null, eff.originKind || null].filter(Boolean),
        aliases: [eff.name, eff.nameZh, eff.nameEn, ...(eff.aliases || [])].filter(Boolean),
        preview,
        form: preview === "offline" ? "offline" : preview === "reuse" ? "reuse" : eff.form || (use === "duplicate" ? "duplicate" : "catalog"),
        previewUrl: typeof eff.previewUrl === "string" ? eff.previewUrl : null,
        sourcePath: eff.sourcePath || null,
        license: eff.license || proj.license || null,
        referenceEffectId: eff.referenceEffectId || null,
        duration: media ? media.duration : canonical ? canonical.duration : eff.durationSec ?? eff.duration ?? null,
        fps: media ? media.fps : canonical ? canonical.fps : eff.fps ?? null,
        size: media ? [media.width, media.height] : canonical ? canonical.size : eff.size ?? null,
        origin: media ? [Math.floor(media.width / 2), Math.floor(media.height / 2)] : canonical ? canonical.origin : eff.origin ?? null,
        loop: media ? !!media.loop : canonical ? !!canonical.loop : !!eff.loop,
        capabilities: media ? { seed: false, palette: false } : canonical ? canonical.capabilities : eff.capabilities || { seed: !!eff.seedOption, palette: !!eff.paletteSupport },
        duplicateOf: eff.canonicalEffectId || null,
        reuseOf: preview === "reuse" ? canonical.uid : null,
        offline: media
          ? { src: media.src, width: media.width, height: media.height, frames: media.frames, fps: media.fps, duration: media.duration, loop: !!media.loop, cameraMode: "gif" }
          : null,
        fixture: catalog.fixture,
        adaptation: {
          recommendedUse: use,
          previewScope: eff.previewScope || "none",
          originKind: eff.originKind || null,
          notes: eff.notes || null,
        },
      })
    );
    if (media) offlineAssets[key] = media;
  }
}
if (NATIVE_UNMATCHED.length) warn(`catalog 标记 native 但本轮未接入实时播放的条目 ${NATIVE_UNMATCHED.length} 个（转为官方链接/索引）`);

// Final preview-mode invariant shared by cards, detail, filters and manifest statistics: a link needs a valid
// HTTP(S) URL. Any legacy/adapter path that still produces an invalid link is demoted to index here, and
// invalid URLs on index entries are dropped so the UI cannot render a fake "open official preview" control.
{
  const demoted = [];
  for (const e of effects) {
    if (e.preview === "link" && !validHttpUrl(e.previewUrl)) {
      demoted.push(e.uid);
      e.preview = "index";
    }
    if (e.preview !== "link" && e.previewUrl && !validHttpUrl(e.previewUrl)) e.previewUrl = null;
  }
  if (demoted.length) warn(`preview link → index（缺少合法 HTTP(S) previewUrl）: ${demoted.length} 条`);
}

// 3f. decorate (tags, labels, categories)
for (const e of effects) {
  const project = projectMap.get(e.projectId);
  decorateEffect(e, project && project.name);
  if (!CATEGORY_CN[e.category]) {
    CATEGORY_CN[e.category] = e.category;
  }
  e.categoryLabel = CATEGORY_CN[e.category] || e.category;
  e.styleLabel = STYLE_CN[e.style] || e.style;
  e.perspectiveLabel = e.perspective ? PERSPECTIVE_CN[e.perspective] || e.perspective : null;
  e.previewLabel = PREVIEW_CN[e.preview] || e.preview;
  e.projectName = (project && project.name) || e.projectId;
  // Search aliases: project name, upstream id, Chinese/English name, source path, full stable UID.
  const hay = [e.uid, e.name, e.nameEn, e.sourceId, e.id, e.projectId, e.projectName, e.desc, e.category, e.categoryLabel, e.referenceEffectId]
    .concat(e.aliases || [])
    .concat(e.tags || [])
    .filter(Boolean)
    .join(" ");
  e.searchText = hay.toLowerCase();
  // Duplicate/canonical metadata
  if (e.duplicateOf) {
    const canonical = effects.find((x) => x.uid === e.duplicateOf);
    if (!canonical) {
      warn(`条目 ${e.id} 的 canonicalEffectId 指向不存在条目 ${e.duplicateOf}，忽略该关系`);
      e.duplicateOf = null;
    }
  }
  if (e.sourcePath) e.sourceUrl = sourceUrlFor(e);
  if (e.sourcePath && !e.sourceUrl && project && project.repo) e.sourceUrl = project.repo;
}

// sourceFileUrl: pinned source file link when the project repo+commit are known.
function sourceUrlFor(e) {
  const project = projectMap.get(e.projectId);
  if (!project || !project.repo || !project.commit) return null;
  const base = project.repo.replace(/\.git$/, "").replace(/\/$/, "");
  return `${base}/blob/${project.commit}/${String(e.sourcePath).replace(/^\.\//, "")}`;
}

// ---------------------------------------------------------------------------
// 3g. per-UID animation coverage ledger (one machine-readable conclusion per baseline UID)
// ---------------------------------------------------------------------------
const BASELINE_PATH = join(OUT, "coverage", "baseline-1751.json");
const COVERAGE_PATH = join(OUT, "coverage", "animation-coverage.json");
const REASONS_PATH = join(OUT, "coverage", "reasons.json");
if (!existsSync(BASELINE_PATH)) die(`缺少锁定基线 ${relative(ROOT, BASELINE_PATH)}（从 ba0e5db manifest 生成，禁止改动条目身份）`);
const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
if (!Array.isArray(baseline.effects) || baseline.effects.length !== 1751) die(`基线必须正好 1751 条，实际 ${baseline.effects && baseline.effects.length}`);
let reasonOverrides = { projects: {}, entries: {} };
if (existsSync(REASONS_PATH)) {
  try { reasonOverrides = { projects: {}, entries: {}, ...JSON.parse(readFileSync(REASONS_PATH, "utf8")) }; }
  catch (err) { die(`${relative(ROOT, REASONS_PATH)} 不是合法 JSON: ${err.message}`); }
}
const currentByUid = new Map(effects.map((e) => [e.uid, e]));
const baselineByUid = new Map(baseline.effects.map((e) => [e.uid, e]));
const missingBaseline = baseline.effects.filter((b) => !currentByUid.has(b.uid)).map((b) => b.uid);
// 任务 20 的 1,751 条历史账本保持不变；之后新增的交付条目作为 additions 追加逐条覆盖记录
// （当前总数按实际构建计算）。新增条目的合法性由交付门禁（3f2）与下面的追加记录共同保证。
const postBaseline = effects.filter((e) => !baselineByUid.has(e.uid));
if (missingBaseline.length) die(`基线条目在构建中消失 ${missingBaseline.length} 条: ${missingBaseline.slice(0, 8).join(", ")}`);
if (postBaseline.length) log(`post-baseline deliveries: ${postBaseline.length} (${postBaseline.map((e) => e.uid).join(", ")})`);

function dispositionOf(baseMode, finalMode) {
  if (finalMode === "reuse") return "reuse-canonical";
  if (finalMode === "live") return baseMode === "live" ? "retained-live" : "new-live";
  if (finalMode === "offline") return baseMode === "offline" ? "retained-offline" : "new-offline";
  if (finalMode === "link") return "official-link";
  return "source-index";
}

const CANDIDATE_DISP_PATH = join(OUT, "coverage", "candidate-dispositions.json");
const candidateBlockedByUid = new Map();
if (existsSync(CANDIDATE_DISP_PATH)) {
  for (const record of JSON.parse(readFileSync(CANDIDATE_DISP_PATH, "utf8")).records || []) {
    if (record.outcome === "blocked") candidateBlockedByUid.set(record.uid, record);
  }
}

function reasonFor(e) {
  const candidateBlocked = candidateBlockedByUid.get(e.uid);
  if (candidateBlocked && candidateBlocked.reason) {
    return {
      code: candidateBlocked.reason.code,
      detail: candidateBlocked.reason.detail,
      evidence: candidateBlocked.reason.evidence || (candidateBlocked.evidence && candidateBlocked.evidence.file) || "gallery/coverage/candidate-dispositions.json",
      checkedInputs: candidateBlocked.checkedInputs || null,
      sourcePath: candidateBlocked.sourcePath || e.sourcePath || null,
      projectCommit: (projectMap.get(e.projectId) || {}).commit || null,
      previewUrl: candidateBlocked.previewUrl || e.previewUrl || null,
    };
  }
  const override = reasonOverrides.entries && reasonOverrides.entries[e.uid];
  const project = projectMap.get(e.projectId) || {};
  const projectOverride = !override && reasonOverrides.projects ? reasonOverrides.projects[e.projectId] : null;
  if (override || projectOverride) {
    const r = override || projectOverride;
    return {
      code: r.code,
      detail: r.detail,
      evidence: r.evidence || `catalog/references.json#projects[${e.projectId}]`,
      checkedInputs: r.checkedInputs || null,
      sourcePath: e.sourcePath || null,
      projectCommit: project.commit || null,
      previewUrl: e.previewUrl || null,
    };
  }
  const raw = project.catalogRaw || {};
  const notAdopted = raw.notAdoptedReasons || {};
  const key = e.adaptation && e.adaptation.recommendedUse ? e.adaptation.recommendedUse : e.preview === "link" ? "official-preview" : "index-only";
  let detail = notAdopted[key] || Object.values(notAdopted)[0] || raw.notes || "固定版本目录未提供可独立分发的本地动画资产（或需要的引擎/宿主无法在画廊内运行）；保留原官方/来源入口。";
  detail = String(detail);
  if (e.preview === "link") detail = `仅保留官方预览（${e.previewUrl}）。${detail}`;
  return {
    code: `catalog:${e.projectId}:${key}`,
    detail,
    evidence: `catalog/references.json#projects[${e.projectId}]` + (e.sourcePath ? ` / sourcePath=${e.sourcePath}` : ""),
    sourcePath: e.sourcePath || null,
    projectCommit: project.commit || null,
    previewUrl: e.previewUrl || null,
  };
}

const coverageSummary = {
  total: effects.length,
  baseline: { total: 1751, source: baseline.source, commit: baseline.commit, counts: baseline.counts },
  additions: { total: 0, uids: [], perspectives: {} },
  finalCounts: { live: 0, offline: 0, reuse: 0, link: 0, index: 0 },
  dispositions: {},
  bySource: {},
  media: { assets: mediaInputs.reduce((n, m) => n + m.assets, 0), frames: mediaInputs.reduce((n, m) => n + m.frames, 0), bytes: mediaInputs.reduce((n, m) => n + m.bytes, 0), embeddedAssets: embeddedCodex.size, embeddedBytes: [...embeddedCodex.values()].reduce((n, a) => n + (a.bytes || 0), 0) },
  reasonCodes: {},
};
const coverageRecords = [];
for (const cur of effects) {
  const base = baselineByUid.get(cur.uid);
  // Post-baseline delivery: keep the historical 1,751 conclusions untouched and append an explicit record.
  if (!base) {
    if (cur.preview !== "live" && cur.preview !== "offline") {
      die(`基线之外的新增条目必须可播放（实时播放器或真实离线帧）: ${cur.uid} → ${cur.preview}`);
    }
    const project = projectMap.get(cur.projectId) || {};
    coverageRecords.push({
      uid: cur.uid,
      projectId: cur.projectId,
      name: cur.name,
      sourceId: cur.sourceId,
      baselineMode: null,
      finalMode: cur.preview,
      disposition: cur.preview === "offline" ? "new-offline" : "new-live",
      sourcePath: cur.sourcePath || null,
      previewUrl: cur.previewUrl || null,
      projectCommit: project.commit || null,
      license: project.license || null,
      perspective: cur.perspective || null,
      referenceEffectId: cur.referenceEffectId || null,
      media: cur.offline ? { embedded: !!cur.offline.embedded, src: cur.offline.embedded ? null : cur.offline.src, width: cur.offline.width, height: cur.offline.height, frames: cur.offline.frames, fps: cur.offline.fps, duration: cur.offline.duration, loop: !!cur.offline.loop } : null,
      reuseOf: null,
      evidence: cur.preview === "live"
        ? { kind: "live-player", runtime: cur.live ? cur.live.kind + (cur.live.source ? ":" + cur.live.source : "") : null, duration: cur.duration, loop: !!cur.loop, sampleId: cur.live && cur.live.sampleId ? cur.live.sampleId : null, perspective: cur.perspective || null, referenceEffectId: cur.referenceEffectId || null }
        : { kind: "offline-media", embedded: !!cur.offline.embedded, src: cur.offline.embedded ? null : cur.offline.src, frames: cur.offline.frames, fps: cur.offline.fps, perspective: cur.perspective || null, referenceEffectId: cur.referenceEffectId || null },
      reason: null,
    });
    const additionDisposition = cur.preview === "offline" ? "new-offline" : "new-live";
    coverageSummary.additions.total++;
    coverageSummary.additions.uids.push(cur.uid);
    if (cur.perspective) coverageSummary.additions.perspectives[cur.perspective] = (coverageSummary.additions.perspectives[cur.perspective] || 0) + 1;
    coverageSummary.finalCounts[cur.preview]++;
    coverageSummary.dispositions[additionDisposition] = (coverageSummary.dispositions[additionDisposition] || 0) + 1;
    const added = (coverageSummary.bySource[cur.projectId] ||= { total: 0, live: 0, offline: 0, reuse: 0, link: 0, index: 0, dispositions: {} });
    added.total++; added[cur.preview]++;
    added.dispositions[additionDisposition] = (added.dispositions[additionDisposition] || 0) + 1;
    continue;
  }
  const disposition = dispositionOf(base.preview, cur.preview);
  // Retained baseline playback must never regress during animation coverage work.
  if (base.preview === "live" && cur.preview !== "live") die(`基线实时条目不可降级: ${cur.uid} → ${cur.preview}`);
  if (base.preview === "offline" && cur.preview !== "offline") die(`基线离线条目不可降级: ${cur.uid} → ${cur.preview}`);
  if (cur.preview === "link" && !validHttpUrl(cur.previewUrl)) die(`link 条目缺少合法 HTTP(S) URL: ${cur.uid}`);
  if (cur.preview === "reuse" && !findPlayable(cur.reuseOf)) die(`复用条目目标不可播放: ${cur.uid} → ${cur.reuseOf}`);
  const reason = cur.preview === "link" || cur.preview === "index" ? reasonFor(cur) : null;
  if ((cur.preview === "link" || cur.preview === "index") && !reason) die(`外链/索引条目缺少处置原因: ${cur.uid}`);
  if ((cur.preview === "link" || cur.preview === "index") && reason && !reason.checkedInputs && !reasonOverrides.entries[cur.uid]) {
    warn(`逐项审计记录缺少 checkedInputs，仍需补齐: ${cur.uid}`);
  }
  let evidence;
  if (cur.preview === "live") evidence = { kind: "live-player", runtime: cur.live ? cur.live.kind + (cur.live.source ? ":" + cur.live.source : "") : null, duration: cur.duration, loop: !!cur.loop };
  else if (cur.preview === "offline") evidence = { kind: "offline-media", embedded: !!cur.offline.embedded, src: cur.offline && !cur.offline.embedded ? cur.offline.src : null, frames: cur.offline && cur.offline.frames, fps: cur.offline && cur.offline.fps, mediaProject: cur.offline && cur.offline.projectId };
  else if (cur.preview === "reuse") evidence = { kind: "reuse-canonical", canonicalUid: cur.reuseOf };
  else if (cur.preview === "link") evidence = { kind: "official-preview", url: cur.previewUrl };
  else evidence = { kind: "source-index", sourcePath: cur.sourcePath };
  coverageRecords.push({
    uid: cur.uid,
    projectId: cur.projectId,
    name: cur.name,
    sourceId: cur.sourceId,
    baselineMode: base.preview,
    finalMode: cur.preview,
    disposition,
    sourcePath: cur.sourcePath || null,
    previewUrl: cur.previewUrl || null,
    projectCommit: (projectMap.get(cur.projectId) || {}).commit || null,
    license: (projectMap.get(cur.projectId) || {}).license || null,
    perspective: cur.perspective || null,
    referenceEffectId: cur.referenceEffectId || null,
    media: cur.offline ? { embedded: !!cur.offline.embedded, src: cur.offline.embedded ? null : cur.offline.src, width: cur.offline.width, height: cur.offline.height, frames: cur.offline.frames, fps: cur.offline.fps, duration: cur.offline.duration, loop: !!cur.offline.loop } : null,
    reuseOf: cur.reuseOf || null,
    evidence,
    reason,
  });
  coverageSummary.finalCounts[cur.preview]++;
  coverageSummary.dispositions[disposition] = (coverageSummary.dispositions[disposition] || 0) + 1;
  const s = (coverageSummary.bySource[cur.projectId] ||= { total: 0, live: 0, offline: 0, reuse: 0, link: 0, index: 0, dispositions: {} });
  s.total++; s[cur.preview]++;
  s.dispositions[disposition] = (s.dispositions[disposition] || 0) + 1;
  if (reason) coverageSummary.reasonCodes[reason.code] = (coverageSummary.reasonCodes[reason.code] || 0) + 1;
}
writeFileSync(COVERAGE_PATH, JSON.stringify({ summary: coverageSummary, records: coverageRecords }, null, 1) + "\n");
log(`animation coverage: ${coverageRecords.length} UIDs · dispositions ${JSON.stringify(coverageSummary.dispositions)}`);
log(`animation coverage file: ${relative(ROOT, COVERAGE_PATH)}`);

// 131 audited animation candidates from the prompt-20 rework: every UID must be either newly offline media or a
// concrete, checked blocker. The file is generated by gallery/tools/aggregate-candidates.mjs.
const CANDIDATE_PATH = join(OUT, "coverage", "candidate-dispositions.json");
let candidateCoverage = null;
if (existsSync(CANDIDATE_PATH)) {
  const candidate = JSON.parse(readFileSync(CANDIDATE_PATH, "utf8"));
  if (!candidate.summary || candidate.summary.total !== 131 || !Array.isArray(candidate.records) || candidate.records.length !== 131) {
    die(`${relative(ROOT, CANDIDATE_PATH)} 必须恰好包含 131 条候选处置`);
  }
  candidateCoverage = candidate.summary;
  const pending = candidate.records.filter((r) => r.outcome !== "new-offline" && r.outcome !== "blocked");
  if (pending.length) die(`候选处置存在未决 UID: ${pending.slice(0, 5).map((r) => r.uid).join(", ")}`);
} else {
  warn("缺少 131 条候选处置文件（gallery/tools/aggregate-candidates.mjs 尚未生成）");
}
const variantGroups = buildVariantGroups(effects, ANCHOR_HINTS);
const projects = [...projectMap.values()].sort((a, b) => {
  const order = ["code-fx", "pixelfx", "jeff-fx-forge", "pixel-vfx-codex"];
  const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
  if (ia !== ib) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  return a.id.localeCompare(b.id);
});
const counts = computeCounts(effects, projects, variantGroups);
for (const e of effects) {
  const project = projectMap.get(e.projectId);
  if (!project) continue;
  project.counts.total++;
  project.counts[e.preview]++;
}
for (const project of projects) project.counts.effects = project.counts.total;

const errors = validateGallery(effects, projects, variantGroups);
if (errors.length) {
  die("数据校验失败:\n" + errors.slice(0, 40).map((e) => `  - ${e.message}`).join("\n") + (errors.length > 40 ? `\n  …共 ${errors.length} 项` : ""));
}

// catalogue coverage: every delivered catalog effect must be reachable (>= index mode) in the build
const coverage = { total: catalogByUid.size, live: 0, offline: 0, reuse: 0, link: 0, index: 0, missing: [] };
for (const key of catalogByUid.keys()) {
  const e = effects.find((x) => x.uid === key);
  if (!e) coverage.missing.push(key);
  else coverage[e.preview]++;
}
if (coverage.missing.length) die("目录条目未进入画廊（构建缺陷）: " + coverage.missing.slice(0, 10).join(", "));

// ---------------------------------------------------------------------------
// 5. offline animation media -> relative file URLs (not embedded in the HTML)
// ---------------------------------------------------------------------------
const offlineData = {};
for (const [key, asset] of Object.entries(offlineAssets)) {
  if (!asset.src) die(`离线媒体缺少相对 URL: ${key}`);
  offlineData[key] = {
    src: asset.src,
    embedded: !!asset.embedded,
    width: asset.width,
    height: asset.height,
    frames: asset.frames,
    fps: asset.fps,
    duration: asset.duration,
    loop: !!asset.loop,
    cameraMode: asset.cameraMode || null,
    projectId: asset.projectId || null,
    bytes: asset.bytes || null,
  };
}

// 5a. 真正解码所有已发布离线媒体（外置帧条 PNG + 内嵌 data URL），校验图像可解码且帧布局与声明一致。
//     只检查 PNG 文件头不够：保留签名/IHDR/IEND、删掉 IDAT 的坏图集会让 Chrome 解码失败。
const offlineMediaErrors = validatePublishedOfflineData(offlineData, { root: ROOT });
if (offlineMediaErrors.length) {
  die(
    "离线媒体解码校验失败（PNG 必须可真正解码且有像素数据，帧布局=frames×width×height）：\n" +
      offlineMediaErrors.slice(0, 30).map((item) => `  - [${item.code}] ${item.message}`).join("\n") +
      (offlineMediaErrors.length > 30 ? `\n  …共 ${offlineMediaErrors.length} 项` : "")
  );
}
log(`offline media decode: ${Object.keys(offlineData).length} assets decoded (PNG scanline layout + filter bytes verified)`);

// ---------------------------------------------------------------------------
// 5b. 「新增特效必须同步接入画廊」交付覆盖门禁
// ---------------------------------------------------------------------------
// 校验 fx/（自研像素）、style/*/effects（卡通/写实）、work/oblique/samples/fx（斜俯视）的每个源文件：
//   * 有且只有一个画廊条目（漏登记失败）；连接键 UID 唯一（重复失败）；
//   * 有有效可播资产与运行时引用：实时引用必须指向当前 UID 自己的播放器；离线必须核对实际存在的
//     本地图集/有效内嵌帧，且与运行时 offlineData 一致；
//   * 横版关联必须指向另一条可播放的非斜俯视（横版）条目；
//   * 最终清单逐条覆盖且与构建期条目一致。
// 这是一条硬门禁：任何新增特效的交付若漏掉画廊条目或引用不合法，`node gallery/build.mjs` 直接失败。
const deliverySources = discoverEffectSources({ root: ROOT });
const styleRuntime = Object.fromEntries(styleInputs.map((s) => [s.key, s.entries]));
const deliveryGate = validateEffectCoverage({
  sources: deliverySources.sources,
  registry: { path: obliqueRegistry.REGISTRY_PATH, entries: obliqueEntries },
  effects,
  samplesById: obliqueSamplesById,
  runtime: {
    pixelfx: { effects: pixelfxEffects },
    style: styleRuntime,
    oblique: { samplesById: obliqueSamplesById, createObliqueScene: obliqueSceneModule.createObliqueScene },
    offline: offlineData,
  },
  manifestEffects: effects.map(manifestEffect),
  discoveryErrors: deliverySources.errors,
  exclusions: deliverySources.exclusions,
  root: ROOT,
});
if (deliveryGate.errors.length) {
  die(
    "特效交付覆盖校验失败（新增特效必须在同一交付中带上画廊条目/来源/风格/视角/可播放预览）:\n" +
      deliveryGate.errors.slice(0, 40).map((item) => `  - [${item.code}] ${item.message}`).join("\n") +
      (deliveryGate.errors.length > 40 ? `\n  …共 ${deliveryGate.errors.length} 项` : "")
  );
}
log(
  `effect delivery gate: ${deliveryGate.expected.length} sources · ${deliveryGate.summary.registryEntries} oblique registry · ` +
    `${deliveryGate.summary.exclusions} research-only exclusions`
);

// ---------------------------------------------------------------------------
// 6. runtime payloads + esbuild bundle
// ---------------------------------------------------------------------------
mkdirSync(GEN, { recursive: true });
const data = {
  effects: effects.map((e) => {
    // Client payload: full decorated tags (the UI filters on them), search text and runtime references.
    const out = {
      uid: e.uid,
      id: e.id,
      projectId: e.projectId,
      sourceId: e.sourceId,
      name: e.name,
      nameEn: e.nameEn || "",
      desc: e.desc || "",
      cat: e.category,
      tags: e.tags || [],
      aliases: e.aliases || [],
      style: e.style,
      perspective: e.perspective || null,
      perspectiveLabel: e.perspectiveLabel || null,
      preview: e.preview,
      previewUrl: e.previewUrl || null,
      sourcePath: e.sourcePath || null,
      license: e.license || null,
      loop: !!e.loop,
      duration: e.duration ?? null,
      fps: e.fps ?? null,
      size: e.size || null,
      origin: e.origin || null,
      capabilities: e.capabilities,
      form: e.form || "",
      referenceEffectId: e.referenceEffectId || null,
      duplicateOf: e.duplicateOf || null,
      fixture: !!e.fixture,
      lines: e.lines ?? null,
      projectName: e.projectName,
      styleLabel: e.styleLabel,
      previewLabel: e.previewLabel,
      categoryLabel: e.categoryLabel,
      searchText: e.searchText,
      source: e.source || "",
      sourceUrl: e.sourceUrl || null,
      adaptation: e.adaptation || null,
      live: e.live || null,
      reuseOf: e.reuseOf || null,
      offline: e.offline
        ? {
            embedded: !!e.offline.embedded,
            width: e.offline.width, height: e.offline.height, frames: e.offline.frames,
            fps: e.offline.fps, duration: e.offline.duration, loop: !!e.offline.loop,
            cameraMode: e.offline.cameraMode || null,
          }
        : null,
      mediaProject: e.offline && e.offline.projectId ? e.offline.projectId : null,
      catalog: e.catalog || null,
    };
    return out;
  }),
  projects: projects.map((p) => ({
    id: p.id, name: p.name, repo: p.repo, commit: p.commit, status: p.status,
    category: p.category || null, previewUrl: p.previewUrl || null,
    reason: p.reason || null, reviewStatus: p.reviewStatus || null,
    license: p.license, licenseUrl: p.licenseUrl, notes: p.notes,
    counts: p.counts, fixture: p.fixture,
  })),
  variants: variantGroups,
  categories: CATEGORY_CN,
  styles: STYLES.map((s) => ({ id: s, label: STYLE_CN[s], count: counts.styles[s] })),
  perspectives: PERSPECTIVES.map((id) => ({ id, label: PERSPECTIVE_CN[id] || id, count: counts.perspectives[id] || 0 })).filter((p) => p.count > 0),
  previewModes: [
    { id: "live", label: PREVIEW_CN.live, count: counts.live },
    { id: "offline", label: PREVIEW_CN.offline, count: counts.offline },
    { id: "reuse", label: PREVIEW_CN.reuse, count: counts.reuse },
    { id: "link", label: PREVIEW_CN.link, count: counts.link },
    { id: "index", label: PREVIEW_CN.index, count: counts.index },
  ],
  media: mediaInputs,
  notices: [],
  build: {
    catalog: { path: relative(ROOT, catalog.path).split("\\").join("/"), fixture: catalog.fixture, sha256: catalog.sha256, note: catalog.note },
    styles: styleInputs.map((s) => ({ id: s.key, path: relative(ROOT, s.file).split("\\").join("/"), fixture: s.fixtureUsed, entries: s.count })),
    jeff: { commit: jeffSource.commit, entries: jeffSource.entries.length },
    codex: { commit: codexSource.commit, entries: codexSource.entries.length, offline: codexSource.entries.filter((e) => offlineAssets[e.id]).length, embedded: embeddedCodex.size },
    oblique: {
      perspective: "oblique",
      registry: obliqueRegistry.REGISTRY_PATH,
      samples: obliqueRegistry.SAMPLES_MODULE,
      scene: obliqueRegistry.SCENE_MODULE,
      entries: obliqueEntries.length,
      uids: obliqueEntries.map((entry) => obliqueRegistry.obliqueUid(entry.sampleId)),
      design: [OBLIQUE_DESIGN.width, OBLIQUE_DESIGN.height],
    },
  },
};
// licence notices: full texts from the source adapters (kept verbatim), plus the licences of the code that
// is actually compiled into this HTML (code-fx, pixelfx) and the project licence metadata below.
function readTextIfPresent(file) {
  try { return readFileSync(file, "utf8"); } catch { return null; }
}
const notices = [];
const addNotice = (title, text) => {
  if (!text) return;
  if (noticeKey(notices, title)) return;
  notices.push({ title, text: String(text) });
};
addNotice(
  "code-fx —— MIT License（本仓库原创代码：画廊、自研特效、风格线）",
  readTextIfPresent(join(ROOT, "LICENSE")) || "MIT License, Copyright (c) code-fx contributors（完整正文见仓库 LICENSE）"
);
const pixelfxDir = join(ROOT, "references", "pixelfx");
addNotice(
  "pixelfx —— MIT License + NOTICE（内联编译的上游内核与 244 个特效）",
  [readTextIfPresent(join(pixelfxDir, "LICENSE")), readTextIfPresent(join(pixelfxDir, "NOTICE.md"))]
    .filter(Boolean)
    .join("\n\n") ||
    "patch-gg/pixelfx — MIT License, Copyright (c) 2026 Patch. 完整许可与署名见 https://github.com/patch-gg/pixelfx（NOTICE.md / LICENSE）。"
);
for (const src of [jeffSource, codexSource]) {
  for (const n of src.notices || []) addNotice(n.title, n.text);
}
// 斜俯视样板内联了 vendored pixelfx 源码（横版原版对照）与任务 22 的场景播放器；保留上游许可/署名。
const obliqueVendorDir = join(ROOT, "work", "oblique", "samples", "vendor", "pixelfx");
addNotice(
  "pixelfx（斜俯视样板 vendor 源码，MIT）—— 任务 23 横版原版对照",
  [
    readTextIfPresent(join(obliqueVendorDir, "LICENSE")),
    readTextIfPresent(join(obliqueVendorDir, "NOTICE.md")),
    readTextIfPresent(join(obliqueVendorDir, "PROVENANCE.md")),
  ]
    .filter(Boolean)
    .join("\n\n") || "patch-gg/pixelfx — MIT License, Copyright (c) 2026 Patch / Hugo Duprez. 见 work/oblique/samples/vendor/pixelfx/PROVENANCE.md。"
);
// Published animation media projects keep their full licence text and attribution in the HTML.
for (const media of mediaInputs) {
  if (media.licenseText) {
    addNotice(
      `${media.projectId} —— ${media.license || "licence"}（动画媒体来源）`,
      [media.licenseText, media.attribution ? `\n\n${media.attribution}` : "", media.credits.length ? "\n\n素材署名/来源/许可：\n- " + media.credits.join("\n- ") : ""].join("").trim()
    );
  } else if (media.attribution) {
    addNotice(`${media.projectId} —— 动画媒体署名`, [media.attribution, media.credits.length ? "\n\n素材署名/来源/许可：\n- " + media.credits.join("\n- ") : ""].join("").trim());
  }
}
for (const project of projects) {
  if (project.license && !["MIT", "ISC", "Apache-2.0", "Zlib", "CC0-1.0"].includes(project.license)) {
    addNotice(`${project.name} —— ${project.license}（仅索引/外链，未打包代码或帧）`, project.notes || project.licenseEvidence || `License: ${project.license}`);
  }
}
log(`notices: ${notices.length} sections (${notices.reduce((n, x) => n + x.text.length, 0)} chars of licence text)`);
data.notices = notices;
function noticeKey(list, title) {
  return list.some((n) => n.title === title);
}

writeFileSync(join(GEN, "data.js"), "export const data = " + JSON.stringify(data) + ";\n");
writeFileSync(join(GEN, "offline-data.js"), "export const offlineData = " + JSON.stringify(offlineData) + ";\n");

// pixelfx entries for the bundle (keep the same shape the old page used)
const entryLines = [];
entryLines.push(`import * as __core from ${JSON.stringify(relPosix(GEN, join(CORE_DIR, "index.js")))};`);
pixelfxEffects.forEach((e, i) => entryLines.push(`import * as __fx${i} from ${JSON.stringify(relPosix(GEN, e.file))};`));
styleInputs.forEach((s) => entryLines.push(`import { entries as __style_${s.key} } from ${JSON.stringify(relPosix(GEN, s.file))};`));
if (!jeffSource.runtimeModule) die("jeff-fx-forge 适配器没有返回 runtimeModule，无法实时播放");
entryLines.push(`import { entries as __jeff } from ${JSON.stringify(relPosix(GEN, jeffSource.runtimeModule))};`);
entryLines.push(`import { offlineData } from "./offline-data.js";`);
entryLines.push(`import { data } from "./data.js";`);
// 斜俯视：直接打包任务 22 的正式场景播放器与任务 23 的正式样板（不是另外复制一份播放器）。
entryLines.push(`import { samples as __obliqueSamples, samplesById as __obliqueSamplesById } from ${JSON.stringify(relPosix(GEN, obliqueSamplesFile))};`);
entryLines.push(`import { createObliqueScene as __createObliqueScene } from ${JSON.stringify(relPosix(GEN, obliqueSceneFile))};`);
entryLines.push(`import { start } from ${JSON.stringify(relPosix(GEN, join(OUT, "app", "main.js")))};`);
entryLines.push(`const effects = [`);
pixelfxEffects.forEach((e, i) => {
  entryLines.push(
    `  { id: ${JSON.stringify(e.id)}, meta: __fx${i}.meta, mod: __fx${i}, sim: ${e.sim}, act: ${e.act}, source: ${JSON.stringify(e.source)}, lines: ${e.lines} },`
  );
});
entryLines.push(`];`);
entryLines.push(
  `start({ data, pixelfx: { core: __core, effects }, style: { canvas2d: __style_canvas2d, webgl2: __style_webgl2 }, jeff: __jeff, offline: offlineData, oblique: { samples: __obliqueSamples, samplesById: __obliqueSamplesById, createObliqueScene: __createObliqueScene } });`
);
const entryFile = join(GEN, "entry.js");
writeFileSync(entryFile, entryLines.join("\n") + "\n");

// esbuild 插件：任务 23 的 afterimage 样板 import 仓库 fx/ 的沙箱布局 "../../core/index.js"，
// 单文件画廊里解析到 runtime/core（与构建期 Node hook / 样板测试的 module hook 同一规则）。
const fxCorePlugin = {
  name: "fx-sandbox-core-shim",
  setup(build) {
    build.onResolve({ filter: /(^|[\\/])core[\\/]index\.js$/ }, (args) => {
      const importer = String(args.importer || "").replace(/\\/g, "/");
      if (/\/fx\//.test(importer) && !/\/vendor\//.test(importer) && !/\/runtime\/core\//.test(importer)) {
        return { path: join(ROOT, "runtime", "core", "index.js") };
      }
      return null;
    });
  },
};

const bundle = await esbuild.build({
  entryPoints: [entryFile],
  bundle: true,
  write: false,
  format: "iife",
  target: ["es2020"],
  minify: !NO_MIN,
  charset: "utf8",
  legalComments: "none",
  logLevel: "silent",
  plugins: [fxCorePlugin],
}).then((r) => r.outputFiles[0].text).catch((e) => die("esbuild 打包失败:\n" + (e.message || e)));

// ---------------------------------------------------------------------------
// 7. inline into the single HTML file
// ---------------------------------------------------------------------------
const esc = (js) => js.replace(/<\/script/gi, "<\\/script");
const template = readFileSync(join(OUT, "template.html"), "utf8");
const html = template
  .replace("/*__BUNDLE__*/", () => esc(bundle))
  .replace("/*__BUILD_META__*/", () => JSON.stringify({ generated: new Date().toISOString(), catalog: data.build.catalog.path, catalogFixture: data.build.catalog.fixture }));
const htmlFile = join(OUT, "index.html");
writeFileSync(htmlFile, html);

// ---------------------------------------------------------------------------
// 8. manifest (legacy fields + multi-source extensions)
// ---------------------------------------------------------------------------
const upstreamDelta = previousManifest && previousManifest.counts && Number.isFinite(previousManifest.counts.total)
  ? { previousTotal: previousManifest.counts.total, currentTotal: effects.length }
  : null;
const manifest = {
  generated: new Date().toISOString(),
  upstream: { repo: "https://github.com/patch-gg/pixelfx", license: "MIT" },
  counts: {
    ...counts,
    baseline: { ...LEGACY_BASELINE, note: "task branch 68ba18f 未改前清单；上游新增单独计入 inputs.pixelfx" },
    // 任务 20 的 1,751 条历史账本保持不变；当前总数按实际构建计算，新增条目单列。
    coverageBaseline: { total: 1751, ledger: relative(ROOT, COVERAGE_PATH).split("\\").join("/") },
    additions: coverageSummary.additions,
  },
  styles: data.styles,
  perspectives: data.perspectives,
  previewModes: data.previewModes,
  inputs: {
    pixelfx: {
      repo: "https://github.com/patch-gg/pixelfx",
      commit: pixelfxCommit(),
      effects: pixelfxEffects.length,
      upstream: scannedUpstream,
      ours: scannedOurs,
      upstreamDelta: scannedUpstream - LEGACY_BASELINE.upstream,
      note: "上游 main 最新版；fx/** 覆盖为自研条目",
    },
    catalog: { path: data.build.catalog.path, kind: catalog.fixture ? "fixture" : "delivered", sha256: catalog.sha256, projects: catalog.projects.length, effects: catalogByUid.size, note: catalog.note || undefined },
    styles: data.build.styles,
    oblique: data.build.oblique,
    media: mediaInputs,
    sources: {
      "jeff-fx-forge": { checkout: relative(ROOT, jeffSource.checkoutDir).split("\\").join("/"), commit: jeffSource.commit, entries: jeffSource.entries.length, live: jeffSource.entries.length, warnings: jeffSource.warnings || [] },
      "pixel-vfx-codex": { checkout: relative(ROOT, codexSource.checkoutDir).split("\\").join("/"), commit: codexSource.commit, entries: codexSource.entries.length, offline: codexSource.entries.filter((e) => offlineAssets[e.id]).length, embedded: embeddedCodex.size, warnings: codexSource.warnings || [] },
    },
  },
  baseline: {
    previous: upstreamDelta,
    legacy: LEGACY_BASELINE,
    changed: upstreamDelta ? upstreamDelta.previousTotal !== effects.length : null,
  },
  coverage,
  sources: projects.map((p) => ({
    id: p.id, name: p.name, repo: p.repo, commit: p.commit, status: p.status, license: p.license,
    licenseUrl: p.licenseUrl || undefined, licenseEvidence: p.licenseEvidence || undefined,
    category: p.category || undefined, previewUrl: p.previewUrl || undefined,
    reason: p.reason || undefined, reviewStatus: p.reviewStatus || undefined,
    catalogStats: p.catalogStats || undefined,
    fixture: p.fixture || undefined, counts: p.counts,
    effects: p.counts.total,
  })),
  variants: variantGroups,
  animationCoverage: coverageSummary,
  candidateCoverage: candidateCoverage,
  candidateFile: candidateCoverage ? relative(ROOT, CANDIDATE_PATH).split("\\").join("/") : undefined,
  coverageFile: relative(ROOT, COVERAGE_PATH).split("\\").join("/"),
  baselineCoverage: { source: baseline.source, commit: baseline.commit, counts: baseline.counts },
  notices: notices.map((n) => ({ title: n.title, chars: n.text.length })),
  effects: effects.map(manifestEffect),
  files: {},
};
// deterministic-ish byte accounting for the handover
manifest.files = {
  "gallery/index.html": { bytes: Buffer.byteLength(html, "utf8") },
  "gallery/manifest.json": { bytes: 0 },
};
writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1) + "\n");
manifest.files["gallery/manifest.json"] = { bytes: statSync(join(OUT, "manifest.json")).size };
writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1) + "\n");

function pixelfxCommit() {
  const r = spawnSync("git", ["-C", join(ROOT, "references", "pixelfx"), "rev-parse", "HEAD"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

// ---------------------------------------------------------------------------
// 9. report
// ---------------------------------------------------------------------------
const kb = (n) => (n / 1024).toFixed(0) + " KB";
const mb = (n) => (n / 1024 / 1024).toFixed(2) + " MB";
log(
  `${effects.length} effects · ${counts.live} live / ${counts.offline} offline / ${counts.link} link / ${counts.index} index` +
    ` · ${projects.length} projects · ${counts.variantGroups} variant groups`
);
log(
  `styles: ` + STYLES.map((s) => `${s} ${counts.styles[s]}`).join(" · ")
);
log(
  `perspectives: ` + (data.perspectives.length ? data.perspectives.map((p) => `${p.id} ${p.count}`).join(" · ") : "none")
);
log(`coverage: baseline 1751 + additions ${coverageSummary.additions.total} = ${coverageSummary.total} (current gallery total follows the build)`);
log(
  `sources: ` +
    Object.entries(counts.bySource).map(([id, c]) => `${id} ${c.total} (${c.live}L/${c.offline}O/${c.link}Lk/${c.index}Ix)`).join(" · ")
);
if (scannedUpstream !== LEGACY_BASELINE.upstream || scannedOurs !== LEGACY_BASELINE.ours) {
  log(`pixelfx scan: ${scannedUpstream} upstream (+${scannedUpstream - LEGACY_BASELINE.upstream} vs baseline) · ${scannedOurs} ours`);
}
log(`catalog coverage: ${coverage.total} entries · live ${coverage.live} / offline ${coverage.offline} / reuse ${coverage.reuse} / link ${coverage.link} / index ${coverage.index}`);
log(`offline animation media: ${Object.keys(offlineData).length} entries · ${mb(Object.values(offlineData).reduce((n, a) => n + (a.bytes || 0), 0))} · ${mediaInputs.length} source indexes`);
log(`bundle ${kb(bundle.length)} + template -> ${relative(ROOT, htmlFile)} ${mb(html.length)}`);
if (catalog.fixture) log(`注意: 当前使用契约夹具 ${relative(ROOT, catalog.path)}；参考会话合入后重新构建以使用真实目录。`);
log("open gallery/index.html directly (file://) — no server or network needed.");