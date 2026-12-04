// Sample — Pixelfx ice/icicle-fall, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ice/icicle-fall.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: an
// icicle drips and trembles, snaps off its frosted root, drops, stabs the target and bursts into skidding shards,
// splinters and rolling frost — one-shot, 2.6 s.
//
// Oblique rebuild: the fall is anchored to the target's hit hook (captured once at the impact time, as the
// contract requires), so the icicle hangs above and drops onto the target's chest point; the hanging root, the
// falling icicle and the rising shards are all authored in world z (the camera sees the fall as a vertical drop in
// the oblique plane), while the ground shadow/frost and the shards that land are sorted by the projected floor
// point. Every particle is born at a fixed one-shot time, and the tail clears before `duration`.

import {
  bounceZ,
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  lightHalo,
  mixHex,
  onceClock,
  propSite,
  px,
  rand,
  rect,
  sanitizeSeed,
  seg,
  smooth,
  sparkle,
  tabulate,
  TAU,
  worldItem,
} from "./_g3.mjs";

import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ice/icicle-fall.js";

export const id = "icicle-fall";
export const name = "冰锥坠落";
export const referenceEffectId = "pixelfx:ice/icicle-fall";
export const duration = 2.6;
export const loop = false;
export const defaultSeed = 4;
export const description = "挂霜的巨大冰锥：滴水、颤动、从霜根处断裂，沿世界 z 坠下砸中目标胸口，炸成四散滑行的冰片、碎屑与地面寒霜，随后融化消散，一次性 2.6s。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "尖端滴水" },
  { t: 0.42, label: "冰锥颤动霜落" },
  { t: 0.62, label: "根部断裂" },
  { t: 0.86, label: "坠落拖出寒气" },
  { t: 1.02, label: "命中炸裂" },
  { t: 1.6, label: "冰片落地滑散" },
  { t: 2.3, label: "寒霜融化" },
]);

const DUR = duration;
const G = 760;
const LEN = 36;
const W = 12;
const FALL_DIST = 54;
const DRIP = 0.16;
const TREMBLE = 0.3;
const SNAP = 0.6;
const FREE = SNAP + 0.04;
const FALL_T = Math.sqrt((2 * FALL_DIST) / G);
const IMPACT = FREE + FALL_T;
const SITE_OFFSET = Object.freeze({ x: 18, y: 12 });
const FALLBACK_HIT = { x: 82, y: -30, z: 13.2 };

const PALETTE_DEFAULT = ["#151a3d", "#212f6b", "#2c58aa", "#3a8bd8", "#62c8f4", "#a6ecff", "#dcfbff", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[4], "#ffffff", 0.3), shards: shardsOf(seed), splinters: splintersOf(seed), flakes: flakesOf(seed), vapour: vapourOf(seed), rime: rimeOf(seed) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** The hanging/falling icicle's root z at one-shot time t (upstream `top()`). */
export function topAt(t, rootZ) {
  return rootZ - (t < FREE ? 0 : 0.5 * G * (t - FREE) ** 2);
}

/** Where the target's chest (the impact point) is: captured once, at the impact time (contract §6). */
export function hitPointOf(resolveAnchor) {
  const hit = anchorAtSafe(resolveAnchor, "target", "hit", IMPACT);
  return { x: hit.x, y: hit.y, z: Number.isFinite(hit.z) ? hit.z : FALLBACK_HIT.z };
}

function anchorAtSafe(resolveAnchor, actor, hook, time) {
  try {
    const p = typeof resolveAnchor === "function" ? resolveAnchor(actor, hook, time) : null;
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: p.x, y: p.y, z: Number.isFinite(p.z) ? p.z : FALLBACK_HIT.z };
  } catch {
    /* fall through */
  }
  return { ...FALLBACK_HIT };
}

const SHARD_COUNT = 46;
function shardsOf(seed) {
  return tabulate(seed, SHARD_COUNT, 100, (r) => {
    const a = -Math.PI / 2 + r.range(-1.25, 1.25);
    const sp = r.range(40, 150) * 0.18;
    return { born: IMPACT, h0: r.range(1, 12), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: r.range(20, 100), life: r.range(0.6, 1.2), size: r.range(1.2, 3), a: r.range(0, TAU), va: r.range(-22, 22), chunk: r.chance(0.15) };
  });
}

const SPLINTER_COUNT = 52;
function splintersOf(seed) {
  return tabulate(seed, SPLINTER_COUNT, 110, (r) => ({ born: IMPACT, h0: r.range(1, 10), vx: r.range(-45, 45) * 0.18, vy: r.range(-45, 45) * 0.18, vz: r.range(-20, 100), life: r.range(0.4, 0.75), size: r.chance(0.2) ? 2 : 1 }));
}

