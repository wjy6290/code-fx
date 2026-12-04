// Sample — Pixelfx fire/flame-pillar, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/fire/flame-pillar.js` at 5294518c (vendored + PROVENANCE.md). Beats kept:
// the floor cracks and glows, then a column of fire erupts white-hot and roars, sheds flame and embers, and
// finally collapses into rolling smoke and settles into soot — one-shot, 5 s.
//
// Oblique rebuild: the cracks are authored as jagged polylines in the *ground plane* (world x/y) so they race
// outward across the floor rather than along a screen x-axis; the eruption is a vertical world-z column whose
// height/width follow the upstream beat table (ERUPT 0.55, RISE 0.12, FALL 1.95, GONE 2.45) with a crown of
// tongues at its top; shed flame, embers, sparks, rocks and collapsing smoke are closed-form particles born at
// fixed one-shot times, so any frame (including a rewind) is a pure function of t. `frameAt` returns [] at
// t >= duration (contract §1/§7).

import {
  bounceZ,
  clamp,
  disc,
  ease,
  fitPalette,
  fireGlow,
  firePuff,
  flameTongue,
  glowPx,
  groundItem,
  groundLightPool,
  hotFirst,
  lightHalo,
  linePx,
  makeR,
  mixHex,
  onceClock,
  onceNoise,
  propSite,
  px,
  ramp,
  rand,
  sanitizeSeed,
  smokePuff,
  smooth,
  tabulate,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/fire/flame-pillar.js";

export const id = "flame-pillar";
export const name = "火焰喷柱";
export const referenceEffectId = "pixelfx:fire/flame-pillar";
export const duration = 5.0;
export const loop = false;
export const defaultSeed = 5;
export const description = "地面裂开后喷出的火柱：裂缝先在地面蔓延发光，火柱白热爆发、喷出火屑与余烬，随后塌落成滚动的烟与焦痕，一次性 5s。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "地面裂缝发光" },
  { t: 0.6, label: "火柱喷发" },
  { t: 1.1, label: "白热咆哮" },
  { t: 1.95, label: "柱体塌落" },
  { t: 2.6, label: "滚动烟尘" },
  { t: 4.2, label: "焦痕沉降" },
]);

const DUR = duration;
const ERUPT = 0.55;
const RISE = 0.12;
const FALL = 1.95;
const GONE = 2.45;
const HMAX = 120; // world z height of the column (upstream `height: 140` at this design scale)
const BASE_W = 12; // world half width at the foot
const SITE_OFFSET = Object.freeze({ x: 44, y: 8 });

export function pillarSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const SOOT = "#0d0a12";
const OUTLINE = "#1a1422";

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const F = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 9);
  const H = hotFirst(F);
  const stone = ramp([original.meta.options?.stone ?? "#4a3f69", "#2a2238", "#6b5f8a", "#8a7fa8"], 4);
  tables = {
    seed,
    F,
    H,
    stone,
    GLOW: fireGlow(H),
    SMOKE: [mixHex("#3a3340", H[6], 0.28), mixHex("#5b5566", H[5], 0.2)],
    EMBER_COLS: [H[1], H[2], H[4], H[6]],
    cracks: cracksOf(seed),
    strands: strandOf(seed),
    shed: shedOf(seed),
    embers: embersOf(seed),
    sparks: sparksOf(seed),
    rocks: rocksOf(seed),
    smoke: smokeOf(seed),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Column height at one-shot time t (upstream `height()` beat table). */
export function heightAt(t) {
  if (t < ERUPT) return 0;
  if (t < ERUPT + RISE) return HMAX * ease.outCubic((t - ERUPT) / RISE);
  if (t < FALL) return HMAX * (1 + 0.05 * onceNoise(t * 3, 1, 5));
  return HMAX * (1 - ease.inQuad(clamp((t - FALL) / (GONE - FALL))));
}

/** Column half width at one-shot time t (upstream `width()`: flares at the foot, then narrows and dies). */
export function widthAt(t) {
  if (t < ERUPT) return 0;
  if (t < FALL) return BASE_W * (1 + 0.45 * Math.exp(-(t - ERUPT) * 7)) * (0.94 + 0.06 * onceNoise(t * 9, 1, 6));
  return BASE_W * (1 - smooth(FALL, GONE, t)) + 1.5 * (1 - smooth(GONE - 0.1, GONE, t));
}

/** Column heat 0..1 at one-shot time t. */
export function heatAt(t) {
  return smooth(0, ERUPT, t) * 0.75 + 0.25 * smooth(ERUPT - 0.05, ERUPT + 0.1, t) - smooth(GONE - 0.3, DUR - 0.6, t) * 1.05;
}

// ---- one-shot particle tables --------------------------------------------------------------------

function cracksOf(seed) {
  const r = makeR(seed, 1, 700);
  const cracks = [];
  const add = (x, y, a, len, t0, w) => {
    const pts = [{ x, y }];
    let ax = a;
    let px0 = x;
    let py0 = y;
    for (let d = 0; d < len; d += 2) {
      ax += r.range(-0.35, 0.35);
      px0 += Math.cos(ax) * 2;
      py0 += Math.sin(ax) * 1.2;
      pts.push({ x: px0, y: py0 });
    }
    cracks.push({ pts, t0, grow: r.range(0.22, 0.36), width: w });
    return pts;
  };
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + r.range(-0.25, 0.25);
    const pts = add(r.range(-1, 1), r.range(-1, 1), a, r.range(20, 40), r.range(0, 0.16), 1);
    if (pts.length > 8) {
      const j = 3 + r.int(0, pts.length - 6);
      add(pts[j].x, pts[j].y, a + r.sign() * r.range(0.5, 1), r.range(6, 14), 0.18 + r.range(0, 0.15), 0);
    }
  }
  return cracks;
}

