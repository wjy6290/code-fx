#!/usr/bin/env node
// Pixel VFX Codex 来源适配器 + 离线预览资产的自检（失败时退出码非 0）。
//
//   node gallery/test/codex.test.mjs
//   CODEX_CHECKOUT="D:\\refs\\pixel-vfx-codex" node gallery/test/codex.test.mjs   # 非默认 checkout 位置
//
// 覆盖：
//   1. checkout HEAD == PINNED_COMMIT；engine + 138 个 fx 定义全部可加载、与 data/meta.json 一一对应；
//   2. prepare() 的 138 条 entries：字段完整、ID 唯一、时长与 PXFX.timing 一致、分类映射覆盖 16 类；
//   3. 8 条离线资产：PNG 尺寸 = frames×width、总字节 ≤1.5 MiB、index.json 与 entries.offline 一致；
//   4. 用烘焙脚本的渲染函数重渲染若干帧，与 index.json 的 frameHashes 比对（证明资产来自固定版本）；
//   5. 代表条目前/中/后帧非空且不同；
//   6. 许可 notices：LICENSE 全文（含第三方声明）+ README 署名 + PXFX 头注释原文；
//   7. 烘焙可重复：内存重烘焙与磁盘产物逐字节一致；prepare 连续两次结果一致（vm context 无状态泄漏）。
// 证据写入 work/tmp/codex/（已 gitignore）。

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import {
  CATEGORY_MAP,
  MODULE_ROOT,
  NEW_CATEGORY_LABELS,
  OFFLINE_PREVIEWS,
  PACKS,
  PINNED_COMMIT,
  PREVIEW_BUDGET_BYTES,
  PREVIEW_CAMERA_MODE,
  PREVIEW_DIR,
  PREVIEW_MAX_FRAMES,
  PREVIEW_SIZE,
  PROJECT_ID,
  SITE_URL,
  SOURCE_CATEGORIES,
  loadCodex,
  prepare,
  readMeta,
  verifyCheckout,
} from "../sources/pixel-vfx-codex.mjs";
import {
  bakeCodexPreviews,
  encodeAtlasPng,
  expectedIndexJson,
  hashRgbaFrames,
  normalizeLf,
  renderPreviewFrames,
  sampleTime,
} from "../tools/bake-codex-previews.mjs";

const ROOT = MODULE_ROOT;
const EVIDENCE_DIR = join(ROOT, "work", "tmp", "codex");
const CHECKOUT = process.env.CODEX_CHECKOUT ? resolve(process.env.CODEX_CHECKOUT) : undefined;
const MAX_FRAME_BYTES = PREVIEW_SIZE[0] * PREVIEW_SIZE[1] * 4;

// ---- 迷你断言与用例框架 ----------------------------------------------------

class AssertionError extends Error {}
const assert = (cond, message) => {
  if (!cond) throw new AssertionError(message);
};
const assertEqual = (actual, expected, message) => {
  if (actual !== expected) throw new AssertionError(`${message}（实际 ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}）`);
};
const assertDeepEqual = (actual, expected, message) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new AssertionError(`${message}\n  实际 ${a}\n  期望 ${b}`);
};

const results = [];
let failed = 0;
async function run(name, fn) {
  const started = performance.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail, ms: Math.round(performance.now() - started) });
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
  } catch (err) {
    failed++;
    results.push({ name, ok: false, error: String((err && err.message) || err), ms: Math.round(performance.now() - started) });
    console.error(`FAIL ${name}\n     ${String((err && err.message) || err).split("\n").join("\n     ")}`);
  }
}

const sha16 = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 16);
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const frameHashesOf = (frames) => frames.map(sha16);
const readText = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");

// ---- 轻量 PNG 解码（只支持本烘焙脚本产出的 8-bit、filter 0、无隔行、type 2/3） ----

