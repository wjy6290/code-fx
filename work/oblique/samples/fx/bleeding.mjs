// Sample — pixelfx status/bleeding, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/bleeding.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; its beads, drops, drying splats and crowns are adapted there from
// Sprite Fusion's blood, MIT). 2.4 s loop, actor 2. Beats kept: three wounds (two arm edges, one on the front of the
// torso) run and bead, each bead lets go and falls, spatters into a glossy pool that ripples; every heartbeat
// (upstream BEAT = duration / 2 = 1.2 s) the body flashes red and the first wound spurts a little.
//
// Oblique rebuild:
//   * the wounds are sampled from the host's own `characterPixels("target", loopLocalTime)` snapshot, so the gashes
//     and their runs sit on the rendered silhouette and follow its breathing; the sample never draws a second body;
//   * beads fall vertically in world z: a drop's design-x never changes while it falls, and the landing height is
//     the target's own `resolveAnchor("target","feet")` projection — the world-space pool then ripples under it;
//   * the near blood (gashes / runs / falling drops / splats / heartbeat flush) is an actor-relative +1 item drawn
//     after the sprite, the far side (dark mist and far droplets) a -1 item drawn before it and occluded by the
//     body; both layers exist on every frame;
//   * the loop phase is quantized on a 120 Hz grid before any anchor/pixel query, so `frameAt(t)` is strictly
//     periodic across the 2.4 s seam (live breathing included) and jump-safe.
//
// The character itself is drawn by the scene host; this sample only draws the wounds, blood and pool.

import { clamp, mixHex, rand, sanitizeSeed, smooth } from "../lib/math.mjs";
import { glowPx, groundDisc, groundRing, linePx, px } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/bleeding.js";

export const id = "bleeding";
export const name = "流血";
export const referenceEffectId = "pixelfx:status/bleeding";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 5;
export const description =
  "贴身流血状态：三道伤口沿角色轮廓渗血、血珠下淌后垂直坠落到脚下，在世界血泊里溅开并随心跳泛起涟漪；心跳时身体泛红、第一道伤口喷出血点，远近血雾按角色前后层遮挡；2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.22, label: "三道伤口渗血" },
  { t: 0.72, label: "血珠沿身体下淌" },
  { t: 1.2, label: "心跳：身体泛红 / 第一道伤口喷血" },
  { t: 1.78, label: "血滴落地溅开" },
  { t: 2.32, label: "血泊涟漪（回到循环起点）" },
]);

// ---- loop phase grid ------------------------------------------------------------------------------
const DURATION = 2.4;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS);
const BEAT = DURATION / 2; // upstream heartbeat
const GRAV = 900; // design px / s^2 (upstream G)
const SPLAT_LIFE = DURATION * 0.85; // upstream splat life
const HURT_SPAN = 0.12; // upstream: the body flash lasts 0.12 s after each beat

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

const mod = (value, span) => ((value % span) + span) % span;

/** Heartbeat state at loop-local time: which beat, phase inside it (0..1.2), red-flush strength (1..0). */
export function beatAt(t) {
  const phase = phaseTime(t);
  const ph = mod(phase, BEAT);
  return { beat: Math.floor(phase / BEAT) % 2, ph, hurt: Math.max(0, 1 - ph / HURT_SPAN) };
}

// Fallbacks so frameAt stays drawable when called outside a scene host (tests, preview boot).
const FALLBACK_FEET = Object.freeze({ x: 82, y: -30, z: 0 });
const FALLBACK_HIT = Object.freeze({ x: 82, y: -30, z: 13.2 });

// Fixed oblique camera (BATCH1-CONTRACT §5). Only used to turn the target's own feet anchor into the design-canvas
// y that a body-attached pixel falls to; the scene host still projects every world item itself in draw().
const PROJECTION = Object.freeze({ originX: 160, originY: 112, depthY: 0.55, heightZ: 0.85 });
const screenOf = (world) => ({
  x: PROJECTION.originX + world.x,
  y: PROJECTION.originY + world.y * PROJECTION.depthY - (world.z ?? 0) * PROJECTION.heightZ,
});

