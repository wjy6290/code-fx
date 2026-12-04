// Sample — pixelfx moves/sword-combo (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/moves/sword-combo.js`. Its beats are preserved exactly: a sword slash at
// 0s, a crossing double cut at 0.5s (down cut 0.56s, up cut closes the X at 0.66s), and a two-handed heavy cleave
// at 1.04s that lands in the floor at 1.375s and keeps dust/cracks alive while the target is thrown (one-shot,
// 2.975s total, 30 fps). Each stroke keeps the upstream palette identity: cooling blue for the slash, magenta for
// the crossing double cut, ember orange for the cleave.
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * the caster *walks the combo forward along the selected ground direction*: `scene.caster.moveAt(t, {facing})`
//     is a pure real displacement of three 11-unit strides (33 world units in total), one per stroke. The strides
//     are synced to the strokes (stride 1 done before the 0.5s cue, stride 2 done before the 1.04s cue, the
//     finisher step lands before the cleave hit at 1.375s). The host hands `moveAt` the current scene facing, so
//     the advance (and every trace it leaves) rotates with the eight-direction selector instead of staying on an
//     absolute +x axis.
//   * every slash is rebuilt as a world-space circle in the vertical plane that contains the caster->strike
//     direction: the crescent is a projected ribbon (not a screen ellipse), so it reads correctly from the fixed
//     camera. Each arc passes exactly through the captured hit point of its stroke, so the whole swing rotates
//     with the facing.
//   * the target is staged in front of the caster along the same facing and shoved along it: upstream `hits[].push`
//     is rebuilt as `scene.target.moveAt(t, {facing})` (one shove per cut, then the cleave throw from `hits[].y`),
//     26 world units of knock-back in total with the final knock-up preserved. The target's chest anchors are the
//     capture of every cut hit beat, so the strikes land where the target really is at that fixed time.
//   * all capture times are fixed offsets from the upstream cues (0.06 / 0.5+0.06 / 0.5+0.16 / 1.04+0.335), and
//     every hit, swing arc, floor contact and stride scuff is a fixed-time `resolveAnchor` query: a host can jump
//     to any frame (including the finisher aftermath) and the earlier geometry keeps the rotated world position it
//     was captured at.
//   * the cleave arc ends exactly on the floor at the target's feet: its ground contact is z = 0, with a white
//     slam star, radial cracks, rolling dust, grit and rising embers until the sample end.
//
// Determinism: pure frame function of (t, seed, facing, resolveAnchor); no module state, hash random only.

import {
  PALETTES,
  TAU,
  clamp,
  ease,
  fitPalette,
  len3,
  normalizeFacing,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  seg,
  smooth,
} from "../lib/math.mjs";
import {
  beamPx,
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  pixel,
  projectWorld,
  px,
  sparkle,
  style,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/moves/sword-combo.js";

export const id = "sword-combo";
export const name = "三连斩·进击";
export const referenceEffectId = "pixelfx:moves/sword-combo";
export const duration = 2.975; // upstream meta.duration: FINISH (1.375) + 1.6s aftermath
export const loop = false;
export const defaultSeed = 1;
export const description =
  "三段突进连斩：蓝弧斜劈 → 0.5s 双弧交叉（下切+上撩合拢成 X） → 1.04s 重劈砸地 1.375s 命中，地面崩裂、碎石与扬尘持续到 2.975s；施法者每段踏前一步。";

export const keyframes = Object.freeze([
  { t: 0, label: "起手·第一斩" },
  { t: 0.06, label: "第一斩命中" },
  { t: 0.56, label: "二连·下切命中" },
  { t: 0.66, label: "二连·上撩·X 合拢" },
  { t: 1.04, label: "重劈起势" },
  { t: 1.375, label: "重劈砸地" },
  { t: 1.9, label: "崩裂扩散" },
  { t: 2.6, label: "尘土落定" },
]);

// ---- upstream cue timing (s) --------------------------------------------------------------------
const A = 0; // sword-slash cue
const B = 0.5; // double-slash cue
const C = 1.04; // heavy-cleave cue
// Hits are the upstream relative hit times shifted by the chain cues (sword-combo.js shiftHits).
const HIT = Object.freeze({ slash: 0.06, doubleDown: B + 0.06, doubleUp: B + 0.16, cleave: C + 0.335 });
// Upstream hit-stop lengths (hits[].stop).
const STOP = Object.freeze({ slash: 0.14, doubleDown: 0.05, doubleUp: 0.14, cleave: 0.2 });
const DOUBLE_UP_T0 = B + 0.14; // double-slash.js: UP = 0.14 (local)
const CLEAVE_RAISE = C + 0.2; // heavy-cleave.js: RAISE = 0.2 (local)
const CLEAVE_SWING = 0.135; // heavy-cleave.js: SWING = 0.135 (local)
const FINISH = HIT.cleave;
const DURATION = 2.975;

// ---- facing-relative movement (world units) -----------------------------------------------------
// Upstream steps 10 + 10 sprite px at the 0.5 / 1.04 cues (final pose x = 16). The fixed-camera oblique view
// needs a readable advance (the acceptance floor is a >20 design-px foot displacement between t=0 and t=end),
// so one stride is 11 world units: three strides = 33 world units of travel along the selected ground facing,
// walked in lockstep with the three strokes. The world displacement is always facing*33; on screen the projection
// keeps it 33 design px for east/west and compresses north/south by the 0.55 depth factor. Documented deviation:
// upstream 20 px on a 264-px-wide side view (~7.6% of the stage); 33 px on the 320-px oblique stage (~10.3%),
// i.e. the same "walking forward" read, enlarged enough to assert.
const STEP = 11;
const STRIDES = 3;
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot at t = 0 (same origin for all facings)
// Melee staging: the target stands TARGET_GAP world units ahead of the caster's start along the selected facing
// (for +x facing this is exactly the previous absolute target start (-38, 34)), and the four hit shoves add up to
// KNOCKBACK world units of knock-back along that same facing.
const TARGET_GAP = 32;
const SHOVES = Object.freeze({ slash: 5, doubleDown: 4, doubleUp: 5, cleave: 12 });
const KNOCKBACK = SHOVES.slash + SHOVES.doubleDown + SHOVES.doubleUp + SHOVES.cleave;
const EAST = Object.freeze({ x: 1, y: 0 });

/** Read the ground facing from the host context `{ facing }` (also tolerates a bare unit vector). */
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalizeFacing(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalizeFacing(context);
  }
  return EAST;
}

