// Sample — Pixelfx arcane/arcane-missiles, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/arcane/arcane-missiles.js` at 5294518c (vendored copy under ../vendor/pixelfx/;
// MIT; upstream adapts Sprite Fusion's open-source energy bolt). Beats kept: a volley of five violet bolts fans out
// of the hand, each curls round on its own twisting ribbon and pops on the target, one after another, on the
// upstream hit beats 0.77 / 0.85 / 0.95 / 1.08 / 1.2 s; four lock brackets close on the target, pulse on every pop
// and let go by ~1.45 s; the floor catches the violet light of each pop and the volley ends in drifting arcane dust
// until the upstream 1.75 s duration.
//
// Oblique rebuild:
//   * the five bolts are authored independently: bolt i leaves the *current* caster hand captured at its own fire
//     time (0.05/0.15/0.25/0.35/0.45 s) and lands on the target chest captured at its own hit beat
//     (0.77/0.85/0.95/1.08/1.2 s). Every capture queries the scene at a fixed effect time, so jumping to any t
//     rebuilds all five trajectories identically and a caster who walks after firing cannot bend a bolt in the air;
//   * each bolt flies a 3D cubic Bezier: it leaves the hand on a fanned heading (the upstream fan table), rises in
//     world z and curls back onto the target, so the projected ribbon really S-curves; it accelerates all the way in
//     (`u = seg^1.35`, upstream speed grows with age), hitting the captured chest point exactly at its beat;
//   * the ribbon is world space at the points it was shed at (`trailAt` samples fixed emission times), with two
//     bright strands twisting around a tapering body; the head is a camera-facing layered glow rotated to nothing
//     (radial), the trailing motes are world-space points with their own short drift;
//   * the pop is centred exactly on that bolt's captured hit point: white flash, cross, expanding ring in screen
//     space, plus 3D sparks/stars that fly out and fall back; the lock brackets and the floor pools are anchored to
//     the target's chest/feet anchors captured at the same fixed beats.

import { TAU, clamp, ease, fitPalette, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import { disc, ellipseRing, glowPx, groundDisc, groundRing, linePx, projectWorld, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/arcane/arcane-missiles.js";

export const id = "arcane-missiles";
export const name = "奥术飞弹";
export const referenceEffectId = "pixelfx:arcane/arcane-missiles";
export const duration = 1.75; // upstream one-shot duration, unchanged
export const loop = false;
export const defaultSeed = 3;
export const description =
  "五发奥术飞弹从手部扇出，各自沿扭转光带加速飞行，在上游 0.77/0.85/0.95/1.08/1.2s 各拍依次命中固定捕获的受击点：白闪十字环 + 3D 火花，锁定括号逐拍脉冲，地面承接紫光，余波到 1.75s。";

export const keyframes = Object.freeze([
  { t: 0.05, label: "第一发离手（扇出）" },
  { t: 0.25, label: "五发全部在手 / 锁定括号收拢" },
  { t: 0.55, label: "扭转光带飞行" },
  { t: 0.77, label: "第一发命中（受击点）" },
  { t: 1.08, label: "第四发命中" },
  { t: 1.2, label: "末发命中 / 锁定释放" },
  { t: 1.62, label: "奥术余尘收尾" },
]);

// ---- timeline (seconds; the upstream fire / hit beats are unchanged) ------------------------------

const DUR = duration; // 1.75
const FIRE_TIMES = Object.freeze([0.05, 0.15, 0.25, 0.35, 0.45]); // upstream `t0 = 0.05 + i*0.1`
const HIT_TIMES = Object.freeze([0.77, 0.85, 0.95, 1.08, 1.2]); // upstream act.hits
const BOLT_COUNT = 5;
const POP_LIFE = 0.35; // upstream pop lifetime
const SPAWN_LIFE = 0.16;
const TRAIL_STEP = 0.022; // fixed ribbon emission interval (world-fixed trail points)
const TRAIL_STEP_COUNT = 14; // newest N samples of the ribbon
const TRAIL_LIFE = 0.32;
const BOLT_ARC = 16; // world-z lift of the flight path
const FAN = Object.freeze([-1.05, 0.7, -0.5, 1.1, -1.4]); // upstream fan headings (radians)
const LOCK_T0 = 0.02;
const LOCK_END = 1.45;
const AFTERGLOW_T = 1.2;
const RIBBON_STEP = 1; // screen-px step of the ribbon body

// ---- palette (upstream PAL.arcane, resampled to the 8 steps this rebuild uses) -------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#140a26", "#2b1252", "#481c88", "#6b2cc0", "#9a48ec", "#c684ff", "#ecc8ff", "#ffffff"];
const ARCANE = fitPalette(REF_PALETTE, 8);
const WHITE = "#ffffff";
const RIBBON_GLOW = mixHex(ARCANE[5], "#ffffff", 0.3);

// ---- fixed-time captures ------------------------------------------------------------------------

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 16 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 13 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });

/**
 * Per-bolt committed anchors: bolt i leaves the caster hand at FIRE_TIMES[i] and lands on the target chest at
 * HIT_TIMES[i] (feet for the floor pools). Every query uses its own fixed effect-local time.
 */
export function boltAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  return HIT_TIMES.map((hitT, i) => ({
    i,
    fireT: FIRE_TIMES[i],
    hitT,
    launch: anchorOf(resolveAnchor, "caster", "hand", FIRE_TIMES[i], fallbackHand(f)),
    hit: anchorOf(resolveAnchor, "target", "hit", hitT, fallbackHit(f)),
    feet: anchorOf(resolveAnchor, "target", "feet", hitT, fallbackFeet(f)),
  }));
}

/** Aggregate view of the captured anchors (first hand, all five hit points, target feet at the last beat). */
export function anchorsAt(resolveAnchor, facing = { x: 1, y: 0 }) {
  const bolts = boltAnchors(resolveAnchor, facing);
  return {
    launch: bolts[0].launch,
    hits: bolts.map((bolt) => bolt.hit),
    feet: bolts[bolts.length - 1].feet,
    lock: bolts[0].hit, // the lock brackets close on the first captured chest point
    bolts,
  };
}
export const castAnchors = anchorsAt; // alias used by the shared test template

// ---- per-bolt 3D cubic Bezier trajectory ---------------------------------------------------------

/**
 * Control points: the bolt leaves the hand on its fanned heading, lifts in world z and curls back in from the
 * opposite side, so the projected path is a real S-curl rather than a straight line.
 */
export function controlPoints(bolt, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  const dx = bolt.hit.x - bolt.launch.x;
  const dy = bolt.hit.y - bolt.launch.y;
  const len = Math.hypot(dx, dy);
  const dir = len > 1e-6 ? { x: dx / len, y: dy / len } : { x: f.x, y: f.y };
  const right = { x: -dir.y, y: dir.x };
  const fan = FAN[bolt.i] ?? 0;
  const lateral = Math.sin(fan) * (26 + bolt.i * 2.5);
  const lift = BOLT_ARC * (0.7 + 0.12 * bolt.i);
  return [
    { x: bolt.launch.x, y: bolt.launch.y, z: bolt.launch.z },
    // fanned out of the hand: ahead + sideways + up
    { x: bolt.launch.x + dir.x * (26 + bolt.i * 2) + right.x * lateral, y: bolt.launch.y + dir.y * (26 + bolt.i * 2) + right.y * lateral, z: bolt.launch.z + lift },
    // curling back in: behind the target on the opposite side, still above it
    { x: bolt.hit.x - dir.x * (22 + bolt.i * 2) - right.x * lateral * 0.45, y: bolt.hit.y - dir.y * (22 + bolt.i * 2) - right.y * lateral * 0.45, z: bolt.hit.z + lift * 0.75 },
    { x: bolt.hit.x, y: bolt.hit.y, z: bolt.hit.z },
  ];
}

/** Point of the 3D cubic Bezier at u in [0, 1]. */
export function bezierAt(P, u) {
  const v = 1 - u;
  const a = v * v * v;
  const b = 3 * v * v * u;
  const c = 3 * v * u * u;
  const d = u * u * u;
  return {
    x: a * P[0].x + b * P[1].x + c * P[2].x + d * P[3].x,
    y: a * P[0].y + b * P[1].y + c * P[2].y + d * P[3].y,
    z: a * P[0].z + b * P[1].z + c * P[2].z + d * P[3].z,
  };
}

