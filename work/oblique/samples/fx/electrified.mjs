// Sample — pixelfx lightning/electrified, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/lightning/electrified.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT; the bolt inking and the arc-spark palette come from pixelfx `lightning/_lib.js`, itself
// adapted from Sprite Fusion's lightning crackle, MIT). Beats kept from the original: current runs through the
// character, two or three arcs crawl over the silhouette and leap between its edge pixels (re-struck every other
// frame), the body flares to an electric silhouette on each of the three jolts per loop, sparks spit off the edge,
// and the feet ground out on the floor now and then. 2 s loop, 30 Hz original cadence.
//
// Oblique rebuild:
//   * the arc endpoints are *real body pixels*: the target's visible pixels come from
//     `ctx.characterPixels("target", loopLocalTime)`, its silhouette edge is derived from that pixel set, and every
//     arc both starts and ends on an edge pixel (a host without the capability degrades to a proxy silhouette
//     around the projected feet/hit anchors, still rendering);
//   * the arcs are split over the two actor layers: `relativeOrder:-1` arcs leap behind the sprite (the body hides
//     them), `relativeOrder:+1` arcs crawl across the front of the chest. The jolt body flare is painted over the
//     sprite in the front item, exactly like the original's silhouette flash;
//   * the feet ground out with world-space floor zaps oriented along the caster's ground facing (they ground out in
//     one horizontal direction), so the eight directions produce different frames;
//   * the loop phase is quantised onto an exact 120 Hz grid before any `resolveAnchor` / `characterPixels` query or
//     drawing, and every periodic term is a function of that loop-local clock only, so
//     `hash(t) === hash(t + duration) === hash(t + 2 * duration)` between two period boundaries and the seam is a
//     normal step of motion.

import { TAU, clamp, luma, normalizeFacing, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, linePx, projectWorld, px, ringPx, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/lightning/electrified.js";

export const id = "electrified";
export const name = "感电";
export const referenceEffectId = "pixelfx:lightning/electrified";
export const duration = 2;
export const loop = true;
export const defaultSeed = 5; // upstream `options.seed`
export const description =
  "受击者全身通电流转：2~4 道电弧在真实身体像素的轮廓上爬行/互相跳跃（远侧重弧被身体挡住、近侧电弧扫过胸前），每次电击全身闪成电气剪影并迸出火花，双脚不时对地面放电；电弧每两帧重劈一次，2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.1, label: "第一次电击 / 全身电气剪影" },
  { t: 0.4, label: "电弧沿身体爬行" },
  { t: 0.73, label: "第二次电击 / 火花迸射" },
  { t: 1.0, label: "地面放电" },
  { t: 1.37, label: "第三次电击" },
  { t: 1.7, label: "电弧回缠 / 冷光描边" },
  { t: 1.98, label: "回到循环起点" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const DURATION = duration; // 2 s loop
const LOOP_FPS = 120; // phase grid: any t wraps onto an exact 120 Hz loop-local clock
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS);
const STRIKE_FPS = 30; // upstream: shapes are re-struck every other 30 Hz frame
const STRIKE_FRAMES = Math.round(DURATION * STRIKE_FPS);
const ACTOR = "target"; // upstream actor 2
const JOLTS = Object.freeze([
  Object.freeze({ frame: 3, k: 1 }),
  Object.freeze({ frame: 22, k: 0.7 }),
  Object.freeze({ frame: 41, k: 0.9 }),
]);
const JOLT_LENGTH = 3; // frames (the body flare decays over 3 frames, upstream)
const FALLBACK_FEET = Object.freeze({ x: 82, y: -30, z: 0 });
const FALLBACK_HIT = Object.freeze({ x: 82, y: -29.5, z: 13.2 });

// ---- palette (pixelfx `lightning/_lib.js` VOLT / PLASMA, MIT) ------------------------------------
const RAMP = Object.freeze(["#120a33", "#2a1b78", "#4630c0", "#5a62f0", "#58a6ff", "#9ed8ff", "#e4f6ff", "#ffffff"]);
const SPARK = Object.freeze(["#ffffff", "#c8f8ff", "#7ff3ff", "#1ab8e6"]);
const WHITE = "#ffffff";
const ARC_COLORS = Object.freeze(["#58a6ff", "#9ed8ff", "#e4f6ff", "#ffffff"]);

/** Loop-local time: wraps into [0, duration) and snaps onto the exact 120 Hz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

/** The upstream 30 Hz frame of the loop (0..59) and the strike index (shapes change every two frames). */
export function strikeAt(t) {
  const clock = phaseTime(t);
  const frame = Math.floor(clock * STRIKE_FPS + 1e-9) % STRIKE_FRAMES;
  return { clock, frame, strike: frame >> 1 };
}

/** The current jolt (if this 30 Hz frame is inside one of the three 3-frame windows), with its decay stage. */
export function joltAt(t) {
  const { frame } = strikeAt(t);
  for (let index = 0; index < JOLTS.length; index += 1) {
    const delta = frame - JOLTS[index].frame;
    if (delta >= 0 && delta < JOLT_LENGTH) return { frame, stage: delta, k: JOLTS[index].k, index };
  }
  return null;
}

/** The body flare's electric ramp colour for one body pixel (upstream `ramp[clamp(0.4 + luma*6 + lift)]`). */
export function flareColor(color, jolt) {
  const lift = [1.1, 0.6, -0.2][jolt.stage] * jolt.k;
  return RAMP[clamp(Math.round(0.4 + luma(color) * 6 + lift), 0, 6)];
}

/** Ground facing angle (world ground plane); used to rotate the floor zaps with the caster's eight directions. */
const facingAngleOf = (options = {}) => {
  const facing = normalizeFacing(options.facing);
  return Math.atan2(facing.y, facing.x);
};

// ---- body pixels (the arc endpoints) -------------------------------------------------------------

function normalizeSnapshot(snapshot, clock) {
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
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : RAMP[5] });
  }
  if (!pixels.length) return null;
  const cell = new Set(pixels.map((point) => `${point.x},${point.y}`));
  // silhouette edge: body pixels with at least one empty 4-neighbour (exactly what arcs can cling to)
  const edge = pixels.filter(
    (point) =>
      !cell.has(`${point.x - 1},${point.y}`) ||
      !cell.has(`${point.x + 1},${point.y}`) ||
      !cell.has(`${point.x},${point.y - 1}`) ||
      !cell.has(`${point.x},${point.y + 1}`),
  );
  if (!edge.length) return null;
  let sumX = 0;
  let sumY = 0;
  for (const point of pixels) {
    sumX += point.x;
    sumY += point.y;
  }
  return { source: "characterPixels", time: clock, pixels, edge, center: { x: sumX / pixels.length, y: sumY / pixels.length } };
}

