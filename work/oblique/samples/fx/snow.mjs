// Sample — pixelfx weather/snow, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/weather/snow.js` at 5294518c (byte-identical vendored copy under
// ../vendor/pixelfx/; MIT, upstream in turn adapts Sprite Fusion's open-source snow).
//
// Beats kept from the original:
//   * snow at three depths falling at their own speeds in a gusty breeze: far specks that thin out in the air,
//     drifting flakes, and big near crystals with six arms, side nubs and a cold glow that SPIN as they fall;
//   * some flakes settle: they lie on the drift for the rest of their fall-time and fade (melt) away there;
//   * a lumpy snow drift on the floor with a white lit crest, blue shade below and glints that twinkle;
//   * the 12 s period is kept unchanged: every gust, sway, fall count and spin is a whole number of cycles.
//
// Oblique rebuild:
//   * the snowfall is REAL WORLD SPACE: every flake owns a 2-D landing point on the visible ground and falls
//     along world z above it (z only raises the projected screen position), so the camera actually sees snow
//     landing at oblique world points — never a screen-space sheet pasted on;
//   * three genuine depths: a far `layer:"world"` sheet anchored in the back band (sorts behind every actor), a
//     middle `layer:"world"` sheet whose flakes land on the drift, and the near crystals as an `layer:"screen"`
//     item (painted after all world entries, i.e. in front of the actors) whose melt drops are still placed with
//     the host projection;
//   * the drift is a `layer:"world"` snow bank standing on a real world depth band: its lit crest is re-derived
//     every frame from `project({x, yBack(x), zSurf(x, t)})`, it ACCUMULATES and MELTS with the loop phase
//     (zSurf carries a whole-cycle wave), and settled flakes rest exactly on its surface at their own landing x;
//   * time is quantised to a 1 ms grid before the loop phase, so frameAt(t) === frameAt(t + 12) exactly.

import { TAU, clamp, fitPalette, lerp, rand, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, px, rect } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/weather/snow.js";

export const id = "snow";
export const name = "斜俯视落雪";
export const referenceEffectId = "pixelfx:weather/snow";
export const duration = 12;
export const loop = true;
export const defaultSeed = 6;
export const description =
  "斜俯视三层深雪：远景/中景雪幕是带真实落点的世界雪，近景大晶体在 screen 层旋转发光；雪花落到真实世界雪堆上堆积、闪光并融化；雪堆随循环相位累积/消融；阵风与所有下落每循环整数次，12 秒精确循环。";

export const keyframes = Object.freeze([
  { t: 0.7, label: "阵风起，远景雪点最密" },
  { t: 2.5, label: "中景雪片旋落、开始落到雪堆" },
  { t: 4.8, label: "近景大晶体旋转最亮" },
  { t: 7.1, label: "雪堆相位最高（累积）" },
  { t: 9.6, label: "雪堆回落、落雪融化消失" },
  { t: 11.4, label: "接缝前回到相位起点" },
]);

// ---- timeline (exact loop phase) ---------------------------------------------------------------

const DUR = 12;
const STEPS = 12000; // 1 ms grid
const mod = (v, m) => ((v % m) + m) % m;

/** Normalised loop phase in [0, 1) for effect-local time `t`, quantised to a 1 ms grid. */
export function loopPhase(t) {
  const q = Math.round((Number.isFinite(t) ? t : 0) * 1000);
  const wrapped = ((q % STEPS) + STEPS) % STEPS;
  return wrapped / STEPS;
}

// ---- palette (upstream default snow ramp) ------------------------------------------------------

const RAMP = fitPalette(original.meta.options.palette, 8);
const WHITE = RAMP[7];

