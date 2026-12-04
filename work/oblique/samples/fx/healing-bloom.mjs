// Sample — Pixelfx nature/healing-bloom, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/healing-bloom.js` at 5294518c (vendored + PROVENANCE.md). Beats kept:
// a sprout pushes up and unfurls, a bud swells and opens round a glowing golden heart in a flare of healing light;
// its petals lift away one by one as motes — one-shot, 3.3 s.
//
// Oblique rebuild: the bloom grows out of a fixed ground patch: the stem is a world-z column from the projected
// floor, the bud and the opened flower are screen-facing billboards at the projected top (a flower has no ground
// orientation), the golden heart is a bright core with a healing flare, and the petals detach one by one as motes
// that drift up in world space before the one-shot tail clears.

import {
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  lightHalo,
  mixHex,
  onceClock,
  polyFillPx,
  propSite,
  px,
  sanitizeSeed,
  smooth,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/nature/healing-bloom.js";

export const id = "healing-bloom";
export const name = "治愈之花";
export const referenceEffectId = "pixelfx:nature/healing-bloom";
export const duration = 3.3;
export const loop = false;
export const defaultSeed = 4;
export const description = "从地面长出的治愈之花：嫩茎顶开土壤升起，花苞鼓起后绽开、露出金色花心并爆出治愈光晕，花瓣随后逐片化成光尘飘走，一次性 3.3s。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "嫩芽破土" },
  { t: 0.9, label: "花茎升起" },
  { t: 1.5, label: "花苞鼓起" },
  { t: 1.9, label: "花朵绽开" },
  { t: 2.4, label: "花瓣逐片飘走" },
  { t: 3.0, label: "光尘散尽" },
]);

const DUR = duration;
const STEM_H = 12;
const PETALS = 6;
const OPEN_AT = 1.55;
const SHED_AT = 2.1;
const SHED_STEP = 0.16;
const SITE_OFFSET = Object.freeze({ x: 26, y: 6 });

export function bloomSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#0e2412", "#1a4020", "#2a6030", "#3f8a40", "#62b050", "#94d070", "#c8f0a0", "#f0ffe0"];
const GOLD_DEFAULT = ["#4a3410", "#8a6420", "#c89830", "#f0c850", "#ffe890", "#fffad0"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = {
    seed,
    C,
    GOLD: fitPalette(GOLD_DEFAULT, 6),
    GLOW: mixHex("#f0c850", "#ffffff", 0.35),
    petals: Array.from({ length: PETALS }, (_, i) => ({ i, a: (i / PETALS) * TAU + 0.3 + (seed % 3) * 0.1, len: 9 + ((i * 5) % 4) })),
    motes: Array.from({ length: 18 }, (_, i) => ({ i, born: SHED_AT + ((i * 0.17) % 1.1), a: ((i * 7) % 360) * (Math.PI / 180), rise: 6 + ((i * 3) % 8), drift: ((i % 5) - 2) * 1.2 })),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Stem height at one-shot time t (grows, then holds). */
export const stemAt = (t) => STEM_H * smooth(0, 1.0, t);

/** Bud/open state: `open` 0 (bud) .. 1 (fully open); petals start leaving after SHED_AT. */
export function bloomAt(t) {
  const open = ease.outCubic(clamp((t - OPEN_AT) / 0.45));
  const shed = Math.max(0, t - SHED_AT);
  const shedPetals = Math.min(PETALS, Math.floor(shed / SHED_STEP) + (t >= SHED_AT ? 1 : 0));
  return { open, shedPetals: t >= SHED_AT ? shedPetals : 0, flare: t >= OPEN_AT ? Math.max(0, 1 - (t - OPEN_AT) / 0.5) : 0 };
}

function drawGround(ctx, project, site, t, table) {
  const C = table.C;
  // the healing patch on the floor: a soft green disc with grass blades
  groundDisc(ctx, project, site, 11, { step: 1.5, alphaAt: (u) => 0.3 * (1 - u), colorAt: (u) => (u > 0.7 ? C[5] : C[3]) });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU;
    const r = 3 + (i % 4) * 1.6;
    const p = project({ x: site.x + Math.cos(a) * r, y: site.y + Math.sin(a) * r, z: 0.2 });
    px(ctx, p.x, p.y, C[4], 0.8);
    px(ctx, p.x, p.y - 1, C[6], 0.7);
  }
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 14, table.GLOW, 0.14 + 0.1 * bloomAt(t).flare);
}

