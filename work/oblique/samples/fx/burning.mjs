// Sample — pixelfx status/burning, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/burning.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; its flame tongues, embers and thin smoke are adapted there from
// Sprite Fusion's fire, MIT). 1.2 s loop, actor 2. Beats kept: four hot spots on the silhouette (hair tips, a
// shoulder, the back, a sleeve) lick little flames, trailing sparks and thin smoke; every 0.6 s they flare, the
// body's own pixels flash white for a frame and then blend orange; scorch marks spread over the clothes.
//
// Oblique rebuild:
//   * the hot spots are sampled off the host's own `characterPixels("target", loopLocalTime)` snapshot, so the
//     flames stand on the rendered silhouette; the scorch marks and the orange after-glow are painted over those
//     same body pixels (an actor-relative +1 item);
//   * the upstream white frame is the one place the stock pawn disappears (`actorAlpha(t) = since < 0.034 ? 0 : 1`).
//     That beat is reproduced exactly: on the five 120 Hz frames of each tick whose in-tick time is < 0.034 s the
//     sample emits ONE `replaceActor:"target"` item that paints the ground shadow plus the whole body white; on
//     every other frame no replaceActor item exists and the host draws the normal sprite;
//   * the smoke is a -1 item (drawn before the sprite, occluded by the body), the flames/sparks/scorch a +1 item;
//   * the loop phase is quantized on a 120 Hz grid before any anchor/pixel query, so `frameAt(t)` is strictly
//     periodic across the 1.2 s seam and jump-safe.
//
// The character is drawn by the scene host; this sample only draws flames, smoke, sparks and the flash frame.

import { TAU, clamp, mixHex, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { ellipseFill, glowPx, groundDisc, groundRing, linePx, px } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/burning.js";

export const id = "burning";
export const name = "燃烧";
export const referenceEffectId = "pixelfx:status/burning";
export const duration = 1.2;
export const loop = true;
export const defaultSeed = 3;
export const description =
  "贴身燃烧状态：四处火舌从角色轮廓向上舔、火星上飘、薄烟在身后升起；每 0.6s 火焰猛地窜高，角色像素闪白一帧后转为橙色余温，衣物上留下焦痕；1.2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "四处火舌点燃" },
  { t: 0.3, label: "火星上飘 / 焦痕扩散" },
  { t: 0.6, label: "爆燃：火焰窜高、角色闪白一帧" },
  { t: 0.9, label: "余温橙色 / 薄烟" },
  { t: 1.15, label: "火舌回落（回到循环起点）" },
]);

// ---- loop phase grid ------------------------------------------------------------------------------
const DURATION = 1.2;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS);
const TICK = 0.6; // upstream flare tick
const TICK_FRAMES = Math.round(TICK * LOOP_FPS);
const FLASH_FRAMES = 5; // 120 Hz frames with in-tick time < 0.034 s (upstream actorAlpha window)
const FLASH = 0.034;

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

const mod = (value, span) => ((value % span) + span) % span;

/** Tick / flash / flare state at loop-local time (upstream: since(t) and flare(t)). */
export function tickAt(t) {
  const phase = phaseTime(t);
  const frameIndex = Math.round(phase * LOOP_FPS) % LOOP_FRAMES;
  const tickIndex = Math.floor(frameIndex / TICK_FRAMES) % 2;
  const sinceFrames = frameIndex % TICK_FRAMES;
  const since = sinceFrames / LOOP_FPS;
  return {
    phase,
    frameIndex,
    tickIndex,
    sinceFrames,
    since,
    flash: sinceFrames < FLASH_FRAMES,
    flashWindow: FLASH,
    flare: Math.exp(-since / 0.12),
    afterGlow: since >= FLASH && since < 0.22 ? 1 - (since - FLASH) / 0.186 : 0,
  };
}

// Fallbacks so frameAt stays drawable when called outside a scene host (tests, preview boot).
const FALLBACK_FEET = Object.freeze({ x: 82, y: -30, z: 0 });
const FALLBACK_HIT = Object.freeze({ x: 82, y: -30, z: 13.2 });

// Fixed oblique camera (BATCH1-CONTRACT §5), only for placing body-attached pixels when no host projection exists.
const PROJECTION = Object.freeze({ originX: 160, originY: 112, depthY: 0.55, heightZ: 0.85 });
const screenOf = (world) => ({
  x: PROJECTION.originX + world.x,
  y: PROJECTION.originY + world.y * PROJECTION.depthY - (world.z ?? 0) * PROJECTION.heightZ,
});

