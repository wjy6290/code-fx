// Sample — Pixelfx projectiles/bullet-tracer, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/bullet-tracer.js` at 5294518c (MIT; vendored copy in
// ../vendor/pixelfx/, provenance there). Beats kept: a white-hot pointed slug tearing along, a long tracer
// burning behind it that sputters and cools from white through gold to red, sparks of burning compound shed off
// the trace, and a thin thread of smoke wavering off its cold end. The original is a 0.6 s *loop* of one slug
// crossing a 200 px side view.
//
// Oblique rebuild:
//   * N = 2 slugs share one pair of fixed-time anchors: the caster hand at LAUNCH_T = 0 s and the target's hit
//     point at HIT_T = 0.6 s. Slug k's local phase is `local = ((tt + k*D/N) % D)`; local 0 -> D walks it
//     launch -> hit over the ground plane with its own world-z arc. The anchors are queried once at those fixed
//     times, so any t rebuilds the identical path (jump-to-time exact) and a caster that walks later cannot bend
//     the shot;
//   * the target is staged along the selected ground facing (`scene.target.moveAt`), so the tracer stream really
//     rotates with the eight directions instead of always flying at the built-in target;
//   * the slug is a camera-facing sprite rotated to the *projected* flight direction; the tracer, its sparks and
//     its smoke are shed at fixed path fractions (world space) and never follow the current slug position — only
//     their heat follows the phase, which is why the white-hot end stays glued to the slug while the cold end
//     cools down the path;
//   * the loop seam is covered: a slug is born inside a muzzle flash at the hand while the previous slug's
//     arrival pops a small impact at the target; with the instances evenly staggered one flash and one burst are
//     on screen at every frame.

import { clamp, fitPalette, lerp, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import {
  disc,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  orientedSprite,
  projectWorld,
  px,
  sparkle,
  style,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/projectiles/bullet-tracer.js";

export const id = "bullet-tracer";
export const name = "曳光弹";
export const referenceEffectId = "pixelfx:projectiles/bullet-tracer";
export const duration = 0.6; // upstream meta.duration (0.6 s loop), unchanged
export const loop = true;
export const defaultSeed = 4;
export const description = "两发错相曳光弹循环飞行：白热弹头 + 世界空间长曳光（白→金→红冷却）+ 火星与烟丝，出膛闪光/命中点小爆掩盖循环接缝；曳光方向随八方向 facing 旋转，0.6s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.03, label: "枪口闪光（手部）" },
  { t: 0.15, label: "曳光拉开" },
  { t: 0.33, label: "弹头飞行中段" },
  { t: 0.48, label: "末端冷却成红" },
  { t: 0.57, label: "命中爆点" },
]);

// ---- loop timing ---------------------------------------------------------------------------------
const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);
const N = 2; // staggered slugs (a longer tracer needs the bigger gap)
const PHASE_STEP = DUR / N; // 0.3 s between one slug and the next

// ---- fixed-time capture --------------------------------------------------------------------------
const LAUNCH_T = 0;
const HIT_T = DUR;
const RANGE = 80;
const ARC = 5;
const TRAIL_SLOTS = 42; // ~1.75 world units apart: a smooth cooling tracer
const TRACER_LIFE = 0.262; // < D/N = 0.3 s: the cold end breaks into dashes and leaves gaps between slugs
const SPARK_LIFE = 0.17;
const SMOKE_LIFE = 0.285;
const SEAM_HALF = (DUR / N) * 0.42; // flash/burst window symmetric around the wrap: no one-sided pop at the seam
const MUZZLE_WIN = SEAM_HALF * 2; // report-only: full width of the birth/death window
const HIT_WIN = SEAM_HALF * 2;

const CASTER_FOOT = Object.freeze({ x: -70, y: 34 });
const EAST = Object.freeze({ x: 1, y: 0 });
const WHITE = "#ffffff";
const INK = "#0b0a10";

// upstream palettes, resampled
const REF_FIRE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const REF_SMOKE = Array.isArray(original.meta.options?.smoke)
  ? original.meta.options.smoke
  : ["#2e2a36", "#46404f", "#625b6b", "#817a8a", "#a39caa"];
const FIRE = fitPalette(REF_FIRE, 9);
const SMOKE = fitPalette(REF_SMOKE, 5);

