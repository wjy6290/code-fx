// Sample — pixelfx critters/flying-skull, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/critters/flying-skull.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; its fire recipes are adapted from Sprite Fusion's open-source
// fire, MIT, Copyright (c) 2026 Hugo Duprez). Beats kept: a cracked bone skull bobs in the air, jaw chattering
// twice a loop with a wide gape at the end of the second burst; carved sockets with burning eyes; a fire roaring
// off its crown that sheds flame puffs (cooling to smoke), wandering embers, licks torn off the tips, a gout of
// flame when it gapes, and (floor: true) sparks that pop out of the fire and skip along the floor while a warm
// light pool lies under it. 2.4 s loop.
//
// Oblique rebuild:
//   * the bob is a *world ground* path (x/y closed Lissajous) at a real flight height z = 24.5 .. 29.5 world
//     units, so the skull genuinely hovers above the oblique floor and its depth slot changes along the loop;
//   * the skull ~sprite is drawn upright in design-canvas space at `project({x, y, z})` (screen-facing, like the
//     original), while the crown fire lives in world z above the skull: every tongue row is a real world point
//     projected by the host, and the shed flame puffs / embers / smoke / spark particles are world particles
//     whose state is a closed-form function of the loop phase (born at the *past* path point, rising in real z);
//   * `floor: true` is rebuilt as a `ground` warm light pool plus a soft skull shadow at exactly the skull's
//     current (x, y) with z = 0 (the warm pool is provably centred on that world point), and the jaw's gape is a
//     phase function (two chatter bursts + one big gape per loop, integer chatter frequency 22);
//   * the loop clock is quantised on a 120 Hz grid and reduced modulo 2.4 s, so `frameAt(t)` is strictly
//     periodic (`hash(t) == hash(t + duration)`), jump-safe and non-empty at any time.
//
// The skull is ambient: it is not attached to an actor and needs no anchor queries, only the world projection.

import { TAU, clamp, fitPalette, mixHex, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, groundDisc, px, rect } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/critters/flying-skull.js";

export const id = "flying-skull";
export const name = "飞行骷髅";
export const referenceEffectId = "pixelfx:critters/flying-skull";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 1;
export const description =
  "裂骨骷髅悬浮于世界地面之上（z≈24-30）：下颌两次哒哒开合 + 收尾大张口、眼窝燃烧、颅顶火冠甩出火团/余烬/烟/落地弹跳火星，并在同一 (x,y) 的地面投下暖光池与影子（floor:true）；2.4s 无缝循环、火焰粒子相位封闭。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "第一轮下颌哒哒 / 火冠窜起" },
  { t: 0.6, label: "眼窝燃亮 / 甩出火团" },
  { t: 1.2, label: "余烬飘升" },
  { t: 1.7, label: "第二轮下颌哒哒" },
  { t: 2.1, label: "大张口喷火" },
  { t: 2.35, label: "收尾 / 回到循环起点" },
]);

// ---- timeline / loop -----------------------------------------------------------------------------

const DURATION = duration;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS); // 288 frames per loop
const mod1 = (v) => ((v % 1) + 1) % 1;

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid (strictly periodic). */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

// ---- palettes (the upstream fire + bone ramps) ---------------------------------------------------

const REF_FIRE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const REF_BONE = Array.isArray(original.meta.options?.bone)
  ? original.meta.options.bone
  : ["#1a1114", "#3e2b2a", "#6b5144", "#9e8467", "#cdb892", "#efe2bf", "#fffaea"];
const FIRE = fitPalette(REF_FIRE, 9); // dark ember -> white
const BONE = fitPalette(REF_BONE, 7);
const SOCKET = "#120a0c";
const WARM_RIM = mixHex(BONE[0], FIRE[1], 0.75);
const GLOW_POOL = mixHex(FIRE[4], FIRE[5], 0.5);
const SMOKE = [mixHex("#4a4a56", FIRE[2], 0.3), mixHex("#5b5566", FIRE[3], 0.35)];
/** Fire ramp sampled hottest-first by a 0..1 age: young = white-hot, old = dark ember. */
const heatAt = (u) => (u < 0.18 ? FIRE[8] : u < 0.36 ? FIRE[7] : u < 0.54 ? FIRE[6] : u < 0.7 ? FIRE[5] : u < 0.85 ? FIRE[4] : FIRE[3]);

// ---- flight path (closed world curve + real height) ----------------------------------------------

