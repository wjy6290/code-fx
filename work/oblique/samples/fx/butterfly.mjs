// Sample — pixelfx critters/butterfly, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/critters/butterfly.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: an iridescent butterfly wanders a closed loop in two
// bursts of quick wingbeats (which lift it) separated by open-winged glides (which let it sink); its fore/hind
// wings carry dark veins, a black apex dotted white on the forewing and a gold eyespot on the hindwing; it sheds
// a twinkling trail of glowing dust. Palette + spots come from upstream meta.options.palette / meta.options.spots.
//
// Oblique rebuild:
//   * the wander loop is promoted to a *closed world-space route* (x = ax sin a + wobble sin 3a, y = ay sin 2a +
//     phase offset) flown on the ground plane; the original's screen-space "lift" during bursts is mapped into a
//     real world height z, so the sprite at project({x, y, z}) genuinely floats above the floor and changes its
//     distance to the camera along the route;
//   * two separate ground items are pinned to the same world (x, y): a soft shadow (shrinks/fades as it rises)
//     and a faint blue wing-light pool. The projected body-vs-shadow Y gap is exactly z * heightZ;
//   * the glowing dust is its own `world` item, each mote a pure function of (loop phase, seed): it is born on the
//     butterfly's historical route point `pathAt(bornPhase)`, drifts behind/below it and twinkles out — never a
//     screen-space trail;
//   * the upstream burst table is kept verbatim (0..0.95 s and 1.5..2.55 s of flapping, open-wing glides in
//     between) and each burst's whole number of wingbeats (round((b-a)*6.3) = 6 and 7, 13 per loop) makes the
//     flap cadence loop-closed; time is quantised to the 1 ms grid before the phase is taken so
//     frameAt(t) === frameAt(t + duration) exactly for any float t.

