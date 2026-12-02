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
import * as esbuild from "esbuild";

import {
  CATEGORY_CN, PREVIEW_CN, PROJECT_LABELS, STYLE_CN, STYLES, BASE_CATEGORIES,
  buildVariantGroups, computeCounts, decidePreviewMode, decorateEffect, manifestEffect, normalizeEffect, validateGallery, validHttpUrl, uid,
} from "./lib/model.mjs";
import { readCatalog } from "./lib/catalog.mjs";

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
    license: proj.license,
    licenseUrl: proj.licenseUrl,
    licenseEvidence: proj.licenseEvidence,
    notes: proj.notes,
    fixture: catalog.fixture,
    counts: { total: 0, live: 0, offline: 0, link: 0, index: 0 },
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
      fixture: true, counts: { total: 0, live: 0, offline: 0, link: 0, index: 0 },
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

// 3d. Pixel VFX Codex: offline previews for baked entries, official link / source index for the rest
const offlineAssets = {};
for (const entry of codexSource.entries) {
  const preview = decidePreviewMode({ hasOfflineFrames: !!entry.offline, recommendedUse: "adapt", previewUrl: entry.previewUrl });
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
    loop: false,
    duration: entry.duration,
    fps: entry.fps,
    size: entry.size,
    origin: entry.origin,
    capabilities: { seed: false, palette: false },
    previewUrl: entry.previewUrl || null,
    sourcePath: entry.sourcePath || null,
    offline: entry.offline || null,
    license: { id: "MIT", project: "pixel-vfx-codex" },
  });
  if (entry.offline) offlineAssets[e.uid] = entry.offline;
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
    // The catalogue's recommendedUse is kept in adaptation; the outward mode follows the resources we can
    // actually offer here. offline-preview without baked frames and without a usable URL is an index entry,
    // not a fake "official link". Duplicates/index-only keep their index fallback.
    const preview = decidePreviewMode({ recommendedUse: use, previewUrl: eff.previewUrl, duplicate: use === "duplicate" });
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
        form: eff.form || (use === "duplicate" ? "duplicate" : "catalog"),
        previewUrl: typeof eff.previewUrl === "string" ? eff.previewUrl : null,
        sourcePath: eff.sourcePath || null,
        license: eff.license || proj.license || null,
        referenceEffectId: eff.referenceEffectId || null,
        duration: eff.durationSec ?? eff.duration ?? null,
        fps: eff.fps ?? null,
        size: eff.size ?? null,
        origin: eff.origin ?? null,
        loop: !!eff.loop,
        capabilities: eff.capabilities || { seed: !!eff.seedOption, palette: !!eff.paletteSupport },
        duplicateOf: eff.canonicalEffectId || null,
        fixture: catalog.fixture,
        adaptation: {
          recommendedUse: use,
          previewScope: eff.previewScope || "none",
          originKind: eff.originKind || null,
          notes: eff.notes || null,
        },
      })
    );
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
  e.previewLabel = PREVIEW_CN[e.preview] || e.preview;
  e.projectName = (project && project.name) || e.projectId;
  // Search aliases: project name, upstream id, Chinese/English name, source path.
  const hay = [e.name, e.nameEn, e.sourceId, e.id, e.projectId, e.projectName, e.desc, e.category, e.categoryLabel]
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
// 4. validation, variants, projects
// ---------------------------------------------------------------------------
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
const coverage = { total: catalogByUid.size, live: 0, offline: 0, link: 0, index: 0, missing: [] };
for (const key of catalogByUid.keys()) {
  const e = effects.find((x) => x.uid === key);
  if (!e) coverage.missing.push(key);
  else coverage[e.preview]++;
}
if (coverage.missing.length) die("目录条目未进入画廊（构建缺陷）: " + coverage.missing.slice(0, 10).join(", "));

