// Sample — Pixelfx projectiles/arrow, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/arrow.js` at 5294518c (vendored copy, MIT; see
// ../vendor/pixelfx/PROVENANCE.md). Beats kept: a steel broadhead catching the light, a lit wooden shaft, the
// fletching fluttering through three poses, air streaks peeling off the head and little eddies spinning off the
// feathers. The original is a 0.6 s *loop* of one arrow crossing the frame, drawn horizontally at 30 fps.
//
// Oblique rebuild:
//   * the transverse flight becomes a real 3D path through the ground plane: N = 3 staggered instances share one
//     pair of fixed-time anchors — the caster hand at LAUNCH_T = 0 s and the target's hit point at HIT_T = 0.6 s.
//     Instance k's local phase is `local = ((tt + k*D/N) % D)`; while local runs 0 -> D its world point walks
//     launch -> hit with its own world-z arc. Those two anchor queries never depend on the current frame, so any t
//     rebuilds the identical path (jump-to-time is exact) and a caster that walks later cannot bend a shot;
//   * the target is staged along the selected ground facing (`scene.target.moveAt`: caster foot + facing*80), so
//     the flight direction rotates through all eight directions instead of always aiming at the built-in target;
//   * the body is a camera-facing sprite: the shaft/head/fletching are rotated to the *projected* flight direction
//     (`orientedSprite` for the fletching cluster, a clean Bresenham shaft), never drawn as a screen-horizontal
//     sprite;
//   * the air streaks are shed at fixed path fractions and stay exactly where they were shed (only their brightness
//     follows the path phase), and the little feather eddies are a periodic function of the instance phase;
//   * the loop seam has no visible pop: each instance is born inside a muzzle/release flash at the hand (local ~ 0)
//     and the shot that just landed pops a small cross-flare + dust at the hit point (the same instant), and with
//     N evenly staggered instances exactly one muzzle flash and one hit burst exist at every frame.

import { TAU, clamp, fitPalette, lerp, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import {
  disc,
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
import * as original from "../vendor/pixelfx/src/fx/projectiles/arrow.js";

export const id = "arrow";
export const name = "箭矢飞行";
export const referenceEffectId = "pixelfx:projectiles/arrow";
export const duration = 0.6; // upstream meta.duration (0.6 s loop), unchanged
export const loop = true;
export const defaultSeed = 3;
export const description = "三支错相箭矢循环飞行：钢箭头/受光木杆/三姿抖动的尾羽 + 世界空间空气流线与羽涡，手部出膛闪光/命中点小爆掩盖循环接缝；飞行方向随八方向 facing 旋转，0.6s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.04, label: "出膛闪光（手部）" },
  { t: 0.18, label: "第一支飞行中段" },
  { t: 0.4, label: "空气流线拉开" },
  { t: 0.52, label: "命中点小爆" },
  { t: 0.58, label: "循环接缝前" },
]);

// ---- loop timing ---------------------------------------------------------------------------------
const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);
const N = 3; // staggered arrow instances
const PHASE_STEP = DUR / N; // 0.2 s between one arrow and the next

// ---- fixed-time capture --------------------------------------------------------------------------
const LAUNCH_T = 0; // caster hand, queried once at this fixed time
const HIT_T = DUR; // target hit point, queried once at this fixed time
const RANGE = 80; // world units the staged target stands ahead of the caster foot
const ARC = 5; // world-z of the mid-flight arc (the original flies level; a small arc reads better here)
const TRAIL_SLOTS = 30; // air-streak samples along the path
const TRAIL_LIFE = 0.125; // seconds of loop time a shed streak survives (< D/N: gaps between arrows)
const SEAM_HALF = (DUR / N) * 0.42; // flash/burst window is symmetric around the wrap: no one-sided pop at the seam
const MUZZLE_WIN = SEAM_HALF * 2; // report-only: the full width of the birth/death window
const HIT_WIN = SEAM_HALF * 2;

