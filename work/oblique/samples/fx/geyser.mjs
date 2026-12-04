// Sample — Pixelfx water/geyser, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/water/geyser.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: the
// pool heaves and burbles faster and faster, then blasts a white column of water skyward with a churning foam
// head; it rains back down in drops and steam, slumps and sputters out — one-shot, 5 s.
//
// Oblique rebuild: the pool is a projected ground-plane disc at a fixed world site (expanding and shrinking by
// the upstream `poolR/poolK` beat table); the heave is a low world-z water mound; the column is world-z rows with
// a white core banded out to blue edges; the foam head is 12 billows orbiting the top in world depth (near/far
// halves drawn around the column), and the rain is closed-form 3D ballistic drops that plink and ring where they
// land in the pool. Every particle is born at a fixed one-shot time, so jump-to-time is exact and the tail is
// cleared before `duration`.

import {
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  lightHalo,
  mixHex,
  onceClock,
  onceNoise,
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
import * as original from "../vendor/pixelfx/src/fx/water/geyser.js";

export const id = "geyser";
export const name = "间歇泉";
export const referenceEffectId = "pixelfx:water/geyser";
export const duration = 5.0;
export const loop = false;
export const defaultSeed = 4;
export const description = "地面间歇泉：水潭先翻涌冒泡、喷出几股小水柱，随后炸起一道白色水柱与翻滚的泡沫水头，水珠成雨落回潭中、蒸汽弥散后渐熄，一次性 5s。";

export const keyframes = Object.freeze([
  { t: 0.5, label: "水潭翻涌冒泡" },
  { t: 1.0, label: "小水柱间歇喷出" },
  { t: 1.2, label: "主喷发炸起" },
  { t: 1.8, label: "泡沫水头翻卷" },
  { t: 2.7, label: "水柱塌落成雨" },
  { t: 3.6, label: "蒸汽与残泡" },
]);

const DUR = duration;
const HMAX = 100; // upstream `height: 100`
const G = 820;
const ERUPT = 1.15;
const FALL = 2.6;
const GONE = 3.3;
const V0 = Math.sqrt(2 * G * HMAX);
const SPURTS = [
  [0.46, 7],
  [0.72, 12],
  [0.92, 9],
  [1.04, 15],
  [GONE + 0.15, 15],
  [GONE + 0.55, 8],
];
const SITE_OFFSET = Object.freeze({ x: 50, y: 6 });

export function geyserSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#061c33", "#0a3358", "#0f5580", "#1878a8", "#2fa3c8", "#62c9e0", "#a8ecf0", "#e8ffff"];

/** Height of the column at one-shot time t (upstream `top(tt)`). */
export function topAt(t) {
  if (t < ERUPT || t > GONE) return 0;
  return HMAX * ease.outCubic(clamp((t - ERUPT) / 0.3)) * (0.93 + 0.07 * onceNoise(t * 2.2, 1, 4)) * (1 - ease.inQuad(clamp((t - FALL) / (GONE - FALL))));
}

/** Strength of the churning foam head (upstream `head(tt)`). */
export function headAt(t) {
  return smooth(ERUPT + 0.08, ERUPT + 0.3, t) * (1 - smooth(FALL + 0.1, FALL + 0.45, t));
}

/** Small spurts while it builds and sputters as it dies: [time, height] table, in world z. */
export function spurtAt(t) {
  let h = 0;
  for (const [s0, hs] of SPURTS) h = Math.max(h, hs * Math.sin(Math.PI * clamp((t - s0) / 0.2)));
  return h;
}

export const poolRadiusAt = (t) => (12 + 7 * smooth(0, 1, t) + 15 * ease.outCubic(clamp((t - ERUPT) / 1.2))) * (1 - 0.25 * smooth(GONE, 4.6, t));
export const poolStrengthAt = (t) => smooth(0, 0.2, t) * (1 - smooth(4.0, 4.85, t));

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = {
    seed,
    C,
    GLOW: mixHex(C[5], "#ffffff", 0.3),
    drops: dropsOf(seed),
    mist: mistOf(seed),
    foam: foamOf(seed),
    bubbles: bubblesOf(seed),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

// ---- one-shot particle tables --------------------------------------------------------------------

const DROP_COUNT = 210;
function dropsOf(seed) {
  return tabulate(seed, DROP_COUNT, 400, (r, i) => {
    const kind = i < 60 ? "blast" : i < 130 ? "rain" : i < 175 ? "collapse" : "spurt";
    const born =
      kind === "blast" ? ERUPT + r.range(0, 0.12) : kind === "rain" ? ERUPT + 0.15 + r.range(0, FALL - ERUPT + 0.2) : kind === "collapse" ? FALL + 0.12 + r.range(0, 0.25) : SPURTS[Math.floor(r.range(0, SPURTS.length))][0] + 0.05;
    const a = r.range(0, TAU);
    const v = r.range(10, 60);
    const h0 = kind === "blast" ? r.range(2, 10) : kind === "rain" ? Math.max(4, topAt(born) + r.range(-8, 3)) : kind === "collapse" ? Math.max(4, topAt(born) + r.range(-8, 4)) : r.range(4, 15);
    const vh = kind === "blast" ? r.range(180, 400) : kind === "collapse" ? r.range(-40, 60) : r.range(-40, 60);
    return { i, kind, born, x0: Math.cos(a) * (kind === "blast" ? 3 : r.range(0, 9)), z0: Math.sin(a) * (kind === "blast" ? 3 : r.range(0, 9)), h0, vx: Math.cos(a) * v * 0.12, vz: Math.sin(a) * v * 0.12, vh, size: r.chance(0.15) ? 3 : r.chance(0.35) ? 2 : 1 };
  });
}

/** Closed-form flight state of one drop; `landed` is true after its floor contact. */
export function dropAt(drop, t) {
  const age = t - drop.born;
  if (age < 0) return null;
  const z = drop.h0 + drop.vh * age - 0.5 * G * age * age;
  const landAge = (drop.vh + Math.sqrt(Math.max(0, drop.vh * drop.vh + 2 * G * drop.h0))) / G;
  return {
    age,
    landAge,
    landed: age >= landAge,
    since: age - landAge,
    x: drop.x0 + drop.vx * age,
    y: drop.z0 + drop.vz * age,
    z,
  };
}

const MIST_COUNT = 46;
function mistOf(seed) {
  return tabulate(seed, MIST_COUNT, 410, (r, i) => {
    const kind = i < 14 ? "build" : i < 30 ? "hold" : i < 40 ? "foot" : "tail";
    const born = kind === "build" ? r.range(0.1, ERUPT) : kind === "hold" ? ERUPT + r.range(0.1, FALL - ERUPT) : kind === "foot" ? ERUPT + r.range(0, GONE - ERUPT) : GONE + r.range(0, 0.6);
    return { i, kind, born, life: Math.min(r.range(0.8, 1.5), 4.7 - born), x: r.range(-8, 8), z: r.range(1, 9), vx: r.range(-24, 24), vz: r.range(-12, 12), up: r.range(4, 20), size: r.range(3, 6) };
  });
}

const FOAM_COUNT = 12;
function foamOf(seed) {
  return Array.from({ length: FOAM_COUNT }, (_, i) => ({ i, radius: 2 + 7 * rand(seed, i, 2), phase: rand(seed, i, 3), wob: 3 + 4 * rand(seed, i, 4) }));
}

const BUBBLE_COUNT = 34;
function bubblesOf(seed) {
  return tabulate(seed, BUBBLE_COUNT, 420, (r) => ({ born: r.range(0, ERUPT), life: r.range(0.3, 0.9), a: r.range(0, TAU), rad: r.range(0, 8), size: r.range(1, 2.2) }));
}

// ---- drawing -------------------------------------------------------------------------------------

function drawPool(ctx, project, site, t, table) {
  const C = table.C;
  const pr = poolRadiusAt(t);
  const pk = poolStrengthAt(t);
  if (pk > 0) {
    groundDisc(ctx, project, site, pr, {
      step: 1.5,
      alphaAt: (u, wx, wy) => 0.6 * pk * Math.min(1, (1 - u) * 4),
      colorAt: (u, wx, wy) => (wx * wx + wy * wy < pr * pr * 0.15 ? C[2] : C[1]),
    });
    // the lit far rim
    for (let i = 0; i <= 32; i++) {
      const a = Math.PI + (i / 32) * Math.PI;
      const p = project({ x: site.x + Math.cos(a) * pr, y: site.y + Math.sin(a) * pr, z: 0.2 });
      px(ctx, p.x, p.y, C[4], 0.8 * pk);
    }
  }
  // the eruption's ground ring
  const u = (t - ERUPT) / 0.4;
  if (u > 0 && u < 1) {
    groundRing(ctx, project, site, { z: 0.3, radius: 6 + 42 * ease.outCubic(u), thickness: 2, color: C[5], alpha: 1.5 * (1 - u) });
    groundRing(ctx, project, site, { z: 0.3, radius: 4 + 34 * ease.outCubic(u), thickness: 1, color: C[4], alpha: 1.1 * (1 - u) });
  }
  // rings where the drops land
  for (const drop of table.drops) {
    const st = dropAt(drop, t);
    if (!st || !st.landed || st.since > 0.3 || drop.size < 2) continue;
    const inPool = Math.hypot(st.x, st.y) < pr;
    groundRing(ctx, project, { x: site.x + st.x, y: site.y + st.y }, { z: 0.4, radius: 1.5 + st.since * 10, thickness: 1, color: inPool ? C[5] : C[4], alpha: 0.9 * (1 - st.since / 0.3) });
  }
  // the heaving water mound while it builds
  if (t < ERUPT + 0.05) {
    const k = clamp(t / ERUPT, 0, 1);
    const beat = Math.max(0, Math.sin(t * (8 + 18 * k * k))) ** 3;
    const rd = 4 + 3.5 * k + 1.5 * beat;
    const hd = 1.5 + 3 * k + 3 * beat;
    for (let x = -Math.floor(rd); x <= Math.floor(rd); x++) {
      for (let z = 0; z <= hd; z += 0.6) {
        const d = (x / rd) ** 2 + (z / hd) ** 2;
        if (d > 1) continue;
        const p = project({ x: site.x + x, y: site.y, z });
        const lit = -x / rd * 0.7 - z / hd * 0.7;
        px(ctx, p.x, p.y, d > 0.68 ? (lit > 0.3 ? "#ffffff" : lit > -0.15 ? C[6] : C[4]) : lit > 0.55 ? C[6] : lit > 0.12 ? C[5] : lit > -0.3 ? C[4] : C[3]);
      }
    }
    glowPx(ctx, project({ x: site.x, y: site.y, z: 2 }).x, project({ x: site.x, y: site.y, z: 2 }).y, 16 + 16 * k + 8 * beat, C[5], 0.06 + 0.12 * k + 0.12 * beat);
  }
  // bubbles bursting on the heaving pool while it builds
  for (const bubble of table.bubbles) {
    const age = t - bubble.born;
    if (age < 0 || age >= bubble.life) continue;
    const k = age / bubble.life;
    const p = project({ x: site.x + Math.cos(bubble.a) * bubble.rad, y: site.y + Math.sin(bubble.a) * bubble.rad, z: 1 + k * 2 });
    groundRing(ctx, project, { x: site.x + Math.cos(bubble.a) * bubble.rad, y: site.y + Math.sin(bubble.a) * bubble.rad }, { z: 0.5, radius: bubble.size * (1 + k * 3), thickness: 1, color: C[6], alpha: 0.8 * (1 - k) });
    px(ctx, p.x, p.y, "#ffffff", 0.8 * (1 - k));
  }
}

function drawColumn(ctx, project, site, t, table) {
  const C = table.C;
  const H = topAt(t);
  const thin = smooth(ERUPT, ERUPT + 0.12, t) * (1 - 0.55 * smooth(FALL, GONE, t));
  // small spurts while building / sputtering
  const sp = spurtAt(t);
  if (sp > 1 && H < 1) {
    const rows = Math.round(sp / 0.8);
    for (let r = 0; r <= rows; r++) {
      const z = (r / rows) * sp;
      const w = 1 + 0.8 * (1 - z / sp);
      const p = project({ x: site.x, y: site.y, z });
      for (let i = -Math.round(w); i <= Math.round(w); i++) px(ctx, p.x + i, p.y, i < -0.3 ? C[6] : Math.abs(i) < 0.5 ? "#ffffff" : C[5]);
    }
    const top = project({ x: site.x, y: site.y, z: sp });
    px(ctx, top.x, top.y, C[6]);
    px(ctx, top.x, top.y - 1, "#ffffff");
    glowPx(ctx, top.x, top.y, 8, C[5], 0.3);
  }
  if (H < 1 || thin <= 0) return;
  const rows = Math.round(H / 0.8);
  for (let r = 0; r <= rows; r++) {
    const z = (r / rows) * H;
    const v = z / H;
    const sway = onceNoise(t * 1.6 + z * 0.025, 1, table.seed + 5) * 2.5 * v;
    const rag = onceNoise(z * 0.2 - t * 11 + (r % 2 ? 3 : 7), 1, table.seed + 6) * (0.5 + 1.8 * v);
    const w = (3.6 + 7.5 * Math.pow(v, 1.8)) * thin + rag;
    const p = project({ x: site.x, y: site.y, z });
    const tau = (V0 - Math.sqrt(Math.max(0, V0 * V0 - 2 * G * Math.min(z, HMAX * 0.96)))) / G;
    for (let x = -Math.ceil(w); x <= Math.ceil(w); x++) {
      const q = (x - sway) / Math.max(1, w);
      if (Math.abs(q) > 1) continue;
      const streak = onceNoise(Math.floor(x) * 1.618 + 0.3 - (tau - t) * 14, 1, table.seed);
      const body = onceNoise(Math.floor((x + 40) / 2) * 2.3 - (tau - t) * 5, 1, table.seed + 1);
      let lvl = Math.abs(q) < 0.42 ? 0 : Math.abs(q) < 0.7 ? 1 : Math.abs(q) < 0.9 ? 2 : 3;
      if (q > 0.38) lvl += 1;
      if (streak > 0.28) lvl -= 1;
      if (body < -0.4) lvl += 1;
      px(ctx, p.x + x, p.y, ["#ffffff", C[6], C[5], C[4], C[3]][clamp(lvl, 0, 4)]);
    }
  }
  lightHalo(ctx, project, { x: site.x, y: site.y, z: H * 0.5 }, 20 + 8 * thin, C[5], 0.14 * thin);
}

function drawFoamHead(ctx, project, site, t, table, back) {
  const H = topAt(t);
  const hk = headAt(t);
  if (hk <= 0.01 || H < 4) return;
  const C = table.C;
  for (const foam of table.foam) {
    const a = (foam.i / FOAM_COUNT) * TAU + t * (foam.i % 2 ? 1.3 : -1.1);
    const zSign = Math.sin(a);
    if (zSign < 0 !== back) continue;
    const rho = foam.radius * hk;
    const x = Math.cos(a) * rho * 1.25 + onceNoise(t * 3 + foam.i, 1, table.seed + 8) * 2.5;
    const z = H + zSign * rho * 0.45 + (rho / 10) * 4 - 4 * (1 - rho / (10 * hk)) + onceNoise(t * 3 + foam.i + 50, 1, table.seed + 9) * 2.5;
    const r = (2 + 2.6 * rand(table.seed, foam.i, 2) + 0.7 * Math.sin(t * 7 + foam.i)) * hk;
    const p = project({ x: site.x + x, y: site.y, z: Math.max(1, z) });
    if (back) {
      disc(ctx, p.x, p.y, r, C[1], 0.7);
    } else {
      disc(ctx, p.x + r * 0.15, p.y + r * 0.25, r, C[4], 1);
      disc(ctx, p.x, p.y, r * 0.82, rho > 6 * hk ? C[5] : C[6], 1);
      disc(ctx, p.x - r * 0.25, p.y - r * 0.3, r * 0.5, "#ffffff", 1);
    }
  }
  if (!back) lightHalo(ctx, project, { x: site.x, y: site.y, z: H + 2 }, 24, C[5], 0.3 * hk);
}

function drawMist(ctx, project, site, t, table, front) {
  const C = table.C;
  for (const m of table.mist) {
    const age = t - m.born;
    if (age < 0 || age >= m.life) continue;
    const isFront = m.i % 2 === 0;
    if (isFront !== front) continue;
    const k = age / m.life;
    const x = m.x + m.vx * age;
    const y = m.z + m.vz * age;
    const z = (m.kind === "build" ? 2 : m.kind === "tail" ? 8 : 14) + m.up * age;
    const p = project({ x: site.x + x, y: site.y + y, z });
    const r = m.size * (0.6 + k * 0.8);
    disc(ctx, p.x, p.y, r, m.kind === "build" ? C[4] : C[5], 0.13 * (1 - k));
    if (k < 0.5) px(ctx, p.x - r * 0.3, p.y - r * 0.3, "#ffffff", 0.2 * (1 - k));
  }
}

function drawDrops(ctx, project, site, t, table, front) {
  const C = table.C;
  for (const drop of table.drops) {
    const st = dropAt(drop, t);
    if (!st) continue;
    if (drop.born > ERUPT && drop.i % 2 === 0 !== front) continue;
    const inPool = Math.hypot(st.x, st.y) < poolRadiusAt(t);
    if (!st.landed) {
      const p = project({ x: site.x + st.x, y: site.y + st.y, z: Math.max(0, st.z) });
      const vy = drop.vh - G * st.age;
      const stretch = clamp(1 + Math.abs(vy) * 0.01, 1, 4);
      px(ctx, p.x, p.y, drop.size > 1 ? "#ffffff" : C[6]);
      if (drop.size >= 2) {
        px(ctx, p.x, p.y - 1, C[6]);
        px(ctx, p.x, p.y - stretch, "#ffffff");
      }
      if (drop.size >= 3) {
        glowPx(ctx, p.x, p.y, 4, C[5], 0.3);
      }
    } else if (st.since < 0.14 && inPool) {
      const p = project({ x: site.x + st.x, y: site.y + st.y, z: 0.3 });
      px(ctx, p.x, p.y, st.since < 0.05 ? "#ffffff" : C[6]);
      if (drop.size >= 2) px(ctx, p.x, p.y - 1 - 3 * (1 - st.since / 0.14), C[6]);
      glowPx(ctx, p.x, p.y, 4, C[5], 0.25 * (1 - st.since / 0.14));
    }
    void C;
  }
}

function drawLight(ctx, project, site, t, table) {
  const H = topAt(t);
  const hk = headAt(t);
  if (H > 1) lightHalo(ctx, project, { x: site.x, y: site.y, z: H * 0.6 }, 30, table.C[4], 0.2);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 3 }, 38, table.C[4], 0.2 * Math.max(hk, 0.3 * clamp(t / ERUPT) * (t < ERUPT ? 1 : 0)));
  // the blast's white flash
  const f = (t - ERUPT) / 0.07;
  if (f >= 0 && f < 1) {
    const p = project({ x: site.x, y: site.y, z: 4 });
    disc(ctx, p.x, p.y, 7 * (1 - f * 0.4), "#ffffff", 0.9);
  }
}

