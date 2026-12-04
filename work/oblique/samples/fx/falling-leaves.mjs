// Sample — pixelfx weather/falling-leaves, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/weather/falling-leaves.js` at 5294518c (byte-identical vendored copy under
// ../vendor/pixelfx/; MIT, upstream in turn adapts Sprite Fusion's open-source falling leaves).
//
// Beats kept from the original:
//   * autumn leaves swing down through the air on a pendulum: each swing speeds through the bottom of its arc, so
//     the drop speeds up there too, and the leaf's tilt follows the swing;
//   * a leaf turns like a card and squashes across as it flips, showing its pale, duller back once it is past
//     edge-on; turned full face to the light it catches a highlight and glows for a moment;
//   * it rides the gust, then lands flat in the litter and fades; the litter is a band of leaves already lying
//     on the floor (three leaf shapes — beech, maple, willow — and three autumn ramps);
//   * the 10 s loop: every leaf falls a whole number of times per loop and the gust carries one 1-cycle and one
//     3-cycle sine, so the seam is exact.
//
// Oblique rebuild:
//   * FAR / MID: two world-layer leaf streams anchored in the back ground band (world y ≈ [-118, -66]); each leaf
//     falls through world height z on its own pendulum clock, is drawn as a billboard at `project({x, y, z})`
//     and lands on its own world ground point, where the ground layer draws it lying flat;
//   * NEAR: a `layer:"screen"` leaf stream drawn after every world entry, in front of the actors, with
//     measurably larger / faster / brighter leaves; each still falls to the projection of its own foreground
//     world landing point, which the ground layer picks up (the leaf lies down into the litter and fades);
//   * GROUND: the litter and every just-landed leaf are real world ground points drawn at `project({x, y, 0})`,
//     squashed by the projection's depth factor so they read as lying in the ground plane;
//   * time is quantised to whole milliseconds before the loop phase is taken (10 s = 10000 ms), so
//     frameAt(t) === frameAt(t + 10) bit-for-bit for any float t.

import { TAU, fitPalette, lerp, luma, mixHex, rand, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, px, sparkle } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/weather/falling-leaves.js";

export const id = "falling-leaves";
export const name = "落叶纷飞";
export const referenceEffectId = "pixelfx:weather/falling-leaves";
export const duration = 10;
export const loop = true;
export const defaultSeed = 8;
export const description =
  "斜俯视秋叶：落叶像钟摆一样摆动下落、在弧底加速，翻转时露出更浅的叶背、迎光时闪亮；远中景落叶在角色之后飘落，近景大叶叠在角色之前，落地平躺进真实世界落点的落叶堆并淡出，10 秒精确循环。";

export const keyframes = Object.freeze([
  { t: 0.6, label: "阵风起：落叶被推着摆动下落" },
  { t: 2.0, label: "第一批叶子翻面、露出浅色叶背" },
  { t: 3.5, label: "钟摆弧底：下落明显加速、叶身倾斜跟随" },
  { t: 5.0, label: "阵风换向：落叶斜向漂移" },
  { t: 6.6, label: "迎光闪亮：翻到全脸的大叶闪出高光" },
  { t: 8.2, label: "晚段：落地叶平躺进落叶堆并淡出" },
  { t: 9.5, label: "接缝前：下一批叶子已从画面上方飘入" },
]);

// ---- tiny deterministic helpers -----------------------------------------------------------------

const mod = (v, m) => ((v % m) + m) % m;

/** Effect-local time -> whole-millisecond loop phase in [0, 1) (exact period: 10 s = 10000 whole ms). */
export function loopPhase(t) {
  const MS = 10000;
  const q = Math.round((Number.isFinite(t) ? t : 0) * 1000);
  return (((q % MS) + MS) % MS) / MS;
}

// ---- palettes (upstream default leaf ramp + the red and gold variants) ---------------------------

const RAMPS = Object.freeze([
  fitPalette(original.meta.options.palette, 6),
  fitPalette(original.meta.options.reds, 6),
  fitPalette(original.meta.options.golds, 6),
]);

