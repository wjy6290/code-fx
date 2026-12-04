// Sample — pixelfx arcane/blink-in, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/arcane/blink-in.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see ../vendor/pixelfx/PROVENANCE.md; adapted from Sprite Fusion's blink, MIT).
// Beats kept: glittering bits spiral in to a point of light; the point opens into a vertical line of light; the
// line opens sideways into a white silhouette (squeezed horizontally, like the original's `squeezed` helper);
// at 0.48 s the white silhouette *is* the caster and the pawn becomes visible; the arrival flares and the light
// cools off the new body while a star burst and a floor ring fade. 1.4 s one-shot. Upstream `act.onBody`,
// `actorAlpha = t => (t < ARRIVE ? 0 : 1)`, so the pawn is hidden until the silhouette has opened.
//
// Oblique rebuild (C6 body-pixel takeover + C4 arrival flash; the original has almost no ground content):
//   * the target's visible pixels are fetched through `ctx.characterPixels("target", SNAPSHOT_T)` with the pose
//     committed at ARRIVE (the pose the host starts drawing when the takeover ends). While the pawn is hidden a
//     single `replaceActor: "target"` item owns the target slot: spiralling bits -> point -> vertical line ->
//     horizontally squeezed white silhouette, opening about the body's own centre line;
//   * the takeover ends exactly at ARRIVE; a `+1` overlay item then flashes the full white silhouette for a few
//     frames and cools the rim off the *live* body pixels, so the light stays glued to the host-drawn sprite;
//   * the arrival star burst / sparks / floor ring are world items; the floor ring is anchored on the target's
//     feet anchor (the original's ring lives on the floor plane, the acceptance suite pins the anchor);
//   * the whole frame is a pure function of (t, seed, facing, resolveAnchor, characterPixels): bit spirals and
//     the opening are closed-form in time and hashed from the seed.
//
// Fallback (host without the capability): no takeover item is emitted; the bit spiral, the line of light and the
// arrival flash still render around the target's chest anchor (`debug.snapshotOf(...).source === "fallback"`).

import { TAU, clamp, ease, lerp, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { glowPx, groundRing, linePx, pixel, px, rect, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/arcane/blink-in.js";

export const id = "blink-in";
export const name = "闪现入场";
export const referenceEffectId = "pixelfx:arcane/blink-in";
export const duration = 1.4;
export const loop = false;
export const defaultSeed = 12;
export const description =
  "光屑螺旋汇聚成一点亮光，亮点先拉成竖线、再向两侧张开成白色人影（横向挤压展开）；0.48s 人影即为本人、恢复原精灵并被抵达闪光点亮，光晕与描边从新身体上冷却，星光四散、地面光环扩散后散尽。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "光屑螺旋汇聚" },
  { t: 0.26, label: "聚成亮点" },
  { t: 0.36, label: "张开成竖线" },
  { t: 0.44, label: "向两侧张开成人影" },
  { t: 0.48, label: "抵达/恢复原精灵" },
  { t: 0.9, label: "光晕冷却" },
  { t: 1.3, label: "星光/地环散尽" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const LINE = 0.26; // the gathering point opens into a line
const GROW = 0.1; // the line stretches up and down
const OPEN = 0.12; // the line opens sideways into the silhouette
const ARRIVE = LINE + GROW + OPEN; // 0.48: the pawn becomes visible
const COOL = 0.42; // the light cools off the new body
const CLEAR = duration;
/** The body pose is committed at ARRIVE: the takeover ends exactly on the pose the host resumes drawing. */
const SNAPSHOT_T = ARRIVE;
const BITS = 120;

// Upstream pixelfx `arcane/blink-in.js` uses PAL.arcane (this repo's arcane palette, MIT).
const RAMP = Object.freeze(["#120a26", "#2a1658", "#3d2f9c", "#3f68d4", "#3fa8ec", "#86e0ff", "#d6f8ff", "#ffffff"]);
const WHITE = "#ffffff";
const SHADOW = "#07081a";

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

/** The committed silhouette plus its lookup table and centre line (used by the squeeze/line drawings). */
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
  const lookup = new Map(pixels.map((point) => [`${point.x},${point.y}`, point]));
  return {
    source: snapshot.source,
    snapshotTime: SNAPSHOT_T,
    bounds: snapshot.bounds,
    pixels,
    lookup,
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

/** 1 while the pawn is hidden (the takeover owns the slot), 0 from ARRIVE on. */
export const actorHidden = (t) => clamp(Number.isFinite(t) ? t : 0, 0, CLEAR) < ARRIVE;

/** Squeeze factor of the silhouette about its centre line: 0 at the line, 1 when fully open. */
export function silhouetteSqueezeAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time < LINE + GROW) return 0;
  return ease.outCubic(clamp((time - LINE - GROW) / OPEN));
}

/** Height (design px, half) of the vertical line of light at time t. */
export function lineHeightAt(t, options = {}) {
  const model = buildBody(options);
  if (!model) return 0;
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time < LINE || time >= LINE + GROW) return 0;
  return (model.height / 2 + 3) * ease.outCubic((time - LINE) / GROW);
}

/** Scale of the arrival flare at time t (0 = gone). */
export function flareAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const q = (time - ARRIVE) / 0.2;
  return q >= 0 && q < 1 ? 1 - q : 0;
}

