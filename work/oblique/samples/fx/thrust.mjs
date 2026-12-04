// Sample — pixelfx melee/thrust (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/melee/thrust.js` (196x76 stage, one-shot 0.75s, 30 fps). Beats kept exactly:
// the sword is drawn back to the hip, then the blade shoots out and the point arrives at 0.07s — the upstream hit
// beat — with the 0.12s hit-stop, a bundle of streaks converging on the point, a long four-point star at the tip, a
// pierce ring shed forward, sparks, speed lines beside the bundle, and a 0.2s pull-back of the blade. The dust beats
// (take-off at 0s, point impact at 0.07s) are preserved. Palette identity is the upstream amber/gold ramp.
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * the target is staged 30 world units ahead of the caster along the selected ground facing and shoved 10 units
//     along it after the hit; the caster really lunges 10 world units along that same facing from 0.02s to the hit
//     beat and steps back by 0.72s (`scene.caster.moveAt(t, {facing})`), like the upstream LUNGE pose;
//   * the bundle of streaks is rebuilt in world space: seven 3D polylines from the captured throw hand to the
//     captured target hit point (the fixed `resolveAnchor(caster, hand, 0.07)` and `resolveAnchor(target, hit, 0.07)`
//     captures), each with its own seeded start offset and sub-beat; the centre streak is a hot 2px core, the outer
//     streaks stop a little short of the point, so the bundle converges exactly where the point arrives;
//   * the long four-point star is drawn at the captured hit point with its long arm along the projected facing
//     direction and a pierce ring shed forward along that same screen direction; the speed lines are world-space
//     dotted streaks racing along the facing beside the bundle;
//   * every capture is a single fixed-time query, so scrubbing to any frame keeps the strike line and the star at
//     the same rotated world position.
//
// Determinism: pure function of (t, seed, facing, resolveAnchor); no module state, hash random only.

import {
  TAU,
  clamp,
  ease,
  fitPalette,
  normalizeFacing,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  seg,
  smooth,
} from "../lib/math.mjs";
import {
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  pixel,
  projectWorld,
  sparkle,
  style,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/melee/thrust.js";

export const id = "thrust";
export const name = "突刺·贯点";
export const referenceEffectId = "pixelfx:melee/thrust";
export const duration = 0.75; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 4; // upstream options.seed
export const description =
  "突刺：手部射出的速度线束汇聚到一点，0.07s 命中（0.12s 停顿）+ 长四角星 + 穿刺环 + 火花/速度线，0.2s 把枪收回；斜俯视把束线做成世界坐标 3D 收束（起点=手部挂点、终点=目标命中点），施法者沿朝向突进 10 世界单位，目标编近到面前 30 并沿朝向击退 10。";

export const keyframes = Object.freeze([
  { t: 0, label: "起手·收枪于腰" },
  { t: 0.04, label: "枪尖蓄光" },
  { t: 0.07, label: "突刺命中" },
  { t: 0.13, label: "命中停顿结束" },
  { t: 0.33, label: "收枪完成" },
  { t: 0.55, label: "火花落定" },
  { t: 0.75, label: "收势" },
]);

// ---- upstream-derived timeline (s) --------------------------------------------------------------
const OUT = 0.07; // upstream OUT: the point arrives
const HIT = OUT;
const STOP = 0.12; // upstream hits[0].stop
const HOLD = 0.06; // upstream HOLD
const PULL = 0.2; // upstream PULL
const PULL_END = OUT + HOLD + PULL; // 0.33
const DURATION = 0.75;
// ---- facing-relative staging (world units) ------------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 });
const GAP = 30;
const KNOCKBACK = 10;
const LUNGE = 10; // upstream LUNGE pose advances the body; kept readable on the oblique stage
const EAST = Object.freeze({ x: 1, y: 0 });

// ---- palettes (upstream options.palette / options.sparks) ---------------------------------------
const RAMP = fitPalette(["#2a1608", "#6b3c10", "#b8701a", "#f0b42e", "#ffe27a", "#fff6cf", "#ffffff"], 8);
const SPARKS = Object.freeze(["#fff3a6", "#ffe26b", "#ff8a2a", "#f2561d"]);
const DUST = Object.freeze({ light: "#8a7f9c", body: "#5d5470", shade: "#3c3650", dust: "#6f6884" });
const WHITE = "#ffffff";

// ---- motion -------------------------------------------------------------------------------------
/** Read the ground facing from the host context `{ facing }` (also tolerates a bare unit vector). */
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalizeFacing(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalizeFacing(context);
  }
  return EAST;
}

