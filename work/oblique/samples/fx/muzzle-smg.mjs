// Sample — Pixelfx projectiles/muzzle-smg, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/muzzle-smg.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx/, MIT — the flash/smoke/casing recipes are adapted there from Sprite Fusion's muzzle-flash).
// Beats kept: sustained fire at TWELVE ROUNDS A SECOND on the upstream 1 s cycle — every shot its own spiky flash
// with a white core (hero frame + cooled frame), sparks and unburnt grains spat forward, three smoke wisps per shot
// that push forward, slow, swell and rise into a drifting haze, and brass casings thrown up and back out of the port,
// tumbling, bouncing on the floor and settling.
//
// Oblique rebuild (loop class):
//   * the muzzle / flash is a camera-facing sprite rotated to the *projected* aim and anchored to the CURRENT hand
//     (`resolveAnchor("caster","hand",t)`), so the gun follows the caster / facing; every shot index gets its own
//     flash shape (seeded by the shot slot) so no two shots flash alike;
//   * the loop is ms-quantised and reduced modulo the 1 s cycle (`loopTime`), exactly like campfire: effect time is a
//     whole number of milliseconds, so `frameAt(t)` === `frameAt(t + k * duration)` bit for bit and every shot keeps
//     its phase `s * duration / 12` exactly;
//   * smoke / casings / sparks are world-space: each shot's smoke is emitted from the hand queried at that shot's
//     FIXED fire time, so older wisps stay where they were born while the newer ones pile up over the gun; the
//     upstream 1.5..2.2 s wisp lives are longer than the cycle, so a wisp is drawn at its own age AND (once it has
//     outlived the cycle) at age + duration — exactly the upstream `shots()` wrap loop, which is what keeps the
//     haze continuous across the seam;
//   * casings use a slightly stronger world gravity than the one-shot pistol/shotgun so a casing's fall + bounce +
//     rest all happen inside the 1 s cycle (upstream's screen-space 850 px/s² case cannot be mapped 1:1); the casing
//     fades over the last quarter second before the wrap while the next shot's casing is already in the air;
//   * any frame paints content (casings and smoke never all disappear), so the wrap has no blank frame.

import { TAU, clamp, fitPalette, mixHex, normalizeFacing, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { disc, glowPx, groundDisc, orientedSprite, projectWorld, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/projectiles/muzzle-smg.js";

export const id = "muzzle-smg";
export const name = "冲锋枪连射枪口焰";
export const referenceEffectId = "pixelfx:projectiles/muzzle-smg";
export const duration = 1.0; // upstream meta.duration (1 s loop), unchanged
export const loop = true;
export const defaultSeed = 6; // upstream options.seed
export const description =
  "持续射击枪口循环（12 发/秒）：每发独立尖刺白芯闪 + 前抛火星 + 烟缕堆积 + 弹壳世界 z 抛出/落地反弹停住；" +
  "循环时间毫秒量化取模，发相位严格 1/12s，任意相位都有实体绘制，1.0s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.0, label: "第 1 发白芯尖闪（取当前手部）" },
  { t: 1 / 30, label: "闪焰冷却帧" },
  { t: 1 / 12, label: "第 2 发（相位 1/12s）" },
  { t: 0.42, label: "烟缕堆积" },
  { t: 0.71, label: "弹壳落地弹跳" },
  { t: 0.95, label: "弹壳滑停 / 循环接缝前" },
]);

// ---- timeline / loop ----------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000); // 1000 whole ms
const SHOTS = 12; // upstream SHOTS: twelve rounds a second
const SHOT_MS = DUR_MS / SHOTS; // 83.333... ms between shots (kept as a fraction so the phase is exact)
const SHOT_PERIOD = DUR / SHOTS; // exactly 1/12 s
const F1 = 1 / 30;
const FLASH_LIFE = 2 * F1; // upstream: two flash frames (hero + cooled)
const SPARK_LIFE = 0.3;
const GRAIN_LIFE = 0.3;
const SMOKE_LIFE_MIN = 1.5;
const SMOKE_LIFE_MAX = 2.2;
const CASING_GRAVITY = 620; // world g for casings: fall + bounce + rest complete inside one 1 s cycle
const CASING_BOUNCE = 0.42;
const CASING_FADE = 0.25; // upstream: clamp((D - age) / 0.25)

