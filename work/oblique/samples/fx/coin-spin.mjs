// Sample — pixelfx pickups/coin-spin, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/pickups/coin-spin.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT; upstream adapts Sprite Fusion's pickup idle, MIT, Copyright (c) 2026 Hugo Duprez).
// Beats kept: a thick gold coin turning on its edge — an embossed star face, a reeded rim showing as it goes
// edge-on, a warm flash sweeping the face, the whole thing bobbing over its shadow while little twinkles wink
// around it. 1.6 s loop, unchanged.
//
// Oblique rebuild:
//   * the coin is a *world item*: a fixed ground point (derived from the victim's feet at t=0 + a fixed offset)
//     under a real hover height z. The coin pixel art stays upright in design space (a pickup is a billboard),
//     but it is drawn at `project({x, y, z})` of that world point, so it lifts off the oblique floor correctly;
//   * the floor shadow and the warm light pool are separate `layer:"ground"` items pinned to the SAME world
//     (x, y): the shadow narrows as the coin turns edge-on and shrinks/fades as the coin rises, exactly like a
//     real object over a floor seen from the fixed oblique camera;
//   * the loop is quantised to whole milliseconds and reduced modulo the cycle, so `frameAt(t)` and
//     `frameAt(t + 1.6)` are exactly equal for any float t (the acceptance suite asserts this plus boundary
//     continuity), and every random property is a closed-form function of header/phase hashes.

import { TAU, clamp, fitPalette, rand, randRange, sanitizeSeed, smooth, ease } from "../lib/math.mjs";
import { ellipseFill, ellipseRing, glowPx, groundDisc, px, rect, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/pickups/coin-spin.js";

export const id = "coin-spin";
export const name = "旋转金币";
export const referenceEffectId = "pixelfx:pickups/coin-spin";
export const duration = 1.6;
export const loop = true;
export const defaultSeed = 3;
export const description =
  "固定世界点上方悬浮旋转的厚金币：浮雕星面、转到侧棱时的齿纹金币边、面部扫光和暖色回光，硬币绕自身轴匀速转一圈；地面影子随受光面变宽变窄、随高度缩小变淡；周围按相位眨眼的小星火；1.6s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.06, label: "正面亮相 / 星面受光" },
  { t: 0.4, label: "转向侧棱 / 齿纹边受光" },
  { t: 0.8, label: "转到背面 / 影子最窄" },
  { t: 1.2, label: "转回正面 / 扫光划过" },
  { t: 1.55, label: "循环接缝（相位归零）" },
]);

// ---- loop clock -----------------------------------------------------------------------------------

const DUR = 1.6;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe frame time: quantised to whole ms, reduced modulo the cycle. frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

// ---- fixed world anchor ---------------------------------------------------------------------------

/** The coin hovers over this world offset (world units) from the victim's feet AT t=0 — a fixed world point. */
export const COIN_OFFSET = Object.freeze({ x: -26, y: 10 });
const HOVER_Z = 18; // world units above the floor (design px = z * 0.85)
const BOB_Z = 2.2; // height bob amplitude (world units)

/** Fixed world ground point of the coin. Only queries the anchor at t=0, so a moving actor cannot drag it. */
export function coinPointOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "target", "feet", 0, { x: 82, y: -30, z: 0 });
  return { x: feet.x + COIN_OFFSET.x, y: feet.y + COIN_OFFSET.y, z: 0 };
}

// ---- palette (upstream default gold ramp) ---------------------------------------------------------

const GOLD = fitPalette(original.meta.options.palette, 8);
const INK = "#0e0a06";
const R = 7; // coin radius in design pixels

// ---- closed-form state ----------------------------------------------------------------------------

/**
 * Complete state of the coin at loop time t (single source of truth for the sample and the tests).
 * spin: rotation about the vertical axis (radians, 1 full turn per loop); face: |cos(spin)| (1 = face on);
 * height: world z of the coin centre; shadowW: design-px half-width of the ground shadow.
 */
export function coinStateAt(t, seed = defaultSeed) {
  const { time, phase } = loopTime(t);
  const S = sanitizeSeed(seed, defaultSeed);
  const spin = phase * TAU;
  const face = Math.abs(Math.cos(spin));
  const rim = Math.abs(Math.sin(spin));
  const z = HOVER_Z + BOB_Z * Math.sin(phase * TAU);
  const h = (z - (HOVER_Z - BOB_Z)) / (2 * BOB_Z); // 0 lowest .. 1 highest
  // upstream blobShadow: half-width 2.5 + 4.5|cos| + 1.5|sin| with the alpha thinning as it rises
  const shadowW = 2.5 + 4.5 * face + 1.5 * rim;
  const shadowA = 0.85 - 0.22 * h;
  // the flash sweeping the face: a shine band that crosses once per loop while the face is toward the camera
  const flash = clamp(Math.sin(phase * TAU - 1.9)) * smooth(0.45, 0.95, face);
  return { time, phase, spin, face, rim, z, h, shadowW, shadowA, flash, seed: S };
}

