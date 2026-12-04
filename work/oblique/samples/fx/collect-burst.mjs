// Sample — Pixelfx pickups/collect-burst, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/pickups/collect-burst.js` at 5294518c (vendored copy, see
// ../vendor/pixelfx/PROVENANCE.md). Beats kept: the pop of a pickup — a white flash and a cross of light, a thin
// ring snapping out fast ahead of a softer second ring, star twinkles thrown wide on curving paths that brake,
// hang and wink out, upward-drifting motes and a pool of magenta pickup light on the floor.
//
// Oblique rebuild:
//   * the pickup happens at a *fixed world point*: `site = target feet at t=0 + a fixed offset`. `resolveAnchor`
//     is only ever queried at t=0, so a host that moves the target cannot drag the burst across the floor;
//   * ground content (the pickup light pool, the ground flash and both expanding rings) is a `layer:"ground"` item
//     authored at that same world (x,y): the rings are projected world circles (`groundRing`), so their screen
//     bounding box is the oblique depth ellipse (rx : ry == 1 : depthY), never a screen-space circle;
//   * the burst itself is a vertical billboard: `layer:"world"` items anchored on the same fixed groundPoint, with
//     the flash / light cross / star twinkles drawn around `project({ x, y, z: HOVER_Z })`. The "floor" the sparks
//     skid on is the ground row below that anchor; the rising motes are real world points whose z only grows;
//   * one-shot timing is unchanged from upstream (1.35 s): `t < 0` clamps to 0, `t >= duration` returns []; every
//     stage (flash / cross / thin ring / soft ring / twinkles / motes) is a closed-form function of the effect
//     time, so jumping straight to any stage renders exactly like a linear playthrough.

import { TAU, clamp, ease, fitPalette, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, groundDisc, groundRing, px, projectWorld, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/pickups/collect-burst.js";

export const id = "collect-burst";
export const name = "采集爆发";
export const referenceEffectId = "pixelfx:pickups/collect-burst";
export const duration = 1.35;
export const loop = false;
export const defaultSeed = 3;
export const description =
  "固定世界点的采集爆发：地面白闪与光池、贴地弹出的快细环+柔环，正立的光十字与沿弯曲路径甩出、刹车悬停后熄灭的星火，以及飘升光尘，一次性 1.35s。";

export const keyframes = Object.freeze([
  { t: 0.03, label: "白闪炸开" },
  { t: 0.1, label: "光十字与细环" },
  { t: 0.28, label: "柔环跟进" },
  { t: 0.62, label: "星火外抛刹车" },
  { t: 1.02, label: "悬停眨眼" },
  { t: 1.3, label: "尾光消散" },
]);

// ---- timeline ------------------------------------------------------------------------------------

const DUR = duration;
const FLASH_END = 0.07;
const CROSS_END = 0.16;
const RING1_LIFE = 0.32;
const RING2_START = 0.04;
const RING2_LIFE = 0.5;
const GROUND_FLASH_LIFE = 0.18;
const STAR_COUNT = 14;
const MOTE_COUNT = 7;

/** Upstream's `ease.outExpo` (the lib keeps a compact `ease`; this one is only used here). */
const outExpo = (u) => (u >= 1 ? 1 : 1 - Math.pow(2, -10 * u));

// ---- palette (upstream default magenta ramp) -----------------------------------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#1a0516", "#3d0a33", "#701560", "#b0228f", "#f53cd1", "#ff86e6", "#ffd2f6", "#ffffff"];
const C = fitPalette(REF_PALETTE, 8);
const INK = "#0b0814";

// ---- fixed world pickup point --------------------------------------------------------------------

/** The burst pops this far (world units) from the target's feet *at t=0* — a fixed world point. */
export const SITE_OFFSET = Object.freeze({ x: -48, y: 50 });

/** World ground point of the burst. Only queries the anchor at t=0, so a moving actor cannot drag it. */
export function siteOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "target", "feet", 0, { x: 0, y: 0, z: 0 });
  return { x: feet.x + SITE_OFFSET.x, y: feet.y + SITE_OFFSET.y, z: 0 };
}

/** World height of the burst centre: the light cross hangs above the floor pool. */
const HOVER_Z = 14;
/** Local screen y of the floor line under the burst centre (≈ HOVER_Z * heightZ of the default projection). */
const BODY_FLOOR = 12;