// ---- the three depths --------------------------------------------------------------------------
//
// x/y: the ground band a layer's flakes land in; zTop: how high above the floor a fall starts (world units);
// m: whole falls per 12 s loop (integer -> seamless); air: share of a fall spent in the air (the rest lies on
// the drift and melts); wind/sway/gust: upstream's breeze numbers, re-used in world units.
const FAR = Object.freeze({
  id: "snow-far",
  n: 230,
  m: [1, 2],
  air: 1,
  x: [-158, 158],
  y: [-118, -70],
  zTop: 78,
  wind: 3,
  sway: [1, 3],
  gustFactor: 0.4,
  salt: 13,
  anchorY: -118,
});
const MID = Object.freeze({
  id: "snow-mid",
  n: 120,
  m: [2, 3],
  air: 0.8,
  x: [-158, 158],
  y: [-6, 46],
  zTop: 96,
  wind: 6,
  sway: [3, 7],
  gustFactor: 0.7,
  salt: 29,
  anchorY: -40, // the sheet sorts by its far edge, so it stays behind every actor
});
const NEAR = Object.freeze({
  id: "snow-near-crystal",
  n: 18,
  m: [2, 3],
  air: 0.74,
  x: [-150, 150],
  y: [16, 48],
  zTop: 150,
  wind: 9,
  sway: [8, 15],
  gustFactor: 1,
  salt: 47,
});

// upstream's global gust: a whole number of cycles per loop, so it closes at the seam
function gustAt(phase) {
  const p = mod(phase, 1);
  return 10 * Math.sin(TAU * p + 0.6) + 4 * Math.sin(TAU * 2 * p + 2.1);
}

// ---- the drift (a real world snow bank that accumulates and melts) ------------------------------

/** Back (far) edge of the snow bank at world x: the lit crest line. */
function driftBack(x) {
  return -12 + 2.4 * Math.sin(x * 0.031 + 1.1) + 1.1 * Math.sin(x * 0.11 + 0.5);
}

/** Snow surface height above the floor at the crest of world x; the whole surface rises and melts per loop. */
function driftSurfaceZ(x, phase) {
  return clamp(
    4.2 + 1.1 * Math.sin(x * 0.045 + 1.3) + 0.7 * Math.sin(x * 0.12 + 0.4) + 2.4 * Math.sin(TAU * phase + x * 0.006),
    0.8,
    9,
  );
}

/** Snow surface height `dy` world units in front of the crest at world x (the slope the flakes rest on). */
function driftZAt(x, dy, phase) {
  return Math.max(0.35, driftSurfaceZ(x, phase) - dy * 0.115);
}

const driftGlintDefs = (seed) =>
  Array.from({ length: 18 }, (_, i) => {
    const base = seed + 71;
    return {
      i,
      x: -156 + rand(base, i, 1) * 312,
      dy: 4 + rand(base, i, 2) * 64,
      cycles: 1 + Math.floor(rand(base, i, 3) * 3),
      phase: rand(base, i, 4) * TAU,
      size: rand(base, i, 5) < 0.35 ? 2 : 1,
    };
  });

function glintsAt(phase, seed, project) {
  const out = [];
  for (const def of driftGlintDefs(seed)) {
    const tw = Math.sin(TAU * def.cycles * phase + def.phase);
    if (tw <= 0.55) continue;
    const back = driftBack(def.x);
    const world = { x: def.x, y: back + def.dy, z: driftZAt(def.x, def.dy, phase) };
    out.push({ i: def.i, tw, world, screen: project ? project(world) : null, size: def.size });
  }
  return out;
}

// ---- one flake's closed fall state -------------------------------------------------------------

/**
 * A flake's state at loop phase p. The fall is a closed function: `m` whole falls per loop, the fall index j
 * only picks that fall's own landing point and motion randoms (so every loop repeats exactly), and the "rest"
 * after touch-down is a phase difference, never accumulated state.
 */
