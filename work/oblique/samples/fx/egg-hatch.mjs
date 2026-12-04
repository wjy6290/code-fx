// Sample — Pixelfx spawn/egg-hatch, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/spawn/egg-hatch.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// speckled egg rocks three times, each rock cracking it further with warm light leaking out, then pops — light
// pours out of the opening and lit shell halves tumble away — one-shot, 3.1 s.
//
// Oblique rebuild: the egg is a fixed world prop standing on the projected floor (a screen-facing egg body at world
// height with a ground shadow beneath it); the three rocks are an explicit beat table (tilt sign flips per rock),
// the cracks grow with each beat and glow warmer, and the pop releases a light burst, two tumbling shell halves and
// shell chips that fall in world z and settle beside the egg before the tail clears.

import {
  clamp,
  disc,
  ellipseFill,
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
  rand,
  sanitizeSeed,
  smooth,
  tabulate,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/spawn/egg-hatch.js";

export const id = "egg-hatch";
export const name = "破壳";
export const referenceEffectId = "pixelfx:spawn/egg-hatch";
export const duration = 3.1;
export const loop = false;
export const defaultSeed = 6;
export const description = "地面上的斑点蛋：左右摇晃三次，每次摇动都裂得更深并漏出暖光，随后破壳——光从裂口涌出、两瓣亮壳翻滚着落地，一次性 3.1s。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "蛋静止待孵" },
  { t: 0.62, label: "第一次摇晃裂开" },
  { t: 1.32, label: "第二次摇晃漏光" },
  { t: 1.92, label: "第三次摇晃" },
  { t: 2.14, label: "破壳光涌出" },
  { t: 2.7, label: "壳瓣翻滚落地" },
]);

const DUR = duration;
const EGG_RX = 7;
const EGG_RY = 9;
const EGG_BOTTOM = 1.2;
const ROCKS = [0.6, 1.28, 1.88]; // the three rock beats
const POP = 2.12;
const SITE_OFFSET = Object.freeze({ x: 22, y: 4 });

export function eggSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#2e201e", "#5e4436", "#8e6e58", "#b8957a", "#d8b896", "#f0dcc0"];
const SHELL_DEFAULT = ["#3a2a24", "#5c4436", "#8a6a52", "#b8937a", "#e0c8a8", "#fff0d8"];
const WARM_DEFAULT = ["#5a2410", "#a84a18", "#e8802a", "#ffb44a", "#ffe08a", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 6);
  tables = {
    seed,
    C,
    SHELL: fitPalette(SHELL_DEFAULT, 6),
    WARM: fitPalette(WARM_DEFAULT, 6),
    GLOW: mixHex(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette[4] : SHELL_DEFAULT[4], "#ffffff", 0.3),
    chips: tabulate(seed, 26, 200, (r) => ({ born: POP + r.range(0, 0.06), a: r.range(0, TAU), vx: r.range(2, 14) * (r.chance(0.5) ? 1 : -1), vy: r.range(-4, 4), vz: r.range(10, 40), life: r.range(0.6, 1.1), size: r.chance(0.3) ? 2 : 1 })),
    halves: tabulate(seed, 2, 300, (r, i) => ({ i, side: i === 0 ? -1 : 1, vx: (i === 0 ? -1 : 1) * (5 + r.range(0, 4)), vz: 16 + r.range(0, 10), spin: (i === 0 ? -1 : 1) * r.range(1.5, 3), life: r.range(1.2, 1.6) })),
    speckles: Array.from({ length: 9 }, (_, i) => ({ a: rand(seed, i, 5) * TAU, r: rand(seed, i, 6), s: 1 + Math.round(rand(seed, i, 7)) })),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Rock tilt of the egg at one-shot time t (three beats, alternating sign, decaying). */
export function rockAt(t) {
  let tilt = 0;
  for (let i = 0; i < ROCKS.length; i++) {
    const dt = t - ROCKS[i];
    if (dt < 0) continue;
    const local = clamp(dt / 0.18);
    if (local < 1) tilt += (i % 2 ? 1 : -1) * 0.16 * Math.sin(local * Math.PI);
  }
  return { tilt, beatsPassed: ROCKS.filter((r) => t >= r).length };
}

/** Crack count so far (grows with each rock; the final pop splits the shell). */
export const cracksAt = (t) => clamp(ROCKS.filter((r) => t >= r).length, 0, 3);

export const poppedAt = (t) => t >= POP;

/** Shell half state at time t: tumbles outward and falls to the floor. */
export function halfAt(half, t) {
  const age = t - POP;
  if (age < 0 || age >= half.life) return null;
  const x = half.side * (EGG_RX + 4) * smooth(0, 0.35, age) + half.vx * age * 0.5;
  const z = Math.max(0.6, EGG_BOTTOM + EGG_RY * 0.4 + half.vz * age - 0.5 * 230 * age * age);
  return { age, x, z, alpha: Math.min(1, (half.life - age) / 0.3) };
}

function drawShadow(ctx, project, site, t) {
  groundDisc(ctx, project, site, EGG_RX + 2, { step: 1.5, alphaAt: (u) => 0.4 * (1 - u) * (1 - u), colorAt: () => "#120d0a" });
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 10, "#5a2410", 0.12);
}

