// Sample — pixelfx fire/meteor, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/fire/meteor.js` at 5294518c (vendored byte-identically, MIT; see
// ../vendor/pixelfx/PROVENANCE.md; its impact particle recipe is adapted from Sprite Fusion's MIT explosion).
// Beats kept exactly: one burning rock streaks in from the upper left of the frame and the impact lands at 0.62 s.
// Upstream runs 5.0 s; the crater/ember cooling tail is compressed into the remaining 2.78 s (duration 3.4 s)
// without touching the impact beat.
//
// This is *not* moves/meteor-call (long chant + magic circle + falling meteor): this sample is only the fall and
// the strike. Oblique rebuild:
//   * the strike is captured once at the fixed upstream hit time:
//       impact = resolveAnchor("target", "hit", 0.62)   (the point the rock is aimed at)
//       feet   = resolveAnchor("target", "feet", 0.62)  (crater / cracks / scorch centre)
//     and the fall starts at impact + a world offset that reads as `upper left` on the fixed oblique camera
//     (world -x, -y) and z += 100 world units; the whole fall is an exact world lerp with the upstream acceleration
//     blend, so any frame (including a jump straight to 2.5 s) rebuilds the same descent and the same crater;
//   * the comet body is an oriented sprite rotated to the *projected* fall direction with a hot leading face and a
//     fire tail shed at fixed times (the tail puffs stay where they were shed); the floor picks up its warm light;
//   * the impact is a full 3D hit: white flash + star flare, a fireball thrown up, a smoke column, sparks, embers,
//     rocks (real gravity + one floor bounce) and burning brands that land and keep burning, a ground shock band,
//     radial cracks and a cooling crater whose scorch stays at the target's feet anchor until the last frame;
//   * the debris fan, the cracks and the dust are authored along the caster's facing, so the eight ground facings
//     produce visibly different craters while the incoming meteor stays anchored to the target area.

import { TAU, clamp, ease, fitPalette, lerp, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, shade, smooth } from "../lib/math.mjs";
import {
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  orientedSprite,
  projectWorld,
  px,
  sparkle,
  style,
  worldLine,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/fire/meteor.js";

export const id = "meteor";
export const name = "火流星";
export const referenceEffectId = "pixelfx:fire/meteor";
export const duration = 3.4;
export const loop = false;
export const defaultSeed = 9;
export const description =
  "保留上游 0.62s 命中节拍：燃烧陨石从画面左上方高 z（约 100 世界单位）拖火尾砸向 target.hit，白闪 + 火球 + " +
  "石块/燃烧木片（重力弹跳）+ 陨坑冷却与地面裂纹（ground 层，groundPoint=target.feet@0.62）；压缩尾段（上游 5.0s → 3.4s，节拍不变）。";

export const keyframes = Object.freeze([
  { t: 0.15, label: "流星进入画面（左上高点）" },
  { t: 0.38, label: "加速坠落 / 拖火尾" },
  { t: 0.62, label: "命中（取受击点）" },
  { t: 0.8, label: "火球 / 石块抛出" },
  { t: 1.4, label: "碎片落地弹跳" },
  { t: 2.2, label: "陨坑冷却" },
  { t: 3.1, label: "余烬 / 焦痕" },
]);

// ---- timeline (seconds) -------------------------------------------------------------------------
const DURATION = 3.4;
const HIT = 0.62; // upstream impact beat
const END = DURATION;
const FALL_Z = 100; // world-z of the launch point above the impact point (~110 above the floor)
const START_OFFSET = Object.freeze({ x: -86, y: -34 }); // reads as "upper left" on the fixed oblique camera
const TRAIL_STEP = 0.018; // fixed emission interval: the shed fire never moves
const TRAIL_LIFE = 0.5;
const CRATER_COOL = 2.6; // seconds for the crater to cool from white-hot to soot

// ---- palettes (the upstream defaults, resampled) -------------------------------------------------
const FIRE = fitPalette(
  Array.isArray(original.meta.options?.palette)
    ? original.meta.options.palette
    : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"],
  9,
);
const ROCK = fitPalette(Array.isArray(original.meta.options?.rock) ? original.meta.options.rock : ["#120e16", "#2a2230", "#463a4a", "#6a5a66"], 4);
const STONE_BASE = original.meta.options?.stone ?? "#4a3f69";
const STONE = Object.freeze({
  light: mixHex(shade(STONE_BASE, 1.35), "#ffffff", 0.08),
  body: STONE_BASE,
  shade: shade(STONE_BASE, 0.64),
  dust: mixHex(shade(STONE_BASE, 1.2), "#968c96", 0.3),
});
const SOOT = "#0d0a12";
const SOOT2 = "#17121d";
const SMOKE = fitPalette(["#26222e", "#3b3644", "#544e5e", "#6f6979", "#8c8596"], 5);

const facingAngle = (f) => Math.atan2(f.y, f.x);

// ---- anchors (captured at the fixed impact time) -------------------------------------------------

const fallbackHit = (facing) => ({ x: facing.x * 120, y: facing.y * 120, z: 12 });
const fallbackFeet = (facing) => ({ x: facing.x * 120, y: facing.y * 120, z: 0 });

/**
 * The strike's committed geometry: the impact point and the target's feet (both queried at the fixed 0.62 s hit
 * time) plus the meteor's start point, which is `upper left` of the impact on the fixed oblique camera and 100
 * world units higher.
 */
export function impactAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  const impact = anchorOf(resolveAnchor, "target", "hit", HIT, fallbackHit(f));
  const feet = anchorOf(resolveAnchor, "target", "feet", HIT, fallbackFeet(f));
  const start = { x: impact.x + START_OFFSET.x, y: impact.y + START_OFFSET.y, z: impact.z + FALL_Z };
  return { impact, feet, start };
}

