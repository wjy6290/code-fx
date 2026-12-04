// Sample — pixelfx water/whirlpool, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/water/whirlpool.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the swirl's texture is adapted from Sprite Fusion's open-source black
// hole, MIT, Hugo Duprez). Beats kept: dark water winds into a vortex, foam arms spiral in along a differentially
// wound log spiral, darkening as they are drawn down into a deep eye with a lit far rim, and flecks of foam circle
// in after them with glints winking on the foam. The 3 s loop and the 2.4 log-spiral winding are unchanged.
//
// Oblique rebuild:
//   * the vortex is a *fixed world ground field* centred on `novaOrigin` (caster feet@0), radius 60 world units;
//     the effect never reads `facing`, so all eight directions draw the same frame (asserted by the suite);
//   * the whole field is sampled in the world plane and projected through the host `project`, so the disc is a real
//     ground ellipse under the fixed camera; the eye, the foam ring round it and the lit far wall are world points,
//     not a screen-space spiral pasted over the scene;
//   * strict period: the pattern is a pure function of `loopClock(t, 3)`'s quantised phase. The spiral texture is
//     authored in the rotating frame `th + K*log(rho) + phase*TAU`, so every term is a whole number of cycles per
//     loop; the flecks and glints are re-born at fixed phases, so `frameAt(t)` and `frameAt(t + 3)` are identical.

import {
  PAL,
  TAU,
  clamp,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  linePx,
  loopClock,
  novaOrigin,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  sparkle,
  worldItem,
  wrap01,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/water/whirlpool.js";

export const id = "whirlpool";
export const name = "漩涡";
export const referenceEffectId = "pixelfx:water/whirlpool";
export const duration = 3;
export const loop = true;
export const defaultSeed = 5;
export const description =
  "固定水面点（施法者脚下）的平面漩涡：深色水流沿对数螺线卷入、泡沫臂一圈圈收进带亮远壁的深眼，泡沫碎屑顺流盘旋、反光闪动；3s 严格周期，全部为相位纯函数。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "泡沫臂成形" },
  { t: 0.75, label: "第一道泡沫卷入眼口" },
  { t: 1.3, label: "螺线纹理旋转" },
  { t: 1.85, label: "泡沫碎屑掠过" },
  { t: 2.4, label: "眼光最亮 / 远壁反光" },
  { t: 2.95, label: "接缝前的同一漩涡相位" },
]);

// ---- geometry (mirrors upstream whirlpool.js) ---------------------------------------------------
const DUR = duration;
const R = 60; // upstream R = 60 design px (the vortex radius)
const K = 2.4; // log-spiral winding
const EYE = 0.16; // eye radius as a fraction of R

const WATER = fitPalette(PAL.water, 8);

/** The fixed vortex centre: the caster's feet when the cast began. */
export function centerOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** Quantised loop phase in [0, 1) — identical for t and t + duration. */
export const phaseOf = (t) => loopClock(t, DUR).phase;

/**
 * The foam field at radius rho (0 eye .. 1 rim) and angle th: thin streaks of foam laid along a log spiral that
 * turns whole cycles per loop, dashed and brightest where the two streak sets cross — upstream `foam`.
 */
export function foamValue(rho, th, phase) {
  const s = Math.log(Math.max(rho, 0.02));
  const a = th + K * s + phase * TAU;
  const b = th + K * 1.35 * s + phase * TAU * 2;
  const one = Math.pow(0.5 + 0.5 * Math.cos(7 * a + 0.9 * Math.sin(3 * a + s * 4)), 26);
  const two = Math.pow(0.5 + 0.5 * Math.cos(11 * b + 1.3), 34) * 0.7;
  const three = Math.pow(0.5 + 0.5 * Math.cos(17 * (th + K * 0.8 * s + phase * TAU * 3)), 30) * 0.8 * Math.max(0, 1 - (rho - EYE) * 2.2);
  const dash = 0.55 + 0.45 * Math.sin(s * 22 - phase * TAU * 4 + a * 2);
  return (one + two + three) * dash;
}

/**
 * The full shade of one world offset at a phase: the eye (with its lit far wall), the foam ring round its lip,
 * and the deep water + spiral foam of the swirl. Used by `drawField` and by the acceptance suite.
 */