const EAST = Object.freeze({ x: 1, y: 0 });
const WHITE = "#ffffff";
const INK = "#0b0a10";

// ---- palettes (the upstream defaults, resampled) -------------------------------------------------
const REF_FIRE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const REF_BRASS = Array.isArray(original.meta.options?.brass) ? original.meta.options.brass : ["#4a2e10", "#8c5c1c", "#d9a441", "#ffe39a"];
const REF_SMOKE = Array.isArray(original.meta.options?.smoke)
  ? original.meta.options.smoke
  : ["#26222e", "#3b3644", "#544e5e", "#6f6979", "#8c8596", "#aca5b5", "#cbc4d2"];
const FIRE = fitPalette(REF_FIRE, 9);
const BRASS = fitPalette(REF_BRASS, 4);
const SMOKE = fitPalette(REF_SMOKE, 7);

const rightOf = (facing) => ({ x: -facing.y, y: facing.x });
const mod = (v, m) => ((v % m) + m) % m;

/** Loop-safe effect time: whole milliseconds + modulo, so frameAt(t) === frameAt(t + k*duration) bit for bit. */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = mod(ms, DUR_MS);
  return { ms: q, time: q / 1000, phase: q / DUR_MS };
}

/** Exact fire time of shot slot s (s in 0..11): s * duration / 12 == s / 12 s, strictly 1/12 s apart. */
export function fireTimeOf(s) {
  return (s / SHOTS) * DUR;
}

/** Age of shot slot s at loop time t, in [0, 1) s (wrapped). */
export function shotAgeAt(s, t) {
  const { time } = loopTime(t);
  return mod(time - fireTimeOf(s), DUR);
}

// ---- fixed emitters (the hand at each shot's own fixed fire time) --------------------------------

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 16 });
const fallbackFeet = (facing) => ({ x: facing.x * 4, y: facing.y * 4, z: 0 });

/**
 * The hand each shot fires from: queried at that shot's fixed fire time only. Because the slot times are the same
 * every cycle, this keeps every wisp / casing's emitter frozen in world space across the loop.
 */
export function shotAnchors(resolveAnchor, facing = EAST, t = 0) {
  const f = normalizeFacing(facing);
  return Array.from({ length: SHOTS }, (_, s) => {
    const fireT = fireTimeOf(s);
    return {
      s,
      fireT,
      muzzle: anchorOf(resolveAnchor, "caster", "hand", fireT, fallbackHand(f)),
      casterFeet: anchorOf(resolveAnchor, "caster", "feet", fireT, fallbackFeet(f)),
    };
  });
}

/** Current muzzle anchor at effect time t (the live gun the flash follows) + ground aim/right. */
export function muzzleAt(resolveAnchor, facing = EAST, t = 0) {
  const { time } = loopTime(t);
  const f = normalizeFacing(facing);
  return { t: time, muzzle: anchorOf(resolveAnchor, "caster", "hand", time, fallbackHand(f)), aim: f, right: rightOf(f) };
}

/** Screen-space heading of the horizontally-aimed gun (projected facing direction). */
export function screenHeading(project, facing = EAST, muzzle = { x: 0, y: 0, z: 0 }) {
  const f = normalizeFacing(facing);
  const a = projectWorld(project, muzzle);
  const b = projectWorld(project, { x: muzzle.x + f.x * 8, y: muzzle.y + f.y * 8, z: muzzle.z });
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) < 1e-6) return 0;
  return Math.atan2(dy, dx);
}

// ---- per-shot flash sprite (camera-facing, local +x = projected aim) ----------------------------

/**
 * One shot's flash: the upstream `flashShape` lobes (fat muzzle fireball + long forward spike + optional diagonal /
 * crossway / back rays) rasterised into a rotated pixel list. The shape is seeded by the shot slot, so every shot
 * flashes differently; frame 1 is the white-hot hero, frame 2 the cooled, shorter version.
 */
