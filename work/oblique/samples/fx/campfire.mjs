// Sample — Pixelfx fire/campfire, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/fire/campfire.js` at 5294518c (vendored copy +
// ../vendor/pixelfx/PROVENANCE.md). Beats kept: crossed logs with cut near ends over a bed of breathing coals, a
// lively fire of flame tongues that lick and leap (back row then front row), flame puffs shed from the tips that
// burn out and some turn into smoke, a smoke plume curling up behind, crackling pops that throw sparks onto the
// floor, embers drifting up and cooling, and a warm breathing pool of light on the ground.
//
// Oblique rebuild:
//   * the fire is an ambient prop fixed to a *world ground point*: `site = caster feet at t=0 + a fixed offset`
//     (`resolveAnchor` is only ever queried at t=0, so the campfire never follows the caster when it walks);
//   * ground content (coal bed, ash, floor light, log shadows) is a `layer:"ground"` item authored in world x/y and
//     projected by the host; everything with height (flames, smoke, embers, sparks, light haze) is a `world` item
//     whose pixels are world-space `z` projected through the host `project` — flames are stacks of horizontal runs
//     up the world z axis, never a screen-space sprite;
//   * the whole effect is a seamless loop over `duration = 3.0 s` (the upstream cycle, unchanged): frame time is
//     quantised to integer milliseconds and reduced modulo the cycle, so `frameAt(t)` and `frameAt(t + duration)`
//     are bit-identical, and every persistent motion is a function of the loop phase with integer frequency
//     (sin(phase * TAU * k)); transient particles are born at fixed phase offsets and die before the wrap;
//   * the fire, smoke and sparks keep moving upward: every ember/smoke particle's world z is a monotonically
//     increasing closed-form function of its age (asserted by the acceptance suite).

import { TAU, clamp, fitPalette, mixHex, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { disc, glowPx, groundDisc, px, projectWorld, rect, sparkle, worldLine } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/fire/campfire.js";

export const id = "campfire";
export const name = "营火";
export const referenceEffectId = "pixelfx:fire/campfire";
export const duration = 3.0;
export const loop = true;
export const defaultSeed = 3;
export const description = "地面固定营火：木柴与炭床、向上舔动的火舌、飘升的烟柱与火星、爆响与呼吸的地面光，3s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.32, label: "火舌窜起" },
  { t: 0.78, label: "爆响迸火星" },
  { t: 1.24, label: "烟柱翻卷" },
  { t: 1.86, label: "炭床呼吸" },
  { t: 2.42, label: "余烬飘升" },
  { t: 2.94, label: "循环接缝" },
]);

// ---- timeline / loop -----------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe frame time: quantised to whole ms, reduced modulo the cycle. frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

// ---- palettes (the upstream defaults, resampled to the ramps this rebuild uses) -------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const REF_WOOD = Array.isArray(original.meta.options?.wood) ? original.meta.options.wood : ["#0e080a", "#24130f", "#3b2216", "#5a3520", "#8a5a34", "#b9884f"];
const FIRE = fitPalette(REF_PALETTE, 9); // dark ember -> white, as upstream
const WOOD = fitPalette(REF_WOOD, 6);
const ASH = ["#2a2530", "#4a4350", "#6b6270"];
const SMOKE_RAMP = [mixHex("#3a3340", FIRE[3], 0.12), mixHex("#5b5566", FIRE[5], 0.16), "#6b6270"];
const GLOW = mixHex(mixHex(FIRE[4], FIRE[5], 0.5), "#ffffff", 0.28);
const SPARKS = [FIRE[2], FIRE[4], FIRE[6], FIRE[8]];
const EMBERS = [FIRE[2], FIRE[4], FIRE[6], FIRE[7]];

// ---- fixed world site ----------------------------------------------------------------------------

/** The campfire is placed this far (world units) from the caster's feet *at t=0* — a fixed world point. */
export const SITE_OFFSET = Object.freeze({ x: 34, y: 10 });

/** World ground point of the fire. Only ever queries the anchor at t=0, so it never follows the caster. */
export function fireSiteOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "caster", "feet", 0, { x: 0, y: 0, z: 0 });
  return { x: feet.x + SITE_OFFSET.x, y: feet.y + SITE_OFFSET.y, z: 0 };
}

// ---- flame tongues (mirrors the upstream TONGUES table, world z instead of screen y) ---------------

