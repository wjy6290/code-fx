// Sample — pixelfx melee/spin-slash (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/melee/spin-slash.js` (208x104 stage, one-shot 0.8s, 30 fps). Beats kept exactly:
// the blade whirls once round the waist on a tilted plane (front-right, up the right side, behind the body, down the
// left, back across the front) and closes the ring at 0.17s — the upstream hit beat — where the closed ring flares
// white, then swells/thins/cools and dissolves into a dotted ring trace while sparks and twinkles are thrown off it
// (flare 0.3s, the trace fades by 0.63s). The upstream 0.12s hit-stop holds the closed ring at the hit beat. The
// palette identity is the upstream icy blue ramp with the near half full-bright and the far half dimmed.
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * the target is staged 28 world units ahead of the caster along the selected ground facing and shoved 8 units
//     along it after the 0.17s close;
//   * the ring is a real world-space circle on a *tilted plane around the caster's waist*: centre = the captured
//     caster chest anchor at 0.17s (the host's waist-height "hit" hook, z included), one plane axis is the selected
//     facing, the other is the caster's right-hand side mixed with world up (tilt 0.34 rad) — the upstream tilted
//     swing disk. Its radius is the horizontal waist->target-hit distance, so the ring's theta=0 point is exactly the
//     captured target hit point's ground projection for every facing;
//   * the ring is drawn as one full projected ribbon in two items attached to the caster: the half whose projected
//     points fall behind the waist (screen Y above the centre) is relativeOrder -1 (drawn before the sprite, so the
//     body occludes it) and the half in front is relativeOrder +1 (drawn over the sprite). The closed-ring flare and
//     the dotted trace use the same split;
//   * the captured hit point carries a white flash / comic star attached to the target's depth slot (relativeOrder
//     +1), plus a fixed-time spark & twinkle capture taken once from the ring geometry;
//   * every anchor is a single fixed-time `resolveAnchor` query at 0.17s, so jump-to-time keeps the ring and the
//     impact exactly where they were (no chasing the moving caster/target).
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
import * as original from "../vendor/pixelfx/src/fx/melee/spin-slash.js";

export const id = "spin-slash";
export const name = "旋斩·环身";
export const referenceEffectId = "pixelfx:melee/spin-slash";
export const duration = 0.8; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 3; // upstream options.seed
export const description =
  "刀刃绕腰一整圈（倾斜平面，背后→身前），0.17s 合环瞬间白闪（0.12s 停顿）并过冲膨胀，随后碎成点状环痕并甩出火花/碎星；斜俯视把环做成世界空间倾斜整圆（环心=施法者腰部挂点、半径到目标命中点的地面投影），前后两半贴身分层拆遮挡，目标编近到面前 28 世界单位并沿朝向击退 8。";

export const keyframes = Object.freeze([
  { t: 0, label: "起手·刀刃在身前" },
  { t: 0.09, label: "绕到身后" },
  { t: 0.17, label: "合环·白闪命中" },
  { t: 0.29, label: "白闪消退" },
  { t: 0.47, label: "环痕碎成点" },
  { t: 0.63, label: "点状环痕散尽" },
  { t: 0.8, label: "收势" },
]);

// ---- upstream-derived timeline (s) --------------------------------------------------------------
const SW = 0.17; // upstream SW: the edge goes once round; the ring closes on the hit beat
const FLARE = 0.3; // upstream FLARE: the closed ring flares white and dissolves
const HIT = SW; // upstream hits[0].t
const STOP = 0.12; // upstream hits[0].stop
const TRACE_DELAY = 0.06; // upstream: the dotted trace starts lingering 0.06s after the close
const TRACE_LIFE = 0.4; // upstream: trace fades over 0.4s
const DURATION = 0.8;
const TILT = 0.34; // rad: how far the swing plane leans out of the ground plane (upstream sy=0.27/k=0.15 read)
// ---- facing-relative melee staging (world units) ------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 });
const GAP = 28; // the target stands this far ahead of the caster along the selected facing
const KNOCKBACK = 8; // total shove along that facing after the hit
const EAST = Object.freeze({ x: 1, y: 0 });

