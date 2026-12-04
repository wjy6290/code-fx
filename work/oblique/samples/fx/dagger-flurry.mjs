// Sample -pixelfx melee/dagger-flurry (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/melee/dagger-flurry.js` (148x104 stage, 0.95s one-shot, 30 fps). Beats kept:
// a flurry of small quick crescents at every angle in front of the fighter, each with a flick of sparks -upstream
// lands six of them at 0.05 / 0.105 / 0.16 / 0.215 / 0.27 / 0.325s (EVERY = 0.055s) -and one big finishing cut
// that glints, bursts and throws slivers (upstream hit at 0.42s, hit-stop 0.12s). Identity palette is the upstream
// violet ramp with its pale violet sparks.
//
// Oblique rebuild (fixed camera, world coordinates, facing relative):
//   * the target is staged TARGET_GAP=26 world units in front of the caster along the selected ground facing
//     (`scene.target.moveAt(t, { facing })`); the small cuts land small shoves and the finisher a bigger one,
//     8 world units of knock-back in total along that facing.
//   * the deliverable order asks for eight flurry arcs at the upstream 0.055s cadence: the first seven keep the
//     upstream hit cadence (0.05 .. 0.38s) and the eighth is the big finisher at 0.43s (upstream 0.42s, +1 frame).
//     Every small cut alternates its approach (down cut from overhead / rising cut from the floor) so the flurry
//     reads as "at every angle".
//   * each crescent is a circle in the vertical world plane spanned by hand -> strike and world up: centre = the
//     fixed-time capture `resolveAnchor("caster", "hand", hitT)`, radius = |hit - hand|. The captured target chest
//     point of each stroke lies exactly on its own arc, so the whole flurry rotates with the eight-direction
//     selector instead of being screen-space crescents.
//   * the projection ribbon (drawCrescent) thickens along the screen normal, so a still frame reads as a real
//     world-space swing from the fixed camera.
//   * every strike is anchored at its own fixed-time capture: hit flashes, sparks, shavings, the floor dust and
//     the sliding knock-back never recompute earlier geometry, so scrubbing to any frame is reproducible.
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
import * as original from "../vendor/pixelfx/src/fx/melee/dagger-flurry.js";

export const id = "dagger-flurry";
export const name = "匕首乱舞";
export const referenceEffectId = "pixelfx:melee/dagger-flurry";
export const duration = 0.95; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 12; // upstream options.seed
export const description =
  "八连匕首乱舞：0.05s 起每 0.055s 一道方向各异的小弧（白热→紫冷却，每斩火花）→ 0.43s 大斩收尾（白光+爆点+碎弧+火花），目标累计沿朝向击退 8 世界单位；保留上游 7 个命中拍与紫罗兰配色。";

export const keyframes = Object.freeze([
  { t: 0, label: "起手·首斩" },
  { t: 0.05, label: "第一道小斩命中" },
  { t: 0.215, label: "乱舞中段" },
  { t: 0.38, label: "末道小斩命中" },
  { t: 0.43, label: "大斩收尾" },
  { t: 0.6, label: "冷却余痕" },
  { t: 0.92, label: "收尾" },
]);

// ---- upstream-derived timeline (s) --------------------------------------------------------------
const EVERY = 0.055; // upstream `EVERY` -the flurry cadence
const FIRST_HIT = 0.05; // upstream hits[0].t
const SMALL_COUNT = 7; // seven small cuts (upstream six + one more at the same cadence)
const BIG_HIT = 0.43; // the finisher (upstream 0.42s; the deliverable order asks for 0.43s)
const SMALL_SWEEP = 0.035; // upstream small slash sweep
const SMALL_HOLD = 0.03; // upstream small slash hold
const SMALL_TRAIL = 0.13; // upstream small slash trail
const SMALL_STOP = 0.015; // upstream small hit-stop
const BIG_SWEEP = 0.055; // upstream big slash sweep
const BIG_HOLD = 0.06; // upstream big slash hold
const BIG_TRAIL = 0.24; // upstream big slash trail
const BIG_STOP = 0.12; // upstream big hit-stop
const BIG_T0 = BIG_HIT - BIG_SWEEP;
const DURATION = 0.95;

