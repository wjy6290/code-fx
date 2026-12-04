// Sample — pixelfx melee/whip-crack (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/melee/whip-crack.js` (192x80 stage, one-shot 0.85s, 30 fps). Beats kept
// exactly: the whip rolls out to the right as a loop running down its length (faster and faster, ease-in-quad from
// 0.02s to 0.21s), the tip flips over and cracks at 0.21s — the upstream hit beat — with the 0.1s hit-stop, a white
// pop star, a ring of air, sparks, slivers and a puff of smoke, then the whip recoils/sags over 0.16s. Palette
// identity is the upstream leather/tan whip ramp with ember sparks.
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * the target is staged 30 world units ahead of the caster along the selected ground facing and shoved 9 units
//     along it after the crack;
//   * the whip is a real world-space polyline from the captured throw hand (0s) to the captured target hit point
//     (0.21s): the propagation direction, the total length and the final straight section are all derived from those
//     two fixed captures, so at the crack beat the whip's very tip is *exactly* the captured hit point for every
//     facing. A loop of radius r(t) runs down the length and accelerates (upstream lam()), the trailing part folds
//     back under the line, and after the crack the whole whip shortens/sags with the upstream recoil;
//   * the tip trail just before the crack, the tip's fixed-time positions, the spark directions, the smoke puffs and
//     the air-ring growth are all closed-form captures (no frame state), so a host can jump to the crack frame and
//     still see the same whip shape, tip path and pop;
//   * the white pop / air ring / slivers are drawn at the captured hit point (screen-facing, anchored on the world
//     point); sparks and smoke live in world space with gravity/rise; the floor dust is a ground-layer item at the
//     captured target feet.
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
  linePx,
  pixel,
  projectWorld,
  px,
  style,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/melee/whip-crack.js";

export const id = "whip-crack";
export const name = "鞭击·裂空";
export const referenceEffectId = "pixelfx:melee/whip-crack";
export const duration = 0.85; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 3; // upstream options.seed
export const description =
  "鞭子沿身甩出（波状运动沿长度传播并加速），0.21s 鞭梢翻转在目标命中点发白爆（0.1s 停顿）+ 空气环 + 火星 + 烟，随后鞭身回缩下垂；斜俯视把鞭身做成世界坐标折线（鞭梢在命中拍精确落在目标命中挂点），目标编近到面前 30 世界单位并沿朝向击退 9。";

export const keyframes = Object.freeze([
  { t: 0, label: "起手·甩鞭" },
  { t: 0.1, label: "鞭圈沿长度加速" },
  { t: 0.21, label: "鞭梢翻转发白爆" },
  { t: 0.31, label: "命中停顿结束" },
  { t: 0.44, label: "鞭身回缩" },
  { t: 0.62, label: "烟尘扩散" },
  { t: 0.85, label: "收势" },
]);

// ---- upstream-derived timeline (s) --------------------------------------------------------------
const ROLL0 = 0.02; // upstream ROLL0: the loop starts running
const ROLL = 0.19; // upstream ROLL: the loop runs out
const CRACK = ROLL0 + ROLL; // 0.21s: the tip flips over and cracks (upstream hit beat)
const HIT = CRACK;
const STOP = 0.1; // upstream hits[0].stop
const RECOIL = 0.16; // upstream RECOIL
const RECOIL_START = CRACK + 0.04; // upstream recoil starts a beat after the crack
const DURATION = 0.85;
const ROLL_END = 0.41; // RECOIL_START + RECOIL = 0.25 + 0.16: the whip is fully pulled in by this (effect-clock) time
// ---- facing-relative staging (world units) ------------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 });
const GAP = 30;
const KNOCKBACK = 9;
const EAST = Object.freeze({ x: 1, y: 0 });
// whip geometry in world units: loop radius shrinks as the loop runs to the tip (upstream 6.5 -> 3.5 px)
const R0 = 3.4;
const R_SLOPE = 1.6;
const LOOP_RADIUS_CRACK = Math.round((R0 - R_SLOPE) * 1e6) / 1e6; // 1.8 world units: the loop radius at the tip

