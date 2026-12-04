// Sample — pixelfx status/slowed, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/slowed.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: "dragged through time: a glassy clock dial behind the
// head ticks round in heavy steps, flashing with each, while drops sink in slow motion and spread slow rings."
// 2.4 s loop, target-relative, `act.onBody` (the pawn stays visible: `actorAlpha` = 1). Four heavy ticks per loop.
//
// Oblique rebuild:
//   * the clock dial is a world-anchored, screen-facing disc drawn *behind* the target: the head point is
//     `resolveAnchor("target", "hit", loopLocalTime)` lifted by HEAD_LIFT, and the whole dial item is handed to
//     `actor: "target", relativeOrder: -1`, so the sprite's head/shoulders really occlude it. The glass face, the
//     minute dots, the hour marks, the short shuddering hand and the long ticking hand mirror the upstream `dial()`;
//   * the front (+1) layer is the cold "time film" painted onto the target's own character pixels (queried at
//     loop-local time) plus the near-side slow-motion drops and their spreading floor rings; after every tick the
//     body also leaves a dragged after-image outline in the back layer;
//   * the hand snaps a quarter turn on each 0.6 s tick (exact integer frame arithmetic: 72 frames per step), the
//     flash/afterglow decay between ticks and the whole phase wraps exactly at 2.4 s, so the loop seam is
//     bit-identical;
//   * loop phase is quantised on the exact 120 Hz grid before any anchor or characterPixels query.
//
// Fallback (host without the character-pixel capability): the dial and the drops still render; the cold film over
// the body is simply skipped (the sprite is left untouched).

import { TAU, clamp, ease, mixHex, parseHex, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { bayer, beamPx, disc, glowPx, linePx, px, ringPx, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/slowed.js";

export const id = "slowed";
export const name = "减速";
export const referenceEffectId = "pixelfx:status/slowed";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 7;
export const description =
  "目标被时间拖慢：半透明的时钟表盘悬在脑后缓慢而沉重地走动，每 0.6s 走一格并闪一下、荡出一圈涟漪；冷色时间薄膜覆在身体像素上、每次走针后身体拖出残影；慢动作的水滴从身上缓缓下沉，落地时荡开两圈慢涟漪。2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.02, label: "表盘浮现 / 冷膜" },
  { t: 0.43, label: "第一格：走针闪一下" },
  { t: 1.03, label: "第二格：残影拖出" },
  { t: 1.63, label: "第三格：慢速水滴下沉" },
  { t: 2.23, label: "第四格：水滴落地荡开慢环" },
  { t: 2.36, label: "回到循环起点" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const DURATION = 2.4;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS); // 288
const TICKS = 4;
const STEP = DURATION / TICKS; // 0.6 s
const STEP_FRAMES = LOOP_FRAMES / TICKS; // 72 exact
const DIAL_R = 12; // design px; the upstream dial is R = 18 on a 60 px wide canvas, the oblique pawn is smaller
const HEAD_LIFT = 7; // world units above the hit anchor (the dial sits behind the head)
const TARGET_FEET = Object.freeze({ x: 82, y: -30, z: 0 });
const TARGET_HIT = Object.freeze({ x: 80.9, y: -29.5, z: 13.2 });

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseFrame(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  return Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
}
export const phaseTime = (t) => phaseFrame(t) / LOOP_FPS;

// ---- palette (upstream pixelfx status/slowed default ramp, MIT) -----------------------------------
const C = Object.freeze(["#081a24", "#0e3446", "#165a6e", "#2a8a9a", "#52bcc4", "#9ee6e0", "#e2fff8", "#ffffff"]);

// ---- the ticking hand (upstream `hand` / `afterglow`, in integer frames) --------------------------

/** The long hand's state: angle, the snap flash, and the phase inside the current 0.6 s step. */
export function handAt(t) {
  const frame = phaseFrame(t);
  const k = Math.floor(frame / STEP_FRAMES);
  const ph = (frame - k * STEP_FRAMES) / STEP_FRAMES;
  const base = -Math.PI / 2 + (k * TAU) / TICKS;
  const quarter = TAU / TICKS;
  if (ph < 0.62) return { k, ph, angle: base, flash: 0, snapping: false };
  if (ph < 0.72) return { k, ph, angle: base - 0.1 * Math.sin(((ph - 0.62) / 0.1) * Math.PI * 0.5), flash: 0, snapping: false };
  const s = (ph - 0.72) / 0.28;
  const snap = ease.outBack(clamp(s / 0.35), 2.2);
  const wobble = Math.exp(-s * 6) * Math.sin(s * 22) * 0.05;
  return { k, ph, angle: base - 0.1 * (1 - clamp(s / 0.2)) + quarter * snap + wobble, flash: Math.exp(-s * 5), snapping: true };
}

/** The tick flash still fading after the hand has settled (upstream `afterglow`). */
export function afterglowAt(t) {
  const frame = phaseFrame(t);
  const stepFrame = ((frame - Math.round(STEP_FRAMES * 0.72)) % STEP_FRAMES + STEP_FRAMES) % STEP_FRAMES;
  return Math.exp(-(stepFrame / LOOP_FPS) * 4);
}

/** Combined dial flash of the current step. */
export function tickAt(t) {
  const hand = handAt(t);
  const afterglow = afterglowAt(t);
  return { ...hand, afterglow, flash: Math.max(hand.flash, afterglow) };
}

// ---- target anchors ------------------------------------------------------------------------------

export function resolveWorlds(options = {}, t = 0) {
  const resolveAnchor = options.resolveAnchor;
  const clock = phaseTime(t);
  const feet = anchorOf(resolveAnchor, "target", "feet", clock, TARGET_FEET);
  const hit = anchorOf(resolveAnchor, "target", "hit", clock, TARGET_HIT);
  return { clock, feet, hit, center: { x: hit.x, y: hit.y, z: hit.z + HEAD_LIFT } };
}

// ---- the host's character-pixel snapshot (cold film + after-image) --------------------------------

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
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : C[5] });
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

