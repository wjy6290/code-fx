#!/usr/bin/env node
// 烘焙 Pixelbolt 27 条 fx recipe（examples/*.fx.json）的离线动画帧条。
//
//   node gallery/tools/bake-pixelbolt-native.mjs                       # 只补齐缺失的原生资产（默认）
//   node gallery/tools/bake-pixelbolt-native.mjs --all                 # 重烘焙全部 27 条原生资产
//   node gallery/tools/bake-pixelbolt-native.mjs --check               # 只读重烘焙并与已提交产物逐字节/逐哈希比对，失败 exit 1
//   node gallery/tools/bake-pixelbolt-native.mjs --checkout <dir> --out <worktree>
//
// 输入（只读）：固定版本检出 work/reference/pixelbolt（或 $PIXELBOLT_CHECKOUT / --checkout 指向检出或其父目录）。
// 用检出**自带**的 Node CLI（bin/pixelbolt.js，零依赖、离线，不联网、不启动浏览器/编辑器）：
//   1. `pixelbolt compile examples/<id>.fx.json --out <tmp>/<id>.recipe.json --metadata <tmp>/<id>.meta.json`
//   2. `pixelbolt render <tmp>/<id>.recipe.json --out <tmp>/render/<id>`
//   3. 读取 render 输出里的 frames/<frame name>.png（原生像素尺寸），取 recipe 的首个动画；
//      每帧最近邻缩放（原生宽 >160 缩到 160，否则按 ≤4x 的最大整数倍放大，仍 ≤160），
//      合成到固定深色底 #1a1220，横向拼成 PNG 帧条。
// 采样/时长：默认取该动画的全部原生帧（本次 27 条均 7–32 帧，均 ≤60 上限；若超过 60 帧则整段均匀抽样到 60 帧），
//   duration = recipe 里该动画各帧 duration 之和（原生总时长），fps = frames / duration；loop 取 recipe 动画的 loop。
//
// 输出（可重复：同输入同字节，不写时间戳）：
//   gallery/media/pixelbolt/<id>.png              横向帧条，宽 = frames×width，高 = height；
//                                                 整图 ≤256 色用索引 PNG（color type 3），否则 RGB（type 2）
//   gallery/sources/media-pixelbolt.json          与已有 49 条 GIF 资产合并后的统一 media index（76/76）
//
// JSON 契约：本工具只负责**重算原生 27 条的 asset 条目 + coverage 计数**；GIF 49 条资产、许可正文、署名与
// generation 说明都从已提交的 index 读取并校验（GIF 部分由 gallery/tools/bake-gif-previews.py 烘焙）。
// 首次生成/大改说明时先运行一次本工具写入，再运行 python gallery/tools/bake-gif-previews.py --check 复核。
//
// 许可：Pixelbolt（MIT，© PixelForge contributors）的 recipe 源码不复制进本仓库，只发布本工具烘焙的帧条。

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  decodePng,
  encodeStripPng,
  flattenToBackground,
  formatBytes,
  hashFramesRgb,
  normalizeLf,
  planFrameSize,
  scaleNearestRgba,
  sha256,
} from "./native-media-strip.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const PROJECT_ID = "pixelbolt";
export const MEDIA_DIR = "gallery/media/pixelbolt";
export const MEDIA_INDEX = "gallery/sources/media-pixelbolt.json";
export const GENERATOR = "gallery/tools/bake-pixelbolt-native.mjs";
export const GIF_GENERATOR = "gallery/tools/bake-gif-previews.py";
export const SOURCE_KIND = "fx-render";
export const CLI_ENTRY = "bin/pixelbolt.js";
export const MAX_MEDIA_WIDTH = 160;
export const MAX_FRAMES = 60;
export const MEDIA_BUDGET_BYTES = 3 * 1024 * 1024;

const NATIVE_BUDGET_NOTE = "27 条原生 fx 帧条新增字节尽量 ≤3 MB";

export class BakeError extends Error {}

