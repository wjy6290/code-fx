// Sample — pixelfx nature/quake, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/quake.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the ground grit/stones/dust are adapted there from Sprite Fusion's
// explosion, MIT). Beats kept: the ground jolts three times, a rift tears forward along the floor glowing deep
// inside, slabs of floor heave up and drop back askew, pebbles and stones hop out of the split and dust bursts out
// of it while the rift breathes embers and finally closes into a dark scar.
//
// Oblique rebuild:
//   * the rift runs along the caster's ground `facing` from the `feet@0` anchor: the front distance is a pure
//     function of time and every rift point is `origin + facing * s + right * lateral(s)`, so rotating the facing
//     rotates the whole rift and jumping to any t rebuilds the same crack;
//   * the rift is a projected world polyline (dark inside, hot above the lip) whose *width* opens with the jolts,
//     so the ground plane squashes it naturally instead of a screen-space zigzag;
//   * each slab of floor is a closed-form body: on a jolt it heaves with its own velocity and tilt, falls under
//     gravity, lands flat again, and the next jolt can heave it again — no per-frame integration;
//   * every stone is a ballistic world body that lands with z exactly 0; dust puffs are closed-form too;
//   * one-shot identity preserved: 3.1 s, empty at/after the duration, the cooling scar keeps the tail readable.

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
  noiseFor,
  novaOrigin,
  normalizeFacing,
  projectWorld,
  px,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  smooth,
  smokePuff,
  sparkStreak,
  sparkle,
  style,
  tabulate,
  worldItem,
  worldLine,
  forwardOf,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/nature/quake.js";

export const id = "quake";
export const name = "地震裂地";
export const referenceEffectId = "pixelfx:nature/quake";
export const duration = 3.1;
export const loop = false;
export const defaultSeed = 12;
export const description =
  "地面沿施法朝向三次震动：地裂向前撕开、裂缝深处透出熔光、两侧地砖被顶起又歪斜砸落、碎石与尘土从裂口喷出 → 2.2s 起地缝合拢，熔光冷却成焦黑地缝与余烬。";

export const keyframes = Object.freeze([
  { t: 0.08, label: "第一次震动" },
  { t: 0.5, label: "第二次震动 / 地裂加速" },
  { t: 0.92, label: "第三次震动 / 碎石喷发" },
  { t: 1.3, label: "裂缝最宽 / 地砖歪斜" },
  { t: 2.2, label: "地缝合拢" },
  { t: 2.7, label: "熔光冷却 / 焦痕" },
]);

// ---- timeline (seconds; mirrors upstream quake.js) ------------------------------------------------
const JOLTS = Object.freeze([0.06, 0.5, 0.92]); // the three ground jolts
const CLOSE = 2.2; // the rift closes from here
const CLOSE_T = 0.5;
const DURATION = 3.1;
const REACH = 104; // how far the rift runs along the facing (world units; upstream reach = 118)
const SLAB_G = 950; // world units / s^2 for the heaved floor slabs
const ROCK_G = 300; // world units / s^2 for the stones

const SOIL = fitPalette(PAL.soil, 8);
const ROCK = fitPalette(PAL.rock, 8);
const GLOW = fitPalette(PAL.fire, 5);
const DUST = ["#8a8496", "#7d7280", "#6e6470", "#5b5566", "#4a4652"];
const N = noiseFor(DURATION);

/** The AoE origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** Facing for this frame. */
export const facingOf = (options = {}) => normalizeFacing(options.facing ?? { x: 1, y: 0 });

/** How far the rift has torn forward at time t (world units along the facing). */
export function openAt(t) {
  return ease.outCubic(clamp((t - JOLTS[0]) / 0.45)) * REACH * (0.55 + 0.45 * smooth(JOLTS[1], JOLTS[1] + 0.3, t));
}

/** The rift's width (how far the two lips are apart) at the point `s` along the rift. */
export function gapAt(t, s) {
  const closing = 1 - smooth(CLOSE, CLOSE + CLOSE_T, t);
  const wider = 0.6 + 0.4 * smooth(JOLTS[1], JOLTS[2] + 0.2, t);
  return closing * (1 + 2.6 * (1 - Math.min(1, s / REACH))) * wider;
}