/** The floating bob, in world units; closed and strictly periodic. */
export const ORBIT = Object.freeze({ cx: 26, cy: -6, ax: 6, ay: 8 });
const HOVER_Z = 27; // mean skull-centre height above the floor (world z)
const Z_BOB = 2.5; // -> z stays inside [24.5, 29.5]
const Z_MIN = HOVER_Z - Z_BOB;
const Z_MAX = HOVER_Z + Z_BOB;
const FIRE_BASE_Z = 16; // world z of the crown fire above the skull centre

/** World path at loop phase 0..1: ground x/y plus the skull-centre height z. */
export function pathAt(phase) {
  const a = phase * TAU;
  const wobble = Math.sin(2 * a + 0.5);
  return {
    a,
    x: ORBIT.cx + ORBIT.ax * Math.sin(a),
    y: ORBIT.cy + ORBIT.ay * wobble,
    z: HOVER_Z + Z_BOB * wobble,
  };
}

/** Loop-safe flicker in -1..1: a sum of sines with integer loop frequencies (phase-closed by construction). */
function flick(phase, n) {
  return 0.5 * Math.sin(phase * TAU * 6 + n * 0.7) + 0.3 * Math.sin(phase * TAU * 8 + n * 1.3) + 0.2 * Math.sin(phase * TAU * 5 + n * 2.1);
}

// ---- the jaw: two chatter bursts a loop + one wide gape (upstream rhythm) ------------------------

const burst = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(Math.PI * ((t - a) / (b - a))) ** 0.5);

/** Jaw opening in px at loop-local clock: integer-frequency chatter shaped by two bursts + a gape. */
export function jawAt(t) {
  const clock = phaseTime(t);
  const chatter = Math.max(0, Math.sin((clock / DURATION) * TAU * 22)); // 22 chatter beats per loop
  const b1 = burst(clock, 0.15, 0.75);
  const b2 = burst(clock, 1.3, 1.95);
  const gape = burst(clock, 1.95, 2.3);
  return Math.round(Math.max(chatter * 2.4 * Math.max(b1, b2), gape * 3.4));
}

/** Complete skull state at effect-local time t (single source of truth for the sample and the tests). */
export function skullAt(t) {
  const clock = phaseTime(t);
  const phase = clock / DURATION;
  const p = pathAt(phase);
  const vx = ((ORBIT.ax * TAU) / DURATION) * Math.cos(p.a);
  const vy = ((ORBIT.ay * 2 * TAU) / DURATION) * Math.cos(2 * p.a + 0.5);
  const vz = ((Z_BOB * 2 * TAU) / DURATION) * Math.cos(2 * p.a + 0.5);
  const open = jawAt(clock);
  return {
    clock,
    phase,
    a: p.a,
    x: p.x,
    y: p.y,
    z: p.z,
    vx,
    vy,
    vz,
    jaw: open,
    flicker: 0.5 + 0.5 * flick(phase, 1),
    ground: { x: p.x, y: p.y },
    bodyWorld: { x: p.x, y: p.y, z: p.z },
    shadowWorld: { x: p.x, y: p.y, z: 0 },
  };
}

/** The upstream crown: tongues every 2 px across the cranium, two at the temples, a short front row. */
function crownTable(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let x = -10; x <= 10; x += 2) {
    out.push({ dx: x, baseZ: FIRE_BASE_Z, h: 15 + 13 * (1 - (x / 11) ** 2), w: 2.1 + 0.8 * rand(S, x + 20, 3), n: 37 + x * 3, front: false });
  }
  for (const s of [-1, 1]) out.push({ dx: s * 11, baseZ: FIRE_BASE_Z - 6, h: 10, w: 1.8, n: 61 + s * 13, front: false });
  for (let x = -5; x <= 5; x += 2.5) out.push({ dx: x, baseZ: FIRE_BASE_Z - 9, h: 6 + 3.5 * rand(S, x * 4 + 20, 5), w: 1.6, n: 91 + x * 5, front: true });
  return out;
}

/** World height of one crown tongue at a loop phase (leaping now and then, like upstream). */
function heightAt(f, phase, k) {
  const leap = Math.max(0, flick(phase, f.n * 3.1 + 70) - 0.55) * 1.6;
  return (f.h + 0.25 * f.h * flick(phase, f.n * 1.7 + 5) + f.h * leap) * (0.9 + 0.1 * k);
}

// ---- world particles: flame puffs, embers, smoke, licks, gout, floor sparks ----------------------

const PUFF_COUNT = 40;
const EMBER_COUNT = 24;
const SMOKE_COUNT = 15;
const LICK_COUNT = 18;
const GOUT_COUNT = 9;
const FLOOR_SPARK_COUNT = 5;