/** The target body frame at loop-local time t; a host without the capability returns a fallback marker. */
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

/** The cold time film: every visible body pixel mixed towards the pale cyan ramp by the tick flash. */
export function filmAt(t, options = {}) {
  const snapshot = snapshotAt(t, options);
  if (!snapshot.pixels.length) return [];
  const flash = tickAt(t).flash;
  const k = 0.07 + 0.1 * flash;
  return snapshot.pixels.map((point) => ({ x: point.x, y: point.y, color: mixHex(point.color, C[4], k) }));
}

/** Body outline pixels of the snapshot (used for the dragged after-image). */
function outlinePixels(snapshot) {
  const cell = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
  return snapshot.pixels.filter(
    (point) => !cell.has(`${point.x},${point.y - 1}`) || !cell.has(`${point.x},${point.y + 1}`) || !cell.has(`${point.x - 1},${point.y}`) || !cell.has(`${point.x + 1},${point.y}`),
  );
}

// ---- drawing: the clock dial (behind the target) --------------------------------------------------

/** Dithered glassy disc face (no antialiasing: ordered-dither coverage). */
function glassDisc(ctx, cx, cy, radius, color, alpha) {
  if (alpha <= 0.02) return;
  const X = Math.round(cx);
  const Y = Math.round(cy);
  const R = Math.ceil(radius);
  for (let dy = -R; dy <= R; dy += 1) {
    for (let dx = -R; dx <= R; dx += 1) {
      const d = Math.hypot(dx, dy) / radius;
      if (d > 1) continue;
      const a = alpha * (1 - d) * (1 - d);
      if (a <= 0.02) continue;
      if (a < 0.97 && bayer(X + dx, Y + dy) >= a) continue;
      style(ctx, color, 1);
      ctx.fillRect(X + dx, Y + dy, 1, 1);
    }
  }
}

