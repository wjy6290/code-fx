// Sample — pixelfx nature/poison-cloud, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/poison-cloud.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a miasma hugs the floor — ragged sheets of gas lit
// yellow-green from within and fading to violet, tongues creeping out and curling over at their tips, plumes twisting
// up as ribbons, specks drifting out with the flow and twinkling. Pure loop, no simulation.
//
// Oblique rebuild:
//   * the cloud is committed to the caster's `feet@0` anchor as a wide ground footprint: the stain, the creeping
//     lobes, the light pockets and the bubbles are projected world-plane geometry, so the footprint flattens with the
//     oblique camera and translates rigidly with the anchor;
//   * the gas itself keeps a real, deliberately *low* height z (a floor-hugging layer of puffs plus a few plumes),
//     so it reads as miasma on the ground rather than a screen-space fog wall;
//   * everything is a table of birth phases: the age is `wrap01(phase - off) * duration`, so the field is exactly
//     periodic (loop seam fixed by the ms-quantised `loopClock`) and no frame is ever empty;
//   * loop identity preserved: 4 s period, frameAt(t) === frameAt(t + k*4).

import {
  PAL,
  TAU,
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundPuddle,
  groundRing,
  loopClock,
  noiseFor,
  novaOrigin,
  pnoise,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  style,
  tabulate,
  worldItem,
  wrap01,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/nature/poison-cloud.js";

export const id = "poison-cloud";
export const name = "毒云";
export const referenceEffectId = "pixelfx:nature/poison-cloud";
export const duration = 4;
export const loop = true;
export const defaultSeed = 3;
export const description =
  "施法者周围贴地毒云：地面毒洼/毒斑随相位蔓延成舌状前缘、内部透出黄绿毒光，低空毒气团翻滚膨胀消散、毒气柱扭成飘带上升，外界光点随流动飘出闪烁，地面气泡鼓起破裂；严格 4s 循环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "毒斑蔓延" },
  { t: 1, label: "低空毒气团翻滚" },
  { t: 1.8, label: "毒气柱升起" },
  { t: 2.6, label: "气泡鼓起破裂" },
  { t: 3.4, label: "毒光游移 / 回到循环起点" },
]);

// ---- timeline (loop; mirrors upstream poison-cloud.js) ---------------------------------------------
const DURATION = 4;
const E = 62; // the cloud's footprint radius (world units; upstream E = 96 * spread design px, remapped)
const LOW_Z = 17; // the gas sheets hug the floor: they never rise above this
const POISON = fitPalette(PAL.poison, 8);
const MIASMA = fitPalette(["#0e0816", "#24123a", "#3e2056", "#5a3a62", "#6a6a3a", "#96aa30", "#cce040", "#f4ffa0"], 8);
const VIOLET = ["#24123a", "#3e2056", "#5a3a62"];
const N = noiseFor(DURATION);

/** The AoE origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** Loop-local phase 0..1 (period = duration) and wrapped time. */
export function phaseOf(t) {
  const clk = loopClock(t, DURATION);
  return { time: clk.time, phase: clk.phase, index: clk.index };
}

/** Periodic value noise on the loop clock. */
export const lnoise = (phase, v, seed = 0, speed = 5) => pnoise(Math.cos(phase * TAU) * speed + v, 8, seed);

/** How far lobe `i` of the footprint's creeping front reaches at a loop phase (periodic). */
export function lobeRadius(i, phase) {
  const q = wrap01(phase + i * 0.113);
  return E * (0.5 + 0.5 * Math.sin(Math.PI * q)) * (0.8 + 0.2 * lnoise(phase, i * 2.7, i + 11, 4));
}

/** The wrapped age (seconds) of a table particle with birth phase `off` at a loop phase. */
const ageOf = (phase, off) => wrap01(phase - off) * DURATION;

// ---- tables (all phases) ---------------------------------------------------------------------------

/** Low gas puffs: the floor-hugging sheets of miasma. */
export function gasOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 30, 21, (r, i) => ({
    i,
    off: r.range(0, 1),
    life: r.range(1.1, 1.9),
    a: r.range(0, TAU),
    d: r.range(0.1, 0.92) * E,
    dyK: r.range(0.5, 0.95),
    z0: r.range(2, 8),
    rise: r.range(3, 9),
    size: r.range(6, 13),
    hue: r.range(0, 1),
    layer: r.range(0, 1) < 0.35 ? 1 : 0, // 1 = the dim far sheet, 0 = the main body
  }));
}

