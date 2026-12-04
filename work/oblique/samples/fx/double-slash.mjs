// Sample — pixelfx melee/double-slash (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/melee/double-slash.js` (164x108 stage, 0.8s one-shot, 30 fps). Beats kept:
// a down cut at 0.06s, an up cut at 0.16s; the moment the X closes (0.16s) both strokes flash white and the
// crossing bursts with light, sparks, stars and slivers; afterwards a dotted X lingers while the target is shoved.
// Identity palette is the upstream magenta ramp with its golden sparks.
//
// Oblique rebuild (fixed camera, world coordinates, facing relative):
//   * the target is staged TARGET_GAP=30 world units in front of the caster along the selected ground facing
//     (`scene.target.moveAt(t, { facing })`) and is knocked 4 world units further along that facing over the two
//     cuts (1.2 after the down cut, 2.8 after the up cut).
//   * both cuts are circles in world space and *both* pass exactly through the same fixed-time capture
//     `resolveAnchor("target", "hit", 0.16s)` — that common point is where the X closes, so the crossing rotates
//     with the eight-direction selector. Each stroke's circle centre is the captured swing hand
//     (`resolveAnchor("caster", "hand", hitT)`) shifted 15 world units along the in-plane vertical perpendicular
//     (down cut: above, up cut: below), the same off-centre `through()` construction upstream uses. A hand-centred
//     circle through the strike point has a fixed tangent there, so two hand-centred strokes could only overlap on
//     one circle — the offset is what makes the two crescents cross at a real angle (documented deviation from the
//     generic "hand as circle centre" recipe in the line spec, kept only where the X would otherwise be impossible).
//   * the crescent ribbons are projected point-by-point and thickened along the screen normal; the down cut runs
//     from high above to the floor and the up cut from the floor to high above, so each one genuinely reads as a
//     down/up sweep on screen (positive/negative screen-Y delta) from all eight facings.
//   * the hit is anchored at the captured points for the whole sample: the down-cut flash uses the 0.06s chest
//     capture, the X burst/flash/slivers use the 0.16s capture, and the dotted X never chases the target, so
//     scrubbing to any frame keeps the frozen geometry.
//
// Determinism: pure function of (t, seed, facing, resolveAnchor); no module state, hash random only.

import {
  clamp,
  ease,
  fitPalette,
  lerp,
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
  linePx,
  pixel,
  projectWorld,
  sparkle,
  style,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/melee/double-slash.js";

export const id = "double-slash";
export const name = "十字双击";
export const referenceEffectId = "pixelfx:melee/double-slash";
export const duration = 0.8; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 6; // upstream options.seed
export const description =
  "下劈 → 上撩：0.16s 两道弧在目标胸口合拢成 X，白闪与交点爆闪，随后点状 X 余痕与火花冷却、目标沿朝向击退；洋红主色保留。";

export const keyframes = Object.freeze([
  { t: 0, label: "下劈起手" },
  { t: 0.06, label: "下劈命中" },
  { t: 0.16, label: "上撩命中·X 合拢" },
  { t: 0.3, label: "冷却拖尾" },
  { t: 0.52, label: "点状 X 余痕" },
  { t: 0.76, label: "收尾" },
]);

// ---- upstream-derived timeline (s) --------------------------------------------------------------
const DOWN_HIT = 0.06; // upstream hits[0].t
const UP_HIT = 0.16; // upstream hits[1].t / the X closes
const CROSS = UP_HIT; // the crossing beat
const DOWN_STOP = 0.05; // upstream hits[0].stop
const UP_STOP = 0.14; // upstream hits[1].stop
const SWEEP = 0.06; // upstream down/up sweep
const DOWN_HOLD = 0.07; // upstream down hold
const UP_HOLD = 0.06; // upstream up hold
const DOWN_TRAIL = 0.24; // upstream down trail
const UP_TRAIL = 0.26; // upstream up trail
const DOWN_T0 = 0; // upstream down t0
const UP_T0 = UP_HIT - SWEEP; // upstream UP = 0.14 + .06 shift: the edge lands on the 0.16 beat
const DURATION = 0.8;

// ---- melee staging (world units, facing relative) ------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster feet (caster plants and cuts)
const TARGET_GAP = 30; // target stands this far ahead of the caster along the selected facing
const DOWN_SHOVE = 1.2; // knock-back after the down cut
const UP_SHOVE = 2.8; // knock-back after the up cut
const KNOCKBACK = DOWN_SHOVE + UP_SHOVE;
const KNOCK_TIME = 0.055; // eased shove ramp
const EAST = Object.freeze({ x: 1, y: 0 });

// The X: both cuts pass through the same captured crossing point but come from opposite sides of it. The down
// cut's circle is centred X_SHIFT world units above the hand, the up cut's circle X_SHIFT below it (upstream
// through() offsets each swing centre from the strike point the same way), so the two crescents cross at the
// chest with a real angle instead of lying on the same circle. The down cut starts overhead and ends near the
// floor; the up cut starts at the floor and ends high.
const X_SHIFT = 15;
const DOWN_ARC = Object.freeze({ dir: -1, back: 1.0, front: 0.6, centreShift: X_SHIFT });
const UP_ARC = Object.freeze({ dir: 1, back: 1.0, front: 0.6, centreShift: -X_SHIFT });

// ---- palettes (upstream options.palette / options.sparks) ----------------------------------------
const RAMP = fitPalette(["#2a0a22", "#5e1238", "#a01f4e", "#e0386a", "#ff86a6", "#ffd2dd", "#ffffff"], 8);
const SPARKS = Object.freeze(["#fff3a6", "#ffe26b", "#ff8a2a", "#f2561d"]);
const SOOT = fitPalette(["#0b0a10", "#16131c", "#241f2d", "#38323f"], 4);
const WHITE = "#ffffff";

/** Read the ground facing from the host context `{ facing }` (also tolerates a bare unit vector). */
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalizeFacing(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalizeFacing(context);
  }
  return EAST;
}

