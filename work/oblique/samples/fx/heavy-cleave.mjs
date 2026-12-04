// Sample — pixelfx melee/heavy-cleave (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/melee/heavy-cleave.js` (vendored byte-identically under ../vendor/pixelfx,
// MIT — see PROVENANCE.md). Beats preserved: heat gathers to the raised blade while it catches a cold glint over
// the head (RAISE = 0.2 s), then the thick ember arc accelerates over the top (SWING = 0.135 s) and chops into the
// floor at HIT = 0.335 s: a white slam star, glowing cracks racing out and cooling, a shock ring, dust rolling both
// ways, grit and stones thrown forward, embers lifted off the cut that keep breathing while the cracks are hot.
//
// Oblique rebuild (world coordinates, facing-relative):
//   * the target is staged GAP = 30 world units ahead of the caster's start along the selected ground facing and
//     shoved KNOCKBACK = 8 world units along it after the hit, with a small lift parabola (z up to 5, floor at end).
//   * the cleave path is a world-space circle in the vertical plane (hand -> floor contact) x up: it starts high
//     over the head (start z >> 0) and ends exactly on the captured floor contact (z = 0). The glint sits on the
//     start of that arc, i.e. above the head, matching the upstream "glint over the head".
//   * the floor contact is the target's feet at 0.335 s with z forced to 0 (the axe bites the floor in front of the
//     target). Floor star, cracks, hot pool, shock ring and dust are ground layer at that groundPoint; grit, stones
//     and rising embers are world layer with real z; the two layers sort independently.
//   * every thrown body (stones, grit, sparks, embers) is closed-form: spawn at the hit, parabola, rest with z = 0;
//     the crack embers have fixed per-ember birth times so any jump-to-time frame is identical to a linear replay.
//
// Determinism: pure frame function of (t, seed, facing, resolveAnchor); no module state, hash random only.

import {
  TAU,
  clamp,
  ease,
  fitPalette,
  len3,
  mixHex,
  normalizeFacing,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  seg,
  shade,
  smooth,
} from "../lib/math.mjs";
import {
  disc,
  ellipseFill,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  pixel,
  projectWorld,
  sparkle,
  style,
  worldLine,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/melee/heavy-cleave.js";

export const id = "heavy-cleave";
export const name = "重劈·柴刀落";
export const referenceEffectId = "pixelfx:melee/heavy-cleave";
export const duration = 1.9; // upstream meta.duration
export const loop = false;
export const defaultSeed = 5; // upstream options.seed
export const description =
  "重劈：头顶寒光蓄热 → 0.335s 厚实余烬弧加速劈地 → 白砸星 + 发光裂纹 + 冲击环 + 双向尘浪 + 砂砾/石块前抛 + 上升余烬，裂纹冷却到收尾；目标沿朝向被击退 8 世界单位。斜俯视以竖平面世界弧重建劈路。";

export const keyframes = Object.freeze([
  { t: 0.08, label: "举刀蓄热" },
  { t: 0.2, label: "头顶寒光" },
  { t: 0.335, label: "劈地命中" },
  { t: 0.4, label: "白砸星 / 裂纹炸开" },
  { t: 0.6, label: "双向尘浪 / 石块弹跳" },
  { t: 1.1, label: "裂纹冷却 / 余烬上升" },
  { t: 1.8, label: "余烬收尾" },
]);

// ---- timeline (seconds; mirrors the upstream file) -------------------------------------------------
const DURATION = 1.9;
const RAISE = 0.2; // the glint over the head
const SWING = 0.135; // the arc accelerates over the top
const HIT = RAISE + SWING; // 0.335 s
const STOP = 0.2; // upstream hits[0].stop
const TRAIL = 0.22; // upstream TRAIL
const G = 300; // world units / s^2

// ---- facing-relative staging (world units) ---------------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 });
const EAST = Object.freeze({ x: 1, y: 0 });
const TARGET_GAP = 30;
const KNOCKBACK = 8;
const LIFT = 5;

function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalizeFacing(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalizeFacing(context);
  }
  return EAST;
}

/** Absolute target foot position at t: staged ahead, shoved back after the cleave, with a lift arc. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  const shoved = KNOCKBACK * smooth(HIT, HIT + 0.24, time);
  const u = seg(time, HIT, HIT + 0.5);
  const lift = u <= 0 || u >= 1 ? 0 : LIFT * Math.sin(Math.PI * u);
  const reach = TARGET_GAP + shoved;
  return { x: START.x + facing.x * reach, y: START.y + facing.y * reach, z: lift };
}

export const scene = Object.freeze({
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- upstream palette ------------------------------------------------------------------------------
const UP = original?.meta?.options ?? {};
const C = fitPalette(UP.palette, 8, ["#2a0c10", "#5c1414", "#a3241a", "#e0481c", "#ff8a2a", "#ffc23d", "#fff0a0", "#ffffff"]);
const STONE_HEX = UP.stone ?? "#4a3f69";
const STONE = Object.freeze({
  light: mixHex(shade(STONE_HEX, 1.35), "#ffffff", 0.08),
  body: STONE_HEX,
  shade: shade(STONE_HEX, 0.64),
  dark: shade(STONE_HEX, 0.42),
  dust: mixHex(shade(STONE_HEX, 1.2), "#968c96", 0.3),
});
const SOOT = "#0d0a12";
const WHITE = "#ffffff";
const tailFade = (t) => clamp((DURATION - t) / 0.06);

// ---- fallbacks --------------------------------------------------------------------------------------
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalizeFacing(facing ?? EAST);
  const right = rightOf(f);
  if (actor === "target") {
    const feet = targetMoveAt(time, { facing: f });
    if (hook === "feet") return { ...feet };
    if (hook === "hand") {
      return { x: feet.x - f.x * 5.6 - right.x * 2.4, y: feet.y - f.y * 5.6 - right.y * 2.4, z: feet.z + 16.2 };
    }
    return { x: feet.x - f.x * 1.2, y: feet.y - f.y * 1.2, z: feet.z + 13.2 };
  }
  const feet = { ...START, z: 0 };
  if (hook === "feet") return feet;
  if (hook === "hand") return { x: feet.x + f.x * 5.6 + right.x * 2.4, y: feet.y + f.y * 5.6 + right.y * 2.4, z: 16.2 };
  return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: 13.2 };
}

const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

/** Fixed-time captures: the cleave commits to the hand/chest/floor anchors at the upstream hit beat only. */
export function capture(resolveAnchor, facing = EAST) {
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, facing);
  const hand = at("caster", "hand", HIT);
  const hit = at("target", "hit", HIT);
  const targetFeet = at("target", "feet", HIT);
  const casterFeet = at("caster", "feet", HIT);
  return Object.freeze({
    hand,
    hit,
    targetFeet,
    casterFeet,
    ground: Object.freeze({ x: targetFeet.x, y: targetFeet.y, z: 0 }),
  });
}

