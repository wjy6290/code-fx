// Sample — pixelfx explosions/firework-rocket, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/explosions/firework-rocket.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the flare/glitter are adapted from Sprite Fusion's sparkle, MIT).
// Beats kept: a rocket fizzes off the ground on a sparkling gold trail, coasts up, and bursts into a palm of heavy
// gold fronds that arc out, droop on glittering trails and crackle at the tips, leaving the gold dust hanging
// (~3.8 s one-shot).
//
// Oblique rebuild:
//   * the pad is a fixed point in front of the caster: `novaOrigin(feet@0) + facing * 12` — a ground launch point
//     that turns with the eight ground directions (so this sample is direction-sensitive, unlike the radial blasts);
//   * the rocket climbs straight up above that pad to z = 88 world units; its trace (sparks + gold glitter + vapour
//     thread) is a closed-form ejection from the rocket's own analytic position/velocity at each tabulated birth time,
//     so jump-to-time is exact;
//   * the palm fronds are exponential-drag + gravity bodies with a real 3D velocity (laid out camera-facing over the
//     pad with a little depth per frond), so each frond's trail is a projected world polyline; the tips shed glitter
//     and crackle in white/cyan pops when they die;
//   * the ground gets the launch flash, a light pool and the smoke the pad smoulders for a while;
//   * one-shot identity preserved: 3.8 s, empty at/after the duration, the late gold embers keep the tail frame alive.

import {
  TAU,
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  linePx,
  makeR,
  novaOrigin,
  forwardOf,
  projectWorld,
  px,
  rect,
  rightOf,
  sanitizeSeed,
  smooth,
  sparkle,
  style,
  tabulate,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/explosions/firework-rocket.js";

export const id = "firework-rocket";
export const name = "烟花火箭";
export const referenceEffectId = "pixelfx:explosions/firework-rocket";
export const duration = 3.8;
export const loop = false;
export const defaultSeed = 12;
export const description =
  "施法者前方的地面发射点：点火火星与烟 → 火箭拖着金色火星/烟丝垂直升空（微摆）→ 1.05s 高空爆裂成金色棕榈伞（九条拖尾彗尾下垂）+ 白青噼啪 → 金粉/余烬飘落；地面留发射光与余烟。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "地面点火 / 发射光" },
  { t: 0.5, label: "火箭升空 / 金色尾迹" },
  { t: 1.05, label: "高空爆裂 / 八芒闪光" },
  { t: 1.35, label: "棕榈伞张开" },
  { t: 2, label: "彗尾下垂 / 金粉飘落" },
  { t: 2.9, label: "尾端噼啪" },
  { t: 3.75, label: "余烬散尽（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream firework-rocket.js) ----------------------------------------
const DURATION = 3.8;
const HIT_T = 1.05; // the burst instant = the anchor query time (upstream FLY)
const FLY = 1.05; // the climb
const BURST_Z = 88; // burst height above the pad (world units; upstream HIGH 192 px remapped to the 320x180 stage)
const LAUNCH_D = 12; // the pad sits this far in front of the caster's feet@0
const DRAG = 1.6; // the fronds' exponential drag (upstream 1.35, retuned for the shorter oblique stage)
const GRAV = 55; // gravity on the fronds (upstream 105 px/s^2, retuned with DRAG)
const TRAIL = 1.15; // a frond's trail length in seconds (upstream TRAIL)
const TRAIL_STEPS = 10; // samples per frond trail polyline
const N_FRONDS = 9; // the palm's heavy comets

// upstream firework-rocket palettes (MIT): gold body + cyan tips
const C = fitPalette(["#2a1406", "#6a3a0c", "#b8701a", "#f0a830", "#ffd860", "#fff2b0", "#ffffff"], 7);
const T = fitPalette(["#0c2a3a", "#1a5a78", "#36a2c8", "#7cd8f0", "#c8f4ff", "#ffffff"], 6);
const WHITE = "#ffffff";

/** The launch pad: a fixed point `LAUNCH_D` in front of the caster's feet@0 (turns with the facing). */
export function siteOf(options = {}) {
  const origin = novaOrigin(options.resolveAnchor, { x: -70, y: 34, z: 0 });
  return forwardOf(origin, options.facing ?? { x: 1, y: 0 }, LAUNCH_D);
}

/** The burst point: straight up BURST_Z world units from the pad. */
export function burstOf(options = {}) {
  const site = siteOf(options);
  return { x: site.x, y: site.y, z: BURST_Z };
}

/** The pad's "right" ground vector for the current facing (the rocket's lateral sway axis). */
function rightOfOptions(options = {}) {
  return rightOf(options.facing ?? { x: 1, y: 0 });
}

/** The rocket's lateral sway (world units along the pad's right vector; upstream `Math.sin(t * 8) * 1.6 * t / FLY`). */
export function rocketSway(t) {
  const u = clamp(t / FLY);
  return Math.sin(t * 8) * 1.6 * u;
}

/** The rocket's world position at t (before/at the burst). */
export function rocketAt(t, options = {}) {
  const site = siteOf(options);
  const right = rightOfOptions(options);
  const sway = rocketSway(t);
  return {
    x: site.x + right.x * sway,
    y: site.y + right.y * sway,
    z: BURST_Z * ease.outQuad(clamp(t / FLY)),
  };
}

/** The rocket's analytic velocity (finite difference of the closed form, exact enough and still pure). */
export function rocketVelAt(t, options = {}) {
  const a = rocketAt(Math.max(0, t - 1e-3), options);
  const b = rocketAt(t + 1e-3, options);
  return { x: (b.x - a.x) / 2e-3, y: (b.y - a.y) / 2e-3, z: (b.z - a.z) / 2e-3 };
}

/**
 * One palm frond position: horizontal displacement with exponential drag along the pad's right vector, vertical
 * displacement with the same drag plus gravity (upstream `f.vx -= f.vx * DRAG * dt`, `f.vy -= f.vy * DRAG * dt - G * dt`).
 */
export function frondPosOf(frond, age, burst) {
  if (age <= 0) return { x: burst.x, y: burst.y, z: burst.z };
  const ek = Math.exp(-DRAG * age);
  const h = (v) => (v / DRAG) * (1 - ek);
  const zV = ((frond.v0z + GRAV / DRAG) / DRAG) * (1 - ek) - (GRAV / DRAG) * age;
  return { x: burst.x + h(frond.v0hx), y: burst.y + h(frond.v0hy), z: Math.max(0, burst.z + zV) };
}

/** The nine palm fronds: heavy comets thrown up and out in the vertical plane over the pad's right vector. */
export function frondsOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let i = 0; i < N_FRONDS; i += 1) {
    const r = makeR(S, i, 500);
    const a = -Math.PI / 2 + ((i - 4) / 4) * 1.4 + r.range(-0.1, 0.1);
    const sp = r.range(108, 126) * (1 - (0.12 * Math.abs(i - 4)) / 4);
    // the palm fan is laid out camera-facing (world x) with a little depth per frond, so it always reads as a palm
    list.push({
      i,
      born: FLY,
      v0hx: Math.cos(a) * sp,
      v0hy: Math.cos(a) * sp * 0.3 * Math.sin(i * 1.9 + 0.4),
      v0z: -Math.sin(a) * sp,
      life: r.range(1.8, 2.15),
      seed: r.range(0, 100),
    });
  }
  return list;
}

