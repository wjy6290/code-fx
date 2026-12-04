// Sample — pixelfx spawn/soul-rise, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/spawn/soul-rise.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a ring of light tears across the floor as the soul
// comes loose, the body's outline flares and dims, then a pale glowing copy of the body lifts out, stretches,
// melts below the waist into a rippling wisp, sheds motes, and thins into light from the bottom up. 3.2 s one-shot,
// target-relative. Upstream keeps the pawn visible the whole time (`export const actorAlpha = () => 1`).
//
// Oblique rebuild:
//   * the body copy comes from `ctx.characterPixels("target", SNAPSHOT_T)`: the snapshot is turned into the soul
//     silhouette (interior step = luma of the character's own colour, rim pixels white) and into the wisp tail;
//   * the soul is a **world item** anchored on the target's feet: it rises in real world z (0 -> 50 world units,
//     the upstream `height: 50`) through the host projection, stretches 22 %, sways and melts, so its altitude is a
//     real scene-space quantity. The target sprite is never replaced (`replaceActor` is never emitted) — the host
//     keeps drawing the body and the soul floats out of it;
//   * the floor ring is split into a far half (ground item, behind the body) and a near half (actor-relative +1
//     item, after the body), matching the upstream band; the rim flare while the soul tears loose, the pale pool
//     and the shed motes are their own layers so the oblique depth order reads;
//   * motes are closed-form hash particles spawned from the measured rim pixels that trail behind the rising soul,
//     dying out before the one-shot end. The whole frame is a pure function of (t, seed, facing, resolveAnchor,
//     characterPixels): seeking straight to 2.4 s matches a linear replay.
//
// Fallback (host without `characterPixels`): a procedural ghost of a human silhouette (from the target anchors)
// rises and fades instead of the body copy; no `replaceActor` is used in either path.

import { TAU, clamp, luma, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { glowPx, linePx, px } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/spawn/soul-rise.js";

export const id = "soul-rise";
export const name = "灵魂升天";
export const referenceEffectId = "pixelfx:spawn/soul-rise";
export const duration = 3.2;
export const loop = false;
export const defaultSeed = 27;
export const description =
  "身体轮廓先亮起再暗下，一层苍白的魂体从躯壳中升起：随世界 z 抬升、拉长、腰部以下融成摆动魂尾，边缘不断洒出光点；魂体从下往上变薄化成光，地面留下光池与光环，角色本体始终保留。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "轮廓亮起" },
  { t: 0.42, label: "魂体脱壳" },
  { t: 0.85, label: "地面光环扩散" },
  { t: 1.35, label: "魂体拉升/魂尾摆动" },
  { t: 1.85, label: "升至最高" },
  { t: 2.35, label: "自下而上变薄" },
  { t: 3.05, label: "魂光散尽" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const LEAVE = 0.35; // the soul tears loose (upstream LEAVE)
const TOP = 2.05; // highest point of the rise (upstream TOP)
const GONE = 2.55; // the soul has thinned away (upstream GONE)
const SNAPSHOT_T = 0.3;
const CLEAR = duration;
const SOUL_Z = 50; // upstream `height: 50`: how far the soul lifts, in world units

// ---- palette (upstream pixelfx spawn/soul-rise default palette, MIT) ------------------------------
const RAMP = Object.freeze(["#101a33", "#1f3563", "#35609e", "#5c96d4", "#94c8f0", "#d2f0ff", "#ffffff"]);
const WHITE = "#ffffff";

const easeInOutSine = (u) => (1 - Math.cos(Math.PI * clamp(u))) / 2;
const easeOutCubic = (u) => 1 - Math.pow(1 - clamp(u), 3);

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
  const cell = new Set(pixels.map((point) => `${point.x},${point.y}`));
  const rim = pixels.filter(
    (point) => !cell.has(`${point.x},${point.y - 1}`) || !cell.has(`${point.x},${point.y + 1}`) || !cell.has(`${point.x - 1},${point.y}`) || !cell.has(`${point.x + 1},${point.y}`),
  );
  return {
    source: "characterPixels",
    actorId: "target",
    time: Number.isFinite(snapshot.time) ? snapshot.time : SNAPSHOT_T,
    pixels,
    rim,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

/** The committed target body frame the soul is copied from; a host without the capability returns a marker. */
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
  return Object.freeze({ source: "fallback", actorId: "target", time: SNAPSHOT_T, pixels: Object.freeze([]), rim: Object.freeze([]), bounds: null });
}

/** Tone step of one body pixel in the soul ramp (upstream `tone`): rim = 6, interior by luma. */
export function toneOf(point, snapshot) {
  const cell = snapshot.cell;
  const edge = !cell || !cell.has(`${point.x},${point.y - 1}`) || !cell.has(`${point.x},${point.y + 1}`) || !cell.has(`${point.x - 1},${point.y}`) || !cell.has(`${point.x + 1},${point.y}`);
  // the spirit is a pale blue copy: only the warmest skin highlights reach the cream step, so the silhouette keeps
  // a dark-blue interior with a white rim (readable at the 320x180 design resolution)
  return edge ? 6 : 3 + Math.min(1, Math.floor(luma(point.color) * 2.4));
}

/** The rising soul's phase: lift in world z, screen lift in design px, stretch, melt, thin. */
export function soulPhase(t) {
  const time = clamp(t, 0, CLEAR);
  const span = TOP - LEAVE;
  const u = clamp((time - LEAVE) / span);
  return {
    time,
    lift: SOUL_Z * easeInOutSine(u),
    rise: easeInOutSine(u),
    stretch: 1 + 0.22 * easeInOutSine(u),
    melt: smooth(LEAVE + 0.1, LEAVE + 0.9, time),
    thin: smooth(TOP - 0.25, GONE, time),
    swayAmp: smooth(LEAVE, LEAVE + 0.5, time),
    fadeIn: clamp((time - LEAVE) / 0.15),
    spirit: time >= LEAVE && time <= GONE + 0.1,
  };
}

/** The world z of the soul at time t (monotonic 0 -> 50 between LEAVE and TOP). */
export const soulZAt = (t) => soulPhase(t).lift;

// ---- drawing: the soul ---------------------------------------------------------------------------

/** Screen lift (design px) of a world z offset, derived from the host projection (never hardcoded). */
function liftPxOf(project, feetWorld, z) {
  const base = project({ x: feetWorld.x, y: feetWorld.y, z: 0 });
  const raised = project({ x: feetWorld.x, y: feetWorld.y, z });
  return base.y - raised.y;
}

/**
 * All soul pixels painted at time t: [{x, y, color, alpha, row, kind}]. `project` is the host projection; the
 * body copy is stretched / swayed / thinned in design space and lifted by the projected world z.
 */
export function soulPaintAt(t, options = {}, project) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length || typeof project !== "function") return [];
  return paintSoulFrom(snapshot, clamp(t, 0, CLEAR), project, options);
}

