// Sample — Pixelfx fire/torch, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/fire/torch.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: an iron
// bracket holding a pitch-soaked wrap, a licking flame that leaps off it, licks and puffs torn off the tips,
// smoke, embers, and a flickering light — a seamless 2 s loop.
//
// Oblique rebuild: in the top-down oblique camera a *wall* bracket would be invisible, so the torch becomes a
// floor-standing iron post with the same plate/ring, rag wrap and flame recipe: the post is a vertical world
// column at a fixed world site (caster feet(t=0) + offset), the wrap is rows stacked up world z with breathing
// ember folds, and the flame/particle field is the upstream `burn()` recipe rebuilt closed-form on world z.
// The warm light is split into a ground floor pool plus a world halo on the post.

import {
  clamp,
  disc,
  emberPx,
  fitPalette,
  fireGlow,
  firePuff,
  flameTongue,
  glowPx,
  groundItem,
  groundLightPool,
  hotFirst,
  lightHalo,
  linePx,
  loopClock,
  makeR,
  mixHex,
  noiseFor,
  propSite,
  px,
  ramp,
  rand,
  rect,
  sanitizeSeed,
  smokePuff,
  TAU,
  worldColumn,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/fire/torch.js";

export const id = "torch";
export const name = "火把";
export const referenceEffectId = "pixelfx:fire/torch";
export const duration = 2.0;
export const loop = true;
export const defaultSeed = 4;
export const description = "地面固定铁火把：铁柱与托环上缠着浸油布头，火舌从布头窜起、撕下火团与烟缕、余烬上飘，火光在铁件与地面上闪动，2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.22, label: "火舌窜起" },
  { t: 0.62, label: "布头余烬" },
  { t: 1.06, label: "烟缕上飘" },
  { t: 1.44, label: "火光闪动" },
  { t: 1.9, label: "循环接缝" },
]);

const DUR = duration;
const POST_TOP_Z = 15; // top of the iron post
const WRAP_BOTTOM_Z = 16;
const WRAP_TOP_Z = 20.5;
const FIRE_H = 20;
const SITE_OFFSET = Object.freeze({ x: 30, y: -14 });

