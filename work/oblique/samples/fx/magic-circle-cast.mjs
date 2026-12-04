// Sample — pixelfx arcane/magic-circle-cast, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/arcane/magic-circle-cast.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: the circle draws itself on the floor (two pens sweep the
// outer band round from the front, a third pen draws the inner ring, then the hexagram is traced edge by edge),
// eight runes stand up one by one along the rim, light rushes in along the floor, a white flash and two shock rings
// rip out across the ground, a banded column of light fires up out of the circle (strands wandering in it, pulses
// climbing, halos riding up), then it breaks into glints while the runes go out one by one and the circle dies.
//
// Oblique rebuild:
//   * the whole cast is committed to the caster's `feet@0` world point (`novaOrigin`), so jumping to any t rebuilds
//     the identical circle; the ring/limb/tick geometry is projected world-plane geometry (never a squashed screen
//     ellipse) and the draw-on order is the upstream analytic `outerAt`/`innerAt` pen timing;
//   * the column of light is real height: rows are stacked up world z and projected (`project`), the top is remapped
//     from the upstream 192 design px to 126 world units (TOP_WORLD) so the shaft tops out around design y≈22 inside
//     the 320x180 frame instead of leaving it; its burst is a white flash on the floor, not a side-view screen flare;
//   * runes are world items planted at their rim ground point, lifted a little in z as they light (a real z bob), so
//     the host's depth sort keeps them behind/in front of the actor like the floor itself;
//   * the floor keeps a cooling scorch + flickering residual embers until the end: the one-shot tail is visible at
//     duration-ε and the frame is empty at the duration.

import {
  PAL,
  TAU,
  clamp,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundNovaBand,
  linePx,
  novaOrigin,
  projectWorld,
  px,
  rand,
  rect,
  sanitizeSeed,
  smooth,
  sparkle,
  tabulate,
  worldGlowColumn,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/arcane/magic-circle-cast.js";

export const id = "magic-circle-cast";
export const name = "法阵施放";
export const referenceEffectId = "pixelfx:arcane/magic-circle-cast";
export const duration = 3.9;
export const loop = false;
export const defaultSeed = 6;
export const description =
  "地面法阵自绘：外环两笔从正面绕向背面、内环与六芒星依次描出 → 8 枚符文逐个立起 → 光从四周地面汇入 → 1.52s 白闪与两道地面冲击环 → 法阵升起带光丝/脉冲/浮环的真实 z 光柱 → 2.42s 光柱炸散成微光、符文逐个熄灭、地面余烬清尾。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "外环起笔" },
  { t: 0.42, label: "外环闭合 / 内环起笔" },
  { t: 0.7, label: "六芒星描线" },
  { t: 1.12, label: "符文逐个点亮" },
  { t: 1.52, label: "白闪 / 光柱爆发" },
  { t: 2.42, label: "光柱炸散成微光" },
  { t: 3.3, label: "符文熄灭 / 余烬清尾" },
]);

// ---- timeline (seconds; mirrors upstream magic-circle-cast.js) -----------------------------------
const R = 40; // outer ring radius (world units == design px on the ground plane)
const R2 = 35; // second outer ring
const RI = 24; // inner ring
const RR = 30; // rune rim radius
const NRUNE = 8;
const PEN = [0.04, 0.42];
const PEN2 = [0.1, 0.48];
const INNER = [0.3, 0.6];
const STAR = [0.52, 0.88];
const RUNES = [0.9, 1.3];
const FLASH = 1.52;
const BREAK = 2.42;
const GONE = 3.45;
const DURATION = 3.9;
// Upstream TOP = 192 design px; the oblique frame is 320x180 with the ground line near design y≈130, so the shaft
// is remapped to 126 world units (≈107 design px of lift) and still tops out inside the frame.
const TOP = 126;
const COL_HALF = 8.5; // column half width in world units at the floor
const Z_PER_PX = 1 / 0.85; // world z equivalent of one design pixel of lift under the fixed oblique camera

const ARCANE = fitPalette(PAL.arcane, 8);
const COL = ["#ffffff", ARCANE[6], ARCANE[5], ARCANE[4], ARCANE[3]];
const RING_SAMPLES = 144;
const ANGLES = Object.freeze(Array.from({ length: RING_SAMPLES }, (_, i) => (i / RING_SAMPLES) * TAU));
const STRANDS = Object.freeze([
  { o: -0.72, w: 0.055, f: 1.7 },
  { o: -0.45, w: 0.07, f: 2.3 },
  { o: -0.18, w: 0.05, f: 1.2 },
  { o: 0.14, w: 0.075, f: 2.8 },
  { o: 0.4, w: 0.05, f: 1.9 },
  { o: 0.66, w: 0.065, f: 2.1 },
  { o: 0.86, w: 0.04, f: 1.4 },
  { o: -0.9, w: 0.045, f: 3.1 },
]);
// 3x5 rune alphabet (upstream arcane/_lib GLYPHS, MIT).
const GLYPHS = Object.freeze([
  [".#.", "#.#", ".#.", ".#.", "#.#"],
  ["#.#", "#.#", ".#.", "#.#", "#.#"],
  ["##.", "#.#", "##.", "#..", "#.."],
  ["#..", "#.#", "###", "#.#", "..#"],
  [".##", "#..", ".#.", "..#", "##."],
  ["###", ".#.", "###", ".#.", ".#."],
  ["#.#", "###", "#.#", "..#", "..#"],
  [".#.", ".##", ".#.", "##.", ".#."],
]);
const BAYER4 = Object.freeze([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]);
const bayer = (x, y) => (BAYER4[((Math.round(y) & 3) << 2) | (Math.round(x) & 3)] + 0.5) / 16;
const fract = (x) => x - Math.floor(x);
const outExpo = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * Math.max(0, x)));