/** Normalised flight progress of a bolt at effect time t: 0 at its fire beat, 1 exactly at its hit beat. */
export function uAt(bolt, t) {
  return Math.pow(seg(t, bolt.fireT, bolt.hitT), 1.35);
}

/** World point of a bolt at effect time t, or null outside its flight window. */
export function flightAt(bolt, t, facing = { x: 1, y: 0 }) {
  if (!(t >= bolt.fireT) || t > bolt.hitT) return null;
  const u = uAt(bolt, t);
  const P = controlPoints(bolt, facing);
  return { u, world: bezierAt(P, u), ground: { x: bezierAt(P, u).x, y: bezierAt(P, u).y } };
}

/** The point at which a bolt lands (its captured chest anchor — the Bezier ends there). */
export function endPoint(bolt, facing = { x: 1, y: 0 }) {
  return bezierAt(controlPoints(bolt, facing), 1);
}

/** Ribbon points shed at fixed times, oldest first; each world point depends only on its emission time. */
export function trailAt(bolt, t, facing = { x: 1, y: 0 }) {
  const P = controlPoints(bolt, facing);
  const end = Math.min(t, bolt.hitT);
  const out = [];
  const slots = Math.floor((bolt.hitT - bolt.fireT) / TRAIL_STEP) + 1;
  for (let e = 0; e < slots; e += 1) {
    const te = bolt.fireT + e * TRAIL_STEP;
    if (te > end + 1e-9) break;
    const age = t - te;
    if (age < 0 || age > TRAIL_LIFE) continue;
    out.push({ e, te, u: uAt(bolt, te), world: bezierAt(P, uAt(bolt, te)), age });
  }
  return out.slice(-TRAIL_STEP_COUNT);
}

/** Deterministic per-bolt ribbon twist phase (keyed on seed + bolt index). */
export function tailTwistOf(seed = defaultSeed, index = 0) {
  return rand(sanitizeSeed(seed, defaultSeed), index, 5) * TAU;
}

/** Pure per-bolt state used by the drawing code and by the acceptance suite. */
export function boltsAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DUR);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const anchors = options.anchors
    ? Array.isArray(options.anchors)
      ? options.anchors
      : options.anchors.bolts
    : boltAnchors(options.resolveAnchor, facing);
  return anchors.map((bolt) => {
    const started = time >= bolt.fireT;
    const inFlight = started && time <= bolt.hitT;
    const flight = inFlight ? flightAt(bolt, time, facing) : null;
    return {
      ...bolt,
      started,
      inFlight,
      flight,
      spawnAge: started ? time - bolt.fireT : null,
      hitAge: time >= bolt.hitT ? time - bolt.hitT : null,
      trail: started ? trailAt(bolt, time, facing) : [],
    };
  });
}

/** Where the two pop side-shards of a bolt are at time t (3D sparks, used by drawing and assertions). */
export function popSparks(bolt, t, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - bolt.hitT;
  const out = [];
  if (age < 0 || age > POP_LIFE) return out;
  for (let i = 0; i < 12; i += 1) {
    const life = randRange(S, bolt.i, i + 61, 0.12, 0.34);
    if (age > life) continue;
    const a = rand(S, bolt.i, i + 62) * TAU;
    const sp = randRange(S, bolt.i, i + 63, 30, 120);
    const vz = randRange(S, bolt.i, i + 64, 4, 44);
    out.push({
      i,
      life,
      u: age / life,
      world: {
        x: bolt.hit.x + Math.cos(a) * sp * age,
        y: bolt.hit.y + Math.sin(a) * sp * age * 0.82,
        z: Math.max(0, bolt.hit.z + vz * age - 130 * age * age),
      },
      color: i % 2 === 0 ? ARCANE[6] : ARCANE[4],
    });
  }
  return out;
}