/** Upstream `pos()` blend: mostly linear with a 35% inQuad acceleration — the rock speeds up as it falls. */
export function fallProgress(t) {
  const p = clamp(Number.isFinite(t) ? t / HIT : 0, 0, 1);
  return p * 0.65 + p * p * 0.35;
}

/** World position of the falling rock at t (an exact lerp start -> impact; t = HIT is exactly the impact point). */
export function fallAt(anchors, t) {
  const u = fallProgress(t);
  return {
    u,
    world: {
      x: lerp(anchors.start.x, anchors.impact.x, u),
      y: lerp(anchors.start.y, anchors.impact.y, u),
      z: lerp(anchors.start.z, anchors.impact.z, u),
    },
  };
}

/** Screen-space heading of the fall (projected direction), used to rotate the meteor sprite. */
export function screenHeading(project, anchors, t) {
  const p0 = projectWorld(project, fallAt(anchors, t).world);
  const p1 = projectWorld(project, fallAt(anchors, Math.min(HIT, t + 0.02)).world);
  if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1e-6) return Math.PI / 2;
  return Math.atan2(p1.y - p0.y, p1.x - p0.x);
}

// ---- the comet's fire tail: emitted at fixed times, frozen in world space -------------------------

/** The fire puffs shed by the descending rock up to t: each `world` only depends on its own emission time. */
export function trailAt(t, anchors, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const until = Math.min(Math.max(Number.isFinite(t) ? t : 0, 0), HIT);
  const out = [];
  for (let i = 0; i * TRAIL_STEP <= until + 1e-9; i += 1) {
    const te = i * TRAIL_STEP;
    const fall = fallAt(anchors, te);
    out.push({
      i,
      te,
      world: {
        x: fall.world.x + randRange(S, i, 1, -1.4, 1.4),
        y: fall.world.y + randRange(S, i, 2, -1.0, 1.0),
        z: Math.max(0.4, fall.world.z + randRange(S, i, 3, -1.2, 1.2)),
      },
    });
  }
  return out;
}

// ---- stage / telemetry ---------------------------------------------------------------------------

export function stageAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, END);
  if (time < HIT) return "fall";
  if (time < HIT + 0.1) return "impact";
  if (time < HIT + 1.2) return "fireball";
  return "cooling";
}

/** Crater cooling state at t: the glowing radius shrinks/heat fades; `fade` keeps it visible until the last frame. */
export function craterState(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, END);
  const age = time - HIT;
  if (age < 0) return { radius: 0, heat: 0, fade: 0 };
  return {
    radius: 30 * Math.min(1, age / 0.12),
    heat: clamp(1 - age / CRATER_COOL),
    fade: 1 - smooth(END - 0.55, END + 0.25, time),
    age,
  };
}

/** The radial floor cracks: they are authored around the chosen facing (so the eight directions differ visibly). */
export function cracksOf(facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const fa = facingAngle(f);
  return Array.from({ length: 9 }, (_, i) => {
    const bend = randRange(S, i, 201, -0.22, 0.22);
    return {
      i,
      angle: fa + (i / 9) * TAU + randRange(S, i, 202, -0.16, 0.16),
      length: randRange(S, i, 203, 14, 34),
      bend,
      width: rand(S, i, 204) > 0.7 ? 2 : 1,
    };
  });
}

/** Pure telemetry: committed anchors + comet / crater state at t. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, END);
  const anchors = impactAnchors(resolveAnchor, facing);
  return {
    t: time,
    stage: stageAt(time),
    anchors,
    fall: time < HIT ? fallAt(anchors, time) : null,
    trail: trailAt(time, anchors, seed),
    crater: craterState(time),
    scorchGroundPoint: time >= HIT ? anchors.feet : null,
    cracks: time >= HIT ? cracksOf(facing, seed) : [],
  };
}

// ---- closed-form debris (real gravity, one bounce, then z = 0 forever) ---------------------------

/** A world-space ballistic body with a real height z(t) and exactly one floor bounce. */
export function ballistic({ spawnT, x0, y0, vx, vy, vz, z0 = 0, g = 340, bounce = 0 }) {
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * g * Math.max(0, z0))) / g;
  const vz2 = bounce > 0 ? bounce * (vz - g * tg1) * -1 : 0;
  const tg2 = bounce > 0 ? (2 * vz2) / g : 0;
  const landT = spawnT + tg1 + tg2;
  const p1 = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: p1.x + vx * tg2, y: p1.y + vy * tg2 };
  return {
    spawnT,
    x0,
    y0,
    z0,
    vx,
    vy,
    vz,
    g,
    tg1,
    tg2,
    landT,
    firstTouchT: spawnT + tg1,
    peakZ: z0 + (vz * vz) / (2 * g),
    rest,
    zAt(t) {
      const age = t - spawnT;
      if (age <= 0) return z0;
      if (age <= tg1) return Math.max(0, z0 + vz * age - 0.5 * g * age * age);
      if (age <= tg1 + tg2) {
        const a = age - tg1;
        return Math.max(0, vz2 * a - 0.5 * g * a * a);
      }
      return 0;
    },
    groundAt(t) {
      const age = t - spawnT;
      if (age <= 0) return { x: x0, y: y0 };
      if (age <= tg1) return { x: x0 + vx * age, y: y0 + vy * age };
      if (age <= tg1 + tg2) {
        const a = age - tg1;
        return { x: p1.x + vx * a, y: p1.y + vy * a };
      }
      return { ...rest };
    },
  };
}

