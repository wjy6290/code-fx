// Sample — pixelfx moves/dash-strike (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/moves/dash-strike.js`. Beats preserved exactly: a crouch, a dash across the
// floor, a sword cut at 0.16 s (melee/sword-slash child) and a critical hit at 0.22 s (impacts/crit-hit child at
// chest height), then a hop back to the start between 1.40 s and 1.74 s; one-shot, 2.3 s total (upstream duration
// kept unchanged).
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * the dash is real scene motion (`scene.caster.moveAt`): the caster advances 40 world units along the selected
//     ground facing during [0, 0.16] — exactly the staging distance the cut needs — then holds, then hops back to
//     the start between 1.40 s and 1.74 s with a world-z arc. The host draws the character at those anchors, so the
//     dash rotates with the eight-direction selector and reads as a real world move (screen depth compresses the
//     north/south projection, which is expected).
//   * the target is staged 26 world units in front of the dash landing point (`scene.target.moveAt`) and is shoved
//     12 world units further along that same facing at the 0.22 s crit; the shove is facing-relative, not absolute.
//   * the slash is a world-space crescent in the vertical plane through the captured cut hand and the captured
//     target chest point (0.16 s); the crit star is anchored on `resolveAnchor("target","hit",0.22)`. Both hand and
//     chest are queried once at those fixed times and frozen, so scrubbing to a later frame (or moving the caster
//     after the strike) never bends the already-committed geometry.
//   * three after-images are captured at fixed dash times (feet anchors) and left behind in the world; the dash
//     scuffs, the cut scar on the floor, the crit shock ring and the knock-back dust all stay at their captured
//     world points for the whole tail.
//
// Determinism: pure frame function of (t, seed, facing, resolveAnchor); no module state, hash random only.

import { TAU, clamp, ease, fitPalette, mixHex, normalizeFacing, rand, randRange, rightOf, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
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
import * as original from "../vendor/pixelfx/src/fx/moves/dash-strike.js";

export const id = "dash-strike";
export const name = "冲刺斩";
export const referenceEffectId = "pixelfx:moves/dash-strike";
export const duration = 2.3; // upstream meta.duration, kept unchanged
export const loop = false;
export const defaultSeed = 1;
export const description =
  "蓄力后沿朝向冲刺约 40 世界单位，0.16s 挥出斜斩弧、0.22s 暴击星爆命中受击点，目标沿朝向被击退 12 单位，1.40~1.74s 跳回起点；残影/冲刺尘/斩痕都按固定时刻捕获并冻结。原版 2.3s 时长保留。";

export const keyframes = Object.freeze([
  { t: 0, label: "起手·压低蓄力" },
  { t: 0.16, label: "突进斩（冲刺落点）" },
  { t: 0.22, label: "暴击命中" },
  { t: 0.7, label: "命中余波" },
  { t: 1.4, label: "起跳回撤" },
  { t: 1.74, label: "落回起点" },
  { t: 2.1, label: "收势" },
]);

// ---- timeline (upstream cues, s) ----------------------------------------------------------------
const CUT = 0.16; // slash child cue
const HIT = CUT + 0.06; // 0.22 crit child cue
const HOP_START = 1.4;
const HOP_END = 1.74;
const DURATION = 2.3;

// ---- facing-relative staging (world units) ------------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot at t = 0
const DASH = 40; // world units of forward dash (readable on the 320-px oblique stage)
const TARGET_GAP = 26; // target stands this far in front of the dash landing point
const KNOCKBACK = 12; // crit shove along the selected facing
const HOP_Z = 26; // world-z apex of the hop back
const GHOST_TIMES = Object.freeze([0.035, 0.085, 0.13]); // fixed after-image captures
const SCUFF_TIMES = Object.freeze([0.04, 0.1]); // fixed dash scuff captures
const EAST = Object.freeze({ x: 1, y: 0 });

// ---- palettes -----------------------------------------------------------------------------------
const RAMP_SLASH = fitPalette(["#212f6b", "#2c58aa", "#3a8bd8", "#62c8f4", "#b8c9e8", "#e8f1ff", "#ffffff"], 8);
const RAMP_CRIT = fitPalette(["#2a0510", "#5c0a1c", "#a3142a", "#e0302c", "#ff7a2a", "#ffc23d", "#fff09a", "#ffffff"], 8);
const SOOT = fitPalette(["#0b0a10", "#16131c", "#241f2d", "#38323f"], 4);
const DUST = mixHex("#8a8496", "#e6e1ee", 0.32);
const DUST_LIT = mixHex(DUST, "#ffffff", 0.32);
const GHOST_DARK = "#26324d";
const GHOST_LIT = "#5d86c4";
const WHITE = "#ffffff";

/** Read the ground facing from the host context `{ facing }` (also tolerates a bare unit vector). */
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalizeFacing(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalizeFacing(context);
  }
  return EAST;
}