export function flashPixelsFor(slot, seed = defaultSeed, frame = 1) {
  const S = sanitizeSeed(seed, defaultSeed) + slot * 7919;
  const h = (i, salt) => rand(S, i, salt);
  const k = frame === 1 ? 1 : 0.6;
  const w = frame === 1 ? 1 : 0.72;
  const size = 0.72;
  const lobes = [];
  lobes.push({ off: 0.5, a: (h(1, 1) - 0.5) * 0.16, len: (5.5 + h(1, 2) * 2.5) * size * k, wid: (2.1 + h(1, 3) * 0.5) * size * w, core: 0.5 });
  lobes.push({ off: 2, a: (h(2, 1) - 0.5) * 0.14, len: (12 + h(2, 2) * 9) * size * k, wid: (1 + h(2, 3) * 0.3) * size * w, core: 0.35 });
  const ray = (key, a, len, wid, on) => {
    if (on) lobes.push({ off: 0.5 + h(key, 4) * 1.5, a, len: len * size * k, wid: wid * size * w, core: 0.25 });
  };
  for (const side of [-1, 1]) {
    ray(10 + side, side * (0.3 + h(10 + side, 1) * 0.5), 6 + h(10 + side, 2) * 4, 1.1 + h(10 + side, 3) * 0.4, h(10 + side, 5) < 0.8);
    ray(20 + side, side * (1.15 + h(20 + side, 1) * 0.55), 4.5 + h(20 + side, 2) * 3.5, 1 + h(20 + side, 3) * 0.3, h(20 + side, 5) < 0.6);
    ray(30 + side, side * (2 + h(30 + side, 1) * 0.7), 3 + h(30 + side, 2) * 2.5, 1, frame === 1 && h(30 + side, 5) < 0.7);
  }
  const C = frame === 1 ? [WHITE, FIRE[7], FIRE[6], FIRE[3]] : [FIRE[7], FIRE[6], FIRE[4], FIRE[2]];
  let ext = 2;
  for (const l of lobes) ext = Math.max(ext, l.off + l.len + 2);
  const profile = (l, u) => l.wid * Math.pow(Math.max(0, 1 - u / l.len), 0.8) * Math.min(1, 0.45 + (u / l.len) * 3);
  const out = [];
  const R = Math.ceil(ext);
  for (let dy = -R; dy <= R; dy += 1) {
    for (let dx = -R; dx <= R; dx += 1) {
      let m = -9;
      let hot = false;
      let warm = false;
      for (const l of lobes) {
        const ca = Math.cos(l.a);
        const sa = Math.sin(l.a);
        const rx = dx - l.off;
        const lu = rx * ca + dy * sa;
        if (lu < -1.5 || lu > l.len + 1) continue;
        const lv = -rx * sa + dy * ca;
        const rr = profile(l, Math.max(0, lu));
        const mm = rr - Math.abs(lv);
        if (mm > m) m = mm;
        if (lu < l.len * l.core && Math.abs(lv) <= rr * 0.5) hot = true;
        if (mm > rr * 0.4) warm = true;
      }
      const dm = 1.5 - Math.hypot(dx - 0.5, dy);
      if (dm > m) m = dm;
      if (dm > 0.55) hot = true;
      m += (rand(Math.floor(dx) * 73 + Math.floor(dy) * 151 + slot * 13, S) - 0.5) * 0.5;
      if (m < -0.85) continue;
      out.push([dx, dy, m < 0 ? C[3] : hot ? C[0] : warm ? C[1] : C[2], 1]);
    }
  }
  return out;
}

/** Shot slots whose flash is alive at loop time t (their ages, frame number). */
export function flashesAt(t) {
  const out = [];
  for (let s = 0; s < SHOTS; s += 1) {
    const age = shotAgeAt(s, t);
    if (age < FLASH_LIFE) out.push({ s, age, frame: age < F1 ? 1 : 2, fireT: fireTimeOf(s) });
  }
  return out;
}

/** The latest shot's light: the upstream per-shot `pop` that lights the smoke and the floor. */
export function popAt(t) {
  let best = 0;
  for (let s = 0; s < SHOTS; s += 1) {
    const age = shotAgeAt(s, t);
    if (age < 0.2) best = Math.max(best, Math.exp(-(age + 0.008) / 0.035));
  }
  return best;
}