/** Caster body position: the fighter plants in place and cuts (readable melee staging). */
export function moveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  return { x: START.x, y: START.y, z: 0 };
}

/** Target: staged TARGET_GAP ahead of the caster start, then shoved along the same facing by both cuts. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  const shoved =
    DOWN_SHOVE * smooth(DOWN_HIT, DOWN_HIT + KNOCK_TIME, time) + UP_SHOVE * smooth(UP_HIT, UP_HIT + KNOCK_TIME, time);
  const reach = TARGET_GAP + shoved;
  return { x: START.x + facing.x * reach, y: START.y + facing.y * reach, z: 0 };
}

export const scene = Object.freeze({
  caster: Object.freeze({ moveAt }),
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalizeFacing(facing ?? EAST);
  const right = rightOf(f);
  if (actor === "target") {
    const feet = targetMoveAt(time, { facing: f });
    if (hook === "feet") return { ...feet };
    if (hook === "hand") {
      return { x: feet.x - f.x * 5.6 + right.x * 2.4, y: feet.y - f.y * 5.6 + right.y * 2.4, z: 16.2 };
    }
    return { x: feet.x - f.x * 1.2, y: feet.y - f.y * 1.2, z: 13.2 };
  }
  if (hook === "feet") return { ...START, z: 0 };
  if (hook === "hand") return { x: START.x + f.x * 5.7 + right.x * 2.4, y: START.y + f.y * 5.7 + right.y * 2.4, z: 16.9 };
  return { x: START.x + f.x * 1.2, y: START.y + f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

// ---- fixed-time capture -------------------------------------------------------------------------
/**
 * Fixed-time captures. `cross` is the shared X point: the target chest at the 0.16s closing beat. Both arcs are
 * built through it. The down cut additionally captures its own 0.06s chest point for its flash.
 */
export function capture(resolveAnchor, facing = EAST) {
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, facing);
  const cross = at("target", "hit", CROSS);
  const downHit = at("target", "hit", DOWN_HIT);
  return Object.freeze({
    cross: Object.freeze({ ...cross }),
    crossGround: Object.freeze({ x: cross.x, y: cross.y, z: 0 }),
    downHit: Object.freeze({ ...downHit }),
    downHand: Object.freeze(at("caster", "hand", DOWN_HIT)),
    upHand: Object.freeze(at("caster", "hand", UP_HIT)),
    targetFeet: Object.freeze(at("target", "feet", CROSS)),
    targetFeetDown: Object.freeze(at("target", "feet", DOWN_HIT)),
    windupHand: Object.freeze(at("caster", "hand", 0)),
  });
}

// ---- world-space swing arc ----------------------------------------------------------------------
/**
 * A swing is a circle in the vertical plane spanned by the ground direction `u` (centre -> strike point) and
 * world up. angle 0 = forward along u, +pi/2 = straight up, -pi/2 = down. `dir` -1 sweeps down through the strike,
 * +1 sweeps up through it.
 *
 * The X: a hand-centred circle through the strike point fixes the tangent at that point, so two hand-centred
 * strokes can never cross at an angle — they would just overlap on the same circle. Upstream `through()` builds
 * each stroke circle with its centre *offset* from the strike point (one above, one below), and our rebuild does
 * the same in world space: the centre is the captured hand shifted by `centreShift` world units along the
 * in-plane vertical perpendicular, then the radius/`hitTheta` are recomputed from that centre to the captured
 * strike point (so the arc still passes through the exact fixed-time capture). `centreShift` 0 = hand-centred.
 */
