// Sample 2 — Pixelfx moves/fireball-throw, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/moves/fireball-throw.js` at 5294518c (plus its charge / fireball / blast
// children, see ../vendor/pixelfx/PROVENANCE.md). Beats kept: charge gathers in the hand, the throw happens at
// 0.95 s, the ball flies for 0.46 s over the ground with its own height curve, and the target takes the blast at
// 1.41 s; the scorch and the embers stay on the target's feet.
//
// Oblique rebuild:
//   * charge follows the *current* hand anchor (`resolveAnchor("caster", "hand", t)`), so it tracks the caster
//     and any facing;
//   * the launch hand, the impact point and the target feet are captured by querying the scene at the fixed
//     throw/hit times (0.95 / 1.41 s) — that is why a host can jump straight to any t, and why moving the caster
//     after the throw does not bend the ball's path;
//   * the ball's ground point lerps launch hand -> hit point while z is its own ballistic arc; the pixel core is
//     rotated to the *projected* flight direction (screen-facing primitive), while the shadow, trail, shock ring
//     and scorch all live on / in world space;
//   * the blast is drawn at the hit anchor (受击点), the scorch + ground shock ring at the target's feet anchor
//     (脚点) — the two anchors are queried separately so the scene can offset them.

import { PALETTES, TAU, clamp, ease, fitPalette, lerp, rand, randRange, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import {
  beamPx,
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  orientedSprite,
  projectWorld,
  sparkle,
  style,
  worldLine,
  worldPx,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/moves/fireball-throw.js";

export const id = "fireball-throw";
export const name = "火球投掷";
export const referenceEffectId = "pixelfx:moves/fireball-throw";
export const duration = 2.9;
export const defaultSeed = 1;
export const description = "手部蓄力（跟随当前手部）→ 0.95s 出手 → 地面轨迹 + 独立高度飞行 → 1.41s 命中：爆焰对齐受击点，焦痕与余波对齐脚点。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "蓄力开始" },
  { t: 0.75, label: "满蓄力" },
  { t: 0.95, label: "出手（取手部挂点）" },
  { t: 1.18, label: "飞行中段" },
  { t: 1.41, label: "命中（受击点）" },
  { t: 1.62, label: "爆焰展开" },
  { t: 2.2, label: "余波 / 焦痕" },
]);

// ---- timeline -----------------------------------------------------------------------------------
const CHARGE_START = 0.08;
const THROW = 0.95;
const FLY = 0.46;
const HIT = THROW + FLY; // 1.41
const BLAST_END = HIT + 1.15;
const DURATION = 2.9;
const ARC = 11; // extra world-z of the flight arc
const TRAIL_STEP = 0.045; // world-space trail emission interval (fixed in time, so trail points stay put)

const RAMP = fitPalette(PALETTES.fire, 8);

const fallbackHand = (facing) => ({ x: facing.x * 7, y: facing.y * 7, z: 28 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 15 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });

/** Capture everything the cast commits to at fixed times: launch hand (0.95 s), target hit/feet (1.41 s). */
export function castAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  return {
    launch: anchorOf(resolveAnchor, "caster", "hand", THROW, fallbackHand(facing)),
    hit: anchorOf(resolveAnchor, "target", "hit", HIT, fallbackHit(facing)),
    targetFeet: anchorOf(resolveAnchor, "target", "feet", HIT, fallbackFeet(facing)),
  };
}

/** Position of the ball at effect-local time t (world space), or null outside the flight. */
export function flightAt(anchors, t) {
  if (t < THROW || t > HIT) return null;
  const p = seg(t, THROW, HIT);
  const world = {
    x: lerp(anchors.launch.x, anchors.hit.x, p),
    y: lerp(anchors.launch.y, anchors.hit.y, p),
    z: lerp(anchors.launch.z, anchors.hit.z, p) + ARC * Math.sin(Math.PI * p),
  };
  return { p, world, ground: { x: world.x, y: world.y }, height: world.z - lerp(anchors.launch.z, anchors.hit.z, p) };
}

