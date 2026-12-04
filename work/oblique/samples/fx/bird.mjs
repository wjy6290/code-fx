// Sample — pixelfx critters/bird, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/critters/bird.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a songbird flies in place with bursts of wingbeats
// whose downstrokes lift the body, then opens its wings into a glide; its tail feathers fan out; a loose feather
// drifts off and rocks down; the blue back, rust breast, pale belly, dark cap stripe and the moonlit leading edge
// are the palette ramp the original authors with (meta.options.palette / meta.options.breast).
//
// Oblique rebuild:
//   * the "in place" hover becomes a *closed world-space figure-eight route* (x = ax sin a, y = ay sin 2a) flown on
//     the ground plane, while the real flight height z comes from the original lift curve (downstroke lifts the
//     body, the glide sinks it) mapped into world units. The sprite is drawn upright in design-canvas space at
//     project({x, y, z}) — it is a billboard, not a flattened side view;
//   * the ground shadow is its own `ground` item pinned to the same world (x, y) every frame: it shrinks and fades
//     as the bird climbs, so the vertical gap between the body projection and the shadow projection is exactly
//     z * heightZ (real height evidence, not a painted offset);
//   * the loose feather is a separate `world` item with its own drifting world point: it detaches at a fixed loop
//     phase, slides away from the route and loses height, so it sorts by its own depth and never follows the body;
//   * time is quantised to an integer-millisecond grid *before* the loop phase is taken, so frameAt(t) and
//     frameAt(t + duration) are byte-identical for any float t (the 2.4 s loop is exactly periodic);
//   * the upstream seed contract is kept: seeds other than 1 start the loop at a different phase (upstream
//     `shift()`), so a crowd of birds does not move in lockstep.
//
// The bird is ambient: it is not attached to an actor and needs no anchor queries, only the world projection.

import { TAU, clamp, fitPalette, lerp, sanitizeSeed, smooth } from "../lib/math.mjs";
import { ellipseFill, glowPx, linePx, px, style } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/critters/bird.js";

export const id = "bird";
export const name = "蓝歌雀";
export const referenceEffectId = "pixelfx:critters/bird";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 1;
export const description =
  "斜俯视歌雀：沿世界 8 字航线真实高度飞行，爆发式扇翅（每次下拍抬升身体）后展开双翼滑翔，尾羽扇开、一根松散羽毛飘走；地面影子钉在航线正下方并随高度缩小变淡；2.4s 精确循环。";

