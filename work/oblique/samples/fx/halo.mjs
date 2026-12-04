// Sample — Pixelfx holy/halo, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/holy/halo.js` at 5294518c (MIT; vendored copy in ../vendor/pixelfx/).
// Original beats kept: a ring of gold light floats over the head, a glint runs round it, fine dust sifts down
// from it and the head catches its light — a 2 s loop.
//
// Oblique rebuild:
//   * the halo is a *horizontal* world-plane ring at head height above the caster (a true 3D ring: the fixed
//     oblique projection turns it into the readable ellipse by itself — no screen-space fake);
//   * the travelling glint is an angle on that world ring, so it goes round the head in perspective; the dust
//     motes fall from the ring down to the head/shoulders along closed-form periodic paths;
//   * a soft head-light glow and a faint floor pool make the buff read against the ground;
//   * loop time is quantised to whole milliseconds before the modulo, so `frameAt(t) === frameAt(t + k*duration)`
//     is bit-identical (campfire/rain precedent).

import { TAU, clamp, fitPalette, lerp, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { glowPx, groundDisc, pixel, projectWorld, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/holy/halo.js";

export const id = "halo";
export const name = "圣光环";
export const referenceEffectId = "pixelfx:holy/halo";
export const duration = 2.0; // upstream meta.duration, unchanged
export const loop = true;
export const defaultSeed = 4;
export const description =
  "圣光环 loop：头顶水平金色光环悬浮，流光沿环奔跑，细尘从环上飘落、头部受光；脚下微光池。2s 周期毫秒量化、接缝逐位一致。";

export const keyframes = Object.freeze([
  { t: 0, label: "光环浮现" },
  { t: 0.5, label: "流光起跑" },
  { t: 1, label: "流光半圈 / 细尘飘落" },
  { t: 1.5, label: "头部受光" },
  { t: 2, label: "循环回到起点" },
]);

const DURATION = 2.0;
const DUR_MS = Math.round(DURATION * 1000);
const RING_RADIUS = 8.6; // world radius of the halo
const RING_LIFT = 9.5; // world height above the head/chest hook
const MOTES = 12;
const RAMP = fitPalette(["#5a3a10", "#a0701e", "#e0a838", "#ffd76a", "#fff0b0", "#ffffff"], 6);
const EAST = Object.freeze({ x: 1, y: 0 });

const normalize = (facing) => {
  const x = Number(facing?.x ?? 1);
  const y = Number(facing?.y ?? 0);
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
};

/** Loop-safe frame time: ms quantised, reduced modulo the cycle. */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

// ---- anchors ------------------------------------------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 });
function fallbackAnchor(actor, hook, facing = EAST) {
  const f = normalize(facing);
  if (hook === "feet") return { ...START, z: 0 };
  if (hook === "hand") return { x: START.x + f.x * 5.6, y: START.y + f.y * 5.6, z: 16.2 };
  return { x: START.x + f.x * 1.2, y: START.y + f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, facing));

/** The halo is anchored on the caster: ring centre (head height), the head hook and the feet. */
export function anchorsAt(resolveAnchor, time, facing = EAST) {
  const head = queryAnchor(resolveAnchor, "caster", "hit", time, facing);
  const feet = queryAnchor(resolveAnchor, "caster", "feet", time, facing);
  return { head, feet, ring: { x: head.x, y: head.y, z: head.z + RING_LIFT } };
}

/** World point on the halo ring at angle theta (horizontal plane, world units). */
export function ringPoint(anchors, theta) {
  return {
    x: anchors.ring.x + Math.cos(theta) * RING_RADIUS,
    y: anchors.ring.y + Math.sin(theta) * RING_RADIUS * 0.62,
    z: anchors.ring.z + Math.sin(theta * 2) * 0.6,
  };
}

/** Closed-form dust mote: falls from the ring down past the head, twinkling. */
export function moteAt(anchors, phase, index, seed = defaultSeed) {
  const off = rand(seed, index, 31);
  const local = (phase + off) % 1;
  const theta = rand(seed, index, 32) * TAU + local * 1.6;
  const start = ringPoint(anchors, theta);
  const drift = Math.sin((local + rand(seed, index, 33)) * TAU) * 1.4;
  const world = {
    x: lerp(start.x, anchors.head.x, local) + drift,
    y: lerp(start.y, anchors.head.y, local) + drift * 0.4,
    z: lerp(start.z, anchors.head.z, local),
  };
  return { index, local, world, alpha: Math.sin(Math.PI * local) * 0.85 };
}

// ---- drawing ------------------------------------------------------------------------------------

/** The halo: a horizontal world ring (double band), a travelling glint and a head-light. */
function drawHalo(ctx, project, anchors, phase, seed, alpha) {
  const steps = Math.max(48, Math.ceil(RING_RADIUS * 9));
  const glintTheta = phase * TAU * 2; // two laps per cycle
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * TAU;
    const p = projectWorld(project, ringPoint(anchors, theta));
    // gold band: the far half dimmer (a thin 3D ring already reads as an ellipse through the projection)
    const far = Math.sin(theta) < 0;
    const pulse = 0.72 + 0.28 * Math.sin(phase * TAU * 2 + theta * 2);
    style(ctx, far ? RAMP[2] : RAMP[3], alpha * (far ? 0.55 : 0.9) * pulse);
    pixel(ctx, p.x, p.y);
    if (!far) {
      style(ctx, RAMP[4], alpha * 0.55 * pulse);
      pixel(ctx, p.x, p.y - 1);
    }
    // a secondary inner ring, slightly raised
    const q = projectWorld(project, { x: anchors.ring.x + Math.cos(theta) * (RING_RADIUS - 2.2), y: anchors.ring.y + Math.sin(theta) * (RING_RADIUS - 2.2) * 0.62, z: anchors.ring.z + 0.8 });
    style(ctx, RAMP[1], alpha * 0.35);
    if ((i & 1) === 0) pixel(ctx, q.x, q.y);
  }
  // the glint running round the ring
  const g = projectWorld(project, ringPoint(anchors, glintTheta));
  sparkle(ctx, g.x, g.y, 2, "#ffffff", RAMP[4], alpha * 0.9);
  glowPx(ctx, g.x, g.y, 9, RAMP[4], alpha * 0.4);
  const trail = projectWorld(project, ringPoint(anchors, glintTheta - 0.5));
  glowPx(ctx, trail.x, trail.y, 6, RAMP[3], alpha * 0.18);
  // the head catches the ring's light
  const head = projectWorld(project, anchors.head);
  glowPx(ctx, head.x, head.y - 2, 10, RAMP[3], alpha * (0.16 + 0.06 * Math.sin(phase * TAU)));
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (absolute; reduced modulo the cycle internally)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { time, phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalize(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const anchors = anchorsAt(resolveAnchor, time, facing);
  const items = [];

  items.push({
    id: "halo-floor-pool",
    layer: "ground",
    groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
    capture: "caster.feet@current",
    draw(ctx, project) {
      const breathe = 0.5 + 0.5 * Math.sin(phase * TAU * 2);
      groundDisc(ctx, project, anchors.feet, 9 + 2 * breathe, {
        step: 2,
        alphaAt: (u) => 0.08 * (1 - u) * alive(phase),
        colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 41) > 0.6 ? RAMP[2] : RAMP[1]),
      });
    },
  });
  items.push({
    id: "halo-ring",
    layer: "world",
    groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
    actor: "caster",
    relativeOrder: 1,
    capture: "caster.hit@current",
    draw(ctx, project) {
      drawHalo(ctx, project, anchors, phase, seed, alive(phase));
    },
  });
  items.push({
    id: "halo-motes",
    layer: "world",
    groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
    actor: "caster",
    relativeOrder: 1,
    capture: "caster.hit@current",
    draw(ctx, project) {
      for (let i = 0; i < MOTES; i += 1) {
        const mote = moteAt(anchors, phase, i, seed);
        if (mote.alpha <= 0.03) continue;
        const p = projectWorld(project, mote.world);
        style(ctx, mote.local < 0.5 ? RAMP[3] : RAMP[2], mote.alpha);
        pixel(ctx, p.x, p.y);
      }
    },
  });
  return items;
}

/** The loop is always "on"; a tiny breathing term keeps the very first frame from being blank. */
function alive(phase) {
  return 0.75 + 0.25 * (0.5 + 0.5 * Math.sin(phase * TAU * 2));
}

/** Side-view original player (vendored pixelfx holy/halo, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DURATION, radius: RING_RADIUS, lift: RING_LIFT, motes: MOTES, glintLaps: 2, loop: true }),
  loopTime,
  anchorsAt,
  ringPoint,
  moteAt,
  phaseAt(t) {
    const { phase } = loopTime(t);
    return phase < 0.15 ? "appear" : phase < 0.5 ? "glint" : phase < 0.8 ? "drift" : "settle";
  },
  ringAt(resolveAnchor, t, facing = EAST) {
    const { time, phase } = loopTime(t);
    const anchors = anchorsAt(resolveAnchor, time, facing);
    return { center: anchors.ring, radius: RING_RADIUS, glintTheta: phase * TAU * 2, glint: ringPoint(anchors, phase * TAU * 2) };
  },
});