// ---- world-space cleave arc ------------------------------------------------------------------------
export function buildSwingArc(hand, strike, facing, opts = {}) {
  const f = normalizeFacing(facing ?? EAST);
  const dx = strike.x - hand.x;
  const dy = strike.y - hand.y;
  const dz = (strike.z ?? 0) - (hand.z ?? 0);
  const flat = Math.hypot(dx, dy);
  const u = flat > 1e-6 ? { x: dx / flat, y: dy / flat } : { x: f.x, y: f.y };
  const R = Math.max(6, len3({ x: dx, y: dy, z: dz }));
  const hitTheta = Math.atan2(dz, flat);
  const dir = opts.dir ?? -1;
  const back = opts.back ?? 2.9;
  const front = opts.front ?? 0;
  const theta0 = hitTheta + (dir < 0 ? back : -back);
  const theta1 = hitTheta + (dir < 0 ? -front : front);
  return Object.freeze({ center: { x: hand.x, y: hand.y, z: hand.z }, u, R, hitTheta, theta0, theta1, back, front, dir });
}

export function arcPoint(arc, theta) {
  const c = Math.cos(theta);
  return {
    x: arc.center.x + arc.u.x * arc.R * c,
    y: arc.center.y + arc.u.y * arc.R * c,
    z: Math.max(0, arc.center.z + arc.R * Math.sin(theta)),
  };
}
export const angleAt = (arc, progress) => arc.theta0 + (arc.theta1 - arc.theta0) * clamp(progress);

/** The cleave swing: from high over the head down into the floor, accelerating (upstream ease.inQuad). */
export function buildSwing(cap, facing) {
  return Object.freeze({
    id: "cleave",
    ramp: C,
    arc: buildSwingArc(cap.hand, cap.ground, facing, { dir: -1, back: 2.9, front: 0 }),
    echo: Object.freeze(buildSwingArc(cap.hand, cap.ground, facing, { dir: -1, back: 2.9, front: 0 })),
    t0: RAISE,
    sweep: SWING,
    hitT: HIT,
    stop: STOP,
    trail: TRAIL,
    w: 16,
    echoW: 5,
  });
}

/** Hit-stop aware phase: the edge freezes at the floor for the upstream 0.2 s, then the tail follows. */
export function swingPhase(swing, t) {
  if (t < swing.t0) return null;
  const motion = t <= swing.hitT ? t : t <= swing.hitT + swing.stop ? swing.hitT : t - swing.stop;
  const head = ease.inQuad(seg(motion, swing.t0, swing.t0 + swing.sweep));
  const tail = smooth(swing.hitT + swing.stop, swing.hitT + swing.stop + swing.trail, t);
  const life = swing.hitT + swing.stop + swing.trail + 0.06;
  const fade = 1 - smooth(life - 0.06, life, t);
  return { head, tail, fade, life };
}

// ---- drawing helpers: crescent ---------------------------------------------------------------------
function drawCrescent(ctx, project, arc, p0, p1, opts) {
  const span = p1 - p0;
  if (span < 0.012 || opts.alpha <= 0.02) return;
  const R = opts.ramp;
  const hot = opts.hot ?? 0;
  const center = projectWorld(project, arc.center);
  const arcSpan = Math.abs(angleAt(arc, p1) - angleAt(arc, p0));
  const steps = Math.max(14, Math.ceil((arcSpan * arc.R) / 1.0));
  const body = hot > 0.1 ? R[6] : R[3];
  const rim = hot > 0.1 ? R[7] : R[5];
  const dark = hot > 0.1 ? R[5] : R[1];
  let prev = null;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const p = p0 + span * u;
    const q = projectWorld(project, arcPoint(arc, angleAt(arc, p)));
    if (prev) {
      const dx = q.x - prev.x;
      const dy = q.y - prev.y;
      const d = Math.hypot(dx, dy) || 1;
      let nx = q.x - center.x;
      let ny = q.y - center.y;
      const nd = Math.hypot(nx, ny);
      if (nd < 2) {
        nx = -dy / d;
        ny = dx / d;
      } else {
        nx /= nd;
        ny /= nd;
      }
      const prof = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.75)), 0.55);
      const hw = Math.max(1, Math.round(1 + opts.w * prof));
      const flicker = rand(opts.seed, i, 133) > 0.93 ? 1 : 0;
      for (let k = -hw; k <= hw + flicker; k++) {
        const rel = k / (hw + 1);
        const c = rel > 0.4 ? rim : rel > -0.35 ? body : dark;
        style(ctx, c, opts.alpha * (hot > 0.1 ? 1 : 0.82 + 0.18 * prof));
        pixel(ctx, q.x + nx * k, q.y + ny * k);
      }
      if (i % 5 === 2 && hw > 3) {
        glowPx(ctx, q.x + nx * (hw + 1), q.y + ny * (hw + 1), 5 + opts.w * 0.3, hot > 0.1 ? R[6] : R[4], (hot > 0.1 ? 0.42 : 0.16) * opts.alpha);
      }
    }
    prev = q;
  }
  const headP = projectWorld(project, arcPoint(arc, angleAt(arc, p1)));
  for (let k = -3; k <= 3; k++) {
    style(ctx, k === 0 ? WHITE : hot > 0.1 ? R[7] : R[6], opts.alpha * (k === 0 ? 0.95 : 0.5));
    pixel(ctx, headP.x + k, headP.y + (k % 2 ? 1 : 0));
  }
  disc(ctx, headP.x, headP.y, hot > 0.1 ? 3 : 2, WHITE, opts.alpha * 0.85);
  glowPx(ctx, headP.x, headP.y, 13, R[5], 0.4 * opts.alpha);
  // dotted trace of the passed arc
  let prevDot = null;
  for (let i = 0; i <= 14; i++) {
    const th = arc.theta0 + (angleAt(arc, Math.max(0.001, p0)) - arc.theta0) * (i / 14);
    const q = projectWorld(project, arcPoint(arc, th));
    if (prevDot) {
      style(ctx, R[2], 0.26 * opts.alpha * (i / 14));
      pixel(ctx, q.x, q.y);
    }
    prevDot = q;
  }
}