/** Rocks thrown out of the crater: a forward fan (along the caster's facing), real gravity and a bounce. */
export function rocksFor(anchors, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const fa = facingAngle(f);
  return Array.from({ length: 20 }, (_, i) => {
    const big = i < 8;
    const a = fa + randRange(S, i, 61, -1.5, 1.5);
    const speed = randRange(S, i, 62, 14, 55);
    return {
      i,
      big,
      size: big ? 3 : 2,
      color: rand(S, i, 63) > 0.5 ? STONE.light : STONE.body,
      heat: rand(S, i, 64) > 0.6 ? randRange(S, i, 65, 0.4, 1) : 0,
      ...ballistic({
        spawnT: HIT + randRange(S, i, 66, 0, 0.03),
        x0: anchors.impact.x + Math.cos(a) * randRange(S, i, 67, 1, 5),
        y0: anchors.impact.y + Math.sin(a) * randRange(S, i, 67, 1, 5),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        vz: big ? randRange(S, i, 68, 140, 200) : randRange(S, i, 69, 170, 260),
        z0: randRange(S, i, 70, 1, 3),
        bounce: big ? 0.3 : 0.16,
        g: 340,
      }),
    };
  });
}

/** Rocks from the public debug view (resolves the fixed-time anchors itself). */
export function rocksOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  return rocksFor(impactAnchors(resolveAnchor, facing), facing, seed);
}

/** Burning wooden brands: thrown out, they land and keep burning until the cooling tail. */
export function brandsFor(anchors, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const fa = facingAngle(f);
  return Array.from({ length: 8 }, (_, i) => {
    const a = fa + randRange(S, i, 81, -1.8, 1.8);
    return {
      i,
      size: 1 + (i % 2),
      ...ballistic({
        spawnT: HIT + randRange(S, i, 82, 0, 0.02),
        x0: anchors.impact.x + Math.cos(a) * randRange(S, i, 83, 1, 4),
        y0: anchors.impact.y + Math.sin(a) * randRange(S, i, 83, 1, 4),
        vx: Math.cos(a) * randRange(S, i, 84, 24, 56),
        vy: Math.sin(a) * randRange(S, i, 84, 24, 56),
        vz: randRange(S, i, 85, 110, 180),
        z0: randRange(S, i, 86, 1, 3),
        bounce: 0.22,
        g: 340,
      }),
    };
  });
}

/** Brands from the public debug view (resolves the fixed-time anchors itself). */
export function brandsOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  return brandsFor(impactAnchors(resolveAnchor, facing), facing, seed);
}

/** Hot grit / glass beads spat out of the crater (small, biased along the facing fan). */
export function gritFor(anchors, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const fa = facingAngle(f);
  return Array.from({ length: 36 }, (_, i) => {
    const a = fa + randRange(S, i, 91, -1.9, 1.9);
    const speed = randRange(S, i, 92, 20, 70);
    return {
      i,
      color: rand(S, i, 93) > 0.55 ? STONE.dust : STONE.light,
      ...ballistic({
        spawnT: HIT + randRange(S, i, 94, 0, 0.05),
        x0: anchors.impact.x + Math.cos(a) * randRange(S, i, 95, 1, 6),
        y0: anchors.impact.y + Math.sin(a) * randRange(S, i, 95, 1, 6),
        vx: Math.cos(a) * speed + f.x * 4,
        vy: Math.sin(a) * speed + f.y * 4,
        vz: randRange(S, i, 96, 80, 180),
        z0: randRange(S, i, 97, 1, 3),
        g: 340,
      }),
    };
  });
}

/** Grit from the public debug view (resolves the fixed-time anchors itself). */
export function gritOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  return gritFor(impactAnchors(resolveAnchor, facing), facing, seed);
}

// ---- drawing: the descending comet ---------------------------------------------------------------

const METEOR_R0 = 6.5;

/** The lumpy rock: white-hot on its leading face, glowing cracks over a dark back (upstream `meteor`). */
function meteorPixels(cool, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const R0 = Math.round(METEOR_R0 * (1 - 0.15 * clamp(cool)));
  const pixels = [];
  for (let dy = -R0 - 2; dy <= R0 + 2; dy += 1) {
    for (let dx = -R0 - 2; dx <= R0 + 2; dx += 1) {
      const d = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx);
      const rr = R0 * (1 + 0.16 * Math.sin(a * 2.2 + 3) + 0.1 * Math.sin(a * 5 + 1));
      if (d > rr + 1) continue;
      if (d > rr) {
        pixels.push([dx, dy, ROCK[0], 1]);
        continue;
      }
      const face = dx / Math.max(1, d);
      const heat = (1 - cool) * (face * 0.6 + 0.5 - (d / rr) * 0.25);
      if (heat > 0.62) {
        pixels.push([dx, dy, heat > 0.85 ? FIRE[8] : heat > 0.74 ? FIRE[7] : FIRE[6], 1]);
      } else if (heat > 0.42) {
        pixels.push([dx, dy, FIRE[4], 1]);
      } else {
        const h = rand(S, Math.round(dx), Math.round(dy) + 50);
        if (h < 0.22 * (1 - cool * 0.7)) pixels.push([dx, dy, (1 - cool) > 0.5 ? FIRE[4] : FIRE[6], 0.9]);
        else pixels.push([dx, dy, dx * -0.6 + dy * -0.8 > 0 ? ROCK[2] : d / rr > 0.6 ? ROCK[0] : ROCK[1], 1]);
      }
    }
  }
  return pixels;
}

