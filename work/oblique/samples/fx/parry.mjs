// Sample — pixelfx impacts/parry, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/impacts/parry.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md there). Beats kept: two blades clash at the contact point, the edges
// flash in an X for two frames, a hard white four-point star rings out and thins to gold, a six-segment ring runs
// out off the star and breaks into arcs that fly on and cool, a fan of gold sparks sprays up and out and rains
// back down to bounce on the floor, a handful of slow motes drift, and three twinkles pop at the rim. Upstream
// duration is 1.0 s at 30 fps, one-shot — kept unchanged.
//
// Oblique rebuild:
//   * the built-in target stands 152 world units away (a projectile range), so the sample stages it in melee
//     reach: `export const scene.target.moveAt` puts the target GAP = 28 world units ahead of the caster along the
//     *selected ground facing* (all eight directions), then leans it away from the clash with a short
//     facing-relative recoil (RECOIL = 4) so the block really shoves the attacker back.
//   * the clash point is committed exactly once, from the fixed HIT beat:
//         contact = (resolveAnchor("caster","hand",HIT) + resolveAnchor("target","hit",HIT)) / 2
//     Both anchors are queried at HIT = 0.05 s only; afterwards the world point is frozen (see debug.contactPoint).
//     `debug.timeline.contactRule` documents the midpoint rule, and debug exposes hand/hit/feet captures too.
//   * the star / broken ring / X blades are camera-facing sprites (the contract allows screen-space sprite
//     drawing) but they are *built from the projected facing axis*: the X sits on the screen projection of the
//     ground facing, rotated by +-X_TILT, so the flourish turns with the eight-direction selector instead of
//     staying axis-aligned (debug.bladeAxes exposes the screen axes for the acceptance suite).
//   * the spark fan is a real world-space fan: 24 closed-form ballistic bodies launched from the captured contact
//     point (world x/y ground + z height), pulled down by gravity, one floor bounce each; the gold rain, the
//     floor glitter and the motes therefore rotate with the scenario and stay put when a host jumps to a frame.
//   * everything is a pure function of (t, seed, facing, resolveAnchor): no module state, hash random only.

