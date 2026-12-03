// Sample 1 — Pixelfx holy/heal-aoe, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/holy/heal-aoe.js` at 5294518c (see ../vendor/pixelfx/PROVENANCE.md).
// Beats kept: a green seed sinks into the floor, a soft healing ring rolls out across the ground, plus signs of
// light sprout where the ring has passed and float up, the floor stays lit behind the ring and fades.
//
// Oblique rebuild:
//   * the AoE centre is the caster's feet anchor at t=0, queried from the scene (`resolveAnchor("caster", "feet", 0)`)
//     — a cast is committed to that ground point, so jumping to any t gives the same circle;
//   * the ring front radius is a pure function of t and the *distance only* (upstream's outCubic front inverted
//     analytically), so every ground direction is swept at exactly the same moment for the same distance;
//   * plus signs are planted at ground coordinates (x, y) and their birth time is the ring's arrival time for
//     their radius; their rise is an independent z(t) trajectory — the ground position never moves with z;
//   * every ground shape (wash disc, ring, crest, riders) is authored in world coordinates and projected through
//     the host's `project`, never drawn as a screen-space ellipse.

import { PALETTES, TAU, clamp, ease, fitPalette, rand, randRange, sanitizeSeed, seg, smooth, smoothstep } from "../lib/math.mjs";
import { groundDisc, groundRing, glowPx, plusSign, projectWorld, sparkle, worldLine, worldPx, style, pixel } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/holy/heal-aoe.js";

export const id = "heal-aoe";
export const name = "治疗阵";
export const referenceEffectId = "pixelfx:holy/heal-aoe";
export const duration = 2.9;
export const defaultSeed = 6;
export const description = "绿光入地 → 治疗环从脚点扩散 → 环扫过的地面长出十字光点并独立升起 → 余辉渐隐。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "绿光汇聚" },
  { t: 0.3, label: "种子入地 / 环释放" },
  { t: 0.62, label: "环扩散（半径 ~62%）" },
  { t: 1.05, label: "环扫过外圈" },
  { t: 1.62, label: "十字光点升起" },
  { t: 2.3, label: "余辉渐隐" },
]);

// ---- timeline (seconds) -------------------------------------------------------------------------
const SEED_T = 0.3; // the seed lets go and the ring starts rolling
const ROLL = 1.0; // ring reaches REACH after ROLL seconds
const REACH = 96; // world units — the heal radius (world units == design px on the ground plane)
const FADE0 = 1.9; // ground wash starts dissolving
const FADE1 = 2.6; // ...and is gone
const CLEAR = 2.9; // duration: empty by contract from here on
const SITES = 26;

const RAMP = fitPalette(PALETTES.green, 8);

/** Ring front radius (world units) at effect-local time t: upstream `REACH * ease.outCubic(seg(t, SEED, SEED+ROLL))`. */
export function frontRadius(t) {
  if (t < SEED_T) return 0;
  return REACH * ease.outCubic(seg(t, SEED_T, SEED_T + ROLL));
}
/** Exact time the ring front reaches a given ground distance (inverse of the outCubic front, as in upstream). */
export function arrivalTime(distance) {
  const d = clamp(distance / REACH, 0, 0.999);
  return SEED_T + ROLL * (1 - Math.cbrt(1 - d));
}

/** The heal circle centre: the caster's feet when the cast began. */
export function centerOf(resolveAnchor) {
  return anchorOf(resolveAnchor, "caster", "feet", 0, { x: 0, y: 0, z: 0 });
}

/** The 26 plus-sign sites: ground position, ring-arrival birth time, independent z rise/生命. */
export function sitesOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const center = centerOf(resolveAnchor);
  const sites = [];
  for (let i = 0; i < SITES; i++) {
    const a = rand(S, i, 1) * TAU;
    const d = REACH * Math.sqrt(randRange(S, i, 2, 0.04, 0.92));
    const big = i % 5 < 2;
    sites.push({
      i,
      // ground position — x/y never change, z is animated separately in draw
      x: center.x + Math.cos(a) * d,
      y: center.y + Math.sin(a) * d,
      distance: d,
      arrival: arrivalTime(d),
      t0: arrivalTime(d) + rand(S, i, 3) * 0.06,
      rise: randRange(S, i, 4, 18, 34),
      life: randRange(S, i, 5, 0.9, 1.3),
      sway: randRange(S, i, 6, 0, TAU),
      L: big ? 3 + (i % 5 === 0 ? 1 : 0) : i % 5 === 2 ? 1 : 2,
      thick: big ? 3 : 1,
    });
  }
  return { center, sites };
}