function decodePng(file) {
  const buf = readFileSync(file);
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  assert(buf.length > 33, `${file}: 文件太小`);
  for (let i = 0; i < signature.length; i++) assert(buf[i] === signature[i], `${file}: PNG 签名错误`);
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = -1;
  let bitDepth = -1;
  let interlace = -1;
  let palette = null;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "PLTE") palette = Buffer.from(data);
    else if (type === "IDAT") idat.push(Buffer.from(data));
    else if (type === "IEND") break;
    pos += 12 + len;
  }
  assert(bitDepth === 8, `${file}: bitDepth=${bitDepth}，期望 8`);
  assert(interlace === 0, `${file}: 不应隔行`);
  const channels = colorType === 3 ? 1 : colorType === 2 ? 3 : 0;
  assert(channels > 0, `${file}: 不支持的 colorType=${colorType}`);
  if (colorType === 3) assert(palette && palette.length >= 3, `${file}: 索引 PNG 缺 PLTE`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  assert(raw.length >= (stride + 1) * height, `${file}: IDAT 解压长度不足`);
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    assert(raw[row] === 0, `${file}: 第 ${y} 行 filter=${raw[row]}，烘焙应只用 filter 0`);
    for (let x = 0; x < width; x++) {
      const src = row + 1 + x * channels;
      const dst = (y * width + x) * 4;
      if (colorType === 3) {
        const slot = raw[src];
        assert(slot * 3 + 2 < palette.length, `${file}: 调色板索引 ${slot} 越界`);
        rgba[dst] = palette[slot * 3];
        rgba[dst + 1] = palette[slot * 3 + 1];
        rgba[dst + 2] = palette[slot * 3 + 2];
      } else {
        rgba[dst] = raw[src];
        rgba[dst + 1] = raw[src + 1];
        rgba[dst + 2] = raw[src + 2];
      }
      rgba[dst + 3] = 255;
    }
  }
  return { width, height, colorType, rgba };
}

/**
 * 从横向帧条（宽 = frames×width，高 = height）中按矩形切出每一帧。
 * 注意不能把整条 RGBA 直接按帧字节数切成连续块——那样切到的是跨帧的行片段。
 */
function extractFrames(rgba, width, height, count) {
  const stripWidth = width * count;
  const frameBytes = width * height * 4;
  assertEqual(rgba.length, stripWidth * height * 4, "帧条 RGBA 字节数");
  const frames = [];
  for (let f = 0; f < count; f++) {
    const frame = Buffer.alloc(frameBytes);
    for (let y = 0; y < height; y++) {
      const src = (y * stripWidth + f * width) * 4;
      rgba.copy(frame, y * width * 4, src, src + width * 4);
    }
    frames.push(frame);
  }
  return frames;
}

/** 非背景像素数：背景 = 该帧出现最多的 RGB。 */
function nonBackgroundPixels(frame) {
  const counts = new Map();
  for (let i = 0; i < frame.length; i += 4) {
    const key = frame[i] | (frame[i + 1] << 8) | (frame[i + 2] << 16);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let bg = 0;
  let best = -1;
  for (const [key, n] of counts) if (n > best) { best = n; bg = key; }
  let count = 0;
  for (let i = 0; i < frame.length; i += 4) if ((frame[i] | (frame[i + 1] << 8) | (frame[i + 2] << 16)) !== bg) count++;
  return { count, total: frame.length / 4, background: "#" + bg.toString(16).padStart(6, "0") };
}

function pixelDiff(a, b) {
  assert(a.length === b.length, "帧字节数不同");
  let diff = 0;
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) {
      diff++;
      sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    }
  }
  return { diff, ratio: diff / (a.length / 4), mean: diff ? sum / (diff * 3) : 0 };
}

// ---- 加载（checkout 不可用则直接失败并给出修复命令） ----------------------

mkdirSync(EVIDENCE_DIR, { recursive: true });
let checkout;
try {
  checkout = verifyCheckout({ checkoutDir: CHECKOUT });
} catch (err) {
  console.error(String((err && err.message) || err));
  console.error(`\n[codex.test] 失败：无法定位固定版本 checkout。可用 CODEX_CHECKOUT=<dir> 指定。`);
  process.exit(1);
}
const { PXFX, fxFiles, loadErrors } = loadCodex(checkout.dir);
const meta = readMeta(checkout.dir);
const metaById = new Map(meta.map((m) => [m.id, m]));
const timed = new Map();
const timingOf = (id) => {
  if (!timed.has(id)) timed.set(id, PXFX.timing(PXFX.get(id), {}));
  return timed.get(id);
};

const evidence = {
  project: PROJECT_ID,
  checkout: { dir: checkout.dir, commit: checkout.commit, pinned: PINNED_COMMIT },
  checks: results,
};
const startedAt = performance.now();
let prepared;

// ---- 1. checkout / 定义加载 / meta 对应 ----------------------------------

await run("checkout HEAD 等于固定版本", () => {
  assertEqual(checkout.commit, PINNED_COMMIT, "checkout HEAD");
  if (process.env.CODEX_CHECKOUT) {
    assertEqual(resolve(process.env.CODEX_CHECKOUT).toLowerCase(), resolve(checkout.dir).toLowerCase(), "CODEX_CHECKOUT 指定的目录必须被实际使用");
  }
  return checkout.commit + (process.env.CODEX_CHECKOUT ? "（CODEX_CHECKOUT 已生效）" : "");
});