// ---- palettes (upstream options.palette / options.sparks) ---------------------------------------
const RAMP = fitPalette(["#16224a", "#1f4a86", "#2a7fc0", "#48b8ec", "#9fe2ff", "#e2f7ff", "#ffffff"], 8);
// the far half sits deeper in the ramp (upstream DIM)
const DIM = fitPalette(["#0e1830", "#16224a", "#1a3462", "#1f4a86", "#2a7fc0", "#48b8ec", "#9fe2ff"], 8);
const SPARKS = Object.freeze(["#fff3a6", "#ffe26b", "#ff8a2a", "#f2561d"]);
const WHITE = "#ffffff";
const DUST = Object.freeze({ light: "#8c86a8", body: "#5c5674", shade: "#3a3550", dust: "#6f6a88" });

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

/** All fixed-time captures the spin commits to (queried once, at the upstream hit/close beat). */
export function capture(resolveAnchor, facing = EAST) {
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, facing);
  return Object.freeze({
    waist: Object.freeze(at("caster", "hit", HIT)), // host "hit" hook = chest/waist height, used as the ring centre
    hand: Object.freeze(at("caster", "hand", HIT)),
    hit: Object.freeze(at("target", "hit", HIT)),
    targetFeet: Object.freeze(at("target", "feet", HIT)),
    casterFeetStart: Object.freeze(at("caster", "feet", 0)),
    casterFeetClose: Object.freeze(at("caster", "feet", SW)),
  });
}

// ---- the tilted waist ring ----------------------------------------------------------------------
//
// World-space circle on a plane through the captured waist anchor: u = selected ground facing (horizontal),
// v = right-hand side * cos(TILT) + world up * sin(TILT). p(theta) = center + u*R*cos(theta) + v*R*sin(theta).
// theta = 0 is the captured target hit direction: its ground projection is exactly the captured hit point's x/y.
export function buildRing(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const cap = capture(resolveAnchor, f);
  const center = { x: cap.waist.x, y: cap.waist.y, z: cap.waist.z };
  const rel = { x: cap.hit.x - center.x, y: cap.hit.y - center.y };
  const R = Math.max(8, Math.hypot(rel.x, rel.y));
  const cosT = Math.cos(TILT);
  const sinT = Math.sin(TILT);
  return Object.freeze({
    center: Object.freeze({ ...center }),
    R,
    u: Object.freeze({ x: f.x, y: f.y, z: 0 }),
    v: Object.freeze({ x: right.x * cosT, y: right.y * cosT, z: sinT }),
    facing: f,
    right,
    cap,
    hitT: HIT,
    hitStop: STOP,
    thetaHit: 0, // by construction: p(0) is the captured hit's ground point
  });
}

/** World point on the ring at angle theta (0 = captured target hit direction). */
export function ringPoint(ring, theta) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return {
    x: ring.center.x + ring.u.x * ring.R * c + ring.v.x * ring.R * s,
    y: ring.center.y + ring.u.y * ring.R * c + ring.v.y * ring.R * s,
    z: ring.center.z + ring.v.z * ring.R * s,
  };
}

/** Upstream turn(t): fraction of the full turn the edge has made (fast start, easing out to 1 at SW). */
export function turnAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  return 1 - Math.pow(1 - clamp(time / SW), 1.6);
}
/** Head angle swept so far (radians, 0..TAU). */
export const headAngle = (t) => TAU * turnAt(t);
/** When the edge passed fraction f (0..1) of the turn. */
export function passedAt(f) {
  return SW * (1 - Math.pow(1 - clamp(f), 1 / 1.6));
}

// ---- drawing helpers ----------------------------------------------------------------------------
const ringScreen = (project, ring, theta) => projectWorld(project, ringPoint(ring, theta));

/** True when the projected point is on the far (behind the caster) side of the ring. */
const isBehind = (q, centerY) => q.y < centerY;

/**
 * One half of the whole ring animation: the sweeping band (before the close), the closed-ring white flare and the
 * lingering dotted trace. `half` is -1 for the far/behind half, +1 for the near/front half; the caller attaches the
 * item to the caster's depth slot with that relativeOrder.
 */
