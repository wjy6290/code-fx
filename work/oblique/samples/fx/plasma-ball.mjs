// Sample — Pixelfx lightning/plasma-ball, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/lightning/plasma-ball.js` at 5294518c (vendored + PROVENANCE.md). Beats
// kept: a glass globe on a dark pedestal; wandering plasma tendrils reach from the core to the glass and fan out
// in bright feet where they touch it, lighting the stand and the floor — a seamless 3 s loop.
//
// Oblique rebuild: the pedestal is a fixed world prop (projected disc + short world-z column + rim ring), the
// globe a floating screen-facing sphere at world height, and every tendril a jagged 3D path from the core to a
// point on the sphere (bright foot where it lands). The whole loop uses integer-frequency noise (and a full integer
// number of tendril cycles) so the 3 s seam is exact.

import {
  boltPath,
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
  noiseFor,
  propSite,
  px,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/lightning/plasma-ball.js";

export const id = "plasma-ball";
export const name = "等离子球";
export const referenceEffectId = "pixelfx:lightning/plasma-ball";
export const duration = 3.0;
export const loop = true;
export const defaultSeed = 6;
export const description = "暗色基座上的玻璃等离子球：核心向玻璃内壁伸出游走的电弧，触壁处炸开亮脚，照亮基座与地面，3s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "核心亮起" },
  { t: 0.9, label: "电弧伸展" },
  { t: 1.5, label: "触壁亮脚" },
  { t: 2.1, label: "电弧游走换向" },
  { t: 2.7, label: "玻璃反光" },
  { t: 2.94, label: "循环接缝" },
]);

const DUR = duration;
const GLOBE_Z = 16;
const GLOBE_R = 8;
const PEDESTAL_Z = 6;
const SITE_OFFSET = Object.freeze({ x: 38, y: -14 });

export function plasmaSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#120a2a", "#2a1450", "#4a2280", "#7a3ac0", "#a868e8", "#d0a8ff", "#f0e0ff", "#ffffff"];
const IRON_DEFAULT = ["#0d0b12", "#1e1b26", "#363242", "#5b5566", "#8a8396"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, IRON: fitPalette(IRON_DEFAULT, 5), GLOW: mixHex(C[5], "#ffffff", 0.3), N: noiseFor(DUR) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Tendril i at loop phase p: a unit direction on the globe surface, and the phase offset of its wander. */
export function tendrilAt(i, phase) {
  const base = (i / 6) * TAU;
  const th = base + phase * TAU * (i % 2 ? 1 : -1) + Math.sin(phase * TAU * 2 + i) * 0.3;
  const bx = Math.cos(th);
  const by = Math.sin(th) * 0.55;
  const bz = Math.sqrt(Math.max(0, 1 - bx * bx - by * by)) * (Math.sin(th * 1.7) >= 0 ? 1 : -1);
  return { th, bx, by, bz };
}

function drawPedestal(ctx, project, site, phase, table) {
  const { C, IRON } = table;
  // base: a dark projected disc with a steel rim, plus a short column
  groundDisc(ctx, project, site, 13, { step: 1.5, alphaAt: (u) => 0.9 * (1 - u * 0.3), colorAt: (u) => (u > 0.85 ? IRON[2] : IRON[1]) });
  groundRing(ctx, project, site, { radius: 13, thickness: 1, color: IRON[3], alpha: 0.9 });
  groundRing(ctx, project, site, { radius: 10, thickness: 1, color: IRON[0], alpha: 0.8 });
  for (let z = 0; z <= PEDESTAL_Z; z += 0.7) {
    const p = project({ x: site.x, y: site.y, z });
    for (let i = -4; i <= 4; i++) px(ctx, p.x + i, p.y, i < -2 ? IRON[3] : i < 2 ? IRON[1] : IRON[0]);
  }
  const top = project({ x: site.x, y: site.y, z: PEDESTAL_Z });
  for (let i = -6; i <= 6; i++) px(ctx, top.x + i, top.y, i < -4 ? mixHex(IRON[4], C[4], 0.3) : IRON[2]);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: PEDESTAL_Z }, 10, C[4], 0.2);
}

function drawGlobe(ctx, project, site, phase, table) {
  const { C } = table;
  const centre = project({ x: site.x, y: site.y, z: GLOBE_Z });
  // glass sphere: bright rim, transparent interior with the plasma core
  for (let dy = -GLOBE_R; dy <= GLOBE_R; dy++) {
    const half = Math.floor(Math.sqrt(Math.max(0, GLOBE_R * GLOBE_R - dy * dy)));
    for (let dx = -half; dx <= half; dx++) {
      const d = Math.hypot(dx, dy) / GLOBE_R;
      if (d > 0.9) px(ctx, centre.x + dx, centre.y + dy, mixHex(C[3], "#ffffff", 0.2), 0.7);
      else if (d > 0.62) px(ctx, centre.x + dx, centre.y + dy, C[2], 0.28);
    }
  }
  // the plasma core, beating
  const beat = 0.8 + 0.2 * Math.sin(phase * TAU * 3);
  disc(ctx, centre.x, centre.y, 3.2 * beat, C[5], 0.9);
  disc(ctx, centre.x, centre.y, 1.8 * beat, "#ffffff", 1);
  glowPx(ctx, centre.x, centre.y, 12, C[4], 0.4 * beat);
  // wandering tendrils from the core to the glass, with bright feet where they touch
  for (let i = 0; i < 6; i++) {
    const tr = tendrilAt(i, phase);
    const from = { x: site.x, y: site.y, z: GLOBE_Z };
    const to = { x: site.x + tr.bx * GLOBE_R, y: site.y + tr.by * GLOBE_R, z: GLOBE_Z + tr.bz * GLOBE_R };
    const pts = boltPath(project, from, to, table.seed, i * 11 + Math.round(phase * 9), { amp: 1.8, segments: 4, t: phase * DUR });
    drawBolt(ctx, pts, C, { glow: 0.22, alpha: 0.9 });
    const foot = project(to);
    disc(ctx, foot.x, foot.y, 1.6, "#ffffff", 0.9);
    glowPx(ctx, foot.x, foot.y, 6, C[4], 0.35);
  }
  // a reflection highlight on the upper-left of the glass
  const hi = project({ x: site.x - GLOBE_R * 0.45, y: site.y, z: GLOBE_Z + GLOBE_R * 0.5 });
  px(ctx, hi.x, hi.y, "#ffffff");
  px(ctx, hi.x + 1, hi.y, C[6], 0.8);
}

function drawLight(ctx, project, site, phase, table) {
  const { C } = table;
  lightHalo(ctx, project, { x: site.x, y: site.y, z: GLOBE_Z }, 20, table.GLOW, 0.26);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: PEDESTAL_Z }, 14, C[4], 0.18);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 0.5 }, 20, C[3], 0.1);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = plasmaSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("plasma-ball-ground", groundPoint, (ctx, project) => drawPedestal(ctx, project, site, phase, table)),
    worldItem("plasma-ball-globe", groundPoint, (ctx, project) => drawGlobe(ctx, project, site, phase, table)),
    worldItem("plasma-ball-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, globeZ: GLOBE_Z, globeRadius: GLOBE_R, pedestalZ: PEDESTAL_Z, siteOffset: SITE_OFFSET }),
  plasmaSiteOf,
  tendrilAt,
  tablesFor,
  tendrils: 6,
});