function drawDial(ctx, centerP, t) {
  const hand = tickAt(t);
  const flash = hand.flash;
  const cx = Math.round(centerP.x);
  const cy = Math.round(centerP.y);
  // a glassy face lit from the top left (dark enough to read as a clock, not a bubble)
  glassDisc(ctx, cx, cy, DIAL_R - 1, C[1], 0.42);
  glassDisc(ctx, cx - DIAL_R * 0.25, cy - DIAL_R * 0.3, DIAL_R * 0.5, C[3], 0.16);
  // rim: a dark edge, then a band that is bright on the lit (top-left) side and pale elsewhere
  ringPx(ctx, cx, cy, DIAL_R + 1, C[0], 1);
  const rimSteps = Math.max(28, Math.ceil(DIAL_R * 6.3));
  for (let i = 0; i < rimSteps; i += 1) {
    const angle = (i / rimSteps) * TAU;
    const lit = Math.sin(angle + 0.8) < -0.3;
    const color = lit ? (flash > 0.4 ? C[7] : C[6]) : Math.sin(angle + 0.8) < 0.4 ? C[4] : C[3];
    px(ctx, cx + Math.cos(angle) * DIAL_R, cy + Math.sin(angle) * DIAL_R, color, 1);
  }
  ringPx(ctx, cx, cy, DIAL_R - 3.5, C[3], 0.5);
  // minute dots, then the hour marks (quarters longer and brighter)
  for (let i = 0; i < 60; i += 1) {
    if (i % 5 === 0) continue;
    const angle = (i / 60) * TAU;
    px(ctx, cx + Math.cos(angle) * (DIAL_R - 2.6), cy + Math.sin(angle) * (DIAL_R - 2.6), C[4], 0.8);
  }
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * TAU;
    const big = i % 3 === 0;
    const r0 = DIAL_R - 2.5;
    const r1 = DIAL_R - (big ? 6 : 4.5);
    linePx(ctx, cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0, cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1, big ? C[6] : C[5], 1);
  }
  // the short hand only shudders; the long heavy hand ticks
  const shudder = hand.flash * Math.sin(t * 60) * 0.06;
  const shortAngle = -Math.PI / 2 + 2.2 + shudder;
  beamPx(ctx, cx, cy, cx + Math.cos(shortAngle) * DIAL_R * 0.5, cy + Math.sin(shortAngle) * DIAL_R * 0.5, 2.2, C[5]);
  const tipX = cx + Math.cos(hand.angle) * (DIAL_R - 4);
  const tipY = cy + Math.sin(hand.angle) * (DIAL_R - 4);
  beamPx(ctx, cx, cy, tipX, tipY, 2.4, C[6]);
  disc(ctx, cx, cy, 2, C[6], 1);
  px(ctx, cx, cy, C[1]);
  // light: face glow, rim flare on each tick, a ripple running out from the dial
  glowPx(ctx, cx, cy, DIAL_R, C[4], 0.1 + 0.16 * flash);
  glowPx(ctx, tipX, tipY, 5, C[6], 0.3 + 0.3 * hand.flash);
  if (hand.flash > 0.02) {
    const s = 1 - hand.flash;
    ringPx(ctx, cx, cy, DIAL_R + 2 + 10 * s, C[5], hand.flash);
    glowPx(ctx, cx, cy, DIAL_R + 2 + 10 * s, C[4], 0.3 * hand.flash);
  }
}

/** The body lags behind itself: an outline dragged a step back after every tick (upstream `drawBack`). */
function drawAfterImage(ctx, snapshot, clock) {
  if (!snapshot.pixels.length) return;
  const lag = afterglowAt(clock);
  if (lag <= 0.05) return;
  const shift = -1 - Math.round(2 * lag);
  for (const point of outlinePixels(snapshot)) {
    px(ctx, point.x + shift, point.y, C[4], 0.4 * lag);
  }
}

// ---- drawing: the cold film + slow drops (in front of the target) --------------------------------

function drawFilm(ctx, film) {
  for (const point of film) {
    px(ctx, point.x, point.y, point.color, 1);
  }
}

/** States of the six slow-motion drops at time t (design coordinates; needs the host projection). */
export function dropsAt(t, options = {}, project) {
  if (typeof project !== "function") return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const frame = phaseFrame(t);
  const clock = frame / LOOP_FPS;
  const { feet, hit } = resolveWorlds(options, t);
  const feetP = project({ x: feet.x, y: feet.y, z: 0 });
  const hitP = project(hit);
  const out = [];
  for (let i = 0; i < 6; i += 1) {
    const spawn = (i / 6) * DURATION;
    const age = (((clock - spawn) % DURATION) + DURATION) % DURATION;
    const life = 1.6 + rand(seed, i, 3) * 0.6;
    if (age > life) continue;
    const u = age / life;
    const side = rand(seed, i, 5) < 0.5 ? -1 : 1;
    const x = hitP.x + side * randRange(seed, i, 7, 10, 17);
    // the drops start inside the upper body (the sprite is ~17 px tall in the oblique scene) and sink slowly
    const bodyTop = hitP.y - 9;
    const y0 = bodyTop + randRange(seed, i, 9, 3, 13);
    const v0 = randRange(seed, i, 11, 10, 16);
    const drag = 1.1;
    const yAt = (g) => y0 + (v0 * (1 - Math.exp(-drag * g))) / drag + 2.5 * g;
    const floorY = feetP.y;
    let ringAge = age;
    while (ringAge > 0 && yAt(ringAge) >= floorY) ringAge -= 0.02;
    const ringProgress = clamp((age - ringAge) / 0.9);
    out.push({
      i,
      age,
      u,
      near: i % 2 === 1, // alternate depth side so both layers get drops
      x,
      y: yAt(age),
      ghosts: [0.22, 0.11].map((lag) => (age > lag ? { x, y: yAt(age - lag), alpha: lag === 0.22 ? 0.35 : 0.6 } : null)),
      floorY,
      phase: yAt(age) < floorY ? "fall" : "ring",
      ringProgress,
    });
  }
  return out;
}

