// Sample — pixelfx impacts/hit-spark, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/impacts/hit-spark.js` at 5294518c (MIT; byte-identical vendored copy under
// ../vendor/pixelfx/src/fx/impacts/, provenance there). Original beats kept: the everyday hit flashes as a sharp,
// lopsided cross — one long ray along the blow, a stub behind, two unequal arms across, a small glint between them
// — round a crisp white diamond core; the cross reaches further and thins (0 .. 0.058 s), only the long ray lingers
// while its root burns away (0.058 .. 0.092 s), and a cone of sparks plus hot chips are sprayed on along the blow;
// the chips tick off the floor and bounce. Upstream meta.duration 0.50 s, unchanged (30 fps).
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * a hit is committed to the target's chest anchor captured once at the upstream creation beat
//     `resolveAnchor("target", "hit", 0.03)`; the target is staged GAP = 28 world units in front of the caster
//     along the selected facing and is shoved 4 units along that facing after the hit;
//   * the cross is a camera-facing sprite at the projected hit point, rotated to the *projected* blow direction,
//     with the upstream ray table (long 33..37, stub 8..10, arms 15..18 / 10..12, diagonal 5..7) and the upstream
//     three-stage timing; the white diamond core is drawn on the same integer grid;
//   * the sparks and hot chips are real world-space bodies with a real z(t): they are sprayed along the blow,
//     fall under gravity, bounce on the floor and cool chip-by-chip; each chip is its own world item so the depth
//     sort is the host's, and its landing tick is a ground-level speck;
//   * a small expanding shock ring rides out of the contact (air ring, screen space at the projected hit) while the
//     cross is hot;
//   * the last 0.03 s before the hit show the spark coming in from the caster's side, so the first frame of the
//     one-shot is never empty;
//   * ground layer keeps the floor tick marks + a faint soot speck so the very last frame of the 0.5 s sample is
//     still painted.

import { TAU, clamp, ease, fitPalette, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, groundDisc, linePx, projectWorld, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/impacts/hit-spark.js";

export const id = "hit-spark";
export const name = "命中火花";
export const referenceEffectId = "pixelfx:impacts/hit-spark";
export const duration = 0.5; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 4; // upstream options.seed
export const description =
  "日常命中：0.03s 不对称十字闪光（沿打击方向长射线 + 白菱形核心）炸开并逐段收窄，只剩长射线燃烧；火花锥沿打击方向喷射、热屑下落弹地，0.5s 内冷却收尾。";

export const keyframes = Object.freeze([
  { t: 0, label: "起手（火星接近）" },
  { t: 0.03, label: "命中：十字闪光 + 白菱形核心" },
  { t: 0.058, label: "十字收窄 / 长射线点火" },
  { t: 0.092, label: "只剩长射线燃烧" },
  { t: 0.2, label: "火花锥 / 热屑下落" },
  { t: 0.44, label: "热屑落地弹跳收尾" },
]);

// ---- timeline -----------------------------------------------------------------------------------
const HIT = 0.03; // upstream creation beat: the hit lands on the first frames
const DURATION = 0.5;
const STAGE0 = 0.025; // upstream: full cross
const STAGE1 = 0.058; // upstream: reaching further and thinning
const STAGE2 = 0.092; // upstream: only the long ray lingers
const RING_LIFE = 0.16; // small air shock ring
const GAP = 28; // melee staging: target stands this far ahead of the caster along the facing
const KNOCKBACK = 4; // a light hit only nudges the target
const GRAVITY = 420; // world units / s^2 — a snappy hit, so the hot chips tick the floor before 0.5 s
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot (BATCH1 contract section 5)
const EAST = Object.freeze({ x: 1, y: 0 });

// ---- palette ------------------------------------------------------------------------------------
const RAMP = fitPalette(["#4a1712", "#c9281f", "#f2561d", "#ff8a2a", "#ffe26b", "#fff3a6", "#ffffff"], 7);
const SOOT = "#16131c";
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
const tailFade = (t) => clamp((DURATION - t) / 0.06);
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
  const shoved = KNOCKBACK * smooth(HIT, HIT + 0.18, time);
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
/** Everything the hit commits to, queried once at the upstream creation beat (0.03 s). */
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
  if (t < HIT + STAGE0) return "flash";
  if (t < HIT + STAGE1) return "reach";
  if (t < HIT + STAGE2) return "linger";
  if (t < HIT + 0.3) return "cool";
  if (t < DURATION) return "settle";
  return "done";
}

