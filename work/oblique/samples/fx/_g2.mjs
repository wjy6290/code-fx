// Shared rebuild helpers for the grow-G2 line (ground-area one-shots / loops: C1 ground shapes, C2 z content).
//
// The leading underscore keeps `gallery/lib/effect-coverage.mjs` from treating this file as an effect source: its
// oblique scanner only lists `work/oblique/samples/fx/*.mjs` files whose name does not start with "_"
// (the default `skipUnderscore: true` of `listJsFiles(..., { extension: ".mjs" })`). This module is therefore
// importable by every G2 sample yet is not a gallery card, exactly like the vendored category `_lib.js` files.
//
// What lives here (only what >= 3 G2 samples share):
//   * deterministic clocks: ms-quantised seamless loop clock / one-shot clock (contract §1/§7);
//   * loop-periodic / one-shot value noise to mirror the upstream `noise` helpers;
//   * closed-form particle motion (rise/fall, floor landing, ballistic debris) — a frame is a pure function of
//     (t, seed, facing, resolveAnchor), so jump-to-time is safe (contract §1, §6);
//   * the shared anchor policy: an AoE is committed to the caster's `feet@0` ground point or to the target's
//     `hit`/`feet` at the captured impact time; props/impacts never re-derive positions from a stale local copy;
//   * ground-plane primitives traced through the host `project`: ground wash, scorch stain, expanding nova band,
//     projected ring/disc, ground cracks, rune circles, puddles, advancing front bands, ripple rings;
//   * world primitives with a real height z: fire puffs / smoke / embers / spark streaks / flame tongues, dust,
//     ballistic debris chunks with tumble and floor rest, bolts, spikes/blades, rising glows/columns, hands and
//     tendrils, star / snowflake glyphs, light pools and halos;
//   * frame-item builders for the ground/world/screen layers.
//
// Everything drawn here goes through the host `project({x,y,z})` and the integer-pixel helpers from ../lib/pixel.mjs;
// screen-facing fragments (spark streaks, glyphs) are placed at the projected world position but never at a fixed
// screen coordinate otherwise.