import { TAU, clamp, fitPalette, mixHex, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { ellipseFill, glowPx, linePx, px } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/critters/butterfly.js";

export const id = "butterfly";
export const name = "虹彩蝶";
export const referenceEffectId = "pixelfx:critters/butterfly";
export const duration = 3.2;
export const loop = true;
export const defaultSeed = 1;
export const description =
  "斜俯视虹彩蝶：沿世界闭合航线游荡，快速扇翅爆发与张翅滑翔交替（爆发时真实抬升），虹彩蓝翅带脉络/白斑/金眼斑，身后洒下闪烁光尘；地面影子与蓝光池钉在正下方；3.2s 精确循环。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "第一段扇翅爆发起手" },
  { t: 0.65, label: "爆发中段 / 真实抬升" },
  { t: 1.2, label: "张翅滑翔（展开双翼）" },
  { t: 1.7, label: "第二段扇翅爆发" },
  { t: 2.4, label: "再次滑翔 / 光尘拖尾" },
  { t: 3.1, label: "回到循环起点" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const DURATION = 3.2;
const TICKS = 1000;
const DUR_TICKS = Math.round(DURATION * TICKS);
const SEED_SKEW = 0.618; // upstream critters/_lib shift(): seed != 1 starts the loop at a different phase
const BURSTS = Object.freeze([[0, 0.95], [1.5, 2.55]]); // upstream flapping windows, seconds
const FLAP_HZ = 6.3; // upstream burst cadence
const HEIGHT_Z = 0.85; // host projection z -> screen y scale (documented scene projection)

const wrapTime = (t) => ((t % DURATION) + DURATION) % DURATION;

/** Whole wingbeats inside one burst (upstream round((b - a) * 6.3)) — an integer by construction. */
export function burstBeats(a, b) {
  return Math.round((b - a) * FLAP_HZ);
}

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

// ---- closed world route + real flight height ----------------------------------------------------
const ROUTE = Object.freeze({ cx: -8, cy: 10, ax: 46, ay: 26, wobble: 8 });
const HOVER_Z = 25;

/** World ground point of the closed wandering route at loop phase 0..1 (a lopsided figure-eight). */
export function pathAt(phase) {
  const a = (((phase % 1) + 1) % 1) * TAU;
  return {
    x: ROUTE.cx + ROUTE.ax * Math.sin(a) + ROUTE.wobble * Math.sin(3 * a),
    y: ROUTE.cy + ROUTE.ay * Math.sin(2 * a + 0.4),
    a,
  };
}

/** Upstream burst lift in design px (negative = the body rises while it beats). */
export function liftAt(clock) {
  let lift = 0;
  for (const [start, end] of BURSTS) lift += -3 * Math.sin(Math.PI * clamp((clock - start) / (end - start)));
  return lift;
}

/**
 * Wing fold at loop-local seconds: 1 = flat open, 0 = edge-on. Quick wingbeats inside the bursts, held open
 * during the glide sections. `flapAt` also exposes the whole-beat cycle counter used by the tests.
 */
export function flapAt(t) {
  const clock = wrapTime(t);
  let done = 0;
  for (let i = 0; i < BURSTS.length; i += 1) {
    const [start, end] = BURSTS[i];
    const n = burstBeats(start, end);
    if (clock >= start && clock < end) {
      const phase = ((clock - start) / (end - start)) * n;
      return { bursting: true, burstIndex: i, n, phase, cycle: done + phase, fold: 0.14 + 0.86 * (0.5 + 0.5 * Math.cos(phase * TAU)) };
    }
    done += n;
  }
  return { bursting: false, burstIndex: -1, n: 0, phase: 0, cycle: done, fold: 1 };
}

/** Wing fold only (upstream `fold(t)`). */
export function foldAt(t) {
  return flapAt(t).fold;
}

// ---- the glowing dust trail ---------------------------------------------------------------------
const DUST_COUNT = 18;

/**
 * The dust trail at loop-local seconds. Every mote is a pure function of (clock, seed): it is born once per loop
 * on the butterfly's historical route point, drifts down behind it for `life` seconds and twinkles out.
 */
export function dustAt(clock, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < DUST_COUNT; i += 1) {
    const life = randRange(S, i, 1, 0.9, 1.7);
    const offset = rand(S, i, 2);
    const age = (((clock - offset * DURATION) % DURATION) + DURATION) % DURATION;
    if (age >= life) continue;
    const bornClock = (((clock - age) % DURATION) + DURATION) % DURATION;
    const born = pathAt(bornClock / DURATION);
    const bornZ = HOVER_Z - liftAt(bornClock) / HEIGHT_Z + 1.5 * Math.sin(2 * born.a);
    const k = age / life;
    const twinkle = 0.5 + 0.5 * Math.sin(age * 11 + i * 2.1);
    out.push({
      index: i,
      age,
      life,
      k,
      bornPhase: bornClock / DURATION,
      born: { x: born.x, y: born.y, z: bornZ },
      world: {
        x: born.x + randRange(S, i, 3, -9, 9) + Math.sin(age * 3 + i) * 1.5,
        y: born.y + randRange(S, i, 4, -4, 8) * 0.6 + 2.2 * age,
        z: Math.max(2, bornZ - 8.5 * age - 1.4 * age * age),
      },
      twinkle,
      alpha: clamp(Math.min(1, k * 8) * (1 - k), 0, 1),
      color: twinkle > 0.7 ? null : rand(S, i, 5) < 0.3 ? "spot" : "wing",
    });
  }
  return out;
}

/** Complete butterfly state at effect-local time t (the single source of truth for drawing and telemetry). */
export function stateAt(t, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const clock = phaseTime(t, S);
  const phase = clock / DURATION;
  const path = pathAt(phase);
  const lift = liftAt(clock);
  const z = HOVER_Z - lift / HEIGHT_Z + 1.5 * Math.sin(2 * path.a);
  const flap = flapAt(clock);
  return {
    clock,
    phase,
    path,
    a: path.a,
    x: path.x,
    y: path.y,
    z,
    lift,
    fold: flap.fold,
    flap,
    ground: { x: path.x, y: path.y },
    bodyWorld: { x: path.x, y: path.y, z },
    dust: dustAt(clock, S),
  };
}

// ---- palette (upstream palette + spot ramp, resampled by fitPalette) ------------------------------
const WING = fitPalette(original.meta.options.palette, 7);
const SPOT = fitPalette(original.meta.options.spots, 4);

// ---- wing geometry + pattern (upstream FORE / HIND / wingColor) -----------------------------------
const FORE = Object.freeze([[0, -1], [3, -6], [8, -11], [13, -12.5], [16.5, -10.5], [16.5, -6], [13, -1.5], [7, 1], [2, 1.5]]);
const HIND = Object.freeze([[0, 1], [6, 1.5], [11, 4], [12.5, 8.5], [10.5, 12.5], [6.5, 13.5], [3, 11], [0.5, 6]]);
const APEX_SPOTS = Object.freeze([[13.2, -10.2], [15.2, -8.4], [14.6, -5.6], [11.6, -11.4]]);

const inPoly = (points, x, y) => {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

const edgeDist = (points, x, y) => {
  let best = Infinity;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [ax, ay] = points[j];
    const [bx, by] = points[i];
    const dx = bx - ax;
    const dy = by - ay;
    const L2 = dx * dx + dy * dy || 1;
    const u = clamp(((x - ax) * dx + (y - ay) * dy) / L2);
    best = Math.min(best, Math.hypot(ax + dx * u - x, ay + dy * u - y));
  }
  return best;
};

/** Upstream `wingColor`: iridescent ramp, dark veins, white apex dots, gold hindwing eyespot. */
function wingColor(hind, u, v) {
  const points = hind ? HIND : FORE;
  const edge = edgeDist(points, u, v);
  const radius = Math.hypot(u, v);
  const angle = Math.atan2(v, u);
  if (edge < 1) return WING[0];
  if (!hind) {
    if (u + v * -0.45 > 14.2 || (radius > 12.5 && v < -4)) {
      for (const [sx, sy] of APEX_SPOTS) if (Math.hypot(u - sx, v - sy) < 0.9) return WING[6];
      return WING[0];
    }
  } else {
    if (edge < 2 && radius > 8) return Math.sin(angle * 10) > 0.5 ? WING[5] : WING[1];
    const d = Math.hypot(u - 7.6, v - 9.4);
    if (d < 0.7) return WING[6];
    if (d < 1.4) return WING[0];
    if (d < 2.2) return SPOT[2];
  }
  for (const va of hind ? [0.5, 1.0, 1.45] : [-1.2, -0.75, -0.3]) if (Math.abs(angle - va) * radius < 0.45 && radius > 3.5) return WING[1];
  if (radius < 3) return WING[2];
  if (radius < 6) return WING[3];
  if (!hind && edge < 2.4 && v < -3) return WING[5];
  return WING[4];
}

/** One side's wing pair, shaded pixel by pixel in design space (folded by `fold`, far side dimmed). */
function drawWings(ctx, X, Y, side, fold) {
  for (const hind of [true, false]) {
    const points = hind ? HIND : FORE;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [u, v] of points) {
      const lx = side * (1 + u * fold);
      minX = Math.min(minX, lx);
      maxX = Math.max(maxX, lx);
      minY = Math.min(minY, v);
      maxY = Math.max(maxY, v);
    }
    for (let ly = Math.floor(minY); ly <= Math.ceil(maxY); ly += 1) {
      for (let lx = Math.floor(minX); lx <= Math.ceil(maxX); lx += 1) {
        if (Math.sign(lx + 0.001) !== side) continue;
        const u = (Math.abs(lx) - 1) / fold;
        if (u < 0) continue;
        const v = ly + 0.5;
        if (!inPoly(points, u, v)) continue;
        let color = wingColor(hind, u, v);
        // folding up, the far side of each wing turns away from the light (upstream fold shading)
        if (fold < 0.5 && color !== WING[0]) color = mixHex(color, WING[1], (0.5 - fold) * 1.6);
        // the left pair flies on the far side of the body: a touch less lit
        if (side < 0 && color !== WING[0]) color = mixHex(color, WING[1], 0.22);
        px(ctx, X + lx, Y + ly, color);
      }
    }
  }
}

