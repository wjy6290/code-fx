// Sample — pixelfx ui/exclamation, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ui/exclamation.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept, straight from the original: a bold `!` springs off
// the hero's head with a stiff spring, stretching as it shoots up and squashing as it lands, three surprise ticks
// flick out on two beats, the mark wobbles and glints, then pops white into a ring of stars and is gone (1.4 s).
//
// Oblique rebuild — an overhead HUD billboard whose *anchor* is a real world point:
//   * the mark hangs on a world point above the target's head: `resolveAnchor("target","hit", t)` lifted by
//     HEAD_LIFT world units (z up), projected through the host `project`. The spring/overshoot/squash motion is
//     authored in design pixels relative to that projected anchor, exactly like the side-view original's local
//     coordinates; the world z therefore keeps the icon glued over the head at any camera depth;
//   * the billboard itself is drawn on `layer:"screen"` (always after the world pass — "behind nothing"): its
//     glyph pixels are sampled on the integer design grid in a rotated/squashed local frame, so the mark can
//     stretch, squash and wobble without ever becoming a fractional fill, and it never turns with the camera;
//   * surprise ticks, the spring-off light and the pop/star burst are all screen-space design pixels too, so the
//     whole effect is one screen overlay (it cannot be occluded by the actor, pillar or floor).
//
// The frame is a pure function of (t, seed, facing, resolveAnchor): the head anchor is re-queried at the frame time
// (a static actor's breathing only moves it by sub-pixels), so jumping to any frame is exact.

import { clamp, ease, randRange, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, linePx, pixel, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ui/exclamation.js";

export const id = "exclamation";
export const name = "头顶感叹号";
export const referenceEffectId = "pixelfx:ui/exclamation";
export const duration = 1.4;
export const loop = false;
export const defaultSeed = 3;
export const description =
  "目标头顶命中挂点上方的世界 z 位置悬着一个屏幕正立的感叹号 billboard：弹簧上冲拉长 → 落地压扁 → 抖动回稳 → 1.1s 白色爆开成星环散尽；始终画在屏幕最前层，不被角色/石柱遮挡。";

export const keyframes = Object.freeze([
  { t: 0.05, label: "弹出上冲（拉长）" },
  { t: 0.14, label: "落地压扁" },
  { t: 0.28, label: "抖动回稳" },
  { t: 0.6, label: "悬停 / 闪光" },
  { t: 1.1, label: "白色爆开" },
  { t: 1.32, label: "星屑散尽" },
]);

// ---- timeline (seconds; mirrors the upstream spring) ---------------------------------------------
const DURATION = 1.4;
const POP = 1.1; // the mark pops white and throws a ring of stars
const POP_GONE = 1.16; // ...and has stretched away by now
const HEAD_LIFT = 20; // world units above the target hit anchor (the character's crown + air)
const FOOT_REST = 1; // design px: the mark's foot rest position relative to the projected head anchor
const SPRING_K = 900; // upstream spring: stiffness 900, damping 14
const SPRING_DAMP = 14;
const SPRING_GAMMA = SPRING_DAMP / 2;
const SPRING_OMEGA = Math.sqrt(SPRING_K - SPRING_GAMMA * SPRING_GAMMA);
const SPRING_A = 5; // upstream initial displacement: HEAD(-40) - REST(-45) = +5 px
const SPRING_V0 = -420; // upstream initial velocity
const SPRING_B = (SPRING_V0 + SPRING_GAMMA * SPRING_A) / SPRING_OMEGA;
// First time the spring starts falling again (the landing/squash beat): the first positive root of vy = 0.
const LAND_T =
  Math.atan2(SPRING_GAMMA * SPRING_A - SPRING_OMEGA * SPRING_B, SPRING_GAMMA * SPRING_B + SPRING_OMEGA * SPRING_A) /
  SPRING_OMEGA;
const SQUASH_TIME = 0.12; // upstream: m.sq decays over 0.12s

// Upstream pixelfx `ui/exclamation.js` palette (MIT): a warm alert-gold ramp, dark to white.
const GOLD = Object.freeze(["#2a1405", "#6a2e06", "#b85a0a", "#f08c14", "#ffc23a", "#ffe580", "#fff6c8", "#ffffff"]);
const WHITE = "#ffffff";
const TARGET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 13.2 });

// ---- head anchor + spring state ------------------------------------------------------------------

/** The world point the billboard hangs on: target hit anchor lifted to above the head. */
export function headWorldOf(resolveAnchor, time = 0) {
  const hit = anchorOf(resolveAnchor, "target", "hit", time, TARGET_FALLBACK);
  return { x: hit.x, y: hit.y, z: hit.z + HEAD_LIFT };
}