// ---- timeline helpers from the original ----------------------------------------------------------

// a whole number of gust waves a loop (one 1-cycle + one 3-cycle sine)
const GUST_CYCLES = Object.freeze([1, 3]);
const gustAt = (p) => 16 * Math.sin(TAU * p - 1.2) + 5 * Math.sin(TAU * 3 * p);

// ∫|cos| from the start of a swing: speeds up through the bottom of each arc, so the drop does too
const Hc = (th) => {
  const k = Math.floor((th + Math.PI / 2) / Math.PI);
  return 2 * k + 1 + Math.sin(th - k * Math.PI);
};

// a leaf's outline in its own frame: u along it (-1 stem .. 1 tip), v across; 0 inside, > 1 outside
const SHAPES = Object.freeze([
  (u, v) => (Math.abs(u) >= 1 ? 9 : (v * v) / (0.36 * (1 - u * u) * (1.15 - 0.3 * u))), // beech: long oval
  (u, v) => {
    const r = Math.hypot(u, v * 1.1);
    const a = Math.atan2(v, u);
    return r / (0.62 + 0.38 * Math.abs(Math.cos(2.5 * a)) ** 1.5); // maple: five lobes
  },
  (u, v) => (Math.abs(u) >= 1 ? 9 : (v * v) / (0.16 * (1 - u * u))), // willow: long and thin
]);

// ---- the streams ---------------------------------------------------------------------------------
//
// AIR: fraction of a fall spent in the air (the rest is spent lying in the litter, fading).
const AIR = 0.72;
const FALL_SPEED_X = 7; // upstream: the leaf drifts 7 px/s with the breeze while it swings

const FAR_BANDS = Object.freeze([
  {
    id: "leaves-far",
    salt: 11,
    n: 22,
    m: [2, 3],
    x: [-152, 152],
    y: [-118, -94],
    len: [4.2, 5.8],
    amp: [8, 18],
    ramps: [0, 1], // base + red ramps (deep autumn colours)
    gk: 0.7,
    topMargin: 12,
    near: false,
  },
  {
    id: "leaves-mid",
    salt: 13,
    n: 18,
    m: [2, 3],
    x: [-152, 152],
    y: [-94, -66],
    len: [4.4, 6.0],
    amp: [9, 20],
    ramps: [0, 1, 2],
    gk: 0.8,
    topMargin: 10,
    near: false,
  },
]);

const NEAR = Object.freeze({
  id: "leaves-near",
  salt: 29,
  n: 16,
  m: [3, 4], // near leaves fall measurably faster than the far stream (upstream: near only differed in size)
  x: [-156, 156],
  y: [22, 104],
  len: [9, 13],
  amp: [10, 22],
  startSpread: 170,
  startY: [-30, -56],
  ramps: [2, 2, 1], // sunlit golds (+ one red) — the bright end of the autumn ramps
  gk: 1,
  near: true,
});

const LITTER = Object.freeze({ id: "leaves-litter", salt: 51, n: 40, x: [-158, 158], y: [44, 120], len: [3.0, 4.6] });

// ---- projection helpers -------------------------------------------------------------------------

/** The affine projection's basis (design px per world unit). Works for any host projection. */
function projectionBasis(project) {
  const o = project({ x: 0, y: 0, z: 0 });
  const ex = project({ x: 1, y: 0, z: 0 });
  const ey = project({ x: 0, y: 1, z: 0 });
  const ez = project({ x: 0, y: 0, z: 1 });
  return { origin: o, x: ex.x - o.x, depth: ey.y - o.y, height: ez.y - o.y };
}

/** World height at which a leaf starts above the top edge for its own world (x, y) drop column. */
const zTopAt = (project, basis, world, margin) => (project({ x: world.x, y: world.y, z: 0 }).y + margin) / -basis.height;

// ---- leaf states (pure functions of the loop phase) ----------------------------------------------

