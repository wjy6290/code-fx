#!/usr/bin/env node
// 烘焙 three.js 官方 examples 的画廊离线动画帧条（gallery/media/three/*.png +
// gallery/sources/media-three.json），并在无法离线稳定出帧时写
// gallery/coverage/candidates-three.json（blocked + 具体证据）。
//
//   node gallery/tools/bake-three-media.mjs                          # 烘焙并写盘（可重复）
//   node gallery/tools/bake-three-media.mjs --check                  # 只读校验产物（PNG 尺寸/字节/frameHashes/media index/coverage），失败 exit 1
//   node gallery/tools/bake-three-media.mjs --checkout <refs父目录> --out <worktree>
//   node gallery/tools/bake-three-media.mjs --only <sourceId>... --merge
//       # 只重烘部分示例，并把结果合并进已提交的 index/coverage（其余帧条保持磁盘原字节，
//       # 不再重新量化旧帧条；会核对合并后的总字节预算）。不带 --merge 的 --only 只出证据不写盘。
//
// 数据来源（只读固定版本检出）：
//   - 缺省 <repo>/work/reference/three；--checkout 可指向共享 refs 父目录（其下的 three/）或 three 目录本身，
//     也可用环境变量 THREE_CHECKOUT。检出 HEAD 必须等于 PINNED_COMMIT（catalog/references.json 的 three.commit）。
//   - 每个条目加载 examples/<sourceId>.html：import map 指向检出内 build/three.module.js、examples/jsm 与贴图/模型，
//     全程只经本地静态服务器（node:http，127.0.0.1 随机端口，检出根目录只读 mount）访问，**不联网**：
//     headless Chrome 带 --host-resolver-rules=MAP * ~NOTFOUND，除 127.0.0.1 外的域名解析一律失败；
//     页面若仍尝试第三方 HTTP(S) 请求，会被记录为 externalRequests 并按"无第三方请求"的验收口径判 blocked。
//
// 渲染：本机 headless Chrome（CHROME_PATH 可覆盖）+ CDP（--remote-debugging-port=0，临时 profile 自动清理），
//   --use-gl=angle --use-angle=swiftshader 走 SwiftShader 软件渲染（WebGL2；WebGPU 示例在 three r180 的
//   WebGPURenderer 下回退到 WebGL2 backend，因此也能出帧；navigator.gpu.requestAdapter() 在 headless 下返回 null，
//   证据记录在 observed 里）。逐页流程：
//     1) Page.addScriptToEvaluateOnNewDocument 注入虚拟时钟：Date.now/performance.now 由固定步进驱动，
//        requestAnimationFrame/setTimeout/setInterval 变成手动队列（rAF 回调在 __tick 内 flush），
//        Math.random 固定 mulberry32 seed —— 因此同一 Chrome 版本的逐帧采样与墙钟无关、可重复；
//     2) 等 document.readyState === "complete"、网络零未完成请求、rAF 队列已注册（无动画循环的交互型示例
//        用固定短超时判定），再记录 console/异常/请求失败/第三方 URL；
//     3) 先空跑 leadTicks 步，再每 captureEvery 步抓一帧：默认在页面内把主 WebGL canvas 双线性缩放到
//        192×108 后 toDataURL（同一次 JS task 内渲染+读回，无需 preserveDrawingBuffer，也不含 DOM 浮层）；
//        无 canvas 的 DOM 型示例（webgl_effects_ascii 的 AsciiEffect div）用 CDP Page.captureScreenshot 截视口
//        并先隐藏 #info/GUI/stats 浮层；需要交互的示例（unreal_bloom_selective 无动画循环）由 CDP 合成
//        pointer 拖拽产生相机运动，逐帧记录；
//     4) 逐帧 RGBA 合成到深色底（#1a1220）后编码横向 PNG 帧条：帧宽 192（≤200）、fps 10（8–15）、
//        默认 20 帧（≤48），整图 ≤256 色用索引 PNG 否则真彩色 RGB；deflate level 9、行 filter 0、不写 tIME/tEXt，
//        同输入同字节；frameHash = sha256(单帧 RGBA, alpha=255) 前 16 位。
//
// 可重复性说明（如实）：
//   - 采样由虚拟时钟驱动，不含墙钟时间戳，PNG 编码固定，同一机器 + 同一 Chrome 版本重复烘焙字节一致；
//   - 但这是**浏览器光栅化**产物：跨 Chrome 版本 / 跨 OS 的 SwiftShader 与 shader 编译差异可能改变像素，
//     `--check` 因此只读校验磁盘产物自身（PNG 结构、字节数、frameHashes 与 media index 的一致性），
//     不会重新跑浏览器；重新烘焙后若与磁盘不一致，需要重新提交 PNG + index（这是浏览器烘焙类资产的已知边界）；
//   - 少数示例在页面内有异步加载/随机初始化（已固定 Math.random seed、等待网络静默后才步进），
//     但若同一机器上仍出现帧序列漂移，烘焙/--check 会如实报差异（不会静默吞掉）。
//
// 许可：three.js 为 MIT（LICENSE，Copyright © 2010-2026 three.js authors），允许再分发预渲染帧；
//   本仓库不复制上游源码/贴图/模型，只提交预渲染帧条 + 许可全文 + 署名。个别示例自带第三方资产，
//   仓库内保留其许可声明：LeePerrySmith 头模（CC BY 3.0）、DamagedHelmet（CC BY-NC）、ROME lensflare
//   贴图（CC BY-NC-SA 3.0）、Humus cube maps（免费使用需署名，商业发布需授权）等；媒体索引的
//   assetLicenses / 每条 asset.credits 逐项列出（见下方 ASSET_CREDITS）。
//
// 无许可素材的生成替换（gallery/tools/three-generated-assets.mjs，CC0-1.0）：
//   - webgl_postprocessing_backgrounds 的 examples/textures/hardwood2_diffuse.jpg 与
//     examples/textures/cube/pisa/*.png 旁没有 README/许可声明 → 内存替换为生成的木纹 + 庭院 cube map；
//   - webgl_postprocessing_godrays 的 examples/models/gltf/godrays_demo.glb 没有 README/许可 → 替换为
//     生成的 glTF 2.0 模型（节点名 concrete/base 保持不变）；
//   - webgl_points_dynamic 的 Reallusion iClone male02/female02 模型 readme 只有来源链接、没有许可 →
//     替换为生成的简化人形 OBJ。
//   替换响应由本地静态服务器按 URL 精确覆写（`source: "override"`），示例逻辑不变；原素材不发布，
//   generation.assetOverrides 记录替换清单与 SHA256，project.assetCredits 记录 replacedOriginal/依据。
//
// 固定第三方模块（gallery/vendor，只读、未修改、含许可全文与 SHA256）：
//   - webgl_postprocessing_godrays 的 import map 从 jsDelivr CDN 引 postprocessing@6.39.1（Zlib）与
//     three-good-godrays@0.12.0（Zlib）；烘焙服务器把 HTML 里的 CDN URL 改写成本地 /vendor/... 路径，
//     再把页面实际 import map 与 vendor 文件 SHA256 记录进 generation.vendor / generation.importMapRewrite。
//   全程不联网（--host-resolver-rules=MAP * ~NOTFOUND）。
//
// 依赖：Node 内置模块（fs/path/os/zlib/crypto/url/http/child_process）+ Node 25 白带 fetch/WebSocket；
//   复用 gallery/tools/native-media-strip.mjs 的 PNG 编解码/帧哈希实现。

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  BACKGROUND_HEX,
  decodePng,
  encodeStripPng,
  extractFrameRgba,
  flattenToBackground,
  frameHash,
  hashFramesRgb,
  parsePngHeader,
  rgbToRgba,
  sha256,
} from "./native-media-strip.mjs";
import {
  EXAMPLE_ATTRIBUTIONS,
  EXAMPLE_CREDITS,
  EXPECTED_OVERRIDES_BY_EXAMPLE,
  IMPORT_MAP_REWRITES,
  REPLACEMENT_ASSETS,
  REPLACEMENT_CREDITS,
  VENDOR_PACKAGES,
  VENDOR_ROOT_REL,
  buildOverrideMap,
  replacementAssetDigests,
  verifyVendorPackages,
} from "./three-generated-assets.mjs";

// ---- 固定版本与产物口径 ---------------------------------------------------

export const PROJECT_ID = "three";
export const REPO = "https://github.com/mrdoob/three.js";
export const PINNED_COMMIT = "8c808ac855be78ef06f37f28f4ef5465254e03c9";
export const LICENSE_ID = "MIT";

export const MEDIA_DIR = "gallery/media/three";
export const INDEX_FILE = "gallery/sources/media-three.json";
export const COVERAGE_FILE = "gallery/coverage/candidates-three.json";
export const BAKER_REL = "gallery/tools/bake-three-media.mjs";
export const BAKER_CMD = "node gallery/tools/bake-three-media.mjs";
export const CHECKOUT_ENV = "THREE_CHECKOUT";
export const FETCH_CMD = "node tools/fetch-references.mjs --only three --pinned --out work/reference";
export const CATALOG_REL = "catalog/references.json";

/** 帧条单帧尺寸（帧宽 ≤200、16:9）。 */
export const WIDTH = 192;
export const HEIGHT = 108;
/** 输出帧率与虚拟时钟步进（captureEvery = SIM_HZ / FPS = 2）。 */
export const FPS = 10;
export const SIM_HZ = 20;
export const CAPTURE_EVERY = Math.round(SIM_HZ / FPS);
export const MAX_FRAMES = 48;
/** 全部帧条合计字节预算（总新增 ≤10 MB）。 */
export const BUDGET_BYTES = 10 * 1024 * 1024;
/** 非空帧判定：与画面众数色差别 >8 的像素占比阈值。 */
export const NONEMPTY_MIN_CONTENT_RATIO = 0.002;

export const MODULE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** 固定第三方模块目录（gallery/vendor，只读；烘焙服务器把它挂到 /vendor/）。 */
export const VENDOR_DIR = join(MODULE_ROOT, VENDOR_ROOT_REL);
export const VENDOR_MOUNT_PREFIX = "/vendor/";

/** 随机种子（Math.random 在页面加载前被替换为 mulberry32）。 */
export const SEED = 0x5eed2026;

/**
 * 46 个条目（catalog 顺序）。字段：
 *   - capture: "canvas"（默认，页面内主 WebGL canvas 缩放抓帧）| "screenshot"（DOM 型示例，CDP 截视口）；
 *   - viewport: 渲染视口 [w,h]，默认 [WIDTH,HEIGHT]；需要抗锯齿/细线的条目可用 2× 再降采样；
 *   - frames / leadTicks: 抓帧数、开始抓帧前空跑步数（SIM_HZ 步进）；
 *   - interaction: "orbit-drag" 时用 CDP 合成 pointer 拖拽驱动（记录在 generation）；
 *   - forceBlock: 已知不可离线再分发的条目（许可/第三方依赖），仍会实际加载并渲染一次留证据。
 * `sourceId` 同时是 examples/<sourceId>.html 与 catalog effect id。
 */
export const EXAMPLES = Object.freeze([
  { sourceId: "webgl_postprocessing" },
  { sourceId: "webgl_postprocessing_3dlut", minUniqueFrames: 5, minUniqueReason: "该示例是静态 LUT 对比画面（固定采样 20 帧中仅 2 个不同画面，其余逐字节相同），无时间维动画；且画面主体为 CC BY-NC 授权的 DamagedHelmet 模型（examples/models/gltf/DamagedHelmet/README.md），不纳入按仓库 MIT 口径再分发的离线媒体" },
  { sourceId: "webgl_postprocessing_advanced" },
  { sourceId: "webgl_postprocessing_afterimage" },
  // 静态场景 + 原生 OrbitControls：用 CDP 合成拖拽产生相机运动（ClearPass/TexturePass/CubeTexturePass
  // 逻辑不变）。原纹理无许可声明，服务器内存替换为生成的 CC0 木纹 + pisa 式 cube map。
  { sourceId: "webgl_postprocessing_backgrounds", interaction: "orbit-drag", interactionDrag: { dx: 0.1, dy: 0.05 }, frames: 16 },
  { sourceId: "webgl_postprocessing_dof" },
  { sourceId: "webgl_postprocessing_dof2" },
  { sourceId: "webgl_postprocessing_fxaa" },
  { sourceId: "webgl_postprocessing_glitch", preAction: { clickSelector: "#startButton", note: '示例页先显示 "Okay" 遮罩，点击 #startButton 后才创建渲染器（CDP Runtime click 合成）' } },
  // import map 的 CDN 依赖由服务器改写为本地 /vendor（postprocessing@6.39.1 + three-good-godrays@0.12.0）；
  // 模型无许可声明 → 内存替换为生成的 GLB；静态光照场景用原生 OrbitControls 拖拽出帧（小幅旋转，
  // 保持“遮光墙 + 2×2 光斑”的构图）。
  {
    sourceId: "webgl_postprocessing_godrays",
    interaction: "orbit-drag",
    interactionDrag: { dx: 0.05, dy: 0.02 },
    frames: 16,
    vendorModules: ["postprocessing", "three-good-godrays"],
  },
  { sourceId: "webgl_postprocessing_gtao" },
  { sourceId: "webgl_postprocessing_masking" },
  { sourceId: "webgl_postprocessing_outline", preAction: { clickCheckboxLabel: "rotate", note: '该示例的时间维动画由 GUI 复选框 params.rotate 控制（默认 false），点击 lil-gui 的 rotate 复选框开启（CDP Runtime click 合成）' } },
  { sourceId: "webgl_postprocessing_pixel" },
  { sourceId: "webgl_postprocessing_procedural" },
  { sourceId: "webgl_postprocessing_rgb_halftone" },
  { sourceId: "webgl_postprocessing_sao" },
  { sourceId: "webgl_postprocessing_smaa" },
  { sourceId: "webgl_postprocessing_sobel", interaction: "orbit-drag", frames: 16 },
  { sourceId: "webgl_postprocessing_ssaa" },
  { sourceId: "webgl_postprocessing_ssao" },
  { sourceId: "webgl_postprocessing_ssr" },
  { sourceId: "webgl_postprocessing_taa" },
  { sourceId: "webgl_postprocessing_transition" },
  { sourceId: "webgl_postprocessing_unreal_bloom" },
  { sourceId: "webgl_postprocessing_unreal_bloom_selective", interaction: "orbit-drag", frames: 16, leadTicks: 0, minContentRatio: 0.001 },
  { sourceId: "webgl_points_billboards" },
  { sourceId: "webgl_points_dynamic" },
  { sourceId: "webgl_points_sprites" },
  { sourceId: "webgl_points_waves" },
  { sourceId: "webgl_buffergeometry_custom_attributes_particles" },
  { sourceId: "webgl_gpgpu_water", viewport: [192, 108] },
  { sourceId: "webgl_gpgpu_protoplanet" },
  { sourceId: "webgl_volume_cloud" },
  { sourceId: "webgl_volume_instancing", viewport: [192, 108], frames: 16 },
  { sourceId: "webgl_volume_perlin", interaction: "orbit-drag", frames: 16 },
  { sourceId: "webgl_shader" },
  { sourceId: "webgl_shader_lava" },
  { sourceId: "webgl_shaders_ocean" },
  { sourceId: "webgl_shaders_sky" },
  { sourceId: "webgl_lensflares" },
  { sourceId: "webgl_effects_ascii", capture: "screenshot", viewport: [WIDTH, HEIGHT], preAction: null },
  { sourceId: "webgpu_volume_fire", leadTicks: 24 },
  { sourceId: "webgpu_tsl_vfx_flames", leadTicks: 24 },
  { sourceId: "webgpu_tsl_vfx_linkedparticles", leadTicks: 24 },
  { sourceId: "webgpu_tsl_vfx_tornado", leadTicks: 24 },
]);

