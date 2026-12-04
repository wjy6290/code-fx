// Sample — pixelfx melee/hammer-smash (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/melee/hammer-smash.js` (vendored byte-identically under ../vendor/pixelfx,
// MIT — see PROVENANCE.md). Beats preserved: the two-handed hammer comes up over the shoulder and drops in front,
// its head smearing as a comet; at 0.15 s it slams the floor — a flat white slam with rays, a dome of force that
// swells off the floor, a dent with cracks, rocks thrown up that bounce and settle, chips/grit, force motes skidding
// out along the floor and dust rolling both ways; the target is shoved back.
//
// Oblique rebuild (world coordinates, facing-relative):
//   * the target is staged GAP = 28 world units ahead of the caster's start along the selected ground facing
//     (`scene.target.moveAt(t, {facing})`), then shoved KNOCKBACK = 10 world units along that same facing with a
//     small lift parabola (z up to 6, back on the floor at the end). resolveAnchor is the only position source.
//   * the hammer's path is a world-space circle in the vertical plane spanned by the ground direction
//     (hand -> slam point) and up. The arc is captured once from `resolveAnchor("caster","hand",0.15)` /
//     `resolveAnchor("target","feet",0.15)` and passes exactly through the slam point (z = 0).
//   * every flying body (rocks, chips, grit, sparks, motes) is a closed-form world-space parabola: it is spawned
//     at the capture time, rises, falls and rests with z = 0 exactly from its landing time on, so jumping to any
//     frame (including the aftermath) gives the same picture as a linear replay.
//   * floor content (white slam, dent, radial cracks, shock ring, rolling dust) is ground layer with
//     `groundPoint = target.feet@0.15` (z forced to 0); the force dome and the rays are world layer (they have real
//     height z > 0) — two independent depth layers sorted by their own ground contacts.
//   * the hit star sits on `resolveAnchor("target","hit",0.15)` as a target-attached world item (relativeOrder +1),
//     so the slam also reads as a body hit on the target.
//
// Determinism: pure frame function of (t, seed, facing, resolveAnchor); no module state, hash random only.

import {
  TAU,
  clamp,
  ease,
  fitPalette,
  len3,
  mixHex,
  normalizeFacing,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  seg,
  shade,
  smooth,
} from "../lib/math.mjs";
import {
  disc,
  ellipseFill,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  orientedSprite,
  pixel,
  projectWorld,
  sparkle,
  style,
  worldLine,
  worldPx,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/melee/hammer-smash.js";

export const id = "hammer-smash";
export const name = "战锤砸地";
export const referenceEffectId = "pixelfx:melee/hammer-smash";
export const duration = 2.0; // upstream meta.duration (DROP 0.15 + 1.85 s aftermath)
export const loop = false;
export const defaultSeed = 9; // upstream options.seed
export const description =
  "双手战锤抡起过顶砸向面前地面：0.15s 落锤白闪 + 向上射线 + 力场圆顶、地面凹坑与放射裂纹、碎石弹跳落定、双向扬尘；目标沿朝向被击退 10 世界单位。斜俯视以竖平面世界弧重建锤路，起势前段并入弧的加速段。";

export const keyframes = Object.freeze([
  { t: 0.02, label: "抡锤起势" },
  { t: 0.15, label: "落锤砸地" },
  { t: 0.2, label: "力场圆顶展开" },
  { t: 0.45, label: "射线 / 碎石弹跳" },
  { t: 0.9, label: "扬尘滚动" },
  { t: 1.5, label: "裂纹冷却" },
  { t: 1.9, label: "尘土落定" },
]);

// ---- timeline (seconds; mirrors the upstream file) ------------------------------------------------
const DURATION = 2.0;
const HIT = 0.15; // upstream DROP: the hammer head reaches the floor
const STOP = 0.2; // upstream hits[0].stop (hit-stop)
const SWING_T0 = 0.0; // the hammer rises as soon as the effect starts
const TRAIL = 0.18; // the crescent tail follows the stopped head
const DOME_DELAY = 0.045; // upstream dome starts 0.045 s after the slam
const DOME_LIFE = 0.4; // ...and dissolves by 0.445 s
const RAY_LIFE = 0.2; // upstream rays live q < 0.2
const DENT_LIFE = 1.95; // the dent/cracks cool down over almost the whole aftermath
const DUST_LIFE = 1.5; // upstream rolling smoke max life
const G = 300; // world units / s^2: tuned so rocks land inside the sample

// ---- facing-relative staging (world units) --------------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot (BATCH1 contract §5)
const EAST = Object.freeze({ x: 1, y: 0 });
/** The target stands this far ahead of the caster's start along the selected facing. */
const TARGET_GAP = 28;
/** Total knock-back along the selected facing (upstream hits[0].push = 3 sprite px, upscaled for the oblique stage). */
const KNOCKBACK = 10;
/** Small knock-up preserved from upstream hits[0].y: a real z parabola that ends exactly on the floor. */
const LIFT = 6;

/** Read the ground facing from the host context `{ facing }` (also tolerates a bare unit vector). */
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalizeFacing(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalizeFacing(context);
  }
  return EAST;
}

/** Absolute target foot position at t: staged on the facing ray, shoved back after the slam, with a lift arc. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  const shoved = KNOCKBACK * smooth(HIT, HIT + 0.24, time);
  const u = seg(time, HIT, HIT + 0.55);
  const lift = u <= 0 || u >= 1 ? 0 : LIFT * Math.sin(Math.PI * u);
  const reach = TARGET_GAP + shoved;
  return { x: START.x + facing.x * reach, y: START.y + facing.y * reach, z: lift };
}

export const scene = Object.freeze({
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- upstream palette ----------------------------------------------------------------------------
const UP = original?.meta?.options ?? {};
const C = fitPalette(UP.palette, 8, ["#141834", "#242c5c", "#38479a", "#5a72d0", "#8fa8f0", "#c4d4ff", "#eef3ff", "#ffffff"]);
const STONE_HEX = UP.stone ?? "#4a3f69";
const STONE = Object.freeze({
  light: mixHex(shade(STONE_HEX, 1.35), "#ffffff", 0.08),
  body: STONE_HEX,
  shade: shade(STONE_HEX, 0.64),
  dark: shade(STONE_HEX, 0.42),
  dust: mixHex(shade(STONE_HEX, 1.2), "#968c96", 0.3),
});
const SOOT = "#0d0a12";
const WHITE = "#ffffff";

/** Alpha ramp for the very last frames of the one-shot: content is still visible at duration - 1/1000 s. */
const tailFade = (t) => clamp((DURATION - t) / 0.06);

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalizeFacing(facing ?? EAST);
  const right = rightOf(f);
  if (actor === "target") {
    const feet = targetMoveAt(time, { facing: f });
    if (hook === "feet") return { ...feet };
    if (hook === "hand") {
      return { x: feet.x - f.x * 5.6 - right.x * 2.4, y: feet.y - f.y * 5.6 - right.y * 2.4, z: feet.z + 16.2 };
    }
    return { x: feet.x - f.x * 1.2, y: feet.y - f.y * 1.2, z: feet.z + 13.2 };
  }
  const feet = { ...START, z: 0 };
  if (hook === "feet") return feet;
  if (hook === "hand") return { x: feet.x + f.x * 5.6 + right.x * 2.4, y: feet.y + f.y * 5.6 + right.y * 2.4, z: 16.2 };
  return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: 13.2 };
}