// ---------------------------------------------------------------------------
// 5. offline preview assets -> data URLs
// ---------------------------------------------------------------------------
const offlineData = {};
for (const [key, asset] of Object.entries(offlineAssets)) {
  const abs = resolve(ROOT, asset.atlasPath);
  if (!existsSync(abs)) die(`离线预览资产缺失: ${asset.atlasPath}（运行 node gallery/tools/bake-codex-previews.mjs 重新生成）`);
  const buf = readFileSync(abs);
  offlineData[key] = {
    url: "data:image/png;base64," + buf.toString("base64"),
    width: asset.width,
    height: asset.height,
    frames: asset.frames,
    fps: asset.fps,
    duration: asset.duration,
    loop: !!asset.loop,
    bytes: buf.length,
  };
}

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
      offline: e.offline
        ? {
            width: e.offline.width, height: e.offline.height, frames: e.offline.frames,
            fps: e.offline.fps, duration: e.offline.duration, loop: !!e.offline.loop,
            cameraMode: e.offline.cameraMode || null,
          }
        : null,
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
  previewModes: [
    { id: "live", label: PREVIEW_CN.live, count: counts.live },
    { id: "offline", label: PREVIEW_CN.offline, count: counts.offline },
    { id: "link", label: PREVIEW_CN.link, count: counts.link },
    { id: "index", label: PREVIEW_CN.index, count: counts.index },
  ],
  notices: [],
  build: {
    catalog: { path: relative(ROOT, catalog.path).split("\\").join("/"), fixture: catalog.fixture, sha256: catalog.sha256, note: catalog.note },
    styles: styleInputs.map((s) => ({ id: s.key, path: relative(ROOT, s.file).split("\\").join("/"), fixture: s.fixtureUsed, entries: s.count })),
    jeff: { commit: jeffSource.commit, entries: jeffSource.entries.length },
    codex: { commit: codexSource.commit, entries: codexSource.entries.length, offline: codexSource.entries.filter((e) => e.offline).length },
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
entryLines.push(`import { start } from ${JSON.stringify(relPosix(GEN, join(OUT, "app", "main.js")))};`);
entryLines.push(`const effects = [`);
pixelfxEffects.forEach((e, i) => {
  entryLines.push(
    `  { id: ${JSON.stringify(e.id)}, meta: __fx${i}.meta, mod: __fx${i}, sim: ${e.sim}, act: ${e.act}, source: ${JSON.stringify(e.source)}, lines: ${e.lines} },`
  );
});
entryLines.push(`];`);
entryLines.push(
  `start({ data, pixelfx: { core: __core, effects }, style: { canvas2d: __style_canvas2d, webgl2: __style_webgl2 }, jeff: __jeff, offline: offlineData });`
);
const entryFile = join(GEN, "entry.js");
writeFileSync(entryFile, entryLines.join("\n") + "\n");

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
  },
  styles: data.styles,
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
    sources: {
      "jeff-fx-forge": { checkout: relative(ROOT, jeffSource.checkoutDir).split("\\").join("/"), commit: jeffSource.commit, entries: jeffSource.entries.length, live: jeffSource.entries.length, warnings: jeffSource.warnings || [] },
      "pixel-vfx-codex": { checkout: relative(ROOT, codexSource.checkoutDir).split("\\").join("/"), commit: codexSource.commit, entries: codexSource.entries.length, offline: codexSource.entries.filter((e) => e.offline).length, warnings: codexSource.warnings || [] },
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
  `sources: ` +
    Object.entries(counts.bySource).map(([id, c]) => `${id} ${c.total} (${c.live}L/${c.offline}O/${c.link}Lk/${c.index}Ix)`).join(" · ")
);
if (scannedUpstream !== LEGACY_BASELINE.upstream || scannedOurs !== LEGACY_BASELINE.ours) {
  log(`pixelfx scan: ${scannedUpstream} upstream (+${scannedUpstream - LEGACY_BASELINE.upstream} vs baseline) · ${scannedOurs} ours`);
}
log(`catalog coverage: ${coverage.total} entries · live ${coverage.live} / offline ${coverage.offline} / link ${coverage.link} / index ${coverage.index}`);
log(`offline preview assets: ${Object.keys(offlineData).length} · ${mb(Object.values(offlineData).reduce((n, a) => n + a.bytes, 0))}`);
log(`bundle ${kb(bundle.length)} + template -> ${relative(ROOT, htmlFile)} ${mb(html.length)}`);
if (catalog.fixture) log(`注意: 当前使用契约夹具 ${relative(ROOT, catalog.path)}；参考会话合入后重新构建以使用真实目录。`);
log("open gallery/index.html directly (file://) — no server or network needed.");