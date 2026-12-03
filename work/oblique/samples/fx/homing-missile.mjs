// Sample — Pixelfx projectiles/homing-missile, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/homing-missile.js` at 5294518c (vendored copy, MIT; see
// ../vendor/pixelfx/PROVENANCE.md). Beats kept: the missile kicks off its launcher with a short motor flash,
// climbs away on a cubic path, rolls over the top (the body flips as the heading reverses) and dives onto the
// target, leaving a smoke trail that hangs in the air exactly where it was shed; it lands in a fiery blast of
// flame, sparks, rock chunks and a smoke column that cools onto a scorch mark over the next two seconds.
//
// Oblique rebuild:
//   * the whole flight is a 3D cubic Bezier between two *fixed-time* anchors: the caster hand at t=LAUNCH_T
//     (`resolveAnchor("caster","hand",LAUNCH_T)`) and the target hit point at t=IMPACT_T
//     (`resolveAnchor("target","hit",IMPACT_T)`). Those two queries are made at the fixed times whatever the
//     current frame is, so jumping to any t rebuilds the identical path, and a caster who walks after the launch
//     cannot bend it;
//   * the control points overshoot the target and rise high above it, so the projected heading really reverses
//     (up and back, then down and back) and the sprite rolls over at the apex — the flip is geometry, not a
//     sprite swap;
//   * the smoke trail is emitted at fixed times along the path and drawn *at the world point it was shed at*
//     (`trailAt`), never offset from the missile's current position, so earlier puffs stay put when a later
//     frame is evaluated;
//   * the blast is centred on the hit anchor exactly; the scorch, shock ring and dust sit on the target's feet
//     anchor queried separately at the impact time, and rocks/embers use independent world trajectories with
//     gravity and bouncing. Everything is authored in world coordinates and projected by the host.

import { TAU, clamp, ease, fitPalette, mixHex, rand, randRange, sanitizeSeed, seg, shade, smooth } from "../lib/math.mjs";
import {
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  orientedSprite,
  pixel,
  projectWorld,
  px,
  sparkle,
  style,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/projectiles/homing-missile.js";

export const id = "homing-missile";
export const name = "追踪导弹";
export const referenceEffectId = "pixelfx:projectiles/homing-missile";
export const duration = 3.8;
export const loop = false;
export const defaultSeed = 8;
export const description = "手部点火发射 → 爬升 → 顶点翻转 → 俯冲命中受击点（固定时刻挂点）→ 火焰/碎石/烟柱爆炸，尾迹留在飞过的空间位置，3.8s 一次性。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "点火（手部）" },
  { t: 0.42, label: "发射离手" },
  { t: 0.85, label: "爬升" },
  { t: 1.12, label: "顶点翻转" },
  { t: 1.32, label: "俯冲" },
  { t: 1.45, label: "命中（受击点）" },
  { t: 2.15, label: "爆炸余波 / 烟柱" },
]);

// ---- timeline (seconds) --------------------------------------------------------------------------
const END = duration; // 3.8 — empty frame from here (upstream duration unchanged)
const LAUNCH_T = 0.3; // missile leaves the caster hand
const FLY = 1.15; // upstream flight time, unchanged
const IMPACT_T = LAUNCH_T + FLY; // 1.45
const TRAIL_STEP = 0.045; // fixed emission interval — earlier puffs never move
const TRAIL_LIFE = 1.55;
const BLAST_T = IMPACT_T; // the blast starts on the fixed impact frame

// ---- palettes (the upstream defaults, resampled to the ramps this rebuild uses) ------------------
const REF_FIRE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const REF_METAL = Array.isArray(original.meta.options?.metal) ? original.meta.options.metal : ["#25243a", "#3e4058", "#61667f", "#8e97b0", "#c4cce0"];
const REF_SMOKE = Array.isArray(original.meta.options?.smoke) ? original.meta.options.smoke : ["#26222e", "#3b3644", "#544e5e", "#6f6979", "#8c8596", "#aca5b5", "#cbc4d2"];
const FIRE = fitPalette(REF_FIRE, 9);
const METAL = fitPalette(REF_METAL, 5);
const SMOKE = fitPalette(REF_SMOKE, 7);
const STONE_BASE = original.meta.options?.stone ?? "#4a3f69";
const STONE = Object.freeze({
  light: mixHex(shade(STONE_BASE, 1.35), "#ffffff", 0.08),
  body: STONE_BASE,
  shade: shade(STONE_BASE, 0.64),
  dust: mixHex(shade(STONE_BASE, 1.2), "#968c96", 0.3),
});