import {
  TAU,
  clamp,
  ease,
  fitPalette,
  lerp,
  mixHex,
  normalizeFacing,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  seg,
  shade,
  smooth,
  smoothstep,
  luma,
  FACING_8,
} from "../lib/math.mjs";
import {
  disc,
  ellipseFill,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  orientedSprite,
  pixel,
  pixelText,
  projectWorld,
  px,
  rect,
  ringPx,
  sparkle,
  style,
  textPixelSize,
  whiten,
  worldLine,
  worldPx,
  drawPixelList,
  beamPx,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";

// ---- re-exports (a sample imports one module, never three) -----------------------------------------

export {
  TAU,
  clamp,
  ease,
  fitPalette,
  lerp,
  luma,
  mixHex,
  normalizeFacing,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  seg,
  shade,
  smooth,
  smoothstep,
  FACING_8,
};
export {
  beamPx,
  disc,
  drawPixelList,
  ellipseFill,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  orientedSprite,
  pixel,
  pixelText,
  projectWorld,
  px,
  rect,
  ringPx,
  sparkle,
  style,
  textPixelSize,
  whiten,
  worldLine,
  worldPx,
};

// ---- clocks (contract §1: loop frameAt(t) === frameAt(t + k*duration); one-shot t >= duration => []) -----------

/** Quantise a time to whole milliseconds (stable float equality across loop wraps). */
export const msOf = (t) => (Number.isFinite(t) ? Math.round(t * 1000) : 0);

/**
 * Seamless loop clock: `{ time, phase, index }` with `time` quantised to 1 ms and reduced into [0, duration).
 * `frameAt(t)` and `frameAt(t + k*duration)` then produce exactly the same floats.
 */
export function loopClock(t, duration) {
  const durMs = Math.round(duration * 1000);
  const q = ((msOf(t) % durMs) + durMs) % durMs;
  return { time: q / 1000, phase: q / durMs, index: q };
}

/** One-shot clock: `{ time, u }` inside [0, duration); `null` once t >= duration (the caller returns []). */
export function onceClock(t, duration) {
  if (!(Number.isFinite(t) && t < duration)) return null;
  const time = t <= 0 ? 0 : t;
  return { time, u: time / duration };
}

/** Wrap into [0, 1). */
export const wrap01 = (v) => ((v % 1) + 1) % 1;

/** Normalised clamped progress. */
export const progress = (t, a, b) => clamp((t - a) / (b - a || 1), 0, 1);

// ---- stochastic helpers -----------------------------------------------------------------------------------------

/** Smooth value noise in [-1, 1] that repeats every `period` (integer) cells — mirrors upstream `pnoise`. */
export function pnoise(x, period, seed = 0) {
  const P = Math.max(1, Math.round(period));
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = rand(seed, ((i % P) + P) % P, 1);
  const b = rand(seed, (((i + 1) % P) + P) % P, 1);
  return (a + (b - a) * u) * 2 - 1;
}

/**
 * Loop-periodic noise: `rate` wobbles per second rounded to a whole number of cycles per loop, so
 * `N(t) === N(t + duration)` exactly. Mirrors the upstream `noiseFor(D)` helper.
 */
export function loopNoise(t, duration, rate, seed = 0, off = 0) {
  const P = Math.max(1, Math.round(rate * duration));
  return pnoise((t / duration) * P + off, P, seed);
}

/** One-shot noise (no period): still a pure function of t. */
export function onceNoise(t, rate, seed = 0, off = 0) {
  return pnoise(t * rate + off, 1e9, seed);
}

/** Upstream `noiseFor`: loop-periodic for loops, plain noise for one-shots. */
export const noiseFor = (duration) =>
  duration > 0
    ? (t, rate, seed = 0, off = 0) => loopNoise(t, duration, rate, seed, off)
    : (t, rate, seed = 0, off = 0) => onceNoise(t, rate, seed, off);

/** Upstream flicker (0.74..1.0): one slow breath plus a fast crackle. */
export const flicker = (N, t, s = 0) => 0.74 + 0.16 * N(t, 7.3, 1 + s) + 0.1 * N(t, 19, 2 + s);

/**
 * Per-particle deterministic random stream: `rand(seed, i, salt0 + k)` where k advances in call order. `build`
 * runs the same call sequence every frame, so the parameters are stable; no state is carried between frames.
 */
export function makeR(seed, i, salt0 = 0) {
  let k = 0;
  const next = () => rand(seed, i, salt0 + k++);
  return {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    sign: () => (next() < 0.5 ? -1 : 1),
    chance: (p) => next() < p,
  };
}

/** Precompute a one-shot particle/site table with the same deterministic stream. */
export function tabulate(seed, count, salt, make) {
  const out = [];
  for (let i = 0; i < count; i += 1) out.push(make(makeR(seed, i, salt), i));
  return out;
}

/** Live age of a one-shot particle born at `born` (seconds), or null when it is not alive at t. */
export const liveAge = (t, born, life) => {
  const age = t - born;
  return age >= 0 && age < life ? age : null;
};

/** Life-left factor 1 (just born) -> 0 (dead) for a one-shot particle. */
export const lifeLeft = (t, born, life) => (life > 0 ? clamp(1 - (t - born) / life) : 0);

// ---- closed-form motion (no per-frame integration) --------------------------------------------------------------

/** Upward-launched body under gravity g (world z): `z0 + vz*t - g*t^2/2`. */
export const riseZ = (z0, vz, g, age) => z0 + vz * age - 0.5 * g * age * age;

/** Upward velocity of that body at `age`. */
export const riseV = (vz, g, age) => vz - g * age;

/** Exact time an upward-launched body starting at z0 with velocity vz is back on the floor (z=0). */
export function landTime(z0, vz, g) {
  return (vz + Math.sqrt(Math.max(0, vz * vz + 2 * g * Math.max(0, z0)))) / g;
}

/**
 * Same as `riseZ` but with up to three elastic bounces off the floor at z=0 (sparks/debris land and hop):
 * `restitution` is the velocity retained per bounce.
 */
export function bounceZ(z0, vz, age, g = 260, restitution = 0.42) {
  let z = z0;
  let v = vz;
  let a = age;
  for (let b = 0; b < 4; b += 1) {
    if (a <= 0) break;
    const tHit = (v + Math.sqrt(v * v + 2 * g * Math.max(0, z))) / g;
    if (a < tHit) {
      z = z + v * a - 0.5 * g * a * a;
      a = 0;
      break;
    }
    z = 0;
    v = -(v - g * tHit) * restitution;
    a -= tHit;
    if (v < 0.5) break;
  }
  return Math.max(0, z);
}

/** Straight drag-free ground displacement of an ejected droplet/ember over `age`. */
export const drift2 = (x0, y0, vx, vy, age) => ({ x: x0 + vx * age, y: y0 + vy * age });

/**
 * A closed-form ballistic body: born at `born` from `(x0,y0,z0)` with velocity `(vx,vy,vz)`, gravity `g`,
 * resting on the floor after its first landing. `zAt(t)` clamps to z0 before birth and to 0 after landing;
 * `groundAt(t)` freezes at the landing point. Optional `bounce` keeps hopping (velocity restitution).
 */
export function ballistic(born, spec) {
  const { x0, y0, z0 = 0, vx = 0, vy = 0, vz = 0, g = 300, bounce = 0, restitution = 0.4 } = spec;
  const tLand = landTime(z0, vz, g);
  const land = { x: x0 + vx * tLand, y: y0 + vy * tLand };
  return {
    born,
    landT: born + tLand,
    peakZ: z0 + (vz * vz) / (2 * g),
    zAt(t) {
      const age = t - born;
      if (age <= 0) return z0;
      if (bounce > 0 && age > tLand) return bounceZ(0, -Math.abs(vz - g * tLand) * restitution, age - tLand, g, restitution);
      if (age >= tLand) return 0;
      return Math.max(0, z0 + vz * age - 0.5 * g * age * age);
    },
    groundAt(t) {
      const age = t - born;
      if (age <= 0) return { x: x0, y: y0 };
      if (bounce > 0 && age > tLand) {
        // a hopping body keeps its horizontal velocity but loses it per bounce; keep the first landing point simple
        return land;
      }
      const a = Math.min(age, tLand);
      return { x: x0 + vx * a, y: y0 + vy * a };
    },
    /** Position the body was at two frames (or `back` seconds) earlier — used for streak tails. */
    prevAt(t, back = 1 / 30) {
      const age = t - born - back;
      if (age <= 0) return { x: x0, y: y0, z: z0 };
      if (age >= tLand) return { x: land.x, y: land.y, z: 0 };
      return { x: x0 + vx * age, y: y0 + vy * age, z: Math.max(0, z0 + vz * age - 0.5 * g * age * age) };
    },
  };
}

// ---- anchor policy (contract §3/§6: fixed-time anchor queries, never host state) --------------------------------

/** World point of an actor hook at a fixed time (authoritative anchor lookup; no local re-derivation). */
export function anchorAt(resolveAnchor, actor, hook, time, fallback) {
  return anchorOf(resolveAnchor, actor, hook, time, fallback);
}

/** Ground point ({x,y,z:0}) of an actor's feet at a fixed time. */
export function feetAt(resolveAnchor, actor = "caster", time = 0, fallback) {
  const p = anchorAt(resolveAnchor, actor, "feet", time, fallback ?? { x: 0, y: 0, z: 0 });
  return { x: p.x, y: p.y, z: p.z ?? 0 };
}

/** The AoE origin: the caster's feet when the cast began (a cast is committed to that ground point). */
export function novaOrigin(resolveAnchor, fallback = { x: 0, y: 0, z: 0 }) {
  return feetAt(resolveAnchor, "caster", 0, fallback);
}

/** The target's ground point under its feet at `time` (ground blast / landing anchor). */
export function targetGround(resolveAnchor, time = 0, fallback = { x: 82, y: -30, z: 0 }) {
  return feetAt(resolveAnchor, "target", time, fallback);
}

/** The target's chest/hit world point at `time` (impact burst centre). */
export function targetHit(resolveAnchor, time = 0, fallback = { x: 82, y: -30, z: 13 }) {
  return anchorAt(resolveAnchor, "target", "hit", time, fallback);
}

/** A ground point `dist` world units along `facing` from `origin`, optionally offset along the right vector. */
export function forwardOf(origin, facing = { x: 1, y: 0 }, dist = 0, lateral = 0) {
  const f = normalizeFacing(facing);
  const r = rightOf(f);
  return { x: origin.x + f.x * dist + r.x * lateral, y: origin.y + f.y * dist + r.y * lateral, z: 0 };
}

/** A ground point `dist` world units from `from` towards `to` (if the two coincide, returns `from`). */
export function toward(from, to, dist = 0) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: from.x + (dx / len) * dist, y: from.y + (dy / len) * dist, z: 0 };
}

/** Ground distance between two world/lateral points. */
export const dist2 = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

/** Clamp a world ground point into the visible design frame (keeps 320x180 cards readable). */
export function clampWorld(site, bounds = { x: [-150, 150], y: [-112, 112] }) {
  return { x: clamp(site.x, bounds.x[0], bounds.x[1]), y: clamp(site.y, bounds.y[0], bounds.y[1]), z: site.z ?? 0 };
}

// ---- projection helpers -----------------------------------------------------------------------------------------

/** The host projection's world-x screen scale (1 for the fixed oblique camera; kept general). */
export function xScaleOf(project) {
  return project({ x: 1, y: 0, z: 0 }).x - project({ x: 0, y: 0, z: 0 }).x;
}

/** Design pixels per world unit of height z (0.85 for the fixed camera). */
export function zScaleOf(project) {
  return project({ x: 0, y: 0, z: 0 }).y - project({ x: 0, y: 0, z: 1 }).y;
}

