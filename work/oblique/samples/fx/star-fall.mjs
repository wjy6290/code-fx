// Sample — pixelfx arcane/star-fall, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/arcane/star-fall.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: eleven stars streak down on long tapered trails across
// an area, in a shuffled order and each on its own schedule; every landing kicks a white flash, a ring across the
// floor, a spray of sparks and a few floating star glints, and leaves a glowing mark that cools away. The area under
// the falling stars stays lit while they come down.
//
// Oblique rebuild:
//   * the landing area is committed to the target's `feet` ground point at a fixed time (`targetGround`), so jumping
//     to any t rebuilds the same footprint; the landing points are seeded ground-plane offsets, shuffled once from
//     the seed exactly like upstream's Fisher-Yates shuffle of the X spread;
//   * every star is a closed-form falling body: its birth time and fall duration are fixed, and its path starts at a
//     real height H above the ground (projected off the top of the frame) and descends along the fixed slant to its
//     landing point — the trail is sampled from earlier times on the same path, so nothing moves when a later frame
//     is evaluated (no per-frame state);
//   * the trail / head are drawn at the projected world position; the landing flash, ring, sparks and cooling mark
//     are projected ground-plane geometry at the real landing point (never a screen ellipse);
//   * stars vanish on their own landing frame (upstream `landed` flag) and the landing marks are the one-shot tail
//     that is still visible before the duration and empty at it.

import {
  PAL,
  TAU,
  clamp,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundNovaBand,
  linePx,
  projectWorld,
  px,
  rand,
  sanitizeSeed,
  smooth,
  sparkle,
  tabulate,
  targetGround,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/arcane/star-fall.js";

export const id = "star-fall";
export const name = "星落";
export const referenceEffectId = "pixelfx:arcane/star-fall";
export const duration = 2.5;
export const loop = false;
export const defaultSeed = 13;
export const description =
  "目标地面区域被星落覆盖：区域地面先被点亮，11 颗星按打乱顺序各自从画面上方高处沿固定斜线带长尾迹落下，每颗独立落地时刻在真实地面点炸出白闪 + 地面环 + 火星与浮星，落地后坠落体消失、地面光斑缓慢冷却清尾。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "区域被点亮" },
  { t: 0.34, label: "首颗星落地" },
  { t: 0.66, label: "连续落星 / 尾迹切开画面" },
  { t: 1.05, label: "中段落星 / 地面环叠加" },
  { t: 1.42, label: "末段落星" },
  { t: 2.1, label: "落点光斑冷却" },
  { t: 2.45, label: "残光清尾" },
]);

// ---- timeline (seconds; mirrors upstream star-fall.js) -------------------------------------------
const DURATION = 2.5;
const N = 11; // number of stars
const SPREAD = 46; // ground half width of the landing area (upstream SPREAD = 46 design px)
const AREA_DEPTH = 26; // ground depth (y) spread of the area footprint
const H = 132; // world height the stars start at (projected above the top of the 320x180 frame)
const SLANT_X = -0.18; // horizontal lean of the fall path (upstream SLANT = 0.38 on the side view)
const SLANT_Y = -0.1; // the fall also comes from further behind (up-screen)
const TRAIL = 0.17; // length of the visible trail in seconds (upstream TRAIL)
const RING_LIFE = 0.45; // upstream landing band life
const MARK_LIFE = 0.9; // how long a landing mark keeps cooling
const REF_T = 1.0; // the fixed time the landing area anchor is captured at

const ARCANE = fitPalette(PAL.arcane, 8);
const STAR_COLS = ["#ffffff", ARCANE[6], ARCANE[5], ARCANE[4]];

// ---- deterministic site / body tables -------------------------------------------------------------

/** Landing X spread, shuffled once from the seed (upstream shuffles the X array with the RNG). */
function shuffledSpread(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const xs = Array.from({ length: N }, (_, i) => -SPREAD + ((i + rand(S, i, 1) * 0.6 + 0.2) * 2 * SPREAD) / N);
  for (let i = N - 1; i > 0; i -= 1) {
    const j = Math.floor(rand(S, i, 2) * (i + 1));
    const tmp = xs[i];
    xs[i] = xs[j];
    xs[j] = tmp;
  }
  return xs;
}

/** The landing area centre: the target's feet at a fixed capture time (a committed ground footprint). */
export function centerOf(resolveAnchor) {
  return targetGround(resolveAnchor, REF_T, { x: 82, y: -30, z: 0 });
}

/**
 * The eleven falling stars: landing point, birth time, fall duration, big/small variant, and a closed-form
 * `at(t)` / `zAt(t)` path that starts H world units up and slants down to the landing point.
 */