// ---- sparks / grains ----------------------------------------------------------------------------

/** The five sparks (and two slower unburnt grains) each shot spits forward, falling as they cool. */
export function sparksAt(anchors, facing, t, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const { time } = loopTime(t);
  const out = [];
  for (const anchor of anchors) {
    const age = mod(time - anchor.fireT, DUR);
    if (age > SPARK_LIFE) continue;
    for (let j = 0; j < 5; j += 1) {
      const r = (i, salt) => rand(S, anchor.s * 5 + j, salt + i * 1000);
      const life = randRange(S, anchor.s * 5 + j, 1101, 0.05, 0.16) * (j > 2 ? 1.8 : 1);
      if (age > Math.min(SPARK_LIFE, life)) continue;
      const u = age / Math.min(SPARK_LIFE, life);
      const a = r(1, 1102) * 0.6 - 0.3;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const speed = randRange(S, anchor.s * 5 + j, 1103, 70, 160) * (j > 2 ? 0.5 : 1);
      const dx = f.x * ca - f.y * sa;
      const dy = f.y * ca + f.x * sa;
      const world = {
        x: anchor.muzzle.x + dx * speed * age,
        y: anchor.muzzle.y + dy * speed * age,
        z: Math.max(0.4, anchor.muzzle.z + randRange(S, anchor.s * 5 + j, 1104, -4, 26) * age - 0.5 * 200 * age * age),
      };
      out.push({ s: anchor.s, j, u, world, grain: j > 2 });
    }
  }
  return out;
}

// ---- smoke wisps (three per shot; upstream ages may outlive the cycle and wrap once) --------------

/**
 * The three upstream smoke wisps of one shot (j = 0,1 push forward; j = 2 is the slow port wisp behind the gun).
 * Returns the pure world-space state at a given puff age. `copy` 0 is the fresh wisp, copy 1 the same wisp one
 * cycle later (upstream `shots()` wraps ages by `duration`, so a wisp with a 2.2 s life is drawn twice per cycle).
 */
export function wispAt(anchor, j, age, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const key = anchor.s * 3 + j;
  const r = (salt) => rand(S, key, salt);
  const rr = (salt, lo, hi) => randRange(S, key, salt, lo, hi);
  const port = j === 2;
  const life = rr(3, SMOKE_LIFE_MIN, SMOKE_LIFE_MAX);
  if (age <= 0 || age >= life) return { active: false, age, life, u: 0 };
  const dl = j * 0.03;
  const a = age - dl;
  if (a <= 0) return { active: false, age, life, u: 0 };
  const u = a / life;
  const vx = port ? rr(1201, -12, 6) : rr(1202, 45, 100) * (1 - j * 0.4);
  const vy = port ? -rr(1203, 14, 26) : -rr(1204, 4, 16);
  const back = rr(1205, 3, 7);
  const phase = r(1206) * TAU;
  // upstream screen-space motion, mapped to world: forward along the aim, lift along world z
  const forward = (vx * (1 - Math.exp(-3.2 * a))) / 3.2 - back * a * a * 0.5 + Math.sin(a * 2.1 + phase) * a * 2.5;
  const side = (port ? -3 : 1.4) + rr(1207, -1.5, 1.5);
  const lift = (Math.abs(vy) * (1 - Math.exp(-2.4 * a))) / 2.4 + 0.5 * rr(1208, 9, 16) * a * a;
  const world = {
    x: anchor.muzzle.x + anchor.aim.x * forward * 0.85 + rightOf(anchor.aim).x * side,
    y: anchor.muzzle.y + anchor.aim.y * forward * 0.85 + rightOf(anchor.aim).y * side,
    z: anchor.muzzle.z + lift * 0.85,
  };
  const rad = (port ? 1 : 1.2) + rr(1209, 2, 4.5) * (1 - Math.exp(-1.4 * a));
  const alpha = Math.min(1, a * 10) * Math.pow(1 - u, 1.6) * (port ? 0.3 : 0.42);
  const bright = clamp(0.92 - u * 0.6);
  return { active: true, age: a, life, u, world, rad, alpha, bright, port };
}

