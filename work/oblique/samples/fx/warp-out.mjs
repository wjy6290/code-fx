// Sample — pixelfx scifi/warp-out, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/scifi/warp-out.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see ../vendor/pixelfx/PROVENANCE.md; the breakup follows Sprite Fusion's blink,
// MIT). Beats kept from the original: motes gather into the body while a floor target ring closes in and the
// silhouette flickers with a crackling rim; the body flashes white at 0.42 s and the pawn is gone from then on;
// the glow column opens under the body; the body lets go from the head down, every pixel flashing white and
// streaming up the beam as a cooling spark; from 1.3 s the column's foot lifts off the floor and the beam
// narrows; by 1.62 s the beam has left the frame and only the last rising motes and the floor ring remain.
// 2.6 s one-shot. Upstream `act.onBody`, `actorAlpha = t => (t < FLASH ? 1 : 0)`, so the character is visible
// only up to the flash and hidden from then on.
//
// Oblique rebuild (C6 body-pixel takeover + C2 vertical beam + C4 ring passes):
//   * before the flash the host draws the pawn normally; an actor-relative `+1` item overlays the charge glow
//     and crackling rim on the *current* body pixels (`ctx.characterPixels("target", t)`), so the overlay lines
//     up with whatever the host is breathing;
//   * from the flash on, a single `replaceActor: "target"` item owns the target slot: white frame, white frame
//     with the rolling scan, then a light-built body that breaks up head-first. Every broken pixel becomes one
//     closed-form spark that starts at its own pixel, streams toward the column axis and rises out of frame
//     (`debug.bitsAt` asserts the upward motion; the takeover item keeps the slot so the host never draws a
//     second pawn);
//   * the column is a screen-vertical billboard of world rows at the target's feet: width, foot-lift and the
//     world-space sparks all follow the host projection; it is drawn behind the target depth slot (upstream
//     drawBack), and the floor target ring / shock ring / final sparks are ground-anchored at the feet anchor;
//   * every frame is a pure function of (t, seed, facing, resolveAnchor, characterPixels).
//
// Fallback (host without the capability): no takeover item is emitted; the charge glow, the column and the
// particle breakup still render (`debug.snapshotOf(...).source === "fallback"`).

import { TAU, clamp, ease, lerp, mixHex, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, ellipseFill, glowPx, groundDisc, groundRing, linePx, pixel, px, rect, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/scifi/warp-out.js";

export const id = "warp-out";
export const name = "跃迁离开";
export const referenceEffectId = "pixelfx:scifi/warp-out";
export const duration = 2.6;
export const loop = false;
export const defaultSeed = 4;
export const description =
  "身体上光屑汇聚、轮廓电弧闪烁、地面靶环收拢，0.42s 白闪后角色隐去：光柱自脚下升起，身体自头顶向下逐像素化作上升光流；1.3s 起光柱底部离地、向上收束，只留最后升腾的光点与地面光环散尽。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "光屑汇聚/靶环收拢" },
  { t: 0.42, label: "白闪/角色隐去" },
  { t: 0.62, label: "光柱升起" },
  { t: 0.78, label: "头顶开始瓦解" },
  { t: 1.05, label: "身体大半化光上升" },
  { t: 1.3, label: "光柱底部离地" },
  { t: 1.62, label: "光柱离场/余光散尽" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const FLASH = 0.42; // the pawn flashes white and is hidden from here on
const BREAK0 = 0.5; // the head starts letting go
const BREAK1 = 1.1; // the feet are the last to go
const LIFT = 1.3; // the column's foot lifts off the floor
const GONE = 1.62; // the column has left the frame
const CLEAR = duration;
const BEAM_HEIGHT = 112;
const BW = 9; // maximum beam half width in world x
/** The body pose is committed at FLASH: the takeover starts exactly on this pose. */
const SNAPSHOT_T = FLASH;

// Upstream pixelfx `scifi/warp-out.js` default palette (MIT).
const RAMP = Object.freeze(["#0b1030", "#152a63", "#1d4f9e", "#2582d2", "#36b9ee", "#8ae8ff", "#d4fbff", "#ffffff"]);
const WHITE = "#ffffff";
const SHADOW = "#070b10";

const easeInOutSine = (u) => (1 - Math.cos(Math.PI * clamp(u))) / 2;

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

/** Exact time the pixel with body fraction u (0 crown -> 1 feet) lets go of the body. */
export function breakTimeFor(u, index, seed) {
  return BREAK0 + clamp(u) * (BREAK1 - BREAK0 - 0.12) + rand(seed, index, 5) * 0.12;
}

/**
 * The departing body model: every pixel gets the time it lets go (head-first), the rising speed/haul of the
 * spark it becomes, and a hash phase for the drift. All closed-form, so seeking to any beat is identical to
 * playing the breakup through.
 */
export function buildBody(options = {}) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length) return null;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { minY, height } = snapshot.bounds;
  const spanY = Math.max(1, height - 1);
  const centerX = snapshot.bounds.minX + (snapshot.bounds.width - 1) / 2;
  const cell = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
  const pixels = snapshot.pixels.map((point, index) => {
    const u = (point.y - minY) / spanY; // 0 at the crown, 1 at the feet
    const edge =
      !cell.has(`${point.x},${point.y - 1}`) ||
      !cell.has(`${point.x},${point.y + 1}`) ||
      !cell.has(`${point.x - 1},${point.y}`) ||
      !cell.has(`${point.x + 1},${point.y}`);
    return {
      index,
      x: point.x,
      y: point.y,
      color: point.color,
      u,
      edge,
      breakT: breakTimeFor(u, index, seed),
      // the spark it becomes: own launch speed, drift phase, streak roll
      rise0: randRange(seed, index, 11, 18, 44),
      accel: randRange(seed, index, 13, 190, 330),
      sway: randRange(seed, index, 15, 0.8, 2.6),
      phase: randRange(seed, index, 17, 0, TAU),
      j: rand(seed, index, 19),
    };
  });
  return { source: snapshot.source, snapshotTime: SNAPSHOT_T, bounds: snapshot.bounds, centerX, pixels };
}