// ---- drawing: the coin billboard ------------------------------------------------------------------

/** A small four-point star emboss (the coin's face motif), scanline-filled in design pixels. */
function starEmboss(ctx, X, Y, radius, color) {
  const inside = (dx, dy) => {
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    // a fat 4-point star: diamond minus side notches
    if (ax + ay > radius) return false;
    if (ax < radius * 0.22 || ay < radius * 0.22) return ax + ay <= radius;
    return ax <= radius * 0.42 && ay <= radius * 0.42;
  };
  for (let dy = -Math.ceil(radius); dy <= Math.ceil(radius); dy++) {
    for (let dx = -Math.ceil(radius); dx <= Math.ceil(radius); dx++) {
      if (inside(dx, dy)) px(ctx, X + dx, Y + dy, color);
    }
  }
}

/**
 * The coin itself: upright in design-canvas space at the projected world point (X, Y).
 * Face-on: an ellipse face with a raised rim, an embossed star and a sweep of shine.
 * Edge-on: the reeded rim becomes a narrow vertical capsule with alternating ridges.
 */
function drawCoin(ctx, X, Y, state) {
  const { spin, face, rim, flash } = state;
  const rx = Math.max(0.8, R * face);
  const edgeOn = face < 0.24;
  // dark outline first so the coin reads against any floor
  if (edgeOn) {
    // reeded rim seen edge-on: a 2-3 px wide vertical capsule; rows alternate to read as milled ridges
    const w = 1 + Math.round(rim * 1.6);
    for (let dy = -R; dy <= R; dy++) {
      const k = Math.sqrt(Math.max(0, 1 - (dy * dy) / (R * R)));
      const half = Math.max(0, Math.round(w * k));
      for (let dx = -half; dx <= half; dx++) {
        const ridge = (dy & 1) === 0;
        px(ctx, X + dx, Y + dy, half === 0 || Math.abs(dx) === half ? INK : ridge ? GOLD[5] : GOLD[3]);
      }
    }
    // the rim catches the warm key light on its left edge
    if (rim > 0.2) {
      for (let dy = -R + 2; dy <= R - 2; dy++) px(ctx, X - 1, Y + dy, GOLD[6]);
    }
    return;
  }
  // outline + body
  ellipseFill(ctx, X, Y, rx + 1, R + 1, INK);
  ellipseFill(ctx, X, Y, rx, R, GOLD[2]);
  // raised rim: brighter on the lit (upper-left) side, darker on the lower-right
  ellipseRing(ctx, X, Y, rx - 0.5, R - 0.5, GOLD[1]);
  const litRim = (dy) => dy <= 0;
  for (let dy = -R; dy <= R; dy++) {
    const k = Math.sqrt(Math.max(0, 1 - (dy * dy) / (R * R)));
    const half = Math.round(rx * k);
    if (half < 0.5) continue;
    const col = litRim(dy) ? (dy < -R * 0.45 ? GOLD[7] : GOLD[6]) : GOLD[4];
    px(ctx, X - half, Y + dy, col);
    if (half > 1) px(ctx, X + half, Y + dy, litRim(dy) ? GOLD[4] : GOLD[2]);
  }
  // the face: a slightly recessed disc
  if (rx >= 2.1) {
    ellipseFill(ctx, X, Y, rx - 1.2, R - 1.4, GOLD[4]);
    // rim shadow where the raised edge meets the face
    for (let dy = -R + 2; dy <= R - 2; dy++) {
      const k = Math.sqrt(Math.max(0, 1 - (dy * dy) / ((R - 1.4) * (R - 1.4))));
      const half = Math.round((rx - 1.2) * k);
      if (half > 0) px(ctx, X + half, Y + dy, GOLD[3]);
    }
    if (face > 0.5) {
      // embossed star, lit from the top left
      const starR = Math.max(1.6, 3.4 * face);
      starEmboss(ctx, X, Y, starR, GOLD[3]);
      starEmboss(ctx, X - 1, Y - 1, Math.max(1, starR * 0.62), GOLD[5]);
      // the shine sweeping across the face
      if (flash > 0.06) {
        for (let dy = -R; dy <= R; dy++) {
          const k = Math.sqrt(Math.max(0, 1 - (dy * dy) / (R * R)));
          const half = Math.round((rx - 1) * k);
          const sx = Math.round(-half + (half * 2) * (0.15 + 0.7 * clamp(flash)) + dy * 0.4);
          if (Math.abs(sx - X) <= half && flash > 0.06) {
            px(ctx, sx, Y + dy, flash > 0.55 ? GOLD[7] : GOLD[6], clamp(flash * 1.1));
          }
        }
      }
    }
  }
  // edge light: the face turns away, the left rim takes the key light
  if (face < 0.6) {
    for (let dy = -R + 1; dy <= R - 1; dy++) px(ctx, X - Math.round(rx), Y + dy, GOLD[6], 0.8);
  }
}

