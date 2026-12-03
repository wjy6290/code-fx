#!/usr/bin/env node
// Pixel VFX Codex 130 条外部离线动画媒体（另有 8 条内嵌）（frame strips + 统一 media index）自检，失败退出码非 0。
//
//   node gallery/test/codex-media.test.mjs
//   node gallery/test/codex-media.test.mjs --checkout "D:\\shared\\work\\reference"
//   CODEX_CHECKOUT="D:\\shared\\work\\reference\\pixel-vfx-codex" node gallery/test/codex-media.test.mjs
//
// 覆盖：
//   1. checkout HEAD == 固定版本 7636ee64…；engine + 138 个 fx 定义全部可加载；外部媒体排除 8 条内嵌后与 meta 对齐；
//   2. gallery/sources/media-pixel-vfx-codex.json 契约字段：projectId / project（repo、commit、MIT 全文、署名）/
//      generator / generation（2d、night、160×100、10 fps、maxFrames 40、Node 25）；JSON 无时间戳且 LF 契约；
//   3. 130/130 外部 assets 与 data/meta.json 去内嵌条目后一一对应（顺序、uid、sourceId），无多余/缺失；
//   4. 每条资产采样口径：fps ∈ {10, 8}，frames = ceil(timingSeconds × fps)，duration = frames/fps，
//      loop = false，sourcePath/sourceSha256 指向固定版本源码，file 在 gallery/media/pixel-vfx-codex/；
//   5. 130 张外部 PNG 全部存在：尺寸 = frames×160 × 100，字节数与 index 一致，无 tEXt/tIME（只有 IHDR/PLTE/IDAT/IEND），
//      frameHashes 与解码后的逐帧 RGBA 内容逐条一致；
//   6. 每资产 ≥2 帧非空像素、至少 2 个不同帧哈希；总字节 ≤15 MiB 预算；
//   7. 抽测 plasma-bolt / ice-shard / arcane-missile / pulse-beam 的前/中/后帧（哈希、非空像素、帧间差异）；
//   8. 可重复烘焙：进程内重烘焙与磁盘逐字节一致（等价 bake-codex-media.mjs --check），--out 写入临时 worktree 后
//      再 check 通过；负例（JSON 内容漂移 / PNG 字节漂移）必须被拦截，Windows CRLF 文本按 LF 契约仍通过；
//   9. 证据写 work/tmp/codex-media/（已 gitignore）：codex-media-test-evidence.json + codex-media-test.log。

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import zlib from "node:zlib";

import {
  MODULE_ROOT,
  PINNED_COMMIT,
  PROJECT_ID,
  REPO,
  loadCodex,
  readMeta,
  verifyCheckout,
} from "../sources/pixel-vfx-codex.mjs";
import {
  MEDIA_BUDGET_BYTES,
  MEDIA_DIR,
  MEDIA_FALLBACK_FPS,
  MEDIA_FPS,
  MEDIA_HEIGHT,
  MEDIA_INDEX,
  MEDIA_MAX_FRAMES,
  MEDIA_WIDTH,
  EMBEDDED_PREVIEW_IDS,
  bakeCodexMedia,
  checkCodexMedia,
  expectedMediaJson,
  resolveCheckoutArg,
  samplingFor,
  writeCodexMedia,
} from "../tools/bake-codex-media.mjs";
import { normalizeLf } from "../tools/bake-codex-previews.mjs";

const ROOT = MODULE_ROOT;
const EVIDENCE_DIR = join(ROOT, "work", "tmp", "codex-media");
const TMP_OUT = join(EVIDENCE_DIR, "tmp-out");
const SAMPLE_IDS = ["plasma-bolt", "ice-shard", "arcane-missile", "pulse-beam"];
const MAX_FRAME_BYTES = MEDIA_WIDTH * MEDIA_HEIGHT * 4;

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
const readText = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");

// ---- 轻量 PNG 解码（只支持本烘焙脚本产出的 8-bit、filter 0、无隔行、color type 2/3） ----