/** Hand anchor used by the charge at time t (current hand, not the committed throw hand). */
export function chargeHand(resolveAnchor, t, facing = { x: 1, y: 0 }) {
  return anchorOf(resolveAnchor, "caster", "hand", t, fallbackHand(facing));
}

/** Telemetry/test state: committed anchors + where the ball and the blast are at time t. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 } } = {}) {
  const anchors = castAnchors(resolveAnchor, facing);
  const flight = flightAt(anchors, t);
  return {
    t,
    anchors,
    hand: chargeHand(resolveAnchor, t, facing),
    fireball: flight,
    blast: t >= HIT ? { world: anchors.hit, groundPoint: anchors.targetFeet } : null,
    scorchGroundPoint: t >= HIT ? anchors.targetFeet : null,
  };
}

/** Screen-space heading of the flight at t (used by tests: the core must face the projected direction). */
export function screenHeading(project, anchors, t) {
  const a = flightAt(anchors, t);
  if (!a) return null;
  const b = flightAt(anchors, Math.min(HIT, t + 0.02));
  const p0 = project({ ...a.world });
  const p1 = project({ ...b.world });
  return Math.atan2(p1.y - p0.y, p1.x - p0.x);
}

// ---- drawing: charge ----------------------------------------------------------------------------

function drawChargeOrb(ctx, project, t, hand, seed) {
  const p = projectWorld(project, hand);
  const k = seg(t, CHARGE_START, THROW);
  const r = 2.6 + 3.6 * ease.outCubic(k) + 0.35 * Math.sin(t * 34);
  // collapsing energy rings
  for (let i = 0; i < 4; i++) {
    const q = ((t - CHARGE_START) / 0.46 + i / 4) % 1;
    if (q <= 0 || q >= 1) continue;
    const rr = r + 3 + 20 * (1 - ease.inQuad(q));
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.66, q > 0.7 ? RAMP[6] : RAMP[5], (1 - q) * 0.85 * (0.3 + 0.7 * k));
  }
  // inward streaks
  for (let i = 0; i < 6; i++) {
    const ph = (t * 1.7 + i / 6) % 1;
    const a = rand(seed, i, 2) * TAU + ph * 2.4;
    const d = 6 + 22 * (1 - ease.inQuad(ph));
    const sx = p.x + Math.cos(a) * d;
    const sy = p.y + Math.sin(a) * d * 0.8;
    const ex = p.x + Math.cos(a) * (r + 1);
    const ey = p.y + Math.sin(a) * (r + 1) * 0.8;
    beamPx(ctx, sx, sy, ex, ey, 2, i % 2 ? RAMP[5] : RAMP[4], 0.35 * (1 - ph * 0.5) * (0.3 + 0.7 * k));
  }
  // the orb: violet-free fire ramp, white hot heart
  disc(ctx, p.x, p.y, r + 1.2, RAMP[3], 0.55 * (0.4 + 0.6 * k));
  disc(ctx, p.x, p.y, r, RAMP[4], 0.95);
  disc(ctx, p.x - r * 0.15, p.y - r * 0.15, r * 0.72, RAMP[5], 1);
  disc(ctx, p.x, p.y, r * 0.36, RAMP[7], 1);
  glowPx(ctx, p.x, p.y, r + 12, RAMP[4], 0.16 + 0.12 * k);
  // crackle
  const f = Math.floor(t * 30);
  for (let i = 0; i < 2; i++) {
    if (rand(seed, f, i + 300) > 0.55) continue;
    const a = rand(seed, 70 + i, f + 400) * TAU;
    const x0 = p.x + Math.cos(a) * r;
    const y0 = p.y + Math.sin(a) * r;
    linePx(ctx, x0, y0, x0 + Math.cos(a + 0.4) * (3 + rand(seed, f, i + 500) * 5), y0 + Math.sin(a + 0.4) * (3 + rand(seed, f, i + 500) * 5), RAMP[6], 0.8);
  }
  sparkle(ctx, p.x, p.y, Math.round(r) + 1, RAMP[7], RAMP[6], 0.5 + 0.4 * k);
}

