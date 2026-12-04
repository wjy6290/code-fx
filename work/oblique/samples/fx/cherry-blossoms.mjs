// Sample — pixelfx weather/cherry-blossoms, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/weather/cherry-blossoms.js` at 5294518c (byte-identical vendored copy under
// ../vendor/pixelfx/; MIT, upstream in turn adapts Sprite Fusion's open-source falling leaves).
//
// Beats kept from the original:
//   * pink petals flutter down on a spring breeze: each fall is timed to land exactly as its time in the air runs
//     out, tumbling in a little spiral (the spiral damps to nothing at the landing point) and drifting with the
//     breeze while a whole number of gusts rolls through per loop;
//   * the petal is a little notched teardrop that squashes across as it flips: its pale face or its deeper back
//     shows, and a petal that turns full face to the light flashes white and catches a glow;
//   * a landed petal settles, shrinks away and fades (no dither, so the ground stays clean), and a soft scatter of
//     petals is already lying on the floor;
//   * a few whole blossoms (five petals round a gold heart) spin slowly as they sink among the petals;
//   * the 10 s loop: every petal falls a whole number of times per loop, so the seam is exact.
//
// Oblique rebuild:
//   * FAR: a world-layer petal stream anchored in the back ground band (world y ≈ [-116, -78]); the petals fall
//     through world height z, land on their own 2D world ground points (independent x and y hashes — a dropped
//     4th rand argument once collapsed these onto the band diagonal) and the ground layer draws them there;
//   * the whole blossoms are a second world-layer item, also anchored in the back band;
//   * NEAR: a `layer:"screen"` petal stream drawn after every world entry, i.e. in front of the actors, with
//     measurably larger / faster / brighter petals; each near petal still falls to the projection of its own
//     foreground world landing point, where the ground layer picks it up;
//   * GROUND: every landed petal, and the static scatter, are drawn at `project({x, y, 0})` of real world points;
//   * time is quantised to whole milliseconds before the loop phase is taken (10 s = 10000 ms), so
//     frameAt(t) === frameAt(t + 10) bit-for-bit for any float t.

import { TAU, fitPalette, lerp, luma, rand, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, px, sparkle } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/weather/cherry-blossoms.js";

export const id = "cherry-blossoms";
export const name = "樱花飘落";
export const referenceEffectId = "pixelfx:weather/cherry-blossoms";
export const duration = 10;
export const loop = true;
export const defaultSeed = 12;
export const description =
  "斜俯视樱花：粉色花瓣螺旋翻滚下落、翻到迎光面时闪白受光，少数整朵五瓣樱花边转边沉；远景花瓣在角色之后飘落，近景大花瓣叠在角色之前，落瓣与地面散瓣都铺在真实世界落点上淡出，10 秒精确循环。";

export const keyframes = Object.freeze([
  { t: 0.8, label: "阵风起：花瓣群开始螺旋下坠" },
  { t: 2.2, label: "第一批花瓣落地、缩小淡出" },
  { t: 3.6, label: "整朵樱花翻转下沉、花心受光" },
  { t: 5.0, label: "微风换向：花瓣斜向漂移" },
  { t: 6.4, label: "受光闪亮：翻到全脸的花瓣闪白" },
  { t: 8.1, label: "晚段：落瓣铺在地面、远端花瓣继续飘落" },
  { t: 9.4, label: "接缝前：下一轮花群已在画面上方就位" },
]);

// ---- tiny deterministic helpers -----------------------------------------------------------------

const mod = (v, m) => ((v % m) + m) % m;

/** Effect-local time -> whole-millisecond loop phase in [0, 1) (exact period: 10 s = 10000 whole ms). */
export function loopPhase(t) {
  const MS = 10000;
  const q = Math.round((Number.isFinite(t) ? t : 0) * 1000);
  return (((q % MS) + MS) % MS) / MS;
}

// ---- palette (upstream default cherry-blossom ramp) ----------------------------------------------

const RAMP = fitPalette(original.meta.options.palette, 6);

// ---- timeline helpers from the original ----------------------------------------------------------

// 22 sin(1 cycle) + 7 sin(2 cycles): a whole number of gust waves a loop.
const gust = (seconds) => 22 * Math.sin((TAU * seconds) / duration + 0.4) + 7 * Math.sin((TAU * 2 * seconds) / duration - 1);
// fraction of a fall spent in the air (upstream: the rest of the fall is spent resting on the floor)
const AIR = 0.84;