// [x, baseZ, height share of the 22-unit fire, half width, back row]
const TONGUE_TABLE = [
  [-7.5, 3.0, 0.42, 1.8, 1],
  [7.5, 3.0, 0.46, 1.8, 1],
  [-3.0, 2.0, 0.78, 2.0, 1],
  [3.2, 2.0, 0.82, 2.0, 1],
  [-12.0, 2.0, 0.14, 1.3, 0],
  [12.5, 2.0, 0.16, 1.3, 0],
  [-9.5, 2.2, 0.30, 1.9, 0],
  [9.5, 2.2, 0.34, 1.9, 0],
  [-5.0, 2.0, 0.60, 2.6, 0],
  [5.2, 2.0, 0.66, 2.6, 0],
  [0.0, 2.0, 1.00, 3.4, 0],
];
const FIRE_HEIGHT = 22; // the upstream `height` option (world z units; z is 0.85 screen px per unit)
const LEAN_FREQ = 1; // integer frequencies keep every persistent motion loop-periodic

function tonguesOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return TONGUE_TABLE.map(([dx, baseZ, share, w, back], i) => ({
    i,
    back: back === 1,
    dx: dx + (rand(S, i, 1) - 0.5) * 0.8,
    dy: (rand(S, i, 7) - 0.5) * 2.2,
    zBase: baseZ,
    h: 3 + FIRE_HEIGHT * share * (0.92 + 0.16 * rand(S, i, 2)),
    w: w * (0.9 + 0.2 * rand(S, i, 3)),
    env: share,
    p1: rand(S, i, 4) * TAU,
    p2: rand(S, i, 5) * TAU,
    p3: rand(S, i, 6) * TAU,
    p4: rand(S, i, 8) * TAU,
    p5: rand(S, i, 9) * TAU,
  }));
}

/** Pure description of one flame tongue at a loop phase: height, lean and tip. */
export function tongueAt(tongue, phase) {
  const fla = 0.74 + 0.16 * Math.sin(phase * TAU * 7 + tongue.p1) + 0.1 * Math.sin(phase * TAU * 19 + tongue.p2);
  const leap = Math.max(0, Math.sin(phase * TAU * 2 + tongue.p3) - 0.55) * 1.4;
  const h = (tongue.h + 0.25 * tongue.h * Math.sin(phase * TAU * 3 + tongue.p4 / 3) + tongue.h * leap) * (0.9 + 0.1 * fla);
  const lean = Math.sin(phase * TAU * LEAN_FREQ + tongue.p5) * 0.12;
  const sweep = Math.sin(phase * TAU * 2 + tongue.p5) * (1 + h * 0.08) + lean * h * 0.9 - clamp(tongue.dx * 0.3, -2.5, 2.5);
  return { h, sweep, lean, fla, tip: { x: tongue.dx + sweep * 0.85, z: tongue.zBase + h * 0.88 } };
}

/** Half-width profile of a flame tongue from base (u=0) to tip (u=1). */
const tongueWidth = (u) => (1 - u) * (0.62 + 0.55 * Math.sin(u * Math.PI));

function drawTongue(ctx, project, site, xScale, tongue, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const t = tongueAt(tongue, phase);
  const rows = Math.max(4, Math.round(t.h / 1.15));
  for (let k = 0; k <= rows; k++) {
    const u = k / rows;
    const z = tongue.zBase + t.h * u;
    const sway = Math.sin(u * 3.4 + phase * TAU * 2 + tongue.p1) * 0.55 * Math.min(1, u * 2.2);
    const xC = site.x + tongue.dx + t.sweep * (0.12 + 0.88 * u) + sway;
    const p = project({ x: xC, y: site.y + tongue.dy, z });
    const hw = tongue.w * tongueWidth(u) * (1 - 0.1 * Math.sin(phase * TAU * 5 + u * 2 + tongue.p2));
    if (hw < 0.35) continue;
    const heat = 1 - u;
    const outer = heat > 0.72 ? FIRE[2] : heat > 0.42 ? FIRE[3] : FIRE[1];
    const mid = heat > 0.8 ? FIRE[5] : heat > 0.55 ? FIRE[4] : heat > 0.3 ? FIRE[3] : FIRE[2];
    const core = heat > 0.8 ? FIRE[8] : heat > 0.55 ? FIRE[7] : heat > 0.3 ? FIRE[6] : FIRE[4];
    const halfPx = hw * xScale;
    rect(ctx, p.x - halfPx - 0.5, p.y, halfPx * 2 + 1, 1, outer, 0.94);
    if (halfPx > 0.9) rect(ctx, p.x - halfPx * 0.6, p.y, halfPx * 1.2, 1, mid, 1);
    if (halfPx > 1.5) rect(ctx, p.x - Math.max(0.5, halfPx * 0.26), p.y, Math.max(1, halfPx * 0.52), 1, core, 1);
    // hot crackle flecks inside the flame
    if (u < 0.75 && rand(S, Math.round(u * 12), Math.round(phase * 40) + tongue.i * 17) > 0.82) {
      px(ctx, p.x + (rand(S, k, tongue.i + 11) - 0.5) * halfPx, p.y, FIRE[8]);
    }
  }
}