// the missile, nose right (upstream MISSILE table, local coordinates around the grip point)
const MISSILE_ROWS = ["ff..........", ".fhhhhhhhre.", "nmmmmmmmmrrw", ".fsssssssrd.", "ff.........."];
const MISSILE_PAL = Object.freeze({ f: METAL[1], h: METAL[4], m: METAL[3], s: METAL[1], n: METAL[0], r: FIRE[2], e: FIRE[3], d: FIRE[1], w: "#ffffff" });
const MISSILE_PIXELS = [];
MISSILE_ROWS.forEach((row, j) => {
  for (let i = 0; i < row.length; i += 1) {
    const color = MISSILE_PAL[row[i]];
    if (color) MISSILE_PIXELS.push([i - 6, j - 2.5, color, 1]);
  }
});

// ---- anchors (captured at fixed times) -----------------------------------------------------------

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 10 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 10 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });

/**
 * Everything the launch commits to, queried at the fixed launch / impact times: the hand the missile leaves,
 * the target's hit point it explodes on, and the target's feet (scorch / shock ring / dust). Because the times
 * are fixed, any frame (before or after the impact) rebuilds the same trajectory.
 */
export function castAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  return {
    launch: anchorOf(resolveAnchor, "caster", "hand", LAUNCH_T, fallbackHand(facing)),
    impact: anchorOf(resolveAnchor, "target", "hit", IMPACT_T, fallbackHit(facing)),
    targetFeet: anchorOf(resolveAnchor, "target", "feet", IMPACT_T, fallbackFeet(facing)),
  };
}

// ---- trajectory: 3D cubic Bezier launch -> up/forward -> high above target -> impact -----------------

/** Cubic Bezier control points: overshoot the target and rise high, so the heading visibly flips at the apex. */
export function controlPoints(anchors, facing = { x: 1, y: 0 }) {
  const dx = anchors.impact.x - anchors.launch.x;
  const dy = anchors.impact.y - anchors.launch.y;
  const len = Math.hypot(dx, dy);
  const dir = len > 1e-6 ? { x: dx / len, y: dy / len } : { x: facing.x, y: facing.y };
  const right = { x: -dir.y, y: dir.x };
  return [
    { x: anchors.launch.x, y: anchors.launch.y, z: anchors.launch.z },
    // climb away from the hand, slightly toward the target
    { x: anchors.launch.x + dir.x * 30 - right.x * 5, y: anchors.launch.y + dir.y * 30 - right.y * 5, z: anchors.launch.z + 26 },
    // overshoot the target horizontally and rise well above it — this is what makes the missile roll over
    { x: anchors.impact.x + dir.x * 26 + right.x * 4, y: anchors.impact.y + dir.y * 26 + right.y * 4, z: anchors.impact.z + 74 },
    { x: anchors.impact.x, y: anchors.impact.y, z: anchors.impact.z },
  ];
}

/** Point on the flight Bezier at parameter u in [0, 1]. */
export function bezierAt(P, u) {
  const v = 1 - u;
  const a = v * v * v;
  const b = 3 * v * v * u;
  const c = 3 * v * u * u;
  const d = u * u * u;
  return {
    x: a * P[0].x + b * P[1].x + c * P[2].x + d * P[3].x,
    y: a * P[0].y + b * P[1].y + c * P[2].y + d * P[3].y,
    z: a * P[0].z + b * P[1].z + c * P[2].z + d * P[3].z,
  };
}

