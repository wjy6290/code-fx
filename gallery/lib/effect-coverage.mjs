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

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { inflateSync } from "node:zlib";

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

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_CHANNELS = Object.freeze({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 });
const PNG_BIT_DEPTHS = Object.freeze({ 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] });
const ADAM7_PASSES = Object.freeze([
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
]);
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** 计算 PNG 每行解压后字节数与总尺寸（支持 Adam7 隔行扫描）。 */
function pngScanlineLayout(width, height, bitsPerPixel, interlace) {
  const passes = interlace === 1 ? ADAM7_PASSES : [[0, 0, 1, 1]];
  const rows = [];
  for (const [x0, y0, dx, dy] of passes) {
    const passWidth = Math.ceil((width - x0) / dx);
    const passHeight = Math.ceil((height - y0) / dy);
    if (!(passWidth > 0) || !(passHeight > 0)) continue;
    const rowBytes = Math.ceil((passWidth * bitsPerPixel) / 8);
    rows.push({ count: passHeight, rowBytes });
  }
  const total = rows.reduce((n, row) => n + row.count * (1 + row.rowBytes), 0);
  return { rows, total };
}

/**
 * 真正解压并校验 PNG：签名/Chunk/CRC/IHDR/PLTE/IDAT/IEND、zlib 解压、扫描线长度与过滤字节。
 * 只保留文件头（有效签名+IHDR+IEND、删除图像数据）或截断 IDAT 会在此失败——与 Chrome 解码一致。
 * 返回 { width, height, bitDepth, colorType, interlace, rawBytes, rawHash }；失败抛出可读 Error。
 * @param {Buffer} buf
 * @param {string} [label]
 */