// ---- particles: flame puffs, licks, smoke, embers, pops -------------------------------------------

const PUFF_COUNT = 44;
const LICK_COUNT = 12;
const SMOKE_COUNT = 34;
const EMBER_COUNT = 36;
const POP_COUNT = 4;

function puffsOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: PUFF_COUNT }, (_, i) => {
    const tongue = i % TONGUE_TABLE.length;
    const fire = randRange(S, i, 201, 0.14, 0.3);
    const smokes = rand(S, i, 202) > 0.55;
    return {
      i,
      tongue,
      off: rand(S, i, 203),
      fire,
      sl: randRange(S, i, 204, 0.8, 1.4),
      smokes,
      ox: randRange(S, i, 205, -1, 1),
      oy: randRange(S, i, 206, 0, 4),
      vx: randRange(S, i, 207, -4, 4),
      vy: randRange(S, i, 208, 15, 30),
      s: randRange(S, i, 209, 0.8, 1.6) * (0.8 + 0.6 * TONGUE_TABLE[tongue][2]),
      f: rand(S, i, 210),
    };
  });
}

function licksOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: LICK_COUNT }, (_, i) => ({
    i,
    tongue: i % TONGUE_TABLE.length,
    off: rand(S, i, 221),
    vx: randRange(S, i, 222, -3, 3),
    vz: randRange(S, i, 223, 12, 22),
    s: randRange(S, i, 224, 0.9, 1.6) * (0.8 + 0.5 * TONGUE_TABLE[i % TONGUE_TABLE.length][2]),
    life: 0.26,
  }));
}

function smokeOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: SMOKE_COUNT }, (_, i) => ({
    i,
    off: rand(S, i, 301),
    life: randRange(S, i, 302, 1.9, 2.85), // < duration: each puff is re-born every cycle
    x0: randRange(S, i, 303, -6, 6),
    y0: randRange(S, i, 304, -4, 4),
    z0: randRange(S, i, 305, 16, 26),
    rise: randRange(S, i, 306, 18, 34),
    drift: randRange(S, i, 307, -6, 6),
    size: randRange(S, i, 308, 1.8, 3.2),
    a: rand(S, i, 309) * TAU,
    b: rand(S, i, 310) * TAU,
  }));
}

function embersOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: EMBER_COUNT }, (_, i) => ({
    i,
    off: rand(S, i, 401),
    life: randRange(S, i, 402, 1.1, 2.5), // < duration: each ember is re-born every cycle
    x0: randRange(S, i, 403, -7, 7),
    y0: randRange(S, i, 404, -3, 3),
    z0: randRange(S, i, 405, 4, 14),
    rise: randRange(S, i, 406, 26, 62),
    swayX: randRange(S, i, 407, 0.5, 2.2),
    swayY: randRange(S, i, 408, 0.3, 1.2),
    a: rand(S, i, 409) * TAU,
    b: rand(S, i, 410) * TAU,
    size: rand(S, i, 411) > 0.85 ? 2 : 1,
    col: EMBERS[i % EMBERS.length],
  }));
}

function popsOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: POP_COUNT }, (_, i) => ({
    i,
    p0: rand(S, i, 451),
    x: randRange(S, i, 452, -9, 9),
    y: randRange(S, i, 453, -4, 4),
    z: randRange(S, i, 454, 3, 8),
    n: 3 + Math.round(rand(S, i, 455) * 2),
    life: 0.7,
  }));
}

