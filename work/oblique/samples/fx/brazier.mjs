// Sample — Pixelfx fire/brazier, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/fire/brazier.js` at 5294518c (vendored copy + PROVENANCE.md). Beats kept:
// an iron bowl on a tripod heaped with breathing coals; a big roaring fire whose tongues leap and shed licks,
// flame puffs that burn out (some into smoke), a smoke plume, sparks streaming up in the draught and cooling to
// embers, and warm light on the iron and the floor — a seamless 3 s loop.
//
// Oblique rebuild:
//   * the brazier is a fixed world prop at `caster feet(t=0) + SITE_OFFSET`; the feet anchor is only queried at
//     t=0, so the prop never follows the caster and is identical for all eight facings;
//   * the tripod, bowl and coal heap are world-space geometry drawn through `project`: the bowl body is rows
//     stacked up world z (front face), the rim is a projected ground-plane ring at z=RIM_Z, and the coal mound
//     stands proud of the rim; everything the fire emits is placed at world (x/y/z) and drawn as z-stacked runs
//     or projected pixels — never a squashed side-view sprite;
//   * the fire is the upstream `burn()` recipe rebuilt closed-form: tongue table, puffs shed from the tips (some
//     turning to smoke), licks torn off the tips, an ember field and the brazier's own fast spark stream; every
//     particle is born on a fixed loop phase from `rand(seed,i,salt)`, so `frameAt(t) === frameAt(t + k*3s)`;
//   * the warm floor pool is a `ground` item (world plane), the prop and the fire are `world` items sorted by the
//     prop's ground contact point, and the light halo is a final world item so it glows over the flames.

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
  sparkStreak,
  TAU,
  worldItem,
  worldLine,
  worldRim,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/fire/brazier.js";

export const id = "brazier";
export const name = "火盆";
export const referenceEffectId = "pixelfx:fire/brazier";
export const duration = 3.0;
export const loop = true;
export const defaultSeed = 8;
export const description = "地面固定三脚铁火盆：铁碗与呼吸的炭堆、向上翻卷并迸出余烬的烈火、被热流带上天的火星与烟柱、地面的暖光池，3s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "火舌窜起" },
  { t: 0.86, label: "炭堆呼吸" },
  { t: 1.42, label: "烟柱翻卷" },
  { t: 1.98, label: "火星迸流" },
  { t: 2.55, label: "余烬冷却" },
  { t: 2.92, label: "循环接缝" },
]);

// ---- timeline / site -----------------------------------------------------------------------------

const DUR = duration;
const RIM_Z = 22; // bowl rim height (world z)
const BOWL_BOTTOM = RIM_Z - 8;
const BOWL_RX = 13; // bowl half width in world x
const FIRE_H = 30; // the upstream `height: 32` fire, in world z units
export const SITE_OFFSET = Object.freeze({ x: 46, y: 12 });

/** Fixed world ground point of the brazier (the feet anchor is only queried at t=0). */
export function brazierSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

// The upstream TONGUES table: [x, y from the rim, height share, half-width, back row?].
const TONGUES = [
  [-7, -1.5, 0.5, 2.0, 1],
  [7.2, -1.5, 0.55, 2.0, 1],
  [-3, -2.5, 0.84, 2.2, 1],
  [3.3, -2.5, 0.86, 2.2, 1],
  [-11.5, 0.5, 0.2, 1.5, 0],
  [11.5, 0.5, 0.22, 1.5, 0],
  [-8.3, 0, 0.34, 2.0, 0],
  [8.5, 0, 0.38, 2.0, 0],
  [-4.7, -0.5, 0.6, 2.8, 0],
  [4.9, -0.5, 0.64, 2.8, 0],
  [0, -1, 1, 3.6, 0],
];

const LAYERS = [[1, 1, 6], [0.76, 0.86, 4], [0.54, 0.68, 2], [0.3, 0.42, 0]];
const BIG_LAYERS = [[1, 1, 6], [0.8, 0.9, 5], [0.62, 0.78, 4], [0.44, 0.6, 3], [0.26, 0.4, 1], [0.12, 0.22, 0]];
const BACK_LAYERS = [[1, 1, 7], [0.76, 0.86, 5], [0.54, 0.68, 3], [0.3, 0.42, 2]];