function drawRingHalf(ctx, project, ring, half, time, seed) {
  const centerPx = projectWorld(project, ring.center);
  const centerY = centerPx.y;
  const q = time - SW;
  const ramp = half < 0 ? DIM : RAMP;
  const n = ramp.length;

  // ---- phase A: the blade sweeping round (0 -> SW) ----------------------------------------------
  if (time > 0 && time < SW + 0.03) {
    const headU = TAU * turnAt(time);
    if (headU > 0.01) {
      const steps = Math.max(18, Math.ceil((headU * ring.R) / 0.85));
      let prev = null;
      for (let i = 0; i <= steps; i++) {
        const u = (i / steps) * headU;
        const theta = u;
        const point = ringPoint(ring, theta);
        const q2 = projectWorld(project, point);
        if (isBehind(q2, centerY) !== half < 0) {
          prev = q2;
          continue;
        }
        const passed = passedAt(u / TAU);
        const age = Math.max(0, time - passed);
        const lead = headU - u;
        const w = ring.R > 1 ? 6.2 * Math.pow(clamp(lead / 0.95), 0.5) * (0.3 + 0.7 * Math.exp(-age / 0.085)) * Math.pow(clamp(u / 0.9), 0.65) : 0;
        if (prev && w > 0.5) {
          const dx = q2.x - prev.x;
          const dy = q2.y - prev.y;
          const d = Math.hypot(dx, dy) || 1;
          let nx = q2.x - centerPx.x;
          let ny = q2.y - centerPx.y;
          const nd = Math.hypot(nx, ny);
          if (nd < 2) {
            nx = -dy / d;
            ny = dx / d;
          } else {
            nx /= nd;
            ny /= nd;
          }
          const hw = Math.max(0, Math.round(w));
          for (let k = -hw; k <= hw; k += 1) {
            const rel = k / (hw + 1);
            const fresh = age < 0.055 && rel > 0.3;
            const c = fresh ? (rel > 0.55 ? WHITE : ramp[n - 2]) : rel > 0.4 ? ramp[n - 2] : rel > -0.3 ? ramp[n - 3] : ramp[1];
            style(ctx, c, clamp(0.35 + 0.65 * (1 - age / 0.2)));
            pixel(ctx, q2.x + nx * k, q2.y + ny * k);
          }
          if (i % 5 === 2 && hw > 1) glowPx(ctx, q2.x, q2.y, 3 + hw, ramp[n - 3], 0.22 * (1 - age / 0.25));
        }
        if (i % 7 === 0) {
          // seeded glints along the edge keep the frame seed-sensitive while it sweeps
          if (rand(seed, Math.round(u * 24), 511) > 0.72) {
            style(ctx, WHITE, 0.5);
            pixel(ctx, q2.x, q2.y);
          }
        }
        prev = q2;
      }
      // the blade catches the light at the leading edge
      const headPoint = projectWorld(project, ringPoint(ring, headU));
      if (isBehind(headPoint, centerY) === half < 0) {
        sparkle(ctx, headPoint.x, headPoint.y, 2, ramp[n - 2], ramp[n - 4], 0.75);
        glowPx(ctx, headPoint.x, headPoint.y, 7, ramp[n - 3], 0.3);
      }
    }
  }

  // ---- phase B: the closed ring flares white, swells, thins and cools ----------------------------
  if (q >= 0) {
    const f = q / FLARE;
    if (f < 1) {
      const radius = ring.R + 6 * ease.outCubic(f);
      const thickness = f < 0.13 ? 9 : Math.max(1, 6 * Math.pow(1 - f, 1.5) + 0.5);
      const samples = Math.max(32, Math.ceil((TAU * radius) / 0.8));
      for (let i = 0; i < samples; i += 1) {
        const theta = (i / samples) * TAU;
        const point = ringPoint(ring, theta);
        const scaled = {
          x: ring.center.x + (point.x - ring.center.x) * (radius / ring.R),
          y: ring.center.y + (point.y - ring.center.y) * (radius / ring.R),
          z: ring.center.z + (point.z - ring.center.z) * (radius / ring.R),
        };
        const q2 = projectWorld(project, scaled);
        if (isBehind(q2, centerY) !== half < 0) continue;
        const dx = q2.x - centerPx.x;
        const dy = q2.y - centerPx.y;
        const d = Math.hypot(dx, dy) || 1;
        const hot = f < 0.13;
        const shade = f < 0.13 ? WHITE : f < 0.3 ? ramp[n - 2] : f < 0.5 ? ramp[n - 3] : f < 0.7 ? ramp[n - 4] : ramp[n - 5];
        const alpha = f < 0.4 ? 1 : clamp(1.3 - f);
        const stepsOut = Math.ceil(thickness);
        for (let k = 0; k < stepsOut; k += 1) {
          const rel = k / Math.max(1, stepsOut - 1);
          const c = hot ? (rel < 0.55 ? WHITE : ramp[n - 2]) : rel < 0.45 ? ramp[n - 2] : shade;
          style(ctx, c, alpha);
          pixel(ctx, q2.x + (dx / d) * k, q2.y + (dy / d) * k);
        }
      }
      if (half > 0) {
        glowPx(ctx, centerPx.x, centerPx.y, 16 + 10 * (1 - f), ramp[n - 3], 0.3 * (1 - f) * (1 - f));
      }
    }
  }

  // ---- phase C: dotted trace of the blade's path lingers where the ring was -----------------------
  const k = 1 - clamp((time - SW - TRACE_DELAY) / TRACE_LIFE);
  if (k > 0) {
    const dotStep = 0.045;
    const count = Math.max(1, Math.floor(TAU / dotStep));
    for (let i = 0; i < count; i += 1) {
      const u = i * dotStep;
      const point = ringPoint(ring, u);
      const q2 = projectWorld(project, point);
      if (isBehind(q2, centerY) !== half < 0) continue;
      const a = clamp(k * 1.5 - rand(seed, Math.floor(u * 30), 521) * 0.8) * 0.95;
      if (a <= 0.03) continue;
      style(ctx, rand(seed, Math.floor(u * 30), 522) > 0.78 ? WHITE : ramp[n - 3], a);
      pixel(ctx, q2.x, q2.y);
    }
  }
}

