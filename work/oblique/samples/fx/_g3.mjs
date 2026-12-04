// Shared rebuild helpers for the grow-G3 line (vertical props & beams: C2/C5/C8).
//
// The leading underscore keeps `gallery/lib/effect-coverage.mjs` from treating this file as an effect source:
// its oblique scanner only lists `work/oblique/samples/fx/*.mjs` files whose name does not start with "_"
// (`listJsFiles(..., { extension: ".mjs" })` with the default `skipUnderscore: true`). This module is therefore
// importable by every G3 sample yet is not a gallery card, exactly like the vendored category `_lib.js` files.
//
// What lives here (only what >= 3 G3 samples share):
//   * deterministic clocks: ms-quantised seamless loop clock / one-shot clock (contract §1/§7);
//   * loop-periodic value noise (integer cycles per period) to mirror upstream `fire/_lib.js` `noiseFor`;
//   * the `looped` particle pattern from upstream, rebuilt closed-form on `rand(seed, i, salt)` so a frame is a
//     pure function of time (jump-to-time safe);
//   * closed-form ballistic motion (rise/fall, floor bounces) for sparks, droplets and debris;
//   * world-space fire primitives (tongue rows stacked in z, cooling puffs, smoke, embers, spark streaks) and the
//     warm ground light pool — the shared part of brazier/candle/torch/spirit-flame/flame-pillar;
//   * world-space water primitives (risen bubble, falling drop, crown splash), lightning bolt polylines;
//   * the fixed-world-prop site helper: sample props are anchored to the caster's t=0 feet plus a constant offset,
//     so they never follow the caster when it walks (contract §3/§6).
//
// Everything drawn here goes through the host `project({x,y,z})` and the integer-pixel helpers from ../lib/pixel.mjs.

