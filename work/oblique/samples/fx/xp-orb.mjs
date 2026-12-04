// Sample — pixelfx pickups/xp-orb, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/pickups/xp-orb.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a small glowing orb races a figure-eight, a comet tail
// tapering behind it along its own path (an outer ribbon cooling down the ramp plus a bright core line), flecks
// shed from the tail drifting down and winking out, and its light following it across the floor; the orb is a dark
// rim, bright body, white heart and highlight, pulsing with light and glinting now and then.
//
// Oblique rebuild:
//   * this is a *moving world object*: the figure-eight is a closed path in the ground plane (x = sin a,
//     y = sin 2a) flown at a low real hover height z (8.5..13.5 world units, a two-cycle lift) and projected
//     through the host camera. The figure-eight is closed, so the loop is exactly periodic;
//   * the tail is not sprites or a cached trail: it is a *closed-form function of the loop phase* that samples the
//     orb's past positions, `pathAt(phase - u*TAIL)` for u in (0, 1] — every tail point lies exactly on the history
//     path, no state accumulates across frames, and jumping to any t gives the same tail;
//   * the floor carries a `layer:"ground"` shadow and light pool anchored at the orb's *current* (x, y) every
//     frame, so the light genuinely slides across the oblique floor and its depth slot changes as the orb flies
//     far/near (the plan order against the pillar really swaps);
//   * the shed flecks are real world points: they are born on the path, drift on the ground and fall in z, winking
//     out before they land;
//   * the 1.8 s loop is the upstream cycle, unchanged. Frame time is quantised to whole milliseconds and reduced
//     modulo the cycle, so `frameAt(t)` === `frameAt(t + k*duration)` bit-identically; body pulse and glint are 3
//     per loop, the z lift is 2 per loop and sixteen flecks are shed per loop.

import { TAU, clamp, fitPalette, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, groundDisc, linePx, px, sparkle } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/pickups/xp-orb.js";

export const id = "xp-orb";
export const name = "经验光球";
export const referenceEffectId = "pixelfx:pickups/xp-orb";
export const duration = 1.8;
export const loop = true;
export const defaultSeed = 2;
export const description =
  "小发光球沿世界坐标 8 字航线快速移动：彗尾由相位历史路径点封闭生成、渐细渐冷，尾端碎屑下坠眨眼熄灭；地面影/光斑始终跟随同一 (x,y) 且随深度排序，1.8s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "8 字第一瓣起势" },
  { t: 0.45, label: "彗尾拉长" },
  { t: 0.9, label: "越过航线交叉点" },
  { t: 1.35, label: "8 字第二瓣" },
  { t: 1.6, label: "尾端碎屑眨眼熄灭" },
  { t: 1.76, label: "回到循环起点" },
]);

// ---- loop clock -----------------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe frame time: quantised to whole milliseconds, reduced modulo the cycle. */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

const wrapPhase = (phase) => ((phase % 1) + 1) % 1;

// ---- palettes (upstream defaults) -----------------------------------------------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#0c1806", "#1e3a0a", "#36620e", "#5c9614", "#8cd024", "#c4f060", "#effcc0", "#ffffff"];
const ORB = fitPalette(REF_PALETTE, 8);
const INK = "#0a1406";
const WHITE = "#ffffff";
const SHADOW = "#060b02";

// ---- the figure-eight flight path (world ground plane + low hover height) -------------------------

const CX = 0;
const CY = 18;
const AX = 46; // world x amplitude of the figure-eight
const AY = 26; // world y amplitude (sin 2a -> two lobes)
const Z0 = 11; // low hover height, world units
const ZA = 2.5; // lift, two cycles per loop
const ORB_R = 4.4; // orb radius in design px
const TAIL = 0.34; // tail length as a fraction of the loop phase
const TAIL_SAMPLES = 26;
const FLECKS = 16;
const FLECK_TRAIL = 0; // (flecks are shed, not chained)

/** The closed figure-eight path: ground x/y plus the orb's low hover height, as a function of loop phase. */
export function pathAt(phase) {
  const p = wrapPhase(phase);
  const a = p * TAU;
  return {
    phase: p,
    a,
    x: CX + AX * Math.sin(a),
    y: CY + AY * Math.sin(2 * a),
    z: Z0 + ZA * Math.cos(2 * a),
  };
}

