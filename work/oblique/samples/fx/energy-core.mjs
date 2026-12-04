// Sample — Pixelfx scifi/energy-core, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/scifi/energy-core.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// plasma core beating in a steel cage — it swells and throws a shock ring on each beat, two tilted rings orbit it,
// and arcs jump to the bars and spark — a seamless 2.4 s loop.
//
// Oblique rebuild: the cage is a fixed world prop: a projected base disc, four vertical steel bars standing in
// world (x, y) around the core, and a top ring at world z; the core floats inside as a projected plasma sphere.
// The beat is an integer number of cycles per loop, so the shock rings expand exactly once per beat and the 2.4 s
// seam is exact; the tilted rings orbit the core in world depth (far half behind the core, near half in front).

import {
  boltPath,
  clamp,
  disc,
  drawBolt,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  lightHalo,
  loopClock,
  mixHex,
  propSite,
  px,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/scifi/energy-core.js";

export const id = "energy-core";
export const name = "能量核心";
export const referenceEffectId = "pixelfx:scifi/energy-core";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 4;
export const description = "地面钢笼里的等离子核心：每拍胀大并甩出一圈冲击环，两圈倾斜光环前后环绕，电弧跳向笼柱迸出火花，2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.24, label: "核心第一次搏动" },
  { t: 0.6, label: "冲击环扩散" },
  { t: 1.08, label: "电弧跳向笼柱" },
  { t: 1.44, label: "第二次搏动" },
  { t: 1.92, label: "倾斜光环过前景" },
  { t: 2.34, label: "循环接缝" },
]);

const DUR = duration;
const CORE_Z = 16;
const CORE_R = 6;
const BARS = 4;
const BAR_R = 13;
const BAR_TOP = 26;
const BEATS = 2; // integer beats per loop
const SITE_OFFSET = Object.freeze({ x: 44, y: -6 });

export function coreSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#04121c", "#0a2838", "#124a5c", "#1e7888", "#32a8b0", "#68d8d8", "#b8f8f0", "#ffffff"];
const STEEL_DEFAULT = ["#0d0b12", "#1e1b26", "#363242", "#5b5566", "#8a8396"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, STEEL: fitPalette(STEEL_DEFAULT, 5), GLOW: mixHex(C[5], "#ffffff", 0.3) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Beat phase in [0,1) inside the current beat, and its index (integer beats per loop). */
export function beatAt(phase) {
  const b = phase * BEATS;
  return { index: Math.floor(b) % BEATS, local: b - Math.floor(b) };
}

/** Tilted ring i at loop phase p: world offsets of its points (far/near by measured depth). */
export function ringPoint(i, phase, k) {
  const tilt = 0.9;
  const a = k * TAU + phase * TAU * (i ? 1 : -1);
  const radius = i ? 9 : 11;
  const cx = Math.cos(a) * radius;
  const cz = Math.sin(a) * radius;
  return { x: cx, y: cz * Math.sin(tilt), z: cz * Math.cos(tilt), depth: cz };
}

function drawCage(ctx, project, site, phase, table) {
  const { STEEL, C } = table;
  groundDisc(ctx, project, site, 14, { step: 1.5, alphaAt: (u) => 0.9 * (1 - u * 0.2), colorAt: (u) => (u > 0.85 ? STEEL[2] : STEEL[1]) });
  groundRing(ctx, project, site, { radius: 14, thickness: 1, color: STEEL[3], alpha: 0.9 });
  for (let b = 0; b < BARS; b++) {
    const a = (b / BARS) * TAU + 0.4;
    const bx = Math.cos(a) * BAR_R;
    const by = Math.sin(a) * BAR_R;
    for (let z = 1; z <= BAR_TOP; z += 0.7) {
      const p = project({ x: site.x + bx, y: site.y + by, z });
      px(ctx, p.x, p.y, STEEL[1]);
      px(ctx, p.x + 1, p.y, STEEL[3]);
      px(ctx, p.x - 1, p.y, STEEL[0]);
    }
    const foot = project({ x: site.x + bx, y: site.y + by, z: 0 });
    for (let i = -2; i <= 2; i++) px(ctx, foot.x + i, foot.y, STEEL[0]);
    const cap = project({ x: site.x + bx, y: site.y + by, z: BAR_TOP });
    px(ctx, cap.x, cap.y, STEEL[4]);
  }
  groundRing(ctx, project, site, { z: BAR_TOP, radius: BAR_R, thickness: 1, color: STEEL[3], alpha: 0.9, segments: 40 });
  groundRing(ctx, project, site, { z: BAR_TOP + 0.7, radius: BAR_R, thickness: 1, color: STEEL[4], alpha: 0.8, segments: 40 });
  // power feed glow on the base
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 12, C[4], 0.14 + 0.06 * Math.sin(phase * TAU * BEATS));
}