// ---- drawing helpers: glint over the head ----------------------------------------------------------
export function glintPoint(resolveAnchor, facing = EAST) {
  const cap = capture(resolveAnchor, facing);
  const swing = buildSwing(cap, facing);
  return arcPoint(swing.arc, swing.arc.theta0);
}

function drawGlint(ctx, project, world, t, seed) {
  if (t > RAISE + 0.06) return;
  const appear = ease.outBack(clamp(t / 0.1));
  const vanish = t > RAISE ? 1 - (t - RAISE) / 0.06 : 1;
  const k = appear * vanish;
  if (k <= 0.02) return;
  const p = projectWorld(project, world);
  const pulse = 1 + 0.15 * Math.sin(t * 60);
  // a hard white glint cross so the "cold light over the head" reads on the dark floor
  const arm = Math.round(2 + 5 * k * pulse);
  linePx(ctx, p.x - arm, p.y, p.x + arm, p.y, WHITE, 0.9 * k);
  linePx(ctx, p.x, p.y - arm, p.x, p.y + arm, WHITE, 0.9 * k);
  linePx(ctx, p.x - arm + 1, p.y + 1, p.x + arm - 1, p.y + 1, C[6], 0.7 * k);
  linePx(ctx, p.x + 1, p.y - arm + 1, p.x + 1, p.y + arm - 1, C[6], 0.7 * k);
  sparkle(ctx, p.x, p.y, Math.round(1 + 7 * k * pulse), WHITE, C[4], 0.55 * k);
  glowPx(ctx, p.x, p.y, 18 + 8 * k, C[4], 0.3 * k);
  glowPx(ctx, p.x, p.y, 5, WHITE, 0.55 * k);
  for (let i = 0; i < 5; i += 1) {
    const a = rand(seed, i, 141) * TAU + t * 3;
    const d = 7 + rand(seed, i, 142) * 8;
    const q = projectWorld(project, { x: world.x + Math.cos(a) * d, y: world.y + Math.sin(a) * d, z: world.z + (rand(seed, i, 143) - 0.5) * 8 });
    style(ctx, i % 2 ? WHITE : C[6], 0.6 * k);
    pixel(ctx, q.x, q.y);
  }
}

/** Heat streaks gathering to the raised blade before the glint. */
function drawCharge(ctx, project, glint, t, seed) {
  if (t >= RAISE) return;
  const k = clamp(t / RAISE);
  for (let i = 0; i < 10; i += 1) {
    const phase = (t * 3 + rand(seed, i, 151)) % 1;
    const a = rand(seed, i, 152) * TAU;
    const r = (1 - phase) * randRange(seed, i, 153, 12, 26);
    const q = projectWorld(project, { x: glint.x + Math.cos(a) * r, y: glint.y + Math.sin(a) * r, z: glint.z + Math.sin(a * 2) * 6 });
    style(ctx, phase > 0.6 ? C[5] : C[4], 0.55 * k * (1 - phase));
    pixel(ctx, q.x, q.y);
  }
  const p = projectWorld(project, glint);
  glowPx(ctx, p.x, p.y, 8 + 10 * k, C[4], 0.18 + 0.25 * k);
}

// ---- drawing helpers: impact star on the target ----------------------------------------------------
/** Comic air-impact star on a captured world point (the target's chest). */
function drawAirImpact(ctx, project, world, age, ramp, seed, salt, scale = 1, life = 0.36) {
  if (age < 0 || age > life) return;
  const p = projectWorld(project, world);
  const hot = 1 - smooth(0, 0.06, age);
  if (hot > 0.02) {
    disc(ctx, p.x, p.y, 2 + 5 * hot * scale, WHITE, 0.85 * hot);
    glowPx(ctx, p.x, p.y, 16 + 10 * hot, ramp[5], 0.55 * hot);
    glowPx(ctx, p.x, p.y, 8, WHITE, 0.7 * hot);
  }
  const pop = ease.outBack(clamp(age / 0.05)) * (1 - smooth(0.06, 0.26, age));
  if (pop > 0.03) {
    const spikes = 7;
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * TAU + rand(seed, i, salt) * 0.8;
      const len = (8 + rand(seed, i, salt + 1) * 9) * pop * scale;
      const x1 = p.x + Math.cos(a) * len;
      const y1 = p.y + Math.sin(a) * len;
      linePx(ctx, p.x + Math.cos(a) * 2, p.y + Math.sin(a) * 2, x1, y1, age < 0.05 ? WHITE : ramp[5], pop * (age < 0.05 ? 1 : 0.75));
      sparkle(ctx, x1, y1, 1, WHITE, ramp[4], pop);
    }
    for (let i = 0; i < 22; i += 1) {
      const a = (i / 22) * TAU;
      const r = 2 + 12 * ease.outCubic(clamp(age / 0.2));
      style(ctx, age < 0.06 ? WHITE : ramp[4], (1 - clamp(age / 0.22)) * 0.6);
      pixel(ctx, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r * 0.8);
    }
  }
  for (let i = 0; i < 10; i++) {
    const lifeS = randRange(seed, i, salt + 2, 0.12, 0.36);
    if (age > lifeS) continue;
    const dir = rand(seed, i, salt + 3) * TAU;
    const speed = randRange(seed, i, salt + 4, 26, 84);
    const wx = world.x + Math.cos(dir) * speed * age;
    const wy = world.y + Math.sin(dir) * speed * age;
    const wz = (world.z ?? 0) + randRange(seed, i, salt + 5, -8, 26) * age - 120 * age * age;
    const q = projectWorld(project, { x: wx, y: wy, z: Math.max(0, wz) });
    const u = age / lifeS;
    style(ctx, u < 0.4 ? WHITE : u < 0.7 ? ramp[4] : ramp[2], 1 - u * u);
    pixel(ctx, q.x, q.y);
  }
}

