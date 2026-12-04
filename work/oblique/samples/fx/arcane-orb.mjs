// Sample — Pixelfx arcane/arcane-orb, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/arcane/arcane-orb.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// floating orb of smoky violet glass with a swirl turning round a white-hot heart, two tilted rings of light
// orbiting behind and in front — a seamless 2.4 s loop.
//
// Oblique rebuild: the orb is a floating world prop at a fixed site (bob in world z), drawn as a screen-facing
// glass sphere at the projected centre (an orb has no ground orientation); its swirl turns an integer number of
// turns per loop, the two tilted rings orbit it in world (x, y) and are split into far/near halves by measured
// world depth (drawn around the sphere body), and a cold light pool sits on the projected floor.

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
  rand,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/arcane/arcane-orb.js";

export const id = "arcane-orb";
export const name = "奥术球";
export const referenceEffectId = "pixelfx:arcane/arcane-orb";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 4;
export const description = "悬浮的奥术球：烟紫色玻璃球里绕着白热核心旋转的涡流，两圈倾斜光环前后环绕，地面有一圈冷光，2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "核心亮起" },
  { t: 0.72, label: "涡流转动" },
  { t: 1.14, label: "外环转到前景" },
  { t: 1.62, label: "玻璃泛光" },
  { t: 2.04, label: "内环转到前景" },
  { t: 2.34, label: "循环接缝" },
]);

const DUR = duration;
const ORB_Z = 24;
const ORB_R = 7;
const SITE_OFFSET = Object.freeze({ x: 36, y: -12 });
const SWIRL_TURNS = 2; // integer turns per loop

export function orbSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#14082a", "#2a1050", "#4a1e88", "#7433c0", "#a05ff0", "#c88cff", "#e8c8ff", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[5], "#ffffff", 0.3), swirlPhase: rand(seed, 1, 1) * 0.6, ringPhase: rand(seed, 2, 2) * 0.2 };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

export const centreAt = (phase) => ({ x: 0, y: 0, z: ORB_Z + Math.sin(phase * TAU) * 2 });

/** Tilted ring i at loop phase p: k in [0,1) around the ring; `depth` splits far/near halves. */
export function ringAt(i, phase, k) {
  const a = k * TAU + phase * TAU * (i ? 1 : -1) + (i ? 0.3 : 0);
  const radius = i ? 10 : 12;
  const tilt = 0.85;
  return { x: Math.cos(a) * radius, y: Math.sin(a) * radius * 0.35, z: Math.sin(a) * radius * tilt, depth: Math.sin(a) };
}

function drawGround(ctx, project, site, phase, table) {
  const C = table.C;
  groundDisc(ctx, project, site, 12, { step: 2, alphaAt: (u) => 0.16 * (1 - u) * (1 - u), colorAt: () => table.GLOW });
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 12, C[4], 0.12);
}

function drawRingHalves(ctx, project, site, phase, table, front) {
  const C = table.C;
  for (let i = 0; i < 2; i++) {
    const steps = 34;
    for (let k = 0; k <= steps; k++) {
      const r = ringAt(i, phase, k / steps);
      if (r.depth >= 0 !== front) continue;
      const p = project({ x: site.x + r.x, y: site.y + r.y, z: ORB_Z + r.z });
      px(ctx, p.x, p.y, front ? C[6] : C[4], front ? 0.9 : 0.6);
    }
  }
}

function drawOrb(ctx, project, site, phase, table) {
  const C = table.C;
  const centre = centreAt(phase);
  const c = project({ x: site.x + centre.x, y: site.y + centre.y, z: centre.z });
  // the glass body: smoky violet with a bright rim, deeper towards the bottom
  for (let dy = -ORB_R; dy <= ORB_R; dy++) {
    const half = Math.floor(Math.sqrt(Math.max(0, ORB_R * ORB_R - dy * dy)));
    for (let dx = -half; dx <= half; dx++) {
      const d = Math.hypot(dx, dy) / ORB_R;
      if (d > 0.88) px(ctx, c.x + dx, c.y + dy, dx + dy < 0 ? C[6] : C[2], 0.85);
      else px(ctx, c.x + dx, c.y + dy, d > 0.62 ? C[2] : C[1], 0.32);
    }
  }
  // the swirl turning round the white-hot heart
  for (let arm = 0; arm < 3; arm++) {
    for (let s = 0; s < 1; s += 0.05) {
      const a = s * TAU * 2 + phase * TAU * SWIRL_TURNS + (arm / 3) * TAU + table.swirlPhase;
      const r = ORB_R * (0.3 + 0.6 * s);
      const p = project({ x: site.x + centre.x + Math.cos(a) * r, y: site.y + centre.y + Math.sin(a) * r * 0.5, z: centre.z + Math.sin(a) * r * 0.7 });
      px(ctx, p.x, p.y, s < 0.4 ? C[6] : C[4], 0.55 + 0.35 * (1 - s));
    }
  }
  disc(ctx, c.x, c.y, 2.4, C[7], 0.95);
  disc(ctx, c.x, c.y, 1.4, "#ffffff", 1);
  glowPx(ctx, c.x, c.y, 9, C[5], 0.4);
  // the shine
  px(ctx, c.x - Math.round(ORB_R * 0.45), c.y - Math.round(ORB_R * 0.55), "#ffffff");
}

function drawLight(ctx, project, site, phase, table) {
  const centre = centreAt(phase);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: centre.z }, 20, table.GLOW, 0.24);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: centre.z - ORB_R }, 10, table.C[4], 0.14);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = orbSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("arcane-orb-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("arcane-orb-back", groundPoint, (ctx, project) => drawRingHalves(ctx, project, site, phase, table, false)),
    worldItem("arcane-orb-body", groundPoint, (ctx, project) => drawOrb(ctx, project, site, phase, table)),
    worldItem("arcane-orb-front", groundPoint, (ctx, project) => drawRingHalves(ctx, project, site, phase, table, true)),
    worldItem("arcane-orb-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, orbZ: ORB_Z, radius: ORB_R, swirlTurns: SWIRL_TURNS, siteOffset: SITE_OFFSET }),
  orbSiteOf,
  centreAt,
  ringAt,
  tablesFor,
});