// Upstream palette reversed to bright -> dark for the nested tongue layers.
const FLAME = Object.freeze(["#fff3a6", "#ffe26b", "#ffc23d", "#ff8a2a", "#f2561d", "#c9281f", "#8a1f17", "#4a1712"]);
const CHAR = Object.freeze(["#120c0a", "#2a1a14", "#4a2c1c"]);
const SMOKE = "#5b5566";
const SHADOW = "rgba(4,7,11,0.55)";
const SHADOW_SOFT = "rgba(4,7,11,0.32)";

/** The target's visible body pixels at loop-local time, or null on a host without the capability. */
function bodyOf(options, phase) {
  if (typeof options.characterPixels !== "function") return null;
  try {
    const snapshot = options.characterPixels("target", phase);
    return snapshot && Array.isArray(snapshot.pixels) && snapshot.pixels.length ? snapshot : null;
  } catch {
    return null;
  }
}

/**
 * The four hot spots on the silhouette (upstream: hair tips, a shoulder, the back, a sleeve). Each spot gets a
 * couple of flame tongues. Sampled off the character snapshot; null without one.
 */
export function spotsOf(snapshot) {
  if (!snapshot || !snapshot.bounds) return null;
  const { bounds, pixels } = snapshot;
  const { minX, maxX, minY, height, width } = bounds;
  const on = new Set(pixels.map((point) => `${point.x},${point.y}`));
  const up = pixels.filter((point) => !on.has(`${point.x},${point.y - 1}`));
  const topLeft =
    up.filter((point) => point.x < minX + width * 0.42).sort((a, b) => a.y - b.y || a.x - b.x)[0] ?? { x: minX + 2, y: minY };
  const centreX = (minX + maxX) / 2;
  const shoulder =
    up
      .filter((point) => point.x > centreX && point.y > minY + height * 0.4 && point.y < minY + height * 0.62)
      .sort((a, b) => a.y - b.y)[0] ?? { x: maxX - 2, y: Math.round(minY + height * 0.5) };
  const edgeAt = (fraction, side) => {
    const row = Math.round(minY + height * fraction);
    let best = null;
    for (const point of pixels) {
      if (point.y !== row) continue;
      if (!best || (side < 0 ? point.x < best.x : point.x > best.x)) best = point;
    }
    return best;
  };
  const back = edgeAt(0.62, -1) ?? { x: minX, y: Math.round(minY + height * 0.62) };
  const sleeve = edgeAt(0.6, 1) ?? { x: maxX, y: Math.round(minY + height * 0.6) };
  const defs = [
    { at: topLeft, side: -1, n: 3, h: 3.6 },
    { at: shoulder, side: 1, n: 2, h: 3 },
    { at: back, side: -1, n: 2, h: 2.6 },
    { at: sleeve, side: 1, n: 2, h: 2.6 },
  ];
  return defs.map((def, index) => ({
    index,
    x: def.at.x + 0.5,
    y: def.at.y + 0.5,
    side: def.side,
    n: def.n,
    h: def.h,
    tongues: Array.from({ length: def.n }, (_, j) => ({
      dx: (j - (def.n - 1) / 2) * 1.4,
      h: def.h * (0.82 + 0.36 * rand(defaultSeed, index * 17 + j * 5, 3)),
      salt: index * 17 + j * 5 + 1,
    })),
  }));
}

const FALLBACK_SPOTS = Object.freeze(
  [
    { dx: 0, dy: -20, n: 3, h: 3.6 },
    { dx: 4, dy: -11, n: 2, h: 3 },
    { dx: -6, dy: -9, n: 2, h: 2.6 },
    { dx: 6, dy: -9, n: 2, h: 2.6 },
  ].map((def, index) => ({
    index,
    x: def.dx,
    y: def.dy,
    relative: true,
    side: def.dx < 0 ? -1 : 1,
    n: def.n,
    h: def.h,
    tongues: Array.from({ length: def.n }, (_, j) => ({
      dx: (j - (def.n - 1) / 2) * 1.4,
      h: def.h * 0.9,
      salt: index * 17 + j * 5 + 1,
    })),
  })),
);

