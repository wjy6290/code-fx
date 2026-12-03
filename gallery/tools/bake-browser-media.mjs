#!/usr/bin/env node
// 共享基础设施：把固定版本上游示例页用 headless Chrome 离线采样成横向 PNG 帧条。
// 供 gallery/tools/bake-ogl-media.mjs 与 gallery/tools/bake-proton-media.mjs 复用；本身不是命令行入口。
//
// 设计（与 bake-canvas-confetti.mjs 的确定性虚拟时钟不同：这里必须跑真实 WebGL 页面）：
//   * 本地静态服务器：Node http.createServer，绑定 127.0.0.1:0，根目录是只读固定版本检出；HTML 可做
//     少量**只读改写**（Proton 示例页写死 //localhost:3001/build/proton.web.js，改写为同源 /build/...）。
//   * headless Chrome：本机 Chrome（CHROME_PATH 可覆盖），--headless=new + 临时 profile + 随机调试端口；
//     CDP Fetch 域拦截所有请求，非本地 origin 的请求直接 failRequest（页面保持完全离线），并记录证据。
//   * 采样：等 resources / 首帧稳定后按固定墙钟间隔用 Page.captureScreenshot 的 canvas clip 抓帧；
//     需要指针交互的示例用 CDP Input.dispatchMouseEvent 合成（每个资产的输入方案写进 media index 的
//     input 字段），保证「至少 3 个不同时点」并记录实际采样时刻。
//   * 帧条：每帧宽 ≤200；面积平均降采样到目标宽度（高度按 canvas 宽高比）；横向拼接成 PNG。
//     PNG 编码自实现：8-bit、非隔行、逐行自适应 filter、color type 3（≤256 色的不透明图）/2（不透明）
//     /6（带 alpha），deflate level 9，不写 tEXt/tIME，输出稳定。
//   * --check 不重跑浏览器（截图采样不要求逐字节可重复），只读取已提交产物做静态校验：PNG 尺寸 =
//     frames×width × height、字节数、colorType、逐帧 frameHashes（解码后重算）、media index 契约、
//     固定版本 commit / 许可 / 源文件 sha256、blocked 覆盖结论、总字节预算。

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, posix, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import { decodePng, extractStripFrames, hashRgbaFrames, normalizeLf, sha256Hex } from "./bake-canvas-confetti.mjs";

export { decodePng, extractStripFrames, hashRgbaFrames, normalizeLf, sha256Hex };

/** gallery/ 上一级（repo 根）。 */
export const MODULE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** 每帧目标宽度上限（契约：≤200）。 */
export const TARGET_WIDTH = 200;
export const DEFAULT_FPS = 10;
export const MAX_FRAMES = 48; // 契约：≤48 帧
export const MIN_FRAMES = 4;
/** Deterministic virtual-clock sampling used by the shared OGL/Proton browser bakers. */
export const SIM_HZ = 60;
export const PRNG_SEED = 0x5eed2026;
/** 两个项目新增媒体的合计预算（契约：≤6 MiB）。 */
export const BUDGET_BYTES = Math.floor(6 * 1024 * 1024);
/** 内容判定的默认口径。 */
export const CONTENT_TOLERANCE = 30;
export const MIN_CONTENT_PIXELS = 64;
export const MIN_CONTENT_RATIO = 0.0005;
/** 面积平均降采样；输出高度上限（防止超宽画布带来超高帧）。 */
export const MAX_FRAME_HEIGHT = 160;

export const expectedIndexJson = (index) => JSON.stringify(index, null, 1) + "\n";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// PNG 编码（8-bit、非隔行、filter 自适应、color type 3/2/6）
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typed = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([len, typed, crc]);
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function pngHeader(width, height, colorType) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = colorType; // 3 = indexed, 2 = RGB, 6 = RGBA
  return pngChunk("IHDR", ihdr);
}

/** 逐行自适应 filter（0-4，取绝对值和最小者）；返回 (stride+1)*height 的原始扫描线。 */
function filterScanlines(rows, width, height, channels) {
  const stride = width * channels;
  const bpp = channels;
  const out = Buffer.alloc((stride + 1) * height);
  let previous = Buffer.alloc(stride);
  const current = Buffer.alloc(stride);
  const candidate = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    rows[y].copy(current, 0, 0, stride);
    let bestFilter = 0;
    let bestScore = Infinity;
    let bestRow = null;
    for (let filter = 0; filter <= 4; filter++) {
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const left = i >= bpp ? current[i - bpp] : 0;
        const up = y > 0 ? previous[i] : 0;
        const upLeft = y > 0 && i >= bpp ? previous[i - bpp] : 0;
        let predictor;
        switch (filter) {
          case 0: predictor = 0; break;
          case 1: predictor = left; break;
          case 2: predictor = up; break;
          case 3: predictor = (left + up) >> 1; break;
          default: {
            const p = left + up - upLeft;
            const pa = Math.abs(p - left);
            const pb = Math.abs(p - up);
            const pc = Math.abs(p - upLeft);
            predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
          }
        }
        const value = (current[i] - predictor) & 255;
        candidate[i] = value;
        score += value < 128 ? value : 256 - value;
      }
      if (score < bestScore) {
        bestScore = score;
        bestFilter = filter;
        bestRow = Buffer.from(candidate);
      }
    }
    const dst = y * (stride + 1);
    out[dst] = bestFilter;
    bestRow.copy(out, dst + 1);
    previous = Buffer.from(current);
  }
  return out;
}

/**
 * 把逐帧 RGBA Buffer（width*height*4）横向拼成一张 PNG 帧条。
 * 全部不透明且唯一色 ≤256 → 索引 PNG（color type 3）；全部不透明 → RGB（2）；否则 RGBA（6）。
 * 返回 { buffer, colorType, colors }。
 */
