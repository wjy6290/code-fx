// Sample — Pixelfx scifi/jetpack, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/scifi/jetpack.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: twin
// thrusters fire straight down — white-hot cores with shock diamonds inside ragged flames, puffs that cool into
// smoke billowing below, all lit by the fire — a seamless 2 s loop.
//
// Oblique rebuild: direction-sensitive and actor-relative. The thruster mouths are placed from the *live* caster
// feet anchor at loop-local time (periodic) and the scene facing: they sit just behind the pawn (so the whole
// effect is drawn behind the actor with `relativeOrder -1`), and the jets are authored in world z from the mouths
// down to the floor, with shock diamonds, ragged flame rows, cooling smoke puffs and the warm light they cast on
// the ground.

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
  noiseFor,
  propSite,
  px,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/scifi/jetpack.js";

export const id = "jetpack";
export const name = "喷气背包";
export const referenceEffectId = "pixelfx:scifi/jetpack";
export const duration = 2.0;
export const loop = true;
export const defaultSeed = 8;
export const description = "施法者背后的双喷口向下喷射：白热核心与激波菱形嵌在蓬乱火舌中，喷出的火团在下方向下冷却成烟，火光映在地面上，2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "双喷口点火" },
  { t: 0.6, label: "激波菱形下压" },
  { t: 1.0, label: "火舌蓬乱摆动" },
  { t: 1.4, label: "烟团下翻" },
  { t: 1.8, label: "尾焰收紧" },
  { t: 1.96, label: "循环接缝" },
]);

const DUR = duration;
const MOUTH_Z = 14; // thruster mouths above the feet
const SIDE = 4.4; // left/right offset from the body centre
const BACK = 2.6; // behind the body
const SITE_OFFSET = Object.freeze({ x: 20, y: -6 });

export function jetpackSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = {
    seed,
    C,
    N: noiseFor(DUR),
    GLOW: mixHex(C[4], "#ffffff", 0.3),
    SMOKE: [mixHex("#3a3340", C[2], 0.2), mixHex("#5b5566", C[3], 0.2)],
    puffs: puffsOf(seed),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Live feet anchor at loop-local time (periodic), used to place the thruster mouths. */
export function feetAt(resolveAnchor, t, facing) {
  const tt = loopClock(t, DUR).time;
  const f = normalizeFacing(facing);
  let p = null;
  try {
    p = typeof resolveAnchor === "function" ? resolveAnchor("caster", "feet", tt) : null;
  } catch {
    p = null;
  }
  if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: p.x, y: p.y, z: Number.isFinite(p.z) ? p.z : 0 };
  return { x: -70 + f.x * 0, y: 34 + f.y * 0, z: 0 };
}

/** Mouth position of thruster side (±1) for a feet anchor and facing. */
export function mouthAt(feet, facing, side) {
  const f = normalizeFacing(facing);
  const right = { x: -f.y, y: f.x };
  return {
    x: feet.x - f.x * BACK + right.x * SIDE * side,
    y: feet.y - f.y * BACK + right.y * SIDE * side,
    z: feet.z + MOUTH_Z,
  };
}