export function torchSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const TONGUES = [
  [-1.9, -1, 0.74, 2.0, 1],
  [2.1, -1, 0.7, 2.0, 1],
  [-3.4, 0.5, 0.42, 1.6, 0],
  [3.6, 0.5, 0.46, 1.6, 0],
  [0, 0, 1, 2.9, 0],
];
const LAYERS = [[1, 1, 6], [0.76, 0.86, 4], [0.54, 0.68, 2], [0.3, 0.42, 0]];
const BIG_LAYERS = [[1, 1, 6], [0.8, 0.9, 5], [0.62, 0.78, 4], [0.44, 0.6, 3], [0.26, 0.4, 1], [0.12, 0.22, 0]];
const BACK_LAYERS = [[1, 1, 7], [0.76, 0.86, 5], [0.54, 0.68, 3], [0.3, 0.42, 2]];
const FIRE_DEFAULT = ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const WOOD_DEFAULT = ["#0e080a", "#24130f", "#3b2216", "#5a3520", "#8a5a34", "#b9884f"];
const IRON_DEFAULT = ["#0d0b12", "#1e1b26", "#363242", "#5b5566", "#8a8396"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const F = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : FIRE_DEFAULT, 9);
  const H = hotFirst(F);
  const N = noiseFor(DUR);
  tables = {
    seed,
    F,
    H,
    N,
    WOOD: fitPalette(Array.isArray(original.meta.options?.wood) ? original.meta.options.wood : WOOD_DEFAULT, 6),
    IRON: fitPalette(Array.isArray(original.meta.options?.iron) ? original.meta.options.iron : IRON_DEFAULT, 5),
    GLOW: fireGlow(H),
    SMOKE: [mixHex("#3a3340", H[6], 0.3), mixHex("#5b5566", H[5], 0.2)],
    EMBER_COLS: [H[1], H[2], H[4], H[6]],
    tongues: tonguesOf(seed),
    puffs: puffsOf(seed),
    licks: licksOf(seed),
    smoke: smokeOf(seed),
    embers: embersOf(seed),
    flicker(t) {
      return 0.74 + 0.16 * N(t, 7.3, seed + 1) + 0.1 * N(t, 19, seed + 2);
    },
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

function tonguesOf(seed) {
  return TONGUES.map(([dx, dy, share, w, back], i) => ({
    i,
    dx,
    share,
    w,
    back,
    h: 2 + FIRE_H * share * (0.92 + 0.16 * rand(seed, i, 2)),
    baseZ: WRAP_TOP_Z - 1 + (-dy) * 0.8,
  }));
}

/** Pure tongue state at a loop phase: height, sweep and world tip. */
export function tongueAt(seed, i, phase) {
  const table = tablesFor(seed);
  const tongue = table.tongues[i];
  const t = phase * DUR;
  const leap = Math.max(0, table.N(t, 2.6, (seed * 7 + i) * 13 + 70) - 0.55) * 1.4;
  const h = (tongue.h + 0.25 * tongue.h * table.N(t, 3.3, (seed * 7 + i) * 13) + tongue.h * leap) * (0.9 + 0.1 * table.flicker(t));
  const lean = table.N(t, 0.67, seed + 90) * 0.12;
  const sweep = table.N(t, 2.2, (seed * 7 + i) * 13 + 40) * (1 + h * 0.08) + lean * h * 0.9 - clamp(tongue.dx * 0.3, -2.5, 2.5);
  return { ...tongue, h, sweep, tip: { x: tongue.dx + sweep * 0.85, z: tongue.baseZ + h * 0.88 } };
}

function puffsOf(seed) {
  const out = [];
  for (let i = 0; i < TONGUES.length * 10; i++) {
    const r = makeR(seed, i, 200);
    const fire = r.range(0.14, 0.3);
    const smokes = r.chance(0.45);
    out.push({ i, tongue: i % TONGUES.length, born: r.next(), fire, smokes, smokeLife: r.range(0.8, 1.4), ox: r.range(-1, 1), oy: r.range(0, 3), vx: r.range(-4, 4), vz: r.range(15, 30), size: r.range(0.8, 1.5) * (0.8 + 0.6 * TONGUES[i % TONGUES.length][2]), life: fire + (smokes ? 1.3 : 0.0001), f: r.next() });
  }
  return out;
}

function licksOf(seed) {
  const out = [];
  for (let i = 0; i < TONGUES.length * 5; i++) {
    const r = makeR(seed, i, 220);
    out.push({ i, tongue: i % TONGUES.length, born: r.next(), vx: r.range(-3, 3), vz: r.range(12, 22), size: r.range(0.9, 1.5) * (0.8 + 0.5 * TONGUES[i % TONGUES.length][2]), life: 0.26 });
  }
  return out;
}

function smokeOf(seed) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const r = makeR(seed, i, 300);
    out.push({ i, born: r.next(), life: r.range(1.3, 2.1) * (2 / DUR), x: r.range(-3, 3), z: WRAP_TOP_Z + FIRE_H * 0.7 + r.range(0, 4), vx: r.range(-2, 2), vz: r.range(10, 16), size: r.range(0.7, 1.0) * 2.3 });
  }
  return out;
}

function embersOf(seed) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const r = makeR(seed, i, 500);
    out.push({ i, born: r.next(), life: r.range(0.9, 1.8), x: r.range(-4, 4), z: WRAP_TOP_Z - r.range(3, 8), vx: r.range(-12, 12), vz: r.range(25, 55), a: r.range(0, 6.3), b: r.range(0, 6.3), size: r.chance(0.2) ? 2 : 1 });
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
  groundLightPool(ctx, project, site, 18, table.GLOW, 0.14 * fl, 3);
  groundLightPool(ctx, project, site, 9, table.F[3], 0.1 * fl, 2);
}