const CASTER_FOOT = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot (BATCH1 contract section 5)
const EAST = Object.freeze({ x: 1, y: 0 });
const WHITE = "#ffffff";
const INK = "#0b0a10";

// upstream palettes, resampled to the ramps this rebuild uses
const REF_FLETCH = Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : ["#7a1f2c", "#b8323c", "#e8e2d6", "#ffffff"];
const REF_WOOD = Array.isArray(original.meta.options?.wood) ? original.meta.options.wood : ["#3a2414", "#6e4422", "#a8723c", "#d8a868"];
const REF_STEEL = Array.isArray(original.meta.options?.steel) ? original.meta.options.steel : ["#2e3648", "#5a6680", "#9aa6ba", "#dfe7f2"];
const FLETCH = fitPalette(REF_FLETCH, 4);
const WOOD = fitPalette(REF_WOOD, 4);
const STEEL = fitPalette(REF_STEEL, 4);
const WIND = typeof original.meta.options?.wind === "string" ? original.meta.options.wind : "#b8c8e8";
const WIND_DIM = "#2a2540";

const normalize = (facing) => {
  const x = Number(facing?.x ?? 1);
  const y = Number(facing?.y ?? 0);
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
};
const rightOf = (facing) => ({ x: -facing.y, y: facing.x });

// ---- fallbacks: frameAt without a host resolver still paints a stable frame ------------------------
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
  // the staged target always faces the caster, so its chest marker sits toward the caster.
  return { x: feet.x - f.x * 1.2, y: feet.y - f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, facing));

// ---- sample scene: stage the target along the selected ground facing ------------------------------
/** The target stands this far ahead of the caster foot, always on the selected facing ray. */
export function targetMoveAt(t, { facing } = {}) {
  const f = normalize(facing);
  return { x: CASTER_FOOT.x + f.x * RANGE, y: CASTER_FOOT.y + f.y * RANGE, z: 0 };
}
export const scene = Object.freeze({ target: Object.freeze({ moveAt: targetMoveAt }) });

// ---- fixed-time capture --------------------------------------------------------------------------
/**
 * Everything the loop commits to, queried once at the fixed launch / hit times: the hand every arrow leaves
 * (LAUNCH_T) and the target's hit point plus feet (HIT_T). Because the times are fixed, every frame rebuilds the
 * identical path and the flight direction follows the selected facing (the staged target rotates with it).
 */
export function castAnchors(resolveAnchor, facing = EAST) {
  const f = normalize(facing);
  return Object.freeze({
    launch: Object.freeze(queryAnchor(resolveAnchor, "caster", "hand", LAUNCH_T, f)),
    hit: Object.freeze(queryAnchor(resolveAnchor, "target", "hit", HIT_T, f)),
    targetFeet: Object.freeze(queryAnchor(resolveAnchor, "target", "feet", HIT_T, f)),
  });
}

/** Loop-safe frame time: quantised to whole ms, reduced modulo the cycle. frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

/** World point at path fraction p in [0, 1] (p = 0 launch hand, p = 1 hit point). Fixed for a given p. */
export function pathAt(anchors, p) {
  const u = clamp(p, 0, 1);
  return {
    x: lerp(anchors.launch.x, anchors.hit.x, u),
    y: lerp(anchors.launch.y, anchors.hit.y, u),
    z: lerp(anchors.launch.z, anchors.hit.z, u) + ARC * Math.sin(Math.PI * u),
  };
}

/** Arrow flight state at instance-local seconds `local` in [0, D). */
export function flightAt(anchors, local) {
  const p = clamp(local / DUR, 0, 1);
  const world = pathAt(anchors, p);
  return { p, local: clamp(local, 0, DUR), world, ground: { x: world.x, y: world.y } };
}

/** Screen heading of the flight at instance-local `local` (the projected direction the sprite must face). */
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

/** Loop phase of instance k at loop time `time` (the staggered local phase). */
const localOf = (time, k) => (time + k * PHASE_STEP) % DUR;

