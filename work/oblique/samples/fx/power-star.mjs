// Sample — pixelfx pickups/power-star, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/pickups/power-star.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a fat bevelled five-arm star rocks side to side, its
// two halves catching the light from the top left with a lit ridge down every arm; it swells on each of the two
// beats per loop; ten long/short rays of light turn slowly behind it and swell with the beat; on every beat a
// spark spins off each point; specks of light wink round it and small stars pop one after another; a glint runs
// over the top arm now and then.
//
// Oblique rebuild:
//   * the star is a *fixed world point*: `site = target feet at t=0 + a fixed offset`, resolved once at t=0 so it
//     never follows the actor;
//   * the star hovers at a real world height z (a two-cycle bob per loop) and is a screen-facing billboard drawn at
//     `project({x: site.x, y: site.y, z})`; the rays are clipped where they would reach the floor plane's screen Y,
//     so the light never paints through the ground;
//   * the floor keeps a contact shadow (shrinks/fades as the star rises) and a warm light pool at exactly the same
//     (x, y); the star's depth slot is a real world Y, so the scene's near/far sorting is genuine;
//   * the beat sparks are real world points: they leave a star point at the star's world height, fly outwards on a
//     ground velocity and fall in z under gravity, fading before they hit the floor;
//   * the 1.6 s loop is the upstream cycle, unchanged. Frame time is quantised to whole milliseconds and reduced
//     modulo the cycle, so `frameAt(t)` === `frameAt(t + k*duration)` bit-identically. Rock (1), bob (2), swell
//     beats (2), floor pool (2) and top glint (2) are integer cycles; the ten rays turn exactly two ten-fold
//     symmetric spoke pitches per loop, so the ray pattern is identical at the seam.

import { TAU, clamp, fitPalette, rand, sanitizeSeed } from "../lib/math.mjs";
import { bayer, ellipseFill, glowPx, groundDisc, linePx, px, ringPx, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/pickups/power-star.js";

export const id = "power-star";
export const name = "力量星";
export const referenceEffectId = "pixelfx:pickups/power-star";
export const duration = 1.6;
export const loop = true;
export const defaultSeed = 9;
export const description =
  "固定世界点的胖倒角力量星左右摇摆、每拍膨胀：背后十条光射线缓慢转动，尖角每拍甩出旋转火花，周围光点眨眼；同点地面影随高度缩小 + 暖色光池，1.6s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.1, label: "起摇" },
  { t: 0.4, label: "第一拍膨胀 / 火花甩出" },
  { t: 0.82, label: "光射线转到新角度" },
  { t: 1.2, label: "第二拍膨胀" },
  { t: 1.44, label: "回摆收势" },
  { t: 1.56, label: "循环接缝" },
]);

// ---- loop clock -----------------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe frame time: quantised to whole milliseconds, reduced modulo the cycle. */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

const wrapPhase = (phase) => ((phase % 1) + 1) % 1;
const sinceOf = (phase, p0) => ((phase - p0) % 1 + 1) % 1;

// ---- palettes (upstream defaults) -----------------------------------------------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#2a1604", "#5e3208", "#a05c0c", "#e09414", "#ffc626", "#ffe866", "#fff8c4", "#ffffff"];
const STAR = fitPalette(REF_PALETTE, 8);
const INK = "#1a0e04";
const WHITE = "#ffffff";
const SHADOW = "#120b04";

// ---- fixed world site -----------------------------------------------------------------------------

/** The star hangs this far (world units) from the target's feet *at t=0* — a fixed world point. */
export const SITE_OFFSET = Object.freeze({ x: 26, y: -26 });

/** World ground point of the pickup. Only queries the anchor at t=0, so a moving actor cannot drag it. */
export function siteOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "target", "feet", 0, { x: 0, y: 0, z: 0 });
  return { x: feet.x + SITE_OFFSET.x, y: feet.y + SITE_OFFSET.y, z: 0 };
}

// ---- star geometry (upstream local units, scaled into design pixels) -------------------------------