/** One far/mid leaf slot: pendulum fall in world space, landing on its own world ground point. */
function farSlot(S, cfg, i, p) {
  const m = cfg.m[0] + Math.floor(rand(S, i, 72) * (cfg.m[1] - cfg.m[0] + 1));
  const s = p * m + rand(S, i, 71);
  const k = Math.floor(s);
  const u = s - k;
  const j = mod(k, m);
  const R = (c) => rand(S, i, j * 32 + c);
  const dur = duration / m;
  const tf = dur * AIR;
  const a = Math.min(u * dur, tf);
  const rest = u * dur - tf;
  const born = p * duration - u * dur;
  const w = 1.7 + R(2) * 1.2;
  const ph0 = R(3) * TAU;
  const amp = lerp(cfg.amp[0], cfg.amp[1], R(4));
  const x0 = lerp(cfg.x[0], cfg.x[1], R(5));
  const y0 = lerp(cfg.y[0], cfg.y[1], R(6));
  const len = lerp(cfg.len[0], cfg.len[1], R(7));
  const shape = Math.floor(R(8) * 3);
  const rampIndex = cfg.ramps[Math.floor(R(9) * cfg.ramps.length)];
  const flipPhase = R(10) * TAU;
  const flipFast = R(11) < 0.3 ? 5 : 1.2;
  const landTilt = (R(12) - 0.5) * 0.5;
  const gustDelta = (aa) => (gustAt(mod((born + aa) / duration, 1)) - gustAt(mod(born / duration, 1))) * cfg.gk;
  const xAt = (aa) => x0 + FALL_SPEED_X * aa + Math.sin(w * aa + ph0) * amp + gustDelta(aa);
  const path = (aa) => 0.45 * aa + (0.9 * (Hc(w * aa + ph0) - Hc(ph0))) / w;
  const pathTf = path(tf);
  const progress = a >= tf ? 1 : path(a) / pathTf;
  const air = a < tf;
  const landing = { x: xAt(tf), y: y0, z: 0 };
  const flip = Math.cos(flipPhase + a * flipFast);
  const tilt = Math.cos(w * a + ph0) * 0.75 + (cfg.near ? 0 : 0.3);
  return { slot: i, m, fallIndex: j, u, a, rest, dur, tf, air, progress, x: xAt(a), y: y0, world: { x: x0, y: y0 }, landing, len, shape, rampIndex, flip, tilt, landTilt, pathTf, gustOffset: gustDelta(a), lit: air && flip > 0.86 };
}

/** One near (screen-layer) leaf slot: pendulum descent authored in screen space to a projected world landing point. */
function nearSlot(S, i, p) {
  const m = NEAR.m[0] + Math.floor(rand(S, i, 72) * (NEAR.m[1] - NEAR.m[0] + 1));
  const s = p * m + rand(S, i, 71);
  const k = Math.floor(s);
  const u = s - k;
  const j = mod(k, m);
  const R = (c) => rand(S, i, j * 32 + c);
  const dur = duration / m;
  const tf = dur * AIR;
  const a = Math.min(u * dur, tf);
  const rest = u * dur - tf;
  const born = p * duration - u * dur;
  const w = 1.7 + R(2) * 1.2;
  const ph0 = R(3) * TAU;
  const amp = lerp(NEAR.amp[0], NEAR.amp[1], R(4));
  const landWorld = { x: lerp(NEAR.x[0], NEAR.x[1], R(5)), y: lerp(NEAR.y[0], NEAR.y[1], R(6)), z: 0 };
  const startX = (R(7) - 0.5) * NEAR.startSpread;
  const startY = lerp(NEAR.startY[0], NEAR.startY[1], R(8));
  const len = lerp(NEAR.len[0], NEAR.len[1], R(9));
  const shape = Math.floor(R(10) * 3);
  const rampIndex = NEAR.ramps[Math.floor(R(11) * NEAR.ramps.length)];
  const flipPhase = R(12) * TAU;
  const flipFast = R(13) < 0.3 ? 5 : 1.2;
  const landTilt = (R(14) - 0.5) * 0.5;
  const gustDelta = (gustAt(mod((born + a) / duration, 1)) - gustAt(mod(born / duration, 1))) * NEAR.gk;
  const path = (aa) => 0.45 * aa + (0.9 * (Hc(w * aa + ph0) - Hc(ph0))) / w;
  const pathTf = path(tf);
  const progress = a >= tf ? 1 : path(a) / pathTf;
  const air = a < tf;
  const flip = Math.cos(flipPhase + a * flipFast);
  const tilt = Math.cos(w * a + ph0) * 0.75;
  return { slot: i, m, fallIndex: j, u, a, rest, dur, tf, air, progress, landWorld, startX, startY, amp, w, ph0, gustDelta, len, shape, rampIndex, flip, tilt, landTilt, pathTf, lit: air && flip > 0.86 };
}

