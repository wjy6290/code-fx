// Sample — pixelfx explosions/implosion, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/explosions/implosion.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: everything is sucked in — light streaks and grit rush
// inward, rings contract one after another, a dark sphere collapses onto a crushed white point, a beat of stillness,
// then a sharp pop (white point, cross flare, a fast thin ring and a slower one) with a spray of motes (~1.65 s).
//
// Oblique rebuild:
//   * the implosion focus is the target's `hit` anchor queried at the fixed pop time (HIT_T = STILL = 1.02 s): the
//     whole 1.65 s one-shot collapses onto that committed world point, so any seek rebuilds the same trajectory;
//   * the void sphere, the contracting rings and the cross flare are camera-facing light at the projection of the
//     focus (a sphere projects to a circle, and an energy shell has no ground orientation);
//   * the grit, the inward light streaks, the drawn-in vapour and the pop motes are real 3D bodies: each has an
//     azimuth *and* an elevation, so they converge on the focus from all around it through the host `project`, and
//     their inward speed is closed-form (`d * (1 - ease.inCubic(u))`) — no per-frame simulation;
//   * the floor gets its part too: a dark drain stain plus projected world-plane rings contracting toward the point
//     under the focus while it charges, and a light pool after the pop;
//   * one-shot identity preserved: 1.65 s, empty at/after the duration, the slow pop embers keep the last frame alive.

import {
  TAU,
  ballistic,
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  linePx,
  projectWorld,
  px,
  ringPx,
  sanitizeSeed,
  smokePuff,
  smooth,
  sparkle,
  sparkStreak,
  tabulate,
  targetHit,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/explosions/implosion.js";

export const id = "implosion";
export const name = "能量内爆";
export const referenceEffectId = "pixelfx:explosions/implosion";
export const duration = 1.65;
export const loop = false;
export const defaultSeed = 2;
export const description =
  "命中点的能量内爆：地面暗色排空环与光条向内加速汇聚、紫黑虚空球坍缩成煞白点 → 静止一拍 → 十字爆闪 + 快慢双环 + 白色火花四散；目标 hit 为唯一爆心。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "光条与碎屑向内汇聚" },
  { t: 0.55, label: "虚空球收缩 / 环内收" },
  { t: 0.8, label: "坍缩至极小" },
  { t: 0.95, label: "静止白点颤动" },
  { t: 1.02, label: "内爆点炸开（十字闪光）" },
  { t: 1.3, label: "双环扩散 / 火花飞散" },
  { t: 1.64, label: "余烬熄灭（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream implosion.js) ----------------------------------------------
const DURATION = 1.65;
const SUCK = 0.8; // the void has collapsed (upstream `SUCK`)
const STILL = 1.02; // the pop (upstream `STILL`)
const HIT_T = STILL; // the anchor query time: the blast centre is the hit point at the pop
const VOID_R = 64; // the void sphere's start radius (design px, upstream `64 * (1 - ease.inCubic(k)) + 3`)
const VOID_MIN = 3;
const POP_LIFE = 0.63; // the pop's slow embers: they keep the one-shot's tail frame alive
const VOID = "#05040a";

// upstream implosion palette (MIT): void violet ramp
const C = fitPalette(["#0a0614", "#1c1236", "#3a2470", "#6a44c0", "#a080f0", "#d8c8ff", "#ffffff"], 7);
const WHITE = "#ffffff";

/** The committed implosion focus (world space) — queried at the fixed pop time. */
export function focusOf(options = {}) {
  return targetHit(options.resolveAnchor, HIT_T, { x: 82, y: -30, z: 13 });
}

/** The void sphere's radius (design px): collapses fast then slowly onto the crushed point (upstream formula). */
export function voidRadius(t) {
  const k = clamp(t / SUCK);
  return VOID_R * (1 - ease.inCubic(k)) + VOID_MIN;
}

/** One of the four contracting rings: radius (design px) at t, or null when it is not alive. */
export function ringRadius(t, i) {
  const u = (t - i * 0.17) / 0.34;
  if (u <= 0 || u >= 1) return null;
  return (70 - i * 8) * (1 - ease.inQuad(u)) + 2;
}

// ---- deterministic 3D body tables -------------------------------------------------------------------

/** A unit 3D direction from a flat random stream (azimuth + elevation), so bodies converge from all around. */
function dir3(r) {
  const a = r.range(0, TAU);
  const el = Math.asin(r.range(-1, 1));
  return { x: Math.cos(a) * Math.cos(el), y: Math.sin(a) * Math.cos(el), z: Math.sin(el), a, el };
}

/** Grit pulled in: specks that spiral toward the focus, faster and faster (all three axes). */
export function gritOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 70, 100, (r) => {
    const t0 = r.range(0, 0.4);
    const dir = dir3(r);
    return {
      t0,
      T: r.range(0.3, Math.max(0.32, SUCK - 0.04 - t0)),
      d: r.range(30, 58),
      a: dir.a,
      el: dir.el,
      spin: (r.next() < 0.5 ? -1 : 1) * r.range(0.6, 1.6),
      c: [C[2], C[3], C[4], "#4a4458", "#6e6880"][Math.floor(r.range(0, 5)) % 5],
    };
  });
}