function puffTable(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: PUFF_COUNT }, (_, i) => ({
    i,
    p0: rand(S, i, 811),
    life: randRange(S, i, 812, 0.18, 0.36),
    ox: randRange(S, i, 813, -10.5, 10.5),
    oz: randRange(S, i, 814, 0, 22),
    drift: randRange(S, i, 815, -6, 6),
    rise: randRange(S, i, 816, 16, 32),
    size: randRange(S, i, 817, 1, 2.2),
  }));
}
function emberTable(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: EMBER_COUNT }, (_, i) => ({
    i,
    p0: rand(S, i, 821),
    life: randRange(S, i, 822, 1, 2),
    ox: randRange(S, i, 823, -11, 11),
    oz: randRange(S, i, 824, 0, 24),
    rise: randRange(S, i, 825, 14, 40),
    drift: randRange(S, i, 826, -4, 4),
    sway: rand(S, i, 827) * TAU,
    size: rand(S, i, 828) > 0.8 ? 2 : 1,
  }));
}
function smokeTable(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: SMOKE_COUNT }, (_, i) => ({
    i,
    p0: rand(S, i, 831),
    life: randRange(S, i, 832, 1.6, 2),
    ox: randRange(S, i, 833, -6, 6),
    oz: randRange(S, i, 834, 12, 26),
    rise: randRange(S, i, 835, 8, 14),
    drift: randRange(S, i, 836, -5, 5),
    sway: rand(S, i, 837) * TAU,
    size: randRange(S, i, 838, 2.8, 4.4),
  }));
}
function lickTable(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: LICK_COUNT }, (_, i) => ({
    i,
    p0: rand(S, i, 841),
    life: 0.26,
    dx: randRange(S, i, 842, -10, 10),
    dz: randRange(S, i, 843, 4, 16),
    vx: randRange(S, i, 844, -3, 3),
    vz: randRange(S, i, 845, 12, 20),
    size: randRange(S, i, 846, 0.9, 1.7),
  }));
}
function floorSparkTable(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: FLOOR_SPARK_COUNT }, (_, i) => ({
    i,
    p0: rand(S, i, 851),
    life: randRange(S, i, 852, 0.9, 1.4),
    x0: randRange(S, i, 853, -6, 6),
    y0: randRange(S, i, 854, -3, 3),
    z0: randRange(S, i, 855, 10, 18),
    vx: randRange(S, i, 856, -28, 28),
    vz: -randRange(S, i, 857, 70, 130),
  }));
}

/** Closed-form ballistic z with up to a few elastic bounces on the floor (z = 0). */
export function bounceZ(z0, vz, age, g = 380, e = 0.42) {
  let z = z0;
  let v = vz;
  let a = age;
  for (let b = 0; b < 4; b += 1) {
    const disc0 = v * v + 2 * g * Math.max(0, z);
    const tHit = (v + Math.sqrt(disc0)) / g;
    if (a <= tHit) return Math.max(0, z + v * a - 0.5 * g * a * a);
    z = 0;
    v = -(v - g * tHit) * e;
    a -= tHit;
    if (v < 0.5) return 0;
  }
  return Math.max(0, z);
}

/** Alive flame puffs at t: shed off the crown, streaming back along the flight and cooling as they rise. */
export function puffsAt(t, options = {}) {
  const S = sanitizeSeed(options.seed, defaultSeed);
  const phase = phaseTime(t) / DURATION;
  const out = [];
  for (const puff of puffTable(S)) {
    const age = mod1(phase - puff.p0) * DURATION;
    if (age >= puff.life) continue;
    const spawn = pathAt(puff.p0);
    const spawnVx = ((ORBIT.ax * TAU) / DURATION) * Math.cos(spawn.a);
    const k = age / puff.life;
    out.push({
      kind: "puff",
      i: puff.i,
      k,
      age,
      life: puff.life,
      size: puff.size * (0.55 + 0.45 * (1 - k)),
      world: { x: spawn.x + puff.ox - spawnVx * 0.12 * age + puff.drift * age, y: spawn.y, z: spawn.z + FIRE_BASE_Z + puff.oz * 0.6 + puff.rise * age - 10 * age * age },
    });
  }
  return out;
}

