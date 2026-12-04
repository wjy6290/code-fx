// Sample — pixelfx shadow/shadow-flames, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/shadow/shadow-flames.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the nested-layer tongue construction itself is adapted there from
// Sprite Fusion's fire, MIT). Beats kept: inside-out fire on the floor — a pale violet skin outside, violet within
// and a black heart at the core — five tongues of different heights, pale licks breaking off the tips, embers
// drifting up and cooling to violet, dark smoke climbing off the tips, all over a scorched patch that pulses.
//
// Oblique rebuild:
//   * the fire field is committed to the caster's `feet@0` ground point; every tongue is planted at its own fixed
//     (x, y) ground offset and rasterised as stacked world-height rows (`flameTongue`), so the flames rise in real
//     z and the oblique camera reads them as fire standing on the floor;
//   * the tongues are split into a far and a near depth bucket so the host sorts them around the actor correctly;
//   * every "cycle" of the original (licks / embers / smoke) is a fixed particle table with a birth phase: the age
//     at t is `wrap01(phase - off) * duration`, so the whole field is *exactly* periodic in t (loop seam is fixed
//     by ms-quantised `loopClock`), the loop is seamless and no frame is ever empty;
//   * the black heart is drawn last (innermost layer), over the violet glow, so the flame core really stays black;
//   * loop identity preserved: 2.4 s period, frameAt(t) === frameAt(t + k*2.4).

import {
  PAL,
  TAU,
  clamp,
  fitPalette,
  flameTongue,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  hotFirst,
  loopClock,
  loopNoise,
  makeR,
  msOf,
  noiseFor,
  novaOrigin,
  pnoise,
  projectWorld,
  px,
  sanitizeSeed,
  smooth,
  smokePuff,
  sparkle,
  tabulate,
  worldItem,
  wrap01,
  xScaleOf,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/shadow/shadow-flames.js";

export const id = "shadow-flames";
export const name = "暗影地焰";
export const referenceEffectId = "pixelfx:shadow/shadow-flames";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 12;
export const description =
  "施法者脚下一圈焦土上燃烧的“内翻暗焰”：淡紫外皮、紫色中层、纯黑焰心，五条高低不同的火舌 + 断落的火瓣、上飘冷却的余烬与升腾暗烟，整体严格 2.4s 循环。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "焦土亮起 / 火舌初升" },
  { t: 0.6, label: "五条火舌齐燃" },
  { t: 1.2, label: "焰心最盛" },
  { t: 1.8, label: "暗烟升腾" },
  { t: 2.3, label: "回落到循环起点" },
]);

// ---- timeline (loop; mirrors upstream shadow-flames.js) --------------------------------------------
const DURATION = 2.4;
const VOID = fitPalette(PAL.shadow, 8); // index 0 = void black, 7 = pale lilac
const DF = hotFirst(VOID); // hot-first for fire puffs: pale licks -> cold violet
const N = noiseFor(DURATION);
const SCORCH_R = 24;

// tongues: offset x, base height, width, seed (the middle one is tallest — upstream TONGUES)
const TONGUES = Object.freeze([
  { dx: -11, h: 20, w: 4.2, n: 1 },
  { dx: 11, h: 22, w: 4.4, n: 2 },
  { dx: -6, h: 31, w: 5.4, n: 3 },
  { dx: 6, h: 29, w: 5.2, n: 4 },
  { dx: 0, h: 40, w: 6.6, n: 5 },
]);
// layers outside-in: a pale skin -> violet body -> dark heart (index 7 is pure void black)
const LAYERS = Object.freeze([
  [1, 1, 1],
  [0.8, 0.88, 3],
  [0.54, 0.68, 5],
  [0.32, 0.48, 7],
]);

/** The AoE origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** Loop-local phase 0..1 (period = duration) and the wrapped time. */
export function phaseOf(t) {
  const clk = loopClock(t, DURATION);
  return { time: clk.time, phase: clk.phase, index: clk.index };
}

/** Periodic value noise on the loop's own clock (mirrors upstream `lnoise`, which walks a circle in 2D noise). */
export const lnoise = (phase, v, seed = 0, speed = 5) => pnoise(Math.cos(phase * TAU) * speed + v, 8, seed);

/** Height of tongue `i` at any time (a pure periodic function of the loop phase). */
export function tongueHeight(i, t, seed = defaultSeed) {
  const { phase } = phaseOf(t);
  const spec = TONGUES[i] ?? TONGUES[0];
  const wob = lnoise(phase, spec.n * 3, spec.n, 4);
  void seed;
  return spec.h * (0.78 + 0.22 * wob);
}

/** Horizontal sway of tongue `i` (also periodic). */
export function tongueSway(i, t) {
  const { phase } = phaseOf(t);
  const spec = TONGUES[i] ?? TONGUES[0];
  return lnoise(phase, spec.n * 7, spec.n + 9, 3) * 3;
}

