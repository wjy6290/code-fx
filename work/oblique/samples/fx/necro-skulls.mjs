// Sample — Pixelfx shadow/necro-skulls, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/shadow/necro-skulls.js` at 5294518c (vendored + PROVENANCE.md). Beats kept:
// spectral skulls circle a cold green flame on a tilted orbit, passing behind and before it, eyes lit, trailing
// curls of ghost smoke — a seamless 3 s loop.
//
// Oblique rebuild: the cold flame is a fixed world point (flame tongues stacked up world z); the three skulls orbit
// it on a tilted path authored in world (x, y) at flame height, and each skull's world depth decides whether it is
// drawn before (behind the flame) or after (in front of it), with a billboard skull sprite at the projected
// position and a trail of fading ghost-smoke puffs left in world space.

import {
  clamp,
  disc,
  fitPalette,
  flameTongue,
  glowPx,
  groundDisc,
  groundItem,
  hotFirst,
  lightHalo,
  loopClock,
  makeR,
  mixHex,
  noiseFor,
  propSite,
  px,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/shadow/necro-skulls.js";

export const id = "necro-skulls";
export const name = "死灵骷髅";
export const referenceEffectId = "pixelfx:shadow/necro-skulls";
export const duration = 3.0;
export const loop = true;
export const defaultSeed = 4;
export const description = "冷绿鬼火为中心、三颗幽灵骷髅沿倾斜轨道环绕：骷髅从鬼火后方转到前方，眼窝亮着冷光，身后拖出鬼烟卷曲，3s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "鬼火燃起" },
  { t: 0.8, label: "骷髅转到后方" },
  { t: 1.4, label: "骷髅从前方掠过" },
  { t: 1.9, label: "眼窝亮起" },
  { t: 2.5, label: "鬼烟拖尾" },
  { t: 2.94, label: "循环接缝" },
]);

const DUR = duration;
const FLAME_Z = 22;
const ORBIT_R = 13;
const SKULLS = 3;
const SITE_OFFSET = Object.freeze({ x: 34, y: -16 });

