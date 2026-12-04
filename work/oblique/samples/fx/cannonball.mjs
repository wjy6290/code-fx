// Sample — Pixelfx projectiles/cannonball, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/cannonball.js` at 5294518c (vendored copy under
// ../vendor/pixelfx/; MIT — upstream adapts Sprite Fusion's muzzle-flash/explosion recipes). Beats kept: the muzzle
// spat a white flash with a tongue of flame and burning wadding, the iron ball arced away (upstream flies on a
// screen-space parabola until it leaves the frame) trailing a thin wisp of smoke, and a big gunsmoke cloud rolled
// out of the bore and hung there; the flash burned out in three 30-fps frames.
//
// Oblique rebuild (FA class — one-shot flying projectile):
//   * the shot is committed once: `launch = caster.hand@0 s` (upstream fires on frame 0) and the impact is the
//     target's chest/feet at the fixed hit time `HIT = 0.85 s` (`resolveAnchor("target","hit"|"feet",0.85)`).
//     Those anchors are never re-queried while the ball flies, so scrubbing to any t and a caster who walks after
//     the shot rebuild the exact same trajectory;
//   * the ball is a world-space lerp launch -> hit with its own gravity arc in z (`4*ARC*p*(1-p)`: rises, peaks at
//     the middle, then falls back onto the captured chest point), the iron body is a camera-facing sprite rotated
//     to the *projected* flight direction, and the ground shadow shrinks with height;
//   * the smoke trail is emitted at fixed times along the already-flown arc (`trailAt`) and stays at the world point
//     it was shed at; the gunsmoke cloud is likewise a closed-form function of each puff's own age, so the whole
//     tail is jump-safe;
//   * impact: white flash + expanding shock ring on the target feet, dust, dirt clods with real gravity and floor
//     bounces, a rising smoke column and a cooling scorch that keeps the last frame alive;
//   * upstream is 3.8 s (mostly the long gunsmoke tail); the tail is compressed to keep the launch beat (0 s) and
//     add the readable 0.85 s impact beat, total 2.8 s — documented in `description` and `debug.timeline`.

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
  beamPx,
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  orientedSprite,
  px,
  sparkle,
  style,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/projectiles/cannonball.js";

export const id = "cannonball";
export const name = "加农炮弹";
export const referenceEffectId = "pixelfx:projectiles/cannonball";
export const duration = 2.8;
export const loop = false;
export const defaultSeed = 4;
export const description =
  "炮口白闪+火舌+燃烧填塞 → 铁弹沿世界插值+重力 z 弧飞向固定捕获的受击点（0.85s 命中）→ 扬尘/冲击环/碎石/烟柱/冷却焦痕；浓烟尾迹按固定发射时刻留在空间。压缩尾段（上游 3.8s → 2.8s）。";

export const keyframes = Object.freeze([
  { t: 0.03, label: "炮口白闪 + 火舌" },
  { t: 0.2, label: "炮弹离膛 / 爬升" },
  { t: 0.45, label: "飞行中段 / 浓烟尾迹" },
  { t: 0.85, label: "命中受击点" },
  { t: 1.05, label: "冲击环 + 扬尘" },
  { t: 1.8, label: "烟柱 / 余烬" },
  { t: 2.75, label: "尾段冷却（结束清空）" },
]);

// ---- timeline / fixed capture times --------------------------------------------------------------
const DURATION = duration;
const UPSTREAM_DURATION = 3.8; // documented upstream length (compressed tail, launch/hit beats unchanged)
const LAUNCH_T = 0; // upstream fires on frame 0; the hand is captured here once
const FLY = 0.85; // world-space flight time to the captured impact point
const HIT = LAUNCH_T + FLY; // 0.85 s — the impact beat this rebuild adds (upstream had no target)
const MUZZLE_END = 0.14; // flash + flame tongue window (3 upstream 30-fps frames = 0.10 s, +readability)
const ARC = 30; // extra world z at the apex of the gravity arc
const TRAIL_STEP = 0.035; // seconds between flight-smoke samples (fixed in time -> puffs stay put)
const TRAIL_LIFE = 1.1;
const GUNSMOKE_LIFE = 2.45;
const RECOIL_END = 0.62;

// ---- palette: the upstream default ramps --------------------------------------------------------
const REF_FIRE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const REF_SMOKE = Array.isArray(original.meta.options?.smoke)
  ? original.meta.options.smoke
  : ["#3a3542", "#55505e", "#736d7c", "#938d9b", "#b3adba", "#d2cdd6", "#ece8ee"];
const REF_IRON = Array.isArray(original.meta.options?.iron)
  ? original.meta.options.iron
  : ["#141218", "#2c2a34", "#4c4a58", "#8a8898"];
const FIRE = fitPalette(REF_FIRE, 9);
const SMOKE = fitPalette(REF_SMOKE, 7);
const IRON = fitPalette(REF_IRON, 4);
const WHITE = "#ffffff";
const CLOUD_LIT = mixHex(SMOKE[6], WHITE, 0.45);
const CLOUD_WARM = mixHex(SMOKE[4], FIRE[4], 0.4);
const DIRT = Object.freeze({
  light: mixHex("#6b5a4a", "#b3adba", 0.25),
  body: "#5a4a3c",
  shade: "#382e26",
  dust: "#8a7a66",
});