/** Eased 0..1 progress of stride `index` (one stride per stroke). */
function strideProgress(index, t) {
  const t0 = [0.2, 0.8, 1.06][index];
  const t1 = [0.38, 0.98, 1.26][index];
  return smooth(t0, t1, t);
}
/** Absolute caster foot position at t: three real strides along `facing`, then hold (z = 0). */
export function moveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  const strides = strideProgress(0, time) + strideProgress(1, time) + strideProgress(2, time);
  return { x: START.x + facing.x * STEP * strides, y: START.y + facing.y * STEP * strides, z: 0 };
}
/** Knock-back of the target along `facing`: one shove per cut, then the cleave throws it up and back (upstream hits.push/y). */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  const shoved =
    SHOVES.slash * smooth(HIT.slash, HIT.slash + 0.06, time) +
    SHOVES.doubleDown * smooth(HIT.doubleDown, HIT.doubleDown + 0.06, time) +
    SHOVES.doubleUp * smooth(HIT.doubleUp, HIT.doubleUp + 0.06, time) +
    SHOVES.cleave * smooth(HIT.cleave, HIT.cleave + 0.24, time);
  const lift = (() => {
    const u = seg(time, HIT.cleave, 2.15);
    return u <= 0 || u >= 1 ? 0 : 7 * Math.sin(Math.PI * u);
  })();
  const reach = TARGET_GAP + shoved;
  return { x: START.x + facing.x * reach, y: START.y + facing.y * reach, z: lift };
}

