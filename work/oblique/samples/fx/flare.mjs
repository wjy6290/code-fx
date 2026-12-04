// Sample — Pixelfx projectiles/flare, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/flare.js` at 5294518c (vendored copy under ../vendor/pixelfx/; MIT,
// upstream adapts Sprite Fusion's spark/star recipes). Beats kept: the flare streaks up off the ground trailing
// sparks and smoke for 0.85 s, bursts into a pulsing red star, hangs under its own red-lit smoke while dripping
// sparks, and then gutters out.
//
// Oblique rebuild (FA class — one-shot emitter with a hanging burning star):
//   * the flare leaves the caster's hand: `launch = resolveAnchor("caster","hand",0)` is captured once, and the whole
//     rise is a closed-form function of time from that frozen hand — the rising z is strictly monotonic and the
//     hand wobble is authored in world space around the right-of-facing vector, so the 8 facings rotate the sway,
//     the exhaust plume and the star's hang direction;
//   * at exactly 0.85 s (upstream RISE) the projectile item is replaced by the star item (plus a burst flash): a
//     pulsing red star that hangs, sways slowly and sinks, dripping gravity sparks;
//   * the smoke shed on the way up hangs in the air at the world point it was shed at, and the smoke boiling off the
//     star is *lit red* from below (colour mixed by exp(-distance/26), as upstream); dropping sparks follow a
//     closed-form gravity arc (z rises then falls, never below the floor) and cool to embers;
//   * upstream is 5.0 s (0.85 rise + 3.1 burn + 1.05 tail); the burn is compressed so the two readable beats (rise
//     and burst at 0.85 s) are preserved, total 3.2 s — documented in `description` and `debug.timeline`.

import {
  TAU,
  clamp,
  ease,
  fitPalette,
  lerp,
  mixHex,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  seg,
  smooth,
} from "../lib/math.mjs";
import {
  disc,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  px,
  rect,
  sparkle,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/projectiles/flare.js";

export const id = "flare";
export const name = "信号弹";
export const referenceEffectId = "pixelfx:projectiles/flare";
export const duration = 3.2;
export const loop = false;
export const defaultSeed = 2;
export const description =
  "信号弹从施法者手部升起（世界 z 严格单调上升 0~0.85s，拖火花与烟）→ 0.85s 爆开成红色脉冲星 → 悬挂燃烧：滴落火星受重力下落、红光照亮烟柱、地面红光、冷却熄灭。压缩尾段（上游 5.0s → 3.2s，保留上升与爆开两拍）。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "手部点火 / 离手" },
  { t: 0.5, label: "上升拖烟" },
  { t: 0.85, label: "爆开成红色脉冲星" },
  { t: 1.5, label: "悬挂燃烧 / 滴落火星" },
  { t: 2.6, label: "红光照烟 / 冷却" },
  { t: 3.12, label: "闪烁熄灭（结束清空）" },
]);

// ---- timeline / fixed capture -------------------------------------------------------------------
const DURATION = duration;
const UPSTREAM_DURATION = 5.0; // documented upstream length (compressed tail, rise/burst beats unchanged)
const RISE = 0.85; // upstream RISE, unchanged
const BURST_T = RISE;
const STAR_BURN = 2.0; // compressed from the upstream 3.1 s burn window
const BURN_END = RISE + STAR_BURN; // 2.85 s — the star stops dripping, starts guttering
const GUTTER_END = DURATION; // 3.2 s
const RISE_HEIGHT = 104; // world z the flare climbs above the hand
const SINK_RATE = 9; // world z the star sinks per second (upstream u*9 px)
const SWAY = 3; // world units of the star's hang sway
const EXHAUST_STEP = 0.02;
const EXHAUST_LIFE = 1.15;
const DRIP_STEP = 0.05;
const DRIP_GRAVITY = 200;
const RISE_SMOKE_LIFE = 1.9;
const STAR_SMOKE_LIFE = 2.3;
const STAR_SMOKE_STEP = 0.11;