export function buildSwingArc(hand, strike, facing, opts = {}) {
  const f = normalizeFacing(facing ?? EAST);
  const shift = opts.centreShift ?? 0;
  // In-plane "up" perpendicular of the hand -> strike direction (unit): rotating the radius vector by -90 deg.
  const dx0 = strike.x - hand.x;
  const dy0 = strike.y - hand.y;
  const dz0 = (strike.z ?? 0) - (hand.z ?? 0);
  const len0 = Math.max(1e-6, Math.hypot(dx0, dy0, dz0));
  const flat0 = Math.hypot(dx0, dy0);
  const u0 = flat0 > 1e-6 ? { x: dx0 / flat0, y: dy0 / flat0 } : { x: f.x, y: f.y };
  const sinH = dz0 / len0;
  const cosH = flat0 / len0;
  const lift = { x: -u0.x * sinH, y: -u0.y * sinH, z: cosH };
  const center = Object.freeze({
    x: hand.x + lift.x * shift,
    y: hand.y + lift.y * shift,
    z: (hand.z ?? 0) + lift.z * shift,
  });
  const dx = strike.x - center.x;
  const dy = strike.y - center.y;
  const dz = (strike.z ?? 0) - center.z;
  const flat = Math.hypot(dx, dy);
  const u = flat > 1e-6 ? { x: dx / flat, y: dy / flat } : { x: f.x, y: f.y };
  const R = Math.max(6, Math.hypot(dx, dy, dz));
  const hitTheta = Math.atan2(dz, flat);
  const dir = opts.dir ?? -1;
  const back = opts.back ?? 1.15;
  const front = opts.front ?? 0.68;
  const theta0 = hitTheta + (dir < 0 ? back : -back);
  const theta1 = hitTheta + (dir < 0 ? -front : front);
  return Object.freeze({
    center,
    hand: Object.freeze({ x: hand.x, y: hand.y, z: hand.z ?? 0 }),
    centreShift: shift,
    u: Object.freeze(u),
    R,
    hitTheta,
    theta0,
    theta1,
    back,
    front,
    dir,
  });
}

/** World point on a swing arc. The floor clamps a low sweep so it skims the ground instead of going under it. */
export function arcPoint(arc, theta) {
  const c = Math.cos(theta);
  return {
    x: arc.center.x + arc.u.x * arc.R * c,
    y: arc.center.y + arc.u.y * arc.R * c,
    z: Math.max(0, arc.center.z + arc.R * Math.sin(theta)),
  };
}
export const angleAt = (arc, progress) => arc.theta0 + (arc.theta1 - arc.theta0) * clamp(progress);

/** Build the two swinging cuts from the fixed captures. */
export function buildSwings(cap, facing) {
  return Object.freeze([
    Object.freeze({
      id: "down",
      arc: buildSwingArc(cap.downHand, cap.cross, facing, DOWN_ARC),
      t0: DOWN_T0,
      sweep: SWEEP,
      hitT: DOWN_HIT,
      stop: DOWN_STOP,
      hold: DOWN_HOLD,
      trail: DOWN_TRAIL,
      w: 4.2,
      hotT: null,
    }),
    Object.freeze({
      id: "up",
      arc: buildSwingArc(cap.upHand, cap.cross, facing, UP_ARC),
      t0: UP_T0,
      sweep: SWEEP,
      hitT: UP_HIT,
      stop: UP_STOP,
      hold: UP_HOLD,
      trail: UP_TRAIL,
      w: 4.6,
      hotT: CROSS,
    }),
  ]);
}

