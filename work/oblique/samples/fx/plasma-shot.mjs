// Sample — Pixelfx projectiles/plasma-shot, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/plasma-shot.js` at 5294518c (vendored copy under
// ../vendor/pixelfx/; MIT, upstream adapts Sprite Fusion's energy-orb recipe). Beats kept (this is an upstream
// *loop*): a glowing green plasma blob whose core churns with hot knots, whose skin crackles with corona arcs, and
// whose tail necks into droplets that tear off, cool and wink out behind it; an ion streak ripples in the air it
// flew through. Upstream cycle 0.8 s.
//
// Oblique rebuild (FE class — flying-projectile loop):
//   * the 0.8 s cycle is filled by THREE staggered instances: instance k lives at local time
//     `(loopMs + offset_k) mod 800` (offsets 0 / 267 / 533 whole ms), is born at the captured launch hand at local 0
//     (spawn flash), crosses the captured launch -> hit arc during the first 0.6 s, and explodes on the captured hit
//     point during the last 0.2 s. With 3 staggered bodies there is always at least one in the air, so the wrap is
//     covered by the spawn/impact flashes and never shows a hole;
//   * the loop time is quantised to whole milliseconds and reduced modulo 800 (`loopTime`), and every phase —
//     instance local, core-knot churn, corona hash, droplet ages — is derived from that integer, so
//     `frameAt(t)` === `frameAt(t + duration)` bit for bit (and negative t normalises);
//   * the body is a camera-facing sprite rotated to the *projected* flight direction: the core is a field of
//     churning hot knots, the skin is a compact field that tapers/necks into the tail droplets, the tail is thick
//     and hot where it leaves the body and cools to a point, the corona arcs are re-randomised per 30-fps frame but
//     keyed to the loop-local frame, so they are periodic too;
//   * ground shadows + green bounce light under each flying instance, and a small green impact flash/ring exactly
//     on the captured hit point at the end of each instance's cycle.

import {
  TAU,
  clamp,
  fitPalette,
  lerp,
  mixHex,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  smooth,
} from "../lib/math.mjs";
import {
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  orientedSprite,
  px,
  sparkle,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/projectiles/plasma-shot.js";

export const id = "plasma-shot";
export const name = "等离子球";
export const referenceEffectId = "pixelfx:projectiles/plasma-shot";
export const duration = 0.8;
export const loop = true;
export const defaultSeed = 3;
export const description =
  "飞行等离子球循环（上游 0.8s 周期）：核内热结翻涌 + 表皮电弧 + 尾部缩颈液滴冷却 + 残余离子尾迹；3 个错相实例（整毫秒偏移 0/267/533）从捕获手部飞向捕获受击点，出生闪光与命中闪光掩盖接缝，本体按投影飞行方向旋转。";

export const keyframes = Object.freeze([
  { t: 0.06, label: "实例在手中点燃（出生闪光）" },
  { t: 0.18, label: "核内热结翻涌" },
  { t: 0.3, label: "表皮电弧 / 离子尾迹" },
  { t: 0.48, label: "尾部缩颈液滴冷却" },
  { t: 0.62, label: "命中闪光（固定捕获受击点）" },
  { t: 0.76, label: "下一个实例接替 / 循环接缝" },
]);

// ---- timeline / loop ----------------------------------------------------------------------------
const DUR = duration;
const DUR_MS = Math.round(DUR * 1000); // 800
const INSTANCE_COUNT = 3;
const INSTANCE_MS = DUR_MS / INSTANCE_COUNT; // 266.666… — offsets rounded to whole ms per instance
const INSTANCE_OFFSETS_MS = Object.freeze(
  Array.from({ length: INSTANCE_COUNT }, (_, k) => Math.round((k * DUR_MS) / INSTANCE_COUNT)),
);
const FLIGHT_MS = 600; // each instance flies for 0.60 s of the cycle
const HIT_TAIL_MS = DUR_MS - FLIGHT_MS; // last 0.20 s: impact flash on the captured hit point
const SPAWN_TAIL_MS = 120; // first 0.12 s: spawn flash at the captured launch hand
const LAUNCH_LOCAL = 0; // fixed capture times (effect-local seconds)
const HIT_LOCAL = FLIGHT_MS / 1000; // 0.6
const ARC = 7; // extra world z at the middle of the instance arc
const WEAVE_LAT = 2.5; // tiny lateral weave (also makes the 8 facings rotate the flight visibly)
const BODY_RADIUS = 6; // upstream `size` option, in design pixels of the local sprite
const BALL_COUNT = 3; // hot knots churning in the core
const DROPLET_SLOTS = 5;
const CORONA_COUNT = 3;

/** Loop-safe frame time: whole-millisecond quantisation + modulo, so frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { ms: q, time: q / 1000, phase: q / DUR_MS };
}

/** Integer local time (ms) of instance `index` at effect-local t: strict modulo of the loop period. */
export function instanceLocalMs(t, index) {
  const { ms } = loopTime(t);
  const k = ((index % INSTANCE_COUNT) + INSTANCE_COUNT) % INSTANCE_COUNT;
  return (ms + INSTANCE_OFFSETS_MS[k]) % DUR_MS;
}

// ---- palette: the upstream default plasma ramp --------------------------------------------------
const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#061a1c", "#0b3b34", "#0f6a4a", "#18a05a", "#3fd46a", "#8cf57e", "#d6ffc4", "#ffffff"];
const PLASMA = fitPalette(REF_PALETTE, 8);
const WHITE = "#ffffff";
const PLASMA_GLOW = mixHex(PLASMA[4], PLASMA[6], 0.45);
const SPARK_RAMP = Object.freeze([WHITE, PLASMA[6], PLASMA[5], PLASMA[3]]);

export const palettes = Object.freeze({ plasma: PLASMA, glow: PLASMA_GLOW, sparks: SPARK_RAMP });

// ---- anchors (captured once at fixed local times) -----------------------------------------------
const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 10 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 13 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });

/**
 * Capture the flying blob's committed path once: launch = caster hand at local 0, hit = target chest at local 0.6.
 * Both anchors are looked up at fixed effect-local times, so scrubbing to any t rebuilds the same arc.
 */
export function captureAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  return {
    launch: anchorOf(resolveAnchor, "caster", "hand", LAUNCH_LOCAL, fallbackHand(facing)),
    hit: anchorOf(resolveAnchor, "target", "hit", HIT_LOCAL, fallbackHit(facing)),
    hitFeet: anchorOf(resolveAnchor, "target", "feet", HIT_LOCAL, fallbackFeet(facing)),
  };
}

/** Anchor capture under its contract name (the loop captures one launch/hit pair at fixed local times). */
export const castAnchors = captureAnchors;

/** Normalised travel progress of one instance from its integer local millisecond. */
export function progressAt(localMs) {
  return clamp(localMs / FLIGHT_MS);
}

/** World point of the arc at normalised progress p: world chord + own z arc + a small lateral weave. */
export function pathAt(anchors, p, facing = { x: 1, y: 0 }) {
  const q = clamp(p);
  const dx = anchors.hit.x - anchors.launch.x;
  const dy = anchors.hit.y - anchors.launch.y;
  const len = Math.hypot(dx, dy) || 1;
  const right = rightOf({ x: dx / len, y: dy / len });
  const lateral = WEAVE_LAT * Math.sin(q * TAU * 2) * Math.sin(Math.PI * q);
  return {
    x: lerp(anchors.launch.x, anchors.hit.x, q) + right.x * lateral,
    y: lerp(anchors.launch.y, anchors.hit.y, q) + right.y * lateral,
    z: lerp(anchors.launch.z, anchors.hit.z, q) + ARC * Math.sin(Math.PI * q),
  };
}