/** Scorch patches for the current tick: two body pixels near the hot spots (upstream chars two per tick). */
export function scorchOf(snapshot, tickIndex, seed) {
  if (!snapshot || !snapshot.bounds) return null;
  const spots = spotsOf(snapshot);
  if (!spots) return null;
  const { bounds, pixels } = snapshot;
  const { minY, height } = bounds;
  const patches = [];
  for (let k = 0; k < 2; k += 1) {
    const spot = spots[(tickIndex * 2 + k + 1) % spots.length];
    const near = pixels.filter(
      (point) => point.y > minY + height * 0.42 && Math.hypot(point.x + 0.5 - spot.x, point.y + 0.5 - spot.y) < 5,
    );
    const pool = near.length ? near : pixels.filter((point) => point.y > minY + height * 0.45);
    if (!pool.length) continue;
    const at = pool[Math.floor(rand(seed, tickIndex * 2 + k, 41) * pool.length) % pool.length];
    patches.push({ x: at.x + 0.5, y: at.y + 0.5, r: 2.4 + rand(seed, tickIndex * 2 + k, 42) * 1.3 });
  }
  return patches;
}

// ---- drawing: flame tongues / sparks / smoke -------------------------------------------------------
/** One flame tongue standing on (x, y): nested bright-to-dark layers, rippling as it climbs. */
function tongue(ctx, x, y, h, halfWidth, sway, salt, phase) {
  if (h < 1) return;
  const layers = [
    [1, 1, 6],
    [0.76, 0.86, 4],
    [0.54, 0.68, 2],
    [0.3, 0.42, 0],
  ];
  for (const [layerWidth, layerHeight, rampIndex] of layers) {
    if (rampIndex === 0 && h < 3) continue;
    const H = h * layerHeight;
    const color = FLAME[rampIndex];
    for (let r = 0; r <= H; r += 1) {
      const u = r / Math.max(1, H);
      const half =
        halfWidth * layerWidth * Math.pow(1 - u, 0.85) * Math.min(1, (r + 1.5) / 3.5) +
        0.35 * Math.sin(phase * TAU * 3 + salt + r * 0.7);
      if (half < 0.3) continue;
      const cx = x + sway * u * u * layerHeight + Math.sin(phase * TAU * 2 + salt * 1.7 + r * 0.5) * u * 0.9;
      for (let xx = Math.round(cx - half); xx <= Math.round(cx + half); xx += 1) px(ctx, xx, Math.round(y - r), color, 0.95);
    }
  }
}

function drawSmoke(ctx, phase, seed, foot, spots) {
  const origin = spots ?? FALLBACK_SPOTS.map((spot) => ({ ...spot, x: Math.round(foot.x + spot.x), y: Math.round(foot.y + spot.y) }));
  const smokeColor = mixHex(SMOKE, FLAME[6], 0.2);
  // thin smoke drifting up and away from each hot spot (16 per loop, closed-form)
  for (let i = 0; i < 16; i += 1) {
    const t0 = (i / 16) * DURATION;
    const life = 0.8 + rand(seed, i, 4) * 0.4;
    const age = mod(phase - t0, DURATION);
    if (age > life) continue;
    const u = age / life;
    const spot = origin[i % origin.length];
    const x = spot.x - age * 1.6 + Math.sin(age * 4 + i) * 1.3;
    const y = spot.y - 3 - age * 16;
    const radius = 1.2 + u * 1.6 + rand(seed, i, 5) * 0.8;
    const alpha = Math.min(1, u * 8) * Math.min(1, (1 - u) * 2.4) * 0.5;
    glowPx(ctx, x, y, radius * 1.7, smokeColor, alpha * 0.55);
    if (rand(seed, i, 6) > 0.55) px(ctx, x, y, mixHex(smokeColor, "#8a8090", u), alpha * 0.8);
  }
}

