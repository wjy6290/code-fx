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

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";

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
  MANIFEST_MISMATCH: "manifest-mismatch",
  MISSING_MANIFEST: "missing-manifest",
  MISSING_PERSPECTIVE: "missing-perspective",
  MISSING_ORIGINAL: "missing-original",
  INVALID_REFERENCE: "invalid-reference",
  MISSING_MEDIA: "missing-media",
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

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

/** 读 PNG 头（宽/高）。用于核对离线图集/内嵌帧是否真实存在且尺寸与清单一致。 */
function pngInfo(buf) {
  if (!buf || buf.length < 24) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) if (buf[i] !== PNG_SIGNATURE[i]) return null;
  try {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25] };
  } catch {
    return null;
  }
}

function decodePngDataUrl(src) {
  if (typeof src !== "string") return null;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/i.exec(src.trim());
  if (!match) return null;
  try {
    return Buffer.from(match[1].replace(/\s+/g, ""), "base64");
  } catch {
    return null;
  }
}

/** 把 gallery 内相对媒体 URL 解析为绝对路径；拒绝外链、绝对路径和越出 gallery/ 的路径。 */
function resolveLocalMedia(root, src) {
  if (typeof src !== "string" || !src.trim()) return { error: "缺少离线媒体 src" };
  const clean = src.replace(/\\/g, "/").trim();
  if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(clean) || /^data:/i.test(clean)) return { error: "src 不能是外链或 data URL" };
  if (/^[a-zA-Z]:/.test(clean) || clean.startsWith("/")) return { error: "src 必须是 gallery 内的相对路径" };
  const galleryRoot = join(root, "gallery");
  const abs = join(galleryRoot, clean);
  const rel = relative(galleryRoot, abs);
  if (rel.startsWith("..") || isAbsolute(rel)) return { error: "src 越出 gallery 目录" };
  return { abs, rel: rel.split("\\").join("/") };
}

/**
 * 离线预览校验：真实存在的本地图集（PNG 帧条）或有效内嵌 PNG data URL，且与运行时 offline 引用一致。
 * @returns {object[]} errors
 */
function validateOfflineAsset({ effect, root, runtime }) {
  const errors = [];
  const where = effect.uid;
  const logical = (effect.offline && typeof effect.offline === "object") ? effect.offline : (effect.media && typeof effect.media === "object" ? effect.media : null);
  const strict = !!(effect.offline && typeof effect.offline === "object");
  if (!logical) {
    errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 标记为 offline 但没有离线媒体描述（offline/media）`, where));
    return errors;
  }
  for (const field of ["frames", "fps", "width", "height"]) {
    if (!(Number(logical[field]) > 0)) errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 的离线媒体缺少有效 ${field}`, where));
  }
  if (!(Number.isFinite(effect.duration) && effect.duration > 0)) errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 缺少正数 duration`, where));
  if (!playableSizeOk(effect)) errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 缺少有效 size`, where));
  if (!playableOriginOk(effect)) errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 缺少有效 origin`, where));

  if (logical.embedded === true) {
    // 构建期记录必须带真实 PNG data URL；清单记录可以不重复携带 payload，但构建期已经核验过。
    if (strict) {
      const buf = decodePngDataUrl(logical.src);
      if (!buf) {
        errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 的内嵌帧缺少有效 PNG data URL`, where));
      } else {
        const info = pngInfo(buf);
        if (!info) errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 的内嵌帧 data URL 不是有效 PNG`, where));
        else if (!(info.width === Number(logical.frames) * Number(logical.width) && info.height === Number(logical.height))) {
          errors.push(
            error(
              COVERAGE_CODES.MISSING_MEDIA,
              `${effect.uid} 的内嵌帧尺寸 ${info.width}×${info.height} != ${logical.frames}×${logical.width}×${logical.height}`,
              where
            )
          );
        }
      }
    }
  } else {
    const resolved = resolveLocalMedia(root, logical.src);
    if (resolved.error) {
      errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid}: ${resolved.error}`, where));
    } else if (!existsSync(resolved.abs)) {
      errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 的本地图集不存在: gallery/${resolved.rel}`, where));
    } else {
      const info = pngInfo(readFileSync(resolved.abs));
      if (!info) {
        errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 的本地图集 gallery/${resolved.rel} 不是 PNG`, where));
      } else if (!(info.width === Number(logical.frames) * Number(logical.width) && info.height === Number(logical.height))) {
        errors.push(
          error(
            COVERAGE_CODES.MISSING_MEDIA,
            `${effect.uid} 的本地图集尺寸 ${info.width}×${info.height} != ${logical.frames}×${logical.width}×${logical.height}（gallery/${resolved.rel}）`,
            where
          )
        );
      }
    }
  }

  // 运行时 offline 引用：构建后的 offlineData 必须按 UID 发布同一份可播资产。
  if (runtime && runtime.offline && typeof runtime.offline === "object") {
    const published = runtime.offline[effect.uid];
    if (!published) {
      errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${effect.uid} 的离线媒体没有发布到运行时 offline（offlineData 缺少该 UID）`, where));
    } else {
      if (Number(published.frames) !== Number(logical.frames)) {
        errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${effect.uid} 的运行时 offline frames ${published.frames} != 媒体 ${logical.frames}`, where));
      }
      if (logical.embedded === true) {
        if (typeof published.src !== "string" || !decodePngDataUrl(published.src)) {
          errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${effect.uid} 的内嵌帧运行时引用缺少有效 PNG data URL`, where));
        }
      } else if (published.src !== logical.src) {
        errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${effect.uid} 的运行时 offline src ${String(published.src)} != 媒体 ${String(logical.src)}`, where));
      }
    }
  }
  return errors;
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
    // UID 身份：实时引用必须指向当前条目自己的模块，不能串用其他特效的播放器。
    if (String(fx.id) !== String(effect.sourceId)) {
      return `pixelfx 运行时条目 ${index} 的 id=${String(fx.id)} 不是当前条目 ${effect.sourceId}（串用了其他播放器）`;
    }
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
    if (String(entry.id) !== String(effect.sourceId)) {
      return `${live.source} 风格条目 ${index} 的 id=${String(entry.id)} 不是当前条目 ${effect.sourceId}（串用了其他播放器）`;
    }
    return null;
  }
  if (source.kind === "oblique") {
    if (live.sampleId !== source.sampleId) {
      return `斜俯视 live.sampleId=${String(live.sampleId)} 不是当前样板 ${source.sampleId}（串用了其他播放器）`;
    }
    const samplesById = runtime.oblique && runtime.oblique.samplesById;
    const sample = samplesById && typeof samplesById.get === "function" ? samplesById.get(live.sampleId) : null;
    if (!sample) return `斜俯视运行时缺少样板 ${String(live.sampleId)}`;
    if (typeof sample.frameAt !== "function") return `斜俯视样板 ${live.sampleId} 缺少 frameAt()`;
    if (String(sample.id) !== String(live.sampleId)) return `斜俯视运行时样板 id=${String(sample.id)} != live.sampleId=${String(live.sampleId)}`;
    if (typeof runtime.oblique.createObliqueScene !== "function") return "缺少正式场景播放器 createObliqueScene()";
    return null;
  }
  return `未知特效来源类型 ${source.kind}`;
}

