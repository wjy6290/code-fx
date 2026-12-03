#!/usr/bin/env node
// 烘焙 lottie-web 官方 demo 的 8 条画廊离线动画帧（gallery/media/lottie/*.png +
// gallery/sources/media-lottie.json），并把该来源里无法出帧的候选写进
// gallery/coverage/candidates-lottie.json（当前 0 条：8/8 都能用固定版本播放器出真实帧）。
//
//   node gallery/tools/bake-lottie-media.mjs                               # 烘焙并写盘（可重复：同输入同字节，不写时间戳）
//   node gallery/tools/bake-lottie-media.mjs --check                       # 只读重烘焙，与磁盘产物逐字节/逐帧哈希比对；有差异退出 1
//   node gallery/tools/bake-lottie-media.mjs --checkout <dir> --out <worktree>
//   node gallery/tools/bake-lottie-media.mjs --only adrock,gatin           # 只烘焙指定 sourceId（调试用；--check 不接受）
//
// 数据来源（只读固定版本检出，缺省 <repo>/work/reference/lottie；--checkout 可指向共享 refs 父目录或项目目录，
// 也可用环境变量 LOTTIE_CHECKOUT）：
//   - <checkout>/build/player/lottie.js —— 固定版本播放器全文，内联进临时页面（经典 script，无网络请求）；
//   - <checkout>/demo/<id>/data.json      —— 6 条 demo 的动画 JSON；
//   - <checkout>/demo/<id>/data.js       —— banner/catrim 是自包含 bodymovin JS 导出（数据在 `P='...'` 字符串里），
//                                           grunt 是 `var animData = {...}`；按固定标记从原文提取动画 JSON
//                                           （与官方 demo 页播放的是同一份数据，参数不做二次抄写）；
//   - <checkout>/LICENSE.md               —— MIT 全文写进 media index。
//   核对 HEAD == PINNED_COMMIT（bede03d25d232826e0c9dca1733d542d8a7754fb）。
//
// 渲染：本机 headless Chrome（CHROME_PATH 可覆盖）+ CDP（--remote-debugging-port=0）。每条动画一个临时页面：
//   Page.setDocumentContent 注入「固定版本 build/player/lottie.js 原文 + 动画 JSON + 容器」，调用
//   lottie.loadAnimation({ renderer: "canvas", loop: true, autoplay: false, animationData })；等 DOMLoaded 后
//   用 anim.goToAndStop(sourceFrame, true) 按**完整源帧区间均匀取 20 个精确帧号**（isFrame=true，不受墙钟/掉帧影响），
//   每帧直接读 canvas.toDataURL("image/png")。帧宽 160px，高度按动画宽高比推导（≤240），背景透明；
//   10 fps × 20 帧 = 2.0 s 循环。页面内不访问网络（Network 域记录请求，任何 http(s) 请求都判失败），
//   出现 JS 异常/console.error 也判失败。
//   Node 侧解码逐帧 PNG，横向拼成 (160×frames) × height 的帧条（逐行 filter 0 + zlib deflate level 9，
//   全不透明且唯一色 ≤256 时用索引 PNG（color type 3），否则 RGBA PNG（color type 6）），不写 tEXt/tIME。
//   逐帧 sha256（原始 RGBA 前 16 位）写进 media index 的 frameHashes；--check 重新烘焙后逐字节比对 PNG 与
//   （LF 归一化的）JSON 以及 blocked 覆盖文件，不一致退出 1。
//   blocked 覆盖：8/8 候选都能出帧，所以 candidates-lottie.json 的 entries 为空数组（文件仍按契约生成，
//   供覆盖审计与测试使用）。
//
// 依赖：Node 内置模块 + Node 25 自带的 fetch/WebSocket；PNG 编解码复用
//   gallery/tools/bake-canvas-confetti.mjs 导出的纯函数（decodePng/encodeStripPng/...）。
// 许可：烘焙的是 lottie-web（MIT, Copyright (c) 2015 Bodymovin）官方 demo 动画的预渲染帧；播放器与动画数据
//   不复制进本仓库，只提交预渲染帧 + 许可全文/署名。
// 可重复性：goToAndStop 精确帧号 + 固定 Chrome 启动参数 + 固定 zlib 参数，且不写时间戳；同一机器/同一 Chrome
//   版本下重复烘焙字节一致（--check 验证）。跨 Chrome/OS 因 canvas 文本/矢量光栅化差异，帧像素可能不同
//   （--check 会如实失败），这是浏览器烘焙类资产的已知边界。

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { decodePng, encodeStripPng, expectedIndexJson, extractStripFrames, hashRgbaFrames, normalizeLf, sha256Hex } from "./bake-canvas-confetti.mjs";

// ---- 固定版本与产物口径 ---------------------------------------------------

export const PROJECT_ID = "lottie";
export const REPO = "https://github.com/airbnb/lottie-web";
export const PINNED_COMMIT = "bede03d25d232826e0c9dca1733d542d8a7754fb";
export const LICENSE_ID = "MIT";
export const LICENSE_HOLDER = "Bodymovin";

export const MEDIA_DIR = "gallery/media/lottie";
export const INDEX_FILE = "gallery/sources/media-lottie.json";
export const BLOCKED_FILE = "gallery/coverage/candidates-lottie.json";
export const BAKER_REL = "gallery/tools/bake-lottie-media.mjs";
export const BAKER_CMD = "node gallery/tools/bake-lottie-media.mjs";
export const FETCH_CMD = "node tools/fetch-references.mjs --only lottie --pinned --out work/reference";
export const CHECKOUT_ENV = "LOTTIE_CHECKOUT";