export const palettes = Object.freeze({ fire: FIRE, smoke: SMOKE, iron: IRON, dirt: DIRT });

// ---- anchors (captured once at fixed effect-local times) ----------------------------------------
const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 10 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 13 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });
const fallbackCasterFeet = (facing) => ({ x: facing.x * -70, y: facing.y * 34, z: 0 });

/**
 * Everything the shot commits to, queried at the fixed launch / impact times: the hand the ball leaves (0 s), the
 * target chest it lands on and the target feet under it (0.85 s). Fixed times = jump-safe trajectory.
 */
export function castAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  return {
    launch: anchorOf(resolveAnchor, "caster", "hand", LAUNCH_T, fallbackHand(facing)),
    casterFeet: anchorOf(resolveAnchor, "caster", "feet", LAUNCH_T, fallbackCasterFeet(facing)),
    hit: anchorOf(resolveAnchor, "target", "hit", HIT, fallbackHit(facing)),
    targetFeet: anchorOf(resolveAnchor, "target", "feet", HIT, fallbackFeet(facing)),
  };
}

/** Extra world z of the ballistic path at normalised progress p (0 and 1 at the two captured anchors). */
export function arcAt(p) {
  const q = clamp(p);
  return 4 * ARC * q * (1 - q);
}

/** World position of the ball at effect-local time t, or null outside the flight. */
export function flightAt(anchors, t) {
  if (t < LAUNCH_T - 1e-9 || t > HIT + 1e-9) return null;
  const p = seg(t, LAUNCH_T, HIT);
  const world = {
    x: lerp(anchors.launch.x, anchors.hit.x, p),
    y: lerp(anchors.launch.y, anchors.hit.y, p),
    z: lerp(anchors.launch.z, anchors.hit.z, p) + arcAt(p),
  };
  return { p, world, ground: { x: world.x, y: world.y }, arc: arcAt(p) };
}

/** Screen-space heading of the ball (what the iron sprite is rotated to), or null outside the flight. */
export function screenHeading(project, anchors, t) {
  if (t < LAUNCH_T || t >= HIT) return null;
  const a = flightAt(anchors, t);
  const b = flightAt(anchors, Math.min(HIT, t + 0.02));
  const p0 = project(a.world);
  const p1 = project(b.world);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  if (Math.hypot(dx, dy) < 1e-6) return 0;
  return Math.atan2(dy, dx);
}

/** Unit ground direction of the shot (launch -> hit), used by the muzzle flash / gunsmoke shove. */
export function shotDirection(anchors, facing = { x: 1, y: 0 }) {
  const dx = anchors.hit.x - anchors.launch.x;
  const dy = anchors.hit.y - anchors.launch.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: facing.x, y: facing.y };
  return { x: dx / len, y: dy / len };
}

// ---- smoke trail emitted at fixed times (each puff keeps the world point it was shed at) ---------
const TRAIL_COUNT = Math.floor(FLY / TRAIL_STEP) + 2;

/**
 * The flight-smoke puffs shed up to t. Each entry's `world` depends only on its own emission time and the seed,
 * never on the frame time — evaluating a later frame returns the same coordinates for every puff already shed.
 */
export function trailAt(t, anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  const limit = Math.min(t, HIT);
  for (let i = 0; i < TRAIL_COUNT; i += 1) {
    const te = LAUNCH_T + i * TRAIL_STEP;
    if (te > limit + 1e-9) break;
    const f = flightAt(anchors, te);
    if (!f) continue;
    const back = flightAt(anchors, Math.max(LAUNCH_T, te - 0.02));
    const tx = f.world.x - back.world.x;
    const ty = f.world.y - back.world.y;
    const tl = Math.hypot(tx, ty) || 1;
    const right = rightOf(facing);
    out.push({
      i,
      te,
      world: {
        x: f.world.x - (tx / tl) * 1.6 + right.x * randRange(S, i, 3, -0.7, 0.7),
        y: f.world.y - (ty / tl) * 1.6 + right.y * randRange(S, i, 3, -0.7, 0.7),
        z: f.world.z + randRange(S, i, 4, -1.2, 0.6),
      },
      size: randRange(S, i, 5, 0.8, 1.8),
      drift: randRange(S, i, 6, 0.5, 1.6),
    });
  }
  return out;
}

// ---- gunsmoke cloud: closed form of each puff's own age ------------------------------------------
const GUNSMOKE_COUNT = 34;
const GUNSMOKE = Object.freeze(
  Array.from({ length: 34 }, (_, i) => i),
);