// ---- jump-safe timeline helpers ------------------------------------------------------------------

/** Beam half width over time (0 before the breakup, opens with the body, narrows as it leaves). */
export function beamWidthAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time < BREAK0) return 0;
  if (time < LIFT) return 2 + 7 * ease.outCubic(clamp((time - BREAK0) / 0.35));
  return lerp(9, 0.6, ease.inCubic(clamp((time - LIFT) / (GONE - LIFT))));
}

/**
 * World-space state of the column at time t: spans z ∈ [bottomZ, topZ] on the target's feet ground point.
 * The column opens at BREAK0 and from LIFT on its foot climbs off the floor (bottomZ rises to the sky).
 * Returns null when there is no column.
 */
export function beamStateAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time < BREAK0 || time >= GONE) return null;
  const halfWidth = beamWidthAt(time);
  if (!(halfWidth > 0.2)) return null;
  const bottomZ = time < LIFT ? 0 : lerp(0, BEAM_HEIGHT, ease.inQuad(clamp((time - LIFT) / (GONE - LIFT))));
  return { bottomZ, topZ: BEAM_HEIGHT, halfWidth };
}

/** State of one departing spark at time t (design-space position/colour), or null when it is not in the air. */
export function bitStateAt(mote, t, centerX) {
  const age = t - mote.breakT;
  if (age < 0 || age > 1.5) return null;
  const haul = ease.outCubic(clamp(age / 0.35));
  const x = lerp(mote.x, centerX, haul) + Math.sin(mote.phase + age * 2.4) * mote.sway * age;
  const y = mote.y - (mote.rise0 * age + 0.5 * mote.accel * age * age);
  if (y < -12) return null;
  const speed = mote.rise0 + mote.accel * age;
  const u = clamp((mote.y - y) / Math.max(1, mote.y + 12)); // 0 at the body pixel, 1 at the top of the frame
  const color = u > 0.75 ? WHITE : u > 0.4 ? RAMP[6] : RAMP[5];
  return { x, y, age, speed, u, color, haul };
}

// ---- target anchors ------------------------------------------------------------------------------

/** The target feet anchor at the queried time (the column stands on it). */
export function resolveWorlds(options = {}, time = 0) {
  const feet = anchorOf(options.resolveAnchor, "target", "feet", Number.isFinite(time) ? time : 0, { x: 82, y: -30, z: 0 });
  return { feet };
}

// ---- drawing: the floor (target ring / shock / final sparks) --------------------------------------

