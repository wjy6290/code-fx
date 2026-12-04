// Sample — pixelfx critters/snake, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/critters/snake.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: the snake slithers along the floor with its head
// raised; humps rise and roll back down its patterned body to the tail; dust puffs where the body touches back
// down; its forked tongue flicks out (two bursts of three per loop). 2.4 s loop.
//
// Oblique rebuild:
//   * the snake follows a *closed world ground path* (an ellipse on the floor plane) once per loop. Its body is
//     a chain of world points sampled at phase offsets behind the head: because the path closes, the chain is
//     continuous across the loop seam and the hump wave (2 humps / loop, integer) rides the body without any
//     state. Every body point is exactly `pathAt(headPhase - u / pathLength)`, body z stays tiny (humps <= 3.2,
//     neck rise) and the head is raised to z ~ 6.2-7.8;
//   * all contact shadows and the touch-down dust live on the ground plane: the dust particles are born exactly
//     where a hump's wave crosses the floor (closed-form birth phase), so their birth points lie on the path and
//     their projected Y is a real ground projection;
//   * the forked tongue is drawn at the head in the projected direction of the path tangent;
//   * the loop phase is quantized on an exact millisecond grid, so `frameAt(t)` is strictly periodic and
//     jump-safe.

import { TAU, clamp, ease, rand, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, linePx, projectWorld, px } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/critters/snake.js";

