#!/usr/bin/env node
// 烘焙 Canvas Confetti 的 10 条画廊离线动画帧（gallery/media/canvas-confetti/*.png +
// gallery/sources/media-canvas-confetti.json）。
//
//   node gallery/tools/bake-canvas-confetti.mjs                     # 烘焙并写盘（可重复：同输入同字节，不写时间戳）
//   node gallery/tools/bake-canvas-confetti.mjs --check             # 只读重烘焙并与磁盘产物逐字节/逐帧哈希比对；有差异退出 1
//   node gallery/tools/bake-canvas-confetti.mjs --checkout <dir> --out <worktree>
//
// 数据来源（只读固定版本检出，缺省 <repo>/work/reference/canvas-confetti；--checkout 可指向共享 refs 父目录或项目目录，
// 也可用环境变量 CANVAS_CONFETTI_CHECKOUT）：
//   - <checkout>/src/confetti.js  —— 运行时库原文，内联进临时页面（经典 script，module shim 取导出，无网络请求）；
//   - <checkout>/index.html       —— 上游演示页。烘焙时用 extractDemoModes() 提取页脚 `var modes = {...}` 对象
//                                    （固定版本在 L661-927）的**原文**注入页面执行，参数/行为不做二次抄写；
//                                    每个模式记录实际函数体行号（sourcePath），固定版本 SHA 由 git HEAD 核对；
//   - <checkout>/LICENSE          —— ISC 全文写进 media index。
//   核对 HEAD == PINNED_COMMIT（20eebad51dde793070c373d594099a7ed8d96e22）。
//
// 渲染：本机 headless Chrome（CHROME_PATH 可覆盖，默认 Windows 安装路径）+ CDP（--remote-debugging-port=0）。
//   每个模式一个临时 file:// 页面，页面内：
//     1) 在加载库之前固定 Math.random（mulberry32，固定 seed）并安装虚拟时钟：
//        Date.now / performance.now / requestAnimationFrame / cancelAnimationFrame / setTimeout / setInterval
//        全部由虚拟时间驱动（60 Hz 步进，模拟上游 demo 原生 rAF / 250 ms interval / setTimeout 节奏）；
//     2) 用 module shim + 内联 src/confetti.js 得到库导出；confetti.create(canvas, { resize: false, useWorker: false })
//        绑定 2× 演示画布（640×360；paths/emoji 用 1× 原生 320×180，见下；custom-canvas 模式保留上游 demo 自己的
//        confetti.create(canvas,{resize:true})，元素上标尺寸与 getBoundingClientRect 一致）；
//     3) 原样执行 index.html 里的 modes.<name>()；每步推进虚拟时钟 1/60 s 并 flush rAF 队列；
//        每 4 步（=15 fps）把演示画布双线性降采样到 320×180 卡片帧并抓帧。
//   为什么是 2× 再降采样：上游 demo 把 confetti 撒在整窗（约 1280×720），若直接画 320×180，粒子 6 帧内就飞出画面；
//   2× 画布让轨迹比例更接近官网整窗 demo，降采样后粒子约 5 px、雪花/星星/彩带仍清晰。paths/emoji 例外：这两个
//   demo 的看点是 pumpkin/pine-tree/heart 形状与 🦄 emoji 字形，1/2 降采样后无法辨认，故按原生 1× 渲染到 320×180
//   （与把官网窗口缩到 320 px 宽时粒子仍是固定像素尺寸一致），对应抓帧数也更短。
//   时间轴：cannon/random/realistic/custom-canvas 取 3.0 s 代表段（45/45/45/42 帧），stars 取 1.0 s（15 帧）、
//           paths/emoji 取 0.533 s（8 帧）覆盖完整生命周期、避免尾部空帧；15 s 循环的 fireworks 先跳过 250 ms
//           预跑（首个 interval 前没有粒子）、snow/continuous 先跑 3 s 再取 3 s（稳态段，避免循环重置时空帧闪烁）。
//           全部 ≤ MAX_FRAMES(48)。
//   Node 侧解码 Chrome 产出的逐帧 PNG（8-bit、非隔行、filter 0-4），横向拼成 320*frames × 180 的帧条：
//     - 保留 canvas 透明背景（RGBA PNG，color type 6）：画廊深色主题下与卡片底色融合；
//     - 若所有帧都不透明且唯一色 ≤256，则用索引 PNG（color type 3，无 tRNS）；
//     - 逐行 filter 0（None）+ zlib deflate level 9；不写 tEXt/tIME/颜色块，输出字节稳定；
//       全部 10 条 ≤2.5 MiB 预算（实测约 2.2 MiB）。
//   逐帧 sha256（原始 RGBA，取前 16 位）写进 media index 的 frameHashes；--check 重新烘焙后逐字节比对 PNG 与
//   （按 LF 归一化的）JSON，不一致退出 1。
//
// 依赖：Node 内置模块（fs/path/os/zlib/crypto/url/child_process）+ Node 25 自带的 fetch/WebSocket。
// 许可：烘焙的是 Canvas Confetti（ISC, Copyright (c) 2020, Kiril Vatev）的演示参数与预渲染帧；
//       上游源码不复制进本仓库，只提交预渲染帧 + 许可全文/署名。paths 模式的三个 SVG 形状来自上游
//       index.html 演示注释标注的 thenounproject 图标（pumpkin-5253388 / pine-tree-1471679 / heart-1545381），
//       形状数据随固定版本 index.html 在烘焙时读取，不单独复制。emoji 模式使用系统 emoji 字体光栅化（不打包字体文件）。
//
// 可重复性：固定 seed + 虚拟时钟 + 固定 Chrome 启动参数（--disable-gpu 等）+ 固定 zlib 参数，且不写时间戳；
//   同一机器/同一 Chrome 版本下重复烘焙 PNG 字节一致（--check 验证）。跨 Chrome/OS 因 canvas 光栅化与 emoji
//   字体差异，帧像素可能不同（--check 会如实失败），这是浏览器烘焙类资产的已知边界。

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