const SCALE = 1.55; // upstream sprite units -> design pixels
const BODY_Z = 30; // world height of the star's centre above the floor
const BOB = 2.4; // world z bob amplitude (two cycles per loop, as upstream)
const RO = 11.5; // outer radius, upstream units
const RI = 5.2; // inner radius, upstream units
const RO_PX = RO * SCALE;
const RI_PX = RI * SCALE;
const RAY_SCALE = 1.4; // ray length in design px per upstream unit
const RAYS = 10;
const BEATS = Object.freeze([0.25, 0.75]);
const LA = Math.atan2(-0.8, -0.6); // light comes from the top left
const SPARKS_PER_BEAT = 5;
const SPARK_LIFE = 0.45;
const SYMMETRY = TAU / RAYS; // one spoke pitch

/** A beat: it swells fast and settles slowly (upstream `swell`), two per loop. */
export function swellAt(phase) {
  const p = wrapPhase(phase);
  let s = 0;
  for (const b of BEATS) {
    const u = sinceOf(p, b);
    s += Math.exp(-u * 14) * (u < 0.4 ? 1 : 0);
  }
  return s;
}

/** Complete pure state of the star at a loop phase — the single source of truth for draw and tests. */
export function poseAt(phase) {
  const p = wrapPhase(phase);
  const z = BODY_Z + BOB * Math.sin(p * TAU * 2);
  const swell = swellAt(p);
  const rot = 0.22 * Math.sin(p * TAU); // rock: one cycle per loop
  const spin = p * SYMMETRY * 2; // ray pattern: two ten-fold symmetric spoke pitches per loop
  const sc = 1 + 0.13 * swell;
  const hNorm = clamp((z - (BODY_Z - BOB)) / (2 * BOB));
  const rx = 6.2 - 1.4 * hNorm;
  return {
    phase: p,
    z,
    swell,
    rot,
    spin,
    sc,
    hNorm,
    shadow: { rx, ry: rx * 0.42, alpha: 0.48 - 0.15 * hNorm },
    beats: BEATS.map((b) => ({ beat: b, age: sinceOf(p, b) * DUR })),
  };
}

/** All ten ray angles at a loop phase, in the star's own order (pattern repeats every SYMMETRY). */
export function rayAnglesAt(phase) {
  const pose = poseAt(phase);
  return Array.from({ length: RAYS }, (_, i) => pose.spin + (i * TAU) / RAYS);
}

/** Projected sprite centre of the star at this phase (integer design pixel, same rounding as the raster). */
export function centreOf(site, pose, project) {
  const p = project({ x: site.x, y: site.y, z: pose.z });
  return { x: Math.round(p.x), y: Math.round(p.y) };
}

// ---- beat sparks (real world points, falling in z) -------------------------------------------------

/**
 * Pure model of the sparks thrown off the star's points on each beat: five per beat, ten per loop. They are
 * launched from the star's world height, fly outwards on the ground plane and fall in z under gravity.
 */
export function sparksAt(clock, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const phase = wrapPhase(clock / DUR);
  const pose = poseAt(phase);
  const list = [];
  for (const { beat, age } of pose.beats) {
    if (age > SPARK_LIFE) continue;
    for (let i = 0; i < SPARKS_PER_BEAT; i += 1) {
      const a = pose.rot + (i * TAU) / 5 - Math.PI / 2; // a star point's direction on screen
      const sp = 70 + rand(i, beat * 10, 3) * 30;
      const tan = 35;
      list.push({
        beat,
        i,
        age,
        active: age >= 0 && age <= SPARK_LIFE,
        vx: Math.cos(a) * sp - Math.sin(a) * tan, // design px / s (world x)
        vyScreen: Math.sin(a) * sp + Math.cos(a) * tan, // design px / s downwards (screen)
        originScreen: { x: Math.cos(a) * RO_PX * pose.sc, y: Math.sin(a) * RO_PX * pose.sc },
      });
    }
  }
  return list;
}

/** World position of one spark at its current age (and whether it is still above the floor). */
export function sparkWorld(site, pose, spark, project) {
  const yPx = project({ x: site.x, y: site.y + 1, z: 0 }).y - project({ x: site.x, y: site.y, z: 0 }).y;
  const zPx = project({ x: site.x, y: site.y, z: 0 }).y - project({ x: site.x, y: site.y, z: 1 }).y;
  const x0 = site.x + spark.originScreen.x;
  const y0 = site.y + spark.originScreen.y / yPx;
  const gz = 60 / zPx; // upstream gravity is 60 px/s² downwards on the screen
  const age = spark.age;
  return {
    x: x0 + spark.vx * age,
    y: y0 + (spark.vyScreen / yPx) * age,
    z: pose.z - 0.5 * gz * age * age,
  };
}