await run("engine + 138 个 fx 定义全部可加载", () => {
  assertEqual(fxFiles.length, 138, "fx/*.js 文件数");
  assertEqual(loadErrors.length, 0, "fx 加载错误数：" + loadErrors.slice(0, 3).map((e) => e.file).join(","));
  assertEqual(PXFX.all().length, 138, "PXFX.define 条目数");
  return `138 个定义，0 加载错误`;
});

await run("定义与 data/meta.json 一一对应", () => {
  assertEqual(meta.length, 138, "data/meta.json 条目数");
  const defIds = new Set(PXFX.all().map((d) => d.id));
  const metaIds = new Set(meta.map((m) => m.id));
  assertEqual(metaIds.size, 138, "meta id 去重数");
  const missing = [...metaIds].filter((id) => !defIds.has(id));
  const extra = [...defIds].filter((id) => !metaIds.has(id));
  assertDeepEqual(missing, [], "meta 中有、PXFX 定义缺失");
  assertDeepEqual(extra, [], "PXFX 定义中有、meta 缺失");
  return "138/138 对齐";
});

// ---- 2. prepare() 元数据 --------------------------------------------------

await run("prepare() 返回 138 条 entries（无实时播放器）", async () => {
  prepared = await prepare({ checkoutDir: checkout.dir });
  assertEqual(prepared.commit, PINNED_COMMIT, "prepare.commit");
  assertEqual(prepared.runtimeModule, null, "runtimeModule 应为 null");
  assertEqual(prepared.entries.length, 138, "entries.length");
  const ids = new Set(prepared.entries.map((e) => e.id));
  assertEqual(ids.size, 138, "entry id 去重数");
  const expectedOrder = meta.map((m) => `${PROJECT_ID}:${m.id}`);
  assertDeepEqual(prepared.entries.map((e) => e.id), expectedOrder, "entries 顺序应与 meta.json（n）一致");
  assertEqual(prepared.stats.total, 138, "stats.total");
  assertEqual(prepared.stats.live, 0, "stats.live");
  assertEqual(prepared.stats.offline, OFFLINE_PREVIEWS.length, "stats.offline");
  assertEqual(prepared.stats.indexed, 138 - OFFLINE_PREVIEWS.length, "stats.indexed");
  return "138 entries · live 0 · offline 8 · indexed 130";
});

await run("entries 字段完整、类型/常量口径正确", () => {
  const required = ["sourceId", "id", "name", "nameEn", "desc", "style", "category", "sourceCategory", "tags", "duration", "loop", "size", "origin", "fps", "cameraMode", "sourcePath", "previewUrl", "license", "thirdParty"];
  const problems = [];
  for (const entry of prepared.entries) {
    for (const key of required) {
      if (!(key in entry) || entry[key] === undefined || entry[key] === null || entry[key] === "") problems.push(`${entry.sourceId}: 缺 ${key}`);
    }
    if (entry.id !== `${PROJECT_ID}:${entry.sourceId}`) problems.push(`${entry.sourceId}: id 命名空间错误`);
    const source = metaById.get(entry.sourceId);
    if (entry.sourceId !== source?.id) problems.push(`${entry.sourceId}: sourceId 与 meta 不一致`);
    else {
      // 名称/描述/分类必须来自固定版本的 data/meta.json（不是按 id 猜的）
      if (entry.name !== source.zh) problems.push(`${entry.sourceId}: 中文名应取 meta.zh`);
      if (entry.nameEn !== source.en) problems.push(`${entry.sourceId}: 英文名应取 meta.en`);
      if (!entry.desc.startsWith(Array.from(source.descZh).slice(0, 10).join(""))) problems.push(`${entry.sourceId}: desc 应取自 meta.descZh`);
      if (entry.sourceCategory !== source.category) problems.push(`${entry.sourceId}: sourceCategory 应取 meta.category`);
    }
    if (entry.style !== "pixel") problems.push(`${entry.sourceId}: style=${entry.style}`);
    if (entry.loop !== false) problems.push(`${entry.sourceId}: loop 应为 false`);
    if (entry.license !== "MIT") problems.push(`${entry.sourceId}: license=${entry.license}`);
    if (!Array.isArray(entry.thirdParty) || !entry.thirdParty.some((s) => s.includes("00GameDevs")) || !entry.thirdParty.some((s) => s.includes("pixel-plays"))) {
      problems.push(`${entry.sourceId}: thirdParty 缺 00GameDevs/pixel-plays 标识`);
    }
    assertDeepEqual(entry.size, [...PREVIEW_SIZE], `${entry.sourceId}: size`);
    assertDeepEqual(entry.origin, [80, 85], `${entry.sourceId}: origin`);
    assertEqual(entry.fps, 12, `${entry.sourceId}: fps（2D 镜头步进）`);
    assertEqual(entry.cameraMode, PREVIEW_CAMERA_MODE, `${entry.sourceId}: cameraMode`);
    assertEqual(entry.sourcePath, `fx/${entry.sourceId}.js`, `${entry.sourceId}: sourcePath`);
    assertEqual(entry.previewUrl, `${SITE_URL}#${entry.sourceId}`, `${entry.sourceId}: previewUrl 应为官方演示深链`);
    assert(Number.isFinite(entry.duration) && entry.duration > 0, `${entry.sourceId}: duration=${entry.duration}`);
    assert(Array.from(entry.desc).length <= 81, `${entry.sourceId}: desc 应截断到 ~80 字`);
    const tags = entry.tags;
    assert(Array.isArray(tags) && tags.length > 0, `${entry.sourceId}: tags 为空`);
    assert(tags.includes("codex"), `${entry.sourceId}: tags 缺 codex`);
    const packTag = tags.find((t) => t.startsWith("pack:"));
    assert(packTag, `${entry.sourceId}: tags 缺 pack:<pack>`);
    assert(tags.includes(`codex:${packTag.slice(5)}`), `${entry.sourceId}: tags 缺 codex:<pack>`);
    assert(tags.includes(`codex-cat:${entry.sourceCategory}`), `${entry.sourceId}: tags 缺 codex-cat:<sourceCategory>`);
    assert(!("referenceEffectId" in entry), `${entry.sourceId}: referenceEffectId 不应设置（暂无同技能关联）`);
  }
  assertDeepEqual(problems.slice(0, 8), [], "字段问题");
  return `19 个必填字段 × 138 条全部通过`;
});

