// Sample — pixelfx impacts/crit-hit, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/impacts/crit-hit.js` at 5294518c (MIT; byte-identical vendored copy under
// ../vendor/pixelfx/src/fx/impacts/, provenance there). Original beats kept: a jagged starburst slams in white and
// overshoots (upstream key frames at 0 / 0.025 / 0.058 / 0.092 s, gone at 0.125 s), a ring swells off the star and
// breaks into flying arcs that drift out and cool (0.03 .. 0.40 s), a big lens flare blooms as the star collapses
// (0.04 .. 0.32 s), sparks streak off along the blow and bounce off the floor, bright shards tumble down, bounce
// and settle, and light motes drift up under a big flare. Upstream meta.duration 0.90 s, unchanged (30 fps).
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * a crit is a *hit*, so it is committed to the target's chest anchor captured once at the upstream creation
//     beat `resolveAnchor("target", "hit", 0.03)`. The target is staged GAP = 28 world units in front of the caster
//     along the selected facing and is knocked back 8 units along it after the hit;
//   * the comic star is a camera-facing sprite at the projected hit point, rotated to the *projected* blow
//     direction, so all eight facings read the same "star slams in along the strike" motion; its key frames (scale,
//     thickness, ramp steps) are copied from the upstream KEYS table;
//   * the ring is an ellipse in the projected star plane (blow axis x perpendicular) that tears into seven arcs with
//     their own gaps and drift speeds (upstream brokenRing table); the arcs keep growing while they cool;
//   * sparks are real world-space bodies with a real z(t): they streak (drawn as short projected segments), fall
//     under gravity, bounce once off the floor and cool white -> yellow -> orange -> red. The shards are heavier
//     ballistics with the same one-bounce closed form, each its own world item so the depth sort is the host's;
//   * ground layer: a shock ring + scorch under the captured target feet; it cools and stays painted until the end
//     of the one-shot so the last frame is never empty;
//   * the 0.03 s before the hit show a collapsing white glint at the contact point (the crit "charge" snag).

import { TAU, clamp, ease, fitPalette, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, groundDisc, groundRing, linePx, projectWorld, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/impacts/crit-hit.js";

export const id = "crit-hit";
export const name = "暴击命中";
export const referenceEffectId = "pixelfx:impacts/crit-hit";
export const duration = 0.9; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 3; // upstream options.seed
export const description =
  "暴击命中：0.03s 锯齿星爆白色砸入并过冲，环破碎成飞弧，拉丝火花沿打击方向喷射并落地弹跳，碎片翻滚落地，大光晕与地面冲击环到 0.9s 冷却收尾。";

export const keyframes = Object.freeze([
  { t: 0, label: "起手（暴击白芒凝聚）" },
  { t: 0.03, label: "暴击命中（受击点定帧）" },
  { t: 0.06, label: "锯齿星爆白色砸入" },
  { t: 0.15, label: "环破碎成飞弧" },
  { t: 0.32, label: "拉丝火花 / 碎片飞散" },
  { t: 0.55, label: "碎片落地" },
  { t: 0.86, label: "光晕冷却" },
]);

// ---- timeline -----------------------------------------------------------------------------------
const HIT = 0.03; // upstream creation beat: the crit lands on the first frames
const DURATION = 0.9;
const STAR_LIFE = 0.125; // upstream KEYS end
const RING_T0 = 0.03; // upstream: ring starts at 0.03 and is gone by 0.40
const RING_LIFE = 0.37;
const FLARE_T0 = 0.04; // upstream: (t - 0.04) / 0.28
const FLARE_LIFE = 0.28;
const GAP = 28; // melee staging: target stands this far ahead of the caster along the facing
const KNOCKBACK = 8; // a crit throws the victim back harder
const GRAVITY = 240; // world units / s^2 for sparks and shards
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot (BATCH1 contract section 5)
const EAST = Object.freeze({ x: 1, y: 0 });

// ---- palette ------------------------------------------------------------------------------------
const RAMP = fitPalette(["#2a0510", "#5c0a1c", "#a3142a", "#e0302c", "#ff7a2a", "#ffc23d", "#fff09a", "#ffffff"], 8);
const SOOT = fitPalette(["#0b0a10", "#16131c", "#241f2d", "#38323f"], 4);
const WHITE = "#ffffff";

// Upstream star key frames: [from age, scale, thickness, alpha, colors (rim, body, inner, core) as ramp steps].
const KEYS = Object.freeze([
  Object.freeze([0, 1, 1, 1, Object.freeze([6, 7, 7, 7])]),
  Object.freeze([0.025, 1.3, 1, 1, Object.freeze([2, 5, 6, 7])]),
  Object.freeze([0.058, 1.05, 0.72, 1, Object.freeze([2, 4, 5, 6])]),
  Object.freeze([0.092, 1.22, 0.3, 1, Object.freeze([1, 2, 3, 4])]),
  Object.freeze([0.125]),
]);

// ---- helpers ------------------------------------------------------------------------------------
const normalize = (facing) => {
  const x = Number(facing?.x ?? 1);
  const y = Number(facing?.y ?? 0);
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
};
const rightOf = (facing) => ({ x: -facing.y, y: facing.x });
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalize(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalize(context);
  }
  return EAST;
}
const tailFade = (t) => clamp((DURATION - t) / 0.08);
/** Screen angle of the projected world direction `dir` starting at `world`. */
function projectAngle(project, world, dir) {
  const p = projectWorld(project, world);
  const q = projectWorld(project, { x: world.x + dir.x * 10, y: world.y + dir.y * 10, z: world.z });
  return Math.atan2(q.y - p.y, q.x - p.x);
}