/** Upstream `progress(t) = (t/FLY)^1.45`: the missile accelerates all the way to the target. */
export function uAt(t) {
  return Math.pow(seg(t, LAUNCH_T, IMPACT_T), 1.45);
}

/** World position of the missile at effect-local time t (clamped to the flight window). */
export function pathAt(anchors, t, facing = { x: 1, y: 0 }) {
  const P = controlPoints(anchors, facing);
  return bezierAt(P, uAt(t));
}

/** Screen-space heading of the missile (the projected flight direction), or null outside the flight. */
export function screenHeading(project, anchors, t, facing = { x: 1, y: 0 }) {
  if (t < LAUNCH_T || t >= IMPACT_T) return null;
  const p0 = projectWorld(project, pathAt(anchors, t, facing));
  const p1 = projectWorld(project, pathAt(anchors, Math.min(IMPACT_T, t + 0.02), facing));
  if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1e-6) return Math.atan2(0, 1);
  return Math.atan2(p1.y - p0.y, p1.x - p0.x);
}

// ---- smoke trail: emitted at fixed times, frozen in world space -----------------------------------

const TRAIL_COUNT = Math.floor(FLY / TRAIL_STEP) + 1;

/**
 * The smoke puffs shed up to time t. Each entry's `world` depends only on its own emission time (and seed), never
 * on the frame time — so evaluating a later frame returns the same coordinates for every puff already shed.
 */
export function trailAt(t, anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < TRAIL_COUNT; i += 1) {
    const te = LAUNCH_T + i * TRAIL_STEP;
    if (te > Math.min(t, IMPACT_T) + 1e-9) break;
    const u = uAt(te);
    const pos = bezierAt(controlPoints(anchors, facing), u);
    // shed backwards along the flight tangent, then let the puff drift a hair (hash-random, per emission only)
    const back = bezierAt(controlPoints(anchors, facing), Math.max(0, u - 0.035));
    const tx = pos.x - back.x;
    const ty = pos.y - back.y;
    const tl = Math.hypot(tx, ty) || 1;
    const key = i;
    out.push({
      i,
      te,
      u,
      world: {
        x: pos.x - (tx / tl) * 4.6 + randRange(S, key, 1, -0.9, 0.9),
        y: pos.y - (ty / tl) * 4.6 + randRange(S, key, 2, -0.9, 0.9),
        z: pos.z - 1.4 + randRange(S, key, 3, -0.8, 0.8),
      },
    });
  }
  return out;
}

/** Movement stage id at time t (upstream beats: launch / climb / flip / dive / impact / aftermath). */
export function stageAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, END);
  if (time < LAUNCH_T) return "ignite";
  const u = uAt(time);
  if (u < 0.1) return "launch";
  if (u < 0.45) return "climb";
  if (u < 0.72) return "flip";
  if (time < IMPACT_T) return "dive";
  if (time < IMPACT_T + 0.08) return "impact";
  return "aftermath";
}

