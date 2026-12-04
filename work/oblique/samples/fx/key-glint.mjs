// Sample — pixelfx pickups/key-glint, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/pickups/key-glint.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: an ornate silver key hovering and rocking (bow up to
// the left, teeth down to the right); a slanted band of white light runs from the bow down the shaft to the teeth
// (loop phase 0.18 .. 0.5), a flare lights where it rides, and as it leaves the tip it bursts into a star and
// falling sparks; four idle twinkles light up round the key one after another; a cool glow hugs the metal.
//
// Oblique rebuild:
//   * the key is a *fixed world point*: `site = target feet at t=0 + a fixed offset`, so the pickup stays where it
//     was placed and never follows a moving actor. `resolveAnchor` is queried at t=0 only;
//   * the key body hovers at a real world height z above the floor and is a screen-facing sprite billboard drawn at
//     `project({x: site.x, y: site.y, z})` (like the bat), with the upstream rock angle baked into the sprite's own
//     rotation — z bobs one integer cycle per loop;
//   * the floor carries two `layer:"ground"` items anchored on exactly the same (x, y): the contact shadow
//     (shrinks and fades as the key rises) and a cool light pool. A small light glint on the floor rides under the
//     glint band as it slides down the shaft;
//   * the burst sparks are real world points: they launch from the tip's world point, fly with a horizontal world
//     velocity and fall in z under gravity, winking out at the floor — not screen-space dots;
//   * the 2 s loop is the upstream cycle, unchanged. Frame time is quantised to whole milliseconds and reduced
//     modulo the cycle, so `frameAt(t)` === `frameAt(t + k*duration)` bit-identically, and every persistent motion
//     is an integer number of cycles per loop (hover 1, rock 1, floor shimmer 2).

import { TAU, clamp, fitPalette, rand, sanitizeSeed } from "../lib/math.mjs";
import { ellipseFill, glowPx, groundDisc, linePx, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/pickups/key-glint.js";

export const id = "key-glint";
export const name = "银钥匙微光";
export const referenceEffectId = "pixelfx:pickups/key-glint";
export const duration = 2;
export const loop = true;
export const defaultSeed = 7;
export const description =
  "固定世界点的华丽银钥匙悬浮摇摆：白光沿柄滑到齿尖、迸出下坠火星，四个光点轮流眨眼；同点地面影随高度缩小 + 冷光池，2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.36, label: "光从钥匙柄亮起" },
  { t: 0.68, label: "白光沿柄向下滑" },
  { t: 1.0, label: "闪光掠过齿尖" },
  { t: 1.12, label: "尖端迸出星火" },
  { t: 1.4, label: "火星下坠将熄" },
  { t: 1.7, label: "回摆到循环起点" },
]);

// ---- loop clock -----------------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe frame time: quantised to whole milliseconds, reduced modulo the cycle. */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

const wrapPhase = (phase) => ((phase % 1) + 1) % 1;
/** Upstream `ease.inOutSine`: the glint accelerates out of the bow and settles at the tip. */
const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;

// ---- palettes (upstream defaults) -----------------------------------------------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#0e1018", "#222838", "#3c4660", "#5e6d8e", "#8c9cbc", "#bccae2", "#e6eeff", "#ffffff"];
const KEY_RAMP = fitPalette(REF_PALETTE, 8);
const WHITE = "#ffffff";
const SHADOW = "#0b0a12";

// ---- fixed world site -----------------------------------------------------------------------------

/** The key hangs this far (world units) from the target's feet *at t=0* — a fixed world point. */
export const SITE_OFFSET = Object.freeze({ x: -24, y: 14 });

/** World ground point of the pickup. Only queries the anchor at t=0, so a moving actor cannot drag it. */
export function siteOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "target", "feet", 0, { x: 0, y: 0, z: 0 });
  return { x: feet.x + SITE_OFFSET.x, y: feet.y + SITE_OFFSET.y, z: 0 };
}

// ---- key geometry (upstream local frame, scaled into design pixels) --------------------------------

