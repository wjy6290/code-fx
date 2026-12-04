// Sample — pixelfx water/ripples, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/water/ripples.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a drop plinks on still dark water and rings spread out
// across it; the swell of each ring is shaded so it reads as a wave catching the light from the far left, the
// crests glint, each ring starts with a white fleck and a bead thrown up and back down, and the rings fade into
// the calm. The upstream 2 s loop, 0.5 s birth spacing, 2 s ring life and 60 px max radius are unchanged.
//
// Oblique rebuild:
//   * the water is a *fixed world patch* centred on `novaOrigin` (caster feet@0), radius 64 world units; the effect
//     never reads `facing`, so all eight directions draw the same frame (asserted by the suite);
//   * the surface shading is a world-plane sample: every sampled world cell's brightness comes from the summed
//     slope of the four rings alive at that phase (upstream `surface`), then the cell is projected through the
//     host `project` — the rings are real projected world circles, not squashed screen ellipses;
//   * ring halves are split by ground depth: the far half of every ring is one world item anchored behind the
//     caster, the near half is another anchored in front, so the host's depth sort occludes the water surface
//     correctly around the actor standing in it;
//   * strict period: everything is derived from `loopClock(t, 2)`'s quantised phase. Each ring's age is
//     `wrap01(phase - bornPhase) * duration`, so `frameAt(t)` and `frameAt(t + 2)` are bit-identical and the seam
//     is just another instant of the same spreading rings.

