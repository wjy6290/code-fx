// Sample — Pixelfx water/water-jet, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/water/water-jet.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// pressurised stream blasts along the hand's axis — a tight glassy rod with surges running down it that swells,
// roughens, bends under its weight and breaks into chunks, spray and mist — a seamless 1 s loop.
//
// Oblique rebuild: this is a direction-sensitive effect. The stream origin is the *live* caster hand anchor,
// queried at the loop-local time every frame (so it visibly follows the hand's breathing but stays exactly
// loop-periodic); the axis is the scene ground `facing`, and the stream is authored as world points along that
// direction: it climbs slightly, then bends down under gravity, thickens and tears into beads and spray. Spray is
// closed-form 3D ballistic; where it lands a wet patch and a ring appear on the projected ground plane.

import { normalizeFacing } from "../lib/math.mjs";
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
  rand,
  rect,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/water/water-jet.js";

export const id = "water-jet";
export const name = "水枪喷射";
export const referenceEffectId = "pixelfx:water/water-jet";
export const duration = 1.0;
export const loop = true;
export const defaultSeed = 3;
export const description = "沿朝向前方的定向水柱：从施法者手部挂点喷出、先上扬再受重力下垂，柱身翻涌加粗、末端断裂成水珠与水雾，落地处留下湿痕与水圈，1s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.14, label: "喷嘴起压喷出" },
  { t: 0.34, label: "水柱中段翻涌" },
  { t: 0.54, label: "柱身下垂加粗" },
  { t: 0.74, label: "末端断裂成珠" },
  { t: 0.92, label: "水雾与地面湿痕" },
]);

const DUR = duration;
const LENGTH = 34; // world units from the hand to the end of the stream
const G = 520;
const SITE_OFFSET = Object.freeze({ x: 20, y: -6 });
const FALLBACK_HAND = (facing) => ({ x: facing.x * 6 - 70, y: facing.y * 6 + 34, z: 16 });
export const SITE_HINT = SITE_OFFSET;