/** Fixed description of the muzzle cloud: birth delay, direction, speed, radii, life (all seeded once). */
export function gunsmokeModel(seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  const shot = { x: facing.x, y: facing.y };
  return GUNSMOKE.map((i) => {
    const spread = randRange(S, i, 11, -0.45, 0.38);
    return {
      i,
      birth: randRange(S, i, 12, 0, 0.06),
      dir: { x: shot.x, y: shot.y },
      spread,
      speed: randRange(S, i, 13, 42, 240) * (i < 12 ? 1.12 : 0.78),
      rise: randRange(S, i, 14, 7, 13),
      r0: randRange(S, i, 15, 3, 4.5),
      r1: randRange(S, i, 16, 9, 16),
      life: randRange(S, i, 17, 2.1, 2.45),
      warm: randRange(S, i, 18, 0.55, 0.82),
      curl: randRange(S, i, 19, -1.2, 0.4),
    };
  });
}

/** World point of one gunsmoke puff at its own age (screens: drag + rise + curl). */
export function gunsmokePuffAt(puff, anchors, facing, age) {
  const shot = shotDirection(anchors, facing);
  const right = rightOf(facing);
  const a = Math.atan2(shot.y, shot.x) + puff.spread;
  const dirX = Math.cos(a);
  const dirY = Math.sin(a);
  const travel = (puff.speed * (1 - Math.exp(-2.4 * age))) / 2.4;
  const curl = puff.curl * age * 6;
  return {
    world: {
      x: anchors.launch.x + dirX * travel + right.x * curl,
      y: anchors.launch.y + dirY * travel + right.y * curl,
      z: anchors.launch.z + 1.4 + puff.rise * age + 3.2 * age * age,
    },
    radius: puff.r0 + (puff.r1 - puff.r0) * ease.outCubic(clamp(age / 0.55)),
  };
}

/** Puffs still alive at t (used by drawing and by the acceptance suite). */
export function gunsmokeAt(t, anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const out = [];
  for (const puff of gunsmokeModel(seed, facing)) {
    const age = t - puff.birth;
    if (age < 0 || age > puff.life) continue;
    const at = gunsmokePuffAt(puff, anchors, facing, age);
    out.push({ ...puff, age, ...at, k: age / puff.life });
  }
  return out;
}

// ---- impact model -------------------------------------------------------------------------------
const CLOD_COUNT = 14;
const ROCK_LIFE = 1.5;

/** Dirt clods thrown by the impact: closed-form gravity + up to two floor bounces (never below z = 0). */
export function clodsOf(anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: CLOD_COUNT }, (_, i) => {
    const a = rand(S, i, 31) * TAU;
    const sp = randRange(S, i, 32, 16, 62);
    const vz = randRange(S, i, 33, 80, 190);
    const life = randRange(S, i, 34, 0.9, ROCK_LIFE);
    const size = rand(S, i, 35) > 0.72 ? 2 : 1;
    const start = { x: anchors.targetFeet.x + randRange(S, i, 36, -2, 2), y: anchors.targetFeet.y + randRange(S, i, 37, -2, 2) };
    const bounce = (age) => {
      let z = 0;
      let v = vz;
      let left = age;
      const g = 210;
      for (let b = 0; b < 3 && left > 0; b += 1) {
        const tHit = (v + Math.sqrt(v * v)) / g;
        if (left < tHit) return z + v * left - 0.5 * g * left * left;
        z = 0;
        left -= tHit;
        v = -v * 0.42;
        if (v < 0.5) return 0;
      }
      return Math.max(0, z);
    };
    return {
      i,
      spawnT: HIT,
      life,
      size,
      xAt: (age) => start.x + Math.cos(a) * sp * age * Math.exp(-0.8 * age),
      yAt: (age) => start.y + Math.sin(a) * sp * age * Math.exp(-0.8 * age),
      zAt: (age) => bounce(age),
    };
  });
}

/** Stage of the one-shot at time t (muzzle -> flight -> impact -> aftermath). */
export function phaseAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time < LAUNCH_T + MUZZLE_END) return "muzzle";
  if (time < HIT) return "flight";
  if (time < HIT + 0.3) return "impact";
  return "aftermath";
}

