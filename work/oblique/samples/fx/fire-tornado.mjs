// Sample — Pixelfx fire/tornado, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/fire/fire-tornado.js` at 5294518c (vendored + PROVENANCE.md). Beats kept:
// a spinning funnel of fire narrow at the foot and flaring at the top, spiral bands turning up its surface,
// licks flung off its sides, a ring of flame whirling at its foot, embers orbiting in and out of view, smoke
// spiralling off the top and a warm pool on the ground — a seamless 2 s loop.
//
// Oblique rebuild: the funnel is a vertical vortex at a fixed world site; every surface point is authored as a
// world (x, y, z) row — the spine snakes in the ground plane and the radius is a function of world height, so the
// 45-degree camera sees a real funnel instead of a side-view silhouette. Embers orbit the spine in world depth:
// the half with depth < 0 is drawn before the column, the near half after it (true depth order inside the
// effect). The foot ring is projected onto the ground plane; the column's rotation is an integer number of
// turns per loop so the 2 s seam is exact.

import {
  clamp,
  disc,
  fitPalette,
  fireGlow,
  firePuff,
  flameTongue,
  glowPx,
  groundItem,
  groundLightPool,
  hotFirst,
  lightHalo,
  loopClock,
  makeR,
  mixHex,
  noiseFor,
  pnoise,
  propSite,
  px,
  sanitizeSeed,
  smokePuff,
  sparkStreak,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/fire/fire-tornado.js";

export const id = "fire-tornado";
export const name = "火焰龙卷";
export const referenceEffectId = "pixelfx:fire/fire-tornado";
export const duration = 2.0;
export const loop = true;
export const defaultSeed = 4;
export const description = "世界坐标里的火旋涡：贴地窄、向上张开的漏斗，旋转的火带沿柱身上爬、侧面甩出火团，脚下一圈旋转的火舌，余烬绕柱进出前后景，2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "火舌绕脚旋转" },
  { t: 0.52, label: "火带上爬" },
  { t: 0.9, label: "侧面甩出火团" },
  { t: 1.28, label: "余烬绕柱逆行" },
  { t: 1.68, label: "顶部烟旋" },
  { t: 1.94, label: "循环接缝" },
]);

const DUR = duration;
const HEIGHT = 80; // upstream `height: 80`
const SPIN_TURNS = 3; // upstream SPIN
const SITE_OFFSET = Object.freeze({ x: 58, y: 2 });

export function tornadoSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const LAYERS = [[1, 1, 6], [0.76, 0.86, 4], [0.54, 0.68, 2], [0.3, 0.42, 0]];
const BACK_LAYERS = [[1, 1, 7], [0.76, 0.86, 5], [0.54, 0.68, 3], [0.3, 0.42, 2]];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const F = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 9);
  const H = hotFirst(F);
  tables = {
    seed,
    F,
    H,
    N: noiseFor(DUR),
    GLOW: fireGlow(H),
    SMOKE: [mixHex("#3a3340", H[6], 0.3), mixHex("#5b5566", H[5], 0.2)],
    EMBER_COLS: [H[1], H[2], H[4], H[6]],
    orbiters: orbitersOf(seed),
    flung: flungOf(seed),
    smoke: smokeOf(seed),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

// ---- funnel geometry (pure functions of phase + world height) ------------------------------------

/** Radius of the funnel at normalised height v (0 foot, 1 rim): 3.5 -> 18.5 world units. */
export const radiusAt = (v) => 3.5 + 15 * Math.pow(clamp(v, 0, 1), 1.35);

/** Spine offset in the ground plane at normalised height v; two integer-frequency snaking terms. */
export function spineAt(phase, v) {
  return 3.2 * Math.sin(v * 4.2 - phase * TAU * 2) * v + 2 * Math.sin(phase * TAU) * v;
}

/** Surface rotation at normalised height v (integer turns per loop, twisted up the column). */
export const spinAt = (phase, v) => phase * TAU * SPIN_TURNS + v * 5.5;

// ---- particle tables -----------------------------------------------------------------------------

const ORBIT_COUNT = 30;
function orbitersOf(seed) {
  const out = [];
  for (let i = 0; i < ORBIT_COUNT; i++) {
    const r = makeR(seed, i, 500);
    out.push({ i, born: r.next(), v0: r.range(0.02, 0.7), rise: r.range(0.12, 0.3), a: r.range(0, TAU), w: r.range(4, 7), out: r.range(4, 12), life: r.range(1.2, 2.4), big: r.chance(0.2) });
  }
  return out;
}

/** One orbiter's world state at a phase: `front` is true for the near half of the orbit (drawn over the column). */
export function orbitState(phase, q) {
  const age = ((((phase - q.born) % 1) + 1) % 1) * DUR;
  if (age >= q.life) return null;
  const v = Math.min(1, q.v0 + q.rise * age);
  const radius = radiusAt(v) + q.out + age * 4;
  const a = q.a + q.w * age;
  return {
    age,
    k: 1 - age / q.life,
    v,
    x: spineAt(phase, v) + Math.cos(a) * radius,
    z: v * HEIGHT + Math.sin(a) * radius * 0.12,
    depth: Math.sin(a),
    radius,
    a,
  };
}

const FLUNG_COUNT = 70;
function flungOf(seed) {
  const out = [];
  for (let i = 0; i < FLUNG_COUNT; i++) {
    const r = makeR(seed, i, 200);
    out.push({ i, born: r.next(), v: r.range(0.05, 0.95), side: r.sign(), sp: r.range(20, 50), life: r.range(0.25, 0.5), size: r.range(1.4, 2.8), f: r.next() });
  }
  return out;
}

const SMOKE_COUNT = 20;
function smokeOf(seed) {
  const out = [];
  for (let i = 0; i < SMOKE_COUNT; i++) {
    const r = makeR(seed, i, 300);
    out.push({ i, born: r.next(), life: r.range(1.2, 2), s: r.range(2.5, 4), vy: r.range(12, 22), a: r.range(0, TAU) });
  }
  return out;
}

const loopAge = (phase, born, life) => {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
};

// ---- drawing -------------------------------------------------------------------------------------

function drawGround(ctx, project, site, phase, table) {
  groundLightPool(ctx, project, site, 34, table.GLOW, 0.32, 3);
  groundLightPool(ctx, project, site, 16, table.F[3], 0.16, 2);
  // a scorched footprint ring
  const ring = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU + phase * TAU;
    const r = 15 + 2 * table.N(phase * DUR, 2, table.seed + i);
    ring.push(project({ x: site.x + Math.cos(a) * r, y: site.y + Math.sin(a) * r, z: 0 }));
  }
  for (let i = 0; i < ring.length; i++) px(ctx, ring[i].x, ring[i].y, table.F[1], 0.5);
}