/** Alive embers at t: they wander up off the crown, sway and cool. */
export function embersAt(t, options = {}) {
  const S = sanitizeSeed(options.seed, defaultSeed);
  const phase = phaseTime(t) / DURATION;
  const out = [];
  for (const ember of emberTable(S)) {
    const age = mod1(phase - ember.p0) * DURATION;
    if (age >= ember.life) continue;
    const spawn = pathAt(ember.p0);
    const k = age / ember.life;
    out.push({
      kind: "ember",
      i: ember.i,
      k,
      age,
      life: ember.life,
      size: ember.size,
      world: {
        x: spawn.x + ember.ox + Math.sin(age * 2.3 + ember.sway) * 4 * Math.min(1, age) + ember.drift * age,
        y: spawn.y,
        z: spawn.z + FIRE_BASE_Z + ember.oz + ember.rise * age - 6 * age * age,
      },
    });
  }
  return out;
}

/** Alive smoke puffs at t: born where the flame tips were, they swell and fade. */
export function smokeAt(t, options = {}) {
  const S = sanitizeSeed(options.seed, defaultSeed);
  const phase = phaseTime(t) / DURATION;
  const out = [];
  for (const smoke of smokeTable(S)) {
    const age = mod1(phase - smoke.p0) * DURATION;
    if (age >= smoke.life) continue;
    const spawn = pathAt(smoke.p0);
    const k = age / smoke.life;
    out.push({
      kind: "smoke",
      i: smoke.i,
      k,
      age,
      life: smoke.life,
      size: smoke.size * (0.55 + 0.65 * k),
      world: {
        x: spawn.x + smoke.ox + smoke.drift * age + Math.sin(age * 1.3 + smoke.sway) * 3 * age,
        y: spawn.y,
        z: spawn.z + FIRE_BASE_Z + smoke.oz + smoke.rise * age,
      },
    });
  }
  return out;
}

/** Alive licks torn off the crown tips at t. */
export function licksAt(t, options = {}) {
  const S = sanitizeSeed(options.seed, defaultSeed);
  const phase = phaseTime(t) / DURATION;
  const out = [];
  for (const lick of lickTable(S)) {
    const age = mod1(phase - lick.p0) * DURATION;
    if (age >= lick.life) continue;
    const spawn = pathAt(lick.p0);
    const k = age / lick.life;
    out.push({
      kind: "lick",
      i: lick.i,
      k,
      age,
      life: lick.life,
      size: lick.size * (0.4 + 0.6 * (1 - k)),
      world: { x: spawn.x + lick.dx + lick.vx * age, y: spawn.y, z: spawn.z + FIRE_BASE_Z + lick.dz + lick.vz * age },
    });
  }
  return out;
}

/** The gout of flame breathed out when the jaw gapes (only alive in the last ~0.5 s of the loop). */
export function goutAt(t, options = {}) {
  const S = sanitizeSeed(options.seed, defaultSeed);
  const phase = phaseTime(t) / DURATION;
  const out = [];
  for (let i = 0; i < GOUT_COUNT; i += 1) {
    const born = 1.98 + i * 0.03;
    const life = randRange(S, i, 861, 0.25, 0.45);
    const age = mod1(phase - born / DURATION) * DURATION;
    if (age >= life) continue;
    const spawn = pathAt(born / DURATION);
    const k = age / life;
    out.push({
      kind: "gout",
      i,
      k,
      age,
      life,
      size: randRange(S, i, 862, 1.1, 2) * (1 - k * 0.45),
      world: {
        x: spawn.x + randRange(S, i, 863, -3, 3) + randRange(S, i, 864, -22, 22) * age,
        y: spawn.y + 11 + randRange(S, i, 865, 40, 75) * 0.55 * age,
        z: spawn.z - 9 + randRange(S, i, 866, -2, 6) * age,
      },
    });
  }
  return out;
}

/** Sparks that pop out of the fire, fall and skip along the floor (upstream `floor: true`). */
export function floorSparksAt(t, options = {}) {
  const S = sanitizeSeed(options.seed, defaultSeed);
  const phase = phaseTime(t) / DURATION;
  const out = [];
  for (const spark of floorSparkTable(S)) {
    const age = mod1(phase - spark.p0) * DURATION;
    if (age >= spark.life) continue;
    const spawn = pathAt(spark.p0);
    const k = age / spark.life;
    out.push({
      kind: "spark",
      i: spark.i,
      k,
      age,
      life: spark.life,
      size: 1,
      world: { x: spawn.x + spark.x0 + spark.vx * age, y: spawn.y + spark.y0, z: bounceZ(spark.z0, spark.vz, age) },
    });
  }
  return out;
}

/** All fire particles at t (used by the draw code and the phase-closure tests). */
export function particlesAt(t, options = {}) {
  return [...puffsAt(t, options), ...embersAt(t, options), ...smokeAt(t, options), ...licksAt(t, options), ...goutAt(t, options), ...floorSparksAt(t, options)];
}