// ---- palettes (upstream option defaults, resampled by each sample) ----------------------------------------------

export const PAL = Object.freeze({
  // pixelfx fire ramp: dark ember -> white heart (explosions/small-explosion default palette)
  fire: ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"],
  // the dying-flame ramp: deep orange/red, no white heart (fire/_lib `EMBER`)
  ember: ["#2a0d0b", "#5c1512", "#8f221a", "#c9301f", "#e8572a", "#ff8a2a"],
  // neutral soot / ash ramps for scorch, smoke and dust
  soot: ["#0b0a10", "#16131c", "#241f2d", "#38323f", "#4f4858"],
  smoke: ["#29242f", "#3f3947", "#575060", "#6e6470", "#83777f", "#a49baa"],
  // cool grey-brown grit / rock / soil (dirt-explosion, ground-slam, quake)
  rock: ["#1a1620", "#2d2735", "#453c4e", "#5f5468", "#7d7290", "#a296b0"],
  soil: ["#241812", "#3a2418", "#55351f", "#74502d", "#9a7040", "#c09a60"],
  // water ramps (water/_lib WATER): deep teal -> white foam
  water: ["#061c33", "#0a3358", "#0f5580", "#1878a8", "#2fa3c8", "#62c9e0", "#a8ecf0", "#e8ffff"],
  foam: ["#123a55", "#1e5f7a", "#3a8fa8", "#6fc4d4", "#a8e8f0", "#ddffff", "#ffffff"],
  // ice / frost (ice/_lib): navy -> white
  ice: ["#0a1e33", "#123a55", "#1e5f7a", "#3a8fa8", "#6fc4d4", "#a8e8f0", "#ddffff", "#ffffff"],
  // storm / electric blues + violet
  storm: ["#0a0a20", "#1a1450", "#2f1e7a", "#4a2fa8", "#6a4fd0", "#9a7ff0", "#d0b8ff", "#ffffff"],
  // plasma / sci-fi energy: cyan-magenta accent
  plasma: ["#07121c", "#0f3040", "#1a6070", "#2aa0a0", "#5ce0d0", "#b0fff0", "#ffffff"],
  // arcane violet ramp (arcane/_lib): void -> white
  arcane: ["#0a0712", "#1d1233", "#34205c", "#52348f", "#7c55c8", "#a884ec", "#dcc8ff", "#ffffff"],
  // holy gold ramp (holy/_lib): deep amber -> cream/white
  holy: ["#3a2a10", "#6a521e", "#a8822e", "#d8b050", "#f2d878", "#fff0a8", "#fffad8", "#ffffff"],
  // shadow violet-black ramp (shadow/_lib): void -> pale lavender
  shadow: ["#06040c", "#140a20", "#281238", "#40205c", "#603488", "#8858b8", "#b890e0", "#f0e0ff"],
  // nature green ramp (nature/_lib): pine -> pale green
  nature: ["#0e2412", "#1a4020", "#2a6030", "#3f8a40", "#62b050", "#94d070", "#c8f0a0", "#f0ffe0"],
  // poison / acid green-yellow: sickly
  poison: ["#121a0a", "#243314", "#3e5520", "#5e7a2a", "#86a038", "#b4c84a", "#dcf06a", "#f4ffb0"],
  // scifi cyan/green hologram ramp
  scifi: ["#04121c", "#0a2838", "#124a5c", "#1e7888", "#32a8b0", "#68d8d8", "#b8f8f0", "#ffffff"],
});

/** Resample one of the ramps above (dark -> bright) to `n` entries. */
export const ramp = (palette, n) => fitPalette(palette, n);

/** Upstream `hotFirst`: the same ramp reversed (index 0 = white/hottest). */
export const hotFirst = (F) => [...F].reverse();

/** The warm glow shared by the fire family (upstream `mix(mix(H[3],H[4],0.5), WHITE, 0.25)`). */
export const fireGlow = (H) => mixHex(mixHex(H[3], H[4], 0.5), "#ffffff", 0.25);

/** Smoke ramp: neutral soot mixed a little towards the effect ramp. */
export const smokeRamp = (H) => [mixHex("#3a3340", H[3], 0.12), mixHex("#5b5566", H[5], 0.16), "#6b6270"];

// ---- frame-item builders (contract §4) -------------------------------------------------------------------------

export const groundItem = (id, groundPoint, draw) => ({ id, layer: "ground", groundPoint, draw });
export const worldItem = (id, groundPoint, draw, extra = {}) => ({ id, layer: "world", groundPoint, draw, ...extra });
export const screenItem = (id, draw) => ({ id, layer: "screen", draw });

// ---- ground-plane primitives (world coordinates, projected by the host) ----------------------------------------

/**
 * A soft ground wash / lit patch: dithered projected disc whose alpha and colour are functions of the radial
 * ratio `u` (0 centre, 1 rim) and the world offset from the centre.
 */
export function groundWash(ctx, project, site, radius, opts = {}) {
  const { z = 0, alpha = 1, step = 2, color = "#ffffff", alphaAt, colorAt, power = 2 } = opts;
  if (!(radius > 0.4) || alpha <= 0.01) return;
  groundDisc(ctx, project, site, radius, {
    step,
    z,
    alphaAt: (u, wx, wy) => alpha * (alphaAt ? alphaAt(u, wx, wy) : Math.pow(1 - u, power)),
    colorAt: (u, wx, wy) => (colorAt ? colorAt(u, wx, wy) : color),
  });
}

/**
 * A scorch stain on the floor: dithered soot with sparse cooling embers inside, fading with `alpha`.
 * `t`/`t0` drive the ember cooling (embers only near `hot` time), `fade` multiplies the whole stain.
 */
export function groundScorch(ctx, project, site, radius, opts = {}) {
  const {
    t = 0,
    t0 = 0,
    seed = 1,
    alpha = 1,
    fade = 1,
    ramp: R = PAL.soot,
    emberRamp: E = PAL.fire,
    embers = 1,
    hotLife = 1.6,
    z = 0,
  } = opts;
  if (!(radius > 0.4) || alpha * fade <= 0.01) return;
  const age = Math.max(0, t - t0);
  groundDisc(ctx, project, site, radius, {
    step: 2,
    z,
    alphaAt: (u, wx, wy) => {
      const n = rand(seed, Math.round(wx * 2), Math.round(wy * 2), 3);
      const hot = embers > 0 ? 1 - age / (hotLife + n * 0.9) : 0;
      if (hot > 0 && n < 0.03 + 0.06 * hot) return 1;
      return alpha * fade * (0.55 - u * 0.25) * (1 - smoothstep(0.72, 1, u));
    },
    colorAt: (u, wx, wy) => {
      const n = rand(seed, Math.round(wx * 2), Math.round(wy * 2), 3);
      const hot = embers > 0 ? 1 - age / (hotLife + n * 0.9) : 0;
      if (hot > 0 && n < 0.03 + 0.06 * hot) return hot > 0.7 ? E[3] : hot > 0.45 ? E[4] : hot > 0.2 ? E[5] : E[6];
      return n < 0.5 ? R[0] : R[1];
    },
  });
}

