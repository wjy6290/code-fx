// Sample — pixelfx arcane/blink-out, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/arcane/blink-out.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see ../vendor/pixelfx/PROVENANCE.md; adapted from Sprite Fusion's blink, MIT).
// Beats kept: light streaks rush in to the chest while the body fills with light and a crackling rim builds; at
// 0.32 s the body flashes white and the pawn is gone from then on; the silhouette is squeezed into a vertical
// line of light, the line collapses to a point and pops in a flare of sparks; a translucent after-image thins
// away while the floor ring and the last embers fade. 1.6 s one-shot. Upstream `act.onBody`,
// `actorAlpha = t => (t < OUT ? 1 : 0)`, so the pawn is visible only up to the flash.
//
// Oblique rebuild (C6 body-pixel takeover + C4 crackling rim + C1 floor ring):
//   * before the flash the host draws the pawn normally; a `+1` overlay item lights the *live* body pixels
//     (`ctx.characterPixels("target", t)`) and crackles a rim just outside the silhouette, so the charge stays
//     glued to the host-drawn sprite;
//   * from OUT on a single `replaceActor: "target"` item owns the target slot: white frame -> horizontally
//     squeezed silhouette -> shrinking vertical line -> pop flare -> translucent after-image. The takeover item
//     remains for the rest of the effect because the pawn must stay hidden (upstream actorAlpha is 0 from OUT on);
//     by the end the after-image is gone and no body pixels remain;
//   * the pop throws 110 embers out of the body rows (design-space, closed-form in time), the floor ring and the
//     final afterglow are ground-anchored on the target's feet anchor;
//   * every frame is a pure function of (t, seed, facing, resolveAnchor, characterPixels).
//
// Fallback (host without the capability): no takeover item is emitted; the charge glow, the light line/point and
// the pop particles still render (`debug.snapshotOf(...).source === "fallback"`).

