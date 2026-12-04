// Sample — Pixelfx holy/holy-pillar, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/holy/holy-pillar.js` at 5294518c (vendored + PROVENANCE.md). Beats kept:
// light breaks through from above — a sun opens at the top and a fan of shafts converges on the mark, pulsing,
// while a sigil burns on the floor; then the fan folds shut — one-shot, 3.5 s.
//
// Oblique rebuild: the mark is the caster's feet captured once (a fixed world point), the sigil is a projected
// rune ring burning on the ground plane, and the shafts are a world-space fan from a high opening point down to the
// mark (wide at the top, converging on the floor). The sun at the top opens and the fan folds shut on the upstream
// beat table; the whole thing clears before `duration`.

import {
  clamp,
  disc,
  rand,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  lightHalo,
  mixHex,
  onceClock,
  propSite,
  px,
  sanitizeSeed,
  smooth,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/holy/holy-pillar.js";

export const id = "holy-pillar";
export const name = "圣光柱";
export const referenceEffectId = "pixelfx:holy/holy-pillar";
export const duration = 3.5;
export const loop = false;
export const defaultSeed = 3;
export const description = "圣光破云而下：高处张开一轮圣光，一束扇形光芒汇聚到地面印记上脉动，地面符文环随之燃烧，随后光扇合拢消散，一次性 3.5s。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "地面印记点燃" },
  { t: 0.7, label: "高处圣光张开" },
  { t: 1.2, label: "光扇汇聚" },
  { t: 1.9, label: "脉动峰值" },
  { t: 2.5, label: "光扇合拢" },
  { t: 3.1, label: "余晖消散" },
]);

const DUR = duration;
const SUN_Z = 96; // the opening high above the frame top edge area
const MARK_Z = 0;
const FAN_TOP_R = 16; // wide at the top
const FAN_BOTTOM_R = 2.5; // converging on the mark
const OPEN_AT = 0.55;
const FOLD_AT = 2.2;
const GONE = 2.95;
const SITE_OFFSET = Object.freeze({ x: 34, y: 2 });

export function pillarSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#3a2a10", "#6a521e", "#a8822e", "#d8b050", "#f2d878", "#fff0a8", "#fffad8", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[5], "#ffffff", 0.45), seedPhase: rand(seed, 1, 1) * 0.3 };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Opening scale of the sun at the top (0 before it opens, 1 while it holds, folds shut after FOLD_AT). */
export function sunOpenAt(t) {
  if (t < OPEN_AT) return 0;
  const open = ease.outCubic(clamp((t - OPEN_AT) / 0.3));
  const fold = 1 - smooth(FOLD_AT, GONE, t);
  return open * fold;
}

/** Shaft fan strength (same beat as the sun, a touch softer at the ends). */
export const fanAt = (t) => sunOpenAt(t) * (0.85 + 0.15 * Math.sin(t * TAU * 1.6));

/** Sigil heat on the floor: rises first, stays lit, then cools with the fan. */
export function sigilAt(t) {
  return smooth(0, 0.5, t) * (1 - smooth(GONE - 0.25, DUR - 0.15, t));
}

function drawGround(ctx, project, site, t, table) {
  const C = table.C;
  const heat = sigilAt(t);
  if (heat <= 0.01) return;
  // the burning sigil: projected rings + rune ticks, hot in the middle
  groundDisc(ctx, project, site, 13, { step: 1.5, alphaAt: (u) => 0.32 * heat * (1 - u), colorAt: () => C[4] });
  groundRing(ctx, project, site, { radius: 12, thickness: 1, color: C[6], alpha: 0.9 * heat, segments: 44 });
  groundRing(ctx, project, site, { radius: 8.5, thickness: 1, color: C[5], alpha: 0.8 * heat, segments: 36 });
  groundRing(ctx, project, site, { radius: 4.5, thickness: 1, color: C[7], alpha: 0.9 * heat, segments: 28 });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + t * 0.4 + (table.seedPhase ?? 0);
    const p = project({ x: site.x + Math.cos(a) * 10.5, y: site.y + Math.sin(a) * 10.5, z: 0.2 });
    px(ctx, p.x, p.y, i % 2 ? C[6] : C[4], heat);
  }
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 16, table.GLOW, 0.3 * heat);
}

function drawShafts(ctx, project, site, t, table) {
  const C = table.C;
  const fan = fanAt(t);
  if (fan <= 0.01) return;
  const top = project({ x: site.x, y: site.y, z: SUN_Z });
  const mark = project({ x: site.x, y: site.y, z: MARK_Z + 1 });
  // the sun opening high above: a bright disc with a corona
  disc(ctx, top.x, top.y, 4 + 7 * fan, C[6], 0.9 * fan);
  disc(ctx, top.x, top.y, 2 + 3 * fan, "#ffffff", fan);
  glowPx(ctx, top.x, top.y, 20, C[5], 0.4 * fan);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    px(ctx, top.x + Math.cos(a) * (8 + 6 * fan), top.y + Math.sin(a) * (8 + 6 * fan), C[6], 0.7 * fan);
  }
  // the fan of shafts: several translucent beams converging from the top opening onto the mark
  const shafts = 7;
  for (let i = 0; i < shafts; i++) {
    const q = (i / (shafts - 1)) * 2 - 1;
    const topX = top.x + q * FAN_TOP_R * fan;
    const markX = mark.x + q * FAN_BOTTOM_R;
    const width = (1 + 2.4 * (1 - Math.abs(q))) * fan;
    const steps = 30;
    for (let s = 0; s <= steps; s++) {
      const k = s / steps;
      const x = topX + (markX - topX) * k;
      const y = top.y + (mark.y - top.y) * k;
      const half = Math.max(0, Math.round(width * (1 - k * 0.7)));
      for (let d = -half; d <= half; d++) px(ctx, x + d, y, d === 0 ? C[7] : Math.abs(d) === half ? C[5] : C[6], (d === 0 ? 0.5 : 0.25) * fan * (0.4 + 0.6 * (1 - k)));
    }
  }
  // the convergence burst on the mark
  const pulse = 0.8 + 0.2 * Math.sin(t * TAU * 2);
  glowPx(ctx, mark.x, mark.y, 14, table.GLOW, 0.4 * fan * pulse);
}

function drawLight(ctx, project, site, t, table) {
  const fan = fanAt(t);
  const heat = sigilAt(t);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 20 }, 26, table.GLOW, 0.22 * Math.max(fan, heat * 0.6));
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 20, table.C[5], 0.2 * heat);
}

export function frameAt(t, options = {}) {
  const clock = onceClock(t, DUR);
  if (!clock) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = pillarSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const time = clock.time;
  return [
    groundItem("holy-pillar-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, time, table)),
    worldItem("holy-pillar-shafts", groundPoint, (ctx, project) => drawShafts(ctx, project, site, time, table)),
    worldItem("holy-pillar-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, time, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: false, sunZ: SUN_Z, fanTopRadius: FAN_TOP_R, fanBottomRadius: FAN_BOTTOM_R, openAt: OPEN_AT, foldAt: FOLD_AT, gone: GONE, siteOffset: SITE_OFFSET }),
  pillarSiteOf,
  sunOpenAt,
  fanAt,
  sigilAt,
  tablesFor,
});