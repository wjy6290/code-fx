// Sample — pixelfx ui/damage-number, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ui/damage-number.js` at 5294518c (see ../vendor/pixelfx/PROVENANCE.md).
// Beats kept: the hit lands in a spiky white-hot star with a glint and an expanding ring; the number punches out
// big and white, is thrown up and out, lands with a little hop, then lifts and fades away (~1.05s one-shot).
//
// Oblique rebuild — this sample is screen-space UI anchored to a world hit point:
//   * HIT_T = 0 is the hit instant: the target's `resolveAnchor("target", "hit", HIT_T)` is queried *once, at the
//     fixed hit time*, so jumping to any frame gives the same number anchor. The world point is only turned into
//     design pixels by the `project` the host passes into `draw`, which keeps the sample projection-agnostic;
//   * the glyphs are drawn with `lib/pixel.mjs` `pixelText`: upright 3x5 bitmap glyphs on the integer design grid
//     (integer scale 2–3, dark outline) — never rotated, so the number stays readable at all eight facings. The
//     pop/rise/land/hop/fade motion is authored in design pixels relative to the projected hit anchor;
//   * upstream draws a large custom font with a fractional squash/hop and a gradient; a 3x5 font cannot squash
//     without blurring pixels, so the landing beat is carried by an integer-safe impact ring instead (documented
//     deviation in the report). Everything is drawn on `layer: "screen"` after the world pass — it is UI, and the
//     screen layer never turns with the camera.
//
// The frame is a pure function of (t, seed, facing, resolveAnchor): the hit anchor is captured at HIT_T and the
// number's motion is a closed-form function of t.

import { TAU, clamp, ease, rand, randRange, sanitizeSeed, seg } from "../lib/math.mjs";
import { disc, ellipseRing, glowPx, linePx, pixel, pixelText, sparkle, style, textPixelSize } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ui/damage-number.js";

export const id = "damage-number";
export const name = "伤害数字";
export const referenceEffectId = "pixelfx:ui/damage-number";
export const duration = 1.05;
export const loop = false;
export const defaultSeed = 2;
export const description =
  "命中瞬间的屏幕空间伤害数字：白色星芒与扩散环 → 数字弹出（3→2 倍整数放大）→ 上抛落地小跳 → 边升边淡出；正立像素字形，任意朝向都清晰。";