// ---- deterministic ring / rune timing (upstream) -------------------------------------------------

const wrap = (a) => ((a % TAU) + TAU) % TAU;
const fromFront = (g) => Math.abs(Math.atan2(Math.sin(g - Math.PI / 2), Math.cos(g - Math.PI / 2)));
/** When the outer-band pens pass angle g (they start at the front and run both ways round to the back). */
const outerAt = (g, w) => w[0] + (fromFront(g) / Math.PI) * (w[1] - w[0]);
/** When the inner pen passes angle g (starts at the back and runs all the way round). */
const innerAt = (g) => INNER[0] + (wrap(g + Math.PI / 2) / TAU) * (INNER[1] - INNER[0]);
const runeAngle = (k) => -Math.PI / 2 + ((k + 0.5) * TAU) / NRUNE;
const runeLit = (k) => RUNES[0] + (k * (RUNES[1] - RUNES[0])) / (NRUNE - 1);
const runeOut = (k) => BREAK + 0.2 + k * 0.08;

// the hexagram: two triangles inside the inner ring, each edge traced in its own slot of the STAR window
function triangleAt(a0) {
  return [0, 1, 2].map((k) => {
    const a = a0 + (k * TAU) / 3;
    return [Math.cos(a) * RI, Math.sin(a) * RI];
  });
}
const HEX_EDGES = (() => {
  const A = triangleAt(-Math.PI / 2);
  const B = triangleAt(Math.PI / 2);
  const edges = [];
  for (let k = 0; k < 3; k += 1) {
    for (const T of [A, B]) {
      edges.push({
        p0: T[k],
        p1: T[(k + 1) % 3],
        t0: STAR[0] + (k * (STAR[1] - STAR[0])) / 3,
        dur: (STAR[1] - STAR[0]) / 3,
      });
    }
  }
  return Object.freeze(edges);
})();

/** How bright the drawn circle burns: settled while drawn, swelling with the runes, white at the flash. */
export function level(t) {
  if (t < RUNES[0]) return 0.55;
  if (t < FLASH) return 0.55 + 0.4 * smooth(RUNES[0], FLASH, t);
  if (t < FLASH + 0.07) return 1.2;
  if (t < BREAK) return 0.92;
  return 0.92 * (1 - smooth(BREAK, GONE, t));
}

const lineA = (lvl) => clamp(lvl / 0.3);
const lineCol = (lvl, age) =>
  age < 0.05 ? "#ffffff" : age < 0.16 ? ARCANE[6] : lvl > 1 ? "#ffffff" : lvl > 0.8 ? ARCANE[6] : lvl > 0.45 ? ARCANE[5] : lvl > 0.28 ? ARCANE[4] : ARCANE[3];

/** The world point the whole cast is committed to: the caster's feet at t=0. */
export function centerOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

// ---- geometry helpers (also used by debug / tests) ------------------------------------------------

/** Fraction of a projected ring that the pens have already drawn at time t (analytic, monotonic). */
export function ringDrawn(t, whenFn) {
  let drawn = 0;
  for (const g of ANGLES) if (t >= whenFn(g)) drawn += 1;
  return drawn / ANGLES.length;
}

/** Fraction of the outer ring drawn (debug/test envelope: the circle grows as it is written). */
export const outerDrawn = (t) => ringDrawn(t, (g) => outerAt(g, PEN));

/** The eight rune sites on the rim (ground offsets from the circle centre + their fixed light/out times). */
export function runeSites(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: NRUNE }, (_, k) => {
    const g = runeAngle(k);
    return {
      k,
      angle: g,
      x: Math.cos(g) * RR,
      y: Math.sin(g) * RR,
      lit: runeLit(k),
      out: runeOut(k),
      hot: rand(S, k, 3),
    };
  });
}

/**
 * State of rune k at time t: visible (inner pen passed it), lit, z lift in world units (real height) and the
 * out-fade progress. `z` is the glyph body centre above the floor — it rises with `ease.outBack` when it lights.
 */