/** Facing-relative lunge of the caster: quick 10-unit step in, hold, step back by 0.72s. */
export function casterMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = facingFrom(context);
  const forward = LUNGE * smooth(0.02, HIT, time);
  const back = LUNGE * smooth(0.42, 0.72, time);
  const reach = forward - back;
  return { x: START.x + f.x * reach, y: START.y + f.y * reach, z: 0 };
}

/** Target foot position: staged GAP ahead of the caster's start, then shoved KNOCKBACK along `facing`. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = facingFrom(context);
  const shoved = KNOCKBACK * smooth(HIT, HIT + 0.22, time);
  const reach = GAP + shoved;
  return { x: START.x + f.x * reach, y: START.y + f.y * reach, z: 0 };
}

export const scene = Object.freeze({
  caster: Object.freeze({ moveAt: casterMoveAt }),
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalizeFacing(facing ?? EAST);
  const right = rightOf(f);
  if (actor === "target") {
    const base = targetMoveAt(time, { facing: f });
    const tf = { x: -f.x, y: -f.y };
    const tright = { x: f.y, y: -f.x };
    if (hook === "feet") return { ...base };
    if (hook === "hand") {
      return { x: base.x + tf.x * 5.6 + tright.x * 2.4, y: base.y + tf.y * 5.6 + tright.y * 2.4, z: 16.2 };
    }
    return { x: base.x + tf.x * 1.2, y: base.y + tf.y * 1.2, z: 13.2 };
  }
  const base = casterMoveAt(time, { facing: f });
  if (hook === "feet") return { x: base.x, y: base.y, z: 0 };
  if (hook === "hand") return { x: base.x + f.x * 5.6 + right.x * 2.4, y: base.y + f.y * 5.6 + right.y * 2.4, z: 16.9 };
  return { x: base.x + f.x * 1.2, y: base.y + f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

/** All fixed-time captures the thrust commits to (queried once, at the upstream hit beat). */
export function capture(resolveAnchor, facing = EAST) {
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, facing);
  return Object.freeze({
    hand: Object.freeze(at("caster", "hand", HIT)),
    hit: Object.freeze(at("target", "hit", HIT)),
    targetFeet: Object.freeze(at("target", "feet", HIT)),
    casterFeet: Object.freeze(at("caster", "feet", HIT)),
    casterFeetStart: Object.freeze(at("caster", "feet", 0)),
  });
}

// ---- the strike vector & the streak bundle ------------------------------------------------------
const norm3 = (a) => {
  const l = Math.hypot(a.x, a.y, a.z ?? 0) || 1;
  return { x: a.x / l, y: a.y / l, z: (a.z ?? 0) / l };
};

export function thrustGeometry(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing);
  const cap = capture(resolveAnchor, f);
  const delta = { x: cap.hit.x - cap.hand.x, y: cap.hit.y - cap.hand.y, z: cap.hit.z - cap.hand.z };
  const length = Math.hypot(delta.x, delta.y, delta.z);
  const dir = norm3(delta);
  const dotFacing = dir.x * f.x + dir.y * f.y;
  return Object.freeze({ facing: f, right: rightOf(f), hand: cap.hand, hit: cap.hit, delta, dir, length, dotFacing, cap });
}

