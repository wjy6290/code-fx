// Sample — Pixelfx water/waterfall, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/water/waterfall.js` at 5294518c (vendored copy, see
// ../vendor/pixelfx/PROVENANCE.md). Beats kept: the river slides out of a notch and curls white over the lip, a
// deep sheet falls and splits into lit strands, the foot churns white with billows, spray beads are thrown clear
// and land in expanding rings, mist drifts sideways, the dark pool carries caustic light, a lit far rim and the
// falls' reflection, and three rings pulse across the water.
//
// Oblique rebuild:
//   * the fall is a real *terrain height difference*: the sample declares a rock outcrop prop
//     (`scene.props`, the host draws it with the shared stone-pillar art) and derives its two anchors from it —
//     `resolveAnchor("waterfall-cliff", "top", 0)` is the high outlet (z > 0) and
//     `resolveAnchor("waterfall-cliff", "base", 0)` is the low pool on the ground (z = 0). The height difference
//     `outlet.z - pool.z` is the prop's actual world height, not a constant the effect invents;
//   * the falling water curtain is authored in world space: every lane is a vertical world line at
//     `(outlet.x + lane, outlet.y, z)` from the outlet down to the pool, so the sheet projects straight down the
//     cliff face and, at every intermediate z, there are falling pixels between the two anchors;
//   * the pool, its caustics, the splash rings and the falls' reflection are projected ground-plane content
//     (`layer:"ground"`), so they hug the floor instead of being a screen-space ellipse. The pool centre is
//     derived from the resolved base anchor on every frame (`poolCenterFrom(poolOf(...))`), never from the
//     sample's declared fallback constants, so moving the host's outcrop prop moves the water sheet, the pool,
//     the churn, the mist, the splash beads/rings, the caustics and the reflection together;
//   * the whole effect loops over `duration = 2.0 s` (the upstream cycle, unchanged). Frame time is quantised to
//     integer milliseconds and reduced modulo the cycle. Every travelling texture (sliding dashes, lip glints,
//     caustics, rings) is a function of the loop phase with an integer cycle count; the falling-sheet texture is
//     indexed by a *continuous* cell phase that advances by whole cells and wraps modulo one whole loop, so no
//     internal flow wrap (and not the loop seam) tears the texture.

import { TAU, clamp, ease, fitPalette, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, glowPx, groundRing, px, projectWorld, rect, sparkle, worldLine, worldPx } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/water/waterfall.js";

export const id = "waterfall";
export const name = "瀑布";
export const referenceEffectId = "pixelfx:water/waterfall";
export const duration = 2.0;
export const loop = true;
export const defaultSeed = 5;
export const description = "崖顶水口（z=84）→ 沿崖面下落的水幕与分股水流 → 地面水潭：白浪、溅珠水环、飘移水雾与焦散光，2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "水口翻卷" },
  { t: 0.46, label: "水幕分股" },
  { t: 0.78, label: "落点白浪" },
  { t: 1.12, label: "水环扩散" },
  { t: 1.56, label: "水雾飘移" },
  { t: 1.92, label: "循环接缝" },
]);

// ---- terrain: the rock outcrop the fall pours from ------------------------------------------------

/** The outcrop prop declared to the scene host: the host draws it with the shared stone art. */
export const CLIFF = Object.freeze({
  id: "waterfall-cliff",
  name: "崖台",
  world: Object.freeze({ x: 45, y: 50 }),
  halfWidth: 22,
  height: 84,
});

/** The scene descriptor the host reads: a single outcrop prop, drawn by the host, anchored at base/top. */
export const scene = Object.freeze({
  props: Object.freeze([CLIFF]),
});

// ---- loop ----------------------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe frame time: quantised to whole ms, reduced modulo the cycle. frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

// ---- palettes (upstream defaults) ----------------------------------------------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : ["#0a1630", "#123063", "#1b5596", "#2a7fc4", "#45a9e3", "#86d3f5", "#cdf1ff", "#ffffff"];
const WATER = fitPalette(REF_PALETTE, 8);
// Wet rock for the outcrop lip / boulders at the foot (upstream water/_lib ROCK ramp, MIT).
const ROCK = ["#141219", "#221f2b", "#34303f", "#4a4558", "#655f74", "#8a8498"];
const FOAM = ["#e8fbff", "#cdf1ff", "#86d3f5"];

