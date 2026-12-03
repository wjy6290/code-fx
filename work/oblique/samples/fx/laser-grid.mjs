// Sample — Pixelfx scifi/laser-grid, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/scifi/laser-grid.js` at 5294518c (vendored copy, MIT; see
// ../vendor/pixelfx/PROVENANCE.md). Beats kept: security lasers strung between two steel posts, the beams
// sliding and scissoring across the gap, a sweeping beam that runs between the posts and burns the floor where
// it lands, with sparks at the contact, and red light pooling between the pillars.
//
// Oblique rebuild:
//   * the two posts are *real scene pillars* declared in `export const scene = { props: [...] }`; the host draws
//     the same stone pillar art at those anchors. Every beam endpoint that touches a post is built from
//     `resolveAnchor(postId, "top", t)` — the anchor is the only source of the emission point, so the beams stay
//     welded to the visible pillar heads for any facing and any frame;
//   * the grid is a fan of cables strung between the two pillar heads (all of them start and end exactly on the
//     two top anchors) plus one straight top beam; the cables sag in world z and bow in world y, animating at
//     integer frequencies so the loop seam is exact;
//   * the sweeping beam is a V: one beam from each pillar head down to a single floor contact point that slides
//     between the posts and burns the ground; the sparks are spawned *at that contact world point* (exposed by
//     `debug.sweepAt`), and a fading trail of scorch dots is left on the floor behind the sweep;
//   * everything is a seamless 3 s loop: frame time is quantised to whole milliseconds and reduced modulo the
//     cycle, and every persistent motion uses integer-frequency phase terms, so frameAt(t) and
//     frameAt(t + duration) are bit-identical.

import { TAU, clamp, fitPalette, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import {
  disc,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  projectWorld,
  px,
  sparkle,
  style,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/scifi/laser-grid.js";

export const id = "laser-grid";
export const name = "激光网格";
export const referenceEffectId = "pixelfx:scifi/laser-grid";
export const duration = 3;
export const loop = true;
export const defaultSeed = 31;
export const description = "两根真实石柱锚点之间拉起的激光网（梁端严格落在柱顶挂点）＋在柱间来回扫掠并灼烧地面的激光 V，接触点火花与扫痕对齐，3s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.22, label: "激光网充能" },
  { t: 0.75, label: "左侧扫描" },
  { t: 1.5, label: "光束交叉 / 滑移" },
  { t: 2.25, label: "右侧扫描" },
  { t: 2.92, label: "循环接缝" },
]);

// ---- loop-safe frame time ------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe frame time: quantised to whole ms, reduced modulo the cycle. frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

// ---- palettes (the upstream defaults, resampled) --------------------------------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#1a0408", "#4a0a12", "#8a1020", "#d01c2a", "#ff4a4a", "#ff9a90", "#ffe4e0", "#ffffff"];
const REF_METAL = Array.isArray(original.meta.options?.metal) ? original.meta.options.metal : ["#0e0d14", "#1e1c27", "#312e3e", "#4b4759", "#6f6a82", "#9d98b0"];
const LASER = fitPalette(REF_PALETTE, 8);
const METAL = fitPalette(REF_METAL, 6);

// ---- scene: two real pillars, declared through the sample contract ------------------------------

/** The two laser posts are host-drawn scene props; the sample only draws the beams/sparks at their anchors. */
export const scene = Object.freeze({
  props: Object.freeze([
    Object.freeze({ id: "laser-post-a", name: "激光柱·左", world: Object.freeze({ x: -58, y: -34 }), halfWidth: 6, height: 56 }),
    Object.freeze({ id: "laser-post-b", name: "激光柱·右", world: Object.freeze({ x: 58, y: -34 }), halfWidth: 6, height: 56 }),
  ]),
});

const POST_IDS = Object.freeze(["laser-post-a", "laser-post-b"]);

const postById = (id) => scene.props.find((prop) => prop.id === id);
const fallbackTop = (id) => {
  const prop = postById(id);
  return { x: prop.world.x, y: prop.world.y, z: prop.height };
};

