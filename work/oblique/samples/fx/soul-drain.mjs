// Sample — Pixelfx shadow/soul-drain, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/shadow/soul-drain.js` at 5294518c (vendored copy under ../vendor/pixelfx/;
// MIT). Beats kept: pale souls are torn loose off the target, dragged down a funnel of streamlines (a faint line the
// whole way, bright dashes riding it inward, all brighter as it narrows) into a black crystal vessel, and the
// vessel's heart flares violet as each soul lands (four times per cycle); motes circle the crystal, a pale haze
// curls off the souls' origin, and the upstream 3.2 s cycle is preserved.
//
// Oblique rebuild (FD class: persistent drain loop):
//   * the vessel is a *world object* floating in front of the caster (`caster.hit@0` + facing offset), and the
//     funnel is a bundle of 11 world-space cubic Beziers from scattered start points around the target's captured
//     chest to the vessel mouth. Both endpoints are captured at fixed effect-local time 0, so the geometry is a
//     frozen world construction, not a screen overlay;
//   * four souls follow the upstream timing exactly: `born = (j + 0.15 + rand*0.5) * D/4`, travel 1.45 s, progress
//     `u = (age/TRAVEL)^1.8`; every value that drives a pixel is derived from the *integer-millisecond* loop phase
//     (birth times are whole ms, ages are wrapped integers), so `frameAt(t)` === `frameAt(t + duration)` bit for
//     bit and the four arrivals pulse the vessel at fixed phases;
//   * each soul draws a pale head with hollow eyes and a wavering tail sampled from its own streamline at fixed
//     time lags (the tail is world-space history), plus a birth ring at its streamline start and a landing ring on
//     the crystal;
//   * the crystal is a camera-facing pixel sprite drawn at the projected world centre (contract: camera-facing
//     sprites are screen-space), its facets lit from inside by the summed landing pulse, with circling motes drawn
//     in front/behind according to a closed-form phase;
//   * the floor always carries a faint violet pool + shadow under the crystal, so no frame (including the loop
//     seam) is ever empty.

