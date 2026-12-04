// Sample — Pixelfx pickups/gem-spin, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/pickups/gem-spin.js` at 5294518c (vendored copy, see
// ../vendor/pixelfx/PROVENANCE.md). Beats kept: a brilliant-cut ruby turning on its upright axis — real facets
// catch the light in turn, a flash rolls over the crown, refracted light slides across the floor and sparkles wink
// round it, all over a soft floor shadow that shrinks as the stone bobs up.
//
// Oblique rebuild:
//   * the ruby is a fixed world point: `site = target feet at t=0 + a fixed offset`; `resolveAnchor` is only
//     queried at t=0, so a moving target cannot drag it;
//   * the body is a `layer:"world"` billboard around `project({ x, y, z })`, with a real world-z hover bob; the
//     floor shadow is a `layer:"ground"` projected ground disc on the same (x,y), and the refracted light spots are
//     real world floor points orbiting the stone's ground point — never a screen-space smear;
//   * the gem is re-authored as pixel-art facets (table, crown, girdle, pavilion): each of the 8 crown facets has
//     its own 3-D normal turned by the spin, so its Lambert/specular response is a real function of the rotation
//     ("facets catch the light in turn"); the crown flash is a highlight that rolls across the table;
//   * the spin is exactly one full revolution per 2.4 s cycle (upstream turns half a revolution per cycle, but a
//     half-turn is not shading-symmetric and would break the bit-exact loop contract — a full turn keeps the same
//     facet cadence and reads better in the oblique view). The star flare still fires twice a loop, as upstream.
//     Frame time is quantised to integer milliseconds and reduced modulo the cycle.

import { TAU, clamp, fitPalette, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, groundDisc, px, projectWorld, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/pickups/gem-spin.js";

export const id = "gem-spin";
export const name = "旋转宝石";
export const referenceEffectId = "pixelfx:pickups/gem-spin";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 6;
export const description =
  "固定世界点的明工切红宝石：8 个冠部刻面随整圈自转轮流受光、冠部闪光滚动、星芒每循环闪两次，地面影随悬浮高度收缩、3 处折射光斑绕落点滑动、周围星火眨眼，2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "刻面受光" },
  { t: 0.6, label: "星芒闪起" },
  { t: 1.02, label: "冠部闪光滚动" },
  { t: 1.5, label: "折射光斑滑过地面" },
  { t: 1.92, label: "星火眨眼" },
  { t: 2.34, label: "循环接缝" },
]);

// ---- timeline ------------------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe frame time: quantised to whole ms, reduced modulo the cycle. frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

// ---- palette (upstream default ruby ramp) --------------------------------------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#16040e", "#3e0a1e", "#760e2e", "#b8163c", "#ec3250", "#ff7482", "#ffc4c8", "#ffffff"];
const C = fitPalette(REF_PALETTE, 8);
const INK = "#150310";

// ---- fixed world site ----------------------------------------------------------------------------

/** The ruby hovers this far (world units) from the target's feet *at t=0* — a fixed world point. */
export const SITE_OFFSET = Object.freeze({ x: 36, y: 36 });

/** World ground point of the ruby. Only queries the anchor at t=0, so a moving actor cannot drag it. */
export function siteOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "target", "feet", 0, { x: 0, y: 0, z: 0 });
  return { x: feet.x + SITE_OFFSET.x, y: feet.y + SITE_OFFSET.y, z: 0 };
}

// ---- pose / facets / shadow (pure functions of the loop phase) -----------------------------------

const HOVER_Z = 18; // world height of the gem's girdle
const BOB = 1.8; // world z bob amplitude (one slow bob a loop, as upstream)
const FLOOR_SPOTS = 3; // refracted light spots sliding over the floor
const SPARKLE_COUNT = 8; // star glints winking round the stone
const SPIN_TURNS = 1; // exactly one full revolution per cycle keeps every facet shading loop-periodic

/** Hover pose at a loop phase: real world z bob + a full turn of spin. */
export function poseAt(phase) {
  const sin = Math.sin(phase * TAU);
  return { z: HOVER_Z + BOB * sin, spin: phase * TAU * SPIN_TURNS, lift: 0.5 + 0.5 * sin };
}

