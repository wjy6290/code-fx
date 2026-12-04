// Sample — Pixelfx projectiles/laser-bolt, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/laser-bolt.js` at 5294518c (MIT; vendored copy in
// ../vendor/pixelfx/, provenance there). Beats kept: a white-hot core inside a rounded head, red bands around it
// tapering back to a thread, pulses racing down the bolt, sparks spiralling round the core, and a tail that
// shimmers apart into wavering dashes cooling behind it. The original is a 0.5 s *loop* at 30 fps.
//
// Oblique rebuild:
//   * N = 3 bolts share one pair of fixed-time anchors (caster hand at LAUNCH_T = 0 s, target hit at HIT_T =
//     0.5 s). Bolt k's local phase is `local = ((tt + k*D/N) % D)`; local 0 -> D carries it launch -> hit with a
//     small world-z arc. The anchors are queried once at those fixed times, so any t rebuilds the identical path;
//   * the target is staged along the selected ground facing (`scene.target.moveAt`), so the bolt stream rotates
//     through all eight directions;
//   * the bolt body is a camera-facing sprite oriented to the *projected* flight direction: the banded body, the
//     travelling pulse (a function of the loop phase) and the spiralling sparks all rotate with it;
//   * the shimmering tail dashes are shed at fixed path fractions in world space — they never follow the current
//     bolt position, only their brightness/waver follows the phase;
//   * the seam is covered symmetrically: a bolt is born in a red muzzle flash at the hand and the previous bolt's
//     arrival pops a small star on the target, both windows symmetric around the wrap so the frames either side of
//     the seam stay almost identical.

import { TAU, clamp, fitPalette, lerp, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import {
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  projectWorld,
  px,
  sparkle,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/projectiles/laser-bolt.js";

export const id = "laser-bolt";
export const name = "激光弹";
export const referenceEffectId = "pixelfx:projectiles/laser-bolt";
export const duration = 0.5; // upstream meta.duration (0.5 s loop), unchanged
export const loop = true;
export const defaultSeed = 2;
export const description = "三发错相激光弹循环飞行：白热芯圆头 + 红环带 + 行进脉冲 + 螺旋火星，尾端虚线在世界空间抖动冷却；出膛红闪/命中星芒掩盖循环接缝；飞行方向随八方向 facing 旋转，0.5s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.02, label: "枪口红闪（手部）" },
  { t: 0.1, label: "白热芯圆头出膛" },
  { t: 0.22, label: "行进脉冲" },
  { t: 0.36, label: "尾端虚线冷却" },
  { t: 0.47, label: "命中星芒" },
]);

// ---- loop timing ---------------------------------------------------------------------------------
const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);
const N = 3;
const PHASE_STEP = DUR / N; // ~0.1667 s between bolts

// ---- fixed-time capture --------------------------------------------------------------------------
const LAUNCH_T = 0;
const HIT_T = DUR;
const RANGE = 80;
const ARC = 3.2;
const BODY_LEN = 26; // design px from the rounded head back to the thread end
const SHED_SLOTS = 44;
const TAIL_LIFE = 0.118; // < D/N = 0.1667 s: dashes fade before the next bolt's dashes arrive
const SEAM_HALF = (DUR / N) * 0.42;
const MUZZLE_WIN = SEAM_HALF * 2;
const HIT_WIN = SEAM_HALF * 2;

const CASTER_FOOT = Object.freeze({ x: -70, y: 34 });
const EAST = Object.freeze({ x: 1, y: 0 });
const WHITE = "#ffffff";
const INK = "#0b0a10";

// upstream palette, resampled
const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#2a0610", "#5c0d1c", "#9a1428", "#d8243a", "#ff4d5e", "#ff8a94", "#ffd0d4", "#ffffff"];
const C = fitPalette(REF_PALETTE, 8);

const normalize = (facing) => {
  const x = Number(facing?.x ?? 1);
  const y = Number(facing?.y ?? 0);
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
};
const rightOf = (facing) => ({ x: -facing.y, y: facing.x });