const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

/**
 * All fixed-time captures the slam commits to: queried once at the upstream hit beat only.
 * `ground` is the floor contact (the target's feet at 0.15 s with z forced to 0): the hammer lands right in
 * front of the target's feet, so the dent/cracks/slam all originate there.
 */
export function capture(resolveAnchor, facing = EAST) {
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, facing);
  const hand = at("caster", "hand", HIT);
  const hit = at("target", "hit", HIT);
  const targetFeet = at("target", "feet", HIT);
  const casterFeet = at("caster", "feet", HIT);
  return Object.freeze({
    hand,
    hit,
    targetFeet,
    casterFeet,
    ground: Object.freeze({ x: targetFeet.x, y: targetFeet.y, z: 0 }),
  });
}

// ---- world-space swing arc ------------------------------------------------------------------------
//
// A swing is a circle in the vertical plane spanned by the ground direction `u` (hand -> slam point) and world up.
// angle 0 = forward along u, +pi/2 = straight up, -pi/2 = down. The captured slam point sits exactly on the circle
// (`hitTheta`, radius = |ground - hand|); dir = -1 sweeps down through it.
export function buildSwingArc(hand, strike, facing, opts = {}) {
  const f = normalizeFacing(facing ?? EAST);
  const dx = strike.x - hand.x;
  const dy = strike.y - hand.y;
  const dz = (strike.z ?? 0) - (hand.z ?? 0);
  const flat = Math.hypot(dx, dy);
  const u = flat > 1e-6 ? { x: dx / flat, y: dy / flat } : { x: f.x, y: f.y };
  const R = Math.max(6, len3({ x: dx, y: dy, z: dz }));
  const hitTheta = Math.atan2(dz, flat);
  const dir = opts.dir ?? -1;
  const back = opts.back ?? 2.5;
  const front = opts.front ?? 0;
  const theta0 = hitTheta + (dir < 0 ? back : -back);
  const theta1 = hitTheta + (dir < 0 ? -front : front);
  return Object.freeze({ center: { x: hand.x, y: hand.y, z: hand.z }, u, R, hitTheta, theta0, theta1, back, front, dir });
}

/** A world point on the swing arc; the floor clamps the swing so it lands on the ground instead of under it. */
export function arcPoint(arc, theta) {
  const c = Math.cos(theta);
  return {
    x: arc.center.x + arc.u.x * arc.R * c,
    y: arc.center.y + arc.u.y * arc.R * c,
    z: Math.max(0, arc.center.z + arc.R * Math.sin(theta)),
  };
}
export const angleAt = (arc, progress) => arc.theta0 + (arc.theta1 - arc.theta0) * clamp(progress);

/** The single slam swing, built from the fixed capture (accelerating drop: ease.inCubic). */
export function buildSwing(cap, facing) {
  return Object.freeze({
    id: "hammer",
    ramp: C,
    arc: buildSwingArc(cap.hand, cap.ground, facing, { dir: -1, back: 2.55, front: 0 }),
    t0: SWING_T0,
    sweep: HIT,
    hitT: HIT,
    stop: STOP,
    trail: TRAIL,
    w: 15,
  });
}

/**
 * Hit-stop aware phase of the swing: while the blow stops time the hammer freezes at the floor contact; after the
 * stop the whole swing clock is shifted, so the trailing crescent follows from where the head stopped.
 */
export function swingPhase(swing, t) {
  if (t < swing.t0) return null;
  const motion = t <= swing.hitT ? t : t <= swing.hitT + swing.stop ? swing.hitT : t - swing.stop;
  const head = ease.inCubic(seg(motion, swing.t0, swing.t0 + swing.sweep));
  const tail = smooth(swing.hitT + swing.stop, swing.hitT + swing.stop + swing.trail, t);
  const life = swing.hitT + swing.stop + swing.trail + 0.06;
  const fade = 1 - smooth(life - 0.06, life, t);
  return { head, tail, fade, life };
}

// ---- drawing helpers: the hammer crescent ---------------------------------------------------------

/** Projected crescent ribbon between arc progress p0 (tail) and p1 (head), thickened along the screen normal. */
function drawCrescent(ctx, project, arc, p0, p1, opts) {
  const span = p1 - p0;
  if (span < 0.012 || opts.alpha <= 0.02) return;
  const R = opts.ramp;
  const hot = opts.hot ?? 0;
  const center = projectWorld(project, arc.center);
  const arcSpan = Math.abs(angleAt(arc, p1) - angleAt(arc, p0));
  const steps = Math.max(14, Math.ceil((arcSpan * arc.R) / 1.1));
  const body = hot > 0.1 ? R[6] : R[3];
  const rim = hot > 0.1 ? R[7] : R[5];
  const dark = hot > 0.1 ? R[4] : R[1];
  let prev = null;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const p = p0 + span * u;
    const q = projectWorld(project, arcPoint(arc, angleAt(arc, p)));
    if (prev) {
      const dx = q.x - prev.x;
      const dy = q.y - prev.y;
      const d = Math.hypot(dx, dy) || 1;
      let nx = q.x - center.x;
      let ny = q.y - center.y;
      const nd = Math.hypot(nx, ny);
      if (nd < 2) {
        nx = -dy / d;
        ny = dx / d;
      } else {
        nx /= nd;
        ny /= nd;
      }
      // the hammer's smear is a wedge: thin at the trailing tail, hard and thick at the leading head
      const prof = 0.22 + 0.78 * Math.pow(u, 0.62);
      const hw = Math.max(1, Math.round(1 + opts.w * prof));
      const flicker = rand(opts.seed, i, 33) > 0.94 ? 1 : 0;
      for (let k = -hw; k <= hw + flicker; k++) {
        const rel = k / (hw + 1);
        const c = rel > 0.42 ? rim : rel > -0.32 ? body : dark;
        style(ctx, c, opts.alpha * (hot > 0.1 ? 1 : 0.8 + 0.2 * prof));
        pixel(ctx, q.x + nx * k, q.y + ny * k);
      }
      if (i % 5 === 2 && hw > 3) {
        glowPx(ctx, q.x + nx * (hw + 1), q.y + ny * (hw + 1), 4 + opts.w * 0.35, hot > 0.1 ? R[6] : R[4], (hot > 0.1 ? 0.4 : 0.16) * opts.alpha);
      }
    }
    prev = q;
  }
  // hard white leading face + tip glint (upstream wedge has a white leading face)
  const headP = projectWorld(project, arcPoint(arc, angleAt(arc, p1)));
  const lead = hot > 0.1 ? WHITE : R[7];
  for (let k = -3; k <= 3; k++) {
    style(ctx, k === 0 ? WHITE : lead, opts.alpha * (k === 0 ? 0.95 : 0.55));
    pixel(ctx, headP.x + k, headP.y + (k % 2 ? 1 : 0));
  }
  disc(ctx, headP.x, headP.y, hot > 0.1 ? 3 : 2, WHITE, opts.alpha * 0.85);
  glowPx(ctx, headP.x, headP.y, 12, R[5], 0.4 * opts.alpha);
  // dotted trace of where the head has already been
  const from = arc.theta0;
  let prevDot = null;
  for (let i = 0; i <= 14; i++) {
    const th = from + (angleAt(arc, Math.max(0.001, p0)) - from) * (i / 14);
    const q = projectWorld(project, arcPoint(arc, th));
    if (prevDot) {
      style(ctx, R[2], 0.24 * opts.alpha * (i / 14));
      pixel(ctx, q.x, q.y);
    }
    prevDot = q;
  }
}

