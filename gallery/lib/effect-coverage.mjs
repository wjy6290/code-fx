// Effect delivery coverage gate —— 「新增特效必须同步接入画廊」的机器校验。
//
// 规则（AGENTS.md §6 / gallery/README.md「新增特效交付契约」）：
//   1. 每个特效源文件必须在画廊里有且只有一个条目（漏登记 = 失败）；
//   2. 连接键 UID 唯一（重复 = 失败）；
//   3. 条目必须带有效可播资产：实时条目有可用播放器引用（pixelfx / style / oblique 场景播放器），
//      离线条目有预渲染帧；没有可播资产 = 失败；
//   4. 斜俯视条目还必须带 perspective="oblique"、稳定 UID、横版原版关联，且原版条目仍在画廊可播；
//   5. 最终清单（gallery/manifest.json）必须逐条覆盖源文件/注册表。
//
// 本模块被两处调用：
//   * gallery/build.mjs —— 构建期校验，失败直接构建失败；
//   * gallery/test/effect-coverage.test.mjs 与 work/gallery-test.mjs —— 测试入口校验，并用「故意漏登记」
//     的合成用例验证门禁确实会失败。
//
// 零依赖，可在 Node 任意工作目录 import。

import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const posix = (value) => String(value).replace(/\\/g, "/");

/**
 * 研究原型：不是交付特效，因此不要求画廊条目；但必须在这里显式列出理由，避免「悄悄漏登记」。
 * 每次新增研究原型都要补一条（或把它作为正式特效接入画廊）。
 */
export const RESEARCH_ONLY_SOURCES = Object.freeze([
  Object.freeze({
    sourcePath: "style/canvas2d/effects/ember-slash.js",
    reason: "任务 02 的 Canvas2D 风格线原型（Ember Slash 样板）；未作为独立特效交付，画廊只收录雷击/火球两条正式卡通条目",
  }),
]);

const CATEGORY_KINDS = Object.freeze({
  pixel: { liveKind: "pixelfx", label: "自研像素" },
  cartoon: { liveKind: "style", styleSource: "canvas2d", label: "自研卡通" },
  realistic: { liveKind: "style", styleSource: "webgl2", label: "自研写实" },
  oblique: { liveKind: "oblique", label: "自研斜俯视" },
});

export const COVERAGE_CODES = Object.freeze({
  MISSING_REGISTRATION: "missing-registration",
  DUPLICATE_UID: "duplicate-uid",
  MISSING_PLAYABLE_ASSET: "missing-playable-asset",
  MISSING_SOURCE: "missing-source",
  BAD_REGISTRY: "bad-registry",
  BAD_MANIFEST: "bad-manifest",
  MISSING_MANIFEST: "missing-manifest",
  MISSING_PERSPECTIVE: "missing-perspective",
  MISSING_ORIGINAL: "missing-original",
  RUNTIME_REF: "runtime-ref",
  STALE_EXCLUSION: "stale-exclusion",
  MISSING_SOURCE_DIR: "missing-source-dir",
  ORPHAN_GALLERY_ENTRY: "orphan-gallery-entry",
});

const error = (code, message, where) => ({ code, message, where: where || null });

function sortedDirEntries(dir) {
  try {
    return readdirSync(dir).sort();
  } catch {
    return null;
  }
}

function listJsFiles(root, relDir, { extension = ".js", skipUnderscore = true } = {}) {
  const absDir = join(root, relDir);
  const names = sortedDirEntries(absDir);
  if (!names) return null;
  return names
    .filter((name) => !skipUnderscore || !name.startsWith("_"))
    .filter((name) => name.endsWith(extension))
    .filter((name) => {
      try {
        return statSync(join(absDir, name)).isFile();
      } catch {
        return false;
      }
    });
}

/**
 * 扫描所有「特效源文件」，得到期望出现在画廊里的稳定连接键。
 *
 * @param {{ root: string, exclusions?: ReadonlyArray<{sourcePath:string,reason:string}> }} options
 * @returns {{ sources: object[], exclusions: object[], errors: object[] }}
 */
