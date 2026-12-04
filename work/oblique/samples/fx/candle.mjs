// Sample — Pixelfx fire/candle, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/fire/candle.js` at 5294518c (vendored copy + PROVENANCE.md). Beats kept:
// a wax candle in a brass dish; a calm flame with a blue root that sways and now and then stretches tall; a halo
// of warm light in which dust motes drift; a bead of wax swelling at the rim, running down the long drip and
// setting into its bulb; a thread of smoke; warm light on the floor — a seamless 4 s loop.
//
// Oblique rebuild:
//   * the candle is a fixed world prop at `caster feet(t=0) + SITE_OFFSET`, queried only at t=0, so it never
//     follows the caster and is identical for all eight facings;
//   * the dish is a projected ground-plane disc/rim; the wax pillar, drips, wick and flame are rows stacked up
//     world z (the pillar is a vertical world column, the flame is the shared z-stacked flame tongue); the wax
//     bead slides down the drip in world z, so the 4 s bead phase survives in the oblique view;
//   * the flame is the upstream `CALM` five-layer tongue with the blue `root` dots at its base; the halo, hot
//     core and floor pool are separate draw items so they glow behind/under the prop and flame;
//   * motes and smoke are closed-form looped particles (fixed birth phase from `rand(seed,i,salt)`), so the loop
//     is seamless and any frame can be evaluated on its own.