export const id = "snake";
export const name = "抬头游蛇";
export const referenceEffectId = "pixelfx:critters/snake";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 1;
export const description =
  "蛇沿世界地面闭合椭圆路径贴地滑行：头抬起（z≈6-8）、体节是路径历史相位的世界点串（封闭连续、体节 z≤4），两处隆起每循环整数次向尾部滚落；触地扬尘从隆起压回地面的真实世界点扬起，分叉舌按上游相位函数每循环两次爆发，2.4s 严格闭环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "抬头滑行 / 第一次吐舌爆发" },
  { t: 0.7, label: "体节隆起" },
  { t: 1.2, label: "隆起滚向尾部" },
  { t: 1.6, label: "第二次吐舌爆发" },
  { t: 2.0, label: "触地扬尘" },
  { t: 2.3, label: "路径即将闭合回起点" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const DURATION = 2.4;
const LOOP_MS = Math.round(DURATION * 1000);

// closed ground path: one full ellipse lap per loop (the body samples past phases behind the head)
const PATH = Object.freeze({ cx: 56, cy: 76, ax: 48, ay: 21 });
const PATH_LEN = 225.15; // Ramanujan ellipse circumference, used to map world arc offsets to phase
const HEAD_Z = 7; // head height above the floor
const BOB = 0.8; // head bob amplitude
const HUMP_AMP = 3.2; // body hump height (world units; "体节 z 很小")
const NECK_MAX = 6.5; // the neck rises towards the head
const SEGMENTS = 22;
const ARC_STEP = 3.1; // world arc distance between body samples
const BODY_LEN = SEGMENTS * ARC_STEP;
const K = TAU / 28; // one hump per 28 world units along the body
const W = (TAU * 2) / DURATION; // exactly two humps roll past per loop
const DUST_N = 16;

const SNAKE = Object.freeze(["#081410", "#123a1e", "#1d5e2a", "#2f8a36", "#5cb848", "#a8e070", "#e8ffc0"]);
const BELLY = Object.freeze(["#4a3a14", "#b08a34", "#f0d878"]);
const TONGUE_COLOR = "#e8304a";
const DUST = Object.freeze(["#8a7f92", "#6a6074", "#9a90a4"]);

const wrapTime = (value, period) => ((value % period) + period) % period;

/** Loop-local time: wraps into [0, duration) and snaps to the exact 1 kHz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const q = Math.round(raw * 1000);
  return (((q % LOOP_MS) + LOOP_MS) % LOOP_MS) / 1000;
}

// ---- the closed ground path -----------------------------------------------------------------------
/** Closed world ground path: phase 0..1 walks the ellipse once; pathAt(0) === pathAt(1). */
export function pathAt(phase) {
  const a = wrapTime(Number.isFinite(phase) ? phase : 0, 1) * TAU;
  return { x: PATH.cx + PATH.ax * Math.cos(a), y: PATH.cy + PATH.ay * Math.sin(a), z: 0 };
}

/** Unit ground tangent of the path at phase (direction the snake travels). */
export function tangentAt(phase) {
  const a = wrapTime(Number.isFinite(phase) ? phase : 0, 1) * TAU;
  const x = -PATH.ax * Math.sin(a) * TAU;
  const y = PATH.ay * Math.cos(a) * TAU;
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
}

// ---- body height: humps roll backwards + the neck rise -------------------------------------------
/** Body centre height u world units behind the head: 2 humps / loop rolling towards the tail + neck rise. */
export function liftAt(u, clock) {
  const wave = Math.pow(Math.max(0, Math.sin(K * u - W * clock)), 0.85);
  const env = smooth(8, 18, u) * (1 - smooth(BODY_LEN - 14, BODY_LEN - 2, u));
  const neck = u < 14 ? NECK_MAX * Math.pow(1 - u / 14, 2.2) : 0;
  return { z: HUMP_AMP * wave * env + neck, wave, env, neck };
}

/** Body radius (design px) u units behind the head — a thick neck tapering into a fine tail. */
export const radiusAt = (u) => (u < 6 ? 3.3 : 3.4 + (0.6 - 3.4) * Math.pow((u - 6) / (BODY_LEN - 6), 1.3));

/** The two (or three) hump crests currently on the body, as [(wave number m, body arc u)]; they roll to tail. */
export function humpCrestsAt(clock) {
  const list = [];
  for (let m = -4; m <= 5; m += 1) {
    const u = (Math.PI / 2 + W * clock + m * TAU) / K;
    if (u >= 10 && u <= BODY_LEN - 6) list.push({ m, u });
  }
  return list;
}

/** Tongue flick (upstream): two bursts of three flicks per loop; returns 0..1 extension. */
export function tongueAt(clock) {
  for (const t0 of [0.3, 1.5]) {
    const k = (clock - t0) / 0.5;
    if (k >= 0 && k < 1) return Math.pow(Math.max(0, Math.sin(k * Math.PI * 3)), 0.6);
  }
  return 0;
}

// ---- body chain -----------------------------------------------------------------------------------
/** Body world points: segment i sits ARC_STEP * i world units behind the head, on the path. */
export function segmentsAt(clock) {
  const headPhase = clock / DURATION;
  const segments = [];
  for (let i = 1; i <= SEGMENTS; i += 1) {
    const u = i * ARC_STEP;
    const phase = headPhase - u / PATH_LEN;
    const ground = pathAt(phase);
    segments.push({
      i,
      u,
      phase: wrapTime(phase, 1),
      x: ground.x,
      y: ground.y,
      z: liftAt(u, clock).z,
      radius: radiusAt(u),
    });
  }
  return segments;
}

/** Complete snake state at loop-local time (single source of truth for draw code and tests). */
export function snakeAtClock(clock, seed = defaultSeed) {
  const phase = clock / DURATION;
  const headGround = pathAt(phase);
  const headZ = HEAD_Z + BOB * Math.sin(W * clock);
  const segments = segmentsAt(clock);
  return {
    clock,
    phase,
    head: { x: headGround.x, y: headGround.y, z: headZ },
    headGround,
    headZ,
    tangent: tangentAt(phase),
    segments,
    bodyLength: BODY_LEN,
    pathLength: PATH_LEN,
    tongue: tongueAt(clock),
    dust: dustAtClock(clock, seed),
  };
}

// ---- dust: born where a hump presses back onto the floor ------------------------------------------
/** Touch-down dust: birth time and birth phase are closed-form, so every puff starts on the path at z = 0. */
export function dustAtClock(clock, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let i = 0; i < DUST_N; i += 1) {
    const t0 = (i / DUST_N) * DURATION;
    // the hump wave crosses the floor (sin = 0, going up) at this arc offset behind the head
    const u = (Math.PI + W * t0) / K;
    if (u < 10 || u > BODY_LEN - 6) continue;
    const birthPhase = wrapTime(t0 / DURATION - u / PATH_LEN, 1);
    const life = 0.6 + 0.5 * rand(S, i, 1);
    const age = wrapTime(clock - t0, DURATION);
    if (age >= life) continue;
    const u0 = age / life;
    const birth = pathAt(birthPhase);
    // drift away from the path (outwards from the ellipse centre) plus a little scatter
    const outX = birth.x - PATH.cx;
    const outY = birth.y - PATH.cy;
    const outLen = Math.hypot(outX, outY) || 1;
    const ang = rand(S, i, 2) * TAU;
    const drift = (5 + 10 * rand(S, i, 3)) * ease.outCubic(u0);
    list.push({
      i,
      age,
      life,
      u: u0,
      bornAt: t0,
      birthPhase,
      birth: { x: birth.x, y: birth.y, z: 0 },
      x: birth.x + (outX / outLen) * drift * 0.8 + Math.cos(ang) * drift * 0.5,
      y: birth.y + (outY / outLen) * drift * 0.8 + Math.sin(ang) * drift * 0.5,
      z: 0.6 + (2 + 5 * rand(S, i, 4)) * age,
      size: 1.8 + 1.8 * rand(S, i, 5),
      color: rand(S, i, 6) > 0.6 ? DUST[2] : rand(S, i, 7) > 0.5 ? DUST[1] : DUST[0],
      alpha: 0.55 * Math.sin(Math.PI * u0),
    });
  }
  return list;
}