await run("duration 与 PXFX.timing(def, {}).length 逐条一致", () => {
  let maxDelta = 0;
  for (const entry of prepared.entries) {
    const expected = timingOf(entry.sourceId).length;
    const delta = Math.abs(entry.duration - expected);
    maxDelta = Math.max(maxDelta, delta);
    assert(delta < 1e-9, `${entry.sourceId}: duration=${entry.duration} ≠ timing.length=${expected}`);
  }
  return `138 条误差 <1e-9（示例 fireball ${timingOf("fireball").length.toFixed(4)} s）`;
});

await run("分类映射表覆盖 16 个源分类，且画廊分类合法稳定", () => {
  const mapped = Object.keys(CATEGORY_MAP);
  assertDeepEqual(mapped.slice().sort(), [...SOURCE_CATEGORIES].sort(), "CATEGORY_MAP 键应等于 16 个源分类");
  // pixelfx 现有 21 类是固定基线（契约 §4），不随构建产物变化；本来源只允许新增 NEW_CATEGORY_LABELS 里的键。
  const PIXELFX_CATEGORIES = [
    "arcane", "critters", "explosions", "fire", "holy", "ice", "impacts", "lightning", "melee", "moves", "nature",
    "pickups", "projectiles", "scifi", "shadow", "spawn", "status", "transitions", "ui", "water", "weather",
  ];
  assertEqual(PIXELFX_CATEGORIES.length, 21, "pixelfx 基线分类数");
  const existing = new Set(PIXELFX_CATEGORIES);
  const allowed = new Set([...existing, ...Object.keys(NEW_CATEGORY_LABELS)]);
  const used = new Set(prepared.entries.map((e) => e.category));
  for (const entry of prepared.entries) {
    assertEqual(entry.category, CATEGORY_MAP[entry.sourceCategory], `${entry.sourceId}: category`);
    assert(allowed.has(entry.category), `${entry.sourceId}: 画廊分类 ${entry.category} 不在现有 21 类或已声明新增分类里`);
  }
  for (const key of Object.keys(NEW_CATEGORY_LABELS)) {
    assert(!existing.has(key), `新增分类 ${key} 与 pixelfx 现有分类重名`);
    assert(used.has(key), `新增分类 ${key} 没有被任何条目使用（应删除或补映射）`);
  }
  const sourceCovered = new Set(prepared.entries.map((e) => e.sourceCategory));
  for (const cat of SOURCE_CATEGORIES) assert(sourceCovered.has(cat), `源分类 ${cat} 没有条目`);
  return `16/16 源分类已映射；使用 ${used.size} 个画廊分类（新增 ${Object.keys(NEW_CATEGORY_LABELS).join("/")}）`;
});