const FLAKE_COUNT = 26;
function flakesOf(seed) {
  return tabulate(seed, FLAKE_COUNT, 120, (r) => ({ born: r.chance(0.4) ? SNAP : IMPACT, h0: r.range(2, 26), vx: r.range(-30, 30) * 0.2, vy: r.range(-30, 30) * 0.2, vz: r.range(-16, 30), life: r.range(0.6, 1.4), sway: r.range(0, TAU) }));
}

const VAPOUR_COUNT = 14;
function vapourOf(seed) {
  return tabulate(seed, VAPOUR_COUNT, 130, (r) => ({ born: IMPACT + r.range(0, 0.1), h0: r.range(1, 8), vx: r.range(-16, 16) * 0.2, vy: r.range(-16, 16) * 0.2, vz: r.range(-6, 18), life: r.range(0.6, 1.1), size: r.range(2.2, 4) }));
}

function rimeOf(seed) {
  const out = [];
  for (let x = -11; x <= 11; x++) {
    const d = Math.abs(x) / 11;
    const h = 1 + Math.round((0.6 + rand(x, seed, 2) * 1.8) * (1 - d * 0.7));
    out.push({ x, h, stub: rand(x, seed, 3) < 0.3 && Math.abs(x) > 4 ? 2 + Math.round(rand(x, seed, 5) * 5 * (1 - d * 0.5)) : 0 });
  }
  return out;
}

// ---- drawing -------------------------------------------------------------------------------------

function drawGround(ctx, project, site, t, table) {
  const C = table.C;
  // its shadow gathers on the floor as it comes down
  if (t > TREMBLE && t < IMPACT + 0.05) {
    const k = t < FREE ? seg(t, TREMBLE, FREE) * 0.35 : 0.35 + 0.65 * seg(t, FREE, IMPACT);
    groundDisc(ctx, project, site, 3 + 7 * k, { step: 1.5, alphaAt: (u) => 0.55 * k * (1 - u), colorAt: () => C[0] });
  }
  // frost splashed across the floor where it struck, melting away
  if (t >= IMPACT) {
    const g = ease.outCubic(seg(t, IMPACT, IMPACT + 0.25));
    const out = 1 - smooth(IMPACT + 0.8, IMPACT + 1.5, t);
    const radius = 26 * g;
    if (out > 0.01) {
      groundDisc(ctx, project, site, Math.max(2, radius), {
        step: 1.5,
        alphaAt: (u, wx) => out * clamp((1.15 - u) * 1.6, 0, 1),
        colorAt: (u, wx, wy) => (rand(Math.round(wx), Math.round(wy), 23) < 0.35 || u > 0.85 ? "#ffffff" : C[6]),
      });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU;
        const p = project({ x: site.x + Math.cos(a) * radius * 0.9, y: site.y + Math.sin(a) * radius * 0.9, z: 0.2 });
        px(ctx, p.x, p.y, "#ffffff", out * 0.8);
      }
    }
  }
}

function drawRime(ctx, project, site, t, rootZ, table) {
  const C = table.C;
  const ra = 1 - smooth(DUR - 0.7, DUR - 0.2, t);
  if (ra <= 0.01) return;
  for (const r of table.rime) {
    for (let j = 0; j < r.h + 1; j++) {
      const p = project({ x: site.x + r.x, y: site.y, z: rootZ + j });
      px(ctx, p.x, p.y, j === r.h ? "#ffffff" : j === r.h - 1 ? C[6] : j === 0 ? C[3] : C[5], ra);
    }
    for (let j = 0; j < r.stub; j++) {
      const p = project({ x: site.x + r.x, y: site.y, z: rootZ - j });
      px(ctx, p.x, p.y, j === r.stub - 1 ? "#ffffff" : j === 0 ? C[5] : C[4], ra);
    }
  }
  // the snapped root: a jagged stub left behind
  if (t >= SNAP) {
    for (let x = -Math.floor(W / 2) + 1; x <= Math.floor(W / 2) - 1; x++) {
      const L = 1 + Math.round(rand(x, 77) * 2.5);
      for (let j = 0; j < L; j++) {
        const p = project({ x: site.x + x, y: site.y, z: rootZ - j });
        px(ctx, p.x, p.y, j === L - 1 ? (t < SNAP + 0.15 ? "#ffffff" : C[6]) : x < 0 ? C[5] : C[3], ra);
      }
    }
  }
  lightHalo(ctx, project, { x: site.x, y: site.y, z: rootZ }, 12, C[4], 0.26 * ra);
}