// ---- the three streams ---------------------------------------------------------------------------
//
// FAR: world-layer petals in the back band. A fall lasts duration/m s; the drop is linear in time and lands
// exactly when the air time runs out (`progress` 0 -> 1), the spiral and the gust offset damp to zero at the
// landing point so the petal settles exactly where the ground layer will draw it.
const FAR = Object.freeze({
  id: "cherry-petals-far",
  salt: 11,
  n: 48,
  m: [1, 2], // falls per 10 s loop (upstream far stream: 1-2)
  x: [-158, 158],
  y: [-116, -78],
  len: [2.6, 3.7],
  driftX: 34,
  driftY: 10,
  rho: [2, 5],
  w: [2.2, 5],
  gk: 0.6,
  topMargin: 12,
  face: [2, 3, 4], // deep face ramp indices (base -> lit side)
  backFace: [1, 2, 3], // the back of the petal reads a step deeper
  tip: 5,
  glow: 4,
});

// NEAR: screen-layer petals in front of the actors. Same tumble authored in screen space, but three-to-four
// falls a loop, bigger petals and the bright end of the ramp; each still lands on the projection of its own
// foreground world point.
const NEAR = Object.freeze({
  id: "cherry-petals-near",
  salt: 29,
  n: 20,
  m: [3, 4],
  x: [-160, 160],
  y: [24, 108],
  len: [5, 7],
  startSpread: 150,
  startY: [-24, -46],
  rho: [3, 7],
  w: [2.4, 5.5],
  gk: 1,
  face: [3, 4, 5],
  backFace: [2, 3, 4],
  tip: 5,
  glow: 5,
});

// the few whole blossoms spinning down among the petals (upstream: 7 a loop, one fall each)
const BLOSSOMS = Object.freeze({
  id: "cherry-blossoms",
  salt: 31,
  n: 7,
  x: [-150, 150],
  y: [-112, -84],
  driftX: 30,
  driftY: 12,
  sink: 0.9, // sinks to the floor by this fraction of its fall, then it is gone
  fadeFrom: 0.82, // fades over the last stretch instead of popping out
  topMargin: 14,
  gold: "#ffe08a",
  face: [1, 2, 3],
  backFace: [1, 2, 3],
  tip: 4,
});

// the static scatter of petals already lying on the floor (upstream: 46, baked once)
const SCATTER = Object.freeze({ id: "cherry-scatter", salt: 71, n: 46, len: [2.2, 3.6] });

// ---- projection helpers -------------------------------------------------------------------------

/** The affine projection's basis (design px per world unit). Works for any host projection. */
function projectionBasis(project) {
  const o = project({ x: 0, y: 0, z: 0 });
  const ex = project({ x: 1, y: 0, z: 0 });
  const ey = project({ x: 0, y: 1, z: 0 });
  const ez = project({ x: 0, y: 0, z: 1 });
  return { origin: o, x: ex.x - o.x, depth: ey.y - o.y, height: ez.y - o.y };
}

/** World height at which a petal starts above the top edge for its own world (x, y) landing point. */
const zTopAt = (project, basis, world, margin) => (project({ x: world.x, y: world.y, z: 0 }).y + margin) / -basis.height;

// ---- petal states (pure functions of the loop phase) ---------------------------------------------

/** One far petal slot: its fall parameters for this loop phase (world coordinates, no projection needed). */
function farSlot(S, i, p) {
  const m = FAR.m[0] + Math.floor(rand(S, i, 72) * (FAR.m[1] - FAR.m[0] + 1));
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
  const world = { x: lerp(FAR.x[0], FAR.x[1], R(1)), y: lerp(FAR.y[0], FAR.y[1], R(2)) };
  const drift = { x: (R(3) - 0.5) * FAR.driftX, y: (R(4) - 0.5) * FAR.driftY };
  const rho = lerp(FAR.rho[0], FAR.rho[1], R(5));
  const w = lerp(FAR.w[0], FAR.w[1], R(6));
  const ph = R(7) * TAU;
  const len = lerp(FAR.len[0], FAR.len[1], R(8));
  const flipPhase = R(9) * TAU;
  const flipRate = 3 + R(10) * 5;
  const angPhase = R(11) * TAU;
  const angRate = (R(12) - 0.5) * 3;
  const progress = a / tf;
  const air = a < tf;
  // the spiral + gust offset damps to zero at the landing point -> the ground layer can pick the petal up
  const env = 1 - progress;
  const gustDelta = (gust(born + a) - gust(born)) * FAR.gk;
  const x = world.x + (drift.x + rho * Math.cos(w * a + ph) + gustDelta) * env;
  const y = world.y + (drift.y + rho * 0.6 * Math.sin(w * a + ph)) * env;
  const flip = Math.cos(flipPhase + a * flipRate);
  const ang = angPhase + a * angRate;
  return { slot: i, m, fallIndex: j, u, a, rest, dur, tf, air, progress, world, x, y, len, flip, ang, landAngle: angPhase + tf * angRate, flash: air && flip > 0.9 };
}

