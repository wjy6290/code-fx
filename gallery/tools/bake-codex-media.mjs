#!/usr/bin/env node
// 烘焙 Pixel VFX Codex 全部 138 条的离线动画帧条媒体（画廊按相对 URL 懒加载）。
//
//   node gallery/tools/bake-codex-media.mjs                       # 烘焙并写盘（可重复：同输入同字节，不写时间戳）
//   node gallery/tools/bake-codex-media.mjs --check               # 只读重烘焙并与现有产物逐字节/逐哈希比对，有差异退出 1
//   node gallery/tools/bake-codex-media.mjs --checkout <父目录或子检出> --out <worktree>
//
// 输入（只读）：
//   固定版本 checkout（缺省 <repo>/work/reference/pixel-vfx-codex，或 CODEX_CHECKOUT 环境变量；
//   --checkout 既可指向该检出，也可指向包含 pixel-vfx-codex/ 的父目录，例如 work/reference）。
//   上游 engine/pxfx.js 是纯 JS 软件渲染器，在独立 vm context 里加载 engine + kit + 138 个 fx 定义。
//
// 采样（与 sources/pixel-vfx-codex.mjs 的目录口径一致）：
//   相机 2D（160×100、夜景底色，与 pixelfx 像素卡片同尺寸），第 k 帧显示时间 t=(k+0.5)/fps，
//   再经 PXFX.frameTime(t, "2d") 量化、PXFX.View.renderAt(def, t, timing) 出帧（含 hit-stop/震屏/闪光）。
//   fps=10；若 PXFX.timing(def, {}).length * 10 > maxFrames(40)，该条自动降为 8 fps（长时长大招采样更稀，
//   但仍覆盖全长：8 fps 分支最长 55 帧 = ceil(6.75 s × 8)）。frames = ceil(timing.length × fps)。
//   duration = frames / fps（采样序列实际覆盖时长）；timingSeconds = PXFX.timing(def, {}).length。
//   全部条目 loop=false：上游 def.loop 是特效自身时钟长度（秒），不是循环开关；目录也没有循环类条目。
//
// 输出（均可重复、无时间戳、LF JSON）：
//   gallery/media/pixel-vfx-codex/<sourceId>.png   横向帧条，宽 = frames×160，高 = 100；
//                                                 全图 ≤256 色用索引 PNG（color type 3），否则 RGB（type 2）。
//   gallery/sources/media-pixel-vfx-codex.json     统一 media index（见下方 buildMedia）。
//
// 许可：烘焙的是 Pixel VFX Codex（MIT，含 00GameDevs / pixel-plays 第三方声明）的渲染产物；
//       上游源码不复制进本仓库，只把预渲染帧作为离线资产发布。LICENSE 全文原样写进 media index。
//
// 依赖：只用 Node 内置模块；帧渲染/PNG 编码/哈希直接 import gallery/tools/bake-codex-previews.mjs
//       （renderPreviewFrames / encodeAtlasPng / hashRgbaFrames），不复制第二套实现。

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MODULE_ROOT,
  PINNED_COMMIT,
  PROJECT_ID,
  REPO,
  loadCodex,
  readMeta,
  repairCheckoutCommand,
  verifyCheckout,
} from "../sources/pixel-vfx-codex.mjs";
import {
  encodeAtlasPng,
  hashRgbaFrames,
  normalizeLf,
  renderPreviewFrames,
} from "./bake-codex-previews.mjs";

// ---- 固定口径（测试与本脚本共用，避免两套常量） ---------------------------

/** media 目录（repo 相对，posix 分隔）；每个资产一张横向 PNG 帧条。 */
export const MEDIA_DIR = "gallery/media/pixel-vfx-codex";
/** 统一 media index（repo 相对）。 */
export const MEDIA_INDEX = "gallery/sources/media-pixel-vfx-codex.json";
export const GENERATOR = "gallery/tools/bake-codex-media.mjs";

