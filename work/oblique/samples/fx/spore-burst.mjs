// Sample — pixelfx nature/spore-burst, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/spore-burst.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the lumpy cloud and floating motes are adapted there from Sprite
// Fusion's poison, MIT). Beats kept: a toadstool pushes up out of the ground, swells and trembles while its gills
// glow, then squashes flat and puffs a lumpy cloud of glowing spores that billows up, drifts down twinkling and
// settles as spore stains while the toadstool sinks back into the floor.
//
// Oblique rebuild:
//   * the toadstool stands on the caster's `feet@0` ground point and keeps a real height z: the stem is stacked
//     world-height rows, the cap is a stack of horizontal projected discs (a real mushroom cap above the floor, not
//     a screen sprite), the gills glow on the cap underside and the spots sit on the cap;
//   * the spore cloud is made of closed-form gas lumps (rise, drift, swell, thin) plus glowing motes that arc and
//     settle with z exactly 0; the ground spore stains are projected world patches;
//   * the squash/stretch at the puff is a closed-form envelope of time (the hero frame reads clearly);
//   * one-shot identity preserved: 3.2 s, empty at/after the duration, the drifting spores and stains keep the tail
//     readable.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundPuddle,
  groundRing,
  noiseFor,
  novaOrigin,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  sparkle,
  style,
  tabulate,
  worldGlowColumn,
  worldItem,
  xScaleOf,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/nature/spore-burst.js";

export const id = "spore-burst";
export const name = "孢子爆发";
export const referenceEffectId = "pixelfx:nature/spore-burst";
export const duration = 3.2;
export const loop = false;
export const defaultSeed = 9;
export const description =
  "施法者地面：毒菇从土里挤出、鼓起并颤抖（菌褶发光）→ 0.8s 被压扁并噗出一团发光孢子云（孢子真实 z 上升、飘散、飘落并落地成菌斑）→ 2.15s 蘑菇下沉，孢子与菌斑余韵收尾。";

export const keyframes = Object.freeze([
  { t: 0.14, label: "毒菇挤出地面" },
  { t: 0.34, label: "菌盖撑开 / 菌褶发光" },
  { t: 0.66, label: "鼓起颤抖（蓄力）" },
  { t: 0.8, label: "压扁喷出孢子云" },
  { t: 1.3, label: "孢子云升起" },
  { t: 2.15, label: "蘑菇下沉 / 孢子飘落" },
  { t: 2.9, label: "菌斑与余孢" },
]);

// ---- timeline (seconds; mirrors upstream spore-burst.js) --------------------------------------------
const GROW = 0.32; // the toadstool pushes up
const PUFF = 0.8; // it squashes and puffs the cloud
const SINK = 2.15; // it sinks back
const SINK_TIME = 0.45;
const DURATION = 3.2;
const H = 20; // stem + cap height (world units)
const CAP_R = 14; // cap radius
const CAP_H = 8; // cap dome height
const G = 55; // world units / s^2 for the slow-falling spores

const SPORE = fitPalette(PAL.poison, 8);
const CAP = fitPalette(["#1a0c1e", "#3a1438", "#62204e", "#8e3462", "#bc5276", "#e88a96"], 6);
const STEM = fitPalette(["#2a2230", "#5a4e5e", "#9a8e98", "#d8ccd0", "#f6eeee"], 5);
const SPOTS = Object.freeze([
  [-0.45, 0.45, 1.4],
  [0.1, 0.72, 1.8],
  [0.55, 0.38, 1.2],
  [-0.12, 0.25, 1],
  [0.3, 0.12, 0.9],
  [-0.7, 0.16, 0.8],
]);

/** The AoE origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** Growth envelope (0..~1.1): outBack push-up, then sink back under the floor after SINK. */
export function growthAt(t) {
  return ease.outBack(clamp(t / GROW), 1.6) * (1 - ease.inCubic(clamp((t - SINK) / SINK_TIME)));
}

/** Charge amount 0..1 (gills brighten as it strains before the puff). */
export const chargeAt = (t) => smooth(GROW, PUFF, t);

/** Squash/stretch of the toadstool: `[widthShare, heightShare]`. */
export function shapeAt(t) {
  if (t < PUFF) {
    const k = chargeAt(t);
    const j = Math.sin(t * 70) * 0.04 * k;
    return [1 + 0.28 * k + j, 1 + 0.22 * k - j];
  }
  const e = t - PUFF;
  const sp = Math.exp(-e * 7) * Math.cos(e * 26);
  return [1 + 0.25 * sp, 1 - 0.35 * sp];
}