/** Sparks and gold glitter the climbing rocket spits out (closed-form ejection from the analytic rocket path). */
export function traceOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const sparks = tabulate(S, 74, 600, (r) => ({
    born: r.range(0, FLY),
    life: r.range(0.15, 0.4),
    side: r.range(-0.45, 0.45),
    spread: r.range(30, 110),
    g: 140,
  }));
  const glitter = tabulate(S, 26, 700, (r) => ({
    born: r.range(0, FLY),
    life: r.range(0.45, 0.95),
    dx: r.range(-6, 6),
    dz: r.range(2, 6),
    col: r.next() < 0.5 ? C[5] : WHITE,
    size: r.next() < 0.15 ? 1.2 : 0.5,
  }));
  const puffs = tabulate(S, 16, 800, (r) => ({
    born: r.range(0, FLY),
    life: r.range(0.6, 1.1),
    dx: r.range(-4, 4),
    dz: r.range(4, 12),
    size: r.range(1.2, 2.2),
  }));
  return { sparks, glitter, puffs };
}

/** A spark's world position: ejected from the rocket at `born`, then a plain ballistic arc. */
function sparkPos(spark, t, options) {
  const at = rocketAt(spark.born, options);
  const vel = rocketVelAt(spark.born, options);
  const right = rightOfOptions(options);
  const age = t - spark.born;
  return {
    x: at.x + right.x * Math.cos(spark.side) * spark.spread * age * 0.35 + vel.x * age * 0.15,
    y: at.y + right.y * Math.cos(spark.side) * spark.spread * age * 0.35 + vel.y * age * 0.15,
    z: Math.max(0.4, at.z + (Math.sin(spark.side) * spark.spread + vel.z * 0.2) * age - 0.5 * spark.g * age * age),
  };
}

