// Sample — pixelfx nature/toxic-puddle, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/toxic-puddle.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: black tar lit from inside by chartreuse veins and a
// glowing rim, an oily sheen sliding over the surface, fat bubbles that dome up, stretch thin and pop in a ripple
// ring with a spatter of tar, and vapour curling up in fraying ribbons. Pure loop, no simulation.
//
// Oblique rebuild:
//   * the puddle is committed to the caster's `feet@0` ground point as an irregular projected world patch: the tar
//     stain, the light veins, the sheen and the glowing rim are all ground-plane geometry that translates rigidly
//     with the anchor and squashes with the oblique camera;
//   * the bubbles keep a real height z: each is a stack of horizontal projected rings forming a dome on the tar
//     surface, popping into a projected ground ripple and a brief ballistic spatter that falls back to z = 0;
//   * the vapour ribbons are world-space polylines rising in z and fraying into wisps;
//   * everything is driven by loop-phase tables (`wrap01(phase - off)` ages / periodic phase noise), so the loop is
//     exactly periodic and no frame is ever empty;
//   * loop identity preserved: 4 s period, frameAt(t) === frameAt(t + 4).

import {
  PAL,
  TAU,
  clamp,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundPuddle,
  groundRing,
  linePx,
  loopClock,
  novaOrigin,
  pnoise,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  tabulate,
  worldItem,
  wrap01,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/nature/toxic-puddle.js";

export const id = "toxic-puddle";
export const name = "毒液洼地";
export const referenceEffectId = "pixelfx:nature/toxic-puddle";
export const duration = 4;
export const loop = true;
export const defaultSeed = 2;
export const description =
  "施法者脚下一汪不规则毒液洼地：黑色焦油表面浮着油膜虹光、内部透出黄绿毒光脉络、边缘发光 → 气泡鼓起拉长、破裂成涟漪与溅珠，蒸气以细丝卷起飘散；严格 4s 循环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "毒洼表面微光" },
  { t: 1, label: "气泡鼓起" },
  { t: 1.6, label: "气泡拉长 / 将破" },
  { t: 2.2, label: "破裂涟漪 / 溅珠" },
  { t: 3.2, label: "蒸气卷起 / 回到循环起点" },
]);

// ---- timeline (loop; mirrors upstream toxic-puddle.js) ---------------------------------------------
const DURATION = 4;
const W = 52; // base puddle radius (world units; upstream width = 42 design px, remapped)
const TAR = fitPalette(["#06070a", "#0c100c", "#141a10", "#1e2814", "#2e3c18", "#5a7a1c", "#a6d42a", "#ecff86"], 8);
const SHEEN = fitPalette(["#2a1648", "#5a2e8e", "#1e7a86", "#6adccc"], 4);
const VAPOUR = "#b4b8ae";

/** The AoE origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** Loop-local phase 0..1 (period = duration) and wrapped time. */
export function phaseOf(t) {
  const clk = loopClock(t, DURATION);
  return { time: clk.time, phase: clk.phase, index: clk.index };
}

/** Periodic value noise on the loop's own phase (walks a circle in 1-D cell noise, so it is exactly periodic). */
const phaseNoise = (phase, v, seed, speed = 3) => pnoise(Math.cos(phase * TAU) * speed + v, 8, seed);

/** The irregular puddle edge radius at a loop phase and a ground angle (periodic in phase). */
export function edgeRadius(phase, angle) {
  return W * (1 + 0.16 * Math.sin(angle * 3 + phase * TAU) + 0.08 * Math.sin(angle * 5 - phase * TAU * 2) + 0.04 * phaseNoise(phase, angle, 3));
}

/** The wrapped age (seconds) of a table particle with birth phase `off`. */
const ageOf = (phase, off) => wrap01(phase - off) * DURATION;

// ---- phase tables ----------------------------------------------------------------------------------

