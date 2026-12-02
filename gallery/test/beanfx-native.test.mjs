#!/usr/bin/env node
// BeanFX 2 条原生 canvas demo 媒体（headless Chrome + docs/beanfx.js 逐帧渲染 -> 横向 PNG 帧条）自检。
//
//   node gallery/test/beanfx-native.test.mjs
//   node gallery/test/beanfx-native.test.mjs --checkout "<beanfx checkout 或其父目录>"
//   BEANFX_CHECKOUT="D:\\shared\\code-fx\\work\\reference" node gallery/test/beanfx-native.test.mjs
//   MEDIA_CHECKOUT="D:\\shared\\code-fx\\work\\reference" node gallery/test/beanfx-native.test.mjs
//   node gallery/test/beanfx-native.test.mjs --no-rebake     # 跳过 --check 重烘焙（仅结构校验）
//   CHROME_PATH="C:\\...\\chrome.exe"                        # 覆盖 Chrome 路径
//
// 覆盖：
//   1. gallery/sources/media-beanfx.json 契约：project/repo/commit/MIT 全文/署名、generator 仍为
//      bake-gif-previews.py、nativeGenerator + generation.native（docs/beanfx.js + headless Chrome 说明）、
//      coverage 5 assets = 3 GIF + 2 canvas、excluded 只剩 3 条 eval-*、nativeRendered 2；
//   2. 与 catalog/references.json 严格映射：5 条顺序一致、uid/sourceId/name/sourcePath/sourceSha256/file、
//      loop 取 catalog、nature 原生的 sourceFiles（demo JSON + _color/_light sheet + docs/beanfx.js）SHA、
//      帧数上限（meteor_rite 48 / sigil_thunder_strike 40）、fps=12、duration=frames/12、sourceDurationMs；
//   3. PNG 帧条：存在、字节数、尺寸 = frames×width × height、8-bit color type 2/3、无 tEXt/tIME、
//      逐帧 frameHashes（sha256(RGBA) 前 16 位）一致、每资产 ≥2 帧非空且 ≥2 个不同哈希、
//      帧尺寸 = planFrameSize(原生宽高, 240)（宽 ≤240）；
//   4. 固定版本 checkout：HEAD == catalog commit、每条 demo 的 sourceSha256、sourceFiles 全部 SHA、
//      docs/beanfx.js + LICENSE、checkout 未被写入；
//   5. 可重复烘焙：`node gallery/tools/bake-beanfx-native.mjs --check --checkout ...` 退出 0 且输出 "--check ok"
//      （需要本机 Chrome/Chromium；缺失时 SKIP 并说明，不伪造通过）；
//   6. 负例：临时副本里的原生 PNG 字节漂移 / 原生 asset JSON 漂移必须被 --check 拦截（需要 Chrome）。
//
// 证据写到 work/tmp/beanfx-native/（已 gitignore）：beanfx-native-test.json / .log / report.md。
// 失败（任一断言不通过 / --check 不可复现 / 负例未被拦截）退出码 1；缺少固定版本 checkout 或 Chrome 时
// SKIP 对应用例（结构校验仍执行，不伪造通过）。

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  decodePng,
  extractFrameRgba,
  formatBytes,
  parsePngHeader,
  planFrameSize,
  sha256,
} from "../tools/native-media-strip.mjs";
import {
  DEMO_MAX_FRAMES,
  FPS,
  GENERATOR,
  GIF_GENERATOR,
  MAX_MEDIA_WIDTH,
  MEDIA_INDEX,
  PROJECT_ID,
  SOURCE_KIND,
  BakeError,
  findChrome,
  gitHead,
  nativeEffectIds,
  resolveCheckout,
} from "../tools/bake-beanfx-native.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const BAKER = join(ROOT, GENERATOR);
const CATALOG_PATH = join(ROOT, "catalog", "references.json");
const INDEX_PATH = join(ROOT, MEDIA_INDEX);
const MEDIA_ROOT = join(ROOT, "gallery", "media", PROJECT_ID);
const EVIDENCE_DIR = join(ROOT, "work", "tmp", "beanfx-native");
const TMP_OUT = join(EVIDENCE_DIR, "tmp-check");
const ALLOWED_PNG_CHUNKS = new Set(["IHDR", "PLTE", "IDAT", "IEND"]);
const NATIVE_BUDGET_BYTES = 2 * 1024 * 1024;