/** Pure telemetry: committed anchors, missile/trail/blast state at t. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, END);
  const anchors = castAnchors(resolveAnchor, facing);
  const flight = time >= LAUNCH_T && time < IMPACT_T ? { u: uAt(time), world: pathAt(anchors, time, facing) } : null;
  return {
    t: time,
    stage: stageAt(time),
    anchors,
    flight,
    trail: trailAt(time, anchors, seed, facing),
    blast: time >= BLAST_T ? { world: anchors.impact, groundPoint: anchors.targetFeet, age: time - BLAST_T } : null,
    scorchGroundPoint: time >= BLAST_T ? anchors.targetFeet : null,
  };
}

// ---- drawing: ignition / launch flash -------------------------------------------------------------

function drawIgnite(ctx, project, t, launch, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, launch);
  const k = seg(t, 0, LAUNCH_T);
  const f = Math.floor(t * 30);
  // sparks spiralling into the hand before the motor catches
  for (let i = 0; i < 5; i += 1) {
    if (rand(S, f, i + 40) > 0.45 + 0.5 * k) continue;
    const a = rand(S, i, 41) * TAU + t * 3;
    const d = 3 + 7 * (1 - k) + rand(S, i, 42) * 3;
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d * 0.75;
    linePx(ctx, x, y, p.x + Math.cos(a) * 1.5, p.y + Math.sin(a) * 1.1, k > 0.7 ? FIRE[7] : FIRE[5], 0.35 + 0.6 * k);
  }
  disc(ctx, p.x, p.y, 2 + 2.4 * k, FIRE[4], 0.55 + 0.4 * k);
  disc(ctx, p.x, p.y, 1 + 1.2 * k, FIRE[7], 0.85);
  glowPx(ctx, p.x, p.y, 9 + 8 * k, FIRE[4], 0.2 + 0.25 * k);
  sparkle(ctx, p.x, p.y, 1 + Math.round(2 * k), FIRE[8], FIRE[6], 0.4 + 0.5 * k);
}

function drawLaunchFlash(ctx, project, age, launch, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = 1 - clamp(age / 0.16);
  if (k <= 0) return;
  const p = projectWorld(project, launch);
  sparkle(ctx, p.x, p.y, 2 + Math.round(4 * k), FIRE[8], FIRE[6], k);
  glowPx(ctx, p.x, p.y, 12 + 12 * k, FIRE[4], 0.42 * k);
  for (let i = 0; i < 8; i += 1) {
    const a = rand(S, i, 51) * TAU;
    const sp = randRange(S, i, 52, 18, 55);
    const d = sp * age;
    style(ctx, k > 0.45 ? FIRE[6] : FIRE[3], k * 0.9);
    ctx.fillRect(Math.round(p.x + Math.cos(a) * d), Math.round(p.y + Math.sin(a) * d * 0.72 + 50 * age * age), 1, 1);
  }
}

// ---- drawing: the missile, its jet, its shadow and its trail --------------------------------------

function drawTrail(ctx, project, t, anchors, seed, facing) {
  const S = sanitizeSeed(seed, defaultSeed);
  const pts = trailAt(t, anchors, S, facing);
  for (const pt of pts) {
    const age = t - pt.te;
    if (age < 0 || age > TRAIL_LIFE) continue;
    const p = projectWorld(project, pt.world);
    const fade = 1 - age / TRAIL_LIFE;
    const grow = Math.min(1, age / 0.28);
    if (age < 0.16) {
      disc(ctx, p.x, p.y, 1.2 + 1.2 * grow, FIRE[5], fade * 0.8);
      px(ctx, p.x, p.y, FIRE[8], fade);
    } else {
      disc(ctx, p.x, p.y, 1.1 + 1.6 * grow, SMOKE[2], fade * 0.55);
      px(ctx, p.x - 1, p.y - 1, SMOKE[3], fade * 0.5);
      if (rand(S, pt.i, 21) > 0.5) pixel(ctx, p.x + Math.round(1.5 * grow), p.y, SMOKE[1], fade * 0.45);
    }
  }
}

function drawMissile(ctx, project, t, anchors, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const u = uAt(t);
  const world = pathAt(anchors, t, facing);
  const p = projectWorld(project, world);
  const angle = screenHeading(project, anchors, t, facing) ?? 0;
  const cx = Math.cos(angle);
  const cy = Math.sin(angle);
  const fr = Math.floor(t * 30);

  // motor jet: a short white-hot flame that flickers, trailing the missile along -heading
  const J = 5 + 3 * rand(S, fr, 7);
  for (let d = 0; d <= J; d += 0.5) {
    const v = d / J;
    const color = v < 0.3 ? "#ffffff" : v < 0.62 ? FIRE[7] : FIRE[4];
    px(ctx, p.x - cx * (6.5 + d), p.y - cy * (6.5 + d), color, 1 - v * 0.55);
    if (v < 0.5) px(ctx, p.x - cx * (6.5 + d) - cy * 0.8, p.y - cy * (6.5 + d) + cx * 0.8, FIRE[5], 1 - v);
  }
  glowPx(ctx, p.x - cx * 8, p.y - cy * 8, 9, FIRE[4], 0.4);
  glowPx(ctx, p.x - cx * 6, p.y - cy * 6, 4, FIRE[7], 0.5);

  // the roll: the body turns edge-on and mirrors as the path rolls over the apex (upstream turnSprite)
  const roll = Math.cos(TAU * seg(u, 0.34, 0.8));
  const pixels = MISSILE_PIXELS.map(([lx, ly, color, a]) => [lx, ly * roll, color, a]);
  orientedSprite(ctx, p.x, p.y, angle, pixels, 1);
}

function drawMissileShadow(ctx, project, t, anchors, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const world = pathAt(anchors, t, facing);
  const ground = { x: world.x, y: world.y };
  const shrink = clamp(1 - world.z / 190, 0.34, 1);
  groundDisc(ctx, project, ground, 2.6 + 5 * shrink, {
    step: 1,
    alphaAt: (u) => (0.34 + 0.16 * shrink) * (1 - u * 0.6),
    colorAt: () => "#0b0a10",
  });
  for (let i = 0; i < 3; i += 1) {
    if (rand(S, Math.floor(t * 30), i, 31) > 0.55) continue;
    const a = rand(S, i, 32) * TAU;
    const d = 3 + rand(S, i, 33) * 4;
    worldPxAt(ctx, project, { x: ground.x + Math.cos(a) * d, y: ground.y + Math.sin(a) * d, z: 0 }, "#241f2d", 0.4);
  }
}

const worldPxAt = (ctx, project, world, color, alpha) => {
  const p = projectWorld(project, world);
  px(ctx, p.x, p.y, color, alpha);
};

// ---- drawing: impact (blast / smoke / scorch / shock ring / aftermath) ----------------------------

/** Closed-form vertical bounce on the floor (z = 0) with damping — rocks keep their own world trajectories. */
function bounceZ(z0, vz, age, g = 190, damp = 0.42) {
  let z = z0;
  let v = vz;
  let a = age;
  for (let b = 0; b < 3; b += 1) {
    if (a <= 0) break;
    const disc0 = v * v + 2 * g * Math.max(0, z);
    const tHit = (v + Math.sqrt(disc0)) / g;
    if (a < tHit) {
      z += v * a - 0.5 * g * a * a;
      v -= g * a;
      a = 0;
      break;
    }
    z = 0;
    v = -(v - g * tHit) * damp;
    a -= tHit;
    if (v < 0.4) break;
  }
  return Math.max(0, z);
}