// the upstream slug, nose right, local coordinates around its centre
const SLUG_ROWS = ["..oyyp..", ".ypwwwwp", "ywwwwwww", ".ypwwwwp", "..oyyp.."];
const SLUG_PAL = Object.freeze({ w: WHITE, p: FIRE[7], y: FIRE[6], o: FIRE[5] });
const SLUG_PIXELS = [];
SLUG_ROWS.forEach((row, j) => {
  for (let i = 0; i < row.length; i += 1) {
    const color = SLUG_PAL[row[i]];
    if (color) SLUG_PIXELS.push([i - 4, j - 2, color, 1]);
  }
});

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

/** World point at path fraction p in [0, 1] (p = 0 launch hand, p = 1 hit point). Fixed for a given p. */
export function pathAt(anchors, p) {
  const u = clamp(p, 0, 1);
  return {
    x: lerp(anchors.launch.x, anchors.hit.x, u),
    y: lerp(anchors.launch.y, anchors.hit.y, u),
    z: lerp(anchors.launch.z, anchors.hit.z, u) + ARC * Math.sin(Math.PI * u),
  };
}

/** Flight state of one slug at instance-local seconds. */
export function flightAt(anchors, local) {
  const p = clamp(local / DUR, 0, 1);
  const world = pathAt(anchors, p);
  return { p, local: clamp(local, 0, DUR), world, ground: { x: world.x, y: world.y } };
}

/** Screen heading of the flight (the projected direction the slug sprite faces). */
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

/**
 * Signed distance of an instance-local phase to the loop wrap: + just after the spawn/impact beat, - just before
 * it. The muzzle flash and the impact burst are symmetric functions of it, so the frames either side of the seam
 * (D - eps and eps) stay almost identical — no one-sided pop.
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

/** The N slugs at loop time `time`. */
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

/** The instance nearest the wrap as a seam descriptor {k, local, offset, q, age}, or null outside its window. */
export function seamInstanceOf(instances) {
  let best = null;
  for (const instance of instances) if (!best || instance.seamQ > best.seamQ) best = instance;
  if (!best || !(best.seamQ > 0)) return null;
  return { k: best.k, local: best.local, offset: best.seamOffset, q: best.seamQ, age: best.seamAge };
}

/** Pure telemetry: anchors, slugs, the shed tracer/sparks/smoke and the two seam-covering bursts. */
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

// ---- world-space tracer / sparks / smoke (shed at fixed path fractions) ---------------------------
/** Seconds since the most recent slug passed path fraction q. */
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
 * Everything shed along the path at loop time `time`. Each entry sits at a *fixed* path fraction, so its anchor
 * world point depends only on the captured anchors and q; the phase only decides its heat / offsets. Evaluating a
 * later frame never moves a shed particle.
 */