/**
 * An expanding nova/shock band on the ground: a thick world-plane annulus from `radius - thickness` to `radius`.
 * Each sub-ring is a projected world circle, so the band is a real ground width (not a squashed screen ellipse).
 * `frontHot` adds a near-side hot rim; `alphaAt(i/thick)` can reweight the layers.
 */
export function groundNovaBand(ctx, project, site, opts = {}) {
  const {
    radius = 0,
    thickness = 6,
    z = 0,
    ramp: R = PAL.fire,
    alpha = 1,
    segments = null,
    hot = true,
    layers = null,
  } = opts;
  if (!(radius > 0.6) || alpha <= 0.01) return;
  const thick = Math.max(1, Math.round(thickness));
  const ringCount = layers ? layers.length : thick;
  for (let i = 0; i < ringCount; i += 1) {
    const k = i / Math.max(1, ringCount - 1);
    const rr = radius - (layers ? layers[i].inset : k * thick);
    if (rr < 0.6) break;
    const col = layers ? layers[i].color : i < 1 ? R[7] : i < 2 ? R[6] : i < 4 ? R[5] : R[4];
    const a = layers ? layers[i].alpha : alpha * (1 - k * 0.55);
    groundRing(ctx, project, site, {
      radius: rr,
      z,
      color: col,
      alpha: a,
      segments: segments ?? Math.max(28, Math.ceil(rr * 1.5)),
    });
  }
  if (hot && radius > 8) {
    const n = Math.max(20, Math.ceil(radius * 1.2));
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * TAU;
      const sin = Math.sin(a);
      if (sin < 0.15) continue;
      const p = project({ x: site.x + Math.cos(a) * radius, y: site.y + sin * radius, z });
      px(ctx, p.x, p.y, sin > 0.7 ? "#ffffff" : R[6], alpha * (0.5 + 0.5 * sin));
    }
  }
}

/**
 * Radial ground cracks: jagged world-space polylines running out from `site`, fading with `alpha`.
 * `reach` is the nominal radius; each crack stops at a seeded distance and forks once.
 */
export function groundCracks(ctx, project, site, opts = {}) {
  const {
    reach = 40,
    count = 9,
    seed = 1,
    alpha = 1,
    color = "#2a2432",
    hotColor = null,
    z = 0,
    width = 1.6,
    fork = 0.45,
  } = opts;
  if (!(reach > 1) || alpha <= 0.01) return;
  for (let i = 0; i < count; i += 1) {
    const r = makeR(seed, i, 700);
    const a = (i / count) * TAU + r.range(-0.22, 0.22);
    const len = reach * r.range(0.45, 1);
    const segs = Math.max(4, Math.round(len / 5));
    let prev = project({ x: site.x, y: site.y, z });
    const wob = r.range(0.1, 0.35);
    for (let s = 1; s <= segs; s += 1) {
      const u = s / segs;
      const ang = a + Math.sin(u * 7 + i) * wob * u;
      const d = len * u;
      const q = project({ x: site.x + Math.cos(ang) * d, y: site.y + Math.sin(ang) * d, z });
      linePx(ctx, prev.x, prev.y, q.x, q.y, color, alpha * (1 - u * 0.6));
      if (hotColor && s < segs * 0.55 && (s + i) % 2 === 0) {
        linePx(ctx, prev.x, prev.y - 1, q.x, q.y - 1, hotColor, alpha * (0.55 - u * 0.4));
      }
      if (s === Math.round(segs * (0.4 + fork * 0.3)) && fork > 0.05) {
        const fa = ang + r.range(-0.9, 0.9);
        const fd = len * r.range(0.18, 0.3);
        const fq = project({ x: site.x + Math.cos(fa) * (d + fd), y: site.y + Math.sin(fa) * (d + fd), z });
        linePx(ctx, q.x, q.y, fq.x, fq.y, color, alpha * (0.7 - u * 0.4));
      }
      prev = q;
    }
  }
}

/**
 * A rune circle lying flat on the ground: dithered fill, two projected rings, tick glyphs and a bright arc
 * sweeping the rim. `phase` (0..1) drives rotation so a loop sample can be periodic.
 */
export function groundRuneCircle(ctx, project, site, radius, palette, opts = {}) {
  const { phase = 0, alpha = 1, z = 0, ticks = 12, glow = 0.16, spin = 1, inner = 0.62, color = null } = opts;
  if (!(alpha > 0.01) || !(radius > 1)) return;
  const C = palette;
  const tint = color ?? C[3];
  groundDisc(ctx, project, site, radius, {
    step: Math.max(2, Math.round(radius / 12)),
    z,
    alphaAt: (u) => alpha * glow * (1 - u),
    colorAt: () => C[2],
  });
  groundRing(ctx, project, site, { radius, z, thickness: 1, color: tint, alpha: alpha * 0.9 });
  groundRing(ctx, project, site, { radius: radius * inner, z, thickness: 1, color: C[3], alpha: alpha * 0.7 });
  const glyphs = Math.max(4, Math.round(ticks));
  const sweep = phase * TAU * spin;
  for (let i = 0; i < glyphs; i += 1) {
    const a = (i / glyphs) * TAU + sweep;
    const r0 = radius * 0.72;
    const r1 = radius * (0.9 + 0.04 * Math.sin(phase * TAU * 4 + i));
    const p0 = project({ x: site.x + Math.cos(a) * r0, y: site.y + Math.sin(a) * r0, z });
    const p1 = project({ x: site.x + Math.cos(a) * r1, y: site.y + Math.sin(a) * r1, z });
    linePx(ctx, p0.x, p0.y, p1.x, p1.y, C[5], alpha * 0.85);
  }
  for (let i = 0; i < 10; i += 1) {
    const a = sweep * 1.6 + (i / 10) * 0.9;
    const p = project({ x: site.x + Math.cos(a) * radius, y: site.y + Math.sin(a) * radius, z });
    px(ctx, p.x, p.y, C[6], alpha);
  }
}

/**
 * An irregular puddle/sludge patch on the ground: an off-centre projected disc cluster with a sheen and optional
 * bubbles. Loop samples drive `phase` (0..1) for the sheen sweep / bubble pop.
 */
