#!/usr/bin/env node
// 烘焙 Proton（https://github.com/drawcall/Proton，MIT）固定版本 36 个 example 的画廊离线动画帧。
//
//   node gallery/tools/bake-proton-media.mjs --checkout <共享 refs 父目录> [--out <worktree>]   # 抓帧并写盘
//   node gallery/tools/bake-proton-media.mjs --check [--checkout ...]                         # 只读校验已提交产物
//
// 产物：
//   gallery/media/proton/<sourceId>.png       横向 PNG 帧条（每帧宽 ≤200）
//   gallery/sources/media-proton.json         media index（repo/commit/license/licenseText/attribution + assets）
//   gallery/coverage/candidates-proton.json   本批候选的 blocked 结论（若全部成功则 candidates 为空）
//
// 采样方式（与 --check 解耦）：
//   * 固定版本 checkout 只读；本地 Node http 服务器绑定 127.0.0.1，headless Chrome 加载 example/**/*.html。
//     Proton 示例页写死 `<script src="//localhost:3001/build/proton.web.js">`，服务器只在内存里把该前缀
//     改写为同源 `/build/proton.web.js`（不修改检出）。CDP Fetch 拦截所有非本地请求，保证完全离线。
//   * Page.captureScreenshot 按 canvas clip 以固定墙钟间隔抓帧；需要鼠标交互的示例由 CDP
//     Input.dispatchMouseEvent 合成指针轨迹/按住/点击（方案逐条记录在资产的 input / sampling 字段）。
//   * 每帧面积平均降采样到目标宽度（缺省 200；高度按 canvas 比例），横向拼接。
//   * 截图采样不要求逐字节可重复（真实 Canvas/WebGL 渲染有抖动）；--check 只校验已提交 PNG 的尺寸/字节/
//     colorType/逐帧 frameHashes、media index 契约、固定 commit/许可/源文件 sha256、blocked 结论与预算。
//
//   `--check` 退出码：0 通过；1 有校验失败；2 参数错误。

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MAX_FRAMES,
  MODULE_ROOT,
  TARGET_WIDTH,
  checkOutputs,
  normalizeLf,
  readCatalogProject,
  runBake,
} from "./bake-browser-media.mjs";
import { PROTON_ASSET_OVERRIDES, PROTON_REPLACEMENT_CREDITS } from "./generated-assets.mjs";

export const PROJECT_ID = "proton";
export const REPO = "https://github.com/drawcall/Proton";
export const PINNED_COMMIT = "b4fdef5e5416d70a788978bec0fb4a1be26514b4";
export const LICENSE_ID = "MIT";
export const LICENSE_PATH = "LICENSE";
export const CHECKOUT_ENV = "PROTON_CHECKOUT";
export const FETCH_CMD = `git clone ${REPO}.git work/reference/proton && git -C work/reference/proton checkout ${PINNED_COMMIT}`;

export const MEDIA_DIR = "gallery/media/proton";
export const INDEX_FILE = "gallery/sources/media-proton.json";
export const COVERAGE_FILE = "gallery/coverage/candidates-proton.json";
export const BAKER_REL = "gallery/tools/bake-proton-media.mjs";
export const BAKER_CMD = "node gallery/tools/bake-proton-media.mjs";

export const FPS = 12;
export const FRAME_COUNT = 24;
export const SETTLE_MS = 2000;
/** 帧条量化到 256 色共享调色板（索引 PNG；200px 宽上视觉损失很小，换取体积预算）。 */
export const PALETTE_SIZE = 256;
/**
 * Proton 帧条预算：44 条合计 ≤6 MiB（6,291,456 B），其中 OGL 分配 0.8 MiB（819,200 B），
 * Proton 上限 = 6 MiB - 0.8 MiB = 5,472,256 B。两个 --check 之间由 gallery/test 汇总校验合计。
 */
export const BUDGET_BYTES = 6291456 - 800 * 1024;
export const REQUIRED_FILES = Object.freeze(["example/index.html", "build/proton.web.js", "LICENSE"]);
export const RUNTIME_FILES = Object.freeze(["build/proton.web.js", "LICENSE"]);

