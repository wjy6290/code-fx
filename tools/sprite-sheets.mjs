#!/usr/bin/env node
// Three-texture sprite sheet exporter for pixelfx effects (docs/05 P0).
//
//   node tools/sprite-sheets.mjs --layers                 # all effects -> work/export
//   node tools/sprite-sheets.mjs --layers fire ice/torch  # ids, categories or globs
//   node tools/sprite-sheets.mjs --layers --out work/sheets --quiet
//
// Per effect it writes, under <out>/<category>/:
//   <name>.png           color layer (RGBA; alpha is the ordered-dither / blend alpha)
//   <name>.light.png     additive light layer (RGB strength, A = 255)
//   <name>.index.png     8-bit ramp index (0..239 = rampId*16 + step, 254 = empty, 255 = literal)
//   <name>.palette.json   ramp colors the index refers to, so recoloring is a palette swap
//   <name>.json          Aseprite-style JSON (same frame rects for all three sheets)
//
// The exporter self-checks every frame: re-deriving the color buffer from index + palette must reproduce
// the renderer's buffer exactly, and composite(color, light) must equal what the renderer produced.
// It never edits the upstream sandbox; run `node tools/setup.mjs` first.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SANDBOX = join(ROOT, "work", "pixelfx-sandbox");
const FX_DIR = join(SANDBOX, "src", "fx");
const DEFAULT_OUT = join(ROOT, "work", "export");

const die = (msg) => {
  console.error("\n[sprite-sheets] " + msg + "\n");
  process.exit(1);
};

let CORE, LIB;
try {
  CORE = await import(pathToFileURL(join(SANDBOX, "src", "core", "index.js")).href);
  LIB = await import(pathToFileURL(join(SANDBOX, "tools", "lib", "fxlib.mjs")).href);
} catch (err) {
  die("cannot load the pixelfx sandbox (run `node tools/setup.mjs` first): " + err.message);
}
const { createFrame, composite, hex, toHex, fit, PAL, FIRE_RAMP, SMOKE_RAMP, resolveOptions, actTiming } = CORE;
const { allIds, resolveIds, loadEffect, renderFrames } = LIB;

// ---- ramp registry --------------------------------------------------------
// Color buffers hold unsigned 32-bit values; hex() returns a signed int. Normalise once, here.
const u32 = (c) => hex(c) >>> 0;
const isRamp = (v) => Array.isArray(v) && v.length > 0 && v.every((c) => typeof c === "number" || /^#[0-9a-f]{3,8}$/i.test(c));
const MAX_RAMPS = 15, MAX_STEPS = 16, EMPTY = 254, LITERAL = 255, RAMP_SHIFT = 4, RAMP_MASK = 0xf;
const CORE_RAMPS = new Map();
CORE_RAMPS.set("FIRE_RAMP", FIRE_RAMP.map((c) => c >>> 0));
CORE_RAMPS.set("SMOKE_RAMP", SMOKE_RAMP.map((c) => c >>> 0));
for (const [k, v] of Object.entries(PAL)) CORE_RAMPS.set("PAL." + k, v.map(u32));

const idOf = (file) => relative(FX_DIR, file).split(/[\\/]/).join("/").replace(/\.js$/, "");

/** Resolve a relative import specifier to a file under src/fx, or null. */
function resolveLocalImport(spec, fromFile) {
  if (!spec.startsWith(".")) return null;
  const p = join(dirname(fromFile), spec);
  if (!p.startsWith(FX_DIR) || !existsSync(p)) return null;
  return p;
}

/**
 * The effect plus every module it statically imports inside src/fx, breadth first. Effects compose other
 * effects (moves/sword-combo draws melee/* and impacts/*), so those palettes are part of its colors too.
 */
function collectModules(entryFile) {
  const seen = new Map(), queue = [entryFile];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    const src = readFileSync(file, "utf8");
    seen.set(file, src);
    for (const m of src.matchAll(/(?:from|import)\s+["']([^"']+)["']/g)) {
      const next = resolveLocalImport(m[1], file);
      if (next && !seen.has(next)) queue.push(next);
    }
  }
  return seen;
}