export function discoverEffectSources({ root, exclusions = RESEARCH_ONLY_SOURCES } = {}) {
  if (!root) throw new TypeError("discoverEffectSources: root 必填");
  const errors = [];
  const sources = [];
  const exclusionMap = new Map();
  for (const item of exclusions || []) {
    if (!item || !item.sourcePath || !item.reason) {
      errors.push(error(COVERAGE_CODES.STALE_EXCLUSION, `研究原型排除项必须同时给出 sourcePath 与 reason: ${JSON.stringify(item)}`));
      continue;
    }
    exclusionMap.set(posix(item.sourcePath), item.reason);
  }
  const seenExclusions = new Set();
  const push = (source) => {
    const sourcePath = posix(source.sourcePath);
    if (exclusionMap.has(sourcePath)) {
      seenExclusions.add(sourcePath);
      return;
    }
    sources.push({ ...source, sourcePath });
  };

  // 1) 自研像素：fx/<分类>/<名字>.js，UID = code-fx:<分类>/<名字>（与 pixelfx 扫描口径一致）。
  const fxDir = join(root, "fx");
  if (!existsSync(fxDir)) {
    errors.push(error(COVERAGE_CODES.MISSING_SOURCE_DIR, "缺少自研像素源目录 fx/"));
  } else {
    for (const cat of sortedDirEntries(fxDir) || []) {
      let isDir = false;
      try {
        isDir = statSync(join(fxDir, cat)).isDirectory();
      } catch {
        isDir = false;
      }
      if (!isDir || cat.startsWith("_")) continue;
      for (const file of listJsFiles(root, `fx/${cat}`) || []) {
        const name = file.slice(0, -3);
        push({
          key: `pixel:${cat}/${name}`,
          kind: "pixel",
          projectId: "code-fx",
          sourceId: `${cat}/${name}`,
          id: `${cat}/${name}`,
          uid: `code-fx:${cat}/${name}`,
          sourcePath: `fx/${cat}/${file}`,
        });
      }
    }
  }

  // 2) 自研卡通/写实：style/<canvas2d|webgl2>/effects/<名字>.js，UID = code-fx:<canvas2d|webgl2>:<名字>
  for (const [styleKey, kind, label] of [
    ["canvas2d", "cartoon", "Canvas2D 卡通"],
    ["webgl2", "realistic", "WebGL2 写实"],
  ]) {
    const relDir = `style/${styleKey}/effects`;
    const files = listJsFiles(root, relDir);
    if (!files) {
      errors.push(error(COVERAGE_CODES.MISSING_SOURCE_DIR, `缺少${label}源目录 ${relDir}/`));
      continue;
    }
    for (const file of files) {
      const name = file.slice(0, -3);
      push({
        key: `${kind}:${name}`,
        kind,
        projectId: "code-fx",
        sourceId: `${styleKey}:${name}`,
        id: `${styleKey}:${name}`,
        uid: `code-fx:${styleKey}:${name}`,
        sourcePath: `${relDir}/${file}`,
      });
    }
  }

  // 3) 自研斜俯视：work/oblique/samples/fx/<sampleId>.mjs；UID 由注册表给出（必须为 code-fx:oblique/<sampleId>）。
  const samplesRelDir = "work/oblique/samples/fx";
  const sampleFiles = listJsFiles(root, samplesRelDir, { extension: ".mjs" });
  if (!sampleFiles) {
    errors.push(error(COVERAGE_CODES.MISSING_SOURCE_DIR, `缺少斜俯视样板目录 ${samplesRelDir}/`));
  } else {
    for (const file of sampleFiles) {
      const sampleId = file.slice(0, -4);
      push({
        key: `oblique:${sampleId}`,
        kind: "oblique",
        projectId: "code-fx",
        sourceId: `oblique/${sampleId}`,
        sampleId,
        sourcePath: `${samplesRelDir}/${file}`,
      });
    }
  }

  for (const sourcePath of exclusionMap.keys()) {
    if (!seenExclusions.has(sourcePath)) {
      errors.push(error(COVERAGE_CODES.STALE_EXCLUSION, `研究原型排除项指向不存在的源文件: ${sourcePath}`));
    }
  }

  return {
    sources,
    exclusions: [...seenExclusions].map((sourcePath) => ({ sourcePath, reason: exclusionMap.get(sourcePath) })),
    errors,
  };
}

function duplicateKeys(list, keyFn) {
  const seen = new Map();
  const duplicates = [];
  for (const item of list) {
    const key = keyFn(item);
    if (seen.has(key)) duplicates.push({ key, first: seen.get(key), second: item });
    else seen.set(key, item);
  }
  return duplicates;
}

function playableSizeOk(effect) {
  return Array.isArray(effect.size) && effect.size.length === 2 && effect.size.every((n) => Number.isFinite(n) && n > 0);
}

