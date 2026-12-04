// Sample — pixelfx status/confused, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/confused.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; its shaded, outlined question marks are adapted there from Sprite
// Fusion's heal, MIT). 2.4 s loop, actor 2. Beats kept: a glowing spiral whirls over the head (two turns per loop),
// three question marks pop up round it one after another (t0 = 0 / 0.8 / 1.6, life 1.9 s), bob, and shrink away,
// while glitter flicks off the spiral. Upstream also darts the eyes — the 20 px tall oblique pawn's 1x1 px eyes are
// not readable at this scale, so the "dizzy" read is carried by the tilted question-mark ring instead.
//
// Oblique rebuild:
//   * the spiral is a screen-facing glyph centred on a world point above the target's `hit` anchor (queried at
//     loop-local time), so it rides the target's breathing and stays above the rendered head;
//   * the three question marks orbit the head on a *tilted world ring* (rx in world x, ry in ground depth, rz in
//     height): the near half (ground y in front) sits lower on screen and is an actor-relative +1 item, the far
//     half a -1 item drawn before the sprite — the depth split is exactly the C4 rule;
//   * the loop phase is quantized on a 120 Hz grid before any anchor query, so `frameAt(t)` is strictly periodic
//     across the 2.4 s seam and jump-safe.

import { TAU, clamp, ease, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, pixel, projectWorld, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/confused.js";

export const id = "confused";
export const name = "混乱";
export const referenceEffectId = "pixelfx:status/confused";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 6;
export const description =
  "贴身混乱状态：头顶一圈倾斜的紫色螺旋每循环转两圈、呼吸般伸缩；三个问号依次弹出后绕头盘旋，近侧绕过脸前（前层）、远侧躲在头后（后层），螺旋甩出闪烁碎屑；2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.16, label: "第一个问号弹出 / 螺旋起转" },
  { t: 0.8, label: "第二个问号弹出" },
  { t: 1.2, label: "螺旋半程（转过一圈）" },
  { t: 1.6, label: "第三个问号弹出 / 三问号同屏" },
  { t: 2.2, label: "问号缩小消失（回到循环起点）" },
]);

// ---- loop phase grid ------------------------------------------------------------------------------
const DURATION = 2.4;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS);
const SPIRAL_LIFT = 21.5; // world units above the hit anchor: just above the pawn's head
const SPIRAL_TURNS = 2; // upstream: the spiral spins twice per loop
const RX = 11; // question-mark orbit radius, world x
const RY = 9; // orbit radius, ground depth
const RZ = 3.5; // orbit tilt: the near half hangs lower than the far half
const MARK_LIFE = 1.9; // upstream question-mark life

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

const mod = (value, span) => ((value % span) + span) % span;

// Fallbacks so frameAt stays drawable when called outside a scene host (tests, preview boot).
const FALLBACK_FEET = Object.freeze({ x: 82, y: -30, z: 0 });
const FALLBACK_HIT = Object.freeze({ x: 82, y: -30, z: 13.2 });

// Fixed oblique camera (BATCH1-CONTRACT §5), only for the debug/telemetry hooks (draw() uses the host projection).
const PROJECTION = Object.freeze({ originX: 160, originY: 112, depthY: 0.55, heightZ: 0.85 });
const screenOf = (world) => ({
  x: PROJECTION.originX + world.x,
  y: PROJECTION.originY + world.y * PROJECTION.depthY - (world.z ?? 0) * PROJECTION.heightZ,
});

const RAMP = Object.freeze(["#1e0f2e", "#4b2070", "#8a3ab0", "#c66ae0", "#f0a8ff", "#ffffff"]);
const MARKS = Object.freeze(["#2a1608", "#b0701a", "#ffd84a", "#fff4b8"]);

const QS = Object.freeze([
  Object.freeze([".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."]),
  Object.freeze([".####.", "##..##", "....##", "...##.", "..##..", "..##..", "......", "..##..", "..##.."]),
  Object.freeze([".#####.", "##...##", "##...##", ".....##", "....##.", "...##..", "...##..", ".......", "...##..", "...##.."]),
]);

// The three marks round the spiral: when they pop up and how big they get (upstream MARKS).
const MARK_DEFS = Object.freeze([
  { t0: 0, big: 2 },
  { t0: 0.8, big: 1 },
  { t0: 1.6, big: 2 },
]);

/** The spiral's centre (world point) and spin state at loop-local time. */
export function spiralAt(t, options = {}) {
  const phase = phaseTime(t);
  const hit = anchorOf(options.resolveAnchor, "target", "hit", phase, FALLBACK_HIT);
  const world = { x: hit.x, y: hit.y, z: hit.z + SPIRAL_LIFT };
  return {
    phase,
    world,
    centre: screenOf(world),
    rot: (phase / DURATION) * TAU * SPIRAL_TURNS,
    breathe: 1 + 0.08 * Math.sin((phase / DURATION) * TAU * 4),
    turns: 1.8,
  };
}