/** How hot the rift glows inside (it cools after the closing starts). */
export function heatAt(t) {
  return smooth(0, 0.3, t) * (1 - smooth(1.4, CLOSE + 0.3, t)) * (0.8 + 0.2 * Math.sin(t * 17));
}

/** The jolt impulse envelope (used for the screen-shake / dust beats). */
export function shakeAt(t) {
  return JOLTS.reduce((sum, tj, i) => (t > tj ? sum + Math.exp(-(t - tj) * 9) * Math.sin((t - tj) * 80) * (1.6 - i * 0.3) : sum), 0);
}

/** The rift's jagged centre line as ground offsets from the origin (lateral wobble per step). */
export function riftOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const pts = [];
  let i = 0;
  for (let s = 0; s <= REACH; s += 2.6) {
    pts.push({ s, lateral: Math.sin(s * 0.19 + i * 0.7) * 1.6 + randRange(S, i, 41, -1.2, 1.2), i });
    i += 1;
  }
  return pts;
}

/** The heaved floor slabs: plates along the rift, each with its own per-jolt heave table. */
export function slabsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const slabs = [];
  let i = 0;
  for (let s = 8; s < REACH - 6; s += randRange(S, i, 51, 12, 17)) {
    const side = rand(S, i, 52) > 0.5 ? 1 : -1;
    const heaves = JOLTS.map((tj, j) => {
      const active = rand(S, i * 7 + j, 53) > 0.25 + (s / REACH) * 0.3;
      return {
        jolt: tj,
        active,
        vz: randRange(S, i * 7 + j, 54, 90, 185) * (1 - (s / REACH) * 0.5) * (1 - j * 0.18),
        tilt: side * randRange(S, i * 7 + j, 55, 0.15, 0.4),
        spin: randRange(S, i * 7 + j, 56, -2.4, 2.4),
      };
    });
    slabs.push({
      i,
      s,
      lateral: side * randRange(S, i, 57, 2.5, 7),
      side,
      w: randRange(S, i, 58, 4.5, 6.5), // half width along the right vector
      d: randRange(S, i, 59, 2.2, 3.6), // half depth along the facing
      heaves,
    });
    i += 1;
  }
  return slabs;
}

/** Slab state at t: height z, tilt and whether it is airborne (the latest active jolt wins). */
export function slabState(slab, t) {
  for (let j = slab.heaves.length - 1; j >= 0; j -= 1) {
    const heave = slab.heaves[j];
    if (!heave.active) continue;
    const age = t - heave.jolt;
    if (age < 0) continue;
    const tg = (2 * Math.abs(heave.vz)) / SLAB_G;
    if (age < tg) {
      return {
        z: Math.max(0, heave.vz * age - 0.5 * SLAB_G * age * age),
        tilt: heave.tilt + heave.spin * age,
        airborne: true,
        age,
      };
    }
    return { z: 0, tilt: clamp(heave.tilt * 0.3, -0.2, 0.2), airborne: false, age };
  }
  return { z: 0, tilt: 0, airborne: false, age: 0 };
}

/** Stones thrown out of the split by each jolt: closed-form ballistic bodies that land at z = 0. */
export function stonesOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const origin = originOf(resolveAnchor);
  const stones = [];
  let index = 0;
  JOLTS.forEach((jolt, j) => {
    const k = 1 - j * 0.2;
    const count = Math.round(14 * k) + 4;
    for (let i = 0; i < count; i += 1) {
      const s = randRange(S, index, 61, 2, REACH * (0.35 + 0.25 * j));
      const lateral = randRange(S, index, 62, -7, 7);
      const p = forwardOf(origin, facing, s, lateral);
      const side = rand(S, index, 63) > 0.5 ? 1 : -1;
      const body = ballistic(jolt + rand(S, index, 64) * 0.02, {
        x0: p.x,
        y0: p.y,
        z0: 1,
        vx: randRange(S, index, 65, -20, 20),
        vy: randRange(S, index, 66, -16, 16),
        vz: randRange(S, index, 67, 60, 210) * k,
        g: ROCK_G,
        bounce: 1,
        restitution: 0.28,
      });
      stones.push({
        i: index,
        jolt: j,
        body,
        landT: body.landT,
        rest: body.groundAt(body.landT + 1e-6),
        size: 1 + (rand(S, index, 68) > 0.65 ? 1 : 0),
        color: ROCK[2 + Math.round(rand(S, index, 69) * 3)],
        side,
      });
      index += 1;
    }
  });
  return stones;
}