class AssertionError extends Error {}
const assert = (cond, message) => {
  if (!cond) throw new AssertionError(message);
};
const assertEqual = (actual, expected, message) => {
  if (actual !== expected) throw new AssertionError(`${message}（实际 ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}）`);
};
const assertDeepEqual = (actual, expected, message) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new AssertionError(`${message}\n  实际 ${a}\n  期望 ${b}`);
};
const sha16 = (buf) => sha256(buf).slice(0, 16);
const readText = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");

const evidence = { generator: "gallery/test/beanfx-native.test.mjs", root: ROOT, checkout: null, chrome: null, results: [], summary: {}, rebake: null, negatives: [] };
const logLines = [];
const log = (line) => {
  console.log(line);
  logLines.push(line);
};
let failed = 0;
async function run(name, fn) {
  const started = performance.now();
  try {
    const detail = await fn();
    const ms = Math.round(performance.now() - started);
    evidence.results.push({ name, ok: true, detail: detail || null, ms });
    log(`PASS ${name}${detail ? `  — ${detail}` : ""}`);
  } catch (err) {
    failed++;
    const message = String((err && err.message) || err);
    const ms = Math.round(performance.now() - started);
    evidence.results.push({ name, ok: false, error: message, ms });
    log(`FAIL ${name}\n     ${message.split("\n").join("\n     ")}`);
  }
}

function cliValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const NO_REBAKE = process.argv.includes("--no-rebake");
const EXPLICIT_CHECKOUT = cliValue("--checkout") || process.env.BEANFX_CHECKOUT || process.env.MEDIA_CHECKOUT || null;

// ---- 载入 catalog / media index -------------------------------------------

const catalog = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));
const catalogProject = (catalog.projects || []).find((project) => project.id === PROJECT_ID);
assert(catalogProject, `catalog/references.json 缺少项目 ${PROJECT_ID}`);
assert(existsSync(INDEX_PATH), `缺少 ${MEDIA_INDEX}（先运行 node ${GENERATOR}）`);
const indexText = readFileSync(INDEX_PATH, "utf8");
const index = JSON.parse(indexText);
const assets = Array.isArray(index.assets) ? index.assets : [];
const assetBySourceId = new Map(assets.map((asset) => [asset.sourceId, asset]));
const expectedNativeIds = nativeEffectIds(catalogProject);

let checkout = null;
let checkoutError = null;
try {
  checkout = resolveCheckout(ROOT, EXPLICIT_CHECKOUT);
  evidence.checkout = checkout;
} catch (err) {
  checkoutError = err instanceof BakeError ? err.message : String((err && err.message) || err);
  evidence.checkout = null;
}
const chrome = findChrome();
evidence.chrome = chrome;

// ---- 1. media index 契约 ---------------------------------------------------

