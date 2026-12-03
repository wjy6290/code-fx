#!/usr/bin/env node
// three.js 46 条候选的画廊离线动画媒体/blocked 覆盖测试。
//
//   node gallery/test/three-media.test.mjs
//   node gallery/test/three-media.test.mjs --checkout "<共享 refs 父目录或 three 目录>"
//   THREE_CHECKOUT="D:\\shared\\code-fx\\work\\reference" node gallery/test/three-media.test.mjs
//
// 覆盖的断言：
//   1. catalog/references.json#three 的 46 条 effect 与工件一一对应：每条恰好是 media 或 blocked，
//      无遗漏/重复/多余 UID；
//   2. media 条目：project repo/commit/license/licenseText、MIT 署名；PNG 结构（帧条宽 = frames×192、高 108、
//      8-bit、colorType 2/3、只含 IHDR/PLTE/IDAT/IEND）、文件字节数与 index 一致；逐帧 sha256 与 frameHashes 一致；
//      ≥2 帧非空（内容占比 ≥ NONEMPTY_MIN_CONTENT_RATIO）且 ≥2 个不同画面；frames ≤48、fps 8–15、
//      duration = frames/fps、loop=true、帧宽 ≤200；generation 记录 exampleUrl/视口/采样参数；
//   3. blocked 条目：outcome=blocked、reason 是具体的实际加载结果（含禁止的笼统措辞检查）、
//      checkedInputs 非空且字段合法（至少一个真实存在的输入）、previewUrl 为官方 examples 链接、observed 非空；
//   4. 全部 46 条帧条总字节 ≤10 MB 预算；
//   5. spawn `node gallery/tools/bake-three-media.mjs --check` 只读校验退出码 0 且输出 "check ok"；
//   6. 指定 --checkout / THREE_CHECKOUT 时做深度校验：sourceSha256 与固定版本 examples/*.html 一致、
//      blocked checkedInputs 的 bytes/sha256 与检出文件一致、index licenseText 与 LICENSE 全文一致。
//
// 失败 exit 1（每项失败都打印可复现的修复命令）。不跑浏览器：--check 自身是纯 Node 的只读校验。

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  BAKER_CMD,
  BAKER_REL,
  BUDGET_BYTES,
  CATALOG_REL,
  CHECKOUT_ENV,
  COVERAGE_FILE,
  EXAMPLES,
  HEIGHT,
  INDEX_FILE,
  MEDIA_DIR,
  MAX_FRAMES,
  NONEMPTY_MIN_CONTENT_RATIO,
  PINNED_COMMIT,
  PROJECT_ID,
  REPO,
  WIDTH,
  analyzeFrameRgb,
  verifyCheckout,
} from "../tools/bake-three-media.mjs";
import { decodePng, extractFrameRgba, parsePngHeader, sha256 } from "../tools/native-media-strip.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const EVIDENCE_DIR = join(ROOT, "work", "tmp", "three-media-test");

// ---- 迷你断言与用例框架 ----------------------------------------------------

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

const results = [];
let failed = 0;
async function run(name, fn) {
  const started = performance.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail, ms: Math.round(performance.now() - started) });
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
  } catch (err) {
    failed++;
    const message = String((err && err.message) || err);
    results.push({ name, ok: false, error: message, ms: Math.round(performance.now() - started) });
    console.error(`FAIL ${name}\n     ${message.split("\n").join("\n     ")}`);
  }
}

function parseCheckoutArg(argv) {
  let checkoutDir;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--checkout" || argv[i] === "--checkout-dir") {
      checkoutDir = argv[++i];
      assert(checkoutDir && !checkoutDir.startsWith("--"), "--checkout 需要一个目录参数");
    } else if (argv[i] === "--help" || argv[i] === "-h") {
      console.log(`用法：node gallery/test/three-media.test.mjs [--checkout <共享 refs 父目录或 three 目录>]`);
      process.exit(0);
    } else {
      assertEqual(argv[i], "--checkout", `未知参数：${argv[i]}（可用：--checkout <dir>）`);
    }
  }
  return checkoutDir;
}