function strandOf(seed) {
  const r = makeR(seed, 2, 710);
  return Array.from({ length: 7 }, () => ({ o: (r.next() - 0.5) * 1.4, w: 0.05 + r.next() * 0.06, f: 1 + r.next() * 2 }));
}

const SHED_COUNT = 130;
function shedOf(seed) {
  return tabulate(seed, SHED_COUNT, 720, (r) => ({
    born: ERUPT + r.range(0.08, GONE - ERUPT - 0.1),
    v: r.range(0.1, 0.95),
    side: r.sign(),
    sp: r.range(14, 42),
    life: r.range(0.25, 0.55),
    size: r.range(1.2, 3.2),
    f: r.next(),
  }));
}

const EMBER_COUNT = 32;
function embersOf(seed) {
  return tabulate(seed, EMBER_COUNT, 730, (r) => ({
    born: ERUPT + r.range(0, FALL - ERUPT),
    v: r.range(0.1, 1),
    side: r.next() < 0.5 ? -1 : 1,
    vx: r.range(-30, 30),
    vz: r.range(20, 60),
    life: r.range(0.7, 1.4),
    a: r.range(0, TAU),
    size: r.chance(0.25) ? 2 : 1,
  }));
}

const SPARK_COUNT = 70;
function sparksOf(seed) {
  return tabulate(seed, SPARK_COUNT, 740, (r) => {
    const a = -Math.PI / 2 + r.range(-1.1, 1.1);
    const sp = r.range(110, 260);
    return { born: ERUPT + r.range(0, 0.04), vx: Math.cos(a) * sp * 0.12, vz: Math.sin(a) * sp * 0.35 + r.range(40, 80), life: r.range(0.5, 1.1), size: r.chance(0.2) ? 2 : 1 };
  });
}

const ROCK_COUNT = 18;
function rocksOf(seed) {
  return tabulate(seed, ROCK_COUNT, 750, (r) => ({
    born: ERUPT,
    vx: r.range(-14, 14),
    vy: r.range(-9, 9),
    vz: r.range(40, 90),
    life: r.range(1.6, 2.4),
    size: r.int(1, 3),
    spin: r.range(-1, 1),
    a: r.range(0, TAU),
  }));
}

const SMOKE_COUNT = 46;
function smokeOf(seed) {
  return tabulate(seed, SMOKE_COUNT, 760, (r) => ({
    born: r.chance(0.35) ? ERUPT + r.range(0, 0.5) : FALL + r.range(0, GONE - FALL),
    v: r.range(0.3, 1),
    side: r.sign(),
    vx: r.range(8, 30),
    vz: r.range(6, 26),
    life: r.range(1.0, 2.0),
    size: r.range(2.6, 5.2),
    drift: r.range(-2, 2),
  }));
}