// ---- drawing: crown fire (real world z, projected row by row) ------------------------------------

const FLAME_LAYERS = Object.freeze([
  { lw: 1, lh: 1, ci: 3 },
  { lw: 0.76, lh: 0.86, ci: 5 },
  { lw: 0.54, lh: 0.68, ci: 6 },
  { lw: 0.3, lh: 0.42, ci: 7 },
]);

function drawCrownTongues(ctx, project, origin, phase, k, crowns, front, xScale) {
  const lean = clamp(-origin.vx / 60, -0.8, 0.8);
  const stretch = 1 + clamp(origin.vz / 90, -0.15, 0.2);
  for (const layer of FLAME_LAYERS) {
    for (const f of crowns) {
      if (f.front !== front) continue;
      const H = heightAt(f, phase, k) * stretch * layer.lh;
      const sway = flick(phase, f.n + 40) * 2 + lean * H * 0.9 - clamp(f.dx * 0.25, -2, 2);
      for (let r = 0; r <= H; r += 1) {
        const u = r / Math.max(1, H);
        const half = f.w * layer.lw * Math.pow(1 - u, 0.85) * Math.min(1, (r + 1.5) / 3.5) + 0.4 * flick(phase, f.n + r * 0.45);
        if (half < 0.3) continue;
        const cx = origin.x + f.dx + sway * u * u * layer.lh + flick(phase, f.n + 7 + r * 0.2) * u * 1.1;
        const p = project({ x: cx, y: origin.y, z: origin.z + f.baseZ + r });
        rect(ctx, p.x - half * xScale, p.y, half * 2 * xScale + 1, 1, FIRE[layer.ci], 1);
      }
    }
  }
}

// ---- drawing: the skull sprite -------------------------------------------------------------------

const inCranium = (x, y) => (x / 11) ** 2 + ((y + 6) / 10.5) ** 2 <= 1;
const inFace = (x, y) => y >= -3 && y <= 6.5 && Math.abs(x) <= 10.2 + (7.2 - 10.2) * ((y + 3) / 9.5);
const inSkull = (x, y) => inCranium(x, y) || inFace(x, y);
const browY = (x) => -6.6 + (8.5 - Math.abs(x)) * 0.3;
const inSocket = (x, y) => ((Math.abs(x) - 5.1) / 3.3) ** 2 + ((y + 2.9) / 3.3) ** 2 <= 1 && y > browY(x);
function inJaw(x, y, jy) {
  const v = y - jy;
  const hw = 7.4 - v * 0.45 - (v > 4 ? (v - 4) * 1.2 : 0);
  return v >= 0 && v <= 5.5 && Math.abs(x) <= hw;
}
const NOSE = Object.freeze([[-1, 1], [0, 1], [-2, 2], [-1, 2], [0, 2], [1, 2], [-2, 3], [1, 3]]);
const CRACK = Object.freeze([[4, -16], [4, -15], [5, -14], [5, -13], [4, -12], [5, -11], [6, -10], [6, -9]]);
const topY = (x) => -6 - 10.5 * Math.sqrt(Math.max(0, 1 - (x / 11) ** 2));