// ---- drawing helpers: the hammer head -------------------------------------------------------------
// Screen-facing sprite, rotated along the projected arc tangent (allowed: camera-facing weapon sprite).
const HAMMER_HEAD = (() => {
  const pixels = [];
  for (let i = -2; i <= 4; i++) {
    for (let j = -4; j <= 4; j++) {
      const edge = i === 4 || i === -2 || Math.abs(j) === 4;
      pixels.push([i, j, edge ? C[2] : j < 0 ? C[5] : C[4]]);
    }
  }
  pixels.push([5, -2, C[6]], [5, 0, C[7]], [5, 2, C[6]]); // striking face glint
  for (let i = -14; i < -2; i += 1) pixels.push([i, 0, "#5a3a26"], [i, 1, "#3c2618"]); // shaft
  return Object.freeze(pixels);
})();

function drawHammerHead(ctx, project, arc, progress, alpha, seed) {
  if (alpha <= 0.02) return;
  const th = angleAt(arc, progress);
  const head = projectWorld(project, arcPoint(arc, th));
  const back = projectWorld(project, arcPoint(arc, th - arc.dir * 0.03));
  const angle = Math.atan2(head.y - back.y, head.x - back.x);
  orientedSprite(ctx, head.x, head.y, angle, HAMMER_HEAD, alpha);
  if (rand(seed, Math.round(progress * 40), 7) > 0.6) {
    sparkle(ctx, head.x, head.y, 2, WHITE, C[6], 0.7 * alpha);
  }
}

// ---- drawing helpers: impact star / floor slam / rays ---------------------------------------------

/** Comic air-impact star on a captured world point (the target's chest). */
function drawAirImpact(ctx, project, world, age, ramp, seed, salt, scale = 1, life = 0.36) {
  if (age < 0 || age > life) return;
  const p = projectWorld(project, world);
  const hot = 1 - smooth(0, 0.06, age);
  if (hot > 0.02) {
    disc(ctx, p.x, p.y, 2 + 5 * hot * scale, WHITE, 0.85 * hot);
    glowPx(ctx, p.x, p.y, 16 + 10 * hot, ramp[5], 0.55 * hot);
    glowPx(ctx, p.x, p.y, 8, WHITE, 0.7 * hot);
  }
  const pop = ease.outBack(clamp(age / 0.05)) * (1 - smooth(0.06, 0.26, age));
  if (pop > 0.03) {
    const spikes = 6;
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * TAU + rand(seed, i, salt) * 0.8;
      const len = (8 + rand(seed, i, salt + 1) * 9) * pop * scale;
      const x1 = p.x + Math.cos(a) * len;
      const y1 = p.y + Math.sin(a) * len;
      linePx(ctx, p.x + Math.cos(a) * 2, p.y + Math.sin(a) * 2, x1, y1, age < 0.05 ? WHITE : ramp[5], pop * (age < 0.05 ? 1 : 0.75));
      sparkle(ctx, x1, y1, 1, WHITE, ramp[4], pop);
    }
    const r = 2 + 12 * ease.outCubic(clamp(age / 0.2));
    disc(ctx, p.x, p.y, 1, WHITE, 1 - clamp(age / 0.12));
    // a flat ring in the vertical plane around the chest reads as a shock front
    for (let i = 0; i < 20; i += 1) {
      const a = (i / 20) * TAU;
      style(ctx, age < 0.06 ? WHITE : ramp[4], (1 - clamp(age / 0.22)) * 0.6);
      pixel(ctx, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r * 0.8);
    }
  }
  // sparks: ballistic world positions from the captured point
  for (let i = 0; i < 9; i++) {
    const lifeS = randRange(seed, i, salt + 2, 0.12, 0.34);
    if (age > lifeS) continue;
    const dir = rand(seed, i, salt + 3) * TAU;
    const speed = randRange(seed, i, salt + 4, 26, 78);
    const wx = world.x + Math.cos(dir) * speed * age;
    const wy = world.y + Math.sin(dir) * speed * age;
    const wz = (world.z ?? 0) + randRange(seed, i, salt + 5, -8, 26) * age - 120 * age * age;
    const q = projectWorld(project, { x: wx, y: wy, z: Math.max(0, wz) });
    const u = age / lifeS;
    style(ctx, u < 0.4 ? WHITE : u < 0.7 ? ramp[4] : ramp[2], 1 - u * u);
    pixel(ctx, q.x, q.y);
  }
}

