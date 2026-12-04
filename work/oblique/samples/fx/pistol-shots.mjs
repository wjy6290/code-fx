// Sample — pixelfx moves/pistol-shots, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/moves/pistol-shots.js` at 5294518c (vendored byte-identically, MIT; see
// ../vendor/pixelfx/PROVENANCE.md), plus its children projectiles/muzzle-pistol, projectiles/bullet-tracer and
// impacts/hit-spark. Beats kept exactly: the three shots leave the hand at 0.14 / 0.42 / 0.70 s, each tracer flies
// for 0.12 s, so the hits land at 0.26 / 0.54 / 0.82 s; every shot has its own muzzle flash, its tracer, its hit
// spark and its ejected casing, and the target staggers after each hit.
//
// Oblique rebuild:
//   * each shot is captured *independently* at its own two fixed times:
//       launch_i = resolveAnchor("caster", "hand", shots[i])       (the firing hand)
//       hit_i    = resolveAnchor("target", "hit",  shots[i]+0.12)  (the target's chest)
//       feet_i   = resolveAnchor("target", "feet", shots[i]+0.12)  (dust under the hit)
//     Those queries happen once per shot, whatever frame is being rendered, so jumping to any t rebuilds the same
//     three bullets and a target that keeps walking after a shot cannot bend a tracer already in the air;
//   * the tracer is a world-space segment launch_i -> hit_i with a small height arc; its glowing head and its
//     (short, fixed-age) tail live inside the two anchors, and the sprite's head is rotated to the *projected*
//     flight direction; the warm floor shadow and the hit dust are grounded in world x/y;
//   * the muzzle flash, the hit spark and the target stagger are all positioned from the captured anchors, so the
//     eight ground facings only rotate the fired-from hand (the target stays put, facing the caster), which is what
//     makes the volley read like three aimed shots from the caster's hand;
//   * the target's small recoil is authored as `scene.target.moveAt`: a quick shove away from the caster starts on
//     each hit beat and decays before the next shot, so the captured chest anchors are exactly the un-recoiled ones.
//
// Timeline: upstream 2.6 s one-shot, kept whole (no tail compression needed). Casings stay on the floor until the
// very end of the sample, which also keeps the last frame before `duration` non-empty.