function drawPost(ctx, project, site, phase, table) {
  const { IRON, WOOD, H } = table;
  const t = phase * DUR;
  const fl = table.flicker(t);
  // iron post: a thin vertical world column with a lit edge
  worldColumn(ctx, project, site, { z0: 0, z1: POST_TOP_Z, halfWidth: 1.4, colorAt: (z) => (z < 3 ? IRON[0] : IRON[1]), step: 0.8 });
  worldColumn(ctx, project, site, { dx: -0.8, z0: 1, z1: POST_TOP_Z, halfWidth: 0.4, colorAt: () => IRON[3], step: 0.8 });
  const foot = project({ x: site.x, y: site.y, z: 0 });
  rect(ctx, foot.x - 3, foot.y, 7, 1, IRON[1]);
  rect(ctx, foot.x - 4, foot.y + 1, 9, 1, IRON[0]);
  // the bracket plate + ring (upstream plate/ring, now a horizontal cap on the post)
  const plate = project({ x: site.x, y: site.y, z: POST_TOP_Z });
  rect(ctx, plate.x - 6, plate.y - 2, 13, 3, IRON[0]);
  rect(ctx, plate.x - 5, plate.y - 3, 11, 1, mixHex(IRON[3], H[4], 0.3 * fl));
  px(ctx, plate.x - 4, plate.y - 1, mixHex(IRON[4], H[3], 0.35 * fl));
  px(ctx, plate.x + 4, plate.y - 1, mixHex(IRON[4], H[3], 0.35 * fl));
  for (let i = -3; i <= 3; i += 2) px(ctx, plate.x + i, plate.y, IRON[2]);
  // the wrap: rows of soaked rags bound with cord, charred and breathing at the top
  for (let z = WRAP_BOTTOM_Z; z <= WRAP_TOP_Z; z += 0.7) {
    const v = (z - (WRAP_BOTTOM_Z - 1.5)) / 7.5;
    const half = 4.6 - v * 1.9;
    const p = project({ x: site.x, y: site.y, z });
    for (let x = -Math.floor(half); x <= Math.floor(half); x++) {
      const cord = Math.floor(x - z * 0.6 + 40) % 3 === 0;
      const h = rand(Math.floor(x), Math.floor(z), table.seed + 31);
      let col;
      if (v < 0.45) {
        if (h < 0.42) {
          const g = 0.5 + 0.5 * Math.sin(phase * TAU * 4 + h * 40);
          col = g > 0.66 ? H[2] : g > 0.33 ? H[4] : H[5];
        } else col = h < 0.75 ? WOOD[0] : WOOD[1];
      } else if (cord) col = IRON[2];
      else col = x < -1 ? WOOD[3] : x < 1.5 ? WOOD[2] : WOOD[1];
      px(ctx, p.x + x, p.y, col);
    }
  }
  const ring = project({ x: site.x, y: site.y, z: WRAP_BOTTOM_Z + 0.5 });
  rect(ctx, ring.x - 4, ring.y, 9, 1, IRON[2]);
  rect(ctx, ring.x - 3, ring.y - 1, 7, 1, mixHex(IRON[4], H[3], 0.3 * fl));
}