// ---- scene motion -------------------------------------------------------------------------------

/** Eased dash progress: exactly 0 at t=0 and exactly 1 at the 0.16 s cut. */
export function dashProgress(t) {
  return ease.outCubic(seg(Number.isFinite(t) ? t : 0, 0, CUT));
}

/** Caster foot path: dash 40 units along `facing`, hold, hop back to the start (world-z arc), then rest. */
export function moveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = facingFrom(context);
  const landed = { x: START.x + f.x * DASH, y: START.y + f.y * DASH };
  if (time <= HOP_START) {
    const p = dashProgress(time);
    return { x: START.x + f.x * DASH * p, y: START.y + f.y * DASH * p, z: 0 };
  }
  if (time >= HOP_END) return { x: START.x, y: START.y, z: 0 };
  const u = seg(time, HOP_START, HOP_END);
  // a quick hop back: horizontal eased retreat + a sine z arc that starts and ends on the floor
  const back = ease.inOutCubic(u);
  return { x: landed.x + (START.x - landed.x) * back, y: landed.y + (START.y - landed.y) * back, z: HOP_Z * Math.sin(Math.PI * u) };
}

/** Target staging + crit shove along `facing` (plus a short knock-up so the hit reads). */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = facingFrom(context);
  const shoved = KNOCKBACK * smooth(HIT, HIT + 0.2, time);
  const u = seg(time, HIT, HIT + 0.34);
  const lift = u > 0 && u < 1 ? 5 * Math.sin(Math.PI * u) : 0;
  const reach = DASH + TARGET_GAP + shoved;
  return { x: START.x + f.x * reach, y: START.y + f.y * reach, z: lift };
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
    if (hook === "hand") return { x: feet.x - f.x * 5.6 + right.x * 2.4, y: feet.y - f.y * 5.6 + right.y * 2.4, z: feet.z + 16.2 };
    return { x: feet.x - f.x * 1.2, y: feet.y - f.y * 1.2, z: feet.z + 13.2 };
  }
  const feet = moveAt(time, { facing: f });
  if (hook === "feet") return { ...feet };
  if (hook === "hand") return { x: feet.x + f.x * 5.7 + right.x * 2.4, y: feet.y + f.y * 5.7 + right.y * 2.4, z: feet.z + 16.9 };
  return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: feet.z + 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) => anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

/** Everything the dash commits to at fixed times: start, landing, cut hand/target chest, crit chest, hop landing. */
export function castAnchors(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing ?? EAST);
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, f);
  return Object.freeze({
    start: Object.freeze({ ...at("caster", "feet", 0) }),
    dashFeet: Object.freeze({ ...at("caster", "feet", CUT) }),
    handCut: Object.freeze({ ...at("caster", "hand", CUT) }),
    hitCut: Object.freeze({ ...at("target", "hit", CUT) }),
    critHit: Object.freeze({ ...at("target", "hit", HIT) }),
    critFeet: Object.freeze({ ...at("target", "feet", HIT) }),
    hopFeet: Object.freeze({ ...at("caster", "feet", HOP_END) }),
  });
}

/** The three after-image feet captured at fixed dash times (frozen for the rest of the effect). */
export function afterimages(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing ?? EAST);
  return GHOST_TIMES.map((time) => ({ t: time, feet: { ...queryAnchor(resolveAnchor, "caster", "feet", time, f) } }));
}

/** Fixed-time dash scuff points (the dust the boots kick off while crossing the floor). */
export function scuffPoints(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing ?? EAST);
  return SCUFF_TIMES.map((time) => ({ t: time, point: { ...queryAnchor(resolveAnchor, "caster", "feet", time, f) } }));
}