import { TAU, clamp, ease, fitPalette, lerp, normalizeFacing, rand, randRange, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import { disc, glowPx, groundDisc, groundRing, orientedSprite, projectWorld, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/moves/pistol-shots.js";

export const id = "pistol-shots";
export const name = "三连枪击";
export const referenceEffectId = "pixelfx:moves/pistol-shots";
export const duration = 2.6;
export const loop = false;
export const defaultSeed = 6;
export const description =
  "保留上游三连发节拍 0.14/0.42/0.70s 与 0.12s 弹道：每发独立固定时刻捕获手部发射点与 target.hit 命中点（斜俯视），" +
  "逐发枪口焰/曳光/命中火花，目标每发后仰；上游 2.6s 一次性的收尾完整保留（弹壳与残烟落地）。";

export const keyframes = Object.freeze([
  { t: 0.14, label: "第一发出手" },
  { t: 0.26, label: "第一发命中" },
  { t: 0.42, label: "第二发出手" },
  { t: 0.54, label: "第二发命中" },
  { t: 0.7, label: "第三发出手" },
  { t: 0.82, label: "第三发命中" },
  { t: 1.4, label: "余波 / 弹壳落定" },
]);

// ---- timeline (seconds) -------------------------------------------------------------------------
const DURATION = 2.6; // upstream one-shot length, unchanged
const SHOTS = Object.freeze([0.14, 0.42, 0.7]);
const FLY = 0.12; // upstream `FLY`: the tracer crosses the floor in 0.12 s
const HIT_TIMES = Object.freeze(SHOTS.map((t) => t + FLY)); // 0.26 / 0.54 / 0.82
const MUZZLE_LIFE = 0.18; // the flash itself is ~2 frames, a short smoke curl follows
const FLASH_AGE = 0.06;
const HIT_LIFE = 0.36;
const DUST_LIFE = 0.42;
const TRACER_BACK = 0.034; // seconds of flight kept behind the slug (fixed age -> inside the two anchors)
const TRACER_TRAIL_STEP = 0.008; // world-space tracer emission step (frozen where it was shed)
const ARC = 3.4; // small world-z arc over the 0.12 s crossing

// ---- palettes (upstream defaults, resampled) ----------------------------------------------------
const FIRE = fitPalette(
  ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"],
  9,
);
const SMOKE = fitPalette(["#26222e", "#3b3644", "#544e5e", "#6f6979", "#8c8596", "#aca5b5"], 6);
const BRASS = fitPalette(["#4a2e10", "#8c5c1c", "#d9a441", "#ffe39a"], 4);
const DUST = Object.freeze({ body: "#8a8496", shade: "#6e6470", light: "#b2acb8" });

// The reference scene's built-in feet (same constants as work/oblique/scene/layout.mjs ACTORS): the target stagger
// is authored relative to them, so it only depends on the scene's fixed staging, never on the current facing.
const CASTER_BASE = Object.freeze({ x: -70, y: 34 });
const TARGET_BASE = Object.freeze({ x: 82, y: -30 });
const AWAY_LEN = Math.hypot(TARGET_BASE.x - CASTER_BASE.x, TARGET_BASE.y - CASTER_BASE.y);
const AWAY = Object.freeze({
  x: (TARGET_BASE.x - CASTER_BASE.x) / AWAY_LEN,
  y: (TARGET_BASE.y - CASTER_BASE.y) / AWAY_LEN,
});

// ---- anchors: captured once per shot at its own fixed times --------------------------------------

const fallbackLaunch = (facing, i) => ({ x: facing.x * (8 + i * 3), y: facing.y * (8 + i * 3), z: 10 + i });
const fallbackHit = (facing, i) => ({ x: facing.x * 120 + i * 8, y: facing.y * 120 + i * 4, z: 10 });
const fallbackFeet = (facing, i) => ({ x: facing.x * 120 + i * 8, y: facing.y * 120 + i * 4, z: 0 });

/**
 * The three shots' committed anchors. Every entry queries the scene only at *its own* fixed shot/hit times, so a
 * render at any other t (before, between, after the volley) rebuilds exactly the same three bullets.
 */
export function shotAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  return SHOTS.map((shotT, i) => {
    const hitT = shotT + FLY;
    return {
      i,
      shotT,
      hitT,
      launch: anchorOf(resolveAnchor, "caster", "hand", shotT, fallbackLaunch(f, i)),
      hit: anchorOf(resolveAnchor, "target", "hit", hitT, fallbackHit(f, i)),
      feet: anchorOf(resolveAnchor, "target", "feet", hitT, fallbackFeet(f, i)),
    };
  });
}

/** A point on the shot's world segment (clamped to [shotT, hitT]) with its own small height arc. */
function flightPoint(shot, t) {
  const q = clamp(t, shot.shotT, shot.hitT);
  const p = seg(q, shot.shotT, shot.hitT);
  const world = {
    x: lerp(shot.launch.x, shot.hit.x, p),
    y: lerp(shot.launch.y, shot.hit.y, p),
    z: lerp(shot.launch.z, shot.hit.z, p) + ARC * Math.sin(Math.PI * p),
  };
  return { p, world, ground: { x: world.x, y: world.y } };
}

/** The flying bullet at time t (null outside the 0.12 s crossing). */
export function flightAt(shot, t) {
  if (!(t >= shot.shotT && t < shot.hitT)) return null;
  return flightPoint(shot, t);
}

/**
 * The visible tracer at t: a fixed-age tail (head minus TRACER_BACK seconds of flight) up to the slug itself.
 * Both ends are clamped to [shotT, hitT], so the whole streak always stays between the two captured anchors.
 */
export function tracerRange(shot, t) {
  if (!(t >= shot.shotT && t < shot.hitT)) return null;
  const head = flightPoint(shot, t);
  const tail = flightPoint(shot, Math.max(shot.shotT, t - TRACER_BACK));
  return { head, tail };
}

/** Deterministic world points the tracer sheds: each entry only depends on its own emission time. */
export function tracerTrailAt(shot, t, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  if (!(t > shot.shotT)) return out;
  const until = Math.min(t, shot.hitT);
  for (let te = shot.shotT; te <= until + 1e-9; te += TRACER_TRAIL_STEP) {
    const f = flightPoint(shot, te);
    const k = Math.floor(te * 1000);
    out.push({
      te,
      world: {
        x: f.world.x + randRange(S, shot.i * 101 + k, 21, -0.7, 0.7),
        y: f.world.y + randRange(S, shot.i * 101 + k, 22, -0.7, 0.7),
        z: f.world.z + randRange(S, shot.i * 101 + k, 23, -0.7, 0.7),
      },
    });
  }
  return out;
}

/** Screen-space heading of a shot (the projected flight direction) — used by the oriented muzzle/tracer sprite. */
export function screenHeading(project, shot) {
  const a = projectWorld(project, shot.launch);
  const b = projectWorld(project, shot.hit);
  return Math.atan2(b.y - a.y, b.x - a.x);
}

/** The target's per-shot stagger: a quick shove away from the caster that decays before the next beat. */
export function targetMoveAt(t, _context = {}) {
  const time = Number.isFinite(t) ? t : 0;
  let k = 0;
  for (const hitT of HIT_TIMES) {
    const age = time - hitT;
    if (age <= 0) continue;
    k += Math.min(1, age / 0.06) * Math.exp(-age / 0.26);
  }
  return { x: TARGET_BASE.x + AWAY.x * 2.1 * k, y: TARGET_BASE.y + AWAY.y * 2.1 * k, z: 0 };
}

/** Scene declaration: only the target staggers; the caster keeps the reference scene's fixed feet. */
export const scene = Object.freeze({ target: Object.freeze({ moveAt: targetMoveAt }) });

// ---- stage / telemetry ---------------------------------------------------------------------------

/** Named stage of the volley at t (ready -> shot beats -> settled). */
export function stageAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time < SHOTS[0]) return "ready";
  for (let i = SHOTS.length - 1; i >= 0; i -= 1) {
    if (time >= HIT_TIMES[i]) return time < HIT_TIMES[i] + HIT_LIFE ? `hit-${i}` : i === SHOTS.length - 1 ? "settled" : `after-hit-${i}`;
    if (time >= SHOTS[i]) return `shot-${i}`;
  }
  return "settled";
}