const RAMP = Object.freeze(["#350711", "#5e0c1b", "#931327", "#c71e33", "#f2384a", "#ff8a7a"]);

/** The target's visible body pixels at loop-local time, or null on a host without the capability. */
function bodyOf(options, phase) {
  if (typeof options.characterPixels !== "function") return null;
  try {
    const snapshot = options.characterPixels("target", phase);
    return snapshot && Array.isArray(snapshot.pixels) && snapshot.pixels.length ? snapshot : null;
  } catch {
    return null;
  }
}

/**
 * The three wounds, sampled off the host silhouette: a left arm edge, a pixel on the front of the torso and a right
 * hip edge (upstream: two arm edges + the front of the body). Returns absolute design pixels, or null without a
 * snapshot. `run` is how many body pixels the blood can run down before it has to drip.
 */
export function woundsOf(snapshot) {
  if (!snapshot || !snapshot.bounds) return null;
  const { minX, maxX, minY, height } = snapshot.bounds;
  const set = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
  const rowOf = (fraction) => Math.round(minY + height * fraction);
  const edgeAt = (fraction, side) => {
    const row = rowOf(fraction);
    let best = null;
    for (const point of snapshot.pixels) {
      if (point.y !== row) continue;
      if (!best || (side < 0 ? point.x < best.x : point.x > best.x)) best = point;
    }
    return best;
  };
  const centreX = Math.round((minX + maxX) / 2);
  let front = null;
  for (const point of snapshot.pixels) {
    if (point.y < rowOf(0.5) || point.y > rowOf(0.68)) continue;
    if (point.x < centreX + 1 || point.x > centreX + 3) continue;
    if (!front || point.y > front.y) front = point;
  }
  const runOf = (point) => {
    let run = 1;
    while (run < 3 && set.has(`${point.x},${point.y + run + 1}`)) run += 1;
    return run;
  };
  const list = [];
  const add = (point, side, drops, phase) => {
    if (!point) return;
    list.push({ x: point.x, y: point.y, run: runOf(point), side, drops, phase });
  };
  add(edgeAt(0.45, -1) ?? { x: minX, y: rowOf(0.45) }, -1, 3, 0);
  add(front ?? { x: centreX + 2, y: rowOf(0.6) }, 1, 2, 0.35);
  add(edgeAt(0.62, 1) ?? { x: maxX, y: rowOf(0.62) }, 1, 2, 0.7);
  return list;
}

const FALLBACK_WOUNDS = Object.freeze([
  { dx: -5, dy: -9, run: 2, side: -1, drops: 3, phase: 0 },
  { dx: 2, dy: -6, run: 2, side: 1, drops: 2, phase: 0.35 },
  { dx: 5, dy: -5, run: 2, side: 1, drops: 2, phase: 0.7 },
]);

/** Absolute wounds for this frame: from the character snapshot when available, else a nominal body layout. */
function resolveWounds(snapshot, foot) {
  const sampled = woundsOf(snapshot);
  if (sampled) return { source: "characterPixels", list: sampled };
  return {
    source: "fallback",
    list: FALLBACK_WOUNDS.map((wound) => ({
      x: Math.round(foot.x + wound.dx),
      y: Math.round(foot.y + wound.dy),
      run: wound.run,
      side: wound.side,
      drops: wound.drops,
      phase: wound.phase,
    })),
  };
}

/**
 * Every blood drop of the loop at loop-local time, in absolute design coordinates. A drop's life is the upstream
 * one: swell at the end of the run (62 % of its period), fall ballistically from the run bottom to the feet plane,
 * then dry into a splat for the rest of the loop. Positions are closed-form, so jumps are exact.
 */