export function groundPuddle(ctx, project, site, radius, palette, opts = {}) {
  const { phase = 0, alpha = 1, seed = 1, z = 0, bubbles = 0, t = 0, thin = 0.55 } = opts;
  if (!(alpha > 0.01) || !(radius > 1)) return;
  const C = palette;
  groundDisc(ctx, project, site, radius, {
    step: 3,
    z,
    alphaAt: (u, wx, wy) => {
      const n = rand(seed, Math.round(wx), Math.round(wy), 5);
      return alpha * (n < 0.12 ? 0 : thin * (1 - u * u));
    },
    colorAt: (u, wx, wy) => {
      const n = rand(seed, Math.round(wx), Math.round(wy), 5);
      return n < 0.3 ? C[2] : n < 0.85 ? C[1] : C[0];
    },
  });
  // a bright sheen arc sweeping with the loop phase
  const a0 = phase * TAU;
  for (let i = 0; i < 14; i += 1) {
    const a = a0 + (i / 14) * 1.1;
    const p = project({ x: site.x + Math.cos(a) * radius * 0.7, y: site.y + Math.sin(a) * radius * 0.7, z });
    px(ctx, p.x, p.y, C[4], alpha * 0.7);
  }
  for (let i = 0; i < bubbles; i += 1) {
    const r = makeR(seed, i, 880);
    const d = radius * r.range(0.1, 0.85);
    const a = r.range(0, TAU);
    const bp = project({ x: site.x + Math.cos(a) * d, y: site.y + Math.sin(a) * d, z });
    const pop = Math.sin(phase * TAU * 2 + i * 2.1);
    if (pop > 0.2) px(ctx, bp.x, bp.y, C[5], alpha * 0.9);
  }
}

/**
 * An advancing water/energy front on the ground: a flat band perpendicular to `facing`, at ground distance
 * `distance` from `origin`, with `length` half-width. Drawn as projected world segments so it lives in the plane.
 */
export function groundFrontBand(ctx, project, origin, facing, opts = {}) {
  const { distance = 0, length = 40, thickness = 3, z = 0, palette = PAL.water, alpha = 1, steps = null } = opts;
  if (!(length > 0.5) || alpha <= 0.01) return;
  const f = normalizeFacing(facing);
  const r = rightOf(f);
  const n = steps ?? Math.max(8, Math.ceil(length / 4));
  for (let k = 0; k < thickness; k += 1) {
    const d = distance - k * 1.4;
    if (d < -2) continue;
    const col = k === 0 ? palette[7] : k < 2 ? palette[6] : k < 4 ? palette[5] : palette[4];
    const a = alpha * (1 - k / (thickness + 1));
    for (let i = 0; i <= n; i += 1) {
      const u = (i / n) * 2 - 1;
      const p = project({ x: origin.x + f.x * d + r.x * u * length, y: origin.y + f.y * d + r.y * u * length, z });
      px(ctx, p.x, p.y, col, a);
    }
  }
}

/** A single projected ground ripple ring (thin, in-plane). */
export function groundRipple(ctx, project, site, radius, color, alpha, z = 0, thickness = 1) {
  if (!(radius > 0.6) || alpha <= 0.01) return;
  groundRing(ctx, project, site, { radius, z, thickness, color, alpha, segments: Math.max(24, Math.ceil(radius * 1.5)) });
}

/** The warm/cold light pool an emitter casts on the floor (dithered projected disc). */
export function groundLightPool(ctx, project, site, radius, color, alpha, step = 3) {
  if (!(alpha > 0.01) || !(radius > 0.5)) return;
  groundDisc(ctx, project, site, radius, {
    step,
    alphaAt: (u) => alpha * (1 - u) * (1 - u),
    colorAt: () => color,
  });
}

/** A dark soft shadow blob under a floating object (projected ground disc, so it flattens with depth). */
export function groundShadow(ctx, project, site, radius, alpha = 0.35) {
  groundDisc(ctx, project, site, radius, {
    step: 2,
    alphaAt: (u) => alpha * (1 - u) * (1 - u),
    colorAt: () => "#000000",
  });
}

// ---- world primitives (real height z, projected through the host) ----------------------------------------------

/**
 * A ball of fire with life left `k` (1 new -> 0 gone), cooling down the hot-first ramp `H`.
 * `size` is the world-unit radius at full bloom; the puff bulges quickly then shrinks.
 */
export function firePuff(ctx, project, world, k, size, H, opts = {}) {
  const { glowK = 0.16, alpha = 1, tx = 0, ty = -1 } = opts;
  if (!(k > 0) || !(size > 0.1) || alpha <= 0.01) return;
  const n = H.length;
  const age = 1 - k;
  const heat = Math.min(0.999, Math.pow(age, 0.62));
  const idx = Math.min(n - 2, Math.floor(heat * (n - 1)));
  const r = size * (0.55 + 0.45 * Math.min(1, age * 7)) * (1 - age * 0.55);
  const p = project(world);
  if (idx >= n - 2) {
    disc(ctx, p.x, p.y, r, H[idx], Math.min(1, k * 3) * 0.85 * alpha);
    return;
  }
  if (r < 0.6) return;
  disc(ctx, p.x, p.y, r, H[Math.min(n - 1, idx + 2)], (k > 0.5 ? 0.9 : 0.6) * alpha);
  disc(ctx, p.x - r * 0.16, p.y - r * 0.22, r * 0.78, H[idx], alpha);
  if (r > 1.6) disc(ctx, p.x + tx * r * 0.9, p.y + ty * r * 0.9, r * 0.42, H[idx], 0.9 * alpha);
  if (idx <= 3 && r > 1.8) disc(ctx, p.x - r * 0.28, p.y - r * 0.34, r * 0.36, H[Math.max(0, idx - 1)], alpha);
  if (idx < 6) glowPx(ctx, p.x, p.y, r * 2.2 + 1, H[idx], glowK * k * alpha);
}

/** A soft puff of smoke with life left `k` (1 young -> 0 gone). */
export function smokePuff(ctx, project, world, k, size, SMOKE, opts = {}) {
  const { aMul = 1, tint = null, alpha = 1 } = opts;
  if (!(k > 0) || !(size > 0.1) || alpha <= 0.01) return;
  const age = 1 - k;
  const p = project(world);
  const r = size * (0.65 + Math.min(1, age * 2.5) * 0.45 + age * 0.4);
  const a = Math.min(1, age * 12) * Math.min(1, k * 2.4) * 0.58 * aMul * alpha;
  const c = tint ?? SMOKE[0];
  disc(ctx, p.x, p.y, r, c, a * 0.45);
  disc(ctx, p.x + r * 0.05, p.y + r * 0.06, r * 0.74, SMOKE[1] ?? c, a * 0.62);
  if (age < 0.5) disc(ctx, p.x - r * 0.22, p.y - r * 0.3, r * 0.5, mixHex(c, "#ffffff", 0.12), a * 0.4 * (1 - age * 2));
}

/** An ember with life left `k`, cooling through `cols` [hot, warm, cool, rim]; flickers out near the end. */
export function emberPx(ctx, project, world, k, size, cols, ph) {
  if (!(k > 0)) return;
  if (k < 0.25 && Math.sin(ph) < 0) return;
  const p = project(world);
  const c = k > 0.6 ? cols[0] : k > 0.3 ? cols[1] : cols[2];
  if (size >= 2) {
    const rim = k > 0.45 ? cols[2] : cols[3];
    px(ctx, p.x - 1, p.y, rim);
    px(ctx, p.x + 1, p.y, rim);
    px(ctx, p.x, p.y - 1, rim);
    px(ctx, p.x, p.y + 1, rim);
    px(ctx, p.x, p.y, c);
    glowPx(ctx, p.x, p.y, 6, c, 0.4 * k);
    return;
  }
  px(ctx, p.x, p.y, c);
  if (size > 1.4) px(ctx, p.x, p.y + 1, cols[3]);
  glowPx(ctx, p.x, p.y, 2.5 + size, c, 0.3 * k);
}