/** Pure telemetry: committed anchors plus the bullets/hits/casings alive at t (used by the acceptance suite). */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const anchors = shotAnchors(resolveAnchor, facing);
  return {
    t: time,
    stage: stageAt(time),
    anchors,
    tracers: anchors
      .map((shot) => {
        const f = flightAt(shot, time);
        return f ? { i: shot.i, p: f.p, world: f.world, ground: f.ground } : null;
      })
      .filter(Boolean),
    hits: anchors
      .filter((shot) => time >= shot.hitT && time < shot.hitT + HIT_LIFE)
      .map((shot) => ({ i: shot.i, age: time - shot.hitT, world: shot.hit, groundPoint: shot.feet })),
    casings: anchors.filter((shot) => time >= shot.shotT).map((shot) => ({ i: shot.i, ...casingOf(shot, seed).at(time) })),
    targetOffset: targetMoveAt(time),
  };
}

// ---- closed-form casing (ejected shell: gravity, one bounce, then it lies on the floor) -----------

const GRAVITY = 320;

function ballisticCasing(shot, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const dx = shot.hit.x - shot.launch.x;
  const dy = shot.hit.y - shot.launch.y;
  const len = Math.hypot(dx, dy) || 1;
  const side = rand(S, shot.i, 301) < 0.5 ? 1 : -1;
  const right = { x: (-dy / len) * side, y: (dx / len) * side };
  const speed = randRange(S, shot.i, 302, 36, 58);
  const vx = right.x * speed + (dx / len) * randRange(S, shot.i, 303, -6, 6);
  const vy = right.y * speed + (dy / len) * randRange(S, shot.i, 303, -6, 6);
  const vz = randRange(S, shot.i, 304, 96, 140);
  const z0 = Math.max(2, shot.launch.z - 1.5);
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * GRAVITY * z0)) / GRAVITY;
  const vz2 = 0.34 * (vz - GRAVITY * tg1) * -1; // rebound speed after the first floor touch
  const tg2 = Math.max(0, (2 * vz2) / GRAVITY);
  const vx2 = vx * 0.45;
  const vy2 = vy * 0.45;
  const landT = shot.shotT + tg1 + tg2;
  const p1 = { x: shot.launch.x + vx * tg1, y: shot.launch.y + vy * tg1 };
  const rest = { x: p1.x + vx2 * tg2, y: p1.y + vy2 * tg2 };
  return {
    i: shot.i,
    spawnT: shot.shotT,
    z0,
    vx,
    vy,
    vz,
    vx2,
    vy2,
    tg1,
    tg2,
    landT,
    rest,
    spin: randRange(S, shot.i, 305, 14, 30) * side,
    zAt(t) {
      const age = t - shot.shotT;
      if (age <= 0) return z0;
      if (age <= tg1) return Math.max(0, z0 + vz * age - 0.5 * GRAVITY * age * age);
      if (age <= tg1 + tg2) {
        const a = age - tg1;
        return Math.max(0, vz2 * a - 0.5 * GRAVITY * a * a);
      }
      return 0;
    },
    groundAt(t) {
      const age = t - shot.shotT;
      if (age <= 0) return { x: shot.launch.x, y: shot.launch.y };
      if (age <= tg1) return { x: shot.launch.x + vx * age, y: shot.launch.y + vy * age };
      if (age <= tg1 + tg2) {
        const a = age - tg1;
        return { x: p1.x + vx2 * a, y: p1.y + vy2 * a };
      }
      return { ...rest };
    },
    at(t) {
      return { z: this.zAt(t), ground: this.groundAt(t) };
    },
  };
}