// ---- 固定版本与产物口径 ---------------------------------------------------

export const PROJECT_ID = "canvas-confetti";
export const REPO = "https://github.com/catdad/canvas-confetti";
export const PINNED_COMMIT = "20eebad51dde793070c373d594099a7ed8d96e22";
export const LICENSE_ID = "ISC";
export const LICENSE_HOLDER = "Kiril Vatev";

export const MEDIA_DIR = "gallery/media/canvas-confetti";
export const INDEX_FILE = "gallery/sources/media-canvas-confetti.json";
export const BAKER_REL = "gallery/tools/bake-canvas-confetti.mjs";
export const BAKER_CMD = "node gallery/tools/bake-canvas-confetti.mjs";
export const FETCH_CMD = "node tools/fetch-references.mjs --only canvas-confetti --pinned --out work/reference";
export const CHECKOUT_ENV = "CANVAS_CONFETTI_CHECKOUT";

/** 帧条单帧尺寸（画廊卡片/离线播放器尺寸）。 */
export const WIDTH = 320;
export const HEIGHT = 180;
/** 演示画布倍数：在 2× 画布（640×360）上跑上游 demo，再逐帧降采样到 320×180。 */
export const RENDER_SCALE = 2;
export const RENDER_WIDTH = WIDTH * RENDER_SCALE;
export const RENDER_HEIGHT = HEIGHT * RENDER_SCALE;
export const FPS = 15;
export const MAX_FRAMES = 48;
/** 虚拟时钟步进频率：与上游 demo 的原生 rAF/interval 节奏一致（库内部也按 ~60 fps 节流）。 */
export const SIM_HZ = 60;
/** 确定性 PRNG 种子（mulberry32，页面加载库之前固定 Math.random）。 */
export const SEED = 0x5eed2026;
/** 全部 10 条帧条合计字节预算（2.5 MiB）。 */
export const BUDGET_BYTES = Math.floor(2.5 * 1024 * 1024);

export const MODULE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * 10 个 catalog 条目 → index.html 的 modes 键 + 锚点 + 抓帧数 + 预跑步数（+ 可选单模式演示画布倍数）。
 * `leadSteps` 是开始抓帧前先空跑的虚拟步数（60 Hz）：fireworks 跳过 250 ms 空窗，snow/continuous 取稳态段。
 * `renderScale` 缺省 2×；paths/emoji 用 1× 原生尺寸，让 pumpkin/tree/heart 与 emoji 字形在 320×180 上可辨认，
 * 代价是这两个 demo 的粒子会较快飞出画面，所以只抓 8 帧（0.533 s）的完整生命周期。
 * `sourcePath` 的行号在烘焙时由 extractDemoModes() 从固定版本 index.html 实测生成，不手写。
 */
export const MODES = Object.freeze([
  { sourceId: "cannon", modeKey: "cannon", anchor: "basic", frames: 45, leadSteps: 0 },
  { sourceId: "random", modeKey: "random", anchor: "random", frames: 45, leadSteps: 0 },
  { sourceId: "realistic", modeKey: "realistic", anchor: "realistic", frames: 45, leadSteps: 0 },
  { sourceId: "fireworks", modeKey: "fireworks", anchor: "fireworks", frames: 45, leadSteps: 15 },
  { sourceId: "stars", modeKey: "stars", anchor: "stars", frames: 15, leadSteps: 0 },
  { sourceId: "snow", modeKey: "snow", anchor: "snow", frames: 45, leadSteps: 180 },
  { sourceId: "continuous", modeKey: "continuous", anchor: "continuous", frames: 45, leadSteps: 180 },
  { sourceId: "paths", modeKey: "paths", anchor: "paths", frames: 8, leadSteps: 0, renderScale: 1 },
  { sourceId: "emoji", modeKey: "emoji", anchor: "emoji", frames: 8, leadSteps: 0, renderScale: 1 },
  { sourceId: "custom-canvas", modeKey: "custom", anchor: "custom-canvas", frames: 42, leadSteps: 0 },
]);

/** 某模式实际使用的演示画布倍数（缺省 RENDER_SCALE）。 */
export function modeRenderScale(mode) {
  return mode.renderScale || RENDER_SCALE;
}

export const ICON_CREDITS = Object.freeze([
  {
    title: "pumpkin",
    creator: "Saepul Nahwan",
    creatorUrl: "https://thenounproject.com/creator/saepulnahwan23/",
    sourceUrl: "https://thenounproject.com/icon/pumpkin-5253388/",
    license: "CC BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
    usedIn: "paths",
    redistributionBasis: "Noun Project 免费图标以 Creative Commons Attribution 3.0 授权，需署名；已在媒体索引/NOTICE/画廊许可区署名。",
  },
  {
    title: "pine tree",
    creator: "Melisa Kurnia",
    creatorUrl: "https://thenounproject.com/creator/melisa78/",
    sourceUrl: "https://thenounproject.com/icon/pine-tree-1471679/",
    license: "CC BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
    usedIn: "paths",
    redistributionBasis: "同上",
  },
  {
    title: "Heart",
    creator: "kenzie_kun",
    creatorUrl: "https://thenounproject.com/creator/kenziehendra5/",
    sourceUrl: "https://thenounproject.com/icon/heart-1545381/",
    license: "CC BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
    usedIn: "paths",
    redistributionBasis: "同上",
  },
]);

export const ATTRIBUTION =
  "Canvas Confetti © 2020 Kiril Vatev (https://github.com/catdad/canvas-confetti), ISC License。 " +
  "帧条由 gallery/tools/bake-canvas-confetti.mjs 在 headless Chrome 中运行固定版本 src/confetti.js 与 " +
  "index.html 页脚 modes 演示代码离线烘焙（本地 file://，无网络/CDN/iframe/Worker）；上游源码不复制进本仓库，" +
  "仅提交预渲染帧。paths 模式使用的三个 SVG 形状来自 The Noun Project（CC BY 3.0）：" +
  "pumpkin by Saepul Nahwan (https://thenounproject.com/icon/pumpkin-5253388/)、" +
  "pine tree by Melisa Kurnia (https://thenounproject.com/icon/pine-tree-1471679/)、" +
  "Heart by kenzie_kun (https://thenounproject.com/icon/heart-1545381/)；" +
  "形状数据在烘焙时从固定版本 index.html 读取，未单独复制原始文件。emoji 模式使用系统 emoji 字体光栅化（不打包字体文件）。";