export function encodeStripPng(width, height, frames) {
  if (!Array.isArray(frames) || frames.length < 1) throw new Error("encodeStripPng: 需要至少 1 帧");
  const frameBytes = width * height * 4;
  for (let i = 0; i < frames.length; i++) {
    if (!Buffer.isBuffer(frames[i]) || frames[i].length !== frameBytes) {
      throw new Error(`encodeStripPng: 第 ${i} 帧字节数 ${frames[i] && frames[i].length}，应为 ${frameBytes}`);
    }
  }
  const frameCount = frames.length;
  const stripWidth = width * frameCount;

  let opaque = true;
  const palette = new Map();
  outer: for (const frame of frames) {
    for (let i = 0; i < frameBytes; i += 4) {
      if (frame[i + 3] !== 255) {
        opaque = false;
        break outer;
      }
      const key = frame[i] | (frame[i + 1] << 8) | (frame[i + 2] << 16);
      if (!palette.has(key)) {
        palette.set(key, palette.size);
        if (palette.size > 256) break outer;
      }
    }
  }

  if (opaque && palette.size <= 256) {
    const indexedRows = [];
    for (let y = 0; y < height; y++) {
      const row = Buffer.alloc(stripWidth);
      for (let f = 0; f < frameCount; f++) {
        const frame = frames[f];
        const src = y * width * 4;
        for (let x = 0; x < width; x++) {
          const o = src + x * 4;
          row[f * width + x] = palette.get(frame[o] | (frame[o + 1] << 8) | (frame[o + 2] << 16));
        }
      }
      indexedRows.push(row);
    }
    const plte = Buffer.alloc(palette.size * 3);
    for (const [key, slot] of palette) {
      plte[slot * 3] = key & 255;
      plte[slot * 3 + 1] = (key >> 8) & 255;
      plte[slot * 3 + 2] = (key >> 16) & 255;
    }
    const buffer = Buffer.concat([
      PNG_SIGNATURE,
      pngHeader(stripWidth, height, 3),
      pngChunk("PLTE", plte),
      pngChunk("IDAT", zlib.deflateSync(filterScanlines(indexedRows, stripWidth, height, 1), { level: 9 })),
      pngChunk("IEND", Buffer.alloc(0)),
    ]);
    return { buffer, colorType: 3, colors: palette.size };
  }

  const channels = opaque ? 3 : 4;
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(stripWidth * channels);
    for (let f = 0; f < frameCount; f++) {
      const frame = frames[f];
      const src = y * width * 4;
      for (let x = 0; x < width; x++) {
        const s = src + x * 4;
        const d = (f * width + x) * channels;
        row[d] = frame[s];
        row[d + 1] = frame[s + 1];
        row[d + 2] = frame[s + 2];
        if (channels === 4) row[d + 3] = frame[s + 3];
      }
    }
    rows.push(row);
  }
  const buffer = Buffer.concat([
    PNG_SIGNATURE,
    pngHeader(stripWidth, height, channels === 3 ? 2 : 6),
    pngChunk("IDAT", zlib.deflateSync(filterScanlines(rows, stripWidth, height, channels), { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return { buffer, colorType: channels === 3 ? 2 : 6, colors: palette.size };
}

// ---------------------------------------------------------------------------
// 面积平均降采样：把截图像素缩到目标宽度（高度按宽高比，限制在 MAX_FRAME_HEIGHT 内）
// ---------------------------------------------------------------------------

/** 计算目标尺寸：宽 = targetWidth，高 = round(srcH * targetWidth / srcW)，并夹到 [1, MAX_FRAME_HEIGHT]。 */
export function targetFrameSize(srcWidth, srcHeight, targetWidth = TARGET_WIDTH) {
  if (!(srcWidth > 0) || !(srcHeight > 0)) throw new Error(`targetFrameSize: 非法尺寸 ${srcWidth}×${srcHeight}`);
  const width = Math.min(targetWidth, srcWidth);
  let height = Math.max(1, Math.round((srcHeight * width) / srcWidth));
  if (height > MAX_FRAME_HEIGHT) {
    height = MAX_FRAME_HEIGHT;
  }
  return { width, height };
}

/** 面积平均（box filter）降采样 RGBA；返回 width*height*4 Buffer。 */
export function resizeRgbaBox(rgba, srcWidth, srcHeight, width, height) {
  if (srcWidth === width && srcHeight === height) return Buffer.from(rgba);
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy0 = Math.floor((y * srcHeight) / height);
    const sy1 = Math.max(sy0 + 1, Math.ceil(((y + 1) * srcHeight) / height));
    for (let x = 0; x < width; x++) {
      const sx0 = Math.floor((x * srcWidth) / width);
      const sx1 = Math.max(sx0 + 1, Math.ceil(((x + 1) * srcWidth) / width));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        const rowBase = sy * srcWidth * 4;
        for (let sx = sx0; sx < sx1; sx++) {
          const i = rowBase + sx * 4;
          r += rgba[i];
          g += rgba[i + 1];
          b += rgba[i + 2];
          a += rgba[i + 3];
          n++;
        }
      }
      const d = (y * width + x) * 4;
      out[d] = Math.round(r / n);
      out[d + 1] = Math.round(g / n);
      out[d + 2] = Math.round(b / n);
      out[d + 3] = Math.round(a / n);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 帧内容分析（非空 / 互异）
// ---------------------------------------------------------------------------

function colorKey(rgba, i) {
  return (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
}

/** 统计单帧：唯一色、主色、与主色差异超阈值的像素数。 */
export function frameContentStats(rgba, width, height, tolerance = CONTENT_TOLERANCE) {
  const total = width * height;
  const counts = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    const key = colorKey(rgba, i);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let dominant = 0;
  let dominantPixels = 0;
  for (const [key, count] of counts) {
    if (count > dominantPixels) {
      dominantPixels = count;
      dominant = key;
    }
  }
  const dr = (dominant >> 16) & 255;
  const dg = (dominant >> 8) & 255;
  const db = dominant & 255;
  let contentPixels = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const diff = Math.abs(rgba[i] - dr) + Math.abs(rgba[i + 1] - dg) + Math.abs(rgba[i + 2] - db);
    if (diff > tolerance) contentPixels++;
  }
  return {
    total,
    colors: counts.size,
    dominant: `#${dominant.toString(16).padStart(6, "0")}`,
    dominantPixels,
    contentPixels,
    contentRatio: contentPixels / total,
  };
}

/** 逐帧分析；返回 { frames:[...], distinctHashes, nonEmptyFrames, distinctNonEmptyPairs, minAdjacentDiff }。 */
export function analyzeFrames(frames, width, height, options = {}) {
  const { tolerance = CONTENT_TOLERANCE, minPixels = MIN_CONTENT_PIXELS, minRatio = MIN_CONTENT_RATIO } = options;
  const hashes = hashRgbaFrames(frames);
  const stats = frames.map((frame) => frameContentStats(frame, width, height, tolerance));
  const nonEmpty = stats.map((s) => s.contentPixels >= minPixels && s.contentRatio >= minRatio);
  const emptyIndex = nonEmpty.findIndex((ok) => ok);
  const distinct = new Set(hashes);
  // 相邻帧差异（0-255 平均绝对差），用于说明“确实在动”。
  const adjacentDiff = [];
  for (let i = 1; i < frames.length; i++) {
    let diff = 0;
    const a = frames[i - 1];
    const b = frames[i];
    for (let p = 0; p < a.length; p += 4) {
      diff += Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2]);
    }
    adjacentDiff.push(diff / ((a.length / 4) * 3));
  }
  const nonEmptyFrames = nonEmpty.filter(Boolean).length;
  return {
    hashes,
    stats,
    nonEmpty,
    nonEmptyFrames,
    firstNonEmptyIndex: emptyIndex,
    distinctHashes: distinct.size,
    distinctNonEmptyPairs: nonEmptyFrames >= 2 && distinct.size >= 2,
    minAdjacentDiff: adjacentDiff.length ? Math.min(...adjacentDiff) : 0,
    maxAdjacentDiff: adjacentDiff.length ? Math.max(...adjacentDiff) : 0,
  };
}

// ---------------------------------------------------------------------------
// 调色板量化（median cut）：把 >256 色的帧条压成可索引 PNG 的共享调色板
// ---------------------------------------------------------------------------

/**
 * 中位切分（median cut）把帧条像素量化到 ≤maxColors 的共享 RGB 调色板，返回新的帧 Buffer。
 * 背景：headless Chrome 截出的 WebGL/Canvas 帧通常数千种颜色，直接编码为 RGB PNG 时体积很大；
 * 画廊卡片帧条只有 200px 宽，量化到 256 色视觉损失很小，却能让 PNG 走索引色（color type 3）路径。
 * 全部帧共用一张调色板（PNG 帧条只有一个 PLTE），同一条帧条的相邻帧颜色因此保持稳定。
 * 直方图按每通道 5-bit 分箱（32³），调色板由精确像素加权平均得到；映射用 5-bit LUT + 调色板最近色。
 * 返回 { frames, palette, quantized }；若原帧唯一色已 ≤maxColors 则原样返回（编码器会走无损索引路径）。
 */
export function quantizeFrames(frames, width, height, maxColors = 256) {
  const frameBytes = width * height * 4;
  for (let i = 0; i < frames.length; i++) {
    if (!Buffer.isBuffer(frames[i]) || frames[i].length !== frameBytes) throw new Error("quantizeFrames: 帧字节数不符");
  }
  const hist = new Map();
  const exact = new Set();
  let exactOverflow = false;
  for (const frame of frames) {
    for (let i = 0; i < frame.length; i += 4) {
      if (frame[i + 3] !== 255) continue; // 截图产物应当是不透明的，透明像素极少见
      if (!exactOverflow) {
        exact.add((frame[i] << 16) | (frame[i + 1] << 8) | frame[i + 2]);
        if (exact.size > maxColors) exactOverflow = true;
      }
      const key = ((frame[i] >> 3) << 10) | ((frame[i + 1] >> 3) << 5) | (frame[i + 2] >> 3);
      hist.set(key, (hist.get(key) || 0) + 1);
    }
  }
  if (!exactOverflow) return { frames, palette: null, quantized: false };

  let boxes = [
    [...hist.entries()].map(([key, count]) => ({
      r: ((key >> 10) & 31) * 8 + 4,
      g: ((key >> 5) & 31) * 8 + 4,
      b: (key & 31) * 8 + 4,
      count,
    })),
  ];
  const channelRange = (box, channel) => {
    let lo = 255;
    let hi = 0;
    for (const entry of box) {
      if (entry[channel] < lo) lo = entry[channel];
      if (entry[channel] > hi) hi = entry[channel];
    }
    return { channel, range: hi - lo };
  };
  while (boxes.length < maxColors) {
    let bestIndex = -1;
    let bestScore = -1;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.length < 2) continue;
      const widest = ["r", "g", "b"].map((channel) => channelRange(box, channel)).reduce((a, b) => (b.range > a.range ? b : a));
      const weight = box.reduce((sum, entry) => sum + entry.count, 0);
      const score = widest.range * Math.log2(weight + 1);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }
    if (bestIndex < 0) break;
    const box = boxes[bestIndex];
    const widest = ["r", "g", "b"].map((channel) => channelRange(box, channel)).reduce((a, b) => (b.range > a.range ? b : a));
    box.sort((a, b) => a[widest.channel] - b[widest.channel]);
    const total = box.reduce((sum, entry) => sum + entry.count, 0);
    let acc = 0;
    let split = 1;
    for (let i = 0; i < box.length - 1; i++) {
      acc += box[i].count;
      if (acc >= total / 2) {
        split = i + 1;
        break;
      }
    }
    boxes.splice(bestIndex, 1, box.slice(0, split), box.slice(split));
  }
  const palette = boxes
    .filter((box) => box.length)
    .map((box) => {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (const entry of box) {
        r += entry.r * entry.count;
        g += entry.g * entry.count;
        b += entry.b * entry.count;
        n += entry.count;
      }
      return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
    });
  if (!palette.length) return { frames, palette: null, quantized: false };

  // 5-bit 粗色 → 调色板索引查找表（32768 项，惰性填充）
  const LUT = new Uint8Array(32768);
  LUT.fill(255);
  const nearestIndex = (r, g, b) => {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const entry = palette[i];
      const dist = (entry[0] - r) ** 2 + (entry[1] - g) ** 2 + (entry[2] - b) ** 2;
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    return best;
  };
  const lookup = (r, g, b) => {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let index = LUT[key];
    if (index === 255) {
      index = nearestIndex(((r >> 3) << 3) + 4, ((g >> 3) << 3) + 4, ((b >> 3) << 3) + 4);
      LUT[key] = index;
    }
    return index;
  };
  const quantizedFrames = frames.map((frame) => {
    const out = Buffer.alloc(frame.length);
    for (let i = 0; i < frame.length; i += 4) {
      const slot = lookup(frame[i], frame[i + 1], frame[i + 2]);
      const entry = palette[slot];
      out[i] = entry[0];
      out[i + 1] = entry[1];
      out[i + 2] = entry[2];
      out[i + 3] = 255;
    }
    return out;
  });
  return { frames: quantizedFrames, palette, quantized: true };
}

// ---------------------------------------------------------------------------
// 固定版本检出 / catalog / 许可
// ---------------------------------------------------------------------------

/**
 * 定位并核对固定版本检出：git HEAD 必须等于 catalog 的固定 commit；requiredFiles 必须存在。
 * @param {{projectId:string, pinnedCommit:string, requiredFiles:string[], checkoutEnv?:string, defaultSubdir?:string}} config
 */
export function verifyCheckout(config, { root = MODULE_ROOT, checkoutDir } = {}) {
  const { projectId, pinnedCommit, requiredFiles, checkoutEnv, defaultSubdir } = config;
  const candidates = [];
  const push = (dir) => {
    if (!dir) return;
    const abs = resolve(dir);
    if (!candidates.includes(abs)) candidates.push(abs);
  };
  if (checkoutDir) {
    push(checkoutDir);
    push(join(checkoutDir, defaultSubdir || projectId));
    push(join(checkoutDir, projectId));
  }
  if (checkoutEnv && process.env[checkoutEnv]) {
    push(process.env[checkoutEnv]);
    push(join(process.env[checkoutEnv], defaultSubdir || projectId));
  }
  push(join(root, "work", "reference", defaultSubdir || projectId));
  push(join(root, "work", "reference", projectId));
  const dir = candidates.find((candidate) => requiredFiles.every((file) => existsSync(join(candidate, file))));
  if (!dir) {
    throw new Error(
      `${projectId}: 找不到固定版本检出（已找：${candidates.join(", ")}）。\n` +
        `  准备：git clone <repo> && git checkout ${pinnedCommit}` +
        (checkoutEnv ? `\n  或用 ${checkoutEnv} / --checkout 指向共享只读检出` : "")
    );
  }
  let commit;
  try {
    commit = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8", windowsHide: true }).trim();
  } catch (err) {
    throw new Error(`${projectId}: 无法读取 ${dir} 的 git HEAD：${String((err && err.message) || err).split("\n")[0]}`);
  }
  if (commit !== pinnedCommit) {
    throw new Error(`${projectId}: ${dir} 的 HEAD 是 ${commit}，期望固定版本 ${pinnedCommit}`);
  }
  return { dir, commit, files: requiredFiles.map((file) => join(dir, file)) };
}

/** 读取 catalog/references.json 中某项目的 effects；缺失即报错。 */
export function readCatalogProject(root, projectId) {
  const file = join(root, "catalog", "references.json");
  const catalog = JSON.parse(readFileSync(file, "utf8"));
  const project = (catalog.projects || []).find((p) => p.id === projectId);
  if (!project) throw new Error(`${projectId}: catalog/references.json 缺少该项目`);
  if (!Array.isArray(project.effects) || !project.effects.length) throw new Error(`${projectId}: catalog 没有 effects`);
  return project;
}

/** 计算 checkedInputs：固定版本里的文件存在性/大小/sha256（不存在时 null + error）。 */
export function collectCheckedInputs(checkoutDir, relativePaths) {
  return relativePaths.map((relativePath) => {
    const abs = join(checkoutDir, relativePath);
    if (!existsSync(abs)) return { path: relativePath, exists: false, bytes: null, sha256: null, error: "ENOENT" };
    const buf = readFileSync(abs);
    return { path: relativePath, exists: true, bytes: buf.length, sha256: sha256Hex(buf) };
  });
}

// ---------------------------------------------------------------------------
// 本地静态服务器（只读）
// ---------------------------------------------------------------------------

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".bin": "application/octet-stream",
  ".ktx": "application/octet-stream",
  ".glb": "model/gltf-binary",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
};

