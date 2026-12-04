// Sample — pixelfx impacts/bullet-impact, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/impacts/bullet-impact.js` at 5294518c (MIT; byte-identical vendored copy
// under ../vendor/pixelfx/src/fx/impacts/, provenance there). Original beats kept: the bullet slams into a wall and
// throws a hot half-star (open away from the wall) round a white-hot pock mark, sparks spray back in a cone, a puff
// of grit and a wisp of smoke drift off, wall chips tumble down and bounce once, and the pock mark cools through
// white/yellow/orange to a dark soot rim while three short cracks cool with it. Upstream meta.duration 1.40 s,
// unchanged (30 fps).
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * an impacts/ effect is a *hit*, so the wall is represented by the target's chest anchor captured once at the
//     upstream creation beat: `hit = resolveAnchor("target", "hit", 0.03)`. The target is staged GAP = 28 world
//     units in front of the caster along the selected ground facing (the built-in target stands 152 units away) and
//     is shoved 4 units along that facing after the hit;
//   * the wall's outward normal is the *opposite* of the blow: the bullet comes in along `facing` and bounces back
//     along `-facing`. The half-star, the spray cone, the half ring and the drifting grit are all built in screen
//     space at the projected hit point but oriented by the *projected* outward direction, so the open side always
//     faces the shooter and the whole read rotates for the eight facings;
//   * sparks and chips are real world-space bodies: sparks are closed-form ballistics that bounce once on the floor,
//     chips tumble from chest height, bounce and settle (each chip is its own world item so the depth sort is the
//     host's), and every one of them draws its landing puff;
//   * the pock mark lives on the surface (camera-facing, attached to the target's depth slot +1) and cools through
//     the upstream ramp to soot; the low sand puff and the floor grit are ground-layer items anchored on the
//     target's feet captured at the same fixed beat;
//   * the last 0.03 s before the hit show the incoming tracer streak (a world-space line entering the wall), so the
//     one-shot has a readable pre-hit frame instead of an empty one.
//
// Determinism: pure frame function of (t, seed, facing, resolveAnchor); hash random only, no module state.

import { TAU, clamp, ease, fitPalette, mixHex, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, groundDisc, linePx, projectWorld, px, sparkle, style, worldLine } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/impacts/bullet-impact.js";

export const id = "bullet-impact";
export const name = "子弹命中";
export const referenceEffectId = "pixelfx:impacts/bullet-impact";
export const duration = 1.4; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 6; // upstream options.seed
export const description =
  "子弹命中墙面：0.03s 白热半星在受击点炸开（开口朝射手），向后喷锥形火花、砂尘与弹孔碎屑；碎屑带高度弹跳落地，弹孔经白→黄→橙冷却成焦痕直到 1.4s。";

export const keyframes = Object.freeze([
  { t: 0, label: "起手（弹道曳光接近）" },
  { t: 0.03, label: "命中墙面（受击点定帧）" },
  { t: 0.06, label: "白热半星 / 火花锥" },
  { t: 0.16, label: "半星展开 / 碎屑弹起" },
  { t: 0.3, label: "砂尘漂散 / 弹孔冷却" },
  { t: 0.62, label: "碎屑落地弹跳" },
  { t: 1.3, label: "弹孔焦痕收尾" },
]);

// ---- timeline -----------------------------------------------------------------------------------
const HIT = 0.03; // upstream creation beat: the bullet lands on the first frames
const DURATION = 1.4;
const STAR_END = 0.07; // hot star frames (upstream: full star until 0.03, thinner until 0.06)
const HALF_RING_LIFE = 0.18; // upstream: (t - 0.03) / 0.18
const POCK_COOL = 0.9; // upstream heatAt: 1 - t / 0.9
const POCK_FADE0 = 0.95; // upstream fade = 1 - smooth(D - 0.45, D - 0.1, t) -> 0.95 / 1.30
const POCK_FADE1 = 1.3;
const GAP = 28; // melee staging: target stands this far ahead of the caster along the facing
const KNOCKBACK = 4; // a rifle round only rocks the target back
const GRAVITY = 300; // world units / s^2 for sparks and chips
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot (BATCH1 contract section 5)
const EAST = Object.freeze({ x: 1, y: 0 });