/** 2D 相机帧尺寸（与画廊像素卡片一致）。 */
export const MEDIA_WIDTH = 160;
export const MEDIA_HEIGHT = 100;
export const MEDIA_CAMERA_MODE = "2d";
export const MEDIA_NIGHT = true;
/** 主采样帧率。 */
export const MEDIA_FPS = 10;
/** 长时长条目的降采样帧率（timing.length × 10 > MEDIA_MAX_FRAMES 时启用）。 */
export const MEDIA_FALLBACK_FPS = 8;
/** 主采样帧数上限；也是降到 8 fps 的判定阈值。 */
export const MEDIA_MAX_FRAMES = 40;
/** 总资产预算（15 MiB）；超预算时必须先调整采样参数并重新设计。 */
export const MEDIA_BUDGET_BYTES = 15 * 1024 * 1024;

// These 8 representative previews stay embedded as data URLs in the single-file HTML. They are maintained by
// gallery/tools/bake-codex-previews.mjs + gallery/previews/pixel-vfx-codex/ and must NOT be duplicated as
// external batch media. Re-baking this tool writes exactly the other 130 files and removes stale PNGs.
export const EMBEDDED_PREVIEW_IDS = Object.freeze([
  "fireball",
  "fire-explosion",
  "continuous-beam",
  "white-silence",
  "skyfall",
  "blade-nova",
  "map-fold",
  "endless-blade",
]);
const EMBEDDED_ID_SET = new Set(EMBEDDED_PREVIEW_IDS);

/** 上游署名说明（写进 media index 的 project.attribution；画廊许可区直接展示）。 */
export const ATTRIBUTION =
  "Pixel VFX Codex（" +
  REPO +
  " @ " +
  PINNED_COMMIT +
  "），MIT，© Pixel VFX Codex contributors。" +
  "画廊内的动画帧由上游 PXFX 2D 软件渲染器在构建期离线烘焙（160×100、夜景底色、10/8 fps 横向帧条），" +
  "不随本仓库分发上游源码。其中 64 条特效的设计源自 00GameDevs VFX 库（MIT，© 00GameDevs @00vchannel），" +
  "名称/描述/配色/时长取自其目录；渲染规则源自 pixel-plays（MIT，© Amir Mushich）。" +
  "00GameDevs 的网站 UI、品牌、头像与宣传图不在 MIT 范围，未在此使用；pixel-plays 的音乐不在 MIT 范围，未使用。" +
  "完整许可与第三方声明见 project.licenseText。";

const SAMPLING_NOTE =
  "fps=10；若 PXFX.timing(def,{}).length*10 > 40 则自动降为 8 fps；" +
  "frames=ceil(timing.length*fps)，8 fps 分支也覆盖全长（最长 55 帧 = ceil(6.75s*8)）";
const DURATION_NOTE = "duration = frames / fps（采样序列实际覆盖时长）；timingSeconds = PXFX.timing(def,{}).length";
const LOOP_NOTE =
  "全部一次性（loop=false）：上游 def.loop 是特效自身时钟长度（秒），不是循环开关；data/meta.json 与 catalog 均无循环类条目";

// ---- 小工具 ---------------------------------------------------------------

