// Sample — Pixelfx water/bubbles, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/water/bubbles.js` at 5294518c (vendored + PROVENANCE.md). Beats kept:
// bubbles stream up from a vent of pebbles, wobbling and swelling as they rise, they flare as they cross shafts
// of light, then dome up and pop at the surface — a seamless 4 s loop.
//
// Oblique rebuild: the vent is a fixed world prop (pebble heap + dark mouths on the ground plane); the bubbles
// rise in world z from three mouths, wobble in world x/y and swell as they climb, and pop on a projected
// "surface" ring at SURFACE_Z (the water plane is horizontal in this camera, so the surface is a world ring, not
// a screen line). The light shafts of the original become a dithered shaft pattern projected down from the
// surface onto the ground pool; every bubble is born on a fixed loop phase from hash randomness.

import {
  bubblePx,
  clamp,
  disc,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundLightPool,
  groundRing,
  lightHalo,
  loopClock,
  makeR,
  mixHex,
  propSite,
  px,
  rand,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/water/bubbles.js";

export const id = "bubbles";
export const name = "气泡泉";
export const referenceEffectId = "pixelfx:water/bubbles";
export const duration = 4.0;
export const loop = true;
export const defaultSeed = 4;
export const description = "地面气泡泉：石砾喷口里三股气泡沿世界 z 上升、边升边胀并左右摆动，在高处的水面环上鼓泡破裂，光柱与地面光斑同步闪动，4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.4, label: "气泡从喷口冒出" },
  { t: 1.1, label: "三股气泡分叉" },
  { t: 1.9, label: "气泡胀大" },
  { t: 2.6, label: "穿过光柱发亮" },
  { t: 3.3, label: "水面鼓泡破裂" },
  { t: 3.92, label: "循环接缝" },
]);

const DUR = duration;
const SURFACE_Z = 52; // world height where the bubbles dome and pop
const POOL_R = 18;
const MOUTHS = [-5, 1, 6];
const SITE_OFFSET = Object.freeze({ x: 34, y: -22 });