// ---- stage functions (pure, closed form) ---------------------------------------------------------

/** Pure description of the flash + light cross at effect time t. */
export function flashAt(t) {
  const uFlash = clamp(t / FLASH_END);
  const flash = t < FLASH_END ? { active: true, u: uFlash, radius: 5.5 * (1 - uFlash) + 1, alpha: 1 - uFlash } : { active: false, u: 1, radius: 0, alpha: 0 };
  const uCross = clamp(t / CROSS_END);
  const k = t < CROSS_END ? 1 - uCross : 0;
  const arm = t < CROSS_END ? 26 * ease.outCubic(Math.min(1, t / 0.03 + 0.4)) * k : 0;
  return { flash, cross: { active: t < CROSS_END, u: uCross, arm, alpha: k, glow: 0.6 * k } };
}

/** Pure description of the two floor rings at effect time t (thin one first, soft one trailing). */
export function ringsAt(t) {
  const u1 = t / RING1_LIFE;
  const u2 = (t - RING2_START) / RING2_LIFE;
  return [
    {
      k: 0,
      active: u1 >= 0 && u1 < 1,
      u: clamp(u1),
      radius: 3 + 23 * outExpo(clamp(u1)),
      alpha: 1.3 - 1.2 * clamp(u1),
      color: u1 < 0.3 ? "#ffffff" : C[6],
      thickness: 1,
    },
    {
      k: 1,
      active: u2 >= 0 && u2 < 1,
      u: clamp(u2),
      radius: 2 + 16 * ease.outCubic(clamp(u2)),
      alpha: 1 - clamp(u2),
      color: C[5],
      thickness: Math.max(1, Math.round(2.6 * (1 - clamp(u2)))),
    },
  ];
}

/** Seed-rolled star sparks: initial heading/speed, a curving turn, a braking drag and a lifetime. */
export function starsOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: STAR_COUNT }, (_, i) => ({
    i,
    a0: (i / STAR_COUNT) * TAU + randRange(S, i, 1, -0.2, 0.2),
    sp0: randRange(S, i, 2, 145, 225) * (i % 3 === 0 ? 1.12 : 0.85),
    turn: (i % 2 ? 1 : -1) * randRange(S, i, 3, 2.5, 5),
    life: randRange(S, i, 4, 0.75, 1.15),
    size: i % 3 === 0 ? 2.6 : randRange(S, i, 5, 1.2, 2),
    color: i % 4 === 0 ? "#ffffff" : i % 2 ? C[6] : C[5],
    phase: randRange(S, i, 6, 0, TAU),
  }));
}

/** Seed-rolled motes floating up out of the pickup after the pop. */
export function motesOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: MOTE_COUNT }, (_, i) => ({
    i,
    delay: randRange(S, i, 21, 0.05, 0.25),
    life: randRange(S, i, 22, 0.5, 0.9),
    x0: randRange(S, i, 23, -8, 8),
    rise: randRange(S, i, 24, 14, 32),
    sway: randRange(S, i, 25, 0, TAU),
  }));
}

const STAR_STEP = 1 / 120;
/** Fixed-step integration of one star up to `age`; pure, so jump-to-time is exact. Returns null when dead. */
export function starAt(star, age) {
  if (!(age > 0) || age >= star.life) return null;
  let x = 0;
  let y = 0;
  let a = star.a0;
  let sp = star.sp0;
  let acc = 0;
  let tick = 0;
  const trail = [[0, 0]];
  while (acc < age) {
    const dt = Math.min(STAR_STEP, age - acc);
    acc += dt;
    // the upstream heading turns while the star is young, the drag brakes it, and the floor turns it back up
    a += star.turn * dt * Math.max(0, 1 - acc * 1.5);
    sp -= sp * 4.3 * dt;
    x += Math.cos(a) * sp * dt;
    y += Math.sin(a) * sp * dt + 6 * acc * dt;
    if (y > BODY_FLOOR) {
      y = BODY_FLOOR;
      a = -Math.abs(a);
      sp *= 0.5;
    }
    if (acc - tick >= 1 / 30 || acc >= age) {
      trail.unshift([x, y]);
      tick = acc;
      if (trail.length > 4) trail.pop();
    }
  }
  const k = 1 - age / star.life;
  const tw = 0.65 + 0.35 * Math.sin(age * 26 + star.phase);
  const wink = k < 0.3 && Math.sin(age * 40 + star.phase) < 0;
  return {
    x,
    y,
    heading: a,
    speed: sp,
    trail,
    k,
    arm: wink ? 0 : Math.max(0, Math.round(star.size * tw * Math.min(1, k * 2.5))),
    alpha: clamp(0.5 + k * 0.5),
  };
}