const bounceZ = (z0, vz, age, g = 260) => {
  // closed-form vertical position with up to two elastic bounces on the floor (z = 0)
  let z = z0;
  let v = vz;
  let a = age;
  for (let b = 0; b < 3; b++) {
    if (a <= 0) break;
    const disc = v * v + 2 * g * Math.max(0, z);
    const tHit = (v + Math.sqrt(disc)) / g;
    if (a < tHit) {
      z = z + v * a - 0.5 * g * a * a;
      v = v - g * a;
      a = 0;
      break;
    }
    z = 0;
    v = -(v - g * tHit) * 0.42;
    a -= tHit;
    if (v < 0.5) break;
  }
  return Math.max(0, z);
};

/** Pure state of one smoke puff at a loop phase (used by draw and by the acceptance suite). */
export function smokeAt(site, puff, phase) {
  const local = (phase + puff.off) % 1;
  const age = local * DUR;
  if (age >= puff.life) return { active: false, age, u: 0, world: null };
  const u = age / puff.life;
  const rise = puff.rise * (1 - Math.exp(-age / 1.4)); // monotonic: smoke only goes up
  const world = {
    x: site.x + puff.x0 + puff.drift * age + Math.sin(age * 1.6 + puff.a) * 2.2 * Math.min(1, age / 0.5),
    y: site.y + puff.y0 + Math.cos(age * 1.1 + puff.b) * 1.4 * Math.min(1, age / 0.6),
    z: puff.z0 + rise,
  };
  return { active: true, age, u, world, size: puff.size * (0.55 + 0.65 * u), rise };
}

/** Pure state of one ember at a loop phase (used by draw and by the acceptance suite). */
export function emberAt(site, ember, phase) {
  const local = (phase + ember.off) % 1;
  const age = local * DUR;
  if (age >= ember.life) return { active: false, age, u: 0, world: null };
  const u = age / ember.life;
  const rise = ember.rise * (1 - Math.exp(-age / 1.1)); // monotonic: embers only go up
  return {
    active: true,
    age,
    u,
    rise,
    world: {
      x: site.x + ember.x0 + Math.sin(age * 2.3 + ember.a) * ember.swayX * Math.min(1, age * 0.8),
      y: site.y + ember.y0 + Math.cos(age * 1.7 + ember.b) * ember.swayY,
      z: ember.z0 + rise,
    },
  };
}

/** Pure stage time of one pop at a loop phase. */
export function popAt(pop, phase) {
  const local = (phase - pop.p0 + 1) % 1;
  const age = local * DUR;
  return { age, active: age < pop.life };
}

// ---- drawing: ground layer (coals, ash, floor light, log shadows) ---------------------------------

const LOGS = [
  { near: { x: -19, y: 6 }, far: { x: 15, y: -9 }, radius: 3.4 },
  { near: { x: 19, y: 6 }, far: { x: -15, y: -9 }, radius: 3.4 },
];

function drawGround(ctx, project, site, time, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fl = 0.86 + 0.14 * Math.sin(phase * TAU * 7 + rand(S, 1, 900) * TAU);
  // scorched ash ring + coal bed
  groundDisc(ctx, project, site, 21, {
    step: 2,
    alphaAt: (u) => 0.65 * (1 - u * 0.6),
    colorAt: (u, wx, wy) => {
      const n = rand(S, Math.round(wx), Math.round(wy), 21);
      if (n > 0.78) return ASH[2];
      return n > 0.42 ? ASH[1] : ASH[0];
    },
  });
  groundDisc(ctx, project, site, 14, {
    step: 2,
    alphaAt: (u, wx, wy) => {
      const n = rand(S, Math.round(wx), Math.round(wy), 22);
      const breathe = 0.5 + 0.5 * Math.sin(phase * TAU * 4 + n * 6.283 + u * 3);
      return clamp(0.55 + 0.4 * breathe * (1 - u * 0.5));
    },
    colorAt: (u, wx, wy) => {
      const n = rand(S, Math.round(wx), Math.round(wy), 23);
      if (n > 0.84) return FIRE[2];
      if (n > 0.6) return WOOD[1];
      if (n > 0.3) return WOOD[2];
      return WOOD[0];
    },
  });
  // warm light pool breathing with the flames
  groundDisc(ctx, project, site, 36, {
    step: 3,
    alphaAt: (u) => (0.05 + 0.16 * fl) * (1 - u) * (1 - u),
    colorAt: () => GLOW,
  });
  groundDisc(ctx, project, site, 15, {
    step: 2,
    alphaAt: (u) => 0.22 * fl * (1 - u),
    colorAt: () => FIRE[3],
  });
  // log shadows on the floor, angled a touch away from the light
  for (const log of LOGS) {
    worldLine(
      ctx,
      project,
      { x: site.x + log.near.x + 2, y: site.y + log.near.y + 2.5, z: 0 },
      { x: site.x + log.far.x + 2, y: site.y + log.far.y + 2.5, z: 0 },
      "#0b0809",
      0.42,
    );
  }
}