// ---------------------------------------------------------------------------
// CLI 参数 / 路径
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = { checkout: null, out: ROOT, check: false, all: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--checkout") options.checkout = argv[++i];
    else if (arg === "--out") options.out = argv[++i];
    else if (arg === "--check") options.check = true;
    else if (arg === "--all") options.all = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new BakeError(`未知参数 ${arg}（支持 --check --all --checkout <dir> --out <worktree>）`);
  }
  if (options.checkout === undefined || options.checkout === null || options.checkout === "") {
    options.checkout = process.env.PIXELBOLT_CHECKOUT || null;
  }
  return options;
}

/** --checkout 可指向 pixelbolt 检出本身，也可指向包含 pixelbolt/ 的父目录。 */
export function resolveCheckout(outRoot, explicit) {
  const candidates = [];
  if (explicit) candidates.push(resolve(explicit));
  if (process.env.PIXELBOLT_CHECKOUT) candidates.push(resolve(process.env.PIXELBOLT_CHECKOUT));
  if (process.env.MEDIA_CHECKOUT) candidates.push(resolve(process.env.MEDIA_CHECKOUT));
  const referenceRoots = [
    join(outRoot, "work", "reference"),
    // 本仓库的共享只读检出可能放在主检出的 work/reference（worktree 与主检出同级时）。
    join(outRoot, "..", "code-fx", "work", "reference"),
  ];
  for (const reference of referenceRoots) candidates.push(reference, join(reference, PROJECT_ID));
  for (const candidate of candidates) {
    for (const dir of [candidate, join(candidate, PROJECT_ID)]) {
      if (existsSync(join(dir, CLI_ENTRY)) && existsSync(join(dir, "examples")) && existsSync(join(dir, "package.json"))) {
        return dir;
      }
    }
  }
  throw new BakeError(
    `找不到 Pixelbolt 固定版本检出（需要 ${CLI_ENTRY} + examples/）：用 --checkout <dir>、PIXELBOLT_CHECKOUT 或 MEDIA_CHECKOUT 指定，` +
      `默认查找 ${join(outRoot, "work", "reference", PROJECT_ID)}；准备命令：node tools/fetch-references.mjs --only pixelbolt --pinned`
  );
}

export function gitHead(dir) {
  const result = spawnSync("git", ["-c", `safe.directory=${dir}`, "-C", dir, "rev-parse", "HEAD"], {
    encoding: "utf8",
    timeout: 60000,
    windowsHide: true,
  });
  if (result.error || result.status !== 0) return null;
  return result.stdout.trim();
}