/** One near petal slot: authored in screen space, but landing on the projection of its own foreground world point. */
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
  const landWorld = { x: lerp(NEAR.x[0], NEAR.x[1], R(1)), y: lerp(NEAR.y[0], NEAR.y[1], R(2)) };
  const startX = (R(3) - 0.5) * NEAR.startSpread;
  const startY = lerp(NEAR.startY[0], NEAR.startY[1], R(4));
  const rho = lerp(NEAR.rho[0], NEAR.rho[1], R(5));
  const w = lerp(NEAR.w[0], NEAR.w[1], R(6));
  const ph = R(7) * TAU;
  const len = lerp(NEAR.len[0], NEAR.len[1], R(8));
  const flipPhase = R(9) * TAU;
  const flipRate = 3 + R(10) * 5;
  const angPhase = R(11) * TAU;
  const angRate = (R(12) - 0.5) * 3;
  const progress = a / tf;
  const air = a < tf;
  const flip = Math.cos(flipPhase + a * flipRate);
  const ang = angPhase + a * angRate;
  return {
    slot: i,
    m,
    fallIndex: j,
    u,
    a,
    rest,
    dur,
    tf,
    air,
    progress,
    landWorld,
    startX,
    startY,
    rho,
    w,
    ph,
    gustDelta: (gust(born + a) - gust(born)) * NEAR.gk, // screen px: the near breeze pushes harder
    len,
    flip,
    ang,
    landAngle: angPhase + tf * angRate,
    flash: air && flip > 0.9,
  };
}

/** A whole blossom slot: it sinks while spinning, lands at `sink` fraction, then fades out. */
function blossomSlot(S, i, p) {
  const u = mod(p + rand(S, i, 71), 1);
  const R = (c) => rand(S, i, c);
  const world = { x: lerp(BLOSSOMS.x[0], BLOSSOMS.x[1], R(1)), y: lerp(BLOSSOMS.y[0], BLOSSOMS.y[1], R(2)) };
  const drift = { x: (R(3) - 0.5) * BLOSSOMS.driftX, y: (R(4) - 0.5) * BLOSSOMS.driftY };
  const r = 3.6 + R(5) * 1.2;
  const rot0 = R(6) * TAU;
  const spinRate = (R(7) - 0.5) * 2; // turns per loop: 0.5 .. 1.5
  const sway = R(8) * TAU;
  const born = p * duration - u * duration;
  const progress = Math.min(1, u / BLOSSOMS.sink);
  const visible = u <= BLOSSOMS.sink;
  const alpha = visible ? Math.min(1, u < BLOSSOMS.fadeFrom ? 1 : 1 - (u - BLOSSOMS.fadeFrom) / (BLOSSOMS.sink - BLOSSOMS.fadeFrom)) : 0;
  const env = 1 - progress;
  const gustDelta = (gust(p * duration) - gust(born)) * (1 - progress);
  const x = world.x + (drift.x + 6 * Math.sin(u * TAU * 2 + sway) + gustDelta) * env;
  const y = world.y + drift.y * env;
  const rot = rot0 + u * duration * spinRate;
  return { slot: i, u, world, x, y, r, rot, alpha, progress, visible };
}

// ---- petal drawing (screen space, integer) -------------------------------------------------------

/**
 * One petal: a little notched teardrop, squashed across by `flip` (the sign says which face shows), rotated by
 * `ang`; deeper at the base, palest at the tip, lit on one side. `squash` flattens it across the screen (used for
 * petals lying in the oblique ground plane).
 */