import { TAU, clamp, ease, fitPalette, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, ellipseRing, glowPx, groundDisc, linePx, projectWorld, px, rect, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/shadow/soul-drain.js";

export const id = "soul-drain";
export const name = "灵魂汲取";
export const referenceEffectId = "pixelfx:shadow/soul-drain";
export const duration = 3.2; // upstream loop duration, unchanged
export const loop = true;
export const defaultSeed = 8;
export const description =
  "灵魂汲取循环：4 条苍白灵魂按上游相位从受击者被抽出，沿 11 条漏斗光带被拖进施法者侧的黑色水晶容器，逐次落地令容器泛紫；全部相位由毫秒量化后的 loop phase 推导，3.2s 接缝逐位相等。";

export const keyframes = Object.freeze([
  { t: 0.16, label: "第一条灵魂被抽出" },
  { t: 0.62, label: "灵魂沿漏斗下坠" },
  { t: 1.05, label: "第一次落地 / 容器泛紫" },
  { t: 1.8, label: "连续抽取与漏斗流光" },
  { t: 2.6, label: "第三次落地脉冲" },
  { t: 3.14, label: "第四条灵魂入瓶 / 循环接缝" },
]);

// ---- timeline / loop ----------------------------------------------------------------------------

const DUR = duration; // 3.2
const DUR_MS = Math.round(DUR * 1000); // 3200
const SOUL_COUNT = 4; // upstream SOULS
const SOUL_STEP_MS = DUR_MS / SOUL_COUNT; // 800 ms slots
const TRAVEL = 1.45; // upstream TRAVEL (s)
const TRAVEL_MS = Math.round(TRAVEL * 1000); // 1450 ms — whole ms, so landing beats are exact
const LINE_COUNT = 11; // upstream LINES
const STREAK_COUNT = 22; // upstream streak cycle count
const HAZE_COUNT = 10; // upstream pale-haze cycle count
const SOUL_TAIL_STEP_MS = 28; // tail sample spacing (whole ms, so the tail is seam-exact)
const LANDING_LIFE_MS = 300; // landing ring / heart flash window
const VESSEL_W = 8; // crystal half width (design px, upstream W=9 at 208x120)
const VESSEL_UP = 12;
const VESSEL_DN = 10;
const VESSEL_Z = 13; // crystal centre height above the caster's chest anchor
const VESSEL_FORWARD = 10; // crystal centre offset in front of the caster

/** Loop-safe effect time: whole-millisecond quantisation + modulo, so frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { ms: q, time: q / 1000, phase: q / DUR_MS };
}

const frac = (value) => ((value % 1) + 1) % 1;

// ---- palettes (upstream VOID + soul ramps, resampled to what this rebuild uses) ------------------

const REF_VOID = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#06040b", "#150c26", "#2a1150", "#461a84", "#6f2cc0", "#9d5cec", "#cfa6ff", "#f6eaff"];
const REF_SOUL = Array.isArray(original.meta.options?.soul) ? original.meta.options.soul : ["#2c3f66", "#7d9fd0", "#cfe6ff", "#ffffff"];
const VOID = fitPalette(REF_VOID, 8);
const SOUL = fitPalette(REF_SOUL, 4);
const WHITE = "#ffffff";
const CRYSTAL_EDGE = mixHex(VOID[5], "#0b0a10", 0.25);
const VIOLET_LIGHT = mixHex(VOID[5], "#ffffff", 0.25);

// ---- fixed-time captures ------------------------------------------------------------------------

const fallbackChest = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 13 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 13 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });

/**
 * Capture the frozen construction: the souls' source (the target's chest at t=0), the target feet (shadow) and the
 * vessel floating in front of the caster's chest (`caster.hit@0` + facing offset + fixed height).
 */
export function anchorsAt(resolveAnchor, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  const source = anchorOf(resolveAnchor, "target", "hit", 0, fallbackHit(f));
  const sourceFeet = anchorOf(resolveAnchor, "target", "feet", 0, fallbackFeet(f));
  const casterChest = anchorOf(resolveAnchor, "caster", "hit", 0, fallbackChest(f));
  const vessel = {
    x: casterChest.x + f.x * VESSEL_FORWARD,
    y: casterChest.y + f.y * VESSEL_FORWARD,
    z: casterChest.z + VESSEL_Z,
  };
  return { source, sourceFeet, casterChest, vessel };
}
export const castAnchors = anchorsAt; // alias used by the shared test template

/** Integer birth time (ms inside the loop) of soul j — the upstream `(j + 0.15 + rand*0.5) * D/4`. */
export function soulBornMs(j, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Math.round((j + 0.15 + rand(S, j, 7) * 0.5) * SOUL_STEP_MS);
}

/** Streamline table: 11 world-space cubic Beziers from scattered points around the target chest to the vessel. */
export function lineSpecs(anchors, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const { source, vessel } = anchors;
  const dx = vessel.x - source.x;
  const dy = vessel.y - source.y;
  const len = Math.hypot(dx, dy) || 1;
  const dir = { x: dx / len, y: dy / len };
  const perp = { x: -dir.y, y: dir.x };
  const mouth = { x: vessel.x, y: vessel.y, z: vessel.z - 4 };
  const out = [];
  for (let i = 0; i < LINE_COUNT; i += 1) {
    const lateral = randRange(S, i, 1, -34, 32);
    const back = randRange(S, i, 2, 2, 26);
    const height = randRange(S, i, 3, 2, 40);
    const bend = randRange(S, i, 4, -16, 16);
    const bendZ = randRange(S, i, 5, -8, 18);
    const start = {
      x: source.x - dir.x * back + perp.x * lateral,
      y: source.y - dir.y * back + perp.y * lateral,
      z: source.z + height,
    };
    out.push({
      i,
      start,
      mouth,
      c1: { x: start.x + (mouth.x - start.x) * 0.34 + perp.x * bend, y: start.y + (mouth.y - start.y) * 0.34 + perp.y * bend, z: start.z + (mouth.z - start.z) * 0.34 + bendZ },
      c2: { x: start.x + (mouth.x - start.x) * 0.8 + perp.x * bend * 0.25, y: start.y + (mouth.y - start.y) * 0.8 + perp.y * bend * 0.25, z: start.z + (mouth.z - start.z) * 0.8 },
    });
  }
  return out;
}

/** Point along streamline i at parameter u (0 = its start, 1 = the vessel mouth). */
export function alongAt(line, u) {
  const v = 1 - u;
  const a = v * v * v;
  const b = 3 * v * v * u;
  const c = 3 * v * u * u;
  const d = u * u * u;
  return {
    x: a * line.start.x + b * line.c1.x + c * line.c2.x + d * line.mouth.x,
    y: a * line.start.y + b * line.c1.y + c * line.c2.y + d * line.mouth.y,
    z: a * line.start.z + b * line.c1.z + c * line.c2.z + d * line.mouth.z,
  };
}

/** Per-soul landing pulse: exp decay of the time since each soul reached the crystal (whole-ms, seam-exact). */
export function landingsAt(t, seed = defaultSeed) {
  const { ms } = loopTime(t);
  const out = [];
  for (let j = 0; j < SOUL_COUNT; j += 1) {
    const born = soulBornMs(j, seed);
    const landing = (born + TRAVEL_MS) % DUR_MS;
    const since = (ms - landing + DUR_MS) % DUR_MS;
    const active = since < 1000;
    out.push({ j, born, landing, since, active, pulse: active ? Math.exp(-since / 140) : 0 });
  }
  return out;
}

/** Summed crystal flare at loop time t (upstream `landings`, capped at 1.4). */
export function pulseAt(t, seed = defaultSeed) {
  let f = 0;
  for (const landing of landingsAt(t, seed)) f += landing.pulse;
  return Math.min(1.4, f);
}

/** Pure per-soul state at effect time t: born/age (whole ms), travel progress, world point and streamline. */
export function soulsAt(t, options = {}) {
  const { ms } = loopTime(t);
  const seed = options.seed ?? defaultSeed;
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const anchors = options.anchors ?? anchorsAt(options.resolveAnchor, facing);
  const lines = options.lines ?? lineSpecs(anchors, seed);
  const out = [];
  for (let j = 0; j < SOUL_COUNT; j += 1) {
    const born = soulBornMs(j, seed);
    const ageMs = (ms - born + DUR_MS) % DUR_MS;
    const active = ageMs <= TRAVEL_MS;
    const u = Math.pow(clamp(ageMs / TRAVEL_MS), 1.8);
    const line = lines[Math.floor(rand(sanitizeSeed(seed, defaultSeed), j, 8) * LINE_COUNT) % LINE_COUNT];
    out.push({
      j,
      born,
      ageMs,
      active,
      u,
      line,
      world: active ? alongAt(line, u) : null,
      near: smooth(0.82, 1, u),
      landingMs: (born + TRAVEL_MS) % DUR_MS,
    });
  }
  return out;
}

/** Pale haze motes drifting up off the souls' origin (closed-form, keyed on the quantised phase). */
export function hazeAt(phase, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < HAZE_COUNT; i += 1) {
    const life = randRange(S, i, 21, 0.8, 1.3);
    const local = frac(phase + rand(S, i, 22));
    const age = local * DUR;
    if (age > life) continue;
    const u = age / life;
    out.push({
      i,
      age,
      u,
      ox: randRange(S, i, 23, -26, 30),
      oy: randRange(S, i, 24, -20, 20),
      rise: randRange(S, i, 25, 14, 30),
    });
  }
  return out;
}