export const scene = Object.freeze({
  caster: Object.freeze({ moveAt }),
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- palettes (upstream per-stroke ramps) --------------------------------------------------------
const RAMP_SLASH = fitPalette(["#212f6b", "#2c58aa", "#3a8bd8", "#62c8f4", "#b8c9e8", "#e8f1ff", "#ffffff"], 8);
const RAMP_DOUBLE = fitPalette(["#2a0a22", "#5e1238", "#a01f4e", "#e0386a", "#ff86a6", "#ffd2dd", "#ffffff"], 8);
const RAMP_CLEAVE = fitPalette(PALETTES.fire, 8);
const SOOT = fitPalette(PALETTES.soot, 4);
const WHITE = "#ffffff";
const INK = "#1a1422";

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalizeFacing(facing ?? EAST);
  const right = rightOf(f);
  if (actor === "target") {
    const feet = targetMoveAt(time, { facing: f });
    if (hook === "feet") return { ...feet };
    if (hook === "hand") return { x: feet.x - f.x * 5.6 + right.x * 2.4, y: feet.y - f.y * 5.6 + right.y * 2.4, z: feet.z + 16.2 };
    return { x: feet.x - f.x * 1.2, y: feet.y - f.y * 1.2, z: feet.z + 13.2 };
  }
  const feet = moveAt(time, { facing: f });
  if (hook === "feet") return { ...feet };
  if (hook === "hand") {
    return { x: feet.x + f.x * 5.7 + right.x * 2.4, y: feet.y + f.y * 5.7 + right.y * 2.4, z: 16.9 };
  }
  return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

/** All fixed-time captures the combo commits to (queried at the upstream hit beats only). */
export function capture(resolveAnchor, facing = { x: 1, y: 0 }) {
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, facing);
  const groundOf = (p) => ({ x: p.x, y: p.y, z: 0 });
  return Object.freeze({
    slash: Object.freeze({ hand: at("caster", "hand", HIT.slash), hit: at("target", "hit", HIT.slash), feet: at("caster", "feet", HIT.slash), targetFeet: at("target", "feet", HIT.slash) }),
    doubleDown: Object.freeze({ hand: at("caster", "hand", HIT.doubleDown), hit: at("target", "hit", HIT.doubleDown), feet: at("caster", "feet", HIT.doubleDown), targetFeet: at("target", "feet", HIT.doubleDown) }),
    doubleUp: Object.freeze({ hand: at("caster", "hand", HIT.doubleUp), hit: at("target", "hit", HIT.doubleUp), feet: at("caster", "feet", HIT.doubleUp), targetFeet: at("target", "feet", HIT.doubleUp) }),
    cleave: Object.freeze({
      hand: at("caster", "hand", HIT.cleave),
      hit: at("target", "hit", HIT.cleave),
      feet: at("caster", "feet", HIT.cleave),
      targetFeet: at("target", "feet", HIT.cleave),
      // the finisher lands on the floor: the target's ground contact, height forced to 0 (z=0 by contract).
      ground: Object.freeze(groundOf(at("target", "feet", HIT.cleave))),
    }),
  });
}

// ---- world-space swing arcs ---------------------------------------------------------------------
//
// A swing is a circle in the vertical plane spanned by the ground direction `u` (caster -> strike point) and
// world up. angle 0 = forward along u, +pi/2 = straight up, -pi/2 = down. Every swing is built so the captured
// strike point sits exactly on the circle (`hitTheta`, radius = |strike - hand|); `dir` -1 sweeps down through
// the strike, +1 sweeps up through it.
function buildSwingArc(hand, strike, facing, opts) {
  const f = normalizeFacing(facing ?? { x: 1, y: 0 });
  const dx = strike.x - hand.x;
  const dy = strike.y - hand.y;
  const dz = strike.z - hand.z;
  const flat = Math.hypot(dx, dy);
  const u = flat > 1e-6 ? { x: dx / flat, y: dy / flat } : { x: f.x, y: f.y };
  const R = Math.max(6, len3({ x: dx, y: dy, z: dz }));
  const hitTheta = Math.atan2(dz, flat);
  const dir = opts.dir ?? -1;
  const back = opts.back ?? 2.2;
  const front = opts.front ?? 0.8;
  const theta0 = hitTheta + (dir < 0 ? back : -back);
  const theta1 = hitTheta + (dir < 0 ? -front : front);
  return Object.freeze({ center: { x: hand.x, y: hand.y, z: hand.z }, u, R, hitTheta, theta0, theta1, back, front, dir });
}

/** A world point on a swing arc. The floor clamps the swing so a low cut skims the ground instead of going under it. */
export function arcPoint(arc, theta) {
  const c = Math.cos(theta);
  return {
    x: arc.center.x + arc.u.x * arc.R * c,
    y: arc.center.y + arc.u.y * arc.R * c,
    z: Math.max(0, arc.center.z + arc.R * Math.sin(theta)),
  };
}
export const angleAt = (arc, progress) => arc.theta0 + (arc.theta1 - arc.theta0) * clamp(progress);

/** Build the three segment swings from the fixed captures. */
export function buildSwings(cap, facing) {
  return Object.freeze([
    Object.freeze({ id: "slash", stroke: 0, ramp: RAMP_SLASH, arc: buildSwingArc(cap.slash.hand, cap.slash.hit, facing, { dir: -1, back: 2.35, front: 0.75 }), t0: A, sweep: 0.06, hitT: HIT.slash, stop: STOP.slash, trail: 0.24, w: 9 }),
    Object.freeze({ id: "double-down", stroke: 1, ramp: RAMP_DOUBLE, arc: buildSwingArc(cap.doubleDown.hand, cap.doubleDown.hit, facing, { dir: -1, back: 2.1, front: 0.7 }), t0: B, sweep: 0.06, hitT: HIT.doubleDown, stop: STOP.doubleDown, trail: 0.24, w: 8 }),
    Object.freeze({ id: "double-up", stroke: 1, ramp: RAMP_DOUBLE, arc: buildSwingArc(cap.doubleUp.hand, cap.doubleUp.hit, facing, { dir: 1, back: 2.2, front: 0.75 }), t0: DOUBLE_UP_T0, sweep: 0.06, hitT: HIT.doubleUp, stop: STOP.doubleUp, trail: 0.26, w: 9 }),
    Object.freeze({ id: "cleave", stroke: 2, ramp: RAMP_CLEAVE, arc: buildSwingArc(cap.cleave.hand, cap.cleave.ground, facing, { dir: -1, back: 2.6, front: 0 }), t0: CLEAVE_RAISE, sweep: CLEAVE_SWING, hitT: HIT.cleave, stop: STOP.cleave, trail: 0.22, w: 14 }),
  ]);
}

/**
 * Hit-stop aware phase of a swing: while the blow stops time, the blade freezes at the angle it reached; after
 * the stop the whole swing clock is shifted, so the tail follows from where the edge stopped.
 */
export function swingPhase(swing, t) {
  if (t < swing.t0) return null;
  const motion = t <= swing.hitT ? t : t <= swing.hitT + swing.stop ? swing.hitT : t - swing.stop;
  const head = ease.outCubic(seg(motion, swing.t0, swing.t0 + swing.sweep));
  const tail = smooth(swing.hitT + swing.stop, swing.hitT + swing.stop + swing.trail, t);
  const life = swing.hitT + swing.stop + swing.trail + 0.06;
  const fade = 1 - smooth(life - 0.06, life, t);
  return { head, tail, fade, life };
}

// ---- drawing helpers -----------------------------------------------------------------------------

/** Projected crescent ribbon between arc progress `p0` (tail) and `p1` (head). */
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
      const prof = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.85)), 0.62);
      const hw = Math.max(1, Math.round(1 + opts.w * prof));
      const flicker = rand(opts.seed, i, 33) > 0.94 ? 1 : 0;
      for (let k = -hw; k <= hw + flicker; k++) {
        const rel = k / (hw + 1);
        const c = rel > 0.42 ? rim : rel > -0.32 ? body : dark;
        style(ctx, c, opts.alpha * (hot > 0.1 ? 1 : 0.82 + 0.18 * prof));
        pixel(ctx, q.x + nx * k, q.y + ny * k);
      }
      if (i % 6 === 2 && hw > 2) {
        glowPx(ctx, q.x + nx * (hw + 1), q.y + ny * (hw + 1), 4 + opts.w * 0.4, hot > 0.1 ? R[6] : R[4], (hot > 0.1 ? 0.45 : 0.2) * opts.alpha);
      }
    }
    prev = q;
  }
  // bright leading edge + tip glint
  const headP = projectWorld(project, arcPoint(arc, angleAt(arc, p1)));
  if (hot > 0.1) {
    disc(ctx, headP.x, headP.y, 2, WHITE, opts.alpha * 0.9);
    glowPx(ctx, headP.x, headP.y, 10, R[6], 0.5 * opts.alpha);
  } else {
    sparkle(ctx, headP.x, headP.y, 2, R[5], R[3], 0.55 * opts.alpha);
    glowPx(ctx, headP.x, headP.y, 6, R[4], 0.25 * opts.alpha);
  }
  // dotted trace of where the edge has already been
  const from = arc.theta0;
  let prevDot = null;
  for (let i = 0; i <= 16; i++) {
    const th = from + (angleAt(arc, Math.max(0.001, p0)) - from) * (i / 16);
    const q = projectWorld(project, arcPoint(arc, th));
    if (prevDot) {
      style(ctx, R[2], 0.28 * opts.alpha * (i / 16));
      pixel(ctx, q.x, q.y);
    }
    prevDot = q;
  }
}