// ---- melee staging (world units, facing relative) ------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster feet (the fighter plants in place)
const TARGET_GAP = 26; // target stands this far ahead of the caster along the selected facing
const SMALL_SHOVE = 0.95; // knock-back after each small cut (7 x 0.95 = 6.65)
const BIG_SHOVE = 1.35; // knock-back after the finisher (6.65 + 1.35 = 8)
const KNOCKBACK = SMALL_COUNT * SMALL_SHOVE + BIG_SHOVE;
const KNOCK_TIME = 0.04; // eased shove ramp, shorter than EVERY so each shove lands before the next cut
const EAST = Object.freeze({ x: 1, y: 0 });

// Per-stroke swing geometry: alternating down / rising approaches, slightly different spans and widths, and a
// finisher that sweeps a wide diagonal through the chest. `front` > 0 means the blade travels past the captured
// strike (the chest point sits around 0.8 of the ribbon), which keeps the flurry from looking like eight copies.
const STROKE_SHAPES = Object.freeze([
  Object.freeze({ dir: -1, back: 1.62, front: 0.3, w: 3.4 }),
  Object.freeze({ dir: 1, back: 1.38, front: 0.5, w: 3.0 }),
  Object.freeze({ dir: -1, back: 1.72, front: 0.45, w: 3.3 }),
  Object.freeze({ dir: 1, back: 1.42, front: 0.55, w: 3.5 }),
  Object.freeze({ dir: -1, back: 1.55, front: 0.35, w: 2.9 }),
  Object.freeze({ dir: 1, back: 1.36, front: 0.48, w: 3.4 }),
  Object.freeze({ dir: -1, back: 1.68, front: 0.3, w: 3.2 }),
]);
const BIG_SHAPE = Object.freeze({ dir: -1, back: 1.9, front: 0.5, w: 5.6 });

// ---- palettes (upstream options.palette / options.sparks) ----------------------------------------
const RAMP = fitPalette(["#1b1630", "#3a2f63", "#6150a3", "#9480d8", "#c7b8f5", "#efe9ff", "#ffffff"], 8);
const SPARKS = Object.freeze(["#ffffff", "#efe9ff", "#c7b8f5", "#9480d8"]);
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

// ---- stroke schedule ----------------------------------------------------------------------------
/** The eight strikes: seven small cuts on the upstream cadence + the big finisher at 0.43s. */
export const HITS = Object.freeze([
  Object.freeze({ id: "cut-0", t: FIRST_HIT, big: false }),
  Object.freeze({ id: "cut-1", t: FIRST_HIT + EVERY, big: false }),
  Object.freeze({ id: "cut-2", t: FIRST_HIT + EVERY * 2, big: false }),
  Object.freeze({ id: "cut-3", t: FIRST_HIT + EVERY * 3, big: false }),
  Object.freeze({ id: "cut-4", t: FIRST_HIT + EVERY * 4, big: false }),
  Object.freeze({ id: "cut-5", t: FIRST_HIT + EVERY * 5, big: false }),
  Object.freeze({ id: "cut-6", t: FIRST_HIT + EVERY * 6, big: false }),
  Object.freeze({ id: "finisher", t: BIG_HIT, big: true }),
]);
/** Upstream hit beats, preserved exactly (the first six are the upstream small hits; the finisher is +0.01s). */
export const UPSTREAM_HITS = Object.freeze([0.05, 0.105, 0.16, 0.215, 0.27, 0.325]);

/** Caster body position: the fighter plants and flurries in place (readable melee staging). */
export function moveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  return { x: START.x, y: START.y, z: 0 };
}