const FIRE_DEFAULT = ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const IRON_DEFAULT = ["#0b0910", "#1c1924", "#302c3a", "#4c4658", "#78708a"];

// ---- per-seed tables -----------------------------------------------------------------------------
//
// Every particle table is a pure function of the seed. Memoising per seed is still a pure function of
// (t, seed): the table never changes between frames, so jump-to-time and loop wrapping stay exact.

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const F = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : FIRE_DEFAULT, 9);
  const H = hotFirst(F);
  const IRON = ramp(Array.isArray(original.meta.options?.iron) ? original.meta.options.iron : IRON_DEFAULT, 5);
  const N = noiseFor(DUR);
  const GLOW = fireGlow(H);
  const SMOKE = [mixHex("#3a3340", H[6], 0.3), mixHex("#5b5566", H[5], 0.2)];
  tables = {
    seed,
    F,
    H,
    IRON,
    N,
    GLOW,
    SMOKE,
    SPARK_COLS: [H[1], H[2], H[4], H[5]],
    EMBER_COLS: [H[1], H[2], H[4], H[6]],
    sparks: sparksOf(seed),
    smoke: smokeOf(seed),
    embers: embersOf(seed),
    puffs: puffsOf(seed),
    licks: licksOf(seed),
    flicker(t) {
      return 0.74 + 0.16 * N(t, 7.3, seed + 1) + 0.1 * N(t, 19, seed + 2);
    },
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Pure description of one flame tongue at a loop phase: world height, tip and sweep. */
export function tongueAt(seed, i, phase) {
  const { N, flicker } = tablesFor(seed);
  const [dx, dy, share, w, back] = TONGUES[i];
  const t = phase * DUR;
  const h0 = 2 + FIRE_H * share * (0.92 + 0.16 * rand(seed, i, 2));
  const leap = Math.max(0, N(t, 2.6, (seed * 7 + i) * 13 + 70) - 0.55) * 1.4;
  const h = (h0 + 0.25 * h0 * N(t, 3.3, (seed * 7 + i) * 13) + h0 * leap) * (0.9 + 0.1 * flicker(t));
  const lean = N(t, 0.67, seed + 90) * 0.1;
  const sweep = N(t, 2.2, (seed * 7 + i) * 13 + 40) * (1 + h * 0.08) + lean * h * 0.9 - clamp(dx * 0.3, -2.5, 2.5);
  return { i, dx, dy, share, w, back, h, sweep, lean, baseZ: RIM_Z + (-dy) * 0.8 };
}

/** World point of a tongue tip at a loop phase (used by the tear-off particles and the light glints). */
export function tipAt(seed, i, phase) {
  const tongue = tongueAt(seed, i, phase);
  return { x: tongue.dx + tongue.sweep * 0.85, y: 0, z: tongue.baseZ + tongue.h * 0.88, tongue };
}

// ---- particle tables (fixed loop phase per particle) ---------------------------------------------

const SPARK_COUNT = 60;
function sparksOf(seed) {
  const out = [];
  for (let i = 0; i < SPARK_COUNT; i++) {
    const r = makeR(seed, i, 600);
    out.push({
      i,
      born: r.next(),
      x: r.range(-1, 1) * 8,
      z: RIM_Z - r.range(4, 18),
      vx: r.range(-1, 1) * r.range(10, 40),
      vy: r.range(-1, 1) * 3,
      vz: r.range(70, 150),
      life: r.range(0.7, 1.7),
      a: r.range(0, 6.3),
      w: r.range(1.8, 3.2),
      m: r.range(3, 8),
      big: r.chance(0.12),
    });
  }
  return out;
}

/** Closed-form spark state at age: the draught drags it to a near stop, it wanders, then cools to an ember. */
export function sparkAt(spark, age) {
  const e = 1 - Math.exp(-1.9 * age);
  const wander = spark.m * (Math.sin(age * spark.w + spark.a) - Math.sin(spark.a)) * Math.min(1, age * 1.5);
  return {
    x: spark.x + (spark.vx * e) / 1.9 + wander,
    y: spark.vy * age,
    z: spark.z + (spark.vz * e) / 1.9,
    vx: spark.vx * Math.exp(-1.9 * age),
    vz: spark.vz * Math.exp(-1.9 * age),
    k: 1 - age / spark.life,
  };
}

const SMOKE_COUNT = 14;
function smokeOf(seed) {
  const out = [];
  for (let i = 0; i < SMOKE_COUNT; i++) {
    const r = makeR(seed, i, 300);
    out.push({
      i,
      born: r.next(),
      life: r.range(1.6, 2.4),
      x: r.range(-7, 7) * 0.7,
      y: r.range(-2, 2),
      z: RIM_Z + FIRE_H * 0.75 + r.range(0, 6),
      vx: r.range(-2, 2),
      vz: r.range(10, 17),
      size: r.range(0.7, 1.1) * 3,
    });
  }
  return out;
}

/** Pure smoke state: rises with drag and sways with the draught (seamless across the loop). */
export function smokeAt(table, puff, age, t) {
  const rise = puff.vz * (1 - Math.exp(-age));
  const sway = table.N(t - age, 0.8, table.seed + 60) * (1.5 + 2.5 * age);
  return { x: puff.x + puff.vx * age + sway, y: puff.y, z: puff.z + rise, k: 1 - age / puff.life };
}

const EMBER_COUNT = 10;
function embersOf(seed) {
  const out = [];
  for (let i = 0; i < EMBER_COUNT; i++) {
    const r = makeR(seed, i, 500);
    out.push({
      i,
      born: r.next(),
      life: r.range(1.1, 2.4),
      x: r.range(-7, 7),
      z: RIM_Z - r.range(9, 24),
      vx: r.range(-15, 15),
      vz: r.range(25, 60),
      a: r.range(0, 6.3),
      b: r.range(0, 6.3),
      size: r.chance(0.15) ? 2 : r.range(1, 1.6),
    });
  }
  return out;
}

/** Closed-form ember state: rises against a slow drag, wanders sideways and cools. */
export function emberAt(ember, age) {
  const e = 1 - Math.exp(-1.6 * age);
  return {
    x: ember.x + (ember.vx * e) / 1.6 + 2.2 * (Math.sin(age * 2.3 + ember.a) - Math.sin(ember.a)),
    y: (Math.sin(age * 3 + ember.b) - Math.sin(ember.b)) * 0.6,
    z: ember.z + (ember.vz * e) / 1.6,
    k: 1 - age / ember.life,
  };
}

const PUFFS_PER_TONGUE = 8;
function puffsOf(seed) {
  const out = [];
  for (let i = 0; i < TONGUES.length; i++) {
    for (let j = 0; j < PUFFS_PER_TONGUE; j++) {
      const n = i * PUFFS_PER_TONGUE + j;
      const r = makeR(seed, n, 200);
      const fire = r.range(0.14, 0.3);
      const smokes = r.chance(0.45);
      out.push({
        i: n,
        tongue: i,
        born: r.next(),
        fire,
        smokes,
        smokeLife: r.range(0.8, 1.4),
        ox: r.range(-1, 1),
        oy: r.range(0, 4),
        vx: r.range(-4, 4),
        vz: r.range(15, 30),
        size: r.range(0.8, 1.6) * (0.8 + 0.6 * TONGUES[i][2]),
        life: fire + (smokes ? 1.4 : 0.0001),
        f: r.next(),
      });
    }
  }
  return out;
}

const LICKS_PER_TONGUE = 4;
function licksOf(seed) {
  const out = [];
  for (let i = 0; i < TONGUES.length; i++) {
    for (let j = 0; j < LICKS_PER_TONGUE; j++) {
      const n = i * LICKS_PER_TONGUE + j;
      const r = makeR(seed, n, 220);
      out.push({ i: n, tongue: i, born: r.next(), vx: r.range(-3, 3), vz: r.range(12, 22), size: r.range(0.9, 1.6) * (0.8 + 0.5 * TONGUES[i][2]), life: 0.26 });
    }
  }
  return out;
}

// ---- loop age helper -----------------------------------------------------------------------------

/** Age of a looped particle in [0, life) at `phase`, or null when it is between lives. */
function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

// ---- drawing: ground layer (warm pool, soot) -----------------------------------------------------

function drawGroundWith(ctx, project, site, phase, table) {
  const fl = table.flicker(phase * DUR);
  groundLightPool(ctx, project, site, 30, table.GLOW, 0.16 * fl, 3);
  groundLightPool(ctx, project, site, 15, table.F[3], 0.12 * fl, 2);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.4;
    const p = project({ x: site.x + Math.cos(a) * 9, y: site.y + Math.sin(a) * 8, z: 0 });
    disc(ctx, p.x, p.y, 3, "#0b0a10", 0.5);
  }
}

