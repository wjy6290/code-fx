// Sample — pixelfx nature/leaf-storm, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/leaf-storm.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the leaves' tumble is adapted from Sprite Fusion's falling leaves,
// MIT). Beats kept: "leaves tumble up a rising spiral round the character, passing behind and in front, turning
// and flipping, wrapped in bright bands of wind; litter swirls at their feet." 2.4 s loop, target-relative
// (`act.poses`, no `onBody` — the pawn stays visible).
//
// Oblique rebuild:
//   * every leaf rides a world-space spiral around the target: it leaves the floor, climbs in z (the ring radius
//     grows with height, like the upstream `ringR`), sweeps two-ish turns around the character and is flung out at
//     the top. Its ground y = sin(theta) * radius decides the depth side, so leaves (and the wind streaks) on the
//     back half go to `actor: "target", relativeOrder: -1` and vanish behind the sprite, while the front half is
//     drawn with `+1` over it — the C4 sandwich is driven by the geometry, not by a fixed list;
//   * the leaf sprite is a tiny pixel leaf turned by its own spin and foreshortened by its flip (edge-on leaves
//     collapse to a 1 px blade), exactly the upstream tumble; the inside of the turn is brighter, the back layer
//     dimmed;
//   * the wind bands are 1 px streaks on tilted world rings, each with its own 2-3 turns per loop and a bright head,
//     split by the same sin(theta) rule; the floor litter/dust swirl is a ground item under the feet;
//   * the loop phase is quantised on an exact 120 Hz grid before any anchor query, so both the spiral and the wind
//     rotation wrap bit-identically at 2.4 s.