export const keyframes = Object.freeze([
  { t: 0.15, label: "振翅起飞（翼尖上抬）" },
  { t: 0.55, label: "下拍抬身 / 8 字第一瓣" },
  { t: 1.0, label: "连续扇翅爆发中段" },
  { t: 1.55, label: "收翅转滑翔" },
  { t: 1.95, label: "滑翔展翼 / 尾羽扇开" },
  { t: 2.35, label: "回到循环起点" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
//
// 1 ms grid: round((t + skew) * 1000) is taken BEFORE the modulo, and the loop length is exactly 2400 ticks,
// so tick(t + duration) = tick(t) + 2400 for any float t => frameAt(t + duration) is the same frame.
const DURATION = 2.4;
const TICKS = 1000;
const DUR_TICKS = Math.round(DURATION * TICKS);
const SEED_SKEW = 0.618; // upstream critters/_lib shift(): seed != 1 starts the loop at a different phase
const GLIDE = 1.5; // upstream: flapping 0..1.5 s, glide 1.5..2.4 s
const FLAPS = 4; // upstream wingbeats inside the flapping section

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

/** Upstream's closed hover route, promoted to a world-space figure-eight on the ground plane. */
const ORBIT = Object.freeze({ cx: -6, cy: 8, ax: 52, ay: 30 });
const HOVER_Z = 30; // resting flight height in world units
const HEIGHT_Z = 0.85; // host projection z -> screen y scale (documented scene projection)
const BOB = 3.2; // height bob amplitude

/** World ground point of the closed figure-eight route at loop phase 0..1. */
export function pathAt(phase) {
  const a = (((phase % 1) + 1) % 1) * TAU;
  return {
    x: ORBIT.cx + ORBIT.ax * Math.sin(a),
    y: ORBIT.cy + ORBIT.ay * Math.sin(2 * a),
    a,
  };
}

// ---- wing poses (upstream POSE table, points are px from the shoulder) ----------------------------
const SH = Object.freeze([1, -2]);
const POSE = Object.freeze({
  up: Object.freeze([[0, 0], [-1, -8], [-5, -15], [-8, -13.5], [-10.5, -10.5], [-11, -7], [-9, -3], [-6, 1]]),
  mid: Object.freeze([[0, 0], [-3, -2.5], [-9, -2.5], [-10.5, -0.5], [-10, 1.2], [-8.5, 2], [-7, 2.2], [-5, 2]]),
  down: Object.freeze([[0, 0], [-1, 6], [-3.5, 12], [-6, 11], [-7.5, 8.5], [-8, 6], [-7, 3], [-5, 2]]),
  fold: Object.freeze([[0, 0], [-3, -4], [-10, -5.5], [-11, -4], [-10, -2.5], [-8.5, -1], [-7, 0.5], [-5, 1.5]]),
  glide: Object.freeze([[0, 0], [-2, -5], [-7, -10], [-10, -9], [-12, -6.5], [-11.5, -3.5], [-9, -1], [-6, 1]]),
});
const mixPose = (a, b, u) => a.map(([x, y], i) => [lerp(x, b[i][0], u), lerp(y, b[i][1], u)]);
const inOutSine = (u) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(u));

const wrapTime = (t) => ((t % DURATION) + DURATION) % DURATION;

/**
 * Wing state at loop-local seconds. The original's exact recipe: four quick downstrokes (a stretched-out middle,
 * a slower folded upstroke), then an open glide that eases back to the up pose before the loop repeats.
 */
export function wingAt(t) {
  const tt = wrapTime(t);
  if (tt < GLIDE) {
    const u = ((tt / GLIDE) * FLAPS) % 1;
    if (u < 0.4) {
      const k = inOutSine(u / 0.4);
      return {
        pts: k < 0.5 ? mixPose(POSE.up, POSE.mid, k * 2) : mixPose(POSE.mid, POSE.down, k * 2 - 1),
        down: true,
        u,
        gliding: false,
      };
    }
    const k = inOutSine((u - 0.4) / 0.6);
    return {
      pts: k < 0.5 ? mixPose(POSE.down, POSE.fold, k * 2) : mixPose(POSE.fold, POSE.up, k * 2 - 1),
      down: false,
      u,
      gliding: false,
    };
  }
  const g = (tt - GLIDE) / (DURATION - GLIDE);
  const into = smooth(0, 0.15, g);
  const out = smooth(0.85, 1, g);
  return { pts: mixPose(mixPose(POSE.up, POSE.glide, into), POSE.up, out), down: false, u: 0, gliding: true };
}

/** Upstream body lift in design px (positive = body moves down): downstrokes push it up, the glide sinks it. */
export function liftAt(t) {
  const tt = wrapTime(t);
  let y = 0;
  for (let k = 0; k < 6; k += 1) if (wingAt(tt - k * 0.02).down) y -= 0.45;
  if (tt >= GLIDE) y += 2.2 * Math.sin(Math.PI * ((tt - GLIDE) / (DURATION - GLIDE)));
  return y + 1.2;
}

/** Wingbeat telemetry: integer beat index inside the flapping section, and the glide phase after it. */
export function flapBeatAt(t, seed = defaultSeed) {
  const clock = phaseTime(t, seed);
  if (clock >= GLIDE) return { gliding: true, beat: FLAPS, u: 0, down: false, cycle: 1 };
  const p = (clock / GLIDE) * FLAPS;
  const u = p % 1;
  return { gliding: false, beat: Math.floor(p), u, down: u < 0.4, cycle: p / FLAPS };
}

// ---- the loose feather ------------------------------------------------------------------------
const FEATHER_BIRTH = 0.45; // loop seconds
const FEATHER_LIFE = 1.8; // seconds, mirroring the original `if (fa < 1.8)`
const FEATHER_BORN_Z = HOVER_Z + 3.5;

/** The drifting feather, or null while it is gone. Pure function of the loop clock. */
export function featherAt(clock, seed = defaultSeed) {
  const age = (((clock - FEATHER_BIRTH) % DURATION) + DURATION) % DURATION;
  if (age >= FEATHER_LIFE) return null;
  const bornPhase = ((((clock - age) / DURATION) % 1) + 1) % 1;
  const born = pathAt(bornPhase);
  const world = {
    x: born.x - 14 * age - 3 * Math.sin(age * 5),
    y: born.y + 9 * age + 1.5 * Math.cos(age * 5) * age,
    z: Math.max(2, FEATHER_BORN_Z - 9 * age),
  };
  return {
    age,
    bornPhase,
    born,
    world,
    rock: Math.sin(age * 5) * 0.8,
    alpha: Math.min(1, (FEATHER_LIFE - age) * 2),
  };
}

/** Complete bird state at effect-local time t (the single source of truth for drawing and telemetry). */
export function stateAt(t, seed = defaultSeed) {
  const clock = phaseTime(t, seed);
  const phase = clock / DURATION;
  const path = pathAt(phase);
  const wing = wingAt(clock);
  const lift = liftAt(clock);
  const z = HOVER_Z - (lift - 1.2) / HEIGHT_Z + BOB * Math.sin(2 * path.a + 0.7);
  return {
    clock,
    phase,
    path,
    a: path.a,
    x: path.x,
    y: path.y,
    z,
    lift,
    ground: { x: path.x, y: path.y },
    bodyWorld: { x: path.x, y: path.y, z },
    wing,
    flap: flapBeatAt(t, seed),
    feather: featherAt(clock, seed),
  };
}

// ---- palette (upstream meta.options.palette / breast, resampled by fitPalette) --------------------
const BLUE = fitPalette(original.meta.options.palette, 7);
const BREAST = fitPalette(original.meta.options.breast, 4);
const BEAK = "#f0b030";
const BEAKD = "#a86a18";

// ---- drawing helpers ---------------------------------------------------------------------------

/** Scanline fill of a small screen-space polygon into whole design pixels. */
function fillPolyPx(ctx, points, color, alpha = 1) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minY = Math.min(minY, point[1]);
    maxY = Math.max(maxY, point[1]);
  }
  style(ctx, color, alpha);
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

/** Same scanline polygon fill, but each pixel is coloured by `colorAt(localX, localY)`. */
function fillPolyShade(ctx, points, colorAt) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minY = Math.min(minY, point[1]);
    maxY = Math.max(maxY, point[1]);
  }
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
      for (let x = xa; x <= xb; x += 1) px(ctx, x, y, colorAt(x, y));
    }
  }
}