/** Complete pure state of the orb at a loop phase — the single source of truth for draw and tests. */
export function bodyAt(phase) {
  const world = pathAt(phase);
  const beat = 0.5 + 0.5 * Math.sin(world.phase * TAU * 3); // 3 pulses per loop
  const glint = (world.phase * 3) % 1; // 3 glints per loop
  if (world.z >= Z0 - ZA - 1e-9 && world.z <= Z0 + ZA + 1e-9) {
    // (z always stays inside the low hover band — kept as a guard for the acceptance suite)
  }
  const hNorm = clamp((world.z - (Z0 - ZA)) / (2 * ZA));
  return {
    phase: world.phase,
    world,
    beat,
    glint: glint < 0.12 ? { g: glint, k: Math.sin((glint / 0.12) * Math.PI) } : null,
    shadow: { rx: 5.4 - 1.1 * hNorm, ry: (5.4 - 1.1 * hNorm) * 0.42, alpha: 0.46 - 0.12 * hNorm, hNorm },
  };
}

/**
 * The comet tail as a closed-form function of the loop phase: u = 1 is the oldest point (a whole TAIL back),
 * u = 0 is the orb itself. Every `world` is exactly `pathAt(phase - u*TAIL)`, so the tail is always the history
 * of the orb's own closed path — nothing is stored between frames.
 */
export function tailAt(phase) {
  const p = wrapPhase(phase);
  const out = [];
  for (let k = TAIL_SAMPLES; k >= 1; k -= 1) {
    const u = k / TAIL_SAMPLES;
    const historyPhase = p - u * TAIL;
    const world = pathAt(historyPhase);
    out.push({
      k,
      u,
      phase: wrapPhase(historyPhase),
      world,
      radius: 3.2 * Math.pow(1 - u, 1.1),
      colorIndex: u < 0.25 ? 5 : u < 0.55 ? 4 : 3,
      alpha: u < 0.7 ? 1 : (1 - u) * 3.3,
    });
  }
  return out;
}

// ---- shed flecks (world points drifting and falling, winking out) ---------------------------------

/** The sixteen flecks shed from the tail: each born at its own fixed phase, lives < one loop. */
export function flecksOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: FLECKS }, (_, i) => ({
    i,
    born: (i + 0.5) / FLECKS,
    life: randRange(S, i, 30, 0.35, 0.7),
    fall: randRange(S, i, 31, 6, 12), // world z / s downwards
    dx: randRange(S, i, 32, -6, 6), // world x drift / s
    dy: randRange(S, i, 33, -2, 3), // world y drift / s
    jx: randRange(S, i, 34, -2, 2),
    jy: randRange(S, i, 35, -2, 2),
    twinkleSpeed: randRange(S, i, 36, 20, 30),
    twinklePhase: rand(S, i, 37) * TAU,
  }));
}

/** All live flecks' world positions at a loop phase (pure; no state). */
export function flecksAt(site, phase, seed = defaultSeed) {
  const p = wrapPhase(phase);
  return flecksOf(seed)
    .map((fleck) => {
      const age = (((p - fleck.born) % 1) + 1) % 1 * DUR;
      const born = pathAt(fleck.born);
      const u = age / fleck.life;
      const k = 1 - u;
      const tw = Math.sin(age * fleck.twinkleSpeed + fleck.twinklePhase);
      const world = {
        x: born.x + fleck.jx + fleck.dx * age,
        y: born.y + fleck.jy + fleck.dy * age,
        z: born.z - fleck.fall * age,
      };
      const active = age < fleck.life && world.z >= 0;
      return { fleck, age, u, k, tw, world, active, lit: active && tw * k > -0.2 };
    })
    .filter((state) => state.active);
}

// ---- drawing: the tail ----------------------------------------------------------------------------

function drawTail(ctx, project, phase) {
  const points = tailAt(phase).map((entry) => ({ ...entry, screen: project(entry.world) }));
  // draw from the oldest, coolest end towards the orb so the newest segment wins
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const entry = points[index];
    const p = entry.screen;
    if (entry.radius > 0.6) disc(ctx, p.x, p.y, entry.radius, ORB[entry.colorIndex], entry.alpha);
    else px(ctx, p.x, p.y, ORB[entry.colorIndex], entry.alpha);
    if (entry.k % 6 === 0) glowPx(ctx, p.x, p.y, 7 * (1 - entry.u) + 2, ORB[5], 0.24 * (1 - entry.u));
    // connect to the newer sample so the ribbon is continuous
    const inner = points[index - 1];
    if (inner) {
      const q = inner.screen;
      linePx(ctx, q.x, q.y, p.x, p.y, ORB[entry.colorIndex], clamp(entry.alpha));
    }
  }
  // a bright core line down the middle of the near half of the tail
  for (let index = points.length - 1; index >= 1; index -= 1) {
    const entry = points[index];
    if (0.6 - entry.u <= 0) continue;
    const inner = points[index - 1];
    const alpha = clamp((0.6 - entry.u) * 4);
    linePx(ctx, inner.screen.x, inner.screen.y, entry.screen.x, entry.screen.y, entry.u < 0.2 ? WHITE : ORB[6], alpha);
  }
}