function paintSoulFrom(snapshot, time, project, options) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const phase = soulPhase(time);
  if (time < LEAVE || time > GONE + 0.1) return [];
  const feet = resolveWorlds(options).feet;
  const footPx = project({ x: feet.x, y: feet.y, z: 0 });
  const liftPx = liftPxOf(project, feet, phase.lift);
  const { minX, minY, width, height } = snapshot.bounds;
  const centerX = minX + width / 2;
  const Hh = height;
  const waist = Math.round(Hh * 0.6);
  const tail = Math.round(10 * phase.melt);
  const topLocal = minY - footPx.y;
  const sx = 1 - 0.12 * (phase.stretch - 1) * 4;
  const out = [];
  void seed;

  const mapRow = (row, xPos, color, alpha) => {
    out.push({ x: xPos, y: footPx.y + topLocal * phase.stretch - liftPx + row * phase.stretch, color, alpha, row });
  };

  for (const point of snapshot.pixels) {
    const row = point.y - minY;
    const k = row >= waist ? (row - waist + 1) / Math.max(1, Hh - waist + tail) : 0;
    const narrow = 1 - k * phase.melt * 0.95;
    if (narrow <= 0.05) continue;
    const cx = Math.sin(time * 3 - row * 0.12) * 2.2 * phase.swayAmp + Math.sin(row * 0.7 - time * 8) * 2 * k * phase.melt;
    const relX = (point.x - centerX) * sx * narrow;
    // as it thins the lower rows go first, with a ragged edge (upstream)
    if (phase.thin > 0 && row / (Hh + tail) > 1 - phase.thin * 1.25 + 0.25 * rand(point.x - minX, row, 5) - 0.1) continue;
    const tone = toneOf(point, snapshot);
    const a = (row >= waist ? 1 - k * 0.45 : 1) * phase.fadeIn;
    let color;
    let alpha;
    if (time < LEAVE + 0.07) {
      color = tone >= 6 ? RAMP[5] : WHITE;
      alpha = a;
    } else if (tone >= 6) {
      color = WHITE;
      alpha = Math.min(1, a * 1.3);
    } else if (tone === 5) {
      color = RAMP[5];
      alpha = Math.min(1, a * 1.1);
    } else {
      color = RAMP[tone];
      alpha = a * 0.8;
    }
    mapRow(row, footPx.x + cx + relX, color, alpha);
  }
  // the legs melt into a thin waving wisp below the feet
  if (tail > 0 && phase.melt > 0.02) {
    for (let row = Hh; row < Hh + tail; row += 1) {
      const u = (row - Hh) / Math.max(1, tail);
      const w = (1 - u) * 3.2 * phase.melt;
      if (row / (Hh + tail) > 1 - phase.thin * 1.25 - 0.1) continue;
      const cx = Math.sin(time * 3 - row * 0.12) * 2.2 * phase.swayAmp + Math.sin(row * 0.7 - time * 8) * 2 * phase.melt;
      for (let dx = -Math.ceil(w); dx <= Math.ceil(w); dx += 1) {
        if (Math.abs(dx) > w) continue;
        const alpha = phase.fadeIn * (1 - u) * 0.9;
        mapRow(row, footPx.x + cx + dx, Math.abs(dx) >= w - 1 ? RAMP[5] : RAMP[4], alpha);
      }
    }
  }
  return out;
}