export function decodePng(buf, label = "PNG") {
  if (!Buffer.isBuffer(buf) || buf.length < 8) throw new Error(`${label}: 文件为空或不是 PNG`);
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error(`${label}: PNG 签名无效`);
  let offset = 8;
  let ihdr = null;
  let plte = null;
  let trns = null;
  let sawIend = false;
  const knownCriticalChunks = new Set(["IHDR", "PLTE", "IDAT", "IEND"]);
  const idat = [];
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    if (offset + 12 + length > buf.length) throw new Error(`${label}: PNG chunk 截断（偏移 ${offset}）`);
    const type = buf.toString("latin1", offset + 4, offset + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) throw new Error(`${label}: 非法 PNG chunk 类型 ${JSON.stringify(type)}`);
    // PNG 规范：chunk 名第 3 个字母保留位必须大写；首字母大写 = 关键块，未知关键块解码器必须报错。
    if (!/[A-Z]/.test(type[2])) throw new Error(`${label}: PNG chunk ${type} 保留位必须大写`);
    if (type[0] === type[0].toUpperCase() && !knownCriticalChunks.has(type)) {
      throw new Error(`${label}: 未知 PNG 关键块 ${type}（关键块不可安全忽略，Chrome 会解码失败）`);
    }
    const data = buf.subarray(offset + 8, offset + 8 + length);
    const expectedCrc = buf.readUInt32BE(offset + 8 + length);
    const actualCrc = crc32(buf.subarray(offset + 4, offset + 8 + length));
    if (actualCrc !== expectedCrc) throw new Error(`${label}: ${type} chunk CRC 校验失败`);
    if (offset === 8 && type !== "IHDR") throw new Error(`${label}: 第一个 chunk 必须是 IHDR`);
    if (type === "IHDR") {
      if (ihdr) throw new Error(`${label}: 重复 IHDR`);
      if (length !== 13) throw new Error(`${label}: IHDR 长度 ${length} != 13`);
      ihdr = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        bitDepth: data[8],
        colorType: data[9],
        compression: data[10],
        filter: data[11],
        interlace: data[12],
      };
    } else if (type === "PLTE") {
      if (!(length > 0 && length % 3 === 0 && length / 3 <= 256)) throw new Error(`${label}: PLTE 长度非法`);
      if (idat.length) throw new Error(`${label}: PLTE 必须出现在 IDAT 之前（Chrome 会按透明调色板解码）`);
      plte = Buffer.from(data);
    } else if (type === "tRNS") {
      trns = Buffer.from(data);
    } else if (type === "IDAT") {
      if (!ihdr) throw new Error(`${label}: IDAT 出现在 IHDR 之前`);
      idat.push(data);
    } else if (type === "IEND") {
      sawIend = true;
      break;
    }
    offset += 12 + length;
  }
  if (!ihdr) throw new Error(`${label}: 缺少 IHDR`);
  if (!sawIend) throw new Error(`${label}: 缺少 IEND（文件被截断）`);
  if (!idat.length) throw new Error(`${label}: 缺少 IDAT 图像数据（只有文件头的坏图集）`);
  if (!(ihdr.width > 0 && ihdr.height > 0)) throw new Error(`${label}: IHDR 尺寸非法`);
  if (!PNG_CHANNELS[ihdr.colorType]) throw new Error(`${label}: 不支持的 colorType ${ihdr.colorType}`);
  if (!(PNG_BIT_DEPTHS[ihdr.colorType] || []).includes(ihdr.bitDepth)) {
    throw new Error(`${label}: colorType ${ihdr.colorType} 不支持 bitDepth ${ihdr.bitDepth}`);
  }
  if (ihdr.compression !== 0 || ihdr.filter !== 0) throw new Error(`${label}: 不支持的压缩/过滤方法`);
  if (ihdr.interlace !== 0 && ihdr.interlace !== 1) throw new Error(`${label}: 不支持的 interlace ${ihdr.interlace}`);
  if (ihdr.colorType === 3 && !plte) throw new Error(`${label}: 调色板 PNG 缺少 PLTE`);
  const channels = PNG_CHANNELS[ihdr.colorType];
  const layout = pngScanlineLayout(ihdr.width, ihdr.height, channels * ihdr.bitDepth, ihdr.interlace);
  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: layout.total + 1024 });
  } catch (err) {
    throw new Error(`${label}: IDAT 解压失败（图像数据损坏/截断）：${err && err.message ? err.message : err}`);
  }
  if (raw.length !== layout.total) {
    throw new Error(`${label}: 解压后扫描线 ${raw.length} B != 按声明尺寸期望 ${layout.total} B（帧布局不一致）`);
  }
  let cursor = 0;
  for (const row of layout.rows) {
    for (let i = 0; i < row.count; i++) {
      const filter = raw[cursor];
      if (filter > 4) throw new Error(`${label}: 非法扫描线过滤字节 ${filter}`);
      cursor += 1 + row.rowBytes;
    }
  }
  // 实际解码像素身份：IHDR + PLTE/tRNS + 解压后的扫描线共同决定像素值。
  // 只哈希扫描线会把「索引相同、调色板不同」的两张图误判为同一资产。
  const pixelHash = createHash("sha256")
    .update(`png:${ihdr.width}x${ihdr.height}:${ihdr.bitDepth}:${ihdr.colorType}:${ihdr.interlace}`)
    .update("\0")
    .update(plte || Buffer.alloc(0))
    .update("\0")
    .update(trns || Buffer.alloc(0))
    .update("\0")
    .update(raw)
    .digest("hex");
  return {
    width: ihdr.width,
    height: ihdr.height,
    bitDepth: ihdr.bitDepth,
    colorType: ihdr.colorType,
    interlace: ihdr.interlace,
    rawBytes: raw.length,
    rawHash: createHash("sha256").update(raw).digest("hex"),
    pixelHash,
  };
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