/** Pure telemetry: committed anchors, ball / trail / impact state at t. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const anchors = castAnchors(resolveAnchor, facing);
  return {
    t: time,
    phase: phaseAt(time),
    anchors,
    flight: flightAt(anchors, time),
    trail: trailAt(time, anchors, seed, facing),
    gunsmoke: gunsmokeAt(time, anchors, seed, facing),
    muzzle: time < LAUNCH_T + MUZZLE_END ? { age: time - LAUNCH_T, world: anchors.launch } : null,
    impact: time >= HIT ? { world: anchors.hit, groundPoint: anchors.targetFeet, age: time - HIT } : null,
    burnt: time >= HIT ? { groundPoint: anchors.targetFeet, fade: scorchFade(time - HIT) } : null,
  };
}

// ---- drawing: muzzle flash + flame tongue -------------------------------------------------------

function drawMuzzleFlash(ctx, project, age, anchors, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = 1 - seg(age, 0, MUZZLE_END);
  if (k <= 0) return;
  const p = project(anchors.launch);
  const shot = shotDirection(anchors, facing);
  const tip = project({ x: anchors.launch.x + shot.x * 12, y: anchors.launch.y + shot.y * 12, z: anchors.launch.z });
  const angle = Math.atan2(tip.y - p.y, tip.x - p.x);
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  // three upstream frames: white ball -> white-gold spurt -> cooler burst, shrunk into one readable flash window
  const frame = age < MUZZLE_END * 0.34 ? 0 : age < MUZZLE_END * 0.68 ? 1 : 2;
  const scale = frame === 0 ? 1.3 : frame === 1 ? 1.45 : 1.0;
  const tongue = 11 + 16 * k * scale;
  // flame tongue: layered hot core -> orange -> red edge, pointing along the projected shot direction
  for (let d = 2; d <= tongue; d += 1) {
    const u = d / tongue;
    const half = Math.max(0, Math.round((1 - u) * (3.6 + 2.2 * k)));
    for (let s = -half; s <= half; s += 1) {
      const jitter = (rand(S, Math.round(d), s + 40) - 0.5) * 1.2;
      const nx = -sa;
      const ny = ca;
      const x = p.x + ca * d + nx * (s + jitter);
      const y = p.y + sa * d + ny * (s + jitter);
      const c = u < 0.22 ? WHITE : u < 0.42 ? FIRE[7] : u < 0.62 ? FIRE[5] : u < 0.82 ? FIRE[3] : FIRE[1];
      px(ctx, x, y, c, (1 - u * 0.55) * k);
    }
  }
  // white-hot ball at the bore + glow
  if (frame < 2) {
    disc(ctx, p.x, p.y, (frame === 0 ? 6.5 : 5) * (0.6 + 0.4 * k), WHITE, 0.95);
    disc(ctx, p.x, p.y, (frame === 0 ? 3.6 : 3) * (0.6 + 0.4 * k), WHITE, 1);
    glowPx(ctx, p.x, p.y, 16 + 14 * k, FIRE[4], 0.5 * k);
    glowPx(ctx, p.x, p.y, 7 + 6 * k, FIRE[6], 0.55 * k);
  }
  // side tongues: the gas spilling sideways off the bore (two beams perpendicular to the shot, world-space)
  const right = rightOf(facing);
  const left = { x: -right.x, y: -right.y };
  const a0 = project({ x: anchors.launch.x + right.x * 5, y: anchors.launch.y + right.y * 5, z: anchors.launch.z });
  const a1 = project({ x: anchors.launch.x + right.x * (5 + 9 * k), y: anchors.launch.y + right.y * (5 + 9 * k), z: anchors.launch.z + 1.5 * k });
  const b0 = project({ x: anchors.launch.x + left.x * 5, y: anchors.launch.y + left.y * 5, z: anchors.launch.z });
  const b1 = project({ x: anchors.launch.x + left.x * (5 + 7 * k), y: anchors.launch.y + left.y * (5 + 7 * k), z: anchors.launch.z - 1 });
  beamPx(ctx, a0.x, a0.y, a1.x, a1.y, 2, frame === 0 ? FIRE[7] : FIRE[4], 0.8 * k);
  beamPx(ctx, b0.x, b0.y, b1.x, b1.y, 1, FIRE[3], 0.65 * k);
  // burning wadding + sparks thrown out with the shot
  for (let i = 0; i < 22; i += 1) {
    const a = rand(S, i, 51) * TAU;
    const sp = randRange(S, i, 52, 40, 150);
    const drag = 1 - Math.exp(-3.2 * age);
    const x = p.x + Math.cos(a) * sp * drag;
    const y = p.y + Math.sin(a) * sp * drag * 0.72;
    px(ctx, x, y, i % 3 ? FIRE[6] : FIRE[3], k * (0.5 + 0.5 * rand(S, i, 53)));
  }
  sparkle(ctx, p.x, p.y, Math.round(2 + 5 * k), WHITE, FIRE[6], 0.7 + 0.3 * k);
}

// ---- drawing: recoil dust behind the caster -----------------------------------------------------

function drawRecoilDust(ctx, project, t, anchors, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - LAUNCH_T;
  const fade = 1 - seg(age, 0, RECOIL_END);
  if (fade <= 0) return;
  const feet = anchors.casterFeet;
  const back = rightOf({ x: -facing.x, y: -facing.y }); // opposite of the recoil direction, kept for the curl
  groundDisc(ctx, project, feet, 8 + 10 * clamp(age / 0.4), {
    step: 2,
    alphaAt: (u) => 0.28 * fade * (1 - u),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 61) > 0.6 ? DIRT.dust : DIRT.body),
  });
  for (let i = 0; i < 10; i += 1) {
    const a = rand(S, i, 62) * TAU;
    const sp = randRange(S, i, 63, 8, 30);
    const wx = feet.x - facing.x * 3 + Math.cos(a) * sp * age + back.x * age * 2;
    const wy = feet.y - facing.y * 3 + Math.sin(a) * sp * age + back.y * age * 2;
    const wz = Math.max(0, 1 + randRange(S, i, 64, 5, 16) * age - 55 * age * age);
    const q = project({ x: wx, y: wy, z: wz });
    px(ctx, q.x, q.y, age < 0.12 ? DIRT.dust : DIRT.body, fade * (0.4 + 0.5 * rand(S, i, 65)));
  }
}

// ---- drawing: the ball, its shadow and the fixed-time smoke trail --------------------------------

const BALL_PIXELS = (() => {
  const list = [];
  for (let dx = -6; dx <= 6; dx += 1) {
    for (let dy = -6; dy <= 6; dy += 1) {
      const d = Math.hypot(dx, dy);
      if (d > 4.9) continue;
      const lit = clamp((-dx - dy) / 6 + 0.35);
      const c = d > 4.1 ? IRON[0] : lit > 0.75 ? IRON[3] : lit > 0.45 ? IRON[2] : IRON[1];
      list.push([dx, dy, c, 1]);
    }
  }
  // hot glint on the leading upper edge (upstream: the muzzle flash still burning on the iron)
  list.push([-1, -3, FIRE[6], 1], [-3, -1, FIRE[5], 1], [2, -3, IRON[3], 1], [-2, -4, FIRE[7], 1]);
  return list;
})();

function drawBall(ctx, project, t, anchors, seed) {
  const f = flightAt(anchors, t);
  if (!f) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const p = project(f.world);
  const angle = screenHeading(project, anchors, t) ?? 0;
  const age = t - LAUNCH_T;
  // motion stretch + hot skin glow at the start (upstream glow clamps out by t=0.5)
  const heat = clamp(1 - age / 0.5);
  if (heat > 0.02) {
    glowPx(ctx, p.x, p.y, 7 + 10 * heat, FIRE[4], 0.42 * heat);
    glowPx(ctx, p.x, p.y, 3 + 4 * heat, FIRE[6], 0.4 * heat);
    // a short hot streak smeared behind the iron while the muzzle heat is still on it
    const streak = 6 + 14 * heat;
    for (let d = 5; d <= streak; d += 1) {
      const u = (d - 5) / (streak - 4);
      px(ctx, p.x - Math.cos(angle) * d, p.y - Math.sin(angle) * d, u < 0.4 ? FIRE[6] : u < 0.75 ? FIRE[4] : FIRE[2], 0.45 * heat * (1 - u));
    }
  }
  // camera-facing iron ball, rotated to the projected heading (spin flecks are keyed on the 30-fps frame)
  orientedSprite(ctx, p.x, p.y, angle, BALL_PIXELS, 1);
  const fr = Math.floor(t * 30);
  if (rand(S, fr, 7) > 0.45) px(ctx, p.x + Math.round(rand(S, fr, 8) * 2 - 1), p.y - 5, IRON[3], 0.9);
  if (rand(S, fr, 9) > 0.62) px(ctx, p.x - 5, p.y + Math.round(rand(S, fr, 10) * 2 - 1), IRON[2], 0.8);
  px(ctx, p.x, p.y - 1, IRON[0], 1);
}

function drawBallShadow(ctx, project, t, anchors, seed) {
  const f = flightAt(anchors, t);
  if (!f) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const shrink = clamp(1 - f.world.z / 170, 0.3, 1);
  groundDisc(ctx, project, f.ground, 2.4 + 4.6 * shrink, {
    step: 1,
    alphaAt: (u) => (0.32 + 0.16 * shrink) * (1 - u * 0.6),
    colorAt: () => "#0b0a10",
  });
  for (let i = 0; i < 2; i += 1) {
    if (rand(S, i, Math.floor(t * 30) + 21) > 0.5) continue;
    const a = rand(S, i, 22) * TAU;
    const d = 3 + rand(S, i, 23) * 4;
    const q = project({ x: f.ground.x + Math.cos(a) * d, y: f.ground.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, FIRE[1], 0.45);
  }
}

function drawTrail(ctx, project, t, anchors, seed, facing) {
  const puffs = trailAt(t, anchors, seed, facing);
  for (const puff of puffs) {
    const age = t - puff.te;
    if (age < 0 || age > TRAIL_LIFE) continue;
    const k = 1 - age / TRAIL_LIFE;
    const q = project({ x: puff.world.x, y: puff.world.y, z: puff.world.z + puff.drift * age * 2.4 });
    const grow = Math.min(1, age / 0.2);
    if (age < 0.14) {
      disc(ctx, q.x, q.y, puff.size + 1.8 * grow, FIRE[4], 0.85 * k);
      disc(ctx, q.x, q.y, (puff.size + 1.8 * grow) * 0.55, FIRE[6], 0.8 * k);
      px(ctx, q.x, q.y, FIRE[8], 0.9 * k);
    } else {
      disc(ctx, q.x, q.y, puff.size + 2.6 * grow, SMOKE[1], 0.62 * k);
      disc(ctx, q.x - 0.6, q.y - 0.6, (puff.size + 2.6 * grow) * 0.6, SMOKE[3], 0.5 * k);
      if (rand(sanitizeSeed(seed, defaultSeed), puff.i, 21) > 0.5) px(ctx, q.x + Math.round(1.5 * grow), q.y, SMOKE[1], 0.4 * k);
    }
  }
}

function drawGunsmoke(ctx, project, t, anchors, seed, facing) {
  const puffs = gunsmokeAt(t, anchors, seed, facing);
  for (const puff of puffs) {
    const q = project(puff.world);
    const pop = 1 - smooth(0.12, 0.55, puff.k);
    const warm = puff.warm * clamp(1 - puff.age / 0.55);
    const body = mixHex(SMOKE[2], CLOUD_WARM, warm * 0.55);
    const lit = mixHex(body, CLOUD_LIT, 0.5 * (1 - puff.k));
    disc(ctx, q.x, q.y, puff.radius, body, (0.28 + 0.42 * pop) * (1 - puff.k * 0.7));
    disc(ctx, q.x - puff.radius * 0.18, q.y - puff.radius * 0.22, puff.radius * 0.66, lit, (0.24 + 0.4 * pop) * (1 - puff.k * 0.55));
    if (puff.age < 0.08) {
      // the initial white shove of gas out of the bore
      disc(ctx, q.x, q.y, puff.radius * 0.4, SMOKE[6], 0.85 * (1 - puff.age / 0.08));
    }
    if (rand(sanitizeSeed(seed, defaultSeed), puff.i, Math.floor(t * 30) + 31) > 0.62) {
      px(ctx, q.x + Math.round(puff.radius * 0.8), q.y + Math.round(puff.radius * 0.3), SMOKE[4], 0.35 * (1 - puff.k));
    }
  }
}

// ---- drawing: impact (flash / shock / dust / clods / smoke column / scorch / embers) -------------

function bounceZ(vz, age, g = 210, damp = 0.42) {
  let z = 0;
  let v = vz;
  let left = age;
  for (let b = 0; b < 3 && left > 0; b += 1) {
    const tHit = (v + Math.sqrt(v * v)) / g;
    if (left < tHit) return z + v * left - 0.5 * g * left * left;
    left -= tHit;
    z = 0;
    v = -v * damp;
    if (v < 0.5) return 0;
  }
  return Math.max(0, z);
}
export { bounceZ };

function scorchFade(age) {
  const u = seg(age, 0, DURATION - HIT);
  return 0.35 + 0.55 * (1 - u) * (1 - u);
}

function drawImpactFlash(ctx, project, t, anchors, seed) {
  const age = t - HIT;
  if (age < 0 || age > 0.3) return;
  const p = project(anchors.hit);
  const punch = 1 - smooth(0, 0.12, age);
  if (punch > 0.02) {
    disc(ctx, p.x, p.y, 3 + 13 * punch, FIRE[8], 0.6 * punch);
    disc(ctx, p.x, p.y, 2 + 9 * punch, FIRE[6], 0.95 * punch);
    disc(ctx, p.x, p.y, 1 + 4 * punch, WHITE, 1);
    glowPx(ctx, p.x, p.y, 18 + 14 * punch, FIRE[6], 0.5 * punch);
  }
  const q = clamp(age / 0.3);
  if (q < 1) {
    ellipseRing(ctx, p.x, p.y, 4 + 22 * ease.outCubic(q), (4 + 22 * ease.outCubic(q)) * 0.72, q < 0.3 ? WHITE : FIRE[5], 1 - q);
    ellipseRing(ctx, p.x, p.y, (4 + 22 * ease.outCubic(q)) * 0.78, (4 + 22 * ease.outCubic(q)) * 0.56, FIRE[2], (1 - q) * 0.8);
  }
  sparkle(ctx, p.x, p.y, Math.round(3 + 6 * punch), WHITE, FIRE[6], punch);
  // sparks: fast, screen-space gravity
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 18; i += 1) {
    const life = randRange(S, i, 81, 0.3, 0.75);
    if (age > life) continue;
    const a = rand(S, i, 82) * TAU;
    const sp = randRange(S, i, 83, 50, 160);
    const up = randRange(S, i, 84, 10, 70);
    const u = age / life;
    style(ctx, u < 0.4 ? WHITE : u < 0.7 ? FIRE[6] : FIRE[3], 1 - u * u);
    ctx.fillRect(Math.round(p.x + Math.cos(a) * sp * age), Math.round(p.y + Math.sin(a) * sp * age * 0.7 - up * age + 150 * age * age), 1, 1);
  }
}

function drawShockRing(ctx, project, t, anchors, seed) {
  const age = t - HIT;
  if (age < 0 || age > 0.46) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const u = clamp(age / 0.46);
  const r = 4 + 70 * ease.outCubic(u);
  groundRing(ctx, project, anchors.targetFeet, { radius: r, color: FIRE[4], alpha: (1 - u) * 0.9, thickness: 2 });
  groundRing(ctx, project, anchors.targetFeet, { radius: r * 0.84, color: FIRE[5], alpha: (1 - u) * 0.5 });
  for (let i = 0; i < 10; i += 1) {
    if (rand(S, i, Math.floor(age * 30) + 91) > 0.5) continue;
    const a = rand(S, i, 92) * TAU;
    const d = r * (0.86 + rand(S, i, 93) * 0.18);
    const q = project({ x: anchors.targetFeet.x + Math.cos(a) * d, y: anchors.targetFeet.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, u < 0.4 ? FIRE[6] : FIRE[3], (1 - u) * 0.8);
  }
}

function drawDust(ctx, project, t, anchors, seed) {
  const age = t - HIT;
  if (age < 0 || age > 1.1) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const u = clamp(age / 1.1);
  const grow = 1 - Math.exp(-2.2 * age);
  groundDisc(ctx, project, anchors.targetFeet, 8 + 24 * grow, {
    step: 2,
    alphaAt: (v) => 0.42 * (1 - v) * (1 - u) * (1 - u) * (0.6 + 0.4 * Math.sin(age * 9)),
    colorAt: (v, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 71) > 0.62 ? DIRT.dust : DIRT.body),
  });
}

function drawClods(ctx, project, t, anchors, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const clods = clodsOf(anchors, seed);
  for (const clod of clods) {
    if (age > clod.life) continue;
    const fade = Math.min(1, (clod.life - age) / 0.25);
    const wx = clod.xAt(age);
    const wy = clod.yAt(age);
    const wz = clod.zAt(age);
    const q = project({ x: wx, y: wy, z: wz });
    px(ctx, q.x, q.y, DIRT.body, fade);
    if (clod.size === 2) {
      px(ctx, q.x + 1, q.y, DIRT.shade, fade * 0.95);
      px(ctx, q.x, q.y + 1, DIRT.shade, fade * 0.8);
      px(ctx, q.x - 1, q.y - 1, DIRT.light, fade * 0.9);
    } else {
      px(ctx, q.x + 1, q.y, DIRT.light, fade * 0.8);
    }
    if (wz <= 0.2 && age > 0.1) px(ctx, q.x, q.y - 1, DIRT.dust, fade * 0.5);
  }
}

function drawImpactSmoke(ctx, project, t, anchors, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 16; i += 1) {
    const t0 = rand(S, i, 101) * 0.16;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(S, i, 102, 1.5, 3.2);
    if (a > life) continue;
    const u = a / life;
    const h = anchors.targetFeet;
    const world = {
      x: h.x + (rand(S, i, 103) - 0.5) * 12 + Math.sin(a * 1.7 + i) * 2.2,
      y: h.y + (rand(S, i, 104) - 0.5) * 9,
      z: 2 + a * randRange(S, i, 105, 16, 34),
    };
    const q = project(world);
    const c = u < 0.3 ? SMOKE[4] : u < 0.6 ? SMOKE[2] : SMOKE[1];
    disc(ctx, q.x, q.y, 1.4 + 3.2 * u, c, (1 - u) * 0.5);
    if (rand(S, i, Math.floor(a * 30) + 106) > 0.62) px(ctx, q.x - 1, q.y - 1, SMOKE[5], (1 - u) * 0.35);
  }
  // last embers drifting up off the target feet, alive until the very last frame
  const u2 = seg(age, 0, DURATION - HIT);
  for (let i = 0; i < 8; i += 1) {
    const t0 = rand(S, i, 111) * 0.8;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(S, i, 112, 0.7, 1.6);
    if (a > life) continue;
    const u = a / life;
    const f = Math.floor(t * 30);
    if (rand(S, f, i + 113) > 0.55) continue;
    const ang = rand(S, i, 114) * TAU;
    const d = 2 + rand(S, i, 115) * (8 + 10 * (1 - u2));
    const q = project({ x: anchors.targetFeet.x + Math.cos(ang) * d, y: anchors.targetFeet.y + Math.sin(ang) * d, z: 1 + rand(S, i, 116) * 6 * (1 - u2) + Math.sin(t * 2.4 + i) * 1.2 });
    px(ctx, q.x, q.y, u > 0.7 ? FIRE[2] : FIRE[3], (1 - u) * (0.4 + 0.5 * (1 - u2)));
  }
}

function drawScorch(ctx, project, t, anchors, seed) {
  if (t < HIT) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  const fade = scorchFade(age);
  const feet = anchors.targetFeet;
  const grow = ease.outCubic(clamp(age / 0.1));
  groundDisc(ctx, project, feet, 7 + 15 * grow, {
    step: 2,
    alphaAt: (u) => clamp((0.3 + 0.42 * (1 - smooth(0.55, 1, u))) * fade),
    colorAt: (u, wx, wy) => {
      const n = rand(S, Math.round(wx), Math.round(wy), 121);
      if (n > 0.84) return "#241f2d";
      return n > 0.46 ? "#16131c" : "#0b0a10";
    },
  });
  const heat = 1 - smooth(0.05, 1.5, age);
  if (heat > 0.02) {
    for (let i = 0; i < 9; i += 1) {
      const a = rand(S, i, 122) * TAU;
      const d = (7 + 15 * grow) * Math.sqrt(rand(S, i, 123));
      const q = project({ x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
      style(ctx, heat > 0.55 ? FIRE[3] : FIRE[2], heat * (0.4 + 0.5 * rand(S, i, 124)) * fade);
      ctx.fillRect(Math.round(q.x), Math.round(q.y), rand(S, i, 125) > 0.5 ? 2 : 1, 1);
    }
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the end of the timeline clears by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = options.facing ?? { x: 1, y: 0 };
  const resolveAnchor = options.resolveAnchor;

  const anchors = castAnchors(resolveAnchor, facing);
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  if (time < LAUNCH_T + RECOIL_END) {
    items.push({
      id: "cannon-recoil-dust",
      layer: "ground",
      groundPoint: { x: anchors.casterFeet.x, y: anchors.casterFeet.y },
      casterFeetWorld: anchors.casterFeet,
      draw(ctx, project) {
        drawRecoilDust(ctx, project, time, anchors, facing, seed);
      },
    });
  }
  if (time >= LAUNCH_T && time < HIT) {
    const f = flightAt(anchors, time);
    items.push({
      id: "cannon-ball-shadow",
      layer: "ground",
      groundPoint: f.ground,
      draw(ctx, project) {
        drawBallShadow(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + 0.46) {
    items.push({
      id: "cannon-shock-ring",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      feetWorld: anchors.targetFeet,
      draw(ctx, project) {
        drawShockRing(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + 1.1) {
    items.push({
      id: "cannon-dust",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      feetWorld: anchors.targetFeet,
      draw(ctx, project) {
        drawDust(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT) {
    items.push({
      id: "cannon-scorch",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      feetWorld: anchors.targetFeet,
      draw(ctx, project) {
        drawScorch(ctx, project, time, anchors, seed);
      },
    });
  }

  // ---- world layer ------------------------------------------------------------------------------
  if (time < LAUNCH_T + MUZZLE_END) {
    items.push({
      id: "cannon-muzzle-flash",
      layer: "world",
      groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
      launchWorld: anchors.launch,
      hitWorld: anchors.hit,
      actor: "caster",
      relativeOrder: 1, // the flash is in front of the casting hand
      draw(ctx, project) {
        drawMuzzleFlash(ctx, project, time - LAUNCH_T, anchors, facing, seed);
      },
    });
  }
  {
    // gunsmoke: the big white shove out of the bore, rolls out, swells and lifts (lives most of the sample)
    items.push({
      id: "cannon-gunsmoke",
      layer: "world",
      groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
      launchWorld: anchors.launch,
      actor: "caster",
      relativeOrder: -1, // the cloud that leaves the bore wraps behind the caster sprite
      draw(ctx, project) {
        drawGunsmoke(ctx, project, time, anchors, seed, facing);
      },
    });
  }
  if (time >= LAUNCH_T && time < HIT + TRAIL_LIFE) {
    const f = flightAt(anchors, time);
    items.push({
      id: "cannon-trail",
      layer: "world",
      groundPoint: f ? { x: f.world.x, y: f.world.y } : { x: anchors.hit.x, y: anchors.hit.y },
      draw(ctx, project) {
        drawTrail(ctx, project, time, anchors, seed, facing);
      },
    });
  }
  if (time >= LAUNCH_T && time < HIT) {
    const f = flightAt(anchors, time);
    items.push({
      id: "cannon-ball",
      layer: "world",
      groundPoint: f.ground,
      bodyWorld: f.world,
      progress: f.p,
      launchWorld: anchors.launch,
      hitWorld: anchors.hit,
      draw(ctx, project) {
        drawBall(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + 0.3) {
    items.push({
      id: "cannon-impact-flash",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      hitWorld: anchors.hit,
      actor: "target",
      relativeOrder: 1, // the flash wraps in front of the target sprite
      draw(ctx, project) {
        drawImpactFlash(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT) {
    items.push({
      id: "cannon-clods",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      hitWorld: anchors.hit,
      draw(ctx, project) {
        drawClods(ctx, project, time, anchors, seed);
      },
    });
    items.push({
      id: "cannon-impact-smoke",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: -1, // smoke column rises behind the target
      draw(ctx, project) {
        drawImpactSmoke(ctx, project, time, anchors, seed);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx projectiles/cannonball, MIT) for the horizontal reference canvas. */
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

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    upstreamDuration: UPSTREAM_DURATION,
    launchT: LAUNCH_T,
    fly: FLY,
    hitT: HIT,
    muzzleEnd: MUZZLE_END,
    recoilEnd: RECOIL_END,
    arc: ARC,
    trailStep: TRAIL_STEP,
    trailLife: TRAIL_LIFE,
    gunsmokeLife: GUNSMOKE_LIFE,
    clodCount: CLOD_COUNT,
  }),
  palettes,
  castAnchors,
  flightAt,
  phaseAt,
  arcAt,
  screenHeading,
  shotDirection,
  trailAt,
  gunsmokeModel,
  gunsmokeAt,
  gunsmokePuffAt,
  clodsOf,
  bounceZ,
  scorchFade,
  stateAt,
});