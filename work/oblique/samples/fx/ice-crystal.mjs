// Sample — Pixelfx ice/ice-crystal, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ice/ice-crystal.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// floating ice crystal turning slowly in its own cold light, facets brightening and darkening as they turn, glints
// flashing on them, frost motes circling behind and in front — a seamless 3 s loop.
//
// Oblique rebuild: the crystal is a floating world prop at a fixed site (bob in world z); its own body is a
// screen-facing billboard (a crystal has no ground orientation, so the 45-degree camera sees the same gem art)
// drawn at the projected centre, with the upstream hex-prism facet construction. The spin is exactly one full turn
// per loop (an integer number of turns, so the 3 s seam is bit-exact and the facets still read as a slow turning
// gem), and frost motes orbit it split into far/near halves by world depth.

import {
  clamp,
  disc,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  lightHalo,
  loopClock,
  makeR,
  mixHex,
  polyFillPx,
  polyLinePx,
  propSite,
  px,
  rand,
  sanitizeSeed,
  sparkle,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ice/ice-crystal.js";

export const id = "ice-crystal";
export const name = "冰晶";
export const referenceEffectId = "pixelfx:ice/ice-crystal";
export const duration = 3.0;
export const loop = true;
export const defaultSeed = 21;
export const description = "悬浮冰晶：六棱冰晶在世界 z 上缓慢自转（每循环整数一整圈、接缝精确无缝），受光面明暗变化、棱面闪出星芒，霜粒在它前后绕行，地面有冷光与投影，3s 循环。";

export const keyframes = Object.freeze([
  { t: 0.24, label: "冰晶缓慢起转" },
  { t: 0.86, label: "亮面转向光源" },
  { t: 1.42, label: "棱面闪出星芒" },
  { t: 1.98, label: "霜粒绕到前景" },
  { t: 2.56, label: "尖端闪亮" },
  { t: 2.94, label: "循环接缝" },
]);

const DUR = duration;
const FLOAT_Z = 34; // world height of the crystal centre
const BOB = 2.5;
const R = 8; // crystal radius (design px)
const SITE_OFFSET = Object.freeze({ x: 44, y: -18 });
const TIP = 0.28;
const LIGHT = norm([-0.55, -0.75, -0.45]);

export function crystalSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

function norm([x, y, z]) {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** Centre of the crystal at a loop phase (world point): bob is the upstream sine. */
export const centreAt = (phase) => ({ x: 0, y: 0, z: FLOAT_Z + Math.sin(TAU * phase) * BOB });

const PALETTE_DEFAULT = ["#151a3d", "#212f6b", "#2c58aa", "#3a8bd8", "#62c8f4", "#a6ecff", "#dcfbff", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, COLD: mixHex(C[4], "#ffffff", 0.2), motes: motesOf(seed) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

// ---- the crystal geometry (upstream `crystalFaces` + `hullOf`, unchanged in spirit) ---------------

function crystalFaces(th, radius) {
  const ct = Math.cos(TIP);
  const st = Math.sin(TIP);
  const P = (x, y, z) => [x, y * ct - z * st, y * st + z * ct];
  const ring = (y) => Array.from({ length: 6 }, (_, k) => P(Math.cos(th + (k * TAU) / 6) * radius, y, Math.sin(th + (k * TAU) / 6) * radius));
  const top = ring(-radius * 0.45);
  const bot = ring(radius * 0.45);
  const A = P(0, -radius * 2.2, 0);
  const Z = P(0, radius * 1.7, 0);
  const faces = [];
  for (let k = 0; k < 6; k++) {
    const j = (k + 1) % 6;
    faces.push([A, top[j], top[k]]);
    faces.push([top[k], top[j], bot[j], bot[k]]);
    faces.push([bot[k], bot[j], Z]);
  }
  const out = [];
  for (const f of faces) {
    const [a, b, c] = f;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = norm([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
    const cx = f.reduce((s, q) => s + q[0], 0) / f.length;
    const cy = f.reduce((s, q) => s + q[1], 0) / f.length;
    const cz = f.reduce((s, q) => s + q[2], 0) / f.length;
    if (n[0] * cx + n[1] * cy + n[2] * cz < 0) n = n.map((q) => -q);
    if (n[2] >= -0.02) continue;
    const lit = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    const h = norm([LIGHT[0], LIGHT[1], LIGHT[2] - 1]);
    const spec = Math.max(0, n[0] * h[0] + n[1] * h[1] + n[2] * h[2]);
    out.push({ pts: f.map((q) => [q[0], q[1]]), lit, spec, cx, cy });
  }
  return out;
}

/** Visible facet geometry at a loop phase (pure; used by the acceptance suite for the exact loop period). */
export function facetsAt(seed, phase) {
  void seed;
  return crystalFaces(TAU * phase, R);
}

function hullOf(pts) {
  const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  const hi = [];
  for (const q of P) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  for (const q of [...P].reverse()) {
    while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop();
    hi.push(q);
  }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

const MOTE_COUNT = 16;
function motesOf(seed) {
  const out = [];
  for (let i = 0; i < MOTE_COUNT; i++) {
    const r = makeR(seed, i, 200);
    out.push({ i, born: rand(seed, i, 1), life: r.range(1.6, 2.6), th0: rand(seed, i, 2) * TAU, spin: r.range(1.6, 2.6), radius: r.range(14, 22), drift: r.range(3, 7), y: r.range(-14, 12), glint: i % 4 === 0 });
  }
  return out;
}

// ---- drawing -------------------------------------------------------------------------------------

function drawGround(ctx, project, site, phase, table) {
  const C = table.C;
  const centre = centreAt(phase);
  const bob = Math.sin(TAU * phase) * BOB;
  // its shadow on the floor, smaller and darker as it dips, and a cold pool of light
  const s = 1 - bob / 12;
  const rx = Math.max(2, Math.round(11 * s));
  groundDisc(ctx, project, site, rx, { step: 1.5, alphaAt: (u) => 0.6 * (1 - u) * (1 - u), colorAt: () => C[0] });
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 0.5 }, 18, C[4], 0.2 + 0.05 * Math.sin(TAU * phase * 2));
  void centre;
}

function drawBack(ctx, project, site, phase, table) {
  const C = table.C;
  const centre = centreAt(phase);
  // its own cold light
  lightHalo(ctx, project, { x: site.x, y: site.y, z: centre.z }, 24, C[3], 0.24);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: centre.z }, 10, C[5], 0.16 + 0.08 * Math.sin(TAU * phase * 3));
  // far motes behind the crystal
  for (const mote of table.motes) {
    const st = moteState(mote, phase);
    if (st.depth >= 0) continue;
    px(ctx, st.x, st.y, C[4], st.alpha * 0.9);
  }
}

function moteState(mote, phase) {
  const age = ((((phase - mote.born) % 1) + 1) % 1) * DUR;
  if (age >= mote.life) return { depth: 0, x: 0, y: 0, alpha: 0, visible: false };
  const th = mote.th0 + age * mote.spin;
  const s = Math.sin(th);
  const cx = Math.cos(th) * mote.radius;
  const cy = mote.y - age * mote.drift + s * mote.radius * 0.3;
  const k = age / mote.life;
  return { depth: s, x: cx, y: cy, alpha: Math.min(1, age / 0.2) * (k > 0.75 ? (1 - k) / 0.25 : 1), visible: true };
}

function drawCrystal(ctx, project, site, phase, table) {
  const C = table.C;
  const centre = centreAt(phase);
  const c = project({ x: site.x, y: site.y, z: centre.z });
  const faces = crystalFaces(TAU * phase, R);
  const hull = hullOf(faces.flatMap((f) => f.pts));
  let mx = 0;
  let my = 0;
  for (const [x, y] of hull) {
    mx += x;
    my += y;
  }
  mx /= hull.length;
  my /= hull.length;
  // a dark rim round the silhouette
  polyFillPx(ctx, hull.map(([x, y]) => {
    const d = Math.hypot(x - mx, y - my) || 1;
    return [c.x + x + ((x - mx) / d) * 1.2, c.y + y + ((y - my) / d) * 1.2];
  }), C[1], 1);
  // the facets: deep in shadow, pale toward the light, white in a glint
  for (const f of faces) {
    const col = f.spec > 0.985 ? "#ffffff" : C[clamp(Math.round(1 + Math.pow(f.lit, 1.4) * 6.6), 1, 7)];
    polyFillPx(ctx, f.pts.map(([x, y]) => [c.x + x, c.y + y]), col, 1);
  }
  // edges: pale where two faces meet, a white ridge on the lit side
  for (const f of faces) {
    polyLinePx(ctx, f.pts.map(([x, y]) => [c.x + x, c.y + y]), f.lit > 0.6 ? C[7] : f.lit > 0.3 ? C[6] : C[4], 1);
  }
  // glints: a star flashes on a face as it turns into the light
  for (const f of faces) if (f.spec > 0.96) sparkle(ctx, c.x + f.cx, c.y + f.cy, Math.round(2 + (f.spec - 0.96) * 150), C[6], C[4], 0.5);
  // a glint at the tip now and then
  const g = (phase * 2) % 1;
  if (g < 0.12) sparkle(ctx, c.x, c.y - R * 2.2 * Math.cos(TIP), Math.round(5 * Math.sin((g / 0.12) * Math.PI)), C[6], C[4], 0.6);
}

function drawFront(ctx, project, site, phase, table) {
  const C = table.C;
  const centre = centreAt(phase);
  const c = project({ x: site.x, y: site.y, z: centre.z });
  // near motes in front of the crystal
  for (const mote of table.motes) {
    const st = moteState(mote, phase);
    if (!st.visible || st.depth < 0) continue;
    px(ctx, c.x + st.x, c.y + st.y, mote.glint ? "#ffffff" : C[6], st.alpha);
    if (mote.glint) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) px(ctx, c.x + st.x + dx, c.y + st.y + dy, C[5], st.alpha);
    }
    glowPx(ctx, c.x + st.x, c.y + st.y, 3, C[5], 0.3 * st.alpha);
  }
}

function drawLight(ctx, project, site, phase, table) {
  const centre = centreAt(phase);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: centre.z }, 28, table.COLD, 0.15);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = crystalSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("ice-crystal-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("ice-crystal-back", groundPoint, (ctx, project) => drawBack(ctx, project, site, phase, table)),
    worldItem("ice-crystal-body", groundPoint, (ctx, project) => drawCrystal(ctx, project, site, phase, table)),
    worldItem("ice-crystal-front", groundPoint, (ctx, project) => drawFront(ctx, project, site, phase, table)),
    worldItem("ice-crystal-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, floatZ: FLOAT_Z, bob: BOB, radius: R, siteOffset: SITE_OFFSET }),
  crystalSiteOf,
  centreAt,
  facetsAt,
  tablesFor,
  particles: Object.freeze({ motes: MOTE_COUNT }),
});