export function runeState(k, t) {
  const g = runeAngle(k);
  const lit = t - runeLit(k);
  const gone = clamp((t - runeOut(k)) / 0.25);
  const risePx = lit > 0 ? 3 * ease.outBack(clamp(lit / 0.2), 2.4) : 0;
  const bobPx = lit > 0.2 ? Math.sin(t * 5 + k) * 0.5 : 0;
  return {
    k,
    angle: g,
    visible: t >= innerAt(g) && gone < 1,
    lit,
    gone,
    litTime: runeLit(k),
    outTime: runeOut(k),
    z: 1.2 + (risePx + bobPx) * Z_PER_PX * 0.85,
    risePx: risePx + bobPx,
  };
}

/** The column's top height in world z (pure envelope): 0 before the thread, full after the FLASH burst. */
export function columnTopZ(t) {
  if (t < FLASH - 0.22) return 0;
  if (t < FLASH) {
    const a = smooth(FLASH - 0.22, FLASH - 0.04, t);
    return TOP * 0.92 * ease.outCubic(a);
  }
  return TOP * outExpo(clamp((t - FLASH) / 0.09));
}

/** Column width factor (1 = base half width): swells a touch at ignition then thins as it breaks apart. */
export function columnWidthK(t) {
  if (t < FLASH) return 1;
  const u = t - FLASH;
  if (t < BREAK) return 1 + 0.38 * Math.exp(-u * 9);
  return 1 - ease.outCubic(clamp((t - BREAK) / 0.45)) * 0.85;
}

/** Column alpha: 1 while it burns, fading out over the 0.3 s after the break starts opening up. */
export function columnFade(t) {
  return 1 - smooth(BREAK + 0.25, BREAK + 0.55, t);
}

/** The two shock rings of the FLASH, as {radius, alpha} pairs on the ground plane. */
export function shockRings(t) {
  const out = [];
  const specs = [
    [0, R * 0.6, R * 2, 6, 0.5],
    [0.08, R * 0.4, R * 1.4, 3, 0.4],
  ];
  for (const [delay, r0, r1, th, dur] of specs) {
    const k = (t - FLASH - delay) / dur;
    if (k < 0 || k >= 1) continue;
    out.push({ radius: r0 + (r1 - r0) * ease.outCubic(k), thickness: Math.max(1, th * (1 - k)), alpha: 1.15 - k });
  }
  return out;
}

// ---- sparkle / particle tables (closed-form, rebuilt per frame from the seed) ---------------------

/** The white-hot fan flung off the release (real z arcs, land on the floor). */
export function sparksOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 36, 200, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(55, 160);
    const vz = r.range(30, 165);
    const life = r.range(0.25, 0.7);
    const body = {
      x0: center.x,
      y0: center.y,
      z0: 2,
      born: FLASH,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      vz,
      g: 300,
    };
    const tLand = (vz + Math.sqrt(vz * vz + 2 * 300 * 2)) / 300;
    return { a, sp, vz, life, body, tLand };
  });
}

const sparkPos = (spark, t) => {
  const age = clamp(t - spark.body.born, 0, 9);
  const travel = Math.min(age, spark.tLand);
  return {
    x: spark.body.x0 + spark.body.vx * travel,
    y: spark.body.y0 + spark.body.vy * travel,
    z: Math.max(0, spark.body.z0 + spark.body.vz * travel - 0.5 * spark.body.g * travel * travel),
  };
};

/** Stars blown up out of the column (drifting up, no floor contact). */
export function starsOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 26, 240, (r) => {
    const a = r.range(0, TAU);
    const d = r.range(0, R * 0.5);
    return {
      born: FLASH + r.range(0, 0.05),
      life: r.range(0.5, 1.1),
      x0: center.x + Math.cos(a) * d,
      y0: center.y + Math.sin(a) * d,
      z0: r.range(1, 6),
      rise: r.range(28, 92),
      dx: r.range(-22, 22),
      dy: r.range(-16, 16),
      size: r.range(0.8, 2.3),
    };
  });
}

/** The low twinkle spray kicked out across the floor (upstream's second STAR burst). */
export function floorStarsOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 30, 260, (r) => {
    const a = r.range(0, TAU);
    return {
      born: FLASH + r.range(0, 0.04),
      life: r.range(0.4, 0.95),
      x0: center.x + Math.cos(a) * r.range(0, R * 0.5),
      y0: center.y + Math.sin(a) * r.range(0, R * 0.5),
      z0: r.range(1, 3),
      rise: r.range(4, 26),
      dx: Math.cos(a) * r.range(30, 90),
      dy: Math.sin(a) * r.range(30, 90),
      size: r.range(0.7, 2.2),
    };
  });
}

/** Motes of light rushing in along the floor while the cast gathers (before the flash). */
export function gatherOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 20, 300, (r) => ({
    born: RUNES[1] - 0.1 + r.range(0, 0.22),
    life: r.range(0.14, 0.2),
    angle: r.range(0, TAU),
    dist: r.range(R * 0.7, R * 1.6),
  }));
}

