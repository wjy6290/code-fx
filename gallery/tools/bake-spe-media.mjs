#!/usr/bin/env node
// 烘焙 Shader Particle Engine（SPE）14 条画廊离线动画帧（gallery/media/shader-particle-engine/*.png +
// gallery/sources/media-shader-particle-engine.json），并把该来源全部 14 条 catalog 条目的离线覆盖结论写进
// gallery/coverage/candidates-shader-particle-engine.json（当前 blocked 为空集：13 条加载固定版本
// examples/*.html；presets/wheres-the-floor 是裸 SPE.Emitter 选项对象，由烘焙器按固定参数生成宿主页面出帧）。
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
//   - <checkout>/presets/WheresTheFloor.js —— 唯一的官方 preset：裸 SPE.Emitter 选项对象（引用 THREE.Vector3/
//                                          Color，无 <canvas>/无场景/无动画循环，不能单独当页面加载）。烘焙器读取
//                                          其原文，按固定相机/渲染器/SPE.Group 参数生成宿主页（内存中，虚拟路径
//                                          /__host/wheres-the-floor.html），把对象字面量原样传给 new SPE.Emitter；
//                                          纹理用同检出 examples/img/smokeparticle.png（128×128，软烟点精灵）；
//   - <checkout>/build/SPE.min.js       —— 固定版本运行时，只在烘焙时由本地静态服务器提供，不复制进本仓库；
//   - <checkout>/LICENSE                —— MIT 全文写进 media index。
//   核对 HEAD == PINNED_COMMIT（05c3cbfdb44dff33b7b597452f81c0216da96e59）。
//
// 渲染：本机 headless Chrome（CHROME_PATH 可覆盖，默认 Windows 安装路径）+ CDP（--remote-debugging-port=0），
//   示例页/宿主页由进程内 127.0.0.1 静态服务器提供（只读 checkout；examples/runtimeChanging.html 里指向 cdnjs 的
//   dat.GUI <script> 在服务时替换为**同一固定版本检出内**的 examples/js/dat.gui.min.js，其余字节不变；自定义宿主页
//   由烘焙器在内存里生成，只按固定虚拟路径 /__host/wheres-the-floor.html 提供，不落盘）。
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
//   blocked 覆盖：14 条 catalog 条目当前都有离线媒体（13 个示例页 + 1 个自生成宿主页），因此 candidates 文件的
//     entries 为空数组、blockedUids 为空；文件仍按 {uid,projectId,outcome,reason,checkedInputs,previewUrl,observed}
//     契约生成（--check 比对空集与 summary 归账）。若未来出现无法出帧的条目，理由必须基于实际文件内容与目录清单，
//     而不是“未烘焙/未内置运行时”。
//
// 依赖：Node 内置模块（fs/path/os/zlib/crypto/http/url/child_process）+ Node 25 自带的 fetch/WebSocket；
//   PNG 编解码复用 gallery/tools/bake-canvas-confetti.mjs 导出的纯函数（decodePng/encodeStripPng/...）。
// 许可：烘焙的是 SPE（MIT, Copyright (C) 2015 Luke Moody）的示例页参数与预渲染帧；上游源码/贴图不复制进
//   本仓库，只提交预渲染帧 + 许可全文/署名。
// 可重复性：固定 seed + 虚拟时钟 + 固定 Chrome 启动参数 + 固定 zlib 参数，且不写时间戳；同一机器/同一 Chrome
//   版本下重复烘焙字节一致（--check 验证）。跨 Chrome/OS 因 WebGL 软件光栅化与 canvas 缩放实现差异，帧像素可能
//   不同（--check 会如实失败），这是浏览器烘焙类资产的已知边界。

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
/** 单条自定义媒体的字节上限（presets/wheres-the-floor 任务口径：≤2 MB）。 */
export const CUSTOM_MEDIA_BYTES = 2 * 1024 * 1024;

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
 * presets/WheresTheFloor.js 的自定义宿主页参数。该 preset 只是 `SPE.Emitter` 的选项对象（引用 THREE.Vector3/
 * Color），仓库里没有任何页面加载它；这里用固定版本 examples/js/THREE-r84.js + build/SPE.min.js 在烘焙器内
 * 生成宿主页（scene/camera/WebGLRenderer/SPE.Group 参数全部写死），把 preset 原文作为对象字面量传给
 * `new SPE.Emitter(options)`，再用示例页相同的 60 Hz 虚拟时钟驱动 rAF 动画并抓帧。所有参数都写进 media index
 * 的 capture.entry/host，测试可逐项复核，保证产帧可追溯且可重复。
 *
 * 参数依据：
 *   - 相机取 3/4 视角（[60,45,125] → 原点）：preset 的 position.spread [100,100,20] 是 BOX 分布，斜看时投影成
 *     一块有厚度的倾斜粒子板（"地板"既视感），比正视更容易在 200×150 缩略帧里辨认体积与运动；
 *   - SPE.Group.scale=560：480×360 下粒子约 2–4 px，兼顾可辨认与 additive 不过曝成纯白块；
 *   - leadSteps=60（1.0 s）起帧、20 帧覆盖 1.1–3.0 s：粒子每秒发射 ~3333 个（10000/maxAge3），
 *     正好展示从 ~1/3 密度涨到满载 10000 的过程；
 *   - 注意：preset 的 color 键出现两次（先 value: Color(0,1,1)，后 spread: Vector3(2,2,2)），按 JS 对象字面量
 *     语义后者覆盖前者。宿主不合并/不修补 preset，因此实际生效的是白色基色 + RGB spread 2（随机彩色），
 *     capture.host.emitter.applied 如实记录这一生效值，而不是源码第一处字面量的青色。
 */