// ESM imports are async; fill the cache in a pre-pass so buildRegistry can stay synchronous.
const moduleCache = new Map();
async function preloadModules(files) {
  for (const file of files) {
    if (moduleCache.has(file)) continue;
    try { moduleCache.set(file, await import(pathToFileURL(file).href)); } catch { moduleCache.set(file, null); }
  }
}

/**
 * Ramps for one effect, in precedence order (first match wins when a color sits in two ramps):
 * its own palette, its other ramp options, the palettes of effects it composes, then the core ramps its
 * sources mention. Ramps longer than MAX_STEPS are resampled; past MAX_RAMPS the rest stay literal.
 */
function buildRegistry(fx, modules) {
  const ramps = [], dropped = [];
  const add = (name, colors, role) => {
    if (!colors || !colors.length) return;
    const list = colors.map(u32);
    const steps = list.length > MAX_STEPS ? fit(list, MAX_STEPS).map((c) => c >>> 0) : list;
    const key = steps.join(",");
    if (ramps.some((r) => r.key === key)) return; // an identical ramp is already registered
    if (ramps.length >= MAX_RAMPS) { dropped.push(name); return; }
    ramps.push({ id: ramps.length, name, role, steps, key, sourceLength: list.length });
  };

  const opts = resolveOptions(fx.mod.meta ?? {}, {});
  if (isRamp(opts.palette)) add("palette", opts.palette, "main");
  for (const [k, v] of Object.entries(opts)) if (k !== "palette" && isRamp(v)) add(k, v, "aux");

  for (const [file] of modules) {
    if (file === fx.file) continue;
    const mod = moduleCache.get(file);
    if (!mod || !mod.meta || !mod.meta.options) continue;
    const o = resolveOptions(mod.meta, {});
    for (const [k, v] of Object.entries(o)) if (isRamp(v)) add(`${idOf(file)}:${k}`, v, "sub");
  }

  const text = [...modules.values()].join("\n");
  for (const [name, colors] of CORE_RAMPS) {
    const mentioned = name === "FIRE_RAMP" || name === "SMOKE_RAMP"
      ? new RegExp("\\b" + name + "\\b").test(text)
      : new RegExp("\\bPAL\\." + name.slice(4) + "\\b").test(text);
    if (mentioned) add(name, colors, "core");
  }
  return { ramps, dropped };
}

// ---- PNG encoders (the sandbox writer is RGBA-only; the index layer is grayscale) ----
const CRC = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC[n] = c;
}
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type, "ascii"), data]), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(w, h, bytesPerPixel, pixels, colorType) {
  const stride = w * bytesPerPixel, raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (stride + 1), src = pixels.subarray(y * stride, (y + 1) * stride);
    raw[o] = 1; // Sub filter, same as the sandbox writer: pixel art has long runs
    for (let x = 0; x < stride; x++) raw[o + 1 + x] = (src[x] - (x >= bytesPerPixel ? src[x - bytesPerPixel] : 0)) & 255;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = colorType; // 6 = RGBA, 0 = grayscale
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const encodeRGBA = (w, h, pixels) => png(w, h, 4, pixels, 6);
const encodeGray = (w, h, pixels) => png(w, h, 1, pixels, 0);

/** Minimal PNG reader for the two formats this tool writes (8-bit RGBA, 8-bit gray), all filter types. */
export function decodePNG(buf) {
  let pos = 8, w = 0, h = 0, bpp = 0, bitDepth = 0;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === "IHDR") {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8];
      bpp = data[9] === 6 ? 4 : data[9] === 0 ? 1 : 0;
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
  }
  if (bitDepth !== 8 || !bpp) throw new Error(`decodePNG: unsupported PNG (bitDepth=${bitDepth})`);
  const raw = inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(stride * h);
  const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), dst = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? dst[x - bpp] : 0, b = y > 0 ? out[(y - 1) * stride + x] : 0, c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      const v = src[x];
      dst[x] = filter === 0 ? v : filter === 1 ? (v + a) & 255 : filter === 2 ? (v + b) & 255 : filter === 3 ? (v + ((a + b) >> 1)) & 255 : (v + paeth(a, b, c)) & 255;
    }
  }
  return { w, h, bpp, data: out };
}

