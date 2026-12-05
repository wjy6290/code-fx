// Sample — Pixelfx ice/frost-breath, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ice/frost-breath.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// cone of icy wind blowing along the caster's facing — frost puffs billow out, swell and sink, wind streaks race
// through, ice crystals tumble and glint, and a white-hot mouth flares at the origin — a seamless 1.2 s loop.
//
// Oblique rebuild: direction-sensitive. The mouth is the *live* caster hand anchor at loop-local time (periodic),
// the gust is authored as 3D world points along the ground `facing` with a spread, sinking cold air (z sags with
// age) and a projected frost line on the floor beneath the cone. Puffs/streaks/snow/crystals are closed-form
// looped particles so the cone re-forms every loop without a seam.

import { normalizeFacing } from "../lib/math.mjs";
import {
  clamp,
  disc,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  lightHalo,
  linePx,
  loopClock,
  makeR,
  mixHex,
  propSite,
  px,
  rand,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ice/frost-breath.js";

export const id = "frost-breath";
export const name = "霜息";
export const referenceEffectId = "pixelfx:ice/frost-breath";
export const duration = 1.2;
export const loop = true;
export const defaultSeed = 11;
export const description = "沿朝向喷出的冰霜吐息：从手部挂点形成一个向前张开的冷雾锥，霜团膨胀下沉、风线穿行、冰晶翻滚闪亮，地面留下一道霜痕，1.2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.16, label: "口部白热喷出" },
  { t: 0.36, label: "霜团向外翻涌" },
  { t: 0.58, label: "风线穿过冷雾" },
  { t: 0.82, label: "冰晶翻滚闪亮" },
  { t: 1.08, label: "霜团下沉消散" },
]);

const DUR = duration;
const SPREAD = 0.21; // upstream `spread`
const REACH = 30; // world units the gust travels in one loop
const SINK = 2.4; // cold air is heavy: it sags as it slows (world z per life)
const SITE_OFFSET = Object.freeze({ x: 20, y: -6 });
const FALLBACK_HAND = (facing) => ({ x: -70 + facing.x * 6, y: 34 + facing.y * 6, z: 16 });

const PALETTE_DEFAULT = ["#151a3d", "#212f6b", "#2c58aa", "#3a8bd8", "#62c8f4", "#a6ecff", "#dcfbff", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[5], "#ffffff", 0.3), puffs: puffsOf(seed), streaks: streaksOf(seed), snow: snowOf(seed), crystals: crystalsOf(seed) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** The live hand anchor at loop-local time t — the mouth of the breath. */
export function handAt(resolveAnchor, t, facing) {
  const tt = loopClock(t, DUR).time;
  const f = normalizeFacing(facing);
  let p = null;
  try {
    p = typeof resolveAnchor === "function" ? resolveAnchor("caster", "hand", tt) : null;
  } catch {
    p = null;
  }
  if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: p.x, y: p.y, z: Number.isFinite(p.z) ? p.z : 16 };
  return FALLBACK_HAND(f);
}

/** A point of the cone at age `age` and angle `th` (world): starts at the mouth, sinks as it slows. */
export function coneAt(hand, facing, age, th, speed) {
  const f = normalizeFacing(facing);
  const dir = { x: f.x * Math.cos(th) - f.y * Math.sin(th), y: f.y * Math.cos(th) + f.x * Math.sin(th) };
  const drag = 1 - Math.exp(-1.4 * age);
  const dist = (speed * drag) / 1.4;
  return { x: hand.x + dir.x * dist, y: hand.y + dir.y * dist, z: hand.z + 1.6 * Math.sin(age * 2) - SINK * (age / DUR) * (age / DUR), dist };
}

const PUFF_COUNT = 22;
function puffsOf(seed) {
  const out = [];
  for (let i = 0; i < PUFF_COUNT; i++) {
    const r = makeR(seed, i, 100);
    const front = i % 3 !== 0;
    out.push({ i, born: r.next(), life: r.range(0.85, 1.15), th: r.range(-SPREAD, SPREAD), speed: r.range(front ? 26 : 22, front ? 34 : 30), size: (front ? 1.5 : 2) + r.range(0, 4.5), front, ph: r.range(0, TAU) });
  }
  return out;
}

const STREAK_COUNT = 26;
function streaksOf(seed) {
  const out = [];
  for (let i = 0; i < STREAK_COUNT; i++) {
    const r = makeR(seed, i, 200);
    out.push({ i, born: r.next(), life: r.range(0.22, 0.36), th: r.range(-SPREAD * 0.9, SPREAD * 0.9), speed: r.range(36, 50), dy: r.range(-2, 2) });
  }
  return out;
}