// ---- palette: the upstream default ramps --------------------------------------------------------
const REF_RED = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#2a0610", "#5c0d1c", "#9a1428", "#d8243a", "#ff4d5e", "#ff8a94", "#ffd0d4", "#ffffff"];
const REF_SMOKE = Array.isArray(original.meta.options?.smoke)
  ? original.meta.options.smoke
  : ["#1e1a26", "#2e2938", "#433d4d", "#5b5466", "#77707f", "#958e9c", "#b3acb9"];
const RED = fitPalette(REF_RED, 8);
const SMOKE = fitPalette(REF_SMOKE, 7);
const WHITE = "#ffffff";
const SMOKE_RED = Object.freeze([
  mixHex(SMOKE[1], RED[2], 0.3),
  mixHex(SMOKE[2], RED[3], 0.38),
  mixHex(SMOKE[3], RED[3], 0.3),
  mixHex(SMOKE[4], RED[4], 0.28),
  mixHex(SMOKE[5], RED[4], 0.2),
]);

export const palettes = Object.freeze({ red: RED, smoke: SMOKE, smokeRed: SMOKE_RED });

// ---- anchors (the hand is captured once, at t=0) ------------------------------------------------
const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 10 });
const fallbackFeet = (facing) => ({ x: 0, y: 0, z: 0 });

/**
 * Capture the flare's starting hand once (`caster.hand@0`) plus the burst point directly above it. The burst point is
 * pure geometry on top of the captured hand, so scrubbing or a moving caster cannot move the already-lit flare.
 */
export function captureAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  const launch = anchorOf(resolveAnchor, "caster", "hand", 0, fallbackHand(facing));
  const casterFeet = anchorOf(resolveAnchor, "caster", "feet", 0, fallbackFeet(facing));
  return {
    launch,
    casterFeet,
    burst: { x: launch.x, y: launch.y, z: launch.z + RISE_HEIGHT },
  };
}

/** World position of the rising flare at time t (valid for t in [0, RISE]). */
export function rocketAt(anchors, t, facing = { x: 1, y: 0 }) {
  const p = seg(t, 0, RISE);
  const right = rightOf(facing);
  const sway = Math.sin(t * 3) * 2 * p; // upstream `rise()` x wobble
  return {
    p,
    world: {
      x: anchors.launch.x + right.x * sway,
      y: anchors.launch.y + right.y * sway,
      z: anchors.launch.z + RISE_HEIGHT * ease.outCubic(p),
    },
  };
}

/** World position of the hanging burning star at time t (valid for t >= RISE): sways then sinks slowly. */
export function starAt(anchors, t, facing = { x: 1, y: 0 }) {
  const u = Math.max(0, t - RISE);
  const right = rightOf(facing);
  const sway = Math.sin(u * 1.6) * SWAY; // upstream star() x sway, in world units along the hang axis
  return {
    u,
    world: {
      x: anchors.burst.x + right.x * sway,
      y: anchors.burst.y + right.y * sway,
      z: anchors.burst.z - SINK_RATE * u + Math.sin(u * 2.3) * 1.5,
    },
  };
}

/** Pulse / gutting envelope of the star: `fl` flicker, `die` 1 -> 0 as it burns out. */
export function starPulse(t) {
  const u = Math.max(0, t - RISE);
  const k = clamp(u / STAR_BURN);
  const die = 1 - smooth(0.78, 1, k);
  const fl = 0.8 + 0.2 * rand(Math.floor(t * 30), 3) + 0.08 * Math.sin(u * 19);
  const burst = u < 0.25 ? 1 - u / 0.25 : 0;
  return { u, k, die, fl, burst, power: die };
}

// ---- rising exhaust: sparks + smoke shed at fixed times (never re-positioned) --------------------
const EXHAUST_COUNT = Math.floor(RISE / EXHAUST_STEP) + 2;

