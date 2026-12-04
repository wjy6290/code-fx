// Sample — pixelfx status/poisoned, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/poisoned.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept from the original description: "sick to the bone: green
// rolls up the body in waves, dark veins creep from a wound, toxic sweat drips and hisses; every 0.8 s it wobbles,
// blisters pop and a ring pulses out." 1.6 s loop. Upstream scans `act.onBody = true` and `actorAlpha = () => 0`,
// i.e. the effect paints the whole sick, swaying body itself — so the oblique rebuild must take the pawn over.
//
// Oblique rebuild:
//   * the target's visible pixels come from `ctx.characterPixels("target", loopLocalTime)` and one
//     `replaceActor: "target"` item redraws them tinted sick-green (wave-index colour mix), swayed per row exactly
//     like the upstream `offsets()` (lean + the 0.12 s row wobble on every 0.8 s tick), with the dark vein walk, the
//     wound highlight, popping blisters and the toxic sweat beads that gather, fall and hiss on the floor. The item
//     paints the pawn's floor shadow itself (the host stops drawing the sprite);
//   * the sick floor glow and the two half-rings that pulse out on each tick are ground geometry at the target's
//     feet; the rising toxic bubbles are split into the half behind the target (`relativeOrder: -1`) and the half in
//     front of it (`+1`), so the C4 depth sandwich is real;
//   * the loop phase is quantised on an exact 120 Hz grid before *any* anchor or characterPixels query, so the
//     breathing lookup follows the loop-local clock and `hash(t) === hash(t + duration)` exactly. The internal tick
//     is integer frame arithmetic (96 frames = 0.8 s), so the two pulses per loop are bit-identical phases.
//
// Fallback (host without the character-pixel capability): no takeover — a green sick glow + toxic flecks around the
// chest anchor and the bubbles/floor pulse still render (`debug.snapshotAt(...).source === "fallback"`).

import { TAU, clamp, luma, mixHex, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, groundDisc, linePx, pixel, px, ringPx, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/poisoned.js";

export const id = "poisoned";
export const name = "中毒";
export const referenceEffectId = "pixelfx:status/poisoned";
export const duration = 1.6;
export const loop = true;
export const defaultSeed = 5;
export const description =
  "目标全身被中毒换皮：毒绿沿身体从脚向头顶一阵阵涌起、暗色毒脉从手臂伤口爬出、皮肤上的水泡鼓起并在每 0.8s 的一拍炸开，毒汗从身上流下滴到地面嘶嘶冒烟；脚下毒光与半环随拍脉冲，毒气气泡从身体两侧升起（远侧被身体挡住、近侧飘到身前）。1.6s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.02, label: "中毒换皮（毒潮涌起）" },
  { t: 0.2, label: "第一拍：身体抖动 / 毒汗凝结" },
  { t: 0.5, label: "毒脉爬出伤口" },
  { t: 0.82, label: "第二拍：水泡鼓起并炸开" },
  { t: 1.2, label: "毒气气泡升腾" },
  { t: 1.5, label: "回到循环起点" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const DURATION = 1.6;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS); // 192
const TICK = 0.8;
const TICK_FRAMES = Math.round(TICK * LOOP_FPS); // 96 — exact integer tick, two per loop
const FALL_G = 900; // design px/s^2 for the sweat beads (upstream G = 760 on the side-view canvas)

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseFrame(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  return Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
}
export const phaseTime = (t) => phaseFrame(t) / LOOP_FPS;

// ---- palette (upstream pixelfx status/poisoned default ramp, MIT) ---------------------------------
const SICK = Object.freeze(["#0e1d14", "#173320", "#23552e", "#318232", "#55b92f", "#8eea3f", "#cfff63", "#f6ffc2"]);
const VEIN = "#2c1a3a";
const SHADOW = "#04070b";

// ---- built-in scene target anchors (BATCH1 contract section 5) ------------------------------------
const TARGET_FEET = Object.freeze({ x: 82, y: -30, z: 0 });
const TARGET_HIT = Object.freeze({ x: 80.9, y: -29.5, z: 13.2 });
const HEAD_LIFT = 4; // world units above the chest hit anchor: where the toxic bubbles leave the body
const BUBBLE_COUNT = 12;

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
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : SICK[4] });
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
    time: Number.isFinite(snapshot.time) ? snapshot.time : 0,
    pixels,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