// ---- 固定版本检出 ---------------------------------------------------------

const REQUIRED_FILES = ["src/confetti.js", "index.html", "LICENSE"];

function checkoutCandidates({ root, checkoutDir } = {}) {
  const list = [];
  const push = (dir) => {
    if (!dir) return;
    const abs = resolve(dir);
    if (!list.includes(abs)) list.push(abs);
  };
  if (checkoutDir) {
    push(checkoutDir);
    push(join(checkoutDir, PROJECT_ID)); // 允许传共享 refs 父目录
  }
  if (process.env[CHECKOUT_ENV]) {
    push(process.env[CHECKOUT_ENV]);
    push(join(process.env[CHECKOUT_ENV], PROJECT_ID));
  }
  push(join(root || MODULE_ROOT, "work", "reference", PROJECT_ID));
  return list;
}

/**
 * 定位并核对固定版本检出：HEAD 必须等于 PINNED_COMMIT，src/confetti.js、index.html、LICENSE 必须存在。
 * 只读，不写 checkout。
 */
export function verifyCheckout({ root = MODULE_ROOT, checkoutDir } = {}) {
  const candidates = checkoutCandidates({ root, checkoutDir });
  const dir = candidates.find((candidate) => REQUIRED_FILES.every((file) => existsSync(join(candidate, file))));
  if (!dir) {
    throw new Error(
      `${PROJECT_ID}: 找不到固定版本检出（已找：${candidates.join(", ")}）。\n` +
        `  准备：${FETCH_CMD}\n` +
        `  或指定共享只读检出：${BAKER_CMD} --checkout "<共享 refs 父目录或 canvas-confetti 目录>"`
    );
  }
  let commit;
  try {
    commit = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8", windowsHide: true }).trim();
  } catch (err) {
    throw new Error(`${PROJECT_ID}: 无法读取 ${dir} 的 git HEAD（需要固定版本 git 检出）：${String((err && err.message) || err).split("\n")[0]}`);
  }
  if (commit !== PINNED_COMMIT) {
    throw new Error(
      `${PROJECT_ID}: ${dir} 的 HEAD 是 ${commit}，期望固定版本 ${PINNED_COMMIT}。\n` +
        `  修复：${FETCH_CMD}（或 --checkout 指向正确的共享只读检出）`
    );
  }
  return { dir, commit, files: REQUIRED_FILES.map((file) => join(dir, file)) };
}

// ---- 从固定版本 index.html 提取演示代码 -----------------------------------

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 跳过 JS 字符串字面量（从 startIndex 的引号开始），返回结束下标（含）。 */
function skipJsString(text, startIndex) {
  const quote = text[startIndex];
  let i = startIndex + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === quote) return i;
    if (quote !== "`" && ch === "\n") throw new Error(`未闭合的字符串字面量（起点 ${startIndex}）`);
    i++;
  }
  throw new Error(`未闭合的字符串字面量（起点 ${startIndex}）`);
}

/** 从 openIndex（必须是 '{'）开始，返回与之配对的 '}' 下标；跳过字符串/行注释/块注释。 */
function findMatchingBrace(text, openIndex) {
  if (text[openIndex] !== "{") throw new Error(`findMatchingBrace: 期望 '{'，实际 ${text[openIndex]}`);
  let depth = 0;
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      i = skipJsString(text, i);
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      const nl = text.indexOf("\n", i + 2);
      if (nl < 0) throw new Error("findMatchingBrace: 未闭合的行注释");
      i = nl;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      if (close < 0) throw new Error("findMatchingBrace: 未闭合的块注释");
      i = close + 1;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  throw new Error("findMatchingBrace: 括号不平衡");
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * 从固定版本 index.html 提取页脚 `var modes = {...}` 对象**原文**，并实测每个模式函数体的行号。
 * 返回 { objectSource, modes: Map<modeKey, { startLine, endLine }> }。
 */
export function extractDemoModes(html) {
  const marker = "var modes = {";
  const markerIndex = html.indexOf(marker);
  if (markerIndex < 0) throw new Error(`${PROJECT_ID}: index.html 里找不到 "${marker}"`);
  const objectStart = markerIndex + "var modes = ".length;
  if (html[objectStart] !== "{") throw new Error(`${PROJECT_ID}: "var modes = " 之后不是对象字面量`);
  const closeMarker = "\n    };";
  const closeMarkerIndex = html.indexOf(closeMarker, objectStart);
  if (closeMarkerIndex < 0) throw new Error(`${PROJECT_ID}: modes 对象缺少结束标记`);
  const objectEnd = closeMarkerIndex + closeMarker.indexOf("}");
  const objectSource = html.slice(objectStart, objectEnd + 1);
  if (objectSource[0] !== "{" || objectSource[objectSource.length - 1] !== "}") {
    throw new Error(`${PROJECT_ID}: modes 对象提取越界`);
  }
  const balanced = findMatchingBrace(objectSource, 0);
  if (balanced !== objectSource.length - 1) throw new Error(`${PROJECT_ID}: modes 对象提取不完整`);

  const modes = new Map();
  for (const mode of MODES) {
    const re = new RegExp("\\n\\s*" + escapeRegExp(mode.modeKey) + "\\s*:\\s*function[\\s(]", "g");
    const match = re.exec(objectSource);
    if (!match) throw new Error(`${PROJECT_ID}: modes 对象里找不到 ${mode.modeKey}`);
    const keyAbsolute = objectStart + match.index + match[0].indexOf(mode.modeKey);
    const functionIndex = objectSource.indexOf("function", match.index);
    const bodyOpen = objectSource.indexOf("{", functionIndex);
    if (bodyOpen < 0) throw new Error(`${PROJECT_ID}: modes.${mode.modeKey} 函数体缺少 '{'`);
    const bodyClose = findMatchingBrace(objectSource, bodyOpen);
    modes.set(mode.modeKey, {
      startLine: lineNumberAt(html, keyAbsolute),
      endLine: lineNumberAt(html, objectStart + bodyClose),
    });
    // 锚点与分组 data-name 必须存在（previewUrl 深链、catalog notes 一致）
    if (html.indexOf(`id="${mode.anchor}"`) < 0) throw new Error(`${PROJECT_ID}: index.html 缺少锚点 #${mode.anchor}`);
    if (html.indexOf(`data-name="${mode.modeKey}"`) < 0) throw new Error(`${PROJECT_ID}: index.html 缺少 data-name="${mode.modeKey}"`);
  }
  return { objectSource, modes };
}

// ---- 参考目录（catalog）对齐 ---------------------------------------------

/** 读取 catalog/references.json 里 canvas-confetti 的 10 条 effects，返回 { project, effects, byId }。 */
export function readCatalogEffects({ root = MODULE_ROOT } = {}) {
  const file = join(root, "catalog", "references.json");
  const catalog = JSON.parse(readFileSync(file, "utf8"));
  const project = (catalog.projects || []).find((p) => p.id === PROJECT_ID);
  if (!project) throw new Error(`${PROJECT_ID}: catalog/references.json 缺少该项目`);
  const effects = Array.isArray(project.effects) ? project.effects : [];
  const byId = new Map(effects.map((effect) => [effect.id, effect]));
  const expected = MODES.map((mode) => mode.sourceId);
  const missing = expected.filter((id) => !byId.has(id));
  const extra = [...byId.keys()].filter((id) => !expected.includes(id));
  if (effects.length !== MODES.length || missing.length || extra.length) {
    throw new Error(
      `${PROJECT_ID}: catalog 条目与 MODES 不一致（catalog ${effects.length} 条；缺 ${missing.join(",") || "无"}；多 ${extra.join(",") || "无"}）`
    );
  }
  return { project, effects, byId };
}

// ---- PNG 编码（分块 + CRC32，参考 gallery/tools/bake-codex-previews.mjs） ----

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
  ihdr[9] = colorType; // 3 = indexed, 6 = RGBA
  return pngChunk("IHDR", ihdr);
}