/**
 * Signed distance of an instance-local phase to the loop wrap: + just after the spawn/impact beat, - just before
 * it. The muzzle flash and the hit burst are symmetric functions of this offset, so the frames either side of the
 * seam (D - eps and eps) are almost identical — the loop has no one-sided pop.
 */
export function seamOffsetOf(local) {
  return local <= DUR / 2 ? local : local - DUR;
}

/** Seam window state of one instance: signed offset, symmetric intensity q in [0,1], post-impact age. */
export function seamOf(local) {
  const offset = seamOffsetOf(local);
  const q = clamp(1 - Math.abs(offset) / SEAM_HALF, 0, 1);
  return { offset, q, active: q > 0, age: Math.max(0, offset) };
}

/** The N instances at loop time `time`: local phase, path fraction, world point and ground point. */
export function instancesAt(t, { resolveAnchor, facing = EAST, project = null } = {}) {
  const { time, phase } = loopTime(t);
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

/** The instance nearest the wrap as a seam descriptor {k, local, offset, q, age}, or null outside its window. */
export function seamInstanceOf(instances) {
  let best = null;
  for (const instance of instances) if (!best || instance.seamQ > best.seamQ) best = instance;
  if (!best || !(best.seamQ > 0)) return null;
  return { k: best.k, local: best.local, offset: best.seamOffset, q: best.seamQ, age: best.seamAge };
}

/** Pure telemetry: the committed anchors, every instance and the two seam-covering bursts at t. */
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
    trail: trailSlotsAt(anchors, time, seed),
    muzzleInstance: seam,
    hitInstance: seam,
  };
}

// ---- world-space air streaks (shed at fixed path fractions, they never follow the arrow) -----------
/** "Freshness" of the air at path fraction q: seconds since the most recent arrow passed it. */
export function trailAgeAt(time, q) {
  let age = DUR;
  for (let k = 0; k < N; k += 1) {
    let a = localOf(time, k) - q * DUR;
    if (a < 0) a += DUR;
    if (a < age) age = a;
  }
  return age;
}

/**
 * The air streaks visible at loop time `time` for already-captured anchors. Each slot sits at a *fixed* path
 * fraction q, so its world point depends only on the anchors and q — never on the frame time; only its age (and
 * therefore brightness) follows the phase. Evaluating a later frame never moves a streak already shed.
 */
export function trailSlotsAt(anchors, time, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let j = 0; j < TRAIL_SLOTS; j += 1) {
    const q = (j + 0.5) / TRAIL_SLOTS;
    const age = trailAgeAt(time, q);
    if (age > TRAIL_LIFE) continue;
    const world = pathAt(anchors, q);
    const wiggle = randRange(S, j, 1, -0.45, 0.45) * (0.4 + 0.6 * (age / TRAIL_LIFE));
    out.push({ j, q, age, world, wiggle, drift: randRange(S, j, 2, -0.5, 0.5) });
  }
  return out;
}

/** Convenience wrapper (test/debug): capture the anchors at fixed times, then return the visible air streaks. */
export function trailAt({ resolveAnchor, t, facing = EAST, seed = defaultSeed } = {}) {
  const { time } = loopTime(t);
  const anchors = castAnchors(resolveAnchor, facing);
  return trailSlotsAt(anchors, time, seed);
}

// ---- drawing: the arrow body (camera-facing, rotated to the projected flight direction) -----------
/** Fletching pose index: the three upstream poses flutter faster than the frame rate can quite catch. */
const fletchPose = (local, seed) => Math.floor(rand(seed, Math.floor(local * 30 + 1e-6), 21) * 3);

/**
 * One arrow, nose at local +x, rotated to `angle` (the projected flight direction). The shaft is a clean
 * Bresenham line so rotated arrows stay solid; the broadhead and the fluttering fletching are pixel clusters.
 */