export function starsOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const xs = shuffledSpread(seed);
  return Array.from({ length: N }, (_, i) => {
    const lx = xs[i];
    const ly = rand(S, i, 3) * AREA_DEPTH - AREA_DEPTH * 0.35;
    const t0 = 0.04 + i * 0.105 + rand(S, i, 4) * 0.05;
    const T = 0.3 + rand(S, i, 5) * 0.1;
    const big = rand(S, i, 6) < 0.35;
    const start = { x: center.x + lx + H * SLANT_X, y: center.y + ly + H * SLANT_Y, z: H };
    const end = { x: center.x + lx, y: center.y + ly, z: 0 };
    const phase = rand(S, i, 7) * TAU;
    /** Upstream `at`: q = (tt-t0)/T, e = q*(0.35+0.65q) — the star accelerates into the floor. */
    const eased = (tt) => {
      const q = clamp((tt - t0) / T, 0, 1);
      return q * (0.35 + 0.65 * q);
    };
    return {
      i,
      x: end.x,
      y: end.y,
      lx,
      ly,
      t0,
      T,
      landT: t0 + T,
      big,
      phase,
      start,
      end,
      eased,
      at(tt) {
        const e = eased(tt);
        return { x: start.x + (end.x - start.x) * e, y: start.y + (end.y - start.y) * e, z: start.z * (1 - e) };
      },
      zAt(tt) {
        if (tt < t0) return H;
        return H * (1 - eased(tt));
      },
    };
  });
}

/** The landing ring radius of a hit (pure outCubic, reaches its full footprint after RING_LIFE). */
export function ringRadiusOf(star, tt) {
  const k = (tt - star.landT) / RING_LIFE;
  if (k < 0 || k >= 1) return 0;
  return 3 + (star.big ? 22 : 16) * ease.outCubic(k);
}

/** Sparks kicked out of a landing: low fan that falls back to the floor. */
export function kickOf(star, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, star.big ? 14 : 9, 400 + star.i * 11, (r) => {
    const a = r.range(-1.35, 1.35) - Math.PI / 2;
    const sp = r.range(45, 130);
    const life = r.range(0.2, 0.5);
    const vx = Math.cos(a) * sp;
    const vy = Math.sin(a) * sp * 0.55;
    const vz = r.range(40, 140);
    const tLand = (vz + Math.sqrt(vz * vz)) / 300;
    return { vx, vy, vz, life, tLand, landX: star.x, landY: star.y };
  });
}

/** Floating star glints thrown up by a landing (they drift up and twinkle out — upstream's STAR kick). */
export function glintsOf(star, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 4, 520 + star.i * 7, (r) => ({
    dx: r.range(-4, 4),
    dy: r.range(-3, 3),
    z0: r.range(1, 4),
    rise: r.range(8, 30),
    dxs: r.range(-10, 10),
    life: r.range(0.4, 0.8),
  }));
}

/** The cooling tail: floor sparks flickering out until just before the duration. */
export function tailOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 12, 620, (r, i) => ({
    born: 2.2 + i * 0.02,
    life: 0.1 + 0.02 * (i % 2),
    angle: r.range(0, TAU),
    dist: r.range(4, SPREAD * 1.4),
    hot: r.range(0, 1),
  }));
}

// ---- drawing ------------------------------------------------------------------------------------

/** The lit area under the falling stars (ground light pools + a soft rim ring). */
function drawAreaLight(ctx, project, t, center) {
  const k = clamp(t / 0.3) * (1 - clamp((t - 1.7) / 0.7));
  if (k <= 0.02) return;
  for (const dx of [-SPREAD * 0.7, 0, SPREAD * 0.7]) {
    const p = projectWorld(project, { x: center.x + dx, y: center.y, z: 0 });
    glowPx(ctx, p.x, p.y, 14, ARCANE[4], 0.16 * k);
  }
  groundDisc(ctx, project, center, SPREAD * 1.1, {
    step: 4,
    alphaAt: (u) => 0.06 * k * (1 - u),
    colorAt: () => ARCANE[3],
  });
}