const wingPoints = (wing, far) =>
  wing.pts.map(([x, y]) => [SH[0] + x - (far ? 1 : 0), SH[1] + y * (far ? 0.85 : 1) - (far ? 1 : 0)]);

/** Distance from a wing-local point to the wing's leading-edge segments (upstream `edge`). */
function edgeDistance(points, x, y) {
  let best = Infinity;
  for (let i = 1; i < 3; i += 1) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const dx = bx - ax;
    const dy = by - ay;
    const L2 = dx * dx + dy * dy || 1;
    const u = clamp(((x - ax) * dx + (y - ay) * dy) / L2);
    best = Math.min(best, Math.hypot(ax + dx * u - x, ay + dy * u - y));
  }
  return best;
}

/** One wing at screen position (X, Y); the far wing is a flat shadowed silhouette, the near one is lit. */
function drawWing(ctx, X, Y, wing, far) {
  const local = wingPoints(wing, far);
  const screen = local.map(([x, y]) => [X + x, Y + y]);
  if (far) {
    fillPolyPx(ctx, screen, BLUE[1]);
    for (let i = 3; i < 7; i += 1) {
      linePx(ctx, X + local[1][0], Y + local[1][1], X + lerp(local[1][0], local[i][0], 0.9), Y + lerp(local[1][1], local[i][1], 0.9), BLUE[0], 0.5);
    }
    return;
  }
  fillPolyShade(ctx, screen, (sx, sy) => {
    const d = edgeDistance(local, sx - X, sy - Y);
    return d < 1.2 ? BLUE[5] : d < 3 ? BLUE[4] : BLUE[3];
  });
  for (let i = 3; i < 7; i += 1) {
    linePx(ctx, X + local[1][0], Y + local[1][1], X + lerp(local[1][0], local[i][0], 0.92), Y + lerp(local[1][1], local[i][1], 0.92), BLUE[2]);
  }
}