function playableOriginOk(effect) {
  return Array.isArray(effect.origin) && effect.origin.length === 2 && effect.origin.every((n) => Number.isFinite(n));
}

function liveRefOf(effect) {
  if (effect && effect.live && typeof effect.live === "object") return effect.live;
  const playback = effect && effect.playback;
  if (typeof playback === "string" && playback) {
    const [kind, ...rest] = playback.split(":");
    return { kind, source: rest.join(":") || undefined };
  }
  return null;
}

function runtimeReferenceError(source, effect, runtime) {
  if (!runtime) return null;
  const live = liveRefOf(effect) || {};
  if (source.kind === "pixel") {
    const list = runtime.pixelfx && runtime.pixelfx.effects;
    const index = live.index;
    if (!Array.isArray(list) || !Number.isInteger(index) || index < 0 || index >= list.length) {
      return `pixelfx 运行时引用越界（live.index=${String(index)}）`;
    }
    const fx = list[index];
    if (!fx || (!fx.mod && !fx.draw) || !(fx.mod || {}).meta) return `pixelfx 运行时条目 ${index} 不完整`;
    return null;
  }
  if (source.kind === "cartoon" || source.kind === "realistic") {
    const list = runtime.style && runtime.style[live.source];
    const index = live.index;
    if (!Array.isArray(list) || !Number.isInteger(index) || index < 0 || index >= list.length) {
      return `${live.source} 风格注册表引用越界（live.index=${String(index)}）`;
    }
    const entry = list[index];
    if (!entry || typeof entry.create !== "function") return `${live.source} 风格条目 ${index} 缺少 create()`;
    return null;
  }
  if (source.kind === "oblique") {
    const samplesById = runtime.oblique && runtime.oblique.samplesById;
    const sample = samplesById && typeof samplesById.get === "function" ? samplesById.get(live.sampleId) : null;
    if (!sample) return `斜俯视运行时缺少样板 ${String(live.sampleId)}`;
    if (typeof sample.frameAt !== "function") return `斜俯视样板 ${live.sampleId} 缺少 frameAt()`;
    if (typeof runtime.oblique.createObliqueScene !== "function") return "缺少正式场景播放器 createObliqueScene()";
    return null;
  }
  return `未知特效来源类型 ${source.kind}`;
}

const categoryOf = (effect) => effect.category || effect.cat || "other";

