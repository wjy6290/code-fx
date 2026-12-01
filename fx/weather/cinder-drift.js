// Cinder drift: the quiet aftermath of a fire. A charred log lies across the ash, still glowing along its
// underside and in the break at its end; cinders rise off it and wink out, thin smoke leans in the heat, and the
// ground throws a low warm light. A seamless loop: every motion is a whole number of cycles a loop, and every
// cinder fades out before it wraps, so the last frame is the first one. Original design for code-fx.
import { fit, mix, rand, TAU, WHITE, loopNoise, noise2 } from "../../core/index.js";
import { clip } from "./_lib.js";

export const meta = {
  name: "Cinder drift",
  desc: "The aftermath of a fire: a charred log still glowing along its cracks, cinders rising and winking out, thin smoke leaning in the heat and a low warm light on the ash.",
  tags: ["weather", "fire", "ember", "cinder", "smoke", "ash", "log", "ambient", "night", "loop"],
  size: [256, 144],
  origin: [128, 136],
  duration: 8,
  loop: true,
  fps: 30,
  bg: "ground",
  options: {
    palette: ["#0d0605", "#1e0a08", "#3a100b", "#661c0e", "#9c2e12", "#d6521c", "#ff9436", "#ffe7a6"],
    seed: 3,
  },
};

const D = 8;
const fract = (x) => x - Math.floor(x);
// whole cycles a loop: the same value at t = 0 and t = D, so nothing pops at the seam
const cyc = (t, n, ph = 0) => (TAU * n * t) / D + ph;

// where the heat is: [x, strength, radius] patches on the ground; the log and the flames sit on them
const HOT = [
  [-40, 1, 26],
  [2, 0.5, 15],
  [44, 0.45, 18],
];
// how hot the ground is at x right now (0..1), used by the rim, the shimmer and the flames
function heatAt(x, t) {
  let k = 0;
  for (const [hx, hs, hr] of HOT) {
    const d = Math.abs(x - hx) / hr;
    if (d < 1) k = Math.max(k, hs * Math.pow(1 - d, 1.5));
  }
  return k * (0.75 + 0.25 * Math.sin(cyc(t, 2, x * 0.13)));
}

// ---- the ground: charred earth, ash on top, heat pooling under it
function ground(p, t, S, C) {
  for (let x = -128; x < 128; x++) {
    const h = 4 + Math.round(rand(S, x, 1) * 3); // how far the crust shows
    const f = (noise2(x * 0.06, 0.5, S) * 0.5 + 0.5) * 0.6 + rand(S, x, 2) * 0.4;
    for (let j = 0; j < h; j++) {
      const u = j / Math.max(1, h - 1);
      const c = u < 0.3 ? (f > 0.55 ? C[2] : C[1]) : C[0];
      p.dot(x, j, c, 0.95);
    }
    // a thin ash rim where the crust meets the air: only over the heat, so the rest of the ground stays quiet
    const heat = heatAt(x, t);
    if (heat > 0.22) {
      p.dot(x, 0, mix(C[2], C[4], heat), 0.15 + 0.65 * heat);
      if (heat > 0.45) p.dot(x, -1, mix(C[3], C[4], heat), 0.3 * heat);
    } else if (rand(S, x, 4) < 0.12) p.dot(x, 0, C[1], 0.35);
    if (rand(S, x, 3) < 0.05) p.dot(x, h, C[1], 0.5); // a fleck of ash off the edge
  }
  // hot patches: a dithered bloom under the crust and a slow breathing light
  for (const [hx, hs, hr] of HOT) {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -hr; dx <= hr; dx++) {
        const d = Math.hypot(dx, dy * 1.6) / hr;
        if (d > 1) continue;
        const k = Math.pow(1 - d, 2) * hs * (0.7 + 0.3 * Math.sin(cyc(t, 2, hx * 0.1)));
        if (k > 0.18) p.blend(hx + dx, 1 + dy, mix(C[2], C[4], k), 0.5 * k);
      }
    p.glow(hx, 0, hr * 2.1, C[4], 0.16 * hs * (0.85 + 0.15 * Math.sin(cyc(t, 2, hx * 0.1))));
  }
}