/** Bright streaks racing down the funnel: each is born at a fixed phase and accelerates inward (upstream cycle). */
export function streaksAt(phase, lines, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < STREAK_COUNT; i += 1) {
    const life = randRange(S, i, 31, 0.4, 0.7);
    const local = frac(phase + rand(S, i, 32));
    const age = local * DUR;
    if (age > life) continue;
    const line = lines[Math.floor(rand(S, i, 33) * LINE_COUNT) % LINE_COUNT];
    const u0 = randRange(S, i, 34, 0.15, 0.5);
    const k = Math.pow(age / life, 2.2);
    const q = u0 + (1 - u0) * k;
    const age2 = Math.max(0, age - 0.06);
    const q2 = u0 + (1 - u0) * Math.pow(age2 / life, 2.2);
    out.push({ i, line, q, q2, world: alongAt(line, q), tail: alongAt(line, q2), u: q });
  }
  return out;
}

// ---- drawing: floor shadow + violet pool under the crystal --------------------------------------

function drawFloor(ctx, project, anchors, pulse, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const vessel = anchors.vessel;
  const ground = { x: vessel.x, y: vessel.y };
  const p = projectWorld(project, { x: ground.x, y: ground.y, z: 0 });
  // the crystal's shadow + the light it spills on the floor
  groundDisc(ctx, project, ground, 9, {
    step: 1,
    alphaAt: (u) => 0.3 * (1 - u) * (1 - u),
    colorAt: () => "#0b0a10",
  });
  groundDisc(ctx, project, ground, 15, {
    step: 2,
    alphaAt: (u) => (0.1 + 0.14 * clamp(pulse)) * (1 - u),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 41) > 0.62 ? VOID[3] : VOID[2]),
  });
  glowPx(ctx, p.x, p.y, 14 + 8 * clamp(pulse), VOID[4], 0.16 + 0.12 * clamp(pulse));
  // faint rune ring on the floor under the vessel
  const radius = 11 + 1.6 * Math.sin(pulse * 3);
  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * TAU + pulse * 0.7;
    const q = projectWorld(project, { x: ground.x + Math.cos(a) * radius, y: ground.y + Math.sin(a) * radius, z: 0 });
    px(ctx, q.x, q.y, i % 3 === 0 ? VOID[4] : VOID[2], 0.4 + 0.25 * clamp(pulse));
  }
}

