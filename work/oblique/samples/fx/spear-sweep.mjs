// Sample — pixelfx melee/spear-sweep (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/melee/spear-sweep.js` (216x84 stage, one-shot 1.5s, 30 fps). Its beats are
// preserved exactly: the two-handed spear takes a wide low sweep at shin height starting at 0s, the edge reaches the
// target at 0.1s (hit beat) with the upstream 0.12s hit-stop, the wind of the blade kicks a wake of dust and grit
// along the floor at 0.09s (both directions), the crescent thins/cools over its sweep+hold+trail life (0.48s) and the
// wake keeps rolling over the floor until the sample ends at 1.5s. Palette identity is the upstream teal crescent
// ramp, the stone-dust shades and the ember sparks.
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * the target is staged 30 world units ahead of the caster along the selected ground facing
//     (`scene.target.moveAt(t, {facing})`) and shoved 9 world units further along that facing at the 0.1s hit beat;
//   * the sweep is rebuilt as a *world-space long flat arc on the ground plane at ankle height* (z = 5 world units,
//     below the 6-unit acceptance ceiling). The arc is a real circle in the ground plane: centre = the captured
//     caster hand at 0.1s (x/y), radius = its horizontal distance to the captured target hit point, so the arc is
//     centred on the hand and passes exactly through the target hit's ground projection at the hit angle. The camera
//     projection squashes the world circle into the long flat screen crescent the original draws with sy=0.2;
//   * the arc starts behind the caster's legs (behind = opposite the facing, ~168 deg of pre-swing) and finishes in
//     front of the target, exactly like the upstream swing's 198 deg span; an eased strip from the pass-through
//     angle to a follow-through angle sells the "whipped past the target" read;
//   * every capture (hand / hit / target feet) is a single fixed-time `resolveAnchor` query at the upstream hit beat
//     (0.1s), so jumping to any later frame (or a host that moves the caster/target afterwards) keeps the same arc
//     and impact points. The window between 0.1s and 0.1s+0.12s freezes the sweep clock (upstream hit-stop), so the
//     edge visibly holds at the captured hit point;
//   * the wake dust/grit is anchored to the fixed world points the edge passed at fixed times (0.02..0.1s, the wind beats), rolling
//     along the direction of travel at the floor; the impact star is attached to the target's depth slot
//     (`actor:"target", relativeOrder:1`) at the captured chest hit point, the ground dust/ring is a ground-layer
//     item at the captured target feet.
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
  beamPx,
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
import * as original from "../vendor/pixelfx/src/fx/melee/spear-sweep.js";

export const id = "spear-sweep";
export const name = "长枪低扫·掠地";
export const referenceEffectId = "pixelfx:melee/spear-sweep";
export const duration = 1.5; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 10; // upstream options.seed
export const description =
  "长枪小腿高度横扫：长扁弧从身后绕到身前，0.1s 命中（0.12s 停顿）；风压在地面留下滚动的尘浪与砂砾，余波持续到 1.5s；斜俯视把弧放进世界地面平面（脚踝高度 z=5），目标编近到面前 30 世界单位并沿朝向击退 9。";

export const keyframes = Object.freeze([
  { t: 0, label: "起手·枪身收于身后" },
  { t: 0.1, label: "低扫命中" },
  { t: 0.22, label: "命中停顿结束" },
  { t: 0.3, label: "弧光扫尽" },
  { t: 0.6, label: "尘浪滚动" },
  { t: 1.1, label: "砂砾落定" },
  { t: 1.5, label: "收势" },
]);