/** Upstream cross stage at age = t - HIT: 0 full cross, 1 reaching/thinning, 2 only the long ray, null after. */
export function crossStage(age) {
  if (!(age >= 0) || age >= STAGE2) return null;
  if (age < STAGE0) return 0;
  if (age < STAGE1) return 1;
  return 2;
}
/** Number of visible rays at age (5 / 5 / 1 / 0), matching the upstream three draw stages. */
export function activeRays(age) {
  const stage = crossStage(age);
  if (stage === null) return 0;
  return stage === 2 ? 1 : 5;
}
/** White diamond core radius at age (upstream 4 -> 3 -> gone). */
export function diamondRadius(age) {
  const stage = crossStage(age);
  if (stage === null || stage === 2) return 0;
  return stage === 0 ? 4 : 3;
}
/** Screen-space radius of the small air shock ring at age (0 outside its life). */
export function shockRadius(age) {
  if (!(age >= 0) || age >= RING_LIFE) return 0;
  return 3 + 14 * ease.outCubic(clamp(age / RING_LIFE));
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
 * The asymmetric cross: one long ray along the blow, a stub behind, a long "up" arm and a shorter "down" arm,
 * plus a small diagonal between them — the upstream ray table in screen space, angles relative to the blow.
 */
export function raysOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const tilt = randRange(S, 0, 11, -0.08, 0.08);
  return Object.freeze([
    Object.freeze({ key: "blow", rel: tilt, len: randRange(S, 1, 12, 33, 37), halfW: 2.2 }),
    Object.freeze({ key: "back", rel: Math.PI + tilt, len: randRange(S, 2, 13, 8, 10), halfW: 2.2 }),
    Object.freeze({ key: "up", rel: -Math.PI / 2 + tilt, len: randRange(S, 3, 14, 15, 18), halfW: 2.6 }),
    Object.freeze({ key: "down", rel: Math.PI / 2 + tilt, len: randRange(S, 4, 15, 10, 12), halfW: 2.3 }),
    Object.freeze({ key: "glint", rel: -Math.PI / 4 + tilt, len: randRange(S, 5, 16, 5, 7), halfW: 1 }),
  ]);
}

/** 9 sparks sprayed along the blow: closed-form ballistics with one floor bounce. */
export function sparksOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalize(facing);
  const cap = hitCapture(resolveAnchor, f);
  const aim = Math.atan2(f.y, f.x);
  return Object.freeze(
    Array.from({ length: 9 }, (_, i) => {
      const a = aim + randRange(S, i, 31, -0.6, 0.6) - 0.15;
      const v = randRange(S, i, 32, 170, 360);
      return {
        i,
        life: randRange(S, i, 33, 0.22, 0.4),
        delay: i > 6 ? randRange(S, i, 34, 0.01, 0.03) : 0,
        ...ballistic({
          spawnT: HIT,
          x0: cap.hit.x,
          y0: cap.hit.y,
          z0: cap.hit.z,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          vz: randRange(S, i, 35, 30, 110),
          bounce: 0.4,
        }),
      };
    }),
  );
}

/** 6 hot chips knocked off: they tumble down, tick the floor and bounce (upstream P.GRIT life 0.35..0.45). */
export function chipsOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalize(facing);
  const cap = hitCapture(resolveAnchor, f);
  const aim = Math.atan2(f.y, f.x);
  const colors = [RAMP[5], RAMP[4], RAMP[4], RAMP[3]];
  return Object.freeze(
    Array.from({ length: 6 }, (_, i) => {
      const a = aim + randRange(S, i, 41, -1.1, 0.5) - 0.3;
      const v = randRange(S, i, 42, 40, 110);
      return {
        i,
        color: colors[Math.min(colors.length - 1, Math.floor(rand(S, i, 43) * colors.length))],
        size: rand(S, i, 44) > 0.6 ? 2 : 1,
        ...ballistic({
          spawnT: HIT,
          x0: cap.hit.x,
          y0: cap.hit.y,
          z0: cap.hit.z,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          vz: randRange(S, i, 45, 16, 34),
          bounce: 0.2,
        }),
      };
    }),
  );
}

