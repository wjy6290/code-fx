// Sample — Pixelfx lightning/tesla-coil, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/lightning/tesla-coil.js` at 5294518c (vendored + PROVENANCE.md). Beats
// kept: a copper coil under a steel torus throws branching arcs that lash out in volleys, now and then striking
// the floor in a spray of sparks, lighting the metal and the ground — a seamless 2.4 s loop.
//
// Oblique rebuild: the coil is a fixed world prop: a projected base disc, a world-z copper column with banded
// rings, and a steel torus at the top drawn as a projected world ring. Arcs are 3D jagged paths from the torus rim
// to points in the air, and in the floor-strike window one of them lashes to the ground with a spark spray. The
// volley windows are integer fractions of the loop, so the 2.4 s seam is exact.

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
import * as original from "../vendor/pixelfx/src/fx/lightning/tesla-coil.js";

export const id = "tesla-coil";
export const name = "特斯拉线圈";
export const referenceEffectId = "pixelfx:lightning/tesla-coil";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 9;
export const description = "地面铜线圈与顶部钢环：钢环向四周甩出分叉电弧、成组齐射，偶尔劈到地面炸出一片火花，照亮铜环与地面，2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "铜环蓄能" },
  { t: 0.72, label: "第一组电弧齐射" },
  { t: 1.2, label: "电弧分叉" },
  { t: 1.62, label: "劈到地面炸火花" },
  { t: 2.04, label: "余光渐暗" },
  { t: 2.34, label: "循环接缝" },
]);

const DUR = duration;
const COIL_H = 24;
const TORUS_R = 8;
const TORUS_Z = 26;
const SITE_OFFSET = Object.freeze({ x: 46, y: 2 });

