// Sample — Pixelfx pickups/loot-beam, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/pickups/loot-beam.js` at 5294518c (vendored copy, see
// ../vendor/pixelfx/PROVENANCE.md). Beats kept: a dropped sword lying where it fell inside a tall pillar of
// rarity light — a white core thinning to the sky, ramp bands out from it, drifting strands, dithered edges and
// light every few rows; pulses climb the shaft and a glint races up it once a loop; rings pulse out across the
// floor; a pool of light and a bright spot sit under the item; motes stream up around the beam and twinkle; a
// small flare burns where the beam leaves the item.
//
// Oblique rebuild:
//   * the drop is a *fixed world point*: `drop = target feet at t=0 + a fixed offset`, so the loot sits where the
//     victim fell and never follows the live actor. `resolveAnchor` is only queried at t=0 — a host that moves the
//     target cannot drag the loot across the floor;
//   * ground ripples are `layer:"ground"` items whose ground point is exactly that fixed drop point: the rings are
//     projected world circles (`groundRing` at z = 0), so they hug the floor (a circle on the ground projects to
//     the oblique depth ellipse, which the test asserts by bounding every ring pixel in the projected ellipse);
//   * the light pillar is world-space height: every band row is a horizontal billboard slice drawn at
//     `project({ x: drop.x, y: drop.y, z })`, so all of its rows share the same projected X — the beam is exactly
//     vertical on screen and rises out of the fixed ground point;
//   * the loop is `duration = 2.4 s` (the upstream cycle, unchanged): frame time is quantised to integer
//     milliseconds and reduced modulo the cycle, ring phases/pulses/glints are functions of the loop phase,
//     transient motes are born at fixed phase offsets and die before the wrap.

import { TAU, clamp, ease, fitPalette, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { glowPx, groundDisc, groundRing, px, projectWorld, rect, sparkle, worldPx } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/pickups/loot-beam.js";

export const id = "loot-beam";
export const name = "掉落光柱";
export const referenceEffectId = "pixelfx:pickups/loot-beam";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 4;
export const description = "固定落点的掉落物：贴地扩散的光纹、竖直的稀有度光柱（白核与光带、脉冲与上升光点）、落地光池，2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.22, label: "光柱升起" },
  { t: 0.62, label: "第一道地纹" },
  { t: 1.02, label: "光点上升" },
  { t: 1.48, label: "第二道地纹" },
  { t: 1.92, label: "光棱上行" },
  { t: 2.32, label: "循环接缝" },
]);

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

const REF_PALETTE = Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : ["#140a24", "#2c1250", "#4b1d86", "#7330c0", "#a050f0", "#c890ff", "#ecd4ff", "#ffffff"];
const RARITY = fitPalette(REF_PALETTE, 8);
const STEEL = ["#151726", "#2c3149", "#4f5775", "#8a93b3", "#d6dcef", "#ffffff"];
const GOLD = ["#3a2008", "#7a4a10", "#b8801c", "#e8b432", "#ffe27a", "#fff6cc"];
const LEATHER = ["#1e0f0e", "#3e2016", "#633620"];
const INK = "#0d0b14";

// ---- fixed drop point ----------------------------------------------------------------------------

/** The loot lies this far (world units) from the victim's feet *at t=0* — a fixed world point. */
export const DROP_OFFSET = Object.freeze({ x: -30, y: 14 });

/** World ground point of the drop. Only queries the anchor at t=0, so a moving actor cannot drag it. */
export function dropPointOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "target", "feet", 0, { x: 0, y: 0, z: 0 });
  return { x: feet.x + DROP_OFFSET.x, y: feet.y + DROP_OFFSET.y, z: 0 };
}

// ---- light pillar / ring timeline -----------------------------------------------------------------

const BEAM_HEIGHT = 100; // world z of the pillar (0.85 screen px per unit)
const RING_PHASES = [0.08, 0.58]; // loop phase at which each floor ring leaves the drop
const RING_LIFE = 1.1; // seconds for a ring to fade out
const RING_RADIUS = 27; // world radius a ring reaches
const MOTES = 30;

const sinceOf = (phase, p0) => ((phase - p0) % 1 + 1) % 1;