export const PRESET_HOST = Object.freeze({
  uid: "shader-particle-engine:presets/wheres-the-floor",
  sourceId: "presets/wheres-the-floor",
  mediaId: "wheres-the-floor",
  sourcePath: "presets/WheresTheFloor.js",
  /** 宿主页虚拟 URL 路径（只在烘焙期的本地回环服务器上存在，不落盘、不进仓库）。 */
  pagePath: "/__host/wheres-the-floor.html",
  title: "SPE bake: presets/wheres-the-floor",
  /** 宿主页只加载固定版本检出内的这两个运行时文件（同 13 个示例页的 THREE r84 + SPE.min.js）。 */
  runtimeFiles: Object.freeze(["examples/js/THREE-r84.js", "build/SPE.min.js"]),
  texturePath: "examples/img/smokeparticle.png",
  camera: Object.freeze({ fov: 55, near: 0.1, far: 10000, position: Object.freeze([60, 45, 125]), lookAt: Object.freeze([0, 0, 0]) }),
  renderer: Object.freeze({ clearColor: 0x000000, clearAlpha: 1, pixelRatio: 1 }),
  group: Object.freeze({
    texture: "examples/img/smokeparticle.png",
    blending: "AdditiveBlending",
    scale: 560,
    hasPerspective: true,
    colorize: true,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  }),
  leadSteps: 60,
  captureNote:
    "presets/WheresTheFloor.js 是裸 SPE.Emitter 选项对象；宿主页由烘焙器按固定 scene/camera/renderer/SPE.Group 参数生成，加载固定版本 THREE r84 + SPE.min.js 离线播放",
});