/** 帧宽 160px（≤200 上限）；高度按动画宽高比推导，限制在 [24,240]。 */
export const FRAME_WIDTH = 160;
export const MIN_FRAME_HEIGHT = 24;
export const MAX_FRAME_HEIGHT = 240;
/** 10 fps × 20 帧 = 2.0 s 循环；上限 48 帧。 */
export const FPS = 10;
export const FRAMES = 20;
export const MAX_FRAMES = 48;
/** 确定性 PRNG 种子（mulberry32；在播放器加载之前固定 Math.random，消除文本动画随机化/内部 id 的差异）。 */
export const SEED = 0x5eed2026;
/** 本来源帧条预算 1 MiB（两个来源合计 ≤5 MiB，另一来源 SPE 预算 4 MiB）。 */
export const BUDGET_BYTES = 1 * 1024 * 1024;

export const CATALOG_FILE = "catalog/references.json";
export const MODULE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const PLAYER_PATH = "build/player/lottie.js";
export const LICENSE_PATH = "LICENSE.md";
export const REQUIRED_RUNTIME_FILES = Object.freeze([PLAYER_PATH, LICENSE_PATH]);

/**
 * 8 个官方 demo → 动画数据来源。catalog 顺序即 assets 顺序。
 * kind:
 *   - "json"        —— demo/<id>/data.json（直接 JSON.parse）；
 *   - "embedded-js" —— demo/<id>/data.js 里 `;var E=true,P='<json>'` 字符串（banner/catrim 的 bodymovin 自包含导出）；
 *   - "animdata-js" —— demo/<id>/data.js 里 `var animData = {...}`（grunt）。
 * demoPage 只用于记录官方 demo 页路径（页面字节不在烘焙时执行；数据来源以 data 文件为准）。
 */
export const ASSETS = Object.freeze([
  { sourceId: "adrock", kind: "json", dataPath: "demo/adrock/data.json", demoPage: "demo/adrock/index.html" },
  { sourceId: "banner", kind: "embedded-js", dataPath: "demo/banner/data.js", demoPage: "demo/banner/index.html", marker: ";var E=true,P=" },
  { sourceId: "bodymovin", kind: "json", dataPath: "demo/bodymovin/data.json", demoPage: "demo/bodymovin/index.html" },
  { sourceId: "catrim", kind: "embedded-js", dataPath: "demo/catrim/data.js", demoPage: "demo/catrim/index.html", marker: ";var E=true,P=" },
  { sourceId: "gatin", kind: "json", dataPath: "demo/gatin/data.json", demoPage: "demo/gatin/index.html" },
  { sourceId: "grunt", kind: "animdata-js", dataPath: "demo/grunt/data.js", demoPage: "demo/grunt/index.html", marker: "var animData = " },
  { sourceId: "happy2016", kind: "json", dataPath: "demo/happy2016/data.json", demoPage: "demo/happy2016/index.html" },
  { sourceId: "navidad", kind: "json", dataPath: "demo/navidad/data.json", demoPage: "demo/navidad/index.html" },
]);

const ATTRIBUTION =
  "lottie-web © 2015 Bodymovin（https://github.com/airbnb/lottie-web），MIT License。" +
  "帧条由 gallery/tools/bake-lottie-media.mjs 在 headless Chrome 中加载固定版本 build/player/lottie.js（canvas renderer），" +
  "以 anim.goToAndStop(sourceFrame, true) 按固定源帧号精确取样官方 demo 动画：adrock/bodymovin/gatin/happy2016/navidad 来自 " +
  "demo/<id>/data.json，banner/catrim 从 demo/<id>/data.js 内嵌的 `P='...'` 动画 JSON 提取，grunt 从 demo/<id>/data.js 的 " +
  "`var animData = {...}` 提取（与官方 demo 页播放的是同一份数据）。每条动画在完整源帧区间内均匀取 20 帧，打包成 10 fps " +
  "循环播放；加载播放器前把 Math.random 固定为 mulberry32 种子，保证文本动画随机化/内部 id 可复现。" +
  "播放器与动画数据只在烘焙时读取，不复制、不重新分发进本仓库，仓库内只提交预渲染帧与许可全文/署名。";

// ---- 固定版本检出 ---------------------------------------------------------

function checkoutCandidates({ root, checkoutDir } = {}) {
  const list = [];
  const push = (dir) => {
    if (!dir) return;
    const abs = resolve(dir);
    if (!list.includes(abs)) list.push(abs);
  };
  const addProjectDir = (dir) => {
    if (!dir) return;
    push(dir);
    push(join(dir, PROJECT_ID)); // 允许传共享 refs 父目录
  };
  addProjectDir(checkoutDir);
  addProjectDir(process.env[CHECKOUT_ENV]);
  push(join(root || MODULE_ROOT, "work", "reference", PROJECT_ID));
  // 本机任务布局：worktree 与主检出同级，共享只读检出在主检出的 work/reference 下。
  push(join(root || MODULE_ROOT, "..", "code-fx", "work", "reference", PROJECT_ID));
  return list;
}

function gitHead(dir) {
  try {
    return execFileSync("git", ["-c", `safe.directory=${dir}`, "-C", dir, "rev-parse", "HEAD"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
    }).trim();
  } catch (err) {
    throw new Error(`${PROJECT_ID}: 无法读取 ${dir} 的 git HEAD（需要固定版本 git 检出）：${String((err && err.message) || err).split("\n")[0]}`);
  }
}

/**
 * 定位并核对固定版本检出：HEAD 必须等于 PINNED_COMMIT，播放器/LICENSE/8 条 demo 数据必须存在。只读，不写 checkout。
 * 返回 { dir, commit, files: { relativePath: absolutePath } }。
 */