/** Comic air-impact star on a world point (target chest cuts). */
function drawAirImpact(ctx, project, world, age, ramp, seed, salt, scale = 1) {
  const p = projectWorld(project, world);
  const hot = 1 - smooth(0, 0.06, age);
  if (hot > 0.02) {
    disc(ctx, p.x, p.y, 2 + 5 * hot * scale, WHITE, 0.85 * hot);
    glowPx(ctx, p.x, p.y, 16 + 10 * hot, ramp[5], 0.55 * hot);
    glowPx(ctx, p.x, p.y, 8, WHITE, 0.7 * hot);
  }
  const pop = ease.outBack(clamp(age / 0.05)) * (1 - smooth(0.06, 0.24, age));
  if (pop > 0.03) {
    const spikes = 6;
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * TAU + rand(seed, i, salt) * 0.8;
      const len = (8 + rand(seed, i, salt + 1) * 9) * pop * scale;
      const x1 = p.x + Math.cos(a) * len;
      const y1 = p.y + Math.sin(a) * len;
      beamPx(ctx, p.x + Math.cos(a) * 2, p.y + Math.sin(a) * 2, x1, y1, age < 0.05 ? 4 : 2, age < 0.05 ? WHITE : ramp[5], pop);
      sparkle(ctx, x1, y1, 1, WHITE, ramp[4], pop);
    }
    ellipseRing(ctx, p.x, p.y, 2 + 12 * ease.outCubic(clamp(age / 0.2)), (2 + 12 * ease.outCubic(clamp(age / 0.2))) * 0.8, age < 0.06 ? WHITE : ramp[4], (1 - clamp(age / 0.2)) * 0.7);
  }
  // sparks: ballistic world positions from the captured point
  for (let i = 0; i < 9; i++) {
    const life = randRange(seed, i, salt + 2, 0.12, 0.34);
    if (age > life) continue;
    const dir = rand(seed, i, salt + 3) * TAU;
    const speed = randRange(seed, i, salt + 4, 26, 78);
    const wx = world.x + Math.cos(dir) * speed * age;
    const wy = world.y + Math.sin(dir) * speed * age;
    const wz = world.z + randRange(seed, i, salt + 5, -8, 26) * age - 120 * age * age;
    const q = projectWorld(project, { x: wx, y: wy, z: Math.max(0, wz) });
    const u = age / life;
    style(ctx, u < 0.4 ? WHITE : u < 0.7 ? ramp[4] : ramp[2], 1 - u * u);
    pixel(ctx, q.x, q.y);
  }
}

/** Flat white slam star on the floor + grit fan (finisher ground contact, z = 0). */
function drawGroundSlam(ctx, project, ground, age, ramp, seed) {
  const p = projectWorld(project, ground);
  const hot = 1 - smooth(0, 0.07, age);
  if (hot > 0.02) {
    disc(ctx, p.x, p.y, 3 + 7 * hot, WHITE, 0.9 * hot);
    glowPx(ctx, p.x, p.y, 22 + 12 * hot, ramp[5], 0.5 * hot);
    glowPx(ctx, p.x, p.y, 10, WHITE, 0.65 * hot);
  }
  // star spikes along the floor plane (projected, so the oblique compression makes them read as a ground fan)
  const pop = ease.outBack(clamp(age / 0.05)) * (1 - smooth(0.08, 0.3, age));
  if (pop > 0.03) {
    const spikes = 7;
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * TAU + rand(seed, i, 71) * 0.6 - Math.PI / 2;
      const len = (10 + rand(seed, i, 72) * 16) * pop;
      const end = projectWorld(project, { x: ground.x + Math.cos(a) * len, y: ground.y + Math.sin(a) * len, z: 0 });
      const thick = age < 0.06 ? 3 : 1;
      linePx(ctx, p.x, p.y, end.x, end.y, age < 0.06 ? WHITE : ramp[5], pop);
      if (thick > 1) linePx(ctx, p.x + 1, p.y + 1, end.x + 1, end.y + 1, age < 0.06 ? WHITE : ramp[4], pop * 0.7);
    }
  }
  // grit chunks thrown off (ballistic, then settle as pebbles)
  for (let i = 0; i < 8; i++) {
    const life = randRange(seed, i, 73, 0.5, 1.1);
    const a = rand(seed, i, 74) * TAU;
    const speed = randRange(seed, i, 75, 16, 46);
    const up = randRange(seed, i, 76, 55, 115);
    const t = Math.min(age, life);
    const gx = ground.x + Math.cos(a) * speed * t;
    const gy = ground.y + Math.sin(a) * speed * t;
    const gz = Math.max(0, up * t - 190 * t * t);
    const q = projectWorld(project, { x: gx, y: gy, z: gz });
    const settled = gz <= 1;
    const fade = 1 - smooth(0.8, 1.25, age);
    if (fade <= 0.02) continue;
    style(ctx, settled ? SOOT[2] : ramp[4], fade);
    ctx.fillRect(Math.round(q.x), Math.round(q.y), settled ? 2 : 2, settled ? 1 : 2);
  }
}