function flakeState(layer, slot, p, seed) {
  const base = seed + layer.salt;
  const m = layer.m[0] + Math.floor(rand(base, slot, 72) * (layer.m[1] - layer.m[0] + 1));
  const s = p * m + rand(base, slot, 71);
  const k = Math.floor(s);
  const u = s - k;
  const j = mod(k, m);
  const R = (n) => rand(base, slot, j * 8 + n);
  const fallSec = DUR / m;
  const airSec = fallSec * layer.air;
  const landing = {
    x: lerp(layer.x[0], layer.x[1], R(1)),
    y: lerp(layer.y[0], layer.y[1], R(2)),
  };
  const swayAmp = lerp(layer.sway[0], layer.sway[1], R(3));
  const swayFreq = 0.25 + R(4) * 0.35;
  const swayPhase = R(5) * TAU;
  const age = Math.min(u * fallSec, airSec);
  const rest = u * fallSec - airSec;
  const xAt = (a) =>
    landing.x +
    layer.wind * a +
    (gustAt(p) - gustAt(p - a / DUR)) * layer.gustFactor +
    swayAmp * Math.sin(TAU * swayFreq * a + swayPhase);
  const landingX = xAt(airSec);
  const back = driftBack(landingX);
  const restZ = layer.air >= 1 ? 0 : driftZAt(landingX, landing.y - back, p);
  const z = layer.air >= 1 ? layer.zTop * (1 - u) : lerp(layer.zTop, restZ, age / airSec);
  const fade = rest > 0 ? clamp(1 - rest / (fallSec - airSec), 0, 1) : 1;
  const big = R(6) < 0.3;
  return {
    layer: layer.id,
    slot,
    fallIndex: j,
    fallsPerLoop: m,
    u,
    age,
    rest,
    resting: rest > 0,
    landing: { x: landingX, y: landing.y },
    restZ,
    x: xAt(age),
    world: rest > 0 ? { x: landingX, y: landing.y, z: restZ } : { x: xAt(age), y: landing.y, z },
    fade,
    big,
  };
}

/** Far / middle flakes with their visible size in design px. */
function flakeStateAnnotated(layer, slot, p, seed, project) {
  const state = flakeState(layer, slot, p, seed);
  let sizePx = 1;
  let alpha = 1;
  if (layer === FAR) {
    sizePx = state.big ? 2 : 1;
    alpha = Math.min(1, (1 - state.u) * 6);
  } else if (state.resting) {
    sizePx = 1;
    alpha = state.fade * 0.9;
  } else {
    sizePx = state.big ? 3 : 2;
    alpha = 1;
  }
  const info = {
    layer: layer.id,
    slot,
    fallIndex: state.fallIndex,
    fallsPerLoop: state.fallsPerLoop,
    u: state.u,
    resting: state.resting,
    restPhase: state.resting ? state.fade : 0,
    landing: { ...state.landing },
    world: { ...state.world },
    sizePx,
    alpha,
    big: state.big,
  };
  if (project) info.screen = project(state.world);
  return info;
}

/** Near crystals: big spinning six-armed crystals in the screen layer. */
function crystalState(slot, p, seed, project) {
  const base = seed + NEAR.salt;
  const m = NEAR.m[0] + Math.floor(rand(base, slot, 72) * (NEAR.m[1] - NEAR.m[0] + 1));
  const s = p * m + rand(base, slot, 71);
  const k = Math.floor(s);
  const u = s - k;
  const j = mod(k, m);
  const R = (n) => rand(base, slot, j * 8 + n);
  const fallSec = DUR / m;
  const airSec = fallSec * NEAR.air;
  const landing = {
    x: lerp(NEAR.x[0], NEAR.x[1], R(1)),
    y: lerp(NEAR.y[0], NEAR.y[1], R(2)),
  };
  const swayAmp = lerp(NEAR.sway[0], NEAR.sway[1], R(3));
  const swayFreq = 0.25 + R(4) * 0.35;
  const swayPhase = R(5) * TAU;
  const age = Math.min(u * fallSec, airSec);
  const rest = u * fallSec - airSec;
  const xAt = (a) =>
    landing.x +
    NEAR.wind * a +
    (gustAt(p) - gustAt(p - a / DUR)) * NEAR.gustFactor +
    swayAmp * Math.sin(TAU * swayFreq * a + swayPhase);
  const landingX = xAt(airSec);
  const back = driftBack(landingX);
  const restZ = driftZAt(landingX, landing.y - back, p);
  const z = lerp(NEAR.zTop, restZ, age / airSec);
  const fade = rest > 0 ? clamp(1 - rest / (fallSec - airSec), 0, 1) : 1;
  const radius = 5 + Math.floor(R(6) * 3);
  const spin = 1.5 + R(7) * 2.5;
  const turn = Math.floor(age * spin + R(8) * 2) % 2;
  const state = {
    slot,
    fallIndex: j,
    fallsPerLoop: m,
    u,
    resting: rest > 0,
    restPhase: rest > 0 ? fade : 0,
    landing: { x: landingX, y: landing.y },
    restZ,
    radius,
    bboxPx: radius * 2 + 1,
    turn,
    spin,
    world: rest > 0 ? { x: landingX, y: landing.y, z: restZ } : { x: xAt(age), y: landing.y, z },
    fade,
  };
  if (project) state.screen = project(state.world);
  return state;
}