/** Inward light streaks: short accelerating dashes of violet light (upstream P.STREAK). */
export function streaksOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 34, 200, (r) => {
    const dir = dir3(r);
    const born = r.range(0, Math.max(0.05, SUCK - 0.26));
    return { born, life: r.range(0.14, 0.24), D: r.range(32, 58), a: dir.a, el: dir.el, c: r.next() < 0.5 ? C[5] : C[4] };
  });
}

/** Vapour drawn in along the way (soft violet puffs). */
export function vapourOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 14, 260, (r) => {
    const dir = dir3(r);
    return { born: r.range(0, 0.6), life: r.range(0.4, 0.6), D: r.range(40, 58), a: dir.a, el: dir.el, size: r.range(3, 5) };
  });
}

/** The pop: 34 fast motes thrown straight out from the focus (3D) with a slow fall (upstream P.MOTE / P.STAR). */
export function popSparksOf(focus, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 34, 320, (r) => {
    const dir = dir3(r);
    const sp = r.range(70, 200);
    return {
      born: STILL,
      life: r.range(0.2, 0.45),
      cols: [C[6], C[5], C[4]],
      body: ballistic(STILL, {
        x0: focus.x,
        y0: focus.y,
        z0: focus.z,
        vx: dir.x * sp,
        vy: dir.y * sp,
        vz: dir.z * sp * 0.7 + 14,
        g: 90,
      }),
    };
  });
}

/** The slow embers that outlive the pop's flare and give the one-shot a real tail frame. */
export function tailEmbersOf(focus, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 16, 400, (r, i) => {
    const dir = dir3(r);
    const sp = r.range(14, 42);
    const born = STILL + r.range(0, 0.05);
    // the last few embers burn right up to the duration, so duration - 1/1000 s still has visible content
    const life = i % 3 === 0 ? DURATION - born : r.range(POP_LIFE - 0.2, POP_LIFE);
    return {
      born,
      life,
      body: ballistic(STILL, {
        x0: focus.x,
        y0: focus.y,
        z0: focus.z,
        vx: dir.x * sp,
        vy: dir.y * sp,
        vz: dir.z * sp * 0.6 + 6,
        g: 26,
      }),
    };
  });
}

// ---- drawing ----------------------------------------------------------------------------------------

/** Grit + inward streaks + drawn-in vapour: real 3D positions projected by the host. */
function drawInfall(ctx, project, t, focus, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const g of gritOf(S)) {
    const u = (t - g.t0) / g.T;
    if (u <= 0 || u >= 1) continue;
    const dNow = g.d * (1 - ease.inCubic(u));
    const a = g.a + g.spin * ease.inQuad(u) * 2;
    const pos = {
      x: focus.x + Math.cos(a) * Math.cos(g.el) * dNow,
      y: focus.y + Math.sin(a) * Math.cos(g.el) * dNow,
      z: focus.z + Math.sin(g.el) * dNow,
    };
    const dPrev = g.d * (1 - ease.inCubic(Math.max(0, u - 0.08)));
    const aPrev = g.a + g.spin * ease.inQuad(Math.max(0, u - 0.08)) * 2;
    const prev = {
      x: focus.x + Math.cos(aPrev) * Math.cos(g.el) * dPrev,
      y: focus.y + Math.sin(aPrev) * Math.cos(g.el) * dPrev,
      z: focus.z + Math.sin(g.el) * dPrev,
    };
    const nowPx = projectWorld(project, pos);
    const prevPx = projectWorld(project, prev);
    linePx(ctx, prevPx.x, prevPx.y, nowPx.x, nowPx.y, u < 0.5 ? g.c : C[4], 0.7 + 0.3 * u);
    px(ctx, nowPx.x, nowPx.y, g.c, 1);
  }
  for (const s of streaksOf(S)) {
    const age = t - s.born;
    if (age < 0 || age > s.life) continue;
    const u = age / s.life;
    const dNow = s.D * Math.pow(1 - u, 1.7);
    const dPrev = s.D * Math.pow(1 - Math.max(0, u - 0.14), 1.7);
    const now = {
      x: focus.x + Math.cos(s.a) * Math.cos(s.el) * dNow,
      y: focus.y + Math.sin(s.a) * Math.cos(s.el) * dNow,
      z: focus.z + Math.sin(s.el) * dNow,
    };
    const prev = {
      x: focus.x + Math.cos(s.a) * Math.cos(s.el) * dPrev,
      y: focus.y + Math.sin(s.a) * Math.cos(s.el) * dPrev,
      z: focus.z + Math.sin(s.el) * dPrev,
    };
    sparkStreak(ctx, project, now, prev, 1 - u * 0.5, [C[6], C[5], C[4], C[2]]);
  }
  for (const v of vapourOf(S)) {
    const age = t - v.born;
    if (age < 0 || age > v.life) continue;
    const u = age / v.life;
    const d = v.D * (1 - ease.inCubic(u));
    const pos = {
      x: focus.x + Math.cos(v.a) * Math.cos(v.el) * d,
      y: focus.y + Math.sin(v.a) * Math.cos(v.el) * d,
      z: focus.z + Math.sin(v.el) * d,
    };
    smokePuff(ctx, project, pos, 1 - u, v.size, [C[2], C[3], C[4], C[1]], { aMul: 0.4, tint: C[2] });
  }
}