const FALL_W = 10; // half width of the falling sheet in world units (screen x == world x)
const DROPS = 80; // sheet rows from lip to pool
const SPLASH_COUNT = 20;
const BILLOW_COUNT = 26;
const MIST_COUNT = 8;
const STRAND_COUNT = 16;
const RING_COUNT = 3;
const POOL_FORWARD = 10; // the pool's surface centre sits this far in front of the outcrop's base anchor (world +y)
const FLOW_CYCLES = 6; // falling-sheet texture cycles per loop (integer => the seam is exact)
const FLOW_CELLS = 30; // texture cells a dash advances in one flow cycle

// ---- anchors -------------------------------------------------------------------------------------

/** High outlet anchor (z > 0): the top of the host-drawn outcrop. */
export function outletOf(resolveAnchor) {
  return anchorOf(resolveAnchor, CLIFF.id, "top", 0, { x: CLIFF.world.x, y: CLIFF.world.y, z: CLIFF.height });
}

/** Low pool anchor on the ground (z = 0): the base of the outcrop. */
export function poolOf(resolveAnchor) {
  return anchorOf(resolveAnchor, CLIFF.id, "base", 0, { x: CLIFF.world.x, y: CLIFF.world.y, z: 0 });
}

/** Real terrain height difference between the two anchors (world units). */
export function terrainHeightOf(resolveAnchor) {
  const outlet = outletOf(resolveAnchor);
  const pool = poolOf(resolveAnchor);
  return outlet.z - pool.z;
}

/** Centre of the pool surface, a little in front of the cliff foot: derived from the resolved base anchor ONLY. */
export function poolCenterFrom(pool) {
  return { x: pool.x, y: pool.y + POOL_FORWARD, z: 0 };
}

/** Centre of the pool surface (world ground point), resolved from the host's base anchor. */
export function poolCenterOf(resolveAnchor) {
  return poolCenterFrom(poolOf(resolveAnchor));
}

// ---- particles -----------------------------------------------------------------------------------

function splashesOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: SPLASH_COUNT }, (_, i) => {
    const side = rand(S, i, 101) < 0.5 ? -1 : 1;
    const vz = randRange(S, i, 102, 24, 58);
    const z0 = 2;
    const g = 190;
    const tl = (vz + Math.sqrt(vz * vz + 2 * g * z0)) / g; // time to land back in the pool
    return {
      i,
      off: rand(S, i, 103),
      side,
      dx: side * randRange(S, i, 104, 2, FALL_W + 5),
      dy: randRange(S, i, 105, -4, 6),
      vx: side * randRange(S, i, 106, 8, 30),
      vz,
      z0,
      g,
      tl,
      life: tl + 0.35,
      size: rand(S, i, 107) < 0.3 ? 2 : 1,
    };
  });
}

/** Pure state of one splash bead at a loop phase. */
export function splashAt(poolCenter, splash, phase) {
  const local = (phase + splash.off) % 1;
  const age = local * DUR;
  if (age >= splash.life) return { active: false, age, airborne: false, u: 0 };
  if (age < splash.tl) {
    const z = splash.z0 + splash.vz * age - 0.5 * splash.g * age * age;
    return {
      active: true,
      airborne: true,
      age,
      u: age / splash.tl,
      world: { x: poolCenter.x + splash.dx + splash.vx * age, y: poolCenter.y + splash.dy, z: Math.max(0, z) },
      landX: poolCenter.x + splash.dx + splash.vx * splash.tl,
    };
  }
  // keep the landing on the pool surface (the pool is ~27 world units from its centre)
  const landX = clamp(poolCenter.x + splash.dx + splash.vx * splash.tl, poolCenter.x - 20, poolCenter.x + 20);
  return {
    active: true,
    airborne: false,
    age,
    ringAge: age - splash.tl,
    ringU: (age - splash.tl) / 0.35,
    landX,
    landY: poolCenter.y + splash.dy,
  };
}

function billowsOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: BILLOW_COUNT }, (_, i) => ({
    i,
    off: rand(S, i, 121),
    life: randRange(S, i, 122, 0.55, 0.95),
    x0: randRange(S, i, 123, -FALL_W - 6, FALL_W + 6),
    dy: randRange(S, i, 124, -5, 7),
    side: rand(S, i, 125) < 0.5 ? -1 : 1,
    sp: randRange(S, i, 126, 2, 9),
    up: randRange(S, i, 127, 2, 8),
    size: randRange(S, i, 128, 1.4, 3.2),
  }));
}

function mistOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: MIST_COUNT }, (_, i) => ({
    i,
    off: rand(S, i, 141),
    life: randRange(S, i, 142, 1.1, 1.9),
    side: rand(S, i, 143) < 0.5 ? -1 : 1,
    dx: randRange(S, i, 144, 2, 12),
    dy: randRange(S, i, 145, -6, 6),
    drift: randRange(S, i, 146, 22, 46),
    up: randRange(S, i, 147, 3, 12),
    size: randRange(S, i, 148, 3.2, 5.8),
  }));
}

function strandsOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: STRAND_COUNT }, (_, i) => ({
    i,
    off: rand(S, i, 161),
    side: rand(S, i, 162) < 0.5 ? -1 : 1,
    d0: randRange(S, i, 163, 14, 52),
    spread: randRange(S, i, 164, 6, 16),
    life: randRange(S, i, 165, 0.4, 0.7),
  }));
}

const sinceOf = (phase, p0) => ((phase - p0) % 1 + 1) % 1;

// ---- drawing: the pool (ground layer) ------------------------------------------------------------

function drawPool(ctx, project, pool, center, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const T = phase * TAU;
  const RX = 30;
  const RY = 17;
  // dark see-through water with caustic light, a lit far rim and the falls reflected near the foot
  for (let dy = -RY; dy <= RY; dy += 1) {
    for (let dx = -RX; dx <= RX; dx += 1) {
      const d = (dx / RX) ** 2 + (dy / RY) ** 2;
      if (d > 1) continue;
      const q = projectWorld(project, { x: center.x + dx, y: center.y + dy, z: 0 });
      const reflection = Math.abs(dx) < FALL_W + 3 && dy > -10 && dy < 4;
      let color;
      let alpha;
      if (reflection) {
        const flow = ((dy * 0.35 + phase * FLOW_CYCLES) % 1 + 1) % 1;
        const n = rand(S, dx, dy * 8 + 31);
        color = n > 0.35 ? (flow < 0.45 ? WATER[5] : WATER[4]) : WATER[3];
        alpha = 0.62;
      } else if (d > 0.9) {
        color = dy < 0 ? WATER[4] : WATER[1];
        alpha = 0.85;
      } else {
        const u = dx * 0.2 + 1.8 * Math.sin(dy * 0.5 + T);
        const w = dy * 0.55 + 1.8 * Math.sin(dx * 0.11 - T * 2);
        const f = Math.max(0, 1 - Math.abs(Math.sin(u) + Math.sin(w)) * 2.6);
        color = f > 0.55 ? WATER[5] : f > 0.3 ? WATER[4] : d < 0.35 ? WATER[2] : WATER[1];
        alpha = f > 0.3 ? 0.5 + 0.4 * f : 0.62;
      }
      rect(ctx, q.x - 0.5, q.y, 1, 1, color, alpha);
    }
  }
  // glints on the far shore
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (1.12 + (0.76 * (i + 0.5)) / 7);
    const g = Math.sin(phase * TAU * 2 + i * 2.4);
    if (g <= 0.2) continue;
    const q = projectWorld(project, { x: center.x + Math.cos(a) * RX * 0.96, y: center.y + Math.sin(a) * RY * 0.96, z: 0 });
    px(ctx, q.x, q.y, g > 0.8 ? WATER[6] : WATER[4], 0.9);
  }
  // three rings pulsing out across the water from the foot of the fall
  const foot = projectWorld(project, { x: pool.x, y: pool.y, z: 0 });
  for (let k = 0; k < RING_COUNT; k++) {
    const f = (phase + k / RING_COUNT) % 1;
    const radius = 6 + f * 22;
    groundRing(ctx, project, { x: pool.x, y: pool.y }, {
      radius,
      color: f < 0.35 ? WATER[6] : WATER[5],
      alpha: 0.85 * Math.pow(1 - f, 1.5),
      segments: Math.max(28, Math.ceil(radius * 1.6)),
    });
    if (f < 0.4) glowPx(ctx, foot.x, foot.y - 1, 12 + 14 * (1 - f), WATER[5], 0.16 * (1 - f));
  }
  // splash rings: beads that land in the pool leave an expanding ring on the floor
  for (const splash of splashesOf(S)) {
    const st = splashAt(center, splash, phase);
    if (!st.active || st.airborne) continue;
    groundRing(ctx, project, { x: st.landX, y: st.landY }, {
      radius: 1 + st.ringAge * 26,
      color: WATER[6],
      alpha: Math.pow(1 - st.ringU, 1.4) * 0.8,
    });
  }
  // cool light lying on the water around the foot
  glowPx(ctx, foot.x, foot.y, 26, WATER[5], 0.13 + 0.04 * Math.sin(phase * TAU * 2));
  glowPx(ctx, foot.x, foot.y, 12, WATER[6], 0.18);
}