const KEY_Z = 26; // world height of the key's centre above the floor
const BOB = 2.2; // world z bob amplitude (one cycle per loop)
const ROCK_BASE = 0.42; // upstream `a = 0.42 + 0.11*sin(...)`
const ROCK_AMP = 0.11;
const ROCK_PHASE = 0.9;
const SCALE = 1.5; // upstream sprite units -> design pixels
const MID = 8; // upstream u of the sprite's own centre
const TIP = 17.5; // upstream u of the teeth tip
const G0 = 0.18; // glint leaves the bow here (loop phase)
const G1 = 0.5; // glint leaves the tip here (loop phase)
const G_AT = 0.02; // the burst continues a hair past G1, as upstream
const SPARKS = 9;
const TWINKLES = 4;
const TWINKLE_LIFE = 0.4;

/** The key in its own frame: u along the shaft (bow at 0, tip at 17.5), v across it (upstream `part`). */
function part(u, v) {
  const rb = Math.hypot(u, v);
  if (rb <= 4.6 && rb >= 2.1) return 1; // the bow's ring
  if (u >= 4.3 && u <= 6 && Math.abs(v) <= 1.9) return 2; // the collar
  if (u >= 6 && u <= TIP && Math.abs(v) <= 1) return 3; // the shaft
  if (u >= 12.6 && u <= TIP - 0.3 && v > 1 && v <= 4.6 && !(u > 14.3 && u < 15.4 && v > 2.7)) return 4; // the bit
  return 0;
}

/** Complete pure state of the key at a loop phase — the single source of truth for draw and tests. */
export function poseAt(phase) {
  const p = wrapPhase(phase);
  const z = KEY_Z + BOB * Math.sin(p * TAU);
  const rock = ROCK_BASE + ROCK_AMP * Math.sin(p * TAU + ROCK_PHASE);
  const q = (p - G0) / (G1 - G0);
  const glintU = q > 0 && q < 1 ? -5 + (TIP + 7) * easeInOutSine(q) : -100;
  const burstAge = (p - G1 + G_AT) * DUR;
  const hNorm = clamp((z - (KEY_Z - BOB)) / (2 * BOB));
  const rx = 5.4 - 1.5 * hNorm;
  return {
    phase: p,
    z,
    rock,
    q,
    glintU,
    burstAge,
    glintActive: q > 0 && q < 1,
    burstActive: burstAge > 0 && burstAge < 0.3,
    shadow: { rx, ry: rx * 0.42, alpha: 0.56 - 0.16 * hNorm, hNorm },
  };
}

/** Design-pixel offset of the key-local point (u, v) from the sprite centre (upstream `toWorld` * SCALE). */
export function localOffset(pose, u, v) {
  const ca = Math.cos(pose.rock);
  const sa = Math.sin(pose.rock);
  const lx = (u - MID) * SCALE;
  const ly = v * SCALE;
  return { x: lx * ca - ly * sa, y: lx * sa + ly * ca };
}

/** Projected sprite centre of the key at this phase (integer design pixel, same rounding as the raster). */
export function centreOf(site, pose, project) {
  const p = project({ x: site.x, y: site.y, z: pose.z });
  return { x: Math.round(p.x), y: Math.round(p.y) };
}

// ---- burst sparks (real world points, falling in z) -----------------------------------------------

/**
 * Pure model of the nine sparks thrown off the tip. `sparksAt(clock, seed)` returns, for every spark, its age,
 * life, and (given a projection) its world position and screen position. They are launched at the tip's world
 * point, fly with a constant horizontal world velocity and fall under gravity in z until they hit the floor.
 */