function drawComet(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fall = fallAt(anchors, t);
  const p = projectWorld(project, fall.world);
  const angle = screenHeading(project, anchors, t);
  const cx = Math.cos(angle);
  const cy = Math.sin(angle);
  // the tail puffs shed at fixed times: they stay where they were shed and cool with age
  for (const point of trailAt(t, anchors, S)) {
    const age = t - point.te;
    if (age > TRAIL_LIFE) continue;
    const q = projectWorld(project, point.world);
    const fade = 1 - age / TRAIL_LIFE;
    if (age < 0.12) {
      disc(ctx, q.x, q.y, 2 + 3.5 * (age / 0.12), age < 0.05 ? FIRE[7] : FIRE[5], fade * 0.9);
      if (rand(S, point.i, 11) > 0.45) px(ctx, q.x, q.y, FIRE[8], fade);
    } else {
      disc(ctx, q.x, q.y, 2.5 + 4 * (age / TRAIL_LIFE), age < 0.26 ? "#4a3f4a" : "#2a2430", fade * 0.55);
      if (rand(S, point.i, 12) > 0.55) px(ctx, q.x - 1, q.y - 1, "#544e5e", fade * 0.4);
    }
  }
  // the streaks of flame streaming back off the rock
  for (let layer = 0; layer < 4; layer += 1) {
    const spread = layer === 0 ? 0 : (layer - 1.5) * 2.2;
    const len = (20 + layer * 7) * (0.85 + 0.3 * rand(S, Math.floor(t * 30), layer + 21));
    for (let d = 4; d <= len; d += 1) {
      const u = d / len;
      const x = p.x - cx * d - cy * spread * u;
      const y = p.y - cy * d + cx * spread * u;
      const color = u < 0.22 ? FIRE[8] : u < 0.45 ? FIRE[7] : u < 0.7 ? FIRE[5] : FIRE[3];
      px(ctx, x, y, color, (1 - u * 0.65) * (layer === 0 ? 1 : 0.6));
    }
  }
  glowPx(ctx, p.x, p.y, 22, FIRE[4], 0.5);
  glowPx(ctx, p.x, p.y, 9, FIRE[7], 0.5);
  orientedSprite(ctx, p.x, p.y, angle, meteorPixels(0, seed), 1);
  sparkle(ctx, p.x + cx * 3, p.y + cy * 3, 2, FIRE[8], FIRE[6], 0.7);
  // hot sparks spat off the leading face
  for (let i = 0; i < 6; i += 1) {
    const key = i;
    const life = randRange(S, key, 31, 0.12, 0.3);
    const age = rand(S, key, 32) * life;
    const a = angle + randRange(S, key, 33, -0.5, 0.5);
    const sp = randRange(S, key, 34, 40, 150);
    const d = sp * age;
    px(ctx, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, FIRE[6], 1 - age / life);
  }
}

