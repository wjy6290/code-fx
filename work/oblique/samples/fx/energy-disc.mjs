// Sample — Pixelfx projectiles/energy-disc, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/energy-disc.js` at 5294518c (MIT; vendored copy in
// ../vendor/pixelfx/, provenance there). Beats kept: a sawblade of crackling energy spinning flat out as it
// flies — hooked teeth bright on their leading edges, a white hub in a dark collar, spiral arms churning, a bright
// rim, filaments arcing from the hub, speed lines peeling off the rim and sparks flung off the tooth tips along
// the spin. The original is a 0.5 s *loop* at 30 fps; its disc does three full turns per cycle.
//
// Oblique rebuild:
//   * N = 2 discs share one pair of fixed-time anchors (caster hand at LAUNCH_T = 0 s, target hit at HIT_T =
//     0.5 s). Disc k's local phase is `local = ((tt + k*D/N) % D)`; local 0 -> D carries it launch -> hit with its
//     own world-z arc. The anchors are queried once at the fixed times, so any t rebuilds the same path;
//   * the target is staged along the selected ground facing (`scene.target.moveAt`), so the disc stream rotates
//     through all eight directions;
//   * the disc itself is a camera-facing sprite oriented to the *projected* flight direction; its churning pattern
//     (three turns per cycle, eight hooked teeth, spiral arms) is a function of the instance phase, so the spin is
//     exactly periodic;
//   * the speed lines and the sparks flung off the teeth are shed at fixed path fractions in world space and never
//     follow the current disc position; only their age/heat follows the phase;
//   * the seam is covered symmetrically: a disc is born in an energy flare at the hand and the previous one's
//     arrival pops a small energy burst on the target, with the flare/burst windows symmetric around the wrap so
//     the frames either side of the seam stay almost identical.

import { TAU, clamp, fitPalette, lerp, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import {
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  orientedSprite,
  projectWorld,
  px,
  sparkle,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/projectiles/energy-disc.js";

export const id = "energy-disc";
export const name = "能量锯盘";
export const referenceEffectId = "pixelfx:projectiles/energy-disc";
export const duration = 0.5; // upstream meta.duration (0.5 s loop), unchanged
export const loop = true;
export const defaultSeed = 5;
export const description = "两枚错相能量锯盘循环飞行：旋转的八齿刃口/白色轮毂/螺旋臂 + 世界空间切线火花与轮缘速度线，出膛能量闪/命中爆点掩盖循环接缝；飞行方向随八方向 facing 旋转，0.5s（一圈三转）无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.03, label: "出膛能量闪（手部）" },
  { t: 0.13, label: "锯盘加速旋转" },
  { t: 0.27, label: "螺旋臂与切线火花" },
  { t: 0.4, label: "轮缘速度线拉开" },
  { t: 0.47, label: "命中能量爆点" },
]);

// ---- loop timing ---------------------------------------------------------------------------------
const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);
const N = 2;
const PHASE_STEP = DUR / N; // 0.25 s between the two discs

// ---- fixed-time capture --------------------------------------------------------------------------
const LAUNCH_T = 0;
const HIT_T = DUR;
const RANGE = 80;
const ARC = 4;
const DISC_R = 8; // disc radius in design pixels
const TEETH = 8; // upstream options.teeth
const SPIN_TURNS = 3; // upstream spins TAU*3 per cycle
const SHED_SLOTS = 36;
const RIM_LIFE = 0.155; // speed-line lifetime (< D/N: gaps between discs)
const SPARK_LIFE = 0.205; // tangent spark lifetime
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
  : ["#0a0f2e", "#172a78", "#2550d0", "#3f8cff", "#7cc8ff", "#c8f0ff", "#ffffff"];
const C = fitPalette(REF_PALETTE, 7);
const SEG = TAU / TEETH;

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

/** Flight state of one disc at instance-local seconds. */
export function flightAt(anchors, local) {
  const p = clamp(local / DUR, 0, 1);
  const world = pathAt(anchors, p);
  return { p, local: clamp(local, 0, DUR), world, ground: { x: world.x, y: world.y } };
}

/** Screen heading of the flight (the projected direction the disc sprite is oriented to). */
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

