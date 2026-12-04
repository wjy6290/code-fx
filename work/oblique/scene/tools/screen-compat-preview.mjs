#!/usr/bin/env node
// Per-UID screen-composition preview for the G10 / GP1 keep-UID deliveries.
//
// Renders the ORIGINAL screen-space effect (vendored upstream module, byte-identical, played through
// runtime/player.js with background:"none") composited source-over over the SAME fixed real oblique scene
// frame the acceptance suite uses (sword-combo t=0.56 seed=6 facing east), for every registered screen-compat
// case. Output: one PNG per UID per sampled phase plus a self-contained HTML contact sheet (images inlined as
// data URLs), so a reviewer can eyeball each keep-UID composition by UID without a browser session.
//
//   node work/oblique/scene/tools/screen-compat-preview.mjs                     # all 19 cases (18 G10 + iris)
//   node work/oblique/scene/tools/screen-compat-preview.mjs --uid pixelfx:ui/achievement
//   node work/oblique/scene/tools/screen-compat-preview.mjs --group transitions --out work/tmp/sc
//   node work/oblique/scene/tools/screen-compat-preview.mjs --times 0.1,0.5,0.9 --scale 2
//
// Options:
//   --uid <upstream UID>       repeatable; only these cases
//   --group <group>            transitions | hud | impact | iris-regression (all by default)
//   --times <t,t,...>          explicit sample times (default: 4 phase-coverage times per case)
//   --out <dir>                output dir (default work/tmp/screen-compat-preview)
//   --scene-sample <id>        real oblique scene sample (default sword-combo)
//   --scene-t <seconds>        scene frame time (default 0.56)
//   --scene-seed <n>           scene seed (default 6)
//   --facing <e|w|n|s|ne|nw|se|sw>  scene facing (default e)
//   --scale <n>                HTML display scale (default 2)
//   --quiet                    only print the summary lines
//
// Exit 0 on success; 1 on bad arguments / missing case / render failure. Outputs live under work/tmp/ by
// default (gitignored screenshots); the command itself is the tracked deliverable and is documented in
// work/oblique/samples/SCREEN-COMPAT-ACCEPTANCE.md §3 and work/oblique/samples/README.md §2.3.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import * as compat from "../screen-compat.mjs";
import { createFakeCanvas, installDomStub, lastCompositedImage } from "../../samples/test/dom-stub.mjs";
import { createSceneHost } from "../../samples/test/scene-support.mjs";
import * as defaultSceneSample from "../../samples/fx/sword-combo.mjs";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SCRIPT_DIR, "..", "..", "..", "..");