/** Encode, decode and byte-compare a sheet: the self-check must cover the PNG round trip, not just the arrays. */
function roundTrip(encoded, w, h, bytesPerPixel, pixels) {
  const back = decodePNG(encoded);
  if (back.w !== w || back.h !== h || back.bpp !== bytesPerPixel) return false;
  const src = pixels.length === back.data.length ? pixels : null;
  if (!src) return false;
  for (let i = 0; i < src.length; i++) if (src[i] !== back.data[i]) return false;
  return true;
}

// ---- layer building -------------------------------------------------------
const hexOf = (c) => toHex(c >>> 0);
const layout = (n, w, h) => {
  const cols = Math.min(n, Math.max(1, Math.ceil(Math.sqrt((n * h) / w))));
  return { cols, rows: Math.ceil(n / cols) };
};

/**
 * Build the three aligned sheets for one effect and self-check them.
 * Returns { w, h, n, fps, cols, rows, colorSheet, lightSheet, indexSheet, ramps, colorMap, ambiguous,
 *           frames, stats } — frames are the renderer frames, kept for the Aseprite JSON.
 */
export async function buildLayers(fx) {
  const modules = collectModules(fx.file);
  await preloadModules(modules.keys());
  const registry = buildRegistry(fx, modules);
  const { ramps } = registry;

  const colorMap = new Map(); // unsigned color -> { rampId, step }
  const ambiguous = new Map();
  for (const r of ramps)
    r.steps.forEach((c, step) => {
      const prev = colorMap.get(c);
      if (prev) { ambiguous.set(hexOf(c), [ramps[prev.rampId].name + "#" + prev.step, r.name + "#" + step]); return; }
      colorMap.set(c, { rampId: r.id, step }); // precedence: the ramp registered first wins
    });

  const r = renderFrames(fx, { bg: "none" });
  const { w, h, frames, fps } = r, n = frames.length;
  const { cols, rows } = layout(n, w, h);
  const sheetW = cols * w, sheetH = rows * h;

  const colorSheet = new Uint8ClampedArray(sheetW * sheetH * 4);
  const lightSheet = new Uint8ClampedArray(sheetW * sheetH * 4);
  const indexSheet = new Uint8Array(sheetW * sheetH);

  let opaque = 0, translucent = 0, emptyPx = 0, rampPx = 0, literalPx = 0, replayBad = 0, compositeBad = 0;
  const replay = createFrame(w, h), replayOut = new Uint8ClampedArray(w * h * 4);

  frames.forEach((f, fi) => {
    const ox = (fi % cols) * w, oy = Math.floor(fi / cols) * h;
    const raw = f.raw, light = f.light;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x, si = (oy + y) * sheetW + (ox + x), si4 = si * 4, c = raw[i], a = c >>> 24;
        colorSheet[si4] = c & 255;
        colorSheet[si4 + 1] = (c >>> 8) & 255;
        colorSheet[si4 + 2] = (c >>> 16) & 255;
        colorSheet[si4 + 3] = a;
        const l = light[i] & 0xffffff;
        lightSheet[si4] = l & 255;
        lightSheet[si4 + 1] = (l >>> 8) & 255;
        lightSheet[si4 + 2] = (l >>> 16) & 255;
        lightSheet[si4 + 3] = 255;
        let idx;
        if (!a) { idx = EMPTY; emptyPx++; }
        else if (a !== 255) { idx = LITERAL; translucent++; } // translucent keeps color.png's RGBA as-is
        else {
          opaque++;
          const hit = colorMap.get(c >>> 0);
          if (hit) { idx = (hit.rampId << RAMP_SHIFT) | hit.step; rampPx++; }
          else { idx = LITERAL; literalPx++; }
        }
        indexSheet[si] = idx;
        // replay: index + palette must reproduce the color buffer exactly
        const exp = idx === EMPTY ? 0
          : idx === LITERAL ? c >>> 0
          : (ramps[idx >> RAMP_SHIFT].steps[idx & RAMP_MASK] | 0xff000000) >>> 0;
        replay.color[i] = exp;
        if (exp !== (c >>> 0)) replayBad++;
      }
    }
    replay.light.set(light);
    composite(replay, replayOut, null);
    for (let k = 0; k < replayOut.length; k++) if (replayOut[k] !== f.clear[k]) { compositeBad++; break; }
  });

  return {
    w, h, n, fps, cols, rows, sheetW, sheetH, frames,
    colorSheet, lightSheet, indexSheet, ramps, registry, colorMap, ambiguous,
    stats: { opaque, translucent, empty: emptyPx, rampPx, literalPx, replayBad, compositeBad },
  };
}