/** Target: staged TARGET_GAP ahead of the caster start, then shoved by every cut along the same facing. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  let shoved = 0;
  for (const hit of HITS) {
    shoved += (hit.big ? BIG_SHOVE : SMALL_SHOVE) * smooth(hit.t, hit.t + KNOCK_TIME, time);
  }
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
 * One fixed-time capture per strike: the swing hand and the target chest at that exact hit beat (plus the target
 * feet for the ground feedback). Everything downstream is frozen from these points.
 */
export function captureStrokes(resolveAnchor, facing = EAST) {
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, facing);
  return Object.freeze(
    HITS.map((hit) => {
      const atHit = (actor, hook) => at(actor, hook, hit.t);
      const chest = atHit("target", "hit");
      return Object.freeze({
        id: hit.id,
        big: hit.big,
        t: hit.t,
        hand: Object.freeze(atHit("caster", "hand")),
        hit: Object.freeze({ ...chest }),
        ground: Object.freeze({ x: chest.x, y: chest.y, z: 0 }),
        casterFeet: Object.freeze(atHit("caster", "feet")),
        targetFeet: Object.freeze(atHit("target", "feet")),
      });
    }),
  );
}

// ---- world-space swing arc ----------------------------------------------------------------------
/**
 * A swing is a circle in the vertical plane spanned by the ground direction `u` (hand -> strike point) and world
 * up. angle 0 = forward along u, +pi/2 = straight up, -pi/2 = down. Centred exactly on the captured hand, sized so
 * the captured strike point lies on it (`hitTheta`); `dir` -1 sweeps down through the strike, +1 sweeps up.
 */
