// Sample — pixelfx nature/thorns, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/thorns.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the punching-up wave with overshoot, white frame and debris is adapted
// there from Sprite Fusion's ice spikes, MIT). Beats kept: a seam races out across the floor and hooked thorns punch
// up out of it one after another, each bigger than the last, in bursts of dirt and green light; while they stand
// glints run up their lit edges and leaves unfurl round their feet; then they sink back one after another.
//
// Oblique rebuild:
//   * the thorns ring the caster on the ground plane: six fixed world ground points around the `feet@0` anchor (a
//     direction-invariant radial area effect), each with its own rise time and sink time, so the eruption order is a
//     readable clockwise wave and the effect is identical for every facing;
//   * every thorn is world-space: its base is a real ground point (z = 0), its centre line curves up and hooks away
//     in world (x, y) as z rises, rasterised row by row through `project`, so it stands on the floor in the oblique
//     camera instead of being a screen-space horn;
//   * the chips it tears out are closed-form ballistic rock bodies that land with z exactly 0; the seam ring, the
//     light and the leaf collars are projected ground-plane geometry;
//   * one-shot identity preserved: 2.4 s, empty at/after the duration, the settling dust keeps the tail readable.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  linePx,
  novaOrigin,
  projectWorld,
  px,
  rand,
  randRange,
  ringPx,
  sanitizeSeed,
  smooth,
  sparkle,
  style,
  tabulate,
  worldItem,
  worldLine,
  xScaleOf,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/nature/thorns.js";

export const id = "thorns";
export const name = "荆棘破土";
export const referenceEffectId = "pixelfx:nature/thorns";
export const duration = 2.4;
export const loop = false;
export const defaultSeed = 8;
export const description =
  "施法者周围地面：一圈地缝从脚点向外疾走，六根勾刺荆棘按顺时针依次破土（每根更大、白闪帧 + 绿光、土屑飞溅）→ 叶鞘张开、亮边泛光 → 1.45s 起依次缩回地下，扬尘与余辉收尾。";

export const keyframes = Object.freeze([
  { t: 0.1, label: "地缝外向疾走" },
  { t: 0.16, label: "首根荆棘破土" },
  { t: 0.5, label: "六根依次隆起" },
  { t: 0.9, label: "叶鞘张开 / 绿光" },
  { t: 1.45, label: "开始缩回" },
  { t: 1.9, label: "末根没入" },
  { t: 2.3, label: "扬尘收尾" },
]);

// ---- timeline (seconds; mirrors upstream thorns.js) ------------------------------------------------
const SEAM_START = 0.04; // the seam starts racing out
const SEAM_RUN = 0.5; // ...and reaches the outer ring after this
const RISE = 0.11; // one thorn's punch-up time
const SINK = 0.36; // one thorn's sink time
const DURATION = 2.4;
const COUNT = 6;
const RING_IN = 13; // inner radius of the thorn ring (world units)
const RING_OUT = 30; // outer radius
const G = 420; // world units / s^2 for the chips

const THORN = fitPalette(["#160c0e", "#2e1418", "#4e2224", "#743a30", "#9a5a3e", "#c08458", "#e2b484", "#fbe8c8"], 8);
const GLOW = fitPalette(["#123818", "#2f7a2a", "#6cb83a", "#c8f070"], 4);
const SOIL = fitPalette(PAL.soil, 8);

/** The AoE origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** The seam ring radius at time t (it races out to the outer ring and closes again at the end). */
export function seamRadius(t) {
  const run = ease.outCubic(clamp((t - SEAM_START) / SEAM_RUN));
  return (RING_OUT + 6) * run * (0.55 + 0.45 * smooth(0.05, 0.35, t));
}

/**
 * The six thorns, clockwise round the caster: each has a fixed ground base (polar offset), its own punch-up and
 * sink times, and grows bigger and wider with the index (upstream `count` wave).
 */