// ---- palettes (upstream options.palette / options.sparks) ---------------------------------------
const RAMP = fitPalette(["#2a1a10", "#5c3a1e", "#9c6a34", "#d8a45a", "#ffd890", "#fff4d6", "#ffffff"], 8);
const SPARKS = Object.freeze(["#fff3a6", "#ffe26b", "#ff8a2a", "#f2561d"]);
const DUST = Object.freeze({ light: "#a08c74", body: "#6b5a46", shade: "#453a2e", dust: "#7c6b55", smoke: "#6d6470" });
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
  const shoved = KNOCKBACK * smooth(HIT, HIT + 0.22, time);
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

/** All fixed-time captures the whip commits to (queried once, at the upstream crack/hit beat). */
export function capture(resolveAnchor, facing = EAST) {
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, facing);
  return Object.freeze({
    handle: Object.freeze(at("caster", "hand", 0)),
    hit: Object.freeze(at("target", "hit", HIT)),
    targetFeet: Object.freeze(at("target", "feet", HIT)),
    casterFeetStart: Object.freeze(at("caster", "feet", 0)),
    casterFeetRoll: Object.freeze(at("caster", "feet", ROLL0 + ROLL * 0.2)),
  });
}

// ---- the whip -----------------------------------------------------------------------------------
//
// The whip is a chain of world points parameterised by arc length s from the handle:
//   * s <= lam: a nearly straight run toward the target with a shallow arch;
//   * lam < s <= lam + TAU*r: a hanging loop of radius r (the part that "rolls" down the length);
//   * beyond: the remaining whip folds back under the line.
// At the crack beat lam reaches the captured handle->hit distance and the loop has exactly consumed the remaining
// length, so the very tip lands on the captured hit point (z included) for every facing.
/** Upstream lam(t) for a given whip length: how far down the whip the loop has run (ease-in-quad). */
function loopStartFor(len, motion) {
  const p = clamp(seg(motion, ROLL0, CRACK));
  return p >= 1 ? len : len * (0.34 + 0.66 * ease.inQuad(p));
}
/** Loop radius for a loop-start position (shrinks as the loop runs out). */
const loopRadiusFor = (lam, len) => R0 - R_SLOPE * clamp(lam / Math.max(1e-6, len));

export function buildWhip(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const cap = capture(resolveAnchor, f);
  const dx = cap.hit.x - cap.handle.x;
  const dy = cap.hit.y - cap.handle.y;
  const len = Math.max(6, Math.hypot(dx, dy));
  const dir = { x: dx / len, y: dy / len };
  const loopCrack = loopRadiusFor(len, len); // loop radius when the loop reaches the tip (same expression as buildShape)
  const total = len + TAU * loopCrack;
  return Object.freeze({
    facing: f,
    right,
    handle: cap.handle,
    hit: cap.hit,
    dir,
    len,
    total,
    r0: R0,
    rSlope: R_SLOPE,
    loopCrack,
    cap,
    hitT: HIT,
    hitStop: STOP,
  });
}

/** Effect clock: the whip freezes through the upstream hit-stop and resumes shifted afterwards. */
export function motionTime(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time <= CRACK) return time;
  if (time <= CRACK + STOP) return CRACK;
  return time - STOP;
}
/** Upstream lam(t): how far down the whip the loop has run (ease-in-quad, accelerating). */
export function loopStartAt(t) {
  return loopStartFor(buildWhip(undefined, EAST).len, motionTime(t));
}
/** Loop radius at time t (shrinks as it runs out). */
export function loopRadiusAt(t) {
  const geo = buildWhip(undefined, EAST);
  return loopRadiusFor(loopStartFor(geo.len, motionTime(t)), geo.len);
}
/** Recoil progress after the crack (sag + shorten). */
export function recoilAt(t) {
  return smooth(RECOIL_START, ROLL_END, motionTime(t));
}

/** The whip polyline in world coordinates at time t (handle -> tip). */
export function shapeAt(t, geo) {
  const g = geo ?? buildWhip(undefined, EAST);
  return buildShape(g, motionTime(t));
}