/** 不透明 RGB 帧（由 PNG 解码出的 RGBA 去掉 alpha）。 */
function rgbaToRgb(rgba) {
  const rgb = Buffer.alloc((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i];
    rgb[j + 1] = rgba[i + 1];
    rgb[j + 2] = rgba[i + 2];
  }
  return rgb;
}

const hashFrameRgba = (rgba) => createHash("sha256").update(rgba).digest("hex").slice(0, 16);

// ---- 产物加载（失败直接给修复命令） ---------------------------------------

const checkoutArg = parseCheckoutArg(process.argv.slice(2));
mkdirSync(EVIDENCE_DIR, { recursive: true });

const indexPath = join(ROOT, INDEX_FILE);
const coveragePath = join(ROOT, COVERAGE_FILE);
let index;
let coverage;
let catalog;
try {
  assert(existsSync(indexPath), `缺少 ${INDEX_FILE}；先运行 ${BAKER_CMD} --checkout <共享 refs 目录>`);
  assert(existsSync(coveragePath), `缺少 ${COVERAGE_FILE}；先运行 ${BAKER_CMD} --checkout <共享 refs 目录>`);
  index = JSON.parse(readFileSync(indexPath, "utf8"));
  coverage = JSON.parse(readFileSync(coveragePath, "utf8"));
  catalog = JSON.parse(readFileSync(join(ROOT, CATALOG_REL), "utf8"));
} catch (err) {
  console.error(`[three.test] 失败：${String((err && err.message) || err)}`);
  console.error(`\n[three.test] 需要已烘焙产物。准备：\n  ${BAKER_CMD} --checkout "<共享 refs 父目录>"\n`);
  process.exit(1);
}

const catalogProject = (catalog.projects || []).find((project) => project.id === PROJECT_ID);
const catalogEffects = (catalogProject && catalogProject.effects) || [];
const catalogById = new Map(catalogEffects.map((effect) => [effect.id, effect]));
const catalogUids = new Set(catalogEffects.map((effect) => `${PROJECT_ID}:${effect.id}`));
const assets = Array.isArray(index.assets) ? index.assets : [];
const blockedEntries = Array.isArray(coverage.entries) ? coverage.entries : [];
const assetByUid = new Map(assets.map((asset) => [asset.uid, asset]));
const blockedByUid = new Map(blockedEntries.map((entry) => [entry.uid, entry]));
const bannedReason = /未烘焙|未内置|本轮未|尚未接入|未集成|未实现|暂不支持/;

const evidence = {
  project: PROJECT_ID,
  generatedBy: BAKER_REL,
  index: INDEX_FILE,
  coverage: COVERAGE_FILE,
  checks: results,
};

// ---- 1. catalog 与项目许可口径 -------------------------------------------

await run("catalog three 项目：46 条 effect、固定 commit、MIT 许可", () => {
  assert(!!catalogProject, `${CATALOG_REL} 缺少项目 ${PROJECT_ID}`);
  assertEqual(catalogEffects.length, EXAMPLES.length, "catalog effect 数量");
  assertEqual(catalogProject.commit, PINNED_COMMIT, "catalog commit");
  const license = catalogProject.license || {};
  assertEqual(license.spdx, "MIT", "catalog license.spdx");
  assertEqual(license.verified, true, "catalog license.verified");
  assertEqual(new Set(catalogEffects.map((effect) => effect.id)).size, catalogEffects.length, "catalog effect id 未重复");
  return `${catalogEffects.length} 条 · ${PINNED_COMMIT.slice(0, 12)} · MIT verified`;
});

// ---- 2. media index 契约 --------------------------------------------------

