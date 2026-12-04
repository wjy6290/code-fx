// Reproducible acceptance test for the multi-source gallery.
//
//   node work/gallery-test.mjs                 # builds nothing: tests the committed gallery/index.html
//   node work/gallery-test.mjs --keep-shots    # keep screenshots (default: still writes them under work/tmp)
//
// It runs with the browser opened on file:// (offline, like a user double-clicking the file), launches its
// own headless Chrome through CDP, and exits non-zero on any failure. Paths are derived from this file, so
// the test works on any machine with a Chrome/Chromium installation (set CHROME_PATH when it is elsewhere).
//
// Coverage:
//   * Node side: manifest invariants, IDs/connection keys, source/licence metadata, preview-mode counts,
//     catalogue coverage, legacy pixelfx baseline (247 effects), Jeff FX 31 presets, style variants.
//   * Browser side: legacy effects still render and animate, source/style filters + search, detail modal,
//     palette + seed change real pixels, pause/replay, representative Jeff FX live frames, a Codex offline
//     preview, same-skill pixel/cartoon/realistic side-by-side on one absolute timeline with per-effect end
//     behaviour, WebGL2 context cap + release, WebGL2-unavailable degradation, and no JS errors or network.

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

import { decidePreviewMode, validHttpUrl } from "../gallery/lib/model.mjs";

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), ".."));
const GALLERY = join(ROOT, "gallery");
const INDEX = join(GALLERY, "index.html");
const MANIFEST_PATH = join(GALLERY, "manifest.json");
const OUT = join(ROOT, "work", "tmp", "gallery-test");
const WEBGL_MAX = 4;
// The unmodified gallery manifest (commit 68ba18f) is the compatibility baseline: all 247 legacy effects
// must still be present with identical machine-readable fields, regardless of how many new effects landed.
const BASELINE_COMMIT = "68ba18f";
// 任务 20 的 1,751 条历史覆盖账本保持不变；当前画廊总数按实际构建计算，斜俯视/新增条目数量从注册表与清单推导。
const COVERAGE_BASELINE_TOTAL = 1751;
// 当前三个斜俯视 UID 的具体行为回归（未来新增样板时仍必须保持这些关联不变）。
const OBLIQUE_ORIGINALS = {
  "code-fx:oblique/heal-aoe": "pixelfx:holy/heal-aoe",
  "code-fx:oblique/fireball-throw": "pixelfx:moves/fireball-throw",
  "code-fx:oblique/afterimage-recall": "code-fx:melee/afterimage-recall",
};
// 首批（batch-1）斜俯视交付：3 条既有样板 + 20 条空间改编 = 23 张斜俯视卡。
// 这里的名单只作为「历史回归」：完整斜俯视/循环集合始终从清单 + 注册表推导，新增样板（未来批次或
// 扩容夹具）只要真实注册 + 构建就会进入全量检查，不需要改这些固定名单。
const FIRST_BATCH_NEW_OBLIQUE_SAMPLES = Object.freeze([
  "arcane-beam",
  "bat",
  "big-explosion",
  "campfire",
  "divine-shield",
  "ice-spikes",
  "heavy-landing",
  "chain-lightning",
  "uppercut",
  "sword-combo",
  "root-snare",
  "loot-beam",
  "homing-missile",
  "laser-grid",
  "black-hole",
  "disintegrate",
  "stunned",
  "damage-number",
  "waterfall",
  "rain",
]);
const FIRST_BATCH_OBLIQUE_TOTAL = FIRST_BATCH_NEW_OBLIQUE_SAMPLES.length + Object.keys(OBLIQUE_ORIGINALS).length;
// 首批（batch-1）10 个循环样板的固定回归名单。
// 注意：这只是「首批回归」的精确集合断言基线，不再是循环覆盖的推导来源——真实来源是样板导出并经构建
// 写入清单的 loop 标记（见 deriveObliqueLoopCoverage）。未来新增循环样板时清单/推导会自动包含它，
// 本固定名单只用于锁定首批 10 个的语义没有漂移。
const FIRST_BATCH_LOOP_SAMPLES = Object.freeze([
  "arcane-beam",
  "bat",
  "campfire",
  "divine-shield",
  "loot-beam",
  "laser-grid",
  "black-hole",
  "stunned",
  "waterfall",
  "rain",
]);
const LEGACY_SELF_IDS = ["impacts/splinter-burst", "weather/cinder-drift", "moves/thousand-swords"];
const NEW_PIXEL_IDS = ["arcane/rift-pincer", "melee/afterimage-recall", "moves/chakram-return", "projectiles/bank-shot"];
// Published 1751-entry integration inputs: catalogue entries whose recommendedUse is offline-preview but
// which have no baked frames and no usable preview URL must be source-index entries, not fake official links.
const DEMOTED_INDEX_IDS = [
  "sprite-glow:demo-scene",
  "sprite-glow:animated-glow",
  "sprite-glow:tilemap-glow",
  "sprite-glow:ui-button-glow",
];
// BeanFX's three README GIFs moved from the prompt-19 source-index fallback to real offline media.
const BEANFX_OFFLINE_IDS = [
  "beanfx:caster-staff-heavenly-tribulation",
  "beanfx:caster-sword-ten-slash",
  "beanfx:caster-sword-space-rift",
];
const COVERAGE_PATH = join(GALLERY, "coverage", "animation-coverage.json");
const BASELINE_UID_PATH = join(GALLERY, "coverage", "baseline-1751.json");
const coverageLedger = JSON.parse(readFileSync(COVERAGE_PATH, "utf8"));
const coverageSummary = coverageLedger.summary;
const baselineUidManifest = JSON.parse(readFileSync(BASELINE_UID_PATH, "utf8"));
let baselineManifest = null;
let baselineError = null;
try {
  baselineManifest = JSON.parse(
    execFileSync("git", ["show", `${BASELINE_COMMIT}:gallery/manifest.json`], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    })
  );
} catch (e) {
  baselineError = e;
}

