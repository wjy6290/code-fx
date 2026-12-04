// Sample — pixelfx critters/wisp, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/critters/wisp.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; its flame tail / fire puff recipes are adapted from Sprite
// Fusion's open-source fire, MIT, Copyright (c) 2026 Hugo Duprez). Beats kept: a will-o'-the-wisp loops a
// figure-eight; it is a little soul-flame with a face (eyes look where it is going, a blink, a little mouth);
// three flame tongues lick up off its head and stream behind the flight; it sheds flame puffs that cool while
// they drift, wandering sparks and smoke puffs; a cold glow wraps it and a cold light pool lies on the floor
// beneath it, brighter as it dips. 3.2 s loop.
//
// Oblique rebuild:
//   * the figure-eight is a *world ground* Lissajous path (x = A sin a, y = B sin 2a) flown at a real height
//     z (20.6 .. 25.4 world units), so the wisp crosses the oblique floor at a real altitude and its distance
//     from the camera changes along the loop; the 8 is closed (`pathAt(0) === pathAt(1)`);
//   * the tail tongues, puffs, sparks and smoke are closed-form loop-phase functions: every particle is born at
//     the *past* path point `pathAt(p0)` and drifts in world x/y/z, so it is shed behind the wisp and its state
//     repeats exactly every cycle; flame puffs stream backward along the spawn velocity and rise in real z;
//   * a separate `ground` item holds the shadow + cold light pool at exactly the wisp's (x, y) with z = 0, and
//     both shrink/fade as the wisp climbs — never screen-fixed pixels;
//   * the loop clock is quantised on a 120 Hz grid and reduced modulo 3.2 s, so `frameAt(t)` is strictly
//     periodic (`hash(t) == hash(t + duration)`), jump-safe and non-empty at any time; all persistent motion
//     (tail flicker, head-ball flicker, mouth) is a sine of the loop phase with an integer frequency.
//
// The wisp is ambient: it is not attached to an actor and needs no anchor queries, only the world projection.

import { TAU, clamp, fitPalette, mixHex, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, groundDisc, px } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/critters/wisp.js";

export const id = "wisp";
export const name = "鬼火";
export const referenceEffectId = "pixelfx:critters/wisp";
export const duration = 3.2;
export const loop = true;
export const defaultSeed = 1;
export const description =
  "鬼火沿世界地面 8 字航线飞行（z≈20-26 真实高度）：带脸的冷色魂焰、三簇向上舔并随飞行向后拖的火尾、冷却飘散的焰团、游走火星与烟团；同一 (x,y) 的地面影子/冷光池随高度缩小变淡；3.2s 无缝循环、8 字闭合。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "8 字右瓣 / 火尾向后拖" },
  { t: 0.8, label: "穿越航线中心" },
  { t: 1.6, label: "8 字左瓣 / 甩出火星" },
  { t: 2.3, label: "眨眼" },
  { t: 2.8, label: "烟团升起" },
  { t: 3.1, label: "回到循环起点" },
]);

// ---- timeline / loop -----------------------------------------------------------------------------

const DURATION = duration;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS); // 384 frames per loop
const mod1 = (v) => ((v % 1) + 1) % 1;

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid (strictly periodic). */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

// ---- palettes (the upstream defaults, resampled to the cold soul-flame ramp) ---------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#0a1f2e", "#0f3d52", "#14707e", "#1fa8a8", "#4fe0c8", "#a8fff0", "#ffffff"];
const WISP = fitPalette(REF_PALETTE, 7); // deep sea -> white-hot
const SMOKE = [mixHex("#4a5560", WISP[3], 0.2), mixHex("#5b5566", WISP[4], 0.25)];

// ---- flight path (closed figure-eight + real height) ---------------------------------------------

/** The figure-eight over the floor, in world units; closed and strictly periodic. */
export const ORBIT = Object.freeze({ cx: -4, cy: 6, ax: 34, ay: 18 });
const HOVER_Z = 23; // mean flight height above the floor (world z)
const Z_BOB = 2.4; // -> z stays inside [20.6, 25.4]
const Z_MIN = HOVER_Z - Z_BOB;
const Z_MAX = HOVER_Z + Z_BOB;

/** World path at loop phase 0..1: a figure-eight (x = sin a, y = sin 2a) at a real height z. */
export function pathAt(phase) {
  const a = phase * TAU;
  return {
    a,
    x: ORBIT.cx + ORBIT.ax * Math.sin(a),
    y: ORBIT.cy + ORBIT.ay * Math.sin(2 * a),
    z: HOVER_Z + Z_BOB * Math.sin(a),
  };
}