// ---- fallbacks -----------------------------------------------------------------------------------
function fallbackFoot(actor, facing) {
  const f = normalize(facing);
  if (actor === "target") return { x: CASTER_FOOT.x + f.x * RANGE, y: CASTER_FOOT.y + f.y * RANGE, z: 0 };
  return { x: CASTER_FOOT.x, y: CASTER_FOOT.y, z: 0 };
}
function fallbackAnchor(actor, hook, facing) {
  const f = normalize(facing);
  const right = rightOf(f);
  const feet = fallbackFoot(actor, f);
  if (hook === "feet") return feet;
  if (actor === "caster" && hook === "hand") {
    return { x: feet.x + f.x * 5.6 + right.x * 2.4, y: feet.y + f.y * 5.6 + right.y * 2.4, z: 16.2 };
  }
  return { x: feet.x - f.x * 1.2, y: feet.y - f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, facing));

// ---- sample scene: stage the target along the selected ground facing ------------------------------
export function targetMoveAt(t, { facing } = {}) {
  const f = normalize(facing);
  return { x: CASTER_FOOT.x + f.x * RANGE, y: CASTER_FOOT.y + f.y * RANGE, z: 0 };
}
export const scene = Object.freeze({ target: Object.freeze({ moveAt: targetMoveAt }) });

// ---- fixed-time capture --------------------------------------------------------------------------
export function castAnchors(resolveAnchor, facing = EAST) {
  const f = normalize(facing);
  return Object.freeze({
    launch: Object.freeze(queryAnchor(resolveAnchor, "caster", "hand", LAUNCH_T, f)),
    hit: Object.freeze(queryAnchor(resolveAnchor, "target", "hit", HIT_T, f)),
    targetFeet: Object.freeze(queryAnchor(resolveAnchor, "target", "feet", HIT_T, f)),
  });
}

/** Loop-safe frame time: whole ms, reduced modulo the cycle. */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

/** World point at path fraction p in [0, 1] (fixed for a given p). */
export function pathAt(anchors, p) {
  const u = clamp(p, 0, 1);
  return {
    x: lerp(anchors.launch.x, anchors.hit.x, u),
    y: lerp(anchors.launch.y, anchors.hit.y, u),
    z: lerp(anchors.launch.z, anchors.hit.z, u) + ARC * Math.sin(Math.PI * u),
  };
}

/** Flight state of one bolt at instance-local seconds. */
export function flightAt(anchors, local) {
  const p = clamp(local / DUR, 0, 1);
  const world = pathAt(anchors, p);
  return { p, local: clamp(local, 0, DUR), world, ground: { x: world.x, y: world.y } };
}

/** Screen heading of the flight (the projected direction the bolt sprite is oriented to). */
export function screenHeading(project, anchors, local) {
  const p = clamp(local / DUR, 0, 1);
  let p0 = clamp(p - 0.012, 0, 1);
  let p1 = clamp(p + 0.012, 0, 1);
  if (p1 - p0 < 1e-9) {
    p0 = 0;
    p1 = 0.02;
  }
  const a = projectWorld(project, pathAt(anchors, p0));
  const b = projectWorld(project, pathAt(anchors, p1));
  if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) return 0;
  return Math.atan2(b.y - a.y, b.x - a.x);
}

const localOf = (time, k) => (time + k * PHASE_STEP) % DUR;

/** Signed distance of an instance-local phase to the loop wrap (symmetric flash/burst windows). */
export function seamOffsetOf(local) {
  return local <= DUR / 2 ? local : local - DUR;
}
export function seamOf(local) {
  const offset = seamOffsetOf(local);
  const q = clamp(1 - Math.abs(offset) / SEAM_HALF, 0, 1);
  return { offset, q, active: q > 0, age: Math.max(0, offset) };
}