// ---- drawing helpers: floor slam star, cracks, shock ring ------------------------------------------
/** The white slam: an impact star lying in the ground plane (long spikes out along the floor). */
function drawFloorStar(ctx, project, ground, facing, age, seed) {
  if (age < 0 || age > 0.4) return;
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const p = projectWorld(project, ground);
  const pop = ease.outBack(clamp(age / 0.05)) * (1 - smooth(0.16, 0.4, age));
  const hot = age < 0.035;
  if (pop > 0.02) {
    const spikes = [
      { a: Math.PI, len: 20 },
      { a: -Math.PI * 0.78, len: 13 },
      { a: -Math.PI * 0.5, len: 15 },
      { a: -Math.PI * 0.22, len: 13 },
      { a: 0, len: 20 },
      { a: Math.PI * 0.5, len: 9 },
      { a: -Math.PI * 0.02, len: 17 },
    ];
    for (let i = 0; i < spikes.length; i += 1) {
      const a = spikes[i].a + rand(seed, i, 161) * 0.1 - 0.05;
      const len = (spikes[i].len + randRange(seed, i, 162, 0, 4)) * pop;
      const dx = Math.cos(a) * len;
      const dy = Math.sin(a) * len;
      const end = projectWorld(project, { x: ground.x + f.x * dy + right.x * dx, y: ground.y + f.y * dy + right.y * dx, z: 0.4 });
      const col = hot ? WHITE : i === 2 || i === 6 ? C[6] : C[5];
      linePx(ctx, p.x, p.y, end.x, end.y, col, pop * 0.95);
      linePx(ctx, p.x + 1, p.y + 1, end.x + 1, end.y + 1, C[4], pop * 0.6);
      sparkle(ctx, end.x, end.y, 1, WHITE, C[5], pop);
    }
  }
  const flash = 1 - smooth(0, 0.07, age);
  if (flash > 0.02) {
    ellipseFill(ctx, p.x, p.y, 5 + 8 * flash, (5 + 8 * flash) * 0.5, WHITE, 0.9 * flash);
    glowPx(ctx, p.x, p.y, 18 + 10 * flash, C[4], 0.55 * flash);
  }
  // hot pool cooling under the cut
  const heat = Math.pow(clamp(1 - age / 0.9), 1.4);
  if (heat > 0.03) {
    groundDisc(ctx, project, ground, 7, {
      step: 1,
      alphaAt: (u) => heat * (0.5 * (1 - u) + 0.12),
      colorAt: (u) => (u < 0.35 ? C[6] : u < 0.6 ? C[4] : C[2]),
    });
    glowPx(ctx, p.x, p.y, 14, C[4], 0.3 * heat);
  }
}

/** Cracks racing out of the cut, glowing white-hot then cooling down the ember ramp into soot. */
function drawCracks(ctx, project, ground, facing, age, seed) {
  const fade = 1 - smooth(1.35, 1.75, age);
  if (fade <= 0.02) return;
  const heat = Math.pow(clamp(1 - age / 1.2), 1.2);
  const f = normalizeFacing(facing);
  const fa = Math.atan2(f.y, f.x);
  const grow = ease.outCubic(clamp(age / 0.13));
  for (let c = 0; c < 7; c += 1) {
    const bias = randRange(seed, c, 171, -0.2, 0.9);
    const ang = fa * 0.2 + (c / 7) * TAU + bias;
    const len = randRange(seed, c, 172, 10, 20) * (c < 2 ? 1 : 0.72) * grow;
    let prev = { x: ground.x, y: ground.y, z: 0 };
    const segs = 5;
    for (let k = 1; k <= segs; k += 1) {
      const d = (len * k) / segs;
      const wob = randRange(seed, c * 11 + k, 173, -1.6, 1.6) * (k > 3 ? 1 : 0.3);
      const wp = { x: ground.x + Math.cos(ang) * d - Math.sin(ang) * wob, y: ground.y + Math.sin(ang) * d + Math.cos(ang) * wob, z: 0 };
      const h = heat * (1 - (d / len) * 0.55);
      const col = h > 0.72 ? WHITE : h > 0.1 ? C[clamp(Math.round(h * 8), 1, 6)] : STONE.dark;
      worldLine(ctx, project, prev, wp, STONE.dark, 0.9 * fade);
      worldLine(ctx, project, prev, wp, col, 0.95 * fade);
      if (h > 0.2 && k % 2 === 0) glowPx(ctx, projectWorld(project, wp).x, projectWorld(project, wp).y, 5, C[4], 0.18 * h * fade);
      prev = wp;
    }
  }
}