/** Build + write one effect's files. Returns the per-effect report row. */
export async function exportEffect(fx, outDir, { layers = false } = {}) {
  const b = await buildLayers(fx);
  const { w, h, n, fps, cols, rows, sheetW, sheetH, frames, ramps, registry, colorMap, ambiguous, stats } = b;

  const category = fx.id.includes("/") ? fx.id.slice(0, fx.id.indexOf("/")) : "misc";
  const name = basename(fx.id), dir = join(outDir, category);
  mkdirSync(dir, { recursive: true });
  const files = { color: name + ".png", light: name + ".light.png", index: name + ".index.png", palette: name + ".palette.json", json: name + ".json" };

  let pngBad = 0;
  const colorPng = encodeRGBA(sheetW, sheetH, b.colorSheet);
  if (!roundTrip(colorPng, sheetW, sheetH, 4, b.colorSheet)) pngBad++;
  writeFileSync(join(dir, files.color), colorPng);
  if (layers) {
    const lightPng = encodeRGBA(sheetW, sheetH, b.lightSheet);
    if (!roundTrip(lightPng, sheetW, sheetH, 4, b.lightSheet)) pngBad++;
    writeFileSync(join(dir, files.light), lightPng);
    const indexPng = encodeGray(sheetW, sheetH, b.indexSheet);
    if (!roundTrip(indexPng, sheetW, sheetH, 1, b.indexSheet)) pngBad++;
    writeFileSync(join(dir, files.index), indexPng);
    const indexOf = {};
    for (const [c, hit] of colorMap) indexOf[hexOf(c)] = [hit.rampId, hit.step];
    writeFileSync(join(dir, files.palette), JSON.stringify({
      id: fx.id,
      encoding: { formula: "(rampId << 4) | step", rampShift: RAMP_SHIFT, rampMask: RAMP_MASK, empty: EMPTY, literal: LITERAL, maxRamps: MAX_RAMPS, maxSteps: MAX_STEPS },
      ramps: ramps.map(({ id, name: rn, role, steps, sourceLength }) => ({ id, name: rn, role, steps: steps.map(hexOf), sourceLength })),
      indexOf,
      dropped: registry.dropped,
    }, null, 2) + "\n");
  }

  // Aseprite-style JSON: the color sheet is the standard `image`, the rest are layers sharing its rects.
  const m = fx.meta, json = { frames: [], meta: {} };
  frames.forEach((f, i) => {
    json.frames.push({
      filename: `${name} ${i}`, frame: { x: (i % cols) * w, y: Math.floor(i / cols) * h, w, h }, rotated: false, trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w, h }, sourceSize: { w, h }, duration: Math.round(1000 / fps),
    });
  });
  const pixelfx = { id: fx.id, name: m.name, fps, loop: !!m.loop, frames: n, frameSize: [w, h], pivot: m.origin, columns: cols };
  if (fx.mod.act) pixelfx.act = actTiming(fx.mod);
  if (layers) {
    pixelfx.layers = {
      color: files.color, light: files.light, index: files.index, palette: files.palette,
      indexEncoding: { rampShift: RAMP_SHIFT, rampMask: RAMP_MASK, empty: EMPTY, literal: LITERAL, maxRamps: MAX_RAMPS, maxSteps: MAX_STEPS },
      sheet: { columns: cols, rows, frameSize: [w, h], size: [sheetW, sheetH] },
    };
  }
  json.meta = {
    app: "https://github.com/patch-gg/pixelfx", version: "1", image: files.color, format: "RGBA8888",
    size: { w: sheetW, h: sheetH }, scale: "1",
    frameTags: [{ name, from: 0, to: n - 1, direction: "forward" }],
    pixelfx,
  };
  writeFileSync(join(dir, files.json), JSON.stringify(json) + "\n");

  const { opaque, translucent, empty, rampPx, literalPx, replayBad, compositeBad } = stats;
  const nonEmpty = opaque + translucent;
  return {
    id: fx.id, files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, relative(outDir, join(dir, v)).split(/[\\/]/).join("/")])),
    frames: n, sheet: [sheetW, sheetH], columns: cols, rows, fps, frameSize: [w, h],
    opaque, translucent, empty, rampPx, literalPx,
    literalPct: opaque ? +((literalPx / opaque) * 100).toFixed(2) : 0,
    rampPct: opaque ? +((rampPx / opaque) * 100).toFixed(2) : 0,
    literalOfNonEmpty: nonEmpty ? +((literalPx / nonEmpty) * 100).toFixed(2) : 0,
    ramps: ramps.map((x) => ({ name: x.name, role: x.role, steps: x.steps.length })),
    dropped: registry.dropped, ambiguous: ambiguous.size, replayBad, compositeBad, pngBad,
  };
}