/** The N bolts at loop time `time`. */
export function instancesAt(t, { resolveAnchor, facing = EAST, project = null } = {}) {
  const { time } = loopTime(t);
  const anchors = castAnchors(resolveAnchor, facing);
  const list = [];
  for (let k = 0; k < N; k += 1) {
    const local = localOf(time, k);
    const flight = flightAt(anchors, local);
    const seam = seamOf(local);
    const entry = {
      k,
      local,
      p: flight.p,
      world: flight.world,
      ground: flight.ground,
      seamOffset: seam.offset,
      seamQ: seam.q,
      seamAge: seam.age,
    };
    if (typeof project === "function") {
      const angle = screenHeading(project, anchors, local);
      entry.heading = angle;
      entry.headingVector = { x: Math.cos(angle), y: Math.sin(angle) };
    }
    list.push(entry);
  }
  return list;
}

/** The bolt nearest the wrap as a seam descriptor {k, local, offset, q, age}, or null outside its window. */
export function seamInstanceOf(instances) {
  let best = null;
  for (const instance of instances) if (!best || instance.seamQ > best.seamQ) best = instance;
  if (!best || !(best.seamQ > 0)) return null;
  return { k: best.k, local: best.local, offset: best.seamOffset, q: best.seamQ, age: best.seamAge };
}

/** Seconds since the most recent bolt passed path fraction q. */
export function shedAgeAt(time, q) {
  let age = DUR;
  for (let k = 0; k < N; k += 1) {
    let a = localOf(time, k) - q * DUR;
    if (a < 0) a += DUR;
    if (a < age) age = a;
  }
  return age;
}

/**
 * The shimmering tail dashes visible at loop time `time`. Each dash is anchored at a *fixed* path fraction, so its
 * world anchor never depends on the frame time; only the waver/brightness follows the phase.
 */
export function shedAt(anchors, time, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const ph = time / DUR;
  const out = [];
  for (let j = 0; j < SHED_SLOTS; j += 1) {
    const q = (j + 0.5) / SHED_SLOTS;
    const age = shedAgeAt(time, q);
    if (age > TAIL_LIFE) continue;
    const u = age / TAIL_LIFE;
    // the cold end breaks into dashes and flickers (upstream: the tail shimmers apart)
    if (u > 0.55 && rand(S, Math.floor(q * 97), Math.floor(ph * 30) + 31) < (u - 0.55) * 1.7) continue;
    const anchor = pathAt(anchors, q);
    const waver = Math.sin(q * 25 + ph * TAU * 2) * (0.5 + u * 1.7) + randRange(S, j, 32, -0.5, 0.5) * u;
    out.push({ j, q, age, u, anchor, world: anchor, waver, alpha: (1 - u) * 0.9 });
  }
  return out;
}

/** Convenience wrapper (test/debug): capture the anchors at fixed times, then list the tail dashes. */
export function trailAt({ resolveAnchor, t, facing = EAST, seed = defaultSeed } = {}) {
  const { time } = loopTime(t);
  return shedAt(castAnchors(resolveAnchor, facing), time, seed);
}

/** Pure telemetry: anchors, bolts, the shed tail dashes and the two seam-covering flashes. */
export function stateAt({ resolveAnchor, t, facing = EAST, project = null, seed = defaultSeed } = {}) {
  const { time, phase } = loopTime(t);
  const anchors = castAnchors(resolveAnchor, facing);
  const instances = instancesAt(t, { resolveAnchor, facing, project });
  const seam = seamInstanceOf(instances);
  return {
    t: time,
    phase,
    anchors,
    instances,
    shed: shedAt(anchors, time, seed),
    muzzleInstance: seam,
    hitInstance: seam,
  };
}

// ---- drawing: the banded bolt (camera-facing, rotated to the projected flight direction) ----------
/** Half width of the banded body at distance d behind the nose (the rounded head is inside this profile). */
export function bodyHalfWidth(d) {
  const u = clamp(d / BODY_LEN, 0, 1);
  const head = d < 3 ? Math.sqrt(Math.max(0, 1 - ((3 - d) / 3) ** 2)) : 1;
  return (3.4 * Math.pow(1 - u, 0.9) + 0.5) * head;
}

