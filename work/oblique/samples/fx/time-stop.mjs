// Sample — Pixelfx arcane/time-stop, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/arcane/time-stop.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// clock face springs open, ticks slower and slower, freezes drained of colour, cracks, then shatters into falling
// shards — one-shot, 3.6 s.
//
// Oblique rebuild: the clock is a large screen-facing billboard at world height above a fixed site (a wall-plane
// sigil behind/around the caster), its hands driven by an explicitly slowing angular speed so the tick rate is a
// pure function of t; after the freeze the dial drains to a colourless grey, cracks and finally breaks into world-
// space shards that fall in world z and land beside the caster before the one-shot tail clears.

import {
  clamp,
  disc,
  ellipseRing,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  lightHalo,
  linePx,
  mixHex,
  onceClock,
  polyFillPx,
  propSite,
  px,
  rand,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/arcane/time-stop.js";

export const id = "time-stop";
export const name = "时间静止";
export const referenceEffectId = "pixelfx:arcane/time-stop";
export const duration = 3.6;
export const loop = false;
export const defaultSeed = 3;
export const description = "竖起的巨大钟面：表盘弹开、指针越走越慢直至时间冻结并褪成灰白，钟面裂开、随后碎成下坠的碎片，一次性 3.6s。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "钟面弹开" },
  { t: 0.6, label: "指针快速转动" },
  { t: 1.4, label: "转速下降" },
  { t: 1.9, label: "时间冻结褪色" },
  { t: 2.5, label: "钟面裂开" },
  { t: 3.0, label: "碎片下坠" },
]);

const DUR = duration;
const CLOCK_Z = 26; // centre height of the dial (above the caster's floor mark)
const DIAL_R = 15;
const FREEZE = 1.9;
const CRACK = 2.5;
const SHATTER = 2.7;
const SITE_OFFSET = Object.freeze({ x: 24, y: 2 });

export function clockSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#14082a", "#2a1050", "#4a1e88", "#7433c0", "#a05ff0", "#c88cff", "#e8c8ff", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[5], "#ffffff", 0.3), shards: shardsOf(seed) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Dial scale while it springs open. */
export const dialScaleAt = (t) => (t < 0.35 ? 0.55 + 0.45 * Math.sin((Math.PI / 2) * clamp(t / 0.35)) : 1);

/** Angular speed of the big hand: fast, decaying exponentially, then exactly zero after FREEZE. */
export function handSpeedAt(t) {
  if (t < 0.35 || t >= FREEZE) return 0;
  return 6.5 * Math.exp(-1.6 * (t - 0.35));
}

/** Accumulated big-hand angle (radians) by time t; constant after the freeze. */
export function handAngleAt(t) {
  if (t <= 0.35) return 0;
  const tau = Math.min(t, FREEZE) - 0.35;
  return (6.5 / 1.6) * (1 - Math.exp(-1.6 * tau));
}

/** True once the dial is frozen (and drained of colour). */
export const frozenAt = (t) => t >= FREEZE;

const SHARD_COUNT = 34;
function shardsOf(seed) {
  const out = [];
  for (let i = 0; i < SHARD_COUNT; i++) {
    const a = rand(seed, i, 1) * TAU;
    const r = rand(seed, i, 2) * DIAL_R;
    out.push({
      i,
      born: SHATTER + rand(seed, i, 3) * 0.25,
      x: Math.cos(a) * r,
      y: Math.sin(a) * r,
      vx: Math.cos(a) * (6 + rand(seed, i, 4) * 10),
      vy: Math.sin(a) * (4 + rand(seed, i, 5) * 8),
      vz: rand(seed, i, 6) * 6,
      size: 1 + Math.round(rand(seed, i, 7) * 2),
      life: 0.7 + rand(seed, i, 8) * 0.4,
      spin: rand(seed, i, 9) * TAU,
    });
  }
  return out;
}

/** Shell state of a shard at time t (world z falls under gravity after the burst). */
export function shardAt(shard, t) {
  const age = t - shard.born;
  if (age < 0 || age >= shard.life) return null;
  const z = CLOCK_Z + shard.vy * age - 0.5 * 60 * age * age;
  return { age, z: Math.max(0.4, z), x: shard.x + shard.vx * age, y: shard.y * 0.2 + shard.vy * 0.02 * age, alpha: 1 - age / shard.life };
}