await run("media index 结构、许可全文与生成口径", () => {
  assertEqual(index.projectId, PROJECT_ID, "projectId");
  assertEqual(index.project.repo, REPO, "project.repo");
  assertEqual(index.project.commit, PINNED_COMMIT, "project.commit");
  assertEqual(index.project.license, "MIT", "project.license");
  assertEqual(index.generator, BAKER_REL, "generator");
  assert(typeof index.project.licenseText === "string", "licenseText 必须是字符串");
  for (const keyword of ["The MIT License", "three.js authors", "Permission is hereby granted", 'THE SOFTWARE IS PROVIDED "AS IS"']) {
    assert(index.project.licenseText.includes(keyword), `licenseText 缺关键词：${keyword}`);
  }
  const attribution = index.project.attribution || "";
  for (const keyword of ["MIT", "three.js authors", "bake-three-media.mjs", "headless Chrome", "硬件 ANGLE", "未联网"]) {
    assert(attribution.includes(keyword), `attribution 缺关键词：${keyword}`);
  }
  assert(index.generation && index.generation.fps >= 8 && index.generation.fps <= 15, "generation.fps 应在 8–15");
  assert(index.generation.width === WIDTH && index.generation.height === HEIGHT, "generation 帧尺寸");
  assert(typeof index.generation.reproducibility === "string" && index.generation.reproducibility.length > 40, "generation.reproducibility 应说明可重复性边界");
  const raw = readFileSync(indexPath, "utf8");
  for (const marker of ['"generatedAt"', '"timestamp"', '"builtAt"', '"date"']) {
    assert(!raw.includes(marker), `media index 不应包含时间戳字段 ${marker}`);
  }
  return `${index.project.licenseText.length} 字符许可全文 · attribution ${attribution.length} 字符 · ${index.generation.method.slice(0, 40)}…`;
});

await run("media 条目字段完整且与 catalog 对齐", () => {
  let checked = 0;
  for (const asset of assets) {
    const label = asset.uid;
    assert(catalogUids.has(asset.uid), `${label}: 不在 catalog 46 条内`);
    const effect = catalogById.get(asset.sourceId);
    assert(!!effect, `${label}: catalog 缺少 sourceId ${asset.sourceId}`);
    assertEqual(asset.name, effect.name, `${label}: name 应与 catalog 一致`);
    assertEqual(asset.sourcePath, `examples/${asset.sourceId}.html`, `${label}: sourcePath`);
    assert(/^[0-9a-f]{64}$/.test(asset.sourceSha256 || ""), `${label}: sourceSha256 应为 64 位 sha256`);
    assertEqual(asset.file, `${MEDIA_DIR}/${asset.sourceId}.png`, `${label}: file 路径`);
    assertEqual(asset.width, WIDTH, `${label}: width`);
    assertEqual(asset.height, HEIGHT, `${label}: height`);
    assert(asset.width <= 200, `${label}: 帧宽必须 ≤200`);
    assert(Number.isInteger(asset.frames) && asset.frames >= 2 && asset.frames <= MAX_FRAMES, `${label}: frames 应在 2..${MAX_FRAMES}`);
    assert(asset.fps >= 8 && asset.fps <= 15, `${label}: fps 应在 8–15`);
    assert(Math.abs(asset.duration - asset.frames / asset.fps) < 1e-9, `${label}: duration 应等于 frames/fps`);
    assertEqual(asset.loop, true, `${label}: loop`);
    assert(Array.isArray(asset.frameHashes) && asset.frameHashes.length === asset.frames, `${label}: frameHashes 数量`);
    for (const hash of asset.frameHashes) assert(/^[0-9a-f]{16}$/.test(hash), `${label}: frameHash 格式 ${hash}`);
    const generation = asset.generation || {};
    assertEqual(generation.exampleUrl, `https://threejs.org/examples/${asset.sourceId}.html`, `${label}: generation.exampleUrl`);
    assert(Array.isArray(generation.viewport) && generation.viewport.length === 2, `${label}: generation.viewport`);
    assertEqual(generation.deviceScaleFactor, 1, `${label}: generation.deviceScaleFactor`);
    assertDeepEqual(generation.frameSize, [WIDTH, HEIGHT], `${label}: generation.frameSize`);
    assert(generation.simHz >= 8 && generation.captureEvery >= 1, `${label}: generation 采样参数`);
    assert(typeof generation.sampling === "string" && generation.sampling.length > 10, `${label}: generation.sampling`);
    assert(typeof generation.renderer === "string" && /WebGPU|WebGL2|hardware|ANGLE/i.test(generation.renderer), `${label}: generation.renderer 应说明渲染后端`);
    assert(typeof generation.capturedVia === "string" && generation.capturedVia.length > 10, `${label}: generation.capturedVia`);
    checked++;
  }
  return `${checked} 条 media 字段完整`;
});

