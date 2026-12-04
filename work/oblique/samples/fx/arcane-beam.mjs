// Sample — pixelfx arcane/arcane-beam, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/arcane/arcane-beam.js` at 5294518c (see ../vendor/pixelfx/PROVENANCE.md).
// Beats kept: a white-cored beam with a dithered violet edge leaves the hand, three twisting strands brighten on
// the near side, pulses run down the beam, and both ends flare — a spinning-ray source flare at the hand and an
// end flare that sprays rays, expanding shock rings, sparks, violet vapour and floor light. It loops (upstream D).
//
// Oblique rebuild:
//   * the beam origin is the *live* caster hand anchor, queried at the loop-local time every frame
//     (`resolveAnchor("caster","hand",tt)`), so the beam visibly follows the hand's breathing / cast sway;
//   * the target is staged *in front of the caster along the selected facing* by this sample's `scene` export:
//     the dummy's feet are `caster feet + facing * TARGET_DISTANCE` (clamped into the world ground bounds), so the
//     far end — `resolveAnchor("target","hit",0)`, the target's chest — lies on the casting ray for all eight
//     facings instead of always pointing at the fixed side-view target. TARGET_DISTANCE is the shortest reach that
//     keeps hand->end aligned with the facing (>= 0.999 ground-plane cosine, hand side-offset is 2.4 world units)
//     while the far end, its end flare and the spark fountain stay inside the 320x180 design frame;
//   * all geometry is authored as a 3D world segment between those two anchors and projected per column: the
//     body is a projected cross-section (integer pixels, ordered dither on the outer edge), the strands and the
//     pulses are offsets in the projected perpendicular, and the sparks/vapour are world-space 3D particles;
//   * the loop phase is quantized to a 1/60 s internal grid before any anchor query (an exact rational
//     subdivision of the 1.2 s loop), which makes frameAt strictly periodic (`frameAt(t)` and
//     `frameAt(t + duration)` evaluate the identical phase instead of drifting) and jump-safe.

import { add3, clamp, ease, fitPalette, len3, lerp, normalizeFacing, rand, randRange, sanitizeSeed, scale3, sub3, TAU } from "../lib/math.mjs";
import { bayer, disc, ellipseRing, glowPx, groundDisc, groundRing, linePx, projectWorld, px } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/arcane/arcane-beam.js";

export const id = "arcane-beam";
export const name = "奥术光束";
export const referenceEffectId = "pixelfx:arcane/arcane-beam";
export const duration = 1.2;
export const loop = true;
export const defaultSeed = 10;
export const description = "手部持续释放的奥术光束：白色核心 + 环绕光丝 + 沿线流动的能量脉冲，末端在朝向正前方的目标受击点炸开火花与冲击环。";

export const keyframes = Object.freeze([
  { t: 0.05, label: "光束起手 / 源头闪光" },
  { t: 0.2, label: "脉冲 1 行至 1/4" },
  { t: 0.4, label: "脉冲 2 行至 1/2" },
  { t: 0.62, label: "光丝扭转 / 末端火花" },
  { t: 0.84, label: "脉冲 3 抵达末端" },
  { t: 1.05, label: "末端冲击环扩散" },
  { t: 1.16, label: "循环收束（接回起手）" },
]);

// ---- loop timeline --------------------------------------------------------------------------------
const DURATION = 1.2;
// Internal phase grid: finer than the native 30 Hz so the hand-follow stays sub-pixel at any t, but still an exact
// rational subdivision of the loop (72 frames) so boundary wraps land on the identical phase.
const LOOP_FPS = 60;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS); // 72
const PULSE_COUNT = 3;
const HALF_WIDTH = 3.0; // beam half-width in design pixels (upstream W = 6 at 2x character scale)
const BEAM_STEP = 1.1; // world units between beam cross-sections
const SPARK_COUNT = 44;
const SPARK_GRAVITY = 90; // world z units / s^2