function drawFallLight(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fall = fallAt(anchors, t);
  const k = clamp(t / HIT);
  const ground = { x: fall.world.x, y: fall.world.y };
  // the floor lights up under the incoming rock
  groundDisc(ctx, project, anchors.impact, 30 + 40 * k, {
    step: 3,
    alphaAt: (d) => 0.5 * k * k * (1 - d) * (0.7 + 0.3 * Math.sin(t * 20)),
    colorAt: () => FIRE[2],
  });
  const shrink = clamp(1 - Math.max(0, fall.world.z) / 160, 0.3, 1);
  groundDisc(ctx, project, ground, 3 + 6 * shrink, {
    step: 1,
    alphaAt: (d) => (0.3 + 0.2 * shrink) * (1 - d * 0.6),
    colorAt: () => "#0b0a10",
  });
  groundDisc(ctx, project, ground, 8 + 6 * shrink, {
    step: 2,
    alphaAt: (d) => 0.12 * k * (1 - d),
    colorAt: () => FIRE[2],
  });
  for (let i = 0; i < 3; i += 1) {
    if (rand(S, Math.floor(t * 30), i + 41) > 0.5) continue;
    const a = rand(S, i, 42) * TAU;
    const d = 3 + rand(S, i, 43) * 4;
    const q = projectWorld(project, { x: ground.x + Math.cos(a) * d, y: ground.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, "#4a3f4a", 0.4);
  }
}

// ---- drawing: impact -----------------------------------------------------------------------------

function drawImpactFlash(ctx, project, t, anchors) {
  const age = t - HIT;
  if (age < 0 || age > 0.3) return;
  const p = projectWorld(project, anchors.impact);
  // the hero frame: a white-hot core and a burst of rays (upstream flash + flare)
  const f = age / 0.08;
  if (f < 1) {
    disc(ctx, p.x, p.y, 12 * (1 - f * 0.3) + 2, FIRE[3], 0.55);
    disc(ctx, p.x, p.y, 11 * (1 - f * 0.3), f < 0.5 ? "#ffffff" : FIRE[7], 1);
    disc(ctx, p.x, p.y, 7 * (1 - f * 0.3), "#ffffff", 1);
    glowPx(ctx, p.x, p.y, 30, FIRE[4], 0.55);
  }
  const fr = age / 0.24;
  if (fr < 1) {
    const L = 44 * Math.pow(1 - fr, 1.4);
    const rays = 12;
    for (let i = 0; i < rays; i += 1) {
      const a = (i / rays) * TAU + 0.2;
      const len = L * (0.6 + 0.4 * (i % 3 === 0 ? 1 : 0.5));
      for (let d = 3; d <= len; d += 1) {
        const u = d / len;
        const color = u < 0.3 ? "#ffffff" : u < 0.6 ? FIRE[7] : u < 0.85 ? FIRE[5] : FIRE[2];
        px(ctx, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, color, (1 - fr) * (1 - u * 0.4));
      }
    }
    sparkle(ctx, p.x, p.y, Math.round(6 * (1 - fr)) + 1, "#ffffff", FIRE[7], 1 - fr);
  }
}

function drawFireball(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0 || age > 1.9) return;
  const c = anchors.impact;
  const p = projectWorld(project, c);
  // the initial ring of fire rolling out of the crater
  const q = age / 0.34;
  if (q < 1) {
    const r = 8 + 28 * ease.outCubic(q);
    ellipseRing(ctx, p.x, p.y, r, r * 0.72, q < 0.3 ? FIRE[8] : FIRE[5], 1 - q);
    ellipseRing(ctx, p.x, p.y, r * 0.78, r * 0.56, FIRE[3], (1 - q) * 0.8);
  }
  // the fireball: 34 puffs thrown up and forward out of the crater, cooling into smoke
  for (let i = 0; i < 34; i += 1) {
    const life = randRange(S, i, 61, 0.45, 1.1);
    if (age > life) continue;
    const a = rand(S, i, 62) * TAU;
    const speed = randRange(S, i, 63, 24, 165);
    const up = randRange(S, i, 64, 20, 130);
    const u = age / life;
    const wp = {
      x: c.x + Math.cos(a) * speed * age,
      y: c.y + Math.sin(a) * speed * age * 0.8,
      z: Math.max(0.4, c.z + up * age - 0.5 * 150 * age * age),
    };
    const wq = projectWorld(project, wp);
    const color = u < 0.25 ? FIRE[8] : u < 0.5 ? FIRE[6] : u < 0.75 ? FIRE[3] : FIRE[1];
    px(ctx, wq.x, wq.y, color, 1 - u * 0.7);
    if (u < 0.35) glowPx(ctx, wq.x, wq.y, 5, FIRE[4], 0.18 * (1 - u));
  }
  // nine high fire puffs shooting almost straight up (the upstream column)
  for (let i = 0; i < 9; i += 1) {
    const life = randRange(S, i, 71, 0.7, 1.2);
    if (age > life) continue;
    const u = age / life;
    const wp = {
      x: c.x + randRange(S, i, 72, -8, 8),
      y: c.y + randRange(S, i, 73, -6, 6),
      z: Math.max(0.4, c.z - 4 + randRange(S, i, 74, 120, 210) * age - 0.5 * 260 * age * age),
    };
    const wq = projectWorld(project, wp);
    disc(ctx, wq.x, wq.y, 1.5 + 2.5 * (1 - u), u < 0.4 ? "#ffffff" : u < 0.7 ? FIRE[6] : FIRE[4], (1 - u) * 0.9);
  }
  // 90 sparks (upstream) thinned to 40 for the oblique stage: fast, gravity, camera-plane
  for (let i = 0; i < 40; i += 1) {
    const life = randRange(S, i, 81, 0.18, 0.6);
    if (age > life) continue;
    const a = rand(S, i, 82) * TAU;
    const sp = randRange(S, i, 83, 70, 240);
    const up = randRange(S, i, 84, 0, 90);
    const u = age / life;
    px(ctx, p.x + Math.cos(a) * sp * age, p.y + Math.sin(a) * sp * age * 0.72 - up * age + 260 * age * age, u < 0.4 ? FIRE[8] : u < 0.7 ? FIRE[6] : FIRE[3], 1 - u * u);
  }
  // embers (36 upstream) thinned to 22
  for (let i = 0; i < 22; i += 1) {
    const life = randRange(S, i, 91, 0.8, 2.2);
    if (age > life) continue;
    const a = rand(S, i, 92) * TAU;
    const sp = randRange(S, i, 93, 10, 60);
    const u = age / life;
    const wp = {
      x: c.x + Math.cos(a) * sp * age,
      y: c.y + Math.sin(a) * sp * age * 0.8,
      z: Math.max(0.4, c.z + randRange(S, i, 94, 30, 90) * age - 0.5 * 180 * age * age),
    };
    const wq = projectWorld(project, wp);
    px(ctx, wq.x, wq.y, u < 0.5 ? FIRE[5] : FIRE[2], 1 - u);
  }
}

function drawSmokeColumn(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0) return;
  const c = anchors.impact;
  for (let i = 0; i < 18; i += 1) {
    const t0 = 0.02 + rand(S, i, 101) * 0.18;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(S, i, 102, 1.4, 2.4);
    if (a > life) continue;
    const u = a / life;
    const wp = {
      x: c.x + randRange(S, i, 103, -7, 7) + Math.sin(a * 1.6 + i) * 2.2,
      y: c.y + randRange(S, i, 104, -5, 5),
      z: Math.max(0.4, c.z + randRange(S, i, 105, 18, 40) * a),
    };
    const wq = projectWorld(project, wp);
    const color = u < 0.3 ? SMOKE[3] : u < 0.65 ? SMOKE[2] : SMOKE[1];
    disc(ctx, wq.x, wq.y, 1.5 + 3.6 * u, color, (1 - u) * 0.55);
    if (rand(S, i, Math.floor(a * 30) + 106) > 0.62) px(ctx, wq.x - 1, wq.y - 1, SMOKE[4], (1 - u) * 0.35);
  }
  // dust rolling out along the floor
  for (let i = 0; i < 12; i += 1) {
    const t0 = 0.02 + rand(S, i, 111) * 0.14;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(S, i, 112, 0.9, 1.6);
    if (a > life) continue;
    const u = a / life;
    const ang = rand(S, i, 113) * TAU;
    const r = 4 + randRange(S, i, 114, 6, 32) * ease.outCubic(clamp(a / (life * 0.8)));
    const wp = { x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r, z: 1.2 + rand(S, i, 115) * 2.2 };
    const wq = projectWorld(project, wp);
    disc(ctx, wq.x, wq.y, 2 + a * 3.2, STONE.dust, u < 0.2 ? 0.5 : (1 - u) * 0.4);
  }
}

