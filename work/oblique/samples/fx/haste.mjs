// Sample — pixelfx status/haste, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/haste.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; its banded after-images, dotted speed lines with bright heads and
// the kicked-up dust are adapted there from Sprite Fusion's movement dash, MIT). 1.2 s loop, actor 2. Beats kept:
// three striped after-images stream out behind the runner, speed lines whip past (some cut across the body in
// front), dust kicks off the heels and the leading edge catches the wind.
//
// Oblique rebuild — this is the direction-sensitive one of the group:
//   * every trailing element is laid out along the *current ground facing*: the three after-images sit at
//     `feet - facing * (g * 14 + jitter)` world units (each a striped copy of the host's own characterPixels
//     silhouette, colder and thinner the further back), the speed lines travel along the projected facing axis and
//     the heel dust rolls away behind the feet — rotating `facing` rotates the whole tail, so all 8 directions
//     produce different frames;
//   * the after-images/smear and the back speed lines are an actor-relative -1 item (drawn before the sprite), the
//     lines that cut in front and the flickering leading-edge rim are a +1 item (drawn after it); the heel dust is
//     a world-space ground item;
//   * the loop phase is quantized on a 120 Hz grid before any anchor/pixel query, so `frameAt(t)` is strictly
//     periodic across the 1.2 s seam and jump-safe;
//   * a legacy host without `characterPixels` still renders: the after-images/rim fall back to a nominal pawn
//     silhouette so the directional layout stays visible.

import { TAU, clamp, luma, normalizeFacing, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, groundDisc, linePx, pixel, projectWorld, px, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/haste.js";

export const id = "haste";
export const name = "疾速";
export const referenceEffectId = "pixelfx:status/haste";
export const duration = 1.2;
export const loop = true;
export const defaultSeed = 4;
export const description =
  "贴身疾速状态：三道条纹残影沿移动反方向拖在身后、速度线沿朝向轴从身侧掠过（部分切过身体前层）、脚后跟踢起尘土、朝向侧边缘被风吹出冷光；整体随八方向朝向旋转；1.2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.16, label: "三道残影拉开" },
  { t: 0.4, label: "速度线掠过身体" },
  { t: 0.62, label: "脚跟尘土扬起" },
  { t: 0.92, label: "前缘冷光闪烁" },
  { t: 1.15, label: "残影回收到循环起点" },
]);

// ---- loop phase grid ------------------------------------------------------------------------------
const DURATION = 1.2;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS);
const GHOST_STEP = 14; // world units between the runner and its after-images (upstream 14 px steps)
const GHOSTS = 3;
const DUST_LIFE = 0.7;

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

const mod = (value, span) => ((value % span) + span) % span;

// Fallbacks so frameAt stays drawable when called outside a scene host (tests, preview boot).
const FALLBACK_FEET = Object.freeze({ x: 82, y: -30, z: 0 });
const FALLBACK_HIT = Object.freeze({ x: 82, y: -30, z: 13.2 });

// Fixed oblique camera (BATCH1-CONTRACT §5), only for the design-space helpers (draw() uses the host projection).
const PROJECTION = Object.freeze({ originX: 160, originY: 112, depthY: 0.55, heightZ: 0.85 });
const screenOf = (world) => ({
  x: PROJECTION.originX + world.x,
  y: PROJECTION.originY + world.y * PROJECTION.depthY - (world.z ?? 0) * PROJECTION.heightZ,
});

// Upstream palette: void -> cold white.
const RAMP = Object.freeze(["#4c25ab", "#773ae4", "#5b6cff", "#5eb0ff", "#a3dcff", "#ccf6ff", "#ffffff"]);
const DUST = "#8a8090";

// Nominal 7x20 pawn silhouette used only when the host has no characterPixels capability.
const SILHOUETTE = Object.freeze([
  "..###..",
  ".#####.",
  "#######",
  "#######",
  "#######",
  "..###..",
  "#######",
  "#######",
  "#######",
  "#######",
  ".#####.",
  ".#####.",
  "..###..",
  "..###..",
  "..###..",
  "..###..",
  "..###..",
  "..###..",
  "..###..",
  "..###..",
]);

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

