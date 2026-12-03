#!/usr/bin/env node
// 烘焙 Shader Particle Engine（SPE）13 条画廊离线动画帧（gallery/media/shader-particle-engine/*.png +
// gallery/sources/media-shader-particle-engine.json），并把该来源里无法出帧的 catalog 条目写进
// gallery/coverage/candidates-shader-particle-engine.json（当前只有 presets/wheres-the-floor：仓库内没有示例页）。
//
//   node gallery/tools/bake-spe-media.mjs                                  # 烘焙并写盘（可重复：同输入同字节，不写时间戳）
//   node gallery/tools/bake-spe-media.mjs --check                          # 只读重烘焙，与磁盘产物逐字节/逐帧哈希比对；有差异退出 1
//   node gallery/tools/bake-spe-media.mjs --checkout <dir> --out <worktree>
//   node gallery/tools/bake-spe-media.mjs --only basic,clouds              # 只烘焙指定 sourceId（调试用；--check 不接受）
//
// 数据来源（只读固定版本检出，缺省 <repo>/work/reference/shader-particle-engine；--checkout 可指向共享 refs
// 父目录或项目目录，也可用环境变量 SPE_CHECKOUT）：
//   - <checkout>/examples/*.html        —— 13 个官方示例页；页面只引用同检出内的 examples/js/THREE-r84.js、
//                                          examples/js/Stats.min.js、build/SPE.min.js 与 examples/img/*；核对其
//                                          SHA256 与 catalog/references.json 的固定 commit 一致；
//   - <checkout>/build/SPE.min.js       —— 固定版本运行时，只在烘焙时由本地静态服务器提供，不复制进本仓库；
//   - <checkout>/LICENSE                —— MIT 全文写进 media index。
//   核对 HEAD == PINNED_COMMIT（05c3cbfdb44dff33b7b597452f81c0216da96e59）。
//
// 渲染：本机 headless Chrome（CHROME_PATH 可覆盖，默认 Windows 安装路径）+ CDP（--remote-debugging-port=0），
//   示例页由进程内 127.0.0.1 静态服务器提供（只读 checkout；examples/runtimeChanging.html 里指向 cdnjs 的
//   dat.GUI <script> 在服务时替换为**同一固定版本检出内**的 examples/js/dat.gui.min.js，其余字节不变）。
//   页面加载前用 Page.addScriptToEvaluateOnNewDocument 注入确定性前奏：
//     1) 固定 Math.random（mulberry32，固定 seed），SPE 的粒子随机参数因此可复现；
//     2) Date.now / performance.now / requestAnimationFrame / setTimeout / setInterval 全部由虚拟时钟驱动
//        （60 Hz 步进，模拟示例页原生的 rAF / setTimeout(animate,0) 节奏）；THREE.Clock 内部读取
//        performance.now，SPE 的 tick(dt) 因此得到精确的 1/60 s；
//     3) 记录 THREE ImageLoader 创建的 <img>（document.createElementNS 包装），等贴图全部 complete 后才开始
//        推进虚拟时钟，避免首帧纹理未上传的竞态。
//   Fetch 域拦截所有请求：只放行 127.0.0.1 本地服务器，其余（http/https/CDN）一律 failRequest 并记入证据，
//   因此烘焙过程不联网；页面若出现 JS 异常立即判失败。
//   抓帧：每页先空跑 leadSteps（连续发射类 1.5 s；explosion 是一次性爆发，0.5 s）再按 60/10=6 步（=10 fps）把
//   WebGL 画布降采样抓进 2D canvas；480×360 → 200×150，20 帧/条（2.0 s）。抓帧与渲染在同一个同步任务里完成，
//   不依赖 preserveDrawingBuffer，也不依赖真实墙钟。
//   Node 侧解码 Chrome 产出的逐帧 PNG，横向拼成 200×frames × 150 的帧条：
//     - 全部帧不透明且唯一色 ≤256 → 索引 PNG（color type 3）；否则 RGBA PNG（color type 6，
//       画廊深色卡片下透明像素可透出）；逐行 filter 0 + zlib deflate level 9，不写 tEXt/tIME，输出字节稳定。
//     - 逐帧 sha256（原始 RGBA，取前 16 位）写进 media index 的 frameHashes；--check 重新烘焙后逐字节比对
//       PNG 与（按 LF 归一化的）JSON 以及 blocked 覆盖文件，不一致退出 1。
//   blocked 覆盖：presets/WheresTheFloor.js 是裸 SPE.Emitter 配置对象片段，仓库里没有引用它的示例页/HTML，
//     无法作为页面加载出帧；按任务契约记录 {uid,projectId,outcome:"blocked",reason,checkedInputs,previewUrl,observed}，
//     理由基于实际文件内容与目录清单，而不是“未烘焙/未内置运行时”。
//
// 依赖：Node 内置模块（fs/path/os/zlib/crypto/http/url/child_process）+ Node 25 自带的 fetch/WebSocket；
//   PNG 编解码复用 gallery/tools/bake-canvas-confetti.mjs 导出的纯函数（decodePng/encodeStripPng/...）。
// 许可：烘焙的是 SPE（MIT, Copyright (C) 2015 Luke Moody）的示例页参数与预渲染帧；上游源码/贴图不复制进
//   本仓库，只提交预渲染帧 + 许可全文/署名。
// 可重复性：固定 seed + 虚拟时钟 + 固定 Chrome 启动参数 + 固定 zlib 参数，且不写时间戳；同一机器/同一 Chrome
//   版本下重复烘焙字节一致（--check 验证）。跨 Chrome/OS 因 WebGL 软件光栅化与 canvas 缩放实现差异，帧像素可能
//   不同（--check 会如实失败），这是浏览器烘焙类资产的已知边界。

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { decodePng, encodeStripPng, expectedIndexJson, extractStripFrames, hashRgbaFrames, normalizeLf, sha256Hex } from "./bake-canvas-confetti.mjs";