function buildShape(geo, motion) {
  const { dir, handle, len, total } = geo;
  const lam = loopStartFor(len, motion);
  const r = loopRadiusFor(lam, len);
  const recoil = smooth(RECOIL_START, ROLL_END, motion);
  const effLen = total * (1 - recoil * 0.85);
  const points = [];
  const step = 0.7;
  const n = Math.max(8, Math.ceil(effLen / step));
  for (let i = 0; i <= n; i += 1) {
    const s = (i / n) * effLen;
    let forward;
    let up;
    if (s <= lam) {
      forward = s;
      up = Math.sin((Math.PI * s) / Math.max(lam, 1e-6)) * 1.5 * (1 - lam / total);
    } else if (s <= lam + TAU * r) {
      const th = (s - lam) / Math.max(r, 1e-6);
      forward = lam + Math.sin(th) * r;
      up = -r + Math.cos(th) * r;
    } else {
      forward = lam - (s - lam - TAU * r);
      up = -2 * r;
    }
    if (recoil > 0) up -= Math.sin(Math.PI * Math.min(1, s / total)) * 4.5 * recoil;
    // blend the whip's height from the throw hand to the captured hit height along its length
    const z = handle.z + (geo.hit.z - handle.z) * (s / total) + up;
    points.push({ x: handle.x + dir.x * forward, y: handle.y + dir.y * forward, z: Math.max(0, z), s, lam, r, forward, up });
  }
  return points;
}

// ---- drawing helpers ----------------------------------------------------------------------------

/** Draw the world-space whip polyline with the upstream leather ramp; the loop's leading half runs white-hot. */
function drawWhip(ctx, project, geo, points, fade) {
  if (points.length < 2 || fade <= 0.02) return;
  const last = points[points.length - 1];
  const lam = last.lam;
  const loopEnd = lam + TAU * Math.max(1e-6, last.r);
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const u = a.s / Math.max(geo.total, 1e-6);
    const inLoop = a.s > lam && a.s < loopEnd;
    const lead = inLoop && Math.abs(a.s - lam - (Math.PI * Math.max(1e-6, a.r)) / 2) < a.r * 0.95;
    const qa = projectWorld(project, a);
    const qb = projectWorld(project, b);
    const color = lead ? WHITE : inLoop ? RAMP[5] : u < 0.5 ? RAMP[4] : RAMP[3];
    linePx(ctx, qa.x, qa.y, qb.x, qb.y, color, fade);
    if (u < 0.4) linePx(ctx, qa.x, qa.y + 1, qb.x, qb.y + 1, RAMP[2], fade);
  }
  // the running loop is the fastest part: it shines
  const loopX = geo.handle.x + geo.dir.x * (lam + last.r);
  const loopY = geo.handle.y + geo.dir.y * (lam + last.r);
  const loopZ = geo.handle.z + (geo.hit.z - geo.handle.z) * (Math.min(lam, geo.len) / geo.total) + last.r;
  const loopPx = projectWorld(project, { x: loopX, y: loopY, z: loopZ });
  glowPx(ctx, loopPx.x, loopPx.y, 10, RAMP[4], 0.35 * fade);
}

/** Afterimages of the whip a beat and two beats back: dotted cold leather, sells the wave's motion. */
function drawWhipAfterimages(ctx, project, geo, motion, fade) {
  for (const [lag, color, alpha] of [[0.03, RAMP[1], 0.5], [0.015, RAMP[2], 0.7]]) {
    const old = buildShape(geo, Math.max(0, motion - lag));
    for (let i = 1; i < old.length; i += 2) {
      const q = projectWorld(project, old[i]);
      style(ctx, color, alpha * fade);
      pixel(ctx, q.x, q.y);
    }
  }
}

/** The tip's fixed-time path just before the crack: a white-hot streak. */
export function buildTipTrail(geo) {
  const times = [];
  for (let i = 0; i <= 5; i += 1) times.push(CRACK - 0.05 + (i / 5) * 0.05);
  return Object.freeze(times.map((time) => {
    const points = buildShape(geo, Math.min(time, CRACK));
    const tip = points[points.length - 1];
    return Object.freeze({ t: time, point: Object.freeze({ x: tip.x, y: tip.y, z: tip.z }) });
  }));
}

function drawTipTrail(ctx, project, trail, time) {
  for (let i = 1; i < trail.length; i += 1) {
    const a = trail[i - 1];
    const b = trail[i];
    const k = 1 - (time - b.t) / 0.07;
    if (k <= 0) continue;
    const qa = projectWorld(project, a.point);
    const qb = projectWorld(project, b.point);
    linePx(ctx, qa.x, qa.y, qb.x, qb.y, k > 0.6 ? WHITE : RAMP[5], k);
    if (k > 0.4) linePx(ctx, qa.x, qa.y + 1, qb.x, qb.y + 1, RAMP[4], k * 0.7);
  }
}