/** Stateless casing spec for one shot: it only depends on that shot's captured anchors and the seed. */
function casingOf(shot, seed) {
  return ballisticCasing(shot, seed);
}

// ---- drawing: ready glint / muzzle flash ---------------------------------------------------------

function drawReady(ctx, project, t, hand, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, hand);
  const f = Math.floor(t * 30);
  const k = 0.5 + 0.5 * Math.sin(t * 8);
  glowPx(ctx, p.x, p.y, 3 + 2 * k, FIRE[4], 0.16 + 0.1 * k);
  px(ctx, p.x, p.y, FIRE[7], 0.5 + 0.3 * k);
  for (let i = 0; i < 3; i += 1) {
    if (rand(S, f, i + 701) > 0.7) continue;
    const a = rand(S, i, 702) * TAU;
    px(ctx, p.x + Math.cos(a) * (2 + rand(S, i, 703) * 2), p.y + Math.sin(a) * 1.6, FIRE[5], 0.55);
  }
}

const MUZZLE_PIXELS = (() => {
  // a five-lobe ragged star, local +x = heading (adapted from the upstream muzzle-pistol `flash`)
  const list = [];
  const lobes = [
    { a: 0, len: 9 },
    { a: -0.36, len: 6 },
    { a: 0.36, len: 6 },
    { a: -0.75, len: 4 },
    { a: 0.75, len: 4 },
  ];
  for (const lobe of lobes) {
    for (let d = 0; d <= lobe.len; d += 0.5) {
      const u = d / lobe.len;
      const x = Math.cos(lobe.a) * d;
      const y = Math.sin(lobe.a) * d;
      const color = u < 0.3 ? "#ffffff" : u < 0.62 ? FIRE[7] : u < 0.85 ? FIRE[5] : FIRE[3];
      list.push([x, y, color, 1 - u * 0.55]);
      if (u < 0.45) list.push([x, y + (lobe.a < 0 ? -1 : 1), u < 0.2 ? "#ffffff" : FIRE[6], 0.7]);
    }
  }
  return list;
})();