import { TAU, clamp, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { glowPx, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/nature/leaf-storm.js";

export const id = "leaf-storm";
export const name = "落叶风暴";
export const referenceEffectId = "pixelfx:nature/leaf-storm";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 5;
export const description =
  "风环绕目标旋转：一圈圈落叶沿上升的螺旋从脚边卷起、绕身两圈后从头顶甩出，近侧叶子扫到身前、远侧叶子转到身后被身体挡住，叶片边转边翻（侧转时收成 1px 细片）；12 条明亮风带沿倾斜的环绕身流动，脚下落叶尘土打旋。2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.05, label: "脚下落叶起旋" },
  { t: 0.4, label: "第一圈：叶片绕身后" },
  { t: 0.8, label: "叶片扫到身前 / 翻面" },
  { t: 1.3, label: "上升螺旋 / 风带流动" },
  { t: 1.9, label: "叶片从头顶甩出" },
  { t: 2.3, label: "回到循环起点" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const DURATION = 2.4;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS); // 288
const LEAF_COUNT = 28; // the upstream count (its canvas is wider; the leaves are scaled to the oblique pawn)
const WIND_COUNT = 14; // upstream 16 bands
const LITTER_COUNT = 12;
const TOP_Z = 30; // world units: the top of the spiral (about 25 design px)
const RING_BASE = 8; // world radius at the feet
const RING_GROW = 6; // extra radius at the top (the upstream ring widens as it rises)
const TARGET_FEET = Object.freeze({ x: 82, y: -30, z: 0 });
const TARGET_HIT = Object.freeze({ x: 80.9, y: -29.5, z: 13.2 });

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseFrame(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  return Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
}
export const phaseTime = (t) => phaseFrame(t) / LOOP_FPS;

// ---- palettes (upstream pixelfx nature/leaf-storm default ramps, MIT) -----------------------------
const WIND = Object.freeze(["#1a2420", "#2e4038", "#4a6656", "#7a9a84", "#b4d0b8", "#eef8e8"]);
const LEAVES = Object.freeze(["#123818", "#2f7a2a", "#6cb83a", "#c8f070", "#4a2a08", "#a8701c", "#e8b42e", "#fff09a", "#3a1010", "#9a2e1c", "#e0642a", "#ffb070"]);
/** One leaf sprite in local space: [local x, local y, colour index into the leaf group's 4-stop ramp]. */
const LEAF_SPRITE = Object.freeze([
  [2, 0, 3],
  [1, -1, 2],
  [1, 1, 2],
  [0, -1, 1],
  [0, 1, 1],
  [-1, -1, 0],
  [-1, 1, 0],
  [-2, 0, 0],
  [0, 0, 2],
]);
/** The local outline of the leaf's vein (bright when the leaf turns face-on to the light). */
const LEAF_VEIN = Object.freeze([
  [1, 0],
  [0, 0],
  [-1, 0],
]);

/** World ring radius of the spiral at height z (upstream `ringR`). */
export const ringRadiusAt = (z) => RING_BASE + RING_GROW * clamp(z / TOP_Z);

// ---- target anchors ------------------------------------------------------------------------------

export function resolveWorlds(options = {}, t = 0) {
  const resolveAnchor = options.resolveAnchor;
  const clock = phaseTime(t);
  const feet = anchorOf(resolveAnchor, "target", "feet", clock, TARGET_FEET);
  const hit = anchorOf(resolveAnchor, "target", "hit", clock, TARGET_HIT);
  return { clock, feet, hit, center: { x: hit.x, y: hit.y, z: hit.z } };
}

/** The particles' common ground/depth centre: the target's feet, breathing at loop-local time. */
export function centerAt(options = {}, t = 0) {
  const { feet } = resolveWorlds(options, t);
  return { x: feet.x, y: feet.y, z: feet.z ?? 0 };
}

// ---- the leaf spiral -----------------------------------------------------------------------------

/** Every live leaf at time t: age, spiral angle, world point, spin/flip and the depth layer it belongs to. */
export function leavesAt(t, options = {}) {
  const frame = phaseFrame(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const clock = frame / LOOP_FPS;
  const center = centerAt(options, t);
  const out = [];
  for (let i = 0; i < LEAF_COUNT; i += 1) {
    const spawn = (i / LEAF_COUNT) * DURATION;
    const age = (((clock - spawn) % DURATION) + DURATION) % DURATION;
    const life = 1.5 + rand(seed, i, 3) * 0.8; // 1.5..2.3 s < one loop
    if (age > life) continue;
    const k = age / life;
    const turns = randRange(seed, i, 5, 1.4, 2.2);
    const theta = rand(seed, i, 7) * TAU + turns * TAU * k;
    const sin = Math.sin(theta);
    const fling = smooth(0.75, 1, k);
    const z = 1 + (TOP_Z - 1) * Math.pow(k, 0.9) + randRange(seed, i, 9, 0, 2);
    const radius = ringRadiusAt(z) * randRange(seed, i, 11, 0.85, 1.15) + fling * 14;
    out.push({
      i,
      age,
      k,
      turns,
      theta,
      near: sin >= 0, // ground y in front of the target => drawn after the sprite
      z,
      radius,
      world: { x: center.x + Math.cos(theta) * radius, y: center.y + sin * radius, z },
      spin: randRange(seed, i, 13, -9, 9) * age + theta,
      flip: age * randRange(seed, i, 15, 5, 11) + rand(seed, i, 17) * TAU,
      alpha: Math.min(1, k * 7) * (1 - smooth(0.85, 1, k)),
      group: Math.floor(rand(seed, i, 19) * 3) * 4, // 0 / 4 / 8 into the leaf palette
    });
  }
  return out;
}

function leafColor(group, index, near) {
  const ramp = near ? [LEAVES[group], LEAVES[group + 1], LEAVES[group + 2], LEAVES[group + 3]] : [LEAVES[group], LEAVES[group], LEAVES[group + 1], LEAVES[group + 2]];
  return ramp[index];
}

function drawLeaf(ctx, project, leaf) {
  const p = project(leaf.world);
  const cosFlip = Math.cos(leaf.flip);
  const scaleX = Math.max(0.12, Math.abs(cosFlip)); // edge-on leaves collapse to a 1 px blade
  const cosSpin = Math.cos(leaf.spin);
  const sinSpin = Math.sin(leaf.spin);
  for (const [lx, ly, colorIndex] of LEAF_SPRITE) {
    const rx = lx * scaleX * cosSpin - ly * sinSpin;
    const ry = lx * scaleX * sinSpin + ly * cosSpin;
    px(ctx, p.x + rx, p.y + ry, leafColor(leaf.group, colorIndex, leaf.near), leaf.alpha);
  }
  // a glint as it turns face on to the light (upstream)
  if (leaf.near && Math.abs(cosFlip) > 0.97) {
    for (const [lx, ly] of LEAF_VEIN) px(ctx, p.x + lx, p.y + ly, "#ffffff", leaf.alpha);
    glowPx(ctx, p.x, p.y, 5, LEAVES[leaf.group + 3], 0.35 * leaf.alpha);
  } else if (!leaf.near && Math.abs(cosFlip) > 0.97) {
    px(ctx, p.x, p.y, LEAVES[leaf.group + 2], leaf.alpha * 0.8);
  }
}

// ---- the wind bands ------------------------------------------------------------------------------

/** Every wind streak dot at time t: which band, how far behind its head, world point and layer. */
export function windDotsAt(t, options = {}) {
  const frame = phaseFrame(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const phase = frame / LOOP_FRAMES;
  const center = centerAt(options, t);
  const out = [];
  for (let j = 0; j < WIND_COUNT; j += 1) {
    const height = randRange(seed, j, 40, 3, TOP_Z - 4);
    const radius = ringRadiusAt(height) * randRange(seed, j, 50, 0.9, 1.25);
    const turns = 2 + Math.floor(rand(seed, j + 60) * 2); // 2..3 turns per loop
    const span = randRange(seed, j, 70, 1.1, 2.4);
    const head = rand(seed, j + 80) * TAU + TAU * turns * phase;
    const rise = randRange(seed, j, 90, -0.18, 0.18);
    const step = Math.max(0.16, 0.45 / radius);
    for (let s = 0; s <= span + 1e-9; s += step) {
      const theta = head - s;
      const sin = Math.sin(theta);
      const k = s / span;
      out.push({
        j,
        s,
        k,
        near: sin >= 0,
        headDot: s === 0,
        world: { x: center.x + Math.cos(theta) * radius, y: center.y + sin * radius, z: height + (theta - head) * rise * 4 },
      });
    }
  }
  return out;
}

/** Band metadata (rotation, radius, turns) for the acceptance suite. */
export function windBandsAt(t, options = {}) {
  const frame = phaseFrame(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const phase = frame / LOOP_FRAMES;
  const bands = [];
  for (let j = 0; j < WIND_COUNT; j += 1) {
    bands.push({
      j,
      height: randRange(seed, j, 40, 3, TOP_Z - 4),
      radius: ringRadiusAt(randRange(seed, j, 40, 3, TOP_Z - 4)) * randRange(seed, j, 50, 0.9, 1.25),
      turns: 2 + Math.floor(rand(seed, j + 60) * 2),
      head: rand(seed, j + 80) * TAU + TAU * (2 + Math.floor(rand(seed, j + 60) * 2)) * phase,
    });
  }
  return bands;
}

function drawWind(ctx, project, dots, near) {
  for (const dot of dots) {
    if (dot.near !== near) continue;
    const p = project(dot.world);
    let color;
    if (near) color = dot.k < 0.06 ? "#ffffff" : dot.k < 0.15 ? WIND[5] : dot.k < 0.4 ? WIND[4] : WIND[3];
    else color = dot.k < 0.3 ? WIND[3] : WIND[2];
    const alpha = near ? Math.min(1, 1.6 * (1 - dot.k)) : Math.min(1, 1.2 * (1 - dot.k)) * 0.7;
    px(ctx, p.x, p.y, color, alpha);
    if (near && dot.headDot) glowPx(ctx, p.x, p.y, 5, WIND[4], 0.25);
  }
}

// ---- the floor litter / dust swirl ---------------------------------------------------------------

/** Dust and litter states at the feet (ground layer). */
export function litterAt(t, options = {}) {
  const frame = phaseFrame(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const clock = frame / LOOP_FPS;
  const phase = clock / DURATION;
  const center = centerAt(options, t);
  const out = [];
  for (let i = 0; i < LITTER_COUNT; i += 1) {
    const spawn = (i / LITTER_COUNT) * DURATION;
    const age = (((clock - spawn) % DURATION) + DURATION) % DURATION;
    const life = 0.6 + rand(seed, i, 3) * 0.5;
    if (age > life) continue;
    const k = age / life;
    const theta = rand(seed, i, 5) * TAU + randRange(seed, i, 7, 6, 9) * age;
    const radius = randRange(seed, i, 9, 10, 22) + k * 8;
    out.push({
      i,
      k,
      alpha: (1 - k) * Math.min(1, k * 6) * 0.3,
      world: { x: center.x + Math.cos(theta) * radius, y: center.y + Math.sin(theta) * radius * 0.85, z: 0.4 },
    });
  }
  // fast floor streaks on the ground plane
  for (let j = 0; j < 6; j += 1) {
    const radius = randRange(seed, j, 30, 12, 24);
    const head = rand(seed, j + 40) * TAU + TAU * 3 * phase;
    const span = randRange(seed, j, 50, 0.5, 1);
    const step = Math.max(0.12, 0.6 / radius);
    for (let s = 0; s < span; s += step) {
      const theta = head - s;
      out.push({
        i: -1 - j,
        k: s / span,
        alpha: 1 - s / span,
        world: { x: center.x + Math.cos(theta) * radius, y: center.y + Math.sin(theta) * radius, z: 0.2 },
        streak: true,
      });
    }
  }
  return out;
}

function drawLitter(ctx, project, litter, seed) {
  for (const item of litter) {
    const p = project(item.world);
    if (item.streak) {
      px(ctx, p.x, p.y, item.k < 0.4 ? WIND[3] : WIND[2], item.alpha);
    } else {
      const s = randRange(seed, Math.abs(item.i), 60, 0.6, 1.4) * (0.6 + item.k);
      glowPx(ctx, p.x, p.y, s * 1.6, WIND[2], item.alpha * 0.8);
      px(ctx, p.x, p.y, item.k < 0.5 ? WIND[3] : WIND[2], item.alpha);
    }
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const clock = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet, hit } = resolveWorlds(options, t);
  const leaves = leavesAt(t, options);
  const wind = windDotsAt(t, options);
  const litter = litterAt(t, options);
  const groundPoint = { x: feet.x, y: feet.y };

  return [
    {
      // the litter / dust swirl hugs the floor under the target
      id: "leaf-storm-litter",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawLitter(ctx, project, litter, seed);
      },
    },
    {
      // far half of the storm: drawn before the target, so the body really occludes it
      id: "leaf-storm-back",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: -1,
      draw(ctx, project) {
        const core = project(hit);
        glowPx(ctx, core.x, core.y, 18, WIND[3], 0.08);
        for (const leaf of leaves) {
          if (leaf.near) continue;
          drawLeaf(ctx, project, leaf);
        }
        drawWind(ctx, project, wind, false);
      },
    },
    {
      // near half: drawn after the target, sweeping over the sprite
      id: "leaf-storm-front",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        for (const leaf of leaves) {
          if (!leaf.near) continue;
          drawLeaf(ctx, project, leaf);
        }
        drawWind(ctx, project, wind, true);
        const core = project(hit);
        sparkle(ctx, core.x, core.y - 4, 1, WIND[5], WIND[4], 0.18);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx nature/leaf-storm, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ duration: DURATION, loopFps: LOOP_FPS, loopFrames: LOOP_FRAMES, leaves: LEAF_COUNT, windBands: WIND_COUNT, topZ: TOP_Z, ringBase: RING_BASE, ringGrow: RING_GROW }),
  phaseFrame,
  phaseTime,
  ringRadiusAt,
  resolveWorlds,
  centerAt,
  leavesAt,
  windDotsAt,
  windBandsAt,
  litterAt,
  /** The horizontal on-screen width factor of a leaf's tumble (1 = face on, ~0 = edge on). */
  leafWidthFactor(leaf) {
    return Math.max(0.12, Math.abs(Math.cos(leaf.flip)));
  },
});