function drawFloor(ctx, project, t, seed, feet) {
  const k = clamp(t / FLASH);
  const fade = 1 - smooth(LIFT, LIFT + 0.6, t);
  if (fade > 0.01) {
    const radius = lerp(30, 14, ease.outCubic(k));
    groundRing(ctx, project, feet, { radius, color: RAMP[3], alpha: 0.45 * fade, thickness: 2 });
    groundRing(ctx, project, feet, { radius, color: RAMP[5], alpha: (0.4 + 0.6 * k) * fade, thickness: 1 });
    groundRing(ctx, project, feet, { radius: Math.max(2, radius - 3), color: RAMP[6], alpha: 0.4 * k * fade });
    // faint floor light under the spot
    const p = project({ x: feet.x, y: feet.y, z: 0 });
    glowPx(ctx, p.x, p.y, 20, RAMP[4], 0.2 * fade * (0.4 + 0.6 * k));
  }
  // the shock where the column's foot leaves the floor
  const kLift = (t - LIFT) / 0.5;
  if (kLift >= 0 && kLift < 1) {
    const radius = 6 + 26 * ease.outCubic(kLift);
    groundRing(ctx, project, feet, { radius, color: kLift < 0.25 ? WHITE : RAMP[6], alpha: 1.05 - kLift, thickness: Math.max(1, Math.round(3 * (1 - kLift))) });
  }
  // sparks skipping off the floor when the foot lifts
  for (let i = 0; i < 22; i += 1) {
    const at = LIFT + rand(seed, i, 21) * 0.02;
    const age = t - at;
    const life = randRange(seed, i, 23, 0.2, 0.55);
    if (age < 0 || age > life) continue;
    const a = -Math.PI / 2 + randRange(seed, i, 25, -1.4, 1.4);
    const speed = randRange(seed, i, 27, 40, 95);
    const x = feet.x + Math.cos(a) * speed * age;
    const y = feet.y + Math.sin(a) * speed * age;
    const z = 1 + randRange(seed, i, 29, 12, 55) * age - 200 * age * age;
    if (z < 0) continue;
    const q = project({ x, y, z });
    const u = age / life;
    px(ctx, q.x, q.y, u < 0.35 ? WHITE : RAMP[6], 1 - u);
  }
  // final embers after the column is gone
  if (t > GONE) {
    const tail = clamp((t - GONE) / (CLEAR - GONE));
    if (tail < 1) {
      for (let i = 0; i < 12; i += 1) {
        const at = GONE + rand(seed, i, 31) * 0.25;
        const age = t - at;
        const life = randRange(seed, i, 33, 0.3, 0.7);
        if (age < 0 || age > life) continue;
        const q = project({ x: feet.x + randRange(seed, i, 35, -7, 7), y: feet.y + randRange(seed, i, 37, -6, 6), z: 2 + 26 * age });
        px(ctx, q.x, q.y, RAMP[4], 0.7 * (1 - age / life));
      }
      const p = project({ x: feet.x, y: feet.y, z: 0 });
      glowPx(ctx, p.x, p.y, 12, RAMP[3], 0.16 * (1 - tail));
    }
  }
}

// ---- drawing: the vertical column (screen-vertical billboard of world rows) -----------------------

function drawBeamColumn(ctx, project, t, feet) {
  const beam = beamStateAt(t);
  if (!beam) return;
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const unit = project({ x: feet.x, y: feet.y, z: 1 });
  const pxPerZ = Math.max(0.2, base.y - unit.y);
  const centerX = Math.round(base.x);
  const bottomY = Math.round(project({ x: feet.x, y: feet.y, z: beam.bottomZ }).y);
  const topY = Math.round(project({ x: feet.x, y: feet.y, z: beam.topZ }).y);
  const w = beam.halfWidth;
  const half = Math.ceil(w * 1.3) + 1;
  for (let Y = bottomY; Y >= topY; Y -= 1) {
    const z = (base.y - Y) / pxPerZ;
    const pulse = ((((z * 0.03 - t * 3.1) % 1) + 1) % 1) < 0.08 ? 1 : 0;
    for (let dx = -half; dx <= half; dx += 1) {
      const q = Math.abs(dx + 0.5) / w;
      if (q > 1.28) continue;
      let color;
      let alpha = 1;
      if (w < 2.2) {
        color = q < 0.7 ? WHITE : RAMP[6];
        alpha = q < 1 ? 1 : (1.28 - q) / 0.28;
      } else if (q > 1) {
        color = RAMP[4];
        alpha = 0.5 * clamp((1.28 - q) / 0.28);
      } else if (q > 1 - 1.2 / w) {
        color = pulse ? WHITE : RAMP[6];
      } else {
        color = pulse ? RAMP[6] : RAMP[5];
        alpha = 0.12 + 0.25 * q * q + 0.2 * pulse;
      }
      if (alpha <= 0.03) continue;
      ditheredPx(ctx, centerX + dx, Y, color, alpha);
    }
  }
}