/** The white slam: a flat flash on the floor + a floor-plane star made of ground rays. */
function drawFloorSlam(ctx, project, ground, facing, age, seed) {
  if (age < 0 || age > 0.3) return;
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const p = projectWorld(project, ground);
  const hot = 1 - smooth(0, 0.07, age);
  if (hot > 0.02) {
    ellipseFill(ctx, p.x, p.y, 6 + 9 * hot, (6 + 9 * hot) * 0.5, WHITE, 0.9 * hot);
    glowPx(ctx, p.x, p.y, 20 + 12 * hot, C[5], 0.5 * hot);
    glowPx(ctx, p.x, p.y, 9, WHITE, 0.65 * hot);
  }
  const pop = ease.outBack(clamp(age / 0.05)) * (1 - smooth(0.07, 0.28, age));
  if (pop > 0.03) {
    // the star lies in the ground plane, so the oblique projection squashes it into a readable floor fan
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * TAU + rand(seed, i, 71) * 0.5;
      const len = (7 + rand(seed, i, 72) * 11) * pop;
      const end = projectWorld(project, { x: ground.x + Math.cos(a) * len, y: ground.y + Math.sin(a) * len, z: 0 });
      linePx(ctx, p.x, p.y, end.x, end.y, age < 0.05 ? WHITE : C[5], pop);
      if (rand(seed, i, 73) > 0.55) {
        style(ctx, C[6], pop * 0.5);
        pixel(ctx, end.x, end.y);
      }
    }
    // a couple of horizontal speed streaks along the floor (upstream band)
    for (const dir of [-1, 1]) {
      const d = 4 + 14 * pop;
      const e = projectWorld(project, { x: ground.x + f.x * d * dir, y: ground.y + f.y * d * dir, z: 0.4 });
      linePx(ctx, p.x, p.y, e.x, e.y, WHITE, pop * 0.7);
      const e2 = projectWorld(project, { x: ground.x + right.x * d * 0.7 * dir, y: ground.y + right.y * d * 0.7 * dir, z: 0.4 });
      linePx(ctx, p.x, p.y, e2.x, e2.y, C[6], pop * 0.45);
    }
  }
}

/** Rays of light shooting up out of the slam: a fan in the vertical plane (facing x up). */
function drawSlamRays(ctx, project, ground, facing, age, seed) {
  if (age < 0 || age > RAY_LIFE) return;
  const f = normalizeFacing(facing);
  const spread = [-0.95, -0.6, -0.3, -0.05, 0.22, 0.5, 0.85];
  const lengths = [12, 18, 26, 34, 26, 18, 12];
  for (let i = 0; i < spread.length; i += 1) {
    const d = spread[i] + (rand(seed, i, 61) - 0.5) * 0.12;
    const len = lengths[i] * randRange(seed, i, 62, 0.9, 1.1);
    const dir = { x: f.x * Math.sin(d), y: f.y * Math.sin(d), z: Math.cos(d) };
    const reach = ease.outCubic(clamp(age / 0.05));
    const retract = smooth(0.04, RAY_LIFE, age);
    const d0 = 2 + len * 0.15 * retract;
    const d1 = 2 + (len - d0) * reach;
    if (d1 <= d0) continue;
    const a = { x: ground.x + dir.x * d0, y: ground.y + dir.y * d0, z: 0.5 + Math.max(0, dir.z * d0) };
    const b = { x: ground.x + dir.x * d1, y: ground.y + dir.y * d1, z: 0.5 + Math.max(0, dir.z * d1) };
    worldLine(ctx, project, a, b, age < 0.06 ? WHITE : C[6], 0.9 * (1 - age / RAY_LIFE));
    worldLine(ctx, project, a, b, C[4], 0.35 * (1 - age / RAY_LIFE));
  }
}

/** A dome of force: latitude rings + meridians in world space, swelling off the floor then dissolving. */
export function domeState(t) {
  const d = (t - HIT - DOME_DELAY) / DOME_LIFE;
  if (d < 0 || d >= 1) return null;
  return { grow: d, radius: 12 + 30 * ease.outCubic(d), height: 0.92, alpha: d < 0.6 ? 1 : (1 - d) / 0.4, thin: Math.max(1, 3.6 * Math.pow(1 - d, 0.8)) };
}

function drawForceDome(ctx, project, ground, state, seed) {
  if (!state || state.alpha <= 0.02) return;
  const { radius: r, alpha } = state;
  const hot = state.grow < 0.1;
  // latitude rings: the shell's horizontal contours at increasing height
  for (let k = 1; k <= 4; k += 1) {
    const lat = (k / 5) * (Math.PI / 2);
    const rr = r * Math.cos(lat);
    const zz = r * state.height * Math.sin(lat);
    if (rr < 1.5) continue;
    const col = k === 1 && hot ? WHITE : k < 3 ? C[5] : C[4];
    groundRing(ctx, project, ground, {
      radius: rr,
      z: zz,
      color: col,
      alpha: alpha * (k === 1 ? 0.85 : 0.45),
      thickness: 1,
      segments: Math.max(18, Math.ceil(rr * 1.4)),
    });
  }
  // meridians: 8 vertical arcs from the ground rim to the pole
  for (let m = 0; m < 8; m += 1) {
    const az = (m / 8) * TAU + 0.2;
    let prev = null;
    for (let k = 0; k <= 5; k += 1) {
      const lat = (k / 5) * (Math.PI / 2);
      const rr = r * Math.cos(lat);
      const zz = r * state.height * Math.sin(lat);
      const wp = { x: ground.x + Math.cos(az) * rr, y: ground.y + Math.sin(az) * rr, z: zz };
      if (prev) worldLine(ctx, project, prev, wp, k < 2 && hot ? C[6] : C[4], alpha * 0.32);
      prev = wp;
    }
  }
  // bright ground rim
  groundRing(ctx, project, ground, { radius: r, color: hot ? WHITE : C[6], alpha: alpha * 0.75, thickness: 1, segments: Math.max(20, Math.ceil(r * 1.4)) });
  // dust kicked up at the dome's foot
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * TAU + rand(seed, i, 81) * 0.4;
    const d = r * randRange(seed, i, 82, 0.8, 1.05);
    const wp = { x: ground.x + Math.cos(a) * d, y: ground.y + Math.sin(a) * d, z: 1 + rand(seed, i, 83) * 5 * (1 - state.grow) };
    const q = projectWorld(project, wp);
    ellipseFill(ctx, q.x, q.y, 2 + rand(seed, i, 84) * 2, 1.6 + rand(seed, i, 85), STONE.dust, alpha * 0.3 * (1 - state.grow));
  }
}

// ---- drawing helpers: dent, cracks, shock ring, dust -----------------------------------------------

