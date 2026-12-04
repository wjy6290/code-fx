// Sample — Pixelfx arcane/rune-circle, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/arcane/rune-circle.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// rune circle turning on the floor in perspective — a carousel of runes lit by chasing light, a turning square,
// ticks, motes rising off it — a seamless 4 s loop.
//
// Oblique rebuild: this is the textbook ground-layer case. The whole circle is authored in the ground plane
// (world x/y at z=0) and projected by the host, so it is an ellipsoid in the oblique camera instead of a squashed
// side-view ellipse: concentric projected rings, a carousel of rune ticks whose lit windows chase round, a
// counter-turning square, and motes rising off the rim. Rotation is an integer number of turns per loop.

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
  makeR,
  mixHex,
  propSite,
  px,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/arcane/rune-circle.js";

export const id = "rune-circle";
export const name = "符文法阵";
export const referenceEffectId = "pixelfx:arcane/rune-circle";
export const duration = 4.0;
export const loop = true;
export const defaultSeed = 5;
export const description = "地面旋转的符文法阵：同心圆与一圈方块符文，追击的亮光绕圈扫过，方块反向旋转，边缘升起光尘，4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.4, label: "法阵亮起" },
  { t: 1.1, label: "亮光追过符文" },
  { t: 1.8, label: "方块反向旋转" },
  { t: 2.5, label: "内环脉冲" },
  { t: 3.2, label: "边缘光尘上升" },
  { t: 3.9, label: "循环接缝" },
]);

const DUR = duration;
const RADIUS = 22;
const SITE_OFFSET = Object.freeze({ x: 26, y: 8 });

export function runeSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#14082a", "#2a1050", "#4a1e88", "#7433c0", "#a05ff0", "#c88cff", "#e8c8ff", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[5], "#ffffff", 0.3), motes: motesOf(seed) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Rune tick i (ground point) at a loop phase: a short radial stroke at radius r, angle a. */
export function tickAt(i, phase) {
  const a = (i / 24) * TAU + phase * TAU;
  const r0 = RADIUS * 0.72;
  const r1 = RADIUS * 0.9;
  return { a, r0, r1, lit: (Math.sin((i / 24) * TAU * 3 - phase * TAU * 4) + 1) / 2 };
}

/** Counter-turning square corner k at a loop phase (ground point). */
export function squareCornerAt(k, phase) {
  const a = (k / 4) * TAU - phase * TAU * 0.5 + Math.PI / 4;
  const r = RADIUS * 0.5;
  return { x: Math.cos(a) * r, y: Math.sin(a) * r };
}

const MOTE_COUNT = 20;
function motesOf(seed) {
  const out = [];
  for (let i = 0; i < MOTE_COUNT; i++) {
    const r = makeR(seed, i, 100);
    out.push({ i, born: r.next(), life: r.range(1.2, 2.2), a: r.range(0, TAU), r: r.range(RADIUS * 0.4, RADIUS * 0.95), rise: r.range(6, 14), size: r.chance(0.25) ? 2 : 1 });
  }
  return out;
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

function drawCircle(ctx, project, site, phase, table) {
  const C = table.C;
  // the glowing floor disc
  groundDisc(ctx, project, site, RADIUS, { step: 2, alphaAt: (u) => 0.1 * (1 - u) * (1 - u), colorAt: () => C[3] });
  // concentric projected rings
  groundRing(ctx, project, site, { radius: RADIUS, thickness: 1, color: C[5], alpha: 0.9, segments: 64 });
  groundRing(ctx, project, site, { radius: RADIUS * 0.9, thickness: 1, color: C[4], alpha: 0.7, segments: 56 });
  groundRing(ctx, project, site, { radius: RADIUS * 0.72, thickness: 1, color: C[4], alpha: 0.6, segments: 48 });
  groundRing(ctx, project, site, { radius: RADIUS * 0.36, thickness: 1, color: C[5], alpha: 0.7, segments: 40 });
  // the carousel of rune ticks, lit in a chasing window
  for (let i = 0; i < 24; i++) {
    const tick = tickAt(i, phase);
    const hot = tick.lit > 0.72;
    for (const r of [tick.r0, tick.r1]) {
      const p = project({ x: site.x + Math.cos(tick.a) * r, y: site.y + Math.sin(tick.a) * r, z: 0.2 });
      px(ctx, p.x, p.y, hot ? C[7] : C[5], hot ? 1 : 0.7);
    }
    if (hot) {
      const p = project({ x: site.x + Math.cos(tick.a) * RADIUS * 0.81, y: site.y + Math.sin(tick.a) * RADIUS * 0.81, z: 0.2 });
      px(ctx, p.x, p.y, "#ffffff");
      glowPx(ctx, p.x, p.y, 4, C[5], 0.35);
    }
  }
  // the counter-turning square
  const corners = [0, 1, 2, 3].map((k) => {
    const q = squareCornerAt(k, phase);
    return project({ x: site.x + q.x, y: site.y + q.y, z: 0.2 });
  });
  for (let k = 0; k < 4; k++) {
    const a = corners[k];
    const b = corners[(k + 1) % 4];
    linePx(ctx, a.x, a.y, b.x, b.y, C[6], 0.85);
    px(ctx, a.x, a.y, "#ffffff");
  }
  // inner pulse ring
  const pulseR = RADIUS * 0.36 + 4 * ((phase * 2) % 1);
  groundRing(ctx, project, site, { radius: pulseR, thickness: 1, color: C[6], alpha: 0.8 * (1 - ((phase * 2) % 1)), segments: 32 });
  // light motes rising off the rim
  for (const mote of table.motes) {
    const age = loopAge(phase, mote.born, mote.life);
    if (age === null) continue;
    const k = 1 - age / mote.life;
    const p = project({ x: site.x + Math.cos(mote.a + phase * TAU * 0.5) * mote.r, y: site.y + Math.sin(mote.a + phase * TAU * 0.5) * mote.r, z: 1 + age * mote.rise });
    px(ctx, p.x, p.y, k > 0.5 ? C[6] : C[4], 0.8 * k);
    if (mote.size > 1) glowPx(ctx, p.x, p.y, 2.5, C[5], 0.2 * k);
  }
  // the cold glow of the whole circle
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 0.5 }, 18, table.GLOW, 0.14);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = runeSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("rune-circle-ground", groundPoint, (ctx, project) => drawCircle(ctx, project, site, phase, table)),
    worldItem("rune-circle-light", groundPoint, (ctx, project) => {
      const pulse = 0.8 + 0.2 * Math.sin(phase * TAU * 2);
      lightHalo(ctx, project, { x: site.x, y: site.y, z: 3 }, 14, table.C[4], 0.12 * pulse);
    }),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, radius: RADIUS, ticks: 24, siteOffset: SITE_OFFSET }),
  runeSiteOf,
  tickAt,
  squareCornerAt,
  tablesFor,
  particles: Object.freeze({ motes: MOTE_COUNT }),
});