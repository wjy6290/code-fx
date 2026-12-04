// Sample — Pixelfx fire/fire-breath, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/fire/fire-breath.js` at 5294518c (vendored copy + provenance under
// ../vendor/pixelfx/; MIT, upstream adapts Sprite Fusion's open-source fire). Beats kept: a roaring cone streaming
// out of the mouth — white-hot at the lips, billowing and cooling to orange then red at its edges, dying into smoke
// at the far end; flame puffs shed from the stream that tear into upward licks; sparks flung ahead and falling;
// embers lifting off the far end; a flare at the lips plus light all along the cone; the whole thing surges and
// sways with the roar. Duration stays the upstream 1.5 s cycle.
//
// Oblique rebuild:
//   * the mouth is the *live* hand anchor (`resolveAnchor("caster", "hand", time)`) moved a little forward and up,
//     so the breath turns with the selected ground facing and is drawable without a host (fallback hand);
//   * the cone is authored in world space: every puff's ground offset is `facing * distance + right * lateral`
//     with its own world `z` rise, and every pixel is projected through the host — no screen-space cone. The
//     ground layer only carries the warm light pool the flame throws on the floor ahead of the caster;
//   * the 1.5 s loop is exact: effect time is quantised to whole milliseconds and reduced modulo the cycle, every
//     persistent motion is a periodic function of the loop phase (periodic value noise with an integer number of
//     cells per loop; integer-cycle sines for the roar/sway), and transient puffs/smoke/sparks/embers are born at
//     fixed loop phases with a life shorter than the cycle, so `frameAt(t)` === `frameAt(t + duration)` bit for
//     bit. The frame hash never depends on a previous frame (no cross-frame state).

import { TAU, clamp, fitPalette, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, glowPx, groundDisc, px, rect, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/fire/fire-breath.js";

export const id = "fire-breath";
export const name = "火焰吐息";
export const referenceEffectId = "pixelfx:fire/fire-breath";
export const duration = 1.5;
export const loop = true;
export const defaultSeed = 6;
export const description =
  "龙息火锥：白热喉芯→橙色锥体→红色边缘→远端冷却成烟，火星前抛、余烬上飘、地面暖光；口部跟随当前手部挂点，1.5s 精确循环。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "喉部白热喷出" },
  { t: 0.44, label: "火锥最盛 / 咆哮峰值" },
  { t: 0.7, label: "边缘火星前抛" },
  { t: 0.97, label: "锥体冷却成烟" },
  { t: 1.24, label: "余烬上飘" },
  { t: 1.44, label: "接缝前的最后一阵" },
]);

// ---- timeline / loop ----------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe effect time: quantised to whole milliseconds, reduced modulo the cycle. Idempotent for local times. */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { ms: q, time: q / 1000, phase: q / DUR_MS };
}

const mod = (v, m) => ((v % m) + m) % m;

/**
 * Smooth value noise that repeats every loop: `cells` whole cells per cycle, output in [-1, 1]. Sampling it with
 * the loop phase gives a wobble that is identical at phase 0 and phase 1 (integer cell count), so a loop seam is
 * exact instead of merely visually close.
 */
export function noisePhase(seed, phase, cells, salt) {
  const S = sanitizeSeed(seed, defaultSeed);
  const x = phase * cells;
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = rand(S, ((i % cells) + cells) % cells, salt);
  const b = rand(S, (((i + 1) % cells) + cells) % cells, salt);
  return (a + (b - a) * u) * 2 - 1;
}

// ---- palette (the upstream defaults, hot-first for the flame layers) ----------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const RAMP = fitPalette(REF_PALETTE, 9); // dark ember -> white, as upstream
const H = [...RAMP].reverse(); // hot-first: H[0] white .. H[8] dark ember (upstream `hotFirst`)
const SMOKE = mixHex("#5b5566", RAMP[6], 0.3);
const SMOKE_DARK = mixHex("#2a2430", SMOKE, 0.4);
const GLOW = mixHex(mixHex(RAMP[4], RAMP[5], 0.5), "#ffffff", 0.25);
const SPARKS = [H[0], H[2], H[4], H[5]];
const EMBERS = [H[3], H[4], H[6], H[7]];