// ---- 3. PNG 帧条逐帧校验 --------------------------------------------------

await run("media PNG 帧条：尺寸/字节/colorType/帧哈希/非空且不同", () => {
  let totalBytes = 0;
  let minBytes = Infinity;
  let maxBytes = 0;
  let maxUid = null;
  for (const asset of assets) {
    const label = asset.uid;
    const file = join(ROOT, asset.file);
    assert(existsSync(file), `${label}: 文件缺失 ${asset.file}；重新运行 ${BAKER_CMD}`);
    const buffer = readFileSync(file);
    assertEqual(buffer.length, asset.bytes, `${label}: 文件字节数与 index 不一致`);
    totalBytes += buffer.length;
    if (buffer.length < minBytes) minBytes = buffer.length;
    if (buffer.length > maxBytes) {
      maxBytes = buffer.length;
      maxUid = label;
    }
    const header = parsePngHeader(buffer);
    assert(!!header, `${label}: 不是合法 PNG`);
    assertEqual(header.width, asset.frames * asset.width, `${label}: PNG 宽应为 frames×${asset.width}`);
    assertEqual(header.height, asset.height, `${label}: PNG 高`);
    assertEqual(header.bitDepth, 8, `${label}: bitDepth 应为 8`);
    assert([2, 3].includes(header.colorType), `${label}: colorType 应为 2/3（实际 ${header.colorType}）`);
    assertEqual(header.colorType, asset.colorType, `${label}: colorType 与 index 不一致`);
    assertDeepEqual(header.chunkTypes.filter((type) => !["IHDR", "PLTE", "IDAT", "IEND"].includes(type)), [], `${label}: PNG 含非确定性/元数据 chunk`);
    const png = decodePng(buffer);
    const frames = extractFrameRgba(png, asset.width, asset.height, asset.frames);
    const hashes = frames.map((rgba) => hashFrameRgba(rgba));
    assertDeepEqual(hashes, asset.frameHashes, `${label}: 逐帧 sha256 与 frameHashes 不一致`);
    const analyses = frames.map((rgba) => analyzeFrameRgb(rgbaToRgb(rgba)));
    const nonEmpty = analyses.filter((analysis) => analysis.contentRatio >= NONEMPTY_MIN_CONTENT_RATIO).length;
    const unique = new Set(hashes).size;
    assert(nonEmpty >= 2, `${label}: 非空帧不足（${nonEmpty}/2）`);
    assert(unique >= 2, `${label}: 不同画面不足（${unique}/2）`);
  }
  assert(totalBytes <= BUDGET_BYTES, `帧条合计 ${totalBytes} 字节超过 ${BUDGET_BYTES} 预算`);
  return `${assets.length} 条 PNG · 合计 ${(totalBytes / 1024).toFixed(1)} KB · 最大 ${(maxBytes / 1024).toFixed(1)} KB (${maxUid}) · 最小 ${(minBytes / 1024).toFixed(1)} KB`;
});

await run("46 个 catalog UID 全部有 media 或 blocked 结论（无遗漏/重复/多余）", () => {
  const seen = new Set();
  for (const asset of assets) {
    assert(catalogUids.has(asset.uid), `${asset.uid}: 多余 UID`);
    assert(!seen.has(asset.uid), `${asset.uid}: media/coverage 重复`);
    seen.add(asset.uid);
  }
  for (const entry of blockedEntries) {
    assert(catalogUids.has(entry.uid), `${entry.uid}: 多余 UID`);
    assert(!seen.has(entry.uid), `${entry.uid}: media/coverage 重复`);
    seen.add(entry.uid);
  }
  for (const uid of catalogUids) assert(seen.has(uid), `${uid}: 既无 media 也无 blocked 结论`);
  assertEqual(seen.size, catalogUids.size, "覆盖 UID 数量");
  assertEqual(assets.length + blockedEntries.length, EXAMPLES.length, "media + blocked 应等于 46");
  return `${assets.length} media + ${blockedEntries.length} blocked = ${seen.size}/46`;
});

