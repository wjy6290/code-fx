#!/usr/bin/env node
// 烘焙 Particle Emitter Editor（particle-editor）20 个 preset 的画廊离线动画帧条。
//
//   node gallery/tools/bake-particle-editor-media.mjs                # 烘焙并写盘（可重复：同输入同字节，不写时间戳）
//   node gallery/tools/bake-particle-editor-media.mjs --check        # 重新烘焙并与磁盘产物逐字节比对 + 静态校验，失败 exit 1
//   node gallery/tools/bake-particle-editor-media.mjs --out <worktree>
//   node gallery/tools/bake-particle-editor-media.mjs --checkout <dir>
//
// 输出：
//   gallery/media/particle-editor/<sourceId>.png   横向 PNG 帧条（200×125/帧，20 个 preset）
//   gallery/sources/media-particle-editor.json     media index（project 元数据 + generation 参数 + assets）
//   gallery/coverage/candidates-particle-editor.json  20 个候选 UID 的逐条处置（media 证据 + blocked 空集）
//
// 数据来源（只读固定版本检出；缺省依次找 <out>/work/reference/particle-editor、
// <repo>/work/reference/particle-editor、<out>/../code-fx/work/reference/particle-editor；
// 也可用 --checkout 或环境变量 PARTICLE_EDITOR_CHECKOUT 指定检出或其父目录）：
//   - deploy/index.html                 已构建的 Pixi 粒子编辑器（官方页面），#<presetId> 是官方 per-preset 深链：
//                                       src/Editor.js / deploy 内 App 读取 location.hash 后调 loadDefault(hash)；
//   - deploy/assets/config/config.json  preset 注册表（default/emitters/images），20 个 emitters 各指向一个 config JSON；
//   - deploy/assets/config/<id>.json    legacy（pre-v5）粒子配置；由 deploy 内嵌的旧版 pixi-particles（PIXI v3.0.9）
//                                       Emitter.init(textures, config) 直接消费。catalog notes 提到的 upgradeConfig()
//                                       只在改用 @pixi/particle-emitter v5+ 时才需要；本烘焙走编辑器原生加载路径，
//                                       全程没有 upgradeConfig() 调用（详见 generation.configUpgrade 与下节）；
//   - deploy/assets/js/libraries.js     内嵌 PIXI 3.0.9 / pixi-particles / springroll / jQuery 等运行时；
//   - deploy/assets/js/main.js          编辑器逻辑（#<id> hash 深链、emitter 更新循环、stage 画布 800×500）；
//   - LICENSE                           MIT 全文写进 media index。
//   核对 HEAD == PINNED_COMMIT（b61b1e7…）且 3 个 runtime 文件 sha256 与 coverage 审计记录一致（RUNTIME_FILES）。
//
// 烘焙方法（headless Chrome + 本地静态服务器，不联网）：
//   1) Node 起 http.createServer 只读服务固定版本 deploy/，随机 127.0.0.1 端口；
//   2) 本机 Chrome（CHROME_PATH 可覆盖）--headless=new + CDP：启用 Fetch 域拦截**所有**请求，
//      只放行 127.0.0.1 本机静态服务器与 data:/blob:，其余一律 failRequest(BlockedByClient) 并记录。
//      编辑器页面自己会加载 //www.google-analytics.com/analytics.js —— 该请求被拦截，页面其余功能不受影响；
//   3) 打开官方深链 http://127.0.0.1:<port>/index.html#<preset>，轮询到 body.loading 移除、window.emitter 存在且
//      particleCount>0，确认配置已加载且粒子确实在播放（等待时长/首帧粒子数写进 coverage 的 observed）；
//   4) 页面内一次性（同一 JS task，避免 rAF 干扰）做确定性重放：
//      - 记录活动 #webgl 画布的 bounding rect / viewport（裁剪依据：粒子画布 800×500，编辑器 UI 不在采集范围）；
//      - 暂停 springroll Application 循环（ed.paused=true）；
//      - 自建透明 PIXI.CanvasRenderer（只渲染 emitter 的 container，不含编辑器背景板/UI），
//        透明渲染后由 Node 端合成到画廊深色底 #1a1220；
//      - 用固定 seed 的 mulberry32 替换 Math.random，调编辑器自己的 ed.loadDefault(<preset>)（缓存贴图 +
//        legacy config）把 emitter 重置到确定初态；
//      - 按固定 1/60 s delta 调 emitter.update(dt)（与编辑器 60 fps update 循环同一路径），
//        用浏览器内 drawImage 双线性把 800×500 画布降到 200×125 并横向拼成帧条；
//        loop 类先预跑 leadSeconds 到稳态再取 2.0 s（12 fps → 24 帧）；
//        一次性类（emitterLifetime>0）从 0 开始按 15 fps 采样到粒子全部消亡（≤48 帧，尾部空帧裁掉）；
//   5) Node 解码浏览器产出的整条 PNG，切帧、裁掉首尾空帧、逐帧合成到 #1a1220、用
//      gallery/tools/native-media-strip.mjs 的确定性编码器输出横向 PNG 帧条：
//      整图 ≤256 色用索引 PNG（color type 3），否则真彩色 RGB（color type 2）；deflate level 9；不写 tIME/tEXt；
//   6) 逐帧 sha256（RGBA，alpha=255）前 16 位写进 media index 的 frameHashes；同一机器同一 Chrome 下可逐字节复现
//      （--check 重烘焙比对）。跨 Chrome/OS 因 canvas 光栅化差异可能不同，这是浏览器烘焙类资产的已知边界。
//
// 许可与署名：Particle Emitter Editor © 2015 CloudKid，MIT License（见固定版本 LICENSE）。
//   上游源码/贴图不复制进本仓库，只提交本工具烘焙的预渲染帧；粒子纹理来自固定版本 deploy/assets/images/
//   （同一 MIT 仓库），其中 smokeparticle.png 在编辑器页脚署名自 Three.js examples（stemkoski.github.io/Three.js）。
//
// 依赖：Node 内置模块（fs/path/os/http/crypto/child_process）+ Node 25 自带 fetch/WebSocket + 本机 Chrome。
// 可重复：固定 seed + 固定 dt + 固定 Chrome 启动参数 + 固定 PNG 编码参数，且不写时间戳。

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  BACKGROUND,
  BACKGROUND_HEX,
  decodePng,
  encodeStripPng,
  extractFrameRgba,
  flattenToBackground,
  hashFramesRgb,
  parsePngHeader,
  sha256,
} from "./native-media-strip.mjs";

// ---- 固定版本 / 产物口径 ---------------------------------------------------

export const PROJECT_ID = "particle-editor";
export const REPO = "https://github.com/pixijs-userland/particle-emitter-editor";
export const PINNED_COMMIT = "b61b1e7b66e79ea2002cda514f2fd0609121f40e";
export const LICENSE_ID = "MIT";
export const LICENSE_HOLDER = "CloudKid (Copyright (c) 2015)";

export const MODULE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const MEDIA_DIR = "gallery/media/particle-editor";
export const INDEX_FILE = "gallery/sources/media-particle-editor.json";
export const COVERAGE_FILE = "gallery/coverage/candidates-particle-editor.json";
export const GENERATOR = "gallery/tools/bake-particle-editor-media.mjs";
export const BAKER_CMD = "node gallery/tools/bake-particle-editor-media.mjs";
export const CHECKOUT_ENV = "PARTICLE_EDITOR_CHECKOUT";

/** 帧条单帧尺寸（画廊卡片/离线播放器尺寸；契约要求帧宽 ≤200）。 */
export const WIDTH = 200;
export const HEIGHT = 125;
export const MAX_WIDTH = 200;
export const MAX_FRAMES = 48;
export const MIN_FPS = 8;
export const MAX_FPS = 15;
/** 20 条帧条合计字节预算（3 MiB）。 */
export const BUDGET_BYTES = 3 * 1024 * 1024;
/** 单帧“非空”下限：与 #1a1220 背景不同的像素数（低于此值视为空帧，裁掉首尾近空帧）。 */
export const MIN_CONTENT_PIXELS = 24;
/** 模拟频率：编辑器 springroll Application 的 fps=60，Editor.update 以 ms 驱动 emitter.update(.001*ms)。 */
export const SIM_HZ = 60;
/** 确定性 PRNG 种子（mulberry32，重放前替换 Math.random）。 */
export const SEED = 0x5eed2026;

/** 固定版本 deploy/ 运行时文件（sha256 与 work/tmp/coverage-audit/candidates.json 的 runtimeFiles 一致，防止检出漂移）。 */
export const RUNTIME_FILES = Object.freeze([
  { path: "deploy/index.html", sha256: "64667903de1e72ea2d63496b72e3491cf89d3a5b7354cdaeaecd0bf3174c5373" },
  { path: "deploy/assets/js/libraries.js", sha256: "642f2a19e55009066b14c2e6588a2fe69088a906ffac238d171ff18538ece267" },
  { path: "deploy/assets/js/main.js", sha256: "65435a2b2fb3eff1ce5705ca2113d7f83a39c5821ee8923409fa826c942bc8ab" },
]);
export const CONFIG_REGISTRY = "deploy/assets/config/config.json";