/** Sparks emitted by a flying bolt at fixed times (world space, frozen where shed). */
export function moteAt(bolt, t, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  const end = Math.min(t, bolt.hitT);
  const slots = Math.floor((bolt.hitT - bolt.fireT) / 0.045) + 1;
  for (let e = 0; e < slots; e += 1) {
    const te = bolt.fireT + e * 0.045;
    if (te > end) break;
    if (rand(S, bolt.i, e + 71) > 0.72) continue;
    const age = t - te;
    const life = randRange(S, bolt.i, e + 72, 0.16, 0.34);
    if (age > life) continue;
    const u = age / life;
    const P = controlPoints(bolt);
    const base = bezierAt(P, uAt(bolt, te));
    const a = rand(S, bolt.i, e + 73) * TAU;
    const sp = randRange(S, bolt.i, e + 74, 8, 24);
    out.push({
      e,
      u,
      world: { x: base.x + Math.cos(a) * sp * age, y: base.y + Math.sin(a) * sp * age * 0.8, z: Math.max(0.5, base.z - 4 * age) },
      color: u < 0.4 ? ARCANE[6] : ARCANE[4],
    });
  }
  return out;
}

// ---- drawing: twisting ribbon + head ------------------------------------------------------------

function drawRibbon(ctx, project, bolt, t, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const twist = tailTwistOf(S, bolt.i);
  const pts = trailAt(bolt, t);
  const fade = t > bolt.hitT ? 1 - clamp((t - bolt.hitT) / 0.16) : 1;
  if (fade <= 0) return;
  for (let s = 0; s < pts.length - 1; s += 1) {
    const A = project(pts[s].world);
    const B = project(pts[s + 1].world);
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const nx = -dy / len;
    const ny = dx / len;
    const u = pts[s].u;
    const w = 2.6 * Math.pow(1 - u, 0.8) + 0.3;
    const alpha = (1 - u) * 1.7 * fade;
    const steps = Math.max(1, Math.ceil(len / RIBBON_STEP));
    for (let d = 0; d <= steps; d += 1) {
      const q = d / steps;
      const x = A.x + dx * q;
      const y = A.y + dy * q;
      // tapering capsule: white along the middle near the head, cooling outward
      px(ctx, x, y, u < 0.35 ? (w > 1.6 ? ARCANE[6] : ARCANE[5]) : u < 0.7 ? ARCANE[5] : ARCANE[4], alpha);
      if (w > 1.1) px(ctx, x + nx, y + ny, u < 0.4 ? ARCANE[5] : ARCANE[4], alpha * 0.8);
      if (w > 2.1) px(ctx, x - nx, y - ny, u < 0.4 ? ARCANE[4] : ARCANE[3], alpha * 0.7);
    }
    // two bright strands twisting around the body: bright where they come round the front, dim behind
    for (const strand of [0, Math.PI]) {
      const ph = u * 10 - t * 26 + twist + strand;
      const off = Math.sin(ph) * (w + 1.4);
      if (Math.cos(ph) > -0.2) {
        px(ctx, A.x + nx * off, A.y + ny * off, Math.cos(ph) > 0.4 ? (u < 0.4 ? WHITE : ARCANE[6]) : ARCANE[4], alpha * 0.9);
      }
    }
    if (s % 3 === 0) glowPx(ctx, A.x, A.y, 4 + 5 * (1 - u), ARCANE[5], 0.16 * (1 - u) * fade);
  }
  // trailing motes shed at fixed times: world points, frozen where they drifted
  for (const mote of moteAt(bolt, t, S)) {
    const p = projectWorld(project, mote.world);
    px(ctx, p.x, p.y, mote.color, 1 - mote.u * 0.75);
  }
}

