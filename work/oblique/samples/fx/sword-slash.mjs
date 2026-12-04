// Sample -pixelfx melee/sword-slash (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/melee/sword-slash.js` (136x104 stage, 0.75s one-shot, 30 fps). Beats kept:
// the blade is wound back past the head at 0s, whips a tilted crescent out in two frames (sweep 0.06s) and lands
// the cut at 0.06s; the world stops for the upstream 0.14s hit-stop while the edge/hilt geometry freezes; the
// blade cools from white through sky blue to deep blue as the tail trails off; the tip glints and throws sparks;
// the echo inside the main ribbon rides a beat behind. Identity palette is the upstream blue ramp + golden sparks.
//
// Oblique rebuild (fixed camera, world coordinates, facing relative):
//   * the target is staged TARGET_GAP=28 world units in front of the caster along the selected ground facing
//     (`scene.target.moveAt(t, { facing })`) and is knocked 5 world units further along that facing by the cut.
//   * the crescent is a circle in the vertical world plane spanned by the caster->hit direction and world up:
//     centre = the *fixed-time capture* `resolveAnchor("caster", "hand", 0.06s)`, radius = |hit - hand|, and the
//     arc ends exactly on the *fixed-time capture* `resolveAnchor("target", "hit", 0.06s)`. The whole cut rotates
//     with the eight-direction selector instead of being a screen ellipse.
//   * the ribbon is projected point-by-point and thickened along the screen normal (drawCrescent), so it reads as
//     a real world-space swing from the fixed camera; its inner echo is a second, thinner pass.
//   * the hit is anchored at the captured target chest point for the whole sample: the white flash, comic star,
//     sparks, embers and the persistent dotted cooling trace never chase the target afterwards, so jumping to any
//     frame (or moving the target later) reproduces the same frozen geometry.
//   * the swing starts near the vertical top of the circle (back = 1.70 rad) so a down cut still reads as
//     "start high on screen -> end lower on screen" from all eight facings once projected.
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
import * as original from "../vendor/pixelfx/src/fx/melee/sword-slash.js";

export const id = "sword-slash";
export const name = "拔刀斩·新月";
export const referenceEffectId = "pixelfx:melee/sword-slash";
export const duration = 0.75; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 2; // upstream options.seed
export const description =
  "收刀蓄势 → 0.06s 单道倾斜新月两帧甩出、白热边缘命中（0.14s 命中停顿）→ 蓝白→深蓝冷却、尖端闪光与火花、地面焦痕与点状残痕到 0.75s。";

export const keyframes = Object.freeze([
  { t: 0, label: "收刀蓄势" },
  { t: 0.03, label: "新月甩出（第一帧）" },
  { t: 0.06, label: "命中·白热停顿" },
  { t: 0.2, label: "命中停顿结束" },
  { t: 0.32, label: "冷却拖尾" },
  { t: 0.55, label: "深蓝残痕" },
  { t: 0.72, label: "收尾" },
]);

// ---- upstream-derived timeline (s) --------------------------------------------------------------
const SWING_T0 = 0; // the cut starts immediately (upstream slash t0 = 0)
const HIT = 0.06; // upstream hits[0].t
const SWEEP = 0.06; // upstream A.sweep (two 30 fps frames)
const HIT_STOP = 0.14; // upstream hits[0].stop
const HOLD = 0.06; // upstream A.hold
const TRAIL = 0.24; // upstream A.trail
const DURATION = 0.75;

// ---- melee staging (world units, facing relative) ------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster feet at any time (caster holds ground)
const TARGET_GAP = 28; // target stands this far ahead of the caster along the selected facing
const KNOCKBACK = 5; // the cut shoves the target this far along that facing
const KNOCK_TIME = 0.07; // shove ramp (upstream push is a spring impulse, rebuilt as a short eased slide)
const EAST = Object.freeze({ x: 1, y: 0 });