// ---- drawing: the iron tripod + bowl + coals -----------------------------------------------------

function drawStand(ctx, project, site, phase, table) {
  const { IRON, H } = table;
  const fl = table.flicker(phase * DUR);
  const legs = [
    [{ x: -5, y: -1 }, { x: -11, y: -8 }],
    [{ x: 5, y: -1 }, { x: 11, y: -8 }],
    [{ x: 0, y: 2 }, { x: 0, y: 6 }],
  ];
  for (const [top, foot] of legs) {
    const a = { x: site.x + top.x, y: site.y + top.y, z: RIM_Z - 8 };
    const b = { x: site.x + foot.x, y: site.y + foot.y, z: 0 };
    worldLine(ctx, project, a, b, IRON[0], 1);
    const ax = project({ x: a.x + 1, y: a.y, z: a.z });
    const bx = project({ x: b.x + 1, y: b.y, z: b.z });
    linePx(ctx, ax.x, ax.y, bx.x, bx.y, IRON[2], 1);
    const c = project({ x: b.x - 1.6, y: b.y + 0.8, z: 0 });
    rect(ctx, c.x - 2, c.y, 4, 1, IRON[1], 1);
    rect(ctx, c.x - 3, c.y + 1, 6, 1, IRON[0], 1);
    px(ctx, c.x - 3, c.y, IRON[3]);
  }
  worldRim(ctx, project, site, 8, RIM_Z - 9, IRON[1], 1, 32);
  worldRim(ctx, project, site, BOWL_RX, RIM_Z, mixHex(IRON[3], H[4], 0.25 * fl), 1, 40);
  worldRim(ctx, project, site, BOWL_RX - 1, RIM_Z + 0.6, IRON[0], 0.7, 40);
}