function drawPetal(ctx, x, y, len, ang, flip, ramp, faceIndices, backIndices, tipIndex, alpha, squash = 1) {
  if (alpha <= 0.02 || len < 0.5) return;
  const fs = 0.3 + 0.7 * Math.abs(flip);
  const back = flip < -0.2;
  const face = back ? backIndices.map((i) => ramp[i]) : faceIndices.map((i) => ramp[i]);
  const tip = ramp[tipIndex];
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const e = len + 1;
  const x0 = Math.floor(x - e);
  const x1 = Math.ceil(x + e);
  const y0 = Math.floor(y - e);
  const y1 = Math.ceil(y + e);
  for (let py = y0; py <= y1; py += 1) {
    const dy = (py + 0.5 - y) / squash;
    for (let px0 = x0; px0 <= x1; px0 += 1) {
      const dx = px0 + 0.5 - x;
      const u = (dx * c + dy * s) / len;
      if (u < -1 || u > 1) continue;
      const v = (-dx * s + dy * c) / (len * fs);
      const hw = 0.55 * Math.sqrt(1 - u * u) * (1 + 0.35 * u);
      if (Math.abs(v) > hw || (u > 0.7 && Math.abs(v) < 0.12)) continue;
      const color = u > 0.45 && v < 0.1 ? tip : u < -0.45 ? face[0] : v < 0 ? face[2] : face[1];
      px(ctx, px0, py, color, alpha);
    }
  }
}

/** The lit flash when a petal turns its full face to the light (upstream: a white pixel + a glow). */
function drawPetalFlash(ctx, x, y, radius, ramp, strong) {
  px(ctx, x, y - 1, "#ffffff");
  sparkle(ctx, x, y - 1, 1, "#ffffff", ramp[5], strong ? 0.7 : 0.5);
  glowPx(ctx, x, y - 1, radius, ramp[4], strong ? 0.3 : 0.22);
}

// ---- drawing: far world petals ------------------------------------------------------------------

function drawFarPetals(ctx, project, p, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + FAR.salt;
  const basis = projectionBasis(project);
  for (let i = 0; i < FAR.n; i += 1) {
    const st = farSlot(S, i, p);
    if (!st.air) continue; // landed petals are drawn by the ground layer at their real world point
    const zTop = zTopAt(project, basis, st.world, FAR.topMargin);
    const q = project({ x: st.x, y: st.y, z: zTop * (1 - st.progress) });
    drawPetal(ctx, q.x, q.y, st.len, st.ang, st.flip, RAMP, FAR.face, FAR.backFace, FAR.tip, 1);
    if (st.flash) drawPetalFlash(ctx, q.x, q.y, 4, RAMP, false);
  }
}

/** Landed far petals: drawn in the ground plane at their own world landing points, shrinking and fading. */
function drawFarGrounded(ctx, project, p, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + FAR.salt;
  const basis = projectionBasis(project);
  for (let i = 0; i < FAR.n; i += 1) {
    const st = farSlot(S, i, p);
    if (st.air) continue;
    const fade = 1 - st.rest / (st.dur - st.tf);
    if (fade <= 0.15) continue;
    const q = project({ x: st.world.x, y: st.world.y, z: 0 });
    const len = st.len * (0.35 + 0.65 * fade);
    drawPetal(ctx, q.x, q.y, len, st.landAngle, 0.5, RAMP, FAR.face, FAR.backFace, FAR.tip, 1, Math.max(0.4, basis.depth));
  }
}

// ---- drawing: near screen petals ----------------------------------------------------------------

function drawNearPetals(ctx, project, p, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + NEAR.salt;
  const basis = projectionBasis(project);
  for (let i = 0; i < NEAR.n; i += 1) {
    const st = nearSlot(S, i, p);
    if (!st.air) continue; // landed near petals are drawn by the ground layer at their foreground world point
    const land = project({ x: st.landWorld.x, y: st.landWorld.y, z: 0 });
    const env = 1 - st.progress;
    const x = land.x + (st.startX + st.rho * Math.cos(st.w * st.a + st.ph) + st.gustDelta) * env;
    const y = lerp(st.startY, land.y, st.progress) + st.rho * 0.6 * Math.sin(st.w * st.a + st.ph) * env;
    drawPetal(ctx, x, y, st.len, st.ang, st.flip, RAMP, NEAR.face, NEAR.backFace, NEAR.tip, 1);
    if (st.flash) drawPetalFlash(ctx, x, y, 6, RAMP, true);
  }
}

/** Landed near petals: real foreground world points, projected; palette stays the bright near-layer one. */
function drawNearGrounded(ctx, project, p, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + NEAR.salt;
  const basis = projectionBasis(project);
  for (let i = 0; i < NEAR.n; i += 1) {
    const st = nearSlot(S, i, p);
    if (st.air) continue;
    const fade = 1 - st.rest / (st.dur - st.tf);
    if (fade <= 0.15) continue;
    const q = project({ x: st.landWorld.x, y: st.landWorld.y, z: 0 });
    const len = st.len * (0.35 + 0.65 * fade);
    drawPetal(ctx, q.x, q.y, len, st.landAngle, 0.5, RAMP, NEAR.face, NEAR.backFace, NEAR.tip, 1, Math.max(0.4, basis.depth));
  }
}