/** The target body frame at loop-local time `t`; a host without the capability returns a fallback marker. */
export function snapshotAt(t, options = {}) {
  const capability = options.characterPixels;
  if (typeof capability === "function") {
    try {
      const snapshot = normalizeSnapshot(capability("target", phaseTime(t)));
      if (snapshot) return snapshot;
    } catch {
      /* unknown actor / missing capability falls through to the fallback */
    }
  }
  return Object.freeze({ source: "fallback", actorId: "target", time: phaseTime(t), pixels: Object.freeze([]), bounds: null });
}

/**
 * The sick body model: per-pixel height fraction / edge flag / original luma, the vein walks grown out of a wound on
 * the forearm, the two blister sets (one per tick), and the sweat anchors. All of it is derived from the snapshot the
 * host injected, so it is a pure function of (t, seed, characterPixels).
 */
export function buildBody(snapshot, seed) {
  if (!snapshot || !snapshot.pixels.length) return null;
  const { minY, maxY, height } = snapshot.bounds;
  const spanY = Math.max(1, height - 1);
  const cell = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
  const has = (x, y) => cell.has(`${x},${y}`);
  const pixels = snapshot.pixels.map((point, index) => ({
    index,
    x: point.x,
    y: point.y,
    color: point.color,
    u: (maxY - point.y) / spanY, // 0 at the feet, 1 at the crown
    edge: !has(point.x, point.y - 1) || !has(point.x, point.y + 1) || !has(point.x - 1, point.y) || !has(point.x + 1, point.y),
    l: luma(point.color),
  }));
  // the wound: a pixel on the right forearm (upstream picks the right edge at ~60 % body height)
  let woundPool = pixels.filter((point) => point.u > 0.42 && point.u < 0.62);
  if (!woundPool.length) woundPool = pixels;
  const wound = woundPool.reduce((best, point) => (point.x > best.x ? point : best), woundPool[0]);
  // four vein walks creeping out of the wound through the body mask
  const veins = [];
  for (let w = 0; w < 4; w += 1) {
    let x = wound.x;
    let y = wound.y;
    let angle = Math.PI + (w / 4 - 0.45) * 2.2 + rand(seed, w, 1) * 0.3;
    const points = [];
    for (let s = 0; s < 11; s += 1) {
      angle += randRange(seed, w * 13 + s, 3, -0.5, 0.5);
      x += Math.cos(angle);
      y += Math.sin(angle);
      const rx = Math.round(x);
      const ry = Math.round(y);
      if (!has(rx, ry)) break;
      points.push({ x: rx, y: ry, u: s / 11 });
    }
    veins.push(points);
  }
  // blister spots: interior skin pixels (two sets, one per tick)
  const interior = pixels.filter(
    (point) => point.u > 0.12 && point.u < 0.86 && has(point.x, point.y - 1) && has(point.x, point.y + 1) && has(point.x - 1, point.y) && has(point.x + 1, point.y),
  );
  const pool = interior.length ? interior : pixels;
  const pick = (salt) => pool[Math.min(pool.length - 1, Math.floor(rand(seed, salt, 7) * pool.length))];
  const blisters = [0, 1].map((tick) =>
    [0, 1, 2].map((slot) => {
      const point = pick(tick * 7 + slot * 3 + 1);
      return { x: point.x, y: point.y, u: point.u, r: randRange(seed, tick * 7 + slot, 9, 1.1, 1.8) };
    }),
  );
  // toxic sweat anchors: a handful of body pixels (eyes / hands in the original; here spread over the skin)
  const sweat = [0, 1, 2, 3, 4].map((slot) => pick(41 + slot * 5));
  return { source: snapshot.source, time: snapshot.time, bounds: snapshot.bounds, pixels, veins, wound, blisters, sweat };
}

// ---- jump-safe helpers ---------------------------------------------------------------------------

/** Per-row sway of the sick body (upstream `offsets`): lean from the feet + the 0.12 s wobble on each tick. */
export function swayOffset(u, frame, spanY) {
  const phase = frame / LOOP_FRAMES;
  const lean = 1.3 * Math.sin(TAU * phase);
  const tickPhase = (frame % TICK_FRAMES) / LOOP_FPS;
  const wobble = tickPhase < 0.12 ? Math.sin((tickPhase / 0.12) * Math.PI) : 0;
  const my = spanY * (1 - u);
  return Math.round(lean * (1 - my / spanY) + wobble * Math.sin(my * 0.42 + tickPhase * 40));
}

