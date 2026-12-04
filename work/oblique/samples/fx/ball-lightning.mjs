// Sample — Pixelfx lightning/ball-lightning, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/lightning/ball-lightning.js` at 5294518c (vendored + PROVENANCE.md). Beats
// kept: a crackling ball of plasma drifting on a wandering closed loop, spitting arcs off its skin and leaving a
// wake of fading motes, and zapping the floor when it dips low — a seamless 4 s loop.
//
// Oblique rebuild: the ball is a floating world item on a closed world path at height z (two integer-frequency
// excursions per loop, so the path closes exactly); it is drawn as a projected plasma ball, its arcs are world
// paths from the skin to nearby points (some to the ground when it dips), the wake motes are looped particles in
// world space, and a floor zap leaves a projected scorch/ring.

import {
  boltPath,
  clamp,
  disc,
  drawBolt,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  lightHalo,
  loopClock,
  makeR,
  mixHex,
  propSite,
  px,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/lightning/ball-lightning.js";

export const id = "ball-lightning";
export const name = "球状闪电";
export const referenceEffectId = "pixelfx:lightning/ball-lightning";
export const duration = 4.0;
export const loop = true;
export const defaultSeed = 5;
export const description = "悬浮球状闪电：等离子球沿闭合世界路径游荡，皮肤上不断甩出电弧、身后拖着渐隐的余辉，低垂时向地面放电并留下焦痕，4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.4, label: "等离子球成形" },
  { t: 1.1, label: "甩出第一道电弧" },
  { t: 1.9, label: "低垂接近地面" },
  { t: 2.4, label: "向地面放电" },
  { t: 3.1, label: "游荡回升" },
  { t: 3.9, label: "循环接缝" },
]);

const DUR = duration;
const BASE_Z = 24;
const SITE_OFFSET = Object.freeze({ x: 50, y: -8 });
const BALL_R = 5;

export function ballSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#120a2a", "#2a1450", "#4a2280", "#7a3ac0", "#a868e8", "#d0a8ff", "#f0e0ff", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[5], "#ffffff", 0.3), wake: wakeOf(seed), arcs: arcsOf(seed) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Closed world path of the ball at a loop phase: an integer-frequency figure that returns to its start. */
export function ballAt(phase) {
  return {
    x: 20 * Math.sin(phase * TAU) + 7 * Math.sin(phase * TAU * 2 + 1),
    y: 10 * Math.cos(phase * TAU + 0.4) + 4 * Math.cos(phase * TAU * 3),
    z: BASE_Z + 8 * Math.sin(phase * TAU * 2 + 0.7),
  };
}

const WAKE_COUNT = 26;
function wakeOf(seed) {
  const out = [];
  for (let i = 0; i < WAKE_COUNT; i++) {
    const r = makeR(seed, i, 100);
    out.push({ i, born: r.next(), life: r.range(0.5, 1.1), size: r.range(1, 2), sway: r.range(0, TAU) });
  }
  return out;
}