/** The silhouette the after-images and the leading edge are cut from (host pixels, or a nominal pawn). */
export function geometryOf(snapshot, foot) {
  if (snapshot) {
    const { minX, minY, maxX, maxY, width, height } = snapshot.bounds;
    const set = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
    return {
      source: "characterPixels",
      pixels: snapshot.pixels,
      set,
      bounds: snapshot.bounds,
      centre: { x: Math.round((minX + maxX) / 2), y: Math.round((minY + maxY) / 2) },
      width,
      height,
    };
  }
  const w = 7;
  const pixels = [];
  const left = Math.round(foot.x) - 3;
  const top = Math.round(foot.y) - SILHOUETTE.length;
  SILHOUETTE.forEach((row, dy) => {
    for (let dx = 0; dx < w; dx += 1) {
      if (row[dx] !== "#") continue;
      const y = top + dy;
      const v = dy < 6 ? 5 : dy < 12 ? 3 : 1;
      pixels.push({ x: left + dx, y, color: RAMP[v] ?? RAMP[3] });
    }
  });
  const set = new Set(pixels.map((point) => `${point.x},${point.y}`));
  return {
    source: "fallback",
    pixels,
    set,
    bounds: { minX: left, minY: top, maxX: left + w - 1, maxY: top + SILHOUETTE.length - 1, width: w, height: SILHOUETTE.length },
    centre: { x: left + 3, y: top + Math.floor(SILHOUETTE.length / 2) },
    width: w,
    height: SILHOUETTE.length,
  };
}

/** Projected screen basis of the ground facing: unit direction + right vector in design space. */
export function basisOf(facing, foot) {
  const f = normalizeFacing(facing);
  const dx = f.x * 16;
  const dy = f.y * 16 * PROJECTION.depthY;
  const length = Math.hypot(dx, dy) || 1;
  return {
    facing: f,
    origin: { x: foot.x, y: foot.y },
    dir: { x: dx / length, y: dy / length },
    right: { x: -dy / length, y: dx / length },
    length,
  };
}

/** The three after-images: world offset behind the feet and the design-space offset they project to. */
export function ghostsAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const frameIndex = Math.round(phase * LOOP_FPS) % LOOP_FRAMES;
  const ghosts = [];
  for (let g = GHOSTS; g >= 1; g -= 1) {
    const back = g * GHOST_STEP + Math.round(rand(frameIndex >> 1, g, 3) * 1.6);
    const offset = { x: -facing.x * back, y: -facing.y * back };
    ghosts.push({
      g,
      back,
      offset,
      world: { x: facing.x * -back, y: facing.y * -back, z: 0 },
      design: { dx: offset.x, dy: offset.y * PROJECTION.depthY },
      every: [0, 3, 4, 0][g],
    });
  }
  return { phase, seed, facing, frameIndex, ghosts };
}

/** The speed lines at loop-local time: heads / tails in design space, along the facing axis. */
export function streaksAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const foot = options.foot ?? screenOf(anchorOf(options.resolveAnchor, "target", "feet", phase, FALLBACK_FEET));
  const basis = basisOf(facing, foot);
  const centre = { x: foot.x, y: foot.y - 10 };
  const lines = [];
  const push = (front, count, salt) => {
    for (let i = 0; i < count; i += 1) {
      const t0 = (i / count) * DURATION;
      const life = randRange(seed, i, salt, 0.12, 0.26);
      const age = mod(phase - t0, DURATION);
      if (age > life) continue;
      const u = age / life;
      const lateral = randRange(seed, i, salt + 1, -8, 8);
      const length = randRange(seed, i, salt + 2, front ? 7 : 10, front ? 18 : 26);
      const along = randRange(seed, i, salt + 3, -6, 4) - age * randRange(seed, i, salt + 4, 160, 240);
      const head = {
        x: centre.x + basis.dir.x * along + basis.right.x * lateral,
        y: centre.y + basis.dir.y * along + basis.right.y * lateral,
      };
      const tail = { x: head.x - basis.dir.x * length, y: head.y - basis.dir.y * length };
      lines.push({ i, front, age, life, u, head, tail, length, lateral, along, dir: basis.dir, basis, centre });
    }
  };
  push(false, 11, 7);
  push(true, 5, 9);
  return { phase, seed, facing, basis, foot, centre, lines };
}

/** The flickering leading-edge rim pixels of the silhouette (the edge the runner is moving into). */
export function rimAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const frameIndex = Math.round(phase * LOOP_FPS) % LOOP_FRAMES;
  const foot = options.foot ?? screenOf(anchorOf(options.resolveAnchor, "target", "feet", phase, FALLBACK_FEET));
  const basis = basisOf(facing, foot);
  const snapshot = bodyOf(options, phase);
  const geometry = geometryOf(snapshot, foot);
  const nx = Math.round(basis.dir.x);
  const ny = Math.round(basis.dir.y);
  const rim = [];
  for (const point of geometry.pixels) {
    if (geometry.set.has(`${point.x + nx},${point.y + ny}`)) continue;
    if (rand(point.x, point.y, frameIndex) < 0.15) continue;
    const hot = rand(point.y, frameIndex, 2) < 0.3;
    rim.push({ x: point.x, y: point.y, color: hot ? RAMP[6] : RAMP[5] });
  }
  return { phase, seed, facing, basis, geometry, rim };
}