function drawFront(ctx, data) {
  const { phase, seed, foot, snapshot, spots, scorch, tick } = data;
  const origin = spots ?? FALLBACK_SPOTS.map((spot) => ({ ...spot, x: Math.round(foot.x + spot.x), y: Math.round(foot.y + spot.y) }));
  const fl = tick.flare;
  // the tick: the body's own pixels flash white (replaceActor item), then blend orange while the heat cools
  if (snapshot && tick.afterGlow > 0.01) {
    for (const point of snapshot.pixels) {
      px(ctx, point.x, point.y, mixHex(point.color, FLAME[4], 0.55 * tick.afterGlow));
    }
  }
  // scorch marks spreading over the clothes from this tick, ember-edged, cooling by the next
  if (snapshot && scorch && !tick.flash) {
    const grow = clamp(tick.since / 0.14);
    const fade = 1 - clamp((tick.since - 0.25) / 0.33);
    if (fade > 0) {
      for (const patch of scorch) {
        const radius = patch.r * (0.4 + 0.6 * grow);
        for (const point of snapshot.pixels) {
          const x = point.x + 0.5;
          const y = point.y + 0.5;
          const d = Math.hypot(x - patch.x, (y - patch.y) * 1.2) + rand(point.x, point.y, 7) * 0.9;
          if (d > radius) continue;
          const edge = d > radius - 1;
          const color = edge
            ? rand(point.x, point.y, tick.frameIndex) < 0.5
              ? FLAME[3]
              : FLAME[4]
            : d < radius * 0.5
              ? CHAR[0]
              : CHAR[1];
          px(ctx, x - 0.5, y - 0.5, color, fade);
        }
        glowPx(ctx, patch.x, patch.y, 5, FLAME[4], 0.28 * fade);
      }
    }
  }
  // the hot spots: little tongues licking up, flaring on the tick
  for (const spot of origin) {
    for (const tongueDef of spot.tongues) {
      const h = tongueDef.h * (0.85 + 0.25 * Math.sin(phase * TAU * 5 + tongueDef.salt)) * (1 + 1.6 * fl);
      tongue(ctx, spot.x + tongueDef.dx, spot.y, h, 1.1 + 0.3 * fl, (2 + Math.sin(phase * TAU * 3 + tongueDef.salt)) * 0.4, tongueDef.salt, phase);
    }
    if (!tick.flash) glowPx(ctx, spot.x, spot.y - 2, 6 + 4 * fl, FLAME[4], 0.2 + 0.3 * fl);
  }
  // sparks streaming up and away (20 per loop)
  for (let i = 0; i < 20; i += 1) {
    const t0 = (i / 20) * DURATION;
    const life = 0.5 + rand(seed, i, 6) * 0.4;
    const age = mod(phase - t0, DURATION);
    if (age > life) continue;
    const spot = origin[i % origin.length];
    const x = spot.x + randRange(seed, i, 7, -1.5, 1.5) - age * 7 + Math.sin(age * 9 + i) * 1.1 * age;
    const y = spot.y - 2 - age * (8 + rand(seed, i, 8) * 12) - age * age * 3;
    const u = age / life;
    const left = 1 - u;
    if (left < 0.22 && Math.sin(phase * 40) < 0) continue;
    const color = left > 0.5 ? (Math.sin(phase * 22) > -0.2 ? FLAME[1] : FLAME[3]) : left > 0.22 ? FLAME[3] : FLAME[5];
    px(ctx, x, y, color, 0.9);
    glowPx(ctx, x, y, 2, color, 0.3 * left);
  }
  // the tick throws a burst of sparks off every spot
  if (tick.since < 0.3) {
    for (const [k, spot] of origin.entries()) {
      for (let j = 0; j < 4; j += 1) {
        const angle = -Math.PI / 2 + (rand(k, j, tick.tickIndex) - 0.5) * 2.2;
        const speed = 14 + 14 * rand(k, j, 2);
        const x = spot.x + Math.cos(angle) * speed * tick.since;
        const y = spot.y - 2 + Math.sin(angle) * speed * tick.since + 60 * tick.since * tick.since;
        px(ctx, x, y, tick.since < 0.12 ? FLAME[1] : FLAME[3], 0.9);
        glowPx(ctx, x, y, 2, FLAME[3], 0.35 * (1 - tick.since / 0.3));
      }
    }
  }
}

/** The white flash frame: upstream hides the stock pawn (actorAlpha = 0) and paints the body white itself. */
function drawFlashBody(ctx, project, feet, snapshot) {
  const foot = project({ x: feet.x, y: feet.y, z: 0 });
  // the takeover item has to paint the ground shadow, or the actor's shadow would vanish
  ellipseFill(ctx, foot.x, foot.y, 8, 4, SHADOW, 1);
  ellipseFill(ctx, foot.x, foot.y, 5, 2, SHADOW_SOFT, 1);
  glowPx(ctx, foot.x, foot.y - 10, 20, FLAME[5], 0.35);
  for (const point of snapshot.pixels) px(ctx, point.x, point.y, "#ffffff");
}

function drawFloor(ctx, project, phase, seed, feet) {
  const fl = Math.exp(-mod(phase, TICK) / 0.15);
  groundDisc(ctx, project, feet, 8, {
    step: 2,
    z: 0.1,
    alphaAt: (u) => (0.18 + 0.2 * fl) * (1 - u) * (1 - u),
    colorAt: (u, wx) => (rand(seed, Math.round(wx), 0, 9) > 0.5 ? FLAME[4] : FLAME[3]),
  });
  groundRing(ctx, project, feet, { radius: 7 + fl * 2, z: 0.15, color: FLAME[3], alpha: 0.3 + 0.25 * fl });
}