export function sparksAt(clock, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const phase = wrapPhase(clock / DUR);
  const pose = poseAt(phase);
  const list = [];
  for (let i = 0; i < SPARKS; i += 1) {
    const life = 0.32 + rand(S, i, 4) * 0.3;
    const age = pose.burstAge - rand(S, i, 5) * 0.05;
    const an = pose.rock + (rand(S, i, 2) - 0.5) * 2.2;
    const sp = 25 + rand(S, i, 1) * 45;
    list.push({
      i,
      life,
      age,
      active: age >= 0 && age < life,
      vx: Math.cos(an) * sp, // design px / s (world x)
      vyScreen: Math.sin(an) * sp - 25, // design px / s downwards (screen)
    });
  }
  return list;
}

/** World position of one spark at its current age (plus the floor height check). */
export function sparkWorld(site, pose, spark, project) {
  const yPx = project({ x: site.x, y: site.y + 1, z: 0 }).y - project({ x: site.x, y: site.y, z: 0 }).y;
  const zPx = project({ x: site.x, y: site.y, z: 0 }).y - project({ x: site.x, y: site.y, z: 1 }).y;
  const tip = localOffset(pose, TIP, 0);
  const x0 = site.x + tip.x;
  const y0 = site.y + tip.y / yPx;
  const z0 = pose.z;
  const gz = 380 / zPx; // upstream gravity is 380 px/s² downwards on the screen
  const age = spark.age;
  return {
    x: x0 + spark.vx * age,
    y: y0 + (spark.vyScreen / yPx) * age,
    z: z0 - 0.5 * gz * age * age,
  };
}

/** Screen position of the tip and of the glint band, for the acceptance suite. */
export function keyScreenAt(site, phase, project) {
  const pose = poseAt(phase);
  const centre = centreOf(site, pose, project);
  const tip = localOffset(pose, TIP, 0);
  const glint = pose.glintActive ? localOffset(pose, clamp(pose.glintU, 0, TIP), 0) : null;
  return {
    centre,
    tip: { x: centre.x + tip.x, y: centre.y + tip.y },
    glint: glint ? { x: centre.x + glint.x, y: centre.y + glint.y } : null,
    rock: pose.rock,
    z: pose.z,
    shadow: pose.shadow,
    burstAge: pose.burstAge,
  };
}

// ---- drawing --------------------------------------------------------------------------------------

/** The key sprite: a rotated mask in the key's own frame, shaded from the top left, with a 1 px dark outline. */
function drawKeySprite(ctx, pose, cx, cy) {
  const ca = Math.cos(pose.rock);
  const sa = Math.sin(pose.rock);
  const half = Math.ceil((TIP + 8) * SCALE) + 2;
  const w = half * 2 + 1;
  const mask = new Uint8Array(w * w);
  const colors = new Array(w * w);
  for (let j = 0; j < w; j += 1) {
    const dy = j - half;
    for (let i = 0; i < w; i += 1) {
      const dx = i - half;
      const u = (dx * ca + dy * sa) / SCALE + MID;
      const v = (-dx * sa + dy * ca) / SCALE;
      const k = part(u, v);
      if (!k) continue;
      // light from the top left of the screen: which way does this bit of metal face?
      let ny;
      if (k === 1) {
        const rb = Math.hypot(u, v);
        const out = rb > 3.4 ? 1 : -1;
        const wx = (u / rb) * out;
        const wy = (v / rb) * out;
        ny = -((wx * ca - wy * sa) * -0.6 + (wx * sa + wy * ca) * -0.8);
      } else {
        ny = v < -0.35 ? 0.8 : v > 0.35 && k !== 4 ? -0.6 : k === 4 ? (v > 3.6 ? -0.5 : 0.1) : 0.2;
      }
      let c = ny > 0.55 ? 6 : ny > 0.15 ? 4 : ny > -0.3 ? 3 : 2;
      if (k === 2) c = Math.min(7, c + 1);
      // the glint: a slanted band of white running down the key
      const g = Math.abs(u + v * 0.45 - pose.glintU);
      const idx = j * w + i;
      if (g < 0.8) {
        mask[idx] = 2;
        colors[idx] = WHITE;
        continue;
      }
      if (g < 2) c = Math.min(7, c + 2);
      mask[idx] = 1;
      colors[idx] = KEY_RAMP[c];
    }
  }
  // 1 px dark outline around everything drawn. Test only the *filled* values (1/2) here: the outline itself is
  // written as 3 into the same mask, and treating it as a filled neighbour would make the rim grow over the whole
  // sprite box (a solid dark rectangle behind the key).
  for (let j = 0; j < w; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const idx = j * w + i;
      if (mask[idx]) continue;
      const near =
        (i > 0 && mask[idx - 1] > 0 && mask[idx - 1] < 3) ||
        (i < w - 1 && mask[idx + 1] > 0 && mask[idx + 1] < 3) ||
        (j > 0 && mask[idx - w] > 0 && mask[idx - w] < 3) ||
        (j < w - 1 && mask[idx + w] > 0 && mask[idx + w] < 3);
      if (near) {
        mask[idx] = 3;
        colors[idx] = KEY_RAMP[0];
      }
    }
  }
  for (let j = 0; j < w; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const idx = j * w + i;
      if (mask[idx]) px(ctx, cx + (i - half), cy + (j - half), colors[idx]);
    }
  }
}