/** Ground cracks racing out from the finisher contact, cooling toward soot over the aftermath. */
function drawGroundCracks(ctx, project, ground, age, seed) {
  const reach = 26 * ease.outCubic(clamp(age / 0.16));
  const heat = 1 - smooth(0.5, 1.6, age);
  for (let c = 0; c < 7; c++) {
    const baseAngle = (c / 7) * TAU + rand(seed, c, 81) * 0.7;
    const len = (10 + rand(seed, c, 82) * 22) * (c % 3 === 0 ? 1 : 0.8);
    let x = ground.x;
    let y = ground.y;
    let prev = projectWorld(project, { x, y, z: 0 });
    const segs = 5;
    for (let s = 1; s <= segs; s++) {
      const k = s / segs;
      if (reach < len * k) break;
      const a = baseAngle + rand(seed, c * 9 + s, 83) * 0.9 - 0.45;
      x += Math.cos(a) * (len / segs);
      y += Math.sin(a) * (len / segs);
      const q = projectWorld(project, { x, y, z: 0 });
      const hotCol = heat > 0.62 ? WHITE : heat > 0.3 ? RAMP_CLEAVE[5] : heat > 0.08 ? RAMP_CLEAVE[3] : SOOT[1];
      linePx(ctx, prev.x, prev.y, q.x, q.y, hotCol, 0.9);
      if (heat > 0.3 && s % 2 === 0) glowPx(ctx, q.x, q.y, 4, RAMP_CLEAVE[4], 0.16 * heat);
      prev = q;
    }
  }
}

/** Foot-scuff + takeoff dust left by one of the three strides (frozen at the stride's landing time). */
function drawStrideScuff(ctx, project, point, age, seed) {
  const fade = 1 - smooth(0.9, 1.6, age);
  if (fade > 0.02) {
    groundDisc(ctx, project, point, 4 + 2 * clamp(age / 0.3), {
      step: 1,
      alphaAt: (u) => (0.32 * (1 - u) * (1 - clamp(age / 0.5))) * fade,
      colorAt: () => SOOT[3],
    });
  }
  if (age < 0.36) {
    const k = 1 - age / 0.36;
    groundDisc(ctx, project, point, 5 + 8 * clamp(age / 0.36), {
      step: 2,
      alphaAt: (u) => 0.22 * k * (1 - u),
      colorAt: (u) => (u > 0.6 ? SOOT[3] : SOOT[2]),
    });
    for (let i = 0; i < 4; i++) {
      const life = randRange(seed, i, 91, 0.12, 0.28);
      if (age > life) continue;
      const a = rand(seed, i, 92) * TAU;
      const d = randRange(seed, i, 93, 4, 12) * age;
      const q = projectWorld(project, { x: point.x + Math.cos(a) * d, y: point.y + Math.sin(a) * d, z: 1 + 5 * age });
      style(ctx, SOOT[3], 1 - age / life);
      pixel(ctx, q.x, q.y);
    }
  }
  // the footprint itself: two dark boot dashes, kept for the whole combo
  const boot = projectWorld(project, point);
  style(ctx, SOOT[1], 0.55 * fade + 0.15);
  ctx.fillRect(Math.round(boot.x) - 3, Math.round(boot.y) - 1, 2, 1);
  ctx.fillRect(Math.round(boot.x) + 1, Math.round(boot.y) - 1, 2, 1);
}

/** Slash scar on the floor captured under a cut hit beat (fixed world point; never follows the target). */
function drawCutScar(ctx, project, point, age, ramp, seed) {
  const fade = 1 - smooth(1.6, 2.6, age);
  if (fade <= 0.02) return;
  const p = projectWorld(project, point);
  const heat = 1 - smooth(0.06, 0.5, age);
  groundDisc(ctx, project, point, 5 + 2 * clamp(age / 0.2), {
    step: 1,
    alphaAt: (u) => (0.35 * (1 - u) + 0.08) * fade,
    colorAt: () => SOOT[2],
  });
  const angle = rand(seed, Math.round(point.x * 7 + point.y * 13), 101) * TAU;
  const lx = Math.cos(angle) * 6;
  const ly = Math.sin(angle) * 6;
  const q0 = projectWorld(project, { x: point.x - lx, y: point.y - ly, z: 0 });
  const q1 = projectWorld(project, { x: point.x + lx, y: point.y + ly, z: 0 });
  linePx(ctx, q0.x, q0.y, q1.x, q1.y, heat > 0.3 ? ramp[5] : ramp[2], 0.8 * fade);
  if (heat > 0.1) glowPx(ctx, p.x, p.y, 6, ramp[4], 0.3 * heat);
  for (let i = 0; i < 3; i++) {
    if (age > 0.35) break;
    const a = rand(seed, i, 102) * TAU;
    const q = projectWorld(project, { x: point.x + Math.cos(a) * 4, y: point.y + Math.sin(a) * 4, z: 1 + 3 * age });
    style(ctx, ramp[5], 1 - age / 0.35);
    pixel(ctx, q.x, q.y);
  }
}

