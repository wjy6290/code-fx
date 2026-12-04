// Sample — Pixelfx holy/sunburst, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/holy/sunburst.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// white-hot core in a gold corona; long and short rays turn slowly round it, breathing, with glints running out
// along them that wink at the tips — a seamless 4 s loop.
//
// Oblique rebuild: the sun is a floating world item at a fixed site (bob in world z), drawn as a screen-facing
// radiant ball at the projected centre; the rays are screen-space spokes whose length breathes and which rotate an
// integer number of turns per loop; glints run out along the spokes and wink at their tips. A faint cold-warm light
// pool sits on the projected floor beneath it.

import {
  clamp,
  disc,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  lightHalo,
  loopClock,
  mixHex,
  propSite,
  px,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/holy/sunburst.js";

export const id = "sunburst";
export const name = "光耀日轮";
export const referenceEffectId = "pixelfx:holy/sunburst";
export const duration = 4.0;
export const loop = true;
export const defaultSeed = 2;
export const description = "悬浮的光耀日轮：白热核心外是金色日冕，长短光刺缓缓转动、随呼吸伸缩，光点沿光刺向外跑并在尖端眨眼，4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.4, label: "日轮呼吸" },
  { t: 1.0, label: "长光刺伸展" },
  { t: 1.6, label: "光点沿刺外跑" },
  { t: 2.2, label: "短刺收束" },
  { t: 3.0, label: "尖端眨眼" },
  { t: 3.9, label: "循环接缝" },
]);

const DUR = duration;
const CENTRE_Z = 26;
const CORE_R = 4;
const RAYS = 12; // 12 long + 12 short
const TURNS = 1; // integer turns per loop
const SITE_OFFSET = Object.freeze({ x: 40, y: -20 });

export function sunSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#3a2a10", "#6a521e", "#a8822e", "#d8b050", "#f2d878", "#fff0a8", "#fffad8", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[5], "#ffffff", 0.4), phaseOffset: (seed % 7) * 0.03 };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

export const centreAt = (phase) => ({ x: 0, y: 0, z: CENTRE_Z + Math.sin(phase * TAU) * 2 });

/** Ray i at a loop phase: angle, breathing length and the glint position running along it. */
export function rayAt(i, phase) {
  const long = i % 2 === 0;
  const base = (i / (RAYS * 2)) * TAU + phase * TAU * TURNS;
  const breathe = 1 + 0.18 * Math.sin(phase * TAU * 2 + i * 1.3);
  const len = (long ? 18 : 11) * breathe;
  const glintK = (((phase * 2 + i / (RAYS * 2)) % 1) + 1) % 1;
  return { angle: base, len, long, glintK, glint: glintK * len };
}

function drawGround(ctx, project, site, phase, table) {
  groundDisc(ctx, project, site, 14, { step: 2, alphaAt: (u) => 0.08 * (1 - u) * (1 - u), colorAt: () => table.GLOW });
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 12, table.C[5], 0.08);
}

function drawSun(ctx, project, site, phase, table) {
  const C = table.C;
  const centre = centreAt(phase);
  const c = project({ x: site.x, y: site.y, z: centre.z });
  const breathe = 1 + 0.1 * Math.sin(phase * TAU * 2 + table.phaseOffset);
  // rays: screen-space spokes, gold body with a white glint running out
  for (let i = 0; i < RAYS * 2; i++) {
    const ray = rayAt(i, phase);
    const ca = Math.cos(ray.angle);
    const sa = Math.sin(ray.angle);
    const inner = CORE_R + 2;
    for (let s = inner; s <= ray.len; s += 1) {
      const k = (s - inner) / (ray.len - inner);
      const col = ray.long ? (k < 0.3 ? C[6] : k < 0.7 ? C[5] : C[4]) : k < 0.4 ? C[5] : C[4];
      const width = ray.long && k < 0.25 ? 1 : 0;
      px(ctx, c.x + ca * s, c.y + sa * s, col, 0.9 - k * 0.3);
      if (width && k < 0.2) px(ctx, c.x + ca * s + -sa, c.y + sa * s + ca, col, 0.6);
    }
    // the glint running along the ray
    const gp = project({ x: site.x + ca * (inner + ray.glint), y: site.y + sa * (inner + ray.glint), z: centre.z });
    px(ctx, gp.x, gp.y, "#ffffff", 0.9);
    if (ray.glintK > 0.9) glowPx(ctx, gp.x, gp.y, 3, C[6], 0.5);
    // the tip winks
    const tip = project({ x: site.x + ca * ray.len, y: site.y + sa * ray.len, z: centre.z });
    if (Math.sin(phase * TAU * 4 + i) > 0.6) px(ctx, tip.x, tip.y, "#ffffff", 0.9);
  }
  // the corona and the white-hot core
  disc(ctx, c.x, c.y, CORE_R * 1.8 * breathe, C[4], 0.8);
  disc(ctx, c.x, c.y, CORE_R * 1.2 * breathe, C[6], 1);
  disc(ctx, c.x, c.y, CORE_R * 0.7 * breathe, "#ffffff", 1);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + phase * TAU * 0.5;
    px(ctx, c.x + Math.cos(a) * CORE_R * 2.2 * breathe, c.y + Math.sin(a) * CORE_R * 1.4 * breathe, C[6], 0.8);
  }
  glowPx(ctx, c.x, c.y, 16, C[5], 0.4);
}

function drawLight(ctx, project, site, phase, table) {
  const centre = centreAt(phase);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: centre.z }, 30, table.GLOW, 0.24);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: centre.z - CORE_R }, 14, table.C[6], 0.18);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = sunSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("sunburst-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("sunburst-rays", groundPoint, (ctx, project) => drawSun(ctx, project, site, phase, table)),
    worldItem("sunburst-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, centreZ: CENTRE_Z, coreRadius: CORE_R, rays: RAYS, turns: TURNS, siteOffset: SITE_OFFSET }),
  sunSiteOf,
  centreAt,
  rayAt,
  tablesFor,
});