const normalizeOfflineSrc = (src) => String(src || "").replace(/\\/g, "/").replace(/^\.\//, "").trim();
const positiveInteger = (value) => Number.isInteger(Number(value)) && Number(value) > 0;

/**
 * 读取并真正解码一个离线资产描述（构建期 effect.offline 或最终清单 effect.media）。
 * strict=true（构建期）时内嵌资产必须携带可解码的 PNG data URL；清单行可以不重复 payload，
 * 但构建期 gate 已对同一 UID 的 data URL 解码并核对过。
 * @returns {{errors: object[], asset: null|object}}
 */
function inspectOfflineAsset({ effect, root, strict }) {
  const errors = [];
  const where = effect.uid;
  const logical = effect.offline && typeof effect.offline === "object" ? effect.offline : effect.media && typeof effect.media === "object" ? effect.media : null;
  if (!logical) {
    errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 标记为 offline 但没有离线媒体描述（offline/media）`, where));
    return { errors, asset: null };
  }
  for (const field of ["frames", "width", "height"]) {
    if (!positiveInteger(logical[field])) errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 的离线媒体缺少有效整数 ${field}`, where));
  }
  if (!(Number(logical.fps) > 0 && Number.isFinite(Number(logical.fps)))) errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 的离线媒体缺少有效 fps`, where));
  if (!(Number.isFinite(effect.duration) && effect.duration > 0)) errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 缺少正数 duration`, where));
  if (!(Number.isFinite(Number(logical.duration)) && Number(logical.duration) > 0)) errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 的离线媒体缺少有效 duration`, where));
  if (!playableSizeOk(effect)) errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 缺少有效 size`, where));
  if (!playableOriginOk(effect)) errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 缺少有效 origin`, where));

  const asset = {
    uid: effect.uid,
    embedded: logical.embedded === true,
    src: typeof logical.src === "string" ? normalizeOfflineSrc(logical.src) : null,
    width: Number(logical.width),
    height: Number(logical.height),
    frames: Number(logical.frames),
    fps: Number(logical.fps),
    duration: Number(logical.duration),
    loop: !!logical.loop,
    identity: null,
    payloadHash: null,
    png: null,
    strict,
  };

  if (asset.embedded) {
    if (strict || typeof logical.src === "string") {
      const buf = decodePngDataUrl(logical.src);
      if (!buf) {
        errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 的内嵌帧缺少有效 PNG data URL`, where));
      } else {
        try {
          asset.png = decodePng(buf, `${effect.uid} 内嵌帧`);
          asset.identity = `embedded:${asset.png.pixelHash}`;
          asset.payloadHash = asset.png.pixelHash;
        } catch (err) {
          errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 的内嵌帧无法解码：${err.message}`, where));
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
      try {
        asset.png = decodePng(readFileSync(resolved.abs), `${effect.uid} 本地图集 gallery/${resolved.rel}`);
        asset.identity = `external:${resolved.rel}`;
      } catch (err) {
        errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${effect.uid} 的本地图集无法解码：${err.message}`, where));
      }
    }
  }

  if (asset.png && !(asset.png.width === asset.frames * asset.width && asset.png.height === asset.height)) {
    errors.push(
      error(
        COVERAGE_CODES.MISSING_MEDIA,
        `${effect.uid} 的 PNG 尺寸 ${asset.png.width}×${asset.png.height} != 帧布局 ${asset.frames}×${asset.width}×${asset.height}`,
        where
      )
    );
  }
  return { errors, asset };
}