/** The dent the hammer head knocked into the floor: a dark dish with chipped lips and radial cracks. */
function drawDent(ctx, project, ground, facing, age, seed) {
  const fade = 1 - smooth(DENT_LIFE - 0.4, DENT_LIFE, age);
  if (fade <= 0.02) return;
  const p = projectWorld(project, ground);
  groundDisc(ctx, project, ground, 10, {
    step: 1,
    alphaAt: (u) => (u < 0.5 ? 0.62 : 0.4) * fade,
    colorAt: (u, wx, wy) => {
      const n = rand(seed, Math.round(wx * 3), Math.round(wy * 3), 41);
      return u < 0.4 ? SOOT : n > 0.7 ? STONE.dark : STONE.shade;
    },
  });
  groundRing(ctx, project, ground, { radius: 9.4, color: STONE.light, alpha: 0.34 * fade });
  groundRing(ctx, project, ground, { radius: 6.8, color: STONE.dark, alpha: 0.42 * fade });
  // hot pit glows for a moment after the strike
  const heat = 1 - smooth(0.1, 0.9, age);
  if (heat > 0.02) {
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * TAU + rand(seed, i, 42) * 0.7;
      const r = randRange(seed, i, 43, 1, 6);
      const q = projectWorld(project, { x: ground.x + Math.cos(a) * r, y: ground.y + Math.sin(a) * r, z: 0.6 });
      glowPx(ctx, q.x, q.y, 4 + 3 * heat, i % 2 ? C[5] : "#ff8a2a", 0.4 * heat * fade);
    }
  }
  // radial cracks split out of the dent
  const f = normalizeFacing(facing);
  const fa = Math.atan2(f.y, f.x);
  const grow = ease.outCubic(clamp(age / 0.14));
  for (let c = 0; c < 7; c += 1) {
    const ang = fa * 0.22 + (c / 7) * TAU + randRange(seed, c, 51, -0.24, 0.24);
    const len = randRange(seed, c, 52, 8, 15) * grow;
    let prev = { x: ground.x, y: ground.y, z: 0 };
    const segs = 4;
    for (let k = 1; k <= segs; k += 1) {
      const d = (len * k) / segs;
      const wob = randRange(seed, c * 11 + k, 53, -1.4, 1.4);
      const wp = { x: ground.x + Math.cos(ang) * d - Math.sin(ang) * wob, y: ground.y + Math.sin(ang) * d + Math.cos(ang) * wob, z: 0 };
      worldLine(ctx, project, prev, wp, STONE.light, 0.55 * fade);
      worldLine(ctx, project, prev, wp, SOOT, 0.8 * fade);
      worldPx(ctx, project, wp, C[4], 0.5 * fade);
      prev = wp;
    }
  }
  // a few sparks riding the crack front
  if (age < 0.5) {
    for (let i = 0; i < 6; i += 1) {
      const a = rand(seed, i, 55) * TAU;
      const r = randRange(seed, i, 56, 2, 13) * grow;
      const wp = { x: ground.x + Math.cos(a) * r, y: ground.y + Math.sin(a) * r, z: 0.7 + rand(seed, i, 57) * 2 };
      const q = projectWorld(project, wp);
      style(ctx, age < 0.2 ? WHITE : C[5], (1 - age / 0.5) * 0.8);
      pixel(ctx, q.x, q.y);
    }
  }
}

/** A wall of dust rolling out along the floor, both ways along the facing. */
function drawDustRoll(ctx, project, ground, facing, age, seed, time) {
  if (age < 0 || age > DUST_LIFE + 0.35) return;
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const fade = tailFade(time);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 11; i += 1) {
      const salt = side > 0 ? 300 : 340;
      const life = randRange(seed, i, salt, 0.6, DUST_LIFE);
      const t0 = rand(seed, i, salt + 1) * 0.08;
      const a = age - t0;
      if (a <= 0 || a > life) continue;
      const u = a / life;
      const d0 = randRange(seed, i, salt + 2, 1, 6);
      const speed = randRange(seed, i, salt + 3, 18, 56);
      const dist = d0 + speed * a;
      const lateral = (rand(seed, i, salt + 4) - 0.5) * 7;
      const wx = ground.x + f.x * dist * side + right.x * lateral;
      const wy = ground.y + f.y * dist * side + right.y * lateral;
      const wz = 1 + a * randRange(seed, i, salt + 5, 5, 15);
      const radius = randRange(seed, i, salt + 6, 2.4, 5) * (1 + a * 1.1);
      const alpha = Math.pow(1 - u, 1.1) * 0.55 * fade;
      drawPuff(ctx, project, { x: wx, y: wy, z: wz }, radius, alpha, rand(seed, i, salt + 7) > 0.5 ? STONE.dust : STONE.light, true);
    }
    // lower trailing haze hugging the floor
    for (let i = 0; i < 6; i += 1) {
      const salt = side > 0 ? 380 : 400;
      const life = randRange(seed, i, salt, 0.7, 1.3);
      const a = age;
      if (a <= 0 || a > life) continue;
      const u = a / life;
      const dist = 4 + randRange(seed, i, salt + 1, 10, 28) * ease.outCubic(u);
      const lateral = (rand(seed, i, salt + 2) - 0.5) * 10;
      const wp = { x: ground.x + f.x * dist * side + right.x * lateral, y: ground.y + f.y * dist * side + right.y * lateral, z: 0.8 + rand(seed, i, salt + 3) * 2.5 };
      drawPuff(ctx, project, wp, 3 + 5 * u, 0.18 * (1 - u) * fade, STONE.dust, false);
    }
  }
  // dust lifting straight off the dent
  for (let i = 0; i < 8; i += 1) {
    const t0 = 0.01 + rand(seed, i, 420) * 0.12;
    const a = age - t0;
    const life = randRange(seed, i, 421, 0.5, 0.95);
    if (a <= 0 || a > life) continue;
    const u = a / life;
    const wp = {
      x: ground.x + (rand(seed, i, 422) - 0.5) * 10,
      y: ground.y + (rand(seed, i, 423) - 0.5) * 8,
      z: 1.4 + ease.outCubic(u) * randRange(seed, i, 424, 8, 22),
    };
    drawPuff(ctx, project, wp, randRange(seed, i, 425, 3.2, 6) * (1 + u * 0.5), 0.6 * (1 - u) * fade, rand(seed, i, 426) > 0.5 ? STONE.light : STONE.dust, true);
  }
}

function drawPuff(ctx, project, wp, r, alpha, color, lit) {
  if (alpha <= 0.02 || r <= 0.5) return;
  const p = projectWorld(project, wp);
  ellipseFill(ctx, p.x, p.y, r, r * 0.8, color, Math.min(1, alpha));
  if (alpha > 0.22) {
    ellipseFill(ctx, p.x - r * 0.22, p.y - r * 0.28, r * 0.58, r * 0.45, lit ? mixHex(color, "#ffffff", 0.4) : color, Math.min(1, alpha * 0.6));
  }
}