/** Fat tar bubbles: dome, stretch thin, pop in a ring with a spatter of tar and a ribbon of vapour. */
export function bubblesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 8, 21, (r, i) => ({
    i,
    off: r.range(0, 1),
    life: r.range(2.4, 3.2),
    swell: r.range(1, 1.6),
    a: r.range(0, TAU),
    d: r.range(0.08, 0.72) * W,
    rmax: r.range(4.5, 8),
    drift: r.range(-3, 3),
    spatter: Array.from({ length: 5 }, (_, k) => ({
      vx: randRange(S, i * 7 + k, 31, -40, 40),
      vy: randRange(S, i * 7 + k, 32, -14, 14),
      vz: randRange(S, i * 7 + k, 33, 20, 60),
      size: rand(S, i * 7 + k, 34) > 0.6 ? 2 : 1,
    })),
  }));
}

/** Bubble state at a loop phase: dome geometry while swelling, pop progress afterwards (null when dormant). */
export function bubbleState(bubble, phase) {
  const age = ageOf(phase, bubble.off);
  if (age >= bubble.life) return null;
  const u = age / bubble.life;
  if (age < bubble.swell) {
    const k = age / bubble.swell;
    const stretch = smooth(0.65, 1, k);
    return {
      u,
      age,
      x: bubble.d * Math.cos(bubble.a) + bubble.drift * k,
      y: bubble.d * Math.sin(bubble.a) * 0.85,
      rx: bubble.rmax * ease.outCubic(Math.min(1, k * 1.3)) * (1 - 0.18 * stretch),
      ry: bubble.rmax * ease.outCubic(Math.min(1, k * 1.3)) * (1 + 0.5 * stretch),
      height: bubble.rmax * 1.9 * ease.outCubic(Math.min(1, k * 1.15)),
      glow: 0.2 + 0.45 * stretch,
      pop: 0,
      stretch,
    };
  }
  const pop = (age - bubble.swell) / Math.max(0.001, bubble.life - bubble.swell);
  return {
    u,
    age,
    x: bubble.d * Math.cos(bubble.a) + bubble.drift,
    y: bubble.d * Math.sin(bubble.a) * 0.85,
    rx: bubble.rmax,
    ry: bubble.rmax,
    height: 0,
    glow: 0,
    pop,
    stretch: 1,
  };
}

/** Vapour ribbons: thin curls rising off the tar, then fraying into wandering wisps. */
export function ribbonsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 9, 41, (r, i) => ({
    i,
    off: r.range(0, 1),
    life: r.range(2.4, 3.4),
    d: r.range(0.1, 0.85) * W,
    a: r.range(0, TAU),
    rise: r.range(9, 14),
    len: r.range(16, 26),
    amp: r.range(2, 4.5),
    w: r.range(0.18, 0.3),
    ph: r.range(0, TAU),
  }));
}

/** Oily sheen glints sliding across the surface with the loop. */
export function sheenOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 16, 61, (r, i) => ({
    i,
    ph: r.range(0, TAU),
    d: r.range(0.1, 0.9),
    a: r.range(0, TAU),
    hue: r.range(0, 1),
  }));
}

/** Light veins under the crust: a periodic set of bright cracks. */
export function veinsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 22, 81, (r, i) => ({
    i,
    a: r.range(0, TAU),
    d0: r.range(0.05, 0.9),
    wob: r.range(-1, 1),
    pulse: r.range(0, TAU),
    bright: r.range(0.5, 1),
    hue: r.range(0, 1),
  }));
}