function ringScreenPoints(project, site, i, phase) {
  const pts = [];
  for (let k = 0; k < 28; k++) {
    const r = ringPoint(i, phase, k / 28);
    pts.push(project({ x: site.x + r.x, y: site.y + r.y, z: CORE_Z + r.z }));
  }
  return pts;
}

function drawCore(ctx, project, site, phase, table) {
  const { C } = table;
  const beat = beatAt(phase);
  const swell = 1 + 0.28 * Math.exp(-beat.local * 5) * Math.sin(beat.local * Math.PI);
  // far halves of the tilted rings first
  for (let i = 0; i < 2; i++) {
    const pts = ringScreenPoints(project, site, i, phase);
    for (let k = 0; k < 28; k++) {
      const r = ringPoint(i, phase, k / 28);
      if (r.depth >= 0) continue;
      px(ctx, pts[k].x, pts[k].y, C[3], 0.8);
    }
  }
  // the shock ring thrown on each beat: a projected world ring expanding around the core
  const shockR = 3 + 14 * beat.local;
  groundRing(ctx, project, site, { z: CORE_Z, radius: shockR, thickness: 1, color: C[5], alpha: 0.9 * (1 - beat.local), segments: 36 });
  groundRing(ctx, project, site, { z: CORE_Z, radius: shockR * 0.7, thickness: 1, color: C[6], alpha: 0.7 * (1 - beat.local), segments: 30 });
  // the plasma core: bright heart, banded shell
  const centre = project({ x: site.x, y: site.y, z: CORE_Z });
  for (let dy = -Math.ceil(CORE_R * swell); dy <= Math.ceil(CORE_R * swell); dy++) {
    const R = CORE_R * swell;
    const half = Math.floor(Math.sqrt(Math.max(0, R * R - dy * dy)));
    for (let dx = -half; dx <= half; dx++) {
      const d = Math.hypot(dx, dy) / R;
      px(ctx, centre.x + dx, centre.y + dy, d > 0.82 ? C[2] : d > 0.55 ? C[3] : d > 0.3 ? C[5] : "#ffffff", d > 0.55 ? 0.9 : 1);
    }
  }
  glowPx(ctx, centre.x, centre.y, 12, C[4], 0.4);
  // arcs jump from the core to the cage bars and spark
  for (let b = 0; b < BARS; b++) {
    const a = (b / BARS) * TAU + 0.4;
    const from = { x: site.x + Math.cos(a) * CORE_R, y: site.y + Math.sin(a) * CORE_R, z: CORE_Z + Math.sin(a) * 2 };
    const to = { x: site.x + Math.cos(a) * BAR_R, y: site.y + Math.sin(a) * BAR_R, z: CORE_Z - 2 + ((b * 7) % 9) };
    const on = Math.sin(phase * TAU * 3 + b * 1.7) > -0.2;
    if (!on) continue;
    drawBolt(ctx, boltPath(project, from, to, table.seed, b * 9 + Math.round(phase * 12), { amp: 2, segments: 4, t: phase * DUR }), C, { glow: 0.25, alpha: 0.85 });
    const foot = project(to);
    glowPx(ctx, foot.x, foot.y, 4, C[5], 0.35);
  }
  // near halves of the tilted rings on top
  for (let i = 0; i < 2; i++) {
    const pts = ringScreenPoints(project, site, i, phase);
    for (let k = 0; k < 28; k++) {
      const r = ringPoint(i, phase, k / 28);
      if (r.depth < 0) continue;
      px(ctx, pts[k].x, pts[k].y, C[5], 0.9);
    }
  }
}

function drawLight(ctx, project, site, phase, table) {
  const beat = beatAt(phase);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: CORE_Z }, 22, table.GLOW, 0.26 + 0.1 * Math.exp(-beat.local * 5) * Math.sin(beat.local * Math.PI));
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 18, table.C[4], 0.12);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = coreSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("energy-core-ground", groundPoint, (ctx, project) => drawCage(ctx, project, site, phase, table)),
    worldItem("energy-core-core", groundPoint, (ctx, project) => drawCore(ctx, project, site, phase, table)),
    worldItem("energy-core-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, coreZ: CORE_Z, coreRadius: CORE_R, bars: BARS, barRadius: BAR_R, barTop: BAR_TOP, beats: BEATS, siteOffset: SITE_OFFSET }),
  coreSiteOf,
  beatAt,
  ringPoint,
  tablesFor,
});