// ---- closed-form ballistic bodies: rocks, chips, grit, sparks, motes ------------------------------

/**
 * A world-space ballistic body thrown from the slam: z(t) is a real parabola, optional one bounce, then rests with
 * z = 0 exactly from `landT` on. `groundAt(t)` freezes its x/y at the last landing.
 */
export function ballistic({ spawnT, x0, y0, vx, vy, vz, z0 = 0, g = G, bounce = 0 }) {
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * g * z0)) / g;
  const vz2 = bounce > 0 ? bounce * (vz + Math.sqrt(2 * g * z0)) : 0;
  const tg2 = bounce > 0 ? (2 * vz2) / g : 0;
  const landT = spawnT + tg1 + tg2;
  const p1 = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: p1.x + vx * tg2, y: p1.y + vy * tg2 };
  return {
    spawnT,
    landT,
    peakZ: z0 + (vz * vz) / (2 * g),
    zAt(t) {
      const age = t - spawnT;
      if (age <= 0) return z0;
      if (age <= tg1) return Math.max(0, z0 + vz * age - 0.5 * g * age * age);
      if (age < tg1 + tg2) {
        const a2 = age - tg1;
        return Math.max(0, vz2 * a2 - 0.5 * g * a2 * a2);
      }
      return 0;
    },
    groundAt(t) {
      const age = t - spawnT;
      if (age <= 0) return { x: x0, y: y0 };
      if (age <= tg1) return { x: x0 + vx * age, y: y0 + vy * age };
      if (age <= tg1 + tg2) {
        const a2 = age - tg1;
        return { x: p1.x + vx * a2, y: p1.y + vy * a2 };
      }
      return { x: rest.x, y: rest.y };
    },
  };
}

/** Rocks thrown up out of the dent: 14 chunks, the first three are big bouncers (the acceptance debris). */
export function debrisOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = capture(resolveAnchor, facing);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  return Array.from({ length: 14 }, (_, i) => {
    const big = i < 3;
    const side = rand(S, i, 201) > 0.5 ? 1 : -1;
    const fwd = randRange(S, i, 202, big ? 4 : 1, big ? 26 : 20) * side;
    const lat = randRange(S, i, 203, -9, 9);
    const speed = randRange(S, i, 204, 14, big ? 36 : 58);
    const body = ballistic({
      spawnT: HIT,
      x0: cap.ground.x + f.x * randRange(S, i, 205, -2, 3) + right.x * lat * 0.25,
      y0: cap.ground.y + f.y * randRange(S, i, 205, -2, 3) + right.y * lat * 0.25,
      vx: f.x * fwd * 2.2 + right.x * lat * 2.4,
      vy: f.y * fwd * 2.2 + right.y * lat * 2.4,
      vz: randRange(S, i, 206, big ? 96 : 66, big ? 132 : 118),
      z0: randRange(S, i, 207, 1, 3),
      bounce: big || i % 4 === 0 ? 0.4 : 0,
    });
    return {
      i,
      big,
      size: big ? 2 : 1,
      color: S % 2 ? STONE.body : STONE.shade,
      glint: rand(S, i, 208) > 0.4,
      heat: big && rand(S, i, 209) > 0.5 ? randRange(S, i, 210, 0.3, 0.8) : 0,
      ...body,
    };
  });
}

function drawDebris(ctx, project, t, specs, seed, time) {
  const fade = tailFade(time);
  for (const spec of specs) {
    if (t < spec.spawnT) continue;
    const pos = spec.groundAt(t);
    const z = spec.zAt(t);
    const q = projectWorld(project, { x: pos.x, y: pos.y, z });
    const X = Math.round(q.x);
    const Y = Math.round(q.y);
    const s = spec.size;
    // settled stones stay on the floor for the rest of the one-shot (their pop at the very end is the sample end)
    const alpha = z > 0.6 ? fade : 0.9;
    if (z > 0.6) {
      style(ctx, spec.color, alpha);
      ctx.fillRect(X - (s > 1 ? 1 : 0), Y - s, s * 2, s + 1);
      style(ctx, STONE.light, 0.8 * alpha);
      ctx.fillRect(X, Y - s, 1, 1);
      const heat = spec.heat > 0 ? clamp(spec.heat - (t - spec.spawnT) * 0.4) : 0;
      if (heat > 0.05) glowPx(ctx, X, Y, 3 + 3 * heat, "#ffc23d", 0.3 * heat);
    } else {
      // settled: a chipped stone with a lit top facet, and it stays put for the rest of the sample
      style(ctx, STONE.dark, alpha);
      ctx.fillRect(X - s, Y, s * 2 + 1, 1);
      style(ctx, spec.color, alpha);
      ctx.fillRect(X - s + 1, Y - 1, Math.max(1, s * 2 - 1), 1);
      if (spec.glint && rand(seed, spec.i, Math.floor(t * 6)) > 0.6) {
        style(ctx, STONE.light, 0.85 * alpha);
        ctx.fillRect(X, Y - 1, 1, 1);
      }
    }
  }
  // dust kicked up when the rocks come down
  for (const spec of specs) {
    if (t < spec.landT || t > spec.landT + 0.3) continue;
    const age = t - spec.landT;
    const pos = spec.groundAt(t);
    drawPuff(ctx, project, { x: pos.x, y: pos.y, z: 0.8 + age * 2 }, 2 + age * 6, 0.4 * (1 - age / 0.3) * fade, STONE.dust, false);
  }
}

function drawGrit(ctx, project, t, specs, time) {
  const fade = tailFade(time);
  for (const spec of specs) {
    if (t < spec.spawnT) continue;
    const life = spec.landT + 0.35;
    if (t > life) continue;
    const pos = spec.groundAt(t);
    const z = spec.zAt(t);
    const q = projectWorld(project, { x: pos.x, y: pos.y, z });
    const alpha = fade * (t > spec.landT ? 1 - (t - spec.landT) / 0.35 : 1);
    style(ctx, spec.color, alpha);
    ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
  }
}

/** 20 grit specks and 14 force motes skidding out along the floor (upstream P.GRIT / P.MOTE). */
export function gritOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = capture(resolveAnchor, facing);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  return Array.from({ length: 20 }, (_, i) => {
    const side = i % 2 ? -1 : 1;
    const body = ballistic({
      spawnT: HIT,
      x0: cap.ground.x + right.x * randRange(S, i, 221, -3, 3),
      y0: cap.ground.y + right.y * randRange(S, i, 221, -3, 3),
      vx: (f.x * randRange(S, i, 222, 8, 26) + right.x * randRange(S, i, 223, -10, 10)) * side,
      vy: (f.y * randRange(S, i, 222, 8, 26) + right.y * randRange(S, i, 223, -10, 10)) * side,
      vz: randRange(S, i, 224, 34, 96),
      z0: randRange(S, i, 225, 0.5, 2),
    });
    return { i, color: i % 3 === 0 ? STONE.light : STONE.body, ...body };
  });
}