// ---- drawing: logs -------------------------------------------------------------------------------

function drawLogs(ctx, project, site, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const xScale = project({ x: 1, y: 0, z: 0 }).x - project({ x: 0, y: 0, z: 0 }).x;
  for (let li = 0; li < LOGS.length; li++) {
    const log = LOGS[li];
    const len = Math.hypot(log.far.x - log.near.x, log.far.y - log.near.y);
    const steps = Math.max(6, Math.round(len));
    for (let k = 0; k <= steps; k++) {
      const q = k / steps;
      const wx = log.near.x + (log.far.x - log.near.x) * q;
      const wy = log.near.y + (log.far.y - log.near.y) * q;
      const p = project({ x: site.x + wx, y: site.y + wy, z: 2.4 });
      const burn = clamp(1.2 - Math.abs(wx) / 9, 0, 1);
      const lane = Math.round((q - 0.5) * log.radius * 2);
      const n = rand(S, k, li * 31 + 5);
      // 3-px cylindrical section: lit top, body, dark underside
      rect(ctx, p.x - 0.5, p.y - 1, 1.6, 1, burn > 0.35 ? WOOD[4] : WOOD[5], 1);
      rect(ctx, p.x - 0.5, p.y, 1.6, 1, burn > 0.35 ? WOOD[2] : WOOD[3], 1);
      rect(ctx, p.x - 0.5, p.y + 1, 1.6, 1, WOOD[1], 1);
      // charred core with breathing ember cracks
      if (burn > 0.4 && k > steps * 0.18 && k < steps * 0.82) {
        const glow = 0.5 + 0.5 * Math.sin(phase * TAU * 6 + n * TAU + lane);
        if (n > 0.55) {
          rect(ctx, p.x - 0.5, p.y, Math.max(1, 1.4 * xScale), 1, glow > 0.7 ? FIRE[2] : n > 0.75 ? FIRE[1] : WOOD[0], 0.55 + 0.45 * glow);
        } else {
          rect(ctx, p.x - 0.5, p.y, Math.max(1, 1.4 * xScale), 1, n > 0.4 ? WOOD[1] : WOOD[0], 1);
        }
      }
    }
    // the near end's cut face: dark rim, pale sapwood, growth-ring heart
    const near = project({ x: site.x + log.near.x, y: site.y + log.near.y, z: 2.4 });
    const r = Math.round(log.radius);
    rect(ctx, near.x - r * 0.5, near.y - r * 0.5, r, r, WOOD[0], 1);
    rect(ctx, near.x - r * 0.5 + 1, near.y - r * 0.5 + 1, Math.max(1, r - 2), Math.max(1, r - 2), WOOD[5], 1);
    rect(ctx, near.x - r * 0.5 + 1, near.y - r * 0.5 + 1, 1, 1, WOOD[4], 1);
    px(ctx, near.x, near.y, WOOD[3]);
  }
}

// ---- drawing: flame body, licks, puffs ------------------------------------------------------------

function flameTipWorld(site, tongue, spawnPhase) {
  const t = tongueAt(tongue, spawnPhase);
  return { x: site.x + tongue.dx + t.tip.x, y: site.y + tongue.dy, z: t.tip.z };
}

