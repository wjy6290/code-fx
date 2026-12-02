// Palette handling: CSS hex -> linear RGB, and resampling an arbitrary palette into a fixed ramp.
//
// The pixel line uses 8-step indexed palettes; WebGL mixes in linear space, so effects work on a linear ramp
// built from whatever hex list the host passes (`palette` can be 2..16 colors and still works). Bloom/tonemap
// then map the linear scene back to sRGB in the final composite.

import { clamp } from "./math.js";

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Parse "#rgb" / "#rrggbb" (or without #) into sRGB [r,g,b] in 0..1. Returns null when invalid. */
export function hexToSrgb(hex) {
  if (typeof hex !== "string") return null;
  const m = HEX_RE.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(c) {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** "#rrggbb" -> linear [r,g,b] (0..1). Throws on invalid input so bad palettes fail early and visibly. */
export function hexToLinear(hex) {
  const s = hexToSrgb(hex);
  if (!s) throw new Error(`invalid palette color: ${JSON.stringify(hex)}`);
  return [srgbToLinear(s[0]), srgbToLinear(s[1]), srgbToLinear(s[2])];
}

export function isHexColor(v) {
  return typeof v === "string" && HEX_RE.test(v.trim());
}

/**
 * Resolve a `palette` argument (array of hex strings, or a name resolved by the caller) into
 * `{ colors, name, hex }`. Missing/invalid entries are skipped; if nothing usable is left the defaults are used.
 */
export function normalizePalette(input, defaults, resolveNamed = null) {
  let colors = null;
  let name = null;
  if (typeof input === "string" && resolveNamed) {
    const hit = resolveNamed(input);
    if (hit) {
      colors = hit;
      name = input;
    }
  } else if (Array.isArray(input)) {
    colors = input;
  }
  if (!colors || colors.length === 0) {
    colors = defaults;
  }
  const hex = colors.filter(isHexColor).map((c) => (c[0] === "#" ? c : "#" + c));
  if (hex.length === 0) {
    const fallback = defaults.filter(isHexColor).map((c) => (c[0] === "#" ? c : "#" + c));
    return { colors: fallback, name: name || "default", hex: fallback };
  }
  return { colors: hex, name: name || (Array.isArray(input) ? "custom" : "default"), hex };
}

/** Resample `hexColors` into `stops` linear RGB triples (piecewise-linear through the input colors). */
export function buildRamp(hexColors, stops = 8) {
  const lin = hexColors.map(hexToLinear);
  const out = new Float32Array(stops * 3);
  if (lin.length === 1) {
    for (let i = 0; i < stops; i++) {
      out[i * 3] = lin[0][0];
      out[i * 3 + 1] = lin[0][1];
      out[i * 3 + 2] = lin[0][2];
    }
    return out;
  }
  for (let i = 0; i < stops; i++) {
    const u = stops === 1 ? 0 : i / (stops - 1);
    const x = u * (lin.length - 1);
    const j = Math.min(lin.length - 2, Math.floor(x));
    const f = x - j;
    out[i * 3] = lin[j][0] * (1 - f) + lin[j + 1][0] * f;
    out[i * 3 + 1] = lin[j][1] * (1 - f) + lin[j + 1][1] * f;
    out[i * 3 + 2] = lin[j][2] * (1 - f) + lin[j + 1][2] * f;
  }
  return out;
}

/** Sample a ramp (Float32Array of linear triples) at u in [0,1]; returns [r,g,b]. */
export function rampAt(ramp, u) {
  const n = ramp.length / 3;
  const x = clamp(u) * (n - 1);
  const i = Math.min(n - 2, Math.floor(x));
  const f = x - i;
  return [
    ramp[i * 3] * (1 - f) + ramp[(i + 1) * 3] * f,
    ramp[i * 3 + 1] * (1 - f) + ramp[(i + 1) * 3 + 1] * f,
    ramp[i * 3 + 2] * (1 - f) + ramp[(i + 1) * 3 + 2] * f,
  ];
}

/** Darken/brighten a linear color, e.g. soot from ember. */
export function scaleColor(c, k) {
  return [c[0] * k, c[1] * k, c[2] * k];
}

export function mixColor(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Flatten ramp to a Float32Array suitable for `uniform3fv` (already what buildRamp returns). */
export function rampToUniform(ramp) {
  return new Float32Array(ramp);
}