// ---- drawing: ground shadows ---------------------------------------------------------------------
function drawShadows(ctx, project, state) {
  for (const s of state.segments) {
    if (s.i % 2 !== 0) continue;
    const p = projectWorld(project, { x: s.x, y: s.y, z: 0 });
    const rx = 2.2 + s.radius * 0.4;
    const alpha = 0.5 * (1 - clamp(s.z / 10)) + 0.1;
    ellipseFill(ctx, p.x, p.y, rx, 1.2, "#081410", alpha);
  }
  const hp = projectWorld(project, { x: state.head.x, y: state.head.y, z: 0 });
  ellipseFill(ctx, hp.x, hp.y, 4.6, 1.5, "#081410", 0.4);
  glowPx(ctx, hp.x, hp.y, 6, "#081410", 0.12);
}

// ---- drawing: the body + raised head -------------------------------------------------------------
function drawBody(ctx, project, state) {
  const segs = state.segments;
  // 1. dark rim pass (so overlapping body discs keep a hard 1 px outline)
  for (const s of segs) {
    const p = projectWorld(project, s);
    disc(ctx, p.x, p.y, Math.round(s.radius) + 1, SNAKE[0]);
  }
  // 2. body pass: shaded tube lit from above, gold belly underneath, dark diamonds along the back
  let prev = null;
  for (let k = 0; k < segs.length; k += 1) {
    const s = segs[k];
    const p = projectWorld(project, s);
    const rr = Math.max(1, Math.round(s.radius));
    // thin connector so the tapering tail stays a continuous line
    if (prev) linePx(ctx, prev.x, prev.y, p.x, p.y, SNAKE[2]);
    disc(ctx, p.x, p.y, rr, SNAKE[2]);
    if (rr > 1) disc(ctx, p.x, p.y - 0.5, rr - 1, SNAKE[3]);
    if (rr > 2) disc(ctx, p.x - 0.5, p.y - 1.2, rr - 2, SNAKE[4]);
    // back highlight along the top of the tube
    px(ctx, p.x - Math.round(rr * 0.5), p.y - rr, SNAKE[5]);
    if (s.u > 12) px(ctx, p.x + Math.round(rr * 0.4), p.y - rr, SNAKE[5]);
    // belly catches the floor bounce
    px(ctx, p.x, p.y + rr, BELLY[1], 0.8);
    // dark diamonds marching down the patterned back
    if (k % 3 === 0 && s.u > 6) {
      px(ctx, p.x, p.y, SNAKE[1]);
      px(ctx, p.x + 1, p.y, SNAKE[1]);
      px(ctx, p.x, p.y - 1, SNAKE[2]);
    }
    prev = p;
  }
  drawHead(ctx, project, state);
}