/** 示例自带的第三方资产许可（随固定版本检出分发，仓库内保留声明；本仓库只分发预渲染帧）。 */
export const ASSET_CREDITS = Object.freeze([
  {
    title: "Lee Perry-Smith head scan",
    creator: "Lee Perry-Smith / Infinite",
    sourceUrl: "https://www.triplegangers.com/",
    license: "CC BY 3.0 Unported",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
    licenseFile: "examples/models/gltf/LeePerrySmith/LeePerrySmith_License.txt",
    usedIn: ["webgl_postprocessing_advanced"],
  },
  {
    title: "Swedish Royal Castle cube map / Bridge2 cube map",
    creator: "Emil Persson (Humus)",
    sourceUrl: "http://www.humus.name",
    license: "free use with attribution, commercial distribution requires written approval",
    licenseUrl: null,
    licenseFile: "examples/textures/cube/SwedishRoyalCastle/readme.txt",
    usedIn: ["webgl_postprocessing_advanced", "webgl_postprocessing_dof2"],
  },
  {
    title: "Battle Damaged Sci-fi Helmet",
    creator: "theblueturtle_ (Sketchfab)",
    sourceUrl: "https://sketchfab.com/models/b81008d513954189a063ff901f7abfe4",
    license: "CC BY-NC (non-commercial)",
    licenseUrl: "https://creativecommons.org/licenses/by-nc/4.0/",
    licenseFile: "examples/models/gltf/DamagedHelmet/README.md",
    usedIn: ["webgl_postprocessing_3dlut"],
  },
  {
    title: "ROME lensflare textures",
    creator: 'ROME "3 Dreams of Black" / mrdoob',
    sourceUrl: "https://rome.mrdoob.com",
    license: "CC BY-NC-SA 3.0 Unported",
    licenseUrl: "https://creativecommons.org/licenses/by-nc-sa/3.0/",
    licenseFile: "examples/textures/lensflare/LICENSE.txt",
    usedIn: ["webgl_lensflares"],
  },
]);
// 注意：Reallusion iClone male02/female02（examples/models/obj/{male,female}02）只有来源 readme、没有
// 许可条款，已改为用 gallery/tools/three-generated-assets.mjs 生成的 CC0 人形 OBJ 内存替换，
// 见 REPLACEMENT_CREDITS（写入 index.project.assetCredits）与下方 renderExample 的 generation.assetOverrides。

// ---- 固定版本检出 ---------------------------------------------------------

const REQUIRED_FILES = ["build/three.module.js", "LICENSE", "examples/main.css"];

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