/** The fanning tail (three feathers behind the body, their spread pulsing twice per loop). */
function drawTail(ctx, X, Y, phase) {
  const fan = 0.25 + 0.35 * Math.sin(phase * TAU * 2);
  for (let i = 0; i < 3; i += 1) {
    const angle = Math.PI + (i - 1) * fan * 0.5 + 0.1;
    const len = 9 - Math.abs(i - 1);
    const tipX = X - 7 + Math.cos(angle) * len;
    const tipY = Y - 1 + Math.sin(angle) * len;
    fillPolyPx(
      ctx,
      [[X - 7, Y - 2.4], [tipX, tipY - 1.2], [tipX, tipY + 1.2], [X - 7, Y + 0.6]],
      i === 0 ? BLUE[3] : BLUE[2],
    );
  }
}

const inBody = (x, y) => ((x + 1) / 8.5) ** 2 + (y / 5.2) ** 2 <= 1 || (x - 6.5) ** 2 + (y + 3) ** 2 <= 4.6 ** 2;

function bodyColor(x, y) {
  const top = !inBody(x, y - 2.2);
  const under = !inBody(x + 0.5, y + 1.6);
  if (y > -0.5 && x > -2.5) return under ? BREAST[1] : x > 3 && y < 2 ? BREAST[3] : BREAST[2];
  if (y > 1.5) return under ? BLUE[4] : BLUE[5];
  return top ? (x > 2 ? BLUE[5] : BLUE[4]) : y < -3.5 && x > 3 ? BLUE[4] : BLUE[3];
}

/** Body + head (upstream inBody / shade rules), beak, glinting eye and dark cap stripe. */
function drawBody(ctx, X, Y) {
  ellipseFill(ctx, X - 1, Y, 10, 6.6, BLUE[0]);
  ellipseFill(ctx, X + 6.5, Y - 3, 5.6, 5.6, BLUE[0]);
  for (let ly = -10; ly <= 7; ly += 1) {
    for (let lx = -12; lx <= 15; lx += 1) {
      const x = lx + 0.5;
      const y = ly + 0.5;
      if (!inBody(x, y)) continue;
      px(ctx, X + lx, Y + ly, bodyColor(x, y));
    }
  }
  fillPolyShade(
    ctx,
    [[X + 10.5, Y - 4.5], [X + 14.5, Y - 3], [X + 10.5, Y - 2]],
    (sx, sy) => (sy < Y - 3 ? BEAK : BEAKD),
  );
  px(ctx, X + 8, Y - 4, BLUE[0]);
  px(ctx, X + 8, Y - 5, BLUE[6]);
  px(ctx, X + 9, Y - 4, BLUE[0]);
  linePx(ctx, X + 5, Y - 7, X + 9, Y - 6.5, BLUE[2]);
}

