// Sample — Pixelfx holy/heal, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/holy/heal.js` at 5294518c (MIT; vendored copy in ../vendor/pixelfx/).
// Original beats kept: petals of light bloom under the feet (0-0.3 s), a hoop of light rises up the body
// restoring its colour and leaving sparkles (0.16-0.74 s), then motes spiral up and pop into tiny hearts
// (0.5-1.7 s); the whole heal is 1.9 s.
//
// Oblique rebuild:
//   * the caster's feet and head/chest hooks are captured once at t=0 and frozen: the petal bloom, the rising
//     hoop and the spiral motes are all authored around those fixed world points, so jumping to any time rebuilds
//     the identical frame even if the caster moves afterwards;
//   * the hoop is a *horizontal world ring* rising along world z (the oblique projection turns it into the
//     readable ellipse), the petals lie on the ground plane, the motes spiral in world x/y/z, and the tiny hearts
//     are drawn as upright screen-space glyphs at the projected world point (readable at any camera angle);
//   * the floor keeps a light pool and the bloom petals until the effect clears at 1.9 s, and the last motes
//     survive until duration - ε so the one-shot never ends on an empty frame.

import { TAU, clamp, ease, fitPalette, lerp, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, glowPx, groundDisc, groundRing, pixel, projectWorld, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/holy/heal.js";

export const id = "heal";
export const name = "治疗术";
export const referenceEffectId = "pixelfx:holy/heal";
export const duration = 1.9; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 4;
export const description =
  "治疗术：脚下光瓣绽放 → 光环沿身体上升恢复色彩 + 光点螺旋上升 → 爆成小心形；地面光池与花瓣收尾，1.9s 一次性。";

export const keyframes = Object.freeze([
  { t: 0, label: "光瓣绽放" },
  { t: 0.16, label: "光环起升" },
  { t: 0.5, label: "上升至胸口 / 光点起旋" },
  { t: 0.74, label: "光环到顶" },
  { t: 1.1, label: "光点螺旋上升" },
  { t: 1.5, label: "光点爆成心形" },
  { t: 1.86, label: "光屑收尾" },
]);

const DURATION = 1.9;
const PETAL_T0 = 0;
const PETAL_T1 = 0.3;
const HOOP_T0 = 0.16;
const HOOP_T1 = 0.74;
const MOTE_T0 = 0.5;
const MOTE_T1 = 1.7;
const PETALS = 8;
const MOTES = 16;
const RAMP = fitPalette(["#2a1a40", "#5a3a7a", "#a070c0", "#e0b8ff", "#ffd76a", "#fff0b0"], 6);
const PETAL_RAMP = fitPalette(["#5a3a10", "#a0701e", "#e0b838", "#ffe27a", "#fff3c4"], 5);
const EAST = Object.freeze({ x: 1, y: 0 });
const HEART = Object.freeze([".#.#.", "#####", ".###.", "..#.."]);

const normalize = (facing) => {
  const x = Number(facing?.x ?? 1);
  const y = Number(facing?.y ?? 0);
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
};

// ---- fallbacks ----------------------------------------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 });
function fallbackAnchor(actor, hook, facing = EAST) {
  const f = normalize(facing);
  if (hook === "feet") return { ...START, z: 0 };
  if (hook === "hand") return { x: START.x + f.x * 5.6, y: START.y + f.y * 5.6, z: 16.2 };
  return { x: START.x + f.x * 1.2, y: START.y + f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, facing));

/** Everything the heal commits to at t=0 (fixed capture; later caster motion cannot move it). */
export function castAnchors(resolveAnchor, facing = EAST) {
  const feet = queryAnchor(resolveAnchor, "caster", "feet", 0, facing);
  const head = queryAnchor(resolveAnchor, "caster", "hit", 0, facing);
  return Object.freeze({
    feet: Object.freeze(feet),
    head: Object.freeze(head),
    top: Object.freeze({ x: head.x, y: head.y, z: Math.max(head.z + 26, 38) }),
  });
}

/** Lifecycle stage id (acceptance suite). */
export function phaseAt(t) {
  if (t < 0) return "idle";
  if (t < HOOP_T0) return "bloom";
  if (t < HOOP_T1) return "hoop";
  if (t < 1.1) return "spiral";
  if (t < MOTE_T1) return "hearts";
  if (t < DURATION) return "settle";
  return "done";
}

/** Rising hoop state: world z, radius and brightness over the 0.16-0.74 s window. */
export function hoopAt(t) {
  const raw = (t - HOOP_T0) / (HOOP_T1 - HOOP_T0);
  if (t < HOOP_T0 || raw > 1) return { active: false, u: clamp(raw), z: 0, radius: 0, alpha: 0 };
  const u = clamp(raw);
  const rise = ease.outCubic(u);
  return { active: true, u, z: lerp(2, 37, rise), radius: lerp(16.5, 9.5, rise), alpha: 1 - smooth(0.75, 1, u) * 0.75 };
}

/** A bloom petal on the ground plane: world point at radius r, angle theta, tip lifted a little. */
export function petalAt(anchors, t, index, seed = defaultSeed) {
  const bloom = smooth(PETAL_T0, PETAL_T1, t);
  const fade = 1 - smooth(0.9, 1.35, t);
  const theta = (index / PETALS) * TAU + 0.2;
  const r = lerp(2, randRange(seed, index, 51, 7, 11), bloom);
  const lift = Math.sin(Math.min(1, bloom) * Math.PI * 0.5) * 1.6;
  return {
    index,
    theta,
    bloom,
    fade,
    base: { x: anchors.feet.x + Math.cos(theta) * r, y: anchors.feet.y + Math.sin(theta) * r * 0.8, z: 0 },
    tip: { x: anchors.feet.x + Math.cos(theta) * (r + 2.6), y: anchors.feet.y + Math.sin(theta) * (r + 2.6) * 0.8, z: lift },
  };
}

/** A spiral mote rising up the body; from 1.3 s on, it pops into a tiny heart and drifts up. */
export function moteAt(anchors, t, index, seed = defaultSeed) {
  const t0 = MOTE_T0 + rand(seed, index, 61) * (MOTE_T1 - MOTE_T0 - 0.55);
  const life = randRange(seed, index, 62, 0.55, 0.85);
  const age = t - t0;
  if (age <= 0 || age > life) return { index, active: false, age, u: 0, world: null, heart: false, alpha: 0 };
  const u = age / life;
  const lift = ease.outCubic(u);
  const theta = rand(seed, index, 63) * TAU + u * 2.6;
  const radius = lerp(11, 3, lift);
  const world = {
    x: anchors.head.x + Math.cos(theta) * radius,
    y: anchors.head.y + Math.sin(theta) * radius * 0.7,
    z: lerp(anchors.feet.z + 4, anchors.top.z + 6, lift),
  };
  const heart = u > 0.72;
  // once it pops, the heart floats up and fades
  if (heart) world.z += (u - 0.72) * 26;
  return { index, active: true, age, u, world, heart, alpha: heart ? 1 - clamp((u - 0.72) / 0.28) : 1 - smooth(0.9, 1, u) * 0.6 };
}

// ---- drawing ------------------------------------------------------------------------------------

/** Upright 5x5 heart glyph at a design point. */
function drawHeart(ctx, x, y, color, alpha) {
  for (let row = 0; row < HEART.length; row += 1) {
    for (let col = 0; col < HEART[row].length; col += 1) {
      if (HEART[row][col] !== "#") continue;
      style(ctx, color, alpha);
      ctx.fillRect(Math.round(x) + col - 2, Math.round(y) + row - 2, 1, 1);
    }
  }
}

function drawPetals(ctx, project, anchors, t, seed) {
  for (let i = 0; i < PETALS; i += 1) {
    const petal = petalAt(anchors, t, i, seed);
    if (petal.fade <= 0.02 || petal.bloom <= 0.02) continue;
    const base = projectWorld(project, petal.base);
    const tip = projectWorld(project, petal.tip);
    const steps = Math.max(3, Math.round(Math.hypot(tip.x - base.x, tip.y - base.y)));
    for (let k = 0; k <= steps; k += 1) {
      const u = k / steps;
      style(ctx, u < 0.4 ? PETAL_RAMP[4] : u < 0.75 ? PETAL_RAMP[3] : PETAL_RAMP[2], petal.fade * petal.bloom * (1 - u * 0.35));
      pixel(ctx, lerp(base.x, tip.x, u), lerp(base.y, tip.y, u));
      if (u > 0.3) {
        style(ctx, PETAL_RAMP[1], petal.fade * petal.bloom * 0.4);
        pixel(ctx, lerp(base.x, tip.x, u) + (u > 0.6 ? 1 : -1), lerp(base.y, tip.y, u));
      }
    }
    sparkle(ctx, tip.x, tip.y, 1, PETAL_RAMP[4], PETAL_RAMP[3], petal.bloom * petal.fade * 0.6);
  }
}

function drawHoop(ctx, project, anchors, t) {
  const hoop = hoopAt(t);
  if (!hoop.active) return;
  const center = { x: anchors.feet.x, y: anchors.feet.y };
  const steps = Math.max(40, Math.ceil(hoop.radius * 8));
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * TAU;
    const world = {
      x: center.x + Math.cos(theta) * hoop.radius,
      y: center.y + Math.sin(theta) * hoop.radius * 0.62,
      z: hoop.z,
    };
    const p = projectWorld(project, world);
    const far = Math.sin(theta) < 0;
    style(ctx, far ? RAMP[3] : RAMP[4], hoop.alpha * (far ? 0.6 : 0.95));
    pixel(ctx, p.x, p.y);
    if (!far) {
      style(ctx, RAMP[5], hoop.alpha * 0.6);
      pixel(ctx, p.x, p.y - 1);
    }
  }
  // the hoop's light washes the body as it passes
  const mid = projectWorld(project, { x: center.x, y: center.y, z: hoop.z });
  glowPx(ctx, mid.x, mid.y, hoop.radius * 0.9, RAMP[3], 0.14 * hoop.alpha);
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalize(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const anchors = castAnchors(resolveAnchor, facing);
  const items = [];

  // ---- ground layer: petal bloom + light pool -----------------------------------------------
  items.push({
    id: "heal-floor",
    layer: "ground",
    groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
    capture: "caster.feet@0",
    draw(ctx, project) {
      const bloom = smooth(PETAL_T0, PETAL_T1, time);
      const fade = 1 - smooth(1.1, 1.7, time);
      if (bloom <= 0.02 || fade <= 0.02) return;
      groundDisc(ctx, project, anchors.feet, 6 + 14 * bloom, {
        step: 2,
        alphaAt: (u) => (0.16 + 0.14 * (1 - u)) * fade,
        colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 71) > 0.6 ? PETAL_RAMP[2] : PETAL_RAMP[1]),
      });
      groundRing(ctx, project, anchors.feet, { radius: 9 + 9 * bloom, color: PETAL_RAMP[3], alpha: 0.32 * fade });
    },
  });
  items.push({
    id: "heal-petals",
    layer: "world",
    groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
    capture: "caster.feet@0",
    draw(ctx, project) {
      drawPetals(ctx, project, anchors, time, seed);
    },
  });

  // ---- world layer: rising hoop, sparkles, spaced motes, hearts ------------------------------
  // a few light grits drift down around the body after the hoop, keeping the one-shot painted at duration - ε
  if (time >= 1.35) {
    items.push({
      id: "heal-settle",
      layer: "world",
      groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
      capture: "caster.feet@0 + caster.hit@0",
      draw(ctx, project) {
        for (let i = 0; i < 6; i += 1) {
          const t0 = 1.35 + rand(seed, i, 91) * 0.28;
          const life = randRange(seed, i, 92, 0.2, 0.35);
          const age = time - t0;
          if (age <= 0 || age > life) continue;
          const u = age / life;
          const a = rand(seed, i, 93) * TAU;
          const world = {
            x: anchors.head.x + Math.cos(a) * (3 + rand(seed, i, 94) * 5),
            y: anchors.head.y + Math.sin(a) * (2 + rand(seed, i, 95) * 3),
            z: lerp(anchors.top.z - 6, anchors.feet.z + 4, u),
          };
          const p = projectWorld(project, world);
          style(ctx, i % 2 ? RAMP[3] : PETAL_RAMP[3], (1 - u) * 0.7);
          pixel(ctx, p.x, p.y);
        }
      },
    });
  }
  items.push({
    id: "heal-hoop",
    layer: "world",
    groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
    capture: "caster.feet@0 + caster.hit@0",
    draw(ctx, project) {
      drawHoop(ctx, project, anchors, time);
    },
  });
  items.push({
    id: "heal-motes",
    layer: "world",
    groundPoint: { x: anchors.feet.x, y: anchors.feet.y },
    capture: "caster.feet@0 + caster.hit@0",
    draw(ctx, project) {
      for (let i = 0; i < MOTES; i += 1) {
        const mote = moteAt(anchors, time, i, seed);
        if (!mote.active || mote.alpha <= 0.02) continue;
        const p = projectWorld(project, mote.world);
        if (mote.heart) {
          drawHeart(ctx, p.x, p.y, i % 2 ? "#ffd2dd" : "#ff86a6", mote.alpha * 0.95);
          glowPx(ctx, p.x, p.y, 4, PETAL_RAMP[3], 0.2 * mote.alpha);
        } else {
          sparkle(ctx, p.x, p.y, 1, "#ffffff", PETAL_RAMP[3], mote.alpha * 0.9);
        }
      }
      // body sparkles while the hoop is passing
      if (time > HOOP_T0 && time < HOOP_T1 + 0.2) {
        const k = 1 - smooth(HOOP_T0, HOOP_T1 + 0.2, time);
        for (let i = 0; i < 7; i += 1) {
          const a = rand(seed, i, 81) * TAU + time * 2;
          const h = projectWorld(project, { x: anchors.head.x + Math.cos(a) * 7, y: anchors.head.y + Math.sin(a) * 4, z: lerp(anchors.feet.z + 6, anchors.top.z, hoopAt(time).u) });
          sparkle(ctx, h.x, h.y, 1, "#ffffff", PETAL_RAMP[4], 0.55 * k);
        }
      }
    },
  });
  return items;
}

/** Side-view original player (vendored pixelfx holy/heal, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    petalT0: PETAL_T0,
    petalT1: PETAL_T1,
    hoopT0: HOOP_T0,
    hoopT1: HOOP_T1,
    moteT0: MOTE_T0,
    moteT1: MOTE_T1,
    petals: PETALS,
    motes: MOTES,
  }),
  castAnchors,
  hoopAt,
  petalAt,
  moteAt,
  phaseAt,
  anchorsAt: castAnchors,
});