// The three cooling bands the acceptance suite asserts on: white-hot core, orange body, red rim, smoke.
export const LAYER_COLORS = Object.freeze({
  core: H[0], // white-hot heart
  yellow: H[2],
  orange: H[4],
  red: H[6],
  deepRed: H[7],
  smoke: SMOKE,
  smokeDark: SMOKE_DARK,
  glow: GLOW,
});

// ---- geometry constants -------------------------------------------------------------------------

const REACH = 78; // world units of the cone from the mouth to where it turns to smoke
const MOUTH_FWD = 2.6; // mouth sits this far ahead of the captured hand anchor
const MOUTH_RISE = 1.6; // ... and this far above it
const GROUND_FORWARD = 26; // the floor light pool sits this far ahead of the mouth along the facing
const PUFF_COUNT = 108;
const SMOKE_COUNT = 38;
const SMOKE_ALWAYS = 10; // smoke slots whose life equals the cycle: at least these are on screen every frame
const SPARK_COUNT = 40;
const EMBER_COUNT = 18;

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 16 });

/** The live mouth point: the current caster hand anchor, pushed forward and up along the selected facing. */
export function mouthAt(resolveAnchor, t, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  const { time } = loopTime(t);
  const hand = anchorOf(resolveAnchor, "caster", "hand", time, fallbackHand(f));
  return { x: hand.x + f.x * MOUTH_FWD, y: hand.y + f.y * MOUTH_FWD, z: hand.z + MOUTH_RISE };
}

/** The roar envelope and the cone sway of the stream at a loop phase (periodic by construction). */
function roarAt(phase, seed) {
  return 0.86 + 0.14 * noisePhase(seed, phase, 3, 11);
}
function swayAt(phase, seed) {
  return noisePhase(seed, phase, 2, 12) * 0.5;
}

/**
 * Pure description of the cone at effect-local time t: mouth origin, ground axis (the facing), tip, reach and the
 * widening profile. Used by the draw code and by the acceptance suite (main-direction / growth assertions).
 */
export function coneAt(t, options = {}) {
  const { time, phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const mouth = mouthAt(options.resolveAnchor, time, facing);
  const roar = roarAt(phase, seed);
  const length = REACH * (0.86 + 0.14 * roar);
  const tip = {
    x: mouth.x + facing.x * length,
    y: mouth.y + facing.y * length,
    z: mouth.z + 1 + 9 * (1 + 0.1 * roar),
  };
  return {
    t,
    time,
    phase,
    origin: mouth,
    axis: { x: facing.x, y: facing.y, z: 0 },
    tip,
    length,
    roar,
    /** Half-width (world units) of the flame cone at normalised distance u along the axis. */
    halfWidthAt(u) {
      return (2.1 + 9.4 * Math.pow(clamp(u), 0.82)) * (1 + 0.08 * Math.sin(TAU * (u * 2 + phase)));
    },
    /** Distance from the mouth of the point at normalised u (includes the roar lengthening). */
    distanceAt(u) {
      return 2 + (length - 2) * clamp(u);
    },
  };
}

// ---- particles: flame puffs ---------------------------------------------------------------------

function puffsOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: PUFF_COUNT }, (_, i) => ({
    i,
    birth: rand(S, i, 101) * DUR,
    life: randRange(S, i, 102, 0.3, 0.62), // < duration: every puff is re-born once per cycle
    e: randRange(S, i, 103, -1, 1),
    speed: randRange(S, i, 104, 86, 152),
    zoff: randRange(S, i, 105, -1.6, 2.4),
    rise: randRange(S, i, 106, 1.2, 7.2),
    size: randRange(S, i, 107, 1.4, 3.0),
    sway: randRange(S, i, 108, -2.6, 2.6),
    ph: rand(S, i, 109) * TAU,
  }));
}

/** Closed-form state of one flame puff at effect-local time `tt` (shared by the draw and the acceptance suite). */
export function puffAt(mouth, facing, right, puff, tt) {
  const age = mod(tt - puff.birth, DUR);
  if (age >= puff.life) return { active: false, age, u: 0, world: null };
  const u = age / puff.life;
  const d = 2 + puff.speed * age * (1 - 0.16 * u);
  const lateral = puff.e * (2.4 + 15 * u) + Math.sin(age * 6.5 + puff.ph) * puff.sway * u;
  const world = {
    x: mouth.x + facing.x * d + right.x * lateral,
    y: mouth.y + facing.y * d + right.y * lateral,
    z: mouth.z + 1 + puff.zoff * u + puff.rise * age + 2.5 * u * u,
  };
  return { active: true, age, u, world, distance: d, lateral };
}