export function shedAt(anchors, time, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const dir = { x: anchors.hit.x - anchors.launch.x, y: anchors.hit.y - anchors.launch.y };
  const len = Math.hypot(dir.x, dir.y) || 1;
  dir.x /= len;
  dir.y /= len;
  const right = { x: -dir.y, y: dir.x };
  const out = [];
  for (let j = 0; j < TRAIL_SLOTS; j += 1) {
    const q = (j + 0.5) / TRAIL_SLOTS;
    const age = shedAgeAt(time, q);
    if (age > Math.max(TRACER_LIFE, SMOKE_LIFE, SPARK_LIFE)) continue;
    const anchor = pathAt(anchors, q);
    const entry = { j, q, age, anchor, world: anchor, dir: { ...dir }, right: { ...right }, tracer: age <= TRACER_LIFE, spark: false, smoke: false, sparkWorld: null, smokeWorld: null };
    if (age <= SPARK_LIFE && rand(S, j, 71) < 0.55) {
      const u = age / SPARK_LIFE;
      const side = randRange(S, j, 72, -1.6, 1.6);
      const vz = randRange(S, j, 73, 10, 42);
      entry.spark = true;
      entry.sparkWorld = {
        x: anchor.x + right.x * (side + randRange(S, j, 74, -20, 20) * age) + dir.x * randRange(S, j, 75, -14, 8) * age,
        y: anchor.y + right.y * (side + randRange(S, j, 74, -20, 20) * age) + dir.y * randRange(S, j, 75, -14, 8) * age,
        z: anchor.z + 1.5 + vz * age - 170 * age * age,
      };
      entry.sparkU = u;
    }
    if (age <= SMOKE_LIFE && rand(S, j, 81) < 0.32) {
      const u = age / SMOKE_LIFE;
      const rise = randRange(S, j, 82, 10, 24) * age;
      entry.smoke = true;
      entry.smokeWorld = {
        x: anchor.x + right.x * randRange(S, j, 83, -2.2, 2.2) + Math.sin(age * 9 + j) * 1.1,
        y: anchor.y + right.y * randRange(S, j, 83, -2.2, 2.2),
        z: anchor.z + 2 + rise,
      };
      entry.smokeU = u;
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

// ---- drawing: tracer + sparks + smoke -------------------------------------------------------------
function drawShed(ctx, project, anchors, time, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const shed = shedAt(anchors, time, S);
  for (const part of shed) {
    const anchorPx = projectWorld(project, part.anchor);
    const ahead = projectWorld(project, pathAt(anchors, Math.min(1, part.q + 0.015)));
    let tx = ahead.x - anchorPx.x;
    let ty = ahead.y - anchorPx.y;
    const tlen = Math.hypot(tx, ty) || 1;
    tx /= tlen;
    ty /= tlen;
    if (part.tracer) {
      const u = clamp(part.age / TRACER_LIFE, 0, 1);
      // cold end breaks into dashes, exactly like the upstream compound sputtering out
      if (u > 0.62 && rand(S, part.j, 91) < (u - 0.62) * 2.4) continue;
      const color = u < 0.06 ? WHITE : u < 0.18 ? FIRE[7] : u < 0.33 ? FIRE[6] : u < 0.52 ? FIRE[5] : u < 0.72 ? FIRE[4] : u < 0.88 ? FIRE[3] : FIRE[2];
      style(ctx, color, (1 - u * 0.7) * (u < 0.2 ? 1 : 0.8));
      ctx.fillRect(Math.round(anchorPx.x), Math.round(anchorPx.y), 1, 1);
      if (u < 0.24) {
        // the burning gas is a couple of pixels wide right behind the slug
        px(ctx, anchorPx.x - ty, anchorPx.y + tx, u < 0.12 ? WHITE : FIRE[6], 1 - u * 2);
        px(ctx, anchorPx.x + ty, anchorPx.y - tx, FIRE[5], 0.8 * (1 - u * 2));
      } else if (u < 0.5 && rand(S, part.j, 92) > 0.5) {
        px(ctx, anchorPx.x - ty * 0.6, anchorPx.y + tx * 0.6, FIRE[4], 0.5);
      }
      // short cooling dash so the tracer reads as a streak rather than a dotted line
      linePx(ctx, anchorPx.x, anchorPx.y, anchorPx.x - tx * 1.8, anchorPx.y - ty * 1.8, u < 0.5 ? FIRE[5] : FIRE[3], (1 - u) * 0.55);
    }
    if (part.smoke && part.smokeWorld) {
      const u = part.smokeU;
      const p = projectWorld(project, part.smokeWorld);
      const col = u < 0.4 ? SMOKE[2] : u < 0.75 ? SMOKE[1] : SMOKE[0];
      disc(ctx, p.x, p.y, 0.8 + 1.4 * u, col, 0.3 * (1 - u) * Math.min(1, part.age * 8));
      if (rand(S, part.j, 93) > 0.55) px(ctx, p.x + 1, p.y - 1, SMOKE[3], 0.22 * (1 - u));
    }
    if (part.spark && part.sparkWorld) {
      const u = part.sparkU;
      const p = projectWorld(project, part.sparkWorld);
      px(ctx, p.x, p.y, u < 0.4 ? FIRE[7] : u < 0.7 ? FIRE[5] : FIRE[3], 1 - u * 0.85);
      if (u < 0.35) glowPx(ctx, p.x, p.y, 3, FIRE[5], 0.16 * (1 - u));
    }
  }
}

// ---- drawing: the slug (camera-facing, rotated to the projected flight direction) -----------------
function drawSlug(ctx, project, anchors, local, seed, alpha) {
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, pathAt(anchors, clamp(local / DUR, 0, 1)));
  const angle = screenHeading(project, anchors, local);
  // the white-hot nose lights the air around it
  glowPx(ctx, p.x, p.y, 13, FIRE[4], 0.26 * alpha);
  glowPx(ctx, p.x, p.y, 6, FIRE[7], 0.34 * alpha);
  orientedSprite(ctx, p.x, p.y, angle, SLUG_PIXELS, alpha);
  const nose = { x: p.x + Math.cos(angle) * 4, y: p.y + Math.sin(angle) * 4 };
  sparkle(ctx, nose.x, nose.y, 1, WHITE, FIRE[7], 0.55 * alpha);
  // a fleck of burning compound peeled off the nose now and then
  const fr = Math.floor(local * 30 + 1e-6);
  if (rand(S, fr, 11) > 0.55) {
    const a = angle + Math.PI + randRange(S, fr, 12, -0.8, 0.8);
    const d = randRange(S, fr, 13, 4, 9);
    px(ctx, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, FIRE[6], 0.7 * alpha);
  }
}

// ---- drawing: muzzle flash / impact burst ---------------------------------------------------------
function drawMuzzle(ctx, project, anchors, seam, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = seam.q;
  if (k <= 0.01) return;
  const p = projectWorld(project, anchors.launch);
  const prev = projectWorld(project, pathAt(anchors, 0.03));
  const aim = Math.atan2(p.y - prev.y, p.x - prev.x);
  const a = k * k;
  disc(ctx, p.x, p.y, 1 + 1.8 * a, WHITE, 0.95 * a);
  glowPx(ctx, p.x, p.y, 10 + 14 * k, FIRE[5], 0.3 * a);
  glowPx(ctx, p.x, p.y, 5 + 6 * k, WHITE, 0.35 * a);
  sparkle(ctx, p.x, p.y, 1 + Math.round(3 * k), WHITE, FIRE[7], 0.75 * a);
  if (seam.offset < 0) return; // before the shot actually leaves: only the chambering glow
  const age = seam.age;
  // muzzle gas and burning flecks thrown forward along the aim
  for (let i = 0; i < 7; i += 1) {
    const ang = aim + randRange(S, i, 51, -0.55, 0.55);
    const sp = randRange(S, i, 52, 30, 110);
    const d = sp * age;
    px(ctx, p.x + Math.cos(ang) * d, p.y + Math.sin(ang) * d * 0.7 + 20 * age * age, i < 3 ? WHITE : FIRE[5], a * (1 - age / MUZZLE_WIN));
  }
  // a curl of smoke hooking up and back off the muzzle
  for (let i = 0; i < 4; i += 1) {
    const t0 = i * 0.012;
    if (age < t0) continue;
    const u = clamp((age - t0) / (MUZZLE_WIN * 0.8), 0, 1);
    const wob = Math.sin(age * 8 + i * 1.7) * (1.5 + i * 0.8);
    px(ctx, p.x - Math.cos(aim) * (4 + u * 12) + wob, p.y - Math.sin(aim) * (4 + u * 12) - u * 9 - i, u < 0.5 ? SMOKE[2] : SMOKE[1], 0.4 * (1 - u));
  }
}

function drawImpact(ctx, project, anchors, seam, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = seam.q;
  if (k <= 0.01) return;
  const p = projectWorld(project, anchors.hit);
  const prev = projectWorld(project, pathAt(anchors, 0.96));
  const aim = Math.atan2(p.y - prev.y, p.x - prev.x);
  const a = Math.pow(k, 0.85);
  const age = seam.age;
  disc(ctx, p.x, p.y, 1 + 2 * a, WHITE, 0.95 * a);
  glowPx(ctx, p.x, p.y, 9 + 11 * a, FIRE[5], 0.3 * a);
  glowPx(ctx, p.x, p.y, 4 + 4 * a, WHITE, 0.4 * a);
  // open half-star punched into the target: long ray along the blow, short rays behind it
  const rays = [
    { ang: aim, len: 7 + 4 * a, col: WHITE },
    { ang: aim + Math.PI, len: 3 + 2 * a, col: FIRE[7] },
    { ang: aim - Math.PI / 2, len: 3 + 2 * a, col: FIRE[6] },
    { ang: aim + Math.PI / 2, len: 3 + 2 * a, col: FIRE[6] },
  ];
  for (const ray of rays) {
    linePx(ctx, p.x + Math.cos(ray.ang) * 1.4, p.y + Math.sin(ray.ang) * 1.4, p.x + Math.cos(ray.ang) * ray.len * 1.7, p.y + Math.sin(ray.ang) * ray.len * 1.7, ray.col, a);
  }
  if (seam.offset < 0) return; // the strike itself only happens at the wrap
  // sparks sprayed back out of the target + grit falling away
  for (let i = 0; i < 8; i += 1) {
    const life = randRange(S, i, 61, 0.3, 0.95);
    if (age > life) continue;
    const u = age / life;
    const ang = aim + Math.PI + randRange(S, i, 62, -0.85, 0.85);
    const sp = randRange(S, i, 63, 40, 130);
    const x = p.x + Math.cos(ang) * sp * age;
    const y = p.y + Math.sin(ang) * sp * age - randRange(S, i, 64, 10, 40) * age + 190 * age * age;
    px(ctx, x, y, u < 0.35 ? WHITE : u < 0.65 ? FIRE[6] : FIRE[3], a * (1 - u));
  }
  for (let i = 0; i < 5; i += 1) {
    const life = randRange(S, i, 71, 0.25, 0.6);
    if (age > life) continue;
    const u = age / life;
    const wx = anchors.targetFeet.x + randRange(S, i, 72, -6, 6) + randRange(S, i, 73, -8, 8) * age;
    const wy = anchors.targetFeet.y + randRange(S, i, 74, -4, 4);
    const p2 = projectWorld(project, { x: wx, y: wy, z: 1 + Math.max(0, randRange(S, i, 75, 8, 26) * age - 120 * age * age) });
    px(ctx, p2.x, p2.y, u < 0.5 ? "#8a7660" : "#5a4a3c", a * (1 - u) * 0.9);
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

  // ---- ground: soft shadows under the slugs + the impact dust --------------------------------
  items.push({
    id: "tracer-shadows",
    layer: "ground",
    groundPoint: mid,
    draw(ctx, project) {
      for (const instance of instances) {
        const z = instance.world.z;
        const shrink = clamp(1 - (z - anchors.hit.z) / 80, 0.45, 1);
        groundDisc(ctx, project, instance.ground, 2.2 + 3.2 * shrink, {
          step: 1,
          alphaAt: (u) => 0.32 * shrink * (1 - u * 0.6),
          colorAt: () => INK,
        });
        groundDisc(ctx, project, instance.ground, 5 + 4 * shrink, {
          step: 2,
          alphaAt: (u) => 0.1 * (1 - u) * shrink,
          colorAt: () => FIRE[2],
        });
      }
      if (seam) {
        const k = seam.q;
        groundDisc(ctx, project, anchors.targetFeet, 4 + 8 * (1 - k), {
          step: 2,
          alphaAt: (u) => 0.18 * k * (1 - u),
          colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 78) > 0.5 ? "#6b5c4c" : "#8a7660"),
        });
        groundRing(ctx, project, anchors.targetFeet, { radius: 3 + 8 * (1 - k), color: FIRE[3], alpha: 0.24 * k });
      }
    },
  });

  // ---- world: the shed tracer / sparks / smoke (world-fixed anchors) -------------------------
  items.push({
    id: "tracer-shed",
    layer: "world",
    groundPoint: mid,
    draw(ctx, project) {
      drawShed(ctx, project, anchors, time, seed);
    },
  });

  // ---- world: the slugs ----------------------------------------------------------------------
  for (const instance of instances) {
    items.push({
      id: `tracer-slug-${instance.k}`,
      layer: "world",
      groundPoint: instance.ground,
      draw(ctx, project) {
        const spawn = smooth(0, 0.03 * DUR, instance.local);
        const arrival = 1 - smooth(DUR * 0.97, DUR, instance.local) * 0.6;
        drawSlug(ctx, project, anchors, instance.local, seed, spawn * arrival);
      },
    });
  }

  // ---- muzzle flash + impact burst, both symmetric around the wrap ---------------------------
  if (seam) {
    items.push({
      id: "tracer-muzzle-flash",
      layer: "world",
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawMuzzle(ctx, project, anchors, seam, seed);
      },
    });
    items.push({
      id: "tracer-impact",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawImpact(ctx, project, anchors, seam, seed);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx projectiles/bullet-tracer, MIT) for the horizontal reference canvas. */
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
    tracerLife: TRACER_LIFE,
    sparkLife: SPARK_LIFE,
    smokeLife: SMOKE_LIFE,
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
  seamOffsetOf,
  seamOf,
  seamInstanceOf,
  shedAgeAt,
  shedAt,
  trailAt,
  instancesAt,
  stateAt,
  targetMoveAt,
  palettes: Object.freeze({ fire: FIRE, smoke: SMOKE }),
  slugRows: SLUG_ROWS,
  tracerHeatAt(age) {
    const u = clamp(age / TRACER_LIFE, 0, 1);
    return u < 0.06 ? "white" : u < 0.18 ? "hot" : u < 0.33 ? "gold" : u < 0.52 ? "amber" : u < 0.72 ? "orange" : u < 0.88 ? "red" : "ember";
  },
});