function drawFootRing(ctx, project, site, phase, table, front) {
  const t = phase * DUR;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + phase * TAU * 2;
    const near = Math.sin(a) >= 0;
    if (near !== front) continue;
    const r = 12 + 2 * table.N(t, 2, table.seed + i);
    const n = (table.seed * 3 + i) * 19;
    const h = (5 + 5 * (0.5 + 0.5 * table.N(t, 5, n + 1))) * (front ? 1 : 0.8);
    flameTongue(ctx, project, {
      site: { x: site.x + Math.cos(a) * r, y: site.y + Math.sin(a) * r },
      baseZ: 0,
      h,
      w: 1.6,
      sweep: Math.cos(a + Math.PI / 2) * 3,
      N: table.N,
      t,
      seed: table.seed,
      i: 12 + i,
      H: table.H,
      layers: front ? LAYERS : BACK_LAYERS,
    });
  }
}

function drawOrbiters(ctx, project, site, phase, table, front) {
  for (const q of table.orbiters) {
    const st = orbitState(phase, q);
    if (!st) continue;
    if (st.depth >= 0 !== front) continue;
    const p = project({ x: site.x + st.x, y: site.y, z: st.z });
    const c = st.k > 0.6 ? table.EMBER_COLS[0] : st.k > 0.3 ? table.EMBER_COLS[1] : table.EMBER_COLS[2];
    if (front) glowPx(ctx, p.x, p.y, 4, c, 0.4 * st.k);
    else glowPx(ctx, p.x, p.y, 3, c, 0.15 * st.k);
    px(ctx, p.x, p.y, c, 0.9 * st.k);
    px(ctx, p.x, p.y - 1, table.H[7], 0.6 * st.k);
  }
}

