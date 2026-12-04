// Sample — pixelfx explosions/smoke-bomb, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/explosions/smoke-bomb.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a round canister arcs in, clinks down and rolls to a stop
// with its fuse sparking, pops — and thick grey-violet smoke gushes out, rolls low along the floor, billows up into a
// cloud that hides everything, then thins to wisps as the breeze takes it (~5 s one-shot).
//
// Oblique rebuild:
//   * the canister lands on (and pops at) the target's `feet@POP` ground point — a fixed world anchor, so the drop,
//     the fuse and the cloud are all committed to that point and seek/jump-to-time rebuilds the same smoke;
//   * the puff cloud is a volume: 52 lobes with a *wide ground footprint* (rollers that hug the floor and spread
//     outward), a core that stays over the canister and a plume driven upward — every lobe is a closed-form
//     function of (born, age) with a real world x/y/z, so the host sorts the lobes by ground depth and the smoke
//     genuinely rises out of the floor instead of being a flat screen decal;
//   * the floor owns the footprint: a wide projected stain/haze disc under the cloud plus the pop's light pool and
//     the flash, so the smoke reads as sitting *on* the stage;
//   * the canister itself is drawn as projected world-height rows (body, cap, lever, fuse) and fades after the pop;
//   * one-shot identity preserved: 5 s, empty at/after the duration, the last wisps keep the tail frame alive.