// ---- upstream-derived timeline (s) --------------------------------------------------------------
const HIT = 0.1; // upstream hits[0].t
const STOP = 0.12; // upstream hits[0].stop
const SWEEP = 0.13; // upstream A.sweep
const HOLD = 0.05; // upstream A.hold
const TRAIL = 0.3; // upstream A.trail
const SLASH_LIFE = SWEEP + HOLD + TRAIL; // 0.48s of crescent, shifted by the hit-stop on screen
const FADE = 0.1;
const DURATION = 1.5;
// The sweep happens on the floor plane: ankle/shin height in world units (contract ceiling is z <= 6).
const SHIN_Z = 5;
// ---- facing-relative melee staging (world units) ------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot (same origin for all facings)
const GAP = 30; // the target stands this far ahead of the caster's start along the selected facing
const KNOCKBACK = 9; // total shove along that facing after the hit
const EAST = Object.freeze({ x: 1, y: 0 });
// Fixed times at which the edge passes a world point of the arc: the wake is captured there and never moves after.
const WAKE_TIMES = Object.freeze([0.02, 0.04, 0.06, 0.08, 0.1]);
const WAKE_LIFE = 1.36; // last wake puff lives from the hit beat to 1.46s, the impact dust covers the tail
// Fraction of the theta0 -> theta1 sweep at which the head is exactly on the captured hit angle: the head travels
// eased over [0, HIT], so HIT must land on this progress. Independent of facing (theta0/theta1 are thetaHit-relative).
const PHIT = (Math.PI * 0.93) / (Math.PI * 0.93 + 0.42);

// ---- palettes (upstream options.palette / options.sparks / options.stone) -----------------------
const RAMP = fitPalette(["#0f2a2a", "#18504a", "#22806e", "#3fb894", "#8fe6c0", "#dcfff0", "#ffffff"], 8);
const SPARKS = Object.freeze(["#fff3a6", "#ffe26b", "#ff8a2a", "#f2561d"]);
const STONE = Object.freeze({ light: "#8a7fa6", body: "#4a3f69", shade: "#312a48", dust: "#6b6080", dark: "#221d33" });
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

/** Target foot position: staged GAP ahead of the caster's start, then shoved KNOCKBACK along `facing`. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = facingFrom(context);
  const shoved = KNOCKBACK * smooth(HIT, HIT + 0.24, time);
  const reach = GAP + shoved;
  return { x: START.x + f.x * reach, y: START.y + f.y * reach, z: 0 };
}

export const scene = Object.freeze({
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalizeFacing(facing ?? EAST);
  const right = rightOf(f);
  if (actor === "target") {
    const base = targetMoveAt(time, { facing: f });
    // the target sprite faces the caster, so its hooks resolve along -facing
    const tf = { x: -f.x, y: -f.y };
    const tright = { x: f.y, y: -f.x };
    if (hook === "feet") return { ...base };
    if (hook === "hand") {
      return { x: base.x + tf.x * 5.6 + tright.x * 2.4, y: base.y + tf.y * 5.6 + tright.y * 2.4, z: 16.2 };
    }
    return { x: base.x + tf.x * 1.2, y: base.y + tf.y * 1.2, z: 13.2 };
  }
  const base = { x: START.x, y: START.y, z: 0 };
  if (hook === "feet") return { ...base };
  if (hook === "hand") return { x: base.x + f.x * 5.6 + right.x * 2.4, y: base.y + f.y * 5.6 + right.y * 2.4, z: 16.9 };
  return { x: base.x + f.x * 1.2, y: base.y + f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

/** All fixed-time captures the sweep commits to (queried once, at the upstream hit beat). */
export function capture(resolveAnchor, facing = EAST) {
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, facing);
  return Object.freeze({
    hand: Object.freeze(at("caster", "hand", HIT)),
    hit: Object.freeze(at("target", "hit", HIT)),
    targetFeet: Object.freeze(at("target", "feet", HIT)),
    casterFeet: Object.freeze(at("caster", "feet", HIT)),
  });
}