/** Pure description of every instance at effect-local t (draw code + acceptance suite share the same data). */
export function instancesAt(t, options = {}) {
  const facing = options.facing ?? { x: 1, y: 0 };
  const anchors = captureAnchors(options.resolveAnchor, facing);
  const out = [];
  for (let k = 0; k < INSTANCE_COUNT; k += 1) {
    const localMs = instanceLocalMs(t, k);
    const inFlight = localMs < FLIGHT_MS;
    const p = progressAt(localMs);
    out.push({
      index: k,
      localMs,
      local: localMs / 1000,
      progress: p,
      inFlight,
      spawnAge: localMs < SPAWN_TAIL_MS ? localMs / 1000 : null,
      hitAge: inFlight ? null : (localMs - FLIGHT_MS) / 1000,
      world: inFlight ? pathAt(anchors, p, facing) : null,
      anchors,
    });
  }
  return out;
}

/** Screen-space heading of an instance's flight at its current point (what the local sprite is rotated to). */
export function screenHeading(project, anchors, localMs, facing = { x: 1, y: 0 }) {
  const p = progressAt(localMs);
  const p0 = project(pathAt(anchors, p, facing));
  const p1 = project(pathAt(anchors, Math.min(1, p + 0.02), facing));
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  if (Math.hypot(dx, dy) < 1e-6) return 0;
  return Math.atan2(dy, dx);
}

// ---- the churning core: three hot knots, own speeds, periodic in the loop ------------------------
const KNOT_SPEEDS = Object.freeze([2, -3, 5]);
const KNOT_PHASE = Object.freeze([0, TAU / 3, (2 * TAU) / 3]);

/** Local-space centre of the three hot knots at an instance's integer local ms (periodic over 800 ms). */
export function coresOf(localMs, seed = defaultSeed, index = 0) {
  const S = sanitizeSeed(seed, defaultSeed);
  const w = (TAU * localMs) / DUR_MS;
  return KNOT_SPEEDS.map((speed, i) => {
    const a = w * speed + KNOT_PHASE[i];
    const d = BODY_RADIUS * (0.5 + 0.1 * Math.sin(w * 3 + i * 2));
    return {
      i,
      x: Math.cos(a) * d - 0.4,
      y: Math.sin(a) * d * 0.8,
      r: BODY_RADIUS * 0.32,
      core: 1,
      heat: 1 + 0.2 * rand(S, localMs, i + 21),
    };
  });
}

/**
 * Tail droplets: each slot is born at a fixed loop phase, clings to the neck, is torn off and cools as it recedes.
 * Returned data is pure local-space geometry; the sprite builder colours it by `cool`.
 */
export function dropletsOf(localMs, seed = defaultSeed, index = 0) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let j = 0; j < DROPLET_SLOTS; j += 1) {
    const birth = Math.round((j / DROPLET_SLOTS) * DUR_MS);
    const ageMs = (((localMs - birth) % DUR_MS) + DUR_MS) % DUR_MS;
    const lifeMs = 300 + Math.round(rand(S, j, 31) * 180);
    if (ageMs > lifeMs) continue;
    const age = ageMs / 1000;
    const k = clamp(ageMs / lifeMs);
    const pull = 450 + rand(S, j, 32) * 350;
    out.push({
      slot: j,
      age,
      ageMs,
      life: lifeMs / 1000,
      cool: k,
      x: -BODY_RADIUS * 2.9 - 0.5 * pull * age * age - rand(S, j, 33) * 16 * age,
      y: Math.sin((TAU * localMs) / DUR_MS * 2 - 5.4 + age * 12) * 2 + randRange(S, j, 34, -30, 30) * age * (0.4 + age),
      r: BODY_RADIUS * (0.3 + rand(S, j, 35) * 0.18) * (1 - k * 0.6),
      heat: 0.97 * (1 - k * 0.75),
      core: Math.sqrt(Math.max(0, 1 - k * 1.3) * 7 * 0.3) / (BODY_RADIUS * 0.3),
    });
  }
  return out;
}

