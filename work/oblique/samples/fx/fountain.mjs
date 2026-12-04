// Sample — Pixelfx water/fountain, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/water/fountain.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// stone basin on the floor, a jet rising from its spout and blooming into glassy arcs that break into beads,
// fall back and plink into the basin water with rings, caustic light swimming in the pool — a seamless 2 s loop.
//
// Oblique rebuild: the basin is a projected ground-plane basin (near rim + stone wall in front, far rim behind);
// the water surface is a world-plane disc with a projected caustic net; the jet is a world-z column from the
// spout, and the arcs are true 3D parabolas in world (x, y, z) — the near half is drawn behind the jet, the far
// half in front, so the fountain reads correctly from the fixed camera. Every arc is a pure function of the loop
// phase (integer cycles per loop), so the 2 s seam is exact.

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
import * as original from "../vendor/pixelfx/src/fx/water/fountain.js";

export const id = "fountain";
export const name = "喷泉";
export const referenceEffectId = "pixelfx:water/fountain";
export const duration = 2.0;
export const loop = true;
export const defaultSeed = 3;
export const description = "地面石盆喷泉：盆沿与近侧石壁、盆里带焦散光的水面、从喷口升起并绽开成抛物水弧的水柱，水珠落回盆中荡开涟漪，2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "水柱从喷口升起" },
  { t: 0.5, label: "顶端绽开水花" },
  { t: 0.8, label: "水弧断裂成珠" },
  { t: 1.2, label: "水珠落回盆面" },
  { t: 1.62, label: "盆面焦散光" },
  { t: 1.94, label: "循环接缝" },
]);

const DUR = duration;
const RX = 20; // basin outer radius (world)
const INNER = 16.5; // water radius
const RIM_Z = 4; // basin rim height
const LEVEL = 2.6; // water surface height
const SPOUT_Z = 7; // top of the stone spout
const JET = 52; // jet height
const G = 600;
const ARCS = 12;
const SITE_OFFSET = Object.freeze({ x: 40, y: 4 });