/** Twisting plumes lifting out of the sheets and thinning as they climb. */
export function plumesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 5, 41, (r, i) => ({
    i,
    off: r.range(0, 1),
    life: r.range(2.4, 3.2),
    x: r.range(-0.55, 0.55) * E,
    rise: r.range(13, 19),
    len: r.range(26, 38),
    ph: r.range(0, TAU),
    amp: r.range(3, 5),
    z0: r.range(8, 12),
  }));
}

/** Specks drifting out through the gas with its flow, twinkling. */
export function specksOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 30, 61, (r, i) => ({
    i,
    off: r.range(0, 1),
    life: r.range(1.5, 2.6),
    side: r.range(0, 1) < 0.5 ? -1 : 1,
    d0: r.range(0.05, 0.7) * E,
    z: r.range(2, 18),
    speed: r.range(6, 14),
    ph: r.range(0, TAU),
  }));
}

/** Corrosive bubbles doming out of the ground gas and popping (real z). */
export function bubblesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 10, 81, (r, i) => ({
    i,
    off: r.range(0, 1),
    life: r.range(1.1, 1.7),
    swell: r.range(0.5, 0.7),
    a: r.range(0, TAU),
    d: r.range(0.08, 0.78) * E,
    rmax: r.range(1.6, 3.4),
  }));
}

/** Bubble state in the loop: dome height z / pop progress (null when dormant). */
export function bubbleState(bubble, phase) {
  const age = ageOf(phase, bubble.off);
  if (age >= bubble.life) return null;
  const a = age / bubble.life;
  if (age < bubble.swell) {
    const k = age / bubble.swell;
    return { u: a, dome: bubble.rmax * 2.2 * ease.outCubic(k), r: bubble.rmax * k, pop: 0 };
  }
  const pop = (age - bubble.swell) / Math.max(0.001, bubble.life - bubble.swell);
  return { u: a, dome: 0, r: bubble.rmax, pop };
}

/** Light pockets wandering inside the gas (low down). */
export function pocketsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 6, 101, (r, i) => ({
    i,
    ph: r.range(0, TAU),
    d: r.range(0.2, 0.7) * E,
    z: r.range(4, 10),
    size: r.range(14, 22),
  }));
}

// ---- drawing --------------------------------------------------------------------------------------