/** Fuzzy thorax, tapering abdomen, round head and curled antennae with bright tips (upstream body recipe). */
function drawButterflyBody(ctx, X, Y) {
  ellipseFill(ctx, X, Y + 0.5, 2.6, 3.8, WING[0]);
  ellipseFill(ctx, X, Y + 0.5, 1.9, 3.0, WING[1]);
  px(ctx, X - 1, Y - 1, WING[3]);
  px(ctx, X, Y, WING[2]);
  for (let y = 3; y <= 10; y += 1) {
    px(ctx, X - 1, Y + y, y < 6 ? WING[2] : WING[1]);
    if (y < 8) px(ctx, X, Y + y, WING[1]);
  }
  px(ctx, X - 1, Y - 3, WING[3]);
  px(ctx, X, Y - 3, WING[2]);
  px(ctx, X - 1, Y - 4, WING[2]);
  px(ctx, X, Y - 4, WING[1]);
  for (const side of [-1, 1]) {
    const tipX = X + side * 4 - (side > 0 ? 0 : 1);
    const tipY = Y - 9.5;
    linePx(ctx, X + (side > 0 ? 0 : -1), Y - 5, tipX, tipY, WING[2]);
    px(ctx, tipX, tipY, WING[6]);
  }
}

/** The whole butterfly, upright at the projected body position (X, Y). */
function drawButterfly(ctx, X, Y, state) {
  const fold = state.fold;
  drawWings(ctx, X, Y, -1, fold); // far pair
  drawButterflyBody(ctx, X, Y);
  drawWings(ctx, X, Y, 1, fold); // near pair
  // the wings shine: soft blue light around it, brighter when they open
  glowPx(ctx, X, Y, 20, WING[4], 0.14 + 0.12 * fold);
  glowPx(ctx, X, Y, 8, WING[5], 0.12 + 0.1 * fold);
}