function drawGroundShock(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0 || age > 0.5) return;
  const u = clamp(age / 0.5);
  const r = 6 + 68 * ease.outCubic(u);
  groundRing(ctx, project, anchors.feet, { radius: r, color: FIRE[5], alpha: (1 - u) * 0.85, thickness: 2 });
  groundRing(ctx, project, anchors.feet, { radius: r * 0.8, color: STONE.light, alpha: (1 - u) * 0.4 });
  // the horizontal light band across the floor (upstream `band`)
  const len = 58 * ease.outCubic(clamp(age / 0.32));
  if (age < 0.32) {
    for (let off = -2; off <= 2; off += 1) {
      worldLine(
        ctx,
        project,
        { x: anchors.feet.x - len, y: anchors.feet.y, z: 0.4 + Math.abs(off) * 0.9 },
        { x: anchors.feet.x + len, y: anchors.feet.y, z: 0.4 + Math.abs(off) * 0.9 },
        off === 0 ? FIRE[7] : Math.abs(off) === 1 ? FIRE[5] : STONE.light,
        (1 - age / 0.32) * (0.8 - Math.abs(off) * 0.15),
      );
    }
  }
  for (let i = 0; i < 8; i += 1) {
    if (rand(S, i, Math.floor(age * 30) + 121) > 0.5) continue;
    const a = rand(S, i, 122) * TAU;
    const d = r * (0.85 + rand(S, i, 123) * 0.2);
    const q = projectWorld(project, { x: anchors.feet.x + Math.cos(a) * d, y: anchors.feet.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, u < 0.4 ? FIRE[6] : FIRE[3], (1 - u) * 0.8);
  }
}

// ---- drawing: the crater, its cracks and the lingering heat ---------------------------------------

function craterColor(heat, d, seed, wx, wy) {
  const n = rand(seed, Math.round(wx) * 31, Math.round(wy), 131);
  const T = Math.pow(clamp(heat), 1.3) * (1.25 - d) - n * 0.35;
  if (T > 0.06) {
    const idx = Math.min(8, Math.floor((1 - Math.min(1, T)) * 8));
    return FIRE[idx];
  }
  return d < 0.55 ? SOOT : SOOT2;
}

function drawCrater(ctx, project, t, anchors, seed) {
  const state = craterState(t);
  if (state.age < 0 || state.fade <= 0.02 || state.radius < 1) return;
  const feet = anchors.feet;
  groundDisc(ctx, project, feet, state.radius, {
    step: 2,
    alphaAt: (d) => {
      const edge = d < 0.95 - rand(seed, Math.round(d * 31), 7) * 0.3 ? 1 : 1 - d;
      return clamp(edge * state.fade);
    },
    colorAt: (d, wx, wy) => craterColor(state.heat, d, seed, wx, wy),
  });
  // the lip of broken floor heaped round the crater, lit from inside while it is hot
  const radius = Math.round(state.radius);
  for (let i = 0; i <= 64; i += 1) {
    const a = (i / 64) * TAU;
    const rr = radius * (1.02 + 0.06 * Math.sin(a * 3 + 1));
    const hill = 1 + Math.round(2.2 * Math.max(0, Math.sin(a * 2.2 + 0.6)) * state.fade);
    for (let j = 0; j < hill; j += 1) {
      const q = projectWorld(project, { x: feet.x + Math.cos(a) * rr, y: feet.y + Math.sin(a) * rr, z: j + 0.4 });
      style(ctx, j === hill - 1 ? mixHex(STONE.light, FIRE[4], 0.5 * state.heat) : STONE.shade, state.fade);
      ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
    }
  }
  // breaks in the soot where the floor's own colour shows through
  for (let i = 0; i < 12; i += 1) {
    const a = rand(seed, i, 141) * TAU;
    const d = state.radius * Math.sqrt(rand(seed, i, 142));
    const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, state.heat > 0.4 ? FIRE[3] : "#3f3947", state.fade * (0.3 + 0.4 * state.heat));
  }
  // the meteor's own rock sits half-buried in the crater, cooling
  if (state.age > 0 && state.fade > 0.05) {
    const q = projectWorld(project, { x: feet.x, y: feet.y, z: 2 });
    glowPx(ctx, q.x, q.y, 16, FIRE[4], 0.35 * state.heat * state.fade);
    orientedSprite(ctx, q.x, q.y, 0, meteorPixels(1 - state.heat, seed), state.fade);
  }
}

function drawCracks(ctx, project, t, anchors, facing, seed) {
  const state = craterState(t);
  if (state.age < 0 || state.fade <= 0.02) return;
  const heat = state.heat;
  const cracks = cracksOf(facing, seed);
  for (const crack of cracks) {
    const start = { x: anchors.feet.x, y: anchors.feet.y, z: 0 };
    const midA = crack.angle + crack.bend;
    const mid = { x: start.x + Math.cos(midA) * crack.length * 0.55, y: start.y + Math.sin(midA) * crack.length * 0.55, z: 0 };
    const end = { x: start.x + Math.cos(crack.angle + crack.bend * 2) * crack.length, y: start.y + Math.sin(crack.angle + crack.bend * 2) * crack.length, z: 0 };
    // hot while the crater is hot, then it cools to a dark soot crack that stays on the floor until the end
    const color = heat > 0.55 ? FIRE[3] : heat > 0.25 ? FIRE[2] : "#3a2b33";
    const alpha = (0.16 + heat * 0.82) * state.fade;
    worldLine(ctx, project, start, mid, color, alpha);
    worldLine(ctx, project, mid, end, color, alpha * 0.78);
    if (crack.width === 2) {
      const q = projectWorld(project, mid);
      px(ctx, q.x + 1, q.y, heat > 0.5 ? FIRE[4] : "#3a2b33", (0.25 + heat * 0.5) * state.fade);
    }
  }
}