/** Build the cracked skull + jaw as a local pixel map (x right, y down, centre at 0,0). */
function buildSkull(open) {
  const cells = new Map();
  const put = (x, y, color, alpha = 1) => cells.set(`${x},${y}`, { x, y, color, alpha });
  const warm = mixHex(BONE[6], FIRE[6], 0.45);
  const rim = mixHex(BONE[5], FIRE[5], 0.3);
  const lit = (x, y, k) => inSkull(-4 + (x + 4) / k, -15 + (y + 15) / k);
  for (let yi = -18; yi <= 8; yi += 1) {
    for (let xi = -13; xi <= 13; xi += 1) {
      const x = xi + 0.5;
      const y = yi + 0.5;
      if (!inSkull(x, y)) continue;
      let c = lit(x, y, 0.45) ? BONE[5] : lit(x, y, 0.74) ? BONE[4] : BONE[3];
      // temples pinch in behind the sockets
      if (Math.abs(x) > 8.2 && y > -7 && y < -1) c = x < 0 ? BONE[3] : BONE[2];
      if (!inSkull(x + 2, y + 2.2) || (x > 0 && !inSkull(x + 2.6, y))) c = BONE[2];
      if (!inSkull(x + 1, y + 1.2) && y > 2) c = BONE[1];
      // the crown catches the fire
      if (!inSkull(x, y - 1.5)) c = Math.abs(x) < 7 ? warm : rim;
      else if (!inSkull(x, y - 2.5) && Math.abs(x) < 6) c = rim;
      // under the brow, the bone drops into shadow
      if (y > browY(x) - 1.2 && y < browY(x) + 0.4 && Math.abs(x) > 1.6 && Math.abs(x) < 8.6) c = x < 0 ? BONE[4] : BONE[3];
      // cheekbones
      if (Math.abs(x) > 6.2 && Math.abs(x) < 9.2 && y > 0 && y < 2) c = x < 0 ? BONE[5] : BONE[3];
      // the upper teeth
      if (y > 6) {
        if (Math.abs(x) > 6.4) continue;
        const cx0 = Math.floor(x);
        const gap = cx0 === -6 || cx0 === -3 || cx0 === 2 || cx0 === 5;
        c = gap ? BONE[1] : y < 7 ? (x < 0 ? BONE[5] : BONE[4]) : cx0 === -1 || cx0 === 0 ? BONE[3] : BONE[4];
      }
      put(xi, yi, c);
    }
  }
  // sockets: dark hollows with an ember glow catching their lower rim
  for (let yi = -8; yi <= 1; yi += 1) {
    for (let xi = -9; xi <= 8; xi += 1) {
      const x = xi + 0.5;
      const y = yi + 0.5;
      if (!inSocket(x, y)) continue;
      put(xi, yi, !inSocket(x, y + 1.3) ? mixHex(BONE[2], FIRE[4], 0.55) : SOCKET);
    }
  }
  for (const [x, y] of NOSE) put(x, y, y === 3 ? BONE[1] : SOCKET);
  put(-1, 3, BONE[2]);
  put(0, 3, BONE[2]);
  for (const [x, y] of CRACK) {
    put(x, y, BONE[1]);
    put(x - 1, y, BONE[5]);
  }
  put(7, -7, BONE[1]);
  put(8, -6, BONE[1]);
  // the jaw hangs below: rami up the sides, a row of teeth, the chin
  const jy = 8 + open;
  for (let yi = 4; yi <= Math.ceil(jy + 6); yi += 1) {
    for (let xi = -8; xi <= 8; xi += 1) {
      const x = xi + 0.5;
      const y = yi + 0.5;
      const ax = Math.abs(x);
      let c = 0;
      if (ax > 6.6 && ax < 8.1 && y > 4 && y < jy + 2) c = x < 0 ? BONE[3] : BONE[2];
      else if (y >= jy && y <= jy + 5.5) {
        const v = y - jy;
        const hw = 7.4 - v * 0.45 - (v > 4 ? (v - 4) * 1.2 : 0);
        if (ax <= hw) {
          if (v < 1.5) {
            if (ax > 6) c = x < 0 ? BONE[4] : BONE[3];
            else {
              const cx0 = Math.floor(x);
              const gap = cx0 === -5 || cx0 === -2 || cx0 === 1 || cx0 === 4;
              c = gap ? BONE[1] : v < 1 ? BONE[5] : BONE[4];
            }
          } else c = !inJaw(x + 1.6, y + 1.6, jy) ? BONE[1] : v < 2.5 ? (x < 0 ? BONE[4] : BONE[3]) : BONE[3];
        }
      }
      if (c) put(xi, yi, c);
    }
  }
  if (open > 0) {
    for (let y = 8; y < jy; y += 1) {
      for (let x = -6; x <= 5; x += 1) put(x, y, y === jy - 1 ? mixHex(SOCKET, FIRE[3], 0.5) : SOCKET);
    }
  }
  // 1 px outline: dark below, warm where the crown fire licks the bone from above
  const shell = new Map(cells);
  const filled = (x, y) => shell.has(`${x},${y}`);
  for (const cell of shell.values()) {
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      const nx = cell.x + dx;
      const ny = cell.y + dy;
      if (filled(nx, ny)) continue;
      cells.set(`${nx},${ny}`, { x: nx, y: ny, color: filled(nx, ny + 1) ? WARM_RIM : BONE[0], alpha: 1 });
    }
  }
  return cells;
}