import {
  TAU,
  clamp,
  disc,
  ease,
  fitPalette,
  flameTongue,
  flashBurst,
  glowPx,
  groundDisc,
  groundItem,
  groundLightPool,
  linePx,
  makeR,
  noiseFor,
  projectWorld,
  px,
  sanitizeSeed,
  smooth,
  smokePuff,
  style,
  tabulate,
  targetGround,
  worldItem,
  xScaleOf,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/explosions/smoke-bomb.js";

export const id = "smoke-bomb";
export const name = "烟雾弹";
export const referenceEffectId = "pixelfx:explosions/smoke-bomb";
export const duration = 5;
export const loop = false;
export const defaultSeed = 3;
export const description =
  "目标地面的烟雾弹：罐体抛落两次弹跳滚停、引信火花渐急 → 0.95s 爆开（白闪 + 光池 + 火星砂砾）→ 灰紫烟团先从罐体两侧贴地涌出、再向上翻成一大团（宽地面足迹 + 真实 z 烟柱、遮挡一切）→ 2.5s 后随风变薄、散成游丝，罐体淡出。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "罐体落下弹跳" },
  { t: 0.55, label: "滚停 / 引信火花" },
  { t: 0.95, label: "爆开（白闪）" },
  { t: 1.4, label: "烟团贴地涌出" },
  { t: 2.2, label: "烟云翻涌至最浓" },
  { t: 3.3, label: "随风变薄" },
  { t: 4.3, label: "烟散成游丝 / 罐体淡出" },
  { t: 4.95, label: "游丝散尽（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream smoke-bomb.js) ----------------------------------------------
const DURATION = 5;
const POP = 0.95; // the pop (upstream POP)
const HIT_T = POP; // the anchor query time: the canister rests on the target's feet at the pop
const R0 = 4; // the canister's radius (world units; upstream R0 = 4 px)
const DROP_Z = 26; // the canister is thrown in from this height
const GRAV = 300; // world units / s^2
const N_LOBES = 52; // the smoke cloud's lobes (upstream N)
const THIN0 = 2.5; // the cloud starts thinning (upstream `smooth(2.5 + f, 3.9 + f * 0.6, t)`)
const THIN1 = 3.9;
const BUCKETS = 4;

// upstream smoke-bomb palettes (MIT): grey-violet smoke, dark canister, warm fuse sparks
const C = fitPalette(["#0e0b14", "#1e1828", "#30283e", "#463c58", "#62567a", "#867a9e", "#aea4c4"], 7);
const K = fitPalette(["#16121e", "#2a2434", "#443c52", "#686078", "#9c94ac"], 5);
const SPARKS = ["#fff3a6", "#ffe26b", "#ff8a2a", "#f2561d"];
const BAND = ["#3a1418", "#7a2a24", "#b84a34"];
const GRIT = ["#5a4f6b", "#3e3650", "#776c88"];
const WHITE = "#ffffff";
const N = noiseFor(DURATION);

/** The pop site: the target's ground point at the pop (a fixed world anchor). */
export function siteOf(options = {}) {
  return targetGround(options.resolveAnchor, HIT_T, { x: 82, y: -30, z: 0 });
}

/**
 * The canister's drop: from DROP_Z above a point slightly off the site, it falls, bounces twice with a clink and
 * rolls to a stop on the site. All closed-form (height z is exactly 0 once it has settled).
 */
export function canisterOf(options = {}) {
  const site = siteOf(options);
  const start = { x: site.x - 7, y: site.y - 4, z: DROP_Z };
  const vx = 7 / 0.72; // it drifts onto the site while it falls
  const vy = 4 / 0.72;
  const fallT = Math.sqrt((2 * DROP_Z) / GRAV);
  // first bounce: the canister keeps 38% of the impact speed upward (upstream `vy = -vy * 0.38`)
  const impact = GRAV * fallT;
  const hop1 = 0.38 * impact;
  const hop1Dur = (2 * hop1) / GRAV;
  const hop2 = 0.38 * hop1;
  const hop2Dur = (2 * hop2) / GRAV;
  const restT = fallT + hop1Dur + hop2Dur;
  const rest = { x: start.x + vx * restT * 0.92, y: start.y + vy * restT * 0.92, z: 0 };
  return {
    start,
    rest,
    restT,
    fallT,
    /** World position of the canister at t. */
    at(t) {
      if (t <= 0) return { ...start };
      if (t < fallT) {
        return { x: start.x + vx * t, y: start.y + vy * t, z: Math.max(0, DROP_Z - 0.5 * GRAV * t * t) };
      }
      if (t < fallT + hop1Dur) {
        const a = t - fallT;
        return { x: start.x + vx * (fallT + a * 0.55), y: start.y + vy * (fallT + a * 0.55), z: Math.max(0, hop1 * a - 0.5 * GRAV * a * a) };
      }
      if (t < restT) {
        const a = t - fallT - hop1Dur;
        return {
          x: start.x + vx * (fallT + hop1Dur * 0.55 + a * 0.2),
          y: start.y + vy * (fallT + hop1Dur * 0.55 + a * 0.2),
          z: Math.max(0, hop2 * a - 0.5 * GRAV * a * a),
        };
      }
      return { ...rest, z: 0 };
    },
    /** The rolling angle (the canister keeps turning while it rolls, then wobbles to a stop). */
    spinAt(t) {
      if (t < fallT) return t * 5;
      if (t >= restT) return restT * 5 + 0.6;
      return t * 5 + 2.5 * Math.sin((t - fallT) * 14);
    },
    /** The fuse tip, on the top of the ball while it is live. */
    fuseAt(t) {
      const p = this.at(t);
      return { x: p.x, y: p.y, z: p.z + R0 + 2.5 };
    },
  };
}

/** A unit direction on the ground plane. */
function dir2(r) {
  const a = r.range(0, TAU);
  return { a, x: Math.cos(a), y: Math.sin(a) };
}

/**
 * The smoke cloud: 52 lobes of four kinds — low rollers that spread along the floor (kind 0), a fat core that stays
 * over the canister (1), a plume driven up (2) and a low trickle that keeps the base filled (3). Every lobe is a
 * closed-form volume: `x` drifts with damping, `h` is its height above the floor, `r` is its radius.
 */
export function lobesOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  const kinds = [0, 0, 1, 1, 2, 3];
  for (let i = 0; i < N_LOBES; i += 1) {
    const r = makeR(S, i, 100);
    const kind = kinds[i % kinds.length];
    const side = r.next() < 0.5 ? -1 : 1;
    const horizontal = [r.range(34, 88), r.range(0, 12), r.range(18, 48), r.range(8, 32)][kind];
    const riseMax = [r.range(3, 9), r.range(10, 22), r.range(26, 58), r.range(6, 16)][kind];
    const riseTau = [1.1, 0.7, 0.55, 0.9][kind];
    const r1 = [r.range(12, 18), r.range(16, 23), r.range(13, 19), r.range(13, 19)][kind];
    const born = kind === 3 ? POP + r.range(0.45, 1.5) : POP + 0.6 * Math.pow(i / (N_LOBES - 1), 1.6) + r.range(0, 0.03);
    list.push({
      i,
      kind,
      born,
      side,
      baseX: site.x + side * r.range(0, 2),
      baseY: site.y + r.range(-2, 2),
      drift: horizontal, // total horizontal reach, approached with damping
      damp: 2.4,
      riseMax,
      riseTau,
      r0: r.range(5, 8),
      r1,
      depth: r.range(-1, 1), // front/back offset (ground depth) used for sorting + shading
      f: r.range(-0.45, 0.4), // its own thinning offset
      wob: r.range(0, TAU),
      gv: r.range(0.8, 1.1),
      wind: 6, // the late breeze (upstream `wind = 6 * smooth(1.8, 3.2, t)`)
    });
  }
  return list;
}

/** How far a lobe has thinned at t (0 fresh .. 1 gone) — upstream `thin`. */
export const thinAt = (lobe, t) => smooth(THIN0 + lobe.f, THIN1 + lobe.f * 0.6, t);

/** A lobe's world centre {x, y, z} and radius at age (`age` = t - born). */
export function lobeStateAt(lobe, t, site) {
  const age = t - lobe.born;
  if (age < 0) return null;
  // the cloud spreads then stalls: an exponential reach plus a capped breeze keep every lobe on stage
  const reach = (lobe.drift * (1 - Math.exp(-age * 1.4))) / lobe.damp * 2.2;
  const wind = lobe.wind * smooth(1.8, 3.2, t) * Math.min(age, 1.8);
  const h = lobe.riseMax * (1 - Math.exp(-age / lobe.riseTau)) + 0.8 * age;
  const r = (lobe.r0 + (lobe.r1 - lobe.r0) * (1 - Math.exp(-age / 0.28))) * (1 + 0.05 * Math.sin(t * 3 + lobe.wob)) * (1 + 0.35 * thinAt(lobe, t));
  return {
    age,
    thin: thinAt(lobe, t),
    x: clamp(lobe.baseX + lobe.side * reach + wind, site.x - 62, site.x + 62),
    y: clamp(lobe.baseY + lobe.depth * 8, site.y - 34, site.y + 34),
    z: h + r * 0.5,
    r,
  };
}

/** The wide ground footprint the cloud covers at t (world units). */
export function footprintRadius(t) {
  const u = clamp((t - POP) / 1.6);
  return 10 + 30 * ease.outCubic(u);
}

/** The number of live smoke lobes at t (the cloud's volume). */
export function liveLobesOf(site, t, seed = defaultSeed) {
  return lobesOf(site, seed).filter((lobe) => {
    const state = lobeStateAt(lobe, t, site);
    return state !== null && state.thin < 0.99;
  }).length;
}

/** The highest live smoke lobe's height (world units) at t. */
export function maxLobeZAt(site, t, seed = defaultSeed) {
  let best = 0;
  for (const lobe of lobesOf(site, seed)) {
    const state = lobeStateAt(lobe, t, site);
    if (!state) continue;
    best = Math.max(best, state.z);
  }
  return best;
}

/** The fuse's sparks and its thread of vapour (upstream during `t < POP`). */
export function fuseSparksOf(canister, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 26, 200, (r) => {
    const born = r.range(0.02, POP - 0.02);
    const tip = canister.fuseAt(born);
    return {
      born,
      life: r.range(0.08, 0.18),
      p: tip,
      v: { x: r.range(-50, 50), y: r.range(-50, 50), z: -r.range(30, 100) },
    };
  });
}