// ---- drawing: pre-hit approaching spark ---------------------------------------------------------
/** The incoming spark: a tiny hot streak closing on the captured contact point. */
function drawPreHit(ctx, project, t, cap, facing, seed) {
  const k = clamp(t / HIT);
  const f = normalize(facing);
  const back = 20 * (1 - k) + 2;
  const head = { x: cap.hit.x - f.x * back, y: cap.hit.y - f.y * back, z: cap.hit.z + 1.2 * (1 - k) };
  const tail = { x: head.x - f.x * 8, y: head.y - f.y * 8, z: head.z };
  const p = projectWorld(project, head);
  const q = projectWorld(project, tail);
  linePx(ctx, q.x, q.y, p.x, p.y, RAMP[4], 0.5 + 0.4 * k);
  linePx(ctx, q.x, q.y, p.x, p.y, WHITE, 0.35 + 0.35 * k);
  glowPx(ctx, p.x, p.y, 5 + 4 * k, RAMP[4], 0.5 * k);
  sparkle(ctx, p.x, p.y, 2, WHITE, RAMP[5], 0.55 + 0.4 * k);
  // a first hint of the diamond at the contact point
  const c = projectWorld(project, cap.hit);
  disc(ctx, c.x, c.y, 1 + 1.6 * k, WHITE, 0.55 * k);
}

// ---- drawing: cross, diamond, ring, glow --------------------------------------------------------
/** One tapered cross ray: root wide, tip a hair, white at the root cooling outward (upstream ray). */
function drawRay(ctx, cx, cy, angle, len, halfW, fromFrac = 0) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  for (let d = fromFrac * len; d <= len; d += 0.5) {
    const u = d / len;
    const hw = halfW * Math.pow(1 - u, 1.6);
    const color = u < 0.3 ? WHITE : u < 0.62 ? RAMP[5] : u < 0.88 ? RAMP[4] : RAMP[3];
    px(ctx, cx + ca * d, cy + sa * d, color, 1);
    if (hw > 0.45) {
      for (let o = 0.5; o <= hw; o += 0.5) {
        const tipColor = u < 0.3 && o < 1 ? RAMP[5] : RAMP[4];
        px(ctx, cx + ca * d - sa * o, cy + sa * d + ca * o, tipColor, 1);
        px(ctx, cx + ca * d + sa * o, cy + sa * d - ca * o, tipColor, 1);
      }
    }
  }
}

/** The crisp white diamond core with a pale rim (upstream diamond). */
function drawDiamond(ctx, cx, cy, r) {
  const X = Math.round(cx);
  const Y = Math.round(cy);
  for (let dy = -r - 1; dy <= r + 1; dy += 1) {
    for (let dx = -r - 1; dx <= r + 1; dx += 1) {
      const m = Math.abs(dx) + Math.abs(dy);
      if (m <= r) px(ctx, X + dx, Y + dy, WHITE, 1);
      else if (m === r + 1) px(ctx, X + dx, Y + dy, RAMP[3], 1);
    }
  }
}

/** The flash itself: the upstream three-stage cross, the diamond, the glow and the small air ring. */
function drawCross(ctx, project, t, cap, facing, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const stage = crossStage(age);
  const p = projectWorld(project, cap.hit);
  const aim = projectAngle(project, cap.hit, { x: facing.x, y: facing.y, z: 0 });
  const rays = raysOf(seed);
  if (stage === 0) {
    for (const ray of rays) drawRay(ctx, p.x, p.y, aim + ray.rel, ray.len, ray.halfW);
    drawDiamond(ctx, p.x, p.y, 4);
  } else if (stage === 1) {
    for (const ray of rays) drawRay(ctx, p.x, p.y, aim + ray.rel, ray.len * 1.2, ray.halfW * 0.55, 0.12);
    drawDiamond(ctx, p.x, p.y, 3);
  } else if (stage === 2) {
    // only the long ray lingers, its root burning away (upstream darker ramp)
    const ray = rays[0];
    const ca = Math.cos(aim + ray.rel);
    const sa = Math.sin(aim + ray.rel);
    const len = ray.len * 1.3;
    for (let d = 0.4 * len; d <= len; d += 0.5) {
      const u = d / len;
      const color = u < 0.4 ? RAMP[4] : u < 0.75 ? RAMP[3] : RAMP[2];
      px(ctx, p.x + ca * d, p.y + sa * d, color, 1);
    }
  }
  // glow: a hot pop plus a light line along the blow
  const pop = Math.exp(-age / 0.045);
  if (pop > 0.02) {
    glowPx(ctx, p.x, p.y, 22, RAMP[4], 0.3 * pop);
    glowPx(ctx, p.x, p.y, 7, WHITE, 0.15 * pop);
    const ca = Math.cos(aim);
    const sa = Math.sin(aim);
    linePx(ctx, p.x, p.y, p.x + ca * 26, p.y + sa * 26, RAMP[5], 0.25 * pop);
  }
  // the small air shock ring
  if (age < RING_LIFE) {
    const u = clamp(age / RING_LIFE);
    const r = 3 + 14 * ease.outCubic(u);
    const color = u < 0.3 ? WHITE : u < 0.6 ? RAMP[5] : RAMP[4];
    for (let i = 0; i < 40; i += 1) {
      const a = (i / 40) * TAU;
      px(ctx, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r * 0.9, color, (1 - u) * 0.85);
    }
    if (age < 0.05) glowPx(ctx, p.x, p.y, r + 6, RAMP[4], 0.22 * (1 - age / 0.05));
  }
}