// ---- report ---------------------------------------------------------------
function writeReport(outDir, rows, failures, layers, elapsed) {
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const totals = {
    opaque: sum("opaque"), translucent: sum("translucent"), empty: sum("empty"), rampPx: sum("rampPx"), literalPx: sum("literalPx"),
    rampPct: +((sum("rampPx") / Math.max(1, sum("opaque"))) * 100).toFixed(2),
    literalPct: +((sum("literalPx") / Math.max(1, sum("opaque"))) * 100).toFixed(2),
  };
  const sorted = [...rows].sort((a, b) => b.literalPct - a.literalPct);
  const report = { generated: new Date().toISOString(), layers, effects: rows.length, failures, totals, elapsedMs: elapsed, effectsDetail: sorted };
  writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n");

  const warn = sorted.filter((r) => r.literalPct > 20);
  const md = [
    "# 三图导出报告", "",
    `生成时间：\`${report.generated}\`　耗时：${(elapsed / 1000).toFixed(1)}s`, "",
    `- 特效：**${rows.length}**，失败：**${failures.length}**`,
    `- 不透明像素：**${totals.opaque.toLocaleString()}**，ramp 命中 **${totals.rampPct}%**，literal **${totals.literalPct}%**`,
    `- 半透明像素（\`blendPx\` 体积，必然 literal）：**${totals.translucent.toLocaleString()}**`, "",
    "> literal 像素不参与换色。占比越高，换 palette 后画面越\"半换色\"；>20% 的列在下方。", "",
    `## literal > 20%（共 ${warn.length} 个）`, "",
    "| 特效 | literal% | 帧 | 图集 | ramps |", "|---|---|---|---|---|",
    ...warn.map((x) => `| \`${x.id}\` | ${x.literalPct}% | ${x.frames} | ${x.sheet[0]}x${x.sheet[1]} | ${x.ramps.map((r) => r.name).join(", ") || "-"} |`),
    "", "## 自检", "",
    `- 索引重放与 color 缓冲区逐像素一致：**${rows.filter((x) => !x.replayBad).length}/${rows.length}**`,
    `- \`composite(color, light)\` 与渲染器输出逐像素一致：**${rows.filter((x) => !x.compositeBad).length}/${rows.length}**`,
    `- PNG 编码→解码回读与图层原始字节一致：**${rows.filter((x) => !x.pngBad).length}/${rows.length}**`, "",
  ];
  writeFileSync(join(outDir, "report.md"), md.join("\n"));
  return { report, warn };
}