import { TAU, clamp, ease, fitPalette, lerp, mixHex, rand, randRange, sanitizeSeed, seg, shade, smooth } from "./../lib/math.mjs";
import {
  disc,
  ellipseFill,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  pixelText,
  px,
  rect,
  sparkle,
  worldLine,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";

export { TAU, clamp, ease, fitPalette, lerp, mixHex, rand, randRange, sanitizeSeed, seg, shade, smooth };
export { disc, ellipseFill, ellipseRing, glowPx, groundDisc, groundRing, linePx, pixelText, px, rect, sparkle, worldLine };

// ---- clocks (contract §1: loop frameAt(t) === frameAt(t + k*duration); one-shot t >= duration => []) ---------

/** Quantise a time to whole milliseconds (stable float equality across loop wraps). */
export const msOf = (t) => (Number.isFinite(t) ? Math.round(t * 1000) : 0);

/**
 * Seamless loop clock: `{ time, phase }` with `time` quantised to 1 ms and reduced into [0, duration).
 * `frameAt(t)` and `frameAt(t + k*duration)` then produce exactly the same floats.
 */
export function loopClock(t, duration) {
  const durMs = Math.round(duration * 1000);
  const q = ((msOf(t) % durMs) + durMs) % durMs;
  return { time: q / 1000, phase: q / durMs, index: q };
}

/** One-shot clock: `{ time, u }` inside [0, duration); `null` once t >= duration (caller returns []). */
export function onceClock(t, duration) {
  if (!(Number.isFinite(t) && t < duration)) return null;
  const time = t <= 0 ? 0 : t;
  return { time, u: time / duration };
}

/** Wrap into [0, 1). */
export const wrap01 = (v) => ((v % 1) + 1) % 1;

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
 * Loop-periodic noise: `rate` wobbles per second, rounded to a whole number of cycles per loop, so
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
  duration > 0 ? (t, rate, seed = 0, off = 0) => loopNoise(t, duration, rate, seed, off) : (t, rate, seed = 0, off = 0) => onceNoise(t, rate, seed, off);

/** Upstream flicker (0.74..1.0): one slow breath plus a fast crackle. */
export const flicker = (N, t, s = 0) => 0.74 + 0.16 * N(t, 7.3, 1 + s) + 0.1 * N(t, 19, 2 + s);

// ---- deterministic per-particle random streams ---------------------------------------------------------------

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

/**
 * Upstream `looped(t, D, count, seed, make, draw)` rebuilt closed-form on hash randomness: particle i is born at
 * its own fixed loop phase and reborn every period; `draw(q, age, i)` is called for every live copy.
 */
export function looped(t, duration, count, seed, salt, make, draw) {
  const phase = wrap01(t / duration);
  for (let i = 0; i < count; i++) {
    const r = makeR(seed, i, salt);
    const q = make(r, i);
    const born = Number.isFinite(q.born) ? wrap01(q.born) : nextBorn(r);
    for (let age = wrap01(phase - born) * duration; age < q.life; age += duration) draw(q, age, i);
  }
}
const nextBorn = (r) => r.next();

/** Live age of a one-shot particle born at `born` (seconds), or null when it is not alive at t. */
export const liveAge = (t, born, life) => {
  const age = t - born;
  return age >= 0 && age < life ? age : null;
};

/** Precompute a one-shot particle table (same deterministic stream). */
export function tabulate(seed, count, salt, make) {
  const out = [];
  for (let i = 0; i < count; i++) out.push(make(makeR(seed, i, salt), i));
  return out;
}

// ---- closed-form motion --------------------------------------------------------------------------------------

/** Upward-launched body under gravity g (world z): `z0 + vz*t - g*t^2/2`. */
export const riseZ = (z0, vz, g, age) => z0 + vz * age - 0.5 * g * age * age;

/** Upward velocity of that body at `age`. */
export const riseV = (vz, g, age) => vz - g * age;

/**
 * Same as `riseZ` but with up to two elastic bounces off the floor at z=0 (campfire's `bounceZ`):
 * sparks and debris land and hop instead of sinking through the ground.
 */
export function bounceZ(z0, vz, age, g = 260, restitution = 0.42) {
  let z = z0;
  let v = vz;
  let a = age;
  for (let b = 0; b < 3; b++) {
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

// ---- fixed world-prop sites (contract §3/§6: props never follow the walking caster) ---------------------------

/** World ground point of a prop: caster feet at t=0 + constant offset (the anchor is only queried at t=0). */
export function propSite(resolveAnchor, offset = { x: 0, y: 0 }, fallback = { x: 0, y: 0, z: 0 }) {
  const feet = anchorOf(resolveAnchor, "caster", "feet", 0, fallback);
  return { x: feet.x + (offset.x ?? 0), y: feet.y + (offset.y ?? 0), z: 0 };
}

/** World point of an actor hook at a fixed time (authoritative anchor lookup; no local re-derivation). */
export function anchorAt(resolveAnchor, actor, hook, time, fallback) {
  return anchorOf(resolveAnchor, actor, hook, time, fallback);
}

/** The host projection's world-x screen scale (1 for the fixed oblique camera; kept general). */
export function xScaleOf(project) {
  return project({ x: 1, y: 0, z: 0 }).x - project({ x: 0, y: 0, z: 0 }).x;
}

// ---- palettes (upstream option defaults, resampled to this line's ramp lengths) -------------------------------

export const PALETTE = Object.freeze({
  fire: ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"],
  iron: ["#0b0910", "#1c1924", "#302c3a", "#4c4658", "#78708a"],
  wood: ["#0e080a", "#24130f", "#3b2216", "#5a3520", "#8a5a34", "#b9884f"],
  wax: ["#2e201e", "#5e4436", "#8e6e58", "#b8957a", "#d8b896", "#f0dcc0"],
  brass: ["#2a1a10", "#6a4a1e", "#b4862e", "#e8c060", "#fff0b0"],
  root: ["#1b2a8a", "#3a62e0", "#7fb4ff"],
  water: ["#061c33", "#0a3358", "#0f5580", "#1878a8", "#2fa3c8", "#62c9e0", "#a8ecf0", "#e8ffff"],
  ice: ["#0a1e33", "#123a55", "#1e5f7a", "#3a8fa8", "#6fc4d4", "#a8e8f0", "#ddffff", "#ffffff"],
  storm: ["#120a2a", "#2a1450", "#4a2280", "#7a3ac0", "#a868e8", "#d0a8ff", "#f0e0ff", "#ffffff"],
  arcane: ["#14082a", "#2a1050", "#4a1e88", "#7433c0", "#a05ff0", "#c88cff", "#e8c8ff", "#ffffff"],
  holy: ["#3a2a10", "#6a521e", "#a8822e", "#d8b050", "#f2d878", "#fff0a8", "#fffad8", "#ffffff"],
  shadow: ["#06040c", "#140a20", "#281238", "#40205c", "#603488", "#8858b8", "#b890e0", "#f0e0ff"],
  nature: ["#0e2412", "#1a4020", "#2a6030", "#3f8a40", "#62b050", "#94d070", "#c8f0a0", "#f0ffe0"],
  scifi: ["#04121c", "#0a2838", "#124a5c", "#1e7888", "#32a8b0", "#68d8d8", "#b8f8f0", "#ffffff"],
  soot: ["#0b0a10", "#16131c", "#241f2d", "#38323f", "#4f4858"],
});

/** Resample one of the ramps above (dark -> bright) to `n` entries. */
export const ramp = (palette, n) => fitPalette(palette, n);

/** Upstream `hotFirst`: the same ramp reversed (index 0 = white/hottest). */
export const hotFirst = (F) => [...F].reverse();

/** The warm glow shared by the fire family (upstream `mix(mix(H[3],H[4],0.5), WHITE, 0.25)`). */
export const fireGlow = (H) => mixHex(mixHex(H[3], H[4], 0.5), "#ffffff", 0.25);

/** Smoke ramps: neutral soot mixed a little towards the fire ramp. */
export const smokeRamp = (H) => [mixHex("#3a3340", H[3], 0.12), mixHex("#5b5566", H[5], 0.16), "#6b6270"];

// ---- fire drawing primitives (rows stacked up world z, never a screen-space sprite) --------------------------

const widthProfile = (u) => (1 - u) * (0.62 + 0.55 * Math.sin(u * Math.PI));

/**
 * One flame tongue standing on the ground at `spec.site + (dx, dy)`, `h` world units tall.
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
    t,
    seed = 1,
    i = 0,
    H,
    layers = [[1, 1, 6], [0.76, 0.86, 4], [0.54, 0.68, 2], [0.3, 0.42, 0]],
    jit = 0.5,
    wob = 1.1,
  } = spec;
  if (!(h >= 0.6) || !(w >= 0.2)) return;
  const n = (seed * 7 + i) * 13;
  for (let li = 0; li < layers.length; li++) {
    const [lw, lh, ri] = layers[li];
    const L = Math.max(1, h * lh);
    const rows = Math.max(3, Math.round(L / 0.8));
    const col = H[clamp(ri, 0, H.length - 1)];
    for (let r = 0; r <= rows; r++) {
      const u = r / rows;
      const z = baseZ + L * u;
      const half =
        w * lw * Math.pow(1 - u, 0.85) * Math.min(1, (r + 1.5) / 3.5) +
        (N ? N(t, 9, seed + i * 3 + li, r * 0.45) : 0) * jit;
      if (half < 0.3) continue;
      const cx = site.x + dx + sweep * u * u * lh + lean * u * u + (N ? N(t, 4, seed + 7 + i * 3, r * 0.2) : 0) * u * wob;
      const p = project({ x: cx, y: site.y + dy, z });
      const halfPx = half * xScaleOf(project);
      rect(ctx, p.x - halfPx - 0.5, p.y, halfPx * 2 + 1, 1, col, ri >= H.length - 2 ? 1 : 0.98);
    }
  }
}

/** A flame tongue lying along a ground direction (jet / breath / comet tail), rows stacked along the ray. */
export function flameBlade(ctx, project, spec) {
  const { site, dx = 0, dy = 0, baseZ = 0, ux = 1, uy = 0, len, w, bend = 0, N, t, seed = 1, i = 0, H, layers } = spec;
  if (!(len >= 0.6)) return;
  const xScale = xScaleOf(project);
  const n = (seed * 5 + i) * 11;
  const LAYERS = layers ?? [[1, 1, 6], [0.76, 0.86, 4], [0.54, 0.68, 2], [0.3, 0.42, 0]];
  for (let li = 0; li < LAYERS.length; li++) {
    const [lw, lh, ri] = LAYERS[li];
    const L = Math.max(1, len * lh);
    const rows = Math.max(3, Math.round(L / 0.8));
    const col = H[clamp(ri, 0, H.length - 1)];
    for (let r = 0; r <= rows; r++) {
      const u = r / rows;
      const half =
        w * lw * Math.pow(1 - u, 0.85) * Math.min(1, (r + 1.5) / 3.5) + (N ? N(t, 9, seed + i, r * 0.45) : 0) * 0.5;
      if (half < 0.3) continue;
      const side = bend * u * u + (N ? N(t, 6, seed + i + 3, r * 0.3) : 0) * u * 1.2;
      const cx = site.x + dx + ux * L * u - uy * side;
      const cy = site.y + dy + uy * L * u + ux * side;
      const p = project({ x: cx, y: cy, z: baseZ });
      const halfPx = half * xScale;
      rect(ctx, p.x - halfPx - 0.5, p.y, halfPx * 2 + 1, 1, col, 0.98);
      // a second row one pixel up thickens the blade for taller tongues
      if (halfPx > 1.4) rect(ctx, p.x - halfPx - 0.5, p.y - 1, halfPx * 2 + 1, 1, col, 0.8);
    }
  }
}

/** A ball of flame with life left `k` (1 new → 0 gone), cooling down the hot-first ramp H. */
export function firePuff(ctx, project, world, k, size, H, opts = {}) {
  const { glowK = 0.16, tx = 0, ty = -1 } = opts;
  if (!(k > 0)) return;
  const n = H.length;
  const age = 1 - k;
  const heat = Math.min(0.999, Math.pow(age, 0.62));
  const idx = Math.min(n - 2, Math.floor(heat * (n - 1)));
  const r = size * (0.55 + 0.45 * Math.min(1, age * 7)) * (1 - age * 0.55);
  const p = project(world);
  if (idx >= n - 2) {
    disc(ctx, p.x, p.y, r, H[idx], Math.min(1, k * 3) * 0.85);
    return;
  }
  if (r < 0.6) return;
  disc(ctx, p.x, p.y, r, H[Math.min(n - 1, idx + 2)], k > 0.5 ? 0.9 : 0.6);
  disc(ctx, p.x - r * 0.16, p.y - r * 0.22, r * 0.78, H[idx], 1);
  if (r > 1.6) disc(ctx, p.x + tx * r * 0.9, p.y + ty * r * 0.9, r * 0.42, H[idx], 0.9);
  if (idx <= 3 && r > 1.8) disc(ctx, p.x - r * 0.28, p.y - r * 0.34, r * 0.36, H[Math.max(0, idx - 1)], 1);
  if (idx < 6) glowPx(ctx, p.x, p.y, r * 2.2 + 1, H[idx], glowK * k);
}

/** A soft puff of smoke with life left `k` (1 young → 0 gone). */
export function smokePuff(ctx, project, world, k, size, SMOKE, opts = {}) {
  const { aMul = 1, tint = null } = opts;
  if (!(k > 0)) return;
  const age = 1 - k;
  const p = project(world);
  const r = size * (0.65 + Math.min(1, age * 2.5) * 0.45 + age * 0.4);
  const a = Math.min(1, age * 12) * Math.min(1, k * 2.4) * 0.58 * aMul;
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
 * A spark streak: `worldNow` and `worldPrev` are the particle's positions a moment apart; the streak is drawn
 * along the projected velocity with a hot head and a cooler tail.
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
 * The breathing warm light pool an emitter casts on the ground: a dithered ground disc (world plane, so it
 * spreads in the oblique plane rather than as a side-view ellipse).
 */
export function groundLightPool(ctx, project, site, radius, color, alpha, step = 3) {
  if (!(alpha > 0.01) || !(radius > 0.5)) return;
  groundDisc(ctx, project, site, radius, {
    step,
    alphaAt: (u) => alpha * (1 - u) * (1 - u),
    colorAt: () => color,
  });
}

/** A soft light halo centred on a world point (screen-facing radial glow for flames/orbs). */
export function lightHalo(ctx, project, world, radiusPx, color, alpha) {
  if (!(alpha > 0.01)) return;
  const p = project(world);
  glowPx(ctx, p.x, p.y, radiusPx, color, alpha);
}

// ---- water / ice primitives ----------------------------------------------------------------------------------

/** A bubble: one lit pixel plus a dithered rim, radius in design pixels. */
export function bubblePx(ctx, project, world, r, alpha, color, rim) {
  if (!(alpha > 0.01)) return;
  const p = project(world);
  disc(ctx, p.x, p.y, r, color, alpha * 0.55);
  if (r > 1.2) glowPx(ctx, p.x - r * 0.2, p.y - r * 0.2, Math.max(1, r), rim ?? color, alpha * 0.7);
  px(ctx, p.x, p.y, rim ?? color, alpha);
}

/** A falling water droplet with a short vertical trail. */
export function dropletPx(ctx, project, world, worldPrev, color, alpha) {
  if (!(alpha > 0.01)) return;
  const p = project(world);
  const q = project(worldPrev);
  linePx(ctx, q.x, q.y, p.x, p.y, color, alpha * 0.7);
  px(ctx, p.x, p.y, "#ffffff", alpha);
}

/** Ground ripple ring (world-plane circle, projected by the host). */
export function groundRipple(ctx, project, site, radius, color, alpha, z = 0) {
  groundRing(ctx, project, site, { radius, z, thickness: 1, color, alpha });
}

/** The crown of a splash: two short arcs of droplets around an impact point on the ground plane. */
export function splashCrown(ctx, project, site, age, color, alpha) {
  if (!(alpha > 0.01)) return;
  const p = project({ x: site.x, y: site.y, z: 0 });
  const spread = 2 + age * 14;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    const x = p.x + Math.cos(a) * spread;
    const y = p.y + Math.sin(a) * spread * 0.55 + 1;
    px(ctx, x, y, color, alpha * 0.8);
    if (age < 0.2) px(ctx, x, y - 1, "#ffffff", alpha);
  }
}

// ---- lightning primitives ------------------------------------------------------------------------------------

/** A jagged world-space polyline from `from` to `to` (branch bolts, arcs, discharge strands). */
export function boltPath(project, from, to, seed, salt, opts = {}) {
  const { amp = 6, segments = 7, t = 0, wobble = 0 } = opts;
  const pts = [];
  const n = Math.max(2, Math.round(segments));
  const heading = Math.atan2(to.y - from.y, to.x - from.x);
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const edge = i === 0 || i === n ? 0 : 1;
    const j = (rand(seed, salt, i) - 0.5) * 2;
    const jz = (rand(seed, salt + 7, i) - 0.5) * 2;
    const wob = wobble ? Math.sin(t * 9 + i * 1.7 + rand(seed, salt + 11, i) * TAU) * wobble : 0;
    const w = { x: from.x + (to.x - from.x) * u + j * amp * edge + wob, y: from.y + (to.y - from.y) * u, z: from.z + (to.z - from.z) * u + jz * amp * edge };
    const p = project(w);
    pts.push({ x: Math.round(p.x), y: Math.round(p.y) });
  }
  return pts;
}

/** Draw a screen-space polyline (from `boltPath`) with a wide glow pass and a bright core pass. */
export function drawBolt(ctx, pts, H, opts = {}) {
  const { width = 1, glow = 0.4, core = 0, alpha = 1 } = opts;
  if (!pts || pts.length < 2) return;
  if (width > 1) {
    for (let i = 1; i < pts.length; i++) linePx(ctx, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, H[Math.min(H.length - 1, 2)], alpha * 0.6);
  }
  for (let i = 1; i < pts.length; i++) {
    linePx(ctx, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, H[2], alpha);
    if (width > 1) linePx(ctx, pts[i - 1].x + 1, pts[i - 1].y, pts[i].x + 1, pts[i].y, H[2], alpha * 0.8);
  }
  linePx(ctx, pts[pts.length - 2].x, pts[pts.length - 2].y, pts[pts.length - 1].x, pts[pts.length - 1].y, H[0], alpha);
  if (glow > 0) {
    for (let i = 0; i < pts.length; i += 2) glowPx(ctx, pts[i].x, pts[i].y, 4, H[3], glow * alpha);
  }
  if (core) {
    for (let i = 0; i < pts.length; i++) px(ctx, pts[i].x, pts[i].y, "#ffffff", alpha);
  }
}

// ---- rune circle / ground glyph primitives (arcane props, teleporter pads, holy sigils) -----------------------

/**
 * A rune circle lying flat on the ground: dithered disc, two projected rings, tick marks and a rotating arc
 * segment. `phase` drives the rotation/alpha so it is loop-periodic; the whole thing lives in the ground plane.
 */
export function runeCircle(ctx, project, site, radius, palette, opts = {}) {
  const { phase = 0, alpha = 1, z = 0, ticks = 12, glow = 0.18, spin = 1, inner = 0.62 } = opts;
  if (!(alpha > 0.01) || !(radius > 1)) return;
  const C = palette;
  groundDisc(ctx, project, site, radius, {
    step: Math.max(2, Math.round(radius / 12)),
    z,
    alphaAt: (u) => alpha * glow * (1 - u),
    colorAt: () => C[2],
  });
  groundRing(ctx, project, site, { radius, z, thickness: 1, color: C[4], alpha: alpha * 0.9 });
  groundRing(ctx, project, site, { radius: radius * inner, z, thickness: 1, color: C[3], alpha: alpha * 0.7 });
  const glyphs = Math.max(4, Math.round(ticks));
  for (let i = 0; i < glyphs; i++) {
    const a = (i / glyphs) * TAU + phase * TAU * spin;
    const r0 = radius * 0.72;
    const r1 = radius * (0.9 + 0.04 * Math.sin(phase * TAU * 4 + i));
    const p0 = project({ x: site.x + Math.cos(a) * r0, y: site.y + Math.sin(a) * r0, z });
    const p1 = project({ x: site.x + Math.cos(a) * r1, y: site.y + Math.sin(a) * r1, z });
    linePx(ctx, p0.x, p0.y, p1.x, p1.y, C[5], alpha * 0.85);
  }
  // a bright arc sweeping the rim
  const sweep = phase * TAU * spin;
  for (let i = 0; i < 10; i++) {
    const a = sweep + (i / 10) * 0.9;
    const p = project({ x: site.x + Math.cos(a) * radius, y: site.y + Math.sin(a) * radius, z });
    px(ctx, p.x, p.y, C[6], alpha);
  }
}

// ---- item builders (contract §4) -----------------------------------------------------------------------------

export const groundItem = (id, groundPoint, draw) => ({ id, layer: "ground", groundPoint, draw });
export const worldItem = (id, groundPoint, draw, extra = {}) => ({ id, layer: "world", groundPoint, draw, ...extra });
export const screenItem = (id, draw) => ({ id, layer: "screen", draw });

// ---- small drawing helpers shared by prop art ----------------------------------------------------------------

/** Vertical world-space column (prop bodies, candle wax, beams): rows of `halfWidth` projected up z. */
export function worldColumn(ctx, project, site, { dx = 0, dy = 0, z0, z1, halfWidth, colorAt, step = 0.8 }) {
  for (let z = z0; z <= z1; z += step) {
    const p = project({ x: site.x + dx, y: site.y + dy, z });
    const hw = typeof halfWidth === "function" ? halfWidth(z) : halfWidth;
    const col = typeof colorAt === "function" ? colorAt(z) : colorAt;
    if (!col) continue;
    rect(ctx, p.x - hw - 0.5, p.y, hw * 2 + 1, 1, col, 1);
  }
}

/** World-space vertical stroke (thin column / wick / beam core). */
export function worldStroke(ctx, project, a, b, color, alpha = 1, widthPx = 1) {
  const p = project(a);
  const q = project(b);
  if (widthPx > 1) rect(ctx, p.x - (widthPx - 1) / 2, Math.min(p.y, q.y), widthPx, Math.abs(q.y - p.y) + 1, color, alpha);
  else linePx(ctx, p.x, p.y, q.x, q.y, color, alpha);
}

/** Horizontal world-space bar along world x at a fixed depth and height (rims, dishes, pads). */
export function worldBarX(ctx, project, site, { dx = 0, dy = 0, z = 0, half, color, alpha = 1 }) {
  const p = project({ x: site.x + dx - half, y: site.y + dy, z });
  const q = project({ x: site.x + dx + half, y: site.y + dy, z });
  linePx(ctx, p.x, p.y, q.x, q.y, color, alpha);
}

/** Round world-space footprint ellipse outline (dish rims, pad rims) at height z. */
export const worldRim = (ctx, project, site, radius, z, color, alpha = 1, segments = 40) =>
  groundRing(ctx, project, site, { radius, z, thickness: 1, color, alpha, segments });

// ---- crisp polygon fill (crystal facets, shards, pads) ------------------------------------------------------

/**
 * Scanline-fill a convex/concave screen-space polygon with integer design pixels (no canvas path fill): every row
 * is filled between sorted edge crossings, so the result is crisp pixels the tests can trace like any other fill.
 * `pts` is a list of [x, y] design coordinates.
 */
export function polyFillPx(ctx, pts, color, alpha = 1) {
  if (!pts || pts.length < 3 || alpha <= 0) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of pts) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const y0 = Math.ceil(minY);
  const y1 = Math.floor(maxY);
  for (let y = y0; y <= y1; y++) {
    const sy = y + 0.5;
    const xs = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if ((a[1] <= sy && b[1] > sy) || (b[1] <= sy && a[1] > sy)) {
        xs.push(a[0] + ((sy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const xa = Math.round(xs[i]);
      const xb = Math.round(xs[i + 1]);
      if (xb <= xa) {
        px(ctx, xa, y, color, alpha);
        continue;
      }
      rect(ctx, xa, y, xb - xa, 1, color, alpha);
    }
  }
}

/** Pixel outline of a screen-space polygon. */
export function polyLinePx(ctx, pts, color, alpha = 1) {
  if (!pts || pts.length < 2) return;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    linePx(ctx, a[0], a[1], b[0], b[1], color, alpha);
  }
}