/**
 * Replacement routes are a hard contract: if a project declares an override, the page must request it. This is
 * exported so tests can exercise both the success and the failure path without baking a whole project.
 */
export function assertOverridesHit(projectId, declaredOverrides, hitOverrides) {
  const missing = Object.keys(declaredOverrides || {}).filter((key) => !hitOverrides.has(key));
  if (missing.length) {
    throw new Error(`${projectId}: 声明的素材替代路由未被页面请求：${missing.join(", ")}（已命中 ${[...hitOverrides].join(", ") || "无"}）`);
  }
}

/**
 * 启动只读静态服务器。rewrites: [{from,to}] 对 HTML 文本做字符串替换（用于修正上游写死的
 * //localhost:3001 运行时路径），只在内存里改写，不写检出。
 * 返回 { origin, port, requests, close }。
 */
export async function startStaticServer({ rootDir, rewrites = [], overrides = {} }) {
  const root = resolve(rootDir);
  const requests = [];
  const hitOverrides = new Set();
  const overrideHits = new Map();
  const server = createServer((req, res) => {
    try {
      const urlPath = decodeURIComponent(String(req.url || "/").split("?")[0]);
      // URL paths are always POSIX; Node's path.normalize returns backslashes on Windows. The override keys
      // are forward-slash URLs, so normalize as POSIX before lookup.
      const rel = posix.normalize(urlPath).replace(/^([/\\])+/, "");
      const override = overrides[rel] || overrides["/" + rel] || null;
      if (override) {
        hitOverrides.add(rel);
        overrideHits.set(rel, (overrideHits.get(rel) || 0) + 1);
        requests.push({ path: urlPath, status: 200, override: true });
        res.writeHead(200, { "content-type": override.type || "application/octet-stream", "content-length": override.body.length });
        res.end(override.body);
        return;
      }
      const abs = resolve(root, rel);
      if (abs !== root && !abs.startsWith(root + sep)) {
        requests.push({ path: urlPath, status: 403 });
        res.writeHead(403, { "content-type": "text/plain" });
        res.end("forbidden");
        return;
      }
      if (!existsSync(abs) || !statSync(abs).isFile()) {
        requests.push({ path: urlPath, status: 404 });
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("not found");
        return;
      }
      const ext = extname(abs).toLowerCase();
      let body = readFileSync(abs);
      const headers = { "content-type": MIME[ext] || "application/octet-stream", "cache-control": "no-store" };
      if (ext === ".html" && rewrites.length) {
        let text = body.toString("utf8");
        for (const rewrite of rewrites) text = text.split(rewrite.from).join(rewrite.to);
        body = Buffer.from(text, "utf8");
      }
      requests.push({ path: urlPath, status: 200, bytes: body.length });
      res.writeHead(200, headers);
      res.end(body);
    } catch (err) {
      requests.push({ path: String(req.url || ""), status: 500 });
      res.writeHead(500, { "content-type": "text/plain" });
      res.end(String((err && err.message) || err));
    }
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const port = server.address().port;
  return {
    origin: `http://127.0.0.1:${port}`,
    port,
    requests,
    hitOverrides,
    overrideHits,
    close: () => new Promise((resolveClose) => server.close(resolveClose)),
  };
}

// ---------------------------------------------------------------------------
// headless Chrome + CDP
// ---------------------------------------------------------------------------

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "google-chrome",
  "chromium",
  "chromium-browser",
].filter(Boolean);

export function resolveChromePath() {
  for (const candidate of CHROME_CANDIDATES) {
    if (candidate.includes("\\") || candidate.includes("/")) {
      if (existsSync(candidate)) return candidate;
    } else {
      try {
        const found = execFileSync(process.platform === "win32" ? "where.exe" : "which", [candidate], { encoding: "utf8", windowsHide: true })
          .split(/\r?\n/)[0]
          .trim();
        if (found) return found;
      } catch {
        /* try next */
      }
    }
  }
  throw new Error("找不到 headless Chrome。请安装 Chrome，或用 CHROME_PATH 指定可执行文件路径。");
}

/** 最小 CDP 客户端：请求/响应 + 事件订阅（Node 25 内置 WebSocket）。 */
export class CdpClient {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.closed = false;
    this.ready = new Promise((resolveReady, rejectReady) => {
      this.ws.addEventListener("open", resolveReady, { once: true });
      this.ws.addEventListener("error", () => rejectReady(new Error("CDP WebSocket 连接失败")), { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(typeof event.data === "string" ? event.data : Buffer.from(event.data).toString("utf8"));
      } catch {
        return;
      }
      if (message.id && this.pending.has(message.id)) {
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message || "CDP error"));
        else pending.resolve(message.result);
        return;
      }
      if (message.method) {
        for (const handler of this.handlers.get(message.method) || []) {
          try {
            handler(message.params);
          } catch {
            /* 事件回调异常不影响采样 */
          }
        }
      }
    });
    this.ws.addEventListener("close", () => {
      this.closed = true;
      for (const pending of this.pending.values()) pending.reject(new Error("CDP 连接已关闭"));
      this.pending.clear();
    });
  }

  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, new Set());
    this.handlers.get(method).add(handler);
    return () => this.handlers.get(method).delete(handler);
  }

  async send(method, params = {}, timeoutMs = 60000) {
    await this.ready;
    if (this.closed) throw new Error("CDP 连接已关闭");
    const id = this.nextId++;
    const promise = new Promise((resolveSend, rejectSend) => this.pending.set(id, { resolve: resolveSend, reject: rejectSend }));
    const timer = setTimeout(() => {
      if (this.pending.delete(id)) rejectSend(new Error(`CDP ${method} 超时（${timeoutMs}ms）`));
    }, timeoutMs);
    try {
      this.ws.send(JSON.stringify({ id, method, params }));
      return await promise;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 求值一个表达式并返回 JSON.parse 后的结果。 */
  async evaluateAwaitJson(expression, timeoutMs = 30000) {
    const result = await this.send(
      "Runtime.evaluate",
      { expression: `Promise.resolve(${expression}).then((value) => JSON.stringify(value))`, returnByValue: true, awaitPromise: true },
      timeoutMs
    );
    if (result.exceptionDetails) {
      throw new Error(`页面异步求值异常：${(result.exceptionDetails.exception && result.exceptionDetails.exception.description) || result.exceptionDetails.text || ""}`.slice(0, 500));
    }
    const value = result.result && result.result.value;
    return value === undefined ? undefined : JSON.parse(value);
  }

  async evaluateJson(expression, timeoutMs = 30000) {
    const result = await this.send(
      "Runtime.evaluate",
      { expression: `JSON.stringify(${expression})`, returnByValue: true, awaitPromise: false },
      timeoutMs
    );
    if (result.exceptionDetails) {
      throw new Error(`页面求值异常：${(result.exceptionDetails.exception && result.exceptionDetails.exception.description) || result.exceptionDetails.text || ""}`.slice(0, 500));
    }
    const value = result.result && result.result.value;
    if (typeof value !== "string") throw new Error("页面求值没有返回字符串");
    return JSON.parse(value);
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}

/**
 * 启动 headless Chrome。抓帧需要真实 WebGL：使用 Chrome 自带 SwiftShader（--enable-unsafe-swiftshader），
 * 不关闭 GPU；2D Canvas 页面同样适用。
 */
export async function launchChrome({ windowWidth = 480, windowHeight = 320, profilePrefix = "code-fx-media", extraArgs = [] } = {}) {
  const chromePath = resolveChromePath();
  const profileDir = mkdtempSync(join(tmpdir(), `${profilePrefix}-`));
  const portFile = join(profileDir, "DevToolsActivePort");
  const args = [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-default-apps",
    "--disable-sync",
    "--disable-extensions",
    "--disable-breakpad",
    "--disable-dev-shm-usage",
    "--disable-accelerated-2d-canvas",
    "--metrics-recording-only",
    "--mute-audio",
    "--hide-scrollbars",
    "--no-pings",
    "--force-device-scale-factor=1",
    "--enable-unsafe-swiftshader",
    "--disable-ipc-flooding-protection",
    ...extraArgs,
    `--window-size=${windowWidth},${windowHeight}`,
    "about:blank",
  ];
  const child = spawn(chromePath, args, { stdio: "ignore", windowsHide: true });
  const cleanupProfile = () => {
    try {
      rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      /* 临时目录清理失败不影响产物 */
    }
  };
  const kill = async () => {
    try {
      child.kill();
    } catch {
      /* ignore */
    }
    for (let i = 0; i < 100 && child.exitCode === null && child.signalCode === null; i++) await sleep(50);
    if (child.exitCode === null && child.signalCode === null) {
      try {
        spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      } catch {
        /* ignore */
      }
      await sleep(300);
    }
    cleanupProfile();
  };
  let port;
  try {
    port = await new Promise((resolvePort, rejectPort) => {
      let polls = 0;
      const poll = () => {
        if (child.exitCode !== null) return rejectPort(new Error(`Chrome 提前退出（exit=${child.exitCode}）`));
        if (existsSync(portFile)) {
          const first = readFileSync(portFile, "utf8").trim().split(/\r?\n/)[0];
          if (first) return resolvePort(Number(first));
        }
        if (++polls > 600) return rejectPort(new Error("等待 DevToolsActivePort 超时（30s）"));
        setTimeout(poll, 50);
      };
      poll();
    });
  } catch (err) {
    await kill();
    throw err;
  }
  let target;
  try {
    for (let i = 0; i < 200; i++) {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((item) => item.type === "page" && item.webSocketDebuggerUrl);
      if (target) break;
      await sleep(50);
    }
  } catch (err) {
    await kill();
    throw err;
  }
  if (!target) {
    await kill();
    throw new Error("找不到可用的 Chrome page target");
  }
  const cdp = new CdpClient(target.webSocketDebuggerUrl);
  const state = { context: null };
  try {
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    await cdp.send("Page.setInterceptFileChooserDialog", { enabled: false }).catch(() => {});
    // 所有请求先暂停：只放行本地静态服务器 / data / blob，其余一律拦截（完全离线，并作为证据记录）。
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
  } catch (err) {
    cdp.close();
    await kill();
    throw err;
  }
  cdp.on("Fetch.requestPaused", ({ requestId, request }) => {
    const context = state.context;
    const url = request.url;
    if (!context) {
      // 非烘焙采样场景（例如画廊 file:// 抽检）：不做网络拦截，直接放行。
      cdp.send("Fetch.continueRequest", { requestId }).catch(() => {});
      return;
    }
    let parsed = null;
    try {
      parsed = new URL(url);
    } catch {
      /* data:/blob: 等 */
    }
    const local = parsed && context && parsed.origin === context.origin;
    if (!parsed || url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("about:") || local) {
      if (context) context.requests.push({ url, resourceType: request.resourceType });
      cdp.send("Fetch.continueRequest", { requestId }).catch(() => {});
      return;
    }
    if (context) context.externalRequests.push({ url, resourceType: request.resourceType });
    cdp.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }).catch(() => {});
  });
  cdp.on("Runtime.exceptionThrown", (params) => {
    const context = state.context;
    if (!context) return;
    const details = params.exceptionDetails || {};
    context.exceptions.push({
      text: String((details.exception && (details.exception.description || details.exception.value)) || details.text || "unknown").slice(0, 800),
      url: details.url || null,
      lineNumber: details.lineNumber ?? null,
    });
  });
  cdp.on("Runtime.consoleAPICalled", (params) => {
    const context = state.context;
    if (!context) return;
    const text = (params.args || [])
      .map((arg) => (arg.value !== undefined ? arg.value : arg.description || arg.type))
      .join(" ")
      .slice(0, 600);
    context.console.push({ type: params.type, text });
  });
  cdp.on("Runtime.exceptionRevoked", () => {});
  cdp.on("Page.javascriptDialogOpening", ({ message, type }) => {
    const context = state.context;
    if (context) context.dialogs.push({ type, message: String(message).slice(0, 300) });
    cdp.send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
  });
  let userAgent = null;
  try {
    const version = await cdp.send("Browser.getVersion");
    userAgent = version.product || null;
  } catch {
    /* 可选 */
  }
  return {
    cdp,
    chromePath,
    userAgent,
    /** 切换当前页面采样上下文（每页一份，用于收集请求/异常证据）。 */
    setContext(context) {
      state.context = context;
    },
    async close() {
      cdp.close();
      await kill();
    },
  };
}