/** Floor shadow at a loop phase: the higher the stone, the smaller and thinner its shadow. */
export function shadowAt(phase) {
  const { lift } = poseAt(phase);
  return { radius: 8 - 1.5 * lift, alpha: 0.75 - 0.2 * lift };
}

// light from the top left, a little in front (same idea as the upstream gem shading)
const LX = -0.55;
const LY = 0.45;
const LZ = 0.7;
const LN = Math.hypot(LX, LY, LZ);
const HX = LX;
const HY = LY;
const HZ = LZ + 1;
const HN = Math.hypot(HX, HY, HZ);

/**
 * The visible crown facets at a loop phase. Each facet is a real 3-D plane turned by the spin: its projected
 * horizontal position is `sin(theta)` (so the zones sweep across the stone as it turns) and its brightness is the
 * Lambert term against the fixed light. The brightest visible facet therefore rotates with the spin.
 */
export function gemAt(phase) {
  const { spin } = poseAt(phase);
  const facets = [];
  for (let k = 0; k < 8; k += 1) {
    const theta = spin + (k * TAU) / 8;
    const u = Math.sin(theta);
    const facing = Math.cos(theta);
    const lit = Math.max(0, (LX * u + LZ * facing) / LN);
    const spec = Math.pow(Math.max(0, (HX * u + HZ * facing) / HN), 18);
    facets.push({ k, theta, u, facing, visible: facing > 0.05, lit, spec });
  }
  const visible = facets.filter((facet) => facet.visible).sort((a, b) => a.u - b.u);
  // rolling crown flash: a bright highlight sweeping across the table once a turn
  const tableFlash = Math.sin(spin + 0.8);
  // a star flares where a facet swings square to the light, twice a loop (upstream `f`/`fk` cadence)
  const cycle2 = (phase * 2) % 1;
  const flare = Math.max(0, 1 - Math.abs(cycle2 - 0.5) / 0.08);
  return { spin, facets, visible, tableFlash, flare };
}

/** Refracted light spots on the floor: real world points orbiting the stone's ground point (4 turns a loop). */
export function floorSpotsAt(site, phase) {
  const angle0 = phase * TAU * 4;
  return Array.from({ length: FLOOR_SPOTS }, (_, k) => {
    const angle = angle0 + (k * TAU) / FLOOR_SPOTS;
    const bright = 0.5 + 0.5 * Math.cos(angle);
    return {
      k,
      angle,
      bright,
      world: { x: site.x + Math.cos(angle) * 9, y: site.y + Math.sin(angle) * 5.4, z: 0 },
    };
  });
}

/** Seed table for the star glints winking round the stone. */
export function sparklesOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: SPARKLE_COUNT }, (_, i) => ({
    i,
    spawn: i / SPARKLE_COUNT + rand(S, i, 41) * 0.05,
    life: 0.4,
    a: rand(S, i, 42) * TAU + i * 2.4,
    d: 10 + rand(S, i, 43) * 7,
    size: 2.4 * (0.6 + 0.4 * rand(S, i, 44)),
  }));
}

/** Pure state of one winking sparkle at a loop phase: a real world point round the stone, fading in and out. */
export function sparkleAt(site, sparkle, phase) {
  const age = ((((phase - sparkle.spawn) % 1) + 1) % 1) * DUR;
  if (age >= sparkle.life) return null;
  const u = age / sparkle.life;
  const k = Math.sin(u * Math.PI);
  return {
    age,
    u,
    k,
    world: {
      x: site.x + Math.cos(sparkle.a) * sparkle.d,
      y: site.y + Math.sin(sparkle.a) * sparkle.d * 0.5,
      z: HOVER_Z + Math.sin(sparkle.a) * sparkle.d * 0.4 + 3 + age * 7,
    },
    arm: Math.max(0, Math.round(sparkle.size * k)),
    alpha: 0.45 * k,
  };
}

// ---- drawing: ground layer (shadow + refracted floor light) --------------------------------------