/**
 * The target's visible body pixels at effect time t. The host returns them in design-canvas coordinates, so the arc
 * endpoints can sit exactly on the drawn silhouette. A host without the capability gets a fallback marker.
 */
export function bodySnapshotAt(t, options = {}) {
  const clock = phaseTime(t);
  const capability = options.characterPixels;
  if (typeof capability !== "function") return { source: "fallback", time: clock, pixels: [], edge: [], center: null };
  try {
    return normalizeSnapshot(capability(ACTOR, clock), clock) ?? { source: "fallback", time: clock, pixels: [], edge: [], center: null };
  } catch {
    return { source: "fallback", time: clock, pixels: [], edge: [], center: null };
  }
}

// ---- deterministic arc shapes --------------------------------------------------------------------

/** A thin crackle between two design-space points: midpoint displacement down to ~3 px segments. */
export function cracklePath(seed, strike, arcIndex, ax, ay, bx, by, jag = 0.42) {
  const S = sanitizeSeed(seed, defaultSeed);
  let pts = [
    [ax, ay],
    [bx, by],
  ];
  let offset = Math.hypot(bx - ax, by - ay) * jag;
  let round = 0;
  while (pts.length < 2 + Math.hypot(bx - ax, by - ay) / 3 && round < 4) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const swing = randRange(S, strike * 17 + arcIndex * 53 + round, 71 + i, -offset, offset);
      next.push([(x0 + x1) / 2 - ((y1 - y0) / len) * swing, (y0 + y1) / 2 + ((x1 - x0) / len) * swing]);
      next.push([x1, y1]);
    }
    pts = next;
    offset *= 0.55;
    round += 1;
  }
  return pts;
}

/**
 * The arcs of one 30 Hz frame: 2 base arcs (+2 while jolting), each leaping between two silhouette edge pixels.
 * `near` decides the actor layer; arc 0 is always behind the sprite, arc 1 always in front (every frame therefore
 * has both an occluded and an overlay arc). Endpoints are guaranteed to be edge pixels of the snapshot.
 */