/** The travelling pulse positions (distance behind the nose) at loop phase `ph`; they run back down the bolt. */
export function pulseAt(ph) {
  const out = [];
  const p = ((ph % 1) + 1) % 1;
  for (let m = 0; m < 6; m += 1) {
    const d = (3 * p + m) / 0.05;
    if (d >= 0 && d <= BODY_LEN) out.push(d);
  }
  return out;
}

/**
 * One bolt, nose at local d = 0 and body tapering back along local -x, rotated to `heading`. The banded body,
 * the travelling pulse and the spiralling sparks are all local-space so the whole bolt turns with the heading.
 */
function drawBoltBody(ctx, cx, cy, heading, local, seed, alpha) {
  const ph = local / DUR;
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  const at = (d, s) => ({ x: cx - cos * d - sin * s, y: cy - sin * d + cos * s });
  // barrel glow along the bolt
  glowPx(ctx, cx, cy, 14, C[3], 0.34 * alpha);
  glowPx(ctx, cx, cy, 6, C[5], 0.28 * alpha);
  // bands: thickest just behind the rounded head, tapering back to a thread
  for (let d = 0; d <= BODY_LEN; d += 1) {
    const u = d / BODY_LEN;
    const w = bodyHalfWidth(d) * (1 + 0.08 * Math.sin(d * 0.9 - ph * TAU * 4));
    const half = Math.max(0, Math.floor(w));
    for (let s = -half; s <= half; s += 1) {
      const v = w > 0 ? Math.abs(s) / w : 0;
      // the edge breaks up a little as the light shimmers
      if (v > 1 && (u > 0.5 || rand(seed, d, Math.floor(ph * 30) + 7) > 0.6)) continue;
      const pulse = ((d * 0.05 - ph * 3) % 1 + 1) % 1 < 0.12 ? 1 : 0;
      let lvl;
      if (v < 0.22) lvl = u < 0.6 ? 7 : 6;
      else if (v < 0.45) lvl = 6 - (u > 0.5 ? 1 : 0);
      else if (v < 0.72) lvl = 4;
      else lvl = v <= 1 ? 3 : 2;
      const color = C[Math.max(0, Math.min(7, lvl + (v < 0.72 ? pulse : 0)))];
      const pt = at(d, s);
      px(ctx, pt.x, pt.y, color, alpha);
    }
  }
  // the rounded head's glint, flickering
  const g = 0.75 + 0.25 * Math.sin(ph * TAU * 2);
  sparkle(ctx, cx, cy, 2 + Math.round(g * 2), C[6], C[4], 0.55 * alpha);
  const nose = at(-1, 0);
  px(ctx, nose.x, nose.y, WHITE, 0.98 * alpha);
  // sparks spiralling round the core, a bright one on the near side and a dim one behind
  for (const side of [0, Math.PI]) {
    for (let d = 2; d < BODY_LEN * 0.7; d += 1) {
      const a = d * 0.45 - ph * TAU * 3 + side;
      if (Math.cos(a) <= 0.3) continue;
      const s = 0.5 + Math.sin(a) * (2.2 * (1 - d / BODY_LEN) + 0.6);
      const pt = at(d, s);
      px(ctx, pt.x, pt.y, Math.cos(a) > 0.8 ? WHITE : C[6], alpha * (0.75 + 0.25 * Math.cos(a)));
    }
  }
}

/** The shimmering tail dashes, wavering about the fixed path anchors. */
function drawTail(ctx, project, anchors, time, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const dashes = shedAt(anchors, time, S);
  for (const dash of dashes) {
    const p = projectWorld(project, dash.anchor);
    const ahead = projectWorld(project, pathAt(anchors, Math.min(1, dash.q + 0.02)));
    let tx = ahead.x - p.x;
    let ty = ahead.y - p.y;
    const tlen = Math.hypot(tx, ty) || 1;
    tx /= tlen;
    ty /= tlen;
    const len = (2.5 + 4 * (1 - dash.u)) * (1 - dash.u * 0.35);
    const x0 = p.x - ty * dash.waver;
    const y0 = p.y + tx * dash.waver;
    linePx(ctx, x0, y0, x0 - tx * len, y0 - ty * len, dash.u < 0.3 ? C[5] : dash.u < 0.6 ? C[4] : C[3], dash.alpha);
    if (dash.u < 0.4) glowPx(ctx, x0 - tx * len * 0.5, y0 - ty * len * 0.5, 3, C[4], 0.14 * (1 - dash.u));
  }
}