/** Fixed-time spark & twinkle capture: thrown off the ring at the close beat (never recomputed per frame). */
export function buildCueSparks(ring, seed) {
  const sparks = [];
  for (let i = 0; i < 16; i += 1) {
    const theta = rand(seed, i, 531) * TAU;
    const start = ringPoint(ring, theta);
    const radial = { x: start.x - ring.center.x, y: start.y - ring.center.y };
    const l = Math.hypot(radial.x, radial.y) || 1;
    const speed = randRange(seed, i, 532, 150, 330);
    sparks.push(Object.freeze({
      kind: "spark",
      start: Object.freeze({ ...start }),
      vx: (radial.x / l) * speed * randRange(seed, i, 533, 0.6, 1.2),
      vy: (radial.y / l) * speed * randRange(seed, i, 534, 0.6, 1.2),
      vz: randRange(seed, i, 535, 40, 130),
      life: randRange(seed, i, 536, 0.14, 0.36),
      delay: 0,
    }));
  }
  const twinkles = [];
  for (let i = 0; i < 6; i += 1) {
    const theta = rand(seed, i, 541) * TAU;
    twinkles.push(Object.freeze({
      kind: "twinkle",
      start: Object.freeze({ ...ringPoint(ring, theta) }),
      delay: rand(seed, i, 542) * 0.16,
      life: randRange(seed, i, 543, 0.45, 0.68),
    }));
  }
  return Object.freeze({ sparks: Object.freeze(sparks), twinkles: Object.freeze(twinkles) });
}

/** Ballistic sparks + hanging twinkles thrown off the closing ring. */
function drawCueSparks(ctx, project, cues, age, seed) {
  for (const cue of cues.sparks) {
    const a = age - cue.delay;
    if (a <= 0 || a > cue.life) continue;
    const u = a / cue.life;
    const q = projectWorld(project, {
      x: cue.start.x + cue.vx * a,
      y: cue.start.y + cue.vy * a,
      z: Math.max(0, cue.start.z + cue.vz * a - 190 * a * a),
    });
    style(ctx, u < 0.35 ? WHITE : u < 0.7 ? SPARKS[1] : SPARKS[2], 1 - u * u);
    pixel(ctx, q.x, q.y);
    if (u < 0.2) glowPx(ctx, q.x, q.y, 3, SPARKS[1], 0.3);
  }
  for (let i = 0; i < cues.twinkles.length; i += 1) {
    const cue = cues.twinkles[i];
    const a = age - cue.delay;
    if (a <= 0 || a > cue.life) continue;
    const u = a / cue.life;
    const q = projectWorld(project, { x: cue.start.x, y: cue.start.y, z: cue.start.z + 3 * a });
    sparkle(ctx, q.x, q.y, u < 0.35 ? 2 : 1, u < 0.5 ? WHITE : RAMP[5], RAMP[3], 1 - u);
    if (rand(seed, i, 544) > 0.5) pixel(ctx, q.x + 1, q.y - 1);
  }
}