import {
  clamp,
  disc,
  fitPalette,
  flameTongue,
  glowPx,
  groundDisc,
  groundItem,
  groundLightPool,
  hotFirst,
  lightHalo,
  loopClock,
  makeR,
  mixHex,
  noiseFor,
  propSite,
  px,
  rect,
  sanitizeSeed,
  smooth,
  TAU,
  worldItem,
  worldRim,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/fire/candle.js";

export const id = "candle";
export const name = "蜡烛";
export const referenceEffectId = "pixelfx:fire/candle";
export const duration = 4.0;
export const loop = true;
export const defaultSeed = 2;
export const description = "地面固定黄铜烛台：白蜡烛与长烛泪、蓝色焰根上的安静火苗、光晕中飘动的尘埃、蜡珠沿烛泪滑落、连接缝都平滑的 4s 循环。";

export const keyframes = Object.freeze([
  { t: 0.36, label: "烛焰摇曳" },
  { t: 1.1, label: "蜡珠鼓起" },
  { t: 2.0, label: "蜡珠下滑" },
  { t: 2.9, label: "烛焰拉高" },
  { t: 3.42, label: "蜡珠凝结" },
  { t: 3.92, label: "循环接缝" },
]);

// ---- timeline / site -----------------------------------------------------------------------------

const DUR = duration;
const TOP_Z = 14.4; // top rim of the wax pillar (world z)
const BASE_Z = 1.2; // where the wax meets the dish
const DRIP_Z0 = TOP_Z - 1.2; // the bead swells at the rim
const DRIP_Z1 = 7.0; // and sets into the bulb here
const DRIP_X = 4.2;
const WICK_Z = TOP_Z + 1.4; // wick top / flame root
const FLAME_H = 12.4; // upstream `12 * (1 + stretch)`
export const SITE_OFFSET = Object.freeze({ x: 26, y: -8 });

/** Fixed world ground point of the candle (the feet anchor is only queried at t=0). */
export function candleSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const FIRE_DEFAULT = ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const ROOT_DEFAULT = ["#1b2a8a", "#3a62e0", "#7fb4ff"];
const WAX_DEFAULT = ["#2e201e", "#5e4436", "#8e6e58", "#b8957a", "#d8b896", "#f0dcc0"];
const BRASS_DEFAULT = ["#2a1a10", "#6a4a1e", "#b4862e", "#e8c060", "#fff0b0"];

// Calm flame layers (upstream CALM): [width share, height share, hot-first ramp index].
const CALM = [[1, 1, 5], [0.8, 0.88, 3], [0.6, 0.72, 2], [0.38, 0.52, 1], [0.18, 0.3, 0]];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const F = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : FIRE_DEFAULT, 9);
  const H = hotFirst(F);
  const ROOT = fitPalette(Array.isArray(original.meta.options?.root) ? original.meta.options.root : ROOT_DEFAULT, 3);
  const WAX = fitPalette(Array.isArray(original.meta.options?.wax) ? original.meta.options.wax : WAX_DEFAULT, 6);
  const BRASS = fitPalette(Array.isArray(original.meta.options?.brass) ? original.meta.options.brass : BRASS_DEFAULT, 5);
  const N = noiseFor(DUR);
  // upstream `N(rate, seed, off)` = NL(t, rate*0.35, ...): the candle moves slowly
  const Nc = (t, rate, s = 0, off = 0) => N(t, rate * 0.35, seed + s, off);
  tables = {
    seed,
    F,
    H,
    ROOT,
    WAX,
    BRASS,
    N,
    Nc,
    GLOW: mixHex(mixHex(H[3], H[4], 0.5), "#ffffff", 0.3),
    flicker(t) {
      return 0.86 + 0.08 * N(t, 2, seed + 1) + 0.06 * N(t, 7, seed + 2);
    },
    motes: motesOf(seed),
    smoke: smokeOf(seed),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Pure candle-flame state at a loop phase (also used by the acceptance suite). */
export function flameAt(seed, phase) {
  const { Nc, flicker } = tablesFor(seed);
  const t = phase * DUR;
  const fl = flicker(t);
  const stretch = Math.max(0, Nc(t, 0.75, 3) - 0.3) * 0.6;
  const h = FLAME_H * (1 + stretch) * (0.94 + 0.06 * fl);
  const sway = Nc(t, 0.5, 4) * 1.6 + Nc(t, 1.5, 5) * 0.5;
  return { t, fl, stretch, h, sway, baseZ: WICK_Z + 0.6, tipZ: WICK_Z + 0.6 + h, cy: WICK_Z - h * 0.4 };
}

/**
 * The wax bead: it swells at the rim (0..0.3), runs down the drip (0.3..0.85) and sets into the bulb
 * (0.85..1) — the upstream beat table, in world z. Visible only while it is still travelling.
 */
export function beadAt(seed, phase) {
  void seed;
  const run = phase;
  const swell = smooth(0, 0.3, run);
  const slide = smooth(0.3, 0.85, run);
  const set = smooth(0.85, 1, run);
  const z = DRIP_Z0 + (DRIP_Z1 - DRIP_Z0) * slide;
  const visible = set < 1 && swell > 0.15;
  return { run, swell, slide, set, z, visible, x: DRIP_X };
}

// ---- motes drifting in the candlelight (fixed birth phase per particle) ---------------------------

const MOTE_COUNT = 10;
function motesOf(seed) {
  const out = [];
  for (let i = 0; i < MOTE_COUNT; i++) {
    const r = makeR(seed, i, 400);
    out.push({
      i,
      born: r.next(),
      life: r.range(2.5, 4),
      x: r.range(-20, 20),
      z: WICK_Z + r.range(-14, 16) * 0.55,
      vx: r.range(-3, 3),
      vz: r.range(4, -2),
      ph: r.range(0, 6.3),
    });
  }
  return out;
}

const SMOKE_COUNT = 6;
function smokeOf(seed) {
  const out = [];
  for (let i = 0; i < SMOKE_COUNT; i++) {
    const r = makeR(seed, i, 300);
    out.push({ i, born: r.next(), life: r.range(1.4, 2.2), vx: r.range(-1.5, 1.5), vz: r.range(8, 12), size: r.range(0.8, 1.2) });
  }
  return out;
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

// ---- drawing -------------------------------------------------------------------------------------

function drawGround(ctx, project, site, phase, table) {
  const fl = table.flicker(phase * DUR);
  groundLightPool(ctx, project, site, 24, table.GLOW, 0.2 * fl, 3);
  groundLightPool(ctx, project, site, 12, table.F[3], 0.1 * fl, 2);
  // the dish's shadow ring on the floor
  groundDisc(ctx, project, site, 11, {
    step: 3,
    alphaAt: (u) => 0.28 * (1 - u),
    colorAt: () => "#0b080a",
  });
}

function drawDish(ctx, project, site, table, phase) {
  const { BRASS, H } = table;
  const fl = table.flicker(phase * DUR);
  // brass dish: a filled projected disc with a lit near rim
  groundDisc(ctx, project, site, 10, {
    step: 1.5,
    z: 0.9,
    alphaAt: (u, wx) => (u > 0.86 ? 0.95 : 0.8),
    colorAt: (u, wx) => (u > 0.9 ? BRASS[0] : wx < -2 ? (u > 0.6 ? BRASS[3] : BRASS[2]) : u > 0.6 ? BRASS[2] : BRASS[1]),
  });
  worldRim(ctx, project, site, 10, 0.9, mixHex(BRASS[3], H[3], 0.3 * fl), 0.9, 44);
  worldRim(ctx, project, site, 9, 1.6, BRASS[0], 0.7, 44);
  // the lip in front (closer to the camera) plus its short foot
  for (let x = -8; x <= 8; x++) {
    const p = project({ x: site.x + x, y: site.y + 2.2, z: 1.3 });
    px(ctx, p.x, p.y, x < -5 ? BRASS[3] : BRASS[1]);
    px(ctx, p.x, p.y + 1, BRASS[0]);
  }
  const foot = project({ x: site.x, y: site.y + 3, z: 0 });
  rect(ctx, foot.x - 4, foot.y, 9, 1, BRASS[1]);
  rect(ctx, foot.x - 5, foot.y + 1, 11, 1, BRASS[0]);
}

function drawWax(ctx, project, site, phase, table) {
  const { WAX, H } = table;
  const fl = table.flicker(phase * DUR);
  // the pillar: nine 1-px columns from the dish to the rim, highlight on the lit (left) side
  const cols = [WAX[1], WAX[4], WAX[5], WAX[4], WAX[4], WAX[3], WAX[3], WAX[2], WAX[0]];
  for (let i = 0; i < 9; i++) {
    const x = i - 4;
    for (let z = BASE_Z; z <= TOP_Z; z += 0.8) {
      const p = project({ x: site.x + x, y: site.y, z });
      let col = cols[i];
      // the melted pool and rim at the top, lit by the flame
      if (z > TOP_Z - 0.7) col = i === 0 ? WAX[1] : i === 8 ? WAX[1] : mixHex(WAX[5], H[2], 0.25 * fl);
      else if (z > TOP_Z - 1.6) col = i >= 3 && i <= 5 ? mixHex(WAX[5], H[1], 0.5 * fl) : WAX[4];
      // a glossy long highlight down the left flank
      else if (i === 2 && z > 5 && z < TOP_Z - 2) col = WAX[4];
      px(ctx, p.x, p.y, col);
    }
  }
  px(ctx, project({ x: site.x - 4, y: site.y, z: BASE_Z }).x, project({ x: site.x - 4, y: site.y, z: BASE_Z }).y, WAX[0]);
  px(ctx, project({ x: site.x + 4, y: site.y, z: BASE_Z }).x, project({ x: site.x + 4, y: site.y, z: BASE_Z }).y, WAX[0]);
  // the long drip on the right, bulging into a bulb past the side
  for (let z = TOP_Z - 1.2; z >= DRIP_Z1; z -= 0.8) {
    const p = project({ x: site.x + 3.2, y: site.y, z });
    px(ctx, p.x, p.y, WAX[4]);
    px(ctx, p.x + 1, p.y, WAX[3]);
    px(ctx, p.x + 2, p.y, WAX[0], 0.7);
  }
  const bulb = project({ x: site.x + 4.2, y: site.y, z: DRIP_Z1 - 0.6 });
  rect(ctx, bulb.x - 1, bulb.y - 1, 3, 3, WAX[4]);
  px(ctx, bulb.x + 1, bulb.y - 1, WAX[3]);
  px(ctx, bulb.x + 1, bulb.y + 1, WAX[2]);
  px(ctx, bulb.x - 2, bulb.y, WAX[0]);
  px(ctx, bulb.x - 2, bulb.y + 1, WAX[0]);
  // the short drip on the left
  for (let z = TOP_Z - 1.2; z >= TOP_Z - 5.2; z -= 0.8) {
    const p = project({ x: site.x - 4, y: site.y, z });
    px(ctx, p.x, p.y, WAX[4]);
  }
  px(ctx, project({ x: site.x - 5, y: site.y, z: TOP_Z - 3.2 }).x, project({ x: site.x - 5, y: site.y, z: TOP_Z - 3.2 }).y, WAX[1]);
  // the wick, glowing at its tip
  for (let z = TOP_Z; z <= WICK_Z; z += 0.5) {
    const p = project({ x: site.x, y: site.y, z });
    px(ctx, p.x, p.y, WAX[0]);
  }
  const tip = project({ x: site.x, y: site.y, z: WICK_Z });
  px(ctx, tip.x, tip.y, H[4]);
  // the bead of wax, running down the drip (upstream beat table, now in world z)
  const bead = beadAt(table.seed, phase);
  if (bead.visible) {
    const p = project({ x: site.x + bead.x, y: site.y, z: bead.z });
    px(ctx, p.x, p.y, mixHex(WAX[5], H[1], 0.4 * fl));
    if (bead.swell > 0.6 && bead.set < 0.5) {
      px(ctx, p.x + 1, p.y, WAX[4]);
      px(ctx, p.x + 1, p.y + 1, WAX[2]);
    }
  }
}

function drawFlame(ctx, project, site, phase, table) {
  const { H, ROOT } = table;
  const flame = flameAt(table.seed, phase);
  // the body of the flame: five calm layers, root at the wick, swaying in world x
  flameTongue(ctx, project, {
    site,
    dx: flame.sway * 0.3,
    baseZ: flame.baseZ,
    h: flame.h,
    w: 2.6,
    sweep: flame.sway,
    N: table.Nc,
    t: flame.t,
    seed: table.seed * 31,
    i: 0,
    H,
    layers: CALM,
    jit: 0.3,
    wob: 0.5,
  });
  // the blue root at the base of the flame (upstream: five dots, the outer ones darker)
  for (let dx = -2; dx <= 2; dx++) {
    const p = project({ x: site.x + flame.sway * 0.3 + dx * 0.9, y: site.y, z: flame.baseZ });
    const a = 1 - Math.abs(dx) * 0.2;
    px(ctx, p.x, p.y, Math.abs(dx) === 2 ? ROOT[0] : ROOT[1], a);
    if (Math.abs(dx) <= 1) px(ctx, p.x, p.y + 1, ROOT[0], 0.7);
  }
  const core = project({ x: site.x + flame.sway * 0.3, y: site.y, z: flame.baseZ + 1 });
  px(ctx, core.x, core.y, ROOT[2]);
}

function drawHalo(ctx, project, site, phase, table) {
  const flame = flameAt(table.seed, phase);
  const top = { x: site.x + flame.sway * 1.2, y: site.y, z: flame.cy };
  lightHalo(ctx, project, top, 26 * flame.fl, table.GLOW, 0.32 * flame.fl);
  lightHalo(ctx, project, { x: site.x + flame.sway * 0.3, y: site.y, z: flame.baseZ }, 8, table.H[2], 0.1 * flame.fl);
  // a glow ring round the halo
  const p = project(top);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * TAU;
    px(ctx, p.x + Math.cos(a) * 10, p.y + Math.sin(a) * 4, table.H[2], 0.12 * flame.fl);
  }
}

function drawMotes(ctx, project, site, phase, table) {
  const { H, Nc } = table;
  const flame = flameAt(table.seed, phase);
  const t = phase * DUR;
  for (const mote of table.motes) {
    const age = loopAge(phase, mote.born, mote.life);
    if (age === null) continue;
    const x = site.x + mote.x + mote.vx * age + Math.sin(age * 1.3 + mote.ph) * 2;
    const z = mote.z + mote.vz * age;
    const d = Math.hypot(x - site.x, z - flame.cy);
    const k = Math.min(1, age * 2, (mote.life - age) * 2) * clamp(1.2 - d / 26);
    if (k <= 0.15) continue;
    const p = project({ x, y: site.y, z });
    px(ctx, p.x, p.y, k > 0.6 ? H[1] : H[3], k);
    glowPx(ctx, p.x, p.y, 2, H[2], 0.2 * k);
  }
  // a thread of smoke now and then off the tip
  for (const puff of table.smoke) {
    const age = loopAge(phase, puff.born, puff.life);
    if (age === null) continue;
    const k = 1 - age / puff.life;
    const sway = Nc(t - age, 0.6, 60) * (1 + age * 2);
    const p = project({ x: site.x + flame.sway + puff.vx * age + sway, y: site.y, z: flame.tipZ + puff.vz * age });
    disc(ctx, p.x, p.y, puff.size * (1 + age * 0.8), "#6b6270", 0.24 * k);
    px(ctx, p.x, p.y, "#8a8396", 0.3 * k);
  }
}

function drawCore(ctx, project, site, phase, table) {
  const flame = flameAt(table.seed, phase);
  const p = project({ x: site.x + flame.sway * 0.5, y: site.y, z: WICK_Z - flame.h * 0.3 });
  glowPx(ctx, p.x, p.y, 8, table.H[1], 0.3 * flame.fl);
}

// ---- sample contract -----------------------------------------------------------------------------

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = candleSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("candle-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("candle-halo", groundPoint, (ctx, project) => drawHalo(ctx, project, site, phase, table)),
    worldItem("candle-prop", groundPoint, (ctx, project) => {
      drawDish(ctx, project, site, table, phase);
      drawWax(ctx, project, site, phase, table);
    }),
    worldItem("candle-flame", groundPoint, (ctx, project) => drawFlame(ctx, project, site, phase, table)),
    worldItem("candle-motes", groundPoint, (ctx, project) => drawMotes(ctx, project, site, phase, table)),
    worldItem("candle-core", groundPoint, (ctx, project) => drawCore(ctx, project, site, phase, table)),
  ];
}

/** Side-view original player (vendored pixelfx candle, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, topZ: TOP_Z, baseZ: BASE_Z, wickZ: WICK_Z, flameHeight: FLAME_H, siteOffset: SITE_OFFSET }),
  candleSiteOf,
  flameAt,
  beadAt,
  drip: Object.freeze({ x: DRIP_X, z0: DRIP_Z0, z1: DRIP_Z1 }),
  particles: Object.freeze({ motes: MOTE_COUNT, smoke: SMOKE_COUNT }),
  tablesFor,
});