/**
 * 把逐帧 Buffer（每帧 width*height*4 的 RGBA）横向拼成 PNG 扫描线（逐行 filter 0）。
 * 实测：这类稀疏、逐帧不同的内容用 filter 0 原样字节反而比自适应 filter（Up/Paeth 等）
 * 更好压（本组数据 2.27 MiB vs 2.76 MiB），且 filter 0 让帧条可被简单解码器逐行直读。
 */
function buildScanlines(frames, width, height, channels) {
  const frameCount = frames.length;
  const stripWidth = width * frameCount;
  const stride = stripWidth * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  const frameRowBytes = width * channels;
  for (let y = 0; y < height; y++) {
    const dst = y * (stride + 1);
    raw[dst] = 0; // filter 0: None
    for (let f = 0; f < frameCount; f++) {
      frames[f].copy(raw, dst + 1 + f * frameRowBytes, y * frameRowBytes, y * frameRowBytes + frameRowBytes);
    }
  }
  return raw;
}

/**
 * 把逐帧 RGBA Buffer（width*height*4）横向拼成一张 PNG 帧条。
 * 返回 { buffer, colorType, colors }。
 * - 全部不透明且唯一 RGB ≤256：索引 PNG（color type 3，无 tRNS）；
 * - 否则保留 alpha：RGBA PNG（color type 6），透明背景供画廊深色卡片透出。
 */