function drawShockRing(ctx, project, ground, age) {
  if (age < 0 || age > 0.5) return;
  const u = clamp(age / 0.45);
  const r = 6 + 46 * ease.outCubic(u);
  groundRing(ctx, project, ground, { radius: r, color: C[4], alpha: (1 - u) * 0.9 * tailFade(age + HIT), thickness: 2 });
  groundRing(ctx, project, ground, { radius: r * 0.82, color: C[6], alpha: (1 - u) * 0.5 });
}

// ---- drawing helpers: dust -------------------------------------------------------------------------
function drawPuff(ctx, project, wp, r, alpha, color, lit) {
  if (alpha <= 0.02 || r <= 0.5) return;
  const p = projectWorld(project, wp);
  ellipseFill(ctx, p.x, p.y, r, r * 0.8, color, Math.min(1, alpha));
  if (alpha > 0.22) {
    ellipseFill(ctx, p.x - r * 0.22, p.y - r * 0.28, r * 0.58, r * 0.45, lit ? mixHex(color, "#ffffff", 0.4) : color, Math.min(1, alpha * 0.6));
  }
}

function drawDustRoll(ctx, project, ground, facing, age, seed, time) {
  if (age < 0 || age > 1.75) return;
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const fade = tailFade(time);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 12; i += 1) {
      const salt = side > 0 ? 300 : 340;
      const life = randRange(seed, i, salt, 0.6, 1.45);
      const t0 = rand(seed, i, salt + 1) * 0.08;
      const a = age - t0;
      if (a <= 0 || a > life) continue;
      const u = a / life;
      const d0 = randRange(seed, i, salt + 2, 1, 6);
      const speed = randRange(seed, i, salt + 3, 22, 62);
      const dist = d0 + speed * a;
      const lateral = (rand(seed, i, salt + 4) - 0.5) * 7;
      const wx = ground.x + f.x * dist * side + right.x * lateral;
      const wy = ground.y + f.y * dist * side + right.y * lateral;
      const wz = 1 + a * randRange(seed, i, salt + 5, 5, 16);
      const radius = randRange(seed, i, salt + 6, 2.4, 5.2) * (1 + a * 1.15);
      const alpha = Math.pow(1 - u, 1.1) * 0.55 * fade;
      drawPuff(ctx, project, { x: wx, y: wy, z: wz }, radius, alpha, rand(seed, i, salt + 7) > 0.5 ? STONE.dust : STONE.light, true);
    }
    for (let i = 0; i < 7; i += 1) {
      const salt = side > 0 ? 380 : 410;
      const life = randRange(seed, i, salt, 0.7, 1.4);
      const a = age;
      if (a <= 0 || a > life) continue;
      const u = a / life;
      const dist = 4 + randRange(seed, i, salt + 1, 12, 32) * ease.outCubic(u);
      const lateral = (rand(seed, i, salt + 2) - 0.5) * 10;
      const wp = { x: ground.x + f.x * dist * side + right.x * lateral, y: ground.y + f.y * dist * side + right.y * lateral, z: 0.8 + rand(seed, i, salt + 3) * 2.5 };
      drawPuff(ctx, project, wp, 3 + 5 * u, 0.18 * (1 - u) * fade, STONE.dust, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    const t0 = 0.01 + rand(seed, i, 420) * 0.12;
    const a = age - t0;
    const life = randRange(seed, i, 421, 0.5, 1.05);
    if (a <= 0 || a > life) continue;
    const u = a / life;
    const wp = {
      x: ground.x + (rand(seed, i, 422) - 0.5) * 10,
      y: ground.y + (rand(seed, i, 423) - 0.5) * 8,
      z: 1.4 + ease.outCubic(u) * randRange(seed, i, 424, 8, 24),
    };
    drawPuff(ctx, project, wp, randRange(seed, i, 425, 3.2, 6) * (1 + u * 0.5), 0.6 * (1 - u) * fade, rand(seed, i, 426) > 0.5 ? STONE.light : STONE.dust, true);
  }
}

// ---- closed-form ballistic bodies ------------------------------------------------------------------
export function ballistic({ spawnT, x0, y0, vx, vy, vz, z0 = 0, g = G, bounce = 0 }) {
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * g * z0)) / g;
  const vz2 = bounce > 0 ? bounce * (vz + Math.sqrt(2 * g * z0)) : 0;
  const tg2 = bounce > 0 ? (2 * vz2) / g : 0;
  const landT = spawnT + tg1 + tg2;
  const p1 = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: p1.x + vx * tg2, y: p1.y + vy * tg2 };
  return {
    spawnT,
    landT,
    peakZ: z0 + (vz * vz) / (2 * g),
    zAt(t) {
      const age = t - spawnT;
      if (age <= 0) return z0;
      if (age <= tg1) return Math.max(0, z0 + vz * age - 0.5 * g * age * age);
      if (age < tg1 + tg2) {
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
        return { x: p1.x + vx * a2, y: p1.y + vy * a2 };
      }
      return { x: rest.x, y: rest.y };
    },
  };
}

/** Stones thrown forward out of the cut: the first three are big bouncers (acceptance debris). */
export function debrisOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = capture(resolveAnchor, facing);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  return Array.from({ length: 8 }, (_, i) => {
    const big = i < 3;
    const side = rand(S, i, 201) > 0.5 ? 1 : -1;
    const fwd = randRange(S, i, 202, big ? 3 : 0, big ? 24 : 16);
    const lat = randRange(S, i, 203, -7, 7);
    const body = ballistic({
      spawnT: HIT,
      x0: cap.ground.x + right.x * randRange(S, i, 204, -2, 2),
      y0: cap.ground.y + right.y * randRange(S, i, 204, -2, 2),
      vx: f.x * fwd * 2.4 + right.x * lat * 2.2,
      vy: f.y * fwd * 2.4 + right.y * lat * 2.2,
      vz: randRange(S, i, 205, big ? 92 : 62, big ? 128 : 112),
      z0: randRange(S, i, 206, 1, 3),
      bounce: big || side > 0 ? 0.38 : 0,
    });
    return { i, big, side, size: big ? 2 : 1, color: i % 2 ? STONE.body : STONE.shade, glint: rand(S, i, 207) > 0.45, heat: big && rand(S, i, 208) > 0.5 ? randRange(S, i, 209, 0.3, 0.8) : 0, ...body };
  });
}