// ---- table-driven loop particles (each has a birth phase; age = wrapped phase delta) ----------------

/** Pale licks that break off the tongue tips. */
export function licksOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 34, 101, (r) => ({
    off: r.range(0, 1),
    life: r.range(0.25, 0.5),
    tongue: r.int(0, 4),
    drift: r.range(-4, 4),
    up: r.range(10, 20),
    glow: r.range(0.6, 1),
  }));
}

/** Embers drifting up and cooling to violet. */
export function embersOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 30, 121, (r) => ({
    off: r.range(0, 1),
    life: r.range(1, 1.8),
    x: r.range(-12, 12),
    drift: r.range(-5, 5),
    rise: r.range(40, 70),
    ph: r.range(0, TAU),
  }));
}

/** Dark smoke climbing off the tips (lit on its underside by the violet fire). */
export function smokeOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 10, 141, (r) => ({
    off: r.range(0, 1),
    life: r.range(1.2, 1.9),
    x: r.range(-6, 6),
    drift: r.range(-5, 5),
    rise: r.range(28, 42),
    size: r.range(2, 3.6),
  }));
}

/** The wrapped age (seconds) of a table particle with birth phase `off` at loop time t. */
const ageOf = (phase, off, duration) => wrap01(phase - off) * duration;

// ---- drawing --------------------------------------------------------------------------------------

/** The scorched floor + the violet light pooling on it (drawn before the world-layer fire). */
function drawGround(ctx, project, t, origin) {
  const { phase } = phaseOf(t);
  const pulse = 0.85 + 0.15 * lnoise(phase, 0, 77, 6);
  // the burn stain: a dark scorched patch
  groundDisc(ctx, project, origin, SCORCH_R, {
    step: 2,
    alphaAt: (u) => 0.7 * (1 - u * u),
    colorAt: (u, wx, wy) => (randCell(wx, wy) < 0.55 ? VOID[0] : VOID[1]),
  });
  groundRing(ctx, project, origin, { radius: SCORCH_R, color: VOID[0], alpha: 0.45, segments: 40 });
  // violet light bleeding into the floor
  groundDisc(ctx, project, origin, SCORCH_R * 0.95, {
    step: 3,
    alphaAt: (u) => 0.2 * pulse * (1 - u),
    colorAt: () => VOID[3],
  });
  const p = projectWorld(project, origin);
  glowPx(ctx, p.x, p.y, 18, VOID[3], 0.2 * pulse);
  // a faint charred rim ring breathing with the loop
  groundRing(ctx, project, origin, { radius: 12 + 2 * pulse, color: VOID[2], alpha: 0.25 * pulse, segments: 30 });
}