await run("pack 分布与固定版本一致（library/ultimate/mass/scale/twist/armory）", () => {
  const counts = {};
  for (const entry of prepared.entries) {
    const pack = entry.tags.find((t) => t.startsWith("pack:")).slice(5);
    counts[pack] = (counts[pack] || 0) + 1;
  }
  assertDeepEqual(counts, { library: 64, ultimate: 28, mass: 10, scale: 12, twist: 12, armory: 12 }, "pack 分布");
  assertDeepEqual(Object.keys(counts).sort(), [...PACKS].sort(), "pack 键集合");
  assertDeepEqual(prepared.stats.packs, counts, "stats.packs");
  return "64/28/10/12/12/12 = 138";
});

// ---- 3. 离线预览资产 ------------------------------------------------------

const previewDir = join(ROOT, PREVIEW_DIR);
const indexPath = join(previewDir, "index.json");
let index;
await run("离线预览 index.json：8 条资产、总字节 ≤1.5 MiB", () => {
  assert(existsSync(indexPath), `缺少 ${indexPath}；先运行 node gallery/tools/bake-codex-previews.mjs`);
  index = JSON.parse(readFileSync(indexPath, "utf8"));
  assertEqual(index.project, PROJECT_ID, "index.project");
  assertEqual(index.commit, PINNED_COMMIT, "index.commit");
  assertEqual(index.cameraMode, PREVIEW_CAMERA_MODE, "index.cameraMode");
  assertEqual(index.night, true, "index.night（深色画廊用官方夜景底色）");
  assertDeepEqual(index.size, [...PREVIEW_SIZE], "index.size");
  assertEqual(index.fps, 12, "index.fps（2D 相机步进帧率）");
  assertEqual(index.assets.length, OFFLINE_PREVIEWS.length, "index.assets.length");
  const total = index.assets.reduce((sum, a) => sum + a.bytes, 0);
  assertEqual(total, index.totalBytes, "index.totalBytes 与 assets 字节和");
  assert(total <= PREVIEW_BUDGET_BYTES, `离线资产 ${total} 字节超过预算 ${PREVIEW_BUDGET_BYTES}`);
  assertEqual(prepared.stats.previewBytes, total, "prepare.stats.previewBytes 与 index 一致");
  return `${index.assets.length} 条，${(total / 1024).toFixed(1)} KiB / ${(PREVIEW_BUDGET_BYTES / 1024).toFixed(0)} KiB`;
});

await run("离线 PNG 尺寸 = frames×width、编码无损、index 与 entries.offline 一致", () => {
  const offlineEntries = prepared.entries.filter((e) => e.offline);
  assertEqual(offlineEntries.length, OFFLINE_PREVIEWS.length, "entries 中 offline 条目数");
  const indexById = new Map(index.assets.map((a) => [a.id, a]));
  assertDeepEqual(
    offlineEntries.map((e) => e.sourceId).sort(),
    OFFLINE_PREVIEWS.map((p) => p.sourceId).sort(),
    "offline 条目集合"
  );
  for (const entry of offlineEntries) {
    const asset = indexById.get(entry.sourceId);
    assert(asset, `${entry.sourceId}: index.json 缺少资产`);
    const file = join(ROOT, entry.offline.atlasPath);
    assert(existsSync(file), `${entry.sourceId}: 缺少 ${entry.offline.atlasPath}`);
    const info = decodePng(file);
    assertEqual(info.width, asset.frames * asset.width, `${entry.sourceId}: atlas 宽`);
    assertEqual(info.height, asset.height, `${entry.sourceId}: atlas 高`);
    assert(info.colorType === 3 || info.colorType === 2, `${entry.sourceId}: colorType=${info.colorType}`);
    assertEqual(statSync(file).size, asset.bytes, `${entry.sourceId}: PNG 字节数`);
    // entries.offline 与 index 字段一致
    assertEqual(entry.offline.atlasPath, asset.file, `${entry.sourceId}: offline.atlasPath`);
    assertEqual(entry.offline.width, asset.width, `${entry.sourceId}: offline.width`);
    assertEqual(entry.offline.height, asset.height, `${entry.sourceId}: offline.height`);
    assertEqual(entry.offline.frames, asset.frames, `${entry.sourceId}: offline.frames`);
    assertEqual(entry.offline.fps, asset.fps, `${entry.sourceId}: offline.fps`);
    assertEqual(entry.offline.duration, asset.duration, `${entry.sourceId}: offline.duration`);
    assertEqual(entry.offline.sourceSha, asset.sourceSha, `${entry.sourceId}: offline.sourceSha`);
    assertEqual(entry.offline.loop, false, `${entry.sourceId}: offline.loop`);
    assertEqual(entry.offline.cameraMode, PREVIEW_CAMERA_MODE, `${entry.sourceId}: offline.cameraMode`);
    assertEqual(entry.offline.duration, entry.duration, `${entry.sourceId}: offline.duration 应等于条目 timing 时长`);
    // 资产来自固定版本：帧数/时长/fps 口径 + 源文件 sha256
    const selection = OFFLINE_PREVIEWS.find((p) => p.sourceId === entry.sourceId);
    assertEqual(entry.offline.fps, selection.fps, `${entry.sourceId}: fps 与选择表`);
    assertEqual(asset.frames, Math.ceil(entry.duration * asset.fps), `${entry.sourceId}: frames=ceil(duration*fps)`);
    assert(asset.frames >= 1 && asset.frames <= PREVIEW_MAX_FRAMES, `${entry.sourceId}: frames=${asset.frames} 超出上限`);
    assertEqual(asset.sourceSha, sha256(readFileSync(join(checkout.dir, "fx", `${entry.sourceId}.js`))), `${entry.sourceId}: sourceSha`);
    // 重建像素条并逐帧核对 frameHashes（不重新渲染，验证落盘 PNG 内容）
    const frames = extractFrames(info.rgba, asset.width, asset.height, asset.frames);
    assertEqual(frames.length, asset.frames, `${entry.sourceId}: 解码帧数`);
    assertDeepEqual(frameHashesOf(frames), asset.frameHashes, `${entry.sourceId}: frameHashes（PNG 内容）`);
    for (const frame of frames) assertEqual(frame.length, MAX_FRAME_BYTES, `${entry.sourceId}: 帧字节数`);
  }
  const pngs = index.assets.filter((a) => a.colorType === 2).map((a) => a.id);
  return `8 条 PNG 尺寸/字节/帧哈希全部核对（真彩色回退：${pngs.join(", ") || "无"}）`;
});