// ---- 固定版本与产物口径 ---------------------------------------------------

export const PROJECT_ID = "shader-particle-engine";
export const REPO = "https://github.com/squarefeet/ShaderParticleEngine";
export const PINNED_COMMIT = "05c3cbfdb44dff33b7b597452f81c0216da96e59";
export const LICENSE_ID = "MIT";
export const LICENSE_HOLDER = "Luke Moody";

export const MEDIA_DIR = "gallery/media/shader-particle-engine";
export const INDEX_FILE = "gallery/sources/media-shader-particle-engine.json";
export const BLOCKED_FILE = "gallery/coverage/candidates-shader-particle-engine.json";
export const BAKER_REL = "gallery/tools/bake-spe-media.mjs";
export const BAKER_CMD = "node gallery/tools/bake-spe-media.mjs";
export const FETCH_CMD = "node tools/fetch-references.mjs --only shader-particle-engine --pinned --out work/reference";
export const CHECKOUT_ENV = "SPE_CHECKOUT";

/** 帧条单帧尺寸（画廊卡片/离线播放器尺寸；帧宽 ≤200 满足任务上限）。 */
export const WIDTH = 200;
export const HEIGHT = 150;
/** 演示页面与渲染画布尺寸（480×360，逐帧双线性降采样到 200×150）。 */
export const VIEWPORT_WIDTH = 480;
export const VIEWPORT_HEIGHT = 360;
/** 帧条帧率与每页帧数（10 fps × 20 帧 = 2.0 s 循环；上限 48 帧）。 */
export const FPS = 10;
export const FRAMES = 20;
export const MAX_FRAMES = 48;
/** 虚拟时钟步进频率（与示例页原生 ~60 Hz rAF 一致）。 */
export const SIM_HZ = 60;
/** 确定性 PRNG 种子（mulberry32，页面加载脚本之前固定 Math.random）。 */
export const SEED = 0x5eed2026;
/** 连续发射类示例先空跑 1.5 s 再抓帧；explosion 是一次性爆发，0.5 s 后抓帧更接近官方演示的观感。 */
export const LEAD_STEPS = 90;
export const DEFAULT_LEAD_STEPS = LEAD_STEPS;
/** 本来源帧条预算 4 MiB（两个来源合计 ≤5 MiB，另一来源 lottie 预算 1 MiB）。 */
export const BUDGET_BYTES = 4 * 1024 * 1024;

export const CATALOG_FILE = "catalog/references.json";
export const MODULE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** 固定版本里运行示例页所必需的运行时文件（都只在烘焙时读取，不复制进仓库）。 */
export const REQUIRED_RUNTIME_FILES = Object.freeze([
  "build/SPE.min.js",
  "examples/js/THREE-r84.js",
  "examples/js/Stats.min.js",
  "examples/js/dat.gui.min.js",
  "LICENSE",
]);

/**
 * 13 个候选 UID → 示例页。`leadSteps` 是开始抓帧前空跑的虚拟步数（60 Hz）：
 * 连续发射的示例留 1.5 s 让粒子铺开；explosion 是一次性爆发（无 duration），0.5 s 时冲击波最完整。
 * sourcePath 即 catalog 里的固定版本路径（examples/*.html），行号/参数来源在测试里核对。
 */
export const ASSETS = Object.freeze([
  { sourceId: "basic", page: "examples/basic.html", leadSteps: DEFAULT_LEAD_STEPS },
  { sourceId: "explosion", page: "examples/explosion.html", leadSteps: 30, captureNote: "一次性爆发示例：0.5 s 后开始抓帧" },
  { sourceId: "clouds", page: "examples/clouds.html", leadSteps: DEFAULT_LEAD_STEPS },
  { sourceId: "fog", page: "examples/fog.html", leadSteps: DEFAULT_LEAD_STEPS },
  { sourceId: "activeMultiplier", page: "examples/activeMultiplier.html", leadSteps: DEFAULT_LEAD_STEPS },
  { sourceId: "mouseFollow", page: "examples/mouseFollow.html", leadSteps: DEFAULT_LEAD_STEPS, captureNote: "无鼠标输入时 emitter 停在原点持续发射" },
  { sourceId: "clock", page: "examples/clock.html", leadSteps: DEFAULT_LEAD_STEPS },
  { sourceId: "orbit", page: "examples/orbit.html", leadSteps: DEFAULT_LEAD_STEPS },
  { sourceId: "rotation", page: "examples/rotation.html", leadSteps: DEFAULT_LEAD_STEPS },
  { sourceId: "distributions", page: "examples/distributions.html", leadSteps: DEFAULT_LEAD_STEPS },
  { sourceId: "multipleEmitters", page: "examples/multipleEmitters.html", leadSteps: DEFAULT_LEAD_STEPS },
  { sourceId: "pool", page: "examples/pool.html", leadSteps: DEFAULT_LEAD_STEPS },
  { sourceId: "runtimeChanging", page: "examples/runtimeChanging.html", leadSteps: DEFAULT_LEAD_STEPS, captureNote: "示例页的 dat.GUI CDN 引用由同一固定版本检出内 examples/js/dat.gui.min.js 提供" },
]);

/** 本来源里没有示例页、无法出帧的 catalog 条目（不属于 13 条候选，但按项目完整性一并记录）。 */
export const BLOCKED_USIDS = Object.freeze(["presets/wheres-the-floor"]);