function drawPuffs(ctx, project, mouth, facing, right, tt, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const puff of puffsOf(S)) {
    const st = puffAt(mouth, facing, right, puff, tt);
    if (!st.active) continue;
    const p = project(st.world);
    const { u } = st;
    const r = puff.size * (0.72 + 1.5 * u);
    // flame rim (red -> deep red as it cools), body (yellow -> orange -> red), white-hot heart while it is young
    const rim = u < 0.24 ? H[4] : u < 0.52 ? H[5] : u < 0.78 ? H[6] : H[7];
    const body = u < 0.2 ? H[2] : u < 0.45 ? H[4] : u < 0.7 ? H[5] : H[6];
    disc(ctx, p.x, p.y, r + 0.6, rim, 0.92);
    disc(ctx, p.x - r * 0.08, p.y - r * 0.1, r * 0.72, body, 1);
    if (u < 0.5) disc(ctx, p.x - r * 0.18, p.y - r * 0.22, Math.max(1, r * 0.32), u < 0.22 ? H[0] : H[2], 1);
    // a lick torn off the top of the younger puffs
    if (u > 0.24 && u < 0.8 && r > 1.6) {
      const h = Math.round(r * (1.1 + 0.8 * (1 - u)));
      for (let k = 1; k <= h; k += 1) {
        const w = Math.max(0, Math.round(r * 0.55 * (1 - k / (h + 1))));
        if (w < 1) continue;
        rect(ctx, p.x - w + Math.round(Math.sin(k * 0.7 + puff.ph) * 0.9), p.y - k, w * 2 + 1, 1, k < h * 0.5 ? H[4] : H[5], 0.9);
      }
    }
  }
}

// ---- particles: smoke, sparks, embers ------------------------------------------------------------

function smokeOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: SMOKE_COUNT }, (_, i) => ({
    i,
    birth: rand(S, i, 301) * DUR,
    // The first SMOKE_ALWAYS slots live exactly one cycle, so smoke pixels are on screen at every loop phase.
    life: i < SMOKE_ALWAYS ? DUR : randRange(S, i, 302, 0.7, 1.3),
    e: randRange(S, i, 303, -1, 1),
    drift: randRange(S, i, 304, 2, 12),
    rise: randRange(S, i, 305, 7, 20),
    size: randRange(S, i, 306, 1.5, 3.2),
    ph: rand(S, i, 307) * TAU,
  }));
}

/** Closed-form state of one smoke puff at effect-local time `tt`. */
export function smokePuffAt(mouth, facing, right, puff, tt) {
  const age = mod(tt - puff.birth, DUR);
  if (age >= puff.life) return { active: false, age, u: 0, world: null };
  const u = age / puff.life;
  const d = REACH * (0.78 + 0.14 * rand(0, puff.i, 308)) + puff.drift * age;
  const lateral = puff.e * (9 + 9 * u) + Math.sin(age * 1.3 + puff.ph) * 2.2;
  const world = {
    x: mouth.x + facing.x * d + right.x * lateral,
    y: mouth.y + facing.y * d + right.y * lateral,
    z: mouth.z + 2 + puff.rise * (1 - Math.exp(-2.4 * age)) + 3.5 * age,
  };
  return { active: true, age, u, world };
}

function drawSmoke(ctx, project, mouth, facing, right, tt, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const puff of smokeOf(S)) {
    const st = smokePuffAt(mouth, facing, right, puff, tt);
    if (!st.active) continue;
    const p = project(st.world);
    const u = st.u;
    const fadeIn = smooth(0, 0.18, u);
    const fadeOut = Math.pow(1 - u, 1.35);
    const alpha = clamp(0.3 * fadeIn * fadeOut);
    if (alpha <= 0) continue;
    disc(ctx, p.x, p.y, puff.size * (0.7 + 0.9 * u), SMOKE_DARK, alpha * 0.6);
    disc(ctx, p.x - puff.size * 0.25, p.y - puff.size * 0.3, puff.size * (0.55 + 0.6 * u), SMOKE, alpha);
    if (u < 0.4) disc(ctx, p.x - puff.size * 0.4, p.y - puff.size * 0.45, puff.size * 0.4, mixHex(SMOKE, H[7], 0.4), alpha * 0.7);
  }
}

function sparksOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: SPARK_COUNT }, (_, i) => ({
    i,
    birth: rand(S, i, 401) * DUR,
    life: randRange(S, i, 402, 0.22, 0.52),
    e: randRange(S, i, 403, -1, 1),
    speed: randRange(S, i, 404, 95, 210),
    vz: randRange(S, i, 405, 2, 26),
    big: rand(S, i, 406) > 0.82,
  }));
}

/** Closed-form state of one flung spark at effect-local time `tt` (forward speed along facing > 0 by design). */
export function sparkAt(mouth, facing, right, spark, tt) {
  const age = mod(tt - spark.birth, DUR);
  if (age >= spark.life) return { active: false, age, u: 0, world: null };
  const u = age / spark.life;
  const d = 6 + spark.speed * age * (1 - 0.1 * u);
  const lateral = spark.e * (3 + 12 * u);
  const z = Math.max(0.6, mouth.z + 1 + spark.vz * age - 118 * age * age);
  return {
    active: true,
    age,
    u,
    world: { x: mouth.x + facing.x * d + right.x * lateral, y: mouth.y + facing.y * d + right.y * lateral, z },
  };
}

function drawSparks(ctx, project, mouth, facing, right, tt, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const o = project(mouth);
  const tip = project({ x: mouth.x + facing.x * 10, y: mouth.y + facing.y * 10, z: mouth.z });
  const dx = tip.x - o.x;
  const dy = tip.y - o.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  for (const spark of sparksOf(S)) {
    const st = sparkAt(mouth, facing, right, spark, tt);
    if (!st.active) continue;
    const p = project(st.world);
    const col = st.u < 0.35 ? H[0] : st.u < 0.7 ? H[2] : H[4];
    const tail = spark.big ? 3 : 2;
    style(ctx, col, 1 - st.u * 0.85);
    for (let k = 1; k <= tail; k += 1) ctx.fillRect(Math.round(p.x - ux * k), Math.round(p.y - uy * k), 1, 1);
    px(ctx, p.x, p.y, col, 1 - st.u * 0.7);
    if (st.u < 0.42) glowPx(ctx, p.x, p.y, 3 + (spark.big ? 2 : 0), H[4], 0.16 * (1 - st.u / 0.42));
  }
}

function embersOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: EMBER_COUNT }, (_, i) => ({
    i,
    birth: rand(S, i, 501) * DUR,
    life: randRange(S, i, 502, 0.55, 1.1),
    e: randRange(S, i, 503, -1, 1),
    dist: randRange(S, i, 504, 0.45, 0.95),
    rise: randRange(S, i, 505, 9, 26),
    size: rand(S, i, 506) > 0.84 ? 2 : 1,
    ph: rand(S, i, 507) * TAU,
  }));
}

/** Closed-form state of one ember at effect-local time `tt` (it only ever gains world height). */
export function emberAt(mouth, facing, right, ember, tt) {
  const age = mod(tt - ember.birth, DUR);
  if (age >= ember.life) return { active: false, age, u: 0, world: null };
  const u = age / ember.life;
  const d = REACH * ember.dist + 3 * age;
  const lateral = ember.e * (5 + 9 * u) + Math.sin(age * 2.6 + ember.ph) * 1.6;
  return {
    active: true,
    age,
    u,
    world: {
      x: mouth.x + facing.x * d + right.x * lateral,
      y: mouth.y + facing.y * d + right.y * lateral,
      z: mouth.z + 4 + ember.rise * (1 - Math.exp(-1.7 * age)),
    },
  };
}

function drawEmbers(ctx, project, mouth, facing, right, tt, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const ember of embersOf(S)) {
    const st = emberAt(mouth, facing, right, ember, tt);
    if (!st.active) continue;
    const p = project(st.world);
    const col = st.u < 0.35 ? EMBERS[3] : st.u < 0.62 ? EMBERS[2] : st.u < 0.85 ? EMBERS[1] : EMBERS[0];
    if (ember.size === 2) {
      px(ctx, p.x, p.y, col, 1 - st.u * 0.7);
      px(ctx, p.x, p.y - 1, H[0], 1 - st.u * 0.75);
      px(ctx, p.x + 1, p.y, EMBERS[1], (1 - st.u) * 0.7);
    } else {
      px(ctx, p.x, p.y, col, 1 - st.u * 0.75);
    }
  }
}