const SNOW_COUNT = 18;
function snowOf(seed) {
  const out = [];
  for (let i = 0; i < SNOW_COUNT; i++) {
    const r = makeR(seed, i, 300);
    out.push({ i, born: r.next(), life: r.range(0.8, 1.1), th: r.range(-SPREAD * 1.1, SPREAD * 1.1), speed: r.range(18, 28), sway: r.range(0, TAU) });
  }
  return out;
}

const CRYSTAL_COUNT = 9;
function crystalsOf(seed) {
  const out = [];
  for (let i = 0; i < CRYSTAL_COUNT; i++) {
    const r = makeR(seed, i, 400);
    out.push({ i, born: r.next(), life: r.range(0.65, 0.9), th: r.range(-SPREAD, SPREAD), speed: r.range(22, 33), spin: r.range(9, 15) * r.sign(), size: r.range(1.5, 2.6), a: r.range(0, TAU) });
  }
  return out;
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

// ---- drawing -------------------------------------------------------------------------------------

function drawGround(ctx, project, site, phase, table, facing) {
  const C = table.C;
  const f = normalizeFacing(facing);
  // frost line: a projected frost patch under the cone, brightest near the caster
  for (let i = 1; i <= 5; i++) {
    const dist = 3 + i * 5;
    const cx = site.x + f.x * dist;
    const cy = site.y + f.y * dist;
    groundDisc(ctx, project, { x: cx, y: cy }, 2 + i * 0.6, {
      step: 1.5,
      alphaAt: (u) => 0.4 * (1 - u),
      colorAt: () => (i < 3 ? C[6] : C[5]),
    });
    const p = project({ x: cx, y: cy, z: 0.2 });
    if ((i + Math.round(phase * 8)) % 2 === 0) px(ctx, p.x, p.y, "#ffffff", 0.7);
    px(ctx, p.x + 1, p.y, C[5], 0.6);
  }
}

function drawGustBody(ctx, project, site, phase, table, hand, facing) {
  const C = table.C;
  const f = normalizeFacing(facing);
  // a soft dithered cone body: brightest along its heart near the mouth
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const dist = s * REACH;
    const cx = hand.x + f.x * dist;
    const cy = hand.y + f.y * dist;
    const z = hand.z + 1.6 * Math.sin(s * 3) - SINK * s * s;
    const halfW = 1.5 + dist * Math.tan(SPREAD) * 1.08;
    const p = project({ x: cx, y: cy, z });
    for (let dx = -Math.round(halfW); dx <= Math.round(halfW); dx++) {
      const v = dx / halfW;
      const n = Math.sin(s * 17 - phase * TAU * 10 + v * 3 + Math.sin(s * 7)) * 0.5 + Math.sin(s * 9 + v * 5) * 0.5;
      const d = clamp(0.5 + n * 0.6 + (1 - Math.abs(v)) * 0.35 * (1 - s) ** 1.5);
      if (d < 0.08) continue;
      const col = d > 0.72 ? C[7] : d > 0.52 ? C[6] : d > 0.32 ? C[5] : C[4];
      px(ctx, p.x + dx, p.y, col, Math.min(0.6, d * 0.7));
    }
    if (i % 3 === 0) glowPx(ctx, p.x, p.y, 8 + dist * 0.3, C[3], 0.05);
  }
}