/** Glitter left hanging on the climb: it twinkles and falls (upstream P.STAR). */
function glitterPos(speck, t, options) {
  const at = rocketAt(speck.born, options);
  const age = t - speck.born;
  return { x: at.x + speck.dx, y: at.y, z: Math.max(0.5, at.z + speck.dz + 6 * age - 0.5 * 24 * age * age) };
}

/** The fronds' glitter/shed specks (each frond sheds constantly; tabulated, closed-form). */
export function frondGlitterOf(burst, fronds, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (const frond of fronds) {
    for (let j = 0; j < 4; j += 1) {
      const r = makeR(S, frond.i * 5 + j, 900);
      const born = FLY + frond.life * r.range(0.15, 0.85);
      list.push({
        frond,
        born,
        life: r.range(0.5, 1.1),
        dx: r.range(-1, 1),
        dz: r.range(-1, 1),
        vx: r.range(-5, 5),
        col: r.next() < 0.6 ? C[5] : WHITE,
        size: r.next() < 0.12 ? 1.2 : 0.5,
        fall: r.range(10, 24),
      });
    }
  }
  return list;
}

/** The white/cyan crackle at each frond tip when it dies (upstream `pops`). */
export function popsOf(fronds, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (const frond of fronds) {
    for (let j = 0; j < 4; j += 1) {
      const r = makeR(S, frond.i * 7 + j, 1100);
      list.push({ frond, t0: FLY + frond.life + r.range(0, 0.2), life: r.range(0.06, 0.12), c: r.next() < 0.5 ? WHITE : T[3] });
    }
  }
  return list;
}

/** Late gold embers that outlive the palm and keep the one-shot's tail frame alive. */
export function lingerOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 40, 1300, (r, i) => {
    const a = r.range(0, TAU);
    const d = r.range(0, 46);
    const born = r.range(1.6, 2.9);
    return {
      born,
      life: i % 4 === 0 ? DURATION - born : r.range(0.6, 1.2),
      x: burst.x + Math.cos(a) * d,
      y: burst.y + Math.sin(a) * d,
      z: Math.max(2, burst.z + r.range(-30, 20)),
      vx: r.range(-4, 4),
      vy: r.range(-4, 4),
      g: r.range(8, 20),
      col: [C[5], C[4], WHITE, T[4]][i % 4],
      size: r.range(0.5, 1.2),
    };
  });
}

// ---- drawing ----------------------------------------------------------------------------------------

/** The rocket: a little tube on a stick with a flickering white-hot tail + its trace (sparks, glitter, vapour). */
function drawRocket(ctx, project, t, options, seed) {
  if (t >= FLY) return;
  const at = rocketAt(t, options);
  const p = projectWorld(project, at);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  // the stick + body + cap, then the tail flame
  linePx(ctx, X, Y + 4, X, Y + 12, "#5a4030", 1);
  rect(ctx, X - 1, Y - 3, 3, 7, "#b8303a", 1);
  px(ctx, X - 1, Y - 3, "#e86070", 1);
  px(ctx, X, Y - 4, "#d8d0c0", 1);
  const fl = 2 + (Math.sin(t * 70) > 0 ? 1 : 0);
  linePx(ctx, X, Y + 4, X, Y + 4 + fl, WHITE, 1);
  px(ctx, X, Y + 5 + fl, C[5], 0.9);
  glowPx(ctx, X, Y + 5, 9, C[4], 0.6);
  const { sparks, glitter, puffs } = traceOf(seed);
  for (const spark of sparks) {
    const age = t - spark.born;
    if (age < 0 || age > spark.life) continue;
    const k = 1 - age / spark.life;
    const wp = sparkPos(spark, t, options);
    const prev = sparkPos(spark, Math.max(spark.born, t - 0.03), options);
    const pp = projectWorld(project, prev);
    const q = projectWorld(project, wp);
    linePx(ctx, pp.x, pp.y, q.x, q.y, k > 0.5 ? C[5] : C[3], 0.8 * k);
    px(ctx, q.x, q.y, k > 0.6 ? WHITE : C[4], k);
    if (k > 0.5) glowPx(ctx, q.x, q.y, 3, C[4], 0.2 * k);
  }
  for (const speck of glitter) {
    const age = t - speck.born;
    if (age < 0 || age > speck.life) continue;
    const k = 1 - age / speck.life;
    const wp = glitterPos(speck, t, options);
    const q = projectWorld(project, wp);
    px(ctx, q.x, q.y, speck.col, k * (0.55 + 0.45 * Math.sin(t * 40 + speck.born * 90)));
    if (speck.size > 1) {
      px(ctx, q.x - 1, q.y, speck.col, 0.5 * k);
      px(ctx, q.x + 1, q.y, speck.col, 0.5 * k);
    }
  }
  for (const puff of puffs) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const k = 1 - age / puff.life;
    const at2 = rocketAt(puff.born, options);
    const q = projectWorld(project, { x: at2.x + puff.dx, y: at2.y, z: Math.max(0.5, at2.z + puff.dz * age * 1.6) });
    const r = Math.round(puff.size * (0.6 + age * 2));
    if (r < 1) continue;
    style(ctx, "#4a4458", 0.28 * k);
    ctx.fillRect(Math.round(q.x) - r, Math.round(q.y), r * 2 + 1, 1);
    style(ctx, "#5c5666", 0.18 * k);
    ctx.fillRect(Math.round(q.x), Math.round(q.y) - 1, r + 1, 1);
  }
}