/** The wave-index sick colour of one body pixel (upstream `mix(c, sick, 0.22 + 0.4 * wave * wave)`). */
export function sickColorOf(point, frame) {
  const phase = frame / LOOP_FRAMES;
  const wave = 0.5 + 0.5 * Math.sin(TAU * ((1 - point.u) * 1.6 + phase * 2));
  const sick = SICK[clamp(1 + Math.round(point.l * 6.2), 1, 7)];
  const k = 0.22 + 0.4 * wave * wave;
  const target = wave > 0.85 && point.l > 0.4 ? mixHex(sick, SICK[6], 0.3) : sick;
  return mixHex(point.color, target, k);
}

/** 0..1 grow front of the veins (upstream `grow`): in and out over the loop, 0 at the seam. */
export const veinGrowAt = (frame) => {
  const time = frame / LOOP_FPS;
  return smooth(0, DURATION * 0.55, time) * (1 - smooth(DURATION * 0.62, DURATION, time)) * 1.15;
};

/** The two half-rings that pulse out on each 0.8 s tick (frame-based; export wrapper below takes seconds). */
function ringAtFrame(frame) {
  const tickFrame = frame % TICK_FRAMES;
  const phase = tickFrame / LOOP_FPS;
  const k = phase / 0.55;
  return { tickFrame, phase, active: k < 1, radius: k < 1 ? 4 + 16 * Math.sqrt(k) : 0, alpha: k < 1 ? 1 - k : 0 };
}

/** The tick ring state at effect-local time t (the wrapper the acceptance suite uses). */
export function ringAt(t) {
  return ringAtFrame(phaseFrame(t));
}

// ---- drawing: the poisoned body takeover (replaceActor: "target") ---------------------------------