// ---- drawing: sparks and chips ------------------------------------------------------------------
/** Streaking sparks (world-space ballistic positions, projected). */
function drawSparks(ctx, project, t, specs) {
  const fade = tailFade(t);
  for (const spec of specs) {
    const age = t - spec.spawnT;
    if (age < spec.delay || age > spec.life) continue;
    const pos = spec.groundAt(t);
    const z = spec.zAt(t);
    const prev = spec.groundAt(t - 0.018);
    const prevZ = spec.zAt(t - 0.018);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    const q = projectWorld(project, { x: prev.x, y: prev.y, z: prevZ });
    const u = clamp(age / spec.life);
    linePx(ctx, q.x, q.y, p.x, p.y, u < 0.4 ? WHITE : u < 0.7 ? RAMP[5] : RAMP[3], (1 - u * u) * fade);
    if (u < 0.45) glowPx(ctx, p.x, p.y, 4 + 3 * (1 - u), RAMP[4], 0.15 * (1 - u) * fade);
  }
}

/** One hot chip: airborne ember-bit cooling in flight; a resting dark speck once it lands. */
function drawChip(ctx, project, t, spec) {
  if (t < spec.spawnT) return;
  const fade = tailFade(t);
  if (fade <= 0.02) return;
  const pos = spec.groundAt(t);
  const z = spec.zAt(t);
  const p = projectWorld(project, { x: pos.x, y: pos.y, z });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const age = t - spec.spawnT;
  if (z > 0.7) {
    const heat = clamp(1 - age / 0.35);
    const color = heat > 0.6 ? RAMP[5] : heat > 0.3 ? RAMP[4] : RAMP[3];
    style(ctx, color, fade);
    ctx.fillRect(X - (spec.size > 1 ? 1 : 0), Y - 1, spec.size, 1);
    style(ctx, RAMP[3], fade * 0.7);
    ctx.fillRect(X, Y, spec.size, 1);
    if (heat > 0.35) glowPx(ctx, X, Y, 3 + 3 * heat, RAMP[4], 0.22 * heat * fade);
  } else {
    style(ctx, SOOT, fade * 0.9);
    ctx.fillRect(X - 1, Y - 1, spec.size + 1, 1);
    style(ctx, RAMP[2], fade * 0.55);
    ctx.fillRect(X, Y - 1, 1, 1);
  }
  // the floor tick: a tiny dust/soot puff where the chip bounces
  if (t >= spec.firstLandT && t < spec.firstLandT + 0.22) {
    const aa = t - spec.firstLandT;
    const k = 1 - aa / 0.22;
    const q = projectWorld(project, { x: pos.x, y: pos.y, z: 0.5 + aa * 3 });
    ellipseFill(ctx, q.x, q.y, 1 + aa * 4, (1 + aa * 4) * 0.7, RAMP[4], 0.3 * k * fade);
  }
}

