#!/usr/bin/env node
// 「新增特效必须同步接入画廊」交付覆盖门禁的单元测试。
//
//   node gallery/test/effect-coverage.test.mjs
//
// 覆盖：
//   1. 当前交付源文件 → 画廊条目 → 最终清单全部互相覆盖；数量由实际源文件/注册表/清单推导；
//      额外保留三个斜俯视 UID 的具体行为回归；
//   2. 故意漏登记（删掉画廊条目 / 注册表漏掉样板 / 新增未登记源文件）必须失败；
//   3. 重复 UID 必须失败；
//   4. 没有有效可播资产（preview 降级、live 缺失、离线帧缺失/空 src/外链/空内嵌/无运行时引用）必须失败，
//      真实本地图集与有效内嵌 PNG 帧必须通过；
//   5. 横版关联自引用 / 指向斜俯视 / 指向不可播条目必须失败；
//   6. 实时引用串用其他播放器必须失败（pixel/cartoon/oblique 各一例）；
//   7. 最终清单降级、删引用、live 引用不符必须失败；
//   8. 研究原型排除项必须指向真实文件（避免排除规则悄悄失效）。
//
// Node 没有 import map：任务 23 的 afterimage 样板 import 仓库 fx/ 时使用沙箱布局
// "../../core/index.js"，这里用 module hooks 解析到 runtime/core（与 work/oblique/samples/test.mjs 一致）。

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerHooks } from "node:module";
import { deflateSync } from "node:zlib";

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), "..", ".."));
const RUNTIME_CORE_URL = new URL("../../runtime/core/index.js", import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    if (specifier.endsWith("core/index.js") && parent.includes("/fx/") && !parent.includes("/vendor/")) {
      return { url: RUNTIME_CORE_URL, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { RESEARCH_ONLY_SOURCES, discoverEffectSources, validateEffectCoverage } = await import("../lib/effect-coverage.mjs");
const obliqueRegistry = await import("../sources/oblique.mjs");
const { samplesById } = await import(pathToFileURL(join(ROOT, "work", "oblique", "samples", "index.mjs")).href);

const MANIFEST_PATH = join(ROOT, "gallery", "manifest.json");
if (!existsSync(MANIFEST_PATH)) {
  console.error(`[effect-coverage] missing ${MANIFEST_PATH}; run "node gallery/build.mjs" first`);
  process.exit(2);
}
const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    const detail = fn();
    passed++;
    console.log("  ✔ " + name + (detail ? "  " + detail : ""));
  } catch (err) {
    failures.push(name + ": " + (err && err.message ? err.message : String(err)));
    console.error("  ✘ " + name + "\n      " + (err && err.stack ? err.stack.split("\n").slice(0, 4).join("\n      ") : err));
  }
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const discovery = discoverEffectSources({ root: ROOT });

// 运行时引用桩：从当前清单推导（id/index 与执行顺序一致），用于验证「引用必须对应当前 UID 的实际播放器」。
function buildRuntime() {
  const pixelfx = [];
  const style = { canvas2d: [], webgl2: [] };
  for (const entry of manifest.effects) {
    const live = entry.live;
    if (!live) continue;
    if (live.kind === "pixelfx") pixelfx[live.index] = { id: entry.sourceId, mod: { meta: {} }, draw() {} };
    else if (live.kind === "style") style[live.source][live.index] = { id: entry.sourceId, create() { return { render() {}, dispose() {} }; } };
  }
  return {
    pixelfx: { effects: pixelfx },
    style,
    oblique: { samplesById, createObliqueScene() { return {}; } },
    offline: {},
  };
}
const baseRuntime = buildRuntime();

// 真实离线媒体正例：取一个已发布且确实存在的外置帧条 PNG。
const realMedia = (() => {
  for (const file of ["media-beanfx.json", "media-pixelbolt.json", "media-proton.json", "media-three.json"]) {
    const abs = join(ROOT, "gallery", "sources", file);
    if (!existsSync(abs)) continue;
    const index = JSON.parse(readFileSync(abs, "utf8"));
    const asset = (index.assets || []).find((item) => item.file && existsSync(join(ROOT, item.file)));
    if (asset) {
      return {
        src: asset.file.replace(/^gallery\//, ""),
        width: asset.width,
        height: asset.height,
        frames: asset.frames,
        fps: asset.fps,
        duration: asset.duration,
      };
    }
  }
  throw new Error("找不到已发布的真实离线图集用于正例");
})();

// 真实内嵌 PNG 正例：原 8 条 Codex 代表预览之一（data URL 由真实 PNG 文件生成）。
const realEmbedded = (() => {
  const index = JSON.parse(readFileSync(join(ROOT, "gallery", "previews", "pixel-vfx-codex", "index.json"), "utf8"));
  const asset = index.assets.find((item) => existsSync(join(ROOT, item.file)));
  if (!asset) throw new Error("找不到真实内嵌预览 PNG 用于正例");
  return { ...asset, dataUrl: `data:image/png;base64,${readFileSync(join(ROOT, asset.file)).toString("base64")}` };
})();

const baseArgs = {
  sources: discovery.sources,
  registry: { path: obliqueRegistry.REGISTRY_PATH, entries: obliqueRegistry.entries },
  effects: manifest.effects,
  samplesById,
  manifestEffects: manifest.effects,
  discoveryErrors: discovery.errors,
  exclusions: discovery.exclusions,
  runtime: baseRuntime,
  root: ROOT,
};

function codes(errors) {
  return new Set(errors.map((item) => item.code));
}
function expectCode(errors, code, label) {
  const found = codes(errors);
  assert(found.has(code), `${label}: expected error code "${code}", got [${[...found].join(", ") || "none"}]`);
  return [...found].join(",");
}
function errorsFor(errors, uid) {
  return errors.filter((item) => item.where === uid);
}
function mutate(uid, overrides, { mutateManifestEffects = true, runtime = baseRuntime, samples = samplesById } = {}) {
  const effects = manifest.effects.map((entry) => (entry.uid === uid ? { ...entry, ...overrides } : entry));
  return {
    ...baseArgs,
    effects,
    manifestEffects: mutateManifestEffects ? effects : null,
    runtime,
    samplesById: samples,
  };
}
function offlineEffect(uid, offline, { runtimeOffline = null } = {}) {
  const runtime = { ...baseRuntime, offline: runtimeOffline || {} };
  const effects = manifest.effects.map((entry) =>
    entry.uid === uid ? { ...entry, preview: "offline", live: undefined, playback: undefined, offline } : entry
  );
  return { ...baseArgs, effects, manifestEffects: null, runtime };
}
const runtimeOfflineFor = (asset) => ({
  embedded: !!asset.embedded,
  src: asset.src,
  width: asset.width,
  height: asset.height,
  frames: asset.frames,
  fps: asset.fps,
  duration: asset.duration,
  loop: asset.loop === true,
});

// 测试用索引色 PNG：两帧、扫描线索引完全相同，仅 PLTE 调色板不同（解码像素颜色不同）。
function makeIndexedPng({ frameWidth = 2, frameHeight = 2, frames = 2, palette = [[255, 0, 0], [0, 0, 255]] } = {}) {
  const width = frameWidth * frames;
  const height = frameHeight;
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width);
    for (let x = 0; x < width; x++) row[1 + x] = (x + y) % frames;
    rows.push(row);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const output = Buffer.alloc(body.length + 8);
    output.writeUInt32BE(data.length);
    body.copy(output, 4);
    let crc = 0xffffffff;
    for (const byte of body) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    output.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
    return output;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 3;
  const plte = Buffer.from(palette.flat());
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("PLTE", plte),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return { png, dataUrl: "data:image/png;base64," + png.toString("base64"), width: frameWidth, height: frameHeight, frames, fps: 2, duration: frames / 2 };
}
function makeTestPng({ frameWidth = 8, frameHeight = 4, frames = 2, rgb = [200, 30, 30] } = {}) {
  const width = frameWidth * frames;
  const height = frameHeight;
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 4);
    for (let x = 0; x < width; x++) {
      row[1 + x * 4] = rgb[0];
      row[1 + x * 4 + 1] = rgb[1];
      row[1 + x * 4 + 2] = rgb[2];
      row[1 + x * 4 + 3] = 255;
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const output = Buffer.alloc(body.length + 8);
    output.writeUInt32BE(data.length);
    body.copy(output, 4);
    let crc = 0xffffffff;
    for (const byte of body) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    output.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
    return output;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return { png, dataUrl: "data:image/png;base64," + png.toString("base64"), width: frameWidth, height: frameHeight, frames, fps: 2, duration: frames / 2, embedded: true };
}

const OBLIQUE_UIDS = obliqueRegistry.entries.map((entry) => obliqueRegistry.obliqueUid(entry.sampleId));
const KNOWN_OBLIQUE = {
  "code-fx:oblique/heal-aoe": "pixelfx:holy/heal-aoe",
  "code-fx:oblique/fireball-throw": "pixelfx:moves/fireball-throw",
  "code-fx:oblique/afterimage-recall": "code-fx:melee/afterimage-recall",
};

check("当前交付源文件 / 注册表 / 播放器引用 / 最终清单全部互相覆盖（数量由实际输入推导）", () => {
  const result = validateEffectCoverage(baseArgs);
  assert(result.errors.length === 0, result.errors.slice(0, 8).map((item) => `${item.code}: ${item.message}`).join(" | "));
  const kinds = {};
  for (const source of result.expected) kinds[source.kind] = (kinds[source.kind] || 0) + 1;
  for (const [uid, original] of Object.entries(KNOWN_OBLIQUE)) {
    const entry = manifest.effects.find((item) => item.uid === uid);
    assert(entry, `当前交付缺少 ${uid}`);
    assert(entry.perspective === "oblique" && entry.preview === "live", `${uid}: perspective/preview 回归失败`);
    assert(entry.referenceEffectId === original, `${uid}: 横版原版关联 ${entry.referenceEffectId} != ${original}`);
    assert(OBLIQUE_UIDS.includes(uid), `${uid}: 未出现在斜俯视注册表推导出的 UID 列表`);
  }
  assert(kinds.pixel >= 7, `自研像素源文件 ${kinds.pixel} < 7`);
  assert(kinds.cartoon >= 2, `自研卡通源文件 ${kinds.cartoon} < 2`);
  assert(kinds.realistic >= 2, `自研写实源文件 ${kinds.realistic} < 2`);
  assert(kinds.oblique === obliqueRegistry.entries.length, `斜俯视源文件 ${kinds.oblique} != 注册表 ${obliqueRegistry.entries.length}`);
  assert(result.summary.registryEntries === obliqueRegistry.entries.length, `斜俯视注册表 ${result.summary.registryEntries} != 实际条目 ${obliqueRegistry.entries.length}`);
  return `${result.expected.length} sources（pixel ${kinds.pixel} / cartoon ${kinds.cartoon} / realistic ${kinds.realistic} / oblique ${kinds.oblique}）· registry ${result.summary.registryEntries} · manifest ${manifest.effects.length}`;
});

check("研究原型排除项指向真实文件（排除规则不会悄悄失效）", () => {
  assert(Array.isArray(RESEARCH_ONLY_SOURCES) && RESEARCH_ONLY_SOURCES.length === 1, `research-only exclusions ${RESEARCH_ONLY_SOURCES.length} != 1`);
  for (const item of RESEARCH_ONLY_SOURCES) {
    assert(existsSync(join(ROOT, item.sourcePath)), `exclusion source missing: ${item.sourcePath}`);
    assert(item.reason && item.reason.length > 10, `exclusion ${item.sourcePath} needs a written reason`);
  }
  assert(discovery.sources.every((source) => !RESEARCH_ONLY_SOURCES.some((item) => item.sourcePath === source.sourcePath)), "excluded prototype leaked into delivery sources");
  assert(discovery.exclusions.length === RESEARCH_ONLY_SOURCES.length, `discovery exclusions ${discovery.exclusions.length} != ${RESEARCH_ONLY_SOURCES.length}`);
  return RESEARCH_ONLY_SOURCES.map((item) => item.sourcePath).join(", ");
});

check("故意漏登记：删掉画廊条目 / 新增未登记源文件 / 注册表漏样板都必须失败", () => {
  const removed = manifest.effects.filter((entry) => entry.uid !== OBLIQUE_UIDS[0]);
  expectCode(validateEffectCoverage({ ...baseArgs, effects: removed, manifestEffects: removed }).errors, "missing-registration", "removed oblique entry");
  const ghost = {
    key: "pixel:test/ghost",
    kind: "pixel",
    projectId: "code-fx",
    sourceId: "test/ghost",
    id: "test/ghost",
    uid: "code-fx:test/ghost",
    sourcePath: "fx/test/ghost.js",
  };
  expectCode(validateEffectCoverage({ ...baseArgs, sources: [...discovery.sources, ghost] }).errors, "missing-registration", "unregistered fx source");
  const reduced = obliqueRegistry.entries.filter((entry) => entry.sampleId !== "afterimage-recall");
  expectCode(
    validateEffectCoverage({ ...baseArgs, registry: { path: obliqueRegistry.REGISTRY_PATH, entries: reduced } }).errors,
    "missing-registration",
    "unregistered oblique sample"
  );
  return "3 missing-registration cases";
});

check("重复 UID 必须失败", () => {
  const duplicate = { ...manifest.effects.find((entry) => entry.uid === OBLIQUE_UIDS[1]) };
  const result = validateEffectCoverage({ ...baseArgs, effects: [...manifest.effects, duplicate], manifestEffects: null });
  expectCode(result.errors, "duplicate-uid", "duplicate uid");
  return `${result.errors.length} errors`;
});

check("没有有效可播资产必须失败，真实本地图集/内嵌 PNG 帧必须通过", () => {
  const downgraded = manifest.effects.map((entry) =>
    entry.uid === OBLIQUE_UIDS[1] ? { ...entry, preview: "index", live: undefined } : entry
  );
  expectCode(validateEffectCoverage({ ...baseArgs, effects: downgraded, manifestEffects: downgraded }).errors, "missing-playable-asset", "downgraded preview");
  const externalOk = offlineEffect("code-fx:weather/cinder-drift", { embedded: false, ...realMedia, loop: false }, {
    runtimeOffline: { "code-fx:weather/cinder-drift": runtimeOfflineFor({ ...realMedia, embedded: false }) },
  });
  const externalProblem = errorsFor(validateEffectCoverage(externalOk).errors, "code-fx:weather/cinder-drift");
  assert(externalProblem.length === 0, "真实外置帧条应通过: " + externalProblem.map((item) => `${item.code}:${item.message}`).join(" | "));
  const embeddedOk = offlineEffect(
    "code-fx:weather/cinder-drift",
    { embedded: true, src: realEmbedded.dataUrl, width: realEmbedded.width, height: realEmbedded.height, frames: realEmbedded.frames, fps: realEmbedded.fps, duration: realEmbedded.duration, loop: false },
    { runtimeOffline: { "code-fx:weather/cinder-drift": runtimeOfflineFor({ embedded: true, src: realEmbedded.dataUrl, width: realEmbedded.width, height: realEmbedded.height, frames: realEmbedded.frames, fps: realEmbedded.fps, duration: realEmbedded.duration }) } }
  );
  const embeddedProblem = errorsFor(validateEffectCoverage(embeddedOk).errors, "code-fx:weather/cinder-drift");
  assert(embeddedProblem.length === 0, "真实内嵌 PNG 帧应通过: " + embeddedProblem.map((item) => `${item.code}:${item.message}`).join(" | "));
  const missingFile = offlineEffect("code-fx:weather/cinder-drift", { embedded: false, src: "media/beanfx/__missing_acceptance__.png", width: 240, height: 150, frames: 2, fps: 12, duration: 1 }, { runtimeOffline: {} });
  expectCode(errorsFor(validateEffectCoverage(missingFile).errors, "code-fx:weather/cinder-drift"), "missing-media", "missing local atlas");
  for (const src of ["", "https://example.invalid/frames.png", "data:image/png;base64,AAAA"]) {
    const bad = offlineEffect("code-fx:weather/cinder-drift", { embedded: false, src, width: 240, height: 150, frames: 2, fps: 12, duration: 1 }, { runtimeOffline: {} });
    expectCode(errorsFor(validateEffectCoverage(bad).errors, "code-fx:weather/cinder-drift"), "missing-media", `invalid src ${src || "(empty)"}`);
  }
  for (const offline of [
    { embedded: true, width: 240, height: 150, frames: 2, fps: 12, duration: 1 },
    { embedded: true, src: "data:image/png;base64,AAAA", width: 240, height: 150, frames: 2, fps: 12, duration: 1 },
  ]) {
    const bad = offlineEffect("code-fx:weather/cinder-drift", offline, { runtimeOffline: {} });
    expectCode(errorsFor(validateEffectCoverage(bad).errors, "code-fx:weather/cinder-drift"), "missing-media", "empty/broken embedded payload");
  }
  const noRuntime = offlineEffect("code-fx:weather/cinder-drift", { embedded: false, ...realMedia, loop: false }, { runtimeOffline: {} });
  expectCode(errorsFor(validateEffectCoverage(noRuntime).errors, "code-fx:weather/cinder-drift"), "runtime-ref", "offline not published to runtime");
  const aliasOnly = validateEffectCoverage({
    ...baseArgs,
    effects: manifest.effects.map((entry) =>
      entry.uid === "code-fx:weather/cinder-drift" ? { ...entry, preview: "offline", live: undefined, media: { embedded: false, ...realMedia } } : entry
    ),
    manifestEffects: null,
    runtime: { ...baseRuntime, offline: {} },
  });
  expectCode(errorsFor(aliasOnly.errors, "code-fx:weather/cinder-drift"), "runtime-ref", "media alias without runtime asset");
  return `external ${realMedia.frames}f @${realMedia.width}×${realMedia.height} · embedded ${realEmbedded.frames}f · 6 类反例`;
});

check("离线媒体按 UID 绑定构建条目/运行时/最终清单，PNG 必须真正可解码", () => {
  const uid = "code-fx:weather/cinder-drift";
  const buildEffects = (offline) =>
    manifest.effects.map((entry) => (entry.uid === uid ? { ...entry, preview: "offline", live: undefined, playback: undefined, duration: offline.duration, offline } : entry));
  const manifestEffectsFor = (media) =>
    manifest.effects.map((entry) => (entry.uid === uid ? { ...entry, preview: "offline", live: undefined, playback: undefined, duration: media.duration, media } : entry));
  const validate = (effects, manifestEffects, published) =>
    validateEffectCoverage({ ...baseArgs, effects, manifestEffects, runtime: { ...baseRuntime, offline: { [uid]: published } } });
  const problems = (result) => errorsFor(result.errors, uid).map((item) => `${item.code}:${item.message}`).join(" | ");

  // 正例：构建条目 / 运行时 / 最终清单指向同一个真实图集。
  const external = { embedded: false, ...realMedia };
  const externalPublished = runtimeOfflineFor(external);
  const externalOk = validate(buildEffects(external), manifestEffectsFor({ ...realMedia }), externalPublished);
  assert(!errorsFor(externalOk.errors, uid).length, "同资产外置图集应通过: " + problems(externalOk));

  // 反例：最终清单指向另一张合法图集（尺寸/帧数可能相同也必须失败）。
  const otherMedia = manifest.effects.find(
    (entry) => entry.projectId !== "code-fx" && entry.media && entry.media.src && !entry.media.embedded && entry.media.src !== realMedia.src
  ).media;
  const wrongManifest = validate(buildEffects(external), manifestEffectsFor(otherMedia), externalPublished);
  expectCode(errorsFor(wrongManifest.errors, uid), "runtime-ref", "manifest points to another atlas");

  // 反例：运行时尺寸/帧率与构建条目不一致。
  const wrongRuntime = validate(buildEffects(external), manifestEffectsFor({ ...realMedia }), { ...externalPublished, width: externalPublished.width + 1, height: externalPublished.height + 2, fps: 1 });
  expectCode(errorsFor(wrongRuntime.errors, uid), "runtime-ref", "runtime dimensions/fps mismatch");

  // 正例：同尺寸内嵌 PNG 在构建条目/运行时/清单一致。
  const embeddedA = makeTestPng({ rgb: [20, 200, 20] });
  const embeddedB = makeTestPng({ rgb: [20, 20, 200] });
  const embeddedBuild = { embedded: true, src: embeddedA.dataUrl, width: embeddedA.width, height: embeddedA.height, frames: embeddedA.frames, fps: embeddedA.fps, duration: embeddedA.duration, loop: false };
  const embeddedManifest = { embedded: true, width: embeddedA.width, height: embeddedA.height, frames: embeddedA.frames, fps: embeddedA.fps, duration: embeddedA.duration, loop: false };
  const embeddedPublished = runtimeOfflineFor({ embedded: true, src: embeddedA.dataUrl, width: embeddedA.width, height: embeddedA.height, frames: embeddedA.frames, fps: embeddedA.fps, duration: embeddedA.duration });
  const embeddedOk = validate(buildEffects(embeddedBuild), manifestEffectsFor(embeddedManifest), embeddedPublished);
  assert(!errorsFor(embeddedOk.errors, uid).length, "同资产内嵌 PNG 应通过: " + problems(embeddedOk));

  // 反例：运行时内嵌 data URL 解码成另一张同尺寸有效图像。
  const wrongEmbeddedPublished = runtimeOfflineFor({ embedded: true, src: embeddedB.dataUrl, width: embeddedB.width, height: embeddedB.height, frames: embeddedB.frames, fps: embeddedB.fps, duration: embeddedB.duration });
  const wrongEmbedded = validate(buildEffects(embeddedBuild), manifestEffectsFor(embeddedManifest), wrongEmbeddedPublished);
  expectCode(errorsFor(wrongEmbedded.errors, uid), "runtime-ref", "runtime embedded payload is a different image");

  // 反例：内嵌 data URL 保留 PNG 签名/IHDR/IEND、删除 IDAT（只有文件头）。
  const headerOnly = (() => {
    const png = embeddedA.png;
    const parts = [png.subarray(0, 8)];
    let offset = 8;
    while (offset + 12 <= png.length) {
      const length = png.readUInt32BE(offset);
      const type = png.toString("latin1", offset + 4, offset + 8);
      if (type !== "IDAT") parts.push(png.subarray(offset, offset + 12 + length));
      offset += 12 + length;
      if (type === "IEND") break;
    }
    return Buffer.concat(parts);
  })();
  const headerOnlyDataUrl = "data:image/png;base64," + headerOnly.toString("base64");
  const headerOnlyResult = validate(
    buildEffects({ ...embeddedBuild, src: headerOnlyDataUrl }),
    manifestEffectsFor(embeddedManifest),
    { ...embeddedPublished, src: headerOnlyDataUrl }
  );
  expectCode(errorsFor(headerOnlyResult.errors, uid), "missing-media", "header-only embedded PNG without IDAT");

  // 反例：调色板换图——扫描线索引完全相同、仅 PLTE 不同（像素颜色不同），不能当成同一资产。
  const indexedA = makeIndexedPng({ palette: [[255, 0, 0], [0, 0, 255]] });
  const indexedB = makeIndexedPng({ palette: [[255, 255, 0], [0, 255, 0]] });
  const indexedBuild = { embedded: true, src: indexedA.dataUrl, width: indexedA.width, height: indexedA.height, frames: indexedA.frames, fps: indexedA.fps, duration: indexedA.duration, loop: false };
  const indexedManifest = { embedded: true, width: indexedA.width, height: indexedA.height, frames: indexedA.frames, fps: indexedA.fps, duration: indexedA.duration, loop: false };
  const indexedPublished = runtimeOfflineFor({ embedded: true, src: indexedA.dataUrl, width: indexedA.width, height: indexedA.height, frames: indexedA.frames, fps: indexedA.fps, duration: indexedA.duration });
  const indexedOk = validate(buildEffects(indexedBuild), manifestEffectsFor(indexedManifest), indexedPublished);
  assert(!errorsFor(indexedOk.errors, uid).length, "同资产索引色 PNG 应通过: " + problems(indexedOk));
  const paletteSwap = validate(
    buildEffects(indexedBuild),
    manifestEffectsFor(indexedManifest),
    runtimeOfflineFor({ embedded: true, src: indexedB.dataUrl, width: indexedB.width, height: indexedB.height, frames: indexedB.frames, fps: indexedB.fps, duration: indexedB.duration })
  );
  expectCode(errorsFor(paletteSwap.errors, uid), "runtime-ref", "embedded palette swap decodes to different pixels");

  // 反例：运行时/清单的时长、循环标记与构建条目不一致。
  expectCode(
    errorsFor(validate(buildEffects(external), manifestEffectsFor({ ...realMedia }), { ...externalPublished, duration: externalPublished.duration * 3 }).errors, uid),
    "runtime-ref",
    "runtime duration mismatch"
  );
  expectCode(
    errorsFor(validate(buildEffects(external), manifestEffectsFor({ ...realMedia, duration: realMedia.duration * 5 }), externalPublished).errors, uid),
    "runtime-ref",
    "manifest duration mismatch"
  );
  expectCode(
    errorsFor(validate(buildEffects(external), manifestEffectsFor({ ...realMedia, loop: true }), externalPublished).errors, uid),
    "runtime-ref",
    "manifest loop flag mismatch"
  );
  expectCode(
    errorsFor(validate(buildEffects(external), manifestEffectsFor({ ...realMedia }), { ...externalPublished, loop: !externalPublished.loop }).errors, uid),
    "runtime-ref",
    "runtime loop flag mismatch"
  );
  return `external ${realMedia.frames}f · embedded ${embeddedA.frames}f · another-atlas/dimension-drift/different-image/header-only/palette-swap/duration/loop all rejected`;
});

check("横版关联必须指向另一条可播放的非斜俯视条目（自引用/指向斜俯视/不可播都失败）", () => {
  const healUid = "code-fx:oblique/heal-aoe";
  const otherObliqueUid = manifest.effects.find((entry) => entry.perspective === "oblique" && entry.uid !== healUid).uid;
  expectCode(errorsFor(validateEffectCoverage(mutate(healUid, { referenceEffectId: healUid })).errors, healUid), "invalid-reference", "self reference");
  const selfSamples = new Map(samplesById);
  selfSamples.set("heal-aoe", { ...samplesById.get("heal-aoe"), referenceEffectId: healUid });
  expectCode(
    errorsFor(validateEffectCoverage(mutate(healUid, { referenceEffectId: healUid }, { samples: selfSamples })).errors, healUid),
    "invalid-reference",
    "self reference via sample export"
  );
  expectCode(
    errorsFor(validateEffectCoverage(mutate(healUid, { referenceEffectId: otherObliqueUid })).errors, healUid),
    "invalid-reference",
    "reference to another oblique entry"
  );
  const unplayable = manifest.effects.find((entry) => entry.preview === "link" || entry.preview === "index");
  assert(unplayable, "需要一条不可播条目做反例");
  expectCode(
    errorsFor(validateEffectCoverage(mutate(healUid, { referenceEffectId: unplayable.uid })).errors, healUid),
    "invalid-reference",
    "reference to unplayable entry"
  );
  return `self / other-oblique / ${unplayable.uid} rejected`;
});

check("实时引用必须对应当前 UID 的实际播放器（串用其他播放器失败）", () => {
  const cinder = manifest.effects.find((entry) => entry.uid === "code-fx:weather/cinder-drift");
  const otherPixel = manifest.effects.find((entry) => entry.projectId === "code-fx" && entry.live && entry.live.kind === "pixelfx" && entry.uid !== cinder.uid);
  expectCode(
    errorsFor(validateEffectCoverage(mutate(cinder.uid, { live: { ...otherPixel.live } })).errors, cinder.uid),
    "runtime-ref",
    "pixel player cross-wired"
  );
  const cartoonUid = "code-fx:canvas2d:lightning-strike";
  const otherCartoon = manifest.effects.find((entry) => entry.uid === "code-fx:canvas2d:fireball-throw");
  expectCode(
    errorsFor(validateEffectCoverage(mutate(cartoonUid, { live: { ...otherCartoon.live } })).errors, cartoonUid),
    "runtime-ref",
    "cartoon player cross-wired"
  );
  const healUid = "code-fx:oblique/heal-aoe";
  const otherOblique = manifest.effects.find((entry) => entry.perspective === "oblique" && entry.uid !== healUid);
  expectCode(
    errorsFor(validateEffectCoverage(mutate(healUid, { live: { ...otherOblique.live } })).errors, healUid),
    "missing-playable-asset",
    "oblique player cross-wired"
  );
  return "pixel/cartoon/oblique cross-wired players rejected";
});

check("最终清单降级 / 删除引用 / live 引用不符必须失败", () => {
  const cinder = "code-fx:weather/cinder-drift";
  const downgraded = manifest.effects.map((entry) =>
    entry.uid === cinder ? { ...entry, preview: "index", playback: undefined, live: undefined } : entry
  );
  expectCode(validateEffectCoverage({ ...baseArgs, manifestEffects: downgraded }).errors, "manifest-mismatch", "manifest downgraded");
  const removedReference = manifest.effects.map((entry) =>
    entry.uid === "code-fx:oblique/heal-aoe" ? { ...entry, referenceEffectId: undefined } : entry
  );
  expectCode(validateEffectCoverage({ ...baseArgs, manifestEffects: removedReference }).errors, "manifest-mismatch", "manifest reference removed");
  const other = manifest.effects.find((entry) => entry.projectId === "code-fx" && entry.live && entry.live.kind === "pixelfx" && entry.uid !== cinder);
  const wrongLive = manifest.effects.map((entry) => (entry.uid === cinder ? { ...entry, live: { ...other.live } } : entry));
  expectCode(validateEffectCoverage({ ...baseArgs, manifestEffects: wrongLive }).errors, "manifest-mismatch", "manifest live reference mismatch");
  const healUid = "code-fx:oblique/heal-aoe";
  expectCode(
    validateEffectCoverage({ ...baseArgs, manifestEffects: manifest.effects.map((entry) => (entry.uid === healUid ? { ...entry, referenceEffectId: healUid } : entry)) }).errors,
    "invalid-reference",
    "manifest self reference"
  );
  return "downgrade / removed reference / wrong live / manifest self-reference rejected";
});

check("注册表登记了不存在的样板源文件必须失败", () => {
  const result = validateEffectCoverage({
    ...baseArgs,
    registry: {
      path: obliqueRegistry.REGISTRY_PATH,
      entries: [...obliqueRegistry.entries, { sampleId: "ghost-sample", uid: "code-fx:oblique/ghost-sample", category: "other" }],
    },
  });
  expectCode(result.errors, "missing-source", "registry entry without source");
  return `${result.errors.length} errors`;
});

const total = passed + failures.length;
if (failures.length) {
  console.error(`\n[effect-coverage] FAILED ${failures.length}/${total}:`);
  for (const failure of failures) console.error("  - " + failure);
  process.exit(1);
}
console.log(`\n[effect-coverage] ok ${passed}/${total} checks · 0 failures`);
process.exit(0);