/** Light thrown by the column, kept out of the billboard item so its painted pixels stay an exact column. */
function drawBeamLight(ctx, project, t, feet) {
  const beam = beamStateAt(t);
  if (!beam) {
    if (t < BREAK0) {
      const p = project({ x: feet.x, y: feet.y, z: 2 });
      glowPx(ctx, p.x, p.y, 18, RAMP[4], 0.35 * clamp(t / BREAK0));
    }
    return;
  }
  for (let z = beam.bottomZ; z <= beam.topZ; z += 8) {
    const p = project({ x: feet.x, y: feet.y, z });
    glowPx(ctx, p.x, p.y, Math.min(22, beam.halfWidth * 1.6 + 5), RAMP[4], 0.2);
  }
  const foot = project({ x: feet.x, y: feet.y, z: beam.bottomZ + 2 });
  glowPx(ctx, foot.x, foot.y, 14, RAMP[5], 0.4);
}

// ---- drawing: charge overlay before the flash (host still draws the pawn) -------------------------

function drawChargeOverlay(ctx, project, t, seed, feet, pixelsSnapshot) {
  if (t >= FLASH) return;
  const k = clamp(t / FLASH);
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  // motes drag in toward the chest before the flash
  const core = project({ x: feet.x, y: feet.y, z: 13 });
  for (let i = 0; i < 22; i += 1) {
    const t0 = rand(seed, i, 41) * (FLASH - 0.12);
    const life = randRange(seed, i, 43, 0.16, 0.26);
    const age = t - t0;
    if (age < 0 || age > life) continue;
    const a = rand(seed, i, 45) * TAU;
    const distance = randRange(seed, i, 47, 22, 42);
    const q = (Math.exp(3 * (age / life)) - 1) / (Math.exp(3) - 1);
    const start = { x: feet.x + Math.cos(a) * distance, y: feet.y + Math.sin(a) * distance * 0.8, z: randRange(seed, i, 49, 4, 22) };
    const pos = { x: lerp(start.x, feet.x, q), y: lerp(start.y, feet.y, q), z: lerp(start.z, 13, q) };
    const head = project(pos);
    const tail = project({ x: lerp(pos.x, start.x, 0.2), y: lerp(pos.y, start.y, 0.2), z: lerp(pos.z, start.z, 0.2) });
    linePx(ctx, tail.x, tail.y, head.x, head.y, i % 2 ? RAMP[5] : RAMP[6], 0.7);
    px(ctx, head.x, head.y, WHITE, 0.85);
  }
  // crackling rim on the current body pixels (they are host-drawn at this time, so this overlay stays aligned)
  if (pixelsSnapshot && pixelsSnapshot.pixels.length) {
    const frame = Math.floor(t * 24);
    for (const point of pixelsSnapshot.pixels) {
      if (point.edge !== true) continue;
      if (rand(seed, point.x + point.y * 131, frame + 7) < 0.25 + 0.7 * k) {
        const color = k > 0.7 && rand(seed, point.x, point.y * 7 + frame) < 0.5 ? WHITE : RAMP[5];
        px(ctx, point.x, point.y, color, 1);
      }
    }
  }
  glowPx(ctx, core.x, core.y, 24, RAMP[4], 0.35 * k);
  glowPx(ctx, core.x, core.y, 10, RAMP[6], 0.25 * k * k);
  if (k > 0.6) sparkle(ctx, core.x, core.y, Math.round(3 * k), RAMP[6], RAMP[5], 0.5 * k);
  // the floor target ring has already been drawn by the ground item; a little dust lifts off the feet
  for (let i = 0; i < 5; i += 1) {
    const age = (t * 1.6 + rand(seed, i, 51)) % 1;
    const q = project({ x: feet.x + randRange(seed, i, 53, -8, 8), y: feet.y + randRange(seed, i, 55, -4, 4), z: 1 + age * 5 });
    px(ctx, q.x, q.y, RAMP[4], 0.4 * k * (1 - age));
  }
}

// ---- drawing: the departing body (replaceActor: "target") -----------------------------------------