function drawPlant(ctx, project, site, t, table) {
  const C = table.C;
  const { GOLD } = table;
  const stem = stemAt(t);
  const bloom = bloomAt(t);
  // the stem: a thin world-z column with two leaves
  for (let z = 0; z <= stem; z += 0.6) {
    const p = project({ x: site.x, y: site.y, z });
    px(ctx, p.x, p.y, C[2]);
    if (z < stem - 1) px(ctx, p.x + 1, p.y, C[4]);
  }
  const leafZ = stem * 0.45;
  const lp = project({ x: site.x + 2, y: site.y, z: leafZ });
  px(ctx, lp.x, lp.y, C[4]);
  px(ctx, lp.x + 1, lp.y, C[5]);
  px(ctx, lp.x + 2, lp.y - 1, C[6]);
  const lp2 = project({ x: site.x - 2, y: site.y, z: leafZ + 2 });
  px(ctx, lp2.x, lp2.y, C[3]);
  px(ctx, lp2.x - 1, lp2.y, C[4]);
  // the bud / bloom at the stem top (screen-facing billboard)
  const head = project({ x: site.x, y: site.y, z: stem + 1 });
  if (bloom.open < 0.15) {
    // closed bud: a green teardrop
    for (let dy = -5; dy <= 1; dy++) {
      const half = Math.max(1, Math.round(2.4 * (1 - Math.abs(dy + 2) / 4)));
      for (let dx = -half; dx <= half; dx++) px(ctx, head.x + dx, head.y + dy, dy < -2 ? C[6] : C[4]);
    }
    px(ctx, head.x - 1, head.y - 4, "#ffffff", 0.7);
  } else {
    // opened flower: petals radiating from the golden heart, shedding one by one
    const petalScale = 0.4 + 0.6 * bloom.open;
    for (const petal of table.petals) {
      const shed = petal.i < bloom.shedPetals;
      const a = petal.a + t * 0.1;
      const len = petal.len * petalScale * (shed ? 0.4 : 1);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (let s = 1; s <= len; s += 1) {
        const w = Math.max(0, Math.round((1 - s / len) * 2.2));
        for (let d = -w; d <= w; d++) px(ctx, head.x + ca * s - sa * d, head.y + sa * s + ca * d, shed ? C[5] : s > len * 0.6 ? C[6] : C[5], shed ? 0.5 : 1);
      }
      if (!shed && s2IsTip(bloom, petal)) px(ctx, head.x + ca * (len + 1), head.y + sa * (len + 1), "#ffffff", 0.8);
    }
    // the healing light flare when it opens
    if (bloom.flare > 0.02) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + t * 1.5;
        const r = 6 + 8 * (1 - bloom.flare);
        px(ctx, head.x + Math.cos(a) * r, head.y + Math.sin(a) * r, "#ffffff", 0.6 * bloom.flare);
      }
      lightHalo(ctx, project, { x: site.x, y: site.y, z: stem + 3 }, 16, table.GLOW, 0.4 * bloom.flare);
    }
    // the golden heart
    disc(ctx, head.x, head.y, 2.4, GOLD[4], 1);
    disc(ctx, head.x, head.y, 1.4, "#ffffff", 1);
    glowPx(ctx, head.x, head.y, 8, GOLD[3], 0.4);
  }
  // shed petals drifting away as golden motes
  for (const mote of table.motes) {
    const age = t - mote.born;
    if (age < 0 || age > 1.1) continue;
    const z = stem + 3 + age * mote.rise;
    const x = site.x + Math.cos(mote.a) * (4 + age * 3) + mote.drift * age;
    const p = project({ x, y: site.y + Math.sin(mote.a) * (2 + age * 2), z });
    const k = 1 - age / 1.1;
    px(ctx, p.x, p.y, k > 0.5 ? GOLD[4] : GOLD[2], 0.85 * k);
    if (mote.i % 3 === 0) glowPx(ctx, p.x, p.y, 2.5, GOLD[3], 0.2 * k);
  }
}

function s2IsTip(bloom, petal) {
  void petal;
  return bloom.open > 0.6;
}

function drawLight(ctx, project, site, t, table) {
  const stem = stemAt(t);
  const bloom = bloomAt(t);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: stem + 2 }, 14, table.GOLD[3], 0.16 + 0.14 * bloom.flare);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 12, table.C[5], 0.1);
}

export function frameAt(t, options = {}) {
  const clock = onceClock(t, DUR);
  if (!clock) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = bloomSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const time = clock.time;
  return [
    groundItem("healing-bloom-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, time, table)),
    worldItem("healing-bloom-plant", groundPoint, (ctx, project) => drawPlant(ctx, project, site, time, table)),
    worldItem("healing-bloom-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, time, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: false, stemHeight: STEM_H, petals: PETALS, openAt: OPEN_AT, shedAt: SHED_AT, shedStep: SHED_STEP, siteOffset: SITE_OFFSET }),
  bloomSiteOf,
  stemAt,
  bloomAt,
  tablesFor,
});