/** Screen positions of the star and its ray ring for the acceptance suite. */
export function starScreenAt(site, phase, project) {
  const pose = poseAt(phase);
  const centre = centreOf(site, pose, project);
  return {
    centre,
    rot: pose.rot,
    sc: pose.sc,
    z: pose.z,
    ringRadius: RO_PX * pose.sc + 3,
    rayLengths: Array.from({ length: RAYS }, (_, i) => (i % 2 ? 22 : 34) * RAY_SCALE * (1 + 0.18 * pose.swell)),
    floorY: project({ x: site.x, y: site.y, z: 0 }).y,
    shadow: pose.shadow,
  };
}

// ---- drawing: the rays behind it ------------------------------------------------------------------

function drawRays(ctx, project, site, pose) {
  const centre = centreOf(site, pose, project);
  const floorY = project({ x: site.x, y: site.y, z: 0 }).y;
  const cx = centre.x;
  const cy = centre.y;
  const sw = pose.swell;
  for (let i = 0; i < RAYS; i += 1) {
    const a = pose.spin + (i * TAU) / RAYS;
    const len = (i % 2 ? 22 : 34) * RAY_SCALE * (1 + 0.18 * sw);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const w = i % 2 ? 0.06 : 0.09;
    const base = (0.32 + 0.22 * sw) * (1 + 0.18 * sw);
    for (let d = 8; d <= len; d += 1) {
      const y = cy + sa * d;
      if (y > floorY - 1) break; // clipped at the ground plane
      const halfw = 0.5 + d * w;
      const fade = Math.pow(1 - d / len, 1.2) * Math.min(1, (d - 8) / 4);
      for (let q = -Math.ceil(halfw + 1.4); q <= Math.ceil(halfw + 1.4); q += 1) {
        const qq = Math.abs(q);
        let k = base * fade;
        if (qq > halfw) k *= 1 - (qq - halfw) / 1.5;
        if (k <= 0.04) continue;
        const x = Math.round(cx + ca * d - sa * q);
        const y = Math.round(cy + sa * d + ca * q);
        // dithered, solid-colour ray pixels (like glowPx) — translucent fills would read as grey blocks
        if (k < 0.97 && bayer(x, y) >= k) continue;
        const color = qq < halfw * 0.5 ? STAR[6] : STAR[5];
        px(ctx, x, y, color);
      }
    }
    // a fine bright line down each long ray (clipped at the floor, as upstream)
    if (i % 2 === 0) {
      const d0 = RO_PX + 3;
      const d1 = Math.min(len * 0.88, sa > 0.05 ? (floorY - 1 - cy) / sa : Infinity);
      if (d1 > d0) {
        const xa = cx + ca * d0;
        const ya = cy + sa * d0;
        const xb = cx + ca * d1;
        const yb = cy + sa * d1;
        const alpha = 0.75 + 0.35 * sw;
        linePx(ctx, xa, ya, xa + (xb - xa) * 0.35, ya + (yb - ya) * 0.35, STAR[6], alpha);
        linePx(ctx, xa + (xb - xa) * 0.35, ya + (yb - ya) * 0.35, xb, yb, STAR[5], alpha * 0.8);
      }
    }
  }
}

// ---- drawing: the star itself ---------------------------------------------------------------------