/** The soul's light: two dithered glows above the body centre. */
function drawSoulGlow(ctx, t, footPx, topY, height) {
  const phase = soulPhase(t);
  if (!phase.spirit) return;
  const sway = Math.sin(t * 3 - 10 * 0.12) * 2.2 * phase.swayAmp;
  const cy = topY + height * phase.stretch * 0.45;
  glowPx(ctx, footPx.x + sway, cy, 30, RAMP[4], 0.4 * phase.fadeIn * (1 - phase.thin));
  glowPx(ctx, footPx.x + sway, cy - 6, 14, RAMP[5], 0.28 * phase.fadeIn * (1 - phase.thin));
}

// ---- drawing: the shed motes (closed-form, spawned from the measured rim) ------------------------

/** Shed motes: each is born on a rim pixel of the rising soul and streams upward, dying before the effect ends. */
export function motesAt(t, options = {}, project) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length || typeof project !== "function") return [];
  return motesFrom(snapshot, clamp(t, 0, CLEAR), project, options);
}

function motesFrom(snapshot, time, project, options) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  if (time < LEAVE) return [];
  const feet = resolveWorlds(options).feet;
  const footPx = project({ x: feet.x, y: feet.y, z: 0 });
  const out = [];
  for (let i = 0; i < 18; i += 1) {
    const spawn = LEAVE + rand(seed, i, 3) * (GONE - LEAVE - 0.25);
    const life = Math.min(randRange(seed, i, 7, 0.5, 1.1), CLEAR - 0.1 - spawn);
    if (life <= 0.12) continue;
    const age = time - spawn;
    if (age < 0 || age > life) continue;
    const rim = snapshot.rim[Math.min(snapshot.rim.length - 1, Math.floor(rand(seed, i, 9) * snapshot.rim.length))] ?? snapshot.pixels[0];
    const phase = soulPhase(spawn);
    const Hh = snapshot.bounds.height;
    const row = rim.y - snapshot.bounds.minY;
    const waist = Math.round(Hh * 0.6);
    const tail = Math.round(10 * phase.melt);
    const k = row >= waist ? (row - waist + 1) / Math.max(1, Hh - waist + tail) : 0;
    const narrow = Math.max(0.06, 1 - k * phase.melt * 0.95);
    const sx = 1 - 0.12 * (phase.stretch - 1) * 4;
    const cx = Math.sin(spawn * 3 - row * 0.12) * 2.2 * phase.swayAmp + Math.sin(row * 0.7 - spawn * 8) * 2 * k * phase.melt;
    const spawnX = footPx.x + cx + (rim.x - (snapshot.bounds.minX + snapshot.bounds.width / 2)) * sx * narrow;
    const spawnY = footPx.y + (snapshot.bounds.minY - footPx.y) * phase.stretch - liftPxOf(project, feet, phase.lift) + row * phase.stretch;
    const u = age / life;
    const x = spawnX + randRange(seed, i, 11, -12, 12) * age * 0.25 + Math.sin(age * 5 + i) * 2;
    const y = spawnY - 42 * age;
    out.push({ index: i, spawnT: spawn, spawnX, spawnY, x, y, z: phase.lift + age * 26, age, life, u, alpha: 1 - u, color: u < 0.4 ? WHITE : u < 0.8 ? RAMP[5] : RAMP[4] });
  }
  return out;
}