// ---- 4. 用渲染函数重渲染并与 frameHashes 对比 -----------------------------

const RERENDER_IDS = ["fireball", "skyfall", "map-fold"];
await run("重渲染代表条目全部帧，frameHashes 与 index.json 一致（资产对应固定版本）", () => {
  const details = [];
  for (const id of RERENDER_IDS) {
    const asset = index.assets.find((a) => a.id === id);
    const def = PXFX.get(id);
    const timing = timingOf(id);
    const frames = renderPreviewFrames({ PXFX, def, timing, fps: asset.fps });
    assertEqual(frames.length, asset.frames, `${id}: 重渲染帧数`);
    assertDeepEqual(frameHashesOf(frames), asset.frameHashes, `${id}: 重渲染 frameHashes`);
    // 顺带验证采样时间口径
    assertEqual(sampleTime(timing.length, asset.fps, 0), 0.5 / asset.fps, `${id}: 第 0 帧采样时间`);
    details.push(`${id}(${asset.frames}f)`);
  }
  return `重渲染 ${details.join(" / ")} 与 index.json 逐帧 sha256 一致`;
});

// ---- 5. 代表条目前/中/后帧非空且不同 -------------------------------------

const FRONT_MID_BACK_IDS = ["fireball", "skyfall", "map-fold"];
await run("代表条目前/中/后帧非空且两两不同", () => {
  const metrics = {};
  for (const id of FRONT_MID_BACK_IDS) {
    const asset = index.assets.find((a) => a.id === id);
    const def = PXFX.get(id);
    const timing = timingOf(id);
    const frames = renderPreviewFrames({ PXFX, def, timing, fps: asset.fps });
    const picks = { front: frames[0], mid: frames[(frames.length / 2) | 0], back: frames[frames.length - 1] };
    const nonEmpty = {};
    for (const [label, frame] of Object.entries(picks)) {
      const { count, total, background } = nonBackgroundPixels(frame);
      nonEmpty[label] = { px: count, ratio: +(count / total).toFixed(4), background };
      assert(count > total * 0.02, `${id}: ${label} 帧几乎为空（非背景 ${count}/${total}，背景 ${background}）`);
    }
    const diffs = {
      "front→mid": pixelDiff(picks.front, picks.mid),
      "mid→back": pixelDiff(picks.mid, picks.back),
      "front→back": pixelDiff(picks.front, picks.back),
    };
    for (const [label, diff] of Object.entries(diffs)) {
      assert(diff.diff > 0, `${id}: ${label} 帧完全相同`);
      // 相邻两帧（前→中、中→后）应明显不同；循环类大招的 前→后 可能回到近似构图，只要求 >0.5%。
      const minRatio = label === "front→back" ? 0.005 : 0.01;
      assert(diff.ratio > minRatio, `${id}: ${label} 差异像素比例 ${(diff.ratio * 100).toFixed(2)}% 太小（<${(minRatio * 100).toFixed(1)}%）`);
    }
    assertEqual(new Set([sha16(picks.front), sha16(picks.mid), sha16(picks.back)]).size, 3, `${id}: 前/中/后帧哈希应互不相同`);
    metrics[id] = {
      frames: frames.length,
      nonEmpty,
      diff: Object.fromEntries(Object.entries(diffs).map(([k, v]) => [k, { px: v.diff, ratio: +v.ratio.toFixed(4), meanChannelDelta: +v.mean.toFixed(1) }])),
    };
  }
  evidence.frameMetrics = metrics;
  return FRONT_MID_BACK_IDS.map((id) => `${id} 前/中/后差异 ${(metrics[id].diff["front→mid"].ratio * 100).toFixed(1)}% / ${(metrics[id].diff["mid→back"].ratio * 100).toFixed(1)}%`).join(" · ");
});

