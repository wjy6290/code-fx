// Sample — Pixelfx shadow/void-orb, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/shadow/void-orb.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// black orb hanging in the air with a pale rim crawling round it, a dark vortex winding into it, motes and streaks
// being pulled in, and light bending round its edge — a seamless 3.2 s loop.
//
// Oblique rebuild: the orb is a floating world prop at a fixed site (bob in world z), drawn as a screen-facing
// black sphere at the projected centre with a pale rim whose bright point crawls an integer number of turns per
// loop; the vortex is a set of spiral arms authored in world (x, y, z) around the orb, particles spiral inward
// towards it, and a faint lensing arc glows round the edge. Light under it barely reaches the floor.

import {
  clamp,
  disc,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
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
import * as original from "../vendor/pixelfx/src/fx/shadow/void-orb.js";

export const id = "void-orb";
export const name = "虚空之球";
export const referenceEffectId = "pixelfx:shadow/void-orb";
export const duration = 3.2;
export const loop = true;
export const defaultSeed = 5;
export const description = "悬浮的虚空黑球：苍白的边缘光每圈缓慢爬行，暗紫色漩涡沿世界坐标卷向球心，光尘与流线被吸入，边缘有微弱的光线弯折，3.2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.34, label: "黑球成形" },
  { t: 0.9, label: "边缘光爬动" },
  { t: 1.5, label: "漩涡卷向球心" },
  { t: 2.1, label: "光尘被吸入" },
  { t: 2.7, label: "边缘光线弯折" },
  { t: 3.14, label: "循环接缝" },
]);

const DUR = duration;
const ORB_Z = 28;
const ORB_R = 10;
const SITE_OFFSET = Object.freeze({ x: 44, y: -8 });
const RIM_TURNS = 1; // integer rim crawls per loop

export function voidSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#06040c", "#140a20", "#281238", "#40205c", "#603488", "#8858b8", "#b890e0", "#f0e0ff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[6], "#ffffff", 0.3), motes: motesOf(seed), streaks: streaksOf(seed), rimPhase: (seed % 5) * 0.05 };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

export const centreAt = (phase) => ({ x: 0, y: 0, z: ORB_Z + Math.sin(phase * TAU) * 2 });

/** Rim bright point angle at a loop phase (crawls RIM_TURNS times per loop). */
export const rimAngleAt = (phase, table) => phase * TAU * RIM_TURNS + table.rimPhase;

const MOTE_COUNT = 24;
function motesOf(seed) {
  const out = [];
  for (let i = 0; i < MOTE_COUNT; i++) {
    const r = makeR(seed, i, 100);
    out.push({ i, born: r.next(), life: r.range(0.9, 1.5), a: r.range(0, TAU), r0: r.range(14, 26), spin: r.range(1.5, 2.5) * r.sign(), size: r.chance(0.25) ? 2 : 1 });
  }
  return out;
}

/** Pure mote state at a loop age: spirals into the orb and vanishes at its edge. */
export function moteAt(mote, age) {
  const k = clamp(age / mote.life, 0, 1);
  const radius = ORB_R + mote.r0 * (1 - k);
  const a = mote.a + mote.spin * k * Math.PI * 1.5;
  return { k, x: Math.cos(a) * radius, y: Math.sin(a) * radius * 0.5, radius, alpha: Math.min(1, age * 5) * (1 - k) };
}

const STREAK_COUNT = 18;
function streaksOf(seed) {
  const out = [];
  for (let i = 0; i < STREAK_COUNT; i++) {
    const r = makeR(seed, i, 200);
    out.push({ i, born: r.next(), life: r.range(0.5, 0.9), a: r.range(0, TAU), r0: r.range(18, 30) });
  }
  return out;
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

function drawGround(ctx, project, site, phase, table) {
  // a faint dark pool where the orb's gravity dims the floor
  groundDisc(ctx, project, site, 12, { step: 2, alphaAt: (u) => 0.18 * (1 - u), colorAt: () => "#0b0a10" });
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 0.5 }, 10, table.C[4], 0.06);
}