/** Landing rings + cooling marks (ground plane, one item so they sort with the scene). */
function drawLandings(ctx, project, t, center, seed) {
  const stars = starsOf(center, seed);
  for (const star of stars) {
    const age = t - star.landT;
    if (age < 0) continue;
    // the ring across the floor (upstream `hit` band)
    const radius = ringRadiusOf(star, t);
    if (radius > 0) {
      groundNovaBand(ctx, project, { x: star.x, y: star.y }, {
        radius,
        thickness: Math.max(1, 2.5 * (1 - age / RING_LIFE)),
        ramp: [ARCANE[3], ARCANE[4], ARCANE[5], ARCANE[6], "#ffffff"],
        alpha: 1.15 - age / RING_LIFE,
        hot: false,
        layers: [
          { inset: 0, color: age < 0.1 ? "#ffffff" : ARCANE[6], alpha: 1.1 - age / RING_LIFE },
          { inset: 1, color: ARCANE[5], alpha: 0.8 - age / RING_LIFE },
        ],
        segments: Math.max(24, Math.ceil(radius * 2)),
      });
    }
    // the glowing mark that cools away (upstream drawBack marks)
    const k2 = 1 - age / MARK_LIFE;
    if (k2 > 0.02) {
      const gp = projectWorld(project, { x: star.x, y: star.y, z: 0.4 });
      px(ctx, gp.x, gp.y, k2 > 0.6 ? "#ffffff" : ARCANE[6], Math.min(1, k2 * 1.5));
      px(ctx, gp.x - 1, gp.y, ARCANE[5], k2 * 1.2);
      px(ctx, gp.x + 1, gp.y, ARCANE[5], k2 * 1.2);
      glowPx(ctx, gp.x, gp.y, 8, ARCANE[5], 0.3 * k2);
      // a thin cooling halo ring around the mark
      if (k2 > 0.35) {
        groundNovaBand(ctx, project, { x: star.x, y: star.y }, {
          radius: 2 + 5 * (1 - k2),
          thickness: 1,
          ramp: [ARCANE[3], ARCANE[4], ARCANE[5]],
          alpha: 0.4 * k2,
          hot: false,
          layers: [{ inset: 0, color: ARCANE[4], alpha: 0.4 * k2 }],
          segments: 20,
        });
      }
    }
  }
}

/** The falling star: tapered trail back up its path, then a white-cored head with a twinkle. */
function drawStar(ctx, project, star, t, seed) {
  const head = star.at(t);
  const n = 18;
  for (let k = n; k >= 1; k -= 1) {
    const backA = t - (k * TRAIL) / n;
    const backB = t - ((k - 1) * TRAIL) / n;
    if (backA < star.t0) continue;
    const u = k / n;
    const a = star.at(backA);
    const b = star.at(backB);
    const pa = projectWorld(project, a);
    const pb = projectWorld(project, b);
    const col = u < 0.15 ? "#ffffff" : u < 0.4 ? ARCANE[6] : u < 0.7 ? ARCANE[5] : ARCANE[4];
    if (u < (star.big ? 0.55 : 0.35)) linePx(ctx, pa.x + 1, pa.y, pb.x + 1, pb.y, u < 0.2 ? ARCANE[6] : ARCANE[5], 0.8);
    linePx(ctx, pa.x, pa.y, pb.x, pb.y, col, 1.1 - u);
    if (k % 3 === 0) glowPx(ctx, pa.x, pa.y, Math.round(7 * (1 - u)) + 2, ARCANE[5], 0.24 * (1 - u));
  }
  const p = projectWorld(project, head);
  const tw = Math.sin(t * 40 + star.phase);
  if (star.big) {
    sparkle(ctx, p.x, p.y, Math.max(1, Math.round(4 + 1.2 * tw)), "#ffffff", ARCANE[6], 0.9);
    glowPx(ctx, p.x, p.y, 12, ARCANE[5], 0.4);
  } else {
    sparkle(ctx, p.x, p.y, Math.max(1, Math.round(2 + tw)), ARCANE[6], ARCANE[5], 0.7);
    glowPx(ctx, p.x, p.y, 8, ARCANE[5], 0.32);
  }
  px(ctx, p.x, p.y, "#ffffff", 1);
  glowPx(ctx, p.x, p.y, 4, "#ffffff", 0.3);
  void seed;
}