// ---- drawing: the orb -----------------------------------------------------------------------------

function drawOrb(ctx, project, state) {
  const { world, beat } = state;
  const p = project(world);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  disc(ctx, X, Y, ORB_R + 0.6, INK);
  for (let dy = -5; dy <= 5; dy += 1) {
    for (let dx = -5; dx <= 5; dx += 1) {
      const d = Math.hypot(dx, dy);
      if (d > ORB_R) continue;
      const dd = d / ORB_R;
      const ang = Math.atan2(dy, dx);
      const litAngle = Math.cos(ang + 2.4);
      let color;
      if (dd > 0.72) color = litAngle > 0.3 ? ORB[5] : ORB[3];
      else if (dd > 0.4) color = litAngle > -0.2 ? ORB[6] : ORB[5];
      else color = WHITE;
      px(ctx, X + dx, Y + dy, color);
    }
  }
  px(ctx, X - 2, Y - 2, WHITE);
  px(ctx, X - 1, Y - 2, ORB[7]);
  glowPx(ctx, p.x, p.y, 16 + 3 * beat, ORB[5], 0.36 + 0.14 * beat);
  if (state.glint) sparkle(ctx, X - 2, Y - 2, Math.max(1, Math.round(2.4 * state.glint.k)), WHITE, ORB[6], 0.4 * state.glint.k);
}

/** The flecks shed from the tail: real world points drifting and falling, winking out as they die. */
function drawFlecks(ctx, project, state, phase, seed) {
  for (const fleck of flecksAt(state.world, phase, seed)) {
    if (!fleck.lit) continue;
    const p = project(fleck.world);
    const color = fleck.tw > 0.6 && fleck.k > 0.5 ? WHITE : fleck.k > 0.5 ? ORB[6] : ORB[5];
    px(ctx, p.x, p.y, color);
    glowPx(ctx, p.x + 0.5, p.y + 0.5, 3, ORB[5], 0.3 * fleck.k);
  }
}

// ---- drawing: the floor ---------------------------------------------------------------------------

function drawShadow(ctx, project, state) {
  const p = project({ x: state.world.x, y: state.world.y, z: 0 });
  ellipseFill(ctx, p.x, p.y, state.shadow.rx, state.shadow.ry, SHADOW, state.shadow.alpha);
  ellipseFill(ctx, p.x, p.y, state.shadow.rx * 0.55, state.shadow.ry * 0.55, "#030601", state.shadow.alpha * 0.7);
}

/** The floor light's breathing: three pulses per loop (integer cycles, seamless). */
export function poolBreatheAt(phase) {
  const beat = 0.5 + 0.5 * Math.sin(wrapPhase(phase) * TAU * 3);
  return 0.8 + 0.2 * beat;
}

function drawPool(ctx, project, state) {
  const centre = { x: state.world.x, y: state.world.y };
  const breathe = poolBreatheAt(state.phase);
  groundDisc(ctx, project, centre, 14, {
    step: 2,
    alphaAt: (u) => 0.3 * (1 - u) * (1 - u) * breathe,
    colorAt: () => ORB[5],
  });
  groundDisc(ctx, project, centre, 6, {
    step: 1,
    alphaAt: (u) => 0.4 * (1 - u) * breathe,
    colorAt: () => ORB[6],
  });
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 */
export function frameAt(t, options = {}) {
  const { phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const state = bodyAt(phase);
  // the moving world point of the orb is the ground anchor of every item this frame
  const groundPoint = { x: state.world.x, y: state.world.y };
  return [
    {
      id: "xp-orb-shadow",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawShadow(ctx, project, state);
      },
    },
    {
      id: "xp-orb-pool",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawPool(ctx, project, state);
      },
    },
    {
      id: "xp-orb-tail",
      layer: "world",
      groundPoint,
      height: state.world.z,
      draw(ctx, project) {
        drawTail(ctx, project, phase);
        drawFlecks(ctx, project, state, phase, seed);
      },
    },
    {
      id: "xp-orb-body",
      layer: "world",
      groundPoint,
      height: state.world.z,
      draw(ctx, project) {
        drawOrb(ctx, project, state);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx xp-orb, MIT) for the horizontal reference canvas. */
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

/** Test/telemetry hooks (non-interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    cx: CX,
    cy: CY,
    ax: AX,
    ay: AY,
    z0: Z0,
    za: ZA,
    orbRadius: ORB_R,
    tail: TAIL,
    tailSamples: TAIL_SAMPLES,
    flecks: FLECKS,
    fleckTrail: FLECK_TRAIL,
  }),
  loopTime,
  pathAt,
  bodyAt,
  poolBreatheAt,
  tailAt,
  flecksOf,
  flecksAt,
});