/** Pure state of one rising mote: a real world point whose z grows with age. */
export function moteAt(site, mote, t) {
  const age = t - mote.delay;
  if (!(age >= 0) || age >= mote.life) return null;
  const u = age / mote.life;
  return {
    age,
    u,
    world: {
      x: site.x + mote.x0 + Math.sin(age * 6 + mote.sway) * 1.5,
      y: site.y,
      z: HOVER_Z + 2 + mote.rise * age,
    },
    alpha: (1 - u) * 1.2,
  };
}

// ---- drawing: ground layer (light pool, ground flash, rings) --------------------------------------

function drawFloor(ctx, project, site, t) {
  // dark seat mark so the pop reads as sitting on the floor
  groundDisc(ctx, project, site, 7, {
    step: 1,
    alphaAt: (u) => 0.32 * (1 - u),
    colorAt: () => INK,
  });
  // a pool of pickup light under the burst
  groundDisc(ctx, project, site, 24, {
    step: 2,
    alphaAt: (u) => 0.24 * (1 - u) * (1 - u),
    colorAt: () => C[4],
  });
  groundDisc(ctx, project, site, 9, {
    step: 1,
    alphaAt: (u) => 0.46 * (1 - u),
    colorAt: (u) => (u < 0.45 ? C[6] : C[5]),
  });
  // the ground flash: a bright disc snapping out under the burst (gone in a few frames)
  const u = t / GROUND_FLASH_LIFE;
  if (u >= 0 && u < 1) {
    const r = 5 + 20 * ease.outCubic(Math.min(1, u * 1.4));
    groundDisc(ctx, project, site, r, {
      step: 2,
      alphaAt: (d) => 0.7 * (1 - d) * (1 - u),
      colorAt: () => (u < 0.35 ? "#ffffff" : C[6]),
    });
  }
}

function drawRings(ctx, project, site, t) {
  for (const ring of ringsAt(t)) {
    if (!ring.active || ring.radius < 1) continue;
    // each ring is a real world circle: a projected polyline on the floor plane (oblique depth ellipse)
    groundRing(ctx, project, site, {
      radius: ring.radius,
      thickness: ring.thickness,
      color: ring.color,
      alpha: clamp(ring.alpha),
      segments: Math.max(28, Math.ceil(ring.radius * 1.8)),
    });
    if (ring.k === 0 && ring.u < 0.45) {
      // a glint riding the near edge of the freshest ring
      const q = projectWorld(project, { x: site.x, y: site.y + ring.radius, z: 0 });
      sparkle(ctx, q.x, q.y, ring.u < 0.18 ? 2 : 1, "#ffffff", C[6], 0.7 * (1 - ring.u / 0.45));
    }
    // light caught on the floor just inside the ring
    for (const s of [-1, 1]) {
      const q = projectWorld(project, { x: site.x + s * ring.radius * 0.75, y: site.y, z: 0 });
      glowPx(ctx, q.x, q.y - 1, 5, C[5], 0.22 * clamp(ring.alpha) * 0.6);
    }
  }
}

// ---- drawing: the billboard burst (world layer) ---------------------------------------------------