/** Track every fill so the acceptance suite can compare the host frame with the takeover paint. */
function recorderCtx() {
  const calls = [];
  let fillStyle = "#000000";
  let globalAlpha = 1;
  const ctx = {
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
  return ctx;
}

function drawShadow(ctx, feetP) {
  ellipseFill(ctx, feetP.x, feetP.y, 8, 4, SHADOW, 0.42);
  ellipseFill(ctx, feetP.x, feetP.y, 5, 2, SHADOW, 0.26);
}

function drawBody(ctx, frame, model) {
  const spanY = Math.max(1, model.bounds.height - 1);
  for (const point of model.pixels) {
    const dx = swayOffset(point.u, frame, spanY);
    style(ctx, sickColorOf(point, frame), 1);
    pixel(ctx, point.x + dx, point.y);
  }
  return spanY;
}

function drawVeins(ctx, frame, model, spanY) {
  const grow = veinGrowAt(frame);
  if (grow <= 0.01) return;
  for (const points of model.veins) {
    for (const point of points) {
      if (point.u >= grow) continue;
      const dx = swayOffset(point.u, frame, spanY);
      px(ctx, point.x + dx, point.y, point.u > grow - 0.12 ? SICK[2] : VEIN, 1);
    }
  }
  const dx = swayOffset(model.wound.u, frame, spanY);
  px(ctx, model.wound.x + dx, model.wound.y, SICK[6], 1);
  px(ctx, model.wound.x + dx - 1, model.wound.y, SICK[3], 1);
}

function drawBlisters(ctx, frame, model, spanY) {
  const tick = Math.floor(frame / (TICK_FRAMES / 2)) % 2;
  const phase = (frame % TICK_FRAMES) / LOOP_FPS;
  for (const blister of model.blisters[tick]) {
    const x = blister.x + swayOffset(blister.u, frame, spanY);
    const y = blister.y;
    if (phase <= 0.38) {
      const grow = clamp(phase / 0.16);
      const r = blister.r * grow;
      disc(ctx, x, y, r + 0.6, SICK[3], 1);
      disc(ctx, x - 0.2, y - 0.2, r, SICK[5], 1);
      if (r > 0.8) px(ctx, x - 1, y - 1, "#ffffff", 1);
      glowPx(ctx, x, y, 4, SICK[5], 0.3 * grow);
    } else if (phase < 0.56) {
      const k = (phase - 0.38) / 0.18;
      for (let j = 0; j < 6; j += 1) {
        const angle = (j / 6) * TAU + blister.x;
        const distance = blister.r + 0.5 + k * 3.5;
        px(ctx, x + Math.cos(angle) * distance, y + Math.sin(angle) * distance - k * 2, j % 2 ? SICK[6] : SICK[5], 1.2 - k);
      }
      glowPx(ctx, x, y, 6, SICK[6], 0.4 * (1 - k));
    }
  }
}

function drawSweat(ctx, frame, model, spanY, floorY) {
  const perFrames = TICK_FRAMES; // one bead cycle per tick (upstream per = duration / 2)
  model.sweat.forEach((anchor, i) => {
    const spawnFrame = Math.round(i * 0.37 * LOOP_FPS);
    const ageFrames = ((frame - spawnFrame) % perFrames + perFrames) % perFrames;
    const age = ageFrames / LOOP_FPS;
    const x = anchor.x + 1 + swayOffset(anchor.u, frame, spanY);
    const y0 = anchor.y;
    const gather = 0.35;
    if (age < gather) {
      const k = age / gather;
      const run = Math.round(k * 2);
      px(ctx, x, y0 + run, k > 0.5 ? SICK[6] : SICK[5], 1);
      if (k > 0.5) px(ctx, x, y0 + run - 1, SICK[4], 1);
      return;
    }
    const fall = age - gather;
    const fallHeight = Math.max(1, floorY - (y0 + 2));
    const fallTime = Math.sqrt((2 * fallHeight) / FALL_G);
    if (fall < fallTime) {
      const y = y0 + 2 + 0.5 * FALL_G * fall * fall;
      linePx(ctx, x, y - Math.min(3, FALL_G * fall * 0.012), x, y, SICK[4], 1);
      px(ctx, x, y, SICK[6], 1);
      return;
    }
    const hiss = fall - fallTime;
    if (hiss > 0.4) return;
    const k = hiss / 0.4;
    linePx(ctx, x - 1 - k * 2, floorY, x + 1 + k * 2, floorY, SICK[k < 0.4 ? 6 : 4], 1.2 - k);
    for (let j = 0; j < 3; j += 1) px(ctx, x + (j - 1) * (2 + 3 * k), floorY - 1 - (j % 2) - 5 * k * (1 - k), SICK[6], 1 - k);
    disc(ctx, x + Math.sin(k * 6) * 1.5, floorY - 2 - k * 6, 1 + 1.5 * k, SICK[5], 0.35 * (1 - k));
    glowPx(ctx, x, floorY - 1, 5, SICK[5], 0.35 * (1 - k));
  });
}

/** Everything the takeover item paints, in draw order (shared by draw + debug.paintAt). */
function paintTakeover(ctx, project, frame, model, feetP, coreP) {
  drawShadow(ctx, feetP);
  const spanY = drawBody(ctx, frame, model);
  drawVeins(ctx, frame, model, spanY);
  drawBlisters(ctx, frame, model, spanY);
  drawSweat(ctx, frame, model, spanY, feetP.y);
  // the sick light surging with the tick (upstream `p.glow(0, a.y + H * 0.45, 26, ...)`)
  const tickPhase = (frame % TICK_FRAMES) / LOOP_FPS;
  glowPx(ctx, coreP.x, coreP.y, 22, SICK[4], 0.1 + 0.16 * Math.exp(-tickPhase / 0.18));
}

// ---- drawing: fallback (no characterPixels) -------------------------------------------------------

function drawFallback(ctx, project, frame, seed, feet, hit) {
  const coreP = project(hit);
  const feetP = project({ x: feet.x, y: feet.y, z: 0 });
  glowPx(ctx, coreP.x, coreP.y, 22, SICK[4], 0.28);
  glowPx(ctx, coreP.x, coreP.y, 10, SICK[5], 0.18);
  glowPx(ctx, feetP.x, feetP.y, 18, SICK[4], 0.16);
  // toxic flecks rising around the body
  for (let i = 0; i < 14; i += 1) {
    const ageFrames = ((frame - Math.round(rand(seed, i, 71) * LOOP_FRAMES)) % LOOP_FRAMES + LOOP_FRAMES) % LOOP_FRAMES;
    const u = ageFrames / LOOP_FRAMES;
    const p = project({
      x: hit.x + randRange(seed, i, 73, -7, 7) + Math.sin(TAU * u * 1.4 + rand(seed, i, 75) * TAU) * 2,
      y: hit.y + randRange(seed, i, 77, -4, 4),
      z: randRange(seed, i, 79, 2, 10) + u * 14,
    });
    px(ctx, p.x, p.y, u < 0.5 ? SICK[5] : SICK[4], (1 - u) * 0.9);
  }
}

// ---- drawing: the sick floor ---------------------------------------------------------------------

/** One half of a projected ground ring (near half = +y, the half in front of the actor). */
function halfGroundRing(ctx, project, center, radius, near, color, alpha) {
  if (alpha <= 0 || radius < 1) return;
  const segments = Math.max(20, Math.ceil(radius * 1.6));
  let prev = null;
  for (let i = 0; i <= segments; i += 1) {
    const angle = (i / segments) * TAU;
    const sin = Math.sin(angle);
    if (near ? sin < 0 : sin >= 0) {
      prev = null;
      continue;
    }
    const p = project({ x: center.x + Math.cos(angle) * radius, y: center.y + sin * radius, z: 0 });
    if (prev) linePx(ctx, prev.x, prev.y, p.x, p.y, color, alpha);
    prev = p;
  }
}

function drawFloor(ctx, project, frame, seed, feet) {
  const S = sanitizeSeed(seed, defaultSeed);
  // the floor glows sick, brighter under the body
  groundDisc(ctx, project, feet, 24, {
    step: 2,
    alphaAt: (u) => 0.1 + 0.16 * (1 - u),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 17) > 0.55 ? SICK[3] : SICK[2]),
  });
  // the tick ring: far half first, then the near half
  const ring = ringAtFrame(frame);
  if (ring.active) {
    halfGroundRing(ctx, project, feet, ring.radius, false, SICK[3], 0.35 * ring.alpha);
    halfGroundRing(ctx, project, feet, ring.radius, true, SICK[5], 0.55 * ring.alpha);
  }
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  glowPx(ctx, p.x, p.y, 20, SICK[4], 0.1 + 0.1 * ring.alpha);
}