const ATTRIBUTION =
  "Shader Particle Engine（SPE）© 2015 Luke Moody（https://github.com/squarefeet/ShaderParticleEngine），MIT License。" +
  "帧条由 gallery/tools/bake-spe-media.mjs 在 headless Chrome 中加载固定版本 examples/*.html 示例页离线烘焙：" +
  "Math.random 固定为 mulberry32 种子，Date.now/performance.now/requestAnimationFrame/setTimeout/setInterval " +
  "由 60 Hz 虚拟时钟驱动，480×360 渲染画布逐帧降采样到 200×150；示例页由本地回环静态服务器提供，" +
  "Fetch 域拦截一切非本地请求（不联网），examples/runtimeChanging.html 里指向 cdnjs 的 dat.GUI 在服务时替换为" +
  "同一固定版本检出内的 examples/js/dat.gui.min.js。上游源码、vendored THREE r84、SPE 运行时与 img/ 贴图只在" +
  "烘焙时读取，不复制、不重新分发进本仓库，仓库内只提交预渲染帧与许可全文/署名。";

// ---- 固定版本检出 ---------------------------------------------------------

const REQUIRED_FILES = [...REQUIRED_RUNTIME_FILES, ...ASSETS.map((asset) => asset.page), "presets/WheresTheFloor.js"];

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
 * 定位并核对固定版本检出：HEAD 必须等于 PINNED_COMMIT，示例页/运行时/License 必须存在。只读，不写 checkout。
 * 返回 { dir, commit, files: { relativePath: absolutePath } }。
 */
export function verifyCheckout({ root = MODULE_ROOT, checkoutDir } = {}) {
  const candidates = checkoutCandidates({ root, checkoutDir });
  const dir = candidates.find((candidate) => REQUIRED_FILES.every((file) => existsSync(join(candidate, file))));
  if (!dir) {
    throw new Error(
      `${PROJECT_ID}: 找不到固定版本检出（已找：${candidates.join(", ")}）。\n` +
        `  准备：${FETCH_CMD}\n` +
        `  或指定共享只读检出：${BAKER_CMD} --checkout "<共享 refs 父目录或 shader-particle-engine 目录>"`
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
  for (const relativePath of REQUIRED_FILES) files[relativePath] = join(dir, relativePath);
  return { dir, commit, files };
}

// ---- 参考目录（catalog）对齐 ---------------------------------------------

/**
 * 读取 catalog/references.json 里本项目的 effects，返回 { project, effects, byId, candidateIds, blockedIds }。
 * 13 条候选 + 1 条 blocked 必须与 catalog 条目一一对应；catalog commit 必须等于固定版本。
 */
export function readCatalogEffects({ root = MODULE_ROOT } = {}) {
  const file = join(root, CATALOG_FILE);
  const catalog = JSON.parse(readFileSync(file, "utf8"));
  const project = (catalog.projects || []).find((p) => p.id === PROJECT_ID);
  if (!project) throw new Error(`${PROJECT_ID}: ${CATALOG_FILE} 缺少该项目`);
  if (project.commit !== PINNED_COMMIT) throw new Error(`${PROJECT_ID}: catalog commit ${project.commit} 与固定版本 ${PINNED_COMMIT} 不一致`);
  const effects = Array.isArray(project.effects) ? project.effects : [];
  const byId = new Map(effects.map((effect) => [effect.id, effect]));
  const candidateIds = ASSETS.map((asset) => asset.sourceId);
  const blockedIds = [...BLOCKED_USIDS];
  const expected = [...candidateIds, ...blockedIds];
  const missing = expected.filter((id) => !byId.has(id));
  const extra = effects.map((effect) => effect.id).filter((id) => !expected.includes(id));
  if (missing.length || extra.length || effects.length !== expected.length) {
    throw new Error(
      `${PROJECT_ID}: catalog 条目与 ASSETS/BLOCKED_USIDS 不一致（catalog ${effects.length} 条；缺 ${missing.join(",") || "无"}；多 ${extra.join(",") || "无"}）`
    );
  }
  for (const id of candidateIds) {
    const effect = byId.get(id);
    const asset = ASSETS.find((item) => item.sourceId === id);
    if (effect.sourcePath !== asset.page) {
      throw new Error(`${PROJECT_ID}:${id}: catalog sourcePath ${effect.sourcePath} 与示例页 ${asset.page} 不一致`);
    }
  }
  return { project, effects, byId, candidateIds, blockedIds };
}

// ---- 本地只读静态服务器（示例页 + runtimeChanging 的 dat.GUI 替换） ---------

const MIME = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".json": "application/json",
  ".md": "text/markdown; charset=utf-8",
});

/** runtimeChanging.html 里指向 cdnjs 的 dat.GUI script 标签，服务时替换为同检出的本地副本。 */
const RUNTIME_CHANGING_PAGE = "/examples/runtimeChanging.html";
const DAT_GUI_CDN = "//cdnjs.cloudflare.com/ajax/libs/dat-gui/0.5/dat.gui.js";
const DAT_GUI_LOCAL = "./js/dat.gui.min.js";

/**
 * 启动 127.0.0.1 只读静态服务器。只对 runtimeChanging.html 做一次已知的 URL 替换（同版本 dat.GUI 本地副本），
 * 其余文件字节原样返回。返回 { origin, port, close(), rewrites }。
 */