/**
 * A spark/droplet streak: `worldNow` and `worldPrev` are the body's positions a moment apart; the streak is
 * drawn along the projected velocity with a hot head and a cooler tail.
 */
export function sparkStreak(ctx, project, worldNow, worldPrev, k, cols) {
  if (!(k > 0)) return;
  const now = project(worldNow);
  const prev = project(worldPrev);
  const head = k > 0.6 ? cols[0] : k > 0.3 ? cols[1] : cols[2];
  const tail = k > 0.5 ? cols[3] ?? cols[2] : cols[1];
  linePx(ctx, prev.x, prev.y, now.x, now.y, tail, 0.85 * k);
  px(ctx, now.x, now.y, head);
  glowPx(ctx, now.x, now.y, 2.5, head, 0.35 * k);
}

/**
 * One flame tongue standing on the ground at `site + (dx, dy)`, `h` world units tall.
 *
 * A flame is stacked rows of horizontal runs up world z: every row is projected through the host, so a tall
 * tongue climbs the design canvas exactly like the oblique camera sees it. `layers` are upstream layer tables
 * `[widthShare, heightShare, hotFirstRampIndex]`, outermost (cool red) first and hottest last.
 */
export function flameTongue(ctx, project, spec) {
  const {
    site,
    dx = 0,
    dy = 0,
    baseZ = 0,
    h,
    w,
    sweep = 0,
    lean = 0,
    N,
    t = 0,
    seed = 1,
    i = 0,
    H,
    layers = [
      [1, 1, 6],
      [0.76, 0.86, 4],
      [0.54, 0.68, 2],
      [0.3, 0.42, 0],
    ],
    jit = 0.5,
    wob = 1.1,
    alpha = 1,
  } = spec;
  if (!(h >= 0.6) || !(w >= 0.2) || alpha <= 0.01) return;
  const layersUse = layers;
  const n = (seed * 7 + i) * 13;
  for (let li = 0; li < layersUse.length; li += 1) {
    const [lw, lh, ri] = layersUse[li];
    const L = Math.max(1, h * lh);
    const rows = Math.max(3, Math.round(L / 0.8));
    const col = H[clamp(ri, 0, H.length - 1)];
    for (let r = 0; r <= rows; r += 1) {
      const u = r / rows;
      const z = baseZ + L * u;
      const half =
        w * lw * Math.pow(1 - u, 0.85) * Math.min(1, (r + 1.5) / 3.5) +
        (N ? N(t, 9, seed + i * 3 + li, r * 0.45) : 0) * jit;
      if (half < 0.3) continue;
      const cx =
        site.x + dx + sweep * u * u * lh + lean * u * u + (N ? N(t, 4, seed + 7 + i * 3, r * 0.2) : 0) * u * wob;
      const p = project({ x: cx, y: site.y + dy, z });
      const halfPx = half * xScaleOf(project);
      rect(ctx, p.x - halfPx - 0.5, p.y, halfPx * 2 + 1, 1, col, (ri >= H.length - 2 ? 1 : 0.98) * alpha);
    }
  }
}

/** A soft dust/smoke puff rising off the floor (browns/greys from `ramp`). */
export function dustPuff(ctx, project, world, k, size, DUST, opts = {}) {
  if (!(k > 0) || size <= 0.1) return;
  const { alpha = 1, rise = 0 } = opts;
  const age = 1 - k;
  const p = project(world);
  const r = size * (0.5 + Math.min(1, age * 2.4) * 0.6 + age * 0.5);
  const a = Math.min(1, age * 10) * Math.min(1, k * 2.2) * 0.5 * alpha;
  const c = DUST[Math.round(clamp(0.3 + rise, 0, 0.75) * (DUST.length - 1))];
  disc(ctx, p.x, p.y, r, c, a * 0.5);
  disc(ctx, p.x + r * 0.12, p.y + r * 0.08, r * 0.7, DUST[Math.min(DUST.length - 1, Math.round(c === DUST[0] ? 1 : 2))], a * 0.55);
  if (age < 0.4) disc(ctx, p.x - r * 0.2, p.y - r * 0.25, r * 0.45, mixHex(c, "#ffffff", 0.1), a * 0.5);
}

/**
 * A ballistic debris chunk with tumble, floor landing and a short settle: `body` comes from `ballistic()`.
 * `shape` is "rock" | "stave" | "shard"; drawn with an outline pixel and 2-3 body pixels, heat tint optional.
 */
export function debrisChunk(ctx, project, t, body, spec = {}) {
  const { shape = "rock", size = 2, colors = PAL.rock, heat = 0, spin = 0, spinV = 0, seed = 1, i = 0, alpha = 1 } = spec;
  if (t < body.born) return;
  const pos = body.groundAt(t);
  const z = body.zAt(t);
  const p = project({ x: pos.x, y: pos.y, z: z + (z > 0 ? 0 : 0.5) });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const flying = z > 0.4;
  const age = Math.max(0, t - body.born);
  const ang = spin + spinV * age;
  const s = Math.max(1, Math.round(size));
  if (shape === "stave") {
    // a plate: a short diagonal of body pixels whose lean follows the tumble
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    for (let d = -s; d <= s; d += 1) {
      px(ctx, X + ca * d, Y + sa * d, heat > 0.3 && Math.abs(d) === s ? colors[4] : d < 0 ? colors[2] : colors[3], alpha);
    }
    px(ctx, X + sa, Y - ca, colors[0], alpha);
    return;
  }
  if (shape === "shard") {
    px(ctx, X, Y, colors[2], alpha);
    px(ctx, X + Math.cos(ang) * s, Y + Math.sin(ang) * s, colors[3], alpha);
    if (s > 1) px(ctx, X - Math.cos(ang) * s, Y - Math.sin(ang) * s, colors[1], alpha);
    return;
  }
  // rock: a 2-3 px lump with a lit top and a dark underside
  px(ctx, X, Y, colors[2], alpha);
  px(ctx, X + 1, Y, colors[1], alpha);
  px(ctx, X, Y - 1, colors[3], alpha);
  if (s > 1) {
    px(ctx, X - 1, Y, colors[1], alpha);
    px(ctx, X + 1, Y - 1, colors[2], alpha);
  }
  if (heat > 0.25) {
    const hc = colors[Math.min(colors.length - 1, 4)];
    px(ctx, X, Y - 1, mixHex(hc, "#ffffff", 0.25), alpha);
    glowPx(ctx, X, Y, 4, hc, 0.25 * heat * alpha);
  }
}

/**
 * A jagged world-space polyline from `from` to `to` (lightning bolts, energy arcs, discharge strands).
 * Returns screen-space points ready for `drawBolt`.
 */