// ---- tiny deterministic PNG encoder (RGBA, 8-bit; no deps) --------------------------------------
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
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePng(image) {
  const { width, height, data } = image;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter byte 0 (none)
    Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---- CLI -----------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const option = (name, fallback) => {
  const index = argv.findIndex((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`));
  if (index < 0) return fallback;
  const arg = argv[index];
  const value = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[index + 1];
  return value === undefined ? fallback : value;
};
const optionAll = (name) => {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === `--${name}` && argv[i + 1]) out.push(argv[i + 1]);
    else if (arg.startsWith(`--${name}=`)) out.push(arg.slice(arg.indexOf("=") + 1));
  }
  return out;
};
const fail = (message) => {
  console.error(`[screen-compat-preview] ${message}`);
  process.exit(1);
};

const uids = optionAll("uid");
const groups = optionAll("group");
const outDir = option("out", join(ROOT, "work", "tmp", "screen-compat-preview"));
const sceneSampleId = option("scene-sample", "sword-combo");
const sceneT = Number(option("scene-t", "0.56"));
const sceneSeed = Number(option("scene-seed", "6"));
const facingId = option("facing", "e");
const scale = Number(option("scale", "2"));
const quiet = has("quiet");
const FACING = {
  e: { x: 1, y: 0 },
  w: { x: -1, y: 0 },
  s: { x: 0, y: 1 },
  n: { x: 0, y: -1 },
  se: { x: Math.SQRT1_2, y: Math.SQRT1_2 },
  sw: { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
  ne: { x: Math.SQRT1_2, y: -Math.SQRT1_2 },
  nw: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
};
const facing = FACING[facingId];
if (!facing) fail(`unknown --facing ${facingId}`);
if (!Number.isFinite(sceneT) || !Number.isFinite(sceneSeed)) fail("--scene-t/--scene-seed must be numbers");
if (!Number.isFinite(scale) || scale < 1) fail("--scale must be >= 1");

let selected = compat.SCREEN_COMPAT_CASES;
if (uids.length) {
  const byUid = new Map(compat.SCREEN_COMPAT_CASES.map((entry) => [entry.uid, entry]));
  const missing = uids.filter((uid) => !byUid.has(uid));
  if (missing.length) fail(`unknown screen-compat UID(s): ${missing.join(", ")}`);
  selected = uids.map((uid) => byUid.get(uid));
}
if (groups.length) selected = selected.filter((entry) => groups.includes(entry.group));

const explicitTimes = option("times", null);
if (!selected.length) fail("no cases selected");

// ---- real scene frame (same fixed frame as the acceptance suite) ---------------------------------
const sceneHost = createSceneHost();
const sceneSample = sceneSampleId === "sword-combo" ? defaultSceneSample : await import(new URL(`../../samples/fx/${sceneSampleId}.mjs`, import.meta.url).href);
const sceneFrame = sceneHost.render(sceneSample, sceneT, { seed: sceneSeed, facing });
const sceneImage = compat.rasterizeSceneCalls(sceneFrame.ctx.calls, compat.DESIGN);
const dom = installDomStub();
mkdirSync(outDir, { recursive: true });

function sampleTimes(caseDef) {
  if (explicitTimes) {
    const times = String(explicitTimes).split(",").map(Number).filter((t) => Number.isFinite(t));
    if (!times.length) fail("--times needs at least one finite number");
    return times;
  }
  // Four evenly spaced phases plus the last inked beat before the duration (phase coverage per UID).
  const duration = caseDef.meta.duration;
  const phases = caseDef.phases ?? [];
  const picks = [];
  for (const phase of phases) {
    if (phase.from >= duration) continue;
    picks.push(Number((phase.from + Math.min(phase.to, duration)) <= 0 ? 0 : Math.min((phase.from + Math.min(phase.to, duration)) / 2, duration)));
  }
  const uniq = [...new Set(picks.map((t) => Number(t.toFixed(3))))];
  while (uniq.length > 4) uniq.splice(2, 2);
  return uniq.length ? uniq : [0, duration * 0.5, duration];
}

const records = [];
let renderErrors = 0;
for (const caseDef of selected) {
  const canvas = createFakeCanvas();
  const player = compat.createOverlayPlayer(caseDef, { canvas });
  const frames = [];
  const failBase = { uid: caseDef.uid, group: caseDef.group, name: caseDef.name, frames: [] };
  try {
    for (const t of sampleTimes(caseDef)) {
      compat.seekOverlay(player, t);
      const live = lastCompositedImage(canvas);
      if (!live) throw new Error(`overlay frame at t=${t} missing`);
      const overlay = { width: live.width, height: live.height, data: new Uint8ClampedArray(live.data) };
      const bundle = compat.compositeFrame(sceneImage, overlay, caseDef);
      const file = join(outDir, `${caseDef.uid.replace(/[:/]/g, "_")}@${t.toFixed(3)}.png`);
      writeFileSync(file, encodePng(bundle.composited));
      const phase = compat.phaseAt(caseDef, t);
      frames.push({
        t,
        phase,
        file,
        overlayFile: null,
        stats: {
          opaqueRatio: Number(bundle.alpha.opaqueRatio.toFixed(4)),
          translucentRatio: Number(bundle.alpha.translucentRatio.toFixed(4)),
          sceneVisibleRatio: Number(bundle.stats.sceneVisibleRatio.toFixed(4)),
        },
        hash: bundle.hash,
      });
      if (!quiet) {
        console.log(
          `[preview] ${caseDef.uid} t=${t.toFixed(3)} ${phase} opaque=${(bundle.alpha.opaqueRatio * 100).toFixed(1)}% sceneVisible=${(bundle.stats.sceneVisibleRatio * 100).toFixed(1)}% -> ${file}`,
        );
      }
    }
    records.push({ ...failBase, frames });
  } catch (error) {
    renderErrors += 1;
    records.push({ ...failBase, error: error && error.message ? error.message : String(error) });
    console.error(`[preview] FAIL ${caseDef.uid}: ${error && error.stack ? error.stack : error}`);
  } finally {
    try {
      player.dispose();
    } catch {
      /* dispose is best-effort for the preview tool */
    }
  }
}

// ---- self-contained HTML contact sheet (images inlined, no server needed) ------------------------
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const groupTitle = { transitions: "G10 S1 · transitions/* (keep UID)", hud: "G10 S2 · HUD ui/* (keep UID)", impact: "G10 S2 · impacts/impact-frame (keep UID)", "iris-regression": "batch-1 回归 · transitions/iris" };
const sections = [];
const grouped = new Map();
for (const record of records) {
  const list = grouped.get(record.group) ?? [];
  list.push(record);
  grouped.set(record.group, list);
}
for (const [group, list] of grouped) {
  const cards = list
    .map((record) => {
      const frames = record.error
        ? `<p class="err">FAIL: ${esc(record.error)}</p>`
        : record.frames
            .map((frame) => {
              const data = readFileSync(frame.file).toString("base64");
              return `<figure><img src="data:image/png;base64,${data}" width="${compat.DESIGN.width * scale}" height="${compat.DESIGN.height * scale}" alt="${esc(record.uid)} t=${frame.t}"><figcaption>t=${frame.t.toFixed(3)}s · ${esc(frame.phase)} · opaque ${(frame.stats.opaqueRatio * 100).toFixed(1)}% · scene ${(frame.stats.sceneVisibleRatio * 100).toFixed(1)}%</figcaption></figure>`;
            })
            .join("\n");
      return `<section class="case"><h3><code>${esc(record.uid)}</code> <span>${esc(record.name ?? "")}</span></h3>${frames}</section>`;
    })
    .join("\n");
  sections.push(`<section class="group"><h2>${esc(groupTitle[group] ?? group)}</h2>${cards}</section>`);
}

const sceneInfo = `scene ${sceneSampleId} t=${sceneT}s seed=${sceneSeed} facing=${facingId} · design ${compat.DESIGN.width}×${compat.DESIGN.height} · ${selected.length} keep-UID cases`;
const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>G10/GP1 per-UID screen-compat preview · keep UID over the real oblique scene</title>
<style>
  :root { color-scheme: dark; --bg:#080b10; --panel:#101722; --line:#223041; --text:#d9e6f2; --dim:#7f93a8; --accent:#8ff2ff; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:13px/1.5 "Consolas","Cascadia Mono",monospace; padding:20px 24px 40px; }
  h1 { font-size:18px; margin:0 0 4px; }
  .lede { color:var(--dim); margin:0 0 18px; }
  .lede code { color:var(--accent); }
  h2 { font-size:14px; color:var(--accent); margin:26px 0 10px; border-bottom:1px solid var(--line); padding-bottom:6px; }
  .case { background:var(--panel); border:1px solid var(--line); border-radius:6px; padding:10px 12px 4px; margin:0 0 12px; }
  .case h3 { font-size:13px; margin:0 0 8px; }
  .case h3 span { color:var(--dim); font-weight:400; }
  .case figure { display:inline-block; vertical-align:top; margin:0 12px 10px 0; }
  .case img { display:block; image-rendering:pixelated; border:1px solid #2b3a4a; background:#05070a; }
  figcaption { color:var(--dim); font-size:11px; margin-top:3px; }
  .err { color:#ff8a6b; }
</style>
</head>
<body>
<h1>G10 / GP1 per-UID screen-compat preview</h1>
<p class="lede">每个 keep-UID 条目的原始屏幕空间效果（vendored 原版，<code>background:"none"</code>）source-over 合成到同一张真实斜俯视场景帧上；<code>${esc(sceneInfo)}</code></p>
${sections.join("\n")}
<p class="lede">生成命令：<code>node work/oblique/scene/tools/screen-compat-preview.mjs --scale ${scale}</code>（输出目录 <code>${esc(outDir)}</code>，图片为相对路径的原始 PNG；本页把 PNG 内联为 data URL，可直接双击打开）。</p>
</body>
</html>
`;
const htmlPath = join(outDir, "index.html");
writeFileSync(htmlPath, html, "utf8");

const phaseCoverage = records
  .filter((record) => !record.error)
  .map((record) => `${record.group}:${record.frames.length}`)
  .join(", ");
console.log(
  `[screen-compat-preview] ${records.length - renderErrors}/${records.length} cases · ${records.reduce((n, r) => n + (r.frames?.length ?? 0), 0)} frames · out ${outDir} · contact sheet ${htmlPath} · frames/case ${phaseCoverage}`,
);
if (renderErrors) {
  console.error(`[screen-compat-preview] FAIL — ${renderErrors} case(s) could not be rendered`);
  process.exit(1);
}
console.log("[screen-compat-preview] ok — every keep-UID case composited over the real oblique scene frame");