export function motesOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = capture(resolveAnchor, facing);
  return Array.from({ length: 14 }, (_, i) => {
    const side = i % 2 ? -1 : 1;
    return {
      i,
      spawnT: HIT + rand(S, i, 231) * 0.03,
      life: randRange(S, i, 232, 0.18, 0.34),
      speed: randRange(S, i, 233, 60, 130),
      side,
      lift: randRange(S, i, 234, 0, 3),
      color: i % 2 ? C[6] : C[5],
      center: cap.ground,
    };
  });
}

/** 24 sparks fanning up off the stone, forward-biased. */
export function sparksOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = capture(resolveAnchor, facing);
  const f = normalizeFacing(facing);
  return Array.from({ length: 24 }, (_, i) => {
    const a = randRange(S, i, 241, -1.2, 1.2);
    const speed = randRange(S, i, 242, 80, 190);
    return {
      i,
      spawnT: HIT,
      life: randRange(S, i, 243, 0.12, 0.42),
      x0: cap.ground.x + f.x * rand(S, i, 244) * 4,
      y0: cap.ground.y + f.y * rand(S, i, 244) * 4,
      vx: f.x * Math.cos(a) * speed,
      vy: f.y * Math.cos(a) * speed,
      vz: 30 + Math.sin(a) * speed,
    };
  });
}

// ---- drawing helpers: charge, target reaction -----------------------------------------------------

function drawCharge(ctx, project, cap, t, seed) {
  const p = projectWorld(project, cap.hand);
  const k = clamp(t / HIT);
  glowPx(ctx, p.x, p.y, 8 + 10 * k, C[4], 0.2 + 0.3 * k);
  glowPx(ctx, p.x, p.y, 3 + 3 * k, WHITE, 0.35 + 0.3 * k);
  for (let i = 0; i < 8; i += 1) {
    const a = rand(seed, i, 91) * TAU + t * 6;
    const r = (1 - k) * randRange(seed, i, 92, 10, 22) + 2;
    const q = projectWorld(project, { x: cap.hand.x + Math.cos(a) * r, y: cap.hand.y + Math.sin(a) * r, z: cap.hand.z + (rand(seed, i, 93) - 0.5) * 8 });
    style(ctx, i % 2 ? C[6] : C[5], 0.5 * (1 - Math.abs(k - 0.6)));
    pixel(ctx, q.x, q.y);
  }
}

function drawTargetReaction(ctx, project, targetFeet, age, seed, time) {
  if (age < 0 || age > 1.5) return;
  const fade = (1 - clamp(age / 1.5)) * tailFade(time);
  groundDisc(ctx, project, targetFeet, 6 + 5 * clamp(age / 0.5), {
    step: 2,
    alphaAt: (u) => 0.24 * (1 - u) * fade,
    colorAt: () => STONE.dust,
  });
  if (age < 0.4) {
    const p = projectWorld(project, targetFeet);
    for (let i = 0; i < 5; i += 1) {
      const a = Math.PI + rand(seed, i, 111) * TAU * 0.3;
      const d = 8 + rand(seed, i, 112) * 14;
      linePx(ctx, p.x + Math.cos(a) * d * (1 - age / 0.4), p.y + Math.sin(a) * d - 3 * age, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d - 3 * age, STONE.dust, (1 - age / 0.4) * fade * 0.6);
    }
  }
}

