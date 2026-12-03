#!/usr/bin/env node
// lottie-web 8 条官方 demo 离线动画帧条 + media index + blocked 覆盖文件的自检（失败退出码非 0）。
//
//   node gallery/test/lottie-media.test.mjs
//   node gallery/test/lottie-media.test.mjs --checkout "<共享 refs 父目录或 lottie 目录>"
//   LOTTIE_CHECKOUT="D:\\shared\\code-fx\\work\\reference" node gallery/test/lottie-media.test.mjs
//   node gallery/test/lottie-media.test.mjs --no-rebake      # 跳过 --check 重烘焙（仅结构校验）
//
// 覆盖：
//   1. 固定版本 checkout：git HEAD == PINNED_COMMIT，build/player/lottie.js、LICENSE.md、8 条 demo 的数据/页面都在；
//      media index 的每个 sourceSha256 与固定版本数据文件一致，licenseText 与 LICENSE.md 全文一致（LF 契约）；
//   2. media index 契约：projectId / project{repo,commit,license,licenseText,attribution} / generator /
//      generation{fps,maxFrames,width,height,seed,method,playerPath,sampling,randomness,network} / coverage / assets；
//      JSON 无时间戳字段；LF 契约与生成器输出一致；
//   3. 8 个候选 UID 与 catalog/references.json 的 lottie effects 一一对应（顺序、uid 命名空间、name、sourcePath），
//      blocked 覆盖文件 entries 为空（8/8 全部出帧），candidateUids 覆盖全部候选；
//   4. 动画数据溯源：对每个 asset 重新从固定版本提取动画 JSON（json / data.js 内嵌 P='...' / var animData = {...}），
//      核对 animation{w,h,fr,ip,op,sourceFrames}、frameSizeFor()、sampleSourceFramesFor()、extraction 记录与
//      media index 完全一致；banner/catrim/grunt 的提取路径必须是固定标记（不是二次抄写）；
//   5. 临时页面/抓帧脚本 marker：播放器加载前固定 Math.random（mulberry32 种子），goToAndStop(frame, true) 精确帧号，
//      canvas.toDataURL 逐帧取画面；
//   6. PNG 帧条：宽 = frames×width、高 = height（宽 160、高按动画宽高比 24..240），无 tIME/tEXt 等元数据块；
//      文件字节 == index.bytes；逐帧解码重算 RGBA sha256(frameHashes)；帧数/fps/duration/loop 口径一致；
//   7. 8 条都是真实动画：每帧非纯色、首/中/末帧非空、≥2 个不同帧哈希（文本/静止段允许相邻采样帧相同）；
//   8. 字节预算：本来源 ≤1 MiB，且与 SPE 来源合计 ≤5 MiB（两个来源都在仓库时校验）；
//   9. 可重复烘焙：spawn gallery/tools/bake-lottie-media.mjs --check，断言退出码 0 且输出 "check ok"；
//      负例（PNG 字节 + JSON 内容漂移）必须被 --check 拦截（退出 1，输出 DIFF）。
//
// 证据写入 work/tmp/spe-lottie/evidence/（work/tmp 已 gitignore）。

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import {
  ASSETS,
  BAKER_CMD,
  BAKER_REL,
  BLOCKED_FILE,
  BUDGET_BYTES,
  CHECKOUT_ENV,
  FPS,
  FRAMES,
  FRAME_WIDTH,
  INDEX_FILE,
  LICENSE_PATH,
  MAX_FRAME_HEIGHT,
  MAX_FRAMES,
  MEDIA_DIR,
  MIN_FRAME_HEIGHT,
  MODULE_ROOT,
  PINNED_COMMIT,
  PLAYER_PATH,
  PROJECT_ID,
  REPO,
  SEED,
  buildAnimationPage,
  buildBlockedFile,
  captureScript,
  extractAnimationData,
  frameContentPixels,
  frameSizeFor,
  readCatalogEffects,
  sampleSourceFramesFor,
  verifyCheckout,
} from "../tools/bake-lottie-media.mjs";
import { decodePng, expectedIndexJson, extractStripFrames, hashRgbaFrames, normalizeLf, sha256Hex } from "../tools/bake-canvas-confetti.mjs";