export function bubblesSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#061c33", "#0a3358", "#0f5580", "#1878a8", "#2fa3c8", "#62c9e0", "#a8ecf0", "#e8ffff"];
const ROCK_DEFAULT = ["#22222c", "#34343f", "#4a4a56", "#63636f", "#82828e", "#a0a0aa"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = {
    seed,
    C,
    ROCK: fitPalette(ROCK_DEFAULT, 6),
    GLOW: mixHex(C[5], "#ffffff", 0.2),
    bubbles: bubblesOf(seed),
    motes: motesOf(seed),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

const BUBBLE_COUNT = 46;
function bubblesOf(seed) {
  const out = [];
  for (let i = 0; i < BUBBLE_COUNT; i++) {
    const r = makeR(seed, i, 100);
    const mouth = MOUTHS[i % 3];
    const r0 = r.chance(0.7) ? r.range(0.5, 1.4) : r.range(1.6, 2.6);
    const vy = 30 + 9 * r0 + r.range(-4, 4);
    out.push({
      i,
      mouth,
      born: r.next(),
      life: SURFACE_Z / vy + 0.2,
      r0,
      vy,
      drift: r.range(-4, 4),
      wf: r.range(3, 6),
      wa: 0.8 + r0 * 1.2,
      ph0: r.range(0, TAU),
      flare: r.next(),
    });
  }
  return out;
}

/** Pure bubble state at a loop age: rise height, wobble, radius and whether it has reached the surface. */
export function bubbleAt(phase, bubble) {
  const age = ((((phase - bubble.born) % 1) + 1) % 1) * DUR;
  if (age >= bubble.life) return null;
  const fresh = age < 0.05;
  const rise = -2 + bubble.vy * age;
  const k = clamp(rise / SURFACE_Z, 0, 1);
  const x = bubble.mouth + bubble.drift * k + Math.sin(age * bubble.wf + bubble.ph0) * bubble.wa * k;
  const y = Math.sin(age * bubble.wf * 0.7 + bubble.ph0 * 1.3) * bubble.wa * 0.35 * k;
  const r = bubble.r0 * (1 + 0.45 * k);
  const atSurface = rise + r > SURFACE_Z;
  return { age, fresh, x, y, z: Math.min(rise, SURFACE_Z - r), r, k, atSurface, phase };
}

const MOTE_COUNT = 26;
function motesOf(seed) {
  const out = [];
  for (let i = 0; i < MOTE_COUNT; i++) {
    const r = makeR(seed, i, 700);
    out.push({ i, born: r.next(), life: DUR, x: r.range(-POOL_R + 6, POOL_R - 6), z: r.range(4, SURFACE_Z - 4), vy: r.range(2, 6), a: r.range(0, TAU), tw: r.range(1, 3) });
  }
  return out;
}

/** One bubble: shaded rim + see-through body, then its dome/pop at the surface. */
function drawBubble(ctx, project, site, table, st) {
  const C = table.C;
  const p = project({ x: site.x + st.x, y: site.y + st.y, z: st.z });
  if (!st.atSurface) {
    bubblePx(ctx, project, { x: site.x + st.x, y: site.y + st.y, z: st.z }, st.r, 0.75, C[5], C[7]);
    if (st.r > 1.2) {
      glowPx(ctx, p.x, p.y, st.r * 2 + 1, C[5], 0.12 + 0.18 * Math.sin(st.phase * TAU * 2 + st.age));
      // the light shafts: bubbles flare when they cross one
      const shaft = Math.max(0, Math.sin((st.x + st.z * 0.32) * 0.16 + st.phase * TAU) * 0.6 + Math.sin((st.x + st.z * 0.32) * 0.07 - st.phase * TAU + 1) * 0.4 - 0.35) / 0.65;
      if (shaft > 0.1) px(ctx, p.x - 1, p.y - 1, "#ffffff", 0.8 * shaft);
    }
  } else {
    // doming up and popping: a half ring on the surface, then an expanding splash ring
    const since = (SURFACE_Z - st.z) / st.vy;
    if (since < 0.12 && st.r >= 1.4) {
      groundRing(ctx, project, { x: site.x + st.x, y: site.y + st.y }, { z: SURFACE_Z + 0.5, radius: st.r + 0.5, thickness: 1, color: C[6], alpha: 0.9 });
      const top = project({ x: site.x + st.x - st.r * 0.4, y: site.y + st.y, z: SURFACE_Z + 1 });
      px(ctx, top.x, top.y, "#ffffff");
    } else if (since < (st.r >= 1.4 ? 0.32 : 0.2)) {
      const k = clamp((since - (st.r >= 1.4 ? 0.12 : 0)) / 0.2);
      const w = Math.max(1, st.r + 1 + k * 4);
      groundRing(ctx, project, { x: site.x + st.x, y: site.y + st.y }, { z: SURFACE_Z + 0.3, radius: w, thickness: 1, color: C[6], alpha: 0.8 * (1 - k) });
      if (st.r >= 1.4 && k < 0.6) {
        const a = project({ x: site.x + st.x - 1.4, y: site.y + st.y, z: SURFACE_Z + 2 - k * 4 });
        const b = project({ x: site.x + st.x + 1.4, y: site.y + st.y, z: SURFACE_Z + 2.5 - k * 5 });
        px(ctx, a.x, a.y, C[6]);
        px(ctx, b.x, b.y, C[6]);
      }
    }
  }
}

function drawGround(ctx, project, site, phase, table) {
  const C = table.C;
  // shallow water pool: dark see-through water with a lit far rim and light shafts on the floor
  groundDisc(ctx, project, site, POOL_R, {
    step: 1.5,
    alphaAt: (u) => 0.62 * Math.min(1, (1 - u) * 4),
    colorAt: (u, wx, wy) => (u > 0.9 ? C[2] : Math.hypot(wx, wy) < 6 ? C[1] : C[0]),
  });
  groundRing(ctx, project, site, { radius: POOL_R, thickness: 1, color: C[3], alpha: 0.8 });
  groundRing(ctx, project, site, { radius: POOL_R * 0.8, thickness: 1, color: C[2], alpha: 0.5 });
  // light shafts falling through the water, projected on the floor, shimmering with the loop
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + phase * TAU;
    const r = 4 + (i % 3) * 5;
    const x = site.x + Math.cos(a) * r;
    const y = site.y + Math.sin(a) * r;
    const p = project({ x, y, z: 0 });
    const s = 0.5 + 0.5 * Math.sin(phase * TAU * 2 + i * 1.7);
    px(ctx, p.x, p.y, C[4], 0.35 + 0.4 * s);
    if (s > 0.7) px(ctx, p.x + 1, p.y, C[5], 0.5);
  }
  // the vent: a heap of pebbles round three dark mouths (upstream `rock()` + MOUTHS)
  const pebbles = [
    [-9, -3, 2.4],
    [-4, -2, 1.8],
    [3.5, -2.4, 2.2],
    [9, -2.8, 2.6],
    [0, -1.2, 1.4],
    [-12.5, -1.6, 1.6],
  ];
  for (const [dx, dy, rr] of pebbles) drawPebble(ctx, project, site, dx, dy, rr, table.ROCK);
  for (const m of MOUTHS) {
    const p = project({ x: site.x + m, y: site.y - 1, z: 0.5 });
    px(ctx, p.x, p.y, table.ROCK[0]);
    px(ctx, p.x + 1, p.y, table.ROCK[0]);
  }
  groundLightPool(ctx, project, site, 14, table.GLOW, 0.08, 3);
}

function drawPebble(ctx, project, site, dx, dy, rr, ST) {
  const cx = site.x + dx;
  const cy = site.y + dy;
  const n = Math.round(rr * 2.2);
  for (let j = -n; j <= n; j++) {
    const w = Math.floor(Math.sqrt(Math.max(0, n * n - j * j)));
    const p = project({ x: cx, y: cy + j * 0.7, z: 0.4 });
    for (let i = -w; i <= w; i++) {
      const lit = i + j < -rr * 0.6;
      px(ctx, p.x + i, p.y, lit ? ST[5] : i + j < rr * 0.3 ? ST[3] : ST[2]);
    }
  }
}

function drawSurface(ctx, project, site, phase, table) {
  const C = table.C;
  // the "surface" the bubbles dome against: a projected world ring with running glints
  groundRing(ctx, project, site, { z: SURFACE_Z, radius: POOL_R * 0.9, thickness: 1, color: C[5], alpha: 0.55 });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU - phase * TAU;
    const glint = Math.sin(a * 3 + phase * TAU * 3) * Math.sin(a * 5 - phase * TAU) > 0.3;
    const p = project({ x: site.x + Math.cos(a) * POOL_R * 0.9, y: site.y + Math.sin(a) * POOL_R * 0.9, z: SURFACE_Z });
    if (glint) px(ctx, p.x, p.y, "#ffffff", 0.8);
  }
  lightHalo(ctx, project, { x: site.x, y: site.y, z: SURFACE_Z }, 20, table.GLOW, 0.12);
}