/** The footprint: the stained ground patch, creeping lobes, light pockets and bubbles. */
function drawFootprint(ctx, project, t, origin, seed) {
  const { phase } = phaseOf(t);
  const pulse = 0.85 + 0.15 * Math.sin((TAU * phase) * 2);
  // the stained floor: a wide ragged puddle (projected world geometry)
  groundPuddle(ctx, project, origin, E, MIASMA, {
    phase,
    alpha: 0.72,
    seed,
    bubbles: 0,
    t: phase * DURATION,
    thin: 0.45,
  });
  groundRing(ctx, project, origin, { radius: E, color: MIASMA[3], alpha: 0.35 * pulse, segments: 56 });
  // the creeping lobes: tongues of stain pushing out along the loop phase
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * TAU + lnoise(phase, i * 3.3, i + 5, 3) * 0.4;
    const rr = lobeRadius(i, phase);
    const site = { x: origin.x + Math.cos(a) * rr * 0.72, y: origin.y + Math.sin(a) * rr * 0.72 * 0.85 };
    groundDisc(ctx, project, site, E * 0.26, {
      step: 4,
      alphaAt: (u) => 0.3 * (1 - u) * (1 - u),
      colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 9) > 0.5 ? MIASMA[1] : MIASMA[2]),
    });
    if (i % 3 === 0) {
      const p = projectWorld(project, site);
      glowPx(ctx, p.x, p.y, 10, MIASMA[5], 0.14 * pulse);
    }
  }
  // light pockets wandering inside the gas, low down
  for (const pocket of pocketsOf(seed)) {
    const a = phase * TAU + pocket.ph;
    const x = Math.cos(a) * pocket.d + Math.sin(a * 2 + pocket.i) * 4;
    const y = Math.sin(a) * pocket.d * 0.8;
    const k = 0.6 + 0.4 * Math.sin((TAU * phase) * 3 + pocket.i);
    const p = projectWorld(project, { x: origin.x + x, y: origin.y + y, z: pocket.z });
    glowPx(ctx, p.x, p.y, pocket.size, MIASMA[6], 0.16 * k);
  }
  // bubbles: a dome of gas swelling out of the floor, then a pop ring
  for (const bubble of bubblesOf(seed)) {
    const state = bubbleState(bubble, phase);
    if (!state) continue;
    const gp = { x: origin.x + Math.cos(bubble.a) * bubble.d, y: origin.y + Math.sin(bubble.a) * bubble.d * 0.85 };
    if (state.pop === 0 && state.dome > 0.3) {
      // the dome: stacked horizontal rings at real z
      const layers = Math.max(2, Math.round(state.dome / 1.5));
      for (let k = 0; k <= layers; k += 1) {
        const u = k / layers;
        const rr = Math.max(0.5, state.r * Math.sqrt(Math.max(0, 1 - u * u)));
        groundDisc(ctx, project, gp, rr, {
          step: 2,
          z: state.dome * u,
          alphaAt: (du) => 0.85 * (du > 0.9 ? 0.6 : 1),
          colorAt: (du) => (u > 0.7 ? MIASMA[7] : u > 0.4 ? MIASMA[6] : MIASMA[4]),
        });
      }
      const p = projectWorld(project, gp);
      glowPx(ctx, p.x, p.y, 4 + state.r * 2, MIASMA[6], 0.18);
    } else if (state.pop > 0) {
      const k = 1 - state.pop;
      groundRing(ctx, project, gp, { radius: 2 + 10 * ease.outCubic(state.pop), color: state.pop < 0.4 ? MIASMA[7] : MIASMA[6], alpha: 0.65 * k, segments: 22 });
      const p = projectWorld(project, gp);
      if (state.pop < 0.25) glowPx(ctx, p.x, p.y, 10, MIASMA[6], 0.35 * (1 - state.pop / 0.25));
    }
  }
  // the gas lights the floor from within: a soft line of light under it all
  for (let i = 0; i < 6; i += 1) {
    const x = -E + ((i + 0.5) / 6) * 2 * E;
    const p = projectWorld(project, { x: origin.x + x, y: origin.y - 6, z: 2 });
    glowPx(ctx, p.x, p.y, 20, MIASMA[5], 0.12 * pulse);
  }
}

/** One low gas lump at a loop phase: tinted from the poison heart out to violet, with a lit cap. */
function gasLump(ctx, project, wp, r, alpha, hue, layer) {
  if (alpha <= 0.02 || r < 0.6) return;
  const p = projectWorld(project, wp);
  const belly = layer ? MIASMA[1] : mixViolet(hue, 0);
  const body = layer ? MIASMA[2] : hue > 0.5 ? MIASMA[4] : MIASMA[3];
  const cap = layer ? VIOLET[1] : MIASMA[6];
  disc(ctx, p.x + r * 0.06, p.y + r * 0.22, r * 0.92, belly, alpha * 0.5);
  disc(ctx, p.x, p.y, r * 0.88, body, alpha * 0.55);
  disc(ctx, p.x - r * 0.2, p.y - r * 0.3, r * 0.5, cap, alpha * 0.42);
  if (r > 4) glowPx(ctx, p.x, p.y, r * 1.4, body, 0.06 * alpha);
}

const mixViolet = (hue, i) => VIOLET[Math.min(2, Math.floor(hue * 2.4) + i)];

