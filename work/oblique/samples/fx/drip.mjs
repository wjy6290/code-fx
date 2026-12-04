// Sample — Pixelfx water/drip, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/water/drip.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a bead
// swells under a wet stone tip and catches the light, pinches off, falls stretched by its speed and plinks into a
// puddle with a crown, two rings and a tiny rebound — a seamless 1.6 s loop.
//
// Oblique rebuild: the puddle is a projected ground-plane pool at a fixed world site; the dripstone hangs from a
// high world point near the top of the frame (the source is essentially above the fixed camera, only its wet tip
// enters the shot) and the drop falls in world z, stretching with its velocity, landing on the puddle.
// Ripples are world-plane rings (the camera sees the water surface, not a side-view line). The whole bead ->
// fall -> plink beat table finishes before the loop seam, so the 1.6 s seam has no popping ring.

import {
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  lightHalo,
  loopClock,
  mixHex,
  propSite,
  px,
  rand,
  rect,
  sanitizeSeed,
  smooth,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/water/drip.js";

export const id = "drip";
export const name = "滴水";
export const referenceEffectId = "pixelfx:water/drip";
export const duration = 1.6;
export const loop = true;
export const defaultSeed = 1;
export const description = "岩顶滴水：湿石尖上的水珠越聚越大、拉长脱落，在世界 z 中加速坠入地面水洼，砸起水冠、两圈涟漪和一个小回弹，1.6s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.24, label: "水珠在石尖鼓起" },
  { t: 0.62, label: "水珠拉出细颈" },
  { t: 0.82, label: "水珠脱落" },
  { t: 1.08, label: "下落拉伸" },
  { t: 1.39, label: "砸入水洼" },
  { t: 1.52, label: "涟漪与小回弹" },
]);

const DUR = duration;
const SRC_Z = 86; // the wet dripstone tip: the ceiling itself sits above the fixed camera
const G = 760; // world z gravity, upstream `G`
const LET = 0.78; // upstream bead release time
const PUDDLE_R = 20;
const RING_LIFE = 0.2;
const REBOUND = 0.06;
const BACK = 0.06;
const SITE_OFFSET = Object.freeze({ x: 16, y: -8 });

export function dripSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

/** Seconds after the cast when the drop lands (upstream `landAt(H)`). */
export const landAt = (letT = LET, height = SRC_Z, g = G) => letT + Math.sqrt((2 * height) / g);