export function exhaustAt(t, anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  const right = rightOf(facing);
  const out = [];
  for (let i = 0; i < EXHAUST_COUNT; i += 1) {
    const te = i * EXHAUST_STEP;
    if (te > Math.min(t, RISE) + 1e-9) break;
    const at = rocketAt(anchors, te, facing);
    const age = t - te;
    out.push({
      i,
      te,
      age,
      world: {
        x: at.world.x + right.x * randRange(S, i, 21, -1.6, 1.6),
        y: at.world.y + right.y * randRange(S, i, 21, -1.6, 1.6),
        z: at.world.z - 1.2,
      },
      rise: randRange(S, i, 22, 0.6, 2.6),
      spread: randRange(S, i, 23, 1, 5),
      life: randRange(S, i, 24, RISE_SMOKE_LIFE * 0.6, RISE_SMOKE_LIFE),
      spark: rand(S, i, 25) > 0.42,
      sparkLife: randRange(S, i, 26, 0.14, 0.36),
    });
  }
  return out;
}

// ---- smoke shed off the star while it burns -----------------------------------------------------
const STAR_SMOKE_COUNT = Math.floor(STAR_BURN / STAR_SMOKE_STEP) + 1;

/** Fixed description of the star's smoke: birth time + growth, with the lit-by-star factor re-evaluated per frame. */
export function starSmokeModel(seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  const right = rightOf(facing);
  return Array.from({ length: STAR_SMOKE_COUNT }, (_, i) => {
    const te = RISE + (i / Math.max(1, STAR_SMOKE_COUNT - 1)) * STAR_BURN;
    return {
      i,
      te,
      offset: {
        x: right.x * randRange(S, i, 41, -3, 3) + randRange(S, i, 42, -1.5, 1.5),
        y: right.y * randRange(S, i, 41, -3, 3) + randRange(S, i, 42, -1.5, 1.5),
      },
      vx: randRange(S, i, 43, -5, 5),
      vy: randRange(S, i, 44, -5, 5),
      rise: randRange(S, i, 45, 14, 28),
      r0: randRange(S, i, 46, 2, 3),
      r1: randRange(S, i, 47, 6, 10),
      life: randRange(S, i, 48, STAR_SMOKE_LIFE * 0.65, STAR_SMOKE_LIFE),
    };
  });
}

/** Smoke puffs alive at t, with their red-lit factor computed against the star's current position. */
export function starSmokeAt(t, anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const star = starAt(anchors, t, facing);
  const litWindow = t > RISE && t < BURN_END ? 1 - smooth(0.78, 1, clamp((t - RISE) / STAR_BURN)) : 0;
  const out = [];
  for (const puff of starSmokeModel(seed, facing)) {
    const age = t - puff.te;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const world = {
      x: anchors.burst.x + puff.offset.x + puff.vx * age + Math.sin(age * 2.2 + puff.i) * 1.4,
      y: anchors.burst.y + puff.offset.y + puff.vy * age,
      z: anchors.burst.z + 1.5 + puff.rise * age + 1.4 * age * age,
    };
    const dist = Math.hypot(world.x - star.world.x, world.y - star.world.y, (world.z - star.world.z) * 0.9);
    const near = Math.exp(-dist / 26);
    out.push({
      ...puff,
      age,
      k: u,
      world,
      radius: puff.r0 + (puff.r1 - puff.r0) * ease.outCubic(clamp(age / 0.45)),
      lit: clamp(litWindow * near),
    });
  }
  return out;
}

// ---- gravity sparks dripping off the star -------------------------------------------------------
const DRIP_COUNT = Math.floor(STAR_BURN / DRIP_STEP) + 1;

