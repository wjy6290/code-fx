#!/usr/bin/env node
// Shader Particle Engine（SPE）13 条离线动画帧条 + media index + blocked 覆盖文件的自检（失败退出码非 0）。
//
//   node gallery/test/spe-media.test.mjs
//   node gallery/test/spe-media.test.mjs --checkout "<共享 refs 父目录或 shader-particle-engine 目录>"
//   SPE_CHECKOUT="D:\\shared\\code-fx\\work\\reference" node gallery/test/spe-media.test.mjs
//   node gallery/test/spe-media.test.mjs --no-rebake      # 跳过 --check 重烘焙（仅结构校验）
//
// 覆盖：
//   1. 固定版本 checkout：git HEAD == PINNED_COMMIT，build/SPE.min.js、THREE r84、Stats、dat.GUI、LICENSE、
//      13 个示例页、presets/WheresTheFloor.js 都存在；media index 的每个 sourceSha256 与固定版本示例页一致，
//      licenseText 与 LICENSE 全文一致（LF 契约）；
//   2. media index 契约：projectId / project{repo,commit,license,licenseText,attribution} / generator /
//      generation{fps,maxFrames,width,height,viewport,simHz,seed,method,clock,randomness,capture,network,cdnRewrite} /
//      coverage / assets；JSON 无时间戳字段；LF 契约与生成器输出一致；
//   3. 13 个候选 UID 与 catalog/references.json 的 SPE effects 一一对应（顺序、uid 命名空间、name、sourcePath、
//      previewUrl），另 1 条 presets/wheres-the-floor 在 blocked 覆盖文件里；catalog 14 条 = 13 媒体 + 1 blocked；
//   4. 每个 asset 的 capture 追溯：pagePath/pageUrl/sourceUrl、480×360 视口、200×150 帧、leadMs、
//      captureEverySteps、sampleTimesMs 与 ASSETS 的 leadSteps 计算一致（采样时点不是手写）；
//   5. PNG 帧条：宽 = frames×width、高 = height，无 tIME/tEXt 等元数据块；文件字节 == index.bytes；
//      逐帧解码并重算 RGBA sha256(frameHashes)；帧数/fps/duration/loop 口径一致；
//   6. 13 条都是真实动画：每帧非纯色、首/中/末帧非空、≥2 个不同帧哈希、相邻帧均不同；
//   7. 字节预算：本来源 ≤ 4 MiB，且与 lottie 来源合计 ≤ 5 MiB（两个来源都在仓库时校验）；
//   8. blocked 覆盖文件：每个条目 {uid,projectId,outcome:"blocked",reason,checkedInputs,previewUrl,observed}
//      字段齐全；checkedInputs 里 exists:true 的文件在固定版本里字节/SHA256 一致、exists:false 的文件确实缺失；
//      理由里不出现“未烘焙/未内置运行时”这类空泛借口；catalog 每条 UID 都有 media 或 blocked；
//   9. 渲染前奏/抓帧脚本的关键 marker：虚拟时钟（performance.now/rAF/timers）、固定 seed、drawImage 抓帧，
//      以及 runtimeChanging.html 的 dat.GUI CDN 被同固定版本的 examples/js/dat.gui.min.js 替换（本地服务器实测）；
//  10. 可重复烘焙：spawn gallery/tools/bake-spe-media.mjs --check，断言退出码 0 且输出 "check ok"；
//      负例（PNG 字节 + JSON 内容漂移）必须被 --check 拦截（退出 1，输出 DIFF）。
//
// 证据写入 work/tmp/spe-lottie/evidence/（work/tmp 已 gitignore）。

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import {
  BAKER_CMD,
  BAKER_REL,
  BLOCKED_FILE,
  BUDGET_BYTES,
  CHECKOUT_ENV,
  FPS,
  FRAMES,
  HEIGHT,
  INDEX_FILE,
  MAX_FRAMES,
  MEDIA_DIR,
  MODULE_ROOT,
  PINNED_COMMIT,
  PROJECT_ID,
  REPO,
  REQUIRED_RUNTIME_FILES,
  SEED,
  SIM_HZ,
  VIEWPORT_HEIGHT,
  VIEWPORT_WIDTH,
  WIDTH,
  ASSETS,
  BLOCKED_USIDS,
  buildBlockedFile,
  captureScript,
  clockPrelude,
  frameContentPixels,
  readCatalogEffects,
  sampleTimesMs,
  startStaticServer,
  verifyCheckout,
} from "../tools/bake-spe-media.mjs";
import { decodePng, expectedIndexJson, extractStripFrames, hashRgbaFrames, normalizeLf, sha256Hex } from "../tools/bake-canvas-confetti.mjs";

