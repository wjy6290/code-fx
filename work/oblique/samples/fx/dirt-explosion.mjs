// Sample — pixelfx explosions/dirt-explosion, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/explosions/dirt-explosion.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the earth recipe itself is adapted from Sprite Fusion's explosion,
// MIT). Beats kept: a buried charge goes off — a white-hot flash out of the floor, a V of dirt clods and grit thrown
// high, a brown dust plume that billows and settles, a dust skirt rolling out along the floor, the clods thudding
// back down and kicking up their own dust, and a crater left behind that slowly fades (~3.6 s one-shot).
//
// Oblique rebuild:
//   * the charge is committed to the target's `feet@0` ground point (a ground blast), so the crater, the ring, the
//     dust and every landing point share one fixed world anchor and jumping to any t rebuilds the same blast;
//   * the flash/crater/ring/light pool are world-plane shapes projected by the host: the crater is a projected dark
//     pit with a lit far rim and a heaped earth lip, the shock ring is a real ground annulus, never a squashed
//     side-view ellipse;
//   * clods and grit are closed-form ballistic bodies (with bounce) whose height z comes from the shared `ballistic`
//     helper: they fly, land, hop and settle to exactly z = 0, and their height is exposed through `debug`;
//   * the dust plume/skirt/soil lobes are closed-form puffs at real world positions with a real z, bucketed by ground
//     depth so the host sorts them behind/in front of the actor like any other world item;
//   * one-shot identity preserved: 3.6 s, empty at/after the duration, the late settling dust keeps the tail alive.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  debrisChunk,
  dustPuff,
  ease,
  fitPalette,
  flashBurst,
  glowPx,
  groundDisc,
  groundItem,
  groundNovaBand,
  groundRing,
  makeR,
  mixHex,
  projectWorld,
  px,
  sanitizeSeed,
  smooth,
  style,
  tabulate,
  targetGround,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/explosions/dirt-explosion.js";

export const id = "dirt-explosion";
export const name = "泥土爆炸";
export const referenceEffectId = "pixelfx:explosions/dirt-explosion";
export const duration = 3.6;
export const loop = false;
export const defaultSeed = 3;
export const description =
  "目标地面下的闷雷式土爆：地面白热闪光 → 土块与砂砾成 V 形抛上天（真实 z 抛物、落地弹跳后归零）→ 土黄尘柱/尘裙沿地面滚出 + 冲击土环 → 落块二次扬尘 → 地面留下焦坑（暗坑+受光远壁+堆土唇）缓慢淡去。";