// ---- layer 1: the ground wash + rolling ring ----------------------------------------------------

function drawWash(ctx, project, t, center, seed) {
  const fr = frontRadius(t);
  if (fr < 2 || t > FADE1) return;
  const fade = 1 - smooth(FADE0, FADE1, t);
  const S = sanitizeSeed(seed, defaultSeed);
  groundDisc(ctx, project, center, fr + 1, {
    step: 2,
    alphaAt(u, wx, wy) {
      if (u > 1) return 0;
      const d = u * fr;
      const age = t - arrivalTime(d);
      const behind = Math.exp(-Math.max(0, age) / 0.35);
      const frontBand = smoothstep(0.55, 1.0, u) * (t < SEED_T + ROLL + 0.25 ? 1 : 0);
      return clamp((0.06 + behind * 0.34 + frontBand * 0.14) * fade);
    },
    colorAt(u, wx, wy) {
      const n = rand(S, Math.round(wx), Math.round(wy), 1);
      if (n < 0.3) return RAMP[2];
      if (n > 0.9) return RAMP[4];
      return RAMP[3];
    },
  });
}

function drawRing(ctx, project, t, center, seed) {
  if (t < SEED_T) return;
  const u = seg(t, SEED_T, SEED_T + ROLL + 0.25);
  const fr = frontRadius(t);
  const k = u < 0.7 ? 1 : (1 - u) / 0.3;
  if (fr < 1 || k <= 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const thick = Math.max(2, 7 * (1 - u * 0.7));

  // the band itself: a few concentric projected world rings, so its thickness is a real ground width
  for (let i = 0; i < thick; i++) {
    const rr = fr - (i / thick) * thick;
    if (rr < 1) break;
    const col = i < 1 ? RAMP[6] : i < 3 ? RAMP[5] : RAMP[4];
    groundRing(ctx, project, center, {
      radius: rr,
      color: col,
      alpha: k * (1 - i / (thick + 1)),
      segments: Math.max(32, Math.ceil(rr * 1.6)),
    });
  }
  // near-side rim is hotter (screen-facing emphasis, drawn at the projected world points)
  const rimN = Math.max(24, Math.ceil(fr * 1.3));
  for (let i = 0; i < rimN; i++) {
    const a = (i / rimN) * TAU;
    const sin = Math.sin(a);
    if (sin < 0.25) continue; // only the near half of the ring
    const wp = { x: center.x + Math.cos(a) * (fr + 1), y: center.y + sin * (fr + 1), z: 0 };
    const p = projectWorld(project, wp);
    const hot = sin > 0.75 && rand(S, i, 20) > 0.45;
    style(ctx, hot ? RAMP[7] : RAMP[6], k * (0.55 + 0.45 * sin));
    pixel(ctx, p.x, p.y);
    if (hot && rand(S, i, 21) > 0.5) glowPx(ctx, p.x, p.y, 4, RAMP[5], 0.25 * k);
  }
  // crest of little light blades flickering up along the rolling front
  const n = Math.ceil(fr * 0.9);
  for (let j = 0; j < n; j++) {
    if (rand(S, j, Math.floor(t * 20)) > 0.45) continue;
    const g = (j / n) * TAU;
    const h = (1 + rand(S, j, 7) * 4) * k;
    const bx = center.x + Math.cos(g) * fr;
    const by = center.y + Math.sin(g) * fr;
    if (h < 1) continue;
    worldLine(ctx, project, { x: bx, y: by, z: 0 }, { x: bx, y: by, z: h }, RAMP[6], k * (1 - h / (h + 2)));
    worldPx(ctx, project, { x: bx, y: by, z: h }, RAMP[7], k * 0.9);
  }
  // lights riding round the ring as it rolls
  for (let i = 0; i < 14; i++) {
    const g = (i / 14) * TAU + rand(S, i, 9) * 0.3;
    const wp = { x: center.x + Math.cos(g) * fr, y: center.y + Math.sin(g) * fr, z: 1 };
    const p = projectWorld(project, wp);
    const tw = Math.sin(t * 9 + i * 1.7);
    if (tw > 0.1) sparkle(ctx, p.x, p.y, 1 + (tw > 0.7 ? 1 : 0), RAMP[7], RAMP[6], 0.4 * k);
    else worldPx(ctx, project, wp, RAMP[6], 0.8 * k);
  }
  // light pooling under the front
  for (let i = 0; i < 8; i++) {
    const g = (i / 8) * TAU;
    const p = projectWorld(project, { x: center.x + Math.cos(g) * fr, y: center.y + Math.sin(g) * fr, z: 0 });
    glowPx(ctx, p.x, p.y - 1, 14, RAMP[4], 0.14 * k);
  }
}

// ---- layer 2: seed, beam, plus signs, rising dew ---------------------------------------------------

function drawSeed(ctx, project, t, center, seed) {
  if (t > SEED_T + 0.55) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, { x: center.x, y: center.y, z: 0 });
  if (t < SEED_T) {
    const k = clamp(t / SEED_T);
    // motes slide in over the floor, and the seed point brightens
    for (let i = 0; i < 12; i++) {
      const t0 = rand(S, i, 1) * 0.22;
      const life = randRange(S, i, 2, 0.1, 0.2);
      const age = t - t0;
      if (age < 0 || age > life) continue;
      const q = ease.inCubic(age / life);
      const a0 = rand(S, i, 3) * TAU;
      const d0 = randRange(S, i, 4, 24, 50);
      const wp = { x: center.x + Math.cos(a0) * d0 * (1 - q), y: center.y + Math.sin(a0) * d0 * 0.9 * (1 - q), z: 1 + q * 3 };
      const wp2 = { x: center.x + Math.cos(a0) * d0 * (1 - Math.max(0, q - 0.08)), y: center.y + Math.sin(a0) * d0 * 0.9 * (1 - Math.max(0, q - 0.08)), z: 1 + q * 3 };
      worldLine(ctx, project, wp2, wp, RAMP[6], 0.8 * (1 - q * 0.5));
      worldPx(ctx, project, wp, RAMP[5], 0.9);
    }
    // a soft green point sinking into the floor
    sparkle(ctx, p.x, p.y - 1, 1 + Math.round(3 * k * k), RAMP[7], RAMP[6], 0.35 + 0.55 * k);
    glowPx(ctx, p.x, p.y - 1, 8 + 14 * k, RAMP[4], 0.4 * k);
    worldLine(ctx, project, { x: center.x, y: center.y, z: 6 * (1 - k) + 1 }, { x: center.x, y: center.y, z: 1 }, RAMP[5], 0.5 * (1 - k));
  } else {
    const a = t - SEED_T;
    const flare = clamp(1 - a / 0.2);
    if (flare > 0) {
      sparkle(ctx, p.x, p.y - 2, 2 + Math.round(5 * flare), RAMP[7], RAMP[6], 0.5 + 0.5 * flare);
      glowPx(ctx, p.x, p.y - 2, 8 + 18 * flare, RAMP[4], 0.5 * flare);
    }
    // the jet of light that leaps out of the floor and dissolves upward
    const g = seg(a, 0, 0.5);
    if (g > 0 && g < 1) {
      const top = 6 + 46 * ease.outCubic(Math.min(1, g * 2.2)) + 10 * g;
      const bot = 1 + 50 * ease.inQuad(seg(g, 0.35, 1));
      if (top - bot > 2) {
        worldLine(ctx, project, { x: center.x, y: center.y, z: bot }, { x: center.x, y: center.y, z: top }, RAMP[5], 0.9 * (1 - g));
        worldLine(ctx, project, { x: center.x, y: center.y, z: bot + 2 }, { x: center.x, y: center.y, z: top - 2 }, RAMP[7], 0.7 * (1 - g));
        const tp = projectWorld(project, { x: center.x, y: center.y, z: top });
        sparkle(ctx, tp.x, tp.y, 4 * (1 - g) + 1, RAMP[7], RAMP[6], 0.5 * (1 - g));
        glowPx(ctx, tp.x, tp.y, 8, RAMP[5], 0.3 * (1 - g));
      }
    }
  }
}