// ---- drawing: the funnel (streamlines + inward dashes + streaks + haze) -------------------------

function drawFunnel(ctx, project, anchors, lines, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  // faint full-length streamlines, brighter as they narrow toward the crystal
  for (const line of lines) {
    let prev = projectWorld(project, alongAt(line, 0));
    for (let s = 1; s <= 46; s += 1) {
      const u = s / 46;
      const q = projectWorld(project, alongAt(line, u));
      linePx(ctx, prev.x, prev.y, q.x, q.y, u > 0.6 ? VOID[3] : VOID[2], 0.28 + 0.42 * u);
      prev = q;
    }
  }
  // dashes riding the lines inward (upstream `dash` recipe, phase-driven so it closes on the seam)
  for (const line of lines) {
    const ph = frac(phase + (line.i * 0.37) / DUR);
    for (let s = 1; s <= 60; s += 1) {
      const u = s / 60;
      const dash = frac(u * 5 - ph * 10 + line.i * 0.3);
      if (dash >= 0.16) continue;
      const q = projectWorld(project, alongAt(line, u));
      px(ctx, q.x, q.y, u > 0.7 ? VOID[7] : u > 0.35 ? VOID[6] : VOID[5], 0.85);
    }
  }
  // streaks racing down the funnel, faster as they close on the vessel, white at the head
  for (const streak of streaksAt(phase, lines, S)) {
    const a = projectWorld(project, streak.world);
    const b = projectWorld(project, streak.tail);
    linePx(ctx, b.x, b.y, a.x, a.y, streak.u > 0.7 ? WHITE : streak.u > 0.35 ? VOID[6] : VOID[4], 0.8);
    glowPx(ctx, a.x, a.y, 4, VOID[6], 0.3);
  }
  // pale haze curling up off the souls' origin
  for (const mote of hazeAt(phase, S)) {
    const world = {
      x: anchors.source.x + mote.ox + Math.sin(mote.age * 1.7 + mote.i) * 2.2,
      y: anchors.source.y + mote.oy,
      z: anchors.source.z + mote.rise * (1 - Math.exp(-mote.age / 0.9)),
    };
    const q = projectWorld(project, world);
    px(ctx, q.x, q.y, SOUL[2], (1 - mote.u) * 0.8);
    glowPx(ctx, q.x, q.y, 4, SOUL[1], 0.2 * (1 - mote.u));
  }
  // glow pooled at the neck of the funnel
  const neck = projectWorld(project, { x: anchors.vessel.x, y: anchors.vessel.y, z: anchors.vessel.z - 5 });
  glowPx(ctx, neck.x, neck.y, 26, VOID[4], 0.2);
}

// ---- drawing: the black crystal vessel ----------------------------------------------------------