/** Dust puffs bursting out of the split at every jolt. */
export function dustOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const origin = originOf(resolveAnchor);
  const puffs = [];
  let index = 0;
  JOLTS.forEach((jolt, j) => {
    const k = 1 - j * 0.2;
    for (let i = 0; i < Math.round(9 * k) + 2; i += 1) {
      const s = randRange(S, index, 71, 2, REACH * (0.3 + 0.3 * j));
      const p = forwardOf(origin, facing, s, randRange(S, index, 72, -6, 6));
      puffs.push({
        i: index,
        born: jolt + rand(S, index, 73) * 0.04,
        life: randRange(S, index, 74, 0.8, 1.5),
        x: p.x,
        y: p.y,
        vx: randRange(S, index, 75, -24, 24),
        vy: randRange(S, index, 76, -16, 16),
        vz: randRange(S, index, 77, 10, 40) * k,
        size: randRange(S, index, 78, 3.5, 6.5),
      });
      index += 1;
    }
  });
  return puffs;
}

/** Embers floating up out of the open rift between the jolts. */
export function embersOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 20, 81, (r, i) => ({
    i,
    born: JOLTS[0] + r.range(0, CLOSE - JOLTS[0] - 0.1),
    life: r.range(0.5, 1.2),
    s: r.range(0, REACH * 0.7),
    lateral: r.range(-2.5, 2.5),
    rise: r.range(20, 60),
  }));
}

// ---- drawing --------------------------------------------------------------------------------------

