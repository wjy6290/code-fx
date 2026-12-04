// Sample — pixelfx critters/eyeball, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/critters/eyeball.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a bloodshot eyeball floats in its fleshy lids; its
// glowing green iris snaps from one look target to the next with a little overshoot and holds while the pupil
// pulses; it blinks once (a quick lid sweep) before looking down; the optic nerve sways behind it as the whole
// eye bobs; green light motes wheel round it. Palette / flesh / iris ramps come from upstream meta.options.
//
// Oblique rebuild:
//   * the original `hover: 48` (screen px above its origin) becomes a *real world flight height*: the eye bobs at
//     z = 30 +/- 3.2 world units (the recommended 26..34 band) over a fixed world spot, with a small x/y drift.
//     The sprite is drawn upright at project({x, y, z}); its ground shadow + green floor light are separate
//     `ground` items pinned to the same world (x, y), so the projected body-vs-shadow gap is exactly z*heightZ;
//   * the optic nerve is a real 3D curve trailing out behind/below the eye (it loses z and moves into the depth
//     direction as it hangs), projected sample by sample — not a screen-space squiggle. It sorts in its own
//     `world` item directly behind the eyeball;
//   * the light motes orbit the eyeball on a tilted 3D circle (integer turns per loop, so the loop is closed) and
//     are occluded when they pass behind the sphere;
//   * gaze switching is the original fixed phase table (six looks at 0 / .55 / 1.15 / 1.95 / 2.5 / 3.0 s, eased
//     with outBack overshoot over 0.08 s); the blink is the original single 1.74..1.92 s lid sweep; the pupil
//     pulses twice per loop; time is quantised to the 1 ms grid before the phase is taken so
//     frameAt(t) === frameAt(t + duration) exactly for any float t.

import { TAU, clamp, ease, fitPalette, lerp, randRange, sanitizeSeed } from "../lib/math.mjs";
import { ellipseFill, glowPx, linePx, px, ringPx } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/critters/eyeball.js";

export const id = "eyeball";
export const name = "浮游眼球";
export const referenceEffectId = "pixelfx:critters/eyeball";
export const duration = 3.2;
export const loop = true;
export const defaultSeed = 1;
export const description =
  "斜俯视浮游眼球：在真实高度 z≈26-34 缓缓上下浮动，血丝巩膜嵌在肉褶眼睑里，发光绿虹膜按固定相位段猛地转向新凝视方向（带回弹）并眨眼，视神经在身后摆动，绿光尘绕它旋转、地面影子与绿光池钉在正下方；3.2s 精确循环。";