/** Every live wisp at loop time t (each shot's three wisps, plus their one-cycle-old wrap copy). */
export function smokeStates(t, seed = defaultSeed, anchors = null, facing = EAST) {
  const { time } = loopTime(t);
  const list = [];
  const emitters = anchors ?? shotAnchors(null, facing);
  const f = normalizeFacing(facing);
  for (const base of emitters) {
    const anchor = { ...base, aim: f };
    const age0 = mod(time - base.fireT, DUR);
    for (let j = 0; j < 3; j += 1) {
      for (const copy of [0, 1]) {
        const age = age0 + copy * DUR;
        if (age >= SMOKE_LIFE_MAX) continue;
        const state = wispAt(anchor, j, age, seed);
        if (state.active) list.push({ s: base.s, j, copy, state });
      }
    }
  }
  return list;
}

// ---- casings: closed-form brass, one floor bounce, settles inside the cycle -----------------------

/**
 * A brass casing ejected by shot slot s: up and back out of the port, tumbling, falling under world gravity to the
 * floor, one bounce, then sliding to a stop. Closed form in the shot's own age, so the loop is exact; the shell is
 * faded out over the last quarter second before the wrap (upstream draws it while `t < duration`).
 */
export function casingOf(slot, seed = defaultSeed, anchors = null, facing = EAST) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const emitters = anchors ?? shotAnchors(null, f);
  const anchor = emitters[slot % SHOTS];
  const key = slot * 17;
  const side = rand(S, key, 1301) < 0.5 ? 1 : -1;
  const back = randRange(S, key, 1302, 30, 52);
  const sideSpeed = side * randRange(S, key, 1303, 4, 14);
  const vx = -f.x * back + right.x * sideSpeed;
  const vy = -f.y * back + right.y * sideSpeed;
  const vz = randRange(S, key, 1304, 95, 135);
  const z0 = Math.max(2, anchor.muzzle.z - 1);
  const x0 = anchor.muzzle.x - f.x * 3;
  const y0 = anchor.muzzle.y - f.y * 3;
  const spin = randRange(S, key, 1305, 14, 24) * side;
  const spin0 = rand(S, key, 1306) * TAU;
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * CASING_GRAVITY * z0)) / CASING_GRAVITY;
  const downSpeed = Math.max(0, CASING_GRAVITY * tg1 - vz);
  let vz2 = downSpeed * CASING_BOUNCE;
  if (vz2 < 20) vz2 = 0;
  const tg2 = (2 * vz2) / CASING_GRAVITY;
  const restT = tg1 + tg2;
  const p1 = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: p1.x + vx * 0.55 * tg2, y: p1.y + vy * 0.55 * tg2 };
  const zAt = (age) => {
    if (age <= 0) return z0;
    if (age <= tg1) return Math.max(0, z0 + vz * age - 0.5 * CASING_GRAVITY * age * age);
    if (age <= restT) {
      const a = age - tg1;
      return Math.max(0, vz2 * a - 0.5 * CASING_GRAVITY * a * a);
    }
    return 0;
  };
  const groundAt = (age) => {
    if (age <= 0) return { x: x0, y: y0 };
    if (age <= tg1) return { x: x0 + vx * age, y: y0 + vy * age };
    if (age <= restT) {
      const a = age - tg1;
      return { x: p1.x + vx * 0.55 * a, y: p1.y + vy * 0.55 * a };
    }
    const a = age - restT;
    const slide = (1 - Math.exp(-18 * a)) / 18;
    return { x: rest.x + vx * 0.55 * 0.6 * slide, y: rest.y + vy * 0.55 * 0.6 * slide };
  };
  const angleAt = (age) => {
    if (age <= 0) return spin0;
    if (age <= tg1) return spin0 + spin * age;
    if (age <= restT) return spin0 + spin * tg1 + spin * 0.6 * (age - tg1);
    const settled = spin0 + spin * tg1 + spin * 0.6 * tg2;
    return Math.round(settled / Math.PI) * Math.PI;
  };
  return {
    slot,
    spawnT: anchor.fireT,
    x0,
    y0,
    z0,
    vx,
    vy,
    vz,
    spin,
    spin0,
    tg1,
    tg2,
    restT,
    landT: tg1,
    rest,
    zAt,
    groundAt,
    angleAt,
    at(age) {
      return { age, z: zAt(age), ground: groundAt(age), angle: angleAt(age), rest: age >= restT, fade: clamp((DUR - age) / CASING_FADE) };
    },
  };
}