const PUFF_COUNT = 26;
function puffsOf(seed) {
  const out = [];
  for (let i = 0; i < PUFF_COUNT; i++) {
    const r = makeR(seed, i, 200);
    out.push({ i, side: i % 2 ? 1 : -1, born: r.next(), life: r.range(0.55, 0.95), drift: r.range(-2, 2), size: r.range(1.6, 3.2), a: r.range(0, TAU) });
  }
  return out;
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

/** Draw one downward thruster jet from its mouth to the floor (world z rows). */
function drawJet(ctx, project, mouth, phase, table, seedSalt) {
  const { C, N } = table;
  const t = phase * DUR;
  const rows = Math.round(MOUTH_Z / 0.55);
  for (let r = 0; r <= rows; r++) {
    const z = MOUTH_Z - (r / rows) * MOUTH_Z;
    const v = r / rows;
    const flick = N(t, 9, seedSalt + 1) * 0.5 + N(t, 17, seedSalt + 2) * 0.3;
    const width = (1.6 + 4.6 * Math.pow(v, 1.1)) * (0.85 + 0.15 * flick);
    const sway = N(t, 5, seedSalt + 3) * 1.4 * v;
    const p = project({ x: mouth.x + sway, y: mouth.y, z });
    for (let i = -Math.ceil(width); i <= Math.ceil(width); i++) {
      const q = Math.abs(i) / width;
      if (q > 1) continue;
      const ragged = Math.sin(i * 2.3 + z * 1.7 + t * 12 + seedSalt) * 0.2;
      if (q > 0.75 + ragged) continue;
      const col = q < 0.22 ? C[7] : q < 0.45 ? C[6] : q < 0.7 ? C[5] : q < 0.86 ? C[4] : C[3];
      px(ctx, p.x + i, p.y, col, q > 0.8 ? 0.75 : 1);
    }
    // shock diamonds: bright white lozenges down the core
    if (r > 1 && r % 4 === 0 && v < 0.8) {
      const k = 1 - Math.abs(((r % 8) / 4) - 1);
      px(ctx, p.x, p.y, "#ffffff", 0.6 + 0.4 * k);
      if (width > 2) {
        px(ctx, p.x - 1, p.y, C[7], 0.8);
        px(ctx, p.x + 1, p.y, C[7], 0.8);
      }
    }
    if (r % 3 === 0) glowPx(ctx, p.x, p.y, 3.5, C[4], 0.1);
  }
  // the mouth flare
  const p = project(mouth);
  disc(ctx, p.x, p.y, 2.4, C[6], 1);
  disc(ctx, p.x, p.y, 1.4, "#ffffff", 1);
  glowPx(ctx, p.x, p.y, 7, C[5], 0.45);
}

function drawSmoke(ctx, project, feet, facing, phase, table) {
  const { SMOKE } = table;
  for (const puff of table.puffs) {
    const age = loopAge(phase, puff.born, puff.life);
    if (age === null) continue;
    const mouth = mouthAt(feet, facing, puff.side);
    const k = 1 - age / puff.life;
    const z = Math.max(0.4, MOUTH_Z * 0.35 - age * 6);
    const spread = age * puff.drift * 3;
    const p = project({ x: mouth.x + spread + Math.sin(age * 4 + puff.a) * 1.4, y: mouth.y + age * 1.5, z });
    disc(ctx, p.x, p.y, puff.size * (0.6 + age * 1.2), SMOKE[0], 0.3 * k);
    disc(ctx, p.x - puff.size * 0.2, p.y - puff.size * 0.3, puff.size * 0.55, SMOKE[1], 0.22 * k);
  }
}

function drawGround(ctx, project, feet, phase, table) {
  const C = table.C;
  // warm light cast by the jets on the floor under the caster
  groundDisc(ctx, project, { x: feet.x, y: feet.y }, 12, {
    step: 2,
    alphaAt: (u) => 0.16 * (1 - u) * (1 - u),
    colorAt: () => table.GLOW,
  });
  lightHalo(ctx, project, { x: feet.x, y: feet.y, z: 1 }, 14, C[4], 0.14);
  groundRing(ctx, project, { x: feet.x, y: feet.y }, { radius: 5, thickness: 1, color: C[3], alpha: 0.4 });
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const feet = feetAt(options.resolveAnchor, clock.time, facing);
  // the jets attach to the actor's body behind it: a relative item pinned to the caster's depth slot
  const api = {
    seed,
    table,
    facing,
    feet,
    phase: clock.phase,
  };
  const jetWorld = (ctx, project) => {
    drawJet(ctx, project, mouthAt(feet, facing, -1), api.phase, table, 11);
    drawJet(ctx, project, mouthAt(feet, facing, 1), api.phase, table, 23);
  };
  return [
    groundItem("jetpack-ground", { x: feet.x, y: feet.y }, (ctx, project) => drawGround(ctx, project, feet, api.phase, table)),
    {
      id: "jetpack-jets",
      layer: "world",
      actor: "caster",
      relativeOrder: -1,
      draw: jetWorld,
    },
    {
      id: "jetpack-smoke",
      layer: "world",
      actor: "caster",
      relativeOrder: -1,
      draw: (ctx, project) => drawSmoke(ctx, project, feet, facing, api.phase, table),
    },
    {
      id: "jetpack-light",
      layer: "world",
      actor: "caster",
      relativeOrder: -1,
      draw: (ctx, project) => {
        const m = mouthAt(feet, facing, -1);
        lightHalo(ctx, project, { x: m.x, y: m.y, z: MOUTH_Z * 0.4 }, 12, table.GLOW, 0.22);
        lightHalo(ctx, project, { x: feet.x, y: feet.y, z: 3 }, 16, table.C[4], 0.16);
      },
    },
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, mouthZ: MOUTH_Z, side: SIDE, back: BACK, siteOffset: SITE_OFFSET }),
  jetpackSiteOf,
  feetAt,
  mouthAt,
  tablesFor,
  particles: Object.freeze({ puffs: PUFF_COUNT }),
});