// Sample — pixelfx spawn/poof, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/spawn/poof.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a white pop and an 8-ray flare, a ring of soft round
// smoke balls bursting out between speed lines, a few ragged small puffs flung further out, little stars spinning
// off, a skid of dust along the floor, and the cloud lifting and thinning ball by ball until nothing is left.
// 1.6 s one-shot, target-relative.
//
// Oblique rebuild:
//   * upstream has no `onBody` and no `actorAlpha`, so the stock target keeps being drawn by the host — this
//     sample never emits `replaceActor`. Instead the whole cloud is one actor-relative `relativeOrder: +1` layer on
//     the target, so the smoke really paints over the body (the "despawn replacement cloud" beat reads exactly
//     like the original: the character disappears into a puff of smoke);
//   * the cloud is drawn in design space around a billboard centre 17 design px above the projected feet anchor
//     (upstream `CY = -17`); the floor shadow/light pool and the dust skid are ground-layer world content under the
//     projected foot point, so the effect sits in the oblique scene instead of floating in screen space;
//   * every ball is a closed-form function of (t, seed, ball index): drag + gravity, the floor clamp of the
//     original, swelling `ease.outBack` growth, breathing, and the cartoon "pops out ball by ball" shrink. Speed
//     lines, stars and dust are closed-form too, so seeking straight to 1.2 s matches a linear replay;
//   * the tail: after the cloud is gone the last wisps still lift and thin until the 1.6 s one-shot ends.