export function encodeStripPng(width, height, frames) {
  if (!Array.isArray(frames) || frames.length < 1) throw new Error("encodeStripPng: 需要至少 1 帧");
  const frameBytes = width * height * 4;
  for (let i = 0; i < frames.length; i++) {
    if (!Buffer.isBuffer(frames[i]) || frames[i].length !== frameBytes) {
      throw new Error(`encodeStripPng: 第 ${i} 帧字节数 ${frames[i] && frames[i].length}，应为 ${frameBytes}`);
    }
  }
  const stripWidth = width * frames.length;

  let opaque = true;
  const palette = new Map();
  for (const frame of frames) {
    for (let i = 0; i < frameBytes; i += 4) {
      if (frame[i + 3] !== 255) {
        opaque = false;
        break;
      }
      const key = frame[i] | (frame[i + 1] << 8) | (frame[i + 2] << 16);
      if (!palette.has(key)) {
        palette.set(key, palette.size);
        if (palette.size > 256) break;
      }
    }
    if (!opaque || palette.size > 256) break;
  }

  if (opaque && palette.size <= 256) {
    const raw = Buffer.alloc((stripWidth + 1) * height);
    for (let f = 0; f < frames.length; f++) {
      const frame = frames[f];
      for (let y = 0; y < height; y++) {
        const dst = y * (stripWidth + 1) + 1 + f * width;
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
    // 索引图行 filter 保持 0（1 字节/像素的自适应 filter 收益小；测试解码器也按 filter 0 校验）
    const buffer = Buffer.concat([
      PNG_SIGNATURE,
      pngHeader(stripWidth, height, 3),
      pngChunk("PLTE", plte),
      pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
      pngChunk("IEND", Buffer.alloc(0)),
    ]);
    return { buffer, colorType: 3, colors: palette.size };
  }

  const raw = buildScanlines(frames, width, height, 4);
  const buffer = Buffer.concat([
    PNG_SIGNATURE,
    pngHeader(stripWidth, height, 6),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return { buffer, colorType: 6, colors: palette.size };
}

// ---- PNG 解码（支持 8-bit、非隔行、filter 0-4、color type 2/3/6） ----------

/** 解码 8-bit 非隔行 PNG（color type 2/3/6），返回 { width, height, colorType, rgba }。 */
export function decodePng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33) throw new Error("decodePng: 文件太小");
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (buffer[i] !== PNG_SIGNATURE[i]) throw new Error("decodePng: PNG 签名错误");
  }
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = -1;
  let colorType = -1;
  let interlace = -1;
  let palette = null;
  let trns = null;
  const idat = [];
  while (pos + 8 <= buffer.length) {
    const len = buffer.readUInt32BE(pos);
    const type = buffer.toString("ascii", pos + 4, pos + 8);
    const data = buffer.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "PLTE") palette = Buffer.from(data);
    else if (type === "tRNS") trns = Buffer.from(data);
    else if (type === "IDAT") idat.push(Buffer.from(data));
    else if (type === "IEND") break;
    pos += 12 + len;
  }
  if (bitDepth !== 8) throw new Error(`decodePng: bitDepth=${bitDepth}，只支持 8`);
  if (interlace !== 0) throw new Error("decodePng: 不支持隔行 PNG");
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 3 ? 1 : 0;
  if (!channels) throw new Error(`decodePng: 不支持 colorType=${colorType}`);
  if (colorType === 3 && (!palette || palette.length < 3)) throw new Error("decodePng: 索引 PNG 缺 PLTE");
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length < (stride + 1) * height) throw new Error("decodePng: IDAT 解压长度不足");
  const bpp = channels;
  const rgba = Buffer.alloc(width * height * 4);
  let previous = Buffer.alloc(stride);
  let current = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const src = rowStart + 1;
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
        case 4: {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - upLeft);
          predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
          break;
        }
        default: throw new Error(`decodePng: 第 ${y} 行不支持的 filter=${filter}`);
      }
      current[i] = (raw[src + i] + predictor) & 255;
    }
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      if (colorType === 6) {
        rgba[dst] = current[x * 4];
        rgba[dst + 1] = current[x * 4 + 1];
        rgba[dst + 2] = current[x * 4 + 2];
        rgba[dst + 3] = current[x * 4 + 3];
      } else if (colorType === 2) {
        rgba[dst] = current[x * 3];
        rgba[dst + 1] = current[x * 3 + 1];
        rgba[dst + 2] = current[x * 3 + 2];
        rgba[dst + 3] = 255;
      } else {
        const slot = current[x];
        if (slot * 3 + 2 >= palette.length) throw new Error(`decodePng: 调色板索引 ${slot} 越界`);
        rgba[dst] = palette[slot * 3];
        rgba[dst + 1] = palette[slot * 3 + 1];
        rgba[dst + 2] = palette[slot * 3 + 2];
        rgba[dst + 3] = trns && slot < trns.length ? trns[slot] : 255;
      }
    }
    const tmp = previous;
    previous = current;
    current = tmp;
    current.fill(0);
  }
  return { width, height, colorType, rgba };
}

/** 从帧条 RGBA 中按矩形切出逐帧 RGBA（帧条是横向拼接，不能按帧字节数直接切）。 */
export function extractStripFrames(rgba, width, height, frames) {
  const stripWidth = width * frames;
  if (rgba.length !== stripWidth * height * 4) throw new Error("extractStripFrames: 帧条字节数不符");
  const frameBytes = width * height * 4;
  const out = [];
  for (let f = 0; f < frames; f++) {
    const frame = Buffer.alloc(frameBytes);
    for (let y = 0; y < height; y++) {
      const src = (y * stripWidth + f * width) * 4;
      rgba.copy(frame, y * width * 4, src, src + width * 4);
    }
    out.push(frame);
  }
  return out;
}

/** 原始 RGBA 帧的 sha256 前 16 位（media index 的 frameHashes）。 */
export function hashRgbaFrames(frames) {
  return frames.map((buf) => createHash("sha256").update(buf).digest("hex").slice(0, 16));
}

export function sha256Hex(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

// ---- 文本产物换行契约（与 bake-codex-previews.mjs 相同） -------------------

export function normalizeLf(text) {
  return String(text).replace(/\r\n/g, "\n");
}

export function expectedIndexJson(index) {
  return JSON.stringify(index, null, 1) + "\n";
}

// ---- headless Chrome + CDP ------------------------------------------------

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "google-chrome",
  "chromium",
  "chromium-browser",
].filter(Boolean);