// ---- drawing: muzzle flash / hit star ------------------------------------------------------------
function drawMuzzle(ctx, project, anchors, seam, seed) {
  const k = seam.q;
  if (k <= 0.01) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, anchors.launch);
  const prev = projectWorld(project, pathAt(anchors, 0.03));
  const aim = Math.atan2(p.y - prev.y, p.x - prev.x);
  const a = k * k;
  disc(ctx, p.x, p.y, 1 + 1.8 * a, WHITE, 0.95 * a);
  glowPx(ctx, p.x, p.y, 11 + 13 * k, C[4], 0.32 * a);
  glowPx(ctx, p.x, p.y, 5 + 5 * k, C[6], 0.34 * a);
  sparkle(ctx, p.x, p.y, 1 + Math.round(3 * k), WHITE, C[5], 0.75 * a);
  if (seam.offset < 0) return;
  const age = seam.age;
  for (let i = 0; i < 6; i += 1) {
    const ang = aim + randRange(S, i, 51, -0.5, 0.5);
    const sp = randRange(S, i, 52, 40, 130);
    px(ctx, p.x + Math.cos(ang) * sp * age, p.y + Math.sin(ang) * sp * age * 0.7 + 30 * age * age, i % 2 ? WHITE : C[5], a * (1 - age / MUZZLE_WIN));
  }
}

function drawHitStar(ctx, project, anchors, seam, seed) {
  const k = seam.q;
  if (k <= 0.01) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, anchors.hit);
  const prev = projectWorld(project, pathAt(anchors, 0.96));
  const aim = Math.atan2(p.y - prev.y, p.x - prev.x);
  const a = Math.pow(k, 0.85);
  const age = seam.age;
  disc(ctx, p.x, p.y, 1.2 + 2.6 * a, WHITE, 0.95 * a);
  glowPx(ctx, p.x, p.y, 11 + 14 * a, C[3], 0.34 * a);
  glowPx(ctx, p.x, p.y, 5 + 5 * a, C[6], 0.36 * a);
  // a sharp four-point star along the blow plus two short cross arms
  const rays = [
    { ang: aim, len: 8 + 5 * a, col: WHITE },
    { ang: aim + Math.PI, len: 4 + 2 * a, col: C[5] },
    { ang: aim - Math.PI / 2, len: 3.5 + 2 * a, col: C[6] },
    { ang: aim + Math.PI / 2, len: 3.5 + 2 * a, col: C[6] },
    { ang: aim - Math.PI / 4, len: 2.5 + 1.5 * a, col: C[4] },
  ];
  for (const ray of rays) {
    linePx(ctx, p.x + Math.cos(ray.ang) * 1.3, p.y + Math.sin(ray.ang) * 1.3, p.x + Math.cos(ray.ang) * ray.len * 1.8, p.y + Math.sin(ray.ang) * ray.len * 1.8, ray.col, a);
  }
  ellipseRing(ctx, p.x, p.y, 3 + 9 * (1 - k), (3 + 9 * (1 - k)) * 0.7, C[5], a * 0.6);
  if (seam.offset < 0) return;
  for (let i = 0; i < 8; i += 1) {
    const life = randRange(S, i, 61, 0.22, 0.85);
    if (age > life) continue;
    const u = age / life;
    const ang = aim + randRange(S, i, 62, -0.9, 0.9);
    const sp = randRange(S, i, 63, 50, 150);
    const x = p.x + Math.cos(ang) * sp * age;
    const y = p.y + Math.sin(ang) * sp * age - randRange(S, i, 64, 10, 36) * age + 170 * age * age;
    px(ctx, x, y, u < 0.3 ? WHITE : u < 0.65 ? C[5] : C[3], a * (1 - u));
  }
}