/** The two pillar-head world anchors via the host resolver (`top` hook), with the declared props as fallback. */
export function postTopsOf(resolveAnchor, t = 0) {
  return {
    a: anchorOf(resolveAnchor, "laser-post-a", "top", t, fallbackTop("laser-post-a")),
    b: anchorOf(resolveAnchor, "laser-post-b", "top", t, fallbackTop("laser-post-b")),
  };
}

// ---- the cable table -----------------------------------------------------------------------------
// Each grid cable is strung from post A's head to post B's head. `sag` is the world-z dip at mid-span,
// `bow` the world-y bow (toward/away from the camera), both animated at integer frequencies per loop.
const GRID_CABLES = Object.freeze([
  Object.freeze({ id: "laser-beam-top", sag: 0, bow: 0, sagAmp: 0, bowAmp: 0, n: 1, phase: 0 }),
  Object.freeze({ id: "laser-beam-1", sag: 7, bow: -13, sagAmp: 2.2, bowAmp: 3, n: 1, phase: 0.4 }),
  Object.freeze({ id: "laser-beam-2", sag: 15, bow: 5, sagAmp: 3.2, bowAmp: 4, n: 2, phase: 1.7 }),
  Object.freeze({ id: "laser-beam-3", sag: 24, bow: -6, sagAmp: 4.2, bowAmp: 5, n: 1, phase: 3.2 }),
  Object.freeze({ id: "laser-beam-4", sag: 33, bow: 10, sagAmp: 5, bowAmp: 6, n: 2, phase: 4.6 }),
]);

/** Mid-span profile: 0 at both pillar heads, 1 in the middle (a hanging cable). */
const bell = (s) => Math.sin(Math.PI * clamp(s, 0, 1));

/** One point of a grid cable at span parameter s (0 = post A head, 1 = post B head) and loop phase. */
export function gridPoint(beamSpec, tops, phase, s) {
  const a = tops.a;
  const b = tops.b;
  const k = bell(s);
  const sag = beamSpec.sag + beamSpec.sagAmp * Math.sin(TAU * beamSpec.n * phase + beamSpec.phase);
  const bow = beamSpec.bow + beamSpec.bowAmp * Math.sin(TAU * (beamSpec.n + 1) * phase + beamSpec.phase * 1.7);
  return {
    x: a.x + (b.x - a.x) * s,
    y: a.y + (b.y - a.y) * s + bow * k,
    z: a.z + (b.z - a.z) * s - sag * k,
  };
}

// ---- the sweeping beam V: both heads fire at one travelling floor contact -------------------------

/** Floor contact of the sweeping V at a loop phase: a spot between the posts that runs to and fro. */
export function contactOf(phase, tops, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const p = ((phase % 1) + 1) % 1;
  const s = 0.5 + 0.34 * Math.cos(TAU * p + 0.65);
  const depth = 3.5 + 4.5 * Math.sin(TAU * 2 * p + rand(S, 1, 2) * TAU);
  return {
    s,
    x: tops.a.x + (tops.b.x - tops.a.x) * s,
    y: tops.a.y + (tops.b.y - tops.a.y) * s + depth,
    z: 0,
  };
}

/** Contact positions for the last few frames (the floor is scorched behind the sweep). */
export function contactHistory(t, tops, seed = defaultSeed, steps = 9) {
  const { phase } = loopTime(t);
  const out = [];
  for (let k = 0; k < steps; k += 1) {
    const p = ((phase - k * 0.018) % 1 + 1) % 1;
    out.push({ k, contact: contactOf(p, tops, seed) });
  }
  return out;
}