/** The bevelled five-arm star: a rotated mask shaded by the arm facets, with a 1 px ink outline. */
function drawStarSprite(ctx, pose, cx, cy) {
  const half = Math.ceil(RO * SCALE * 1.2) + 4;
  const w = half * 2 + 1;
  const mask = new Uint8Array(w * w);
  const colors = new Array(w * w);
  const sc = pose.sc;
  const rot = pose.rot;
  for (let j = 0; j < w; j += 1) {
    const dy = (j - half) / SCALE;
    for (let i = 0; i < w; i += 1) {
      const dx = (i - half) / SCALE;
      const r = Math.hypot(dx, dy);
      if (r * sc > RO + 0.5) continue;
      const dxu = dx / sc;
      const dyu = dy / sc;
      let a = Math.atan2(dyu, dxu) - rot + Math.PI / 2;
      a = ((a % TAU) + TAU) % TAU;
      const k = Math.floor(a / (Math.PI / 5));
      const armHalf = k % 2;
      const tip = (Math.floor(k / 2) + armHalf) * ((2 * Math.PI) / 5);
      // inside the edge from this arm's tip to the inner corner beside it
      const tA = tip - Math.PI / 2 + rot;
      const iA = tA + (armHalf ? -1 : 1) * (Math.PI / 5);
      const tx = Math.cos(tA) * RO;
      const ty = Math.sin(tA) * RO;
      const ix = Math.cos(iA) * RI;
      const iy = Math.sin(iA) * RI;
      const ex = ix - tx;
      const ey = iy - ty;
      const side = (dxu - tx) * ey - (dyu - ty) * ex;
      const cside = -tx * ey + ty * ex;
      if (side * cside < 0) continue;
      // the facet slopes down from the ridge towards the inner corner: light it by that direction
      const n = tA + (armHalf ? -1 : 1) * (Math.PI / 2);
      const l = Math.cos(n - LA);
      const ridge = Math.abs(Math.sin(Math.atan2(dyu, dxu) - tA)) * r < 0.6;
      let color;
      if (r < 1.2) color = WHITE;
      else {
        const toLight = Math.cos(tA - LA);
        if (ridge) color = toLight > 0.3 ? WHITE : toLight > -0.4 ? STAR[6] : STAR[5];
        else color = STAR[l > 0.6 ? 6 : l > 0.15 ? 5 : l > -0.35 ? 4 : l > -0.75 ? 3 : 2];
      }
      const idx = j * w + i;
      mask[idx] = 1;
      colors[idx] = color;
    }
  }
  // 1 px ink outline around everything drawn. The outline is written back into the same mask (value 2) and only
  // *filled* pixels (value 1) count as neighbours, otherwise the rim would keep growing and fill the whole box.
  for (let j = 0; j < w; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const idx = j * w + i;
      if (mask[idx]) continue;
      const near =
        (i > 0 && mask[idx - 1] === 1) ||
        (i < w - 1 && mask[idx + 1] === 1) ||
        (j > 0 && mask[idx - w] === 1) ||
        (j < w - 1 && mask[idx + w] === 1);
      if (near) {
        mask[idx] = 2;
        colors[idx] = INK;
      }
    }
  }
  for (let j = 0; j < w; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const idx = j * w + i;
      if (mask[idx]) px(ctx, cx + (i - half), cy + (j - half), colors[idx]);
    }
  }
}

/** The star item: light ring + glow, the star, beat sparks' glints, winking specks and the top glint. */
function drawStar(ctx, project, site, pose, seed, clock) {
  const centre = centreOf(site, pose, project);
  const { x: cx, y: cy } = centre;
  ringPx(ctx, cx, cy, RO_PX * pose.sc + 4, STAR[4], 0.32 + 0.25 * pose.swell);
  glowPx(ctx, cx, cy, RO_PX * pose.sc + 8, STAR[4], 0.18 + 0.2 * pose.swell);
  glowPx(ctx, cx, cy, 6, STAR[6], 0.12 + 0.2 * pose.swell);
  drawStarSprite(ctx, pose, cx, cy);
  // specks of light winking round it (upstream: a 24-step-per-loop flicker)
  const f = Math.floor(pose.phase * 24);
  for (let i = 0; i < 18; i += 1) {
    if (rand(f + i * 3, i, seed) > 0.32) continue;
    const a = rand(i, 1, seed) * TAU;
    const d = 13 + rand(i, 2, seed) * 20;
    const sy = cy + Math.sin(a) * d * 0.85;
    if (sy < 2) px(ctx, cx + Math.cos(a) * d, sy, rand(f, i, 5) < 0.5 ? WHITE : STAR[6]);
  }
  // small stars popping one after another, 4 per loop
  for (let i = 0; i < 4; i += 1) {
    const birth = ((i + 0.3) / 4) * DUR;
    const age = ((clock - birth) % DUR + DUR) % DUR;
    if (age >= 0.3) continue;
    const a = rand(i, 7, seed) * TAU;
    const d = 15 + rand(i, 8, seed) * 12;
    const k = Math.sin((age / 0.3) * Math.PI);
    sparkle(ctx, cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.85, Math.max(1, Math.round(2.5 * k)), i % 2 ? STAR[6] : WHITE, STAR[5], 0.4 * k);
  }
  // a glint on the top arm now and then, twice per loop
  const g = ((pose.phase + 0.1) % 0.5) / 0.5;
  if (g < 0.14) {
    const k = Math.sin((g / 0.14) * Math.PI);
    sparkle(ctx, cx - 2 + pose.rot * 4, cy - 6, Math.max(1, Math.round(3 * k)), WHITE, STAR[6], 0.5 * k);
  }
}