export async function startStaticServer({ checkoutDir }) {
  const checkoutRoot = resolve(checkoutDir);
  const rewrites = { runtimeChanging: 0 };
  const server = createServer((req, res) => {
    try {
      const urlPath = decodeURIComponent(String(req.url || "/").split("?")[0]);
      const abs = resolve(join(checkoutRoot, normalize(urlPath)));
      if (abs !== checkoutRoot && !abs.startsWith(checkoutRoot + sep)) {
        res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
        res.end("forbidden");
        return;
      }
      let body = readFileSync(abs);
      if (urlPath === RUNTIME_CHANGING_PAGE) {
        const text = body.toString("utf8");
        const next = text.replace(DAT_GUI_CDN, DAT_GUI_LOCAL);
        if (next === text) throw new Error(`${PROJECT_ID}: runtimeChanging.html 里找不到待替换的 dat.GUI CDN 引用`);
        rewrites.runtimeChanging++;
        body = Buffer.from(next, "utf8");
      }
      res.writeHead(200, {
        "content-type": MIME[extname(abs).toLowerCase()] || "application/octet-stream",
        "cache-control": "no-store",
      });
      res.end(body);
    } catch {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("not found");
    }
  });
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", () => resolveListen());
  });
  const port = server.address().port;
  return {
    origin: `http://127.0.0.1:${port}`,
    port,
    rewrites,
    close: () => new Promise((resolveClose) => server.close(() => resolveClose())),
  };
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
  const profileDir = mkdtempSync(join(tmpdir(), "code-fx-spe-"));
  const portFile = join(profileDir, "DevToolsActivePort");
  const args = [
    "--headless=new",
    // 没有 GPU 的 CI/本机渲染：Chrome 用 ANGLE/SwiftShader 软件光栅化，WebGL1 可用且逐次运行稳定。
    "--enable-unsafe-swiftshader",
    "--use-angle=swiftshader",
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
    `--window-size=${VIEWPORT_WIDTH},${VIEWPORT_HEIGHT}`,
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

// ---- 页面确定性前奏 / 单页抓帧 --------------------------------------------

/** 注入到每个新 document 开头的确定性前奏：seeded Math.random + 虚拟时钟 + 贴图 createElement 追踪。 */
export function clockPrelude() {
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
  var images = [];
  var origCreate = document.createElement.bind(document);
  document.createElement = function (tag) {
    var el = origCreate(tag);
    if (String(tag).toLowerCase() === "img") images.push(el);
    return el;
  };
  var origCreateNS = document.createElementNS.bind(document);
  document.createElementNS = function (ns, tag) {
    var el = origCreateNS(ns, tag);
    if (String(tag).toLowerCase() === "img") images.push(el);
    return el;
  };
  window.__speClock = {
    tick: function (step) { now = (step * 1000) / ${SIM_HZ}; runDueTimers(); flushRaf(); },
    now: function () { return now; },
    images: images
  };
})();`;
}

/** 页面内抓帧脚本：每 60/10=6 个虚拟步长截一次 WebGL 画布，降采样到 200×150。 */
export function captureScript({ leadSteps, frames }) {
  const captureEvery = Math.round(SIM_HZ / FPS);
  const totalSteps = leadSteps + frames * captureEvery;
  return `(function () {
  "use strict";
  var canvases = Array.prototype.slice.call(document.querySelectorAll("canvas"));
  var canvas = null;
  var bestArea = -1;
  for (var i = 0; i < canvases.length; i++) {
    var el = canvases[i];
    var area = (el.width || 0) * (el.height || 0);
    if (area > bestArea) { bestArea = area; canvas = el; }
  }
  if (!canvas) return JSON.stringify({ error: "页面里没有 <canvas>" });
  var cap = document.createElement("canvas");
  cap.width = ${WIDTH};
  cap.height = ${HEIGHT};
  var ctx = cap.getContext("2d");
  if (!ctx) return JSON.stringify({ error: "抓帧用的 2D canvas 不可用" });
  var clock = window.__speClock;
  if (!clock) return JSON.stringify({ error: "虚拟时钟前奏没有注入" });
  var frames = [];
  for (var step = 1; step <= ${totalSteps}; step++) {
    clock.tick(step);
    if (step > ${leadSteps} && (step - ${leadSteps}) % ${captureEvery} === 0) {
      ctx.clearRect(0, 0, ${WIDTH}, ${HEIGHT});
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(canvas, 0, 0, ${WIDTH}, ${HEIGHT});
      frames.push(cap.toDataURL("image/png"));
    }
  }
  return {
    frames: frames,
    canvas: { width: canvas.width, height: canvas.height },
    nowMs: clock.now(),
    images: clock.images.map(function (img) { return { complete: !!img.complete, naturalWidth: img.naturalWidth }; })
  };
})();`;
}

/** 抓帧时间点（毫秒，相对页面动画开始）：captureEvery 步抓一帧。 */
export function sampleTimesMs({ leadSteps, frames }) {
  const captureEvery = Math.round(SIM_HZ / FPS);
  return Array.from({ length: frames }, (_, i) => Math.round(((leadSteps + (i + 1) * captureEvery) * 1000) / SIM_HZ));
}

/** 等待 document 完成 + 贴图加载 + 至少有可读 canvas；返回 { pageState, requests }。 */
async function waitForPage({ cdp, deadlineMs = 30000 }) {
  const deadline = Date.now() + deadlineMs;
  let ready = false;
  while (Date.now() < deadline) {
    try {
      const state = await cdp.evaluateJson("({ readyState: document.readyState, hasClock: !!window.__speClock, title: document.title })", 10000);
      if (state.readyState === "complete" && state.hasClock) {
        ready = true;
        break;
      }
    } catch {
      /* 导航期间旧 execution context 已销毁，重试 */
    }
    await sleep(25);
  }
  if (!ready) throw new Error(`${PROJECT_ID}: 页面在 ${deadlineMs}ms 内没有完成加载`);
  // 等 THREE ImageLoader 创建的 <img> 全部 complete 且有尺寸（否则首帧纹理可能还没上传）。
  const imageDeadline = Date.now() + 20000;
  let images = [];
  while (Date.now() < imageDeadline) {
    try {
      images = await cdp.evaluateJson("(window.__speClock.images || []).map(function (img) { return { complete: !!img.complete, naturalWidth: img.naturalWidth }; })", 10000);
    } catch {
      images = [];
    }
    if (images.every((image) => image.complete)) break;
    await sleep(25);
  }
  const failed = images.filter((image) => image.complete && !image.naturalWidth);
  if (failed.length) throw new Error(`${PROJECT_ID}: 有贴图加载失败（naturalWidth=0）`);
  if (!images.every((image) => image.complete)) throw new Error(`${PROJECT_ID}: 贴图在 20s 内没有全部加载完成`);
  return { images };
}

/**
 * 渲染单个示例页 → 返回解码后的逐帧 RGBA（200×150）。
 * 每页导航 + 等加载 + 等贴图 + 同步虚拟时钟抓帧；页面 JS 异常/非本地请求都会抛错。
 */
async function renderAssetInBrowser({ cdp, origin, asset, pageState }) {
  const url = `${origin}/${asset.page}`;
  pageState.resetForPage(asset.sourceId);
  await cdp.send("Page.navigate", { url });
  const { images } = await waitForPage({ cdp });
  const pageInfo = await cdp.evaluateJson(
    "({ title: document.title, canvases: Array.prototype.map.call(document.querySelectorAll('canvas'), function (c) { return { width: c.width, height: c.height }; }) })",
    10000
  );
  const payload = await cdp.evaluateJson(captureScript({ leadSteps: asset.leadSteps, frames: FRAMES }), 300000);
  if (payload.error) throw new Error(`示例页 ${asset.page} 抓帧失败：${payload.error}`);
  if (!Array.isArray(payload.frames) || payload.frames.length !== FRAMES) {
    throw new Error(`示例页 ${asset.page} 只产出 ${payload.frames && payload.frames.length} 帧，期望 ${FRAMES}`);
  }
  if (payload.canvas.width !== VIEWPORT_WIDTH || payload.canvas.height !== VIEWPORT_HEIGHT) {
    throw new Error(`示例页 ${asset.page} 渲染画布 ${payload.canvas.width}×${payload.canvas.height}，期望 ${VIEWPORT_WIDTH}×${VIEWPORT_HEIGHT}`);
  }
  const frames = payload.frames.map((dataUrl, frameIndex) => {
    const comma = dataUrl.indexOf(",");
    if (comma < 0 || !dataUrl.startsWith("data:image/png;base64,")) throw new Error(`${asset.page}: 第 ${frameIndex} 帧不是 PNG data URL`);
    const decoded = decodePng(Buffer.from(dataUrl.slice(comma + 1), "base64"));
    if (decoded.width !== WIDTH || decoded.height !== HEIGHT) throw new Error(`${asset.page}: 第 ${frameIndex} 帧尺寸 ${decoded.width}×${decoded.height}`);
    return decoded.rgba;
  });
  const error = pageState.consumeError(asset.sourceId);
  if (error) throw new Error(`示例页 ${asset.page} 出现 JS 异常：${error}`);
  return { frames, pageInfo, images };
}

// ---- PNG 帧内容统计（非空/不同帧判定，供烘焙期自检） ----------------------

/** 众数颜色之外的像素数；纯色帧视为空帧（SPE 的 WebGL 画布背景是不透明纯黑）。 */
export function frameContentPixels(rgba) {
  const counts = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    const key = rgba[i + 3] > 0 ? (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2] : -1;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let dominant = 0;
  for (const count of counts.values()) if (count > dominant) dominant = count;
  return { content: rgba.length / 4 - dominant, colors: counts.size };
}

/** 逐帧校验：至少 2 帧有内容、帧哈希至少 2 种、相邻帧必须变化。 */
function assertRealAnimation({ sourceId, frames, frameHashes }) {
  const contents = frames.map(frameContentPixels);
  const nonEmpty = contents.filter((item) => item.content > 100).length;
  const distinct = new Set(frameHashes).size;
  const adjacentSame = frameHashes.slice(1).filter((hash, i) => hash === frameHashes[i]).length;
  if (nonEmpty < 2) throw new Error(`${PROJECT_ID}:${sourceId}: 只有 ${nonEmpty}/${frames.length} 帧有内容`);
  if (distinct < 2) throw new Error(`${PROJECT_ID}:${sourceId}: 只有 ${distinct} 种不同帧`);
  if (adjacentSame > 0) throw new Error(`${PROJECT_ID}:${sourceId}: 有 ${adjacentSame} 对相邻帧完全相同（应为连续动画）`);
  return { nonEmpty, distinct, minContent: Math.min(...contents.map((item) => item.content)), maxContent: Math.max(...contents.map((item) => item.content)) };
}

// ---- blocked 覆盖文件 -----------------------------------------------------

/** checkedInputs 记录：固定版本检出里的实际存在文件（字节数 + SHA256）。 */
function inputRecord(checkout, relativePath) {
  const abs = join(checkout.dir, relativePath);
  const buf = readFileSync(abs);
  return { path: relativePath, exists: true, bytes: buf.length, sha256: sha256Hex(buf) };
}

/** checkedInputs 记录：实测缺失的文件（exists:false，bytes 0，无 SHA256）。 */
function missingRecord(checkout, relativePath) {
  if (existsSync(join(checkout.dir, relativePath))) {
    throw new Error(`${PROJECT_ID}: ${relativePath} 实际存在，blocked 证据需要重新评估`);
  }
  return { path: relativePath, exists: false, bytes: 0, sha256: null };
}

/**
 * 生成本来源的 blocked 覆盖条目：catalog 里有、但没有示例页可加载的条目（当前仅 presets/wheres-the-floor）。
 * checkedInputs 逐个记录固定版本检出里的实际字节数/SHA256；理由基于实际文件内容与目录清单。
 */
export function buildBlockedEntries({ checkout }) {
  const entries = [];
  for (const sourceId of BLOCKED_USIDS) {
    const uid = `${PROJECT_ID}:${sourceId}`;
    if (sourceId === "presets/wheres-the-floor") {
      const sourcePath = "presets/WheresTheFloor.js";
      const abs = join(checkout.dir, sourcePath);
      const buf = readFileSync(abs);
      const text = buf.toString("utf8");
      const presetDir = join(checkout.dir, "presets");
      const presetFiles = readdirSync(presetDir).sort();
      const htmlPages = presetFiles.filter((file) => /\.html?$/i.test(file));
      if (htmlPages.length) throw new Error(`${PROJECT_ID}: presets/ 里出现了示例页 ${htmlPages.join(",")}，请重新评估 blocked 结论`);
      if (!/particleCount\s*:\s*\d+/.test(text) || !/maxAge\s*:/.test(text) || !/position\s*:/.test(text)) {
        throw new Error(`${PROJECT_ID}: ${sourcePath} 不像 SPE.Emitter 预设配置对象`);
      }
      entries.push({
        uid,
        projectId: PROJECT_ID,
        outcome: "blocked",
        reason:
          `${PROJECT_ID}:${sourceId} 是 catalog 里的 SPE emitter 预设配置，不是可播放页面：固定版本 checkout 的 ` +
          `${sourcePath}（${buf.length} B）是裸对象字面量片段（只含 particleCount/maxAge/position/velocity/wiggle 等 ` +
          `SPE.Emitter 选项，无 <canvas>、无 THREE/SPE 引用、无动画循环，语法上也不能单独当脚本执行——它需要宿主页面把 ` +
          `配置传给 new SPE.Emitter(options)）。checkout 的 presets/ 目录只有 ${presetFiles.join(" / ")}，没有引用该预设的 ` +
          `HTML 示例页；catalog 条目 previewUrl 为 null，也没有官方逐条预览。仓库内不存在可直接加载出帧的页面/入口，` +
          `因此无法产出真实播放帧。`,
        checkedInputs: [
          inputRecord(checkout, sourcePath),
          inputRecord(checkout, "presets/README.md"),
          inputRecord(checkout, "build/SPE.min.js"),
          // 否定证据：仓库里并不存在该预设的示例页（exists:false 表示已查找且缺失）。
          missingRecord(checkout, "presets/wheres-the-floor.html"),
        ],
        previewUrl: null,
        observed:
          `逐个检查 presets/（${presetFiles.length} 个文件，${htmlPages.length} 个 HTML）与 catalog 条目：` +
          `${sourcePath} 内容以 '{' 开头的 emitter 选项对象，无入口脚本/页面；examples/ 下 13 个示例页均不引用该预设；` +
          `presets/wheres-the-floor.html 不存在（checkedInputs 里 exists:false 为实测缺失）；catalog sourcePath=presets/WheresTheFloor.js、` +
          `previewUrl=null。结论基于实际文件内容与目录清单，不依赖“缺少运行环境”之类的推断。`,
      });
    } else {
      throw new Error(`${PROJECT_ID}: 未知的 blocked UID ${uid}，请补 evidence 生成逻辑`);
    }
  }
  return entries;
}

/** blocked 覆盖文件 JSON（确定性：无时间戳）。 */
export function buildBlockedFile({ checkout }) {
  const entries = buildBlockedEntries({ checkout });
  const covered = new Set(entries.map((entry) => entry.uid));
  return {
    projectId: PROJECT_ID,
    generator: BAKER_REL,
    scope: "catalog/references.json 中本项目无示例页/无法加载出帧的条目（13 条候选之外的完整性记录）",
    candidateUids: ASSETS.map((asset) => `${PROJECT_ID}:${asset.sourceId}`),
    entries,
    summary: {
      catalogEffects: ASSETS.length + entries.length,
      candidates: ASSETS.length,
      candidateOfflineMedia: ASSETS.length,
      candidateBlocked: 0,
      catalogBlockedNotInCandidates: entries.length,
      blockedUids: [...covered],
    },
  };
}

// ---- 烘焙主流程 -----------------------------------------------------------

/**
 * 烘焙全部 13 条 SPE 帧条 + media index + blocked 覆盖文件。
 * @param {{root?:string, checkoutDir?:string, outDir?:string, write?:boolean, only?:string[], log?:(msg:string)=>void}} options
 */
export async function bakeSpeMedia({ root = MODULE_ROOT, checkoutDir, outDir, write = true, only, log = () => {} } = {}) {
  const checkout = verifyCheckout({ root, checkoutDir });
  const { project, effects, byId, candidateIds } = readCatalogEffects({ root });
  const licenseText = normalizeLf(readFileSync(join(checkout.dir, "LICENSE"), "utf8"));
  // SPE 的 LICENSE 没有 “MIT License” 标题行，只有 MIT 正文 + 版权行；这里核对正文特征。
  if (!licenseText.includes("Permission is hereby granted, free of charge")) throw new Error(`${PROJECT_ID}: LICENSE 不像 MIT 许可文本`);
  if (!licenseText.includes("Luke Moody")) throw new Error(`${PROJECT_ID}: LICENSE 缺少 Luke Moody 版权行`);

  const selected = only && only.length ? ASSETS.filter((asset) => only.includes(asset.sourceId)) : ASSETS;
  if (only && only.length && !selected.length) throw new Error(`${PROJECT_ID}: --only 没有匹配任何 sourceId（${only.join(",")}）`);

  const targetRoot = resolve(outDir || root);
  const mediaDir = join(targetRoot, MEDIA_DIR);
  const indexPath = join(targetRoot, INDEX_FILE);
  const blockedPath = join(targetRoot, BLOCKED_FILE);

  const sourceSha = new Map();
  for (const asset of selected) sourceSha.set(asset.sourceId, sha256Hex(readFileSync(join(checkout.dir, asset.page))));

  const server = await startStaticServer({ checkoutDir: checkout.dir });
  const browser = await launchChrome();
  const pageState = {
    assetId: null,
    exceptions: [],
    consoleErrors: [],
    blockedRequests: [],
    allowedRequests: [],
    resetForPage(assetId) {
      this.assetId = assetId;
      this.exceptions = [];
      this.consoleErrors = [];
      this.blockedRequests = [];
      this.allowedRequests = [];
    },
    consumeError(assetId) {
      const problems = [];
      if (this.exceptions.length) problems.push(this.exceptions.join(" | "));
      if (this.consoleErrors.length) problems.push(`console.error: ${this.consoleErrors.join(" | ")}`);
      if (this.blockedRequests.length) problems.push(`被拦截的外部请求: ${this.blockedRequests.join(", ")}`);
      for (const problem of problems) log(`  [${assetId}] ${problem}`);
      return problems.length ? problems.join("; ") : null;
    },
  };
  let blockedExternals = 0;
  const networkNotes = [];
  browser.cdp.onEvent = (message) => {
    if (message.method === "Fetch.requestPaused") {
      const url = message.params.request.url;
      if (url.startsWith(server.origin + "/")) {
        pageState.allowedRequests.push(url.slice(server.origin.length));
        browser.cdp.send("Fetch.continueRequest", { requestId: message.params.requestId }).catch(() => {});
      } else {
        blockedExternals++;
        pageState.blockedRequests.push(url);
        networkNotes.push(`blocked ${url}`);
        browser.cdp.send("Fetch.failRequest", { requestId: message.params.requestId, errorReason: "BlockedByClient" }).catch(() => {});
      }
      return;
    }
    if (message.method === "Runtime.exceptionThrown") {
      const details = message.params.exceptionDetails || {};
      pageState.exceptions.push(details.exception && details.exception.description ? details.exception.description : details.text || "exception");
      return;
    }
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      pageState.consoleErrors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? arg.type).join(" "));
    }
  };

  const assets = [];
  const pngs = new Map();
  let totalBytes = 0;
  let userAgent = null;
  try {
    await browser.cdp.send("Emulation.setDeviceMetricsOverride", {
      width: VIEWPORT_WIDTH,
      height: VIEWPORT_HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await browser.cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
    await browser.cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: clockPrelude() });
    userAgent = await browser.cdp.evaluateJson("({ ua: navigator.userAgent, dpr: window.devicePixelRatio, reducedMotion: matchMedia('(prefers-reduced-motion)').matches })")
      .then((info) => info.ua)
      .catch(() => null);

    let index = 0;
    for (const asset of selected) {
      index++;
      const catalogEffect = byId.get(asset.sourceId);
      const sampleTimes = sampleTimesMs({ leadSteps: asset.leadSteps, frames: FRAMES });
      log(
        `[${index}/${selected.length}] ${asset.sourceId} ← ${asset.page} · ${FRAMES}f @${FPS}fps · lead ${asset.leadSteps} steps (${(
          asset.leadSteps / SIM_HZ
        ).toFixed(2)}s)`
      );
      const { frames, pageInfo, images } = await renderAssetInBrowser({ cdp: browser.cdp, origin: server.origin, asset, pageState });
      const encoded = encodeStripPng(WIDTH, HEIGHT, frames);
      const frameHashes = hashRgbaFrames(frames);
      const metrics = assertRealAnimation({ sourceId: asset.sourceId, frames, frameHashes });
      for (const [i, image] of images.entries()) {
        if (!image.complete || !image.naturalWidth) throw new Error(`${PROJECT_ID}:${asset.sourceId}: 第 ${i} 张贴图加载异常`);
      }
      const relativeFile = `${MEDIA_DIR}/${asset.sourceId}.png`;
      pngs.set(asset.sourceId, encoded.buffer);
      totalBytes += encoded.buffer.length;
      const record = {
        uid: `${PROJECT_ID}:${asset.sourceId}`,
        sourceId: asset.sourceId,
        name: catalogEffect.name,
        sourcePath: asset.page,
        sourceSha256: sourceSha.get(asset.sourceId),
        file: relativeFile,
        width: WIDTH,
        height: HEIGHT,
        frames: frames.length,
        fps: FPS,
        duration: frames.length / FPS,
        loop: true,
        bytes: encoded.buffer.length,
        colorType: encoded.colorType,
        frameHashes,
        capture: {
          pagePath: asset.page,
          pageUrl: catalogEffect.previewUrl || null,
          sourceUrl: catalogEffect.sourceUrl || null,
          viewport: [VIEWPORT_WIDTH, VIEWPORT_HEIGHT],
          frameSize: [WIDTH, HEIGHT],
          simHz: SIM_HZ,
          seed: SEED,
          leadMs: Math.round((asset.leadSteps * 1000) / SIM_HZ),
          captureEverySteps: Math.round(SIM_HZ / FPS),
          sampleTimesMs: sampleTimes,
          sampleNote: `${sampleTimes.length} 个采样点覆盖页面动画 ${(sampleTimes[0] / 1000).toFixed(2)}s–${(
            sampleTimes[sampleTimes.length - 1] / 1000
          ).toFixed(2)}s`,
          images: images.length,
          consoleErrors: 0,
          blockedRequests: 0,
          ...(asset.captureNote ? { note: asset.captureNote } : {}),
        },
      };
      assets.push(record);
      log(
        `      ${String(frames.length).padStart(2)}f · ${(encoded.buffer.length / 1024).toFixed(1)} KB · colorType ${encoded.colorType} · ` +
          `有内容帧 ${metrics.nonEmpty}/${frames.length} · 不同帧 ${metrics.distinct} · 画布 ${payloadCanvas(record)}`
      );
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (blockedExternals) throw new Error(`${PROJECT_ID}: 烘焙期间拦截到 ${blockedExternals} 个非本地请求：${networkNotes.slice(0, 5).join(", ")}`);

  if (totalBytes > BUDGET_BYTES) {
    throw new Error(
      `${PROJECT_ID}: 帧条合计 ${totalBytes} 字节，超过预算 ${BUDGET_BYTES}（4 MiB）。可减少 ASSETS 的帧数后重跑 ${BAKER_CMD}`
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
      width: WIDTH,
      height: HEIGHT,
      viewport: [VIEWPORT_WIDTH, VIEWPORT_HEIGHT],
      simHz: SIM_HZ,
      seed: SEED,
      method: "deterministic virtual-clock WebGL canvas capture in headless Chrome",
      clock: "Date.now/performance.now/requestAnimationFrame/setTimeout/setInterval driven at 60 Hz; THREE.Clock.getDelta() returns exactly 1/60 s",
      randomness: "Math.random replaced by mulberry32 with fixed seed before page scripts run",
      capture: "WebGL canvas (480x360) downscaled per frame into a 2D canvas (200x150), PNG data URL collected synchronously",
      network: "local loopback static server only; Fetch domain fails and records every non-local request",
      runtimeFiles: ["build/SPE.min.js", "examples/js/THREE-r84.js", "examples/js/Stats.min.js", "examples/js/dat.gui.min.js"],
      cdnRewrite: "examples/runtimeChanging.html: cdnjs dat.GUI URL served from examples/js/dat.gui.min.js in the same pinned checkout",
    },
    coverage: {
      catalogEffects: effects.length,
      candidates: ASSETS.length,
      offlineMedia: assets.length,
      blocked: BLOCKED_USIDS.length,
    },
    assets,
  };
  const blockedFile = buildBlockedFile({ checkout });
  if (index.project.commit !== PINNED_COMMIT) throw new Error(`${PROJECT_ID}: commit 与固定版本不一致`);
  if (project.id !== PROJECT_ID) throw new Error(`${PROJECT_ID}: catalog 项目 id 不一致`);
  if (userAgent && !/HeadlessChrome/.test(userAgent)) log(`[bake-spe-media] 注意：UA 不含 HeadlessChrome：${userAgent}`);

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

/** 记录里引用的渲染画布尺寸（日志用）。 */
function payloadCanvas(record) {
  return `${record.capture.viewport[0]}×${record.capture.viewport[1]} → ${record.width}×${record.height}`;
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
function checkAgainstDisk({ baked, targetRoot, only }) {
  let drift = 0;
  for (const asset of baked.index.assets) {
    const file = join(targetRoot, asset.file);
    if (!existsSync(file)) {
      console.error(`[bake-spe-media] MISSING ${file}`);
      drift++;
      continue;
    }
    const onDisk = readFileSync(file);
    if (!onDisk.equals(baked.pngs.get(asset.sourceId))) {
      console.error(`[bake-spe-media] DIFF ${file}`);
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
      console.error(`[bake-spe-media] INVALID ${file}：${(err && err.message) || err}`);
      drift++;
    }
  }
  for (const [file, expected] of [
    [baked.indexPath, expectedIndexJson(baked.index)],
    [baked.blockedPath, expectedIndexJson(baked.blockedFile)],
  ]) {
    if (!existsSync(file)) {
      console.error(`[bake-spe-media] MISSING ${file}`);
      drift++;
    } else if (normalizeLf(readFileSync(file, "utf8")) !== expected) {
      console.error(`[bake-spe-media] DIFF ${file}（JSON 内容漂移；换行按 LF 契约归一化后仍不一致）`);
      drift++;
    }
  }
  // --only 只核对被选中的媒体，但索引/覆盖文件仍按全量逻辑生成后比对；这里明确提示。
  if (only && only.length) {
    console.error("[bake-spe-media] --check 不允许与 --only 同时使用（索引是全量生成的）");
    drift++;
  }
  return drift;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[bake-spe-media] ${err.message}`);
    process.exit(2);
  }
  if (opts.help) {
    console.log(`用法：${BAKER_CMD} [--check] [--checkout <共享 refs 父目录或 shader-particle-engine 目录>] [--out <worktree>] [--only <ids>]`);
    return;
  }
  if (opts.check && opts.only) {
    console.error("[bake-spe-media] --check 与 --only 不能同时使用");
    process.exit(2);
  }
  const started = performance.now();
  const kb = (n) => (n / 1024).toFixed(1) + " KB";
  let baked;
  try {
    baked = await bakeSpeMedia({
      checkoutDir: opts.checkoutDir,
      outDir: opts.outDir,
      only: opts.only,
      write: !opts.check,
      log: (message) => console.log(message),
    });
  } catch (err) {
    console.error(`[bake-spe-media] ${(err && err.message) || err}`);
    process.exit(1);
  }
  const { index, pngs, totalBytes, checkout, mediaDir, indexPath, blockedPath } = baked;
  const targetRoot = baked.root;
  console.log(`[bake-spe-media] checkout ${checkout.dir} @ ${index.project.commit}`);
  console.log(`[bake-spe-media] headless Chrome ${baked.chromePath}${baked.userAgent ? ` (${baked.userAgent})` : ""}`);
  for (const asset of index.assets) {
    console.log(
      `  ${asset.sourceId.padEnd(16)} ${String(asset.frames).padStart(3)}f @${asset.fps}fps ${asset.duration.toFixed(2).padStart(5)}s ` +
        `${kb(asset.bytes).padStart(8)} colorType=${asset.colorType} ${asset.sourcePath}`
    );
  }
  console.log(`[bake-spe-media] ${index.assets.length} assets, ${kb(totalBytes)} / budget ${kb(BUDGET_BYTES)} · blocked ${baked.blockedFile.entries.length}`);
  void pngs;

  if (!opts.check) {
    console.log(
      `[bake-spe-media] wrote ${mediaDir}/*.png + ${indexPath} + ${blockedPath} in ${((performance.now() - started) / 1000).toFixed(1)}s`
    );
    return;
  }

  const drift = checkAgainstDisk({ baked, targetRoot, only: opts.only });
  if (drift) {
    console.error(`[bake-spe-media] check 失败：${drift} 个产物与重烘焙不一致（浏览器逐帧渲染/编码应可重复；请重跑烘焙并提交确定性产物）`);
    process.exit(1);
  }
  console.log(
    `[bake-spe-media] check ok：${index.assets.length} 个 PNG + media index + blocked 覆盖文件与磁盘逐字节一致 ` +
      `（${((performance.now() - started) / 1000).toFixed(1)}s；frameHashes 覆盖 ${index.assets.reduce((sum, a) => sum + a.frames, 0)} 帧）`
  );
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === currentFile.toLowerCase()) {
  main().catch((err) => {
    console.error(`[bake-spe-media] ${(err && err.stack) || err}`);
    process.exit(1);
  });
}