/** The ion streak left in the air behind the blob (local -x), rippling and cooling in steps. */
export function streakOf(localMs) {
  const w = (TAU * localMs) / DUR_MS;
  const T0 = -BODY_RADIUS * 3.2;
  const out = [];
  for (let x = T0; x > T0 - 44; x -= 1) {
    const u = (T0 - x) / 44;
    out.push({
      x,
      y: Math.sin(x * 0.2 + w * 2) * (0.3 + u * 1.8),
      color: u < 0.2 ? PLASMA[6] : u < 0.45 ? PLASMA[5] : PLASMA[4],
      alpha: u < 0.55 ? 1 : (1 - u) / 0.45,
    });
  }
  return out;
}

/** Jagged corona arcs leaping off the skin and back, re-randomised per loop-local 30-fps frame. */
export function arcsOf(localMs, seed = defaultSeed, index = 0) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fr = Math.floor((localMs * 30) / 1000 + 1e-6);
  const out = [];
  for (let j = 0; j < CORONA_COUNT; j += 1) {
    const g = { v: (i) => rand(S, fr * 7 + j * 31 + i, index + 51) };
    const a0 = randRange(S, fr + j * 3, index + 52, -2.3, 2.3);
    const span = randRange(S, fr + j * 5, index + 53, 0.45, 0.9) * (rand(S, fr + j, index + 54) < 0.5 ? -1 : 1);
    const hgt = randRange(S, fr + j * 7, index + 55, 1.5, 3.5);
    const pts = [];
    for (let i = 0; i <= 6; i += 1) {
      const a = a0 + (span * i) / 6;
      const rr = BODY_RADIUS + 0.6 + hgt * Math.sin((Math.PI * i) / 6) + (i % 6 ? g.v(i) * 1 - 0.5 : 0);
      pts.push({ x: Math.cos(a) * rr - 0.4, y: Math.sin(a) * rr * 0.92 });
    }
    out.push({ j, pts, color: j ? PLASMA[5] : PLASMA[6], tip: pts[3] });
  }
  return out;
}

/**
 * Local-space sprite of the plasma blob at an integer local ms: +x is the flight direction. The skin comes from a
 * compact field of balls (body + churning knots + tapering tail + necked droplets) so the tail and droplets neck
 * cleanly; the hot bands inside come from the body/knots only.
 */
export function bodySprite(localMs, seed = defaultSeed, index = 0) {
  const S = sanitizeSeed(seed, defaultSeed);
  const balls = [{ x: 0, y: 0, r: BODY_RADIUS, h: 1, core: 0.8 }];
  for (const knot of coresOf(localMs, S, index)) balls.push({ x: knot.x, y: knot.y, r: knot.r, h: 1, core: 1 });
  // the tail: thick and hot where it leaves the body, tapering and cooling to a point
  const w = (TAU * localMs) / DUR_MS;
  for (let i = 1; i <= 6; i += 1) {
    const x = -BODY_RADIUS * (0.5 + i * 0.42);
    const wag = Math.sin(w * 2 - i * 0.9) * (0.3 + i * 0.28);
    const r = BODY_RADIUS * (0.62 - i * 0.08);
    balls.push({ x, y: wag, r, h: 0.96 - i * 0.05, core: Math.sqrt((5.2 - i * 0.65) * 0.3) / r });
  }
  for (const drop of dropletsOf(localMs, S, index)) balls.push({ x: drop.x, y: drop.y, r: drop.r, h: drop.heat, core: drop.core });

  const pixels = [];
  for (let dy = -10; dy <= 10; dy += 1) {
    for (let dx = -30; dx <= 9; dx += 1) {
      let f = 0;
      let heat = 0;
      let hh = 0;
      for (const b of balls) {
        const ddx = dx - b.x;
        const ddy = dy - b.y;
        const d2 = ddx * ddx + ddy * ddy;
        const q = d2 / (4 * b.r * b.r);
        if (q < 1) {
          const c = ((1 - q) * (1 - q)) / 0.5625;
          f += c;
          heat += c * b.h;
        }
        if (b.core) hh += (b.core * b.core * b.r * b.r) / (d2 + 0.3);
      }
      if (f < 1) continue;
      const lvl = hh > 10 ? 7 : hh > 4.6 ? 6 : hh > 2.2 ? 5 : f > 1.4 ? 4 : 3;
      const cap = Math.round(2 + (heat / f) * 5.4);
      const c = PLASMA[Math.max(2, Math.min(dx > BODY_RADIUS * 0.3 && lvl < 5 ? lvl + 1 : lvl, cap))];
      pixels.push([dx, dy, c, 1]);
    }
  }
  // the ion streak behind it, cooling in steps
  for (const p of streakOf(localMs)) pixels.push([p.x, p.y, p.color, p.alpha]);
  // the corona: jagged arcs + rays flickering round the rim, new every loop-local 30-fps frame
  for (const arc of arcsOf(localMs, S, index)) {
    for (let i = 0; i < arc.pts.length - 1; i += 1) {
      const a = arc.pts[i];
      const b = arc.pts[i + 1];
      const steps = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y)));
      for (let s = 0; s <= steps; s += 1) {
        pixels.push([lerp(a.x, b.x, s / steps), lerp(a.y, b.y, s / steps), arc.color, 1]);
      }
    }
    pixels.push([arc.tip.x, arc.tip.y, WHITE, 1]);
  }
  for (let j = 0; j < 4; j += 1) {
    const a = randRange(S, frOf(localMs) + j * 11, index + 71, -2.2, 2.2);
    const l = randRange(S, frOf(localMs) + j * 13, index + 72, 1.5, 4);
    const r0 = BODY_RADIUS + 1;
    const x0 = Math.cos(a) * r0 - 0.4;
    const y0 = Math.sin(a) * r0 * 0.92;
    const steps = Math.max(1, Math.round(l));
    for (let s = 0; s <= steps; s += 1) {
      pixels.push([x0 + Math.cos(a) * l * (s / steps), y0 + Math.sin(a) * l * (s / steps), j % 2 ? PLASMA[4] : PLASMA[5], 1]);
    }
  }
  return pixels;
}