function drawArrowBody(ctx, x, y, angle, local, seed, alpha) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const pose = fletchPose(local, seed);
  const at = (d, s) => ({ x: Math.round(x + cos * d - sin * s), y: Math.round(y + sin * d + cos * s) });
  const shaft = { a: at(-9, 0), b: at(7, 0) };
  // wooden shaft with a lit top line (the light comes from above in the fixed camera)
  linePx(ctx, shaft.a.x, shaft.a.y, shaft.b.x, shaft.b.y, WOOD[1], alpha);
  const lit = { a: at(-9, -0.6), b: at(5, -0.6) };
  linePx(ctx, lit.a.x, lit.a.y, lit.b.x, lit.b.y, WOOD[2], alpha * 0.9);
  const dark = { a: at(-9, 0.7), b: at(4, 0.7) };
  linePx(ctx, dark.a.x, dark.a.y, dark.b.x, dark.b.y, WOOD[0], alpha * 0.8);
  // binding
  px(ctx, at(-9, 0).x, at(-9, 0).y, WOOD[0], alpha);
  px(ctx, at(-10, 0).x, at(-10, 0).y, FLETCH[0], alpha * 0.8);
  // fletching: three staggered lobes, the pose flutters frame to frame (upstream FLETCH[3])
  for (let i = 0; i < 5; i += 1) {
    const spread = (i + 1) * 0.55;
    const lift = pose === 0 ? i % 2 : pose === 1 ? (i + 1) % 2 : i % 3 === 0 ? 1 : 0;
    const back = -11 - i * 0.9;
    const upper = at(back, -spread - lift * 0.5);
    const lower = at(back, spread + lift * 0.5);
    px(ctx, upper.x, upper.y, i < 2 ? FLETCH[2] : FLETCH[1], alpha * 0.95);
    px(ctx, lower.x, lower.y, i < 2 ? FLETCH[0] : FLETCH[1], alpha * 0.9);
  }
  px(ctx, at(-13, 0).x, at(-13, 0).y, FLETCH[2], alpha);
  // broadhead: steel bevels with a white point
  const head = at(8, 0);
  px(ctx, head.x, head.y, STEEL[2], alpha);
  px(ctx, at(9, -1).x, at(9, -1).y, STEEL[3], alpha);
  px(ctx, at(9, 1).x, at(9, 1).y, STEEL[1], alpha);
  px(ctx, at(10, 0).x, at(10, 0).y, STEEL[2], alpha);
  px(ctx, at(11, 0).x, at(11, 0).y, WHITE, alpha);
  // leading glint on the point
  px(ctx, at(11, -1).x, at(11, -1).y, STEEL[3], alpha * 0.7);
}

/** Little wind eddies spinning off the feathers: a periodic function of the instance phase. */
function drawFeatherEddies(ctx, x, y, angle, local, seed, alpha) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 3; i += 1) {
    const ph = (local / DUR + i / 3) % 1;
    const spin = ph * TAU * 2 + rand(S, i, 31) * TAU;
    const back = 12 + ph * 7;
    const side = Math.sin(spin) * (1.1 + ph * 1.4) + randRange(S, i, 32, -0.7, 0.7);
    const forward = back + Math.cos(spin) * 1.6;
    const pxX = x - cos * forward - sin * side;
    const pxY = y - sin * forward + cos * side;
    px(ctx, pxX, pxY, ph < 0.45 ? WIND : WIND_DIM, alpha * (1 - ph) * 0.75);
    if (ph < 0.4) px(ctx, pxX + 1, pxY - 0.5, WHITE, alpha * (1 - ph) * 0.35);
  }
}

/** The air streaks: one short dash per fresh path slot, drawn behind the current nose along the path. */
function drawAirStreaks(ctx, project, anchors, time, seed) {
  const slots = trailSlotsAt(anchors, time, seed);
  for (const slot of slots) {
    const p = projectWorld(project, pathAt(anchors, slot.q));
    const ahead = projectWorld(project, pathAt(anchors, Math.min(1, slot.q + 0.02)));
    let tx = ahead.x - p.x;
    let ty = ahead.y - p.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const fresh = 1 - slot.age / TRAIL_LIFE;
    const dash = 1.4 + 3.2 * fresh;
    const nx = -ty * slot.wiggle;
    const ny = tx * slot.wiggle;
    const x0 = p.x + nx;
    const y0 = p.y + ny;
    linePx(ctx, x0, y0, x0 - tx * dash, y0 - ty * dash, slot.age < TRAIL_LIFE * 0.25 ? WHITE : slot.age < TRAIL_LIFE * 0.6 ? WIND : WIND_DIM, fresh * 0.7);
    if (fresh > 0.55 && rand(seed, slot.j, 41) > 0.45) {
      px(ctx, x0 - tx * dash - ty, y0 - ty * dash + tx, WIND, fresh * 0.35);
    }
  }
}