// ---- palette ------------------------------------------------------------------------------------
const RAMP = fitPalette(["#4a1712", "#c9281f", "#f2561d", "#ff8a2a", "#ffe26b", "#fff3a6", "#ffffff"], 7);
const STONE = Object.freeze({ light: "#7f71a7", body: "#5b5079", shade: "#3a334d", dust: "#796d92", lip: "#9b8cc3" });
const SOOT = "#0d0a12";
const WHITE = "#ffffff";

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
  const shoved = KNOCKBACK * smooth(HIT, HIT + 0.26, time);
  const reach = GAP + shoved;
  return { x: START.x + f.x * reach, y: START.y + f.y * reach, z: 0 };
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
/** Everything the shot commits to, queried once at the upstream creation beat (0.03 s). */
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
  if (t < HIT + STAR_END) return "flash";
  if (t < HIT + HALF_RING_LIFE) return "burst";
  if (t < HIT + 0.55) return "cool";
  if (t < DURATION) return "settle";
  return "done";
}

/** Screen-space radius of the expanding half ring at age = t - HIT (0 outside its life). */
export function shockRadius(age) {
  if (!(age >= 0) || age >= HALF_RING_LIFE) return 0;
  return 5 + 18 * ease.outCubic(clamp(age / HALF_RING_LIFE));
}

/** Pock-mark heat 0..1 (upstream heatAt) and its end-of-shot alpha fade. */
export function pockHeat(age) {
  if (!(age >= 0)) return 0;
  return Math.pow(clamp(1 - age / POCK_COOL), 1.3);
}
export function pockFade(age) {
  if (!(age >= 0)) return 0;
  return 1 - smooth(POCK_FADE0, POCK_FADE1, age);
}

/** Where the incoming tracer's head is at time t (world space): enters the captured wall point at HIT. */
export function tracerAt(t, cap, facing = EAST) {
  const p = clamp(t / HIT);
  const f = normalize(facing);
  const back = 46;
  return {
    p,
    head: { x: cap.hit.x - f.x * back * (1 - p), y: cap.hit.y - f.y * back * (1 - p), z: cap.hit.z + 1.6 * (1 - p) },
    tail: { x: cap.hit.x - f.x * (back * (1 - p) + 26), y: cap.hit.y - f.y * (back * (1 - p) + 26), z: cap.hit.z + 1.6 * (1 - p) },
  };
}

// ---- closed-form ballistics ---------------------------------------------------------------------
/**
 * A world-space ballistic body: real z(t) parabola, one floor bounce (restitution `bounce`), then a rest pose at
 * z = 0. The ground path freezes on the last landing. All bodies of the sample use the same shape.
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
 * The nine half-star spikes, in the local frame where rel = 0 points *out of the wall* (toward the shooter).
 * Spikes aimed back into the wall (cos(rel) < -0.2) are clipped to 30 % like the upstream `s.len *= 0.3`, spikes
 * aimed along the bounce get the upstream forward bias (fwd 1.8, back 0.4).
 */
export function spikesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Object.freeze(
    Array.from({ length: 9 }, (_, i) => {
      const rel = (i / 9) * TAU + randRange(S, i, 11, -0.18, 0.18);
      const cb = Math.cos(rel);
      const baseLen = randRange(S, i, 12, 7, 10.5);
      const biased = baseLen * (1 + 1.8 * Math.pow(Math.max(0, cb), 3) + 0.4 * Math.pow(Math.max(0, -cb), 3));
      const wallward = cb < -0.2;
      return {
        i,
        rel,
        baseLen,
        len: wallward ? biased * 0.3 : biased,
        halfW: randRange(S, i, 13, 1.6, 2.1),
        wallward,
      };
    }),
  );
}

/** 18 sparks sprayed back off the wall: closed-form ballistic with one floor bounce. */
export function sparksOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalize(facing);
  const cap = hitCapture(resolveAnchor, f);
  const back = Math.atan2(-f.y, -f.x); // outward normal: back toward the shooter
  return Object.freeze(
    Array.from({ length: 18 }, (_, i) => {
      const a = back + randRange(S, i, 31, -0.8, 0.8);
      const v = randRange(S, i, 32, 150, 380);
      return {
        i,
        a,
        life: randRange(S, i, 33, 0.22, 0.42),
        delay: i > 13 ? randRange(S, i, 34, 0.01, 0.04) : 0,
        ...ballistic({
          spawnT: HIT,
          x0: cap.hit.x,
          y0: cap.hit.y,
          z0: cap.hit.z,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          vz: randRange(S, i, 35, 20, 95),
          g: GRAVITY,
          bounce: 0.4,
        }),
      };
    }),
  );
}