/** The glowing dust motes, each at its own drifted world point (world projection, not screen offsets). */
function drawDust(ctx, project, dust) {
  for (const mote of dust) {
    if (mote.alpha <= 0.02) continue;
    const p = project(mote.world);
    const color = mote.color === null ? WING[6] : mote.color === "spot" ? SPOT[2] : WING[5];
    const tw = mote.twinkle;
    px(ctx, p.x, p.y, color, mote.alpha);
    if (tw > 0.5) glowPx(ctx, p.x, p.y, 2.6, WING[4], 0.16 * mote.alpha * tw);
  }
}

/** Ground shadow pinned to the butterfly's world (x, y); higher butterfly => smaller, softer shadow. */
function drawShadow(ctx, project, state) {
  const ground = project({ x: state.ground.x, y: state.ground.y, z: 0 });
  const high = clamp((state.z - (HOVER_Z - 4)) / 10);
  const rx = 9 - 2 * high;
  const ry = rx * 0.45;
  ellipseFill(ctx, ground.x, ground.y, rx, ry, "#0b0f24", 0.5 - 0.18 * high);
  ellipseFill(ctx, ground.x, ground.y, rx * 0.6, ry * 0.6, "#05060c", 0.34 - 0.12 * high);
}

/** Faint blue wing-light pool on the floor, exactly under the butterfly (same world (x, y) as the shadow). */
function drawLightPool(ctx, project, state) {
  const ground = project({ x: state.ground.x, y: state.ground.y, z: 0 });
  const open = state.fold;
  ellipseFill(ctx, ground.x, ground.y, 7 + 4 * open, 2.4 + 1.2 * open, WING[3], 0.1 + 0.06 * open);
  glowPx(ctx, ground.x, ground.y, 5 + 2 * open, WING[4], 0.08 + 0.05 * open);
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
      id: "butterfly-shadow",
      layer: "ground",
      groundPoint: { ...groundPoint },
      groundWorld: { x: state.ground.x, y: state.ground.y, z: 0 },
      height: state.z,
      draw(ctx, project) {
        drawShadow(ctx, project, state);
      },
    },
    {
      id: "butterfly-light-pool",
      layer: "ground",
      groundPoint: { ...groundPoint },
      groundWorld: { x: state.ground.x, y: state.ground.y, z: 0 },
      draw(ctx, project) {
        drawLightPool(ctx, project, state);
      },
    },
    {
      id: "butterfly-body",
      layer: "world",
      groundPoint: { ...groundPoint },
      bodyWorld: { ...state.bodyWorld },
      shadowGround: { ...state.ground },
      height: state.z,
      fold: state.fold,
      flap: { ...state.flap },
      draw(ctx, project) {
        const p = project(state.bodyWorld);
        drawButterfly(ctx, Math.round(p.x), Math.round(p.y), state);
      },
    },
    {
      id: "butterfly-dust",
      layer: "world",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        drawDust(ctx, project, state.dust);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx butterfly, MIT) for the horizontal reference canvas. */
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
    bursts: BURSTS,
    flapHz: FLAP_HZ,
    beatsPerBurst: Object.freeze(BURSTS.map(([a, b]) => burstBeats(a, b))),
    totalBeats: BURSTS.reduce((sum, [a, b]) => sum + burstBeats(a, b), 0),
    route: ROUTE,
    hoverZ: HOVER_Z,
    heightZ: HEIGHT_Z,
    dustCount: DUST_COUNT,
  }),
  palette: Object.freeze({ wing: Object.freeze([...WING]), spot: Object.freeze([...SPOT]) }),
  phaseTime,
  loopPhase,
  pathAt,
  liftAt,
  flapAt,
  foldAt,
  burstBeats,
  dustAt,
  stateAt,
  /** Projected body point vs projected ground point at t (telemetry mirror of the returned items). */
  shadowAt(t, seed = defaultSeed) {
    const state = stateAt(t, seed);
    return { ground: { ...state.ground }, body: { ...state.bodyWorld }, z: state.z };
  },
});