/** The palm: each frond is a thick gold trail polyline with a hot head; late in life it flickers out, then pops. */
function drawFronds(ctx, project, t, burst, options, seed) {
  const fronds = frondsOf(burst, seed);
  for (const frond of fronds) {
    const age = t - FLY;
    if (age < 0 || age > frond.life) continue;
    const k = age / frond.life;
    if (k > 0.8 && Math.sin(t * 55 + frond.seed) < 0) continue;
    // the trail: samples of the frond's own closed-form path, projected as a real world polyline
    const pts = [];
    for (let j = 0; j <= TRAIL_STEPS; j += 1) {
      const a = age - (TRAIL * j) / TRAIL_STEPS;
      if (a <= 0) break;
      pts.push({ a, p: projectWorld(project, frondPosOf(frond, a, burst)) });
    }
    for (let j = 1; j < pts.length; j += 1) {
      const u = (age - pts[j].a) / TRAIL;
      const ramp = u < 0.08 ? C[6] : u < 0.25 ? C[5] : u < 0.5 ? C[4] : u < 0.75 ? C[3] : C[2];
      const alpha = Math.pow(1 - u, 0.6) * (1.25 - k * 0.45);
      const p0 = pts[j - 1].p;
      const p1 = pts[j].p;
      linePx(ctx, p0.x, p0.y, p1.x, p1.y, ramp, alpha);
      if (u < 0.7) linePx(ctx, p0.x + 1, p0.y, p1.x + 1, p1.y, u < 0.25 ? C[5] : u < 0.5 ? C[3] : C[2], alpha * 0.85);
      if (u < 0.35) linePx(ctx, p0.x, p0.y + 1, p1.x, p1.y + 1, C[3], alpha * 0.6);
    }
    const head = projectWorld(project, frondPosOf(frond, age, burst));
    rect(ctx, head.x - 0.5, head.y - 0.5, 2, 2, k < 0.5 ? WHITE : C[6], 1);
    if (k < 0.6) {
      for (const [dx, dy] of [
        [-1, 0],
        [2, 0],
        [0, -1],
        [0, 2],
      ]) {
        px(ctx, head.x + dx, head.y + dy, C[5], 0.9);
      }
    }
    glowPx(ctx, head.x, head.y, 10, C[4], 0.6 * (1 - k * 0.5));
  }
  void options;
}

/** The burst flare (8 rays turning, white heart) at the projection of the burst point. */
function drawFlash(ctx, project, t, burst) {
  const b = t - FLY;
  if (b < 0 || b >= 0.26) return;
  const u = b / 0.26;
  const L = 30 * Math.pow(1 - u, 1.3);
  const p = projectWorld(project, burst);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  for (let i = 0; i < 8; i += 1) {
    const diag = i % 2 === 1;
    const an = u * 0.5 + (i * TAU) / 8;
    const len = diag ? L * 0.45 : L;
    const ca = Math.cos(an);
    const sa = Math.sin(an);
    for (let d = 0; d <= len; d += 0.5) {
      const v = len > 0 ? d / len : 0;
      px(ctx, X + ca * d, Y + sa * d, v < 0.3 ? WHITE : v < 0.65 ? C[5] : C[4], v < 0.7 ? 1 : 1 - (v - 0.7) / 0.35);
    }
  }
  if (b < 0.07) disc(ctx, X, Y, 2.5, WHITE);
  glowPx(ctx, X, Y, 4 + L * 1.2, C[4], 0.35);
}