function decodePng(file) {
  const buf = readFileSync(file);
  assert(buf.length > 33, `${file}: 文件太小`);
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < signature.length; i++) assert(buf[i] === signature[i], `${file}: PNG 签名错误`);
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = -1;
  let bitDepth = -1;
  let interlace = -1;
  let palette = null;
  const idat = [];
  const chunkTypes = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    chunkTypes.push(type);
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
  return { width, height, colorType, bitDepth, chunkTypes, rgba };
}

/** 从横向帧条（宽 = frames×width，高 = height）按矩形切出每一帧。 */
function extractFrames(rgba, width, height, count) {
  const stripWidth = width * count;
  assertEqual(rgba.length, stripWidth * height * 4, "帧条 RGBA 字节数");
  const frames = [];
  const frameBytes = width * height * 4;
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

/** 非背景像素数：背景 = 该帧出现最多的 RGB（夜景底色 + 静态舞台）。 */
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
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) diff++;
  }
  return { diff, ratio: diff / (a.length / 4) };
}

/** 遍历 JSON key（用于确认没有时间戳等非确定性字段）。 */
function collectKeys(value, out = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, out);
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      out.add(key);
      collectKeys(child, out);
    }
  }
  return out;
}

// ---- 定位固定版本 checkout -------------------------------------------------

function cliValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

mkdirSync(EVIDENCE_DIR, { recursive: true });
const checkoutInput = cliValue("--checkout") || process.env.CODEX_CHECKOUT;
let checkout;
try {
  checkout = verifyCheckout({ checkoutDir: resolveCheckoutArg(checkoutInput) });
} catch (err) {
  console.error(String((err && err.message) || err));
  console.error(
    "\n[codex-media.test] 失败：无法定位固定版本 checkout。\n" +
      `  可用 --checkout <父目录或子检出> 或 CODEX_CHECKOUT=<dir> 指定（期望 HEAD ${PINNED_COMMIT}）。`
  );
  process.exit(1);
}
const { PXFX, fxFiles, loadErrors } = loadCodex(checkout.dir);
const meta = readMeta(checkout.dir);
const metaById = new Map(meta.map((m) => [m.id, m]));
const timingCache = new Map();
const timingOf = (id) => {
  if (!timingCache.has(id)) timingCache.set(id, PXFX.timing(PXFX.get(id), {}));
  return timingCache.get(id);
};

const INDEX_PATH = join(ROOT, MEDIA_INDEX);
const MEDIA_PATH = join(ROOT, MEDIA_DIR);
const evidence = {
  project: PROJECT_ID,
  checkout: { dir: checkout.dir, commit: checkout.commit, pinned: PINNED_COMMIT },
  index: { file: MEDIA_INDEX, mediaDir: MEDIA_DIR },
  checks: results,
};
const startedAt = performance.now();
let index;
let assetsById;
const sampleStrips = new Map(); // sourceId -> { width, height, frames }（只保留抽测条目的解码帧，避免占内存）
const frameStats = new Map(); // sourceId -> { nonEmptyFrames, uniqueHashes, minNonEmptyPixels, totalFrames }
let totalBytes = 0;

// ---- 1. checkout / 定义加载 / meta 对应 ----------------------------------

await run("固定版本 checkout HEAD 等于 7636ee64…", () => {
  assertEqual(checkout.commit, PINNED_COMMIT, "checkout HEAD");
  return checkout.commit;
});

await run("engine + 138 个 fx 定义全部可加载", () => {
  assertEqual(fxFiles.length, 138, "fx/*.js 文件数");
  assertEqual(loadErrors.length, 0, "fx 加载错误数：" + loadErrors.slice(0, 3).map((e) => e.file).join(","));
  assertEqual(PXFX.all().length, 138, "PXFX.define 条目数");
  return "138 个定义，0 加载错误";
});