/** Spring displacement (design px, +down) relative to the mark's rest position, closed form of the upstream ODE. */
export function springLift(time) {
  const decay = Math.exp(-SPRING_GAMMA * time);
  return decay * (SPRING_A * Math.cos(SPRING_OMEGA * time) + SPRING_B * Math.sin(SPRING_OMEGA * time));
}

/** Spring velocity (design px/s, +down) — used for the stretch amount while it shoots up. */
export function springSpeed(time) {
  const decay = Math.exp(-SPRING_GAMMA * time);
  const cos = Math.cos(SPRING_OMEGA * time);
  const sin = Math.sin(SPRING_OMEGA * time);
  return decay * ((-SPRING_GAMMA * SPRING_A + SPRING_OMEGA * SPRING_B) * cos + (-SPRING_GAMMA * SPRING_B - SPRING_OMEGA * SPRING_A) * sin);
}

/** The mark's complete pose at effect-local time t (single source of truth for the sample and the tests). */
export function markState(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const lift = springLift(time);
  const up = time < LAND_T ? clamp(Math.abs(springSpeed(time)) / 420) : 0;
  const sq = time >= LAND_T ? clamp(1 - (time - LAND_T) / SQUASH_TIME) : 0;
  const appear = clamp(time / 0.05);
  const popU = (time - POP) / 0.06;
  const popped = popU >= 0 && popU < 1;
  let sx = 1 - 0.3 * up + 0.3 * sq;
  let sy = 1 + 0.45 * up - 0.28 * sq;
  sx *= appear;
  sy *= appear;
  if (popped) {
    sx = sy = 1 + 0.3 * popU;
  }
  const white = time < 0.06 || popped;
  const wobble = 0.28 * Math.exp(-time * 4) * Math.sin(time * 26);
  const visible = time < POP + 0.06 && sx >= 0.05 && sy >= 0.05;
  return { time, lift, up, sq, popU, popped, extraScale: popped ? popU : 0, sx, sy, wobble, white, visible };
}

// ---- drawing: the `!` mark (sampled on the integer design grid) ----------------------------------

function barHalfWidth(v) {
  return 2.3 + (-v - 10) * 0.09;
}
const inBar = (u, v) => v > -24 && v < -9.5 && Math.abs(u) < barHalfWidth(v);
const inDot = (u, v) => Math.hypot(u, v + 3.6) < 3.3;
const inMark = (u, v) => inBar(u, v) || inDot(u, v);

/** Upstream `bang()` shading: warm ramp bar tapering to its foot, a round dot below, white glints. */
function markColor(u, v) {
  if (inDot(u, v)) {
    if (Math.hypot(u + 1.2, v + 4.8) < 1.2) return WHITE;
    const q = u + v + 3.6;
    return q < -0.5 ? GOLD[6] : q < 1.5 ? GOLD[5] : GOLD[4];
  }
  const w = barHalfWidth(v);
  const q = (u + w) / (2 * w);
  if (q < 0.28) return v < -20 ? WHITE : GOLD[7];
  if (q > 0.74) return GOLD[4];
  return v < -18 ? GOLD[6] : GOLD[5];
}

/**
 * Rasterise the mark through its rotated/scaled local frame. Every output fill is a whole design pixel: the
 * fractional stretch/squash/wobble lives only in the local coordinates, never in the fillRect.
 */
function drawBang(ctx, X, footY, sx, sy, angle, white) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const ex = 1 / sx;
  const ey = 1 / sy;
  for (let ox = -16; ox <= 16; ox += 1) {
    for (let oy = -30; oy <= 6; oy += 1) {
      const u = (ox * ca + oy * sa) / sx;
      const v = (-ox * sa + oy * ca) / sy;
      let color = null;
      if (inMark(u, v)) color = white ? WHITE : markColor(u, v);
      else if (inMark(u - ex, v) || inMark(u + ex, v) || inMark(u, v - ey) || inMark(u, v + ey)) color = GOLD[0];
      if (color) {
        style(ctx, color, 1);
        ctx.fillRect(X + ox, footY + oy, 1, 1);
      }
    }
  }
}

/** Surprise ticks flicking out each side on the two upstream beats (design-space lines). */
export function ticksAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const ticks = [];
  for (const [t0, length] of [
    [0.04, 6],
    [0.48, 4.5],
  ]) {
    const u = (time - t0) / 0.24;
    if (u <= 0 || u >= 1) continue;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i += 1) {
        const arm = length * Math.sin(u * Math.PI) * (i === 1 ? 1 : 0.75);
        if (arm < 0.8) continue;
        const angle = -Math.PI / 2 + side * (0.55 + i * 0.42);
        const r0 = 14 + 7 * ease.outCubic(u);
        ticks.push({ side, i, angle, r0, arm, u });
      }
    }
  }
  return ticks;
}