/** The void sphere, the contracting rings and the crushed core (camera-facing light at the projected focus). */
function drawVoidAndCore(ctx, project, t, focus) {
  const anchor = projectWorld(project, focus);
  const cx = Math.round(anchor.x);
  const cy = Math.round(anchor.y);
  const k = clamp(t / SUCK);
  const still = t > SUCK;
  if (t < STILL) {
    // the void: a dark sphere edged with light, collapsing onto the core
    const vr = voidRadius(t);
    if (k < 1) {
      disc(ctx, cx, cy, vr, VOID, 0.35 + 0.35 * k);
      ringPx(ctx, cx, cy, vr + 1, k < 0.5 ? C[3] : C[4], 0.5 + 0.5 * k, 1);
      ringPx(ctx, cx, cy, vr + 3, C[3], 0.16 + 0.22 * k, 1);
    }
    // rings pulled in after it, one after another, brighter as they go
    for (let i = 0; i < 4; i += 1) {
      const r = ringRadius(t, i);
      if (r === null) continue;
      const u = (t - i * 0.17) / 0.34;
      ringPx(ctx, cx, cy, r, u > 0.6 ? C[5] : C[3], 0.4 + 0.6 * u, u > 0.7 ? 2 : 1);
    }
    // the core: growing hotter as it is crushed, then a white point trembling in the stillness
    const jit = still ? (Math.floor(t * 40) % 2 ? 0.5 : -0.5) : 0;
    const cr = still ? 1.6 : 1 + 3.5 * (1 - k) * k * 4;
    disc(ctx, cx + jit, cy, cr + 3.5, VOID, 0.85);
    disc(ctx, cx + jit, cy, cr + 1.2, C[4]);
    disc(ctx, cx + jit, cy, cr, WHITE);
    glowPx(ctx, cx, cy, 10 + 26 * k, C[4], 0.3 + 0.5 * k);
    if (still) glowPx(ctx, cx, cy, 8, WHITE, 0.4 + 0.2 * Math.sin(t * 60));
    return;
  }
  // the pop: a white point bursting, a cross flare, a fast thin ring and a slower one
  const q = (t - STILL) / 0.5;
  const e = ease.outCubic(clamp(q));
  if (q < 0.08) disc(ctx, cx, cy, 6 * (1 - q / 0.08) + 1, WHITE);
  if (q < 0.35) {
    const L = (1 - q / 0.35) * 34 + 3;
    const rays = [0, 1, 2, 3].map((i) => (i * TAU) / 4 + Math.PI / 4);
    for (const a of rays) {
      for (let d = 0; d <= L; d += 0.5) {
        px(ctx, cx + Math.cos(a) * d, cy + Math.sin(a) * d, d < L * 0.4 ? WHITE : C[5], d < L * 0.7 ? 1 : 1 - (d / L - 0.7) / 0.3);
      }
      for (let d = 0; d <= L * 0.45; d += 0.5) {
        px(ctx, cx + Math.cos(a + Math.PI / 4) * d, cy + Math.sin(a + Math.PI / 4) * d, C[5], 1 - d / (L * 0.45));
      }
    }
  }
  if (q < 1) {
    ringPx(ctx, cx, cy, 4 + 74 * e, q < 0.2 ? WHITE : C[5], 1.15 - q, Math.max(1, Math.round(2.5 * (1 - q))));
    ringPx(ctx, cx, cy, 2 + 40 * ease.outCubic(clamp(q * 1.4)), C[4], 1 - q, 1);
  }
  if (q < 0.6) sparkle(ctx, cx, cy, Math.max(1, Math.round(5 * (1 - q / 0.6))), WHITE, C[5], 0.6);
  glowPx(ctx, cx, cy, 20 * (1 - clamp(q)), C[4], 0.4 * (1 - clamp(q)));
}