// ---- hit-stop aware phases ----------------------------------------------------------------------
/** Head (leading edge) progress in [0, 1]: eased to the strike on the hit beat, then held through the hit-stop. */
export function motionTime(swing, t) {
  if (t <= swing.hitT) return t;
  if (t <= swing.hitT + swing.stop) return swing.hitT;
  return t - swing.stop;
}
export function headProgress(swing, t) {
  return ease.outCubic(seg(motionTime(swing, t), swing.t0, swing.t0 + swing.sweep));
}
export function tailProgress(swing, t) {
  return smooth(swing.hitT + swing.stop, swing.hitT + swing.stop + swing.trail, t);
}
export function strokePhase(swing, t) {
  if (t < swing.t0) return null;
  const head = headProgress(swing, t);
  const tail = tailProgress(swing, t);
  const life = swing.hitT + swing.stop + swing.trail + 0.06;
  const fade = 1 - smooth(life - 0.06, life, t);
  const cool = clamp((t - swing.hitT) / (0.34 + swing.trail));
  // upstream: both strokes flash white for two frames when the X closes (CLOSE .. CLOSE+0.07)
  const hot = t >= CROSS && t < CROSS + 0.07 ? 1 : 0;
  return { head, tail, span: Math.max(0, head - tail), cool, fade, hot, life };
}
/** The X closes: both strokes white-flash for 0.07s. */
export const crossState = (t) => ({ active: t >= CROSS && t < CROSS + 0.07, t: CROSS, until: CROSS + 0.07 });

// ---- drawing helpers ----------------------------------------------------------------------------

/** Projected crescent ribbon between arc progress p0 (tail) and p1 (head), cooling with `opts.cool`. */
function drawCrescent(ctx, project, arc, p0, p1, opts) {
  const span = p1 - p0;
  if (span < 0.012 || opts.alpha <= 0.02) return;
  const R = opts.ramp;
  const hot = opts.hot ?? 0;
  const cool = clamp(opts.cool ?? 0);
  const center = projectWorld(project, arc.center);
  const arcSpan = Math.abs(angleAt(arc, p1) - angleAt(arc, p0));
  const steps = Math.max(14, Math.ceil((arcSpan * arc.R) / 1.1));
  const iBody = Math.round(lerp(5, 1.1, cool));
  const iRim = Math.round(lerp(6, 2.0, cool));
  const iDark = Math.round(lerp(3, 0, cool));
  const body = hot > 0.1 ? R[6] : R[iBody];
  const rim = hot > 0.1 ? WHITE : R[iRim];
  const dark = hot > 0.1 ? R[4] : R[iDark];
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
        glowPx(
          ctx,
          q.x + nx * (hw + 1),
          q.y + ny * (hw + 1),
          4 + opts.w * 0.4,
          hot > 0.1 ? R[6] : R[Math.max(1, iBody + 1)],
          (hot > 0.1 ? 0.45 : 0.2) * opts.alpha,
        );
      }
    }
    prev = q;
  }
  const headP = projectWorld(project, arcPoint(arc, angleAt(arc, p1)));
  if (hot > 0.1) {
    disc(ctx, headP.x, headP.y, 2, WHITE, opts.alpha * 0.9);
    glowPx(ctx, headP.x, headP.y, 10, R[6], 0.5 * opts.alpha);
  } else {
    sparkle(ctx, headP.x, headP.y, 2, R[5], R[3], 0.55 * opts.alpha);
    glowPx(ctx, headP.x, headP.y, 6, R[4], 0.25 * opts.alpha);
  }
}

/** Dotted trace along an arc (upstream dotted slash trace); cools toward dark magenta with age. */
function drawDottedTrace(ctx, project, arc, p0, p1, alpha, seed, salt = 0) {
  if (alpha <= 0.02) return;
  const steps = 22;
  for (let i = 0; i <= steps; i++) {
    const p = p0 + (p1 - p0) * (i / steps);
    const q = projectWorld(project, arcPoint(arc, angleAt(arc, p)));
    const k = i / steps;
    style(ctx, k < 0.35 ? RAMP[5] : k < 0.7 ? RAMP[3] : RAMP[1], alpha * (0.3 + 0.5 * Math.pow(k, 0.6)));
    pixel(ctx, q.x, q.y);
    if (rand(seed, i, 41 + salt) > 0.75) pixel(ctx, q.x + 1, q.y);
  }
}