function drawBlast(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - BLAST_T;
  if (age < 0 || age > 1.9) return;
  const c = anchors.impact;
  const p = projectWorld(project, c);

  // white-hot flash for the first two frames
  if (age < 0.07) {
    const r = 14 * (0.8 + 0.2 * (1 - age / 0.07));
    disc(ctx, p.x, p.y, r + 1.2, FIRE[3], 0.92);
    disc(ctx, p.x, p.y, r, age < 0.035 ? FIRE[7] : FIRE[6], 1);
    disc(ctx, p.x, p.y, r * 0.6, age < 0.035 ? "#ffffff" : FIRE[7], 1);
    glowPx(ctx, p.x, p.y, r + 14, FIRE[4], 0.55);
  }
  // expanding ring of flame
  const q = age / 0.3;
  if (q < 1) {
    const rr = 8 + 30 * ease.outCubic(q);
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.72, q < 0.3 ? FIRE[7] : FIRE[5], 1 - q);
    ellipseRing(ctx, p.x, p.y, rr * 0.76, rr * 0.55, FIRE[3], (1 - q) * 0.8);
  }
  // fire puffs thrown out in 3D: ground x/y spread, z up with gravity, cooling as they rise
  const FIRE_PUFFS = 24;
  for (let i = 0; i < FIRE_PUFFS; i += 1) {
    const life = randRange(S, i, 61, 0.42, 0.95);
    if (age > life) continue;
    const a = rand(S, i, 62) * TAU;
    const speed = randRange(S, i, 63, 32, 165);
    const up = randRange(S, i, 64, 8, 70);
    const u = age / life;
    const world = {
      x: c.x + Math.cos(a) * speed * age,
      y: c.y + Math.sin(a) * speed * age * 0.8,
      z: Math.max(0, c.z + up * age - 150 * age * age),
    };
    const q2 = projectWorld(project, world);
    const color = u < 0.25 ? FIRE[7] : u < 0.5 ? FIRE[5] : u < 0.75 ? FIRE[3] : FIRE[1];
    px(ctx, q2.x, q2.y, color, 1 - u * 0.75);
    if (u < 0.4) glowPx(ctx, q2.x, q2.y, 4 + 4 * (1 - u), FIRE[4], 0.16 * (1 - u));
  }
  // sparks: fast, screen-space gravity, launched up and out
  const SPARKS = 18;
  for (let i = 0; i < SPARKS; i += 1) {
    const life = randRange(S, i, 71, 0.35, 0.85);
    if (age > life) continue;
    const a = rand(S, i, 72) * TAU;
    const sp = randRange(S, i, 73, 55, 165);
    const up = randRange(S, i, 74, 0, 70);
    const u = age / life;
    style(ctx, u < 0.4 ? FIRE[7] : u < 0.7 ? FIRE[5] : FIRE[3], 1 - u * u);
    ctx.fillRect(Math.round(p.x + Math.cos(a) * sp * age), Math.round(p.y + Math.sin(a) * sp * age * 0.7 - up * age + 150 * age * age), 1, 1);
  }
  // rocks: world trajectories with bouncing on the floor
  const ROCKS = 14;
  for (let i = 0; i < ROCKS; i += 1) {
    const life = randRange(S, i, 81, 1.2, 1.9);
    if (age > life) continue;
    const a = rand(S, i, 82) * TAU;
    const speed = randRange(S, i, 83, 18, 60);
    const vz = randRange(S, i, 84, 90, 190);
    const world = {
      x: c.x + Math.cos(a) * speed * age,
      y: c.y + Math.sin(a) * speed * age * 0.8,
      z: bounceZ(Math.max(0, c.z - 6), vz, age),
    };
    const q3 = projectWorld(project, world);
    const fade = Math.min(1, (life - age) / 0.3);
    const size = rand(S, i, 85) > 0.72 ? 2 : 1;
    px(ctx, q3.x, q3.y, STONE.body, fade);
    if (size === 2) {
      px(ctx, q3.x + 1, q3.y, STONE.shade, fade);
      px(ctx, q3.x, q3.y + 1, STONE.shade, fade * 0.8);
      px(ctx, q3.x - 1, q3.y - 1, STONE.light, fade * 0.9);
    } else {
      px(ctx, q3.x + 1, q3.y, STONE.light, fade * 0.8);
    }
    if (world.z <= 0.2 && age > 0.12) px(ctx, q3.x, q3.y - 1, STONE.dust, fade * 0.5);
  }
  // embers shading from the fire ramp
  const EMBERS = 10;
  for (let i = 0; i < EMBERS; i += 1) {
    const life = randRange(S, i, 91, 0.8, 1.6);
    if (age > life) continue;
    const a = rand(S, i, 92) * TAU;
    const sp = randRange(S, i, 93, 12, 46);
    const u = age / life;
    const world = { x: c.x + Math.cos(a) * sp * age, y: c.y + Math.sin(a) * sp * age * 0.7, z: Math.max(0, c.z + randRange(S, i, 94, 10, 40) * age - 120 * age * age) };
    const q4 = projectWorld(project, world);
    px(ctx, q4.x, q4.y, u < 0.45 ? FIRE[5] : FIRE[2], 1 - u);
  }
}