export function arcsFromEdge(edge, seed, strike, frame) {
  const S = sanitizeSeed(seed, defaultSeed);
  const jolt = JOLTS.some((entry) => frame >= entry.frame && frame < entry.frame + JOLT_LENGTH);
  const count = 3 + (jolt ? 2 : Math.floor(rand(S, 7, strike) * 2));
  const arcs = [];
  for (let i = 0; i < count; i += 1) {
    const a = edge[Math.min(edge.length - 1, Math.floor(rand(S, i * 7 + 1, strike) * edge.length))];
    let b = a;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = edge[Math.min(edge.length - 1, Math.floor(rand(S, i * 7 + 2 + attempt, strike * 13 + 5) * edge.length))];
      const distance = Math.hypot(candidate.x - a.x, candidate.y - a.y);
      b = candidate;
      if (distance >= 5 && distance <= 34) break;
    }
    if (b === a) continue;
    const near = i === 0 ? false : i === 1 ? true : rand(S, i * 7 + 21, strike) > 0.5;
    const brightness = (frame & 1 ? 0.78 : 0.98) * randRange(S, i * 7 + 31, strike, 0.65, 1);
    arcs.push({
      i,
      near,
      a: { x: a.x, y: a.y },
      b: { x: b.x, y: b.y },
      path: cracklePath(S, strike, i, a.x, a.y, b.x, b.y),
      brightness,
      color: ARC_COLORS[Math.min(ARC_COLORS.length - 1, Math.floor(rand(S, i * 7 + 41, strike) * ARC_COLORS.length))],
    });
  }
  return arcs;
}

/** The arcs the frame draws (design-space endpoints; requires the host capability). */
export function arcStatesAt(t, options = {}) {
  const snapshot = bodySnapshotAt(t, options);
  const { frame, strike } = strikeAt(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  return {
    source: snapshot.source,
    time: snapshot.time,
    edge: snapshot.edge,
    edgeCount: snapshot.edge.length,
    arcs: snapshot.edge.length ? arcsFromEdge(snapshot.edge, seed, strike, frame) : [],
  };
}

/** A proxy silhouette edge around the projected feet/hit anchors, used only when `characterPixels` is missing. */
export function fallbackEdge(project, feetWorld, hitWorld) {
  const feet = projectWorld(project, feetWorld);
  const hit = projectWorld(project, hitWorld);
  const cx = (feet.x + hit.x) / 2;
  const cy = (feet.y + hit.y) / 2;
  const rx = 7;
  const ry = Math.max(7, (feet.y - hit.y) * 0.55 + 3);
  const points = [];
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * TAU;
    points.push({ x: Math.round(cx + Math.cos(angle) * rx), y: Math.round(cy + Math.sin(angle) * ry) });
  }
  return points;
}

// ---- the floor zaps ------------------------------------------------------------------------------

/**
 * The "feet ground out" beat (upstream: a crackle from the foot to the floor): a floor-plane zig-zag that runs in
 * the caster's facing direction. `active` is a seed/strike hash (facing-independent) so all eight directions get the
 * same beat with a rotated direction — the same physical grounding, aimed where the caster faces.
 */
export function zapStatesAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { clock, frame, strike } = strikeAt(t);
  const jolt = joltAt(t);
  const feet = anchorOf(options.resolveAnchor, ACTOR, "feet", clock, FALLBACK_FEET);
  const facing = normalizeFacing(options.facing);
  const right = { x: -facing.y, y: facing.x };
  const active = rand(seed, 9, strike) < (jolt ? 0.9 : 0.35);
  const sign = rand(seed, strike, 10) < 0.5 ? -1 : 1;
  const startOffset = randRange(seed, 9, strike, 3, 8);
  const endOffset = randRange(seed, 9, strike + 1, 5, 12);
  const forward = randRange(seed, 9, strike + 2, 1, 5);
  const start = { x: feet.x + right.x * sign * startOffset, y: feet.y + right.y * sign * startOffset, z: 0 };
  const end = {
    x: feet.x + right.x * sign * endOffset + facing.x * forward,
    y: feet.y + right.y * sign * endOffset + facing.y * forward,
    z: 0,
  };
  return { active, clock, frame, strike, feet, start, end, direction: { x: end.x - start.x, y: end.y - start.y } };
}