/** Every casing alive at loop time t (all twelve slots) with its wrapped age. */
export function casingsAt(t, seed = defaultSeed, anchors = null, facing = EAST) {
  const { time } = loopTime(t);
  const list = [];
  const emitters = anchors ?? shotAnchors(null, facing);
  for (let s = 0; s < SHOTS; s += 1) {
    const spec = casingOf(s, seed, emitters, facing);
    const age = mod(time - spec.spawnT, DUR);
    list.push({ s, age, spec, state: spec.at(age) });
  }
  return list;
}

// ---- drawing ------------------------------------------------------------------------------------

function drawFlashes(ctx, project, muzzle, heading, flashes, seed) {
  for (const flash of flashes) {
    const p = projectWorld(project, muzzle);
    const alpha = flash.frame === 1 ? 1 : 1 - 0.35 * clamp((flash.age - F1) / F1);
    const pixels = flashPixelsFor(flash.s, seed, flash.frame);
    glowPx(ctx, p.x, p.y, flash.frame === 1 ? 13 : 9, FIRE[4], 0.3 * alpha);
    glowPx(ctx, p.x, p.y, 5, WHITE, 0.4 * alpha);
    orientedSprite(ctx, p.x, p.y, heading, pixels, alpha);
    sparkle(ctx, p.x, p.y, 2, WHITE, FIRE[7], 0.85 * alpha);
  }
}

function drawMuzzleLight(ctx, project, muzzle, pop) {
  if (pop <= 0.02) return;
  const p = projectWorld(project, muzzle);
  glowPx(ctx, p.x, p.y, 8 + 20 * pop, FIRE[4], 0.34 * pop);
  glowPx(ctx, p.x, p.y, 3 + 7 * pop, WHITE, 0.42 * pop);
  const floor = projectWorld(project, { x: muzzle.x, y: muzzle.y, z: 0 });
  glowPx(ctx, floor.x, floor.y, 8 + 8 * pop, FIRE[3], 0.16 * pop);
}

function drawFloorPool(ctx, project, muzzle, pop) {
  if (pop <= 0.03) return;
  groundDisc(ctx, project, { x: muzzle.x, y: muzzle.y }, 6 + 8 * pop, {
    step: 2,
    alphaAt: (u) => 0.16 * pop * (1 - u) * (1 - u),
    colorAt: () => FIRE[3],
  });
}

function drawSparks(ctx, project, sparks) {
  for (const spark of sparks) {
    const p = projectWorld(project, spark.world);
    if (spark.grain) {
      px(ctx, p.x, p.y, spark.u < 0.5 ? FIRE[6] : FIRE[4], 1 - spark.u * 0.8);
    } else {
      px(ctx, p.x, p.y, spark.u < 0.4 ? WHITE : spark.u < 0.72 ? FIRE[6] : FIRE[4], 1 - spark.u * 0.85);
      if (spark.u < 0.3) glowPx(ctx, p.x, p.y, 3, FIRE[5], 0.16 * (1 - spark.u / 0.3));
    }
  }
}

function drawSmoke(ctx, project, wisps, pop) {
  for (const entry of wisps) {
    const state = entry.state;
    const p = projectWorld(project, state.world);
    if (state.rad < 0.6 || state.alpha <= 0.012) continue;
    const idx = clamp(Math.round(state.bright * (SMOKE.length - 1)), 0, SMOKE.length - 1);
    // every wisp is lit by the latest shot's pop (upstream `w` term) while it is young
    const lit = earlyLit(entry, pop);
    disc(ctx, p.x, p.y, state.rad, SMOKE[idx], state.alpha * 0.62);
    disc(ctx, p.x - state.rad * 0.2, p.y - state.rad * 0.24, state.rad * 0.66, lit > 0.05 ? mixHex(SMOKE[Math.min(SMOKE.length - 1, idx + 2)], FIRE[4], Math.min(0.65, lit * 0.65)) : SMOKE[Math.min(SMOKE.length - 1, idx + 2)], state.alpha * 0.72);
    if (state.port && state.u < 0.5) px(ctx, p.x + 1, p.y - 1, SMOKE[5], state.alpha * 0.5);
  }
}
/** How strongly the latest shot lights a wisp (upstream: `pop * exp(-dist / 9)`). */
function earlyLit(entry, pop) {
  if (pop <= 0.02) return 0;
  const dist = entry.state.age * 6 + (entry.j === 2 ? 4 : 0);
  return pop * Math.exp(-dist / 12);
}