/** The key body item: glows, the metal sprite, the tip burst and the idle twinkles. */
function drawKeyBody(ctx, project, site, pose, seed, clock) {
  const centre = centreOf(site, pose, project);
  const { x: cx, y: cy } = centre;
  // cool light round it and all along it
  glowPx(ctx, cx, cy, 16, KEY_RAMP[4], 0.2);
  for (const u of [4, 8, 12, 16]) {
    const off = localOffset(pose, u, 0);
    glowPx(ctx, cx + off.x, cy + off.y, 7, KEY_RAMP[5], 0.1);
  }
  drawKeySprite(ctx, pose, cx, cy);
  // light rides with the glint
  if (pose.glintU > -6) {
    const u = clamp(pose.glintU, 0, TIP);
    const off = localOffset(pose, u, 0);
    glowPx(ctx, cx + off.x, cy + off.y, 10, KEY_RAMP[6], 0.45 * Math.sin(pose.q * Math.PI));
  }
  // as the glint leaves the tip: a star there, shrinking over its short life
  if (pose.burstActive) {
    const off = localOffset(pose, TIP, 0);
    const k = 1 - pose.burstAge / 0.3;
    sparkle(ctx, cx + off.x, cy + off.y, Math.max(1, Math.round(4.5 * k)), WHITE, KEY_RAMP[6], 0.7 * k);
    glowPx(ctx, cx + off.x, cy + off.y, 8, KEY_RAMP[6], 0.4 * k);
  }
  // a few idle twinkles round it, one after another (4 per loop)
  for (let i = 0; i < TWINKLES; i += 1) {
    const birth = ((i + 0.6) / TWINKLES) * DUR;
    const age = ((clock - birth) % DUR + DUR) % DUR;
    if (age >= TWINKLE_LIFE) continue;
    const an = rand(seed, i, 8) * TAU;
    const d = 9 + rand(seed, i, 9) * 6;
    const k = Math.sin((age / TWINKLE_LIFE) * Math.PI);
    sparkle(ctx, cx + Math.cos(an) * d, cy + Math.sin(an) * d * 0.8 - age * 6, Math.max(1, Math.round(2.4 * k)), i % 2 ? KEY_RAMP[6] : WHITE, KEY_RAMP[5], 0.35 * k);
  }
}

/** Burst sparks: real world points with a streak along their motion and their own light. */
function drawSparks(ctx, project, site, pose, seed) {
  for (const spark of sparksAt(pose.phase * DUR, seed)) {
    if (!spark.active) continue;
    const world = sparkWorld(site, pose, spark, project);
    if (world.z <= 0) continue; // it has reached the floor
    const head = project(world);
    const k = 1 - spark.age / spark.life;
    if (spark.age > 0.02) {
      const back = sparkWorld(site, pose, { ...spark, age: spark.age - 0.02 }, project);
      if (back.z > 0) {
        const tail = project(back);
        const len = Math.hypot(head.x - tail.x, head.y - tail.y) || 1;
        const L = Math.min(4, 1 + len * 1.6);
        linePx(ctx, head.x - ((head.x - tail.x) / len) * L, head.y - ((head.y - tail.y) / len) * L, head.x, head.y, KEY_RAMP[5], clamp(k * 1.6));
        px(ctx, head.x, head.y, WHITE, clamp(k * 1.6));
      }
    }
    px(ctx, head.x, head.y, k > 0.6 ? WHITE : KEY_RAMP[5], clamp(k * 1.6));
    glowPx(ctx, head.x, head.y, 3, KEY_RAMP[5], 0.4 * k);
  }
}