// ---- facing-relative movement -------------------------------------------------------------------
/** Target foot position at t: staged GAP ahead of the caster start, shoved KNOCKBACK along `facing` after the hit. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = facingFrom(context);
  const shoved = KNOCKBACK * smooth(HIT, HIT + 0.3, time);
  const reach = GAP + shoved;
  // a small knock-up on the crit: the target pops off the floor for a moment
  const u = (time - HIT) / 0.42;
  const lift = u <= 0 || u >= 1 ? 0 : 3.4 * Math.sin(Math.PI * u);
  return { x: START.x + f.x * reach, y: START.y + f.y * reach, z: lift };
}

export const scene = Object.freeze({ target: Object.freeze({ moveAt: targetMoveAt }) });

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing = EAST) {
  const f = normalize(facing);
  if (actor === "target") {
    const feet = targetMoveAt(time, { facing: f });
    const toward = { x: -f.x, y: -f.y };
    const right = { x: f.y, y: -f.x };
    if (hook === "feet") return { ...feet };
    if (hook === "hand") return { x: feet.x + toward.x * 5.6 + right.x * 2.4, y: feet.y + toward.y * 5.6 + right.y * 2.4, z: feet.z + 16.2 };
    return { x: feet.x + toward.x * 1.2, y: feet.y + toward.y * 1.2, z: feet.z + 13.2 };
  }
  const feet = { x: START.x, y: START.y, z: 0 };
  if (hook === "feet") return feet;
  const right = rightOf(f);
  if (hook === "hand") return { x: feet.x + f.x * 5.6 + right.x * 2.4, y: feet.y + f.y * 5.6 + right.y * 2.4, z: 16.9 };
  return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

// ---- fixed-time capture -------------------------------------------------------------------------
/** Everything the crit commits to, queried once at the upstream creation beat (0.03 s). */
export function hitCapture(resolveAnchor, facing = EAST) {
  const f = normalize(facing);
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, f);
  return Object.freeze({
    t: HIT,
    hit: Object.freeze(at("target", "hit", HIT)),
    targetFeet: Object.freeze(at("target", "feet", HIT)),
    casterFeet: Object.freeze(at("caster", "feet", 0)),
    casterHand: Object.freeze(at("caster", "hand", HIT)),
  });
}

// ---- lifecycle ----------------------------------------------------------------------------------
/** Lifecycle stage id (acceptance suite). */
export function phaseAt(t) {
  if (!Number.isFinite(t) || t < 0) return "idle";
  if (t < HIT) return "windup";
  if (t < HIT + STAR_LIFE) return "flash";
  if (t < HIT + RING_LIFE + RING_T0) return "burst";
  if (t < HIT + 0.5) return "cool";
  if (t < DURATION) return "settle";
  return "done";
}

/** Upstream star key stage at age = t - HIT: { index, scale, thick, alpha, colors } or null after 0.125 s. */
export function starStage(age) {
  if (!(age >= 0) || age >= STAR_LIFE) return null;
  for (let i = 0; i < KEYS.length - 1; i += 1) {
    if (age >= KEYS[i][0] && age < KEYS[i + 1][0]) {
      const [, scale, thick, alpha, colors] = KEYS[i];
      return { index: i, scale, thick, alpha, colors };
    }
  }
  return null;
}

/** Ring state at age: { alive, u, radius, brk, thickness, ramp } (upstream brokenRing progression). */
export function ringState(age) {
  const u = (age - RING_T0) / RING_LIFE;
  if (!(u >= 0) || u >= 1) return { alive: false, u: clamp(u), radius: 0, brk: 0, thickness: 0, ramp: 0 };
  const brk = smooth(0.12, 0.6, u);
  const thickness = Math.max(1, 3.6 * Math.pow(1 - u, 1.2));
  const ramp = u < 0.12 ? 7 : u < 0.3 ? 6 : u < 0.5 ? 5 : u < 0.75 ? 4 : 3;
  return { alive: true, u, radius: 10 + 30 * ease.outCubic(u), brk, thickness, ramp };
}