// The swing circle: `back` 1.70 rad is very close to the top of the circle, which keeps the "down cut" screen
// read (start high -> end low) positive for every facing after the oblique projection. front = 0 puts the
// leading edge/tip exactly on the captured target chest point at the hit beat.
const ARC = Object.freeze({ dir: -1, back: 1.7, front: 0 });

// ---- palettes (upstream options.palette / options.sparks) ----------------------------------------
const RAMP = fitPalette(["#212f6b", "#2c58aa", "#3a8bd8", "#62c8f4", "#b8c9e8", "#e8f1ff", "#ffffff"], 8);
const SPARKS = Object.freeze(["#fff3a6", "#ffe26b", "#ff8a2a", "#f2561d"]);
const SOOT = fitPalette(["#0b0a10", "#16131c", "#241f2d", "#38323f"], 4);
const WHITE = "#ffffff";
const INK = "#1a1422";

/** Read the ground facing from the host context `{ facing }` (also tolerates a bare unit vector). */
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalizeFacing(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalizeFacing(context);
  }
  return EAST;
}

/** Caster body position: the fighter plants and swings in place (readable melee staging, no advance). */
export function moveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  return { x: START.x, y: START.y, z: 0 };
}

/** Target: staged TARGET_GAP ahead of the caster start, then shoved KNOCKBACK along the same facing. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  const shoved = KNOCKBACK * smooth(HIT, HIT + KNOCK_TIME, time);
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
      // the target faces the caster, so its hand is offset back along the scene facing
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
 * Every fixed-time sample this sample commits to. The blast radius of the whole effect is decided here:
 * the hand at the cut beat, the target chest at the cut beat, the target feet (ground contact) and the caster
 * hand at t=0 (windup), all captured once so scrubbing/moving the body later cannot shift them.
 */
export function capture(resolveAnchor, facing = EAST) {
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, facing);
  const hit = at("target", "hit", HIT);
  return Object.freeze({
    hand: Object.freeze(at("caster", "hand", HIT)),
    hit: Object.freeze({ ...hit }),
    hitGround: Object.freeze({ x: hit.x, y: hit.y, z: 0 }),
    casterFeet: Object.freeze(at("caster", "feet", HIT)),
    targetFeet: Object.freeze(at("target", "feet", HIT)),
    windupHand: Object.freeze(at("caster", "hand", 0)),
  });
}

// ---- world-space swing arc ----------------------------------------------------------------------
/**
 * A swing is a circle in the vertical plane spanned by the ground direction `u` (caster hand -> strike point)
 * and world up. angle 0 = forward along u, +pi/2 = straight up, -pi/2 = down. The circle is centred exactly on
 * the captured hand and sized so the captured strike point lies on it (`hitTheta`); `dir` -1 sweeps down through
 * the strike, +1 sweeps up through it.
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
  const back = opts.back ?? 1.7;
  const front = opts.front ?? 0;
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

/** The built swing (arc + timing) for a capture. */
export function buildSwing(cap, facing) {
  return Object.freeze({
    id: "slash",
    arc: buildSwingArc(cap.hand, cap.hit, facing, ARC),
    t0: SWING_T0,
    sweep: SWEEP,
    hitT: HIT,
    stop: HIT_STOP,
    hold: HOLD,
    trail: TRAIL,
    w: 4.4,
  });
}

// ---- hit-stop aware phase -----------------------------------------------------------------------
/**
 * Head (leading edge) progress: eased 0..1 to the strike on the hit beat, then held. Motion time is shifted by
 * the upstream hit-stop, so the whole tail clock starts only after the frozen window.
 */