export const keyframes = Object.freeze([
  { t: 0.02, label: "地面白热闪光" },
  { t: 0.16, label: "土块与砂砾抛升" },
  { t: 0.45, label: "冲击土环抵达" },
  { t: 0.8, label: "尘柱 / 尘裙翻滚" },
  { t: 1.5, label: "土块落地二次扬尘" },
  { t: 2.4, label: "尘土沉降" },
  { t: 3.55, label: "焦坑淡去（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream dirt-explosion.js) -----------------------------------------
const DURATION = 3.6;
const HIT_T = 0; // the charge blows at t = 0
const CRATER_R = 22; // crater half-width (world units; upstream 28 design px)
const RING_R = 62; // the ground dust ring's final radius (upstream 90 design px, remapped)
const RING_T = 0.45; // ...and its travel time (upstream `t / 0.45`)
const G = 300; // world units / s^2 for the clods / grit
const BUCKETS = 6; // ground-depth buckets the flying dust is sorted into

const E = fitPalette(["#1c1610", "#33281c", "#4f3f2c", "#6e5a40", "#927a58", "#b89f78", "#dcc8a2"], 7);
const F = fitPalette(PAL.fire, 8);
const DUST = mixHex(E[4], "#968c96", 0.2);
const SOIL = mixHex(E[3], "#5a505a", 0.2);
const DARK = mixHex(E[2], "#3c343c", 0.3);
const CLOD = { light: E[5], body: E[3], shade: E[2] };

/** The committed blast site: the target's ground point when the charge blows. */
export function siteOf(options = {}) {
  return targetGround(options.resolveAnchor, HIT_T, { x: 82, y: -30, z: 0 });
}

/** The expanding ground dust ring's radius (world units). */
export function ringRadius(t) {
  if (t < 0) return 0;
  return RING_R * ease.outCubic(clamp(t / RING_T));
}

/** The crater's opening radius (world units) — it opens in the first 0.12 s. */
export function craterRadius(t) {
  return CRATER_R * ease.outCubic(clamp(t / 0.12));
}

/** A unit ground direction from a random stream. */
function dirOf(r) {
  const a = r.range(0, TAU);
  return { a, x: Math.cos(a), y: Math.sin(a) };
}

/** Clods thrown high: 30 tumbling rocks that land, hop once and settle (upstream `clods`, B.CHUNK). */
export function clodsOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 30, 100, (r, i) => {
    const dir = dirOf(r);
    const sp = r.range(48, 120);
    const vz = r.range(70, 150);
    const body = ballistic(r.range(0, 0.06), {
      x0: site.x + r.range(-3, 3),
      y0: site.y + r.range(-3, 3),
      z0: r.range(1, 4),
      vx: dir.x * sp,
      vy: dir.y * sp,
      vz,
      g: G,
      bounce: 1,
      restitution: 0.28,
    });
    return {
      i,
      body,
      landT: body.landT,
      rest: body.groundAt(body.landT + 1e-6),
      size: i < 12 ? r.range(2.6, 3.8) : r.range(1.4, 2.4),
      spin: r.range(0, TAU),
      spinV: r.range(-12, 12),
      heat: r.range(0, 0.35),
      seed: r.range(0, 1),
    };
  });
}

/** Grit in a fan: fast low chips thrown out with the clods (upstream P.GRIT, 300; thinned to 120 for 60 fps). */
export function gritOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 120, 140, (r) => {
    const dir = dirOf(r);
    const sp = r.range(55, 190);
    const body = ballistic(r.range(0, 0.07), {
      x0: site.x + r.range(-3, 3),
      y0: site.y + r.range(-3, 3),
      z0: r.range(0.5, 2),
      vx: dir.x * sp,
      vy: dir.y * sp,
      vz: r.range(30, 100),
      g: 320,
    });
    return { body, life: r.range(0.7, 1.5), color: [E[1], E[2], E[2], E[3], E[3], E[4], E[5]][Math.floor(r.range(0, 7)) % 7], size: r.next() < 0.45 ? 2 : 1 };
  });
}

/** The dust plume punched straight up: lobed puffs at real world positions with a real height. */
export function plumeOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 20, 180, (r) => {
    const dir = dirOf(r);
    return {
      born: r.range(0, 0.14),
      dx: dir.x * r.range(0, 6),
      dy: dir.y * r.range(0, 6),
      drift: r.range(-5, 5),
      rise: r.range(38, 86),
      life: r.range(1.7, 2.7),
      size: r.range(5, 8.5),
      tint: r.next() < 0.6 ? SOIL : DUST,
    };
  });
}

/** Dust riding out on the V, and the low skirt rolling along the floor. */
export function skirtOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 34, 220, (r, i) => {
    const dir = dirOf(r);
    const low = i % 2 === 0;
    return {
      born: r.range(0, 0.12),
      a: dir.a,
      d0: r.range(1, 6),
      sp: low ? r.range(42, 105) : r.range(30, 70),
      rise: low ? r.range(1, 5) : r.range(12, 30),
      life: low ? r.range(1.3, 2.1) : r.range(1.5, 2.4),
      size: low ? r.range(4.5, 7.5) : r.range(4.5, 7),
      tint: low ? DUST : SOIL,
    };
  });
}

/** Dark soil thrown up with it, heavier and lower (upstream the DARK smoke lobe set). */
export function soilOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 10, 260, (r) => {
    const dir = dirOf(r);
    return {
      born: r.range(0, 0.06),
      a: dir.a,
      d0: r.range(0, 5),
      sp: r.range(20, 55),
      rise: r.range(20, 55),
      life: r.range(1.2, 1.8),
      size: r.range(4.5, 7),
      tint: DARK,
    };
  });
}

/** Late settling wisps: they keep the one-shot's tail frame alive (born after the plume, burning to the end). */
export function settleOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 16, 300, (r, i) => {
    const dir = dirOf(r);
    const born = r.range(1.8, 2.6);
    return {
      born,
      dx: dir.x * r.range(6, 26),
      dy: dir.y * r.range(6, 26),
      rise: r.range(6, 18),
      life: i % 3 === 0 ? DURATION - born : r.range(0.7, 1.0),
      size: r.range(3.5, 6),
      tint: r.next() < 0.5 ? DUST : SOIL,
    };
  });
}