function sha256File(file) {
  return sha256(readFileSync(file));
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function readTextLf(file) {
  return readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}

// ---------------------------------------------------------------------------
// catalog / 固定版本检出
// ---------------------------------------------------------------------------

export function catalogProject(outRoot) {
  const catalog = readJson(join(outRoot, "catalog", "references.json"));
  const project = (catalog.projects || []).find((item) => item.id === PROJECT_ID);
  if (!project) throw new BakeError(`catalog/references.json 缺少项目 ${PROJECT_ID}`);
  return project;
}

/** catalog 里当前没有 showcase GIF、需要原生 fx 渲染的条目（kind=fx 且 sourcePath 为 examples/*.fx.json）。 */
export function nativeEffectIds(project) {
  return (project.effects || [])
    .filter((effect) => effect.kind === "fx" && typeof effect.sourcePath === "string" && effect.sourcePath.endsWith(".fx.json"))
    .map((effect) => effect.id);
}

export function gifEffectIds(project) {
  return (project.effects || [])
    .filter((effect) => effect.kind !== "fx" && typeof effect.sourcePath === "string")
    .map((effect) => effect.id);
}

function verifyCheckoutCommit(checkout, expected, label) {
  const actual = gitHead(checkout);
  if (actual && actual !== expected) {
    throw new BakeError(
      `${label}: 固定版本检出 HEAD=${actual} 与 catalog 记录 ${expected} 不一致；` +
        `请用 node tools/fetch-references.mjs --pinned 准备正确版本，或换 --checkout`
    );
  }
  if (!actual) {
    console.error(`[pixelbolt-native] WARN 无法运行 git 核对检出 HEAD（${checkout}）；按 catalog commit ${expected} 继续`);
  }
  return actual || expected;
}

// ---------------------------------------------------------------------------
// 原生 CLI 编译 + 渲染
// ---------------------------------------------------------------------------

function cliPath(checkout) {
  return join(checkout, CLI_ENTRY);
}

function runCli(checkout, args) {
  const command = [cliPath(checkout), ...args];
  try {
    const stdout = execFileSync(process.execPath, command, {
      cwd: checkout,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      timeout: 600000,
      windowsHide: true,
    });
    return JSON.parse(stdout);
  } catch (err) {
    const tail = String(err.stderr || err.stdout || err.message || "").trim().split(/\r?\n/).slice(-8).join(" | ");
    throw new BakeError(`pixelbolt CLI 失败: node ${args.join(" ")}\n${tail}`);
  }
}

function cliVersion(checkout) {
  try {
    return readJson(join(checkout, "package.json")).version || "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * 编译并渲染一条 fx recipe，返回 { asset, png }。纯只读：只写 <workdir>。
 */
export function bakeEffect(effect, { checkout, workdir, cli, version }) {
  const sourceAbs = join(checkout, effect.sourcePath);
  if (!existsSync(sourceAbs)) throw new BakeError(`${PROJECT_ID}:${effect.id}: 缺少 recipe 源文件 ${effect.sourcePath}`);
  const slug = effect.id;
  const recipeAbs = join(workdir, `${slug}.recipe.json`);
  const metadataAbs = join(workdir, `${slug}.meta.json`);
  const renderDir = join(workdir, "render", slug);

  const compile = runCli(checkout, ["compile", sourceAbs, "--out", recipeAbs, "--metadata", metadataAbs]);
  if (!compile.ok) throw new BakeError(`${PROJECT_ID}:${effect.id}: compile 失败: ${JSON.stringify(compile).slice(0, 400)}`);
  const render = runCli(checkout, ["render", recipeAbs, "--out", renderDir]);
  if (!render.ok) throw new BakeError(`${PROJECT_ID}:${effect.id}: render 失败: ${JSON.stringify(render).slice(0, 400)}`);

  const recipe = readJson(recipeAbs);
  // render 的 stdout 对带朝向变体的 recipe 会把动画合并成 "<name>-{n}" 汇报；recipe.animations 才是真实动画名。
  const animationNames = Object.keys(recipe.animations || {});
  if (!animationNames.length) throw new BakeError(`${PROJECT_ID}:${effect.id}: recipe 没有输出任何动画`);
  const animation = animationNames[0];
  const delivered = (render.check && render.check.delivered && render.check.delivered.animations) || {};
  const recipeAnimation = recipe.animations[animation];
  if (!recipeAnimation || !Array.isArray(recipeAnimation.frames) || !recipeAnimation.frames.length) {
    throw new BakeError(`${PROJECT_ID}:${effect.id}: recipe 里没有动画 ${animation} 的帧列表`);
  }
  const frameNames = recipeAnimation.frames;
  const frameByName = new Map((recipe.frames || []).map((frame) => [frame.name, frame]));
  const durations = frameNames.map((name) => {
    const frame = frameByName.get(name);
    if (!frame) throw new BakeError(`${PROJECT_ID}:${effect.id}: recipe.frames 缺少 ${name}`);
    return Number(frame.duration) || 0;
  });
  const nativeDurationMs = durations.reduce((sum, value) => sum + value, 0);
  if (!(nativeDurationMs > 0)) throw new BakeError(`${PROJECT_ID}:${effect.id}: 动画 ${animation} 的总时长为 0`);
  const nativeFrames = frameNames.length;
  const rendered = delivered[animation] || null;
  if (rendered && Number(rendered.frames) !== nativeFrames) {
    throw new BakeError(`${PROJECT_ID}:${effect.id}: render 报告 ${rendered.frames} 帧，与 recipe 的 ${nativeFrames} 帧不一致`);
  }
  if (rendered && Number(rendered.duration) > 0 && Math.abs(Number(rendered.duration) - nativeDurationMs) > 1) {
    throw new BakeError(`${PROJECT_ID}:${effect.id}: render 时长 ${rendered.duration}ms 与 recipe 合计 ${nativeDurationMs}ms 不一致`);
  }

  const decoded = frameNames.map((name) => {
    const file = join(renderDir, "frames", `${name}.png`);
    if (!existsSync(file)) throw new BakeError(`${PROJECT_ID}:${effect.id}: render 缺少帧文件 frames/${name}.png`);
    const png = decodePng(readFileSync(file));
    return { file, png };
  });
  const sourceWidth = decoded[0].png.width;
  const sourceHeight = decoded[0].png.height;
  for (const frame of decoded) {
    if (frame.png.width !== sourceWidth || frame.png.height !== sourceHeight) {
      throw new BakeError(`${PROJECT_ID}:${effect.id}: 帧尺寸不一致（${frame.png.width}×${frame.png.height} != ${sourceWidth}×${sourceHeight}）`);
    }
  }

  const size = planFrameSize(sourceWidth, sourceHeight, MAX_MEDIA_WIDTH);
  const fullFrames = decoded.map(({ png }) => {
    const scaled = scaleNearestRgba(png.rgba, sourceWidth, sourceHeight, size.width, size.height);
    return flattenToBackground(scaled);
  });
  const keep = Math.min(MAX_FRAMES, fullFrames.length);
  const frames =
    fullFrames.length > keep
      ? Array.from({ length: keep }, (_, index) => fullFrames[Math.min(fullFrames.length - 1, Math.floor((index * fullFrames.length) / keep))])
      : fullFrames;

  const { bytes, colorType } = encodeStripPng(frames, size.width, size.height);
  const fps = (frames.length * 1000) / nativeDurationMs;
  const duration = frames.length / fps;
  const loop = recipeAnimation.loop !== false;
  const scalingNote =
    size.width === sourceWidth
      ? `原生 ${sourceWidth}×${sourceHeight} 不缩放`
      : size.zoom > 1
        ? `最近邻 ${size.zoom}x 放大到 ${size.width}×${size.height}（原生 ${sourceWidth}×${sourceHeight}，上限 ${MAX_MEDIA_WIDTH}）`
        : `最近邻等比缩到 ${size.width}×${size.height}（原生 ${sourceWidth}×${sourceHeight}，上限 ${MAX_MEDIA_WIDTH}）`;

  const asset = {
    uid: `${PROJECT_ID}:${effect.id}`,
    sourceId: effect.id,
    name: effect.name,
    sourcePath: effect.sourcePath,
    sourceSha256: sha256File(sourceAbs),
    sourceKind: SOURCE_KIND,
    sourceWidth,
    sourceHeight,
    sourceFrames: nativeFrames,
    sourceDurationMs: nativeDurationMs,
    file: `${MEDIA_DIR}/${effect.id}.png`,
    width: size.width,
    height: size.height,
    frames: frames.length,
    fps,
    duration,
    loop,
    bytes: bytes.length,
    colorType,
    frameHashes: hashFramesRgb(frames),
    render: {
      kind: "pixelbolt-cli-fx",
      cli: `Pixelbolt ${version}`,
      compileCommand: `node ${CLI_ENTRY} compile ${effect.sourcePath} --out <tmp>/${effect.id}.recipe.json --metadata <tmp>/${effect.id}.meta.json`,
      renderCommand: `node ${CLI_ENTRY} render <tmp>/${effect.id}.recipe.json --out <tmp>/render/${effect.id}`,
      animation,
      animationCount: animationNames.length,
      animations: animationNames,
      canvas: [sourceWidth, sourceHeight],
      sourceFps: Number(((nativeFrames * 1000) / nativeDurationMs).toFixed(3)),
      loop,
      nativeFrames,
      frameDurationsMs: new Set(durations).size === 1 ? durations[0] : durations,
      sampling:
        fullFrames.length > keep
          ? `原生 ${nativeFrames} 帧整段均匀抽取 ${keep} 帧（>${MAX_FRAMES} 上限）；duration=原生总时长，fps=frames/duration`
          : `原生 ${nativeFrames} 帧全取（≤${MAX_FRAMES}）；duration=原生总时长，fps=frames/duration`,
      scaling: scalingNote,
      background: "#1a1220",
    },
  };
  return { asset, png: bytes };
}

// ---------------------------------------------------------------------------
// media index 合并
// ---------------------------------------------------------------------------

function deepCopy(value) {
  return JSON.parse(JSON.stringify(value));
}

function validateBaseline(baseline, project, checkout, licenseText) {
  if (!baseline || baseline.projectId !== PROJECT_ID) {
    throw new BakeError(`已提交的 ${MEDIA_INDEX} 缺失或 projectId != ${PROJECT_ID}；请先恢复该文件（GIF 49 条资产由 bake-gif-previews.py 烘焙）`);
  }
  if (!baseline.project || baseline.project.commit !== project.commit || baseline.project.repo !== project.repo) {
    throw new BakeError(`${MEDIA_INDEX} 的 project.repo/commit 与 catalog 不一致；先恢复已提交版本再重烘焙`);
  }
  if (baseline.project.licenseText !== licenseText) {
    throw new BakeError(`${MEDIA_INDEX} 的 project.licenseText 与固定检出 LICENSE 不一致；先恢复已提交版本再重烘焙`);
  }
  if (baseline.generator !== GIF_GENERATOR) {
    throw new BakeError(`${MEDIA_INDEX} 的 generator 应为 ${GIF_GENERATOR}（GIF 部分由 Python 工具烘焙）`);
  }
  if (baseline.nativeGenerator !== GENERATOR) {
    throw new BakeError(`${MEDIA_INDEX} 的 nativeGenerator 应为 ${GENERATOR}`);
  }
  const native = baseline.generation && baseline.generation.native;
  if (!native || typeof native !== "object" || native.generator !== GENERATOR) {
    throw new BakeError(`${MEDIA_INDEX} 的 generation.native 缺失或 generation.native.generator != ${GENERATOR}`);
  }
  if (!baseline.project.attribution || !baseline.project.attribution.includes(GENERATOR)) {
    throw new BakeError(`${MEDIA_INDEX} 的 project.attribution 应说明 ${GENERATOR}`);
  }
  if (!baseline.coverage || !Array.isArray(baseline.coverage.notes)) {
    throw new BakeError(`${MEDIA_INDEX} 的 coverage.notes 缺失`);
  }
}

/**
 * 合并已提交的 GIF 资产与本次原生渲染的资产，按 catalog 条目顺序产出完整 index。
 * baseline 提供 GIF 资产 + 静态说明（generation/attribution/coverage.notes）。
 */
export function composeIndex({ baseline, project, checkout, licenseText, nativeAssets }) {
  validateBaseline(baseline, project, checkout, licenseText);
  const gifAssets = new Map();
  for (const asset of baseline.assets || []) {
    if (asset.sourceKind === "gif") {
      if (gifAssets.has(asset.sourceId)) throw new BakeError(`${MEDIA_INDEX} 里 GIF 资产重复: ${asset.sourceId}`);
      gifAssets.set(asset.sourceId, asset);
    }
  }
  const expectedGifIds = gifEffectIds(project);
  const missingGif = expectedGifIds.filter((id) => !gifAssets.has(id));
  if (missingGif.length) {
    throw new BakeError(`${MEDIA_INDEX} 缺少 ${missingGif.length} 条 GIF 资产（${missingGif.slice(0, 6).join(", ")}…）；先运行 python ${GIF_GENERATOR} --checkout <refs>`);
  }

  const assets = [];
  const nativeRendered = [];
  const covered = new Set();
  for (const effect of project.effects) {
    if (nativeAssets.has(effect.id)) {
      assets.push(nativeAssets.get(effect.id));
      nativeRendered.push(effect.id);
      covered.add(effect.id);
    } else if (gifAssets.has(effect.id)) {
      assets.push(gifAssets.get(effect.id));
      covered.add(effect.id);
    }
  }
  const unmatched = project.effects.filter((effect) => !covered.has(effect.id)).map((effect) => effect.id);
  if (unmatched.length) {
    throw new BakeError(`${PROJECT_ID}: ${unmatched.length} 条 catalog 条目没有媒体来源：${unmatched.slice(0, 8).join(", ")}`);
  }
  const coverage = {
    catalogEffects: project.effects.length,
    assets: assets.length,
    unmatched: [],
    excluded: [],
    renderedFromJson: Array.isArray(baseline.coverage.renderedFromJson) ? baseline.coverage.renderedFromJson.slice() : [],
    nativeRendered,
    notes: baseline.coverage.notes.slice(),
  };
  const generation = deepCopy(baseline.generation);
  return {
    projectId: PROJECT_ID,
    project: {
      repo: project.repo,
      commit: project.commit,
      license: (project.license && project.license.spdx) || "MIT",
      licenseText,
      attribution: baseline.project.attribution,
    },
    generator: GIF_GENERATOR,
    nativeGenerator: GENERATOR,
    generation,
    coverage,
    assets,
  };
}

export function indexJsonBytes(index) {
  return Buffer.from(JSON.stringify(index, null, 1) + "\n", "utf8");
}

// ---------------------------------------------------------------------------
// --check 比对
// ---------------------------------------------------------------------------

function describeIndexDiff(committed, expected) {
  const problems = [];
  const keys = ["projectId", "project", "generator", "nativeGenerator", "generation", "coverage"];
  for (const key of keys) {
    if (JSON.stringify(committed[key]) !== JSON.stringify(expected[key])) problems.push(`DIFF ${MEDIA_INDEX} 的 ${key} 字段与重烘焙结果不一致`);
  }
  const committedAssets = new Map((committed.assets || []).map((asset) => [asset.uid, asset]));
  if (committedAssets.size !== expected.assets.length) {
    problems.push(`DIFF ${MEDIA_INDEX} assets 数量 ${committedAssets.size} != ${expected.assets.length}`);
  }
  if (JSON.stringify((committed.assets || []).map((asset) => asset.uid)) !== JSON.stringify(expected.assets.map((asset) => asset.uid))) {
    problems.push(`DIFF ${MEDIA_INDEX} assets 顺序/uid 与 catalog 顺序不一致`);
  }
  let shown = 0;
  for (const asset of expected.assets) {
    const committedAsset = committedAssets.get(asset.uid);
    if (!committedAsset) {
      if (shown++ < 8) problems.push(`DIFF ${MEDIA_INDEX} 缺少资产 ${asset.uid}`);
      continue;
    }
    if (JSON.stringify(committedAsset) !== JSON.stringify(asset)) {
      if (shown++ < 8) problems.push(`DIFF ${MEDIA_INDEX} 资产 ${asset.uid} 条目与重烘焙结果不一致`);
    }
  }
  return problems;
}

function checkProducts({ outRoot, index, nativePngs, gifAssetsFromBaseline }) {
  const problems = [];
  const indexPath = join(outRoot, MEDIA_INDEX);
  if (!existsSync(indexPath)) {
    problems.push(`MISSING ${indexPath}`);
  } else {
    const committedText = normalizeLf(readFileSync(indexPath));
    const expectedText = indexJsonBytes(index);
    if (!committedText.equals(expectedText)) {
      const committed = JSON.parse(committedText.toString("utf8"));
      problems.push(...describeIndexDiff(committed, index));
      if (!problems.length) problems.push(`DIFF ${indexPath}（重烘焙 JSON 内容不一致）`);
    }
  }
  const mediaDir = join(outRoot, MEDIA_DIR);
  const expectedNames = new Set();
  for (const asset of index.assets) {
    const file = join(outRoot, asset.file);
    expectedNames.add(asset.sourceId + ".png");
    if (!existsSync(file)) {
      problems.push(`MISSING ${file}`);
      continue;
    }
    const committedBytes = readFileSync(file);
    const baked = nativePngs.get(asset.uid);
    if (baked) {
      if (!committedBytes.equals(baked)) problems.push(`DIFF ${file}（重烘焙 PNG 字节不一致）`);
    } else {
      const baselineAsset = gifAssetsFromBaseline.get(asset.uid);
      if (baselineAsset && committedBytes.length !== baselineAsset.bytes) {
        problems.push(`DIFF ${file}（GIF 帧条字节数 ${committedBytes.length} != media index 的 ${baselineAsset.bytes}）`);
      }
    }
  }
  if (existsSync(mediaDir)) {
    for (const name of readdirSync(mediaDir).sort()) {
      if (name.endsWith(".png") && !expectedNames.has(name)) problems.push(`STALE ${join(mediaDir, name)}（JSON 里没有对应资产）`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

function formatAssetLine(asset) {
  return `  ${asset.uid.padEnd(34)} ${String(asset.frames).padStart(2)}f ${asset.width}x${asset.height} ` +
    `${formatBytes(asset.bytes).padStart(8)} colorType=${asset.colorType} ${(asset.render && asset.render.animation) || ""} ` +
    `${asset.sourcePath}`;
}

function findBaseline(outRoot) {
  const file = join(outRoot, MEDIA_INDEX);
  if (!existsSync(file)) return null;
  try {
    return readJson(file);
  } catch (err) {
    throw new BakeError(`${file} 不是合法 JSON: ${err.message}`);
  }
}

function main(argv) {
  const options = parseArgs(argv);
  if (options.help) {
    console.log("用法: node gallery/tools/bake-pixelbolt-native.mjs [--check] [--all] [--checkout <dir>] [--out <worktree>]");
    return 0;
  }
  const outRoot = resolve(options.out || ROOT);
  const project = catalogProject(outRoot);
  const checkout = resolveCheckout(outRoot, options.checkout);
  const commit = verifyCheckoutCommit(checkout, project.commit, PROJECT_ID);
  const licensePath = join(checkout, (project.license && project.license.path) || "LICENSE");
  if (!existsSync(licensePath)) throw new BakeError(`${PROJECT_ID}: 固定检出缺少 LICENSE（${licensePath}）`);
  const licenseText = readTextLf(licensePath);
  const baseline = findBaseline(outRoot);
  if (!baseline) throw new BakeError(`缺少已提交的 ${MEDIA_INDEX}；先恢复 GIF 49 条资产的 media index 再运行本工具`);

  const expectedNativeIds = nativeEffectIds(project);
  if (expectedNativeIds.length !== 27) {
    throw new BakeError(`catalog 中需要原生 fx 渲染的条目应为 27 条，实际 ${expectedNativeIds.length} 条`);
  }
  const nativeEffects = project.effects.filter((effect) => expectedNativeIds.includes(effect.id));
  const version = cliVersion(checkout);

  // 默认只补缺失条目；--all 或 --check 时全部重烘焙。
  const baselineNative = new Map(
    (baseline.assets || []).filter((asset) => asset.sourceKind === SOURCE_KIND).map((asset) => [asset.sourceId, asset])
  );
  const isMissing = (effect) => {
    const asset = baselineNative.get(effect.id);
    return !asset || !existsSync(join(outRoot, asset.file));
  };
  const toBake = options.check || options.all ? nativeEffects : nativeEffects.filter(isMissing);
  const reuse = nativeEffects.filter((effect) => !toBake.includes(effect));

  const workdir = mkdtempSync(join(tmpdir(), "pixelbolt-native-"));
  const nativeAssets = new Map();
  const nativePngs = new Map();
  try {
    for (const effect of toBake) {
      const { asset, png } = bakeEffect(effect, { checkout, workdir, cli: cliPath(checkout), version });
      nativeAssets.set(effect.id, asset);
      nativePngs.set(asset.uid, png);
      if (!options.check) console.log(formatAssetLine(asset));
    }
    for (const effect of reuse) {
      const asset = baselineNative.get(effect.id);
      if (!asset) throw new BakeError(`${PROJECT_ID}:${effect.id}: 缺少已提交的原生资产条目（用 --all 重烘焙）`);
      nativeAssets.set(effect.id, asset);
      if (!options.check) console.log(`  ${asset.uid.padEnd(34)} 跳过（已烘焙；--all 可全部重烘焙）`);
    }
    const index = composeIndex({ baseline, project, checkout, licenseText, nativeAssets });
    const nativeBytes = index.assets.filter((asset) => asset.sourceKind === SOURCE_KIND).reduce((sum, asset) => sum + asset.bytes, 0);

    if (options.check) {
      const problems = checkProducts({
        outRoot,
        index,
        nativePngs,
        gifAssetsFromBaseline: new Map((baseline.assets || []).map((asset) => [asset.uid, asset])),
      });
      if (problems.length) {
        for (const problem of problems.slice(0, 20)) console.error(`[pixelbolt-native] CHECK FAIL ${problem}`);
        console.error(`[pixelbolt-native] --check 失败：${problems.length} 处与已提交产物不一致（重跑烘焙后提交）`);
        return 1;
      }
      console.log(
        `[pixelbolt-native] --check ok：${index.assets.length} 个资产（27 条原生逐字节重烘焙 + 49 条 GIF 条目校验）与 ${outRoot} 一致` +
          ` · 原生 ${formatBytes(nativeBytes)} · 提交 ${commit}`
      );
      return 0;
    }

    // 写盘：先 PNG 再 JSON，并清掉本次 index 之外的旧 PNG。
    const mediaDir = join(outRoot, MEDIA_DIR);
    mkdirSync(mediaDir, { recursive: true });
    for (const [uid, png] of nativePngs) {
      const asset = index.assets.find((item) => item.uid === uid);
      writeFileSync(join(outRoot, asset.file), png);
    }
    const expectedNames = new Set(index.assets.map((asset) => asset.sourceId + ".png"));
    for (const name of readdirSync(mediaDir).sort()) {
      if (name.endsWith(".png") && !expectedNames.has(name)) {
        rmSync(join(mediaDir, name));
        console.log(`[pixelbolt-native] 删除多余帧条 ${MEDIA_DIR}/${name}`);
      }
    }
    const indexPath = join(outRoot, MEDIA_INDEX);
    writeFileSync(indexPath, indexJsonBytes(index));
    console.log(
      `[pixelbolt-native] 写入 ${MEDIA_INDEX}（${index.assets.length} assets / ${index.coverage.catalogEffects} catalog）` +
        ` 与 ${nativePngs.size} 张新帧条；原生 ${formatBytes(nativeBytes)} / 预算 ${formatBytes(MEDIA_BUDGET_BYTES)}（${NATIVE_BUDGET_NOTE}）`
    );
    const biggest = index.assets.reduce((best, asset) => (!best || asset.bytes > best.bytes ? asset : best), null);
    if (biggest) console.log(`[pixelbolt-native] 最大资产 ${biggest.uid} ${formatBytes(biggest.bytes)} · ${biggest.frames} 帧`);
    if (nativeBytes > MEDIA_BUDGET_BYTES) {
      console.error(`[pixelbolt-native] WARN 原生帧条合计 ${formatBytes(nativeBytes)} 超过预算 ${formatBytes(MEDIA_BUDGET_BYTES)}`);
    }
    return 0;
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    if (err instanceof BakeError) {
      console.error(`[pixelbolt-native] ERROR ${err.message}`);
      process.exitCode = 1;
    } else {
      throw err;
    }
  }
}