// Seven streaks, fanned mostly in the vertical plane (upstream y offsets -7..7, scaled to world units).
const STREAK_OFFSETS = Object.freeze([-2.6, -1.7, -0.9, 0, 0.9, 1.7, 2.6]);

/**
 * Build the seven world-space streaks from the fixed captures. Every streak shoots from a fanned start near the
 * throw hand to (almost) the captured hit point; the centre one is the hot core that lands exactly on the point.
 */
export function buildStreaks(geo, seed) {
  const { hand, hit, dir, facing } = geo;
  const right = rightOf(facing);
  return Object.freeze(
    STREAK_OFFSETS.map((off, i) => {
      const hot = off === 0;
      const fan = hot ? 0.35 : 0.5 + Math.abs(off) * 0.12;
      const start = {
        x: hand.x + right.x * off * fan - dir.x * Math.abs(off) * 0.18,
        y: hand.y + right.y * off * fan - dir.y * Math.abs(off) * 0.18,
        z: hand.z + off * 0.95,
      };
      const stopShort = hot ? 1 : randRange(seed, i, 601, 0.78, 0.98);
      const end = {
        x: start.x + (hit.x - start.x) * stopShort,
        y: start.y + (hit.y - start.y) * stopShort,
        z: start.z + (hit.z - start.z) * stopShort,
      };
      return Object.freeze({
        hot,
        start,
        end,
        length: Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z),
        t0: rand(seed, i, 602) * 0.02 + Math.abs(off) * 0.003,
        width: hot ? 2 : 1,
        stopShort,
      });
    }),
  );
}

/** Seven speed lines racing along the facing beside the bundle (fixed captures, closed-form motion). */
export function buildSpeedLines(geo, seed) {
  const { hand, dir } = geo;
  const right = rightOf(geo.facing);
  const lines = [];
  for (let i = 0; i < 10; i += 1) {
    const side = rand(seed, i, 611) < 0.5 ? -1 : 1;
    lines.push(Object.freeze({
      spawn: rand(seed, i, 612) * 0.16,
      lateral: side * randRange(seed, i, 613, 3.5, 9.5),
      rise: randRange(seed, i, 614, -2, 4),
      speed: randRange(seed, i, 615, 150, 300),
      length: randRange(seed, i, 616, 8, 22),
      life: randRange(seed, i, 617, 0.16, 0.28),
      origin: Object.freeze({
        x: hand.x + right.x * side * randRange(seed, i, 618, 1, 4),
        y: hand.y + right.y * side * randRange(seed, i, 619, 1, 4),
        z: hand.z + randRange(seed, i, 620, -7, 4),
      }),
    }));
  }
  return Object.freeze(lines);
}

/** ease.outExpo is not part of lib/math's ease table: 1 - 2^(-10t), matching the upstream acceleration. */
const outExpo = (t) => (t <= 0 ? 0 : 1 - Math.pow(2, -10 * clamp(t)));

/** Eased head fraction of one streak at time t (0 before its sub-beat, 1 after OUT). */
export function streakHead(streak, t) {
  const u = seg(t - streak.t0, 0, OUT);
  return outExpo(clamp(u));
}
/** Pull-back fraction after the upstream hold: the bundle is drawn in to the point over 0.2s. */
export function pullAt(t) {
  return smooth(OUT + HOLD, PULL_END, t);
}

// ---- drawing helpers ----------------------------------------------------------------------------

/** Projected dotted polyline in world space; `colorAt(v)` gives the colour along it. */
function drawWorldStreak(ctx, project, a, b, alpha, colorAt, width = 1, step = 1.1) {
  const len = Math.hypot(b.x - a.x, b.y - a.y, (b.z ?? 0) - (a.z ?? 0));
  const n = Math.max(1, Math.ceil(len / step));
  for (let i = 0; i <= n; i += 1) {
    const v = i / n;
    const q = projectWorld(project, {
      x: a.x + (b.x - a.x) * v,
      y: a.y + (b.y - a.y) * v,
      z: (a.z ?? 0) + ((b.z ?? 0) - (a.z ?? 0)) * v,
    });
    const color = colorAt(v);
    if (!color) continue;
    style(ctx, color, alpha);
    pixel(ctx, q.x, q.y);
    if (width > 1 && v > 0.1) pixel(ctx, q.x, q.y + 1);
  }
}