export function skullSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#06040c", "#140a20", "#281238", "#40205c", "#603488", "#8858b8", "#b890e0", "#f0e0ff"];
const GREEN_DEFAULT = ["#04140c", "#082818", "#0e4a24", "#187a34", "#2ab050", "#62e07a", "#b8ffc8", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GREEN: hotFirst(fitPalette(GREEN_DEFAULT, 7)), GLOW: mixHex("#62e07a", "#ffffff", 0.25), N: noiseFor(DUR), trails: trailsOf(seed) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Skull i at a loop phase: orbit angle, world offset and depth (far/near). */
export function skullAt(i, phase) {
  const a = (i / SKULLS) * TAU + phase * TAU;
  return {
    a,
    x: Math.cos(a) * ORBIT_R,
    y: Math.sin(a) * ORBIT_R * 0.55,
    z: FLAME_Z + Math.sin(a * 2) * 3,
    depth: Math.sin(a),
    bob: Math.sin(phase * TAU * 2 + i * 1.7) * 1.5,
  };
}

const TRAIL_COUNT = 24;
function trailsOf(seed) {
  const out = [];
  for (let i = 0; i < TRAIL_COUNT; i++) {
    const r = makeR(seed, i, 100);
    out.push({ i, skull: i % SKULLS, born: r.next(), life: r.range(0.4, 0.8), rise: r.range(2, 6), drift: r.range(-2, 2), size: r.range(1.4, 2.6) });
  }
  return out;
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

function drawFlame(ctx, project, site, phase, table) {
  const { GREEN, N } = table;
  const p = project({ x: site.x, y: site.y, z: FLAME_Z });
  // the cold green flame: three tongues stacked up world z
  for (let i = 0; i < 3; i++) {
    const h = 8 + i * 3 + Math.sin(phase * TAU * 3 + i * 1.7) * 2;
    flameTongue(ctx, project, {
      site,
      dx: (i - 1) * 1.6,
      baseZ: FLAME_Z - 4,
      h,
      w: 2.6 - i * 0.4,
      sweep: Math.sin(phase * TAU * 2 + i) * 2,
      N,
      t: phase * DUR,
      seed: table.seed,
      i: 40 + i,
      H: GREEN,
      layers: [[1, 1, 4], [0.7, 0.85, 3], [0.45, 0.6, 1]],
      jit: 0.4,
      wob: 0.8,
    });
  }
  disc(ctx, p.x, p.y, 2.4, "#ffffff", 0.9);
  glowPx(ctx, p.x, p.y, 12, GREEN[2], 0.4);
}

function drawSkullBillboard(ctx, x, y, phase, table, index) {
  const { C, GREEN } = table;
  const look = Math.sin(phase * TAU * 2 + index) > 0 ? 1 : -1;
  // cranium: a 7x6 dark-violet billboard with a pale rim and lit green eye sockets
  for (let dy = -3; dy <= 3; dy++) {
    const half = dy === 3 ? 1 : dy > 0 ? 2 : 3;
    for (let dx = -half; dx <= half; dx++) {
      const rim = Math.abs(dx) === half || Math.abs(dy) === 3;
      px(ctx, x + dx, y + dy, rim ? C[6] : C[1]);
    }
  }
  // jaw
  px(ctx, x, y + 4, C[5]);
  px(ctx, x - 1, y + 4, C[3]);
  px(ctx, x + 1, y + 4, C[3]);
  // lit eye sockets looking at the flame
  const eye = look > 0 ? 1 : -1;
  px(ctx, x - 1, y - 1, GREEN[1], 1);
  px(ctx, x + 1, y - 1, GREEN[1], 1);
  px(ctx, x - 1 + (eye > 0 ? 1 : 0), y - 1, "#ffffff", 0.8);
  glowPx(ctx, x, y - 1, 4, GREEN[2], 0.3);
  // a wisp of ghost smoke trailing behind
  px(ctx, x - eye * 3, y + 2, C[5], 0.5);
  px(ctx, x - eye * 4, y + 3, C[4], 0.35);
}

function drawSkulls(ctx, project, site, phase, table, front) {
  for (let i = 0; i < SKULLS; i++) {
    const st = skullAt(i, phase);
    if (st.depth >= 0 !== front) continue;
    const p = project({ x: site.x + st.x, y: site.y + st.y, z: st.z + st.bob });
    drawSkullBillboard(ctx, p.x, p.y, phase, table, i);
    if (front) glowPx(ctx, p.x, p.y, 5, table.GREEN[2], 0.16);
  }
  // ghost-smoke curls shed by the skulls
  for (const trail of table.trails) {
    const age = loopAge(phase, trail.born, trail.life);
    if (age === null) continue;
    const st = skullAt(trail.skull, phase - age / DUR);
    if (st.depth >= 0 !== front) continue;
    const k = 1 - age / trail.life;
    const p = project({ x: site.x + st.x + trail.drift * age, y: site.y + st.y, z: st.z + trail.rise * age });
    disc(ctx, p.x, p.y, trail.size * (0.7 + age * 1.2), table.C[5], 0.16 * k);
    disc(ctx, p.x - 0.5, p.y - 0.5, trail.size * 0.5, table.C[6], 0.14 * k);
  }
}

function drawGround(ctx, project, site, phase, table) {
  const C = table.C;
  groundDisc(ctx, project, site, 12, { step: 2, alphaAt: (u) => 0.14 * (1 - u) * (1 - u), colorAt: () => table.GREEN[2] });
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 12, C[3], 0.1);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = skullSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("necro-skulls-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("necro-skulls-back", groundPoint, (ctx, project) => drawSkulls(ctx, project, site, phase, table, false)),
    worldItem("necro-skulls-flame", groundPoint, (ctx, project) => drawFlame(ctx, project, site, phase, table)),
    worldItem("necro-skulls-front", groundPoint, (ctx, project) => drawSkulls(ctx, project, site, phase, table, true)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, flameZ: FLAME_Z, orbitRadius: ORBIT_R, skulls: SKULLS, siteOffset: SITE_OFFSET }),
  skullSiteOf,
  skullAt,
  tablesFor,
  particles: Object.freeze({ trails: TRAIL_COUNT }),
});