function drawImpactSmoke(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - BLAST_T;
  if (age < 0) return;
  const c = anchors.impact;
  const PUFFS = 16;
  for (let i = 0; i < PUFFS; i += 1) {
    const t0 = rand(S, i, 101) * 0.2;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(S, i, 102, 1.3, 2.1);
    if (a > life) continue;
    const u = a / life;
    const world = {
      x: c.x + (rand(S, i, 103) - 0.5) * 14 + Math.sin(a * 1.7 + i) * 2.4,
      y: c.y + (rand(S, i, 104) - 0.5) * 10,
      z: c.z * 0.4 + 8 + a * randRange(S, i, 105, 16, 34),
    };
    const q = projectWorld(project, world);
    const color = u < 0.35 ? SMOKE[3] : u < 0.7 ? SMOKE[2] : SMOKE[1];
    disc(ctx, q.x, q.y, 1.4 + 2.6 * u, color, (1 - u) * 0.62);
    if (rand(S, i, Math.floor(a * 30) + 106) > 0.6) px(ctx, q.x - 1, q.y - 1, SMOKE[4], (1 - u) * 0.4);
  }
}

function drawScorch(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - BLAST_T;
  if (age < 0) return;
  const fade = 1 - smooth(END - BLAST_T - 0.5, END - BLAST_T - 0.06, age);
  if (fade <= 0.02) return;
  const feet = anchors.targetFeet;
  const grow = ease.outCubic(clamp(age / 0.1));
  const radius = 6 + 13 * grow;
  groundDisc(ctx, project, feet, radius, {
    step: 2,
    alphaAt(u) {
      const rim = 1 - smooth(0.55, 1, u);
      return clamp((0.34 + 0.42 * rim) * fade);
    },
    colorAt(u, wx, wy) {
      const n = rand(S, Math.round(wx), Math.round(wy), 111);
      if (n > 0.82) return "#241f2d";
      return n > 0.45 ? "#16131c" : "#0b0a10";
    },
  });
  const heat = 1 - smooth(0.05, 1.1, age);
  if (heat > 0.03) {
    for (let i = 0; i < 10; i += 1) {
      const a = rand(S, i, 112) * TAU;
      const d = radius * Math.sqrt(rand(S, i, 113));
      const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
      style(ctx, heat > 0.55 ? FIRE[3] : FIRE[2], heat * (0.45 + 0.5 * rand(S, i, 114)) * fade);
      ctx.fillRect(Math.round(q.x), Math.round(q.y), rand(S, i, 115) > 0.5 ? 2 : 1, 1);
    }
  }
}