function drawShadow(ctx, project, site, pose) {
  const p = project({ x: site.x, y: site.y, z: 0 });
  ellipseFill(ctx, p.x, p.y, pose.shadow.rx, pose.shadow.ry, SHADOW, pose.shadow.alpha);
  ellipseFill(ctx, p.x, p.y, pose.shadow.rx * 0.55, pose.shadow.ry * 0.55, "#05040a", pose.shadow.alpha * 0.7);
}

/** Floor light breathes twice per loop (integer cycles, so it is seamless). */
export function poolBreatheAt(phase) {
  return 0.85 + 0.15 * Math.sin(wrapPhase(phase) * TAU * 2);
}

function drawPool(ctx, project, site, pose) {
  // cool light thrown on the floor, brightening twice a loop
  const breathe = poolBreatheAt(pose.phase);
  groundDisc(ctx, project, site, 16, {
    step: 2,
    alphaAt: (u) => 0.4 * (1 - u) * (1 - u) * breathe,
    colorAt: () => KEY_RAMP[4],
  });
  groundDisc(ctx, project, site, 7, {
    step: 1,
    alphaAt: (u) => 0.62 * (1 - u) * breathe,
    colorAt: () => KEY_RAMP[6],
  });
  // a small glint of floor light rides under the glint band
  if (pose.glintActive) {
    const u = clamp(pose.glintU, 0, TIP);
    const off = localOffset(pose, u, 0);
    const yPx = project({ x: site.x, y: site.y + 1, z: 0 }).y - project({ x: site.x, y: site.y, z: 0 }).y;
    const spot = project({ x: site.x + off.x, y: site.y + off.y / yPx, z: 0 });
    glowPx(ctx, spot.x, spot.y, 5, KEY_RAMP[6], 0.3 * Math.sin(pose.q * Math.PI));
  }
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 */
export function frameAt(t, options = {}) {
  const { time, phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = siteOf(options.resolveAnchor);
  const pose = poseAt(phase);
  const groundPoint = { x: site.x, y: site.y };
  return [
    {
      id: "key-glint-shadow",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawShadow(ctx, project, site, pose);
      },
    },
    {
      id: "key-glint-pool",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawPool(ctx, project, site, pose);
      },
    },
    {
      id: "key-glint-key",
      layer: "world",
      groundPoint,
      height: pose.z,
      draw(ctx, project) {
        drawKeyBody(ctx, project, site, pose, seed, time);
      },
    },
    {
      id: "key-glint-sparks",
      layer: "world",
      groundPoint,
      height: pose.z,
      draw(ctx, project) {
        drawSparks(ctx, project, site, pose, seed);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx key-glint, MIT) for the horizontal reference canvas. */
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

/** Test/telemetry hooks (non-interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    keyZ: KEY_Z,
    bob: BOB,
    rockBase: ROCK_BASE,
    rockAmp: ROCK_AMP,
    scale: SCALE,
    tip: TIP,
    glintStart: G0,
    glintEnd: G1,
    sparks: SPARKS,
    twinkles: TWINKLES,
    twinkleLife: TWINKLE_LIFE,
    siteOffset: SITE_OFFSET,
  }),
  loopTime,
  siteOf,
  poseAt,
  poolBreatheAt,
  localOffset,
  centreOf,
  sparksAt,
  sparkWorld,
  keyScreenAt,
});