/** Blend two hex colours (small local helper — the puddle needs only one blend). */
function mixColor(a, b, k) {
  const A = parseInt(a.slice(1), 16);
  const B = parseInt(b.slice(1), 16);
  const r = Math.round((((A >> 16) & 255) * (1 - k) + ((B >> 16) & 255) * k));
  const g = Math.round((((A >> 8) & 255) * (1 - k) + ((B >> 8) & 255) * k));
  const bl = Math.round(((A & 255) * (1 - k) + (B & 255) * k));
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

// ---- drawing --------------------------------------------------------------------------------------

/** One bubble dome: stacked projected rings on the tar surface, with a gloss band and a highlight. */
function drawBubble(ctx, project, gp, bubble, state, seed) {
  const height = Math.max(0.4, state.height);
  const layers = Math.max(2, Math.round(height / 1.6));
  const rx = Math.max(0.8, state.rx);
  for (let k = 0; k <= layers; k += 1) {
    const u = k / layers;
    const rr = Math.max(0.5, rx * Math.sqrt(Math.max(0, 1 - u * u)));
    groundDisc(ctx, project, gp, rr, {
      step: Math.max(2, Math.round(rr / 5)),
      z: height * u,
      alphaAt: (du, wx, wy) => {
        const dd = Math.hypot(wx / Math.max(0.6, rr), wy / Math.max(0.6, rr));
        return dd > 0.9 ? 0.95 : 1;
      },
      colorAt: (du, wx, wy) => {
        const inner = 0.35 + 0.65 * (state.age / Math.max(0.001, bubble.swell));
        const dd = Math.hypot(wx / Math.max(0.6, rr), wy / Math.max(0.6, rr));
        if (dd > 0.9) return TAR[0];
        if (dd < 0.55 * inner) return dd < 0.3 * inner ? TAR[6] : TAR[5];
        if (dd < 0.8 * inner) return TAR[4];
        return u > 0.5 ? TAR[2] : TAR[3];
      },
    });
  }
  // the gloss: a curved sheen band on the upper left and a bright highlight
  if (rx > 1.8) {
    for (let a = 3.5; a < 4.7; a += 0.18) {
      const wx = Math.cos(a) * rx * 0.68;
      const wy = Math.sin(a) * rx * 0.68 * 0.85;
      const p = projectWorld(project, { x: gp.x + wx, y: gp.y + wy, z: height * 0.62 });
      px(ctx, p.x, p.y, a < 3.9 ? SHEEN[3] : a < 4.3 ? TAR[7] : SHEEN[1], 0.9);
    }
    const hp = projectWorld(project, { x: gp.x - rx * 0.35, y: gp.y - rx * 0.3, z: height * 0.8 });
    px(ctx, hp.x, hp.y, "#ffffff", 0.9);
    px(ctx, hp.x + 1, hp.y, TAR[7], 0.8);
  }
  // the glow the bubble casts on the tar
  if (state.glow > 0.05) {
    const p = projectWorld(project, gp);
    glowPx(ctx, p.x, p.y, Math.round(7 + rx * 1.4), TAR[6], state.glow * 0.5);
  }
  void seed;
}

/** A thin vapour ribbon rising off the tar, fraying into wisps as it ages. */
function ribbon(ctx, project, x0, y0, age, life, i, k) {
  if (age < 0 || age > life) return;
  const u = age / life;
  const rise = 9 + ((i * 37) % 5);
  const len = 16 + ((i * 53) % 10);
  const amp = 2 + ((i * 29) % 2.5);
  const tw = 0.2 + ((i * 13) % 8) * 0.012;
  const ph = (i * 1.9) % TAU;
  const head = rise * age;
  const tail = Math.max(0, head - len);
  const fray = smooth(0.35, 0.85, u);
  const fade = smooth(0, 0.12, u) * (1 - smooth(0.5, 1, u)) * k;
  if (fade < 0.02) return;
  const n = fray > 0.05 ? 3 : 1;
  for (let h = tail; h <= head; h += 1) {
    const s = (h - tail) / Math.max(1, head - tail);
    const cx = x0 + amp * Math.sin(h * tw + ph + age * 1.6) * (0.3 + s);
    const lit = Math.max(0, 1 - h / 22) * (1 - 0.6 * fray);
    const vap = mixColor(VAPOUR, TAR[6], 0.75 * lit);
    for (let q = 0; q < n; q += 1) {
      const off = n === 1 ? 0 : fray * s * (q - 1) * 3 + fray * 2.5 * Math.sin(h * (0.35 + q * 0.17) + ph * (q + 1) + age * 2);
      const p = projectWorld(project, { x: cx + off, y: y0 - h * 0.55, z: h + 0.4 });
      px(ctx, p.x, p.y, vap, fade * Math.sin(Math.PI * s) * (n === 1 ? 1 : 0.62 - 0.22 * fray) * (0.8 + 0.4 * lit));
    }
  }
}

/** The pop: a projected ripple ring, a flash of the light inside and a spatter of tar beads. */
function drawBubblePop(ctx, project, origin, bubble, state, phase) {
  if (state.pop <= 0) return;
  const gp = { x: origin.x + state.x, y: origin.y + state.y };
  const k = 1 - state.pop;
  groundRing(ctx, project, gp, { radius: 2 + 14 * ease.outCubic(state.pop), color: state.pop < 0.4 ? TAR[7] : state.pop < 0.7 ? TAR[6] : TAR[5], alpha: 0.7 * k, segments: 24 });
  const p = projectWorld(project, gp);
  if (state.pop < 0.1) glowPx(ctx, p.x, p.y, 18, TAR[6], 0.7 * (1 - state.pop / 0.1));
  // the tar spatter: closed-form beads that jump and fall back to z = 0
  const popStart = wrap01(bubble.off + bubble.swell / DURATION);
  const beadAge = ageOf(phase, popStart);
  if (beadAge >= 0 && beadAge <= 0.5) {
    const g = 340;
    bubble.spatter.forEach((bead, j) => {
      const z = Math.max(0, bead.vz * beadAge - 0.5 * g * beadAge * beadAge);
      const x = gp.x + bead.vx * beadAge;
      const y = gp.y + bead.vy * beadAge;
      const q = projectWorld(project, { x, y, z: Math.max(0.3, z) });
      px(ctx, q.x, q.y, z > 0.4 ? TAR[1] : TAR[2], 1 - beadAge / 0.5);
      if (j === 0) px(ctx, q.x, q.y - 1, SHEEN[3], (1 - beadAge / 0.5) * 0.8);
    });
  }
  // the ribbon of vapour released by the pop
  ribbon(ctx, project, gp.x, gp.y, beadAge, 0.7, bubble.i, 0.9);
}

/** The tar pool: irregular patch, a dark depth core, a continuous glowing lip, veins of light and a sliding
 *  oily sheen. The dark body stays readable against the oblique floor because the lip and the veins are
 *  continuous projected ground geometry, not scattered dots. */
function drawPool(ctx, project, t, origin, seed) {
  const { phase } = phaseOf(t);
  const pulse = 0.85 + 0.15 * Math.sin((TAU * phase) * 2);
  // the irregular tar patch: the base puddle plus the phase-driven lobes that make the silhouette ragged
  groundPuddle(ctx, project, origin, W, TAR, {
    phase,
    alpha: 0.92,
    seed,
    bubbles: 0,
    t: phase * DURATION,
    thin: 0.8,
  });
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * TAU;
    const rr = edgeRadius(phase, a) * 0.78;
    const site = { x: origin.x + Math.cos(a) * rr, y: origin.y + Math.sin(a) * rr * 0.85 };
    groundDisc(ctx, project, site, W * 0.22, {
      step: 4,
      alphaAt: (u) => 0.55 * (1 - u) * (1 - u),
      colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 5) > 0.4 ? TAR[1] : TAR[0]),
    });
  }
  // the black depth core: the pool is deeper (and darker) than the floor
  groundDisc(ctx, project, origin, W * 0.62, {
    step: 4,
    alphaAt: (u) => 0.55 * (1 - u * 0.6),
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 13) > 0.5 ? TAR[0] : "#04050a"),
  });
  // the glowing lip where the tar meets the floor: one continuous irregular projected ring
  const lipN = 64;
  let prevLip = null;
  for (let i = 0; i <= lipN; i += 1) {
    const a = (i / lipN) * TAU;
    const rr = edgeRadius(phase, a);
    const wp = { x: origin.x + Math.cos(a) * rr, y: origin.y + Math.sin(a) * rr * 0.85, z: 0.25 };
    const p = projectWorld(project, wp);
    const bright = 0.5 + 0.5 * Math.sin(a * 3 + phase * TAU * 2);
    if (prevLip) {
      linePx(ctx, prevLip.x, prevLip.y, p.x, p.y, bright > 0.7 ? TAR[7] : bright > 0.4 ? TAR[6] : TAR[5], 0.85);
      if (i % 8 === 0) linePx(ctx, prevLip.x, prevLip.y - 1, p.x, p.y - 1, TAR[4], 0.6);
    }
    prevLip = p;
    if (i % 8 === 0 && bright > 0.5) glowPx(ctx, p.x, p.y, 4, TAR[6], 0.18 * pulse);
  }
  // the inner lip: a second, dimmer ragged ring just inside the edge
  let prevInner = null;
  for (let i = 0; i <= 40; i += 1) {
    const a = (i / 40) * TAU;
    const rr = edgeRadius(phase, a) * 0.9;
    const p = projectWorld(project, { x: origin.x + Math.cos(a) * rr, y: origin.y + Math.sin(a) * rr * 0.85, z: 0.2 });
    if (prevInner) linePx(ctx, prevInner.x, prevInner.y, p.x, p.y, TAR[2], 0.55);
    prevInner = p;
  }
  // light veins under the crust, writhing slowly and pulsing
  for (const vein of veinsOf(seed)) {
    const a = vein.a + Math.sin(TAU * phase + vein.pulse) * 0.2;
    const bright = vein.bright * (0.5 + 0.5 * Math.sin(TAU * phase + vein.pulse));
    if (bright < 0.2) continue;
    const steps = 6;
    for (let s = 1; s <= steps; s += 1) {
      const d = ((vein.d0 * W * 0.92) / steps) * s;
      const wob = Math.sin(s * 1.7 + vein.pulse) * 2 + vein.wob * s;
      const wx = origin.x + Math.cos(a) * d - Math.sin(a) * wob;
      const wy = origin.y + Math.sin(a) * d * 0.85 + Math.cos(a) * wob;
      const p = projectWorld(project, { x: wx, y: wy, z: 0.2 });
      px(ctx, p.x, p.y, bright > 0.75 ? TAR[7] : bright > 0.45 ? TAR[6] : TAR[4], bright);
      px(ctx, p.x + 1, p.y, bright > 0.5 ? TAR[5] : TAR[3], bright * 0.7);
      if (s === steps) glowPx(ctx, p.x, p.y, 5, TAR[6], 0.22 * bright);
    }
  }
  // the oily sheen: three coherent arcs sliding over the surface with the loop, plus a few specular glints
  for (let arc = 0; arc < 3; arc += 1) {
    const dir = arc % 2 === 0 ? 1 : -1;
    const base = phase * TAU * dir + arc * 2.1;
    const span = 1.0 + 0.25 * arc;
    for (let k = 0; k <= 14; k += 1) {
      const a = base + (k / 14) * span;
      const rr = (0.42 + 0.2 * arc + 0.05 * Math.sin(a * 3 + phase * TAU)) * W;
      const p = projectWorld(project, { x: origin.x + Math.cos(a) * rr, y: origin.y + Math.sin(a) * rr * 0.85, z: 0.3 });
      const hue = 0.5 + 0.5 * Math.sin((k / 14) * Math.PI * 2 + phase * TAU);
      px(ctx, p.x, p.y, hue > 0.55 ? SHEEN[3] : hue > 0.3 ? SHEEN[1] : SHEEN[2], 0.5 + 0.25 * pulse);
      if (k % 5 === 0) px(ctx, p.x, p.y - 1, TAR[7], 0.5);
    }
  }
  for (const glint of sheenOf(seed)) {
    if (glint.i % 2 !== 0) continue;
    const a = glint.a + phase * TAU + Math.sin(phase * TAU + glint.ph) * 0.3;
    const d = glint.d * W * (0.9 + 0.1 * Math.sin(phase * TAU + glint.ph));
    const p = projectWorld(project, { x: origin.x + Math.cos(a) * d, y: origin.y + Math.sin(a) * d * 0.85, z: 0.35 });
    const hue = 0.5 + 0.5 * Math.sin(phase * TAU * 2 + glint.ph);
    px(ctx, p.x, p.y, hue > 0.5 ? SHEEN[3] : SHEEN[1], 0.6);
  }
  // the light comes from inside the pool and its rim
  const c = projectWorld(project, { x: origin.x, y: origin.y, z: 1 });
  glowPx(ctx, c.x, c.y, Math.round(W * 1.2), TAR[5], 0.16 * pulse);
  glowPx(ctx, c.x, c.y - 6, Math.round(W * 1.05), TAR[6], 0.08 * pulse);
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { time, phase } = phaseOf(t);
  const origin = originOf(options.resolveAnchor);
  const groundPoint = { x: origin.x, y: origin.y };
  const items = [];

  // ---- ground layer: the tar pool, veins, sheen, glowing rim ---------------------------------------
  items.push(groundItem("toxic-puddle-pool", groundPoint, (ctx, project) => drawPool(ctx, project, time, origin, seed)));

  // ---- world layer: the bubble domes / pops, the vapour ribbons -------------------------------------
  items.push(
    worldItem("toxic-puddle-bubbles", groundPoint, (ctx, project) => {
      for (const bubble of bubblesOf(seed)) {
        const state = bubbleState(bubble, phase);
        if (!state) continue;
        const gp = { x: origin.x + state.x, y: origin.y + state.y };
        if (state.pop === 0) drawBubble(ctx, project, gp, bubble, state, seed);
        else drawBubblePop(ctx, project, origin, bubble, state, phase);
      }
    }),
  );
  items.push(
    worldItem("toxic-puddle-vapour", groundPoint, (ctx, project) => {
      // the steady breath of vapour ribbons off the whole pool
      for (const rb of ribbonsOf(seed)) {
        const age = ageOf(phase, rb.off);
        const gp = { x: origin.x + Math.cos(rb.a) * rb.d, y: origin.y + Math.sin(rb.a) * rb.d * 0.85 };
        if (age <= rb.life) ribbon(ctx, project, gp.x, gp.y, age, rb.life, rb.i, 0.75);
      }
    }),
  );
  return items;
}