function drawTicks(ctx, X, Y, t) {
  for (const tick of ticksAt(t)) {
    const ca = Math.cos(tick.angle);
    const sa = Math.sin(tick.angle);
    const x0 = X + ca * tick.r0;
    const y0 = Y + sa * tick.r0;
    const x1 = X + ca * (tick.r0 + tick.arm);
    const y1 = Y + sa * (tick.r0 + tick.arm);
    linePx(ctx, x0, y0, X + ca * (tick.r0 + tick.arm * 0.5), Y + sa * (tick.r0 + tick.arm * 0.5), WHITE);
    linePx(ctx, X + ca * (tick.r0 + tick.arm * 0.5), Y + sa * (tick.r0 + tick.arm * 0.5), x1, y1, GOLD[5]);
  }
}

/** The billboard item's own draw: glow, surprise ticks, the mark, a twinkle. */
function drawMark(ctx, project, t, seed, headWorld) {
  const anchor = project(headWorld);
  const state = markState(t);
  const X = Math.round(anchor.x);
  const anchorY = Math.round(anchor.y);
  const footY = Math.round(anchor.y + FOOT_REST - state.lift);
  const midY = footY - 13;
  // the warm glow the mark gives off (upstream p.glow) — kept tight so the dithered light never muddies the glyph
  const glowBoost = state.white ? 0.25 : 0;
  glowPx(ctx, X, midY, 11, GOLD[5], 0.16 + glowBoost);
  glowPx(ctx, X, midY, 5, GOLD[6], 0.14);
  // surprise ticks around the mark (upstream draws them before the mark)
  drawTicks(ctx, X, Math.round(anchorY + FOOT_REST - 13), t);
  if (state.visible) drawBang(ctx, X, footY, state.sx, state.sy, state.wobble, state.white);
  // a twinkle on the settled mark (upstream sparkle at 0.6..0.85)
  if (t > 0.6 && t < 0.85) {
    const k = Math.sin(((t - 0.6) / 0.25) * Math.PI);
    sparkle(ctx, X - 3, Math.round(anchorY + FOOT_REST - 22), 3.5 * k, GOLD[7], GOLD[6], 0.4 * k);
  }
  // the spring-off light at the head (upstream lights.add at 0.04)
  if (t >= 0.04 && t < 0.29) {
    const k = 1 - (t - 0.04) / 0.25;
    glowPx(ctx, X, anchorY - 4, 7 + 9 * k, GOLD[5], 0.4 * k);
  }
}

// ---- drawing: closed-form star particles (two bursts + the pop ring) -----------------------------

const SPARK_G = 260; // design px / s^2 for the little stars

function drawStar(ctx, x, y, arm, alpha, color, tip) {
  if (alpha <= 0.01) return;
  if (arm < 1) {
    px(ctx, x, y, color, alpha);
    return;
  }
  sparkle(ctx, x, y, arm, color, tip, alpha);
}

function drawBurst(ctx, project, t, seed, headWorld) {
  const anchor = project(headWorld);
  const X = Math.round(anchor.x);
  const anchorY = Math.round(anchor.y);
  const S = sanitizeSeed(seed, defaultSeed);
  // burst 1: the mark leaves the head at 0.04 (8 stars thrown up and out)
  const headAge = t - 0.04;
  if (headAge > 0 && headAge < 0.42) {
    for (let i = 0; i < 8; i += 1) {
      const age = headAge;
      const life = randRange(S, i, 11, 0.2, 0.4);
      if (age > life) continue;
      const angle = -Math.PI / 2 + randRange(S, i, 12, -1.3, 1.3);
      const speed = randRange(S, i, 13, 40, 90);
      const x = X + randRange(S, i, 14, -4, 4) + Math.cos(angle) * speed * age;
      const y = anchorY - 2 + Math.sin(angle) * speed * age + 0.5 * SPARK_G * age * age;
      drawStar(ctx, x, y, i % 3 ? 0 : 1, 1 - age / life, i % 3 ? GOLD[5] : GOLD[6], GOLD[4]);
    }
  }
  // burst 2: the pop at 1.1 — seven stars out of the mark + the expanding ring + the light
  const popAge = t - POP;
  if (popAge >= 0 && popAge < 0.44) {
    const midY = anchorY + FOOT_REST - 13;
    const ringK = popAge / 0.22;
    if (ringK > 0 && ringK < 1) {
      const radius = 6 + 22 * ease.outCubic(ringK);
      const alpha = clamp(1.05 - ringK);
      const color = ringK < 0.4 ? WHITE : GOLD[6];
      // staircase ring in design pixels
      const segments = Math.max(20, Math.ceil(radius * 6));
      let prev = null;
      for (let i = 0; i <= segments; i += 1) {
        const a = (i / segments) * Math.PI * 2;
        const q = { x: X + Math.cos(a) * radius, y: midY + Math.sin(a) * radius * 0.85 };
        if (prev) linePx(ctx, prev.x, prev.y, q.x, q.y, color, alpha);
        prev = q;
      }
    }
    for (let i = 0; i < 7; i += 1) {
      const life = i === 0 ? 0.34 : 0.34 - i * 0.012;
      if (popAge > life) continue;
      const angle = (i / 7) * Math.PI * 2 + randRange(S, i, 21, -0.2, 0.2);
      const speed = randRange(S, i, 22, 30, 60);
      const bx = X + Math.cos(angle) * 5;
      const by = midY + Math.sin(angle) * 9;
      const x = bx + Math.cos(angle) * speed * popAge;
      const y = by + Math.sin(angle) * speed * popAge + 0.5 * SPARK_G * popAge * popAge;
      drawStar(ctx, x, y, i % 3 ? 0 : 2, 1 - popAge / life, i % 3 ? GOLD[6] : WHITE, GOLD[5]);
    }
    if (popAge < 0.2) {
      const k = 1 - popAge / 0.2;
      glowPx(ctx, X, midY, 12 + 14 * k, GOLD[5], 0.55 * k);
      glowPx(ctx, X, midY, 6, WHITE, 0.6 * k);
    }
  }
}

