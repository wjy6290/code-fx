// Sample — Pixelfx scifi/teleporter-pad, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/scifi/teleporter-pad.js` at 5294518c (vendored + PROVENANCE.md). Beats
// kept: a steel pad glows on the floor, its rings rippling outward; a soft column of light rises off it and rings
// of light lift away, sparkles drifting up through them — a seamless 2.4 s loop.
//
// Oblique rebuild: the pad is a projected ground disc with a steel rim and two ripple rings expanding in the ground
// plane; the light column is a world-z frustum rising off the pad; three light rings climb the column (integer
// number of climbs per loop) and sparkles drift up through them. Everything is world-positioned, so the pad reads
// as a floor plate in the oblique camera.

import {
  clamp,
  disc,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  lightHalo,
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
import * as original from "../vendor/pixelfx/src/fx/scifi/teleporter-pad.js";

export const id = "teleporter-pad";
export const name = "传送台";
export const referenceEffectId = "pixelfx:scifi/teleporter-pad";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 5;
export const description = "地面钢制传送台：台面发光、两圈光圈向外扩散，台上升起柔和的光柱，三圈光环沿柱身上升、火花在柱中上浮，2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.24, label: "台面亮起" },
  { t: 0.6, label: "光圈向外扩散" },
  { t: 1.02, label: "光柱升起" },
  { t: 1.5, label: "光环沿柱上升" },
  { t: 1.98, label: "火花上浮" },
  { t: 2.34, label: "循环接缝" },
]);

const DUR = duration;
const PAD_R = 15;
const COLUMN_H = 40;
const RING_COUNT = 3;
const SITE_OFFSET = Object.freeze({ x: 48, y: 8 });