/** The dust rings a landing clod kicks up (born at its landing time). */
export function thudsOf(clods) {
  return clods
    .filter((clod) => clod.size > 1.6)
    .map((clod) => ({ clod, born: clod.landT, life: 0.4 + clod.size * 0.12 }));
}

// ---- drawing ----------------------------------------------------------------------------------------

/** The crater: a projected dark pit with a lit far rim and a heaped earth lip; it fades out at the end. */
function drawCrater(ctx, project, site, t) {
  const fade = Math.max(0.06, 1 - smooth(DURATION - 1.0, DURATION - 0.08, t));
  const k = craterRadius(t) / CRATER_R;
  const r = craterRadius(t);
  if (r < 0.6) return;
  groundDisc(ctx, project, site, r, {
    step: 2,
    alphaAt: (u, wx, wy) => fade * (0.85 - u * 0.3),
    colorAt: (u, wx, wy) => (wy < -r * 0.2 ? E[0] : wy < r * 0.25 ? E[1] : E[2]),
  });
  // the lit far rim (a projected world ring, only its far half) and the near rim a step darker
  const n = Math.max(28, Math.ceil(r * 3));
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * TAU;
    const p = projectWorld(project, { x: site.x + Math.cos(a) * r, y: site.y + Math.sin(a) * r, z: 0 });
    const far = Math.sin(a) < -0.15;
    px(ctx, p.x, p.y, far ? E[5] : E[3], fade * (far ? 0.95 : 0.6));
    if (far) px(ctx, p.x, p.y - 1, E[4], fade * 0.6);
  }
  // the lip: dirt heaped around the pit, lit on top
  for (let i = 0; i < 34; i += 1) {
    const rr = (i / 34) * TAU;
    const q = makeR(7, i, 10);
    const d = r * q.range(1.02, 1.3);
    const p = projectWorld(project, { x: site.x + Math.cos(rr) * d, y: site.y + Math.sin(rr) * d, z: 0.3 });
    px(ctx, p.x, p.y, q.next() < 0.5 ? E[4] : E[3], fade * 0.85);
    if (q.next() < 0.4) px(ctx, p.x, p.y - 1, E[5], fade * 0.6);
  }
}

/** The white-hot flash out of the ground (upstream `dome`, t < 0.09). */
function drawFlash(ctx, project, site, t) {
  if (t >= 0.09) return;
  const k = 1 - t / 0.09;
  groundDisc(ctx, project, site, 10 + 22 * (1 - k), {
    step: 2,
    alphaAt: (u) => k * (1 - u) * 0.95,
    colorAt: (u) => (u < 0.45 ? "#ffffff" : u < 0.8 ? F[6] : F[4]),
  });
  flashBurst(ctx, project, { x: site.x, y: site.y, z: 3 + 6 * k }, 8 + 12 * k, F, { alpha: k, white: 0.95 });
}

/** The ground shock ring: a real world-plane annulus of kicked-up dust (upstream `band`). */
function drawRing(ctx, project, site, t) {
  const u = clamp(t / RING_T);
  if (u >= 1) return;
  const r = ringRadius(t);
  if (r < 1) return;
  const k = 1.1 - u;
  groundNovaBand(ctx, project, site, {
    radius: r,
    thickness: Math.max(1.2, 3.5 * (1 - u)),
    alpha: k,
    hot: false,
    layers: [
      { inset: 0, color: F[4], alpha: 0.6 * k },
      { inset: 2, color: E[4], alpha: 0.75 * k },
      { inset: 4, color: E[2], alpha: 0.55 * k },
    ],
    segments: Math.max(36, Math.ceil(r * 1.6)),
  });
  // dust kicked up along the front
  const S = sanitizeSeed(7, 1);
  for (let i = 0; i < 26; i += 1) {
    const a = (i / 26) * TAU;
    const z = 1 + (i % 5) + u * (6 + (i % 4) * 3);
    const p = projectWorld(project, { x: site.x + Math.cos(a) * (r + 2), y: site.y + Math.sin(a) * (r + 2), z });
    px(ctx, p.x, p.y, [DUST, SOIL, E[4], E[5]][i % 4], k * (0.6 + 0.4 * Math.sin(a)));
  }
}