function drawMuzzle(ctx, project, t, shot, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - shot.shotT;
  if (age < 0 || age > MUZZLE_LIFE) return;
  const p = projectWorld(project, shot.launch);
  const heading = screenHeading(project, shot);
  const flash = 1 - clamp(age / FLASH_AGE);
  if (flash > 0.02) {
    glowPx(ctx, p.x, p.y, 10 + 14 * flash, FIRE[4], 0.55 * flash);
    glowPx(ctx, p.x, p.y, 4 + 6 * flash, "#ffffff", 0.6 * flash);
    orientedSprite(ctx, p.x, p.y, heading, MUZZLE_PIXELS, 0.55 + 0.45 * flash);
  }
  // a handful of forward sparks and unburnt powder grains, falling
  for (let i = 0; i < 7; i += 1) {
    const key = shot.i * 17 + i;
    const life = randRange(S, key, 711, 0.07, 0.15);
    if (age > life) continue;
    const a = heading + randRange(S, key, 712, -0.32, 0.32);
    const sp = randRange(S, key, 713, 70, 190);
    const d = sp * age;
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d + 120 * age * age;
    const u = age / life;
    px(ctx, x, y, u < 0.45 ? "#ffffff" : FIRE[5], 1 - u);
  }
  // the smoke curl: short, drifting up and slightly back over the muzzle
  const smokeAge = age - 0.02;
  if (smokeAge > 0) {
    const u = clamp(smokeAge / (MUZZLE_LIFE - 0.02));
    const drift = -Math.cos(heading) * 6 * smokeAge;
    const rise = 18 * smokeAge;
    for (let i = 0; i < 5; i += 1) {
      const key = shot.i * 23 + i;
      const jx = randRange(S, key, 721, -2.5, 2.5);
      const jy = randRange(S, key, 722, -2, 2);
      const q = { x: p.x + drift + jx, y: p.y - rise + jy };
      if (rand(S, key, 723) > 0.4 + 0.6 * u) {
        px(ctx, q.x, q.y, i < 2 ? SMOKE[1] : SMOKE[2], (1 - u) * 0.5);
      }
    }
  }
  // the flash lights the floor under the hand
  const floor = projectWorld(project, { x: shot.launch.x, y: shot.launch.y, z: 0 });
  if (flash > 0.02) glowPx(ctx, floor.x, floor.y, 12 + 8 * flash, FIRE[3], 0.16 * flash);
}

// ---- drawing: tracer -----------------------------------------------------------------------------

function drawTracer(ctx, project, t, shot, seed) {
  const range = tracerRange(shot, t);
  if (!range) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const a = projectWorld(project, range.tail.world);
  const b = projectWorld(project, range.head.world);
  // frozen smoke/fire puffs shed at fixed flight times (they stay where they were shed)
  for (const point of tracerTrailAt(shot, t, S)) {
    const q = projectWorld(project, point.world);
    const age = t - point.te;
    const fade = clamp(1 - age / 0.24);
    if (fade <= 0.02) continue;
    if (age < 0.05) {
      px(ctx, q.x, q.y, FIRE[5], fade * 0.7);
    } else if (rand(S, Math.floor(point.te * 1000), 31) > 0.45) {
      px(ctx, q.x, q.y, SMOKE[2], fade * 0.45);
    }
  }
  // the tracer body: white-hot head, gold middle, red cooling tail (downstream -> upstream)
  const N = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 1.2));
  for (let i = 0; i <= N; i += 1) {
    const u = i / N; // 0 at the tail, 1 at the slug
    const x = lerp(a.x, b.x, u);
    const y = lerp(a.y, b.y, u);
    const color = u > 0.72 ? "#ffffff" : u > 0.46 ? FIRE[7] : u > 0.22 ? FIRE[5] : FIRE[3];
    px(ctx, x, y, color, 0.35 + 0.65 * u);
    if (u > 0.5) px(ctx, x, y + (u > 0.8 ? 1 : 0), u > 0.8 ? FIRE[6] : FIRE[4], 0.7 * u);
  }
  // slug head + light
  glowPx(ctx, b.x, b.y, 9, FIRE[4], 0.4);
  glowPx(ctx, b.x, b.y, 4, "#ffffff", 0.55);
  sparkle(ctx, b.x, b.y, 1, "#ffffff", FIRE[7], 0.8);
  // one-pixel warm light on the floor below the bullet
  const ground = projectWorld(project, { x: range.head.ground.x, y: range.head.ground.y, z: 0 });
  px(ctx, ground.x, ground.y, FIRE[2], 0.3);
}