// ---- drawing: whole blossoms + static scatter ---------------------------------------------------

function drawBlossoms(ctx, project, p, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + BLOSSOMS.salt;
  const basis = projectionBasis(project);
  for (let i = 0; i < BLOSSOMS.n; i += 1) {
    const st = blossomSlot(S, i, p);
    if (!st.visible || st.alpha <= 0.02) continue;
    const zTop = zTopAt(project, basis, st.world, BLOSSOMS.topMargin);
    const z = zTop * (1 - st.progress);
    const q = project({ x: st.x, y: st.y, z });
    for (let k = 0; k < 5; k += 1) {
      const an = st.rot + (k * TAU) / 5;
      drawPetal(ctx, q.x + Math.cos(an) * st.r * 0.75, q.y + Math.sin(an) * st.r * 0.75, st.r * 0.7, an, 1, RAMP, BLOSSOMS.face, BLOSSOMS.backFace, BLOSSOMS.tip, st.alpha);
    }
    px(ctx, q.x, q.y, BLOSSOMS.gold, st.alpha);
    glowPx(ctx, q.x, q.y, 7, RAMP[4], 0.2 * st.alpha);
  }
}

function drawScatter(ctx, project, p, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + SCATTER.salt;
  const basis = projectionBasis(project);
  for (let i = 0; i < SCATTER.n; i += 1) {
    const world = { x: lerp(-158, 158, rand(S, i, 1)), y: lerp(-118, 118, rand(S, i, 2)) };
    const len = lerp(SCATTER.len[0], SCATTER.len[1], rand(S, i, 3));
    const ang = (rand(S, i, 4) - 0.5) * 1.2;
    const face = Math.floor(rand(S, i, 5) * 2);
    const q = project({ x: world.x, y: world.y, z: 0 });
    drawPetal(ctx, q.x, q.y, len, ang, 0.5, RAMP, face ? FAR.face : NEAR.face, FAR.backFace, FAR.tip, 1, Math.max(0.4, basis.depth));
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
    // ---- ground layer: fallen petals + the static scatter (drawn before the actors) -------------
    {
      id: "cherry-ground-far",
      layer: "ground",
      groundPoint: { x: 0, y: FAR.y[0] }, // back band: the far landing points are real ground points
      draw(ctx, project) {
        drawFarGrounded(ctx, project, p, seed);
      },
    },
    {
      id: SCATTER.id,
      layer: "ground",
      groundPoint: { x: 0, y: 40 },
      draw(ctx, project) {
        drawScatter(ctx, project, p, seed);
      },
    },
    {
      id: "cherry-ground-near",
      layer: "ground",
      groundPoint: { x: 0, y: NEAR.y[1] }, // foreground band: where the near petals land
      draw(ctx, project) {
        drawNearGrounded(ctx, project, p, seed);
      },
    },
    // ---- world layer: the far petal stream, sorted behind every actor/pillar by the back band ---
    {
      id: FAR.id,
      layer: "world",
      groundPoint: { x: 0, y: FAR.y[0] },
      draw(ctx, project) {
        drawFarPetals(ctx, project, p, seed);
      },
    },
    {
      id: BLOSSOMS.id,
      layer: "world",
      groundPoint: { x: 0, y: BLOSSOMS.y[0] },
      draw(ctx, project) {
        drawBlossoms(ctx, project, p, seed);
      },
    },
    // ---- screen layer: the near petal stream in front of everything ----------------------------
    {
      id: NEAR.id,
      layer: "screen",
      draw(ctx, project) {
        drawNearPetals(ctx, project, p, seed);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx weather/cherry-blossoms, MIT) for the horizontal reference canvas. */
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

/** Mean luma of a petal's three face colours: the quantifiable "brightness" of one stream. */
const faceBrightness = (face) => (luma(RAMP[face[0]]) + luma(RAMP[face[1]]) + luma(RAMP[face[2]])) / 3;

export const debug = Object.freeze({
  palette: RAMP,
  timeline: Object.freeze({ duration, loop, msPerLoop: 10000 }),
  loopPhase,
  gust,
  airFraction: AIR,
  layers: Object.freeze({
    far: FAR,
    near: NEAR,
    blossoms: BLOSSOMS,
    scatter: SCATTER,
  }),
  brightness: Object.freeze({ far: faceBrightness(FAR.face), near: faceBrightness(NEAR.face) }),
  /** Per-stream layout telemetry used by the acceptance suite (size / speed / brightness are measurable). */
  petalsAt(t, options = {}) {
    const p = loopPhase(t);
    const seed = sanitizeSeed(options.seed, defaultSeed);
    const project = options.project;
    const basis = typeof project === "function" ? projectionBasis(project) : null;
    const far = [];
    const near = [];
    const landed = [];
    const SF = seed + FAR.salt;
    for (let i = 0; i < FAR.n; i += 1) {
      const st = farSlot(SF, i, p);
      const entry = {
        layer: "far",
        slot: i,
        fallsPerLoop: st.m,
        u: st.u,
        progress: st.progress,
        air: st.air,
        sizePx: st.len,
        brightness: faceBrightness(FAR.face),
        worldLanding: { x: st.world.x, y: st.world.y, z: 0 },
        flash: st.flash,
        flip: st.flip,
      };
      if (basis) {
        const zTop = zTopAt(project, basis, st.world, FAR.topMargin);
        entry.screen = project({ x: st.x, y: st.y, z: zTop * (1 - st.progress) });
        entry.landingScreen = project({ x: st.world.x, y: st.world.y, z: 0 });
        entry.zTop = zTop;
      }
      if (st.air) far.push(entry);
      else if (1 - st.rest / (st.dur - st.tf) > 0.15) landed.push({ ...entry, stream: "far", fade: 1 - st.rest / (st.dur - st.tf) });
    }
    const SN = seed + NEAR.salt;
    for (let i = 0; i < NEAR.n; i += 1) {
      const st = nearSlot(SN, i, p);
      const entry = {
        layer: "near",
        slot: i,
        fallsPerLoop: st.m,
        u: st.u,
        progress: st.progress,
        air: st.air,
        sizePx: st.len,
        brightness: faceBrightness(NEAR.face),
        worldLanding: { x: st.landWorld.x, y: st.landWorld.y, z: 0 },
        flash: st.flash,
        flip: st.flip,
      };
      if (typeof project === "function") {
        const land = project({ x: st.landWorld.x, y: st.landWorld.y, z: 0 });
        const env = 1 - st.progress;
        entry.landingScreen = land;
        entry.screen = {
          x: land.x + (st.startX + st.rho * Math.cos(st.w * st.a + st.ph) + st.gustDelta) * env,
          y: lerp(st.startY, land.y, st.progress) + st.rho * 0.6 * Math.sin(st.w * st.a + st.ph) * env,
        };
      }
      if (st.air) near.push(entry);
      else if (1 - st.rest / (st.dur - st.tf) > 0.15) landed.push({ ...entry, stream: "near", fade: 1 - st.rest / (st.dur - st.tf) });
    }
    const blossoms = [];
    const SB = seed + BLOSSOMS.salt;
    for (let i = 0; i < BLOSSOMS.n; i += 1) {
      const st = blossomSlot(SB, i, p);
      if (!st.visible || st.alpha <= 0.02) continue;
      const entry = { slot: i, u: st.u, rot: st.rot, radius: st.r, alpha: st.alpha, worldLanding: { x: st.world.x, y: st.world.y, z: 0 }, air: true };
      if (basis && typeof project === "function") {
        const zTop = zTopAt(project, basis, st.world, BLOSSOMS.topMargin);
        entry.zTop = zTop;
        entry.screen = project({ x: st.x, y: st.y, z: zTop * (1 - st.progress) });
      }
      blossoms.push(entry);
    }
    return { far, near, landed, blossoms };
  },
  /** The static scatter's real world ground points (deterministic; the ground layer draws exactly these). */
  scatterAt(options = {}) {
    const seed = sanitizeSeed(options.seed, defaultSeed) + SCATTER.salt;
    const project = options.project;
    return Array.from({ length: SCATTER.n }, (_, i) => {
      const world = { x: lerp(-158, 158, rand(seed, i, 1)), y: lerp(-118, 118, rand(seed, i, 2)), z: 0 };
      return { slot: i, world, screen: typeof project === "function" ? project(world) : null };
    });
  },
  /** How many whole gust waves a loop carries (upstream: one 1-cycle + one 2-cycle sine). */
  gustCycles: Object.freeze({ first: 1, second: 2 }),
});