// ---- drawing -----------------------------------------------------------------------------------

/** Far snow: a speck that fades as it thins out in the air (upstream's far layer never lands). */
function drawFarSheet(ctx, project, p, seed) {
  for (let slot = 0; slot < FAR.n; slot += 1) {
    const flake = flakeStateAnnotated(FAR, slot, p, seed, null);
    if (flake.alpha <= 0.02) continue;
    const screen = project(flake.world);
    px(ctx, screen.x, screen.y, (slot + flake.fallIndex) % 2 === 0 ? RAMP[4] : RAMP[5], flake.alpha);
    if (flake.big) px(ctx, screen.x + 1, screen.y + 1, RAMP[4], flake.alpha * 0.7);
  }
}

/** Middle snow: drifting flakes that land on the drift, lie there and melt; a few are big plus flakes. */
function drawMidSheet(ctx, project, p, seed) {
  for (let slot = 0; slot < MID.n; slot += 1) {
    const flake = flakeStateAnnotated(MID, slot, p, seed, null);
    const screen = project(flake.world);
    if (flake.resting) {
      if (flake.restPhase <= 0.02) continue;
      px(ctx, screen.x, screen.y, WHITE, flake.alpha);
      if (flake.restPhase > 0.35) px(ctx, screen.x - 1, screen.y, RAMP[6], flake.alpha * 0.8);
      continue;
    }
    px(ctx, screen.x, screen.y, WHITE);
    if (flake.big) {
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        px(ctx, screen.x + dx, screen.y + dy, RAMP[5]);
    } else {
      px(ctx, screen.x + 1, screen.y, RAMP[6]);
      px(ctx, screen.x, screen.y + 1, RAMP[6]);
    }
  }
}