// ---- drawing: the cone body, lip jet and light --------------------------------------------------

/**
 * The cone itself: rows sampled from the mouth to the tip in world space. Each row is a projected horizontal run
 * with three nested heat layers (red rim -> orange body -> white/yellow heart near the lips), so the three cooling
 * bands exist in every single frame. The lip jet (upstream JET) is four shorter overlapping runs at the mouth.
 */
function drawConeBody(ctx, project, cone, facing, right, seed) {
  const mouth = cone.origin;
  const phase = cone.phase;
  const S = sanitizeSeed(seed, defaultSeed);
  const rows = 40;
  for (let k = 0; k <= rows; k += 1) {
    const u = k / rows;
    const dist = cone.distanceAt(u);
    const edge = noisePhase(S, mod(phase + u * 0.36, 1), 8, 21);
    const bend = swayAt(phase, S) * Math.pow(u, 1.3) + edge * 1.4 * u;
    const world = {
      x: mouth.x + facing.x * dist + right.x * bend,
      y: mouth.y + facing.y * dist + right.y * bend,
      z: mouth.z + 1 + 9 * u * u + edge * 1.2 * u,
    };
    const p = project(world);
    const hw = cone.halfWidthAt(u);
    let rim;
    let body;
    let heart;
    if (u < 0.2) {
      rim = H[4];
      body = H[2];
      heart = H[0];
    } else if (u < 0.48) {
      rim = H[5];
      body = H[4];
      heart = H[2];
    } else if (u < 0.76) {
      rim = H[6];
      body = H[5];
      heart = H[4];
    } else {
      rim = H[7];
      body = H[6];
      heart = H[5];
    }
    const a = 1 - smooth(0.8, 1, u) * 0.55;
    rect(ctx, p.x - hw, p.y, hw * 2 + 1, 1, rim, a);
    if (hw > 0.9) rect(ctx, p.x - hw * 0.66, p.y, hw * 1.32, 1, body, a);
    if (hw > 1.4) rect(ctx, p.x - Math.max(0.5, hw * 0.3), p.y, Math.max(1, hw * 0.6), 1, heart, 1);
    // a darker underside row so the cone has volume instead of being a flat stripe
    if (hw > 2.4) rect(ctx, p.x - hw * 0.88, p.y + 1, hw * 1.76 + 1, 1, H[7], a * 0.62);
  }
  // licks curling off the top of the cone mid-way out (upstream's `flameBlade` licks)
  for (let i = 0; i < 5; i += 1) {
    const u = 0.3 + i * 0.13;
    const sideNoise = noisePhase(S, mod(phase + i * 0.21, 1), 6, 31 + i);
    const dist = cone.distanceAt(u);
    const lateral = (i % 2 === 0 ? -1 : 1) * (2 + cone.halfWidthAt(u) * 0.9) + sideNoise * 1.5;
    const base = {
      x: mouth.x + facing.x * dist + right.x * lateral,
      y: mouth.y + facing.y * dist + right.y * lateral,
      z: mouth.z + 2 + 9 * u * u,
    };
    const h = Math.round((4 + 7 * u) * (0.7 + 0.5 * (0.5 + 0.5 * sideNoise)));
    for (let k = 1; k <= h; k += 1) {
      const p = project({ x: base.x, y: base.y, z: base.z + k });
      const w = Math.max(0, Math.round((2.2 - k * 0.28) * (1 - u * 0.3)));
      if (w < 1) {
        px(ctx, p.x, p.y, k < h * 0.4 ? H[2] : H[4], 1 - (k / h) * 0.5);
        continue;
      }
      rect(ctx, p.x - w, p.y, w * 2 + 1, 1, k < h * 0.45 ? H[3] : k < h * 0.75 ? H[5] : H[6], 0.95);
    }
  }
  // the lip jet: short white-hot overlapping tongues where the breath leaves the mouth
  for (let i = 0; i < 4; i += 1) {
    const len = (30 - i * 5) * (0.85 + 0.2 * (0.5 + 0.5 * noisePhase(S, phase, 6, 41 + i)));
    const off = (i - 1.5) * 2.4;
    const world = {
      x: mouth.x + facing.x * (len * 0.5) + right.x * off * 0.4,
      y: mouth.y + facing.y * (len * 0.5) + right.y * off * 0.4,
      z: mouth.z + 0.6 + off * 0.1,
    };
    const p = project(world);
    const hw = 2.2 + i * 0.5;
    const tipWorld = {
      x: mouth.x + facing.x * len + right.x * off,
      y: mouth.y + facing.y * len + right.y * off,
      z: mouth.z + 1.5,
    };
    const q = project(tipWorld);
    const steps = Math.max(3, Math.round(Math.hypot(q.x - p.x, q.y - p.y)));
    for (let k = 0; k <= steps; k += 1) {
      const f = k / steps;
      const X = p.x + (q.x - p.x) * f;
      const Y = p.y + (q.y - p.y) * f;
      const w = Math.max(0, hw * (1 - f * 0.55));
      rect(ctx, X - w, Y, w * 2 + 1, 1, f < 0.35 ? H[2] : f < 0.7 ? H[4] : H[5], 1);
      if (w > 1.2) rect(ctx, X - w * 0.45, Y, Math.max(1, w * 0.9), 1, f < 0.5 ? H[0] : H[2], 1);
    }
  }
}