import { TAU, clamp, ease, fitPalette, rand, randRange, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import { beamPx, disc, glowPx, groundDisc, groundRing, linePx, projectWorld, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/impacts/parry.js";

export const id = "parry";
export const name = "格挡火花";
export const referenceEffectId = "pixelfx:impacts/parry";
export const duration = 1.0; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 11; // upstream options.seed
export const description =
  "双刃相击：接触点取 (caster.hand@0.05s + target.hit@0.05s)/2 一次冻结——X 形刃光 + 白色四角星 + 六段星环扩张碎裂成飞弧 + 金色火花扇上喷再雨落弹地；目标沿朝向后仰 4 世界单位。1.0s 一次性。";

export const keyframes = Object.freeze([
  { t: 0, label: "双刃收势（手部蓄势光点）" },
  { t: 0.05, label: "接触：X 刃光闪白（固定时刻捕获）" },
  { t: 0.09, label: "白色四角星 / 星环出环" },
  { t: 0.25, label: "星环碎裂成飞弧" },
  { t: 0.45, label: "金色火花扇到顶" },
  { t: 0.72, label: "火花雨落 / 贴地弹跳" },
  { t: 0.95, label: "余烬落定" },
]);

// ---- timeline -----------------------------------------------------------------------------------
// All upstream relative beats are kept; the sample's own clock just starts 0.05 s earlier, so the clash lands at
// HIT and the anticipation (blades snapping together) is visible.
const HIT = 0.05; // clash / capture beat (upstream t = 0 for the star and the edge flash)
const X_FLASH = 0.058; // upstream: the crossing edges are drawn for t < 0.058
const STAR_LIFE = 0.092; // upstream: white -> gold -> glint, gone at 0.092
const RING_START = 0.03; // upstream: the ring runs from t = 0.03
const RING_LIFE = 0.36; // ... for 0.36 s
const SPARK_LIFE = Object.freeze([0.45, 0.9]); // upstream P.SPARK life range
const DURATION = 1.0;
const GAP = 28; // melee staging: the target stands this far ahead of the caster along the facing
const RECOIL = 4; // the block shoves the attacker back along the facing (upstream hits[].push analogue)
const X_TILT = 0.62; // upstream `edges` are +-0.62 rad off the blade axis
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot (BATCH1 contract section 5)
const EAST = Object.freeze({ x: 1, y: 0 });

// gold ramp: upstream impacts/parry.js options.palette, resampled to 8 steps
const GOLD = fitPalette(["#2a1a08", "#6a4410", "#b07a1a", "#e8b030", "#ffe066", "#fff6c4", "#ffffff"], 8);
const WHITE = "#ffffff";
const INK = "#160f07";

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
const facePx = (project, point, facing) => {
  const p = projectWorld(project, point);
  const q = projectWorld(project, { x: point.x + facing.x * 10, y: point.y + facing.y * 10, z: point.z ?? 0 });
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const len = Math.hypot(dx, dy) || 1;
  return { p, axis: { x: dx / len, y: dy / len } };
};
const rotate2 = (v, a) => ({ x: v.x * Math.cos(a) - v.y * Math.sin(a), y: v.x * Math.sin(a) + v.y * Math.cos(a) });

// ---- facing-relative staging --------------------------------------------------------------------
/**
 * Target foot position at t: staged GAP world units ahead of the caster's start along the scene facing, then
 * leaned back by RECOIL units along it (the parry shoves the attacker away, upstream act hits[].push analogue).
 */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  const reach = GAP + RECOIL * smooth(HIT, HIT + 0.18, time);
  return { x: START.x + facing.x * reach, y: START.y + facing.y * reach, z: 0 };
}

export const scene = Object.freeze({
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalize(facing);
  const right = rightOf(f);
  const feet = actor === "target" ? targetMoveAt(time, { facing: f }) : { x: START.x, y: START.y, z: 0 };
  if (hook === "feet") return { ...feet };
  if (actor === "target") {
    const toward = { x: -f.x, y: -f.y };
    if (hook === "hand") return { x: feet.x + toward.x * 5.7 + right.x * 2.4, y: feet.y + toward.y * 5.7 + right.y * 2.4, z: 16.5 };
    return { x: feet.x + toward.x * 1.2, y: feet.y + toward.y * 1.2, z: 14.1 };
  }
  if (hook === "hand") return { x: feet.x + f.x * 6 + right.x * 2.4, y: feet.y + f.y * 6 + right.y * 2.4, z: 16.6 };
  return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: 13.4 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

// ---- fixed-time capture -------------------------------------------------------------------------
/**
 * The one capture the parry commits to, queried at the fixed clash beat HIT = 0.05 s:
 *
 *     contact = (caster.hand@HIT + target.hit@HIT) / 2
 *
 * The midpoint is the exact point where the two blades meet: the caster's hand is the attacking blade's grip,
 * the target's chest hook is where the parrying blade stops it (the target faces the caster, so its hit hook
 * leans toward the caster). Everything the effect draws afterwards (X blades, star, ring, sparks, floor glitter)
 * uses this frozen world point, so a host can jump to any frame and the clash stays put. `contactRule` is
 * mirrored in debug.timeline and the acceptance suite re-derives the midpoint from the raw anchors.
 */
export function contactPoint(resolveAnchor, facing = EAST) {
  const f = normalize(facing);
  const hand = queryAnchor(resolveAnchor, "caster", "hand", HIT, f);
  const hit = queryAnchor(resolveAnchor, "target", "hit", HIT, f);
  const targetHand = queryAnchor(resolveAnchor, "target", "hand", HIT, f);
  const contact = Object.freeze({
    x: (hand.x + hit.x) / 2,
    y: (hand.y + hit.y) / 2,
    z: (hand.z + hit.z) / 2,
  });
  return Object.freeze({
    hitT: HIT,
    hand: Object.freeze(hand),
    hit: Object.freeze(hit),
    targetHand: Object.freeze(targetHand),
    contact,
    contactRule: "midpoint(caster.hand@HIT, target.hit@HIT)",
    targetFeet: Object.freeze(queryAnchor(resolveAnchor, "target", "feet", HIT, f)),
    casterFeet: Object.freeze(queryAnchor(resolveAnchor, "caster", "feet", HIT, f)),
    groundPoint: Object.freeze({ x: contact.x, y: contact.y }),
  });
}

/**
 * Screen-space blade axes built from the *projected* facing: `axis` is the screen direction the caster is
 * facing, the two X blades are that axis rotated by +-X_TILT. Test/telemetry hook — the acceptance suite proves
 * the X turns with the eight-direction selector.
 */
export function bladeAxes(project, resolveAnchor, facing = EAST) {
  const f = normalize(facing);
  const anchors = contactPoint(resolveAnchor, f);
  const { p, axis } = facePx(project, anchors.contact, f);
  const a1 = rotate2(axis, X_TILT);
  const a2 = rotate2(axis, -X_TILT);
  return {
    origin: { x: p.x, y: p.y },
    axis,
    a1,
    a2,
    tilt: X_TILT,
    /** The four cardinal arms of the hard white star (long arm + short arm on each of the two X axes). */
    starArms: [
      { x: a1.x, y: a1.y, len: 13, w: 2.2 },
      { x: -a1.x, y: -a1.y, len: 13, w: 2.2 },
      { x: a2.x, y: a2.y, len: 11, w: 2.0 },
      { x: -a2.x, y: -a2.y, len: 11, w: 2.0 },
      { x: axis.x, y: axis.y, len: 6, w: 1.2 },
      { x: -axis.x, y: -axis.y, len: 6, w: 1.2 },
      { x: -axis.y, y: axis.x, len: 6, w: 1.2 },
      { x: axis.y, y: -axis.x, len: 6, w: 1.2 },
    ],
  };
}

// ---- closed-form spark ballistics -----------------------------------------------------------------
/** A world ballistic spark launched from the captured contact point with one floor bounce, then at rest. */
export function sparkSpecs(resolveAnchor, facing = EAST, seed = defaultSeed, precomputed = null) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalize(facing);
  const right = rightOf(f);
  const anchors = precomputed ?? contactPoint(resolveAnchor, f);
  const c = anchors.contact;
  const G = 300; // world units / s^2
  const specs = [];
  for (let i = 0; i < 24; i += 1) {
    const side = i % 2 ? 1 : -1;
    // upstream: a = -pi/2 + s*range(0.3,1.3) in the 2-D impact frame -> map to [right, up] with a slight
    // forward (facing) lean so the fan is a real 3-D spray, not a flat sheet.
    const a = side * randRange(S, i, 1, 0.3, 1.3);
    const speed = randRange(S, i, 2, 90, 190);
    const vRight = Math.sin(a) * speed;
    const vUp = Math.cos(a) * speed;
    const vFwd = (rand(S, i, 3) - 0.35) * speed * 0.22;
    const life = randRange(S, i, 4, SPARK_LIFE[0], SPARK_LIFE[1]);
    const delay = i > 17 ? randRange(S, i, 5, 0.02, 0.07) : 0;
    const vz = vUp;
    const z0 = c.z;
    const t1 = (vz + Math.sqrt(vz * vz + 2 * G * z0)) / G; // first floor contact (from z0 > 0)
    const impactVz = Math.sqrt(vz * vz + 2 * G * z0); // downward speed when the spark reaches the floor
    const vz2 = impactVz * 0.42; // reflected / damped vertical speed (upstream sparks bounce on the floor)
    const t2 = (2 * vz2) / G;
    const land = { x: c.x + (right.x * vRight + f.x * vFwd) * t1, y: c.y + (right.y * vRight + f.y * vFwd) * t1 };
    specs.push({
      i,
      spawnT: HIT + delay,
      life,
      landT: HIT + delay + t1,
      restT: HIT + delay + t1 + t2,
      x0: c.x,
      y0: c.y,
      z0,
      vRight,
      vFwd,
      vz,
      g: G,
      t1,
      vz2,
      t2,
      land,
      rest: { x: land.x + (right.x * vRight + f.x * vFwd) * t2 * 0.55, y: land.y + (right.y * vRight + f.y * vFwd) * t2 * 0.55 },
      right,
      fwd: f,
      posAt(age) {
        if (age <= 0) return { x: c.x, y: c.y, z: z0 };
        if (age <= t1) {
          return {
            x: c.x + (right.x * vRight + f.x * vFwd) * age,
            y: c.y + (right.y * vRight + f.y * vFwd) * age,
            z: z0 + vz * age - 0.5 * G * age * age,
          };
        }
        const a2 = age - t1;
        const slide = 0.55 * a2;
        if (a2 <= t2) {
          return {
            x: land.x + (right.x * vRight + f.x * vFwd) * slide,
            y: land.y + (right.y * vRight + f.y * vFwd) * slide,
            z: Math.max(0, vz2 * a2 - 0.5 * G * a2 * a2),
          };
        }
        return { x: land.x + (right.x * vRight + f.x * vFwd) * 0.55 * t2, y: land.y + (right.y * vRight + f.y * vFwd) * 0.55 * t2, z: 0 };
      },
    });
  }
  return specs;
}

// ---- drawing: the two blades snapping together (anticipation) ------------------------------------
function drawBrace(ctx, project, t, anchors, facing, seed) {
  if (t >= HIT) return;
  const k = ease.outCubic(seg(t, 0, HIT));
  const contactPx = projectWorld(project, anchors.contact);
  const handPx = projectWorld(project, anchors.hand);
  const targetHandPx = projectWorld(project, anchors.targetHand);
  const pulse = 0.55 + 0.45 * Math.sin(t * 60);
  // two blade hints converging on the contact point (the caster's edge and the parrying edge)
  for (const [from, len, col] of [
    [handPx, 1, GOLD[5]],
    [targetHandPx, 0.92, GOLD[4]],
  ]) {
    const dx = contactPx.x - from.x;
    const dy = contactPx.y - from.y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = dx / d;
    const ny = dy / d;
    const tip = { x: from.x + dx * (0.55 + 0.45 * k), y: from.y + dy * (0.55 + 0.45 * k) };
    beamPx(ctx, from.x, from.y, tip.x, tip.y, 2, col, 0.35 + 0.45 * k);
    beamPx(ctx, from.x, from.y, tip.x, tip.y, 1, WHITE, 0.3 * k * len);
    sparkle(ctx, from.x + nx * (d * 0.5), from.y + ny * (d * 0.5), 1, WHITE, GOLD[5], 0.4 * k);
  }
  // the guard glints on both hands
  for (const point of [anchors.hand, anchors.targetHand]) {
    const p = projectWorld(project, point);
    sparkle(ctx, p.x, p.y, 2, WHITE, GOLD[4], (0.4 + 0.4 * pulse) * (0.4 + 0.6 * k));
    glowPx(ctx, p.x, p.y, 5, GOLD[4], 0.2 * (0.4 + 0.6 * k));
  }
  // a thin tension line across the contact point, on the projected facing axis
  if (k > 0.15) {
    const face = facePx(project, anchors.contact, facing);
    const axis = face.axis;
    const spread = 5 + 9 * k;
    const nx = -axis.y;
    const ny = axis.x;
    linePx(ctx, contactPx.x - nx * spread, contactPx.y - ny * spread, contactPx.x + nx * spread, contactPx.y + ny * spread, GOLD[4], 0.3 * k);
  }
}

// ---- drawing: X edge flash -----------------------------------------------------------------------
function drawXFlash(ctx, project, t, resolveAnchor, facing, seed) {
  const age = t - HIT;
  if (age < 0 || age > X_FLASH) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const geo = bladeAxes(project, resolveAnchor, facing);
  // upstream: L = 26 px for the first frame, then 32 px at 0.6 alpha; ours is drawn at the oblique design scale
  const first = age < 0.025;
  const L = first ? 12 : 15;
  const k = first ? 1 : 0.6;
  const jitter = rand(S, 0, 9) > 0.5 ? 0.35 : 0;
  for (const [axis, extra] of [
    [geo.a1, 0],
    [geo.a2, jitter],
  ]) {
    for (let d = -L; d <= L; d += 0.5) {
      const q = Math.abs(d) / L;
      const col = q < 0.4 ? WHITE : q < 0.75 ? GOLD[5] : GOLD[4];
      px(ctx, geo.origin.x + axis.x * (d + extra), geo.origin.y + axis.y * (d + extra), col, q < 0.6 ? 1 : k * (1.3 - q));
    }
    glowPx(ctx, geo.origin.x - axis.x * L, geo.origin.y - axis.y * L, 4, GOLD[5], 0.3 * k);
    glowPx(ctx, geo.origin.x + axis.x * L, geo.origin.y + axis.y * L, 4, GOLD[5], 0.3 * k);
  }
  // the hard white heart where the two edges crossed
  disc(ctx, geo.origin.x, geo.origin.y, 1.6 + 1.2 * (1 - age / X_FLASH), WHITE, 0.95);
  glowPx(ctx, geo.origin.x, geo.origin.y, 10, GOLD[5], 0.6 * (1 - age / X_FLASH));
}

// ---- drawing: the hard four-point star ------------------------------------------------------------
function drawStar(ctx, project, t, resolveAnchor, facing) {
  const age = t - HIT;
  if (age < 0 || age > STAR_LIFE) return;
  const geo = bladeAxes(project, resolveAnchor, facing);
  const first = age < 0.025;
  const sc = first ? 1 : age < 0.058 ? 1.25 : 1.4;
  const th = first ? 1 : age < 0.058 ? 0.65 : 0.3;
  const cols = first ? [GOLD[4], WHITE, WHITE, WHITE] : age < 0.058 ? [GOLD[2], GOLD[5], GOLD[6], WHITE] : [GOLD[2], GOLD[4], GOLD[5], GOLD[6]];
  for (const arm of geo.starArms) {
    const L = arm.len * sc;
    for (let d = 0; d <= L; d += 0.5) {
      const hw0 = arm.w * th * (1 - d / L) * Math.min(1, 0.5 + d / 3);
      if (hw0 < 0.05) continue;
      const nx = -arm.y;
      const ny = arm.x;
      for (let o = -hw0 - 0.8; o <= hw0 + 0.8; o += 0.5) {
        const inner = Math.abs(o) <= hw0;
        if (!inner && Math.abs(o) > hw0 + 0.4) continue;
        px(ctx, geo.origin.x + arm.x * d + nx * o, geo.origin.y + arm.y * d + ny * o, inner ? (d < L * 0.35 ? cols[2] : cols[1]) : cols[0], 1);
      }
    }
  }
  const r = 2.4 * sc * Math.sqrt(Math.max(0.2, th));
  disc(ctx, geo.origin.x, geo.origin.y, r, cols[2], 1);
  disc(ctx, geo.origin.x, geo.origin.y, r * 0.6, cols[3], 1);
  // the pop light of the clash
  const pop = Math.exp(-age / 0.05);
  if (pop > 0.02) {
    glowPx(ctx, geo.origin.x, geo.origin.y, 18, GOLD[4], 0.45 * pop);
    glowPx(ctx, geo.origin.x, geo.origin.y, 7, WHITE, 0.4 * pop);
  }
}

// ---- drawing: the ring that breaks into flying arcs ------------------------------------------------
export function ringRadiusAt(t) {
  const u = (t - HIT - RING_START) / RING_LIFE;
  if (u < 0 || u >= 1) return null;
  return { u, radius: 5 + 20 * ease.outCubic(u) };
}

function drawRing(ctx, project, t, resolveAnchor, facing, seed) {
  const geo = bladeAxes(project, resolveAnchor, facing);
  const phase = ringRadiusAt(t);
  if (!phase) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const { u, radius } = phase;
  const brk = smooth(0.15, 0.6, u);
  const thick = Math.max(1, 2.6 * Math.pow(1 - u, 1.2));
  const color = u < 0.15 ? GOLD[6] : u < 0.35 ? GOLD[5] : u < 0.6 ? GOLD[4] : GOLD[3];
  const inner = u < 0.15 ? WHITE : u < 0.35 ? GOLD[5] : GOLD[2];
  const alpha = u < 0.6 ? 1 : (1 - u) / 0.4;
  const segments = 6;
  for (let s = 0; s < segments; s += 1) {
    const center = (s / segments) * TAU + randRange(S, s, 21, -0.1, 0.1);
    const gap = randRange(S, s, 22, 0.55, 0.8);
    const dr = randRange(S, s, 23, 0.1, 0.35);
    const full = TAU / segments;
    const span = full * (1 - gap * brk) + 0.02;
    const rr = radius * (1 + dr * brk);
    const m = Math.max(4, Math.ceil((rr * span) / 0.65));
    for (let j = 0; j <= m; j += 1) {
      const v = j / m;
      const ang = center + (v - 0.5) * span;
      const w = Math.max(0.5, thick * (1 - brk * Math.pow(Math.abs(2 * v - 1), 1.6)));
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      // the ring lives in the vertical plane of the clash: the screen ellipse is squashed by the camera
      for (let o = -w / 2; o <= w / 2 + 0.01; o += 0.5) {
        const rx = geo.origin.x + ca * (rr + o);
        const ry = geo.origin.y + sa * (rr + o) * 0.78;
        px(ctx, rx, ry, o > -0.26 ? color : inner, alpha);
      }
    }
  }
  if (u < 0.5) {
    glowPx(ctx, geo.origin.x, geo.origin.y, Math.round(radius * 0.9), GOLD[4], 0.3 * (1 - u / 0.5));
  }
  // two twinkles chase each other round the rim
  if (u < 0.7) {
    for (const off of [0, Math.PI]) {
      const a = u * 7 + off + 0.8;
      sparkle(ctx, geo.origin.x + Math.cos(a) * radius, geo.origin.y + Math.sin(a) * radius * 0.78, 2, WHITE, GOLD[5], 0.5 * alpha);
    }
  }
}

// ---- drawing: the gold spark fan + motes ----------------------------------------------------------
function drawSparks(ctx, project, t, anchors, facing, seed) {
  const specs = sparkSpecs(null, facing, seed, anchors);
  const age = t - HIT;
  if (age < 0) return;
  for (const spec of specs) {
    const a = t - spec.spawnT;
    if (a < 0 || a > spec.life) continue;
    const pos = spec.posAt(a);
    const p = projectWorld(project, pos);
    const u = a / spec.life;
    const col = u < 0.18 ? WHITE : u < 0.42 ? GOLD[6] : u < 0.7 ? GOLD[4] : GOLD[3];
    style(ctx, col, 1 - u * u);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    if (u < 0.35 && pos.z > 1) {
      glowPx(ctx, p.x, p.y, 3 + 3 * (1 - u), GOLD[4], 0.16 * (1 - u));
    }
    // a spark that just bounced off the floor flashes a tiny sparkle
    const bounceAge = a - spec.t1;
    if (bounceAge >= 0 && bounceAge < 0.05) {
      sparkle(ctx, p.x, p.y, 1, WHITE, GOLD[5], 0.7);
    }
  }
  // 8 slow motes (upstream P.MOTE) — world drift with gravity, no bounce
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 8; i += 1) {
    const delay = randRange(S, i, 31, 0, 0.04);
    const a = age - delay;
    if (a <= 0) continue;
    const life = randRange(S, i, 32, 0.3, 0.55);
    if (a > life) continue;
    const dir = rand(S, i, 33) * TAU;
    const speed = randRange(S, i, 34, 30, 90);
    const u = a / life;
    const pos = {
      x: anchors.contact.x + Math.cos(dir) * speed * a,
      y: anchors.contact.y + Math.sin(dir) * speed * a,
      z: anchors.contact.z + (rand(S, i, 35) - 0.3) * 40 * a - 120 * a * a,
    };
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0, pos.z) });
    px(ctx, p.x, p.y, u < 0.5 ? GOLD[5] : GOLD[6], 0.6 * (1 - u));
  }
  // 3 late twinkles (upstream P.STAR with delay 0.1..0.3 at radius 12..26)
  for (let i = 0; i < 3; i += 1) {
    const delay = randRange(S, i, 41, 0.1, 0.3);
    const a = age - delay;
    const life = randRange(S, i, 42, 0.22, 0.34);
    if (a < 0 || a > life) continue;
    const ang = rand(S, i, 43) * TAU;
    const d = randRange(S, i, 44, 12, 26);
    const k = Math.sin((a / life) * Math.PI);
    const p = projectWorld(project, {
      x: anchors.contact.x + Math.cos(ang) * d,
      y: anchors.contact.y + Math.sin(ang) * d * 0.7,
      z: anchors.contact.z + (rand(S, i, 45) - 0.4) * 14,
    });
    sparkle(ctx, p.x, p.y, 1 + Math.round(2 * k), WHITE, GOLD[5], 0.7 * k);
  }
}