// ---- the world-space low sweep ------------------------------------------------------------------
//
// A flat circle in the ground plane, z = SHIN_Z. theta = 0 points along the facing, +theta turns toward the
// caster's right-hand side (rightOf(facing)). The circle is centred on the captured hand's ground point and its
// radius is the horizontal hand->hit distance, so the arc passes exactly through the captured hit point at
// thetaHit. The head sweeps from behind (theta0, ~168 deg of back-swing) through thetaHit to a short follow-through
// (theta1), matching the upstream 198 deg low swing; the tail follows only after the upstream hold+trail.
export function buildArc(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const cap = capture(resolveAnchor, f);
  const center = { x: cap.hand.x, y: cap.hand.y, z: SHIN_Z };
  const rel = { x: cap.hit.x - center.x, y: cap.hit.y - center.y };
  const flat = Math.hypot(rel.x, rel.y);
  const R = Math.max(8, flat);
  const thetaHit = Math.atan2(rel.x * right.x + rel.y * right.y, rel.x * f.x + rel.y * f.y);
  const theta0 = thetaHit + Math.PI * 0.93; // starts behind the caster's legs
  const theta1 = thetaHit - 0.42; // follows through just past the target
  const pHit = PHIT; // shared with headProgress so the hit beat lands exactly on the hit angle
  return Object.freeze({
    center: Object.freeze({ ...center }),
    R,
    u: Object.freeze({ ...f }),
    right: Object.freeze({ ...right }),
    theta0,
    theta1,
    thetaHit,
    pHit,
    cap,
    facing: f,
    shinZ: SHIN_Z,
    hitT: HIT,
    hitStop: STOP,
  });
}

/** World point on the sweep circle at normalised progress p (0 = tail start behind, 1 = follow-through end). */
export function arcPoint(arc, p) {
  const theta = arc.theta0 + (arc.theta1 - arc.theta0) * clamp(p);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return {
    x: arc.center.x + arc.u.x * arc.R * c + arc.right.x * arc.R * s,
    y: arc.center.y + arc.u.y * arc.R * c + arc.right.y * arc.R * s,
    z: SHIN_Z,
  };
}
/** World angle of the point whose ground projection is exactly the captured hit point. */
export const hitProgress = (arc) => arc.pHit;

/** Hit-stop-aware effect clock: the sweep freezes for the upstream 0.12s stop, then resumes shifted. */
export function motionTime(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time <= HIT) return time;
  if (time <= HIT + STOP) return HIT;
  return time - STOP;
}

/** Eased head progress (0..1 across theta0 -> theta1), frozen during the hit-stop. */
export function headProgress(t) {
  const motion = motionTime(t);
  if (motion <= 0) return 0;
  if (motion < HIT) return ease.outCubic(seg(motion, 0, HIT)) * PHIT;
  if (motion < SWEEP) return PHIT + ease.outCubic(seg(motion, HIT, SWEEP)) * (1 - PHIT);
  return 1;
}

/** Tail progress: follows the head only after the upstream hold, as the sweep cools down. */
export function tailProgress(t) {
  const motion = motionTime(t);
  return smooth(SWEEP + HOLD, SLASH_LIFE, motion);
}