/** 8 wall chips: stone colours from the upstream `stone("#5b5079")`, bounce once and settle. */
export function chipsOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalize(facing);
  const cap = hitCapture(resolveAnchor, f);
  const back = Math.atan2(-f.y, -f.x);
  const colors = [STONE.light, STONE.body, STONE.body, STONE.lip];
  return Object.freeze(
    Array.from({ length: 8 }, (_, i) => {
      const a = back + randRange(S, i, 41, -0.8, 0.6);
      const v = randRange(S, i, 42, 20, 60);
      return {
        i,
        color: colors[Math.min(colors.length - 1, Math.floor(rand(S, i, 43) * colors.length))],
        size: i < 3 ? 2 : 1,
        ...ballistic({
          spawnT: HIT,
          x0: cap.hit.x,
          y0: cap.hit.y,
          z0: cap.hit.z + randRange(S, i, 44, -1, 1),
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          vz: randRange(S, i, 45, 10, 70),
          g: GRAVITY,
          bounce: 0.28,
        }),
      };
    }),
  );
}

/** 9 grit-dust puffs + one smoke wisp drifting back off the wall face. `spread` is the sideways angle off the
 *  outward normal (resolved in the world ground plane at draw time, so the dust rotates with the facing). */
export function dustOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let i = 0; i < 9; i += 1) {
    list.push({
      i,
      smoke: false,
      spread: randRange(S, i, 51, -1.1, 1.1),
      v: randRange(S, i, 52, 15, 60),
      r: randRange(S, i, 53, 1.2, 2.3),
      life: randRange(S, i, 54, 0.3, 0.55),
      t0: HIT + randRange(S, i, 55, 0, 0.04),
      lift: randRange(S, i, 56, 2, 8),
      color: rand(S, i, 57) > 0.5 ? STONE.dust : mixHex(STONE.dust, WHITE, 0.25),
    });
  }
  list.push({
    i: 9,
    smoke: true,
    spread: randRange(S, 9, 58, -0.3, 0.3),
    v: randRange(S, 9, 59, 4, 10),
    r: randRange(S, 9, 60, 1.8, 2.4),
    life: randRange(S, 9, 61, 0.8, 1.2),
    t0: HIT + 0.05,
    lift: randRange(S, 9, 62, 16, 28),
    color: STONE.dust,
  });
  return Object.freeze(list);
}

// ---- drawing: pre-hit tracer --------------------------------------------------------------------
/** The incoming tracer: a hot world-space streak that reaches the captured wall point exactly at HIT. */
function drawTracer(ctx, project, t, cap, facing) {
  const { head, tail } = tracerAt(t, cap, facing);
  const k = 0.5 + 0.5 * clamp(t / HIT);
  worldLine(ctx, project, tail, head, RAMP[4], 0.45 * k, 0.6);
  worldLine(ctx, project, { ...tail, z: tail.z + 0.2 }, { ...head, z: head.z + 0.2 }, RAMP[5], 0.75 * k, 0.6);
  const p = projectWorld(project, head);
  glowPx(ctx, p.x, p.y, 8 + 5 * k, RAMP[4], 0.55 * k);
  disc(ctx, p.x, p.y, 1.8, WHITE, 0.95 * k);
  sparkle(ctx, p.x, p.y, 2, WHITE, RAMP[5], 0.6 * k);
}