/** Sparks and grit thrown out by the pop (upstream the pop's SPARK/GRIT spray). */
export function popDebrisOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const sparks = tabulate(S, 26, 300, (r) => {
    const dir = dir2(r);
    const sp = r.range(60, 150);
    return {
      v: { x: dir.x * sp, y: dir.y * sp, z: -r.range(10, 60) },
      life: r.range(0.15, 0.4),
      p: { x: site.x, y: site.y, z: 4 },
    };
  });
  const grit = tabulate(S, 22, 360, (r) => {
    const dir = dir2(r);
    const sp = r.range(40, 110);
    return {
      v: { x: dir.x * sp, y: dir.y * sp, z: r.range(8, 46) },
      life: r.range(0.5, 1.1),
      p: { x: site.x + dir.x * 2, y: site.y + dir.y * 2, z: 1 },
      col: GRIT[Math.floor(r.range(0, 3)) % 3],
      size: r.next() < 0.35 ? 2 : 1,
    };
  });
  return { sparks, grit };
}

/** The last wisps: they outlive the thinning lobes and keep the one-shot's tail frame alive. */
export function wispsOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 22, 420, (r, i) => {
    const a = r.range(0, TAU);
    const d = r.range(4, 34);
    const born = r.range(3.0, 3.9);
    return {
      born,
      life: i % 3 === 0 ? DURATION - born : r.range(0.5, 1.0),
      x: site.x + Math.cos(a) * d,
      y: site.y + Math.sin(a) * d,
      z: r.range(2, 26),
      vx: r.range(1, 7),
      vz: r.range(1, 6),
      size: r.range(2.5, 5),
      d,
    };
  });
}

