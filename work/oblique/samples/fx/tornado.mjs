// Sample — Pixelfx nature/tornado, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/tornado.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// snaking funnel of spinning wind bands under a flared, churning top that flickers with lightning; leaves and
// debris whirl round it front and back; dust boils at its foot — a seamless 2 s loop.
//
// Oblique rebuild: the funnel is a world-z column at a fixed site whose spine snakes in the ground plane and whose
// radius flares at the top; wind bands spiral up it, debris/leaves orbit in world depth (the near half drawn after
// the funnel, the far half before it), dust boils at the foot on the ground plane and a lightning flicker runs
// through the churning top on an integer beat. All motion is an integer-frequency function of the loop phase.

import {
  boltPath,
  clamp,
  disc,
  drawBolt,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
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
import * as original from "../vendor/pixelfx/src/fx/nature/tornado.js";

export const id = "tornado";
export const name = "龙卷风";
export const referenceEffectId = "pixelfx:nature/tornado";
export const duration = 2.0;
export const loop = true;
export const defaultSeed = 6;
export const description = "蛇形龙卷风：贴地窄、顶部外翻翻腾的风柱，风带沿柱身螺旋上升，树叶与碎屑在前后两层绕着柱身飞旋，脚下尘土翻滚，顶部偶有闪电闪烁，2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "脚下尘土翻起" },
  { t: 0.52, label: "风带沿柱旋转" },
  { t: 0.9, label: "树叶前后飞旋" },
  { t: 1.24, label: "顶部翻腾外翻" },
  { t: 1.6, label: "顶部闪电闪烁" },
  { t: 1.94, label: "循环接缝" },
]);

const DUR = duration;
const HEIGHT = 64;
const SITE_OFFSET = Object.freeze({ x: 52, y: 6 });