/** Screen-space radius of the broken ring at age (0 outside its life). */
export function shockRadius(age) {
  const state = ringState(age);
  return state.alive ? state.radius : 0;
}

/** Upstream flare length at age (0 outside the 0.04 .. 0.32 s window). */
export function flareLength(age) {
  const f = (age - FLARE_T0) / FLARE_LIFE;
  if (!(f > 0) || !(f < 1)) return 0;
  return 64 * Math.pow(1 - f, 1.3);
}

// ---- closed-form ballistics ---------------------------------------------------------------------
/**
 * A world-space ballistic body: real z(t) parabola, one floor bounce (restitution `bounce`), then a rest pose at
 * z = 0. The ground path freezes on the last landing.
 */
function ballistic({ spawnT, x0, y0, z0 = 0, vx, vy, vz, g = GRAVITY, bounce = 0 }) {
  const tg1 = (vz + Math.sqrt(Math.max(0, vz * vz + 2 * g * z0))) / g;
  const impactVz = vz - g * tg1;
  const vz2 = bounce > 0 && impactVz < 0 ? -impactVz * bounce : 0;
  const tg2 = vz2 > 0 ? (2 * vz2) / g : 0;
  const firstLand = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: firstLand.x + vx * tg2, y: firstLand.y + vy * tg2 };
  return {
    spawnT,
    x0,
    y0,
    z0,
    vx,
    vy,
    vz,
    g,
    tg1,
    tg2,
    peakZ: z0 + (vz * vz) / (2 * g),
    firstLandT: spawnT + tg1,
    landT: spawnT + tg1 + tg2,
    firstLand,
    rest,
    zAt(t) {
      const age = t - spawnT;
      if (age <= 0) return z0;
      if (age <= tg1) return Math.max(0, z0 + vz * age - 0.5 * g * age * age);
      if (age <= tg1 + tg2) {
        const a2 = age - tg1;
        return Math.max(0, vz2 * a2 - 0.5 * g * a2 * a2);
      }
      return 0;
    },
    groundAt(t) {
      const age = t - spawnT;
      if (age <= 0) return { x: x0, y: y0 };
      if (age <= tg1) return { x: x0 + vx * age, y: y0 + vy * age };
      if (age <= tg1 + tg2) {
        const a2 = age - tg1;
        return { x: firstLand.x + vx * a2, y: firstLand.y + vy * a2 };
      }
      return { x: rest.x, y: rest.y };
    },
  };
}

// ---- deterministic particle specs (pure functions of the seed) ----------------------------------
/**
 * The 14 jagged star spikes, local angle rel = 0 along the blow (upstream spikes(R, 14, A, {len, w, fwd 1.4,
 * back 0.6, jag 0.5})), with every second spike half length, then the two longest stretched by 1.3.
 */
export function spikesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = Array.from({ length: 14 }, (_, i) => {
    const rel = (i / 14) * TAU + randRange(S, i, 11, -0.18, 0.18);
    const cb = Math.cos(rel);
    const len = randRange(S, i, 12, 11, 15) * (1 + 1.4 * Math.pow(Math.max(0, cb), 3) + 0.6 * Math.pow(Math.max(0, -cb), 3)) * (i % 2 ? 0.5 : 1);
    return { i, rel, len, halfW: randRange(S, i, 13, 1.8, 2.5) * (i % 2 ? Math.sqrt(0.5) : 1) };
  });
  [...list]
    .sort((a, b) => b.len - a.len)
    .slice(0, 2)
    .forEach((spike) => {
      spike.len *= 1.3;
    });
  return Object.freeze(list.map((spike) => Object.freeze(spike)));
}

/** The seven ring arcs: own centre angle, gap and drift speed (upstream segs table). */
export function ringSegments(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Object.freeze(
    Array.from({ length: 7 }, (_, i) => ({
      i,
      a: (i / 7) * TAU + randRange(S, i, 21, -0.1, 0.1),
      gap: randRange(S, i, 22, 0.55, 0.85),
      dr: randRange(S, i, 23, 0.08, 0.4),
      w: 0.7 + 0.5 * Math.max(0, rand(S, i, 24)),
    })),
  );
}