/** Drips: born at fixed times while the star burns; closed-form gravity arc, cooling to embers. */
export function dripsOf(anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  const right = rightOf(facing);
  const out = [];
  for (let i = 0; i < DRIP_COUNT; i += 1) {
    const born = RISE + i * DRIP_STEP;
    const at = starAt(anchors, born, facing);
    const k = clamp((born - RISE) / STAR_BURN);
    const power = 1 - smooth(0.75, 1, k); // upstream: fewer drips as the star gutters
    if (power <= 0.02) continue;
    const a = rand(S, i, 51) * TAU;
    const sp = randRange(S, i, 52, 10, 42) * power;
    const vz = randRange(S, i, 53, 8, 55) * power;
    const life = randRange(S, i, 54, 0.35, 0.8);
    const z0 = at.world.z + randRange(S, i, 55, -1.5, 1.5);
    out.push({
      i,
      born,
      life,
      z0,
      worldAt(age) {
        const z = Math.max(0, z0 + vz * age - 0.5 * DRIP_GRAVITY * age * age);
        return {
          x: at.world.x + right.x * Math.cos(a) * sp * age + facing.x * Math.sin(a) * sp * age * 0.35,
          y: at.world.y + right.y * Math.cos(a) * sp * age + facing.y * Math.sin(a) * sp * age * 0.35,
          z,
        };
      },
      zAt(age) {
        return Math.max(0, z0 + vz * age - 0.5 * DRIP_GRAVITY * age * age);
      },
    });
  }
  return out;
}

/** Stage of the one-shot at time t (upstream beats: rise -> burn -> gutter). */
export function phaseAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time < RISE) return "rise";
  if (time < BURN_END) return "burn";
  return "gutter";
}

/** Anchor capture under its contract name (the flare has no target: the burst point is on top of the hand). */
export const castAnchors = captureAnchors;

/** World position of the flare at time t: the rising rocket before 0.85 s, the hanging star after it. */
export function flightAt(anchors, t, facing = { x: 1, y: 0 }) {
  if (t < RISE) return rocketAt(anchors, t, facing);
  return starAt(anchors, t, facing);
}