function drawHead(ctx, project, bolt, t) {
  const flight = flightAt(bolt, t);
  if (!flight) return;
  const p = project(flight.world);
  const twist = tailTwistOf(defaultSeed, bolt.i);
  // spinning rays around a layered violet core (upstream head), then the glow
  for (let i = 0; i < 4; i += 1) {
    const a = t * 24 + (i * TAU) / 4 + twist;
    const l = 5.5 + 1.5 * Math.sin(t * 50 + i);
    linePx(ctx, p.x + Math.cos(a) * 3.2, p.y + Math.sin(a) * 3.2, p.x + Math.cos(a) * l, p.y + Math.sin(a) * l, ARCANE[6], 0.95);
  }
  disc(ctx, p.x, p.y, 3.8, ARCANE[4], 1);
  disc(ctx, p.x, p.y, 3, ARCANE[5], 1);
  disc(ctx, p.x, p.y, 2.1, ARCANE[6], 1);
  disc(ctx, p.x, p.y, 1.2, WHITE, 1);
  glowPx(ctx, p.x, p.y, 18, ARCANE[5], 0.4);
  glowPx(ctx, p.x, p.y, 7, WHITE, 0.3);
}

function drawSpawn(ctx, project, bolt, age, seed) {
  const k = 1 - clamp(age / SPAWN_LIFE);
  if (k <= 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const p = project(bolt.launch);
  glowPx(ctx, p.x, p.y, 10 + 14 * k, ARCANE[5], 0.4 * k);
  disc(ctx, p.x, p.y, 1.4 + 4 * k, ARCANE[6], 0.85 * k);
  disc(ctx, p.x, p.y, 0.9 + 2 * k, WHITE, 0.95 * k);
  const angle = Math.atan2(bolt.hit.y - bolt.launch.y, bolt.hit.x - bolt.launch.x);
  for (let i = 0; i < 5; i += 1) {
    const a = angle + randRange(S, bolt.i, i + 51, -0.6, 0.6);
    const sp = randRange(S, bolt.i, i + 52, 50, 130) * age;
    px(ctx, p.x + Math.cos(a) * sp, p.y + Math.sin(a) * sp, k > 0.5 ? ARCANE[6] : ARCANE[4], k);
  }
  sparkle(ctx, p.x, p.y, 2 + Math.round(3 * k), WHITE, ARCANE[6], k);
}

// ---- drawing: pop, lock brackets, floor light, afterglow -----------------------------------------

function drawPop(ctx, project, bolt, hitAge, seed) {
  if (hitAge < 0 || hitAge > POP_LIFE) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const q = clamp(hitAge / POP_LIFE);
  const p = project(bolt.hit);
  // white flash + violet rim
  if (q < 0.16) {
    const k = 1 - q / 0.16;
    disc(ctx, p.x, p.y, 1.5 + 9 * k, ARCANE[5], 0.9 * k);
    disc(ctx, p.x, p.y, 0.6 + 5.5 * k, WHITE, 1);
    glowPx(ctx, p.x, p.y, 16 + 12 * k, ARCANE[5], 0.45 * k);
  }
  // cross flare
  if (q < 0.4) {
    const l = 3 + 12 * (1 - q / 0.4);
    for (let d = -Math.round(l); d <= Math.round(l); d += 1) {
      const a = Math.abs(d) / l;
      const color = a < 0.3 ? WHITE : a < 0.65 ? ARCANE[6] : ARCANE[5];
      px(ctx, p.x + d, p.y, color, 1.15 - a);
      px(ctx, p.x, p.y + d * 0.7, color, 1.15 - a);
    }
  }
  // expanding ring
  const rr = 3 + 18 * ease.outCubic(q);
  ellipseRing(ctx, p.x, p.y, rr + 0.5, rr * 0.74, q < 0.3 ? WHITE : ARCANE[6], 1.2 - q);
  ellipseRing(ctx, p.x, p.y, (rr + 0.5) * 0.76, (rr + 0.5) * 0.56, ARCANE[4], (1.2 - q) * 0.7);
  // 3D sparks + arcane stars flying out and falling back
  for (const spark of popSparks(bolt, hitAge + bolt.hitT, S)) {
    const s = projectWorld(project, spark.world);
    if (spark.i % 3 === 0) sparkle(ctx, s.x, s.y, 1 + Math.round(2 * (1 - spark.u)), WHITE, ARCANE[6], 1 - spark.u);
    else px(ctx, s.x, s.y, spark.color, 1 - spark.u * 0.8);
  }
  // two stars thrown up and to the sides (upstream star/mote pair)
  for (let i = 0; i < 7; i += 1) {
    const age = hitAge;
    const life = randRange(S, bolt.i, i + 81, 0.2, 0.34);
    if (age > life) continue;
    const a = randRange(S, bolt.i, i + 82, -Math.PI, 0.3);
    const sp = randRange(S, bolt.i, i + 83, 30, 110);
    const u = age / life;
    const world = {
      x: bolt.hit.x + Math.cos(a) * sp * age,
      y: bolt.hit.y + Math.sin(a) * sp * age * 0.8,
      z: Math.max(0.5, bolt.hit.z + Math.sin(a) * sp * age - 40 * age * age),
    };
    const s = projectWorld(project, world);
    if (i % 2 === 0) sparkle(ctx, s.x, s.y, 1, WHITE, ARCANE[5], 1 - u);
    else px(ctx, s.x, s.y, ARCANE[6], 1 - u);
  }
}

/** Four lock brackets closing on the target chest and pulsing on every pop (camera-facing arc brackets). */
function drawLock(ctx, project, locks, t, popTimes) {
  if (t < LOCK_T0 || t > LOCK_END) return;
  const k = smooth(LOCK_T0, LOCK_T0 + 0.22, t) * (1 - smooth(1.15, LOCK_END, t));
  if (k <= 0.01) return;
  let kick = 0;
  for (const popT of popTimes) kick = Math.max(kick, Math.exp(-(((t - popT) / 0.06) ** 2)));
  const spin = t * 1.5;
  const r = 9 + 10 * (1 - ease.outCubic(smooth(LOCK_T0, LOCK_T0 + 0.22, t))) + 3 * kick;
  const p = project(locks.lock);
  for (let i = 0; i < 4; i += 1) {
    const a0 = spin + (i * TAU) / 4 - 0.38;
    for (let a = a0; a <= a0 + 0.76; a += 0.06) {
      px(ctx, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, kick > 0.4 ? WHITE : ARCANE[5], k);
    }
  }
  glowPx(ctx, p.x, p.y, 12, ARCANE[4], 0.2 * k);
  if (kick > 0.35) {
    const rr = r + 3;
    for (let i = 0; i < 4; i += 1) {
      const a = spin - (i * TAU) / 4 + 0.2;
      px(ctx, p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr, WHITE, kick * k);
    }
  }
}

function drawFloor(ctx, project, anchors, bolts, time, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const feet = anchors.feet;
  const lockK = time >= LOCK_T0 && time <= LOCK_END ? smooth(LOCK_T0, LOCK_T0 + 0.22, time) * (1 - smooth(1.15, LOCK_END, time)) : 0;
  // rotating arcane sigil under the target while the lock holds
  if (lockK > 0.01) {
    groundRing(ctx, project, feet, { radius: 13 + 2 * Math.sin(time * 5), color: ARCANE[3], alpha: 0.28 * lockK });
    for (let i = 0; i < 6; i += 1) {
      const a = time * 2.2 + (i / 6) * TAU;
      const rr = 10 + 4 * ((i + 1) % 3);
      const p = projectWorld(project, { x: feet.x + Math.cos(a) * rr, y: feet.y + Math.sin(a) * rr, z: 0 });
      px(ctx, p.x, p.y, i % 2 === 0 ? ARCANE[5] : ARCANE[4], 0.7 * lockK);
    }
  }
  // the floor catches the light of each pop
  for (const bolt of bolts) {
    const q = time - bolt.hitT;
    if (q < 0 || q > 0.5) continue;
    const k = 1 - q / 0.5;
    const p = projectWorld(project, { x: bolt.feet.x, y: bolt.feet.y, z: 0 });
    groundDisc(ctx, project, bolt.feet, 8 + 12 * (1 - k), {
      step: 2,
      alphaAt: (v) => 0.24 * k * k * (1 - v),
      colorAt: () => ARCANE[4],
    });
    glowPx(ctx, p.x, p.y, 18 + 10 * k, ARCANE[5], 0.16 * k * k);
  }
  // drifting arcane dust on the floor after the volley
  if (time > AFTERGLOW_T) {
    const u = clamp((time - AFTERGLOW_T) / (DUR - AFTERGLOW_T));
    for (let i = 0; i < 5; i += 1) {
      const a = rand(S, i, 91) * TAU + time * 0.6;
      const d = 6 + rand(S, i, 92) * 12;
      const p = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
      px(ctx, p.x, p.y, i % 2 === 0 ? ARCANE[3] : ARCANE[2], 0.6 * (1 - u * 0.6));
    }
  }
}

function drawAfterglow(ctx, project, anchors, time, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const last = anchors.bolts[anchors.bolts.length - 1];
  const p = project(last.hit);
  const u = clamp((time - AFTERGLOW_T) / (DUR - AFTERGLOW_T));
  // the last pop cools into a slow violet halo, then rising dust motes
  if (time < 1.6) {
    const k = 1 - clamp((time - AFTERGLOW_T) / 0.4);
    glowPx(ctx, p.x, p.y, 10 + 8 * k, ARCANE[4], 0.22 * k);
  }
  for (let i = 0; i < 8; i += 1) {
    const ph = (u * 1.4 + i / 8) % 1;
    const a = rand(S, i, 101) * TAU + time * 0.8 + ph * 1.4;
    const d = 3 + rand(S, i, 102) * 9;
    const rise = ph * (10 + rand(S, i, 103) * 8);
    const q = projectWorld(project, { x: last.hit.x + Math.cos(a) * d, y: last.hit.y + Math.sin(a) * d * 0.7, z: last.hit.z + rise });
    const fade = (1 - u) * (0.7 - ph * 0.35) + 0.06;
    px(ctx, q.x, q.y, ph < 0.5 ? ARCANE[6] : ARCANE[4], fade);
    if (i % 3 === 0 && ph < 0.6) sparkle(ctx, q.x, q.y, 1, WHITE, ARCANE[5], fade * 0.8);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (one-shot: t < 0 is clamped to 0, t >= duration is an empty frame)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times are clamped to the first frame; the end of the timeline is an empty frame by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DUR);
  if (time >= DUR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const anchors = anchorsAt(options.resolveAnchor, facing);
  const bolts = boltsAt(time, { facing, anchors });
  const items = [];

  // ---- ground layer: lock sigil, pop pools, arcane floor dust ----------------------------------
  items.push({
    id: "arcane-floor",
    layer: "ground",
    groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
    draw(ctx, project) {
      drawFloor(ctx, project, anchors, bolts, time, seed);
    },
  });

  // ---- world layer: one item per bolt (ribbon + head), spawn flashes, pops ---------------------
  for (const bolt of bolts) {
    if (bolt.inFlight) {
      const world = bolt.flight.world;
      items.push({
        id: `arcane-bolt-${bolt.i}`,
        layer: "world",
        groundPoint: { x: world.x, y: world.y },
        boltIndex: bolt.i,
        u: bolt.flight.u,
        bodyWorld: world,
        launchWorld: bolt.launch,
        hitWorld: bolt.hit,
        capture: `caster.hand@${bolt.fireT} -> target.hit@${bolt.hitT}`,
        draw(ctx, project) {
          drawRibbon(ctx, project, bolt, time, seed);
          drawHead(ctx, project, bolt, time);
        },
      });
      items.push({
        id: `arcane-bolt-shadow-${bolt.i}`,
        layer: "ground",
        groundPoint: { x: world.x, y: world.y },
        boltIndex: bolt.i,
        draw(ctx, project) {
          const shrink = clamp(1 - world.z / 120, 0.32, 1);
          const p = project(world);
          groundDisc(ctx, project, { x: world.x, y: world.y }, 2.4 + 3.4 * shrink, {
            step: 1,
            alphaAt: (v) => (0.26 + 0.12 * shrink) * (1 - v * 0.6),
            colorAt: () => "#0b0a10",
          });
          glowPx(ctx, p.x, p.y, 7, ARCANE[2], 0.14 * shrink);
        },
      });
    }
    if (bolt.spawnAge !== null && bolt.spawnAge <= SPAWN_LIFE) {
      items.push({
        id: `arcane-spawn-${bolt.i}`,
        layer: "world",
        groundPoint: { x: bolt.launch.x, y: bolt.launch.y },
        actor: "caster",
        relativeOrder: 1,
        boltIndex: bolt.i,
        launchWorld: bolt.launch,
        draw(ctx, project) {
          drawSpawn(ctx, project, bolt, bolt.spawnAge, seed);
        },
      });
    }
    if (bolt.hitAge !== null && bolt.hitAge <= POP_LIFE) {
      items.push({
        id: `arcane-pop-${bolt.i}`,
        layer: "world",
        groundPoint: { x: bolt.hit.x, y: bolt.hit.y },
        actor: "target",
        relativeOrder: 1, // the pop wraps in front of the target sprite
        boltIndex: bolt.i,
        hitAge: bolt.hitAge,
        hitWorld: bolt.hit,
        capture: `target.hit@${bolt.hitT}`,
        draw(ctx, project) {
          drawPop(ctx, project, bolt, bolt.hitAge, seed);
        },
      });
    }
  }

  // ---- lock brackets + the hand sparkle that follows the casting hand --------------------------
  items.push({
    id: "arcane-lock",
    layer: "world",
    groundPoint: { x: anchors.lock.x, y: anchors.lock.y },
    actor: "target",
    relativeOrder: 1,
    draw(ctx, project) {
      drawLock(ctx, project, anchors, time, HIT_TIMES);
    },
  });
  if (time < 0.55) {
    const hand = anchorOf(options.resolveAnchor, "caster", "hand", time, fallbackHand(facing));
    items.push({
      id: "arcane-hand-glow",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        const p = project(hand);
        const k = 1 - clamp(time / 0.55);
        glowPx(ctx, p.x, p.y, 8 + 6 * k, ARCANE[5], 0.24 * k);
        if (Math.sin(time * 40) > -0.5) sparkle(ctx, p.x, p.y, 1 + Math.round(2 * k), WHITE, ARCANE[6], 0.4 * k);
      },
    });
  }
  if (time >= AFTERGLOW_T) {
    items.push({
      id: "arcane-afterglow",
      layer: "world",
      groundPoint: { x: anchors.hits[anchors.hits.length - 1].x, y: anchors.hits[anchors.hits.length - 1].y },
      actor: "target",
      relativeOrder: 1,
      capture: `target.hit@${HIT_TIMES[HIT_TIMES.length - 1]}`,
      draw(ctx, project) {
        drawAfterglow(ctx, project, anchors, time, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx arcane/arcane-missiles, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "ground",
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

/** Normalised one-shot progress in [0, 1] at effect time t. */
export function phaseAt(t) {
  return clamp((Number.isFinite(t) ? t : 0) / DUR);
}

/** Pure state bundle: captured anchors + all five bolt states. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DUR);
  const anchors = anchorsAt(resolveAnchor, facing);
  return { t: time, phase: phaseAt(time), anchors, bolts: boltsAt(time, { facing, anchors, seed }) };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    loop: false,
    boltCount: BOLT_COUNT,
    fireTimes: FIRE_TIMES,
    hitTimes: HIT_TIMES,
    popLife: POP_LIFE,
    spawnLife: SPAWN_LIFE,
    trailStep: TRAIL_STEP,
    trailLife: TRAIL_LIFE,
    ribbonSamples: TRAIL_STEP_COUNT,
    boltArc: BOLT_ARC,
    fan: FAN,
    lockT0: LOCK_T0,
    lockEnd: LOCK_END,
    afterglowT: AFTERGLOW_T,
    upstreamDuration: original.meta.duration,
  }),
  palette: ARCANE,
  phaseAt,
  boltAnchors,
  anchorsAt,
  captureAnchors: anchorsAt,
  castAnchors,
  controlPoints,
  bezierAt,
  uAt,
  flightAt,
  endPoint,
  trailAt,
  boltsAt,
  instancesAt: boltsAt, // generic debug alias: the volley's per-instance state
  popSparks,
  moteAt,
  stateAt,
});