// ---- sample contract -----------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { time } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalize(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const anchors = castAnchors(resolveAnchor, facing);
  const instances = instancesAt(t, { resolveAnchor, facing });
  const seam = seamInstanceOf(instances);
  const mid = { x: (anchors.launch.x + anchors.hit.x) / 2, y: (anchors.launch.y + anchors.hit.y) / 2 };
  const items = [];

  // ---- ground: shadow + a red light pool under each bolt ------------------------------------
  items.push({
    id: "laser-ground",
    layer: "ground",
    groundPoint: mid,
    draw(ctx, project) {
      for (const instance of instances) {
        const z = instance.world.z;
        const shrink = clamp(1 - (z - anchors.hit.z) / 70, 0.45, 1);
        groundDisc(ctx, project, instance.ground, 2.4 + 3.4 * shrink, {
          step: 1,
          alphaAt: (u) => 0.32 * shrink * (1 - u * 0.6),
          colorAt: () => INK,
        });
        groundDisc(ctx, project, instance.ground, 7 + 5 * shrink, {
          step: 2,
          alphaAt: (u) => 0.12 * shrink * (1 - u) * (1 - u),
          colorAt: () => C[2],
        });
      }
      if (seam) {
        const k = seam.q;
        groundRing(ctx, project, anchors.targetFeet, { radius: 3 + 9 * (1 - k), color: C[3], alpha: 0.3 * k });
        groundDisc(ctx, project, anchors.targetFeet, 5 + 7 * (1 - k), {
          step: 2,
          alphaAt: (u) => 0.12 * k * (1 - u),
          colorAt: () => C[2],
        });
      }
    },
  });

  // ---- world: the shimmering tail dashes (fixed world anchors) -------------------------------
  items.push({
    id: "laser-tail",
    layer: "world",
    groundPoint: mid,
    draw(ctx, project) {
      drawTail(ctx, project, anchors, time, seed);
    },
  });

  // ---- world: the bolts ----------------------------------------------------------------------
  for (const instance of instances) {
    items.push({
      id: `laser-flight-${instance.k}`,
      layer: "world",
      groundPoint: instance.ground,
      draw(ctx, project) {
        const p = projectWorld(project, instance.world);
        const heading = screenHeading(project, anchors, instance.local);
        const spawn = smooth(0, 0.028 * DUR, instance.local);
        const arrival = 1 - smooth(DUR * 0.97, DUR, instance.local) * 0.6;
        drawBoltBody(ctx, p.x, p.y, heading, instance.local, seed, spawn * arrival);
      },
    });
  }

  // ---- muzzle flash + hit star, both symmetric around the wrap -------------------------------
  if (seam) {
    items.push({
      id: "laser-muzzle-flash",
      layer: "world",
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawMuzzle(ctx, project, anchors, seam, seed);
      },
    });
    items.push({
      id: "laser-hit-star",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawHitStar(ctx, project, anchors, seam, seed);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx projectiles/laser-bolt, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "sky",
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    instances: N,
    phaseStep: PHASE_STEP,
    launchT: LAUNCH_T,
    hitT: HIT_T,
    range: RANGE,
    arc: ARC,
    bodyLength: BODY_LEN,
    shedSlots: SHED_SLOTS,
    tailLife: TAIL_LIFE,
    seamHalf: SEAM_HALF,
    muzzleWin: MUZZLE_WIN,
    hitWin: HIT_WIN,
  }),
  loopTime,
  castAnchors,
  pathAt,
  flightAt,
  screenHeading,
  bodyAngleAt: screenHeading,
  bodyHalfWidth,
  pulseAt,
  seamOffsetOf,
  seamOf,
  seamInstanceOf,
  shedAgeAt,
  shedAt,
  trailAt,
  instancesAt,
  stateAt,
  targetMoveAt,
  palettes: Object.freeze({ laser: C }),
});