function resolveChromePath() {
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
  throw new Error(
    `${PROJECT_ID}: 找不到 headless Chrome。请安装 Chrome，或用 CHROME_PATH 指定可执行文件路径（默认尝试 "${CHROME_CANDIDATES[1] || CHROME_CANDIDATES[0]}"）。`
  );
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

/** 最小 CDP 客户端（Node 25 内置 WebSocket）。 */
class CdpClient {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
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
      if (!message.id || !this.pending.has(message.id)) return;
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message || "CDP error"));
      else pending.resolve(message.result);
    });
    this.ws.addEventListener("close", () => {
      this.closed = true;
      for (const pending of this.pending.values()) pending.reject(new Error("CDP 连接已关闭"));
      this.pending.clear();
    });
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

  /** 求值一个表达式并返回 JSON.parse 后的结果；导航期间 context 被销毁时由调用方重试。 */
  async evaluateJson(expression, timeoutMs = 60000) {
    const result = await this.send(
      "Runtime.evaluate",
      { expression: `JSON.stringify(${expression})`, returnByValue: true, awaitPromise: false },
      timeoutMs
    );
    if (result.exceptionDetails) {
      throw new Error(`页面求值异常：${result.exceptionDetails.text || JSON.stringify(result.exceptionDetails)}`);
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

async function launchChrome() {
  const chromePath = resolveChromePath();
  const profileDir = mkdtempSync(join(tmpdir(), "code-fx-confetti-"));
  const portFile = join(profileDir, "DevToolsActivePort");
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--disable-accelerated-2d-canvas",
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
    "--metrics-recording-only",
    "--mute-audio",
    "--hide-scrollbars",
    "--no-pings",
    "--force-device-scale-factor=1",
    "--window-size=480,320",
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
    throw new Error(`${PROJECT_ID}: 找不到可用的 Chrome page target`);
  }
  const cdp = new CdpClient(target.webSocketDebuggerUrl);
  try {
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
  } catch (err) {
    cdp.close();
    await kill();
    throw err;
  }
  return {
    cdp,
    chromePath,
    async close() {
      cdp.close();
      await kill();
    },
  };
}

// ---- 页面虚拟时钟 / PRNG 前奏与逐模式页面 --------------------------------

function clockPrelude() {
  return `(function () {
  "use strict";
  var state = ${SEED >>> 0};
  Math.random = function () {
    state = (state + 0x6D2B79F5) | 0;
    var t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  var now = 0;
  Date.now = function () { return now; };
  try {
    Object.defineProperty(performance, "now", { configurable: true, value: function () { return now; } });
  } catch (e) {
    performance.now = function () { return now; };
  }
  var rafQueue = new Map();
  var nextRafId = 1;
  window.requestAnimationFrame = function (cb) { var id = nextRafId++; rafQueue.set(id, cb); return id; };
  window.cancelAnimationFrame = function (id) { rafQueue.delete(id); };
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
      var bestId = -1;
      var best = null;
      timers.forEach(function (timer, id) {
        if (timer.due <= now && (!best || timer.due < best.due || (timer.due === best.due && timer.seq < best.seq))) {
          best = timer;
          bestId = id;
        }
      });
      if (!best) return;
      if (best.interval) {
        best.due += best.interval;
        best.seq = timerSeq++;
        timers.set(bestId, best);
      } else {
        timers.delete(bestId);
      }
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
  window.__confettiClock = {
    tick: function (step) { now = (step * 1000) / ${SIM_HZ}; runDueTimers(); flushRaf(); },
    now: function () { return now; }
  };
})();`;
}

/** 生成单个模式的临时页面：虚拟时钟 + 库原文 + 固定版本 modes 对象原文 + 抓帧循环。 */
export function buildModePage({ mode, modeObjectSource, librarySource, modeSource }) {
  const captureEvery = Math.round(SIM_HZ / FPS);
  const captureSteps = mode.frames * captureEvery;
  const totalSteps = mode.leadSteps + captureSteps;
  const id = JSON.stringify(mode.sourceId);
  const modeKey = JSON.stringify(mode.modeKey);
  const scale = modeRenderScale(mode);
  const renderWidth = Math.round(WIDTH * scale);
  const renderHeight = Math.round(HEIGHT * scale);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>canvas-confetti bake: ${mode.sourceId}</title>
<style>html, body { margin: 0; padding: 0; background: #101018; } canvas { display: block; }</style>
</head>
<body>
<canvas id="my-canvas" width="${renderWidth}" height="${renderHeight}"></canvas>
<canvas id="frame-canvas" width="${WIDTH}" height="${HEIGHT}"></canvas>
<script>
${clockPrelude()}
</script>
<script>window.module = { exports: {} };</script>
<script>
${librarySource}
</script>
<script>
(function () {
  "use strict";
  var pageId = ${id};
  window.__bakePageId = pageId;
  try {
    var canvas = document.getElementById("my-canvas");
    var frameCanvas = document.getElementById("frame-canvas");
    var frameCtx = frameCanvas.getContext("2d");
    var api = window.module.exports;
    var fire = api.create(canvas, { resize: false, useWorker: false });
    fire.create = api.create;
    fire.shapeFromPath = api.shapeFromPath;
    fire.shapeFromText = api.shapeFromText;
    window.confetti = fire;
    var modes = ${modeObjectSource};
    var fn = modes[${modeKey}];
    if (typeof fn !== "function") throw new Error("modes[" + ${modeKey} + "] 不是函数");
    fn();
    var clock = window.__confettiClock;
    var frames = [];
    for (var step = 1; step <= ${totalSteps}; step++) {
      clock.tick(step);
      if (step <= ${mode.leadSteps}) continue;
      var localStep = step - ${mode.leadSteps};
      if (localStep % ${captureEvery} === 0) {
        frameCtx.clearRect(0, 0, ${WIDTH}, ${HEIGHT});
        frameCtx.imageSmoothingEnabled = true;
        frameCtx.imageSmoothingQuality = "high";
        frameCtx.drawImage(canvas, 0, 0, ${WIDTH}, ${HEIGHT});
        frames.push(frameCanvas.toDataURL("image/png"));
      }
    }
    window.__bakeResult = {
      pageId: pageId,
      modeKey: ${modeKey},
      sourceLines: ${JSON.stringify(modeSource)},
      width: ${WIDTH},
      height: ${HEIGHT},
      renderWidth: canvas.width,
      renderHeight: canvas.height,
      leadSteps: ${mode.leadSteps},
      steps: ${totalSteps},
      frames: frames,
      reducedMotion: typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion)").matches : null,
      ua: navigator.userAgent
    };
  } catch (err) {
    window.__bakeError = pageId + ": " + String((err && err.stack) || err);
  }
})();
</script>
</body>
</html>`;
}

/** 在一个页面里渲染一个模式，返回解码后的 RGBA 帧。 */
async function renderModeInBrowser({ cdp, pageDir, mode, modeObjectSource, librarySource, modeSource }) {
  const pageFile = join(pageDir, `mode-${mode.sourceId}.html`);
  writeFileSync(pageFile, buildModePage({ mode, modeObjectSource, librarySource, modeSource }));
  const pageUrl = pathToFileURL(pageFile).href;
  await cdp.send("Page.navigate", { url: pageUrl });
  let state = null;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try {
      state = await cdp.evaluateJson(
        "({ id: window.__bakePageId || null, done: !!window.__bakeResult, error: window.__bakeError || null })",
        15000
      );
    } catch {
      state = null; // 导航期间旧 execution context 已销毁，重试
    }
    if (state && state.error) throw new Error(`模式 ${mode.sourceId} 在页面内报错：${state.error}`);
    if (state && state.done && state.id === mode.sourceId) break;
    await sleep(25);
  }
  if (!state || !state.done) throw new Error(`模式 ${mode.sourceId}: 页面在 60s 内没有产出 __bakeResult`);
  const result = await cdp.evaluateJson("window.__bakeResult", 120000);
  if (!Array.isArray(result.frames) || result.frames.length !== mode.frames) {
    throw new Error(`模式 ${mode.sourceId}: 页面只产出 ${result.frames && result.frames.length} 帧，期望 ${mode.frames}`);
  }
  if (result.width !== WIDTH || result.height !== HEIGHT) {
    throw new Error(`模式 ${mode.sourceId}: 输出帧尺寸 ${result.width}×${result.height}，期望 ${WIDTH}×${HEIGHT}`);
  }
  if (result.renderWidth !== Math.round(WIDTH * modeRenderScale(mode)) || result.renderHeight !== Math.round(HEIGHT * modeRenderScale(mode))) {
    throw new Error(`模式 ${mode.sourceId}: 演示画布尺寸 ${result.renderWidth}×${result.renderHeight}，期望 ${Math.round(WIDTH * modeRenderScale(mode))}×${Math.round(HEIGHT * modeRenderScale(mode))}`);
  }
  if (result.reducedMotion) throw new Error(`模式 ${mode.sourceId}: headless Chrome 报告 prefers-reduced-motion，烘焙会失真`);
  const frames = result.frames.map((dataUrl, frameIndex) => {
    const comma = dataUrl.indexOf(",");
    if (comma < 0 || !dataUrl.startsWith("data:image/png;base64,")) {
      throw new Error(`模式 ${mode.sourceId}: 第 ${frameIndex} 帧不是 PNG data URL`);
    }
    const decoded = decodePng(Buffer.from(dataUrl.slice(comma + 1), "base64"));
    if (decoded.width !== WIDTH || decoded.height !== HEIGHT) {
      throw new Error(`模式 ${mode.sourceId}: 第 ${frameIndex} 帧尺寸 ${decoded.width}×${decoded.height}`);
    }
    return { rgba: decoded.rgba, chromePngBytes: Buffer.byteLength(dataUrl, "utf8") };
  });
  return { frames: frames.map((frame) => frame.rgba), ua: result.ua };
}

// ---- 烘焙主流程 -----------------------------------------------------------

/**
 * 烘焙全部 10 条帧条。
 * @param {{root?:string, checkoutDir?:string, outDir?:string, write?:boolean, log?:(msg:string)=>void}} options
 */
export async function bakeCanvasConfetti({ root = MODULE_ROOT, checkoutDir, outDir, write = true, log = () => {} } = {}) {
  const checkout = verifyCheckout({ root, checkoutDir });
  const htmlPath = join(checkout.dir, "index.html");
  const libraryPath = join(checkout.dir, "src", "confetti.js");
  const licensePath = join(checkout.dir, "LICENSE");
  const html = readFileSync(htmlPath, "utf8");
  const librarySource = readFileSync(libraryPath, "utf8");
  const licenseText = normalizeLf(readFileSync(licensePath, "utf8"));
  if (librarySource.includes("</script")) throw new Error(`${PROJECT_ID}: src/confetti.js 含 "</script"，无法内联`);
  if (licenseText.indexOf("ISC License") < 0) throw new Error(`${PROJECT_ID}: LICENSE 不像 ISC 许可文本`);
  const sourceSha256 = sha256Hex(Buffer.from(html));
  const { project, byId } = readCatalogEffects({ root });
  const { objectSource, modes } = extractDemoModes(html);

  const targetRoot = resolve(outDir || root);
  const mediaDir = join(targetRoot, MEDIA_DIR);
  const indexPath = join(targetRoot, INDEX_FILE);

  const browser = await launchChrome();
  const pageDir = mkdtempSync(join(tmpdir(), "code-fx-confetti-pages-"));
  const assets = [];
  const pngs = new Map();
  let totalBytes = 0;
  let userAgent = null;
  try {
    let index = 0;
    for (const mode of MODES) {
      index++;
      const catalogEffect = byId.get(mode.sourceId);
      const lines = modes.get(mode.modeKey);
      const sourcePath = `index.html#${mode.anchor} (modes.${mode.modeKey} L${lines.startLine}-${lines.endLine})`;
      log(`[${index}/${MODES.length}] ${mode.sourceId} ← ${sourcePath} · ${mode.frames}f @${FPS}fps · lead ${mode.leadSteps} steps`);
      const { frames, ua } = await renderModeInBrowser({
        cdp: browser.cdp,
        pageDir,
        mode,
        modeObjectSource: objectSource,
        librarySource,
        modeSource: sourcePath,
      });
      userAgent = userAgent || ua;
      const encoded = encodeStripPng(WIDTH, HEIGHT, frames);
      const relativeFile = `${MEDIA_DIR}/${mode.sourceId}.png`;
      pngs.set(mode.sourceId, encoded.buffer);
      totalBytes += encoded.buffer.length;
      const asset = {
        uid: `${PROJECT_ID}:${mode.sourceId}`,
        sourceId: mode.sourceId,
        name: catalogEffect.name,
        sourcePath,
        sourceSha256,
        file: relativeFile,
        width: WIDTH,
        height: HEIGHT,
        frames: frames.length,
        fps: FPS,
        duration: frames.length / FPS,
        loop: true,
        bytes: encoded.buffer.length,
        colorType: encoded.colorType,
        frameHashes: hashRgbaFrames(frames),
      };
      if (mode.sourceId === "paths") {
        asset.shapeCredits = ICON_CREDITS.map(({ title, creator, sourceUrl, license, licenseUrl }) => ({ title, creator, sourceUrl, license, licenseUrl }));
      }
      assets.push(asset);
    }
  } finally {
    await browser.close();
    try {
      rmSync(pageDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      /* 临时页面清理失败不影响产物 */
    }
  }

  if (totalBytes > BUDGET_BYTES) {
    throw new Error(
      `${PROJECT_ID}: 帧条合计 ${totalBytes} 字节，超过预算 ${BUDGET_BYTES}（2.5 MiB）。可减少 MODES 的 frames 或降低 FPS 后重跑 ${BAKER_CMD}`
    );
  }

  const index = {
    projectId: PROJECT_ID,
    project: {
      repo: REPO,
      commit: checkout.commit,
      license: LICENSE_ID,
      licenseText,
      attribution: ATTRIBUTION,
      iconCredits: ICON_CREDITS,
    },
    generator: BAKER_REL,
    generation: {
      fps: FPS,
      maxFrames: MAX_FRAMES,
      width: WIDTH,
      height: HEIGHT,
      method: "deterministic virtual-clock canvas capture",
    },
    assets,
  };
  if (index.project.commit !== PINNED_COMMIT) throw new Error(`${PROJECT_ID}: commit 与固定版本不一致`);
  if (project.id !== PROJECT_ID) throw new Error(`${PROJECT_ID}: catalog 项目 id 不一致`);
  if (userAgent && !/HeadlessChrome/.test(userAgent)) log(`[bake-canvas-confetti] 注意：UA 不含 HeadlessChrome：${userAgent}`);

  if (write) {
    mkdirSync(mediaDir, { recursive: true });
    for (const asset of assets) writeFileSync(join(targetRoot, asset.file), pngs.get(asset.sourceId));
    mkdirSync(dirname(indexPath), { recursive: true });
    writeFileSync(indexPath, expectedIndexJson(index));
  }
  return { index, pngs, totalBytes, checkout, mediaDir, indexPath, root: targetRoot, userAgent, chromePath: browser.chromePath };
}