/** Tangential direction of travel at progress p (unit ground vector). */
function tangentAt(arc, p) {
  const p0 = clamp(p - 0.005, 0, 1);
  const p1 = clamp(p + 0.005, 0, 1);
  const a = arcPoint(arc, p0);
  const b = arcPoint(arc, p1);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

/** Fixed-time wake captures: where the edge was at each upstream dust beat, and which way it was travelling. */
export function buildWakes(arc) {
  return Object.freeze(
    WAKE_TIMES.map((time) => {
      const p = clamp(headProgress(time), 0, 1);
      const point = arcPoint(arc, p);
      return Object.freeze({ t: time, point: Object.freeze({ x: point.x, y: point.y, z: 0 }), dir: Object.freeze(tangentAt(arc, p)) });
    }),
  );
}

// ---- drawing helpers ----------------------------------------------------------------------------

/** Projected ribbon along the ground-plane arc, thickened along the screen normal (same idea as sword-combo). */
function drawRibbon(ctx, project, arc, p0, p1, opts) {
  const span = p1 - p0;
  if (span < 0.008 || opts.alpha <= 0.02) return;
  const R = opts.ramp;
  const hot = opts.hot ?? 0;
  const centerPx = projectWorld(project, arc.center);
  const worldSpan = Math.abs((arc.theta1 - arc.theta0) * span) * arc.R;
  const steps = Math.max(18, Math.ceil(worldSpan / 1.05));
  let prev = null;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const p = p0 + span * u;
    const q = projectWorld(project, arcPoint(arc, p));
    if (prev) {
      const dx = q.x - prev.x;
      const dy = q.y - prev.y;
      const d = Math.hypot(dx, dy) || 1;
      let nx = q.x - centerPx.x;
      let ny = q.y - centerPx.y;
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
      for (let k = -hw; k <= hw; k++) {
        const rel = k / (hw + 1);
        const body = hot > 0.1 ? R[6] : rel > 0.4 ? R[4] : rel > -0.34 ? R[3] : R[1];
        const rim = hot > 0.1 ? WHITE : rel > 0.42 ? R[5] : R[2];
        style(ctx, rel > 0.42 ? rim : body, opts.alpha * (hot > 0.1 ? 1 : 0.78 + 0.22 * prof));
        pixel(ctx, q.x + nx * k, q.y + ny * k);
      }
      if (i % 6 === 2 && hw > 2) {
        glowPx(ctx, q.x + nx * (hw + 1), q.y + ny * (hw + 1), 3 + opts.w * 0.4, hot > 0.1 ? R[6] : R[3], (hot > 0.1 ? 0.45 : 0.2) * opts.alpha);
      }
    }
    prev = q;
  }
  // bright leading edge riding the spear tip
  const headP = projectWorld(project, arcPoint(arc, p1));
  if (hot > 0.1) {
    disc(ctx, headP.x, headP.y, 2, WHITE, 0.9 * opts.alpha);
    glowPx(ctx, headP.x, headP.y, 11, R[6], 0.5 * opts.alpha);
  } else {
    sparkle(ctx, headP.x, headP.y, 2, R[5], R[3], 0.75 * opts.alpha);
    glowPx(ctx, headP.x, headP.y, 6, R[4], 0.3 * opts.alpha);
  }
  // dotted trace of the already-swept floor, cooling behind the tail
  if (p0 > 0.02) {
    const dots = Math.min(18, Math.max(3, Math.round((p0 * Math.abs(arc.theta1 - arc.theta0) * arc.R) / 6)));
    for (let i = 1; i <= dots; i++) {
      const p = (p0 * i) / dots;
      const q = projectWorld(project, arcPoint(arc, p));
      style(ctx, R[2], 0.3 * opts.alpha * (i / dots));
      pixel(ctx, q.x, q.y);
    }
  }
}

/** Rolling dust wake along the floor: fixed world points captured at fixed times, drifting with the blade. */
function drawWake(ctx, project, wakes, time, seed) {
  for (let i = 0; i < wakes.length; i++) {
    const wake = wakes[i];
    const age = time - wake.t;
    if (age < 0 || age > WAKE_LIFE) continue;
    const fade = (1 - smooth(WAKE_LIFE * 0.5, WAKE_LIFE, age)) * smooth(0, 0.05, age);
    if (fade <= 0.02) continue;
    const speed = 24 + rand(seed, i, 401) * 40;
    const drift = { x: wake.point.x + wake.dir.x * speed * age, y: wake.point.y + wake.dir.y * speed * age };
    const radius = 3.5 + 7 * ease.outCubic(clamp(age / 0.55));
    groundDisc(ctx, project, drift, radius, {
      step: 2,
      alphaAt: (u) => 0.3 * fade * (1 - u),
      colorAt: (u, wx, wy) => (rand(seed, i * 13 + Math.round(wx), 402 + Math.round(wy)) > 0.5 ? STONE.dust : STONE.shade),
    });
    groundDisc(ctx, project, drift, radius * 0.55, {
      step: 2,
      alphaAt: (u) => 0.24 * fade * (1 - u),
      colorAt: () => STONE.light,
    });
    groundRing(ctx, project, drift, { radius: radius * 0.92, color: STONE.dust, alpha: 0.2 * fade * (1 - clamp(age / 0.5)) });
  }
}