function validateOneSource(source, effect, context) {
  const errors = [];
  const where = effect.uid;
  const kind = CATEGORY_KINDS[source.kind];
  if (!kind) {
    errors.push(error(COVERAGE_CODES.BAD_REGISTRY, `未知特效来源类型 ${source.kind}`, source.sourcePath));
    return errors;
  }
  // 可播资产两种合法形态：实时播放器（live），或依赖专用宿主时烘焙的真实离线帧（offline）。
  // 两者都没有（link/index）才算「没有有效可播资产」。
  if (effect.preview === "offline") {
    const media = effect.offline || effect.media || null;
    if (!media) {
      errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 标记为 offline 但没有离线媒体描述`, where));
    } else {
      if (!(Number(media.frames) > 0)) errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 的离线媒体缺少帧数`, where));
      if (!(Number(media.fps) > 0)) errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 的离线媒体缺少 fps`, where));
      if (!media.embedded && typeof media.src !== "string") {
        errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 的外置离线媒体缺少相对 URL`, where));
      }
      if (!playableSizeOk(effect)) errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 缺少有效 size`, where));
      if (!playableOriginOk(effect)) errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 缺少有效 origin`, where));
      if (!(Number.isFinite(effect.duration) && effect.duration > 0)) {
        errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 缺少正数 duration`, where));
      }
    }
    return errors;
  }
  if (effect.preview !== "live") {
    errors.push(
      error(
        COVERAGE_CODES.MISSING_PLAYABLE_ASSET,
        `源文件 ${source.sourcePath} 对应的画廊条目 ${effect.uid} 没有可播放预览（preview=${effect.preview}；实时播放器或真实离线帧至少要有一种）`,
        where
      )
    );
    return errors;
  }
  const live = liveRefOf(effect) || {};
  if (live.kind !== kind.liveKind) {
    errors.push(
      error(
        COVERAGE_CODES.MISSING_PLAYABLE_ASSET,
        `${effect.uid} 的播放器类型 ${String(live.kind)} != 期望 ${kind.liveKind}（${source.sourcePath}）`,
        where
      )
    );
  }
  if (kind.styleSource && live.source !== kind.styleSource) {
    errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 的风格注册表 ${String(live.source)} != ${kind.styleSource}`, where));
  }
  if (source.kind === "oblique") {
    if (live.sampleId !== source.sampleId) {
      errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 的 live.sampleId ${String(live.sampleId)} != 源样板 ${source.sampleId}`, where));
    }
    if (effect.perspective !== "oblique") {
      errors.push(error(COVERAGE_CODES.MISSING_PERSPECTIVE, `${effect.uid} 缺少 perspective="oblique"`, where));
    }
    if (!effect.referenceEffectId) {
      errors.push(error(COVERAGE_CODES.MISSING_ORIGINAL, `${effect.uid} 缺少横版原版关联 referenceEffectId`, where));
    } else {
      const original = context.effectByUid.get(effect.referenceEffectId);
      if (!original) {
        errors.push(error(COVERAGE_CODES.MISSING_ORIGINAL, `${effect.uid} 的横版原版 ${effect.referenceEffectId} 不在画廊`, where));
      } else if (original.preview !== "live" && original.preview !== "offline" && original.preview !== "reuse") {
        errors.push(
          error(
            COVERAGE_CODES.MISSING_ORIGINAL,
            `${effect.uid} 的横版原版 ${effect.referenceEffectId} 不可播放（preview=${original.preview}），原版卡片必须保留`,
            where
          )
        );
      }
    }
  }
  if (!(Number.isFinite(effect.duration) && effect.duration > 0)) {
    errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 缺少正数 duration`, where));
  }
  if (!playableSizeOk(effect)) errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 缺少有效 size`, where));
  if (!playableOriginOk(effect)) errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 缺少有效 origin`, where));
  const runtimeError = runtimeReferenceError(source, effect, context.runtime);
  if (runtimeError) errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${effect.uid}: ${runtimeError}`, where));
  return errors;
}

/**
 * 校验源文件 / 斜俯视注册表 / 播放器引用 / 最终清单是否互相覆盖。
 *
 * @param {object} options
 * @param {object[]} options.sources        discoverEffectSources().sources
 * @param {object} options.registry        { path?, entries: [{sampleId, uid?, category?, tags?, aliases?}] }
 * @param {object[]} options.effects       构建期 effect 记录（normalizeEffect 结果，含 preview/live/duration/size/origin）
 * @param {Map<string,object>|null} [options.samplesById] 斜俯视样板模块表（构建期/测试期可传）
 * @param {object|null} [options.runtime]  运行时引用（pixelfx.effects / style.canvas2d / style.webgl2 / oblique.samplesById）
 * @param {object[]|null} [options.manifestEffects] 最终清单逐条记录（manifest.effects）；传入时校验清单覆盖
 * @param {object[]} [options.discoveryErrors] discoverEffectSources().errors
 * @returns {{ errors: object[], expected: object[], summary: object }}
 */
export function validateEffectCoverage({
  sources,
  registry,
  effects,
  samplesById = null,
  runtime = null,
  manifestEffects = null,
  discoveryErrors = [],
  exclusions = [],
} = {}) {
  if (!Array.isArray(sources)) throw new TypeError("validateEffectCoverage: sources 必须是数组");
  if (!Array.isArray(effects)) throw new TypeError("validateEffectCoverage: effects 必须是数组");
  const registryEntries = registry && Array.isArray(registry.entries) ? registry.entries : [];
  const registryPath = (registry && registry.path) || "gallery/sources/oblique.mjs";
  const errors = [...(discoveryErrors || [])];

  const registryBySampleId = new Map();
  for (const entry of registryEntries) {
    if (!entry || typeof entry !== "object" || typeof entry.sampleId !== "string" || !entry.sampleId) {
      errors.push(error(COVERAGE_CODES.BAD_REGISTRY, `注册表条目缺少 sampleId: ${JSON.stringify(entry)}`, registryPath));
      continue;
    }
    if (registryBySampleId.has(entry.sampleId)) {
      errors.push(error(COVERAGE_CODES.DUPLICATE_UID, `注册表重复登记样板 ${entry.sampleId}`, registryPath));
    } else {
      registryBySampleId.set(entry.sampleId, entry);
    }
  }

  // 解析每个源文件的稳定 UID；斜俯视 UID 由注册表给出，漏登记即失败。
  const expected = [];
  const uidsInRegistry = new Map();
  for (const source of sources) {
    let uid = source.uid || null;
    if (source.kind === "oblique") {
      const entry = registryBySampleId.get(source.sampleId);
      if (!entry) {
        errors.push(
          error(
            COVERAGE_CODES.MISSING_REGISTRATION,
            `斜俯视样板 ${source.sourcePath} 未在 ${registryPath} 登记（需要 sampleId="${source.sampleId}" 的条目）`,
            source.sourcePath
          )
        );
        continue;
      }
      uid = entry.uid || `code-fx:oblique/${source.sampleId}`;
      const expectedUid = `code-fx:oblique/${source.sampleId}`;
      if (uid !== expectedUid) {
        errors.push(error(COVERAGE_CODES.BAD_REGISTRY, `斜俯视样板 ${source.sampleId} 的 UID 必须稳定为 ${expectedUid}（注册表为 ${uid}）`, registryPath));
        uid = expectedUid;
      }
      if (uidsInRegistry.has(uid)) {
        errors.push(error(COVERAGE_CODES.DUPLICATE_UID, `注册表 UID 重复: ${uid}`, registryPath));
      }
      uidsInRegistry.set(uid, source.sampleId);
    }
    expected.push({ ...source, uid });
  }

  for (const dup of duplicateKeys(expected, (item) => item.uid)) {
    errors.push(error(COVERAGE_CODES.DUPLICATE_UID, `特效源文件的连接键重复: ${dup.key}（${dup.first.sourcePath} 与 ${dup.second.sourcePath}）`));
  }

  // 注册表里的每条都必须有真实源文件与样板模块。
  for (const entry of registryEntries) {
    const expectedUid = `code-fx:oblique/${entry.sampleId}`;
    if (!entry.uid || entry.uid !== expectedUid) {
      if (!(entry.uid === undefined && registryBySampleId.get(entry.sampleId) === entry)) {
        errors.push(error(COVERAGE_CODES.BAD_REGISTRY, `斜俯视注册表 ${entry.sampleId} 的 UID 必须为 ${expectedUid}`, registryPath));
      }
    }
    if (!sources.some((source) => source.kind === "oblique" && source.sampleId === entry.sampleId)) {
      errors.push(
        error(
          COVERAGE_CODES.MISSING_SOURCE,
          `斜俯视注册表登记了 ${entry.sampleId}，但缺少源文件 work/oblique/samples/fx/${entry.sampleId}.mjs`,
          registryPath
        )
      );
    }
    if (samplesById && typeof samplesById.get === "function") {
      const sample = samplesById.get(entry.sampleId);
      if (!sample) {
        errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `斜俯视图样 ${entry.sampleId} 未出现在 samples 数组里`, registryPath));
      } else if (typeof sample.frameAt !== "function" || !(Number.isFinite(sample.duration) && sample.duration > 0)) {
        errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `斜俯视图样 ${entry.sampleId} 接口不完整（需要 frameAt() 与正数 duration）`, registryPath));
      }
    }
  }

  // 每个源文件都必须有画廊条目，并且条目可播。
  const effectByUid = new Map();
  for (const effect of effects) {
    if (!effect || typeof effect.uid !== "string") continue;
    if (effectByUid.has(effect.uid)) {
      errors.push(error(COVERAGE_CODES.DUPLICATE_UID, `画廊条目 UID 重复: ${effect.uid}`, effect.uid));
      continue;
    }
    effectByUid.set(effect.uid, effect);
  }
  const context = { effectByUid, runtime };
  for (const source of expected) {
    const effect = effectByUid.get(source.uid);
    if (!effect) {
      errors.push(
        error(
          COVERAGE_CODES.MISSING_REGISTRATION,
          `源文件 ${source.sourcePath} 未登记为画廊条目 ${source.uid}（新增特效必须在同一交付中带上画廊条目）`,
          source.sourcePath
        )
      );
      continue;
    }
    errors.push(...validateOneSource(source, effect, context));
    // 斜俯视条目：注册表分类必须与画廊条目分类一致，且样板导出与画廊条目一致。
    if (source.kind === "oblique") {
      const entry = registryBySampleId.get(source.sampleId);
      if (entry.category && categoryOf(effect) !== entry.category) {
        errors.push(error(COVERAGE_CODES.BAD_REGISTRY, `${effect.uid} 的画廊分类 ${categoryOf(effect)} != 注册表 ${entry.category}`, registryPath));
      }
      if (samplesById && typeof samplesById.get === "function") {
        const sample = samplesById.get(source.sampleId);
        if (sample) {
          if (sample.referenceEffectId && effect.referenceEffectId !== sample.referenceEffectId) {
            errors.push(
              error(
                COVERAGE_CODES.MISSING_ORIGINAL,
                `${effect.uid} 的 referenceEffectId ${String(effect.referenceEffectId)} != 样板导出 ${sample.referenceEffectId}`,
                effect.uid
              )
            );
          }
          if (Number.isFinite(sample.duration) && Math.abs(effect.duration - sample.duration) > 1e-9) {
            errors.push(error(COVERAGE_CODES.BAD_REGISTRY, `${effect.uid} 的 duration ${effect.duration} != 样板 ${sample.duration}`, effect.uid));
          }
          if (typeof sample.name === "string" && effect.name !== sample.name) {
            errors.push(error(COVERAGE_CODES.BAD_REGISTRY, `${effect.uid} 的 name ${effect.name} != 样板 ${sample.name}`, effect.uid));
          }
        }
      }
    }
  }

  // 反向覆盖：画廊里的自研条目（code-fx:...）必须能追溯到源文件；防止「只有卡片没有源码」。
  const expectedUids = new Set(expected.map((source) => source.uid));
  for (const effect of effects) {
    if (!effect || effect.projectId !== "code-fx") continue;
    if (!expectedUids.has(effect.uid)) {
      errors.push(
        error(
          COVERAGE_CODES.ORPHAN_GALLERY_ENTRY,
          `画廊自研条目 ${effect.uid} 没有对应源文件（fx/、style/*/effects/ 或 work/oblique/samples/fx/）`,
          effect.uid
        )
      );
    }
  }

  // 最终清单覆盖：逐条 UID、视角、横版原版关联。
  let manifestSummary = null;
  if (Array.isArray(manifestEffects)) {
    const manifestByUid = new Map();
    for (const entry of manifestEffects) {
      if (!entry || typeof entry.uid !== "string") {
        errors.push(error(COVERAGE_CODES.BAD_MANIFEST, "清单条目缺少 uid", "gallery/manifest.json"));
        continue;
      }
      if (manifestByUid.has(entry.uid)) {
        errors.push(error(COVERAGE_CODES.DUPLICATE_UID, `清单 UID 重复: ${entry.uid}`, "gallery/manifest.json"));
        continue;
      }
      manifestByUid.set(entry.uid, entry);
    }
    for (const source of expected) {
      const entry = manifestByUid.get(source.uid);
      if (!entry) {
        errors.push(error(COVERAGE_CODES.MISSING_MANIFEST, `源文件 ${source.sourcePath} 的条目 ${source.uid} 未写入最终清单`, "gallery/manifest.json"));
        continue;
      }
      const effect = effectByUid.get(source.uid);
      if (!effect || (effect.preview !== "live" && effect.preview !== "offline")) {
        errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `清单条目 ${source.uid} 没有可播放预览（实时播放器或真实离线帧）`, source.uid));
      }
      if (source.kind === "oblique") {
        if (entry.perspective !== "oblique") {
          errors.push(error(COVERAGE_CODES.MISSING_PERSPECTIVE, `清单条目 ${source.uid} 未记录 perspective="oblique"`, source.uid));
        }
        if (effect && entry.referenceEffectId !== effect.referenceEffectId) {
          errors.push(
            error(
              COVERAGE_CODES.MISSING_ORIGINAL,
              `清单条目 ${source.uid} 未记录横版原版关联（期望 ${String(effect.referenceEffectId)}，实际 ${String(entry.referenceEffectId)}）`,
              source.uid
            )
          );
        }
      }
    }
    for (const effect of effects) {
      if (!effect || effect.projectId !== "code-fx") continue;
      if (!manifestByUid.has(effect.uid)) {
        errors.push(error(COVERAGE_CODES.MISSING_MANIFEST, `画廊自研条目 ${effect.uid} 未写入最终清单`, effect.uid));
      }
    }
    manifestSummary = { total: manifestByUid.size, expected: expected.length };
  }

  return {
    errors,
    expected,
    summary: {
      sources: sources.length,
      effects: effects.length,
      registryEntries: registryEntries.length,
      manifest: manifestSummary,
      exclusions: Array.isArray(exclusions) ? exclusions.length : 0,
    },
  };
}