// ---- a couple of burnt sticks lying across the ash, half buried, their tips still faintly lit
function sticks(p, t, S, C) {
  const all = [
    [-96, 8, -46, 2, 0.6],
    [-70, 2, -14, 7, 0.4],
    [26, 5, 66, 1, 0.5],
  ];
  for (const [x0, y0, x1, y1, hs] of all) {
    const L = Math.round(Math.hypot(x1 - x0, y1 - y0)), hot = hs * (0.5 + 0.5 * Math.sin(cyc(t, 3, x0 * 0.1)));
    for (let d = 0; d <= L; d++) {
      const u = d / L, x = Math.round(x0 + (x1 - x0) * u), y = Math.round(y0 + (y1 - y0) * u) - 1;
      p.dot(x, y, d < L * 0.15 ? mix(C[1], C[3], hot) : C[1], 0.95);
      if (d % 4 === 0) p.dot(x, y + 1, C[0], 0.8);
      if (d > L * 0.85) p.dot(x, y, mix(C[3], C[4], hot), 0.6); // the buried end still holds a little heat
    }
  }
}

// ---- the log: a blackened trunk lying on the ash. Ash-grey cap, charred body, ember seams along the underside,
// ---- a burst-open end with splinters and a hot heart.
function burntLog(p, t, S, C, cx, len, rad) {
  const left = Math.round(cx - len / 2), n = Math.round(len), gy = 0;
  for (let i = 0; i < n; i++) {
    const x = left + i, u = (i / (n - 1)) * 2 - 1;
    const taper = Math.sqrt(Math.max(0, 1 - u * u)) * (0.96 + 0.04 * Math.sin(i * 0.4));
    const top = -Math.max(2, Math.round(rad * 2 * taper * (0.94 + 0.06 * Math.sin(i * 0.55 + 1))));
    for (let y = top; y <= gy; y++) {
      const v = (y - top) / Math.max(1, gy - top); // 0 at the top of the trunk, 1 at the ground
      let c = v < 0.14 ? (rand(S, i, 7) < 0.45 ? C[2] : C[1]) : v < 0.34 ? C[1] : v < 0.82 ? C[1] : C[0];
      if (v > 0.88 && taper > 0.35) c = mix(C[0], C[1], 0.6); // embers under it lift the bottom edge a little
      if (Math.abs(v - 0.46) < 0.05 && rand(S, i, 9) < 0.55) c = mix(C[1], C[2], 0.45); // a long grain line
      if (Math.abs(v - 0.68) < 0.05 && rand(S, i, 9) < 0.3) c = mix(C[1], C[2], 0.3); // a second, broken one
      p.dot(x, y, c, 1);
    }
    // the burst end: torn open into spikes of split wood
    if (u > 0.85) {
      const k = (u - 0.85) / 0.15;
      if (rand(S, i, 12) < k * 0.6) for (let y = top; y <= top + 2; y++) p.dot(x, y, 0, 1);
      if (i % 3 === 0) {
        const sl = 2 + Math.round(k * 4);
        for (let d = 1; d <= sl; d++) p.px(x + Math.round(k * d * 0.3), top - d, C[1]);
      }
    }
    // ash settles on the flat top
    if (u < 0.6 && rand(S, i, 13) < 0.35) p.dot(x, top, C[2], 0.7);
  }
  // shadow that seats it on the ground
  for (let i = 0; i < n; i++) {
    const x = left + i;
    p.blend(x, gy, C[0], 0.55);
    p.blend(x, gy + 1, C[0], 0.3);
  }
  // hairline seams that follow the grain: a slow waver, not a zigzag; dithered ends, one short white-hot core
  const seams = [[-0.52, 0.46, 0.95], [0.06, 0.34, 0.6], [0.4, 0.18, 0.38]];
  for (const [cu, cl, cs] of seams) {
    const x0 = Math.round(cx + cu * len), L = Math.round(cl * len), key = Math.round(cu * 100) + 200;
    const hot = cs * (0.45 + 0.55 * Math.sin(cyc(t, 2 + Math.floor(rand(S, key, 21) * 2), rand(S, key, 22) * TAU)));
    const coreAt = Math.round(L * (0.3 + rand(S, key, 23) * 0.4));
    for (let d = 0; d < L; d++) {
      const x = x0 + d, y = -1 - Math.round((noise2(x * 0.05, key * 0.13, S) * 0.5 + 0.5) * 1.0);
      const fade = Math.sin((Math.PI * d) / L); // dithered away at both ends
      if (fade < 0.08) continue;
      const core = Math.abs(d - coreAt) < 3 && hot > 0.45;
      const c = core ? mix(C[6], WHITE, 0.45 * hot) : fade > 0.5 ? C[5] : C[4];
      p.dot(x, y, c, (0.3 + 0.7 * fade) * (0.4 + 0.6 * hot));
      if (core) p.light(x, y, C[5], 0.08 * hot);
    }
    // a short branch off the longest seam, the way a crack splits along a plank
    if (L > 30) {
      const bx = x0 + Math.round(L * 0.62), by = -2;
      for (let d = 0; d < 5; d++) p.dot(bx + d, by + (d > 2 ? 1 : 0), C[4], 0.5 * hot);
    }
    p.glow(x0 + L / 2, -2, L * 0.7, C[4], 0.15 * hot);
  }
  // the open end: a hot heart and a short bloom
  const ex = Math.round(cx + len * 0.4), ey = -Math.round(rad * 0.7);
  for (let i = 0; i < 5; i++) p.dot(ex + rand(S, i, 31) * 4 - 2, ey + rand(S, i, 32) * 3 - 1, i < 2 ? WHITE : C[5], 0.65);
  p.glow(ex, ey, rad * 2.2, C[5], 0.22 + 0.06 * Math.sin(cyc(t, 3, 1.1)));
  p.light(ex, ey, C[6], 0.2);
}