/** 36 streaking sparks: mostly sprayed along the blow (22 % kicked back), bounce once off the floor. */
export function sparksOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalize(facing);
  const cap = hitCapture(resolveAnchor, f);
  const aim = Math.atan2(f.y, f.x);
  return Object.freeze(
    Array.from({ length: 36 }, (_, i) => {
      const back = rand(S, i, 31) < 0.22;
      const a = (back ? aim + Math.PI : aim) + randRange(S, i, 32, -1, 1) * (back ? 0.6 : 0.8);
      const v = randRange(S, i, 33, 170, 430) * (back ? 0.6 : 1);
      return {
        i,
        back,
        life: randRange(S, i, 34, 0.3, 0.55),
        delay: rand(S, i, 35) < 0.3 ? randRange(S, i, 36, 0, 0.04) : 0,
        ...ballistic({
          spawnT: HIT,
          x0: cap.hit.x,
          y0: cap.hit.y,
          z0: cap.hit.z,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          vz: randRange(S, i, 37, 20, 110),
          g: GRAVITY * 0.9,
          bounce: 0.35,
        }),
      };
    }),
  );
}

/** 10 bright splinters: heavier ballistics, bounce 0.35, sizes 2..4.5, cool white -> yellow -> orange. */
export function shardsOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalize(facing);
  const cap = hitCapture(resolveAnchor, f);
  const aim = Math.atan2(f.y, f.x);
  const colors = [RAMP[7], RAMP[6], RAMP[6], RAMP[5]];
  return Object.freeze(
    Array.from({ length: 10 }, (_, i) => {
      const a = aim + randRange(S, i, 41, -1.1, 1.1) - 0.35;
      const v = randRange(S, i, 42, 40, 110);
      return {
        i,
        size: randRange(S, i, 43, 2, 4.5),
        spin: randRange(S, i, 44, 0, TAU),
        spinV: randRange(S, i, 45, -25, 25),
        color: colors[Math.min(colors.length - 1, Math.floor(rand(S, i, 46) * colors.length))],
        ...ballistic({
          spawnT: HIT,
          x0: cap.hit.x,
          y0: cap.hit.y,
          z0: cap.hit.z,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          vz: randRange(S, i, 47, 10, 40),
          g: GRAVITY,
          bounce: 0.3,
        }),
      };
    }),
  );
}

/** 12 light motes drifting up and off, plus 5 delayed glints round the ring. */
export function motesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const motes = Array.from({ length: 12 }, (_, i) => {
    const a = -Math.PI / 2 + randRange(S, i, 51, -1.4, 1.4);
    const v = randRange(S, i, 52, 35, 110);
    return {
      i,
      a,
      v,
      life: randRange(S, i, 53, 0.35, 0.7),
      delay: randRange(S, i, 54, 0, 0.05),
      color: [RAMP[6], RAMP[5], RAMP[5]][Math.min(2, Math.floor(rand(S, i, 55) * 3))],
    };
  });
  const glints = Array.from({ length: 5 }, (_, i) => ({
    i,
    a: rand(S, i, 56) * TAU,
    d: randRange(S, i, 57, 14, 34),
    delay: randRange(S, i, 58, 0.08, 0.32),
    life: randRange(S, i, 59, 0.22, 0.38),
    size: randRange(S, i, 60, 1.6, 3),
    color: rand(S, i, 61) > 0.5 ? RAMP[6] : WHITE,
  }));
  return Object.freeze({ motes: Object.freeze(motes), glints: Object.freeze(glints) });
}

// ---- drawing: pre-hit charge glint --------------------------------------------------------------
/** The crit winds up: a white ring collapsing into the contact point plus four chase glints. */
function drawPreHit(ctx, project, t, cap, facing, seed) {
  const k = clamp(t / HIT);
  const p = projectWorld(project, cap.hit);
  const S = sanitizeSeed(seed, defaultSeed);
  const r = 3 + 9 * (1 - k);
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * TAU + k * 1.6;
    px(ctx, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r * 0.85, i % 2 ? RAMP[6] : RAMP[7], 0.35 + 0.45 * k);
  }
  for (let i = 0; i < 4; i += 1) {
    const a = rand(S, i, 71) * TAU + k * 3;
    const d = 6 + 16 * (1 - k);
    linePx(ctx, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d * 0.8, p.x + Math.cos(a) * (r + 1), p.y + Math.sin(a) * (r + 1) * 0.8, RAMP[6], 0.3 + 0.4 * k);
  }
  sparkle(ctx, p.x, p.y, Math.round(1 + 2 * k), WHITE, RAMP[6], 0.5 + 0.45 * k);
  disc(ctx, p.x, p.y, 1 + 2 * k, WHITE, 0.6 * k);
}

// ---- drawing: star, ring, flare -----------------------------------------------------------------
/** One tapered star spike pass (upstream star pass). */
function starRay(ctx, cx, cy, angle, len, halfW, color, alpha, endFrac = 1) {
  if (len <= 0.5 || alpha <= 0.02) return;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  for (let d = 0; d <= len * endFrac; d += 1) {
    const u = d / len;
    const hw = halfW * Math.pow(1 - u, 1.6) * Math.min(1, 0.5 + d / 3);
    px(ctx, cx + ca * d, cy + sa * d, color, alpha);
    if (hw > 0.45) {
      for (let o = 1; o <= hw; o += 1) {
        px(ctx, cx + ca * d - sa * o, cy + sa * d + ca * o, color, alpha);
        px(ctx, cx + ca * d + sa * o, cy + sa * d - ca * o, color, alpha);
      }
    }
  }
}