/** The fronds' glitter, their tip crackle, and the late gold embers. */
function drawGlitter(ctx, project, t, burst, options, seed) {
  const fronds = frondsOf(burst, seed);
  const glitter = frondGlitterOf(burst, fronds, seed);
  for (const speck of glitter) {
    const age = t - speck.born;
    if (age < 0 || age > speck.life) continue;
    const k = 1 - age / speck.life;
    const base = frondPosOf(speck.frond, speck.born - FLY, burst);
    const wp = {
      x: base.x + speck.dx + speck.vx * age,
      y: base.y + speck.dz,
      z: Math.max(0.4, base.z + 4 * age - 0.5 * speck.fall * age * age),
    };
    const q = projectWorld(project, wp);
    px(ctx, q.x, q.y, speck.col, k * (0.5 + 0.5 * Math.sin(t * 36 + speck.born * 70)));
    if (speck.size > 1) {
      px(ctx, q.x - 1, q.y, speck.col, 0.5 * k);
      px(ctx, q.x + 1, q.y, speck.col, 0.5 * k);
    }
  }
  for (const pop of popsOf(fronds, seed)) {
    const u = (t - pop.t0) / pop.life;
    if (u < 0 || u > 1) continue;
    const at = frondPosOf(pop.frond, pop.frond.life, burst);
    const q = projectWorld(project, at);
    sparkle(ctx, q.x, q.y, 2.8 * Math.sin(Math.PI * u), pop.c, T[2], 0.5);
  }
  for (const ember of lingerOf(burst, seed)) {
    const age = t - ember.born;
    if (age < 0 || age > ember.life) continue;
    const k = 1 - age / ember.life;
    const q = projectWorld(project, {
      x: ember.x + ember.vx * age,
      y: ember.y + ember.vy * age,
      z: Math.max(0.4, ember.z + 3 * age - 0.5 * ember.g * age * age),
    });
    const twinkle = 0.5 + 0.5 * Math.sin(t * 31 + ember.life * 90);
    px(ctx, q.x, q.y, k > 0.45 ? ember.col : C[4], Math.min(1, (0.3 + k) * twinkle));
    if (k > 0.5) glowPx(ctx, q.x, q.y, 2, ember.col, 0.16 * k);
  }
  void options;
}

// ---- sample contract --------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number;y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = siteOf(options);
  const burst = burstOf(options);
  const groundPoint = { x: site.x, y: site.y };
  const items = [];

  // the pad: ignition light, a light pool while the rocket climbs, and the smoke it smoulders afterwards
  items.push(
    groundItem("rocket-pad", groundPoint, (ctx, project) => {
      const launch = 1 - smooth(0.1, 0.8, time);
      groundDisc(ctx, project, groundPoint, 20, {
        step: 3,
        alphaAt: (u) => 0.45 * launch * (1 - u) * (1 - u),
        colorAt: () => C[3],
      });
      const climb = smooth(0, 0.12, time) * (1 - smooth(FLY, FLY + 0.9, time));
      if (climb > 0.01) {
        groundDisc(ctx, project, groundPoint, 9, {
          step: 2,
          alphaAt: (u) => 0.35 * climb * (1 - u) * (1 - u),
          colorAt: () => C[4],
        });
      }
      const smoulder = smooth(0.05, 0.4, time) * (1 - smooth(DURATION - 1.1, DURATION - 0.06, time));
      if (smoulder > 0.01) {
        groundDisc(ctx, project, groundPoint, 12, {
          step: 2,
          alphaAt: (u) => 0.3 * smoulder * (1 - u) * (1 - u),
          colorAt: () => "#3a3340",
        });
      }
    }),
  );

  if (time < FLY) items.push(worldItem("rocket-climb", groundPoint, (ctx, project) => drawRocket(ctx, project, time, options, seed)));
  if (time >= FLY && time < FLY + 0.26) {
    items.push(worldItem("rocket-flash", { x: burst.x, y: burst.y }, (ctx, project) => drawFlash(ctx, project, time, burst)));
  }
  if (time >= FLY) items.push(worldItem("rocket-fronds", groundPoint, (ctx, project) => drawFronds(ctx, project, time, burst, options, seed)));
  if (time >= FLY) {
    items.push(worldItem("rocket-glitter", groundPoint, (ctx, project) => drawGlitter(ctx, project, time, burst, options, seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx explosions/firework-rocket, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "sky",
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    hitTime: HIT_T,
    fly: FLY,
    burstZ: BURST_Z,
    launchDistance: LAUNCH_D,
    drag: DRAG,
    gravity: GRAV,
    trail: TRAIL,
    fronds: N_FRONDS,
    duration: DURATION,
    trailSteps: TRAIL_STEPS,
  }),
  siteOf,
  burstOf,
  rocketSway,
  rocketAt,
  rocketVelAt,
  frondPosOf,
  frondsOf,
  traceOf,
  frondGlitterOf,
  popsOf,
  lingerOf,
  palette: C,
  tips: T,
});