/** The warm light the flash throws on the floor (upstream `pool`: 0.5 * (1 - t / 0.3)). */
function drawFloorLight(ctx, project, site, t) {
  const k = Math.max(0, 1 - t / 0.3);
  if (k <= 0.01) return;
  groundDisc(ctx, project, site, 40, {
    step: 3,
    alphaAt: (u) => 0.5 * k * (1 - u) * (1 - u),
    colorAt: () => F[3],
  });
}

/** Grit chips and their short streaks while they are still fast and high. */
function drawGrit(ctx, project, t, grit) {
  for (const g of grit) {
    const age = t - g.body.born;
    if (age < 0 || age > g.life) continue;
    const k = 1 - age / g.life;
    const pos = g.body.groundAt(t);
    const z = g.body.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.2, z) });
    if (z > 0.5) {
      const prev = g.body.prevAt(t, 0.03);
      const pp = projectWorld(project, prev);
      style(ctx, g.color, 0.55 * k);
      ctx.fillRect(Math.round(pp.x), Math.round(pp.y), 1, 1);
      ctx.fillRect(Math.round((pp.x + p.x) / 2), Math.round((pp.y + p.y) / 2), 1, 1);
      px(ctx, p.x, p.y, g.color, k);
    } else {
      style(ctx, g.color, k);
      ctx.fillRect(Math.round(p.x), Math.round(p.y), g.size, 1);
    }
  }
}

/** The dust: plume lobes, V riders, floor skirt, dark soil and the late settling wisps. */
function drawDust(ctx, project, t, site, seed) {
  for (const lobe of plumeOf(site, seed)) {
    const age = t - lobe.born;
    if (age < 0 || age > lobe.life) continue;
    const u = age / lobe.life;
    const k = 1 - u;
    const z = 2 + lobe.rise * ease.outCubic(clamp(age / (lobe.life * 0.72))) + age * 2;
    const world = {
      x: site.x + lobe.dx + lobe.drift * age,
      y: site.y + lobe.dy,
      z,
    };
    dustPuff(ctx, project, world, k, lobe.size * (0.7 + u * 0.9), [lobe.tint, lobe.tint, E[6], DUST], { alpha: 0.95, rise: u * 0.4 });
  }
  for (const lobe of skirtOf(site, seed)) {
    const age = t - lobe.born;
    if (age < 0 || age > lobe.life) continue;
    const u = age / lobe.life;
    const k = 1 - u;
    const d = lobe.d0 + lobe.sp * age * (1 - 0.35 * u);
    const lift = ease.outQuad(clamp(age / lobe.life)) * lobe.rise;
    const world = { x: site.x + Math.cos(lobe.a) * d, y: site.y + Math.sin(lobe.a) * d, z: 1 + lift };
    dustPuff(ctx, project, world, k, lobe.size * (0.65 + u * 0.9), [lobe.tint, lobe.tint, DUST, E[5]], { alpha: 0.8, rise: u * 0.3 });
  }
  for (const lobe of soilOf(site, seed)) {
    const age = t - lobe.born;
    if (age < 0 || age > lobe.life) continue;
    const u = age / lobe.life;
    const k = 1 - u;
    const d = lobe.d0 + lobe.sp * age;
    const world = { x: site.x + Math.cos(lobe.a) * d, y: site.y + Math.sin(lobe.a) * d, z: 1 + ease.outCubic(clamp(age / (lobe.life * 0.7))) * lobe.rise };
    dustPuff(ctx, project, world, k, lobe.size * (0.7 + u * 0.8), [lobe.tint, lobe.tint, E[3], E[4]], { alpha: 0.75 });
  }
  for (const wisp of settleOf(site, seed)) {
    const age = t - wisp.born;
    if (age < 0 || age > wisp.life) continue;
    const u = age / wisp.life;
    const k = 1 - u;
    const world = { x: site.x + wisp.dx * (0.6 + u * 0.4), y: site.y + wisp.dy * (0.6 + u * 0.4), z: 1.5 + wisp.rise * ease.outQuad(clamp(u * 2)) };
    dustPuff(ctx, project, world, k, wisp.size * (0.7 + u * 0.7), [wisp.tint, wisp.tint, DUST, E[5]], { alpha: 0.6 });
  }
}