function sha256Hex(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

/** 每条资产文件（repo 相对 posix 路径）。 */
export function assetFile(sourceId) {
  return `${MEDIA_DIR}/${sourceId}.png`;
}

/**
 * 采样参数：fps=10 主采样；timing.length × 10 > maxFrames 时降到 8 fps。
 * 返回 { fps, frames }，frames = ceil(timing.length * fps)。
 */
export function samplingFor(timingLength) {
  const length = Number(timingLength);
  if (!(length > 0)) throw new Error(`${PROJECT_ID}: timing.length 非法（${timingLength}）`);
  const fps = length * MEDIA_FPS > MEDIA_MAX_FRAMES ? MEDIA_FALLBACK_FPS : MEDIA_FPS;
  return { fps, frames: Math.ceil(length * fps) };
}

/** media index 的文本契约：单空格缩进 JSON + 结尾 LF（与 bake-codex-previews 的约定一致）。 */
export function expectedMediaJson(media) {
  return JSON.stringify(media, null, 1) + "\n";
}

/**
 * 解析 --checkout：既接受 pixel-vfx-codex 检出本身，也接受包含它的父目录（如 work/reference）。
 * 返回 checkout 绝对路径（未给输入时返回 undefined，交给 verifyCheckout 用默认位置）。
 */
export function resolveCheckoutArg(input) {
  if (!input) return undefined;
  const abs = resolve(input);
  if (existsSync(join(abs, "engine", "pxfx.js"))) return abs;
  const nested = join(abs, PROJECT_ID);
  if (existsSync(join(nested, "engine", "pxfx.js"))) return nested;
  throw new Error(
    `[${PROJECT_ID}] --checkout 既不是检出版本目录（缺 engine/pxfx.js），也不包含 ${PROJECT_ID}/ 子目录：${abs}\n` +
      repairCheckoutCommand(nested)
  );
}

/** 读取固定版本 LICENSE 全文（换行归一化为 LF；含 00GameDevs / pixel-plays 第三方声明）。 */
function readLicenseText(checkoutDir) {
  const file = join(checkoutDir, "LICENSE");
  if (!existsSync(file)) throw new Error(`[${PROJECT_ID}] 固定版本缺少 LICENSE：${file}`);
  return readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}

function buildGeneration() {
  return {
    cameraMode: MEDIA_CAMERA_MODE,
    night: MEDIA_NIGHT,
    width: MEDIA_WIDTH,
    height: MEDIA_HEIGHT,
    fps: MEDIA_FPS,
    maxFrames: MEDIA_MAX_FRAMES,
    fallbackFps: MEDIA_FALLBACK_FPS,
    sampling: SAMPLING_NOTE,
    durationSemantics: DURATION_NOTE,
    loopSemantics: LOOP_NOTE,
    method: "PXFX.View 2D 软件渲染 -> horizontal PNG strip",
    tool: "Node 25",
  };
}

// ---- 烘焙 -----------------------------------------------------------------

/**
 * 渲染全部 138 条并组装 media index（纯内存；写盘由 writeCodexMedia 负责）。
 * @param {{ root?: string, checkoutDir?: string, outRoot?: string, quiet?: boolean }} options
 * @returns {{ media: object, pngs: Map<string, Buffer>, totalBytes: number, totalFrames: number, checkout: string, commit: string, outRoot: string }}
 */
export function bakeCodexMedia({ root = MODULE_ROOT, checkoutDir, outRoot, quiet = false } = {}) {
  const out = resolve(outRoot || root);
  const { dir: checkout, commit } = verifyCheckout({ root, checkoutDir, expectCommit: PINNED_COMMIT });
  const meta = readMeta(checkout);
  if (meta.length !== 138) throw new Error(`[${PROJECT_ID}] data/meta.json 条目数 ${meta.length}，固定版本应为 138`);
  const { PXFX, fxFiles, loadErrors } = loadCodex(checkout);
  if (fxFiles.length !== 138) throw new Error(`[${PROJECT_ID}] fx/*.js 文件数 ${fxFiles.length}，固定版本应为 138`);
  if (loadErrors.length) {
    throw new Error(
      `[${PROJECT_ID}] ${loadErrors.length} 个 fx 文件无法加载（固定版本应全部可加载）：` +
        loadErrors.slice(0, 3).map((e) => `${e.file}: ${e.error}`).join("; ")
    );
  }
  const metaIds = meta.map((m) => m.id);
  if (new Set(metaIds).size !== metaIds.length) throw new Error(`[${PROJECT_ID}] data/meta.json 存在重复 id`);
  const defIds = new Set(PXFX.all().map((d) => d.id));
  const missing = metaIds.filter((id) => !defIds.has(id));
  const extra = [...defIds].filter((id) => !metaIds.includes(id));
  if (missing.length || extra.length) {
    throw new Error(
      `[${PROJECT_ID}] meta 与 PXFX 定义不是一一对应：缺定义 [${missing.slice(0, 5)}]，多出定义 [${extra.slice(0, 5)}]`
    );
  }

  const externalMeta = meta.filter((m) => !EMBEDDED_ID_SET.has(m.id));
  if (externalMeta.length !== meta.length - EMBEDDED_ID_SET.size) {
    throw new Error(`[${PROJECT_ID}] 内嵌预览与 meta 不一致：应排除 ${EMBEDDED_ID_SET.size} 条，实际剩余 ${externalMeta.length}/${meta.length}`);
  }

  const assets = [];
  const pngs = new Map();
  const seenUids = new Set();
  let totalBytes = 0;
  let totalFrames = 0;

  for (let i = 0; i < externalMeta.length; i++) {
    const m = externalMeta[i];
    const id = m.id;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`[${PROJECT_ID}] 非法 sourceId（不能安全用作文件名）：${JSON.stringify(id)}`);
    const def = PXFX.get(id);
    if (!def) throw new Error(`[${PROJECT_ID}] PXFX 没有定义 ${id}`);
    const fxPath = join(checkout, "fx", `${id}.js`);
    if (!existsSync(fxPath)) throw new Error(`[${PROJECT_ID}] 缺少源文件 fx/${id}.js`);
    const timing = PXFX.timing(def, {});
    const { fps, frames } = samplingFor(timing.length);
    const rendered = renderPreviewFrames({
      PXFX,
      def,
      timing,
      fps,
      mode: MEDIA_CAMERA_MODE,
      width: MEDIA_WIDTH,
      height: MEDIA_HEIGHT,
      night: MEDIA_NIGHT,
    });
    if (rendered.length !== frames) {
      throw new Error(`[${PROJECT_ID}] ${id}: 渲染出 ${rendered.length} 帧，应为 ceil(timing.length×fps)=${frames}`);
    }
    const encoded = encodeAtlasPng(MEDIA_WIDTH, MEDIA_HEIGHT, rendered);
    const buffer = encoded.buffer;
    const uid = `${PROJECT_ID}:${id}`;
    if (seenUids.has(uid)) throw new Error(`[${PROJECT_ID}] 重复 uid ${uid}`);
    seenUids.add(uid);
    const duration = frames / fps;
    const asset = {
      uid,
      sourceId: id,
      name: m.zh || m.en || id,
      sourcePath: `fx/${id}.js`,
      sourceSha256: sha256Hex(readFileSync(fxPath)),
      file: assetFile(id),
      width: MEDIA_WIDTH,
      height: MEDIA_HEIGHT,
      frames,
      fps,
      duration,
      loop: false,
      bytes: buffer.length,
      colorType: encoded.colorType,
      frameHashes: hashRgbaFrames(rendered),
      timingSeconds: timing.length,
    };
    assets.push(asset);
    pngs.set(id, buffer);
    totalBytes += buffer.length;
    totalFrames += frames;
    if (!quiet) {
      console.log(
        `[bake-codex-media] ${String(i + 1).padStart(3)}/${externalMeta.length} ${id.padEnd(26)} ` +
          `${String(frames).padStart(2)}f @${String(fps).padStart(2)}fps ${duration.toFixed(3).padStart(6)}s ` +
          `${(buffer.length / 1024).toFixed(1).padStart(7)} KB colorType=${encoded.colorType}`
      );
    }
  }

  if (totalBytes > MEDIA_BUDGET_BYTES) {
    throw new Error(
      `[${PROJECT_ID}] 媒体资产合计 ${totalBytes} 字节，超过预算 ${MEDIA_BUDGET_BYTES}（15 MiB）。` +
        `按任务说明先降到 8 fps / 32 帧后重新设计采样参数（MEDIA_FPS/MEDIA_FALLBACK_FPS/MEDIA_MAX_FRAMES）`
    );
  }

  const byFps = {};
  for (const a of assets) byFps[a.fps] = (byFps[a.fps] || 0) + 1;
  const frameCounts = assets.map((a) => a.frames).sort((a, b) => a - b);
  const media = {
    projectId: PROJECT_ID,
    project: {
      repo: REPO,
      commit,
      license: "MIT",
      licenseText: readLicenseText(checkout),
      attribution: ATTRIBUTION,
    },
    generator: GENERATOR,
    generation: buildGeneration(),
    assets,
  };
  const stats = {
    assets: assets.length,
    frames: totalFrames,
    bytes: totalBytes,
    fps: byFps,
    minFrames: frameCounts[0],
    maxFrames: frameCounts[frameCounts.length - 1],
    largest: assets.reduce((a, b) => (b.bytes > a.bytes ? b : a), assets[0]),
    colorType2: assets.filter((a) => a.colorType === 2).length,
  };
  return { media, pngs, totalBytes, totalFrames, checkout, commit, outRoot: out, stats };
}