/** Glints that pop along the burning rim while the circle is lit. */
export function glintsOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 18, 340, (r) => ({
    born: RUNES[0] + r.range(0, BREAK + 0.2 - RUNES[0]),
    life: r.range(0.22, 0.45),
    angle: r.range(0, TAU),
    radius: [R, R2, RI][Math.floor(r.range(0, 3))],
    one: r.range(0, 1),
  }));
}

/** Breaking-column glints: thrown out of the beam at BREAK, drifting up as they twinkle. */
export function breakGlintsOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 40, 380, (r) => ({
    born: BREAK + r.range(0, 0.42),
    life: r.range(0.5, 1.15),
    x0: center.x + r.range(-COL_HALF * 0.9, COL_HALF * 0.9),
    y0: center.y + r.range(-3, 3),
    z0: r.range(2, TOP * 0.8),
    rise: r.range(8, 42),
    dx: r.range(-12, 12),
    size: r.range(0.6, 2.2),
  }));
}

/** The cooling tail: embers on the dish flickering out one by one until just before the duration. */
export function residualsOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 18, 420, (r, i) => ({
    born: GONE + 0.02 + i * 0.022,
    life: 0.085 + 0.03 * rand(S, i, 421),
    angle: r.range(0, TAU),
    dist: r.range(0, R * 0.95),
    hot: r.range(0, 1),
  }));
}

// ---- drawing: the floor circle -------------------------------------------------------------------

function drawPen(ctx, project, center, gx, gy, bright = 1) {
  const p = projectWorld(project, { x: center.x + gx, y: center.y + gy, z: 1 });
  sparkle(ctx, p.x, p.y, 2, ARCANE[6], ARCANE[5], 0.55 * bright);
  glowPx(ctx, p.x, p.y, 6, ARCANE[6], 0.4 * bright);
}

function drawRingArc(ctx, project, center, radius, whenFn, t, lvl) {
  let prev = null;
  for (const g of ANGLES) {
    const when = whenFn(g);
    if (t < when) {
      prev = null;
      continue;
    }
    const p = projectWorld(project, { x: center.x + Math.cos(g) * radius, y: center.y + Math.sin(g) * radius, z: 0 });
    if (prev) linePx(ctx, prev.x, prev.y, p.x, p.y, lineCol(lvl, t - when), lineA(lvl));
    prev = p;
  }
}

function drawFloorCircle(ctx, project, t, center, seed) {
  const lvl = level(t);
  const a = lineA(lvl);
  // the floor catches the glow of the writing circle
  groundDisc(ctx, project, center, R * 1.12, {
    step: 5,
    alphaAt: (u) => 0.1 * a * (1 - u) * (1 - u) + 0.03,
    colorAt: (u) => (u < 0.5 ? ARCANE[2] : ARCANE[3]),
  });
  // outer band: two rings + the ticks across it (drawn round from the front)
  drawRingArc(ctx, project, center, R, (g) => outerAt(g, PEN), t, lvl);
  drawRingArc(ctx, project, center, R2, (g) => outerAt(g, PEN2), t, lvl);
  for (let j = 0; j < 32; j += 1) {
    const g = ((j + 0.5) * TAU) / 32;
    const when = outerAt(g, PEN2) + 0.03;
    if (t < when) continue;
    const p0 = projectWorld(project, { x: center.x + Math.cos(g) * R2, y: center.y + Math.sin(g) * R2, z: 0 });
    const p1 = projectWorld(project, { x: center.x + Math.cos(g) * R, y: center.y + Math.sin(g) * R, z: 0 });
    linePx(ctx, p0.x, p0.y, p1.x, p1.y, lineCol(lvl, t - when), a * (j % 2 ? 0.6 : 1));
  }
  // inner ring drawn from the back all the way round
  drawRingArc(ctx, project, center, RI, innerAt, t, lvl);
  // the hexagram, edge by edge
  for (const e of HEX_EDGES) {
    const s = clamp((t - e.t0) / e.dur);
    if (s <= 0) continue;
    const len = Math.hypot(e.p1[0] - e.p0[0], e.p1[1] - e.p0[1]);
    const steps = Math.max(2, Math.ceil((len * s) / 1.2));
    let prev = projectWorld(project, { x: center.x + e.p0[0], y: center.y + e.p0[1], z: 0 });
    for (let i = 1; i <= steps; i += 1) {
      const u = (i / steps) * s;
      const p = projectWorld(project, { x: center.x + e.p0[0] + (e.p1[0] - e.p0[0]) * u, y: center.y + e.p0[1] + (e.p1[1] - e.p0[1]) * u, z: 0 });
      linePx(ctx, prev.x, prev.y, p.x, p.y, lineCol(lvl, t - (e.t0 + u * e.dur)), a);
      prev = p;
    }
  }
  // the pens themselves: two running round the outer band, one round the inner ring, and the edge pens
  if (t > PEN[0] && t < PEN[1]) {
    for (const s of [-1, 1]) {
      const g = Math.PI / 2 + s * ((t - PEN[0]) / (PEN[1] - PEN[0])) * Math.PI;
      drawPen(ctx, project, center, Math.cos(g) * R, Math.sin(g) * R);
    }
  }
  if (t > INNER[0] && t < INNER[1]) {
    const g = -Math.PI / 2 + ((t - INNER[0]) / (INNER[1] - INNER[0])) * TAU;
    drawPen(ctx, project, center, Math.cos(g) * RI, Math.sin(g) * RI, 0.9);
  }
  for (const e of HEX_EDGES) {
    if (t <= e.t0 || t >= e.t0 + e.dur) continue;
    const s = (t - e.t0) / e.dur;
    drawPen(ctx, project, center, e.p0[0] + (e.p1[0] - e.p0[0]) * s, e.p0[1] + (e.p1[1] - e.p0[1]) * s, 0.8);
  }
  // glints popping along the burning rim
  for (const gl of glintsOf(center, seed)) {
    const age = t - gl.born;
    if (age < 0 || age > gl.life) continue;
    const u = age / gl.life;
    const p = projectWorld(project, { x: center.x + Math.cos(gl.angle) * gl.radius, y: center.y + Math.sin(gl.angle) * gl.radius, z: 0.6 });
    sparkle(ctx, p.x, p.y, u < 0.4 ? 2 : 1, "#ffffff", ARCANE[6], 1 - u);
    if (u < 0.5) glowPx(ctx, p.x, p.y, 4, ARCANE[5], 0.24 * (1 - u));
  }
  // a faint charge point before the pen starts, so the opening frame already reads
  if (t < PEN[0]) {
    const p = projectWorld(project, { x: center.x, y: center.y, z: 0.6 });
    glowPx(ctx, p.x, p.y, 6, ARCANE[5], 0.22 * (1 - t / PEN[0]));
  }
}