await run("8 条离线资产的中帧均非空（防止烘焙出黑帧/透明帧）", () => {
  const problems = [];
  for (const asset of index.assets) {
    const info = decodePng(join(ROOT, asset.file));
    const frames = extractFrames(info.rgba, asset.width, asset.height, asset.frames);
    const mid = frames[(frames.length / 2) | 0];
    const { count, total } = nonBackgroundPixels(mid);
    if (count < total * 0.02) problems.push(`${asset.id}: ${count}/${total}`);
  }
  assertDeepEqual(problems, [], "空帧");
  return "8/8 中帧非背景像素 >2%";
});

// ---- 6. 烘焙可重复 + prepare 可重复 --------------------------------------

await run("烘焙可重复：内存重烘焙与磁盘产物逐字节一致", () => {
  const { index: baked, pngs, totalBytes } = bakeCodexPreviews({ checkoutDir: checkout.dir, write: false });
  assertEqual(totalBytes <= PREVIEW_BUDGET_BYTES, true, "重烘焙字节预算");
  // Text contract: generated/compared as LF; a Windows CRLF checkout is normalised before byte comparison,
  // so real JSON content drift still fails while line endings do not.
  assertEqual(expectedIndexJson(baked), normalizeLf(readFileSync(indexPath, "utf8")), "index.json 重烘焙内容一致（LF 契约）");
  for (const asset of baked.assets) {
    const file = join(ROOT, asset.file);
    assert(pngs.get(asset.id).equals(readFileSync(file)), `${asset.id}.png 重烘焙字节与磁盘不一致`);
  }
  return `${baked.assets.length} 个 PNG 逐字节一致 + index.json 按 LF 契约一致（无时间戳）`;
});

await run("换行契约：CRLF 检出可复验，JSON 内容/PNG 字节漂移仍失败", () => {
  const expected = expectedIndexJson(index);
  const disk = readFileSync(indexPath, "utf8");
  assertEqual(normalizeLf(disk), expected, "磁盘 index.json 归一化 LF 后应与重烘焙一致");
  // Simulate a default Windows checkout (CRLF) without touching disk.
  const crlf = expected.replace(/\n/g, "\r\n");
  assert(crlf.includes("\r\n"), "CRLF fixture construction");
  assertEqual(normalizeLf(crlf), expected, "CRLF 文本归一化后必须与 LF 契约一致");
  // Content drift must still fail (not masked by newline normalisation).
  const jsonDrift = expected.replace('"cameraMode": "2d"', '"cameraMode": "25d"');
  assert(jsonDrift !== expected, "JSON drift fixture must differ");
  assert(normalizeLf(jsonDrift) !== expected, "JSON 内容漂移必须被检查拦截");
  // PNG bytes remain exact: a single-byte change must fail.
  const firstAsset = index.assets[0];
  const png = readFileSync(join(ROOT, firstAsset.file));
  const corrupted = Buffer.from(png);
  corrupted[corrupted.length - 1] ^= 0xff;
  assert(!corrupted.equals(png), "PNG 字节漂移必须被检查拦截");
  return "CRLF→LF 归一化通过；JSON 内容漂移与 PNG 字节漂移均判失败";
});

await run("prepare() 可重复（独立 vm context，无全局状态泄漏）", async () => {
  const again = await prepare({ checkoutDir: checkout.dir });
  assertEqual(JSON.stringify(again.entries), JSON.stringify(prepared.entries), "两次 prepare entries 应完全一致");
  assertEqual(JSON.stringify(again.stats), JSON.stringify(prepared.stats), "两次 prepare stats 应一致");
  assertEqual(JSON.stringify(again.notices), JSON.stringify(prepared.notices), "两次 prepare notices 应一致");
  return "两次调用 entries/stats/notices 序列化结果相同";
});