export function verifyCheckout({ root = MODULE_ROOT, checkoutDir } = {}) {
  const requiredFiles = [...REQUIRED_RUNTIME_FILES, ...ASSETS.flatMap((asset) => [asset.dataPath, asset.demoPage])];
  const candidates = checkoutCandidates({ root, checkoutDir });
  const dir = candidates.find((candidate) => requiredFiles.every((file) => existsSync(join(candidate, file))));
  if (!dir) {
    throw new Error(
      `${PROJECT_ID}: 找不到固定版本检出（已找：${candidates.join(", ")}）。\n` +
        `  准备：${FETCH_CMD}\n` +
        `  或指定共享只读检出：${BAKER_CMD} --checkout "<共享 refs 父目录或 lottie 目录>"`
    );
  }
  const commit = gitHead(dir);
  if (commit !== PINNED_COMMIT) {
    throw new Error(
      `${PROJECT_ID}: ${dir} 的 HEAD 是 ${commit}，期望固定版本 ${PINNED_COMMIT}。\n` +
        `  修复：${FETCH_CMD}（或 --checkout 指向正确的共享只读检出）`
    );
  }
  const files = {};
  for (const relativePath of requiredFiles) files[relativePath] = join(dir, relativePath);
  return { dir, commit, files };
}

// ---- 参考目录（catalog）对齐 ---------------------------------------------

/** 读取 catalog/references.json 里 lottie 的 8 条 demo，核对 sourcePath/顺序与 ASSETS 一致。 */
export function readCatalogEffects({ root = MODULE_ROOT } = {}) {
  const file = join(root, CATALOG_FILE);
  const catalog = JSON.parse(readFileSync(file, "utf8"));
  const project = (catalog.projects || []).find((p) => p.id === PROJECT_ID);
  if (!project) throw new Error(`${PROJECT_ID}: ${CATALOG_FILE} 缺少该项目`);
  if (project.commit !== PINNED_COMMIT) throw new Error(`${PROJECT_ID}: catalog commit ${project.commit} 与固定版本 ${PINNED_COMMIT} 不一致`);
  const effects = Array.isArray(project.effects) ? project.effects : [];
  const byId = new Map(effects.map((effect) => [effect.id, effect]));
  const expected = ASSETS.map((asset) => asset.sourceId);
  const missing = expected.filter((id) => !byId.has(id));
  const extra = effects.map((effect) => effect.id).filter((id) => !expected.includes(id));
  if (missing.length || extra.length || effects.length !== expected.length) {
    throw new Error(
      `${PROJECT_ID}: catalog 条目与 ASSETS 不一致（catalog ${effects.length} 条；缺 ${missing.join(",") || "无"}；多 ${extra.join(",") || "无"}）`
    );
  }
  for (const asset of ASSETS) {
    const effect = byId.get(asset.sourceId);
    if (effect.sourcePath !== asset.dataPath) {
      throw new Error(`${PROJECT_ID}:${asset.sourceId}: catalog sourcePath ${effect.sourcePath} 与动画数据 ${asset.dataPath} 不一致`);
    }
  }
  return { project, effects, byId, candidateIds: expected };
}

// ---- 从固定版本提取动画 JSON ---------------------------------------------

/** 解码 JS 单/双引号字符串字面量（从 startIndex 的引号开始），返回 { value, end }。 */
function readJsStringLiteral(source, startIndex) {
  const quote = source[startIndex];
  if (quote !== "'" && quote !== '"') throw new Error(`readJsStringLiteral: 起点 ${startIndex} 不是引号`);
  let i = startIndex + 1;
  let out = "";
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      const next = source[i + 1];
      if (next === "n") out += "\n";
      else if (next === "t") out += "\t";
      else if (next === "r") out += "\r";
      else if (next === "b") out += "\b";
      else if (next === "f") out += "\f";
      else if (next === "u") {
        out += String.fromCharCode(parseInt(source.slice(i + 2, i + 6), 16));
        i += 4;
      } else if (next === "\n") {
        /* 行续接：忽略 */
      } else out += next;
      i += 2;
      continue;
    }
    if (ch === quote) return { value: out, end: i };
    out += ch;
    i++;
  }
  throw new Error("readJsStringLiteral: 未闭合的字符串字面量");
}

/** 从 openIndex（必须是 '{'）开始找配对的 '}'（跳过字符串/注释），返回结束下标（含）。 */
function findBalancedObject(source, openIndex) {
  if (source[openIndex] !== "{") throw new Error("findBalancedObject: 期望 '{'");
  let depth = 0;
  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      i = readJsStringLiteral(source, i).end;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      const nl = source.indexOf("\n", i + 2);
      if (nl < 0) throw new Error("findBalancedObject: 未闭合的行注释");
      i = nl;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const close = source.indexOf("*/", i + 2);
      if (close < 0) throw new Error("findBalancedObject: 未闭合的块注释");
      i = close + 1;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  throw new Error("findBalancedObject: 括号不平衡");
}

/**
 * 从固定版本 checkout 读取并解析一条 demo 的动画 JSON。
 * 返回 { data, sourceBytes, sourceSha256, extraction }；extraction 记录数据来源类型/路径/标记，
 * 便于测试核对动画元数据与固定版本数据一致（不是二次抄写）。
 */