await run("定义与 data/meta.json 一一对应", () => {
  assertEqual(meta.length, 138, "data/meta.json 条目数");
  const defIds = new Set(PXFX.all().map((d) => d.id));
  const metaIds = new Set(meta.map((m) => m.id));
  assertEqual(metaIds.size, 138, "meta id 去重数");
  assertDeepEqual(meta.filter((m) => !defIds.has(m.id)).map((m) => m.id), [], "meta 中有、PXFX 定义缺失");
  assertDeepEqual([...defIds].filter((id) => !metaIds.has(id)), [], "PXFX 定义中有、meta 缺失");
  return "138/138 对齐";
});

// ---- 2. media index 契约 --------------------------------------------------

await run("media index 存在且契约字段完整", () => {
  assert(existsSync(INDEX_PATH), `缺少 ${MEDIA_INDEX}；先运行 node gallery/tools/bake-codex-media.mjs`);
  index = JSON.parse(readFileSync(INDEX_PATH, "utf8"));
  assertEqual(index.projectId, PROJECT_ID, "projectId");
  assert(index.project && typeof index.project === "object", "project 缺失");
  assertEqual(index.project.repo, REPO, "project.repo");
  assertEqual(index.project.commit, PINNED_COMMIT, "project.commit");
  assertEqual(index.project.license, "MIT", "project.license");
  assert(typeof index.project.licenseText === "string" && index.project.licenseText.length > 0, "project.licenseText 应为非空字符串");
  assert(typeof index.project.attribution === "string" && index.project.attribution.length > 0, "project.attribution 应为非空字符串");
  return `${index.projectId} @ ${index.project.commit} · license ${index.project.license}（${index.project.licenseText.length} 字符）`;
});

await run("LICENSE 全文 + 00GameDevs / pixel-plays 第三方署名逐字来自固定版本", () => {
  const licenseFile = readText(join(checkout.dir, "LICENSE"));
  assertEqual(index.project.licenseText, licenseFile, "licenseText 应逐字等于固定版本 LICENSE（CRLF 归一化为 LF）");
  for (const keyword of ["MIT License", "Permission is hereby granted", "THE SOFTWARE IS PROVIDED", "Third-party notices", "00GameDevs", "@00vchannel", "pixel-plays", "Amir Mushich"]) {
    assert(index.project.licenseText.includes(keyword), `licenseText 缺关键词：${keyword}`);
  }
  for (const keyword of ["00GameDevs", "pixel-plays", "Amir Mushich", PINNED_COMMIT]) {
    assert(index.project.attribution.includes(keyword), `attribution 缺关键词：${keyword}`);
  }
  return `LICENSE ${licenseFile.length} 字符 + attribution ${index.project.attribution.length} 字符`;
});

await run("generator / generation 采样参数正确", () => {
  assertEqual(index.generator, "gallery/tools/bake-codex-media.mjs", "generator");
  const g = index.generation;
  assert(g && typeof g === "object", "generation 缺失");
  assertEqual(g.cameraMode, "2d", "generation.cameraMode");
  assertEqual(g.night, true, "generation.night");
  assertEqual(g.width, MEDIA_WIDTH, "generation.width");
  assertEqual(g.height, MEDIA_HEIGHT, "generation.height");
  assertEqual(g.fps, MEDIA_FPS, "generation.fps");
  assertEqual(g.maxFrames, MEDIA_MAX_FRAMES, "generation.maxFrames");
  assertEqual(g.fallbackFps, MEDIA_FALLBACK_FPS, "generation.fallbackFps");
  assertEqual(g.method, "PXFX.View 2D 软件渲染 -> horizontal PNG strip", "generation.method");
  assertEqual(g.tool, "Node 25", "generation.tool");
  assert(typeof g.durationSemantics === "string" && g.durationSemantics.includes("frames / fps"), "generation.durationSemantics 应说明 duration 口径");
  return `2d/night ${g.width}×${g.height} · ${g.fps} fps（fallback ${g.fallbackFps}） · maxFrames ${g.maxFrames}`;
});

