// Shared deterministic math + colour helpers for the oblique pixel samples.
//
// Design rules for this directory (see ../README.md):
//   * every frame is a pure function of (t, seed, facing, resolveAnchor) — no state carries between calls, so a
//     host can jump to any time (including past recall/impact beats) and get the same frame as a linear replay;
//   * randomness is hash-based, not table-based: rand(seed, index, salt) is stable no matter which items are
//     evaluated, so allocation-free "particles" can be authored as closed-form functions of time;
//   * colours are plain "#rrggbb" strings and palettes are resampled to the exact length a sample needs.

export const TAU = Math.PI * 2;

export const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
/** Normalised progress of v through [a, b], clamped to 0..1. */
export const seg = (v, a, b) => clamp((v - a) / (b - a || 1));
/** Smoothstep between edges a and b (0 before a, 1 after b). */
export const smooth = (a, b, v) => {
  const t = seg(v, a, b);
  return t * t * (3 - 2 * t);
};
export const smoothstep = smooth;

export const ease = {
  inQuad: (t) => t * t,
  outQuad: (t) => t * (2 - t),
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  inQuart: (t) => t * t * t * t,
  outBack: (t, s = 1.70158) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
};

/** One hash -> [0, 1). Deterministic for (seed, i, salt) on all engines (32-bit integer mixing). */
export function rand(seed, i = 0, salt = 0) {
  let h = (Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((i | 0) + 0x27d4eb2f, 0xc2b2ae35) ^ Math.imul((salt | 0) + 0x165667b1, 0x9e3779b1)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export const randRange = (seed, i, salt, lo, hi) => lo + (hi - lo) * rand(seed, i, salt);
export const randSign = (seed, i, salt) => (rand(seed, i, salt) < 0.5 ? -1 : 1);
export const pick = (seed, i, salt, list) => list[Math.min(list.length - 1, Math.floor(rand(seed, i, salt) * list.length))];

/** A tiny sequential RNG, used only for precomputed tables (never per-frame order-dependent). */
export function mulberry32(a) {
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const sanitizeSeed = (seed, fallback = 1) => (Number.isFinite(seed) ? Math.abs(Math.trunc(seed)) : fallback);

/** Ground facing unit vector. Defaults to +x (screen right) for malformed input. */
export function normalizeFacing(facing) {
  const x = Number(facing?.x);
  const y = Number(facing?.y);
  const len = Math.hypot(x, y);
  if (!Number.isFinite(len) || len < 1e-6) return { x: 1, y: 0 };
  return { x: x / len, y: y / len };
}
/** The eight ground directions used by the acceptance tests, screen-right first, clockwise. */
export const FACING_8 = Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4;
  return Object.freeze({ x: Math.cos(a), y: Math.sin(a) });
});
/** Right-hand side of a ground facing (f rotated +90° in the x/z-up ground plane). */
export const rightOf = (facing) => ({ x: -facing.y, y: facing.x });
export const dot2 = (a, b) => a.x * b.x + a.y * b.y;
export const add3 = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: (a.z ?? 0) + (b.z ?? 0) });
export const sub3 = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) });
export const scale3 = (a, k) => ({ x: a.x * k, y: a.y * k, z: (a.z ?? 0) * k });
export const lerp3 = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z ?? 0, b.z ?? 0, t) });
export const len3 = (a) => Math.hypot(a.x, a.y, a.z ?? 0);

// ---- colours ------------------------------------------------------------------------------------

export function parseHex(hex) {
  let h = String(hex).replace("#", "").trim();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = Number.parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const hex2 = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
export const toHex = ([r, g, b]) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
export function mixHex(a, b, t) {
  const A = parseHex(a);
  const B = parseHex(b);
  return toHex([lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)]);
}
/** Multiply brightness (k > 1 lightens towards white, k < 1 darkens). */
export function shade(hex, k) {
  const [r, g, b] = parseHex(hex);
  if (k >= 1) {
    const t = clamp(k - 1, 0, 1);
    return toHex([lerp(r, 255, t), lerp(g, 255, t), lerp(b, 255, t)]);
  }
  return toHex([r * k, g * k, b * k]);
}
export const luma = (hex) => {
  const [r, g, b] = parseHex(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

/**
 * Resample a palette to exactly `n` entries (dark -> bright), preserving the ramp's ends. The samples author
 * with ramps of 8; palette overrides of other lengths still work.
 */
export function fitPalette(palette, n, fallback) {
  const src = Array.isArray(palette) && palette.length ? palette : fallback;
  if (!src || !src.length) throw new Error("fitPalette: empty palette");
  const out = [];
  for (let i = 0; i < n; i++) {
    if (n === 1) {
      out.push(src[0]);
      continue;
    }
    const p = (i / (n - 1)) * (src.length - 1);
    const i0 = Math.floor(p);
    const i1 = Math.min(src.length - 1, i0 + 1);
    out.push(i0 === i1 ? src[i0] : mixHex(src[i0], src[i1], p - i0));
  }
  return out;
}

/** Shared ramps (authored permutations of the upstream pixel ramps, see README attribution). */
export const PALETTES = Object.freeze({
  // pixelfx `src/fx/holy/_lib.js` GREEN — deep pine to cream/white.
  green: ["#0e2a24", "#14472f", "#1d6e3a", "#2f9a45", "#5cc654", "#a0e46c", "#dcffb4", "#ffffff"],
  // pixelfx `explosions/small-explosion.js` default fire ramp, dark ember to white.
  fire: ["#4a1712", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"],
  // pixelfx `melee/afterimage-recall.js` (this repo) violet ramp, void to white.
  void: ["#0a0712", "#1d1233", "#34205c", "#52348f", "#7c55c8", "#a884ec", "#dcc8ff", "#ffffff"],
  // Neutral soot for scorch marks / shadow puffs.
  soot: ["#0b0a10", "#16131c", "#241f2d", "#38323f"],
});