// ---- drawing ----------------------------------------------------------------------------------------

/** A cel-shaded smoke lobe: a dark soft body, a mid tone, a lit crescent on top and a dark underside. */
function smokeLobe(ctx, x, y, r, alpha, dark = 0, lit = 0) {
  if (r < 1 || alpha <= 0.02) return;
  const X = Math.round(x);
  const Y = Math.round(y);
  const D = (i) => C[clamp(i + dark, 0, C.length - 1)];
  disc(ctx, X, Y, r, D(3), alpha * 0.55);
  disc(ctx, X - r * 0.12, Y - r * 0.1, r * 0.82, D(4), alpha * 0.8);
  disc(ctx, X - r * 0.28, Y - r * 0.34, r * 0.5, D(5 + lit), alpha * 0.85);
  disc(ctx, X + r * 0.2, Y + r * 0.34, r * 0.45, D(2), alpha * 0.6);
}

/** The canister: projected world-height rows of a round ball, red band, cap/lever and the fuse. */
function drawCanister(ctx, project, t, canister, live) {
  const fade = 1 - smooth(4.3, 4.8, t);
  if (fade <= 0.01) return;
  const p = canister.at(t);
  const spin = canister.spinAt(t);
  const xScale = xScaleOf(project);
  const rows = 8;
  const ca = Math.cos(spin);
  const sa = Math.sin(spin);
  for (let iy = -rows; iy <= rows; iy += 1) {
    const dz = iy / rows;
    const half = Math.sqrt(Math.max(0, 1 - dz * dz)) * R0;
    const wp = projectWorld(project, { x: p.x, y: p.y, z: Math.max(0.2, p.z) + dz * R0 });
    const hw = Math.max(0, Math.round(half * xScale * 0.62));
    for (let ix = -hw; ix <= hw; ix += 1) {
      const lit = -(ix * 0.6 + dz * 0.8) / R0;
      const band = Math.abs(ix) < Math.max(1, hw * 0.3);
      let col;
      if (Math.abs(ix) === hw) col = "#0d0a12";
      else if (band) col = BAND[lit > 0.3 ? 2 : lit > -0.4 ? 1 : 0];
      else col = K[lit > 0.5 ? 3 : lit > 0 ? 2 : lit > -0.5 ? 1 : 0];
      style(ctx, col, fade);
      ctx.fillRect(Math.round(wp.x) + ix, Math.round(wp.y), 1, 1);
    }
  }
  // the cap: the fuse while it is live, a blown-off stub once spent
  const cap = projectWorld(project, { x: p.x, y: p.y, z: Math.max(0.2, p.z) + R0 });
  if (live) {
    const tip = projectWorld(project, canister.fuseAt(t));
    linePx(ctx, cap.x, cap.y, tip.x + Math.round(sa * 2.5), tip.y, "#8a6a48", fade);
    px(ctx, tip.x + Math.round(sa * 2.5), tip.y, Math.sin(t * 50) > 0 ? WHITE : SPARKS[1], fade);
    glowPx(ctx, tip.x, tip.y, 6, SPARKS[2], (0.45 + 0.2 * Math.sin(t * 37)) * fade);
  } else {
    px(ctx, cap.x, cap.y, K[0], fade);
  }
  // a shadow the canister casts on the floor
  const shadow = projectWorld(project, { x: p.x, y: p.y, z: 0 });
  const r = Math.max(1, Math.round(R0 * 1.4 * (1 - p.z / (DROP_Z + 1))));
  style(ctx, "#000000", 0.28 * fade);
  ctx.fillRect(Math.round(shadow.x) - r, Math.round(shadow.y), r * 2 + 1, 1);
}