function drawEgg(ctx, project, site, t, table) {
  if (poppedAt(t)) {
    // the empty lower shell still sits on the ground after the pop, fading near the end
    const fade = 1 - smooth(DUR - 0.5, DUR - 0.1, t);
    const base = project({ x: site.x, y: site.y, z: EGG_BOTTOM });
    ellipseFill(ctx, base.x, base.y, EGG_RX - 1, EGG_RY * 0.45, table.SHELL[2], 0.9 * fade);
    ellipseFill(ctx, base.x, base.y - 1, EGG_RX - 3, EGG_RY * 0.3, table.SHELL[0], 0.8 * fade);
    return;
  }
  const rock = rockAt(t);
  const crack = cracksAt(t);
  const c = project({ x: site.x, y: site.y, z: EGG_BOTTOM + EGG_RY });
  const tilt = rock.tilt;
  // the egg body: a speckled oval, lit upper-left, warm light leaking through the cracks
  for (let dy = -EGG_RY; dy <= EGG_RY; dy++) {
    const half = Math.floor(EGG_RX * Math.sqrt(Math.max(0, 1 - (dy / EGG_RY) ** 2)));
    for (let dx = -half; dx <= half; dx++) {
      const q = Math.hypot(dx / EGG_RX, dy / EGG_RY);
      const lit = (-dx - dy) / Math.sqrt(2) / Math.max(0.6, Math.hypot(dx, dy));
      let col = q > 0.88 ? table.SHELL[0] : lit > 0.3 ? table.SHELL[4] : lit > -0.1 ? table.SHELL[3] : table.SHELL[2];
      px(ctx, c.x + dx + Math.round(tilt * (dy / EGG_RY)), c.y + dy, col);
    }
  }
  // speckles
  for (const sp of table.speckles) {
    const sx = Math.cos(sp.a) * EGG_RX * 0.6 * sp.r;
    const sy = Math.sin(sp.a) * EGG_RY * 0.7 * sp.r;
    px(ctx, c.x + Math.round(sx + tilt * 2), c.y + Math.round(sy), table.SHELL[1], 0.8);
  }
  // cracks: more with each beat, glowing warmer from inside
  for (let i = 0; i < crack; i++) {
    const a = -0.6 + i * 0.55;
    let x = c.x + Math.cos(a) * EGG_RX * 0.2;
    let y = c.y + Math.sin(a) * EGG_RY * 0.2;
    for (let s = 1; s <= 4; s++) {
      const nx = c.x + Math.cos(a + (rand(table.seed, i, s) - 0.5) * 0.6) * EGG_RX * (0.2 + s * 0.18);
      const ny = c.y + Math.sin(a + (rand(table.seed, i, s + 5) - 0.5) * 0.6) * EGG_RY * (0.2 + s * 0.18);
      px(ctx, x, y, table.SHELL[0]);
      px(ctx, Math.round((x + nx) / 2), Math.round((y + ny) / 2), table.WARM[2], 0.8);
      x = nx;
      y = ny;
    }
  }
  // warm light leaking out of the cracks (grows with each beat)
  if (crack > 0) glowPx(ctx, c.x, c.y, 4 + crack * 2, table.WARM[3], 0.18 + 0.12 * crack);
}