/** Landing flashes / flares / sparks / floating glints (world layer, drawn at their real landing points). */
function drawImpacts(ctx, project, t, center, seed) {
  const stars = starsOf(center, seed);
  for (const star of stars) {
    const age = t - star.landT;
    if (age < 0) continue;
    const gp = projectWorld(project, { x: star.x, y: star.y, z: 2 });
    // flash + flare (upstream draw: circle + flare, 0.22 s)
    const k = age / 0.22;
    if (k < 1) {
      if (k < 0.35) {
        const r = 5 * (1 - k / 0.35) + 1;
        for (let dy = -Math.round(r); dy <= Math.round(r); dy += 1) {
          const w = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy)));
          linePx(ctx, gp.x - w, gp.y + dy, gp.x + w, gp.y + dy, "#ffffff", 1 - k);
        }
      }
      glowPx(ctx, gp.x, gp.y, Math.max(2, Math.round((star.big ? 14 : 11) * Math.pow(1 - k, 1.5))), ARCANE[6], (1 - k) * 0.8);
      px(ctx, gp.x, gp.y, "#ffffff", 1 - k);
    }
    // sparks kicked out of the floor (real ballistic arcs)
    for (const spark of kickOf(star, seed)) {
      const sAge = age;
      if (sAge > spark.life) continue;
      const sk = 1 - sAge / spark.life;
      const travel = Math.min(sAge, spark.tLand);
      const pos = {
        x: star.x + spark.vx * travel,
        y: star.y + spark.vy * travel,
        z: Math.max(0, spark.vz * travel - 0.5 * 300 * travel * travel),
      };
      if (pos.z > 0.3) {
        const prev = {
          x: star.x + spark.vx * Math.max(0, travel - 0.03),
          y: star.y + spark.vy * Math.max(0, travel - 0.03),
          z: Math.max(0, spark.vz * Math.max(0, travel - 0.03) - 0.5 * 300 * Math.max(0, travel - 0.03) * Math.max(0, travel - 0.03)),
        };
        const p = projectWorld(project, pos);
        const q = projectWorld(project, prev);
        linePx(ctx, q.x, q.y, p.x, p.y, sk > 0.5 ? "#ffffff" : ARCANE[5], sk);
        px(ctx, p.x, p.y, sk > 0.4 ? "#ffffff" : ARCANE[6]);
        if (sk > 0.4) glowPx(ctx, p.x, p.y, 3, ARCANE[5], 0.2 * sk);
      } else {
        const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.4 });
        px(ctx, p.x, p.y, sk > 0.4 ? ARCANE[6] : ARCANE[4], sk);
      }
    }
    // a few floating star glints
    for (const gl of glintsOf(star, seed)) {
      if (age > gl.life) continue;
      const u = age / gl.life;
      const p = projectWorld(project, {
        x: star.x + gl.dx + gl.dxs * u,
        y: star.y + gl.dy,
        z: gl.z0 + gl.rise * ease.outQuad(u),
      });
      sparkle(ctx, p.x, p.y, u < 0.3 ? 2 : 1, u < 0.35 ? "#ffffff" : ARCANE[6], ARCANE[5], 1 - u);
    }
  }
}

/** The cooling tail: floor sparks flickering out until just before the duration. */
function drawTail(ctx, project, t, center, seed) {
  for (const e of tailOf(center, seed)) {
    const age = t - e.born;
    if (age < 0 || age > e.life) continue;
    const u = age / e.life;
    const p = projectWorld(project, { x: center.x + Math.cos(e.angle) * e.dist, y: center.y + Math.sin(e.angle) * e.dist, z: 0.4 });
    px(ctx, p.x, p.y, e.hot > 0.6 ? ARCANE[5] : ARCANE[4], (1 - u) * 0.9);
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const center = centerOf(options.resolveAnchor);
  const groundPoint = { x: center.x, y: center.y };
  const items = [];

  // ---- ground layer: the lit area, the landing rings / cooling marks, the tail -------------------------
  items.push(groundItem("star-fall-area", groundPoint, (ctx, project) => drawAreaLight(ctx, project, time, center)));
  if (time >= 0.34) {
    items.push(groundItem("star-fall-landings", groundPoint, (ctx, project) => drawLandings(ctx, project, time, center, seed)));
  }
  items.push(groundItem("star-fall-tail", groundPoint, (ctx, project) => drawTail(ctx, project, time, center, seed)));

  // ---- world layer: one item per falling star (depth sorted at its landing point) ----------------------
  for (const star of starsOf(center, seed)) {
    if (time < star.t0 || time >= star.landT) continue;
    items.push(
      worldItem(`star-fall-star-${star.i}`, { x: star.x, y: star.y }, (ctx, project) => drawStar(ctx, project, star, time, seed)),
    );
  }
  items.push(worldItem("star-fall-impacts", groundPoint, (ctx, project) => drawImpacts(ctx, project, time, center, seed)));
  return items;
}

/** Side-view original player (vendored pixelfx star-fall, MIT) for the horizontal reference canvas. */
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
    duration: DURATION,
    starCount: N,
    spread: SPREAD,
    areaDepth: AREA_DEPTH,
    fallHeight: H,
    slantX: SLANT_X,
    slantY: SLANT_Y,
    trail: TRAIL,
    ringLife: RING_LIFE,
    markLife: MARK_LIFE,
    refTime: REF_T,
  }),
  centerOf,
  shuffledSpread,
  starsOf,
  ringRadiusOf,
  kickOf,
  glintsOf,
  tailOf,
  starColors: STAR_COLS,
  easeFall: (q) => q * (0.35 + 0.65 * q),
  smooth,
  targetGround,
});