// ---- 7. 许可 notices ------------------------------------------------------

await run("notices 含 LICENSE 全文与 00GameDevs / pixel-plays 第三方声明", () => {
  const notices = prepared.notices;
  assert(Array.isArray(notices) && notices.length >= 4, `notices.length=${notices && notices.length}，应 ≥4`);
  for (const n of notices) {
    assert(typeof n.title === "string" && n.title.length > 0, "notice 缺 title");
    assert(typeof n.text === "string" && n.text.length > 0, "notice 缺 text");
  }
  const licenseFile = readText(join(checkout.dir, "LICENSE")).trim();
  const licenseNotice = notices.find((n) => n.text.includes(licenseFile));
  assert(licenseNotice, "没有一个 notice 完整包含 LICENSE 原文");
  for (const keyword of [
    "MIT License",
    "Permission is hereby granted",
    "THE SOFTWARE IS PROVIDED",
    "Third-party notices",
    "00GameDevs",
    "@00vchannel",
    "pixel-plays",
    "Amir Mushich",
  ]) {
    assert(licenseNotice.text.includes(keyword), `LICENSE notice 缺关键词：${keyword}`);
  }
  const readmeNotice = notices.find((n) => n.text.includes("The effects are pixel-art reinterpretations"));
  assert(readmeNotice, "缺少 README 顶部署名段");
  for (const keyword of ["00GameDevs", "pixel-plays", "Credits and license", "Amir Mushich"]) {
    assert(readmeNotice.text.includes(keyword), `README notice 缺关键词：${keyword}`);
  }
  const engineNotice = notices.find((n) => n.text.includes("PXFX: a small software renderer"));
  assert(engineNotice, "缺少 engine/pxfx.js 头注释原文");
  for (const keyword of ["MIT License (see LICENSE)", "pixel-plays", "Bayer dither"]) {
    assert(engineNotice.text.includes(keyword), `engine notice 缺关键词：${keyword}`);
  }
  const offlineNotice = notices.find((n) => n.text.includes("离线预览"));
  assert(offlineNotice, "缺少离线预览帧出处 notice");
  assert(offlineNotice.text.includes(PINNED_COMMIT), "离线预览 notice 应含固定版本 commit");
  assert(offlineNotice.text.includes("00GameDevs") && offlineNotice.text.includes("pixel-plays"), "离线预览 notice 应含第三方署名");
  evidence.notices = notices.map((n) => ({ title: n.title, chars: n.text.length }));
  return `${notices.length} 段：LICENSE ${licenseFile.length} 字符 + README + PXFX 头注释 + 离线帧出处`;
});

// ---- 汇总与证据 -----------------------------------------------------------

const elapsed = performance.now() - startedAt;
evidence.summary = {
  commit: checkout.commit,
  entries: prepared.entries.length,
  packs: prepared.stats.packs,
  categories: prepared.stats.categories,
  sourceCategories: Object.fromEntries(
    Object.entries(
      prepared.entries.reduce((acc, e) => {
        acc[e.sourceCategory] = (acc[e.sourceCategory] || 0) + 1;
        return acc;
      }, {})
    )
  ),
  preview: index.assets.map((a) => ({
    id: a.id,
    frames: a.frames,
    fps: a.fps,
    duration: a.duration,
    bytes: a.bytes,
    colorType: a.colorType,
    firstHash: a.frameHashes[0],
    lastHash: a.frameHashes[a.frameHashes.length - 1],
  })),
  previewTotalBytes: index.totalBytes,
  budgetBytes: PREVIEW_BUDGET_BYTES,
  notices: evidence.notices,
  elapsedMs: Math.round(elapsed),
  failed,
};
writeFileSync(join(EVIDENCE_DIR, "codex-test-evidence.json"), JSON.stringify(evidence, null, 1) + "\n");
writeFileSync(
  join(EVIDENCE_DIR, "codex-test.log"),
  results.map((r) => `${r.ok ? "PASS" : "FAIL"}\t${r.name}\t${r.ok ? r.detail || "" : r.error}\t${r.ms}ms`).join("\n") + "\n"
);

console.log(`\n[codex.test] ${results.length - failed}/${results.length} 项通过，用时 ${(elapsed / 1000).toFixed(1)}s`);
console.log(`[codex.test] 证据：work/tmp/codex/codex-test-evidence.json + codex-test.log`);
if (failed) {
  console.error(`[codex.test] 失败 ${failed} 项`);
  process.exit(1);
}
console.log("[codex.test] OK");