export function boltPath(project, from, to, seed, salt, opts = {}) {
  const { amp = 6, segments = 7, t = 0, wobble = 0 } = opts;
  const pts = [];
  const n = Math.max(2, Math.round(segments));
  for (let i = 0; i <= n; i += 1) {
    const u = i / n;
    const edge = i === 0 || i === n ? 0 : 1;
    const j = (rand(seed, salt, i) - 0.5) * 2;
    const jz = (rand(seed, salt + 7, i) - 0.5) * 2;
    const wob = wobble ? Math.sin(t * 9 + i * 1.7 + rand(seed, salt + 11, i) * TAU) * wobble : 0;
    const w = {
      x: from.x + (to.x - from.x) * u + j * amp * edge + wob,
      y: from.y + (to.y - from.y) * u,
      z: (from.z ?? 0) + ((to.z ?? 0) - (from.z ?? 0)) * u + jz * amp * edge,
    };
    const p = project(w);
    pts.push({ x: Math.round(p.x), y: Math.round(p.y) });
  }
  return pts;
}

/** Draw a screen-space polyline (from `boltPath`) with a glow pass, a coloured core pass and a white-hot tip. */
export function drawBolt(ctx, pts, H, opts = {}) {
  const { width = 1, glow = 0.4, core = 0, alpha = 1 } = opts;
  if (!pts || pts.length < 2 || alpha <= 0.01) return;
  if (width > 1) {
    for (let i = 1; i < pts.length; i += 1) {
      linePx(ctx, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, H[Math.min(H.length - 1, 2)], alpha * 0.6);
    }
  }
  for (let i = 1; i < pts.length; i += 1) {
    linePx(ctx, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, H[2], alpha);
  }
  linePx(ctx, pts[pts.length - 2].x, pts[pts.length - 2].y, pts[pts.length - 1].x, pts[pts.length - 1].y, H[0], alpha);
  if (glow > 0) for (let i = 0; i < pts.length; i += 2) glowPx(ctx, pts[i].x, pts[i].y, 4, H[3], glow * alpha);
  if (core) for (const p of pts) px(ctx, p.x, p.y, "#ffffff", alpha);
}

/**
 * One world-space spike/blade (ice crystal, earth spike, thorn): a base ground point and a tip world point,
 * rasterised row by row through `project` (three facets + rim, optional jagged edge and white flash).
 */
export function spikeBlade(ctx, project, spec) {
  const {
    base,
    tip,
    width = 4,
    palette = PAL.ice,
    alpha = 1,
    jag = -1,
    dim = 0,
    white = false,
    glint = -1,
    facet = true,
  } = spec;
  if (!(alpha > 0.02)) return;
  const b = project(base);
  const tp = project(tip);
  const rows = Math.round(b.y - tp.y);
  if (rows < 1) return;
  const hw = Math.max(1, width * 0.5);
  const K = (i) => palette[clamp(i - dim, 0, palette.length - 1)];
  for (let row = 0; row <= rows; row += 1) {
    const u = row / rows; // 0 at the base, 1 at the tip
    const cx = b.x + (tp.x - b.x) * u;
    const y = Math.round(b.y - row);
    const lw = hw * (1 - u) + 0.55;
    const rw = (jag >= 0 && u > jag ? hw * 0.55 : hw) * (1 - u) + 0.55;
    const L = Math.round(cx - lw);
    const R = Math.round(cx + rw);
    if (R <= L) {
      px(ctx, Math.round(cx), y, K(4), alpha);
      continue;
    }
    style(ctx, K(0), alpha);
    ctx.fillRect(L - 1, y, 1, 1);
    ctx.fillRect(R + 1, y, 1, 1);
    if (white || u > 0.9) {
      style(ctx, "#ffffff", alpha);
      ctx.fillRect(L, y, R - L + 1, 1);
      continue;
    }
    if (facet) {
      const ridge = Math.round(cx - lw * 0.12);
      style(ctx, u > 0.75 ? K(6) : u > 0.45 ? K(5) : K(4), alpha);
      ctx.fillRect(L, y, Math.max(1, ridge - L), 1);
      style(ctx, K(6), alpha);
      ctx.fillRect(ridge, y, Math.max(1, Math.round(cx) - ridge + 1), 1);
      style(ctx, u > 0.6 ? K(2) : K(3), alpha);
      ctx.fillRect(Math.round(cx) + 1, y, Math.max(1, R - Math.round(cx)), 1);
    } else {
      style(ctx, K(4), alpha);
      ctx.fillRect(L, y, R - L + 1, 1);
    }
    if (glint >= 0 && Math.abs(u - glint) < 0.02) {
      style(ctx, "#ffffff", alpha);
      ctx.fillRect(L, y, R - L + 1, 1);
    }
  }
  px(ctx, tp.x, tp.y, white ? "#ffffff" : palette[6], alpha);
}

/** A vertical column of light: rows of glow stacked up world z (rising glow shafts, holy/arcane columns). */
export function worldGlowColumn(ctx, project, site, opts = {}) {
  const { z0 = 0, z1 = 40, radius = 3, color = "#ffffff", alpha = 1, rows = 10, widthK = 1, fadeTop = true } = opts;
  if (!(z1 > z0) || alpha <= 0.01) return;
  const n = Math.max(3, Math.round(rows));
  for (let i = 0; i <= n; i += 1) {
    const u = i / n;
    const z = z0 + (z1 - z0) * u;
    const p = project({ x: site.x, y: site.y, z });
    const a = alpha * (fadeTop ? 1 - u * 0.75 : 1) * (0.75 + 0.25 * Math.sin(u * Math.PI));
    const r = Math.max(1, radius * (1 - u * 0.5) * widthK);
    rect(ctx, p.x - r, p.y, r * 2 + 1, 1, color, a);
    if (r > 2) glowPx(ctx, p.x, p.y, r * 2, color, a * 0.25);
  }
}

/** A pillar of fire/smoke: `puffs` are closed-form puffs from the sample's table; this is a convenience wrapper. */
export function fireColumn(ctx, project, site, opts = {}) {
  const { t, born = 0, life = 1, height = 50, radius = 8, ramp: H = PAL.fire, smoke = PAL.smoke, seed = 1, count = 7, rise = 26 } = opts;
  if (t < born) return;
  const age = t - born;
  for (let i = 0; i < count; i += 1) {
    const r = makeR(seed, i, 410);
    const delay = r.range(0, 0.22);
    const k = lifeLeft(age, delay, life * r.range(0.7, 1));
    if (k <= 0) continue;
    const u = clamp((age - delay) / (life * 0.8), 0, 1);
    const z = Math.max(0.5, height * ease.outCubic(u) * r.range(0.6, 1));
    const ang = r.range(0, TAU);
    const d = radius * r.range(0, 1) * (1 - u * 0.4);
    const world = { x: site.x + Math.cos(ang) * d, y: site.y + Math.sin(ang) * d, z: z + rise * u };
    if (u < 0.55) firePuff(ctx, project, world, k, 4 + 3 * (1 - u), H, { glowK: 0.18 });
    else smokePuff(ctx, project, world, k, 5 + 4 * u, smoke, { aMul: 0.9 });
  }
}