function drawFire(ctx, project, site, phase, table) {
  const t = phase * DUR;
  const { H, SMOKE, EMBER_COLS } = table;
  const layerOf = (i) => (TONGUES[i][4] ? BACK_LAYERS : TONGUES[i][3] > 2.2 ? BIG_LAYERS : LAYERS);
  for (const puff of table.smoke) {
    const age = loopAge(phase, puff.born, puff.life);
    if (age === null) continue;
    const rise = puff.vz * (1 - Math.exp(-age));
    smokePuff(ctx, project, { x: site.x + puff.x + puff.vx * age + table.N(t - age, 0.8, table.seed + 60) * (1 + 2.5 * age), y: site.y, z: puff.z + rise }, 1 - age / puff.life, puff.size, SMOKE);
  }
  for (let i = 0; i < TONGUES.length; i++) if (TONGUES[i][4]) drawTongue(ctx, project, site, i, phase, table, layerOf(i));
  for (const lick of table.licks) {
    const age = loopAge(phase, lick.born, lick.life);
    if (age === null) continue;
    const tip = tongueAt(table.seed, lick.tongue, phase - age / DUR);
    const k = 1 - age / lick.life;
    const p = project({ x: site.x + tip.tip.x + lick.vx * age, y: site.y, z: tip.tip.z - 1 + lick.vz * age });
    disc(ctx, p.x, p.y, lick.size * (0.4 + 0.6 * k) + 0.6, k > 0.5 ? H[5] : H[6], 0.9 * k);
    if (k > 0.35) disc(ctx, p.x, p.y - 0.3, lick.size * (0.4 + 0.6 * k) * 0.6, k > 0.7 ? H[2] : H[4], k);
  }
  for (let i = 0; i < TONGUES.length; i++) if (!TONGUES[i][4]) drawTongue(ctx, project, site, i, phase, table, layerOf(i));
  for (const puff of table.puffs) {
    const age = loopAge(phase, puff.born, puff.life);
    if (age === null) continue;
    const tip = tongueAt(table.seed, puff.tongue, phase - age / DUR);
    const fireT = 1 - Math.exp(-5 * Math.min(age, puff.fire));
    const world = { x: site.x + tip.tip.x + puff.ox + (puff.vx * fireT) / 5, y: site.y, z: tip.tip.z + puff.oy + (puff.vz * fireT) / 5 - 55 * Math.min(age, puff.fire) ** 2 };
    if (age < puff.fire) {
      firePuff(ctx, project, world, 1 - age / puff.fire, puff.size, H);
      continue;
    }
    if (!puff.smokes) continue;
    const sm = age - puff.fire;
    if (sm > puff.smokeLife) continue;
    smokePuff(ctx, project, { x: world.x + Math.sin(sm * 2 + puff.f * TAU) * 1.4, y: world.y, z: world.z + 7 * sm }, 1 - sm / puff.smokeLife, puff.size * 0.7, SMOKE);
  }
  for (const ember of table.embers) {
    const age = loopAge(phase, ember.born, ember.life);
    if (age === null) continue;
    const e = 1 - Math.exp(-1.6 * age);
    emberPx(ctx, project, { x: site.x + ember.x + (ember.vx * e) / 1.6, y: site.y + (Math.sin(age * 3 + ember.b) - Math.sin(ember.b)) * 0.6, z: ember.z + (ember.vz * e) / 1.6 }, 1 - age / ember.life, ember.size, EMBER_COLS, age * 40 + ember.a);
  }
}

function drawTongue(ctx, project, site, i, phase, table, layers) {
  const tongue = tongueAt(table.seed, i, phase);
  flameTongue(ctx, project, { site, dx: tongue.dx, baseZ: tongue.baseZ, h: tongue.h, w: tongue.w, sweep: tongue.sweep, N: table.N, t: phase * DUR, seed: table.seed, i, H: table.H, layers, jit: 0.5, wob: 1.1 + tongue.h * 0.04 });
}

function drawLight(ctx, project, site, phase, table) {
  const t = phase * DUR;
  const fl = table.flicker(t);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: WRAP_TOP_Z + 6 }, 20, table.GLOW, 0.3 * fl);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: WRAP_TOP_Z + 1 }, 7, table.H[0], 0.14 * fl);
  // flicker on the iron plate and post
  const plate = project({ x: site.x - 3, y: site.y, z: POST_TOP_Z - 1 });
  px(ctx, plate.x, plate.y, table.H[5], 0.7 * fl);
  px(ctx, plate.x + 3, plate.y, table.H[6], 0.5 * fl);
  const post = project({ x: site.x - 1, y: site.y, z: 8 });
  px(ctx, post.x, post.y, table.H[6], 0.35 * fl);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = torchSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("torch-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("torch-post", groundPoint, (ctx, project) => drawPost(ctx, project, site, phase, table)),
    worldItem("torch-flame", groundPoint, (ctx, project) => drawFire(ctx, project, site, phase, table)),
    worldItem("torch-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, postTopZ: POST_TOP_Z, wrapBottomZ: WRAP_BOTTOM_Z, wrapTopZ: WRAP_TOP_Z, fireHeight: FIRE_H, siteOffset: SITE_OFFSET }),
  torchSiteOf,
  tongueAt,
  tablesFor,
  tongues: TONGUES,
});