await run("media index 契约：project / 许可 / 署名 / generator / generation.native / coverage", () => {
  assertEqual(index.projectId, PROJECT_ID, "projectId");
  assertEqual(index.project.repo, catalogProject.repo, "project.repo 与 catalog 一致");
  assertEqual(index.project.commit, catalogProject.commit, "project.commit 与 catalog 固定版本一致");
  assert(/^[0-9a-f]{40}$/.test(index.project.commit), "commit 应为 40 位 SHA");
  assertEqual(index.project.license, "MIT", "license");
  assert(index.project.licenseText.includes("MIT License"), "licenseText 缺 MIT License 标题");
  assert(index.project.licenseText.includes("Permission is hereby granted"), "licenseText 缺授权原文");
  assert(index.project.attribution.includes(catalogProject.repo), "attribution 应含仓库地址");
  assert(index.project.attribution.includes(GENERATOR), `attribution 应含 ${GENERATOR}`);
  assert(index.project.attribution.includes("MIT"), "attribution 应说明 MIT 许可");
  assertEqual(index.generator, GIF_GENERATOR, "generator 仍是 Pillow GIF 烘焙脚本");
  assertEqual(index.nativeGenerator, GENERATOR, "nativeGenerator");
  const native = index.generation && index.generation.native;
  assert(native && typeof native === "object", "generation.native 缺失");
  assertEqual(native.generator, GENERATOR, "generation.native.generator");
  assert(String(native.commands || "").includes("headless Chrome"), "generation.native.commands 应说明 headless Chrome");
  assert(String(native.runtime || "").includes("docs/beanfx.js"), "generation.native.runtime 应说明 docs/beanfx.js");
  assert(String(native.sampling || "").includes("1/12"), "generation.native.sampling 应说明 dt=1/12 s");
  assert(String(native.scaling || "").includes("最近邻"), "generation.native.scaling 应说明缩放");
  assertEqual(index.generation.fps, FPS, "generation.fps（GIF 部分）");
  assertEqual(index.generation.maxFrames, 48, "generation.maxFrames（GIF 部分）");
  assertEqual(index.generation.maxWidth, 240, "generation.maxWidth（GIF 部分）");
  assert(!indexText.includes("\r"), "media index 不应含 CRLF");
  assert(indexText.endsWith("\n"), "media index 应以 LF 结尾");
  assertEqual(indexText, JSON.stringify(index, null, 1) + "\n", "media index 应为 1 空格缩进 + 结尾 LF 的确定性 JSON");
  const coverage = index.coverage || {};
  assertEqual(coverage.catalogEffects, catalogProject.effects.length, "coverage.catalogEffects");
  assertEqual(catalogProject.effects.length, 8, "catalog 应有 8 条 BeanFX 条目");
  assertEqual(coverage.assets, assets.length, "coverage.assets");
  assertEqual(assets.length, 5, "assets 应为 5 条（3 GIF + 2 canvas）");
  assertDeepEqual(coverage.unmatched || [], [], "coverage.unmatched 应为 0");
  const excluded = (coverage.excluded || []).map((item) => item.id);
  assertDeepEqual(excluded, ["eval-hit-spark", "eval-ice-sword-slash", "eval-torch-loop"], "coverage.excluded 应只剩 3 条 eval-*");
  for (const item of coverage.excluded || []) assert(typeof item.reason === "string" && item.reason.length > 0, `${item.id}: excluded 应给出原因`);
  assertDeepEqual(coverage.nativeRendered || [], expectedNativeIds, "coverage.nativeRendered 应为 meteor_rite + sigil_thunder_strike");
  assertDeepEqual(expectedNativeIds, ["meteor_rite", "sigil_thunder_strike"], "nativeEffectIds");
  assertDeepEqual(
    assets.filter((asset) => asset.sourceKind === "gif").map((asset) => asset.sourceId),
    catalogProject.effects.filter((effect) => effect.sourcePath.startsWith("docs/media/")).map((effect) => effect.id),
    "3 条 GIF 资产顺序应与 catalog 一致"
  );
  return `5 assets（3 GIF + 2 canvas）· excluded 3 条 eval-* · commit ${index.project.commit.slice(0, 12)} · 确定性 JSON`;
});

// ---- 2. catalog 映射与字段 -------------------------------------------------