export function frameAt(t, options = {}) {
  const clock = onceClock(t, DUR);
  if (!clock) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = geyserSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const time = clock.time;
  return [
    groundItem("geyser-pool", groundPoint, (ctx, project) => drawPool(ctx, project, site, time, table)),
    worldItem("geyser-back", groundPoint, (ctx, project) => {
      drawFoamHead(ctx, project, site, time, table, true);
      drawMist(ctx, project, site, time, table, false);
    }),
    worldItem("geyser-column", groundPoint, (ctx, project) => drawColumn(ctx, project, site, time, table)),
    worldItem("geyser-front", groundPoint, (ctx, project) => {
      drawFoamHead(ctx, project, site, time, table, false);
      drawDrops(ctx, project, site, time, table, true);
      drawDrops(ctx, project, site, time, table, false);
      drawMist(ctx, project, site, time, table, true);
    }),
    worldItem("geyser-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, time, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: false, erupt: ERUPT, fall: FALL, gone: GONE, maxHeight: HMAX, gravity: G, siteOffset: SITE_OFFSET }),
  geyserSiteOf,
  topAt,
  headAt,
  spurtAt,
  poolRadiusAt,
  poolStrengthAt,
  dropAt,
  tablesFor,
  spurts: SPURTS,
  particles: Object.freeze({ drops: DROP_COUNT, mist: MIST_COUNT, foam: FOAM_COUNT, bubbles: BUBBLE_COUNT }),
});