import {
  PAL,
  TAU,
  clamp,
  ease,
  fitPalette,
  glowPx,
  groundItem,
  loopClock,
  novaOrigin,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  worldItem,
  wrap01,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/water/ripples.js";

export const id = "ripples";
export const name = "水面涟漪";
export const referenceEffectId = "pixelfx:water/ripples";
export const duration = 2;
export const loop = true;
export const defaultSeed = 2;
export const description =
  "固定水面点（施法者脚下）：每 0.5s 一颗水滴落点起涟漪，2s 生命内向外扩散；波峰朝光的一面提亮、背光面压深，圈与圈交叠拍打，近半圈更亮并带闪光；2s 严格周期、纯相位函数无逐帧状态。";

export const keyframes = Object.freeze([
  { t: 0.08, label: "水滴落点 / 白点与弹珠" },
  { t: 0.35, label: "首圈推开水面" },
  { t: 0.8, label: "两圈交叠拍打" },
  { t: 1.15, label: "波峰闪烁 / 近半圈提亮" },
  { t: 1.6, label: "外圈渐弱" },
  { t: 1.95, label: "接缝前的最后一圈" },
]);

// ---- timeline / geometry (seconds, world units) -------------------------------------------------
const DUR = duration;
const EVERY = 0.5; // a drop plinks every 0.5 s (upstream EVERY)
const LIFE = 2; // a ring lives a whole 2 s cycle (upstream LIFE)
const RMAX = 60; // upstream RMAX = 60 design px
const PATCH = 64; // the dark water patch radius (upstream PATCH)
const SY = 0.55; // the fixed camera's ground-depth scale, used only for the light-direction weighting
const Z = 1 / 0.85; // world z per upstream design px of height
const BEAD_V = 90 * Z; // upstream bead: 90 px/s up, 700 px/s^2 down
const BEAD_G = 700 * Z;

const WATER = fitPalette(PAL.water, 8);

/** The fixed water point: the caster's feet when the cast began. */
export function centerOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** Quantised loop phase in [0, 1) — the same float for t and t + duration. */
export const phaseOf = (t) => loopClock(t, DUR).phase;

// ---- ring maths (mirrors upstream `radius` / `power`) --------------------------------------------

/** A ring's radius at its age a: fast out, slowing — upstream `radius`. */
export function radius(a) {
  return 2 + (RMAX - 2) * ease.outCubic(clamp(a / LIFE));
}
/** A ring's strength at its age — upstream `power`. */
export function power(a) {
  return Math.pow(1 - clamp(a / LIFE), 1.5) * Math.min(1, clamp(a / 0.08));
}

/** The rings alive at a loop phase, newest first (mirrors upstream `alive`). */
export function ringsAtPhase(phase) {
  const out = [];
  for (let k = 0; k * EVERY < LIFE; k += 1) {
    const bornPhase = (k * EVERY) / DUR;
    const age = wrap01(phase - bornPhase) * DUR;
    out.push({ k, bornPhase, age, radius: radius(age), power: power(age) });
  }
  return out;
}

/** The rings alive at effect-local time t (pure; same float for t and t + duration). */
export function ringsAt(t) {
  return ringsAtPhase(phaseOf(t));
}

/** The bead thrown up at a ring's birth: height a after the hit (upstream: 90a - .5*700a^2 px). */
export function beadHeight(a) {
  return BEAD_V * a - 0.5 * BEAD_G * a * a;
}

/**
 * The surface shading at a world offset (wx, wy) from the centre: the summed slope of every ring whose swell
 * reaches this cell (upstream `surface`), the surface normal's light face, and the resulting brightness.
 */
export function surfaceAtPhase(phase, wx, wy) {
  const rings = ringsAtPhase(phase);
  const r = Math.hypot(wx, wy);
  if (r > PATCH) return { r, slope: 0, face: 0, bright: 0, dark: 0 };
  let slope = 0;
  for (const ring of rings) {
    const w = 3 + ring.age * 2.2;
    const d = r - ring.radius;
    if (d > 2.2 * w || d < -2.2 * w) continue;
    slope += ring.power * Math.exp(-((d / w) ** 2)) * -Math.sin(d * 1.15) * 1.15;
  }
  // light comes from the back-left: the side of a swell facing it catches the light, the other goes dark
  const face = slope * ((0.55 * wx + 0.84 * wy) / Math.max(1, r));
  const bright = face > 0.18 ? Math.min(1, (face - 0.18) * 2.2) : 0;
  const dark = face < -0.25 ? Math.min(1, (-face - 0.25) * 2) : 0;
  return { r, slope, face, bright, dark };
}

/** Surface shading at a time t (used by the suite). */
export const surfaceAt = (t, wx, wy) => surfaceAtPhase(phaseOf(t), wx, wy);

/** Glints riding the near crests: 10 per cycle with fixed birth phases/lives (upstream `cycle(t, D, 10, ...)`). */
export function glintsAtPhase(phase, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const rings = ringsAtPhase(phase);
  const out = [];
  for (let i = 0; i < 10; i += 1) {
    const bornPhase = rand(S, i, 911);
    const life = randRange(S, i, 912, 0.25, 0.45);
    const age = wrap01(phase - bornPhase) * DUR;
    if (age >= life) continue;
    const ringIndex = Math.floor(rand(S, i, 913) * rings.length);
    const ring = rings[ringIndex];
    if (!ring || ring.power < 0.15 || ring.radius < 6) continue;
    const angle = 0.3 + rand(S, i, 914) * (Math.PI - 0.6); // only the near half
    const k = Math.sin((Math.PI * age) / life) * ring.power;
    out.push({ i, age, life, k, angle, radius: ring.radius, x: Math.cos(angle) * ring.radius, y: Math.sin(angle) * ring.radius });
  }
  return out;
}
/** Glints at time t. */
export const glintsAt = (t, seed = defaultSeed) => glintsAtPhase(phaseOf(t), seed);

// ---- drawing ------------------------------------------------------------------------------------

/** The dark water patch + its swell shading, sampled in the world plane and projected cell by cell. */
function drawSurface(ctx, project, site, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (let wy = -PATCH; wy <= PATCH; wy += 2) {
    for (let wx = -PATCH; wx <= PATCH; wx += 2) {
      const r = Math.hypot(wx, wy);
      if (r > PATCH) continue;
      const edge = 1 - smooth(0.6, 1, r / PATCH);
      if (edge <= 0.02) continue;
      const st = surfaceAtPhase(phase, wx, wy);
      let col;
      let a;
      if (st.bright > 0 || st.dark > 0) {
        if (st.bright > 0) {
          col = st.face > 0.6 ? WATER[5] : WATER[4];
          a = st.bright * edge;
        } else {
          col = WATER[0];
          a = st.dark * 0.9 * edge;
        }
      } else {
        const n = rand(S, Math.round(wx), Math.round(wy), 5);
        col = n > 0.78 ? WATER[2] : WATER[1];
        a = 0.62 * edge;
      }
      if (a < 0.04) continue;
      if (a < 0.97 && rand(S, Math.round(wx) * 3, Math.round(wy) * 5, 6) >= a) continue; // pixel-art dither
      const p = projectWorld(project, { x: site.x + wx, y: site.y + wy, z: 0 });
      px(ctx, p.x, p.y, col, 1);
    }
  }
}

/** One half of one ring: a wobbling projected world circle whose crest breaks into dashes as it weakens. */
function drawRingHalf(ctx, project, site, ring, age, index, half, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = 0.85 * ring.power;
  if (k <= 0.02 || ring.radius < 2.4) return;
  for (let j = 0; j < 2; j += 1) {
    const rr = ring.radius - j * (3 + age * 1.4);
    if (rr < 2.4) break;
    const kj = k * (1 - j * 0.42);
    const n = Math.max(18, Math.ceil(rr * TAU * 1.3));
    const need = 1.15 - 2.3 * Math.min(1, kj * 1.25);
    const wob = 0.4 + age * 1.1;
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * TAU;
      const s = Math.sin(a);
      const near = s > 0;
      if (half > 0 && !near) continue;
      if (half < 0 && near) continue;
      // deterministic pseudo-noise for the dashes (fixed per ring/angle, so the crest pattern is loop-stable)
      const nse = rand(S, index * 41 + i, j * 5 + 3) * 0.65 + rand(S, index * 41 + i, j * 5 + 8) * 0.35;
      if (nse < need) continue;
      const lit = kj * (near ? 1 : 0.7) * (0.88 - 0.12 * Math.cos(a));
      const ro = rr + wob * Math.sin(a * 2.6 + index * 1.9);
      const p = projectWorld(project, { x: site.x + Math.cos(a) * ro, y: site.y + Math.sin(a) * ro, z: 0.2 });
      const col = age < 0.14 && near && j === 0 ? "#ffffff" : lit > 0.7 ? WATER[6] : lit > 0.38 ? WATER[5] : WATER[4];
      px(ctx, p.x, p.y, col, Math.min(1, 0.55 + lit * 0.6));
      if (j === 0 && lit > 0.3) glowPx(ctx, p.x, p.y, 3, WATER[4], 0.16 * lit);
    }
  }
}