export function fountainSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#061c33", "#0a3358", "#0f5580", "#1878a8", "#2fa3c8", "#62c9e0", "#a8ecf0", "#e8ffff"];
const ROCK_DEFAULT = ["#22222c", "#34343f", "#4a4a56", "#63636f", "#82828e", "#a0a0aa"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = {
    seed,
    C,
    ROCK: fitPalette(ROCK_DEFAULT, 6),
    GLOW: mixHex(C[5], "#ffffff", 0.25),
    arcs: arcsOf(seed),
    mist: mistOf(seed),
    glints: glintsOf(seed),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** The 12 arcs: every direction thrown out of the jet top, each a parabola back into the basin water. */
function arcsOf(seed) {
  const out = [];
  for (let i = 0; i < ARCS; i++) {
    const a = ((i + 0.5) / ARCS) * TAU + rand(seed, i, 1) * 0.25;
    const vr = 24 + 8 * rand(seed, i, 2);
    const vh = 24 + 16 * rand(seed, i, 3);
    const tl = (vh + Math.sqrt(vh * vh + 2 * G * (JET - LEVEL))) / G;
    out.push({ i, a, ca: Math.cos(a), sa: Math.sin(a), vr, vh, tl, rEnd: vr * tl });
  }
  return out;
}

/** A point along an arc tau seconds into its flight: world ground point and world height. */
export function arcPoint(q, tau) {
  const r = q.vr * tau;
  return { x: q.ca * r, y: q.sa * r, z: JET + q.vh * tau - 0.5 * G * tau * tau };
}

function mistOf(seed) {
  return Array.from({ length: 14 }, (_, i) => {
    const r = { next: () => rand(seed, i, 20 + (i % 3)) };
    return { i, born: rand(seed, i, 4), life: 0.8 + 0.6 * r.next(), a: rand(seed, i, 5) * TAU, rr: 4 + 14 * r.next(), rise: 6 + 10 * r.next() };
  });
}

function glintsOf(seed) {
  return Array.from({ length: 10 }, (_, i) => ({ i, born: rand(seed, i, 30), life: 0.2 + 0.15 * rand(seed, i, 31), arc: i % ARCS, tau: 0.1 + 0.6 * rand(seed, i, 32) }));
}

function drawBasinBack(ctx, project, site, phase, table) {
  const C = table.C;
  const ST = table.ROCK;
  // the far rim of the basin (behind the water) and its lit far edge
  for (let i = 0; i <= 30; i++) {
    const a = Math.PI + (i / 30) * Math.PI;
    const p = project({ x: site.x + Math.cos(a) * RX, y: site.y + Math.sin(a) * RX, z: RIM_Z });
    px(ctx, p.x, p.y, ST[1]);
    px(ctx, p.x, p.y - 1, ST[5]);
  }
  // the water surface: a see-through disc with a lit far band and caustic light swimming in it
  groundDisc(ctx, project, site, INNER, {
    step: 1.5,
    z: LEVEL,
    alphaAt: (u) => 0.82 * Math.min(1, (1 - u) * 6),
    colorAt: (u, wx, wy) => (wy < -INNER * 0.55 ? C[3] : C[1]),
  });
  const ph = phase;
  for (let wy = -Math.floor(INNER); wy <= INNER; wy += 1.5) {
    for (let wx = -Math.floor(INNER); wx <= INNER; wx += 1.5) {
      if (wx * wx + wy * wy > INNER * INNER) continue;
      const u = wx * 0.25 + 1.6 * Math.sin(wy * 0.6 + ph * TAU);
      const w = wy * 0.7 + 1.6 * Math.sin(wx * 0.14 - ph * TAU * 2);
      const f = Math.max(0, 1 - Math.abs(Math.sin(u) + Math.sin(w) * 1.0) * 2.6) * (1 - (wx * wx + wy * wy) / (INNER * INNER));
      if (f > 0.35) px(ctx, project({ x: site.x + wx, y: site.y + wy, z: LEVEL }).x, project({ x: site.x + wx, y: site.y + wy, z: LEVEL }).y, C[5], 0.35 * f);
    }
  }
  // far half of the arcs (behind the jet)
  for (const q of table.arcs) if (q.sa < 0) drawArc(ctx, project, site, q, phase, C, true);
}

function drawBasinFront(ctx, project, site, phase, table) {
  const ST = table.ROCK;
  // the near stone wall under the rim, plus the near rim top
  for (let i = 0; i <= 36; i++) {
    const a = (i / 36) * Math.PI;
    const wx = Math.cos(a) * RX;
    const wy = Math.sin(a) * RX;
    const top = project({ x: site.x + wx, y: site.y + wy, z: RIM_Z });
    const bottom = project({ x: site.x + wx, y: site.y + wy, z: 0 });
    for (let y = Math.round(top.y); y <= Math.round(bottom.y); y++) {
      const row = y - top.y;
      const dx = wx / RX;
      const joint = Math.abs(((i - 18) % 6) - 0) === 0 || row === 2;
      const col = y >= bottom.y - 1 || row < 1 ? ST[0] : joint ? ST[1] : dx < -0.4 ? ST[4] : dx < 0.3 ? ST[3] : ST[2];
      px(ctx, top.x, y, col);
    }
    px(ctx, top.x, top.y, ST[5]);
  }
  // near half of the arcs in front of the jet
  for (const q of table.arcs) if (q.sa >= 0) drawArc(ctx, project, site, q, phase, table.C, false);
  // where the arcs come down: rings and flecks on the water
  table.arcs.forEach((q, i) => {
    const f = (((phase * 2 + rand(table.seed, i, 9)) % 1) + 1) % 1;
    const end = arcPoint(q, q.tl);
    if (f < 0.5) {
      groundRing(ctx, project, { x: site.x + end.x, y: site.y + end.y }, { z: LEVEL + 0.2, radius: (2 + f * 7) * 0.6, thickness: 1, color: table.C[5], alpha: 0.8 * (1 - f * 2) });
    }
    const g = (((phase * 6 + rand(table.seed, i, 10)) % 1) + 1) % 1;
    if (g < 0.15) px(ctx, project({ x: site.x + end.x, y: site.y + end.y, z: LEVEL + 1 }).x, project({ x: site.x + end.x, y: site.y + end.y, z: LEVEL + 1 }).y, "#ffffff");
  });
}

/** Draw one parabolic water arc: a glassy stream that thins into beads as it falls. */
function drawArc(ctx, project, site, q, phase, C, back) {
  let prev = null;
  const steps = Math.max(10, Math.round(q.tl / 0.012));
  for (let i = 0; i <= steps; i++) {
    const tau = (i / steps) * q.tl;
    const u = tau / q.tl;
    const w = arcPoint(q, tau);
    const p = project({ x: site.x + w.x, y: site.y + w.y, z: w.z });
    const col = back ? (u < 0.25 ? C[5] : C[4]) : u < 0.2 ? "#ffffff" : u < 0.45 ? C[6] : C[5];
    if (prev && u < 0.66) {
      if (back) px(ctx, p.x, p.y, col, 0.8);
      else px(ctx, p.x, p.y, col);
    }
    if (prev && (i & 1) === 0) {
      const a = project({ x: site.x + prev.x, y: site.y + prev.y, z: prev.z });
      px(ctx, a.x, a.y, col);
    }
    prev = w;
  }
  // the beads it breaks into, sliding down at the water's own speed
  for (let k = 0; k < 6; k++) {
    const u = ((((phase * 2 + k / 6) % 1) + 1) % 1) * 0.42 + 0.58;
    const tau = u * q.tl;
    const w = arcPoint(q, tau);
    const vy = q.vh - G * tau;
    const p = project({ x: site.x + w.x, y: site.y + w.y, z: w.z });
    const stretch = back ? 1 : clamp(1 + Math.abs(vy) * 0.01, 1, 3);
    if (back) px(ctx, p.x, p.y, C[4]);
    else {
      rect(ctx, p.x - 0.5, p.y - stretch, 2, stretch + 1, k % 3 === 0 ? C[6] : C[5]);
      px(ctx, p.x, p.y, "#ffffff");
    }
  }
  // one glint racing along the stream
  const g = (((phase * 4 + q.a) % 1) + 1) % 1;
  const w = arcPoint(q, g * q.tl);
  const p = project({ x: site.x + w.x, y: site.y + w.y, z: w.z });
  px(ctx, p.x, p.y, "#ffffff");
  if (!back) glowPx(ctx, p.x, p.y, 3, C[5], 0.25);
}

function drawJet(ctx, project, site, phase, table) {
  const C = table.C;
  const ST = table.ROCK;
  const T = phase * TAU;
  const foot = project({ x: site.x, y: site.y, z: LEVEL });
  // the stone spout in the middle of the basin
  for (let z = LEVEL; z <= SPOUT_Z; z += 0.6) {
    const p = project({ x: site.x, y: site.y, z });
    const w = z > SPOUT_Z - 1 ? 2.6 : 2;
    for (let i = -Math.floor(w); i <= Math.floor(w); i++) px(ctx, p.x + i, p.y, Math.abs(i) > w - 1 ? ST[0] : i < 0 ? ST[4] : i < 1 ? ST[3] : ST[2]);
  }
  // the jet: a glassy column with a white core, wobbling a little at the top
  const rows = Math.round((JET - SPOUT_Z) / 0.7);
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const z = SPOUT_Z + (JET - SPOUT_Z) * v;
    const sway = Math.sin(T * 2 + v * 5) * 0.5 * v;
    const w = 1.3 + 0.5 * v + 0.3 * Math.sin(T * 3 + z * 0.4);
    const p = project({ x: site.x + sway, y: site.y, z });
    for (let i = -Math.ceil(w); i <= Math.ceil(w); i++) {
      const q = i / w;
      if (Math.abs(q) > 1) continue;
      px(ctx, p.x + i, p.y, q < -0.4 ? C[6] : q < 0.35 ? ((r + Math.round(phase * 16)) % 5 === 0 ? C[6] : "#ffffff") : C[5]);
    }
  }
  // the bloom where it opens out at the top
  const top = project({ x: site.x + Math.sin(T * 2 + 5) * 0.5, y: site.y, z: JET });
  disc(ctx, top.x, top.y, 3, C[6], 1);
  px(ctx, top.x - 1, top.y - 1, "#ffffff");
  glowPx(ctx, top.x, top.y, 16, C[5], 0.42 + 0.06 * Math.sin(T * 4));
  // foam where the jet leaves the spout
  for (let i = 0; i < 4; i++) px(ctx, project({ x: site.x + Math.sin(T * 3 + i * 1.7) * 2.5, y: site.y, z: SPOUT_Z + (i % 2) * 0.5 }).x, project({ x: site.x + Math.sin(T * 3 + i * 1.7) * 2.5, y: site.y, z: SPOUT_Z + (i % 2) * 0.5 }).y, i % 2 ? C[6] : "#ffffff");
  void foot;
  // mist hanging round the bloom
  for (const m of table.mist) {
    const age = ((((phase - m.born) % 1) + 1) % 1) * DUR;
    if (age >= m.life) continue;
    const k = age / m.life;
    const rr = m.rr + k * 6;
    const z = JET + m.rise * 0.2 + k * 10;
    const p = project({ x: site.x + Math.cos(m.a) * rr, y: site.y + Math.sin(m.a) * rr, z: JET - 4 + k * 10 });
    if (k > 0.75) continue;
    px(ctx, p.x, p.y, (m.i & 1) ? "#ffffff" : C[6], 0.5 * (1 - k));
    void z;
  }
}

function drawLight(ctx, project, site, phase, table) {
  const T = phase * TAU;
  lightHalo(ctx, project, { x: site.x, y: site.y, z: LEVEL + 2 }, 26, table.C[4], 0.22 + 0.03 * Math.sin(T * 2));
  lightHalo(ctx, project, { x: site.x, y: site.y, z: JET }, 18, table.C[5], 0.3);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: LEVEL + 20 }, 20, table.C[5], 0.08);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = fountainSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("fountain-ground", groundPoint, (ctx, project) => {
      groundDisc(ctx, project, site, RX + 2, { step: 3, alphaAt: (u) => 0.3 * (1 - u), colorAt: () => "#0b0a10" });
      groundRing(ctx, project, site, { radius: RX, thickness: 1, color: table.ROCK[1], alpha: 0.9 });
    }),
    worldItem("fountain-back", groundPoint, (ctx, project) => drawBasinBack(ctx, project, site, phase, table)),
    worldItem("fountain-jet", groundPoint, (ctx, project) => drawJet(ctx, project, site, phase, table)),
    worldItem("fountain-front", groundPoint, (ctx, project) => drawBasinFront(ctx, project, site, phase, table)),
    worldItem("fountain-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, rx: RX, inner: INNER, rimZ: RIM_Z, waterZ: LEVEL, jetHeight: JET, gravity: G, siteOffset: SITE_OFFSET }),
  fountainSiteOf,
  arcPoint,
  tablesFor,
  particles: Object.freeze({ arcs: ARCS }),
});