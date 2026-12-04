// Sample — Pixelfx scifi/hologram, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/scifi/hologram.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// floor projector throws a cone of light holding a turning wireframe model, scanlines roll through it, a data
// ring circles it, and it flickers, tears and jitters — a seamless 4 s loop.
//
// Oblique rebuild: the projector is a fixed world prop (projected base disc + short stand); the cone of light is a
// world-z frustum rising from the base to the model; the wireframe model is a screen-facing billboard at world
// height (a hologram has no ground orientation), turning an integer number of turns per loop; scanlines roll
// through the billboard and a data ring circles it in world depth (far half behind, near half in front).

import {
  clamp,
  disc,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  lightHalo,
  linePx,
  loopClock,
  mixHex,
  propSite,
  px,
  rand,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/scifi/hologram.js";

export const id = "hologram";
export const name = "全息投影";
export const referenceEffectId = "pixelfx:scifi/hologram";
export const duration = 4.0;
export const loop = true;
export const defaultSeed = 7;
export const description = "地面投影器投出的全息影像：光锥从投影盘升起托住一个旋转的线框模型，扫描线扫过模型、数据环前后环绕，并有闪烁与撕裂抖动，4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.4, label: "投影盘亮起" },
  { t: 1.0, label: "线框模型浮现" },
  { t: 1.6, label: "扫描线扫过" },
  { t: 2.4, label: "数据环转到前景" },
  { t: 3.1, label: "闪烁撕裂" },
  { t: 3.9, label: "循环接缝" },
]);

const DUR = duration;
const MODEL_Z = 32;
const CONE_BOTTOM = 2;
const MODEL_R = 7;
const SITE_OFFSET = Object.freeze({ x: 30, y: -18 });

export function hologramSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#04121c", "#0a2838", "#124a5c", "#1e7888", "#32a8b0", "#68d8d8", "#b8f8f0", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[5], "#ffffff", 0.3), flickerPhase: rand(seed, 1, 1) * 0.4, tearAt: 0.7 + 0.08 * rand(seed, 2, 2) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Cube wireframe vertices rotated about world z by `angle`, as local design offsets (billboard). */
export function modelVertices(phase) {
  const angle = TAU * phase;
  const cs = Math.cos(angle);
  const sn = Math.sin(angle);
  const out = [];
  for (const zc of [-1, 1]) {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      out.push({ x: (x * cs - y * sn) * MODEL_R, y: (x * sn + y * cs) * MODEL_R * 0.65 + zc * MODEL_R * 0.8, z: zc });
    }
  }
  return out;
}

/** Scanline y offsets inside the model at a loop phase (three lines rolling through the billboard). */
export function scanlinesAt(phase) {
  const lines = [];
  for (let i = 0; i < 3; i++) {
    const k = (((phase * 3 + i / 3) % 1) + 1) % 1;
    lines.push({ y: -MODEL_R * 1.4 + k * MODEL_R * 2.8, alpha: 0.7 * (1 - Math.abs(k - 0.5) * 1.4) });
  }
  return lines;
}

/** Count-up text shown on the holo panel ("OK" late in the loop) — the scanner-like readout beat. */
export function textAt(phase) {
  if (phase > 0.82) return "OK";
  return String(Math.floor(phase * 100)).padStart(2, "0");
}

function drawProjector(ctx, project, site, phase, table) {
  const { C } = table;
  // base disc + steel rim + short stand
  groundDisc(ctx, project, site, 9, { step: 1.5, alphaAt: (u) => 0.85 * (1 - u * 0.25), colorAt: (u) => (u > 0.86 ? C[3] : C[1]) });
  groundRing(ctx, project, site, { radius: 9, thickness: 1, color: C[4], alpha: 0.9 });
  groundRing(ctx, project, site, { radius: 6, thickness: 1, color: C[2], alpha: 0.8 });
  for (let z = 1; z <= 4; z += 0.7) {
    const p = project({ x: site.x, y: site.y, z });
    for (let i = -3; i <= 3; i++) px(ctx, p.x + i, p.y, i < -1 ? C[5] : i < 2 ? C[3] : C[1]);
  }
  // light pooled on the floor
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 16, C[4], 0.16);
}

function drawCone(ctx, project, site, phase, table) {
  const { C } = table;
  const flick = 0.82 + 0.18 * (Math.sin(phase * TAU * (7.3 + table.flickerPhase)) * 0.6 + Math.sin(phase * TAU * 19) * 0.4);
  // the cone of light: frustum rows from the base to under the model, brightest at the rim
  const rows = 16;
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const z = CONE_BOTTOM + (MODEL_Z - MODEL_R * 0.8 - CONE_BOTTOM) * v;
    const half = 4 + 9 * v;
    const p = project({ x: site.x, y: site.y, z });
    for (let i = -Math.ceil(half); i <= Math.ceil(half); i++) {
      const q = Math.abs(i) / half;
      const edge = q > 0.82 && q <= 1;
      px(ctx, p.x + i, p.y, edge ? C[5] : C[3], edge ? 0.35 * flick : 0.09 * flick);
    }
  }
  // the projector lens burst
  const lens = project({ x: site.x, y: site.y, z: CONE_BOTTOM });
  disc(ctx, lens.x, lens.y, 3, C[6], 0.9 * flick);
  glowPx(ctx, lens.x, lens.y, 8, C[5], 0.4 * flick);
}