/**
 * 13 个候选 UID → 示例页 + 1 个自定义宿主页（presets/wheres-the-floor）。`leadSteps` 是开始抓帧前空跑的虚拟
 * 步数（60 Hz）：连续发射的示例留 1.5 s 让粒子铺开；explosion 是一次性爆发（无 duration），0.5 s 时冲击波最完整。
 * sourcePath 即 catalog 里的固定版本路径（examples/*.html 或 presets/WheresTheFloor.js）；`page` 为浏览器加载的
 * URL 路径：示例页是检出相对路径，自定义宿主页是 /__host/... 虚拟路径（kind="custom"）。`mediaId` 是帧条文件名
 * （默认同 sourceId；preset 的 sourceId 含 "/"，落盘为 wheres-the-floor.png）。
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
  {
    sourceId: PRESET_HOST.sourceId,
    mediaId: PRESET_HOST.mediaId,
    sourcePath: PRESET_HOST.sourcePath,
    page: PRESET_HOST.pagePath,
    kind: "custom",
    leadSteps: PRESET_HOST.leadSteps,
    captureNote: PRESET_HOST.captureNote,
  },
]);

/** `sourceId` → 固定版本源文件路径（示例页即页面路径；preset 是 presets/WheresTheFloor.js）。 */
export function assetSourcePath(asset) {
  return asset.sourcePath || asset.page;
}

/** `sourceId` → 帧条文件名（不含目录/扩展名）。 */
export function assetMediaId(asset) {
  return asset.mediaId || asset.sourceId;
}

/** 浏览器加载的 URL 路径：示例页 `/examples/...`；自定义宿主页是虚拟的 `/__host/...`。 */
export function assetPagePath(asset) {
  return asset.kind === "custom" ? asset.page : `/${asset.page}`;
}

/** 本来源里没有示例页、无法出帧的 catalog 条目；14/14 条目都有离线媒体，当前为空集。 */
export const BLOCKED_USIDS = Object.freeze([]);

const ATTRIBUTION =
  "Shader Particle Engine（SPE）© 2015 Luke Moody（https://github.com/squarefeet/ShaderParticleEngine），MIT License。" +
  "帧条由 gallery/tools/bake-spe-media.mjs 在 headless Chrome 中离线烘焙：13 条加载固定版本 examples/*.html 示例页，" +
  "presets/WheresTheFloor.js 则按固定参数生成宿主页（scene/PerspectiveCamera/WebGLRenderer/SPE.Group/Emitter + " +
  "examples/img/smokeparticle.png 纹理，虚拟路径 /__host/wheres-the-floor.html）并把预设对象原样传给 SPE.Emitter；" +
  "Math.random 固定为 mulberry32 种子，Date.now/performance.now/requestAnimationFrame/setTimeout/setInterval " +
  "由 60 Hz 虚拟时钟驱动，480×360 渲染画布逐帧降采样到 200×150；页面由本地回环静态服务器提供，" +
  "Fetch 域拦截一切非本地请求（不联网），examples/runtimeChanging.html 里指向 cdnjs 的 dat.GUI 在服务时替换为" +
  "同一固定版本检出内的 examples/js/dat.gui.min.js。上游源码、vendored THREE r84、SPE 运行时与 img/ 贴图只在" +
  "烘焙时读取，不复制、不重新分发进本仓库，仓库内只提交预渲染帧与许可全文/署名。";

// ---- 固定版本检出 ---------------------------------------------------------