function drawCasing(ctx, project, time, casing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const st = casing.state;
  if (st.fade <= 0.04) return;
  const fade = st.fade;
  const pBase = projectWorld(project, { x: st.ground.x, y: st.ground.y, z: st.z });
  const shell = [
    [-1.2, 0, BRASS[3], 1],
    [0, 0, BRASS[2], 1],
    [1.2, 0, BRASS[1], 1],
    [0, 1, BRASS[0], 0.9],
  ];
  if (st.z > 0.5) {
    orientedSprite(ctx, pBase.x, pBase.y, st.angle, shell, fade);
    // the shell glints as it tumbles and when it hits the floor
    if (rand(S, casing.slot * 31 + Math.floor(casing.age * 30), 1401) > 0.55) px(ctx, pBase.x - 1, pBase.y - 1, BRASS[3], 0.4 * fade);
    for (const hitT of [casing.landT, casing.restT]) {
      const hitAge = casing.age - hitT;
      if (hitAge >= 0 && hitAge < 0.08) {
        const k = 1 - hitAge / 0.08;
        sparkle(ctx, pBase.x, pBase.y, 1, WHITE, BRASS[3], 0.8 * k * fade);
        glowPx(ctx, pBase.x, pBase.y, 4, BRASS[3], 0.35 * k * fade);
      }
    }
  } else {
    const ageRest = casing.age - casing.restT;
    // resting brass: hull, head, dark shadow on the floor; small dust at the settle beat
    px(ctx, pBase.x, pBase.y, BRASS[2], fade);
    px(ctx, pBase.x + 1, pBase.y, BRASS[1], fade * 0.9);
    px(ctx, pBase.x, pBase.y + 1, INK, fade * 0.45);
    if (ageRest >= 0 && ageRest < 0.22) {
      const k = (1 - ageRest / 0.22) * fade;
      px(ctx, pBase.x - 1, pBase.y + 1, SMOKE[3], 0.35 * k);
      px(ctx, pBase.x + 2, pBase.y + 1, SMOKE[2], 0.3 * k);
    }
  }
  void time;
}

function drawCasingDust(ctx, project, casings, seed) {
  for (const casing of casings) {
    for (const hitT of [casing.spec.landT, casing.spec.restT]) {
      const age = casing.age - hitT;
      if (age < 0 || age > 0.28) continue;
      const u = age / 0.28;
      const ground = casing.spec.groundAt(hitT);
      groundDisc(ctx, project, ground, 1.5 + 3.5 * Math.min(1, age / 0.1), {
        step: 1,
        alphaAt: (d) => 0.26 * (1 - u) * (1 - d),
        colorAt: () => SMOKE[3],
      });
    }
  }
  void seed;
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { time } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const anchors = shotAnchors(resolveAnchor, facing);
  const live = muzzleAt(resolveAnchor, facing, t);
  const muzzle = live.muzzle;
  const pop = popAt(t);
  const flashes = flashesAt(t);
  const casings = casingsAt(t, seed, anchors, facing);
  const sparks = sparksAt(anchors, facing, t, seed);
  const wisps = smokeStates(t, seed, anchors, facing);
  const items = [];

  // ---- ground layer: warm pool under the muzzle + dust from the bouncing casings --------------
  items.push({
    id: "smg-floor-light",
    layer: "ground",
    groundPoint: { x: muzzle.x, y: muzzle.y },
    draw(ctx, project) {
      drawFloorPool(ctx, project, muzzle, pop);
    },
  });
  items.push({
    id: "smg-casing-dust",
    layer: "ground",
    groundPoint: { x: muzzle.x, y: muzzle.y },
    draw(ctx, project) {
      drawCasingDust(ctx, project, casings, seed);
    },
  });

  // ---- world layer: flashes (live gun), light pop, sparks, smoke haze, casings ----------------
  if (flashes.length) {
    items.push({
      id: "smg-muzzle-flash",
      layer: "world",
      groundPoint: { x: muzzle.x, y: muzzle.y },
      actor: "caster",
      relativeOrder: 1,
      muzzleWorld: { ...muzzle },
      flashCount: flashes.length,
      draw(ctx, project) {
        const heading = screenHeading(project, facing, muzzle);
        drawFlashes(ctx, project, muzzle, heading, flashes, seed);
      },
    });
  }
  items.push({
    id: "smg-muzzle-light",
    layer: "world",
    actor: "caster",
    relativeOrder: 1,
    draw(ctx, project) {
      drawMuzzleLight(ctx, project, muzzle, pop);
    },
  });
  if (sparks.length) {
    items.push({
      id: "smg-sparks",
      layer: "world",
      groundPoint: { x: muzzle.x, y: muzzle.y },
      draw(ctx, project) {
        drawSparks(ctx, project, sparks);
      },
    });
  }
  items.push({
    id: "smg-smoke",
    layer: "world",
    actor: "caster",
    relativeOrder: 1,
    draw(ctx, project) {
      drawSmoke(ctx, project, wisps, pop);
    },
  });
  items.push({
    id: "smg-casings",
    layer: "world",
    groundPoint: { x: muzzle.x, y: muzzle.y },
    draw(ctx, project) {
      for (const casing of casings) drawCasing(ctx, project, time, casing, seed);
    },
  });
  return items;
}