/** Spin angle of the saw at instance-local seconds (upstream: three full turns per cycle). */
export function spinAt(local) {
  return TAU * SPIN_TURNS * (clamp(local, 0, DUR) / DUR);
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

/** The N discs at loop time `time`. */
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
      spin: spinAt(local),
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

/** The disc nearest the wrap as a seam descriptor {k, local, offset, q, age}, or null outside its window. */
export function seamInstanceOf(instances) {
  let best = null;
  for (const instance of instances) if (!best || instance.seamQ > best.seamQ) best = instance;
  if (!best || !(best.seamQ > 0)) return null;
  return { k: best.k, local: best.local, offset: best.seamOffset, q: best.seamQ, age: best.seamAge };
}

/** Seconds since the most recent disc passed path fraction q. */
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
 * The rim speed lines and the tangent sparks visible at loop time `time`. Every entry is anchored at a *fixed*
 * path fraction, so its world anchor never depends on the frame time; only the age/offset follows the phase.
 */
export function shedAt(anchors, time, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const dir = { x: anchors.hit.x - anchors.launch.x, y: anchors.hit.y - anchors.launch.y };
  const len = Math.hypot(dir.x, dir.y) || 1;
  dir.x /= len;
  dir.y /= len;
  const right = { x: -dir.y, y: dir.x };
  const out = [];
  for (let j = 0; j < SHED_SLOTS; j += 1) {
    const q = (j + 0.5) / SHED_SLOTS;
    const age = shedAgeAt(time, q);
    if (age > Math.max(RIM_LIFE, SPARK_LIFE)) continue;
    const anchor = pathAt(anchors, q);
    const entry = { j, q, age, anchor, world: anchor, dir: { ...dir }, right: { ...right }, rim: age <= RIM_LIFE, spark: false };
    if (age <= SPARK_LIFE && rand(S, j, 71) < 0.5) {
      const u = age / SPARK_LIFE;
      const side = randRange(S, j, 72, -1, 1);
      const speed = randRange(S, j, 73, 90, 220);
      entry.spark = true;
      entry.sparkU = u;
      entry.sparkWorld = {
        x: anchor.x + right.x * (speed * age * side + Math.cos(rand(S, j, 74) * TAU) * 3),
        y: anchor.y + right.y * (speed * age * side + Math.cos(rand(S, j, 74) * TAU) * 3),
        z: anchor.z + randRange(S, j, 75, -20, 20) * age - 120 * age * age,
      };
      entry.sparkSide = rand(S, j, 76) > 0.5 ? 1 : -1;
    }
    out.push(entry);
  }
  return out;
}

/** Convenience wrapper (test/debug): capture the anchors at fixed times, then list the shed particles. */
export function trailAt({ resolveAnchor, t, facing = EAST, seed = defaultSeed } = {}) {
  const { time } = loopTime(t);
  return shedAt(castAnchors(resolveAnchor, facing), time, seed);
}

/** Pure telemetry: anchors, discs, the shed rim lines/sparks and the two seam-covering flashes. */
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

// ---- drawing: the saw disc (camera-facing, churning) ----------------------------------------------
/** Local-space pixel mask of the disc at spin angle `spin`: teeth, hub, collar, spiral arms, rim. */
function discPixels(spin) {
  const pixels = [];
  const outer = DISC_R + 4;
  for (let ly = -outer; ly <= outer; ly += 1) {
    for (let lx = -outer; lx <= outer; lx += 1) {
      const r = Math.hypot(lx, ly);
      if (r > DISC_R + 4.4) continue;
      const th = Math.atan2(ly, lx);
      let color = null;
      if (r <= DISC_R) {
        if (r < 1.8) color = WHITE;
        else if (r < 2.9) color = C[1];
        else if (r > DISC_R - 1.1) color = C[5];
        else {
          const arm = Math.sin(3 * (th - spin * 0.5) - r * 0.85);
          color = arm > 0.65 ? C[5] : arm > 0.2 ? C[4] : arm > -0.3 ? C[3] : C[2];
        }
      } else {
        const ph = ((th - spin) / SEG);
        const frac = ph - Math.floor(ph);
        const h = 4.2 * Math.pow(frac, 1.4);
        if (r - DISC_R < h) color = frac > 0.86 ? WHITE : frac > 0.6 ? C[6] : frac > 0.35 ? C[5] : C[4];
        else if (r - DISC_R < 1.6) color = C[2];
      }
      if (color) pixels.push([lx, ly, color, 1]);
    }
  }
  return pixels;
}

/** Filaments of energy crackling from the hub to the rim: new random geometry every frame. */
function drawFilaments(ctx, cx, cy, heading, local, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fr = Math.floor(local * 30 + 1e-6);
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  for (let j = 0; j < 3; j += 1) {
    const a0 = rand(S, fr, j + 1) * TAU;
    let prev = null;
    for (let i = 0; i <= 4; i += 1) {
      const rr = 2.5 + ((DISC_R - 3) * i) / 4;
      const a = a0 + i * 0.25 + (i ? randRange(S, fr, j * 8 + i, -0.35, 0.35) : 0);
      const lx = Math.cos(a) * rr;
      const ly = Math.sin(a) * rr;
      const x = cx + lx * cos - ly * sin;
      const y = cy + lx * sin + ly * cos;
      if (prev) linePx(ctx, prev.x, prev.y, x, y, j ? C[6] : WHITE, 0.75);
      prev = { x, y };
    }
  }
}

function drawDisc(ctx, project, anchors, instance, seed, alpha) {
  const p = projectWorld(project, instance.world);
  const heading = screenHeading(project, anchors, instance.local);
  const spin = spinAt(instance.local);
  glowPx(ctx, p.x, p.y, 15, C[3], 0.22 * alpha);
  glowPx(ctx, p.x, p.y, 5, C[5], 0.3 * alpha);
  orientedSprite(ctx, p.x, p.y, heading, discPixels(spin), alpha);
  // rim: a clean pixel ring around the blade
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  const n = Math.max(24, Math.ceil((DISC_R + 0.5) * 6.3));
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * TAU;
    const lx = Math.cos(a) * (DISC_R + 0.5);
    const ly = Math.sin(a) * (DISC_R + 0.5);
    px(ctx, p.x + lx * cos - ly * sin, p.y + lx * sin + ly * cos, C[6], alpha);
  }
  drawFilaments(ctx, p.x, p.y, heading, instance.local, seed);
  // glint riding the top of the rim
  const gx = Math.cos(spin) * DISC_R;
  const gy = Math.sin(spin) * DISC_R;
  sparkle(ctx, p.x + gx * cos - gy * sin, p.y + gx * sin + gy * cos, 1, WHITE, C[6], 0.5 * alpha);
}