// ---- drawing: muzzle flash (covers the birth) and hit burst (covers the disappearance) ------------
function drawMuzzleFlash(ctx, project, anchors, seam, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = seam.q;
  if (k <= 0.01) return;
  const p = projectWorld(project, anchors.launch);
  const a = k * k;
  const after = seam.offset >= 0;
  glowPx(ctx, p.x, p.y, 9 + 9 * k, WIND, 0.22 * a);
  glowPx(ctx, p.x, p.y, 4 + 4 * k, WHITE, 0.4 * a);
  sparkle(ctx, p.x, p.y, 1 + Math.round(2 * k), WHITE, STEEL[3], 0.7 * a);
  // a short burst of wind + steel flecks thrown along the flight (only once the arrow has actually left)
  if (!after) return;
  for (let i = 0; i < 5; i += 1) {
    const ang = randRange(S, i, 51, -0.9, 0.9) + randRange(S, i, 52, -0.3, 0.3);
    const d = randRange(S, i, 53, 2, 7) * (1.2 - k * 0.6);
    const col = i % 2 ? WIND : i % 3 ? STEEL[3] : FLETCH[1];
    linePx(ctx, p.x + Math.cos(ang) * 1.5, p.y + Math.sin(ang) * 1.5, p.x + Math.cos(ang) * (1.5 + d), p.y + Math.sin(ang) * (1.5 + d) * 0.8, col, a * 0.8);
  }
}