/** Fixed-time smoke / spark cue captures thrown off at the crack. */
export function buildCrackCues(geo, seed) {
  const hit = geo.hit;
  const smoke = [];
  for (let i = 0; i < 4; i += 1) {
    smoke.push(Object.freeze({
      start: Object.freeze({
        x: hit.x + randRange(seed, i, 701, -2.5, 2.5),
        y: hit.y + randRange(seed, i, 702, -2.5, 2.5),
        z: hit.z + randRange(seed, i, 703, -4, 2),
      }),
      vx: randRange(seed, i, 704, -14, 16),
      vy: randRange(seed, i, 705, -14, 16),
      vz: randRange(seed, i, 706, 6, 22),
      radius: randRange(seed, i, 707, 2.6, 4.6),
      life: randRange(seed, i, 708, 0.45, 0.72),
      delay: randRange(seed, i, 709, 0, 0.05),
    }));
  }
  return Object.freeze({ hit: Object.freeze({ x: hit.x, y: hit.y, z: hit.z }), smoke: Object.freeze(smoke) });
}

/** White pop star + ring of air + slivers at the captured tip/hit point (screen-facing, world anchored). */
function drawCrackPop(ctx, project, world, age, seed) {
  const p = projectWorld(project, world);
  const pop = age < 0.035 ? 1 : age < 0.07 ? 0.7 : 0;
  // white pop star: 8 tapered spikes, white then hot cream
  if (pop > 0) {
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * TAU + rand(seed, i, 711) * 0.3;
      const len = (i === 0 ? 11 : i % 2 ? 5 : 8) + rand(seed, i, 712) * 3;
      const color = age < 0.035 ? WHITE : RAMP[5];
      const width = age < 0.035 ? 3 : 1;
      beamPx(ctx, p.x + Math.cos(a) * 2, p.y + Math.sin(a) * 2, p.x + Math.cos(a) * len, p.y + Math.sin(a) * len, width, color, pop);
    }
    disc(ctx, p.x, p.y, age < 0.035 ? 3 : 2, RAMP[6], pop);
    glowPx(ctx, p.x, p.y, 26, RAMP[4], 0.65 * Math.exp(-age / 0.045) * pop);
    glowPx(ctx, p.x, p.y, 12, WHITE, 0.7 * pop);
  }
  // ring of air: a squashed ellipse expanding out of the point
  if (age >= 0.02 && age < 0.2) {
    const k = (age - 0.02) / 0.18;
    const r = 4 + 16 * ease.outCubic(k);
    const th = Math.max(1, 2.2 * (1 - k));
    const col = k < 0.25 ? WHITE : k < 0.5 ? RAMP[5] : k < 0.75 ? RAMP[4] : RAMP[3];
    for (let ring = 0; ring < th; ring += 0.6) {
      ellipseRing(ctx, p.x, p.y, r - ring, (r - ring) * 0.8, col, 1.15 - k);
    }
    glowPx(ctx, p.x, p.y, r + 4, RAMP[4], 0.22 * (1 - k));
  }
  // slivers flung out in short arcs
  if (age >= 0.04 && age < 0.16) {
    const k = (age - 0.04) / 0.12;
    for (const [a, r0, v, arc] of [[-1.2, 4.4, 96, 0.55], [-0.3, 4.2, 108, 0.6], [0.5, 4.6, 84, 0.5], [1.3, 4.0, 112, 0.62]]) {
      const r = r0 + v * (age - 0.04);
      const n = Math.ceil(r * arc * 2.2);
      for (let j = 0; j <= n; j += 1) {
        const u = j / n - 0.5;
        const th2 = a + rand(seed, Math.round(a * 100), 713) * 0.1 + u * arc * (1 - 0.4 * k);
        style(ctx, k < 0.4 ? RAMP[6] : RAMP[5], 1 - k);
        pixel(ctx, p.x + Math.cos(th2) * (r + u * 0.5), p.y + Math.sin(th2) * (r + u * 0.5) * 0.85);
      }
    }
  }
}