// ---- sample contract -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const tick = tickAt(t);
  const phase = tick.phase;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const feet = anchorOf(options.resolveAnchor, "target", "feet", phase, FALLBACK_FEET);
  const hit = anchorOf(options.resolveAnchor, "target", "hit", phase, FALLBACK_HIT);
  const snapshot = bodyOf(options, phase);
  const foot = screenOf(feet);
  const spots = spotsOf(snapshot);
  const scorch = tick.since < 0.58 ? scorchOf(snapshot, tick.tickIndex, seed) : null;
  const data = { phase, seed, feet, hit, foot, snapshot, spots, scorch, tick };
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [
    {
      id: "burning-floor",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawFloor(ctx, project, phase, seed, feet);
      },
    },
    {
      // far side: smoke is drawn before the target sprite and ducked behind the body
      id: "burning-smoke-back",
      layer: "world",
      actor: "target",
      relativeOrder: -1,
      draw(ctx) {
        drawSmoke(ctx, phase, seed, foot, spots);
      },
    },
    {
      // near side: flames, sparks, scorch and the orange after-glow cover the body
      id: "burning-flames-front",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx) {
        drawFront(ctx, data);
      },
    },
  ];
  if (tick.flash) {
    if (snapshot) {
      // upstream actorAlpha = 0 for this frame: the sample draws the pawn itself, all white
      items.push({
        id: "burning-flash-body",
        layer: "world",
        replaceActor: "target",
        draw(ctx, project) {
          drawFlashBody(ctx, project, feet, snapshot);
        },
      });
    } else {
      // legacy host without characterPixels: approximate the flash with a white aura, still no takeover
      items.push({
        id: "burning-flash-fallback",
        layer: "world",
        actor: "target",
        relativeOrder: 1,
        draw(ctx) {
          const p = screenOf(hit);
          glowPx(ctx, p.x, p.y, 16, "#ffffff", 0.5);
          glowPx(ctx, p.x, p.y, 8, FLAME[1], 0.6);
        },
      });
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx burning, MIT) for the horizontal reference canvas. */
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

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    loopFps: LOOP_FPS,
    loopFrames: LOOP_FRAMES,
    tick: TICK,
    tickFrames: TICK_FRAMES,
    flashFrames: FLASH_FRAMES,
    flashWindow: FLASH,
  }),
  phaseTime,
  tickAt,
  spotsOf,
  scorchOf,
  flamePalette: FLAME,
  isFlash(t) {
    return tickAt(t).flash;
  },
  /** Every 120 Hz frame of one loop that is a white flash frame. */
  flashFrameList() {
    const frames = [];
    for (let frame = 0; frame < LOOP_FRAMES; frame += 1) {
      if (frame % TICK_FRAMES < FLASH_FRAMES) frames.push(frame);
    }
    return frames;
  },
  spotsAt(t, options = {}) {
    const phase = phaseTime(t);
    const feet = anchorOf(options.resolveAnchor, "target", "feet", phase, FALLBACK_FEET);
    const foot = screenOf(feet);
    const snapshot = bodyOf(options, phase);
    const sampled = spotsOf(snapshot);
    if (sampled) return { source: "characterPixels", spots: sampled };
    return {
      source: "fallback",
      spots: FALLBACK_SPOTS.map((spot) => ({ ...spot, x: Math.round(foot.x + spot.x), y: Math.round(foot.y + spot.y) })),
    };
  },
  scorchAt(t, options = {}) {
    const tick = tickAt(t);
    const snapshot = bodyOf(options, phaseTime(t));
    return { tickIndex: tick.tickIndex, since: tick.since, patches: scorchOf(snapshot, tick.tickIndex, sanitizeSeed(options.seed, defaultSeed)) };
  },
  smokeAt(t, options = {}) {
    const phase = phaseTime(t);
    const seed = sanitizeSeed(options.seed, defaultSeed);
    const feet = anchorOf(options.resolveAnchor, "target", "feet", phase, FALLBACK_FEET);
    const foot = screenOf(feet);
    const snapshot = bodyOf(options, phase);
    const sampled = spotsOf(snapshot);
    const origin = sampled ?? FALLBACK_SPOTS.map((spot) => ({ ...spot, x: Math.round(foot.x + spot.x), y: Math.round(foot.y + spot.y) }));
    const puffs = [];
    for (let i = 0; i < 16; i += 1) {
      const t0 = (i / 16) * DURATION;
      const life = 0.8 + rand(seed, i, 4) * 0.4;
      const age = mod(phase - t0, DURATION);
      if (age > life) continue;
      const spot = origin[i % origin.length];
      puffs.push({ i, age, life, x: spot.x - age * 1.6 + Math.sin(age * 4 + i) * 1.3, y: spot.y - 3 - age * 16 });
    }
    return puffs;
  },
});