/** Pure telemetry: captured anchors + what the flare is doing at t. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const anchors = captureAnchors(resolveAnchor, facing);
  return {
    t: time,
    phase: phaseAt(time),
    anchors,
    rocket: time < RISE ? rocketAt(anchors, time, facing) : null,
    star: time >= RISE ? { ...starAt(anchors, time, facing), ...starPulse(time) } : null,
    exhaust: exhaustAt(time, anchors, seed, facing),
    starSmoke: starSmokeAt(time, anchors, seed, facing),
    drips: dripsOf(anchors, seed, facing).filter((drip) => {
      const age = time - drip.born;
      return age >= 0 && age <= drip.life;
    }),
  };
}

// ---- drawing: the rising flare ------------------------------------------------------------------

function drawRocket(ctx, project, t, anchors, facing, seed) {
  const at = rocketAt(anchors, t, facing);
  const p = project(at.world);
  const right = rightOf(facing);
  // a short red flame under the white-hot head (upstream: line(x, y+1, x, y+5) with a hot colour ramp)
  for (let d = 2; d <= 7; d += 1) {
    const q = project({ x: at.world.x + right.x * 0.15 * d, y: at.world.y + right.y * 0.15 * d, z: Math.max(0, at.world.z - d) });
    px(ctx, q.x, q.y, d < 3 ? RED[6] : d < 5 ? RED[4] : RED[3], 0.9 - (d - 2) * 0.1);
  }
  px(ctx, p.x, p.y, WHITE, 1);
  px(ctx, p.x, p.y - 1, RED[6], 1);
  disc(ctx, p.x, p.y, 1.4, RED[5], 0.9);
  glowPx(ctx, p.x, p.y, 12, RED[4], 0.5);
  glowPx(ctx, p.x, p.y, 4, WHITE, 0.4);
  // exhaust sparks thrown backwards along the climb
  for (const puff of exhaustAt(t, anchors, seed, facing)) {
    if (!puff.spark || puff.age > puff.sparkLife) continue;
    const u = puff.age / puff.sparkLife;
    const q = project({ x: puff.world.x + right.x * puff.spread * puff.age, y: puff.world.y + right.y * puff.spread * puff.age, z: Math.max(0, puff.world.z - 3 - puff.age * 20) });
    px(ctx, q.x, q.y, u < 0.4 ? RED[6] : RED[4], 1 - u);
  }
}

function drawRiseSmoke(ctx, project, t, anchors, seed, facing) {
  const S = sanitizeSeed(seed, defaultSeed);
  const right = rightOf(facing);
  for (const puff of exhaustAt(t, anchors, seed, facing)) {
    if (puff.age > puff.life) continue;
    const u = puff.age / puff.life;
    const world = {
      x: puff.world.x + right.x * puff.spread * puff.age + Math.sin(puff.age * 2 + puff.i) * 1.1,
      y: puff.world.y + right.y * puff.spread * puff.age,
      z: puff.world.z + 4 + puff.rise * puff.age,
    };
    const q = project(world);
    const color = u < 0.35 ? SMOKE_RED[3] : u < 0.7 ? SMOKE[3] : SMOKE[2];
    disc(ctx, q.x, q.y, 1.7 + 3.8 * u, color, (1 - u) * 0.62);
    disc(ctx, q.x - 0.5, q.y - 0.6, 0.9 + 1.9 * u, u < 0.5 ? SMOKE_RED[4] : SMOKE[4], (1 - u) * 0.34);
    if (rand(S, puff.i, Math.floor(t * 30) + 61) > 0.6) px(ctx, q.x - 1, q.y - 2, SMOKE[5], (1 - u) * 0.3);
  }
}

// ---- drawing: burst + the hanging red star ------------------------------------------------------

function drawBurst(ctx, project, t, anchors, facing, seed) {
  const age = t - RISE;
  if (age < 0 || age > 0.28) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const star = starAt(anchors, BURST_T, facing).world;
  const p = project(star);
  const e = clamp(age / 0.25);
  // the upstream burst: white flash + radial rays for a moment
  const rays = 8;
  for (let i = 0; i < rays; i += 1) {
    const a = (i / rays) * TAU + rand(S, i, 31) * 0.25;
    const len = (22 * (1 - e) + 3) * (0.7 + 0.5 * rand(S, i, 32));
    const x0 = p.x + Math.cos(a) * 4;
    const y0 = p.y + Math.sin(a) * 4 * 0.8;
    const x1 = p.x + Math.cos(a) * (4 + len);
    const y1 = p.y + Math.sin(a) * (4 + len) * 0.8;
    linePx(ctx, x0, y0, x1, y1, e < 0.35 ? WHITE : RED[4], (1 - e) * 0.9);
  }
  if (e < 0.25) disc(ctx, p.x, p.y, 5 * (1 - e * 3) + 1, WHITE, 1);
  disc(ctx, p.x, p.y, 3 + 8 * (1 - e), RED[5], 0.8 * (1 - e));
  glowPx(ctx, p.x, p.y, 18 + 20 * (1 - e), RED[4], 0.45 * (1 - e));
  // smoke blown out at the burst
  for (let i = 0; i < 10; i += 1) {
    const a = rand(S, i, 33) * TAU;
    const sp = randRange(S, i, 34, 20, 70);
    const q = project({ x: star.x + Math.cos(a) * sp * age, y: star.y + Math.sin(a) * sp * age, z: star.z + randRange(S, i, 35, -6, 8) * age });
    disc(ctx, q.x, q.y, 1.5 + 3.2 * age * 6, SMOKE[2], (1 - e) * 0.42);
  }
}

function drawStar(ctx, project, t, anchors, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const at = starAt(anchors, t, facing);
  const pulse = starPulse(t);
  const p = project(at.world);
  const die = pulse.die;
  const fl = pulse.fl;
  if (die <= 0.02) return;
  const r = (2 + 0.6 * fl) * (0.4 + 0.6 * die) * 1.5; // 1.5x scale for oblique readability
  disc(ctx, p.x, p.y, r + 1.2, RED[3], 0.95);
  disc(ctx, p.x, p.y, r, die > 0.4 ? RED[5] : RED[4], 1);
  if (die > 0.25) disc(ctx, p.x - 0.3, p.y - 0.3, r * 0.55, die > 0.6 ? WHITE : RED[6], 1);
  if (die > 0.15) {
    const size = Math.round((5 + 3 * fl) * die * 0.8);
    sparkle(ctx, p.x, p.y, size, RED[6], RED[4], 0.55 * die);
  }
  glowPx(ctx, p.x, p.y, 34 * (0.6 + 0.4 * die), RED[3], 0.4 * fl * die);
  glowPx(ctx, p.x, p.y, 14, RED[4], 0.4 * fl * die);
  glowPx(ctx, p.x, p.y, 5, WHITE, 0.3 * die);
  // the star's long cross of light, pulsing as it burns
  if (die > 0.3) {
    const arm = Math.round((4 + 2.5 * fl) * die);
    rect(ctx, p.x - arm, p.y, arm * 2 + 1, 1, RED[5], 0.55 * die);
    rect(ctx, p.x, p.y - Math.round(arm * 0.8), 1, Math.round(arm * 1.6) + 1, RED[4], 0.45 * die);
  }
  // a few embers still clinging to the star (hash-keyed on the 30-fps frame)
  for (let i = 0; i < 3; i += 1) {
    const f = Math.floor(t * 30);
    if (rand(S, f, i + 71) > 0.55 * die) continue;
    const a = rand(S, i, 72) * TAU;
    const d = r + 2 + rand(S, i, 73) * 3;
    px(ctx, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d * 0.9, i === 0 ? WHITE : RED[5], 0.8 * die);
  }
}

function drawDrips(ctx, project, t, anchors, seed, facing) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const drip of dripsOf(anchors, seed, facing)) {
    const age = t - drip.born;
    if (age < 0 || age > drip.life) continue;
    const u = age / drip.life;
    const world = drip.worldAt(age);
    const q = project(world);
    const grounded = world.z <= 0.01;
    const fade = (1 - u) * (grounded ? 0.5 : 1);
    if (grounded) {
      // the drip lands and cools into a tiny ember on the floor
      px(ctx, q.x, q.y, u < 0.6 ? RED[3] : RED[2], fade);
      if (rand(S, drip.i, Math.floor(t * 30) + 81) > 0.6) px(ctx, q.x + 1, q.y, RED[1], fade * 0.6);
    } else {
      px(ctx, q.x, q.y, u < 0.3 ? WHITE : u < 0.6 ? RED[5] : RED[3], fade);
      if (u < 0.5) px(ctx, q.x, q.y - 1, RED[6], fade * 0.8);
      if (u < 0.25) px(ctx, q.x + 1, q.y + 1, RED[4], fade * 0.7);
    }
  }
}

/**
 * Colour of one star-smoke puff at its current red-lit factor: cools from light smoke to dark soot, then mixes
 * toward the star's red by `lit`. Exported so the acceptance suite can assert the exact lit pixel it expects.
 */