export function motionTime(t) {
  if (t <= HIT) return t;
  if (t <= HIT + HIT_STOP) return HIT;
  return t - HIT_STOP;
}
export function headProgress(t) {
  return ease.outCubic(seg(motionTime(t), SWING_T0, SWING_T0 + SWEEP));
}
export function tailProgress(t) {
  return smooth(HIT + HIT_STOP, HIT + HIT_STOP + TRAIL, t);
}
export function strokePhase(t) {
  if (t < SWING_T0) return null;
  const head = headProgress(t);
  const tail = tailProgress(t);
  const cool = clamp((t - HIT) / (0.36 + TRAIL));
  const life = HIT + HIT_STOP + TRAIL + 0.06;
  const fade = 1 - smooth(life - 0.06, life, t);
  const hot = t >= HIT && t < HIT + 0.05 ? 1 : 0;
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
  const steps = Math.max(14, Math.ceil((arcSpan * arc.R) / 1.1));
  // 0 = white-hot leading band, 1 = the deep-blue cooled tail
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
  // bright leading edge + tip glint (the tip is the captured strike point)
  const headP = projectWorld(project, arcPoint(arc, angleAt(arc, p1)));
  if (hot > 0.1) {
    disc(ctx, headP.x, headP.y, 2, WHITE, opts.alpha * 0.9);
    glowPx(ctx, headP.x, headP.y, 10, R[6], 0.5 * opts.alpha);
  } else {
    sparkle(ctx, headP.x, headP.y, 2, R[5], R[3], 0.55 * opts.alpha);
    glowPx(ctx, headP.x, headP.y, 6, R[4], 0.25 * opts.alpha);
  }
}

/** Dotted trace of where the edge already went (upstream dotted slash trace), cooling to deep blue with age. */
function drawDottedTrace(ctx, project, arc, p0, p1, alpha, seed, age = 0) {
  if (alpha <= 0.02) return;
  const heat = 1 - clamp(age / 0.5);
  const steps = 26;
  for (let i = 0; i <= steps; i++) {
    const p = p0 + (p1 - p0) * (i / steps);
    const q = projectWorld(project, arcPoint(arc, angleAt(arc, p)));
    const k = i / steps;
    const color = heat > 0.62 ? (k < 0.5 ? RAMP[6] : RAMP[5]) : heat > 0.3 ? (k < 0.5 ? RAMP[5] : RAMP[3]) : k < 0.5 ? RAMP[3] : RAMP[1];
    style(ctx, color, alpha * (0.32 + 0.48 * Math.pow(k, 0.6)));
    pixel(ctx, q.x, q.y);
    if (rand(seed, i, 41) > 0.75) pixel(ctx, q.x + 1, q.y);
  }
}

/** Cooled, point-like residue of the cut: sparse deep-blue dots the edge left in the air (only after it cools). */
function drawCoolingResidue(ctx, project, arc, t, seed) {
  const age = t - HIT;
  if (age < 0.16) return;
  const fade = 0.55 * (1 - smooth(0.3, DURATION - HIT, age));
  if (fade <= 0.02) return;
  for (let i = 0; i < 18; i++) {
    const p = rand(seed, i, 51) * 0.72;
    const q = projectWorld(project, arcPoint(arc, angleAt(arc, p)));
    const twinkle = 0.55 + 0.45 * Math.sin(t * 9 + i * 1.7);
    style(ctx, i % 3 === 0 ? RAMP[3] : RAMP[1], fade * twinkle);
    pixel(ctx, q.x, q.y);
  }
}