/** The starburst: three passes (rim / body+inner / hot core) with the upstream key-frame scale and thickness. */
function drawStar(ctx, project, t, cap, facing, seed) {
  const age = t - HIT;
  const stage = starStage(age);
  if (!stage) return;
  const p = projectWorld(project, cap.hit);
  const aim = projectAngle(project, cap.hit, { x: facing.x, y: facing.y, z: 0 });
  const spikes = spikesOf(seed);
  const fadeIn = Math.min(1, age / 0.006);
  for (let pass = 0; pass < 3; pass += 1) {
    for (const spike of spikes) {
      const len = spike.len * stage.scale;
      const halfW = spike.halfW * stage.thick;
      const width = pass === 0 ? halfW + 0.8 : pass === 1 ? halfW : halfW * 0.45;
      const endFrac = pass === 2 ? 0.55 : 1;
      const color = RAMP[stage.colors[Math.min(3, pass)]];
      starRay(ctx, p.x, p.y, aim + spike.rel, len, width, color, (pass === 0 ? 0.92 : 0.9) * stage.alpha * fadeIn, endFrac);
    }
  }
  // the hot heart (upstream heart 2.6)
  const heart = 2.6 * Math.sqrt(stage.thick) * Math.sqrt(stage.scale);
  disc(ctx, p.x, p.y, heart + 0.8, RAMP[stage.colors[2]], stage.alpha);
  disc(ctx, p.x, p.y, heart, RAMP[stage.colors[3]], stage.alpha);
  glowPx(ctx, p.x, p.y, 12 + 8 * stage.scale, RAMP[5], 0.4 * stage.alpha);
  glowPx(ctx, p.x, p.y, 6, WHITE, 0.5 * stage.alpha);
}

/** The ring that swells off the star and breaks into flying arcs (upstream brokenRing). */
function drawBrokenRing(ctx, project, t, cap, facing, seed) {
  const state = ringState(t - HIT);
  if (!state.alive) return;
  const p = projectWorld(project, cap.hit);
  const aim = projectAngle(project, cap.hit, { x: facing.x, y: facing.y, z: 0 });
  const ux = Math.cos(aim);
  const uy = Math.sin(aim);
  const vx = -uy;
  const vy = ux;
  const squash = 0.82;
  const outer = RAMP[state.ramp];
  const inner = RAMP[Math.max(2, state.ramp - 2)];
  const k = state.u < 0.6 ? 1 : (1 - state.u) / 0.4;
  const segments = ringSegments(seed);
  const full = TAU / segments.length;
  for (const seg of segments) {
    const span = full * (1 - seg.gap * state.brk) + 0.02;
    const radius = state.radius * (1 + seg.dr * state.brk);
    const m = Math.max(6, Math.ceil(radius * span * 1.6));
    for (let j = 0; j <= m; j += 1) {
      const u = j / m;
      const ang = seg.a + (u - 0.5) * span;
      const thick = Math.max(0.5, state.thickness * seg.w * (1 - state.brk * Math.pow(Math.abs(2 * u - 1), 1.6)));
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      for (let o = -thick / 2; o <= thick / 2 + 0.01; o += 0.5) {
        const rr = radius + o;
        px(ctx, p.x + (ux * ca + vx * sa * squash) * rr, p.y + (uy * ca + vy * sa * squash) * rr, o > -0.26 ? outer : inner, k);
      }
    }
  }
  // a soft glow riding the whole ring while it is still hot
  if (state.u < 0.6) {
    const glow = 0.16 * Math.pow(1 - state.u / 0.6, 2);
    for (let i = 0; i < 28; i += 1) {
      const ang = (i / 28) * TAU;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      glowPx(ctx, p.x + (ux * ca + vx * sa * squash) * state.radius, p.y + (uy * ca + vy * sa * squash) * state.radius, 4, RAMP[5], glow);
    }
  }
}