const frOf = (localMs) => Math.floor((localMs * 30) / 1000 + 1e-6);

// ---- drawing: one instance ----------------------------------------------------------------------

function drawBody(ctx, project, instance, seed) {
  const anchors = instance.anchors;
  const p = project(instance.world);
  const angle = screenHeading(project, anchors, instance.localMs);
  const pulse = 0.85 + 0.15 * Math.sin((TAU * instance.localMs) / DUR_MS * 4);
  const spawn = instance.spawnAge !== null ? 1 - clamp(instance.spawnAge / (SPAWN_TAIL_MS / 1000)) : 0;
  // light: a big soft pool, a hot heart that pulses with the churn, a point on every droplet
  glowPx(ctx, p.x, p.y, 15, PLASMA[3], 0.32 * pulse * (1 - spawn * 0.4));
  glowPx(ctx, p.x, p.y, 8, PLASMA[4], 0.3 * pulse);
  orientedSprite(ctx, p.x, p.y, angle, bodySprite(instance.localMs, seed, instance.index), 1);
  sparkle(ctx, p.x, p.y, 2, WHITE, PLASMA[6], 0.8);
}

function drawSpawnFlash(ctx, project, instance, seed) {
  const age = instance.spawnAge;
  if (age === null) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const k = 1 - clamp(age / (SPAWN_TAIL_MS / 1000));
  const at = instance.anchors.launch;
  const p = project(at);
  glowPx(ctx, p.x, p.y, 8 + 10 * k, PLASMA_GLOW, 0.4 * k);
  disc(ctx, p.x, p.y, 1.2 + 3.2 * k, PLASMA[6], 0.85 * k);
  disc(ctx, p.x, p.y, 0.8 + 1.6 * k, WHITE, 0.95 * k);
  for (let i = 0; i < 6; i += 1) {
    const a = rand(S, i + instance.index * 17, 41) * TAU;
    const sp = randRange(S, i + instance.index * 17, 42, 14, 44) * age;
    px(ctx, p.x + Math.cos(a) * sp, p.y + Math.sin(a) * sp * 0.8, i % 2 ? PLASMA[5] : SPARK_RAMP[1], k * 0.8);
  }
}