const ROOT = MODULE_ROOT;
const EVIDENCE_DIR = join(ROOT, "work", "tmp", "spe-lottie", "evidence");
const TOTAL_BUDGET_BYTES = 5 * 1024 * 1024;
const LOTTIE_INDEX = join(ROOT, "gallery", "sources", "media-lottie.json");
const TMP_OUT = join(EVIDENCE_DIR, "tmp-check");
const NO_REBAKE = process.argv.includes("--no-rebake");

// ---- 参数：--checkout <dir> 或 SPE_CHECKOUT --------------------------------

function parseArgs(argv) {
  let checkoutDir;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--checkout" || arg === "--checkout-dir") {
      checkoutDir = argv[++i];
      if (!checkoutDir || checkoutDir.startsWith("--")) {
        console.error("[spe-media.test] --checkout 需要一个目录参数");
        process.exit(2);
      }
    } else if (arg === "--no-rebake") {
      /* 结构校验模式 */
    } else if (arg === "--help" || arg === "-h") {
      console.log("用法：node gallery/test/spe-media.test.mjs [--checkout <共享 refs 父目录或 shader-particle-engine 目录>] [--no-rebake]");
      process.exit(0);
    } else {
      console.error(`[spe-media.test] 未知参数：${arg}`);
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

const sha16 = (buf) => sha256Hex(buf).slice(0, 16);
const readText = (file) => normalizeLf(readFileSync(file, "utf8"));
const formatBytes = (n) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(2)} MB` : `${(n / 1024).toFixed(1)} KB`);

// ---- PNG 分块扫描（确认没有 tEXt/tIME 等非确定性/元数据块） ----------------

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

/** 递归收集 JSON key，确认没有生成时间戳类易漂移字段。 */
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
  console.error(`[spe-media.test] 失败：${String((err && err.message) || err)}`);
  console.error(
    `\n[spe-media.test] 需要固定版本 shader-particle-engine 检出与已烘焙产物。准备：\n` +
      `  ${BAKER_CMD} --checkout "<共享 refs 父目录>"\n` +
      `  或指定 ${CHECKOUT_ENV}="<共享 refs 父目录>"，再运行本测试。`
  );
  process.exit(1);
}

const catalog = readCatalogEffects({ root: ROOT });
const assets = Array.isArray(index.assets) ? index.assets : [];
const assetByUid = new Map(assets.map((asset) => [asset.uid, asset]));
const blockedByUid = new Map((blockedFile.entries || []).map((entry) => [entry.uid, entry]));
const evidence = {
  project: PROJECT_ID,
  checkout: { dir: checkout.dir, commit: checkout.commit, pinned: PINNED_COMMIT },
  generatedBy: BAKER_REL,
  checks: results,
};
const decoded = new Map(); // uid -> { asset, frames, frameHashes }

// ---- 1. 固定版本 checkout / 许可原文 -------------------------------------

await run("checkout HEAD 等于固定版本，运行时/示例页/License 齐全", () => {
  assertEqual(checkout.commit, PINNED_COMMIT, "checkout HEAD");
  const checkoutArgUsed = checkoutArg || process.env[CHECKOUT_ENV] || undefined;
  if (checkoutArgUsed) {
    const allowed = [resolve(checkoutArgUsed).toLowerCase(), resolve(checkoutArgUsed, PROJECT_ID).toLowerCase()];
    assert(allowed.includes(resolve(checkout.dir).toLowerCase()), "--checkout / 环境变量指定的目录必须被实际使用");
  }
  for (const file of [...REQUIRED_RUNTIME_FILES, ...ASSETS.map((asset) => asset.page), "presets/WheresTheFloor.js"]) {
    assert(existsSync(join(checkout.dir, file)), `checkout 缺少 ${file}`);
  }
  return `${checkout.commit.slice(0, 12)} · ${REQUIRED_RUNTIME_FILES.length} 个运行时文件 + ${ASSETS.length} 个示例页`;
});

await run("LICENSE 全文与固定版本一致（MIT + Luke Moody，LF 契约）", () => {
  const licenseText = readText(join(checkout.dir, "LICENSE")).trim();
  assertEqual(normalizeLf(index.project.licenseText).trim(), licenseText, "media index licenseText 应等于固定版本 LICENSE 全文");
  for (const keyword of ["Copyright (C) 2015 Luke Moody", "Permission is hereby granted, free of charge", 'THE SOFTWARE IS PROVIDED "AS IS"']) {
    assert(licenseText.includes(keyword), `LICENSE 缺关键词：${keyword}`);
  }
  assertEqual(index.project.license, "MIT", "project.license");
  assert(index.project.attribution.includes(REPO), "attribution 应含仓库地址");
  assert(index.project.attribution.includes(BAKER_REL), "attribution 应含烘焙脚本名");
  assert(index.project.attribution.includes("MIT"), "attribution 应说明 MIT 许可");
  assert(index.project.attribution.includes("Luke Moody"), "attribution 应注明作者");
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
  assertEqual(gen.width, WIDTH, "generation.width");
  assertEqual(gen.height, HEIGHT, "generation.height");
  assertDeepEqual(gen.viewport, [VIEWPORT_WIDTH, VIEWPORT_HEIGHT], "generation.viewport");
  assertEqual(gen.simHz, SIM_HZ, "generation.simHz");
  assertEqual(gen.seed, SEED, "generation.seed");
  for (const field of ["method", "clock", "randomness", "capture", "network", "cdnRewrite"]) {
    assert(typeof gen[field] === "string" && gen[field].length > 10, `generation.${field} 缺失或过短`);
  }
  assert(gen.clock.includes("60 Hz"), "generation.clock 应说明 60 Hz 虚拟时钟");
  assert(gen.network.includes("loopback") || gen.network.includes("本地"), "generation.network 应说明只走本地回环");
  assertDeepEqual(index.coverage, { catalogEffects: 14, candidates: 13, offlineMedia: 13, blocked: 1 }, "coverage 归账");
  const json = readText(join(ROOT, INDEX_FILE));
  const keys = collectKeys(index);
  for (const banned of ["generatedAt", "generated", "timestamp", "date", "builtAt", "buildTime", "checkoutPath", "outDir"]) {
    assert(!keys.has(banned), `media index 不应含易漂移字段 ${banned}`);
  }
  assertEqual(normalizeLf(json), expectedIndexJson(index), "media index 应按 LF 契约与生成器输出一致");
  return `${Object.keys(index).join("/")} · generation ${Object.keys(gen).length} 字段`;
});

// ---- 3. catalog 对齐与 blocked 覆盖 ---------------------------------------

await run("13 个候选 UID 与 catalog 一一对应 + catalog 14 条全部归账", () => {
  assertEqual(catalog.project.id, PROJECT_ID, "catalog 项目 id");
  assertEqual(catalog.effects.length, 14, "catalog effects 条数（13 候选 + 1 blocked）");
  assertEqual(assets.length, 13, "media assets 条数");
  assertDeepEqual(assets.map((asset) => asset.sourceId), catalog.candidateIds, "assets 顺序应等于 ASSETS/catalog 候选顺序");
  for (const asset of assets) {
    const effect = catalog.byId.get(asset.sourceId);
    assert(effect, `${asset.sourceId}: catalog 缺少该条目`);
    assertEqual(asset.uid, `${PROJECT_ID}:${asset.sourceId}`, `${asset.sourceId}: uid 命名空间`);
    assertEqual(asset.name, effect.name, `${asset.sourceId}: name 应取 catalog`);
    assertEqual(asset.sourcePath, effect.sourcePath, `${asset.sourceId}: sourcePath 应等于 catalog`);
    assert(assetByUid.get(asset.uid) === asset, `${asset.sourceId}: uid 重复`);
  }
  assertDeepEqual(blockedFile.candidateUids, assets.map((asset) => asset.uid), "blocked 文件的 candidateUids");
  // catalog 每条 UID 必须有 media 或 blocked 结论
  for (const effect of catalog.effects) {
    const uid = `${PROJECT_ID}:${effect.id}`;
    assert(assetByUid.has(uid) || blockedByUid.has(uid), `${uid}: catalog 条目没有 media/blocked 结论`);
    assert(!(assetByUid.has(uid) && blockedByUid.has(uid)), `${uid}: 同时出现在 media 与 blocked`);
  }
  assertDeepEqual(BLOCKED_USIDS, [...blockedByUid.keys()].map((uid) => uid.slice(PROJECT_ID.length + 1)), "blocked UID 清单");
  return `13 媒体 + ${blockedByUid.size} blocked = 14/14 catalog UID`;
});

await run("blocked 覆盖文件：字段 / checkedInputs 实测字节与 SHA256 / 拒绝空泛理由", () => {
  assertEqual(blockedFile.projectId, PROJECT_ID, "blocked.projectId");
  assertEqual(blockedFile.generator, BAKER_REL, "blocked.generator");
  assertDeepEqual(blockedFile, buildBlockedFile({ checkout }), "blocked 文件应与生成器输出一致");
  const entries = blockedFile.entries || [];
  assertEqual(entries.length, 1, "blocked 条目数");
  for (const entry of entries) {
    assertEqual(entry.projectId, PROJECT_ID, `${entry.uid}: projectId`);
    assertEqual(entry.outcome, "blocked", `${entry.uid}: outcome`);
    assert(/^shader-particle-engine:/.test(entry.uid), `${entry.uid}: uid 命名空间`);
    assert(typeof entry.reason === "string" && entry.reason.length > 120, `${entry.uid}: reason 过短`);
    assert(typeof entry.observed === "string" && entry.observed.length > 80, `${entry.uid}: observed 过短`);
    for (const forbidden of ["本轮未烘焙", "未内置运行时", "尚未烘焙", "暂未烘焙"]) {
      assert(!entry.reason.includes(forbidden) && !entry.observed.includes(forbidden), `${entry.uid}: 理由不应使用空泛借口 ${forbidden}`);
    }
    assert(entry.previewUrl === null || /^https?:\/\//.test(entry.previewUrl), `${entry.uid}: previewUrl 应为 null 或 http(s)`);
    assert(Array.isArray(entry.checkedInputs) && entry.checkedInputs.length > 0, `${entry.uid}: checkedInputs 为空`);
    let sawMissing = false;
    for (const input of entry.checkedInputs) {
      assert(typeof input.path === "string" && input.path.length > 0, `${entry.uid}: checkedInputs.path 非法`);
      assert(typeof input.exists === "boolean", `${entry.uid}: checkedInputs.exists 非法`);
      const abs = join(checkout.dir, input.path);
      if (input.exists) {
        assert(existsSync(abs), `${entry.uid}: ${input.path} 标称存在但 checkout 里缺失`);
        const buffer = readFileSync(abs);
        assertEqual(input.bytes, buffer.length, `${entry.uid}: ${input.path} 字节数`);
        assertEqual(input.sha256, sha256Hex(buffer), `${entry.uid}: ${input.path} SHA256`);
      } else {
        sawMissing = true;
        assert(!existsSync(abs), `${entry.uid}: ${input.path} 标称缺失但实际存在`);
        assertEqual(input.bytes, 0, `${entry.uid}: 缺失文件的 bytes 应为 0`);
        assertEqual(input.sha256, null, `${entry.uid}: 缺失文件的 sha256 应为 null`);
      }
    }
    assert(sawMissing, `${entry.uid}: checkedInputs 应至少包含一条实测缺失的入口（exists:false）`);
    assert(entry.reason.includes("presets/WheresTheFloor.js") || entry.reason.includes("WheresTheFloor"), `${entry.uid}: reason 应指出实际文件`);
  }
  return `1 条 blocked · ${entries[0].checkedInputs.length} 个 checkedInputs（含实测缺失入口）`;
});

// ---- 4. capture 追溯（页面 URL/视口/采样时点/参数） -----------------------

await run("每个 asset 的 capture 追溯信息完整且与 ASSETS 参数一致", () => {
  for (const asset of assets) {
    const config = ASSETS.find((item) => item.sourceId === asset.sourceId);
    const effect = catalog.byId.get(asset.sourceId);
    const capture = asset.capture || {};
    assertEqual(capture.pagePath, asset.sourcePath, `${asset.sourceId}: capture.pagePath`);
    assertEqual(capture.pageUrl, effect.previewUrl, `${asset.sourceId}: capture.pageUrl 应等于 catalog previewUrl`);
    assert(/^https?:\/\//.test(capture.pageUrl || ""), `${asset.sourceId}: pageUrl 应为官方示例页 URL`);
    assert(String(capture.sourceUrl).includes(PINNED_COMMIT), `${asset.sourceId}: sourceUrl 应指向固定 commit`);
    assertDeepEqual(capture.viewport, [VIEWPORT_WIDTH, VIEWPORT_HEIGHT], `${asset.sourceId}: capture.viewport`);
    assertDeepEqual(capture.frameSize, [WIDTH, HEIGHT], `${asset.sourceId}: capture.frameSize`);
    assertEqual(capture.simHz, SIM_HZ, `${asset.sourceId}: capture.simHz`);
    assertEqual(capture.seed, SEED, `${asset.sourceId}: capture.seed`);
    assertEqual(capture.leadMs, Math.round((config.leadSteps * 1000) / SIM_HZ), `${asset.sourceId}: capture.leadMs`);
    assertEqual(capture.captureEverySteps, Math.round(SIM_HZ / FPS), `${asset.sourceId}: captureEverySteps`);
    assertDeepEqual(capture.sampleTimesMs, sampleTimesMs({ leadSteps: config.leadSteps, frames: FRAMES }), `${asset.sourceId}: sampleTimesMs 应与 leadSteps 计算一致`);
    assertEqual(capture.sampleTimesMs.length, FRAMES, `${asset.sourceId}: 采样点数量`);
    assertEqual(capture.images > 0, true, `${asset.sourceId}: 应加载到贴图`);
    assertEqual(capture.consoleErrors, 0, `${asset.sourceId}: 不应有 console.error`);
    assertEqual(capture.blockedRequests, 0, `${asset.sourceId}: 不应有被拦截的外部请求`);
    if (config.captureNote) assertEqual(capture.note, config.captureNote, `${asset.sourceId}: capture.note`);
    assert(capture.sampleNote.includes(`${capture.sampleTimesMs[0] / 1000}`), `${asset.sourceId}: sampleNote 应描述采样区间`);
  }
  const runtimeChanging = assetByUid.get(`${PROJECT_ID}:runtimeChanging`);
  assert(/dat\.GUI/i.test(runtimeChanging.capture.note || ""), "runtimeChanging 应记录 dat.GUI 本地替换");
  return "13 条 capture 页面/视口/采样时点/参数全部可追溯";
});

// ---- 5. 渲染前奏 / 抓帧脚本 / dat.GUI 替换 --------------------------------

await run("虚拟时钟前奏 + 抓帧脚本 + runtimeChanging dat.GUI 本地替换（实测）", async () => {
  const prelude = clockPrelude();
  for (const marker of ["Math.random = function", "performance", "requestAnimationFrame", "setTimeout", "setInterval", "__speClock", "state + 0x6D2B79F5"]) {
    assert(prelude.includes(marker), `clockPrelude 缺少 marker ${marker}`);
  }
  assert(prelude.includes(String(SEED >>> 0)), "clockPrelude 应写入固定 seed");
  const script = captureScript({ leadSteps: 90, frames: FRAMES });
  for (const marker of ["__speClock", "clock.tick(step)", "drawImage(canvas", "toDataURL(\"image/png\")", String(WIDTH), String(HEIGHT)]) {
    assert(script.includes(marker), `captureScript 缺少 marker ${marker}`);
  }
  // 本地静态服务器：示例页字节原样；runtimeChanging 的 CDN 引用替换为同固定版本的本地 dat.GUI。
  const server = await startStaticServer({ checkoutDir: checkout.dir });
  try {
    const basicDisk = readFileSync(join(checkout.dir, "examples/basic.html"));
    const basicServed = Buffer.from(await (await fetch(`${server.origin}/examples/basic.html`)).arrayBuffer());
    assert(basicServed.equals(basicDisk), "basic.html 服务内容应与 checkout 字节一致");
    const changingText = await (await fetch(`${server.origin}/examples/runtimeChanging.html`)).text();
    assert(!changingText.includes("cdnjs.cloudflare.com"), "runtimeChanging.html 不应再引用 cdnjs");
    assert(changingText.includes("./js/dat.gui.min.js"), "runtimeChanging.html 应改为引用本地 dat.gui.min.js");
    assertEqual(server.rewrites.runtimeChanging, 1, "dat.GUI 替换次数");
    const original = readFileSync(join(checkout.dir, "examples/runtimeChanging.html"), "utf8");
    assertEqual(changingText.length, original.replace("//cdnjs.cloudflare.com/ajax/libs/dat-gui/0.5/dat.gui.js", "./js/dat.gui.min.js").length, "替换后字节长度");
    assert(existsSync(join(checkout.dir, "examples/js/dat.gui.min.js")), "checkout 缺少本地 dat.gui.min.js");
  } finally {
    await server.close();
  }
  return "虚拟时钟/固定 seed/画布抓帧 marker 命中 · dat.GUI 由同固定版本本地副本提供";
});

// ---- 6. PNG 帧条尺寸 / 编码 / 逐帧哈希 -----------------------------------

await run("PNG 尺寸 = frames×width、字节/colorType/无元数据块、逐帧解码重算 frameHashes", () => {
  let totalFrames = 0;
  for (const asset of assets) {
    assertEqual(asset.width, WIDTH, `${asset.sourceId}: width`);
    assertEqual(asset.height, HEIGHT, `${asset.sourceId}: height`);
    assertEqual(asset.fps, FPS, `${asset.sourceId}: fps`);
    assertEqual(asset.frames, FRAMES, `${asset.sourceId}: frames`);
    assert(asset.frames <= MAX_FRAMES, `${asset.sourceId}: frames 超过上限`);
    assertEqual(asset.duration, asset.frames / FPS, `${asset.sourceId}: duration 应为 frames/fps`);
    assertEqual(asset.loop, true, `${asset.sourceId}: loop 应为 true`);
    assertEqual(asset.file, `${MEDIA_DIR}/${asset.sourceId}.png`, `${asset.sourceId}: file 路径`);
    assertEqual(asset.sourceSha256, sha256Hex(readFileSync(join(checkout.dir, asset.sourcePath))), `${asset.sourceId}: sourceSha256`);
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

// ---- 7. 真实动画：非空帧 / 不同帧 / 相邻帧变化 ----------------------------

await run("13 条都是真实动画：每帧非纯色、首/中/末帧非空、相邻帧均不同", () => {
  const metrics = {};
  for (const [uid, entry] of decoded) {
    const contents = entry.frames.map(frameContentPixels);
    const picks = [0, entry.frames.length >> 1, entry.frames.length - 1];
    const emptyPicks = picks.filter((index) => contents[index].content <= 100);
    const emptyFrames = contents.filter((item) => item.content <= 100).length;
    const distinct = new Set(entry.frameHashes).size;
    const adjacentSame = entry.frameHashes.slice(1).filter((hash, i) => hash === entry.frameHashes[i]).length;
    assertEqual(emptyFrames, 0, `${uid}: 有 ${emptyFrames}/${entry.frames.length} 帧是纯色空帧`);
    assertEqual(emptyPicks.length, 0, `${uid}: 首/中/末帧里有空帧`);
    assert(distinct >= 2, `${uid}: 只有 ${distinct} 个不同帧`);
    assertEqual(adjacentSame, 0, `${uid}: 有 ${adjacentSame} 对相邻帧完全相同`);
    metrics[uid] = {
      frames: entry.frames.length,
      distinct,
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

await run("本来源 ≤4 MiB，与 lottie 来源合计 ≤5 MiB", () => {
  const diskTotal = assets.reduce((sum, asset) => sum + statSync(join(ROOT, asset.file)).size, 0);
  const indexTotal = assets.reduce((sum, asset) => sum + asset.bytes, 0);
  assertEqual(diskTotal, indexTotal, "磁盘文件总字节与 index.bytes 之和");
  assert(indexTotal <= BUDGET_BYTES, `合计 ${indexTotal} 字节超过本来源预算 ${BUDGET_BYTES}（4 MiB）`);
  let max = { sourceId: null, bytes: 0 };
  for (const asset of assets) if (asset.bytes > max.bytes) max = { sourceId: asset.sourceId, bytes: asset.bytes };
  let combined = indexTotal;
  let otherBytes = 0;
  if (existsSync(LOTTIE_INDEX)) {
    const other = JSON.parse(readText(LOTTIE_INDEX));
    otherBytes = (other.assets || []).reduce((sum, asset) => sum + Number(asset.bytes || 0), 0);
    combined += otherBytes;
    assert(combined <= TOTAL_BUDGET_BYTES, `两个来源合计 ${combined} 字节超过预算 ${TOTAL_BUDGET_BYTES}（5 MiB）`);
  }
  evidence.totalBytes = indexTotal;
  evidence.largestAsset = max;
  evidence.combinedBytes = combined;
  return `${formatBytes(indexTotal)} / 4 MiB（最大 ${max.sourceId} ${formatBytes(max.bytes)}）` + (otherBytes ? ` · 含 lottie 合计 ${formatBytes(combined)} / 5 MiB` : "");
});

// ---- 9. 可重复烘焙：--check 正例 + 负例 -----------------------------------

function checkerPath() {
  return join(ROOT, BAKER_REL);
}

function runCheck({ checkoutDir, outDir, timeoutMs = 600000 } = {}) {
  const args = [checkerPath(), "--check"];
  if (checkoutDir) args.push("--checkout", checkoutDir);
  if (outDir) args.push("--out", outDir);
  const result = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "", error: result.error };
}

await run("烘焙可重复：bake-spe-media --check 逐字节一致（exit 0）", () => {
  if (NO_REBAKE) return "SKIP（--no-rebake）";
  const started = performance.now();
  const checkoutDirUsed = checkoutArg || process.env[CHECKOUT_ENV] || checkout.dir;
  const result = runCheck({ checkoutDir: checkoutDirUsed });
  const output = `${result.stdout}\n${result.stderr}`;
  const tail = output.trim().split(/\r?\n/).slice(-4).join("\n");
  if (result.error) throw new AssertionError(`无法运行 ${BAKER_CMD} --check：${result.error.message}`);
  assertEqual(result.status, 0, `--check 退出码（输出尾部：\n${tail}）`);
  assert(result.stdout.includes("check ok"), `--check 输出应包含 "check ok"，实际尾部：\n${tail}`);
  assert(result.stdout.includes("13 个 PNG"), `--check 应核对 13 个 PNG（输出尾部：\n${tail}）`);
  const chromeLine = (result.stdout.match(/\[bake-spe-media\] headless Chrome .*/) || [])[0] || "";
  assert(chromeLine.length > 0, `--check 应打印实际使用的 headless Chrome（输出尾部：\n${tail}）`);
  evidence.bakeCheck = {
    command: `${BAKER_CMD} --check --checkout "<checkout>"`,
    chrome: chromeLine,
    ms: Math.round(performance.now() - started),
    outputTail: tail,
  };
  return `exit 0 · ${((performance.now() - started) / 1000).toFixed(1)}s · ${chromeLine.replace(/^\[bake-spe-media\] /, "")}`;
});

await run("负例：PNG 字节 + JSON 内容同时漂移必须被 --check 拦截（exit 1）", () => {
  if (NO_REBAKE) return "SKIP（--no-rebake）";
  const reset = () => {
    rmTmp(TMP_OUT);
    mkdirSync(join(TMP_OUT, "gallery", "media", "shader-particle-engine"), { recursive: true });
    mkdirSync(join(TMP_OUT, "gallery", "sources"), { recursive: true });
    mkdirSync(join(TMP_OUT, "gallery", "coverage"), { recursive: true });
    for (const file of readdirSync(join(ROOT, MEDIA_DIR)).filter((name) => name.endsWith(".png"))) {
      copyFileSync(join(ROOT, MEDIA_DIR, file), join(TMP_OUT, "gallery", "media", "shader-particle-engine", file));
    }
    copyFileSync(join(ROOT, INDEX_FILE), join(TMP_OUT, "gallery", "sources", "media-shader-particle-engine.json"));
    copyFileSync(join(ROOT, BLOCKED_FILE), join(TMP_OUT, "gallery", "coverage", "candidates-shader-particle-engine.json"));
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
  const pngFile = join(TMP_OUT, "gallery", "media", "shader-particle-engine", `${assets[0].sourceId}.png`);
  const png = readFileSync(pngFile);
  png[Math.floor(png.length / 2)] ^= 0xff;
  writeFileSync(pngFile, png);
  const indexPath = join(TMP_OUT, "gallery", "sources", "media-shader-particle-engine.json");
  const json = JSON.parse(readFileSync(indexPath, "utf8"));
  const hash = json.assets[0].frameHashes[0];
  json.assets[0].frameHashes[0] = hash.replace(/^[0-9a-f]/, (c) => (c === "0" ? "1" : "0"));
  writeFileSync(indexPath, JSON.stringify(json, null, 1) + "\n");
  const result = runCheck({ checkoutDir: checkoutDirUsed, outDir: TMP_OUT });
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.status === 0) problems.push("PNG/JSON 漂移未被 --check 拦截（退出 0）");
  if (!output.includes("DIFF")) problems.push("漂移时输出未包含 DIFF");
  if (!output.includes("media-shader-particle-engine.json")) problems.push("JSON 漂移时输出未指出被改的文件");
  evidence.negativeChecks = { baselineExitCode: baseline.status, mutatedExitCode: result.status, outputTail: output.trim().split(/\r?\n/).slice(-4) };

  rmTmp(TMP_OUT);
  if (problems.length) throw new AssertionError(problems.join("\n"));
  return "PNG 字节 + JSON 内容漂移都被拦截（exit 1）";
});

function rmTmp(dir) {
  // 只删证据目录下的固定临时目录，避免误删其他产物。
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
    leadMs: asset.capture && asset.capture.leadMs,
    firstHash: asset.frameHashes[0],
    lastHash: asset.frameHashes[asset.frameHashes.length - 1],
  })),
  blocked: (blockedFile.entries || []).map((entry) => ({ uid: entry.uid, checkedInputs: entry.checkedInputs.length })),
  totalBytes: assets.reduce((sum, asset) => sum + asset.bytes, 0),
  budgetBytes: BUDGET_BYTES,
  failed,
};
writeFileSync(join(EVIDENCE_DIR, "spe-media-test-evidence.json"), JSON.stringify(evidence, null, 1) + "\n");
writeFileSync(
  join(EVIDENCE_DIR, "spe-media-test.log"),
  results.map((result) => `${result.ok ? "PASS" : "FAIL"}\t${result.name}\t${result.ok ? result.detail || "" : result.error}\t${result.ms}ms`).join("\n") + "\n"
);

console.log(`\n[spe-media.test] ${results.length - failed}/${results.length} 项通过`);
console.log(`[spe-media.test] 证据：${relative(ROOT, join(EVIDENCE_DIR, "spe-media-test-evidence.json"))} + spe-media-test.log`);
if (failed) {
  console.error(`[spe-media.test] 失败 ${failed} 项`);
  process.exit(1);
}
console.log("[spe-media.test] OK");