export const keyframes = Object.freeze([
  { t: 0.15, label: "正前方凝视 / 缓缓上浮" },
  { t: 0.6, label: "猛地转向右上（回弹过冲）" },
  { t: 1.2, label: "转向左上" },
  { t: 1.83, label: "眨眼（眼睑合拢）" },
  { t: 2.0, label: "转向右下" },
  { t: 2.6, label: "转向左下 / 神经摆动最大" },
  { t: 3.1, label: "回正，接近循环起点" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const DURATION = 3.2;
const TICKS = 1000;
const DUR_TICKS = Math.round(DURATION * TICKS);
const SEED_SKEW = 0.618; // upstream critters/_lib shift(): seed != 1 starts the loop at a different phase
const HEIGHT_Z = 0.85; // host projection z -> screen y scale (documented scene projection)

const wrapTime = (t) => ((t % DURATION) + DURATION) % DURATION;

/** Loop-local seconds (quantised to the 1 ms grid, in [0, duration)) for effect-local time `t`. */
export function phaseTime(t, seed = defaultSeed) {
  const skew = (sanitizeSeed(seed, defaultSeed) - 1) * SEED_SKEW * DURATION;
  const q = Math.round(((Number.isFinite(t) ? t : 0) + skew) * TICKS);
  const wrapped = ((q % DUR_TICKS) + DUR_TICKS) % DUR_TICKS;
  return wrapped / TICKS;
}

/** Normalised loop phase in [0, 1). */
export function loopPhase(t, seed = defaultSeed) {
  return phaseTime(t, seed) / DURATION;
}

// ---- hover spot + real height -------------------------------------------------------------------
const ORBIT = Object.freeze({ cx: -42, cy: -6, dx: 3, dy: 4 });
const HOVER_Z = 30;
const BOB = 3.2;

/** World body point at normalised loop phase, well above the floor (26..34 world units). */
export function bodyPointAt(phase) {
  const a = (((phase % 1) + 1) % 1) * TAU;
  return {
    x: ORBIT.cx + ORBIT.dx * Math.sin(a),
    y: ORBIT.cy + ORBIT.dy * Math.sin(2 * a + 0.4),
    z: HOVER_Z - BOB * Math.sin(2 * a + 0.4),
    a,
  };
}

// ---- gaze / blink / pupil (upstream LOOKS table + lid + snap) ------------------------------------
const LOOKS = Object.freeze([
  Object.freeze([0, 0, 0]),
  Object.freeze([0.55, 4.2, -1.2]),
  Object.freeze([1.15, -4.4, 0.8]),
  Object.freeze([1.95, 1.2, 3.4]),
  Object.freeze([2.5, -2, -3.4]),
  Object.freeze([3.0, 0, 0]),
]);
const SNAP_TIME = 0.08;

/** Upstream `look`: snap from the previous target to the next with an outBack overshoot, then hold. */
export function lookAt(clock) {
  const t = wrapTime(clock);
  let i = LOOKS.length - 1;
  while (i > 0 && t < LOOKS[i][0]) i -= 1;
  const [t0, x1, y1] = LOOKS[i];
  const [, x0, y0] = LOOKS[(i + LOOKS.length - 1) % LOOKS.length];
  const u = ease.outBack(clamp((t - t0) / SNAP_TIME), 2.2);
  return { lx: lerp(x0, x1, u), ly: lerp(y0, y1, u), segment: i, target: [x1, y1] };
}

/** Upstream `lid`: one quick blink at 1.74..1.92 s (0 = open, 1 = shut). */
export function lidAt(clock) {
  const t = wrapTime(clock);
  return t > 1.74 && t < 1.92 ? Math.sin(Math.PI * ((t - 1.74) / 0.18)) : 0;
}

/** How close the current loop clock is to a gaze snap (drives the iris glow flare, upstream `snap`). */
export function snapAt(clock) {
  const t = wrapTime(clock);
  let snap = 0;
  for (const [t0] of LOOKS) {
    const wrapped = (((t - t0 + DURATION / 2) % DURATION) + DURATION) % DURATION;
    snap = Math.max(snap, Math.max(0, 1 - Math.abs(wrapped - DURATION / 2) / 0.2));
  }
  return snap;
}

// ---- surface veins (fixed to the eyeball, generated from the seed) -------------------------------
const R = 13; // eyeball radius, upstream R = 13

function veinsOf(seed) {
  const out = [];
  for (let i = 0; i < 7; i += 1) {
    let angle = (i / 7) * TAU + randRange(seed, i, 11, -0.3, 0.3);
    let distance = R - 0.5;
    const points = [[Math.cos(angle) * distance, Math.sin(angle) * distance]];
    for (let k = 0; k < 4; k += 1) {
      angle += randRange(seed, i * 4 + k, 12, -0.35, 0.35);
      distance -= randRange(seed, i * 4 + k, 13, 1.2, 2.1);
      points.push([Math.cos(angle) * distance, Math.sin(angle) * distance]);
    }
    out.push(points);
  }
  return out;
}

// ---- the optic nerve ----------------------------------------------------------------------------
/** World-space points of the hanging nerve (trails behind and below the eye, swaying twice per loop). */
export function nerveAt(phase, body) {
  const points = [];
  for (let i = 0; i <= 20; i += 1) {
    const u = i / 20;
    const sway = 2.6 * Math.pow(u, 1.3) * Math.sin(phase * TAU * 2 - i * 0.16);
    points.push({
      x: body.x + 1 + sway - 7 * u,
      y: body.y + 2 + 9 * u,
      z: body.z - 2 - 15 * u,
    });
  }
  return points;
}

// ---- light motes (tilted 3D orbit, integer turns per loop) ---------------------------------------
const MOTE_COUNT = 8;

/** One mote's orbit state at loop phase (closed-form, so every turn completes an integer number per loop). */
export function moteAt(index, phase) {
  const spin = (index % 2 ? 1 : -1) * (index % 3 ? 1 : 2);
  const a0 = (index * TAU) / 8;
  const radius = 19 + (index % 3) * 2;
  const a = phase * TAU * spin + a0;
  return {
    spin,
    a,
    radius,
    offset: { x: Math.cos(a) * radius * 0.75, y: Math.sin(a) * radius * 0.35, z: Math.sin(a) * 6 },
  };
}

/** Complete eyeball state at effect-local time t (the single source of truth for drawing and telemetry). */
export function stateAt(t, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const clock = phaseTime(t, S);
  const phase = clock / DURATION;
  const body = bodyPointAt(phase);
  const look = lookAt(clock);
  const lid = lidAt(clock);
  return {
    clock,
    phase,
    body,
    x: body.x,
    y: body.y,
    z: body.z,
    ground: { x: body.x, y: body.y },
    bodyWorld: { x: body.x, y: body.y, z: body.z },
    look,
    lid,
    open: 1 - lid,
    snap: snapAt(clock),
    veins: veinsOf(S),
    nerve: nerveAt(phase, body),
  };
}

// ---- palette (upstream sclera / flesh / iris ramps, resampled by fitPalette) ---------------------
const SCLERA = fitPalette(original.meta.options.palette, 6);
const FLESH = fitPalette(original.meta.options.flesh, 5);
const IRIS = fitPalette(original.meta.options.iris, 5);
const VEIN = "#c42a3a";

// ---- drawing: the eyeball -----------------------------------------------------------------------
const lit = (x, y, k) => Math.hypot(-4 + (x + 4) / k, -4.5 + (y + 4.5) / k) <= R;
const flit = (x, y, k) => Math.hypot(-4 + (x + 4) / k, -5 + (y + 5) / k) <= R + 0.6;

/** The eyeball sprite, upright at design position (X, Y); motes are projected through `project`. */
function drawEye(ctx, project, X, Y, state) {
  const { lx, ly } = state.look;
  const L = state.lid;
  // the sclera: a wet sphere lit from the top-left, pinker in its shadow
  for (let cy = -R - 1; cy <= R + 1; cy += 1) {
    for (let cx = -R - 1; cx <= R + 1; cx += 1) {
      const x = cx + 0.5;
      const y = cy + 0.5;
      if (Math.hypot(x, y) > R) continue;
      const color = !(Math.hypot(x + 2, y + 2.2) <= R) ? SCLERA[2] : lit(x, y, 0.5) ? SCLERA[5] : lit(x, y, 0.8) ? SCLERA[4] : SCLERA[3];
      px(ctx, X + cx, Y + cy, color);
    }
  }
  // veins ride the eyeball as it turns
  for (const points of state.veins) {
    const shifted = points.map(([x, y]) => {
      const k = 0.35 * (1 - Math.hypot(x, y) / R);
      return [x + lx * k, y + ly * k];
    });
    for (let i = 1; i < shifted.length; i += 1) {
      linePx(ctx, X + shifted[i - 1][0], Y + shifted[i - 1][1], X + shifted[i][0], Y + shifted[i][1], i < 2 ? VEIN : SCLERA[3], i < 2 ? 1 : 0.55);
    }
  }
  // the iris, foreshortened as it turns away; a dark ring; a green that brightens toward the pupil
  const fx = 1 - 0.32 * (Math.abs(lx) / R) ** 1.4 * 3;
  const fy = 1 - 0.32 * (Math.abs(ly) / R) ** 1.4 * 3;
  const ir = 6.4;
  const pr = 2 + 0.4 * Math.sin(state.phase * TAU * 2); // pupil pulses twice per loop
  for (let cy = Math.floor(ly - ir - 1); cy <= Math.ceil(ly + ir + 1); cy += 1) {
    for (let cx = Math.floor(lx - ir - 1); cx <= Math.ceil(lx + ir + 1); cx += 1) {
      const x = cx + 0.5;
      const y = cy + 0.5;
      const dx = (x - lx) / (ir * fx);
      const dy = (y - ly) / (ir * fy);
      const d = Math.hypot(dx, dy);
      if (d > 1 || Math.hypot(x, y) > R - 0.5) continue;
      const pupil = Math.hypot((x - lx) / fx, (y - ly) / fy);
      let color;
      if (pupil < pr) color = SCLERA[0];
      else if (d > 0.86) color = IRIS[0];
      else {
        const angle = Math.atan2(dy, dx);
        const streak = Math.sin(angle * 9 + d * 4) > 0.5;
        if (d < 0.5) color = streak ? IRIS[4] : IRIS[3];
        else if (d < 0.7) color = streak ? IRIS[3] : IRIS[2];
        else color = streak ? IRIS[2] : IRIS[1];
      }
      px(ctx, X + cx, Y + cy, color);
    }
  }
  // a fixed glint from the light, whichever way it looks
  if (L < 0.5) {
    px(ctx, X - 4, Y - 5, SCLERA[5]);
    px(ctx, X - 3, Y - 5, SCLERA[5]);
    px(ctx, X - 4, Y - 4, SCLERA[5]);
    px(ctx, X + 1, Y - 2, SCLERA[5]);
  }
  // the lids: fleshy shells over the top and bottom, the upper one sweeping down to blink
  const up = lerp(-R + 3, R * 0.42, L);
  const dn = lerp(R - 2.2, R * 0.42, L);
  for (let cy = -R - 2; cy <= R + 2; cy += 1) {
    for (let cx = -R - 2; cx <= R + 2; cx += 1) {
      const x = cx + 0.5;
      const y = cy + 0.5;
      if (Math.hypot(x, y) > R + 0.6) continue;
      const top = up + 1.8 * (x / R) ** 2;
      const bottom = dn - 1.4 * (x / R) ** 2;
      const tone = !(Math.hypot(x + 2, y + 2.2) <= R + 0.6) ? FLESH[1] : flit(x, y, 0.55) ? FLESH[4] : flit(x, y, 0.85) ? FLESH[3] : FLESH[2];
      let color = 0;
      if (y < top) color = y > top - 1.2 ? FLESH[0] : tone;
      else if (y > bottom) color = y < bottom + 1.1 ? FLESH[0] : tone === FLESH[4] ? FLESH[3] : tone;
      if (!color) continue;
      px(ctx, X + cx, Y + cy, color);
    }
  }
  ringPx(ctx, X, Y, R + 0.8, SCLERA[0], 1);
  // the iris glows, an eerie halo round the whole eye
  const open = state.open;
  glowPx(ctx, X + lx, Y + ly, 15, IRIS[3], (0.5 + 0.3 * state.snap) * open);
  glowPx(ctx, X + lx, Y + ly, 5, IRIS[4], 0.4 * open);
  glowPx(ctx, X, Y, 22, IRIS[1], 0.2);
  // motes of green light wheel round it on a tilted orbit, trailing short streaks
  for (let i = 0; i < MOTE_COUNT; i += 1) {
    const orbit = moteAt(i, state.phase);
    let previous = null;
    for (let k = 5; k >= 0; k -= 1) {
      const a = orbit.a - orbit.spin * k * 0.035;
      const world = {
        x: state.x + Math.cos(a) * orbit.radius * 0.75,
        y: state.y + Math.sin(a) * orbit.radius * 0.35,
        z: state.z + Math.sin(a) * 6,
      };
      const p = project(world);
      const behind = world.z < state.z;
      if (behind && Math.hypot(p.x - X, p.y - Y) < R + 1) {
        previous = null;
        continue;
      }
      if (previous && k > 0) linePx(ctx, previous.x, previous.y, p.x, p.y, IRIS[2], 0.4 + (5 - k) * 0.12);
      if (k === 0) {
        px(ctx, p.x, p.y, Math.sin(a) > 0 ? IRIS[4] : IRIS[3]);
        glowPx(ctx, p.x, p.y, 4, IRIS[3], 0.4);
      }
      previous = p;
    }
  }
}

// ---- drawing: the nerve / shadow / floor light --------------------------------------------------
/** The optic nerve: real world samples projected through the host camera. */
function drawNerve(ctx, project, state) {
  for (let i = 0; i < state.nerve.length; i += 1) {
    const point = state.nerve[i];
    const p = project(point);
    const u = i / (state.nerve.length - 1);
    const r = lerp(2.2, 0.7, u);
    linePx(ctx, p.x - r - 0.5, p.y, p.x + r + 0.5, p.y, FLESH[0]);
    linePx(ctx, p.x - r * 0.7, p.y, p.x + r * 0.2, p.y, u > 0.75 ? FLESH[2] : FLESH[3]);
    if (u < 0.35) px(ctx, p.x - r * 0.4, p.y, FLESH[4]);
  }
}

/** Ground shadow pinned to the eyeball's world (x, y); higher eye => smaller, softer shadow. */
function drawShadow(ctx, project, state) {
  const ground = project({ x: state.ground.x, y: state.ground.y, z: 0 });
  const high = clamp((state.z - (HOVER_Z - BOB)) / (2 * BOB));
  const rx = 12 - 2.2 * high;
  const ry = rx * 0.42;
  ellipseFill(ctx, ground.x, ground.y, rx, ry, "#0d0a12", 0.55 - 0.18 * high);
  ellipseFill(ctx, ground.x, ground.y, rx * 0.6, ry * 0.6, "#07050a", 0.4 - 0.12 * high);
}

/** Green iris light pooling on the floor, exactly under the eye (same world (x, y) as the shadow). */
function drawFloorGlow(ctx, project, state) {
  const ground = project({ x: state.ground.x, y: state.ground.y, z: 0 });
  ellipseFill(ctx, ground.x, ground.y, 12, 3.6, IRIS[2], 0.13 * state.open);
  for (let dx = -24; dx <= 24; dx += 8) {
    const point = project({ x: state.ground.x + dx, y: state.ground.y, z: 0 });
    glowPx(ctx, point.x, point.y, 7, IRIS[2], (0.06 * (1 - Math.abs(dx) / 30) + 0.02) * state.open);
  }
}

// ---- sample contract -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const state = stateAt(t, seed);
  const groundPoint = { x: state.ground.x, y: state.ground.y };
  return [
    {
      id: "eyeball-shadow",
      layer: "ground",
      groundPoint: { ...groundPoint },
      groundWorld: { x: state.ground.x, y: state.ground.y, z: 0 },
      height: state.z,
      draw(ctx, project) {
        drawShadow(ctx, project, state);
      },
    },
    {
      id: "eyeball-floor-glow",
      layer: "ground",
      groundPoint: { ...groundPoint },
      groundWorld: { x: state.ground.x, y: state.ground.y, z: 0 },
      draw(ctx, project) {
        drawFloorGlow(ctx, project, state);
      },
    },
    {
      id: "eyeball-nerve",
      layer: "world",
      groundPoint: { ...groundPoint },
      nerveWorld: state.nerve.map((point) => ({ ...point })),
      draw(ctx, project) {
        drawNerve(ctx, project, state);
      },
    },
    {
      id: "eyeball-body",
      layer: "world",
      groundPoint: { ...groundPoint },
      bodyWorld: { ...state.bodyWorld },
      shadowGround: { ...state.ground },
      height: state.z,
      gaze: { x: state.look.lx, y: state.look.ly, segment: state.look.segment },
      lid: state.lid,
      draw(ctx, project) {
        const p = project(state.bodyWorld);
        drawEye(ctx, project, Math.round(p.x), Math.round(p.y), state);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx eyeball, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg,
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    ticks: TICKS,
    durTicks: DUR_TICKS,
    hoverZ: HOVER_Z,
    bob: BOB,
    heightZ: HEIGHT_Z,
    radius: R,
    looks: LOOKS,
    looksPerLoop: LOOKS.length,
    snapTime: SNAP_TIME,
    blink: Object.freeze([1.74, 1.92]),
    motes: MOTE_COUNT,
    nerveSegments: 21,
    orbit: ORBIT,
  }),
  palette: Object.freeze({
    sclera: Object.freeze([...SCLERA]),
    flesh: Object.freeze([...FLESH]),
    iris: Object.freeze([...IRIS]),
    vein: VEIN,
  }),
  phaseTime,
  loopPhase,
  bodyPointAt,
  lookAt,
  lidAt,
  snapAt,
  nerveAt,
  moteAt,
  stateAt,
  /** Projected body point vs projected ground point at t (telemetry mirror of the returned items). */
  shadowAt(t, seed = defaultSeed) {
    const state = stateAt(t, seed);
    return { ground: { ...state.ground }, body: { ...state.bodyWorld }, z: state.z };
  },
});