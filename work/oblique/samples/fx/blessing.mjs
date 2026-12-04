// Sample — Pixelfx holy/blessing, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/holy/blessing.js` at 5294518c (MIT; vendored copy in ../vendor/pixelfx/).
// Original beats kept: a soft cone of light rests on the character from above, sparkles drift down through it,
// twinkle and wink out where they land on the head and shoulders, and the light gently breathes — a 3 s loop.
//
// Oblique rebuild:
//   * the caster's head/chest anchor and feet are queried from the host every frame, so the blessing follows a
//     moving caster; the cone's top is a real high world point above the caster (z = head + 110), so its
//     projected length and taper are the oblique projection's, not a screen-space cheat;
//   * the cone is a dithered pixel volume (side rays + falloff), the motes are closed-form periodic paths from
//     the top of the cone down to the head (their phase comes from the loop phase, never from accumulated state),
//     and each mote pops a tiny white spark exactly where it lands;
//   * the floor gets a warm breathing light pool under the feet (ground layer) so the buff reads on the ground;
//   * loop time is quantised to whole milliseconds before the modulo (campfire/rain precedent), which makes
//     `frameAt(t) === frameAt(t + k*duration)` bit-identical.

import { TAU, clamp, ease, fitPalette, lerp, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, glowPx, groundDisc, groundRing, pixel, projectWorld, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/holy/blessing.js";

export const id = "blessing";
export const name = "圣光祝福";
export const referenceEffectId = "pixelfx:holy/blessing";
export const duration = 3.0; // upstream meta.duration, unchanged
export const loop = true;
export const defaultSeed = 3;
export const description =
  "圣光祝福 loop：角色头顶降下柔和光锥，光尘沿锥体飘落、闪烁并在头肩处熄灭；脚下暖光池呼吸，光锥随角色移动。3s 周期毫秒量化、接缝逐位一致。";

export const keyframes = Object.freeze([
  { t: 0, label: "光锥就位" },
  { t: 0.75, label: "光尘下落" },
  { t: 1.5, label: "光锥呼吸 / 光池涨落" },
  { t: 2.25, label: "光尘落肩熄灭" },
  { t: 3, label: "循环回到起点" },
]);

const DURATION = 3.0;
const DUR_MS = Math.round(DURATION * 1000);
const CONE_TOP_Z = 118; // world height of the cone tip above the ground plane
const HEAD_LIFT = 15; // cone base sits on the head/chest hook
const MOTES = 22;
const RAMP = fitPalette(["#3a2a10", "#7a5a1e", "#c9a03c", "#ffd76a", "#fff0b0", "#ffffff"], 6);
const EAST = Object.freeze({ x: 1, y: 0 });

const normalize = (facing) => {
  const x = Number(facing?.x ?? 1);
  const y = Number(facing?.y ?? 0);
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
};
const rightOf = (facing) => ({ x: -facing.y, y: facing.x });

/** Loop-safe frame time: ms quantised, reduced modulo the cycle (frameAt(t) === frameAt(t + k*duration)). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

// ---- fallbacks ----------------------------------------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 });
function fallbackAnchor(actor, hook, facing = EAST) {
  const f = normalize(facing);
  const base = { x: START.x, y: START.y, z: 0 };
  if (hook === "feet") return { ...base };
  if (hook === "hand") return { x: base.x + f.x * 5.6, y: base.y + f.y * 5.6, z: 16.2 };
  return { x: base.x + f.x * 1.2, y: base.y + f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, facing));

/** The blessing is anchored on the caster: the head hook (cone base), the feet (light pool) and the cone tip. */
export function anchorsAt(resolveAnchor, time, facing = EAST) {
  const head = queryAnchor(resolveAnchor, "caster", "hit", time, facing);
  const feet = queryAnchor(resolveAnchor, "caster", "feet", time, facing);
  const base = { x: head.x, y: head.y, z: head.z + HEAD_LIFT };
  const top = { x: base.x, y: base.y, z: Math.max(base.z + 20, CONE_TOP_Z) };
  return { head, feet, base, top };
}

/** Closed-form mote path: the i-th mote falls from the cone tip to the head over one loop, twinkling. */
export function moteAt(anchors, phase, index, seed = defaultSeed) {
  const off = rand(seed, index, 11);
  const local = (phase + off) % 1;
  const spread = randRange(seed, index, 12, 0.18, 1);
  const drift = Math.sin((local * 1.3 + rand(seed, index, 13)) * TAU) * 2.2;
  const right = { x: 1, y: 0 };
  const z = lerp(anchors.top.z, anchors.base.z, local);
  const curl = rand(seed, index, 14) * TAU + local * 2.4;
  const radius = spread * lerp(7, 11, local);
  const world = {
    x: lerp(anchors.top.x, anchors.base.x, local) + Math.cos(curl) * radius * 0.55 + right.x * drift,
    y: lerp(anchors.top.y, anchors.base.y, local) + Math.sin(curl) * radius * 0.28,
    z: Math.max(anchors.base.z - 2, z),
  };
  const twinkle = Math.sin(Math.PI * local);
  return { index, local, world, alpha: twinkle, landed: local > 0.92 };
}

// ---- drawing ------------------------------------------------------------------------------------

/** Dithered light cone from the high world tip down to the head, with a soft breathing brightness. */
function drawCone(ctx, project, anchors, phase, seed, alpha) {
  const top = projectWorld(project, anchors.top);
  const base = projectWorld(project, anchors.base);
  const rows = Math.max(10, Math.ceil(Math.abs(base.y - top.y)));
  for (let i = 0; i <= rows; i += 1) {
    const u = i / rows;
    const y = lerp(top.y, base.y, u);
    const halfW = lerp(2.4, 11, Math.pow(u, 1.15));
    const breathe = 0.72 + 0.28 * Math.sin(phase * TAU * 2 + 0.6);
    const band = alpha * breathe * (0.16 + 0.2 * u);
    if (band <= 0.02) continue;
    for (let dx = -Math.ceil(halfW); dx <= Math.ceil(halfW); dx += 1) {
      const edge = 1 - Math.abs(dx) / (halfW + 0.5);
      if (edge <= 0.03) continue;
      const a = band * edge;
      if (a < 0.93 && bayer(Math.round(top.x + dx), Math.round(y)) > a) continue;
      style(ctx, u > 0.68 ? RAMP[3] : RAMP[2], Math.min(1, a * 1.6));
      pixel(ctx, top.x + dx, y);
    }
  }
  // the rim rays of the cone
  for (let k = 0; k < 2; k += 1) {
    const side = k ? 1 : -1;
    const x0 = top.x + side * 2;
    const x1 = base.x + side * 11;
    const steps = Math.max(6, Math.ceil(Math.abs(base.y - top.y)));
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      if (rand(seed, i, 21) > 0.82) continue;
      style(ctx, RAMP[4], alpha * 0.35 * (1 - u * 0.4));
      pixel(ctx, lerp(x0, x1, u), lerp(top.y, base.y, u) + 0.5);
    }
  }
  // the bright spot where the cone meets the head
  glowPx(ctx, base.x, base.y, 13, RAMP[3], 0.28 * alpha);
  glowPx(ctx, base.x, base.y, 6, RAMP[5], 0.22 * alpha);
}