// ---- drawing -------------------------------------------------------------------------------------

function drawCracks(ctx, project, site, t, table) {
  const heat = heatAt(t);
  if (heat <= -0.05) return;
  for (const crack of table.cracks) {
    const n = Math.floor(crack.pts.length * clamp((t - crack.t0) / crack.grow));
    for (let i = 1; i < n; i++) {
      const u = i / crack.pts.length;
      const h = heat * (1 - 0.45 * u);
      const a = crack.pts[i - 1];
      const b = crack.pts[i];
      const p0 = project({ x: site.x + a.x, y: site.y + a.y, z: 0 });
      const p1 = project({ x: site.x + b.x, y: site.y + b.y, z: 0 });
      if (h < 0) {
        const alpha = 1 + h * 3;
        if (alpha > 0) linePx(ctx, p0.x, p0.y, p1.x, p1.y, SOOT, alpha * 0.7);
        continue;
      }
      const col = h > 0.85 ? table.H[1] : h > 0.65 ? table.H[2] : h > 0.45 ? table.H[4] : h > 0.25 ? table.H[5] : h > 0.1 ? table.H[6] : table.H[7];
      if (crack.width && i < crack.pts.length * 0.5 && h > 0.2) {
        linePx(ctx, p0.x, p0.y + 1, p1.x, p1.y + 1, h > 0.6 ? table.H[5] : table.H[6]);
        linePx(ctx, p0.x, p0.y - 1, p1.x, p1.y - 1, table.H[7]);
      }
      linePx(ctx, p0.x, p0.y, p1.x, p1.y, col);
      if (i % 2 === 0) glowPx(ctx, p1.x, p1.y, 3 + 5 * h, table.GLOW, 0.26 * h);
    }
  }
  if (heat > 0) groundLightPool(ctx, project, site, 34, table.GLOW, 0.32 * heat, 3);
}

function drawColumn(ctx, project, site, t, table) {
  const h = Math.max(0, heightAt(t));
  const w0 = widthAt(t);
  if (h < 1 || w0 < 0.3) return;
  const { H } = table;
  // a crown of tongues where the column breaks into the air, drawn first so the column flows up into them
  if (t < FALL + 0.25) {
    const k = clamp(w0 / BASE_W, 0, 1);
    for (let i = 0; i < 5; i++) {
      const n = (table.seed + i) * 17;
      const dx = (i - 2) * w0 * 0.4;
      const th = (12 + 12 * (0.5 + 0.5 * onceNoise(t * 3.3 + i, 1, n))) * k * (i === 2 ? 1.2 : i % 4 === 0 ? 0.6 : 0.9);
      flameTongue(ctx, project, {
        site,
        dx,
        baseZ: h - 5,
        h: th,
        w: 3.4 * k * (i % 4 === 0 ? 0.7 : 1),
        sweep: -dx * 0.3 + onceNoise(t * 2.2, 1, n + 1) * 3,
        N: (tt, rate, seed, off) => onceNoise(tt, rate, seed, off),
        t,
        seed: table.seed,
        i: 30 + i,
        H,
        layers: [[1, 1, 6], [0.76, 0.86, 4], [0.54, 0.68, 2], [0.3, 0.42, 0]],
      });
    }
  }
  const lvlC = [H[0], H[1], H[2], H[3], H[4], H[5], H[6], H[7]];
  const rows = Math.max(2, Math.round(h / 0.8));
  for (let r = 0; r <= rows; r++) {
    const z = (r / rows) * h;
    const v = z / h; // 0 at the foot, 1 at the crown (upstream v counts up)
    const cx = onceNoise(-z * 0.04 + t * 1.6, 1, table.seed + 2) * 1.6 * v;
    const foot = 1 + 0.7 * Math.max(0, 1 - z / 12) ** 2;
    const top = 1 - smooth(0.82, 1, v) * 0.7;
    const wl = w0 * foot * top * (1 + 0.65 * Math.max(0, onceNoise(z * 0.2 + t * 8, 1, table.seed + 3)) ** 1.5);
    const wr = w0 * foot * top * (1 + 0.65 * Math.max(0, onceNoise(z * 0.2 + t * 8, 1, table.seed + 4)) ** 1.5);
    const pulse = ((-z * 0.032 + t * 3.6) % 1 + 1) % 1 < 0.09 ? 1 : 0;
    const p = project({ x: site.x, y: site.y, z });
    for (let x = Math.floor(-Math.max(wl, wr) * 1.15); x <= Math.ceil(Math.max(wl, wr) * 1.15); x++) {
      const dx = x + 0.5 - cx;
      const q = Math.abs(dx) / (dx < 0 ? wl : wr);
      if (q > 1.15) continue;
      let lvl = q < 0.12 ? 0 : q < 0.26 ? 1 : q < 0.42 ? 2 : q < 0.56 ? 3 : q < 0.7 ? 4 : q < 0.84 ? 5 : q < 0.96 ? 6 : 7;
      for (const s of table.strands) {
        if (Math.abs(dx / w0 - s.o - 0.06 * Math.sin(t * s.f * 3 + s.o * 9)) < s.w) lvl = Math.max(0, lvl - 1);
      }
      lvl = Math.max(0, lvl - pulse);
      if (lvl === 7 && rand(x, Math.round(z), Math.floor(t * 20)) < 0.5) continue;
      px(ctx, p.x + x, p.y, lvlC[lvl]);
    }
    if (r % 12 === 0) glowPx(ctx, p.x + Math.round(cx), p.y, w0 * 2.2 + 6, table.GLOW, 0.26 * clamp(w0 / BASE_W));
  }
  lightHalo(ctx, project, { x: site.x, y: site.y, z: h * 0.45 }, 44, table.GLOW, 0.24 * clamp(w0 / BASE_W));
}