function drawImpact(ctx, project, instance, seed) {
  const age = instance.hitAge;
  if (age === null) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const life = HIT_TAIL_MS / 1000;
  const u = clamp(age / life);
  const p = project(instance.anchors.hit);
  const punch = 1 - smooth(0, 0.08, age);
  if (punch > 0.02) {
    disc(ctx, p.x, p.y, 2 + 9 * punch, PLASMA[7], 0.65 * punch);
    disc(ctx, p.x, p.y, 1.4 + 6 * punch, PLASMA[4], 0.95 * punch);
    disc(ctx, p.x, p.y, 0.8 + 2.6 * punch, WHITE, 1);
    glowPx(ctx, p.x, p.y, 14 + 10 * punch, PLASMA_GLOW, 0.5 * punch);
  }
  const rq = clamp(age / 0.2);
  if (rq < 1) {
    const rr = 3 + 16 * rq;
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.72, rq < 0.35 ? PLASMA[6] : PLASMA[4], 1 - rq);
  }
  for (let i = 0; i < 10; i += 1) {
    const life2 = randRange(S, i, 51, 0.1, life * 0.9);
    if (age > life2) continue;
    const u2 = age / life2;
    const a = rand(S, i, 52) * TAU;
    const sp = randRange(S, i, 53, 40, 120);
    const up = randRange(S, i, 54, 0, 40);
    px(ctx, p.x + Math.cos(a) * sp * age, p.y + Math.sin(a) * sp * age * 0.7 - up * age + 100 * age * age, u2 < 0.5 ? WHITE : SPARK_RAMP[2], 1 - u2);
  }
  sparkle(ctx, p.x, p.y, 2 + Math.round(3 * punch), WHITE, PLASMA[6], punch);
}

// ---- drawing: ground shadows / bounce light / impact ring ---------------------------------------

function drawGround(ctx, project, instances, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const instance of instances) {
    if (instance.inFlight) {
      const world = instance.world;
      const shrink = clamp(1 - world.z / 90, 0.3, 1);
      groundDisc(ctx, project, { x: world.x, y: world.y }, 2.4 + 4.2 * shrink, {
        step: 1,
        alphaAt: (u) => (0.26 + 0.16 * shrink) * (1 - u * 0.6),
        colorAt: () => "#0b0a10",
      });
      groundDisc(ctx, project, { x: world.x, y: world.y }, 6 + 4 * shrink, {
        step: 2,
        alphaAt: (u) => 0.1 * shrink * (1 - u),
        colorAt: () => PLASMA[2],
      });
      for (let i = 0; i < 2; i += 1) {
        if (rand(S, instance.index, frOf(instance.localMs) + i) > 0.5) continue;
        const a = rand(S, instance.index, i + 61) * TAU;
        const d = 2 + rand(S, instance.index, i + 62) * 4;
        const q = project({ x: world.x + Math.cos(a) * d, y: world.y + Math.sin(a) * d, z: 0 });
        px(ctx, q.x, q.y, PLASMA[3], 0.45);
      }
    } else {
      const age = instance.hitAge;
      const u = clamp(age / (HIT_TAIL_MS / 1000));
      const feet = instance.anchors.hitFeet;
      const r = 3 + 18 * u;
      groundRing(ctx, project, feet, { radius: r, color: u < 0.4 ? PLASMA[4] : PLASMA[3], alpha: (1 - u) * 0.8 });
      groundDisc(ctx, project, feet, 4 + 9 * u, {
        step: 2,
        alphaAt: (v) => 0.28 * (1 - v) * (1 - u),
        colorAt: (v, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 63) > 0.7 ? PLASMA[3] : "#16131c"),
      });
    }
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + duration))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = options.facing ?? { x: 1, y: 0 };
  const instances = instancesAt(t, { seed, facing, resolveAnchor: options.resolveAnchor });
  const anchors = instances[0].anchors;
  const items = [
    {
      id: "plasma-ground",
      layer: "ground",
      groundPoint: { x: anchors.hitFeet.x, y: anchors.hitFeet.y },
      draw(ctx, project) {
        drawGround(ctx, project, instances, seed);
      },
    },
  ];

  for (const instance of instances) {
    const { index } = instance;
    if (instance.inFlight) {
      items.push({
        id: `plasma-body-${index}`,
        layer: "world",
        groundPoint: { x: instance.world.x, y: instance.world.y },
        instanceIndex: index,
        local: instance.local,
        localMs: instance.localMs,
        progress: instance.progress,
        bodyWorld: instance.world,
        launchWorld: anchors.launch,
        hitWorld: anchors.hit,
        draw(ctx, project) {
          drawBody(ctx, project, instance, seed);
        },
      });
      if (instance.spawnAge !== null) {
        items.push({
          id: `plasma-spawn-${index}`,
          layer: "world",
          groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
          instanceIndex: index,
          spawnAge: instance.spawnAge,
          launchWorld: anchors.launch,
          draw(ctx, project) {
            drawSpawnFlash(ctx, project, instance, seed);
          },
        });
      }
    } else {
      items.push({
        id: `plasma-impact-${index}`,
        layer: "world",
        groundPoint: { x: anchors.hitFeet.x, y: anchors.hitFeet.y },
        instanceIndex: index,
        hitAge: instance.hitAge,
        hitWorld: anchors.hit,
        draw(ctx, project) {
          drawImpact(ctx, project, instance, seed);
        },
      });
    }
  }
  // Spawn/impact flashes are appended after the bodies so the seam is always covered by a flash, never hidden.
  return items;
}