/** The loop version of the upstream `since(ph, k)`: phase age of ring k. */
export function ringPhase(phase, k) {
  return sinceOf(phase, RING_PHASES[k]);
}

/** Pure description of the two floor rings at a loop phase. */
export function ringsAt(phase) {
  return RING_PHASES.map((p0, k) => {
    const since = sinceOf(phase, p0);
    const u = since / (RING_LIFE / DUR);
    const active = u < 1;
    return {
      k,
      since,
      u: clamp(u),
      active,
      radius: active ? 3 + RING_RADIUS * ease.outCubic(u) : 0,
      alpha: active ? 0.85 * Math.pow(1 - u, 1.2) : 0,
    };
  });
}

/** The pulse beat of the column: a swell as each ring leaves the foot and a flick as it dies. */
function beatAt(phase) {
  let beat = 0;
  for (const p0 of RING_PHASES) {
    const s = sinceOf(phase, p0) * DUR; // seconds since the ring left
    beat = Math.max(beat, Math.exp(-s * 7) * (s < 0.5 ? 1 : 0), Math.exp(-(DUR - s) * 30));
  }
  return beat;
}

function motesOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: MOTES }, (_, i) => {
    const inner = rand(S, i, 101) < 0.3;
    return {
      i,
      off: rand(S, i, 102),
      life: randRange(S, i, 103, 1.0, 2.0),
      inner,
      side: rand(S, i, 104) < 0.5 ? -1 : 1,
      x0: inner ? randRange(S, i, 105, -3, 3) : randRange(S, i, 106, 4, 15),
      dy: randRange(S, i, 107, -3, 5),
      rise: randRange(S, i, 108, 22, 52) * (inner ? 1.5 : 1),
      sway: randRange(S, i, 109, 1.5, 3.5),
      a: rand(S, i, 110) * TAU,
      twinkle: rand(S, i, 111) < 0.22,
    };
  });
}

/** Pure state of one rising mote at a loop phase. */
export function moteAt(site, mote, phase) {
  const local = (phase + mote.off) % 1;
  const age = local * DUR;
  if (age >= mote.life) return { active: false, age, u: 0, world: null };
  const u = age / mote.life;
  const rise = mote.rise * (1 - Math.exp(-age / 1.2)); // monotonic: motes only go up
  return {
    active: true,
    age,
    u,
    rise,
    world: {
      x: site.x + (mote.inner ? 0 : mote.side * mote.x0) + Math.sin(age * mote.sway + mote.a) * 1.6,
      y: site.y + mote.dy,
      z: 2 + rise,
    },
  };
}

// ---- drawing: floor light + floor rings (ground layer) -------------------------------------------

function drawFloor(ctx, project, drop) {
  // a pool of rarity light and a bright spot right under the item
  groundDisc(ctx, project, drop, 30, {
    step: 2,
    alphaAt: (u) => 0.26 * (1 - u) * (1 - u),
    colorAt: () => RARITY[4],
  });
  groundDisc(ctx, project, drop, 9, {
    step: 1,
    alphaAt: (u) => 0.5 * (1 - u),
    colorAt: () => RARITY[6],
  });
  // light thrown on the floor in front of the item, kept off the item itself
  groundDisc(ctx, project, { x: drop.x, y: drop.y + 9 }, 16, {
    step: 2,
    alphaAt: (u) => 0.2 * (1 - u) * (1 - u),
    colorAt: () => RARITY[5],
  });
  // a scatter of light caught on the floor, brightest under the drop
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU;
    const d = 4 + 12 * Math.sqrt(rand(0, i, 120));
    const q = projectWorld(project, { x: drop.x + Math.cos(a) * d, y: drop.y + Math.sin(a) * d * 0.8, z: 0 });
    rect(ctx, q.x - 0.5, q.y, 1, 1, i % 3 === 0 ? RARITY[6] : RARITY[4], 0.5);
  }
}