function drawDrops(ctx, drops, near) {
  for (const drop of drops) {
    if (drop.near !== near) continue;
    if (drop.phase === "fall") {
      for (const ghost of drop.ghosts) {
        if (ghost) px(ctx, ghost.x, ghost.y, C[4], ghost.alpha);
      }
      px(ctx, drop.x, drop.y - 1, C[5], 1);
      px(ctx, drop.x, drop.y, C[6], 1);
      px(ctx, drop.x, drop.y + 1, C[5], 1);
      px(ctx, drop.x - 1, drop.y + 1, C[4], 1);
      px(ctx, drop.x - 1, drop.y, C[7], 1);
      glowPx(ctx, drop.x, drop.y, 4, C[5], 0.3 * (1 - drop.u));
      continue;
    }
    const s = drop.ringProgress;
    if (s >= 1) continue;
    // the drop reached the floor: two crests run apart along the floor and fade
    const radius = 1 + 7 * Math.sqrt(s);
    const color = s < 0.3 ? C[6] : C[5];
    for (const side of [-1, 1]) {
      linePx(ctx, drop.x + side * radius, drop.floorY, drop.x + side * (radius - 1.5), drop.floorY, color, (1 - s) * 1.1);
    }
    for (let dx = -radius + 2; dx <= radius - 2; dx += 1) {
      px(ctx, drop.x + dx, drop.floorY - 1, C[4], (1 - s) * 0.5 * (1 - Math.abs(dx) / radius));
    }
    glowPx(ctx, drop.x, drop.floorY - 1, 4 + radius, C[4], 0.12 * (1 - s));
  }
}

/** A faint "time shimmer" glow at the feet (keeps the +1 layer alive on legacy hosts without the capability). */
function drawFrontShimmer(ctx, project, t, feet) {
  const clock = phaseTime(t);
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  glowPx(ctx, p.x, p.y + 1, 11 + 2 * Math.sin(TAU * (clock / DURATION)), C[3], 0.12);
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const frame = phaseFrame(t);
  const clock = frame / LOOP_FPS;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet, hit, center } = resolveWorlds(options, t);
  const snapshot = snapshotAt(t, options);
  const film = snapshot.pixels.length ? filmAt(t, options) : [];
  const groundPoint = { x: feet.x, y: feet.y };

  return [
    {
      // behind the target: the glassy clock dial + the dragged body after-image
      id: "slowed-dial",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: -1,
      draw(ctx, project) {
        drawDial(ctx, project(center), clock);
        drawAfterImage(ctx, snapshot, clock);
      },
    },
    {
      // in front of the target: the cold time film, the near drops and the floor shimmer
      id: "slowed-film",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawFilm(ctx, film);
        drawDrops(ctx, dropsAt(t, { ...options, seed }, project), true);
        drawFrontShimmer(ctx, project, t, feet);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx status/slowed, MIT) for the horizontal reference canvas. */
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

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DURATION, loopFps: LOOP_FPS, loopFrames: LOOP_FRAMES, ticks: TICKS, step: STEP, stepFrames: STEP_FRAMES, dialRadius: DIAL_R, headLift: HEAD_LIFT }),
  phaseFrame,
  phaseTime,
  handAt,
  afterglowAt,
  tickAt,
  resolveWorlds,
  snapshotAt,
  filmAt,
  dropsAt,
  /** Body outline pixels of the current snapshot (the after-image source). */
  outlineAt(t, options = {}) {
    const snapshot = snapshotAt(t, options);
    return snapshot.pixels.length ? outlinePixels(snapshot) : [];
  },
  /** Luma/channel shift of the film against the pristine body colours (acceptance telemetry). */
  filmShiftAt(t, options = {}) {
    const snapshot = snapshotAt(t, options);
    if (!snapshot.pixels.length) return [];
    const flash = tickAt(t).flash;
    const k = 0.07 + 0.1 * flash;
    const target = parseHex(C[4]);
    return snapshot.pixels.map((point) => {
      const source = parseHex(point.color);
      const film = parseHex(mixHex(point.color, C[5], k));
      return { x: point.x, y: point.y, source, film, db: film[2] - source[2], k, to: target };
    });
  },
});