export function dropStates(phase, seed, wounds, foot) {
  const drops = [];
  wounds.forEach((wound, woundIndex) => {
    const period = DURATION / wound.drops;
    const runBottom = wound.y + wound.run + 1;
    const fallH = Math.max(1, foot.y - runBottom);
    const fallT = Math.sqrt((2 * fallH) / GRAV);
    const swellT = period * 0.62;
    for (let k = 0; k < wound.drops; k += 1) {
      const born = wound.phase * period + k * period;
      const age = mod(phase - born, DURATION);
      const big = (k + Math.round(Math.abs(wound.x))) % 2 === 0;
      const common = { woundIndex, k, big, period, born, swellT, fallT, runBottom, x: wound.x, side: wound.side };
      if (age < swellT) {
        const u = age / swellT;
        drops.push({ ...common, state: "swell", age, u, y: runBottom, len: u < 0.35 ? 1 : u < 0.75 ? 2 : 3, splatAge: -1 });
      } else if (age < swellT + fallT) {
        const f = age - swellT;
        drops.push({ ...common, state: "fall", age, f, u: f / fallT, y: runBottom + 0.5 * GRAV * f * f, vy: GRAV * f, splatAge: -1 });
      } else {
        drops.push({ ...common, state: "splat", age, y: foot.y - 1, u: 1, splatAge: age - swellT - fallT, splatLife: SPLAT_LIFE });
      }
    }
  });
  return drops;
}

/** Everything a frame needs, resolved from the loop-local time only (pure, no host projection needed). */
export function stateAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const feet = anchorOf(options.resolveAnchor, "target", "feet", phase, FALLBACK_FEET);
  const hit = anchorOf(options.resolveAnchor, "target", "hit", phase, FALLBACK_HIT);
  const snapshot = bodyOf(options, phase);
  const foot = screenOf(feet);
  const wounds = resolveWounds(snapshot, foot);
  const drops = dropStates(phase, seed, wounds.list, foot);
  return { phase, seed, feet, hit, foot, snapshot, source: wounds.source, wounds: wounds.list, drops };
}

// ---- drawing: world-space pool under the target ---------------------------------------------------
function drawPool(ctx, project, phase, seed, feet) {
  const beat = Math.exp(-mod(phase, BEAT) / 0.25);
  // a dark glossy pool with a bright wet rim (upstream: the pool under the lowest wounds)
  groundDisc(ctx, project, feet, 6.5, {
    step: 2,
    z: 0.15,
    alphaAt: (u) => 0.55 * (1 - u * 0.72) * (0.9 + 0.1 * beat),
    colorAt: (u, wx, wy) => {
      const n = rand(seed, Math.round(wx), Math.round(wy), 31);
      return n > 0.8 ? RAMP[2] : n > 0.3 ? RAMP[1] : RAMP[0];
    },
  });
  groundRing(ctx, project, feet, { radius: 6.4, z: 0.2, color: RAMP[2], alpha: 0.45 });
  groundRing(ctx, project, feet, { radius: 4.2, z: 0.2, color: RAMP[1], alpha: 0.3 });
  // the heartbeat ripples the pool (upstream glows it per beat)
  for (let k = 0; k < 2; k += 1) {
    const age = mod(phase - k * BEAT, DURATION);
    if (age > 0.55) continue;
    const u = age / 0.55;
    groundRing(ctx, project, feet, { radius: 2 + u * 13, z: 0.2, color: RAMP[3], alpha: 0.32 * (1 - u) });
  }
  // a wet sheen pixel travelling round the rim
  const angle = (phase / DURATION) * Math.PI * 2;
  const rimWorld = { x: feet.x + Math.cos(angle) * 6, y: feet.y + Math.sin(angle) * 6, z: 0.2 };
  const rim = project(rimWorld);
  px(ctx, rim.x, rim.y, RAMP[4], 0.8);
}