// ---- facing-relative target staging ---------------------------------------------------------------
// Fixed oblique scene constants (documented by the batch-1 sample contract §5, copied here because samples must
// not import the host scene module): the caster's feet point and the world ground bounds.
const CASTER_FEET = Object.freeze({ x: -70, y: 34 });
const WORLD_GROUND_BOUNDS = Object.freeze({ minX: -150, maxX: 150, minY: -120, maxY: 120 });
// Target reach along the casting direction. The caster hand sits `side = 2.4` world units off the facing ray, so
// the hand->end direction only approaches the facing as the reach grows; 64 keeps the ground-plane cosine >= 0.999
// for every t in the loop while the far end, its flare (rings <= 18 px) and the spark fountain still fit the
// 320x180 design frame for all eight facings (the south-east/south spark tails overshoot the bottom edge by a few
// pixels less than any shorter aligned reach would allow).
export const TARGET_DISTANCE = 64;
// The target's `hit` hook sits 1.2 world units in front of its feet (toward the caster) and 13.2 world units up.
const HIT_OFFSET = 1.2;
const HIT_HEIGHT = 13.2;

/** Largest reach that still puts the staged target's feet inside the world ground bounds. */
function maxStagedDistance(facing) {
  const bounds = WORLD_GROUND_BOUNDS;
  let max = Infinity;
  if (facing.x > 1e-9) max = Math.min(max, (bounds.maxX - CASTER_FEET.x) / facing.x);
  else if (facing.x < -1e-9) max = Math.min(max, (bounds.minX - CASTER_FEET.x) / facing.x);
  if (facing.y > 1e-9) max = Math.min(max, (bounds.maxY - CASTER_FEET.y) / facing.y);
  else if (facing.y < -1e-9) max = Math.min(max, (bounds.minY - CASTER_FEET.y) / facing.y);
  return Math.max(0, max);
}

/** Distance picked for `facing`: TARGET_DISTANCE, clamped so the staged target stays inside the world bounds. */
export function targetDistanceFor(facing = { x: 1, y: 0 }) {
  return Math.min(TARGET_DISTANCE, maxStagedDistance(normalizeFacing(facing)));
}

/** The staged dummy target's ground position: caster feet + facing * (clamped) distance. */
export function stagedTarget(facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  const d = Math.min(TARGET_DISTANCE, maxStagedDistance(f));
  return { x: CASTER_FEET.x + f.x * d, y: CASTER_FEET.y + f.y * d, z: 0 };
}

// The dummy target (the built-in `target` actor) is re-staged every frame along the current facing. `moveAt`
// receives the scene ground facing as `{ facing }` (batch-1 contract §3); the fallback keeps old hosts working.
export const scene = Object.freeze({
  target: Object.freeze({
    moveAt: (t, context = {}) => stagedTarget(context.facing ?? { x: 1, y: 0 }),
  }),
});

// Upstream `PAL.arcane` (pixelfx src/core/color.js): void violet to white.
const ARCANE = fitPalette(["#140a26", "#2b1252", "#481c88", "#6b2cc0", "#9a48ec", "#c684ff", "#ecc8ff", "#ffffff"], 8);
const LEVELS = Object.freeze(["#ffffff", ARCANE[6], ARCANE[5], ARCANE[4], ARCANE[3], ARCANE[2]]);

// ---- deterministic geometry ----------------------------------------------------------------------

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 10 });
const fallbackEnd = (facing) => ({ x: facing.x * 146, y: facing.y * 146, z: 14 });

/**
 * Loop-local time: wraps into [0, duration) and snaps to the effect's 30 Hz frame grid, so every value is exactly
 * periodic (frameAt(t) and frameAt(t + duration) evaluate the identical phase instead of drifting by float mod).
 */
export function phaseTime(t) {
  const value = Number.isFinite(t) ? t : 0;
  const wrapped = ((value % DURATION) + DURATION) % DURATION;
  const steps = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return steps / LOOP_FPS;
}

/** Phase data for a caller-supplied time (tests / telemetry). */
export function phaseOf(t) {
  const time = phaseTime(t);
  return { time, phase: time / DURATION, frame: Math.round(time * LOOP_FPS) };
}

/**
 * The fixed far-end world point: the staged target's hit anchor at time 0 (its chest). The target is staged in
 * front along `facing` by `scene.target.moveAt`, so this point is always on the casting ray (a host without a
 * target resolver falls back to a point on the facing ray as well).
 */
export function endPoint(resolveAnchor, facing = { x: 1, y: 0 }) {
  return anchorOf(resolveAnchor, "target", "hit", 0, fallbackEnd(facing));
}