/** 定位并核对固定版本检出：HEAD == PINNED_COMMIT，关键文件存在。只读。 */
export function verifyCheckout({ root = MODULE_ROOT, checkoutDir } = {}) {
  const candidates = checkoutCandidates({ root, checkoutDir });
  const dir = candidates.find((candidate) => REQUIRED_FILES.every((file) => existsSync(join(candidate, file))));
  if (!dir) {
    throw new Error(
      `${PROJECT_ID}: 找不到固定版本检出（已找：${candidates.join(", ")}）。\n` +
        `  准备：${FETCH_CMD}\n` +
        `  或指定共享只读检出：${BAKER_CMD} --checkout "<共享 refs 父目录或 three 目录>"`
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

/** 读取 catalog 里 three 项目的 46 条 effects，并按 EXAMPLES 核对顺序/数量/字段。 */
export function readCatalogProject({ root = MODULE_ROOT } = {}) {
  const file = join(root, CATALOG_REL);
  const catalog = JSON.parse(readFileSync(file, "utf8"));
  const project = (catalog.projects || []).find((p) => p.id === PROJECT_ID);
  if (!project) throw new Error(`${PROJECT_ID}: ${CATALOG_REL} 缺少该项目`);
  const effects = Array.isArray(project.effects) ? project.effects : [];
  const expected = EXAMPLES.map((e) => e.sourceId);
  const actual = effects.map((e) => e.id);
  const missing = expected.filter((id) => !actual.includes(id));
  const extra = actual.filter((id) => !expected.includes(id));
  if (missing.length || extra.length || effects.length !== expected.length) {
    throw new Error(`${PROJECT_ID}: catalog 条目与 EXAMPLES 不一致（catalog ${effects.length} 条；缺 ${missing.join(",") || "无"}；多 ${extra.join(",") || "无"}）`);
  }
  if (project.commit !== PINNED_COMMIT) {
    throw new Error(`${PROJECT_ID}: catalog commit ${project.commit} 与 PINNED_COMMIT ${PINNED_COMMIT} 不一致`);
  }
  return { catalog, project, effects, byId: new Map(effects.map((e) => [e.id, e])) };
}

// ---- 静态服务器（只读 mount 检出根目录） ----------------------------------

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
  ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".hdr": "image/vnd.radiance",
  ".exr": "image/x-exr",
  ".ktx2": "image/ktx2",
  ".mp4": "video/mp4",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".ico": "image/x-icon",
  ".drc": "application/octet-stream",
  ".vox": "application/octet-stream",
  ".obj": "text/plain; charset=utf-8",
  ".mtl": "text/plain; charset=utf-8",
};

/**
 * 启动本地静态服务器（127.0.0.1 随机端口）。解析顺序：
 *   1) 内存覆写表 `overrides`（生成的 CC0 替换素材，按 URL 精确命中，优先于磁盘文件）；
 *   2) `mounts` 虚拟挂载（gallery/vendor 固定第三方模块 → /vendor/...）；
 *   3) checkout 根目录（只读）；`rewrites` 里的规则对文本响应做字符串替换，例如把 godrays 示例
 *      import map 里的 jsDelivr CDN URL 改成本地 /vendor 路径。
 * 目录穿越/不存在返回 404；/favicon.ico 返回 204。每条响应记进 requests（path/status/bytes/source/
 * rewrites/sha256），供 bake 记录“哪些替换素材/本地 vendor 文件真的被该页面请求”的证据。
 *
 * @param {string} checkoutDir
 * @param {{log?:Function, mounts?:{prefix:string,root:string}[], overrides?:Map<string,{type?:string,body:Buffer}>, rewrites?:Map<string,{from:string,to:string}[]>}} [options]
 */
export async function startStaticServer(checkoutDir, { log = () => {}, mounts = [], overrides = new Map(), rewrites = new Map() } = {}) {
  const root = resolve(checkoutDir);
  const mountRoots = (mounts || []).map((mount) => ({ prefix: mount.prefix, root: resolve(mount.root) }));
  const requests = [];
  const sendText = (res, status, text) => {
    res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(text);
  };
  const serveFile = (res, abs, buf) => {
    res.writeHead(200, {
      "Content-Type": MIME[extname(abs).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
    });
    res.end(buf);
  };
  const server = createServer((req, res) => {
    let rel;
    try {
      rel = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    } catch {
      sendText(res, 400, "bad url");
      return;
    }
    if (rel === "/favicon.ico") {
      requests.push({ path: rel, status: 204, bytes: 0, source: "favicon" });
      res.writeHead(204);
      res.end();
      return;
    }
    // 1) 内存覆写：生成的 CC0 替换素材（原素材不发布，示例逻辑不变）。
    const override = overrides.get(rel);
    if (override) {
      requests.push({
        path: rel,
        status: 200,
        bytes: override.body.length,
        source: "override",
        replacedOriginal: override.replacedOriginal || null,
      });
      res.writeHead(200, {
        "Content-Type": override.type || "application/octet-stream",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
      });
      res.end(override.body);
      return;
    }
    // 2) 虚拟挂载：gallery/vendor 固定第三方模块。
    const mount = mountRoots.find((candidate) => rel.startsWith(candidate.prefix));
    if (mount) {
      const abs = resolve(join(mount.root, rel.slice(mount.prefix.length)));
      if (!abs.startsWith(mount.root + sep) || !existsSync(abs) || !statSync(abs).isFile()) {
        requests.push({ path: rel, status: 404, source: "vendor" });
        sendText(res, 404, "not found: " + rel);
        return;
      }
      const buf = readFileSync(abs);
      requests.push({ path: rel, status: 200, bytes: buf.length, source: "vendor", sha256: sha256(buf) });
      serveFile(res, abs, buf);
      return;
    }
    // 3) 只读 mount 检出根目录 + 可选的文本改写（import map CDN → 本地 vendor）。
    const abs = resolve(join(root, rel));
    if (!abs.startsWith(root + sep) || !existsSync(abs) || !statSync(abs).isFile()) {
      requests.push({ path: rel, status: 404, source: "checkout" });
      sendText(res, 404, "not found: " + rel);
      return;
    }
    try {
      let buf = readFileSync(abs);
      let rewriteCount = 0;
      const rules = rewrites.get(rel) || rewrites.get(rel.startsWith("/") ? rel.slice(1) : `/${rel}`);
      if (rules && rules.length) {
        let text = buf.toString("utf8");
        for (const rule of rules) {
          const parts = text.split(rule.from);
          if (parts.length > 1) {
            rewriteCount += parts.length - 1;
            text = parts.join(rule.to);
          }
        }
        if (rewriteCount) buf = Buffer.from(text, "utf8");
      }
      requests.push({ path: rel, status: 200, bytes: buf.length, source: "checkout", rewrites: rewriteCount });
      serveFile(res, abs, buf);
    } catch (err) {
      requests.push({ path: rel, status: 500, source: "checkout" });
      sendText(res, 500, String((err && err.message) || err));
    }
  });
  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", done);
  });
  const port = server.address().port;
  log(`[bake-three-media] static server http://127.0.0.1:${port} ← ${root}` + (mountRoots.length ? ` (+${mountRoots.map((m) => `${m.prefix}←${m.root}`).join(", ")})` : ""));
  return {
    port,
    root,
    requests,
    close: async () => {
      await new Promise((done) => server.close(done));
    },
  };
}

// ---- headless Chrome + 最小 CDP 客户端 ------------------------------------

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
        /* next */
      }
    }
  }
  throw new Error(
    `${PROJECT_ID}: 找不到 headless Chrome。请安装 Chrome，或用 CHROME_PATH 指定可执行文件路径（默认尝试 "${CHROME_CANDIDATES[1] || CHROME_CANDIDATES[0]}"）。`
  );
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** 最小 CDP 客户端（Node 25 内置 WebSocket），带事件缓冲与 resetEvents()。 */
export class CdpClient {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.closed = false;
    this.ready = new Promise((done, fail) => {
      this.ws.addEventListener("open", done, { once: true });
      this.ws.addEventListener("error", () => fail(new Error("CDP WebSocket 连接失败")), { once: true });
    });
    this.onEvent = null;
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
        this.events.push(message);
        if (this.onEvent) this.onEvent(message);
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
    const promise = new Promise((done, fail) => this.pending.set(id, { resolve: done, reject: fail }));
    const timer = setTimeout(() => {
      if (this.pending.delete(id)) promise.catch(() => {});
    }, timeoutMs);
    try {
      this.ws.send(JSON.stringify({ id, method, params }));
      return await promise;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 求值并返回 JSON（returnByValue）；页面异常时抛出带页面堆栈的错误。 */
  async evaluateJson(expression, timeoutMs = 180000) {
    const result = await this.send(
      "Runtime.evaluate",
      // Await the page expression FIRST, then serialize its resolved value. Serializing an async IIFE directly
      // produces the string "{}" because JSON.stringify(Promise) is "{}".
      { expression: `Promise.resolve(${expression}).then((value) => JSON.stringify(value))`, returnByValue: true, awaitPromise: true },
      timeoutMs
    );
    if (result.exceptionDetails) {
      const details = result.exceptionDetails;
      const text =
        (details.exception && (details.exception.description || details.exception.value)) || details.text || JSON.stringify(details);
      throw new Error(`页面求值异常：${String(text).split("\n").slice(0, 4).join(" ")}`);
    }
    const value = result.result && result.result.value;
    if (typeof value !== "string") throw new Error("页面求值没有返回字符串");
    return JSON.parse(value);
  }

  /** 异步页面求值（本类的 evaluateJson 已启用 awaitPromise；保留与共享 CdpClient 一致的命名）。 */
  async evaluateAwaitJson(expression, timeoutMs = 180000) {
    return this.evaluateJson(expression, timeoutMs);
  }

  resetEvents() {
    this.events.length = 0;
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
 * 启动 headless Chrome（临时 profile）。关键参数：
 *   --use-gl=angle --use-angle=swiftshader → 软件 WebGL2；--enable-unsafe-webgpu → 允许 WebGPU 探测；
 *   --host-resolver-rules=MAP * ~NOTFOUND → 除 127.0.0.1 外域名全部解析失败，保证烘焙不联网。
 */
export async function launchChrome({ log = () => {} } = {}) {
  const chromePath = resolveChromePath();
  const profileDir = mkdtempSync(join(tmpdir(), "code-fx-three-"));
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
    "--metrics-recording-only",
    "--mute-audio",
    "--hide-scrollbars",
    "--no-pings",
    "--force-device-scale-factor=1",
    "--enable-unsafe-webgpu",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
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
    port = await new Promise((done, fail) => {
      let polls = 0;
      const poll = () => {
        if (child.exitCode !== null) return fail(new Error(`Chrome 提前退出（exit=${child.exitCode}）`));
        if (existsSync(portFile)) {
          const first = readFileSync(portFile, "utf8").trim().split(/\r?\n/)[0];
          if (first) return done(Number(first));
        }
        if (++polls > 600) return fail(new Error("等待 DevToolsActivePort 超时（30s）"));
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
    for (const method of ["Page.enable", "Runtime.enable", "Log.enable", "Network.enable"]) await cdp.send(method);
  } catch (err) {
    cdp.close();
    await kill();
    throw err;
  }
  log(`[bake-three-media] headless Chrome ${chromePath}`);
  return {
    cdp,
    chromePath,
    chromeArgs: args.filter((a) => !a.startsWith("--user-data-dir")),
    profileDir,
    async close() {
      cdp.close();
      await kill();
    },
  };
}

// ---- 注入页面的虚拟时钟 / PRNG 前奏 ---------------------------------------

/**
 * 页面加载前注入：固定 Math.random（mulberry32 seed）、Date.now/performance.now 由手动步进驱动、
 * rAF/定时器进入手动队列。`__tick(n)` 推进 n 步（每步 1/SIM_HZ 秒）并依次执行到期定时器与 rAF 回调。
 */
export function clockPrelude() {
  return `(function () {
  "use strict";
  var SIM_HZ = ${SIM_HZ};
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
  window.__tick = function (n) {
    for (var i = 0; i < n; i++) { now += 1000 / SIM_HZ; runDueTimers(); flushRaf(); }
    return now;
  };
  window.__rafPending = function () { return rafQueue.size; };
})();`;
}

// ---- 页面加载 / 抓帧 ------------------------------------------------------

/** 默认渲染视口 = 输出帧的 2×（软件渲染后页面内双线性降采样到 192×108，等效 2×SSAA）。
 *  对叠加发光粒子类示例尤其重要：直接在 192×108 上渲染会让大量 additive 粒子挤成纯色。 */
export const DEFAULT_VIEWPORT = [WIDTH * 2, HEIGHT * 2];

function viewportOf(example) {
  const [w, h] = example.viewport || DEFAULT_VIEWPORT;
  return { width: w, height: h };
}

function framesOf(example) {
  return example.frames || 20;
}

function leadTicksOf(example) {
  if (typeof example.leadTicks === "number") return example.leadTicks;
  return 8;
}

/** 事件统计：未完成请求、第三方 URL、本地失败。favicon 已由服务器 204 消化。 */
function summarizeNetwork(cdp, port) {
  const base = `http://127.0.0.1:${port}`;
  const requests = cdp.events.filter((e) => e.method === "Network.requestWillBeSent").map((e) => e.params.request.url);
  const finished = cdp.events.filter((e) => e.method === "Network.loadingFinished" || e.method === "Network.loadingFailed").length;
  const externalRequests = [...new Set(requests.filter((u) => /^https?:/i.test(u) && !u.startsWith(base)))];
  const pending = requests.filter((u) => /^https?:/i.test(u) && !/^(data|blob):/i.test(u)).length - finished;
  const localFailures = cdp.events
    .filter((e) => e.method === "Network.loadingFailed")
    .map((e) => ({ errorText: e.params.errorText, blockedReason: e.params.blockedReason || null }))
    .filter((f) => !/favicon/i.test(f.errorText || ""));
  const httpErrors = cdp.events
    .filter((e) => e.method === "Network.responseReceived" && e.params.response.status >= 400)
    .map((e) => ({ status: e.params.response.status, url: e.params.response.url }))
    .filter((e) => !/favicon/i.test(e.url));
  return { externalRequests, pending, localFailures, httpErrors };
}

function summarizeErrors(cdp) {
  const exceptions = [];
  const consoleErrors = [];
  const consoleWarnings = [];
  for (const e of cdp.events) {
    if (e.method === "Runtime.exceptionThrown") {
      const details = e.params.exceptionDetails;
      const text =
        (details.exception && (details.exception.description || details.exception.value)) || details.text || "";
      exceptions.push(String(text).split("\n").slice(0, 3).join(" ").slice(0, 400));
    } else if (e.method === "Runtime.consoleAPICalled") {
      const type = e.params.type;
      const text = (e.params.args || [])
        .map((a) => (a.value !== undefined ? String(a.value) : a.description !== undefined ? String(a.description) : ""))
        .join(" ")
        .slice(0, 400);
      if (type === "error") consoleErrors.push(text);
      else if (type === "warning") consoleWarnings.push(text);
    } else if (e.method === "Log.entryAdded") {
      const entry = e.params.entry;
      const text = `${entry.level}: ${entry.text}`.slice(0, 400);
      if (entry.level === "error") consoleErrors.push(text);
      else if (entry.level === "warning") consoleWarnings.push(text);
    }
  }
  return { exceptions, consoleErrors, consoleWarnings };
}

/**
 * 导航到示例页并等到可采样状态。
 * 就绪条件：readyState === "complete" + 本地网络零未完成 + 400ms 静默；并且
 *   - 动画型（rAF 队列非空）→ 直接就绪；
 *   - 无动画循环（rAF 队列为空）→ 静默满 1200ms 后就绪（后续若配置了 interaction 由 CDP 事件驱动）。
 * 同时记录 canvas 列表、WebGL2/WebGPU 探测、异常/console/网络失败。
 */
export async function loadExample({ cdp, server, example, log = () => {} }) {
  const sourcePath = `examples/${example.sourceId}.html`;
  const url = `http://127.0.0.1:${server.port}/${sourcePath}`;
  const viewport = viewportOf(example);
  cdp.resetEvents();
  const requestStart = server.requests.length;
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: false });
  const started = Date.now();
  await cdp.send("Page.navigate", { url });

  let state = null;
  let rafSeenAt = null;
  let quietSince = null;
  let lastRaf = 0;
  const deadline = started + 45000;
  while (Date.now() < deadline) {
    let probe;
    try {
      probe = await cdp.evaluateJson(
        `({
          ready: document.readyState,
          raf: window.__rafPending ? window.__rafPending() : -1,
          canvases: Array.from(document.querySelectorAll('canvas')).map(function (c) {
            var r = c.getBoundingClientRect();
            return { width: c.width, height: c.height, clientWidth: Math.round(r.width), clientHeight: Math.round(r.height) };
          }),
          webgl2: (function () { try { var c = document.createElement('canvas'); return !!c.getContext('webgl2'); } catch (e) { return false; } })(),
          webgpu: typeof navigator.gpu
        })`,
        15000
      );
    } catch {
      probe = null; // 导航期间 execution context 销毁，重试
    }
    const net = summarizeNetwork(cdp, server.port);
    if (!probe || probe.ready !== "complete" || net.pending > 0) {
      quietSince = null;
      lastRaf = probe ? probe.raf : 0;
      await sleep(40);
      continue;
    }
    if (quietSince === null) quietSince = Date.now();
    const quiet = Date.now() - quietSince;
    lastRaf = probe.raf;
    if (probe.raf > 0) {
      if (rafSeenAt === null) rafSeenAt = Date.now();
      if (quiet >= 400) {
        state = probe;
        break;
      }
    } else if (quiet >= 1200) {
      state = probe;
      break;
    }
    await sleep(40);
  }

  const errors = summarizeErrors(cdp);
  const net = summarizeNetwork(cdp, server.port);
  const served = server.requests
    .slice(requestStart)
    .filter((entry) => entry && entry.status === 200)
    .map((entry) => ({ path: entry.path, bytes: entry.bytes, source: entry.source, rewrites: entry.rewrites || 0 }));
  const metrics = {
    sourceId: example.sourceId,
    url,
    viewport,
    deviceScaleFactor: 1,
    loadMs: Date.now() - started,
    readyState: state ? "complete" : "timeout",
    animationLoop: lastRaf > 0,
    canvases: state ? state.canvases : [],
    webgl2: state ? state.webgl2 : null,
    webgpu: state ? state.webgpu : null,
    exceptions: errors.exceptions,
    consoleErrors: errors.consoleErrors,
    consoleWarnings: errors.consoleWarnings.slice(0, 6),
    externalRequests: net.externalRequests,
    localFailures: net.localFailures,
    httpErrors: net.httpErrors,
    servedRequests: served,
  };
  if (!state) {
    metrics.timeout = true;
    return { metrics, ready: false };
  }
  // 固定第三方模块示例：读回页面实际生效的 import map（应为服务器改写后的本地 /vendor 路径），
  // 作为“CDN 依赖已替换成本地文件、烘焙未联网”的直接证据。
  if (IMPORT_MAP_REWRITES[example.sourceId]) {
    try {
      metrics.importMap = await cdp.evaluateJson(
        `(function () {
          var node = document.querySelector('script[type="importmap"]');
          if (!node) return { missing: true };
          try { return JSON.parse(node.textContent); } catch (err) { return { parseError: String(err) }; }
        })()`
      );
    } catch (err) {
      metrics.importMap = { error: String((err && err.message) || err) };
    }
  }
  // WebGPU 示例：记录 navigator.gpu.requestAdapter() 实测结果（headless SwiftShader 下通常为 null，
  // three r180 的 WebGPURenderer 会自动回退 WebGL2 backend，因此仍可能出帧）。
  if (example.sourceId.startsWith("webgpu_")) {
    try {
      metrics.webgpuAdapter = await cdp.evaluateAwaitJson(
        `(async function () {
          if (!navigator.gpu) return { available: false, adapter: null };
          try {
            var adapter = await navigator.gpu.requestAdapter();
            if (!adapter) return { available: true, adapter: null };
            var info = adapter.info || {};
            return { available: true, adapter: { vendor: info.vendor || null, architecture: info.architecture || null, device: info.device || null, description: info.description || null } };
          } catch (err) {
            return { available: true, adapter: null, error: String(err) };
          }
        })()`,
        30000
      );
    } catch (err) {
      metrics.webgpuAdapter = { available: null, adapter: null, error: String((err && err.message) || err) };
    }
  }
  return { metrics, ready: true };
}

/** 点击/勾选页面元素（例如 glitch 的 "Okay" 按钮、outline 的 lil-gui rotate 复选框），
 *  用页面内 DOM click() 合成，开启示例本来的时间维动画。返回 {ok, kind, ...}。 */
export async function applyPreAction({ cdp, example }) {
  const action = example.preAction;
  if (!action) return null;
  return cdp.evaluateJson(`(function () {
    var action = ${JSON.stringify(action)};
    if (action.clickSelector) {
      var el = document.querySelector(action.clickSelector);
      if (!el) return { ok: false, reason: "selector-not-found: " + action.clickSelector };
      el.click();
      return { ok: true, kind: "click", selector: action.clickSelector };
    }
    if (action.clickCheckboxLabel) {
      var label = action.clickCheckboxLabel;
      var boxes = Array.prototype.slice.call(document.querySelectorAll("input[type=checkbox]"));
      for (var i = 0; i < boxes.length; i++) {
        var host = boxes[i].closest(".controller") || boxes[i].parentElement;
        var nameEl = host && host.querySelector(".name");
        var text = nameEl ? nameEl.textContent.trim() : host ? host.textContent.trim() : "";
        if (text === label || text.indexOf(label) >= 0) {
          boxes[i].click();
          return { ok: true, kind: "checkbox", label: label, checked: boxes[i].checked };
        }
      }
      return { ok: false, reason: "checkbox-not-found: " + label + " (found " + boxes.length + " checkboxes)" };
    }
    return { ok: false, reason: "unknown-preAction" };
  })()`);
}

/** 等待页面动画循环/画布出现（preAction 之后）。 */
async function waitForAnimation({ cdp, server }, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let probe = null;
    try {
      probe = await cdp.evaluateJson(
        `({ raf: window.__rafPending ? window.__rafPending() : 0,
            canvases: Array.from(document.querySelectorAll('canvas')).map(function (c) {
              var r = c.getBoundingClientRect();
              return { width: c.width, height: c.height, clientWidth: Math.round(r.width), clientHeight: Math.round(r.height) };
            }) })`,
        10000
      );
    } catch {
      probe = null;
    }
    if (probe && probe.raf > 0 && probe.canvases.some((c) => c.width >= 8 && c.height >= 8)) return probe;
    await sleep(50);
  }
  return null;
}

/** 选主 canvas：面积最大的 canvas；同面积取 DOM 顺序靠前者。 */
const PICK_CANVAS_EXPR = `(function () {
  function pickCanvas() {
    var best = null;
    document.querySelectorAll("canvas").forEach(function (c) {
      if (c.width < 8 || c.height < 8) return;
      var area = c.width * c.height;
      if (!best || area > best.width * best.height) best = c;
    });
    return best;
  }
  return pickCanvas ? (function () { var c = pickCanvas(); return c ? { width: c.width, height: c.height } : null; })() : null;
})()`;

/** 页面内抓一帧的语句体：主 canvas 双线性缩放到 WIDTH×HEIGHT 后 toDataURL，返回 { dataUrl, src }。 */
function captureCanvasBody() {
  return `
  function pickCanvas() {
    var best = null;
    document.querySelectorAll("canvas").forEach(function (c) {
      if (c.width < 8 || c.height < 8) return;
      var area = c.width * c.height;
      if (!best || area > best.width * best.height) best = c;
    });
    return best;
  }
  var gl = pickCanvas();
  if (!gl) return { error: "no-canvas" };
  var cap = document.createElement("canvas");
  cap.width = ${WIDTH};
  cap.height = ${HEIGHT};
  var ctx = cap.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, ${WIDTH}, ${HEIGHT});
  ctx.drawImage(gl, 0, 0, ${WIDTH}, ${HEIGHT});
  return { dataUrl: cap.toDataURL("image/png"), src: gl.width + "x" + gl.height };`;
}

/** 抓一帧：推进 ticks 个虚拟步后在同一 JS task 内读回主 canvas。 */
function captureCanvasExpr(ticks = CAPTURE_EVERY) {
  return `(function () { window.__tick(${ticks});${captureCanvasBody()}
})()`;
}

/** 隐藏示例页的说明/GUI/stats 浮层（截图型抓帧用）。新版 Stats 是无 class 的裸 div（行内样式含
 *  z-index:10000，可能挂在 body 或 #container 下），用行内样式属性选择器命中；不能误伤 DOM 型示例的
 *  渲染容器（AsciiEffect 的 div 没有这类行内样式）。 */
const HIDE_OVERLAYS_EXPR = `(function () {
  var style = document.createElement("style");
  style.textContent = "#info,.lil-gui,#stats,.stats,div[style*='z-index: 10000'],div[style*='z-index:10000']{display:none !important}";
  document.head.appendChild(style);
  return true;
})()`;

/**
 * 抓帧：按 virtual clock 固定步进采样。
 * capture="canvas" → 每个采样步在**同一次 JS task** 内 `__tick` + 读回 canvas（避免合成器清空 drawing buffer，
 *   无需 preserveDrawingBuffer）；capture="screenshot" → CDP Page.captureScreenshot（clip = 视口，先隐藏浮层），
 *   用于 DOM 型示例（AsciiEffect）与需要 CDP 合成事件驱动的交互型示例。
 * interaction="orbit-drag" → 每帧先发一次 CDP 合成 pointer 拖拽（用于无动画循环的交互型示例），截图读回。
 * 返回 { frames: [{rgba,width,height}], srcSize, interactionEvents }。
 */
export async function captureFrames({ cdp, example, log = () => {} }) {
  const frames = [];
  const count = framesOf(example);
  const lead = leadTicksOf(example);
  const viewport = viewportOf(example);
  const interaction = example.interaction || null;
  // 交互型默认走截图模式（输入事件触发、跨 task 读回），但带自有动画循环的示例可以显式用
  // capture:"canvas"：CDP 输入事件改相机后，同一次 __tick 内 rAF 渲染 + 读回，仍是 384×216
  // 渲染再在页面内双线性降采样到 192×108（等效 2×SSAA，PNG 更小）。
  const mode = example.capture || (interaction ? "screenshot" : "canvas");
  const interactionEvents = [];

  await cdp.evaluateJson(`(function () { window.__tick(${lead}); return true; })()`);

  let srcSize = null;
  if (mode === "screenshot") {
    await cdp.evaluateJson(HIDE_OVERLAYS_EXPR);
  } else {
    srcSize = await cdp.evaluateJson(PICK_CANVAS_EXPR);
    if (!srcSize) {
      throw blockedError(`${example.sourceId}: 页面里没有可抓帧的 canvas（DOM 型示例需配置 capture="screenshot"）`, {
        canvases: [],
        captureMode: mode,
      });
    }
  }

  // 交互型：先按下，再逐帧拖动；无动画循环的页面每步由 pointer 事件触发 render。
  let drag = null;
  if (interaction === "orbit-drag") {
    const spec = example.interactionDrag || {};
    drag = {
      x: Math.round(viewport.width * 0.5),
      y: Math.round(viewport.height * 0.5),
      dx: Math.round(viewport.width * (typeof spec.dx === "number" ? spec.dx : 0.22)),
      dy: Math.round(viewport.height * (typeof spec.dy === "number" ? spec.dy : 0.1)),
      centered: !!example.interactionDrag,
    };
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: drag.x, y: drag.y, button: "left", buttons: 1, clickCount: 1 });
    interactionEvents.push({ type: "mousePressed", x: drag.x, y: drag.y });
  }