export function litSmokeColor(puff) {
  const base = puff.k < 0.3 ? SMOKE[4] : puff.k < 0.65 ? SMOKE[2] : SMOKE[1];
  return mixHex(base, RED[4], clamp(puff.lit * 0.7));
}

function drawLitSmoke(ctx, project, t, anchors, seed, facing) {
  const puffs = starSmokeAt(t, anchors, seed, facing);
  for (const puff of puffs) {
    const q = project(puff.world);
    const color = litSmokeColor(puff);
    const alpha = (1 - puff.k) * 0.46;
    disc(ctx, q.x, q.y, puff.radius, color, alpha);
    disc(ctx, q.x - puff.radius * 0.2, q.y - puff.radius * 0.25, puff.radius * 0.62, mixHex(color, RED[5], puff.lit * 0.5), alpha * 0.8);
    if (puff.lit > 0.25) glowPx(ctx, q.x, q.y, puff.radius * 1.6, RED[2], 0.12 * puff.lit);
  }
}

function drawGroundGlow(ctx, project, t, anchors, facing) {
  if (t < RISE) return;
  const pulse = starPulse(t);
  const at = starAt(anchors, t, facing);
  const height = Math.max(0, at.world.z);
  const fade = clamp(0.4 - height / 260, 0.08, 0.42) * (0.35 + 0.65 * Math.max(0, 1 - pulse.k) + 0.25 * pulse.die);
  groundDisc(ctx, project, { x: at.world.x, y: at.world.y }, 20 + 8 * pulse.fl, {
    step: 2,
    alphaAt: (u) => fade * (1 - u) * (1 - u),
    colorAt: (u) => (u < 0.3 ? RED[3] : RED[2]),
  });
  groundRing(ctx, project, { x: at.world.x, y: at.world.y }, { radius: 16, color: RED[3], alpha: fade * 0.5 });
}