export function buildSwingArc(hand, strike, facing, opts = {}) {
  const f = normalizeFacing(facing ?? EAST);
  const dx = strike.x - hand.x;
  const dy = strike.y - hand.y;
  const dz = (strike.z ?? 0) - (hand.z ?? 0);
  const flat = Math.hypot(dx, dy);
  const u = flat > 1e-6 ? { x: dx / flat, y: dy / flat } : { x: f.x, y: f.y };
  const R = Math.max(6, Math.hypot(dx, dy, dz));
  const hitTheta = Math.atan2(dz, flat);
  const dir = opts.dir ?? -1;
  const back = opts.back ?? 1.5;
  const front = opts.front ?? 0.35;
  const theta0 = hitTheta + (dir < 0 ? back : -back);
  const theta1 = hitTheta + (dir < 0 ? -front : front);
  return Object.freeze({
    center: Object.freeze({ x: hand.x, y: hand.y, z: hand.z }),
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

/** Build the eight strokes (arc + timing) from the fixed captures. */
export function buildStrokes(caps, facing) {
  return Object.freeze(
    caps.map((cap) =>
      Object.freeze({
        id: cap.id,
        big: cap.big,
        hitT: cap.t,
        arc: buildSwingArc(cap.hand, cap.hit, facing, cap.big ? BIG_SHAPE : STROKE_SHAPES[HITS.findIndex((hit) => hit.id === cap.id)]),
        t0: cap.t - (cap.big ? BIG_SWEEP : SMALL_SWEEP),
        sweep: cap.big ? BIG_SWEEP : SMALL_SWEEP,
        hold: cap.big ? BIG_HOLD : SMALL_HOLD,
        trail: cap.big ? BIG_TRAIL : SMALL_TRAIL,
        stop: cap.big ? BIG_STOP : SMALL_STOP,
        w: cap.big ? BIG_SHAPE.w : STROKE_SHAPES[HITS.findIndex((hit) => hit.id === cap.id)].w,
      }),
    ),
  );
}

// ---- hit-stop aware phases ----------------------------------------------------------------------
/** Motion clock of a stroke, shifted by its own upstream hit-stop window. */
export function motionTime(stroke, t) {
  if (t <= stroke.hitT) return t;
  if (t <= stroke.hitT + stroke.stop) return stroke.hitT;
  return t - stroke.stop;
}
/** Head (leading edge) progress in [0, 1]. */
export function headProgress(stroke, t) {
  return ease.outCubic(seg(motionTime(stroke, t), stroke.t0, stroke.t0 + stroke.sweep));
}
/** Tail progress in [0, 1]; starts following only after the hit-stop. */
export function tailProgress(stroke, t) {
  return smooth(stroke.hitT + stroke.stop, stroke.hitT + stroke.stop + stroke.trail, t);
}
export function strokePhase(stroke, t) {
  if (t < stroke.t0) return null;
  const head = headProgress(stroke, t);
  const tail = tailProgress(stroke, t);
  const life = stroke.hitT + stroke.stop + stroke.trail + 0.05;
  const fade = 1 - smooth(life - 0.06, life, t);
  const cool = clamp((t - stroke.hitT) / (stroke.big ? 0.34 : 0.24));
  const hot = t >= stroke.hitT && t < stroke.hitT + (stroke.big ? 0.07 : 0.028) ? 1 : 0;
  return { head, tail, span: Math.max(0, head - tail), cool, fade, hot, life };
}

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
  const steps = Math.max(12, Math.ceil((arcSpan * arc.R) / 1.1));
  const iBody = Math.round(lerp(5, 1.2, cool));
  const iRim = Math.round(lerp(6, 2.1, cool));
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

/** Dotted cooling trace along an arc (upstream dotted slash trace). */
function drawDottedTrace(ctx, project, arc, p0, p1, alpha, seed, salt = 0) {
  if (alpha <= 0.02) return;
  const steps = 20;
  for (let i = 0; i <= steps; i++) {
    const p = p0 + (p1 - p0) * (i / steps);
    const q = projectWorld(project, arcPoint(arc, angleAt(arc, p)));
    const k = i / steps;
    style(ctx, k < 0.35 ? RAMP[5] : k < 0.7 ? RAMP[3] : RAMP[1], alpha * (0.3 + 0.5 * Math.pow(k, 0.6)));
    pixel(ctx, q.x, q.y);
    if (rand(seed, i, 41 + salt) > 0.78) pixel(ctx, q.x + 1, q.y);
  }
}

/** Per-strike feedback: white flash + sparks + shavings at the captured chest point. */
function drawImpact(ctx, project, world, age, seed, big) {
  const p = projectWorld(project, world);
  const hot = 1 - smooth(0, big ? 0.12 : 0.06, age);
  if (hot > 0.02) {
    disc(ctx, p.x, p.y, (big ? 3 : 2) + (big ? 7 : 4) * hot, WHITE, 0.9 * hot);
    glowPx(ctx, p.x, p.y, (big ? 26 : 14) + 8 * hot, RAMP[5], 0.6 * hot);
    glowPx(ctx, p.x, p.y, 8, WHITE, 0.7 * hot);
  }
  // the small cut itself: a short pale streak across the chest (upstream small crescent trailing off)
  if (!big && age < 0.12) {
    const k = 1 - age / 0.12;
    beamPx(ctx, p.x - 8, p.y - 6, p.x + 8, p.y + 6, 1, age < 0.04 ? WHITE : RAMP[5], 0.8 * k);
  }
  // sparks (upstream 3 per small cut, 12 for the finisher)
  const count = big ? 14 : 4;
  for (let i = 0; i < count; i++) {
    const life = randRange(seed, i, 61, 0.1, big ? 0.34 : 0.24);
    if (age > life) continue;
    const a = rand(seed, i, 62) * Math.PI * 2;
    const speed = randRange(seed, i, 63, big ? 44 : 30, big ? 120 : 86);
    const wx = world.x + Math.cos(a) * speed * age * 0.15;
    const wy = world.y + Math.sin(a) * speed * age * 0.15;
    const wz = world.z + randRange(seed, i, 64, -10, big ? 34 : 24) * age - 140 * age * age;
    const q = projectWorld(project, { x: wx, y: wy, z: Math.max(0, wz) });
    const u = age / life;
    style(ctx, u < 0.4 ? WHITE : u < 0.7 ? RAMP[5] : RAMP[3], 1 - u * u);
    pixel(ctx, q.x, q.y);
  }
  if (big) {
    // star twinkles around the finisher (upstream 5 STARS)
    for (let i = 0; i < 6; i++) {
      const t0 = rand(seed, i, 65) * 0.05;
      const age2 = age - t0;
      const life = randRange(seed, i, 66, 0.16, 0.4);
      if (age2 <= 0 || age2 > life) continue;
      const u = age2 / life;
      const a = rand(seed, i, 67) * Math.PI * 2;
      const d = randRange(seed, i, 68, 12, 30);
      const x = p.x + Math.cos(a) * d;
      const y = p.y + Math.sin(a) * d * 0.85;
      sparkle(ctx, x, y, 1 + (u < 0.4 ? 1 : 0), u < 0.4 ? WHITE : RAMP[5], RAMP[3], 1 - u);
    }
    // shavings (upstream 14 motes off the finisher)
    for (let i = 0; i < 14; i++) {
      const life = randRange(seed, i, 69, 0.2, 0.52);
      if (age > life) continue;
      const a = rand(seed, i, 70) * Math.PI * 2;
      const speed = randRange(seed, i, 71, 12, 40);
      const q = projectWorld(project, {
        x: world.x + Math.cos(a) * speed * age,
        y: world.y + Math.sin(a) * speed * age,
        z: Math.max(0, world.z + (randRange(seed, i, 72, -8, 18) - 60 * age) * age),
      });
      const u = age / life;
      style(ctx, i % 2 ? RAMP[4] : RAMP[2], (1 - u) * 0.8);
      pixel(ctx, q.x, q.y);
    }
    // slivers off the finisher end (upstream 4 slivers, q in [0.02, 0.14))
    const q = age - 0.02;
    if (q >= 0 && q < 0.12) {
      const k = q / 0.12;
      for (let i = 0; i < 4; i++) {
        const a = -2.6 + i * 1.1 + rand(seed, i, 73) * 0.4;
        const r = 5 + randRange(seed, i, 74, 4, 7) + randRange(seed, i, 75, 70, 110) * q;
        const arc = 0.55 * (1 - 0.4 * k);
        const col = k < 0.4 ? RAMP[6] : k < 0.7 ? RAMP[5] : RAMP[4];
        for (let j = 0; j <= 6; j++) {
          const th = a + (j / 6 - 0.5) * arc + Math.atan2(6, 8);
          style(ctx, col, 1 - k);
          pixel(ctx, p.x + Math.cos(th) * r, p.y + Math.sin(th) * r);
        }
      }
    }
    // shock ring at the finisher
    if (age < 0.24) {
      const k = age / 0.24;
      const rr = 6 + 20 * ease.outCubic(k);
      ellipseRing(ctx, p.x, p.y, rr, rr * 0.85, k < 0.3 ? WHITE : RAMP[5], 1 - k);
    }
  }
}

/** Tiny ground mark under each small cut: a short violet scar that cools fast. */
function drawCutScar(ctx, project, ground, facing, age, seed, salt) {
  if (age < 0 || age > 0.34) return;
  const fade = 1 - age / 0.34;
  const heat = 1 - smooth(0.02, 0.16, age);
  groundDisc(ctx, project, ground, 4 + 2 * clamp(age / 0.2), {
    step: 1,
    alphaAt: (u) => 0.3 * (1 - u) * fade,
    colorAt: () => SOOT[2],
  });
  const right = rightOf(facing);
  const a = projectWorld(project, { x: ground.x - facing.x * 4 - right.x * 4, y: ground.y - facing.y * 4 - right.y * 4, z: 0 });
  const b = projectWorld(project, { x: ground.x + facing.x * 4 + right.x * 4, y: ground.y + facing.y * 4 + right.y * 4, z: 0 });
  linePx(ctx, a.x, a.y, b.x, b.y, heat > 0.3 ? RAMP[5] : RAMP[2], 0.8 * fade);
  for (let i = 0; i < 3; i++) {
    const q = projectWorld(project, {
      x: ground.x + (rand(seed, i, 81 + salt) - 0.5) * 7,
      y: ground.y + (rand(seed, i, 82 + salt) - 0.5) * 5,
      z: 0,
    });
    style(ctx, SOOT[3], 0.5 * fade);
    pixel(ctx, q.x, q.y);
  }
}

/** Ground dust ring at a captured feet point (upstream dust entries). */
function drawGroundDust(ctx, project, point, age, seed, salt) {
  if (age < 0 || age > 0.5) return;
  const k = 1 - age / 0.5;
  groundDisc(ctx, project, point, 5 + 9 * ease.outCubic(clamp(age / 0.36)), {
    step: 2,
    alphaAt: (u) => clamp(0.25 * k * (1 - u)),
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 91 + salt) > 0.55 ? SOOT[3] : SOOT[2]),
  });
}

/** Finisher scorch on the floor under the last captured chest point; kept to the end of the sample. */
function drawFinisherScorch(ctx, project, ground, facing, t, seed) {
  const age = t - BIG_HIT;
  if (age < 0) return;
  const fade = 0.6 * (1 - smooth(0.4, 1.6, age));
  groundDisc(ctx, project, ground, 6 + 5 * ease.outCubic(clamp(age / 0.3)), {
    step: 1,
    alphaAt: (u) => (0.34 * (1 - u) + 0.08) * fade,
    colorAt: () => SOOT[2],
  });
  const right = rightOf(facing);
  for (const dir of [-1, 1]) {
    const a = projectWorld(project, { x: ground.x - facing.x * 12 - right.x * 5 * dir, y: ground.y - facing.y * 12 - right.y * 5 * dir, z: 0 });
    const b = projectWorld(project, { x: ground.x + facing.x * 12 + right.x * 5 * dir, y: ground.y + facing.y * 12 + right.y * 5 * dir, z: 0 });
    linePx(ctx, a.x, a.y, b.x, b.y, fade > 0.3 ? RAMP[3] : RAMP[1], 0.75);
  }
  for (let i = 0; i < 6; i++) {
    const q = projectWorld(project, {
      x: ground.x + (rand(seed, i, 95) - 0.5) * 14,
      y: ground.y + (rand(seed, i, 96) - 0.5) * 10,
      z: 0,
    });
    style(ctx, SOOT[3], 0.45 * fade);
    pixel(ctx, q.x, q.y);
  }
}

/** Embers drifting off the finisher until the sample ends. */
function drawEmbers(ctx, project, world, t, seed) {
  const age = t - BIG_HIT;
  if (age < 0) return;
  for (let i = 0; i < 7; i++) {
    const t0 = BIG_HIT + 0.1 + rand(seed, i, 101) * 0.3;
    const a = t - t0;
    const life = randRange(seed, i, 102, 0.18, 0.42);
    if (a <= 0 || a > life) continue;
    const u = a / life;
    const q = projectWorld(project, {
      x: world.x + (rand(seed, i, 103) - 0.5) * 16 + a * 6,
      y: world.y + (rand(seed, i, 104) - 0.5) * 9,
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
  const caps = captureStrokes(resolveAnchor, facing);
  const strokes = buildStrokes(caps, facing);
  const finisher = caps[caps.length - 1];
  const items = [];

  // ---- ground layer: caster start scuff (upstream dust t=0), per-cut scars, finisher scorch, dust ----
  const casterStart = { x: caps[0].casterFeet.x, y: caps[0].casterFeet.y, z: 0 };
  if (time < 0.5) {
    items.push({
      id: "dagger-flurry-start-dust",
      layer: "ground",
      groundPoint: { x: casterStart.x, y: casterStart.y },
      draw(ctx, project) {
        drawGroundDust(ctx, project, casterStart, time, seed, 3);
      },
    });
  }
  for (let i = 0; i < caps.length; i++) {
    const cap = caps[i];
    const age = time - cap.t;
    if (age < 0) continue;
    if (cap.big) {
      items.push({
        id: "dagger-flurry-finisher-ground",
        layer: "ground",
        groundPoint: { x: cap.ground.x, y: cap.ground.y },
        capture: "target.hit@" + cap.t,
        draw(ctx, project) {
          drawFinisherScorch(ctx, project, cap.ground, facing, time, seed);
          drawGroundDust(ctx, project, { x: cap.targetFeet.x, y: cap.targetFeet.y, z: 0 }, age, seed, 11);
        },
      });
    } else {
      items.push({
        id: `dagger-flurry-scar-${cap.id}`,
        layer: "ground",
        groundPoint: { x: cap.ground.x, y: cap.ground.y },
        capture: "target.hit@" + cap.t,
        draw(ctx, project) {
          drawCutScar(ctx, project, cap.ground, facing, age, seed, i * 7);
        },
      });
    }
  }

  // ---- world layer: the eight crescents ----
  for (const stroke of strokes) {
    const phase = strokePhase(stroke, time);
    if (!phase || phase.span <= 0.012 || phase.fade <= 0.02) continue;
    const cap = caps.find((entry) => entry.id === stroke.id);
    items.push({
      id: `dagger-flurry-arc-${stroke.id}`,
      layer: "world",
      groundPoint: { x: cap.hit.x, y: cap.hit.y },
      arc: { center: stroke.arc.center, R: stroke.arc.R, hitTheta: stroke.arc.hitTheta, theta0: stroke.arc.theta0, theta1: stroke.arc.theta1 },
      draw(ctx, project) {
        drawCrescent(ctx, project, stroke.arc, phase.tail, phase.head, {
          ramp: RAMP,
          w: stroke.w,
          alpha: phase.fade,
          hot: phase.hot,
          cool: phase.cool,
          seed: seed + (stroke.big ? 61 : 11),
        });
        // a thinner echo just inside the main ribbon (upstream slash echo)
        const echoTail = Math.max(0, phase.tail - 0.04);
        const echoHead = Math.max(echoTail, phase.head - 0.05);
        drawCrescent(ctx, project, stroke.arc, echoTail, echoHead, {
          ramp: RAMP,
          w: stroke.big ? 1.7 : 1.2,
          alpha: phase.fade * 0.5,
          hot: phase.hot,
          cool: clamp(phase.cool + 0.15),
          seed: seed + 31,
        });
      },
    });
  }

  // ---- world layer: per-strike impact on the target chest (attached, in front) ----
  for (let i = 0; i < caps.length; i++) {
    const cap = caps[i];
    const age = time - cap.t;
    const life = cap.big ? 0.42 : 0.2;
    if (age < 0 || age >= life) continue;
    items.push({
      id: cap.big ? "dagger-flurry-finisher-impact" : `dagger-flurry-impact-${cap.id}`,
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
      capture: "target.hit@" + cap.t,
      draw(ctx, project) {
        drawImpact(ctx, project, cap.hit, age, seed + (cap.big ? 401 : i * 17), cap.big);
      },
    });
  }

  // ---- world layer: lingering dotted traces + embers until the sample ends ----
  const traceAlpha = Math.max(0.1, 0.7 * (1 - smooth(0.55, 0.92, time)));
  items.push({
    id: "dagger-flurry-trace",
    layer: "world",
    groundPoint: { x: finisher.hit.x, y: finisher.hit.y },
    draw(ctx, project) {
      for (const stroke of strokes) {
        if (time < stroke.hitT) continue;
        drawDottedTrace(ctx, project, stroke.arc, 0.15, 0.95, traceAlpha * (stroke.big ? 1 : 0.7), seed + 71, (stroke.big ? 6 : 0) + 1);
      }
      drawEmbers(ctx, project, finisher.hit, time, seed + 101);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx dagger-flurry, MIT) for the horizontal reference canvas. */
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
const DEBUG_CAPS = Object.freeze({ smallCount: SMALL_COUNT, bigId: "finisher" });

export const debug = Object.freeze({
  timeline: Object.freeze({
    firstHit: FIRST_HIT,
    every: EVERY,
    smallHits: Object.freeze(HITS.filter((hit) => !hit.big).map((hit) => hit.t)),
    bigHit: BIG_HIT,
    bigT0: BIG_T0,
    strokeCount: HITS.length,
    smallSweep: SMALL_SWEEP,
    smallHold: SMALL_HOLD,
    smallTrail: SMALL_TRAIL,
    smallStop: SMALL_STOP,
    bigSweep: BIG_SWEEP,
    bigHold: BIG_HOLD,
    bigTrail: BIG_TRAIL,
    bigStop: BIG_STOP,
    duration: DURATION,
    targetGap: TARGET_GAP,
    knockback: KNOCKBACK,
    smallShove: SMALL_SHOVE,
    bigShove: BIG_SHOVE,
    knockTime: KNOCK_TIME,
    upstreamHits: UPSTREAM_HITS,
  }),
  moveAt,
  targetMoveAt,
  captureStrokes,
  buildStrokes,
  buildSwingArc,
  arcPoint,
  angleAt,
  motionTime,
  headProgress,
  tailProgress,
  strokePhase,
  hits: HITS,
  shapes: Object.freeze({ small: STROKE_SHAPES, big: BIG_SHAPE }),
  palettes: Object.freeze({ slash: Object.freeze([...RAMP]), sparks: SPARKS, soot: Object.freeze([...SOOT]) }),
  counts: DEBUG_CAPS,
  /** Every strike beat: strictly ordered fixed times, the anchor hook it came from, and the world point. */
  hitBeats(resolveAnchor, facing = EAST) {
    const caps = captureStrokes(resolveAnchor, facing);
    return caps.map((cap) => ({ id: cap.id, big: cap.big, t: cap.t, sourceActor: "target", sourceHook: "hit", point: cap.hit }));
  },
  /** Arc start/end world + projected geometry for the strokes (proves down/up screen directions). */
  arcGeometry(resolveAnchor, facing = EAST, project = null) {
    const caps = captureStrokes(resolveAnchor, facing);
    const strokes = buildStrokes(caps, facing);
    return strokes.map((stroke) => {
      const start = arcPoint(stroke.arc, stroke.arc.theta0);
      const end = arcPoint(stroke.arc, stroke.arc.theta1);
      const out = {
        id: stroke.id,
        big: stroke.big,
        arc: stroke.arc,
        start,
        end,
        strike: caps.find((cap) => cap.id === stroke.id).hit,
        radius: stroke.arc.R,
        span: Math.abs(stroke.arc.theta1 - stroke.arc.theta0),
        dir: stroke.arc.dir,
      };
      if (typeof project === "function") {
        out.startScreen = project(start);
        out.endScreen = project(end);
        out.deltaY = out.startScreen.y - out.endScreen.y;
        let length = 0;
        let prev = null;
        for (let i = 0; i <= 28; i++) {
          const q = project(arcPoint(stroke.arc, stroke.arc.theta0 + ((stroke.arc.theta1 - stroke.arc.theta0) * i) / 28));
          if (prev) length += Math.hypot(q.x - prev.x, q.y - prev.y);
          prev = q;
        }
        out.screenLength = length;
        out.strikeScreen = project(out.strike);
      }
      return out;
    });
  },
  /** The strike point of every arc as a projected screen point (fixed-time capture). */
  strikeScreens(resolveAnchor, facing = EAST, project = null) {
    const caps = captureStrokes(resolveAnchor, facing);
    const toScreen = typeof project === "function" ? project : (p) => p;
    return caps.map((cap) => ({ id: cap.id, t: cap.t, world: cap.hit, screen: toScreen(cap.hit) }));
  },
  /** Caster/target feet paths along `facing` (world) -the real staging of the sample. */
  positions(t, facing = EAST) {
    return { caster: moveAt(t, { facing }), target: targetMoveAt(t, { facing }) };
  },
  knockbackAt(t) {
    let shoved = 0;
    for (const hit of HITS) shoved += (hit.big ? BIG_SHOVE : SMALL_SHOVE) * smooth(hit.t, hit.t + KNOCK_TIME, t);
    return shoved;
  },
});