/** Half width of the bowl front face at a world height. */
export function bowlHalfAt(z) {
  const v = clamp((RIM_Z - z) / 8, 0, 1);
  return BOWL_RX * Math.sqrt(Math.max(0, 1 - v * v * 0.82)) - (v > 0.5 ? (v - 0.5) * 5 : 0);
}

function drawBowl(ctx, project, site, phase, table) {
  const { IRON, H } = table;
  const fl = table.flicker(phase * DUR);
  for (let z = RIM_Z; z >= BOWL_BOTTOM; z -= 0.9) {
    const hw = bowlHalfAt(z);
    if (hw < 1) continue;
    const p = project({ x: site.x, y: site.y, z });
    for (let x = -Math.floor(hw); x <= Math.floor(hw); x++) {
      if (Math.abs(x) > hw - 0.5) {
        px(ctx, p.x + x, p.y, IRON[0]);
        continue;
      }
      let col;
      if (z > RIM_Z - 0.5) col = mixHex(IRON[3], H[4], 0.5 * fl);
      else if (z > RIM_Z - 1.5) col = IRON[2];
      else if (z > RIM_Z - 2.6) col = Math.round(p.x + x) % 4 === 0 ? mixHex(IRON[4], H[4], 0.25 * fl) : IRON[0];
      else col = x < -BOWL_RX * 0.45 ? IRON[2] : x < BOWL_RX * 0.25 ? IRON[1] : IRON[0];
      px(ctx, p.x + x, p.y, col);
    }
    if (z < RIM_Z - 4) px(ctx, p.x - Math.floor(hw), p.y, IRON[3]);
  }
}