// ---- recorder + telemetry hooks -------------------------------------------------------------------

function recorderCtx() {
  const calls = [];
  let fillStyle = "#000000";
  let globalAlpha = 1;
  return {
    calls,
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(value) {
      fillStyle = String(value);
    },
    get globalAlpha() {
      return globalAlpha;
    },
    set globalAlpha(value) {
      globalAlpha = Number.isFinite(value) ? value : 1;
    },
    set globalCompositeOperation(_value) {},
    fillRect(x, y, w, h) {
      calls.push({ x, y, w, h, color: fillStyle, alpha: globalAlpha });
    },
  };
}

function projectFn(project) {
  return typeof project === "function" ? project : ({ x, y, z = 0 }) => ({ x: 160 + x, y: 112 + y * 0.55 - z * 0.85 });
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the one-shot is empty from its duration on, by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const headWorld = headWorldOf(options.resolveAnchor, time);
  return [
    {
      // the mark + tick + glow billboard: screen layer, always after the world pass
      id: "exclamation-mark",
      layer: "screen",
      draw(ctx, project) {
        drawMark(ctx, project, time, seed, headWorld);
      },
    },
    {
      // the spring-off light, the pop ring and the star particles (drawn in front of the mark, like upstream)
      id: "exclamation-burst",
      layer: "screen",
      draw(ctx, project) {
        drawBurst(ctx, project, time, seed, headWorld);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx ui/exclamation, MIT) for the horizontal reference canvas. */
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

/** Ordered fills of only the `!` glyph body (no glow/ticks), for upright-pattern assertions. */
function paintBangAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const state = markState(time);
  const recorder = recorderCtx();
  const head = headWorldOf(options.resolveAnchor, time);
  const anchor = projectFn(project)(head);
  if (state.visible) {
    drawBang(recorder, Math.round(anchor.x), Math.round(anchor.y + FOOT_REST - state.lift), state.sx, state.sy, state.wobble, state.white);
  }
  return { state, calls: recorder.calls };
}

/** Ordered screen fills the `!` billboard paints at time t (needs the host projection). */
function paintMarkAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const recorder = recorderCtx();
  drawMark(recorder, projectFn(project), time, sanitizeSeed(options.seed, defaultSeed), headWorldOf(options.resolveAnchor, time));
  return { state: markState(time), calls: recorder.calls };
}

/** Ordered screen fills the burst item paints at time t (needs the host projection). */
function paintBurstAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const recorder = recorderCtx();
  drawBurst(recorder, projectFn(project), time, sanitizeSeed(options.seed, defaultSeed), headWorldOf(options.resolveAnchor, time));
  return { calls: recorder.calls };
}

/** Projected screen position of the head anchor at time t. */
function headScreenAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  return projectFn(project)(headWorldOf(options.resolveAnchor, time));
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    pop: POP,
    popGone: POP_GONE,
    headLift: HEAD_LIFT,
    footRest: FOOT_REST,
    landT: LAND_T,
    squashTime: SQUASH_TIME,
    spring: Object.freeze({ k: SPRING_K, damping: SPRING_DAMP, omega: SPRING_OMEGA, a: SPRING_A, b: SPRING_B }),
  }),
  headWorldOf,
  headScreenAt,
  springLift,
  springSpeed,
  markState,
  ticksAt,
  paintBangAt,
  paintMarkAt,
  paintBurstAt,
  palette: GOLD,
});