/** White flash + comic star at a captured chest point (the down-cut hit and the X closing burst). */
function drawImpact(ctx, project, world, age, seed, big) {
  const p = projectWorld(project, world);
  const hot = 1 - smooth(0, big ? 0.12 : 0.08, age);
  if (hot > 0.02) {
    disc(ctx, p.x, p.y, (big ? 3 : 2) + (big ? 6 : 4) * hot, WHITE, 0.9 * hot);
    glowPx(ctx, p.x, p.y, (big ? 24 : 16) + 10 * hot, RAMP[5], 0.55 * hot);
    glowPx(ctx, p.x, p.y, 9, WHITE, 0.7 * hot);
  }
  // the X itself: a white crossing pair of blade streaks, then a short-lived coloured echo
  if (big && age < 0.2) {
    const k = 1 - age / 0.2;
    beamPx(ctx, p.x - 14, p.y - 9, p.x + 14, p.y + 9, 2, age < 0.06 ? WHITE : RAMP[5], 0.9 * k);
    beamPx(ctx, p.x - 14, p.y + 9, p.x + 14, p.y - 9, 2, age < 0.06 ? WHITE : RAMP[4], 0.9 * k);
    beamPx(ctx, p.x - 9, p.y - 6, p.x + 9, p.y + 6, 1, RAMP[6], 0.6 * k);
    beamPx(ctx, p.x - 9, p.y + 6, p.x + 9, p.y - 6, 1, RAMP[6], 0.6 * k);
  }
  // sparks (upstream 6 at the down cut, 18 at the closing)
  const count = big ? 18 : 7;
  for (let i = 0; i < count; i++) {
    const life = randRange(seed, i, 61, 0.12, big ? 0.4 : 0.3);
    if (age > life) continue;
    const a = rand(seed, i, 62) * Math.PI * 2;
    const speed = randRange(seed, i, 63, big ? 40 : 30, big ? 110 : 84);
    const wx = world.x + Math.cos(a) * speed * age * 0.14;
    const wy = world.y + Math.sin(a) * speed * age * 0.14;
    const wz = world.z + randRange(seed, i, 64, -12, big ? 40 : 30) * age - 150 * age * age;
    const q = projectWorld(project, { x: wx, y: wy, z: Math.max(0, wz) });
    const u = age / life;
    style(ctx, u < 0.4 ? WHITE : u < 0.7 ? SPARKS[1] : u < 0.88 ? SPARKS[2] : SPARKS[3], 1 - u * u);
    pixel(ctx, q.x, q.y);
  }
  // star twinkles around the closing burst (upstream 5 STARS)
  if (big) {
    for (let i = 0; i < 6; i++) {
      const t0 = rand(seed, i, 65) * 0.05;
      const age2 = age - t0;
      const life = randRange(seed, i, 66, 0.16, 0.38);
      if (age2 <= 0 || age2 > life) continue;
      const u = age2 / life;
      const a = rand(seed, i, 67) * Math.PI * 2;
      const d = randRange(seed, i, 68, 10, 26);
      const x = p.x + Math.cos(a) * d;
      const y = p.y + Math.sin(a) * d * 0.85;
      sparkle(ctx, x, y, 1 + (u < 0.4 ? 1 : 0), u < 0.4 ? WHITE : RAMP[5], RAMP[3], 1 - u);
    }
    // shavings (upstream 12 motes at the closing)
    for (let i = 0; i < 12; i++) {
      const life = randRange(seed, i, 69, 0.2, 0.5);
      if (age > life) continue;
      const a = rand(seed, i, 70) * Math.PI * 2;
      const speed = randRange(seed, i, 71, 12, 36);
      const q = projectWorld(project, {
        x: world.x + Math.cos(a) * speed * age,
        y: world.y + Math.sin(a) * speed * age,
        z: Math.max(0, world.z + (randRange(seed, i, 72, -6, 18) - 60 * age) * age),
      });
      const u = age / life;
      style(ctx, i % 2 ? RAMP[4] : RAMP[2], (1 - u) * 0.8);
      pixel(ctx, q.x, q.y);
    }
    // slivers flying off the crossing (upstream sliver, q in [0.03, 0.15))
    const q = age - 0.03;
    if (q >= 0 && q < 0.12) {
      const k = q / 0.12;
      for (let i = 0; i < 4; i++) {
        const a = -2.4 + i * 1.3 + rand(seed, i, 73) * 0.4 + Math.atan2(9, 14);
        const r = 5 + randRange(seed, i, 74, 5, 8) + randRange(seed, i, 75, 70, 120) * q;
        const arc = 0.5 * (1 - 0.4 * k);
        const col = k < 0.4 ? RAMP[6] : k < 0.7 ? RAMP[5] : RAMP[4];
        for (let j = 0; j <= 6; j++) {
          const th = a + (j / 6 - 0.5) * arc;
          style(ctx, col, 1 - k);
          pixel(ctx, p.x + Math.cos(th) * r, p.y + Math.sin(th) * r);
        }
      }
    }
  }
  // ground ring / shock ring at the closing
  if (big && age < 0.26) {
    const k = age / 0.26;
    const rr = 6 + 20 * ease.outCubic(k);
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.85, k < 0.3 ? WHITE : RAMP[5], 1 - k);
  }
}