function drawIcicle(ctx, project, site, t, rootZ, table) {
  const C = table.C;
  if (t >= IMPACT) return;
  const top = topAt(t, rootZ);
  const jx = t > TREMBLE && t < SNAP ? (Math.floor(t * 36) % 2 ? 1 : 0) * Math.round(seg(t, TREMBLE, SNAP) * 1.4 + 0.4) : 0;
  const falling = t >= FREE;
  const sp = falling ? G * (t - FREE) : 0;
  // falling streak of cold air behind it
  if (falling) {
    for (const [dx, k] of [[-3, 0.7], [0.5, 1], [4, 0.6]]) {
      const L = Math.min(26, sp * 0.07) * k;
      if (L > 2) {
        const a = project({ x: site.x + dx, y: site.y, z: top - L });
        const b = project({ x: site.x + dx, y: site.y, z: top + 3 });
        px(ctx, a.x, a.y, C[6]);
        for (let i = 1; i < 6; i++) {
          const q = project({ x: site.x + dx, y: site.y, z: top - L + (L * i) / 6 });
          px(ctx, q.x, q.y, i < 3 ? C[4] : C[3], 0.8);
        }
        void b;
      }
    }
  }
  // the icicle body: a rippled taper, lit down its left side with a bright core streak
  const white = t >= IMPACT - 0.025 || (t >= SNAP && t < SNAP + 0.03);
  const gl = (t - 0.04) / 0.3;
  const rows = Math.round(LEN / 0.7);
  for (let r = 0; r <= rows; r++) {
    const u = r / rows;
    const hw = (W / 2) * Math.pow(1 - u, 0.75) * (1 + 0.14 * Math.sin(u * 13 + 0.5)) * (u < 0.08 ? 1.15 : 1) + 0.3;
    const cx = jx + 0.7 * Math.sin(u * 6 + 1);
    const p = project({ x: site.x + cx, y: site.y, z: top - LEN * u });
    const ring = Math.sin(u * 13 + 0.5) > 0.7;
    for (let s = -Math.ceil(hw + 1); s <= Math.ceil(hw + 1); s++) {
      if (Math.abs(s) > hw + 1) continue;
      let col;
      if (Math.abs(s) > hw) col = C[1];
      else if (white) col = "#ffffff";
      else {
        const q = s / hw;
        col = u > 0.88 ? "#ffffff" : q < -0.72 ? C[6] : q < -0.2 ? (ring ? C[7] : C[5]) : q < 0.18 ? (u < 0.72 ? C[7] : C[6]) : q > 0.8 ? C[2] : Math.abs(q - 0.45) < 0.1 && u > 0.15 && u < 0.6 ? C[5] : q < 0.6 ? C[4] : C[3];
        if (gl >= 0 && gl <= 1 && q < 0.25 && Math.abs(u - gl) < 0.06) col = "#ffffff";
      }
      px(ctx, p.x + s, p.y, col);
    }
  }
  // the snapping crack and a white frame
  if (t >= SNAP && t < SNAP + 0.12) {
    const p = project({ x: site.x, y: site.y, z: rootZ + 1 });
    for (let i = -Math.floor(W / 2) - 1; i <= Math.floor(W / 2) + 1; i++) px(ctx, p.x + i, p.y, "#ffffff");
  }
  glowPx(ctx, project({ x: site.x, y: site.y, z: top - LEN * 0.5 }).x, project({ x: site.x, y: site.y, z: top - LEN * 0.5 }).y, 16, C[4], 0.26);
  // a drop of meltwater swelling at the tip before it drips
  if (t < DRIP) {
    const s = seg(t, 0, DRIP);
    const p = project({ x: site.x, y: site.y, z: top - LEN - 1 });
    px(ctx, p.x, p.y, C[6], s);
    if (s > 0.6) px(ctx, p.x, p.y - 1, "#ffffff");
  }
}