// ---- drawing: far side of the body (-1) -----------------------------------------------------------
function drawMist(ctx, phase, seed, foot, snapshot) {
  const bounds = snapshot?.bounds;
  const centreX = bounds ? Math.round((bounds.minX + bounds.maxX) / 2) : Math.round(foot.x);
  const midY = bounds ? Math.round((bounds.minY + bounds.maxY) / 2) : Math.round(foot.y - 10);
  // dark blood mist rolling up behind the torso (closed-form loop, 9 puffs)
  for (let i = 0; i < 9; i += 1) {
    const t0 = (i / 9) * DURATION;
    const life = 0.65 + rand(seed, i, 11) * 0.5;
    const age = mod(phase - t0, DURATION);
    if (age > life) continue;
    const u = age / life;
    const k = Math.sin(Math.PI * u);
    const x = centreX + (rand(seed, i, 12) - 0.5) * 16 + Math.sin(age * 3.1 + i) * 1.6;
    const y = midY + 3 - u * 12 - rand(seed, i, 13) * 3;
    glowPx(ctx, x, y, 2 + u * 2, i % 2 ? RAMP[1] : RAMP[0], 0.17 * k);
    if (rand(seed, i, 14) > 0.4) px(ctx, x, y, RAMP[2], 0.5 * k);
  }
  // a few far droplets falling behind the body
  for (let i = 0; i < 4; i += 1) {
    const t0 = (i / 4) * DURATION + 0.11;
    const life = 0.9;
    const age = mod(phase - t0, DURATION);
    if (age > life) continue;
    const u = age / life;
    const x = centreX - 8 + rand(seed, i, 21) * 16;
    const y = midY - 2 + u * u * 20;
    px(ctx, x, y, RAMP[2], 0.5 * (1 - u));
  }
}

// ---- drawing: the blood on and around the body (+1) ----------------------------------------------
function drawSplat(ctx, drop) {
  const age = drop.splatAge;
  if (age < 0 || age > drop.splatLife) return;
  const spread = smooth(0, 0.1, age);
  const halfWidth = (drop.big ? 2.2 : 1.4) * (0.5 + 0.5 * spread);
  const fade = 1 - smooth(drop.splatLife - 0.5, drop.splatLife, age);
  const tone = age < 0.35 ? 4 : age < 1 ? 3 : 2;
  for (let xx = Math.floor(drop.x - halfWidth); xx <= Math.ceil(drop.x + halfWidth); xx += 1) {
    const edge = Math.abs(xx + 0.5 - drop.x) > halfWidth * 0.75;
    px(ctx, xx, drop.y, edge ? RAMP[tone - 1] : RAMP[tone], fade);
  }
  if (age < 0.3) px(ctx, drop.x - 0.5, drop.y, RAMP[5], fade);
  // the crown of droplets thrown up by the landing
  if (age < 0.4) {
    for (let j = 0; j < (drop.big ? 3 : 2); j += 1) {
      const vx = (j % 2 ? 1 : -1) * (18 + 24 * rand(drop.woundIndex, j, 1));
      const vy = -(40 + 40 * rand(drop.woundIndex, j, 2));
      const dx = vx * age;
      const dy = vy * age + 0.5 * GRAV * age * age;
      if (dy > 0) continue;
      px(ctx, drop.x + dx, drop.y + dy, j ? RAMP[3] : RAMP[4]);
    }
  }
}

