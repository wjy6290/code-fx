// Sample — Pixelfx scifi/tractor-beam, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/scifi/tractor-beam.js` at 5294518c (vendored + PROVENANCE.md). Beats kept:
// a hovering pod projects a cone of light down to the floor; rocks tear loose in puffs of dust and spiral up
// spinning into the lens while rings of light climb the beam — a seamless 3 s loop.
//
// Oblique rebuild: the pod is a floating world item at FIXED height above a world site; the cone is a world-z
// frustum narrowing up to the pod lens; debris rocks are authored as closed-form looped particles that start on
// the projected floor, spiral inward while climbing, shrink into the lens and vanish; dust puffs pop at their
// lift-off points and light rings climb the beam. Integer numbers of climbs/spins per loop keep the 3 s seam exact.

import {
  clamp,
  disc,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  lightHalo,
  loopClock,
  makeR,
  mixHex,
  propSite,
  px,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/scifi/tractor-beam.js";

export const id = "tractor-beam";
export const name = "牵引光束";
export const referenceEffectId = "pixelfx:scifi/tractor-beam";
export const duration = 3.0;
export const loop = true;
export const defaultSeed = 3;
export const description = "悬浮吊舱向下投射的牵引光锥：地面碎石被吸气般掀起、旋转着沿螺旋升入吊舱镜头，掀起处冒起尘团，光圈沿光束向上爬升，3s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.36, label: "光锥落地" },
  { t: 0.9, label: "碎石被掀起" },
  { t: 1.5, label: "碎石螺旋上升" },
  { t: 2.1, label: "光圈沿光束爬升" },
  { t: 2.6, label: "碎石没入吊舱" },
  { t: 2.94, label: "循环接缝" },
]);

const DUR = duration;
const POD_Z = 56;
const BEAM_BOTTOM_R = 16;
const POD_R = 6;
const SITE_OFFSET = Object.freeze({ x: 56, y: 4 });