// ---- drawing: hit spark --------------------------------------------------------------------------

function drawHit(ctx, project, t, shot, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - shot.hitT;
  if (age < 0 || age > HIT_LIFE) return;
  const p = projectWorld(project, shot.hit);
  const heading = screenHeading(project, shot);
  const feet = projectWorld(project, shot.feet);
  const punch = 1 - clamp(age / 0.07);
  if (punch > 0.02) {
    disc(ctx, p.x, p.y, 2 + 7 * punch, "#ffffff", 0.85 * punch);
    glowPx(ctx, p.x, p.y, 12 + 14 * punch, FIRE[4], 0.5 * punch);
    glowPx(ctx, p.x, p.y, 26 + 10 * punch, FIRE[3], 0.2 * punch);
  }
  // the cross flare: one long ray along the blow, a stub behind, two unequal arms across
  const flare = 1 - clamp(age / 0.12);
  if (flare > 0.02) {
    const rays = [
      { a: heading, len: 27, w: 2 },
      { a: heading + Math.PI, len: 8, w: 1 },
      { a: heading - Math.PI / 2, len: 13, w: 1 },
      { a: heading + Math.PI / 2, len: 9, w: 1 },
      { a: heading - Math.PI / 4, len: 6, w: 0 },
    ];
    for (const ray of rays) {
      const L = ray.len * (0.55 + 0.45 * flare);
      for (let d = 1; d <= L; d += 1) {
        const u = d / L;
        const x = p.x + Math.cos(ray.a) * d;
        const y = p.y + Math.sin(ray.a) * d;
        const color = u < 0.28 ? "#ffffff" : u < 0.62 ? FIRE[7] : FIRE[4];
        px(ctx, x, y, color, flare * (1 - u * 0.45));
        if (ray.w > 1 && d < L * 0.55) {
          px(ctx, x + Math.cos(ray.a + Math.PI / 2) * 0.9, y + Math.sin(ray.a + Math.PI / 2) * 0.9, FIRE[6], 0.55 * flare);
        }
      }
    }
    // white diamond core (upstream hit-spark diamond)
    const R = Math.max(1, Math.round(3.4 * flare));
    for (let dy = -R - 1; dy <= R + 1; dy += 1) {
      for (let dx = -R - 1; dx <= R + 1; dx += 1) {
        const m = Math.abs(dx) + Math.abs(dy);
        if (m <= R) px(ctx, p.x + dx, p.y + dy, "#ffffff", flare);
        else if (m === R + 1) px(ctx, p.x + dx, p.y + dy, FIRE[7], flare * 0.75);
      }
    }
  }
  // spark cone sprayed along the blow, falling onto the floor line
  for (let i = 0; i < 12; i += 1) {
    const key = shot.i * 31 + i;
    const life = randRange(S, key, 731, 0.14, HIT_LIFE);
    if (age > life) continue;
    const u = age / life;
    const a = heading + randRange(S, key, 732, -0.72, 0.34);
    const sp = randRange(S, key, 733, 70, 200);
    const up = randRange(S, key, 734, 25, 90);
    let x = p.x + Math.cos(a) * sp * age;
    let y = p.y + Math.sin(a) * sp * age - up * age + 300 * age * age;
    if (y > feet.y) y = feet.y;
    px(ctx, x, y, u < 0.4 ? FIRE[7] : u < 0.72 ? FIRE[5] : FIRE[3], 1 - u * u);
  }
  // hot chips knocked off, they tick off the floor and cool
  for (let i = 0; i < 7; i += 1) {
    const key = shot.i * 37 + i;
    const life = randRange(S, key, 741, 0.22, DUST_LIFE + 0.1);
    if (age > life) continue;
    const u = age / life;
    const a = heading + randRange(S, key, 742, -1.0, 0.6);
    const sp = randRange(S, key, 743, 30, 110);
    let x = p.x + Math.cos(a) * sp * age;
    let y = p.y + Math.sin(a) * sp * age + 260 * age * age;
    if (y > feet.y) y = feet.y;
    px(ctx, x, y, u < 0.5 ? FIRE[6] : FIRE[3], 1 - u);
    if (y === feet.y && rand(S, key, 744) > 0.6) px(ctx, x + 1, y, DUST.body, (1 - u) * 0.5);
  }
}