/** The breathing coal mound standing proud of the rim. */
function drawCoals(ctx, project, site, phase, table) {
  const { IRON, H, seed } = table;
  for (let x = -Math.floor(BOWL_RX - 1); x <= Math.floor(BOWL_RX - 1); x++) {
    const top = RIM_Z - 1 + 4 * Math.max(0, 1 - (x / (BOWL_RX - 1)) ** 2);
    for (let z = RIM_Z - 2; z <= top; z += 0.9) {
      const p = project({ x: site.x + x, y: site.y, z });
      const lump = rand(Math.floor((x + Math.floor(z) * 1.5) / 3), Math.floor(z / 2), seed + 20);
      if (rand(Math.floor(x), Math.floor(z), seed + 21) < 0.16 || (z > top - 0.6 && lump < 0.3)) {
        px(ctx, p.x, p.y, IRON[0]);
        continue;
      }
      const g = (0.5 + 0.5 * Math.sin(phase * TAU * 4 + lump * 40)) * (z > top - 0.6 ? 0.7 : 1);
      const col = g > 0.72 ? H[2] : g > 0.5 ? H[3] : g > 0.3 ? H[4] : g > 0.15 ? H[5] : H[6];
      px(ctx, p.x, p.y, col, 0.55 + 0.45 * g);
    }
  }
}

// ---- drawing: the fire (tongues, tears, puffs, smoke, sparks, embers) -----------------------------

function layerOf(i) {
  return TONGUES[i][4] ? BACK_LAYERS : TONGUES[i][3] > 2.2 ? BIG_LAYERS : LAYERS;
}

function drawTongue(ctx, project, site, i, phase, table) {
  const tongue = tongueAt(table.seed, i, phase);
  flameTongue(ctx, project, {
    site,
    dx: tongue.dx,
    baseZ: tongue.baseZ,
    h: tongue.h,
    w: tongue.w,
    sweep: tongue.sweep,
    lean: tongue.lean,
    N: table.N,
    t: phase * DUR,
    seed: table.seed,
    i,
    H: table.H,
    layers: layerOf(i),
    jit: 0.5,
    wob: 1.1 + tongue.h * 0.04,
  });
}

function drawFire(ctx, project, site, phase, table) {
  const t = phase * DUR;
  const { H, SMOKE, SPARK_COLS, EMBER_COLS } = table;

  // smoke plume first (behind everything)
  for (const puff of table.smoke) {
    const age = loopAge(phase, puff.born, puff.life);
    if (age === null) continue;
    const st = smokeAt(table, puff, age, t);
    if (st.k > 0) smokePuff(ctx, project, st, st.k, puff.size, SMOKE);
  }

  // back-row tongues
  for (let i = 0; i < TONGUES.length; i++) if (TONGUES[i][4]) drawTongue(ctx, project, site, i, phase, table);

  // licks torn off the tips: born at a fixed phase, rise fast and shrink
  for (const lick of table.licks) {
    const age = loopAge(phase, lick.born, lick.life);
    if (age === null) continue;
    const tip = tipAt(table.seed, lick.tongue, phase - age / DUR);
    const k = 1 - age / lick.life;
    const p = project({ x: site.x + tip.x + lick.vx * age, y: site.y, z: tip.z - 1 + lick.vz * age });
    disc(ctx, p.x, p.y, lick.size * (0.4 + 0.6 * k) + 0.6, k > 0.5 ? H[5] : H[6], 0.9 * k);
    if (k > 0.35) disc(ctx, p.x, p.y - 0.3, lick.size * (0.4 + 0.6 * k) * 0.6, k > 0.7 ? H[2] : H[4], k);
  }

  // front-row tongues
  for (let i = 0; i < TONGUES.length; i++) if (!TONGUES[i][4]) drawTongue(ctx, project, site, i, phase, table);

  // flame puffs shed from the tips: burn out above the fire, some cool into smoke
  for (const puff of table.puffs) {
    const age = loopAge(phase, puff.born, puff.life);
    if (age === null) continue;
    const tip = tipAt(table.seed, puff.tongue, phase - age / DUR);
    const fireAge = Math.min(age, puff.fire);
    const fireT = 1 - Math.exp(-5 * fireAge);
    const world = {
      x: site.x + tip.x + puff.ox + (puff.vx * fireT) / 5,
      y: site.y,
      z: tip.z + puff.oy + (puff.vz * fireT) / 5 - 55 * fireAge * fireAge,
    };
    if (age < puff.fire) {
      firePuff(ctx, project, world, 1 - age / puff.fire, puff.size, H);
      continue;
    }
    if (!puff.smokes) continue;
    const sm = age - puff.fire;
    if (sm > puff.smokeLife) continue;
    const k = 1 - sm / puff.smokeLife;
    smokePuff(ctx, project, { x: world.x + Math.sin(sm * 2 + puff.f * TAU) * 1.6, y: world.y, z: world.z + 8 * sm }, k, puff.size * 0.7, SMOKE);
  }

  // the brazier's own fast spark stream: streaks while fast, embers once the draught has slowed them
  for (const spark of table.sparks) {
    const age = loopAge(phase, spark.born, spark.life);
    if (age === null) continue;
    const now = sparkAt(spark, age);
    const prev = sparkAt(spark, Math.max(0, age - 0.04));
    const world = { x: site.x + now.x, y: site.y + now.y, z: now.z };
    if (Math.hypot(now.vx, now.vz) > 60) sparkStreak(ctx, project, world, { x: site.x + prev.x, y: site.y + prev.y, z: prev.z }, now.k, SPARK_COLS);
    else emberPx(ctx, project, world, now.k, spark.big ? 2 : 1, EMBER_COLS, age * 40 + spark.a);
  }

  // embers carried up by the heat
  for (const ember of table.embers) {
    const age = loopAge(phase, ember.born, ember.life);
    if (age === null) continue;
    const st = emberAt(ember, age);
    emberPx(ctx, project, { x: site.x + st.x, y: site.y + st.y, z: st.z }, st.k, ember.size, EMBER_COLS, age * 40 + ember.a);
  }
}