/**
 * The converging bits (all state is a closed form of time, hashed from the seed and the committed silhouette, so
 * drawing a frame and the telemetry hook always agree).
 */
export function bitsOf(options = {}) {
  const model = buildBody(options);
  if (!model) return [];
  const seed = model.seed;
  const list = [];
  for (let i = 0; i < BITS; i += 1) {
    const a = rand(seed, i, 101) * TAU;
    const d = randRange(seed, i, 103, 16, 46);
    const ty = model.minY + randRange(seed, i, 105, 3, Math.max(4, model.height - 2));
    let oy = Math.sin(a) * d * 0.8 - 6;
    if (ty + oy > model.maxY + 4) oy = -Math.abs(oy) - 2; // none start below the feet
    list.push({
      tx: model.cx + randRange(seed, i, 107, -1, 1),
      ty,
      ox: Math.cos(a) * d,
      oy,
      t0: rand(seed, i, 109) * 0.1,
      t1: LINE + randRange(seed, i, 111, -0.02, GROW),
      spin: randRange(seed, i, 113, 0.8, 1.8) * (rand(seed, i, 115) < 0.5 ? -1 : 1),
      color: [WHITE, RAMP[6], RAMP[6], RAMP[5], RAMP[4]][Math.floor(rand(seed, i, 117) * 5)],
    });
  }
  return list;
}

/** Position of one converging bit at time t (design space) and its arrival progress k. */
export function bitAt(bit, t) {
  const span = Math.max(1e-4, bit.t1 - bit.t0);
  const k = clamp((t - bit.t0) / span);
  const e = ease.outCubic(k);
  const r = 1 - e;
  const sp = bit.spin * r * 1.2;
  const ox = bit.ox * Math.cos(sp) - bit.oy * Math.sin(sp);
  const oy = bit.ox * Math.sin(sp) + bit.oy * Math.cos(sp);
  return { x: bit.tx + ox * r, y: bit.ty + oy * r, k, r };
}

// ---- target anchors ------------------------------------------------------------------------------

/** The target feet anchor at the queried time (the arrival ring sits on it). */
export function resolveWorlds(options = {}, time = 0) {
  const feet = anchorOf(options.resolveAnchor, "target", "feet", Number.isFinite(time) ? time : 0, { x: 82, y: -30, z: 0 });
  return { feet };
}

// ---- drawing: the arriving body (replaceActor: "target") -----------------------------------------