// ---------------------------------------------------------------------------
// 页面采样
// ---------------------------------------------------------------------------

export class CaptureFailure extends Error {
  constructor(reason, observed) {
    super(reason);
    this.name = "CaptureFailure";
    this.observed = observed || null;
  }
}

/** 每帧指针位置：canvas 归一化坐标下的 Lissajous 曲线（用于需要鼠标交互的示例）。 */
function pointerPosition(plan, frameIndex, totalFrames) {
  const t = totalFrames <= 1 ? 0 : frameIndex / (totalFrames - 1);
  const turns = plan.turns ?? 1;
  const phase = plan.phase ?? 0;
  const angle = 2 * Math.PI * turns * t + phase;
  const cx = plan.cx ?? 0.5;
  const cy = plan.cy ?? 0.5;
  const rx = plan.rx ?? 0.32;
  const ry = plan.ry ?? 0.26;
  return {
    fx: Math.min(0.97, Math.max(0.03, cx + rx * Math.cos(angle))),
    fy: Math.min(0.97, Math.max(0.03, cy + ry * Math.sin(angle) + ((plan.driftY ?? 0) * t))),
  };
}

function describeInput(plan) {
  if (!plan) return null;
  const out = { type: "synthetic-mouse" };
  if (plan.press) out.press = "mousePressed at frame 0 (hold through capture)";
  if (plan.moves) {
    out.moves = {
      path: "lissajous",
      center: [plan.cx ?? 0.5, plan.cy ?? 0.5],
      radius: [plan.rx ?? 0.32, plan.ry ?? 0.26],
      turns: plan.turns ?? 1,
    };
  }
  if (plan.clicks && plan.clicks.length) out.clicks = plan.clicks.map((click) => ({ frame: click.frame, at: [click.fx, click.fy] }));
  if (plan.holds && plan.holds.length) out.holds = plan.holds.map((hold) => ({ frame: hold.frame, holdFrames: hold.hold, at: [hold.fx, hold.fy] }));
  return out;
}

/** Install a fixed-seed, fixed-step virtual clock before any example script runs. Screenshots are then taken
 *  after explicit tick advances instead of relying on wall-clock timing, so two bakes on the same Chrome build
 *  see the same simulation state (the remaining source of byte drift is GPU rasterization, which the rebake
 *  verifier checks explicitly). */
export function deterministicClockPrelude() {
  return `(function () {
  "use strict";
  var SIM_HZ = ${SIM_HZ};
  var state = ${PRNG_SEED >>> 0};
  Math.random = function () {
    state = (state + 0x6D2B79F5) | 0;
    var t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  var now = 0;
  Date.now = function () { return now; };
  var RealDate = Date;
  function VirtualDate() {
    if (!(this instanceof VirtualDate)) return new RealDate(now).toString();
    var args = Array.prototype.slice.call(arguments);
    if (!args.length) return new RealDate(now);
    return new (Function.prototype.bind.apply(RealDate, [null].concat(args)))();
  }
  VirtualDate.now = function () { return now; };
  VirtualDate.parse = RealDate.parse;
  VirtualDate.UTC = RealDate.UTC;
  VirtualDate.prototype = RealDate.prototype;
  window.Date = VirtualDate;
  try { Object.defineProperty(performance, "now", { configurable: true, value: function () { return now; } }); }
  catch (e) { performance.now = function () { return now; }; }
  var rafQueue = new Map();
  var nextRafId = 1;
  window.requestAnimationFrame = function (cb) { var id = nextRafId++; rafQueue.set(id, cb); return id; };
  window.cancelAnimationFrame = function (id) { rafQueue.delete(id); };
  // Track images created via new Image() (Proton textures are not in document.images) so startup can wait for
  // decode before freezing virtual time; otherwise texture-upload order becomes a nondeterministic variable.
  try {
    var NativeImage = window.Image;
    window.__createdImages = [];
    window.Image = function Image() {
      var img = new NativeImage();
      window.__createdImages.push(img);
      return img;
    };
    window.Image.prototype = NativeImage.prototype;
  } catch (e) { window.__createdImages = []; }
  var timers = new Map();
  var nextTimerId = 1;
  var timerSeq = 0;
  function schedule(fn, delay, args, repeat) {
    var id = nextTimerId++;
    var ms = Number(delay);
    if (!isFinite(ms) || ms < 0) ms = 0;
    timers.set(id, { due: now + ms, seq: timerSeq++, fn: fn, args: args, interval: repeat ? Math.max(1, ms) : 0 });
    return id;
  }
  window.setTimeout = function (fn, delay) { return schedule(fn, delay, Array.prototype.slice.call(arguments, 2), false); };
  window.setInterval = function (fn, delay) { return schedule(fn, delay, Array.prototype.slice.call(arguments, 2), true); };
  window.clearTimeout = function (id) { timers.delete(id); };
  window.clearInterval = function (id) { timers.delete(id); };
  function runDueTimers() {
    for (;;) {
      var bestId = -1, best = null;
      timers.forEach(function (timer, id) {
        if (timer.due <= now && (!best || timer.due < best.due || (timer.due === best.due && timer.seq < best.seq))) { best = timer; bestId = id; }
      });
      if (!best) return;
      if (best.interval) { best.due += best.interval; best.seq = timerSeq++; timers.set(bestId, best); }
      else timers.delete(bestId);
      best.fn.apply(null, best.args);
    }
  }
  function flushRaf() {
    if (!rafQueue.size) return;
    var batch = [];
    rafQueue.forEach(function (cb) { batch.push(cb); });
    rafQueue.clear();
    for (var i = 0; i < batch.length; i++) batch[i](now);
  }
  window.__tick = function (n) {
    for (var i = 0; i < n; i++) { now += 1000 / SIM_HZ; runDueTimers(); flushRaf(); }
    return now;
  };
  window.__rafPending = function () { return rafQueue.size; };
})();`;
}