/** The pop's radial motes (real 3D bodies) plus the slow tail embers. */
function drawPopSparks(ctx, project, t, focus, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const spark of popSparksOf(focus, S)) {
    const age = t - spark.born;
    if (age < 0 || age > spark.life) continue;
    const k = 1 - age / spark.life;
    const pos = spark.body.groundAt(t);
    const z = spark.body.zAt(t);
    const prev = spark.body.prevAt(t, 0.03);
    if (z > 0.5) sparkStreak(ctx, project, { x: pos.x, y: pos.y, z }, prev, k, spark.cols);
    else {
      const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.4 });
      px(ctx, p.x, p.y, k > 0.5 ? C[5] : C[3], k);
    }
  }
  for (const ember of tailEmbersOf(focus, S)) {
    const age = t - ember.born;
    if (age < 0 || age > ember.life) continue;
    const k = 1 - age / ember.life;
    const pos = ember.body.groundAt(t);
    const z = Math.max(0.3, ember.body.zAt(t));
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    px(ctx, p.x, p.y, k > 0.5 ? C[5] : C[3], Math.min(1, 0.35 + k * 1.6));
    if (k > 0.3) glowPx(ctx, p.x, p.y, 3, C[4], 0.2 * k);
  }
}

/** The floor: a dark drain stain + projected ground rings contracting inward, then a light pool after the pop. */
function drawGround(ctx, project, t, site) {
  const k = clamp(t / SUCK);
  if (t < STILL) {
    groundDisc(ctx, project, site, 24 * (0.5 + 0.5 * k), {
      step: 2,
      alphaAt: (u) => (0.2 + 0.4 * k) * (1 - u) * (1 - u),
      colorAt: (u) => (u < 0.55 ? VOID : C[1]),
    });
    // three projected world rings contracting toward the point under the focus
    for (let i = 0; i < 3; i += 1) {
      const u = (t - i * 0.18) / (SUCK - i * 0.12);
      if (u <= 0 || u >= 1) continue;
      const r = (34 - i * 6) * (1 - ease.inQuad(u)) + 2;
      if (r < 2) continue;
      groundRing(ctx, project, site, { radius: r, color: u > 0.55 ? C[4] : C[2], alpha: 0.35 + 0.55 * u, segments: 30 });
    }
  }
  const pk = 1 - smooth(STILL + 0.05, DURATION - 0.02, t);
  if (pk > 0) {
    groundDisc(ctx, project, site, 20, {
      step: 2,
      alphaAt: (u) => 0.5 * pk * (1 - u) * (1 - u),
      colorAt: () => C[3],
    });
    groundRing(ctx, project, site, { radius: 6 + 18 * (1 - pk), color: C[4], alpha: 0.4 * pk, segments: 26 });
  }
}

// ---- sample contract --------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const focus = focusOf(options);
  const groundPoint = { x: focus.x, y: focus.y };
  const items = [];

  items.push(groundItem("implosion-ground", groundPoint, (ctx, project) => drawGround(ctx, project, time, groundPoint)));
  items.push(
    worldItem(
      "implosion-focus",
      groundPoint,
      (ctx, project) => {
        if (time < STILL) drawInfall(ctx, project, time, focus, seed);
        drawVoidAndCore(ctx, project, time, focus);
      },
      { actor: "target", relativeOrder: 1 },
    ),
  );
  if (time >= STILL) {
    items.push(
      worldItem("implosion-pop", groundPoint, (ctx, project) => drawPopSparks(ctx, project, time, focus, seed), {
        actor: "target",
        relativeOrder: 1,
      }),
    );
  }
  return items;
}

/** Side-view original player (vendored pixelfx explosions/implosion, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "dark",
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ suck: SUCK, still: STILL, duration: DURATION, hitTime: HIT_T, voidRadius: VOID_R, voidMin: VOID_MIN, popLife: POP_LIFE }),
  focusOf,
  voidRadius,
  ringRadius,
  gritOf,
  streaksOf,
  vapourOf,
  popSparksOf,
  tailEmbersOf,
  palette: C,
});