/** The two sweep beams (each from a pillar head down to the same floor contact) at time t. */
export function sweepBeamsAt(t, options = {}) {
  const { phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const tops = postTopsOf(options.resolveAnchor, loopTime(t).time);
  const contact = contactOf(phase, tops, seed);
  const beams = [
    { id: "laser-sweep-a", kind: "sweep", a: { ...tops.a }, b: { ...contact }, anchorA: "laser-post-a", anchorB: null },
    { id: "laser-sweep-b", kind: "sweep", a: { ...tops.b }, b: { ...contact }, anchorA: "laser-post-b", anchorB: null },
  ];
  return { tops, contact, beams };
}

/** All beams of the frame: grid cables (both ends are pillar-head anchors) plus the two sweep beams. */
export function beamsAt(t, options = {}) {
  const { phase } = loopTime(t);
  const tops = postTopsOf(options.resolveAnchor, loopTime(t).time);
  const beams = GRID_CABLES.map((spec) => ({
    id: spec.id,
    kind: "grid",
    a: { ...tops.a },
    b: { ...tops.b },
    anchorA: "laser-post-a",
    anchorB: "laser-post-b",
  }));
  const sweep = sweepBeamsAt(t, options);
  return { tops, contact: sweep.contact, beams: beams.concat(sweep.beams) };
}

/** Sparks at the sweep contact: every spark's `from` world point *is* the contact point of the frame. */
export function sparksOf(t, contact, seed = defaultSeed) {
  const { phase } = loopTime(t);
  const S = sanitizeSeed(seed, defaultSeed);
  const BURSTS = 16;
  const out = [];
  for (let i = 0; i < BURSTS; i += 1) {
    const local = (((phase * BURSTS + i / BURSTS) % 1) + 1) % 1;
    const age = local * (DUR / BURSTS);
    const life = randRange(S, i, 11, 0.22, 0.42);
    if (age > life) continue;
    const a = rand(S, i, 12) * TAU;
    const sp = randRange(S, i, 13, 14, 52);
    const world = {
      x: contact.x + Math.cos(a) * sp * age,
      y: contact.y + Math.sin(a) * sp * age * 0.72,
      z: 1.5 + randRange(S, i, 14, 16, 40) * age - 170 * age * age,
    };
    out.push({ i, from: contact, world: { x: world.x, y: world.y, z: Math.max(0.4, world.z) }, age, life });
  }
  return out;
}

/** Telemetry bundle for the acceptance suite: contact geometry + both sweep beams + their sparks. */
export function sweepAt(t, options = {}) {
  const { phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { tops, contact, beams } = sweepBeamsAt(t, options);
  return {
    t: loopTime(t).time,
    phase,
    tops,
    contact,
    contactHistory: contactHistory(t, tops, seed),
    beams,
    sparks: sparksOf(t, contact, seed),
  };
}

// ---- drawing helpers -----------------------------------------------------------------------------

const worldToScreen = (project, world) => projectWorld(project, world);

/** Sample a beam's world polyline: quadratic arc for the sweep V, hanging cable for the grid. */
function beamPolyline(beam, phase, count) {
  const pts = [];
  if (beam.kind === "sweep") {
    // quadratic Bezier head -> floor contact with a lifted control point (a beam that falls, not a straight rod)
    const a = beam.a;
    const b = beam.b;
    const cp = {
      x: a.x + (b.x - a.x) * 0.42,
      y: a.y + (b.y - a.y) * 0.42 + 1.5,
      z: a.z + (b.z - a.z) * 0.42 + 15,
    };
    for (let i = 0; i <= count; i += 1) {
      const s = i / count;
      const v = 1 - s;
      pts.push({
        x: v * v * a.x + 2 * v * s * cp.x + s * s * b.x,
        y: v * v * a.y + 2 * v * s * cp.y + s * s * b.y,
        z: v * v * a.z + 2 * v * s * cp.z + s * s * b.z,
      });
    }
    return pts;
  }
  const spec = GRID_CABLES.find((cable) => cable.id === beam.id) ?? GRID_CABLES[0];
  for (let i = 0; i <= count; i += 1) pts.push(gridPoint(spec, { a: beam.a, b: beam.b }, phase, i / count));
  return pts;
}

/** Draw one beam as a hot white core with a red body either side, plus a travelling brightness pulse. */
function drawBeam(ctx, project, beam, phase, seed, count) {
  const S = sanitizeSeed(seed, defaultSeed);
  const pts = beamPolyline(beam, phase, count).map((world) => worldToScreen(project, world));
  const pulse = beam.kind === "sweep" ? phase * 2 : phase * 3;
  for (let i = 1; i < pts.length; i += 1) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    // dithered red fringe: one pixel either side of the core
    linePx(ctx, p0.x + nx, p0.y + ny, p1.x + nx, p1.y + ny, LASER[3], 0.9);
    linePx(ctx, p0.x - nx, p0.y - ny, p1.x - nx, p1.y - ny, LASER[2], 0.85);
    // the core: a white-hot charge packet racing along the beam
    const u = i / pts.length;
    const hot = (((u * 5 - pulse) % 1) + 1) % 1 < 0.16;
    linePx(ctx, p0.x, p0.y, p1.x, p1.y, hot ? "#ffffff" : LASER[5], 1);
    if (hot && i % 3 === 0) sparkle(ctx, p1.x, p1.y, 1, "#ffffff", LASER[6], 0.9);
  }
  // uneven haze: the beams light the air they pass through
  for (const s of [0.24, 0.5, 0.76]) {
    const idx = Math.round(s * (pts.length - 1));
    const p = pts[idx];
    if (!p) continue;
    const flicker = 0.5 + 0.5 * Math.sin(TAU * (phase * 2 + s) + rand(S, Math.round(s * 20), 3) * TAU);
    glowPx(ctx, p.x, p.y, 3 + 3 * flicker, LASER[3], 0.14 + 0.16 * flicker);
  }
  // emitter dot at a post head (both ends of a grid cable sit on the heads)
  const head = projectWorld(project, beam.a);
  px(ctx, head.x, head.y, "#ffffff", 0.9);
  px(ctx, head.x + 1, head.y, LASER[6], 0.7);
}

function drawFloorPool(ctx, project, tops) {
  const center = { x: (tops.a.x + tops.b.x) / 2, y: tops.a.y };
  groundDisc(ctx, project, center, 42, {
    step: 3,
    alphaAt: (u) => 0.1 * (1 - u) * (1 - u),
    colorAt: () => LASER[2],
  });
  groundDisc(ctx, project, center, 56, {
    step: 5,
    alphaAt: (u) => 0.05 * (1 - u),
    colorAt: () => LASER[1],
  });
}

function drawContactScorch(ctx, project, t, tops, seed) {
  const history = contactHistory(t, tops, seed);
  for (const { k, contact } of history) {
    const fade = 1 - k / history.length;
    const p = projectWorld(project, contact);
    style(ctx, k < 2 ? LASER[6] : k < 5 ? LASER[4] : LASER[3], fade * 0.85);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), k < 3 ? 2 : 1, 1);
    if (k < 4) px(ctx, p.x, p.y - 1, LASER[4], fade * 0.5);
  }
  // a soft burned pool under the contact
  const contact = history[0].contact;
  groundDisc(ctx, project, { x: contact.x, y: contact.y }, 9, {
    step: 2,
    alphaAt: (u) => 0.3 * (1 - u),
    colorAt: () => LASER[2],
  });
}