import { TAU, clamp, ease, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, ellipseRing, glowPx, linePx, pixel, px, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/spawn/poof.js";

export const id = "poof";
export const name = "卡通烟团消散";
export const referenceEffectId = "pixelfx:spawn/poof";
export const duration = 1.6;
export const loop = false;
export const defaultSeed = 21;
export const description =
  "卡通式消失：白色爆闪与八角星芒、一圈软圆烟球在速度线中炸开、碎星旋转飞出、脚下扬起烟尘；烟团上浮扩散并逐球收缩消失，最后几缕余烟在 1.6s 内散尽。";

export const keyframes = Object.freeze([
  { t: 0.05, label: "白色爆闪" },
  { t: 0.16, label: "烟球炸开/速度线" },
  { t: 0.35, label: "烟团合拢盖住身体" },
  { t: 0.7, label: "烟团上浮扩散" },
  { t: 1.05, label: "逐球收缩" },
  { t: 1.45, label: "余烟散尽" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const CLEAR = duration;
const CENTER_LIFT = 14; // cloud centre above the feet (upstream `CY = -17` on a taller body)
const RING = 11; // fat balls in the first ring

// ---- palette (upstream pixelfx spawn/poof default palette, MIT) ----------------------------------
const C = Object.freeze(["#2a2440", "#5e5878", "#9a94b4", "#cdc8e0", "#f2f0fa", "#ffffff"]);
const S = Object.freeze(["#ffd84a", "#fff3a6", "#ffffff"]);
const WHITE = "#ffffff";
const SMOKE = Object.freeze([C[2], C[3], C[4], C[5]]);

/** ease.inBack (not part of lib/math's `ease`): the cartoon shrink-out. */
const inBack = (u, s = 1.4) => {
  const t = clamp(u);
  return s * t * t * ((s + 1) * t - s);
};
/** ease.outExpo: the speed lines flick out then stretch to a stop. */
const outExpo = (u) => {
  const t = clamp(u);
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
};

// ---- the cloud model (all closed form; built from the seed only) ---------------------------------

/**
 * Build the poof model: balls (ring, extra core puffs, ragged fliers), speed lines, stars and dust.
 * Design space is relative to the cloud centre (x = 0 at the body spine, y = CENTER_LIFT above the feet is -17).
 */
export function buildModel(options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const balls = [];
  // a ring of fat balls round a fat core, thrown out fast and stopped by drag, each swelling as it slows
  for (let i = 0; i < RING; i += 1) {
    const a = (i / RING) * TAU + randRange(seed, i, 3, -0.2, 0.2);
    const sp = randRange(seed, i, 5, 60, 95);
    const r = randRange(seed, i, 7, 5.5, 7.5);
    balls.push({ kind: "ring", x0: Math.cos(a) * 3, y0: Math.sin(a) * 3, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5 - 6, r0: r * 0.5, r1: r, life: randRange(seed, i, 9, 0.75, 1.1), delay: randRange(seed, i, 11, 0, 0.03) });
  }
  for (let i = 0; i < 7; i += 1) {
    const a = rand(seed, i, 13) * TAU;
    const sp = randRange(seed, i, 15, 12, 40);
    balls.push({ kind: "core", x0: Math.cos(a) * 2, y0: Math.sin(a) * 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5 - 8, r0: 4.5, r1: randRange(seed, i, 17, 7, 9.5), life: randRange(seed, i, 19, 0.9, 1.25), delay: randRange(seed, i, 21, 0.02, 0.07) });
  }
  // puffs that cover the legs / the lower body while the cloud forms
  for (let i = 0; i < 4; i += 1) {
    const a = randRange(seed, i + 40, 23, 0.55, 2.6);
    const sp = randRange(seed, i + 40, 25, 16, 34);
    balls.push({ kind: "leg", x0: Math.cos(a) * 3, y0: 8 + Math.sin(a) * 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.4 - 4, r0: 3.6, r1: randRange(seed, i + 40, 27, 4.5, 6.2), life: randRange(seed, i + 40, 29, 0.7, 1.0), delay: randRange(seed, i + 40, 31, 0.03, 0.08) });
  }
  for (let i = 0; i < 7; i += 1) {
    const a = rand(seed, i, 23) * TAU;
    const sp = randRange(seed, i, 25, 120, 190);
    const r = randRange(seed, i, 27, 2.2, 3.6);
    balls.push({ kind: "flier", x0: Math.cos(a) * 4, y0: Math.sin(a) * 4, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.75 - 10, r0: r * 0.6, r1: r, life: randRange(seed, i, 29, 0.32, 0.5), delay: randRange(seed, i, 31, 0.01, 0.04) });
  }
  for (const ball of balls) ball.max = ball.life;

  // speed lines between the balls, flicked out and gone in a few frames (the ones pointing down stop at the floor)
  const lines = [];
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * TAU + randRange(seed, i, 33, -0.12, 0.12) + 0.13;
    const sin = Math.sin(a);
    lines.push({ a, r1: Math.min(randRange(seed, i, 35, 24, 34), sin > 0.1 ? (2 - CENTER_LIFT) / sin : 99), d: randRange(seed, i, 37, 0, 0.04) });
  }
  // little stars spun off the pop (closed form instead of the upstream particle allocator)
  const stars = [];
  for (let i = 0; i < 17; i += 1) {
    const upward = i < 7;
    const a = upward ? randRange(seed, i, 39, -Math.PI, 0.3) : rand(seed, i, 41) * TAU;
    const sp = upward ? randRange(seed, i, 43, 70, 125) : randRange(seed, i, 45, 40, 110);
    stars.push({
      a,
      sp,
      vx: Math.cos(a) * sp,
      vy: upward ? Math.sin(a) * sp - 30 : Math.sin(a) * sp - 20,
      life: upward ? randRange(seed, i, 47, 0.55, 0.95) : randRange(seed, i, 49, 0.3, 0.6),
      delay: randRange(seed, i, 51, 0, 0.1),
      color: upward ? [S[2], S[1], S[1], S[0]][i % 4] : i % 2 ? WHITE : S[1],
      size: upward ? randRange(seed, i, 53, 1.3, 2.4) : 0.6,
    });
  }
  // the feet go too: a skid of dust along the floor
  const dust = [];
  for (let i = 0; i < 6; i += 1) {
    const s = rand(seed, i, 55) < 0.5 ? -1 : 1;
    dust.push({ s, x0: s * randRange(seed, i, 57, 1, 6), vx: s * randRange(seed, i, 59, 25, 70), life: randRange(seed, i, 61, 0.4, 0.7), delay: randRange(seed, i, 63, 0.02, 0.08) });
  }
  return { seed, balls, lines, stars, dust };
}

/** Radius of one ball at its own local age (upstream `radius`): swell, breathe, then shrink to nothing. */
function ballRadius(ball, age) {
  const u = age / ball.max;
  const grow = ball.r0 + (ball.r1 - ball.r0) * ease.outBack(clamp(age / 0.22), 2);
  const breathe = 1 + 0.06 * Math.sin(age * 14 + ball.r1);
  return grow * breathe * (u < 0.62 ? 1 : 1 - inBack((u - 0.62) / 0.38, 1.4));
}

/** Position/radius/alpha of one ball at effect time t, or null while it is not in the air. */
export function ballAt(ball, t) {
  const age = t - ball.delay;
  if (age < 0 || age > ball.max) return null;
  const drag = 7;
  const decay = Math.exp(-drag * age);
  const x = ball.x0 + ball.vx * ((1 - decay) / drag);
  let y = ball.y0 + (ball.vy + 30 / drag) * ((1 - decay) / drag) - (30 / drag) * age;
  const r = ballRadius(ball, age);
  y = Math.min(y, -r * 0.7); // upstream floor clamp: a puff never sinks through the ground under the feet
  const a = Math.min(1, age * 20);
  return { x, y, r, age, alpha: a, u: age / ball.max };
}

/** The live cloud extent at time t ({minX,maxX,minY,maxY,count,meanY}) — telemetry for the spread/rise asserts. */
export function cloudBoundsAt(t, options = {}) {
  const model = buildModel(options);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let count = 0;
  let sumY = 0;
  for (const ball of model.balls) {
    const state = ballAt(ball, t);
    if (!state || state.r < 0.6) continue;
    minX = Math.min(minX, state.x - state.r);
    maxX = Math.max(maxX, state.x + state.r);
    minY = Math.min(minY, state.y - state.r);
    maxY = Math.max(maxY, state.y + state.r);
    sumY += state.y;
    count += 1;
  }
  return count ? { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY, count, meanY: sumY / count } : { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0, count: 0, meanY: 0 };
}

/** Pop ring radius at time t (upstream: -1 while inactive). */
export function ringRadiusAt(t) {
  const k = (t - 0.03) / 0.2;
  if (k <= 0 || k >= 1) return -1;
  return 8 + 18 * ease.outCubic(k);
}

// ---- drawing: the cloud (actor-relative front layer, so it really covers the body) ----------------

function drawBall(ctx, bx, by, localY, state, layer) {
  const r = state.r;
  if (r < 0.6) return;
  const a = state.alpha;
  const lit = state.age < 0.12;
  const hy = (localY - 0 + 6) / 14; // upstream: (b.y - CY + 6) / 14, local y relative to the cloud centre
  const lo = hy > 0.4;
  const hi = hy < -0.3;
  if (layer === "shade") {
    disc(ctx, bx + r * 0.16, by + r * 0.2, r, lit ? C[3] : lo ? C[1] : C[2], 0.8 * a);
  } else if (layer === "body") {
    disc(ctx, bx - r * 0.06, by - r * 0.08, r * 0.86, lit ? C[4] : lo ? C[2] : C[3], 0.88 * a);
  } else if (!lo || lit) {
    disc(ctx, bx - r * 0.28, by - r * 0.34, r * 0.42, lit || hi ? WHITE : C[4], 0.85 * a);
    if (state.age < 0.25) disc(ctx, bx - r * 0.3, by - r * 0.38, r * 0.2, WHITE, 0.9 * a * (1 - state.age / 0.25));
  }
}

function drawCloud(ctx, t, model, centerX, centerY) {
  // the dense base puff that replaces the body (drawn first; the balls pile on top of it as lumps).
  const puffK = smooth(0.02, 0.14, t) * (1 - smooth(0.6, 0.95, t));
  if (puffK > 0.02) {
    const radius = (6 + 6 * smooth(0.02, 0.2, t)) * (1 - 0.45 * smooth(0.62, 0.95, t));
    const cy = 2;
    disc(ctx, centerX + 1, centerY + cy + radius * 0.16, radius, C[1], 0.75 * puffK);
    disc(ctx, centerX - 1, centerY + cy - radius * 0.06, radius * 0.86, C[2], 0.85 * puffK);
    disc(ctx, centerX - radius * 0.24, centerY + cy - radius * 0.28, radius * 0.44, C[3], 0.8 * puffK);
  }
  // the cloud: shade, body, then caps, so neighbouring balls merge into one lumpy cloud
  const live = [];
  for (const ball of model.balls) {
    const state = ballAt(ball, t);
    if (state) live.push({ ball, state });
  }
  for (const layer of ["shade", "body", "cap"]) {
    for (const { ball, state } of live) drawBall(ctx, centerX + state.x, centerY + state.y, state.y, state, layer);
  }
  // the pop: a white ball and an 8-ray flare for a couple of frames, then a ring
  if (t < 0.07) {
    const k = t / 0.07;
    disc(ctx, centerX, centerY, 9 + 3 * k, C[4], 1);
    disc(ctx, centerX, centerY, 7 + 3 * k, WHITE, 1);
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * TAU;
      const len = 20 * (1 - k * 0.5);
      linePx(ctx, centerX, centerY, centerX + Math.cos(a) * len, centerY + Math.sin(a) * len, WHITE, (1 - k) * (i % 2 ? 0.7 : 1));
    }
  }
  const ringRadius = ringRadiusAt(t);
  if (ringRadius > 0) {
    const k = (t - 0.03) / 0.2;
    ellipseRing(ctx, centerX, centerY, ringRadius, ringRadius * 0.72, k < 0.3 ? WHITE : C[4], 1.05 - k);
  }
  // speed lines between the balls (the ones pointing down stop at the floor)
  for (const line of model.lines) {
    const u = (t - line.d) / 0.2;
    if (u <= 0 || u >= 1) continue;
    const head = 8 + (line.r1 - 8) * outExpo(clamp(u / 0.6));
    const tail = 8 + (line.r1 - 8) * ease.inCubic(u);
    const ca = Math.cos(line.a);
    const sa = Math.sin(line.a);
    const x0 = centerX + ca * tail;
    const y0 = centerY + sa * tail;
    const x1 = centerX + ca * head;
    const y1 = centerY + sa * head;
    linePx(ctx, x0, y0, x1, y1, C[4], 0.55);
    px(ctx, x1, y1, WHITE, 0.9);
  }
  // stars spinning off the pop
  for (const star of model.stars) {
    const age = t - star.delay;
    if (age < 0 || age > star.life) continue;
    const u = age / star.life;
    const x = centerX + Math.cos(star.a) * 5 + star.vx * age;
    const y = centerY + Math.sin(star.a) * 5 + star.vy * age - 26 * age + 60 * age * age;
    const size = Math.max(0, Math.round(star.size * (1 - u)));
    style(ctx, star.color, 1 - u);
    if (size >= 1) {
      ctx.fillRect(Math.round(x) - size, Math.round(y), 1, 1);
      ctx.fillRect(Math.round(x) + size, Math.round(y), 1, 1);
      ctx.fillRect(Math.round(x), Math.round(y) - size, 1, 1);
      ctx.fillRect(Math.round(x), Math.round(y) + size, 1, 1);
    }
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  // the tail: the last wisps lift and thin out until the one-shot ends
  if (t > 1.0) {
    for (let i = 0; i < 8; i += 1) {
      const delay = 1.0 + rand(model.seed, i, 71) * 0.22;
      const life = randRange(model.seed, i, 73, 0.28, 0.42);
      const age = t - delay;
      if (age < 0 || age > life) continue;
      const u = age / life;
      const x = centerX + randRange(model.seed, i, 75, -9, 9) + Math.sin(age * 5 + i) * 2;
      const y = centerY - 6 - age * 34;
      px(ctx, x, y, i % 3 ? C[2] : C[3], Math.max(0.2, 0.6 * (1 - u)));
      if (i % 2 === 0) px(ctx, x + 1, y + 1, C[2], Math.max(0.15, 0.4 * (1 - u)));
    }
  }
}

// ---- drawing: floor (shadow, light pool, dust skid) ----------------------------------------------

function drawFloor(ctx, project, t, model, feetWorld) {
  const foot = project({ x: feetWorld.x, y: feetWorld.y, z: 0 });
  // a soft shadow where the body stood, and the light of the pop on the floor
  const s = 1 - smooth(0.1, 0.9, t);
  if (s > 0.02) glowPx(ctx, foot.x, foot.y - 1, 24, C[4], 0.22 * s);
  px(ctx, foot.x - 4, foot.y, C[1], 0.35 * s);
  px(ctx, foot.x + 4, foot.y, C[1], 0.35 * s);
  px(ctx, foot.x - 3, foot.y + 1, C[1], 0.3 * s);
  px(ctx, foot.x + 3, foot.y + 1, C[1], 0.3 * s);
  // the feet go too: a skid of dust along the floor
  for (const mote of model.dust) {
    const age = t - mote.delay;
    if (age < 0 || age > mote.life) continue;
    const u = age / mote.life;
    const x = foot.x + mote.x0 + mote.vx * age;
    const y = foot.y - 1 - age * 6;
    px(ctx, x, y, C[2], 0.55 * (1 - u));
    px(ctx, x - mote.s, y, C[1], 0.4 * (1 - u));
  }
}

// ---- target anchors ------------------------------------------------------------------------------

export function resolveWorlds(options = {}) {
  const fallbackFeet = { x: 82, y: -30, z: 0 };
  const feet = anchorOf(options.resolveAnchor, "target", "feet", 0.5, fallbackFeet);
  return { feet };
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet } = resolveWorlds(options);
  const model = buildModel({ seed });
  const items = [];

  // ---- ground layer: the shadow/light pool and the dust skid under the projected feet --------------
  items.push({
    id: "poof-floor",
    layer: "ground",
    groundPoint: { x: feet.x, y: feet.y },
    draw(ctx, project) {
      drawFloor(ctx, project, time, model, feet);
    },
  });

  // ---- the cloud: one actor-relative +1 layer so the smoke really covers the target sprite ----------
  items.push({
    id: "poof-cloud",
    layer: "world",
    actor: "target",
    relativeOrder: 1,
    draw(ctx, project) {
      const center = project({ x: feet.x, y: feet.y, z: 0 });
      drawCloud(ctx, time, model, center.x, center.y - CENTER_LIFT);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx spawn/poof, MIT) for the horizontal reference canvas. */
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

// ---- test/telemetry hooks (not part of the sample interface) -------------------------------------

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    centerLift: CENTER_LIFT,
    ring: RING,
    popEnd: 0.07,
    ringEnd: 0.23,
    clear: CLEAR,
  }),
  buildModel,
  ballAt,
  cloudBoundsAt,
  ringRadiusAt,
  smokePalette: SMOKE,
  resolveWorlds,
  /** How many balls are live at t (the cloud really exists). */
  ballCountAt(t, options = {}) {
    const model = buildModel(options);
    return model.balls.reduce((count, ball) => count + (ballAt(ball, t) ? 1 : 0), 0);
  },
  /** Count of live speed lines / stars / dust at t (phase telemetry). */
  particleCountsAt(t, options = {}) {
    const model = buildModel(options);
    let lines = 0;
    for (const line of model.lines) {
      const u = (t - line.d) / 0.2;
      if (u > 0 && u < 1) lines += 1;
    }
    let stars = 0;
    for (const star of model.stars) {
      const age = t - star.delay;
      if (age >= 0 && age <= star.life) stars += 1;
    }
    let dust = 0;
    for (const mote of model.dust) {
      const age = t - mote.delay;
      if (age >= 0 && age <= mote.life) dust += 1;
    }
    return { lines, stars, dust };
  },
});