function shedFlame(ctx, project, site, t, table) {
  const { H, SMOKE } = table;
  for (const q of table.shed) {
    const age = t - q.born;
    if (age < 0 || age >= q.life) continue;
    const hb = Math.max(4, heightAt(q.born));
    const x0 = q.side * widthAt(q.born) * (0.7 + 0.4 * q.v);
    const z0 = (1 - q.v) * hb * 0.9 + 4;
    const e = 1 - Math.exp(-3 * age);
    const x = x0 + ((q.side * q.sp * e) / 3) * 1.4;
    const z = z0 + ((q.sp * 0.5 * e) / 3) * 1.4 - 45 * age * age;
    firePuff(ctx, project, { x: site.x + x, y: site.y, z }, 1 - age / q.life, q.size, H, { tx: -q.side * 0.6, ty: -0.8 });
    if (age > q.life * 0.7) smokePuff(ctx, project, { x: site.x + x, y: site.y, z }, 1 - age / q.life, q.size * 0.6, SMOKE);
  }
  for (const e of table.embers) {
    const age = t - e.born;
    if (age < 0 || age >= e.life) continue;
    const hb = heightAt(e.born);
    const z = (1 - e.v) * Math.max(4, hb) * 0.75 + e.vz * age - 60 * age * age;
    const p = project({ x: site.x + e.side * widthAt(e.born) * 0.8 + e.vx * age, y: site.y, z: Math.max(0, z) });
    const k = 1 - age / e.life;
    if (k < 0.25 && Math.sin(age * 40 + e.a) < 0) continue;
    px(ctx, p.x, p.y, k > 0.6 ? table.EMBER_COLS[0] : k > 0.3 ? table.EMBER_COLS[1] : table.EMBER_COLS[2]);
    glowPx(ctx, p.x, p.y, 3, table.EMBER_COLS[1], 0.3 * k);
  }
  for (const s of table.sparks) {
    const age = t - s.born;
    if (age < 0 || age >= s.life) continue;
    const z = 4 + s.vz * age - 210 * age * age;
    if (z < 0) continue;
    const p = project({ x: site.x + s.vx * age, y: site.y, z });
    const k = 1 - age / s.life;
    px(ctx, p.x, p.y, table.H[0], k);
    px(ctx, p.x - Math.sign(s.vx || 1), p.y + 1, table.H[3], k * 0.7);
    glowPx(ctx, p.x, p.y, 3, table.H[2], 0.3 * k);
  }
}