/** Seven converging streaks, animated by their own sub-beat; pulled back to the point after the hold. */
function drawStreaks(ctx, project, streaks, time, seed) {
  const pull = pullAt(time);
  for (let i = 0; i < streaks.length; i += 1) {
    const streak = streaks[i];
    const head = streakHead(streak, time);
    if (head <= 0 || pull >= 1) continue;
    const tail = Math.max(0, pull * (0.55 + rand(seed, i, 631) * 0.3));
    if (head <= tail + 0.02) continue;
    const a = {
      x: streak.start.x + (streak.end.x - streak.start.x) * tail,
      y: streak.start.y + (streak.end.y - streak.start.y) * tail,
      z: streak.start.z + (streak.end.z - streak.start.z) * tail,
    };
    const b = {
      x: streak.start.x + (streak.end.x - streak.start.x) * head,
      y: streak.start.y + (streak.end.y - streak.start.y) * head,
      z: streak.start.z + (streak.end.z - streak.start.z) * head,
    };
    const alpha = (1 - pull) * (streak.hot ? 1 : 0.85);
    drawWorldStreak(ctx, project, a, b, alpha, (v) => {
      if (v > 0.88) return WHITE;
      if (streak.hot) return v > 0.35 ? RAMP[6] : RAMP[5];
      return v > 0.55 ? RAMP[5] : v > 0.25 ? RAMP[4] : RAMP[3];
    }, streak.width, 1.0);
    // a soft glow riding the leading tip
    const tip = projectWorld(project, b);
    if (streak.hot) glowPx(ctx, tip.x, tip.y, 5, RAMP[5], 0.4 * alpha);
  }
}

/** World-space speed lines: dotted streaks racing forward along the facing, fading from their heads back. */
function drawSpeedLines(ctx, project, lines, time, dir, right) {
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const age = time - line.spawn;
    if (age < 0 || age > line.life) continue;
    const k = age / line.life;
    const travel = age * line.speed;
    const head = {
      x: line.origin.x + dir.x * travel + right.x * line.lateral,
      y: line.origin.y + dir.y * travel + right.y * line.lateral,
      z: line.origin.z + line.rise,
    };
    const tail = {
      x: head.x - dir.x * line.length,
      y: head.y - dir.y * line.length,
      z: head.z,
    };
    drawWorldStreak(ctx, project, tail, head, (1 - k) * 0.85, (v) => (v > 0.9 ? WHITE : v > 0.55 ? RAMP[5] : RAMP[3]), 1, 1.2);
  }
}

/** The long four-point star at the point: long arm along the facing, short arms across, hot core. */
function drawLongStar(ctx, cx, cy, L, alpha, ramp, fwd) {
  if (L < 1 || alpha <= 0.02) return;
  const up = { x: -fwd.y, y: fwd.x };
  const arms = [
    { dx: fwd.x, dy: fwd.y, len: L },
    { dx: -fwd.x, dy: -fwd.y, len: L * 0.68 },
    { dx: up.x, dy: up.y, len: L * 0.44 },
    { dx: -up.x, dy: -up.y, len: L * 0.44 },
  ];
  for (const arm of arms) {
    for (let d = 1; d <= arm.len; d += 0.5) {
      const u = d / arm.len;
      const color = u < 0.3 ? WHITE : u < 0.65 ? ramp[5] : ramp[4];
      style(ctx, color, alpha * (u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3));
      pixel(ctx, cx + arm.dx * d, cy + arm.dy * d);
      if (u < 0.22 && arm.len > 8) {
        // thick hot base on the long arm
        pixel(ctx, cx + arm.dx * d + up.x, cy + arm.dy * d + up.y);
        pixel(ctx, cx + arm.dx * d - up.x, cy + arm.dy * d - up.y);
      }
    }
  }
  // diagonal sparkle pixels around the heart
  for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    for (let d = 1; d <= Math.min(3, L * 0.14); d += 1) {
      style(ctx, d < 2 ? ramp[5] : ramp[4], alpha);
      pixel(ctx, cx + dx * d, cy + dy * d);
    }
  }
  style(ctx, WHITE, alpha);
  pixel(ctx, cx, cy);
  glowPx(ctx, cx, cy, 5 + L * 0.9, ramp[4], 0.32 * alpha);
  glowPx(ctx, cx, cy, 3 + L * 0.3, WHITE, 0.28 * alpha);
}