export function extractAnimationData({ checkout, asset }) {
  const sourceFile = join(checkout.dir, asset.dataPath);
  if (!existsSync(sourceFile)) throw new Error(`${PROJECT_ID}:${asset.sourceId}: 缺少 ${asset.dataPath}`);
  const sourceBytes = readFileSync(sourceFile);
  const sourceSha256 = sha256Hex(sourceBytes);
  const text = normalizeLf(sourceBytes.toString("utf8"));
  let data;
  let extraction;
  if (asset.kind === "json") {
    data = JSON.parse(text);
    extraction = { kind: "json", path: asset.dataPath };
  } else if (asset.kind === "embedded-js") {
    const markerIndex = text.indexOf(asset.marker);
    if (markerIndex < 0) throw new Error(`${PROJECT_ID}:${asset.sourceId}: ${asset.dataPath} 里找不到标记 ${JSON.stringify(asset.marker)}`);
    const quoteIndex = markerIndex + asset.marker.length;
    const { value } = readJsStringLiteral(text, quoteIndex);
    data = JSON.parse(value);
    extraction = {
      kind: "embedded-json-in-js",
      path: asset.dataPath,
      marker: asset.marker,
      embeddedJsonChars: value.length,
    };
  } else if (asset.kind === "animdata-js") {
    const markerIndex = text.indexOf(asset.marker);
    if (markerIndex < 0) throw new Error(`${PROJECT_ID}:${asset.sourceId}: ${asset.dataPath} 里找不到标记 ${JSON.stringify(asset.marker)}`);
    const openIndex = text.indexOf("{", markerIndex + asset.marker.length);
    if (openIndex < 0) throw new Error(`${PROJECT_ID}:${asset.sourceId}: ${asset.dataPath} 里找不到动画对象`);
    const closeIndex = findBalancedObject(text, openIndex);
    data = JSON.parse(text.slice(openIndex, closeIndex + 1));
    extraction = { kind: "animdata-js-object", path: asset.dataPath, marker: asset.marker, name: "animData" };
  } else {
    throw new Error(`${PROJECT_ID}:${asset.sourceId}: 未知数据来源 ${asset.kind}`);
  }
  for (const [key, type] of [
    ["w", "number"],
    ["h", "number"],
    ["fr", "number"],
    ["ip", "number"],
    ["op", "number"],
  ]) {
    if (typeof data[key] !== type || !Number.isFinite(data[key])) throw new Error(`${PROJECT_ID}:${asset.sourceId}: 动画 JSON 缺少合法的 ${key}`);
  }
  if (!Array.isArray(data.layers) || !data.layers.length) throw new Error(`${PROJECT_ID}:${asset.sourceId}: 动画 JSON 缺少 layers`);
  return { data, sourceBytes, sourceSha256, extraction };
}

/** 按动画宽高比推导帧高（宽固定 160，帧高限制在 [24,240]）。 */
export function frameSizeFor(data) {
  const height = Math.min(MAX_FRAME_HEIGHT, Math.max(MIN_FRAME_HEIGHT, Math.round((FRAME_WIDTH * data.h) / data.w)));
  return [FRAME_WIDTH, height];
}