/**
 * A rising hand/arm silhouette out of the ground (shadow/grasping-hands): a wrist column plus 3-4 fingers
 * that curl inward; `phase` (0..1) drives the curl/flex and is loop-safe.
 */
export function handRise(ctx, project, site, opts = {}) {
  const { height = 16, phase = 0, alpha = 1, ramp: C = PAL.shadow, seed = 1, i = 0, width = 3, grab = 0.4 } = opts;
  if (!(alpha > 0.02) || height <= 0.5) return;
  const xScale = xScaleOf(project);
  const flex = Math.sin(phase * TAU + i * 1.3) * 0.5 + 0.5;
  const rows = Math.max(3, Math.round(height));
  for (let r = 0; r <= rows; r += 1) {
    const u = r / rows;
    const z = height * u;
    const p = project({ x: site.x, y: site.y, z });
    const hw = width * 0.5 * (1 - u * 0.25);
    rect(ctx, p.x - hw * xScale - 0.5, p.y, hw * 2 * xScale + 1, 1, u > 0.85 ? C[4] : u > 0.55 ? C[3] : C[2], alpha);
  }
  const top = project({ x: site.x, y: site.y, z: height });
  const fingers = 3 + (i % 2);
  for (let f = 0; f < fingers; f += 1) {
    const spread = (f - (fingers - 1) / 2) * 2.4;
    const curl = (0.3 + grab * 0.7) * flex;
    const tipX = top.x + spread * xScale + Math.sign(spread || 1) * curl * 2;
    const tipY = top.y - 3 - curl * 3 - (f % 2);
    linePx(ctx, top.x + spread * 0.5 * xScale, top.y, tipX, tipY, C[3], alpha);
    px(ctx, tipX, tipY, C[5], alpha);
  }
  glowPx(ctx, top.x, top.y, 6, C[3], 0.18 * alpha);
}

/**
 * A shadow tendril curling up out of the ground at `site`: a projected world-space polyline rising `height`
 * with a seeded sway; `phase` makes the sway loop-periodic.
 */
export function tendrilRise(ctx, project, site, opts = {}) {
  const { height = 20, phase = 0, alpha = 1, ramp: C = PAL.shadow, seed = 1, i = 0, lean = 0, width = 3 } = opts;
  if (!(alpha > 0.02) || height <= 0.5) return;
  const xScale = xScaleOf(project);
  const rows = Math.max(4, Math.round(height / 2));
  const pts = [];
  for (let r = 0; r <= rows; r += 1) {
    const u = r / rows;
    const sway = Math.sin(phase * TAU + i * 1.7 + u * 3.2) * (0.5 + u) * 2.2;
    const p = project({ x: site.x + lean * u * u + sway * 0.6, y: site.y + sway * 0.2, z: height * u });
    pts.push(p);
  }
  for (let j = 1; j < pts.length; j += 1) {
    const w = Math.max(1, Math.round((width * (1 - (j / pts.length) * 0.7)) / 2));
    linePx(ctx, pts[j - 1].x, pts[j - 1].y, pts[j].x, pts[j].y, C[2], alpha);
    if (w > 1) linePx(ctx, pts[j - 1].x + 1, pts[j - 1].y, pts[j].x + 1, pts[j].y, C[1], alpha * 0.8);
  }
  const tip = pts[pts.length - 1];
  px(ctx, tip.x, tip.y, C[5], alpha);
  if (xScale) px(ctx, tip.x + 1, tip.y + 1, C[4], alpha * 0.8);
}

/** A screen-space star glyph centred at a projected world point (cartoon pow / star-fall sparks). */
export function starGlyph(ctx, x, y, size, color, alpha = 1, coreColor = "#ffffff") {
  if (alpha <= 0.01) return;
  const S = Math.max(1, Math.round(size));
  const X = Math.round(x);
  const Y = Math.round(y);
  style(ctx, color, alpha);
  for (let i = -S; i <= S; i += 1) {
    ctx.fillRect(X + i, Y, 1, 1);
    ctx.fillRect(X, Y + i, 1, 1);
  }
  const d = Math.max(1, Math.round(S * 0.55));
  for (let i = 1; i <= d; i += 1) {
    ctx.fillRect(X + i, Y + i, 1, 1);
    ctx.fillRect(X - i, Y + i, 1, 1);
    ctx.fillRect(X + i, Y - i, 1, 1);
    ctx.fillRect(X - i, Y - i, 1, 1);
  }
  px(ctx, X, Y, coreColor, alpha);
  if (S >= 3) glowPx(ctx, X, Y, S * 2, color, 0.25 * alpha);
}

/** A tiny snowflake glyph: a plus with two diagonal tips, drawn at a projected world point. */
export function snowflakePx(ctx, project, world, size, color, alpha = 1, tipColor = "#ffffff") {
  if (alpha <= 0.01) return;
  const p = project(world);
  const s = Math.max(1, Math.round(size));
  style(ctx, color, alpha);
  ctx.fillRect(p.x - s, p.y, s * 2 + 1, 1);
  ctx.fillRect(p.x, p.y - s, 1, s * 2 + 1);
  if (s >= 2) {
    for (let i = 1; i < s; i += 1) {
      ctx.fillRect(p.x + i, p.y + i, 1, 1);
      ctx.fillRect(p.x - i, p.y + i, 1, 1);
      ctx.fillRect(p.x + i, p.y - i, 1, 1);
      ctx.fillRect(p.x - i, p.y - i, 1, 1);
    }
  }
  px(ctx, p.x, p.y, tipColor, alpha);
}

/** A soft radial light halo centred on a world point (screen-facing glow for orbs/flames). */
export function lightHalo(ctx, project, world, radiusPx, color, alpha) {
  if (!(alpha > 0.01) || radiusPx < 1) return;
  const p = project(world);
  glowPx(ctx, p.x, p.y, radiusPx, color, alpha);
}

/** A white flash dome/fireball bloom at a world point (screen-facing disc stack). */
export function flashBurst(ctx, project, world, radiusPx, H, opts = {}) {
  const { alpha = 1, white = 0.75 } = opts;
  if (!(alpha > 0.01) || radiusPx < 1) return;
  const p = project(world);
  glowPx(ctx, p.x, p.y, radiusPx * 2, H[4], 0.3 * alpha);
  disc(ctx, p.x, p.y, radiusPx, H[2], alpha);
  disc(ctx, p.x, p.y, radiusPx * 0.7, H[5], alpha);
  if (white > 0) disc(ctx, p.x, p.y, radiusPx * 0.45, "#ffffff", alpha * white);
  // the white-hot centre is painted last so the flash reads as a white core, not an orange halo
  px(ctx, p.x, p.y, "#ffffff", alpha);
  sparkle(ctx, p.x, p.y, Math.max(1, Math.round(radiusPx * 0.22)), "#ffffff", H[1], alpha);
}