function drawDebris(ctx, project, t, specs, seed) {
  for (const spec of specs) {
    if (t < spec.spawnT) continue;
    const pos = spec.groundAt(t);
    const z = spec.zAt(t);
    const q = projectWorld(project, { x: pos.x, y: pos.y, z });
    const X = Math.round(q.x);
    const Y = Math.round(q.y);
    const s = spec.size;
    const fade = z > 0.6 ? tailFade(t) : 0.9;
    if (z > 0.6) {
      style(ctx, spec.color, fade);
      ctx.fillRect(X - (s > 1 ? 1 : 0), Y - s, s * 2, s + 1);
      style(ctx, STONE.light, 0.8 * fade);
      ctx.fillRect(X, Y - s, 1, 1);
      const heat = spec.heat > 0 ? clamp(spec.heat - (t - spec.spawnT) * 0.4) : 0;
      if (heat > 0.05) glowPx(ctx, X, Y, 3 + 3 * heat, C[5], 0.3 * heat);
    } else {
      style(ctx, STONE.dark, fade);
      ctx.fillRect(X - s, Y, s * 2 + 1, 1);
      style(ctx, spec.color, fade);
      ctx.fillRect(X - s + 1, Y - 1, Math.max(1, s * 2 - 1), 1);
      if (spec.glint && rand(seed, spec.i, Math.floor(t * 6)) > 0.6) {
        style(ctx, STONE.light, 0.85 * fade);
        ctx.fillRect(X, Y - 1, 1, 1);
      }
    }
  }
  for (const spec of specs) {
    if (t < spec.landT || t > spec.landT + 0.3) continue;
    const age = t - spec.landT;
    const pos = spec.groundAt(t);
    drawPuff(ctx, project, { x: pos.x, y: pos.y, z: 0.8 + age * 2 }, 2 + age * 6, 0.4 * (1 - age / 0.3), STONE.dust, false);
  }
}

/** 34 grit specks thrown forward (upstream 44) plus 26 sparks fanning up. */
export function gritOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = capture(resolveAnchor, facing);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  return Array.from({ length: 34 }, (_, i) => {
    const body = ballistic({
      spawnT: HIT,
      x0: cap.ground.x + right.x * randRange(S, i, 221, -3, 3),
      y0: cap.ground.y + right.y * randRange(S, i, 221, -3, 3),
      vx: f.x * randRange(S, i, 222, 14, 46) + right.x * randRange(S, i, 223, -18, 18),
      vy: f.y * randRange(S, i, 222, 14, 46) + right.y * randRange(S, i, 223, -18, 18),
      vz: randRange(S, i, 224, 36, 100),
      z0: randRange(S, i, 225, 0.5, 2),
    });
    return { i, color: i % 3 === 0 ? STONE.light : STONE.body, ...body };
  });
}

export function sparksOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = capture(resolveAnchor, facing);
  const f = normalizeFacing(facing);
  return Array.from({ length: 26 }, (_, i) => {
    const a = randRange(S, i, 241, -1.25, 1.35);
    const speed = randRange(S, i, 242, 90, 210);
    return {
      i,
      spawnT: HIT,
      life: randRange(S, i, 243, 0.15, 0.5),
      x0: cap.ground.x + f.x * rand(S, i, 244) * 4,
      y0: cap.ground.y + f.y * rand(S, i, 244) * 4,
      vx: f.x * Math.cos(a) * speed,
      vy: f.y * Math.cos(a) * speed,
      vz: 30 + Math.sin(a) * speed,
    };
  });
}

/**
 * Rising embers: a few are born immediately, the rest are shed by the breathing cracks over the first 0.9 s.
 * Every ember has a fixed birth time and life, so its position is a pure function of t.
 */
export function embersOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = capture(resolveAnchor, facing);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  return Array.from({ length: 22 }, (_, i) => {
    const birth = HIT + rand(S, i, 251) * 0.9;
    const life = randRange(S, i, 252, 0.65, 1.5);
    const along = randRange(S, i, 253, -9, 9);
    const side = randRange(S, i, 254, -6, 6);
    const rise = randRange(S, i, 255, 10, 26);
    const sway = randRange(S, i, 256, 3, 8);
    return {
      i,
      birth,
      life,
      x0: cap.ground.x + f.x * along + right.x * side,
      y0: cap.ground.y + f.y * along + right.y * side,
      rise,
      sway,
      phase: rand(S, i, 257) * TAU,
      color: i % 3 === 0 ? C[6] : i % 3 === 1 ? C[5] : C[4],
    };
  });
}

function drawEmbers(ctx, project, t, specs) {
  const fade = tailFade(t);
  for (const spec of specs) {
    const age = t - spec.birth;
    if (age < 0 || age > spec.life) continue;
    const u = age / spec.life;
    const q = projectWorld(project, {
      x: spec.x0 + Math.sin(age * 2.4 + spec.phase) * spec.sway * age,
      y: spec.y0 + Math.cos(age * 1.7 + spec.phase) * spec.sway * 0.5 * age,
      z: 1.5 + age * spec.rise,
    });
    style(ctx, u < 0.3 ? spec.color : u < 0.65 ? C[4] : C[2], (1 - u) * 0.9 * fade);
    pixel(ctx, q.x, q.y);
    if (u < 0.4 && rand(1, spec.i, Math.floor(t * 12)) > 0.5) {
      style(ctx, WHITE, (1 - u) * 0.5 * fade);
      pixel(ctx, q.x + 1, q.y);
    }
  }
}