export function thornsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = Array.from({ length: COUNT }, (_, i) => {
    const k = i / (COUNT - 1);
    const a = (i / COUNT) * TAU - Math.PI / 2 + randRange(S, i, 1, -0.12, 0.12);
    const d = RING_IN + (RING_OUT - RING_IN) * (0.2 + 0.8 * k) * randRange(S, i, 2, 0.9, 1.05);
    return {
      i,
      a,
      d,
      bx: Math.cos(a) * d,
      by: Math.sin(a) * d * 0.85,
      h: (14 + 30 * k + randRange(S, i, 3, -1.5, 1.5)) * 0.92,
      w: 5.5 + 8 * k,
      lean: randRange(S, i, 4, -1, 1.4) + k * 1.6,
      hook: (14 + 30 * k) * randRange(S, i, 5, 0.16, 0.24),
      at: 0.12 + i * 0.075 + randRange(S, i, 6, 0, 0.02),
      sink: 1.45 + i * 0.06,
      // the hook curls about the ring tangent so the thorns lean away from the caster
      dirX: -Math.sin(a) * (rand(S, i, 7) > 0.5 ? 1 : -1),
      dirY: Math.cos(a) * (rand(S, i, 7) > 0.5 ? 1 : -1),
      seed: Math.round(randRange(S, i, 8, 1, 9999)),
    };
  });
  return list;
}

/** Punch-up envelope 0..~1.1 (outBack overshoot, then the sink after the thorn's own sink time). */
export function growthAt(thorn, t) {
  if (t < thorn.at) return 0;
  const up = ease.outBack(clamp((t - thorn.at) / RISE), 2.4);
  const down = 1 - smooth(thorn.sink, thorn.sink + SINK, t);
  return Math.max(0, up * down);
}

/** Current thorn height (world units); 0 when it is under the floor. */
export function heightAt(thorn, t) {
  return thorn.h * growthAt(thorn, t);
}

/** The thorn's ground base point (z = 0) — a real ground point on the ring. */
export function baseOf(origin, thorn) {
  return { x: origin.x + thorn.bx, y: origin.y + thorn.by, z: 0 };
}

/** Chips of dirt and stone torn out of the ground as the thorns punch up (ballistic, land at z = 0). */
export function chipsOf(origin, thorns, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const chips = [];
  for (const thorn of thorns) {
    const base = baseOf(origin, thorn);
    const n = 3 + Math.round(5 * (thorn.h / 44));
    for (let k = 0; k < n; k += 1) {
      const key = thorn.i * 17 + k;
      const a = rand(S, key, 21) * TAU;
      const sp = randRange(S, key, 22, 20, 90);
      const body = ballistic(thorn.at + rand(S, key, 23) * 0.03, {
        x0: base.x + randRange(S, key, 24, -2, 2),
        y0: base.y + randRange(S, key, 25, -1.5, 1.5),
        z0: 0.6,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.7,
        vz: randRange(S, key, 26, 40, 130),
        g: G,
        bounce: 1,
        restitution: 0.28,
      });
      chips.push({ key, thorn: thorn.i, body, life: randRange(S, key, 27, 0.6, 1.05), size: 1 + Math.round(rand(S, key, 28)), color: SOIL[2 + Math.round(rand(S, key, 29) * 3)] });
    }
  }
  return chips;
}

/** Green glints / motes rising off the thorns while they stand. */
export function motesOf(origin, thorns, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 22, 41, (r, i) => {
    const thorn = thorns[i % thorns.length];
    return {
      i,
      thorn: thorn.i,
      born: thorn.at + r.range(0.05, 0.5),
      life: r.range(0.4, 0.8),
      dx: r.range(-3, 3),
      dz: r.range(2, 0.6 * thorn.h),
      rise: r.range(6, 20),
    };
  });
}

// ---- drawing --------------------------------------------------------------------------------------