function heldColor(point, t) {
  const age = t - FLASH;
  const scan = ((point.y + Math.floor(t * 40)) % 4 + 4) % 4 === 0;
  if (age < 0.07) return WHITE;
  if (age < 0.16) return RAMP[6];
  if (point.edge) return RAMP[6];
  return mixHex(point.color, scan ? RAMP[6] : RAMP[5], scan ? 0.6 : 0.45);
}

function drawTakeover(ctx, project, t, model, seed, feet) {
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  // the takeover owns the shadow until the body is fully light
  const shadowK = 1 - smooth(FLASH + 0.1, BREAK1 + 0.1, t);
  if (shadowK > 0.02) {
    ellipseFill(ctx, base.x, base.y, 8, 3.5, SHADOW, 0.42 * shadowK);
    ellipseFill(ctx, base.x, base.y, 5, 2, SHADOW, 0.24 * shadowK);
  }
  // the white flash itself: a full-silhouette white frame for a few frames after FLASH
  if (t >= FLASH) {
    const flashK = 1 - smooth(FLASH, FLASH + 0.34, t);
    if (flashK > 0.02) {
      glowPx(ctx, base.x, base.y - 16, 40, RAMP[4], 0.5 * flashK);
      glowPx(ctx, base.x, base.y - 16, 16, WHITE, 0.45 * flashK);
      sparkle(ctx, base.x, base.y - 16, Math.max(1, Math.round(5 * flashK + 2)), RAMP[6], RAMP[5], 0.7 * flashK);
    }
  }
  // the body: still held (white/cooling with a rolling scan), then letting go head-first
  for (const point of model.pixels) {
    if (t >= point.breakT) continue;
    const color = point.breakT - t < 0.06 ? WHITE : heldColor(point, t);
    style(ctx, color, 1);
    pixel(ctx, point.x, point.y);
  }
  // one spark per released pixel: starts at its own body pixel and streams up the column
  for (const point of model.pixels) {
    const state = bitStateAt(point, t, model.centerX);
    if (!state) continue;
    if (state.age < 0.06) {
      // the white flare of the pixel letting go
      px(ctx, point.x, point.y, WHITE, 1);
      if (state.age < 0.03) sparkle(ctx, point.x, point.y, 2, RAMP[6], RAMP[5], 0.5);
      continue;
    }
    if (state.speed >= 1 && point.j < 0.33 && state.age > 0.08) {
      // one in three draws a streak, the rest a single cooling spark
      const L = Math.min(8, state.speed * 0.02);
      linePx(ctx, state.x, state.y, state.x - (state.x - point.x) * 0.02, state.y + L, state.u > 0.5 ? RAMP[6] : RAMP[5], 0.85);
    } else {
      px(ctx, state.x, state.y, point.j > 0.9 ? WHITE : state.color, 1);
    }
  }
}

/** Fallback (no characterPixels): charge glow + column + a pure particle breakup; no takeover item. */
function drawFallbackBreakup(ctx, project, t, seed, feet) {
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const core = { x: base.x, y: base.y - 14 };
  const k = t < FLASH ? clamp(t / FLASH) : 1 - smooth(BREAK1, CLEAR, t);
  if (k > 0.02) {
    glowPx(ctx, core.x, core.y, 26, RAMP[4], 0.4 * k);
    glowPx(ctx, core.x, core.y, 12, WHITE, 0.3 * k);
  }
  for (let i = 0; i < 56; i += 1) {
    const spawnT = BREAK0 + rand(seed, i, 61) * (BREAK1 - BREAK0);
    const age = t - spawnT;
    const life = randRange(seed, i, 63, 0.35, 0.9);
    if (age < 0 || age > life) continue;
    const u = age / life;
    const x = core.x + randRange(seed, i, 65, -8, 8) * (1 - u) + Math.sin(rand(seed, i, 67) * TAU + age * 3) * 2;
    const y = core.y - randRange(seed, i, 69, 10, 70) * age - age * age * 90;
    px(ctx, x, y, u < 0.3 ? WHITE : u < 0.65 ? RAMP[6] : RAMP[5], 1 - u);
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

  // ---- ground: floor target ring, foot-lift shock, final embers
  items.push({
    id: "warp-out-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFloor(ctx, project, time, seed, feet);
    },
  });

  // ---- the column sits behind the target depth slot (upstream drawBack)
  items.push({
    id: "warp-out-beam",
    layer: "world",
    actor: "target",
    relativeOrder: -1,
    groundPoint,
    draw(ctx, project) {
      drawBeamColumn(ctx, project, time, feet);
    },
  });
  items.push({
    id: "warp-out-beam-light",
    layer: "world",
    actor: "target",
    relativeOrder: -1,
    groundPoint,
    draw(ctx, project) {
      drawBeamLight(ctx, project, time, feet);
    },
  });

  // ---- charge overlay: the host still draws the pawn, we light its rim from the front
  const livePixels =
    time < FLASH && typeof options.characterPixels === "function"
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
            /* fall through: the charge overlay degrades to the anchor glow */
          }
          return null;
        })()
      : null;
  items.push({
    id: "warp-out-charge",
    layer: "world",
    actor: "target",
    relativeOrder: 1,
    groundPoint,
    draw(ctx, project) {
      drawChargeOverlay(ctx, project, time, seed, feet, livePixels);
    },
  });

  // ---- the departing body: one takeover item while the host must not draw the pawn (t >= FLASH)
  if (time >= FLASH) {
    if (model) {
      items.push({
        id: "warp-out-body",
        layer: "world",
        replaceActor: "target",
        draw(ctx, project) {
          drawTakeover(ctx, project, time, model, seed, feet);
        },
      });
    } else {
      items.push({
        id: "warp-out-body-fallback",
        layer: "world",
        groundPoint,
        draw(ctx, project) {
          drawFallbackBreakup(ctx, project, time, seed, feet);
        },
      });
    }
  }

  return items;
}