/** Slivers of hot stone blown out along the floor plane (upstream `sliver`). */
export function sliversOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = capture(resolveAnchor, facing);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  return [-2.5, -1.9, -1.2, -0.6].map((a0, i) => {
    const angle = a0 + randRange(S, i, 261, -0.15, 0.15);
    return {
      i,
      angle,
      r0: 6 + rand(S, i, 262) * 3,
      speed: randRange(S, i, 263, 90, 140),
      arc: randRange(S, i, 264, 0.3, 0.5),
      dirX: f.x * Math.cos(angle) + right.x * Math.sin(angle),
      dirY: f.y * Math.cos(angle) + right.y * Math.sin(angle),
      center: cap.ground,
      dir2X: f.x * Math.cos(angle + Math.PI / 2) + right.x * Math.sin(angle + Math.PI / 2),
      dir2Y: f.y * Math.cos(angle + Math.PI / 2) + right.y * Math.sin(angle + Math.PI / 2),
    };
  });
}

// ---- drawing helpers: target reaction -------------------------------------------------------------
function drawTargetReaction(ctx, project, targetFeet, age, seed, time) {
  if (age < 0 || age > 1.35) return;
  const fade = (1 - clamp(age / 1.35)) * tailFade(time);
  groundDisc(ctx, project, targetFeet, 6 + 5 * clamp(age / 0.45), {
    step: 2,
    alphaAt: (u) => 0.22 * (1 - u) * fade,
    colorAt: () => STONE.dust,
  });
  if (age < 0.4) {
    const p = projectWorld(project, targetFeet);
    for (let i = 0; i < 5; i += 1) {
      const a = Math.PI + rand(seed, i, 111) * TAU * 0.3;
      const d = 8 + rand(seed, i, 112) * 14;
      linePx(ctx, p.x + Math.cos(a) * d * (1 - age / 0.4), p.y + Math.sin(a) * d - 3 * age, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d - 3 * age, STONE.dust, (1 - age / 0.4) * fade * 0.6);
    }
  }
}