// ---- drawing: half star, half ring, glows -------------------------------------------------------
/** A tapered screen-space ray (upstream star pass): fat at the root, a hair at the tip. */
function starRay(ctx, cx, cy, angle, len, halfW, color, alpha, startFrac = 0, endFrac = 1) {
  if (len <= 0.5 || alpha <= 0.02) return;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  for (let d = Math.max(0, startFrac * len); d <= len * endFrac; d += 1) {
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

/** The comic half star: three passes (rim / body / hot core) around the white-hot heart. */
function drawHalfStar(ctx, project, t, cap, facing, seed) {
  const age = t - HIT;
  if (age < 0 || age >= STAR_END + 0.02) return;
  const p = projectWorld(project, cap.hit);
  const aim = projectAngle(project, cap.hit, { x: -facing.x, y: -facing.y, z: 0 }); // outward normal
  const late = age >= 0.06; // second upstream star frame (thinner, longer, more orange)
  const sc = late ? 1.25 : 1;
  const th = late ? 0.55 : 1;
  const fade = 1 - smooth(STAR_END - 0.01, STAR_END + 0.02, age);
  const spikes = spikesOf(seed);
  for (let pass = 0; pass < 3; pass += 1) {
    const color = pass === 0 ? RAMP[2] : pass === 1 ? (late ? RAMP[4] : RAMP[5]) : WHITE;
    for (const spike of spikes) {
      const len = spike.len * sc;
      const halfW = spike.halfW * th;
      const width = pass === 0 ? halfW + 0.8 : pass === 1 ? halfW : halfW * 0.45;
      const endFrac = pass === 2 ? 0.55 : 1;
      starRay(ctx, p.x, p.y, aim + spike.rel, len, width, color, (pass === 0 ? 0.9 : 1) * fade, 0, endFrac);
    }
  }
  // hot heart
  const heart = (late ? 2.2 : 2.6) * Math.sqrt(th);
  disc(ctx, p.x, p.y, heart + 0.8, late ? RAMP[5] : RAMP[6], 0.95 * fade);
  disc(ctx, p.x, p.y, heart, WHITE, fade);
  glowPx(ctx, p.x, p.y, 13 + 8 * (late ? 0 : 1), RAMP[5], 0.5 * fade);
  glowPx(ctx, p.x, p.y, 6, WHITE, 0.55 * fade);
  // the light grazing the wall's face: a world-space line along the surface at the hit height
  const right = { x: -facing.y * 16, y: facing.x * 16 };
  worldLine(ctx, project, { x: cap.hit.x - right.x, y: cap.hit.y - right.y, z: cap.hit.z }, { x: cap.hit.x + right.x, y: cap.hit.y + right.y, z: cap.hit.z }, RAMP[4], 0.3 * fade, 0.8);
}

/** The half ring opening away from the wall (upstream open(): cos(a - N) > -0.25). */
function drawHalfRing(ctx, project, t, cap, facing) {
  const age = t - HIT;
  if (age < 0 || age >= HALF_RING_LIFE) return;
  const u = clamp(age / HALF_RING_LIFE);
  const p = projectWorld(project, cap.hit);
  const out = projectAngle(project, cap.hit, { x: -facing.x, y: -facing.y, z: 0 });
  const r = 5 + 18 * ease.outCubic(u);
  const color = u < 0.3 ? RAMP[5] : u < 0.6 ? RAMP[4] : RAMP[3];
  const step = 1.1 / Math.max(4, r);
  for (let g = 0; g < TAU; g += step) {
    if (Math.cos(g - out) <= -0.25) continue;
    px(ctx, p.x + Math.cos(g) * r, p.y + Math.sin(g) * r, color, 1.15 - u);
  }
}

/** The big impact glow + white pop. */
function drawBurstGlow(ctx, project, t, cap, facing, seed) {
  const age = t - HIT;
  if (age < 0 || age > 0.3) return;
  const p = projectWorld(project, cap.hit);
  const pop = Math.exp(-age / 0.045);
  if (pop > 0.02) {
    glowPx(ctx, p.x, p.y, 22 + 8 * pop, RAMP[3], 0.5 * pop);
    glowPx(ctx, p.x, p.y, 9, WHITE, 0.5 * pop);
    const out = projectAngle(project, cap.hit, { x: -facing.x, y: -facing.y, z: 0 });
    const S = sanitizeSeed(seed, defaultSeed);
    for (let i = 0; i < 4; i += 1) {
      const a = out + randRange(S, i, 71, -0.9, 0.9);
      linePx(ctx, p.x, p.y, p.x + Math.cos(a) * (10 + 12 * pop), p.y + Math.sin(a) * (10 + 12 * pop), WHITE, 0.5 * pop);
    }
  }
  // the warm light bouncing off the wall face (upstream lights around the impact)
  const warm = 1 - smooth(0.05, 0.28, age);
  if (warm > 0.02) glowPx(ctx, p.x, p.y, 26 + 10 * warm, RAMP[4], 0.18 * warm);
}

// ---- drawing: pock mark -------------------------------------------------------------------------
/** Ragged hole rim table (upstream): [local x, local y, is-inner-rim]. */
const POCK_RIM = (() => {
  const rim = [];
  for (let y = -2; y <= 2; y += 1) {
    for (let x = 0; x <= 3; x += 1) {
      const d = Math.hypot((x - 1) / 1.6, y / 2.1) + rand(6, x, y) * 0.35; // upstream rand(x, y, o.seed), seed 6
      if (d < 0.75) rim.push([x, y, 0]);
      else if (d < 1.25) rim.push([x, y, 1]);
    }
  }
  return Object.freeze(rim);
})();
/** Three short cracks round the hole (upstream: angles -1.2..1.2, length 2..4.5). */
export function pockCracks(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Object.freeze(
    Array.from({ length: 3 }, (_, i) => {
      const a = randRange(S, i, 81, -1.2, 1.2);
      const len = randRange(S, i, 82, 2, 4.5);
      return { a, inner: 2.2, outer: 2.2 + len };
    }),
  );
}

/** The pock mark: white-hot rim cooling through the ramp to soot, three cooling cracks. */
function drawPock(ctx, project, t, cap, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const fade = pockFade(age);
  if (fade <= 0.01) return;
  const heat = pockHeat(age);
  const p = projectWorld(project, cap.hit);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  // cracks first: they glow while hot and darken to the stone shade
  const crackColor = heat > 0.5 ? RAMP[3] : STONE.shade;
  for (const crack of pockCracks(seed)) {
    const ca = Math.cos(crack.a);
    const sa = Math.sin(crack.a);
    linePx(ctx, X + ca * crack.inner, Y + sa * crack.inner, X + ca * crack.outer, Y + sa * crack.outer, crackColor, fade * (heat > 0.5 ? 1 : 0.85));
  }
  // ragged rim of the hole
  for (const [x, y, kind] of POCK_RIM) {
    const h = heat * (kind ? 0.85 : 1.15);
    const color = kind === 0 && h < 0.75 ? SOOT : h > 0.85 ? WHITE : h > 0.6 ? RAMP[5] : h > 0.4 ? RAMP[4] : h > 0.22 ? RAMP[3] : h > 0.1 ? RAMP[2] : STONE.shade;
    px(ctx, X + x, Y + y, color, fade);
  }
  if (heat > 0) glowPx(ctx, X + 1, Y, 6 + 6 * heat, RAMP[3], 0.5 * heat * fade);
}

// ---- drawing: sparks, chips, dust ---------------------------------------------------------------
/** Trailing streak + head pixel for one spark (world-space positions, projected). */
function drawSparks(ctx, project, t, specs) {
  const fade = tailFade(t);
  for (const spec of specs) {
    const age = t - spec.spawnT;
    if (age < spec.delay || age > spec.life) continue;
    const pos = spec.groundAt(t);
    const z = spec.zAt(t);
    const u = clamp(age / spec.life);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    const prev = spec.groundAt(t - 0.022);
    const pz = spec.zAt(t - 0.022);
    const q = projectWorld(project, { x: prev.x, y: prev.y, z: pz });
    const color = u < 0.35 ? WHITE : u < 0.6 ? RAMP[5] : u < 0.82 ? RAMP[4] : RAMP[3];
    linePx(ctx, q.x, q.y, p.x, p.y, color, (1 - u * u) * fade);
    if (u < 0.5) glowPx(ctx, p.x, p.y, 4 + 3 * (1 - u), RAMP[4], 0.16 * (1 - u) * fade);
  }
}

/** One wall chip: airborne tumbling stone / a resting chip with a lit facet / its landing puff. */
function drawChip(ctx, project, t, spec) {
  if (t < spec.spawnT) return;
  const fade = tailFade(t);
  if (fade <= 0.02) return;
  const pos = spec.groundAt(t);
  const z = spec.zAt(t);
  const p = projectWorld(project, { x: pos.x, y: pos.y, z });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  if (z > 0.8) {
    style(ctx, STONE.shade, fade);
    ctx.fillRect(X - 1, Y - 1, 2, 2);
    style(ctx, spec.color, fade);
    ctx.fillRect(X, Y - 1, 1, 1);
    const prev = projectWorld(project, { x: pos.x - spec.vx * 0.02, y: pos.y - spec.vy * 0.02, z: Math.max(0, z + spec.vz * 0.02) });
    style(ctx, spec.color, fade * 0.35);
    ctx.fillRect(Math.round(prev.x), Math.round(prev.y), 1, 1);
  } else {
    style(ctx, STONE.shade, fade);
    ctx.fillRect(X - spec.size, Y - 1, spec.size * 2 + 1, 2);
    style(ctx, spec.color, fade);
    ctx.fillRect(X - spec.size + 1, Y - 2, spec.size * 2 - 1, 1);
    style(ctx, STONE.light, fade * 0.9);
    ctx.fillRect(X, Y - 2, 1, 1);
  }
  if (t >= spec.firstLandT && t < spec.firstLandT + 0.32) {
    const aa = t - spec.firstLandT;
    const k = 1 - aa / 0.32;
    const q = projectWorld(project, { x: pos.x, y: pos.y, z: 0.6 + aa * 4 });
    ellipseFill(ctx, q.x, q.y, 1.5 + aa * 6, (1.5 + aa * 6) * 0.7, STONE.dust, 0.35 * k * fade);
  }
}

/** Grit dust + smoke wisp drifting back off the wall, drawn camera-facing at their world positions. */
function drawDust(ctx, project, t, cap, facing, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const fade = tailFade(t);
  const f = normalize(facing);
  const back = Math.atan2(-f.y, -f.x); // outward normal in the ground plane
  for (const puff of dustOf(seed)) {
    const aa = t - puff.t0;
    if (aa <= 0 || aa >= puff.life) continue;
    const k = 1 - aa / puff.life;
    const dist = (puff.v / 3) * (1 - Math.exp(-3 * aa));
    const a = back + puff.spread;
    const world = {
      x: cap.hit.x + Math.cos(a) * dist,
      y: cap.hit.y + Math.sin(a) * dist,
      z: cap.hit.z + 2 + puff.lift * aa,
    };
    const p = projectWorld(project, world);
    const size = puff.r * (0.8 + aa * (puff.smoke ? 3.2 : 2.2));
    const alpha = Math.pow(k, 1.15) * Math.min(1, aa / 0.03) * fade * (puff.smoke ? 0.28 : 0.5);
    if (alpha <= 0.02) continue;
    ellipseFill(ctx, p.x, p.y, size, size * 0.78, puff.color, Math.min(1, alpha));
    if (alpha > 0.28) ellipseFill(ctx, p.x - size * 0.24, p.y - size * 0.3, size * 0.55, size * 0.42, mixHex(puff.color, WHITE, 0.35), Math.min(1, alpha * 0.6));
  }
}

// ---- drawing: ground grit ----------------------------------------------------------------------
/** Low sand puff + floor grit under the target's feet (ground layer), kept to the end of the one-shot. */
function drawGroundGrit(ctx, project, t, feet, facing, seed) {
  if (t < HIT) return;
  const age = t - HIT;
  const fade = 1 - smooth(DURATION - 0.2, DURATION - 0.03, t);
  if (fade <= 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const u = clamp(age / 0.34);
  if (u < 1) {
    groundDisc(ctx, project, feet, 4 + 9 * ease.outCubic(u), {
      step: 2,
      alphaAt: (d) => 0.26 * (1 - u) * (1 - d * 0.7),
      colorAt: (d, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 91) > 0.55 ? STONE.dust : STONE.shade),
    });
  }
  // a scuffed sand mark + grit specks, fading with the tail
  groundDisc(ctx, project, feet, 5.5, {
    step: 1,
    alphaAt: (d) => (0.2 * (1 - d) + 0.08) * fade,
    colorAt: (d, wx, wy) => (rand(S, Math.round(wx * 3), Math.round(wy * 3), 92) > 0.6 ? STONE.dust : STONE.shade),
  });
  for (let i = 0; i < 6; i += 1) {
    const a = rand(S, i, 93) * TAU;
    const d = randRange(S, i, 94, 2, 7);
    const p = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
    px(ctx, p.x, p.y, STONE.lip, 0.5 * fade);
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
  const items = [];

  // ---- ground layer: low sand puff + scuff (captured target feet) -------------------------------
  items.push({
    id: "bullet-ground",
    layer: "ground",
    groundPoint: feetGround,
    capture: "target.feet@0.03",
    draw(ctx, project) {
      drawGroundGrit(ctx, project, time, cap.targetFeet, facing, seed);
    },
  });

  // ---- pre-hit: the incoming tracer streak entering the wall ------------------------------------
  if (time < HIT) {
    items.push({
      id: "bullet-tracer",
      layer: "world",
      groundPoint: hitGround,
      capture: "target.hit@0.03",
      draw(ctx, project) {
        drawTracer(ctx, project, time, cap, facing);
      },
    });
  }

  // ---- world layer: the hit itself --------------------------------------------------------------
  if (time >= HIT) {
    // the comic half star / half ring / glow burst only exists for its own window; the pock mark and
    // the wall chips keep going (the pock cools into the soot mark that ends the shot)
    if (time < HIT + 0.3) {
      items.push({
        id: "bullet-burst",
        layer: "world",
        groundPoint: hitGround,
        actor: "target",
        relativeOrder: 1,
        hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
        capture: "target.hit@0.03",
        draw(ctx, project) {
          drawBurstGlow(ctx, project, time, cap, facing, seed);
          drawHalfStar(ctx, project, time, cap, facing, seed);
          drawHalfRing(ctx, project, time, cap, facing);
        },
      });
    }
    items.push({
      id: "bullet-pock",
      layer: "world",
      groundPoint: hitGround,
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
      capture: "target.hit@0.03",
      draw(ctx, project) {
        drawPock(ctx, project, time, cap, seed);
      },
    });
    if (time < HIT + 0.5) {
      items.push({
        id: "bullet-sparks",
        layer: "world",
        groundPoint: hitGround,
        hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
        draw(ctx, project) {
          drawSparks(ctx, project, time, sparksOf(resolveAnchor, facing, seed));
        },
      });
    }
    if (time < HIT + 1.28) {
      items.push({
        id: "bullet-dust",
        layer: "world",
        groundPoint: hitGround,
        draw(ctx, project) {
          drawDust(ctx, project, time, cap, facing, seed);
        },
      });
    }
  }
  for (const spec of chipsOf(resolveAnchor, facing, seed)) {
    if (time < spec.spawnT) continue;
    const pos = spec.groundAt(time);
    items.push({
      id: `bullet-chip-${spec.i}`,
      layer: "world",
      groundPoint: { x: pos.x, y: pos.y },
      debris: true,
      draw(ctx, project) {
        drawChip(ctx, project, time, spec);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx impacts/bullet-impact, MIT) for the horizontal reference canvas. */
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
/** Test/telemetry state: committed anchors, lifecycle stage, ring/pock/debris at time t. */
export function stateAt({ resolveAnchor, t, facing = EAST, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = normalize(facing);
  const cap = hitCapture(resolveAnchor, f);
  const age = time - HIT;
  return {
    t: time,
    phase: phaseAt(time),
    age,
    hit: { ...cap.hit },
    targetFeet: { ...cap.targetFeet },
    hitGround: { x: cap.hit.x, y: cap.hit.y },
    tracer: time < HIT ? tracerAt(time, cap, f) : null,
    shockRadius: shockRadius(age),
    pockHeat: pockHeat(age),
    pockFade: pockFade(age),
    debris: chipsOf(resolveAnchor, f, seed).map((spec) => ({ i: spec.i, z: spec.zAt(time), landT: spec.landT, peakZ: spec.peakZ, rest: { ...spec.rest } })),
  };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    hit: HIT,
    duration: DURATION,
    pre: HIT,
    starEnd: STAR_END,
    halfRingLife: HALF_RING_LIFE,
    pockCool: POCK_COOL,
    pockFade: Object.freeze([POCK_FADE0, POCK_FADE1]),
    gap: GAP,
    knockback: KNOCKBACK,
    gravity: GRAVITY,
    sparkCount: 18,
    chipCount: 8,
  }),
  targetMoveAt,
  hitCapture,
  phaseAt,
  stateAt,
  shockRadius,
  pockHeat,
  pockFade,
  pockCracks,
  spikesOf,
  sparksOf,
  chipsOf,
  dustOf,
  tracerAt,
  ballistic,
  /** Screen-space angle of the projected outward normal (toward the shooter) at the captured hit point. */
  outwardAngle(project, cap, facing = EAST) {
    return projectAngle(project, cap.hit, { x: -facing.x, y: -facing.y, z: 0 });
  },
  /** Mean forward component (dot with facing) of the spark velocities: the cone sprays *back*, so < 0. */
  sparkConeMean(resolveAnchor, facing = EAST, seed = defaultSeed) {
    const f = normalize(facing);
    const specs = sparksOf(resolveAnchor, f, seed);
    return specs.reduce((sum, spec) => sum + (spec.vx * f.x + spec.vy * f.y), 0) / specs.length;
  },
  positions(t, facing = EAST) {
    return { caster: { x: START.x, y: START.y, z: 0 }, target: targetMoveAt(t, { facing }) };
  },
});