function drawHead(ctx, project, state) {
  const h = state.head;
  const hp = projectWorld(project, h);
  // projected direction of the path tangent (z is equal, so this is the real on-screen heading)
  const ahead = projectWorld(project, { x: h.x + state.tangent.x * 3, y: h.y + state.tangent.y * 3, z: h.z });
  const dx = ahead.x - hp.x;
  const dy = ahead.y - hp.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const hx = Math.round(hp.x);
  const hy = Math.round(hp.y);
  const sx = hx + ux * 2.6;
  const sy = hy + uy * 2.6;
  // blunt wedge raised off the floor, lit on top
  disc(ctx, hx, hy, 4.6, SNAKE[0]);
  disc(ctx, hx, hy, 4, SNAKE[3]);
  disc(ctx, sx, sy, 3.2, SNAKE[0]);
  disc(ctx, sx, sy, 2.6, SNAKE[4]);
  px(ctx, hx - nx * 1.5, hy - ny * 1.5 - 3, SNAKE[5]);
  // gold underside of the jaw
  px(ctx, hx + nx * 1.6, hy + ny * 1.6 + 2, BELLY[1]);
  // eye with a slit pupil + a glint
  const ex = hx + ux * 0.6 - nx * 1.9;
  const ey = hy + uy * 0.6 - ny * 1.9;
  px(ctx, ex, ey, SNAKE[0]);
  px(ctx, ex + 1, ey, SNAKE[0]);
  px(ctx, ex, ey + 1, BELLY[2]);
  px(ctx, ex - 1, ey - 1, SNAKE[6]);
  // nostril + mouth line
  px(ctx, sx + ux * 1.6 - nx * 0.6, sy + uy * 1.6 - ny * 0.6, SNAKE[1]);
  px(ctx, sx + ux * 0.5 + nx * 1.6, sy + uy * 0.5 + ny * 1.6, SNAKE[1]);
  // forked tongue: darts out along the heading, flicks, split into two tips
  const e = state.tongue;
  if (e > 0.05) {
    const L = 7 * e;
    const wig = Math.sin(state.clock * 60) * 0.6 * e;
    const baseX = sx + ux * 2.2;
    const baseY = sy + uy * 2.2;
    const tipX = baseX + ux * L + nx * wig;
    const tipY = baseY + uy * L + ny * wig;
    linePx(ctx, baseX, baseY, tipX, tipY, TONGUE_COLOR);
    if (L > 3) {
      px(ctx, tipX + ux * 1 + nx * 1.2, tipY + uy * 1 + ny * 1.2, TONGUE_COLOR);
      px(ctx, tipX + ux * 1 - nx * 1.2, tipY + uy * 1 - ny * 1.2, TONGUE_COLOR);
    }
  }
  glowPx(ctx, hx + ux * 1.2 - nx * 1.4, hy + uy * 1.2 - ny * 1.4, 4, BELLY[2], 0.3);
}

// ---- drawing: touch-down dust --------------------------------------------------------------------
function drawDust(ctx, project, state) {
  for (const d of state.dust) {
    if (d.alpha <= 0.02) continue;
    const p = projectWorld(project, d);
    const r = Math.max(1, d.size * (0.7 + 0.4 * d.u));
    glowPx(ctx, p.x, p.y, r * 1.5, d.color, d.alpha * 0.45);
    px(ctx, p.x, p.y, d.color, d.alpha);
    px(ctx, p.x - 1, p.y - 1, d.color, d.alpha * 0.6);
  }
}

// ---- sample contract -----------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const clock = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const state = snakeAtClock(clock, seed);
  const groundPoint = { x: state.head.x, y: state.head.y };
  return [
    {
      // contact shadows for the whole body + head, all on the world ground plane
      id: "snake-shadows",
      layer: "ground",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        drawShadows(ctx, project, state);
      },
    },
    {
      // the body itself: a chain of world points on the closed path (body z small, head raised)
      id: "snake-body",
      layer: "world",
      groundPoint: { ...groundPoint },
      headWorld: { ...state.head },
      bodyLength: state.bodyLength,
      draw(ctx, project) {
        drawBody(ctx, project, state);
      },
    },
    {
      // touch-down dust above real ground contact points
      id: "snake-dust",
      layer: "world",
      groundPoint: { ...groundPoint },
      dustCount: state.dust.length,
      draw(ctx, project) {
        drawDust(ctx, project, state);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx snake, MIT) for the horizontal reference canvas. */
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
    loopMs: LOOP_MS,
    path: PATH,
    pathLength: PATH_LEN,
    headZ: HEAD_Z,
    bob: BOB,
    humpAmp: HUMP_AMP,
    neckMax: NECK_MAX,
    segments: SEGMENTS,
    arcStep: ARC_STEP,
    bodyLength: BODY_LEN,
    wavesPerLoop: 2,
    humpWaveLength: TAU / K,
    dustCount: DUST_N,
  }),
  phaseTime,
  pathAt,
  tangentAt,
  liftAt,
  radiusAt,
  humpCrestsAt: (t) => humpCrestsAt(phaseTime(t)),
  tongueAt: (t) => tongueAt(phaseTime(t)),
  segmentsAt: (t) => segmentsAt(phaseTime(t)),
  snakeAt: (t, seed = defaultSeed) => snakeAtClock(phaseTime(t), seed),
  dustAt: (t, seed = defaultSeed) => dustAtClock(phaseTime(t), seed),
});