/** White comic star at the captured target hit point (attached to the target sprite). */
function drawHitImpact(ctx, project, world, age, seed, scale = 1) {
  const p = projectWorld(project, world);
  const flash = 1 - smooth(STOP, STOP + 0.08, age);
  if (flash > 0.02) {
    disc(ctx, p.x, p.y, 2 + 4 * flash * scale, WHITE, 0.9 * flash);
    glowPx(ctx, p.x, p.y, 18 + 8 * flash, RAMP[5], 0.5 * flash);
    glowPx(ctx, p.x, p.y, 9, WHITE, 0.6 * flash);
  }
  const pop = ease.outBack(clamp(age / 0.05)) * (1 - smooth(0.08, 0.3, age));
  if (pop > 0.03) {
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * TAU + rand(seed, i, 551) * 0.6;
      const len = (7 + rand(seed, i, 552) * 11) * pop * scale;
      const x1 = p.x + Math.cos(a) * len;
      const y1 = p.y + Math.sin(a) * len;
      beamPx(ctx, p.x + Math.cos(a) * 2, p.y + Math.sin(a) * 2, x1, y1, age < 0.06 ? 4 : 2, age < 0.06 ? WHITE : RAMP[5], pop);
      sparkle(ctx, x1, y1, 1, WHITE, RAMP[4], pop);
    }
    ellipseRing(ctx, p.x, p.y, 2 + 12 * ease.outCubic(clamp(age / 0.2)), (2 + 12 * ease.outCubic(clamp(age / 0.2))) * 0.85, age < 0.07 ? WHITE : RAMP[4], (1 - clamp(age / 0.2)) * 0.7);
  }
  // the crossed blade glint at the closure ("X" flare on the hit point)
  if (age < 0.1) {
    const k = 1 - age / 0.1;
    beamPx(ctx, p.x - 11, p.y - 6, p.x + 11, p.y + 6, 3, WHITE, 0.85 * k);
    beamPx(ctx, p.x - 11, p.y + 6, p.x + 11, p.y - 6, 3, WHITE, 0.85 * k);
  }
}