/** Complete wisp state at effect-local time t (single source of truth for the sample and the tests). */
export function wispAt(t) {
  const clock = phaseTime(t);
  const phase = clock / DURATION;
  const p = pathAt(phase);
  const vx = ((ORBIT.ax * TAU) / DURATION) * Math.cos(p.a);
  const vy = ((ORBIT.ay * 2 * TAU) / DURATION) * Math.cos(2 * p.a);
  const vz = ((Z_BOB * TAU) / DURATION) * Math.cos(p.a);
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
    ground: { x: p.x, y: p.y },
    headWorld: { x: p.x, y: p.y, z: p.z },
    shadowWorld: { x: p.x, y: p.y, z: 0 },
  };
}

/** Loop-safe flicker in -1..1: a sum of sines with integer loop frequencies (phase-closed by construction). */
function flick(phase, n) {
  return 0.5 * Math.sin(phase * TAU * 3 + n * 0.7) + 0.3 * Math.sin(phase * TAU * 7 + n * 1.3) + 0.2 * Math.sin(phase * TAU * 11 + n * 2.1);
}

// ---- tails / puffs / sparks / smoke (all closed-form functions of the loop phase) -----------------

const HEAD_R = 7.5;
// [dx, height px, half-width px, flicker seed] — the three upstream tongues off the top of its head
const TAILS = Object.freeze([
  { dx: -3.5, h: 13, w: 2.5, n: 3 },
  { dx: 3.5, h: 14, w: 2.5, n: 7 },
  { dx: 0, h: 20, w: 3.2, n: 11 },
]);
const TAIL_LAYERS = Object.freeze([
  { lw: 1, lh: 1, ci: 2 },
  { lw: 0.76, lh: 0.86, ci: 4 },
  { lw: 0.54, lh: 0.68, ci: 5 },
  { lw: 0.3, lh: 0.42, ci: 6 },
]);

const PUFF_COUNT = 30;
const SPARK_COUNT = 26;
const SMOKE_COUNT = 12;

function puffTable(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: PUFF_COUNT }, (_, i) => ({
    i,
    p0: rand(S, i, 801),
    life: randRange(S, i, 802, 0.3, 0.6), // < duration: every puff is re-born once per loop
    ox: randRange(S, i, 803, -3, 3),
    oy: randRange(S, i, 804, -4, 0),
    drift: randRange(S, i, 805, -5, 5),
    rise: randRange(S, i, 806, 9, 20),
    size: randRange(S, i, 807, 1.3, 2.6),
    shade: rand(S, i, 808) * 100,
  }));
}

function sparkTable(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: SPARK_COUNT }, (_, i) => ({
    i,
    p0: rand(S, i, 821),
    life: randRange(S, i, 822, 0.8, 1.6),
    ox: randRange(S, i, 823, -5, 5),
    oy: randRange(S, i, 824, -6, -2),
    rise: randRange(S, i, 825, 14, 28),
    drift: randRange(S, i, 826, -4, 4),
    sway: rand(S, i, 827) * TAU,
  }));
}

function smokeTable(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: SMOKE_COUNT }, (_, i) => ({
    i,
    p0: rand(S, i, 841),
    life: randRange(S, i, 842, 1.2, 2.2),
    ox: randRange(S, i, 843, -4, 4),
    oy: randRange(S, i, 844, -6, 0),
    rise: randRange(S, i, 845, 5, 10),
    drift: randRange(S, i, 846, -3, 3),
    size: randRange(S, i, 847, 2, 3.4),
    sway: rand(S, i, 848) * TAU,
  }));
}

/** Alive flame puffs at t: shed from the past path point, streaming back and cooling as they rise in z. */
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
    const world = {
      x: spawn.x + puff.ox - spawnVx * 0.1 * age + puff.drift * age * 0.4,
      y: spawn.y + puff.oy,
      z: Math.max(0.5, spawn.z - 1 + puff.rise * age - 2 * age * age),
    };
    out.push({ kind: "puff", i: puff.i, world, age, life: puff.life, k, size: puff.size * (0.55 + 0.45 * (1 - k)), shade: puff.shade });
  }
  return out;
}

/** Alive wandering sparks at t: they rise off the tail, sway, and cool over ~1 s. */
export function sparksAt(t, options = {}) {
  const S = sanitizeSeed(options.seed, defaultSeed);
  const phase = phaseTime(t) / DURATION;
  const out = [];
  for (const spark of sparkTable(S)) {
    const age = mod1(phase - spark.p0) * DURATION;
    if (age >= spark.life) continue;
    const spawn = pathAt(spark.p0);
    const k = age / spark.life;
    const world = {
      x: spawn.x + spark.ox + spark.drift * age + Math.sin(age * 2.3 + spark.sway) * 3 * Math.min(1, age),
      y: spawn.y + spark.oy,
      z: Math.max(0.5, spawn.z + spark.rise * age - 4 * age * age),
    };
    out.push({ kind: "spark", i: spark.i, world, age, life: spark.life, k });
  }
  return out;
}