function drawFlash(ctx, project, site, t) {
  const body = project({ x: site.x, y: site.y, z: HOVER_Z });
  const stage = flashAt(t);
  if (stage.flash.active) {
    const R = Math.max(0, Math.round(stage.flash.radius));
    for (let dy = -R; dy <= R; dy++) {
      const w = Math.floor(Math.sqrt(Math.max(0, R * R - dy * dy)));
      for (let dx = -w; dx <= w; dx++) px(ctx, body.x + dx, body.y + dy, "#ffffff", 1);
    }
  }
  if (stage.cross.active) {
    const { arm, alpha, glow } = stage.cross;
    const L = Math.max(0, Math.round(arm));
    for (let d = 1; d <= L; d++) {
      const u = d / Math.max(1, L);
      const color = u < 0.3 ? "#ffffff" : u < 0.65 ? C[6] : C[5];
      const a = (u < 0.5 ? 1 : (1 - u) * 2) * clamp(0.5 + alpha);
      px(ctx, body.x + d, body.y, color, a);
      px(ctx, body.x - d, body.y, color, a);
      if (d <= Math.round(L * 0.6)) {
        px(ctx, body.x, body.y + d, color, a * 0.85);
        px(ctx, body.x, body.y - d, color, a * 0.85);
      }
    }
    glowPx(ctx, body.x, body.y, Math.max(1, 20 * alpha + 4), C[5], glow);
  }
}

function drawStars(ctx, project, site, t, seed) {
  const body = project({ x: site.x, y: site.y, z: HOVER_Z });
  for (const star of starsOf(seed)) {
    const age = t;
    const st = starAt(star, age);
    if (!st) continue;
    // short fading trail (oldest sample first)
    for (let i = st.trail.length - 1; i >= 1; i--) {
      const [tx, ty] = st.trail[i];
      px(ctx, body.x + tx, body.y + ty, i < 2 ? C[5] : C[4], (1 - i / 4) * st.k * 0.9);
    }
    const X = body.x + st.x;
    const Y = body.y + st.y;
    if (st.arm > 0) sparkle(ctx, X, Y, st.arm, star.color, C[5], clamp(0.55 + st.k * 0.45));
    else px(ctx, X, Y, star.color, 0.5 * st.k);
    glowPx(ctx, X, Y, 3 + st.arm * 2, star.color, 0.26 * st.k);
  }
}

function drawMotes(ctx, project, site, t, seed) {
  for (const mote of motesOf(seed)) {
    const st = moteAt(site, mote, t);
    if (!st) continue;
    const p = projectWorld(project, st.world);
    px(ctx, p.x, p.y, st.u < 0.5 ? C[6] : C[5], clamp(st.alpha));
    px(ctx, p.x, p.y - 1, C[5], clamp(st.alpha * 0.55));
    glowPx(ctx, p.x, p.y, 3, C[5], 0.22 * clamp(st.alpha));
  }
}

function drawLight(ctx, project, site, t) {
  const k = clamp(1 - t / 0.9);
  if (k <= 0) return;
  const body = project({ x: site.x, y: site.y, z: HOVER_Z });
  glowPx(ctx, body.x, body.y, 14 + 8 * (1 - k), C[5], 0.3 * k);
  glowPx(ctx, body.x, body.y, 26, C[3], 0.12 * k);
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (one-shot: `t < 0` clamps to 0, `t >= duration` returns [])
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  if (Number.isFinite(t) && t >= DUR) return [];
  const time = Number.isFinite(t) ? Math.max(0, t) : 0;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const site = siteOf(resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  return [
    {
      id: "collect-floor",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawFloor(ctx, project, site, time);
      },
    },
    {
      id: "collect-rings",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawRings(ctx, project, site, time);
      },
    },
    {
      id: "collect-flash",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFlash(ctx, project, site, time);
      },
    },
    {
      id: "collect-stars",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawStars(ctx, project, site, time, seed);
      },
    },
    {
      id: "collect-motes",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawMotes(ctx, project, site, time, seed);
      },
    },
    {
      id: "collect-light",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawLight(ctx, project, site, time);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx collect-burst, MIT) for the horizontal reference canvas. */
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
    duration: DUR,
    loop: false,
    siteOffset: SITE_OFFSET,
    hoverZ: HOVER_Z,
    bodyFloor: BODY_FLOOR,
    flashEnd: FLASH_END,
    crossEnd: CROSS_END,
    ring1Life: RING1_LIFE,
    ring2Start: RING2_START,
    ring2Life: RING2_LIFE,
    groundFlashLife: GROUND_FLASH_LIFE,
    starCount: STAR_COUNT,
    moteCount: MOTE_COUNT,
  }),
  siteOf,
  flashAt,
  ringsAt,
  starsOf,
  starAt,
  motesOf,
  moteAt,
});