/** Ground dust at a captured target-feet point (upstream dust[0] / dust[1]). */
function drawGroundDust(ctx, project, point, age, seed, salt) {
  if (age < 0 || age > 0.46) return;
  const k = 1 - age / 0.46;
  groundDisc(ctx, project, point, 5 + 8 * ease.outCubic(clamp(age / 0.32)), {
    step: 2,
    alphaAt: (u) => clamp(0.24 * k * (1 - u)),
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 81 + salt) > 0.55 ? SOOT[3] : SOOT[2]),
  });
}

/** X scorch on the floor under the closing point: kept to the end of the sample (cooled residue). */
function drawCrossScorch(ctx, project, ground, facing, t, seed) {
  const age = t - CROSS;
  if (age < 0) return;
  const fade = 0.6 * (1 - smooth(0.35, 1.5, age));
  groundDisc(ctx, project, ground, 5 + 4 * ease.outCubic(clamp(age / 0.3)), {
    step: 1,
    alphaAt: (u) => (0.32 * (1 - u) + 0.07) * fade,
    colorAt: () => SOOT[2],
  });
  const right = rightOf(facing);
  for (const dir of [1, -1]) {
    const a = projectWorld(project, { x: ground.x - facing.x * 9 - right.x * 9 * dir, y: ground.y - facing.y * 9 - right.y * 9 * dir, z: 0 });
    const b = projectWorld(project, { x: ground.x + facing.x * 9 + right.x * 9 * dir, y: ground.y + facing.y * 9 + right.y * 9 * dir, z: 0 });
    linePx(ctx, a.x, a.y, b.x, b.y, fade > 0.3 ? RAMP[2] : RAMP[1], 0.75);
  }
  for (let i = 0; i < 6; i++) {
    const q = projectWorld(project, {
      x: ground.x + (rand(seed, i, 91) - 0.5) * 12,
      y: ground.y + (rand(seed, i, 92) - 0.5) * 9,
      z: 0,
    });
    style(ctx, SOOT[3], 0.45 * fade);
    pixel(ctx, q.x, q.y);
  }
}

