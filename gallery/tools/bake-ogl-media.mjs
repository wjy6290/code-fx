#!/usr/bin/env node
// 烘焙 OGL（https://github.com/oframe/ogl，Unlicense）固定版本 8 个 examples 的画廊离线动画帧。
//
//   node gallery/tools/bake-ogl-media.mjs --checkout <共享 refs 父目录> [--out <worktree>]   # 抓帧并写盘
//   node gallery/tools/bake-ogl-media.mjs --check [--checkout ...]                          # 只读校验已提交产物
//
// 产物：
//   gallery/media/ogl/<sourceId>.png         横向 PNG 帧条（每帧宽 ≤200，字段见 media index）
//   gallery/sources/media-ogl.json           media index（项目 repo/commit/license/licenseText/attribution + assets）
//   gallery/coverage/candidates-ogl.json     本批候选的 blocked 结论（若全部成功则 candidates 为空）
//
// 采样方式（与 --check 解耦）：
//   * 固定版本 checkout 只读；本地 Node http 服务器绑定 127.0.0.1，headless Chrome 加载 examples/*.html；
//     CDP Fetch 拦截所有非本地请求（保证离线），Page.captureScreenshot 按 canvas clip 以固定墙钟间隔抓帧；
//     需要鼠标交互的示例（mouse-flowmap / gpgpu-particles / post-fluid-distortion）由 CDP
//     Input.dispatchMouseEvent 合成 Lissajous 指针轨迹，具体方案写进每个资产的 input 字段。
//   * 每帧面积平均降采样到 200 宽（高度按 canvas 比例），横向拼接；PNG 编码见 bake-browser-media.mjs。
//   * 截图采样不要求逐字节可重复（真实 WebGL 渲染有抖动）；--check 只校验已提交 PNG 的尺寸/字节/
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

export const PROJECT_ID = "ogl";
export const REPO = "https://github.com/oframe/ogl";
export const PINNED_COMMIT = "385ce65c352c70734a36dc98c787fdd1d30ddb3b";
export const LICENSE_ID = "Unlicense";
export const LICENSE_EVIDENCE_PATH = "README.md";
export const CHECKOUT_ENV = "OGL_CHECKOUT";
export const FETCH_CMD = `git clone ${REPO}.git work/reference/ogl && git -C work/reference/ogl checkout ${PINNED_COMMIT}`;

export const MEDIA_DIR = "gallery/media/ogl";
export const INDEX_FILE = "gallery/sources/media-ogl.json";
export const COVERAGE_FILE = "gallery/coverage/candidates-ogl.json";
export const BAKER_REL = "gallery/tools/bake-ogl-media.mjs";
export const BAKER_CMD = "node gallery/tools/bake-ogl-media.mjs";

/** 抓帧参数（每帧 200 宽；fps 12 = 契约允许的 8-15 区间，24 帧 = 2s 循环）。 */
export const FPS = 12;
export const FRAME_COUNT = 24;
export const SETTLE_MS = 1500;
/** 帧条量化到 256 色共享调色板（索引 PNG；200px 宽上视觉损失很小，换取体积预算）。 */
export const PALETTE_SIZE = 256;
/** OGL 帧条预算（44 条合计 ≤6 MiB 的分配：OGL 0.8 MiB + Proton 5.2 MiB）。 */
export const BUDGET_BYTES = 800 * 1024;

const VIEWPORT = Object.freeze({ width: 400, height: 224 });
const base = (sourceId, extra = {}) => ({
  sourceId,
  sourcePath: `examples/${sourceId}.html`,
  viewport: { ...VIEWPORT },
  canvasSelector: "canvas",
  hideSelectors: [".Info"],
  settleMs: SETTLE_MS,
  frameCount: FRAME_COUNT,
  fps: FPS,
  targetWidth: TARGET_WIDTH,
  ...extra,
});

/**
 * 8 个 catalog 条目 → examples/*.html。输入方案只给上游 demo 本来就监听鼠标的示例：
 *   mouse-flowmap 靠 mousemove 生成流场，gpgpu-particles / post-fluid-distortion 的鼠标位置参与模拟。
 */
export const ASSET_SPECS = Object.freeze([
  base("fresnel"),
  base("gpgpu-particles", {
    input: { moves: true, turns: 1.25, rx: 0.34, ry: 0.28 },
  }),
  base("mouse-flowmap", {
    input: { moves: true, turns: 1.5, rx: 0.3, ry: 0.25, phase: -Math.PI / 2 },
  }),
  base("particles"),
  base("post-bloom"),
  base("post-fluid-distortion", {
    input: { moves: true, turns: 1.75, rx: 0.35, ry: 0.3 },
  }),
  base("post-fxaa"),
  base("wireframe-shader"),
]);

export const ATTRIBUTION =
  "OGL © Nathan Gordon / oframe (https://github.com/oframe/ogl), Unlicense（公有领域）。" +
  "固定版本 385ce65c352c70734a36dc98c787fdd1d30ddb3b 无 LICENSE 文件：README.md「## Unlicense」段内嵌 Unlicense 全文，" +
  "package.json 声明 \"license\": \"Unlicense\"（catalog 亦记录 GitHub API 原始 SPDX 值为 NOASSERTION）。" +
  "帧条由 gallery/tools/bake-ogl-media.mjs 在 headless Chrome 中通过 127.0.0.1 本地静态服务器加载固定版本 " +
  "examples/*.html 采样（CDP Page.captureScreenshot canvas clip，固定间隔；无任何第三方网络请求），上游源码不复制进本仓库，" +
  "仅提交预渲染帧。mouse-flowmap 示例的 water.jpg 纹理在上游页面署名 \"Texture by BerserKitty\" (DeviantArt)，" +
  "wireframe-shader 示例的模型在上游页面署名 \"Model by Google Poly\"；两者随固定版本仓库以 Unlicense 分发，帧条仅作为示例预览。" +
  "8 个示例的交互演示参数由上游页面代码原样驱动，交互示例的合成鼠标轨迹记录在各资产 input 字段。";