/** Draw the committed silhouette squeezed horizontally about its centre line (inverse-sampled, no gaps). */
function drawSqueezed(ctx, model, sx, bodyColor, edgeColor) {
  if (sx <= 0.02) return;
  const half = model.width / 2 + 1;
  const x0 = Math.floor(model.cx - half * sx);
  const x1 = Math.ceil(model.cx + half * sx);
  for (let X = x0; X <= x1; X += 1) {
    const srcX = Math.round(model.cx + (X + 0.5 - model.cx) / sx - 0.5);
    for (let Y = model.minY; Y <= model.maxY; Y += 1) {
      const point = model.lookup.get(`${srcX},${Y}`);
      if (!point) continue;
      style(ctx, point.edge ? edgeColor : bodyColor, 1);
      pixel(ctx, X, Y);
    }
  }
}

function drawArrivingBody(ctx, project, t, model, bits, feet) {
  const feetScreen = project({ x: feet.x, y: feet.y, z: 0 });
  // faint shadow while the light weaves the body together
  const shadowK = smooth(0, ARRIVE, t) * 0.45;
  if (shadowK > 0.02) {
    ellipseFillShadow(ctx, feetScreen.x, feetScreen.y, shadowK);
  }
  // 1) the bits spiral in toward the growing point of light
  if (t < LINE + 0.02) {
    for (const bit of bits) {
      if (t < bit.t0 || t > bit.t1 + 0.02) continue;
      const at = bitAt(bit, t);
      const color = at.k > 0.75 ? WHITE : bit.color;
      px(ctx, at.x, at.y, color, Math.min(1, 0.35 + at.k * 2));
      if (at.k > 0.55) {
        const prev = bitAt(bit, t - 0.015);
        px(ctx, (at.x + prev.x) / 2, (at.y + prev.y) / 2, RAMP[5], 0.8);
      }
      if (at.k > 0.8) glowPx(ctx, at.x, at.y, 3, RAMP[6], 0.3);
    }
  }
  if (t >= LINE - 0.04 && t < LINE) {
    // the point of light where it gathers
    const q = (t - LINE + 0.04) / 0.04;
    sparkle(ctx, model.cx, model.cy, Math.max(1, Math.round(2 + 3 * q)), RAMP[6], RAMP[5], 0.6);
  } else if (t >= LINE && t < LINE + GROW) {
    // it opens into a line, top to bottom
    const hh = (model.height / 2 + 3) * ease.outCubic(clamp((t - LINE) / GROW));
    for (let dy = -hh - 2; dy <= hh + 2; dy += 1) {
      const inside = Math.abs(dy) < hh;
      px(ctx, model.cx, model.cy + dy, inside ? WHITE : RAMP[6], inside ? 1 : 0.7);
    }
    for (let dy = -hh * 0.7; dy <= hh * 0.7; dy += 1) {
      px(ctx, model.cx - 1, model.cy + dy, RAMP[5], 0.6);
      px(ctx, model.cx + 1, model.cy + dy, RAMP[5], 0.6);
    }
    glowPx(ctx, model.cx, model.cy, 14, RAMP[5], 0.6);
    glowPx(ctx, model.cx, model.cy, 5, WHITE, 0.45);
  } else if (t >= LINE + GROW && t < ARRIVE) {
    // the line opens sideways into the white silhouette, white hot
    const sx = silhouetteSqueezeAt(t);
    drawSqueezed(ctx, model, sx, WHITE, RAMP[6]);
    glowPx(ctx, model.cx, model.cy, 18, RAMP[5], 0.5);
    glowPx(ctx, model.cx, model.cy, 7, WHITE, 0.4);
    // the opening edges throw light outward
    for (let i = 0; i < 6; i += 1) {
      const side = i % 2 ? -1 : 1;
      const q = (i / 6 + t * 2) % 1;
      const ex = model.cx + side * (model.width / 2 + 2) * sx * (0.6 + 0.4 * q);
      if (q < 0.5) px(ctx, ex, model.cy + randRange(seedOf(model), i, 211, -model.height / 2, model.height / 2), RAMP[6], 0.7 * (1 - q));
    }
  }
  if (t >= ARRIVE) {
    // the full white silhouette holds for a couple of frames while the host draws the body under it
    const age = t - ARRIVE;
    if (age < 0.06) drawSqueezed(ctx, model, 1, WHITE, RAMP[6]);
  }
}