/** Speed lines peeling off the rim and the tangent sparks flung off the tooth tips. */
function drawShed(ctx, project, anchors, time, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const shed = shedAt(anchors, time, S);
  for (const part of shed) {
    const anchorPx = projectWorld(project, part.anchor);
    const ahead = projectWorld(project, pathAt(anchors, Math.min(1, part.q + 0.02)));
    let tx = ahead.x - anchorPx.x;
    let ty = ahead.y - anchorPx.y;
    const tlen = Math.hypot(tx, ty) || 1;
    tx /= tlen;
    ty /= tlen;
    if (part.rim) {
      const u = clamp(part.age / RIM_LIFE, 0, 1);
      const side = rand(S, part.j, 81) > 0.5 ? 1 : -1;
      const off = (DISC_R + 1 + randRange(S, part.j, 82, 0, 2)) * side;
      const len = (6 + 8 * (1 - u)) * (0.5 + u * 0.7);
      const x0 = anchorPx.x - ty * off;
      const y0 = anchorPx.y + tx * off;
      linePx(ctx, x0, y0, x0 - tx * len, y0 - ty * len, u < 0.35 ? C[5] : u < 0.7 ? C[4] : C[3], (1 - u) * 0.85);
    }
    if (part.spark && part.sparkWorld) {
      const u = part.sparkU;
      const p = projectWorld(project, part.sparkWorld);
      px(ctx, p.x, p.y, u < 0.3 ? WHITE : u < 0.6 ? C[5] : C[4], 1 - u * 0.8);
      if (u < 0.45) glowPx(ctx, p.x, p.y, 4, C[4], 0.16 * (1 - u));
      // a one-pixel streak along the flung direction
      if (u < 0.6) linePx(ctx, p.x, p.y, p.x - part.right.x * part.sparkSide * 2.4 * u, p.y - part.right.y * part.sparkSide * 2.4 * u * 0.55, C[3], 0.5 * (1 - u));
    }
  }
}