/** 采样源帧号：在 [ip, op-1] 上均匀取 FRAMES 个整数帧号（首尾都取到）。 */
export function sampleSourceFramesFor(data, frames = FRAMES) {
  const total = data.op - data.ip;
  if (!(total > 0)) throw new Error(`${PROJECT_ID}: 动画源帧区间非法 ip=${data.ip} op=${data.op}`);
  return Array.from({ length: frames }, (_, i) => data.ip + Math.round((i * (total - 1)) / (frames - 1)));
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
  throw new Error(
    `${PROJECT_ID}: 找不到 headless Chrome。请安装 Chrome，或用 CHROME_PATH 指定可执行文件路径（默认尝试 "${CHROME_CANDIDATES[1] || CHROME_CANDIDATES[0]}"）。`
  );
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

/** 最小 CDP 客户端（Node 25 内置 WebSocket），支持事件回调。 */
class CdpClient {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
    this.onEvent = () => {};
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
      if (message.id) {
        if (!this.pending.has(message.id)) return;
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message || "CDP error"));
        else pending.resolve(message.result);
        return;
      }
      try {
        this.onEvent(message);
      } catch {
        /* 事件处理失败不影响主体流程 */
      }
    });
    this.ws.addEventListener("close", () => {
      this.closed = true;
      for (const pending of this.pending.values()) pending.reject(new Error("CDP 连接已关闭"));
      this.pending.clear();
    });
  }

  async send(method, params = {}, timeoutMs = 180000) {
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

  async evaluateJson(expression, timeoutMs = 180000) {
    // 允许传入带结尾分号的 IIFE/表达式：去掉尾部分号后再包 JSON.stringify(...)，得到可求值的表达式。
    const expr = String(expression).trim().replace(/;+\s*$/, "");
    const result = await this.send("Runtime.evaluate", { expression: `JSON.stringify(${expr})`, returnByValue: true, awaitPromise: false }, timeoutMs);
    if (result.exceptionDetails) {
      const details = result.exceptionDetails;
      const description = details.exception && (details.exception.description || details.exception.value);
      throw new Error(`页面求值异常：${description || details.text || JSON.stringify(details)}（表达式：${String(expression).slice(0, 120)}…）`);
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
  const profileDir = mkdtempSync(join(tmpdir(), "code-fx-lottie-"));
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
    "--window-size=480,360",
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
          try {
            const first = readFileSync(portFile, "utf8").trim().split(/\r?\n/)[0];
            if (first) return resolvePort(Number(first));
          } catch {
            /* Chrome 正在写 DevToolsActivePort，下一轮再读 */
          }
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

// ---- 临时页面 / 抓帧 ------------------------------------------------------

/**
 * 生成单条动画的临时页面：内联固定版本播放器 + 动画 JSON + 容器，loadAnimation(canvas renderer)。
 * 页面在 document 内自包含（无任何网络请求），只等待 DOMLoaded 事件。
 * 在加载播放器之前把 Math.random 固定为 mulberry32(SEED)：lottie 内部会用它做元素 id、文本动画随机化等，
 * 不固定的话 banner 这类带文本动画的 demo 每次进程渲染的同一帧会有 1px 级差异，--check 无法逐字节复现。
 */
export function buildAnimationPage({ librarySource, animationData, width, height }) {
  if (librarySource.includes("</script")) throw new Error(`${PROJECT_ID}: build/player/lottie.js 含 "</script"，无法内联`);
  const json = JSON.stringify(animationData);
  if (json.includes("</script")) throw new Error(`${PROJECT_ID}: 动画 JSON 含 "</script"，无法内联`);
  const seedPrelude = `(function () {
  "use strict";
  var state = ${SEED >>> 0};
  Math.random = function () {
    state = (state + 0x6D2B79F5) | 0;
    var t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>lottie bake</title>
<style>
html, body { margin: 0; padding: 0; background: transparent; overflow: hidden; }
#stage { position: absolute; left: 0; top: 0; width: ${width}px; height: ${height}px; }
</style>
</head>
<body>
<div id="stage"></div>
<script>
${seedPrelude}
</script>
<script>
${librarySource}
</script>
<script>
(function () {
  "use strict";
  window.__lottieReady = false;
  window.__lottieError = null;
  try {
    window.__anim = lottie.loadAnimation({
      container: document.getElementById("stage"),
      renderer: "canvas",
      loop: true,
      autoplay: false,
      animationData: ${json}
    });
    window.__anim.addEventListener("DOMLoaded", function () { window.__lottieReady = true; });
    window.__anim.addEventListener("error", function (event) { window.__lottieError = "lottie error: " + JSON.stringify(event); });
  } catch (err) {
    window.__lottieError = String((err && err.stack) || err);
  }
})();
</script>
</body>
</html>`;
}

/** 页面内逐帧抓图脚本：goToAndStop(frame, true) → canvas.toDataURL。返回逐帧 data URL 与动画元数据。 */
export function captureScript({ sourceFrames }) {
  return `(function () {
  "use strict";
  var canvas = document.querySelector("#stage canvas");
  if (!canvas) return { error: "lottie 没有创建 canvas", stage: document.getElementById("stage").innerHTML.slice(0, 300) };
  if (canvas.tagName !== "CANVAS") return { error: "渲染目标不是 canvas" };
  var anim = window.__anim;
  if (!anim) return { error: "window.__anim 不存在" };
  var frames = [];
  var indices = ${JSON.stringify(sourceFrames)};
  for (var i = 0; i < indices.length; i++) {
    anim.goToAndStop(indices[i], true);
    frames.push(canvas.toDataURL("image/png"));
  }
  return {
    frames: frames,
    indices: indices,
    canvas: { width: canvas.width, height: canvas.height },
    animation: {
      totalFrames: anim.totalFrames,
      frameRate: anim.frameRate,
      firstFrame: anim.firstFrame,
      totalTime: anim.getDuration(true),
      isLoaded: anim.isLoaded
    }
  };
})();`;
}

/** 逐帧内容统计：众数颜色之外的像素数（全透明背景不算内容）。 */
export function frameContentPixels(rgba) {
  const counts = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    const key = rgba[i + 3] > 0 ? (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2] : -1;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let dominant = 0;
  for (const count of counts.values()) if (count > dominant) dominant = count;
  return { content: rgba.length / 4 - dominant, colors: counts.size, visible: [...counts.entries()].filter(([key]) => key >= 0).reduce((sum, [, n]) => sum + n, 0) };
}

/** 逐条动画自检：至少 2 帧有内容、帧哈希至少 2 种、首/中/末帧有内容。 */
function assertRealAnimation({ sourceId, frames, frameHashes }) {
  const contents = frames.map(frameContentPixels);
  const nonEmpty = contents.filter((item) => item.content > 100).length;
  const distinct = new Set(frameHashes).size;
  const picks = [0, frames.length >> 1, frames.length - 1];
  const emptyPicks = picks.filter((index) => contents[index].content <= 100);
  if (nonEmpty < 2) throw new Error(`${PROJECT_ID}:${sourceId}: 只有 ${nonEmpty}/${frames.length} 帧有内容`);
  if (distinct < 2) throw new Error(`${PROJECT_ID}:${sourceId}: 只有 ${distinct} 种不同帧`);
  if (emptyPicks.length) throw new Error(`${PROJECT_ID}:${sourceId}: 首/中/末帧里有 ${emptyPicks.length} 帧是空的（索引 ${emptyPicks.join(",")}）`);
  return { nonEmpty, distinct, minContent: Math.min(...contents.map((item) => item.content)), maxContent: Math.max(...contents.map((item) => item.content)) };
}

// ---- blocked 覆盖文件 -----------------------------------------------------

/** 生成本来源的 blocked 覆盖文件：8/8 候选出帧成功，entries 为空数组（契约仍完整）。 */
export function buildBlockedFile() {
  return {
    projectId: PROJECT_ID,
    generator: BAKER_REL,
    scope: "candidates.json 中 lottie 8 条候选 UID",
    candidateUids: ASSETS.map((asset) => `${PROJECT_ID}:${asset.sourceId}`),
    entries: [],
    summary: {
      catalogEffects: ASSETS.length,
      candidates: ASSETS.length,
      candidateOfflineMedia: ASSETS.length,
      candidateBlocked: 0,
      catalogBlockedNotInCandidates: 0,
      blockedUids: [],
    },
  };
}

// ---- 烘焙主流程 -----------------------------------------------------------

/**
 * 烘焙全部 8 条 lottie 帧条 + media index + blocked 覆盖文件。
 * @param {{root?:string, checkoutDir?:string, outDir?:string, write?:boolean, only?:string[], log?:(msg:string)=>void}} options
 */
export async function bakeLottieMedia({ root = MODULE_ROOT, checkoutDir, outDir, write = true, only, log = () => {} } = {}) {
  const checkout = verifyCheckout({ root, checkoutDir });
  const { project, effects, byId, candidateIds } = readCatalogEffects({ root });
  const licenseText = normalizeLf(readFileSync(join(checkout.dir, LICENSE_PATH), "utf8"));
  if (!licenseText.includes("The MIT License (MIT)")) throw new Error(`${PROJECT_ID}: LICENSE.md 缺少 MIT 标题`);
  if (!licenseText.includes("Copyright (c) 2015 Bodymovin")) throw new Error(`${PROJECT_ID}: LICENSE.md 缺少 Bodymovin 版权行`);
  if (!licenseText.includes("Permission is hereby granted, free of charge")) throw new Error(`${PROJECT_ID}: LICENSE.md 不像 MIT 许可文本`);

  const selected = only && only.length ? ASSETS.filter((asset) => only.includes(asset.sourceId)) : ASSETS;
  if (only && only.length && !selected.length) throw new Error(`${PROJECT_ID}: --only 没有匹配任何 sourceId（${only.join(",")}）`);

  const targetRoot = resolve(outDir || root);
  const mediaDir = join(targetRoot, MEDIA_DIR);
  const indexPath = join(targetRoot, INDEX_FILE);
  const blockedPath = join(targetRoot, BLOCKED_FILE);

  const librarySource = readFileSync(join(checkout.dir, PLAYER_PATH), "utf8");
  const precomputed = new Map();
  for (const asset of selected) precomputed.set(asset.sourceId, extractAnimationData({ checkout, asset }));

  const browser = await launchChrome();
  const pageState = {
    exceptions: [],
    consoleErrors: [],
    requests: [],
    reset() {
      this.exceptions = [];
      this.consoleErrors = [];
      this.requests = [];
    },
    consumeError(assetId) {
      const problems = [];
      if (this.exceptions.length) problems.push(this.exceptions.join(" | "));
      if (this.consoleErrors.length) problems.push(`console.error: ${this.consoleErrors.join(" | ")}`);
      if (this.requests.length) problems.push(`意外网络请求: ${this.requests.join(", ")}`);
      for (const problem of problems) log(`  [${assetId}] ${problem}`);
      return problems.length ? problems.join("; ") : null;
    },
  };
  browser.cdp.onEvent = (message) => {
    if (message.method === "Runtime.exceptionThrown") {
      const details = message.params.exceptionDetails || {};
      pageState.exceptions.push(details.exception && details.exception.description ? details.exception.description : details.text || "exception");
      return;
    }
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      pageState.consoleErrors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? arg.type).join(" "));
      return;
    }
    if (message.method === "Network.requestWillBeSent") {
      const url = message.params.request.url;
      if (!url.startsWith("data:") && url !== "about:blank") pageState.requests.push(url);
    }
  };

  const assets = [];
  const pngs = new Map();
  let totalBytes = 0;
  let userAgent = null;
  try {
    await browser.cdp.send("Network.enable");
    userAgent = await browser.cdp.evaluateJson("({ ua: navigator.userAgent, dpr: window.devicePixelRatio, reducedMotion: matchMedia('(prefers-reduced-motion)').matches })")
      .then((info) => info.ua)
      .catch(() => null);

    let index = 0;
    for (const asset of selected) {
      index++;
      const catalogEffect = byId.get(asset.sourceId);
      const { data, sourceSha256, extraction } = precomputed.get(asset.sourceId);
      const [width, height] = frameSizeFor(data);
      const sourceFrames = sampleSourceFramesFor(data);
      const totalSourceFrames = data.op - data.ip;
      log(
        `[${index}/${selected.length}] ${asset.sourceId} ← ${asset.dataPath} · ${width}×${height} · ${FRAMES}f @${FPS}fps · ` +
          `源 ${data.w}×${data.h}@${data.fr}fps frames ${data.ip}..${data.op - 1}（${totalSourceFrames} 帧，采样 ${sourceFrames[0]}..${sourceFrames[sourceFrames.length - 1]}）`
      );
      pageState.reset();
      const page = buildAnimationPage({ librarySource, animationData: data, width, height });
      await browser.cdp.send("Page.navigate", { url: "about:blank" });
      await sleep(50);
      const frameTree = await browser.cdp.send("Page.getFrameTree");
      await browser.cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await browser.cdp.send("Page.setDocumentContent", { frameId: frameTree.frameTree.frame.id, html: page });
      let ready = null;
      const deadline = Date.now() + 60000;
      while (Date.now() < deadline) {
        try {
          ready = await browser.cdp.evaluateJson("({ ready: !!window.__lottieReady, error: window.__lottieError || null })", 15000);
        } catch {
          ready = null;
        }
        if (ready && ready.error) throw new Error(`${asset.sourceId}: 页面内报错：${ready.error}`);
        if (ready && ready.ready) break;
        await sleep(25);
      }
      if (!ready || !ready.ready) throw new Error(`${asset.sourceId}: 页面在 60s 内没有触发 DOMLoaded`);
      const payload = await browser.cdp.evaluateJson(captureScript({ sourceFrames }), 180000);
      if (payload.error) throw new Error(`${asset.sourceId}: 抓帧失败：${payload.error}`);
      if (!Array.isArray(payload.frames) || payload.frames.length !== FRAMES) {
        throw new Error(`${asset.sourceId}: 只产出 ${payload.frames && payload.frames.length} 帧，期望 ${FRAMES}`);
      }
      if (payload.canvas.width !== width || payload.canvas.height !== height) {
        throw new Error(`${asset.sourceId}: 渲染 canvas ${payload.canvas.width}×${payload.canvas.height}，期望 ${width}×${height}`);
      }
      if (payload.animation.frameRate !== data.fr || payload.animation.firstFrame !== data.ip) {
        throw new Error(
          `${asset.sourceId}: 播放器元数据 frameRate=${payload.animation.frameRate} firstFrame=${payload.animation.firstFrame} 与数据 ${data.fr}/${data.ip} 不一致`
        );
      }
      const frames = payload.frames.map((dataUrl, frameIndex) => {
        const comma = dataUrl.indexOf(",");
        if (comma < 0 || !dataUrl.startsWith("data:image/png;base64,")) throw new Error(`${asset.sourceId}: 第 ${frameIndex} 帧不是 PNG data URL`);
        const decoded = decodePng(Buffer.from(dataUrl.slice(comma + 1), "base64"));
        if (decoded.width !== width || decoded.height !== height) throw new Error(`${asset.sourceId}: 第 ${frameIndex} 帧尺寸 ${decoded.width}×${decoded.height}`);
        return decoded.rgba;
      });
      const error = pageState.consumeError(asset.sourceId);
      if (error) throw new Error(`${asset.sourceId}: ${error}`);
      const encoded = encodeStripPng(width, height, frames);
      const frameHashes = hashRgbaFrames(frames);
      const metrics = assertRealAnimation({ sourceId: asset.sourceId, frames, frameHashes });
      const relativeFile = `${MEDIA_DIR}/${asset.sourceId}.png`;
      pngs.set(asset.sourceId, encoded.buffer);
      totalBytes += encoded.buffer.length;
      assets.push({
        uid: `${PROJECT_ID}:${asset.sourceId}`,
        sourceId: asset.sourceId,
        name: catalogEffect.name,
        sourcePath: asset.dataPath,
        sourceSha256,
        file: relativeFile,
        width,
        height,
        frames: frames.length,
        fps: FPS,
        duration: frames.length / FPS,
        loop: true,
        bytes: encoded.buffer.length,
        colorType: encoded.colorType,
        frameHashes,
        animation: {
          width: data.w,
          height: data.h,
          frameRate: data.fr,
          inPoint: data.ip,
          outPoint: data.op,
          sourceFrames: totalSourceFrames,
        },
        sourceFrames,
        capture: {
          dataPath: asset.dataPath,
          demoPagePath: asset.demoPage,
          pageUrl: catalogEffect.previewUrl || null,
          sourceUrl: catalogEffect.sourceUrl || null,
          renderer: "canvas",
          playerPath: PLAYER_PATH,
          extraction,
          frameSize: [width, height],
          goToAndStop: "anim.goToAndStop(sourceFrame, true)",
          sampleSourceFrames: sourceFrames,
          sampleNote: `在源帧区间 ${data.ip}..${data.op - 1} 上均匀取 ${sourceFrames.length} 帧，按 ${FPS} fps 循环播放`,
          animationDurationMs: Math.round((totalSourceFrames / data.fr) * 1000),
          consoleErrors: 0,
          networkRequests: 0,
        },
      });
      log(
        `      ${String(frames.length).padStart(2)}f · ${(encoded.buffer.length / 1024).toFixed(1)} KB · colorType ${encoded.colorType} · ` +
          `有内容帧 ${metrics.nonEmpty}/${frames.length} · 不同帧 ${metrics.distinct} · ${width}×${height}`
      );
    }
  } finally {
    await browser.close();
  }

  if (totalBytes > BUDGET_BYTES) {
    throw new Error(
      `${PROJECT_ID}: 帧条合计 ${totalBytes} 字节，超过预算 ${BUDGET_BYTES}（1 MiB）。可减少 FRAMES 或 FRAME_WIDTH 后重跑 ${BAKER_CMD}`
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
    },
    generator: BAKER_REL,
    generation: {
      fps: FPS,
      maxFrames: MAX_FRAMES,
      width: FRAME_WIDTH,
      height: `${MIN_FRAME_HEIGHT}..${MAX_FRAME_HEIGHT}（按动画宽高比推导，见每个 asset 的 width/height）`,
      seed: SEED,
      method: "headless Chrome + fixed build/player/lottie.js (canvas renderer) + goToAndStop(frame, true)",
      playerPath: PLAYER_PATH,
      sampling: "20 evenly spaced source frames across [ip, op-1], then looped at 10 fps",
      randomness: "Math.random replaced by mulberry32 with fixed seed before the player loads (text-animator randomization is reproducible)",
      network: "no network requests; animation data and player are inlined into a local document",
    },
    coverage: {
      catalogEffects: effects.length,
      candidates: ASSETS.length,
      offlineMedia: assets.length,
      blocked: 0,
    },
    assets,
  };
  const blockedFile = buildBlockedFile();
  if (index.project.commit !== PINNED_COMMIT) throw new Error(`${PROJECT_ID}: commit 与固定版本不一致`);
  if (project.id !== PROJECT_ID) throw new Error(`${PROJECT_ID}: catalog 项目 id 不一致`);
  if (userAgent && !/HeadlessChrome/.test(userAgent)) log(`[bake-lottie-media] 注意：UA 不含 HeadlessChrome：${userAgent}`);
  const covered = new Set(assets.map((asset) => asset.uid));
  if (!only || !only.length) {
    for (const uid of candidateIds.map((id) => `${PROJECT_ID}:${id}`)) {
      if (!covered.has(uid)) throw new Error(`${PROJECT_ID}: 候选 UID ${uid} 没有产出媒体`);
    }
  }

  if (write) {
    mkdirSync(mediaDir, { recursive: true });
    for (const asset of assets) writeFileSync(join(targetRoot, asset.file), pngs.get(asset.sourceId));
    mkdirSync(dirname(indexPath), { recursive: true });
    writeFileSync(indexPath, expectedIndexJson(index));
    mkdirSync(dirname(blockedPath), { recursive: true });
    writeFileSync(blockedPath, expectedIndexJson(blockedFile));
  }
  return { index, blockedFile, pngs, totalBytes, checkout, mediaDir, indexPath, blockedPath, root: targetRoot, userAgent, chromePath: browser.chromePath };
}