// ---- drawing: the floor under the clash -----------------------------------------------------------
function drawFloor(ctx, project, t, anchors, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const ground = { x: anchors.contact.x, y: anchors.contact.y, z: 0 };
  const age = t - HIT;
  // warm light pooled on the floor beneath the clash (upstream lights: 60 px gold + 22 px white)
  const lit = age < 0 ? 0.35 + 0.5 * seg(t, 0, HIT) : 0.85 * Math.exp(-Math.max(0, age) / 0.35);
  if (lit > 0.02) {
    const p = projectWorld(project, ground);
    glowPx(ctx, p.x, p.y, 17, GOLD[3], 0.16 * lit);
    glowPx(ctx, p.x, p.y, 8, GOLD[4], 0.2 * lit);
  }
  // a soft scorch/scuff ring that appears with the clash and cools away
  if (age >= 0) {
    const fade = 1 - smooth(0.62, 0.96, t);
    if (fade > 0.02) {
      const grow = ease.outCubic(clamp(age / 0.16));
      groundDisc(ctx, project, ground, 4 + 7 * grow, {
        step: 1,
        alphaAt: (d) => (0.22 * (1 - d) + 0.05) * fade,
        colorAt: (d, wx, wy) => (rand(S, Math.round(wx * 3), Math.round(wy * 3), 61) > 0.72 ? GOLD[2] : INK),
      });
      groundRing(ctx, project, ground, { radius: 5 + 8 * grow, color: GOLD[3], alpha: 0.18 * fade });
    }
  }
  // gold glitter that rains off the fan and keeps the floor painted until the very last frame
  const fade = clamp((DURATION - t) / 0.05) * clamp(t / 0.02);
  const reach = 16;
  for (let i = 0; i < 14; i += 1) {
    const ang = rand(S, i, 71) * TAU;
    const d = reach * Math.sqrt(rand(S, i, 72));
    const twinkle = 0.5 + 0.5 * Math.sin(t * 17 + rand(S, i, 73) * TAU);
    const alpha = (0.16 + 0.5 * twinkle) * fade * (0.4 + 0.6 * (1 - d / reach));
    if (alpha <= 0.02) continue;
    const p = projectWorld(project, { x: ground.x + Math.cos(ang) * d, y: ground.y + Math.sin(ang) * d, z: 0.2 });
    px(ctx, p.x, p.y, i % 3 === 0 ? GOLD[5] : GOLD[3], alpha);
  }
}