function drawVessel(ctx, project, anchors, phase, pulse, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const v = anchors.vessel;
  const center = projectWorld(project, v);
  const bob = Math.sin(phase * TAU) * 1.5; // whole frequency per loop -> seam-exact
  const y0 = Math.round(center.y + bob);
  const X = Math.round(center.x);
  const f = clamp(pulse);
  // crystal body: dark facets, a hard ridge, violet light from inside, a heart of stolen light
  for (let dy = -VESSEL_UP; dy <= VESSEL_DN; dy += 1) {
    const half = dy < 0 ? VESSEL_W * (1 + dy / VESSEL_UP) : VESSEL_W * (1 - dy / VESSEL_DN);
    if (half <= 0) continue;
    for (let dx = -Math.ceil(half); dx <= Math.ceil(half); dx += 1) {
      if (Math.abs(dx) > half + 0.6) continue;
      let color;
      if (Math.abs(dx) > half - 0.4) color = f > 0.5 ? VOID[6] : CRYSTAL_EDGE;
      else if (Math.abs(dx + dy * 0.12) < 0.6) color = f > 0.3 ? VOID[7] : VOID[5];
      else if (Math.abs(dx) + Math.abs(dy - 1) < 2.4 + f * 1.4) color = f > 0.4 ? WHITE : VOID[6];
      else if (dx < 0) color = dy < 0 ? (f > 0.2 ? VOID[5] : VOID[4]) : VOID[3];
      else color = dy < 0 ? VOID[2] : VOID[1];
      px(ctx, X + dx, y0 + dy, color, 1);
    }
  }
  // the light the crystal throws
  glowPx(ctx, X, y0, 20 + 10 * f, VOID[5], 0.35 + 0.4 * f);
  glowPx(ctx, X, y0 + 1, 6, WHITE, 0.2 + 0.5 * f);
  // motes circling the crystal: in front when sin > 0, behind otherwise (drawn in one pass here)
  for (let k = 0; k < 6; k += 1) {
    const a = TAU * 2 * phase + (k * TAU) / 6;
    const ex = Math.cos(a) * 14;
    const ey = Math.sin(a) * 4.6 - 2;
    const z = Math.sin(a);
    px(ctx, X + ex, y0 + ey, z > 0 ? VOID[7] : VOID[4], 1);
    if (z > 0) glowPx(ctx, X + ex, y0 + ey, 4, VOID[6], 0.3);
  }
  // landing flashes: a ring off the crystal for every soul that arrived less than 0.3 s ago
  for (const landing of landingsAt(phase * DUR, S)) {
    if (!landing.active || landing.since >= LANDING_LIFE_MS) continue;
    const k = landing.since / LANDING_LIFE_MS;
    const rr = 5 + 16 * ease.outCubic(k);
    ellipseRing(ctx, X, y0, rr, rr * 0.78, k < 0.4 ? WHITE : k < 0.7 ? VOID[6] : VOID[4], 1 - k);
    if (k < 0.35) sparkle(ctx, X, y0, 1 + Math.round(2 * (1 - k / 0.35)), WHITE, VOID[6], 1 - k / 0.35);
  }
  // a soft halo brightening with the summed flare
  glowPx(ctx, X, y0, 14 + 8 * f, VIOLET_LIGHT, 0.12 + 0.16 * f);
}

// ---- drawing: one pale soul (head + wavering tail) ----------------------------------------------

const headRadius = (near) => 2.7 - near * 1.2;