  for (let f = 0; f < count; f++) {
    if (interaction === "orbit-drag") {
      const t = count === 1 ? 0 : f / (count - 1);
      // 自定义 interactionDrag 时绕初始视角做对称扫掠（保持在示例默认构图附近）；
      // 未配置时沿用旧的“从中心单向拖到 +dx”行为（sobel 等已提交示例不变）。
      const sweep = drag.centered ? t - 0.5 : t;
      const x = Math.round(drag.x + drag.dx * sweep);
      const y = Math.round(drag.y + drag.dy * Math.sin(t * Math.PI));
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1 });
      interactionEvents.push({ type: "mouseMoved", x, y });
    }
    if (mode === "canvas") {
      // tick + 同步读回放在同一个 Runtime.evaluate 里，保证读到刚渲染的帧。
      const shot = await cdp.evaluateJson(captureCanvasExpr(CAPTURE_EVERY), 120000);
      if (shot.error) {
        throw blockedError(`${example.sourceId}: 抓帧失败 ${shot.error}`, { captureMode: mode, canvases: [] });
      }
      const decoded = decodePng(Buffer.from(shot.dataUrl.slice(shot.dataUrl.indexOf(",") + 1), "base64"));
      if (decoded.width !== WIDTH || decoded.height !== HEIGHT) throw new Error(`${example.sourceId}: 抓帧尺寸 ${decoded.width}×${decoded.height}`);
      frames.push({ rgba: decoded.rgba, width: WIDTH, height: HEIGHT });
      srcSize = srcSize || shot.src;
    } else {
      await cdp.evaluateJson(`(function () { window.__tick(${CAPTURE_EVERY}); return true; })()`);
      const shot = await cdp.send("Page.captureScreenshot", {
        format: "png",
        clip: { x: 0, y: 0, width: viewport.width, height: viewport.height, scale: 1 },
      });
      const decoded = decodePng(Buffer.from(shot.data, "base64"));
      if (decoded.width !== viewport.width || decoded.height !== viewport.height) {
        throw new Error(`${example.sourceId}: 截图尺寸 ${decoded.width}×${decoded.height}，期望 ${viewport.width}×${viewport.height}`);
      }
      frames.push({ rgba: decoded.rgba, width: decoded.width, height: decoded.height });
      srcSize = `${decoded.width}x${decoded.height}`;
    }
  }
  if (interaction === "orbit-drag") {
    const finalSweep = drag.centered ? 0.5 : 1;
    const releaseX = Math.round(drag.x + drag.dx * finalSweep);
    const releaseY = Math.round(drag.y + drag.dy * Math.sin(finalSweep * Math.PI));
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: releaseX,
      y: releaseY,
      button: "left",
      buttons: 0,
      clickCount: 1,
    });
    interactionEvents.push({ type: "mouseReleased", x: releaseX, y: releaseY });
  }
  return { frames, srcSize, mode, interactionEvents };
}

// ---- 帧质量分析 / 编码 ----------------------------------------------------

/** 分析一帧不透明 RGB：众数色占比、内容占比、唯一色数。 */
export function analyzeFrameRgb(rgb) {
  const colors = new Map();
  const total = rgb.length / 3;
  for (let i = 0; i < rgb.length; i += 3) {
    const key = (rgb[i] << 16) | (rgb[i + 1] << 8) | rgb[i + 2];
    colors.set(key, (colors.get(key) || 0) + 1);
  }
  let modalCount = 0;
  for (const n of colors.values()) if (n > modalCount) modalCount = n;
  return {
    uniqueColors: colors.size,
    modalRatio: modalCount / total,
    contentRatio: 1 - modalCount / total,
  };
}

/** 帧 RGBA → 深色底不透明 RGB。 */
function flattenFrame(rgba, frameWidth, frameHeight, targetWidth = WIDTH, targetHeight = HEIGHT) {
  let source = rgba;
  let width = frameWidth;
  let height = frameHeight;
  if (width !== targetWidth || height !== targetHeight) {
    source = scaleRgba(rgba, width, height, targetWidth, targetHeight);
    width = targetWidth;
    height = targetHeight;
  }
  return { rgb: flattenToBackground(source), width, height };
}