/** Gill glow 0..1 (bright while charging, a flash at the puff, then gone). */
export function gillGlowAt(t) {
  const charge = chargeAt(t);
  return t < PUFF ? charge * (0.75 + 0.25 * Math.sin(t * (20 + 30 * charge))) : Math.max(0, 1 - (t - PUFF) * 1.5);
}

/** The cap top world height at t (a real z the assertions can check). */
export const capBaseZ = (t) => H * Math.max(0, growthAt(t));

/** The spore cloud lumps: they billow up and out of the cap, swelling and thinning. */
export function gasOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 30, 41, (r, i) => {
    const a = -Math.PI / 2 + r.range(-1.25, 1.25);
    const sp = r.range(15, 95);
    return {
      i,
      born: PUFF + r.range(0, 0.1),
      x0: r.range(-8, 8),
      y0: r.range(-5, 5),
      z0: H * 0.85 + r.range(-4, 6),
      vx: Math.cos(a) * sp * 1.2,
      vy: Math.sin(a) * sp,
      vz: r.range(10, 46),
      rise: r.range(4, 12),
      life: r.range(1.3, 2.1),
      size: r.range(3.5, 6),
    };
  });
}

/** Glowing spores: arcing motes with real z that land with z exactly 0 (they become stains). */
export function sporesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 44, 61, (r, i) => {
    const a = -Math.PI / 2 + r.range(-1.35, 1.35);
    const sp = r.range(20, 100);
    const mote = r.range(0, 1) < 0.5;
    const k = mote ? 0.35 : 0.7;
    const body = ballistic(PUFF + r.range(0.02, 0.18) + (i % 5 === 0 ? r.range(0.5, 1.1) : 0), {
      x0: r.range(-5, 5),
      y0: r.range(-3, 3),
      z0: H * 0.9 + r.range(-2, 4),
      vx: Math.cos(a) * sp * k,
      vy: Math.sin(a) * sp * k * 0.7,
      vz: r.range(8, 46) * (mote ? 0.7 : 1),
      g: G,
    });
    return { i, mote, body, life: r.range(1.05, 2.05), size: r.range(0.6, 1.5) };
  });
}

/** Charging wisps: spores gathering toward the gills before the burst. */
export function wispsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 14, 81, (r, i) => ({
    i,
    a: r.range(Math.PI * 1.05, Math.PI * 1.95),
    d: r.range(20, 38),
    born: GROW + r.range(0, PUFF - GROW - 0.06),
    life: r.range(0.2, 0.3),
  }));
}

// ---- drawing --------------------------------------------------------------------------------------

/** The ground layer: the charge ring while it strains, then the spore stains and settling dust. */
function drawGround(ctx, project, t, origin, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const g = growthAt(t);
  const charge = chargeAt(t);
  // the first frame: the soil is already stirring where the toadstool will push up
  if (g < 0.12) {
    const k = clamp(t / 0.18);
    const p = projectWorld(project, origin);
    glowPx(ctx, p.x, p.y, 5 + 8 * k, SPORE[3], 0.2 + 0.2 * k);
    groundDisc(ctx, project, origin, 2 + 4 * k, { step: 2, alphaAt: (u) => 0.4 * (1 - u), colorAt: () => SPORE[1] });
  }
  // the ring of light round the toadstool while it charges (dies away after the puff)
  const ringK = charge * (1 - smooth(PUFF + 0.2, PUFF + 1.2, t));
  if (ringK > 0.02) {
    groundDisc(ctx, project, origin, 22, {
      step: 3,
      alphaAt: (u) => 0.22 * ringK * (1 - u),
      colorAt: (u) => (u < 0.45 ? SPORE[5] : SPORE[4]),
    });
    groundRing(ctx, project, origin, { radius: 12 + 6 * ringK, color: SPORE[5], alpha: 0.45 * ringK, segments: 34 });
    const p = projectWorld(project, origin);
    glowPx(ctx, p.x, p.y, 14, SPORE[4], 0.25 * ringK);
  }
  // after the puff: the spore stains where the spores settled
  if (t > PUFF + 0.4) {
    const fade = 0.14 + 0.86 * (1 - smooth(DURATION - 0.9, DURATION - 0.1, t));
    groundPuddle(ctx, project, origin, 12 + 6 * smooth(PUFF, PUFF + 1.2, t), SPORE, {
      phase: (t / DURATION) % 1,
      alpha: 0.5 * fade,
      seed: seed + 3,
      bubbles: 0,
      t,
      thin: 0.4,
    });
    for (const spore of sporesOf(seed)) {
      if (t < spore.body.landT) continue;
      const age = t - spore.body.landT;
      const k = 1 - smooth(1.2, 2, age);
      if (k <= 0.02) continue;
      const rest = spore.body.groundAt(t);
      const p = projectWorld(project, { x: rest.x, y: rest.y, z: 0.3 });
      const col = age < 0.15 ? SPORE[7] : age < 0.5 ? SPORE[6] : age < 0.9 ? SPORE[4] : SPORE[2];
      px(ctx, p.x, p.y, col, k * fade);
      if (age < 0.5) glowPx(ctx, p.x, p.y, 4, SPORE[5], 0.24 * (1 - age / 0.5));
    }
    // a faint mycelium glow under the cap
    const p = projectWorld(project, origin);
    glowPx(ctx, p.x, p.y, 12, SPORE[4], 0.14 * fade);
  }
}