/** The lens flare: a long streak along the projected blow, a shorter cross, on a bed of light. */
function drawFlare(ctx, project, t, cap, facing) {
  const age = t - HIT;
  const L = flareLength(age);
  if (L <= 0.5) return;
  const p = projectWorld(project, cap.hit);
  const aim = projectAngle(project, cap.hit, { x: facing.x, y: facing.y, z: 0 });
  const f = 1 - L / 64;
  const k = 1 - f;
  const axes = [
    [Math.cos(aim), Math.sin(aim), L],
    [Math.cos(aim + Math.PI / 2), Math.sin(aim + Math.PI / 2), L * 0.45],
    [Math.cos(aim + Math.PI / 4), Math.sin(aim + Math.PI / 4), L * 0.16],
    [Math.cos(aim - Math.PI / 4), Math.sin(aim - Math.PI / 4), L * 0.16],
  ];
  axes.forEach(([dx, dy, len], axisIndex) => {
    for (const s of [-1, 1]) {
      for (let d = 1; d <= len; d += 1) {
        const u = d / len;
        const a = u < 0.7 ? 1 : k * (1.6 - u);
        px(ctx, p.x + s * dx * d, p.y + s * dy * d, u < 0.35 ? WHITE : u < 0.7 ? RAMP[6] : RAMP[5], a * 0.85);
        // the long level streak also has a one-pixel-thick hot edge (upstream flare's extra dots)
        if (axisIndex === 0 && u < 0.42) {
          for (const e of [-1, 1]) px(ctx, p.x + s * dx * d, p.y + s * dy * d + e, u < 0.2 ? RAMP[6] : RAMP[5], u < 0.3 ? 0.9 : k * 0.7);
        }
      }
    }
  });
  glowPx(ctx, p.x, p.y, 18 + (38 * L) / 64, RAMP[5], 0.3 * k);
  glowPx(ctx, p.x, p.y, 8, WHITE, 0.35 * k);
}

/** The big light bloom as the star collapses (upstream lights) + initial white pop. */
function drawBloom(ctx, project, t, cap) {
  const age = t - HIT;
  if (age < 0 || age > 0.42) return;
  const p = projectWorld(project, cap.hit);
  const pop = Math.exp(-age / 0.05);
  if (pop > 0.02) {
    glowPx(ctx, p.x, p.y, 44 * pop + 10, RAMP[5], 0.4 * pop);
    glowPx(ctx, p.x, p.y, 14, WHITE, 0.55 * pop);
  }
  const bloom = 1 - smooth(0.04, 0.34, age);
  if (bloom > 0.02) {
    glowPx(ctx, p.x, p.y, 24 + 20 * bloom, RAMP[4], 0.18 * bloom);
    glowPx(ctx, p.x, p.y, 10, RAMP[5], 0.22 * bloom);
  }
}

// ---- drawing: sparks (streaks), motes/glints, shards --------------------------------------------
/** Streaking sparks + rising motes + delayed ring glints. */
function drawSparksAndMotes(ctx, project, t, cap, seed, sparks) {
  const fade = 1 - smooth(DURATION - 0.3, DURATION - 0.06, t);
  if (fade <= 0.02) return;
  for (const spec of sparks) {
    const age = t - spec.spawnT;
    if (age < spec.delay || age > spec.life) continue;
    const pos = spec.groundAt(t);
    const z = spec.zAt(t);
    const prevPos = spec.groundAt(t - 0.026);
    const prevZ = spec.zAt(t - 0.026);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    const q = projectWorld(project, { x: prevPos.x, y: prevPos.y, z: prevZ });
    const u = clamp(age / spec.life);
    const color = u < 0.25 ? WHITE : u < 0.5 ? RAMP[6] : u < 0.72 ? RAMP[5] : u < 0.88 ? RAMP[4] : RAMP[2];
    linePx(ctx, q.x, q.y, p.x, p.y, color, (1 - u * u) * fade);
    if (u < 0.4) glowPx(ctx, p.x, p.y, 4 + 3 * (1 - u), RAMP[5], 0.14 * (1 - u) * fade);
  }
  // motes drift up off the hit point
  for (const mote of motesOf(seed).motes) {
    const age = t - HIT - mote.delay;
    if (age <= 0 || age > mote.life) continue;
    const u = age / mote.life;
    const world = {
      x: cap.hit.x + Math.cos(mote.a) * mote.v * age * 0.5,
      y: cap.hit.y + Math.sin(mote.a) * mote.v * age * 0.5,
      z: cap.hit.z + mote.v * age,
    };
    const p = projectWorld(project, world);
    px(ctx, p.x, p.y, u < 0.5 ? mote.color : RAMP[5], (1 - u) * 0.8 * fade);
    if (u < 0.4) glowPx(ctx, p.x, p.y, 3, mote.color, 0.12 * (1 - u));
  }
  // delayed glints popping round the ring
  for (const glint of motesOf(seed).glints) {
    const age = t - HIT - glint.delay;
    if (age <= 0 || age > glint.life) continue;
    const u = age / glint.life;
    const world = { x: cap.hit.x + Math.cos(glint.a) * glint.d, y: cap.hit.y + Math.sin(glint.a) * glint.d, z: cap.hit.z + Math.sin(glint.a) * glint.d * 0.3 };
    const p = projectWorld(project, world);
    sparkle(ctx, p.x, p.y, Math.round(glint.size * (1 - u * 0.6)), glint.color, RAMP[6], (1 - u) * fade);
  }
}