function drawShards(ctx, project, site, t, hit, table) {
  const C = table.C;
  if (t < IMPACT) return;
  const siteW = { x: hit.x, y: hit.y };
  for (const shard of table.shards) {
    const age = t - shard.born;
    if (age < 0 || age >= shard.life) continue;
    const z = bounceZ(hit.z + shard.h0, shard.vz, age, 700, 0.32);
    const x = shard.vx * age;
    const y = shard.vy * age;
    const p = project({ x: hit.x + x, y: hit.y + y, z });
    const a = shard.a + age * shard.va;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const s = shard.size * (0.7 + 0.6 * Math.min(1, age * 4));
    const fade = Math.min(1, (shard.life - age) / 0.4);
    if (shard.chunk) {
      disc(ctx, p.x, p.y, s, C[3], fade);
      px(ctx, p.x - 1, p.y - 1, "#ffffff", fade);
    } else {
      px(ctx, p.x - ca * s, p.y - sa * s, C[4], fade);
      px(ctx, p.x + ca * s, p.y + sa * s, "#ffffff", fade);
      px(ctx, p.x, p.y, C[6], fade);
    }
    if (fade > 0.5) glowPx(ctx, p.x, p.y, 2, C[5], 0.15);
  }
  for (const splinter of table.splinters) {
    const age = t - splinter.born;
    if (age < 0 || age >= splinter.life) continue;
    const z = bounceZ(hit.z + splinter.h0, splinter.vz, age, 700, 0.3);
    const p = project({ x: hit.x + splinter.vx * age, y: hit.y + splinter.vy * age, z });
    if (splinter.size > 1) px(ctx, p.x, p.y - 1, "#ffffff", 1 - age / splinter.life);
    px(ctx, p.x, p.y, C[6], 1 - age / splinter.life);
  }
  // frost flakes sifting down and vapour rolling off the break
  for (const flake of table.flakes) {
    const age = t - flake.born;
    if (age < 0 || age >= flake.life) continue;
    const k = age / flake.life;
    const z = Math.max(0.3, hit.z + flake.h0 - 0.5 * 300 * age * age - flake.vz * age * 0.2);
    const sway = Math.sin(age * 6 + flake.sway) * 1.2;
    const p = project({ x: hit.x + flake.vx * age + sway, y: hit.y + flake.vy * age, z });
    px(ctx, p.x, p.y, k < 0.6 ? "#ffffff" : C[6], 1 - k);
  }
  for (const vapour of table.vapour) {
    const age = t - vapour.born;
    if (age < 0 || age >= vapour.life) continue;
    const k = age / vapour.life;
    const p = project({ x: hit.x + vapour.vx * age, y: hit.y + vapour.vy * age, z: hit.z + vapour.h0 + vapour.vz * age });
    disc(ctx, p.x, p.y, vapour.size * (0.7 + k * 0.8), C[6], 0.18 * (1 - k));
  }
  void siteW;
  // impact flash + ground band
  const k = seg(t, IMPACT, IMPACT + 0.35);
  if (k < 1) {
    const p = project({ x: hit.x, y: hit.y, z: hit.z });
    disc(ctx, p.x, p.y, 6 + 10 * ease.outCubic(k), C[4], 0.5 * (1 - k));
    if (t < IMPACT + 0.22) sparkle(ctx, p.x, p.y, Math.max(1, Math.round(8 * (1 - (t - IMPACT) / 0.22))), C[6], C[4], 0.7);
  }
}

function drawLight(ctx, project, site, t, rootZ, hit, table) {
  const C = table.C;
  const ra = 1 - smooth(DUR - 0.7, DUR - 0.2, t);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: rootZ }, 10, C[4], 0.2 * ra);
  if (t >= SNAP && t < SNAP + 0.3) lightHalo(ctx, project, { x: site.x, y: site.y, z: rootZ }, 12, "#ffffff", 0.4 * (1 - (t - SNAP) / 0.3));
  if (t >= IMPACT && t < IMPACT + 0.3) {
    lightHalo(ctx, project, { x: hit.x, y: hit.y, z: hit.z }, 16, "#ffffff", 0.5 * (1 - (t - IMPACT) / 0.3));
    lightHalo(ctx, project, { x: hit.x, y: hit.y, z: 1 }, 18, C[4], 0.3 * (1 - (t - IMPACT) / 0.3));
  }
}

export function frameAt(t, options = {}) {
  const clock = onceClock(t, DUR);
  if (!clock) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const hit = hitPointOf(options.resolveAnchor);
  // the hanging root: straight above the impact point, FALL_DIST + LEN above it
  const rootZ = hit.z + FALL_DIST + LEN;
  const site = { x: hit.x, y: hit.y }; // the ground under the target: shadow/frost sort at the impact point
  const groundPoint = { x: hit.x, y: hit.y };
  const time = clock.time;
  return [
    groundItem("icicle-fall-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, time, table)),
    worldItem("icicle-fall-rime", { x: hit.x, y: hit.y }, (ctx, project) => drawRime(ctx, project, { x: hit.x, y: hit.y }, time, rootZ, table)),
    worldItem("icicle-fall-body", { x: hit.x, y: hit.y }, (ctx, project) => drawIcicle(ctx, project, { x: hit.x, y: hit.y }, time, rootZ, table)),
    worldItem("icicle-fall-shards", groundPoint, (ctx, project) => drawShards(ctx, project, site, time, hit, table)),
    worldItem("icicle-fall-light", { x: hit.x, y: hit.y }, (ctx, project) => drawLight(ctx, project, site, time, rootZ, hit, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: false, root: -80, len: LEN, width: W, gravity: G, fallDist: FALL_DIST, drip: DRIP, tremble: TREMBLE, snap: SNAP, free: FREE, impact: IMPACT, fallTime: FALL_T }),
  hitPointOf,
  topAt,
  tablesFor,
  particles: Object.freeze({ shards: SHARD_COUNT, splinters: SPLINTER_COUNT, flakes: FLAKE_COUNT, vapour: VAPOUR_COUNT }),
});