/**
 * 20 个 preset → 采样方案。顺序 = deploy/assets/config/config.json 的 emitters 顺序 = catalog effects 顺序。
 *   loop=true  ：编辑器里无限发射；先 leadSeconds 预跑到稳态，再取 captureSeconds（12 fps，24 帧）循环段。
 *   loop=false ：emitterLifetime>0 的一次性特效；从 0 开始按 15 fps 采样到粒子全部消亡（≤48 帧，尾部空帧裁掉）。
 * leadSeconds 依据 preset 的 maxLifetime 选择（≈ 0.6–3.0 s，让粒子数进入稳态）。
 */
export const MODES = Object.freeze([
  { sourceId: "trail", loop: true, fps: 12, leadSeconds: 0.6, captureSeconds: 2 },
  { sourceId: "flame", loop: true, fps: 12, leadSeconds: 0.6, captureSeconds: 2 },
  { sourceId: "gas", loop: true, fps: 12, leadSeconds: 1.5, captureSeconds: 2 },
  { sourceId: "smoke", loop: true, fps: 12, leadSeconds: 0.8, captureSeconds: 2 },
  { sourceId: "explosion", loop: false, fps: 15 },
  { sourceId: "explosion2", loop: false, fps: 15 },
  { sourceId: "explosion3", loop: false, fps: 15 },
  { sourceId: "megamanDeath", loop: false, fps: 15 },
  { sourceId: "pixieDust", loop: true, fps: 12, leadSeconds: 0.6, captureSeconds: 2 },
  { sourceId: "rain", loop: true, fps: 12, leadSeconds: 0.8, captureSeconds: 2 },
  { sourceId: "bubbles", loop: true, fps: 12, leadSeconds: 3, captureSeconds: 2 },
  { sourceId: "bubbleSpray", loop: false, fps: 15 },
  { sourceId: "bubbleStream", loop: true, fps: 12, leadSeconds: 1.5, captureSeconds: 2 },
  { sourceId: "bubblesVertical", loop: true, fps: 12, leadSeconds: 3, captureSeconds: 2 },
  { sourceId: "cartoonSmoke", loop: false, fps: 15 },
  { sourceId: "cartoonSmokeBlast", loop: false, fps: 15 },
  { sourceId: "pixelTrail", loop: true, fps: 12, leadSeconds: 0.8, captureSeconds: 2 },
  { sourceId: "snow", loop: true, fps: 12, leadSeconds: 3, captureSeconds: 2 },
  { sourceId: "sparks", loop: true, fps: 12, leadSeconds: 0.6, captureSeconds: 2 },
  { sourceId: "fountain", loop: true, fps: 12, leadSeconds: 0.6, captureSeconds: 2 },
]);

export const ATTRIBUTION =
  "Particle Emitter Editor © 2015 CloudKid (https://github.com/pixijs-userland/particle-emitter-editor), MIT License。" +
  "帧条由 gallery/tools/bake-particle-editor-media.mjs 在 headless Chrome 中通过固定版本 deploy/index.html#<preset> 官方深链离线烘焙：" +
  "本地 127.0.0.1 静态服务器加载已构建编辑器（页面自带的 Google Analytics 外部请求由 CDP 拦截，全程不联网），" +
  "等待配置加载/粒子播放后用固定 seed + 固定 1/60 s 步长重放编辑器自己的 emitter，并把粒子画布透明帧合成到画廊深色底；" +
  "上游源码/贴图不复制进本仓库，只提交预渲染帧。粒子纹理（particle/Fire/smokeparticle/Bubbles/CartoonSmoke/Pixel/Snow/Sparks 等）" +
  "来自固定版本 deploy/assets/images/（同一 MIT 仓库）；其中 smokeparticle.png 在编辑器页脚署名来自 Three.js examples" +
  "（http://stemkoski.github.io/Three.js/images/smokeparticle.png）。";

// ---- 固定版本检出 ---------------------------------------------------------

const REQUIRED_FILES = [
  "deploy/index.html",
  "deploy/assets/js/libraries.js",
  "deploy/assets/js/main.js",
  CONFIG_REGISTRY,
  "LICENSE",
];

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
  if (root) {
    push(join(root, "work", "reference", PROJECT_ID));
    // worktree 与主检出同级时，共享只读检出通常在主检出的 work/reference。
    push(join(root, "..", "code-fx", "work", "reference", PROJECT_ID));
  }
  push(join(MODULE_ROOT, "work", "reference", PROJECT_ID));
  push(join(MODULE_ROOT, "..", "code-fx", "work", "reference", PROJECT_ID));
  return list;
}

/** 计算 checkout 内某文件的 { path, exists, bytes, sha256 }（checkedInputs 用）。 */
export function fileCheck(checkoutDir, relPath) {
  const abs = join(checkoutDir, relPath);
  if (!existsSync(abs)) return { path: relPath, exists: false, bytes: null, sha256: null };
  const buf = readFileSync(abs);
  return { path: relPath, exists: true, bytes: buf.length, sha256: sha256(buf) };
}

function gitHead(dir) {
  const result = spawn("git", ["-c", `safe.directory=${dir}`, "-C", dir, "rev-parse", "HEAD"], {
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
  });
  return new Promise((done) => {
    let out = "";
    result.stdout.on("data", (chunk) => (out += chunk.toString("utf8")));
    result.on("close", (code) => done(code === 0 ? out.trim() : null));
    result.on("error", () => done(null));
  });
}

/**
 * 定位并核对固定版本检出：git HEAD 必须等于 PINNED_COMMIT，必需文件存在且 3 个 runtime 文件 sha256 与审计记录一致。
 * 只读，不写 checkout。
 */
export async function verifyCheckout({ root = MODULE_ROOT, checkoutDir } = {}) {
  const candidates = checkoutCandidates({ root, checkoutDir });
  const dir = candidates.find((candidate) => REQUIRED_FILES.every((file) => existsSync(join(candidate, file))));
  if (!dir) {
    throw new Error(
      `${PROJECT_ID}: 找不到固定版本检出（已找：${candidates.join(", ")}）。\n` +
        `  准备：node tools/fetch-references.mjs --only ${PROJECT_ID} --pinned --out work/reference\n` +
        `  或指定共享只读检出：${BAKER_CMD} --checkout "<共享 refs 父目录或 ${PROJECT_ID} 目录>"`
    );
  }
  const commit = await gitHead(dir);
  if (!commit) throw new Error(`${PROJECT_ID}: 无法读取 ${dir} 的 git HEAD（需要固定版本 git 检出）`);
  if (commit !== PINNED_COMMIT) {
    throw new Error(
      `${PROJECT_ID}: ${dir} 的 HEAD 是 ${commit}，期望固定版本 ${PINNED_COMMIT}。\n` +
        `  修复：node tools/fetch-references.mjs --only ${PROJECT_ID} --pinned --out work/reference（或 --checkout 指向正确的共享只读检出）`
    );
  }
  for (const runtime of RUNTIME_FILES) {
    const check = fileCheck(dir, runtime.path);
    if (!check.exists) throw new Error(`${PROJECT_ID}: 固定版本缺 ${runtime.path}`);
    if (check.sha256 !== runtime.sha256) {
      throw new Error(`${PROJECT_ID}: ${runtime.path} sha256=${check.sha256}，与审计记录 ${runtime.sha256} 不一致（检出内容漂移）`);
    }
  }
  return { dir, commit, files: REQUIRED_FILES.map((file) => join(dir, file)) };
}

/** 读取 catalog/references.json 里 particle-editor 的 20 条 effects，并与 MODES 一一对齐。 */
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

/** 读取并校验 deploy/ 内的 preset 注册表与每个 legacy config。 */
export function readPresetConfigs(checkoutDir) {
  const registry = JSON.parse(readFileSync(join(checkoutDir, CONFIG_REGISTRY), "utf8"));
  const emitters = Array.isArray(registry.emitters) ? registry.emitters : [];
  const ids = emitters.map((emitter) => emitter.id);
  const expected = MODES.map((mode) => mode.sourceId);
  if (JSON.stringify(ids) !== JSON.stringify(expected)) {
    throw new Error(`${PROJECT_ID}: ${CONFIG_REGISTRY} 的 emitters 顺序/条数与 MODES 不一致（registry ${ids.length} 条：${ids.join(",")}）`);
  }
  const configs = new Map();
  for (const mode of MODES) {
    const rel = `deploy/assets/config/${mode.sourceId}.json`;
    const config = JSON.parse(readFileSync(join(checkoutDir, rel), "utf8"));
    if (!config.lifetime || typeof config.lifetime !== "object") throw new Error(`${PROJECT_ID}: ${rel} 缺 lifetime`);
    configs.set(mode.sourceId, { rel, config });
  }
  return { registry, configs };
}

/** 某 preset 的确定性采样方案（帧数、步数）。 */
export function planForPreset(mode) {
  const captureEvery = Math.round(SIM_HZ / mode.fps);
  if (mode.loop) {
    const frames = Math.round(mode.captureSeconds * mode.fps);
    const leadSteps = Math.round(mode.leadSeconds * SIM_HZ);
    return { captureEvery, leadSteps, frames, maxSteps: leadSteps + frames * captureEvery, fixedFrames: frames };
  }
  return { captureEvery, leadSteps: 0, frames: MAX_FRAMES, maxSteps: MAX_FRAMES * captureEvery, fixedFrames: null };
}