/** One shard: a tumbling bright splinter (airborne) or a resting fragment with a lit facet. */
function drawShard(ctx, project, t, spec) {
  if (t < spec.spawnT) return;
  const fade = tailFade(t);
  if (fade <= 0.02) return;
  const pos = spec.groundAt(t);
  const z = spec.zAt(t);
  const p = projectWorld(project, { x: pos.x, y: pos.y, z });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const size = spec.size;
  if (z > 0.8) {
    const ang = spec.spin + spec.spinV * (t - spec.spawnT);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const len = Math.max(2, Math.round(size));
    for (let d = 0; d <= len; d += 1) {
      px(ctx, X + ca * d, Y + sa * d, d < len * 0.5 ? WHITE : spec.color, fade);
      px(ctx, X - ca * d, Y - sa * d, spec.color, fade * 0.8);
    }
    const prev = projectWorld(project, { x: pos.x - spec.vx * 0.02, y: pos.y - spec.vy * 0.02, z: Math.max(0, z + spec.vz * 0.02) });
    px(ctx, prev.x, prev.y, spec.color, fade * 0.3);
  } else {
    style(ctx, SOOT[0], fade);
    ctx.fillRect(X - 1, Y, 3, 1);
    style(ctx, spec.color, fade);
    ctx.fillRect(X - 1, Y - 1, 2, 1);
    style(ctx, WHITE, fade * 0.8);
    ctx.fillRect(X, Y - 1, 1, 1);
  }
  if (t >= spec.firstLandT && t < spec.firstLandT + 0.3) {
    const aa = t - spec.firstLandT;
    const k = 1 - aa / 0.3;
    const q = projectWorld(project, { x: pos.x, y: pos.y, z: 0.6 + aa * 4 });
    ellipseFill(ctx, q.x, q.y, 1.5 + aa * 7, (1.5 + aa * 7) * 0.7, RAMP[6], 0.28 * k * fade);
  }
}