const ROOT = MODULE_ROOT;
const EVIDENCE_DIR = join(ROOT, "work", "tmp", "spe-lottie", "evidence");
const TOTAL_BUDGET_BYTES = 5 * 1024 * 1024;
const SPE_INDEX = join(ROOT, "gallery", "sources", "media-shader-particle-engine.json");
const TMP_OUT = join(EVIDENCE_DIR, "tmp-check-lottie");
const NO_REBAKE = process.argv.includes("--no-rebake");

// ---- 参数：--checkout <dir> 或 LOTTIE_CHECKOUT ----------------------------

function parseArgs(argv) {
  let checkoutDir;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--checkout" || arg === "--checkout-dir") {
      checkoutDir = argv[++i];
      if (!checkoutDir || checkoutDir.startsWith("--")) {
        console.error("[lottie-media.test] --checkout 需要一个目录参数");
        process.exit(2);
      }
    } else if (arg === "--no-rebake") {
      /* 结构校验模式 */
    } else if (arg === "--help" || arg === "-h") {
      console.log("用法：node gallery/test/lottie-media.test.mjs [--checkout <共享 refs 父目录或 lottie 目录>] [--no-rebake]");
      process.exit(0);
    } else {
      console.error(`[lottie-media.test] 未知参数：${arg}`);
      process.exit(2);
    }
  }
  return checkoutDir;
}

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

