// Shared helpers for the native animation bakers (Pixelbolt fx recipes / BeanFX canvas demos).
//
// 这个模块只做“帧 -> 横向 PNG 帧条”的通用工作，供
//   gallery/tools/bake-pixelbolt-native.mjs
//   gallery/tools/bake-beanfx-native.mjs
//   gallery/test/pixelbolt-native.test.mjs
//   gallery/test/beanfx-native.test.mjs
// 复用，避免第二套 PNG 编码/哈希实现。约定与 gallery/tools/bake-gif-previews.py 一致：
//   - 帧条 = frames 帧横向排列，宽 = frames × width，高 = height；
//   - 整图 <=256 色时索引 PNG（color type 3，调色板按颜色排序生成），否则真彩色 RGB（color type 2）；
//   - 8-bit、非隔行、deflate level 9、行过滤 0、不写 tIME/tEXt/zTXt/iTXt，保证同输入同字节；
//   - frameHash = sha256(单帧 RGBA 原始字节，alpha=255) 前 16 位。
//
// 解码器只覆盖这些烘焙会遇到的 8-bit PNG（color type 0/2/3/4/6，非隔行，filter 0..4），
// 足以读取 Pixelbolt CLI 渲染帧与 Chrome canvas.toDataURL 产出的 PNG。

import { createHash } from "node:crypto";
import zlib from "node:zlib";

export const BACKGROUND = [0x1a, 0x12, 0x20]; // #1a1220，与 bake-gif-previews.py 的深色底一致
export const BACKGROUND_HEX = "#1a1220";
export const MAX_ZOOM = 4;
export const PNG_ALLOWED_CHUNKS = ["IHDR", "PLTE", "IDAT", "IEND"];

// ---------------------------------------------------------------------------
// hashes / bytes
// ---------------------------------------------------------------------------

export function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

/** 单帧 RGBA（alpha 已固定 255）的 sha256 前 16 位。 */
export function frameHash(rgba) {
  return sha256(rgba).slice(0, 16);
}

export function hashFramesRgba(frames) {
  return frames.map((frame) => frameHash(frame));
}

/** 不透明 RGB 帧（Buffer 长度 width*height*3）转 RGBA（alpha=255），用于帧哈希。 */
export function rgbToRgba(frame) {
  const rgba = Buffer.alloc((frame.length / 3) * 4);
  for (let i = 0, j = 0; i < frame.length; i += 3, j += 4) {
    rgba[j] = frame[i];
    rgba[j + 1] = frame[i + 1];
    rgba[j + 2] = frame[i + 2];
    rgba[j + 3] = 255;
  }
  return rgba;
}

/** 帧条里每帧（不透明 RGB）的 sha256(RGBA) 前 16 位。 */
export function hashFramesRgb(frames) {
  return frames.map((frame) => frameHash(rgbToRgba(frame)));
}

/** 帧条 JSON 里可比较的帧哈希列表（读取已提交 asset 时用）。 */
export function frameHashes(value) {
  return Array.isArray(value) ? value.slice() : null;
}

export function normalizeLf(buf) {
  return Buffer.from(buf.toString("binary").replace(/\r\n/g, "\n"), "binary");
}