await run("media index 无时间戳等非确定性字段（LF 文本契约）", () => {
  const disk = readFileSync(INDEX_PATH, "utf8");
  const text = normalizeLf(disk);
  assertEqual(text, expectedMediaJson(index), "磁盘 JSON 归一化 LF 后应等于内存序列化（单空格缩进 + 结尾 LF）");
  assert(!/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text), "JSON 不应包含 ISO 时间戳");
  const forbidden = new Set(["generatedAt", "generated", "timestamp", "checkedAt", "builtAt", "createdAt", "mtime"]);
  const keys = collectKeys(index);
  const bad = [...keys].filter((k) => forbidden.has(k));
  assertDeepEqual(bad, [], "不应包含时间戳字段");
  return `${(text.length / 1024).toFixed(0)} KB · 无时间戳 · LF`;
});

// ---- 3. 130/130 外部 assets 对应 ----------------------------------------------

await run("130/130 外部 assets 与 data/meta.json 去内嵌条目后一一对应（顺序/uid/sourceId）", () => {
  assert(Array.isArray(index.assets), "assets 不是数组");
  assertEqual(index.assets.length, 130, "assets.length");
  const externalMeta = meta.filter((m) => !EMBEDDED_PREVIEW_IDS.includes(m.id));
  assertEqual(index.assets.length, externalMeta.length, "assets 数应等于 meta 去除内嵌 8 条后的条目数");
  assertDeepEqual(index.assets.map((a) => a.sourceId), externalMeta.map((m) => m.id), "assets 顺序/ sourceId 应与 meta.json 去除内嵌 8 条后一致");
  const uids = index.assets.map((a) => a.uid);
  assertEqual(new Set(uids).size, 130, "uid 去重数");
  for (const asset of index.assets) assertEqual(asset.uid, `${PROJECT_ID}:${asset.sourceId}`, `${asset.sourceId}: uid 命名空间`);
  assetsById = new Map(index.assets.map((a) => [a.sourceId, a]));
  return "130/130 外部 assets 一一对应，uid 唯一";
});

// ---- 4. 每条资产的字段/采样/时序口径 --------------------------------------

await run("每条资产字段完整、采样参数与时序口径正确", () => {
  const required = [
    "uid", "sourceId", "name", "sourcePath", "sourceSha256", "file", "width", "height",
    "frames", "fps", "duration", "loop", "bytes", "colorType", "frameHashes", "timingSeconds",
  ];
  const problems = [];
  for (const asset of index.assets) {
    const id = asset.sourceId;
    const source = metaById.get(id);
    const def = PXFX.get(id);
    for (const key of required) if (!(key in asset) || asset[key] === undefined || asset[key] === null) problems.push(`${id}: 缺 ${key}`);
    if (!source || !def) { problems.push(`${id}: 不在固定版本 meta/PXFX 定义里`); continue; }
    const timing = timingOf(id);
    const { fps, frames } = samplingFor(timing.length);
    if (asset.name !== (source.zh || source.en || id)) problems.push(`${id}: name 应取 meta.zh`);
    if (asset.sourcePath !== `fx/${id}.js`) problems.push(`${id}: sourcePath=${asset.sourcePath}`);
    if (asset.file !== `${MEDIA_DIR}/${id}.png`) problems.push(`${id}: file=${asset.file}`);
    const fxPath = join(checkout.dir, "fx", `${id}.js`);
    if (!existsSync(fxPath)) problems.push(`${id}: 固定版本缺 fx/${id}.js`);
    else if (asset.sourceSha256 !== sha256(readFileSync(fxPath))) problems.push(`${id}: sourceSha256 与固定版本源码不符`);
    if (asset.width !== MEDIA_WIDTH || asset.height !== MEDIA_HEIGHT) problems.push(`${id}: 尺寸 ${asset.width}×${asset.height}`);
    if (asset.fps !== fps) problems.push(`${id}: fps=${asset.fps}，按 timing=${timing.length.toFixed(4)} 应为 ${fps}`);
    if (asset.frames !== frames) problems.push(`${id}: frames=${asset.frames}，应为 ceil(timing×fps)=${frames}`);
    if (asset.duration !== asset.frames / asset.fps) problems.push(`${id}: duration=${asset.duration} ≠ frames/fps=${asset.frames / asset.fps}`);
    if (!(Math.abs(asset.timingSeconds - timing.length) < 1e-12)) problems.push(`${id}: timingSeconds=${asset.timingSeconds} ≠ ${timing.length}`);
    if (asset.loop !== false) problems.push(`${id}: loop 应为 false（一次性）`);
    if (![2, 3].includes(asset.colorType)) problems.push(`${id}: colorType=${asset.colorType}`);
    if (!Number.isInteger(asset.bytes) || asset.bytes <= 0) problems.push(`${id}: bytes=${asset.bytes}`);
    if (!Array.isArray(asset.frameHashes) || asset.frameHashes.length !== asset.frames) problems.push(`${id}: frameHashes 数量与帧数不符`);
    else if (asset.frameHashes.some((h) => typeof h !== "string" || !/^[0-9a-f]{16}$/.test(h))) problems.push(`${id}: frameHashes 应为 16 位小写 hex`);
  }
  assertDeepEqual(problems.slice(0, 8), [], "字段问题");
  const fpsCounts = {};
  for (const asset of index.assets) fpsCounts[asset.fps] = (fpsCounts[asset.fps] || 0) + 1;
  assertDeepEqual(Object.keys(fpsCounts).sort(), [String(MEDIA_FALLBACK_FPS), String(MEDIA_FPS)].sort(), "fps 只应出现 10/8");
  return `16 字段 × 130 条通过；fps 分布 ${JSON.stringify(fpsCounts)}`;
});