const WINDOW_VIEWPORT = Object.freeze({ width: 400, height: 224 });
const FIXED_VIEWPORT = Object.freeze({ width: 1003, height: 760 });

/** 画布随窗口尺寸的示例（默认画布 id 为 testCanvas，个别页面用 canvas）。 */
const windowPage = (sourceId, extra = {}) => ({
  sourceId,
  viewport: { ...WINDOW_VIEWPORT },
  canvasSelector: "canvas#testCanvas",
  capture: "canvas",
  settleMs: SETTLE_MS,
  frameCount: FRAME_COUNT,
  fps: FPS,
  targetWidth: TARGET_WIDTH,
  ...extra,
});

/** 固定 1003×610 画布、画布 id 为 #canvas / #testCanvas 的页面（viewport 用 1003×760 容纳偏移）。 */
const fixedPage = (sourceId, extra = {}) => ({
  sourceId,
  viewport: { ...FIXED_VIEWPORT },
  canvasSelector: "canvas#testCanvas",
  capture: "canvas",
  settleMs: SETTLE_MS,
  frameCount: FRAME_COUNT,
  fps: FPS,
  targetWidth: TARGET_WIDTH,
  ...extra,
});

/**
 * 36 个 catalog 条目 → 固定版本 example 页面与采样方案。
 * input 只加在上游页面本身监听鼠标的示例上：按住触发行为（attraction/force/linebug/eightDiagrams）、
 * 拖动发射器（collisionBall/rotate/repulsion/fireflies/followEmitter/mouseDown）、
 * 点击触发 Tween/脉冲（drugs/fireball/sun/imagezone/bg-particle）。
 * 全量抓 24 帧 @12fps（2s），帧条统一量化到 256 色索引 PNG；写盘前若合计超过项目预算，
 * bakeAssets 会按“当前最大者优先”自动减帧到预算内（保留前 N 帧，fps 不变）。
 */