/** Draw the toadstool: stem rows, glowing gills, the stacked-disc dome cap with its spots. */
function drawToadstool(ctx, project, t, origin, seed) {
  const g = growthAt(t);
  if (g < 0.05) return;
  const [sx, sy] = shapeAt(t);
  const glow = gillGlowAt(t);
  const baseZ = 0;
  const stemTop = baseZ + H * g * 0.62;
  const capR = CAP_R * sx * Math.max(0.1, Math.min(1.2, g)) * (0.6 + 0.4 * Math.min(1, g));
  const capH = CAP_H * sy * Math.max(0.1, Math.min(1.2, g));
  const xScale = xScaleOf(project);
  // stem: world-height rows with a lit left edge and a darker right
  const stemRows = Math.max(3, Math.round((stemTop - baseZ) / 1.2));
  for (let r = 0; r <= stemRows; r += 1) {
    const u = r / stemRows;
    const z = baseZ + (stemTop - baseZ) * u;
    const p = projectWorld(project, { x: origin.x, y: origin.y, z });
    const halfW = (3.2 + u * 1.1) * xScale;
    style(ctx, STEM[3], 1);
    ctx.fillRect(Math.round(p.x - halfW), Math.round(p.y), Math.max(1, Math.round(halfW * 0.55)), 1);
    style(ctx, STEM[2], 1);
    ctx.fillRect(Math.round(p.x + halfW * 0.05), Math.round(p.y), Math.max(1, Math.round(halfW * 0.55)), 1);
    style(ctx, STEM[1], 1);
    ctx.fillRect(Math.round(p.x + halfW * 0.62), Math.round(p.y), Math.max(1, Math.round(halfW * 0.4)), 1);
    if (r === Math.round(stemRows * 0.3)) {
      // the frilled ring
      style(ctx, STEM[1], 0.9);
      ctx.fillRect(Math.round(p.x - halfW - 3), Math.round(p.y), Math.max(1, Math.round(halfW * 2 + 6)), 1);
    }
  }
  // gills: a glowing underside disc at the cap base
  const gillZ = stemTop + 0.4;
  const gillP = projectWorld(project, { x: origin.x, y: origin.y, z: gillZ });
  groundDisc(ctx, project, origin, Math.max(1, capR * 0.95), {
    step: 2,
    z: gillZ,
    alphaAt: (u) => 0.9 * Math.min(1, 0.5 + glow) * (u < 0.95 ? 1 : 0.4),
    colorAt: (u) => (u < 0.4 ? SPORE[0] : Math.round(u * 10) % 2 === 0 ? STEM[2] : STEM[3]),
  });
  if (glow > 0.05) {
    groundDisc(ctx, project, origin, Math.max(1, capR * 0.9), {
      step: 2,
      z: gillZ,
      alphaAt: (u) => 0.8 * glow * (0.4 + 0.6 * (1 - u)),
      colorAt: (u) => (u < 0.5 ? SPORE[7] : SPORE[5]),
    });
    glowPx(ctx, gillP.x, gillP.y, Math.round(capR * 1.5 + 6), SPORE[5], 0.45 * glow);
  }
  // the cap: stacked horizontal discs = a real 3D dome above the ground
  const layers = Math.max(3, Math.round(capH / 1.3));
  for (let k = 0; k <= layers; k += 1) {
    const u = k / layers;
    const z = gillZ + capH * u;
    const rr = Math.max(0.6, capR * Math.sqrt(Math.max(0, 1 - u * u)));
    groundDisc(ctx, project, origin, rr, {
      step: Math.max(1, Math.round(rr / 7)),
      z,
      alphaAt: (du, wx, wy) => {
        if (k === 0) {
          // the curled lip: a dark rim
          return du > 0.9 ? 0.9 : 0.85;
        }
        // spots on the upper cap
        let spot = false;
        for (const [sx0, sy0, sr] of SPOTS) {
          const ex = (wx / capR - sx0) * capR;
          const ey = (wy / capR - sy0) * capR;
          if (ex * ex + ey * ey * 1.6 < sr * sr * g * g && u > 0.45) spot = true;
        }
        if (spot) return 0.95;
        return du > 0.94 ? 0.85 : 0.95;
      },
      colorAt: (du, wx, wy) => {
        let spot = false;
        for (const [sx0, sy0, sr] of SPOTS) {
          const ex = (wx / capR - sx0) * capR;
          const ey = (wy / capR - sy0) * capR;
          if (ex * ex + ey * ey * 1.6 < sr * sr * g * g && u > 0.45) spot = true;
        }
        if (spot) return u > 0.75 ? STEM[4] : STEM[3];
        if (du > 0.94) return CAP[0];
        if (u < 0.25) return CAP[1];
        // lit from the upper left: the -x side is brighter
        const side = wx < -capR * 0.2 ? 5 : wx > capR * 0.35 ? 3 : 4;
        return CAP[Math.min(CAP.length - 1, side - (u < 0.5 ? 1 : 0))];
      },
    });
  }
  // a small highlight pixel at the cap's upper left
  const hl = projectWorld(project, { x: origin.x - capR * 0.45, y: origin.y - capR * 0.3, z: gillZ + capH * 0.8 });
  px(ctx, hl.x, hl.y, SPORE[7], 0.9);
  // trembling shake while it strains (visible jitter of the whole cap)
  if (t > GROW && t < PUFF) {
    const k = chargeAt(t);
    const jx = Math.sin(t * 70) * 1.2 * k;
    const p = projectWorld(project, { x: origin.x, y: origin.y, z: gillZ + capH });
    px(ctx, p.x + Math.round(jx), p.y, CAP[5], 0.8 * k);
  }
  void seed;
}