await run("catalog 映射：2 条 canvas demo 字段/sourceFiles/帧数上限/时间轴/loop", () => {
  const problems = [];
  assertDeepEqual(
    assets.map((asset) => asset.uid),
    catalogProject.effects.filter((effect) => !effect.sourcePath.startsWith("plugins/")).map((effect) => `${PROJECT_ID}:${effect.id}`),
    "asset 顺序应为 catalog 顺序（排除 index-only eval-*）"
  );
  for (const effect of catalogProject.effects) {
    if (effect.sourcePath.startsWith("plugins/")) continue;
    const asset = assetBySourceId.get(effect.id);
    if (!asset) { problems.push(`${effect.id}: 缺少媒体资产`); continue; }
    const isNative = effect.sourcePath.startsWith("docs/demo/");
    if (isNative) {
      if (asset.sourceKind !== SOURCE_KIND) problems.push(`${effect.id}: sourceKind 应为 ${SOURCE_KIND}`);
      assertEqual(asset.sourcePath, effect.sourcePath, `${effect.id}: sourcePath 取自 catalog`);
      if (!/^[0-9a-f]{64}$/.test(asset.sourceSha256 || "")) problems.push(`${effect.id}: sourceSha256 非法`);
      if (!(asset.sourceFrames >= 2)) problems.push(`${effect.id}: sourceFrames 非法`);
      if (!(asset.sourceDurationMs > 0)) problems.push(`${effect.id}: sourceDurationMs 非法`);
      const cap = DEMO_MAX_FRAMES[effect.id];
      if (!cap) problems.push(`${effect.id}: 缺少每资产帧上限定义`);
      else if (asset.frames > cap) problems.push(`${effect.id}: frames ${asset.frames} 超过上限 ${cap}`);
      if (asset.fps !== FPS) problems.push(`${effect.id}: fps 应为 ${FPS}`);
      if (Math.abs(asset.duration - asset.frames / FPS) > 1e-12) problems.push(`${effect.id}: duration 应等于 frames/${FPS}`);
      if (asset.render && asset.render.maxFrames !== cap) problems.push(`${effect.id}: render.maxFrames`);
      if (asset.render && asset.render.collectedFrames < asset.frames) problems.push(`${effect.id}: render.collectedFrames < frames`);
      if (asset.render && !String(asset.render.method || "").includes("headless Chrome")) problems.push(`${effect.id}: render.method 应说明 headless Chrome`);
      if (!asset.render || !asset.render.canvas) problems.push(`${effect.id}: 缺少 render.canvas`);
      if (asset.render && asset.render.canvas[0] !== 320 && effect.id === "meteor_rite") problems.push("meteor_rite: 原生画布应为 320×200");
      const files = asset.sourceFiles || [];
      const required = [effect.sourcePath, effect.sourcePath.replace(/\.json$/, "_color.png"), effect.sourcePath.replace(/\.json$/, "_light.png"), "docs/beanfx.js"];
      assertDeepEqual(files.map((file) => file.path), required, `${effect.id}: sourceFiles 应为 demo JSON + color/light sheet + docs/beanfx.js`);
      for (const file of files) {
        if (!/^[0-9a-f]{64}$/.test(file.sha256 || "")) problems.push(`${effect.id}: ${file.path} 的 sha256 非法`);
        if (!(file.bytes > 0)) problems.push(`${effect.id}: ${file.path} 的 bytes 非法`);
      }
    } else if (asset.sourceKind !== "gif") {
      problems.push(`${effect.id}: 既有 GIF 条目的 sourceKind 不应被改动`);
    }
    assertEqual(asset.uid, `${PROJECT_ID}:${asset.sourceId}`, `${effect.id}: uid 规则`);
    assertEqual(asset.name, effect.name, `${effect.id}: name 取自 catalog`);
    assertEqual(asset.file, `gallery/media/${PROJECT_ID}/${effect.id}.png`, `${effect.id}: file 应为 repo 相对路径`);
    assertEqual(asset.loop, typeof effect.loop === "boolean" ? effect.loop : true, `${effect.id}: loop 取 catalog（无则 true）`);
  }
  if (problems.length) throw new AssertionError(problems.slice(0, 10).join("\n"));
  evidence.summary.native = assets
    .filter((asset) => asset.sourceKind === SOURCE_KIND)
    .map((asset) => ({
      uid: asset.uid,
      sourcePath: asset.sourcePath,
      sourceSha256: asset.sourceSha256,
      sourceFiles: asset.sourceFiles,
      sourceWidth: asset.sourceWidth,
      sourceHeight: asset.sourceHeight,
      sourceDurationMs: asset.sourceDurationMs,
      collectedFrames: asset.render.collectedFrames,
      frames: asset.frames,
      width: asset.width,
      height: asset.height,
      fps: asset.fps,
      duration: asset.duration,
      loop: asset.loop,
      bytes: asset.bytes,
      colorType: asset.colorType,
    }));
  return `2 条 canvas demo → canvas2d-render，sourceFiles/SHA/帧数上限/loop 齐全`;
});

// ---- 3. PNG 帧条结构 / 逐帧哈希 / 非空 / 缩放 ------------------------------

/** 帧内至少两种不同 RGB 颜色即非空（与 bake-gif-previews.py 的 strip 口径一致）。 */
function frameIsUniformRgb(frame) {
  const r = frame[0];
  const g = frame[1];
  const b = frame[2];
  for (let i = 4; i < frame.length; i += 4) {
    if (frame[i] !== r || frame[i + 1] !== g || frame[i + 2] !== b) return false;
  }
  return true;
}