const REQUIRED_FILES = [
  ...REQUIRED_RUNTIME_FILES,
  ...ASSETS.map((asset) => assetSourcePath(asset)),
  PRESET_HOST.texturePath,
];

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
 * 14 条候选（13 个示例页 + 1 个自生成宿主页 preset）+ 0 条 blocked 必须与 catalog 条目一一对应；
 * catalog commit 必须等于固定版本。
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
    const sourcePath = assetSourcePath(asset);
    if (effect.sourcePath !== sourcePath) {
      throw new Error(`${PROJECT_ID}:${id}: catalog sourcePath ${effect.sourcePath} 与固定版本源文件 ${sourcePath} 不一致`);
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
 * 启动 127.0.0.1 只读静态服务器。文件只在 checkout 内读取，另外允许 `virtualPages`（URL 路径 → 内存 HTML）
 * 提供烘焙器生成的自定义宿主页；只对 runtimeChanging.html 做一次已知的 URL 替换（同版本 dat.GUI 本地副本），
 * 其余文件字节原样返回。返回 { origin, port, close(), rewrites, virtual }。
 */
export async function startStaticServer({ checkoutDir, virtualPages = new Map() }) {
  const checkoutRoot = resolve(checkoutDir);
  const rewrites = { runtimeChanging: 0 };
  const virtual = { served: 0 };
  const server = createServer((req, res) => {
    try {
      const urlPath = decodeURIComponent(String(req.url || "/").split("?")[0]);
      if (virtualPages.has(urlPath)) {
        virtual.served++;
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(Buffer.from(virtualPages.get(urlPath), "utf8"));
        return;
      }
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
    virtual,
    close: () => new Promise((resolveClose) => server.close(() => resolveClose())),
  };
}

// ---- 自定义宿主页（presets/WheresTheFloor.js 是裸 SPE.Emitter 选项对象） ----

/** PNG 尺寸/colorType 直接读 IHDR（smokeparticle.png 是 colorType 4，通用解码器只支持 2/3/6）。 */
function pngIhdr(buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), colorType: buffer[25] };
}

/**
 * 宿主页的固定参数（写进 media index 的 capture.host，并原样注入页面，保证记录与页面一致）。
 * 只描述宿主外壳：preset 的对象字面量原样传给 SPE.Emitter，不在宿主里覆写预设字段。
 */
export function presetHostConfig(config = PRESET_HOST) {
  return {
    viewport: [VIEWPORT_WIDTH, VIEWPORT_HEIGHT],
    scene: { type: "THREE.Scene", clearColor: "#000000", clearAlpha: 1 },
    camera: {
      type: "THREE.PerspectiveCamera",
      fov: config.camera.fov,
      aspect: VIEWPORT_WIDTH / VIEWPORT_HEIGHT,
      near: config.camera.near,
      far: config.camera.far,
      position: [...config.camera.position],
      lookAt: [...config.camera.lookAt],
    },
    renderer: {
      type: "THREE.WebGLRenderer",
      antialias: false,
      preserveDrawingBuffer: false,
      pixelRatio: config.renderer.pixelRatio,
      size: [VIEWPORT_WIDTH, VIEWPORT_HEIGHT],
      clearColor: "#000000",
      clearAlpha: config.renderer.clearAlpha,
    },
    group: {
      type: "SPE.Group",
      texturePath: config.texturePath,
      blending: config.group.blending,
      scale: config.group.scale,
      hasPerspective: config.group.hasPerspective,
      colorize: config.group.colorize,
      transparent: config.group.transparent,
      depthWrite: config.group.depthWrite,
      depthTest: config.group.depthTest,
    },
    emitter: {
      constructor: "SPE.Emitter",
      optionsSource: config.sourcePath,
      optionsApplication: "presets/WheresTheFloor.js 原文作为对象字面量求值后直接作为 options 传给 new SPE.Emitter(options)",
    },
    animation:
      "setTimeout(animate, 0) + requestAnimationFrame(animate) 由 60 Hz 虚拟时钟驱动；THREE.Clock.getDelta() 的 dt 传给 SPE.Group.tick(dt)",
    clock: "THREE.Clock (performance.now 由虚拟时钟接管)",
    randomness: "Math.random 由 mulberry32 + 固定 seed 接管",
  };
}

/**
 * 生成 presets/WheresTheFloor.js 的宿主页 HTML（不落盘，只由本地回环静态服务器按虚拟路径提供）。
 * 页面顺序：THREE r84 → SPE.min.js → preset 对象字面量 → 场景/渲染循环。preset 原文不变地嵌入，
 * 因此 host HTML 的 SHA256 同时覆盖宿主参数与 preset 文本。
 */
export function buildPresetHostPage({ presetSource, config = PRESET_HOST }) {
  const source = normalizeLf(String(presetSource));
  const trimmed = source.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
    throw new Error(`${PROJECT_ID}: ${config.sourcePath} 不是以 { 开头/} 结尾的对象字面量`);
  }
  if (source.includes("</script")) throw new Error(`${PROJECT_ID}: ${config.sourcePath} 含有 </script，无法安全嵌入宿主页`);
  const host = presetHostConfig(config);
  const escape = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escape(config.title)}</title>