// ---- sparks --------------------------------------------------------------------------------------

function launchSpark(from, angle, speed, age, life, color) {
  const drag = 2.2;
  const decay = Math.exp(-drag * age);
  const vx = Math.cos(angle) * speed;
  const vy = Math.sin(angle) * speed - 30;
  return {
    x: from.x + (vx * (1 - decay)) / drag,
    y: from.y + (vy * (1 - decay)) / drag + 120 * age * age,
    age,
    life,
    color,
    remaining: 1 - age / life,
  };
}

/**
 * Sparks that spit off the silhouette: a nine-spark spray with every jolt (each jolt re-arms every loop) plus a few
 * ambient sparks between jolts (upstream `cycle`). Positions are design-space closed-form arcs that fall under
 * gravity; every spark starts on a real body edge pixel.
 */
export function sparkStatesAt(t, options = {}) {
  const clock = phaseTime(t);
  const snapshot = bodySnapshotAt(clock, options);
  if (!snapshot.edge.length) return { source: snapshot.source, sparks: [] };
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const center = snapshot.center;
  const sparks = [];
  for (const jolt of JOLTS) {
    const joltTime = jolt.frame / STRIKE_FPS;
    const age = (((clock - joltTime) % DURATION) + DURATION) % DURATION;
    for (let i = 0; i < 9; i += 1) {
      const life = randRange(seed, 21 + jolt.frame, i * 3, 0.18, 0.4);
      if (age >= life) continue;
      const from = snapshot.edge[Math.min(snapshot.edge.length - 1, Math.floor(rand(seed, 21 + jolt.frame, i * 3 + 1) * snapshot.edge.length))];
      const angle = Math.atan2(from.y - center.y, from.x - center.x) + randRange(seed, 21 + jolt.frame, i * 3 + 2, -0.7, 0.7);
      const speed = randRange(seed, 21 + jolt.frame, i * 3 + 3, 60, 150) * jolt.k;
      sparks.push(launchSpark(from, angle, speed, age, life, SPARK[Math.min(SPARK.length - 1, Math.floor((age / life) * SPARK.length))]));
    }
  }
  // between the jolts: a slow trickle of sparks (8 cycle particles per loop, upstream `cycle`)
  for (let i = 0; i < 8; i += 1) {
    const spawn = (i / 8) * DURATION + rand(seed, 61, i) * 0.3;
    const age = (((clock - spawn) % DURATION) + DURATION) % DURATION;
    const life = randRange(seed, 63, i, 0.15, 0.3);
    if (age >= life) continue;
    const from = snapshot.edge[Math.min(snapshot.edge.length - 1, Math.floor(rand(seed, 65, i) * snapshot.edge.length))];
    const angle = rand(seed, 67, i) * TAU;
    const speed = randRange(seed, 69, i, 50, 110);
    sparks.push(launchSpark(from, angle, speed, age, life, SPARK[Math.min(SPARK.length - 1, Math.floor((age / life) * SPARK.length))]));
  }
  return { source: snapshot.source, sparks };
}

/** The flickering cold outline round the body (behind the sprite) at the current strike frame. */
export function outlineFromSnapshot(snapshot, seed, strike, frame) {
  const S = sanitizeSeed(seed, defaultSeed);
  const jolt = JOLTS.some((entry) => frame >= entry.frame && frame < entry.frame + JOLT_LENGTH);
  const points = [];
  for (let index = 0; index < snapshot.edge.length; index += 1) {
    const point = snapshot.edge[index];
    const h = rand(S, 31 + strike, index);
    if (h > 0.6) continue;
    const color = jolt ? RAMP[4] : h < 0.22 ? RAMP[3] : RAMP[2];
    points.push({ x: point.x, y: point.y, color, alpha: 0.55 + 0.35 * rand(S, 33 + frame, index) });
  }
  return { jolt, points };
}