/**
 * Side-view staging parity helper: the caster's dash ends exactly on the captured landing anchor and the target
 * stands `TARGET_GAP` world units beyond it along the facing ray.
 */
export function dashGeometry(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing ?? EAST);
  const cap = castAnchors(resolveAnchor, f);
  const dx = cap.dashFeet.x - START.x;
  const dy = cap.dashFeet.y - START.y;
  const near = { x: cap.critFeet.x - cap.dashFeet.x, y: cap.critFeet.y - cap.dashFeet.y };
  const len = Math.hypot(near.x, near.y) || 1;
  return Object.freeze({
    landing: cap.dashFeet,
    start: cap.start,
    dashDistance: Math.hypot(dx, dy),
    targetGap: len,
    targetAheadCos: (near.x * f.x + near.y * f.y) / len,
  });
}

// ---- world-space slash arc (facing-relative vertical plane) -------------------------------------
function buildSwingArc(hand, strike, facing) {
  const f = normalizeFacing(facing ?? EAST);
  const dx = strike.x - hand.x;
  const dy = strike.y - hand.y;
  const dz = (strike.z ?? 0) - (hand.z ?? 0);
  const flat = Math.hypot(dx, dy);
  const u = flat > 1e-6 ? { x: dx / flat, y: dy / flat } : { x: f.x, y: f.y };
  const R = Math.max(6, Math.hypot(dx, dy, dz));
  const hitTheta = Math.atan2(dz, flat);
  const back = 2.1;
  const front = 0.65;
  return Object.freeze({
    center: { x: hand.x, y: hand.y, z: hand.z ?? 0 },
    u,
    R,
    hitTheta,
    theta0: hitTheta + back,
    theta1: hitTheta - front,
    back,
    front,
    dir: -1,
  });
}
function arcPoint(arc, theta) {
  const c = Math.cos(theta);
  return {
    x: arc.center.x + arc.u.x * arc.R * c,
    y: arc.center.y + arc.u.y * arc.R * c,
    z: Math.max(0, (arc.center.z ?? 0) + arc.R * Math.sin(theta)),
  };
}
const angleAt = (arc, progress) => arc.theta0 + (arc.theta1 - arc.theta0) * clamp(progress);

/** The committed cut arc (test hook): centred on the captured hand, passing through the captured chest point. */
export function slashArc(resolveAnchor, facing = EAST) {
  const cap = castAnchors(resolveAnchor, facing);
  return buildSwingArc(cap.handCut, cap.hitCut, facing);
}

// ---- drawing helpers ----------------------------------------------------------------------------

function drawCrescent(ctx, project, arc, p0, p1, opts) {
  const span = p1 - p0;
  if (span < 0.012 || opts.alpha <= 0.02) return;
  const R = opts.ramp;
  const hot = opts.hot ?? 0;
  const center = projectWorld(project, arc.center);
  const arcSpan = Math.abs(angleAt(arc, p1) - angleAt(arc, p0));
  const steps = Math.max(14, Math.ceil((arcSpan * arc.R) / 1.2));
  const body = hot > 0.1 ? R[6] : R[3];
  const rim = hot > 0.1 ? R[7] : R[5];
  const dark = hot > 0.1 ? R[4] : R[1];
  let prev = null;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const q = projectWorld(project, arcPoint(arc, angleAt(arc, p0 + span * u)));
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
      if (i % 6 === 2 && hw > 2) glowPx(ctx, q.x + nx * (hw + 1), q.y + ny * (hw + 1), 4 + opts.w * 0.4, hot > 0.1 ? R[6] : R[4], 0.2 * opts.alpha);
    }
    prev = q;
  }
  const headP = projectWorld(project, arcPoint(arc, angleAt(arc, p1)));
  sparkle(ctx, headP.x, headP.y, 2, rim, R[3], 0.6 * opts.alpha);
  glowPx(ctx, headP.x, headP.y, 7, R[4], 0.25 * opts.alpha);
  // dotted trace of the blade's path
  let prevDot = null;
  for (let i = 0; i <= 12; i++) {
    const th = arc.theta0 + (angleAt(arc, Math.max(0.001, p0)) - arc.theta0) * (i / 12);
    const q = projectWorld(project, arcPoint(arc, th));
    if (prevDot) {
      style(ctx, R[2], 0.26 * opts.alpha * (i / 12));
      pixel(ctx, q.x, q.y);
    }
    prevDot = q;
  }
}