// ---- smoke: two tall ribbons off the log, underlit near the fire and grey above
function smoke(p, t, S, C) {
  for (let i = 0; i < 2; i++) {
    const x0 = [-46, 6][i] + (rand(S, i, 20) - 0.5) * 20;
    const lean = (rand(S, i, 21) - 0.5) * 40, hgt = 62 + rand(S, i, 22) * 54, thick = 1 + rand(S, i, 23) * 0.8;
    for (let j = 0; j < 17; j++) {
      const u = j / 16, y = -u * hgt;
      const wob = loopNoise(t / D, 1.5, i * 7) * (1.5 + u * 9);
      const x = x0 + lean * u * u + wob + Math.sin(cyc(t, 2, i * 1.3)) * u * 3;
      const r = (2.4 + u * 6.5) * thick;
      const a = (0.13 + 0.15 * (1 - u)) * Math.sin(Math.PI * Math.min(1, u * 1.05));
      p.disc(x, y, r, mix(C[1], C[2], 0.15 + u * 0.75), a);
    }
  }
  // a warm veil hanging over the ash, so the air itself is lit
  p.disc(-16, -18, 52, mix(C[1], C[3], 0.5), 0.10);
  p.disc(-16, -30, 34, mix(C[1], C[2], 0.6), 0.08);
}

// ---- a cinder: rises a whole number of times a loop, fading in and out at the ends
const EM = 40;
function ember(S, i, t) {
  const R = (n) => rand(S, i, n), depth = i < 10 ? 0 : i < 24 ? 1 : 2, near = depth === 2;
  const m = 1 + Math.floor(R(30) * (near ? 2 : 3)), u = fract((t / D) * m + R(31));
  // cinders come off the hot patches, not from everywhere
  const spot = HOT[Math.floor(R(32) * HOT.length)], x0 = spot[0] + (R(33) - 0.5) * spot[2] * 1.8;
  const drift = (R(34) - 0.5) * (near ? 40 : 22);
  const rise = (near ? 116 : depth === 1 ? 96 : 74) + R(35) * 24;
  const sway = (near ? 9 : depth === 1 ? 5 : 3) * Math.sin(cyc(t, 2 + Math.floor(R(36) * 3), R(37) * TAU)) * (0.3 + u * 0.9);
  const flick = 0.5 + 0.5 * Math.sin(cyc(t, 5 + Math.floor(R(38) * 7), R(39) * TAU));
  const env = Math.pow(Math.sin(Math.PI * u), 0.55);
  return { x: x0 + drift * u + sway, y: 1 - rise * u, depth, u, k: env * flick, bright: R(40) };
}
function cinderFar(p, e, C) {
  if (e.k < 0.1) return;
  p.dot(e.x, e.y, mix(C[3], C[4], e.k), 0.5 + 0.5 * e.k);
  if (e.k > 0.6) p.glow(e.x, e.y, 5, C[3], 0.10 * e.k);
}
function cinderNear(p, e, C) {
  const k = e.k, X = Math.round(e.x), Y = Math.round(e.y), near = e.depth === 2, tail = near ? 6 : 4;
  // the trail it leaves under itself as it rises: a short, dimmer streak is what sells the motion
  for (let j = 1; j <= tail; j++) p.dot(X, Y + j * 1.05, mix(C[3], C[4], 1 - j / tail), k * (1 - j / (tail + 1)) * (near ? 0.85 : 0.6));
  if (!near) {
    p.dot(X, Y, e.bright > 0.5 ? C[6] : C[5], 0.7 + 0.3 * k);
    p.glow(e.x, e.y, 6 + 4 * k, C[4], 0.14 * k);
    return;
  }
  // a close one: a lit body with a darker rim below; only the very brightest get a glint, and it is a small one
  p.px(X, Y, k > 0.4 ? (k > 0.8 ? mix(C[6], WHITE, 0.6) : C[6]) : C[4]);
  if (k > 0.25) p.dot(X + 1, Y + 1, C[3], 0.45 + 0.45 * k);
  if (k > 0.9 && e.bright > 0.55) {
    p.dot(X, Y - 2, WHITE, 0.5);
    p.dot(X, Y + 2, C[5], 0.4);
  }
  p.glow(e.x, e.y, 13 + 8 * k, C[4], 0.17 * k);
  p.glow(e.x, e.y, 4, C[6], 0.2 * k);
}