const results = [];
const failures = [];
function check(name, fn) {
  return (async () => {
    try {
      const detail = await fn();
      results.push({ name, ok: true, detail });
      console.log("  ✔ " + name + (detail !== undefined ? "  " + short(detail) : ""));
    } catch (e) {
      const message = e && e.message ? e.message : String(e);
      results.push({ name, ok: false, error: message });
      failures.push(name + ": " + message);
      console.error("  ✘ " + name + "\n      " + message);
    }
  })();
}
function short(v) {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s && s.length > 220 ? s.slice(0, 217) + "…" : s;
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// ---------------------------------------------------------------------------
// manifest invariants (Node side)
// ---------------------------------------------------------------------------
if (!existsSync(INDEX)) {
  console.error(`[gallery-test] missing ${INDEX}; run "node gallery/build.mjs" first`);
  process.exit(2);
}
if (!existsSync(MANIFEST_PATH)) {
  console.error(`[gallery-test] missing ${MANIFEST_PATH}; run "node gallery/build.mjs" first`);
  process.exit(2);
}
const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
const effects = manifest.effects;
const byUid = new Map(effects.map((e) => [e.uid, e]));
// 斜俯视条目/数量/分类一律从实际清单与注册表推导，不写死 3。
const obliqueRegistry = await import(pathToFileURL(join(GALLERY, "sources", "oblique.mjs")).href);
const OBLIQUE_ENTRIES = effects.filter((e) => e.perspective === "oblique");
const OBLIQUE_UIDS = OBLIQUE_ENTRIES.map((e) => e.uid);
const OBLIQUE_CATEGORY_COUNTS = {};
const OBLIQUE_STYLES = new Set();
for (const entry of OBLIQUE_ENTRIES) {
  OBLIQUE_CATEGORY_COUNTS[entry.cat] = (OBLIQUE_CATEGORY_COUNTS[entry.cat] || 0) + 1;
  OBLIQUE_STYLES.add(entry.style);
}

// 循环覆盖推导：唯一来源是「已构建清单（perspective=oblique && loop===true）」与「斜俯视注册表 entries」，
// 不读固定首批名单。deriveObliqueLoopCoverage 同时校验注册表/清单的样本 id 一一对应，并可用于扩容模拟。
function deriveObliqueLoopCoverage({ entries, effectList }) {
  const registrySampleIds = entries.map((entry) => entry.sampleId);
  const obliqueEffects = effectList.filter((entry) => entry.perspective === "oblique");
  const effectSampleIds = obliqueEffects.map((entry) => entry.uid.split("/")[1]);
  const unique = (list) => [...new Set(list)];
  const expectedUids = registrySampleIds.map((sampleId) => `code-fx:oblique/${sampleId}`);
  return {
    registrySampleIds: [...registrySampleIds].sort(),
    effectSampleIds: [...effectSampleIds].sort(),
    // 权威推导结果：清单里 loop===true 的斜俯视样本 id（排序后）。
    loopSampleIds: obliqueEffects
      .filter((entry) => entry.loop === true)
      .map((entry) => entry.uid.split("/")[1])
      .sort(),
    missingFromManifest: unique(expectedUids).filter((uid) => !obliqueEffects.some((entry) => entry.uid === uid)),
    missingFromRegistry: unique(obliqueEffects.map((entry) => entry.uid)).filter((uid) => !expectedUids.includes(uid)),
    duplicateUids: effectSampleIds.filter((sampleId, index) => effectSampleIds.indexOf(sampleId) !== index),
  };
}
const OBLIQUE_LOOP_COVERAGE = deriveObliqueLoopCoverage({ entries: obliqueRegistry.entries, effectList: effects });
// 循环覆盖的权威名单（清单 loop 字段）——测试的挑选/计数一律用它，不用固定首批名单。
const OBLIQUE_LOOP_SAMPLE_IDS = OBLIQUE_LOOP_COVERAGE.loopSampleIds;
const OBLIQUE_LOOP_UIDS = OBLIQUE_UIDS.filter((uid) => byUid.get(uid).loop === true);

// Evidence sampling for the expanded registry (221 oblique cards): the file:// loops exercise EVERY card and
// every detail view; screenshots and the HTTP sub-path deep checks stay on a bounded representative set
// (round-1 + batch-1 history + every 20th/25th UID) so the full run remains practical without weakening the
// full-coverage assertions. Per-UID gallery search/playable/reference evidence is also captured by
// work/oblique/samples/tools/verify-delivery-browser.mjs for each delivery batch.
const OBLIQUE_EVIDENCE_UIDS = new Set([
  ...Object.keys(OBLIQUE_ORIGINALS),
  ...FIRST_BATCH_NEW_OBLIQUE_SAMPLES.map((sampleId) => `code-fx:oblique/${sampleId}`),
  ...OBLIQUE_UIDS.filter((_, index) => index % 20 === 0),
]);
const OBLIQUE_HTTP_DEEP_UIDS = new Set([
  ...Object.keys(OBLIQUE_ORIGINALS),
  ...FIRST_BATCH_NEW_OBLIQUE_SAMPLES.map((sampleId) => `code-fx:oblique/${sampleId}`),
  ...OBLIQUE_UIDS.filter((_, index) => index % 25 === 0),
]);

// 帧取证遥测的采样相位（占 cycles 的比例）：覆盖「起势/中段/后段」，且避开少数样板在 0.13 前
// 尚未出特效、或一次性特效在 0.8 后已经结束的相位。measure(t) 的循环样板会自动按周期取模。
const OBLIQUE_TELEMETRY_PHASES = Object.freeze([0.2, 0.45, 0.7]);

// 给“视角 + 类别/风格组合”测试选一个斜俯视没有的类别/风格（从完整清单推导）。
const CATEGORY_COUNTS = {};
for (const entry of effects) CATEGORY_COUNTS[entry.cat] = (CATEGORY_COUNTS[entry.cat] || 0) + 1;
const NON_OBLIQUE_CATEGORY = Object.keys(CATEGORY_COUNTS).find((cat) => CATEGORY_COUNTS[cat] > 0 && !OBLIQUE_CATEGORY_COUNTS[cat]) || null;
const NON_OBLIQUE_STYLE = manifest.styles.find((style) => style.count > 0 && !OBLIQUE_STYLES.has(style.id)) || null;
const liveEffects = effects.filter((e) => e.preview === "live");
const offlineEffects = effects.filter((e) => e.preview === "offline");
const reuseEffects = effects.filter((e) => e.preview === "reuse");
// One representative media-backed offline entry per new source (read from the committed media indexes).
const mediaSamples = (() => {
  const seen = new Set();
  const out = [];
  for (const file of readdirSync(join(GALLERY, "sources")).filter((f) => /^media-.*\.json$/.test(f)).sort()) {
    const idx = JSON.parse(readFileSync(join(GALLERY, "sources", file), "utf8"));
    if (seen.has(idx.projectId)) continue;
    const asset = idx.assets.find((a) => {
      const e = byUid.get(a.uid);
      return e && e.media && !e.media.embedded;
    });
    if (asset) { seen.add(idx.projectId); out.push({ projectId: idx.projectId, uid: asset.uid }); }
  }
  return out;
})();
const reuseSample = reuseEffects[0] || null;
// The original 8 Codex previews must survive copying index.html into an empty directory (embedded data URLs).
const EMBEDDED_CODEX_IDS = [
  "pixel-vfx-codex:fireball",
  "pixel-vfx-codex:fire-explosion",
  "pixel-vfx-codex:continuous-beam",
  "pixel-vfx-codex:white-silence",
  "pixel-vfx-codex:skyfall",
  "pixel-vfx-codex:blade-nova",
  "pixel-vfx-codex:map-fold",
  "pixel-vfx-codex:endless-blade",
];
// Representative catalogue link: prefer a per-effect official URL from a catalogue-only project (not one of the
// four wired sources), so the test exercises the catalogue → preview-mode mapping rather than an adapter.
const INTEGRATED_PROJECTS = new Set(["code-fx", "pixelfx", "jeff-fx-forge", "pixel-vfx-codex"]);
const catalogueLinks = effects.filter((e) => e.preview === "link" && validHttpUrl(e.previewUrl) && !INTEGRATED_PROJECTS.has(e.projectId));
const validLinkSample =
  catalogueLinks.find((e) => e.adaptation && e.adaptation.previewScope === "per-effect") ||
  catalogueLinks[0] ||
  effects.find((e) => e.preview === "link" && validHttpUrl(e.previewUrl));
mkdirSync(OUT, { recursive: true });

console.log("[gallery-test] Node-side manifest checks");
await check("manifest counts are consistent with the effect list", () => {
  assert(effects.length === manifest.counts.total, `counts.total ${manifest.counts.total} != effects.length ${effects.length}`);
  for (const mode of ["live", "offline", "link", "index"]) {
    const n = effects.filter((e) => e.preview === mode).length;
    assert(n === manifest.counts[mode], `counts.${mode} ${manifest.counts[mode]} != ${n}`);
  }
  const styleSum = Object.values(manifest.counts.styles).reduce((a, b) => a + b, 0);
  assert(styleSum === effects.length, `styles sum ${styleSum} != ${effects.length}`);
  const sourceSum = Object.values(manifest.counts.bySource).reduce((a, b) => a + b.total, 0);
  assert(sourceSum === effects.length, `bySource sum ${sourceSum} != ${effects.length}`);
  const projectSum = manifest.sources.reduce((n, s) => n + s.counts.total, 0);
  assert(projectSum === effects.length, `project counts ${projectSum} != effects.length`);
  return `${effects.length} effects (${manifest.counts.live} live / ${manifest.counts.offline} offline / ${manifest.counts.link} link / ${manifest.counts.index} index)`;
});
await check("preview mode decision regressions (missing/invalid/valid URL, offline/live priority)", () => {
  const cases = [
    // [options, expected, label]
    [{ recommendedUse: "offline-preview", previewUrl: null }, "index", "offline-preview without frames/URL"],
    [{ recommendedUse: "offline-preview", previewUrl: "" }, "index", "offline-preview with empty URL"],
    [{ recommendedUse: "offline-preview", previewUrl: "not a url" }, "index", "offline-preview with malformed URL"],
    [{ recommendedUse: "adapt", previewUrl: "ftp://example.com/demo" }, "index", "non-HTTP(S) URL"],
    [{ recommendedUse: "adapt", previewUrl: "javascript:alert(1)" }, "index", "javascript: URL"],
    [{ recommendedUse: "adapt", previewUrl: "//example.com/demo" }, "index", "protocol-relative URL"],
    [{ recommendedUse: "adapt", previewUrl: "https://example.com/demo" }, "link", "valid https URL"],
    [{ recommendedUse: "adapt", previewUrl: "http://example.com/demo" }, "link", "valid http URL"],
    [{ recommendedUse: "offline-preview", previewUrl: null, hasOfflineFrames: true }, "offline", "baked frames outrank missing URL"],
    [{ recommendedUse: "offline-preview", previewUrl: "https://example.com/demo", hasOfflineFrames: true }, "offline", "baked frames outrank valid URL"],
    [{ previewUrl: "https://example.com/demo", hasLivePlayer: true }, "live", "wired player outranks URL"],
    [{ recommendedUse: "index-only", previewUrl: "https://example.com/demo" }, "index", "index-only keeps index"],
    [{ recommendedUse: "duplicate", previewUrl: "https://example.com/demo" }, "index", "duplicate keeps index"],
    [{ recommendedUse: "duplicate", previewUrl: "https://example.com/demo", duplicate: true }, "index", "duplicate flag keeps index"],
  ];
  for (const [options, expected, label] of cases) {
    const actual = decidePreviewMode(options);
    assert(actual === expected, `${label}: expected ${expected}, got ${actual} (${JSON.stringify(options)})`);
  }
  const urlCases = [
    ["https://example.com/demo", true],
    ["http://example.com/demo", true],
    [" https://example.com/demo ", true],
    [null, false],
    ["", false],
    ["   ", false],
    ["example.com/demo", false],
    ["ftp://example.com/demo", false],
    ["javascript:alert(1)", false],
    [42, false],
  ];
  for (const [value, expected] of urlCases) {
    const actual = validHttpUrl(value);
    assert(actual === expected, `validHttpUrl(${JSON.stringify(value)}) expected ${expected}, got ${actual}`);
  }
  return `${cases.length} mode + ${urlCases.length} URL cases`;
});
await check("manifest preview modes are internally valid and match the published release", () => {
  // 1. No link may exist without a usable HTTP(S) address; every invalid URL is dropped from index entries.
  const badLinks = effects.filter((e) => e.preview === "link" && !validHttpUrl(e.previewUrl));
  assert(badLinks.length === 0, `preview:"link" without valid HTTP(S) previewUrl: ${badLinks.slice(0, 6).map((e) => e.uid).join(", ")}${badLinks.length > 6 ? ` … +${badLinks.length - 6}` : ""}`);
  for (const e of effects) {
    if (e.preview !== "link" && e.previewUrl !== undefined && e.previewUrl !== null) {
      assert(validHttpUrl(e.previewUrl), `${e.uid}: non-link entry keeps an invalid previewUrl ${JSON.stringify(e.previewUrl)}`);
    }
  }
  // 2. The seven offline-preview catalogue entries have no frames and no URL: they must be source-index entries,
  //    while keeping their fixed source path, recommendedUse and project/tag metadata.
  const affected = [];
  for (const uid of DEMOTED_INDEX_IDS) {
    const e = byUid.get(uid);
    assert(e, `demoted catalogue entry missing: ${uid}`);
    assert(e.preview === "index", `${uid}: expected index, got ${e.preview}`);
    assert(!e.previewUrl, `${uid}: index entry must not keep a fake preview URL`);
    assert(e.sourcePath, `${uid}: source index must keep the fixed source path`);
    assert(e.adaptation && e.adaptation.recommendedUse === "offline-preview", `${uid}: recommendedUse must be preserved`);
    affected.push({ uid, sourcePath: e.sourcePath, style: e.style, tags: e.tags.length });
  }
  for (const uid of BEANFX_OFFLINE_IDS) {
    const e = byUid.get(uid);
    assert(e, `BeanFX media entry missing: ${uid}`);
    assert(e.preview === "offline", `${uid}: BeanFX GIFs must now be offline, got ${e.preview}`);
    assert(e.media && e.media.src, `${uid}: BeanFX offline media descriptor missing`);
    assert(e.adaptation && e.adaptation.recommendedUse === "offline-preview", `${uid}: recommendedUse must be preserved`);
    assert(e.sourcePath, `${uid}: fixed source path must be preserved`);
  }
  // 3. At least one genuine catalogue link entry still exists and points at a real HTTP(S) address.
  const validLinks = effects.filter((e) => e.preview === "link" && validHttpUrl(e.previewUrl));
  assert(validLinks.length === manifest.counts.link, `valid link entries ${validLinks.length} != manifest ${manifest.counts.link}`);
  assert(validLinks.length > 0, "no valid official link entries remain");
  // 4. Detail-page supplemental links: live/offline entries and the two index-only entries may carry a valid
  //    previewUrl even though their card/primary action is mode-gated. They must stay available as detail links.
  const nonLinkWithUrl = effects.filter((e) => e.preview !== "link" && validHttpUrl(e.previewUrl));
  const indexWithUrl = nonLinkWithUrl.filter((e) => e.preview === "index");
  if (manifest.inputs.catalog && manifest.inputs.catalog.kind === "delivered") {
    assert(nonLinkWithUrl.length >= manifest.counts.live, `detail-preview candidates ${nonLinkWithUrl.length} < live ${manifest.counts.live}`);
    assert(indexWithUrl.length === 2, `index entries with a supplemental official URL ${indexWithUrl.length} != 2`);
    for (const uid of ["jeff-fx-forge:flying_dragon", "pixel-vfx-codex:fireball", "keijiro-skinner:skinner-debug"]) {
      const sample = byUid.get(uid);
      assert(sample && validHttpUrl(sample.previewUrl), `${uid}: expected a valid supplemental previewUrl`);
    }
  } else {
    return `fixture inputs: ${validLinks.length} valid links / ${nonLinkWithUrl.length} detail-preview candidates / ${affected.length} demoted entries（精确发布计数在真实目录构建验证）`;
  }
  // 5. Published input is validated against the generated per-UID coverage ledger below.
  //    Task-20's 1,751-entry historical ledger is preserved; the current total follows the actual build.
  assert(manifest.counts.total === effects.length, `counts.total ${manifest.counts.total} != effects.length ${effects.length}`);
  assert(effects.length === COVERAGE_BASELINE_TOTAL + manifest.counts.additions.total, `published total ${effects.length} != baseline ${COVERAGE_BASELINE_TOTAL} + additions ${manifest.counts.additions.total}`);
  assert(manifest.counts.additions.total >= OBLIQUE_UIDS.length, `additions ${manifest.counts.additions.total} < ${OBLIQUE_UIDS.length} oblique entries`);
  assert(manifest.animationCoverage.media.assets + manifest.animationCoverage.media.embeddedAssets === manifest.counts.offline, `coverage media assets ${manifest.animationCoverage.media.assets} + embedded ${manifest.animationCoverage.media.embeddedAssets} != offline ${manifest.counts.offline}`);
  return `${effects.length} entries（baseline ${COVERAGE_BASELINE_TOTAL} + additions ${manifest.counts.additions.total}）· ${manifest.counts.live} live / ${manifest.counts.offline} offline / ${manifest.counts.reuse || 0} reuse / ${manifest.counts.link} link / ${manifest.counts.index} index · ${affected.length} demoted entries`;
});
await check("animation coverage ledger gives exactly one machine-readable conclusion per baseline UID", () => {
  assert(coverageSummary && Array.isArray(coverageLedger.records), "coverage ledger missing summary/records");
  assert(coverageLedger.records.length === effects.length, `coverage records ${coverageLedger.records.length} != effects.length ${effects.length}`);
  assert(coverageSummary.total === effects.length, `coverage summary.total ${coverageSummary.total} != effects.length`);
  assert(coverageSummary.baseline && coverageSummary.baseline.total === COVERAGE_BASELINE_TOTAL, `coverage summary baseline.total ${coverageSummary.baseline && coverageSummary.baseline.total} != ${COVERAGE_BASELINE_TOTAL}`);
  assert(coverageSummary.additions && coverageSummary.additions.total >= OBLIQUE_UIDS.length, `coverage additions ${coverageSummary.additions && coverageSummary.additions.total} < ${OBLIQUE_UIDS.length}`);
  assert(coverageSummary.additions.total === manifest.counts.additions.total, `coverage additions ${coverageSummary.additions.total} != manifest additions ${manifest.counts.additions.total}`);
  const baselineUids = new Set(baselineUidManifest.effects.map((e) => e.uid));
  assert(baselineUids.size === COVERAGE_BASELINE_TOTAL, `baseline UID list ${baselineUids.size} != ${COVERAGE_BASELINE_TOTAL}`);
  assert(baselineUidManifest.commit === "4f497a7" && /4f497a7:gallery\/manifest\.json/.test(baselineUidManifest.source), `baseline must be 4f497a7, got ${baselineUidManifest.source}`);
  assert(baselineUidManifest.counts.live === 286 && baselineUidManifest.counts.offline === 8 && baselineUidManifest.counts.link === 940 && baselineUidManifest.counts.index === 517, `baseline counts ${JSON.stringify(baselineUidManifest.counts)} != prompt-19 corrected 286/8/940/517`);
  const recordUids = new Set(coverageLedger.records.map((r) => r.uid));
  assert(recordUids.size === coverageLedger.records.length, "coverage ledger has duplicate UIDs");
  const missing = [...baselineUids].filter((u) => !recordUids.has(u));
  const extra = [...recordUids].filter((u) => !baselineUids.has(u));
  assert(missing.length === 0, `coverage ledger missing ${missing.length} baseline UIDs: ${missing.slice(0, 5).join(", ")}`);
  assert(extra.length === manifest.counts.additions.total, `coverage ledger has ${extra.length} non-baseline UIDs, manifest additions ${manifest.counts.additions.total}`);
  // 任务 20 的 1,751 条历史结论逐条保留；本任务新增 3 条斜俯视作为 additions 追加（baselineMode=null）。
  assert(OBLIQUE_UIDS.every((uid) => extra.includes(uid)), `coverage additions missing oblique UIDs: ${OBLIQUE_UIDS.filter((uid) => !extra.includes(uid)).join(", ")}`);
  for (const uid of extra) {
    const record = coverageLedger.records.find((r) => r.uid === uid);
    assert(record && record.baselineMode === null, `${uid}: addition must have baselineMode=null`);
    assert(record.disposition === "new-live" || record.disposition === "new-offline", `${uid}: addition disposition ${record.disposition}`);
    assert(record.finalMode === "live" || record.finalMode === "offline", `${uid}: addition finalMode ${record.finalMode}`);
    if (record.perspective === "oblique") {
      assert(record.referenceEffectId && byUid.has(record.referenceEffectId), `${uid}: oblique addition must record a playable horizontal original`);
      assert(record.evidence && record.evidence.kind === "live-player" && record.evidence.runtime === "oblique", `${uid}: oblique addition must record an oblique live-player evidence`);
    } else {
      assert(record.evidence && (record.evidence.kind === "live-player" || record.evidence.kind === "offline-media"), `${uid}: addition must record a playable evidence kind`);
    }
  }
  // Final mode in the ledger must be the manifest mode actually rendered by cards/details/filters.
  const manifestByUid = new Map(effects.map((e) => [e.uid, e]));
  const baselineManifestByUid = new Map(baselineUidManifest.effects.map((e) => [e.uid, e]));
  const dispositions = new Set(["retained-live", "retained-offline", "new-live", "new-offline", "reuse-canonical", "official-link", "source-index"]);
  const modeCounts = { live: 0, offline: 0, reuse: 0, link: 0, index: 0 };
  const problems = [];
  for (const r of coverageLedger.records) {
    const e = manifestByUid.get(r.uid);
    if (!e) { problems.push(`${r.uid}: missing manifest effect`); continue; }
    if (r.finalMode !== e.preview) problems.push(`${r.uid}: ledger finalMode ${r.finalMode} != manifest ${e.preview}`);
    const baseRecord = baselineManifestByUid.get(r.uid);
    if (!baseRecord && r.baselineMode !== null) problems.push(`${r.uid}: addition baselineMode must be null`);
    if (baseRecord && r.baselineMode !== baseRecord.preview) problems.push(`${r.uid}: baselineMode mismatch`);
    if (!dispositions.has(r.disposition)) problems.push(`${r.uid}: unknown disposition ${r.disposition}`);
    if ((r.finalMode === "link" || r.finalMode === "index") && (!r.reason || !r.reason.code || !r.reason.detail || !r.reason.evidence)) problems.push(`${r.uid}: missing reason/evidence`);
    if ((r.finalMode === "link" || r.finalMode === "index") && r.reason && (!Array.isArray(r.reason.checkedInputs) || r.reason.checkedInputs.length === 0)) problems.push(`${r.uid}: per-UID reason missing checkedInputs`);
    if ((r.finalMode === "link" || r.finalMode === "index") && r.reason && /^catalog:/.test(String(r.reason.code))) problems.push(`${r.uid}: still uses project-level fallback reason ${r.reason.code}`);
    if (r.finalMode === "live" && (!r.evidence || r.evidence.kind !== "live-player")) problems.push(`${r.uid}: missing live evidence`);
    if (r.finalMode === "offline" && (!r.media || (!r.media.embedded && !r.media.src) || !r.media.frames)) problems.push(`${r.uid}: missing media evidence`);
    if (r.finalMode === "reuse" && (!r.reuseOf || !byUid.has(r.reuseOf))) problems.push(`${r.uid}: invalid reuse target`);
    if (r.baselineMode === "live" && r.finalMode !== "live") problems.push(`${r.uid}: baseline live entry downgraded`);
    if (r.baselineMode === "offline" && r.finalMode !== "offline") problems.push(`${r.uid}: baseline offline entry downgraded`);
    modeCounts[r.finalMode]++;
  }
  assert(problems.length === 0, problems.slice(0, 10).join(" | "));
  for (const mode of Object.keys(modeCounts)) assert(modeCounts[mode] === manifest.counts[mode], `ledger ${mode} ${modeCounts[mode]} != manifest ${manifest.counts[mode]}`);
  const dispositionSum = Object.values(coverageSummary.dispositions).reduce((a, b) => a + b, 0);
  assert(dispositionSum === effects.length, `disposition sum ${dispositionSum} != ${effects.length}`);
  const expectedNewLive = extra.filter((uid) => {
    const record = coverageLedger.records.find((r) => r.uid === uid);
    return record && record.disposition === "new-live";
  }).length;
  assert(coverageSummary.dispositions["new-live"] === expectedNewLive, `new-live disposition ${coverageSummary.dispositions["new-live"]} != ${expectedNewLive}`);
  assert(OBLIQUE_UIDS.every((uid) => coverageLedger.records.find((r) => r.uid === uid && r.disposition === "new-live")), "oblique additions must be new-live");
  assert(coverageSummary.media.assets + coverageSummary.media.embeddedAssets === manifest.counts.offline, `media assets ${coverageSummary.media.assets} + embedded ${coverageSummary.media.embeddedAssets} != offline ${manifest.counts.offline}`);
  for (const [k, v] of Object.entries(coverageSummary.dispositions)) assert(v > 0, `disposition ${k} empty`);
  const known29 = [
    ...["coin-sparkle","effects","electric-arc","fire-explosion","fire-spells","fireball","fluid-blast","forest-waterfall","frost-nova","healing-circle","hero-magic","holy-spells","ice-crystal","ice-spells","lightning-spells","lightning-strike","meteor","poison-spells","shadow-spells","shield","slash-hit","stone-portal","swing-trail","teleport-in","vortex","water","water-spells"].map((id) => `pixelbolt:${id}`),
    "beanfx:meteor_rite",
    "beanfx:sigil_thunder_strike",
  ];
  for (const uid of known29) {
    const e = byUid.get(uid);
    assert(e && e.preview === "offline", `known missing animation ${uid} must now be offline`);
    const r = coverageLedger.records.find((x) => x.uid === uid);
    assert(r && r.finalMode === "offline" && r.media && !r.media.embedded, `${uid}: coverage ledger must record a new external offline media conclusion`);
  }
  return `${coverageLedger.records.length} UIDs · ${JSON.stringify(coverageSummary.dispositions)} · known29=offline`;
});
await check("131 audited animation candidates each have a media-or-blocked conclusion", () => {
  const candidates = JSON.parse(readFileSync(join(GALLERY, "coverage", "candidates-131.json"), "utf8"));
  const dispositions = JSON.parse(readFileSync(join(GALLERY, "coverage", "candidate-dispositions.json"), "utf8"));
  assert(candidates.total === 131 && candidates.uids.length === 131, `candidate snapshot ${candidates.total} != 131`);
  assert(dispositions.summary.total === 131 && dispositions.records.length === 131, `candidate dispositions ${dispositions.summary.total}/${dispositions.records.length} != 131`);
  const byUid = new Map(dispositions.records.map((r) => [r.uid, r]));
  const problems = [];
  const byProject = {};
  for (const uid of candidates.uids) {
    const record = byUid.get(uid);
    if (!record) { problems.push(`${uid}: missing disposition`); continue; }
    const projectId = uid.split(":")[0];
    const stat = (byProject[projectId] ||= { total: 0, newOffline: 0, blocked: 0 });
    stat.total++;
    if (record.outcome === "new-offline") {
      const e = byUid.get(uid);
      const effect = effects.find((x) => x.uid === uid);
      if (!effect || effect.preview !== "offline") problems.push(`${uid}: new-offline but manifest mode is ${effect && effect.preview}`);
      if (!effect || !effect.media || effect.media.embedded || !effect.media.src) problems.push(`${uid}: new-offline must be external media`);
      else if (!existsSync(join(GALLERY, effect.media.src))) problems.push(`${uid}: media file missing ${effect.media.src}`);
      stat.newOffline++;
    } else if (record.outcome === "blocked") {
      if (!record.reason || !record.reason.code || !record.reason.detail) problems.push(`${uid}: blocked without reason`);
      if (!Array.isArray(record.checkedInputs) || record.checkedInputs.length === 0) problems.push(`${uid}: blocked without checkedInputs`);
      if (!record.previewUrl && !record.sourcePath) problems.push(`${uid}: blocked without sourcePath/previewUrl`);
      stat.blocked++;
    } else {
      problems.push(`${uid}: invalid outcome ${record.outcome}`);
    }
    void byUid;
  }
  assert(problems.length === 0, problems.slice(0, 12).join(" | "));
  for (const [project, stat] of Object.entries(dispositions.summary.byProject)) {
    assert(byProject[project] && byProject[project].total === stat.total, `candidate project ${project} count mismatch`);
  }
  assert(dispositions.summary.newOffline === dispositions.records.filter((r) => r.outcome === "new-offline").length, "newOffline summary mismatch");
  assert(dispositions.summary.blocked === dispositions.records.filter((r) => r.outcome === "blocked").length, "blocked summary mismatch");
  return `${dispositions.summary.total} candidates · new-offline ${dispositions.summary.newOffline} / blocked ${dispositions.summary.blocked}`;
});

await check("全部斜俯视卡片：稳定 UID / 自研 / perspective / 横版原版关联（数量由清单推导）", () => {
  assert(OBLIQUE_UIDS.length >= FIRST_BATCH_OBLIQUE_TOTAL, `斜俯视条目 ${OBLIQUE_UIDS.length} 少于首批回归数 ${FIRST_BATCH_OBLIQUE_TOTAL}（3 既有 + 20 空间改编；额外注册条目允许）`);
  for (const sampleId of FIRST_BATCH_NEW_OBLIQUE_SAMPLES) {
    assert(OBLIQUE_UIDS.includes(`code-fx:oblique/${sampleId}`), `首批固定回归条目缺失：code-fx:oblique/${sampleId}`);
  }
  assert(OBLIQUE_UIDS.length >= Object.keys(OBLIQUE_ORIGINALS).length, `斜俯视条目 ${OBLIQUE_UIDS.length} 少于已知三个 UID`);
  // loop 覆盖从「清单 loop 字段 + 注册表 entries」推导：注册表/清单样本一一对应，loop 名单只由数据决定。
  assert(OBLIQUE_LOOP_COVERAGE.missingFromManifest.length === 0, `清单缺少注册表样本：${OBLIQUE_LOOP_COVERAGE.missingFromManifest.join(", ")}`);
  assert(OBLIQUE_LOOP_COVERAGE.missingFromRegistry.length === 0, `注册表缺少清单样本：${OBLIQUE_LOOP_COVERAGE.missingFromRegistry.join(", ")}`);
  assert(OBLIQUE_LOOP_COVERAGE.duplicateUids.length === 0, `清单出现重复斜俯视 UID：${OBLIQUE_LOOP_COVERAGE.duplicateUids.join(", ")}`);
  assert(OBLIQUE_LOOP_SAMPLE_IDS.length > 0, "清单未推导出任何循环斜俯视样本（loop 标记可能没有从样板贯通到画廊）");
  assert(OBLIQUE_LOOP_UIDS.length === OBLIQUE_LOOP_SAMPLE_IDS.length, `推导循环 UID ${OBLIQUE_LOOP_UIDS.length} != 推导循环样本 ${OBLIQUE_LOOP_SAMPLE_IDS.length}`);
  for (const sampleId of OBLIQUE_LOOP_SAMPLE_IDS) {
    const uid = `code-fx:oblique/${sampleId}`;
    assert(byUid.get(uid) && byUid.get(uid).loop === true, `${uid}: 推导循环样本在清单中不是 loop===true`);
  }
  for (const uid of OBLIQUE_UIDS) {
    const e = byUid.get(uid);
    assert(e, `missing oblique entry ${uid}`);
    assert(e.preview === "live", `${uid}: preview ${e.preview} != live`);
    assert(e.projectId === "code-fx", `${uid}: project ${e.projectId}`);
    assert(e.style === "pixel", `${uid}: style ${e.style} != pixel (perspective is independent from style)`);
    assert(e.perspective === "oblique", `${uid}: perspective ${e.perspective}`);
    assert(e.playback === "oblique", `${uid}: playback ${e.playback}`);
    assert(e.live && e.live.kind === "oblique" && typeof e.live.sampleId === "string", `${uid}: structured live ref missing`);
    assert(e.live.sampleId === uid.split("/")[1], `${uid}: live.sampleId ${e.live.sampleId}`);
    // 当前三个具体 UID 的横版原版关联回归；未来新增样板只要求关联另一条可播放横版条目。
    if (OBLIQUE_ORIGINALS[uid]) {
      assert(e.referenceEffectId === OBLIQUE_ORIGINALS[uid], `${uid}: referenceEffectId ${e.referenceEffectId} != ${OBLIQUE_ORIGINALS[uid]}`);
    }
    const original = byUid.get(e.referenceEffectId);
    assert(original, `${uid}: horizontal original ${e.referenceEffectId} missing from gallery`);
    assert(original.uid !== e.uid, `${uid}: horizontal original must not be itself`);
    assert(!original.perspective, `${uid}: horizontal original ${original.uid} must be a horizontal entry`);
    assert(["live", "offline", "reuse"].includes(original.preview), `${uid}: horizontal original ${original.uid} is not playable (${original.preview})`);
    assert(e.duration > 0 && Array.isArray(e.size) && e.size.length === 2, `${uid}: invalid duration/size`);
    assert(typeof e.sourcePath === "string" && e.sourcePath.startsWith("work/oblique/samples/fx/"), `${uid}: sourcePath ${e.sourcePath}`);
    assert(e.capabilities && e.capabilities.seed === true && e.capabilities.palette === false, `${uid}: capabilities must be seed-only`);
  }
  assert(manifest.perspectives && manifest.perspectives.length === 1, `manifest.perspectives ${JSON.stringify(manifest.perspectives)}`);
  const perspective = manifest.perspectives.find((item) => item.id === "oblique");
  assert(perspective && perspective.label === "斜俯视", `manifest oblique perspective ${JSON.stringify(manifest.perspectives[0])}`);
  assert(perspective.count === OBLIQUE_UIDS.length, `manifest oblique count ${perspective.count} != 清单 ${OBLIQUE_UIDS.length}`);
  assert(manifest.counts.perspectives.oblique === OBLIQUE_UIDS.length, `manifest counts.perspectives.oblique ${manifest.counts.perspectives.oblique} != ${OBLIQUE_UIDS.length}`);
  assert(manifest.inputs.oblique, "manifest.inputs.oblique missing");
  assert(manifest.inputs.oblique.registry === "gallery/sources/oblique.mjs", `inputs.oblique.registry ${manifest.inputs.oblique.registry}`);
  assert(manifest.inputs.oblique.samples === "work/oblique/samples/index.mjs", `inputs.oblique.samples ${manifest.inputs.oblique.samples}`);
  assert(manifest.inputs.oblique.scene === "work/oblique/scene/index.mjs", `inputs.oblique.scene ${manifest.inputs.oblique.scene}`);
  assert(manifest.inputs.oblique.entries === obliqueRegistry.entries.length, `inputs.oblique.entries ${manifest.inputs.oblique.entries} != 注册表 ${obliqueRegistry.entries.length}`);
  assert(OBLIQUE_UIDS.every((uid) => manifest.counts.additions.uids.includes(uid)), `counts.additions 缺少斜俯视 UID: ${JSON.stringify(manifest.counts.additions)}`);
  return `${OBLIQUE_UIDS.length} oblique entries（registry ${obliqueRegistry.entries.length}，首批回归 ${FIRST_BATCH_OBLIQUE_TOTAL}）· originals kept · perspective=oblique`;
});

await check("首批斜俯视循环回归：固定 10 个循环样板名是数据推导集合的子集（与数据推导分开锁定）", () => {
  const derived = [...OBLIQUE_LOOP_SAMPLE_IDS].sort();
  const fixed = [...FIRST_BATCH_LOOP_SAMPLES].sort();
  assert(FIRST_BATCH_LOOP_SAMPLES.length === 10, `首批固定回归名单 ${FIRST_BATCH_LOOP_SAMPLES.length} != 10`);
  assert(derived.length >= FIRST_BATCH_LOOP_SAMPLES.length, `推导循环样本 ${derived.length} 少于首批回归 ${FIRST_BATCH_LOOP_SAMPLES.length}`);
  assert(
    fixed.every((sampleId) => derived.includes(sampleId)),
    `数据推导缺少首批固定循环样板：${fixed.filter((sampleId) => !derived.includes(sampleId)).join(", ")}`,
  );
  return `10 个首批循环样板全部包含在推导集合中（推导来源 perspective=oblique && loop===true，额外循环条目允许）`;
});

await check("斜俯视循环扩容证明：新循环夹具无需改固定名单即被推导并通过真实场景宿主接缝/连续性检查", async () => {
  const support = await import(pathToFileURL(join(ROOT, "work", "oblique", "samples", "test", "scene-support.mjs")).href);
  const fixture = await import(pathToFileURL(join(ROOT, "work", "oblique", "samples", "test", "fixtures", "loop-fixture.mjs")).href);
  assert(fixture.id === "loop-fixture" && fixture.loop === true, `扩容夹具 ${fixture.id} loop=${fixture.loop}，应为 loop-fixture/true`);
  assert(Number.isFinite(fixture.duration) && fixture.duration > 0, `扩容夹具 duration ${fixture.duration} 非法`);
  const fixtureUid = obliqueRegistry.obliqueUid(fixture.id);
  assert(fixtureUid === "code-fx:oblique/loop-fixture", `扩容夹具 UID ${fixtureUid} 不符合注册表 UID_PREFIX`);
  // 模拟未来批次：样板 + 注册表 entry + 构建出的清单记录一起扩容，推导必须自动把它算成额外循环样本；
  // 整个过程不触碰任何固定首批名单。
  const fixtureEntry = { sampleId: fixture.id, category: "test", tags: ["oblique", "loop"], aliases: ["斜俯视"] };
  const fixtureEffect = { uid: fixtureUid, perspective: "oblique", loop: fixture.loop === true, duration: fixture.duration };
  const expanded = deriveObliqueLoopCoverage({
    entries: [...obliqueRegistry.entries, fixtureEntry],
    effectList: [...effects, fixtureEffect],
  });
  assert(expanded.registrySampleIds.includes(fixture.id), `扩容后注册表样本缺少夹具：${expanded.registrySampleIds.join(", ")}`);
  assert(expanded.loopSampleIds.includes(fixture.id), `扩容推导未把夹具当循环样本：${JSON.stringify(expanded.loopSampleIds)}`);
  assert(
    expanded.loopSampleIds.length === OBLIQUE_LOOP_SAMPLE_IDS.length + 1,
    `扩容后循环样本 ${expanded.loopSampleIds.length} != 原 ${OBLIQUE_LOOP_SAMPLE_IDS.length} + 夹具`,
  );
  assert(
    expanded.loopSampleIds.every((sampleId) => OBLIQUE_LOOP_SAMPLE_IDS.includes(sampleId) || sampleId === fixture.id),
    `扩容推导出现意料之外的循环样本：${expanded.loopSampleIds.filter((id) => !OBLIQUE_LOOP_SAMPLE_IDS.includes(id) && id !== fixture.id).join(", ")}`,
  );
  assert(
    expanded.missingFromManifest.length === 0 && expanded.missingFromRegistry.length === 0 && expanded.duplicateUids.length === 0,
    `扩容推导出现注册表/清单漂移：${JSON.stringify({ missingFromManifest: expanded.missingFromManifest, missingFromRegistry: expanded.missingFromRegistry, duplicateUids: expanded.duplicateUids })}`,
  );

  // 同一套「循环接缝 / 连续驱动」检查跑在夹具上：真实场景宿主（work/oblique/scene）+ fake-ctx 记录绘制，
  // 只画样板自己的项（effect-only），与批次循环验收的判定口径一致。
  const host = support.createSceneHost();
  const project = (point) => host.api.project(point);
  const effectTrace = (sample, t) => {
    const plan = host.plan(sample, t, { seed: sample.defaultSeed });
    const ctx = support.createFakeCtx({ width: support.DESIGN.width, height: support.DESIGN.height });
    for (const entry of plan.ground) entry.draw(ctx, project);
    for (const entry of plan.entries) if (entry.kind === "world") entry.draw(ctx, project);
    for (const entry of plan.screen) entry.draw(ctx, project);
    const calls = ctx.calls;
    return { plan, hash: support.hashCalls(calls), fills: calls.filter((call) => call.op === "fillRect"), pixels: support.paintedPixels(calls) };
  };
  const duration = fixture.duration;
  const seamTimes = [0, 0.13, 0.37, duration * 0.5, duration * 0.83, duration - 0.001];
  const seamFailures = [];
  for (const t of seamTimes) {
    const h0 = effectTrace(fixture, t).hash;
    const h1 = effectTrace(fixture, t + duration).hash;
    const h2 = effectTrace(fixture, t + 2 * duration).hash;
    if (!(h0 === h1 && h1 === h2)) seamFailures.push(`${t.toFixed(3)} (${h0}/${h1}/${h2})`);
  }
  assert(seamFailures.length === 0, `夹具同相位 effect-only 哈希跨两个周期不一致：${seamFailures.join(" | ")}`);
  // 边界相邻帧非空且在动：接缝前/后各取两帧，全部有特效像素，且相邻哈希都不同；跨 seam 的同相位帧一致。
  const probes = [
    ["duration-0.08", duration - 0.08],
    ["duration-0.04", duration - 0.04],
    ["duration+0.04", duration + 0.04],
    ["duration+0.08", duration + 0.08],
    ["phase+0.04", 0.04],
  ];
  const boundary = probes.map(([label, t]) => ({ label, t, ...effectTrace(fixture, t) }));
  for (const frame of boundary) {
    assert(frame.fills.length > 0 && frame.pixels > 0, `夹具 ${frame.label} 帧为空（${frame.fills.length} fills / ${frame.pixels} px）`);
    assert(frame.plan.items.all.length > 0, `夹具 ${frame.label} 帧没有样板绘制项`);
  }
  assert(boundary[0].hash !== boundary[1].hash, "夹具接缝前相邻帧没有移动（effect-only 哈希相同）");
  assert(boundary[1].hash !== boundary[2].hash, "夹具跨过周期边界后画面冻结（接缝两侧相邻帧哈希相同）");
  assert(boundary[2].hash !== boundary[3].hash, "夹具接缝后相邻帧没有移动（effect-only 哈希相同）");
  assert(boundary[2].hash === boundary[4].hash, "夹具 t=duration+0.04 与 t=0.04 同相位 effect-only 哈希不一致");
  // 真实宿主确实注册了场景角色：证明夹具是在完整场景（背景+角色+石柱）里被驱动的，而不是孤立画样板项。
  const scenePlan = boundary[1].plan;
  assert(
    scenePlan.actorIds.length >= 2 && scenePlan.entries.some((entry) => entry.kind === "actor") && scenePlan.counts.scene >= 2,
    `夹具帧场景角色缺失：actors=${JSON.stringify(scenePlan.actorIds)} entries=${scenePlan.entries.length}`,
  );
  return `夹具 ${fixture.id} 自动进入循环推导（${expanded.loopSampleIds.length} 条 = 首批 ${OBLIQUE_LOOP_SAMPLE_IDS.length} + 夹具）· 6 相位跨两周期接缝一致 · 边界相邻 5 帧非空且移动`;
});

await check("现有三风格对照与原版卡片保持不变，斜俯视不并入风格变体组", () => {
  assert(manifest.variants.length === 2, `variant groups ${manifest.variants.length} != 2`);
  for (const group of manifest.variants) {
    assert(group.effects.length === 3, `variant group ${group.key} has ${group.effects.length} panels, expected the original three-style comparison`);
    const styles = group.effects.map((uid) => byUid.get(uid) && byUid.get(uid).style);
    assert(styles.includes("pixel") && styles.includes("cartoon") && styles.includes("realistic"), `variant group ${group.key} styles ${styles}`);
    assert(!group.effects.some((uid) => byUid.get(uid) && byUid.get(uid).perspective), `variant group ${group.key} must keep the style axis only (no perspective entries)`);
  }
  for (const uid of ["pixelfx:holy/heal-aoe", "pixelfx:moves/fireball-throw", "code-fx:melee/afterimage-recall"]) {
    const original = byUid.get(uid);
    assert(original && original.preview === "live", `original card ${uid} disappeared or is not live`);
  }
  for (const uid of OBLIQUE_UIDS) {
    assert(!manifest.variants.some((group) => group.effects.includes(uid)), `${uid} leaked into a style variant group`);
  }
  return "2 groups × 3 styles · 3 original cards live · oblique stays on the perspective axis";
});

await check("交付覆盖门禁：源文件/注册表/播放器引用/清单全覆盖，且故意漏注册会失败", async () => {
  const { discoverEffectSources, validateEffectCoverage } = await import(pathToFileURL(join(GALLERY, "lib", "effect-coverage.mjs")).href);
  const registry = await import(pathToFileURL(join(GALLERY, "sources", "oblique.mjs")).href);
  const discovery = discoverEffectSources({ root: ROOT });
  assert(discovery.errors.length === 0, "source discovery errors: " + JSON.stringify(discovery.errors));
  const kinds = {};
  for (const source of discovery.sources) kinds[source.kind] = (kinds[source.kind] || 0) + 1;
  assert(kinds.pixel >= 7 && kinds.cartoon >= 2 && kinds.realistic >= 2, `source coverage ${JSON.stringify(kinds)}`);
  assert(kinds.oblique === registry.entries.length, `oblique source coverage ${kinds.oblique} != registry ${registry.entries.length}`);
  assert(discovery.exclusions.length === 1 && discovery.exclusions[0].sourcePath === "style/canvas2d/effects/ember-slash.js", `research-only exclusions ${JSON.stringify(discovery.exclusions)}`);
  const base = {
    sources: discovery.sources,
    registry: { path: registry.REGISTRY_PATH, entries: registry.entries },
    effects,
    manifestEffects: effects,
    discoveryErrors: discovery.errors,
    exclusions: discovery.exclusions,
    root: ROOT,
  };
  const result = validateEffectCoverage(base);
  assert(result.errors.length === 0, "delivery gate on published manifest: " + result.errors.slice(0, 6).map((item) => item.code + ": " + item.message).join(" | "));
  assert(result.expected.length === discovery.sources.length, `expected ${result.expected.length} delivered effects != sources ${discovery.sources.length}`);
  // 故意漏登记：删掉一条斜俯视条目，门禁必须失败。
  const missing = validateEffectCoverage({ ...base, effects: effects.filter((e) => e.uid !== OBLIQUE_UIDS[0]), manifestEffects: null });
  assert(missing.errors.some((item) => item.code === "missing-registration"), "gate did not reject a missing oblique registration");
  // 重复 UID：同一连接键出现两次，门禁必须失败。
  const duplicate = validateEffectCoverage({ ...base, effects: [...effects, { ...effects.find((e) => e.uid === OBLIQUE_UIDS[1]) }], manifestEffects: null });
  assert(duplicate.errors.some((item) => item.code === "duplicate-uid"), "gate did not reject a duplicate UID");
  // 没有有效可播资产：降级为 index 后门禁必须失败。
  const unplayable = validateEffectCoverage({
    ...base,
    effects: effects.map((e) => (e.uid === OBLIQUE_UIDS[2] ? { ...e, preview: "index", live: undefined } : e)),
    manifestEffects: null,
  });
  assert(unplayable.errors.some((item) => item.code === "missing-playable-asset"), "gate did not reject an unplayable oblique entry");
  // 测试入口：独立门禁测试包含全部「故意失败」用例，必须整体通过。
  const output = execFileSync(process.execPath, [join(GALLERY, "test", "effect-coverage.test.mjs")], { cwd: ROOT, encoding: "utf8", timeout: 180000 });
  assert(/\[effect-coverage\] ok \d+\/\d+ checks/.test(output), "standalone delivery gate test failed:\n" + output.slice(-400));
  return `${result.expected.length} sources · gate ok · deliberate-missing/duplicate/unplayable rejected · ${output.trim().split(/\r?\n/).pop()}`;
});

await check("离线媒体构建回归：真实两帧图集可构建并在浏览器换帧，坏图集/内嵌损坏被拦截", () => {
  const output = execFileSync(process.execPath, [join(GALLERY, "test", "offline-media.test.mjs")], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 300000,
    env: { ...process.env },
  });
  assert(/\[offline-media\] ok \d+ checks/.test(output), "offline media build regression failed:\n" + output.slice(-800));
  return output.trim().split(/\r?\n/).pop();
});

  await check("IDs and connection keys are unique", () => {
  const ids = new Set();
  const uids = new Set();
  for (const e of effects) {
    assert(e.id && e.uid, `effect without id/uid: ${JSON.stringify(e)}`);
    assert(!ids.has(e.id), `duplicate display id: ${e.id}`);
    assert(!uids.has(e.uid), `duplicate connection key: ${e.uid}`);
    assert(e.uid.startsWith(e.projectId + ":"), `uid ${e.uid} does not start with project ${e.projectId}`);
    ids.add(e.id);
    uids.add(e.uid);
  }
  return `${ids.size} unique ids`;
});
await check("live effects carry complete playback metadata", () => {
  for (const e of liveEffects) {
    assert(e.duration > 0, `live ${e.id}: duration`);
    assert(Array.isArray(e.size) && e.size.length === 2, `live ${e.id}: size`);
    assert(Array.isArray(e.origin) && e.origin.length === 2, `live ${e.id}: origin`);
    assert(e.playback, `live ${e.id}: runtime ref (manifest playback)`);
    assert(e.capabilities && typeof e.capabilities.seed === "boolean", `live ${e.id}: capabilities`);
  }
  return `${liveEffects.length} playable entries`;
});
await check("legacy pixelfx baseline is preserved while new effects grow the scan", () => {
  assert(!baselineError, `cannot read ${BASELINE_COMMIT}:gallery/manifest.json（需要完整 git 历史）: ${baselineError && baselineError.message}`);
  assert(Array.isArray(baselineManifest.effects) && baselineManifest.effects.length === 247, "baseline manifest must contain 247 effects");
  const upstream = effects.filter((e) => e.projectId === "pixelfx");
  // pixelfx scan = our fx/** entries only; the oblique samples are also code-fx but play through the
  // oblique scene player, so they must not inflate the pixelfx scan count.
  const scannedOurs = effects.filter((e) => e.projectId === "code-fx" && (e.form === "simulated" || e.form === "pure") && e.playback === "pixelfx");
  assert(manifest.counts.baseline && manifest.counts.baseline.effects === 247, "manifest.counts.baseline.effects must be 247");
  assert(upstream.length === manifest.inputs.pixelfx.upstream, `pixelfx cards ${upstream.length} != inputs ${manifest.inputs.pixelfx.upstream}`);
  // The scan reports what is actually on disk; three legacy self effects are not a hard-coded limit any more.
  assert(scannedOurs.length === manifest.inputs.pixelfx.ours, `our scanned effects ${scannedOurs.length} != inputs ${manifest.inputs.pixelfx.ours}`);
  assert(upstream.length + scannedOurs.length === manifest.inputs.pixelfx.effects, "pixelfx scan split");
  assert(scannedOurs.length >= LEGACY_SELF_IDS.length, "the three legacy self effects must still be scanned");
  assert(manifest.inputs.pixelfx.upstreamDelta === upstream.length - 244, "upstream delta must track the real scan");
  // Every one of the 247 pre-multi-source IDs must still be locatable (legacy self effects keep their old id).
  const currentById = new Map(effects.map((e) => [e.id, e]));
  const missing = [];
  for (const old of baselineManifest.effects) {
    const current = currentById.get(old.id);
    if (!current) missing.push(old.id);
    else if ((old.source === "ours") !== (current.projectId === "code-fx")) missing.push(old.id + " (project changed)");
  }
  assert(missing.length === 0, "legacy ids missing: " + missing.slice(0, 8).join(", ") + (missing.length > 8 ? ` … +${missing.length - 8}` : ""));
  // Identity of the three legacy self-made effects, independent of the total scan count.
  for (const legacyId of LEGACY_SELF_IDS) {
    const e = byUid.get("code-fx:" + legacyId);
    assert(e, `missing legacy self effect ${legacyId}`);
    assert(e.id === legacyId, `legacy self effect id changed: ${legacyId}`);
  }
  // When the pixel-effects branch is integrated the scan has 7 ours; those extra entries must be exactly the
  // four approved additions and each must stay locatable by its legacy id.
  const newPresent = NEW_PIXEL_IDS.filter((id) => byUid.has("code-fx:" + id));
  if (scannedOurs.length > LEGACY_SELF_IDS.length) {
    assert(newPresent.length === NEW_PIXEL_IDS.length, `scan has ${scannedOurs.length} ours but only ${newPresent.length}/4 approved new pixel effects found`);
  }
  return `baseline 247/247 · upstream ${upstream.length} (+${manifest.inputs.pixelfx.upstreamDelta}) · ours ${scannedOurs.length}${newPresent.length ? `（含 ${newPresent.length} 个新增像素特效）` : ""}`;
});
await check("legacy manifest fields stay machine-readable-compatible (form/tags/playback metadata)", () => {
  assert(!baselineError, `cannot read ${BASELINE_COMMIT}:gallery/manifest.json: ${baselineError && baselineError.message}`);
  const currentById = new Map(effects.map((e) => [e.id, e]));
  const normalize = (e) => ({
    name: e.name,
    desc: e.desc ?? "",
    cat: e.cat,
    tags: e.tags,
    // Pre-multi-source manifest used "simulated"/"pure"; that enum is part of the public contract.
    form: e.form,
    loop: !!e.loop,
    act: !!e.act,
    actor: !!e.actor,
    size: e.size,
    origin: e.origin,
    duration: e.duration,
    fps: e.fps,
    source: e.source,
    lines: e.lines,
  });
  const diffs = [];
  for (const old of baselineManifest.effects) {
    const current = currentById.get(old.id);
    assert(current, `legacy effect disappeared from manifest: ${old.id}`);
    const a = JSON.stringify(normalize(old));
    const b = JSON.stringify(normalize(current));
    if (a !== b) {
      const oa = JSON.parse(a);
      const ob = JSON.parse(b);
      diffs.push({ id: old.id, keys: Object.keys(oa).filter((k) => JSON.stringify(oa[k]) !== JSON.stringify(ob[k])), old: oa, current: ob });
    }
    if (old.source === "ours" || old.source === "upstream") {
      assert(old.form === "simulated" || old.form === "pure", `legacy form enum changed: ${old.id} = ${old.form}`);
    }
    assert(Array.isArray(current.tags), `${old.id}: tags must be an array`);
    for (const tag of current.tags) {
      assert(!/^(cat|style|preview|project|project-name|src|form|loop|feat|fixture):/.test(tag), `${old.id}: internal filter tag leaked into manifest tags: ${tag}`);
    }
  }
  assert(diffs.length === 0, "legacy manifest field drift:\n" + JSON.stringify(diffs.slice(0, 5), null, 1));
  const oldSim = baselineManifest.effects.filter((e) => e.form === "simulated").length;
  const oldPure = baselineManifest.effects.filter((e) => e.form === "pure").length;
  return `247/247 identical fields（${oldSim} simulated / ${oldPure} pure；tags 顺序与内容一致，无内部筛选标签泄漏）`;
});
await check("Jeff FX exposes all 31 approved presets as live entries", () => {
  const jeff = effects.filter((e) => e.projectId === "jeff-fx-forge");
  assert(jeff.length === 31, `expected 31 Jeff FX entries, found ${jeff.length}`);
  assert(jeff.every((e) => e.preview === "live"), "every Jeff FX preset must be live");
  assert(manifest.inputs.sources["jeff-fx-forge"].entries === 31, "manifest Jeff FX entry count");
  const samples = ["flying_dragon", "taiji_formation", "grenade_frost", "firework_willow"];
  for (const id of samples) assert(byUid.has("jeff-fx-forge:" + id), `missing Jeff FX sample ${id}`);
  return `${jeff.length} presets`;
});
await check("same-skill pixel/cartoon/realistic variants are linked", () => {
  const expected = {
    "pixelfx:lightning/lightning-strike": ["pixelfx:lightning/lightning-strike", "code-fx:canvas2d:lightning-strike", "code-fx:webgl2:lightning-strike"],
    "pixelfx:moves/fireball-throw": ["pixelfx:moves/fireball-throw", "code-fx:canvas2d:fireball-throw", "code-fx:webgl2:fireball-throw"],
  };
  for (const [key, uids] of Object.entries(expected)) {
    const group = manifest.variants.find((g) => g.key === key);
    assert(group, `variant group missing: ${key}`);
    for (const u of uids) assert(group.effects.includes(u), `variant group ${key} missing ${u}`);
    const styles = uids.map((u) => byUid.get(u).style);
    assert(styles.includes("pixel") && styles.includes("cartoon") && styles.includes("realistic"), `styles of ${key}: ${styles}`);
  }
  assert(manifest.variants.every((g) => g.anchors && Array.isArray(g.anchors)), "variant groups must expose shared anchors");
  return `${manifest.variants.length} groups`;
});
await check("catalogue covers every delivered source effect and every effect has a source/licence", () => {
  const catalogPath = join(ROOT, manifest.inputs.catalog.path);
  assert(existsSync(catalogPath), `catalogue file missing: ${catalogPath}`);
  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const catalogKeys = new Set();
  for (const p of catalog.projects) for (const e of p.effects) catalogKeys.add(p.id + ":" + e.id);
  for (const key of catalogKeys) assert(byUid.has(key), `catalog effect not reachable in gallery: ${key}`);
  assert(manifest.coverage.total === catalogKeys.size, `coverage.total ${manifest.coverage.total} != catalogue ${catalogKeys.size}`);
  for (const e of effects) {
    if (e.projectId === "code-fx") continue; // our own MIT project
    assert(e.projectId, "missing projectId");
    const project = manifest.sources.find((s) => s.id === e.projectId);
    assert(project, `unknown project ${e.projectId}`);
    assert(project.repo, `project ${e.projectId} missing repo`);
    // A catalogue may leave the licence unverified (reason/evidence explains why); the UI must then show it
    // honestly instead of claiming a licence. Anything else must carry a licence id or evidence.
    assert(
      project.license || project.licenseEvidence || project.reason,
      `project ${e.projectId} missing licence and licence evidence/reason`
    );
    if (e.preview === "link" || e.preview === "index") assert(e.sourcePath || e.previewUrl, `${e.id}: link/index needs sourcePath or previewUrl`);
  }
  return `${catalogKeys.size} catalogue effects covered · ${manifest.coverage.offline} offline / ${manifest.coverage.link} link / ${manifest.coverage.index} index`;
});
await check("published animation media exists, matches offline entries and stays lazy-loadable", () => {
  const mediaIndexFiles = readdirSync(join(GALLERY, "sources")).filter((f) => /^media-.*\.json$/.test(f)).sort();
  assert(mediaIndexFiles.length >= 4, `expected several media indexes, found ${mediaIndexFiles.length}`);
  const sourceStats = {};
  const indexedUids = new Set();
  const embeddedUids = new Set(effects.filter((e) => e.media && e.media.embedded).map((e) => e.uid));
  assert(embeddedUids.size === 8, `expected the original 8 embedded Codex previews, got ${embeddedUids.size}`);
  let embeddedSkipped = 0;
  let assetCount = 0;
  let frameCount = 0;
  let totalBytes = 0;
  let maxAsset = { bytes: 0, file: null };
  for (const file of mediaIndexFiles) {
    const indexPath = join(GALLERY, "sources", file);
    const idx = JSON.parse(readFileSync(indexPath, "utf8"));
    assert(idx.projectId && idx.project && idx.project.commit, `${file}: projectId/project.commit missing`);
    assert(idx.project.licenseText && idx.project.licenseText.length > 100, `${file}: full licence text missing`);
    assert(Array.isArray(idx.assets) && idx.assets.length > 0, `${file}: no assets`);
    const stat = (sourceStats[idx.projectId] ||= { assets: 0, frames: 0, bytes: 0 });
    if (idx.projectId === "canvas-confetti") {
      assert(Array.isArray(idx.project.iconCredits) && idx.project.iconCredits.length === 3, "Canvas Confetti paths icons need three Noun Project credits");
      for (const icon of idx.project.iconCredits) {
        assert(icon.creator && icon.sourceUrl && icon.license === "CC BY 3.0" && icon.licenseUrl, `incomplete icon credit: ${JSON.stringify(icon)}`);
      }
      const pathsAsset = idx.assets.find((a) => a.sourceId === "paths");
      assert(pathsAsset && Array.isArray(pathsAsset.shapeCredits) && pathsAsset.shapeCredits.length === 3, "paths asset must carry shape credits");
    }
    for (const a of idx.assets) {
      if (embeddedUids.has(a.uid)) { embeddedSkipped++; continue; }
      const abs = join(ROOT, a.file);
      assert(existsSync(abs), `${idx.projectId}: missing media file ${a.file}`);
      const buf = readFileSync(abs);
      assert(buf.length > 100 && buf.readUInt32BE(16) === a.frames * a.width && buf.readUInt32BE(20) === a.height, `${idx.projectId}:${a.sourceId}: PNG must be ${a.frames * a.width}×${a.height}`);
      assert(Array.isArray(a.frameHashes) && a.frameHashes.length === a.frames, `${idx.projectId}:${a.sourceId}: frameHashes length must equal frames`);
      assert(new Set(a.frameHashes).size >= 2, `${idx.projectId}:${a.sourceId}: at least two distinct animation frames required`);
      const e = byUid.get(a.uid);
      assert(e, `${idx.projectId}:${a.sourceId}: media UID not in manifest`);
      assert(e.preview === "offline", `${a.uid}: media-backed entry must be offline (got ${e.preview})`);
      assert(e.media && e.media.src === a.file.replace(/^gallery\//, ""), `${a.uid}: manifest media src ${e.media && e.media.src} != ${a.file}`);
      indexedUids.add(a.uid);
      stat.assets++;
      stat.frames += a.frames;
      stat.bytes += buf.length;
      assetCount++;
      frameCount += a.frames;
      totalBytes += buf.length;
      if (buf.length > maxAsset.bytes) maxAsset = { bytes: buf.length, file: a.file };
    }
  }
  assert(indexedUids.size + embeddedUids.size === manifest.counts.offline, `media-backed ${indexedUids.size} + embedded ${embeddedUids.size} != offline ${manifest.counts.offline}`);
  const html = readFileSync(INDEX, "utf8");
  for (const credit of ["Generated UV-sphere", "Generated water texture", "Generated browser-icon", "Lee Perry-Smith", "Saepul Nahwan"]) {
    assert(html.includes(credit), `published HTML licence area must show third-party credit: ${credit}`);
  }
  const embeddedUrls = (html.match(/data:image\/png;base64,/g) || []).length;
  assert(embeddedUrls === 8, `single HTML must embed exactly the 8 original Codex previews, found ${embeddedUrls}`);
  assert(!readFileSync(MANIFEST_PATH, "utf8").includes("data:image/png;base64"), "manifest must not duplicate embedded preview payloads");
  // Single-file gallery budget: the 1,751-effect baseline build was ~6 MB; the full oblique expansion adds 198
  // realtime sample modules (~200–600 lines each) + the 221-card detail players, so allow 12 MB while still
  // proving the gallery stays a single offline file (offline media frames are external/packaged, not inlined).
  assert(html.length < 12 * 1024 * 1024, `single HTML unexpectedly large after media externalisation: ${html.length}`);
  return {
    externalAssets: assetCount,
    embeddedAssets: embeddedUids.size,
    embeddedSkippedFromIndex: embeddedSkipped,
    frames: frameCount,
    mb: +(totalBytes / 1024 / 1024).toFixed(2),
    maxAsset: maxAsset.file + " " + (maxAsset.bytes / 1024).toFixed(1) + " KB",
    sources: sourceStats,
  };
});

// Node-only mode: every Node-side manifest/loop/fixture check above has run; stop before launching Chrome.
// Useful on machines without a browser or when the committed gallery/index.html predates a player change
// (the browser section needs the rebuilt artifact).
if (process.argv.includes("--node-only")) {
  const passed = results.filter((r) => r.ok).length;
  writeFileSync(join(OUT, "results-node-only.json"), JSON.stringify({ ok: failures.length === 0, passed, failed: failures.length, failures, results }, null, 1) + "\n");
  console.log(`\n[gallery-test] Node-only ${failures.length === 0 ? "PASS" : "FAIL"} (${passed}/${results.length}) · browser section skipped · evidence: ${OUT}`);
  if (failures.length) {
    console.error("[gallery-test] failures:\n  - " + failures.join("\n  - "));
    process.exit(1);
  }
  process.exit(0);
}

// ---------------------------------------------------------------------------
// headless Chrome via CDP
// ---------------------------------------------------------------------------
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  join(process.env.LOCALAPPDATA || "", "Google/Chrome/Application/chrome.exe"),
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);
const chrome = CHROME_CANDIDATES.find((f) => existsSync(f));
if (!chrome) {
  console.error("[gallery-test] Chrome/Chromium not found; set CHROME_PATH and rerun");
  process.exit(2);
}

function launchChrome(port) {
  const profile = mkdtempSync(join(tmpdir(), "codefx-gallery-test-"));
  const proc = spawn(
    chrome,
    [
      "--headless=new",
      "--remote-debugging-port=" + port,
      "--user-data-dir=" + profile,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--disable-extensions",
      "--metrics-recording-only",
      "--mute-audio",
      "--hide-scrollbars",
      "--window-size=1680,1200",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "about:blank",
    ],
    { stdio: "ignore" }
  );
  return { proc, profile };
}

async function waitForCdp(port, timeout = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return await res.json();
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error(`headless Chrome CDP did not start on port ${port}`);
}

async function connect(port) {
  const version = await waitForCdp(port);
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  const pending = new Map();
  const events = [];
  const errors = [];
  let seq = 0;
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.method + ": " + JSON.stringify(msg.error))) : resolve(msg.result);
      return;
    }
    if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params.exceptionDetails || {};
      const desc = (d.exception && (d.exception.description || d.exception.value)) || d.text || "unknown exception";
      errors.push("exception: " + String(desc).slice(0, 1600) + (d.url ? " @ " + d.url + ":" + d.lineNumber + ":" + d.columnNumber : ""));
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") errors.push("console.error: " + JSON.stringify(msg.params.args).slice(0, 500));
    if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") errors.push("log: " + msg.params.entry.text.slice(0, 300));
    events.push(msg);
  });
  await new Promise((res, rej) => {
    ws.addEventListener("open", res);
    ws.addEventListener("error", rej);
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  return { ws, send, events, errors };
}

async function openPage(cdp, url, { initScript, viewport = { width: 1680, height: 1400 } } = {}) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const s = sessionId;
  await cdp.send("Page.enable", {}, s);
  await cdp.send("Runtime.enable", {}, s);
  await cdp.send("Log.enable", {}, s);
  await cdp.send("Network.enable", {}, s);
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true }, s);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: viewport.width <= 560 }, s);
  if (initScript) await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: initScript }, s);
  await cdp.send("Page.navigate", { url }, s);
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    const loaded = cdp.events.find((e) => e.method === "Page.loadEventFired" && e.sessionId === s);
    if (loaded) break;
    await sleep(50);
  }
  await sleep(1800);
  const evalJs = async (expression) => {
    const r = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, s);
    if (r.exceptionDetails) throw new Error("evaluate failed: " + JSON.stringify(r.exceptionDetails).slice(0, 500));
    return r.result ? r.result.value : undefined;
  };
  const shot = async (name) => {
    const r = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true }, s);
    writeFileSync(join(OUT, name), Buffer.from(r.data, "base64"));
  };
  const close = async () => { try { await cdp.send("Target.closeTarget", { targetId }); } catch { /* ignore */ } };
  return { targetId, sessionId: s, evalJs, shot, close };
}