/** 写盘：138 张 PNG + media index；顺带清掉 media 目录里不属于当前清单的 *.png（可重复）。 */
export function writeCodexMedia({ outRoot = MODULE_ROOT, media, pngs } = {}) {
  const out = resolve(outRoot);
  const mediaDir = join(out, MEDIA_DIR);
  const indexPath = join(out, MEDIA_INDEX);
  mkdirSync(mediaDir, { recursive: true });
  mkdirSync(dirname(indexPath), { recursive: true });
  for (const asset of media.assets) writeFileSync(join(out, asset.file), pngs.get(asset.sourceId));
  const keep = new Set(media.assets.map((a) => `${a.sourceId}.png`));
  const stale = readdirSync(mediaDir).filter((f) => f.endsWith(".png") && !keep.has(f));
  for (const f of stale) rmSync(join(mediaDir, f));
  writeFileSync(indexPath, expectedMediaJson(media));
  return { mediaDir, indexPath, stale };
}

/**
 * --check：只读重烘焙比对（不写盘）。逐 PNG 字节比较；media index 文本按 LF 契约归一化后比较；
 * 媒体目录里多余的 *.png 也算漂移。返回 { drift: string[], indexPath, mediaDir }。
 */
export function checkCodexMedia({ outRoot = MODULE_ROOT, media, pngs } = {}) {
  const out = resolve(outRoot);
  const indexPath = join(out, MEDIA_INDEX);
  const mediaDir = join(out, MEDIA_DIR);
  const drift = [];
  if (!existsSync(indexPath)) {
    drift.push(`MISSING ${MEDIA_INDEX}`);
  } else if (normalizeLf(readFileSync(indexPath, "utf8")) !== expectedMediaJson(media)) {
    drift.push(`DIFF ${MEDIA_INDEX}（重烘焙 JSON 与磁盘不一致；换行已按 LF 契约归一化）`);
  }
  for (const asset of media.assets) {
    const file = join(out, asset.file);
    if (!existsSync(file)) {
      drift.push(`MISSING ${asset.file}`);
      continue;
    }
    if (!readFileSync(file).equals(pngs.get(asset.sourceId))) drift.push(`DIFF ${asset.file}（重烘焙字节不一致）`);
  }
  if (existsSync(mediaDir)) {
    const keep = new Set(media.assets.map((a) => `${a.sourceId}.png`));
    for (const f of readdirSync(mediaDir)) {
      if (f.endsWith(".png") && !keep.has(f)) drift.push(`EXTRA ${MEDIA_DIR}/${f}（重新烘焙会删除）`);
    }
  }
  return { drift, indexPath, mediaDir };
}