// ---- drawing: light (a final world item so the halo rides over the flames) ------------------------

function drawLight(ctx, project, site, phase, table) {
  const t = phase * DUR;
  const fl = table.flicker(t);
  const lean = table.N(t, 0.67, table.seed + 90) * 12;
  lightHalo(ctx, project, { x: site.x, y: site.y, z: RIM_Z + 9 }, 30, table.GLOW, 0.24 * fl);
  lightHalo(ctx, project, { x: site.x + lean * 0.4, y: site.y, z: RIM_Z + FIRE_H * 0.55 }, 20, table.GLOW, 0.3 * fl);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: RIM_Z + 2 }, 8, table.H[0], 0.16 * fl);
  for (let i = 0; i < TONGUES.length; i += 3) {
    const tip = tipAt(table.seed, i, phase);
    const tw = Math.sin(phase * TAU * 5 + i * 2.1);
    if (tw > 0.55) {
      const p = project({ x: site.x + tip.x, y: site.y, z: tip.z });
      glowPx(ctx, p.x, p.y, 1 + (tw > 0.9 ? 1 : 0), table.H[0], 0.5 * (tw - 0.55) * 2);
    }
  }
  const rimGlint = project({ x: site.x + Math.sin(phase * TAU * 2) * BOWL_RX * 0.5, y: site.y, z: RIM_Z });
  px(ctx, rimGlint.x, rimGlint.y, table.H[5], 0.8 * fl);
}

// ---- sample contract -----------------------------------------------------------------------------

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = brazierSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("brazier-ground", groundPoint, (ctx, project) => drawGroundWith(ctx, project, site, phase, table)),
    worldItem("brazier-stand", groundPoint, (ctx, project) => {
      drawStand(ctx, project, site, phase, table);
      drawBowl(ctx, project, site, phase, table);
      drawCoals(ctx, project, site, phase, table);
    }),
    worldItem("brazier-fire", groundPoint, (ctx, project) => drawFire(ctx, project, site, phase, table)),
    worldItem("brazier-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

/** Side-view original player (vendored pixelfx brazier, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, rimZ: RIM_Z, fireHeight: FIRE_H, siteOffset: SITE_OFFSET }),
  brazierSiteOf,
  tongueAt,
  tipAt,
  sparkAt,
  smokeAt,
  emberAt,
  bowlHalfAt,
  bowl: Object.freeze({ rimZ: RIM_Z, bottomZ: BOWL_BOTTOM, rx: BOWL_RX }),
  particles: Object.freeze({ sparks: SPARK_COUNT, smoke: SMOKE_COUNT, embers: EMBER_COUNT, puffs: TONGUES.length * PUFFS_PER_TONGUE, licks: TONGUES.length * LICKS_PER_TONGUE }),
  tablesFor,
  tongues: TONGUES,
  sparksOf,
  smokeOf,
  embersOf,
  puffsOf,
  licksOf,
});