function pixelStatsExpr(selector) {
  return `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el || !el.width) return null;
    const ctx = el.getContext('2d');
    const d = ctx.getImageData(0, 0, el.width, el.height).data;
    let opaque = 0, hash = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3]) opaque++;
      hash = (hash * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) >>> 0;
    }
    return { w: el.width, h: el.height, opaque, hash };
  })()`;
}

// Minimal static server used to emulate the GitHub Pages project sub-path
// (http://127.0.0.1:<port>/gallery/index.html) while keeping the checkout local.
function startStaticServer(root, { delayFor = null, delayMs = 0 } = {}) {
  const types = {
    ".html": "text/html; charset=utf-8", ".json": "application/json; charset=utf-8",
    ".js": "text/javascript; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml",
    ".css": "text/css; charset=utf-8", ".woff2": "font/woff2",
  };
  return new Promise((resolvePromise) => {
    const server = createServer((req, res) => {
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname); } catch { res.writeHead(400); res.end(); return; }
      const file = join(root, pathname.replace(/^\/+/, ""));
      if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end("not found"); return; }
      const send = () => {
        res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream", "cache-control": "no-store" });
        createReadStream(file).pipe(res);
      };
      if (delayFor && delayMs > 0 && (Array.isArray(delayFor) ? delayFor.some((p) => pathname.includes(p)) : pathname.includes(delayFor))) setTimeout(send, delayMs);
      else send();
    });
    server.listen(0, "127.0.0.1", () => resolvePromise({ server, port: server.address().port }));
  });
}

