// Tiny scalar helpers shared by the base renderer and the effects. Kept allocation free / pure.

export const TAU = Math.PI * 2;
export const PI = Math.PI;

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => (b === a ? 0 : (x - a) / (b - a));
export const mix = lerp;
export const fract = (x) => x - Math.floor(x);

export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0 || 1e-9));
  return t * t * (3 - 2 * t);
}

export const easeOutCubic = (x) => 1 - Math.pow(1 - clamp(x), 3);
export const easeInCubic = (x) => Math.pow(clamp(x), 3);
export const easeOutQuad = (x) => 1 - (1 - clamp(x)) * (1 - clamp(x));
export const easeInQuad = (x) => clamp(x) * clamp(x);
export const easeInOutQuad = (x) => {
  const t = clamp(x);
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
};
export const easeOutExpo = (x) => (clamp(x) >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(x)));
export const easeOutBack = (x, s = 1.7) => {
  const t = clamp(x) - 1;
  return 1 + (s + 1) * t * t * t + s * t * t;
};

/**
 * Attack/decay envelope: 0 before `at`, ramps up over `attack`, then falls to 0 over `decay`.
 * Used for flashes, recoils and other one-shot accents; pure function of t.
 */
export function envelope(t, at, attack = 0.02, decay = 0.2) {
  if (t < at) return 0;
  const a = attack > 0 ? clamp((t - at) / attack) : 1;
  const d = decay > 0 ? 1 - clamp((t - at - attack) / decay) : 1;
  return Math.min(a, d);
}

/** Impulse that peaks at `at` with given width; smooth (Gaussian-ish) both sides. */
export function pulse(t, at, width = 0.08) {
  const x = (t - at) / width;
  return Math.exp(-x * x * 3);
}

/** Linear-scan little math that is good enough for palette / curve building. */
export function sampleLinear(values, u) {
  if (values.length === 0) return 0;
  if (values.length === 1) return values[0];
  const x = clamp(u) * (values.length - 1);
  const i = Math.min(values.length - 2, Math.floor(x));
  const f = x - i;
  return values[i] * (1 - f) + values[i + 1] * f;
}

export function hashNoise1(x) {
  const s = Math.sin(x * 127.1) * 43758.5453123;
  return s - Math.floor(s);
}

/** Deterministic smooth 1D value noise (used for CPU-side flicker, never in hot loops). */
export function noise1(x, seed = 0) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = hashNoise1(i + seed * 17.17);
  const b = hashNoise1(i + 1 + seed * 17.17);
  return a * (1 - u) + b * u;
}