// ---- leaf drawing (screen space, integer) -------------------------------------------------------

// the sunlit face and the pale, duller back (the back is mixed towards a beige neutral: lighter on the whole,
// much less saturated, so a flip reads as "the light underside" rather than a darker silhouette)
const frontFaceOf = (ramp) => [ramp[2], ramp[3], ramp[4]];
const backFaceOf = (ramp) => [mixHex(ramp[2], "#b9a893", 0.6), mixHex(ramp[3], "#dccdb8", 0.6), mixHex(ramp[4], "#f6eeda", 0.55)];

/**
 * Draw one leaf: squash it across by `flip` (the sign says which face shows), tilt it, outline it, a midrib down
 * the middle, the face lit on one side; the back is paler and duller. `squash` flattens it across the screen
 * (used for leaves lying in the oblique ground plane).
 */
function drawLeaf(ctx, x, y, size, ang, flip, shape, ramp, alpha = 1, squash = 1) {
  if (alpha <= 0.02 || size < 0.5) return;
  const back = flip < -0.25;
  const fs = 0.35 + 0.65 * Math.abs(flip);
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const L = size;
  const Wd = size * 0.9;
  const ext = L + 1.5;
  const shapeFn = SHAPES[shape];
  // the face: deep autumn colours, lit on one side; the pale, duller back shows past edge-on
  const face = back ? backFaceOf(ramp) : frontFaceOf(ramp);
  const rim = back ? mixHex(ramp[0], "#8c8175", 0.35) : ramp[0];
  const vein = back ? mixHex(ramp[3], "#f2e8d4", 0.55) : ramp[1];
  const x0 = Math.floor(x - ext);
  const x1 = Math.ceil(x + ext);
  const y0 = Math.floor(y - ext);
  const y1 = Math.ceil(y + ext);
  for (let py = y0; py <= y1; py += 1) {
    const dy = (py + 0.5 - y) / squash;
    for (let pxx = x0; pxx <= x1; pxx += 1) {
      const dx = pxx + 0.5 - x;
      const lu = (dx * c + dy * s) / L;
      if (lu < -1.25 || lu > 1.1) continue;
      const lv = (-dx * s + dy * c) / (Wd * fs);
      const d = shapeFn(lu, lv);
      if (lu < -0.92 && Math.abs(lv * Wd * fs) < 0.5) {
        px(ctx, pxx, py, rim, alpha); // the stem pokes out past the base
        continue;
      }
      if (d > 1.32) continue;
      let color;
      if (d > 1) color = rim;
      else if (Math.abs(lv * Wd * fs) < 0.45 && lu > -0.9 && lu < 0.75) color = vein;
      else color = lv < -0.15 ? face[2] : lv < 0.35 ? face[1] : face[0];
      px(ctx, pxx, py, color, alpha);
    }
  }
}

/** The moment a leaf turns its full face to the light (upstream: a highlight pixel + a glow). */
function drawLeafLit(ctx, x, y, size, tilt, ramp, strong) {
  const hx = x - Math.cos(tilt) * size * 0.3;
  const hy = y - Math.sin(tilt) * size * 0.3 - 1;
  px(ctx, hx, hy, ramp[5]);
  sparkle(ctx, hx, hy, 1, ramp[5], ramp[4], strong ? 0.8 : 0.55);
  glowPx(ctx, hx, hy, strong ? 6 : 4, ramp[4], strong ? 0.26 : 0.18);
}