function drawRings(ctx, project, drop, phase) {
  for (const ring of ringsAt(phase)) {
    if (!ring.active || ring.radius < 1) continue;
    // three concentric projected world circles build the band up off the floor
    for (let t = 0; t < 3; t++) {
      const rr = ring.radius - t * 1.4;
      if (rr < 0.8) break;
      groundRing(ctx, project, drop, {
        radius: rr,
        color: t === 0 ? RARITY[6] : t === 1 ? RARITY[5] : RARITY[4],
        alpha: ring.alpha * (1 - t * 0.28),
        segments: Math.max(28, Math.ceil(rr * 1.8)),
      });
    }
    // a glint riding the near edge of the freshest ring
    if (ring.u < 0.45) {
      const a = Math.PI / 2;
      const q = projectWorld(project, { x: drop.x + Math.cos(a) * ring.radius, y: drop.y + Math.sin(a) * ring.radius, z: 0 });
      sparkle(ctx, q.x, q.y, ring.u < 0.18 ? 2 : 1, "#ffffff", RARITY[6], 0.7 * (1 - ring.u / 0.45));
    }
    // the ring's light pools on the floor around its front
    for (const s of [-1, 1]) {
      const q = projectWorld(project, { x: drop.x + s * ring.radius, y: drop.y, z: 0 });
      glowPx(ctx, q.x, q.y - 1, 5, RARITY[5], 0.5 * ring.alpha * 0.4);
    }
  }
}

// ---- drawing: the light pillar (world) -----------------------------------------------------------

function drawBeam(ctx, project, drop, phase) {
  const beat = beatAt(phase);
  const shimmer = Math.floor(phase * 24);
  const TAU_PHASE = phase * TAU;
  // the glint racing up the shaft once a loop
  const gq = (phase - 0.22) / 0.42;
  const glintHeight = gq > 0 && gq < 1 ? 4 + (BEAM_HEIGHT - 4) * ease.inQuad(gq) : -100;
  const ROWS = 96;
  for (let i = ROWS; i >= 0; i--) {
    const u = i / ROWS; // 0 at the foot -> 1 at the top
    const z = BEAM_HEIGHT * u;
    const h = z;
    const fade = 1 - smooth(0.25, 1, u);
    // it narrows with height, the core breaks into dashes near the top, and it swells as each ring leaves
    const w = (4.2 * (1 - 0.45 * u) + 3.2 * Math.exp(-h / 8)) * (1 + 0.2 * beat);
    const seg = Math.floor(h / 3 + rand(Math.floor(h / 9), 5));
    const flick = Math.floor(phase * 12);
    if (u > 0.66 && rand(seg, flick, 7) > 1.75 - u * 1.65) continue;
    const thread = u > 0.58 && rand(seg, flick, 9) < (u - 0.58) * 3;
    const climb = ((h / 30 - phase * 3) % 1 + 1) % 1 < 0.1 ? 1 : 0;
    const trail = glintHeight - h > 0 && glintHeight - h < 18 ? 1 - (glintHeight - h) / 18 : 0;
    const p = project({ x: drop.x, y: drop.y, z });
    const half = thread ? 0 : Math.ceil(w * 1.6);
    for (let s = -half; s <= half; s++) {
      const q = Math.abs(s) / w;
      const cw = 0.2 + 0.18 * (1 - smooth(0, 0.5, u));
      let lvl = q < cw ? 0 : q < 0.47 ? 1 : q < 0.72 ? 2 : q < 1 ? 3 : 4;
      // drifting strands inside the column
      for (let t = 0; t < 3; t++) {
        const sx = (t - 1) * w * 0.55 + Math.sin(h * 0.09 + TAU_PHASE * (t + 1) + t * 2) * 0.9;
        if (Math.abs(s - sx) < 0.5) lvl = Math.max(0, lvl - 1);
      }
      if (rand(i, shimmer, 3) < 0.05 && lvl > 0) lvl--;
      if (q < 0.72) lvl = Math.max(0, lvl - climb - (trail > 0.3 ? 1 : 0));
      // the core and inner bands are solid light; only the fringe is dithered, and it goes first
      const alpha = lvl <= 2 ? 1 : ((1.55 - q) / 0.75) * fade * 1.2;
      if (alpha <= 0) continue;
      const color = thread ? (u > 0.85 ? RARITY[6] : "#ffffff") : lvl === 0 ? (u > 0.8 ? RARITY[6] : "#ffffff") : RARITY[7 - lvl];
      px(ctx, p.x + s, p.y, color, Math.min(1, alpha));
    }
  }
  // the glint racing up the shaft
  if (glintHeight > 0) {
    const g = project({ x: drop.x, y: drop.y, z: glintHeight });
    sparkle(ctx, g.x, g.y, 2 + Math.round(2 * (1 - gq * 0.5)), "#ffffff", RARITY[6], 0.75);
    glowPx(ctx, g.x, g.y, 12, RARITY[5], 0.4);
  }
  // the foot of the beam burns brightest: a flare where it rises out of the item
  const foot = project({ x: drop.x, y: drop.y, z: 3 });
  const flareR = 5 + 2 * beat + 0.5 * Math.sin(TAU_PHASE * 4);
  sparkle(ctx, foot.x, foot.y, 2 + Math.round(beat * 2), "#ffffff", RARITY[6], 0.8);
  glowPx(ctx, foot.x, foot.y, flareR + 4, RARITY[6], 0.42 + 0.2 * beat);
  glowPx(ctx, foot.x, foot.y, 16, RARITY[5], 0.18 + 0.12 * beat);
}