/** Grit flung off the floor by the wind: ballistic world chunks, settling to pebbles. */
function drawGrit(ctx, project, wakes, time, seed) {
  for (let i = 0; i < 14; i++) {
    const wake = wakes[i % wakes.length];
    const spawn = wake.t + rand(seed, i, 411) * 0.04;
    const age = time - spawn;
    if (age < 0 || age > 0.85) continue;
    const lateral = rand(seed, i, 412) * TAU;
    const speed = 26 + rand(seed, i, 413) * 58;
    const up = 55 + rand(seed, i, 414) * 95;
    const x = wake.point.x + wake.dir.x * speed * age + Math.cos(lateral) * 8 * age;
    const y = wake.point.y + wake.dir.y * speed * age + Math.sin(lateral) * 8 * age;
    const z = Math.max(0, 1 + up * age - 230 * age * age);
    const q = projectWorld(project, { x, y, z });
    const fade = 1 - smooth(0.55, 0.85, age);
    if (fade <= 0.02) continue;
    const settled = z <= 1;
    style(ctx, settled ? STONE.shade : rand(seed, i, 415) > 0.5 ? STONE.light : STONE.body, fade);
    ctx.fillRect(Math.round(q.x), Math.round(q.y), settled ? 2 : 1, 1);
  }
}

/** Floor dust kicked up at the captured target feet: expanding dust ring + lingering rolling dust. */
function drawHitDust(ctx, project, feet, age, seed) {
  const fade = 1 - smooth(1.15, 1.49, age);
  if (fade > 0.02) {
    const radius = 5 + 13 * ease.outCubic(clamp(age / 0.4));
    groundDisc(ctx, project, feet, radius, {
      step: 2,
      alphaAt: (u) => 0.26 * fade * (1 - u),
      colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 421) > 0.5 ? STONE.dust : STONE.shade),
    });
    groundDisc(ctx, project, feet, radius * 0.55, {
      step: 2,
      alphaAt: (u) => 0.2 * fade * (1 - u),
      colorAt: () => STONE.light,
    });
    if (age < 0.45) {
      const k = age / 0.45;
      groundRing(ctx, project, feet, { radius: 5 + 24 * ease.outCubic(k), color: STONE.dust, alpha: (1 - k) * 0.55, thickness: 2 });
    }
    // sand trickling back down around the feet
    for (let i = 0; i < 6; i++) {
      const life = randRange(seed, i, 422, 0.25, 0.6);
      const t0 = rand(seed, i, 423) * 0.12;
      const a = age - t0;
      if (a <= 0 || a > life) continue;
      const u = a / life;
      const ang = rand(seed, i, 424) * TAU;
      const d = 3 + rand(seed, i, 425) * 7;
      const q = projectWorld(project, { x: feet.x + Math.cos(ang) * d, y: feet.y + Math.sin(ang) * d, z: Math.max(0, 8 - 26 * a) });
      style(ctx, u < 0.5 ? STONE.light : STONE.dust, (1 - u) * 0.8 * fade);
      pixel(ctx, q.x, q.y);
    }
  }
}