<style>html, body { margin: 0; padding: 0; background: #000; overflow: hidden; } canvas { display: block; }</style>
</head>
<body>
<script src="../examples/js/THREE-r84.js"></script>
<script src="../build/SPE.min.js"></script>
<script>
/* ${config.sourcePath}（固定版本原文；作为对象字面量求值后原样传给 new SPE.Emitter） */
var __spePresetOptions = (
${source}
);
</script>
<script>
(function () {
  "use strict";
  var HOST = ${JSON.stringify(host, null, 2)};
  var clearColor = parseInt(HOST.scene.clearColor.slice(1), 16);
  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(
    HOST.camera.fov,
    HOST.camera.aspect,
    HOST.camera.near,
    HOST.camera.far
  );
  camera.position.set.apply(camera.position, HOST.camera.position);
  camera.lookAt(new THREE.Vector3().fromArray(HOST.camera.lookAt));
  var renderer = new THREE.WebGLRenderer({
    antialias: HOST.renderer.antialias,
    preserveDrawingBuffer: HOST.renderer.preserveDrawingBuffer
  });
  renderer.setPixelRatio(HOST.renderer.pixelRatio);
  renderer.setSize(HOST.renderer.size[0], HOST.renderer.size[1]);
  renderer.setClearColor(clearColor, HOST.renderer.clearAlpha);
  document.body.appendChild(renderer.domElement);
  var group = new SPE.Group({
    texture: { value: THREE.ImageUtils.loadTexture("../" + HOST.group.texturePath) },
    blending: THREE[HOST.group.blending],
    scale: HOST.group.scale,
    hasPerspective: HOST.group.hasPerspective,
    colorize: HOST.group.colorize,
    transparent: HOST.group.transparent,
    depthWrite: HOST.group.depthWrite,
    depthTest: HOST.group.depthTest
  });
  var emitter = new SPE.Emitter(__spePresetOptions);
  group.addEmitter(emitter);
  scene.add(group.mesh);
  var clock = new THREE.Clock();
  function render(dt) {
    group.tick(dt);
    renderer.render(scene, camera);
  }
  function animate() {
    requestAnimationFrame(animate);
    render(clock.getDelta());
  }
  window.__speHost = {
    kind: "generated-host-page",
    sourcePath: HOST.emitter.optionsSource,
    texturePath: HOST.group.texturePath,
    scene: scene,
    camera: camera,
    renderer: renderer,
    group: group,
    emitter: emitter,
    host: HOST
  };
  setTimeout(animate, 0);
})();
</script>
</body>
</html>
`;
}

/**
 * 读取固定版本 preset 并生成宿主页。返回 { html, bytes, sha256, preset, texture }，全部写进 media index 的
 * capture.entry（宿主页不落盘；sha256 让媒体索引可被测试/人工按固定版本输入重新计算复核）。
 */
export function buildCustomPage({ checkout, asset, config = PRESET_HOST }) {
  if (!asset || asset.kind !== "custom" || asset.sourceId !== config.sourceId) {
    throw new Error(`${PROJECT_ID}: ${asset && asset.sourceId}: 未知的自定义宿主页（只支持 ${config.sourceId}）`);
  }
  const sourcePath = assetSourcePath(asset);
  const presetBuffer = readFileSync(join(checkout.dir, sourcePath));
  const html = buildPresetHostPage({ presetSource: presetBuffer.toString("utf8"), config });
  const htmlBuffer = Buffer.from(html, "utf8");
  const textureBuffer = readFileSync(join(checkout.dir, config.texturePath));
  const texture = pngIhdr(textureBuffer);
  return {
    html,
    bytes: htmlBuffer.length,
    sha256: sha256Hex(htmlBuffer),
    preset: { path: sourcePath, bytes: presetBuffer.length, sha256: sha256Hex(presetBuffer) },
    texture: { path: config.texturePath, bytes: textureBuffer.length, sha256: sha256Hex(textureBuffer), ...texture },
  };
}

/** 生成全部自定义宿主页：{ virtualPages: Map<urlPath, html>, built: Map<sourceId, buildCustomPage 结果> }。 */
export function buildCustomPages({ checkout }) {
  const virtualPages = new Map();
  const built = new Map();
  for (const asset of ASSETS) {
    if (asset.kind !== "custom") continue;
    const page = buildCustomPage({ checkout, asset });
    virtualPages.set(assetPagePath(asset), page.html);
    built.set(asset.sourceId, page);
  }
  return { virtualPages, built };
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

/** 页面里读取已应用 preset 的实际 SPE.Emitter 参数（证明选项对象确实传给了 emitter，而不是只做静态记录）。 */
const APPLIED_EMITTER_SCRIPT = `(function () {
  "use strict";
  var e = window.__speHost && window.__speHost.emitter;
  if (!e) return { error: "宿主页没有暴露 __speHost.emitter" };
  function f(x) { return Number(x); }
  function vec(v) { return v ? [f(v.x), f(v.y), f(v.z)] : null; }
  function arr(a) { return Array.isArray(a) ? Array.prototype.map.call(a, f) : [f(a)]; }
  function colors(a) { return Array.prototype.map.call(a, function (c) { return [f(c.r), f(c.g), f(c.b)]; }); }
  function vecs(a) { return Array.prototype.map.call(a, vec); }
  return {
    constructor: "SPE.Emitter",
    particleCount: f(e.particleCount),
    maxAge: { value: f(e.maxAge._value), spread: f(e.maxAge._spread) },
    position: { distribution: f(e.position._distribution), value: vec(e.position._value), spread: vec(e.position._spread) },
    velocity: { distribution: f(e.velocity._distribution), value: vec(e.velocity._value), spread: vec(e.velocity._spread) },
    wiggle: { value: f(e.wiggle._value), spread: f(e.wiggle._spread) },
    rotation: { angle: f(e.rotation._angle), axis: vec(e.rotation._axis), static: !!e.rotation._static },
    size: { value: arr(e.size._value), spread: arr(e.size._spread) },
    opacity: { value: arr(e.opacity._value), spread: arr(e.opacity._spread) },
    color: { value: colors(e.color._value), spread: vecs(e.color._spread) },
    alive: !!e.alive
  };
})()`;

/**
 * 渲染单个页面（固定版本示例页或烘焙器生成的自定义宿主页）→ 返回解码后的逐帧 RGBA（200×150）。
 * 每页导航 + 等加载 + 等贴图 + 同步虚拟时钟抓帧；页面 JS 异常/非本地请求都会抛错。
 * 自定义宿主页额外读取 SPE.Emitter 的实际参数（applied）作为 preset 生效证据。
 */
async function renderAssetInBrowser({ cdp, origin, asset, pageState }) {
  const pagePath = assetPagePath(asset);
  const url = `${origin}${pagePath}`;
  const framesCount = asset.frames || FRAMES;
  pageState.resetForPage(asset.sourceId);
  await cdp.send("Page.navigate", { url });
  const { images } = await waitForPage({ cdp });
  const pageInfo = await cdp.evaluateJson(
    "({ title: document.title, canvases: Array.prototype.map.call(document.querySelectorAll('canvas'), function (c) { return { width: c.width, height: c.height }; }) })",
    10000
  );
  let applied = null;
  if (asset.kind === "custom") {
    applied = await cdp.evaluateJson(APPLIED_EMITTER_SCRIPT, 30000);
    if (applied && applied.error) throw new Error(`宿主页 ${pagePath} 没有把 preset 传给 SPE.Emitter：${applied.error}`);
  }
  const payload = await cdp.evaluateJson(captureScript({ leadSteps: asset.leadSteps, frames: framesCount }), 300000);
  if (payload.error) throw new Error(`页面 ${pagePath} 抓帧失败：${payload.error}`);
  if (!Array.isArray(payload.frames) || payload.frames.length !== framesCount) {
    throw new Error(`页面 ${pagePath} 只产出 ${payload.frames && payload.frames.length} 帧，期望 ${framesCount}`);
  }
  if (payload.canvas.width !== VIEWPORT_WIDTH || payload.canvas.height !== VIEWPORT_HEIGHT) {
    throw new Error(`页面 ${pagePath} 渲染画布 ${payload.canvas.width}×${payload.canvas.height}，期望 ${VIEWPORT_WIDTH}×${VIEWPORT_HEIGHT}`);
  }
  const frames = payload.frames.map((dataUrl, frameIndex) => {
    const comma = dataUrl.indexOf(",");
    if (comma < 0 || !dataUrl.startsWith("data:image/png;base64,")) throw new Error(`${pagePath}: 第 ${frameIndex} 帧不是 PNG data URL`);
    const decoded = decodePng(Buffer.from(dataUrl.slice(comma + 1), "base64"));
    if (decoded.width !== WIDTH || decoded.height !== HEIGHT) throw new Error(`${pagePath}: 第 ${frameIndex} 帧尺寸 ${decoded.width}×${decoded.height}`);
    return decoded.rgba;
  });
  const error = pageState.consumeError(asset.sourceId);
  if (error) throw new Error(`页面 ${pagePath} 出现 JS 异常：${error}`);
  return { frames, pageInfo, images, applied };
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

// ---- candidates 覆盖文件（blocked 当前为空集） ------------------------------

/**
 * 生成本来源的 blocked 覆盖条目。14/14 catalog 条目的离线媒体都已产出（13 个 examples 示例页 + 1 个按固定
 * 参数生成宿主页的 preset），因此 blocked 为空数组。若未来出现无法出帧的条目，需要在 BLOCKED_USIDS 登记并在这里
 * 补基于实际文件内容/目录清单的 checkedInputs 证据（不允许“未烘焙/未内置运行时”之类的空泛理由）。
 */
export function buildBlockedEntries() {
  if (BLOCKED_USIDS.length) {
    throw new Error(`${PROJECT_ID}: BLOCKED_USIDS 非空（${BLOCKED_USIDS.join(",")}），请补 checkedInputs 证据生成逻辑`);
  }
  return [];
}

/** candidates 覆盖文件 JSON（确定性：无时间戳）。 */
export function buildBlockedFile() {
  const entries = buildBlockedEntries();
  const covered = new Set(entries.map((entry) => entry.uid));
  return {
    projectId: PROJECT_ID,
    generator: BAKER_REL,
    scope:
      "catalog/references.json 中本项目全部 14 条条目的离线媒体/blocked 归账（13 个固定版本 examples 示例页 + " +
      "presets/WheresTheFloor.js 自生成宿主页；当前 blocked 为空集）",
    candidateUids: ASSETS.map((asset) => `${PROJECT_ID}:${asset.sourceId}`),
    entries,
    summary: {
      catalogEffects: ASSETS.length,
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
 * 烘焙全部 14 条 SPE 帧条（13 个固定版本示例页 + 1 个自生成宿主页 preset）+ media index + candidates 覆盖文件。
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
  for (const asset of selected) sourceSha.set(asset.sourceId, sha256Hex(readFileSync(join(checkout.dir, assetSourcePath(asset)))));
  // 自定义宿主页在内存里生成（preset 原文 + 固定宿主参数），由本地回环服务器按虚拟路径提供，不落盘。
  const customPages = buildCustomPages({ checkout });

  const server = await startStaticServer({ checkoutDir: checkout.dir, virtualPages: customPages.virtualPages });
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
      const framesCount = asset.frames || FRAMES;
      const sampleTimes = sampleTimesMs({ leadSteps: asset.leadSteps, frames: framesCount });
      const pagePath = assetPagePath(asset);
      log(
        `[${index}/${selected.length}] ${asset.sourceId} ← ${pagePath} · ${framesCount}f @${FPS}fps · lead ${asset.leadSteps} steps (${(
          asset.leadSteps / SIM_HZ
        ).toFixed(2)}s)`
      );
      const { frames, images, applied } = await renderAssetInBrowser({ cdp: browser.cdp, origin: server.origin, asset, pageState });
      const encoded = encodeStripPng(WIDTH, HEIGHT, frames);
      const frameHashes = hashRgbaFrames(frames);
      const metrics = assertRealAnimation({ sourceId: asset.sourceId, frames, frameHashes });
      for (const [i, image] of images.entries()) {
        if (!image.complete || !image.naturalWidth) throw new Error(`${PROJECT_ID}:${asset.sourceId}: 第 ${i} 张贴图加载异常`);
      }
      if (asset.kind === "custom" && encoded.buffer.length > CUSTOM_MEDIA_BYTES) {
        throw new Error(
          `${PROJECT_ID}:${asset.sourceId}: 帧条 ${encoded.buffer.length} 字节超过自定义媒体上限 ${CUSTOM_MEDIA_BYTES}（2 MiB）`
        );
      }
      const customPage = asset.kind === "custom" ? customPages.built.get(asset.sourceId) : null;
      const hostConfig = customPage ? presetHostConfig() : null;
      const relativeFile = `${MEDIA_DIR}/${assetMediaId(asset)}.png`;
      pngs.set(asset.sourceId, encoded.buffer);
      totalBytes += encoded.buffer.length;
      const record = {
        uid: `${PROJECT_ID}:${asset.sourceId}`,
        sourceId: asset.sourceId,
        name: catalogEffect.name,
        sourcePath: assetSourcePath(asset),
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
          pagePath: assetSourcePath(asset),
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
          ...(customPage
            ? {
                entry: {
                  kind: "generated-host-page",
                  pagePath,
                  virtual: true,
                  sha256: customPage.sha256,
                  bytes: customPage.bytes,
                  runtimeFiles: [...PRESET_HOST.runtimeFiles],
                  preset: customPage.preset,
                  texture: customPage.texture,
                },
                host: {
                  ...hostConfig,
                  emitter: { ...hostConfig.emitter, applied },
                },
              }
            : {}),
        },
      };
      assets.push(record);
      log(
        `      ${String(frames.length).padStart(2)}f · ${(encoded.buffer.length / 1024).toFixed(1)} KB · colorType ${encoded.colorType} · ` +
          `有内容帧 ${metrics.nonEmpty}/${frames.length} · 不同帧 ${metrics.distinct} · 画布 ${payloadCanvas(record)}` +
          (customPage ? " · 自生成宿主页" : "")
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
      customHost:
        "presets/WheresTheFloor.js is a bare SPE.Emitter options object; the baker generates a host page in memory (fixed " +
        "scene/PerspectiveCamera/WebGLRenderer/SPE.Group parameters, examples/img/smokeparticle.png texture, pinned " +
        "examples/js/THREE-r84.js + build/SPE.min.js), serves it at the virtual path /__host/wheres-the-floor.html from the " +
        "local loopback server, and passes the preset literal to new SPE.Emitter(options)",
    },
    coverage: {
      catalogEffects: effects.length,
      candidates: ASSETS.length,
      offlineMedia: assets.length,
      blocked: BLOCKED_USIDS.length,
    },
    assets,
  };
  const blockedFile = buildBlockedFile();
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
      `[bake-spe-media] wrote ${mediaDir}/*.png + ${indexPath} + candidates ${blockedPath} in ${((performance.now() - started) / 1000).toFixed(1)}s`
    );
    return;
  }

  const drift = checkAgainstDisk({ baked, targetRoot, only: opts.only });
  if (drift) {
    console.error(`[bake-spe-media] check 失败：${drift} 个产物与重烘焙不一致（浏览器逐帧渲染/编码应可重复；请重跑烘焙并提交确定性产物）`);
    process.exit(1);
  }
  console.log(
    `[bake-spe-media] check ok：${index.assets.length} 个 PNG + media index + 候选清单（blocked 空集）与磁盘逐字节一致 ` +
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