/** Ballistic sparks + the puffs of smoke (world space). */
function drawCrackParticles(ctx, project, cues, age, seed) {
  for (let i = 0; i < 16; i += 1) {
    const life = randRange(seed, i, 721, 0.12, 0.36);
    if (age > life) continue;
    const a = randRange(seed, i, 722, -1.3, 1.2);
    const speed = randRange(seed, i, 723, 130, 300);
    const world = {
      x: cues.hit.x + Math.cos(a) * speed * age,
      y: cues.hit.y + Math.sin(a) * speed * age,
      z: Math.max(0, cues.hit.z + randRange(seed, i, 724, -40, 50) * age - 230 * age * age),
    };
    const q = projectWorld(project, world);
    const u = age / life;
    style(ctx, u < 0.35 ? WHITE : u < 0.7 ? SPARKS[1] : SPARKS[2], 1 - u * u);
    pixel(ctx, q.x, q.y);
  }
  for (let i = 0; i < cues.smoke.length; i += 1) {
    const puff = cues.smoke[i];
    const a = age - puff.delay;
    if (a <= 0 || a > puff.life) continue;
    const u = a / puff.life;
    const world = {
      x: puff.start.x + puff.vx * a + rand(seed, i, 725) * 2 * a,
      y: puff.start.y + puff.vy * a,
      z: puff.start.z + puff.vz * a + 2.5 * a,
    };
    const radius = puff.radius * (0.6 + u * 1.5);
    drawSmokePuff(ctx, project, world, radius, (1 - u) * 0.7, seed, 731 + i);
  }
}

/** Dithered smoke puff in screen space at a projected world point. */
function drawSmokePuff(ctx, project, world, radius, alpha, seed, salt) {
  const p = projectWorld(project, world);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const R = Math.ceil(radius);
  for (let dy = -R; dy <= R; dy += 1) {
    for (let dx = -R; dx <= R; dx += 1) {
      const d = Math.hypot(dx, dy) / Math.max(radius, 0.001);
      if (d > 1) continue;
      const a = alpha * (1 - d) * (1 - d) * 0.9;
      if (a <= 0.03) continue;
      if (rand(seed, X + dx, Y + dy, salt) > a) continue;
      style(ctx, d > 0.6 ? DUST.smoke : DUST.shade, 1);
      ctx.fillRect(X + dx, Y + dy, 1, 1);
    }
  }
}