/**
 * 横版关联（referenceEffectId）规则：必须是另一条、可播放、且非斜俯视的条目。
 * 同时用于构建期 effects 与最终清单，避免自引用 / 指向另一条斜俯视 / 指向不可播条目。
 */
function validateReferenceLinks(effectMap, errors, whereLabel = "画廊") {
  for (const effect of effectMap.values()) {
    if (!effect || !effect.referenceEffectId) continue;
    const target = effectMap.get(effect.referenceEffectId);
    if (!target) {
      errors.push(error(COVERAGE_CODES.MISSING_ORIGINAL, `${whereLabel}条目 ${effect.uid} 的横版关联 ${effect.referenceEffectId} 不存在`, effect.uid));
      continue;
    }
    if (target.uid === effect.uid) {
      errors.push(error(COVERAGE_CODES.INVALID_REFERENCE, `${whereLabel}条目 ${effect.uid} 的横版关联指向自身（必须指向另一条横版条目）`, effect.uid));
      continue;
    }
    if (target.perspective) {
      errors.push(
        error(
          COVERAGE_CODES.INVALID_REFERENCE,
          `${whereLabel}条目 ${effect.uid} 的横版关联 ${effect.referenceEffectId} 是斜俯视条目（必须指向另一条横版条目）`,
          effect.uid
        )
      );
      continue;
    }
    if (!["live", "offline", "reuse"].includes(target.preview)) {
      errors.push(
        error(
          COVERAGE_CODES.INVALID_REFERENCE,
          `${whereLabel}条目 ${effect.uid} 的横版关联 ${effect.referenceEffectId} 不可播放（preview=${target.preview}）`,
          effect.uid
        )
      );
    }
  }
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
  // 视角不受预览方式影响：斜俯视条目无论实时/离线都必须声明 perspective 与横版原版关联。
  if (source.kind === "oblique") {
    if (effect.perspective !== "oblique") errors.push(error(COVERAGE_CODES.MISSING_PERSPECTIVE, `${effect.uid} 缺少 perspective="oblique"`, where));
    if (!effect.referenceEffectId) errors.push(error(COVERAGE_CODES.MISSING_ORIGINAL, `${effect.uid} 缺少横版原版关联 referenceEffectId`, where));
  }
  // 可播资产两种合法形态：实时播放器（live），或依赖专用宿主时烘焙的真实离线帧（offline）。
  // 两者都没有（link/index）才算「没有有效可播资产」。
  if (effect.preview === "offline") {
    errors.push(...validateOfflineAsset({ effect, root: context.root, runtime: context.runtime }));
    if (source.kind === "oblique") {
      errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 是斜俯视样板，画廊有正式场景播放器，必须实时播放而不是离线帧`, where));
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
  if (source.kind === "oblique" && live.sampleId !== source.sampleId) {
    errors.push(error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `${effect.uid} 的 live.sampleId ${String(live.sampleId)} != 源样板 ${source.sampleId}`, where));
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
 * @param {object|null} [options.runtime]  运行时引用（pixelfx.effects / style.canvas2d / style.webgl2 / oblique.samplesById / offline）
 * @param {object[]|null} [options.manifestEffects] 最终清单逐条记录（manifest.effects）；传入时校验清单覆盖
 * @param {object[]} [options.discoveryErrors] discoverEffectSources().errors
 * @param {string|null} [options.root] 仓库根（核对离线图集/内嵌帧实际文件；构建/测试入口均应传入）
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
  root = null,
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
  const context = { effectByUid, runtime, root };
  // 横版关联规则对全部条目生效（自引用 / 指向斜俯视 / 指向不可播条目都失败）。
  validateReferenceLinks(effectByUid, errors, "画廊");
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

  // 最终清单覆盖：逐条 UID、视角、横版原版关联、播放器/离线媒体引用。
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
    // 清单自己的横版关联也必须满足「另一条、可播放、非斜俯视」规则。
    validateReferenceLinks(manifestByUid, errors, "清单");
    for (const source of expected) {
      const entry = manifestByUid.get(source.uid);
      if (!entry) {
        errors.push(error(COVERAGE_CODES.MISSING_MANIFEST, `源文件 ${source.sourcePath} 的条目 ${source.uid} 未写入最终清单`, "gallery/manifest.json"));
        continue;
      }
      const effect = effectByUid.get(source.uid);
      if (!effect) continue;
      // 清单行必须与构建期条目一致：不允许只改清单把条目降级/删引用却保留源码播放器。
      if (entry.preview !== effect.preview) {
        errors.push(
          error(
            COVERAGE_CODES.MANIFEST_MISMATCH,
            `清单条目 ${source.uid} 的 preview=${String(entry.preview)} 与构建期 ${effect.preview} 不一致`,
            source.uid
          )
        );
      }
      if ((entry.perspective || null) !== (effect.perspective || null)) {
        errors.push(error(COVERAGE_CODES.MANIFEST_MISMATCH, `清单条目 ${source.uid} 的 perspective 与构建期不一致`, source.uid));
      }
      if ((entry.referenceEffectId || null) !== (effect.referenceEffectId || null)) {
        errors.push(
          error(
            COVERAGE_CODES.MANIFEST_MISMATCH,
            `清单条目 ${source.uid} 的 referenceEffectId 与构建期不一致（构建期 ${String(effect.referenceEffectId)}，清单 ${String(entry.referenceEffectId)}）`,
            source.uid
          )
        );
      }
      if (effect.preview === "live") {
        if (entry.preview !== "live" || !entry.live) {
          errors.push(error(COVERAGE_CODES.MANIFEST_MISMATCH, `清单条目 ${source.uid} 缺少实时播放器引用`, source.uid));
        } else {
          const expectedLive = liveRefOf(effect) || {};
          const manifestLive = liveRefOf(entry) || {};
          const same =
            manifestLive.kind === expectedLive.kind &&
            (manifestLive.source || null) === (expectedLive.source || null) &&
            (manifestLive.index ?? null) === (expectedLive.index ?? null) &&
            (manifestLive.sampleId || null) === (expectedLive.sampleId || null);
          if (!same) {
            errors.push(
              error(
                COVERAGE_CODES.MANIFEST_MISMATCH,
                `清单条目 ${source.uid} 的实时播放器引用与构建期不一致（${JSON.stringify(manifestLive)} != ${JSON.stringify(expectedLive)}）`,
                source.uid
              )
            );
          }
        }
      } else if (effect.preview === "offline") {
        if (entry.preview !== "offline" || entry.live) {
          errors.push(error(COVERAGE_CODES.MANIFEST_MISMATCH, `清单条目 ${source.uid} 的离线预览模式/播放器引用不一致`, source.uid));
        }
        // 清单里的 media 字段同样必须指向真实本地图集或有效内嵌帧。
        errors.push(...validateOfflineAsset({ effect: entry, root, runtime: null }));
      } else {
        errors.push(
          error(COVERAGE_CODES.MISSING_PLAYABLE_ASSET, `清单条目 ${source.uid} 没有可播放预览（实时播放器或真实离线帧）`, source.uid)
        );
      }
      if (source.kind === "oblique" && entry.perspective !== "oblique") {
        errors.push(error(COVERAGE_CODES.MISSING_PERSPECTIVE, `清单条目 ${source.uid} 未记录 perspective="oblique"`, source.uid));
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