/** The dust kicked off the heels: world ground points rolling away behind the feet (12 per loop). */
export function dustAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const feet = anchorOf(options.resolveAnchor, "target", "feet", phase, FALLBACK_FEET);
  const puffs = [];
  for (let i = 0; i < 12; i += 1) {
    const t0 = (i / 12) * DURATION;
    const life = 0.45 + rand(seed, i, 5) * 0.25;
    const age = mod(phase - t0, DURATION);
    if (age > life) continue;
    const u = age / life;
    const heel = i % 2 ? -2 : -1;
    const behind = heel - travel(randRange(seed, i, 6, 50, 100), 0, 3.5, age);
    const rise = randRange(seed, i, 7, 6, 18);
    puffs.push({
      i,
      age,
      life,
      u,
      world: { x: feet.x + facing.x * behind, y: feet.y + facing.y * behind, z: 0.2 + rise * age },
      radius: randRange(seed, i, 8, 2.6, 4.6) * (0.6 + u),
      k: Math.pow(1 - clamp(u), 1.2) * Math.min(1, u * 10),
    });
  }
  return { phase, seed, facing, feet, puffs };
}

/** Upstream `travel(v, g, drag, age)`: distance after `age` with linear drag. */
function travel(v, g, drag, age) {
  return drag > 0 ? (g / drag) * age + ((v - g / drag) * (1 - Math.exp(-drag * age))) / drag : v * age + 0.5 * g * age * age;
}

// ---- drawing --------------------------------------------------------------------------------------
function levelOf(color) {
  const value = luma(color);
  return value < 0.24 ? 1 : value < 0.66 ? 2 : 3;
}

function drawGhosts(ctx, phase, seed, geometry, ghosts) {
  const frameIndex = Math.round(phase * LOOP_FPS) % LOOP_FRAMES;
  for (const ghost of ghosts) {
    const { g, design } = ghost;
    const dx = design.dx;
    const dy = design.dy;
    const solid = RAMP[Math.max(0, 5 - g)];
    // the outline near/far: solid near, broken further back (upstream), plus scrolling stripes across the body
    for (const point of geometry.pixels) {
      const isOutline =
        !geometry.set.has(`${point.x - 1},${point.y}`) ||
        !geometry.set.has(`${point.x + 1},${point.y}`) ||
        !geometry.set.has(`${point.x},${point.y - 1}`) ||
        !geometry.set.has(`${point.x},${point.y + 1}`);
      if (isOutline) {
        if (g === 3 && (point.x + point.y) % 2) continue;
        px(ctx, point.x + dx, point.y + dy, solid, 0.55);
      }
      if (ghost.every) {
        const stripe = mod(point.y + frameIndex, ghost.every);
        if (stripe !== 0) continue;
        const v = levelOf(point.color);
        px(ctx, point.x + dx, point.y + dy, RAMP[clamp(5 - g + v - 2, 0, 6)], 0.75);
      }
    }
    // a cold glow behind each after-image
    const centre = { x: geometry.centre.x + dx, y: geometry.centre.y + dy };
    glowPx(ctx, centre.x, centre.y, 12, RAMP[3], 0.1 * (1 - g * 0.25));
  }
}

function drawStreaks(ctx, lines, frameIndex) {
  for (const streak of lines) {
    const { head, tail, length, u } = streak;
    const dirX = (head.x - tail.x) / length;
    const dirY = (head.y - tail.y) / length;
    for (let d = 0; d <= length; d += 1) {
      if (d > length * 0.45 && d % 2) continue;
      const x = head.x - dirX * d;
      const y = head.y - dirY * d;
      const color = d < 2 ? RAMP[6] : d < length * 0.4 ? RAMP[5] : RAMP[3];
      px(ctx, x, y, color, clamp((1 - d / length) * (1 - u) * (streak.front ? 0.7 : 1.1)));
    }
    glowPx(ctx, head.x, head.y, 3, RAMP[4], 0.35 * (1 - u));
  }
}