/**
 * Wait for images lazily created during a virtual tick (Proton's image Body may create `new Image()` only when
 * the first particle is emitted). The virtual simulation must not advance to the next frame until these textures
 * have finished loading/decoding, otherwise texture-upload timing (e.g. bubble.png/bone.png delayed by 150ms)
 * changes frame hashes. Returns the new tracked image count.
 */
async function settleTrackedImages(browser, lastCount, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let state;
    try {
      state = await browser.cdp.evaluateJson(`(() => {
        const imgs = window.__createdImages || [];
        return { count: imgs.length, ready: imgs.every((img) => img.complete) };
      })()`);
    } catch {
      return lastCount;
    }
    if (!state || state.count <= lastCount) return lastCount;
    if (state.ready) {
      try {
        await browser.cdp.evaluateAwaitJson(`(async () => {
          const imgs = (window.__createdImages || []).slice(${lastCount});
          await Promise.all(imgs.map((img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve())));
          return true;
        })()`, 10000);
      } catch {
        /* decode is best-effort; complete state is the hard gate */
      }
      return state.count;
    }
    await sleep(20);
  }
  return lastCount;
}

/**
 * 打开一个示例页并采样。
 * spec: {
 *   sourceId, sourcePath, viewport:{width,height}, canvasSelector,
 *   frameCount, fps, settleMs, targetWidth,
 *   hideSelectors?:string[], extraCss?:string, input?:{...}
 * }
 * 返回 { frames, width, height, nativeWidth, nativeHeight, sampling, page, input }。
 */