/** Side-view original player (vendored pixelfx toxic-puddle, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ duration: DURATION, width: W, loop: true, bubbleCount: 8, ribbonCount: 9 }),
  originOf,
  phaseOf,
  edgeRadius,
  bubblesOf,
  bubbleState,
  ribbonsOf,
  sheenOf,
  veinsOf,
  palettes: Object.freeze({ tar: TAR, sheen: SHEEN }),
  /** Bubble states at a loop phase (periodicity / dome-z assertions). */
  bubbleStatesAt(t) {
    const { phase } = phaseOf(t);
    return bubblesOf(defaultSeed).map((bubble) => ({ i: bubble.i, state: bubbleState(bubble, phase) }));
  },
  /** Sheen glint world offsets at a loop phase (the "reflection slides over the surface" assertion). */
  sheenPositionsAt(t) {
    const { phase } = phaseOf(t);
    return sheenOf(defaultSeed).map((glint) => {
      const a = glint.a + phase * TAU + Math.sin(phase * TAU + glint.ph) * 0.3;
      const d = glint.d * W * (0.9 + 0.1 * Math.sin(phase * TAU + glint.ph));
      return { i: glint.i, x: Math.cos(a) * d, y: Math.sin(a) * d * 0.85 };
    });
  },
});
void clamp;