// ---- heat shimmer: short wavering columns only where the ground is hottest
function shimmer(p, t, S, C) {
  for (const [hx, hs, hr] of HOT) {
    if (hs < 0.5) continue;
    for (let i = 0; i < 2; i++) {
      const x0 = hx + (rand(S, hx | 0, i, 60) - 0.5) * hr * 1.2, h = 6 + Math.floor(rand(S, hx | 0, i, 61) * 9);
      const off = Math.sin(cyc(t, 3, i * 2.1 + hx * 0.05)) * 1.3;
      for (let j = 0; j < h; j++) {
        const a = (0.10 + 0.10 * Math.sin(cyc(t, 2, j * 0.7 + i))) * (1 - j / h) * hs;
        p.dot(Math.round(x0 + off + j * 0.22), -2 - j, C[6], a);
      }
    }
  }
}

// ---- a few flakes of ash drifting low over the ground, so the air moves too
function ashMotes(p, t, S, C) {
  for (let i = 0; i < 7; i++) {
    const n = 1 + Math.floor(rand(S, i, 80) * 2), u = fract((t / D) * n + rand(S, i, 81));
    const x = -124 + fract(rand(S, i, 82) + u) * 248;
    const y = -3 - rand(S, i, 83) * 24 + Math.sin(cyc(t, 2 + (i % 3), i)) * 2;
    p.dot(x, y, C[2], 0.3 * Math.sin(Math.PI * u));
  }
}

// ---- a small flame guttering on the hottest seam
function lick(p, t, S, C, i, x, base) {
  const n = 3 + Math.floor(rand(S, i, 70) * 3), ph = rand(S, i, 71) * TAU;
  const h = 3 + 4 * Math.pow(0.5 + 0.5 * Math.sin(cyc(t, n, ph)), 2);
  for (let j = 0; j < Math.ceil(h); j++) {
    const u = j / Math.max(1, h), w = (1 - u) * (1.5 + 0.4 * Math.sin(cyc(t, n * 2, ph + j)));
    const sway = u > 0.5 ? Math.round(Math.sin(cyc(t, n, ph + u * 2)) * 1.0) : 0;
    for (let o = -1; o <= 1; o++) {
      if (Math.abs(o) > w) continue;
      p.dot(x + o + sway, base - j, u > 0.75 ? mix(C[6], WHITE, 0.45) : u > 0.4 ? C[5] : C[4], 0.9 - u * 0.5);
    }
  }
  p.glow(x, base - h * 0.5, 8 + h * 2.2, C[4], 0.15 + 0.04 * h);
}

export function drawBack(p, t, o) {
  const q = clip(p, meta), S = o.seed, C = fit(o.palette, 8);
  ground(q, t, S, C);
  sticks(q, t, S, C);
  burntLog(q, t, S, C, -24, 96, 8);
  smoke(q, t, S, C);
  for (let i = 0; i < EM; i++) {
    const e = ember(S, i, t);
    if (e.depth === 0) cinderFar(q, e, C);
  }
}

export function draw(p, t, o) {
  const q = clip(p, meta), S = o.seed, C = fit(o.palette, 8);
  shimmer(q, t, S, C);
  ashMotes(q, t, S, C);
  lick(q, t, S, C, 0, -52, -2);
  lick(q, t, S, C, 1, 4, -3);
  for (let i = 0; i < EM; i++) {
    const e = ember(S, i, t);
    if (e.depth > 0) cinderNear(q, e, C);
  }
}