export const ASSET_SPECS = Object.freeze([
  // 20 帧 200 宽：素材小、画面稀疏
  windowPage("attraction1", { canvasSelector: "canvas#canvas", input: { moves: true, press: true, turns: 1.25, rx: 0.32, ry: 0.26 }, settleMs: 1500 }),
  windowPage("attraction2", { canvasSelector: "canvas#canvas", input: { moves: true, press: true, turns: 1.25, rx: 0.32, ry: 0.26, phase: Math.PI }, settleMs: 1500 }),
  fixedPage("collision", { viewport: { ...FIXED_VIEWPORT }, canvasSelector: "canvas#canvas", settleMs: 2500 }),
  windowPage("collisionBall", { canvasSelector: "canvas#canvas", input: { moves: true, press: true, turns: 1, rx: 0.3, ry: 0.24 }, settleMs: 1500 }),
  windowPage("color", { canvasSelector: "canvas#canvas", settleMs: 1500 }),
  windowPage("circle", { canvasSelector: "canvas#canvas", settleMs: 2000 }),
  windowPage("cyclone", { canvasSelector: "canvas#canvas", settleMs: 2000 }),
  windowPage("force", { canvasSelector: "canvas#canvas", input: { moves: true, press: true, turns: 1.5, rx: 0.3, ry: 0.24 }, settleMs: 1800 }),
  windowPage("star", { input: { moves: true, turns: 1.5, rx: 0.3, ry: 0.26 }, settleMs: 2000 }),
  windowPage("linebug", { input: { moves: true, press: true, turns: 1.5, rx: 0.32, ry: 0.26 }, settleMs: 2000 }),
  windowPage("randomdirft1", { settleMs: 1500 }),
  windowPage("randomdirft2", { settleMs: 2000 }),
  windowPage("randomdirft3", { settleMs: 1800, preloadImages: ["image/bone.png"] }),
  fixedPage("fireflies", { input: { moves: true, turns: 1.5, rx: 0.3, ry: 0.24 }, settleMs: 2500 }),
  windowPage("repulsion", { input: { moves: true, turns: 1.75, rx: 0.34, ry: 0.28 }, settleMs: 2000 }),
  windowPage("rotate", { input: { moves: true, turns: 1.5, rx: 0.3, ry: 0.26 }, settleMs: 500 }),
  fixedPage("testDestroy", {
    extraCss: "body > div:not(#container){display:none!important}",
    settleMs: 2500,
    preloadImages: ["image/fox.png", "image/safari.png", "image/chrome.png"],
  }),
  windowPage("followEmitter", { input: { moves: true, turns: 1.5, rx: 0.32, ry: 0.28 }, settleMs: 1200 }),
  windowPage("mouseDown", { input: { moves: true, press: true, turns: 1.25, rx: 0.3, ry: 0.25 }, settleMs: 1200, preloadImages: ["image/bubble.png"] }),
  windowPage("emitter", { canvasSelector: "canvas#canvas", settleMs: 2000 }),
  windowPage("Spitfire", { settleMs: 2500 }),
  windowPage("fire2", { settleMs: 2500 }),
  windowPage("imagetarget", { settleMs: 2000 }),
  windowPage("spitfires", { settleMs: 2500 }),
  windowPage("bg-particle", { canvasSelector: "canvas#canvas", input: { clicks: [{ frame: 2, fx: 0.62, fy: 0.45 }, { frame: 10, fx: 0.35, fy: 0.55 }] }, settleMs: 1500 }),
  windowPage("bigfire", { settleMs: 2500 }),
  windowPage("bomb", { settleMs: 2500 }),
  fixedPage("drugs", { input: { clicks: [{ frame: 2, fx: 0.5, fy: 0.5 }, { frame: 11, fx: 0.42, fy: 0.46 }] }, settleMs: 2000 }),
  windowPage("eightDiagrams", { input: { moves: true, press: true, turns: 1, rx: 0.25, ry: 0.2 }, settleMs: 2500 }),
  windowPage("fireworks", { settleMs: 3000, frameCount: 24 }),
  windowPage("fireball", { input: { clicks: [{ frame: 1, fx: 0.55, fy: 0.42 }] }, settleMs: 2000 }),
  windowPage("sun", { input: { clicks: [{ frame: 1, fx: 0.55, fy: 0.45 }] }, settleMs: 2000 }),
  windowPage("circlezone", { settleMs: 2500 }),
  windowPage("imagezone", { input: { clicks: [{ frame: 2, fx: 0.5, fy: 0.5 }] }, settleMs: 2500 }),
  fixedPage("bound", { settleMs: 2500 }),
  windowPage("pointzone", { canvasSelector: "canvas#canvas", settleMs: 2000 }),
]);

export const ATTRIBUTION =
  "Proton © drawcall / Proton authors (https://github.com/drawcall/Proton), MIT License。" +
  "帧条由 gallery/tools/bake-proton-media.mjs 在 headless Chrome 中通过 127.0.0.1 本地静态服务器加载固定版本 " +
  "example/**/*.html 采样（CDP Page.captureScreenshot canvas clip，固定间隔；页面写死的 //localhost:3001 运行时路径" +
  "仅在内存中改写为同源静态路径；无任何第三方网络请求）；上游源码不复制进本仓库，仅提交预渲染帧。" +
  "需要鼠标交互的示例（attraction/force/linebug/eightDiagrams/repulsion/rotate/fireflies/collisionBall/" +
  "followEmitter/mouseDown/drugs/fireball/sun/imagezone/bg-particle）使用 CDP Input.dispatchMouseEvent 合成指针事件，" +
  "具体轨迹记录在 media index 各资产的 input 字段。testDestroy 的 Firefox/Safari/Chrome 浏览器图标没有可核实许可/" +
  "商标授权，已用本仓库生成的三个中性图标（CC0-1.0）在内存中替换后烘焙，原始图标未发布；替换记录见 assetCredits。";

export function readLicense(checkoutDir) {
  const licensePath = join(checkoutDir, LICENSE_PATH);
  if (!existsSync(licensePath)) throw new Error(`${PROJECT_ID}: 缺少 ${LICENSE_PATH}`);
  const text = normalizeLf(readFileSync(licensePath, "utf8"));
  if (!text.includes("MIT License") || !text.includes("Permission is hereby granted")) {
    throw new Error(`${PROJECT_ID}: LICENSE 不是预期的 MIT 文本`);
  }
  return text;
}