/** A frozen dash after-image: the pawn's silhouette drawn at the captured foot anchor, fading in place. */
function drawGhost(ctx, project, feet, age, facing, seed, index) {
  const fade = 1 - smooth(0.35, 0.9, age);
  if (fade <= 0.02) return;
  const p = projectWorld(project, feet);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const lean = Math.round(-facing.x * 2); // trailing lean opposite the dash direction
  const a = fade * 0.55;
  // legs
  style(ctx, GHOST_DARK, a);
  ctx.fillRect(X - 3, Y - 5, 2, 5);
  ctx.fillRect(X + 1, Y - 5, 2, 5);
  // torso
  style(ctx, GHOST_DARK, a * 0.9);
  ctx.fillRect(X - 4 + lean, Y - 15, 8, 10);
  style(ctx, GHOST_LIT, a * 0.6);
  ctx.fillRect(X - 3 + lean, Y - 14, 3, 8);
  // head + forward arm reaching into the dash
  style(ctx, GHOST_DARK, a);
  ctx.fillRect(X - 2 + lean, Y - 20, 4, 5);
  style(ctx, GHOST_LIT, a * 0.7);
  ctx.fillRect(X + 4 + lean, Y - 14, 4, 1);
  ctx.fillRect(X + 7 + lean, Y - 14, 1, 2);
  // a few trail sparks off the silhouette
  for (let i = 0; i < 4; i++) {
    if (rand(seed, index * 7 + i, 201) > 0.6) continue;
    const d = 2 + rand(seed, i, 202) * 7;
    px(ctx, X + lean - facing.x * d * 1.4, Y - 8 - rand(seed, i, 203) * 8, i % 2 ? GHOST_LIT : RAMP_SLASH[4], a * 0.8);
  }
}

function drawDashScuff(ctx, project, point, age, seed) {
  const fade = 1 - smooth(0.5, 1.4, age);
  if (fade <= 0.02) return;
  groundDisc(ctx, project, point, 4 + 3 * ease.outCubic(clamp(age / 0.25)), {
    step: 1,
    z: 0.1,
    alphaAt: (u) => 0.3 * (1 - u) * fade,
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 211) > 0.55 ? SOOT[3] : DUST),
  });
  for (let i = 0; i < 5; i++) {
    const life = randRange(seed, i, 212, 0.12, 0.3);
    if (age > life) continue;
    const a = rand(seed, i, 213) * TAU;
    const d = randRange(seed, i, 214, 3, 12) * age;
    const q = projectWorld(project, { x: point.x + Math.cos(a) * d, y: point.y + Math.sin(a) * d, z: 1 + 6 * age });
    px(ctx, q.x, q.y, i % 2 ? DUST_LIT : DUST, (1 - age / life) * fade * 0.8);
  }
}

function drawHopDust(ctx, project, point, age, seed) {
  const fade = 1 - smooth(0.4, 0.8, age);
  if (fade <= 0.02) return;
  groundDisc(ctx, project, point, 5 + 7 * ease.outCubic(clamp(age / 0.3)), {
    step: 2,
    alphaAt: (u) => 0.24 * (1 - u) * fade,
    colorAt: () => DUST,
  });
  groundRing(ctx, project, point, { radius: 4 + 14 * ease.outCubic(clamp(age / 0.28)), color: DUST_LIT, alpha: 0.4 * fade });
  for (let i = 0; i < 6; i++) {
    const life = randRange(seed, i, 221, 0.15, 0.35);
    if (age > life) continue;
    const a = rand(seed, i, 222) * TAU;
    const d = randRange(seed, i, 223, 2, 10) * age;
    const q = projectWorld(project, { x: point.x + Math.cos(a) * d, y: point.y + Math.sin(a) * d, z: 1 + 7 * age });
    px(ctx, q.x, q.y, i % 2 ? DUST_LIT : DUST, (1 - age / life) * fade);
  }
}