/** Embers drifting off the closing X until the sample ends. */
function drawEmbers(ctx, project, world, t, seed) {
  const age = t - CROSS;
  if (age < 0) return;
  for (let i = 0; i < 6; i++) {
    const t0 = CROSS + 0.1 + rand(seed, i, 95) * 0.26;
    const a = t - t0;
    const life = randRange(seed, i, 96, 0.18, 0.4);
    if (a <= 0 || a > life) continue;
    const u = a / life;
    const q = projectWorld(project, {
      x: world.x + (rand(seed, i, 97) - 0.5) * 16 + a * 5,
      y: world.y + (rand(seed, i, 98) - 0.5) * 9,
      z: world.z + 1 + a * (12 + i * 2),
    });
    style(ctx, u < 0.35 ? RAMP[5] : u < 0.7 ? RAMP[3] : RAMP[1], 1 - u);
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
  const cap = capture(resolveAnchor, facing);
  const swings = buildSwings(cap, facing);
  const items = [];

  // ---- ground layer: X scorch under the closing point + dust at the captured feet ----
  if (time >= CROSS) {
    items.push({
      id: "double-slash-scorch",
      layer: "ground",
      groundPoint: { x: cap.crossGround.x, y: cap.crossGround.y },
      capture: "target.hit@" + CROSS,
      draw(ctx, project) {
        drawCrossScorch(ctx, project, cap.crossGround, facing, time, seed);
      },
    });
  }
  const dustBeats = [
    { id: "double-slash-dust-down", t: DOWN_HIT, point: cap.targetFeetDown, salt: 0 },
    { id: "double-slash-dust-up", t: CROSS, point: cap.targetFeet, salt: 7 },
  ];
  for (const dust of dustBeats) {
    const age = time - dust.t;
    if (age < 0 || age > 0.46) continue;
    const point = { x: dust.point.x, y: dust.point.y, z: 0 };
    items.push({
      id: dust.id,
      layer: "ground",
      groundPoint: { x: point.x, y: point.y },
      draw(ctx, project) {
        drawGroundDust(ctx, project, point, age, seed, dust.salt);
      },
    });
  }

  // ---- world layer: windup glint before the first cut (follows the current hand) ----
  if (time < DOWN_HIT) {
    const hand = queryAnchor(resolveAnchor, "caster", "hand", time, facing);
    items.push({
      id: "double-slash-charge",
      layer: "world",
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        const p = projectWorld(project, hand);
        const k = ease.outCubic(clamp(time / DOWN_HIT));
        glowPx(ctx, p.x, p.y, 5 + 6 * k, RAMP[4], 0.25 + 0.45 * k);
        sparkle(ctx, p.x, p.y, 1 + (k > 0.6 ? 1 : 0), RAMP[6], RAMP[3], 0.5 + 0.5 * k);
      },
    });
  }

  // ---- world layer: the two crescents ----
  for (const swing of swings) {
    const phase = strokePhase(swing, time);
    if (!phase || phase.span <= 0.012 || phase.fade <= 0.02) continue;
    items.push({
      id: `double-slash-arc-${swing.id}`,
      layer: "world",
      groundPoint: { x: cap.cross.x, y: cap.cross.y },
      arc: { center: swing.arc.center, R: swing.arc.R, hitTheta: swing.arc.hitTheta, theta0: swing.arc.theta0, theta1: swing.arc.theta1 },
      draw(ctx, project) {
        drawCrescent(ctx, project, swing.arc, phase.tail, phase.head, {
          ramp: RAMP,
          w: swing.w,
          alpha: phase.fade,
          hot: phase.hot,
          cool: phase.cool,
          seed: seed + (swing.id === "up" ? 43 : 17),
        });
        // a thinner echo just inside the main ribbon (upstream echo behaviour of the slash recipe)
        const echoTail = Math.max(0, phase.tail - 0.04);
        const echoHead = Math.max(echoTail, phase.head - 0.05);
        drawCrescent(ctx, project, swing.arc, echoTail, echoHead, {
          ramp: RAMP,
          w: 1.5,
          alpha: phase.fade * 0.5,
          hot: phase.hot,
          cool: clamp(phase.cool + 0.15),
          seed: seed + (swing.id === "up" ? 53 : 27),
        });
      },
    });
  }

  // ---- world layer: down-cut flash on the target chest (attached, in front) ----
  const downAge = time - DOWN_HIT;
  if (downAge >= 0 && downAge < 0.3) {
    items.push({
      id: "double-slash-impact-down",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.downHit.x, y: cap.downHit.y, z: cap.downHit.z },
      capture: "target.hit@" + DOWN_HIT,
      draw(ctx, project) {
        drawImpact(ctx, project, cap.downHit, downAge, seed + 101, false);
      },
    });
  }
  // ---- world layer: the X closing burst (attached, in front) ----
  const crossAge = time - CROSS;
  if (crossAge >= 0 && crossAge < 0.42) {
    items.push({
      id: "double-slash-impact-cross",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.cross.x, y: cap.cross.y, z: cap.cross.z },
      capture: "target.hit@" + CROSS,
      draw(ctx, project) {
        drawImpact(ctx, project, cap.cross, crossAge, seed + 211, true);
      },
    });
  }

  // ---- world layer: lingering dotted X + embers until the sample ends ----
  if (time >= CROSS) {
    const down = swings[0];
    const up = swings[1];
    const traceAlpha = Math.max(0.1, 0.75 * (1 - smooth(0.32, 0.72, time)));
    items.push({
      id: "double-slash-x-trace",
      layer: "world",
      groundPoint: { x: cap.cross.x, y: cap.cross.y },
      draw(ctx, project) {
        drawDottedTrace(ctx, project, down.arc, 0.05, 0.98, traceAlpha, seed + 301, 0);
        drawDottedTrace(ctx, project, up.arc, 0.05, 0.98, traceAlpha, seed + 307, 3);
        drawEmbers(ctx, project, cap.cross, time, seed + 311);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx double-slash, MIT) for the horizontal reference canvas. */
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
    downT0: DOWN_T0,
    upT0: UP_T0,
    downHit: DOWN_HIT,
    upHit: UP_HIT,
    cross: CROSS,
    sweep: SWEEP,
    downStop: DOWN_STOP,
    upStop: UP_STOP,
    downHold: DOWN_HOLD,
    upHold: UP_HOLD,
    downTrail: DOWN_TRAIL,
    upTrail: UP_TRAIL,
    duration: DURATION,
    targetGap: TARGET_GAP,
    knockback: KNOCKBACK,
    downShove: DOWN_SHOVE,
    upShove: UP_SHOVE,
    xShift: X_SHIFT,
    arcs: Object.freeze({ down: DOWN_ARC, up: UP_ARC }),
  }),
  moveAt,
  targetMoveAt,
  capture,
  buildSwings,
  buildSwingArc,
  arcPoint,
  angleAt,
  headProgress,
  tailProgress,
  strokePhase,
  crossState,
  palettes: Object.freeze({ slash: Object.freeze([...RAMP]), sparks: SPARKS, soot: Object.freeze([...SOOT]) }),
  /** Both strike beats and the shared X point. */
  hitBeats(resolveAnchor, facing = EAST) {
    const cap = capture(resolveAnchor, facing);
    return [
      { id: "down", t: DOWN_HIT, sourceActor: "target", sourceHook: "hit", point: cap.downHit },
      { id: "up", t: UP_HIT, sourceActor: "target", sourceHook: "hit", point: cap.cross },
      { id: "cross", t: CROSS, sourceActor: "target", sourceHook: "hit", point: cap.cross },
    ];
  },
  /** Arc start/end world + projected geometry of both cuts (proves the down/up screen directions). */
  arcGeometry(resolveAnchor, facing = EAST, project = null) {
    const cap = capture(resolveAnchor, facing);
    const swings = buildSwings(cap, facing);
    const shots = {};
    for (const swing of swings) {
      const start = arcPoint(swing.arc, swing.arc.theta0);
      const end = arcPoint(swing.arc, swing.arc.theta1);
      const shot = {
        arc: swing.arc,
        start,
        end,
        cross: cap.cross,
        hand: swing.arc.hand,
        centre: swing.arc.center,
        centreShift: swing.arc.centreShift,
        radius: swing.arc.R,
        span: Math.abs(swing.arc.theta1 - swing.arc.theta0),
      };
      if (typeof project === "function") {
        shot.startScreen = project(start);
        shot.endScreen = project(end);
        shot.deltaY = shot.startScreen.y - shot.endScreen.y;
        let length = 0;
        let prev = null;
        for (let i = 0; i <= 32; i++) {
          const q = project(arcPoint(swing.arc, swing.arc.theta0 + ((swing.arc.theta1 - swing.arc.theta0) * i) / 32));
          if (prev) length += Math.hypot(q.x - prev.x, q.y - prev.y);
          prev = q;
        }
        shot.screenLength = length;
        shot.crossScreen = project(cap.cross);
        shot.hitScreen = project(arcPoint(swing.arc, swing.arc.hitTheta));
      }
      shots[swing.id] = shot;
    }
    return shots;
  },
  /**
   * The X crossing as it lands on screen: the captured world point, its projection, and the projected tangent
   * direction of each stroke at that point. The acute angle between the two tangents is what makes the two
   * crescents read as an X instead of overlapping on one circle.
   */
  crossingGeometry(resolveAnchor, facing = EAST, project = null) {
    const cap = capture(resolveAnchor, facing);
    const swings = buildSwings(cap, facing);
    const toScreen = typeof project === "function" ? project : (p) => p;
    const eps = 1e-3;
    const tangents = swings.map((swing) => {
      const before = toScreen(arcPoint(swing.arc, swing.arc.hitTheta - eps));
      const after = toScreen(arcPoint(swing.arc, swing.arc.hitTheta + eps));
      const dx = after.x - before.x;
      const dy = after.y - before.y;
      const len = Math.hypot(dx, dy) || 1;
      return { id: swing.id, x: dx / len, y: dy / len, angle: Math.atan2(dy, dx) };
    });
    let delta = Math.abs(tangents[0].angle - tangents[1].angle);
    while (delta > Math.PI) delta = Math.abs(delta - Math.PI * 2);
    const acute = Math.min(delta, Math.PI - delta);
    return {
      cross: cap.cross,
      crossScreen: toScreen(cap.cross),
      tangents,
      /** Acute angle between the two projected strokes at the crossing, in radians and degrees. */
      angle: acute,
      angleDeg: (acute * 180) / Math.PI,
    };
  },
  /** Projected polylines of both arcs at progress 0..1 — used to prove they cross at the captured X point. */
  projectedArcs(resolveAnchor, facing = EAST, project = null) {
    const cap = capture(resolveAnchor, facing);
    const swings = buildSwings(cap, facing);
    const toScreen = typeof project === "function" ? project : (p) => p;
    return swings.map((swing) => ({
      id: swing.id,
      points: Array.from({ length: 41 }, (_, i) => toScreen(arcPoint(swing.arc, angleAt(swing.arc, i / 40)))),
    }));
  },
  /** Caster/target feet paths along `facing` (world) — the real staging of the sample. */
  positions(t, facing = EAST) {
    return { caster: moveAt(t, { facing }), target: targetMoveAt(t, { facing }) };
  },
  knockbackAt(t) {
    return (
      DOWN_SHOVE * smooth(DOWN_HIT, DOWN_HIT + KNOCK_TIME, t) + UP_SHOVE * smooth(UP_HIT, UP_HIT + KNOCK_TIME, t)
    );
  },
});