/** White-hot comic star + sparks at the captured chest point (upstream impact sparks/shavings). */
function drawImpact(ctx, project, world, age, seed) {
  const p = projectWorld(project, world);
  const hot = 1 - smooth(0, 0.1, age);
  if (hot > 0.02) {
    disc(ctx, p.x, p.y, 2 + 4 * hot, WHITE, 0.9 * hot);
    glowPx(ctx, p.x, p.y, 18 + 8 * hot, RAMP[5], 0.55 * hot);
    glowPx(ctx, p.x, p.y, 8, WHITE, 0.7 * hot);
  }
  // the cut itself: a short white streak through the chest along the blade's final travel direction
  if (age < 0.14) {
    const k = 1 - age / 0.14;
    beamPx(ctx, p.x - 11, p.y - 8, p.x + 11, p.y + 8, 2, age < 0.05 ? WHITE : RAMP[4], 0.85 * k);
    beamPx(ctx, p.x - 9, p.y + 7, p.x + 9, p.y - 7, 1, RAMP[5], 0.5 * k);
  }
  // sparks: ballistic closed-form particles thrown off the edge (upstream 10 sparks at ~150-400 px/s)
  for (let i = 0; i < 12; i++) {
    const life = randRange(seed, i, 61, 0.12, 0.34);
    if (age > life) continue;
    const a = rand(seed, i, 62) * Math.PI * 2;
    const speed = randRange(seed, i, 63, 34, 96);
    const wx = world.x + Math.cos(a) * speed * age * 0.14;
    const wy = world.y + Math.sin(a) * speed * age * 0.14;
    const wz = world.z + randRange(seed, i, 64, -10, 34) * age - 150 * age * age;
    const q = projectWorld(project, { x: wx, y: wy, z: Math.max(0, wz) });
    const u = age / life;
    style(ctx, u < 0.4 ? WHITE : u < 0.7 ? SPARKS[1] : u < 0.88 ? SPARKS[2] : SPARKS[3], 1 - u * u);
    pixel(ctx, q.x, q.y);
  }
  // shavings flung off the arc (upstream 16 motes)
  for (let i = 0; i < 8; i++) {
    const life = randRange(seed, i, 65, 0.2, 0.5);
    if (age > life) continue;
    const a = rand(seed, i, 66) * Math.PI * 2;
    const speed = randRange(seed, i, 67, 12, 34);
    const q = projectWorld(project, {
      x: world.x + Math.cos(a) * speed * age,
      y: world.y + Math.sin(a) * speed * age,
      z: Math.max(0, world.z + (randRange(seed, i, 68, -6, 18) - 60 * age) * age),
    });
    const u = age / life;
    style(ctx, i % 2 ? RAMP[4] : RAMP[2], (1 - u) * 0.8);
    pixel(ctx, q.x, q.y);
  }
}

/** Ground scorch under the captured impact point: a dash cut into the floor, kept to the end of the sample. */
function drawScorch(ctx, project, ground, t, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const fade = 0.55 * (1 - smooth(0.4, 1.6, age));
  const spread = 5 + 4 * ease.outCubic(clamp(age / 0.3));
  groundDisc(ctx, project, ground, spread, {
    step: 1,
    alphaAt: (u) => (0.34 * (1 - u) + 0.08) * fade,
    colorAt: () => SOOT[2],
  });
  // the cut line on the floor: along the blade's ground direction, rotated with the facing
  const dir = facingFrom({ x: ground.dirX, y: ground.dirY });
  const lx = dir.x * 9;
  const ly = dir.y * 9;
  const a = projectWorld(project, { x: ground.x - lx, y: ground.y - ly, z: 0 });
  const b = projectWorld(project, { x: ground.x + lx, y: ground.y + ly, z: 0 });
  linePx(ctx, a.x, a.y, b.x, b.y, fade > 0.3 ? RAMP[3] : RAMP[1], 0.8);
  for (let i = 0; i < 4; i++) {
    const q = projectWorld(project, {
      x: ground.x + (rand(seed, i, 71) - 0.5) * 10,
      y: ground.y + (rand(seed, i, 72) - 0.5) * 8,
      z: 0,
    });
    style(ctx, SOOT[3], 0.5 * fade);
    pixel(ctx, q.x, q.y);
  }
}