import { TAU, clamp, ease, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, glowPx, groundRing, linePx, pixel, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/arcane/blink-out.js";

export const id = "blink-out";
export const name = "闪现离场";
export const referenceEffectId = "pixelfx:arcane/blink-out";
export const duration = 1.6;
export const loop = false;
export const defaultSeed = 11;
export const description =
  "光流汇向胸口、身体被光填满同时轮廓电弧闪烁；0.32s 白闪后角色隐去，人影横向收成一道竖光、竖光再缩成一点并炸开成四散光屑；半透明残影淡去、地面光环与余烬散尽。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "光流汇聚/轮廓电弧" },
  { t: 0.32, label: "白闪/角色隐去" },
  { t: 0.38, label: "人影收成竖光" },
  { t: 0.48, label: "竖光缩成一点" },
  { t: 0.52, label: "爆点/光屑四散" },
  { t: 0.8, label: "残影淡去" },
  { t: 1.4, label: "地环/余烬散尽" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const OUT = 0.32; // flash: the pawn is hidden and the silhouette takes over
const SQUEEZE = 0.12; // squeezing the silhouette into a line
const COLLAPSE = 0.08; // collapsing the line into a point
const POP = OUT + SQUEEZE + COLLAPSE; // 0.52: the line pops
const GHOST = 0.6; // the after-image lives this long after the pop
const CLEAR = duration;
/** The body pose is committed at OUT: the takeover starts exactly on this pose. */
const SNAPSHOT_T = OUT;
const EMBERS = 110;

// Upstream pixelfx `arcane/blink-out.js` uses PAL.arcane (this repo's arcane palette, MIT).
const RAMP = Object.freeze(["#120a26", "#2a1658", "#3d2f9c", "#3f68d4", "#3fa8ec", "#86e0ff", "#d6f8ff", "#ffffff"]);
const WHITE = "#ffffff";
const SHADOW = "#07081a";

/** Opaque pixel with Bayer-dithered coverage (keeps every fill on the design grid). */
function ditheredPx(ctx, x, y, color, alpha) {
  if (alpha <= 0.02) return;
  const X = Math.round(x);
  const Y = Math.round(y);
  if (alpha < 0.97 && bayer(X, Y) >= alpha) return;
  style(ctx, color, 1);
  ctx.fillRect(X, Y, 1, 1);
}

// ---- the host's character-pixel snapshot ---------------------------------------------------------

function normalizeSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.pixels) || !snapshot.pixels.length) return null;
  const seen = new Set();
  const pixels = [];
  for (const point of snapshot.pixels) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const x = Math.round(point.x);
    const y = Math.round(point.y);
    const key = `${x},${y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : RAMP[3] });
  }
  if (!pixels.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of pixels) {
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }
  return {
    source: "characterPixels",
    actorId: "target",
    time: Number.isFinite(snapshot.time) ? snapshot.time : SNAPSHOT_T,
    pixels,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

/** The committed target body frame; a host without the capability returns a fallback marker. */
export function snapshotOf(options = {}) {
  const capability = options.characterPixels;
  if (typeof capability === "function") {
    try {
      const snapshot = normalizeSnapshot(capability("target", SNAPSHOT_T));
      if (snapshot) return snapshot;
    } catch {
      /* unknown actor / missing capability falls through to the fallback */
    }
  }
  return Object.freeze({ source: "fallback", actorId: "target", time: SNAPSHOT_T, pixels: Object.freeze([]), bounds: null });
}

/** The committed silhouette plus its lookup table / centre line (squeeze, line and after-image drawings). */
export function buildBody(options = {}) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length) return null;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { minX, minY, maxX, maxY, width, height } = snapshot.bounds;
  const cell = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
  const pixels = snapshot.pixels.map((point, index) => {
    const edge =
      !cell.has(`${point.x},${point.y - 1}`) ||
      !cell.has(`${point.x},${point.y + 1}`) ||
      !cell.has(`${point.x - 1},${point.y}`) ||
      !cell.has(`${point.x + 1},${point.y}`);
    return { index, x: point.x, y: point.y, color: point.color, edge };
  });
  return {
    source: snapshot.source,
    snapshotTime: SNAPSHOT_T,
    bounds: snapshot.bounds,
    pixels,
    lookup: new Map(pixels.map((point) => [`${point.x},${point.y}`, point])),
    seed,
    cx: minX + (width - 1) / 2,
    cy: minY + height * 0.55,
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
  };
}

// ---- jump-safe timeline helpers ------------------------------------------------------------------

/** 1 while the pawn is visible (host draws the sprite), 0 from OUT on (the takeover owns the slot). */
export const actorVisible = (t) => clamp(Number.isFinite(t) ? t : 0, 0, CLEAR) < OUT;

/** Which beat of the departure is playing at time t (telemetry + phase assertions). */
export function phaseAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time < OUT) return "charge";
  if (time < OUT + 0.05) return "flash";
  if (time < OUT + SQUEEZE) return "squeeze";
  if (time < POP) return "line";
  if (time < POP + 0.6) return "afterimage";
  return "tail";
}

/** Squeeze factor of the silhouette about its centre line (1 = full body, 0 = line). */
export function silhouetteSqueezeAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time <= OUT) return 1;
  if (time < OUT + 0.05) return 1;
  if (time < OUT + SQUEEZE) return 1 - ease.inCubic((time - OUT - 0.05) / (SQUEEZE - 0.05));
  return 0;
}

/** Half height (design px) of the collapsing line of light at time t. */
export function lineHeightAt(t, options = {}) {
  const model = buildBody(options);
  if (!model) return 0;
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time < OUT + SQUEEZE || time >= POP) return 0;
  return (model.height / 2 + 2) * (1 - ease.inQuad((time - OUT - SQUEEZE) / COLLAPSE));
}

/** Opacity of the translucent after-image at time t (0 once it is gone). */
export function afterimageAlphaAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time < POP || time >= POP + GHOST) return 0;
  return 0.5 * (1 - (time - POP) / GHOST);
}

/** Pop flare strength 0..1 over the 0.22 s after POP. */
export function flareAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const q = (time - POP) / 0.22;
  return q >= 0 && q < 1 ? 1 - q : 0;
}

// ---- target anchors ------------------------------------------------------------------------------

/** The target feet anchor at the queried time (the pop ring sits on it). */
export function resolveWorlds(options = {}, time = 0) {
  const feet = anchorOf(options.resolveAnchor, "target", "feet", Number.isFinite(time) ? time : 0, { x: 82, y: -30, z: 0 });
  return { feet };
}

// ---- drawing: the disappearing body (replaceActor: "target") -------------------------------------

/** Draw the committed silhouette squeezed horizontally about its centre line (inverse-sampled, no gaps). */
function drawSqueezed(ctx, model, sx, bodyColor, edgeColor, alpha = 1) {
  if (sx <= 0.02) return;
  const half = model.width / 2 + 1;
  const x0 = Math.floor(model.cx - half * sx);
  const x1 = Math.ceil(model.cx + half * sx);
  for (let X = x0; X <= x1; X += 1) {
    const srcX = Math.round(model.cx + (X + 0.5 - model.cx) / sx - 0.5);
    for (let Y = model.minY; Y <= model.maxY; Y += 1) {
      const point = model.lookup.get(`${srcX},${Y}`);
      if (!point) continue;
      ditheredPx(ctx, X, Y, point.edge ? edgeColor : bodyColor, alpha);
    }
  }
}

function drawShadow(ctx, feetScreen, t) {
  const k = 1 - smooth(OUT, POP + 0.25, t);
  if (k <= 0.02) return;
  const X = Math.round(feetScreen.x);
  const Y = Math.round(feetScreen.y);
  for (let dy = -3; dy <= 3; dy += 1) {
    const w = Math.floor(8 * Math.sqrt(Math.max(0, 1 - (dy * dy) / 12)));
    if (w <= 0) continue;
    style(ctx, SHADOW, 0.42 * k);
    ctx.fillRect(X - w, Y + dy, w * 2 + 1, 1);
  }
  for (let dy = -2; dy <= 2; dy += 1) {
    const w = Math.floor(5 * Math.sqrt(Math.max(0, 1 - (dy * dy) / 5)));
    if (w <= 0) continue;
    style(ctx, SHADOW, 0.24 * k);
    ctx.fillRect(X - w, Y + dy, w * 2 + 1, 1);
  }
}

function drawTakeover(ctx, project, t, model, seed, feet) {
  const feetScreen = project({ x: feet.x, y: feet.y, z: 0 });
  drawShadow(ctx, feetScreen, t);
  const phase = phaseAt(t);
  if (phase === "flash") {
    // a white frame, then the squeeze starts from the same pose
    drawSqueezed(ctx, model, 1, WHITE, RAMP[6]);
    glowPx(ctx, model.cx, model.cy, 40, RAMP[5], 0.8);
    glowPx(ctx, model.cx, model.cy, 16, WHITE, 0.55);
  } else if (phase === "squeeze") {
    const sx = silhouetteSqueezeAt(t);
    drawSqueezed(ctx, model, sx, WHITE, RAMP[6]);
    glowPx(ctx, model.cx, model.cy, 34, RAMP[5], 0.8);
    glowPx(ctx, model.cx, model.cy, 10, WHITE, 0.5);
  } else if (phase === "line") {
    // the line shrinks to a point
    const hh = (model.height / 2 + 2) * (1 - ease.inQuad((t - OUT - SQUEEZE) / COLLAPSE));
    for (let dy = -Math.floor(hh) - 3; dy <= Math.floor(hh) + 3; dy += 1) {
      const inside = Math.abs(dy) < hh;
      px(ctx, model.cx, model.cy + dy, inside ? WHITE : RAMP[6], inside ? 1 : 0.7);
    }
    if (hh > 4) {
      for (let dy = -Math.floor(hh * 0.7); dy <= Math.floor(hh * 0.7); dy += 1) {
        px(ctx, model.cx - 1, model.cy + dy, RAMP[5], 0.6);
        px(ctx, model.cx + 1, model.cy + dy, RAMP[5], 0.6);
      }
    }
    glowPx(ctx, model.cx, model.cy, 30, RAMP[5], 0.9);
    glowPx(ctx, model.cx, model.cy, 8, WHITE, 0.5);
  }
  if (phase === "afterimage") {
    // the translucent violet ghost it leaves behind, thinning away
    const alpha = afterimageAlphaAt(t);
    if (alpha > 0.02) {
      for (const point of model.pixels) {
        ditheredPx(ctx, point.x, point.y, point.edge ? RAMP[3] : RAMP[4], alpha);
      }
    }
    // the pop flare itself
    const flare = flareAt(t);
    if (flare > 0) {
      sparkle(ctx, model.cx, model.cy, Math.max(2, Math.round(20 * Math.pow(1 - (t - POP) / 0.22, 1.5) + 2)), WHITE, RAMP[6], flare);
      glowPx(ctx, model.cx, model.cy, Math.round(26 * flare + 4), RAMP[5], 0.5 * flare);
      glowPx(ctx, model.cx, model.cy, Math.round(10 * flare + 2), WHITE, 0.45 * flare);
      // a tiny expanding ring round the point
      const q = clamp((t - POP) / 0.22);
      const rr = 2 + 5 * ease.outCubic(q);
      for (let i = 0; i < 16; i += 1) {
        const a = (i / 16) * TAU;
        px(ctx, model.cx + Math.cos(a) * rr, model.cy + Math.sin(a) * rr, q < 0.3 ? WHITE : RAMP[5], 1 - q);
      }
    }
    // sparks sparkle at the point
    if (t > POP && t < POP + 0.3) {
      sparkle(ctx, model.cx, model.cy - 1, 3, RAMP[6], RAMP[5], 0.3 * (1 - (t - POP) / 0.3));
    }
  }
  // a tiny lingering motes trail after the ghost is gone (the effect's last visible body light)
  if (phase === "tail") {
    const k = 1 - smooth(POP + GHOST, CLEAR, t);
    if (k > 0.02) glowPx(ctx, model.cx, model.cy, 8, RAMP[3], 0.3 * k);
  }
}

/** Fallback (no characterPixels): light line -> point -> pop particles around the chest anchor. */
function drawFallbackDeparture(ctx, project, t, seed, feet) {
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const cx = base.x;
  const cy = base.y - 15;
  if (t < OUT) {
    glowPx(ctx, cx, cy, 22, RAMP[4], 0.4 * clamp(t / OUT));
    return;
  }
  if (t < POP) {
    const hh = Math.max(1, 14 * (1 - clamp((t - OUT) / (POP - OUT))) + 2);
    for (let dy = -Math.floor(hh); dy <= Math.floor(hh); dy += 1) px(ctx, cx, cy + dy, WHITE, 1);
    glowPx(ctx, cx, cy, 20, RAMP[5], 0.8);
    return;
  }
  const age = t - POP;
  for (let i = 0; i < 48; i += 1) {
    const life = randRange(seed, i, 501, 0.3, 0.9);
    if (age > life) continue;
    const a = rand(seed, i, 503) * TAU;
    const sp = randRange(seed, i, 505, 20, 100);
    const u = age / life;
    px(ctx, cx + Math.cos(a) * sp * age, cy + Math.sin(a) * sp * 0.7 * age - 22 * age, u < 0.3 ? WHITE : RAMP[5], 1 - u);
  }
  if (age < 0.22) {
    const q = age / 0.22;
    glowPx(ctx, cx, cy, 20, RAMP[5], 0.6 * (1 - q));
  }
}

// ---- drawing: charge overlay before the flash (host still draws the pawn) -------------------------

function drawChargeOverlay(ctx, project, t, seed, feet, livePixels) {
  if (t >= OUT) return;
  const k = clamp(t / OUT);
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const core = { x: base.x, y: base.y - 14 };
  // gathering streaks rushing in to the chest
  for (let i = 0; i < 20; i += 1) {
    const t0 = rand(seed, i, 601) * (OUT - 0.06);
    const life = randRange(seed, i, 603, 0.1, 0.18);
    const age = t - t0;
    if (age < 0 || age > life) continue;
    const a = rand(seed, i, 605) * TAU;
    const distance = randRange(seed, i, 607, 22, 44);
    const q = (Math.exp(3 * (age / life)) - 1) / (Math.exp(3) - 1);
    const sx = core.x + Math.cos(a) * distance * (1 - q);
    const sy = core.y + Math.sin(a) * distance * 0.8 * (1 - q);
    const l = Math.hypot(sx - core.x, sy - core.y) || 1;
    linePx(ctx, sx, sy, sx + ((core.x - sx) / l) * 3, sy + ((core.y - sy) / l) * 3, i % 2 ? RAMP[5] : RAMP[6], 0.7);
  }
  // the body fills with light; the lit pixels most (aligned with the live host sprite)
  if (livePixels && livePixels.pixels.length) {
    const frame = Math.floor(t * 30);
    for (const point of livePixels.pixels) {
      if (point.edge) {
        // crackling rim just outside the silhouette
        if (rand(seed, point.x + point.y * 977, frame + 5) < 0.25 + 0.65 * k) {
          px(ctx, point.x, point.y, k > 0.6 && rand(seed, point.x, frame + 7) < 0.5 ? WHITE : RAMP[6], 1);
        }
      } else {
        ditheredPx(ctx, point.x, point.y, RAMP[6], 0.25 * k * k);
      }
    }
  }
  glowPx(ctx, core.x, core.y, 26, RAMP[5], 0.5 * k);
  glowPx(ctx, core.x, core.y, 12, RAMP[6], 0.3 * k * k);
  if (k > 0.6) sparkle(ctx, core.x, core.y, Math.round(3 * k), RAMP[6], RAMP[5], 0.5 * k);
}

// ---- drawing: pop embers / floor ring (world + ground) -------------------------------------------

function drawPopEmbers(ctx, project, t, seed, feet, model) {
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const cx = model ? model.cx : base.x;
  const cy = model ? model.cy : base.y - 15;
  const age = t - POP;
  if (age < 0) return;
  for (let i = 0; i < EMBERS; i += 1) {
    const at = POP + rand(seed, i, 701) * 0.02;
    const a = t - at;
    const life = randRange(seed, i, 703, 0.5, 0.95);
    if (a < 0 || a > life) continue;
    const side = rand(seed, i, 705) < 0.5 ? -1 : 1;
    const speed = randRange(seed, i, 707, 25, 105);
    const row = model ? model.minY + 2 + rand(seed, i, 709) * Math.max(1, model.height - 3) : cy;
    const u = a / life;
    // outward burst then gravity: embers drift up a little and fall away
    const x = cx + side * speed * a * (1 - 0.25 * u);
    const y = row - randRange(seed, i, 711, 10, 50) * a + 90 * a * a;
    const color = u < 0.2 ? WHITE : u < 0.45 ? RAMP[6] : u < 0.75 ? RAMP[5] : RAMP[4];
    px(ctx, x, y, color, 1 - u);
  }
  // fast sparks and a scattered star or two
  for (let i = 0; i < 18; i += 1) {
    const life = randRange(seed, i, 721, 0.2, 0.5);
    if (age > life) continue;
    const a = rand(seed, i, 723) * TAU;
    const sp = randRange(seed, i, 725, 80, 240);
    const u = age / life;
    px(ctx, cx + Math.cos(a) * sp * age, cy + Math.sin(a) * sp * 0.8 * age - 40 * age, u < 0.4 ? WHITE : RAMP[6], 1 - u);
  }
  for (let i = 0; i < 14; i += 1) {
    const life = randRange(seed, i, 731, 0.4, 0.9);
    if (age > life) continue;
    const a = rand(seed, i, 733) * TAU;
    const sp = randRange(seed, i, 735, 20, 110);
    const u = age / life;
    sparkle(ctx, cx + Math.cos(a) * sp * age, cy + Math.sin(a) * sp * 0.8 * age - 20 * age, u < 0.5 ? 2 : 1, RAMP[6], RAMP[5], 1 - u);
  }
}

function drawFloor(ctx, project, t, seed, feet) {
  // gathering glow before the flash
  const charge = smooth(0, OUT, t) * (1 - smooth(OUT, OUT + 0.3, t));
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  if (charge > 0.02) glowPx(ctx, base.x, base.y, 20, RAMP[4], 0.25 * charge);
  // the pop ring on the floor
  const k = (t - POP) / 0.5;
  if (k >= 0 && k < 1) {
    const radius = 4 + 30 * ease.outCubic(k);
    groundRing(ctx, project, feet, { radius, color: RAMP[5], alpha: 0.85 * (1 - k), thickness: Math.max(1, Math.round(3 * (1 - k))) });
    groundRing(ctx, project, feet, { radius: Math.max(1, radius - 2), color: RAMP[6], alpha: 0.55 * (1 - k) });
    glowPx(ctx, base.x, base.y, 20, RAMP[5], 0.4 * (1 - k));
  }
  // last afterglow on the floor until the effect clears
  const tail = 1 - smooth(POP + 0.4, CLEAR, t);
  if (t > POP + 0.4 && tail > 0.02) {
    glowPx(ctx, base.x, base.y, 12, RAMP[3], 0.14 * tail);
    for (let i = 0; i < 6; i += 1) {
      const at = POP + 0.5 + rand(seed, i, 741) * 0.7;
      const age = t - at;
      const life = randRange(seed, i, 743, 0.25, 0.45);
      if (age < 0 || age > life) continue;
      const u = age / life;
      px(ctx, base.x + randRange(seed, i, 745, -7, 7), base.y - 2 - age * 14, u < 0.3 ? RAMP[5] : RAMP[3], 0.7 * (1 - u));
    }
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet } = resolveWorlds(options, time);
  const model = buildBody({ ...options, seed });
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [];

  // ---- ground: charge glow, pop ring, last afterglow
  items.push({
    id: "blink-out-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFloor(ctx, project, time, seed, feet);
    },
  });

  // ---- the charge: the host still draws the pawn, we light its body and crackle its rim from the front
  const livePixels =
    time < OUT && typeof options.characterPixels === "function"
      ? (() => {
          try {
            const snapshot = options.characterPixels("target", time);
            if (snapshot && Array.isArray(snapshot.pixels)) {
              const cell = new Set(snapshot.pixels.map((point) => `${Math.round(point.x)},${Math.round(point.y)}`));
              return {
                pixels: snapshot.pixels.map((point) => ({
                  x: Math.round(point.x),
                  y: Math.round(point.y),
                  edge:
                    !cell.has(`${Math.round(point.x) - 1},${Math.round(point.y)}`) ||
                    !cell.has(`${Math.round(point.x) + 1},${Math.round(point.y)}`) ||
                    !cell.has(`${Math.round(point.x)},${Math.round(point.y) - 1}`) ||
                    !cell.has(`${Math.round(point.x)},${Math.round(point.y) + 1}`),
                })),
              };
            }
          } catch {
            /* the overlay degrades to the anchor glow */
          }
          return null;
        })()
      : null;
  items.push({
    id: "blink-out-charge",
    layer: "world",
    actor: "target",
    relativeOrder: 1,
    groundPoint,
    draw(ctx, project) {
      drawChargeOverlay(ctx, project, time, seed, feet, livePixels);
    },
  });

  // ---- the departing body: takeover item while the host must not draw the pawn (t >= OUT)
  if (time >= OUT) {
    if (model) {
      items.push({
        id: "blink-out-body",
        layer: "world",
        replaceActor: "target",
        draw(ctx, project) {
          drawTakeover(ctx, project, time, model, seed, feet);
        },
      });
    } else {
      items.push({
        id: "blink-out-body-fallback",
        layer: "world",
        groundPoint,
        draw(ctx, project) {
          drawFallbackDeparture(ctx, project, time, seed, feet);
        },
      });
    }
  }

  // ---- the pop: embers streaming out of the body rows
  items.push({
    id: "blink-out-embers",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      drawPopEmbers(ctx, project, time, seed, feet, model);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx arcane/blink-out, MIT) for the horizontal reference canvas. */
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

// ---- test/telemetry hooks (not part of the sample interface) -------------------------------------

/** Width in design px of the departing silhouette at time t (0 in the line/pop phase, full while charged). */
function silhouetteWidthAt(t, options = {}) {
  const model = buildBody(options);
  if (!model) return 0;
  return model.width * silhouetteSqueezeAt(t);
}

/** Remaining translucent after-image pixels at time t (must reach 0 before the effect ends). */
function afterimagePixels(t, options = {}) {
  const model = buildBody(options);
  if (!model) return [];
  const alpha = afterimageAlphaAt(t);
  if (alpha <= 0.02) return [];
  return model.pixels.map((point) => ({ x: point.x, y: point.y, edge: point.edge, alpha }));
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    out: OUT,
    squeeze: SQUEEZE,
    collapse: COLLAPSE,
    pop: POP,
    ghost: GHOST,
    snapshotTime: SNAPSHOT_T,
    embers: EMBERS,
  }),
  snapshotTime: SNAPSHOT_T,
  snapshotOf,
  buildBody,
  actorVisible,
  phaseAt,
  silhouetteSqueezeAt,
  silhouetteWidthAt,
  lineHeightAt,
  afterimageAlphaAt,
  afterimagePixels,
  flareAt,
  resolveWorlds,
});