function drawHitBurst(ctx, project, anchors, seam, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = seam.q;
  if (k <= 0.01) return;
  const p = projectWorld(project, anchors.hit);
  const prev = projectWorld(project, pathAt(anchors, 0.97));
  const aim = Math.atan2(p.y - prev.y, p.x - prev.x);
  const a = Math.pow(k, 0.9);
  const age = seam.age;
  // white core + flash
  disc(ctx, p.x, p.y, 1 + 2.4 * a, WHITE, 0.9 * a);
  glowPx(ctx, p.x, p.y, 10 + 12 * a, WIND, 0.28 * a);
  glowPx(ctx, p.x, p.y, 5 + 5 * a, WHITE, 0.35 * a);
  // short cross flare along the blow
  const rays = [
    { ang: aim, len: 9 + 5 * a, col: WHITE },
    { ang: aim + Math.PI, len: 4 + 2 * a, col: STEEL[3] },
    { ang: aim - Math.PI / 2, len: 4 + 2 * a, col: STEEL[3] },
    { ang: aim + Math.PI / 2, len: 3 + 2 * a, col: STEEL[2] },
  ];
  for (const ray of rays) {
    linePx(ctx, p.x + Math.cos(ray.ang) * 1.5, p.y + Math.sin(ray.ang) * 1.5, p.x + Math.cos(ray.ang) * ray.len * 1.6, p.y + Math.sin(ray.ang) * ray.len * 1.6, ray.col, a);
  }
  // steel/wood chips knocked out along the blow, falling under screen gravity (post-impact only)
  if (age <= 0) return;
  for (let i = 0; i < 6; i += 1) {
    const life = randRange(S, i, 61, 0.35, 0.95);
    if (age > life) continue;
    const u = age / life;
    const ang = aim + randRange(S, i, 62, -0.7, 0.7);
    const sp = randRange(S, i, 63, 26, 74);
    const x = p.x + Math.cos(ang) * sp * age;
    const y = p.y + Math.sin(ang) * sp * age - randRange(S, i, 64, 14, 42) * age + 150 * age * age;
    px(ctx, x, y, u < 0.4 ? WHITE : u < 0.75 ? STEEL[3] : (i % 2 ? FLETCH[1] : STEEL[1]), a * (1 - u));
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

  // ---- ground: the airborne arrows' soft shadows ------------------------------------------------
  items.push({
    id: "arrow-shadows",
    layer: "ground",
    groundPoint: mid,
    draw(ctx, project) {
      for (const instance of instances) {
        const z = instance.world.z;
        const shrink = clamp(1 - (z - anchors.hit.z) / 70, 0.45, 1);
        groundDisc(ctx, project, instance.ground, 2.4 + 3.4 * shrink, {
          step: 1,
          alphaAt: (u) => 0.3 * shrink * (1 - u * 0.6),
          colorAt: () => INK,
        });
      }
      // target-side dust kicked up by the shot arriving at the seam
      if (seam) {
        const k = seam.q;
        const grow = 1 - k;
        groundRing(ctx, project, anchors.targetFeet, { radius: 4 + 10 * grow, color: "#8a7660", alpha: 0.3 * k });
        groundDisc(ctx, project, anchors.targetFeet, 5 + 7 * grow, {
          step: 2,
          alphaAt: (u) => 0.16 * k * (1 - u),
          colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 71) > 0.5 ? "#6b5c4c" : "#8a7660"),
        });
      }
    },
  });

  // ---- world: world-fixed air streaks -----------------------------------------------------------
  items.push({
    id: "arrow-air-streaks",
    layer: "world",
    groundPoint: mid,
    draw(ctx, project) {
      drawAirStreaks(ctx, project, anchors, time, seed);
    },
  });

  // ---- world: the N arrows ---------------------------------------------------------------------
  for (const instance of instances) {
    items.push({
      id: `arrow-flight-${instance.k}`,
      layer: "world",
      groundPoint: instance.ground,
      draw(ctx, project) {
        const p = projectWorld(project, instance.world);
        const angle = screenHeading(project, anchors, instance.local);
        const spawn = smooth(0, 0.035 * DUR, instance.local);
        const arrival = 1 - smooth(DUR * 0.965, DUR, instance.local) * 0.55;
        const alpha = spawn * arrival;
        glowPx(ctx, p.x, p.y, 6, WIND, 0.12 * alpha);
        drawArrowBody(ctx, p.x, p.y, angle, instance.local, seed, alpha);
        drawFeatherEddies(ctx, p.x, p.y, angle, instance.local, seed, alpha);
      },
    });
  }

  // ---- world: muzzle flash at the hand + hit burst at the target (both symmetric around the wrap) ----
  if (seam) {
    items.push({
      id: "arrow-muzzle-flash",
      layer: "world",
      actor: "caster",
      relativeOrder: 1, // in front of the casting hand
      draw(ctx, project) {
        drawMuzzleFlash(ctx, project, anchors, seam, seed);
      },
    });
    items.push({
      id: "arrow-hit-burst",
      layer: "world",
      actor: "target",
      relativeOrder: 1, // the cross flare wraps in front of the target sprite
      draw(ctx, project) {
        drawHitBurst(ctx, project, anchors, seam, seed);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx projectiles/arrow, MIT) for the horizontal reference canvas. */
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
    trailSlots: TRAIL_SLOTS,
    trailLife: TRAIL_LIFE,
    seamHalf: SEAM_HALF,
    muzzleWin: MUZZLE_WIN,
    hitWin: HIT_WIN,
    targetRange: RANGE,
  }),
  loopTime,
  castAnchors,
  pathAt,
  flightAt,
  screenHeading,
  bodyAngleAt: screenHeading,
  seamOffsetOf,
  seamOf,
  seamInstanceOf,
  trailAgeAt,
  trailAt,
  trailSlotsAt,
  instancesAt,
  stateAt,
  targetMoveAt,
  fletchPose,
  palettes: Object.freeze({ fletch: FLETCH, wood: WOOD, steel: STEEL, wind: WIND }),
});