const randCell = (wx, wy) => {
  // deterministic per-world-cell value reuse for the stain mottling (no extra random stream)
  const v = Math.sin(wx * 12.9898 + wy * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** Draw the tongues of one depth bucket (`back` = ground y behind the origin). */
function drawTongues(ctx, project, t, origin, back, seed) {
  const { phase } = phaseOf(t);
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < TONGUES.length; i += 1) {
    const spec = TONGUES[i];
    const isBack = i < 2; // the two side tongues sit slightly behind the middle three
    if (isBack !== back) continue;
    const h = tongueHeight(i, t);
    const sway = tongueSway(i, t);
    const w = spec.w * (0.85 + 0.15 * lnoise(phase, i * 3.1, i + 40, 5));
    flameTongue(ctx, project, {
      site: { x: origin.x, y: origin.y },
      dx: spec.dx,
      dy: isBack ? -3 : 1,
      h,
      w,
      sweep: sway,
      N,
      t,
      seed: S,
      i: i + 1,
      H: DF,
      layers: LAYERS,
      jit: 0.4,
      wob: 1.4,
    });
    // a hot pale tip while it is at its tallest
    const tipZ = h * 0.98;
    const tp = projectWorld(project, { x: origin.x + spec.dx + sway * 0.9, y: origin.y + (isBack ? -3 : 1), z: tipZ });
    if (h > spec.h * 0.9) {
      px(ctx, tp.x, tp.y, VOID[7], 0.85);
      px(ctx, tp.x + 1, tp.y + 1, VOID[6], 0.5);
    }
  }
}

/** Licks / embers / smoke: pure functions of the loop phase, drawn in front of the tongues. */
function drawEmbers(ctx, project, t, origin, seed) {
  const { phase } = phaseOf(t);
  const D = DURATION;
  // pale flame licks breaking off the tips
  for (const lick of licksOf(seed)) {
    const age = ageOf(phase, lick.off, D);
    if (age > lick.life) continue;
    const u = age / lick.life;
    const spec = TONGUES[lick.tongue];
    const x = origin.x + spec.dx + lick.drift + u * lick.drift * 2;
    const z = tongueHeight(lick.tongue, t) * 0.6 + u * lick.up;
    const p = projectWorld(project, { x, y: origin.y, z });
    const rad = 1.4 * (1 - u) + 0.4;
    px(ctx, p.x, p.y, u < 0.5 ? VOID[6] : VOID[4], 0.95);
    if (rad > 1) {
      px(ctx, p.x + 1, p.y, VOID[5], 0.7);
      px(ctx, p.x, p.y - 1, VOID[4], 0.6);
    }
    if (u < 0.4) glowPx(ctx, p.x, p.y, 3, VOID[4], 0.2 * (1 - u));
  }
  // embers drifting up, flickering, cooling to violet
  for (const ember of embersOf(seed)) {
    const age = ageOf(phase, ember.off, D);
    if (age > ember.life) continue;
    const u = age / ember.life;
    if (u > 0.7 && Math.sin(age * 40 + ember.x) < 0) continue;
    const x = origin.x + ember.x + Math.sin(u * 6 + ember.ph) * 5 * u + ember.drift * u;
    const z = 8 + u * ember.rise;
    const p = projectWorld(project, { x, y: origin.y + 2, z });
    px(ctx, p.x, p.y, u < 0.3 ? VOID[7] : u < 0.6 ? VOID[6] : VOID[5], 0.95);
    glowPx(ctx, p.x, p.y, 3, VOID[5], 0.3 * (1 - u));
  }
  // dark smoke climbing off the tips, lit by the fire from below
  for (const puff of smokeOf(seed)) {
    const age = ageOf(phase, puff.off, D);
    if (age > puff.life) continue;
    const u = age / puff.life;
    const x = origin.x + puff.x + Math.sin(u * 4 + puff.off * 9) * 5 * u + puff.drift * u * 0.4;
    const z = 26 + u * puff.rise;
    const wp = { x, y: origin.y - 2, z };
    smokePuff(ctx, project, wp, 1 - u, puff.size * (0.7 + u * 0.8), [VOID[3], VOID[4], VOID[5]], { aMul: 0.45 });
  }
  // a soft violet bloom that does not cover the black heart (drawn before the tongues' black cores) — a few
  // world-anchored glows around the base only
  const pulse = 0.85 + 0.15 * lnoise(phase, 0, 77, 6);
  for (let i = 0; i < 3; i += 1) {
    const p = projectWorld(project, { x: origin.x + TONGUES[i * 2].dx, y: origin.y, z: 4 });
    glowPx(ctx, p.x, p.y, 10, VOID[4], 0.14 * pulse);
  }
  void seed;
}

/** A pale sparkle of the black heart at its strongest (the heart itself is pure VOID[0]). */
function drawHeartFlash(ctx, project, t, origin) {
  const { phase } = phaseOf(t);
  const k = Math.max(0, lnoise(phase, 13, 91, 6));
  if (k < 0.5) return;
  const h = tongueHeight(4, t);
  const p = projectWorld(project, { x: origin.x + tongueSway(4, t) * 0.9, y: origin.y + 1, z: h * 0.55 });
  sparkle(ctx, p.x, p.y, 1, VOID[7], VOID[6], (k - 0.5) * 0.8);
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

  // ---- ground layer: scorched patch + violet light -------------------------------------------------
  items.push(groundItem("shadow-flames-scorch", groundPoint, (ctx, project) => drawGround(ctx, project, time, origin)));

  // ---- world layer: far tongues, near tongues, then licks/embers/smoke -----------------------------
  items.push(
    worldItem("shadow-flames-tongues-back", { x: origin.x, y: origin.y - 6 }, (ctx, project) => drawTongues(ctx, project, time, origin, true, seed)),
  );
  items.push(
    worldItem("shadow-flames-tongues-front", { x: origin.x, y: origin.y + 4 }, (ctx, project) => {
      drawTongues(ctx, project, time, origin, false, seed);
      drawEmbers(ctx, project, time, origin, seed);
      drawHeartFlash(ctx, project, time, origin);
    }),
  );
  return items;
}

/** Side-view original player (vendored pixelfx shadow-flames, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ duration: DURATION, tongues: TONGUES.length, scorchRadius: SCORCH_R, loop: true }),
  originOf,
  phaseOf,
  lnoise,
  tongueHeight,
  tongueSway,
  licksOf,
  embersOf,
  smokeOf,
  palettes: Object.freeze({ void: VOID, flame: DF, layers: LAYERS }),
  /** Height of every tongue at once — the periodic-envelope assertion. */
  heightsAt(t) {
    return TONGUES.map((_, i) => tongueHeight(i, t));
  },
  /** The particle tables' ages at a phase, for seam/periodicity assertions. */
  agesAt(t) {
    const { phase } = phaseOf(t);
    return {
      licks: licksOf(defaultSeed).map((p) => ageOf(phase, p.off, DURATION)),
      embers: embersOf(defaultSeed).map((p) => ageOf(phase, p.off, DURATION)),
      smoke: smokeOf(defaultSeed).map((p) => ageOf(phase, p.off, DURATION)),
    };
  },
});