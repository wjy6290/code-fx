#!/usr/bin/env node
// 烘焙 Pixel VFX Codex 的离线预览帧（gallery/previews/pixel-vfx-codex/*.png + index.json）。
//
//   node gallery/tools/bake-codex-previews.mjs            # 烘焙并写盘（可重复：同输入同字节，不写时间戳）
//   node gallery/tools/bake-codex-previews.mjs --check    # 只重渲染并与现有产物逐字节比对，不写盘；有差异退出 1
//   node gallery/tools/bake-codex-previews.mjs --checkout <dir> --out <dir>
//
// 渲染：固定版本 checkout（缺省 <repo>/work/reference/pixel-vfx-codex）里的 engine/pxfx.js 纯 JS 软件渲染器，
// 在 Node vm context 里加载 engine + kit + 138 个 fx 定义，按 OFFLINE_PREVIEWS（gallery/sources/pixel-vfx-codex.mjs）
// 逐条调用 PXFX.timing / View.renderAt 出帧；第 k 帧的显示时间 t=(k+0.5)/fps，再经 PXFX.frameTime(t, mode) 量化，
// 与上游 tools/snap.mjs 的 display-time 口径一致（含 hit-stop/震屏/闪光）。
//
// 资产：每帧 160×100（PREVIEW_SIZE），横向拼成 宽=frames*160、高=100 的 PNG。
//   - 全图唯一色 ≤256 时用索引调色板（PNG color type 3，无 tRNS：帧是不透明夜景）；
//   - 超过 256 色时退回真彩色（color type 2）保证颜色不被量化（drawImage 后颜色必须精确）。
//   zlib deflate 固定 level 9，PNG 不写 tEXt/tIME，输出字节稳定。
// PNG 编码（分块 + CRC32 + deflate 的写法）参考上游 tools/snap.mjs（Pixel VFX Codex，MIT）的做法。
//
// 依赖：只用 Node 内置模块（fs/path/vm/zlib/crypto/url/child_process，通过 sources 模块间接使用）。
// 许可：烘焙的是 Pixel VFX Codex（MIT，含 00GameDevs / pixel-plays 第三方声明）的渲染产物；
//       上游源码不复制进本仓库，只把预渲染帧作为离线资产提交。

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import {
  MODULE_ROOT,
  OFFLINE_PREVIEWS,
  PINNED_COMMIT,
  PREVIEW_BUDGET_BYTES,
  PREVIEW_CAMERA_MODE,
  PREVIEW_DIR,
  PREVIEW_FPS,
  PREVIEW_MAX_FRAMES,
  PREVIEW_NIGHT,
  PREVIEW_SIZE,
  PROJECT_ID,
  REPO,
  loadCodex,
  readMeta,
  verifyCheckout,
} from "../sources/pixel-vfx-codex.mjs";

export { MODULE_ROOT, OFFLINE_PREVIEWS, PREVIEW_DIR, PROJECT_ID };

const BAKER_REL = "gallery/tools/bake-codex-previews.mjs";

// ---- 文本产物的换行契约 ---------------------------------------------------
// PNG 按字节严格比对；index.json 是文本，Windows 上 Git 默认检出会把 LF 变成 CRLF。
// 约定：生成/比较都以 LF 为准，比较前把磁盘文本的 CRLF 归一化为 LF（内容漂移仍会失败）。
// CLI --check 与 gallery/test/codex.test.mjs 必须共用这两个函数，避免两套换行口径。
export function normalizeLf(text) {
  return String(text).replace(/\r\n/g, "\n");
}

export function expectedIndexJson(index) {
  return JSON.stringify(index, null, 1) + "\n";
}

// ---- PNG 编码 -------------------------------------------------------------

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
  ihdr[9] = colorType; // 3 = indexed, 2 = truecolour RGB
  return pngChunk("IHDR", ihdr);
}

/**
 * 把像素帧（每帧 Buffer，width*height*4 的 RGBA 字节）横向拼成一张 PNG。
 * 返回 { buffer, colorType, colors }；≤256 色用索引 PNG，否则用 RGB PNG（无损、不量化）。
 */