function drawColumn(ctx, project, site, phase, table) {
  const { H } = table;
  const t = phase * DUR;
  const fl = 0.85 + 0.15 * table.N(t, 7, table.seed + 1);
  const rows = Math.round((HEIGHT * 1.2) / 0.75);
  for (let r = 0; r <= rows; r++) {
    const z = (r / rows) * HEIGHT * 1.2;
    const v = z / HEIGHT;
    const vv = Math.min(1, v);
    const c = spineAt(phase, vv);
    const rad = radiusAt(vv) * (1 + 0.08 * table.N(t, 3, table.seed + 2, z * 0.1));
    const sp = spinAt(phase, v);
    const cut = clamp((v - 0.72) / 0.42, 0, 1);
    const lickL = 0.3 * Math.max(0, pnoise(-z * 0.22 + phase * 18, 18, table.seed + 3));
    const lickR = 0.3 * Math.max(0, pnoise(-z * 0.22 + phase * 18 + 9, 18, table.seed + 4));
    const lo = Math.floor(c - rad * 1.35);
    const hi = Math.ceil(c + rad * 1.35);
    for (let x = lo; x <= hi; x++) {
      const dx = (x + 0.5 - c) / rad;
      const edge = 1 + (dx < 0 ? lickL : lickR);
      if (Math.abs(dx) > edge) continue;
      const th = Math.asin(clamp(dx, -1, 1));
      const depth = Math.cos(th);
      const tear = 0.18 * pnoise(z * 0.45 + dx * 2 - phase * 30, 30, table.seed + 6);
      const band = 0.5 + 0.5 * Math.sin((th + sp + tear) * 3);
      const streak = band * band * band;
      if (cut > 0 && band < 0.35 + cut * 0.6 + 0.1 * pnoise(x * 0.7 + phase * 20, 20, table.seed + 5)) continue;
      let heat = 0.22 + 0.36 * depth + 0.5 * streak - 0.22 * vv + 0.1 * (1 - vv) - 0.25 * cut;
      if (Math.abs(dx) > 1) heat = 0.3 - (Math.abs(dx) - 1) * 1.5;
      heat *= fl;
      const col = heat > 0.95 ? H[0] : heat > 0.82 ? H[1] : heat > 0.7 ? H[2] : heat > 0.58 ? H[3] : heat > 0.46 ? H[4] : heat > 0.34 ? H[5] : heat > 0.2 ? H[6] : H[7];
      const p = project({ x: site.x + x, y: site.y, z });
      px(ctx, p.x, p.y, col);
    }
    if (r % 10 === 0 && v <= 1) {
      const p = project({ x: site.x + c, y: site.y, z });
      glowPx(ctx, p.x, p.y, rad * 2 + 6, table.GLOW, 0.2 * fl);
    }
  }
}

function drawFlung(ctx, project, site, phase, table) {
  const { H, SMOKE } = table;
  const t = phase * DUR;
  for (const q of table.flung) {
    const age = loopAge(phase, q.born, q.life);
    if (age === null) continue;
    const spawnPhase = phase - age / DUR;
    const x0 = spineAt(spawnPhase, q.v) + q.side * radiusAt(q.v);
    const z0 = q.v * HEIGHT;
    const e = 1 - Math.exp(-3 * age);
    const x = x0 + ((q.side * q.sp * e) / 3) * 1.6;
    const z = z0 + ((q.sp * 0.6 * e) / 3) * 1.6 - 30 * age * age;
    firePuff(ctx, project, { x: site.x + x, y: site.y, z }, 1 - age / q.life, q.size, H, { tx: -q.side * 0.6, ty: -0.8 });
    void t;
    void SMOKE;
  }
  // smoke spiralling off the top
  for (const puff of table.smoke) {
    const age = loopAge(phase, puff.born, puff.life);
    if (age === null) continue;
    const radius = radiusAt(1) * (0.8 + age * 0.5);
    const a = puff.a + age * 3;
    const z = HEIGHT - 2 + puff.vy * age;
    smokePuff(ctx, project, { x: site.x + spineAt(phase - age / DUR, 1) + Math.cos(a) * radius, y: site.y + Math.sin(a) * radius * 0.25, z }, 1 - age / puff.life, puff.s, SMOKE);
  }
}

function drawLight(ctx, project, site, phase, table) {
  const t = phase * DUR;
  const fl = 0.85 + 0.15 * table.N(t, 7, table.seed + 1);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: HEIGHT * 0.5 }, 42, table.GLOW, 0.26 * fl);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 6 }, 14, table.F[2], 0.26 * fl);
  // sparks picked out along the column edge
  for (let i = 0; i < 4; i++) {
    const u = ((phase * 3 + i / 4) % 1) * HEIGHT;
    const p = project({ x: site.x + spineAt(phase, u / HEIGHT) + radiusAt(u / HEIGHT), y: site.y, z: u });
    if (Math.sin(phase * TAU * 8 + i) > 0.2) glowPx(ctx, p.x, p.y, 2, table.H[2], 0.3 * fl);
  }
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = tornadoSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("fire-tornado-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("fire-tornado-back", groundPoint, (ctx, project) => {
      drawOrbiters(ctx, project, site, phase, table, false);
      drawFootRing(ctx, project, site, phase, table, false);
    }),
    worldItem("fire-tornado-column", groundPoint, (ctx, project) => drawColumn(ctx, project, site, phase, table)),
    worldItem("fire-tornado-front", groundPoint, (ctx, project) => {
      drawFootRing(ctx, project, site, phase, table, true);
      drawOrbiters(ctx, project, site, phase, table, true);
      drawFlung(ctx, project, site, phase, table);
    }),
    worldItem("fire-tornado-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, height: HEIGHT, spinTurns: SPIN_TURNS, siteOffset: SITE_OFFSET }),
  tornadoSiteOf,
  radiusAt,
  spineAt,
  spinAt,
  orbitState,
  tablesFor,
  particles: Object.freeze({ orbiters: ORBIT_COUNT, flung: FLUNG_COUNT, smoke: SMOKE_COUNT }),
});