function drawRocks(ctx, project, site, t, table) {
  for (const rock of table.rocks) {
    const age = t - rock.born;
    if (age < 0 || age >= rock.life) continue;
    const z = bounceZ(4, rock.vz, age, 260, 0.3);
    const x = rock.vx * age;
    const y = rock.vy * age;
    const p = project({ x: site.x + x, y: site.y + y, z });
    const r = rock.size * (0.6 + 0.75 * Math.min(1, age * 4));
    const fade = Math.min(1, (rock.life - age) / 0.5);
    disc(ctx, p.x, p.y, r + 1, OUTLINE, fade);
    disc(ctx, p.x, p.y, r, table.stone[1], fade);
    px(ctx, p.x - 1, p.y - 1, table.stone[2], fade);
    px(ctx, p.x + 1, p.y + 1, table.stone[0], fade);
  }
  // dust where a rock landed
  for (const rock of table.rocks) {
    const age = t - rock.born;
    if (age < 0.55 || age >= 1.2) continue;
    const k = 1 - (age - 0.55) / 0.65;
    const p = project({ x: site.x + rock.vx * 1.2, y: site.y + rock.vy * 1.2, z: 1 });
    disc(ctx, p.x, p.y, 2 + (1 - k) * 3, table.stone[3], 0.3 * k);
  }
}

function drawSmoke(ctx, project, site, t, table) {
  const { SMOKE } = table;
  for (const q of table.smoke) {
    const age = t - q.born;
    if (age < 0 || age >= q.life) continue;
    const k = 1 - age / q.life;
    const hb = Math.max(6, heightAt(q.born));
    const e = 1 - Math.exp(-3 * age);
    const x = q.side * widthAt(q.born) * (0.5 + 0.6 * q.v) + ((q.vx * e) / 3) * 1.4 + q.drift * age;
    const z = (1 - q.v) * hb * 0.8 + ((q.vz * e) / 3) * 1.4;
    smokePuff(ctx, project, { x: site.x + x, y: site.y, z: Math.max(0.5, z) }, k, q.size, SMOKE, { aMul: 0.9 });
  }
}

function drawFlash(ctx, project, site, t, table) {
  const f = (t - ERUPT) / 0.08;
  const p = project({ x: site.x, y: site.y, z: 0 });
  if (f > 0 && f < 1) {
    disc(ctx, p.x, p.y - 2, 16 * (1 - f * 0.3), table.H[2], 0.9);
    disc(ctx, p.x, p.y - 3, 11 * (1 - f * 0.3), f < 0.5 ? "#ffffff" : table.H[1], 1);
  }
  if (t > ERUPT && t < FALL) {
    // the eruption's white light at the foot
    const k = clamp((t - ERUPT) / 0.25) * (t < GONE ? 1 : 0);
    lightHalo(ctx, project, { x: site.x, y: site.y, z: 8 }, 30, "#fff0d0", 0.25 * k);
  }
}

export function frameAt(t, options = {}) {
  const clock = onceClock(t, DUR);
  if (!clock) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = pillarSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const time = clock.time;
  return [
    groundItem("flame-pillar-ground", groundPoint, (ctx, project) => drawCracks(ctx, project, site, time, table)),
    worldItem("flame-pillar-smoke", groundPoint, (ctx, project) => drawSmoke(ctx, project, site, time, table)),
    worldItem("flame-pillar-rocks", groundPoint, (ctx, project) => drawRocks(ctx, project, site, time, table)),
    worldItem("flame-pillar-column", groundPoint, (ctx, project) => drawColumn(ctx, project, site, time, table)),
    worldItem("flame-pillar-shed", groundPoint, (ctx, project) => shedFlame(ctx, project, site, time, table)),
    worldItem("flame-pillar-flash", groundPoint, (ctx, project) => drawFlash(ctx, project, site, time, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: false, erupt: ERUPT, rise: RISE, fall: FALL, gone: GONE, maxHeight: HMAX, baseWidth: BASE_W, siteOffset: SITE_OFFSET }),
  pillarSiteOf,
  heightAt,
  widthAt,
  heatAt,
  tablesFor,
  particles: Object.freeze({ shed: SHED_COUNT, embers: EMBER_COUNT, sparks: SPARK_COUNT, rocks: ROCK_COUNT, smoke: SMOKE_COUNT }),
});