function drawBurst(ctx, project, site, t, table) {
  if (!poppedAt(t)) return;
  const age = t - POP;
  // the light pouring out of the opening
  const k = clamp(age / 0.35);
  if (k < 1) {
    const c = project({ x: site.x, y: site.y, z: EGG_BOTTOM + EGG_RY });
    disc(ctx, c.x, c.y, 4 + 12 * k, "#ffffff", 0.7 * (1 - k));
    disc(ctx, c.x, c.y, 2 + 6 * k, table.WARM[4], 0.8 * (1 - k));
    lightHalo(ctx, project, { x: site.x, y: site.y, z: EGG_BOTTOM + EGG_RY }, 18, table.WARM[4], 0.5 * (1 - k));
  }
  // the two shell halves tumbling away
  for (const half of table.halves) {
    const st = halfAt(half, t);
    if (!st) continue;
    const p = project({ x: site.x + st.x, y: site.y, z: st.z });
    const ang = half.spin * st.age;
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const pts = [
      [-4, 0],
      [0, -5],
      [4, 0],
      [2, 4],
      [-2, 4],
    ].map(([x, y]) => [p.x + Math.round(x * cos - y * sin), p.y + Math.round(x * sin + y * cos)]);
    polyFillPx(ctx, pts, table.SHELL[3], st.alpha);
    px(ctx, pts[1][0], pts[1][1], table.SHELL[5], st.alpha);
    px(ctx, pts[2][0], pts[2][1], table.SHELL[1], st.alpha);
  }
  // shell chips
  for (const chip of table.chips) {
    const ageC = t - chip.born;
    if (ageC < 0 || ageC >= chip.life) continue;
    const z = Math.max(0.4, EGG_BOTTOM + 4 + chip.vz * ageC - 0.5 * 220 * ageC * ageC);
    const p = project({ x: site.x + chip.vx * ageC, y: site.y + chip.vy * ageC, z });
    const alpha = 1 - ageC / chip.life;
    if (chip.size > 1) {
      px(ctx, p.x, p.y, table.SHELL[4], alpha);
      px(ctx, p.x + 1, p.y, table.SHELL[2], alpha);
    } else px(ctx, p.x, p.y, table.SHELL[3], alpha);
  }
  // warm light on the ground under the burst
  const gk = 1 - smooth(POP, POP + 0.9, t);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 14, table.WARM[3], 0.2 * gk);
}

export function frameAt(t, options = {}) {
  const clock = onceClock(t, DUR);
  if (!clock) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = eggSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const time = clock.time;
  return [
    groundItem("egg-hatch-ground", groundPoint, (ctx, project) => drawShadow(ctx, project, site, time)),
    worldItem("egg-hatch-egg", groundPoint, (ctx, project) => drawEgg(ctx, project, site, time, table)),
    worldItem("egg-hatch-burst", groundPoint, (ctx, project) => drawBurst(ctx, project, site, time, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: false, eggRx: EGG_RX, eggRy: EGG_RY, rocks: ROCKS, pop: POP, siteOffset: SITE_OFFSET }),
  eggSiteOf,
  rockAt,
  cracksAt,
  poppedAt,
  halfAt,
  tablesFor,
});