/** One hooked thorn: world-height rows along a curved centre line, lit left edge / bright ridge / dark right. */
function drawThorn(ctx, project, t, origin, thorn, white) {
  const g = growthAt(thorn, t);
  if (g < 0.02) return;
  const h = thorn.h * Math.min(1.08, g);
  if (h < 1.2) return;
  const base = baseOf(origin, thorn);
  const xScale = xScaleOf(project);
  const rows = Math.max(3, Math.round(h / 1));
  for (let r = 0; r <= rows; r += 1) {
    const u = r / rows;
    const z = h * u;
    // the centre line leans and then hooks away in world x/y (visible in the oblique projection)
    const off = thorn.lean * u + thorn.hook * Math.pow(u, 2.4);
    const wx = base.x + thorn.dirX * off;
    const wy = base.y + thorn.dirY * off;
    const p = projectWorld(project, { x: wx, y: wy, z });
    const half = (thorn.w * 0.5 * Math.pow(1 - u, 0.9) + 0.4) * xScale;
    const X = Math.round(p.x);
    const Y = Math.round(p.y);
    if (half < 0.6) {
      px(ctx, X, Y, white ? "#ffffff" : THORN[6], 1);
      continue;
    }
    const L = Math.round(X - half);
    const R = Math.round(X + half);
    if (white) {
      style(ctx, "#ffffff", 1);
      ctx.fillRect(L, Y, Math.max(1, R - L + 1), 1);
      continue;
    }
    // the lit left edge, the bright ridge just left of centre, the shaded right flank
    const ridge = Math.round(X - half * 0.15);
    style(ctx, THORN[1], 1);
    ctx.fillRect(L - 1, Y, 1, 1);
    ctx.fillRect(R + 1, Y, 1, 1);
    style(ctx, u > 0.85 ? THORN[7] : u > 0.5 ? THORN[5] : THORN[4], 1);
    ctx.fillRect(L, Y, Math.max(1, ridge - L), 1);
    style(ctx, u > 0.8 ? THORN[7] : THORN[6], 1);
    ctx.fillRect(ridge, Y, Math.max(1, Math.round(X) - ridge + 1), 1);
    style(ctx, u > 0.7 ? THORN[3] : THORN[2], 1);
    ctx.fillRect(Math.round(X) + 1, Y, Math.max(1, R - Math.round(X)), 1);
    // grain flecks up the horn
    if (r % 3 === 0) px(ctx, X, Y, THORN[3], 0.7);
  }
  // the hooked point at the tip
  const tipOff = thorn.lean + thorn.hook;
  const tip = projectWorld(project, { x: base.x + thorn.dirX * tipOff, y: base.y + thorn.dirY * tipOff, z: h });
  px(ctx, tip.x, tip.y, white ? "#ffffff" : THORN[7], 1);
  px(ctx, tip.x + 1, tip.y + 1, THORN[5], 0.8);
  // a barb off the back
  if (h > 14) {
    const u0 = 0.34;
    const u1 = 0.46;
    const p0 = projectWorld(project, { x: base.x + thorn.dirX * (thorn.lean * u0 + thorn.hook * Math.pow(u0, 2.4)), y: base.y + thorn.dirY * (thorn.lean * u0 + thorn.hook * Math.pow(u0, 2.4)), z: h * u0 });
    const p1 = projectWorld(project, { x: base.x + thorn.dirX * (thorn.lean * u1 + thorn.hook * Math.pow(u1, 2.4)), y: base.y + thorn.dirY * (thorn.lean * u1 + thorn.hook * Math.pow(u1, 2.4)), z: h * u1 });
    linePx(ctx, p0.x - 3, p0.y, p1.x - 6, p1.y - 4, THORN[3], 0.95);
    linePx(ctx, p0.x - 3, p0.y + 1, p1.x - 6, p1.y - 3, THORN[1], 0.9);
    px(ctx, p1.x - 6, p1.y - 4, THORN[7], 0.9);
  }
  // the green glow burst of the breakthrough
  const age = t - thorn.at;
  if (age >= 0 && age < 0.3) {
    const k = 1 - age / 0.3;
    glowPx(ctx, tip.x, tip.y, Math.round(thorn.h * 0.5 + 6), GLOW[2], 0.35 * k);
  }
  // glints running up the lit edge while it stands
  if (t > thorn.at + 0.2 && t < thorn.sink) {
    const pulse = (t * 1.6 + thorn.i * 0.4) % 1;
    const p = projectWorld(project, {
      x: base.x + thorn.dirX * (thorn.lean * pulse + thorn.hook * Math.pow(pulse, 2.4)) - 1,
      y: base.y + thorn.dirY * (thorn.lean * pulse + thorn.hook * Math.pow(pulse, 2.4)),
      z: h * pulse,
    });
    px(ctx, p.x, p.y, GLOW[3], 0.8);
    if (pulse > 0.3 && pulse < 0.6) glowPx(ctx, p.x, p.y, 4, GLOW[2], 0.16);
  }
}

/** The leaf collar unfurling round a thorn's foot (three tiny blades), folding away as it sinks. */
function drawCollar(ctx, project, t, origin, thorn) {
  const g = growthAt(thorn, t);
  const k = clamp((t - thorn.at - 0.04) / 0.18) * (1 - smooth(thorn.sink, thorn.sink + SINK, t));
  if (k <= 0.05 || g <= 0.05) return;
  const base = baseOf(origin, thorn);
  const len = (7 + thorn.w * 0.5) * k;
  for (const [sd, a0, sz] of [
    [-1, -2.5, 1],
    [1, -0.55, 0.9],
    [-1, -1.9, 0.7],
  ]) {
    const ang = a0 + sd * 0.25 * (1 - k) + Math.sin(t * 4 + thorn.bx) * 0.06;
    const L = len * sz;
    const bx = base.x + Math.cos(ang) * L * 0.5;
    const by = base.y + Math.sin(ang) * L * 0.5;
    const tip = { x: base.x + Math.cos(ang) * L, y: base.y + Math.sin(ang) * L, z: 0.6 };
    worldLine(ctx, project, { x: bx, y: by, z: 0.4 }, tip, GLOW[1], 0.9);
    worldLine(ctx, project, { x: bx + 1, y: by, z: 0.5 }, { x: tip.x + 1, y: tip.y, z: 0.7 }, GLOW[3], 0.7);
    px(ctx, projectWorld(project, tip).x, projectWorld(project, tip).y, GLOW[3], 0.9);
  }
  const p = projectWorld(project, base);
  glowPx(ctx, p.x, p.y, 5, GLOW[2], 0.18 * k);
}