function drawGutter(ctx, project, t, anchors, facing, seed) {
  if (t < BURN_END) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const at = starAt(anchors, t, facing);
  const k = clamp((t - BURN_END) / (DURATION - BURN_END));
  const fade = 1 - k * 0.85;
  const p = project(at.world);
  const f = Math.floor(t * 30);
  const flicker = 0.5 + 0.5 * rand(S, f, 91);
  disc(ctx, p.x, p.y, 1.2 + 2.2 * flicker * fade, RED[3], 0.7 * fade);
  if (flicker > 0.45) px(ctx, p.x, p.y - 1, RED[5], 0.8 * fade);
  glowPx(ctx, p.x, p.y, 12 * fade, RED[3], 0.22 * fade);
  for (let i = 0; i < 4; i += 1) {
    if (rand(S, f, i + 92) > 0.55) continue;
    const a = rand(S, i, 93) * TAU;
    const d = 2 + rand(S, i, 94) * 10;
    const wz = 1 + rand(S, i, 95) * 6 * (1 - k) + Math.sin(t * 2.4 + i) * 1.2;
    const q = project({ x: at.world.x + Math.cos(a) * d, y: at.world.y + Math.sin(a) * d, z: Math.max(0, at.world.z * 0.4 + wz) });
    px(ctx, q.x, q.y, i % 2 ? RED[3] : RED[4], (0.5 + 0.5 * rand(S, f, i + 96)) * fade);
  }
}