function drawEmbers(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0) return;
  const u = clamp(age / (END - HIT));
  const fade = clamp(0.28 + 0.62 * (1 - u) * (1 - u));
  const feet = anchors.feet;
  const f = Math.floor(t * 30);
  const radius = Math.max(8, craterState(t).radius * 0.9);
  for (let i = 0; i < 9; i += 1) {
    if (rand(S, f, i + 151) > 0.55) continue;
    const a = rand(S, i, 152) * TAU;
    const d = radius * Math.sqrt(rand(S, i, 153));
    const wz = 0.6 + rand(S, i, 154) * 4 * (1 - u) + Math.sin(t * 2.2 + i) * 1.1;
    const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: wz });
    px(ctx, q.x, q.y, u > 0.65 ? FIRE[2] : FIRE[3], fade * (0.5 + 0.5 * rand(S, f, i + 155)));
    if (rand(S, i, 156) > 0.7) glowPx(ctx, q.x, q.y, 3, FIRE[3], 0.12 * fade);
  }
  const q = projectWorld(project, { x: feet.x, y: feet.y, z: 1 });
  glowPx(ctx, q.x, q.y, 8 + 10 * (1 - u), FIRE[2], 0.09 * (1 - u) + 0.03);
}

// ---- drawing: debris -----------------------------------------------------------------------------

function drawRock(ctx, project, t, rock, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  if (t < rock.spawnT) return;
  const pos = rock.groundAt(t);
  const z = rock.zAt(t);
  const p = projectWorld(project, { x: pos.x, y: pos.y, z });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const heat = rock.heat > 0 ? clamp(rock.heat - (t - rock.spawnT) * 0.32) : 0;
  if (z > 0.5) {
    if (heat > 0.05) {
      for (let k = 1; k <= 2; k += 1) {
        const wp = { x: pos.x - rock.vx * k * 0.05, y: pos.y - rock.vy * k * 0.05, z: Math.max(0, z - rock.vz * k * 0.05) };
        const q = projectWorld(project, wp);
        px(ctx, q.x, q.y, k === 1 ? FIRE[4] : "#3a2b33", 0.5 / k);
      }
      glowPx(ctx, X, Y, 2 + 3 * heat, FIRE[4], 0.22 * heat);
    }
    style(ctx, STONE.shade, 1);
    ctx.fillRect(X - rock.size + 1, Y - 1, rock.size * 2 - 1, 2);
    style(ctx, rock.color, 1);
    ctx.fillRect(X - rock.size + 1, Y - 2, Math.max(1, rock.size * 2 - 2), 1);
    if (heat > 0.3) px(ctx, X, Y - 1, FIRE[6], 0.8 * heat);
  } else {
    style(ctx, STONE.shade, 1);
    ctx.fillRect(X - rock.size - 1, Y - 1, rock.size * 2 + 1, 2);
    style(ctx, rock.color, 0.95);
    ctx.fillRect(X - rock.size, Y - 2, rock.size * 2, 1);
    if (heat > 0.02) {
      glowPx(ctx, X, Y - 1, 2 + 3 * heat, FIRE[4], 0.18 * heat);
      px(ctx, X, Y - 1, FIRE[5], 0.7 * heat);
    }
  }
  // the dust the rock kicks up when it slams back into the floor
  if (t >= rock.landT && t < rock.landT + 0.5) {
    const age = t - rock.landT;
    const k = 1 - age / 0.5;
    for (let j = 0; j < 3; j += 1) {
      const ang = rand(S, rock.i * 5 + j, 161) * TAU;
      const r = randRange(S, rock.i * 5 + j, 162, 2, 9) * age * 2.2;
      const wq = projectWorld(project, { x: pos.x + Math.cos(ang) * r, y: pos.y + Math.sin(ang) * r, z: 1 + age * 8 });
      px(ctx, wq.x, wq.y, STONE.dust, k * 0.45);
    }
  }
}

function drawBrands(ctx, project, t, brand, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  if (t < brand.spawnT) return;
  const z = brand.zAt(t);
  const pos = brand.groundAt(t);
  if (z > 0.5) {
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    style(ctx, FIRE[4], 1);
    ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y), 2, 2);
    style(ctx, FIRE[6], 1);
    ctx.fillRect(Math.round(p.x), Math.round(p.y) - 1, 1, 1);
    glowPx(ctx, p.x, p.y, 5, FIRE[4], 0.25);
    return;
  }
  if (t < brand.landT) return;
  const I = smooth(brand.landT, brand.landT + 0.18, t) * (1 - smooth(2.8, 3.3, t));
  if (I <= 0.02) return;
  const rest = brand.rest;
  groundDisc(ctx, project, rest, 4.5, { step: 1, alphaAt: (d) => (0.22 - 0.16 * d) * I, colorAt: () => FIRE[2] });
  groundDisc(ctx, project, rest, 3, { step: 1, alphaAt: (d) => (0.4 - 0.3 * d) * I, colorAt: () => SOOT });
  const H = (5 + 8 * randRange(S, brand.i, 171, 0.5, 1)) * I;
  for (let zz = 0; zz <= H; zz += 1) {
    const u = zz / H;
    const p = projectWorld(project, { x: rest.x, y: rest.y, z: zz });
    const wob = Math.round(Math.sin(t * 7 + zz * 0.85 + brand.i * 1.7) * 0.8);
    const halfW = Math.max(0, Math.round((1 - u) * (1.7 + rand(S, brand.i * 13 + zz, 172) * 0.9)));
    const color = u < 0.22 ? FIRE[6] : u < 0.5 ? FIRE[5] : u < 0.8 ? FIRE[4] : FIRE[2];
    style(ctx, color, (1 - u * 0.45) * (0.5 + 0.4 * I));
    ctx.fillRect(Math.round(p.x) + wob - halfW, Math.round(p.y), Math.max(1, halfW * 2 + 1), 1);
  }
  const core = projectWorld(project, { x: rest.x, y: rest.y, z: 1.2 });
  px(ctx, core.x, core.y, FIRE[7], 0.9 * I);
  const smokeAge = (t * 0.9 + brand.i * 0.37) % 1.6;
  const smoke = projectWorld(project, { x: rest.x + smokeAge * 2.5, y: rest.y, z: H + 2 + smokeAge * 8 });
  px(ctx, smoke.x, smoke.y, SMOKE[2], 0.3 * I * (1 - smokeAge / 1.6));
}