/** The rift: a projected jagged ground polyline, dark inside with a hot line above the lip. */
function drawRift(ctx, project, t, origin, facing, rift, seed) {
  const L = Math.min(openAt(t), REACH);
  if (L < 1) return;
  const heat = heatAt(t);
  const fade = 1 - smooth(DURATION - 0.6, DURATION - 0.08, t);
  const right = rightOf(facing);
  const shake = shakeAt(t) * 0.7;
  for (let i = 1; i < rift.length; i += 1) {
    const a = rift[i - 1];
    const b = rift[i];
    if (b.s > L) break;
    const gapA = gapAt(t, a.s);
    const gapB = gapAt(t, b.s);
    const wa = forwardOf(origin, facing, a.s, a.lateral);
    const wb = forwardOf(origin, facing, b.s, b.lateral);
    // the dark split: a band a few pixels wide, then the glowing seam above the lip
    for (let k = -2; k <= 2; k += 1) {
      if (k === 0) continue;
      const oa = { x: wa.x + right.x * k * 1.2 + shake, y: wa.y + right.y * k * 1.2, z: 0.1 };
      const ob = { x: wb.x + right.x * k * 1.2 + shake, y: wb.y + right.y * k * 1.2, z: 0.1 };
      worldLine(ctx, project, oa, ob, k < 0 ? SOIL[0] : "#0a0806", fade * (k === -2 || k === 2 ? 0.7 : 1));
    }
    worldLine(ctx, project, { x: wa.x, y: wa.y, z: 0.2 }, { x: wb.x, y: wb.y, z: 0.25 }, heat > 0.12 ? GLOW[2] : SOIL[1], (0.5 + 0.5 * heat) * fade);
    worldLine(ctx, project, { x: wa.x, y: wa.y + 0.6, z: 0.3 }, { x: wb.x, y: wb.y + 0.6, z: 0.35 }, heat > 0.4 ? "#fff4d0" : GLOW[1], 0.45 * heat * fade);
    // the rift's mouth: fill the widening gap with dark, hot in the middle
    const fill = Math.max(gapA, gapB) * 1.5;
    if (fill > 0.6) {
      const steps = Math.max(2, Math.round(fill));
      for (let k = 0; k < steps; k += 1) {
        const f = (k + 0.5) / steps - 0.5;
        const p = { x: (wa.x + wb.x) / 2 + right.x * f * fill + shake, y: (wa.y + wb.y) / 2 + right.y * f * fill, z: 0.15 };
        const hot = heat * clamp(1 - Math.abs(f) * 1.2);
        const q = projectWorld(project, p);
        px(ctx, q.x, q.y, hot > 0.55 ? GLOW[3] : hot > 0.3 ? GLOW[2] : hot > 0.08 ? GLOW[1] : SOIL[0], fade);
        if (hot > 0.35 && k % 2 === 0) glowPx(ctx, q.x, q.y, 5, GLOW[1], 0.22 * hot * fade);
      }
    }
    // the lifted lips
    const lipL = projectWorld(project, { x: wa.x + right.x * (gapA * 0.5 + 0.6), y: wa.y + right.y * (gapA * 0.5 + 0.6), z: 0.4 });
    const lipR = projectWorld(project, { x: wa.x - right.x * (gapA * 0.5 + 0.6), y: wa.y - right.y * (gapA * 0.5 + 0.6), z: 0.4 });
    px(ctx, lipL.x + Math.round(shake), lipL.y, ROCK[6], 0.9 * fade);
    px(ctx, lipR.x + Math.round(shake), lipR.y, ROCK[5], 0.85 * fade);
    if (i % 4 === 0 && heat > 0.1) {
      const p = projectWorld(project, { x: wa.x, y: wa.y, z: 0.6 });
      glowPx(ctx, p.x, p.y, 7, GLOW[2], 0.24 * heat * fade);
    }
  }
  // the tearing head
  const head = forwardOf(origin, facing, L);
  if (L < REACH - 0.5) {
    const p = projectWorld(project, { x: head.x, y: head.y, z: 0.6 });
    glowPx(ctx, p.x, p.y, 13, GLOW[2], 0.45 * fade);
    sparkle(ctx, p.x, p.y, 2, "#ffffff", GLOW[3], 0.8 * fade);
  }
}

/** The ground layer: rift + the slab shadows + the closing scar. */
function drawGround(ctx, project, t, origin, facing, rift, slabs, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fade = 1 - smooth(DURATION - 0.6, DURATION - 0.08, t);
  // the wide dark shaken zone around the rift
  const L = Math.min(openAt(t), REACH);
  const mid = forwardOf(origin, facing, L * 0.5);
  const shakeK = Math.min(1, L / REACH) * (1 - smooth(CLOSE, CLOSE + CLOSE_T, t) * 0.7);
  if (shakeK > 0.02) {
    groundDisc(ctx, project, mid, Math.max(6, L * 0.45), {
      step: 4,
      alphaAt: (u) => 0.16 * shakeK * fade * (1 - u),
      colorAt: () => SOIL[0],
    });
  }
  drawRift(ctx, project, t, origin, facing, rift, seed);
  // slab shadows on the floor while they are still down
  for (const slab of slabs) {
    const state = slabState(slab, t);
    if (state.airborne) continue;
    const p = forwardOf(origin, facing, slab.s, slab.lateral);
    groundDisc(ctx, project, p, slab.w * 0.9, { step: 2, alphaAt: (u) => 0.2 * (1 - u) * fade, colorAt: () => SOIL[0] });
  }
  // the closing scar: a dark band under the rift line with a last ember
  if (t > CLOSE) {
    for (let i = 1; i < rift.length; i += 2) {
      const a = rift[i - 1];
      const b = rift[i];
      const wa = forwardOf(origin, facing, a.s, a.lateral);
      const wb = forwardOf(origin, facing, b.s, b.lateral);
      worldLine(ctx, project, { x: wa.x, y: wa.y, z: 0.1 }, { x: wb.x, y: wb.y, z: 0.1 }, SOIL[0], 0.8 * fade);
    }
    const ember = 0.25 * fade;
    for (let i = 0; i < 8; i += 1) {
      const s = (i / 8) * REACH * 0.8;
      const p = forwardOf(origin, facing, s, rand(S, i, 91) * 3 - 1.5);
      const q = projectWorld(project, { x: p.x, y: p.y, z: 0.3 });
      if (Math.sin(t * 4 + i * 1.7) < 0.1) px(ctx, q.x, q.y, GLOW[1], ember);
    }
  }
}