// ---- CLI ------------------------------------------------------------------

function parseArgs(argv) {
  const opts = { check: false, checkoutDir: undefined, outDir: undefined, only: undefined, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--check") opts.check = true;
    else if (arg === "--checkout" || arg === "--out") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error(`${arg} 需要一个目录参数`);
      if (arg === "--checkout") opts.checkoutDir = value;
      else opts.outDir = value;
    } else if (arg === "--only") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error("--only 需要一个逗号分隔的 sourceId 列表");
      opts.only = value.split(",").map((item) => item.trim()).filter(Boolean);
    } else if (arg === "--help" || arg === "-h") opts.help = true;
    else throw new Error(`未知参数：${arg}（可用：--check --checkout <dir> --out <worktree> --only <ids>）`);
  }
  return opts;
}

/** 只读重烘焙并与磁盘产物逐字节比对；有漂移打印并返回 drift 数。 */
function checkAgainstDisk({ baked, targetRoot }) {
  let drift = 0;
  for (const asset of baked.index.assets) {
    const file = join(targetRoot, asset.file);
    if (!existsSync(file)) {
      console.error(`[bake-lottie-media] MISSING ${file}`);
      drift++;
      continue;
    }
    const onDisk = readFileSync(file);
    if (!onDisk.equals(baked.pngs.get(asset.sourceId))) {
      console.error(`[bake-lottie-media] DIFF ${file}`);
      drift++;
      continue;
    }
    // 磁盘约定复核：尺寸 = frames×width × height、字节数、colorType、逐帧重算 frameHashes。
    try {
      if (onDisk.length !== asset.bytes) throw new Error(`字节 ${onDisk.length} != index.bytes ${asset.bytes}`);
      const info = decodePng(onDisk);
      if (info.width !== asset.frames * asset.width || info.height !== asset.height) {
        throw new Error(`PNG 尺寸 ${info.width}×${info.height} != frames×width ${asset.frames * asset.width}×${asset.height}`);
      }
      if (info.colorType !== asset.colorType) throw new Error(`PNG colorType ${info.colorType} != index ${asset.colorType}`);
      const frames = extractStripFrames(info.rgba, asset.width, asset.height, asset.frames);
      const recomputed = hashRgbaFrames(frames);
      if (JSON.stringify(recomputed) !== JSON.stringify(asset.frameHashes)) throw new Error("frameHashes 与 PNG 解码内容不一致");
    } catch (err) {
      console.error(`[bake-lottie-media] INVALID ${file}：${(err && err.message) || err}`);
      drift++;
    }
  }
  for (const [file, expected] of [
    [baked.indexPath, expectedIndexJson(baked.index)],
    [baked.blockedPath, expectedIndexJson(baked.blockedFile)],
  ]) {
    if (!existsSync(file)) {
      console.error(`[bake-lottie-media] MISSING ${file}`);
      drift++;
    } else if (normalizeLf(readFileSync(file, "utf8")) !== expected) {
      console.error(`[bake-lottie-media] DIFF ${file}（JSON 内容漂移；换行按 LF 契约归一化后仍不一致）`);
      drift++;
    }
  }
  return drift;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[bake-lottie-media] ${err.message}`);
    process.exit(2);
  }
  if (opts.help) {
    console.log(`用法：${BAKER_CMD} [--check] [--checkout <共享 refs 父目录或 lottie 目录>] [--out <worktree>] [--only <ids>]`);
    return;
  }
  if (opts.check && opts.only) {
    console.error("[bake-lottie-media] --check 与 --only 不能同时使用");
    process.exit(2);
  }
  const started = performance.now();
  const kb = (n) => (n / 1024).toFixed(1) + " KB";
  let baked;
  try {
    baked = await bakeLottieMedia({
      checkoutDir: opts.checkoutDir,
      outDir: opts.outDir,
      only: opts.only,
      write: !opts.check,
      log: (message) => console.log(message),
    });
  } catch (err) {
    console.error(`[bake-lottie-media] ${(err && err.message) || err}`);
    process.exit(1);
  }
  const { index, totalBytes, checkout, mediaDir, indexPath, blockedPath } = baked;
  const targetRoot = baked.root;
  console.log(`[bake-lottie-media] checkout ${checkout.dir} @ ${index.project.commit}`);
  console.log(`[bake-lottie-media] headless Chrome ${baked.chromePath}${baked.userAgent ? ` (${baked.userAgent})` : ""}`);
  for (const asset of index.assets) {
    console.log(
      `  ${asset.sourceId.padEnd(10)} ${String(asset.frames).padStart(3)}f @${asset.fps}fps ${asset.duration.toFixed(2).padStart(5)}s ` +
        `${kb(asset.bytes).padStart(8)} ${String(asset.width).padStart(3)}×${String(asset.height).padStart(3)} colorType=${asset.colorType} ` +
        `frames ${asset.animation.inPoint}..${asset.animation.outPoint - 1} of ${asset.animation.sourceFrames} @${asset.animation.frameRate}fps`
    );
  }
  console.log(`[bake-lottie-media] ${index.assets.length} assets, ${kb(totalBytes)} / budget ${kb(BUDGET_BYTES)} · blocked ${baked.blockedFile.entries.length}`);

  if (!opts.check) {
    console.log(
      `[bake-lottie-media] wrote ${mediaDir}/*.png + ${indexPath} + ${blockedPath} in ${((performance.now() - started) / 1000).toFixed(1)}s`
    );
    return;
  }

  const drift = checkAgainstDisk({ baked, targetRoot });
  if (drift) {
    console.error(`[bake-lottie-media] check 失败：${drift} 个产物与重烘焙不一致（浏览器逐帧渲染/编码应可重复；请重跑烘焙并提交确定性产物）`);
    process.exit(1);
  }
  console.log(
    `[bake-lottie-media] check ok：${index.assets.length} 个 PNG + media index + blocked 覆盖文件与磁盘逐字节一致 ` +
      `（${((performance.now() - started) / 1000).toFixed(1)}s；frameHashes 覆盖 ${index.assets.reduce((sum, a) => sum + a.frames, 0)} 帧）`
  );
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === currentFile.toLowerCase()) {
  main().catch((err) => {
    console.error(`[bake-lottie-media] ${(err && err.stack) || err}`);
    process.exit(1);
  });
}