export function shadeOfPhase(phase, wx, wy) {
  const dx = wx / R;
  const dy = wy / R;
  const rho = Math.hypot(dx, dy);
  if (rho > 1) return { inside: false, rho, th: 0, eye: false, foamRing: false, foam: 0, intensity: 0, color: WATER[0] };
  const th = Math.atan2(dy, dx);
  if (rho < EYE) {
    // the eye: a hole down into the dark, its far wall lit, falling into black below the near lip
    const far = -dy / (rho || 1e-9);
    const wall = (rho / EYE - 0.35) / 0.65;
    let color;
    if (far > 0) color = wall > 0.8 ? (far > 0.6 ? WATER[5] : WATER[4]) : wall > 0.45 ? WATER[3] : wall > 0.15 ? WATER[2] : WATER[0];
    else color = wall > 0.85 && far > -0.5 ? WATER[2] : WATER[0];
    return { inside: true, rho, th, eye: true, foamRing: false, foam: 0, intensity: 0, color };
  }
  const k = (rho - EYE) / (1 - EYE);
  const fade = 1 - smooth(0.62, 1, k);
  const foam = foamValue(rho, th, phase);
  if (k < 0.035) {
    // the foam ring racing round the eye's lip
    const g = 0.5 + 0.5 * Math.cos(th * 9 - phase * TAU * 6);
    return { inside: true, rho, th, eye: false, foamRing: true, foam, intensity: 0, color: g > 0.7 ? "#ffffff" : g > 0.3 ? WATER[6] : WATER[4] };
  }
  const intensity = foam * fade * Math.min(1, (k - 0.08) * 4) * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, k * 1.25)));
  let color;
  if (intensity > 0.12) color = intensity > 0.75 ? "#ffffff" : intensity > 0.45 ? WATER[6] : intensity > 0.25 ? WATER[5] : WATER[4];
  else color = k < 0.25 ? WATER[0] : WATER[1];
  return { inside: true, rho, th, eye: false, foamRing: false, foam, intensity, color, k, fade };
}

/** The shade of a world offset at time t. */
export const shadeOf = (t, wx, wy) => shadeOfPhase(phaseOf(t), wx, wy);

/** The foam flecks drawn round and in along the arms (upstream `cycle(t, D, 30, ...)`). */
export function flecksAtPhase(phase, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < 30; i += 1) {
    const bornPhase = rand(S, i, 911);
    const life = randRange(S, i, 912, 1.2, 2.2);
    const age = wrap01(phase - bornPhase) * DUR;
    if (age >= life) continue;
    const u = age / life;
    const rho = 0.8 - 0.62 * u * u;
    const a0 = rand(S, i, 913) * TAU;
    const th = a0 - K * Math.log(rho);
    const ang = th - age * (1.5 + 2.2 / rho);
    const inner = Math.max(0.05, rho);
    const ang2 = ang + 0.12 / inner;
    out.push({
      i,
      age,
      life,
      u,
      rho,
      ang,
      ang2,
      x: Math.cos(ang) * rho * R,
      y: Math.sin(ang) * rho * R,
      x2: Math.cos(ang2) * rho * R,
      y2: Math.sin(ang2) * rho * R,
      fade: u > 0.85 ? Math.max(0, 1 - (u - 0.85) * 6) : 1,
    });
  }
  return out;
}
export const flecksAt = (t, seed = defaultSeed) => flecksAtPhase(phaseOf(t), seed);

/** Glints winking on the foam (upstream `cycle(t, D, 8, ...)`). */
export function glintsAtPhase(phase, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < 8; i += 1) {
    const bornPhase = rand(S, i + 40, 911);
    const life = randRange(S, i + 40, 912, 0.25, 0.45);
    const age = wrap01(phase - bornPhase) * DUR;
    if (age >= life) continue;
    const rho = 0.35 + rand(S, i + 40, 913) * 0.45;
    const th = rand(S, i + 40, 914) * TAU - age * 2.5;
    const k = Math.sin((Math.PI * age) / life);
    if (foamValue(rho, th, phase) < 0.35) continue;
    out.push({ i, age, life, rho, th, k, x: Math.cos(th) * rho * R, y: Math.sin(th) * rho * R });
  }
  return out;
}
export const glintsAt = (t, seed = defaultSeed) => glintsAtPhase(phaseOf(t), seed);

// ---- drawing ------------------------------------------------------------------------------------