/** Alive smoke puffs at t: born where the flame puffs were, they swell and fade as they drift up. */
export function smokeAt(t, options = {}) {
  const S = sanitizeSeed(options.seed, defaultSeed);
  const phase = phaseTime(t) / DURATION;
  const out = [];
  for (const smoke of smokeTable(S)) {
    const age = mod1(phase - smoke.p0) * DURATION;
    if (age >= smoke.life) continue;
    const spawn = pathAt(smoke.p0);
    const k = age / smoke.life;
    const world = {
      x: spawn.x + smoke.ox + smoke.drift * age + Math.sin(age * 1.3 + smoke.sway) * 2.5 * Math.min(1, age),
      y: spawn.y + smoke.oy,
      z: Math.max(0.5, spawn.z + 2 + smoke.rise * age),
    };
    out.push({ kind: "smoke", i: smoke.i, world, age, life: smoke.life, k, size: smoke.size * (0.55 + 0.65 * k) });
  }
  return out;
}

/** All shed particles at t (puffs + sparks + smoke), used by the draw code and the tests. */
export function shedAt(t, options = {}) {
  return [...puffsAt(t, options), ...sparksAt(t, options), ...smokeAt(t, options)];
}

// ---- drawing: tail tongues -----------------------------------------------------------------------

function drawTails(ctx, X, Y, st) {
  const lean = clamp(-st.vx / 80, -0.9, 0.9);
  const stretch = 1 + clamp(st.vz / 30, -0.15, 0.15);
  for (const layer of TAIL_LAYERS) {
    for (const tail of TAILS) {
      const wave = flick(st.phase, tail.n * 5 + tail.dx);
      const H = (tail.h + tail.h * 0.25 * wave) * stretch;
      const sx = flick(st.phase, tail.n * 6 + 40) * 1.5 + lean * H * 0.9;
      const HH = H * layer.lh;
      for (let r = 0; r <= HH; r += 1) {
        const u = r / Math.max(1, HH);
        const half = tail.w * layer.lw * Math.pow(1 - u, 0.85) * Math.min(1, (r + 1.5) / 3.5) + 0.35 * flick(st.phase, tail.n + r * 0.45);
        if (half < 0.3) continue;
        const cx = X + tail.dx + sx * u * u * layer.lh + flick(st.phase, tail.n + 7 + r * 0.2) * u * 1.1;
        for (let sx0 = Math.round(cx - half); sx0 <= Math.round(cx + half); sx0 += 1) {
          px(ctx, sx0, Math.round(Y - 2 - r), WISP[layer.ci]);
        }
      }
    }
  }
}

// ---- drawing: the head (a ball of cold fire with a face) -----------------------------------------

function drawBody(ctx, X, Y, st) {
  const lean = clamp(-st.vx / 80, -0.9, 0.9);
  const fl = 0.5 + 0.5 * flick(st.phase, 16);
  // light: a cold glow round it, a hot heart
  glowPx(ctx, X + Math.round(lean * 3), Y - 6, 26, WISP[4], 0.3);
  glowPx(ctx, X, Y - 1, 9, WISP[5], 0.3 + 0.1 * fl);
  // the head: a ball of cold fire, white at the heart, its rim flickering
  const r = HEAD_R + 0.7 * fl;
  disc(ctx, X, Y, r, WISP[3]);
  disc(ctx, X, Y, r * 0.88, WISP[4]);
  disc(ctx, X, Y, r * 0.68, WISP[5]);
  disc(ctx, X, Y, r * 0.42, WISP[6]);
  // its face: eyes looking where it is going, a blink, a little mouth
  const look = Math.round(clamp(st.vx / 60, -1, 1));
  const blink = st.clock > 2.2 && st.clock < 2.28;
  const cx = Math.round(X);
  const cy = Math.round(Y);
  for (const s of [-1, 1]) {
    const ex = cx + s * 2 - (s > 0 ? 0 : 1) + look;
    const ey = cy - 1;
    if (blink) {
      px(ctx, ex, ey + 1, WISP[1]);
      px(ctx, ex + 1, ey + 1, WISP[1]);
    } else {
      for (let k = 0; k < 3; k += 1) {
        px(ctx, ex, ey + k, WISP[1]);
        px(ctx, ex + 1, ey + k, WISP[1]);
      }
      px(ctx, ex + (look > 0 ? 1 : 0), ey, WISP[6]);
    }
  }
  px(ctx, cx + look, cy + 3, WISP[2]);
  px(ctx, cx - 1 + look, cy + 3, WISP[2]);
}