/** The ground layer: the racing seam ring, the burst spots under the thorns and the settling dust. */
function drawGround(ctx, project, t, origin, thorns, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const seam = seamRadius(t);
  const seamK = 1 - smooth(0.7, 1.2, t);
  const fade = 1 - smooth(DURATION - 0.5, DURATION - 0.08, t);
  // the first frame: the ground is already splitting under the caster
  if (seam < 2) {
    const k = clamp(t / 0.08);
    const p = projectWorld(project, origin);
    glowPx(ctx, p.x, p.y, 5 + 7 * k, GLOW[2], 0.22 + 0.2 * k);
    groundDisc(ctx, project, origin, 2 + 4 * k, { step: 2, alphaAt: (u) => 0.4 * (1 - u), colorAt: () => SOIL[1] });
  }
  if (seam > 1 && seamK > 0.02) {
    for (let i = 0; i < 40; i += 1) {
      const a = (i / 40) * TAU;
      const rr = seam + Math.sin(a * 5 + t * 6) * 1.4;
      const wp = { x: origin.x + Math.cos(a) * rr, y: origin.y + Math.sin(a) * rr * 0.85, z: 0.1 };
      const p = projectWorld(project, wp);
      const hot = clamp(1 - (seam - rr) / 6) * (1 - smooth(0.6, 1.2, t));
      px(ctx, p.x, p.y, hot > 0.4 ? GLOW[3] : hot > 0.1 ? GLOW[2] : SOIL[0], seamK * fade);
      if (hot > 0.3 && i % 4 === 0) glowPx(ctx, p.x, p.y, 5, GLOW[2], 0.24 * hot * fade);
    }
    // the seam's own dark split ring
    groundRing(ctx, project, origin, { radius: seam, color: SOIL[0], alpha: 0.45 * seamK * fade, segments: 44 });
  }
  // the burst spots / soil rings under each thorn
  for (const thorn of thorns) {
    if (t < thorn.at) continue;
    const age = t - thorn.at;
    const k = 1 - smooth(0.5, 1.1, age);
    if (k <= 0.02) continue;
    const base = baseOf(origin, thorn);
    groundDisc(ctx, project, base, thorn.w * 1.1, {
      step: 2,
      alphaAt: (u) => 0.5 * k * fade * (1 - u) * (1 - u),
      colorAt: (u, wx, wy) => (rand(S, Math.round(wx * 2), Math.round(wy * 2), 7) > 0.5 ? SOIL[1] : SOIL[2]),
    });
    if (age < 0.35) {
      const p = projectWorld(project, base);
      glowPx(ctx, p.x, p.y, 10, GLOW[2], 0.3 * (1 - age / 0.35));
    }
  }
  // settling dust ring after they sink
  if (t > 1.8) {
    const k = clamp(1 - (t - 1.8) / 0.55);
    groundRing(ctx, project, origin, { radius: 14 + 20 * ease.outCubic(clamp((t - 1.8) / 0.5)), color: SOIL[3], alpha: 0.35 * k, segments: 30 });
    for (let i = 0; i < 10; i += 1) {
      const a = rand(S, i, 61) * TAU;
      const d = randRange(S, i, 62, 4, RING_OUT);
      const p = projectWorld(project, { x: origin.x + Math.cos(a) * d, y: origin.y + Math.sin(a) * d * 0.85, z: 1 + 3 * (1 - k) });
      px(ctx, p.x, p.y, SOIL[3], 0.4 * k);
    }
  }
}