// ---- drawing: far/mid world leaves --------------------------------------------------------------

function drawFarStream(ctx, project, p, seed, cfg) {
  const S = sanitizeSeed(seed, defaultSeed) + cfg.salt;
  const basis = projectionBasis(project);
  for (let i = 0; i < cfg.n; i += 1) {
    const st = farSlot(S, cfg, i, p);
    if (!st.air) continue; // landed leaves are drawn by the ground layer at their world ground point
    const zTop = zTopAt(project, basis, st.world, cfg.topMargin);
    const q = project({ x: st.x, y: st.y, z: zTop * (1 - st.progress) });
    const ramp = RAMPS[st.rampIndex];
    drawLeaf(ctx, q.x, q.y, st.len, st.tilt, st.flip, st.shape, ramp, 1);
    if (st.lit) drawLeafLit(ctx, q.x, q.y, st.len, st.tilt, ramp, false);
  }
}

/** Landed far/mid leaves: the litter layer picks them up at their real world landing points and fades them. */
function drawLanded(ctx, project, p, seed) {
  const basis = projectionBasis(project);
  const squash = Math.max(0.4, basis.depth);
  for (const cfg of FAR_BANDS) {
    const S = sanitizeSeed(seed, defaultSeed) + cfg.salt;
    for (let i = 0; i < cfg.n; i += 1) {
      const st = farSlot(S, cfg, i, p);
      if (st.air) continue;
      const fade = 1 - st.rest / (st.dur - st.tf);
      if (fade <= 0.05) continue;
      const q = project(st.landing);
      drawLeaf(ctx, q.x, q.y, st.len, st.landTilt, 0.42, st.shape, RAMPS[st.rampIndex], fade, squash);
    }
  }
  // the near leaves lie down into the litter as well (their landing points are foreground world points)
  const SN = sanitizeSeed(seed, defaultSeed) + NEAR.salt;
  for (let i = 0; i < NEAR.n; i += 1) {
    const st = nearSlot(SN, i, p);
    if (st.air) continue;
    const fade = 1 - st.rest / (st.dur - st.tf);
    if (fade <= 0.05) continue;
    const q = project(st.landWorld);
    drawLeaf(ctx, q.x, q.y, st.len, st.landTilt, 0.42, st.shape, RAMPS[st.rampIndex], fade, squash);
  }
}

// ---- drawing: near screen leaves ----------------------------------------------------------------

function drawNearStream(ctx, project, p, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + NEAR.salt;
  for (let i = 0; i < NEAR.n; i += 1) {
    const st = nearSlot(S, i, p);
    if (!st.air) continue;
    const land = project(st.landWorld);
    const remain = 1 - st.progress;
    const x = land.x + (st.startX + Math.sin(st.w * st.a + st.ph0) * st.amp + st.gustDelta) * remain;
    const y = lerp(st.startY, land.y, st.progress);
    const ramp = RAMPS[st.rampIndex];
    drawLeaf(ctx, x, y, st.len, st.tilt, st.flip, st.shape, ramp, 1);
    if (st.lit) drawLeafLit(ctx, x, y, st.len, st.tilt, ramp, true);
  }
}

// ---- drawing: the litter (ground layer) ---------------------------------------------------------