/** Side-view original player (vendored pixelfx projectiles/muzzle-smg, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "ground",
  });
}

// ---- telemetry -----------------------------------------------------------------------------------

/** Pure state at loop time t (acceptance suite: per-shot ages, flashes, casings, wisps). */
export function stateAt({ resolveAnchor, t, facing = EAST, seed = defaultSeed } = {}) {
  const { time, ms, phase } = loopTime(t);
  const f = normalizeFacing(facing);
  const anchors = shotAnchors(resolveAnchor, f);
  return {
    t: time,
    ms,
    phase,
    muzzle: muzzleAt(resolveAnchor, f, t).muzzle,
    anchors,
    shots: shotsAt(t),
    flashes: flashesAt(t),
    pop: popAt(t),
    casings: casingsAt(t, seed, anchors, f),
    wisps: smokeStates(t, seed, anchors, f),
    sparks: sparksAt(anchors, f, t, seed),
  };
}

/** Every shot slot at loop time t: fire phase, wrapped age and which effects of that shot are alive. */
export function shotsAt(t) {
  const { time } = loopTime(t);
  return Array.from({ length: SHOTS }, (_, s) => {
    const fireT = fireTimeOf(s);
    const age = mod(time - fireT, DUR);
    return {
      s,
      fireT,
      age,
      flashActive: age < FLASH_LIFE,
      flashFrame: age < FLASH_LIFE ? (age < F1 ? 1 : 2) : 0,
      smokeActive: age < SMOKE_LIFE_MAX,
      casingFresh: age < DUR,
    };
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    shots: SHOTS,
    shotsPerSecond: SHOTS,
    shotPeriod: SHOT_PERIOD,
    shotPeriodMs: SHOT_MS,
    flashLife: FLASH_LIFE,
    heroFrame: F1,
    sparkLife: SPARK_LIFE,
    smokeLifeMin: SMOKE_LIFE_MIN,
    smokeLifeMax: SMOKE_LIFE_MAX,
    casingGravity: CASING_GRAVITY,
    casingBounce: CASING_BOUNCE,
    casingFade: CASING_FADE,
  }),
  loopTime,
  phaseAt: loopTime,
  fireTimeOf,
  shotAgeAt,
  shotAnchors,
  muzzleAt,
  screenHeading,
  flashPixelsFor,
  flashesAt,
  popAt,
  sparksAt,
  wispAt,
  smokeStates,
  casingOf,
  casingsAt,
  shotsAt,
  stateAt,
  palettes: Object.freeze({ fire: FIRE, brass: BRASS, smoke: SMOKE }),
});