/** The drift: lit crest + shaded body, read row-by-row so the field stays cheap and solid. */
function drawDrift(ctx, project, p, seed) {
  const columns = 321;
  const crestScreenY = new Float32Array(columns);
  let minCrest = Infinity;
  for (let c = 0; c < columns; c += 1) {
    const x = -160 + c;
    const y = project({ x, y: driftBack(x), z: driftSurfaceZ(x, p) }).y;
    crestScreenY[c] = y;
    if (y < minCrest) minCrest = y;
  }
  const rowFrom = Math.ceil(minCrest);
  const rowTo = 179;
  const tones = [WHITE, RAMP[7], RAMP[6], RAMP[5], RAMP[4], RAMP[3]];
  for (let sy = rowFrom; sy <= rowTo; sy += 1) {
    let run = null;
    for (let c = 0; c < columns; c += 1) {
      const depth = sy - crestScreenY[c];
      let cls = 0;
      if (depth >= 0) {
        const dent = rand(seed + 31, -160 + c, sy) < 0.06 ? 1 : 0;
        if (depth < 1.4) cls = 1;
        else if (depth < 4) cls = 2;
        else if (depth < 10) cls = 3;
        else if (depth < 20) cls = 4;
        else if (depth < 38) cls = 5;
        else cls = 6;
        cls = Math.min(6, cls + dent);
      }
      if (run && run.cls === cls) {
        run.to = -160 + c;
        continue;
      }
      if (run) emitDriftRun(ctx, run, sy, tones);
      run = cls === 0 ? null : { cls, from: -160 + c, to: -160 + c };
    }
    if (run) emitDriftRun(ctx, run, sy, tones);
  }
  // the crest itself is one crisp white line, re-derived from the same world points every frame
  for (let c = 0; c < columns; c += 1) {
    const x = -160 + c;
    const world = { x, y: driftBack(x), z: driftSurfaceZ(x, p) };
    const screen = project(world);
    px(ctx, screen.x, screen.y, WHITE);
    if (c % 3 === 0) px(ctx, screen.x, screen.y - 1, RAMP[7], 0.6);
  }
  // glints twinkling on the snow
  for (const glint of glintsAt(p, seed, project)) {
    const k = (glint.tw - 0.55) / 0.45;
    px(ctx, glint.screen.x, glint.screen.y, WHITE, 0.75 + 0.25 * k);
    if (k > 0.35) {
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, -1],
      ])
        px(ctx, glint.screen.x + dx, glint.screen.y + dy, RAMP[6], 0.8 * k);
    }
    if (glint.size > 1 || k > 0.6) glowPx(ctx, glint.screen.x, glint.screen.y, 5, RAMP[6], 0.22 * k);
  }
  // sparse lump texture on the snow slope: small deterministic dents that break the flat bands
  for (let i = 0; i < 150; i += 1) {
    const x = -156 + rand(seed + 41, i, 1) * 312;
    const dy = 3 + rand(seed + 41, i, 2) * 68;
    const back = driftBack(x);
    const world = { x, y: back + dy, z: driftZAt(x, dy, p) };
    const screen = project(world);
    const tone = rand(seed + 41, i, 3) < 0.5 ? RAMP[5] : RAMP[6];
    px(ctx, screen.x, screen.y, tone, 0.55 + rand(seed + 41, i, 4) * 0.35);
    if (rand(seed + 41, i, 5) > 0.82) px(ctx, screen.x + 1, screen.y, RAMP[4], 0.5);
  }
}

/** Emit one solid horizontal run of the drift in the tone of its shade class (one integer fillRect). */
function emitDriftRun(ctx, run, sy, tones) {
  const color = tones[Math.min(tones.length - 1, run.cls - 1)];
  const alpha = run.cls === 1 ? 1 : run.cls === 2 ? 1 : run.cls === 3 ? 0.96 : run.cls === 4 ? 0.9 : run.cls === 5 ? 0.82 : 0.7;
  rect(ctx, 160 + run.from, sy, run.to - run.from + 1, 1, color, alpha);
}

/** Draw the settled (melted) near crystals and the falling spinning ones (screen layer, in front). */
function drawNearCrystals(ctx, project, p, seed) {
  for (let slot = 0; slot < NEAR.n; slot += 1) {
    const crystal = crystalState(slot, p, seed, project);
    const screen = crystal.screen;
    if (crystal.resting) {
      const k = crystal.fade;
      if (k <= 0.02) continue;
      px(ctx, screen.x - 1, screen.y, RAMP[6], k);
      px(ctx, screen.x, screen.y, WHITE, k);
      px(ctx, screen.x + 1, screen.y, RAMP[6], k);
      if (k > 0.3) glowPx(ctx, screen.x, screen.y, 5, RAMP[5], 0.25 * k);
      continue;
    }
    drawCrystal(ctx, Math.round(screen.x), Math.round(screen.y), crystal.radius, crystal.turn);
  }
}

const AXIS = Object.freeze([
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]);
const DIAG = Object.freeze([
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
]);

/** Upstream's near crystal: long arms on one set of four directions, short on the other, nubs, white heart. */
function drawCrystal(ctx, X, Y, r, turn) {
  const long = turn ? DIAG : AXIS;
  const short = turn ? AXIS : DIAG;
  const R = turn ? r - 1 : r;
  for (const [dx, dy] of long) {
    for (let d = 1; d <= R; d += 1) px(ctx, X + dx * d, Y + dy * d, d === R ? WHITE : RAMP[6]);
    if (R >= 3) {
      const nx = -dy;
      const ny = dx;
      px(ctx, X + dx * (R - 1) + nx, Y + dy * (R - 1) + ny, RAMP[5]);
      px(ctx, X + dx * (R - 1) - nx, Y + dy * (R - 1) - ny, RAMP[5]);
    }
  }
  const shortLen = turn ? 1 : Math.max(1, Math.floor(R / 2));
  for (const [dx, dy] of short) {
    for (let d = 1; d <= shortLen; d += 1) px(ctx, X + dx * d, Y + dy * d, d === 1 ? RAMP[6] : RAMP[5]);
  }
  px(ctx, X, Y, WHITE);
  glowPx(ctx, X + 0.5, Y + 0.5, r * 2 + 4, RAMP[5], 0.13);
}