/** Small scuff of dust under the target's feet as the block shoves it back. */
function drawRecoilDust(ctx, project, t, anchors, facing, seed) {
  const age = t - HIT;
  if (age < 0 || age > 0.4) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const feet = anchors.targetFeet;
  const grow = ease.outCubic(clamp(age / 0.18));
  const fade = 1 - smooth(0.16, 0.4, age);
  if (fade <= 0.02) return;
  const f = normalize(facing);
  const right = rightOf(f);
  groundDisc(ctx, project, { x: feet.x, y: feet.y, z: 0 }, 3 + 7 * grow, {
    step: 1,
    alphaAt: (d) => clamp((0.28 * (1 - d)) * fade),
    colorAt: (d, wx, wy) => (rand(S, Math.round(wx * 2), Math.round(wy * 2), 81) > 0.6 ? "#6b5c4c" : "#4a3f3a"),
  });
  for (let i = 0; i < 6; i += 1) {
    const life = randRange(S, i, 82, 0.12, 0.3);
    if (age > life) continue;
    const u = age / life;
    const a = rand(S, i, 83) * TAU;
    const d = randRange(S, i, 84, 2, 9) * (0.4 + u);
    const p = projectWorld(project, {
      x: feet.x + right.x * Math.cos(a) * d - f.x * d * 0.4,
      y: feet.y + right.y * Math.cos(a) * d - f.y * d * 0.4,
      z: 0.6 + 3.2 * u,
    });
    px(ctx, p.x, p.y, "#8a7660", 0.5 * (1 - u));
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
  const facing = normalize(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const anchors = contactPoint(resolveAnchor, facing);
  const groundPoint = { x: anchors.contact.x, y: anchors.contact.y };
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  items.push({
    id: "parry-floor",
    layer: "ground",
    groundPoint,
    contactWorld: { ...anchors.contact },
    capture: "midpoint(caster.hand,target.hit)@0.05",
    draw(ctx, project) {
      drawFloor(ctx, project, time, anchors, facing, seed);
    },
  });
  if (time >= HIT && time < HIT + 0.42) {
    items.push({
      id: "parry-recoil-dust",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      capture: "target.feet@0.05",
      draw(ctx, project) {
        drawRecoilDust(ctx, project, time, anchors, facing, seed);
      },
    });
  }

  // ---- world layer ------------------------------------------------------------------------------
  if (time < HIT) {
    items.push({
      id: "parry-brace",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawBrace(ctx, project, time, anchors, facing, seed);
      },
    });
  }
  if (time >= HIT && time <= HIT + X_FLASH) {
    items.push({
      id: "parry-x-flash",
      layer: "world",
      groundPoint,
      contactWorld: { ...anchors.contact },
      draw(ctx, project) {
        drawXFlash(ctx, project, time, resolveAnchor, facing, seed);
      },
    });
  }
  if (time >= HIT && time <= HIT + STAR_LIFE) {
    items.push({
      id: "parry-star",
      layer: "world",
      groundPoint,
      contactWorld: { ...anchors.contact },
      draw(ctx, project) {
        drawStar(ctx, project, time, resolveAnchor, facing);
      },
    });
  }
  if (ringRadiusAt(time)) {
    items.push({
      id: "parry-ring",
      layer: "world",
      groundPoint,
      contactWorld: { ...anchors.contact },
      draw(ctx, project) {
        drawRing(ctx, project, time, resolveAnchor, facing, seed);
      },
    });
  }
  if (time >= HIT) {
    items.push({
      id: "parry-sparks",
      layer: "world",
      groundPoint,
      contactWorld: { ...anchors.contact },
      draw(ctx, project) {
        drawSparks(ctx, project, time, anchors, facing, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx impacts/parry, MIT) for the horizontal reference canvas. */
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

/** Lifecycle stage id (acceptance suite). */
export function phaseAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  if (time < 0) return "idle";
  if (time < HIT) return "brace";
  if (time <= HIT + X_FLASH) return "clash";
  if (time <= HIT + STAR_LIFE) return "star";
  if (ringRadiusAt(time)) return "ring";
  if (time < 0.92) return "rain";
  if (time < DURATION) return "settle";
  return "done";
}

/** Test/telemetry state: the captured clash anchors + the current stage/flourish dimensions at t. */
export function stateAt({ resolveAnchor, t, facing = EAST } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const anchors = contactPoint(resolveAnchor, facing);
  const ring = ringRadiusAt(time);
  return {
    t: time,
    phase: phaseAt(time),
    anchors,
    contact: anchors.contact,
    ringRadius: ring ? ring.radius : 0,
    ringProgress: ring ? ring.u : 0,
    braceProgress: time < HIT ? ease.outCubic(seg(time, 0, HIT)) : 1,
    sparkAlive: time >= HIT ? sparkSpecs(resolveAnchor, facing, defaultSeed).filter((s) => time - s.spawnT <= s.life && time >= s.spawnT).length : 0,
  };
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    hitT: HIT,
    xFlash: X_FLASH,
    starLife: STAR_LIFE,
    ringStart: RING_START,
    ringLife: RING_LIFE,
    sparkLife: SPARK_LIFE,
    gap: GAP,
    recoil: RECOIL,
    xTilt: X_TILT,
    contactRule: "midpoint(caster.hand@HIT, target.hit@HIT)",
    /** The clash point is committed at this fixed beat; every draw uses that frozen world point. */
    contactCaptureT: HIT,
  }),
  contactPoint,
  bladeAxes,
  ringRadiusAt,
  sparkSpecs,
  phaseAt,
  stateAt,
  targetMoveAt,
  /** Consecutive X-blade tilt: the angle between the two blade lines of the flash (radians). */
  bladeAngle: 2 * X_TILT,
});