/** The pierce ring shed forward from the point, along the projected facing. */
function drawPierceRing(ctx, cx, cy, fwd, k) {
  if (k < 0 || k > 1) return;
  const rx = 2 + 7 * ease.outCubic(k);
  const ry = 4 + 12 * ease.outCubic(k);
  const color = k < 0.3 ? WHITE : RAMP[5];
  const alpha = 1.15 - k;
  ellipseRing(ctx, cx, cy, rx, ry, color, alpha);
  if (k < 0.45) ellipseRing(ctx, cx, cy, rx + 1, ry + 2, RAMP[4], alpha * 0.6);
  // the ring drifts forward as it expands, like the upstream TX + 4 + 10k offset
  const ox = fwd.x * (3 + 9 * k);
  const oy = fwd.y * (3 + 9 * k);
  ellipseRing(ctx, cx + ox, cy + oy, rx * 0.85, ry * 0.85, color, alpha * 0.85);
}

/** White-hot impact flash that holds through the upstream hit-stop. */
function drawImpactFlash(ctx, project, world, age) {
  const p = projectWorld(project, world);
  const flash = 1 - smooth(STOP, STOP + 0.1, age);
  if (flash > 0.02) {
    disc(ctx, p.x, p.y, 2 + 4 * flash, WHITE, 0.9 * flash);
    glowPx(ctx, p.x, p.y, 20 + 10 * flash, RAMP[5], 0.5 * flash);
    glowPx(ctx, p.x, p.y, 9, WHITE, 0.6 * flash);
  }
  return p;
}

/** Ballistic sparks + hot motes flying off the captured point. */
function drawHitSparks(ctx, project, world, age, seed) {
  for (let i = 0; i < 12; i += 1) {
    const life = randRange(seed, i, 641, 0.12, 0.36);
    if (age > life) continue;
    const dir = rand(seed, i, 642) * TAU;
    const speed = randRange(seed, i, 643, 140, 320);
    const wx = world.x + Math.cos(dir) * speed * age;
    const wy = world.y + Math.sin(dir) * speed * age;
    const wz = world.z + randRange(seed, i, 644, -30, 60) * age - 240 * age * age;
    const q = projectWorld(project, { x: wx, y: wy, z: Math.max(0, wz) });
    const u = age / life;
    style(ctx, u < 0.35 ? WHITE : u < 0.7 ? SPARKS[1] : SPARKS[2], 1 - u * u);
    pixel(ctx, q.x, q.y);
  }
  for (let i = 0; i < 10; i += 1) {
    const life = randRange(seed, i, 645, 0.25, 0.5);
    if (age > life) continue;
    const a = randRange(seed, i, 646, -0.9, 0.9);
    const speed = randRange(seed, i, 647, 30, 110);
    const wx = world.x + Math.cos(a) * speed * age;
    const wy = world.y + Math.sin(a) * speed * age;
    const q = projectWorld(project, { x: wx, y: wy, z: Math.max(0, world.z + randRange(seed, i, 648, -3, 8) * age * 10) });
    style(ctx, i % 2 === 0 ? RAMP[5] : RAMP[4], 1 - age / life);
    pixel(ctx, q.x, q.y);
  }
}