export function padSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#04121c", "#0a2838", "#124a5c", "#1e7888", "#32a8b0", "#68d8d8", "#b8f8f0", "#ffffff"];
const STEEL_DEFAULT = ["#0d0b12", "#1e1b26", "#363242", "#5b5566", "#8a8396"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, STEEL: fitPalette(STEEL_DEFAULT, 5), GLOW: mixHex(C[5], "#ffffff", 0.3), sparkles: sparklesOf(seed) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Height of lift ring i at a loop phase (integer climbs per loop, so the seam is exact). */
export function liftRingAt(i, phase) {
  const k = (((phase * 2 + i / RING_COUNT) % 1) + 1) % 1;
  return { z: 3 + k * (COLUMN_H - 5), k, alpha: Math.sin(k * Math.PI) };
}

/** Outward ripple ring i at a loop phase: radius expands from the pad centre and fades. */
export function rippleAt(i, phase) {
  const k = (((phase * 3 + i / 2) % 1) + 1) % 1;
  return { radius: 3 + k * (PAD_R - 2), k, alpha: 0.8 * (1 - k) };
}

const SPARKLE_COUNT = 22;
function sparklesOf(seed) {
  const out = [];
  for (let i = 0; i < SPARKLE_COUNT; i++) {
    const r = makeR(seed, i, 100);
    out.push({ i, born: r.next(), life: r.range(0.9, 1.6), r: r.range(0.5, PAD_R * 0.75), a: r.range(0, TAU), rise: r.range(6, 16), size: r.chance(0.2) ? 2 : 1 });
  }
  return out;
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

function drawPad(ctx, project, site, phase, table) {
  const { C, STEEL } = table;
  // steel plate with a lit rim and an inner circuit ring
  groundDisc(ctx, project, site, PAD_R, { step: 1.5, alphaAt: (u) => 0.92 * (1 - u * 0.15), colorAt: (u) => (u > 0.88 ? STEEL[2] : u > 0.6 ? STEEL[1] : STEEL[0]) });
  groundRing(ctx, project, site, { radius: PAD_R, thickness: 1, color: STEEL[4], alpha: 1 });
  groundRing(ctx, project, site, { radius: PAD_R * 0.78, thickness: 1, color: C[3], alpha: 0.8 });
  groundRing(ctx, project, site, { radius: PAD_R * 0.5, thickness: 1, color: C[5], alpha: 0.5 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const p = project({ x: site.x + Math.cos(a) * PAD_R * 0.64, y: site.y + Math.sin(a) * PAD_R * 0.64, z: 0.2 });
    px(ctx, p.x, p.y, C[6], 0.8);
  }
  // rippling rings expanding outward in the ground plane
  for (let i = 0; i < 2; i++) {
    const ripple = rippleAt(i, phase);
    groundRing(ctx, project, site, { radius: ripple.radius, thickness: 1, color: C[5], alpha: ripple.alpha, segments: 44 });
  }
  // the faint glow of the plate itself
  groundDisc(ctx, project, site, PAD_R * 0.85, { step: 2, alphaAt: (u) => 0.18 * (1 - u), colorAt: () => table.GLOW });
}

function drawColumn(ctx, project, site, phase, table) {
  const { C } = table;
  // the soft light column: a narrow frustum, brightest at its edges, thinning with height
  const rows = 18;
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const z = 1 + COLUMN_H * v;
    const half = 7 - 4.6 * v;
    const p = project({ x: site.x, y: site.y, z });
    for (let i = -Math.ceil(half); i <= Math.ceil(half); i++) {
      const q = Math.abs(i) / half;
      const edge = q > 0.78;
      px(ctx, p.x + i, p.y, edge ? C[6] : C[4], (edge ? 0.4 : 0.12) * (1 - v * 0.6));
    }
  }
  // rings of light lifting away up the column
  for (let i = 0; i < RING_COUNT; i++) {
    const ring = liftRingAt(i, phase);
    groundRing(ctx, project, site, { z: ring.z, radius: 7 - 4.6 * (ring.z / COLUMN_H), thickness: 1, color: C[6], alpha: 0.9 * ring.alpha, segments: 30 });
    groundRing(ctx, project, site, { z: ring.z + 0.7, radius: 7 - 4.6 * (ring.z / COLUMN_H), thickness: 1, color: C[7], alpha: 0.5 * ring.alpha, segments: 30 });
  }
  // sparkles drifting up through the column
  for (const sparkle of table.sparkles) {
    const age = loopAge(phase, sparkle.born, sparkle.life);
    if (age === null) continue;
    const k = 1 - age / sparkle.life;
    const z = 2 + age * sparkle.rise * 2;
    const p = project({ x: site.x + Math.cos(sparkle.a) * sparkle.r, y: site.y + Math.sin(sparkle.a) * sparkle.r * 0.6, z });
    px(ctx, p.x, p.y, k > 0.5 ? "#ffffff" : C[6], 0.8 * k);
    if (sparkle.size > 1) {
      px(ctx, p.x + 1, p.y, C[5], 0.7 * k);
      px(ctx, p.x, p.y - 1, C[6], 0.7 * k);
      glowPx(ctx, p.x, p.y, 2.5, C[5], 0.2 * k);
    }
  }
  // the lens flare where the column leaves the pad
  const foot = project({ x: site.x, y: site.y, z: 1 });
  disc(ctx, foot.x, foot.y, 4, C[6], 0.9);
  glowPx(ctx, foot.x, foot.y, 9, C[5], 0.4);
  clamp(0, 1);
}

function drawLight(ctx, project, site, phase, table) {
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 20, table.GLOW, 0.22);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 18 }, 16, table.C[3], 0.12);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = padSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("teleporter-pad-ground", groundPoint, (ctx, project) => drawPad(ctx, project, site, phase, table)),
    worldItem("teleporter-pad-column", groundPoint, (ctx, project) => drawColumn(ctx, project, site, phase, table)),
    worldItem("teleporter-pad-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, padRadius: PAD_R, columnHeight: COLUMN_H, rings: RING_COUNT, siteOffset: SITE_OFFSET }),
  padSiteOf,
  liftRingAt,
  rippleAt,
  tablesFor,
  particles: Object.freeze({ sparkles: SPARKLE_COUNT }),
});