// ---- drawing: the falling curtain + river deck + lip curl ----------------------------------------

function drawCurtain(ctx, project, outlet, pool, terrainHeight, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const H = terrainHeight;

  // the river sliding out of the notch: a dark sheet on the outcrop top, seen from above and foreshortened
  for (let dx = -FALL_W - 2; dx <= FALL_W + 2; dx += 1) {
    for (let dy = -3; dy <= 0; dy += 1) {
      const q = projectWorld(project, { x: outlet.x + dx, y: outlet.y + dy, z: H });
      const n = rand(S, dx + 70, (dy + 7) * 8 + 41);
      const nearLip = dy >= -1;
      const color = nearLip ? (n > 0.4 ? WATER[5] : WATER[6]) : n > 0.66 ? WATER[4] : WATER[2];
      px(ctx, q.x, q.y, color, 0.95);
    }
  }

  // the falling sheet: one world-space vertical lane per screen column, z from the outlet down to the pool
  for (let r = 0; r < DROPS; r++) {
    const v = r / (DROPS - 1); // 0 at the lip -> 1 at the pool
    const z = H * (1 - v);
    const hw = FALL_W + 3.2 * Math.pow(v, 1.6);
    const split = smooth(0.56, 0.97, v);
    const glass = 1 - smooth(4, 24, v * H);
    const fan = tile(phase, 4) * 1.6;
    for (let lx = -Math.ceil(hw); lx <= Math.ceil(hw); lx++) {
      const e = Math.abs(lx) / hw;
      let edge = false;
      if (split > 0.02) {
        // lower third: split into strands that fan apart; between them a thin dark water film keeps the
        // see-through gaps dark instead of showing the bright stone behind the fall
        const f = ((lx / (1 + 0.22 * split) + fan + 64) / 5.4) % 1;
        if (f > 1 - 0.46 * split) {
          const qg = project({ x: outlet.x + lx, y: outlet.y, z });
          px(ctx, qg.x, qg.y, WATER[2], 0.3);
          continue;
        }
        edge = f < 0.2;
      }
      // Continuous, loop-safe texture indices: the sliding dash advances FLOW_CELLS per flow cycle and the
      // index wraps modulo one whole loop (FLOW_CYCLES * FLOW_CELLS cells), so neighbouring phases never jump —
      // not at the loop seam (1.999 s -> 2.001 s) and not at the internal flow wraps (phase k / FLOW_CYCLES).
      const cell = flowCell(v, FLOW_CELLS, phase);
      // signed hash noise in [-1, 1): only some lanes carry a bright dash, as upstream
      const dash = rand(S, lx + 64, cell + 7) * 2 - 1;
      const broad = rand(S, Math.floor((lx + 40) / 3), flowCell(v, 20, phase) + 11) * 2 - 1;
      let b = -0.34 + 0.46 * v + 0.3 * broad - glass * 0.5 + 0.35 * smooth(0.7, 1, e) * (lx < 0 ? 1 : 0.3) - (lx > 0 ? 0.12 * e : 0) + (edge ? 0.3 : 0);
      if (dash > 0.2 - 0.22 * v) b += 0.36 + 0.7 * (dash - 0.2);
      const q = project({ x: outlet.x + lx, y: outlet.y, z });
      if (b > 0.62) px(ctx, q.x, q.y, "#ffffff", 1);
      else if (b > 0.34) px(ctx, q.x, q.y, WATER[6], 1);
      else if (b > 0.08) px(ctx, q.x, q.y, WATER[5], 1);
      else if (b > -0.2) px(ctx, q.x, q.y, WATER[4], 0.95);
      else px(ctx, q.x, q.y, WATER[3], 0.6);
    }
  }

  // strands peel off the edges and fall free of the sheet
  for (const strand of strandsOf(S)) {
    const local = (phase + strand.off) % 1;
    const age = local * DUR;
    const d = strand.d0 + 50 * age + 260 * age * age;
    if (d > H - 6) continue;
    const k = clamp(age / strand.life);
    const z = H - d;
    const spread = FALL_W + 3.2 * Math.pow(d / H, 1.6);
    const x = outlet.x + strand.side * (spread + 1.5 + age * strand.spread);
    const len = 2 + 6 * k;
    worldLine(ctx, project, { x, y: outlet.y, z: z + len }, { x, y: outlet.y, z }, k > 0.6 ? WATER[6] : WATER[4], 1 - k * 0.5, 0.6);
    worldPx(ctx, project, { x, y: outlet.y, z: z + len }, WATER[6], 1 - k * 0.4);
  }

  // the white curl over the lip: a hard line, a second lighter row, glints running along it
  const lipA = project({ x: outlet.x - FALL_W - 2, y: outlet.y, z: H });
  const lipB = project({ x: outlet.x + FALL_W + 2, y: outlet.y, z: H });
  worldLine(ctx, project, { x: outlet.x - FALL_W - 2, y: outlet.y, z: H - 1.1 }, { x: outlet.x + FALL_W + 2, y: outlet.y, z: H - 1.1 }, WATER[4], 0.9);
  worldLine(ctx, project, { x: outlet.x - FALL_W - 2, y: outlet.y, z: H }, { x: outlet.x + FALL_W + 2, y: outlet.y, z: H }, "#ffffff", 1);
  worldLine(ctx, project, { x: outlet.x - FALL_W - 2, y: outlet.y, z: H + 0.8 }, { x: outlet.x + FALL_W + 2, y: outlet.y, z: H + 0.8 }, WATER[6], 0.8);
  glowPx(ctx, (lipA.x + lipB.x) / 2, lipA.y, 11, WATER[5], 0.16);
  for (let i = 0; i < 4; i++) {
    const g = Math.sin(phase * TAU * 2 + i * 1.7);
    if (g < 0.35) continue;
    const gx = outlet.x + (rand(S, i, 181) - 0.5) * 2 * (FALL_W + 2);
    const q = projectWorld(project, { x: gx, y: outlet.y, z: H + 1.3 });
    sparkle(ctx, q.x, q.y, g > 0.8 ? 2 : 1, "#ffffff", WATER[6], 0.7 * g);
    glowPx(ctx, q.x, q.y, 6, WATER[5], 0.25 * g);
  }
  // wet, glossy sheen where the water runs over the lip stone
  for (let i = 0; i < 6; i++) {
    const gx = (i / 5) * 2 * (FALL_W + 3) - (FALL_W + 3);
    const q = projectWorld(project, { x: outlet.x + gx, y: outlet.y - 0.4, z: H - 2.6 });
    rect(ctx, q.x - 0.5, q.y, 1, 1, WATER[4], 0.5);
  }
}