/** The band of leaves already lying on the floor: real world points, squashed into the ground plane. */
function drawLitter(ctx, project, p, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + LITTER.salt;
  const basis = projectionBasis(project);
  const squash = Math.max(0.4, basis.depth);
  for (let i = 0; i < LITTER.n; i += 1) {
    const world = { x: lerp(LITTER.x[0], LITTER.x[1], rand(S, i, 1)), y: lerp(LITTER.y[0], LITTER.y[1], rand(S, i, 2)) };
    const len = lerp(LITTER.len[0], LITTER.len[1], rand(S, i, 3));
    const ang = (rand(S, i, 4) - 0.5) * 0.7;
    const flip = 0.45 + rand(S, i, 5) * 0.25;
    const shape = Math.floor(rand(S, i, 6) * 3);
    const ramp = RAMPS[Math.floor(rand(S, i, 7) * 3)];
    const q = project({ x: world.x, y: world.y, z: 0 });
    drawLeaf(ctx, q.x, q.y, len, ang, flip, shape, ramp, 0.92, squash);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + 10))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const p = loopPhase(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  return [
    // ---- ground layer: the litter + the just-landed leaves (drawn before the actors) ------------
    {
      id: LITTER.id,
      layer: "ground",
      groundPoint: { x: 0, y: LITTER.y[0] }, // far edge of the litter band: real world ground points, drawn first
      draw(ctx, project) {
        drawLitter(ctx, project, p, seed);
      },
    },
    {
      id: "leaves-landed",
      layer: "ground",
      groundPoint: { x: 0, y: 60 },
      draw(ctx, project) {
        drawLanded(ctx, project, p, seed);
      },
    },
    // ---- world layer: far/mid leaf streams, sorted behind every actor/pillar by the back band ---
    {
      id: FAR_BANDS[0].id,
      layer: "world",
      groundPoint: { x: 0, y: FAR_BANDS[0].y[0] },
      draw(ctx, project) {
        drawFarStream(ctx, project, p, seed, FAR_BANDS[0]);
      },
    },
    {
      id: FAR_BANDS[1].id,
      layer: "world",
      groundPoint: { x: 0, y: FAR_BANDS[1].y[0] },
      draw(ctx, project) {
        drawFarStream(ctx, project, p, seed, FAR_BANDS[1]);
      },
    },
    // ---- screen layer: the near leaf stream in front of everything ----------------------------
    {
      id: NEAR.id,
      layer: "screen",
      draw(ctx, project) {
        drawNearStream(ctx, project, p, seed);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx weather/falling-leaves, MIT) for the horizontal reference canvas. */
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

// ---- test / telemetry hooks (not part of the sample interface) -----------------------------------

/** Mean luma of a leaf's three face colours: the quantifiable "brightness" of one stream. */
const faceBrightness = (ramp, litShift) => {
  const face = litShift ? [ramp[3], ramp[4], ramp[5]] : [ramp[2], ramp[3], ramp[4]];
  return (luma(face[0]) + luma(face[1]) + luma(face[2])) / 3;
};
const FAR_BRIGHTNESS = (faceBrightness(RAMPS[0], false) + faceBrightness(RAMPS[1], false)) / 2;
const NEAR_BRIGHTNESS = (faceBrightness(RAMPS[2], true) * 2 + faceBrightness(RAMPS[1], true)) / 3;

export const debug = Object.freeze({
  palette: RAMPS,
  timeline: Object.freeze({ duration, loop, msPerLoop: 10000 }),
  loopPhase,
  gustAt,
  gustCycles: GUST_CYCLES,
  airFraction: AIR,
  Hc,
  shapes: SHAPES,
  layers: Object.freeze({ far: FAR_BANDS, near: NEAR, litter: LITTER }),
  brightness: Object.freeze({ far: FAR_BRIGHTNESS, near: NEAR_BRIGHTNESS }),
  /** The exact face colours one leaf uses (the same helpers drawLeaf uses). */
  faceOf(rampIndex, back) {
    const ramp = RAMPS[rampIndex];
    return back ? backFaceOf(ramp) : frontFaceOf(ramp);
  },
  /** { far, mid, near, landed, lit } leaf telemetry at one time; pass `project` for screen geometry. */
  leavesAt(t, options = {}) {
    const p = loopPhase(t);
    const seed = sanitizeSeed(options.seed, defaultSeed);
    const project = options.project;
    const basis = typeof project === "function" ? projectionBasis(project) : null;
    const far = [];
    const landed = [];
    for (const cfg of FAR_BANDS) {
      const S = seed + cfg.salt;
      for (let i = 0; i < cfg.n; i += 1) {
        const st = farSlot(S, cfg, i, p);
        const entry = {
          stream: cfg.id,
          slot: i,
          fallsPerLoop: st.m,
          u: st.u,
          progress: st.progress,
          air: st.air,
          sizePx: st.len,
          brightness: faceBrightness(RAMPS[st.rampIndex], false),
          shape: st.shape,
          rampIndex: st.rampIndex,
          back: st.flip < -0.25,
          flip: st.flip,
          lit: st.lit,
          worldLanding: { ...st.landing },
          world: { x: st.x, y: st.y, z: 0 },
          tilt: st.tilt,
          gustOffset: st.gustOffset,
        };
        if (basis) {
          const zTop = zTopAt(project, basis, st.world, cfg.topMargin);
          entry.screen = project({ x: st.x, y: st.y, z: zTop * (1 - st.progress) });
          entry.landingScreen = project(st.landing);
          entry.zTop = zTop;
        }
        if (st.air) far.push(entry);
        else if (1 - st.rest / (st.dur - st.tf) > 0.05) landed.push({ ...entry, fade: 1 - st.rest / (st.dur - st.tf) });
      }
    }
    const near = [];
    const SN = seed + NEAR.salt;
    for (let i = 0; i < NEAR.n; i += 1) {
      const st = nearSlot(SN, i, p);
      const entry = {
        stream: NEAR.id,
        slot: i,
        fallsPerLoop: st.m,
        u: st.u,
        progress: st.progress,
        air: st.air,
        sizePx: st.len,
        brightness: faceBrightness(RAMPS[st.rampIndex], true),
        shape: st.shape,
        rampIndex: st.rampIndex,
        back: st.flip < -0.25,
        flip: st.flip,
        lit: st.lit,
        worldLanding: { ...st.landWorld },
        tilt: st.tilt,
        gustOffset: st.gustDelta,
      };
      if (typeof project === "function") {
        const land = project(st.landWorld);
        const remain = 1 - st.progress;
        entry.landingScreen = land;
        entry.screen = {
          x: land.x + (st.startX + Math.sin(st.w * st.a + st.ph0) * st.amp + st.gustDelta) * remain,
          y: lerp(st.startY, land.y, st.progress),
        };
      }
      if (st.air) near.push(entry);
      else if (1 - st.rest / (st.dur - st.tf) > 0.05) landed.push({ ...entry, fade: 1 - st.rest / (st.dur - st.tf) });
    }
    return { far, near, landed };
  },
  /** The static litter's real world ground points (the ground layer draws exactly these). */
  litterAt(options = {}) {
    const S = sanitizeSeed(options.seed, defaultSeed) + LITTER.salt;
    const project = options.project;
    return Array.from({ length: LITTER.n }, (_, i) => {
      const world = { x: lerp(LITTER.x[0], LITTER.x[1], rand(S, i, 1)), y: lerp(LITTER.y[0], LITTER.y[1], rand(S, i, 2)), z: 0 };
      return { slot: i, world, screen: typeof project === "function" ? project(world) : null };
    });
  },
  /** Pendulum path shape for a swing rate/phase: sampled |dz/da| proves the arc-bottom speed-up. */
  swingProfile(w = 2.4, ph0 = 0, seconds = 1.6, samples = 12) {
    const path = (aa) => 0.45 * aa + (0.9 * (Hc(w * aa + ph0) - Hc(ph0))) / w;
    const speeds = [];
    for (let i = 1; i < samples; i += 1) {
      const a0 = (seconds * (i - 1)) / samples;
      const a1 = (seconds * i) / samples;
      speeds.push((path(a1) - path(a0)) / (a1 - a0));
    }
    return { path, speeds, min: Math.min(...speeds), max: Math.max(...speeds), ratio: Math.max(...speeds) / Math.min(...speeds) };
  },
});