/** Sparkles landing on the head/shoulders: a short white pop at the base of the cone. */
function drawLanding(ctx, project, anchors, phase, seed, alpha) {
  for (let i = 0; i < MOTES; i += 1) {
    const mote = moteAt(anchors, phase, i, seed);
    if (!mote.landed) continue;
    const fade = (mote.local - 0.92) / 0.08;
    const p = projectWorld(project, mote.world);
    sparkle(ctx, p.x, p.y, 1 + Math.round(fade * 2), "#ffffff", RAMP[4], (1 - fade) * 0.8 * alpha);
  }
}

/** The warm light pool on the floor under the caster (ground layer, breathing with the loop). */
function drawPool(ctx, project, feet, phase, seed, alpha) {
  const breathe = 0.5 + 0.5 * Math.sin(phase * TAU * 2);
  groundDisc(ctx, project, feet, 13 + 3 * breathe, {
    step: 2,
    alphaAt: (u) => (0.14 + 0.1 * breathe) * (1 - u * 0.8) * alpha,
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 31) > 0.6 ? RAMP[2] : RAMP[1]),
  });
  groundRing(ctx, project, feet, { radius: 11 + 2.5 * breathe, color: RAMP[3], alpha: 0.22 * (0.5 + 0.5 * breathe) * alpha });
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (absolute; the loop reduces it modulo the cycle internally)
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

  // ---- ground layer -----------------------------------------------------------------------------
  items.push({
    id: "blessing-light-pool",
    layer: "ground",
    groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
    capture: "caster.feet@current",
    draw(ctx, project) {
      drawPool(ctx, project, anchors.feet, phase, seed, 1);
    },
  });

  // ---- world layer ------------------------------------------------------------------------------
  items.push({
    id: "blessing-cone",
    layer: "world",
    groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
    actor: "caster",
    relativeOrder: 1,
    capture: "caster.hit@current + caster.feet@current",
    draw(ctx, project) {
      drawCone(ctx, project, anchors, phase, seed, 1);
      drawLanding(ctx, project, anchors, phase, seed, 1);
    },
  });
  items.push({
    id: "blessing-motes",
    layer: "world",
    groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
    actor: "caster",
    relativeOrder: 1,
    capture: "caster.hit@current + caster.feet@current",
    draw(ctx, project) {
      for (let i = 0; i < MOTES; i += 1) {
        const mote = moteAt(anchors, phase, i, seed);
        const p = projectWorld(project, mote.world);
        const a = mote.alpha * 0.85;
        if (a <= 0.02) continue;
        style(ctx, mote.local < 0.4 ? RAMP[4] : RAMP[3], a);
        pixel(ctx, p.x, p.y);
        if (a > 0.55) {
          style(ctx, RAMP[5], (a - 0.55) * 1.4);
          pixel(ctx, p.x + 1, p.y);
          pixel(ctx, p.x, p.y - 1);
        }
      }
    },
  });
  return items;
}

/** Side-view original player (vendored pixelfx holy/blessing, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DURATION, coneTopZ: CONE_TOP_Z, headLift: HEAD_LIFT, motes: MOTES, loop: true }),
  loopTime,
  anchorsAt,
  moteAt,
  phaseAt(t) {
    const { phase } = loopTime(t);
    if (phase < 0.25) return "gather";
    if (phase < 0.6) return "drift";
    if (phase < 0.85) return "land";
    return "breathe";
  },
  motesAt(resolveAnchor, t, facing = EAST, seed = defaultSeed) {
    const { time, phase } = loopTime(t);
    const anchors = anchorsAt(resolveAnchor, time, facing);
    return Array.from({ length: MOTES }, (_, i) => moteAt(anchors, phase, i, seed));
  },
});