await run("PNG 帧条：尺寸 / colorType / chunk / 逐帧 frameHashes / 非空 / 缩放", () => {
  const problems = [];
  let nativeBytes = 0;
  let nativeFrames = 0;
  const dirFiles = readdirSync(MEDIA_ROOT).filter((name) => name.endsWith(".png")).sort();
  assertDeepEqual(dirFiles, assets.map((asset) => `${asset.sourceId}.png`).sort(), "media 目录 PNG 应与 index 资产一一对应（无多余/缺失）");
  for (const asset of assets) {
    const file = join(ROOT, asset.file);
    if (!existsSync(file)) { problems.push(`${asset.uid}: 文件缺失 ${asset.file}`); continue; }
    const size = statSync(file).size;
    if (size !== asset.bytes) problems.push(`${asset.uid}: bytes ${asset.bytes} != 实际 ${size}`);
    if (asset.colorType !== 2 && asset.colorType !== 3) problems.push(`${asset.uid}: colorType 应为 2/3，实际 ${asset.colorType}`);
    if (!Number.isInteger(asset.frames) || asset.frames < 2) { problems.push(`${asset.uid}: frames 非法`); continue; }
    if (asset.width <= 0 || asset.height <= 0) problems.push(`${asset.uid}: 帧尺寸非法`);
    if (asset.width > MAX_MEDIA_WIDTH) problems.push(`${asset.uid}: width ${asset.width} 超过 ${MAX_MEDIA_WIDTH}`);
    const header = parsePngHeader(readFileSync(file));
    if (!header) { problems.push(`${asset.uid}: 不是 PNG`); continue; }
    if (header.width !== asset.frames * asset.width || header.height !== asset.height) {
      problems.push(`${asset.uid}: PNG ${header.width}×${header.height} != frames×width × height`);
    }
    if (header.colorType !== asset.colorType) problems.push(`${asset.uid}: PNG colorType ${header.colorType} != JSON ${asset.colorType}`);
    if (header.bitDepth !== 8) problems.push(`${asset.uid}: PNG bitDepth 应为 8`);
    const badChunks = header.chunkTypes.filter((type) => !ALLOWED_PNG_CHUNKS.has(type));
    if (badChunks.length) problems.push(`${asset.uid}: PNG 含不允许 chunk ${badChunks.join(",")}`);
    let png;
    try {
      png = decodePng(readFileSync(file));
    } catch (err) {
      problems.push(`${asset.uid}: PNG 解码失败 ${String((err && err.message) || err)}`);
      continue;
    }
    const frames = extractFrameRgba(png, asset.width, asset.height, asset.frames);
    const hashes = frames.map(sha16);
    if (!Array.isArray(asset.frameHashes) || asset.frameHashes.length !== asset.frames) {
      problems.push(`${asset.uid}: frameHashes 数量 != frames`);
    } else if (hashes.join(",") !== asset.frameHashes.join(",")) {
      problems.push(`${asset.uid}: frameHashes 与 PNG 解码内容不一致`);
    }
    let nonEmpty = 0;
    for (const frame of frames) if (!frameIsUniformRgb(frame)) nonEmpty += 1;
    const unique = new Set(hashes).size;
    if (nonEmpty < 2) problems.push(`${asset.uid}: 非空帧仅 ${nonEmpty}/${asset.frames}`);
    if (unique < 2) problems.push(`${asset.uid}: 只有 ${unique} 个不同帧哈希`);
    if (asset.sourceKind === SOURCE_KIND) {
      const expected = planFrameSize(asset.sourceWidth, asset.sourceHeight, MAX_MEDIA_WIDTH);
      if (expected.width !== asset.width || expected.height !== asset.height) {
        problems.push(`${asset.uid}: 缩放尺寸 ${asset.width}×${asset.height} != planFrameSize ${expected.width}×${expected.height}`);
      }
      nativeBytes += size;
      nativeFrames += asset.frames;
    }
  }
  if (problems.length) throw new AssertionError(problems.slice(0, 10).join("\n"));
  assert(nativeBytes <= NATIVE_BUDGET_BYTES, `2 条原生帧条 ${formatBytes(nativeBytes)} 超过预算 ${formatBytes(NATIVE_BUDGET_BYTES)}`);
  evidence.summary.nativeBytes = nativeBytes;
  evidence.summary.nativeFrames = nativeFrames;
  return `5 个 PNG · 原生 ${nativeFrames} 帧 ${formatBytes(nativeBytes)} · 逐帧哈希/非空/缩放一致`;
});