// ---- drawing: the floor ring / pool (far half behind the body, near half in front) ---------------

function drawRingHalf(ctx, project, center, radius, thickness, color, alpha, near) {
  if (alpha <= 0 || radius < 0.5) return;
  const n = Math.max(24, Math.ceil(radius * 1.8));
  for (let ring = 0; ring < thickness; ring += 1) {
    const rr = radius - ring;
    if (rr < 1) break;
    let prev = null;
    for (let i = 0; i <= n; i += 1) {
      const a = (i / n) * TAU;
      const sin = Math.sin(a);
      if ((sin >= 0.1) !== near) {
        prev = null;
        continue;
      }
      const p = project({ x: center.x + Math.cos(a) * rr, y: center.y + sin * rr, z: 0.2 });
      if (prev) linePx(ctx, prev.x, prev.y, p.x, p.y, color, alpha * (ring === 0 ? 1 : 0.55));
      prev = p;
    }
  }
}

function ringRadiusAt(t) {
  const k = (t - LEAVE) / 0.5;
  if (k <= 0 || k >= 1) return -1;
  return 6 + 26 * easeOutCubic(k);
}

function drawFloor(ctx, project, t, seed, feet) {
  const footPx = project({ x: feet.x, y: feet.y, z: 0 });
  // a pale pool on the floor while the soul leaves
  const pool = smooth(0, LEAVE, t) * (1 - smooth(LEAVE + 0.4, TOP, t));
  if (pool > 0.02) glowPx(ctx, footPx.x, footPx.y - 1, 26, RAMP[4], 0.26 * pool);
  // the far half of the tearing ring (the near half is on the actor-relative +1 item)
  const radius = ringRadiusAt(t);
  if (radius > 0) {
    const k = (t - LEAVE) / 0.5;
    drawRingHalf(ctx, project, feet, radius, Math.max(1, Math.round(3 * (1 - k))), k < 0.12 ? WHITE : RAMP[5], (1.15 - k) * 0.8, false);
  }
  // after the soul is gone: a few pale sparks settle on the floor
  const tailK = clamp((t - (CLEAR - 0.85)) / 0.3) * (1 - smooth(CLEAR - 0.1, CLEAR, t));
  if (tailK > 0) {
    for (let i = 0; i < 7; i += 1) {
      const x = footPx.x + randRange(seed, i, 13, -10, 10);
      const y = footPx.y - randRange(seed, i, 17, 0, 3);
      px(ctx, x, y, i % 2 ? RAMP[4] : WHITE, Math.max(0.12, 0.55 * tailK));
    }
  }
}

// ---- drawing: fallback ghost (no characterPixels capability) -------------------------------------

function drawFallbackGhost(ctx, project, t, seed, feet) {
  const footPx = project({ x: feet.x, y: feet.y, z: 0 });
  const phase = soulPhase(t);
  if (t < LEAVE) {
    const k = clamp(t / LEAVE);
    glowPx(ctx, footPx.x, footPx.y - 14, 22, RAMP[4], 0.35 * k);
    return;
  }
  if (t > GONE + 0.1) return;
  const liftPx = liftPxOf(project, feet, phase.lift);
  const H = 24;
  const top = footPx.y - H * phase.stretch - liftPx;
  const narrow = 1 - phase.melt * 0.35;
  for (let row = 0; row < H + Math.round(10 * phase.melt); row += 1) {
    const u = row / (H + 10);
    if (phase.thin > 0 && u > 1 - phase.thin * 1.2 - 0.05) continue;
    const width = (row < H ? (row < 6 ? 3 : 5) : 2) * narrow * (1 - Math.max(0, u - 0.6));
    const y = top + row * phase.stretch;
    for (let dx = -Math.ceil(width); dx <= Math.ceil(width); dx += 1) {
      const alpha = phase.fadeIn * (1 - phase.thin) * (row % 4 === 0 ? 1 : 0.75);
      px(ctx, footPx.x + dx + Math.sin(t * 3 - row * 0.12) * 2, y, row % 5 === 0 ? WHITE : RAMP[4], alpha);
    }
  }
  glowPx(ctx, footPx.x, top + H * 0.4, 24, RAMP[4], 0.3 * phase.fadeIn * (1 - phase.thin));
}

// ---- target anchors ------------------------------------------------------------------------------