/** Landing thuds: a puff of dust and a spray of crumbs where a clod comes down (upstream `landed` branch). */
function drawThuds(ctx, project, t, thuds, seed) {
  for (const thud of thuds) {
    const age = t - thud.born;
    if (age < 0 || age > thud.life) continue;
    const u = age / thud.life;
    const k = 1 - u;
    const p = thud.clod.rest;
    dustPuff(ctx, project, { x: p.x, y: p.y, z: 0.8 + age * 6 }, k, thud.clod.size * (0.9 + u), [DUST, DUST, E[5], E[6]], { alpha: 0.7 });
    for (let j = 0; j < 4; j += 1) {
      const q = makeR(seed, thud.clod.i * 7 + j, 400);
      const a = q.range(0, TAU);
      const d = q.range(2, 10) * age * 6;
      const wp = projectWorld(project, { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, z: Math.max(0.2, 1 + q.range(2, 5) * age * 4 - age * age * 30) });
      px(ctx, wp.x, wp.y, j % 2 ? E[4] : E[3], k);
    }
  }
}

/** Ground items: crater, flash, ring, floor light, and grit that has already come to rest on the dirt. */
function drawGround(ctx, project, t, site, grit) {
  drawFloorLight(ctx, project, site, t);
  drawCrater(ctx, project, site, t);
  drawRing(ctx, project, site, t);
  // settled chips: the grit bodies that are on the floor stay there as dirt scattered round the crater
  for (const g of grit) {
    const age = t - g.body.born;
    if (age < 0 || age > 2.6) continue;
    const z = g.body.zAt(t);
    if (z > 0.35) continue;
    const pos = g.body.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.2 });
    const fade = Math.max(0, 1 - age / 2.6) * Math.min(1, age * 6);
    if (fade <= 0.02) continue;
    style(ctx, g.color, fade);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), g.size, 1);
  }
}

// ---- sample contract --------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = siteOf(options);
  const groundPoint = { x: site.x, y: site.y };
  const items = [];
  const clods = clodsOf(site, seed);
  const grit = gritOf(site, seed);
  const thuds = thudsOf(clods);

  // ---- ground layer: flash, floor light, crater, dust ring, settled chips ---------------------------
  items.push(groundItem("dirt-ground", groundPoint, (ctx, project) => drawGround(ctx, project, time, site, grit)));
  if (time < 0.09) items.push(groundItem("dirt-flash", groundPoint, (ctx, project) => drawFlash(ctx, project, site, time)));

  // ---- world layer: clods and grit bucketed by ground depth, then the dust volumes -----------------
  const buckets = Array.from({ length: BUCKETS }, () => []);
  for (const clod of clods) {
    const u = clamp((clod.rest.y - site.y) / 70 + 0.5, 0, 0.999);
    buckets[Math.min(BUCKETS - 1, Math.floor(u * BUCKETS))].push(clod);
  }
  for (let b = 0; b < BUCKETS; b += 1) {
    if (!buckets[b].length) continue;
    items.push(
      worldItem(
        `dirt-clods-${b}`,
        { x: site.x, y: site.y - 35 + ((b + 0.5) / BUCKETS) * 70 },
        (ctx, project) => {
          for (const clod of buckets[b]) {
            if (time < clod.body.born) continue;
            debrisChunk(ctx, project, time, clod.body, {
              shape: "rock",
              size: clod.size * 0.72,
              colors: [E[1], E[2], E[3], E[4], E[5], E[6]],
              heat: Math.max(0, clod.heat - (time - clod.body.born) * 0.3),
              spin: clod.spin,
              spinV: clod.spinV,
              seed,
              i: clod.i,
            });
          }
        },
      ),
    );
  }
  items.push(worldItem("dirt-grit", groundPoint, (ctx, project) => drawGrit(ctx, project, time, grit)));
  items.push(worldItem("dirt-dust", groundPoint, (ctx, project) => drawDust(ctx, project, time, site, seed)));
  items.push(worldItem("dirt-thuds", groundPoint, (ctx, project) => drawThuds(ctx, project, time, thuds, seed)));
  return items;
}

/** Side-view original player (vendored pixelfx explosions/dirt-explosion, MIT) for the horizontal reference canvas. */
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
    hitTime: HIT_T,
    duration: DURATION,
    craterRadius: CRATER_R,
    ringRadius: RING_R,
    ringTime: RING_T,
    gravity: G,
    buckets: BUCKETS,
  }),
  siteOf,
  ringRadius,
  craterRadius,
  clodsOf,
  gritOf,
  plumeOf,
  skirtOf,
  soilOf,
  settleOf,
  thudsOf,
  palette: E,
  fire: F,
});