function drawFront(ctx, data) {
  const { phase, seed, hit, snapshot, wounds, drops } = data;
  const beat = beatAt(phase);
  // heartbeat: the body's own pixels flush red for a moment (front overlay, like upstream's blend)
  if (snapshot && beat.hurt > 0.02) {
    for (const point of snapshot.pixels) {
      px(ctx, point.x, point.y, mixHex(point.color, RAMP[3], 0.3 * beat.hurt));
    }
    const hitScreen = screenOf(hit);
    glowPx(ctx, hitScreen.x, hitScreen.y, 10, RAMP[4], 0.22 * beat.hurt);
  }
  // the wounds: a dark gash with a wet lip, and the blood running down the body
  for (const wound of wounds) {
    px(ctx, wound.x, wound.y - 1, RAMP[1]);
    px(ctx, wound.x - wound.side, wound.y - 1, RAMP[0]);
    px(ctx, wound.x - wound.side, wound.y, RAMP[2]);
    for (let y = wound.y; y <= wound.y + wound.run; y += 1) {
      px(ctx, wound.x, y, y === wound.y ? RAMP[4] : y >= wound.y + wound.run ? RAMP[3] : RAMP[2]);
    }
  }
  for (const drop of drops) {
    if (drop.state === "swell") {
      // a bead gathers at the end of the run, sags and stretches
      for (let j = 0; j < drop.len; j += 1) px(ctx, drop.x, drop.runBottom + j, j === drop.len - 1 ? RAMP[2] : RAMP[3]);
      if (drop.len === 3) px(ctx, drop.x - 1, drop.runBottom + 2, RAMP[1]);
      px(ctx, drop.x, drop.runBottom + drop.len - 2, drop.u > 0.5 ? RAMP[5] : RAMP[4]);
    } else if (drop.state === "fall") {
      // a bead with a tail while it is fast; the 2x2 bead is shifted half a pixel like the original
      const tail = Math.min(5, drop.vy * 0.012);
      if (tail >= 1) linePx(ctx, drop.x, drop.y - tail, drop.x, drop.y - 1, drop.big ? RAMP[3] : RAMP[2]);
      if (drop.big) {
        px(ctx, drop.x, drop.y, RAMP[5]);
        px(ctx, drop.x + 1, drop.y, RAMP[4]);
        px(ctx, drop.x, drop.y + 1, RAMP[3]);
        px(ctx, drop.x + 1, drop.y + 1, RAMP[2]);
      } else {
        px(ctx, drop.x, drop.y, RAMP[4]);
      }
    } else {
      drawSplat(ctx, drop);
    }
  }
  // the heartbeat squeezes a spurt from the first wound: droplets streak out and fall
  const first = wounds[0];
  if (first && beat.ph < 0.5) {
    for (let j = 0; j < 7; j += 1) {
      const vx = first.side * (18 + 42 * rand(seed, j, 7));
      const vy = -(15 + 50 * rand(seed, j, 8));
      const tt = beat.ph - j * 0.012;
      if (tt <= 0) continue;
      const x = first.x + vx * tt;
      const y = first.y + vy * tt + 0.5 * 800 * tt * tt;
      if (y > first.y + 10) continue;
      linePx(ctx, x - vx * 0.02, y - vy * 0.02 - 400 * tt * 0.02, x, y, j % 3 ? RAMP[3] : RAMP[2]);
      px(ctx, x, y, j % 2 ? RAMP[5] : RAMP[4]);
    }
  }
}

// ---- sample contract -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const data = stateAt(t, options);
  const groundPoint = { x: data.feet.x, y: data.feet.y };
  return [
    {
      id: "bleeding-pool",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawPool(ctx, project, data.phase, data.seed, data.feet);
      },
    },
    {
      // far side: drawn before the target sprite, so the body occludes the mist
      id: "bleeding-mist-back",
      layer: "world",
      actor: "target",
      relativeOrder: -1,
      draw(ctx) {
        drawMist(ctx, data.phase, data.seed, data.foot, data.snapshot);
      },
    },
    {
      // near side: drawn after the target sprite, so wounds and drops cover the body
      id: "bleeding-wounds-front",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx) {
        drawFront(ctx, data);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx bleeding, MIT) for the horizontal reference canvas. */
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
    duration: DURATION,
    loopFps: LOOP_FPS,
    loopFrames: LOOP_FRAMES,
    beat: BEAT,
    gravity: GRAV,
    splatLife: SPLAT_LIFE,
    hurtSpan: HURT_SPAN,
  }),
  phaseTime,
  beatAt,
  stateAt,
  woundsOf,
  dropStates,
  woundsAt(t, options = {}) {
    const data = stateAt(t, options);
    return { source: data.source, wounds: data.wounds, foot: data.foot };
  },
  dropsAt(t, options = {}) {
    return stateAt(t, options).drops;
  },
  splatsAt(t, options = {}) {
    return stateAt(t, options).drops.filter((drop) => drop.state === "splat");
  },
});