/** The residual cooling dish + flickering embers that survive the circle (the one-shot tail). */
function drawResiduals(ctx, project, t, center, seed) {
  const fade = 1 - smooth(GONE, DURATION - 0.02, t);
  if (fade > 0.01) {
    groundDisc(ctx, project, center, R, {
      step: 4,
      alphaAt: (u) => 0.14 * fade * (1 - u),
      colorAt: () => ARCANE[2],
    });
  }
  for (const e of residualsOf(center, seed)) {
    const age = t - e.born;
    if (age < 0 || age > e.life) continue;
    const u = age / e.life;
    const p = projectWorld(project, { x: center.x + Math.cos(e.angle) * e.dist, y: center.y + Math.sin(e.angle) * e.dist, z: 0.5 });
    px(ctx, p.x, p.y, e.hot > 0.6 ? ARCANE[5] : ARCANE[4], (1 - u) * 0.9);
    if (u < 0.4) glowPx(ctx, p.x, p.y, 4, ARCANE[4], 0.2 * (1 - u));
  }
}

/** The release: the floor itself flashes white and the two shock bands rip out. */
function drawGroundFlash(ctx, project, t, center) {
  const age = t - FLASH;
  if (age < 0 || age > 0.34) return;
  const k = 1 - age / 0.34;
  groundDisc(ctx, project, center, 12 + 24 * (1 - k), {
    step: 3,
    alphaAt: (u) => clamp(k * (1 - u)) * 0.9,
    colorAt: (u) => (u < 0.45 ? "#ffffff" : u < 0.8 ? ARCANE[6] : ARCANE[4]),
  });
  for (const ring of shockRings(t)) {
    groundNovaBand(ctx, project, center, {
      radius: ring.radius,
      thickness: ring.thickness,
      ramp: [ARCANE[3], ARCANE[4], ARCANE[5], ARCANE[6], "#ffffff"],
      alpha: ring.alpha,
      hot: false,
      layers: [
        { inset: 0, color: "#ffffff", alpha: ring.alpha * 0.8 },
        { inset: Math.max(1, ring.thickness * 0.5), color: ARCANE[6], alpha: ring.alpha * 0.55 },
        { inset: Math.max(1, ring.thickness * 0.9), color: ARCANE[4], alpha: ring.alpha * 0.4 },
      ],
      segments: Math.max(28, Math.ceil(ring.radius * 1.6)),
    });
  }
}

// ---- drawing: the world content (runes / column / particles) --------------------------------------

/** One standing rune glyph: bottom row sits on its rim ground point lifted by z. */
function drawRune(ctx, project, center, rune, t, seed) {
  const st = runeState(rune.k, t);
  if (!st.visible) return;
  const hot = st.lit < 0.07 || (t > FLASH && t < FLASH + 0.07);
  const p = projectWorld(project, { x: center.x + rune.x, y: center.y + rune.y, z: st.z });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const glyph = GLYPHS[rune.k % GLYPHS.length];
  const body = hot ? "#ffffff" : level(t) > 0.8 ? "#ffffff" : ARCANE[6];
  const under = hot ? ARCANE[5] : ARCANE[3];
  const alpha = 1 - st.gone;
  // a darker pixel-lower under-row gives the glyph thickness against the ground
  for (let row = 0; row < glyph.length; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      if (glyph[row][col] !== "#") continue;
      px(ctx, X + col - 1, Y + row + 1, under, alpha * 0.8);
    }
  }
  for (let row = 0; row < glyph.length; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      if (glyph[row][col] !== "#") continue;
      px(ctx, X + col - 1, Y + row, body, alpha);
    }
  }
  if (st.lit >= 0 && st.lit < 0.1) {
    sparkle(ctx, X, Y - 1, Math.round(4 * (1 - st.lit / 0.1)) + 1, ARCANE[6], ARCANE[5], 0.6);
  }
  glowPx(ctx, X, Y - 1, 6, ARCANE[5], (0.24 + 0.22 * level(t)) * alpha);
  // a little pool of light where the rune stands, tying it to the floor
  const foot = projectWorld(project, { x: center.x + rune.x, y: center.y + rune.y, z: 0 });
  glowPx(ctx, foot.x, foot.y, 4, ARCANE[4], 0.16 * alpha);
  void seed;
}