/** Beat sparks: world points with their own glint, falling under gravity, faded before the floor. */
function drawSparks(ctx, project, site, pose, seed) {
  for (const spark of sparksAt(pose.phase * DUR, seed)) {
    if (!spark.active) continue;
    const world = sparkWorld(site, pose, spark, project);
    if (world.z <= 0) continue;
    const p = project(world);
    const k = 1 - spark.age / SPARK_LIFE;
    sparkle(ctx, p.x, p.y, Math.max(1, Math.round(2 * k)), k > 0.5 ? WHITE : STAR[6], STAR[5], 0.45 * k);
  }
}

// ---- drawing: the floor ---------------------------------------------------------------------------

function drawShadow(ctx, project, site, pose) {
  const p = project({ x: site.x, y: site.y, z: 0 });
  ellipseFill(ctx, p.x, p.y, pose.shadow.rx, pose.shadow.ry, SHADOW, pose.shadow.alpha);
  ellipseFill(ctx, p.x, p.y, pose.shadow.rx * 0.55, pose.shadow.ry * 0.55, "#070501", pose.shadow.alpha * 0.7);
}

/** Floor light brightening on each beat (two integer beats per loop). */
export function poolBreatheAt(phase) {
  return 0.8 + 0.25 * swellAt(phase);
}

function drawPool(ctx, project, site, pose) {
  // warm light thrown on the floor, brightening on each beat (two per loop)
  const breathe = poolBreatheAt(pose.phase);
  groundDisc(ctx, project, site, 20, {
    step: 2,
    alphaAt: (u) => 0.24 * (1 - u) * (1 - u) * breathe,
    colorAt: () => STAR[4],
  });
  groundDisc(ctx, project, site, 9, {
    step: 1,
    alphaAt: (u) => 0.3 * (1 - u) * breathe,
    colorAt: () => STAR[5],
  });
  groundDisc(ctx, project, site, 4, {
    step: 1,
    alphaAt: (u) => 0.45 * (1 - u),
    colorAt: () => STAR[6],
  });
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 */
export function frameAt(t, options = {}) {
  const { time, phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = siteOf(options.resolveAnchor);
  const pose = poseAt(phase);
  const groundPoint = { x: site.x, y: site.y };
  return [
    {
      id: "power-star-shadow",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawShadow(ctx, project, site, pose);
      },
    },
    {
      id: "power-star-pool",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawPool(ctx, project, site, pose);
      },
    },
    {
      id: "power-star-rays",
      layer: "world",
      groundPoint,
      height: pose.z,
      draw(ctx, project) {
        drawRays(ctx, project, site, pose);
      },
    },
    {
      id: "power-star-star",
      layer: "world",
      groundPoint,
      height: pose.z,
      draw(ctx, project) {
        drawStar(ctx, project, site, pose, seed, time);
      },
    },
    {
      id: "power-star-sparks",
      layer: "world",
      groundPoint,
      height: pose.z,
      draw(ctx, project) {
        drawSparks(ctx, project, site, pose, seed);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx power-star, MIT) for the horizontal reference canvas. */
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

/** Test/telemetry hooks (non-interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    scale: SCALE,
    bodyZ: BODY_Z,
    bob: BOB,
    ro: RO_PX,
    ri: RI_PX,
    rays: RAYS,
    beats: BEATS,
    sparksPerBeat: SPARKS_PER_BEAT,
    sparkLife: SPARK_LIFE,
    symmetry: SYMMETRY,
    siteOffset: SITE_OFFSET,
  }),
  loopTime,
  siteOf,
  poseAt,
  swellAt,
  poolBreatheAt,
  rayAnglesAt,
  centreOf,
  sparksAt,
  sparkWorld,
  starScreenAt,
});