/** One point along the spiral arm (u = 0 at its heart, 1 at the outer tip). */
export function spiralPoint(state, u) {
  const theta = u * state.turns * TAU - state.rot;
  const radius = (0.8 + 6.6 * u) * state.breathe;
  return { x: state.centre.x + Math.cos(theta) * radius, y: state.centre.y + Math.sin(theta) * radius * 0.9 };
}

/**
 * The three question marks on the tilted ring at loop-local time: orbit angle, world point, depth-layer sign,
 * and the upstream pop / bob / shrink animation state.
 */
export function marksAt(t, options = {}) {
  const { phase, world: spiralWorld } = spiralAt(t, options);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const marks = [];
  for (let i = 0; i < 3; i += 1) {
    const def = MARK_DEFS[i];
    const theta = TAU * ((phase / DURATION) + i / 3);
    const sin = Math.sin(theta);
    const world = {
      x: spiralWorld.x + Math.cos(theta) * RX,
      y: spiralWorld.y + sin * RY,
      z: spiralWorld.z - sin * RZ,
    };
    const age = mod(phase - def.t0, DURATION);
    const u = age / MARK_LIFE;
    const visible = age <= MARK_LIFE;
    const pop = ease.outBack(clamp(age / 0.16), 3);
    const out = clamp((u - 0.82) / 0.18);
    const size = Math.max(0, Math.round(def.big * pop * (1 - out) + (pop > 1.1 ? 1 : 0)));
    const bob = Math.sin(age * 5 + def.t0 * 3) * 1.6;
    const tilt = Math.sin(age * 3.3 + def.t0) * 0.8;
    marks.push({
      i,
      theta,
      near: sin >= 0,
      layer: sin >= 0 ? 1 : -1,
      depth: 0.5 + 0.5 * sin,
      world,
      age,
      life: MARK_LIFE,
      u,
      visible: visible && pop >= 0.3 && !(out > 0 && size === 0 && out > 0.6),
      size,
      glyph: Math.min(2, size),
      ray: age < 0.2,
      bob,
      tilt,
      seedSalt: seed + i,
    });
  }
  return { phase, centre: spiralAt(t, options).centre, marks };
}

function bodyOf(options, phase) {
  if (typeof options.characterPixels !== "function") return null;
  try {
    const snapshot = options.characterPixels("target", phase);
    return snapshot && Array.isArray(snapshot.pixels) && snapshot.pixels.length ? snapshot : null;
  } catch {
    return null;
  }
}

// ---- drawing --------------------------------------------------------------------------------------
/** Shaded bitmap glyph (outline / shade / body / lit), y down. */
function drawGlyph(ctx, rows, cx, cy, ramp, alpha = 1) {
  const h = rows.length;
  const w = rows[0].length;
  const X = Math.round(cx);
  const Y = Math.round(cy);
  const filled = (dx, dy) => {
    const row = rows[dy];
    return !!row && row[dx] !== ".";
  };
  for (let dy = 0; dy < h; dy += 1) {
    for (let dx = 0; dx < w; dx += 1) {
      if (!filled(dx, dy)) continue;
      const top = !filled(dx, dy - 1);
      const left = !filled(dx - 1, dy);
      const bottom = !filled(dx, dy + 1);
      const right = !filled(dx + 1, dy);
      const color = top || left ? (top && left ? ramp[3] : ramp[2]) : bottom || right ? ramp[1] : ramp[2];
      px(ctx, X + dx - Math.floor(w / 2), Y + dy - Math.floor(h / 2), color, alpha);
    }
  }
}

function drawSpiral(ctx, state) {
  const dark = RAMP[1];
  // a dark underlay on the outer arm so it reads against anything, then the arm brightening as it winds out
  for (let i = 1; i <= 72; i += 1) {
    const u = i / 72;
    if (u <= 0.45) continue;
    const from = spiralPoint(state, (i - 1) / 72);
    const to = spiralPoint(state, u);
    line(ctx, from.x + 0.5, from.y + 0.7, to.x + 0.5, to.y + 0.7, dark, 0.9);
  }
  for (let i = 1; i <= 72; i += 1) {
    const u = i / 72;
    const from = spiralPoint(state, (i - 1) / 72);
    const to = spiralPoint(state, u);
    const color = u > 0.88 ? RAMP[5] : u > 0.62 ? RAMP[4] : u > 0.3 ? RAMP[3] : RAMP[2];
    line(ctx, from.x, from.y, to.x, to.y, color, 1);
    if (i % 6 === 0) glowPx(ctx, to.x, to.y, 2, RAMP[3], 0.35 * u);
  }
  const tip = spiralPoint(state, 1);
  sparkle(ctx, tip.x, tip.y, 2, RAMP[4], RAMP[3], 0.5);
  glowPx(ctx, state.centre.x, state.centre.y, 12, RAMP[3], 0.26);
}