/** The whole vortex field: one projected world sample per cell, its colour chosen by the spiral shade. */
function drawField(ctx, project, site, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (let wy = -R; wy <= R; wy += 2) {
    for (let wx = -R; wx <= R; wx += 2) {
      const st = shadeOfPhase(phase, wx, wy);
      if (!st.inside) continue;
      const edge = 1 - smooth(0.84, 1, st.rho);
      if (edge <= 0.04) continue;
      if (edge < 0.97 && rand(S, Math.round(wx) * 3, Math.round(wy) * 5, 1) >= edge) continue; // soft rim dither
      const p = projectWorld(project, { x: site.x + wx, y: site.y + wy, z: 0 });
      px(ctx, p.x, p.y, st.color, 1);
      // foam bright spots catch a little light (kept sparse so the effect stays cheap)
      if (st.intensity > 0.62 && rand(S, Math.round(wx), Math.round(wy), 2) > 0.72) {
        glowPx(ctx, p.x, p.y, 3, WATER[5], 0.14);
      }
    }
  }
  // the cool sheen on the swirl and the glow off the eye's lit rim (upstream `p.glow` calls)
  const c = projectWorld(project, { x: site.x, y: site.y, z: 0 });
  glowPx(ctx, c.x, c.y, R * 0.9, WATER[4], 0.16);
  glowPx(ctx, c.x, c.y, R * EYE * 1.6 + 6, WATER[5], 0.24);
  glowPx(ctx, c.x, c.y - R * EYE * 0.55, 14, WATER[5], 0.3);
}

/** Foam flecks drawn in along the arms, each a short streak along its own path. */
function drawFlecks(ctx, project, site, phase, seed) {
  for (const fleck of flecksAtPhase(phase, seed)) {
    if (fleck.fade <= 0.05) continue;
    const p = projectWorld(project, { x: site.x + fleck.x, y: site.y + fleck.y, z: 0.4 });
    const q = projectWorld(project, { x: site.x + fleck.x2, y: site.y + fleck.y2, z: 0.4 });
    const col = fleck.u < 0.2 ? WATER[5] : fleck.u < 0.6 ? "#ffffff" : WATER[6];
    linePx(ctx, q.x, q.y, p.x, p.y, col, 0.9 * fleck.fade);
    if (fleck.u < 0.3) glowPx(ctx, p.x, p.y, 3, WATER[5], 0.2 * fleck.fade);
  }
}

/** Glints winking on the foam. */
function drawGlints(ctx, project, site, phase, seed) {
  for (const glint of glintsAtPhase(phase, seed)) {
    const p = projectWorld(project, { x: site.x + glint.x, y: site.y + glint.y, z: 0.5 });
    sparkle(ctx, p.x, p.y, 1, "#ffffff", WATER[6], 0.9 * glint.k);
    if (glint.k > 0.55) {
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
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + 3))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const phase = phaseOf(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = centerOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  // the water outside the vortex: a dark seep ring so the vortex does not float on bare ground
  const items = [
    groundItem("whirlpool-water", groundPoint, (ctx, project) => {
      groundDisc(ctx, project, site, R * 1.12, {
        step: 3,
        alphaAt: (u, wx, wy) => (1 - u) * 0.5,
        colorAt: (u, wx, wy) => (rand(sanitizeSeed(seed, defaultSeed), Math.round(wx), Math.round(wy), 9) > 0.8 ? WATER[2] : WATER[1]),
      });
    }),
    groundItem("whirlpool-field", groundPoint, (ctx, project) => drawField(ctx, project, site, phase, seed)),
  ];
  // flecks and glints in the world layer so they can be isolated/asserted (they are flat on the water)
  items.push(worldItem("whirlpool-flecks", groundPoint, (ctx, project) => drawFlecks(ctx, project, site, phase, seed)));
  items.push(worldItem("whirlpool-glints", groundPoint, (ctx, project) => drawGlints(ctx, project, site, phase, seed)));
  return items;
}

/** Side-view original player (vendored pixelfx water/whirlpool, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ duration: DUR, radius: R, winding: K, eye: EYE, flecks: 30, glints: 8 }),
  phaseOf,
  centerOf,
  foamValue,
  shadeOf,
  shadeOfPhase,
  flecksAt,
  flecksAtPhase,
  glintsAt,
  glintsAtPhase,
});