// ---- floor dust ---------------------------------------------------------------------------------
function drawFloorDust(ctx, project, feet, age, seed, strength = 1) {
  if (age < 0) return;
  const fade = (1 - smooth(0.5, 0.85, age)) * smooth(0, 0.03, age) * strength;
  if (fade <= 0.02) return;
  const radius = 3 + 8 * ease.outCubic(clamp(age / 0.28));
  groundDisc(ctx, project, feet, radius, {
    step: 2,
    alphaAt: (u) => 0.24 * fade * (1 - u),
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 741) > 0.5 ? DUST.dust : DUST.shade),
  });
  if (age < 0.3) {
    const k = age / 0.3;
    groundRing(ctx, project, feet, { radius: 3 + 12 * ease.outCubic(k), color: DUST.light, alpha: 0.3 * (1 - k) * strength });
  }
  for (let i = 0; i < 4; i += 1) {
    const life = randRange(seed, i, 742, 0.16, 0.4);
    const t0 = rand(seed, i, 743) * 0.06;
    const a = age - t0;
    if (a <= 0 || a > life) continue;
    const u = a / life;
    const ang = rand(seed, i, 744) * TAU;
    const d = 1.5 + rand(seed, i, 745) * 6;
    const q = projectWorld(project, { x: feet.x + Math.cos(ang) * d, y: feet.y + Math.sin(ang) * d, z: Math.max(0, 5 - 18 * a) });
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
  const geo = buildWhip(resolveAnchor, facing);
  const cap = geo.cap;
  const motion = motionTime(time);
  const points = buildShape(geo, motion);
  const tip = points[points.length - 1];
  const trail = buildTipTrail(geo);
  const cues = buildCrackCues(geo, seed);
  const items = [];

  // ---- ground layer: the take-off dust at 0.06s and the impact floor at the crack -----------------
  items.push({
    id: "whip-takeoff-dust",
    layer: "ground",
    groundPoint: { x: cap.casterFeetRoll.x, y: cap.casterFeetRoll.y },
    capture: "caster.feet@0.058",
    draw(ctx, project) {
      drawFloorDust(ctx, project, { x: cap.casterFeetRoll.x, y: cap.casterFeetRoll.y, z: 0 }, time - 0.058, seed, 1);
    },
  });
  if (time >= CRACK) {
    items.push({
      id: "whip-hit-dust",
      layer: "ground",
      groundPoint: { x: cap.targetFeet.x, y: cap.targetFeet.y },
      capture: "target.feet@" + CRACK,
      draw(ctx, project) {
        drawFloorDust(ctx, project, { x: cap.targetFeet.x, y: cap.targetFeet.y, z: 0 }, time - CRACK, seed, 1.1);
      },
    });
  }

  // ---- world layer: the whip itself (handle -> tip), with its afterimages --------------------------
  const whipFade = 1 - smooth(ROLL_END - 0.06, ROLL_END, motion);
  if (motion < ROLL_END && whipFade > 0.02) {
    items.push({
      id: "whip-body",
      layer: "world",
      groundPoint: { x: cap.hit.x, y: cap.hit.y },
      capture: "caster.hand@0 -> target.hit@" + CRACK,
      tipWorld: { x: tip.x, y: tip.y, z: tip.z },
      draw(ctx, project) {
        if (motion < CRACK) drawWhipAfterimages(ctx, project, geo, motion, whipFade);
        drawWhip(ctx, project, geo, points, whipFade);
        if (time < CRACK + 0.01) drawTipTrail(ctx, project, trail, motion);
      },
    });
  }

  // ---- world layer: the crack pop / air ring / slivers / sparks / smoke ---------------------------
  const age = time - CRACK;
  if (age >= 0) {
    items.push({
      id: "whip-crack",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
      capture: "target.hit@" + CRACK,
      draw(ctx, project) {
        drawCrackPop(ctx, project, cap.hit, age, seed);
        drawCrackParticles(ctx, project, cues, age, seed);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx whip-crack, MIT) for the horizontal reference canvas. */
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
    rollStart: ROLL0,
    roll: ROLL,
    crack: CRACK,
    hit: HIT,
    hitStop: STOP,
    recoil: RECOIL,
    recoilStart: RECOIL_START,
    rollEnd: ROLL_END,
    duration: DURATION,
    targetGap: GAP,
    knockback: KNOCKBACK,
    loopRadius0: R0,
    loopRadiusCrack: LOOP_RADIUS_CRACK,
  }),
  targetMoveAt,
  capture,
  buildWhip,
  shapeAt,
  loopStartAt,
  loopRadiusAt,
  recoilAt,
  motionTime,
  buildTipTrail,
  buildCrackCues,
  /** Whip telemetry: fixed captures, total length, and the effect-clock tip position & forward travel. */
  tipTelemetry(t, resolveAnchor, facing = EAST) {
    const geo = buildWhip(resolveAnchor, facing);
    const points = buildShape(geo, motionTime(t));
    const tip = points[points.length - 1];
    const forward = (tip.x - geo.handle.x) * geo.dir.x + (tip.y - geo.handle.y) * geo.dir.y;
    const crackTip = buildShape(geo, CRACK);
    const last = crackTip[crackTip.length - 1];
    return {
      t,
      handle: { ...geo.handle },
      hit: { ...geo.hit },
      direction: { ...geo.dir },
      length: geo.len,
      total: geo.total,
      tip: { x: tip.x, y: tip.y, z: tip.z },
      forward,
      lam: loopStartAt(t),
      radius: loopRadiusAt(t),
      points: points.length,
      crackTip: { x: last.x, y: last.y, z: last.z },
      crackTipError: Math.hypot(last.x - geo.hit.x, last.y - geo.hit.y, last.z - geo.hit.z),
    };
  },
  /** The tip's fixed-time path (the white-hot streak just before the crack). */
  tipTrail(resolveAnchor, facing = EAST) {
    return buildTipTrail(buildWhip(resolveAnchor, facing)).map((entry) => ({ t: entry.t, point: { ...entry.point } }));
  },
  /** Air-ring growth (screen-space radius) at a time after the crack. */
  airRingRadius(q) {
    if (q < 0.02 || q >= 0.2) return 0;
    const k = (q - 0.02) / 0.18;
    return 4 + 16 * ease.outCubic(k);
  },
  /** Cue counts thrown off at the crack: sparks are closed-form (16), smoke puffs are captured. */
  cueCounts(resolveAnchor, facing = EAST, seed = defaultSeed) {
    const geo = buildWhip(resolveAnchor, facing);
    const cues = buildCrackCues(geo, seed);
    return { sparks: 16, smoke: cues.smoke.length, tipTrailPoints: buildTipTrail(geo).length };
  },
  /** Foot positions over time along a facing (for staging / knock-back assertions). */
  positions(t, facing = EAST) {
    return { caster: { ...START, z: 0 }, target: targetMoveAt(t, { facing }) };
  },
});