/** The banded column of light: rows stacked up world z with wandering strands, pulses and climbing halos. */
function drawColumn(ctx, project, t, center, seed) {
  if (t < FLASH - 0.22 || t > BREAK + 0.6) return;
  const S = sanitizeSeed(seed, defaultSeed);
  if (t < FLASH) {
    // the pre-flash thread climbing out of the floor (world-height glow column, shared primitive)
    const a = smooth(FLASH - 0.22, FLASH - 0.04, t);
    const topZ = TOP * 0.92 * ease.outCubic(a);
    if (topZ > 1) {
      worldGlowColumn(ctx, project, { x: center.x, y: center.y }, {
        z0: 0,
        z1: topZ,
        radius: 1.9,
        color: "#ffffff",
        alpha: a,
        rows: Math.max(12, Math.round(topZ * 1.7)),
        fadeTop: true,
      });
    }
    const top = projectWorld(project, { x: center.x, y: center.y, z: topZ });
    glowPx(ctx, top.x, top.y, 8, ARCANE[6], 0.5 * a);
    glowPx(ctx, top.x, top.y - 4, 12, ARCANE[5], 0.28 * a);
    return;
  }
  const u = t - FLASH;
  const brk = clamp((t - BREAK) / 0.45);
  const fade = columnFade(t);
  if (fade <= 0.01) return;
  const topZ = columnTopZ(t);
  const wWorld = COL_HALF * columnWidthK(t);
  const white = u < 0.067;
  const rows = Math.max(3, Math.round(topZ / 1.1));
  for (let r = 0; r <= rows; r += 1) {
    const z = (r / rows) * topZ;
    const h = z;
    const ww = wWorld * (1 + 0.5 * Math.exp(-Math.max(0, h) / 6));
    const pulse = fract(h * 0.022 - u * 2.6) < 0.07 ? 1 : 0;
    const p = projectWorld(project, { x: center.x, y: center.y, z });
    const Y = Math.round(p.y);
    const x0 = Math.floor(-ww * 1.3);
    const x1 = Math.ceil(ww * 1.3);
    let runStart = null;
    let runLv = -1;
    let runA = 0;
    const flush = (endX) => {
      if (runStart === null) return;
      const len = endX - runStart;
      if (len > 0) rect(ctx, p.x + runStart, Y, len, 1, COL[clamp(runLv, 0, COL.length - 1)], runA);
      runStart = null;
      runLv = -1;
    };
    for (let sx = x0; sx < x1; sx += 1) {
      const q = Math.abs(sx + 0.5) / ww;
      if (q > 1.3) {
        flush(sx);
        continue;
      }
      // as the beam breaks, holes open and grow and drift upward until only shards are left
      if (brk > 0) {
        const n = rand(S, Math.round(sx * 13 + 500), Math.round(h * 7 + (t - BREAK) * 60), 470);
        if (n * 0.5 + 0.5 < brk * 1.25 - 0.1) {
          flush(sx);
          continue;
        }
      }
      let lv = q < 0.2 ? 0 : q < 0.42 ? 1 : q < 0.66 ? 2 : q < 0.88 ? 3 : 4;
      for (const s of STRANDS) {
        if (Math.abs((sx + 0.5) / ww - s.o - 0.05 * Math.sin(t * s.f + s.o * 9)) < s.w) lv = Math.max(0, lv - 1);
      }
      if (white) lv = 0;
      else lv = Math.max(0, lv - pulse);
      let alpha = (q < 0.88 ? 1 : (1.3 - q) / 0.42) * fade;
      if (alpha <= bayer(p.x + sx, Y) * (q < 0.66 ? 0.2 : 1)) {
        flush(sx);
        continue;
      }
      if (runStart !== null && (lv !== runLv || Math.abs(alpha - runA) > 0.2)) flush(sx);
      if (runStart === null) {
        runStart = sx;
        runLv = lv;
        runA = alpha;
      }
    }
    flush(x1);
    if ((Math.round(h) & 7) === 0 && h < TOP - ww * 2.4 - 8) glowPx(ctx, p.x, p.y, Math.min(10, ww * 0.8 + 5), ARCANE[5], 0.18 * fade);
  }
  // halos climbing the shaft (world-plane rings at real heights)
  for (let i = 0; i < 6; i += 1) {
    const k = (t - (FLASH + 0.08 + i * 0.16)) / 0.8;
    if (k < 0 || k > 1) continue;
    const rx = COL_HALF * 1.4 * (1 + k * 0.35);
    const zc = 4 + ease.outQuad(k) * TOP * 0.9;
    const n = Math.max(20, Math.ceil(rx * 2.4));
    let prev = null;
    for (let j = 0; j <= n; j += 1) {
      const g = (j / n) * TAU;
      const p = projectWorld(project, { x: center.x + Math.cos(g) * rx, y: center.y + Math.sin(g) * rx, z: zc });
      if (prev) linePx(ctx, prev.x, prev.y, p.x, p.y, k < 0.3 ? "#ffffff" : ARCANE[6], (1 - k) * fade * (Math.sin(g) < 0 ? 0.6 : 1));
      prev = p;
    }
  }
  // white-hot where the beam meets the floor
  const base = projectWorld(project, { x: center.x, y: center.y, z: 0 });
  glowPx(ctx, base.x, base.y, 16, ARCANE[6], 0.4 * fade);
  glowPx(ctx, base.x, base.y - 18, 26, ARCANE[4], 0.16 * fade);
}