// ---- drawing: the dropped sword (world, tiny height) ---------------------------------------------

function drawSword(ctx, project, drop, phase) {
  // the sword rests on its guard and tip, so the hilt lifts off the floor
  const d = { x: 0.94, y: 0.34 };
  const len = Math.hypot(d.x, d.y);
  d.x /= len;
  d.y /= len;
  const perp = { x: -d.y, y: d.x };
  const at = (q, side = 0, z = 1.4) => projectWorld(project, { x: drop.x + d.x * q + perp.x * side, y: drop.y + d.y * q + perp.y * side, z });
  // soft blob shadow where it lies, dark in the middle of the lit floor
  groundDisc(ctx, project, { x: drop.x + d.x * 2, y: drop.y + d.y * 2 }, 7, {
    step: 1,
    alphaAt: (u) => 0.4 * (1 - u * 0.7),
    colorAt: () => "#0b0812",
  });
  // blade: a dark spine, steel body and a lit edge backlit by the beam
  const BLADE0 = 0;
  const BLADE1 = 14;
  for (let q = BLADE0; q <= BLADE1; q += 0.7) {
    const tip = q - 10;
    const qq = Math.round(q * 10) / 10;
    const spine = at(qq, 0.9, 1.6);
    const body = at(qq, 0, 2.4);
    const edge = at(qq, -0.8, 3.2);
    if (tip < 2) rect(ctx, spine.x - 0.5, spine.y, 1, 1, INK, 1);
    if (tip < 3) rect(ctx, body.x - 0.5, body.y, 1, 1, tip < 1 ? STEEL[4] : tip < 2.5 ? STEEL[3] : STEEL[2], 1);
    if (tip < 1) rect(ctx, edge.x - 0.5, edge.y, 1, 1, (qq / BLADE1) % 0.5 < 0.25 ? RARITY[6] : "#ffffff", 1);
    else if (tip < 2.5) rect(ctx, edge.x - 0.5, edge.y, 1, 1, STEEL[4], 1);
  }
  // guard: gold catching the beam, a small stone at its heart
  for (let j = -2; j <= 2; j++) {
    const p = at(0, j * 1.1, 3.4);
    const end = Math.abs(j) === 2;
    rect(ctx, p.x - 0.5, p.y, 1, 1, j === 0 ? RARITY[6] : end ? GOLD[0] : GOLD[1], 1);
    const under = at(0, j * 1.1, 2.6);
    rect(ctx, under.x - 0.5, under.y, 1, 1, GOLD[2], 1);
  }
  // grip wrapped in leather, pommel stone holding the beam's colour
  for (let q = -1; q >= -4; q -= 0.8) {
    const p = at(q, 0, 3.6);
    rect(ctx, p.x - 0.5, p.y, 1, 1, q % 1.6 < 0.8 ? LEATHER[2] : LEATHER[1], 1);
    const under = at(q, 0, 2.8);
    rect(ctx, under.x - 0.5, under.y, 1, 1, LEATHER[0], 1);
  }
  const pommel = at(-5.2, 0, 3.9);
  rect(ctx, pommel.x - 1, pommel.y - 1, 2, 2, RARITY[4], 1);
  px(ctx, pommel.x - 1, pommel.y - 1, RARITY[7]);
  // a glint slides down the blade's edge once a loop (upstream 0.72..0.88 of the cycle)
  const g = (phase - 0.72) / 0.16;
  if (g > 0 && g < 1) {
    const q = 1 + 11 * ease.inOutCubic(clamp(g));
    const p = at(q, -0.8, 3.3);
    sparkle(ctx, p.x, p.y, Math.max(1, Math.round(2.6 * Math.sin(g * Math.PI))), "#ffffff", RARITY[6], 0.6);
  }
}

