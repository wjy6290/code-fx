// Sample — pixelfx critters/bat, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/critters/bat.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a bat flaps in four snappy wing frames along a
// figure-eight, its body lifting on each downbeat, moonlight on its wing bones, red eyes glowing and glinting,
// a fading eye streak behind it and moonlit dust in the night air. 2.4 s loop.
//
// Oblique rebuild:
//   * the figure-eight is a *ground-plane* Lissajous path (x = sin(a), y = sin(2a)) flown in world space; the bat
//     keeps a real flight height z with a height bob, and the sprite is projected through the host camera, so it
//     reads as flying above the oblique floor and its distance from the camera changes along the path;
//   * the ground shadow is a separate `ground` item anchored exactly at the bat's current projected ground position
//     (z = 0) every frame, and it shrinks/fades as the bat climbs — the near/far depth slot of the body and of its
//     shadow always use the same world (x, y), and the body is always one real height above its shadow;
//   * the sprite stays upright in design-canvas space (screen-facing, like the original); wings are drawn as a
//     fan of membrane rays from the wrist + finger bones per wing frame, so the four flap states read clearly;
//   * the loop phase is quantized on an exact 120 Hz grid, so `frameAt(t)` is strictly periodic and jump-safe.
//
// The bat is ambient: it is not attached to an actor and needs no anchor queries, only the world projection.

import { TAU, clamp, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { ellipseFill, glowPx, linePx, projectWorld, px, sparkle, style } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/critters/bat.js";

export const id = "bat";
export const name = "夜巡蝙蝠";
export const referenceEffectId = "pixelfx:critters/bat";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 1;
export const description =
  "蝙蝠沿世界坐标 8 字航线飞行：四帧明快的扇翅（身体随下拍抬升）+ 高度上下浮动，翼骨带月光、红眼拖出残光、夜尘飘浮；地面影子每帧钉在当前投影地面点上并随高度缩小；2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.1, label: "振翅起飞（翼上抬）" },
  { t: 0.6, label: "8 字第一瓣 / 下拍抬身" },
  { t: 1.2, label: "越过航线中心" },
  { t: 1.8, label: "8 字第二瓣 / 影子缩小" },
  { t: 2.3, label: "回到循环起点" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const DURATION = 2.4;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS);
const FLAPS = 6; // wing beats per loop (upstream)

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

// ---- flight path ----------------------------------------------------------------------------------
const ORBIT = Object.freeze({ cx: -18, cy: 18, ax: 42, ay: 22 }); // world figure-eight
const HOVER_Z = 34; // world units above the floor
const BOB = 4.5; // height bob amplitude

// the four wing frames for the right wing (upstream: arm angle/length, three fingers, the lift on the downbeat)
const FRAMES = Object.freeze([
  { arm: -58, al: 8, f: [-112, -76, -38], fl: [9, 11, 9], lift: 1 },
  { arm: -18, al: 9, f: [-40, -12, 16], fl: [10, 11, 9], lift: 0 },
  { arm: 28, al: 8, f: [50, 72, 94], fl: [9, 10, 8], lift: -2 },
  { arm: -42, al: 6, f: [-66, -38, -10], fl: [7, 8, 6], lift: -1 },
]);
const rad = (deg) => (deg * Math.PI) / 180;

const BAT = Object.freeze(["#0c0912", "#1f1629", "#382645", "#5b3f66", "#866089", "#b88fb0", "#e8cfe0"]);
const EYES = Object.freeze(["#8a1020", "#ff3b30", "#ffb04a", "#fff0c0"]);

/** Ground path point at loop phase 0..1 (figure-eight: x = sin a, y = sin 2a). */
export function pathAt(phase) {
  const a = phase * TAU;
  return {
    x: ORBIT.cx + ORBIT.ax * Math.sin(a),
    y: ORBIT.cy + ORBIT.ay * Math.sin(2 * a),
    a,
  };
}

/** Wing frame index at loop phase (6 beats * 4 frames = 24 sprite frames per loop). */
export function flapFrameAt(phase) {
  return Math.floor(clamp(phase, 0, 0.999999) * FLAPS * 4) % 4;
}

/** Complete bat state at effect-local time t (the single source of truth for the sample and the tests). */
export function batAt(t) {
  const clock = phaseTime(t);
  const phase = clock / DURATION; // 0..1 loop fraction
  const path = pathAt(phase);
  const flapFrame = flapFrameAt(phase);
  const frame = FRAMES[flapFrame];
  const z = HOVER_Z + frame.lift * 1.5 + BOB * Math.sin(2 * path.a + 0.7);
  return {
    clock,
    phase,
    a: path.a,
    x: path.x,
    y: path.y,
    z,
    ground: { x: path.x, y: path.y },
    shadowGround: { x: path.x, y: path.y },
    bodyWorld: { x: path.x, y: path.y, z },
    flapFrame,
    flapUp: flapFrame === 0 || flapFrame === 3,
    lift: frame.lift,
    frame,
  };
}

// ---- drawing: the sprite --------------------------------------------------------------------------
function wingOutline(frame, s) {
  const sh = [s * 2.5, -2];
  const arm = rad(frame.arm);
  const wr = [sh[0] + s * Math.cos(arm) * frame.al, sh[1] + Math.sin(arm) * frame.al];
  const tips = frame.f.map((deg, i) => [wr[0] + s * Math.cos(rad(deg)) * frame.fl[i], wr[1] + Math.sin(rad(deg)) * frame.fl[i]]);
  return { sh, wr, tips, hip: [s * 2, 3.5] };
}

/** Scanline fill of a small screen-space polygon into whole design pixels (solid wing membrane). */
function fillPolygonPx(ctx, points, color) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minY = Math.min(minY, point[1]);
    maxY = Math.max(maxY, point[1]);
  }
  style(ctx, color, 1);
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y += 1) {
    const cy = y + 0.5;
    const xs = [];
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      if ((a[1] <= cy && b[1] > cy) || (b[1] <= cy && a[1] > cy)) {
        const t = (cy - a[1]) / (b[1] - a[1]);
        xs.push(a[0] + (b[0] - a[0]) * t);
      }
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const xa = Math.round(xs[i]);
      const xb = Math.round(xs[i + 1]);
      if (xb < xa) continue;
      ctx.fillRect(xa, y, xb - xa + 1, 1);
    }
  }
}