function drawSweep(ctx, project, t, tops, contact, sparks, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, contact);
  // the contact burn: white-hot point, red ring, rising glow
  disc(ctx, p.x, p.y, 2.4, LASER[5], 0.9);
  disc(ctx, p.x, p.y, 1.2, "#ffffff", 1);
  glowPx(ctx, p.x, p.y, 10, LASER[4], 0.5);
  glowPx(ctx, p.x, p.y, 5, "#ffffff", 0.35);
  const ringRadius = 4 + 8 * ((((phase * 8) % 1) + 1) % 1);
  groundRing(ctx, project, contact, { radius: ringRadius, color: LASER[3], alpha: 0.4 });
  // sparks: every one starts at the contact world point itself
  for (const spark of sparks) {
    const q = projectWorld(project, spark.world);
    const u = clamp(spark.age / spark.life);
    px(ctx, q.x, q.y, u < 0.3 ? "#ffffff" : u < 0.65 ? LASER[6] : LASER[4], 1 - u * 0.9);
    if (u < 0.25) glowPx(ctx, q.x, q.y, 2.5, LASER[4], 0.2 * (1 - u / 0.25));
  }
  // a couple of slow embers drifting off the contact
  for (let i = 0; i < 3; i += 1) {
    const local = (((phase * 3 + i / 3) % 1) + 1) % 1;
    const age = local * 0.7;
    const world = {
      x: contact.x + Math.sin(age * 2.4 + i * 2.1) * (2 + age * 7),
      y: contact.y + Math.cos(age * 1.9 + i) * (1 + age * 4),
      z: 3 + age * (16 + i * 4),
    };
    const q = projectWorld(project, world);
    px(ctx, q.x, q.y, LASER[3], (1 - local) * 0.7);
    if (rand(S, i, Math.floor(t * 24) + 21) > 0.7) px(ctx, q.x + 1, q.y, LASER[2], (1 - local) * 0.5);
  }
}