export async function captureAsset({ browser, origin, spec, log = () => {} }) {
  const context = { origin, requests: [], externalRequests: [], exceptions: [], console: [], dialogs: [] };
  browser.setContext(context);
  const viewport = spec.viewport || { width: 400, height: 224 };
  const selector = spec.canvasSelector || "canvas";
  const frameCount = spec.frameCount;
  const fps = spec.fps;
  if (!Number.isInteger(frameCount) || frameCount < MIN_FRAMES || frameCount > MAX_FRAMES) throw new Error(`spec ${spec.sourceId}: frameCount 非法`);
  if (!(fps >= 8 && fps <= 15)) throw new Error(`spec ${spec.sourceId}: fps 必须 8-15`);
  const url = `${origin}/${spec.sourcePath}`;

  const fail = (reason, extra = {}) =>
    new CaptureFailure(`${spec.sourceId}: ${reason}`, {
      url,
      viewport,
      ...extra,
      exceptions: context.exceptions,
      consoleErrors: context.console.filter((entry) => entry.type === "error"),
      externalRequests: context.externalRequests,
      dialogs: context.dialogs,
      requests: context.requests.length,
    });

  try {
    await browser.cdp.send("Emulation.setDeviceMetricsOverride", {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await browser.cdp.send("Page.navigate", { url }, 30000);
  } catch (err) {
    throw fail(`导航失败：${err.message}`, {});
  }

  // 等文档就绪 + 目标 canvas 出现。
  const readyDeadline = Date.now() + 30000;
  let ready = null;
  while (Date.now() < readyDeadline) {
    try {
      ready = await browser.cdp.evaluateJson(
        `(() => {
          const canvas = document.querySelector(${JSON.stringify(selector)});
          const rect = canvas ? canvas.getBoundingClientRect() : null;
          return {
            readyState: document.readyState,
            hasCanvas: !!canvas,
            rect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
            title: document.title || null,
            canvases: document.querySelectorAll("canvas").length,
          };
        })()`,
        10000
      );
    } catch {
      ready = null; // 上下文在导航期间会销毁，重试
    }
    if (ready && ready.readyState === "complete" && ready.hasCanvas && ready.rect && ready.rect.width > 8 && ready.rect.height > 8) break;
    await sleep(100);
  }
  if (!ready || !ready.rect) throw fail("30s 内页面未就绪或找不到目标 canvas", { ready });

  // 隐藏非目标 canvas（Stats.js / profiler 覆盖层）与页面标签，只保留示例画面。
  try {
    await browser.cdp.evaluateJson(`(() => {
      const target = document.querySelector(${JSON.stringify(selector)});
      for (const canvas of document.querySelectorAll("canvas")) {
        if (canvas !== target) canvas.style.visibility = "hidden";
      }
      for (const child of document.body.children) {
        if (child === target || (typeof child.contains === "function" && child.contains(target))) continue;
        child.style.visibility = "hidden";
      }
      for (const sel of ${JSON.stringify(spec.hideSelectors || [])}) document.querySelectorAll(sel).forEach((el) => { el.style.display = "none"; });
      // Normalize any load-order-dependent resize handler: some Proton pages initialize emitter geometry from
      // canvas/window size in window.onresize. A deterministic synthetic resize makes the final state independent
      // of whether Chrome happened to deliver a native resize event before or after the page scripts ran.
      try { window.dispatchEvent(new Event("resize")); } catch { /* page may not care */ }
      // After the deterministic resize, freeze resize handling: a late native resize delivered by Chrome would
      // otherwise reinitialize canvas dimensions / emitter positions at an unpredictable point in the timeline.
      try {
        window.onresize = null;
        window.addEventListener("resize", (event) => event.stopImmediatePropagation(), true);
      } catch { /* ignore */ }
      for (const sel of ["#stats", "#profiler", ".stats", "#fps", "#ms"]) document.querySelectorAll(sel).forEach((el) => { el.style.display = "none"; });
      const style = document.createElement("style");
      style.textContent = ${JSON.stringify(spec.extraCss || "")};
      document.head.appendChild(style);
      return true;
    })()`, 10000);
  } catch {
    /* overlay 隐藏是尽力而为 */
  }

  const tick = async (steps) => browser.cdp.evaluateJson(`window.__tick(${Math.max(1, Math.round(steps))})`, 60000);
  // Warm the HTTP cache for image-Body assets before the simulation starts. Several Proton demos create their
  // textures on the first particle emission (during __tick); preloading the exact same URLs makes the later
  // `new Image()` callbacks warm and independent of network ordering/150ms response jitter.
  if (Array.isArray(spec.preloadImages) && spec.preloadImages.length) {
    try {
      await browser.cdp.evaluateAwaitJson(`(async () => {
        const urls = ${JSON.stringify(spec.preloadImages)};
        await Promise.all(urls.map((url) => new Promise((done) => {
          const img = new Image();
          img.onload = () => done(true);
          img.onerror = () => done(false);
          img.src = url;
        })));
        return urls.length;
      })()`, 15000);
    } catch {
      /* preload best-effort; the bake-time image settle still gates */
    }
  }
  // 固定版本 Proton 的 fireworks 示例调用 Proton.MathUtils.randomColor，但该版本只导出 MathUtil；真实浏览器
  // 通常还没触发粒子死亡所以不报错，确定性的长采样会触发。只在本页面补别名，效果逻辑不变并记录到 observed。
  const runtimeShims = await browser.cdp.evaluateJson(`(() => {
    if (window.Proton && window.Proton.MathUtil && !window.Proton.MathUtils) {
      window.Proton.MathUtils = window.Proton.MathUtil;
      return ["Proton.MathUtils aliased to Proton.MathUtil (fixed-build demo API name mismatch)"];
    }
    return [];
  })()`, 10000);
  // Wait for images/resources with real network time, then advance the deterministic virtual clock instead of
  // sleeping: the example's rAF/timers only progress through __tick, so both bakes start from identical state.
  const settleMs = spec.settleMs ?? 2000;
  const settleStart = Date.now();
  let lastResourceCount = -1;
  let resourcesStableSince = Date.now();
  try {
    while (Date.now() - settleStart < 8000) {
      const state = await browser.cdp.evaluateJson(`(() => {
        const created = window.__createdImages || [];
        return {
          imagesReady: [...document.images].every((img) => img.complete) && created.every((img) => img.complete),
          createdImages: created.length,
          resourceCount: performance.getEntriesByType("resource").length,
        };
      })()`);
      if (state.resourceCount !== lastResourceCount) {
        lastResourceCount = state.resourceCount;
        resourcesStableSince = Date.now();
      }
      // Resource timing entries include images created via `new Image()` (e.g. Proton textures) that are not in
      // document.images; waiting for both a stable count and a real decode window prevents texture-upload races.
      if (state.imagesReady && state.resourceCount > 0 && Date.now() - resourcesStableSince >= 300) break;
      await sleep(100);
    }
  } catch {
    /* ignore */
  }
  try {
    await browser.cdp.evaluateAwaitJson(`(async () => {
      const imgs = window.__createdImages || [];
      await Promise.all(imgs.map((img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve())));
      return true;
    })()`, 10000);
  } catch {
    /* decode is best-effort */
  }
  let lastImageCount = await browser.cdp.evaluateJson(`(() => (window.__createdImages || []).length)()`);
  // Let real image/load event handlers finish registering their rAF loop before we take over virtual time.
  const loopDeadline = Date.now() + 2000;
  while (Date.now() < loopDeadline) {
    try {
      const pending = await browser.cdp.evaluateJson("window.__rafPending ? window.__rafPending() : 0");
      if (pending > 0) break;
    } catch {
      /* page may still be initializing */
    }
    await sleep(40);
  }
  await sleep(1500);
  await tick(Math.round((settleMs / 1000) * SIM_HZ));
  lastImageCount = await settleTrackedImages(browser, lastImageCount);

  // 重新取 canvas 矩形（页面可能在 settle 期间 resize）。
  const rect = await browser.cdp.evaluateJson(
    `(() => {
      const canvas = document.querySelector(${JSON.stringify(selector)});
      if (!canvas) return null;
      const r = canvas.getBoundingClientRect();
      return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height, attrWidth: canvas.width, attrHeight: canvas.height };
    })()`
  );
  if (!rect || rect.width <= 8 || rect.height <= 8) throw fail("目标 canvas 尺寸无效", { rect });
  const targetSize = targetFrameSize(Math.round(rect.width), Math.round(rect.height), spec.targetWidth || TARGET_WIDTH);

  const plan = spec.input || null;
  const toViewport = (fx, fy) => ({ x: rect.x + fx * rect.width, y: rect.y + fy * rect.height });
  const mouse = async (type, point, extra = {}) => {
    await browser.cdp.send("Input.dispatchMouseEvent", {
      type,
      x: Math.round(point.x),
      y: Math.round(point.y),
      button: type === "mouseMoved" ? "none" : "left",
      buttons: extra.buttons ?? (type === "mousePressed" || type === "dragging" ? 1 : 0),
      clickCount: type === "mousePressed" || type === "mouseReleased" ? 1 : 0,
      ...extra,
    });
  };
  let pressed = false;
  const initialPointer = pointerPosition(plan || {}, 0, frameCount);
  const startPosition = plan && plan.moves ? toViewport(initialPointer.fx, initialPointer.fy) : null;
  if (plan && (plan.press || (plan.holds && plan.holds.length))) {
    const point = startPosition || toViewport(plan.startFx ?? 0.5, plan.startFy ?? 0.5);
    try {
      await mouse("mousePressed", point, { buttons: 1 });
      pressed = true;
    } catch {
      /* 有些页面在首帧前不接受输入，忽略 */
    }
  }

  const rawFrames = [];
  const captureTimes = [];
  const captureMode = spec.capture || "screenshot";
  const frameSteps = Math.max(1, Math.round(SIM_HZ / fps));
  for (let index = 0; index < frameCount; index++) {
    if (plan) {
      const pointer = pointerPosition(plan, index, frameCount);
      const position = toViewport(pointer.fx, pointer.fy);
      try {
        if (plan.moves) await mouse("mouseMoved", position, { buttons: pressed ? 1 : 0 });
        for (const hold of plan.holds || []) {
          if (hold.frame === index) {
            await mouse("mousePressed", toViewport(hold.fx, hold.fy), { buttons: 1 });
            pressed = true;
          }
          if (hold.frame === index - hold.hold) {
            await mouse("mouseReleased", toViewport(hold.fx, hold.fy), { buttons: 0 });
            pressed = false;
          }
        }
        for (const click of plan.clicks || []) {
          if (click.frame === index) {
            const point = toViewport(click.fx, click.fy);
            await mouse("mouseMoved", point, { buttons: 0 });
            await mouse("mousePressed", point, { buttons: 1 });
            await mouse("mouseReleased", point, { buttons: 0 });
          }
        }
      } catch {
        /* 输入失败不应中断采样 */
      }
    }
    // Do not advance simulation across a texture that was created by the previous tick until it is decoded.
    lastImageCount = await settleTrackedImages(browser, lastImageCount);
    // Let CDP deliver synthetic input before stepping the virtual frame.
    await sleep(8);
    const capturedAt = (index * 1000) / fps;
    let png;
    if (captureMode === "canvas") {
      // Tick and read the canvas in the SAME JS task before the browser composites: works for Canvas2D and for
      // WebGL canvases without preserveDrawingBuffer, and removes compositor timing from the sampled pixels.
      const dataUrl = await browser.cdp.evaluateJson(
        `(() => { window.__tick(${frameSteps}); const canvas = document.querySelector(${JSON.stringify(selector)}); if (!canvas) return null; return canvas.toDataURL("image/png"); })()`,
        30000
      );
      if (!dataUrl || !dataUrl.startsWith("data:image/png;base64,")) throw fail(`第 ${index} 帧 canvas.toDataURL 失败`, { rect, targetSize });
      png = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
    } else {
      await tick(frameSteps);
      await sleep(50);
      let shot;
      try {
        shot = await browser.cdp.send(
          "Page.captureScreenshot",
          {
            format: "png",
            fromSurface: true,
            captureBeyondViewport: true,
            clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 },
          },
          30000
        );
      } catch (err) {
        throw fail(`第 ${index} 帧截图失败：${err.message}`, { rect, targetSize });
      }
      png = Buffer.from(shot.data, "base64");
    }
    let decoded;
    try {
      decoded = decodePng(png);
    } catch (err) {
      throw fail(`第 ${index} 帧 PNG 解码失败：${err.message}`, { rect, targetSize });
    }
    rawFrames.push(decoded);
    captureTimes.push({ targetMs: Math.round((index * 1000) / fps), capturedAtMs: Math.round(capturedAt) });
  }
  if (pressed) {
    try {
      await mouse("mouseReleased", startPosition || toViewport(0.5, 0.5), { buttons: 0 });
    } catch {
      /* ignore */
    }
  }

  if (context.externalRequests.length) {
    throw fail(`尝试加载第三方网络资源（已拦截）：${context.externalRequests.slice(0, 3).map((r) => r.url).join(", ")}`, {
      rect,
      externalRequests: context.externalRequests,
    });
  }

  const frames = rawFrames.map((decoded) => resizeRgbaBox(decoded.rgba, decoded.width, decoded.height, targetSize.width, targetSize.height));
  const analysis = analyzeFrames(frames, targetSize.width, targetSize.height, {
    minPixels: spec.minContentPixels ?? undefined,
    minRatio: spec.minContentRatio ?? undefined,
  });
  const fatal = context.exceptions.find((exception) => /未捕获|Uncaught/i.test(exception.text));
  const observed = {
    url,
    title: ready.title,
    viewport,
    canvasRect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
    canvasAttr: { width: rect.attrWidth, height: rect.attrHeight },
    nativeFrame: { width: rawFrames[0].width, height: rawFrames[0].height },
    frame: { width: targetSize.width, height: targetSize.height },
    frameCount,
    fps,
    settleMs,
    samplingClock: "virtual",
    simHz: SIM_HZ,
    prngSeed: `0x${PRNG_SEED.toString(16)}`,
    runtimeShims,
    sampling: captureTimes,
    distinctHashes: analysis.distinctHashes,
    nonEmptyFrames: analysis.nonEmptyFrames,
    firstNonEmpty: analysis.stats[analysis.firstNonEmptyIndex] || null,
    minAdjacentDiff: Number(analysis.minAdjacentDiff.toFixed(3)),
    maxAdjacentDiff: Number(analysis.maxAdjacentDiff.toFixed(3)),
    exceptions: context.exceptions,
    consoleErrors: context.console.filter((entry) => entry.type === "error"),
    externalRequests: context.externalRequests,
    dialogs: context.dialogs,
    canvasCount: ready.canvases,
    requests: context.requests.length,
  };
  if (fatal) {
    throw fail(`页面未捕获异常：${fatal.text.split("\n")[0]}`, observed);
  }
  if (analysis.nonEmptyFrames < 2 || analysis.distinctHashes < 2 || !analysis.distinctNonEmptyPairs) {
    throw fail(
      `画面未达到“≥2 帧非空且互异”的成功条件（非空 ${analysis.nonEmptyFrames}/${frameCount} 帧，` +
        `不同帧 ${analysis.distinctHashes}/${frameCount}，最大相邻帧差 ${analysis.maxAdjacentDiff.toFixed(3)}）`,
      { ...observed, frameStats: analysis.stats.map((s) => ({ colors: s.colors, dominant: s.dominant, contentPixels: s.contentPixels, contentRatio: Number(s.contentRatio.toFixed(5)) })) }
    );
  }
  return {
    frames,
    nativeFrames: rawFrames.map((decoded) => decoded.rgba),
    nativeWidth: rawFrames[0].width,
    nativeHeight: rawFrames[0].height,
    width: targetSize.width,
    height: targetSize.height,
    analysis,
    observed,
    input: describeInput(plan),
  };
}

// ---------------------------------------------------------------------------
// 烘焙主流程 / --check
// ---------------------------------------------------------------------------

/**
 * 通用烘焙入口。
 * config: {
 *   projectId, repo, pinnedCommit, licenseId, requiredFiles, checkoutEnv, defaultSubdir,
 *   attribution, generatorRel, cliCommand, checkpointHint,
 *   mediaDir, indexFile, coverageFile, budgetBytes,
 *   fps, maxFrames, targetWidth, defaultFrameCount,
 *   rewrites, hideSelectors, extraCss, runtimeFiles (blocked checkedInputs 用),
 *   readLicense(checkoutDir):{licenseText},
 *   assets: [{sourceId, sourcePath, viewport, canvasSelector, settleMs, frameCount, fps, targetWidth, input, extraCss}]
 * }
 */
export async function runBake(config, options = {}) {
  const { root = MODULE_ROOT, outDir, checkoutDir, check = false, log = () => {} } = options;
  const outRoot = resolve(outDir || root);
  const catalogProject = readCatalogProject(root, config.projectId);
  const byId = new Map(catalogProject.effects.map((effect) => [effect.id, effect]));
  const expectedIds = config.assets.map((asset) => asset.sourceId);
  const missing = expectedIds.filter((id) => !byId.has(id));
  const extra = [...byId.keys()].filter((id) => !expectedIds.includes(id));
  if (missing.length || extra.length) {
    throw new Error(
      `${config.projectId}: ` +
        (missing.length ? `catalog 缺少 assets 里的 ${missing.join(", ")}；` : "") +
        (extra.length ? `assets 未覆盖 catalog 的 ${extra.join(", ")}` : "")
    );
  }
  if (!check) {
    return bakeAssets(config, { root, outRoot, checkoutDir, catalogProject, byId, log });
  }
  return checkOutputs(config, { root, outRoot, checkoutDir, catalogProject, byId, log });
}

function buildBlockedRecord(config, checkout, catalogEffect, sourcePath, failure) {
  const checkedInputs = collectCheckedInputs(checkout.dir, [...new Set([sourcePath, ...config.runtimeFiles])]);
  const observed = failure && failure.observed ? failure.observed : null;
  return {
    uid: `${config.projectId}:${catalogEffect.id}`,
    projectId: config.projectId,
    sourceId: catalogEffect.id,
    name: catalogEffect.name,
    outcome: "blocked",
    reason: (failure && failure.message) || "未捕获的采样失败",
    sourcePath,
    sourceUrl: catalogEffect.sourceUrl || null,
    previewUrl: typeof catalogEffect.previewUrl === "string" ? catalogEffect.previewUrl : null,
    checkedInputs,
    observed,
  };
}

async function bakeAssets(config, { root, outRoot, checkoutDir, catalogProject, byId, log }) {
  const checkout = verifyCheckout(config, { root, checkoutDir });
  const licenseText = normalizeLf(config.readLicense(checkout.dir));
  const server = await startStaticServer({ rootDir: checkout.dir, rewrites: config.rewrites || [], overrides: config.assetOverrides || {} });
  const browser = await launchChrome({ profilePrefix: `code-fx-${config.projectId}-` });
  // Deterministic sampling: install the virtual clock/PRNG before any example navigation. Without this the
  // previous wall-clock screenshots produced different frame hashes on every bake (OGL 8/8, Proton samples).
  await browser.cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: deterministicClockPrelude() });
  const capturedAssets = [];
  const blocked = [];
  try {
    log(`[${config.projectId}] checkout ${checkout.dir} @ ${checkout.commit}`);
    log(`[${config.projectId}] headless Chrome ${browser.userAgent || browser.chromePath}`);
    let index = 0;
    for (const spec of config.assets) {
      index++;
      const catalogEffect = byId.get(spec.sourceId);
      const sourcePath = catalogEffect.sourcePath || spec.sourcePath;
      const sourceSha256 = sha256Hex(readFileSync(join(checkout.dir, sourcePath)));
      const sourceUrl = catalogEffect.sourceUrl || null;
      log(
        `[${index}/${config.assets.length}] ${spec.sourceId} ← ${sourcePath} · ${spec.frameCount}f @${spec.fps}fps ` +
          `viewport ${spec.viewport.width}×${spec.viewport.height} settle ${spec.settleMs ?? 2000}ms`
      );
      let captured;
      try {
        captured = await captureAsset({ browser, origin: server.origin, spec: { ...spec, sourcePath }, log });
      } catch (err) {
        const failure = err instanceof CaptureFailure ? err : new CaptureFailure(`${spec.sourceId}: ${err.message}`, null);
        blocked.push(buildBlockedRecord(config, checkout, catalogEffect, sourcePath, failure));
        log(`  ✗ blocked: ${failure.message}`);
        continue;
      }
      // 原生大图只用于降采样；释放以控制峰值内存。
      captured.nativeFrames = null;
      // 可选：把帧条量化到 ≤256 色的共享调色板，让 PNG 走索引色路径（体积大幅下降，200px 宽几乎无感）。
      const paletteSize = config.paletteSize || 0;
      let encodedFrames = captured.frames;
      let quantized = false;
      let paletteColors = null;
      if (paletteSize) {
        const result = quantizeFrames(captured.frames, captured.width, captured.height, paletteSize);
        encodedFrames = result.frames;
        quantized = result.quantized;
        paletteColors = result.palette ? result.palette.length : null;
      }
      capturedAssets.push({ spec, catalogEffect, sourcePath, sourceSha256, sourceUrl, captured, encodedFrames, quantized, paletteColors, keep: encodedFrames.length });
    }
    assertOverridesHit(config.projectId, config.assetOverrides || {}, server.hitOverrides);
  } finally {
    await browser.close();
    await server.close();
  }

  // 预算自适应：若合计 PNG 字节超过项目预算，按“当前最大者优先”每次减 2 帧（保留前 N 帧，fps 不变），
  // 直到落回预算内。相比固定每资产帧数，这样能吸收不同机器/采样抖动带来的体积波动。
  const minKeepFrames = config.minFitFrames || 8;
  for (const entry of capturedAssets) {
    entry.encoded = encodeStripPng(entry.captured.width, entry.captured.height, entry.encodedFrames);
  }
  let totalBytes = capturedAssets.reduce((sum, entry) => sum + entry.encoded.buffer.length, 0);
  let trimmed = 0;
  for (let guard = 0; totalBytes > config.budgetBytes && guard < 1000; guard++) {
    const candidate = capturedAssets
      .filter((entry) => entry.keep > minKeepFrames)
      .sort((a, b) => b.encoded.buffer.length - a.encoded.buffer.length)[0];
    if (!candidate) break;
    const previousBytes = candidate.encoded.buffer.length;
    candidate.keep -= 2;
    candidate.encoded = encodeStripPng(candidate.captured.width, candidate.captured.height, candidate.encodedFrames.slice(0, candidate.keep));
    totalBytes -= previousBytes - candidate.encoded.buffer.length;
    trimmed++;
  }
  if (trimmed) log(`[${config.projectId}] budget fit: 自动减帧 ${trimmed} 次，合计 ${totalBytes} 字节`);
  if (totalBytes > config.budgetBytes) {
    throw new Error(
      `${config.projectId}: 帧条合计 ${totalBytes} 字节，超过预算 ${config.budgetBytes}（已减到 ${minKeepFrames} 帧）。` +
        `请减少 assets 的 frameCount 或 targetWidth 后重跑 ${config.cliCommand}`
    );
  }

  const assets = [];
  const pngs = new Map();
  for (const entry of capturedAssets) {
    const { spec, catalogEffect, sourcePath, sourceSha256, sourceUrl, captured } = entry;
    const frames = entry.encodedFrames.slice(0, entry.keep);
    const encoded = entry.encoded;
    const relativeFile = `${config.mediaDir}/${spec.sourceId}.png`;
    pngs.set(spec.sourceId, encoded.buffer);
    const asset = {
      uid: `${config.projectId}:${spec.sourceId}`,
      sourceId: spec.sourceId,
      name: catalogEffect.name,
      sourcePath,
      sourceUrl,
      sourceSha256,
      file: relativeFile,
      width: captured.width,
      height: captured.height,
      frames: frames.length,
      fps: spec.fps,
      duration: frames.length / spec.fps,
      loop: true,
      bytes: encoded.buffer.length,
      colorType: encoded.colorType,
      frameHashes: hashRgbaFrames(frames),
      sampling: {
        intervalMs: Math.round(1000 / spec.fps),
        settleMs: spec.settleMs ?? 2000,
        captureTimesMs: captured.observed.sampling.slice(0, frames.length).map((sample) => sample.capturedAtMs),
      },
    };
    if (entry.quantized) asset.quantization = { method: "median-cut 256-color shared RGB palette", paletteColors: entry.paletteColors };
    if (captured.input) asset.input = captured.input;
    assets.push(asset);
  }

  const index = {
    projectId: config.projectId,
    project: {
      repo: config.repo,
      commit: checkout.commit,
      license: config.licenseId,
      licenseText,
      attribution: config.attribution,
      assetOverrides: Object.entries(config.assetOverrides || {}).map(([path, override]) => ({
        path,
        bytes: override.body.length,
        sha256: sha256Hex(override.body),
        hits: server.overrideHits.get(path) || 0,
      })),
      ...(config.extraIndexProject || {}),
    },
    generator: config.generatorRel,
    generation: {
      fps: config.fps,
      maxFrames: config.maxFrames,
      width: config.targetWidth,
      method: "headless Chrome CDP Page.captureScreenshot canvas-clip sampling (offline 127.0.0.1 static server)",
      viewport: "see each asset sourcePath; fixed-canvas demos use their native canvas size",
      sampling: "wall-clock fixed interval after resource/first-frame settle; non-empty+distinct validation",
      targetWidth: config.targetWidth,
      budgetBytes: config.budgetBytes,
      ...(config.paletteSize
        ? { paletteSize: config.paletteSize, paletteMethod: "median-cut shared RGB palette (indexed PNG, color type 3)" }
        : {}),
    },
    assets,
  };
  mkdirSync(join(outRoot, config.mediaDir), { recursive: true });
  for (const asset of assets) writeFileSync(join(outRoot, asset.file), pngs.get(asset.sourceId));
  mkdirSync(dirname(join(outRoot, config.indexFile)), { recursive: true });
  writeFileSync(join(outRoot, config.indexFile), expectedIndexJson(index));
  const coverage = {
    projectId: config.projectId,
    project: { repo: config.repo, commit: checkout.commit, license: config.licenseId },
    generator: config.generatorRel,
    summary: { candidates: config.assets.length, media: assets.length, blocked: blocked.length },
    candidates: blocked,
  };
  mkdirSync(dirname(join(outRoot, config.coverageFile)), { recursive: true });
  writeFileSync(join(outRoot, config.coverageFile), expectedIndexJson(coverage));
  return { index, pngs, blocked, totalBytes, checkout, outRoot, mediaDir: config.mediaDir, indexFile: config.indexFile, coverageFile: config.coverageFile };
}