const PALETTE_DEFAULT = ["#061c33", "#0a3358", "#0f5580", "#1878a8", "#2fa3c8", "#62c9e0", "#a8ecf0", "#e8ffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[5], "#ffffff", 0.25), spray: sprayOf(seed), glints: glintsOf(seed) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** The live hand anchor at loop-local time t: the stream origin follows this. */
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

/** Centre line of the stream at parameter s (0 hand .. 1 end): world point + half thickness in world units. */
export function streamAt(hand, facing, s) {
  const f = normalizeFacing(facing);
  const rise = 1.6 * Math.sin(Math.PI * clamp(s, 0, 1) * 0.5);
  const droop = 10.6 * s * s;
  const thickness = 1.3 + 2.7 * Math.pow(clamp(s, 0, 1), 1.1);
  return { x: hand.x + f.x * LENGTH * s, y: hand.y + f.y * LENGTH * s, z: hand.z + rise - droop, thickness, s };
}

const SPRAY_COUNT = 42;
function sprayOf(seed) {
  const out = [];
  for (let i = 0; i < SPRAY_COUNT; i++) {
    const r = makeR(seed, i, 300);
    const f = Math.sqrt(r.next());
    out.push({
      i,
      born: r.next(),
      life: r.range(0.2, 0.42),
      s0: 0.3 + 0.7 * f,
      side: r.sign(),
      vAlong: r.range(8, 24) * (0.55 + 0.45 * f),
      vSide: r.range(2, 10),
      vz: r.range(-6, 6),
      size: r.chance(0.2) ? 2 : 1,
    });
  }
  return out;
}

function glintsOf(seed) {
  return Array.from({ length: 10 }, (_, i) => ({ i, born: rand(seed, i, 40), life: 0.2 + 0.2 * rand(seed, i, 41), s: 0.1 + 0.75 * rand(seed, i, 42), side: rand(seed, i, 43) < 0.5 ? -1 : 1 }));
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

// ---- drawing -------------------------------------------------------------------------------------

function drawGround(ctx, project, site, phase, table, facing) {
  const C = table.C;
  const f = normalizeFacing(facing);
  // wet patches and rings where the spray lands: a few fixed stations along the facing
  for (let i = 1; i <= 4; i++) {
    const dist = 8 + i * 7;
    const cx = site.x + f.x * dist;
    const cy = site.y + f.y * dist;
    groundDisc(ctx, project, { x: cx, y: cy }, 3.2 + i * 0.4, {
      step: 1.5,
      alphaAt: (u) => 0.35 * (1 - u),
      colorAt: () => C[2],
    });
    const p = project({ x: cx, y: cy, z: 0.2 });
    const pulse = 0.5 + 0.5 * Math.sin(phase * TAU * 3 + i * 1.7);
    if (pulse > 0.55) groundRing(ctx, project, { x: cx, y: cy }, { radius: 1.5 + pulse * 2, thickness: 1, color: C[5], alpha: 0.5 * (pulse - 0.55) * 2 });
    px(ctx, p.x + (i % 2 ? 1 : -1), p.y, C[4], 0.5);
  }
}

function drawStream(ctx, project, site, phase, table, hand, facing) {
  const C = table.C;
  const f = normalizeFacing(facing);
  const xScale = 1;
  // the stream, sample by sample: white core banded out to blue edges, with surges and rough tears near the end
  const steps = Math.round(LENGTH / 0.6);
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const q = streamAt(hand, facing, s);
    const p = project(q);
    const rough = clamp((s - 0.55) / 0.45, 0, 1);
    const surge = Math.exp(-Math.pow((((s * LENGTH - phase * 260) % 130) + 130) % 130 - 65, 2) / 90) * 1.4 * (1 - s * 0.5);
    const half = (q.thickness + surge) * (1 + rough * 0.6);
    const skip = rough > 0.05 && Math.sin(s * 55 - phase * TAU * 20 + Math.sin(s * 13)) > 1 - rough * 1.6;
    if (skip && s > 0.6) continue;
    for (let dy = -Math.ceil(half); dy <= Math.ceil(half); dy++) {
      const aq = Math.abs(dy) / half;
      if (aq > 1) continue;
      const streak = Math.sin(s * 90 - phase * TAU * 60 + dy * 1.7);
      let lvl = aq < 0.2 ? 0 : aq < 0.48 ? 1 : aq < 0.78 ? 2 : 3;
      if (streak > 0.35) lvl = Math.max(0, lvl - 1);
      if (dy > 0) lvl = Math.min(3, lvl + 1);
      px(ctx, p.x, p.y + dy, ["#ffffff", C[6], C[5], C[4]][lvl]);
    }
    // the stream is a sideways tube: also thicken it along the screen-x of the facing axis
    if (Math.abs(f.y) > 0.3) {
      const perp = 0.6 * half;
      for (let dx = 1; dx <= Math.ceil(perp); dx += 1) {
        px(ctx, p.x + dx, p.y, C[6], 0.5);
        px(ctx, p.x - dx, p.y, C[6], 0.5);
      }
    }
    void xScale;
  }
  // the nozzle flare: a white burst where it leaves the hand, ringed with light
  const nozzle = project(hand);
  const fl = 0.85 + 0.15 * Math.sin(phase * TAU * 6);
  disc(ctx, nozzle.x, nozzle.y, 4.4 * fl, C[5], 1);
  disc(ctx, nozzle.x, nozzle.y, 3.4 * fl, C[6], 1);
  disc(ctx, nozzle.x, nozzle.y, 2.2 * fl, "#ffffff", 1);
  for (let a = 0; a < TAU; a += 0.35) px(ctx, nozzle.x + Math.cos(a + phase * TAU * 2) * 5.2 * fl, nozzle.y + Math.sin(a + phase * TAU * 2) * 5.2 * fl, C[5], 0.6);
  glowPx(ctx, nozzle.x, nozzle.y, 16, C[5], 0.5 * fl);
  glowPx(ctx, nozzle.x, nozzle.y, 6, "#ffffff", 0.35 * fl);
  // the beads strung out along the torn end, racing on
  for (let k = 0; k < 6; k++) {
    const s = 0.82 + (((k * 0.09 + phase * 1.0) % 0.36) + 0.36) % 0.36;
    const q = streamAt(hand, facing, Math.min(s, 1.15));
    const p = project(q);
    if (s > 1.02) {
      const dropZ = q.z - 4 * (s - 1) - 18 * (s - 1) ** 2;
      const dp = project({ x: q.x, y: q.y, z: dropZ });
      px(ctx, dp.x, dp.y, k % 3 === 0 ? "#ffffff" : C[6]);
      if (k % 3 === 0) glowPx(ctx, dp.x, dp.y, 3, C[5], 0.3);
    } else {
      rect(ctx, p.x - 0.5, p.y - 1, 2, 3, k % 3 === 0 ? C[6] : C[5]);
      px(ctx, p.x, p.y, "#ffffff");
    }
  }
  // spray: drops shed from the stream and torn off its end, arcing down in world z
  for (const spray of table.spray) {
    const age = loopAge(phase, spray.born, spray.life);
    if (age === null) continue;
    const q = streamAt(hand, facing, spray.s0);
    const x = q.x + f.x * spray.vAlong * age + -f.y * spray.side * spray.vSide * age;
    const y = q.y + f.y * spray.vAlong * age + f.x * spray.side * spray.vSide * age;
    const z = q.z + spray.vz * age - 0.5 * G * age * age;
    if (z < 0) continue;
    const p = project({ x, y, z });
    const k = 1 - age / spray.life;
    if (spray.size > 1) {
      px(ctx, p.x, p.y, "#ffffff", k);
      px(ctx, p.x, p.y + 1, C[6], 0.7 * k);
    } else px(ctx, p.x, p.y, k < 0.5 ? "#ffffff" : C[6], 0.85 * k);
  }
  // glints winking along the stream
  for (const glint of table.glints) {
    const age = loopAge(phase, glint.born, glint.life);
    if (age === null) continue;
    const q = streamAt(hand, facing, glint.s);
    const p = project(q);
    const k = Math.sin((Math.PI * age) / glint.life);
    px(ctx, p.x + glint.side, p.y, "#ffffff", 0.9);
    if (k > 0.6) glowPx(ctx, p.x, p.y, 3, C[5], 0.3 * k);
  }
  // mist blooming off the end
  for (const glint of table.glints) {
    const age = loopAge(phase, glint.born + 0.5, 0.4);
    if (age === null) continue;
    const q = streamAt(hand, facing, 0.92);
    const k = age / 0.4;
    const p = project({ x: q.x + f.x * age * 30, y: q.y + f.y * age * 30, z: q.z + age * 6 });
    disc(ctx, p.x, p.y, 2 + k * 4, C[6], 0.12 * (1 - k));
  }
}

function drawLight(ctx, project, site, phase, table, hand, facing) {
  const q = streamAt(hand, facing, 0.55);
  lightHalo(ctx, project, q, 16, table.C[5], 0.18);
  const end = streamAt(hand, facing, 1);
  lightHalo(ctx, project, { x: end.x, y: end.y, z: Math.max(1, end.z - 2) }, 10, table.C[5], 0.12);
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
    groundItem("water-jet-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table, facing)),
    worldItem("water-jet-stream", { x: hand.x, y: hand.y }, (ctx, project) => drawStream(ctx, project, site, phase, table, hand, facing)),
    worldItem("water-jet-light", { x: hand.x, y: hand.y }, (ctx, project) => drawLight(ctx, project, site, phase, table, hand, facing)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, length: LENGTH, gravity: G, siteOffset: SITE_OFFSET }),
  handAt,
  streamAt,
  tablesFor,
  particles: Object.freeze({ spray: SPRAY_COUNT }),
});