function drawLight(ctx, project, cone, facing) {
  const mouth = cone.origin;
  const phase = cone.phase;
  const roar = cone.roar;
  const p = project(mouth);
  glowPx(ctx, p.x, p.y, 16 + 9 * roar, GLOW, 0.26 * roar);
  glowPx(ctx, p.x, p.y, 6, H[0], 0.5);
  for (let d = 10; d <= REACH; d += 14) {
    const u = d / REACH;
    const wp = project({ x: mouth.x + facing.x * d, y: mouth.y + facing.y * d, z: mouth.z + 1 + 9 * u * u });
    glowPx(ctx, wp.x, wp.y, 4 + d * 0.14, GLOW, 0.1 * roar * (1 - u));
  }
  // a couple of glints riding the cone's edges (periodic phase -> seamless)
  for (let i = 0; i < 3; i += 1) {
    const tw = Math.sin(TAU * (phase * (2 + i) + i * 0.37));
    if (tw < 0.6) continue;
    const u = 0.25 + ((phase * (1 + i) + i * 0.31) % 1) * 0.65;
    const dd = cone.distanceAt(u);
    const lateral = (i % 2 === 0 ? -1 : 1) * cone.halfWidthAt(u) * 0.85;
    const q = project({
      x: mouth.x + facing.x * dd + -facing.y * lateral,
      y: mouth.y + facing.y * dd + facing.x * lateral,
      z: mouth.z + 1 + 9 * u * u,
    });
    sparkle(ctx, q.x, q.y, 1 + (tw > 0.9 ? 1 : 0), H[0], H[2], (tw - 0.6) * 2.5);
  }
}

// ---- drawing: the warm light pool on the floor --------------------------------------------------