/** Proton 示例页把运行时路径写死为 //localhost:3001/：只读静态服务器在内存里改写为同源路径。 */
export const REWRITES = Object.freeze([{ from: "//localhost:3001/", to: "/" }]);

export const CONFIG = Object.freeze({
  projectId: PROJECT_ID,
  repo: REPO,
  pinnedCommit: PINNED_COMMIT,
  licenseId: LICENSE_ID,
  requiredFiles: REQUIRED_FILES,
  checkoutEnv: CHECKOUT_ENV,
  defaultSubdir: "proton",
  attribution: ATTRIBUTION,
  generatorRel: BAKER_REL,
  cliCommand: BAKER_CMD,
  mediaDir: MEDIA_DIR,
  indexFile: INDEX_FILE,
  coverageFile: COVERAGE_FILE,
  budgetBytes: BUDGET_BYTES,
  paletteSize: PALETTE_SIZE,
  fps: FPS,
  maxFrames: MAX_FRAMES,
  targetWidth: TARGET_WIDTH,
  runtimeFiles: RUNTIME_FILES,
  rewrites: REWRITES,
  assetOverrides: PROTON_ASSET_OVERRIDES,
  extraIndexProject: { assetCredits: PROTON_REPLACEMENT_CREDITS },
  readLicense,
  assets: ASSET_SPECS,
});

export async function bakeProtonMedia(options = {}) {
  return runBake(CONFIG, options);
}

// ---- CLI ------------------------------------------------------------------

export function parseArgs(argv) {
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

export async function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(`[bake-proton-media] ${err.message}`);
    process.exitCode = 2;
    return;
  }
  if (opts.help) {
    console.log(`用法：${BAKER_CMD} [--check] [--checkout <共享 refs 父目录或 proton 目录>] [--out <worktree>]`);
    return;
  }
  const started = performance.now();
  const kb = (n) => (n / 1024).toFixed(1) + " KB";
  if (opts.check) {
    const catalogProject = readCatalogProject(MODULE_ROOT, PROJECT_ID);
    const result = checkOutputs(CONFIG, {
      root: MODULE_ROOT,
      outRoot: resolve(opts.outDir || MODULE_ROOT),
      checkoutDir: opts.checkoutDir,
      catalogProject,
      byId: new Map(catalogProject.effects.map((effect) => [effect.id, effect])),
      log: (message) => console.log(message),
    });
    for (const problem of result.problems) console.error(`[bake-proton-media] CHECK FAIL ${problem}`);
    const { assets, blocked, totalBytes, totalFrames } = result.summary;
    if (result.problems.length) {
      console.error(`[bake-proton-media] check 失败：${result.problems.length} 个问题`);
      process.exitCode = 1;
      return;
    }
    console.log(
      `[bake-proton-media] check ok：${assets} 个资产 / ${totalFrames} 帧 / ${kb(totalBytes)}；blocked ${blocked} 条；` +
        `${((performance.now() - started) / 1000).toFixed(2)}s`
    );
    return;
  }
  const result = await bakeProtonMedia({
    root: MODULE_ROOT,
    outDir: opts.outDir,
    checkoutDir: opts.checkoutDir,
    check: false,
    log: (message) => console.log(message),
  });
  console.log(
    `[bake-proton-media] ${result.index.assets.length} 个资产 / ${result.blocked.length} 条 blocked / ${kb(result.totalBytes)}；` +
      `checkout ${result.checkout.dir} @ ${result.index.project.commit}；${((performance.now() - started) / 1000).toFixed(1)}s`
  );
  if (result.blocked.length) {
    for (const blocked of result.blocked) console.log(`  blocked ${blocked.uid}: ${blocked.reason}`);
  }
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === currentFile.toLowerCase()) {
  main().catch((err) => {
    console.error(`[bake-proton-media] ${(err && err.stack) || err}`);
    process.exitCode = 1;
  });
}