function drawShadow(ctx, project, site, phase) {
  const shadow = shadowAt(phase);
  groundDisc(ctx, project, site, shadow.radius, {
    step: 1,
    alphaAt: (u) => shadow.alpha * 1.15 * (1 - u * u),
    colorAt: () => INK,
  });
}

function drawRefraction(ctx, project, site, phase) {
  // the ruby's reddish light pooled on the floor
  groundDisc(ctx, project, site, 16, {
    step: 2,
    alphaAt: (u) => 0.2 * (1 - u) * (1 - u),
    colorAt: () => C[3],
  });
  // three hard refracted glints sliding round the floor as the stone turns
  for (const spot of floorSpotsAt(site, phase)) {
    if (spot.bright < 0.15) continue;
    const p = projectWorld(project, spot.world);
    const bright = spot.bright;
    px(ctx, p.x, p.y, bright > 0.7 ? C[6] : bright > 0.4 ? C[5] : C[4], 0.35 + bright * 0.65);
    px(ctx, p.x + 1, p.y, C[4], 0.25 + bright * 0.4);
    px(ctx, p.x - 1, p.y, C[4], 0.2 + bright * 0.35);
    glowPx(ctx, p.x, p.y, 3 + 3 * bright, C[5], 0.22 * bright);
  }
}

// ---- drawing: the faceted ruby (world billboard) --------------------------------------------------

const TABLE_TOP = -7;
const GIRDLE = 1;
const CULET = 10;

const rampColor = (lit) => (lit > 0.62 ? C[6] : lit > 0.42 ? C[5] : lit > 0.22 ? C[4] : C[3]);
const pavilionColor = (lit) => (lit > 0.5 ? C[5] : lit > 0.3 ? C[4] : C[2]);

function halfWidthAt(ly) {
  if (ly < TABLE_TOP + 1) return 3.0 + (ly - TABLE_TOP) * 0.4; // flat table
  if (ly < GIRDLE) return 3.8 + ((7.5 - 3.8) * (ly - (TABLE_TOP + 1))) / (GIRDLE - 1 - (TABLE_TOP + 1));
  if (ly <= GIRDLE + 1) return 7.4;
  const u = (ly - (GIRDLE + 1)) / (CULET - (GIRDLE + 1));
  return Math.max(0.4, 7.4 * (1 - u));
}

/** Which visible crown facet zone a pixel belongs to, from the facet's projected horizontal position. */
function zoneOf(visible, un) {
  if (!visible.length) return 0;
  for (let i = 0; i < visible.length - 1; i += 1) {
    const mid = (visible[i].u + visible[i + 1].u) / 2;
    if (un < mid) return i;
  }
  return visible.length - 1;
}

function drawGemBody(ctx, cx, cy, gem) {
  const visible = gem.visible;
  const rows = new Map();
  const paint = (lx, ly, color) => {
    px(ctx, cx + lx, cy + ly, color);
    const key = ly;
    const row = rows.get(key);
    if (!row) rows.set(key, { min: lx, max: lx });
    else {
      if (lx < row.min) row.min = lx;
      if (lx > row.max) row.max = lx;
    }
  };
  for (let ly = TABLE_TOP; ly <= CULET; ly += 1) {
    const hw = halfWidthAt(ly);
    const R = Math.ceil(hw);
    for (let lx = -R; lx <= R; lx += 1) {
      const un = lx / Math.max(0.5, hw);
      if (Math.abs(un) > 1) continue;
      if (ly <= TABLE_TOP + 1) {
        // the flat table: a bright face with the rolling crown flash sweeping over it
        const flash = clamp(1 - Math.abs(lx - gem.tableFlash * 4.2) / 2.6);
        if (flash > 0.55) paint(lx, ly, flash > 0.85 ? "#ffffff" : C[7]);
        else paint(lx, ly, C[6]);
      } else if (ly < GIRDLE) {
        // crown facets, each with its own light response turned by the spin
        const facet = visible[zoneOf(visible, un)];
        if (!facet) continue;
        const color = facet.spec > 0.62 ? (facet.spec > 0.85 ? "#ffffff" : C[7]) : rampColor(facet.lit);
        paint(lx, ly, color);
      } else if (ly <= GIRDLE + 1) {
        // girdle: a thin bright rim all the way round
        const facet = visible[zoneOf(visible, un)];
        paint(lx, ly, facet && facet.spec > 0.7 ? "#ffffff" : C[6]);
      } else {
        // pavilion: light bounced up through the stone, darker with vertical facet bands
        const u = (ly - (GIRDLE + 1)) / (CULET - (GIRDLE + 1));
        const facet = visible[zoneOf(visible, -un)];
        let color = facet ? pavilionColor(facet.lit) : C[2];
        if (Math.abs(un) < 0.28 && u < 0.75) color = C[5];
        else if (Math.abs(un) > 0.72) color = C[1];
        paint(lx, ly, color);
      }
    }
  }
  // 1 px dark outline along both silhouette edges and under the culet
  for (const [ly, row] of rows) {
    px(ctx, cx + row.min - 1, cy + ly, INK);
    px(ctx, cx + row.max + 1, cy + ly, INK);
  }
  const tableRow = rows.get(TABLE_TOP);
  if (tableRow) for (let lx = tableRow.min - 1; lx <= tableRow.max + 1; lx += 1) px(ctx, cx + lx, cy + TABLE_TOP - 1, INK);
  px(ctx, cx, cy + CULET + 1, INK);
}