/** One wing: a solid membrane polygon (upstream wingPts), then the lit bones and fingers on top. */
function drawWing(ctx, ox, oy, frame, s) {
  const { sh, wr, tips, hip } = wingOutline(frame, s);
  const pull = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const poly = [sh, wr, tips[0], pull(tips[0], tips[1], 0.22), tips[1], pull(tips[1], tips[2], 0.22), tips[2], pull(tips[2], hip, 0.38), hip];
  const screen = poly.map((point) => [ox + point[0], oy + point[1]]);
  fillPolygonPx(ctx, screen, BAT[2]);
  // darker membrane panels near the body / below the fingers
  const inner = [sh, pull(sh, tips[0], 0.55), pull(wr, tips[1], 0.55), pull(wr, tips[2], 0.42), pull(hip, tips[2], 0.5)].map((point) => [ox + point[0], oy + point[1]]);
  fillPolygonPx(ctx, inner, BAT[1]);
  // moonlight on the leading edge and the finger bones
  linePx(ctx, ox + sh[0], oy + sh[1], ox + wr[0], oy + wr[1], BAT[4]);
  for (const tip of tips) linePx(ctx, ox + wr[0], oy + wr[1], ox + tip[0], oy + tip[1], BAT[3]);
  linePx(ctx, ox + wr[0], oy + wr[1], ox + tips[0][0], oy + tips[0][1], BAT[5]);
  px(ctx, ox + wr[0], oy + wr[1] - 1, BAT[5]);
}