/** The hero flash + the charging wisps drawn in the air. */
function drawChargeAir(ctx, project, t, origin, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  // wisps of spores gathering toward the gills
  for (const wisp of wispsOf(seed)) {
    const age = t - wisp.born;
    if (age < 0 || age > wisp.life) continue;
    const u = age / wisp.life;
    const d = wisp.d * (1 - u);
    const wp = { x: origin.x + Math.cos(wisp.a) * d, y: origin.y + Math.sin(wisp.a) * d * 0.7, z: H * 0.55 + (1 - u) * 8 };
    const p = projectWorld(project, wp);
    px(ctx, p.x, p.y, SPORE[5], 0.7 * (1 - u));
  }
  // the puff flash: a white-teal sparkle at the cap
  const e = t - PUFF;
  if (e >= 0 && e < 0.16) {
    const k = 1 - e / 0.16;
    const p = projectWorld(project, { x: origin.x, y: origin.y, z: H * 0.9 });
    glowPx(ctx, p.x, p.y, 22, SPORE[5], 0.5 * k);
    sparkle(ctx, p.x, p.y, Math.round(3 + 5 * k), SPORE[7], SPORE[5], 0.9 * k);
    px(ctx, p.x, p.y, "#ffffff", k);
    // a short puff of real-z light off the cap
    worldGlowColumn(ctx, project, origin, { z0: H * 0.7, z1: H * 0.7 + 12 * (1 - k), radius: 2.4, color: SPORE[6], alpha: 0.35 * k, rows: 6 });
  }
  void S;
}