/** Warm halo around the coin, swelling as the face catches the light. */
function drawCoinGlow(ctx, X, Y, state) {
  const { face, h, flash } = state;
  glowPx(ctx, X, Y, 20, GOLD[4], 0.28 + 0.12 * face);
  glowPx(ctx, X, Y - 1, 12, GOLD[6], 0.3 * face + 0.1);
  if (flash > 0.25) glowPx(ctx, X + 2, Y, 7, GOLD[7], 0.3 * flash);
}

/** Little twinkles around the coin, one after another (a whole number per loop -> seamless). */
function drawTwinkles(ctx, X, Y, state) {
  const { phase, z } = state;
  const S = state.seed;
  const T = duration;
  for (let i = 0; i < 5; i++) {
    const life = 0.35;
    const born = (i / 5) * T + rand(S, i, 3) * 0.08;
    const age = (((phase * T - born) % T) + T) % T;
    if (age > life) continue;
    const a = rand(S, i, 1) * TAU + i * 2.1;
    const d = 10 + rand(S, i, 2) * 5;
    const k = Math.sin((age / life) * Math.PI);
    const p = projectOffset(ctx, X, Y, a, d);
    sparkle(ctx, p.x, p.y - age * 8, Math.max(1, Math.round(2 * k)), GOLD[6], GOLD[7], 0.7 * k);
  }
}

function projectOffset(ctx, X, Y, a, d) {
  return { x: X + Math.cos(a) * d, y: Y + Math.sin(a) * d * 0.85 };
}

// ---- drawing: the floor --------------------------------------------------------------------------

/** The coin's floor shadow + warm light pool, pinned to the fixed world ground point. */
function drawFloor(ctx, project, point, state) {
  const g = project({ x: point.x, y: point.y, z: 0 });
  // shadow: an ellipse on the ground plane (design rx x ry where ry = rx * depth compression)
  const rx = state.shadowW;
  const ry = Math.max(1, rx * 0.55);
  ellipseFill(ctx, g.x, g.y, rx + 1.5, ry + 1, "#0b0812", state.shadowA * 0.55);
  ellipseFill(ctx, g.x, g.y, rx, ry, "#060409", state.shadowA * 0.8);
  // warm light pooled around it, brighter as the face turns to the camera
  groundDisc(ctx, project, { x: point.x, y: point.y }, 20, {
    step: 1,
    alphaAt: (u) => (0.16 + 0.14 * state.face) * (1 - u) * (1 - u),
    colorAt: () => GOLD[4],
  });
  // the coin reflects a little light straight down onto its own shadow
  glowPx(ctx, g.x, g.y, 5, GOLD[5], 0.22 + 0.12 * state.face);
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const point = coinPointOf(options.resolveAnchor);
  const state = coinStateAt(t, seed);
  const groundPoint = { x: point.x, y: point.y };
  return [
    {
      id: "coin-floor",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawFloor(ctx, project, point, state);
      },
    },
    {
      id: "coin",
      layer: "world",
      groundPoint,
      hoverZ: state.z,
      draw(ctx, project) {
        const p = project({ x: point.x, y: point.y, z: state.z });
        const X = Math.round(p.x);
        const Y = Math.round(p.y);
        drawCoinGlow(ctx, X, Y, state);
        drawCoin(ctx, X, Y, state);
        drawTwinkles(ctx, X, Y, state);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx coin-spin, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ duration: DUR, durationMs: DUR_MS, hoverZ: HOVER_Z, bob: BOB_Z, coinOffset: COIN_OFFSET, radius: R }),
  palette: GOLD,
  loopTime,
  coinPointOf,
  coinStateAt,
  /** Projected ground point of the coin's fixed world anchor (the shadow centre). */
  groundScreenAt(t, options = {}) {
    const point = coinPointOf(options.resolveAnchor);
    const project = options.project ?? ((q) => ({ x: 160 + q.x, y: 112 + q.y * 0.55 - (q.z ?? 0) * 0.85 }));
    return project({ x: point.x, y: point.y, z: 0 });
  },
  /** Projected coin centre at loop time t. */
  coinScreenAt(t, options = {}) {
    const point = coinPointOf(options.resolveAnchor);
    const state = coinStateAt(t, options.seed);
    const project = options.project ?? ((q) => ({ x: 160 + q.x, y: 112 + q.y * 0.55 - (q.z ?? 0) * 0.85 }));
    return project({ x: point.x, y: point.y, z: state.z });
  },
});