function drawModel(ctx, project, site, phase, table) {
  const { C } = table;
  const centre = project({ x: site.x, y: site.y, z: MODEL_Z });
  const jitter = phase > table.tearAt && phase < table.tearAt + 0.1 ? 1 : 0;
  const tear = phase > table.tearAt + 0.02 && phase < table.tearAt + 0.06 ? 2 : 0;
  const verts = modelVertices(phase);
  const screen = verts.map((v) => ({ x: centre.x + v.x + jitter * (v.z > 0 ? 1 : -1) + tear, y: centre.y + v.y, z: v.z }));
  // edges of the cube: top square, bottom square, verticals
  const edges = [];
  for (let i = 0; i < 4; i++) {
    edges.push([i, (i + 1) % 4]);
    edges.push([4 + i, 4 + ((i + 1) % 4)]);
    edges.push([i, 4 + i]);
  }
  for (const [a, b] of edges) {
    linePx(ctx, screen[a].x, screen[a].y, screen[b].x, screen[b].y, screen[a].z > 0 || screen[b].z > 0 ? C[7] : C[5], 0.85);
    px(ctx, screen[a].x, screen[a].y, C[6]);
  }
  // scanlines rolling through the billboard
  for (const line of scanlinesAt(phase + table.flickerPhase * 0.08)) {
    if (line.alpha <= 0.05) continue;
    const y = centre.y + line.y;
    for (let x = -MODEL_R * 1.4; x <= MODEL_R * 1.4; x += 1) {
      const edge = Math.abs(x) > MODEL_R * 1.2;
      px(ctx, centre.x + x, y + (tear && x > 0 ? tear : 0), edge ? C[6] : C[7], edge ? line.alpha * 0.5 : line.alpha);
    }
  }
  // the data ring circling the model in world depth (far half behind the wireframe)
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * TAU + phase * TAU;
    const depth = Math.sin(a);
    if (depth >= 0) continue;
    const p = project({ x: site.x + Math.cos(a) * (MODEL_R * 1.5), y: site.y + Math.sin(a) * (MODEL_R * 1.5), z: MODEL_Z - 2 });
    px(ctx, p.x, p.y, C[4], 0.6);
  }
  // the readout panel under the model
  const panelY = centre.y + MODEL_R * 1.7;
  for (let x = -10; x <= 10; x++) px(ctx, centre.x + x, panelY, C[2], 0.5);
  const text = textAt(phase);
  let tx = centre.x - 4;
  for (const ch of text) {
    tx = drawGlyph(ctx, ch, tx, panelY - 6, C[6]);
  }
  // near half of the data ring on top
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * TAU + phase * TAU;
    const depth = Math.sin(a);
    if (depth < 0) continue;
    const p = project({ x: site.x + Math.cos(a) * (MODEL_R * 1.5), y: site.y + Math.sin(a) * (MODEL_R * 1.5), z: MODEL_Z - 2 });
    px(ctx, p.x, p.y, C[6], 0.9);
  }
}

// minimal 3x5 glyphs reused from the shared font (O / K / digits) — screen fixed, never projected
const GLYPH = {
  O: ["111", "101", "101", "101", "111"],
  K: ["101", "101", "110", "101", "101"],
  0: ["111", "101", "101", "101", "111"],
  1: ["010", "110", "010", "010", "111"],
  2: ["111", "001", "111", "100", "111"],
  3: ["111", "001", "111", "001", "111"],
  4: ["101", "101", "111", "001", "001"],
  5: ["111", "100", "111", "001", "111"],
  6: ["111", "100", "111", "101", "111"],
  7: ["111", "001", "010", "010", "010"],
  8: ["111", "101", "111", "101", "111"],
  9: ["111", "101", "111", "001", "111"],
};
function drawGlyph(ctx, ch, x, y, color) {
  const rows = GLYPH[ch];
  if (!rows) return x + 4;
  for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (rows[r][c] === "1") px(ctx, x + c, y + r, color);
  return x + 4;
}

function drawLight(ctx, project, site, phase, table) {
  const flick = 0.82 + 0.18 * (Math.sin(phase * TAU * 7.3) * 0.6 + Math.sin(phase * TAU * 19) * 0.4);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: MODEL_Z }, 20, table.C[4], 0.2 * (0.82 + 0.18 * Math.sin(phase * TAU * (7.3 + table.flickerPhase))));
  lightHalo(ctx, project, { x: site.x, y: site.y, z: MODEL_Z * 0.5 }, 14, table.C[3], 0.1 * flick);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = hologramSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("hologram-projector", groundPoint, (ctx, project) => drawProjector(ctx, project, site, phase, table)),
    worldItem("hologram-cone", groundPoint, (ctx, project) => drawCone(ctx, project, site, phase, table)),
    worldItem("hologram-model", groundPoint, (ctx, project) => drawModel(ctx, project, site, phase, table)),
    worldItem("hologram-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, modelZ: MODEL_Z, coneBottom: CONE_BOTTOM, modelRadius: MODEL_R, siteOffset: SITE_OFFSET }),
  hologramSiteOf,
  modelVertices,
  scanlinesAt,
  textAt,
  tablesFor,
});