/** The fuse's sparks + a thread of smoke (upstream during `t < POP`). */
function drawFuse(ctx, project, t, canister, seed) {
  if (t >= POP) return;
  const tip = canister.fuseAt(t);
  const hurry = smooth(POP - 0.4, POP, t);
  glowPx(ctx, projectWorld(project, tip).x, projectWorld(project, tip).y, 5 + 3 * hurry, SPARKS[2], 0.35 + 0.25 * Math.sin(t * 37));
  for (const spark of fuseSparksOf(canister, seed)) {
    const age = t - spark.born;
    if (age < 0 || age > spark.life) continue;
    const k = 1 - age / spark.life;
    const q = projectWorld(project, { x: spark.p.x + spark.v.x * age, y: spark.p.y + spark.v.y * age, z: Math.max(0.4, spark.p.z + spark.v.z * age) });
    px(ctx, q.x, q.y, k > 0.5 ? WHITE : SPARKS[1], k);
  }
  for (let i = 0; i < 3; i += 1) {
    const age = (t * 10 + i * 0.37) % 1;
    smokePuff(ctx, project, { x: tip.x + N(t, 3, 71 + i) * 1.5, y: tip.y, z: tip.z + age * 4 }, 1 - age, 1 + age, [C[4], C[5]], { aMul: 0.35 });
  }
}

/** The pop: white flash, flare, light pool, sparks and grit (upstream the POP beat). */
function drawPop(ctx, project, t, site, seed) {
  const u = t - POP;
  if (u < 0) return;
  const debris = popDebrisOf(site, seed);
  for (const spark of debris.sparks) {
    const age = t - POP;
    if (age > spark.life) continue;
    const k = 1 - age / spark.life;
    const q = projectWorld(project, { x: spark.p.x + spark.v.x * age, y: spark.p.y + spark.v.y * age, z: Math.max(0.4, spark.p.z + spark.v.z * age) });
    px(ctx, q.x, q.y, k > 0.5 ? WHITE : SPARKS[1], k);
  }
  for (const g of debris.grit) {
    const age = t - POP;
    if (age > g.life) continue;
    const k = 1 - age / g.life;
    const q = projectWorld(project, { x: g.p.x + g.v.x * age, y: g.p.y + g.v.y * age, z: Math.max(0.3, g.p.z + g.v.z * age) });
    style(ctx, g.col, k);
    ctx.fillRect(Math.round(q.x), Math.round(q.y), g.size, 1);
  }
  if (u < 0.067) {
    const k = 1 - u / 0.067;
    disc(ctx, projectWorld(project, { x: site.x, y: site.y, z: 4 }).x, projectWorld(project, { x: site.x, y: site.y, z: 4 }).y, 6.5, C[5], k);
    flashBurst(ctx, project, { x: site.x, y: site.y, z: 4 }, 8 + 6 * (1 - k), [C[2], C[3], C[4], C[5], C[6], WHITE, WHITE], { alpha: k, white: 0.9 });
  }
  // the pop's flare
  if (u < 0.16) {
    const k = 1 - u / 0.16;
    const p = projectWorld(project, { x: site.x, y: site.y, z: 5 });
    for (let i = 0; i < 8; i += 1) {
      const a = (i * TAU) / 8;
      const len = 22 * k * (i % 2 ? 0.55 : 1);
      px(ctx, p.x + Math.cos(a) * len, p.y + Math.sin(a) * len, C[6], k);
      px(ctx, p.x + Math.cos(a) * len * 0.6, p.y + Math.sin(a) * len * 0.6, C[5], k);
    }
  }
  // the fuse's little flame dies last
  if (u < 0.35) {
    const k = 1 - u / 0.35;
    flameTongue(ctx, project, {
      site,
      h: 2 + 4 * k,
      w: 1.4 + k,
      N,
      t,
      seed,
      i: 11,
      H: [WHITE, SPARKS[0], SPARKS[1], SPARKS[2], SPARKS[3], C[2]],
      layers: [
        [1, 1, 1],
        [0.6, 0.7, 2],
      ],
    });
  }
}

/** The late wisps drifting off. */
function drawWisps(ctx, project, t, site, seed) {
  for (const wisp of wispsOf(site, seed)) {
    const age = t - wisp.born;
    if (age < 0 || age > wisp.life) continue;
    const k = 1 - age / wisp.life;
    const p = projectWorld(project, { x: wisp.x + wisp.vx * age, y: wisp.y, z: Math.max(0.8, wisp.z + wisp.vz * age) });
    smokePuff(ctx, project, { x: wisp.x + wisp.vx * age, y: wisp.y, z: Math.max(0.8, wisp.z + wisp.vz * age) }, k, wisp.size * (0.7 + age * 0.6), [C[4], C[5]], { aMul: 0.45 });
    px(ctx, p.x, p.y, C[5], 0.3 * k);
  }
}