/** The outline as computed by `frameAt` (telemetry/test hook; empty for a host without the capability). */
export function outlineAt(t, options = {}) {
  const snapshot = bodySnapshotAt(t, options);
  const { frame, strike } = strikeAt(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  return { source: snapshot.source, ...outlineFromSnapshot(snapshot, seed, strike, frame) };
}

// ---- drawing -------------------------------------------------------------------------------------

function drawArc(ctx, arc) {
  const path = arc.path;
  // deep halo, then the 2 px pale body, then the white-hot core: the original's bolt inking
  for (let i = 0; i < path.length - 1; i += 1) {
    linePx(ctx, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1], RAMP[3], 0.5 * arc.brightness);
  }
  for (let i = 0; i < path.length - 1; i += 1) {
    linePx(ctx, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1], RAMP[5], 0.85 * arc.brightness);
    linePx(ctx, path[i][0] + 1, path[i][1], path[i + 1][0] + 1, path[i + 1][1], RAMP[4], 0.6 * arc.brightness);
  }
  for (let i = 0; i < path.length - 1; i += 1) {
    linePx(ctx, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1], arc.brightness > 0.8 ? WHITE : arc.color, arc.brightness);
  }
  for (let i = 1; i < path.length - 1; i += 2) px(ctx, path[i][0], path[i][1], RAMP[6], 0.9 * arc.brightness);
  // light pools where the arc touches the silhouette
  glowPx(ctx, arc.a.x, arc.a.y, 6, RAMP[4], 0.5 * arc.brightness);
  glowPx(ctx, arc.b.x, arc.b.y, 5, RAMP[4], 0.45 * arc.brightness);
  px(ctx, arc.a.x, arc.a.y, WHITE, arc.brightness);
  px(ctx, arc.b.x, arc.b.y, WHITE, arc.brightness);
}

function edgeForLayer(project, snapshot, feetWorld, hitWorld) {
  return snapshot.edge.length ? snapshot.edge : fallbackEdge(project, feetWorld, hitWorld);
}

function drawBackLayer(ctx, project, t, snapshot, seed, feetWorld, hitWorld) {
  const { frame, strike } = strikeAt(t);
  const jolt = joltAt(t);
  const edge = edgeForLayer(project, snapshot, feetWorld, hitWorld);
  const arcs = edge.length ? arcsFromEdge(edge, seed, strike, frame) : [];
  if (snapshot.pixels.length) {
    const { center } = snapshot;
    glowPx(ctx, center.x, center.y - 4, 26, RAMP[3], jolt ? 0.5 * jolt.k : 0.16);
    glowPx(ctx, center.x, center.y - 2, 15, RAMP[4], 0.14);
  }
  // broken outline that flickers round the silhouette
  if (snapshot.edge.length) for (const point of outlineFromSnapshot(snapshot, seed, strike, frame).points) px(ctx, point.x, point.y, point.color, point.alpha);
  for (const arc of arcs) if (!arc.near) drawArc(ctx, arc);
}

function drawFrontLayer(ctx, project, t, snapshot, seed, feetWorld, hitWorld) {
  const { clock, frame, strike } = strikeAt(t);
  const jolt = joltAt(t);
  const edge = edgeForLayer(project, snapshot, feetWorld, hitWorld);
  const arcs = edge.length ? arcsFromEdge(edge, seed, strike, frame) : [];
  // the jolt: the body flares to an electric silhouette, then decays through its own shading (upstream ramp)
  if (jolt) for (const point of snapshot.pixels) px(ctx, point.x, point.y, flareColor(point.color, jolt), 1);
  for (const arc of arcs) if (arc.near) drawArc(ctx, arc);
  // sparks spitting off the edge
  for (const spark of sparkStatesAt(t, { seed }).sparks) {
    px(ctx, spark.x, spark.y, spark.color, spark.remaining * 0.9);
    if (spark.remaining > 0.4) glowPx(ctx, spark.x, spark.y, 3, spark.color, 0.4 * spark.remaining);
  }
  // the near edge catches the light where the front arcs touch the silhouette
  for (const arc of arcs) {
    if (!arc.near) continue;
    px(ctx, arc.a.x, arc.a.y, RAMP[6], 0.95);
    px(ctx, arc.b.x, arc.b.y, RAMP[6], 0.95);
  }
}