function drawSoul(ctx, project, soul) {
  const age = soul.ageMs / 1000;
  // the tail: a wavering wisp, pale near the head, thinning to violet; sampled from the soul's own streamline
  for (let k = 14; k >= 1; k -= 1) {
    const ageKMs = Math.max(0, soul.ageMs - k * SOUL_TAIL_STEP_MS);
    const uK = Math.pow(clamp(ageKMs / TRAVEL_MS), 1.8);
    const world = alongAt(soul.line, uK);
    const q = projectWorld(project, world);
    const wob = Math.sin(age * 12 + k * 0.8 + soul.j) * k * 0.16;
    const r = Math.max(0.5, 2.6 - k * 0.17);
    const color = k < 4 ? SOUL[2] : k < 9 ? SOUL[1] : VOID[5];
    disc(ctx, q.x, q.y + wob, r, color, 0.75 * (1 - k / 15));
  }
  const p = projectWorld(project, soul.world);
  // the birth flash at the streamline start: the soul is torn out of the target
  if (age < 0.18) {
    const k = 1 - age / 0.18;
    const start = projectWorld(project, soul.line.start);
    ellipseRing(ctx, start.x, start.y, 3 + 9 * (1 - k), 3 + 9 * (1 - k) * 0.8, k > 0.5 ? SOUL[2] : SOUL[1], k);
    glowPx(ctx, start.x, start.y, 12, SOUL[1], 0.4 * k);
  }
  // the head: a pale round face, hollow eyes, an open mouth, a lit rim, squashed near the vessel
  const hr = headRadius(soul.near);
  disc(ctx, p.x, p.y, hr + 0.8, SOUL[1], 0.95);
  disc(ctx, p.x, p.y, hr, SOUL[2], 1);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  rect(ctx, X - 1, Y - 2, 1, 1, SOUL[3], 0.95);
  rect(ctx, X - 2, Y - 1, 1, 1, SOUL[3], 0.95);
  if (soul.near < 0.5) {
    rect(ctx, X - 2, Y, 1, 1, SOUL[0], 0.9);
    rect(ctx, X + 1, Y, 1, 1, SOUL[0], 0.9);
    rect(ctx, X, Y + 1, 1, 1, SOUL[0], 0.9);
    rect(ctx, X, Y + 2, 1, 1, SOUL[0], 0.9);
  }
  glowPx(ctx, p.x, p.y, 8, SOUL[1], 0.4);
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + duration))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const anchors = anchorsAt(options.resolveAnchor, facing);
  const lines = lineSpecs(anchors, seed);
  const pulse = pulseAt(phase * DUR, seed);
  const souls = soulsAt(phase * DUR, { seed, facing, anchors, lines });
  const items = [];

  // ---- ground layer: shadow + violet floor pool under the crystal ------------------------------
  items.push({
    id: "soul-drain-floor",
    layer: "ground",
    groundPoint: { x: anchors.vessel.x, y: anchors.vessel.y },
    draw(ctx, project) {
      drawFloor(ctx, project, anchors, pulse, seed);
    },
  });

  // ---- world layer: funnel, vessel, then each active soul (sorted by its own world ground point)
  items.push({
    id: "soul-drain-funnel",
    layer: "world",
    groundPoint: { x: anchors.vessel.x, y: anchors.vessel.y },
    draw(ctx, project) {
      drawFunnel(ctx, project, anchors, lines, phase, seed);
    },
  });
  items.push({
    id: "soul-drain-vessel",
    layer: "world",
    groundPoint: { x: anchors.vessel.x, y: anchors.vessel.y },
    vesselWorld: anchors.vessel,
    pulse,
    draw(ctx, project) {
      drawVessel(ctx, project, anchors, phase, pulse, seed);
    },
  });
  for (const soul of souls) {
    if (!soul.active) continue;
    items.push({
      id: `soul-drain-soul-${soul.j}`,
      layer: "world",
      groundPoint: { x: soul.world.x, y: soul.world.y },
      soulIndex: soul.j,
      u: soul.u,
      bornMs: soul.born,
      ageMs: soul.ageMs,
      worldPoint: { ...soul.world },
      lineIndex: soul.line.i,
      capture: "target.hit@0 -> vessel(caster.hit@0+offset)",
      draw(ctx, project) {
        drawSoul(ctx, project, soul);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx shadow/soul-drain, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "ground",
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

/** Loop phase in [0, 1) at effect time t (phaseAt(t) === phaseAt(t + k*duration)). */
export function phaseAt(t) {
  return loopTime(t).phase;
}

/** Pure state bundle: frozen anchors, funnel lines, souls and the crystal flare. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const { phase } = loopTime(t);
  const anchors = anchorsAt(resolveAnchor, facing);
  const lines = lineSpecs(anchors, seed);
  return {
    t,
    phase,
    anchors,
    lines,
    souls: soulsAt(t, { seed, facing, anchors, lines }),
    pulse: pulseAt(t, seed),
    landings: landingsAt(t, seed),
  };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    loop: true,
    soulCount: SOUL_COUNT,
    soulStepMs: SOUL_STEP_MS,
    travel: TRAVEL,
    travelMs: TRAVEL_MS,
    lineCount: LINE_COUNT,
    streakCount: STREAK_COUNT,
    hazeCount: HAZE_COUNT,
    tailStepMs: SOUL_TAIL_STEP_MS,
    landingLifeMs: LANDING_LIFE_MS,
    vesselForward: VESSEL_FORWARD,
    vesselZ: VESSEL_Z,
    upstreamDuration: original.meta.duration,
  }),
  palettes: Object.freeze({ void: VOID, soul: SOUL }),
  loopTime,
  phaseAt,
  soulBornMs,
  anchorsAt,
  captureAnchors: anchorsAt,
  castAnchors,
  lineSpecs,
  alongAt,
  soulsAt,
  landingsAt,
  pulseAt,
  hazeAt,
  streaksAt,
  stateAt,
});