// ---- drawing: shed particles ---------------------------------------------------------------------

function drawShed(ctx, project, puffs, sparks, smoke) {
  for (const puff of smoke) {
    const p = project(puff.world);
    disc(ctx, p.x, p.y, puff.size, SMOKE[0], 0.3 * Math.min(1, puff.age / 0.3) * Math.pow(1 - puff.k, 1.3));
    disc(ctx, p.x - puff.size * 0.3, p.y - 1, puff.size * 0.55, SMOKE[1], 0.22 * (1 - puff.k));
  }
  for (const spark of sparks) {
    const p = project(spark.world);
    const u = spark.k;
    px(ctx, p.x, p.y, u < 0.4 ? WISP[6] : u < 0.75 ? WISP[5] : WISP[4], 1 - u * 0.7);
    if (u < 0.45) glowPx(ctx, p.x, p.y, 3, WISP[4], 0.14 * (1 - u / 0.45));
  }
  for (const puff of puffs) {
    const p = project(puff.world);
    const k = puff.k;
    const col = k < 0.25 ? WISP[6] : k < 0.5 ? WISP[5] : k < 0.75 ? WISP[4] : WISP[3];
    disc(ctx, p.x, p.y, puff.size, col, 0.85);
    if (k < 0.6) {
      px(ctx, p.x, p.y, WISP[6]);
      glowPx(ctx, p.x, p.y, puff.size * 2.1 + 1.5, WISP[4], 0.16 * (1 - k));
    }
  }
}

// ---- drawing: ground layer (shadow + cold light pool at the wisp's current (x, y)) ----------------

function drawGround(ctx, project, st) {
  const g = project(st.shadowWorld);
  const near = clamp((Z_MAX + 2 - st.z) / (Z_MAX - Z_MIN + 4)); // brighter as it dips
  ellipseFill(ctx, g.x, g.y, 7, 3, WISP[0], 0.4);
  groundDisc(ctx, project, { x: st.x, y: st.y }, 24, {
    step: 3,
    alphaAt: (u) => (0.06 + 0.1 * near) * (1 - u) * (1 - u),
    colorAt: () => WISP[4],
  });
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const state = wispAt(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const puffs = puffsAt(state.clock, { seed });
  const sparks = sparksAt(state.clock, { seed });
  const smoke = smokeAt(state.clock, { seed });
  const groundPoint = { x: state.x, y: state.y };
  return [
    {
      // shadow + cold floor light, pinned to the wisp's current (x, y) with z = 0
      id: "wisp-ground",
      layer: "ground",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        drawGround(ctx, project, state);
      },
    },
    {
      // the tail streams up off its head (drawn behind the head)
      id: "wisp-tail",
      layer: "world",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        const p = project(state.headWorld);
        drawTails(ctx, Math.round(p.x), Math.round(p.y), state);
      },
    },
    {
      // puffs / sparks / smoke are real world particles shed behind the flight
      id: "wisp-shed",
      layer: "world",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        drawShed(ctx, project, puffs, sparks, smoke);
      },
    },
    {
      // the head itself, one real height above the ground point
      id: "wisp-body",
      layer: "world",
      groundPoint: { ...groundPoint },
      headWorld: { ...state.headWorld },
      draw(ctx, project) {
        const p = project(state.headWorld);
        drawBody(ctx, Math.round(p.x), Math.round(p.y), state);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx wisp, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ duration: DURATION, loopFps: LOOP_FPS, loopFrames: LOOP_FRAMES, orbit: ORBIT, hoverZ: HOVER_Z, zBob: Z_BOB, tails: TAILS.length, puffs: PUFF_COUNT, sparks: SPARK_COUNT, smoke: SMOKE_COUNT }),
  phaseTime,
  pathAt,
  wispAt,
  puffsAt,
  sparksAt,
  smokeAt,
  shedAt,
  tails: TAILS,
  /** Tail geometry at t: three tongues, streaming opposite the flight direction. */
  tailAt(t) {
    const st = wispAt(t);
    const lean = clamp(-st.vx / 80, -0.9, 0.9);
    return { lean, stretch: 1 + clamp(st.vz / 30, -0.15, 0.15), tails: TAILS.map((tail) => ({ dx: tail.dx, h: tail.h, w: tail.w, n: tail.n })) };
  },
});