// deterministic tileable "noise" in [0, 1) from the loop phase, integer frequency
function tile(phase, freq) {
  return (Math.sin(phase * TAU * freq) + 1) / 2;
}

/**
 * Continuous texture-cell phase for a travelling fall pattern. `v` is the fractional sheet position (0 at the
 * lip, 1 at the pool) and `scale` the number of cells the pattern has at any instant. The returned integer cell
 * advances continuously with the loop phase (FLOW_CELLS per FLOW_CYCLES-th of the loop) and is taken modulo one
 * whole loop, so frame n and frame n+1 are always adjacent in texture space: no jump at the loop seam and none
 * at the internal flow wraps (phase = k / FLOW_CYCLES).
 */
export function flowCell(v, scale, phase) {
  const period = scale * FLOW_CYCLES;
  return ((Math.floor(v * scale + phase * period) % period) + period) % period;
}

// ---- drawing: foam churn, billows, splash beads, wet boulders -------------------------------------

function drawFoam(ctx, project, pool, center, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  // the churning white band around the foot of the fall (world z just above the pool surface)
  for (let dx = -FALL_W - 8; dx <= FALL_W + 8; dx += 1) {
    for (let dy = -6; dy <= 8; dy += 1) {
      const ax = Math.abs(dx);
      const lump = Math.sin(dx * 0.22 + phase * TAU * 3) * 2 + Math.sin(dx * 0.55 + 9 + phase * TAU * 6) * 1.2;
      const top = -7 + lump + Math.pow(ax / (FALL_W + 8), 2) * 7;
      const z = 1.5 + (-dy * 0.5);
      if (z < 0.5 || dy > top + 7) continue;
      const n = rand(S, dx + 90, (dy + 90) * 8 + 51);
      const boil = rand(S, Math.floor((dx + 60) / 2), Math.floor(dy / 2) * 8 + 52);
      if (n > 0.45) continue;
      const q = projectWorld(project, { x: center.x + dx, y: center.y + dy, z });
      const color = boil > 0.5 ? "#ffffff" : boil > 0.2 ? FOAM[0] : FOAM[2];
      rect(ctx, q.x - 0.5, q.y, 1, 1, color, 0.85);
    }
  }
  // billows rolling out of the churn and collapsing back
  for (const billow of billowsOf(S)) {
    const local = (phase + billow.off) % 1;
    const age = local * DUR;
    if (age >= billow.life) continue;
    const u = age / billow.life;
    const shape = Math.sin(Math.PI * u);
    const world = {
      x: center.x + billow.x0 + billow.side * ease.outCubic(u) * billow.sp,
      y: center.y + billow.dy,
      z: 1 + billow.up * shape,
    };
    const p = projectWorld(project, world);
    const r = billow.size * Math.pow(shape, 0.7);
    if (r <= 0.4) continue;
    disc(ctx, p.x, p.y, r, u < 0.5 ? "#ffffff" : FOAM[1], 0.85 * (1 - u * 0.55));
    if (r > 1.4) px(ctx, p.x, p.y - 1, FOAM[0], 0.9 * (1 - u * 0.5));
  }
  // spray beads thrown clear of the churn, landing in the pool with rings (rings are drawn in the pool layer)
  for (const splash of splashesOf(S)) {
    const st = splashAt(center, splash, phase);
    if (!st.active || !st.airborne) continue;
    const p = projectWorld(project, st.world);
    const col = st.u < 0.35 ? "#ffffff" : st.u < 0.7 ? FOAM[0] : FOAM[1];
    if (splash.size === 2) {
      rect(ctx, p.x - 1, p.y, 2, 2, col, 0.95 - st.u * 0.35);
      px(ctx, p.x - 1, p.y - 1, "#ffffff", 0.9);
    } else {
      px(ctx, p.x, p.y, col, 0.95 - st.u * 0.35);
    }
    // motion tail behind the bead
    if (st.u < 0.6 && splash.size === 1) worldPx(ctx, project, { x: st.world.x, y: st.world.y, z: st.world.z + 2.4 }, FOAM[2], 0.35);
  }
  // wet boulders at the foot, shaded with the upstream rock ramp
  const rocks = [
    { x: -FALL_W - 10, y: 4, r: 4 },
    { x: FALL_W + 11, y: 2, r: 3.4 },
    { x: FALL_W + 6, y: 10, r: 2.4 },
  ];
  for (const rock of rocks) {
    const p = projectWorld(project, { x: center.x + rock.x, y: center.y + rock.y, z: 0 });
    const R = Math.round(rock.r);
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > R * R) continue;
        const lit = -dx * 0.55 - dy * 0.72 + 0.4;
        const idx = lit > 0.7 ? 4 : lit > 0.35 ? 3 : lit > 0.05 ? 2 : lit > -0.3 ? 1 : 0;
        rect(ctx, p.x + dx, p.y + dy - 1, 1, 1, ROCK[idx], 1);
      }
    }
    // wet gloss where the spray lands on them
    rect(ctx, p.x - R * 0.5, p.y - 2, Math.max(1, R), 1, WATER[5], 0.6);
  }
}