/** Crit: white slam + jagged star + ring + sparks, all centred on the captured chest point. */
function drawCrit(ctx, project, world, age, seed) {
  const p = projectWorld(project, world);
  const punch = 1 - smooth(0, 0.12, age);
  if (punch > 0.02) {
    disc(ctx, p.x, p.y, 3 + 11 * punch, WHITE, 0.62 * punch);
    glowPx(ctx, p.x, p.y, 14 + 8 * punch, RAMP_CRIT[6], 0.5 * punch);
    glowPx(ctx, p.x, p.y, 24 + 8 * punch, RAMP_CRIT[4], 0.16 * punch);
  }
  // jagged starburst: alternating long/short rays, cardinal rays punch furthest
  const pop = ease.outBack(clamp(age / 0.05)) * (1 - smooth(0.09, 0.26, age));
  if (pop > 0.03) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + rand(seed, i, 231) * 0.5;
      const cardinal = i % 3 === 0;
      const len = (5 + rand(seed, i, 232) * 9) * pop * (cardinal ? 1.9 : 0.9);
      const x1 = p.x + Math.cos(a) * (2 + len);
      const y1 = p.y + Math.sin(a) * (2 + len);
      beamPx(ctx, p.x + Math.cos(a) * 2, p.y + Math.sin(a) * 2, x1, y1, age < 0.05 ? (cardinal ? 4 : 3) : cardinal ? 2 : 1, age < 0.05 ? WHITE : i % 2 ? RAMP_CRIT[6] : RAMP_CRIT[4], pop);
      if (cardinal && age < 0.08) sparkle(ctx, x1, y1, 1, WHITE, RAMP_CRIT[5], pop);
    }
    const rr = 4 + 14 * ease.outCubic(clamp(age / 0.18));
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.8, age < 0.06 ? WHITE : RAMP_CRIT[4], (1 - clamp(age / 0.18)) * 0.7);
  }
  // sparks thrown off the chest
  for (let i = 0; i < 12; i++) {
    const life = randRange(seed, i, 241, 0.15, 0.4);
    if (age > life) continue;
    const a = rand(seed, i, 242) * TAU;
    const sp = randRange(seed, i, 243, 40, 130);
    const u = age / life;
    const x = p.x + Math.cos(a) * sp * age;
    const y = p.y + Math.sin(a) * sp * age * 0.8 + 90 * age * age;
    px(ctx, x, y, u < 0.4 ? WHITE : u < 0.7 ? RAMP_CRIT[5] : RAMP_CRIT[3], 1 - u * u);
  }
  // shards tumbling down from the hit
  for (let i = 0; i < 6; i++) {
    const life = randRange(seed, i, 251, 0.35, 0.7);
    if (age > life) continue;
    const a = rand(seed, i, 252) * TAU;
    const sp = randRange(seed, i, 253, 20, 60);
    const x = p.x + Math.cos(a) * sp * age;
    const y = p.y + Math.sin(a) * sp * age + 150 * age * age;
    const u = age / life;
    px(ctx, x, y, RAMP_CRIT[6], 1 - u);
  }
}

function drawCutScar(ctx, project, feetPoint, age, facing, seed) {
  const fade = 1 - smooth(1.65, 2.28, age);
  if (fade <= 0.02) return;
  const f = normalizeFacing(facing ?? EAST);
  const point = { x: feetPoint.x, y: feetPoint.y, z: 0 };
  groundDisc(ctx, project, point, 6 + 3 * clamp(age / 0.2), {
    step: 1,
    alphaAt: (u) => (0.32 * (1 - u) + 0.08) * fade,
    colorAt: (u) => (u > 0.6 ? SOOT[2] : SOOT[1]),
  });
  // the cut line on the floor: perpendicular to the facing, with a hot first moment
  const right = rightOf(f);
  const heat = 1 - smooth(0.05, 0.7, age);
  const len = 9;
  const a = { x: point.x - right.x * len, y: point.y - right.y * len };
  const b = { x: point.x + right.x * len, y: point.y + right.y * len };
  const pa = projectWorld(project, { ...a, z: 0 });
  const pb = projectWorld(project, { ...b, z: 0 });
  linePx(ctx, pa.x, pa.y, pb.x, pb.y, heat > 0.35 ? RAMP_SLASH[5] : RAMP_SLASH[2], 0.8 * fade);
  if (heat > 0.1) glowPx(ctx, pa.x, pa.y, 7, RAMP_SLASH[4], 0.3 * heat * fade);
  for (let i = 0; i < 4; i++) {
    if (rand(seed, i, 261) > 0.5) continue;
    const k = randRange(seed, i, 262, -1, 1);
    const q = projectWorld(project, { x: point.x + right.x * len * k, y: point.y + right.y * len * k, z: 0 });
    px(ctx, q.x, q.y, SOOT[1], 0.5 * fade);
  }
}