const readText = (file) => normalizeLf(readFileSync(file, "utf8"));
const formatBytes = (n) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(2)} MB` : `${(n / 1024).toFixed(1)} KB`);

function pngChunks(buffer) {
  assert(buffer.length > 8, "PNG 文件太小");
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < signature.length; i++) assert(buffer[i] === signature[i], "PNG 签名错误");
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

function collectKeys(value, out = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, out);
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      out.add(key);
      collectKeys(child, out);
    }
  }
  return out;
}

// ---- 参数与产物加载（缺 checkout 直接给修复命令并失败） --------------------

const checkoutArg = parseArgs(process.argv.slice(2));
mkdirSync(EVIDENCE_DIR, { recursive: true });

let checkout;
let index;
let blockedFile;
try {
  checkout = verifyCheckout({ root: ROOT, checkoutDir: checkoutArg });
  const indexPath = join(ROOT, INDEX_FILE);
  const blockedPath = join(ROOT, BLOCKED_FILE);
  assert(existsSync(indexPath), `缺少 ${INDEX_FILE}；先运行 ${BAKER_CMD} --checkout <共享 refs 目录>`);
  assert(existsSync(blockedPath), `缺少 ${BLOCKED_FILE}；先运行 ${BAKER_CMD} --checkout <共享 refs 目录>`);
  index = JSON.parse(readText(indexPath));
  blockedFile = JSON.parse(readText(blockedPath));
} catch (err) {
  console.error(`[lottie-media.test] 失败：${String((err && err.message) || err)}`);
  console.error(
    `\n[lottie-media.test] 需要固定版本 lottie 检出与已烘焙产物。准备：\n` +
      `  ${BAKER_CMD} --checkout "<共享 refs 父目录>"\n` +
      `  或指定 ${CHECKOUT_ENV}="<共享 refs 父目录>"，再运行本测试。`
  );
  process.exit(1);
}

const catalog = readCatalogEffects({ root: ROOT });
const assets = Array.isArray(index.assets) ? index.assets : [];
const assetByUid = new Map(assets.map((asset) => [asset.uid, asset]));
const evidence = {
  project: PROJECT_ID,
  checkout: { dir: checkout.dir, commit: checkout.commit, pinned: PINNED_COMMIT },
  generatedBy: BAKER_REL,
  checks: results,
};
const decoded = new Map();

// ---- 1. 固定版本 checkout / 许可原文 -------------------------------------

await run("checkout HEAD 等于固定版本，播放器/License/8 条 demo 数据齐全", () => {
  assertEqual(checkout.commit, PINNED_COMMIT, "checkout HEAD");
  const checkoutArgUsed = checkoutArg || process.env[CHECKOUT_ENV] || undefined;
  if (checkoutArgUsed) {
    const allowed = [resolve(checkoutArgUsed).toLowerCase(), resolve(checkoutArgUsed, PROJECT_ID).toLowerCase()];
    assert(allowed.includes(resolve(checkout.dir).toLowerCase()), "--checkout / 环境变量指定的目录必须被实际使用");
  }
  for (const file of [PLAYER_PATH, LICENSE_PATH, ...ASSETS.flatMap((asset) => [asset.dataPath, asset.demoPage])]) {
    assert(existsSync(join(checkout.dir, file)), `checkout 缺少 ${file}`);
  }
  return `${checkout.commit.slice(0, 12)} · 播放器 ${(statSync(join(checkout.dir, PLAYER_PATH)).size / 1024).toFixed(0)} KB + 8 条 demo 数据`;
});

await run("LICENSE.md 全文与固定版本一致（MIT + Bodymovin，LF 契约）", () => {
  const licenseText = readText(join(checkout.dir, LICENSE_PATH)).trim();
  assertEqual(normalizeLf(index.project.licenseText).trim(), licenseText, "media index licenseText 应等于固定版本 LICENSE.md 全文");
  for (const keyword of ["The MIT License (MIT)", "Copyright (c) 2015 Bodymovin", "Permission is hereby granted, free of charge"]) {
    assert(licenseText.includes(keyword), `LICENSE.md 缺关键词：${keyword}`);
  }
  assertEqual(index.project.license, "MIT", "project.license");
  assert(index.project.attribution.includes(REPO), "attribution 应含仓库地址");
  assert(index.project.attribution.includes(BAKER_REL), "attribution 应含烘焙脚本名");
  assert(index.project.attribution.includes("MIT"), "attribution 应说明 MIT 许可");
  assert(index.project.attribution.includes("Bodymovin"), "attribution 应注明作者");
  assert(index.project.attribution.includes("goToAndStop"), "attribution 应说明精确帧号取样方式");
  evidence.license = { chars: licenseText.length, attributionChars: index.project.attribution.length };
  return `MIT ${licenseText.length} 字符 + 署名 ${index.project.attribution.length} 字符`;
});

// ---- 2. media index 契约 --------------------------------------------------

await run("media index 契约字段 / generation / 无时间戳 / LF 契约", () => {
  assertEqual(index.projectId, PROJECT_ID, "projectId");
  assertEqual(index.project.repo, REPO, "project.repo");
  assertEqual(index.project.commit, PINNED_COMMIT, "project.commit");
  assertEqual(index.generator, BAKER_REL, "generator");
  const gen = index.generation || {};
  assertEqual(gen.fps, FPS, "generation.fps");
  assertEqual(gen.maxFrames, MAX_FRAMES, "generation.maxFrames");
  assertEqual(gen.width, FRAME_WIDTH, "generation.width");
  assertEqual(gen.seed, SEED, "generation.seed");
  assertEqual(gen.playerPath, PLAYER_PATH, "generation.playerPath");
  for (const field of ["height", "method", "sampling", "randomness", "network"]) {
    assert(typeof gen[field] === "string" && gen[field].length > 10, `generation.${field} 缺失或过短`);
  }
  assert(gen.randomness.includes("mulberry32"), "generation.randomness 应说明固定 Math.random");
  assertDeepEqual(index.coverage, { catalogEffects: 8, candidates: 8, offlineMedia: 8, blocked: 0 }, "coverage 归账");
  const json = readText(join(ROOT, INDEX_FILE));
  const keys = collectKeys(index);
  for (const banned of ["generatedAt", "generated", "timestamp", "date", "builtAt", "buildTime", "checkoutPath", "outDir"]) {
    assert(!keys.has(banned), `media index 不应含易漂移字段 ${banned}`);
  }
  assertEqual(normalizeLf(json), expectedIndexJson(index), "media index 应按 LF 契约与生成器输出一致");
  return `${Object.keys(index).join("/")} · generation ${Object.keys(gen).length} 字段`;
});

// ---- 3. catalog 对齐与 blocked 覆盖 ---------------------------------------

await run("8 个候选 UID 与 catalog 一一对应，blocked entries 为空（8/8 出帧）", () => {
  assertEqual(catalog.project.id, PROJECT_ID, "catalog 项目 id");
  assertEqual(catalog.effects.length, 8, "catalog effects 条数");
  assertEqual(assets.length, 8, "media assets 条数");
  assertDeepEqual(assets.map((asset) => asset.sourceId), catalog.candidateIds, "assets 顺序应等于 ASSETS/catalog 顺序");
  for (const asset of assets) {
    const effect = catalog.byId.get(asset.sourceId);
    assert(effect, `${asset.sourceId}: catalog 缺少该条目`);
    assertEqual(asset.uid, `${PROJECT_ID}:${asset.sourceId}`, `${asset.sourceId}: uid 命名空间`);
    assertEqual(asset.name, effect.name, `${asset.sourceId}: name 应取 catalog`);
    assertEqual(asset.sourcePath, effect.sourcePath, `${asset.sourceId}: sourcePath 应等于 catalog`);
    assert(assetByUid.get(asset.uid) === asset, `${asset.sourceId}: uid 重复`);
  }
  assertDeepEqual(blockedFile, buildBlockedFile(), "blocked 文件应与生成器输出一致（entries 为空）");
  assertDeepEqual(blockedFile.entries, [], "8/8 都出帧，blocked entries 应为空");
  assertDeepEqual(blockedFile.candidateUids, assets.map((asset) => asset.uid), "blocked.candidateUids");
  assertEqual(blockedFile.summary.candidateBlocked, 0, "blocked.summary.candidateBlocked");
  return `8 媒体 + 0 blocked = 8/8 catalog UID`;
});

// ---- 4. 动画数据溯源（重新从固定版本提取并对照） --------------------------

await run("动画数据溯源：重新提取 JSON / 元数据 / 帧尺寸 / 采样帧号与 media index 一致", () => {
  for (const asset of assets) {
    const config = ASSETS.find((item) => item.sourceId === asset.sourceId);
    const effect = catalog.byId.get(asset.sourceId);
    const { data, sourceSha256, extraction } = extractAnimationData({ checkout, asset: config });
    assertEqual(asset.sourceSha256, sourceSha256, `${asset.sourceId}: sourceSha256 与固定版本数据文件一致`);
    assertEqual(asset.sourceSha256, sha256Hex(readFileSync(join(checkout.dir, config.dataPath))), `${asset.sourceId}: sourceSha256 重算`);
    assertDeepEqual(asset.animation, {
      width: data.w,
      height: data.h,
      frameRate: data.fr,
      inPoint: data.ip,
      outPoint: data.op,
      sourceFrames: data.op - data.ip,
    }, `${asset.sourceId}: animation 元数据`);
    assertDeepEqual([asset.width, asset.height], frameSizeFor(data), `${asset.sourceId}: 帧尺寸应按动画宽高比推导`);
    assert(asset.width === FRAME_WIDTH, `${asset.sourceId}: 帧宽应为 ${FRAME_WIDTH}`);
    assert(asset.height >= MIN_FRAME_HEIGHT && asset.height <= MAX_FRAME_HEIGHT, `${asset.sourceId}: 帧高应在 ${MIN_FRAME_HEIGHT}..${MAX_FRAME_HEIGHT}`);
    assertDeepEqual(asset.sourceFrames, sampleSourceFramesFor(data), `${asset.sourceId}: 采样源帧号`);
    assertDeepEqual(asset.capture.sampleSourceFrames, asset.sourceFrames, `${asset.sourceId}: capture.sampleSourceFrames`);
    assertDeepEqual(asset.capture.extraction, extraction, `${asset.sourceId}: extraction 记录`);
    assertEqual(asset.capture.dataPath, config.dataPath, `${asset.sourceId}: capture.dataPath`);
    assertEqual(asset.capture.demoPagePath, config.demoPage, `${asset.sourceId}: capture.demoPagePath`);
    assertEqual(asset.capture.renderer, "canvas", `${asset.sourceId}: renderer`);
    assertEqual(asset.capture.playerPath, PLAYER_PATH, `${asset.sourceId}: playerPath`);
    assertEqual(asset.capture.pageUrl, effect.previewUrl, `${asset.sourceId}: pageUrl`);
    assert(String(asset.capture.sourceUrl).includes(PINNED_COMMIT), `${asset.sourceId}: sourceUrl 应指向固定 commit`);
    assert(String(asset.capture.goToAndStop).includes("goToAndStop"), `${asset.sourceId}: 应记录 goToAndStop 取样方式`);
    assertEqual(asset.capture.sampleSourceFrames.length, FRAMES, `${asset.sourceId}: 采样帧数`);
    for (const frame of asset.sourceFrames) {
      assert(Number.isInteger(frame) && frame >= data.ip && frame < data.op, `${asset.sourceId}: 采样帧号 ${frame} 越界`);
    }
    const configNote = { json: "json", "embedded-js": "embedded-json-in-js", "animdata-js": "animdata-js-object" }[config.kind];
    assertEqual(asset.capture.extraction.kind, configNote, `${asset.sourceId}: extraction.kind 应为 ${configNote}`);
  }
  const banner = assetByUid.get(`${PROJECT_ID}:banner`);
  const catrim = assetByUid.get(`${PROJECT_ID}:catrim`);
  const grunt = assetByUid.get(`${PROJECT_ID}:grunt`);
  assertEqual(banner.capture.extraction.kind, "embedded-json-in-js", "banner 应来自 data.js 内嵌 JSON");
  assertEqual(catrim.capture.extraction.kind, "embedded-json-in-js", "catrim 应来自 data.js 内嵌 JSON");
  assertEqual(grunt.capture.extraction.kind, "animdata-js-object", "grunt 应来自 data.js 的 animData 对象");
  return `8 条动画 JSON 重新提取一致（含 banner/catrim 内嵌 P='...'、grunt animData）`;
});

// ---- 5. 临时页面 / 抓帧脚本 marker ---------------------------------------

await run("临时页面固定 Math.random 种子；抓帧脚本用 goToAndStop(frame, true) + canvas.toDataURL", () => {
  const librarySource = readFileSync(join(checkout.dir, PLAYER_PATH), "utf8");
  const sampleData = JSON.parse(readFileSync(join(checkout.dir, "demo/gatin/data.json"), "utf8"));
  const page = buildAnimationPage({ librarySource, animationData: sampleData, width: 160, height: 160 });
  const seedIndex = page.indexOf("Math.random = function");
  const loadIndex = page.indexOf("lottie.loadAnimation");
  assert(seedIndex > 0 && loadIndex > seedIndex, "固定 Math.random 的前奏必须出现在加载播放器之前");
  assert(page.includes("mulberry32") || page.includes("state + 0x6D2B79F5"), "前奏应是 mulberry32");
  assert(page.includes(String(SEED >>> 0)), "前奏应写入固定 seed");
  assert(page.includes("renderer: \"canvas\""), "loadAnimation 应使用 canvas renderer");
  assert(page.includes("autoplay: false"), "loadAnimation 不应 autoplay（由 goToAndStop 精确取样）");
  assert(page.includes("DOMLoaded"), "页面应等待 DOMLoaded");
  const script = captureScript({ sourceFrames: [0, 1, 2] });
  for (const marker of ["goToAndStop(indices[i], true)", "toDataURL(\"image/png\")", "totalFrames", "firstFrame"]) {
    assert(script.includes(marker), `captureScript 缺少 marker ${marker}`);
  }
  return "种子前奏先于播放器加载 · goToAndStop(frame,true) · canvas.toDataURL";
});

// ---- 6. PNG 帧条尺寸 / 编码 / 逐帧哈希 -----------------------------------

await run("PNG 尺寸 = frames×width、字节/colorType/无元数据块、逐帧解码重算 frameHashes", () => {
  let totalFrames = 0;
  for (const asset of assets) {
    assertEqual(asset.fps, FPS, `${asset.sourceId}: fps`);
    assertEqual(asset.frames, FRAMES, `${asset.sourceId}: frames`);
    assert(asset.frames <= MAX_FRAMES, `${asset.sourceId}: frames 超过上限`);
    assertEqual(asset.duration, asset.frames / FPS, `${asset.sourceId}: duration 应为 frames/fps`);
    assertEqual(asset.loop, true, `${asset.sourceId}: loop 应为 true`);
    assertEqual(asset.file, `${MEDIA_DIR}/${asset.sourceId}.png`, `${asset.sourceId}: file 路径`);
    const file = join(ROOT, asset.file);
    assert(existsSync(file), `${asset.sourceId}: 缺少 ${asset.file}`);
    const buffer = readFileSync(file);
    assertEqual(buffer.length, asset.bytes, `${asset.sourceId}: 磁盘字节数`);
    const chunks = pngChunks(buffer);
    const allowed = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);
    const bad = chunks.filter((chunk) => !allowed.has(chunk.type));
    assertEqual(bad.length, 0, `${asset.sourceId}: PNG 含非预期块 ${bad.map((chunk) => chunk.type).join(",")}（tIME/tEXt 会破坏可重复性）`);
    assertEqual(buffer[25], asset.colorType, `${asset.sourceId}: PNG colorType`);
    const info = decodePng(buffer);
    assertEqual(info.width, asset.frames * asset.width, `${asset.sourceId}: 帧条宽 = frames×width`);
    assertEqual(info.height, asset.height, `${asset.sourceId}: 帧条高`);
    const frames = extractStripFrames(info.rgba, asset.width, asset.height, asset.frames);
    const recomputed = hashRgbaFrames(frames);
    assertDeepEqual(recomputed, asset.frameHashes, `${asset.sourceId}: frameHashes 与 PNG 解码内容不一致`);
    for (const hash of recomputed) assert(/^[0-9a-f]{16}$/.test(hash), `${asset.sourceId}: frameHash 格式`);
    decoded.set(asset.uid, { asset, frames, frameHashes: recomputed });
    totalFrames += frames.length;
  }
  evidence.summary = { ...evidence.summary, totalAssets: decoded.size, totalFrames };
  return `${decoded.size} 个 PNG · ${totalFrames} 帧 · 逐帧哈希一致`;
});

// ---- 7. 真实动画 ----------------------------------------------------------

await run("8 条都是真实动画：每帧非纯色、首/中/末帧非空、≥2 个不同帧哈希", () => {
  const metrics = {};
  for (const [uid, entry] of decoded) {
    const contents = entry.frames.map(frameContentPixels);
    const picks = [0, entry.frames.length >> 1, entry.frames.length - 1];
    const emptyPicks = picks.filter((index) => contents[index].content <= 100);
    const emptyFrames = contents.filter((item) => item.content <= 100).length;
    const distinct = new Set(entry.frameHashes).size;
    assertEqual(emptyFrames, 0, `${uid}: 有 ${emptyFrames}/${entry.frames.length} 帧是纯色空帧`);
    assertEqual(emptyPicks.length, 0, `${uid}: 首/中/末帧里有空帧`);
    assert(distinct >= 2, `${uid}: 只有 ${distinct} 个不同帧`);
    const adjacentSame = entry.frameHashes.slice(1).filter((hash, i) => hash === entry.frameHashes[i]).length;
    metrics[uid] = {
      frames: entry.frames.length,
      distinct,
      adjacentSame,
      minContent: Math.min(...contents.map((item) => item.content)),
      maxContent: Math.max(...contents.map((item) => item.content)),
    };
  }
  evidence.frameMetrics = metrics;
  return [...decoded.values()]
    .map((entry) => `${entry.asset.sourceId} ${entry.frames.length}f/${new Set(entry.frameHashes).size}不同`)
    .join(" · ");
});

// ---- 8. 字节预算 ----------------------------------------------------------

await run("本来源 ≤1 MiB，与 SPE 来源合计 ≤5 MiB", () => {
  const diskTotal = assets.reduce((sum, asset) => sum + statSync(join(ROOT, asset.file)).size, 0);
  const indexTotal = assets.reduce((sum, asset) => sum + asset.bytes, 0);
  assertEqual(diskTotal, indexTotal, "磁盘文件总字节与 index.bytes 之和");
  assert(indexTotal <= BUDGET_BYTES, `合计 ${indexTotal} 字节超过本来源预算 ${BUDGET_BYTES}（1 MiB）`);
  let max = { sourceId: null, bytes: 0 };
  for (const asset of assets) if (asset.bytes > max.bytes) max = { sourceId: asset.sourceId, bytes: asset.bytes };
  let combined = indexTotal;
  let otherBytes = 0;
  if (existsSync(SPE_INDEX)) {
    const other = JSON.parse(readText(SPE_INDEX));
    otherBytes = (other.assets || []).reduce((sum, asset) => sum + Number(asset.bytes || 0), 0);
    combined += otherBytes;
    assert(combined <= TOTAL_BUDGET_BYTES, `两个来源合计 ${combined} 字节超过预算 ${TOTAL_BUDGET_BYTES}（5 MiB）`);
  }
  evidence.totalBytes = indexTotal;
  evidence.largestAsset = max;
  evidence.combinedBytes = combined;
  return `${formatBytes(indexTotal)} / 1 MiB（最大 ${max.sourceId} ${formatBytes(max.bytes)}）` + (otherBytes ? ` · 含 SPE 合计 ${formatBytes(combined)} / 5 MiB` : "");
});

// ---- 9. 可重复烘焙：--check 正例 + 负例 -----------------------------------

function runCheck({ checkoutDir, outDir, timeoutMs = 300000 } = {}) {
  const args = [join(ROOT, BAKER_REL), "--check"];
  if (checkoutDir) args.push("--checkout", checkoutDir);
  if (outDir) args.push("--out", outDir);
  const result = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "", error: result.error };
}

await run("烘焙可重复：bake-lottie-media --check 逐字节一致（exit 0）", () => {
  if (NO_REBAKE) return "SKIP（--no-rebake）";
  const started = performance.now();
  const checkoutDirUsed = checkoutArg || process.env[CHECKOUT_ENV] || checkout.dir;
  const result = runCheck({ checkoutDir: checkoutDirUsed });
  const output = `${result.stdout}\n${result.stderr}`;
  const tail = output.trim().split(/\r?\n/).slice(-4).join("\n");
  if (result.error) throw new AssertionError(`无法运行 ${BAKER_CMD} --check：${result.error.message}`);
  assertEqual(result.status, 0, `--check 退出码（输出尾部：\n${tail}）`);
  assert(result.stdout.includes("check ok"), `--check 输出应包含 "check ok"，实际尾部：\n${tail}`);
  assert(result.stdout.includes("8 个 PNG"), `--check 应核对 8 个 PNG（输出尾部：\n${tail}）`);
  const chromeLine = (result.stdout.match(/\[bake-lottie-media\] headless Chrome .*/) || [])[0] || "";
  assert(chromeLine.length > 0, `--check 应打印实际使用的 headless Chrome（输出尾部：\n${tail}）`);
  evidence.bakeCheck = {
    command: `${BAKER_CMD} --check --checkout "<checkout>"`,
    chrome: chromeLine,
    ms: Math.round(performance.now() - started),
    outputTail: tail,
  };
  return `exit 0 · ${((performance.now() - started) / 1000).toFixed(1)}s · ${chromeLine.replace(/^\[bake-lottie-media\] /, "")}`;
});

await run("负例：PNG 字节 + JSON 内容同时漂移必须被 --check 拦截（exit 1）", () => {
  if (NO_REBAKE) return "SKIP（--no-rebake）";
  const reset = () => {
    rmTmp(TMP_OUT);
    mkdirSync(join(TMP_OUT, "gallery", "media", "lottie"), { recursive: true });
    mkdirSync(join(TMP_OUT, "gallery", "sources"), { recursive: true });
    mkdirSync(join(TMP_OUT, "gallery", "coverage"), { recursive: true });
    for (const file of readdirSync(join(ROOT, MEDIA_DIR)).filter((name) => name.endsWith(".png"))) {
      copyFileSync(join(ROOT, MEDIA_DIR, file), join(TMP_OUT, "gallery", "media", "lottie", file));
    }
    copyFileSync(join(ROOT, INDEX_FILE), join(TMP_OUT, "gallery", "sources", "media-lottie.json"));
    copyFileSync(join(ROOT, BLOCKED_FILE), join(TMP_OUT, "gallery", "coverage", "candidates-lottie.json"));
  };
  const checkoutDirUsed = checkoutArg || process.env[CHECKOUT_ENV] || checkout.dir;
  const problems = [];
  reset();
  const baseline = runCheck({ checkoutDir: checkoutDirUsed, outDir: TMP_OUT });
  if (baseline.error) throw new AssertionError(`无法运行 --check：${baseline.error.message}`);
  if (baseline.status !== 0) {
    problems.push(`基线（临时副本）--check 应退出 0，实际 ${baseline.status}：${(baseline.stdout + baseline.stderr).trim().split(/\r?\n/).slice(-4).join(" | ")}`);
  }

  reset();
  const pngFile = join(TMP_OUT, "gallery", "media", "lottie", `${assets[0].sourceId}.png`);
  const png = readFileSync(pngFile);
  png[Math.floor(png.length / 2)] ^= 0xff;
  writeFileSync(pngFile, png);
  const indexPath = join(TMP_OUT, "gallery", "sources", "media-lottie.json");
  const json = JSON.parse(readFileSync(indexPath, "utf8"));
  const hash = json.assets[0].frameHashes[0];
  json.assets[0].frameHashes[0] = hash.replace(/^[0-9a-f]/, (c) => (c === "0" ? "1" : "0"));
  writeFileSync(indexPath, JSON.stringify(json, null, 1) + "\n");
  const result = runCheck({ checkoutDir: checkoutDirUsed, outDir: TMP_OUT });
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.status === 0) problems.push("PNG/JSON 漂移未被 --check 拦截（退出 0）");
  if (!output.includes("DIFF")) problems.push("漂移时输出未包含 DIFF");
  if (!output.includes("media-lottie.json")) problems.push("JSON 漂移时输出未指出被改的文件");
  evidence.negativeChecks = { baselineExitCode: baseline.status, mutatedExitCode: result.status, outputTail: output.trim().split(/\r?\n/).slice(-4) };

  rmTmp(TMP_OUT);
  if (problems.length) throw new AssertionError(problems.join("\n"));
  return "PNG 字节 + JSON 内容漂移都被拦截（exit 1）";
});

function rmTmp(dir) {
  const resolved = resolve(dir);
  assert(resolved.startsWith(resolve(EVIDENCE_DIR)), `拒绝删除证据目录之外的路径：${resolved}`);
  if (existsSync(resolved)) rmSync(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

// ---- 汇总与证据 -----------------------------------------------------------

evidence.summary = {
  ...evidence.summary,
  commit: checkout.commit,
  project: PROJECT_ID,
  assets: assets.map((asset) => ({
    uid: asset.uid,
    frames: asset.frames,
    fps: asset.fps,
    duration: asset.duration,
    width: asset.width,
    height: asset.height,
    bytes: asset.bytes,
    colorType: asset.colorType,
    sourcePath: asset.sourcePath,
    renderer: asset.capture && asset.capture.renderer,
    firstSourceFrame: asset.sourceFrames[0],
    lastSourceFrame: asset.sourceFrames[asset.sourceFrames.length - 1],
    extraction: asset.capture && asset.capture.extraction && asset.capture.extraction.kind,
  })),
  totalBytes: assets.reduce((sum, asset) => sum + asset.bytes, 0),
  budgetBytes: BUDGET_BYTES,
  failed,
};
writeFileSync(join(EVIDENCE_DIR, "lottie-media-test-evidence.json"), JSON.stringify(evidence, null, 1) + "\n");
writeFileSync(
  join(EVIDENCE_DIR, "lottie-media-test.log"),
  results.map((result) => `${result.ok ? "PASS" : "FAIL"}\t${result.name}\t${result.ok ? result.detail || "" : result.error}\t${result.ms}ms`).join("\n") + "\n"
);

console.log(`\n[lottie-media.test] ${results.length - failed}/${results.length} 项通过`);
console.log(`[lottie-media.test] 证据：${relative(ROOT, join(EVIDENCE_DIR, "lottie-media-test-evidence.json"))} + lottie-media-test.log`);
if (failed) {
  console.error(`[lottie-media.test] 失败 ${failed} 项`);
  process.exit(1);
}
console.log("[lottie-media.test] OK");