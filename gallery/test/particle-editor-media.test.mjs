#!/usr/bin/env node
// Particle Emitter Editor 20 条离线动画帧条 + media index + coverage 的自检（失败退出码非 0）。
//
//   node gallery/test/particle-editor-media.test.mjs
//   node gallery/test/particle-editor-media.test.mjs --checkout "<共享 refs 父目录或 particle-editor 目录>"
//   PARTICLE_EDITOR_CHECKOUT="D:\\shared\\code-fx\\work\\reference" node gallery/test/particle-editor-media.test.mjs
//
// 覆盖：
//   1. 固定版本 checkout：git HEAD == PINNED_COMMIT；deploy/ 必需文件存在；3 个 runtime 文件 sha256 与审计记录一致；
//      catalog 许可 MIT / verified；
//   2. media index 契约：project{repo,commit,license,licenseText,attribution} / generator / generation（深链、
//      视口、裁剪、采样、configUpgrade 说明）/ assets 字段齐全；JSON 无时间戳字段且按 LF 契约与生成器输出一致；
//   3. 20 个 UID 与 catalog/references.json 的 20 条 effects 一一对应（sourceId 顺序、uid、name、sourcePath、
//      runtimeSourcePath 官方深链、catalog previewUrl 对齐、sourceSha256 与固定版本 config 一致）；
//   4. PNG 帧条：宽 = frames*width、高 = height，无 tIME/tEXt 块，文件字节 == index.bytes，逐帧解码重算 frameHashes；
//   5. 真实动画：每帧都有内容像素（与 #1a1220 背景不同）、全部帧非空、帧哈希 ≥2 种、首/中/末帧非空；
//      采样口径与 MODES/fps/帧数/loop/预跑步数一致（一次性特效采样到粒子消亡）；
//   6. 许可全文与固定版本 LICENSE（LF）一致；attribution 含 MIT/CloudKid/烘焙脚本/Google Analytics 拦截说明；
//      generation.configUpgrade 说明 legacy config 与 upgradeConfig() 的实际加载路径（PIXI v3.0.9）；
//   7. coverage：20 个候选 UID 全部有 media 或 blocked 结论；media 条目 checkedInputs 文件存在且 sha256/bytes 与
//      固定版本一致、observed 含实际播放证据；blocked 条目（若有）必须有具体 reason + checkedInputs + previewUrl + observed；
//   8. 20 条帧条合计 ≤ 3 MiB；单项字节与磁盘一致；
//   9. 烘焙可重复：spawn gallery/tools/bake-particle-editor-media.mjs --check，断言退出码 0 且输出 "check ok"。
//
// 证据写入 work/tmp/particle-editor/（已 gitignore）。

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  BAKER_CMD,
  BUDGET_BYTES,
  CHECKOUT_ENV,
  COVERAGE_FILE,
  GENERATOR,
  HEIGHT,
  INDEX_FILE,
  LICENSE_ID,
  MAX_FPS,
  MAX_FRAMES,
  MAX_WIDTH,
  MEDIA_DIR,
  MIN_CONTENT_PIXELS,
  MIN_FPS,
  MODES,
  MODULE_ROOT,
  PINNED_COMMIT,
  PROJECT_ID,
  REPO,
  RUNTIME_FILES,
  SEED,
  SIM_HZ,
  WIDTH,
  contentPixels,
  decodeStripFile,
  expectedJson,
  fileCheck,
  normalizeLfText,
  planForPreset,
  pngChunks,
  readCatalogEffects,
  readPresetConfigs,
  verifyCheckout,
} from "../tools/bake-particle-editor-media.mjs";

const ROOT = MODULE_ROOT;
const EVIDENCE_DIR = join(ROOT, "work", "tmp", "particle-editor");
const MAX_FRAME_BYTES = WIDTH * HEIGHT * 4;

// ---- 参数：--checkout <dir> 或 PARTICLE_EDITOR_CHECKOUT --------------------