// ---- 5. PNG 资产：尺寸 / 字节 / 无 tEXt / frameHashes ----------------------

await run("130 张 PNG 存在、尺寸=frames×160×100、chunk/字节/逐帧 frameHashes 一致", () => {
  assert(existsSync(MEDIA_PATH), `缺少媒体目录 ${MEDIA_DIR}；先运行 node gallery/tools/bake-codex-media.mjs`);
  totalBytes = 0;
  const problems = [];
  for (const asset of index.assets) {
    const file = join(ROOT, asset.file);
    if (!existsSync(file)) { problems.push(`${asset.sourceId}: 缺 PNG`); continue; }
    const diskBytes = statSync(file).size;
    totalBytes += diskBytes;
    if (diskBytes !== asset.bytes) problems.push(`${asset.sourceId}: 磁盘 ${diskBytes} 字节 ≠ index ${asset.bytes}`);
    const info = decodePng(file);
    if (info.width !== asset.frames * asset.width) problems.push(`${asset.sourceId}: PNG 宽 ${info.width} ≠ frames×${asset.width}`);
    if (info.height !== asset.height) problems.push(`${asset.sourceId}: PNG 高 ${info.height} ≠ ${asset.height}`);
    if (![2, 3].includes(info.colorType)) problems.push(`${asset.sourceId}: PNG colorType=${info.colorType}`);
    if (info.colorType !== asset.colorType) problems.push(`${asset.sourceId}: index colorType=${asset.colorType} 与 PNG ${info.colorType} 不符`);
    const unexpected = info.chunkTypes.filter((t) => !["IHDR", "PLTE", "IDAT", "IEND"].includes(t));
    if (unexpected.length) problems.push(`${asset.sourceId}: PNG 含非预期 chunk ${unexpected.join(",")}（tEXt/tIME 不允许）`);
    // 解码像素条 → 逐帧 RGBA 的 sha256 前缀必须与 index.frameHashes 完全一致
    const frames = extractFrames(info.rgba, asset.width, asset.height, asset.frames);
    assertEqual(frames.length, asset.frames, `${asset.sourceId}: 解码帧数`);
    for (const frame of frames) assertEqual(frame.length, MAX_FRAME_BYTES, `${asset.sourceId}: 帧字节数`);
    if (JSON.stringify(frames.map(sha16)) !== JSON.stringify(asset.frameHashes)) {
      problems.push(`${asset.sourceId}: frameHashes 与 PNG 解码像素不符`);
    }
    const nonEmpty = frames.map((f) => nonBackgroundPixels(f).count);
    frameStats.set(asset.sourceId, {
      nonEmptyFrames: nonEmpty.filter((n) => n > 0).length,
      uniqueHashes: new Set(asset.frameHashes).size,
      minNonEmptyPixels: Math.min(...nonEmpty),
      totalFrames: asset.frames,
    });
    if (SAMPLE_IDS.includes(asset.sourceId)) sampleStrips.set(asset.sourceId, { width: asset.width, height: asset.height, frames });
  }
  assertDeepEqual(problems.slice(0, 8), [], "PNG 问题");
  const files = readdirSync(MEDIA_PATH).filter((f) => f.endsWith(".png")).sort();
  assertEqual(files.length, 130, "media 目录 PNG 文件数");
  assertDeepEqual(files.filter((f) => !assetsById.has(f.slice(0, -4))), [], "media 目录有多余 PNG");
  const frames = index.assets.reduce((n, a) => n + a.frames, 0);
  return `130 张 · ${(totalBytes / 1024).toFixed(0)} KB · ${frames} 帧逐帧哈希一致 · 无 tEXt/tIME`;
});