function drawDial(ctx, project, site, t, table) {
  const { C } = table;
  const c = project({ x: site.x, y: site.y, z: CLOCK_Z });
  const scale = dialScaleAt(t);
  const frozen = frozenAt(t);
  const crack = t >= CRACK;
  const shattered = t >= SHATTER;
  if (shattered) return;
  const R = DIAL_R * scale;
  // dial face: dark disc with a lit rim, drained to grey once frozen
  for (let dy = -Math.ceil(R); dy <= Math.ceil(R); dy++) {
    const half = Math.floor(Math.sqrt(Math.max(0, R * R - dy * dy)));
    for (let dx = -half; dx <= half; dx++) {
      const d = Math.hypot(dx, dy) / R;
      const face = d > 0.92 ? C[5] : d > 0.7 ? C[1] : C[0];
      px(ctx, c.x + dx, c.y + dy, frozen ? mixHex(face, "#9a9aa6", 0.65) : face, d > 0.92 ? 1 : 0.92);
    }
  }
  ellipseRing(ctx, c.x, c.y, R, R, frozen ? "#b8b8c2" : C[6], 1);
  // ticks: 12 around the dial
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU - Math.PI / 2;
    const r0 = R * 0.82;
    const r1 = R * 0.94;
    linePx(ctx, c.x + Math.cos(a) * r0, c.y + Math.sin(a) * r0, c.x + Math.cos(a) * r1, c.y + Math.sin(a) * r1, frozen ? "#c8c8d2" : C[6], 0.9);
  }
  // hands: the big hand slows exponentially and stops at the freeze; the small hand turns 1/12 as fast
  const bigA = handAngleAt(t) - Math.PI / 2;
  const smallA = handAngleAt(t) / 12 - Math.PI / 2;
  const handColor = frozen ? "#e8e8f0" : C[7];
  linePx(ctx, c.x, c.y, c.x + Math.cos(bigA) * R * 0.66, c.y + Math.sin(bigA) * R * 0.66, handColor, 1);
  linePx(ctx, c.x, c.y, c.x + Math.cos(smallA) * R * 0.45, c.y + Math.sin(smallA) * R * 0.45, handColor, 0.9);
  disc(ctx, c.x, c.y, 2, handColor, 1);
  // cracks across the face before the shatter
  if (crack) {
    const k = clamp((t - CRACK) / (SHATTER - CRACK));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.4;
      const steps = 4 + Math.round(3 * k);
      let x = c.x;
      let y = c.y;
      for (let s = 0; s < steps; s++) {
        const nx = c.x + Math.cos(a + (rand(table.seed, i, s) - 0.5)) * R * ((s + 1) / steps);
        const ny = c.y + Math.sin(a + (rand(table.seed, i, s + 9) - 0.5)) * R * ((s + 1) / steps);
        linePx(ctx, x, y, nx, ny, "#0d0a12", 1);
        x = nx;
        y = ny;
      }
    }
  }
  glowPx(ctx, c.x, c.y, R * 1.2, frozen ? "#9a9aa6" : C[4], frozen ? 0.12 : 0.24);
}

function drawShards(ctx, project, site, t, table) {
  const { C } = table;
  if (t < SHATTER) return;
  for (const shard of table.shards) {
    const st = shardAt(shard, t);
    if (!st) continue;
    const p = project({ x: site.x + st.x, y: site.y + st.y, z: st.z });
    const size = shard.size;
    polyFillPx(
      ctx,
      [
        [p.x - size, p.y - size],
        [p.x + size, p.y - Math.round(size * 0.6)],
        [p.x + Math.round(size * 0.5), p.y + size],
      ],
      mixHex(C[5], "#ffffff", 0.3),
      st.alpha,
    );
    px(ctx, p.x, p.y, "#ffffff", st.alpha);
  }
  // the burst flash
  const k = clamp((t - SHATTER) / 0.2);
  if (k < 1) {
    const c = project({ x: site.x, y: site.y, z: CLOCK_Z });
    disc(ctx, c.x, c.y, 6 + 12 * k, "#ffffff", 0.6 * (1 - k));
  }
}

function drawGround(ctx, project, site, t, table) {
  const C = table.C;
  const frozen = frozenAt(t);
  groundDisc(ctx, project, site, 12, { step: 2, alphaAt: (u) => (frozen ? 0.1 : 0.18) * (1 - u), colorAt: () => C[3] });
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 12, frozen ? "#9a9aa6" : C[4], frozen ? 0.06 : 0.14);
}

function drawLight(ctx, project, site, t, table) {
  const frozen = frozenAt(t);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: CLOCK_Z }, 26, frozen ? "#b8b8c2" : table.GLOW, frozen ? 0.1 : 0.22 * dialScaleAt(t));
}

export function frameAt(t, options = {}) {
  const clock = onceClock(t, DUR);
  if (!clock) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = clockSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const time = clock.time;
  return [
    groundItem("time-stop-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, time, table)),
    worldItem("time-stop-dial", groundPoint, (ctx, project) => drawDial(ctx, project, site, time, table)),
    worldItem("time-stop-shards", groundPoint, (ctx, project) => drawShards(ctx, project, site, time, table)),
    worldItem("time-stop-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, time, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: false, clockZ: CLOCK_Z, dialRadius: DIAL_R, freeze: FREEZE, crack: CRACK, shatter: SHATTER, siteOffset: SITE_OFFSET }),
  clockSiteOf,
  dialScaleAt,
  handSpeedAt,
  handAngleAt,
  frozenAt,
  shardAt,
  tablesFor,
  particles: Object.freeze({ shards: SHARD_COUNT }),
});