// ---- drawing: toxic bubbles ----------------------------------------------------------------------

/**
 * Bubble states at loop-local time t: each bubble is born at its own phase, rises above the body and drifts. Bubbles
 * alternate their ground-depth side by index, so the far (-1) and near (+1) layers are always alive.
 */
export function bubblesAt(t, options = {}) {
  const frame = phaseFrame(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const clock = frame / LOOP_FPS;
  const hit = anchorOf(resolveAnchor, "target", "hit", clock, TARGET_HIT);
  const center = { x: hit.x, y: hit.y, z: hit.z + HEAD_LIFT };
  const out = [];
  for (let i = 0; i < BUBBLE_COUNT; i += 1) {
    const spawnFrame = Math.round((i * LOOP_FRAMES) / BUBBLE_COUNT);
    const ageFrames = ((frame - spawnFrame) % LOOP_FRAMES + LOOP_FRAMES) % LOOP_FRAMES;
    const lifeFrames = Math.round(randRange(seed, i, 3, 0.55, 0.95) * LOOP_FPS);
    if (ageFrames > lifeFrames) continue;
    const u = ageFrames / lifeFrames;
    const near = i % 2 === 0;
    out.push({
      i,
      u,
      near,
      opacity: Math.min(1, u * 10) * (1 - smooth(0.78, 1, u)),
      radius: 1 + u * 1.15,
      world: {
        x: center.x + randRange(seed, i, 5, -7, 7) + Math.sin(TAU * u * 1.4 + rand(seed, i, 7) * TAU) * 2.5 * u,
        y: center.y + (near ? 1 : -1) * randRange(seed, i, 9, 1, 4.5) + Math.sin(TAU * u * 0.9 + rand(seed, i, 11) * TAU) * 1.2 * u,
        z: center.z + randRange(seed, i, 13, 0, 8) + randRange(seed, i, 15, 8, 15) * u,
      },
    });
  }
  return out;
}

function drawBubbles(ctx, project, bubbles, near) {
  for (const bubble of bubbles) {
    if (bubble.near !== near) continue;
    const p = project(bubble.world);
    const radius = Math.max(1, Math.round(bubble.radius));
    ringPx(ctx, p.x, p.y, radius, SICK[4], 0.5 * bubble.opacity);
    px(ctx, p.x - Math.max(1, radius - 1), p.y - Math.max(1, radius - 1), SICK[6], 0.9 * bubble.opacity);
    if (bubble.radius > 1.7) glowPx(ctx, p.x, p.y, 3, SICK[5], 0.14 * bubble.opacity);
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/** Target anchors at loop-local time t (feet on the floor, chest for the sick light). */
export function resolveWorlds(options = {}, t = 0) {
  const resolveAnchor = options.resolveAnchor;
  const clock = phaseTime(t);
  const feet = anchorOf(resolveAnchor, "target", "feet", clock, TARGET_FEET);
  const hit = anchorOf(resolveAnchor, "target", "hit", clock, TARGET_HIT);
  return { clock, feet, hit, head: { x: hit.x, y: hit.y, z: hit.z + HEAD_LIFT } };
}

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const frame = phaseFrame(t);
  const clock = frame / LOOP_FPS;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet, hit, head } = resolveWorlds(options, t);
  const snapshot = snapshotAt(t, options);
  const model = buildBody(snapshot, seed);
  const bubbles = bubblesAt(t, options);
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [];

  // ---- ground: sick light + the tick ring under the target's feet
  items.push({
    id: "poisoned-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFloor(ctx, project, frame, seed, feet);
    },
  });

  // ---- the body takeover (upstream hides the pawn: actorAlpha = 0) or the legacy-host fallback
  if (model) {
    items.push({
      id: "poisoned-body",
      layer: "world",
      replaceActor: "target",
      draw(ctx, project) {
        paintTakeover(ctx, project, frame, model, project({ x: feet.x, y: feet.y, z: 0 }), project(hit));
      },
    });
  } else {
    items.push({
      id: "poisoned-sick-glow",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFallback(ctx, project, frame, seed, feet, head);
      },
    });
  }

  // ---- rising toxic bubbles, split into the far (-1) and near (+1) depth slots
  items.push({
    id: "poisoned-bubbles-back",
    layer: "world",
    groundPoint,
    actor: "target",
    relativeOrder: -1,
    draw(ctx, project) {
      drawBubbles(ctx, project, bubbles, false);
    },
  });
  items.push({
    id: "poisoned-bubbles-front",
    layer: "world",
    groundPoint,
    actor: "target",
    relativeOrder: 1,
    draw(ctx, project) {
      drawBubbles(ctx, project, bubbles, true);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx status/poisoned, MIT) for the horizontal reference canvas. */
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

/** Every design pixel the takeover paints at time t, in draw order (needs the host projection). */
function paintAt(t, options = {}, project) {
  const frame = phaseFrame(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const snapshot = snapshotAt(t, options);
  const model = buildBody(snapshot, seed);
  if (!model || typeof project !== "function") return [];
  const { feet, hit } = resolveWorlds(options, t);
  const recorder = recorderCtx();
  paintTakeover(recorder, project, frame, model, project({ x: feet.x, y: feet.y, z: 0 }), project(hit));
  return recorder.calls;
}

/** Body pixel colours of the takeover at time t (design coords, sway applied) — no shadow/glow. */
function bodyPaintAt(t, options = {}) {
  const frame = phaseFrame(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const model = buildBody(snapshotAt(t, options), seed);
  if (!model) return [];
  const spanY = Math.max(1, model.bounds.height - 1);
  return model.pixels.map((point) => ({ x: point.x + swayOffset(point.u, frame, spanY), y: point.y, color: sickColorOf(point, frame) }));
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DURATION, loopFps: LOOP_FPS, loopFrames: LOOP_FRAMES, tick: TICK, tickFrames: TICK_FRAMES, bubbleCount: BUBBLE_COUNT, headLift: HEAD_LIFT }),
  phaseFrame,
  phaseTime,
  snapshotAt,
  buildBody,
  resolveWorlds,
  swayOffset,
  sickColorOf,
  veinGrowAt,
  ringAt,
  bubblesAt,
  paintAt,
  bodyPaintAt,
});