// ---- --check --------------------------------------------------------------

export function checkOutputs(config, { root = MODULE_ROOT, outRoot, checkoutDir, catalogProject, byId, log = () => {} }) {
  const problems = [];
  const warn = (message) => problems.push(message);
  const indexAbs = join(outRoot, config.indexFile);
  const coverageAbs = join(outRoot, config.coverageFile);
  if (!existsSync(indexAbs)) return { problems: [`缺少 media index：${config.indexFile}`] };
  const index = JSON.parse(readFileSync(indexAbs, "utf8"));
  const coverage = existsSync(coverageAbs) ? JSON.parse(readFileSync(coverageAbs, "utf8")) : null;

  let checkout = null;
  try {
    checkout = verifyCheckout(config, { root, checkoutDir });
  } catch (err) {
    warn(`固定版本检出不可用，跳过源文件 sha256 校验：${err.message.split("\n")[0]}`);
  }
  if (index.projectId !== config.projectId) warn(`index.projectId=${index.projectId}，期望 ${config.projectId}`);
  if (!index.project || index.project.repo !== config.repo) warn("index.project.repo 与工具常量不一致");
  if (!index.project || index.project.commit !== config.pinnedCommit) warn(`index.project.commit=${index.project && index.project.commit}，期望 ${config.pinnedCommit}`);
  if (!index.project || index.project.license !== config.licenseId) warn(`index.project.license=${index.project && index.project.license}，期望 ${config.licenseId}`);
  if (!index.project || typeof index.project.licenseText !== "string" || index.project.licenseText.trim().length < 40) warn("index.project.licenseText 缺失或过短");
  if (index.generator !== config.generatorRel) warn(`index.generator=${index.generator}，期望 ${config.generatorRel}`);
  if (!index.generation || index.generation.fps !== config.fps) warn("index.generation.fps 与工具常量不一致");

  if (checkout) {
    const expectedLicense = normalizeLf(config.readLicense(checkout.dir));
    if (normalizeLf(index.project.licenseText) !== expectedLicense) warn("index.project.licenseText 与固定版本许可文件不一致");
  }

  const assets = Array.isArray(index.assets) ? index.assets : [];
  const seen = new Set();
  const mediaUids = new Set();
  let totalBytes = 0;
  let totalFrames = 0;
  for (const asset of assets) {
    const uid = asset.uid;
    if (!uid || seen.has(uid)) warn(`重复/缺失 uid：${uid}`);
    seen.add(uid);
    mediaUids.add(uid);
    const catalogEffect = byId.get(asset.sourceId);
    if (!catalogEffect) {
      warn(`${uid}: sourceId 不在 catalog`);
      continue;
    }
    if (uid !== `${config.projectId}:${catalogEffect.id}`) warn(`${uid}: uid 与 catalog id 不一致`);
    if (!asset.file || !asset.file.startsWith(config.mediaDir + "/")) warn(`${uid}: file=${asset.file} 不在 ${config.mediaDir}/`);
    if (!Number.isInteger(asset.frames) || asset.frames < MIN_FRAMES || asset.frames > config.maxFrames) warn(`${uid}: frames=${asset.frames} 非法`);
    if (!(asset.fps >= 8 && asset.fps <= 15)) warn(`${uid}: fps=${asset.fps} 非法`);
    if (Math.abs(asset.duration - asset.frames / asset.fps) > 1e-9) warn(`${uid}: duration 与 frames/fps 不一致`);
    if (asset.loop !== true) warn(`${uid}: loop 必须为 true`);
    if (![3, 2, 6].includes(asset.colorType)) warn(`${uid}: colorType=${asset.colorType} 非法`);
    if (!Number.isInteger(asset.width) || asset.width < 1 || asset.width > config.targetWidth) warn(`${uid}: width=${asset.width} 超过上限 ${config.targetWidth}`);
    if (!Number.isInteger(asset.height) || asset.height < 1 || asset.height > MAX_FRAME_HEIGHT) warn(`${uid}: height=${asset.height} 非法`);
    if (!/^[0-9a-f]{64}$/.test(asset.sourceSha256 || "")) warn(`${uid}: sourceSha256 非法`);
    if (!Array.isArray(asset.frameHashes) || asset.frameHashes.length !== asset.frames) warn(`${uid}: frameHashes 数量不等于 frames`);
    const fileAbs = join(outRoot, asset.file || "");
    if (!existsSync(fileAbs)) {
      warn(`${uid}: 缺少 PNG 文件 ${asset.file}`);
      continue;
    }
    const buf = readFileSync(fileAbs);
    totalBytes += buf.length;
    totalFrames += asset.frames;
    if (buf.length !== asset.bytes) warn(`${uid}: PNG 实际字节 ${buf.length} != index ${asset.bytes}`);
    let decoded;
    try {
      decoded = decodePng(buf);
    } catch (err) {
      warn(`${uid}: PNG 解码失败：${err.message}`);
      continue;
    }
    if (decoded.colorType !== asset.colorType) warn(`${uid}: PNG colorType ${decoded.colorType} != index ${asset.colorType}`);
    if (decoded.width !== asset.frames * asset.width) warn(`${uid}: PNG 宽 ${decoded.width} != frames×width ${asset.frames * asset.width}`);
    if (decoded.height !== asset.height) warn(`${uid}: PNG 高 ${decoded.height} != height ${asset.height}`);
    let recomputed = null;
    let analysis = null;
    try {
      const frames = extractStripFrames(decoded.rgba, asset.width, asset.height, asset.frames);
      recomputed = hashRgbaFrames(frames);
      analysis = analyzeFrames(frames, asset.width, asset.height);
    } catch (err) {
      warn(`${uid}: 无法按 frames×width × height 切分 PNG 帧（${err.message}）`);
    }
    if (recomputed && (!Array.isArray(asset.frameHashes) || recomputed.join(",") !== asset.frameHashes.join(","))) {
      warn(`${uid}: frameHashes 与 PNG 解码内容不一致`);
    }
    if (analysis) {
      if (analysis.nonEmptyFrames < 2) warn(`${uid}: 非空帧只有 ${analysis.nonEmptyFrames}/${asset.frames}`);
      if (analysis.distinctHashes < 2) warn(`${uid}: 不同帧只有 ${analysis.distinctHashes}/${asset.frames}`);
    }
    if (checkout) {
      const sourceAbs = join(checkout.dir, asset.sourcePath);
      if (!existsSync(sourceAbs)) warn(`${uid}: 固定版本缺少源文件 ${asset.sourcePath}`);
      else if (sha256Hex(readFileSync(sourceAbs)) !== asset.sourceSha256) warn(`${uid}: sourceSha256 与固定版本源文件不一致`);
    }
  }
  if (totalBytes > config.budgetBytes) warn(`帧条合计 ${totalBytes} 字节，超过预算 ${config.budgetBytes}`);
  if (seen.size !== assets.length) warn("assets 存在重复 uid");

  // blocked 覆盖结论：catalog 全部 effects 必须落在 media index 或 coverage 的 blocked 列表之一。
  const blockedUids = new Set();
  if (!coverage) {
    warn(`缺少 blocked 覆盖文件 ${config.coverageFile}`);
  } else {
    if (coverage.projectId !== config.projectId) warn(`coverage.projectId=${coverage.projectId}，期望 ${config.projectId}`);
    if (!coverage.project || coverage.project.commit !== config.pinnedCommit) warn("coverage.project.commit 与固定版本不一致");
    for (const candidate of Array.isArray(coverage.candidates) ? coverage.candidates : []) {
      if (candidate.outcome !== "blocked") warn(`${candidate.uid}: coverage outcome 必须为 blocked`);
      if (!candidate.reason || candidate.reason.trim().length < 20) warn(`${candidate.uid}: blocked reason 过短/缺失`);
      const banned = ["本轮未烘焙", "画廊未内置运行时", "未接入画廊"];
      if (banned.some((phrase) => String(candidate.reason).includes(phrase))) warn(`${candidate.uid}: blocked reason 使用了禁止的笼统说法`);
      if (!Array.isArray(candidate.checkedInputs) || !candidate.checkedInputs.length) warn(`${candidate.uid}: blocked 缺少 checkedInputs`);
      for (const input of candidate.checkedInputs || []) {
        if (!input.path) warn(`${candidate.uid}: checkedInputs 缺少 path`);
      }
      if (mediaUids.has(candidate.uid)) warn(`${candidate.uid}: 同时出现在 media 与 blocked`);
      blockedUids.add(candidate.uid);
    }
  }
  for (const effect of catalogProject.effects) {
    const uid = `${config.projectId}:${effect.id}`;
    if (!mediaUids.has(uid) && !blockedUids.has(uid)) warn(`${uid}: 既没有 media 也没有 blocked 结论`);
  }

  return {
    problems,
    summary: {
      assets: assets.length,
      blocked: blockedUids.size,
      totalBytes,
      totalFrames,
      index: config.indexFile,
      coverage: config.coverageFile,
    },
  };
}