export const keyframes = Object.freeze([
  { t: 0.02, label: "命中星芒" },
  { t: 0.1, label: "数字弹出" },
  { t: 0.19, label: "上抛顶点" },
  { t: 0.39, label: "落地小跳" },
  { t: 0.62, label: "静止悬停" },
  { t: 0.92, label: "升起淡出" },
  { t: 1.04, label: "消散" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const HIT_T = 0; // the hit itself: effect-local zero
const FADE = 0.84; // the number starts lifting/fading
const DURATION = 1.05; // one-shot length (upstream 1.05s)
const LAND_T = 175 / 450; // y = -175t + 450t² lands after 0.389s (upstream gravity 900, vy0 -175)
const HOP_V = 63; // the landing hop bounces up at 63 px/s (upstream vy*0.36)
const HOP_T = LAND_T + (2 * HOP_V) / 900; // ...and settles after 0.14s
const SPARK_G = 900;

// Upstream pixelfx `ui/damage-number.js` palette (MIT): a blood red ramp.
const C = Object.freeze(["#1a0508", "#4a0b12", "#8c1420", "#d42a2e", "#ff5a4a", "#ff9a86", "#ffd8cc", "#ffffff"]);
const WHITE = "#ffffff";

const MAX_TEXT = 9;

/** The displayed number: the effect's own default, or the host's `options.text` (upstream exposes it as an option). */
export function textOf(options = {}) {
  const raw = options.text === undefined || options.text === null ? "-27" : options.text;
  const text = String(raw).slice(0, MAX_TEXT);
  return text.length ? text : "-27";
}

/** The committed hit point (world space) — queried at the fixed hit time, never at the current frame. */
export function hitWorldOf(options = {}) {
  return anchorOf(options.resolveAnchor, "target", "hit", HIT_T, { x: 82, y: -30, z: 13 });
}

// ---- closed-form number motion ------------------------------------------------------------------

/**
 * The number's design-pixel motion relative to the projected hit point:
 * `dx` throws it a little to the right, `dy` is the arc (up / land / one hop / settle), then the fade lift.
 * `scale` is the integer glyph scale (3 fresh out of the punch, 2 thereafter).
 */
export function stateAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const out = seg(time, FADE, DURATION);
  let rise;
  if (time < LAND_T) rise = -175 * time + 450 * time * time;
  else if (time < HOP_T) {
    const a = time - LAND_T;
    rise = -HOP_V * a + 450 * a * a;
  } else rise = 0;
  const dx = 17 * (1 - Math.exp(-2 * time)); // upstream vx0 34 with drag 2
  const dy = rise - 6 * ease.inQuad(out); // ...and lifts 6px while it fades out
  const scale = clamp(Math.round(2 + 1.4 * Math.exp(-time * 22) * Math.cos(time * 30)), 2, 3);
  const alpha = clamp(1 - out);
  return { t: time, dx, dy, scale, out, alpha, visible: out < 1 && alpha > 0 };
}

// ---- drawing: hit spark, glow, upright glyphs ---------------------------------------------------

function drawHit(ctx, project, t, seed, hitWorld) {
  const anchor = project(hitWorld);
  const cx = Math.round(anchor.x);
  const cy = Math.round(anchor.y + 3); // the spark sits just under the number's pop origin
  // the hit: two frames of a spiky white-hot star
  if (t < 0.07) {
    const big = t < 0.035;
    for (let i = 0; i < 9; i += 1) {
      const angle = (i / 9) * TAU + randRange(seed, i, 1, -0.2, 0.2);
      const length = randRange(seed, i, 3, 8, 14) * (big ? 1 : 1.3);
      const dx = Math.cos(angle) * length;
      const dy = Math.sin(angle) * length;
      if (big) {
        // a fat spike: a red rim either side of a white-hot core that narrows to the tip
        const nx = -Math.sin(angle);
        const ny = Math.cos(angle);
        linePx(ctx, cx + nx, cy + ny, cx + dx * 0.7 + nx, cy + dy * 0.7 + ny, C[4], 1);
        linePx(ctx, cx - nx, cy - ny, cx + dx * 0.7 - nx, cy + dy * 0.7 - ny, C[4], 1);
        linePx(ctx, cx, cy, cx + dx, cy + dy, WHITE, 1);
      } else {
        linePx(ctx, cx + dx * 0.45, cy + dy * 0.45, cx + dx, cy + dy, i % 2 ? C[6] : C[5], 1);
      }
    }
    if (big) disc(ctx, cx, cy, 3, WHITE);
  } else if (t < 0.16) {
    sparkle(ctx, cx, cy, Math.max(1, Math.round(5 * (1 - (t - 0.07) / 0.09))), WHITE, C[5], 0.6);
  }
  // the expanding hit ring
  const ring = t / 0.22;
  if (ring < 1) {
    ellipseRing(ctx, cx, cy, 3 + 10 * ease.outCubic(ring), Math.max(1, 2 * (1 - ring)), ring < 0.4 ? WHITE : C[5], 1.2 - ring);
  }
  // sparks thrown up and out of the hit
  for (let i = 0; i < 9; i += 1) {
    const life = randRange(seed, i, 5, 0.1, 0.25);
    if (t > life) continue;
    const angle = randRange(seed, i, 7, -Math.PI * 0.95, -0.05) + (i % 2 ? Math.PI * 0.08 : 0);
    const speed = randRange(seed, i, 9, 90, 200);
    const x = cx + Math.cos(angle) * speed * t;
    const y = cy + Math.sin(angle) * speed * t + 0.5 * SPARK_G * t * t;
    style(ctx, t / life < 0.5 ? C[5] : C[3], 1 - t / life);
    pixel(ctx, x, y);
  }
  // integer-safe landing cue (upstream squashes the big font here; the 3x5 font stays crisp instead)
  const landAge = t - LAND_T;
  if (landAge >= 0 && landAge < 0.12) {
    const k = 1 - landAge / 0.12;
    const u = ease.outCubic(landAge / 0.12);
    const bx = Math.round(anchor.x + 17 * (1 - Math.exp(-2 * t)));
    const by = Math.round(anchor.y + 2);
    ellipseRing(ctx, bx, by, 3 + 8 * u, 2 + 4 * u, C[5], 0.55 * k);
    style(ctx, C[6], 0.7 * k);
    pixel(ctx, bx - 7, by);
    pixel(ctx, bx + 7, by);
  }
}

function drawGlow(ctx, project, t, hitWorld, text) {
  const state = stateAt(t);
  if (!state.visible) return;
  const anchor = project(hitWorld);
  const size = textPixelSize(text, { scale: state.scale, spacing: 1 });
  const cx = Math.round(anchor.x + state.dx);
  const cy = Math.round(anchor.y + state.dy - size.height / 2);
  const flashBoost = t < 0.1 ? 0.4 * (1 - t / 0.1) : 0;
  glowPx(ctx, cx, cy, 18 + flashBoost * 10, C[4], 0.3 * state.alpha + flashBoost);
  // a faint red glow under the number keeps it readable over the dark hit spark
  glowPx(ctx, cx, cy + Math.round(size.height / 2) + 4, 10, C[3], 0.12 * state.alpha);
}

/** Draw the upright 3x5 glyph run and return its integer box (also used by debug.paintGlyphAt). */
function drawGlyph(ctx, project, t, options) {
  const state = stateAt(t);
  const text = options.text;
  const size = textPixelSize(text, { scale: state.scale, spacing: 1 });
  const anchor = project(options.hitWorld);
  const x = Math.round(anchor.x + state.dx) - Math.floor(size.width / 2);
  const y = Math.round(anchor.y + state.dy) - size.height;
  const box = { x, y, width: size.width, height: size.height, scale: state.scale, alpha: state.alpha, out: state.out };
  if (!state.visible) return box;
  const color = t < 0.035 ? WHITE : t < 0.07 ? C[6] : C[4];
  pixelText(ctx, text, x, y, {
    scale: state.scale,
    spacing: 1,
    color,
    outline: C[0],
    shadow: C[0],
    alpha: state.alpha,
    align: "left",
  });
  return box;
}

// ---- recorder (debug parity: the recorded plan is byte-identical to what the host draws) --------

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

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, text?:string}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times are clamped to the first frame; the one-shot is empty from its duration on, by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const hitWorld = hitWorldOf(options);
  const text = textOf(options);
  const context = { seed, text, hitWorld };
  return [
    {
      id: "damage-number-hit",
      layer: "screen",
      draw(ctx, project) {
        drawHit(ctx, project, time, seed, hitWorld);
      },
    },
    {
      id: "damage-number-glow",
      layer: "screen",
      draw(ctx, project) {
        drawGlow(ctx, project, time, hitWorld, text);
      },
    },
    {
      id: "damage-number-glyph",
      layer: "screen",
      draw(ctx, project) {
        drawGlyph(ctx, project, time, context);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx ui/damage-number, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "dark",
  });
}

// ---- test/telemetry hooks (not part of the sample interface) -------------------------------------

function projectFn(project) {
  return typeof project === "function" ? project : ({ x, y, z = 0 }) => ({ x: 160 + x, y: 112 + y * 0.55 - z * 0.85 });
}

/** Ordered screen fills the glyph item paints at time t (needs the host projection). */
function paintGlyphAt(t, options = {}, project) {
  const state = stateAt(t);
  const context = { seed: sanitizeSeed(options.seed, defaultSeed), text: textOf(options), hitWorld: hitWorldOf(options) };
  const recorder = recorderCtx();
  const box = drawGlyph(recorder, projectFn(project), clamp(Number.isFinite(t) ? t : 0, 0, DURATION), context);
  return { state, box, calls: recorder.calls };
}

/** Ordered screen fills the hit-spark item paints at time t (needs the host projection). */
function paintHitAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const recorder = recorderCtx();
  drawHit(recorder, projectFn(project), time, sanitizeSeed(options.seed, defaultSeed), hitWorldOf(options));
  return { calls: recorder.calls };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    hitTime: HIT_T,
    fade: FADE,
    duration: DURATION,
    landT: LAND_T,
    hopT: HOP_T,
    sparkGravity: SPARK_G,
  }),
  hitTime: HIT_T,
  textOf,
  hitWorldOf,
  stateAt,
  paintGlyphAt,
  paintHitAt,
  palette: C,
});