// ---- sample contract --------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number;y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = siteOf(options);
  const canister = canisterOf(options);
  const groundPoint = { x: site.x, y: site.y };
  const items = [];

  // ---- ground layer: the wide smoke footprint, the pop's light pool and the settling stain -------------
  items.push(
    groundItem("smoke-bomb-ground", groundPoint, (ctx, project) => {
      const grow = smooth(POP, POP + 1.2, time);
      const fade = 1 - smooth(DURATION - 1.2, DURATION - 0.04, time);
      if (grow > 0.01) {
        groundDisc(ctx, project, site, footprintRadius(time), {
          step: 3,
          alphaAt: (u, wx, wy) => {
            const n = N(time, 5, 31);
            return 0.34 * grow * fade * (1 - u) * (1 - u) * (0.8 + 0.4 * n);
          },
          colorAt: (u) => (u < 0.55 ? C[2] : C[1]),
        });
      }
      // the pop's own light pool
      const pool = 1 - smooth(POP, POP + 0.35, time);
      if (pool > 0.01) {
        groundLightPool(ctx, project, site, 30, C[6], 0.45 * pool);
        groundDisc(ctx, project, site, 8 + 6 * (1 - pool), { step: 2, alphaAt: (u) => pool * (1 - u), colorAt: () => WHITE });
      }
      // the canister's shadow while it is still in the air / on the floor
      const p = canister.at(time);
      const shadowR = Math.max(1, Math.round(R0 * 1.3 * (1 - p.z / (DROP_Z + 1))));
      groundDisc(ctx, project, { x: p.x, y: p.y }, shadowR, {
        step: 2,
        alphaAt: (u) => 0.3 * (1 - u) * (1 - u),
        colorAt: () => "#000000",
      });
    }),
  );

  // ---- world layer: the canister + fuse (before the pop) and the smoke cloud -------------------------
  items.push(worldItem("smoke-bomb-canister", groundPoint, (ctx, project) => {
    drawCanister(ctx, project, time, canister, time < POP);
    drawFuse(ctx, project, time, canister, seed);
  }));
  if (time >= POP - 0.01) {
    // the cloud is split into ground-depth buckets so the host interleaves it with the actor correctly
    const lobes = lobesOf(site, seed);
    const buckets = Array.from({ length: BUCKETS }, () => []);
    for (const lobe of lobes) {
      const b = clamp(Math.floor(((lobe.depth + 1) / 2) * BUCKETS), 0, BUCKETS - 1);
      buckets[b].push(lobe);
    }
    for (let b = 0; b < BUCKETS; b += 1) {
      if (!buckets[b].length) continue;
      items.push(
        worldItem(`smoke-bomb-cloud-${b}`, { x: site.x, y: site.y - 8 + ((b + 0.5) / BUCKETS) * 16 }, (ctx, project) => {
          for (const lobe of buckets[b]) {
            const state = lobeStateAt(lobe, time, site);
            if (!state) continue;
            const a = Math.min(1, state.age / 0.05) * Math.pow(1 - state.thin, 1.4) * 0.97;
            if (a <= 0.01) continue;
            const p = projectWorld(project, { x: state.x, y: state.y, z: state.z });
            const shade = state.thin > 0.6 ? 1 : 0;
            smokeLobe(ctx, p.x, p.y, state.r, a, shade, lobe.kind === 2 ? 1 : 0);
          }
        }),
      );
    }
    items.push(worldItem("smoke-bomb-pop", groundPoint, (ctx, project) => drawPop(ctx, project, time, site, seed)));
    items.push(worldItem("smoke-bomb-wisps", groundPoint, (ctx, project) => drawWisps(ctx, project, time, site, seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx explosions/smoke-bomb, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "ground",
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    hitTime: HIT_T,
    pop: POP,
    ballRadius: R0,
    dropHeight: DROP_Z,
    gravity: GRAV,
    lobes: N_LOBES,
    thin0: THIN0,
    thin1: THIN1,
    buckets: BUCKETS,
    duration: DURATION,
  }),
  siteOf,
  canisterOf,
  lobesOf,
  lobeStateAt,
  liveLobesOf,
  maxLobeZAt,
  thinAt,
  footprintRadius,
  fuseSparksOf,
  popDebrisOf,
  wispsOf,
  palette: C,
});