// ---- 6. 非空帧 / 哈希多样性 / 预算 ----------------------------------------

await run("每资产 ≥2 帧非空且存在不同帧哈希", () => {
  const problems = [];
  let minNonEmpty = Infinity;
  let minNonEmptyId = "";
  let minUnique = Infinity;
  let minUniqueId = "";
  for (const asset of index.assets) {
    const s = frameStats.get(asset.sourceId);
    if (s.nonEmptyFrames < 2) problems.push(`${asset.sourceId}: 非空帧仅 ${s.nonEmptyFrames}/${s.totalFrames}`);
    if (s.uniqueHashes < 2) problems.push(`${asset.sourceId}: 只有 ${s.uniqueHashes} 个不同帧哈希`);
    if (s.nonEmptyFrames < minNonEmpty) { minNonEmpty = s.nonEmptyFrames; minNonEmptyId = asset.sourceId; }
    if (s.uniqueHashes < minUnique) { minUnique = s.uniqueHashes; minUniqueId = asset.sourceId; }
  }
  assertDeepEqual(problems.slice(0, 8), [], "空帧/重复帧问题");
  return `最少非空帧 ${minNonEmpty}/${frameStats.get(minNonEmptyId).totalFrames}（${minNonEmptyId}）· 最少不同哈希 ${minUnique}（${minUniqueId}）`;
});

await run("总资产字节 ≤15 MiB，且与 generation 帧率口径一致", () => {
  assert(totalBytes <= MEDIA_BUDGET_BYTES, `总字节 ${totalBytes} 超过预算 ${MEDIA_BUDGET_BYTES}`);
  const over = index.assets.filter((a) => a.frames > MEDIA_MAX_FRAMES && a.fps !== MEDIA_FALLBACK_FPS);
  assertDeepEqual(over.map((a) => a.sourceId).slice(0, 8), [], "超过 maxFrames 的条目必须已降到 8 fps");
  const frames = index.assets.map((a) => a.frames);
  return `${(totalBytes / 1024).toFixed(0)} KB / ${(MEDIA_BUDGET_BYTES / 1024).toFixed(0)} KB · frames ${Math.min(...frames)}..${Math.max(...frames)}`;
});

// ---- 7. 抽测前/中/后帧 ----------------------------------------------------