function drawShockRing(ctx, project, t, anchors, seed) {
  const age = t - BLAST_T;
  if (age < 0 || age > 0.42) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const u = clamp(age / 0.42);
  const r = 4 + 66 * ease.outCubic(u);
  groundRing(ctx, project, anchors.targetFeet, { radius: r, color: FIRE[4], alpha: (1 - u) * 0.9, thickness: 2 });
  groundRing(ctx, project, anchors.targetFeet, { radius: r * 0.82, color: FIRE[5], alpha: (1 - u) * 0.5 });
  for (let i = 0; i < 8; i += 1) {
    if (rand(S, i, Math.floor(age * 30) + 121) > 0.5) continue;
    const a = rand(S, i, 122) * TAU;
    const d = r * (0.85 + rand(S, i, 123) * 0.2);
    const q = projectWorld(project, { x: anchors.targetFeet.x + Math.cos(a) * d, y: anchors.targetFeet.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, u < 0.4 ? FIRE[6] : FIRE[3], (1 - u) * 0.8);
  }
}

/** Dying heat / last embers on the target's feet: keeps the tail alive until the very last frame. */
function drawFade(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - BLAST_T;
  if (age < 0) return;
  const u = clamp(age / (END - BLAST_T));
  const fade = clamp(0.34 + 0.5 * (1 - u) * (1 - u));
  const feet = anchors.targetFeet;
  const f = Math.floor(t * 30);
  for (let i = 0; i < 6; i += 1) {
    if (rand(S, f, i + 131) > 0.5) continue;
    const a = rand(S, i, 132) * TAU;
    const d = 2 + rand(S, i, 133) * (8 + 10 * (1 - u));
    const wz = 1 + rand(S, i, 134) * 6 * (1 - u) + Math.sin(t * 2.4 + i) * 1.2;
    const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: wz });
    px(ctx, q.x, q.y, u > 0.7 ? FIRE[2] : FIRE[3], fade * (0.5 + 0.5 * rand(S, f, i + 135)));
  }
  const q = projectWorld(project, { x: feet.x, y: feet.y, z: 1 });
  glowPx(ctx, q.x, q.y, 6 + 8 * (1 - u), FIRE[2], 0.1 * (1 - u) + 0.04);
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times are clamped to the first frame; the end of the timeline is an empty frame by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, END);
  if (time >= END) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = options.facing ?? { x: 1, y: 0 };
  const resolveAnchor = options.resolveAnchor;
  const S = seed;

  // Every anchor is captured at its fixed cast time, so the frame at any t rebuilds the same path.
  const anchors = castAnchors(resolveAnchor, facing);
  const items = [];

  // ---- ignition (before the missile leaves the hand) --------------------------------------------
  if (time < LAUNCH_T) {
    items.push({
      id: "missile-ignite",
      layer: "world",
      groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
      actor: "caster",
      relativeOrder: 1, // in front of the casting hand
      draw(ctx, project) {
        drawIgnite(ctx, project, time, anchors.launch, S);
      },
    });
  }

  // ---- launch flash right at the hand -----------------------------------------------------------
  if (time >= LAUNCH_T && time < LAUNCH_T + 0.16) {
    items.push({
      id: "missile-launch-flash",
      layer: "world",
      groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawLaunchFlash(ctx, project, time - LAUNCH_T, anchors.launch, S);
      },
    });
  }

  // ---- flight: shadow, hanging trail, missile ---------------------------------------------------
  const flying = time >= LAUNCH_T && time < IMPACT_T;
  const flightWorld = flying ? pathAt(anchors, time, facing) : null;

  if (flying) {
    items.push({
      id: "missile-shadow",
      layer: "ground",
      groundPoint: { x: flightWorld.x, y: flightWorld.y },
      draw(ctx, project) {
        drawMissileShadow(ctx, project, time, anchors, facing, S);
      },
    });
  }
  if (time >= LAUNCH_T && time < IMPACT_T + TRAIL_LIFE) {
    const trailGround = flying ? { x: flightWorld.x, y: flightWorld.y } : anchors.targetFeet;
    items.push({
      id: "missile-trail",
      layer: "world",
      groundPoint: trailGround,
      draw(ctx, project) {
        drawTrail(ctx, project, time, anchors, S, facing);
      },
    });
  }
  if (flying) {
    items.push({
      id: "missile",
      layer: "world",
      groundPoint: { x: flightWorld.x, y: flightWorld.y },
      draw(ctx, project) {
        drawMissile(ctx, project, time, anchors, facing, S);
      },
    });
  }

  // ---- impact / aftermath ----------------------------------------------------------------------
  if (time >= BLAST_T) {
    items.push({
      id: "impact-shock",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      draw(ctx, project) {
        drawShockRing(ctx, project, time, anchors, S);
      },
    });
    items.push({
      id: "impact-scorch",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      draw(ctx, project) {
        drawScorch(ctx, project, time, anchors, S);
      },
    });
    items.push({
      id: "impact-smoke",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: -1, // the smoke column rises behind the target sprite
      draw(ctx, project) {
        drawImpactSmoke(ctx, project, time, anchors, S);
      },
    });
    items.push({
      id: "impact-blast",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: 1, // fire, sparks, rocks and embers wrap in front of the target
      draw(ctx, project) {
        drawBlast(ctx, project, time, anchors, S);
      },
    });
    items.push({
      id: "impact-fade",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawFade(ctx, project, time, anchors, S);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx homing-missile, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ launchT: LAUNCH_T, fly: FLY, impactT: IMPACT_T, blastT: BLAST_T, end: END, trailStep: TRAIL_STEP, trailLife: TRAIL_LIFE }),
  stageAt,
  castAnchors,
  controlPoints,
  bezierAt,
  uAt,
  pathAt,
  screenHeading,
  trailAt,
  stateAt,
  bounceZ,
  palettes: Object.freeze({ fire: FIRE, metal: METAL, smoke: SMOKE, stone: Object.freeze({ ...STONE }) }),
});