/** Side-view original player (vendored pixelfx projectiles/plasma-shot, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "sky",
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

/** Screen angle the local sprite is rotated to for instance `index` at time t (draw + assertions). */
export function bodyAngleAt(project, t, index, options = {}) {
  const facing = options.facing ?? { x: 1, y: 0 };
  const anchors = captureAnchors(options.resolveAnchor, facing);
  const localMs = instanceLocalMs(t, index);
  if (localMs >= FLIGHT_MS) return null;
  return screenHeading(project, anchors, localMs, facing);
}

/** Loop phase of effect time t (contract debug hook): ms / time / phase all derived from the integer loop time. */
export function phaseAt(t) {
  const { ms, time, phase } = loopTime(t);
  return { ms, time, phase };
}

/** Pure telemetry: loop phase, every instance, ground/impact state at t. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const { ms, time, phase } = loopTime(t);
  const anchors = captureAnchors(resolveAnchor, facing);
  const instances = instancesAt(time, { seed, facing, resolveAnchor });
  return {
    t: time,
    ms,
    phase,
    anchors,
    instances,
    bodySprites: instances.map((instance) => (instance.inFlight ? bodySprite(instance.localMs, seed, instance.index) : null)),
    cores: instances.map((instance) => coresOf(instance.localMs, seed, instance.index)),
    droplets: instances.map((instance) => dropletsOf(instance.localMs, seed, instance.index)),
    arcs: instances.map((instance) => arcsOf(instance.localMs, seed, instance.index)),
    streak: instances.map((instance) => streakOf(instance.localMs)),
  };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    loop: true,
    upstreamDuration: 0.8,
    instanceCount: INSTANCE_COUNT,
    instanceOffsetMs: INSTANCE_OFFSETS_MS,
    flightMs: FLIGHT_MS,
    hitTailMs: HIT_TAIL_MS,
    spawnTailMs: SPAWN_TAIL_MS,
    launchLocal: LAUNCH_LOCAL,
    hitLocal: HIT_LOCAL,
    arc: ARC,
    weaveLat: WEAVE_LAT,
    bodyRadius: BODY_RADIUS,
    knotCount: BALL_COUNT,
    dropletSlots: DROPLET_SLOTS,
    coronaCount: CORONA_COUNT,
  }),
  palettes,
  loopTime,
  phaseAt,
  instanceLocalMs,
  instancesAt,
  captureAnchors,
  castAnchors,
  progressAt,
  pathAt,
  screenHeading,
  bodyAngleAt,
  coresOf,
  dropletsOf,
  streakOf,
  arcsOf,
  bodySprite,
  stateAt,
});