// ---- drawing: ground ----------------------------------------------------------------------------
/** Ground layer: the floor tick marks / faint soot speck under the captured feet, painted to the end. */
function drawGround(ctx, project, t, feet, facing, seed) {
  if (t < HIT) return;
  const age = t - HIT;
  const fade = 1 - smooth(DURATION - 0.1, DURATION - 0.01, t);
  if (fade <= 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  // tiny dust kicked off the floor
  if (age < 0.24) {
    const u = clamp(age / 0.24);
    groundDisc(ctx, project, feet, 2.5 + 5 * ease.outCubic(u), {
      step: 2,
      alphaAt: (d) => 0.2 * (1 - u) * (1 - d * 0.6),
      colorAt: (d, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 91) > 0.5 ? RAMP[2] : SOOT),
    });
  }
  // a faint soot speck + hot ticks that cool, kept until the end of the sample
  groundDisc(ctx, project, feet, 3.5, {
    step: 1,
    alphaAt: (d) => (0.16 * (1 - d) + 0.05) * fade,
    colorAt: (d, wx, wy) => (rand(S, Math.round(wx * 3), Math.round(wy * 3), 92) > 0.7 ? RAMP[2] : SOOT),
  });
  const heat = 1 - smooth(0.05, 0.4, age);
  if (heat > 0.03) {
    for (let i = 0; i < 4; i += 1) {
      const a = rand(S, i, 93) * TAU;
      const d = randRange(S, i, 94, 1, 4.5);
      const p = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
      px(ctx, p.x, p.y, heat > 0.5 ? RAMP[4] : RAMP[2], heat * fade * 0.7);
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
  const items = [];

  // ---- ground layer: floor ticks / soot speck (captured target feet) ----------------------------
  items.push({
    id: "hit-spark-ground",
    layer: "ground",
    groundPoint: feetGround,
    capture: "target.feet@0.03",
    draw(ctx, project) {
      drawGround(ctx, project, time, cap.targetFeet, facing, seed);
    },
  });

  // ---- pre-hit: the incoming spark closing on the contact point ---------------------------------
  if (time < HIT) {
    items.push({
      id: "hit-spark-preimpact",
      layer: "world",
      groundPoint: hitGround,
      capture: "target.hit@0.03",
      draw(ctx, project) {
        drawPreHit(ctx, project, time, cap, facing, seed);
      },
    });
  }

  // ---- world layer: the hit --------------------------------------------------------------------
  if (time >= HIT) {
    if (time < HIT + 0.1) {
      items.push({
        id: "hit-spark-burst",
        layer: "world",
        groundPoint: hitGround,
        actor: "target",
        relativeOrder: 1,
        hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
        capture: "target.hit@0.03",
        draw(ctx, project) {
          drawCross(ctx, project, time, cap, facing, seed);
        },
      });
      items.push({
        id: "hit-spark-sparks",
        layer: "world",
        groundPoint: hitGround,
        hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
        draw(ctx, project) {
          drawSparks(ctx, project, time, sparksOf(resolveAnchor, facing, seed));
        },
      });
    }
  }
  for (const spec of chipsOf(resolveAnchor, facing, seed)) {
    if (time < spec.spawnT) continue;
    const pos = spec.groundAt(time);
    items.push({
      id: `hit-spark-chip-${spec.i}`,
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

/** Side-view original player (vendored pixelfx impacts/hit-spark, MIT) for the horizontal reference canvas. */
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
/** Test/telemetry state: committed anchors, cross stage, ring and debris at time t. */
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
    crossStage: crossStage(age),
    activeRays: activeRays(age),
    diamondRadius: diamondRadius(age),
    shockRadius: shockRadius(age),
    debris: chipsOf(resolveAnchor, f, seed).map((spec) => ({ i: spec.i, z: spec.zAt(time), landT: spec.landT, peakZ: spec.peakZ, rest: { ...spec.rest } })),
  };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    hit: HIT,
    duration: DURATION,
    stage0: STAGE0,
    stage1: STAGE1,
    stage2: STAGE2,
    ringLife: RING_LIFE,
    gap: GAP,
    knockback: KNOCKBACK,
    gravity: GRAVITY,
    rayCount: 5,
    sparkCount: 9,
    chipCount: 6,
  }),
  targetMoveAt,
  hitCapture,
  phaseAt,
  stateAt,
  crossStage,
  activeRays,
  diamondRadius,
  shockRadius,
  raysOf,
  sparksOf,
  chipsOf,
  ballistic,
  /** Mean forward component (dot with facing) of the spark velocities: the cone sprays along the blow, so > 0. */
  sparkConeMean(resolveAnchor, facing = EAST, seed = defaultSeed) {
    const f = normalize(facing);
    const specs = sparksOf(resolveAnchor, f, seed);
    return specs.reduce((sum, spec) => sum + (spec.vx * f.x + spec.vy * f.y), 0) / specs.length;
  },
  positions(t, facing = EAST) {
    return { caster: { x: START.x, y: START.y, z: 0 }, target: targetMoveAt(t, { facing }) };
  },
});