export function encodeAtlasPng(width, height, frames) {
  if (!Array.isArray(frames) || frames.length < 1) throw new Error("encodeAtlasPng: 需要至少 1 帧");
  const frameBytes = width * height * 4;
  for (let i = 0; i < frames.length; i++) {
    if (!Buffer.isBuffer(frames[i]) || frames[i].length !== frameBytes) {
      throw new Error(`encodeAtlasPng: 第 ${i} 帧字节数 ${frames[i] && frames[i].length}，应为 ${frameBytes}`);
    }
  }
  const frameCount = frames.length;
  const stripWidth = width * frameCount;
  const stripHeight = height;

  let opaque = true;
  let paletteFull = false;
  const palette = new Map();
  for (const frame of frames) {
    for (let i = 0; i < frameBytes; i += 4) {
      if (frame[i + 3] !== 255) { opaque = false; break; }
      const key = frame[i] | (frame[i + 1] << 8) | (frame[i + 2] << 16);
      if (!palette.has(key)) {
        palette.set(key, palette.size);
        if (palette.size > 256) { paletteFull = true; break; }
      }
    }
    if (!opaque || paletteFull) break;
  }
  if (!opaque) throw new Error("encodeAtlasPng: 帧应全部不透明（alpha=255），当前含透明像素");

  if (palette.size <= 256) {
    // 索引 PNG：每帧横向贴在 f*width 处，逐行写入 filter 0。
    const stride = stripWidth + 1;
    const raw = Buffer.alloc(stride * stripHeight);
    for (let f = 0; f < frameCount; f++) {
      const frame = frames[f];
      for (let y = 0; y < height; y++) {
        const dst = y * stride + 1 + f * width;
        const src = y * width;
        for (let x = 0; x < width; x++) {
          const o = (src + x) * 4;
          raw[dst + x] = palette.get(frame[o] | (frame[o + 1] << 8) | (frame[o + 2] << 16));
        }
      }
    }
    const plte = Buffer.alloc(palette.size * 3);
    for (const [key, slot] of palette) {
      plte[slot * 3] = key & 255;
      plte[slot * 3 + 1] = (key >> 8) & 255;
      plte[slot * 3 + 2] = (key >> 16) & 255;
    }
    const buffer = Buffer.concat([
      PNG_SIGNATURE,
      pngHeader(stripWidth, stripHeight, 3),
      pngChunk("PLTE", plte),
      pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
      pngChunk("IEND", Buffer.alloc(0)),
    ]);
    return { buffer, colorType: 3, colors: palette.size };
  }

  // 超过 256 色：真彩色 PNG（RGB，无量化），保证 drawImage 后颜色精确。
  const stride = stripWidth * 3 + 1;
  const raw = Buffer.alloc(stride * stripHeight);
  for (let f = 0; f < frameCount; f++) {
    const frame = frames[f];
    for (let y = 0; y < height; y++) {
      let dst = y * stride + 1 + f * width * 3;
      const src = y * width;
      for (let x = 0; x < width; x++, dst += 3) {
        const o = (src + x) * 4;
        raw[dst] = frame[o];
        raw[dst + 1] = frame[o + 1];
        raw[dst + 2] = frame[o + 2];
      }
    }
  }
  const buffer = Buffer.concat([
    PNG_SIGNATURE,
    pngHeader(stripWidth, stripHeight, 2),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return { buffer, colorType: 2, colors: palette.size };
}

// ---- 渲染 ----------------------------------------------------------------

/** 第 k 帧的显示时间（秒）：t=(k+0.5)/fps，并夹在 duration 内，避免最后一帧绕回开头。 */
export function sampleTime(duration, fps, k) {
  return Math.min((k + 0.5) / fps, Math.max(0, duration - 0.5 / fps));
}

/** 把 View.pix（Uint32 小端 RGBA）转成逐字节 RGBA Buffer。 */
function pixToRgba(pix, pixels) {
  const rgba = Buffer.alloc(pixels * 4);
  for (let i = 0; i < pixels; i++) {
    const c = pix[i];
    rgba[i * 4] = c & 255;
    rgba[i * 4 + 1] = (c >> 8) & 255;
    rgba[i * 4 + 2] = (c >> 16) & 255;
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

/**
 * 用上游 PXFX.View 渲染一条特效的离线预览帧。
 * 与上游 tools/snap.mjs 的 display-time 口径一致：renderAt(def, frameTime((k+0.5)/fps, mode), timing)。
 */
export function renderPreviewFrames({
  PXFX,
  def,
  timing,
  fps,
  mode = PREVIEW_CAMERA_MODE,
  width = PREVIEW_SIZE[0],
  height = PREVIEW_SIZE[1],
  night = PREVIEW_NIGHT,
}) {
  const frames = Math.ceil(timing.length * fps);
  const view = new PXFX.View(null, width, height);
  view.mode = mode;
  view.night = night;
  const out = [];
  for (let k = 0; k < frames; k++) {
    const tau = sampleTime(timing.length, fps, k);
    view.renderAt(def, PXFX.frameTime(tau, mode), timing);
    out.push(pixToRgba(view.pix, width * height));
  }
  return out;
}

/** 原始 RGBA 帧的 sha256 前 16 位（index.json 的 frameHashes）。 */
export function hashRgbaFrames(frames) {
  return frames.map((buf) => createHash("sha256").update(buf).digest("hex").slice(0, 16));
}

function sha256Hex(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

// ---- 烘焙主流程 -----------------------------------------------------------

/**
 * 烘焙全部 OFFLINE_PREVIEWS。
 * @param {{ root?: string, checkoutDir?: string, outDir?: string, write?: boolean }} options
 * @returns {{ index: object, pngs: Map<string, Buffer>, totalBytes: number, checkout: string }}
 */
export function bakeCodexPreviews({ root = MODULE_ROOT, checkoutDir, outDir, write = true } = {}) {
  const targetDir = resolve(outDir || join(root, PREVIEW_DIR));
  const { dir: checkout, commit } = verifyCheckout({ root, checkoutDir, expectCommit: PINNED_COMMIT });
  const { PXFX, fxFiles, loadErrors } = loadCodex(checkout);
  if (loadErrors.length) {
    throw new Error(`${PROJECT_ID}: ${loadErrors.length} 个 fx 文件无法加载（固定版本应全部可加载）：${loadErrors.slice(0, 3).map((e) => e.file).join(", ")}`);
  }
  const meta = readMeta(checkout);
  if (fxFiles.length !== 138 || meta.length !== 138) {
    throw new Error(`${PROJECT_ID}: fx 文件 ${fxFiles.length} / meta 条目 ${meta.length}，固定版本应各为 138`);
  }
  const metaById = new Map(meta.map((m) => [m.id, m]));

  const assets = [];
  const pngs = new Map();
  let totalBytes = 0;
  for (const sel of OFFLINE_PREVIEWS) {
    const m = metaById.get(sel.sourceId);
    if (!m) throw new Error(`${PROJECT_ID}: OFFLINE_PREVIEWS 里的 ${sel.sourceId} 不在 data/meta.json`);
    const fxPath = join(checkout, "fx", `${sel.sourceId}.js`);
    if (!existsSync(fxPath)) throw new Error(`${PROJECT_ID}: 缺少 fx/${sel.sourceId}.js`);
    const def = PXFX.get(sel.sourceId);
    if (!def) throw new Error(`${PROJECT_ID}: fx/${sel.sourceId}.js 没有注册 PXFX.define（id=${sel.sourceId}）`);
    const timing = PXFX.timing(def, {});
    const frames = Math.ceil(timing.length * sel.fps);
    if (frames < 1 || frames > PREVIEW_MAX_FRAMES) {
      throw new Error(
        `${PROJECT_ID}: ${sel.sourceId} 以 ${sel.fps} fps 采样得到 ${frames} 帧，超出 1..${PREVIEW_MAX_FRAMES} 上限；调整 OFFLINE_PREVIEWS 的 fps`
      );
    }
    const rendered = renderPreviewFrames({ PXFX, def, timing, fps: sel.fps });
    const encoded = encodeAtlasPng(PREVIEW_SIZE[0], PREVIEW_SIZE[1], rendered);
    const file = `${PREVIEW_DIR}/${sel.sourceId}.png`;
    pngs.set(sel.sourceId, encoded.buffer);
    totalBytes += encoded.buffer.length;
    assets.push({
      id: sel.sourceId,
      file,
      width: PREVIEW_SIZE[0],
      height: PREVIEW_SIZE[1],
      frames,
      fps: sel.fps,
      duration: timing.length,
      bytes: encoded.buffer.length,
      colorType: encoded.colorType,
      sourcePath: `fx/${sel.sourceId}.js`,
      sourceSha: sha256Hex(readFileSync(fxPath)),
      frameHashes: hashRgbaFrames(rendered),
    });
  }

  if (totalBytes > PREVIEW_BUDGET_BYTES) {
    throw new Error(
      `${PROJECT_ID}: 离线资产合计 ${totalBytes} 字节，超过预算 ${PREVIEW_BUDGET_BYTES}（1.5 MiB）。减少 OFFLINE_PREVIEWS 条目或降低 fps 后重跑 ${BAKER_CMD}`
    );
  }

  const index = {
    project: PROJECT_ID,
    commit,
    repo: REPO,
    cameraMode: PREVIEW_CAMERA_MODE,
    size: [...PREVIEW_SIZE],
    origin: [80, 85],
    fps: PREVIEW_FPS, // 2D 相机的步进帧率；个别长条目按 assets[].fps 采样（见 OFFLINE_PREVIEWS 注释）
    night: PREVIEW_NIGHT,
    generatedBy: BAKER_REL,
    budgetBytes: PREVIEW_BUDGET_BYTES,
    totalBytes,
    assets,
  };

  if (write) {
    mkdirSync(targetDir, { recursive: true });
    for (const asset of assets) writeFileSync(join(targetDir, `${asset.id}.png`), pngs.get(asset.id));
    writeFileSync(join(targetDir, "index.json"), expectedIndexJson(index));
  }
  return { index, pngs, totalBytes, checkout, targetDir };
}

// ---- CLI ---------------------------------------------------------------

function parseArgs(argv) {
  const opts = { check: false, checkoutDir: undefined, outDir: undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--check") opts.check = true;
    else if (arg === "--checkout") opts.checkoutDir = argv[++i];
    else if (arg === "--out") opts.outDir = argv[++i];
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else throw new Error(`未知参数：${arg}（可用：--check --checkout <dir> --out <dir>）`);
  }
  return opts;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error("[bake-codex] " + err.message);
    process.exit(2);
  }
  if (opts.help) {
    console.log("用法：node gallery/tools/bake-codex-previews.mjs [--check] [--checkout <dir>] [--out <dir>]");
    return;
  }
  const started = performance.now();
  const { index, pngs, totalBytes, checkout, targetDir } = bakeCodexPreviews({
    checkoutDir: opts.checkoutDir,
    outDir: opts.outDir,
    write: !opts.check,
  });
  const kb = (n) => (n / 1024).toFixed(1) + " KB";
  console.log(`[bake-codex] checkout ${checkout} @ ${index.commit}`);
  for (const asset of index.assets) {
    console.log(
      `  ${asset.id.padEnd(18)} ${String(asset.frames).padStart(3)}f @${String(asset.fps).padStart(2)}fps ` +
        `${asset.duration.toFixed(2).padStart(5)}s ${kb(asset.bytes).padStart(8)} ` +
        `colorType=${asset.colorType} ${asset.frameHashes[0]}…${asset.frameHashes[asset.frameHashes.length - 1]}`
    );
  }
  console.log(`[bake-codex] ${index.assets.length} assets, ${kb(totalBytes)} / budget ${kb(index.budgetBytes)}`);
  if (!opts.check) {
    console.log(`[bake-codex] wrote ${targetDir}\\*.png + index.json in ${((performance.now() - started) / 1000).toFixed(1)}s`);
    return;
  }

  // --check：不写盘，与磁盘上的产物逐字节比对（可重复性验证）
  let drift = 0;
  for (const asset of index.assets) {
    const file = join(targetDir, `${asset.id}.png`);
    if (!existsSync(file)) {
      console.error(`[bake-codex] MISSING ${file}`);
      drift++;
      continue;
    }
    if (!readFileSync(file).equals(pngs.get(asset.id))) {
      console.error(`[bake-codex] DIFF ${file}`);
      drift++;
    }
  }
  const indexPath = join(targetDir, "index.json");
  if (!existsSync(indexPath)) {
    console.error(`[bake-codex] MISSING ${indexPath}`);
    drift++;
  } else if (normalizeLf(readFileSync(indexPath, "utf8")) !== expectedIndexJson(index)) {
    console.error(`[bake-codex] DIFF ${indexPath}（JSON 内容漂移；换行按 LF 契约归一化后仍不一致）`);
    drift++;
  }
  if (drift) {
    console.error(`[bake-codex] check 失败：${drift} 个产物与重烘焙字节不一致（请重跑烘焙并提交确定性产物）`);
    process.exit(1);
  }
  console.log(`[bake-codex] check ok：${index.assets.length} 个 PNG + index.json 与磁盘逐字节一致（${((performance.now() - started) / 1000).toFixed(1)}s）`);
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === currentFile.toLowerCase()) main();