/** One heaved slab of floor: a projected plate outline with real height z and tilt. */
function drawSlab(ctx, project, t, origin, facing, slab) {
  const state = slabState(slab, t);
  if (state.z <= 0.4) return;
  const right = rightOf(facing);
  const centre = forwardOf(origin, facing, slab.s, slab.lateral);
  const cosT = Math.cos(state.tilt);
  const sinT = Math.sin(state.tilt);
  const corner = (u, v) => {
    // local plate coordinates: u along the facing, v along the right vector; tilt rotates about the right axis
    const lx = u * slab.d * cosT - v * slab.w * sinT * 0.4;
    const ly = v * slab.w + u * slab.d * sinT * 0.5;
    return { x: centre.x + facing.x * lx + right.x * ly, y: centre.y + facing.y * lx + right.y * ly, z: state.z };
  };
  const c0 = projectWorld(project, corner(-1, -1));
  const c1 = projectWorld(project, corner(1, -1));
  const c2 = projectWorld(project, corner(1, 1));
  const c3 = projectWorld(project, corner(-1, 1));
  // the top face (two triangles approximated by edge strokes + a dithered fill)
  linePx(ctx, c0.x, c0.y, c1.x, c1.y, ROCK[6], 1);
  linePx(ctx, c1.x, c1.y, c2.x, c2.y, ROCK[5], 1);
  linePx(ctx, c2.x, c2.y, c3.x, c3.y, ROCK[4], 1);
  linePx(ctx, c3.x, c3.y, c0.x, c0.y, ROCK[5], 1);
  for (let k = 0; k < 3; k += 1) {
    const u = (k + 0.5) / 3;
    const a = projectWorld(project, corner(u, -1));
    const b = projectWorld(project, corner(u, 1));
    linePx(ctx, a.x, a.y, b.x, b.y, ROCK[4], 0.6);
  }
  // the underside columns down to the floor
  const feet = projectWorld(project, { x: centre.x, y: centre.y, z: 0 });
  linePx(ctx, c0.x, c0.y, feet.x, feet.y, SOIL[0], 0.8);
  linePx(ctx, c1.x, c1.y, feet.x, feet.y, SOIL[0], 0.7);
  linePx(ctx, c2.x, c2.y, feet.x, feet.y, SOIL[0], 0.7);
  linePx(ctx, c3.x, c3.y, feet.x, feet.y, SOIL[0], 0.8);
  // the lifted lip catches a bit of the rift glow
  const heat = heatAt(t);
  if (heat > 0.15) {
    px(ctx, c1.x, c1.y, GLOW[2], 0.5 * heat);
    glowPx(ctx, c1.x, c1.y, 5, GLOW[2], 0.12 * heat);
  }
}