/** The low gas sheets / plumes / specks (world layer). */
function drawGas(ctx, project, t, origin, seed) {
  const { phase } = phaseOf(t);
  // the floor-hugging sheets
  for (const puff of gasOf(seed)) {
    const age = ageOf(phase, puff.off);
    if (age > puff.life) continue;
    const u = age / puff.life;
    const swell = 1 - Math.pow(1 - Math.min(1, age / 1.2), 3);
    const grow = 0.7 + 0.5 * Math.sin(Math.PI * u);
    const x = origin.x + Math.cos(puff.a) * puff.d * (1 + 0.12 * swell) + Math.sin(age * 1.7 + puff.i) * 2;
    const y = origin.y + Math.sin(puff.a) * puff.d * puff.dyK;
    const z = Math.min(LOW_Z, puff.z0 + puff.rise * swell * 0.4);
    const a = Math.sin(Math.PI * clamp(u * 1.1)) * 0.75;
    gasLump(ctx, project, { x, y, z }, puff.size * grow * (puff.layer ? 0.85 : 1), a, puff.hue, puff.layer);
  }
  // the plumes: columns of gas lifting off the sheets and twisting into ribbons
  for (const plume of plumesOf(seed)) {
    const age = ageOf(phase, plume.off);
    if (age > plume.life) continue;
    const u = age / plume.life;
    const head = plume.z0 + plume.rise * age + 10;
    const tail = Math.max(plume.z0 - 4, head - plume.len);
    const fade = Math.sin(Math.PI * clamp(u)) * 0.42;
    if (fade <= 0.02) continue;
    for (let h = tail; h <= head; h += 1.4) {
      const s = (h - tail) / Math.max(1, head - tail);
      const tw = Math.cos(h * 0.22 + age * 2.4 + plume.ph);
      const x = origin.x + plume.x + plume.amp * Math.sin(h * 0.12 + age + plume.ph) * (0.4 + s);
      const y = origin.y + plume.amp * 0.25 * Math.cos(h * 0.1 + age);
      const p = projectWorld(project, { x, y, z: h });
      const w = 0.5 + 2 * Math.abs(tw) * (1 - s * 0.5);
      for (let o = -w; o <= w; o += 1) {
        px(ctx, p.x + o, p.y, tw > 0 ? (Math.abs(o) < w * 0.5 ? MIASMA[6] : MIASMA[5]) : Math.abs(o) < w * 0.5 ? MIASMA[3] : MIASMA[2], fade * Math.sin(Math.PI * Math.min(1, s * 1.2)));
      }
    }
  }
  // specks drifting out through the gas with its flow, twinkling
  for (const speck of specksOf(seed)) {
    const age = ageOf(phase, speck.off);
    if (age > speck.life) continue;
    const u = age / speck.life;
    const x = origin.x + speck.side * (speck.d0 + age * speck.speed);
    const y = origin.y + Math.sin(age * 1.6 + speck.ph) * 3;
    const z = speck.z + Math.sin(age * 2.1 + speck.ph) * 2;
    const twinkle = 0.6 + 0.4 * Math.sin(age * 7 + speck.ph);
    const a = Math.min(1, u * 5) * Math.min(1, (1 - u) * 3) * twinkle;
    if (a < 0.1) continue;
    const p = projectWorld(project, { x, y, z });
    px(ctx, p.x, p.y, a > 0.7 ? MIASMA[7] : MIASMA[6], a);
    glowPx(ctx, p.x, p.y, 3, MIASMA[6], 0.2 * a);
  }
  // the whole cloud's inner glow riding its middle at floor level
  const pulse = 0.85 + 0.15 * Math.sin((TAU * phase) * 2);
  const p = projectWorld(project, { x: origin.x, y: origin.y, z: 4 });
  glowPx(ctx, p.x, p.y, E * 0.55, MIASMA[5], 0.1 * pulse);
  void N;
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { time } = phaseOf(t);
  const origin = originOf(options.resolveAnchor);
  const groundPoint = { x: origin.x, y: origin.y };
  const items = [];

  // ---- ground layer: the poison footprint, lobes, light pockets, bubbles ----------------------------
  items.push(groundItem("poison-cloud-footprint", groundPoint, (ctx, project) => drawFootprint(ctx, project, time, origin, seed)));

  // ---- world layer: the floor-hugging gas, the plumes, the specks -----------------------------------
  items.push(worldItem("poison-cloud-gas", groundPoint, (ctx, project) => drawGas(ctx, project, time, origin, seed)));
  return items;
}

/** Side-view original player (vendored pixelfx poison-cloud, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ duration: DURATION, footprint: E, lowZ: LOW_Z, loop: true }),
  originOf,
  phaseOf,
  lnoise,
  lobeRadius,
  gasOf,
  plumesOf,
  specksOf,
  bubblesOf,
  bubbleState,
  pocketsOf,
  palettes: Object.freeze({ poison: POISON, miasma: MIASMA, violet: VIOLET }),
  /** The gas tables' state at a loop phase (periodicity assertions). */
  gasStateAt(phase) {
    return gasOf(defaultSeed).map((puff) => {
      const age = ageOf(wrap01(phase), puff.off);
      return { i: puff.i, age: Number(age.toFixed(9)), aboveLow: puff.z0 + puff.rise <= LOW_Z };
    });
  },
});
void smooth;
void randRange;
void style;
void tabulate;