const PALETTE_DEFAULT = ["#061c33", "#0a3358", "#0f5580", "#1878a8", "#2fa3c8", "#62c9e0", "#a8ecf0", "#e8ffff"];
const ROCK_DEFAULT = ["#22222c", "#34343f", "#4a4a56", "#63636f", "#82828e", "#a0a0aa"];
const WET = ["#5d6a86", "#9fb6d6"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = {
    seed,
    C,
    ROCK: fitPalette(ROCK_DEFAULT, 6),
    WET,
    GLOW: mixHex(C[5], "#ffffff", 0.15),
    LAND: landAt(),
    // seeded micro-detail: bead wobble phase, puddle glint offsets and the crown fleck velocities
    wob: 0.12 + 0.06 * rand(seed, 1, 1),
    glint: [rand(seed, 2, 2), rand(seed, 3, 2), rand(seed, 4, 2)],
    crown: [[-26 - 8 * rand(seed, 5, 5), 70 - 12 * rand(seed, 5, 6)], [24 + 8 * rand(seed, 6, 5), 64 - 12 * rand(seed, 6, 6)], [-6 + 10 * rand(seed, 7, 5), 90 - 16 * rand(seed, 7, 6)]],
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Pure bead/drop state at a loop phase (also used by the acceptance suite). */
export function dropState(phase) {
  const t = phase * DUR;
  if (t < LET) {
    const k = t / LET;
    const r = 0.7 + 2.3 * ease.inQuad(k);
    const wob = 0.15 * Math.sin(t * 26) * k;
    const neck = smooth(0.82, 1, k) * 2.5;
    return { stage: "bead", t, z: SRC_Z - r - neck, r, wob, neck, k, land: false };
  }
  const f = t - LET;
  const fallZ = SRC_Z - 3 - 0.5 * G * f * f;
  const land = t >= landAtTable();
  if (!land) return { stage: "fall", t, f, z: fallZ, vy: G * f, r: 2, land: false };
  return { stage: "plink", t, u: t - landAtTable(), land: true };
}
function landAtTable() {
  return landAt();
}

function drawPuddle(ctx, project, site, table) {
  const C = table.C;
  groundDisc(ctx, project, site, PUDDLE_R, {
    step: 1.5,
    alphaAt: (u, wx) => 0.7 * Math.min(1, (1 - u) * 5),
    colorAt: (u) => (u > 0.9 ? C[2] : C[1]),
  });
  // the far edge catches the light in one fine line (a projected world ring at the far side)
  for (let i = 0; i <= 40; i++) {
    const a = Math.PI + (i / 40) * Math.PI;
    const p = project({ x: site.x + Math.cos(a) * PUDDLE_R, y: site.y + Math.sin(a) * PUDDLE_R, z: 0.2 });
    px(ctx, p.x, p.y, Math.abs(Math.cos(a)) < 0.5 ? C[4] : C[3], 0.9);
  }
  // a few seeded glints drifting on the puddle
  for (const g of table.glint) {
    const p = project({ x: site.x + (g - 0.5) * PUDDLE_R, y: site.y + (g * 1.7 - 0.8) * PUDDLE_R * 0.4, z: 0.2 });
    px(ctx, p.x, p.y, C[5], 0.6);
  }
}

function drawDripstone(ctx, project, site, table) {
  const ST = table.ROCK;
  // only the wet tip of the ceiling dripstone enters the fixed camera: a dark ragged wedge at the top edge
  for (let j = 0; j < 7; j++) {
    const z = SRC_Z + 2 + j;
    const half = 6 - j * 0.6;
    const p = project({ x: site.x, y: site.y, z });
    for (let i = -Math.floor(half); i <= Math.floor(half); i++) {
      const rim = Math.abs(i) > half - 1 || j === 6;
      px(ctx, p.x + i, p.y, rim ? ST[0] : i < -1 ? ST[4] : i < 2 ? ST[3] : ST[2]);
    }
  }
  // a wet streak down to the tip, catching the light
  for (let z = SRC_Z + 1.5; z <= SRC_Z + 4; z += 0.8) {
    const p = project({ x: site.x - 1, y: site.y, z });
    px(ctx, p.x, p.y, table.WET[0]);
  }
  const tip = project({ x: site.x - 1, y: site.y, z: SRC_Z + 1 });
  px(ctx, tip.x, tip.y, "#ffffff");
}

function drawDrop(ctx, project, site, table, phase) {
  const C = table.C;
  const st = dropState(phase);
  if (st.stage === "bead") {
    const p = project({ x: site.x, y: site.y, z: st.z });
    const wob = st.wob + (table.wob - 0.15) * Math.sin(st.k * 9);
    const rx = Math.max(1, Math.round(st.r * (1 - wob)));
    const ry = Math.max(1, Math.round(st.r * (1 + wob) + 0.3 * st.k));
    if (st.neck > 0.2) {
      const neck = project({ x: site.x, y: site.y, z: SRC_Z - st.neck });
      px(ctx, neck.x, neck.y, C[5]);
    }
    disc(ctx, p.x, p.y, Math.max(rx, ry), C[3], 0.9);
    disc(ctx, p.x, p.y, Math.max(1, rx), C[4], 0.9);
    if (st.r > 1) px(ctx, p.x - Math.round(rx * 0.4), p.y - Math.round(ry * 0.45), "#ffffff");
    glowPx(ctx, p.x, p.y, 4 + st.r * 2, C[5], 0.14 + 0.14 * st.k);
    return;
  }
  if (st.stage === "fall") {
    const p = project({ x: site.x, y: site.y, z: st.z });
    const stretch = clamp(2 + st.vy * 0.008, 2, 6);
    rect(ctx, p.x - 0.5, p.y - stretch, 2, stretch + 1, C[5], 0.9);
    px(ctx, p.x, p.y, C[6]);
    px(ctx, p.x, p.y - stretch, "#ffffff");
    glowPx(ctx, p.x, p.y, 5, C[5], 0.18);
    return;
  }
  // the plink: white fleck, crown of flecks, two rings and the rebound bead
  const u = st.u;
  if (u < 0.06) {
    const p = project({ x: site.x, y: site.y, z: 0.5 });
    px(ctx, p.x, p.y, "#ffffff");
    px(ctx, p.x - 1, p.y, C[6]);
    px(ctx, p.x + 1, p.y, C[6]);
    glowPx(ctx, p.x, p.y, 10, C[5], 0.5 * (1 - u / 0.06));
  }
  // the crown: three flecks thrown out and back, in world x/z (seeded speeds)
  for (const [vx, vh] of table.crown) {
    const h = vh * u - 0.5 * G * u * u;
    if (h > 0 && u < 0.3) {
      const p = project({ x: site.x + vx * u * 0.06, y: site.y, z: h * 0.06 });
      px(ctx, p.x, p.y, u < 0.1 ? "#ffffff" : C[6]);
    }
  }
  // the rebound: a bead pops up out of the middle and drops back
  const r = u - REBOUND;
  const h = 52 * r - 0.5 * G * 0.5 * r * r * 2;
  if (r > 0 && h > 0) {
    const p = project({ x: site.x, y: site.y, z: Math.max(0.5, h * 0.06) });
    const base = project({ x: site.x, y: site.y, z: 0.2 });
    px(ctx, base.x, base.y, C[5]);
    px(ctx, p.x, p.y, C[6]);
    px(ctx, p.x, p.y - 1, "#ffffff");
  }
  glowPx(ctx, project({ x: site.x, y: site.y, z: 0.4 }).x, project({ x: site.x, y: site.y, z: 0.4 }).y, 16, C[4], 0.2 * (1 - clamp(u / 0.6)));
}

function drawRings(ctx, project, site, table, phase) {
  const C = table.C;
  const land = landAtTable();
  const t = phase * DUR;
  const u = t - land;
  if (u >= 0 && u < RING_LIFE) {
    const radius = 2 + 17 * ease.outCubic(u / RING_LIFE);
    const p = project({ x: site.x, y: site.y, z: 0.3 });
    groundRing(ctx, project, site, { radius, z: 0.3, thickness: 1, color: u < 0.05 ? "#ffffff" : C[5], alpha: 1.1 * (1 - u / RING_LIFE) });
    void p;
  }
  const v = t - land - REBOUND - BACK;
  if (v >= 0 && v < 0.14) {
    const radius = 1.5 + 9 * ease.outCubic(v / 0.14);
    groundRing(ctx, project, site, { radius, z: 0.3, thickness: 1, color: C[5], alpha: 0.9 * (1 - v / 0.14) });
  }
}

function drawLight(ctx, project, site, table) {
  lightHalo(ctx, project, { x: site.x, y: site.y, z: SRC_Z + 2 }, 7, table.C[5], 0.14);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 18, table.C[3], 0.12);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = dripSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("drip-ground", groundPoint, (ctx, project) => {
      drawPuddle(ctx, project, site, table);
      drawRings(ctx, project, site, table, phase);
    }),
    worldItem("drip-stone", groundPoint, (ctx, project) => drawDripstone(ctx, project, site, table)),
    worldItem("drip-drop", groundPoint, (ctx, project) => drawDrop(ctx, project, site, table, phase)),
    worldItem("drip-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, srcZ: SRC_Z, gravity: G, let: LET, landAt: landAt(), puddleRadius: PUDDLE_R, siteOffset: SITE_OFFSET }),
  dripSiteOf,
  dropState,
  landAt,
  tablesFor,
  ringLife: RING_LIFE,
  rebound: REBOUND,
});