/** Falling stones (z exactly 0 once landed) + dust puffs + rare dust embers. */
function drawStonesDust(ctx, project, t, origin, facing, stones, puffs, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const stone of stones) {
    if (t < stone.body.born) continue;
    const z = stone.body.zAt(t);
    const pos = stone.body.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.4, z) });
    const alpha = clamp((DURATION - t) / 0.4);
    if (z > 0.4) {
      const prev = stone.body.prevAt(t, 0.03);
      const q = projectWorld(project, prev);
      linePx(ctx, q.x, q.y, p.x, p.y, ROCK[3], 0.5 * alpha);
      style(ctx, stone.color, alpha);
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
      if (stone.size > 1) {
        style(ctx, ROCK[6], alpha);
        ctx.fillRect(Math.round(p.x) + 1, Math.round(p.y) - 1, 1, 1);
      }
    } else {
      const X = Math.round(p.x);
      const Y = Math.round(p.y);
      style(ctx, ROCK[1], alpha);
      ctx.fillRect(X - stone.size, Y, stone.size * 2 + 1, 1);
      style(ctx, stone.color, alpha);
      ctx.fillRect(X - stone.size + 1, Y - 1, Math.max(1, stone.size * 2 - 1), 1);
      if (rand(S, stone.i, Math.floor(t * 8)) > 0.75) px(ctx, X, Y - 2, ROCK[6], 0.7 * alpha);
    }
  }
  for (const puff of puffs) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const wp = { x: puff.x + puff.vx * age, y: puff.y + puff.vy * age, z: 1 + puff.vz * age - 3 * age * age };
    if (wp.z < 0.2) continue;
    smokePuff(ctx, project, wp, 1 - u, puff.size * (0.7 + u * 1.1), DUST, { aMul: 0.55 });
  }
  // embers drifting up out of the open rift (placed on the rotated rift line)
  for (const ember of embersOf(undefined, facing, seed)) {
    const age = t - ember.born;
    if (age < 0 || age > ember.life) continue;
    const u = age / ember.life;
    const gp = forwardOf(origin, facing, ember.s, ember.lateral);
    const p = projectWorld(project, { x: gp.x, y: gp.y, z: 1 + ember.rise * u * (1 - u * 0.3) });
    px(ctx, p.x, p.y, u < 0.4 ? "#ffffff" : GLOW[2], (1 - u) * 0.8);
    if (u < 0.4) glowPx(ctx, p.x, p.y, 3, GLOW[1], 0.16 * (1 - u));
  }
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
  const facing = facingOf(options);
  const origin = originOf(options.resolveAnchor);
  const groundPoint = { x: origin.x, y: origin.y };
  const rift = riftOf(seed);
  const slabs = slabsOf(seed);
  const items = [];

  // ---- ground layer: the rift, the shaken zone, the closing scar ------------------------------------
  items.push(groundItem("quake-ground", groundPoint, (ctx, project) => drawGround(ctx, project, time, origin, facing, rift, slabs, seed)));

  // ---- world layer: heaved slabs, stones + dust ----------------------------------------------------
  if (time > JOLTS[0]) {
    const shakeX = shakeAt(time);
    for (const slab of slabs) {
      const state = slabState(slab, time);
      if (state.z <= 0.4 && slab.heaves.every((heave) => !heave.active)) continue;
      const p = forwardOf(origin, facing, slab.s, slab.lateral);
      items.push(worldItem(`quake-slab-${slab.i}`, { x: p.x + shakeX, y: p.y }, (ctx, project) => drawSlab(ctx, project, time, origin, facing, slab)));
    }
    items.push(worldItem("quake-debris", groundPoint, (ctx, project) => drawStonesDust(ctx, project, time, origin, facing, stonesOf(options.resolveAnchor, facing, seed), dustOf(options.resolveAnchor, facing, seed), seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx quake, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ jolts: JOLTS, close: CLOSE, closeTime: CLOSE_T, duration: DURATION, reach: REACH, slabGravity: SLAB_G, rockGravity: ROCK_G }),
  originOf,
  facingOf,
  openAt,
  gapAt,
  heatAt,
  shakeAt,
  riftOf,
  slabsOf,
  slabState,
  stonesOf,
  dustOf,
  embersOf,
  palettes: Object.freeze({ soil: SOIL, rock: ROCK, glow: GLOW, dust: DUST }),
  /** The rift's world ground points up to the current front (each one on `origin + facing * s + right * lateral`). */
  riftPoints(resolveAnchor, facing, t, seed = defaultSeed) {
    const origin = originOf(resolveAnchor);
    const L = Math.min(openAt(t), REACH);
    return riftOf(seed)
      .filter((p) => p.s <= L)
      .map((p) => ({ s: p.s, lateral: p.lateral, point: forwardOf(origin, facing, p.s, p.lateral) }));
  },
  /** The rift front's world point (`origin + facing * openAt(t)`). */
  frontPoint(resolveAnchor, facing, t) {
    return forwardOf(originOf(resolveAnchor), facing, Math.min(openAt(t), REACH));
  },
});