// ---- CLI ------------------------------------------------------------------
function parseArgs(argv) {
  const opt = { out: DEFAULT_OUT, layers: false, quiet: false, limit: Infinity, from: 0 };
  const patterns = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--layers") opt.layers = true;
    else if (a === "--quiet") opt.quiet = true;
    else if (a === "--out") opt.out = resolve(argv[++i]);
    else if (a === "--limit") opt.limit = Number(argv[++i]);
    else if (a === "--from") opt.from = Number(argv[++i]);
    else if (a === "-h" || a === "--help") { console.log("usage: node tools/sprite-sheets.mjs [--layers] [--out DIR] [--quiet] [--limit N] [--from N] [patterns...]"); process.exit(0); }
    else if (a.startsWith("-")) die("unknown option " + a);
    else patterns.push(a);
  }
  return { opt, patterns };
}

async function main() {
  const { opt, patterns } = parseArgs(process.argv.slice(2));
  const ids = patterns.length ? resolveIds(patterns) : allIds();
  if (!ids.length) die("no effects matched " + patterns.join(", "));
  const todo = ids.slice(opt.from, opt.from + opt.limit);
  mkdirSync(opt.out, { recursive: true });

  const t0 = Date.now(), rows = [], failures = [];
  for (const id of todo) {
    try {
      const fx = await loadEffect(id);
      const row = await exportEffect(fx, opt.out, { layers: opt.layers });
      rows.push(row);
      const failed = row.replayBad || row.compositeBad || row.pngBad;
      if (failed) failures.push({ id, replayBad: row.replayBad, compositeBad: row.compositeBad, pngBad: row.pngBad });
      if (!opt.quiet) {
        const tag = failed ? "FAIL" : row.literalPct > 20 ? "LIT " : "ok  ";
        console.log(`${tag} ${id.padEnd(30)} ${String(row.frames).padStart(3)}f ${row.sheet[0]}x${row.sheet[1]}  literal=${String(row.literalPct).padStart(5)}%  ramps=${row.ramps.length}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      }
    } catch (err) {
      failures.push({ id, error: err.message });
      console.error(`ERR  ${id}: ${err.message}`);
    }
  }

  const { report, warn } = writeReport(opt.out, rows, failures, opt.layers, Date.now() - t0);
  console.log(`\n[sprite-sheets] ${rows.length}/${todo.length} exported in ${(report.elapsedMs / 1000).toFixed(1)}s -> ${relative(ROOT, opt.out)}`);
  console.log(`[sprite-sheets] opaque px ${report.totals.opaque.toLocaleString()}  ramp ${report.totals.rampPct}%  literal ${report.totals.literalPct}%  translucent px ${report.totals.translucent.toLocaleString()}`);
  console.log(`[sprite-sheets] literal > 20%: ${warn.length} effects (see ${relative(ROOT, join(opt.out, "report.md"))})`);
  if (failures.length) {
    console.error(`[sprite-sheets] ${failures.length} failure(s):`);
    for (const f of failures) console.error("  " + JSON.stringify(f));
    process.exit(1);
  }
  console.log("[sprite-sheets] self-check: index + palette reproduces every frame; composite matches renderer; PNG round-trips");
}

const isMain = (() => {
  try { return process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url; } catch { return false; }
})();
if (isMain) await main();