function drawSkull(ctx, project, st, xScale) {
  const p = project(st.bodyWorld);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const open = st.jaw;
  // the fire's warm aura behind the bone
  glowPx(ctx, X, Y - 12, 26, GLOW_POOL, 0.16 * (0.6 + 0.4 * st.flicker));
  for (const cell of buildSkull(open).values()) {
    px(ctx, X + cell.x, Y + cell.y, cell.color, cell.alpha);
  }
  // the burning eyes: carved sockets with an ember glow catching their lower rim
  for (const s of [-1, 1]) {
    const ex = X + s * 5.1 - 0.5;
    const ey = Y - 2.4;
    const fl = 0.75 + 0.25 * (0.5 + 0.5 * flick(st.phase, s * 9 + 12));
    px(ctx, ex, ey, FIRE[8], fl);
    px(ctx, ex + 1, ey, FIRE[7], fl);
    px(ctx, ex, ey + 1, FIRE[5], fl);
    px(ctx, ex + 1, ey + 1, FIRE[4], fl);
    if (fl > 0.82) {
      px(ctx, ex, ey - 1, FIRE[4]);
      px(ctx, ex + 1, ey - 1, FIRE[6]);
    }
    glowPx(ctx, ex + 1, ey + 1, 6, FIRE[5], 0.45 * fl);
    glowPx(ctx, ex + 1, ey + 0.5, 3, FIRE[7], 0.5 * fl);
  }
  // fire in the mouth when it gapes
  if (open > 0) {
    glowPx(ctx, X, Y + 8 + open * 0.5, 4 + open * 2, FIRE[5], 0.25 * open);
    px(ctx, X - 1, Y + 8 + open, FIRE[6], 0.8);
    px(ctx, X, Y + 8 + open, FIRE[7], 0.8);
    px(ctx, X + 1, Y + 8 + open, FIRE[5], 0.8);
  }
  return { X, Y };
}

// ---- drawing: shed fire particles ----------------------------------------------------------------

function drawSmoke(ctx, project, smoke) {
  for (const puff of smoke) {
    const p = project(puff.world);
    disc(ctx, p.x, p.y, puff.size, SMOKE[0], 0.3 * Math.min(1, puff.age / 0.25) * Math.pow(1 - puff.k, 1.3));
    disc(ctx, p.x - puff.size * 0.3, p.y - 1, puff.size * 0.55, SMOKE[1], 0.22 * (1 - puff.k));
  }
}

function drawPuffs(ctx, project, puffs) {
  for (const puff of puffs) {
    const p = project(puff.world);
    disc(ctx, p.x, p.y, puff.size, heatAt(puff.k), 0.9);
    px(ctx, p.x, p.y, FIRE[8], 0.9 * (1 - puff.k));
    if (puff.k < 0.55) glowPx(ctx, p.x, p.y, puff.size * 2.2 + 1.5, FIRE[4], 0.16 * (1 - puff.k));
  }
}

function drawEmbers(ctx, project, embers) {
  for (const ember of embers) {
    const p = project(ember.world);
    const col = ember.k < 0.35 ? FIRE[6] : ember.k < 0.6 ? FIRE[5] : ember.k < 0.85 ? FIRE[4] : FIRE[3];
    if (ember.size === 2) {
      px(ctx, p.x, p.y, col, 1 - ember.k * 0.6);
      px(ctx, p.x, p.y - 1, FIRE[7], 1 - ember.k * 0.65);
      px(ctx, p.x + 1, p.y, FIRE[4], (1 - ember.k) * 0.7);
    } else {
      px(ctx, p.x, p.y, col, 1 - ember.k * 0.7);
    }
    if (ember.k < 0.45) glowPx(ctx, p.x, p.y, 3.2, FIRE[4], 0.13 * (1 - ember.k / 0.45));
  }
}

function drawLicks(ctx, project, licks) {
  for (const lick of licks) {
    const p = project(lick.world);
    const rr = lick.size * (0.4 + 0.6 * (1 - lick.k));
    disc(ctx, p.x, p.y, rr + 0.6, lick.k > 0.5 ? FIRE[5] : FIRE[6]);
    if (lick.k < 0.7) disc(ctx, p.x, p.y - 0.3, rr * 0.6, lick.k > 0.35 ? FIRE[3] : FIRE[7]);
  }
}

function drawGout(ctx, project, gout) {
  for (const puff of gout) {
    const p = project(puff.world);
    disc(ctx, p.x, p.y, puff.size, heatAt(puff.k * 0.6), 0.85);
    px(ctx, p.x, p.y, FIRE[8], 0.9);
    if (puff.k < 0.6) glowPx(ctx, p.x, p.y, puff.size * 2 + 1.5, FIRE[5], 0.15 * (1 - puff.k));
  }
}