/** The birth of the newest ring: a white fleck, a bead thrown up and back down, a cool light on the water. */
function drawBirth(ctx, project, site, phase) {
  for (const ring of ringsAtPhase(phase)) {
    if (ring.age >= 0.08) continue;
    const p = projectWorld(project, { x: site.x, y: site.y, z: 0.2 });
    if (ring.age < 0.08) {
      px(ctx, p.x, p.y, "#ffffff", 1);
      px(ctx, p.x - 1, p.y, WATER[6], 0.9);
      px(ctx, p.x + 1, p.y, WATER[6], 0.9);
      glowPx(ctx, p.x, p.y, 8, WATER[5], 0.5 * (1 - ring.age / 0.08));
    }
    const b = ring.age - 0.04;
    if (b > 0) {
      const h = beadHeight(b);
      if (h > 0) {
        const q = projectWorld(project, { x: site.x, y: site.y, z: h });
        px(ctx, q.x, q.y, "#ffffff", 1);
        px(ctx, q.x, q.y + 1, WATER[5], 0.9);
      }
    }
  }
}

/** Near-half glints winking on the crests. */
function drawGlints(ctx, project, site, phase, seed) {
  for (const glint of glintsAtPhase(phase, seed)) {
    if (glint.k < 0.15) continue;
    const p = projectWorld(project, { x: site.x + glint.x, y: site.y + glint.y, z: 0.4 });
    px(ctx, p.x, p.y, "#ffffff", 1);
    if (glint.k > 0.5) {
      px(ctx, p.x + 1, p.y, WATER[6], 0.9);
      px(ctx, p.x - 1, p.y, WATER[6], 0.9);
      px(ctx, p.x, p.y + 1, WATER[6], 0.9);
      px(ctx, p.x, p.y - 1, WATER[6], 0.9);
    }
    glowPx(ctx, p.x, p.y, 5, WATER[5], 0.4 * glint.k);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + 2))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const phase = phaseOf(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = centerOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const rings = ringsAtPhase(phase);
  const items = [];

  // ---- ground layer: the dark water and its swell shading ------------------------------------------
  items.push(groundItem("ripples-water", groundPoint, (ctx, project) => drawSurface(ctx, project, site, phase, seed)));
  // the cool light the disturbed water keeps
  items.push(
    groundItem("ripples-light", groundPoint, (ctx, project) => {
      const p = projectWorld(project, { x: site.x, y: site.y, z: 0.2 });
      const k = 1 - smooth(0, 1.6, rings[0] ? rings[0].age : 0);
      glowPx(ctx, p.x, p.y, 40, WATER[4], 0.1);
      glowPx(ctx, p.x, p.y, 14, WATER[5], 0.1 * (0.4 + 0.6 * k));
    }),
  );

  // ---- world layer: the far ring halves (behind the actor) ... ------------------------------------
  items.push(
    worldItem("ripples-far", { x: site.x, y: site.y - PATCH * 0.6 }, (ctx, project) => {
      for (const ring of rings) drawRingHalf(ctx, project, site, ring, ring.age, ring.k + 1, -1, seed);
    }),
  );
  // ... and the near ring halves + birth flecks + glints (in front of the actor standing in the water)
  items.push(
    worldItem("ripples-near", { x: site.x, y: site.y + PATCH * 0.6 }, (ctx, project) => {
      for (const ring of rings) drawRingHalf(ctx, project, site, ring, ring.age, ring.k + 1, 1, seed);
      drawBirth(ctx, project, site, phase);
      drawGlints(ctx, project, site, phase, seed);
    }),
  );
  return items;
}

/** Side-view original player (vendored pixelfx water/ripples, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg,
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, every: EVERY, life: LIFE, rmax: RMAX, patch: PATCH, groundScale: SY, beadV: BEAD_V, beadG: BEAD_G }),
  phaseOf,
  centerOf,
  radius,
  power,
  ringsAt,
  ringsAtPhase,
  beadHeight,
  surfaceAt,
  surfaceAtPhase,
  glintsAt,
  glintsAtPhase,
});