// ---- 文本产物换行契约（与其它 baker 相同） ---------------------------------

export function normalizeLfText(text) {
  return String(text).replace(/\r\n/g, "\n");
}

export function expectedJson(value) {
  return JSON.stringify(value, null, 1) + "\n";
}

// ---- PNG 校验（--check 与测试共用） ---------------------------------------

const PNG_ALLOWED_CHUNKS = ["IHDR", "PLTE", "IDAT", "IEND"];

/** 扫描 PNG 块类型；出现 tIME/tEXt 等非确定性/元数据块时抛错。 */
export function pngChunks(buffer) {
  if (buffer.length < 8) throw new Error("PNG 文件太小");
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < signature.length; i++) if (buffer[i] !== signature[i]) throw new Error("PNG 签名错误");
  const chunks = [];
  let pos = 8;
  while (pos + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(pos);
    const type = buffer.toString("ascii", pos + 4, pos + 8);
    chunks.push({ type, length });
    if (type === "IEND") break;
    pos += 12 + length;
  }
  return chunks;
}

/** alpha>0 的像素数（用于浏览器返回的透明帧，判断是否为空帧）。 */
export function visiblePixels(frameRgba) {
  let visible = 0;
  for (let i = 3; i < frameRgba.length; i += 4) if (frameRgba[i] > 0) visible++;
  return visible;
}

/**
 * 合成到深色底后的帧条是不透明 RGB PNG（解码后 alpha=255），因此“非空”按
 * “颜色 != 背景色 #1a1220 的像素数”统计（空帧整帧恰好等于背景色）。
 */
export function contentPixels(frameRgba, background = BACKGROUND) {
  let content = 0;
  for (let i = 0; i < frameRgba.length; i += 4) {
    if (frameRgba[i] !== background[0] || frameRgba[i + 1] !== background[1] || frameRgba[i + 2] !== background[2]) content++;
  }
  return content;
}

/** 合成后 RGB 帧（Buffer 长度 width*height*3）的内容像素数。 */
export function contentPixelsRgb(frameRgb, background = BACKGROUND) {
  let content = 0;
  for (let i = 0; i < frameRgb.length; i += 3) {
    if (frameRgb[i] !== background[0] || frameRgb[i + 1] !== background[1] || frameRgb[i + 2] !== background[2]) content++;
  }
  return content;
}

/** 帧条 PNG → { info, frames(RGBA), stats }；校验尺寸 = frames×width × height。 */
export function decodeStripFile(buffer, { width, height, frames }) {
  const info = decodePng(buffer);
  if (info.width !== width * frames || info.height !== height) {
    throw new Error(`帧条尺寸 ${info.width}×${info.height}，期望 ${width * frames}×${height}`);
  }
  const decodedFrames = extractFrameRgba(info, width, height, frames);
  return { info, frames: decodedFrames, stats: decodedFrames.map((frame) => ({ content: contentPixels(frame), hash: sha256(frame).slice(0, 16) })) };
}

/**
 * 静态校验已提交产物：media index 契约 / 帧条尺寸/字节/帧哈希/非空帧 / 许可全文 / coverage 覆盖 20 个 UID。
 * 返回 { totalBytes, maxAsset, frames } 统计；失败抛错。
 */