function drawChargePool(ctx, project, t, feet, seed) {
  const k = seg(t, CHARGE_START, THROW);
  if (k <= 0) return;
  groundDisc(ctx, project, feet, 15, {
    step: 2,
    alphaAt: (u) => 0.06 + 0.22 * k * (1 - u) * (0.7 + 0.3 * Math.sin(t * 18)),
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 7) > 0.6 ? RAMP[3] : RAMP[2]),
  });
  groundRing(ctx, project, feet, { radius: 14, color: RAMP[3], alpha: 0.28 * k });
}

function drawThrowFlick(ctx, project, age, launch, seed) {
  const p = projectWorld(project, launch);
  const k = 1 - clamp(age / 0.14);
  if (k <= 0) return;
  sparkle(ctx, p.x, p.y, 2 + Math.round(4 * k), RAMP[7], RAMP[6], k);
  glowPx(ctx, p.x, p.y, 12 + 10 * k, RAMP[4], 0.4 * k);
  for (let i = 0; i < 7; i++) {
    const a = rand(seed, i, 11) * TAU;
    const sp = randRange(seed, i, 12, 20, 60);
    const d = sp * age;
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d * 0.7 + 60 * age * age;
    style(ctx, k > 0.4 ? RAMP[6] : RAMP[3], k * 0.9);
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
}

// ---- drawing: fireball --------------------------------------------------------------------------

function fireballSprite(seed, t) {
  const f = Math.floor(t * 30);
  const pixels = [];
  // tail along local -x
  const tail = 9 + Math.round(rand(seed, f, 1) * 5);
  for (let i = 2; i <= tail; i++) {
    const taper = 1 - i / tail;
    const w = Math.round(taper * 2.4);
    for (let j = -w; j <= w; j++) {
      if (Math.abs(j) === w && rand(seed, f, i * 7 + j + 40) > 0.55) continue;
      const hot = 1 - i / tail;
      pixels.push([-i, j, hot > 0.55 ? RAMP[6] : hot > 0.28 ? RAMP[5] : RAMP[3], 0.85]);
    }
  }
  // stray embers behind the tail
  for (let i = 0; i < 3; i++) {
    if (rand(seed, f, i, 9) > 0.5) continue;
    pixels.push([-tail - 1 - Math.round(rand(seed, f, i, 10) * 4), Math.round((rand(seed, f, i, 11) - 0.5) * 5), RAMP[4], 0.7]);
  }
  // core
  for (let dx = -4; dx <= 4; dx++) {
    for (let dy = -4; dy <= 4; dy++) {
      const d = Math.hypot(dx, dy);
      if (d > 4.2) continue;
      const c = d < 1.1 ? RAMP[7] : d < 2.2 ? RAMP[6] : d < 3.2 ? RAMP[5] : RAMP[4];
      pixels.push([dx, dy, c, 1]);
    }
  }
  return pixels;
}

function drawFireball(ctx, project, t, anchors, seed) {
  const f = flightAt(anchors, t);
  if (!f) return;
  const p = projectWorld(project, f.world);
  // trail: emitted at fixed times, so every point stays at the space it was shed into
  for (let te = THROW; te < t; te += TRAIL_STEP) {
    const age = t - te;
    if (age <= 0 || age > 0.5) continue;
    const tf = flightAt(anchors, te);
    if (!tf) continue;
    const q = projectWorld(project, tf.world);
    const fade = 1 - age / 0.5;
    style(ctx, age < 0.16 ? RAMP[5] : age < 0.32 ? RAMP[2] : "#3a2b33", fade * 0.65);
    ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
    if (rand(seed, Math.floor(te * 1000), 3) > 0.6) {
      style(ctx, "#241f2d", fade * 0.4);
      ctx.fillRect(Math.round(q.x + 1), Math.round(q.y - 1 - age * 8), 1, 1);
    }
  }
  // camera-facing core, rotated to the projected flight direction
  const angle = screenHeading(project, anchors, t) ?? 0;
  glowPx(ctx, p.x, p.y, 16, RAMP[4], 0.24);
  glowPx(ctx, p.x, p.y, 8, RAMP[6], 0.4);
  orientedSprite(ctx, p.x, p.y, angle, fireballSprite(seed, t), 1);
  sparkle(ctx, p.x, p.y, 3, RAMP[7], RAMP[6], 0.9);
}

function drawFireballShadow(ctx, project, t, anchors, seed) {
  const f = flightAt(anchors, t);
  if (!f) return;
  const z = f.world.z;
  const shrink = clamp(1 - z / 150, 0.35, 1);
  // the ground shadow is a world-space disc (the oblique projection turns it into an ellipse on screen)
  groundDisc(ctx, project, f.ground, 3 + 4 * shrink, {
    step: 1,
    alphaAt: (u) => (0.3 + 0.18 * shrink) * (1 - u * 0.65),
    colorAt: () => "#0b0a10",
  });
  // warm bounce light pooling on the floor below the ball
  groundDisc(ctx, project, f.ground, 7 + 5 * shrink, {
    step: 2,
    alphaAt: (u) => 0.1 * shrink * (1 - u),
    colorAt: () => RAMP[2],
  });
  // tiny soot flecks
  for (let i = 0; i < 3; i++) {
    if (rand(seed, Math.floor(t * 30), i, 12) > 0.5) continue;
    const a = rand(seed, i, 13) * TAU;
    const d = 3 + rand(seed, i, 14) * 4;
    worldPx(ctx, project, { x: f.ground.x + Math.cos(a) * d, y: f.ground.y + Math.sin(a) * d, z: 0 }, "#241f2d", 0.4);
  }
}

// ---- drawing: blast + scorch --------------------------------------------------------------------

function drawBlast(ctx, project, t, anchors, seed) {
  const age = t - HIT;
  if (age < 0 || age > 1.5) return;
  const p = projectWorld(project, anchors.hit);
  const punch = 1 - smooth(0, 0.12, age);
  // white flash
  if (punch > 0.02) {
    disc(ctx, p.x, p.y, 3 + 13 * punch, RAMP[7], 0.55 * punch);
    glowPx(ctx, p.x, p.y, 18 + 14 * punch, RAMP[6], 0.5 * punch);
    glowPx(ctx, p.x, p.y, 30 + 12 * punch, RAMP[5], 0.22 * punch);
  }
  // fire ring expanding in screen space, centred on the hit anchor
  const rq = clamp(age / 0.34);
  if (rq < 1) {
    const rr = 5 + 30 * ease.outCubic(rq);
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.72, rq < 0.3 ? RAMP[7] : RAMP[5], 1 - rq);
    ellipseRing(ctx, p.x, p.y, rr * 0.78, rr * 0.56, RAMP[3], (1 - rq) * 0.8);
    if (rq < 0.16) glowPx(ctx, p.x, p.y, rr + 10, RAMP[4], 0.3 * (1 - rq / 0.16));
  }
  // fire puffs thrown out in 3D (world x/y ground, z up), cooling as they rise
  const N = 22;
  for (let i = 0; i < N; i++) {
    const life = randRange(seed, i, 21, 0.28, 0.7);
    if (age > life) continue;
    const a = rand(seed, i, 22) * TAU;
    const phi = randRange(seed, i, 23, 0.15, 1.15);
    const sp = randRange(seed, i, 24, 35, 120);
    const h = Math.cos(phi) * sp;
    const v = Math.sin(phi) * sp;
    const wx = anchors.hit.x + Math.cos(a) * h * age;
    const wy = anchors.hit.y + Math.sin(a) * h * age;
    const wz = anchors.hit.z + v * age - 180 * age * age;
    const q = projectWorld(project, { x: wx, y: wy, z: Math.max(0, wz) });
    const u = age / life;
    const c = u < 0.25 ? RAMP[7] : u < 0.5 ? RAMP[5] : u < 0.75 ? RAMP[3] : RAMP[1];
    style(ctx, c, 1 - u * 0.8);
    ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
    if (u < 0.45) glowPx(ctx, q.x, q.y, 4 + 4 * (1 - u), RAMP[4], 0.18 * (1 - u));
  }
  // sparks (fast, gravity)
  for (let i = 0; i < 16; i++) {
    const life = randRange(seed, i, 31, 0.4, 0.9);
    if (age > life) continue;
    const a = rand(seed, i, 32) * TAU;
    const sp = randRange(seed, i, 33, 60, 170);
    const v = randRange(seed, i, 34, 20, 90);
    const x = p.x + Math.cos(a) * sp * age;
    const y = p.y + Math.sin(a) * sp * age * 0.72 + 150 * age * age - v * age * 0.3;
    const u = age / life;
    style(ctx, u < 0.4 ? RAMP[7] : u < 0.7 ? RAMP[5] : RAMP[3], 1 - u * u);
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  // smoke column rising from the hit point
  for (let i = 0; i < 10; i++) {
    const t0 = 0.1 + rand(seed, i, 41) * 0.18;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(seed, i, 42, 0.6, 1.1);
    if (a > life) continue;
    const u = a / life;
    const wx = anchors.hit.x + (rand(seed, i, 43) - 0.5) * 16 + Math.sin(a * 3 + i) * 2;
    const wy = anchors.hit.y + (rand(seed, i, 44) - 0.5) * 10;
    const wz = anchors.hit.z + 8 + a * (22 + i * 2);
    const q = projectWorld(project, { x: wx, y: wy, z: wz });
    const c = u < 0.4 ? "#4a3f4a" : "#2a2430";
    style(ctx, c, (1 - u) * 0.55);
    ctx.fillRect(Math.round(q.x), Math.round(q.y), 1 + (u < 0.3 ? 1 : 0), 1);
    if (u < 0.5) {
      style(ctx, "#3a3340", (1 - u) * 0.35);
      ctx.fillRect(Math.round(q.x) + 1, Math.round(q.y) + 1, 1, 1);
    }
  }
  // last embers drifting off the target feet
  for (let i = 0; i < 6; i++) {
    const t0 = 0.25 + rand(seed, i, 51) * 0.5;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(seed, i, 52, 0.4, 0.8);
    if (a > life) continue;
    const u = a / life;
    const wx = anchors.targetFeet.x + (rand(seed, i, 53) - 0.5) * 18;
    const wy = anchors.targetFeet.y + (rand(seed, i, 54) - 0.5) * 12;
    const wz = 2 + a * (20 + i * 3);
    const q = projectWorld(project, { x: wx, y: wy, z: wz });
    style(ctx, u < 0.5 ? RAMP[4] : RAMP[2], 1 - u);
    ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
  }
}

function drawScorch(ctx, project, t, anchors, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const fade = 1 - smooth(0.85, 1.45, age); // fully faded by HIT+1.45s (2.86s), before the 2.9s sample end
  if (fade <= 0.02) return;
  const feet = anchors.targetFeet;
  const grow = ease.outCubic(clamp(age / 0.1));
  groundDisc(ctx, project, feet, 6 + 13 * grow, {
    step: 2,
    alphaAt(u) {
      const rim = 1 - smooth(0.55, 1.0, u);
      return clamp((0.35 + 0.4 * rim) * fade);
    },
    colorAt(u, wx, wy) {
      const n = rand(seed, Math.round(wx), Math.round(wy), 61);
      if (n > 0.82) return "#241f2d";
      return n > 0.45 ? "#16131c" : "#0b0a10";
    },
  });
  // cooling ember cracks
  const heat = 1 - smooth(0.05, 0.85, age);
  if (heat > 0.02) {
    for (let i = 0; i < 9; i++) {
      const a = rand(seed, i, 62) * TAU;
      const d = (6 + 13 * grow) * Math.sqrt(rand(seed, i, 63));
      const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
      style(ctx, heat > 0.55 ? RAMP[3] : RAMP[2], heat * (0.5 + 0.5 * rand(seed, i, 64)));
      ctx.fillRect(Math.round(q.x), Math.round(q.y), rand(seed, i, 65) > 0.5 ? 2 : 1, 1);
    }
  }
}

function drawBlastShock(ctx, project, t, anchors) {
  const age = t - HIT;
  if (age < 0 || age > 0.42) return;
  const u = clamp(age / 0.42);
  const r = 4 + 72 * ease.outCubic(u);
  groundRing(ctx, project, anchors.targetFeet, { radius: r, color: RAMP[4], alpha: (1 - u) * 0.9, thickness: 2 });
  groundRing(ctx, project, anchors.targetFeet, { radius: r * 0.82, color: RAMP[5], alpha: (1 - u) * 0.5 });
}

// ---- sample contract ---------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times are clamped to the first frame; the end of the timeline is an empty frame by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = options.facing ?? { x: 1, y: 0 };
  const resolveAnchor = options.resolveAnchor;

  const anchors = castAnchors(resolveAnchor, facing);
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  if (time >= CHARGE_START && time < THROW + 0.05) {
    const feet = anchorOf(resolveAnchor, "caster", "feet", time, { x: 0, y: 0, z: 0 });
    items.push({
      id: "fireball-charge-pool",
      layer: "ground",
      groundPoint: { x: feet.x, y: feet.y },
      draw(ctx, project) {
        drawChargePool(ctx, project, time, feet, seed);
      },
    });
  }
  if (time >= THROW && time < HIT) {
    const f = flightAt(anchors, time);
    items.push({
      id: "fireball-shadow",
      layer: "ground",
      groundPoint: f.ground,
      draw(ctx, project) {
        drawFireballShadow(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + 0.42) {
    items.push({
      id: "blast-shock",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      draw(ctx, project) {
        drawBlastShock(ctx, project, time, anchors);
      },
    });
  }
  if (time >= HIT && time < HIT + 1.7) {
    items.push({
      id: "blast-scorch",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      draw(ctx, project) {
        drawScorch(ctx, project, time, anchors, seed);
      },
    });
  }

  // ---- world layer ------------------------------------------------------------------------------
  if (time >= CHARGE_START && time < THROW) {
    const hand = chargeHand(resolveAnchor, time, facing);
    items.push({
      id: "fireball-charge",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      actor: "caster",
      relativeOrder: 1, // drawn after the caster sprite: the gathered fire is in front of the hand
      draw(ctx, project) {
        drawChargeOrb(ctx, project, time, hand, seed);
      },
    });
  }
  if (time >= THROW && time < THROW + 0.16) {
    items.push({
      id: "throw-flick",
      layer: "world",
      groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawThrowFlick(ctx, project, time - THROW, anchors.launch, seed);
      },
    });
  }
  if (time >= THROW && time < HIT) {
    const f = flightAt(anchors, time);
    items.push({
      id: "fireball",
      layer: "world",
      groundPoint: f.ground,
      draw(ctx, project) {
        drawFireball(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT && time < BLAST_END) {
    items.push({
      id: "blast-flame",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: 1, // the blast wraps around the target sprite: drawn after it
      draw(ctx, project) {
        drawBlast(ctx, project, time, anchors, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx fireball-throw chain, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ chargeStart: CHARGE_START, throwT: THROW, fly: FLY, hitT: HIT, blastEnd: BLAST_END, duration: DURATION, arc: ARC, trailStep: TRAIL_STEP }),
  castAnchors,
  flightAt,
  chargeHand,
  stateAt,
  screenHeading,
});