/** 双线性缩放 RGBA（截图模式输出尺寸可能不等于帧尺寸时使用）。 */
function scaleRgba(rgba, width, height, targetWidth, targetHeight) {
  if (width === targetWidth && height === targetHeight) return Buffer.from(rgba);
  const out = Buffer.alloc(targetWidth * targetHeight * 4);
  for (let y = 0; y < targetHeight; y++) {
    const sy = Math.min(height - 1, Math.max(0, ((y + 0.5) * height) / targetHeight - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < targetWidth; x++) {
      const sx = Math.min(width - 1, Math.max(0, ((x + 0.5) * width) / targetWidth - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(width - 1, x0 + 1);
      const fx = sx - x0;
      const dst = (y * targetWidth + x) * 4;
      for (let c = 0; c < 4; c++) {
        const p00 = rgba[(y0 * width + x0) * 4 + c];
        const p10 = rgba[(y0 * width + x1) * 4 + c];
        const p01 = rgba[(y1 * width + x0) * 4 + c];
        const p11 = rgba[(y1 * width + x1) * 4 + c];
        const top = p00 + (p10 - p00) * fx;
        const bottom = p01 + (p11 - p01) * fx;
        out[dst + c] = Math.round(top + (bottom - top) * fy);
      }
    }
  }
  return out;
}

/** 把逐帧 RGB（不透明，width*height*3）编码为帧条；quantize>1 时先把每个通道量化到该步长。
 *  返回 { png, colorType, frameHashes, analysis }。 */
export function encodeRgbFrames(rgbFrames, { quantize = 1, frameWidth = WIDTH, frameHeight = HEIGHT } = {}) {
  if (!Number.isFinite(quantize) || quantize < 1) throw new Error(`encodeRgbFrames: quantize=${quantize} 非法`);
  const normalized = rgbFrames.map((rgb) => {
    if (quantize === 1) return Buffer.from(rgb);
    const out = Buffer.from(rgb);
    for (let i = 0; i < out.length; i++) out[i] = Math.min(255, Math.round(Math.round(out[i] / quantize) * quantize));
    return out;
  });
  const encoded = encodeStripPng(normalized, frameWidth, frameHeight);
  return {
    png: encoded.bytes,
    colorType: encoded.colorType,
    frameHashes: hashFramesRgb(normalized),
    analysis: normalized.map((rgb) => analyzeFrameRgb(rgb)),
  };
}

/** 把逐帧 RGBA 编码为帧条：返回 { png, frames, frameHashes, colorType, bytes, analysis }。 */
export function encodeFrames(rawFrames, { frameWidth = WIDTH, frameHeight = HEIGHT, quantize = 1 } = {}) {
  const rgbFrames = [];
  for (const { rgba, width, height } of rawFrames) {
    const { rgb } = flattenFrame(rgba, width, height);
    rgbFrames.push(rgb);
  }
  const encoded = encodeRgbFrames(rgbFrames, { quantize, frameWidth, frameHeight });
  return {
    png: encoded.png,
    colorType: encoded.colorType,
    frameHashes: encoded.frameHashes,
    analysis: encoded.analysis,
    rgbFrames,
  };
}

// ---- 单条目：加载 + 抓帧 + 质量判定 --------------------------------------

function isNonEmpty(analysis) {
  return analysis.contentRatio >= NONEMPTY_MIN_CONTENT_RATIO;
}

/** 运行一个示例；成功返回 asset 数据，页面级失败抛出 err.blocked=true 携 observed。 */
async function renderExample(context, example, log) {
  const { cdp, server, catalogById } = context;
  const effect = catalogById.get(example.sourceId);
  const { metrics, ready } = await loadExample({ cdp, server, example, log });
  log(
    `  ${example.sourceId.padEnd(50)} load ${String(metrics.loadMs).padStart(5)}ms rAF=${metrics.animationLoop ? "yes" : "no "} ` +
      `canvas=${metrics.canvases.length} ext=${metrics.externalRequests.length} exc=${metrics.exceptions.length}`
  );
  if (!ready) throw blockedError(`${example.sourceId}: 页面在 45s 内未进入可采样状态（readyState 未完成或本地请求未静默）`, { ...metrics });
  if (example.preAction) {
    const applied = await applyPreAction({ cdp, example });
    if (!applied || !applied.ok) {
      throw blockedError(`${example.sourceId}: preAction 失败：${(applied && applied.reason) || "unknown"}`, { ...metrics, preAction: applied || null });
    }
    const after = await waitForAnimation({ cdp, server });
    if (!after) throw blockedError(`${example.sourceId}: preAction（${applied.kind}）之后 10s 内未出现动画循环/画布`, { ...metrics, preAction: applied });
    metrics.canvases = after.canvases;
    metrics.animationLoop = true;
    metrics.preAction = applied;
    const errorsAfter = summarizeErrors(cdp);
    metrics.exceptions = errorsAfter.exceptions;
    metrics.consoleErrors = errorsAfter.consoleErrors;
    metrics.consoleWarnings = errorsAfter.consoleWarnings.slice(0, 6);
    metrics.externalRequests = summarizeNetwork(cdp, server.port).externalRequests;
  }
  const observed = { ...metrics };
  if (metrics.exceptions.length) {
    throw blockedError(`${example.sourceId}: 页面抛未捕获异常：${metrics.exceptions[0]}`, observed);
  }
  if (metrics.externalRequests.length) {
    throw blockedError(
      `${example.sourceId}: 页面尝试第三方网络请求（离线 DNS 被 --host-resolver-rules 阻断）：${metrics.externalRequests.slice(0, 3).join(", ")}`,
      observed
    );
  }
  const webglError = metrics.consoleErrors.find((t) => /WebGL|webgl|context lost|Error creating/i.test(t));
  if (!metrics.canvases.length && example.capture !== "screenshot") {
    throw blockedError(`${example.sourceId}: 页面未创建 canvas（无 WebGL 渲染输出）${webglError ? "；" + webglError : ""}`, observed);
  }

  // 替换素材核对：带内存替换的示例必须真的请求到 `source: "override"` 响应，否则说明页面用了原素材
  // （无许可素材）或素材路径变了 —— 直接判 blocked，绝不把未替换的原素材烘进帧条。
  const expectedOverrides = EXPECTED_OVERRIDES_BY_EXAMPLE[example.sourceId] || [];
  const servedOverrides = new Set(observed.servedRequests.filter((entry) => entry.source === "override").map((entry) => entry.path));
  const missingOverrides = expectedOverrides.filter((path) => !servedOverrides.has(path));
  if (missingOverrides.length) {
    throw blockedError(
      `${example.sourceId}: 替换素材未被页面请求（${missingOverrides.join(", ")}），拒绝把无许可的原素材烘进帧条`,
      observed
    );
  }

  // 固定第三方模块核对：import map 必须已被服务器改写成本地 /vendor 路径、页面实际 import map 与之一致、
  // 且本地 vendor 文件真的被请求；否则说明仍在依赖 CDN（离线烘焙失败或改写失效）。
  const vendorRewrites = IMPORT_MAP_REWRITES[example.sourceId] || [];
  if (vendorRewrites.length) {
    const servedVendor = new Set(observed.servedRequests.filter((entry) => entry.source === "vendor").map((entry) => entry.path));
    const missingVendor = vendorRewrites.map((rule) => rule.to).filter((path) => !servedVendor.has(path));
    const importMap = observed.importMap || {};
    const imports = (importMap && importMap.imports) || {};
    const mismatch = vendorRewrites.filter((rule) => imports[rule.module] !== rule.to).map((rule) => rule.module);
    const cdnLeft = JSON.stringify(importMap).includes("cdn.jsdelivr.net");
    if (missingVendor.length || mismatch.length || cdnLeft) {
      throw blockedError(
        `${example.sourceId}: import map 未改写成本地 vendor 路径（未被请求：${missingVendor.join(", ") || "无"}；` +
          `map 不符：${mismatch.join(", ") || "无"}；CDN 残留：${cdnLeft}）`,
        observed
      );
    }
  }

  let captured;
  const captureStarted = Date.now();
  try {
    captured = await captureFrames({ cdp, example, log });
  } catch (err) {
    observed.captureError = String((err && err.message) || err);
    throw blockedError(`${example.sourceId}: 抓帧失败：${observed.captureError}`, observed);
  }
  observed.captureMs = Date.now() - captureStarted;
  observed.capture = { srcSize: captured.srcSize, mode: captured.mode, frames: captured.frames.length, interactionEvents: captured.interactionEvents };
  if (!captured.frames.length) throw blockedError(`${example.sourceId}: 未抓到任何帧`, observed);

  const encoded = encodeFrames(captured.frames);

  const nonEmptyThreshold = example.minContentRatio ?? NONEMPTY_MIN_CONTENT_RATIO;
  const nonEmpty = encoded.analysis.filter((a) => a.contentRatio >= nonEmptyThreshold).length;
  const unique = new Set(encoded.frameHashes).size;
  observed.samples = {
    frames: encoded.analysis.length,
    nonEmptyFrames: nonEmpty,
    uniqueFrames: unique,
    contentRatio: encoded.analysis.map((a) => Number(a.contentRatio.toFixed(4))),
    uniqueColors: encoded.analysis.map((a) => a.uniqueColors),
    frameHashes: encoded.frameHashes,
  };
  if (nonEmpty < 2) {
    throw blockedError(
      `${example.sourceId}: 采样 ${encoded.analysis.length} 帧中仅 ${nonEmpty} 帧非空（内容占比阈值 ${nonEmptyThreshold}），无法构成动画；` +
        `页面动画循环=${metrics.animationLoop ? "有" : "无"}，contentRatio=[${observed.samples.contentRatio.join(",")}]`,
      observed
    );
  }
  if (unique < 2) {
    throw blockedError(
      `${example.sourceId}: 采样 ${encoded.analysis.length} 帧画面完全相同（uniqueFrames=1），该示例在固定采样窗口内无动画；` +
        `页面动画循环=${metrics.animationLoop ? "有" : "无"}`,
      observed
    );
  }
  if (example.minUniqueFrames && unique < example.minUniqueFrames) {
    throw blockedError(
      `${example.sourceId}: 采样 ${encoded.analysis.length} 帧中仅 ${unique} 个不同画面（低于 ${example.minUniqueFrames} 帧阈值），判定为静态/近静态示例。` +
        (example.minUniqueReason ? `${example.minUniqueReason}` : ""),
      observed
    );
  }

  const sourcePath = `examples/${example.sourceId}.html`;
  const sourceFile = join(context.checkout.dir, sourcePath);
  const sourceSha256 = sha256(readFileSync(sourceFile));
  // 替换素材/固定 vendor 的逐条记录（路径、版本、许可、SHA256、本次实际服务字节数）写进 generation。
  const overrideDetails = expectedOverrides.map((path) => {
    const plan = REPLACEMENT_ASSETS.find((item) => item.path === path);
    const servedEntry = observed.servedRequests.find((entry) => entry.path === path && entry.source === "override");
    return {
      path,
      replacement: plan.replacement,
      replacedOriginal: plan.replacedOriginal,
      bytes: plan.bytes,
      sha256: plan.sha256,
      servedBytes: servedEntry ? servedEntry.bytes : null,
    };
  });
  const vendorIds = example.vendorModules || [...new Set(vendorRewrites.map((rule) => rule.vendorId))];
  const vendorDetails = vendorIds.map((id) => {
    const pkg = VENDOR_PACKAGES.find((item) => item.id === id);
    if (!pkg) throw new Error(`${example.sourceId}: 未知 vendor 模块 ${id}`);
    const entry = pkg.files.find((file) => file.path === pkg.entryFile) || pkg.files[0];
    const servedEntry = observed.servedRequests.find((item) => item.source === "vendor" && item.path === pkg.localUrl);
    return {
      id: pkg.id,
      name: pkg.name,
      version: pkg.version,
      repo: pkg.repo,
      license: pkg.license,
      licenseFile: pkg.licenseFile,
      cdnUrl: pkg.cdnUrl,
      localUrl: pkg.localUrl,
      entryFile: pkg.entryFile,
      bytes: entry.bytes,
      sha256: entry.sha256,
      servedBytes: servedEntry ? servedEntry.bytes : null,
    };
  });
  const asset = {
    uid: `${PROJECT_ID}:${example.sourceId}`,
    sourceId: example.sourceId,
    name: effect.name,
    sourcePath,
    sourceSha256,
    file: `${MEDIA_DIR}/${example.sourceId}.png`,
    width: WIDTH,
    height: HEIGHT,
    frames: encoded.analysis.length,
    fps: FPS,
    duration: encoded.analysis.length / FPS,
    loop: true,
    bytes: encoded.png.length,
    colorType: encoded.colorType,
    frameHashes: encoded.frameHashes,
    generation: {
      exampleUrl: `https://threejs.org/examples/${example.sourceId}.html`,
      capture: captured.mode,
      viewport: [viewportOf(example).width, viewportOf(example).height],
      deviceScaleFactor: 1,
      frameSize: [WIDTH, HEIGHT],
      simHz: SIM_HZ,
      fps: FPS,
      captureEvery: CAPTURE_EVERY,
      leadTicks: leadTicksOf(example),
      frames: encoded.analysis.length,
      sampling: `virtual-clock rAF stepping @ ${SIM_HZ} Hz; capture every ${CAPTURE_EVERY} steps (${FPS} fps); render viewport ${viewportOf(example).width}×${viewportOf(example).height} downscaled to ${WIDTH}×${HEIGHT} in page`,
      colorQuantization: "none (8-bit RGB)",
      interaction: example.interaction || null,
      interactionDrag: example.interactionDrag || null,
      interactionEvents: captured.interactionEvents,
      preAction: metrics.preAction || null,
      renderer: metrics.webgpuAdapter && metrics.webgpuAdapter.adapter
        ? "WebGPU (hardware adapter)"
        : metrics.webgl2
          ? "WebGL2 (hardware ANGLE)"
          : "software rendering",
      webgpuAdapter: metrics.webgpuAdapter || null,
      capturedVia: captured.mode === "canvas" ? "in-page canvas.toDataURL after scale to frame size" : "CDP Page.captureScreenshot (viewport clip)",
      assetOverrides: overrideDetails.length ? overrideDetails : null,
      vendorModules: vendorDetails.length ? vendorDetails : null,
      importMapRewrite: vendorRewrites.length
        ? {
            rewrites: vendorRewrites.map((rule) => ({ module: rule.module, from: rule.from, to: rule.to })),
            observedImportMap: observed.importMap || null,
            servedVendorRequests: observed.servedRequests
              .filter((entry) => entry.source === "vendor")
              .map((entry) => ({ path: entry.path, bytes: entry.bytes })),
          }
        : null,
    },
  };
  return { asset, png: encoded.png, rgbFrames: encoded.rgbFrames, observed, metrics };
}

function blockedError(reason, observed) {
  const err = new Error(reason);
  err.blocked = true;
  err.observed = observed;
  return err;
}

// ---- checkedInputs / attribution -----------------------------------------

/** 记录固定版本检出内若干文件的 {path,exists,bytes,sha256}（blocked 证据）。 */
export function readCheckedInputs(checkoutDir, paths) {
  return paths.map((path) => {
    const abs = join(checkoutDir, path);
    if (!existsSync(abs)) return { path, exists: false, bytes: null, sha256: null };
    const buf = readFileSync(abs);
    return { path, exists: true, bytes: buf.length, sha256: sha256(buf) };
  });
}

/** 提取示例页 #info 的署名/说明文本（含链接文字），作为 credits 证据。 */
export function extractDemoCredits(html) {
  const match = /<div id="info">([\s\S]*?)<\/div>/.exec(html);
  if (!match) return [];
  const links = [];
  const anchorRe = /<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let anchor;
  while ((anchor = anchorRe.exec(match[1]))) {
    links.push({ text: anchor[2].replace(/<[^>]+>/g, "").trim(), url: anchor[1] });
  }
  const text = match[1]
    .replace(anchorRe, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&eacute;/g, "é")
    .replace(/\s+/g, " ")
    .trim();
  return [{ text: text.slice(0, 300), links }];
}

export function buildAttribution({ commit } = {}) {
  return (
    "three.js examples © 2010-2026 three.js authors (https://github.com/mrdoob/three.js), MIT License。 " +
    `帧条由 ${BAKER_REL} 在 headless Chrome（硬件 ANGLE + WebGPU）中加载固定 commit ` +
    `${commit || PINNED_COMMIT} 的 examples/*.html 离线烘焙：本地 node:http 静态服务器只读挂载检出根目录，` +
    "import map 只解析 build/three.module.js 与 examples/jsm，贴图/模型均取自检出内；--host-resolver-rules=MAP * ~NOTFOUND " +
    "阻断一切外部域名解析，未联网。逐页用固定步进的虚拟时钟驱动 rAF/定时器并固定 Math.random seed，按 10 fps " +
    "抓取 20 帧等间隔画面，编码为 192×108 横向 PNG 帧条。上游源码/贴图/模型不复制进本仓库，仅提交预渲染帧与署名。" +
    "个别示例使用仓库内自带第三方资产，其许可声明保留在固定版本检出中（LeePerrySmith 头模 CC BY 3.0；" +
    "DamagedHelmet CC BY-NC；ROME lensflare 贴图 CC BY-NC-SA 3.0；Humus cube maps 免费使用需署名、商业发布需授权），" +
    "逐条见 assetLicenses 与 asset.credits。" +
    "检出内无作者/来源/许可声明的示例素材（examples/textures/hardwood2_diffuse.jpg、examples/textures/cube/pisa/*.png、" +
    "examples/models/gltf/godrays_demo.glb、Reallusion iClone male02/female02）未发布，改用 " +
    "gallery/tools/three-generated-assets.mjs 生成的 CC0-1.0 替代素材在烘焙服务器内存替换，示例逻辑不变；" +
    "替换清单与 SHA256 见 generation.assetOverrides，替换依据/replacedOriginal 见 project.assetCredits。" +
    "webgl_postprocessing_godrays 的 jsDelivr CDN 依赖（postprocessing@6.39.1、three-good-godrays@0.12.0，均 Zlib 许可）" +
    "固定为 gallery/vendor 下的本地副本，烘焙时把示例 import map 的 CDN URL 改写为本地 /vendor 路径，" +
    "版本/许可全文/SHA256 记录在 project.vendorPackages 与每条 asset 的 generation.vendorModules。"
  );
}

// ---- 创建/覆盖判定与 --check ---------------------------------------------

/** 构造 media index（写盘内容）。 */
export function buildMediaIndex({ checkout, project, assets, demoMeta }) {
  const licenseText = readFileSync(join(checkout.dir, "LICENSE"), "utf8").replace(/\r\n/g, "\n");
  if (!/The MIT License/.test(licenseText) || !/three\.js authors/.test(licenseText)) {
    throw new Error(`${PROJECT_ID}: LICENSE 不像 three.js MIT 许可文本`);
  }
  return {
    projectId: PROJECT_ID,
    project: {
      repo: REPO,
      commit: checkout.commit,
      license: LICENSE_ID,
      licenseText,
      attribution: buildAttribution({ commit: checkout.commit }),
      assetLicenses: ASSET_CREDITS,
      // 生成替换素材（CC0-1.0）：build.mjs 会把 basis/replacedOriginal 渲染进 HTML 许可区。
      assetCredits: REPLACEMENT_CREDITS,
      replacementAssets: replacementAssetDigests(),
      // 非替换素材的页面署名（目前是 linkedparticles 的原作者，见 three-generated-assets.mjs）。
      exampleAttributions: Object.values(EXAMPLE_ATTRIBUTIONS).flat(),
      // 固定本地第三方模块：版本/许可/许可全文路径/CDN 原 URL/本地 URL/SHA256。
      vendorPackages: VENDOR_PACKAGES.map((pkg) => ({
        id: pkg.id,
        name: pkg.name,
        version: pkg.version,
        repo: pkg.repo,
        license: pkg.license,
        licenseFile: pkg.licenseFile,
        packageFile: pkg.packageFile,
        readmeFile: pkg.readmeFile,
        moduleSpecifier: pkg.moduleSpecifier,
        cdnUrl: pkg.cdnUrl,
        localUrl: pkg.localUrl,
        entryFile: pkg.entryFile,
        files: pkg.files.map(({ path, bytes, sha256: fileSha }) => ({ path, bytes, sha256: fileSha })),
      })),
    },
    generator: BAKER_REL,
    generation: {
      fps: FPS,
      maxFrames: MAX_FRAMES,
      width: WIDTH,
      height: HEIGHT,
      simHz: SIM_HZ,
      captureEvery: CAPTURE_EVERY,
      method: "deterministic virtual-clock rAF stepping + in-page canvas capture (headless Chrome, hardware ANGLE/WebGPU)",
      browser: demoMeta.browser,
      chromeArgs: demoMeta.chromeArgs,
      rendererNote:
        "WebGL2 via hardware ANGLE; WebGPU examples use the machine WebGPU adapter (headless Chrome 158 without --use-angle=swiftshader). " +
        "navigator.gpu.requestAdapter() result is recorded per asset in observed.webgpuAdapter.",
      reproducibility:
        "Virtual clock + fixed Math.random seed + network-quiet wait before stepping + fixed PNG encoder; repeated bakes on the same machine/Chrome version " +
        "are byte-identical. Cross-Chrome/OS rasterization differences can change pixels; --check validates the committed artifacts themselves (PNG structure, bytes, frameHashes, index), not a browser re-run.",
      colorPolicy:
        "Frames are encoded as 8-bit RGB by default; if the total exceeds 90% of the 10 MB budget, the largest strips are deterministically re-encoded with per-channel quantization " +
        "(step 4 -> 8 -> 16) only until the budget fits. The actual step is recorded per asset in generation.colorQuantization; frameHashes always describe the committed quantized pixels.",
      assetPolicy:
        "Original third-party art without a verifiable redistribution licence in the pinned checkout is never published: the served bytes are " +
        "generated in memory by gallery/tools/three-generated-assets.mjs (CC0-1.0) and recorded per asset in generation.assetOverrides " +
        "(path / replacedOriginal / bytes / SHA256); project.assetCredits records the licence basis. The example logic itself is unchanged.",
      vendorPolicy:
        "For examples whose import map pulls npm modules from jsDelivr (postprocessing@6.39.1, three-good-godrays@0.12.0; both Zlib), unmodified copies " +
        "are pinned under gallery/vendor with full licence text + SHA256, mounted read-only at /vendor/ during the bake, and the served import map is " +
        "rewritten to those local URLs; the observed import map and served vendor files are recorded per asset in generation.importMapRewrite.",
      sampling: {
        framesPerAsset: "20 (interactive/very heavy: 16)",
        cadence: "capture every 2 virtual steps @ 20 Hz => 10 fps",
        lead: "8 virtual steps (0.4 s; interactive/very heavy/webgpu: 0/16/24 steps, see per-asset generation.leadTicks)",
        renderViewport: "384×216 (2×SSAA) by default, downscaled to 192×108 in page; DOM/interactive examples use 192×108 or their own viewport (per-asset generation.viewport)",
        frameSize: [WIDTH, HEIGHT],
        background: BACKGROUND_HEX,
        replacements: "webgl_postprocessing_backgrounds / webgl_postprocessing_godrays / webgl_points_dynamic serve generated CC0 assets from memory (gallery/tools/three-generated-assets.mjs)",
        vendor: "webgl_postprocessing_godrays loads postprocessing@6.39.1 + three-good-godrays@0.12.0 from gallery/vendor via an import-map rewrite",
      },
    },
    assets,
  };
}

/** 构造 blocked coverage 文件（写盘内容）。 */
export function buildCoverage({ checkout, blocked, summary }) {
  return {
    projectId: PROJECT_ID,
    project: REPO,
    commit: checkout.commit,
    license: LICENSE_ID,
    generator: BAKER_REL,
    scope: "three 46 条候选（work/tmp/coverage-audit/candidates.json 的 three family）逐 UID 处置中的 blocked 部分；成功条目见 gallery/sources/media-three.json",
    method:
      "headless Chrome（--headless=new，硬件 ANGLE/WebGPU；WebGPU 示例用本机 adapter）+ 本地 node:http 静态服务器（127.0.0.1，只读挂载固定版本检出）；" +
      "固定步进虚拟时钟驱动 rAF，CDP 合成 pointer 事件处理交互型示例；--host-resolver-rules=MAP * ~NOTFOUND 保证不联网。",
    summary,
    entries: blocked,
  };
}

/**
 * blocked 条目的结构化原因（静态帧 / 空帧 / 加载失败 / 素材许可 / CDN 依赖 / 替换失败），
 * 写进 candidates-three.json 的 `blockers` 数组，供 --check 与测试复核。
 */
export function describeBlockers(example, failure) {
  const blockers = [];
  const observed = (failure && failure.observed) || {};
  const samples = observed.samples;
  if (samples) {
    if (samples.uniqueFrames <= 1) {
      blockers.push({
        code: "static-frames",
        detail:
          `采样 ${samples.frames} 帧只有 ${samples.uniqueFrames} 个不同画面：示例在固定采样窗口内没有时间维动画` +
          (example.minUniqueReason ? `（${example.minUniqueReason}）` : "（画面依赖原生交互而非自动播放）"),
      });
    }
    if (samples.nonEmptyFrames < 2) {
      blockers.push({ code: "empty-frames", detail: `采样 ${samples.frames} 帧仅 ${samples.nonEmptyFrames} 帧非空（内容占比低于阈值）` });
    }
  }
  if (observed.timeout) blockers.push({ code: "load-timeout", detail: "页面 45s 内未进入可采样状态（readyState 未完成或本地请求未静默）" });
  const licenses = ASSET_CREDITS.filter((credit) => credit.usedIn.includes(example.sourceId));
  if (licenses.length) {
    blockers.push({
      code: "asset-license",
      detail: licenses.map((credit) => `${credit.title}：${credit.license}（${credit.licenseFile}）`).join("；"),
    });
  }
  const message = String((failure && failure.message) || "");
  if (/第三方网络请求|cdn\.jsdelivr/i.test(message) && !/import map 未改写/.test(message)) {
    blockers.push({ code: "cdn-dependency", detail: "页面依赖 jsDelivr CDN 的第三方模块，离线烘焙下加载失败（需固定本地 vendor 副本 + import map 改写）" });
  }
  if (/替换素材未被/.test(message)) blockers.push({ code: "asset-replacement", detail: "无许可原素材的生成替换未被页面请求，拒绝发布该帧条" });
  return blockers;
}

/** 只读校验：JSON 结构、PNG 尺寸/字节/frameHashes、许可/commit、46 UID 覆盖、blocked 证据。 */
export function checkArtifacts({ root = MODULE_ROOT, checkoutDir } = {}) {
  const problems = [];
  const check = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const targetRoot = resolve(root);
  const indexPath = join(targetRoot, INDEX_FILE);
  const coveragePath = join(targetRoot, COVERAGE_FILE);
  check(existsSync(indexPath), `缺少 ${INDEX_FILE}（先运行 ${BAKER_CMD}）`);
  check(existsSync(coveragePath), `缺少 ${COVERAGE_FILE}（先运行 ${BAKER_CMD}）`);
  if (problems.length) return { ok: false, problems, stats: null };

  let index;
  let coverage;
  try {
    index = JSON.parse(readFileSync(indexPath, "utf8"));
  } catch (err) {
    return { ok: false, problems: [`${INDEX_FILE} 不是合法 JSON: ${err.message}`], stats: null };
  }
  try {
    coverage = JSON.parse(readFileSync(coveragePath, "utf8"));
  } catch (err) {
    return { ok: false, problems: [`${COVERAGE_FILE} 不是合法 JSON: ${err.message}`], stats: null };
  }

  check(index.projectId === PROJECT_ID, `${INDEX_FILE}: projectId 不是 ${PROJECT_ID}`);
  check(index.project && index.project.repo === REPO, `${INDEX_FILE}: project.repo 不是 ${REPO}`);
  check(index.project && index.project.commit === PINNED_COMMIT, `${INDEX_FILE}: project.commit 不是 ${PINNED_COMMIT}`);
  check(index.project && index.project.license === LICENSE_ID, `${INDEX_FILE}: project.license 不是 ${LICENSE_ID}`);
  check(
    index.project && typeof index.project.licenseText === "string" && /The MIT License/.test(index.project.licenseText) && /three\.js authors/.test(index.project.licenseText),
    `${INDEX_FILE}: project.licenseText 缺少 three.js MIT 正文`
  );
  check(index.project && typeof index.project.attribution === "string" && index.project.attribution.includes("MIT"), `${INDEX_FILE}: project.attribution 缺 MIT 署名`);
  check(Array.isArray(index.assets) && index.assets.length > 0, `${INDEX_FILE}: assets 为空`);

  // ---- 生成替换素材（CC0）契约：清单必须与生成器逐字节一致 ----
  const replacementByPath = new Map(replacementAssetDigests().map((item) => [item.path, item]));
  const recordedReplacements = Array.isArray(index.project && index.project.replacementAssets) ? index.project.replacementAssets : [];
  check(recordedReplacements.length === replacementByPath.size, `${INDEX_FILE}: project.replacementAssets 数量 ${recordedReplacements.length} != ${replacementByPath.size}`);
  for (const item of replacementByPath.values()) {
    const recorded = recordedReplacements.find((entry) => entry.path === item.path);
    check(!!recorded, `${INDEX_FILE}: project.replacementAssets 缺 ${item.path}`);
    if (!recorded) continue;
    check(recorded.bytes === item.bytes, `${INDEX_FILE}: 替换素材 ${item.path} 字节 ${recorded.bytes} != 生成器 ${item.bytes}`);
    check(recorded.sha256 === item.sha256, `${INDEX_FILE}: 替换素材 ${item.path} SHA256 与生成器不一致（生成器有改动需重新烘焙）`);
    check(recorded.replacedOriginal === item.replacedOriginal, `${INDEX_FILE}: 替换素材 ${item.path} replacedOriginal 不符`);
  }
  const replacementCredits = Array.isArray(index.project && index.project.assetCredits) ? index.project.assetCredits : [];
  check(replacementCredits.length === REPLACEMENT_CREDITS.length, `${INDEX_FILE}: project.assetCredits 数量 ${replacementCredits.length} != ${REPLACEMENT_CREDITS.length}`);
  for (const credit of replacementCredits) {
    check(typeof credit.title === "string" && credit.title.length > 10, `${INDEX_FILE}: assetCredits 条目缺 title`);
    check(credit.license === "CC0-1.0", `${INDEX_FILE}: assetCredits “${credit.title}” 许可应为 CC0-1.0（实际 ${credit.license}）`);
    check(typeof credit.basis === "string" && credit.basis.length > 40, `${INDEX_FILE}: assetCredits “${credit.title}” 缺替换依据 basis`);
    check(typeof credit.replacedOriginal === "string" && credit.replacedOriginal.length > 10, `${INDEX_FILE}: assetCredits “${credit.title}” 缺 replacedOriginal`);
    check(credit.licenseUrl === "https://creativecommons.org/publicdomain/zero/1.0/", `${INDEX_FILE}: assetCredits “${credit.title}” 缺 CC0 许可链接`);
  }

  // ---- 固定第三方模块（gallery/vendor）契约：文件 SHA256 + 许可全文 + 版本 ----
  const recordedVendorPackages = Array.isArray(index.project && index.project.vendorPackages) ? index.project.vendorPackages : [];
  check(recordedVendorPackages.length === VENDOR_PACKAGES.length, `${INDEX_FILE}: project.vendorPackages 数量 ${recordedVendorPackages.length} != ${VENDOR_PACKAGES.length}`);
  const vendorDiskCheck = verifyVendorPackages({ readFile: (rel) => readFileSync(join(targetRoot, rel)) });
  for (const problem of vendorDiskCheck.problems) problems.push(`vendor：${problem}`);
  for (const pkg of VENDOR_PACKAGES) {
    const recorded = recordedVendorPackages.find((entry) => entry.id === pkg.id);
    check(!!recorded, `${INDEX_FILE}: project.vendorPackages 缺 ${pkg.id}`);
    if (!recorded) continue;
    check(recorded.version === pkg.version, `${INDEX_FILE}: vendor ${pkg.name} 版本 ${recorded.version} != ${pkg.version}`);
    check(recorded.license === pkg.license, `${INDEX_FILE}: vendor ${pkg.name} 许可 ${recorded.license} != ${pkg.license}`);
    check(recorded.licenseFile === pkg.licenseFile, `${INDEX_FILE}: vendor ${pkg.name} licenseFile 不符`);
    check(recorded.cdnUrl === pkg.cdnUrl && recorded.localUrl === pkg.localUrl, `${INDEX_FILE}: vendor ${pkg.name} CDN/本地 URL 记录不符`);
    for (const file of pkg.files) {
      const rec = (recorded.files || []).find((entry) => entry.path === file.path);
      check(!!rec, `${INDEX_FILE}: vendor ${pkg.name} 缺文件记录 ${file.path}`);
      if (rec) {
        check(rec.bytes === file.bytes, `${INDEX_FILE}: vendor ${file.path} 字节记录不符`);
        check(rec.sha256 === file.sha256, `${INDEX_FILE}: vendor ${file.path} SHA256 记录不符`);
      }
    }
  }

  // ---- 非替换素材署名（linkedparticles 原作者）契约 ----
  const recordedAttributions = Array.isArray(index.project && index.project.exampleAttributions) ? index.project.exampleAttributions : [];
  const expectedAttributions = Object.values(EXAMPLE_ATTRIBUTIONS).flat();
  check(recordedAttributions.length === expectedAttributions.length, `${INDEX_FILE}: project.exampleAttributions 数量不符`);
  for (const attribution of expectedAttributions) {
    const recorded = recordedAttributions.find((entry) => entry.creator === attribution.creator && entry.sourceUrl === attribution.sourceUrl);
    check(!!recorded, `${INDEX_FILE}: project.exampleAttributions 缺 ${attribution.creator} / ${attribution.sourceUrl}`);
    if (recorded) {
      check(recorded.license === attribution.license && recorded.licenseUrl === attribution.licenseUrl, `${INDEX_FILE}: ${attribution.creator} 的许可记录不符`);
      check(recorded.basis === attribution.basis, `${INDEX_FILE}: ${attribution.creator} 的许可依据不符`);
    }
  }

  const catalog = readCatalogProject({ root: targetRoot });
  const expectedUids = new Set(catalog.effects.map((e) => `${PROJECT_ID}:${e.id}`));
  const seen = new Set();
  let totalBytes = 0;
  let maxAsset = null;
  const assets = Array.isArray(index.assets) ? index.assets : [];
  for (const asset of assets) {
    const label = asset && asset.uid ? asset.uid : "<unnamed>";
    check(asset && typeof asset.uid === "string", `${INDEX_FILE}: 资产缺 uid`);
    if (!asset || typeof asset.uid !== "string") continue;
    check(!seen.has(asset.uid), `${label}: uid 重复`);
    seen.add(asset.uid);
    check(expectedUids.has(asset.uid), `${label}: 不在 catalog 的 46 条内`);
    check(asset.width === WIDTH && asset.height === HEIGHT, `${label}: 帧尺寸 ${asset.width}×${asset.height}，期望 ${WIDTH}×${HEIGHT}`);
    check(asset.width <= 200, `${label}: 帧宽 ${asset.width} > 200`);
    check(Number.isInteger(asset.frames) && asset.frames >= 2 && asset.frames <= MAX_FRAMES, `${label}: frames=${asset.frames} 超出 2..${MAX_FRAMES}`);
    check(asset.fps >= 8 && asset.fps <= 15, `${label}: fps=${asset.fps} 超出 8..15`);
    check(Math.abs(asset.duration - asset.frames / asset.fps) < 1e-9, `${label}: duration ${asset.duration} != frames/fps`);
    check(asset.loop === true, `${label}: loop 应为 true`);
    check(/^[0-9a-f]{64}$/.test(asset.sourceSha256 || ""), `${label}: sourceSha256 非法`);
    check(asset.sourcePath === `examples/${asset.sourceId}.html`, `${label}: sourcePath 应为 examples/<sourceId>.html`);
    check(asset.file === `${MEDIA_DIR}/${asset.sourceId}.png`, `${label}: file 路径非法（期望 ${MEDIA_DIR}/<sourceId>.png）`);
    check(asset.generation && asset.generation.exampleUrl === `https://threejs.org/examples/${asset.sourceId}.html`, `${label}: generation.exampleUrl 非法`);
    check(asset.generation && Array.isArray(asset.generation.viewport), `${label}: generation.viewport 缺失`);
    // 配置一致性：EXAMPLES 里的交互方式/帧数必须反映到产物 generation 里。
    const exampleConfig = EXAMPLES.find((entry) => entry.sourceId === asset.sourceId);
    if (exampleConfig && exampleConfig.interaction) {
      check(asset.generation.interaction === exampleConfig.interaction, `${label}: generation.interaction 应为 ${exampleConfig.interaction}`);
      check(Array.isArray(asset.generation.interactionEvents) && asset.generation.interactionEvents.length > 0, `${label}: 交互型示例缺 interactionEvents 证据`);
    }
    if (exampleConfig && exampleConfig.frames) check(asset.frames === exampleConfig.frames, `${label}: frames 应为 ${exampleConfig.frames}（实际 ${asset.frames}）`);
    // 生成替换素材（CC0）：逐路径核对生成器 SHA256、replacedOriginal、实际服务字节数。
    const expectedOverrides = EXPECTED_OVERRIDES_BY_EXAMPLE[asset.sourceId] || [];
    const recordedOverrides = Array.isArray(asset.generation.assetOverrides) ? asset.generation.assetOverrides : [];
    if (expectedOverrides.length) {
      check(recordedOverrides.length === expectedOverrides.length, `${label}: generation.assetOverrides 数量 ${recordedOverrides.length} != ${expectedOverrides.length}`);
      for (const path of expectedOverrides) {
        const rec = recordedOverrides.find((entry) => entry.path === path);
        check(!!rec, `${label}: generation.assetOverrides 缺 ${path}`);
        if (!rec) continue;
        const plan = replacementByPath.get(path);
        check(!!plan, `${label}: 替换素材 ${path} 不在生成清单内`);
        if (plan) {
          check(rec.bytes === plan.bytes && rec.sha256 === plan.sha256, `${label}: ${path} 字节/SHA256 与生成器不一致`);
          check(rec.sha256 === plan.sha256, `${label}: ${path} SHA256 与生成器不一致`);
        }
        check(typeof rec.replacedOriginal === "string" && rec.replacedOriginal.length > 0, `${label}: ${path} 缺 replacedOriginal`);
        check(rec.servedBytes === rec.bytes, `${label}: ${path} 实际服务字节 ${rec.servedBytes} != 替换字节 ${rec.bytes}（页面可能用了原素材）`);
      }
      const cc0Credits = (asset.assetLicenses || []).filter((credit) => credit.license === "CC0-1.0" && credit.replacedOriginal);
      check(cc0Credits.length > 0, `${label}: asset.assetLicenses 缺 CC0 替换素材署名（含 replacedOriginal）`);
    } else {
      check(recordedOverrides.length === 0, `${label}: 无替换计划的示例不应记录 generation.assetOverrides`);
    }
    // 固定第三方模块：import map 改写 + 本地 vendor 服务 + 版本/许可/SHA256 证据。
    const vendorRules = IMPORT_MAP_REWRITES[asset.sourceId] || [];
    const recordedVendor = Array.isArray(asset.generation.vendorModules) ? asset.generation.vendorModules : [];
    if (vendorRules.length) {
      const rewrite = asset.generation.importMapRewrite || {};
      check(Array.isArray(rewrite.rewrites), `${label}: generation.importMapRewrite.rewrites 缺失`);
      const observedImports = (rewrite.observedImportMap && rewrite.observedImportMap.imports) || {};
      for (const rule of vendorRules) {
        check((rewrite.rewrites || []).some((entry) => entry.to === rule.to), `${label}: importMapRewrite 缺 ${rule.module} → ${rule.to}`);
        check(observedImports[rule.module] === rule.to, `${label}: 页面实际 import map 的 ${rule.module} 不是本地路径（${observedImports[rule.module]}）`);
      }
      check(!JSON.stringify(rewrite.observedImportMap || {}).includes("cdn.jsdelivr.net"), `${label}: 页面 import map 仍含 jsdelivr CDN URL`);
      check(recordedVendor.length === vendorRules.length, `${label}: generation.vendorModules 数量 ${recordedVendor.length} != ${vendorRules.length}`);
      for (const rule of vendorRules) {
        const pkg = VENDOR_PACKAGES.find((item) => item.id === rule.vendorId);
        const rec = recordedVendor.find((entry) => entry.id === rule.vendorId);
        check(!!rec, `${label}: generation.vendorModules 缺 ${rule.vendorId}`);
        if (!rec || !pkg) continue;
        check(rec.version === pkg.version && rec.license === pkg.license, `${label}: ${pkg.id} 版本/许可记录不符`);
        check(rec.licenseFile === pkg.licenseFile, `${label}: ${pkg.id} licenseFile 记录不符`);
        check(rec.sha256 === pkg.files[0].sha256 && rec.bytes === pkg.files[0].bytes, `${label}: ${pkg.id} SHA256/字节与 vendor 清单不符`);
        check(rec.localUrl === pkg.localUrl && rec.cdnUrl === pkg.cdnUrl, `${label}: ${pkg.id} CDN/本地 URL 记录不符`);
        check(rec.servedBytes === rec.bytes, `${label}: ${pkg.id} 本地 vendor 文件未被服务（servedBytes=${rec.servedBytes}）`);
      }
      check(Array.isArray(rewrite.servedVendorRequests) && rewrite.servedVendorRequests.length > 0, `${label}: 缺本地 vendor 请求证据`);
    } else {
      check(recordedVendor.length === 0, `${label}: 未使用 vendor 的示例不应记录 generation.vendorModules`);
    }
    // 非替换素材署名（linkedparticles 原作者）必须同时出现在 asset.assetLicenses 与 asset.credits。
    for (const attribution of EXAMPLE_ATTRIBUTIONS[asset.sourceId] || []) {
      const rec = (asset.assetLicenses || []).find((credit) => credit.creator === attribution.creator && credit.sourceUrl === attribution.sourceUrl);
      check(!!rec, `${label}: asset.assetLicenses 缺原作者署名 ${attribution.creator}（${attribution.sourceUrl}）`);
      if (rec) {
        check(rec.license === attribution.license, `${label}: 原作者署名许可应为 ${attribution.license}`);
        check(rec.licenseUrl === attribution.licenseUrl, `${label}: 原作者署名缺 MIT 许可链接`);
        check(rec.basis === attribution.basis, `${label}: 原作者署名缺许可依据 basis`);
      }
      const creditsRaw = JSON.stringify(asset.credits || []);
      check(creditsRaw.includes(attribution.creator), `${label}: asset.credits 缺原作者 ${attribution.creator}`);
      check(creditsRaw.includes(attribution.sourceUrl), `${label}: asset.credits 缺原实验链接 ${attribution.sourceUrl}`);
    }
    check(Array.isArray(asset.frameHashes) && asset.frameHashes.length === asset.frames, `${label}: frameHashes 数量与 frames 不一致`);
    if (Array.isArray(asset.frameHashes)) {
      for (const hash of asset.frameHashes) check(/^[0-9a-f]{16}$/.test(hash), `${label}: frameHash 格式错误 ${hash}`);
    }
    const abs = join(targetRoot, asset.file);
    check(existsSync(abs), `${label}: 文件缺失 ${asset.file}`);
    if (!existsSync(abs)) continue;
    const buf = readFileSync(abs);
    check(buf.length === asset.bytes, `${label}: 字节数不符（磁盘 ${buf.length}，index ${asset.bytes}）`);
    totalBytes += buf.length;
    if (!maxAsset || buf.length > maxAsset.bytes) maxAsset = { uid: asset.uid, bytes: buf.length };
    const header = parsePngHeader(buf);
    check(!!header, `${label}: 不是 PNG`);
    if (!header) continue;
    check(header.width === asset.frames * asset.width && header.height === asset.height, `${label}: PNG ${header.width}×${header.height} != ${asset.frames}×${asset.width} × ${asset.height}`);
    check(header.bitDepth === 8, `${label}: bitDepth ${header.bitDepth} != 8`);
    check(header.colorType === 2 || header.colorType === 3, `${label}: colorType ${header.colorType} 不在 {2,3}`);
    check(header.colorType === asset.colorType, `${label}: colorType 不符（磁盘 ${header.colorType}，index ${asset.colorType}）`);
    const allowed = ["IHDR", "PLTE", "IDAT", "IEND"];
    for (const chunk of header.chunkTypes) check(allowed.includes(chunk), `${label}: 不允许的 PNG chunk ${chunk}`);
    let decoded;
    try {
      decoded = decodePng(buf);
    } catch (err) {
      problems.push(`${label}: PNG 解码失败 ${err.message}`);
      continue;
    }
    let frames;
    try {
      frames = extractFrameRgba(decoded, asset.width, asset.height, asset.frames);
    } catch (err) {
      problems.push(`${label}: 帧切分失败 ${err.message}`);
      continue;
    }
    const hashes = frames.map((rgba) => frameHash(rgba));
    check(hashes.length === asset.frameHashes.length, `${label}: 解码帧数 ${hashes.length} != frameHashes 数量`);
    for (let i = 0; i < Math.min(hashes.length, asset.frameHashes.length); i++) {
      check(hashes[i] === asset.frameHashes[i], `${label}: 第 ${i} 帧哈希不符（磁盘 ${hashes[i]}，index ${asset.frameHashes[i]}）`);
    }
    const analyses = frames.map((rgba) => analyzeFrameRgb(rgbToRgb(rgba)));
    const nonEmpty = analyses.filter(isNonEmpty).length;
    const unique = new Set(hashes).size;
    check(nonEmpty >= 2, `${label}: 非空帧 ${nonEmpty}/2`);
    check(unique >= 2, `${label}: 不同帧 ${unique}/2`);
  }
  check(totalBytes <= BUDGET_BYTES, `${INDEX_FILE}: 帧条合计 ${totalBytes} 字节超过预算 ${BUDGET_BYTES}`);

  check(coverage.projectId === PROJECT_ID, `${COVERAGE_FILE}: projectId 不是 ${PROJECT_ID}`);
  check(coverage.commit === PINNED_COMMIT, `${COVERAGE_FILE}: commit 不是 ${PINNED_COMMIT}`);
  const entries = Array.isArray(coverage.entries) ? coverage.entries : [];
  const banned = /未烘焙|未内置|本轮未|尚未接入|未集成|未实现/;
  for (const entry of entries) {
    const label = entry && entry.uid ? entry.uid : "<unnamed>";
    check(entry && typeof entry.uid === "string", `${COVERAGE_FILE}: 条目缺 uid`);
    if (!entry || typeof entry.uid !== "string") continue;
    check(!seen.has(entry.uid), `${label}: 同时出现在 media 与 blocked`);
    seen.add(entry.uid);
    check(expectedUids.has(entry.uid), `${label}: blocked 不在 catalog 的 46 条内`);
    check(entry.projectId === PROJECT_ID, `${label}: projectId 不是 ${PROJECT_ID}`);
    check(entry.outcome === "blocked", `${label}: outcome 应为 blocked`);
    check(typeof entry.reason === "string" && entry.reason.length >= 20, `${label}: reason 太短/缺失`);
    check(typeof entry.reason === "string" && !banned.test(entry.reason), `${label}: reason 含禁止的笼统措辞（未烘焙/未内置/本轮未…）`);
    check(Array.isArray(entry.blockers) && entry.blockers.length > 0, `${label}: blockers 为空（需结构化原因，如 static-frames / asset-license / cdn-dependency）`);
    for (const blocker of entry.blockers || []) {
      check(typeof blocker.code === "string" && blocker.code.length > 2, `${label}: blockers[].code 非法`);
      check(typeof blocker.detail === "string" && blocker.detail.length >= 10, `${label}: blockers[].detail 太短（需具体证据）`);
    }
    check(Array.isArray(entry.checkedInputs) && entry.checkedInputs.length > 0, `${label}: checkedInputs 为空`);
    for (const input of entry.checkedInputs || []) {
      check(typeof input.path === "string" && input.path.length > 0, `${label}: checkedInputs.path 非法`);
      check(typeof input.exists === "boolean", `${label}: checkedInputs.exists 应为 boolean`);
      check(input.bytes === null || Number.isInteger(input.bytes), `${label}: checkedInputs.bytes 非法`);
      check(input.sha256 === null || /^[0-9a-f]{64}$/.test(input.sha256), `${label}: checkedInputs.sha256 非法`);
    }
    check(typeof entry.previewUrl === "string" && entry.previewUrl === `https://threejs.org/examples/${entry.sourceId}.html`, `${label}: previewUrl 应为官方 examples 链接`);
    check(typeof entry.sourceId === "string" && entry.uid === `${PROJECT_ID}:${entry.sourceId}`, `${label}: sourceId 与 uid 不一致`);
    check(entry.observed && typeof entry.observed === "object" && Object.keys(entry.observed).length > 0, `${label}: observed 为空`);
    check(entry.checkedInputs && entry.checkedInputs.some((i) => i.exists === true), `${label}: checkedInputs 至少要有一个存在的本地文件`);
  }
  for (const uid of expectedUids) check(seen.has(uid), `catalog 条目 ${uid} 既无 media 也无 blocked 结论`);
  for (const uid of seen) check(expectedUids.has(uid), `多余 UID ${uid}`);
  check(coverage.summary && coverage.summary.media === assets.length, `${COVERAGE_FILE}: summary.media 与实际 media 数量不符`);
  check(coverage.summary && coverage.summary.blocked === entries.length, `${COVERAGE_FILE}: summary.blocked 与实际 blocked 数量不符`);
  check(coverage.summary && coverage.summary.uids === expectedUids.size, `${COVERAGE_FILE}: summary.uids 应为 ${expectedUids.size}`);
  check(
    coverage.summary && coverage.summary.candidates === EXAMPLES.length && coverage.summary.uids === coverage.summary.candidates,
    `${COVERAGE_FILE}: summary.candidates 应为 ${EXAMPLES.length} 且等于 uids`
  );

  // 可选深度校验：给了 --checkout 或检出可用时，核对 sourceSha256 与 blocked checkedInputs 的实际文件。
  let checkout = null;
  try {
    checkout = verifyCheckout({ root: targetRoot, checkoutDir });
  } catch (err) {
    check(!checkoutDir, `--checkout 指定的固定版本检出不可用：${String((err && err.message) || err).split("\n")[0]}`);
  }
  if (checkout) {
    const licenseFile = readFileSync(join(checkout.dir, "LICENSE"), "utf8").replace(/\r\n/g, "\n");
    check(index.project.licenseText === licenseFile, `${INDEX_FILE}: licenseText 与固定版本 LICENSE 全文不一致`);
    for (const asset of assets) {
      const file = join(checkout.dir, asset.sourcePath);
      check(existsSync(file), `${asset.uid}: sourcePath 不存在于检出`);
      if (existsSync(file)) check(sha256(readFileSync(file)) === asset.sourceSha256, `${asset.uid}: sourceSha256 与检出文件不符`);
    }
    for (const entry of entries) {
      for (const input of entry.checkedInputs || []) {
        const file = join(checkout.dir, input.path);
        if (!existsSync(file)) {
          check(input.exists === false, `${entry.uid}: checkedInputs ${input.path} 不存在但记录 exists=true`);
          continue;
        }
        const buf = readFileSync(file);
        check(input.exists === true, `${entry.uid}: checkedInputs ${input.path} 存在但记录 exists=false`);
        check(input.bytes === buf.length, `${entry.uid}: checkedInputs ${input.path} 字节数不符`);
        check(input.sha256 === sha256(buf), `${entry.uid}: checkedInputs ${input.path} sha256 不符`);
      }
    }
  }

  const stats = {
    assets: assets.length,
    blocked: entries.length,
    totalBytes,
    maxAsset,
    uids: seen.size,
    checkout: checkout ? checkout.dir : null,
  };
  return { ok: problems.length === 0, problems, stats };
}

function rgbToRgb(rgba) {
  const rgb = Buffer.alloc((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i];
    rgb[j + 1] = rgba[i + 1];
    rgb[j + 2] = rgba[i + 2];
  }
  return rgb;
}

// ---- 烘焙主流程 -----------------------------------------------------------

/**
 * 烘焙全部 46 条。
 * @param {{root?:string, checkoutDir?:string, outDir?:string, write?:boolean, only?:string[], merge?:boolean, log?:(msg:string)=>void, evidenceDir?:string}} options
 */
export async function bakeThreeMedia({ root = MODULE_ROOT, checkoutDir, outDir, write = true, only, merge = false, log = () => {}, evidenceDir } = {}) {
  const checkout = verifyCheckout({ root, checkoutDir });
  const { project, effects, byId } = readCatalogProject({ root });
  const targetRoot = resolve(outDir || root);
  const index = { assets: [] };
  const assets = [];
  const blocked = [];
  const selected = only && only.length ? EXAMPLES.filter((e) => only.some((o) => o === e.sourceId || o === `${PROJECT_ID}:${e.sourceId}`)) : EXAMPLES;
  if (!selected.length) throw new Error(`${PROJECT_ID}: --only 没有匹配任何 EXAMPLES 条目（${only.join(",")}）`);

  // 固定第三方模块先做完整性校验：缺文件/SHA256 不符时直接失败，避免烘焙静默用到被改过的 vendor。
  const vendorCheck = verifyVendorPackages({ readFile: (rel) => readFileSync(join(root, rel)) });
  if (!vendorCheck.ok) throw new Error(`${PROJECT_ID}: vendor 模块校验失败：\n  ${vendorCheck.problems.join("\n  ")}`);
  // 生成替换素材（CC0）与 import map 改写规则交给本地静态服务器；vendor 只读挂载在 /vendor/。
  const serverOverrides = buildOverrideMap();
  const serverMounts = [{ prefix: VENDOR_MOUNT_PREFIX, root: join(root, VENDOR_ROOT_REL) }];
  const serverRewrites = new Map(
    Object.entries(IMPORT_MAP_REWRITES).map(([sourceId, rules]) => [`examples/${sourceId}.html`, rules.map(({ from, to }) => ({ from, to }))])
  );

  const server = await startStaticServer(checkout.dir, {
    log,
    mounts: serverMounts,
    overrides: serverOverrides,
    rewrites: serverRewrites,
  });
  const browser = await launchChrome({ log });
  const demoMeta = { browser: browser.chromePath, chromeArgs: browser.chromeArgs };
  const pngByUid = new Map();
  const rgbByUid = new Map();
  const evidenceBySource = new Map();
  const fullRun = selected.length === EXAMPLES.length;
  try {
    // 虚拟时钟/固定 PRNG 前奏必须在任何页面导航前安装。
    await browser.cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: clockPrelude() });
    // 每条示例的许可/署名证据（写进 index 前先算好；不依赖浏览器）
    const demoMetaBySource = new Map();
    for (const example of selected) {
      const sourcePath = `examples/${example.sourceId}.html`;
      const html = readFileSync(join(checkout.dir, sourcePath), "utf8");
      const replacementCredits = REPLACEMENT_CREDITS.filter((credit) => credit.usedIn.includes(example.sourceId));
      const attributions = EXAMPLE_ATTRIBUTIONS[example.sourceId] || [];
      const extraCredits = EXAMPLE_CREDITS[example.sourceId] || [];
      demoMetaBySource.set(example.sourceId, {
        credits: [
          ...extractDemoCredits(html),
          ...extraCredits,
          ...replacementCredits.map((credit) => ({
            text: `原素材无可核实再分发许可，已用本仓库生成的 CC0-1.0 替换素材在内存替换：${credit.replacedOriginal}（依据见 project.assetCredits）`,
            links: [],
          })),
        ],
        assetLicenses: [
          ...ASSET_CREDITS.filter((credit) => credit.usedIn.includes(example.sourceId)).map(({ licenseFile, usedIn, ...rest }) => rest),
          ...attributions.map(({ usedIn, ...rest }) => rest),
          ...replacementCredits.map(({ usedIn, ...rest }) => rest),
        ],
        assetLicenseFiles: ASSET_CREDITS.filter((credit) => credit.usedIn.includes(example.sourceId)).map((credit) => credit.licenseFile),
      });
    }

    for (let i = 0; i < selected.length; i++) {
      const example = selected[i];
      const effect = byId.get(example.sourceId);
      log(`[${i + 1}/${selected.length}] ${example.sourceId}`);
      const context = { checkout, cdp: browser.cdp, server, catalogById: byId };
      let rendered = null;
      let failure = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          rendered = await renderExample(context, example, log);
          break;
        } catch (err) {
          if (!err.blocked) {
            if (attempt === 2) throw err; // 基础设施错误：直接让烘焙失败，避免误判 blocked
            log(`  ${example.sourceId}: 基础设施错误，重试一次：${String((err && err.message) || err).split("\n")[0]}`);
            await sleep(500);
            continue;
          }
          failure = err;
          break;
        }
      }
      if (rendered) {
        const meta = demoMetaBySource.get(example.sourceId);
        const asset = rendered.asset;
        asset.credits = meta.credits;
        if (meta.assetLicenses.length) asset.assetLicenses = meta.assetLicenses;
        asset.generation.webgpuAdapter = rendered.observed.webgpuAdapter || null;
        asset.generation.observed = {
          loadMs: rendered.observed.loadMs,
          captureMs: rendered.observed.captureMs,
          animationLoop: rendered.observed.animationLoop,
          webgl2: rendered.observed.webgl2,
          webgpu: rendered.observed.webgpu,
          canvasCount: (rendered.observed.canvases || []).length,
          externalRequests: rendered.observed.externalRequests,
          consoleWarnings: rendered.observed.consoleWarnings,
          served: {
            checkoutRequests: (rendered.observed.servedRequests || []).filter((entry) => entry.source === "checkout").length,
            vendorRequests: (rendered.observed.servedRequests || []).filter((entry) => entry.source === "vendor").map((entry) => entry.path),
            overrideRequests: (rendered.observed.servedRequests || []).filter((entry) => entry.source === "override").map((entry) => entry.path),
            rewrittenHtml: (rendered.observed.servedRequests || []).filter((entry) => entry.rewrites > 0).map((entry) => entry.path),
          },
          samples: rendered.observed.samples
            ? {
                nonEmptyFrames: rendered.observed.samples.nonEmptyFrames,
                uniqueFrames: rendered.observed.samples.uniqueFrames,
                contentRatio: rendered.observed.samples.contentRatio,
              }
            : null,
        };
        assets.push(asset);
        pngByUid.set(asset.uid, rendered.png);
        rgbByUid.set(asset.uid, rendered.rgbFrames);
        if (evidenceDir) evidenceBySource.set(example.sourceId, { outcome: "media", metrics: rendered.observed });
        log(`  ${example.sourceId}: ✓ ${asset.frames}f ${asset.bytes} B nonEmpty=${rendered.observed.samples.nonEmptyFrames} unique=${rendered.observed.samples.uniqueFrames}`);
      } else if (failure) {
        const meta = demoMetaBySource.get(example.sourceId);
        const checkedPaths = [`examples/${example.sourceId}.html`, "LICENSE", ...meta.assetLicenseFiles];
        const failureBlockers = describeBlockers(example, failure);
        // reason 里同时写明静态/许可等落盘原因（blockers 是结构化版本），避免只看 reason 时漏掉许可信息。
        const licenseBlockers = failureBlockers.filter((blocker) => blocker.code === "asset-license");
        const reason = licenseBlockers.length
          ? `${failure.message}；素材许可：${licenseBlockers.map((blocker) => blocker.detail).join("；")}`
          : failure.message;
        const entry = {
          uid: `${PROJECT_ID}:${example.sourceId}`,
          sourceId: example.sourceId,
          projectId: PROJECT_ID,
          outcome: "blocked",
          reason,
          blockers: failureBlockers,
          checkedInputs: readCheckedInputs(checkout.dir, [...new Set(checkedPaths)]),
          previewUrl: `https://threejs.org/examples/${example.sourceId}.html`,
          observed: { ...(failure.observed || {}), credits: meta.credits },
        };
        blocked.push(entry);
        if (evidenceDir) evidenceBySource.set(example.sourceId, { outcome: "blocked", reason, metrics: failure.observed });
        log(`  ${example.sourceId}: BLOCKED — ${reason.slice(0, 180)}`);
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }

  // 帧条总字节预算（总新增 ≤10 MB）：超预算时按当前字节数从大到小逐级做通道量化（确定性、可重复），
  // 每级只处理仍超预算的最大条目，并记录实际使用的量化步长；降级后仍超预算则报错退出（不静默超预算）。
  const BUDGET_TARGET = Math.floor(BUDGET_BYTES * 0.9);
  let totalBytes = assets.reduce((n, a) => n + a.bytes, 0);
  const quantizeStep = new Map();
  for (const step of [4, 8, 16]) {
    if (totalBytes <= BUDGET_TARGET) break;
    const order = [...assets].sort((a, b) => b.bytes - a.bytes);
    for (const asset of order) {
      if (totalBytes <= BUDGET_TARGET) break;
      if ((quantizeStep.get(asset.uid) || 1) >= step) continue;
      const encoded = encodeRgbFrames(rgbByUid.get(asset.uid), { quantize: step });
      if (encoded.png.length >= asset.bytes) continue; // 量化反而变大则跳过
      totalBytes -= asset.bytes - encoded.png.length;
      pngByUid.set(asset.uid, encoded.png);
      asset.bytes = encoded.png.length;
      asset.colorType = encoded.colorType;
      asset.frameHashes = encoded.frameHashes;
      asset.generation.colorQuantization = `per-channel step ${step} (${Math.round(8 - Math.log2(step))}-bit RGB)`;
      quantizeStep.set(asset.uid, step);
    }
  }
  if (totalBytes > BUDGET_BYTES) {
    throw new Error(
      `${PROJECT_ID}: 帧条合计 ${totalBytes} 字节，超过预算 ${BUDGET_BYTES}（10 MiB）；量化到 4-bit 仍超预算，` +
        `请减少 EXAMPLES 的 frames 后重跑 ${BAKER_CMD}`
    );
  }
  if (quantizeStep.size) {
    log(
      `[bake-three-media] 预算降级：${quantizeStep.size} 条做了通道量化，合计 ${(totalBytes / 1024).toFixed(1)} KB（目标 ≤${(BUDGET_TARGET / 1024).toFixed(1)} KB）`
    );
  }

  const maxAsset = assets.reduce((max, a) => (!max || a.bytes > max.bytes ? a : max), null);
  if (evidenceDir) {
    mkdirSync(evidenceDir, { recursive: true });
    for (const [sourceId, record] of evidenceBySource) {
      writeFileSync(join(evidenceDir, `${sourceId}.json`), JSON.stringify({ sourceId, ...record }, null, 1) + "\n");
      const asset = assets.find((a) => a.sourceId === sourceId);
      if (asset) writeFileSync(join(evidenceDir, `${sourceId}.png`), pngByUid.get(asset.uid));
    }
  }
  // --only 局部运行 + --merge：把本轮结果合并进已提交的 index/coverage（其余条目保持磁盘原样，
  // 不重新量化/重编码旧帧条），并核对合并后的总字节仍 ≤10 MB 预算。
  const indexPathAbs = join(targetRoot, INDEX_FILE);
  const coveragePathAbs = join(targetRoot, COVERAGE_FILE);
  const mergeRun = write && !fullRun && merge;
  let writtenAssets = assets;
  let writtenBlocked = blocked;
  let mergedTotal = totalBytes;
  let mergedMaxAsset = maxAsset;
  if (mergeRun) {
    if (!existsSync(indexPathAbs) || !existsSync(coveragePathAbs)) {
      throw new Error(`${PROJECT_ID}: --merge 需要已存在的 ${INDEX_FILE} 与 ${COVERAGE_FILE}；首次烘焙请全量运行 ${BAKER_CMD}`);
    }
    const previousIndex = JSON.parse(readFileSync(indexPathAbs, "utf8"));
    const previousCoverage = JSON.parse(readFileSync(coveragePathAbs, "utf8"));
    const selectedIds = new Set(selected.map((example) => example.sourceId));
    const orderOf = (sourceId) => {
      const index = EXAMPLES.findIndex((example) => example.sourceId === sourceId);
      return index < 0 ? EXAMPLES.length : index;
    };
    writtenAssets = [...(previousIndex.assets || []).filter((asset) => !selectedIds.has(asset.sourceId)), ...assets].sort(
      (a, b) => orderOf(a.sourceId) - orderOf(b.sourceId)
    );
    writtenBlocked = [...(previousCoverage.entries || []).filter((entry) => !selectedIds.has(entry.sourceId)), ...blocked].sort(
      (a, b) => orderOf(a.sourceId) - orderOf(b.sourceId)
    );
    mergedTotal = writtenAssets.reduce((n, asset) => n + asset.bytes, 0);
    mergedMaxAsset = writtenAssets.reduce((max, asset) => (!max || asset.bytes > max.bytes ? asset : max), null);
    if (mergedTotal > BUDGET_BYTES) {
      throw new Error(`${PROJECT_ID}: 合并后帧条合计 ${mergedTotal} 字节超过预算 ${BUDGET_BYTES}（10 MiB）；需要全量重烘做通道量化`);
    }
    log(
      `[bake-three-media] --merge：保留 ${writtenAssets.length - assets.length} 条磁盘帧条，合并本轮 ${assets.length} media + ${blocked.length} blocked ` +
        `（合计 ${(mergedTotal / 1024).toFixed(1)} KB）`
    );
  }
  const mediaIndex = buildMediaIndex({ checkout, project, assets: writtenAssets, demoMeta });
  if (mediaIndex.project.commit !== PINNED_COMMIT) throw new Error(`${PROJECT_ID}: commit 与固定版本不一致`);
  if (mergedTotal > BUDGET_BYTES) {
    throw new Error(`${PROJECT_ID}: 帧条合计 ${mergedTotal} 字节，超过预算 ${BUDGET_BYTES}（10 MiB）。可减少 EXAMPLES 的 frames 或降低 FPS 后重跑 ${BAKER_CMD}`);
  }
  const summary = {
    candidates: EXAMPLES.length,
    media: writtenAssets.length,
    blocked: writtenBlocked.length,
    totalBytes: mergedTotal,
    maxAsset: mergedMaxAsset ? { uid: mergedMaxAsset.uid, bytes: mergedMaxAsset.bytes } : null,
    uids: writtenAssets.length + writtenBlocked.length,
  };
  const coverage = buildCoverage({ checkout, blocked: writtenBlocked, summary });

  if (write && fullRun) {
    mkdirSync(join(targetRoot, MEDIA_DIR), { recursive: true });
    for (const asset of assets) writeFileSync(join(targetRoot, asset.file), pngByUid.get(asset.uid));
    mkdirSync(dirname(indexPathAbs), { recursive: true });
    writeFileSync(indexPathAbs, JSON.stringify(mediaIndex, null, 1) + "\n");
    writeFileSync(coveragePathAbs, JSON.stringify(coverage, null, 1) + "\n");
  } else if (mergeRun) {
    mkdirSync(join(targetRoot, MEDIA_DIR), { recursive: true });
    for (const asset of assets) writeFileSync(join(targetRoot, asset.file), pngByUid.get(asset.uid));
    // 本轮从 media 变 blocked 的示例：删除磁盘上的旧帧条，避免孤儿文件。
    for (const entry of blocked) {
      const file = join(targetRoot, MEDIA_DIR, `${entry.sourceId}.png`);
      if (existsSync(file)) rmSync(file);
    }
    mkdirSync(dirname(indexPathAbs), { recursive: true });
    writeFileSync(indexPathAbs, JSON.stringify(mediaIndex, null, 1) + "\n");
    writeFileSync(coveragePathAbs, JSON.stringify(coverage, null, 1) + "\n");
    log(`[bake-three-media] 已写盘：${INDEX_FILE} + ${COVERAGE_FILE} + ${assets.length} 张新帧条（其余条目保持磁盘原字节）`);
  } else if (write && !fullRun) {
    log(`[bake-three-media] --only 局部运行：不写盘（加 --merge 可把本轮结果合并进已提交的 index/coverage）`);
  }
  return {
    index: mediaIndex,
    coverage,
    pngs: pngByUid,
    totalBytes: mergedTotal,
    checkout,
    summary,
  };
}

// ---- CLI ------------------------------------------------------------------

function parseArgs(argv) {
  const opts = { check: false, merge: false, checkoutDir: undefined, outDir: undefined, evidenceDir: undefined, only: [], help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--check") opts.check = true;
    else if (arg === "--merge") opts.merge = true;
    else if (arg === "--checkout" || arg === "--out" || arg === "--only" || arg === "--evidence") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error(`${arg} 需要一个参数`);
      if (arg === "--checkout") opts.checkoutDir = value;
      else if (arg === "--out") opts.outDir = value;
      else if (arg === "--evidence") opts.evidenceDir = value;
      else opts.only.push(value);
    } else if (arg === "--help" || arg === "-h") opts.help = true;
    else throw new Error(`未知参数：${arg}（可用：--check --merge --checkout <dir> --out <worktree> --evidence <dir> --only <sourceId>）`);
  }
  return opts;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[bake-three-media] ${err.message}`);
    process.exit(2);
  }
  if (opts.help) {
    console.log(
      `用法：${BAKER_CMD} [--check] [--checkout <共享 refs 父目录或 three 目录>] [--out <worktree>] [--evidence <dir>] [--only <sourceId>...] [--merge]`
    );
    return;
  }
  if (opts.check) {
    const result = checkArtifacts({ root: opts.outDir || MODULE_ROOT, checkoutDir: opts.checkoutDir });
    if (!result.ok) {
      console.error(`[bake-three-media] check FAILED（${result.problems.length} 个问题）`);
      for (const problem of result.problems.slice(0, 40)) console.error(`  - ${problem}`);
      process.exit(1);
    }
    const { stats } = result;
    console.log(
      `[bake-three-media] check ok: ${stats.assets} 个 PNG · ${stats.blocked} 条 blocked · 帧条合计 ${(stats.totalBytes / 1024).toFixed(1)} KB` +
        (stats.maxAsset ? ` · 最大 ${stats.maxAsset.uid} ${(stats.maxAsset.bytes / 1024).toFixed(1)} KB` : "") +
        ` · ${stats.uids}/46 UID`
    );
    return;
  }
  const started = performance.now();
  let baked;
  try {
    baked = await bakeThreeMedia({
      checkoutDir: opts.checkoutDir,
      outDir: opts.outDir,
      evidenceDir: opts.evidenceDir,
      only: opts.only.length ? opts.only : undefined,
      merge: opts.merge,
      write: true,
      log: (message) => console.log(message),
    });
  } catch (err) {
    console.error(`[bake-three-media] ${(err && err.message) || err}`);
    process.exit(1);
  }
  const { checkout, summary, index } = baked;
  console.log(`[bake-three-media] checkout ${checkout.dir} @ ${index.project.commit}`);
  console.log(
    `[bake-three-media] media ${summary.media} · blocked ${summary.blocked} · UID ${summary.uids}/${EXAMPLES.length} · ` +
      `帧条合计 ${(summary.totalBytes / 1024).toFixed(1)} KB（预算 ${(BUDGET_BYTES / 1024 / 1024).toFixed(0)} MB）· ` +
      `${((performance.now() - started) / 1000).toFixed(1)}s`
  );
  for (const asset of index.assets) {
    console.log(
      `  ${asset.sourceId.padEnd(50)} ${String(asset.frames).padStart(2)}f @${asset.fps}fps ${(asset.bytes / 1024).toFixed(1).padStart(7)} KB colorType=${asset.colorType}`
    );
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`[bake-three-media] ${(err && err.stack) || err}`);
    process.exit(1);
  });
}