/** The whole bird, upright at the projected body position (X, Y). */
function drawBird(ctx, X, Y, state) {
  const wing = state.wing;
  // on the downstroke a see-through echo of the wing a moment before smears the beat (upstream)
  if (wing.down && wing.u > 0.1) {
    const previous = wingAt(state.clock - 0.05);
    fillPolyPx(ctx, wingPoints(previous, false).map(([x, y]) => [X + x, Y + y]), BLUE[6], 0.42);
  }
  drawWing(ctx, X, Y, wing, true);
  drawTail(ctx, X, Y, state.phase);
  drawBody(ctx, X, Y);
  drawWing(ctx, X, Y, wing, false);
  // a little moonlight on its back
  glowPx(ctx, X + 2, Y - 6, 16, BLUE[5], 0.12);
}

/** Ground shadow: pinned to the bird's world (x, y); higher bird => smaller, softer shadow. */
function drawShadow(ctx, project, state) {
  const ground = project({ x: state.ground.x, y: state.ground.y, z: 0 });
  const high = clamp((state.z - (HOVER_Z - BOB - 4)) / (2 * BOB + 8));
  const rx = 11 - 2.6 * high;
  const ry = rx * 0.45;
  ellipseFill(ctx, ground.x, ground.y, rx, ry, "#0a0e1e", 0.55 - 0.2 * high);
  ellipseFill(ctx, ground.x, ground.y, rx * 0.62, ry * 0.62, "#05070c", 0.4 - 0.14 * high);
}

/** The loose feather, drifting in world space (its own depth slot). */
function drawFeather(ctx, project, feather) {
  const p = project({ x: feather.world.x, y: feather.world.y, z: feather.world.z });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const cos = Math.cos(feather.rock);
  const sin = Math.sin(feather.rock);
  const alpha = clamp(feather.alpha, 0, 1);
  for (let i = -2; i <= 2; i += 1) {
    px(ctx, X + i * cos, Y + i * sin * 0.8, i < 0 ? BLUE[5] : BLUE[4], alpha);
  }
  px(ctx, X + 2.6 * cos, Y + 2.6 * sin * 0.8, BLUE[3], alpha);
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
  const featherGround = state.feather
    ? { x: state.feather.world.x, y: state.feather.world.y }
    : { x: state.path.x, y: state.path.y };
  return [
    {
      id: "bird-shadow",
      layer: "ground",
      groundPoint: { ...groundPoint },
      groundWorld: { x: state.ground.x, y: state.ground.y, z: 0 },
      height: state.z,
      draw(ctx, project) {
        drawShadow(ctx, project, state);
      },
    },
    {
      id: "bird-body",
      layer: "world",
      groundPoint: { ...groundPoint },
      bodyWorld: { ...state.bodyWorld },
      shadowGround: { ...state.ground },
      height: state.z,
      flap: { ...state.flap },
      draw(ctx, project) {
        const p = project(state.bodyWorld);
        drawBird(ctx, Math.round(p.x), Math.round(p.y), state);
      },
    },
    {
      id: "bird-feather",
      layer: "world",
      groundPoint: featherGround,
      featherWorld: state.feather ? { ...state.feather.world } : null,
      height: state.feather ? state.feather.world.z : 0,
      draw(ctx, project) {
        if (state.feather) drawFeather(ctx, project, state.feather);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx bird, MIT) for the horizontal reference canvas. */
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
    glide: GLIDE,
    flaps: FLAPS,
    orbit: ORBIT,
    hoverZ: HOVER_Z,
    heightZ: HEIGHT_Z,
    bob: BOB,
    wingFrames: 4,
  }),
  palette: Object.freeze({ blue: Object.freeze([...BLUE]), breast: Object.freeze([...BREAST]) }),
  phaseTime,
  loopPhase,
  pathAt,
  wingAt,
  liftAt,
  flapBeatAt,
  featherAt,
  stateAt,
  /** Projected body point vs projected ground point at t (telemetry mirror of the returned items). */
  shadowAt(t, seed = defaultSeed) {
    const state = stateAt(t, seed);
    return { ground: { ...state.ground }, body: { ...state.bodyWorld }, z: state.z };
  },
});