// ---- floor dust ---------------------------------------------------------------------------------
function drawFloorDust(ctx, project, feet, age, seed, strength = 1, limit = 0.62) {
  if (age < 0 || age > limit) return;
  const fade = (1 - smooth(limit * 0.55, limit, age)) * smooth(0, 0.04, age) * strength;
  if (fade <= 0.02) return;
  const radius = 4 + 11 * ease.outCubic(clamp(age / 0.35));
  groundDisc(ctx, project, feet, radius, {
    step: 2,
    alphaAt: (u) => 0.28 * fade * (1 - u),
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 651) > 0.5 ? DUST.dust : DUST.shade),
  });
  groundDisc(ctx, project, feet, radius * 0.55, {
    step: 2,
    alphaAt: (u) => 0.22 * fade * (1 - u),
    colorAt: () => DUST.light,
  });
  if (age < 0.34) {
    const k = age / 0.34;
    groundRing(ctx, project, feet, { radius: 4 + 14 * ease.outCubic(k), color: DUST.light, alpha: 0.35 * (1 - k) * strength });
  }
  for (let i = 0; i < 5; i += 1) {
    const life = randRange(seed, i, 652, 0.18, 0.42);
    const t0 = rand(seed, i, 653) * 0.07;
    const a = age - t0;
    if (a <= 0 || a > life) continue;
    const u = a / life;
    const ang = rand(seed, i, 654) * TAU;
    const d = 2 + rand(seed, i, 655) * 7;
    const q = projectWorld(project, { x: feet.x + Math.cos(ang) * d, y: feet.y + Math.sin(ang) * d, z: Math.max(0, 6 - 22 * a) });
    style(ctx, u < 0.5 ? DUST.light : DUST.dust, (1 - u) * 0.8 * fade);
    pixel(ctx, q.x, q.y);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {Array} oblique draw items
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const geo = thrustGeometry(resolveAnchor, facing);
  const cap = geo.cap;
  const streaks = buildStreaks(geo, seed);
  const speedLines = buildSpeedLines(geo, seed);
  const items = [];
  // ---- ground layer: take-off dust behind the lunge + the point impact dust ----------------------
  items.push({
    id: "thrust-takeoff-dust",
    layer: "ground",
    groundPoint: { x: cap.casterFeetStart.x - facing.x * 6, y: cap.casterFeetStart.y - facing.y * 6 },
    capture: "caster.feet@0 behind the lunge",
    draw(ctx, project) {
      drawFloorDust(
        ctx,
        project,
        { x: cap.casterFeetStart.x - facing.x * 6, y: cap.casterFeetStart.y - facing.y * 6, z: 0 },
        time,
        seed,
        1,
        0.6,
      );
    },
  });
  if (time >= HIT) {
    items.push({
      id: "thrust-hit-dust",
      layer: "ground",
      groundPoint: { x: cap.targetFeet.x, y: cap.targetFeet.y },
      capture: "target.feet@" + HIT,
      draw(ctx, project) {
        drawFloorDust(ctx, project, { x: cap.targetFeet.x, y: cap.targetFeet.y, z: 0 }, time - HIT, seed, 1.1, 0.95);
      },
    });
  }

  // ---- world layer: speed lines + the converging streak bundle -----------------------------------
  if (time < 0.24) {
    items.push({
      id: "thrust-speed-lines",
      layer: "world",
      groundPoint: { x: cap.hit.x, y: cap.hit.y },
      draw(ctx, project) {
        drawSpeedLines(ctx, project, speedLines, time, geo.dir, geo.right);
      },
    });
  }
  if (time < PULL_END + 0.02) {
    items.push({
      id: "thrust-streaks",
      layer: "world",
      groundPoint: { x: cap.hit.x, y: cap.hit.y },
      capture: "caster.hand@" + HIT + " -> target.hit@" + HIT,
      draw(ctx, project) {
        drawStreaks(ctx, project, streaks, time, seed);
      },
    });
  }

  // ---- world layer: long four-point star + pierce ring at the captured point --------------------
  const age = time - HIT;
  if (age >= 0 && age < 0.46) {
    items.push({
      id: "thrust-impact",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
      capture: "target.hit@" + HIT,
      draw(ctx, project) {
        const p = drawImpactFlash(ctx, project, cap.hit, age);
        const fwdBase = projectWorld(project, { x: cap.hit.x + facing.x, y: cap.hit.y + facing.y, z: cap.hit.z });
        const fwdLen = Math.hypot(fwdBase.x - p.x, fwdBase.y - p.y) || 1;
        const fwd = { x: (fwdBase.x - p.x) / fwdLen, y: (fwdBase.y - p.y) / fwdLen };
        const g = ease.outBack(clamp(age / 0.04), 2.4) * (1 - smooth(0.1, 0.44, age)) * (1 + 0.12 * Math.sin(age * 70));
        drawLongStar(ctx, p.x, p.y, 22 * g, clamp(1 - age / 0.44), RAMP, fwd);
        drawPierceRing(ctx, p.x, p.y, fwd, clamp(age / 0.2));
        drawHitSparks(ctx, project, cap.hit, age, seed);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx thrust, MIT) for the horizontal reference canvas. */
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

// ---- telemetry / acceptance hooks ---------------------------------------------------------------
export const debug = Object.freeze({
  timeline: Object.freeze({
    out: OUT,
    hit: HIT,
    hitStop: STOP,
    hold: HOLD,
    pull: PULL,
    pullEnd: PULL_END,
    duration: DURATION,
    targetGap: GAP,
    knockback: KNOCKBACK,
    lunge: LUNGE,
  }),
  moveAt: casterMoveAt,
  targetMoveAt,
  capture,
  thrustGeometry,
  buildStreaks,
  buildSpeedLines,
  streakHead,
  pullAt,
  /** Fixed-time capture summary: hand, hit, the strike vector and its alignment with the selected facing. */
  strikeTelemetry(resolveAnchor, facing = EAST) {
    const geo = thrustGeometry(resolveAnchor, facing);
    return {
      hand: { ...geo.hand },
      hit: { ...geo.hit },
      delta: { ...geo.delta },
      dir: { ...geo.dir },
      length: geo.length,
      dotFacing: geo.dotFacing,
      hitGround: { x: geo.hit.x, y: geo.hit.y, z: 0 },
      targetFeet: { ...geo.cap.targetFeet },
    };
  },
  /** Streak bundle telemetry: count, each streak's length and whether it is the hot centre core. */
  streakTelemetry(resolveAnchor, facing = EAST, seed = defaultSeed) {
    const geo = thrustGeometry(resolveAnchor, facing);
    const streaks = buildStreaks(geo, seed);
    return {
      count: streaks.length,
      hotCount: streaks.filter((streak) => streak.hot).length,
      minLength: Math.min(...streaks.map((streak) => streak.length)),
      maxLength: Math.max(...streaks.map((streak) => streak.length)),
      endpoints: streaks.map((streak) => ({ hot: streak.hot, start: { ...streak.start }, end: { ...streak.end }, stopShort: streak.stopShort })),
    };
  },
  /** Speed-line telemetry: count, speed and length ranges. */
  speedLineTelemetry(seed = defaultSeed) {
    const geo = thrustGeometry(undefined, EAST);
    const lines = buildSpeedLines(geo, seed);
    return {
      count: lines.length,
      minSpeed: Math.min(...lines.map((line) => line.speed)),
      maxSpeed: Math.max(...lines.map((line) => line.speed)),
      minLength: Math.min(...lines.map((line) => line.length)),
      maxLength: Math.max(...lines.map((line) => line.length)),
    };
  },
  /** Foot positions over time along a facing (for staging / lunge / knock-back assertions). */
  positions(t, facing = EAST) {
    return { caster: casterMoveAt(t, { facing }), target: targetMoveAt(t, { facing }) };
  },
});