/** The chips (ballistic, land at z = 0) + green motes. */
function drawChips(ctx, project, t, origin, thorns, chips, motes, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const chip of chips) {
    const age = t - chip.body.born;
    if (age < 0 || age > chip.life) continue;
    const z = chip.body.zAt(t);
    const pos = chip.body.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.4, z) });
    const alpha = clamp((chip.life - age) / 0.2);
    if (z > 0.4) {
      const ang = chip.key * 1.7 + age * 12;
      style(ctx, chip.color, alpha);
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
      style(ctx, SOIL[5], alpha);
      ctx.fillRect(Math.round(p.x + Math.cos(ang) * 2), Math.round(p.y + Math.sin(ang)), 1, 1);
    } else {
      style(ctx, SOIL[1], alpha * 0.8);
      ctx.fillRect(Math.round(p.x) - chip.size, Math.round(p.y), chip.size * 2 + 1, 1);
      style(ctx, chip.color, alpha * 0.8);
      ctx.fillRect(Math.round(p.x) - chip.size + 1, Math.round(p.y) - 1, Math.max(1, chip.size * 2 - 1), 1);
    }
  }
  for (const mote of motes) {
    const age = t - mote.born;
    if (age < 0 || age > mote.life) continue;
    const thorn = thorns[mote.thorn % thorns.length];
    const u = age / mote.life;
    const base = baseOf(origin, thorn);
    const wp = { x: base.x + mote.dx, y: base.y, z: 1 + mote.dz * (0.4 + u) + mote.rise * u };
    const p = projectWorld(project, wp);
    px(ctx, p.x, p.y, u < 0.4 ? GLOW[3] : GLOW[2], Math.sin(Math.PI * u) * 0.9);
    if (u < 0.5) glowPx(ctx, p.x, p.y, 3, GLOW[2], 0.14 * (1 - u));
  }
  void S;
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const origin = originOf(options.resolveAnchor);
  const groundPoint = { x: origin.x, y: origin.y };
  const thorns = thornsOf(seed);
  const items = [];

  // ---- ground layer: seam ring, burst spots, settling dust -----------------------------------------
  items.push(groundItem("thorns-ground", groundPoint, (ctx, project) => drawGround(ctx, project, time, origin, thorns, seed)));

  // ---- world layer: one item per thorn (sorted by its real ground base), then chips and motes ------
  for (const thorn of thorns) {
    if (heightAt(thorn, time) < 1.2 && drawCollarK(thorn, time) <= 0.05) continue;
    const base = baseOf(origin, thorn);
    items.push(
      worldItem(`thorns-${thorn.i}`, { x: base.x, y: base.y }, (ctx, project) => {
        drawThorn(ctx, project, time, origin, thorn, time - thorn.at >= 0 && time - thorn.at < 0.035);
        drawCollar(ctx, project, time, origin, thorn);
        // break through the surface: a hard white/green flash frame
        const age = time - thorn.at;
        if (age >= 0 && age < 0.16) {
          const p = projectWorld(project, { x: base.x, y: base.y, z: 2 });
          sparkle(ctx, p.x, p.y, Math.round(2 + 3 * (1 - age / 0.16)), GLOW[3], GLOW[2], 0.85 * (1 - age / 0.16));
        }
      }),
    );
  }
  items.push(worldItem("thorns-chips", groundPoint, (ctx, project) => drawChips(ctx, project, time, origin, thorns, chipsOf(origin, thorns, seed), motesOf(origin, thorns, seed), seed)));
  return items;
}

/** Collar visibility helper (kept tiny so the item filter above stays readable). */
function drawCollarK(thorn, t) {
  return clamp((t - thorn.at - 0.04) / 0.18) * (1 - smooth(thorn.sink, thorn.sink + SINK, t));
}

/** Side-view original player (vendored pixelfx thorns, MIT) for the horizontal reference canvas. */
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
    seamStart: SEAM_START,
    seamRun: SEAM_RUN,
    rise: RISE,
    sink: SINK,
    duration: DURATION,
    count: COUNT,
    ringIn: RING_IN,
    ringOut: RING_OUT,
    gravity: G,
  }),
  originOf,
  seamRadius,
  thornsOf,
  growthAt,
  heightAt,
  baseOf,
  chipsOf,
  motesOf,
  palettes: Object.freeze({ thorn: THORN, glow: GLOW, soil: SOIL }),
  /** All thorn base points relative to the anchor (real ground points on the ring). */
  basePoints(resolveAnchor) {
    const origin = originOf(resolveAnchor);
    return thornsOf(defaultSeed).map((thorn) => ({ thorn: thorn.i, ...baseOf(origin, thorn), angle: thorn.a, distance: thorn.d, at: thorn.at, sink: thorn.sink }));
  },
});