/** The target getting shoved/thrown: dust under its current feet and a motion streak while it flies. */
function drawTargetThrow(ctx, project, targetFeet, age, seed) {
  groundDisc(ctx, project, { x: targetFeet.x, y: targetFeet.y, z: 0 }, 6 + 5 * clamp(age / 0.4), {
    step: 2,
    alphaAt: (u) => 0.2 * (1 - u) * (1 - clamp(age / 1.4)),
    colorAt: () => SOOT[3],
  });
  const fade = 1 - smooth(0.35, 0.75, age);
  if (fade > 0.03) {
    const p = projectWorld(project, targetFeet);
    for (let i = 0; i < 5; i++) {
      const a = Math.PI + rand(seed, i, 111) * TAU * 0.3;
      const d = 8 + rand(seed, i, 112) * 14;
      linePx(ctx, p.x + Math.cos(a) * d * (1 - age), p.y + Math.sin(a) * d - 4 * age, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d - 4 * age, SOOT[3], fade * 0.5);
    }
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
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const resolveAnchor = options.resolveAnchor;
  const cap = capture(resolveAnchor, facing);
  const swings = buildSwings(cap, facing);
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  // stride scuffs: captured from the host anchor at the stride landing times, so the footfalls rotate with the
  // selected facing yet never chase the caster afterwards.
  const strides = [
    { id: "scuff-0", t: 0.38 },
    { id: "scuff-1", t: 0.98 },
    { id: "scuff-2", t: 1.26 },
  ];
  for (const scuff of strides) {
    if (time < scuff.t) continue;
    const at = queryAnchor(resolveAnchor, "caster", "feet", scuff.t, facing);
    const point = { x: at.x, y: at.y, z: 0 };
    items.push({
      id: `combo-${scuff.id}`,
      layer: "ground",
      groundPoint: { x: point.x, y: point.y },
      capture: "caster.feet@" + scuff.t,
      draw(ctx, project) {
        drawStrideScuff(ctx, project, point, time - scuff.t, seed);
      },
    });
  }
  // cut scars under every captured hit beat (persist for the rest of the combo; fixed world points)
  const scars = [
    { id: "slash", t: HIT.slash, point: { x: cap.slash.hit.x, y: cap.slash.hit.y, z: 0 }, ramp: RAMP_SLASH },
    { id: "double-down", t: HIT.doubleDown, point: { x: cap.doubleDown.hit.x, y: cap.doubleDown.hit.y, z: 0 }, ramp: RAMP_DOUBLE },
    { id: "double-up", t: HIT.doubleUp, point: { x: cap.doubleUp.hit.x, y: cap.doubleUp.hit.y, z: 0 }, ramp: RAMP_DOUBLE },
  ];
  for (const scar of scars) {
    if (time < scar.t) continue;
    items.push({
      id: `combo-scar-${scar.id}`,
      layer: "ground",
      groundPoint: { x: scar.point.x, y: scar.point.y },
      capture: "target.hit@" + scar.t,
      draw(ctx, project) {
        drawCutScar(ctx, project, scar.point, time - scar.t, scar.ramp, seed);
      },
    });
  }
  // finisher floor: scorch + radial cracks + embers until the sample ends
  if (time >= HIT.cleave) {
    const age = time - HIT.cleave;
    const ground = cap.cleave.ground;
    items.push({
      id: "combo-cleave-ground",
      layer: "ground",
      groundPoint: { x: ground.x, y: ground.y },
      contactWorld: { x: ground.x, y: ground.y, z: 0 },
      draw(ctx, project) {
        const fade = 1 - smooth(1.5, 1.62, age);
        groundDisc(ctx, project, ground, 9 + 4 * ease.outCubic(clamp(age / 0.12)), {
          step: 1,
          alphaAt: (u) => (0.4 * (1 - u) + 0.1) * (1 - smooth(1.3, 1.6, age)),
          colorAt: (u) => (u > 0.72 ? SOOT[1] : u > 0.4 ? SOOT[2] : SOOT[3]),
        });
        drawGroundCracks(ctx, project, ground, age, seed);
        // embers rising off the cut until the very end of the sample
        if (fade > 0.02) {
          for (let i = 0; i < 7; i++) {
            const life = randRange(seed, i, 121, 0.9, 1.9);
            const t0 = rand(seed, i, 122) * 0.5;
            const a = age - t0;
            if (a <= 0 || a > life) continue;
            const u = a / life;
            const wx = ground.x + (rand(seed, i, 123) - 0.5) * 18;
            const wy = ground.y + (rand(seed, i, 124) - 0.5) * 12;
            const wz = 1 + a * (10 + i * 2);
            const q = projectWorld(project, { x: wx, y: wy, z: wz });
            style(ctx, u < 0.35 ? RAMP_CLEAVE[5] : u < 0.7 ? RAMP_CLEAVE[3] : SOOT[3], (1 - u) * 0.9 * fade);
            pixel(ctx, q.x, q.y);
          }
        }
      },
    });
    // shock ring running out along the floor
    if (age < 0.5) {
      items.push({
        id: "combo-cleave-shock",
        layer: "ground",
        groundPoint: { x: ground.x, y: ground.y },
        draw(ctx, project) {
          const u = clamp(age / 0.5);
          const r = 5 + 44 * ease.outCubic(u);
          groundRing(ctx, project, ground, { radius: r, color: RAMP_CLEAVE[4], alpha: (1 - u) * 0.9, thickness: 2 });
          groundRing(ctx, project, ground, { radius: r * 0.8, color: RAMP_CLEAVE[5], alpha: (1 - u) * 0.45 });
        },
      });
    }
    // rolling dust both ways
    if (age < 1.5) {
      items.push({
        id: "combo-cleave-dust",
        layer: "ground",
        groundPoint: { x: ground.x, y: ground.y },
        draw(ctx, project) {
          for (const side of [-1, 1]) {
            const d = 4 + side * (5 + 18 * ease.outCubic(clamp(age / 0.5)));
            const dustPoint = { x: ground.x + facing.x * d, y: ground.y + facing.y * d };
            groundDisc(ctx, project, dustPoint, 7 + 9 * ease.outCubic(clamp(age / 0.8)), {
              step: 2,
              alphaAt: (u) => clamp(0.3 * (1 - u) * (1 - age / 1.5)),
              colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 131) > 0.55 ? SOOT[3] : SOOT[2]),
            });
          }
        },
      });
    }
  }

  // ---- world layer: swings, strikes, finisher debris -------------------------------------------
  for (const swing of swings) {
    const phase = swingPhase(swing, time);
    if (!phase || phase.fade <= 0.02) continue;
    const closeFlash = swing.stroke === 1 && time >= HIT.doubleUp && time < HIT.doubleUp + 0.07 ? 1 : 0;
    const hot = swing.id === "cleave" && time >= HIT.cleave && time < HIT.cleave + 0.05 ? 1 : closeFlash;
    const groundPoint = swing.id === "cleave" ? cap.cleave.ground : swing.id === "slash" ? cap.slash.hit : swing.id === "double-down" ? cap.doubleDown.hit : cap.doubleUp.hit;
    items.push({
      id: `combo-swing-${swing.id}`,
      layer: "world",
      groundPoint: { x: groundPoint.x, y: groundPoint.y },
      swing: swing.id,
      draw(ctx, project) {
        const tail = phase.tail;
        const head = phase.head;
        drawCrescent(ctx, project, swing.arc, tail, Math.max(tail, head), { ramp: swing.ramp, w: swing.w, alpha: phase.fade, hot, seed: seed + swing.stroke * 31 });
      },
    });
  }
  // impact stars / sparks for the three cuts (fixed captured world points; chest height)
  const impacts = [
    { id: "slash", t: HIT.slash, world: cap.slash.hit, ramp: RAMP_SLASH, salt: 200, life: 0.4, scale: 1 },
    { id: "double-down", t: HIT.doubleDown, world: cap.doubleDown.hit, ramp: RAMP_DOUBLE, salt: 240, life: 0.38, scale: 0.9 },
    { id: "double-up", t: HIT.doubleUp, world: cap.doubleUp.hit, ramp: RAMP_DOUBLE, salt: 280, life: 0.46, scale: 1.1 },
  ];
  for (const hit of impacts) {
    const age = time - hit.t;
    if (age < 0 || age > hit.life) continue;
    items.push({
      id: `combo-impact-${hit.id}`,
      layer: "world",
      groundPoint: { x: hit.world.x, y: hit.world.y },
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: hit.world.x, y: hit.world.y, z: hit.world.z },
      capture: "target.hit@" + hit.t,
      draw(ctx, project) {
        drawAirImpact(ctx, project, hit.world, age, hit.ramp, seed, hit.salt, hit.scale);
        if (hit.id === "double-up" && age < 0.08) {
          // the X closes: a white crossing flare on the same captured point
          const p = projectWorld(project, hit.world);
          beamPx(ctx, p.x - 13, p.y - 7, p.x + 13, p.y + 7, 3, WHITE, (1 - age / 0.08) * 0.9);
          beamPx(ctx, p.x - 13, p.y + 7, p.x + 13, p.y - 7, 3, WHITE, (1 - age / 0.08) * 0.9);
          glowPx(ctx, p.x, p.y, 18, WHITE, (1 - age / 0.08) * 0.6);
        }
      },
    });
  }
  // finisher: white floor slam + grit (z = 0 contact), then the target is thrown
  if (time >= HIT.cleave) {
    const age = time - HIT.cleave;
    if (age < 0.32) {
      items.push({
        id: "combo-cleave-impact",
        layer: "world",
        groundPoint: { x: cap.cleave.ground.x, y: cap.cleave.ground.y },
        contactWorld: { x: cap.cleave.ground.x, y: cap.cleave.ground.y, z: 0 },
        draw(ctx, project) {
          drawGroundSlam(ctx, project, cap.cleave.ground, age, RAMP_CLEAVE, seed);
        },
      });
    }
    // the target takes the flat of the cleave at chest height, then flies
    if (age < 0.26) {
      items.push({
        id: "combo-target-hit",
        layer: "world",
        groundPoint: { x: cap.cleave.hit.x, y: cap.cleave.hit.y },
        actor: "target",
        relativeOrder: 1,
        hitWorld: { x: cap.cleave.hit.x, y: cap.cleave.hit.y, z: cap.cleave.hit.z },
        draw(ctx, project) {
          drawAirImpact(ctx, project, cap.cleave.hit, age, RAMP_CLEAVE, seed, 320, 1.4);
        },
      });
    }
    if (age < 1.6) {
      const targetFeet = queryAnchor(resolveAnchor, "target", "feet", time, facing);
      items.push({
        id: "combo-target-throw",
        layer: "world",
        groundPoint: { x: targetFeet.x, y: targetFeet.y },
        draw(ctx, project) {
          drawTargetThrow(ctx, project, { x: targetFeet.x, y: targetFeet.y, z: 0 }, age, seed);
        },
      });
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx sword-combo chain, MIT) for the horizontal reference canvas. */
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
const SEGMENT_HITS = Object.freeze({
  slash: Object.freeze([HIT.slash]),
  double: Object.freeze([HIT.doubleDown, HIT.doubleUp]),
  cleave: Object.freeze([HIT.cleave]),
});

export const debug = Object.freeze({
  timeline: Object.freeze({
    a: A,
    b: B,
    c: C,
    slashHit: HIT.slash,
    doubleDownHit: HIT.doubleDown,
    doubleUpHit: HIT.doubleUp,
    cleaveHit: HIT.cleave,
    finish: FINISH,
    duration: DURATION,
    step: STEP,
    strideCount: STRIDES,
    /** Total facing-relative advance: three strides of STEP. */
    travel: STEP * STRIDES,
    /** The target is staged this far ahead of the caster's start along the selected facing. */
    targetGap: TARGET_GAP,
    /** Total knock-back along the selected facing (the four hit shoves above). */
    knockback: KNOCKBACK,
    hitStops: STOP,
  }),
  moveAt,
  targetMoveAt,
  strideProgress,
  capture,
  buildSwings,
  swingPhase,
  arcPoint,
  angleAt,
  frames: Object.freeze({ slashStart: A, doubleStart: B, cleaveStart: C, doubleUpStart: DOUBLE_UP_T0, cleaveRaise: CLEAVE_RAISE }),
  /** The caster/target feet paths (world) along `facing` — the real displacement of the combo, for tests/telemetry. */
  positions(t, facing = EAST) {
    return { caster: moveAt(t, { facing }), target: targetMoveAt(t, { facing }) };
  },
  /** Three action segments with their upstream cue, fixed hit beats and captured anchors. */
  segments(resolveAnchor, facing = EAST) {
    const cap = capture(resolveAnchor, facing);
    return [
      { id: "slash", index: 0, cue: A, hitTimes: [...SEGMENT_HITS.slash], anchors: { hand: cap.slash.hand, hit: cap.slash.hit, feet: cap.slash.feet } },
      { id: "double", index: 1, cue: B, hitTimes: [...SEGMENT_HITS.double], anchors: { downHand: cap.doubleDown.hand, downHit: cap.doubleDown.hit, upHand: cap.doubleUp.hand, upHit: cap.doubleUp.hit } },
      { id: "cleave", index: 2, cue: C, hitTimes: [...SEGMENT_HITS.cleave], anchors: { hand: cap.cleave.hand, hit: cap.cleave.hit, targetFeet: cap.cleave.targetFeet, ground: cap.cleave.ground } },
    ];
  },
  /** Every strike beat: strictly ordered fixed times, the anchor hook it was captured from, and the world point. */
  hitBeats(resolveAnchor, facing = EAST) {
    const cap = capture(resolveAnchor, facing);
    return [
      { id: "slash", segment: "slash", segmentIndex: 0, t: HIT.slash, sourceActor: "target", sourceHook: "hit", point: cap.slash.hit },
      { id: "double-down", segment: "double", segmentIndex: 1, t: HIT.doubleDown, sourceActor: "target", sourceHook: "hit", point: cap.doubleDown.hit },
      { id: "double-up", segment: "double", segmentIndex: 1, t: HIT.doubleUp, sourceActor: "target", sourceHook: "hit", point: cap.doubleUp.hit },
      { id: "cleave", segment: "cleave", segmentIndex: 2, t: HIT.cleave, sourceActor: "target", sourceHook: "hit", point: cap.cleave.hit },
    ];
  },
  /** Finisher floor contact: the target's feet at the fixed cleave hit time, z forced to 0 (ground contract). */
  groundImpact(resolveAnchor, facing = EAST) {
    const feet = queryAnchor(resolveAnchor, "target", "feet", HIT.cleave, facing);
    return { t: HIT.cleave, sourceActor: "target", sourceHook: "feet", sourceZ: feet.z, contactWorld: { x: feet.x, y: feet.y, z: 0 } };
  },
  /** Fixed world points of the persistent earlier-segment traces (scars/scuffs captured at their beat times). */
  scarGroundPoints(resolveAnchor, facing = EAST) {
    const cap = capture(resolveAnchor, facing);
    const scuffAt = (time) => {
      const at = queryAnchor(resolveAnchor, "caster", "feet", time, facing);
      return { x: at.x, y: at.y };
    };
    return [
      { id: "slash", t: HIT.slash, groundPoint: { x: cap.slash.hit.x, y: cap.slash.hit.y } },
      { id: "double-down", t: HIT.doubleDown, groundPoint: { x: cap.doubleDown.hit.x, y: cap.doubleDown.hit.y } },
      { id: "double-up", t: HIT.doubleUp, groundPoint: { x: cap.doubleUp.hit.x, y: cap.doubleUp.hit.y } },
      { id: "scuff-0", t: 0.38, groundPoint: scuffAt(0.38) },
      { id: "scuff-1", t: 0.98, groundPoint: scuffAt(0.98) },
      { id: "scuff-2", t: 1.26, groundPoint: scuffAt(1.26) },
    ];
  },
});