/** The bat itself, upright in design-canvas space, at screen position (X, Y). */
function drawBat(ctx, project, X, Y, state, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const frame = state.frame;
  // moonlit dust drifting in the night air around the flight path
  for (let i = 0; i < 9; i += 1) {
    const t0 = (i / 9) * DURATION;
    const age = ((((state.clock - t0) % DURATION) + DURATION) % DURATION);
    const tw = Math.sin(age * 2.6 + rand(S, i, 1) * 6);
    const a = Math.min(1, age * 2, (1.2 - age) * 2);
    if (a <= 0.02) continue;
    const dx = randRange(S, i, 2, -46, 46) + Math.sin(age * 1.1 + rand(S, i, 3) * 6) * 3;
    const dy = randRange(S, i, 4, -32, 26) + age * randRange(S, i, 5, -2, 3);
    const alpha = a * (0.28 + 0.4 * tw);
    style(ctx, tw > 0.7 ? BAT[6] : BAT[5], clamp(alpha, 0, 1));
    px(ctx, X + dx, Y + dy);
    if (tw > 0.5) glowPx(ctx, X + dx, Y + dy, 3, BAT[5], 0.16 * a);
  }
  // the glowing eyes leave a fading streak of red light along the flight path
  for (let k = 2; k <= 12; k += 1) {
    const from = pathAt(((((state.phase - (k - 1) * 0.009) % 1) + 1) % 1));
    const to = pathAt(((((state.phase - k * 0.009) % 1) + 1) % 1));
    const u = 1 - k / 13;
    for (const ex of [-1.5, 1.5]) {
      const a = projectWorld(project, { x: from.x, y: from.y, z: state.z - 0.5 });
      const b = projectWorld(project, { x: to.x, y: to.y, z: state.z - 0.5 });
      linePx(ctx, a.x + ex, a.y, b.x + ex, b.y, EYES[0], 0.45 * u);
    }
    if (k % 3 === 0) {
      const p = projectWorld(project, { x: to.x, y: to.y, z: state.z - 0.5 });
      glowPx(ctx, p.x, p.y, 1.8, EYES[1], 0.1 * u);
    }
  }
  // wings first, body on top
  for (const s of [-1, 1]) drawWing(ctx, X, Y, frame, s);
  // the body: fur lit top-left, big ears with pink insides
  ellipseFill(ctx, X, Y, 4.6, 5.6, BAT[0], 1);
  ellipseFill(ctx, X, Y, 3.8, 4.8, BAT[2], 1);
  for (const s of [-1, 1]) {
    linePx(ctx, X + s * 1.0, Y - 4, X + s * 3.4, Y - 9, BAT[3]);
    linePx(ctx, X + s * 2.4, Y - 4, X + s * 3.7, Y - 8.4, BAT[3]);
    linePx(ctx, X + s * 3.5, Y - 6.4, X + s * 3.8, Y - 8.8, BAT[4]);
    px(ctx, X + s * 3.0, Y - 7, BAT[5], 0.8);
  }
  // lit top-left and a paler belly
  px(ctx, X - 2, Y - 3, BAT[4]);
  px(ctx, X - 1, Y - 4, BAT[5]);
  px(ctx, X - 2, Y - 2, BAT[4]);
  px(ctx, X + 1, Y + 2, BAT[4]);
  px(ctx, X - 1, Y + 3, BAT[3]);
  // eyes, snout, two fangs, tucked feet
  for (const ex of [-2, 1]) {
    px(ctx, X + ex, Y - 1, EYES[1]);
    glowPx(ctx, X + ex, Y - 1, 2.5, EYES[1], 0.4);
  }
  px(ctx, X - 1, Y, BAT[0]);
  px(ctx, X, Y, BAT[0]);
  px(ctx, X - 1, Y + 1, BAT[6]);
  px(ctx, X, Y + 1, BAT[6]);
  px(ctx, X - 2, Y + 5, BAT[3]);
  px(ctx, X + 1, Y + 5, BAT[3]);
  // moonlight catches the top of the head, and the eyes glow / glint
  glowPx(ctx, X - 3, Y - 6, 10, BAT[5], 0.12);
  for (const ex of [-2, 1]) {
    glowPx(ctx, X + ex, Y - 1, 5, EYES[1], 0.4);
    glowPx(ctx, X + ex, Y - 1, 2, EYES[2], 0.45);
  }
  glowPx(ctx, X, Y, 15, EYES[0], 0.16);
  for (const g0 of [0.3, 1.5]) {
    const k = ((((state.clock - g0) % DURATION) + DURATION) % DURATION) / 0.24;
    if (k < 1) sparkle(ctx, X - 2, Y - 1, 1 + 2.5 * Math.sin(Math.PI * k), EYES[3], EYES[2], 0.4 * Math.sin(Math.PI * k));
  }
}

// ---- drawing: the ground shadow -------------------------------------------------------------------
function drawShadow(ctx, project, state) {
  const ground = projectWorld(project, { x: state.ground.x, y: state.ground.y, z: 0 });
  // the higher the bat, the smaller and softer its shadow
  const h = clamp((state.z - (HOVER_Z - BOB - 3)) / (2 * BOB + 6));
  const rx = 10 - 2.5 * h;
  const ry = rx * 0.45;
  ellipseFill(ctx, ground.x, ground.y, rx, ry, "#0a0912", 0.55 - 0.18 * h);
  ellipseFill(ctx, ground.x, ground.y, rx * 0.62, ry * 0.62, "#05040a", 0.4 - 0.12 * h);
  // a red reflection on the floor from the glowing eyes, directly under the bat
  glowPx(ctx, ground.x, ground.y, 7, EYES[0], 0.1);
}

// ---- sample contract -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const state = batAt(phase);
  const groundPoint = { x: state.x, y: state.y };
  return [
    {
      // the shadow lives on the ground layer and is pinned to the current projected ground position
      id: "bat-shadow",
      layer: "ground",
      groundPoint: { ...groundPoint },
      groundWorld: { x: state.x, y: state.y, z: 0 },
      height: state.z,
      draw(ctx, project) {
        drawShadow(ctx, project, state);
      },
    },
    {
      // the body is a normal world item at the same ground point, one real height above the floor
      id: "bat-body",
      layer: "world",
      groundPoint: { ...groundPoint },
      bodyWorld: { ...state.bodyWorld },
      shadowGround: { ...state.shadowGround },
      flapFrame: state.flapFrame,
      flapUp: state.flapUp,
      draw(ctx, project) {
        const p = projectWorld(project, state.bodyWorld);
        drawBat(ctx, project, Math.round(p.x), Math.round(p.y), state, seed);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx bat, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "sky",
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    loopFps: LOOP_FPS,
    loopFrames: LOOP_FRAMES,
    flaps: FLAPS,
    orbit: ORBIT,
    hoverZ: HOVER_Z,
    bob: BOB,
    frames: FRAMES.length,
  }),
  phaseTime,
  pathAt,
  flapFrameAt,
  batAt,
  /** Ground projection of the bat's current world position (the shadow anchor) — same as batAt(t).ground. */
  shadowAt(t) {
    const state = batAt(t);
    return { ground: { ...state.ground }, body: { ...state.bodyWorld } };
  },
});