function drawKnockDust(ctx, project, point, age, seed) {
  const fade = 1 - smooth(0.25, 0.9, age);
  if (fade <= 0.02) return;
  for (let i = 0; i < 8; i++) {
    const life = randRange(seed, i, 271, 0.2, 0.55);
    if (age > life) continue;
    const a = rand(seed, i, 272) * TAU;
    const d = randRange(seed, i, 273, 3, 13) * age * 6;
    const q = projectWorld(project, { x: point.x + Math.cos(a) * d, y: point.y + Math.sin(a) * d * 0.8, z: 1 + 5 * age });
    px(ctx, q.x, q.y, i % 2 ? DUST_LIT : SOOT[3], (1 - age / life) * fade * 0.7);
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
  const cap = castAnchors(resolveAnchor, facing);
  const ghosts = afterimages(resolveAnchor, facing);
  const scuffs = scuffPoints(resolveAnchor, facing);
  const arc = buildSwingArc(cap.handCut, cap.hitCut, facing);
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  for (let i = 0; i < scuffs.length; i++) {
    const scuff = scuffs[i];
    if (time < scuff.t) continue;
    items.push({
      id: `dash-strike-scuff-${i}`,
      layer: "ground",
      groundPoint: { x: scuff.point.x, y: scuff.point.y },
      capture: "caster.feet@" + scuff.t,
      draw(ctx, project) {
        drawDashScuff(ctx, project, scuff.point, time - scuff.t, seed);
      },
    });
  }
  if (time >= HIT) {
    const age = time - HIT;
    // crit ground shock ring under the target feet (fixed capture; does not follow the shoved target)
    if (age < 0.4) {
      items.push({
        id: "dash-strike-crit-shock",
        layer: "ground",
        groundPoint: { x: cap.critFeet.x, y: cap.critFeet.y },
        capture: "target.feet@" + HIT,
        draw(ctx, project) {
          const u = clamp(age / 0.4);
          const r = 4 + 26 * ease.outCubic(u);
          groundRing(ctx, project, cap.critFeet, { radius: r, color: RAMP_CRIT[5], alpha: (1 - u) * 0.85, thickness: 2 });
          groundRing(ctx, project, cap.critFeet, { radius: r * 0.8, color: RAMP_CRIT[3], alpha: (1 - u) * 0.5 });
        },
      });
    }
    // knock-back dust and the persistent cut scar stay on the captured crit feet
    items.push({
      id: "dash-strike-knock-dust",
      layer: "ground",
      groundPoint: { x: cap.critFeet.x, y: cap.critFeet.y },
      capture: "target.feet@" + HIT,
      draw(ctx, project) {
        drawKnockDust(ctx, project, cap.critFeet, age, seed);
      },
    });
    items.push({
      id: "dash-strike-scar",
      layer: "ground",
      groundPoint: { x: cap.critFeet.x, y: cap.critFeet.y },
      capture: "target.feet@" + HIT,
      draw(ctx, project) {
        drawCutScar(ctx, project, cap.critFeet, age, facing, seed);
      },
    });
  }
  if (time >= HOP_END) {
    const age = time - HOP_END;
    items.push({
      id: "dash-strike-hop-dust",
      layer: "ground",
      groundPoint: { x: cap.hopFeet.x, y: cap.hopFeet.y },
      capture: "caster.feet@" + HOP_END,
      draw(ctx, project) {
        drawHopDust(ctx, project, cap.hopFeet, age, seed);
      },
    });
  }

  // ---- world layer: after-images, crescent, crit impact -----------------------------------------
  for (let i = 0; i < ghosts.length; i++) {
    const ghost = ghosts[i];
    const age = time - ghost.t;
    if (age < 0 || age > 0.95) continue; // the ghost has fully faded: no dead item left in the plan
    items.push({
      id: `dash-strike-ghost-${i}`,
      layer: "world",
      groundPoint: { x: ghost.feet.x, y: ghost.feet.y },
      capture: "caster.feet@" + ghost.t,
      ghostT: ghost.t,
      draw(ctx, project) {
        drawGhost(ctx, project, ghost.feet, age, facing, seed, i);
      },
    });
  }
  if (time >= CUT && time < CUT + 0.34) {
    const age = time - CUT;
    items.push({
      id: "dash-strike-slash",
      layer: "world",
      groundPoint: { x: cap.hitCut.x, y: cap.hitCut.y },
      actor: "caster",
      relativeOrder: 1,
      capture: "caster.hand@" + CUT + " -> target.hit@" + CUT,
      draw(ctx, project) {
        const head = ease.outCubic(clamp(age / 0.055));
        const tail = smooth(0.16, 0.34, age);
        if (tail >= 1) return;
        drawCrescent(ctx, project, arc, tail, Math.max(tail, head), {
          ramp: RAMP_SLASH,
          w: 9,
          alpha: 1 - tail * 0.7,
          hot: age < 0.045 ? 1 : 0,
          seed,
        });
      },
    });
  }
  if (time >= HIT && time < HIT + 0.55) {
    const age = time - HIT;
    items.push({
      id: "dash-strike-crit",
      layer: "world",
      groundPoint: { x: cap.critHit.x, y: cap.critHit.y },
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.critHit.x, y: cap.critHit.y, z: cap.critHit.z },
      capture: "target.hit@" + HIT,
      draw(ctx, project) {
        drawCrit(ctx, project, cap.critHit, age, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx dash-strike chain, MIT) for the horizontal reference canvas. */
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
    cutT: CUT,
    critHitT: HIT,
    hopStartT: HOP_START,
    hopEndT: HOP_END,
    duration: DURATION,
    upstreamDuration: 2.3,
    dashDistance: DASH,
    targetGap: TARGET_GAP,
    knockback: KNOCKBACK,
    hopZ: HOP_Z,
    ghostTimes: GHOST_TIMES,
    scuffTimes: SCUFF_TIMES,
  }),
  moveAt,
  targetMoveAt,
  dashProgress,
  castAnchors,
  afterimages,
  scuffPoints,
  slashArc,
  dashGeometry,
  /** Runner state at any t: both actors + the committed anchors (pure, no frame state). */
  stateAt({ resolveAnchor, t, facing = EAST } = {}) {
    const f = normalizeFacing(facing ?? EAST);
    const anchors = castAnchors(resolveAnchor, f);
    return {
      t,
      facing: f,
      caster: moveAt(t, { facing: f }),
      target: targetMoveAt(t, { facing: f }),
      phase: t < 0 ? "windup" : t < CUT ? "dash" : t < HIT ? "cut" : t < HOP_START ? "recover" : t < HOP_END ? "hop" : "done",
      anchors,
      ghosts: afterimages(resolveAnchor, f).filter((ghost) => (Number.isFinite(t) ? t : 0) >= ghost.t),
      arc: buildSwingArc(anchors.handCut, anchors.hitCut, f),
    };
  },
  hitBeats(resolveAnchor, facing = EAST) {
    const cap = castAnchors(resolveAnchor, facing);
    return [
      { id: "cut", t: CUT, sourceActor: "target", sourceHook: "hit", point: cap.hitCut },
      { id: "crit", t: HIT, sourceActor: "target", sourceHook: "hit", point: cap.critHit },
    ];
  },
  /** Fixed ground traces of the dash: after-image scuffs, frozen target feet and the cut scar. */
  scarGroundPoints(resolveAnchor, facing = EAST) {
    const cap = castAnchors(resolveAnchor, facing);
    const scars = scuffPoints(resolveAnchor, facing).map((scuff, index) => ({ id: `scuff-${index}`, t: scuff.t, groundPoint: { x: scuff.point.x, y: scuff.point.y } }));
    scars.push({ id: "cut-scar", t: HIT, groundPoint: { x: cap.critFeet.x, y: cap.critFeet.y } });
    return scars;
  },
});