/** Rolling dust at the target's fixed ground contact. */
function drawGroundDust(ctx, project, point, age, seed) {
  for (const [t0, salt] of [
    [0, 0],
    [0.06, 7],
  ]) {
    const a = age - t0;
    if (a < 0 || a > 0.5) continue;
    const k = 1 - a / 0.5;
    groundDisc(ctx, project, point, 5 + 9 * ease.outCubic(clamp(a / 0.35)), {
      step: 2,
      alphaAt: (u) => clamp(0.26 * k * (1 - u)),
      colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 81 + salt) > 0.55 ? SOOT[3] : SOOT[2]),
    });
  }
}

/** Embers drifting off the cut until the sample ends (keeps the tail alive). */
function drawEmbers(ctx, project, world, t, seed) {
  const age = t - HIT;
  if (age < 0) return;
  for (let i = 0; i < 6; i++) {
    const t0 = HIT + 0.12 + rand(seed, i, 91) * 0.24;
    const a = t - t0;
    const life = randRange(seed, i, 92, 0.18, 0.4);
    if (a <= 0 || a > life) continue;
    const u = a / life;
    const q = projectWorld(project, {
      x: world.x + (rand(seed, i, 93) - 0.5) * 14 + a * 5,
      y: world.y + (rand(seed, i, 94) - 0.5) * 8,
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
  const swing = buildSwing(cap, facing);
  const arc = swing.arc;
  const phase = strokePhase(time);
  const items = [];

  // ---- ground layer: scorch under the captured chest point + dust at the captured feet ----
  const scorchGround = {
    x: cap.hitGround.x,
    y: cap.hitGround.y,
    dirX: facing.x,
    dirY: facing.y,
  };
  if (time >= HIT) {
    items.push({
      id: "sword-slash-scorch",
      layer: "ground",
      groundPoint: { x: scorchGround.x, y: scorchGround.y },
      capture: "target.hit@" + HIT,
      draw(ctx, project) {
        drawScorch(ctx, project, scorchGround, time, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + 0.52) {
    const dustAt = { x: cap.targetFeet.x, y: cap.targetFeet.y, z: 0 };
    items.push({
      id: "sword-slash-dust",
      layer: "ground",
      groundPoint: { x: dustAt.x, y: dustAt.y },
      draw(ctx, project) {
        drawGroundDust(ctx, project, dustAt, time - HIT, seed);
      },
    });
  }

  // ---- world layer: windup glint (follows the current hand until the cut leaves) ----
  if (time < HIT) {
    const hand = queryAnchor(resolveAnchor, "caster", "hand", time, facing);
    items.push({
      id: "sword-slash-charge",
      layer: "world",
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        const p = projectWorld(project, hand);
        const k = ease.outCubic(clamp(time / HIT));
        glowPx(ctx, p.x, p.y, 5 + 6 * k, RAMP[4], 0.25 + 0.45 * k);
        sparkle(ctx, p.x, p.y, 1 + (k > 0.6 ? 1 : 0), RAMP[6], RAMP[3], 0.5 + 0.5 * k);
      },
    });
  }

  // ---- world layer: the crescent (+ inner echo) ----
  if (phase && phase.span > 0.012 && phase.fade > 0.02) {
    items.push({
      id: "sword-slash-arc",
      layer: "world",
      groundPoint: { x: cap.hit.x, y: cap.hit.y },
      arc: { center: arc.center, R: arc.R, hitTheta: arc.hitTheta, theta0: arc.theta0, theta1: arc.theta1 },
      draw(ctx, project) {
        drawCrescent(ctx, project, arc, phase.tail, phase.head, {
          ramp: RAMP,
          w: swing.w,
          alpha: phase.fade,
          hot: phase.hot,
          cool: phase.cool,
          seed: seed + 17,
        });
        // upstream echo: a thinner second smear just inside the main one, one beat behind
        const echoTail = Math.max(0, phase.tail - 0.04);
        const echoHead = Math.max(echoTail, phase.head - 0.05);
        drawCrescent(ctx, project, arc, echoTail, echoHead, {
          ramp: RAMP,
          w: 1.6,
          alpha: phase.fade * 0.55,
          hot: phase.hot,
          cool: clamp(phase.cool + 0.15),
          seed: seed + 29,
        });
      },
    });
  }

  // ---- world layer: impact on the target chest (attached to the target, in front) ----
  const impactAge = time - HIT;
  if (impactAge >= 0 && impactAge < 0.42) {
    items.push({
      id: "sword-slash-impact",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
      capture: "target.hit@" + HIT,
      draw(ctx, project) {
        drawImpact(ctx, project, cap.hit, impactAge, seed);
      },
    });
  }

  // ---- world layer: persistent cooling trace + rising embers until the sample ends ----
  if (time >= HIT) {
    const traceFade = 0.85 * (1 - smooth(0.4, 0.7, time));
    items.push({
      id: "sword-slash-trace",
      layer: "world",
      groundPoint: { x: cap.hit.x, y: cap.hit.y },
      draw(ctx, project) {
        drawDottedTrace(ctx, project, arc, 0, 1, Math.max(traceFade, 0.12), seed, time - HIT);
        drawCoolingResidue(ctx, project, arc, time, seed);
        drawEmbers(ctx, project, cap.hit, time, seed);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx sword-slash, MIT) for the horizontal reference canvas. */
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
    swingStart: SWING_T0,
    hit: HIT,
    sweep: SWEEP,
    hitStop: HIT_STOP,
    hold: HOLD,
    trail: TRAIL,
    duration: DURATION,
    targetGap: TARGET_GAP,
    knockback: KNOCKBACK,
    knockTime: KNOCK_TIME,
    arc: ARC,
  }),
  moveAt,
  targetMoveAt,
  capture,
  buildSwing,
  buildSwingArc,
  arcPoint,
  angleAt,
  motionTime,
  headProgress,
  tailProgress,
  strokePhase,
  palettes: Object.freeze({ slash: Object.freeze([...RAMP]), sparks: SPARKS, soot: Object.freeze([...SOOT]) }),
  /** Ground contact / chest point captured for the cut. */
  hitBeats(resolveAnchor, facing = EAST) {
    const cap = capture(resolveAnchor, facing);
    return [{ id: "slash", t: HIT, sourceActor: "target", sourceHook: "hit", point: cap.hit }];
  },
  /** Arc start/end world + projected geometry (used to prove the down-cut screen direction). */
  arcGeometry(resolveAnchor, facing = EAST, project = null) {
    const cap = capture(resolveAnchor, facing);
    const arc = buildSwingArc(cap.hand, cap.hit, facing, ARC);
    const start = arcPoint(arc, arc.theta0);
    const end = arcPoint(arc, arc.theta1);
    const out = { arc, start, end, hit: cap.hit, hand: cap.hand, radius: arc.R, span: Math.abs(arc.theta1 - arc.theta0) };
    if (typeof project === "function") {
      out.startScreen = project(start);
      out.endScreen = project(end);
      out.deltaY = out.startScreen.y - out.endScreen.y;
      // projected polyline length between the two endpoints (proves the ribbon has real screen length)
      let length = 0;
      let prev = null;
      for (let i = 0; i <= 32; i++) {
        const q = project(arcPoint(arc, arc.theta0 + ((arc.theta1 - arc.theta0) * i) / 32));
        if (prev) length += Math.hypot(q.x - prev.x, q.y - prev.y);
        prev = q;
      }
      out.screenLength = length;
    }
    return out;
  },
  /** Caster/target feet paths along `facing` (world) -the real staging of the sample. */
  positions(t, facing = EAST) {
    return { caster: moveAt(t, { facing }), target: targetMoveAt(t, { facing }) };
  },
  /** How far the target has been shoved at time t (world units along facing). */
  knockbackAt(t) {
    return KNOCKBACK * smooth(HIT, HIT + KNOCK_TIME, t);
  },
});