// ---- 4. blocked 证据质量 --------------------------------------------------

await run("blocked 条目：具体 reason + checkedInputs + observed + 官方预览链接", () => {
  assertEqual(coverage.projectId, PROJECT_ID, "coverage.projectId");
  assertEqual(coverage.commit, PINNED_COMMIT, "coverage.commit");
  assert(blockedEntries.length > 0, "coverage.entries 不应为空（若全部可烘焙，请按契约调整本测试）");
  for (const entry of blockedEntries) {
    const label = entry.uid;
    assertEqual(entry.outcome, "blocked", `${label}: outcome`);
    assertEqual(entry.projectId, PROJECT_ID, `${label}: projectId`);
    assert(typeof entry.reason === "string" && entry.reason.length >= 30, `${label}: reason 太短（需要具体加载结果）`);
    assert(!bannedReason.test(entry.reason), `${label}: reason 含笼统措辞（未烘焙/未内置/本轮未…）`);
    assert(/:\s|：/.test(entry.reason) || entry.reason.includes(entry.sourceId), `${label}: reason 应指向该示例的具体现象`);
    assert(Array.isArray(entry.checkedInputs) && entry.checkedInputs.length > 0, `${label}: checkedInputs 不能为空`);
    let existing = 0;
    for (const input of entry.checkedInputs) {
      assert(typeof input.path === "string" && input.path.length > 0, `${label}: checkedInputs.path`);
      assert(typeof input.exists === "boolean", `${label}: checkedInputs.exists 应为 boolean`);
      assert(input.bytes === null || Number.isInteger(input.bytes), `${label}: checkedInputs.bytes`);
      assert(input.sha256 === null || /^[0-9a-f]{64}$/.test(input.sha256), `${label}: checkedInputs.sha256`);
      if (input.exists) existing++;
    }
    assert(existing >= 1, `${label}: checkedInputs 至少要有一个存在的本地输入`);
    assertEqual(entry.previewUrl, `https://threejs.org/examples/${entry.sourceId}.html`, `${label}: previewUrl 官方链接`);
    assert(entry.observed && typeof entry.observed === "object" && Object.keys(entry.observed).length > 0, `${label}: observed 为空`);
    const raw = JSON.stringify(entry.observed);
    assert(/rAF|canvas|external|exception|contentRatio|uniqueFrames|frames|webgpu|error/i.test(raw), `${label}: observed 应含实际加载/采样证据`);
  }
  return `${blockedEntries.length} 条 blocked · 均含具体 reason + checkedInputs + observed`;
});

// ---- 5. 帧条总字节预算 ----------------------------------------------------

await run("全部帧条总新增字节 ≤10 MB 预算", () => {
  const totalBytes = assets.reduce((sum, asset) => sum + asset.bytes, 0);
  assert(totalBytes > 0, "帧条总字节应 > 0");
  assert(totalBytes <= BUDGET_BYTES, `合计 ${totalBytes} 超过预算 ${BUDGET_BYTES}（10 MiB）`);
  return `${(totalBytes / 1024).toFixed(1)} KB / ${(BUDGET_BYTES / 1024 / 1024).toFixed(0)} MB`;
});

// ---- 6. --check 只读校验（纯 Node，可重复） -------------------------------