// ---- drawing: mist -------------------------------------------------------------------------------

function drawMist(ctx, project, center, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const mist of mistOf(S)) {
    const local = (phase + mist.off) % 1;
    const age = local * DUR;
    if (age >= mist.life) continue;
    const u = age / mist.life;
    const k = ease.outCubic(u);
    const world = {
      x: center.x + mist.side * (mist.dx + k * mist.drift) + Math.sin(age * 3 + mist.i * 2.1) * 1.4,
      y: center.y + mist.dy - k * 2,
      z: 3 + k * mist.up,
    };
    const p = projectWorld(project, world);
    const r = mist.size * (0.5 + k * 1.3);
    const a = 0.22 * Math.min(1, age / 0.14) * Math.pow(1 - u, 1.7);
    disc(ctx, p.x, p.y, r, WATER[6], a * 0.7);
    disc(ctx, p.x - r * 0.3, p.y - r * 0.2, r * 0.55, WATER[5], a * 0.4);
  }
}

// ---- drawing: light (last) -----------------------------------------------------------------------

function drawLight(ctx, project, outlet, pool, terrainHeight, phase) {
  const H = terrainHeight;
  const T = phase * TAU;
  // a soft shaft of light down the sheet
  for (let z = H - 4; z > 4; z -= 8) {
    const q = project({ x: outlet.x, y: outlet.y, z });
    glowPx(ctx, q.x, q.y, 8, WATER[4], 0.07);
  }
  const foot = projectWorld(project, { x: pool.x, y: pool.y, z: 0 });
  glowPx(ctx, foot.x, foot.y, 24, WATER[5], 0.16 + 0.04 * Math.sin(T * 2));
  glowPx(ctx, foot.x, foot.y, 11, WATER[6], 0.2);
  const lip = project({ x: outlet.x, y: outlet.y, z: H });
  glowPx(ctx, lip.x, lip.y, 14, WATER[6], 0.14 + 0.05 * Math.sin(T * 3));
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  // Every frame re-resolves the outcrop's two anchors from the host and derives ALL geometry from them: the
  // outlet/pool heights, the sheet lanes, the pool centre, caustics, foam, mist, splash beads/rings and the
  // reflection. The declared CLIFF.world is only a fallback for hosts without a resolver (see lib/scene anchorOf).
  const outlet = outletOf(resolveAnchor);
  const pool = poolOf(resolveAnchor);
  const terrainHeight = outlet.z - pool.z;
  const center = poolCenterFrom(pool);
  const groundPoint = { x: outlet.x, y: outlet.y };
  return [
    {
      id: "waterfall-pool",
      layer: "ground",
      groundPoint: { x: center.x, y: center.y },
      draw(ctx, project) {
        drawPool(ctx, project, pool, center, phase, seed);
      },
    },
    {
      id: "waterfall-curtain",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawCurtain(ctx, project, outlet, pool, terrainHeight, phase, seed);
      },
    },
    {
      id: "waterfall-foam",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFoam(ctx, project, pool, center, phase, seed);
      },
    },
    {
      id: "waterfall-mist",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawMist(ctx, project, center, phase, seed);
      },
    },
    {
      id: "waterfall-light",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawLight(ctx, project, outlet, pool, terrainHeight, phase);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx waterfall, MIT) for the horizontal reference canvas. */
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
    duration: DUR,
    durationMs: DUR_MS,
    fallWidth: FALL_W,
    drops: DROPS,
    poolForward: POOL_FORWARD,
    flowCycles: FLOW_CYCLES,
    flowCells: FLOW_CELLS,
  }),
  cliff: CLIFF,
  loopTime,
  outletOf,
  poolOf,
  poolCenterFrom,
  poolCenterOf,
  terrainHeightOf,
  flowCell,
  /** All world geometry of one frame, derived from the host anchors only (no drawing). */
  geometryAt(t, options = {}) {
    const { phase, time } = loopTime(t);
    const resolveAnchor = options.resolveAnchor;
    const outlet = outletOf(resolveAnchor);
    const pool = poolOf(resolveAnchor);
    return {
      time,
      phase,
      outlet,
      pool,
      center: poolCenterFrom(pool),
      terrainHeight: outlet.z - pool.z,
    };
  },
  splashesOf,
  splashAt,
  billowsOf,
  mistOf,
});