export function coilSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#120a2a", "#2a1450", "#4a2280", "#7a3ac0", "#a868e8", "#d0a8ff", "#f0e0ff", "#ffffff"];
const COPPER_DEFAULT = ["#3a2010", "#6a3a16", "#a0602a", "#cf8a4a", "#f0c08a"];
const STEEL_DEFAULT = ["#0d0b12", "#1e1b26", "#363242", "#5b5566", "#8a8396"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = {
    seed,
    C,
    COPPER: fitPalette(COPPER_DEFAULT, 5),
    STEEL: fitPalette(STEEL_DEFAULT, 5),
    GLOW: mixHex(C[5], "#ffffff", 0.3),
    arcs: Array.from({ length: 7 }, (_, i) => ({ i, born: (i * 0.37) % 1, life: 0.2 + 0.14 * ((i * 7) % 3), th: (i / 7) * TAU, len: 10 + ((i * 13) % 9) })),
    spray: Array.from({ length: 26 }, (_, i) => ({ i, born: 0.58 + ((i * 0.17) % 0.1), life: 0.18 + 0.12 * ((i * 5) % 3), side: i % 2 ? 1 : -1, vx: 8 + ((i * 11) % 14), vz: 4 + ((i * 7) % 16) })),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Volley strength of the coil arcs at a loop phase: two integer-frequency volleys per loop. */
export function volleyAt(phase) {
  const a = Math.max(0, Math.sin(phase * TAU * 2));
  const b = Math.max(0, Math.sin(phase * TAU * 2 - 0.9));
  return clamp(a * 0.7 + b * 0.6, 0, 1);
}

/** True inside the floor-strike window (0.52..0.72 of the loop). */
export const floorStrikeAt = (phase) => phase > 0.52 && phase < 0.72;

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

function drawCoil(ctx, project, site, phase, table) {
  const { COPPER, STEEL, C } = table;
  const volley = volleyAt(phase);
  // base disc + steel rim
  groundDisc(ctx, project, site, 12, { step: 1.5, alphaAt: (u) => 0.9 * (1 - u * 0.25), colorAt: (u) => (u > 0.85 ? STEEL[2] : STEEL[1]) });
  groundRing(ctx, project, site, { radius: 12, thickness: 1, color: COPPER[3], alpha: 0.9 });
  // the copper column with banded rings
  for (let z = 1; z <= COIL_H; z += 0.7) {
    const p = project({ x: site.x, y: site.y, z });
    const w = 3.2 - (z / COIL_H) * 0.8;
    for (let i = -Math.ceil(w); i <= Math.ceil(w); i++) {
      const band = Math.round(z / 3) % 2 === 0;
      px(ctx, p.x + i, p.y, i < -1 ? COPPER[4] : band ? COPPER[3] : COPPER[2]);
    }
  }
  // the steel torus on top: a projected world ring, with a lit upper edge
  groundRing(ctx, project, site, { z: TORUS_Z, radius: TORUS_R, thickness: 2, color: STEEL[2], alpha: 1, segments: 48 });
  groundRing(ctx, project, site, { z: TORUS_Z + 0.7, radius: TORUS_R, thickness: 1, color: STEEL[4], alpha: 1, segments: 48 });
  groundRing(ctx, project, site, { z: TORUS_Z - 0.7, radius: TORUS_R, thickness: 1, color: STEEL[0], alpha: 1, segments: 48 });
  // metal catches the arcs, and the torus shimmers even between volleys (keeps every frame alive)
  const torus = project({ x: site.x - TORUS_R * 0.7, y: site.y, z: TORUS_Z });
  px(ctx, torus.x, torus.y, mixHex(STEEL[4], C[5], 0.4 * volley + 0.2));
  const shimmer = project({ x: site.x + TORUS_R * 0.65, y: site.y, z: TORUS_Z + (Math.sin(phase * TAU * 3) > 0 ? 0.7 : -0.7) });
  px(ctx, shimmer.x, shimmer.y, mixHex(STEEL[3], C[6], 0.35 + 0.2 * Math.sin(phase * TAU * 3)));
  lightHalo(ctx, project, { x: site.x, y: site.y, z: TORUS_Z }, 12, C[4], 0.2 * volley);
}

function drawArcs(ctx, project, site, phase, table) {
  const { C } = table;
  const volley = volleyAt(phase);
  const strike = floorStrikeAt(phase);
  for (const arc of table.arcs) {
    const age = loopAge(phase, arc.born, arc.life);
    if (age === null) continue;
    const k = 1 - age / arc.life;
    const on = volley > 0.18;
    if (!on) continue;
    const th = arc.th + Math.sin(phase * TAU + arc.i) * 0.5;
    const orbit = { x: site.x + Math.cos(th) * TORUS_R, y: site.y + Math.sin(th) * TORUS_R * 0.55, z: TORUS_Z + Math.sin(th * 1.7) * 2 };
    const air = { x: site.x + Math.cos(th) * (TORUS_R + arc.len), y: site.y + Math.sin(th) * (TORUS_R + arc.len) * 0.6, z: TORUS_Z + 2 + Math.sin(th * 2 + phase * TAU * 2) * 6 };
    const to = strike && arc.i === 0 ? { x: site.x + Math.cos(th) * (TORUS_R + 4), y: site.y + Math.sin(th) * (TORUS_R + 4), z: 0.5 } : air;
    drawBolt(ctx, boltPath(project, orbit, to, table.seed, arc.i * 13 + Math.round(phase * 10), { amp: 2.6, segments: 6, t: phase * DUR }), C, { glow: 0.25 * k, alpha: 0.9 * k, width: 1 });
    if (strike && arc.i === 0) {
      const hit = project(to);
      glowPx(ctx, hit.x, hit.y, 8, C[6], 0.6);
      disc(ctx, hit.x, hit.y, 2.4, "#ffffff", 0.9);
    }
  }
  // the floor strike's spark spray
  if (strike) {
    for (const spark of table.spray) {
      const age = loopAge(phase, spark.born, spark.life);
      if (age === null) continue;
      const k = 1 - age / spark.life;
      const z = Math.max(0.3, 0.5 + spark.vz * age - 0.5 * 160 * age * age);
      const p = project({ x: site.x + spark.side * spark.vx * age, y: site.y, z });
      px(ctx, p.x, p.y, k > 0.5 ? "#ffffff" : C[5], 0.9 * k);
      if (Math.round(age * 40) % 2 === 0) px(ctx, p.x, p.y + 1, C[3], 0.7 * k);
    }
  }
}

function drawLight(ctx, project, site, phase, table) {
  const volley = volleyAt(phase);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: TORUS_Z }, 24, table.GLOW, 0.22 * volley + 0.05 + 0.02 * Math.sin(phase * TAU * 3));
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 2 }, 20, table.C[4], 0.12 * volley);
  if (floorStrikeAt(phase)) lightHalo(ctx, project, { x: site.x + 8, y: site.y + 2, z: 1 }, 14, "#ffffff", 0.35);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = coilSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("tesla-coil-ground", groundPoint, (ctx, project) => drawCoil(ctx, project, site, phase, table)),
    worldItem("tesla-coil-arcs", groundPoint, (ctx, project) => drawArcs(ctx, project, site, phase, table)),
    worldItem("tesla-coil-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, coilHeight: COIL_H, torusRadius: TORUS_R, torusZ: TORUS_Z, siteOffset: SITE_OFFSET }),
  coilSiteOf,
  volleyAt,
  floorStrikeAt,
  tablesFor,
  arcs: 7,
});