// ---- drawing: birth flare / hit burst ------------------------------------------------------------
function drawMuzzleFlare(ctx, project, anchors, seam, seed) {
  const k = seam.q;
  if (k <= 0.01) return;
  const p = projectWorld(project, anchors.launch);
  const a = k * k;
  glowPx(ctx, p.x, p.y, 12 + 14 * k, C[3], 0.34 * a);
  glowPx(ctx, p.x, p.y, 5 + 5 * k, C[6], 0.4 * a);
  disc(ctx, p.x, p.y, 1 + 1.6 * a, WHITE, 0.9 * a);
  ellipseRing(ctx, p.x, p.y, 4 + 12 * (1 - k), (4 + 12 * (1 - k)) * 0.72, C[5], 0.5 * a);
  sparkle(ctx, p.x, p.y, 1 + Math.round(2 * k), WHITE, C[6], 0.7 * a);
  if (seam.offset < 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const age = seam.age;
  for (let i = 0; i < 6; i += 1) {
    const ang = rand(S, i, 51) * TAU;
    const sp = randRange(S, i, 52, 60, 180);
    px(ctx, p.x + Math.cos(ang) * sp * age, p.y + Math.sin(ang) * sp * age * 0.7 + 60 * age * age, i % 2 ? WHITE : C[5], a * (1 - age / MUZZLE_WIN));
  }
}

function drawHitBurst(ctx, project, anchors, seam, seed) {
  const k = seam.q;
  if (k <= 0.01) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, anchors.hit);
  const prev = projectWorld(project, pathAt(anchors, 0.96));
  const aim = Math.atan2(p.y - prev.y, p.x - prev.x);
  const a = Math.pow(k, 0.85);
  const age = seam.age;
  disc(ctx, p.x, p.y, 1.4 + 3 * a, WHITE, 0.95 * a);
  glowPx(ctx, p.x, p.y, 12 + 16 * a, C[4], 0.32 * a);
  glowPx(ctx, p.x, p.y, 5 + 6 * a, WHITE, 0.4 * a);
  // energy ring bursting outward from the hit point
  ellipseRing(ctx, p.x, p.y, 4 + 16 * (1 - k), (4 + 16 * (1 - k)) * 0.72, k > 0.5 ? C[6] : C[4], a * 0.8);
  ellipseRing(ctx, p.x, p.y, (4 + 16 * (1 - k)) * 0.7, (4 + 16 * (1 - k)) * 0.5, C[3], a * 0.5);
  // tangential sparks fanned off the impact, along the blow
  for (let i = 0; i < 9; i += 1) {
    const life = randRange(S, i, 61, 0.25, 0.9);
    if (seam.offset < 0) continue;
    if (age > life) continue;
    const u = age / life;
    const spinSide = rand(S, i, 62) > 0.5 ? 1 : -1;
    const ang = aim + randRange(S, i, 63, -0.9, 0.9);
    const sp = randRange(S, i, 64, 50, 150);
    const x = p.x + Math.cos(ang) * sp * age;
    const y = p.y + Math.sin(ang) * sp * age + spinSide * randRange(S, i, 65, 10, 40) * age - 40 * age * age;
    px(ctx, x, y, u < 0.3 ? WHITE : u < 0.65 ? C[5] : C[4], a * (1 - u));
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

  // ---- ground: shadow + cyan light pool under each disc, energy tint at the target -----------
  items.push({
    id: "disc-ground",
    layer: "ground",
    groundPoint: mid,
    draw(ctx, project) {
      for (const instance of instances) {
        const z = instance.world.z;
        const shrink = clamp(1 - (z - anchors.hit.z) / 70, 0.45, 1);
        groundDisc(ctx, project, instance.ground, 2.6 + 3.6 * shrink, {
          step: 1,
          alphaAt: (u) => 0.32 * shrink * (1 - u * 0.6),
          colorAt: () => INK,
        });
        groundDisc(ctx, project, instance.ground, 8 + 6 * shrink, {
          step: 2,
          alphaAt: (u) => 0.16 * shrink * (1 - u) * (1 - u),
          colorAt: () => C[2],
        });
      }
      if (seam) {
        const k = seam.q;
        groundRing(ctx, project, anchors.targetFeet, { radius: 4 + 12 * (1 - k), color: C[4], alpha: 0.36 * k });
        groundDisc(ctx, project, anchors.targetFeet, 6 + 8 * (1 - k), {
          step: 2,
          alphaAt: (u) => 0.14 * k * (1 - u),
          colorAt: () => C[3],
        });
      }
    },
  });

  // ---- world: rim speed lines + tangent sparks (fixed world anchors) ------------------------
  items.push({
    id: "disc-shed",
    layer: "world",
    groundPoint: mid,
    draw(ctx, project) {
      drawShed(ctx, project, anchors, time, seed);
    },
  });

  // ---- world: the discs ----------------------------------------------------------------------
  for (const instance of instances) {
    items.push({
      id: `disc-flight-${instance.k}`,
      layer: "world",
      groundPoint: instance.ground,
      draw(ctx, project) {
        const spawn = smooth(0, 0.03 * DUR, instance.local);
        const arrival = 1 - smooth(DUR * 0.97, DUR, instance.local) * 0.6;
        drawDisc(ctx, project, anchors, instance, seed, spawn * arrival);
      },
    });
  }

  // ---- birth flare + hit burst, symmetric around the wrap ------------------------------------
  if (seam) {
    items.push({
      id: "disc-muzzle-flare",
      layer: "world",
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawMuzzleFlare(ctx, project, anchors, seam, seed);
      },
    });
    items.push({
      id: "disc-hit-burst",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawHitBurst(ctx, project, anchors, seam, seed);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx projectiles/energy-disc, MIT) for the horizontal reference canvas. */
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
    discRadius: DISC_R,
    teeth: TEETH,
    spinTurns: SPIN_TURNS,
    shedSlots: SHED_SLOTS,
    rimLife: RIM_LIFE,
    sparkLife: SPARK_LIFE,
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
  spinAt,
  seamOffsetOf,
  seamOf,
  seamInstanceOf,
  shedAgeAt,
  shedAt,
  trailAt,
  instancesAt,
  stateAt,
  targetMoveAt,
  discPixels,
  palettes: Object.freeze({ energy: C }),
});