/** The live hand anchor at loop-local time t: this is what the beam origin follows. */
export function handAt(resolveAnchor, t, facing = { x: 1, y: 0 }) {
  return anchorOf(resolveAnchor, "caster", "hand", phaseTime(t), fallbackHand(facing));
}

/** Traveling pulse positions as arc-length fractions along the beam (periodic in the loop phase). */
export function pulsesAt(phase) {
  const out = [];
  for (let k = 0; k < PULSE_COUNT; k += 1) {
    const u = (phase * PULSE_COUNT + k / PULSE_COUNT) % 1;
    out.push(u < 0 ? u + 1 : u);
  }
  return out;
}

function unitOrZero(v) {
  const l = len3(v);
  return l > 1e-9 ? scale3(v, 1 / l) : { x: 1, y: 0, z: 0 };
}

const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** Orthonormal frame around the beam axis (used for strands / sparks / vapour offsets). */
function beamFrame(origin, end) {
  const d = unitOrZero(sub3(end, origin));
  const ref = Math.abs(d.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
  const u = unitOrZero(cross(d, ref));
  const v = unitOrZero(cross(d, u));
  return { d, u, v };
}

const lerpWorld = (a, b, s) => ({
  x: lerp(a.x, b.x, s),
  y: lerp(a.y, b.y, s),
  z: lerp(a.z ?? 0, b.z ?? 0, s),
});

/**
 * World-space spark fountain thrown off the far end. Each spark is a closed-form periodic particle: it is spawned
 * at its own loop phase, flies with drag-free ballistic motion and dies before the next loop, so the set of live
 * sparks repeats exactly every duration.
 */
export function sparksAt(origin, end, phase, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const { d, u, v } = beamFrame(origin, end);
  const sparks = [];
  for (let j = 0; j < SPARK_COUNT; j += 1) {
    const spawnPhase = rand(S, j, 21);
    const life = 0.16 + rand(S, j, 22) * 0.3;
    const age = ((((phase - spawnPhase) % 1) + 1) % 1) * DURATION;
    if (age > life) continue;
    const a = rand(S, j, 23) * TAU;
    const speed = randRange(S, j, 24, 40, 150);
    const back = randRange(S, j, 25, 0.15, 0.8) * speed;
    const up = randRange(S, j, 26, 10, 55);
    const cos = Math.cos(a) * speed;
    const sin = Math.sin(a) * speed;
    const vel = {
      x: u.x * cos + v.x * sin - d.x * back,
      y: u.y * cos + v.y * sin - d.y * back,
      z: u.z * cos + v.z * sin - d.z * back + up,
    };
    const at = (seconds) => ({
      x: end.x + vel.x * seconds,
      y: end.y + vel.y * seconds,
      z: (end.z ?? 0) + vel.z * seconds - 0.5 * SPARK_GRAVITY * seconds * seconds,
    });
    const k = 1 - age / life;
    sparks.push({ index: j, age, life, k, pos: at(age), prevPos: at(Math.max(0, age - 0.03)) });
  }
  return sparks;
}

/** Everything the beam draws, derived from the two anchors and the loop phase (also used by the test suite). */
export function beamAt(resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const phase = phaseOf(t);
  const origin = handAt(resolveAnchor, t, facing);
  const end = endPoint(resolveAnchor, facing);
  return {
    time: phase.time,
    phase: phase.phase,
    frame: phase.frame,
    origin,
    end,
    pulses: pulsesAt(phase.phase),
    sparks: sparksAt(origin, end, phase.phase, seed),
    halfWidth: HALF_WIDTH,
  };
}

// ---- drawing --------------------------------------------------------------------------------------

/** Projected columns of the beam centreline (screen positions + local perpendicular + screen distance). */
function centerlineColumns(project, origin, end) {
  const delta = sub3(end, origin);
  const length = Math.max(1e-6, len3(delta));
  const cols = Math.max(8, Math.ceil(length / BEAM_STEP));
  const raw = [];
  for (let c = 0; c <= cols; c += 1) {
    const s = c / cols;
    raw.push(projectWorld(project, add3(origin, scale3(delta, s))));
  }
  const columns = [];
  let travelled = 0;
  for (let c = 0; c <= cols; c += 1) {
    const p = raw[c];
    const prev = raw[Math.max(0, c - 1)];
    const next = raw[Math.min(cols, c + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl;
    ty /= tl;
    if (c > 0) travelled += Math.hypot(p.x - raw[c - 1].x, p.y - raw[c - 1].y);
    columns.push({ s: c / cols, p, nx: -ty, ny: tx, screenD: travelled });
  }
  return { columns, screenLength: travelled };
}

/** The beam body: white core -> dithered violet edge, with the three strands and the traveling pulses. */
function drawBeamBody(ctx, project, geo) {
  const { origin, end, phase } = geo;
  const { columns } = centerlineColumns(project, origin, end);
  const pulses = geo.pulses;
  if (columns.length < 2) return;
  for (const column of columns) {
    const { p, nx, ny, screenD, s } = column;
    const w = HALF_WIDTH * (1 + 0.12 * Math.sin(screenD * 0.35 - phase * TAU * 8)) * Math.min(1, (screenD + 3) / 7);
    if (w <= 0.2) continue;
    // traveling pulses: bright bands racing along the beam (upstream fract(d*0.025 - ph*4))
    let boost = 0;
    for (const u of pulses) {
      const dist = Math.abs(s - u);
      const wrapped = Math.min(dist, 1 - dist);
      if (wrapped < 0.05) boost = Math.max(boost, 1 - wrapped / 0.05);
    }
    const lift = boost > 0.66 ? 2 : boost > 0.15 ? 1 : 0;
    const span = w * 1.3;
    for (let q = -span; q <= span; q += 0.55) {
      const qa = Math.abs(q) / w;
      let level = qa < 0.2 ? 0 : qa < 0.4 ? 1 : qa < 0.62 ? 2 : qa < 0.85 ? 3 : qa < 1 ? 4 : 5;
      level = Math.max(0, level - lift);
      const x = p.x + nx * q;
      const y = p.y + ny * q;
      if (level === 5 && bayer(Math.round(x), Math.round(y)) > (1.3 - qa) / 0.3) continue;
      px(ctx, x, y, LEVELS[level], 1);
    }
    // three strands twisting round the beam: bright on the near side, gone behind
    for (let strand = 0; strand < 3; strand += 1) {
      const a = screenD * 0.17 - phase * TAU * 6 + (strand * TAU) / 3;
      const off = Math.sin(a) * w * 1.05;
      if (Math.cos(a) > -0.15) {
        px(ctx, p.x + nx * off, p.y + ny * off, Math.cos(a) > 0.55 ? "#ffffff" : ARCANE[6], 1);
      }
    }
    // the pulse itself: a bright band across the beam so the traveling energy reads at 1x
    if (boost > 0.45) {
      linePx(ctx, p.x - nx * w * 1.15, p.y - ny * w * 1.15, p.x + nx * w * 1.15, p.y + ny * w * 1.15, "#ffffff", 0.85 * boost);
      px(ctx, p.x, p.y, "#ffffff", 1);
    }
    if ((Math.round(screenD) & 7) === 0) glowPx(ctx, p.x, p.y, w * 2.2 + 4, ARCANE[5], 0.18);
  }
}

/** Source flare at the live hand: white core, spinning rays and energy drawn into the palm. */
function drawSourceFlare(ctx, project, geo, seed) {
  const p = projectWorld(project, geo.origin);
  const ph = geo.phase;
  const frame = geo.frame;
  // spinning rays
  for (let i = 0; i < 4; i += 1) {
    const a = ph * TAU * 2.5 + (i * TAU) / 4;
    const l = 7 + 3 * Math.sin(ph * TAU * 6 + i);
    const tipX = p.x + Math.cos(a) * l;
    const tipY = p.y + Math.sin(a) * l;
    linePx(ctx, p.x, p.y, tipX, tipY, "#ffffff", 0.85);
    linePx(ctx, p.x + Math.cos(a) * l * 0.6, p.y + Math.sin(a) * l * 0.6, tipX + Math.cos(a) * 2, tipY + Math.sin(a) * 2, ARCANE[5], 0.7);
  }
  const fr = 4.2 + Math.sin(ph * TAU * 10) * 0.6;
  disc(ctx, p.x, p.y, fr + 1.5, ARCANE[4], 0.9);
  disc(ctx, p.x, p.y, fr, ARCANE[6], 0.95);
  disc(ctx, p.x, p.y, fr * 0.6, "#ffffff", 1);
  glowPx(ctx, p.x, p.y, 18, ARCANE[5], 0.65);
  // energy drawn into the hand (closed-form cycle, periodic)
  for (let j = 0; j < 10; j += 1) {
    const u = (ph + j / 10) % 1;
    const d = 16 * (1 - u) + 3;
    const a = rand(seed, 60 + j, 31) * TAU;
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d;
    linePx(ctx, x, y, p.x + Math.cos(a) * (d - 3), p.y + Math.sin(a) * (d - 3), ARCANE[5], 0.4 * (1 - u));
    px(ctx, x, y, u > 0.6 ? "#ffffff" : ARCANE[6], 0.9);
  }
  // tiny crackles at the wrist while the cast is held
  for (let j = 0; j < 3; j += 1) {
    if (rand(seed, 90 + j, frame) > 0.35) continue;
    const a = rand(seed, 91 + j, frame) * TAU;
    const d = 6 + rand(seed, 92 + j, frame) * 5;
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d;
    linePx(ctx, p.x, p.y, x, y, ARCANE[6], 0.6);
    px(ctx, x, y, "#ffffff", 0.85);
  }
}

/** End flare: back-fan rays, expanding shock rings, the hot node, world-space sparks, vapour and beam motes. */
function drawEndFlare(ctx, project, geo, seed) {
  const p = projectWorld(project, geo.end);
  const originPx = projectWorld(project, geo.origin);
  const ph = geo.phase;
  const heading = Math.atan2(p.y - originPx.y, p.x - originPx.x);
  // rays fanning back along the beam
  for (let i = 0; i < 7; i += 1) {
    const a = heading + Math.PI + (i - 3) * 0.36;
    const noise = Math.sin(ph * TAU * 2 + i * 1.7) * 0.5 + Math.sin(ph * TAU * 5 + i * 2.3) * 0.5;
    const l = 8 + 8 * Math.abs(noise);
    linePx(ctx, p.x, p.y, p.x + Math.cos(a) * l, p.y + Math.sin(a) * l, i % 2 ? ARCANE[5] : ARCANE[6], 0.8);
    linePx(ctx, p.x, p.y, p.x + Math.cos(a) * l * 0.5, p.y + Math.sin(a) * l * 0.5, "#ffffff", 0.6);
  }
  // shock rings expanding off the end (upstream 3 rings per loop)
  for (let k = 0; k < 3; k += 1) {
    const q = (ph * 3 + k / 3) % 1;
    const radius = 3 + 15 * ease.outCubic(q);
    ellipseRing(ctx, p.x, p.y, radius, radius, q < 0.25 ? "#ffffff" : ARCANE[5], clamp(1.1 - q));
  }
  const ir = 5 + Math.sin(ph * TAU * 12) * 0.8;
  disc(ctx, p.x, p.y, ir + 1.5, ARCANE[4], 0.9);
  disc(ctx, p.x, p.y, ir, ARCANE[6], 0.95);
  disc(ctx, p.x, p.y, ir * 0.55, "#ffffff", 1);
  glowPx(ctx, p.x, p.y, 22, ARCANE[5], 0.7);
  glowPx(ctx, p.x, p.y, 10, "#ffffff", 0.45);
  // the spark fountain: world-space ballistic sparks thrown off the end
  for (const spark of geo.sparks) {
    const q = projectWorld(project, spark.pos);
    const prev = projectWorld(project, spark.prevPos);
    const head = spark.k > 0.6 ? "#ffffff" : spark.k > 0.3 ? ARCANE[6] : ARCANE[5];
    linePx(ctx, prev.x, prev.y, q.x, q.y, spark.k > 0.5 ? head : ARCANE[4], spark.k);
    px(ctx, q.x, q.y, head, spark.k);
    if (spark.k > 0.35) glowPx(ctx, q.x, q.y, 3, head, 0.3 * spark.k);
  }
  // violet vapour lifting off the end (periodic puffs)
  for (let j = 0; j < 7; j += 1) {
    const spawn = rand(seed, 120 + j, 41);
    const life = 0.32 + rand(seed, 121 + j, 41) * 0.25;
    const age = ((((ph - spawn) % 1) + 1) % 1) * DURATION;
    if (age > life) continue;
    const u = age / life;
    const world = {
      x: geo.end.x + (rand(seed, 122 + j, 41) - 0.5) * 10 - u * 6,
      y: geo.end.y + (rand(seed, 123 + j, 41) - 0.5) * 8,
      z: (geo.end.z ?? 0) + 4 + u * (14 + rand(seed, 124 + j, 41) * 10),
    };
    const q = projectWorld(project, world);
    disc(ctx, q.x, q.y, 2 + 3 * u, ARCANE[4], 0.25 * (1 - u));
  }
  // motes shed along the beam (periodic)
  const axes = beamFrame(geo.origin, geo.end);
  for (let j = 0; j < 16; j += 1) {
    const spawn = rand(seed, 140 + j, 43);
    const life = 0.3 + rand(seed, 141 + j, 43) * 0.3;
    const age = ((((ph - spawn) % 1) + 1) % 1) * DURATION;
    if (age > life) continue;
    const u = age / life;
    const s = 0.12 + rand(seed, 142 + j, 43) * 0.38 + u * 0.4;
    const world = add3(lerpWorld(geo.origin, geo.end, s), scale3(axes.v, (rand(seed, 143 + j, 43) - 0.5) * 8 + u * 6));
    const q = projectWorld(project, world);
    px(ctx, q.x, q.y, rand(seed, 144 + j, 43) < 0.5 ? ARCANE[6] : ARCANE[5], 1 - u);
  }
}

/** Floor light: the beam lights the floor under the end and along its middle (upstream `p.glow(...,-1,...)`). */
function drawFloorLight(ctx, project, geo) {
  const endGround = { x: geo.end.x, y: geo.end.y, z: 0 };
  groundDisc(ctx, project, endGround, 22, {
    step: 2,
    alphaAt: (u) => 0.13 * (1 - u),
    colorAt: () => ARCANE[4],
  });
  groundRing(ctx, project, endGround, { radius: 16, color: ARCANE[5], alpha: 0.16, segments: 48 });
  const midGround = { x: (geo.origin.x + geo.end.x) / 2, y: (geo.origin.y + geo.end.y) / 2, z: 0 };
  groundDisc(ctx, project, midGround, 34, {
    step: 2,
    alphaAt: (u) => 0.07 * (1 - u),
    colorAt: () => ARCANE[3],
  });
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (any t: the loop phase is wrapped and quantized)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = options.facing ?? { x: 1, y: 0 };
  const resolveAnchor = options.resolveAnchor;
  const geometry = beamAt(resolveAnchor, t, facing, seed);

  const groundItem = {
    id: "arcane-beam-floor",
    layer: "ground",
    groundPoint: { x: geometry.end.x, y: geometry.end.y },
    draw(ctx, project) {
      drawFloorLight(ctx, project, geometry);
    },
  };
  const beamItem = {
    id: "arcane-beam",
    layer: "world",
    actor: "caster",
    relativeOrder: 1, // in front of the caster sprite: the source flare sits over the hand
    originWorld: geometry.origin,
    endWorld: geometry.end,
    pulses: geometry.pulses,
    draw(ctx, project) {
      drawBeamBody(ctx, project, geometry);
      drawSourceFlare(ctx, project, geometry, seed);
      drawEndFlare(ctx, project, geometry, seed);
    },
  };
  return [groundItem, beamItem];
}

/** Side-view original player (vendored pixelfx arcane-beam, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "ground",
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    loopFrames: LOOP_FRAMES,
    loopFps: LOOP_FPS,
    pulseCount: PULSE_COUNT,
    halfWidth: HALF_WIDTH,
    sparkCount: SPARK_COUNT,
    sparkGravity: SPARK_GRAVITY,
    targetDistance: TARGET_DISTANCE,
    hitOffset: HIT_OFFSET,
    hitHeight: HIT_HEIGHT,
  }),
  casterFeet: CASTER_FEET,
  worldGroundBounds: WORLD_GROUND_BOUNDS,
  targetDistanceFor,
  stagedTarget,
  phaseTime,
  phaseOf,
  handAt,
  endPoint,
  pulsesAt,
  sparksAt,
  beamAt,
});