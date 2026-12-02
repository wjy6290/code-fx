// Deterministic, allocation-light randomness.
//
// Everything in the style line is a pure function of (seed, time): particles and line geometry are *closed form*
// from per-item birth times and hashed parameters, never a simulation accumulated frame by frame. That is what
// makes `render(t)` seekable (same t => same frame, forward or backward). The hash below is integer-only
// (Math.imul) so it is stable across JS engines and machines.

const U32 = 4294967296;

function mix32(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x21f0aaad);
  h ^= h >>> 15;
  h = Math.imul(h, 0x735a2d97);
  h ^= h >>> 15;
  return h >>> 0;
}

/** Stable 32-bit integer hash of up to four integer-ish arguments. */
export function hashU32(a = 0, b = 0, c = 0, d = 0) {
  let h = 0x9e3779b9 ^ (a | 0);
  h = Math.imul(h ^ (b | 0), 0x85ebca6b);
  h = Math.imul(h ^ (c | 0), 0xc2b2ae35);
  h = Math.imul(h ^ (d | 0), 0x27d4eb2f);
  return mix32(h);
}

/** Stable [0,1) hash of integer-ish arguments. */
export function hash01(a = 0, b = 0, c = 0, d = 0) {
  return hashU32(a, b, c, d) / U32;
}

/** Hash with float inputs folded in (floor + fractional*65536), for per-item jitter. */
export function hashFloat(x, y = 0, z = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y * 1000);
  const zi = Math.floor(z * 1000);
  const xf = Math.floor((x - xi) * 65536);
  return hash01(xi, xf, yi, zi);
}

/** Xorshift32 stream, seeded deterministically. Used for one-off geometry generation (seed + index). */
export class Rng {
  constructor(seed = 1) {
    let s = (seed >>> 0) || 0x9e3779b9;
    if (s === 0) s = 0x9e3779b9;
    this.state = s;
  }
  /** [0,1) */
  next() {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state / U32;
  }
  range(a, b) {
    return a + (b - a) * this.next();
  }
  int(a, b) {
    return a + Math.floor(this.next() * (b - a + 1));
  }
  chance(p) {
    return this.next() < p;
  }
  sign() {
    return this.next() < 0.5 ? -1 : 1;
  }
  pick(arr) {
    return arr[Math.min(arr.length - 1, Math.floor(this.next() * arr.length))];
  }
  /** Approximate normal via sum of 4 uniforms, mean 0 / sd 1 (clamped to +-2.5). */
  gauss() {
    const s = this.next() + this.next() + this.next() + this.next() - 2;
    return Math.max(-2.5, Math.min(2.5, s * 1.15));
  }
}

/** Convenience: deterministic stream from a base seed plus up to three integer coordinates. */
export function rngFrom(seed, a = 0, b = 0, c = 0) {
  return new Rng(hashU32(seed | 0, a | 0, b | 0, c | 0));
}

/** Same as `rand(...)` in the pixel line: stable [0,1) from integer-ish args. */
export function rand(seed, a = 0, b = 0, c = 0) {
  return hash01(seed | 0, a | 0, b | 0, c | 0);
}

/** Stable signed jitter in [-1,1). */
export function randSign(seed, a = 0, b = 0) {
  return hash01(seed, a, b, 0x51ed270b) * 2 - 1;
}