function drawSprout(ctx, project, site, t) {
  const age = t - site.t0;
  if (age < 0 || age > site.life) return;
  const u = clamp(age / site.life);
  const z = site.rise * ease.outCubic(u) + 1;
  const sway = Math.sin(age * 4 + site.sway) * 1.5 * u;
  const wp = { x: site.x + sway, y: site.y, z };
  const p = projectWorld(project, wp);
  const pop = ease.outBack(clamp(age / 0.12), 2.6);
  const end = site.life - 0.15;
  if (age < 0.04) {
    sparkle(ctx, p.x, p.y, 3, RAMP[7], RAMP[6], 0.5);
  } else if (age < end) {
    const arm = Math.max(1, Math.round(site.L * pop));
    plusSign(ctx, p.x, p.y, arm, site.thick, RAMP, 1, Math.sin(age * 12 + site.sway * 3) > 0.8);
    glowPx(ctx, p.x, p.y, 6 + arm * 2, RAMP[5], 0.26);
  } else {
    const v = (age - end) / 0.15;
    for (const [dx, dy] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const x = p.x + dx * (2 + v * 5);
      const y = p.y + dy * (2 + v * 5) - v * 2;
      style(ctx, v < 0.4 ? RAMP[7] : RAMP[6], 1 - v);
      pixel(ctx, x, y);
    }
  }
  // a thread of light still ties it to the floor while it rises. Sample the actual projected world segment:
  // the plus is *above* the floor on screen, so (p.y - base.y) is negative and the old screen-Y delta gave a
  // zero-length loop. Density comes from the projected distance, positions from project(world point at z).
  if (u < 0.5) {
    const basePoint = projectWorld(project, { x: site.x, y: site.y, z: 0 });
    const screenDist = Math.hypot(p.x - basePoint.x, p.y - basePoint.y);
    const steps = Math.max(2, Math.round(screenDist / 2.5));
    for (let j = 1; j < steps; j++) {
      const q = j / steps;
      const thread = projectWorld(project, { x: site.x + (wp.x - site.x) * q, y: site.y + (wp.y - site.y) * q, z: wp.z * q });
      style(ctx, j < steps * 0.5 ? RAMP[5] : RAMP[4], (1 - q) * (1 - u * 2) * 0.8);
      pixel(ctx, thread.x, thread.y);
    }
  }
  glowPx(ctx, p.x, p.y, 5 + site.L * 2, RAMP[5], (age < end ? 0.2 : 0.2 * (1 - (age - end) / 0.15)));
}