function parseCheckoutArg(argv) {
  let checkoutDir;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--checkout" || argv[i] === "--checkout-dir") {
      checkoutDir = argv[++i];
      if (!checkoutDir || checkoutDir.startsWith("--")) {
        console.error("[particle-editor.test] --checkout 需要一个目录参数");
        process.exit(2);
      }
    } else if (argv[i] === "--help" || argv[i] === "-h") {
      console.log(`用法：node gallery/test/particle-editor-media.test.mjs [--checkout <共享 refs 父目录或 ${PROJECT_ID} 目录>]`);
      process.exit(0);
    } else {
      console.error(`[particle-editor.test] 未知参数：${argv[i]}`);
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

const readText = (file) => normalizeLfText(readFileSync(file, "utf8"));

// ---- 固定版本与产物加载（失败直接给修复命令） -----------------------------

const checkoutArg = parseCheckoutArg(process.argv.slice(2));
mkdirSync(EVIDENCE_DIR, { recursive: true });

let checkout;
let index;
let coverage;
let catalog;
let presetConfigs;
try {
  checkout = await verifyCheckout({ root: ROOT, checkoutDir: checkoutArg });
  catalog = readCatalogEffects({ root: ROOT });
  presetConfigs = readPresetConfigs(checkout.dir);
  const indexPath = join(ROOT, INDEX_FILE);
  const coveragePath = join(ROOT, COVERAGE_FILE);
  assert(existsSync(indexPath), `缺少 ${INDEX_FILE}；先运行 ${BAKER_CMD}`);
  assert(existsSync(coveragePath), `缺少 ${COVERAGE_FILE}；先运行 ${BAKER_CMD}`);
  index = JSON.parse(readText(indexPath));
  coverage = JSON.parse(readText(coveragePath));
} catch (err) {
  console.error(`[particle-editor.test] 失败：${String((err && err.message) || err)}`);
  console.error(
    `\n[particle-editor.test] 需要固定版本 particle-editor 检出与已烘焙产物。准备：\n` +
      `  ${BAKER_CMD} --checkout "<共享 refs 父目录>"\n` +
      `  或指定 ${CHECKOUT_ENV}="<共享 refs 父目录>"，再运行本测试。`
  );
  process.exit(1);
}

const assets = Array.isArray(index.assets) ? index.assets : [];
const assetByUid = new Map(assets.map((asset) => [asset.uid, asset]));
const assetBySource = new Map(assets.map((asset) => [asset.sourceId, asset]));
const blocked = Array.isArray(coverage.entries) ? coverage.entries : [];
const media = Array.isArray(coverage.media) ? coverage.media : [];
const evidence = {
  project: PROJECT_ID,
  checkout: { dir: checkout.dir, commit: checkout.commit, pinned: PINNED_COMMIT },
  generatedBy: GENERATOR,
  checks: results,
};

// ---- 1. 固定版本 checkout / runtime SHA / catalog 许可 ---------------------

await run("checkout HEAD == 固定版本，runtime 文件 sha256 与审计一致", () => {
  assertEqual(checkout.commit, PINNED_COMMIT, "checkout HEAD");
  for (const runtime of RUNTIME_FILES) {
    const check = fileCheck(checkout.dir, runtime.path);
    assert(check.exists, `${runtime.path} 不存在`);
    assertEqual(check.sha256, runtime.sha256, `${runtime.path} sha256`);
  }
  for (const file of ["deploy/index.html", "deploy/assets/config/config.json", "deploy/assets/js/main.js", "deploy/assets/js/libraries.js", "LICENSE"]) {
    assert(existsSync(join(checkout.dir, file)), `固定版本缺 ${file}`);
  }
  assertEqual(catalog.project.id, PROJECT_ID, "catalog 项目 id");
  assert(catalog.project.license && catalog.project.license.spdx === LICENSE_ID, `catalog 许可应为 ${LICENSE_ID}`);
  assertEqual(catalog.project.commit, PINNED_COMMIT, "catalog commit");
  return `${checkout.commit.slice(0, 12)} · ${RUNTIME_FILES.length} 个 runtime sha256 命中`;
});

// ---- 2. media index 契约与 generation 口径 ---------------------------------

await run("media index 结构与 generation 口径完整（深链/裁剪/采样/configUpgrade）", () => {
  assertEqual(index.projectId, PROJECT_ID, "projectId");
  assertEqual(index.project.repo, REPO, "project.repo");
  assertEqual(index.project.commit, PINNED_COMMIT, "project.commit");
  assertEqual(index.project.license, LICENSE_ID, "project.license");
  assertEqual(index.generator, GENERATOR, "generator");
  const generation = index.generation || {};
  assertEqual(generation.width, WIDTH, "generation.width");
  assertEqual(generation.height, HEIGHT, "generation.height");
  assertEqual(generation.maxWidth, MAX_WIDTH, "generation.maxWidth");
  assertEqual(generation.maxFrames, MAX_FRAMES, "generation.maxFrames");
  assertEqual(generation.simHz, SIM_HZ, "generation.simHz");
  assertEqual(generation.seed, SEED, "generation.seed");
  assertEqual(generation.budgetBytes, BUDGET_BYTES, "generation.budgetBytes");
  assertDeepEqual(generation.fps, { loop: 12, oneShot: 15 }, "generation.fps");
  for (const key of ["method", "deepLink", "serve", "wait", "crop", "configUpgrade", "sampling", "scaling", "background", "png", "frameHash"]) {
    assert(typeof generation[key] === "string" && generation[key].length > 0, `generation.${key} 缺失`);
  }
  assert(/deploy\/index\.html#<presetId>/.test(generation.deepLink), "generation.deepLink 记录官方 #<presetId> 深链");
  assert(/800×500/.test(generation.crop), "generation.crop 记录 800×500 粒子画布");
  assert(/bounding rect/.test(generation.crop), "generation.crop 记录 bounding rect");
  assert(/127\.0\.0\.1/.test(generation.serve), "generation.serve 记录本地静态服务器");
  assert(/Google Analytics/.test(generation.serve), "generation.serve 记录 Analytics 外链拦截");
  assert(/particleCount>0/.test(generation.wait), "generation.wait 记录等待粒子播放的条件");
  assert(/upgradeConfig/.test(generation.configUpgrade), "generation.configUpgrade 说明 upgradeConfig() 关系");
  assert(/PIXI v3\.0\.9/.test(generation.configUpgrade), "generation.configUpgrade 记录实际运行时 PIXI v3.0.9");
  assert(/legacy/.test(generation.configUpgrade), "generation.configUpgrade 说明 legacy config 实际加载路径");
  assert(Array.isArray(generation.externalRequestsBlocked), "generation.externalRequestsBlocked");
  assert(generation.externalRequestsBlocked.some((url) => /google-analytics\.com/.test(url)), "应记录被拦截的 Google Analytics 请求");
  const json = readText(join(ROOT, INDEX_FILE));
  for (const marker of ['"generatedAt"', '"timestamp"', '"date"', '"builtAt"']) {
    assert(!json.includes(marker), `media index 不应包含时间戳字段 ${marker}`);
  }
  assertEqual(normalizeLfText(json), expectedJson(index), "media index 应按 LF 契约与生成器输出一致");
  assertEqual(index.project.licenseText, readText(join(checkout.dir, "LICENSE")), "licenseText 应等于固定版本 LICENSE 全文（LF）");
  for (const keyword of ["The MIT License (MIT)", "Copyright (c) 2015 CloudKid", "Permission is hereby granted"]) {
    assert(index.project.licenseText.includes(keyword), `licenseText 缺关键词 ${keyword}`);
  }
  for (const keyword of ["MIT", "CloudKid", "bake-particle-editor-media.mjs", "Google Analytics", "stemkoski"]) {
    assert(index.project.attribution.includes(keyword), `attribution 应含 ${keyword}`);
  }
  return `${Object.keys(index).join("/")} · generation ${Object.keys(generation).length} 字段`;
});

// ---- 3. 20 个 UID 与 catalog 一一对应 -------------------------------------

await run("20 个 UID 与 catalog effects 一一对应（顺序/name/sourcePath/深链/previewUrl/sourceSha）", () => {
  assertEqual(catalog.effects.length, MODES.length, "catalog effects 条数");
  assertEqual(assets.length + blocked.length, MODES.length, "media + blocked 应覆盖 20 个候选");
  assertEqual(assets.length, MODES.length - blocked.length, "media 条数");
  const expectedOrder = MODES.filter((mode) => assetBySource.has(mode.sourceId)).map((mode) => mode.sourceId);
  assertDeepEqual(assets.map((asset) => asset.sourceId), expectedOrder, "assets 顺序 = MODES 顺序（跳过 blocked）");
  for (const effect of catalog.effects) {
    const uid = `${PROJECT_ID}:${effect.id}`;
    const asset = assetByUid.get(uid);
    const blockedEntry = blocked.find((entry) => entry.uid === uid);
    assert(asset || blockedEntry, `${uid} 既没有 media 也没有 blocked 结论`);
    if (!asset) continue;
    assertEqual(asset.uid, uid, `${effect.id}: uid`);
    assertEqual(asset.name, effect.name, `${effect.id}: name 取 catalog`);
    assertEqual(asset.sourcePath, `deploy/assets/config/${effect.id}.json`, `${effect.id}: sourcePath`);
    assertEqual(asset.sourceSha256, fileCheck(checkout.dir, asset.sourcePath).sha256, `${effect.id}: sourceSha256 = 固定版本 config sha256`);
    assertEqual(asset.runtimeSourcePath, `deploy/index.html#${effect.id}`, `${effect.id}: runtimeSourcePath 官方深链`);
    assertEqual(asset.previewUrl, effect.previewUrl, `${effect.id}: previewUrl 取 catalog`);
    assertEqual(asset.file, `${MEDIA_DIR}/${effect.id}.png`, `${effect.id}: file 路径`);
    assertEqual(asset.loop, MODES.find((mode) => mode.sourceId === effect.id).loop, `${effect.id}: loop 取 MODES`);
    assert(asset.render && asset.render.kind === "pixi-canvas2d-emitter", `${effect.id}: render.kind`);
    assertEqual(asset.render.editorDeepLink, `deploy/index.html#${effect.id}`, `${effect.id}: render.editorDeepLink`);
    assertDeepEqual(asset.render.canvasRect, [0, 0, 800, 500], `${effect.id}: #webgl canvas rect`);
    assertDeepEqual(asset.render.canvas, [800, 500], `${effect.id}: 粒子画布 800×500`);
    assert(Array.isArray(asset.render.viewport) && asset.render.viewport.length === 2, `${effect.id}: render.viewport`);
  }
  // 官方 deploy 构建里 fountain 没有 catalog previewUrl（官网旧构建缺该 preset），但固定版本 config.json 注册了它，
  // 本地深链可播放；catalog previewUrl=null 应在 media index 里保持 null。
  const fountain = assetByUid.get(`${PROJECT_ID}:fountain`);
  assert(fountain, "fountain 应有 media（固定版本 deploy/assets/config/config.json 已注册）");
  assertEqual(fountain.previewUrl, null, "fountain 官方 previewUrl 为 null（官网构建未含），不应编造");
  assertEqual(presetConfigs.registry.emitters.length, MODES.length, "deploy config.json 注册 preset 数");
  return `${assets.length} media / ${blocked.length} blocked · ${catalog.effects.map((effect) => effect.id).join(" / ")}`;
});

// ---- 4. PNG 帧条尺寸 / 编码 / 帧哈希 -------------------------------------

const decoded = new Map();

await run("PNG 尺寸 = frames×width、字节/colorType/块类型与 index 一致，逐帧 frameHashes 重算一致", () => {
  for (const asset of assets) {
    const mode = MODES.find((candidate) => candidate.sourceId === asset.sourceId);
    assertEqual(asset.width, WIDTH, `${asset.sourceId}: width`);
    assertEqual(asset.height, HEIGHT, `${asset.sourceId}: height`);
    assert(asset.width <= MAX_WIDTH, `${asset.sourceId}: 帧宽超过 ${MAX_WIDTH}`);
    assertEqual(asset.fps, mode.fps, `${asset.sourceId}: fps 取 MODES`);
    assert(asset.fps >= MIN_FPS && asset.fps <= MAX_FPS, `${asset.sourceId}: fps=${asset.fps} 超出 8–15`);
    assert(Number.isInteger(asset.frames) && asset.frames >= 2 && asset.frames <= MAX_FRAMES, `${asset.sourceId}: frames=${asset.frames} 超出 2..${MAX_FRAMES}`);
    assertEqual(asset.duration, asset.frames / asset.fps, `${asset.sourceId}: duration = frames/fps`);
    const file = join(ROOT, asset.file);
    assert(existsSync(file), `${asset.sourceId}: 缺少 ${asset.file}`);
    const buffer = readFileSync(file);
    assertEqual(buffer.length, asset.bytes, `${asset.sourceId}: 磁盘字节`);
    assertEqual(buffer.length, statSync(file).size, `${asset.sourceId}: stat 字节`);
    const chunks = pngChunks(buffer);
    const allowed = ["IHDR", "PLTE", "IDAT", "IEND"];
    assertDeepEqual(chunks.map((chunk) => chunk.type), chunks.filter((chunk) => allowed.includes(chunk.type)).map((chunk) => chunk.type), `${asset.sourceId}: PNG 不允许 tIME/tEXt 等块`);
    const parsed = decodeStripFile(buffer, { width: WIDTH, height: HEIGHT, frames: asset.frames });
    assertEqual(parsed.info.colorType, asset.colorType, `${asset.sourceId}: colorType`);
    assert(asset.colorType === 2 || asset.colorType === 3, `${asset.sourceId}: colorType 应为 2/3`);
    assertEqual(asset.frameHashes.length, asset.frames, `${asset.sourceId}: frameHashes 数量`);
    const recomputed = parsed.stats.map((stat) => stat.hash);
    assertDeepEqual(recomputed, asset.frameHashes, `${asset.sourceId}: 解码帧哈希与 index 一致`);
    for (const frame of parsed.frames) assertEqual(frame.length, MAX_FRAME_BYTES, `${asset.sourceId}: 帧字节数`);
    decoded.set(asset.sourceId, parsed);
  }
  return `${assets.length} 条 PNG 尺寸/字节/块类型/frameHashes 全部核对`;
});

// ---- 5. 真实动画：内容像素 + 帧间差异 + 采样口径 ---------------------------

await run("全部帧都有内容像素、≥2 帧不同，首/中/末帧非空，采样口径与 MODES 一致", () => {
  const metrics = {};
  for (const asset of assets) {
    const parsed = decoded.get(asset.sourceId);
    const mode = MODES.find((candidate) => candidate.sourceId === asset.sourceId);
    const plan = planForPreset(mode);
    const content = parsed.frames.map((frame) => contentPixels(frame));
    const minContent = Math.min(...content);
    const distinct = new Set(asset.frameHashes).size;
    assert(minContent >= MIN_CONTENT_PIXELS, `${asset.sourceId}: 最空帧内容像素 ${minContent} < ${MIN_CONTENT_PIXELS}（存在空帧）`);
    assert(distinct >= 2, `${asset.sourceId}: 只有 ${distinct} 种不同帧`);
    const picks = { first: 0, mid: Math.floor(asset.frames / 2), last: asset.frames - 1 };
    for (const [label, frameIndex] of Object.entries(picks)) {
      assert(content[frameIndex] > 0, `${asset.sourceId}: ${label} 帧为空`);
    }
    // 采样口径：帧数/fps/预跑步数/总步数与 MODES 推导的计划一致（一次性特效允许提前结束，帧数 ≤ 计划）。
    if (mode.loop) {
      assertEqual(asset.frames, plan.fixedFrames, `${asset.sourceId}: loop 类帧数应为 ${plan.fixedFrames}`);
      assertEqual(asset.render.leadSteps, plan.leadSteps, `${asset.sourceId}: leadSteps`);
      assertEqual(asset.frames, 24, `${asset.sourceId}: loop 类 24 帧`);
      assertEqual(asset.render.trimmedEmptyFrames.leading, 0, `${asset.sourceId}: loop 类不应裁掉首帧`);
      assertEqual(asset.render.trimmedEmptyFrames.trailing, 0, `${asset.sourceId}: loop 类不应裁掉尾帧`);
      assert(asset.render.finalParticleCount > 0, `${asset.sourceId}: loop 类结束时应有粒子在飞`);
    } else {
      assert(asset.frames <= plan.fixedFrames || plan.fixedFrames === null, `${asset.sourceId}: 一次性帧数超上限`);
      assert(asset.render.leadSteps === 0, `${asset.sourceId}: 一次性特效不预跑`);
      assert(asset.render.finalParticleCount === 0, `${asset.sourceId}: 一次性特效应采样到粒子全部消亡（final=${asset.render.finalParticleCount}）`);
      assertEqual(asset.render.trimmedEmptyFrames.leading, 0, `${asset.sourceId}: 一次性特效不应裁掉首帧`);
    }
    assert(asset.render.sampledSteps >= asset.render.leadSteps + asset.frames * plan.captureEvery - plan.captureEvery, `${asset.sourceId}: sampledSteps 覆盖全部采样帧`);
    assert(asset.render.frameParticleCounts.length >= asset.frames, `${asset.sourceId}: frameParticleCounts 数量`);
    metrics[asset.sourceId] = {
      frames: asset.frames,
      fps: asset.fps,
      loop: asset.loop,
      distinct,
      minContent,
      maxContent: Math.max(...content),
      firstContent: content[0],
      midContent: content[picks.mid],
      lastContent: content[picks.last],
      finalParticleCount: asset.render.finalParticleCount,
    };
  }
  evidence.frameMetrics = metrics;
  return Object.entries(metrics)
    .map(([sourceId, metric]) => `${sourceId} ${metric.frames}f/${metric.fps}fps 内容≥${metric.minContent}px`)
    .join(" · ");
});

// ---- 6. coverage：20 个候选 UID 逐条处置 + 证据 ---------------------------

await run("coverage 覆盖 20 个候选 UID（media 证据 + blocked 空集），checkedInputs 与固定版本一致", () => {
  assertEqual(coverage.projectId, PROJECT_ID, "coverage projectId");
  assertEqual(coverage.generator, GENERATOR, "coverage generator");
  assertDeepEqual(coverage.summary, { candidates: MODES.length, media: media.length, blocked: blocked.length }, "coverage.summary");
  assertEqual(coverage.checkout.commit, PINNED_COMMIT, "coverage checkout commit");
  assert(coverage.externalRequestsBlocked.some((url) => /google-analytics\.com/.test(url)), "coverage 记录被拦截的 Analytics 请求");
  const mediaByUid = new Map(media.map((entry) => [entry.uid, entry]));
  const blockedByUid = new Map(blocked.map((entry) => [entry.uid, entry]));
  assertEqual(mediaByUid.size + blockedByUid.size, MODES.length, "coverage 处置 UID 总数");
  for (const effect of catalog.effects) {
    const uid = `${PROJECT_ID}:${effect.id}`;
    const mediaEntry = mediaByUid.get(uid);
    const blockedEntry = blockedByUid.get(uid);
    assert(!!mediaEntry !== !!blockedEntry, `${uid}: 必须且只能有 media/blocked 一种结论`);
    if (mediaEntry) {
      const asset = assetByUid.get(uid);
      assert(asset, `${uid}: media 结论应有 media index 资产`);
      assertEqual(mediaEntry.outcome, "media", `${uid}: outcome`);
      assertEqual(mediaEntry.file, asset.file, `${uid}: file`);
      assertEqual(mediaEntry.frames, asset.frames, `${uid}: frames`);
      assertEqual(mediaEntry.bytes, asset.bytes, `${uid}: bytes`);
      assertEqual(mediaEntry.localDeepLink, `deploy/index.html#${effect.id}`, `${uid}: localDeepLink`);
      assertEqual(mediaEntry.previewUrl, effect.previewUrl, `${uid}: previewUrl`);
      assert(Array.isArray(mediaEntry.checkedInputs) && mediaEntry.checkedInputs.length >= 4, `${uid}: checkedInputs 太少`);
      for (const input of mediaEntry.checkedInputs) {
        assert(input.exists === true, `${uid}: checkedInputs ${input.path} 应存在`);
        const onDisk = fileCheck(checkout.dir, input.path);
        assertEqual(input.bytes, onDisk.bytes, `${uid}: checkedInputs ${input.path} bytes`);
        assertEqual(input.sha256, onDisk.sha256, `${uid}: checkedInputs ${input.path} sha256`);
      }
      const observed = mediaEntry.observed || {};
      assertEqual(observed.particlesPlayed, true, `${uid}: observed.particlesPlayed`);
      assert(typeof observed.waitCondition === "string" && observed.waitCondition.length > 0, `${uid}: observed.waitCondition`);
      assertDeepEqual(observed.canvasRect, { x: 0, y: 0, width: 800, height: 500 }, `${uid}: observed.canvasRect`);
      assert(Array.isArray(observed.viewport) && observed.viewport.every((value) => value > 0), `${uid}: observed.viewport`);
      assertEqual(observed.hash, `#${effect.id}`, `${uid}: observed.hash`);
      assertEqual(observed.activeDisplayIsWebGL, true, `${uid}: 官方深链默认 WebGL 渲染器`);
    } else {
      assertEqual(blockedEntry.outcome, "blocked", `${uid}: outcome 应为 blocked`);
      assert(typeof blockedEntry.reason === "string" && blockedEntry.reason.length >= 12, `${uid}: blocked reason 太短`);
      assert(!/未烘焙|未内置运行时/.test(blockedEntry.reason), `${uid}: blocked reason 不得以未烘焙/未内置运行时为由`);
      assert(Array.isArray(blockedEntry.checkedInputs) && blockedEntry.checkedInputs.length > 0, `${uid}: blocked checkedInputs`);
      for (const input of blockedEntry.checkedInputs) {
        assert(typeof input.path === "string" && typeof input.exists === "boolean", `${uid}: blocked checkedInputs 条目格式`);
        if (input.exists) assert(/^[0-9a-f]{64}$/.test(input.sha256 || ""), `${uid}: blocked checkedInputs sha256`);
      }
      assert(blockedEntry.previewUrl !== undefined, `${uid}: blocked previewUrl 字段`);
      assert(blockedEntry.observed && typeof blockedEntry.observed === "object", `${uid}: blocked observed`);
    }
  }
  evidence.coverage = { media: media.length, blocked: blocked.length, externalRequestsBlocked: coverage.externalRequestsBlocked };
  return `${media.length} media / ${blocked.length} blocked · checkedInputs 全量 sha256 命中`;
});

// ---- 7. 字节预算 ----------------------------------------------------------

await run(`20 条帧条合计 ≤ ${(BUDGET_BYTES / 1024 / 1024).toFixed(0)} MiB，单项字节与 index 一致`, () => {
  let total = 0;
  let max = { sourceId: null, bytes: 0 };
  for (const asset of assets) {
    total += asset.bytes;
    if (asset.bytes > max.bytes) max = { sourceId: asset.sourceId, bytes: asset.bytes };
  }
  const diskTotal = assets.reduce((sum, asset) => sum + statSync(join(ROOT, asset.file)).size, 0);
  assertEqual(diskTotal, total, "磁盘文件总字节与 index.bytes 之和");
  assert(total <= BUDGET_BYTES, `合计 ${total} 字节超过预算 ${BUDGET_BYTES}（3 MiB）`);
  evidence.totalBytes = total;
  evidence.budgetBytes = BUDGET_BYTES;
  evidence.largestAsset = max;
  return `${(total / 1024).toFixed(1)} KiB / ${(BUDGET_BYTES / 1024).toFixed(0)} KiB（最大 ${max.sourceId} ${(max.bytes / 1024).toFixed(1)} KiB）`;
});

// ---- 8. 烘焙可重复：--check ----------------------------------------------

function runBakeCheck({ checkoutDir, timeoutMs = 300000 } = {}) {
  return new Promise((resolvePromise) => {
    const args = [join(ROOT, "gallery", "tools", "bake-particle-editor-media.mjs"), "--check"];
    if (checkoutDir) args.push("--checkout", checkoutDir);
    const child = spawn(process.execPath, args, {
      cwd: ROOT,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk.toString("utf8")));
    child.stderr.on("data", (chunk) => (stderr += chunk.toString("utf8")));
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      resolvePromise({ code: null, timedOut: true, stdout, stderr });
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ code, timedOut: false, stdout, stderr });
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolvePromise({ code: null, timedOut: false, stdout, stderr: stderr + String(error) });
    });
  });
}