function drawEmitters(ctx, project, tops, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const pulse = 0.5 + 0.5 * Math.sin(TAU * 2 * phase);
  for (const [index, id] of POST_IDS.entries()) {
    const world = id === "laser-post-a" ? tops.a : tops.b;
    const p = projectWorld(project, world);
    disc(ctx, p.x, p.y, 2.2, LASER[5], 0.75 + 0.2 * pulse);
    disc(ctx, p.x, p.y, 1, "#ffffff", 1);
    glowPx(ctx, p.x, p.y, 7 + 3 * pulse, LASER[4], 0.3 + 0.2 * pulse);
    if (rand(S, index, Math.floor(phase * 12) + 31) > 0.6) sparkle(ctx, p.x, p.y, 1 + (pulse > 0.8 ? 1 : 0), "#ffffff", LASER[6], 0.6);
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { time, phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const tops = postTopsOf(resolveAnchor, time);
  const contact = contactOf(phase, tops, seed);
  const sparks = sparksOf(time, contact, seed);
  const centerY = tops.a.y;

  return [
    // ---- ground layer: red pool between the posts + the burned trail behind the sweep ------------
    {
      id: "laser-floor-pool",
      layer: "ground",
      groundPoint: { x: (tops.a.x + tops.b.x) / 2, y: centerY },
      draw(ctx, project) {
        drawFloorPool(ctx, project, tops);
      },
    },
    {
      id: "laser-contact-scorch",
      layer: "ground",
      groundPoint: { x: contact.x, y: contact.y },
      draw(ctx, project) {
        drawContactScorch(ctx, project, time, tops, seed);
      },
    },
    // ---- world layer: post-head emitters, the strung grid, the sweeping V + its sparks -----------
    {
      id: "laser-emitters",
      layer: "world",
      groundPoint: { x: (tops.a.x + tops.b.x) / 2, y: centerY },
      draw(ctx, project) {
        drawEmitters(ctx, project, tops, phase, seed);
      },
    },
    {
      id: "laser-grid",
      layer: "world",
      groundPoint: { x: (tops.a.x + tops.b.x) / 2, y: centerY },
      draw(ctx, project) {
        const { beams } = beamsAt(time, options);
        for (const beam of beams) if (beam.kind === "grid") drawBeam(ctx, project, beam, phase, seed, beam.id === "laser-beam-top" ? 24 : 40);
      },
    },
    {
      id: "laser-sweep",
      layer: "world",
      groundPoint: { x: contact.x, y: contact.y },
      draw(ctx, project) {
        const { beams } = sweepBeamsAt(time, options);
        for (const beam of beams) drawBeam(ctx, project, beam, phase, seed, 30);
        drawSweep(ctx, project, time, tops, contact, sparks, phase, seed);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx laser-grid, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ duration: DUR, durationMs: DUR_MS, postIds: POST_IDS, gridCables: GRID_CABLES.map((cable) => cable.id) }),
  loopTime,
  posts: scene.props,
  postTopsOf,
  contactOf,
  contactHistory,
  gridPoint,
  beamsAt,
  sweepBeamsAt,
  sparksOf,
  sweepAt,
  palettes: Object.freeze({ laser: LASER, metal: METAL }),
});