export function formatBytes(n) {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / 1024).toFixed(1)} KB`;
}

// ---------------------------------------------------------------------------
// nearest-neighbour scaling / compositing
// ---------------------------------------------------------------------------

/** 最近邻缩放 RGBA（宽高可升可降，整数/非整数比例都按像素中心取样）。 */
export function scaleNearestRgba(rgba, width, height, targetWidth, targetHeight) {
  if (width === targetWidth && height === targetHeight) return Buffer.from(rgba);
  const out = Buffer.alloc(targetWidth * targetHeight * 4);
  for (let y = 0; y < targetHeight; y++) {
    const sy = Math.min(height - 1, Math.floor(((y + 0.5) * height) / targetHeight));
    for (let x = 0; x < targetWidth; x++) {
      const sx = Math.min(width - 1, Math.floor(((x + 0.5) * width) / targetWidth));
      const src = (sy * width + sx) * 4;
      const dst = (y * targetWidth + x) * 4;
      out[dst] = rgba[src];
      out[dst + 1] = rgba[src + 1];
      out[dst + 2] = rgba[src + 2];
      out[dst + 3] = rgba[src + 3];
    }
  }
  return out;
}

/** RGBA 合成到固定底色，输出不透明 RGB（与 GIF 烘焙的深色底一致）。 */
export function flattenToBackground(rgba, background = BACKGROUND) {
  const out = Buffer.alloc((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    const a = rgba[i + 3];
    if (a === 255) {
      out[j] = rgba[i];
      out[j + 1] = rgba[i + 1];
      out[j + 2] = rgba[i + 2];
    } else {
      const inv = 255 - a;
      out[j] = Math.round((rgba[i] * a + background[0] * inv) / 255);
      out[j + 1] = Math.round((rgba[i + 1] * a + background[1] * inv) / 255);
      out[j + 2] = Math.round((rgba[i + 2] * a + background[2] * inv) / 255);
    }
  }
  return out;
}

/** 帧尺寸策略（与 bake-gif-previews.py 的 plan_frame_size 一致）：
 *  宽超 maxWidth 时等比缩到 maxWidth；否则按不超过 4x 的最大整数倍放大。 */
export function planFrameSize(sourceWidth, sourceHeight, maxWidth) {
  if (sourceWidth > maxWidth) {
    return { width: maxWidth, height: Math.max(1, Math.round((sourceHeight * maxWidth) / sourceWidth)), zoom: maxWidth / sourceWidth };
  }
  const zoom = Math.max(1, Math.min(MAX_ZOOM, Math.floor(maxWidth / Math.max(1, sourceWidth))));
  return { width: sourceWidth * zoom, height: sourceHeight * zoom, zoom };
}

// ---------------------------------------------------------------------------
// PNG decode（8-bit，非隔行，color type 0/2/3/4/6，filter 0..4）
// ---------------------------------------------------------------------------

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8) throw new Error("PNG 太小");
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < signature.length; i++) if (buf[i] !== signature[i]) throw new Error("PNG 签名错误");
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = -1;
  let colorType = -1;
  let interlace = -1;
  let palette = null;
  let transparency = null;
  const idat = [];
  const chunkTypes = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    if (pos + 12 + len > buf.length) throw new Error("PNG chunk 越界");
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
    else if (type === "tRNS") transparency = Buffer.from(data);
    else if (type === "IDAT") idat.push(Buffer.from(data));
    else if (type === "IEND") break;
    pos += 12 + len;
  }
  if (bitDepth !== 8) throw new Error(`PNG bitDepth=${bitDepth}，只支持 8`);
  if (interlace !== 0) throw new Error("PNG 不支持隔行");
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`PNG colorType=${colorType} 不支持`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length !== (stride + 1) * height) throw new Error(`PNG IDAT 长度 ${raw.length} != ${(stride + 1) * height}`);
  const pixels = Buffer.alloc(stride * height);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    const filter = raw[row];
    const line = pixels.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const value = raw[row + 1 + x];
      const left = x >= channels ? line[x - channels] : 0;
      const up = y > 0 ? prev[x] : 0;
      const upLeft = y > 0 && x >= channels ? prev[x - channels] : 0;
      let out;
      switch (filter) {
        case 0: out = value; break;
        case 1: out = value + left; break;
        case 2: out = value + up; break;
        case 3: out = value + ((left + up) >> 1); break;
        case 4: out = value + paeth(left, up, upLeft); break;
        default: throw new Error(`PNG 第 ${y} 行 filter=${filter} 不支持`);
      }
      line[x] = out & 255;
    }
    pixels.set(line, y * stride);
    prev = Buffer.from(line);
  }
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0, p = 0; i < width * height; i++, p += channels) {
    const d = i * 4;
    if (colorType === 3) {
      const slot = pixels[p];
      if (!palette || slot * 3 + 2 >= palette.length) throw new Error(`PNG 调色板索引 ${slot} 越界`);
      rgba[d] = palette[slot * 3];
      rgba[d + 1] = palette[slot * 3 + 1];
      rgba[d + 2] = palette[slot * 3 + 2];
      rgba[d + 3] = transparency && slot < transparency.length ? transparency[slot] : 255;
    } else if (colorType === 0) {
      rgba[d] = pixels[p];
      rgba[d + 1] = pixels[p];
      rgba[d + 2] = pixels[p];
      rgba[d + 3] = 255;
    } else if (colorType === 4) {
      rgba[d] = pixels[p];
      rgba[d + 1] = pixels[p];
      rgba[d + 2] = pixels[p];
      rgba[d + 3] = pixels[p + 1];
    } else if (colorType === 2) {
      rgba[d] = pixels[p];
      rgba[d + 1] = pixels[p + 1];
      rgba[d + 2] = pixels[p + 2];
      rgba[d + 3] = 255;
    } else {
      rgba[d] = pixels[p];
      rgba[d + 1] = pixels[p + 1];
      rgba[d + 2] = pixels[p + 2];
      rgba[d + 3] = pixels[p + 3];
    }
  }
  return { width, height, colorType, bitDepth, palette, chunkTypes, rgba };
}

// ---------------------------------------------------------------------------
// PNG encode（RGB 帧序列 -> 横向帧条，确定性字节）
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
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crcInput = Buffer.concat([head.subarray(4, 8), data]);
  const out = Buffer.alloc(12 + data.length);
  head.copy(out, 0);
  data.copy(out, 8);
  out.writeUInt32BE(crc32(crcInput), 8 + data.length);
  return out;
}

/** 把逐行 RGB（filter 0）压成 IDAT 数据。 */
function deflateRows(rgb, width, height, channels) {
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter 0
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return zlib.deflateSync(raw, { level: 9 });
}

/**
 * 把 frames（每帧不透明 RGB，Buffer 长度 width*height*3）横向拼成一张 PNG 帧条。
 * 返回 { bytes, colorType }；整图 <=256 色 -> colorType 3，否则 colorType 2。
 */
export function encodeStripPng(frames, width, height) {
  const colorCount = new Map();
  for (const frame of frames) {
    for (let i = 0; i < frame.length; i += 3) {
      const key = (frame[i] << 16) | (frame[i + 1] << 8) | frame[i + 2];
      colorCount.set(key, (colorCount.get(key) || 0) + 1);
      if (colorCount.size > 256) break;
    }
    if (colorCount.size > 256) break;
  }
  const ihdr = Buffer.alloc(13);
  const stripWidth = width * frames.length;
  ihdr.writeUInt32BE(stripWidth, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const chunks = [];
  if (colorCount.size <= 256) {
    ihdr[9] = 3; // indexed
    const paletteEntries = [...colorCount.keys()].sort((a, b) => a - b);
    const indexOf = new Map(paletteEntries.map((key, index) => [key, index]));
    const palette = Buffer.alloc(3 * paletteEntries.length);
    paletteEntries.forEach((key, index) => {
      palette[index * 3] = (key >> 16) & 255;
      palette[index * 3 + 1] = (key >> 8) & 255;
      palette[index * 3 + 2] = key & 255;
    });
    const indices = Buffer.alloc(stripWidth * height);
    for (let f = 0; f < frames.length; f++) {
      const frame = frames[f];
      for (let y = 0; y < height; y++) {
        const srcRow = y * width * 3;
        const dstRow = y * stripWidth + f * width;
        for (let x = 0; x < width; x++) {
          const i = srcRow + x * 3;
          indices[dstRow + x] = indexOf.get((frame[i] << 16) | (frame[i + 1] << 8) | frame[i + 2]);
        }
      }
    }
    chunks.push(pngChunk("IHDR", ihdr));
    chunks.push(pngChunk("PLTE", palette));
    chunks.push(pngChunk("IDAT", deflateRows(indices, stripWidth, height, 1)));
    chunks.push(pngChunk("IEND", Buffer.alloc(0)));
    const bytes = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks]);
    return { bytes, colorType: 3 };
  }
  ihdr[9] = 2; // truecolour RGB
  const rgb = Buffer.alloc(stripWidth * height * 3);
  for (let f = 0; f < frames.length; f++) {
    const frame = frames[f];
    for (let y = 0; y < height; y++) {
      frame.copy(rgb, (y * stripWidth + f * width) * 3, y * width * 3, (y + 1) * width * 3);
    }
  }
  chunks.push(pngChunk("IHDR", ihdr));
  chunks.push(pngChunk("IDAT", deflateRows(rgb, stripWidth, height, 3)));
  chunks.push(pngChunk("IEND", Buffer.alloc(0)));
  const bytes = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks]);
  return { bytes, colorType: 2 };
}

/** 校验 PNG 头部与实际尺寸/colorType 一致（测试与 --check 共用）。 */
export function parsePngHeader(buf) {
  if (buf.length < 33 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  const chunkTypes = [];
  let pos = 8;
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    chunkTypes.push(type);
    if (type === "IEND") break;
    pos += 12 + len;
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bitDepth: buf[24], colorType: buf[25], chunkTypes };
}

/** 把横向帧条 PNG 切回单帧 RGBA（用于测试/--check 复核）。 */
export function extractFrameRgba(png, width, height, count) {
  if (png.width !== width * count || png.height !== height) throw new Error("帧条尺寸与 frames×width × height 不一致");
  const stripWidth = png.width;
  const frames = [];
  const frameBytes = width * height * 4;
  for (let f = 0; f < count; f++) {
    const frame = Buffer.alloc(frameBytes);
    for (let y = 0; y < height; y++) {
      png.rgba.copy(frame, y * width * 4, (y * stripWidth + f * width) * 4, (y * stripWidth + (f + 1) * width) * 4);
    }
    frames.push(frame);
  }
  return frames;
}