function drawGroundLayer(ctx, project, t, seed, feetWorld, facing) {
  const clock = phaseTime(t);
  const feet = projectWorld(project, { x: feetWorld.x, y: feetWorld.y, z: 0 });
  // light pooling at the feet, breathing with the loop
  const breathe = 0.5 + 0.5 * Math.sin(TAU * clock * 2 + facingAngleOf({ facing }) * 2);
  glowPx(ctx, feet.x, feet.y, 16, RAMP[3], 0.14 + 0.1 * breathe);
  glowPx(ctx, feet.x, feet.y, 8, RAMP[4], 0.16 + 0.1 * breathe);
  ringPx(ctx, feet.x, feet.y, 6 + 1.5 * breathe, RAMP[2], 0.35, 1);
  // the feet ground out now and then (world floor-plane zig-zag, aimed along the caster facing)
  const zap = zapStatesAt(t, { seed, facing });
  if (zap.active) {
    const start = projectWorld(project, zap.start);
    const end = projectWorld(project, zap.end);
    const pts = cracklePath(seed, zap.strike, 97, start.x, start.y, end.x, end.y, 0.5);
    for (let i = 0; i < pts.length - 1; i += 1) linePx(ctx, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], RAMP[2], 0.6);
    for (let i = 0; i < pts.length - 1; i += 1) linePx(ctx, pts[i][0] + 0.3, pts[i][1], pts[i + 1][0] + 0.3, pts[i + 1][1], RAMP[5], 0.85);
    glowPx(ctx, end.x, end.y, 6, RAMP[5], 0.5);
    px(ctx, end.x, end.y, WHITE, 0.9);
    sparkle(ctx, end.x, end.y, 2, WHITE, RAMP[5], 0.6);
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced onto the 120 Hz loop-local clock)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const clock = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const snapshot = bodySnapshotAt(clock, options);
  const feet = anchorOf(options.resolveAnchor, ACTOR, "feet", clock, FALLBACK_FEET);
  const hit = anchorOf(options.resolveAnchor, ACTOR, "hit", clock, FALLBACK_HIT);
  const groundPoint = { x: feet.x, y: feet.y };
  const context = { clock, seed, snapshot, feet, hit, facing: options.facing };

  return [
    {
      id: "electrified-ground",
      layer: "ground",
      groundPoint,
      feetWorld: { ...feet },
      draw(ctx, project) {
        drawGroundLayer(ctx, project, context.clock, context.seed, context.feet, context.facing);
      },
    },
    {
      // far side: the cold aura, the flickering broken outline and the arcs that leap behind the body
      id: "electrified-back",
      layer: "world",
      groundPoint,
      actor: ACTOR,
      relativeOrder: -1,
      draw(ctx, project) {
        drawBackLayer(ctx, project, context.clock, context.snapshot, context.seed, context.feet, context.hit);
      },
    },
    {
      // near side: the jolt silhouette, the arcs crawling over the front of the body and the sparks
      id: "electrified-front",
      layer: "world",
      groundPoint,
      actor: ACTOR,
      relativeOrder: 1,
      draw(ctx, project) {
        drawFrontLayer(ctx, project, context.clock, context.snapshot, context.seed, context.feet, context.hit);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx electrified, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({
    duration: DURATION,
    loopFps: LOOP_FPS,
    loopFrames: LOOP_FRAMES,
    strikeFps: STRIKE_FPS,
    strikeFrames: STRIKE_FRAMES,
    jolts: JOLTS,
    joltLength: JOLT_LENGTH,
    actor: ACTOR,
  }),
  phaseTime,
  strikeAt,
  joltAt,
  flareColor,
  bodySnapshotAt,
  cracklePath,
  arcsFromEdge,
  arcStatesAt,
  fallbackEdge,
  zapStatesAt,
  sparkStatesAt,
  outlineFromSnapshot,
  outlineAt,
  /** The silhouette edge pixels the arcs cling to (empty for a host without the capability). */
  edgeAt(t, options = {}) {
    const snapshot = bodySnapshotAt(t, options);
    return { source: snapshot.source, time: snapshot.time, edge: snapshot.edge.map((point) => ({ ...point })) };
  },
  /** Body pixels the jolt flare repaints at time t (design coords + electric ramp colour). */
  flarePixelsAt(t, options = {}) {
    const snapshot = bodySnapshotAt(t, options);
    const jolt = joltAt(t);
    if (!jolt) return { flare: null, pixels: [] };
    return {
      flare: jolt,
      pixels: snapshot.pixels.map((point) => ({ x: point.x, y: point.y, color: flareColor(point.color, jolt) })),
    };
  },
  /** Frames (loop-local seconds) where the feet ground out, used by the direction-sensitivity assertion. */
  zapFrames(seed = defaultSeed) {
    const out = [];
    for (let frame = 0; frame < LOOP_FRAMES; frame += 1) {
      const t = frame / LOOP_FPS;
      if (zapStatesAt(t, { seed }).active) out.push(t);
    }
    return out;
  },
});