function drawHitDust(ctx, project, t, shot, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - shot.hitT;
  if (age < 0 || age > DUST_LIFE) return;
  const u = clamp(age / DUST_LIFE);
  const grow = ease.outCubic(clamp(age / 0.1));
  const center = { x: shot.feet.x, y: shot.feet.y };
  groundDisc(ctx, project, center, 4 + 11 * grow, {
    step: 2,
    alphaAt: (d) => (0.42 - 0.3 * d) * (1 - u),
    colorAt: (d, wx, wy) => (rand(S, Math.round(wx) + shot.i * 13, Math.round(wy), 751) > 0.55 ? DUST.body : DUST.shade),
  });
  groundRing(ctx, project, center, { radius: 5 + 13 * grow, color: DUST.light, alpha: (1 - u) * 0.35 });
  for (let i = 0; i < 6; i += 1) {
    const key = shot.i * 11 + i;
    const a = rand(S, key, 752) * TAU;
    const d = (4 + 12 * grow) * Math.sqrt(rand(S, key, 753));
    const q = projectWorld(project, { x: center.x + Math.cos(a) * d, y: center.y + Math.sin(a) * d, z: 0.8 + rand(S, key, 754) * 2 });
    px(ctx, q.x, q.y, DUST.light, (1 - u) * 0.6);
  }
}

// ---- drawing: casing -----------------------------------------------------------------------------