function drawStream(ctx, project, site, phase, table) {
  for (const bubble of table.bubbles) {
    const st = bubbleAt(phase, bubble);
    if (st) drawBubble(ctx, project, site, table, st);
  }
  // drifting specks catching the light
  for (const mote of table.motes) {
    const age = ((((phase - mote.born) % 1) + 1) % 1) * DUR;
    const z = mote.z + mote.vy * age;
    if (z > SURFACE_Z - 2) continue;
    const x = site.x + mote.x + Math.sin(age * 1.3 + mote.a) * 3;
    const p = project({ x, y: site.y + Math.cos(age * 1.1 + mote.a) * 2, z });
    const tw = 0.5 + 0.5 * Math.sin(age * mote.tw * 2 + mote.a);
    px(ctx, p.x, p.y, tw > 0.75 ? "#ffffff" : table.C[5], 0.5 + 0.4 * tw);
  }
}

function drawLight(ctx, project, site, phase, table) {
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 10 }, 14, table.GLOW, 0.12);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 30 }, 18, table.C[4], 0.08);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = bubblesSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("bubbles-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("bubbles-surface", groundPoint, (ctx, project) => drawSurface(ctx, project, site, phase, table)),
    worldItem("bubbles-stream", groundPoint, (ctx, project) => drawStream(ctx, project, site, phase, table)),
    worldItem("bubbles-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, surfaceZ: SURFACE_Z, poolRadius: POOL_R, siteOffset: SITE_OFFSET }),
  bubblesSiteOf,
  bubbleAt,
  tablesFor,
  mouths: MOUTHS,
  particles: Object.freeze({ bubbles: BUBBLE_COUNT, motes: MOTE_COUNT }),
});