// ---- 4. 固定版本 checkout：HEAD / 源 SHA / 许可 / 只读 ----------------------

await run("固定版本 checkout：HEAD / demo JSON + sourceFiles SHA256 / LICENSE / 只读", () => {
  if (!checkout) return `SKIP（未提供 BeanFX 固定版本 checkout：${checkoutError || "--checkout / BEANFX_CHECKOUT / MEDIA_CHECKOUT"}）`;
  const problems = [];
  const head = gitHead(checkout);
  if (head && head !== index.project.commit) problems.push(`checkout HEAD ${head} != ${index.project.commit}`);
  if (!existsSync(join(checkout, "docs", "beanfx.js"))) problems.push("checkout 缺少 docs/beanfx.js（官方播放运行时）");
  const licensePath = (catalogProject.license && catalogProject.license.path) || "LICENSE";
  if (existsSync(join(checkout, licensePath))) {
    if (readText(join(checkout, licensePath)) !== index.project.licenseText) problems.push("licenseText 与 checkout LICENSE 全文不一致");
  } else {
    problems.push(`checkout 缺少 ${licensePath}`);
  }
  for (const asset of assets.filter((item) => item.sourceKind === SOURCE_KIND)) {
    const demo = join(checkout, asset.sourcePath);
    if (!existsSync(demo)) { problems.push(`${asset.uid}: demo JSON 缺失 ${asset.sourcePath}`); continue; }
    if (sha256(readFileSync(demo)) !== asset.sourceSha256) problems.push(`${asset.uid}: sourceSha256 与 checkout 的 demo JSON 不一致`);
    for (const entry of asset.sourceFiles || []) {
      const abs = join(checkout, entry.path);
      if (!existsSync(abs)) { problems.push(`${asset.uid}: 缺少 ${entry.path}`); continue; }
      if (sha256(readFileSync(abs)) !== entry.sha256) problems.push(`${asset.uid}: ${entry.path} 的 sha256 与 checkout 不一致`);
      if (statSync(abs).size !== entry.bytes) problems.push(`${asset.uid}: ${entry.path} 的 bytes 与 checkout 不一致`);
    }
  }
  const dirty = spawnSync("git", ["-c", `safe.directory=${checkout}`, "-C", checkout, "status", "--porcelain"], {
    encoding: "utf8",
    timeout: 60000,
  });
  if (dirty.status === 0 && dirty.stdout.trim()) problems.push(`checkout git 工作区不干净（只读约定被破坏）：${dirty.stdout.trim().split("\n").slice(0, 3).join(" | ")}`);
  if (problems.length) throw new AssertionError(problems.slice(0, 10).join("\n"));
  return `HEAD ${index.project.commit.slice(0, 12)} · 2 条 demo + 8 个 sourceFiles SHA 一致 · 检出未写入`;
});

// ---- 5. 可重复烘焙：--check 逐字节一致（需要 Chrome） ----------------------