function drawGroundPool(ctx, project, mouth, facing, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const flicker = 0.72 + 0.18 * Math.sin(TAU * (phase * 2 + 0.12)) + 0.1 * noisePhase(S, phase, 6, 61);
  const centre = { x: mouth.x + facing.x * GROUND_FORWARD, y: mouth.y + facing.y * GROUND_FORWARD, z: 0 };
  groundDisc(ctx, project, centre, 30, {
    step: 3,
    alphaAt: (u) => (0.05 + 0.13 * flicker) * (1 - u) * (1 - u),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 62) > 0.72 ? RAMP[2] : GLOW),
  });
  groundDisc(ctx, project, centre, 14, {
    step: 2,
    alphaAt: (u) => 0.16 * flicker * (1 - u),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 63) > 0.5 ? RAMP[3] : RAMP[2]),
  });
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + duration))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { time, phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const right = { x: -facing.y, y: facing.x };
  const resolveAnchor = options.resolveAnchor;
  const cone = coneAt(time, { seed, facing, resolveAnchor });
  const mouth = cone.origin;
  const groundPoint = { x: mouth.x, y: mouth.y };

  return [
    {
      id: "fire-breath-ground",
      layer: "ground",
      groundPoint: { x: mouth.x + facing.x * GROUND_FORWARD, y: mouth.y + facing.y * GROUND_FORWARD },
      draw(ctx, project) {
        drawGroundPool(ctx, project, mouth, facing, phase, seed);
      },
    },
    {
      id: "fire-breath-smoke",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawSmoke(ctx, project, mouth, facing, right, time, seed);
      },
    },
    {
      id: "fire-breath-cone",
      layer: "world",
      groundPoint,
      actor: "caster",
      relativeOrder: 1, // in front of the caster sprite: the breath starts at the hand
      draw(ctx, project) {
        drawConeBody(ctx, project, cone, facing, right, seed);
        drawPuffs(ctx, project, mouth, facing, right, time, seed);
        drawLight(ctx, project, cone, facing);
      },
    },
    {
      id: "fire-breath-sparks",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawSparks(ctx, project, mouth, facing, right, time, seed);
        drawEmbers(ctx, project, mouth, facing, right, time, seed);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx fire/fire-breath, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "dark",
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

/** All live flame puffs of one frame, in world space (the acceptance suite uses this for cone geometry). */
export function puffsAt(t, options = {}) {
  const { time } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const right = { x: -facing.y, y: facing.x };
  const mouth = mouthAt(options.resolveAnchor, time, facing);
  return puffsOf(seed)
    .map((puff) => ({ puff, ...puffAt(mouth, facing, right, puff, time) }))
    .filter((entry) => entry.active);
}

/** All live flung sparks of one frame, with their forward (facing) progress. */
export function sparksAt(t, options = {}) {
  const { time } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const right = { x: -facing.y, y: facing.x };
  const mouth = mouthAt(options.resolveAnchor, time, facing);
  return sparksOf(seed)
    .map((spark) => ({ spark, ...sparkAt(mouth, facing, right, spark, time) }))
    .filter((entry) => entry.active)
    .map((entry) => ({ ...entry, forward: (entry.world.x - mouth.x) * facing.x + (entry.world.y - mouth.y) * facing.y, speed: entry.spark.speed }));
}

/** All live smoke puffs / embers of one frame (layer-colour and upward-motion assertions). */
export function smokeAt(t, options = {}) {
  const { time } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const right = { x: -facing.y, y: facing.x };
  const mouth = mouthAt(options.resolveAnchor, time, facing);
  return smokeOf(seed)
    .map((puff) => ({ puff, ...smokePuffAt(mouth, facing, right, puff, time) }))
    .filter((entry) => entry.active);
}

export function embersAt(t, options = {}) {
  const { time } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const right = { x: -facing.y, y: facing.x };
  const mouth = mouthAt(options.resolveAnchor, time, facing);
  return embersOf(seed)
    .map((ember) => ({ ember, ...emberAt(mouth, facing, right, ember, time) }))
    .filter((entry) => entry.active);
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    loop: true,
    reach: REACH,
    mouthForward: MOUTH_FWD,
    mouthRise: MOUTH_RISE,
    groundForward: GROUND_FORWARD,
    puffCount: PUFF_COUNT,
    smokeCount: SMOKE_COUNT,
    sparkCount: SPARK_COUNT,
    emberCount: EMBER_COUNT,
    layers: Object.freeze(["white-hot", "orange", "red", "smoke"]),
  }),
  palette: RAMP,
  colors: LAYER_COLORS,
  /** Loop phase in [0, 1) for effect-local time t (quantised; seam-exact). */
  phaseAt(t) {
    return loopTime(t).phase;
  },
  /** Anchor telemetry: the live mouth/hand point and the cone description at time t. */
  anchorsAt(resolveAnchor, facing = { x: 1, y: 0 }, t = 0) {
    const f = normalizeFacing(facing);
    const time = loopTime(t).time;
    return {
      mouth: mouthAt(resolveAnchor, time, f),
      hand: anchorOf(resolveAnchor, "caster", "hand", time, fallbackHand(f)),
      cone: coneAt(time, { facing: f, resolveAnchor }),
    };
  },
  loopTime,
  noisePhase,
  mouthAt,
  coneAt,
  puffsOf,
  puffAt,
  puffsAt,
  sparksOf,
  sparkAt,
  sparksAt,
  smokeOf,
  smokePuffAt,
  smokeAt,
  embersOf,
  emberAt,
  embersAt,
});