/** 示例页里来自第三方、上游页面已署名的素材（写进 media index，便于画廊许可区展示）。 */
export const ASSET_CREDITS = Object.freeze([
  {
    title: "Seamless Cartoon styled Water Texture",
    creator: "BerserKitty",
    sourceUrl: "https://www.deviantart.com/berserkitty/art/Seamless-Cartoon-styled-Water-Texture-743787929",
    usedIn: "mouse-flowmap",
    basis: "上游 examples/mouse-flowmap.html 页面内明示署名；素材随固定版本 OGL 仓库以 Unlicense 分发。",
  },
  {
    title: "Goat model (Google Poly)",
    creator: "Google Poly",
    sourceUrl: "https://poly.google.com/",
    usedIn: "wireframe-shader",
    basis: "上游 examples/wireframe-shader.html 页面内明示 'Model by Google Poly'；模型随固定版本 OGL 仓库分发。",
  },
]);

/** 校验运行依赖文件是否齐全（不含许可文件时也要给出清晰错误）。 */
export const REQUIRED_FILES = Object.freeze(["examples/particles.html", "src/index.js", "README.md"]);
export const RUNTIME_FILES = Object.freeze(["src/index.js", "README.md"]);

/** 从固定版本 README.md 的「## Unlicense」段提取 Unlicense 全文（该版本仓库没有 LICENSE 文件）。 */
export function extractUnlicense(readmeText) {
  const text = normalizeLf(readmeText);
  const marker = "## Unlicense";
  const start = text.indexOf(marker);
  if (start < 0) throw new Error(`${PROJECT_ID}: README.md 里找不到「## Unlicense」段`);
  const bodyStart = text.indexOf("\n", start) + 1;
  const rest = text.slice(bodyStart);
  const nextHeading = rest.search(/\n## /);
  const section = (nextHeading >= 0 ? rest.slice(0, nextHeading) : rest).trim();
  if (!section.startsWith("This is free and unencumbered software released into the public domain.")) {
    throw new Error(`${PROJECT_ID}: README.md 的 Unlicense 段内容不符合预期`);
  }
  if (!section.includes("For more information, please refer to <https://unlicense.org>")) {
    throw new Error(`${PROJECT_ID}: README.md 的 Unlicense 段缺少结尾链接`);
  }
  return section + "\n";
}

export function readLicense(checkoutDir) {
  const readmePath = join(checkoutDir, LICENSE_EVIDENCE_PATH);
  if (!existsSync(readmePath)) throw new Error(`${PROJECT_ID}: 缺少 ${LICENSE_EVIDENCE_PATH}`);
  return extractUnlicense(readFileSync(readmePath, "utf8"));
}

export const CONFIG = Object.freeze({
  projectId: PROJECT_ID,
  repo: REPO,
  pinnedCommit: PINNED_COMMIT,
  licenseId: LICENSE_ID,
  requiredFiles: REQUIRED_FILES,
  checkoutEnv: CHECKOUT_ENV,
  defaultSubdir: "ogl",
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
  readLicense,
  assets: ASSET_SPECS,
  extraIndexProject: { assetCredits: ASSET_CREDITS },
});

export async function bakeOglMedia(options = {}) {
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
    console.error(`[bake-ogl-media] ${err.message}`);
    process.exitCode = 2;
    return;
  }
  if (opts.help) {
    console.log(`用法：${BAKER_CMD} [--check] [--checkout <共享 refs 父目录或 ogl 目录>] [--out <worktree>]`);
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
    for (const problem of result.problems) console.error(`[bake-ogl-media] CHECK FAIL ${problem}`);
    const { assets, blocked, totalBytes, totalFrames } = result.summary;
    if (result.problems.length) {
      console.error(`[bake-ogl-media] check 失败：${result.problems.length} 个问题`);
      process.exitCode = 1;
      return;
    }
    console.log(
      `[bake-ogl-media] check ok：${assets} 个资产 / ${totalFrames} 帧 / ${kb(totalBytes)}；blocked ${blocked} 条；` +
        `${((performance.now() - started) / 1000).toFixed(2)}s`
    );
    return;
  }
  const result = await bakeOglMedia({
    root: MODULE_ROOT,
    outDir: opts.outDir,
    checkoutDir: opts.checkoutDir,
    check: false,
    log: (message) => console.log(message),
  });
  console.log(
    `[bake-ogl-media] ${result.index.assets.length} 个资产 / ${result.blocked.length} 条 blocked / ${kb(result.totalBytes)}；` +
      `checkout ${result.checkout.dir} @ ${result.index.project.commit}；${((performance.now() - started) / 1000).toFixed(1)}s`
  );
  if (result.blocked.length) {
    for (const blocked of result.blocked) console.log(`  blocked ${blocked.uid}: ${blocked.reason}`);
  }
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === currentFile.toLowerCase()) {
  main().catch((err) => {
    console.error(`[bake-ogl-media] ${(err && err.stack) || err}`);
    process.exitCode = 1;
  });
}