await run("烘焙可重复：bake-particle-editor-media --check 逐字节一致（exit 0）", async () => {
  const checkoutDir = checkoutArg || process.env[CHECKOUT_ENV] || checkout.dir;
  const started = performance.now();
  const result = await runBakeCheck({ checkoutDir });
  const tail = (result.stdout + result.stderr).trim().split(/\r?\n/).slice(-4).join("\n");
  assert(!result.timedOut, `--check 超时（>300s）：\n${tail}`);
  assertEqual(result.code, 0, `--check 退出码（输出尾部：\n${tail}）`);
  assert(result.stdout.includes("check ok"), `--check 输出应包含 "check ok"，实际尾部：\n${tail}`);
  assert(result.stdout.includes("static ok"), `--check 应先做静态校验（输出尾部：\n${tail}）`);
  assert(result.stdout.includes(`${assets.length} 个 PNG`), `--check 应核对 ${assets.length} 个 PNG（输出尾部：\n${tail}）`);
  const chromeLine = (result.stdout.match(/\[bake-particle-editor-media\] headless Chrome .*/) || [])[0] || "";
  assert(chromeLine.length > 0, `--check 应打印实际使用的 headless Chrome（输出尾部：\n${tail}）`);
  evidence.bakeCheck = {
    command: `${BAKER_CMD} --check --checkout "<checkout>"`,
    chrome: chromeLine,
    ms: Math.round(performance.now() - started),
    outputTail: tail,
  };
  return `exit 0 · ${((performance.now() - started) / 1000).toFixed(1)}s · ${chromeLine.replace(/^\[bake-particle-editor-media\] /, "")}`;
});