/** Side-view original player (vendored pixelfx scifi/warp-out, MIT) for the horizontal reference canvas. */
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

function reproduceBody(options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  return buildBody({ ...options, seed });
}

/** Break times per pixel (the breakup must run head -> toe). */
function breakTimes(options = {}) {
  const model = reproduceBody(options);
  if (!model) return [];
  return model.pixels.map((point) => ({ index: point.index, x: point.x, y: point.y, u: point.u, edge: point.edge, breakT: point.breakT }));
}

/** How many body pixels are still held at time t, plus the surviving top/bottom edges. */
function survivalAt(t, options = {}) {
  const model = reproduceBody(options);
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (!model) return { source: "fallback", t: time, held: 0, total: 0, minY: null, maxY: null, released: 0 };
  const held = model.pixels.filter((point) => point.breakT > time);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of held) {
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  return {
    source: model.source,
    t: time,
    held: held.length,
    total: model.pixels.length,
    released: model.pixels.length - held.length,
    minY: held.length ? minY : null,
    maxY: held.length ? maxY : null,
  };
}

/** Airborne spark states at time t (design space) — the upward-motion assertion runs on these. */
function bitsAt(t, options = {}) {
  const model = reproduceBody(options);
  if (!model) return [];
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const out = [];
  for (const point of model.pixels) {
    const state = bitStateAt(point, time, model.centerX);
    if (!state) continue;
    out.push({ index: point.index, x: state.x, y: state.y, age: state.age, u: state.u, color: state.color, startX: point.x, startY: point.y, breakT: point.breakT });
  }
  return out;
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    flash: FLASH,
    break0: BREAK0,
    break1: BREAK1,
    lift: LIFT,
    gone: GONE,
    snapshotTime: SNAPSHOT_T,
    beamHeight: BEAM_HEIGHT,
  }),
  snapshotTime: SNAPSHOT_T,
  snapshotOf,
  buildBody,
  breakTimeFor,
  resolveWorlds,
  beamWidthAt,
  beamStateAt,
  bitStateAt,
  breakTimes,
  survivalAt,
  bitsAt,
  heldColor,
  /** Direction of the breakup: fits a line to the per-row mean break time (must be positive head -> toe). */
  breakTrend(options = {}) {
    const times = breakTimes(options);
    if (!times.length) return null;
    const rows = new Map();
    for (const point of times) {
      const row = rows.get(point.y) ?? { sum: 0, n: 0 };
      row.sum += point.breakT;
      row.n += 1;
      rows.set(point.y, row);
    }
    const list = [...rows.entries()].map(([y, row]) => ({ y, breakT: row.sum / row.n })).sort((a, b) => a.y - b.y);
    const first = list[0];
    const last = list.at(-1);
    return { rows: list.length, topBreak: first.breakT, bottomBreak: last.breakT, delta: last.breakT - first.breakT };
  },
});