const ARC_COUNT = 7;
function arcsOf(seed) {
  const out = [];
  for (let i = 0; i < ARC_COUNT; i++) {
    const r = makeR(seed, i, 200);
    out.push({ i, born: r.next(), life: r.range(0.18, 0.36), th: r.range(0, TAU), len: r.range(8, 20), down: r.chance(0.3), jitter: r.range(0, TAU) });
  }
  return out;
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

/** True when the ball dips low enough to zap the floor (special assertion hook). */
export function lowAt(phase) {
  return ballAt(phase).z < BASE_Z - 4;
}

function drawGround(ctx, project, site, phase, table) {
  const C = table.C;
  const ball = ballAt(phase);
  // a scorch and a ring where it zaps the floor as it passes low
  if (lowAt(phase)) {
    const gx = site.x + ball.x;
    const gy = site.y + ball.y;
    groundDisc(ctx, project, { x: gx, y: gy }, 4, { step: 1.5, alphaAt: (u) => 0.5 * (1 - u), colorAt: () => C[1] });
    groundRing(ctx, project, { x: gx, y: gy }, { radius: 3 + 5 * (1 - clamp((ball.z - (BASE_Z - 8)) / 8)), thickness: 1, color: C[5], alpha: 0.7 });
  }
  // a cold light pool follows beneath it
  groundDisc(ctx, project, { x: site.x + ball.x, y: site.y + ball.y }, 12, {
    step: 2,
    alphaAt: (u) => 0.16 * (1 - u) * (1 - u),
    colorAt: () => C[4],
  });
}

function drawBall(ctx, project, site, phase, table) {
  const C = table.C;
  const ball = ballAt(phase);
  const centre = { x: site.x + ball.x, y: site.y + ball.y, z: ball.z };
  const c = project(centre);
  // the plasma ball: bright core, banded skin
  for (let dy = -BALL_R; dy <= BALL_R; dy++) {
    const half = Math.floor(Math.sqrt(Math.max(0, BALL_R * BALL_R - dy * dy)));
    for (let dx = -half; dx <= half; dx++) {
      const d = Math.hypot(dx, dy) / BALL_R;
      px(ctx, c.x + dx, c.y + dy, d > 0.82 ? C[2] : d > 0.55 ? C[3] : d > 0.3 ? C[5] : "#ffffff", d > 0.82 ? 0.9 : 1);
    }
  }
  glowPx(ctx, c.x, c.y, 12, C[4], 0.4);
  // arcs off its skin: jagged world paths in random directions (some to the floor when it is low)
  for (const arc of table.arcs) {
    const age = loopAge(phase, arc.born, arc.life);
    if (age === null) continue;
    const k = 1 - age / arc.life;
    const th = arc.th + Math.sin(phase * TAU + arc.jitter) * 0.4;
    const dx = Math.cos(th) * arc.len;
    const dy = Math.sin(th) * arc.len * 0.5;
    const to = arc.down && lowAt(phase) ? { x: centre.x + dx * 0.5, y: centre.y + dy, z: 0.5 } : { x: centre.x + dx, y: centre.y + dy, z: centre.z + (Math.sin(th) * arc.len) * 0.6 };
    const from = { x: centre.x + Math.cos(th) * BALL_R, y: centre.y + Math.sin(th) * BALL_R * 0.5, z: centre.z + Math.sin(th) * BALL_R * 0.5 };
    drawBolt(ctx, boltPath(project, from, to, table.seed, arc.i * 7 + Math.round(phase * 20), { amp: 2.4, segments: 5, t: phase * DUR }), C, { glow: 0.3 * k, alpha: k });
    if (arc.down && lowAt(phase)) glowPx(ctx, project(to).x, project(to).y, 5, C[5], 0.3 * k);
  }
  // wake of fading motes trailing the path
  for (const mote of table.wake) {
    const age = loopAge(phase, mote.born, mote.life);
    if (age === null) continue;
    const trail = ballAt(phase - age / DUR);
    const p = project({ x: site.x + trail.x + Math.sin(age * 5 + mote.sway) * 1.5, y: site.y + trail.y, z: trail.z + 1 - age * 3 });
    const k = 1 - age / mote.life;
    px(ctx, p.x, p.y, k > 0.5 ? C[5] : C[4], 0.8 * k);
    if (mote.size > 1 && k > 0.5) glowPx(ctx, p.x, p.y, 2, C[4], 0.2 * k);
  }
}

function drawLight(ctx, project, site, phase, table) {
  const ball = ballAt(phase);
  lightHalo(ctx, project, { x: site.x + ball.x, y: site.y + ball.y, z: ball.z }, 20, table.GLOW, 0.24);
  lightHalo(ctx, project, { x: site.x + ball.x, y: site.y + ball.y, z: 2 }, 16, table.C[5], lowAt(phase) ? 0.24 : 0.1);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = ballSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("ball-lightning-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("ball-lightning-ball", groundPoint, (ctx, project) => drawBall(ctx, project, site, phase, table)),
    worldItem("ball-lightning-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, baseZ: BASE_Z, radius: BALL_R, siteOffset: SITE_OFFSET }),
  ballSiteOf,
  ballAt,
  lowAt,
  tablesFor,
  particles: Object.freeze({ wake: WAKE_COUNT, arcs: ARC_COUNT }),
});