// ---- CLI ------------------------------------------------------------------

function parseArgs(argv) {
  const opts = { check: false, checkoutDir: undefined, outDir: undefined, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--check") opts.check = true;
    else if (arg === "--checkout" || arg === "--out") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error(`${arg} 需要一个目录参数`);
      if (arg === "--checkout") opts.checkoutDir = value;
      else opts.outDir = value;
    } else if (arg === "--help" || arg === "-h") opts.help = true;
    else throw new Error(`未知参数：${arg}（可用：--check --checkout <dir> --out <worktree>）`);
  }
  return opts;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[bake-canvas-confetti] ${err.message}`);
    process.exit(2);
  }
  if (opts.help) {
    console.log(`用法：${BAKER_CMD} [--check] [--checkout <共享 refs 父目录或 canvas-confetti 目录>] [--out <worktree>]`);
    return;
  }
  const started = performance.now();
  const kb = (n) => (n / 1024).toFixed(1) + " KB";
  let baked;
  try {
    baked = await bakeCanvasConfetti({
      checkoutDir: opts.checkoutDir,
      outDir: opts.outDir,
      write: !opts.check,
      log: (message) => console.log(message),
    });
  } catch (err) {
    console.error(`[bake-canvas-confetti] ${(err && err.message) || err}`);
    process.exit(1);
  }
  const { index, pngs, totalBytes, checkout, mediaDir, indexPath } = baked;
  console.log(`[bake-canvas-confetti] checkout ${checkout.dir} @ ${index.project.commit}`);
  console.log(`[bake-canvas-confetti] headless Chrome ${baked.chromePath}${baked.userAgent ? ` (${baked.userAgent})` : ""}`);
  console.log(`[bake-canvas-confetti] index.html sha256=${index.assets[0].sourceSha256}`);
  for (const asset of index.assets) {
    console.log(
      `  ${asset.sourceId.padEnd(14)} ${String(asset.frames).padStart(3)}f @${asset.fps}fps ${asset.duration.toFixed(2).padStart(5)}s ` +
        `${kb(asset.bytes).padStart(8)} colorType=${asset.colorType} ${asset.sourcePath}`
    );
  }
  console.log(`[bake-canvas-confetti] ${index.assets.length} assets, ${kb(totalBytes)} / budget ${kb(BUDGET_BYTES)}`);

  if (!opts.check) {
    console.log(`[bake-canvas-confetti] wrote ${mediaDir}/*.png + ${indexPath} in ${((performance.now() - started) / 1000).toFixed(1)}s`);
    return;
  }

  // --check：只读重烘焙，与磁盘产物逐字节比对（PNG 严格字节；JSON 按 LF 契约归一化后比较）。
  let drift = 0;
  for (const asset of index.assets) {
    const file = join(baked.root, asset.file);
    if (!existsSync(file)) {
      console.error(`[bake-canvas-confetti] MISSING ${file}`);
      drift++;
      continue;
    }
    if (!readFileSync(file).equals(pngs.get(asset.sourceId))) {
      console.error(`[bake-canvas-confetti] DIFF ${file}`);
      drift++;
    }
  }
  if (!existsSync(indexPath)) {
    console.error(`[bake-canvas-confetti] MISSING ${indexPath}`);
    drift++;
  } else if (normalizeLf(readFileSync(indexPath, "utf8")) !== expectedIndexJson(index)) {
    console.error(`[bake-canvas-confetti] DIFF ${indexPath}（JSON 内容漂移；换行按 LF 契约归一化后仍不一致）`);
    drift++;
  }
  if (drift) {
    console.error(`[bake-canvas-confetti] check 失败：${drift} 个产物与重烘焙不一致（浏览器逐帧渲染/编码应可重复；请重跑烘焙并提交确定性产物）`);
    process.exit(1);
  }
  console.log(
    `[bake-canvas-confetti] check ok：${index.assets.length} 个 PNG + media index 与磁盘逐字节一致 ` +
      `（${((performance.now() - started) / 1000).toFixed(1)}s；frameHashes 覆盖 ${index.assets.reduce((sum, a) => sum + a.frames, 0)} 帧）`
  );
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === currentFile.toLowerCase()) {
  main().catch((err) => {
    console.error(`[bake-canvas-confetti] ${(err && err.stack) || err}`);
    process.exit(1);
  });
}