/** The spore cloud + the glowing motes (real z, drifting, settling). */
function drawSpores(ctx, project, t, origin, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  // lumpy gas: rising, swelling, thinning
  for (const puff of gasOf(seed)) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const swell = 1 - Math.pow(1 - Math.min(1, age / 1.2), 3);
    const wp = {
      x: origin.x + puff.x0 + (puff.vx / 3.6) * (1 - Math.exp(-age * 2.2)) + Math.sin(age * 1.7 + puff.i) * 2.5 * Math.min(1, age),
      y: origin.y + puff.y0 + (puff.vy / 3.4) * (1 - Math.exp(-age * 2.2)),
      z: Math.max(0.6, puff.z0 + puff.rise * age),
    };
    const r = puff.size * (0.75 + swell * 0.8);
    const a = Math.min(1, age / 0.15) * (1 - clamp((u - 0.4) / 0.6)) * 0.5;
    if (a < 0.02) continue;
    const p = projectWorld(project, wp);
    disc(ctx, p.x, p.y + r * 0.2, r, SPORE[2], a * 0.5);
    disc(ctx, p.x, p.y, r * 0.85, SPORE[3], a * 0.6);
    disc(ctx, p.x - r * 0.2, p.y - r * 0.3, r * 0.45, SPORE[5], a * 0.5);
    if (u < 0.5) px(ctx, p.x - Math.round(r * 0.3), p.y - Math.round(r * 0.5), SPORE[7], a * 0.6);
  }
  // the cloud glows from within: a soft light riding its middle
  let cx = 0;
  let cy = 0;
  let cz = 0;
  let n = 0;
  for (const puff of gasOf(seed)) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const a = Math.min(1, age / 0.15) * (1 - clamp((u - 0.4) / 0.6));
    if (a <= 0.02) continue;
    cx += origin.x + puff.x0 + (puff.vx / 3.6) * (1 - Math.exp(-age * 2.2));
    cy += origin.y + puff.y0 + (puff.vy / 3.4) * (1 - Math.exp(-age * 2.2));
    cz += puff.z0 + puff.rise * age;
    n += a;
  }
  if (n > 0.2) {
    const p = projectWorld(project, { x: cx / Math.max(1, n), y: cy / Math.max(1, n), z: cz / Math.max(1, n) });
    glowPx(ctx, p.x, p.y, 26, SPORE[5], Math.min(0.3, 0.03 * n));
  }
  // glowing spores: arcing motes that settle (z exactly 0 once landed)
  for (const spore of sporesOf(seed)) {
    const age = t - spore.body.born;
    if (age < 0 || age > spore.life) continue;
    const z = spore.body.zAt(t);
    const pos = spore.body.groundAt(t);
    const u = clamp(age / spore.life);
    const alpha = Math.min(1, (spore.life - age) / 0.2);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.3, z) });
    const col = u < 0.25 ? SPORE[7] : u < 0.6 ? SPORE[6] : SPORE[4];
    if (spore.mote) {
      if (Math.sin(t * 11 + spore.i * 2.1) < -0.4) continue;
      px(ctx, p.x, p.y, col, 0.9 * alpha);
      if (z > 0.5) px(ctx, p.x + 1, p.y - 1, SPORE[5], 0.6 * alpha);
    } else {
      // a flake: a tiny cross that spins as it drifts down
      px(ctx, p.x, p.y, col, 0.85 * alpha);
      px(ctx, p.x + 1, p.y, SPORE[4], 0.6 * alpha);
      px(ctx, p.x, p.y - 1, SPORE[5], 0.6 * alpha);
    }
    if (z > 1 && u < 0.5) glowPx(ctx, p.x, p.y, 3, SPORE[5], 0.16 * (1 - u));
  }
  void S;
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const origin = originOf(options.resolveAnchor);
  const groundPoint = { x: origin.x, y: origin.y };
  const items = [];

  // ---- ground layer: the charge ring, spore stains ------------------------------------------------
  items.push(groundItem("spore-burst-ground", groundPoint, (ctx, project) => drawGround(ctx, project, time, origin, seed)));

  // ---- world layer: the toadstool, the charge wisps/hero flash, the spore cloud --------------------
  if (time < SINK + SINK_TIME) {
    items.push(worldItem("spore-burst-toadstool", groundPoint, (ctx, project) => drawToadstool(ctx, project, time, origin, seed)));
  }
  if (time >= GROW && time < PUFF + 0.2) {
    items.push(worldItem("spore-burst-charge", groundPoint, (ctx, project) => drawChargeAir(ctx, project, time, origin, seed)));
  }
  if (time >= PUFF) {
    items.push(worldItem("spore-burst-cloud", groundPoint, (ctx, project) => drawSpores(ctx, project, time, origin, seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx spore-burst, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({
    grow: GROW,
    puff: PUFF,
    sink: SINK,
    sinkTime: SINK_TIME,
    duration: DURATION,
    height: H,
    capRadius: CAP_R,
    capHeight: CAP_H,
    gravity: G,
  }),
  originOf,
  growthAt,
  chargeAt,
  shapeAt,
  gillGlowAt,
  capBaseZ,
  gasOf,
  sporesOf,
  wispsOf,
  palettes: Object.freeze({ spore: SPORE, cap: CAP, stem: STEM }),
  /** World height of the cap top (real z, for the "the mushroom has height" assertion). */
  capTopZ(t) {
    const g = Math.max(0, growthAt(t));
    const sy = shapeAt(t)[1];
    return H * g * 0.62 + CAP_H * sy * Math.max(0.1, Math.min(1.2, g)) + 0.4;
  },
});
void rand;
void randRange;
void noiseFor;
void TAU;
void tabulate;