// ---- CLI ------------------------------------------------------------------

const USAGE =
  "用法：node gallery/tools/bake-codex-media.mjs [--check] [--checkout <父目录或子检出>] [--out <worktree>]\n" +
  "  --check    只读重烘焙并与现有产物逐字节/逐哈希比对（有差异退出 1，不写盘）\n" +
  "  --checkout 固定版本检出（默认 work/reference/pixel-vfx-codex，或 CODEX_CHECKOUT 环境变量；\n" +
  "             也可传包含 pixel-vfx-codex/ 的父目录，如 work/reference）\n" +
  "  --out      输出 worktree 根（默认本仓库根；写 gallery/media/... 与 gallery/sources/media-...json）";

function parseArgs(argv) {
  const opts = { check: false, checkoutDir: process.env.CODEX_CHECKOUT, outRoot: undefined, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--check") opts.check = true;
    else if (arg === "--checkout") {
      const value = argv[++i];
      if (!value) throw new Error("--checkout 需要一个目录参数");
      opts.checkoutDir = value;
    } else if (arg === "--out") {
      const value = argv[++i];
      if (!value) throw new Error("--out 需要一个 worktree 根目录参数");
      opts.outRoot = value;
    } else if (arg === "--help" || arg === "-h") opts.help = true;
    else throw new Error(`未知参数：${arg}（可用：--check --checkout <dir> --out <worktree>）`);
  }
  return opts;
}