export function beamSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#04121c", "#0a2838", "#124a5c", "#1e7888", "#32a8b0", "#68d8d8", "#b8f8f0", "#ffffff"];
const STONE_DEFAULT = ["#22222c", "#34343f", "#4a4a56", "#63636f", "#82828e", "#a0a0aa"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, STONE: fitPalette(STONE_DEFAULT, 6), GLOW: mixHex(C[5], "#ffffff", 0.3), rocks: rocksOf(seed), dust: dustOf(seed) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** The beam radius at world height z (wide at the floor, narrowing into the pod lens). */
export function beamRadiusAt(z) {
  const v = clamp(z / POD_Z, 0, 1);
  return BEAM_BOTTOM_R * (1 - v) + POD_R * v;
}

const ROCK_COUNT = 12;
function rocksOf(seed) {
  const out = [];
  for (let i = 0; i < ROCK_COUNT; i++) {
    const r = makeR(seed, i, 200);
    out.push({ i, born: r.next(), life: r.range(1.3, 2.2), a0: r.range(0, TAU), r0: beamRadiusAt(0) * r.range(0.55, 0.95), spin: r.range(3, 5) * r.sign(), size: r.range(1.2, 2.6), rock: r.chance(0.5) });
  }
  return out;
}

/** One rock's world state at a loop age: spirals inward and upward into the lens. */
export function rockAt(rock, age) {
  const k = clamp(age / rock.life, 0, 1);
  const z = k * (POD_Z - 2);
  const a = rock.a0 + rock.spin * k * Math.PI * 2;
  const radius = rock.r0 * (1 - k) + 1;
  return { k, z, x: Math.cos(a) * radius, y: Math.sin(a) * radius, radius, a, alpha: Math.min(1, age * 4) * (1 - Math.pow(k, 6)) };
}

const DUST_COUNT = 18;
function dustOf(seed) {
  const out = [];
  for (let i = 0; i < DUST_COUNT; i++) {
    const r = makeR(seed, i, 300);
    out.push({ i, born: r.next(), life: r.range(0.35, 0.7), a: r.range(0, TAU), r: r.range(2, 14), size: r.range(1.6, 3.2), rise: r.range(1, 4) });
  }
  return out;
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

function drawPod(ctx, project, site, phase, table) {
  const { C, STONE } = table;
  const p = project({ x: site.x, y: site.y, z: POD_Z });
  // the hovering pod: a dark disc with a lit underside lens and small side fins
  for (let dy = -3; dy <= 3; dy++) {
    const half = Math.floor(Math.sqrt(Math.max(0, 9 - dy * dy)));
    for (let dx = -half; dx <= half; dx++) px(ctx, p.x + dx, p.y + dy, dy < 0 ? C[1] : C[2]);
  }
  disc(ctx, p.x, p.y + 3, 3.2, C[5], 0.9);
  disc(ctx, p.x, p.y + 3, 1.8, "#ffffff", 1);
  glowPx(ctx, p.x, p.y + 3, 8, C[5], 0.4);
  for (const side of [-1, 1]) {
    const fin = project({ x: site.x + side * 6, y: site.y, z: POD_Z });
    px(ctx, fin.x, fin.y - 1, STONE[3]);
    px(ctx, fin.x, fin.y, STONE[1]);
  }
  void clamp;
}

function drawBeam(ctx, project, site, phase, table) {
  const { C } = table;
  // the cone of light: z rows, wide at the floor and narrow at the lens, with a soft dithered fill
  const rows = Math.round(POD_Z / 1.2);
  for (let r = 0; r <= rows; r++) {
    const z = (r / rows) * POD_Z;
    const radius = beamRadiusAt(z);
    const p = project({ x: site.x, y: site.y, z });
    const edge = 0.9 + 0.1 * Math.sin(phase * TAU * 3 + z * 0.3);
    for (let i = -Math.ceil(radius); i <= Math.ceil(radius); i++) {
      const q = Math.abs(i) / radius;
      if (q > edge) continue;
      const rim = q > 0.8;
      const shimmer = Math.sin(z * 0.4 - phase * TAU * 4 + i * 0.6);
      if (!rim && shimmer < -0.4) continue;
      px(ctx, p.x + i, p.y, rim ? C[5] : shimmer > 0.3 ? C[4] : C[3], rim ? 0.4 : 0.1);
    }
  }
  // light rings climbing the beam
  for (let i = 0; i < 3; i++) {
    const k = (((phase * 2 + i / 3) % 1) + 1) % 1;
    const z = 2 + k * (POD_Z - 6);
    groundRing(ctx, project, site, { z, radius: beamRadiusAt(z), thickness: 1, color: C[6], alpha: 0.9 * Math.sin(k * Math.PI), segments: 34 });
    groundRing(ctx, project, site, { z: z + 0.8, radius: beamRadiusAt(z + 0.8), thickness: 1, color: C[7], alpha: 0.5 * Math.sin(k * Math.PI), segments: 34 });
  }
  // the bright foot where the beam meets the floor
  groundDisc(ctx, project, site, BEAM_BOTTOM_R, { step: 2, alphaAt: (u) => 0.22 * (1 - u), colorAt: () => C[4] });
  groundRing(ctx, project, site, { radius: BEAM_BOTTOM_R, thickness: 1, color: C[6], alpha: 0.8, segments: 44 });
}

function drawRocks(ctx, project, site, phase, table) {
  const { C, STONE } = table;
  for (const rock of table.rocks) {
    const age = loopAge(phase, rock.born, rock.life);
    if (age === null) continue;
    const st = rockAt(rock, age);
    const p = project({ x: site.x + st.x, y: site.y + st.y, z: st.z });
    const size = Math.max(1, Math.round(rock.size * (1 - st.k * 0.7)));
    if (rock.rock) {
      disc(ctx, p.x, p.y, size, STONE[2], st.alpha);
      px(ctx, p.x - 1, p.y - 1, STONE[4], st.alpha);
      px(ctx, p.x + 1, p.y + 1, STONE[0], st.alpha);
      if (size > 2) px(ctx, p.x + 1, p.y - 1, STONE[3], st.alpha);
    } else {
      px(ctx, p.x, p.y, STONE[3], st.alpha);
      px(ctx, p.x, p.y - 1, C[6], st.alpha * 0.8);
    }
    if (st.k < 0.7) glowPx(ctx, p.x, p.y, 2, C[5], 0.12 * st.alpha);
    // a spin smear on the way up
    if (st.k > 0.15 && st.k < 0.85) {
      const q = project({ x: site.x + Math.cos(st.a - 0.2) * st.radius, y: site.y + Math.sin(st.a - 0.2) * st.radius, z: st.z - 1 });
      px(ctx, q.x, q.y, STONE[2], 0.5 * st.alpha);
    }
  }
  // dust puffs where rocks tear loose
  for (const dust of table.dust) {
    const age = loopAge(phase, dust.born, dust.life);
    if (age === null) continue;
    const k = 1 - age / dust.life;
    const p = project({ x: site.x + Math.cos(dust.a) * dust.r, y: site.y + Math.sin(dust.a) * dust.r, z: 0.4 + age * dust.rise });
    disc(ctx, p.x, p.y, dust.size * (0.7 + age * 1.5), C[2], 0.2 * k);
    px(ctx, p.x, p.y - 1, STONE[4], 0.4 * k);
  }
}

function drawLight(ctx, project, site, phase, table) {
  lightHalo(ctx, project, { x: site.x, y: site.y, z: POD_Z - 4 }, 10, table.GLOW, 0.2);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 20, table.C[4], 0.16);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: POD_Z * 0.5 }, 14, table.C[3], 0.08);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = beamSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("tractor-beam-ground", groundPoint, (ctx, project) => {
      groundDisc(ctx, project, site, BEAM_BOTTOM_R + 2, { step: 3, alphaAt: (u) => 0.2 * (1 - u), colorAt: () => "#0b0a10" });
      drawBeam(ctx, project, site, phase, table);
    }),
    worldItem("tractor-beam-pod", groundPoint, (ctx, project) => drawPod(ctx, project, site, phase, table)),
    worldItem("tractor-beam-debris", groundPoint, (ctx, project) => drawRocks(ctx, project, site, phase, table)),
    worldItem("tractor-beam-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, podZ: POD_Z, beamBottomRadius: BEAM_BOTTOM_R, podRadius: POD_R, siteOffset: SITE_OFFSET }),
  beamSiteOf,
  beamRadiusAt,
  rockAt,
  tablesFor,
  particles: Object.freeze({ rocks: ROCK_COUNT, dust: DUST_COUNT }),
});