/** Comic air impact at the captured chest point: white flash (holds through the hit-stop) + star + ember sparks. */
function drawAirImpact(ctx, project, world, age, ramp, seed, salt, scale = 1) {
  const p = projectWorld(project, world);
  const flash = 1 - smooth(STOP, STOP + 0.1, age);
  if (flash > 0.02) {
    disc(ctx, p.x, p.y, 2 + 4 * flash * scale, WHITE, 0.88 * flash);
    glowPx(ctx, p.x, p.y, 18 + 10 * flash, ramp[5], 0.5 * flash);
    glowPx(ctx, p.x, p.y, 9, WHITE, 0.65 * flash);
  }
  const pop = ease.outBack(clamp(age / 0.05)) * (1 - smooth(0.07, 0.3, age));
  if (pop > 0.03) {
    const spikes = 7;
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * TAU + rand(seed, i, salt) * 0.75;
      const len = (8 + rand(seed, i, salt + 1) * 10) * pop * scale;
      const x1 = p.x + Math.cos(a) * len;
      const y1 = p.y + Math.sin(a) * len;
      beamPx(ctx, p.x + Math.cos(a) * 2, p.y + Math.sin(a) * 2, x1, y1, age < 0.06 ? 4 : 2, age < 0.06 ? WHITE : ramp[5], pop);
      sparkle(ctx, x1, y1, 1, WHITE, ramp[4], pop);
    }
    ellipseRing(ctx, p.x, p.y, 2 + 13 * ease.outCubic(clamp(age / 0.22)), (2 + 13 * ease.outCubic(clamp(age / 0.22))) * 0.82, age < 0.07 ? WHITE : ramp[4], (1 - clamp(age / 0.22)) * 0.7);
  }
  // ember sparks: ballistic world paths from the captured point (closed form, no frame state)
  for (let i = 0; i < 9; i++) {
    const life = randRange(seed, i, salt + 2, 0.14, 0.4);
    if (age > life) continue;
    const dir = rand(seed, i, salt + 3) * TAU;
    const speed = randRange(seed, i, salt + 4, 30, 85);
    const wx = world.x + Math.cos(dir) * speed * age;
    const wy = world.y + Math.sin(dir) * speed * age;
    const wz = world.z + randRange(seed, i, salt + 5, -6, 30) * age - 130 * age * age;
    const q = projectWorld(project, { x: wx, y: wy, z: Math.max(0, wz) });
    const u = age / life;
    style(ctx, u < 0.4 ? WHITE : u < 0.72 ? SPARKS[1] : SPARKS[2], 1 - u * u);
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
  const arc = buildArc(resolveAnchor, facing);
  const cap = arc.cap;
  const wakes = buildWakes(arc);
  const items = [];

  // ---- ground layer: wake dust + the impact floor ------------------------------------------------
  items.push({
    id: "spear-wake-dust",
    layer: "ground",
    groundPoint: { x: arc.center.x, y: arc.center.y },
    capture: "arc center (left hand) ground point",
    draw(ctx, project) {
      drawWake(ctx, project, wakes, time, seed);
    },
  });
  if (time >= HIT) {
    const feet = cap.targetFeet;
    items.push({
      id: "spear-hit-dust",
      layer: "ground",
      groundPoint: { x: feet.x, y: feet.y },
      capture: "target.feet@" + HIT,
      draw(ctx, project) {
        drawHitDust(ctx, project, { x: feet.x, y: feet.y, z: 0 }, time - HIT, seed);
      },
    });
  }

  // ---- world layer: flung grit -------------------------------------------------------------------
  if (time >= WAKE_TIMES[0]) {
    items.push({
      id: "spear-grit",
      layer: "world",
      groundPoint: { x: cap.hit.x, y: cap.hit.y },
      draw(ctx, project) {
        drawGrit(ctx, project, wakes, time, seed);
      },
    });
  }

  // ---- world layer: the low sweep crescent -------------------------------------------------------
  const fade = 1 - smooth(SLASH_LIFE, SLASH_LIFE + FADE, motionTime(time));
  if (fade > 0.02) {
    const head = headProgress(time);
    const tail = tailProgress(time);
    if (head > tail + 0.006) {
      const hot = time >= HIT && time < HIT + STOP ? 1 : 0;
      items.push({
        id: "spear-arc",
        layer: "world",
        groundPoint: { x: cap.hit.x, y: cap.hit.y },
        arc: { center: { ...arc.center }, R: arc.R, theta0: arc.theta0, theta1: arc.theta1 },
        capture: "caster.hand@" + HIT + " / target.hit@" + HIT,
        draw(ctx, project) {
          drawRibbon(ctx, project, arc, tail, head, { ramp: RAMP, w: 7, alpha: fade, hot });
          // inner echo, a thinner band a hair behind the head
          const echoTail = Math.max(tail, head - 0.05);
          if (head > echoTail + 0.006) {
            drawRibbon(ctx, project, arc, echoTail, head, { ramp: RAMP, w: 2.4, alpha: fade * 0.55, hot });
          }
        },
      });
    }
  }

  // ---- world layer: the captured chest impact (attached to the target sprite) --------------------
  const q = time - HIT;
  if (q >= 0 && q < 0.44) {
    items.push({
      id: "spear-impact",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
      capture: "target.hit@" + HIT,
      draw(ctx, project) {
        drawAirImpact(ctx, project, cap.hit, q, RAMP, seed, 200, 1);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx spear-sweep, MIT) for the horizontal reference canvas. */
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
    hit: HIT,
    hitStop: STOP,
    sweep: SWEEP,
    hold: HOLD,
    trail: TRAIL,
    slashLife: SLASH_LIFE,
    duration: DURATION,
    shinZ: SHIN_Z,
    targetGap: GAP,
    knockback: KNOCKBACK,
    wakeTimes: WAKE_TIMES,
    wakeLife: WAKE_LIFE,
  }),
  targetMoveAt,
  capture,
  buildArc,
  arcPoint,
  headProgress,
  tailProgress,
  motionTime,
  buildWakes,
  hitProgress,
  /** Full arc telemetry: fixed captures, centre, radius, the hit angle and the ground-plane heights. */
  arcGeometry(resolveAnchor, facing = EAST) {
    const arc = buildArc(resolveAnchor, facing);
    const pass = arcPoint(arc, arc.pHit);
    const start = arcPoint(arc, 0);
    const end = arcPoint(arc, 1);
    const samples = [];
    for (let i = 0; i <= 32; i += 1) samples.push(arcPoint(arc, i / 32));
    return {
      arc,
      center: { ...arc.center },
      hand: { ...arc.cap.hand },
      hit: { ...arc.cap.hit },
      targetFeet: { ...arc.cap.targetFeet },
      radius: arc.R,
      thetaHit: arc.thetaHit,
      pHit: arc.pHit,
      passPoint: pass,
      start,
      end,
      minZ: Math.min(...samples.map((point) => point.z)),
      maxZ: Math.max(...samples.map((point) => point.z)),
      centerXY: { x: arc.center.x, y: arc.center.y },
      handXY: { x: arc.cap.hand.x, y: arc.cap.hand.y },
      hitGround: { x: arc.cap.hit.x, y: arc.cap.hit.y, z: 0 },
      passError: Math.hypot(pass.x - arc.cap.hit.x, pass.y - arc.cap.hit.y),
      behindStart: (start.x - arc.cap.casterFeet.x) * arc.facing.x + (start.y - arc.cap.casterFeet.y) * arc.facing.y,
      frontEnd: (end.x - arc.cap.casterFeet.x) * arc.facing.x + (end.y - arc.cap.casterFeet.y) * arc.facing.y,
    };
  },
  /** The fixed wake captures (world points the edge passed at each upstream dust beat). */
  wakePoints(resolveAnchor, facing = EAST) {
    const arc = buildArc(resolveAnchor, facing);
    return buildWakes(arc).map((wake) => ({ t: wake.t, point: { ...wake.point }, dir: { ...wake.dir } }));
  },
  /** Foot positions over time along a facing (for knock-back / staging assertions). */
  positions(t, facing = EAST) {
    return { caster: { ...START, z: 0 }, target: targetMoveAt(t, { facing }) };
  },
  /** Spark / wake element counts (deterministic, closed form). */
  wakeCount: WAKE_TIMES.length,
});