await run("bake-three-media --check 通过（exit 0，输出 check ok）", () => {
  const args = [join(ROOT, BAKER_REL), "--check"];
  const checkoutUsed = checkoutArg || process.env[CHECKOUT_ENV] || undefined;
  if (checkoutUsed) args.push("--checkout", checkoutUsed);
  const result = spawnSync(process.execPath, args, { encoding: "utf8", cwd: ROOT, timeout: 120000, windowsHide: true });
  const tail = `${result.stdout || ""}${result.stderr || ""}`.trim().split("\n").slice(-6).join("\n");
  assert(!result.error, `--check 启动失败：${result.error && result.error.message}`);
  assertEqual(result.status, 0, `--check 退出码\n${tail}`);
  assert(result.stdout.includes("check ok"), `--check 输出应含 "check ok"\n${tail}`);
  assert(result.stdout.includes(`${assets.length} 个 PNG`), `--check 应核对 ${assets.length} 个 PNG\n${tail}`);
  return `${BAKER_CMD} --check · ${result.stdout.trim().split("\n").at(-1)}`;
});

// ---- 7. 可选：固定版本检出深度校验 ---------------------------------------

const checkoutDir = checkoutArg || process.env[CHECKOUT_ENV] || undefined;
if (checkoutDir) {
  await run("固定版本检出深度校验（sourceSha256 / checkedInputs / LICENSE 全文）", () => {
    const checkout = verifyCheckout({ root: ROOT, checkoutDir });
    assertEqual(checkout.commit, PINNED_COMMIT, "checkout HEAD");
    const indexSha = sha256(readFileSync(join(checkout.dir, "examples", "webgl_postprocessing.html")));
    assert(assets.some((asset) => asset.sourceSha256 === indexSha), "示例 html 的 sha256 应与 asset.sourceSha256 一致（抽查 webgl_postprocessing）");
    for (const asset of assets) {
      const sourceSha = sha256(readFileSync(join(checkout.dir, asset.sourcePath)));
      assertEqual(asset.sourceSha256, sourceSha, `${asset.uid}: sourceSha256 与固定版本 examples/${asset.sourceId}.html 不一致`);
    }
    for (const entry of blockedEntries) {
      for (const input of entry.checkedInputs) {
        const file = join(checkout.dir, input.path);
        if (!existsSync(file)) {
          assertEqual(input.exists, false, `${entry.uid}: ${input.path} 不存在但记录 exists=true`);
          continue;
        }
        const buffer = readFileSync(file);
        assertEqual(input.exists, true, `${entry.uid}: ${input.path} 存在但记录 exists=false`);
        assertEqual(input.bytes, buffer.length, `${entry.uid}: ${input.path} bytes`);
        assertEqual(input.sha256, sha256(buffer), `${entry.uid}: ${input.path} sha256`);
      }
    }
    const normalizeLfText = (text) => String(text).replace(/\r\n/g, "\n");

    const licenseText = normalizeLfText(readFileSync(join(checkout.dir, "LICENSE"), "utf8"));
    assertEqual(normalizeLfText(index.project.licenseText), licenseText, "index licenseText 应等于固定版本 LICENSE 全文");
    return `${checkout.dir} @ ${checkout.commit.slice(0, 12)} · ${assets.length} sourceSha256 + ${blockedEntries.length} checkedInputs`;
  });
} else {
  console.log(`SKIP 固定版本检出深度校验（未提供 --checkout / ${CHECKOUT_ENV}；media/blocked 元数据校验已完成）`);
}

// ---- 结果 ------------------------------------------------------------------

evidence.summary = {
  catalog: catalogEffects.length,
  media: assets.length,
  blocked: blockedEntries.length,
  totalBytes: assets.reduce((sum, asset) => sum + asset.bytes, 0),
  deepCheckout: !!checkoutDir,
  failed,
};
writeFileSync(join(EVIDENCE_DIR, "result.json"), JSON.stringify(evidence, null, 1) + "\n");
console.log(
  `\n[three.test] ${results.length - failed}/${results.length} 通过 · ${assets.length} media + ${blockedEntries.length} blocked · ` +
    `${(evidence.summary.totalBytes / 1024).toFixed(1)} KB · evidence ${EVIDENCE_DIR}`
);
if (failed > 0) {
  console.error(`[three.test] ${failed} 项失败（exit 1）`);
  process.exit(1);
}
console.log("[three.test] all ok");
process.exit(0);