function drawLaunchDust(ctx, project, t, anchors, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fade = 1 - seg(t, 0, 0.4);
  if (fade <= 0) return;
  const feet = anchors.casterFeet;
  groundDisc(ctx, project, feet, 7 + 8 * clamp(t / 0.3), {
    step: 2,
    alphaAt: (u) => 0.26 * fade * (1 - u),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 61) > 0.6 ? SMOKE[4] : SMOKE[3]),
  });
  for (let i = 0; i < 8; i += 1) {
    const a = rand(S, i, 62) * TAU;
    const sp = randRange(S, i, 63, 8, 26);
    const age = t;
    const q = project({ x: feet.x + Math.cos(a) * sp * age, y: feet.y + Math.sin(a) * sp * age, z: Math.max(0, 1 + randRange(S, i, 64, 4, 12) * age - 40 * age * age) });
    px(ctx, q.x, q.y, SMOKE[4], fade * 0.5);
  }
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
  const facing = options.facing ?? { x: 1, y: 0 };
  const resolveAnchor = options.resolveAnchor;
  const anchors = captureAnchors(resolveAnchor, facing);
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  if (time < 0.4) {
    items.push({
      id: "flare-launch-dust",
      layer: "ground",
      groundPoint: { x: anchors.casterFeet.x, y: anchors.casterFeet.y },
      casterFeetWorld: anchors.casterFeet,
      draw(ctx, project) {
        drawLaunchDust(ctx, project, time, anchors, facing, seed);
      },
    });
  }
  if (time >= RISE) {
    items.push({
      id: "flare-ground-glow",
      layer: "ground",
      groundPoint: { x: starAt(anchors, time, facing).world.x, y: starAt(anchors, time, facing).world.y },
      draw(ctx, project) {
        drawGroundGlow(ctx, project, time, anchors, facing);
      },
    });
  }

  // ---- world layer: the rising projectile --------------------------------------------------------
  if (time < BURST_T) {
    const at = rocketAt(anchors, time, facing);
    items.push({
      id: "flare-rocket",
      layer: "world",
      groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
      rocketWorld: at.world,
      launchWorld: anchors.launch,
      burstWorld: anchors.burst,
      draw(ctx, project) {
        drawRocket(ctx, project, time, anchors, facing, seed);
      },
    });
  }
  if (time < RISE + Math.max(EXHAUST_LIFE, RISE_SMOKE_LIFE) + EXHAUST_STEP) {
    items.push({
      id: "flare-rise-smoke",
      layer: "world",
      groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
      draw(ctx, project) {
        drawRiseSmoke(ctx, project, time, anchors, seed, facing);
      },
    });
  }

  // ---- world layer: burst, hanging star, drips, lit smoke ----------------------------------------
  if (time >= BURST_T && time < BURST_T + 0.28) {
    items.push({
      id: "flare-burst",
      layer: "world",
      groundPoint: { x: anchors.burst.x, y: anchors.burst.y },
      burstWorld: anchors.burst,
      draw(ctx, project) {
        drawBurst(ctx, project, time, anchors, facing, seed);
      },
    });
  }
  if (time >= BURST_T && time < DURATION) {
    const at = starAt(anchors, time, facing);
    if (starPulse(time).die > 0.02) {
      items.push({
        id: "flare-star",
        layer: "world",
        groundPoint: { x: at.world.x, y: at.world.y },
        starWorld: at.world,
        burstWorld: anchors.burst,
        draw(ctx, project) {
          drawStar(ctx, project, time, anchors, facing, seed);
        },
      });
    }
    if (time < BURN_END + 0.05) {
      items.push({
        id: "flare-drips",
        layer: "world",
        groundPoint: { x: at.world.x, y: at.world.y },
        starWorld: at.world,
        draw(ctx, project) {
          drawDrips(ctx, project, time, anchors, seed, facing);
        },
      });
    }
    items.push({
      id: "flare-lit-smoke",
      layer: "world",
      groundPoint: { x: anchors.burst.x, y: anchors.burst.y },
      burstWorld: anchors.burst,
      draw(ctx, project) {
        drawLitSmoke(ctx, project, time, anchors, seed, facing);
      },
    });
  }
  if (time >= BURN_END) {
    items.push({
      id: "flare-gutter",
      layer: "world",
      groundPoint: { x: starAt(anchors, time, facing).world.x, y: starAt(anchors, time, facing).world.y },
      draw(ctx, project) {
        drawGutter(ctx, project, time, anchors, facing, seed);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx projectiles/flare, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "sky",
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    upstreamDuration: UPSTREAM_DURATION,
    rise: RISE,
    burstT: BURST_T,
    starBurn: STAR_BURN,
    burnEnd: BURN_END,
    gutterEnd: GUTTER_END,
    riseHeight: RISE_HEIGHT,
    sinkRate: SINK_RATE,
    sway: SWAY,
    exhaustStep: EXHAUST_STEP,
    exhaustLife: EXHAUST_LIFE,
    dripStep: DRIP_STEP,
    dripCount: DRIP_COUNT,
    dripGravity: DRIP_GRAVITY,
    starSmokeStep: STAR_SMOKE_STEP,
  }),
  palettes,
  captureAnchors,
  castAnchors,
  rocketAt,
  starAt,
  flightAt,
  phaseAt,
  starPulse,
  exhaustAt,
  starSmokeModel,
  starSmokeAt,
  litSmokeColor,
  dripsOf,
  stateAt,
  lerp,
  ease,
});