/** Tiny helper: the shadow ellipse the takeover has to paint itself (the host stops drawing the sprite). */
function ellipseFillShadow(ctx, cx, cy, k) {
  const X = Math.round(cx);
  const Y = Math.round(cy);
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

const seedOf = (model) => model.seed ?? defaultSeed;

/** Fallback (no characterPixels): point -> line -> white silhouette burst around the chest anchor. */
function drawFallbackArrival(ctx, project, t, seed, feet) {
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const cx = base.x;
  const cy = base.y - 15;
  if (t < LINE + 0.02) {
    for (let i = 0; i < 70; i += 1) {
      const a = rand(seed, i, 101) * TAU;
      const d = randRange(seed, i, 103, 10, 34);
      const t0 = rand(seed, i, 105) * 0.1;
      const t1 = LINE + randRange(seed, i, 107, -0.02, GROW);
      const k = clamp((t - t0) / Math.max(1e-4, t1 - t0));
      if (k <= 0 || k >= 1) continue;
      const r = 1 - ease.outCubic(k);
      px(ctx, cx + Math.cos(a) * d * r, cy + Math.sin(a) * d * 0.8 * r, k > 0.75 ? WHITE : RAMP[5], 0.4 + k);
    }
    glowPx(ctx, cx, cy, 8, RAMP[5], 0.5 * clamp(t / LINE));
  } else if (t < ARRIVE) {
    const q = clamp((t - LINE) / (ARRIVE - LINE));
    const hh = 12 * q;
    for (let dy = -hh; dy <= hh; dy += 1) px(ctx, cx, cy + dy, WHITE, 1);
    glowPx(ctx, cx, cy, 24, RAMP[5], 0.8);
  } else {
    const k = 1 - smooth(ARRIVE, ARRIVE + 0.42, t);
    glowPx(ctx, cx, cy, 28, RAMP[5], 0.7 * k);
    rect(ctx, base.x - 8, base.y - 30, 17, 30, WHITE, 0.35 * k);
  }
}

// ---- drawing: arrival flare / cooling rim over the live body (actor +1) --------------------------

function drawArrivalOverlay(ctx, project, t, seed, feet, model, livePixels) {
  if (t < ARRIVE) return;
  const age = t - ARRIVE;
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const cx = base.x;
  const cy = base.y - 14;
  const k = 1 - clamp(age / COOL);
  if (k <= 0.02) return;
  // the white silhouette holds for a couple of frames while the host draws the body under it
  if (model && age < 0.06) drawSqueezed(ctx, model, 1, WHITE, RAMP[6]);
  // flare: a short star burst at the arrival point
  const flare = flareAt(t);
  if (flare > 0) {
    sparkle(ctx, cx, cy, Math.max(1, Math.round(1 + 7 * flare)), WHITE, RAMP[6], 0.8 * flare);
    glowPx(ctx, cx - 4, cy + 6, Math.round(6 + 12 * flare), RAMP[5], 0.5 * flare);
  }
  // cooling rim: light crawls off the *live* body pixels (aligned with the host sprite), brightest at first
  if (livePixels && livePixels.pixels.length) {
    const frame = Math.floor(t * 30);
    for (const point of livePixels.pixels) {
      if (!point.edge) continue;
      const roll = rand(seed, point.x + point.y * 977, frame + 3);
      if (roll < 0.85 * Math.max(0, k - 0.15)) {
        px(ctx, point.x, point.y, k > 0.5 && roll < 0.5 ? WHITE : RAMP[6], 0.9 * k);
      }
    }
    glowPx(ctx, cx, cy, 34, RAMP[5], 0.6 * k);
  } else if (model) {
    // a host that cannot provide live pixels: cool the committed silhouette instead
    for (const point of model.pixels) {
      if (!point.edge) continue;
      px(ctx, point.x, point.y, RAMP[6], 0.8 * k);
    }
    glowPx(ctx, cx, cy, 30, RAMP[5], 0.5 * k);
  }
  // the last sparkle twinkles out
  if (age < 0.6) {
    for (let i = 0; i < 3; i += 1) {
      const a = rand(seed, i, 301) * TAU;
      const r = 10 + 16 * (1 - age / 0.6);
      sparkle(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.7, 1, RAMP[6], RAMP[5], 0.5 * (1 - age / 0.6));
    }
  }
}

// ---- drawing: particles (gathering streaks / arrival burst / floor ring) -------------------------

function drawParticles(ctx, project, t, seed, feet, model) {
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const cx = model ? model.cx : base.x;
  const cy = model ? model.cy : base.y - 15;
  // gathering: streaks rush in toward the chest before it opens
  if (t < LINE - 0.02) {
    for (let i = 0; i < 18; i += 1) {
      const t0 = rand(seed, i, 401) * (LINE - 0.06);
      const life = randRange(seed, i, 403, 0.1, 0.2);
      const age = t - t0;
      if (age < 0 || age > life) continue;
      const a = rand(seed, i, 405) * TAU;
      const distance = randRange(seed, i, 407, 22, 44);
      const q = (Math.exp(3 * (age / life)) - 1) / (Math.exp(3) - 1);
      const sx = cx + Math.cos(a) * distance * (1 - q);
      const sy = Math.min(model ? model.maxY + 6 : 999, cy + Math.sin(a) * distance * (1 - q));
      const l = Math.hypot(sx - cx, sy - cy) || 1;
      linePx(ctx, sx, sy, sx + ((cx - sx) / l) * 3, sy + ((cy - sy) / l) * 3, i % 2 ? RAMP[5] : RAMP[6], 0.7);
    }
  }
  // the arrival burst: stars and motes thrown out, plus sparks skipping off the floor
  for (let i = 0; i < 30; i += 1) {
    const at = ARRIVE + rand(seed, i, 411) * 0.02;
    const age = t - at;
    const life = randRange(seed, i, 413, 0.4, 0.85);
    if (age < 0 || age > life) continue;
    const a = rand(seed, i, 415) * TAU;
    const speed = randRange(seed, i, 417, 22, 80);
    const x = cx + Math.cos(a) * speed * age;
    const y = cy + Math.sin(a) * speed * 0.7 * age - 20 * age;
    const u = age / life;
    if (i % 3 === 0) sparkle(ctx, x, y, u < 0.5 ? 2 : 1, RAMP[6], RAMP[5], 1 - u);
    else px(ctx, x, y, u < 0.3 ? WHITE : u < 0.7 ? RAMP[6] : RAMP[5], 1 - u);
  }
  for (let i = 0; i < 12; i += 1) {
    const at = ARRIVE + rand(seed, i, 421) * 0.03;
    const age = t - at;
    const life = randRange(seed, i, 423, 0.18, 0.4);
    if (age < 0 || age > life) continue;
    const side = rand(seed, i, 425) < 0.5 ? -1 : 1;
    const speed = randRange(seed, i, 427, 35, 90);
    const x = feet.x + side * speed * age;
    const y = feet.y + randRange(seed, i, 429, -4, 4) * age;
    const z = 1 + randRange(seed, i, 431, 10, 60) * age - 160 * age * age;
    if (z < 0) continue;
    const q = project({ x, y, z });
    px(ctx, q.x, q.y, age / life < 0.4 ? WHITE : RAMP[6], 1 - age / life);
  }
  // the light lingers as a few rising glints after the panel
  if (t > ARRIVE + 0.35) {
    for (let i = 0; i < 8; i += 1) {
      const at = ARRIVE + 0.35 + rand(seed, i, 441) * 0.5;
      const age = t - at;
      const life = randRange(seed, i, 443, 0.25, 0.5);
      if (age < 0 || age > life) continue;
      const u = age / life;
      px(ctx, cx + randRange(seed, i, 445, -9, 9), cy + randRange(seed, i, 447, -6, 10) - age * 16, u < 0.3 ? WHITE : RAMP[6], 1 - u);
    }
  }
}

function drawFloorRing(ctx, project, t, feet) {
  const k = (t - ARRIVE + 0.03) / 0.5;
  if (k < 0 || k >= 1) return;
  const radius = 4 + 30 * ease.outCubic(k);
  groundRing(ctx, project, feet, { radius, color: RAMP[5], alpha: 0.9 * (1 - k), thickness: Math.max(1, Math.round(3 * (1 - k))) });
  groundRing(ctx, project, feet, { radius: Math.max(1, radius - 2), color: RAMP[6], alpha: 0.6 * (1 - k) });
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  glowPx(ctx, p.x, p.y, 22, RAMP[5], 0.4 * (1 - k));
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
  const bits = model ? bitsOf({ ...options, seed }) : [];
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [];

  // ---- ground: the arrival ring on the floor (the original's near/far floor band)
  items.push({
    id: "blink-in-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFloorRing(ctx, project, time, feet);
    },
  });

  // ---- the arriving figure while the host must not draw the pawn (t < ARRIVE)
  if (time < ARRIVE) {
    if (model) {
      items.push({
        id: "blink-in-body",
        layer: "world",
        replaceActor: "target",
        draw(ctx, project) {
          drawArrivingBody(ctx, project, time, model, bits, feet);
        },
      });
    } else {
      items.push({
        id: "blink-in-body-fallback",
        layer: "world",
        groundPoint,
        draw(ctx, project) {
          drawFallbackArrival(ctx, project, time, seed, feet);
        },
      });
    }
  }

  // ---- arrival flash + cooling rim over the live body (in front of the sprite, like the original's draw())
  const livePixels =
    time >= ARRIVE && typeof options.characterPixels === "function"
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
            /* fall back to the committed silhouette */
          }
          return null;
        })()
      : null;
  items.push({
    id: "blink-in-overlay",
    layer: "world",
    actor: "target",
    relativeOrder: 1,
    groundPoint,
    draw(ctx, project) {
      drawArrivalOverlay(ctx, project, time, seed, feet, model, livePixels);
    },
  });

  // ---- gathering streaks / arrival burst / trailing glints
  items.push({
    id: "blink-in-sparks",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      drawParticles(ctx, project, time, seed, feet, model);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx arcane/blink-in, MIT) for the horizontal reference canvas. */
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

/** Every converging bit's target/current distance at time t (the spiral must shrink toward the line). */
function bitsAt(t, options = {}) {
  const model = buildBody(options);
  if (!model) return [];
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const out = [];
  for (const bit of bitsOf(options)) {
    if (time < bit.t0 || time > bit.t1) continue;
    const at = bitAt(bit, time);
    out.push({ tx: bit.tx, ty: bit.ty, x: at.x, y: at.y, k: at.k, distance: Math.hypot(at.x - bit.tx, at.y - bit.ty) });
  }
  return out;
}

/** Width in design px of the opening silhouette at time t (0 before the open beat, model width when open). */
function silhouetteWidthAt(t, options = {}) {
  const model = buildBody(options);
  if (!model) return 0;
  return model.width * silhouetteSqueezeAt(t);
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    line: LINE,
    grow: GROW,
    open: OPEN,
    arrive: ARRIVE,
    cool: COOL,
    snapshotTime: SNAPSHOT_T,
    bits: BITS,
  }),
  snapshotTime: SNAPSHOT_T,
  snapshotOf,
  buildBody,
  actorHidden,
  silhouetteSqueezeAt,
  silhouetteWidthAt,
  lineHeightAt,
  flareAt,
  bitsOf,
  bitAt,
  bitsAt,
  resolveWorlds,
});