// ---- 汇总与证据 -----------------------------------------------------------

evidence.summary = {
  commit: checkout.commit,
  project: PROJECT_ID,
  assets: assets.map((asset) => ({
    uid: asset.uid,
    frames: asset.frames,
    fps: asset.fps,
    duration: asset.duration,
    bytes: asset.bytes,
    colorType: asset.colorType,
    loop: asset.loop,
    deepLink: asset.runtimeSourcePath,
    sourceHash: asset.sourceSha256.slice(0, 16),
    firstHash: asset.frameHashes[0],
    lastHash: asset.frameHashes[asset.frameHashes.length - 1],
  })),
  totalBytes: assets.reduce((sum, asset) => sum + asset.bytes, 0),
  budgetBytes: BUDGET_BYTES,
  blocked: blocked.length,
  failed,
};
writeFileSync(join(EVIDENCE_DIR, "particle-editor-test-evidence.json"), JSON.stringify(evidence, null, 1) + "\n");
writeFileSync(
  join(EVIDENCE_DIR, "particle-editor-test.log"),
  results.map((result) => `${result.ok ? "PASS" : "FAIL"}\t${result.name}\t${result.ok ? result.detail || "" : result.error}\t${result.ms}ms`).join("\n") + "\n"
);

console.log(`\n[particle-editor.test] ${results.length - failed}/${results.length} 项通过`);
console.log("[particle-editor.test] 证据：work/tmp/particle-editor/particle-editor-test-evidence.json + particle-editor-test.log");
if (failed) {
  console.error(`[particle-editor.test] 失败 ${failed} 项`);
  process.exit(1);
}
console.log("[particle-editor.test] OK");