await run("抽测 plasma-bolt / ice-shard / arcane-missile / pulse-beam 前/中/后帧", () => {
  const metrics = {};
  const problems = [];
  for (const id of SAMPLE_IDS) {
    const asset = assetsById.get(id);
    assert(asset, `${id}: index 缺少资产`);
    const strip = sampleStrips.get(id);
    assert(strip, `${id}: 缺少解码帧`);
    const frames = strip.frames;
    const midIndex = (frames.length / 2) | 0;
    const picks = { front: frames[0], mid: frames[midIndex], back: frames[frames.length - 1] };
    const entry = { frames: asset.frames, fps: asset.fps, duration: asset.duration, picks: {} };
    for (const [label, frame] of Object.entries(picks)) {
      const { count, total } = nonBackgroundPixels(frame);
      const hash = sha16(frame);
      const indexHash = label === "front" ? asset.frameHashes[0] : label === "mid" ? asset.frameHashes[midIndex] : asset.frameHashes[frames.length - 1];
      if (hash !== indexHash) problems.push(`${id}: ${label} 帧哈希与 index 不符`);
      if (count < total * 0.02) problems.push(`${id}: ${label} 帧几乎为空（非背景 ${count}/${total}）`);
      entry.picks[label] = { hash, nonBackgroundPx: count, nonBackgroundRatio: +(count / total).toFixed(4) };
    }
    // 一次性大招收尾会回到空舞台，前/后帧允许相同；但中段必须真实发生变化。
    entry.diff = {
      "front→mid": +(pixelDiff(picks.front, picks.mid).ratio * 100).toFixed(2),
      "mid→back": +(pixelDiff(picks.mid, picks.back).ratio * 100).toFixed(2),
      "front→back": +(pixelDiff(picks.front, picks.back).ratio * 100).toFixed(2),
    };
    for (const key of ["front→mid", "mid→back"]) {
      if (!(entry.diff[key] > 1)) problems.push(`${id}: ${key} 差异 ${entry.diff[key]}% 太小（应 >1%）`);
    }
    if (new Set(Object.values(entry.picks).map((p) => p.hash)).size < 2) problems.push(`${id}: 前/中/后帧哈希完全相同`);
    metrics[id] = entry;
  }
  assertDeepEqual(problems.slice(0, 8), [], "抽测问题");
  evidence.samples = metrics;
  return SAMPLE_IDS.map((id) => `${id} 前/中/后差异 ${metrics[id].diff["front→mid"]}% / ${metrics[id].diff["mid→back"]}%`).join(" · ");
});

// ---- 8. 可重复烘焙（等价 --check）/ --out / 负例 --------------------------

let rebaked;
await run("进程内重烘焙与磁盘产物逐字节一致（等价 bake-codex-media.mjs --check）", () => {
  rebaked = bakeCodexMedia({ checkoutDir: checkout.dir, quiet: true });
  assertEqual(rebaked.media.assets.length, 130, "重烘焙 assets");
  assertEqual(rebaked.totalBytes, totalBytes, "重烘焙总字节与磁盘一致");
  const { drift } = checkCodexMedia({ outRoot: ROOT, media: rebaked.media, pngs: rebaked.pngs });
  assertDeepEqual(drift.slice(0, 8), [], "重烘焙与磁盘漂移");
  assertEqual(expectedMediaJson(rebaked.media), normalizeLf(readFileSync(INDEX_PATH, "utf8")), "重烘焙 JSON 与磁盘一致（LF 契约）");
  return `130 PNG 逐字节 + media index 一致（重烘焙 ${(rebaked.totalBytes / 1024).toFixed(0)} KB）`;
});

await run("--out 写入临时 worktree 后 check 通过（相对路径契约）", () => {
  rmSync(TMP_OUT, { recursive: true, force: true });
  const written = writeCodexMedia({ outRoot: TMP_OUT, media: rebaked.media, pngs: rebaked.pngs });
  assert(existsSync(written.indexPath), "--out 应写入 media index");
  assertEqual(readdirSync(written.mediaDir).filter((f) => f.endsWith(".png")).length, 130, "--out 应写入 130 张 PNG");
  assertEqual(JSON.parse(readFileSync(written.indexPath, "utf8")).assets[0].file, `${MEDIA_DIR}/plasma-bolt.png`, "index.file 应为 repo 相对路径");
  const { drift } = checkCodexMedia({ outRoot: TMP_OUT, media: rebaked.media, pngs: rebaked.pngs });
  assertDeepEqual(drift.slice(0, 8), [], "--out 产物 check 漂移");
  rmSync(TMP_OUT, { recursive: true, force: true });
  return "--out 130 PNG + index 写入并通过 check（临时目录已清理）";
});