// launch / connect
const port = 9400 + Math.floor(Math.random() * 300);
const { proc, profile } = launchChrome(port);
let cdp;
try {
  cdp = await connect(port);
  const fileUrl = pathToFileURL(INDEX).href;
  const page = await openPage(cdp, fileUrl);
  const ev = page.evalJs;
  const errorsBefore = cdp.errors.length;

  // file:// images loaded from a sibling directory taint canvases, so offline media pixels are verified with
  // CDP element-region screenshots (works for file:// and same-origin HTTP alike) rather than getImageData.
  const shotHash = async (targetPage, rect) => {
    const r = await cdp.send(
      "Page.captureScreenshot",
      { format: "png", captureBeyondViewport: true, clip: { x: Math.max(0, rect.x), y: Math.max(0, rect.y), width: Math.max(1, rect.width), height: Math.max(1, rect.height), scale: 1 } },
      targetPage.sessionId
    );
    return createHash("sha256").update(Buffer.from(r.data, "base64")).digest("hex").slice(0, 16);
  };
  const elementRect = async (targetPage, selector) =>
    targetPage.evalJs(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height, visible: r.width > 0 && r.height > 0 }; })()`);

  const poll = async (fn, timeout = 8000, interval = 120) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const value = await fn();
      if (value) return value;
      await sleep(interval);
    }
    return null;
  };
  const cardState = (uid) => ev(`window.__GALLERY__.api.cardState(${JSON.stringify(uid)})`);
  const detailState = () => ev("window.__GALLERY__.api.detailState()");
  const waitCardMedia = (uid) => poll(async () => {
    const s = await cardState(uid);
    return s && s.ready && s.frameIndex !== null ? s : null;
  }, 10000);
  const waitDetailMedia = () => poll(async () => {
    const s = await detailState();
    return s && s.ready && s.frameIndex !== null ? s : null;
  }, 10000);
  const waitFrameChange = async (getState, from, timeout = 6000) => poll(async () => {
    const s = await getState();
    return s && s.frameIndex !== null && s.frameIndex !== from ? s : null;
  }, timeout);

  console.log("[gallery-test] browser checks (file:// offline)");

  await check("page boots with the multi-source dataset and no JS errors", async () => {
    await sleep(1200);
    const info = await ev(`({
      cards: document.querySelectorAll('.card').length,
      total: window.__GALLERY__ ? window.__GALLERY__.data.effects.length : -1,
      errors: window.__GALLERY_ERRORS__ || [],
      title: document.title,
      details: document.querySelector('#detail') !== null,
      compare: document.querySelector('#compare') !== null,
      licenses: document.querySelector('#licenses details') ? document.querySelectorAll('#licenses .notice').length : 0,
    })`);
    assert(info.total === effects.length, `runtime effects ${info.total} != manifest ${effects.length}`);
    assert(info.cards === effects.length, `cards ${info.cards} != ${effects.length}`);
    assert(info.details && info.compare, "detail/compare modals missing");
    assert(info.errors.length === 0, "window.__GALLERY_ERRORS__: " + info.errors.join(" | "));
    const pageErrors = [...cdp.errors.slice(errorsBefore)];
    assert(pageErrors.length === 0, "page errors: " + pageErrors.join(" | "));
    return { cards: info.cards, licenses: info.licenses };
  });

  await check("legacy pixelfx and self-made effects are present and animate", async () => {
    const presence = await ev(`({
      pixelfx: document.querySelectorAll('.card[data-project="pixelfx"]').length,
      ours: document.querySelectorAll('.card[data-project="code-fx"][data-id="impacts/splinter-burst"],.card[data-project="code-fx"][data-id="weather/cinder-drift"],.card[data-project="code-fx"][data-id="moves/thousand-swords"]').length,
      frost: !!document.querySelector('.card[data-id="ice/frost-nova"]'),
    })`);
    assert(presence.frost, "ice/frost-nova card missing");
    assert(presence.ours === 3, "legacy self-made effects missing from the grid");
    await ev(`(() => { const el = document.querySelector('.card[data-id="weather/cinder-drift"]'); el.scrollIntoView({block:'center'}); return true; })()`);
    await sleep(900);
    const a = await ev(`window.__GALLERY__.api.pixelStats(window.__GALLERY__.api.cardFor('code-fx:weather/cinder-drift'))`);
    await sleep(500);
    const b = await ev(`window.__GALLERY__.api.pixelStats(window.__GALLERY__.api.cardFor('code-fx:weather/cinder-drift'))`);
    assert(a && a.opaque > 0, "weather/cinder-drift rendered no opaque pixels");
    assert(a.hash !== b.hash, "weather/cinder-drift did not animate (frame hashes equal)");
    return { pixelfx: presence.pixelfx, animatedHash: a.hash };
  });

  await check("全部斜俯视卡片：视角标签、稳定 UID、真实像素换帧", async () => {
    const evidence = [];
    for (const uid of OBLIQUE_UIDS) {
      const name = uid.split("/")[1];
      await ev(`(() => { const api = window.__GALLERY__.api; api.resetFilters(); api.setSearch(''); api.closeDetail(); const c = api.cardFor(${JSON.stringify(uid)}); c.el.scrollIntoView({ block: 'center' }); return true; })()`);
      const started = await poll(async () => {
        const s = await cardState(uid);
        return s && s.active && s.ready && s.clock > 0.05 ? s : null;
      }, 10000);
      assert(started, `${uid}: oblique card did not start playing`);
      const stats = () => ev(`window.__GALLERY__.api.pixelStats(window.__GALLERY__.api.cardFor(${JSON.stringify(uid)}))`);
      const a = await stats();
      assert(a && a.opaque > 0, `${uid}: oblique card rendered no opaque pixels`);
      assert(a.w === 320 && a.h === 180, `${uid}: oblique card design canvas ${a.w}×${a.h}, expected 320×180`);
      // One-shot cards may wrap to the start on auto-replay, so wait for a pixel change instead of a monotonic clock.
      const changed = await poll(async () => {
        const b = await stats();
        return b && b.hash !== a.hash ? b : null;
      }, 6000);
      assert(changed, `${uid}: oblique card did not change pixels between frames (${a.hash})`);
      const meta = await ev(`(() => {
        const card = document.querySelector('.card[data-uid="' + ${JSON.stringify(uid)} + '"]');
        if (!card) return null;
        const canvas = card.querySelector('canvas');
        return {
          perspective: card.dataset.perspective || null,
          badges: [...card.querySelectorAll('.badge')].map((b) => b.textContent),
          canvas: canvas ? [canvas.width, canvas.height] : null,
          project: card.dataset.project,
          style: card.dataset.style,
        };
      })()`);
      assert(meta, `${uid}: card DOM missing`);
      assert(meta.perspective === "oblique", `${uid}: card data-perspective ${meta.perspective}`);
      assert(meta.badges.includes("斜俯视"), `${uid}: card badges ${JSON.stringify(meta.badges)} missing 斜俯视`);
      assert(meta.project === "code-fx" && meta.style === "pixel", `${uid}: card source/style ${meta.project}/${meta.style}`);
      if (OBLIQUE_EVIDENCE_UIDS.has(uid)) await page.shot(`gallery-oblique-card-${name}.png`);
      // 帧变化取证拆成「特效本体」与「背景角色」：measure(t) 分别给出 effectHash / actorHash / fullHash。
      // 这证明换帧不是背景角色呼吸造成的错觉：特效本体哈希变化，同时背景角色层也在独立变化。
      const telemetry = await ev(`(() => {
        const player = window.__GALLERY__.api.cardFor(${JSON.stringify(uid)}).player;
        if (!player || typeof player.measure !== 'function') return { missing: true };
        const phases = ${JSON.stringify(OBLIQUE_TELEMETRY_PHASES)};
        const duration = player.duration;
        return { frames: phases.map((phase) => player.measure(duration * phase)) };
      })()`);
      assert(!telemetry.missing, `${uid}: oblique card player is missing measure() telemetry (rebuild gallery/index.html)`);
      const effectHashes = telemetry.frames.map((frame) => frame.effectHash);
      const actorHashes = telemetry.frames.map((frame) => frame.actorHash);
      const fullHashes = telemetry.frames.map((frame) => frame.fullHash);
      assert(telemetry.frames.some((frame) => frame.counts.effectItems > 0), `${uid}: telemetry effect body is empty at phases ${JSON.stringify(OBLIQUE_TELEMETRY_PHASES)}`);
      assert(new Set(effectHashes).size > 1, `${uid}: effect body did not change across phases (effectHash ${JSON.stringify(effectHashes)})`);
      assert(new Set(actorHashes).size > 1, `${uid}: background actors did not change across phases (actorHash ${JSON.stringify(actorHashes)})`);
      assert(new Set(fullHashes).size > 1, `${uid}: full frame did not change across phases (fullHash ${JSON.stringify(fullHashes)})`);
      assert(
        telemetry.frames.every((frame) => frame.counts.actors >= 2 && frame.counts.scene >= 2),
        `${uid}: telemetry scene counts look wrong (${JSON.stringify(telemetry.frames.map((frame) => frame.counts))})`,
      );
      evidence.push({ uid, hashA: a.hash, hashB: changed.hash, effectHashes, actorHashes, fullHashes });
    }
    // 离屏停播与资源释放：滚出视口后卡片必须停播并释放播放器，滚回后重新创建并继续换帧。
    const releaseUid = OBLIQUE_UIDS[0];
    await ev(`(() => { const api = window.__GALLERY__.api; const c = api.cardFor(${JSON.stringify(releaseUid)}); c.el.scrollIntoView({ block: 'center' }); })()`);
    await poll(async () => {
      const s = await cardState(releaseUid);
      return s && s.active && s.hasPlayer ? s : null;
    }, 8000);
    await ev("window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })");
    const released = await poll(async () => {
      const s = await cardState(releaseUid);
      return s && !s.active && !s.hasPlayer ? s : null;
    }, 6000);
    assert(released, `${releaseUid}: offscreen oblique card was not stopped/released`);
    await ev(`(() => { const api = window.__GALLERY__.api; api.cardFor(${JSON.stringify(releaseUid)}).el.scrollIntoView({ block: 'center' }); })()`);
    const reacquired = await poll(async () => {
      const s = await cardState(releaseUid);
      return s && s.active && s.hasPlayer ? s : null;
    }, 8000);
    assert(reacquired, `${releaseUid}: oblique card did not restart after scrolling back`);
    await ev("window.scrollTo({ top: 0, behavior: 'instant' })");
    return (
      evidence.map((item) => `${item.uid.split("/")[1]} full ${item.hashA}→${item.hashB} fx:${item.effectHashes.join("/")} actors:${item.actorHashes.join("/")}`).join(" · ") +
      " · offscreen release ok"
    );
  });

  await check("首批新增斜俯视卡：逐条可搜索、详情可播、能打开对应横版原版", async () => {
    const newUids = OBLIQUE_UIDS.filter((uid) => !OBLIQUE_ORIGINALS[uid]);
    assert(newUids.length >= FIRST_BATCH_NEW_OBLIQUE_SAMPLES.length, `新增斜俯视卡 ${newUids.length} 少于首批回归数 ${FIRST_BATCH_NEW_OBLIQUE_SAMPLES.length}（额外注册条目允许）`);
    for (const sampleId of FIRST_BATCH_NEW_OBLIQUE_SAMPLES) {
      assert(newUids.includes(`code-fx:oblique/${sampleId}`), `首批新增卡缺失：code-fx:oblique/${sampleId}`);
    }
    const records = [];
    for (const uid of newUids) {
      const e = byUid.get(uid);
      // 1) 可搜索：按中文名能搜到该卡
      const searched = await ev(`(async () => {
        const api = window.__GALLERY__.api;
        api.resetFilters();
        api.closeDetail();
        api.setSearch(${JSON.stringify(e.name)});
        await new Promise((r) => setTimeout(r, 120));
        const visible = api.visibleCards().map((card) => card.dataset.uid);
        api.setSearch("");
        return visible;
      })()`);
      assert(searched.includes(uid), `${uid}: search by name "${e.name}" does not include the card (${searched.length} hits)`);
      // 2) 详情真实播放
      await ev(`(() => { const api = window.__GALLERY__.api; api.resetFilters(); api.setSearch(''); api.closeDetail(); api.openDetail(${JSON.stringify(uid)}); return true; })()`);
      await sleep(420);
      const detail = await ev(`(() => {
        const el = document.querySelector('#detailCanvas');
        const data = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
        let opaque = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i + 3]) opaque += 1;
        return { state: window.__GALLERY__.api.detailState(), opaque };
      })()`);
      assert(detail.state && detail.state.uid === uid, `${uid}: detail did not open (${detail.state && detail.state.uid})`);
      assert(detail.opaque > 0, `${uid}: detail canvas rendered no opaque pixels`);
      // 3) 能打开对应横版原版
      const link = await ev(`(() => {
        const btn = [...document.querySelectorAll('#detail button')].find((b) => (b.textContent || '').includes('打开横版原版'));
        if (!btn) return { error: 'missing original link button' };
        btn.click();
        return { title: btn.title };
      })()`);
      assert(!link.error, `${uid}: ${link.error}`);
      assert(link.title === e.referenceEffectId, `${uid}: original link target ${link.title} != ${e.referenceEffectId}`);
      await sleep(320);
      const opened = await ev(`window.__GALLERY__.api.detailState()`);
      assert(opened && opened.uid === e.referenceEffectId, `${uid}: clicking the original link opened ${opened && opened.uid}`);
      await ev("window.__GALLERY__.api.closeDetail()");
      records.push(`${uid.split("/")[1]}→${e.referenceEffectId}`);
    }
    return `${records.length} 条新增卡可搜索/可播放/可打开原版 · 例 ${records[0]} · ${records.at(-1)}`;
  });

  await check("斜俯视循环卡：画廊 loop 标记贯通 + 连续跨两次周期边界接缝一致", async () => {
    // loop 名单由清单 loop 字段推导（OBLIQUE_LOOP_UIDS），固定首批名单只做上面的精确集合回归。
    const loopUids = OBLIQUE_LOOP_UIDS;
    assert(loopUids.length === OBLIQUE_LOOP_SAMPLE_IDS.length, `循环斜俯视卡 ${loopUids.length} != 清单推导 ${OBLIQUE_LOOP_SAMPLE_IDS.length}`);
    assert(loopUids.length > 0, "清单没有推导出任何循环斜俯视卡");
    const runtimeLoopUids = await ev(`window.__GALLERY__.data.effects.filter((e) => e.perspective === 'oblique' && e.loop === true).map((e) => e.uid).sort()`);
    assert(
      JSON.stringify(runtimeLoopUids) === JSON.stringify([...loopUids].sort()),
      `浏览器运行时 loop 名单 ${JSON.stringify(runtimeLoopUids)} != 清单推导 ${JSON.stringify([...loopUids].sort())}`,
    );
    const hashCard = `((uid) => {
      const api = window.__GALLERY__.api;
      const card = api.cardFor(uid);
      const canvas = card.el.querySelector('canvas');
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let h = 0;
      for (let i = 0; i < data.length; i += 4) h = (h * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) >>> 0;
      return h;
    })`;
    const evidence = [];
    for (const uid of loopUids) {
      const e = byUid.get(uid);
      await ev(`(() => { const api = window.__GALLERY__.api; api.resetFilters(); api.setSearch(''); api.closeDetail(); api.cardFor(${JSON.stringify(uid)}).el.scrollIntoView({ block: 'center' }); })()`);
      const started = await poll(async () => {
        const s = await cardState(uid);
        return s && s.active && s.ready ? s : null;
      }, 10000);
      assert(started, `${uid}: loop card did not start playing`);
      const badges = await ev(`(() => { const card = document.querySelector('.card[data-uid="' + ${JSON.stringify(uid)} + '"]'); return [...card.querySelectorAll('.badge')].map((b) => b.textContent); })()`);
      assert(badges.includes("循环"), `${uid}: loop card badges ${JSON.stringify(badges)} missing 循环`);
      const h0 = await ev(`(() => { const hash = ${hashCard}; const api = window.__GALLERY__.api; const p = api.cardFor(${JSON.stringify(uid)}).player; p.render(0.25); const a = hash(${JSON.stringify(uid)}); p.render(${e.duration} + 0.25); const b = hash(${JSON.stringify(uid)}); p.render(2 * ${e.duration} + 0.25); const c = hash(${JSON.stringify(uid)}); return { a, b, c }; })()`);
      assert(h0.a === h0.b && h0.b === h0.c, `${uid}: loop seam mismatch across two periods (${h0.a} / ${h0.b} / ${h0.c})`);
      // 遥测层接缝：循环样板 measure() 自动按周期取模，effect-only / 背景角色 / 整帧三层指纹都必须跨周期一致。
      const seamTelemetry = await ev(`(() => {
        const player = window.__GALLERY__.api.cardFor(${JSON.stringify(uid)}).player;
        if (!player || typeof player.measure !== 'function') return { missing: true };
        return { first: player.measure(0.25), second: player.measure(2 * ${e.duration} + 0.25) };
      })()`);
      assert(!seamTelemetry.missing, `${uid}: loop card player is missing measure() telemetry (rebuild gallery/index.html)`);
      assert(seamTelemetry.first.effectHash === seamTelemetry.second.effectHash, `${uid}: effect-only telemetry seam mismatch across two periods (${seamTelemetry.first.effectHash} / ${seamTelemetry.second.effectHash})`);
      assert(seamTelemetry.first.actorHash === seamTelemetry.second.actorHash, `${uid}: background actor telemetry seam mismatch across two periods (${seamTelemetry.first.actorHash} / ${seamTelemetry.second.actorHash})`);
      assert(seamTelemetry.first.fullHash === seamTelemetry.second.fullHash, `${uid}: full-frame telemetry seam mismatch across two periods (${seamTelemetry.first.fullHash} / ${seamTelemetry.second.fullHash})`);
      evidence.push(`${uid.split("/")[1]}@${e.duration}s×2=${h0.a} (fx ${seamTelemetry.first.effectHash})`);
    }
    return `${evidence.length} 条循环卡（清单 loop 推导）跨两次周期边界接缝一致（像素 + effect/actor telemetry）· ${evidence.slice(0, 3).join(" · ")}…`;
  });

  await check("斜俯视视角筛选与来源/风格/类别/搜索组合（期望值由清单推导）", async () => {
    const expected = {
      count: OBLIQUE_UIDS.length,
      pixel: OBLIQUE_ENTRIES.filter((entry) => entry.style === "pixel").length,
      categories: OBLIQUE_CATEGORY_COUNTS,
      nonCategory: NON_OBLIQUE_CATEGORY,
      nonStyle: NON_OBLIQUE_STYLE ? NON_OBLIQUE_STYLE.id : null,
    };
    const r = await ev(`(() => {
      const api = window.__GALLERY__.api;
      const expected = ${JSON.stringify(expected)};
      const click = (chip) => { const b = document.querySelector('.chip[data-chip="' + chip + '"]'); if (!b) return false; b.click(); return true; };
      const visible = () => api.visibleCards().length;
      api.resetFilters(); api.setSearch('');
      const perspectiveGroup = [...document.querySelectorAll('#tags .group')].find((g) => g.querySelector('.glabel') && g.querySelector('.glabel').textContent === '视角');
      const chip = document.querySelector('.chip[data-chip="perspective:oblique"]');
      const hasChip = !!chip;
      const chipText = chip ? chip.textContent : null;
      click('perspective:oblique');
      const oblique = visible();
      const projects = [...new Set(api.visibleCards().map((c) => c.dataset.project))];
      const styles = [...new Set(api.visibleCards().map((c) => c.dataset.style))];
      click('style:pixel');
      const withPixel = visible();
      api.resetFilters(); click('perspective:oblique'); click('src:ours');
      const withOurs = visible();
      const categoryCounts = {};
      for (const cat of Object.keys(expected.categories)) {
        api.resetFilters(); click('perspective:oblique'); click('cat:' + cat);
        categoryCounts[cat] = visible();
      }
      api.resetFilters(); click('perspective:oblique'); click('cat:' + expected.nonCategory);
      const withNonCategory = expected.nonCategory ? visible() : 0;
      api.resetFilters(); api.setSearch('斜俯视');
      const search = visible();
      if (expected.nonStyle) click('style:' + expected.nonStyle);
      const searchOtherStyle = expected.nonStyle ? visible() : 0;
      api.resetFilters(); api.setSearch('');
      return { hasChip, chipText, groupLabel: perspectiveGroup ? perspectiveGroup.querySelector('.glabel').textContent : null, oblique, projects, styles, withPixel, withOurs, categoryCounts, withNonCategory, search, searchOtherStyle };
    })()`);
    assert(r.hasChip, "missing perspective filter chip perspective:oblique");
    assert(r.groupLabel === "视角", `perspective filter group label ${r.groupLabel}`);
    assert(r.chipText && /斜俯视/.test(r.chipText) && new RegExp(String(expected.count)).test(r.chipText), `perspective chip text ${r.chipText}（应含数量 ${expected.count}）`);
    assert(r.oblique === expected.count, `perspective:oblique shows ${r.oblique}, expected ${expected.count}`);
    assert(JSON.stringify(r.projects) === JSON.stringify(["code-fx"]), `perspective filter projects ${JSON.stringify(r.projects)}`);
    const expectedStyles = [...new Set(OBLIQUE_ENTRIES.map((entry) => entry.style))].sort();
    assert(JSON.stringify([...r.styles].sort()) === JSON.stringify(expectedStyles), `perspective filter styles ${JSON.stringify(r.styles)} != ${JSON.stringify(expectedStyles)}`);
    assert(r.withPixel === expected.pixel, `perspective + style:pixel shows ${r.withPixel}, expected ${expected.pixel}`);
    assert(r.withOurs === expected.count, `perspective + src:ours shows ${r.withOurs}, expected ${expected.count}`);
    for (const [cat, n] of Object.entries(expected.categories)) {
      assert(r.categoryCounts[cat] === n, `perspective + cat:${cat} shows ${r.categoryCounts[cat]}, expected ${n}`);
    }
    if (expected.nonCategory) assert(r.withNonCategory === 0, `perspective + cat:${expected.nonCategory} shows ${r.withNonCategory}`);
    assert(r.search === expected.count, `search 斜俯视 shows ${r.search}, expected ${expected.count}`);
    if (expected.nonStyle) assert(r.searchOtherStyle === 0, `search 斜俯视 + style:${expected.nonStyle} shows ${r.searchOtherStyle}`);
    return `视角 ${expected.count} · 风格 ${JSON.stringify(expectedStyles)} · 来源 ${expected.count} · 类别 ${JSON.stringify(expected.categories)} · 搜索 ${expected.count} · 组合排除 0`;
  });

  await check("source/style/project filters, statistics and search narrow the catalogue", async () => {
    const counts = await ev(`(() => {
      const api = window.__GALLERY__.api;
      api.resetFilters();
      const all = api.visibleCards().length;
      const click = (chip) => { const b = document.querySelector('.chip[data-chip="' + chip + '"]'); if (!b) return false; b.click(); return true; };
      click('project:jeff-fx-forge');
      const jeff = { n: api.visibleCards().length, projects: [...new Set(api.visibleCards().map((c) => c.dataset.project))] };
      api.resetFilters();
      click('project:pixelfx');
      const pixelfxProject = api.visibleCards().length;
      api.resetFilters();
      click('project:code-fx');
      const codeFxProject = api.visibleCards().length;
      api.resetFilters();
      click('style:cartoon');
      const cartoon = api.visibleCards().length;
      api.resetFilters();
      click('style:realistic');
      const realistic = api.visibleCards().length;
      api.resetFilters();
      click('style:pixel');
      const pixel = api.visibleCards().length;
      api.resetFilters();
      click('src:external');
      const external = api.visibleCards().length;
      api.resetFilters();
      click('preview:link');
      const previewLink = api.visibleCards().length;
      api.resetFilters();
      click('preview:index');
      const previewIndex = api.visibleCards().length;
      api.resetFilters();
      click('preview:reuse');
      const previewReuse = api.visibleCards().length;
      api.resetFilters();
      api.setSearch('飞龙在天');
      const searchName = api.visibleCards().length;
      api.setSearch('lightning-strike');
      const searchId = api.visibleCards().length;
      api.setSearch('jeff');
      const searchSource = api.visibleCards().length;
      api.setSearch('');
      api.resetFilters();
      return { all, jeff, pixelfxProject, codeFxProject, cartoon, realistic, pixel, external, previewLink, previewIndex, previewReuse, searchName, searchId, searchSource };
    })()`);
    const externalExpected = effects.filter((e) => e.projectId !== "code-fx" && e.projectId !== "pixelfx").length;
    assert(counts.all === effects.length, `visible all ${counts.all} != ${effects.length}`);
    assert(counts.jeff.n === 31 && counts.jeff.projects.length === 1 && counts.jeff.projects[0] === "jeff-fx-forge", "Jeff FX source filter: " + JSON.stringify(counts.jeff));
    // Filter chip counts/totals must agree with the manifest statistics (no silent dropped cards).
    assert(counts.cartoon === manifest.counts.styles.cartoon, `cartoon filter ${counts.cartoon} != manifest ${manifest.counts.styles.cartoon}`);
    assert(counts.realistic === manifest.counts.styles.realistic, `realistic filter ${counts.realistic} != manifest ${manifest.counts.styles.realistic}`);
    assert(counts.pixel === manifest.counts.styles.pixel, `pixel filter ${counts.pixel} != manifest ${manifest.counts.styles.pixel}`);
    assert(counts.pixelfxProject === manifest.counts.bySource.pixelfx.total, `pixelfx project filter ${counts.pixelfxProject} != manifest ${manifest.counts.bySource.pixelfx.total}`);
    assert(counts.codeFxProject === manifest.counts.bySource["code-fx"].total, `code-fx project filter ${counts.codeFxProject} != manifest ${manifest.counts.bySource["code-fx"].total}`);
    assert(counts.external === externalExpected, `external filter ${counts.external} != ${externalExpected}`);
    assert(counts.previewLink === manifest.counts.link, `preview:link filter ${counts.previewLink} != manifest ${manifest.counts.link}`);
    assert(counts.previewIndex === manifest.counts.index, `preview:index filter ${counts.previewIndex} != manifest ${manifest.counts.index}`);
    assert(counts.previewReuse === manifest.counts.reuse, `preview:reuse filter ${counts.previewReuse} != manifest ${manifest.counts.reuse}`);
    assert(counts.searchName === 1, `search 飞龙在天 found ${counts.searchName}`);
    assert(counts.searchId >= 3, `search lightning-strike found ${counts.searchId}`);
    assert(counts.searchSource >= 31, `search jeff found ${counts.searchSource}`);
    return counts;
  });

  await check("demoted offline-preview entries are index-only cards/details with source entry and no fake controls", async () => {
    const r = await ev(`(async () => {
      const api = window.__GALLERY__.api;
      api.resetFilters();
      api.closeDetail();
      window.__opened = [];
      const originalOpen = window.open;
      window.open = (url) => { window.__opened.push(String(url)); return null; };
      const out = {};
      for (const uid of ${JSON.stringify(DEMOTED_INDEX_IDS)}) {
        const card = api.cardFor(uid);
        if (!card) { out[uid] = { missing: true }; continue; }
        card.el.scrollIntoView({ block: 'center' });
        await new Promise((res) => setTimeout(res, 250));
        const media = card.thumb.querySelector('.media');
        const before = { preview: card.el.dataset.preview, index: media.classList.contains('index'), link: media.classList.contains('link'), badge: (media.querySelector('.media-badge') || {}).textContent || '', opened: window.__opened.length };
        media.click();
        await new Promise((res) => setTimeout(res, 250));
        const afterClick = { detailOpen: document.querySelector('#detail').classList.contains('on'), opened: window.__opened.length };
        // The click must open the detail modal (index card), never an external window.
        const placeholder = document.querySelector('#detailPlaceholder');
        const buttons = [...placeholder.querySelectorAll('button')].map((b) => b.textContent);
        const detailLinks = [...document.querySelectorAll('#detailLinks a')].map((a) => ({ text: a.textContent, href: a.href }));
        const hasOfficial = detailLinks.some((l) => /官方预览/.test(l.text));
        const sourceLink = detailLinks.find((l) => /固定版本源码/.test(l.text)) || null;
        await new Promise((res) => setTimeout(res, 100));
        out[uid] = {
          before,
          afterClick,
          placeholderText: placeholder.textContent,
          placeholderButtons: buttons,
          hasOfficial,
          sourceLink,
          openedAfterDetail: window.__opened.length,
          sourcePath: (window.__GALLERY__.byUid.get(uid).sourcePath || ''),
        };
        api.closeDetail();
      }
      window.open = originalOpen;
      api.resetFilters();
      return out;
    })()`);
    const problems = [];
    const detail = {};
    for (const uid of DEMOTED_INDEX_IDS) {
      const item = r[uid];
      if (!item || item.missing) { problems.push(`${uid}: missing card`); continue; }
      if (item.before.preview !== "index") problems.push(`${uid}: card mode ${item.before.preview}`);
      if (!item.before.index || item.before.link) problems.push(`${uid}: thumbnail is not index-style`);
      if (!/仅索引/.test(item.before.badge)) problems.push(`${uid}: badge ${item.before.badge}`);
      if (item.afterClick.opened !== 0) problems.push(`${uid}: card opened an external URL instead of the detail`);
      if (!item.afterClick.detailOpen) problems.push(`${uid}: detail did not open`);
      if (!/仅资料索引/.test(item.placeholderText)) problems.push(`${uid}: detail is not marked index-only`);
      if (item.placeholderButtons.length) problems.push(`${uid}: detail shows fake preview button(s): ${item.placeholderButtons.join(",")}`);
      if (item.hasOfficial) problems.push(`${uid}: detail shows an official-preview link`);
      if (item.openedAfterDetail !== 0) problems.push(`${uid}: clicking detail controls opened ${item.openedAfterDetail} URL(s)`);
      if (!item.sourceLink || !/^https?:\/\//i.test(item.sourceLink.href)) problems.push(`${uid}: no fixed-version source link`);
      if (!item.sourceLink || !item.sourceLink.href.includes(item.sourcePath.split("/").pop())) problems.push(`${uid}: source link does not target ${item.sourcePath}`);
      detail[uid] = { badge: item.before.badge, sourceHref: item.sourceLink && item.sourceLink.href };
    }
    assert(problems.length === 0, problems.join(" | "));
    return detail;
  });

  await check("a catalogue entry with a real URL stays an official link to that exact address", async () => {
    assert(validLinkSample, "no catalogue link entry with a valid HTTP(S) previewUrl found");
    const sample = { uid: validLinkSample.uid, url: validLinkSample.previewUrl };
    const r = await ev(`(async () => {
      const api = window.__GALLERY__.api;
      api.resetFilters();
      api.closeDetail();
      const uid = ${JSON.stringify(sample.uid)};
      const expected = ${JSON.stringify(sample.url)};
      window.__opened = [];
      const originalOpen = window.open;
      window.open = (url) => { window.__opened.push(String(url)); return null; };
      const card = api.cardFor(uid);
      if (!card) return { error: 'missing card' };
      card.el.scrollIntoView({ block: 'center' });
      await new Promise((res) => setTimeout(res, 300));
      const media = card.thumb.querySelector('.media');
      const cardState = {
        preview: card.el.dataset.preview,
        linkClass: media.classList.contains('link'),
        badge: (media.querySelector('.media-badge') || {}).textContent || '',
      };
      media.click();
      await new Promise((res) => setTimeout(res, 150));
      const cardOpened = window.__opened.slice();
      const cardOpenedDetail = document.querySelector('#detail').classList.contains('on');
      api.closeDetail();
      window.__opened = [];
      api.openDetail(uid);
      await new Promise((res) => setTimeout(res, 300));
      const placeholderButton = document.querySelector('#detailPlaceholder button');
      const detailLinks = [...document.querySelectorAll('#detailLinks a')].map((a) => ({ text: a.textContent, href: a.href }));
      const officialLink = detailLinks.find((l) => /官方预览/.test(l.text));
      if (placeholderButton) placeholderButton.click();
      await new Promise((res) => setTimeout(res, 100));
      const opened = window.__opened.slice();
      api.closeDetail();
      window.open = originalOpen;
      return { cardState, cardOpened, cardOpenedDetail, placeholderButton: placeholderButton ? placeholderButton.textContent : null, officialLink, opened };
    })()`);
    assert(!r.error, r.error);
    assert(r.cardState.preview === "link", `sample card mode ${r.cardState.preview}`);
    assert(r.cardState.linkClass && /官方链接/.test(r.cardState.badge), "sample card is not rendered as an official link: " + JSON.stringify(r.cardState));
    assert(!r.cardOpenedDetail, "link card should open externally, not the detail modal");
    assert(r.placeholderButton === "打开官方预览 ↗", "detail placeholder missing the official-preview button");
    const normalizedExpected = new URL(sample.url).href;
    assert(r.officialLink && r.officialLink.href === normalizedExpected, `detail official link ${JSON.stringify(r.officialLink)} != ${normalizedExpected}`);
    assert(r.opened.length === 1 && r.opened[0] === normalizedExpected, `detail button opened ${JSON.stringify(r.opened)}, expected ${normalizedExpected}`);
    assert(r.cardOpened[0] === normalizedExpected, `card click target ${JSON.stringify(r.cardOpened)} != ${normalizedExpected}`);
    return { uid: sample.uid, url: normalizedExpected };
  });

  await check("detail supplemental official-preview links are restored without changing playback modes", async () => {
    const samples = [
      { uid: "jeff-fx-forge:flying_dragon", mode: "live" },
      { uid: "pixel-vfx-codex:fireball", mode: "offline" },
      { uid: "keijiro-skinner:skinner-debug", mode: "index" },
    ].map((s) => {
      const e = byUid.get(s.uid);
      assert(e, `sample missing from manifest: ${s.uid}`);
      assert(e.preview === s.mode, `${s.uid}: manifest mode ${e.preview} != expected ${s.mode}`);
      assert(validHttpUrl(e.previewUrl), `${s.uid}: sample must carry a valid previewUrl`);
      return { ...s, previewUrl: e.previewUrl };
    });
    const r = await ev(`(async () => {
      const api = window.__GALLERY__.api;
      const byUid = window.__GALLERY__.byUid;
      api.resetFilters();
      api.closeDetail();
      window.__opened = [];
      const originalOpen = window.open;
      window.open = (url) => { window.__opened.push(String(url)); return null; };
      const out = {};
      for (const sample of ${JSON.stringify(samples.map((s) => ({ uid: s.uid, mode: s.mode, previewUrl: s.previewUrl })))}) {
        const card = api.cardFor(sample.uid);
        if (!card) { out[sample.uid] = { missing: true }; continue; }
        card.el.scrollIntoView({ block: 'center' });
        await new Promise((res) => setTimeout(res, 250));
        const media = card.thumb.querySelector('.media');
        const cardState = {
          preview: card.el.dataset.preview,
          canvas: !!card.thumb.querySelector('canvas'),
          indexMedia: media ? media.classList.contains('index') : false,
          linkMedia: media ? media.classList.contains('link') : false,
        };
        api.openDetail(sample.uid);
        await new Promise((res) => setTimeout(res, 500));
        const links = [...document.querySelectorAll('#detailLinks a')].map((a) => ({ text: a.textContent, href: a.href }));
        const official = links.find((l) => /官方预览/.test(l.text)) || null;
        const placeholder = document.querySelector('#detailPlaceholder');
        const canvas = document.querySelector('#detailCanvas');
        const state = api.detailState ? api.detailState() : null;
        const t1 = state ? state.time : null;
        // Under the full 1,774-card gallery the rAF loop can be momentarily throttled; poll for a real advance
        // (up to 2.5 s) instead of assuming a fixed 400 ms window always contains a frame tick.
        let state2 = state;
        const deadline = performance.now() + 2500;
        while (performance.now() < deadline) {
          await new Promise((res) => requestAnimationFrame(() => setTimeout(res, 0)));
          state2 = api.detailState ? api.detailState() : null;
          if (state2 && (t1 === null || state2.time > t1)) break;
        }
        out[sample.uid] = {
          cardState,
          detailOpen: document.querySelector('#detail').classList.contains('on'),
          canvasVisible: canvas && getComputedStyle(canvas).display !== 'none',
          placeholderVisible: placeholder && getComputedStyle(placeholder).display !== 'none',
          placeholderText: placeholder ? placeholder.textContent : '',
          placeholderButtons: [...placeholder.querySelectorAll('button')].map((b) => b.textContent),
          official,
          links,
          t1,
          t2: state2 ? state2.time : null,
          opened: window.__opened.slice(),
        };
        api.closeDetail();
      }
      window.open = originalOpen;
      api.resetFilters();
      return out;
    })()`);
    const problems = [];
    const detail = {};
    for (const sample of samples) {
      const item = r[sample.uid];
      if (!item || item.missing) { problems.push(`${sample.uid}: missing card`); continue; }
      const expectedHref = new URL(sample.previewUrl).href;
      if (item.cardState.preview !== sample.mode) problems.push(`${sample.uid}: card mode ${item.cardState.preview} != ${sample.mode}`);
      if (sample.mode === "index") {
        if (!item.cardState.indexMedia || item.cardState.linkMedia) problems.push(`${sample.uid}: card is not index-styled`);
        if (item.canvasVisible) problems.push(`${sample.uid}: index detail unexpectedly shows a player`);
        if (!item.placeholderVisible || !/仅资料索引/.test(item.placeholderText)) problems.push(`${sample.uid}: detail is not marked index-only`);
        if (item.placeholderButtons.length) problems.push(`${sample.uid}: index detail shows fake primary preview button(s)`);
      } else {
        if (!item.canvasVisible) problems.push(`${sample.uid}: ${sample.mode} detail player canvas hidden`);
        if (item.placeholderVisible) problems.push(`${sample.uid}: ${sample.mode} detail shows the index placeholder`);
        if (!(item.t2 > item.t1)) problems.push(`${sample.uid}: ${sample.mode} detail clock did not advance (${item.t1} -> ${item.t2})`);
      }
      if (!item.official) problems.push(`${sample.uid}: detail is missing the supplemental 官方预览 link`);
      else if (item.official.href !== expectedHref) problems.push(`${sample.uid}: official link ${item.official.href} != ${expectedHref}`);
      if (item.opened.length) problems.push(`${sample.uid}: merely opening the detail unexpectedly opened ${JSON.stringify(item.opened)}`);
      detail[sample.uid] = { mode: sample.mode, href: item.official && item.official.href, clock: [item.t1, item.t2] };
    }
    assert(problems.length === 0, problems.join(" | "));
    return detail;
  });

  await check("the four new pixel effects are integrated, locatable and animate", async () => {
    const present = NEW_PIXEL_IDS.filter((id) => byUid.has("code-fx:" + id));
    if (present.length === 0) return "not present in this build (fixture inputs); integration build validates them";
    assert(present.length === NEW_PIXEL_IDS.length, `only ${present.length}/4 new pixel effects are present: ${NEW_PIXEL_IDS.filter((id) => !byUid.has("code-fx:" + id))}`);
    const r = await ev(`(async () => {
      const api = window.__GALLERY__.api;
      api.resetFilters();
      const out = {};
      for (const id of ${JSON.stringify(NEW_PIXEL_IDS)}) {
        const uid = 'code-fx:' + id;
        const card = api.cardFor(uid);
        if (!card) { out[id] = { missing: true }; continue; }
        card.el.scrollIntoView({ block: 'center' });
        await new Promise((res) => setTimeout(res, 700));
        api.replayCard(uid);
        await new Promise((res) => setTimeout(res, 150));
        const a = api.pixelStats(card);
        await new Promise((res) => setTimeout(res, 450));
        const b = api.pixelStats(card);
        out[id] = { a, b, active: card.active, player: !!card.player, status: card.statusEl ? card.statusEl.textContent : '' };
      }
      api.resetFilters();
      return out;
    })()`);
    const problems = [];
    const frames = {};
    for (const id of NEW_PIXEL_IDS) {
      const item = r[id];
      if (!item || item.missing) { problems.push(`${id}: card missing`); continue; }
      if (!item.a || item.a.opaque === 0) problems.push(`${id}: rendered no opaque pixels`);
      if (!item.a || !item.b || item.a.hash === item.b.hash) problems.push(`${id}: no frame-to-frame change`);
      if (!item.player) problems.push(`${id}: no player created`);
      frames[id] = item.a && { size: [item.a.w, item.a.h], opaque: item.a.opaque };
    }
    assert(problems.length === 0, problems.join(" | "));
    return frames;
  });

await check("offline animation media plays deterministic source frames in cards and details across sources", async () => {
    assert(mediaSamples.length >= 4, `expected media-backed entries from several sources, got ${mediaSamples.length}`);
    const problems = [];
    const detail = {};
    for (const sample of mediaSamples) {
      await ev(`(() => { const api = window.__GALLERY__.api; api.resetFilters(); api.closeDetail(); const card = api.cardFor(${JSON.stringify(sample.uid)}); if (!card) return null; card.el.scrollIntoView({ block: 'center' }); return { preview: card.el.dataset.preview }; })()`);
      const ready = await waitCardMedia(sample.uid);
      if (!ready) { problems.push(sample.uid + ": card media did not become ready"); continue; }
      const first = ready.frameIndex;
      const changed = await waitFrameChange(() => cardState(sample.uid), first);
      if (!changed) { problems.push(sample.uid + ": card source frame did not change"); continue; }
      if (ready.embedded) problems.push(sample.uid + ": batch media unexpectedly embedded");
      if (!(ready.frameCount >= 2)) problems.push(sample.uid + ": fewer than two source frames");
      await ev(`window.__GALLERY__.api.openDetail(${JSON.stringify(sample.uid)})`);
      const dReady = await waitDetailMedia();
      if (!dReady) { problems.push(sample.uid + ": detail media did not become ready"); await ev("window.__GALLERY__.api.closeDetail()"); continue; }
      const dChanged = await waitFrameChange(detailState, dReady.frameIndex);
      if (!dChanged) problems.push(sample.uid + ": detail source frame did not change");
      const status = await ev("document.querySelector('#detailStatus').textContent");
      if (/缺失/.test(status)) problems.push(sample.uid + ": detail reports missing media: " + status);
      await ev("window.__GALLERY__.api.closeDetail()");
      detail[sample.uid] = { projectId: sample.projectId, cardFrames: [first, changed.frameIndex], cardCount: ready.frameCount, detailFrames: [dReady.frameIndex, dChanged && dChanged.frameIndex], status };
    }
    assert(problems.length === 0, problems.join(" | "));
    return detail;
  });

  await check("newly compiled Pixelbolt/BeanFX native media plays in cards and details", async () => {
    const samples = ["pixelbolt:coin-sparkle", "pixelbolt:water", "beanfx:meteor_rite", "beanfx:sigil_thunder_strike"];
    const problems = [];
    const detail = {};
    for (const uid of samples) {
      await ev(`(() => { const api = window.__GALLERY__.api; api.closeDetail(); api.resetFilters(); const c = api.cardFor(${JSON.stringify(uid)}); c.el.scrollIntoView({ block: 'center' }); })()`);
      const ready = await waitCardMedia(uid);
      if (!ready) { problems.push(uid + ": native card did not become ready"); continue; }
      const changed = await waitFrameChange(() => cardState(uid), ready.frameIndex);
      if (!changed) problems.push(uid + ": native card source frame did not change");
      const e = byUid.get(uid);
      if (!e || e.preview !== "offline" || !e.media || !e.media.src) problems.push(uid + ": not an external offline media entry");
      await ev(`window.__GALLERY__.api.openDetail(${JSON.stringify(uid)})`);
      const dReady = await waitDetailMedia();
      if (!dReady) { problems.push(uid + ": native detail did not become ready"); await ev("window.__GALLERY__.api.closeDetail()"); continue; }
      const dChanged = await waitFrameChange(detailState, dReady.frameIndex);
      if (!dChanged) problems.push(uid + ": native detail source frame did not change");
      await ev("window.__GALLERY__.api.closeDetail()");
      detail[uid] = { cardFrames: [ready.frameIndex, changed && changed.frameIndex], detailFrames: [dReady.frameIndex, dChanged && dChanged.frameIndex], src: e.media.src };
    }
    assert(problems.length === 0, problems.join(" | "));
    return detail;
  });

  await check("single index.html copied alone still plays the original 8 embedded Codex previews", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gallery-single-file-"));
    const lone = join(dir, "index.html");
    copyFileSync(INDEX, lone);
    let lonePage = null;
    try {
      lonePage = await openPage(cdp, pathToFileURL(lone).href);
      const lev = lonePage.evalJs;
      const boot = await lev(`({ total: window.__GALLERY__ && window.__GALLERY__.data.effects.length, errors: window.__GALLERY_ERRORS__ || [] })`);
      assert(boot.total === effects.length, `lone index.html booted ${boot.total} entries, expected ${effects.length}`);
      assert(boot.errors.length === 0, "lone index.html boot errors: " + boot.errors.join(" | "));
      const played = {};
      for (const uid of EMBEDDED_CODEX_IDS) {
        await lev(`window.__GALLERY__.api.openDetail(${JSON.stringify(uid)})`);
        const ready = await poll(async () => {
          const s = await lev("window.__GALLERY__.api.detailState()");
          return s && s.ready && s.embedded === true && s.frameIndex !== null ? s : null;
        }, 12000);
        assert(ready, `${uid}: embedded preview did not become ready from a lone index.html`);
        const changed = await poll(async () => {
          const s = await lev("window.__GALLERY__.api.detailState()");
          return s && s.frameIndex !== null && s.frameIndex !== ready.frameIndex ? s : null;
        }, 6000);
        assert(changed, `${uid}: embedded preview frame did not change`);
        const status = await lev("document.querySelector('#detailStatus').textContent");
        assert(!/缺失/.test(status), `${uid}: lone index.html reports missing media: ${status}`);
        played[uid] = { frames: [ready.frameIndex, changed.frameIndex], frameCount: ready.frameCount };
        await lev("window.__GALLERY__.api.closeDetail()");
      }
      return played;
    } finally {
      if (lonePage) await lonePage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  await check("offline atlas cache is reference-counted and released after the last consumer leaves", async () => {
    const target = mediaSamples[1];
    const src = await ev(`window.__GALLERY__.runtime.offline[${JSON.stringify(target.uid)}].src`);
    assert(src && !String(src).startsWith("data:"), "cache test needs external media");
    await ev("window.__GALLERY__.api.closeDetail(); window.__GALLERY__.api.resetFilters(); window.scrollTo(0, 0)");
    await sleep(700);
    const base = await ev("window.__GALLERY__.api.atlasStats()");
    const findEntry = async () => {
      const stats = await ev("window.__GALLERY__.api.atlasStats()");
      return { stats, entry: stats.entries.find((x) => x.src === src) || null };
    };
    // 1) Detail opens -> one subscriber.
    await ev(`window.__GALLERY__.api.openDetail(${JSON.stringify(target.uid)})`);
    const ready = await waitDetailMedia();
    assert(ready, "detail media did not become ready for cache test");
    let s = await findEntry();
    assert(s.entry && s.entry.listeners === 1, `after detail open expected 1 subscriber, got ${JSON.stringify(s.entry)}`);
    // 2) Card becomes visible too -> the same atlas is shared, two subscribers.
    await ev(`(() => { const c = window.__GALLERY__.api.cardFor(${JSON.stringify(target.uid)}); c.el.scrollIntoView({ block: 'center' }); })()`);
    const cardReady = await waitCardMedia(target.uid);
    assert(cardReady, "card media did not become ready for cache test");
    s = await findEntry();
    assert(s.entry && s.entry.listeners === 2, `shared card+detail expected 2 subscribers, got ${JSON.stringify(s.entry)}`);
    const sameImage = s.entry.src === src;
    assert(sameImage, "card and detail must share the same atlas entry");
    // 3) Closing the detail releases only its reference.
    await ev("window.__GALLERY__.api.closeDetail()");
    await sleep(250);
    s = await findEntry();
    assert(s.entry && s.entry.listeners === 1, `after detail close expected 1 subscriber, got ${JSON.stringify(s.entry)}`);
    // 4) Scrolling the card away releases the last reference and evicts the cache entry.
    await ev("window.scrollTo(0, 0)");
    const evicted = await poll(async () => (await findEntry()).entry === null, 8000);
    assert(evicted, `atlas cache entry was not evicted after last consumer left: ${JSON.stringify((await findEntry()).entry)}`);
    const after = await ev("window.__GALLERY__.api.atlasStats()");
    assert(after.size <= base.size, `cache grew across release: base ${base.size}, after ${after.size}`);
    // 5) Reopening reloads and plays normally.
    await ev(`window.__GALLERY__.api.openDetail(${JSON.stringify(target.uid)})`);
    const reopened = await waitDetailMedia();
    assert(reopened, "reopened detail media did not reload after eviction");
    const changed = await waitFrameChange(detailState, reopened.frameIndex);
    assert(changed, "reopened detail did not animate after eviction");
    await ev("window.__GALLERY__.api.closeDetail()");
    const finalEntry = await poll(async () => {
      const x = await findEntry();
      return x.entry === null ? { gone: true } : null;
    }, 5000);
    assert(finalEntry, "cache entry stayed after final close");
    return { uid: target.uid, baseCache: base.size, finalCache: (await ev("window.__GALLERY__.api.atlasStats()")).size };
  });

  await check("duplicate PixelForge records reuse the canonical Pixelfx animation with their own identity", async () => {
    assert(reuseSample, "no reuse-mode sample in manifest");
    const r = await ev(`(async () => {
      const api = window.__GALLERY__.api;
      const uid = ${JSON.stringify(reuseSample.uid)};
      const canonicalUid = ${JSON.stringify(reuseSample.reuseOf)};
      api.resetFilters();
      api.closeDetail();
      const card = api.cardFor(uid);
      if (!card) return { error: 'missing card' };
      card.el.scrollIntoView({ block: 'center' });
      await new Promise((res) => setTimeout(res, 600));
      api.replayCard(uid);
      if (!window.__GALLERY__.state.playing) document.querySelector('#play').click();
      const waitClock = async (target) => {
        const start = performance.now();
        while (performance.now() - start < 5000) {
          if (card.clock >= target) return card.clock;
          await new Promise((res) => setTimeout(res, 16));
        }
        return card.clock;
      };
      // pixelfx:moves/arrow-shot fires at ~0.56 s. Sample explicitly before and after the shot instead of relying
      // on two wall-clock delays that could both land before it.
      const clockA = await waitClock(0.25);
      const a = api.pixelStats(card);
      const clockB = await waitClock(0.85);
      const b = api.pixelStats(card);
      api.openDetail(uid);
      await new Promise((res) => setTimeout(res, 500));
      const info = document.querySelector('#detailInfo').textContent;
      const buttons = [...document.querySelectorAll('#detailLinks button')].map((x) => x.textContent);
      const canonicalButton = [...document.querySelectorAll('#detailLinks button')].find((x) => /打开规范条目/.test(x.textContent));
      if (canonicalButton) canonicalButton.click();
      await new Promise((res) => setTimeout(res, 450));
      const canonicalDetail = api.detailState ? api.detailState() : null;
      const canonicalCanvas = document.querySelector('#detailCanvas');
      const stats = canonicalCanvas ? (() => { const ctx = canonicalCanvas.getContext('2d'); const d = ctx.getImageData(0,0,canonicalCanvas.width,canonicalCanvas.height).data; let o=0; for (let i=0;i<d.length;i+=4) if (d[i+3]) o++; return o; })() : 0;
      api.closeDetail();
      return { cardState: { preview: card.el.dataset.preview, project: card.el.dataset.project, id: card.el.dataset.id }, a, b, clockA, clockB, info, buttons, canonicalDetail, canonicalOpaque: stats };
    })()`);
    assert(!r.error, r.error);
    assert(r.cardState.preview === "reuse", `reuse card preview=${r.cardState.preview}`);
    assert(r.cardState.project === "pixelforge-ai", `reuse card project=${r.cardState.project}`);
    assert(r.cardState.id === reuseSample.uid, `reuse card id=${r.cardState.id} != ${reuseSample.uid}`);
    assert(r.clockA >= 0.24 && r.clockB >= 0.84, `reuse sampling clocks ${r.clockA}/${r.clockB} did not reach the pre/post-shot points`);
    assert(r.a && r.a.opaque > 0 && r.a.hash !== r.b.hash, `reuse card must change across the actual shot (${r.clockA}s → ${r.clockB}s)`);
    assert(/复用规范条目/.test(r.info), "detail must explain the canonical reuse");
    assert(r.buttons.some((t) => /打开规范条目/.test(t)), "detail must link to the canonical entry");
    assert(r.canonicalDetail && r.canonicalDetail.uid === reuseSample.reuseOf, `canonical detail uid ${r.canonicalDetail && r.canonicalDetail.uid} != ${reuseSample.reuseOf}`);
    assert(r.canonicalOpaque > 0, "canonical detail must render pixels");
    return { uid: reuseSample.uid, canonical: reuseSample.reuseOf, clocks: [r.clockA, r.clockB] };
  });

  await check("missing offline media reports a clear state while other playback continues", async () => {
    const target = mediaSamples[mediaSamples.length - 1];
    const liveTarget = "pixelfx:arcane/arcane-beam";
    const r = await ev(`(async () => {
      const api = window.__GALLERY__.api;
      api.closeDetail(); api.resetFilters();
      // Deactivate the target if it was already visible, then point its media at a missing file.
      const other = api.cardFor('jeff-fx-forge:flying_dragon');
      if (other) other.el.scrollIntoView({ block: 'center' });
      await new Promise((res) => setTimeout(res, 350));
      const target = api.cardFor(${JSON.stringify(target.uid)});
      if (!target) return { error: 'missing target' };
      const assets = window.__GALLERY__.runtime.offline;
      const asset = assets[${JSON.stringify(target.uid)}];
      if (!asset) return { error: 'missing media asset' };
      const previousSrc = asset.src;
      asset.src = 'media/__missing_preview_test__.png';
      target.el.scrollIntoView({ block: 'center' });
      await new Promise((res) => setTimeout(res, 900));
      const status = target.statusEl ? target.statusEl.textContent : '';
      await new Promise((res) => setTimeout(res, 1500));
      const statusLater = target.statusEl ? target.statusEl.textContent : '';
      api.openDetail(${JSON.stringify(target.uid)});
      await new Promise((res) => setTimeout(res, 900));
      const detailStatus = document.querySelector('#detailStatus').textContent;
      await new Promise((res) => setTimeout(res, 1200));
      const detailStatusLater = document.querySelector('#detailStatus').textContent;
      const detailLinks = [...document.querySelectorAll('#detailLinks a, #detailLinks button')].map((x) => x.textContent);
      api.closeDetail();
      const live = api.cardFor(${JSON.stringify(liveTarget)});
      live.el.scrollIntoView({ block: 'center' });
      await new Promise((res) => setTimeout(res, 500));
      const l1 = api.pixelStats(live);
      await new Promise((res) => setTimeout(res, 400));
      const l2 = api.pixelStats(live);
      asset.src = previousSrc;
      return { status, statusLater, detailStatus, detailStatusLater, detailLinks, liveAnimated: !!(l1 && l2 && l1.hash !== l2.hash), errors: window.__GALLERY_ERRORS__ || [] };
    })()`);
    assert(!r.error, r.error);
    assert(/预览媒体缺失/.test(r.status), `missing media status not shown: "${r.status}"`);
    assert(/预览媒体缺失/.test(r.statusLater), `missing media status was overwritten by frame updates: "${r.statusLater}"`);
    assert(/预览媒体缺失/.test(r.detailStatus), `detail missing status not shown: "${r.detailStatus}"`);
    assert(/预览媒体缺失/.test(r.detailStatusLater), `detail missing status was overwritten by frame updates: "${r.detailStatusLater}"`);
    assert(r.detailLinks.some((t) => /源码/.test(t)) || r.detailLinks.some((t) => /官方预览/.test(t)), "missing media detail must keep source/official entry links");
    assert(r.liveAnimated, "live playback must continue when one offline media file is missing");
    assert(r.errors.length === 0, "missing media should not raise uncaught JS errors: " + r.errors.join(" | "));
    return { status: r.status };
  });

  await check("detail modal: metadata, pixels, palette and seed change the output", async () => {
    const detail = await ev(`(async () => {
      const api = window.__GALLERY__.api;
      api.resetFilters();
      api.openDetail('pixelfx:lightning/lightning-strike');
      await new Promise((r) => setTimeout(r, 700));
      const stats = () => {
        const el = document.querySelector('#detailCanvas');
        const d = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
        let o = 0, h = 0; for (let i = 0; i < d.length; i += 4) { if (d[i+3]) o++; h = (h * 31 + d[i] + d[i+1] * 3 + d[i+2] * 7) >>> 0; }
        return { o, h, w: el.width, hgt: el.height };
      };
      const before = stats();
      const palette = document.querySelector('#palette'); palette.value = 'ice'; palette.dispatchEvent(new Event('change'));
      await new Promise((r) => setTimeout(r, 500));
      const afterPalette = stats();
      document.querySelector('#palette').value = 'default'; document.querySelector('#palette').dispatchEvent(new Event('change'));
      const seed = document.querySelector('#detailSeed'); seed.value = '7'; seed.dispatchEvent(new Event('change'));
      await new Promise((r) => setTimeout(r, 700));
      const afterSeed = stats();
      const title = document.querySelector('#detailTitle').textContent;
      const tags = document.querySelectorAll('#detailTags .chip').length;
      const links = document.querySelectorAll('#detailLinks a').length;
      const replayVisible = getComputedStyle(document.querySelector('#detailCompare')).display !== 'none';
      return { before, afterPalette, afterSeed, title, tags, links, replayVisible, open: document.querySelector('#detail').classList.contains('on') };
    })()`);
    assert(detail.open, "detail modal did not open");
    assert(detail.title.includes("lightning-strike"), "detail title: " + detail.title);
    assert(detail.before.o > 0, "detail canvas rendered no pixels");
    assert(detail.before.h !== detail.afterPalette.h, "palette change did not change the rendered pixels");
    assert(detail.afterPalette.h !== detail.afterSeed.h, "seed change did not change the rendered pixels");
    assert(detail.tags > 0 && detail.links > 0, "detail tags/links missing");
    assert(detail.replayVisible, "same-skill compare button should be visible for linked variants");
    return { w: detail.before.w, hgt: detail.before.hgt, tags: detail.tags };
  });

  await check("pause freezes and replay resets detail playback", async () => {
    const r = await ev(`(async () => {
      const api = window.__GALLERY__.api;
      await new Promise((r) => setTimeout(r, 900));
      const t1 = api.detailState().time;
      document.querySelector('#detailReplay').click();
      await new Promise((r) => setTimeout(r, 120));
      const t2 = api.detailState().time;
      const stats = () => { const el = document.querySelector('#detailCanvas'); const d = el.getContext('2d').getImageData(0,0,el.width,el.height).data; let h=0; for (let i=0;i<d.length;i+=4) h=(h*31+d[i]+d[i+1]*3+d[i+2]*7)>>>0; return h; };
      const h1 = stats();
      document.querySelector('#play').click();
      await new Promise((r) => setTimeout(r, 700));
      const h2 = stats();
      document.querySelector('#play').click();
      api.closeDetail();
      return { t1, t2, h1, h2 };
    })()`);
    assert(r.t1 > 0.3, "detail clock did not advance: " + r.t1);
    assert(r.t2 < r.t1, "replay did not reset the detail clock");
    assert(r.h1 === r.h2, "pause did not freeze the detail canvas");
    return { before: r.t1, afterReplay: r.t2 };
  });

  await check("斜俯视详情：全部条目（含首批 20 条）真实换帧、八方向、暂停、重播、拖轴与标签", async () => {
    const records = [];
    for (const uid of OBLIQUE_UIDS) {
      const name = uid.split("/")[1];
      await ev(`(() => { const api = window.__GALLERY__.api; api.resetFilters(); api.setSearch(''); api.closeDetail(); api.openDetail(${JSON.stringify(uid)}); return true; })()`);
      await sleep(450);
      const initial = await ev(`window.__GALLERY__.api.detailState()`);
      assert(initial && initial.uid === uid, `${uid}: detail did not open`);
      assert(initial.perspective === "oblique", `${uid}: detail perspective ${initial.perspective}`);
      assert(initial.controls && initial.controls.visible, `${uid}: oblique controls are not visible`);
      assert(initial.controls.directions.length === 8, `${uid}: direction buttons ${initial.controls.directions.length} != 8`);
      assert(initial.controls.detailTags.includes("斜俯视"), `${uid}: detail tags ${JSON.stringify(initial.controls.detailTags)} missing 斜俯视`);
      assert(/视角 斜俯视/.test(initial.controls.info || ""), `${uid}: detail info must show 视角 斜俯视`);
      assert(initial.canvas && initial.canvas.w === 640 && initial.canvas.h === 360, `${uid}: detail integer scale canvas ${JSON.stringify(initial.canvas)} != 640×360 (2× design)`);
      const desktopLayout = await ev(`(() => {
        const panel = document.querySelector('#detail .panel');
        const canvas = document.querySelector('#detailCanvas');
        const pr = panel.getBoundingClientRect();
        const cr = canvas.getBoundingClientRect();
        return { viewport: window.innerWidth, docScrollWidth: document.documentElement.scrollWidth, panelScroll: panel.scrollWidth, panelClient: panel.clientWidth, canvasRight: cr.right, panelRight: pr.right, canvasLeft: cr.left, panelLeft: pr.left };
      })()`);
      assert(desktopLayout.docScrollWidth <= desktopLayout.viewport + 1, `${uid}: desktop detail causes horizontal page scroll (${desktopLayout.docScrollWidth} > ${desktopLayout.viewport})`);
      assert(desktopLayout.panelScroll <= desktopLayout.panelClient + 1, `${uid}: desktop detail panel scrolls horizontally (${desktopLayout.panelScroll} > ${desktopLayout.panelClient})`);
      assert(desktopLayout.canvasRight <= desktopLayout.panelRight + 0.5 && desktopLayout.canvasLeft >= desktopLayout.panelLeft - 0.5, `${uid}: desktop canvas clipped by panel (${JSON.stringify(desktopLayout)})`);
      assert(/斜俯视/.test(initial.status), `${uid}: detail status ${initial.status}`);
      const stats = () => ev(`(() => { const el = document.querySelector('#detailCanvas'); const d = el.getContext('2d').getImageData(0,0,el.width,el.height).data; let o=0,h=0; for (let i=0;i<d.length;i+=4){ if(d[i+3])o++; h=(h*31+d[i]+d[i+1]*3+d[i+2]*7)>>>0; } return {o,h,w:el.width,hgt:el.height}; })()`);
      const a = await stats();
      assert(a.o > 0, `${uid}: detail rendered no opaque pixels`);
      // 详情在自己的时钟上真实换帧。短一次性样板（如 uppercut 0.85s）在慢速 headless 下可能在 450ms 内
      // 已经播完并停在收尾帧，固定 sleep 会偶发取到两个相同收尾帧；改为 3s 内轮询真实像素变化
      // （播完后的自动重播回绕同样是播放推进），保留「画布确实换帧」的判定强度。
      await sleep(450);
      const b = await poll(async () => {
        const next = await stats();
        return next && next.h !== a.h ? next : null;
      }, 3000);
      assert(b, `${uid}: detail did not render real frame changes (hash ${a.h})`);
      // 帧变化取证：把「整帧变了」拆成「特效本体变了」与「背景角色也变了」两层（measure() 三层指纹）。
      const telemetry = await ev(`(() => {
        const detail = window.__GALLERY__.state.detail;
        const player = detail && detail.player;
        if (!player || typeof player.measure !== 'function') return { missing: true };
        const phases = ${JSON.stringify(OBLIQUE_TELEMETRY_PHASES)};
        const duration = player.duration;
        return { frames: phases.map((phase) => player.measure(duration * phase)) };
      })()`);
      assert(!telemetry.missing, `${uid}: detail player is missing measure() telemetry (rebuild gallery/index.html)`);
      const effectHashes = telemetry.frames.map((frame) => frame.effectHash);
      const actorHashes = telemetry.frames.map((frame) => frame.actorHash);
      const fullHashes = telemetry.frames.map((frame) => frame.fullHash);
      assert(telemetry.frames.some((frame) => frame.counts.effectItems > 0), `${uid}: detail telemetry effect body is empty at phases ${JSON.stringify(OBLIQUE_TELEMETRY_PHASES)}`);
      assert(new Set(effectHashes).size > 1, `${uid}: detail effect body did not change across phases (effectHash ${JSON.stringify(effectHashes)})`);
      assert(new Set(actorHashes).size > 1, `${uid}: detail background actors did not change across phases (actorHash ${JSON.stringify(actorHashes)})`);
      assert(new Set(fullHashes).size > 1, `${uid}: detail full frame did not change across phases (fullHash ${JSON.stringify(fullHashes)})`);
      // pause（详情自己的暂停按钮）
      await ev(`document.querySelector('#detailObliquePause').click()`);
      await sleep(160);
      const paused = await ev(`window.__GALLERY__.api.detailState()`);
      assert(paused.obliquePlaying === false && paused.controls.pauseLabel === "继续", `${uid}: detail pause control did not pause (${JSON.stringify(paused.controls)})`);
      const c = await stats();
      await sleep(420);
      const d = await stats();
      assert(c.h === d.h, `${uid}: detail canvas kept changing while paused`);
      // 拖轴（真实 range input 事件）：跳到中点
      const seek = await ev(`(() => {
        const range = document.querySelector('#detailObliqueRange');
        const api = window.__GALLERY__.api;
        const entry = window.__GALLERY__.byUid.get(${JSON.stringify(uid)});
        const duration = entry.duration;
        // Loop entries: seek 37% of a period away from the current phase. A fixed midpoint can coincide with the
        // paused phase after period wrapping (host actor breathing aside, the sample itself is periodic).
        const current = api.detailState().time;
        // One-shots: pick midpoint/quarter whichever is >=15% of duration away from the paused time, so a held or
        // slowly-changing phase cannot hash-collide with the paused frame (e.g. root-snare hold).
        const target = entry.loop
          ? ((((current + duration * 0.37) % duration) + duration) % duration)
          : Math.abs(current - duration * 0.5) > duration * 0.15
            ? duration * 0.5
            : duration * 0.25;
        range.value = String(Math.round(target * 1000));
        range.dispatchEvent(new Event('input', { bubbles: true }));
        return { target: Number(range.value) / 1000, state: api.detailState() };
      })()`);
      assert(Math.abs(seek.state.time - seek.target) < 0.01, `${uid}: dragging the timeline seeked to ${seek.state.time}, expected ${seek.target}`);
      assert(seek.state.obliquePlaying === false, `${uid}: dragging must pause its own clock`);
      const e = await stats();
      assert(e.h !== c.h, `${uid}: dragging the timeline did not change the rendered frame`);
      // 重播（详情自己的重播按钮）：拆成两个独立断言——
      //   (a) 点击的同一拍 time 必须立刻归零（不能只靠 220ms 后的弱断言蒙混过关）；
      //   (b) ~220ms 后必须已经重新前进（时钟在走），再等 ~160ms 仍继续增加。
      const replayAtClick = await ev(`(() => { document.querySelector('#detailObliqueReplay').click(); return window.__GALLERY__.api.detailState(); })()`);
      assert(replayAtClick && replayAtClick.time === 0, `${uid}: click replay must reset the detail clock to 0 immediately, got ${replayAtClick && replayAtClick.time}`);
      assert(replayAtClick.obliquePlaying === true, `${uid}: replay did not resume playback at the click`);
      await sleep(220);
      const replayAdvancing = await ev(`window.__GALLERY__.api.detailState()`);
      assert(replayAdvancing.time > 0.1, `${uid}: replay clock did not advance ~220ms after the click (${replayAdvancing.time}s)`);
      assert(replayAdvancing.obliquePlaying === true, `${uid}: replay playback stopped ~220ms after the click`);
      await sleep(160);
      // Heavy growth samples (e.g. storm/fog) can block one rAF past 160ms in headless Chrome, so poll (bounded)
      // for the clock to keep advancing instead of asserting on a single fixed sleep.
      let replayLast = null;
      const replayAdvancingMore = await poll(async () => {
        replayLast = await ev(`window.__GALLERY__.api.detailState()`);
        return replayLast && replayLast.time > replayAdvancing.time + 0.02 ? replayLast : null;
      }, 2000);
      assert(replayAdvancingMore, `${uid}: replay clock stopped advancing (${replayAdvancing.time}s → ${replayLast ? replayLast.time : "?"}s)`);
      if (OBLIQUE_EVIDENCE_UIDS.has(uid)) await page.shot(`gallery-oblique-detail-${name}.png`);
      records.push({
        uid,
        canvas: initial.canvas,
        hash: [a.h, b.h],
        pauseHash: c.h,
        seekTime: seek.state.time,
        replayClickTime: replayAtClick.time,
        replayTime: replayAdvancing.time,
        replayTimeLater: replayAdvancingMore.time,
        effectHashes,
        actorHashes,
      });
      await ev("window.__GALLERY__.api.closeDetail()");
    }
    const replayProof = records[0] ? `${records[0].uid.split("/")[1]} replay ${records[0].seekTime.toFixed(2)}s → click 0 → ${records[0].replayTime.toFixed(2)}s → ${records[0].replayTimeLater.toFixed(2)}s` : "no entries";
    const telemetryProof = records[0] ? `${records[0].uid.split("/")[1]} fx:${records[0].effectHashes.join("/")} actors:${records[0].actorHashes.join("/")}` : "no telemetry";
    return (
      records.map((record) => `${record.uid.split("/")[1]} ${record.canvas.w}×${record.canvas.h}`).join(" · ") +
      ` · ${replayProof} · ${telemetryProof}`
    );
  });

  await check("残影回锋 NE/SW 0.215s 刀尖切层（真实方向按钮 + 拖轴 + 场景排序证据）", async () => {
    const uid = "code-fx:oblique/afterimage-recall";
    await ev(`(() => { const api = window.__GALLERY__.api; api.resetFilters(); api.setSearch(''); api.closeDetail(); api.openDetail(${JSON.stringify(uid)}); return true; })()`);
    await sleep(450);
    const assertDirection = async (directionId) => {
      const r = await ev(`(async () => {
        const api = window.__GALLERY__.api;
        const dir = document.querySelector('#detailDirections .dir-chip[data-direction="' + ${JSON.stringify(directionId)} + '"]');
        if (!dir) return { error: 'missing direction button' };
        dir.click();
        const range = document.querySelector('#detailObliqueRange');
        const out = {};
        for (const t of [0.214, 0.215, 0.216]) {
          range.value = String(Math.round(t * 1000));
          range.dispatchEvent(new Event('input', { bubbles: true }));
          out[String(t)] = api.detailState();
        }
        return out;
      })()`);
      assert(!r.error, r.error);
      return r;
    };
    const directionEvidence = {};
    for (const directionId of ["ne", "sw"]) {
      const frames = await assertDirection(directionId);
      for (const t of ["0.214", "0.215", "0.216"]) {
        const state = frames[t];
        assert(state && state.inspect, `${directionId}@${t}: missing inspect telemetry`);
        assert(Math.abs(state.time - Number(t)) < 0.01, `${directionId}@${t}: seek landed at ${state.time}`);
        const tips = state.inspect.sweeps.filter((item) => item.tip);
        assert(tips.length === 1, `${directionId}@${t}: expected exactly one blade-tip owner, got ${JSON.stringify(state.inspect.sweeps)}`);
        const tipEntry = state.inspect.sweepEntries.find((entry) => entry.id === tips[0].id);
        assert(tipEntry, `${directionId}@${t}: tip item ${tips[0].id} missing from ordered entries`);
        const actorIndex = state.inspect.order.indexOf("caster");
        const tipIndex = state.inspect.order.indexOf(tipEntry.label);
        assert(actorIndex >= 0 && tipIndex >= 0, `${directionId}@${t}: caster/tip order labels missing (${JSON.stringify(state.inspect.order)})`);
        if (t === "0.215") {
          directionEvidence[directionId] = { tipId: tips[0].id, tier: tipEntry.tier, beforeActor: tipIndex < actorIndex, order: state.inspect.order, sweeps: state.inspect.sweeps };
        }
      }
      await page.shot(`gallery-oblique-afterimage-${directionId}-0215.png`);
    }
    const ne = directionEvidence.ne;
    const sw = directionEvidence.sw;
    assert(ne.tier === 1 && ne.beforeActor === false, `NE@0.215: tip layer ${ne.tipId} tier ${ne.tier}, expected front (+1) after caster`);
    assert(sw.tier === -1 && sw.beforeActor === true, `SW@0.215: tip layer ${sw.tipId} tier ${sw.tier}, expected back (-1) before caster`);
    assert(ne.tipId === "recall-sweep-front" && sw.tipId === "recall-sweep-back", `NE/SW tip owners ${ne.tipId}/${sw.tipId} != recall-sweep-front/back`);
    await ev("window.__GALLERY__.api.closeDetail()");
    return `NE tip ${ne.tipId} tier +1 after caster · SW tip ${sw.tipId} tier -1 before caster · exactly one tip per frame at 0.214/0.215/0.216s`;
  });

  await check("390px 窄屏详情：画布完整可见、无横向滚动、八方向与时间轴可操作", async () => {
    const mobilePage = await openPage(cdp, fileUrl, { viewport: { width: 390, height: 844 } });
    try {
      const mev = mobilePage.evalJs;
      await sleep(1400);
      const boot = await mev(`({ errors: window.__GALLERY_ERRORS__ || [], total: window.__GALLERY__ ? window.__GALLERY__.data.effects.length : -1, width: window.innerWidth })`);
      assert(boot.total === effects.length, `mobile page effects ${boot.total} != ${effects.length}`);
      assert(boot.errors.length === 0, "mobile page errors: " + boot.errors.join(" | "));
      assert(boot.width === 390, `mobile viewport width ${boot.width} != 390`);
      const mobileUid = byUid.has("code-fx:oblique/afterimage-recall") ? "code-fx:oblique/afterimage-recall" : OBLIQUE_UIDS[0];
      await mev(`window.__GALLERY__.api.openDetail(${JSON.stringify(mobileUid)})`);
      await sleep(700);
      const layout = await mev(`(() => {
        const panel = document.querySelector('#detail .panel');
        const canvas = document.querySelector('#detailCanvas');
        const style = getComputedStyle(panel);
        const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
        const pr = panel.getBoundingClientRect();
        const cr = canvas.getBoundingClientRect();
        const state = window.__GALLERY__.api.detailState();
        return {
          viewport: window.innerWidth,
          docScrollWidth: document.documentElement.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
          panel: { left: pr.left, right: pr.right, clientWidth: panel.clientWidth, scrollWidth: panel.scrollWidth, padding },
          canvas: { left: cr.left, right: cr.right, width: cr.width, height: cr.height, backingW: canvas.width, backingH: canvas.height, maxWidth: getComputedStyle(canvas).maxWidth },
          state,
        };
      })()`);
      assert(layout.docScrollWidth <= layout.viewport + 1, `390px: horizontal page scroll (${layout.docScrollWidth} > ${layout.viewport})`);
      assert(layout.bodyScrollWidth <= layout.viewport + 1, `390px: body horizontal scroll (${layout.bodyScrollWidth})`);
      assert(layout.panel.scrollWidth <= layout.panel.clientWidth + 1, `390px: detail panel scrolls horizontally (${layout.panel.scrollWidth} > ${layout.panel.clientWidth})`);
      assert(layout.canvas.width <= layout.panel.clientWidth - layout.panel.padding + 1, `390px: canvas display width ${layout.canvas.width} exceeds available ${layout.panel.clientWidth - layout.panel.padding}`);
      assert(layout.canvas.right <= layout.panel.right + 0.5 && layout.canvas.left >= layout.panel.left - 0.5, `390px: canvas clipped by panel (${JSON.stringify(layout.canvas)})`);
      assert(layout.canvas.backingW === 320 && layout.canvas.backingH === 180, `390px: design backing canvas ${layout.canvas.backingW}×${layout.canvas.backingH} != 320×180`);
      assert(layout.canvas.height > 0 && Math.abs(layout.canvas.width / layout.canvas.height - 320 / 180) < 0.05, `390px: canvas keeps 16:9 pixel aspect (${layout.canvas.width}×${layout.canvas.height})`);
      assert(layout.state && layout.state.controls && layout.state.controls.visible, "390px: oblique controls hidden");
      assert(layout.state.controls.directions.length === 8, `390px: direction buttons ${layout.state.controls.directions.length} != 8`);
      // 真实 DOM 控件：八方向 + 拖轴 + 暂停后画面冻结。
      const interaction = await mev(`(async () => {
        const api = window.__GALLERY__.api;
        const hash = () => { const el = document.querySelector('#detailCanvas'); const d = el.getContext('2d').getImageData(0,0,el.width,el.height).data; let h=0; for (let i=0;i<d.length;i+=4) h=(h*31+d[i]+d[i+1]*3+d[i+2]*7)>>>0; return h; };
        const before = hash();
        const dir = document.querySelector('#detailDirections .dir-chip[data-direction="ne"]');
        if (!dir) return { error: 'missing NE direction button' };
        dir.click();
        const range = document.querySelector('#detailObliqueRange');
        range.value = '600';
        range.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((res) => setTimeout(res, 200));
        const seekState = api.detailState();
        const afterSeek = hash();
        // 拖轴后详情自己的时钟处于暂停；点一次「继续」恢复，再点一次暂停并确认画面冻结。
        document.querySelector('#detailObliquePause').click();
        await new Promise((res) => setTimeout(res, 200));
        document.querySelector('#detailObliquePause').click();
        const pausedA = hash();
        await new Promise((res) => setTimeout(res, 450));
        const pausedB = hash();
        const state = api.detailState();
        return { before, afterSeek, pausedA, pausedB, seekState, state };
      })()`);
      assert(!interaction.error, interaction.error);
      assert(interaction.seekState.directionId === "ne", `390px: direction button did not switch (${interaction.seekState.directionId})`);
      assert(Math.abs(interaction.seekState.time - 0.6) < 0.02, `390px: timeline seek landed at ${interaction.seekState.time}, expected 0.6`);
      assert(interaction.seekState.obliquePlaying === false, "390px: dragging the timeline should pause the detail clock");
      assert(interaction.pausedA === interaction.pausedB, "390px: detail pause did not freeze the canvas");
      assert(interaction.state.obliquePlaying === false && interaction.state.controls.pauseLabel === "继续", "390px: pause control state is inconsistent");
      assert(interaction.before !== interaction.afterSeek, "390px: seek did not change the rendered frame");
      const afterLayout = await mev(`(() => { const panel = document.querySelector('#detail .panel'); return { docScrollWidth: document.documentElement.scrollWidth, viewport: window.innerWidth, panelScroll: panel.scrollWidth, panelClient: panel.clientWidth }; })()`);
      assert(afterLayout.docScrollWidth <= afterLayout.viewport + 1 && afterLayout.panelScroll <= afterLayout.panelClient + 1, "390px: interactions reintroduced horizontal scroll");
      await mobilePage.shot("gallery-oblique-mobile-390.png");
      return { viewport: 390, canvas: layout.canvas, controls: layout.state.controls.directions.length, seek: interaction.state.time, direction: interaction.state.directionId };
    } finally {
      await mobilePage.close();
    }
  });

  await check("Jeff FX flies on native frames (live, size/duration, seed + palette)", async () => {
    const r = await ev(`(async () => {
      window.__GALLERY_IO_LOG__ = [];
      const api = window.__GALLERY__.api;
      api.closeDetail(); api.resetFilters();
      const card = api.cardFor('jeff-fx-forge:flying_dragon');
      if (!card) return { error: 'no card' };
      // one-shot end behaviour is checked below; auto-replay would restart it before we can observe the end
      document.querySelector('#autoreplay').checked = false;
      document.querySelector('#autoreplay').dispatchEvent(new Event('change'));
      card.el.scrollIntoView({ block: 'center' });
      await new Promise((res) => setTimeout(res, 900));
      api.replayCard('jeff-fx-forge:flying_dragon');
      const s1 = api.pixelStats(card);
      const rect = card.el.getBoundingClientRect();
      const diag1 = { active: card.active, clock: card.clock, player: !!card.player, playing: window.__GALLERY__.state.playing, activeSize: window.__GALLERY__.state.active.size, hidden: card.el.hidden, thumbVisible: card.thumb.classList.contains('visible'), scrollY: window.scrollY, rect: { top: Math.round(rect.top), bottom: Math.round(rect.bottom) } };
      await new Promise((res) => setTimeout(res, 400));
      const s2 = api.pixelStats(card);
      const rect2 = card.el.getBoundingClientRect();
      const diag2 = { active: card.active, clock: card.clock, player: !!card.player, playing: window.__GALLERY__.state.playing, activeSize: window.__GALLERY__.state.active.size, scrollY: window.scrollY, rect: { top: Math.round(rect2.top), bottom: Math.round(rect2.bottom) } };
      api.openDetail('jeff-fx-forge:flying_dragon');
      await new Promise((res) => setTimeout(res, 700));
      const stats = () => { const el = document.querySelector('#detailCanvas'); const d = el.getContext('2d').getImageData(0,0,el.width,el.height).data; let o=0,h=0; for (let i=0;i<d.length;i+=4){ if(d[i+3])o++; h=(h*31+d[i]+d[i+1]*3+d[i+2]*7)>>>0;} return {o,h,w:el.width,hgt:el.height}; };
      const d1 = stats();
      const seed = document.querySelector('#detailSeed'); seed.value='13'; seed.dispatchEvent(new Event('change'));
      await new Promise((res) => setTimeout(res, 600));
      const d2 = stats();
      const palette = document.querySelector('#palette'); palette.value='gold'; palette.dispatchEvent(new Event('change'));
      await new Promise((res) => setTimeout(res, 600));
      const d3 = stats();
      document.querySelector('#palette').value='default'; document.querySelector('#palette').dispatchEvent(new Event('change'));
      const duration = window.__GALLERY__.byUid.get('jeff-fx-forge:flying_dragon').duration;
      // headless software rendering can run slower than real time; wait for the one-shot contract end.
      const waitEnd = async (api, maxMs) => { const t0 = performance.now(); while (performance.now() - t0 < maxMs) { if (api.detailState().ended) return true; await new Promise((res) => setTimeout(res, 120)); } return false; };
      const ended = await waitEnd(api, 15000);
      const status = api.detailState().status;
      document.querySelector('#autoreplay').checked = true;
      document.querySelector('#autoreplay').dispatchEvent(new Event('change'));
      return { card: s1, card2: s2, detail: d1, seed: d2, palette: d3, duration, status, ended,
        diagnostics: { playing: window.__GALLERY__.state.playing, active: card.active, clock: card.clock, playText: document.querySelector('#play').textContent, diag1, diag2 } };
    })()`);
    assert(!r.error, r.error);
    assert(r.card && r.card.opaque > 0, "Jeff FX card rendered no pixels: " + JSON.stringify(r.card));
    assert(r.card.w === 288 && r.card.h === 280, `Jeff FX native size ${r.card.w}x${r.card.h}, expected 288x280`);
    assert(r.diagnostics.playing === true, "gallery was paused before the Jeff FX check: " + JSON.stringify(r.diagnostics));
    assert(r.card.hash !== r.card2.hash, "Jeff FX card did not animate: " + JSON.stringify(r.diagnostics));
    assert(r.detail.o > 0, "Jeff FX detail rendered no pixels");
    assert(r.detail.h !== r.seed.h, "Jeff FX seed did not change output");
    assert(r.seed.h !== r.palette.h, "Jeff FX palette did not change output");
    assert(r.ended === true && /已结束/.test(r.status), "Jeff FX one-shot did not end: " + r.status + " " + JSON.stringify(r.diagnostics));
    return { size: [r.card.w, r.card.h], duration: r.duration, endStatus: r.status };
  });

﻿  await check("Codex offline preview renders real baked frames and ends", async () => {
    const sample = offlineEffects.find((e) => e.uid === "pixel-vfx-codex:fireball");
    assert(sample, "no embedded Codex fireball entry");
    const uid = sample.uid;
    const duration = sample.duration;
    await ev(`(() => { const api = window.__GALLERY__.api; api.resetFilters(); api.closeDetail(); document.querySelector('#autoreplay').checked = false; document.querySelector('#autoreplay').dispatchEvent(new Event('change')); api.openDetail(${JSON.stringify(uid)}); })()`);
    const ready = await waitDetailMedia();
    assert(ready && ready.embedded === true, `Codex fireball should use the embedded 8-preview path: ${JSON.stringify(ready)}`);
    const changed = await waitFrameChange(detailState, ready.frameIndex);
    assert(changed, "Codex offline preview did not animate through source frames");
    const ended = await ev(`(async () => { const api = window.__GALLERY__.api; const t0 = performance.now(); while (performance.now() - t0 < 15000) { if (api.detailState().ended) return true; await new Promise((res) => setTimeout(res, 120)); } return false; })()`);
    const status = await ev("window.__GALLERY__.api.detailState().status");
    await ev("window.__GALLERY__.api.closeDetail()");
    assert(ended === true && /已结束/.test(status), "offline preview one-shot did not end: " + status);
    return { uid, duration, endStatus: status, frames: sample.media.frames, frameTransition: [ready.frameIndex, changed.frameIndex] };
  });

  await check("same-skill comparison shares one absolute timeline, exposes the real lightning anchors and ends per effect", async () => {
    const r = await ev(`(async () => {
      const api = window.__GALLERY__.api;
      api.closeDetail();
      api.openCompare('pixelfx:lightning/lightning-strike');
      await new Promise((res) => setTimeout(res, 900));
      const panels = () => [...document.querySelectorAll('#comparePanels .cmp-panel')].map((p) => {
        const c = p.querySelector('canvas');
        const d = c.getContext('2d').getImageData(0,0,c.width,c.height).data;
        let o = 0, h = 0; for (let i=0;i<d.length;i+=4) { if (d[i+3]) o++; h = (h * 31 + d[i] + d[i+1] * 3 + d[i+2] * 7) >>> 0; }
        return { uid: p.dataset.uid, w: c.width, h: c.height, opaque: o, hash: h, status: p.querySelector('.cmp-status').textContent };
      });
      const initial = panels();
      document.querySelector('#comparePlay').click(); // pause the shared timeline before seeking
      const range = document.querySelector('#compareRange');
      const seek = async (t) => {
        range.value = String(Math.round(t * 1000)); range.dispatchEvent(new Event('input'));
        await new Promise((res) => setTimeout(res, 150));
        return { T: api.compareState().T, panels: panels() };
      };
      const anchorButtons = [...document.querySelectorAll('#compareAnchors .chip')];
      const anchors = anchorButtons.map((c) => c.textContent);
      const anchorSeeks = [];
      for (const [i, button] of anchorButtons.entries()) {
        button.click();
        await new Promise((res) => setTimeout(res, 150));
        anchorSeeks.push({ index: i, T: api.compareState().T, panels: panels() });
      }
      const firstStrike = await seek(0.76);
      const secondStrike = await seek(1.04);
      const thirdStrike = await seek(1.26);
      const maxDur = Math.max(
        window.__GALLERY__.byUid.get('pixelfx:lightning/lightning-strike').duration,
        window.__GALLERY__.byUid.get('code-fx:canvas2d:lightning-strike').duration,
        window.__GALLERY__.byUid.get('code-fx:webgl2:lightning-strike').duration,
      );
      range.value = String(Math.ceil((maxDur + 0.6) * 1000)); range.dispatchEvent(new Event('input'));
      await new Promise((res) => setTimeout(res, 400));
      const afterEnd = { T: api.compareState().T, panels: panels() };
      api.closeCompare();
      return { initial, anchors, anchorSeeks, firstStrike, secondStrike, thirdStrike, afterEnd, maxDur };
    })()`);
    assert(r.initial.length >= 3, `comparison panels ${r.initial.length}, expected pixel/cartoon/realistic`);
    const styles = r.initial.map((p) => p.uid);
    assert(styles.includes("pixelfx:lightning/lightning-strike") && styles.includes("code-fx:canvas2d:lightning-strike") && styles.includes("code-fx:webgl2:lightning-strike"), "comparison panels missing a style: " + styles);
    // Exact upstream/STROKES anchor times and labels for the lightning skill.
    assert(JSON.stringify(r.anchors) === JSON.stringify(["0.76s 首击", "1.04s 复闪 1", "1.26s 复闪 2"]), "lightning anchors are not the STROKES times: " + JSON.stringify(r.anchors));
    assert(r.anchorSeeks.length === 3, "expected three lightning anchor buttons");
    const expectedAnchorTimes = [0.76, 1.04, 1.26];
    for (const [i, seek] of r.anchorSeeks.entries()) {
      assert(Math.abs(seek.T - expectedAnchorTimes[i]) < 0.03, `clicking anchor #${i} (${r.anchors[i]}) did not seek the shared timeline: T=${seek.T}`);
    }
    for (const [label, node] of [["firstStrike", r.firstStrike], ["secondStrike", r.secondStrike], ["thirdStrike", r.thirdStrike]]) {
      assert(Math.abs(node.T - expectedAnchorTimes[["firstStrike", "secondStrike", "thirdStrike"].indexOf(label)]) < 0.03, `${label}: shared time ${node.T}`);
      const visible = node.panels.filter((p) => p.opaque > 0).length;
      assert(visible >= 1, `${label}: no panel rendered pixels at ${node.T.toFixed(2)}s`);
    }
    assert(r.firstStrike.panels.filter((p) => p.opaque > 0).length >= 2, "at the first strike only " + r.firstStrike.panels.filter((p) => p.opaque > 0).length + " panels render");
    const ended = r.afterEnd.panels.filter((p) => /已结束/.test(p.status));
    assert(ended.length >= 2, "one-shot panels did not report their own end: " + JSON.stringify(r.afterEnd.panels));
    const cleared = r.afterEnd.panels.filter((p) => p.opaque === 0).length;
    assert(cleared >= 2, "ended one-shot panels should stop drawing (contract: empty after duration)");
    return { panels: r.initial.length, anchors: r.anchors, anchorSeeks: r.anchorSeeks.map((s) => +s.T.toFixed(3)), maxDuration: r.maxDur };
  });

  await check("fireball comparison shows visible flight and hit frames in all three styles", async () => {
    const r = await ev(`(async () => {
      const api = window.__GALLERY__.api;
      api.closeCompare();
      api.openCompare('pixelfx:moves/fireball-throw');
      await new Promise((res) => setTimeout(res, 900));
      document.querySelector('#comparePlay').click(); // pause before seeking
      const range = document.querySelector('#compareRange');
      const panels = () => [...document.querySelectorAll('#comparePanels .cmp-panel')].map((p) => {
        const c = p.querySelector('canvas');
        const d = c.getContext('2d').getImageData(0,0,c.width,c.height).data;
        let o = 0, h = 0; for (let i=0;i<d.length;i+=4) { if (d[i+3]) o++; h = (h * 31 + d[i] + d[i+1] * 3 + d[i+2] * 7) >>> 0; }
        return { uid: p.dataset.uid, w: c.width, h: c.height, opaque: o, hash: h, status: p.querySelector('.cmp-status').textContent };
      });
      const seek = async (t) => {
        range.value = String(Math.round(t * 1000)); range.dispatchEvent(new Event('input'));
        await new Promise((res) => setTimeout(res, 200));
        return { T: api.compareState().T, panels: panels() };
      };
      const anchors = [...document.querySelectorAll('#compareAnchors .chip')].map((c) => c.textContent);
      const flight = await seek(0.95);
      const hit = await seek(1.41);
      api.closeCompare();
      return { anchors, flight, hit };
    })()`);
    assert(JSON.stringify(r.anchors) === JSON.stringify(["0.08s 蓄力", "0.95s 发射", "1.41s 命中"]), "fireball anchors changed: " + JSON.stringify(r.anchors));
    assert(r.flight.panels.length >= 3, `fireball comparison panels ${r.flight.panels.length}`);
    assert(Math.abs(r.flight.T - 0.95) < 0.03 && Math.abs(r.hit.T - 1.41) < 0.03, `fireball seek times ${r.flight.T}/${r.hit.T}`);
    const problems = [];
    const detail = {};
    for (const [i, uid] of r.flight.panels.map((p) => p.uid).entries()) {
      const f = r.flight.panels[i];
      const h = r.hit.panels[i];
      assert(h.uid === uid, "panel order changed between seeks");
      if (f.opaque === 0) problems.push(`${uid}: no visible pixels during flight`);
      if (h.opaque === 0) problems.push(`${uid}: no visible pixels at the hit`);
      if (f.hash === h.hash) problems.push(`${uid}: flight and hit frames are identical`);
      detail[uid] = { flightOpaque: f.opaque, hitOpaque: h.opaque, changed: f.hash !== h.hash };
    }
    assert(problems.length === 0, problems.join(" | "));
    return detail;
  });

  await check("WebGL2 realism cards respect the shared context cap and release resources", async () => {
    const r = await ev(`(async () => {
      const api = window.__GALLERY__.api;
      api.closeCompare(); api.resetFilters();
      const cards = [...document.querySelectorAll('.card[data-style="realistic"]')];
      const uids = cards.slice(0, 8).map((c) => c.dataset.uid);
      for (const uid of uids) {
        const card = api.cardFor(uid);
        if (!card) continue;
        card.el.scrollIntoView({ block: 'center' });
        await new Promise((res) => setTimeout(res, 260));
      }
      await new Promise((res) => setTimeout(res, 600));
      const busy = api.webglStats();
      // open/close details repeatedly, then scroll back to the top and let the pool drain
      for (let i = 0; i < 4; i++) {
        api.openDetail(uids[i % uids.length]);
        await new Promise((res) => setTimeout(res, 260));
        api.closeDetail();
      }
      window.scrollTo({ top: 0, behavior: 'instant' });
      await new Promise((res) => setTimeout(res, 1200));
      const drained = api.webglStats();
      return { busy, drained, contexts: busy ? busy.contexts : null };
    })()`);
    assert(r.busy, "WebGL2 pool was never created (realistic entries did not activate)");
    assert(r.busy.contexts <= WEBGL_MAX, `WebGL2 contexts ${r.busy.contexts} exceed cap ${WEBGL_MAX}`);
    assert(r.busy.active <= WEBGL_MAX, `WebGL2 active leases ${r.busy.active} exceed cap`);
    assert(r.drained, "WebGL2 pool missing after scroll");
    assert(r.drained.contexts <= WEBGL_MAX, `WebGL2 contexts grew to ${r.drained.contexts}`);
    assert(r.drained.active === 0, `WebGL2 leases not released after leaving viewport: active=${r.drained.active}`);
    return r.drained;
  });

  await check("gallery stays offline (no http/https requests) and screenshots are captured", async () => {
    const requests = cdp.events
      .filter((e) => e.method === "Network.requestWillBeSent")
      .map((e) => e.params.request.url)
      .filter((u) => /^https?:/i.test(u));
    assert(requests.length === 0, "network requests detected: " + requests.slice(0, 5).join(", "));
    await ev(`window.scrollTo({ top: 0, behavior: 'instant' });`);
    await sleep(600);
    await page.shot("gallery-browse.png");
    await ev(`window.__GALLERY__.api.openDetail('pixelfx:lightning/lightning-strike')`);
    await sleep(500);
    await page.shot("gallery-detail.png");
    await ev(`window.__GALLERY__.api.closeDetail(); window.__GALLERY__.api.openCompare('pixelfx:lightning/lightning-strike')`);
    await sleep(700);
    await page.shot("gallery-compare.png");
    await ev(`window.__GALLERY__.api.closeCompare()`);
    return { screenshots: OUT };
  });

  await check("gallery loads and animates from a simulated GitHub Pages project sub-path over HTTP", async () => {
    const slowEffect = mediaSamples.map((s) => byUid.get(s.uid)).find((e) => e && e.media && !e.media.embedded && e.preview === "offline");
    assert(slowEffect, "no external media sample for slow-loading test");
    const slowSrc = slowEffect.media.src;
    const slowSrcDelayed = slowSrc + "?slow-load-test=1";
    const slashHit = byUid.get("pixelbolt:slash-hit");
    assert(slashHit && slashHit.preview === "offline" && slashHit.media && slashHit.media.src, "slash-hit must be an external offline entry");
    const slashHitSrc = slashHit.media.src;
    const { server, port } = await startStaticServer(ROOT, { delayFor: [slowSrc, slashHitSrc], delayMs: 2000 });
    let subPage = null;
    try {
      const url = `http://127.0.0.1:${port}/gallery/index.html`;
      subPage = await openPage(cdp, url);
      const sev = subPage.evalJs;
      await sleep(800);
      const boot = await sev(`({ cards: document.querySelectorAll('.card').length, total: window.__GALLERY__.data.effects.length, errors: window.__GALLERY_ERRORS__ || [] })`);
      assert(boot.total === effects.length && boot.cards === effects.length, `HTTP sub-path cards ${boot.cards}/${boot.total}`);
      assert(boot.errors.length === 0, "HTTP sub-path page errors: " + boot.errors.join(" | "));
      // 全部斜俯视卡片 + 详情在 HTTP 项目子路径下同样真实换帧（与 file:// 一轮对应）。
      // measure() 遥测在 HTTP 子路径下也取一条代表（优先瀑布：循环 + 背景角色）验证已随构建产物发布。
      const httpTelemetryUid = OBLIQUE_UIDS.includes("code-fx:oblique/waterfall") ? "code-fx:oblique/waterfall" : OBLIQUE_UIDS[0];
      const obliqueHttp = [];
      for (const uid of OBLIQUE_UIDS) {
        await sev(`(() => { const api = window.__GALLERY__.api; api.resetFilters(); api.setSearch(''); api.closeDetail(); api.cardFor(${JSON.stringify(uid)}).el.scrollIntoView({ block: 'center' }); })()`);
        const httpCard = await poll(async () => {
          const s = await sev(`window.__GALLERY__.api.cardState(${JSON.stringify(uid)})`);
          return s && s.active && s.ready ? s : null;
        }, 7000);
        assert(httpCard, `HTTP sub-path ${uid}: card did not start playing`);
        const cardA = await sev(`window.__GALLERY__.api.pixelStats(window.__GALLERY__.api.cardFor(${JSON.stringify(uid)}))`);
        assert(cardA && cardA.opaque > 0, `HTTP sub-path ${uid}: card has no opaque pixels`);
        if (!OBLIQUE_HTTP_DEEP_UIDS.has(uid)) {
          // All 221 cards must boot, become active and paint over the HTTP sub-path; pixel-change/telemetry/detail
          // evidence for the whole registry is covered by the file:// loops above, so this sub-path deep pass uses
          // the bounded representative set only (round-1 + batch-1 + every 25th UID).
          obliqueHttp.push({ uid, sampled: true });
          continue;
        }
        // 自动重播会回绕，按实际像素变化等待而不是单调时钟。
        const cardChanged = await poll(async () => {
          const b = await sev(`window.__GALLERY__.api.pixelStats(window.__GALLERY__.api.cardFor(${JSON.stringify(uid)}))`);
          return b && b.hash !== cardA.hash ? b : null;
        }, 8000);
        assert(cardChanged, `HTTP sub-path ${uid}: card pixels did not change`);
        let telemetryProof = null;
        if (uid === httpTelemetryUid) {
          telemetryProof = await sev(`(() => {
            const player = window.__GALLERY__.api.cardFor(${JSON.stringify(uid)}).player;
            if (!player || typeof player.measure !== 'function') return { missing: true };
            const duration = player.duration;
            const frames = ${JSON.stringify(OBLIQUE_TELEMETRY_PHASES)}.map((phase) => player.measure(duration * phase));
            return {
              effectHashes: frames.map((frame) => frame.effectHash),
              actorHashes: frames.map((frame) => frame.actorHash),
              fullHashes: frames.map((frame) => frame.fullHash),
              counts: frames.map((frame) => frame.counts),
            };
          })()`);
          assert(!telemetryProof.missing, `HTTP sub-path ${uid}: card player is missing measure() telemetry (rebuild gallery/index.html)`);
          assert(new Set(telemetryProof.effectHashes).size > 1, `HTTP sub-path ${uid}: effect body did not change (effectHash ${JSON.stringify(telemetryProof.effectHashes)})`);
          assert(new Set(telemetryProof.actorHashes).size > 1, `HTTP sub-path ${uid}: background actors did not change (actorHash ${JSON.stringify(telemetryProof.actorHashes)})`);
        }
        await sev(`window.__GALLERY__.api.openDetail(${JSON.stringify(uid)})`);
        await sleep(450);
        const detailA = await sev(`(() => { const api = window.__GALLERY__.api; const el = document.querySelector('#detailCanvas'); const d = el.getContext('2d').getImageData(0,0,el.width,el.height).data; let h=0; for (let i=0;i<d.length;i+=4) h=(h*31+d[i]+d[i+1]*3+d[i+2]*7)>>>0; return { h, w: el.width, hgt: el.height, state: api.detailState() }; })()`);
        const detailChanged = await poll(async () => {
          const next = await sev(`(() => { const el = document.querySelector('#detailCanvas'); const d = el.getContext('2d').getImageData(0,0,el.width,el.height).data; let h=0; for (let i=0;i<d.length;i+=4) h=(h*31+d[i]+d[i+1]*3+d[i+2]*7)>>>0; return h; })()`);
          return next !== detailA.h ? next : null;
        }, 8000);
        assert(detailA.state && detailA.state.perspective === "oblique" && detailA.state.controls && detailA.state.controls.visible, `HTTP sub-path ${uid}: detail controls/tags missing`);
        assert(detailA.w === 640 && detailA.hgt === 360, `HTTP sub-path ${uid}: detail integer canvas ${detailA.w}×${detailA.hgt} != 640×360`);
        assert(detailChanged !== null, `HTTP sub-path ${uid}: detail pixels did not change`);
        await sev("window.__GALLERY__.api.closeDetail()");
        obliqueHttp.push({ uid, card: [cardA.hash, cardChanged.hash], detail: [detailA.h, detailChanged], telemetry: telemetryProof });
      }
      await sev("window.scrollTo({ top: 0, behavior: 'instant' })");
      const sample = mediaSamples[0];
      // Deterministic frame tracking on the HTTP copy: wait for the player, then for an actual source-frame change.
      await sev(`(() => { const api = window.__GALLERY__.api; api.resetFilters(); api.closeDetail(); const c = api.cardFor(${JSON.stringify(sample.uid)}); c.el.scrollIntoView({ block: 'center' }); })()`);
      const hReady = await poll(async () => {
        const s = await sev(`window.__GALLERY__.api.cardState(${JSON.stringify(sample.uid)})`);
        return s && s.ready && s.frameIndex !== null ? s : null;
      }, 12000);
      assert(hReady, "HTTP sub-path offline media did not become ready");
      const pixA = await sev(`window.__GALLERY__.api.pixelStats(window.__GALLERY__.api.cardFor(${JSON.stringify(sample.uid)}))`);
      const hChanged = await poll(async () => {
        const s = await sev(`window.__GALLERY__.api.cardState(${JSON.stringify(sample.uid)})`);
        return s && s.frameIndex !== null && s.frameIndex !== hReady.frameIndex ? s : null;
      }, 8000);
      assert(hChanged, "HTTP sub-path card source frame did not change");
      const pixB = await sev(`window.__GALLERY__.api.pixelStats(window.__GALLERY__.api.cardFor(${JSON.stringify(sample.uid)}))`);
      assert(pixA && pixA.opaque > 0, "HTTP sub-path card has no opaque pixels");
      assert(pixA.hash !== pixB.hash, "HTTP sub-path card pixels did not change across source frames");

      // Slow loading: open the detail while the delayed atlas request is still pending, then destroy it before it
      // arrives; the cache must not keep the pending entry alive.
      await sev("window.__GALLERY__.api.closeDetail(); window.scrollTo(0, 0)");
      // Force a URL that is not already cached, so the loading-status assertion is deterministic even if this
      // asset happened to be loaded during the initial viewport paint.
      await sev(`window.__GALLERY__.runtime.offline[${JSON.stringify(slowEffect.uid)}].src = ${JSON.stringify(slowSrcDelayed)}`);
      await sev(`window.__GALLERY__.api.openDetail(${JSON.stringify(slowEffect.uid)})`);
      await sleep(180);
      const loadingStatus = await sev("window.__GALLERY__.api.detailState().status");
      assert(/加载离线预览媒体/.test(loadingStatus), `slow media loading status not shown: "${loadingStatus}"`);
      await sev("window.__GALLERY__.api.closeDetail()");
      const pendingGone = await poll(async () => {
        const st = await sev("window.__GALLERY__.api.atlasStats()");
        return !st.entries.some((x) => x.src === slowSrcDelayed) ? st : null;
      }, 5000);
      assert(pendingGone, "loading atlas was not evicted after detail was destroyed mid-load");
      // Same for an offscreen card destroyed before its media is ready.
      await sev(`(() => { const c = window.__GALLERY__.api.cardFor(${JSON.stringify(slowEffect.uid)}); c.el.scrollIntoView({ block: 'center' }); })()`);
      await sleep(180);
      await sev("window.scrollTo(0, 0)");
      const cardPendingGone = await poll(async () => {
        const st = await sev("window.__GALLERY__.api.atlasStats()");
        return !st.entries.some((x) => x.src === slowSrcDelayed) ? st : null;
      }, 5000);
      assert(cardPendingGone, "loading atlas was not evicted after card left viewport mid-load");
      // Reopen after both aborted loads: the slow media must reload, show a ready state and animate.
      await sev(`window.__GALLERY__.api.openDetail(${JSON.stringify(slowEffect.uid)})`);
      const slowReady = await poll(async () => {
        const s = await sev("window.__GALLERY__.api.detailState()");
        return s && s.ready && s.frameIndex !== null ? s : null;
      }, 12000);
      assert(slowReady, "slow media did not reload after aborted loads");
      const slowChanged = await poll(async () => {
        const s = await sev("window.__GALLERY__.api.detailState()");
        return s && s.frameIndex !== null && s.frameIndex !== slowReady.frameIndex ? s : null;
      }, 8000);
      assert(slowChanged, "slow media did not animate after reload");
      const slowStatus = await sev("document.querySelector('#detailStatus').textContent");
      assert(!/缺失/.test(slowStatus), `slow media unexpectedly reports missing: ${slowStatus}`);
      await sev("window.__GALLERY__.api.closeDetail()");

      // Short one-shot with delayed media: neither card nor detail may advance/end while the atlas is loading.
      assert(slashHit.duration > 0 && slashHit.duration < 1, `slash-hit duration ${slashHit.duration} should be a short one-shot`);
      let timingPage = null;
      let detailPage = null;
      let shortTiming = null;
      try {
        timingPage = await openPage(cdp, url);
        const tev = timingPage.evalJs;
        await tev("(() => { const cb = document.querySelector('#autoreplay'); cb.checked = false; cb.dispatchEvent(new Event('change')); })()");
        await tev(`(() => { const api = window.__GALLERY__.api; api.closeDetail(); api.resetFilters(); api.cardFor(${JSON.stringify(slashHit.uid)}).el.scrollIntoView({ block: 'center' }); })()`);
        await sleep(300);
        const cardEarly = await tev(`window.__GALLERY__.api.cardState(${JSON.stringify(slashHit.uid)})`);
        await sleep(1200);
        const cardStillLoading = await tev(`window.__GALLERY__.api.cardState(${JSON.stringify(slashHit.uid)})`);
        assert(cardEarly && cardEarly.ready === false && /加载/.test(cardEarly.status || ""), `short card should still show loading, got ${JSON.stringify(cardEarly)}`);
        assert(cardStillLoading && cardStillLoading.ready === false, `short card media became ready too early: ${JSON.stringify(cardStillLoading)}`);
        assert(cardStillLoading.clock < 0.01 && cardStillLoading.ended === false, `card advanced before media ready: ${JSON.stringify(cardStillLoading)}`);
        const cardReady = await poll(async () => {
          const s = await tev(`window.__GALLERY__.api.cardState(${JSON.stringify(slashHit.uid)})`);
          return s && s.ready && s.frameIndex !== null ? s : null;
        }, 12000);
        assert(cardReady, "delayed short card media never became ready");
        const cardChanged = await poll(async () => {
          const s = await tev(`window.__GALLERY__.api.cardState(${JSON.stringify(slashHit.uid)})`);
          return s && s.frameIndex !== null && s.frameIndex !== cardReady.frameIndex ? s : null;
        }, 4000);
        assert(cardChanged, "delayed short card did not animate after ready");
        const cardEnded = await poll(async () => {
          const s = await tev(`window.__GALLERY__.api.cardState(${JSON.stringify(slashHit.uid)})`);
          return s && s.ended ? s : null;
        }, 5000);
        assert(cardEnded, "delayed short card did not end after playing from the start");

        detailPage = await openPage(cdp, url);
        const dev = detailPage.evalJs;
        await dev("(() => { const cb = document.querySelector('#autoreplay'); cb.checked = false; cb.dispatchEvent(new Event('change')); })()");
        await dev(`window.__GALLERY__.api.openDetail(${JSON.stringify(slashHit.uid)})`);
        await sleep(300);
        const detailEarly = await dev("window.__GALLERY__.api.detailState()");
        await sleep(1200);
        const detailStillLoading = await dev("window.__GALLERY__.api.detailState()");
        assert(detailEarly && detailEarly.ready === false && /加载/.test(detailEarly.status || ""), `short detail should still show loading, got ${JSON.stringify(detailEarly)}`);
        assert(detailStillLoading && detailStillLoading.ready === false, `short detail media became ready too early: ${JSON.stringify(detailStillLoading)}`);
        assert(detailStillLoading.time < 0.01 && detailStillLoading.ended === false, `detail advanced/ended before media ready: ${JSON.stringify(detailStillLoading)}`);
        const detailReady = await poll(async () => {
          const s = await dev("window.__GALLERY__.api.detailState()");
          return s && s.ready && s.frameIndex !== null ? s : null;
        }, 12000);
        assert(detailReady, "delayed short detail media never became ready");
        const detailChanged = await poll(async () => {
          const s = await dev("window.__GALLERY__.api.detailState()");
          return s && s.frameIndex !== null && s.frameIndex !== detailReady.frameIndex ? s : null;
        }, 4000);
        assert(detailChanged, "delayed short detail did not animate after ready");
        const detailEnded = await poll(async () => {
          const s = await dev("window.__GALLERY__.api.detailState()");
          return s && s.ended ? s : null;
        }, 5000);
        assert(detailEnded, "delayed short detail did not end after playing from the start");
        await detailPage.shot("gallery-short-slow-detail.png");
        await dev("window.__GALLERY__.api.closeDetail()");
        shortTiming = {
          duration: slashHit.duration,
          cardEarly: { ready: cardEarly.ready, clock: cardEarly.clock, status: cardEarly.status },
          cardStillLoading: { ready: cardStillLoading.ready, clock: cardStillLoading.clock, ended: cardStillLoading.ended },
          cardFrames: [cardReady.frameIndex, cardChanged.frameIndex],
          cardEnded: true,
          detailEarly: { ready: detailEarly.ready, time: detailEarly.time, status: detailEarly.status },
          detailStillLoading: { ready: detailStillLoading.ready, time: detailStillLoading.time, ended: detailStillLoading.ended },
          detailFrames: [detailReady.frameIndex, detailChanged.frameIndex],
          detailEnded: true,
        };
      } finally {
        if (detailPage) await detailPage.close();
        if (timingPage) await timingPage.close();
      }
      const requests = cdp.events
        .filter((e) => e.method === "Network.requestWillBeSent" && e.sessionId === subPage.sessionId)
        .map((e) => e.params.request.url);
      const external = requests.filter((u) => /^https?:/i.test(u) && !u.startsWith(`http://127.0.0.1:${port}/`));
      assert(external.length === 0, "HTTP sub-path made third-party requests: " + external.slice(0, 5).join(", "));
      const mediaRequests = requests.filter((u) => /\/gallery\/media\/.*\.png$/.test(u));
      const indexRequests = requests.filter((u) => /\/gallery\/index\.html$/.test(u));
      assert(indexRequests.length === 1, `expected one index.html request, got ${indexRequests.length}`);
      assert(mediaRequests.length >= 1, "expected lazy media requests from relative paths");
      await subPage.shot("gallery-http-subpath.png");
      return { url, initialRequests: requests.length, mediaRequests: mediaRequests.length, external: external.length, short: shortTiming, oblique: obliqueHttp };
    } finally {
      if (subPage) await subPage.close();
      server.close();
    }
  });

  await page.close();

  // WebGL2 unavailable: realistic entries degrade, every other source keeps playing.
  console.log("[gallery-test] browser checks (WebGL2 unavailable fallback)");
  const fallback = await openPage(cdp, fileUrl, {
    initScript: `(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
        return orig.call(this, type, ...args);
      };
    })();`,
  });
  const fev = fallback.evalJs;
  await check("WebGL2-unavailable degradation keeps the rest of the gallery working", async () => {
    const r = await fev(`(async () => {
      const api = window.__GALLERY__.api;
      await new Promise((res) => setTimeout(res, 600));
      const webgl = window.__GALLERY__.state.webgl;
      const card = api.cardFor('pixelfx:lightning/lightning-strike');
      card.el.scrollIntoView({ block: 'center' });
      await new Promise((res) => setTimeout(res, 700));
      const pix = api.pixelStats(card);
      const jeff = api.cardFor('jeff-fx-forge:flying_dragon');
      jeff.el.scrollIntoView({ block: 'center' });
      await new Promise((res) => setTimeout(res, 900));
      const jeffPix = api.pixelStats(jeff);
      const realistic = document.querySelector('.card[data-style="realistic"][data-preview="live"]');
      realistic.scrollIntoView({ block: 'center' });
      await new Promise((res) => setTimeout(res, 700));
      const status = realistic.querySelector('.media-status') ? realistic.querySelector('.media-status').textContent : '';
      const sourcesVisible = document.querySelectorAll('#sources .srcrow').length;
      return { webgl, pix, jeffPix, status, sourcesVisible };
    })()`);
    assert(r.webgl && r.webgl.ok === false, "detectWebgl2 should report unavailable in the fallback page");
    assert(r.pix && r.pix.opaque > 0, "pixelfx playback stopped when WebGL2 is unavailable");
    assert(r.jeffPix && r.jeffPix.opaque > 0, "Jeff FX playback stopped when WebGL2 is unavailable");
    assert(/WebGL2 不可用/.test(r.status), "realistic card did not show a WebGL2-unavailable status: " + r.status);
    assert(r.sourcesVisible > 0, "source/project index did not render");
    return { reason: r.webgl.reason, status: r.status };
  });
  await fallback.close();

  const finalErrors = cdp.errors.filter((e) => !/__missing_preview_test__\.png/.test(String(e)) && !/ERR_FILE_NOT_FOUND/.test(String(e)));
  await check("no runtime JS errors during the whole session", () => {
    assert(finalErrors.length === 0, finalErrors.slice(0, 6).join(" | "));
    return `${finalErrors.length} unexpected errors (missing-media probe excluded)`;
  });
} finally {
  try { cdp && cdp.ws.close(); } catch { /* ignore */ }
  try { proc.kill(); } catch { /* ignore */ }
  await sleep(400);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
}

const summary = {
  ok: failures.length === 0,
  passed: results.filter((r) => r.ok).length,
  failed: failures.length,
  failures,
  results,
  evidence: OUT,
  node: process.version,
  chrome,
};
writeFileSync(join(OUT, "results.json"), JSON.stringify(summary, null, 1) + "\n");
console.log("\n[gallery-test] " + (summary.ok ? "PASS" : "FAIL") + ` (${summary.passed}/${results.length}) · evidence: ${OUT}`);
if (!summary.ok) {
  console.error("[gallery-test] failures:\n  - " + failures.join("\n  - "));
  process.exit(1);
}
process.exit(0);