function drawFlames(ctx, project, site, time, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const xScale = project({ x: 1, y: 0, z: 0 }).x - project({ x: 0, y: 0, z: 0 }).x;
  const tongues = tonguesOf(S);

  // back row first (drawn behind the front flames)
  for (const tongue of tongues) if (tongue.back) drawTongue(ctx, project, site, xScale, tongue, phase, S);

  // licks torn off the tips: born at a fixed loop phase, rise fast and shrink
  const licks = licksOf(S);
  for (const lick of licks) {
    const local = (phase + lick.off) % 1;
    const age = local * DUR;
    if (age >= lick.life) continue;
    const k = age / lick.life;
    const spawnPhase = (phase - age / DUR + 1) % 1;
    const tip = flameTipWorld(site, tongues[lick.tongue], spawnPhase);
    const world = { x: tip.x + lick.vx * age, y: tip.y, z: tip.z - 1 + lick.vz * age };
    const p = projectWorld(project, world);
    const s = lick.s * (1 - k * 0.6);
    disc(ctx, p.x, p.y, s, k < 0.4 ? FIRE[6] : FIRE[4], 1 - k * 0.8);
    px(ctx, p.x, p.y, FIRE[8]);
  }

  // front tongues
  for (const tongue of tongues) if (!tongue.back) drawTongue(ctx, project, site, xScale, tongue, phase, S);

  // flame puffs shed from the tips: burn out above the fire, some turn into smoke
  const puffs = puffsOf(S);
  for (const puff of puffs) {
    const local = (phase + puff.off) % 1;
    const age = local * DUR;
    const life = puff.fire + (puff.smokes ? 1.4 : 0);
    if (age >= life) continue;
    const spawnPhase = (phase - age / DUR + 1) % 1;
    const tip = flameTipWorld(site, tongues[puff.tongue], spawnPhase);
    if (age < puff.fire) {
      const k = age / puff.fire;
      const x = tip.x + puff.ox + puff.vx * age;
      const z = tip.z + puff.oy + puff.vy * age - 95 * age * age;
      const p = projectWorld(project, { x, y: site.y + (puff.f - 0.5) * 5, z });
      const r = Math.max(0.6, puff.s * (0.45 + 0.35 * (1 - k)));
      disc(ctx, p.x, p.y, r, k < 0.35 ? FIRE[7] : k < 0.7 ? FIRE[5] : FIRE[3], 0.7 * (1 - k * 0.7));
      px(ctx, p.x, p.y, FIRE[8], 0.9 * (1 - k));
    } else if (puff.smokes) {
      const sm = age - puff.fire;
      if (sm > puff.sl) continue;
      const k = sm / puff.sl;
      const x = tip.x + puff.ox + puff.vx * puff.fire * 0.6 + Math.sin(sm * 2 + puff.f * TAU) * 1.6;
      const z = tip.z + puff.oy + puff.vy * puff.fire * 0.5 + 8 * sm;
      const p = projectWorld(project, { x, y: site.y + (puff.f - 0.5) * 5, z });
      disc(ctx, p.x, p.y, puff.s * 0.65 * (0.6 + k * 0.8), SMOKE_RAMP[1], 0.36 * (1 - k));
    }
  }
}

// ---- drawing: pops / sparks ----------------------------------------------------------------------

function drawSparks(ctx, project, site, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const pop of popsOf(S)) {
    const st = popAt(pop, phase);
    if (!st.active) continue;
    const age = st.age;
    const origin = { x: site.x + pop.x, y: site.y + pop.y, z: pop.z };
    if (age < 0.08) {
      const p = projectWorld(project, origin);
      sparkle(ctx, p.x, p.y, 2 + Math.round(3 * (1 - age / 0.08)), FIRE[8], FIRE[6], 0.45 + 0.55 * (1 - age / 0.08));
      glowPx(ctx, p.x, p.y, 10, FIRE[4], 0.4 * (1 - age / 0.08));
    }
    for (let j = 0; j < pop.n; j++) {
      const life = randRange(S, pop.i, 460 + j, 0.25, 0.6);
      if (age >= life) continue;
      const a = -Math.PI / 2 + randRange(S, pop.i, 470 + j, -0.8, 0.8);
      const sp = randRange(S, pop.i, 480 + j, 26, 52);
      const vz = -Math.sin(a) * sp * 0.9 + randRange(S, pop.i, 490 + j, 10, 26);
      const world = {
        x: origin.x + Math.cos(a) * sp * age * 0.35,
        y: origin.y + randRange(S, pop.i, 495 + j, -2, 2) * age,
        z: origin.z + bounceZ(0, vz, age),
      };
      const p = projectWorld(project, world);
      const u = age / life;
      const col = u < 0.4 ? SPARKS[3] : u < 0.7 ? SPARKS[2] : SPARKS[1];
      rect(ctx, p.x - 0.5, p.y, 1, 1, col, 1 - u * 0.85);
      if (u < 0.5) px(ctx, p.x, p.y - 1, FIRE[8]);
    }
  }
}