export function validateArtifacts({ root, checkout, index, coverage, catalog, verbose = false }) {
  const fail = (message) => {
    throw new Error(message);
  };
  if (!index || typeof index !== "object") fail("media index 为空");
  if (index.projectId !== PROJECT_ID) fail(`media index projectId=${index.projectId}`);
  if (!index.project) fail("media index 缺 project");
  if (index.project.repo !== REPO) fail(`project.repo=${index.project.repo}`);
  if (index.project.commit !== PINNED_COMMIT) fail(`project.commit=${index.project.commit}`);
  if (index.project.license !== LICENSE_ID) fail(`project.license=${index.project.license}`);
  if (index.generator !== GENERATOR) fail(`generator=${index.generator}`);

  const licensePath = join(checkout.dir, "LICENSE");
  const licenseText = normalizeLfText(readFileSync(licensePath, "utf8"));
  if (normalizeLfText(index.project.licenseText || "") !== licenseText) {
    fail("media index licenseText 与固定版本 LICENSE 全文不一致（LF 契约）");
  }
  for (const keyword of ["The MIT License (MIT)", "Copyright (c) 2015 CloudKid", "Permission is hereby granted"]) {
    if (!licenseText.includes(keyword)) fail(`固定版本 LICENSE 缺关键词：${keyword}`);
  }
  if (!String(index.project.attribution || "").includes("MIT") || !String(index.project.attribution || "").includes("CloudKid")) {
    fail("attribution 应含 MIT / CloudKid 署名");
  }
  if (!String(index.project.attribution || "").includes("bake-particle-editor-media.mjs")) {
    fail("attribution 应说明由本仓库脚本离线烘焙");
  }
  if (!String(index.project.attribution || "").includes("Google Analytics")) {
    fail("attribution 应说明页面自带 Google Analytics 外链请求被拦截");
  }

  const generation = index.generation || {};
  const expectedGeneration = {
    width: WIDTH,
    height: HEIGHT,
    maxWidth: MAX_WIDTH,
    maxFrames: MAX_FRAMES,
    simHz: SIM_HZ,
    seed: SEED,
    budgetBytes: BUDGET_BYTES,
    fps: { loop: 12, oneShot: 15 },
  };
  for (const [key, value] of Object.entries(expectedGeneration)) {
    if (JSON.stringify(generation[key]) !== JSON.stringify(value)) fail(`generation.${key}=${JSON.stringify(generation[key])}，期望 ${JSON.stringify(value)}`);
  }
  for (const key of ["method", "deepLink", "serve", "wait", "crop", "configUpgrade", "sampling", "scaling", "background", "png", "frameHash"]) {
    if (typeof generation[key] !== "string" || !generation[key]) fail(`generation.${key} 缺失`);
  }
  if (!/deploy\/index\.html#<presetId>/.test(generation.deepLink)) fail("generation.deepLink 应记录 deploy/index.html#<presetId> 深链");
  if (!/upgradeConfig/.test(generation.configUpgrade)) fail("generation.configUpgrade 应说明 legacy config 与 upgradeConfig() 的关系");
  if (!generation.configUpgrade.includes("PIXI v3.0.9")) fail("generation.configUpgrade 应说明实际加载运行时（PIXI v3.0.9 / 旧版 pixi-particles）");
  if (!/800×500/.test(generation.crop)) fail("generation.crop 应记录 800×500 粒子画布裁剪口径");
  const jsonText = normalizeLfText(readFileSync(join(root, INDEX_FILE), "utf8"));
  for (const marker of ['"generatedAt"', '"timestamp"', '"date"', '"builtAt"']) {
    if (jsonText.includes(marker)) fail(`media index 不应包含时间戳字段 ${marker}`);
  }
  if (jsonText !== expectedJson(index)) fail("media index 应按 LF 契约与生成器输出一致（重跑 baker 或检查换行）");

  const assets = Array.isArray(index.assets) ? index.assets : [];
  const blocked = Array.isArray(coverage && coverage.entries) ? coverage.entries : [];
  const media = Array.isArray(coverage && coverage.media) ? coverage.media : [];
  if (assets.length + blocked.length !== MODES.length) {
    fail(`media assets=${assets.length} + blocked=${blocked.length}，合计应等于候选 ${MODES.length}`);
  }
  if (media.length !== assets.length) fail(`coverage.media=${media.length}，应与 media index assets=${assets.length} 一致`);
  const expectedAssetOrder = MODES.filter((mode) => assets.some((asset) => asset.sourceId === mode.sourceId)).map((mode) => mode.sourceId);
  if (JSON.stringify(assets.map((asset) => asset.sourceId)) !== JSON.stringify(expectedAssetOrder)) {
    fail("media index assets 顺序应与 MODES 顺序一致（跳过 blocked 的 preset）");
  }
  const effects = catalog.effects;
  let totalBytes = 0;
  let maxAsset = null;
  let totalFrames = 0;
  const seenUids = new Set();
  for (const asset of assets) {
    const mode = MODES.find((candidate) => candidate.sourceId === asset.sourceId);
    if (!mode) fail(`media index 出现未知 sourceId ${asset.sourceId}`);
    const effect = catalog.byId.get(asset.sourceId);
    if (!effect) fail(`${asset.sourceId}: catalog 缺少该条目`);
    if (asset.uid !== `${PROJECT_ID}:${asset.sourceId}`) fail(`${asset.sourceId}: uid 命名空间`);
    if (seenUids.has(asset.uid)) fail(`${asset.uid}: uid 重复`);
    seenUids.add(asset.uid);
    if (asset.name !== effect.name) fail(`${asset.sourceId}: name 应取 catalog（${effect.name}）`);
    if (asset.sourcePath !== `deploy/assets/config/${asset.sourceId}.json`) fail(`${asset.sourceId}: sourcePath`);
    if (!/^[0-9a-f]{64}$/.test(String(asset.sourceSha256 || ""))) fail(`${asset.sourceId}: sourceSha256 缺失/格式`);
    if (asset.runtimeSourcePath !== `deploy/index.html#${asset.sourceId}`) fail(`${asset.sourceId}: runtimeSourcePath 应记录官方深链`);
    if (effect.previewUrl !== null && asset.previewUrl !== effect.previewUrl) fail(`${asset.sourceId}: previewUrl 应取 catalog`);
    if (effect.previewUrl === null && asset.previewUrl !== null) fail(`${asset.sourceId}: catalog 无官方 previewUrl 时不应编造`);
    if (asset.file !== `${MEDIA_DIR}/${asset.sourceId}.png`) fail(`${asset.sourceId}: file 路径`);
    if (asset.width !== WIDTH || asset.height !== HEIGHT) fail(`${asset.sourceId}: 尺寸`);
    if (asset.width > MAX_WIDTH) fail(`${asset.sourceId}: 帧宽超过 ${MAX_WIDTH}`);
    if (asset.fps !== mode.fps || asset.fps < MIN_FPS || asset.fps > MAX_FPS) fail(`${asset.sourceId}: fps=${asset.fps}`);
    if (!Number.isInteger(asset.frames) || asset.frames < 2 || asset.frames > MAX_FRAMES) fail(`${asset.sourceId}: frames=${asset.frames}`);
    if (Math.abs(asset.duration - asset.frames / asset.fps) > 1e-9) fail(`${asset.sourceId}: duration 应为 frames/fps`);
    if (asset.loop !== mode.loop) fail(`${asset.sourceId}: loop`);
    const configCheck = fileCheck(checkout.dir, asset.sourcePath);
    if (!configCheck.exists) fail(`${asset.sourceId}: 固定版本缺 ${asset.sourcePath}`);
    if (asset.sourceSha256 !== configCheck.sha256) fail(`${asset.sourceId}: sourceSha256 与固定版本 config 不一致`);
    if (asset.render && asset.render.kind !== "pixi-canvas2d-emitter") fail(`${asset.sourceId}: render.kind`);
    const file = join(root, asset.file);
    if (!existsSync(file)) fail(`${asset.sourceId}: 缺少 ${asset.file}（先运行 ${BAKER_CMD}）`);
    const buffer = readFileSync(file);
    if (buffer.length !== asset.bytes) fail(`${asset.sourceId}: 磁盘字节 ${buffer.length} 与 index.bytes ${asset.bytes} 不一致`);
    if (buffer.length !== statSync(file).size) fail(`${asset.sourceId}: stat 字节不一致`);
    const chunks = pngChunks(buffer);
    for (const chunk of chunks) if (!PNG_ALLOWED_CHUNKS.includes(chunk.type)) fail(`${asset.sourceId}: PNG 含非预期块 ${chunk.type}`);
    const decoded = decodeStripFile(buffer, { width: WIDTH, height: HEIGHT, frames: asset.frames });
    if (decoded.info.colorType !== asset.colorType) fail(`${asset.sourceId}: colorType=${asset.colorType} 与 PNG ${decoded.info.colorType} 不一致`);
    if (decoded.info.colorType !== 3 && decoded.info.colorType !== 2) fail(`${asset.sourceId}: colorType 应为 3 或 2`);
    if (!Array.isArray(asset.frameHashes) || asset.frameHashes.length !== asset.frames) fail(`${asset.sourceId}: frameHashes 数量`);
    for (const hash of asset.frameHashes) if (!/^[0-9a-f]{16}$/.test(hash)) fail(`${asset.sourceId}: frameHash 格式 ${hash}`);
    const recomputed = decoded.stats.map((stat) => stat.hash);
    if (JSON.stringify(recomputed) !== JSON.stringify(asset.frameHashes)) fail(`${asset.sourceId}: 磁盘 PNG 解码出的帧哈希与 index 不一致`);
    const content = decoded.stats.map((stat) => stat.content);
    const nonEmpty = content.filter((count) => count > 0).length;
    if (nonEmpty < 2) fail(`${asset.sourceId}: 只有 ${nonEmpty}/${asset.frames} 帧非空（与 #${BACKGROUND_HEX} 背景不同）`);
    for (let frameIndex = 0; frameIndex < content.length; frameIndex++) {
      if (!(content[frameIndex] >= MIN_CONTENT_PIXELS)) fail(`${asset.sourceId}: 第 ${frameIndex} 帧内容像素 ${content[frameIndex]} < ${MIN_CONTENT_PIXELS}`);
    }
    if (new Set(asset.frameHashes).size < 2) fail(`${asset.sourceId}: 帧哈希只有 ${new Set(asset.frameHashes).size} 种（不是动画）`);
    const picks = { first: 0, mid: Math.floor(asset.frames / 2), last: asset.frames - 1 };
    for (const [label, index] of Object.entries(picks)) {
      if (!(content[index] > 0)) fail(`${asset.sourceId}: ${label} 帧为空（与背景色相同的像素 ${WIDTH * HEIGHT}/${WIDTH * HEIGHT}）`);
    }
    totalBytes += buffer.length;
    totalFrames += asset.frames;
    if (!maxAsset || buffer.length > maxAsset.bytes) maxAsset = { sourceId: asset.sourceId, bytes: buffer.length };
    if (verbose) console.log(`  ${asset.sourceId.padEnd(18)} ${String(asset.frames).padStart(2)}f @${asset.fps}fps ${(buffer.length / 1024).toFixed(1).padStart(7)} KB colorType=${asset.colorType}`);
  }
  if (totalBytes > BUDGET_BYTES) fail(`帧条合计 ${totalBytes} 字节，超过预算 ${BUDGET_BYTES}（3 MiB）`);

  // ---- coverage：20 个候选 UID 全部有 media 或 blocked 结论 ----
  if (!coverage || typeof coverage !== "object") fail("coverage 文件为空");
  if (coverage.projectId !== PROJECT_ID) fail("coverage projectId");
  if (coverage.generator !== GENERATOR) fail("coverage generator");
  const mediaByUid = new Map(media.map((entry) => [entry.uid, entry]));
  const indexByUid = new Map(assets.map((asset) => [asset.uid, asset]));
  for (const effect of effects) {
    const uid = `${PROJECT_ID}:${effect.id}`;
    const inMedia = mediaByUid.has(uid);
    const inBlocked = blocked.some((entry) => entry.uid === uid);
    if (!inMedia && !inBlocked) fail(`coverage 未处置候选 UID ${uid}`);
    if (inMedia && inBlocked) fail(`coverage 对 ${uid} 同时给出 media 与 blocked`);
    if (inMedia) {
      const mediaEntry = mediaByUid.get(uid);
      const asset = indexByUid.get(uid);
      if (!asset) fail(`coverage.media 的 ${uid} 不在 media index`);
      if (mediaEntry.outcome !== "media") fail(`coverage.media ${uid}: outcome 应为 media`);
      if (mediaEntry.file !== asset.file) fail(`coverage.media ${uid}: file 与 index 不一致`);
      if (mediaEntry.frames !== asset.frames || mediaEntry.bytes !== asset.bytes) fail(`coverage.media ${uid}: frames/bytes 与 index 不一致`);
      if (!Array.isArray(mediaEntry.checkedInputs) || !mediaEntry.checkedInputs.length) fail(`coverage.media ${uid}: 缺 checkedInputs`);
      for (const input of mediaEntry.checkedInputs) {
        if (!input || typeof input.path !== "string") fail(`coverage.media ${uid}: checkedInputs 条目格式`);
        if (!input.exists) fail(`coverage.media ${uid}: checkedInputs ${input.path} 不存在`);
        if (!/^[0-9a-f]{64}$/.test(String(input.sha256 || ""))) fail(`coverage.media ${uid}: checkedInputs ${input.path} sha256`);
        if (input.bytes !== statSync(join(checkout.dir, input.path)).size) fail(`coverage.media ${uid}: checkedInputs ${input.path} bytes`);
      }
      const observed = mediaEntry.observed || {};
      if (typeof observed.waitCondition !== "string" || !observed.waitCondition) fail(`coverage.media ${uid}: observed.waitCondition 缺失`);
      if (observed.particlesPlayed !== true) fail(`coverage.media ${uid}: observed.particlesPlayed 应为 true（实际播放证据）`);
      if (!observed.canvasRect || observed.canvasRect.width <= 0) fail(`coverage.media ${uid}: observed.canvasRect 缺失`);
      if (!Array.isArray(observed.viewport) || observed.viewport.length !== 2) fail(`coverage.media ${uid}: observed.viewport 缺失`);
    }
  }
  for (const entry of blocked) {
    if (entry.projectId !== PROJECT_ID) fail(`blocked ${entry.uid}: projectId`);
    if (entry.outcome !== "blocked") fail(`blocked ${entry.uid}: outcome 应为 blocked`);
    if (!catalog.byId.has(String(entry.uid || "").replace(`${PROJECT_ID}:`, ""))) fail(`blocked ${entry.uid}: catalog 没有该候选`);
    if (typeof entry.reason !== "string" || entry.reason.length < 12) fail(`blocked ${entry.uid}: reason 太短（必须基于实际加载/播放结果）`);
    if (/未烘焙|未内置运行时/.test(entry.reason)) fail(`blocked ${entry.uid}: reason 不得以“未烘焙/未内置运行时”为由`);
    if (!Array.isArray(entry.checkedInputs) || !entry.checkedInputs.length) fail(`blocked ${entry.uid}: 缺 checkedInputs`);
    for (const input of entry.checkedInputs) {
      if (!input || typeof input.path !== "string" || typeof input.exists !== "boolean") fail(`blocked ${entry.uid}: checkedInputs 条目格式`);
      if (input.exists && !/^[0-9a-f]{64}$/.test(String(input.sha256 || ""))) fail(`blocked ${entry.uid}: checkedInputs ${input.path} sha256`);
    }
    if (entry.previewUrl === undefined) fail(`blocked ${entry.uid}: 缺 previewUrl 字段`);
    if (!entry.observed || typeof entry.observed !== "object") fail(`blocked ${entry.uid}: 缺 observed`);
  }
  if (new Set(blocked.map((entry) => entry.uid)).size !== blocked.length) fail("coverage.entries 存在重复 UID");
  if (coverage.summary && (coverage.summary.candidates !== MODES.length || coverage.summary.media !== media.length || coverage.summary.blocked !== blocked.length)) {
    fail("coverage.summary 计数与实际不符");
  }
  return { totalBytes, maxAsset, totalFrames, assets };
}

// ---- 本地静态服务器 -------------------------------------------------------

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".eot": "application/vnd.ms-fontobject",
  ".ico": "image/x-icon",
  ".icns": "image/icns",
};