/** A one-pixel line between two design points (crisp, integer). */
function line(ctx, x0, y0, x1, y1, color, alpha) {
  let X = Math.round(x0);
  let Y = Math.round(y0);
  const X1 = Math.round(x1);
  const Y1 = Math.round(y1);
  const dx = Math.abs(X1 - X);
  const dy = -Math.abs(Y1 - Y);
  const sx = X < X1 ? 1 : -1;
  const sy = Y < Y1 ? 1 : -1;
  let err = dx + dy;
  style(ctx, color, alpha);
  for (;;) {
    pixel(ctx, X, Y);
    if (X === X1 && Y === Y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      X += sx;
    }
    if (e2 <= dx) {
      err += dx;
      Y += sy;
    }
  }
}

function drawMark(ctx, mark, front) {
  if (!mark.visible) return;
  const p = screenOf(mark.world);
  const x = p.x + mark.tilt;
  const y = p.y + mark.bob - mark.age * 2;
  // it pops in with a burst of short rays and a flash
  if (mark.ray) {
    const k = mark.age / 0.2;
    for (let j = 0; j < 8; j += 1) {
      const angle = (j / 8) * TAU + 0.2;
      const d0 = 4 + 7 * k;
      const d1 = d0 + 3 * (1 - k);
      line(
        ctx,
        x + Math.cos(angle) * d0,
        y + Math.sin(angle) * d0,
        x + Math.cos(angle) * d1,
        y + Math.sin(angle) * d1,
        j % 2 ? MARKS[2] : MARKS[3],
        1 - k,
      );
    }
    glowPx(ctx, x, y, 14, MARKS[2], 0.42 * (1 - k));
  }
  const ramp = front ? [MARKS[0], MARKS[1], MARKS[2], MARKS[3]] : [MARKS[0], "#6a4410", "#8f6414", "#b58a2a"];
  drawGlyph(ctx, QS[mark.glyph], x, y, ramp, front ? 1 : 0.82);
  glowPx(ctx, x, y, 9 + mark.size * 2, MARKS[2], 0.26 * (1 - mark.u));
}

function drawBack(ctx, phase, seed, data) {
  const state = spiralAt(phase, { resolveAnchor: data.resolveAnchor });
  glowPx(ctx, state.centre.x, state.centre.y, 15, RAMP[3], 0.2);
  for (const mark of data.marks) {
    if (mark.layer > 0) continue;
    drawMark(ctx, mark, false);
  }
}

function drawFront(ctx, phase, seed, data) {
  const state = spiralAt(phase, { resolveAnchor: data.resolveAnchor });
  drawSpiral(ctx, state);
  for (const mark of data.marks) {
    if (mark.layer < 0) continue;
    drawMark(ctx, mark, true);
  }
  // glitter flicking off the spiral (10 per loop)
  for (let i = 0; i < 10; i += 1) {
    const t0 = (i / 10) * DURATION;
    const life = 0.35 + rand(seed, i, 2) * 0.25;
    const age = mod(phase - t0, DURATION);
    if (age > life) continue;
    const u = age / life;
    const theta = rand(seed, i, 3) * TAU;
    const distance = 6 + age * randRange(seed, i, 4, 12, 22);
    const x = state.centre.x + Math.cos(theta) * distance;
    const y = state.centre.y + Math.sin(theta) * distance * 0.8;
    if (Math.sin(Math.PI * u) > 0.6 && rand(seed, i, 5) < 0.5) sparkle(ctx, x, y, 1, RAMP[4], RAMP[3], 0.3);
    else px(ctx, x, y, u < 0.5 ? RAMP[5] : RAMP[4], 1.2 - u);
  }
}

// ---- sample contract -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const feet = anchorOf(options.resolveAnchor, "target", "feet", phase, FALLBACK_FEET);
  const hit = anchorOf(options.resolveAnchor, "target", "hit", phase, FALLBACK_HIT);
  const { marks } = marksAt(phase, options);
  const data = { resolveAnchor: options.resolveAnchor, feet, hit, marks, phase, seed };
  const groundPoint = { x: feet.x, y: feet.y };
  return [
    {
      // far half of the dizzy ring: drawn before the target sprite, so the head really occludes it
      id: "confused-back",
      layer: "world",
      actor: "target",
      relativeOrder: -1,
      draw(ctx) {
        drawBack(ctx, phase, seed, data);
      },
    },
    {
      // near half: drawn after the target sprite, sweeping in front of the face
      id: "confused-front",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx) {
        drawFront(ctx, phase, seed, data);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx confused, MIT) for the horizontal reference canvas. */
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
    loopFps: LOOP_FPS,
    loopFrames: LOOP_FRAMES,
    spiralLift: SPIRAL_LIFT,
    spiralTurns: SPIRAL_TURNS,
    radiusX: RX,
    radiusY: RY,
    radiusZ: RZ,
    markLife: MARK_LIFE,
  }),
  phaseTime,
  spiralAt,
  spiralPoint,
  marksAt,
  markDefs: MARK_DEFS,
  screenOf,
});