export function resolveWorlds(options = {}) {
  const fallbackFeet = { x: 82, y: -30, z: 0 };
  const feet = anchorOf(options.resolveAnchor, "target", "feet", SNAPSHOT_T, fallbackFeet);
  return { feet };
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet } = resolveWorlds(options);
  const snapshot = snapshotOf(options);
  const model = snapshot.pixels.length ? snapshot : null;
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [];

  // ---- ground layer: pale pool + the far half of the tearing ring ---------------------------------
  items.push({
    id: "soul-rise-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFloor(ctx, project, time, seed, feet);
    },
  });

  // ---- the world-anchored soul: rises in real z above the feet, drawn after the host body ---------
  items.push({
    id: "soul-rise-soul",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      if (!model) {
        drawFallbackGhost(ctx, project, time, seed, feet);
        return;
      }
      for (const point of paintSoulFrom(model, time, project, { seed })) px(ctx, point.x, point.y, point.color, point.alpha);
      const footPx = project({ x: feet.x, y: feet.y, z: 0 });
      const phase = soulPhase(time);
      const topY = footPx.y + (model.bounds.minY - footPx.y) * phase.stretch - liftPxOf(project, feet, phase.lift);
      drawSoulGlow(ctx, time, footPx, topY, model.bounds.height);
      for (const mote of motesFrom(model, time, project, { seed })) {
        px(ctx, mote.x, mote.y, mote.color, mote.alpha);
        if (mote.u < 0.5) glowPx(ctx, mote.x, mote.y, 2.5, RAMP[5], 0.16 * (1 - mote.u));
      }
    },
  });

  // ---- the rim flare while the soul tears loose: actor-relative +1, over the host sprite -----------
  if (model) {
    items.push({
      id: "soul-rise-rim",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx) {
        if (time >= LEAVE + 0.3) return;
        const k = time < LEAVE ? time / LEAVE : 1 - (time - LEAVE) / 0.3;
        for (const point of model.rim) {
          if (rand(point.x, point.y, Math.floor(time * 30)) > 0.25 + 0.7 * k) continue;
          px(ctx, point.x, point.y, k > 0.7 ? WHITE : RAMP[5], 1);
        }
        const cx = model.bounds.minX + model.bounds.width / 2;
        glowPx(ctx, cx, model.bounds.minY + model.bounds.height / 3, 26, RAMP[4], 0.4 * k);
      },
    });

    // ---- the near half of the ring: actor-relative +1, after the body ----------------------------
    items.push({
      id: "soul-rise-ring-near",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        const radius = ringRadiusAt(time);
        if (radius <= 0) return;
        const k = (time - LEAVE) / 0.5;
        drawRingHalf(ctx, project, feet, radius, Math.max(1, Math.round(3 * (1 - k))), k < 0.12 ? WHITE : RAMP[5], 1.15 - k, true);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx spawn/soul-rise, MIT) for the horizontal reference canvas. */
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

/** Number of soul pixels that are still painted at t (independent of the projection). */
function soulPixelCountAt(t, options = {}) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length) return 0;
  const time = clamp(t, 0, CLEAR);
  const phase = soulPhase(time);
  if (time < LEAVE || time > GONE + 0.1) return 0;
  const Hh = snapshot.bounds.height;
  const waist = Math.round(Hh * 0.6);
  const tail = Math.round(10 * phase.melt);
  let count = 0;
  for (const point of snapshot.pixels) {
    const row = point.y - snapshot.bounds.minY;
    const k = row >= waist ? (row - waist + 1) / Math.max(1, Hh - waist + tail) : 0;
    if (1 - k * phase.melt * 0.95 <= 0.05) continue;
    if (phase.thin > 0 && row / (Hh + tail) > 1 - phase.thin * 1.25 + 0.25 * rand(point.x - snapshot.bounds.minX, row, 5) - 0.1) continue;
    count += 1;
  }
  if (tail > 0) {
    for (let row = Hh; row < Hh + tail; row += 1) {
      if (row / (Hh + tail) > 1 - phase.thin * 1.25 - 0.1) continue;
      const w = (1 - (row - Hh) / Math.max(1, tail)) * 3.2 * phase.melt;
      count += Math.max(1, Math.round(w) * 2 + 1);
    }
  }
  return count;
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    leave: LEAVE,
    top: TOP,
    gone: GONE,
    snapshotTime: SNAPSHOT_T,
    soulZ: SOUL_Z,
  }),
  snapshotTime: SNAPSHOT_T,
  snapshotOf,
  toneOf,
  soulPhase,
  soulZAt,
  resolveWorlds,
  soulPaintAt,
  motesAt,
  soulPixelCountAt,
  ringRadiusAt,
  /** Rim pixels of the committed body (design coords) — the measured source of the soul outline. */
  rimOf(options = {}) {
    return snapshotOf(options).rim;
  },
});