function drawFloorSparks(ctx, project, sparks) {
  for (const spark of sparks) {
    const p = project(spark.world);
    const col = spark.k < 0.4 ? FIRE[7] : spark.k < 0.75 ? FIRE[5] : FIRE[4];
    px(ctx, p.x, p.y, col, 1 - spark.k * 0.6);
    if (spark.world.z > 2 && spark.k < 0.5) glowPx(ctx, p.x, p.y, 3, FIRE[4], 0.12 * (1 - spark.k / 0.5));
  }
}

// ---- drawing: ground layer (warm light pool + shadow at the skull's current (x, y)) --------------

function drawWarmLight(ctx, project, st) {
  const br = 0.74 + 0.26 * (0.5 + 0.5 * flick(st.phase, 18));
  groundDisc(ctx, project, { x: st.x, y: st.y }, 30, {
    step: 3,
    alphaAt: (u) => 0.16 * br * (1 - u) * (1 - u),
    colorAt: () => GLOW_POOL,
  });
  groundDisc(ctx, project, { x: st.x, y: st.y }, 15, {
    step: 3,
    alphaAt: (u) => 0.22 * br * (1 - u),
    colorAt: () => FIRE[3],
  });
}

function drawShadow(ctx, project, st) {
  const g = project(st.shadowWorld);
  const hgt = clamp((st.z - Z_MIN) / (Z_MAX - Z_MIN));
  const rx = 9 - 2.5 * hgt;
  ellipseFill(ctx, g.x, g.y, rx, rx * 0.5, "#0d0a12", 0.6 - 0.2 * hgt);
  ellipseFill(ctx, g.x, g.y, rx * 0.6, rx * 0.5 * 0.6, "#07050a", 0.35 - 0.12 * hgt);
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const state = skullAt(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const clock = state.clock;
  const crowns = crownTable(seed);
  const puffs = puffsAt(clock, { seed });
  const embers = embersAt(clock, { seed });
  const smoke = smokeAt(clock, { seed });
  const licks = licksAt(clock, { seed });
  const gout = goutAt(clock, { seed });
  const sparks = floorSparksAt(clock, { seed });
  const groundPoint = { x: state.x, y: state.y };
  return [
    {
      // floor: true -> the warm light pool on the floor, centred exactly on the skull's current (x, y)
      id: "flying-skull-warm-light",
      layer: "ground",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        drawWarmLight(ctx, project, state);
      },
    },
    {
      // the skull's soft shadow at the same ground point
      id: "flying-skull-shadow",
      layer: "ground",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        drawShadow(ctx, project, state);
      },
    },
    {
      // the fire and the smoke behind the skull (real world z, projected row by row)
      id: "flying-skull-fire-back",
      layer: "world",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        const xScale = project({ x: 1, y: 0, z: 0 }).x - project({ x: 0, y: 0, z: 0 }).x || 1;
        drawSmoke(ctx, project, smoke);
        drawCrownTongues(ctx, project, state, state.phase, state.flicker, crowns, false, xScale);
        drawPuffs(ctx, project, puffs);
        drawEmbers(ctx, project, embers);
        drawFloorSparks(ctx, project, sparks);
      },
    },
    {
      // the skull itself: upright in design space at project({x, y, z}), one real height above the ground point
      id: "flying-skull-body",
      layer: "world",
      groundPoint: { ...groundPoint },
      bodyWorld: { ...state.bodyWorld },
      draw(ctx, project) {
        const xScale = project({ x: 1, y: 0, z: 0 }).x - project({ x: 0, y: 0, z: 0 }).x || 1;
        drawSkull(ctx, project, state, xScale);
        drawCrownTongues(ctx, project, state, state.phase, state.flicker, crowns, true, xScale);
      },
    },
    {
      // licks torn off the tips and the gout of flame breathed out over the jaw
      id: "flying-skull-fire-front",
      layer: "world",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        drawLicks(ctx, project, licks);
        drawGout(ctx, project, gout);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx flying-skull, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "ground",
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DURATION, loopFps: LOOP_FPS, loopFrames: LOOP_FRAMES, orbit: ORBIT, hoverZ: HOVER_Z, zBob: Z_BOB, fireBaseZ: FIRE_BASE_Z, puffs: PUFF_COUNT, embers: EMBER_COUNT, smoke: SMOKE_COUNT, licks: LICK_COUNT, gout: GOUT_COUNT, floorSparks: FLOOR_SPARK_COUNT }),
  phaseTime,
  pathAt,
  skullAt,
  jawAt,
  burst,
  flick,
  crownTable,
  heightAt,
  puffsAt,
  embersAt,
  smokeAt,
  licksAt,
  goutAt,
  floorSparksAt,
  particlesAt,
  bounceZ,
  topY,
});