function drawCasing(ctx, project, t, shot, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const casing = casingOf(shot, seed);
  if (t < casing.spawnT || t >= DURATION) return;
  const age = t - casing.spawnT;
  const z = casing.zAt(t);
  const ground = casing.groundAt(t);
  const fade = 1 - smooth(DURATION - 0.25, DURATION + 0.15, t); // still visible one frame before the end
  if (fade <= 0.02) return;
  const p = projectWorld(project, { x: ground.x, y: ground.y, z });
  if (z > 0.5) {
    const angle = casing.spin * age;
    orientedSprite(
      ctx,
      p.x,
      p.y,
      angle,
      [
        [-1.2, 0, BRASS[3], 1],
        [0, 0, BRASS[2], 1],
        [1.2, 0, BRASS[1], 1],
        [0, 1, BRASS[0], 0.9],
      ],
      fade,
    );
    if (rand(S, shot.i, Math.floor(t * 30) + 761) > 0.5) px(ctx, p.x, p.y - 2, FIRE[4], 0.35 * fade);
  } else {
    // resting shell: brass hull + dark shadow on the floor
    px(ctx, p.x, p.y, BRASS[2], fade);
    px(ctx, p.x + 1, p.y, BRASS[1], fade * 0.9);
    px(ctx, p.x, p.y + 1, "#16131c", fade * 0.55);
    if (age < casing.tg1 + casing.tg2 + 0.22) {
      const dust = (1 - clamp((age - casing.landT) / 0.22)) * fade;
      if (dust > 0.02) {
        px(ctx, p.x - 1, p.y + 1, DUST.body, 0.4 * dust);
        px(ctx, p.x + 2, p.y + 1, DUST.shade, 0.35 * dust);
      }
    }
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times are clamped to the first frame; the end of the timeline is an empty frame by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const resolveAnchor = options.resolveAnchor;

  // Three independent fixed-time captures: they never depend on the frame time.
  const anchors = shotAnchors(resolveAnchor, facing);
  const items = [];

  // ---- ground layer: tracer shadow + hit dust ----------------------------------------------------
  for (const shot of anchors) {
    const flight = flightAt(shot, time);
    if (flight) {
      items.push({
        id: `pistol-tracer-${shot.i}-shadow`,
        layer: "ground",
        groundPoint: { x: flight.ground.x, y: flight.ground.y },
        draw(ctx, project) {
          const q = projectWorld(project, { x: flight.ground.x, y: flight.ground.y, z: 0 });
          px(ctx, q.x, q.y, "#0b0a10", 0.32);
          px(ctx, q.x + 1, q.y, "#0b0a10", 0.18);
        },
      });
    }
    if (time >= shot.hitT && time < shot.hitT + DUST_LIFE) {
      items.push({
        id: `pistol-hit-${shot.i}-dust`,
        layer: "ground",
        groundPoint: { x: shot.feet.x, y: shot.feet.y },
        hitWorld: { ...shot.hit },
        draw(ctx, project) {
          drawHitDust(ctx, project, time, shot, seed);
        },
      });
    }
  }

  // ---- world layer: ready glint / muzzle / tracer / hit / casing ---------------------------------
  if (time < SHOTS[0]) {
    const hand = anchorOf(resolveAnchor, "caster", "hand", time, { x: facing.x * 6, y: facing.y * 6, z: 10 });
    items.push({
      id: "pistol-ready",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawReady(ctx, project, time, hand, seed);
      },
    });
  }
  for (const shot of anchors) {
    if (time >= shot.shotT && time < shot.shotT + MUZZLE_LIFE) {
      items.push({
        id: `pistol-muzzle-${shot.i}`,
        layer: "world",
        groundPoint: { x: shot.launch.x, y: shot.launch.y },
        actor: "caster",
        relativeOrder: 1,
        launchWorld: { ...shot.launch },
        hitWorld: { ...shot.hit },
        draw(ctx, project) {
          drawMuzzle(ctx, project, time, shot, seed);
        },
      });
    }
    const flight = flightAt(shot, time);
    if (flight) {
      items.push({
        id: `pistol-tracer-${shot.i}`,
        layer: "world",
        groundPoint: { x: flight.ground.x, y: flight.ground.y },
        launchWorld: { ...shot.launch },
        hitWorld: { ...shot.hit },
        draw(ctx, project) {
          drawTracer(ctx, project, time, shot, seed);
        },
      });
    }
    if (time >= shot.hitT && time < shot.hitT + HIT_LIFE) {
      items.push({
        id: `pistol-hit-${shot.i}`,
        layer: "world",
        groundPoint: { x: shot.feet.x, y: shot.feet.y },
        actor: "target",
        relativeOrder: 1, // the spark wraps in front of the target sprite
        hitWorld: { ...shot.hit },
        draw(ctx, project) {
          drawHit(ctx, project, time, shot, seed);
        },
      });
    }
    if (time >= shot.shotT) {
      const casing = casingOf(shot, seed);
      items.push({
        id: `pistol-casing-${shot.i}`,
        layer: "world",
        groundPoint: casing.groundAt(time),
        draw(ctx, project) {
          drawCasing(ctx, project, time, shot, seed);
        },
      });
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx pistol-shots + muzzle/tracer/hit-spark chain, MIT). */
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

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    shots: SHOTS,
    fly: FLY,
    hitTimes: HIT_TIMES,
    muzzleLife: MUZZLE_LIFE,
    flashAge: FLASH_AGE,
    hitLife: HIT_LIFE,
    dustLife: DUST_LIFE,
    tracerBack: TRACER_BACK,
    arc: ARC,
    targetStagger: 2.1,
  }),
  shotAnchors,
  flightAt,
  flightPoint,
  tracerRange,
  tracerTrailAt,
  screenHeading,
  stageAt,
  stateAt,
  targetMoveAt,
  ballisticCasing,
  casingOf,
});