// ---- sample contract --------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {Array} oblique draw items
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const cap = capture(resolveAnchor, facing);
  const swing = buildSwing(cap, facing);
  const items = [];
  const groundPoint = { x: cap.ground.x, y: cap.ground.y };
  const glint = arcPoint(swing.arc, swing.arc.theta0);

  // ---- world layer: charge / glint / the cleave arc ----------------------------------------------
  if (time < RAISE) {
    items.push({
      id: "heavy-cleave-charge",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawCharge(ctx, project, glint, time, seed);
      },
    });
  }
  if (time < RAISE + 0.06) {
    items.push({
      id: "heavy-cleave-glint",
      layer: "world",
      groundPoint,
      glintWorld: { x: glint.x, y: glint.y, z: glint.z },
      draw(ctx, project) {
        drawGlint(ctx, project, glint, time, seed);
      },
    });
  }
  const phase = swingPhase(swing, time);
  if (phase && phase.fade > 0.02) {
    const hot = time >= HIT && time < HIT + 0.05 ? 1 : 0;
    items.push({
      id: "heavy-cleave-arc",
      layer: "world",
      groundPoint,
      capture: "target.feet@0.335",
      draw(ctx, project) {
        const tail = phase.tail;
        const head = Math.max(phase.head, tail);
        // the echo rides a slightly smaller radius behind the main crescent
        const echo = { ...swing.arc, R: swing.arc.R * 0.78 };
        drawCrescent(ctx, project, echo, tail, head, { ramp: C, w: swing.echoW, alpha: phase.fade * 0.55, hot, seed: seed + 5 });
        drawCrescent(ctx, project, swing.arc, tail, head, { ramp: C, w: swing.w, alpha: phase.fade, hot, seed });
      },
    });
  }

  // ---- ground layer: white slam star, glowing cracks, hot pool, shock ring, dust ------------------
  if (time >= HIT) {
    const age = time - HIT;
    items.push({
      id: "heavy-cleave-ground",
      layer: "ground",
      groundPoint,
      contactWorld: { x: cap.ground.x, y: cap.ground.y, z: 0 },
      capture: "target.feet@0.335",
      draw(ctx, project) {
        drawCracks(ctx, project, cap.ground, facing, age, seed);
      },
    });
    if (age < 0.4) {
      items.push({
        id: "heavy-cleave-slam",
        layer: "ground",
        groundPoint,
        contactWorld: { x: cap.ground.x, y: cap.ground.y, z: 0 },
        draw(ctx, project) {
          drawFloorStar(ctx, project, cap.ground, facing, age, seed);
        },
      });
    }
    if (age < 0.5) {
      items.push({
        id: "heavy-cleave-shock",
        layer: "ground",
        groundPoint,
        draw(ctx, project) {
          drawShockRing(ctx, project, cap.ground, age);
        },
      });
    }
    if (age < 1.75) {
      items.push({
        id: "heavy-cleave-dust",
        layer: "ground",
        groundPoint,
        draw(ctx, project) {
          drawDustRoll(ctx, project, cap.ground, facing, age, seed, time);
        },
      });
    }
  }

  // ---- world layer: impact star on the target, debris, embers ------------------------------------
  if (time >= HIT) {
    const age = time - HIT;
    if (age <= 0.42) {
      items.push({
        id: "heavy-cleave-impact",
        layer: "world",
        groundPoint: { x: cap.hit.x, y: cap.hit.y },
        actor: "target",
        relativeOrder: 1,
        hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
        capture: "target.hit@0.335",
        draw(ctx, project) {
          drawAirImpact(ctx, project, cap.hit, age, C, seed, 620, 1.3, 0.36);
        },
      });
    }
    const debris = debrisOf(resolveAnchor, facing, seed);
    for (const spec of debris) {
      const at = spec.groundAt(time);
      items.push({
        id: `heavy-cleave-debris-${spec.i}`,
        layer: "world",
        groundPoint: { x: at.x, y: at.y },
        draw(ctx, project) {
          drawDebris(ctx, project, time, [spec], seed);
        },
      });
    }
    const grit = gritOf(resolveAnchor, facing, seed);
    items.push({
      id: "heavy-cleave-grit",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        const fade = tailFade(time);
        for (const spec of grit) {
          if (time < spec.spawnT || time > spec.landT + 0.35) continue;
          const pos = spec.groundAt(time);
          const q = projectWorld(project, { x: pos.x, y: pos.y, z: spec.zAt(time) });
          style(ctx, spec.color, time > spec.landT ? fade * (1 - (time - spec.landT) / 0.35) : fade);
          ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
        }
      },
    });
    const sparks = sparksOf(resolveAnchor, facing, seed);
    items.push({
      id: "heavy-cleave-sparks",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        for (const spark of sparks) {
          const a = time - spark.spawnT;
          if (a < 0 || a > spark.life) continue;
          const u = a / spark.life;
          const q = projectWorld(project, { x: spark.x0 + spark.vx * a, y: spark.y0 + spark.vy * a, z: Math.max(0, spark.vz * a - 260 * a * a) });
          style(ctx, u < 0.4 ? WHITE : u < 0.7 ? C[5] : C[3], 1 - u * u);
          pixel(ctx, q.x, q.y);
        }
      },
    });
    const embers = embersOf(resolveAnchor, facing, seed);
    items.push({
      id: "heavy-cleave-embers",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawEmbers(ctx, project, time, embers);
      },
    });
    const slivers = sliversOf(resolveAnchor, facing, seed);
    if (age < 0.35) {
      items.push({
        id: "heavy-cleave-slivers",
        layer: "world",
        groundPoint,
        draw(ctx, project) {
          const k = clamp((age - 0.02) / 0.2);
          if (k <= 0.02 || k >= 1) return;
          for (const sliver of slivers) {
            const r = sliver.r0 + sliver.speed * (age - 0.02);
            const half = sliver.arc * (1 - 0.4 * k) * 0.5;
            const col = k < 0.4 ? C[6] : k < 0.7 ? C[5] : C[4];
            let prev = null;
            for (let j = 0; j <= 8; j += 1) {
              const a = (j / 8 - 0.5) * half * 2;
              const ca = Math.cos(a);
              const sa = Math.sin(a);
              const wp = {
                x: sliver.center.x + (sliver.dirX * ca + sliver.dir2X * sa) * r,
                y: sliver.center.y + (sliver.dirY * ca + sliver.dir2Y * sa) * r,
                z: 0.8,
              };
              const q = projectWorld(project, wp);
              if (prev) linePx(ctx, prev.x, prev.y, q.x, q.y, col, (1 - k) * 0.9);
              prev = q;
            }
          }
        },
      });
    }
    const targetFeetNow = queryAnchor(resolveAnchor, "target", "feet", time, facing);
    items.push({
      id: "heavy-cleave-target-dust",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawTargetReaction(ctx, project, targetFeetNow, age, seed, time);
      },
    });
    // the smolder on the cut keeps the very last frames alive
    if (age > 0.6) {
      items.push({
        id: "heavy-cleave-smolder",
        layer: "world",
        groundPoint,
        draw(ctx, project) {
          const k = clamp((age - 0.6) / 0.9) * tailFade(time);
          const p = projectWorld(project, cap.ground);
          glowPx(ctx, p.x, p.y, 9, C[3], 0.18 * k);
          for (let i = 0; i < 4; i += 1) {
            const a = rand(seed, i, 271) * TAU;
            const r = randRange(seed, i, 272, 1, 6);
            const q = projectWorld(project, { x: cap.ground.x + Math.cos(a) * r, y: cap.ground.y + Math.sin(a) * r, z: 0.8 });
            style(ctx, i % 2 ? C[4] : C[3], 0.5 * k);
            pixel(ctx, q.x, q.y);
          }
        },
      });
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx heavy-cleave, MIT) for the horizontal reference canvas. */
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

// ---- telemetry / acceptance hooks -------------------------------------------------------------------
export function arcGeometry(resolveAnchor, facing = EAST) {
  const cap = capture(resolveAnchor, facing);
  const swing = buildSwing(cap, facing);
  return {
    hitT: HIT,
    capture: cap,
    center: swing.arc.center,
    radius: swing.arc.R,
    hitTheta: swing.arc.hitTheta,
    strike: { ...cap.ground },
    hitPoint: { ...cap.hit },
    start: arcPoint(swing.arc, swing.arc.theta0),
    end: arcPoint(swing.arc, swing.arc.theta1),
    glint: arcPoint(swing.arc, swing.arc.theta0),
  };
}

export function slamGround(resolveAnchor, facing = EAST) {
  const cap = capture(resolveAnchor, facing);
  return { t: HIT, sourceActor: "target", sourceHook: "feet", sourceWorld: cap.targetFeet, contactWorld: { x: cap.ground.x, y: cap.ground.y, z: 0 } };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    raise: RAISE,
    swing: SWING,
    hit: HIT,
    stop: STOP,
    hold: 0.05,
    trail: TRAIL,
    duration: DURATION,
    targetGap: TARGET_GAP,
    knockback: KNOCKBACK,
    lift: LIFT,
  }),
  capture,
  targetMoveAt,
  buildSwingArc,
  buildSwing,
  arcPoint,
  angleAt,
  swingPhase,
  arcGeometry,
  slamGround,
  glintPoint,
  debrisOf,
  gritOf,
  sparksOf,
  embersOf,
  sliversOf,
  ballistic,
});