function drawBody(ctx, project, site, phase) {
  const pose = poseAt(phase);
  const gem = gemAt(phase);
  const center = project({ x: site.x, y: site.y, z: pose.z });
  drawGemBody(ctx, Math.round(center.x), Math.round(center.y), gem);
  // the star that flares where a facet swings square to the light (twice a loop, as upstream)
  if (gem.flare > 0) {
    const arm = Math.max(1, Math.round(3.4 * gem.flare));
    sparkle(ctx, Math.round(center.x) - 3, Math.round(center.y) - 3, arm, "#ffffff", C[6], 0.7 * gem.flare);
    glowPx(ctx, center.x - 3, center.y - 3, 3 + 5 * gem.flare, C[5], 0.4 * gem.flare);
  }
}

// ---- drawing: sparkles + halo (world layer) ------------------------------------------------------

function drawSparkles(ctx, project, site, phase, seed) {
  for (const sp of sparklesOf(seed)) {
    const st = sparkleAt(site, sp, phase);
    if (!st) continue;
    const p = projectWorld(project, st.world);
    if (st.arm > 0) sparkle(ctx, p.x, p.y, st.arm, sp.i % 3 === 0 ? "#ffffff" : C[6], C[5], clamp(0.4 + st.k * 0.5));
    else px(ctx, p.x, p.y, C[6], st.alpha);
    glowPx(ctx, p.x, p.y, 3, C[5], 0.24 * st.k);
  }
}

function drawLight(ctx, project, site, phase) {
  const pose = poseAt(phase);
  const center = project({ x: site.x, y: site.y, z: pose.z });
  glowPx(ctx, center.x, center.y - 1, 15, C[4], 0.32);
  glowPx(ctx, center.x, center.y, 26, C[3], 0.14);
  glowPx(ctx, center.x + 1, center.y - 2, 5, C[6], 0.2);
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const site = siteOf(resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  return [
    {
      id: "gem-shadow",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawShadow(ctx, project, site, phase);
      },
    },
    {
      id: "gem-refraction",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawRefraction(ctx, project, site, phase);
      },
    },
    {
      id: "gem-body",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawBody(ctx, project, site, phase);
      },
    },
    {
      id: "gem-sparkles",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawSparkles(ctx, project, site, phase, seed);
      },
    },
    {
      id: "gem-light",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawLight(ctx, project, site, phase);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx gem-spin, MIT) for the horizontal reference canvas. */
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
    durationMs: DUR_MS,
    loop: true,
    siteOffset: SITE_OFFSET,
    hoverZ: HOVER_Z,
    bob: BOB,
    spinTurns: SPIN_TURNS,
    floorSpots: FLOOR_SPOTS,
    sparkleCount: SPARKLE_COUNT,
    sparkleLife: 0.4,
  }),
  loopTime,
  siteOf,
  poseAt,
  shadowAt,
  gemAt,
  floorSpotsAt,
  sparklesOf,
  sparkleAt,
});