await run("负例：JSON 内容漂移 / PNG 字节漂移必须被 --check 拦截", () => {
  // JSON 内容漂移
  const drifted = JSON.parse(JSON.stringify(rebaked.media));
  drifted.assets[0].frameHashes[0] = "0000000000000000";
  const indexDrift = checkCodexMedia({ outRoot: ROOT, media: drifted, pngs: rebaked.pngs }).drift;
  assert(indexDrift.some((line) => /DIFF .*media-pixel-vfx-codex\.json/.test(line)), "JSON 内容漂移应被拦截");
  // PNG 字节漂移
  const pngs = new Map(rebaked.pngs);
  const corrupted = Buffer.from(pngs.get(rebaked.media.assets[0].sourceId));
  corrupted[corrupted.length - 1] ^= 0xff;
  pngs.set(rebaked.media.assets[0].sourceId, corrupted);
  const pngDrift = checkCodexMedia({ outRoot: ROOT, media: rebaked.media, pngs }).drift;
  assert(pngDrift.some((line) => /DIFF .*plasma-bolt\.png/.test(line)), "PNG 字节漂移应被拦截");
  // CRLF 检出文本：归一化后仍应与重烘焙一致
  const expected = expectedMediaJson(rebaked.media);
  assertEqual(normalizeLf(expected.replace(/\n/g, "\r\n")), expected, "CRLF 文本归一化后应通过 LF 契约");
  return "JSON 漂移 + PNG 漂移均 fail；CRLF→LF 归一化通过";
});

// ---- 汇总与证据 -----------------------------------------------------------

const elapsed = performance.now() - startedAt;
const frames = index.assets.map((a) => a.frames);
const fpsCounts = {};
const colorTypeCounts = {};
for (const asset of index.assets) {
  fpsCounts[asset.fps] = (fpsCounts[asset.fps] || 0) + 1;
  colorTypeCounts[asset.colorType] = (colorTypeCounts[asset.colorType] || 0) + 1;
}
const largest = index.assets.reduce((a, b) => (b.bytes > a.bytes ? b : a));
evidence.summary = {
  commit: checkout.commit,
  assets: index.assets.length,
  frames: index.assets.reduce((n, a) => n + a.frames, 0),
  totalBytes,
  budgetBytes: MEDIA_BUDGET_BYTES,
  fps: fpsCounts,
  colorType: colorTypeCounts,
  frameRange: [Math.min(...frames), Math.max(...frames)],
  largest: { sourceId: largest.sourceId, frames: largest.frames, bytes: largest.bytes },
  indexBytes: statSync(INDEX_PATH).size,
  reproducibility: { bytes: rebaked.totalBytes, drift: 0 },
  elapsedMs: Math.round(elapsed),
  failed,
};
writeFileSync(join(EVIDENCE_DIR, "codex-media-test-evidence.json"), JSON.stringify(evidence, null, 1) + "\n");
writeFileSync(
  join(EVIDENCE_DIR, "codex-media-test.log"),
  results.map((r) => `${r.ok ? "PASS" : "FAIL"}\t${r.name}\t${r.ok ? r.detail || "" : r.error}\t${r.ms}ms`).join("\n") + "\n"
);

console.log(`\n[codex-media.test] ${results.length - failed}/${results.length} 项通过，用时 ${(elapsed / 1000).toFixed(1)}s`);
console.log(`[codex-media.test] 证据：work/tmp/codex-media/codex-media-test-evidence.json + codex-media-test.log`);
if (failed) {
  console.error(`[codex-media.test] 失败 ${failed} 项`);
  process.exit(1);
}
console.log("[codex-media.test] OK");