export function tornadoSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#3a3626", "#565040", "#746c52", "#948a68", "#b4aa84", "#d4cca4", "#ece6c8", "#fffbe8"];
const LEAF_DEFAULT = ["#2a3a14", "#3f5a1e", "#5c7a2e", "#7f9c46", "#a8c060", "#cfe08a"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = {
    seed,
    C,
    LEAF: fitPalette(LEAF_DEFAULT, 6),
    GLOW: mixHex(C[5], "#ffffff", 0.2),
    N: noiseFor(DUR),
    debris: debrisOf(seed),
    dust: dustOf(seed),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Radius of the funnel at normalised height v (0 foot .. 1 top): narrow at the foot, flared at the top. */
export const radiusAt = (v) => 2.5 + 11 * Math.pow(clamp(v, 0, 1), 1.5);

/** Spine offset in the ground plane at normalised height v (integer-frequency snaking). */
export function spineAt(phase, v) {
  return Math.sin(v * 4 + phase * TAU * 2) * 2.4 * v + Math.sin(phase * TAU) * 1.6 * v;
}

/** Lightning flicker of the churning top at a loop phase (two short bursts per loop). */
export function lightningAt(phase) {
  const a = Math.max(0, Math.sin(phase * TAU * 2 - 1.2));
  const b = Math.max(0, Math.sin(phase * TAU * 2 + 0.6));
  return clamp(a * a * 4 + b * b * 4, 0, 1);
}

const DEBRIS_COUNT = 42;
function debrisOf(seed) {
  const out = [];
  for (let i = 0; i < DEBRIS_COUNT; i++) {
    const r = makeR(seed, i, 100);
    out.push({ i, born: r.next(), life: r.range(0.8, 1.6), v0: r.range(0.05, 0.85), rise: r.range(0.08, 0.2), a: r.range(0, TAU), spin: r.range(3, 6) * r.sign(), leaf: r.chance(0.55), size: r.range(1, 2.2) });
  }
  return out;
}

/** One debris item's world state at a loop age: spirals up the funnel in world depth. */
export function debrisAt(item, age, phase) {
  const k = clamp(age / item.life, 0, 1);
  const v = Math.min(1, item.v0 + item.rise * k * 4);
  const angle = item.a + item.spin * k * Math.PI * 2 + phase * TAU;
  const radius = radiusAt(v) + 2 + 4 * Math.sin(k * Math.PI);
  return {
    k,
    v,
    x: spineAt(phase, v) + Math.cos(angle) * radius,
    z: v * HEIGHT + Math.sin(angle) * radius * 0.15,
    depth: Math.sin(angle),
    angle,
    alpha: Math.min(1, age * 4) * (1 - k),
  };
}

const DUST_COUNT = 16;
function dustOf(seed) {
  const out = [];
  for (let i = 0; i < DUST_COUNT; i++) {
    const r = makeR(seed, i, 200);
    out.push({ i, born: r.next(), life: r.range(0.5, 0.9), a: r.range(0, TAU), r: r.range(2, 9), size: r.range(1.4, 2.8) });
  }
  return out;
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

function drawGround(ctx, project, site, phase, table) {
  const C = table.C;
  groundDisc(ctx, project, site, 18, { step: 2, alphaAt: (u) => 0.26 * (1 - u) * (1 - u), colorAt: () => C[2] });
  // boiling dust at the foot
  for (const dust of table.dust) {
    const age = loopAge(phase, dust.born, dust.life);
    if (age === null) continue;
    const k = 1 - age / dust.life;
    const a = dust.a + phase * TAU * 2;
    const p = project({ x: site.x + Math.cos(a) * dust.r, y: site.y + Math.sin(a) * dust.r, z: 0.4 + age * 2.5 });
    disc(ctx, p.x, p.y, dust.size * (0.7 + age), C[4], 0.2 * k);
    px(ctx, p.x, p.y - 1, C[5], 0.3 * k);
  }
}

function drawFunnel(ctx, project, site, phase, table) {
  const { C, N } = table;
  const t = phase * DUR;
  const rows = Math.round(HEIGHT / 0.7);
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const z = v * HEIGHT;
    const spine = spineAt(phase, v);
    const radius = radiusAt(v) * (1 + 0.12 * N(t, 3, table.seed + r * 0.1));
    const spin = phase * TAU * 3 + v * 5.5;
    const p = project({ x: site.x + spine, y: site.y, z });
    for (let i = -Math.ceil(radius * 1.2); i <= Math.ceil(radius * 1.2); i++) {
      const q = i / radius;
      if (Math.abs(q) > 1.15) continue;
      const th = Math.asin(clamp(q, -1, 1));
      const band = 0.5 + 0.5 * Math.sin((th + spin) * 3 + N(t, 2, table.seed + 9) * 0.5);
      const heat = 0.3 + 0.45 * Math.cos(th) + 0.35 * band * band * band - 0.2 * v;
      const edge = Math.abs(q) > 0.9;
      const col = heat > 0.85 ? C[6] : heat > 0.7 ? C[5] : heat > 0.55 ? C[4] : heat > 0.4 ? C[3] : C[2];
      px(ctx, p.x + i, p.y, edge ? C[1] : col, 0.55 + 0.35 * band);
    }
    if (r % 8 === 0) glowPx(ctx, p.x, p.y, radius * 1.6 + 4, C[4], 0.08);
  }
  // the flared churning top: billows around the crown
  const topZ = HEIGHT;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + phase * TAU * 2;
    const radius = radiusAt(1) * (0.8 + 0.4 * N(t, 2, table.seed + i));
    const p = project({ x: site.x + spineAt(phase, 1) + Math.cos(a) * radius, y: site.y + Math.sin(a) * radius * 0.4, z: topZ - 3 + Math.sin(a * 2) * 3 });
    disc(ctx, p.x, p.y, 2 + 2.4 * (0.5 + 0.5 * N(t, 3, table.seed + 20 + i)), C[4], 0.4);
    px(ctx, p.x - 1, p.y - 1, C[6], 0.6);
  }
  // lightning flicker inside the churning top
  const lightning = lightningAt(phase);
  if (lightning > 0.1) {
    const from = { x: site.x + spineAt(phase, 0.9), y: site.y, z: HEIGHT * 0.9 };
    const to = { x: site.x + spineAt(phase, 1) + 6, y: site.y + 3, z: HEIGHT + 2 };
    drawBolt(ctx, boltPath(project, from, to, table.seed, Math.round(phase * 8), { amp: 2, segments: 4, t: phase * DUR }), [C[7], C[6], C[5], C[4]], { glow: 0.3 * lightning, alpha: lightning });
  }
}

function drawDebris(ctx, project, site, phase, table, front) {
  for (const item of table.debris) {
    const age = loopAge(phase, item.born, item.life);
    if (age === null) continue;
    const st = debrisAt(item, age, phase);
    if (st.depth >= 0 !== front) continue;
    const p = project({ x: site.x + st.x, y: site.y, z: st.z });
    const ang = st.angle + age * item.spin;
    if (item.leaf) {
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      px(ctx, p.x, p.y, table.LEAF[3], st.alpha);
      px(ctx, p.x + ca * 1.4, p.y + sa * 1.4, table.LEAF[4], st.alpha * 0.9);
      px(ctx, p.x - ca * 1.4, p.y - sa * 1.4, table.LEAF[2], st.alpha * 0.8);
    } else {
      disc(ctx, p.x, p.y, item.size * 0.8, table.C[2], st.alpha);
      px(ctx, p.x, p.y - 1, table.C[5], st.alpha * 0.8);
    }
  }
}

function drawLight(ctx, project, site, phase, table) {
  const lightning = lightningAt(phase);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: HEIGHT * 0.9 }, 22, table.GLOW, 0.1 + 0.25 * lightning);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 2 }, 20, table.C[3], 0.1);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = tornadoSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("tornado-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("tornado-back", groundPoint, (ctx, project) => drawDebris(ctx, project, site, phase, table, false)),
    worldItem("tornado-funnel", groundPoint, (ctx, project) => drawFunnel(ctx, project, site, phase, table)),
    worldItem("tornado-front", groundPoint, (ctx, project) => drawDebris(ctx, project, site, phase, table, true)),
    worldItem("tornado-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, height: HEIGHT, siteOffset: SITE_OFFSET }),
  tornadoSiteOf,
  radiusAt,
  spineAt,
  lightningAt,
  debrisAt,
  tablesFor,
  particles: Object.freeze({ debris: DEBRIS_COUNT, dust: DUST_COUNT }),
});