/** The white release flare: a world-anchored bloom just above the floor + the ground flash behind it. */
function drawRelease(ctx, project, t, center) {
  const age = t - FLASH;
  if (age < 0 || age > 0.24) return;
  const k = 1 - age / 0.24;
  const p = projectWorld(project, { x: center.x, y: center.y, z: 8 });
  glowPx(ctx, p.x, p.y, 14 + 10 * k, ARCANE[6], 0.55 * k);
  glowPx(ctx, p.x, p.y - 8, 20 + 14 * k, "#ffffff", 0.3 * k);
  px(ctx, p.x, p.y, "#ffffff", k);
  sparkle(ctx, p.x, p.y, 2 + Math.round(4 * k), ARCANE[6], ARCANE[5], k);
}

/** The gathering: motes of light rushing in along the floor to the heart of the circle. */
function drawGather(ctx, project, t, center, seed) {
  for (const mote of gatherOf(center, seed)) {
    const age = t - mote.born;
    if (age < 0 || age > mote.life) continue;
    const u = clamp(age / mote.life);
    const d = mote.dist * (1 - ease.inCubic(u));
    const prevD = mote.dist * (1 - ease.inCubic(Math.max(0, u - 0.14)));
    const wp = { x: center.x + Math.cos(mote.angle) * d, y: center.y + Math.sin(mote.angle) * d, z: 1 + (1 - u) * 3 };
    const prev = { x: center.x + Math.cos(mote.angle) * prevD, y: center.y + Math.sin(mote.angle) * prevD, z: 1 + (1 - u) * 3 };
    const p = projectWorld(project, wp);
    const q = projectWorld(project, prev);
    linePx(ctx, q.x, q.y, p.x, p.y, ARCANE[5], 0.7 * (1 - u));
    px(ctx, p.x, p.y, u < 0.3 ? "#ffffff" : ARCANE[6], 0.9);
  }
}

/** Sparks / stars / floor spray thrown by the release. */
function drawBurst(ctx, project, t, center, seed) {
  for (const spark of sparksOf(center, seed)) {
    const age = t - FLASH;
    if (age < 0 || age > spark.life) continue;
    const k = 1 - age / spark.life;
    const pos = sparkPos(spark, t);
    if (pos.z > 0.3) {
      const prevAge = Math.max(0, Math.min(age, spark.tLand) - 0.03);
      const prev = sparkPos(spark, FLASH + prevAge);
      const p = projectWorld(project, pos);
      const q = projectWorld(project, prev);
      linePx(ctx, q.x, q.y, p.x, p.y, k > 0.5 ? "#ffffff" : ARCANE[5], k);
      px(ctx, p.x, p.y, k > 0.6 ? "#ffffff" : ARCANE[6]);
      if (k > 0.4) glowPx(ctx, p.x, p.y, 3, ARCANE[5], 0.2 * k);
    } else {
      const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.4 });
      px(ctx, p.x, p.y, k > 0.4 ? ARCANE[6] : ARCANE[4], k);
    }
  }
  const star = (list, ttlScale) => {
    for (const s of list) {
      const age = t - s.born;
      if (age < 0 || age > s.life) continue;
      const u = age / s.life;
      const z = s.z0 + s.rise * ease.outQuad(u) * ttlScale;
      const wp = { x: s.x0 + s.dx * u, y: s.y0 + s.dy * u, z };
      const p = projectWorld(project, wp);
      sparkle(ctx, p.x, p.y, Math.max(1, Math.round(s.size * (1 - u * 0.4))), u < 0.35 ? "#ffffff" : ARCANE[6], ARCANE[5], 1 - u);
      if (u < 0.4) glowPx(ctx, p.x, p.y, 4, ARCANE[5], 0.2 * (1 - u));
    }
  };
  star(starsOf(center, seed), 1);
  star(floorStarsOf(center, seed), 0.5);
  // stars shed by the standing column
  const S = sanitizeSeed(seed, defaultSeed);
  for (let j = 0; j < 18; j += 1) {
    const born = FLASH + rand(S, j, 520) * (BREAK - FLASH);
    const age = t - born;
    if (age < 0 || age > 0.75) continue;
    const u = age / 0.75;
    const z0 = 4 + rand(S, j, 521) * TOP * 0.75;
    const wp = {
      x: center.x + (rand(S, j, 522) - 0.5) * COL_HALF * 2.4 + (rand(S, j, 523) - 0.5) * 14 * u,
      y: center.y + (rand(S, j, 524) - 0.5) * 6,
      z: z0 + 36 * u,
    };
    const p = projectWorld(project, wp);
    sparkle(ctx, p.x, p.y, u < 0.3 ? 2 : 1, ARCANE[6], ARCANE[5], 1 - u);
  }
}