// ---- drawing: smoke plume (behind the flames) ----------------------------------------------------

function drawSmoke(ctx, project, site, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const puff of smokeOf(S)) {
    const st = smokeAt(site, puff, phase);
    if (!st.active) continue;
    const p = projectWorld(project, st.world);
    const alpha = 0.3 * Math.min(1, st.age / 0.25) * Math.pow(1 - st.u, 1.35);
    disc(ctx, p.x, p.y, st.size, SMOKE_RAMP[0], alpha);
    disc(ctx, p.x - st.size * 0.3, p.y - st.size * 0.25, st.size * 0.55, SMOKE_RAMP[1], alpha * 0.7);
  }
}

// ---- drawing: embers -----------------------------------------------------------------------------

function drawEmbers(ctx, project, site, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const ember of embersOf(S)) {
    const st = emberAt(site, ember, phase);
    if (!st.active) continue;
    const p = projectWorld(project, st.world);
    const u = st.u;
    const col = u < 0.35 ? EMBERS[3] : u < 0.6 ? EMBERS[2] : u < 0.82 ? EMBERS[1] : EMBERS[0];
    if (ember.size === 2) {
      px(ctx, p.x, p.y, col, 1 - u * 0.7);
      px(ctx, p.x, p.y - 1, FIRE[8], 1 - u * 0.75);
      px(ctx, p.x + 1, p.y, EMBERS[1], (1 - u) * 0.7);
    } else {
      px(ctx, p.x, p.y, col, 1 - u * 0.75);
    }
    if (u < 0.45) glowPx(ctx, p.x, p.y, 3.5, FIRE[4], 0.14 * (1 - u / 0.45));
  }
}

// ---- drawing: light haze (last) ------------------------------------------------------------------

function drawLight(ctx, project, site, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fla = 0.74 + 0.16 * Math.sin(phase * TAU * 7 + rand(S, 2, 901) * TAU) + 0.1 * Math.sin(phase * TAU * 19 + rand(S, 3, 902) * TAU);
  const heart = project({ x: site.x, y: site.y, z: 9 });
  const upper = project({ x: site.x, y: site.y, z: 20 });
  glowPx(ctx, heart.x, heart.y, 20, GLOW, 0.22 * fla);
  glowPx(ctx, upper.x, upper.y, 15, FIRE[5], 0.1 * fla);
  glowPx(ctx, heart.x, heart.y, 9, FIRE[6], 0.24 * fla);
  // a few bright glints riding the tongue tips
  const tongues = tonguesOf(S);
  for (let i = 0; i < 3; i++) {
    const tongue = tongues[(i * 3 + Math.round(phase * 4)) % tongues.length];
    const t = tongueAt(tongue, phase);
    const p = project({ x: site.x + tongue.dx + t.tip.x, y: site.y + tongue.dy, z: t.tip.z });
    const tw = Math.sin(phase * TAU * (5 + i) + i * 2.1);
    if (tw > 0.55) sparkle(ctx, p.x, p.y, 1 + (tw > 0.9 ? 1 : 0), FIRE[8], FIRE[6], 0.5 * (tw - 0.55) * 2);
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { time, phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const site = fireSiteOf(resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  return [
    {
      id: "campfire-ground",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawGround(ctx, project, site, time, phase, seed);
      },
    },
    {
      id: "campfire-smoke",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawSmoke(ctx, project, site, phase, seed);
      },
    },
    {
      id: "campfire-logs",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawLogs(ctx, project, site, phase, seed);
      },
    },
    {
      id: "campfire-flames",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFlames(ctx, project, site, time, phase, seed);
      },
    },
    {
      id: "campfire-sparks",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawSparks(ctx, project, site, phase, seed);
      },
    },
    {
      id: "campfire-embers",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawEmbers(ctx, project, site, phase, seed);
      },
    },
    {
      id: "campfire-light",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawLight(ctx, project, site, phase, seed);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx campfire, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ duration: DUR, durationMs: DUR_MS, fireHeight: FIRE_HEIGHT, siteOffset: SITE_OFFSET }),
  loopTime,
  fireSiteOf,
  tonguesOf,
  tongueAt,
  smokeOf,
  smokeAt,
  embersOf,
  emberAt,
  popsOf,
  popAt,
  bounceZ,
  logs: LOGS,
});