/** 只读静态服务 deploy/（随机 127.0.0.1 端口）。 */
function startStaticServer(deployDir) {
  const server = createServer((req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      let rel = decodeURIComponent(url.pathname);
      if (rel === "/" || rel === "") rel = "/index.html";
      const file = resolve(deployDir, rel.replace(/^\/+/, ""));
      if (!file.startsWith(deployDir) || !existsSync(file)) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("not found");
        return;
      }
      res.writeHead(200, { "Content-Type": MIME[extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(readFileSync(file));
    } catch (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }).end(String(err));
    }
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done({ server, port: server.address().port })));
}

// ---- headless Chrome + CDP ------------------------------------------------

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe") : null,
  "google-chrome",
  "chromium",
  "chromium-browser",
].filter(Boolean);

function resolveChromePath() {
  for (const candidate of CHROME_CANDIDATES) {
    if (candidate.includes("\\") || candidate.includes("/")) {
      if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error(
    `${PROJECT_ID}: 找不到 headless Chrome。请安装 Chrome，或用 CHROME_PATH 指定可执行文件路径（默认尝试 "${CHROME_CANDIDATES[1] || CHROME_CANDIDATES[0]}"）。`
  );
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** 最小 CDP 客户端（Node 25 内置 WebSocket）。支持命令应答与事件回调。 */
class CdpClient {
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
        const handlers = this.handlers.get(message.method);
        if (handlers) for (const handler of handlers) handler(message.params);
      }
    });
    this.ws.addEventListener("close", () => {
      this.closed = true;
      for (const pending of this.pending.values()) pending.reject(new Error("CDP 连接已关闭"));
      this.pending.clear();
    });
  }

  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(handler);
  }

  async send(method, params = {}, timeoutMs = 120000) {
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
  async evaluateJson(expression, timeoutMs = 120000) {
    const result = await this.send(
      "Runtime.evaluate",
      { expression: `JSON.stringify(${expression})`, returnByValue: true, awaitPromise: false },
      timeoutMs
    );
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails;
      const message = (detail.exception && detail.exception.description) || detail.text || JSON.stringify(detail);
      throw new Error(`页面求值异常：${message}`);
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

/** 启动 headless Chrome，开启 Page/Runtime/Network/Fetch 域，拦截并记录一切非本机请求。 */
async function launchChrome({ port, onRequest, onConsole }) {
  const chromePath = resolveChromePath();
  const profileDir = mkdtempSync(join(tmpdir(), "code-fx-particle-editor-"));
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
    "--window-size=1280,800",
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

  let devtoolsPort;
  try {
    devtoolsPort = await new Promise((resolvePort, rejectPort) => {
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
      const list = await (await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`)).json();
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
  const localPrefix = `http://127.0.0.1:${port}/`;
  const blockedRequests = new Set();
  cdp.on("Fetch.requestPaused", async (params) => {
    const url = params.request.url;
    const local = url.startsWith(localPrefix) || url.startsWith("data:") || url.startsWith("blob:");
    try {
      if (local) {
        await cdp.send("Fetch.continueRequest", { requestId: params.requestId });
      } else {
        blockedRequests.add(url);
        await cdp.send("Fetch.failRequest", { requestId: params.requestId, errorReason: "BlockedByClient" });
      }
    } catch {
      /* 页面导航/关闭期间请求可能已失效 */
    }
  });
  cdp.on("Runtime.consoleAPICalled", (params) => {
    onConsole?.(params.type, params.args.map((arg) => arg.value ?? arg.description ?? arg.type));
  });
  cdp.on("Runtime.exceptionThrown", (params) => {
    onConsole?.("exception", [params.exceptionDetails.text, params.exceptionDetails.exception && params.exceptionDetails.exception.description]);
  });
  try {
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  } catch (err) {
    cdp.close();
    await kill();
    throw err;
  }
  onRequest?.(blockedRequests);
  return {
    cdp,
    chromePath,
    blockedRequests,
    async close() {
      cdp.close();
      await kill();
    },
  };
}

// ---- 页面内确定性重放与抓帧 ----------------------------------------------

/**
 * 生成页面内表达式：暂停编辑器循环 → 固定 seed + loadDefault 重置 emitter →
 * 按固定 1/60 s 步进 → 透明 CanvasRenderer 渲染 emitter container → 浏览器内降采样并横向拼帧条。
 */
export function buildCaptureExpression({ mode, plan, width, height, seed }) {
  const params = {
    preset: mode.sourceId,
    loop: mode.loop,
    fps: mode.fps,
    captureEvery: plan.captureEvery,
    leadSteps: plan.leadSteps,
    maxFrames: plan.fixedFrames === null ? MAX_FRAMES : plan.fixedFrames,
    maxSteps: plan.maxSteps,
    width,
    height,
    seed,
  };
  return `(() => {
  "use strict";
  const params = ${JSON.stringify(params)};
  const ed = window.app && window.app.editor;
  if (!ed) throw new Error("window.app.editor 不存在（编辑器未初始化）");
  const emitter = window.emitter;
  if (!emitter) throw new Error("window.emitter 不存在（粒子 emitter 未创建）");
  if (typeof ed.loadDefault !== "function") throw new Error("编辑器缺少 loadDefault()");
  // 1) 暂停 springroll Application 循环，后续只由本函数手动步进，避免与真实 rAF 双重更新。
  ed.paused = true;
  const activeDisplay = ed.display;
  const activeCanvas = activeDisplay && activeDisplay.canvas;
  if (!activeCanvas) throw new Error("编辑器没有活动的粒子 canvas");
  const canvasRect = activeCanvas.getBoundingClientRect();
  const viewport = [window.innerWidth, window.innerHeight];
  const container = emitter._parent;
  if (!container) throw new Error("emitter 没有渲染容器");
  // 2) 自建透明 Canvas2D 渲染器：只渲染 emitter container（不含编辑器背景板/编辑 UI）。
  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = activeCanvas.width;
  sourceCanvas.height = activeCanvas.height;
  if (!sourceCanvas.width || !sourceCanvas.height) throw new Error("活动 canvas 尺寸无效");
  const renderer = new PIXI.CanvasRenderer(sourceCanvas.width, sourceCanvas.height, {
    view: sourceCanvas,
    transparent: true,
    clearBeforeRender: true,
    backgroundColor: 0,
  });
  // 3) 帧条画布：每帧 params.width × params.height，横向排列（先在页面内降采样，再整条传回 Node）。
  const strip = document.createElement("canvas");
  strip.width = params.width * params.maxFrames;
  strip.height = params.height;
  const stripCtx = strip.getContext("2d");
  stripCtx.imageSmoothingEnabled = true;
  stripCtx.imageSmoothingQuality = "high";
  // 4) 固定 PRNG：mulberry32(seed)。
  let state = params.seed >>> 0;
  Math.random = function () {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // 5) 通过编辑器自己的 loadDefault() 用缓存贴图 + 固定版本 legacy config 重置 emitter（同步）。
  ed.loadDefault(params.preset);
  const afterReset = {
    particleCount: emitter.particleCount,
    emit: emitter.emit,
    emitterLifetime: emitter.emitterLifetime,
    frequency: emitter.frequency,
  };
  if (emitter.particleCount !== 0) throw new Error("loadDefault() 后 emitter 未清空（particleCount=" + emitter.particleCount + "）");
  // 6) 固定 1/60 s 步进（编辑器 update 以 0.001*ms 调用 emitter.update）。
  const stepsPerSecond = 60;
  const dt = 1 / stepsPerSecond;
  const maxSteps = params.leadSteps + params.maxFrames * params.captureEvery;
  let frames = 0;
  let step = 0;
  const frameParticleCounts = [];
  for (step = 1; step <= maxSteps; step++) {
    emitter.update(dt);
    if (step <= params.leadSteps) continue;
    if ((step - params.leadSteps) % params.captureEvery !== 0) continue;
    renderer.render(container);
    stripCtx.drawImage(sourceCanvas, 0, 0, sourceCanvas.width, sourceCanvas.height, frames * params.width, 0, params.width, params.height);
    frames++;
    frameParticleCounts.push(emitter.particleCount);
    if (!params.loop && frames >= 2 && !emitter.emit && emitter.particleCount === 0) break;
  }
  if (!frames) throw new Error("步进后没有采集到任何帧");
  // 7) 裁掉帧条右侧未使用的画布区域，返回 PNG data URL。
  const outWidth = frames * params.width;
  const cropped = document.createElement("canvas");
  cropped.width = outWidth;
  cropped.height = params.height;
  cropped.getContext("2d").drawImage(strip, 0, 0, outWidth, params.height, 0, 0, outWidth, params.height);
  return {
    stripDataUrl: cropped.toDataURL("image/png"),
    frames,
    steps: step,
    leadSteps: params.leadSteps,
    captureEvery: params.captureEvery,
    frameParticleCounts,
    afterReset,
    final: { particleCount: emitter.particleCount, emit: emitter.emit },
    canvas: { id: activeCanvas.id || null, width: sourceCanvas.width, height: sourceCanvas.height },
    canvasRect: { x: canvasRect.x, y: canvasRect.y, width: canvasRect.width, height: canvasRect.height },
    viewport,
    activeDisplayIsWebGL: !!activeDisplay.isWebGL,
    rendererType: renderer.type,
    hash: window.location.hash,
    emitterCount: ed.config && Array.isArray(ed.config.emitters) ? ed.config.emitters.length : null,
  };
})()`;
}

/**
 * 在一个 preset 上完成「加载官方深链 → 等待播放 → 确定性重放 → 采样帧条」。
 * 返回 { asset fields, png(未编码), rawFrameCounts, observed }。
 */
async function bakePreset({ cdp, serverPort, mode, plan, width, height, seed, checkout, catalogEffect, index }) {
  const url = `http://127.0.0.1:${serverPort}/index.html?bake=${index}#${mode.sourceId}`;
  const started = Date.now();
  await cdp.send("Page.navigate", { url });
  // 等待编辑器加载完成且粒子确实在播放（官方深链流程）。
  let loadState = null;
  let maxObserved = 0;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      loadState = await cdp.evaluateJson(
        "({ ready: document.readyState, bodyClass: document.body && document.body.className, hash: location.hash, hasApp: !!(window.app && window.app.editor), hasEmitter: !!window.emitter, particleCount: (window.emitter && window.emitter.particleCount) || 0 })",
        15000
      );
    } catch {
      loadState = null; // 导航期间旧 execution context 已销毁，重试
    }
    if (loadState && loadState.hasEmitter && loadState.particleCount > maxObserved) maxObserved = loadState.particleCount;
    if (loadState && loadState.hasApp && loadState.hasEmitter && !/loading/.test(loadState.bodyClass || "") && maxObserved > 0) break;
    await sleep(100);
  }
  if (!loadState || !loadState.hasApp || !loadState.hasEmitter) {
    throw new Error(`页面 30s 内没有加载出编辑器/emitter（last=${JSON.stringify(loadState)}）`);
  }
  if (!maxObserved) throw new Error("页面加载完成但 30s 内没有观察到粒子播放（particleCount 始终为 0）");
  const waitedMs = Date.now() - started;

  // 页面内一次性完成重置 + 步进 + 抓帧。
  const expression = buildCaptureExpression({ mode, plan, width, height, seed });
  const capture = await cdp.evaluateJson(expression, 180000);
  if (!capture || typeof capture.stripDataUrl !== "string" || !capture.stripDataUrl.startsWith("data:image/png;base64,")) {
    throw new Error("页面抓帧没有返回 PNG data URL");
  }
  if (capture.frames < 2) throw new Error(`只采集到 ${capture.frames} 帧`);
  if (capture.emitterCount !== MODES.length) throw new Error(`编辑器注册的 preset 数 ${capture.emitterCount}，期望 ${MODES.length}`);
  if (capture.hash !== `#${mode.sourceId}`) throw new Error(`页面 hash=${capture.hash}，期望 #${mode.sourceId}`);

  // Node 侧解码整条帧条 → 切帧 → 合成深色底 → 裁掉首尾“内容不足”的帧。
  const raw = decodePng(Buffer.from(capture.stripDataUrl.slice(capture.stripDataUrl.indexOf(",") + 1), "base64"));
  if (raw.width !== capture.frames * width || raw.height !== height) {
    throw new Error(`页面帧条尺寸 ${raw.width}×${raw.height}，期望 ${capture.frames * width}×${height}`);
  }
  const rawFrames = extractFrameRgba(raw, width, height, capture.frames);
  const allRgb = rawFrames.map((frame) => flattenToBackground(frame, BACKGROUND));
  const content = allRgb.map((frame) => contentPixelsRgb(frame));
  let start = 0;
  while (start < content.length && content[start] < MIN_CONTENT_PIXELS) start++;
  let end = content.length - 1;
  while (end >= start && content[end] < MIN_CONTENT_PIXELS) end--;
  const trimmedLeading = start;
  const trimmedTrailing = content.length - 1 - end;
  const rgbFrames = allRgb.slice(start, end + 1);
  const trimmedContent = content.slice(start, end + 1);
  if (rgbFrames.length < 2) throw new Error(`首尾空帧裁掉后只剩 ${rgbFrames.length} 帧非空画面`);
  if (rgbFrames.length > MAX_FRAMES) throw new Error(`裁剪后 ${rgbFrames.length} 帧，超过上限 ${MAX_FRAMES}`);
  const nonEmpty = trimmedContent.filter((count) => count >= MIN_CONTENT_PIXELS).length;
  if (nonEmpty < 2) throw new Error(`只有 ${nonEmpty}/${rgbFrames.length} 帧非空`);
  if (Math.min(...trimmedContent) < MIN_CONTENT_PIXELS) throw new Error(`存在内容像素低于 ${MIN_CONTENT_PIXELS} 的空帧`);
  const distinct = new Set(rgbFrames.map((frame) => sha256(frame))).size;
  if (distinct < 2) throw new Error(`裁剪后只有 ${distinct} 种不同帧（不是动画）`);

  // 确定性 PNG 帧条 + 帧哈希。
  const encoded = encodeStripPng(rgbFrames, width, height);
  const frameHashes = hashFramesRgb(rgbFrames);
  const sourceCheck = fileCheck(checkout.dir, `deploy/assets/config/${mode.sourceId}.json`);
  const asset = {
    uid: `${PROJECT_ID}:${mode.sourceId}`,
    sourceId: mode.sourceId,
    name: catalogEffect.name,
    previewUrl: catalogEffect.previewUrl === undefined ? null : catalogEffect.previewUrl,
    sourcePath: `deploy/assets/config/${mode.sourceId}.json`,
    sourceSha256: sourceCheck.sha256,
    runtimeSourcePath: `deploy/index.html#${mode.sourceId}`,
    file: `${MEDIA_DIR}/${mode.sourceId}.png`,
    width,
    height,
    frames: rgbFrames.length,
    fps: mode.fps,
    duration: rgbFrames.length / mode.fps,
    loop: mode.loop,
    bytes: encoded.bytes.length,
    colorType: encoded.colorType,
    frameHashes,
    render: {
      kind: "pixi-canvas2d-emitter",
      editorDeepLink: `deploy/index.html#${mode.sourceId}`,
      browser: "--headless=new",
      server: "本地 http://127.0.0.1 静态只读服务固定版本 deploy/（不联网；非本机请求由 CDP Fetch 拦截）",
      wait: "等到 body.loading 移除、window.emitter 存在且 particleCount>0（配置加载 + 粒子播放）后才开始确定性重放",
      capture: "读取编辑器 #webgl 粒子画布像素（自建透明 PIXI.CanvasRenderer 只渲染 emitterContainer；不含编辑 UI/背景板）",
      canvas: [capture.canvas.width, capture.canvas.height],
      canvasRect: [capture.canvasRect.x, capture.canvasRect.y, capture.canvasRect.width, capture.canvasRect.height],
      viewport: capture.viewport,
      renderer: "PIXI.CanvasRenderer（透明，编辑器内建 Canvas2D 渲染路径）",
      downscale: "浏览器内 drawImage 双线性降采样 800×500 → 200×125",
      simHz: SIM_HZ,
      seed: SEED,
      fps: mode.fps,
      leadSteps: capture.leadSteps,
      sampledSteps: capture.steps,
      frameParticleCounts: capture.frameParticleCounts,
      trimmedEmptyFrames: { leading: trimmedLeading, trailing: trimmedTrailing },
      finalParticleCount: capture.final.particleCount,
      configUpgrade: "固定版本 deploy/ 内嵌旧版 pixi-particles（PIXI v3.0.9）直接消费 pre-v5 legacy JSON，无需 upgradeConfig()",
    },
  };
  // coverage 里只放**确定性**的播放证据（每轮重烘焙一致）；等待耗时/首帧粒子数等实测数据写进
  // work/tmp/particle-editor/bake-evidence.json（已 gitignore），避免 media index/coverage 出现时间相关字段。
  const observed = {
    waitCondition: "body.loading 移除 + window.app.editor/window.emitter 存在 + particleCount>0",
    particlesPlayed: maxObserved > 0,
    canvasRect: capture.canvasRect,
    viewport: capture.viewport,
    hash: capture.hash,
    activeDisplayIsWebGL: capture.activeDisplayIsWebGL,
  };
  const liveEvidence = {
    waitedMs,
    maxObservedParticleCount: maxObserved,
    afterReset: capture.afterReset,
    final: capture.final,
    frameParticleCounts: capture.frameParticleCounts,
    trimmedEmptyFrames: { leading: trimmedLeading, trailing: trimmedTrailing },
  };
  return { asset, png: encoded.bytes, observed, liveEvidence, rawFrameCounts: capture.frameParticleCounts };
}

// ---- 覆盖数据（候选 UID 逐条处置） ---------------------------------------

/** 某 preset 的固定版本输入文件清单（checkedInputs：runtime 三件套 + registry + 该 preset config + 它引用的贴图 + LICENSE）。 */
export function presetCheckedInputs(checkoutDir, sourceId) {
  const files = new Set([
    ...RUNTIME_FILES.map((runtime) => runtime.path),
    CONFIG_REGISTRY,
    `deploy/assets/config/${sourceId}.json`,
    "LICENSE",
  ]);
  const registry = JSON.parse(readFileSync(join(checkoutDir, CONFIG_REGISTRY), "utf8"));
  const emitter = (registry.emitters || []).find((entry) => entry.id === sourceId);
  for (const imageKey of emitter ? emitter.images || [] : []) {
    const rel = registry.images && registry.images[imageKey];
    if (rel) files.add(rel.startsWith("deploy/") ? rel : `deploy/${rel}`);
  }
  return [...files].map((rel) => fileCheck(checkoutDir, rel));
}

function buildCoverage({ checkout, catalog, assets, observedBySource, blocked, externalRequests }) {
  const media = assets.map((asset) => {
    const observed = observedBySource.get(asset.sourceId) || {};
    return {
      uid: asset.uid,
      sourceId: asset.sourceId,
      outcome: "media",
      reason: null,
      previewUrl: asset.previewUrl,
      localDeepLink: asset.runtimeSourcePath,
      file: asset.file,
      frames: asset.frames,
      fps: asset.fps,
      bytes: asset.bytes,
      observed: {
        waitCondition: observed.waitCondition,
        particlesPlayed: observed.particlesPlayed === true,
        canvasRect: observed.canvasRect,
        viewport: observed.viewport,
        hash: observed.hash,
        activeDisplayIsWebGL: observed.activeDisplayIsWebGL,
      },
      checkedInputs: presetCheckedInputs(checkout.dir, asset.sourceId),
    };
  });
  return {
    projectId: PROJECT_ID,
    generator: GENERATOR,
    candidateSource: "work/tmp/coverage-audit/candidates.json · families.particle-editor（131 候选中的 20 条，tier 2，runnable 20）",
    checkout: { repo: REPO, commit: checkout.commit, license: LICENSE_ID },
    externalRequestsBlocked: [...externalRequests].sort(),
    summary: { candidates: MODES.length, media: media.length, blocked: blocked.length },
    media,
    entries: blocked,
  };
}

// ---- 烘焙主流程 -----------------------------------------------------------

/**
 * 烘焙 20 条帧条 + media index + coverage 文件。
 * @param {{root?:string, checkoutDir?:string, outDir?:string, write?:boolean, log?:(msg:string)=>void}} options
 */
export async function bakeParticleEditorMedia({ root = MODULE_ROOT, checkoutDir, outDir, write = true, log = () => {} } = {}) {
  const checkout = await verifyCheckout({ root, checkoutDir });
  const { project, effects, byId } = readCatalogEffects({ root });
  const { configs } = readPresetConfigs(checkout.dir);
  if (project.license && project.license.spdx && project.license.spdx !== LICENSE_ID) {
    throw new Error(`${PROJECT_ID}: catalog 许可 ${project.license.spdx}，期望 ${LICENSE_ID}`);
  }
  if (!project.license || project.license.verified !== true) throw new Error(`${PROJECT_ID}: catalog 许可未标记 verified`);
  const licenseText = normalizeLfText(readFileSync(join(checkout.dir, "LICENSE"), "utf8"));
  if (!licenseText.includes("The MIT License (MIT)") || !licenseText.includes("Copyright (c) 2015 CloudKid")) {
    throw new Error(`${PROJECT_ID}: 固定版本 LICENSE 不像 MIT/CloudKid 许可文本`);
  }
  const targetRoot = resolve(outDir || root);
  const mediaDir = join(targetRoot, MEDIA_DIR);
  const indexPath = join(targetRoot, INDEX_FILE);
  const coveragePath = join(targetRoot, COVERAGE_FILE);

  const { server, port } = await startStaticServer(join(checkout.dir, "deploy"));
  const consoleEntries = [];
  const blockedRequests = new Set();
  const browser = await launchChrome({
    port,
    onRequest: (set) => set,
    onConsole: (type, args) => {
      if (type === "exception" || type === "error") consoleEntries.push({ type, args });
    },
  });
  const assets = [];
  const pngs = new Map();
  const observedBySource = new Map();
  const liveEvidenceBySource = new Map();
  const blocked = [];
  const totalStarted = Date.now();
  try {
    let index = 0;
    for (const mode of MODES) {
      index++;
      const catalogEffect = byId.get(mode.sourceId);
      const plan = planForPreset(mode);
      log(
        `[${index}/${MODES.length}] ${mode.sourceId} ← deploy/index.html#${mode.sourceId} · ${plan.fixedFrames === null ? `15fps ≤${MAX_FRAMES} 帧` : `${plan.frames}f @${mode.fps}fps`} · lead ${plan.leadSteps} steps`
      );
      try {
        const { asset, png, observed, liveEvidence } = await bakePreset({
          cdp: browser.cdp,
          serverPort: port,
          mode,
          plan,
          width: WIDTH,
          height: HEIGHT,
          seed: SEED,
          checkout,
          catalogEffect,
          index,
        });
        assets.push(asset);
        pngs.set(asset.sourceId, png);
        observedBySource.set(asset.sourceId, observed);
        liveEvidenceBySource.set(asset.sourceId, liveEvidence);
        log(`        → ${asset.frames}f ${asset.duration.toFixed(2)}s ${(png.length / 1024).toFixed(1)} KB colorType=${asset.colorType}`);
      } catch (err) {
        const message = String((err && err.message) || err);
        const checkedInputs = presetCheckedInputs(checkout.dir, mode.sourceId);
        blocked.push({
          uid: `${PROJECT_ID}:${mode.sourceId}`,
          projectId: PROJECT_ID,
          sourceId: mode.sourceId,
          outcome: "blocked",
          reason: `官方深链 deploy/index.html#${mode.sourceId} 实际加载/播放失败：${message}`,
          previewUrl: catalogEffect.previewUrl === undefined ? null : catalogEffect.previewUrl,
          checkedInputs,
          observed: {
            phase: "load-or-capture",
            error: message,
            deepLink: `deploy/index.html#${mode.sourceId}`,
            configRegistry: CONFIG_REGISTRY,
          },
        });
        log(`        → BLOCKED: ${message}`);
      }
      // 每个 preset 记录本页的外部请求/异常（页面自己会请求 Google Analytics，被拦截）。
    }
  } finally {
    await browser.close();
    server.close();
  }
  const externalRequests = browser.blockedRequests;
  for (const request of externalRequests) blockedRequests.add(request);

  const totalBytes = assets.reduce((sum, asset) => sum + asset.bytes, 0);
  if (totalBytes > BUDGET_BYTES) {
    throw new Error(`${PROJECT_ID}: 帧条合计 ${totalBytes} 字节，超过预算 ${BUDGET_BYTES}（3 MiB）。可减少 MODES.captureSeconds 后重跑 ${BAKER_CMD}`);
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
    generator: GENERATOR,
    generation: {
      width: WIDTH,
      height: HEIGHT,
      maxWidth: MAX_WIDTH,
      maxFrames: MAX_FRAMES,
      simHz: SIM_HZ,
      seed: SEED,
      budgetBytes: BUDGET_BYTES,
      fps: { loop: 12, oneShot: 15 },
      method: "official #<presetId> deep link load + deterministic fixed-dt replay of the editor emitter + transparent Pixi Canvas2D frame capture",
      deepLink: "固定版本 deploy/index.html#<presetId>（编辑器读取 location.hash 后 loadDefault(hash)，即官方 per-preset 深链）",
      serve:
        "Node http.createServer 只读服务固定版本 deploy/（绑定 127.0.0.1 随机端口）；页面自带 Google Analytics 外部请求由 CDP Fetch failRequest(BlockedByClient) 拦截，" +
        "非本机请求全部拦截并记录在 coverage 的 externalRequestsBlocked",
      wait: "轮询到 body.loading 移除、window.app.editor 与 window.emitter 存在、particleCount>0，确认配置加载且粒子在播放后才开始确定性重放",
      crop:
        "不使用整页截图：直接读取编辑器 #webgl 粒子画布（800×500）的像素，编辑器 UI/侧栏不在采集范围内；" +
        "每条资产记录 #webgl 的 bounding rect（实测 0,0,800,500）与 viewport；采样时用自建透明 PIXI.CanvasRenderer 只渲染 emitterContainer，排除背景板",
      configUpgrade:
        "catalog notes 提示 legacy config 需 upgradeConfig()。实际加载路径：固定版本 deploy/ 内嵌旧版 pixi-particles（PIXI v3.0.9），" +
        "Emitter.init(textures, config) 直接消费 pre-v5 legacy JSON；编辑器 loadDefault() 从 deploy/assets/config/config.json 的 emitters 注册表 + " +
        "deploy/assets/config/<id>.json 读取配置并调用 emitter.init，全程没有 upgradeConfig() 调用。只有换用 @pixi/particle-emitter v5+ 才需要 upgradeConfig()；" +
        "本烘焙按固定版本编辑器原生路径加载，故不需要该步骤。",
      sampling:
        "固定 seed=0x5eed2026 的 mulberry32 替换 Math.random，调编辑器自身 ed.loadDefault(<preset>)（缓存贴图 + legacy config）重置 emitter 到确定初态；" +
        "按 1/60 s 固定 delta 调 emitter.update()（与编辑器 60fps update 同一路径）。loop 类先预跑 leadSeconds（0.6–3.0s，取稳态）再取 2.0s（12fps，24 帧）；" +
        "一次性类（emitterLifetime>0）从 0 开始按 15fps 采样到粒子全部消亡（≤48 帧，裁掉首尾空帧）。",
      scaling: "浏览器内 drawImage 双线性降采样 800×500 → 200×125（1/4），逐帧横向拼接；Node 端合成到 #1a1220",
      background: `${BACKGROUND_HEX}（与画廊其它离线帧条一致；渲染时透明，Node 端合成）`,
      png: "整图 ≤256 色用索引 PNG（color type 3），否则真彩色 RGB（color type 2）；8-bit、非隔行、deflate level 9、行 filter 0、不写 tIME/tEXt；输出字节稳定",
      frameHash: "sha256(每帧 RGBA 原始字节，alpha=255) 前 16 位",
      externalRequestsBlocked: [...externalRequests].sort(),
      pageConsoleErrors: consoleEntries,
    },
    assets,
  };
  const coverage = buildCoverage({ checkout, catalog: { effects }, assets, observedBySource, blocked, externalRequests });
  const liveEvidence = {
    checkout: {
      commit: checkout.commit,
      runtimeSha256: Object.fromEntries(RUNTIME_FILES.map((runtime) => [runtime.path, runtime.sha256])),
    },
    chrome: browser.chromePath,
    assets: Object.fromEntries(
      [...liveEvidenceBySource.entries()].map(([sourceId, evidence]) => [sourceId, evidence])
    ),
    blocked,
    externalRequestsBlocked: [...externalRequests].sort(),
    pageConsoleErrors: consoleEntries,
  };

  const result = {
    index,
    coverage,
    liveEvidence,
    pngs,
    totalBytes,
    checkout,
    mediaDir,
    indexPath,
    coveragePath,
    root: targetRoot,
    chromePath: browser.chromePath,
    blocked,
    consoleEntries,
  };

  if (write) {
    mkdirSync(mediaDir, { recursive: true });
    for (const asset of assets) writeFileSync(join(targetRoot, asset.file), pngs.get(asset.sourceId));
    mkdirSync(dirname(indexPath), { recursive: true });
    writeFileSync(indexPath, expectedJson(index));
    mkdirSync(dirname(coveragePath), { recursive: true });
    writeFileSync(coveragePath, expectedJson(coverage));
    const evidencePath = join(targetRoot, "work", "tmp", "particle-editor", "bake-evidence.json");
    mkdirSync(dirname(evidencePath), { recursive: true });
    writeFileSync(evidencePath, expectedJson(liveEvidence));
  }
  result.totalMs = Date.now() - totalStarted;
  return result;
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
    console.error(`[bake-particle-editor-media] ${err.message}`);
    process.exit(2);
  }
  if (opts.help) {
    console.log(`用法：${BAKER_CMD} [--check] [--checkout <共享 refs 父目录或 ${PROJECT_ID} 目录>] [--out <worktree>]`);
    return;
  }
  const started = Date.now();
  const kb = (n) => (n / 1024).toFixed(1) + " KB";
  let baked;
  try {
    baked = await bakeParticleEditorMedia({
      checkoutDir: opts.checkoutDir,
      outDir: opts.outDir,
      write: !opts.check,
      log: (message) => console.log(message),
    });
  } catch (err) {
    console.error(`[bake-particle-editor-media] ${(err && err.stack) || err}`);
    process.exit(1);
  }
  const { index, pngs, totalBytes, checkout, mediaDir, indexPath, coveragePath, coverage } = baked;
  console.log(`[bake-particle-editor-media] checkout ${checkout.dir} @ ${index.project.commit}`);
  console.log(`[bake-particle-editor-media] headless Chrome ${baked.chromePath}`);
  console.log(`[bake-particle-editor-media] deploy/index.html sha256=${RUNTIME_FILES[0].sha256}`);
  for (const asset of index.assets) {
    console.log(
      `  ${asset.sourceId.padEnd(18)} ${String(asset.frames).padStart(2)}f @${asset.fps}fps ${asset.duration.toFixed(2).padStart(5)}s ` +
        `${kb(asset.bytes).padStart(8)} colorType=${asset.colorType} ${asset.runtimeSourcePath}`
    );
  }
  const blockedCount = baked.blocked.length;
  console.log(`[bake-particle-editor-media] ${index.assets.length} assets, ${kb(totalBytes)} / budget ${kb(BUDGET_BYTES)}；blocked ${blockedCount}`);
  console.log(`[bake-particle-editor-media] blocked external requests: ${index.generation.externalRequestsBlocked.join(", ") || "无"}`);

  if (!opts.check) {
    console.log(`[bake-particle-editor-media] wrote ${mediaDir}/*.png + ${indexPath} + ${coveragePath} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    return;
  }

  // ---- --check：先静态校验磁盘产物，再重新烘焙做逐字节比对 ----
  let drift = 0;
  try {
    // catalog/references.json 始终从本仓库读取（--out 只改变产物写入根目录，不要求它是完整 worktree）
    const catalog = readCatalogEffects({ root: MODULE_ROOT });
    const diskIndex = JSON.parse(normalizeLfText(readFileSync(indexPath, "utf8")));
    const diskCoverage = JSON.parse(normalizeLfText(readFileSync(coveragePath, "utf8")));
    const stats = validateArtifacts({ root: baked.root, checkout, index: diskIndex, coverage: diskCoverage, catalog });
    console.log(
      `[bake-particle-editor-media] static ok：${stats.assets.length} 个 PNG 尺寸/字节/frameHashes/license/commit 校验通过（${kb(stats.totalBytes)}，${stats.totalFrames} 帧）`
    );
  } catch (err) {
    console.error(`[bake-particle-editor-media] static check 失败：${(err && err.message) || err}`);
    process.exit(1);
  }
  const encode = (value) => expectedJson(value);
  for (const asset of index.assets) {
    const file = join(baked.root, asset.file);
    if (!existsSync(file)) {
      console.error(`[bake-particle-editor-media] MISSING ${file}`);
      drift++;
      continue;
    }
    if (!readFileSync(file).equals(pngs.get(asset.sourceId))) {
      console.error(`[bake-particle-editor-media] DIFF ${file}`);
      drift++;
    }
  }
  if (!existsSync(indexPath)) {
    console.error(`[bake-particle-editor-media] MISSING ${indexPath}`);
    drift++;
  } else if (normalizeLfText(readFileSync(indexPath, "utf8")) !== encode(index)) {
    console.error(`[bake-particle-editor-media] DIFF ${indexPath}（重烘焙 JSON 与磁盘不一致）`);
    drift++;
  }
  if (!existsSync(coveragePath)) {
    console.error(`[bake-particle-editor-media] MISSING ${coveragePath}`);
    drift++;
  } else if (normalizeLfText(readFileSync(coveragePath, "utf8")) !== encode(coverage)) {
    console.error(`[bake-particle-editor-media] DIFF ${coveragePath}（重烘焙 coverage 与磁盘不一致）`);
    drift++;
  }
  if (drift) {
    console.error(`[bake-particle-editor-media] check 失败：${drift} 个产物与重烘焙不一致（请重跑烘焙并提交确定性产物）`);
    process.exit(1);
  }
  console.log(
    `[bake-particle-editor-media] check ok：${index.assets.length} 个 PNG + media index + coverage 与磁盘逐字节一致 ` +
      `（${((Date.now() - started) / 1000).toFixed(1)}s；frameHashes 覆盖 ${index.assets.reduce((sum, asset) => sum + asset.frames, 0)} 帧）`
  );
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === currentFile.toLowerCase()) {
  main().catch((err) => {
    console.error(`[bake-particle-editor-media] ${(err && err.stack) || err}`);
    process.exit(1);
  });
}