/** 运行时 offlineData 的 UID 引用：字段 + 内嵌 payload 解码（外置只比对相对 URL 身份）。 */
function inspectPublishedOffline(uid, published) {
  const errors = [];
  if (!published || typeof published !== "object") {
    return { errors: [error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的运行时 offline 条目不是对象`, uid)], asset: null };
  }
  for (const field of ["frames", "width", "height"]) {
    if (!positiveInteger(published[field])) errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的运行时 offline 缺少有效整数 ${field}`, uid));
  }
  if (!(Number(published.fps) > 0 && Number.isFinite(Number(published.fps)))) {
    errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的运行时 offline 缺少有效 fps`, uid));
  }
  if (!(Number(published.duration) > 0 && Number.isFinite(Number(published.duration)))) {
    errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的运行时 offline 缺少有效 duration`, uid));
  }
  if (typeof published.loop !== "boolean") {
    errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的运行时 offline 缺少布尔 loop 标记`, uid));
  }
  const asset = {
    uid,
    embedded: published.embedded === true,
    src: typeof published.src === "string" ? normalizeOfflineSrc(published.src) : null,
    width: Number(published.width),
    height: Number(published.height),
    frames: Number(published.frames),
    fps: Number(published.fps),
    duration: Number(published.duration),
    loop: published.loop === true,
    identity: null,
    payloadHash: null,
    png: null,
  };
  if (asset.embedded) {
    const buf = decodePngDataUrl(published.src);
    if (!buf) {
      errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的内嵌帧运行时引用缺少有效 PNG data URL`, uid));
    } else {
      try {
        asset.png = decodePng(buf, `${uid} 运行时内嵌帧`);
        asset.payloadHash = asset.png.pixelHash;
        asset.identity = `embedded:${asset.payloadHash}`;
      } catch (err) {
        errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的运行时内嵌帧无法解码：${err.message}`, uid));
      }
    }
  } else {
    if (!asset.src) errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的运行时 offline 缺少相对 src`, uid));
    asset.identity = asset.src ? `external:${asset.src}` : null;
  }
  if (asset.png && !(asset.png.width === asset.frames * asset.width && asset.png.height === asset.height)) {
    errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的运行时内嵌 PNG 尺寸 ${asset.png.width}×${asset.png.height} 与声明帧布局不一致`, uid));
  }
  return { errors, asset };
}

/** 比对构建条目 / 运行时 / 最终清单是否指向同一资产（尺寸、帧数、帧率与资产身份）。 */
function compareOfflineAssets(reference, candidate, label, errors, { requirePayload = false } = {}) {
  const uid = reference.uid;
  for (const field of ["width", "height", "frames", "fps"]) {
    if (Number(reference[field]) !== Number(candidate[field])) {
      errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的${label} ${field}=${candidate[field]} 与构建条目 ${reference[field]} 不一致`, uid));
    }
  }
  if (Math.abs(Number(reference.duration) - Number(candidate.duration)) > 1e-6) {
    errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的${label} duration=${candidate.duration} 与构建条目 ${reference.duration} 不一致`, uid));
  }
  if (!!reference.loop !== !!candidate.loop) {
    errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的${label} loop=${candidate.loop} 与构建条目 ${reference.loop} 不一致`, uid));
  }
  if (reference.embedded !== candidate.embedded) {
    errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的${label} embedded=${candidate.embedded} 与构建条目 ${reference.embedded} 不一致`, uid));
  }
  if (reference.embedded) {
    if (requirePayload && reference.payloadHash && candidate.payloadHash && reference.payloadHash !== candidate.payloadHash) {
      errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的${label}内嵌 PNG 解码图像与构建条目不是同一资产`, uid));
    }
  } else if (reference.identity && candidate.identity && reference.identity !== candidate.identity) {
    errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${uid} 的${label}外置图集 ${candidate.src} 与构建条目 ${reference.src} 不是同一资产`, uid));
  }
}

/**
 * 离线预览校验：真实存在且可解码的本地图集/内嵌 PNG，帧布局与声明一致，
 * 并与运行时 offline 引用（src/尺寸/帧数/帧率/资产身份）一致。
 * @returns {{errors: object[], asset: object|null}}
 */
function validateOfflineAsset({ effect, root, runtime }) {
  const inspected = inspectOfflineAsset({ effect, root, strict: !!(effect.offline && typeof effect.offline === "object") });
  const errors = [...inspected.errors];
  const asset = inspected.asset;
  if (asset && runtime && runtime.offline && typeof runtime.offline === "object") {
    const published = runtime.offline[effect.uid];
    if (!published) {
      errors.push(error(COVERAGE_CODES.RUNTIME_REF, `${effect.uid} 的离线媒体没有发布到运行时 offline（offlineData 缺少该 UID）`, effect.uid));
    } else {
      const runtimeInspected = inspectPublishedOffline(effect.uid, published);
      errors.push(...runtimeInspected.errors);
      if (runtimeInspected.asset) compareOfflineAssets(asset, runtimeInspected.asset, "运行时", errors, { requirePayload: true });
    }
  }
  return { errors, asset };
}

/**
 * 构建期一次性核对所有已发布 offlineData（外置帧条 + 内嵌 data URL）：
 * 真正解码 PNG、校验帧布局与声明一致。返回 errors（build.mjs 遇错直接失败）。
 */
export function validatePublishedOfflineData(offlineData, { root } = {}) {
  const errors = [];
  for (const [uid, asset] of Object.entries(offlineData || {})) {
    if (!asset || typeof asset !== "object") {
      errors.push(error(COVERAGE_CODES.MISSING_MEDIA, `${uid}: offlineData 条目不是对象`, uid));
      continue;
    }
    const check = inspectOfflineAsset({
      effect: {
        uid,
        offline: asset,
        duration: Number(asset.duration),
        size: [Number(asset.width), Number(asset.height)],
        origin: [0, 0],
      },
      root,
      strict: true,
    });
    errors.push(...check.errors);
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
    const offlineCheck = validateOfflineAsset({ effect, root: context.root, runtime: context.runtime });
    errors.push(...offlineCheck.errors);
    if (offlineCheck.asset) context.offlineAssets.set(effect.uid, offlineCheck.asset);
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
  const context = { effectByUid, runtime, root, offlineAssets: new Map() };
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
        // 清单媒体字段也要解码核对，并与构建期同 UID 资产比对（src/内嵌、帧尺寸/帧数/帧率）。
        const manifestOffline = inspectOfflineAsset({ effect: entry, root, strict: false });
        errors.push(...manifestOffline.errors);
        const buildAsset = context.offlineAssets.get(source.uid);
        if (buildAsset && manifestOffline.asset) {
          compareOfflineAssets(buildAsset, manifestOffline.asset, "最终清单", errors, { requirePayload: false });
        }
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