function drawRim(ctx, rim) {
  for (const point of rim.rim) px(ctx, point.x, point.y, point.color, 0.95);
  // the cool glow streaming off the back of the leading edge
  for (const point of rim.rim) if (rand(point.x, point.y, 5) > 0.75) glowPx(ctx, point.x, point.y, 2, RAMP[4], 0.3);
}

function drawBack(ctx, phase, seed, data) {
  const { seed: _seed, geometry, ghosts, streaks, rim, facing, foot } = data;
  const frameIndex = Math.round(phase * LOOP_FPS) % LOOP_FRAMES;
  drawGhosts(ctx, phase, seed, geometry, ghosts.ghosts);
  drawStreaks(ctx, streaks.lines.filter((line) => !line.front), frameIndex);
  // a cool glow streaming off the back of the runner
  const basis = rim.basis;
  const centre = { x: geometry.centre.x - basis.dir.x * 8, y: geometry.centre.y - basis.dir.y * 8 };
  glowPx(ctx, centre.x, centre.y, 14, RAMP[3], 0.16);
  glowPx(ctx, centre.x + basis.dir.x * 6, centre.y + basis.dir.y * 6, 16, RAMP[3], 0.1);
}

function drawFront(ctx, phase, seed, data) {
  const frameIndex = Math.round(phase * LOOP_FPS) % LOOP_FRAMES;
  drawStreaks(ctx, data.streaks.lines.filter((line) => line.front), frameIndex);
  drawRim(ctx, data.rim);
  // the leading edge catches the wind: a bright rim, flickering
  const basis = data.rim.basis;
  const lead = { x: data.geometry.centre.x + basis.dir.x * 4, y: data.geometry.centre.y + basis.dir.y * 4 };
  glowPx(ctx, lead.x, lead.y, 10, RAMP[4], 0.12 + 0.06 * Math.sin((phase / DURATION) * TAU * 3));
}

/** The heel dust is a world-space ground item: puffs roll away behind the feet, project through the host. */
function drawDust(ctx, project, phase, seed, dust, facing) {
  // a speed smear on the floor behind the runner, so the ground layer always shows the direction
  const feet = dust.feet;
  for (let d = 2; d <= 12; d += 2) {
    const world = { x: feet.x - facing.x * d, y: feet.y - facing.y * d, z: 0.15 };
    const p = projectWorld(project, world);
    px(ctx, p.x, p.y, RAMP[3], 0.28 * (1 - d / 14));
  }
  for (const puff of dust.puffs) {
    const p = projectWorld(project, puff.world);
    if (puff.k <= 0.01) continue;
    groundDisc(ctx, project, { x: puff.world.x, y: puff.world.y }, puff.radius, {
      step: 2,
      z: puff.world.z,
      alphaAt: (u) => puff.k * 0.5 * (1 - u * 0.6),
      colorAt: (u) => (u < 0.5 ? DUST : RAMP[2]),
    });
    glowPx(ctx, p.x, p.y, 3, puff.i % 2 ? RAMP[4] : DUST, puff.k * 0.2);
  }
}

// ---- sample contract -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const feet = anchorOf(options.resolveAnchor, "target", "feet", phase, FALLBACK_FEET);
  const foot = screenOf(feet);
  const snapshot = bodyOf(options, phase);
  const geometry = geometryOf(snapshot, foot);
  const ghosts = ghostsAt(phase, { ...options, seed, facing });
  const streaks = streaksAt(phase, { ...options, seed, facing, foot });
  const rim = rimAt(phase, { ...options, seed, facing, foot });
  const dust = dustAt(phase, { ...options, seed, facing });
  const data = { phase, seed, facing, feet, foot, geometry, ghosts, streaks, rim, dust };
  const groundPoint = { x: feet.x, y: feet.y };
  return [
    {
      id: "haste-dust",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawDust(ctx, project, phase, seed, dust, facing);
      },
    },
    {
      // far side: the after-images and the lines that stream behind the runner
      id: "haste-trail-back",
      layer: "world",
      actor: "target",
      relativeOrder: -1,
      draw(ctx) {
        drawBack(ctx, phase, seed, data);
      },
    },
    {
      // near side: the lines that cut across the body and the leading-edge rim
      id: "haste-lines-front",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx) {
        drawFront(ctx, phase, seed, data);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx haste, MIT) for the horizontal reference canvas. */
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
    ghostStep: GHOST_STEP,
    ghosts: GHOSTS,
    dustLife: DUST_LIFE,
  }),
  phaseTime,
  geometryOf,
  basisOf,
  ghostsAt,
  streaksAt,
  rimAt,
  dustAt,
  screenOf,
});