// ---- sample contract --------------------------------------------------------------------------------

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
  const cap = capture(resolveAnchor, facing);
  const swing = buildSwing(cap, facing);
  const items = [];
  const groundPoint = { x: cap.ground.x, y: cap.ground.y };

  // ---- ground layer: the slam's floor signature -------------------------------------------------
  if (time >= HIT) {
    const age = time - HIT;
    items.push({
      id: "hammer-smash-ground",
      layer: "ground",
      groundPoint,
      contactWorld: { x: cap.ground.x, y: cap.ground.y, z: 0 },
      capture: "target.feet@0.15",
      draw(ctx, project) {
        drawDent(ctx, project, cap.ground, facing, age, seed);
      },
    });
    if (age < 0.3) {
      items.push({
        id: "hammer-smash-slam",
        layer: "world",
        groundPoint,
        contactWorld: { x: cap.ground.x, y: cap.ground.y, z: 0 },
        draw(ctx, project) {
          drawFloorSlam(ctx, project, cap.ground, facing, age, seed);
        },
      });
    }
    if (age < 0.66) {
      items.push({
        id: "hammer-smash-shock",
        layer: "ground",
        groundPoint,
        draw(ctx, project) {
          const u = clamp(age / 0.5);
          const r = 5 + 46 * ease.outCubic(u);
          groundRing(ctx, project, cap.ground, { radius: r, color: C[4], alpha: (1 - u) * 0.85, thickness: 2 });
          groundRing(ctx, project, cap.ground, { radius: r * 0.8, color: C[5], alpha: (1 - u) * 0.45 });
        },
      });
    }
    if (age <= DUST_LIFE + 0.3) {
      items.push({
        id: "hammer-smash-dust",
        layer: "ground",
        groundPoint,
        draw(ctx, project) {
          drawDustRoll(ctx, project, cap.ground, facing, age, seed, time);
        },
      });
    }
  } else {
    // wind-up: the ground scuffs where the two-handed hammer is hoisted (the arc's rise is folded into the swing)
    items.push({
      id: "hammer-smash-ready",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        const k = clamp(time / HIT);
        groundRing(ctx, project, cap.ground, { radius: 3 + 5 * k, color: STONE.dust, alpha: 0.18 + 0.2 * k });
        for (let i = 0; i < 5; i += 1) {
          const a = rand(seed, i, 96) * TAU;
          const q = projectWorld(project, { x: cap.casterFeet.x + Math.cos(a) * 4 * k, y: cap.casterFeet.y + Math.sin(a) * 4 * k, z: 0.8 });
          style(ctx, STONE.dust, 0.3 * k);
          pixel(ctx, q.x, q.y);
        }
      },
    });
  }

  // ---- world layer: the hammer's arc, head, body impact ------------------------------------------
  const phase = swingPhase(swing, time);
  if (phase && phase.fade > 0.02) {
    const hot = time >= HIT && time < HIT + 0.06 ? 1 : 0;
    items.push({
      id: "hammer-smash-arc",
      layer: "world",
      groundPoint,
      capture: "target.feet@0.15",
      draw(ctx, project) {
        const tail = phase.tail;
        const head = Math.max(phase.head, tail);
        drawCrescent(ctx, project, swing.arc, tail, head, { ramp: C, w: swing.w, alpha: phase.fade, hot, seed });
        drawHammerHead(ctx, project, swing.arc, head, phase.fade, seed + 17);
      },
    });
  }
  if (time < HIT) {
    items.push({
      id: "hammer-smash-charge",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawCharge(ctx, project, cap, time, seed);
      },
    });
  }

  if (time >= HIT) {
    const age = time - HIT;
    // the white rays and the force dome are world content with real height (independent from the ground layer)
    if (age < RAY_LIFE) {
      items.push({
        id: "hammer-smash-rays",
        layer: "world",
        groundPoint,
        draw(ctx, project) {
          drawSlamRays(ctx, project, cap.ground, facing, age, seed);
        },
      });
    }
    const dome = domeState(time);
    if (dome) {
      items.push({
        id: "hammer-smash-dome",
        layer: "world",
        groundPoint,
        domeRadius: dome.radius,
        draw(ctx, project) {
          drawForceDome(ctx, project, cap.ground, dome, seed);
        },
      });
    }
    // the target takes the flat of the slam at chest height, then flies back
    if (age <= 0.4) {
      items.push({
        id: "hammer-smash-impact",
        layer: "world",
        groundPoint: { x: cap.hit.x, y: cap.hit.y },
        actor: "target",
        relativeOrder: 1,
        hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
        capture: "target.hit@0.15",
        draw(ctx, project) {
          drawAirImpact(ctx, project, cap.hit, age, C, seed, 520, 1.25, 0.36);
        },
      });
    }
    // flying bodies
    const debris = debrisOf(resolveAnchor, facing, seed);
    for (const spec of debris) {
      items.push({
        id: `hammer-smash-debris-${spec.i}`,
        layer: "world",
        groundPoint: { x: spec.groundAt(time).x, y: spec.groundAt(time).y },
        draw(ctx, project) {
          drawDebris(ctx, project, time, [spec], seed, time);
        },
      });
    }
    const grit = gritOf(resolveAnchor, facing, seed);
    items.push({
      id: "hammer-smash-grit",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawGrit(ctx, project, time, grit, time);
      },
    });
    const motes = motesOf(resolveAnchor, facing, seed);
    items.push({
      id: "hammer-smash-motes",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        for (const mote of motes) {
          const a = time - mote.spawnT;
          if (a < 0 || a > mote.life) continue;
          const u = a / mote.life;
          const d = mote.speed * a;
          const q = projectWorld(project, {
            x: mote.center.x + facing.x * d * mote.side,
            y: mote.center.y + facing.y * d * mote.side,
            z: 1 + mote.lift + a * 2,
          });
          style(ctx, mote.color, (1 - u) * 0.85 * tailFade(time));
          ctx.fillRect(Math.round(q.x), Math.round(q.y), 2, 1);
        }
      },
    });
    const sparks = sparksOf(resolveAnchor, facing, seed);
    items.push({
      id: "hammer-smash-sparks",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        for (const spark of sparks) {
          const a = time - spark.spawnT;
          if (a < 0 || a > spark.life) continue;
          const u = a / spark.life;
          const q = projectWorld(project, {
            x: spark.x0 + spark.vx * a,
            y: spark.y0 + spark.vy * a,
            z: Math.max(0, spark.vz * a - 260 * a * a),
          });
          style(ctx, u < 0.4 ? WHITE : u < 0.7 ? C[5] : C[3], 1 - u * u);
          pixel(ctx, q.x, q.y);
        }
      },
    });
    // the shoved target's dust trail (current foot anchor: dynamic dust, captures stay frozen)
    const targetFeetNow = queryAnchor(resolveAnchor, "target", "feet", time, facing);
    items.push({
      id: "hammer-smash-target-dust",
      layer: "world",
      groundPoint: { x: cap.ground.x, y: cap.ground.y },
      draw(ctx, project) {
        drawTargetReaction(ctx, project, targetFeetNow, age, seed, time);
      },
    });
    // warm glow left on the struck stone until the dust settles
    if (age < 1.7) {
      items.push({
        id: "hammer-smash-ember",
        layer: "world",
        groundPoint,
        draw(ctx, project) {
          const glow = Math.exp(-age / 0.5);
          const p = projectWorld(project, cap.ground);
          glowPx(ctx, p.x, p.y - 1, 10 + 8 * glow, "#ff8a2a", 0.3 * glow * tailFade(time));
        },
      });
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx hammer-smash, MIT) for the horizontal reference canvas. */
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

// ---- telemetry / acceptance hooks -------------------------------------------------------------------
/** The fixed slam geometry: arc through the captured floor contact, centered on the captured hand. */
export function arcGeometry(resolveAnchor, facing = EAST) {
  const cap = capture(resolveAnchor, facing);
  const swing = buildSwing(cap, facing);
  return {
    hitT: HIT,
    capture: cap,
    center: swing.arc.center,
    radius: swing.arc.R,
    hitTheta: swing.arc.hitTheta,
    strike: { ...cap.ground },
    hitPoint: { ...cap.hit },
    start: arcPoint(swing.arc, swing.arc.theta0),
    end: arcPoint(swing.arc, swing.arc.theta1),
    domeStart: HIT + DOME_DELAY,
    domeEnd: HIT + DOME_DELAY + DOME_LIFE,
  };
}

/** The floor contact: the target's feet at 0.15 s with z forced to 0 (ground contract). */
export function slamGround(resolveAnchor, facing = EAST) {
  const cap = capture(resolveAnchor, facing);
  return { t: HIT, sourceActor: "target", sourceHook: "feet", sourceWorld: cap.targetFeet, contactWorld: { x: cap.ground.x, y: cap.ground.y, z: 0 } };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    hit: HIT,
    drop: HIT,
    stop: STOP,
    swingT0: SWING_T0,
    swingSweep: HIT,
    trail: TRAIL,
    domeStart: HIT + DOME_DELAY,
    domeEnd: HIT + DOME_DELAY + DOME_LIFE,
    rayLife: RAY_LIFE,
    duration: DURATION,
    targetGap: TARGET_GAP,
    knockback: KNOCKBACK,
    lift: LIFT,
  }),
  capture,
  targetMoveAt,
  buildSwingArc,
  buildSwing,
  arcPoint,
  angleAt,
  swingPhase,
  arcGeometry,
  slamGround,
  domeState,
  debrisOf,
  gritOf,
  motesOf,
  sparksOf,
  ballistic,
});