function runChecker({ out, checkoutDir, timeout = 900000 }) {
  return spawnSync(process.execPath, [BAKER, "--check", "--checkout", checkoutDir, "--out", out], {
    cwd: ROOT,
    encoding: "utf8",
    timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
}

await run("bake-beanfx-native.mjs --check：重烘焙与已提交产物逐字节一致", () => {
  if (!checkout) return `SKIP（未提供 BeanFX 固定版本 checkout）`;
  if (!chrome) return "SKIP（未找到 Chrome/Chromium：设置 CHROME_PATH；BeanFX 原生帧必须在 headless Chrome 里烘焙）";
  if (NO_REBAKE) return "SKIP（--no-rebake）";
  const result = runChecker({ out: ROOT, checkoutDir: checkout });
  const output = `${result.stdout || ""}\n${result.stderr || ""}`;
  if (result.error) throw new AssertionError(`无法运行烘焙工具：${result.error.message}`);
  if (result.status !== 0) throw new AssertionError(`--check 退出码 ${result.status}\n${output.split("\n").slice(-14).join("\n")}`);
  if (!output.includes("--check ok")) throw new AssertionError(`--check 未报告成功：\n${output.split("\n").slice(-14).join("\n")}`);
  const okLine = output.split("\n").filter((line) => line.includes("--check ok")).pop().trim();
  evidence.rebake = { command: `node ${GENERATOR} --check --checkout <checkout> --out <repo>`, exitCode: result.status, okLine };
  return okLine;
});

// ---- 6. 负例：临时副本漂移必须被拦截（需要 Chrome） -----------------------

function resetTmp() {
  rmSync(TMP_OUT, { recursive: true, force: true });
  mkdirSync(join(TMP_OUT, "gallery", "media", PROJECT_ID), { recursive: true });
  mkdirSync(join(TMP_OUT, "gallery", "sources"), { recursive: true });
  mkdirSync(join(TMP_OUT, "catalog"), { recursive: true });
  copyFileSync(CATALOG_PATH, join(TMP_OUT, "catalog", "references.json"));
  for (const name of readdirSync(MEDIA_ROOT).filter((item) => item.endsWith(".png"))) {
    copyFileSync(join(MEDIA_ROOT, name), join(TMP_OUT, "gallery", "media", PROJECT_ID, name));
  }
  copyFileSync(INDEX_PATH, join(TMP_OUT, "gallery", "sources", `media-${PROJECT_ID}.json`));
}

await run("负例：原生 PNG 字节漂移 / 原生 asset JSON 漂移必须被 --check 拦截", () => {
  if (!checkout) return "SKIP（未提供 BeanFX 固定版本 checkout）";
  if (!chrome) return "SKIP（未找到 Chrome/Chromium）";
  if (NO_REBAKE) return "SKIP（--no-rebake）";
  const problems = [];
  const record = (name, result, needle) => {
    const output = `${result.stdout || ""}\n${result.stderr || ""}`;
    evidence.negatives.push({ name, exitCode: result.status, matched: output.includes(needle) });
    if (result.error) { problems.push(`${name}: 无法运行 --check：${result.error.message}`); return; }
    if (result.status === 0) problems.push(`${name}: --check 未拦截漂移（退出 0）`);
    if (!output.includes(needle)) problems.push(`${name}: 输出未包含 ${needle}`);
  };

  resetTmp();
  {
    const baseline = runChecker({ out: TMP_OUT, checkoutDir: checkout, timeout: 900000 });
    const output = `${baseline.stdout || ""}\n${baseline.stderr || ""}`;
    evidence.negatives.push({ name: "基线（临时副本）", exitCode: baseline.status, matched: output.includes("--check ok") });
    if (baseline.error) problems.push(`基线: 无法运行 --check：${baseline.error.message}`);
    else if (baseline.status !== 0) problems.push(`基线: 期望 --check 退出 0，实际 ${baseline.status}\n${output.split("\n").slice(-10).join("\n")}`);
    else if (!output.includes("--check ok")) problems.push("基线: 输出未包含 --check ok");
  }

  resetTmp();
  {
    const asset = assets.find((item) => item.sourceKind === SOURCE_KIND);
    const file = join(TMP_OUT, "gallery", "media", PROJECT_ID, `${asset.sourceId}.png`);
    const bytes = readFileSync(file);
    bytes[bytes.length - 1] ^= 0xff;
    writeFileSync(file, bytes);
  }
  record("原生 PNG 字节漂移", runChecker({ out: TMP_OUT, checkoutDir: checkout, timeout: 900000 }), "DIFF");

  resetTmp();
  {
    const indexPath = join(TMP_OUT, "gallery", "sources", `media-${PROJECT_ID}.json`);
    const drifted = JSON.parse(readFileSync(indexPath, "utf8"));
    const native = drifted.assets.find((item) => item.sourceKind === SOURCE_KIND);
    native.render.maxFrames = Number(native.render.maxFrames) + 1;
    writeFileSync(indexPath, JSON.stringify(drifted, null, 1) + "\n");
  }
  record("原生 asset JSON 漂移", runChecker({ out: TMP_OUT, checkoutDir: checkout, timeout: 900000 }), `media-${PROJECT_ID}.json`);

  rmSync(TMP_OUT, { recursive: true, force: true });
  if (problems.length) throw new AssertionError(problems.join("\n"));
  return "基线通过；原生 PNG 字节 / asset JSON 两类漂移全部被拦截";
});

// ---- 证据与汇总 -----------------------------------------------------------

function writeEvidence() {
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  writeFileSync(
    join(EVIDENCE_DIR, "beanfx-native-test.json"),
    JSON.stringify(
      { ok: failed === 0, failed, checkout: evidence.checkout, chrome: evidence.chrome, rebake: evidence.rebake, summary: evidence.summary, results: evidence.results, negatives: evidence.negatives },
      null,
      1
    ) + "\n"
  );
  writeFileSync(join(EVIDENCE_DIR, "beanfx-native-test.log"), logLines.join("\n") + "\n");
  const lines = [];
  lines.push("# BeanFX 2 条原生 canvas demo 帧条自检报告", "");
  lines.push(`由 \`node gallery/test/beanfx-native.test.mjs\` 生成（证据目录 \`${relative(ROOT, EVIDENCE_DIR).replace(/\\/g, "/")}/\`，已 gitignore）。`, "");
  lines.push(`- checkout：${evidence.checkout || "SKIP（未提供）"}`);
  lines.push(`- Chrome：${evidence.chrome || "SKIP（未找到）"}`);
  lines.push(`- 2 条原生帧条：${formatBytes(evidence.summary.nativeBytes || 0)} / ${evidence.summary.nativeFrames || 0} 帧（预算 ${formatBytes(NATIVE_BUDGET_BYTES)}）`);
  lines.push(`- 可重复烘焙：${evidence.rebake ? evidence.rebake.okLine : "SKIP"}`);
  lines.push("");
  lines.push("| sourceId | sourcePath | 采集帧 → 帧条帧 | 帧尺寸 | sourceDurationMs | bytes |");
  lines.push("|---|---|---|---|---|---|");
  for (const row of evidence.summary.native || []) {
    lines.push(
      `| ${row.uid.split(":")[1]} | ${row.sourcePath} | ${row.collectedFrames} → ${row.frames} | ${row.width}×${row.height} | ${row.sourceDurationMs} | ${formatBytes(row.bytes)} |`
    );
  }
  lines.push("");
  lines.push("## 用例结果", "");
  for (const result of evidence.results) {
    lines.push(`- ${result.ok ? "PASS" : "FAIL"} ${result.name}${result.detail ? ` — ${result.detail}` : ""}${result.error ? ` — ${result.error.replace(/\n/g, " ")}` : ""}`);
  }
  lines.push("");
  writeFileSync(join(EVIDENCE_DIR, "report.md"), lines.join("\n"));
}

try {
  writeEvidence();
} catch (err) {
  console.error(`[beanfx-native.test] 写证据失败：${String((err && err.message) || err)}`);
}

console.log("");
console.log("=== BeanFX 原生 canvas demo 媒体 ===");
console.log(`  2 条 canvas2d-render · ${evidence.summary.nativeFrames || 0} 帧 · ${formatBytes(evidence.summary.nativeBytes || 0)} · 预算 ${formatBytes(NATIVE_BUDGET_BYTES)}`);
for (const row of evidence.summary.native || []) {
  console.log(`    ${row.uid.split(":")[1].padEnd(22)} ${String(row.frames).padStart(2)}f ${row.width}x${row.height} ${formatBytes(row.bytes).padStart(8)} 采集 ${row.collectedFrames} 帧`);
}
console.log(`  证据：${relative(ROOT, EVIDENCE_DIR).replace(/\\/g, "/")}/report.md + beanfx-native-test.json + beanfx-native-test.log`);
console.log("");
if (failed) {
  console.error(`[beanfx-native.test] 失败：${failed} 个用例未通过（详见上面的 FAIL）`);
  process.exit(1);
}
console.log(`[beanfx-native.test] 通过：${evidence.results.length} 个用例全部通过`);