// ---- drawing: ground ring + scorch --------------------------------------------------------------
/** Ground layer: shock ring + scorch + rising embers under the captured target feet. */
function drawGround(ctx, project, t, feet, facing, seed) {
  if (t < HIT) return;
  const age = t - HIT;
  const fade = 1 - smooth(DURATION - 0.18, DURATION - 0.02, t);
  if (fade <= 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  // shock ring racing out along the floor
  if (age < 0.5) {
    const u = clamp(age / 0.5);
    const r = 5 + 40 * ease.outCubic(u);
    groundRing(ctx, project, feet, { radius: r, color: RAMP[4], alpha: (1 - u) * 0.9, thickness: 2 });
    groundRing(ctx, project, feet, { radius: r * 0.8, color: RAMP[6], alpha: (1 - u) * 0.45 });
  }
  // scorch + dust under the feet, cooling and fading toward the end
  const heat = 1 - smooth(0.05, 0.75, age);
  groundDisc(ctx, project, feet, 11, {
    step: 1,
    alphaAt: (d) => (0.3 * (1 - d) + 0.1) * fade,
    colorAt: (d, wx, wy) => {
      const n = rand(S, Math.round(wx * 3), Math.round(wy * 3), 71);
      if (heat > 0.5 && n > 0.86) return RAMP[3];
      return n > 0.6 ? SOOT[1] : SOOT[2];
    },
  });
  // low dust rolling off the floor
  if (age < 0.7) {
    const u = clamp(age / 0.7);
    groundDisc(ctx, project, feet, 6 + 16 * ease.outCubic(u), {
      step: 2,
      alphaAt: (d) => 0.2 * (1 - u) * (1 - d * 0.6),
      colorAt: (d, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 72) > 0.5 ? SOOT[3] : SOOT[2]),
    });
  }
  // embers rising off the scorch until the very end
  if (fade > 0.02) {
    for (let i = 0; i < 8; i += 1) {
      const life = randRange(S, i, 73, 0.5, 0.85);
      const t0 = 0.1 + rand(S, i, 74) * 0.45;
      const a = age - t0;
      if (a <= 0 || a > life) continue;
      const u = a / life;
      const wx = feet.x + randRange(S, i, 75, -7, 7);
      const wy = feet.y + randRange(S, i, 76, -5, 5);
      const wz = 0.6 + a * (9 + i * 1.6);
      const p = projectWorld(project, { x: wx, y: wy, z: wz });
      px(ctx, p.x, p.y, u < 0.4 ? RAMP[5] : u < 0.7 ? RAMP[3] : SOOT[3], (1 - u) * 0.85 * fade);
    }
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {Array} oblique draw items
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalize(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const cap = hitCapture(resolveAnchor, facing);
  const hitGround = { x: cap.hit.x, y: cap.hit.y };
  const feetGround = { x: cap.targetFeet.x, y: cap.targetFeet.y };
  const sparks = sparksOf(resolveAnchor, facing, seed);
  const items = [];

  // ---- ground layer: shock ring + scorch + embers (captured target feet) ------------------------
  items.push({
    id: "crit-ground",
    layer: "ground",
    groundPoint: feetGround,
    capture: "target.feet@0.03",
    draw(ctx, project) {
      drawGround(ctx, project, time, cap.targetFeet, facing, seed);
    },
  });

  // ---- pre-hit: the crit charge collapsing into the contact point ------------------------------
  if (time < HIT) {
    items.push({
      id: "crit-preimpact",
      layer: "world",
      groundPoint: hitGround,
      capture: "target.hit@0.03",
      draw(ctx, project) {
        drawPreHit(ctx, project, time, cap, facing, seed);
      },
    });
  }

  // ---- world layer: the hit itself -------------------------------------------------------------
  if (time >= HIT) {
    if (time < HIT + 0.45) {
      items.push({
        id: "crit-burst",
        layer: "world",
        groundPoint: hitGround,
        actor: "target",
        relativeOrder: 1,
        hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
        capture: "target.hit@0.03",
        draw(ctx, project) {
          drawBloom(ctx, project, time, cap);
          drawStar(ctx, project, time, cap, facing, seed);
          drawFlare(ctx, project, time, cap, facing);
        },
      });
    }
    if (ringState(time - HIT).alive) {
      items.push({
        id: "crit-ring",
        layer: "world",
        groundPoint: hitGround,
        hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
        capture: "target.hit@0.03",
        draw(ctx, project) {
          drawBrokenRing(ctx, project, time, cap, facing, seed);
        },
      });
    }
    if (time < HIT + 0.75) {
      items.push({
        id: "crit-sparks",
        layer: "world",
        groundPoint: hitGround,
        hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
        draw(ctx, project) {
          drawSparksAndMotes(ctx, project, time, cap, seed, sparks);
        },
      });
    }
  }
  for (const spec of shardsOf(resolveAnchor, facing, seed)) {
    if (time < spec.spawnT) continue;
    const pos = spec.groundAt(time);
    items.push({
      id: `crit-shard-${spec.i}`,
      layer: "world",
      groundPoint: { x: pos.x, y: pos.y },
      debris: true,
      draw(ctx, project) {
        drawShard(ctx, project, time, spec);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx impacts/crit-hit, MIT) for the horizontal reference canvas. */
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

// ---- telemetry / acceptance hooks ---------------------------------------------------------------
/** Test/telemetry state: committed anchors, star/ring/flare/debris at time t. */
export function stateAt({ resolveAnchor, t, facing = EAST, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = normalize(facing);
  const cap = hitCapture(resolveAnchor, f);
  const age = time - HIT;
  const stage = starStage(age);
  const ring = ringState(age);
  return {
    t: time,
    phase: phaseAt(time),
    age,
    hit: { ...cap.hit },
    targetFeet: { ...cap.targetFeet },
    hitGround: { x: cap.hit.x, y: cap.hit.y },
    star: stage,
    ring,
    flareLength: flareLength(age),
    shockRadius: shockRadius(age),
    debris: shardsOf(resolveAnchor, f, seed).map((spec) => ({ i: spec.i, z: spec.zAt(time), landT: spec.landT, peakZ: spec.peakZ, rest: { ...spec.rest } })),
  };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    hit: HIT,
    duration: DURATION,
    starLife: STAR_LIFE,
    ringStart: RING_T0,
    ringLife: RING_LIFE,
    flareStart: FLARE_T0,
    flareLife: FLARE_LIFE,
    gap: GAP,
    knockback: KNOCKBACK,
    gravity: GRAVITY,
    sparkCount: 36,
    shardCount: 10,
    spikeCount: 14,
    ringSegments: 7,
  }),
  starKeys: KEYS,
  targetMoveAt,
  hitCapture,
  phaseAt,
  stateAt,
  starStage,
  ringState,
  shockRadius,
  flareLength,
  spikesOf,
  ringSegments,
  sparksOf,
  shardsOf,
  motesOf,
  ballistic,
  /** Mean forward component (dot with facing) of the spark velocities: the spray streaks along the blow, so > 0. */
  sparkConeMean(resolveAnchor, facing = EAST, seed = defaultSeed) {
    const f = normalize(facing);
    const specs = sparksOf(resolveAnchor, f, seed);
    return specs.reduce((sum, spec) => sum + (spec.vx * f.x + spec.vy * f.y), 0) / specs.length;
  },
  positions(t, facing = EAST) {
    return { caster: { x: START.x, y: START.y, z: 0 }, target: targetMoveAt(t, { facing }) };
  },
});