function drawPuffs(ctx, project, site, phase, table, hand, facing) {
  const C = table.C;
  for (const puff of table.puffs) {
    const age = loopAge(phase, puff.born, puff.life);
    if (age === null) continue;
    const q = coneAt(hand, facing, age, puff.th, puff.speed);
    const k = age / puff.life;
    const rad = Math.max(0.8, Math.min(9, puff.size * Math.pow(k, 0.75) + 0.6));
    const p = project(q);
    const a = 0.55 * Math.pow(1 - k, 1.2) * Math.min(1, age / 0.08);
    const body = puff.front ? C[5] : C[4];
    disc(ctx, p.x, p.y, rad, body, a * 0.55);
    disc(ctx, p.x + rad * 0.06, p.y + rad * 0.12, rad * 0.68, mixHex(body, C[3], 0.3), a * 0.45);
    if (k < 0.55) disc(ctx, p.x - rad * 0.25, p.y - rad * 0.3, rad * 0.5, puff.front ? C[7] : C[6], a * 0.7 * (1 - k / 0.55));
    glowPx(ctx, p.x, p.y, rad * 1.5, C[4], 0.08 * a);
  }
  // wind streaks: a white head, a pale body, a cool tail
  for (const streak of table.streaks) {
    const age = loopAge(phase, streak.born, streak.life);
    if (age === null) continue;
    const q = coneAt(hand, facing, age, streak.th, streak.speed);
    const p = project({ x: q.x, y: q.y, z: q.z + streak.dy * 0.3 });
    const f = normalizeFacing(facing);
    const L = 2 + streak.speed * age * 0.06;
    const ux = f.x;
    const uy = f.y;
    const k = age / streak.life;
    linePx(ctx, p.x - ux * L, p.y - uy * L, p.x, p.y, k < 0.4 ? C[6] : C[4], 0.9 * (1 - k));
    px(ctx, p.x, p.y, "#ffffff", 1 - k);
    glowPx(ctx, p.x, p.y, 3, C[5], 0.3 * (1 - k));
  }
  // snow carried along, swaying
  for (const snow of table.snow) {
    const age = loopAge(phase, snow.born, snow.life);
    if (age === null) continue;
    const q = coneAt(hand, facing, age, snow.th, snow.speed);
    const sw = Math.sin(age * 9 + snow.sway) * 1.5;
    const p = project({ x: q.x, y: q.y + sw * 0.4, z: q.z + sw * 0.5 });
    px(ctx, p.x, p.y, Math.sin(age * 30 + snow.sway) > 0 ? "#ffffff" : C[6], 0.85);
  }
  // ice crystals tumbling through: a short shard with a white edge, glinting as it turns
  for (const crystal of table.crystals) {
    const age = loopAge(phase, crystal.born, crystal.life);
    if (age === null) continue;
    const q = coneAt(hand, facing, age, crystal.th, crystal.speed);
    const k = age / crystal.life;
    const a = crystal.a + age * crystal.spin;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const p = project(q);
    linePx(ctx, p.x - ca * crystal.size, p.y - sa * crystal.size, p.x + ca * crystal.size, p.y + sa * crystal.size, C[5]);
    px(ctx, p.x + ca * crystal.size, p.y + sa * crystal.size, "#ffffff", 1 - k);
    if (Math.cos(a * 2) > 0.92) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) px(ctx, p.x + dx, p.y + dy, C[6]);
      px(ctx, p.x, p.y, "#ffffff");
      glowPx(ctx, p.x, p.y, 5, C[5], 0.4);
    } else glowPx(ctx, p.x, p.y, 2.5, C[5], 0.18);
  }
}

function drawMouth(ctx, project, site, phase, table, hand, facing) {
  const C = table.C;
  const f = normalizeFacing(facing);
  const p = project(hand);
  const left = project({ x: hand.x + f.x * 1.5, y: hand.y + f.y * 1.5, z: hand.z + 0.5 });
  const fl = 0.85 + 0.15 * Math.sin(phase * TAU * 3);
  // a flickering jet of cold air from the mouth, in the facing direction
  for (let i = 0; i < 3; i++) {
    const L = 5 + 5 * (0.5 + 0.5 * Math.sin(phase * TAU * 2 + i * 2.1));
    linePx(ctx, left.x, left.y + (i - 1) * 1.4, left.x + f.x * L, left.y + (i - 1) * 1.4 + f.y * L, i < 2 ? "#ffffff" : C[6], 0.9);
  }
  disc(ctx, p.x, p.y, 3, C[6], 1);
  disc(ctx, p.x, p.y, 2, "#ffffff", 1);
  glowPx(ctx, p.x, p.y, 10, C[5], 0.6 * fl);
  glowPx(ctx, p.x, p.y, 5, "#ffffff", 0.45 * fl);
}

function drawLight(ctx, project, site, phase, table, hand, facing) {
  const f = normalizeFacing(facing);
  lightHalo(ctx, project, { x: hand.x + f.x * 8, y: hand.y + f.y * 8, z: hand.z }, 14, table.C[4], 0.16);
  lightHalo(ctx, project, { x: hand.x + f.x * 18, y: hand.y + f.y * 18, z: hand.z - 1 }, 12, table.C[5], 0.1);
}

// Opt in to the wrappable loop pose clock (character drawing + hand anchors + effect share t mod duration).
export const scene = Object.freeze({ poseClock: true });

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const site = propSite(options.resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
  const hand = handAt(options.resolveAnchor, clock.time, facing);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("frost-breath-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table, facing)),
    worldItem("frost-breath-gust", { x: hand.x, y: hand.y }, (ctx, project) => {
      drawGustBody(ctx, project, site, phase, table, hand, facing);
      drawPuffs(ctx, project, site, phase, table, hand, facing);
      drawMouth(ctx, project, site, phase, table, hand, facing);
    }),
    worldItem("frost-breath-light", { x: hand.x, y: hand.y }, (ctx, project) => drawLight(ctx, project, site, phase, table, hand, facing)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, spread: SPREAD, reach: REACH, sink: SINK, siteOffset: SITE_OFFSET }),
  handAt,
  coneAt,
  tablesFor,
  particles: Object.freeze({ puffs: PUFF_COUNT, streaks: STREAK_COUNT, snow: SNOW_COUNT, crystals: CRYSTAL_COUNT }),
});