/** Rising dew behind the ring: small embers that lift off the lit floor. */
function dewMotes(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 14 }, (_, i) => {
    const d = REACH * Math.sqrt(randRange(S, i, 41, 0.02, 0.8));
    const a = rand(S, i, 42) * TAU;
    return {
      i,
      x: Math.cos(a) * d,
      y: Math.sin(a) * d,
      t0: arrivalTime(d) + randRange(S, i, 43, 0.05, 0.3),
      life: randRange(S, i, 44, 0.4, 0.7),
      rise: randRange(S, i, 45, 10, 22),
    };
  });
}

function drawDew(ctx, project, mote, t, center) {
  const age = t - mote.t0;
  if (age < 0 || age > mote.life) return;
  const u = age / mote.life;
  const wp = { x: center.x + mote.x, y: center.y + mote.y, z: mote.rise * ease.outQuad(u) };
  worldPx(ctx, project, wp, u < 0.5 ? RAMP[6] : RAMP[4], (1 - u) * 0.8);
  if (u < 0.35) {
    const p = projectWorld(project, wp);
    glowPx(ctx, p.x, p.y, 3, RAMP[5], 0.12 * (1 - u));
  }
}

// ---- sample contract ---------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times are clamped to the first frame; the end of the timeline is an empty frame by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const center = centerOf(resolveAnchor);
  const groundPoint = { x: center.x, y: center.y };
  const items = [];

  // ---- ground layer: wash, ring, ring light pool ------------------------------------------------
  if (time > SEED_T && time < FADE1) {
    items.push({
      id: "heal-wash",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawWash(ctx, project, time, center, seed);
      },
    });
  }
  if (time >= SEED_T && time < SEED_T + ROLL + 0.3) {
    items.push({
      id: "heal-ring",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawRing(ctx, project, time, center, seed);
      },
    });
  }

  // ---- world layer: seed/beam, plus signs, dew --------------------------------------------------
  if (time < SEED_T + 0.55) {
    items.push({
      id: "heal-seed",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawSeed(ctx, project, time, center, seed);
      },
    });
  }
  const { sites } = sitesOf(resolveAnchor, seed);
  for (const site of sites) {
    if (time < site.t0 || time > site.t0 + site.life) continue;
    items.push({
      id: `heal-plus-${site.i}`,
      layer: "world",
      groundPoint: { x: site.x, y: site.y },
      draw(ctx, project) {
        drawSprout(ctx, project, site, time);
      },
    });
  }
  for (const mote of dewMotes(seed)) {
    if (time < mote.t0 || time > mote.t0 + mote.life) continue;
    items.push({
      id: `heal-dew-${mote.i}`,
      layer: "world",
      groundPoint: { x: center.x + mote.x, y: center.y + mote.y },
      draw(ctx, project) {
        drawDew(ctx, project, mote, time, center);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx heal-aoe, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ seedT: SEED_T, roll: ROLL, reach: REACH, fade0: FADE0, fade1: FADE1, duration: CLEAR }),
  frontRadius,
  arrivalTime,
  centerOf,
  sitesOf,
  dewMotes,
});