function drawVortex(ctx, project, site, phase, table) {
  const { C } = table;
  const centre = centreAt(phase);
  const c = project({ x: site.x + centre.x, y: site.y + centre.y, z: centre.z });
  // spiral vortex arms winding into the orb (drawn behind the body)
  for (let arm = 0; arm < 5; arm++) {
    const base = (arm / 5) * TAU + phase * TAU;
    for (let s = 0; s < 1; s += 0.035) {
      const a = base + s * 4.5;
      const radius = ORB_R + 14 * (1 - s);
      const p = project({ x: site.x + Math.cos(a) * radius, y: site.y + Math.sin(a) * radius * 0.5, z: centre.z + Math.sin(a) * radius * 0.4 });
      px(ctx, p.x, p.y, s < 0.3 ? C[1] : s < 0.65 ? C[2] : C[3], 0.5 + 0.3 * (1 - s));
    }
  }
  // mote/streak inflow
  for (const mote of table.motes) {
    const age = loopAge(phase, mote.born, mote.life);
    if (age === null) continue;
    const st = moteAt(mote, age);
    const p = project({ x: site.x + st.x, y: site.y + st.y, z: centre.z + st.y * 0.6 + st.x * 0.2 });
    px(ctx, p.x, p.y, st.k > 0.6 ? C[5] : C[3], st.alpha * 0.8);
    if (mote.size > 1) glowPx(ctx, p.x, p.y, 2.5, C[4], 0.2 * st.alpha);
  }
  for (const streak of table.streaks) {
    const age = loopAge(phase, streak.born, streak.life);
    if (age === null) continue;
    const k = clamp(age / streak.life, 0, 1);
    const a = streak.a + phase * TAU;
    const radius = ORB_R + streak.r0 * (1 - k);
    const p = project({ x: site.x + Math.cos(a) * radius, y: site.y + Math.sin(a) * radius * 0.5, z: centre.z + Math.sin(a) * radius * 0.4 });
    const q = project({ x: site.x + Math.cos(a) * (radius - 3), y: site.y + Math.sin(a) * (radius - 3) * 0.5, z: centre.z + Math.sin(a) * (radius - 3) * 0.4 });
    px(ctx, q.x, q.y, C[4], 0.5 * (1 - k));
    px(ctx, p.x, p.y, C[5], 0.7 * (1 - k));
  }
  // the black orb body
  for (let dy = -ORB_R; dy <= ORB_R; dy++) {
    const half = Math.floor(Math.sqrt(Math.max(0, ORB_R * ORB_R - dy * dy)));
    for (let dx = -half; dx <= half; dx++) px(ctx, c.x + dx, c.y + dy, dy < -2 ? C[0] : "#050308", 1);
  }
  // the pale rim: a bright point crawls round the edge and the rim itself is faint
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * TAU;
    px(ctx, c.x + Math.cos(a) * ORB_R, c.y + Math.sin(a) * ORB_R, C[4], 0.5);
  }
  const rimA = rimAngleAt(phase, table);
  for (let s = -0.3; s <= 0.3; s += 0.05) {
    const a = rimA + s;
    px(ctx, c.x + Math.cos(a) * ORB_R, c.y + Math.sin(a) * ORB_R, s === 0 ? "#ffffff" : C[6], 0.9 - Math.abs(s));
  }
  // light bending round the edge: a faint arc outside the silhouette
  for (let i = 0; i < 24; i++) {
    const a = -0.6 + (i / 24) * 1.2;
    const p = project({ x: site.x + Math.cos(a) * (ORB_R + 2), y: site.y + Math.sin(a) * (ORB_R + 2) * 0.5, z: centre.z + Math.sin(a) * (ORB_R + 2) * 0.5 });
    px(ctx, p.x, p.y, C[5], 0.4);
  }
  glowPx(ctx, c.x, c.y, ORB_R * 1.6, C[2], 0.3);
}

function drawLight(ctx, project, site, phase, table) {
  const centre = centreAt(phase);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: centre.z }, 24, table.C[2], 0.16);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: centre.z - ORB_R }, 10, table.C[4], 0.08);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = voidSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("void-orb-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("void-orb-vortex", groundPoint, (ctx, project) => drawVortex(ctx, project, site, phase, table)),
    worldItem("void-orb-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, orbZ: ORB_Z, radius: ORB_R, rimTurns: RIM_TURNS, siteOffset: SITE_OFFSET }),
  voidSiteOf,
  centreAt,
  rimAngleAt,
  moteAt,
  tablesFor,
  particles: Object.freeze({ motes: MOTE_COUNT, streaks: STREAK_COUNT }),
});