// ---- drawing: motes streaming up around the beam --------------------------------------------------

function drawMotes(ctx, project, drop, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const mote of motesOf(S)) {
    const st = moteAt(drop, mote, phase);
    if (!st.active) continue;
    if (st.world.z > BEAM_HEIGHT) continue;
    const p = projectWorld(project, st.world);
    const k = Math.min(1, st.age / 0.25, (mote.life - st.age) / 0.5);
    if (k <= 0) continue;
    if (mote.twinkle) {
      const tw = 0.5 + 0.5 * Math.sin(st.age * 11 + mote.a);
      if (tw * k > 0.3) sparkle(ctx, p.x, p.y, tw > 0.75 ? 2 : 1, RARITY[6], RARITY[5], 0.5 * k);
      else px(ctx, p.x, p.y, RARITY[6], 0.6 * k);
      continue;
    }
    px(ctx, p.x, p.y, mote.inner ? "#ffffff" : RARITY[6], Math.min(1, k * 1.4));
    worldPx(ctx, project, { x: st.world.x, y: st.world.y, z: st.world.z - 1.2 }, mote.inner ? RARITY[6] : RARITY[4], k);
    worldPx(ctx, project, { x: st.world.x, y: st.world.y, z: st.world.z - 2.4 }, RARITY[3], k * 0.6);
  }
}

// ---- drawing: extra light (last) -----------------------------------------------------------------

function drawLight(ctx, project, drop, phase) {
  const beat = beatAt(phase);
  const T = phase * TAU;
  // light all along the shaft: a close glow every few world units (kept out of the beam column item so the
  // column's painted pixels are exactly the billboard, which the acceptance suite checks for verticality)
  for (let z = 0; z <= BEAM_HEIGHT; z += 8) {
    const u = z / BEAM_HEIGHT;
    const fade = 1 - smooth(0.25, 1, u);
    const w = (4.2 * (1 - 0.45 * u) + 3.2 * Math.exp(-z / 8)) * (1 + 0.2 * beat);
    const p = project({ x: drop.x, y: drop.y, z });
    const near = smooth(8, 20, z);
    glowPx(ctx, p.x, p.y, w * 2.4 + 5, RARITY[4], 0.2 * near * (0.3 + 0.7 * fade) * (1 + 0.4 * beat));
    if (z > 8) glowPx(ctx, p.x, p.y, 24, RARITY[3], 0.08 * fade);
  }
  const foot = project({ x: drop.x, y: drop.y, z: 2 });
  glowPx(ctx, foot.x, foot.y, 22, RARITY[5], 0.16 + 0.1 * beat);
  glowPx(ctx, foot.x, foot.y, 30, RARITY[3], 0.05 + 0.02 * Math.sin(T * 2));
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
  const drop = dropPointOf(resolveAnchor);
  const groundPoint = { x: drop.x, y: drop.y };
  return [
    {
      id: "loot-floor",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawFloor(ctx, project, drop);
      },
    },
    {
      id: "loot-rings",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawRings(ctx, project, drop, phase);
      },
    },
    {
      id: "loot-beam",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawBeam(ctx, project, drop, phase);
      },
    },
    {
      id: "loot-sword",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawSword(ctx, project, drop, phase);
      },
    },
    {
      id: "loot-motes",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawMotes(ctx, project, drop, phase, seed);
      },
    },
    {
      id: "loot-light",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawLight(ctx, project, drop, phase);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx loot-beam, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ duration: DUR, durationMs: DUR_MS, beamHeight: BEAM_HEIGHT, ringPhases: RING_PHASES, ringLife: RING_LIFE, ringRadius: RING_RADIUS, dropOffset: DROP_OFFSET }),
  loopTime,
  dropPointOf,
  ringPhase,
  ringsAt,
  beatAt,
  motesOf,
  moteAt,
});