// ---- floor dust ---------------------------------------------------------------------------------
function drawFloorDust(ctx, project, feet, age, seed, strength = 1) {
  if (age < 0) return;
  const fade = (1 - smooth(0.5, 0.78, age)) * smooth(0, 0.03, age) * strength;
  if (fade <= 0.02) return;
  const radius = 4 + 9 * ease.outCubic(clamp(age / 0.3));
  groundDisc(ctx, project, feet, radius, {
    step: 2,
    alphaAt: (u) => 0.24 * fade * (1 - u),
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 561) > 0.5 ? DUST.dust : DUST.shade),
  });
  if (age < 0.36) {
    const k = age / 0.36;
    groundRing(ctx, project, feet, { radius: 4 + 15 * ease.outCubic(k), color: DUST.light, alpha: 0.35 * (1 - k) * strength, thickness: 1 });
  }
  for (let i = 0; i < 5; i += 1) {
    const life = randRange(seed, i, 562, 0.2, 0.5);
    const t0 = rand(seed, i, 563) * 0.08;
    const a = age - t0;
    if (a <= 0 || a > life) continue;
    const u = a / life;
    const ang = rand(seed, i, 564) * TAU;
    const d = 2 + rand(seed, i, 565) * 8;
    const q = projectWorld(project, { x: feet.x + Math.cos(ang) * d, y: feet.y + Math.sin(ang) * d, z: Math.max(0, 6 - 20 * a) });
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
  const ring = buildRing(resolveAnchor, facing);
  const cap = ring.cap;
  const cues = buildCueSparks(ring, seed);
  const items = [];

  // ---- ground layer: take-off dust and the closing floor scuff ----------------------------------
  items.push({
    id: "spin-takeoff-dust",
    layer: "ground",
    groundPoint: { x: cap.casterFeetStart.x, y: cap.casterFeetStart.y },
    capture: "caster.feet@0",
    draw(ctx, project) {
      drawFloorDust(ctx, project, { x: cap.casterFeetStart.x, y: cap.casterFeetStart.y, z: 0 }, time, seed, 1);
    },
  });
  if (time >= SW) {
    items.push({
      id: "spin-close-dust",
      layer: "ground",
      groundPoint: { x: cap.targetFeet.x, y: cap.targetFeet.y },
      capture: "target.feet@" + HIT,
      draw(ctx, project) {
        drawFloorDust(ctx, project, { x: cap.targetFeet.x, y: cap.targetFeet.y, z: 0 }, time - SW, seed, 1.15);
        // a faint heat ring left on the floor by the closed ring
        const age = time - SW;
        const k = clamp(age / 0.5);
        groundRing(ctx, project, cap.targetFeet, { radius: 6 + 16 * ease.outCubic(k), color: RAMP[4], alpha: (1 - k) * 0.35 });
      },
    });
  }

  // ---- world layer: the two halves of the waist ring (behind / in front of the caster) ----------
  items.push({
    id: "spin-ring-back",
    layer: "world",
    actor: "caster",
    relativeOrder: -1,
    ringCapture: "caster.hit@" + HIT + " + target.hit@" + HIT,
    draw(ctx, project) {
      drawRingHalf(ctx, project, ring, -1, time, seed);
    },
  });
  items.push({
    id: "spin-ring-front",
    layer: "world",
    actor: "caster",
    relativeOrder: 1,
    ringCapture: "caster.hit@" + HIT + " + target.hit@" + HIT,
    draw(ctx, project) {
      drawRingHalf(ctx, project, ring, 1, time, seed);
    },
  });

  // ---- world layer: sparks and twinkles thrown off the closing ring ------------------------------
  if (time >= SW) {
    items.push({
      id: "spin-cue-sparks",
      layer: "world",
      groundPoint: { x: cap.hit.x, y: cap.hit.y },
      draw(ctx, project) {
        drawCueSparks(ctx, project, cues, time - SW, seed);
      },
    });
  }

  // ---- world layer: the captured chest impact (attached to the target sprite) -------------------
  const age = time - HIT;
  if (age >= 0 && age < 0.42) {
    items.push({
      id: "spin-impact",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
      capture: "target.hit@" + HIT,
      draw(ctx, project) {
        drawHitImpact(ctx, project, cap.hit, age, seed, 1);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx spin-slash, MIT) for the horizontal reference canvas. */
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
    spin: SW,
    flare: FLARE,
    hit: HIT,
    hitStop: STOP,
    traceDelay: TRACE_DELAY,
    traceLife: TRACE_LIFE,
    traceEnd: SW + TRACE_DELAY + TRACE_LIFE,
    duration: DURATION,
    tilt: TILT,
    targetGap: GAP,
    knockback: KNOCKBACK,
  }),
  targetMoveAt,
  capture,
  buildRing,
  ringPoint,
  turnAt,
  headAngle,
  passedAt,
  buildCueSparks,
  /** The near/far ring ramps (acceptance tests count their pixels around the ring). */
  ringRamp: Object.freeze(RAMP.slice()),
  dimRamp: Object.freeze(DIM.slice()),
  /** Ring telemetry: captured centre/radius, the pass-through point at theta=0, z range, facing-relative reads. */
  ringGeometry(resolveAnchor, facing = EAST) {
    const ring = buildRing(resolveAnchor, facing);
    const samples = [];
    for (let i = 0; i <= 48; i += 1) samples.push(ringPoint(ring, (i / 48) * TAU));
    const pass = ringPoint(ring, 0);
    return {
      ring,
      center: { ...ring.center },
      waist: { ...ring.cap.waist },
      hit: { ...ring.cap.hit },
      targetFeet: { ...ring.cap.targetFeet },
      radius: ring.R,
      passPoint: pass,
      passError: Math.hypot(pass.x - ring.cap.hit.x, pass.y - ring.cap.hit.y),
      minZ: Math.min(...samples.map((point) => point.z)),
      maxZ: Math.max(...samples.map((point) => point.z)),
      centerXY: { x: ring.center.x, y: ring.center.y },
      waistXY: { x: ring.cap.waist.x, y: ring.cap.waist.y },
      hitGround: { x: ring.cap.hit.x, y: ring.cap.hit.y, z: 0 },
    };
  },
  /** The width of the swept arc at a given time (radians) and the fraction of the turn. */
  sweepAt(t) {
    return { fraction: turnAt(t), angle: headAngle(t), closed: turnAt(t) >= 1 };
  },
  /** Cue sparks/twinkles captured once from the ring at the close beat. */
  cueCounts(resolveAnchor, facing = EAST, seed = defaultSeed) {
    const cues = buildCueSparks(buildRing(resolveAnchor, facing), seed);
    return { sparks: cues.sparks.length, twinkles: cues.twinkles.length };
  },
  /** Foot positions over time along a facing (for knock-back / staging assertions). */
  positions(t, facing = EAST) {
    return { caster: { ...START, z: 0 }, target: targetMoveAt(t, { facing }) };
  },
});