/** The breaking column's glints and the collapsing light. */
function drawBreakGlints(ctx, project, t, center, seed) {
  for (const g of breakGlintsOf(center, seed)) {
    const age = t - g.born;
    if (age < 0 || age > g.life) continue;
    const u = age / g.life;
    const wp = { x: g.x0 + g.dx * u, y: g.y0, z: g.z0 + g.rise * ease.outQuad(u) };
    const p = projectWorld(project, wp);
    sparkle(ctx, p.x, p.y, Math.max(1, Math.round(g.size * (1 - u * 0.5))), u < 0.3 ? "#ffffff" : ARCANE[6], ARCANE[5], 1 - u);
    if (u < 0.3) glowPx(ctx, p.x, p.y, 4, ARCANE[5], 0.18 * (1 - u));
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const center = centerOf(options.resolveAnchor);
  const groundPoint = { x: center.x, y: center.y };
  const items = [];

  // ---- ground layer: the drawing circle / shock bands / release flash / cooling tail ------------------
  items.push(groundItem("magic-circle-floor", groundPoint, (ctx, project) => {
    if (time < GONE) drawFloorCircle(ctx, project, time, center, seed);
    else drawResiduals(ctx, project, time, center, seed);
  }));
  if (time >= FLASH && time < FLASH + 0.5) {
    items.push(groundItem("magic-circle-shock", groundPoint, (ctx, project) => drawGroundFlash(ctx, project, time, center)));
  }

  // ---- world layer: runes on the rim --------------------------------------------------------------
  for (const rune of runeSites(seed)) {
    const st = runeState(rune.k, time);
    if (!st.visible) continue;
    items.push(
      worldItem(`magic-circle-rune-${rune.k}`, { x: center.x + rune.x, y: center.y + rune.y }, (ctx, project) => {
        drawRune(ctx, project, center, rune, time, seed);
      }),
    );
  }

  // ---- world layer: gathering light + the flash / column / break / burst -----------------------------
  if (time >= RUNES[1] - 0.1 && time < FLASH - 0.02) {
    items.push(worldItem("magic-circle-gather", groundPoint, (ctx, project) => drawGather(ctx, project, time, center, seed)));
  }
  if (time >= FLASH - 0.22 && time <= BREAK + 0.6) {
    items.push(worldItem("magic-circle-column", groundPoint, (ctx, project) => drawColumn(ctx, project, time, center, seed)));
  }
  if (time >= FLASH && time < FLASH + 0.24) {
    items.push(worldItem("magic-circle-release", { x: center.x, y: center.y }, (ctx, project) => drawRelease(ctx, project, time, center)));
  }
  if (time >= FLASH && time < 3.1) {
    items.push(worldItem("magic-circle-burst", groundPoint, (ctx, project) => drawBurst(ctx, project, time, center, seed)));
  }
  if (time >= BREAK) {
    items.push(worldItem("magic-circle-glints", groundPoint, (ctx, project) => drawBreakGlints(ctx, project, time, center, seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx magic-circle-cast, MIT) for the horizontal reference canvas. */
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
    pen: PEN,
    pen2: PEN2,
    inner: INNER,
    star: STAR,
    runes: RUNES,
    flash: FLASH,
    break: BREAK,
    gone: GONE,
    duration: DURATION,
    outerRadius: R,
    outerRadius2: R2,
    innerRadius: RI,
    runeRadius: RR,
    runeCount: NRUNE,
    columnTop: TOP,
    columnHalfWidth: COL_HALF,
  }),
  centerOf,
  level,
  outerDrawn,
  ringDrawn,
  runeSites,
  runeState,
  runeAngle,
  runeLit,
  runeOut,
  outerAt,
  innerAt,
  columnTopZ,
  columnWidthK,
  columnFade,
  shockRings,
  sparksOf,
  starsOf,
  floorStarsOf,
  gatherOf,
  glintsOf,
  breakGlintsOf,
  residualsOf,
});