export function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error("[bake-codex-media] " + err.message);
    console.error(USAGE);
    process.exit(2);
  }
  if (opts.help) {
    console.log(USAGE);
    return 0;
  }
  const started = performance.now();
  const kb = (n) => (n / 1024).toFixed(1) + " KB";
  let baked;
  try {
    const checkoutDir = resolveCheckoutArg(opts.checkoutDir);
    baked = bakeCodexMedia({ checkoutDir, outRoot: opts.outRoot });
  } catch (err) {
    console.error(`[bake-codex-media] 烘焙失败：${String((err && err.message) || err)}`);
    process.exit(1);
  }
  const { media, pngs, totalBytes, stats, checkout, commit, outRoot } = baked;
  console.log(`[bake-codex-media] checkout ${checkout} @ ${commit}`);
  console.log(
    `[bake-codex-media] ${stats.assets} assets · ${stats.frames} frames · ${kb(totalBytes)} / budget ${kb(MEDIA_BUDGET_BYTES)} · ` +
      `fps ${JSON.stringify(stats.fps)} · frames ${stats.minFrames}..${stats.maxFrames} · RGB ${stats.colorType2} 条 · ` +
      `最大 ${stats.largest.sourceId} ${stats.largest.frames}f ${kb(stats.largest.bytes)}`
  );

  if (!opts.check) {
    let written;
    try {
      written = writeCodexMedia({ outRoot, media, pngs });
    } catch (err) {
      console.error(`[bake-codex-media] 写盘失败：${String((err && err.message) || err)}`);
      process.exit(1);
    }
    if (written.stale.length) console.log(`[bake-codex-media] 清理 ${written.stale.length} 个过期 PNG：${written.stale.slice(0, 5).join(", ")}`);
    console.log(
      `[bake-codex-media] wrote ${media.assets.length} PNG（${MEDIA_DIR}）+ ${MEDIA_INDEX} → ${outRoot} in ` +
        `${((performance.now() - started) / 1000).toFixed(1)}s`
    );
    return 0;
  }

  const { drift } = checkCodexMedia({ outRoot, media, pngs });
  if (drift.length) {
    for (const line of drift.slice(0, 30)) console.error(`[bake-codex-media] ${line}`);
    if (drift.length > 30) console.error(`[bake-codex-media] …另有 ${drift.length - 30} 条差异`);
    console.error(`[bake-codex-media] check 失败：${drift.length} 处与重烘焙不一致（请重跑烘焙并提交确定性产物）`);
    process.exit(1);
  }
  console.log(
    `[bake-codex-media] check ok：${media.assets.length} 个 PNG 逐字节一致 + media index 按 LF 契约一致（无时间戳），` +
      `${((performance.now() - started) / 1000).toFixed(1)}s`
  );
  return 0;
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === currentFile.toLowerCase()) main();