// ---- sample contract ---------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + 12))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const phase = loopPhase(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  return [
    // far snow sheet: a world item anchored in the back band, behind every actor
    {
      id: FAR.id,
      layer: "world",
      groundPoint: { x: 0, y: FAR.anchorY },
      draw(ctx, project) {
        drawFarSheet(ctx, project, phase, seed);
      },
    },
    // middle snow sheet: world item, its far edge anchor keeps it behind the actors too
    {
      id: MID.id,
      layer: "world",
      groundPoint: { x: 0, y: MID.anchorY },
      draw(ctx, project) {
        drawMidSheet(ctx, project, phase, seed);
      },
    },
    // the snow drift: a real world bank that the flakes land on
    {
      id: "snow-drift",
      layer: "world",
      groundPoint: { x: 0, y: driftBack(0) },
      draw(ctx, project) {
        drawDrift(ctx, project, phase, seed);
      },
    },
    // near crystals: the screen layer, painted after every world entry (in front of the actors)
    {
      id: NEAR.id,
      layer: "screen",
      draw(ctx, project) {
        drawNearCrystals(ctx, project, phase, seed);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx snow, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg, // "sky", the original winter backdrop
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

export const debug = Object.freeze({
  palette: RAMP,
  steps: STEPS,
  stepsPerLoop: STEPS,
  loopPhase,
  layers: Object.freeze({ far: FAR, mid: MID, near: NEAR }),
  drift: Object.freeze({ back: driftBack, surfaceZ: driftSurfaceZ, zAt: driftZAt }),
  gustAt,
  /** Far + middle flakes of one frame (optionally with projected screen points). */
  flakesAt(t, options = {}) {
    const p = loopPhase(t);
    const seed = sanitizeSeed(options.seed, defaultSeed);
    const project = options.project;
    const far = Array.from({ length: FAR.n }, (_, slot) => flakeStateAnnotated(FAR, slot, p, seed, project));
    const mid = Array.from({ length: MID.n }, (_, slot) => flakeStateAnnotated(MID, slot, p, seed, project));
    return { far, mid };
  },
  /** Near crystals of one frame. */
  crystalsAt(t, options = {}) {
    const p = loopPhase(t);
    const seed = sanitizeSeed(options.seed, defaultSeed);
    const project = options.project;
    return Array.from({ length: NEAR.n }, (_, slot) => crystalState(slot, p, seed, project));
  },
  /** The drift's world geometry/state for one frame: crest z at several x, surface samples and glints. */
  driftAt(t, options = {}) {
    const p = loopPhase(t);
    const seed = sanitizeSeed(options.seed, defaultSeed);
    const project = options.project;
    const probe = [-150, -100, -50, 0, 50, 100, 150];
    const crest = probe.map((x) => {
      const z = driftSurfaceZ(x, p);
      const world = { x, y: driftBack(x), z };
      return { x, backY: driftBack(x), z, world, screen: project ? project(world) : null };
    });
    const zs = crest.map((point) => point.z);
    return {
      phase: p,
      groundPoint: { x: 0, y: driftBack(0) },
      backY: driftBack(0),
      crest,
      meanCrestZ: zs.reduce((sum, value) => sum + value, 0) / zs.length,
      minCrestZ: Math.min(...zs),
      maxCrestZ: Math.max(...zs),
      glints: glintsAt(p, seed, project),
      surfaceZ(x, dy) {
        return driftZAt(x, dy, p);
      },
    };
  },
  timeline: Object.freeze({ duration, loop, steps: STEPS, stepsPerLoop: STEPS }),
});