function drawGrit(ctx, project, t, grit) {
  for (const g of grit) {
    if (t < g.spawnT) continue;
    const pos = g.groundAt(t);
    const z = g.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    px(ctx, p.x, p.y, g.color, z > 0.4 ? 0.95 : 0.6);
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the end of the timeline is an empty frame by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, END);
  if (time >= END) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const resolveAnchor = options.resolveAnchor;

  // Fixed-time capture: the current frame never re-queries the impact or the start point.
  const anchors = impactAnchors(resolveAnchor, facing);
  const items = [];

  // ---- ground layer: falling light / shock band / cracks / crater --------------------------------
  if (time < HIT) {
    const fall = fallAt(anchors, time);
    items.push({
      id: "meteor-fall-light",
      layer: "ground",
      groundPoint: { x: fall.world.x, y: fall.world.y },
      draw(ctx, project) {
        drawFallLight(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + 0.5) {
    items.push({
      id: "meteor-shock",
      layer: "ground",
      groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
      draw(ctx, project) {
        drawGroundShock(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT) {
    items.push({
      id: "meteor-cracks",
      layer: "ground",
      groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
      draw(ctx, project) {
        drawCracks(ctx, project, time, anchors, facing, seed);
      },
    });
    items.push({
      id: "meteor-crater",
      layer: "ground",
      groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
      hitWorld: { ...anchors.impact },
      draw(ctx, project) {
        drawCrater(ctx, project, time, anchors, seed);
      },
    });
  }

  // ---- world layer: the comet --------------------------------------------------------------------
  if (time < HIT) {
    items.push({
      id: "meteor-comet",
      layer: "world",
      groundPoint: (() => {
        const fall = fallAt(anchors, time);
        return { x: fall.world.x, y: fall.world.y };
      })(),
      startWorld: { ...anchors.start },
      impactWorld: { ...anchors.impact },
      draw(ctx, project) {
        drawComet(ctx, project, time, anchors, seed);
      },
    });
  }

  // ---- world layer: impact + aftermath ----------------------------------------------------------
  if (time >= HIT && time < HIT + 0.3) {
    items.push({
      id: "meteor-flash",
      layer: "world",
      groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
      actor: "target",
      relativeOrder: 1,
      impactWorld: { ...anchors.impact },
      draw(ctx, project) {
        drawImpactFlash(ctx, project, time, anchors);
      },
    });
  }
  if (time >= HIT && time < HIT + 1.9) {
    items.push({
      id: "meteor-fireball",
      layer: "world",
      groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
      actor: "target",
      relativeOrder: 1,
      impactWorld: { ...anchors.impact },
      draw(ctx, project) {
        drawFireball(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT && time < 2.9) {
    items.push({
      id: "meteor-smoke",
      layer: "world",
      groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
      actor: "target",
      relativeOrder: -1, // the column boils up behind the target
      draw(ctx, project) {
        drawSmokeColumn(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT) {
    items.push({
      id: "meteor-embers",
      layer: "world",
      groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawEmbers(ctx, project, time, anchors, seed);
      },
    });
  }
  for (const rock of rocksFor(anchors, facing, seed)) {
    if (time < rock.spawnT) continue;
    items.push({
      id: `meteor-rock-${rock.i}`,
      layer: "world",
      groundPoint: rock.zAt(time) > 0.5 ? rock.groundAt(time) : rock.rest,
      draw(ctx, project) {
        drawRock(ctx, project, time, rock, seed);
      },
    });
  }
  for (const brand of brandsFor(anchors, facing, seed)) {
    if (time < brand.spawnT) continue;
    items.push({
      id: `meteor-brand-${brand.i}`,
      layer: "world",
      groundPoint: brand.zAt(time) > 0.5 ? brand.groundAt(time) : brand.rest,
      draw(ctx, project) {
        drawBrands(ctx, project, time, brand, seed);
      },
    });
  }
  const grit = gritFor(anchors, facing, seed);
  items.push({
    id: "meteor-grit",
    layer: "world",
    groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
    draw(ctx, project) {
      drawGrit(ctx, project, time, grit);
    },
  });
  return items;
}

/** Side-view original player (vendored pixelfx fire/meteor, MIT) for the horizontal reference canvas. */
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
    hitT: HIT,
    end: END,
    fallZ: FALL_Z,
    startOffset: START_OFFSET,
    trailStep: TRAIL_STEP,
    trailLife: TRAIL_LIFE,
    craterCool: CRATER_COOL,
  }),
  stageAt,
  impactAnchors,
  fallProgress,
  fallAt,
  screenHeading,
  trailAt,
  craterState,
  cracksOf,
  stateAt,
  ballistic,
  rocksFor,
  brandsFor,
  gritFor,
  rocksOf,
  brandsOf,
  gritOf,
});