// Sample — pixelfx melee/scythe-reap (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/melee/scythe-reap.js` (vendored byte-identically under ../vendor/pixelfx,
// MIT — see PROVENANCE.md). Beats preserved: the cold gathers on the blade (WIND, 0.08 s), then one slow, huge dark
// crescent reaps round the front with a pale ghostly edge (SWEEP, 0.08 -> 0.42 s) and the hit lands at 0.14 s; the
// blade hangs (HANG, 0.42 -> 0.56 s); then the crescent tears away from its tail into curling wisps and cold
// vapour (TEAR, 0.56 -> 1.11 s) which drift up and fade out over the long tail (2.1 s total).
//
// Oblique rebuild (world coordinates, facing-relative):
//   * the target is staged GAP = 34 world units ahead of the caster's start along the selected ground facing and is
//     shoved KNOCKBACK = 9 world units along it after the hit (a small lift parabola, floor again at the end).
//   * the reap is a huge world-space circle in the vertical plane (hand -> target chest) x up, captured once at the
//     hit beat: it sweeps ~174 degrees from high over the head down through the target's chest and past it along
//     the floor. The swing clock is authored so the edge passes exactly through
//     `resolveAnchor("target","hit",0.14)` on the 0.14 s hit beat (head fraction 0.441 of the arc) and then keeps
//     dragging slowly to the hang.
//   * the tear is closed-form: every wisp has a fixed anchor on the captured arc, a fixed spawn time (the moment the
//     tearing tail reaches it) and a fixed life; its curling thread is a pure function of its age, so any frame can
//     be rendered straight from its timestamp.
//   * floor content (cold shadow mark, dust) is ground layer at the target's captured feet; the pale ghost impact,
//     blade, wisps, mist and motes are world layer with real z.
//
// Determinism: pure frame function of (t, seed, facing, resolveAnchor); no module state, hash random only.

import {
  TAU,
  clamp,
  ease,
  fitPalette,
  len3,
  normalizeFacing,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  seg,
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
import * as original from "../vendor/pixelfx/src/fx/melee/scythe-reap.js";

export const id = "scythe-reap";
export const name = "巨镰收割";
export const referenceEffectId = "pixelfx:melee/scythe-reap";
export const duration = 2.1; // upstream meta.duration
export const loop = false;
export const defaultSeed = 13; // upstream options.seed
export const description =
  "巨镰收割：0.08s 起挥，缓慢巨大暗色新月绕身扫过、苍白鬼边，0.14s 命中；0.42s 悬停，0.56~1.11s 弧尾撕裂成卷须 + 冷雾上升，余雾拖到 2.1s 收尾；目标沿朝向被击退 9 世界单位。斜俯视以巨型竖平面世界弧重建收割轨迹。";

export const keyframes = Object.freeze([
  { t: 0.08, label: "起挥" },
  { t: 0.14, label: "命中" },
  { t: 0.42, label: "悬停" },
  { t: 0.56, label: "开始撕裂" },
  { t: 0.9, label: "卷须 / 冷雾" },
  { t: 1.11, label: "新月散尽" },
  { t: 2.0, label: "余雾飘散" },
]);

// ---- timeline (seconds; mirrors the upstream file) -------------------------------------------------
const DURATION = 2.1;
const WIND = 0.08; // the cold gathers / the edge sets off
const SWEEP = 0.34; // ...and reaches the end of the reap after SWEEP seconds
const HANG = 0.14; // the crescent hangs at the end of the sweep
const TEAR = 0.55; // ...then tears away from its tail into wisps
const T0 = WIND; // 0.08
const T1 = WIND + SWEEP; // 0.42
const T2 = T1 + HANG; // 0.56
const T3 = T2 + TEAR; // 1.11
const HIT = 0.14; // upstream hits[0].t
const STOP = 0.12; // upstream hits[0].stop (represented by the impact star/mist, not by shifting the sweep)
const G = 300;

// ---- facing-relative staging (world units) ---------------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 });
const EAST = Object.freeze({ x: 1, y: 0 });
const TARGET_GAP = 34;
const KNOCKBACK = 9;
const LIFT = 4;

function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalizeFacing(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalizeFacing(context);
  }
  return EAST;
}

/** Absolute target foot position at t: staged ahead, shoved back after the reap, with a small lift arc. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  const shoved = KNOCKBACK * smooth(HIT, HIT + 0.26, time);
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
const R = fitPalette(UP.palette, 8, ["#07040c", "#140a22", "#24113a", "#3b1d58", "#5a3a82", "#7fd6c0", "#d8fff2", "#ffffff"]);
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

/** Fixed-time captures: the reap commits to hand/chest/feet at the upstream hit beat only. */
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

// ---- world-space reap arc ---------------------------------------------------------------------------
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
  const back = opts.back ?? 1.34;
  const front = opts.front ?? 1.7;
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

/** Progress of the edge along the arc at time t; clocks: WIND -> T1 reach the end, then the hang/tear phases. */
export function headProgress(t) {
  return ease.outCubic(seg(t, T0, T1));
}
/** The head fraction the edge must have at the hit beat so it passes exactly through the captured chest point. */
const HIT_FRACTION = headProgress(HIT);

/** The reap swing: giant, dark, pale-edged; `front` is chosen so theta(HIT) === hitTheta exactly. */
export function buildSwing(cap, facing) {
  const front = 1.7;
  const back = (HIT_FRACTION / (1 - HIT_FRACTION)) * front;
  const arc = buildSwingArc(cap.hand, cap.hit, facing, { dir: -1, back, front });
  return Object.freeze({ id: "reap", arc, t0: T0, sweep: T1 - T0, hitT: HIT, hitFraction: HIT_FRACTION, w: 15 });
}

/** Phase of the reap: head / tail progress, tearing amount and the crescent fade. */
export function phaseAt(t) {
  const head = headProgress(t);
  const tail = smooth(T2, T3, t);
  const tearing = clamp((t - T2) / TEAR);
  const fade = 1 - smooth(T3, T3 + 0.2, t);
  return { head, tail, tearing, fade, setOff: t >= T0, hit: t >= HIT };
}

// ---- drawing helpers: the huge dark crescent with a pale ghostly edge -------------------------------
function drawCrescent(ctx, project, arc, p0, p1, opts) {
  const span = p1 - p0;
  if (span < 0.008 || opts.alpha <= 0.02) return;
  const hot = opts.hot ?? 0;
  const center = projectWorld(project, arc.center);
  const arcSpan = Math.abs(angleAt(arc, p1) - angleAt(arc, p0));
  const steps = Math.max(18, Math.ceil((arcSpan * arc.R) / 1.2));
  const body = hot > 0.1 ? R[6] : R[3];
  const rim = hot > 0.1 ? R[7] : R[6];
  const deep = hot > 0.1 ? R[5] : R[2];
  const darkest = R[0];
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
      // lens: thickest in the middle of the visible smear (upstream slash `lens` recipe)
      const prof = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.62)), 0.7);
      const hw = Math.max(1, Math.round(1 + opts.w * prof));
      const flicker = rand(opts.seed, i, 233) > 0.94 ? 1 : 0;
      for (let k = -hw - 1; k <= hw + 1 + flicker; k++) {
        const rel = k / (hw + 1);
        const c = rel > 0.52 ? rim : rel > 0.08 ? body : rel > -0.42 ? deep : darkest;
        style(ctx, c, opts.alpha * (hot > 0.1 ? 1 : 0.86 + 0.14 * prof));
        pixel(ctx, q.x + nx * k, q.y + ny * k);
      }
      // the pale ghostly edge: a bright 1 px line along the outer rim
      if (i % 2 === 0) {
        style(ctx, hot > 0.1 ? WHITE : R[6], opts.alpha * 0.6);
        pixel(ctx, q.x + nx * (hw + 2), q.y + ny * (hw + 2));
      }
      if (i % 5 === 2 && hw > 3) {
        glowPx(ctx, q.x + nx * (hw + 2), q.y + ny * (hw + 2), 4 + opts.w * 0.28, R[5], (hot > 0.1 ? 0.4 : 0.14) * opts.alpha);
      }
    }
    prev = q;
  }
  // the leading point: a cold star rather than a white-hot edge
  const headP = projectWorld(project, arcPoint(arc, angleAt(arc, p1)));
  sparkle(ctx, headP.x, headP.y, Math.round(2 + 2 * (hot > 0.1 ? 1 : 0)), WHITE, R[6], opts.alpha * 0.9);
  glowPx(ctx, headP.x, headP.y, 14, R[5], 0.45 * opts.alpha);
  // a dotted ghost trace of the torn-away part of the arc
  let prevDot = null;
  for (let i = 0; i <= 18; i += 1) {
    const th = arc.theta0 + (angleAt(arc, Math.max(0.001, p0)) - arc.theta0) * (i / 18);
    const q = projectWorld(project, arcPoint(arc, th));
    if (prevDot) {
      style(ctx, R[4], 0.2 * opts.alpha * (i / 18));
      pixel(ctx, q.x, q.y);
    }
    prevDot = q;
  }
}

function drawGhostEcho(ctx, project, arc, p0, p1, alpha, seed) {
  if (alpha <= 0.02) return;
  const center = projectWorld(project, arc.center);
  const steps = Math.max(12, Math.ceil((Math.abs(angleAt(arc, p1) - angleAt(arc, p0)) * arc.R) / 3));
  let prev = null;
  for (let i = 0; i <= steps; i += 1) {
    const p = p0 + (p1 - p0) * (i / steps);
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
      const off = 6 + Math.round(3 * Math.sin(i * 0.7 + seed));
      style(ctx, i % 3 === 0 ? R[6] : R[4], alpha * (0.5 + 0.5 * Math.sin(i * 0.9)));
      pixel(ctx, q.x + nx * off, q.y + ny * off);
    }
    prev = q;
  }
}

// ---- drawing helpers: pale impact star / cold motes -------------------------------------------------
function drawPaleImpact(ctx, project, world, age, seed, scale = 1, life = 0.42) {
  if (age < 0 || age > life) return;
  const p = projectWorld(project, world);
  const hot = 1 - smooth(0, 0.07, age);
  if (hot > 0.02) {
    disc(ctx, p.x, p.y, 2 + 6 * hot * scale, WHITE, 0.85 * hot);
    glowPx(ctx, p.x, p.y, 16 + 10 * hot, R[5], 0.55 * hot);
    glowPx(ctx, p.x, p.y, 8, R[6], 0.7 * hot);
  }
  const pop = ease.outBack(clamp(age / 0.06)) * (1 - smooth(0.08, 0.3, age));
  if (pop > 0.03) {
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * TAU + rand(seed, i, 331) * 0.7;
      const len = (7 + rand(seed, i, 332) * 10) * pop * scale;
      const x1 = p.x + Math.cos(a) * len;
      const y1 = p.y + Math.sin(a) * len;
      linePx(ctx, p.x + Math.cos(a) * 2, p.y + Math.sin(a) * 2, x1, y1, age < 0.06 ? WHITE : R[6], pop * 0.8);
      sparkle(ctx, x1, y1, 1, WHITE, R[5], pop);
    }
    const r = 3 + 13 * ease.outCubic(clamp(age / 0.24));
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * TAU;
      style(ctx, age < 0.07 ? WHITE : i % 2 ? R[6] : R[5], (1 - clamp(age / 0.26)) * 0.65);
      pixel(ctx, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r * 0.85);
    }
  }
  // cold ghost sparks sink and fade (a reap pulls them down/up slowly, not a hot fan)
  for (let i = 0; i < 10; i += 1) {
    const lifeS = randRange(seed, i, 333, 0.2, 0.5);
    if (age > lifeS) continue;
    const dir = rand(seed, i, 334) * TAU;
    const speed = randRange(seed, i, 335, 10, 34);
    const u = age / lifeS;
    const wx = world.x + Math.cos(dir) * speed * age;
    const wy = world.y + Math.sin(dir) * speed * age;
    const wz = (world.z ?? 0) + randRange(seed, i, 336, -6, 18) * age - 40 * age * age;
    const q = projectWorld(project, { x: wx, y: wy, z: Math.max(0, wz) });
    style(ctx, u < 0.4 ? WHITE : u < 0.75 ? R[6] : R[4], 1 - u * u);
    pixel(ctx, q.x, q.y);
  }
}

function drawColdMotes(ctx, project, cap, arc, t, seed) {
  const alive = t >= T0 - 0.02 && t <= T3 + 0.35;
  if (!alive) return;
  const k = clamp((t - (T0 - 0.02)) / 0.2);
  for (let i = 0; i < 12; i += 1) {
    const phase = (t * 0.9 + rand(seed, i, 341)) % 1;
    const q0 = t - phase * 0.9;
    const u = clamp(q0 / DURATION);
    const wp = arcPoint(arc, angleAt(arc, u));
    const off = randRange(seed, i, 342, 6, 16);
    const ang = rand(seed, i, 343) * TAU;
    const q = projectWorld(project, { x: wp.x + Math.cos(ang) * off, y: wp.y + Math.sin(ang) * off, z: wp.z + phase * 10 });
    style(ctx, phase < 0.5 ? R[6] : R[5], 0.55 * k * (1 - phase));
    pixel(ctx, q.x, q.y);
  }
}

// ---- drawing helpers: floor mark / dust ------------------------------------------------------------
function drawColdGround(ctx, project, ground, t, seed) {
  const age = t - HIT;
  if (age < 0) return;
  // the frost scar is kept at a low alpha until the sample end (one-shot residue contract)
  const fade = 0.16 + 0.5 * (1 - smooth(T3, DURATION, t));
  if (fade <= 0.02) return;
  groundDisc(ctx, project, ground, 11, {
    step: 1,
    alphaAt: (u) => (u < 0.5 ? 0.34 : 0.22) * fade,
    colorAt: (u) => (u < 0.45 ? R[0] : u < 0.75 ? R[1] : R[2]),
  });
  groundRing(ctx, project, ground, { radius: 10.4, color: R[4], alpha: 0.3 * fade });
  groundRing(ctx, project, ground, { radius: 7.6, color: R[2], alpha: 0.35 * fade });
  // the pale frost scar left where the ghost edge crossed the floor
  for (let i = 0; i < 7; i += 1) {
    const a = rand(seed, i, 351) * TAU;
    const d = randRange(seed, i, 352, 3, 10);
    const q = projectWorld(project, { x: ground.x + Math.cos(a) * d, y: ground.y + Math.sin(a) * d, z: 0.6 });
    style(ctx, i % 2 ? R[5] : R[6], 0.35 * fade);
    pixel(ctx, q.x, q.y);
  }
}

function drawMistPuffs(ctx, project, t, puffs, time) {
  const fade = tailFade(time);
  for (const puff of puffs) {
    const age = t - puff.birth;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const wp = {
      x: puff.x + Math.sin(age * 1.3 + puff.phase) * puff.sway * age,
      y: puff.y + Math.cos(age * 1.1 + puff.phase) * puff.sway * 0.6 * age,
      z: puff.z + age * puff.rise,
    };
    const p = projectWorld(project, wp);
    const radius = puff.radius * (1 + u * 0.9);
    ellipseFill(ctx, p.x, p.y, radius, radius * 0.78, u < 0.4 ? R[6] : R[5], (1 - u) * 0.3 * fade);
    if (u < 0.5) glowPx(ctx, p.x, p.y, 6, R[4], 0.16 * (1 - u) * fade);
  }
}

// ---- closed-form tear wisps / mist ------------------------------------------------------------------
/**
 * Every wisp is born on the captured arc at the moment the tearing tail reaches its fraction, then rises and curls
 * outward. Spawn time, anchor and life are fixed -> a pure function of the render time.
 */
export function wispsOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = capture(resolveAnchor, facing);
  const swing = buildSwing(cap, facing);
  const dir = { x: cap.ground.x - cap.casterFeet.x, y: cap.ground.y - cap.casterFeet.y };
  const dl = Math.hypot(dir.x, dir.y) || 1;
  const outward = { x: dir.x / dl, y: dir.y / dl };
  const side = rightOf(outward);
  const COUNT = 16;
  return Array.from({ length: COUNT }, (_, j) => {
    const q = (j + 0.5) / COUNT;
    const anchor = arcPoint(swing.arc, angleAt(swing.arc, q));
    // the tear front is smooth(T2,T3) -> invert it approximately (the wisps are visual only)
    const spawnT = T2 + q * (T3 - T2);
    return {
      j,
      q,
      anchor,
      spawnT,
      life: randRange(S, j, 301, 0.55, 0.95),
      drift: randRange(S, j, 302, 3, 10),
      rise: randRange(S, j, 303, 12, 30),
      sway: randRange(S, j, 304, 4, 11),
      phase: rand(S, j, 305) * TAU,
      side: rand(S, j, 306) > 0.5 ? 1 : -1,
      outward,
      lateral: side,
    };
  });
}

function drawWisps(ctx, project, t, wisps) {
  for (const w of wisps) {
    const age = t - w.spawnT;
    if (age < 0 || age > w.life) continue;
    const u = age / w.life;
    const N = 7;
    let prev = null;
    for (let k = 0; k <= N; k += 1) {
      const a = (age * k) / N;
      const f = k / N;
      const sway = Math.sin(a * 4.2 + w.phase) * w.sway * a * 0.6;
      const wp = {
        x: w.anchor.x + w.outward.x * w.drift * a + w.lateral.x * sway,
        y: w.anchor.y + w.outward.y * w.drift * a + w.lateral.y * sway,
        z: w.anchor.z + a * w.rise + Math.sin(a * 3 + w.phase) * 2,
      };
      const q = projectWorld(project, wp);
      if (prev) {
        const col = f > 0.72 ? R[7] : f > 0.4 ? R[6] : R[4];
        linePx(ctx, prev.x, prev.y, q.x, q.y, col, (1 - u) * (0.35 + 0.6 * f));
      }
      prev = q;
    }
    if (u < 0.6) {
      const head = prev;
      glowPx(ctx, head.x, head.y, 5, R[5], 0.25 * (1 - u));
      style(ctx, WHITE, 0.6 * (1 - u));
      pixel(ctx, head.x, head.y);
    }
  }
}

/** Cold vapour: slow pale puffs rising around the cut, born over the whole reap and lingering to the end. */
export function mistOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = capture(resolveAnchor, facing);
  const right = rightOf(normalizeFacing(facing));
  return Array.from({ length: 16 }, (_, i) => {
    // births are spread deterministically over the reap; the last three puffs are authored long-lived so the
    // cold vapour is still visible on the very last frames (one-shot residue).
    const birth = 0.04 + (i / 16) * 1.1 + rand(S, i, 361) * 0.05;
    return {
      i,
      birth,
      life: i >= 13 ? randRange(S, i, 362, 1.2, 1.35) : randRange(S, i, 362, 0.7, 1.1),
      x: cap.ground.x + right.x * randRange(S, i, 363, -12, 12) + (rand(S, i, 364) - 0.5) * 8,
      y: cap.ground.y + right.y * randRange(S, i, 363, -12, 12) + (rand(S, i, 364) - 0.5) * 6,
      z: 1 + rand(S, i, 365) * 6,
      rise: randRange(S, i, 366, 4, 12),
      sway: randRange(S, i, 367, 1.5, 4),
      radius: randRange(S, i, 368, 2.4, 4.4),
      phase: rand(S, i, 369) * TAU,
    };
  });
}

// ---- drawing helpers: target reaction -------------------------------------------------------------
function drawTargetReaction(ctx, project, targetFeet, age, seed, time) {
  if (age < 0 || age > 1.4) return;
  const fade = (1 - clamp(age / 1.4)) * tailFade(time);
  groundDisc(ctx, project, targetFeet, 6 + 5 * clamp(age / 0.5), {
    step: 2,
    alphaAt: (u) => 0.2 * (1 - u) * fade,
    colorAt: () => R[1],
  });
  if (age < 0.4) {
    const p = projectWorld(project, targetFeet);
    for (let i = 0; i < 5; i += 1) {
      const a = Math.PI + rand(seed, i, 371) * TAU * 0.3;
      const d = 8 + rand(seed, i, 372) * 14;
      linePx(ctx, p.x + Math.cos(a) * d * (1 - age / 0.4), p.y + Math.sin(a) * d - 3 * age, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d - 3 * age, R[2], (1 - age / 0.4) * fade * 0.6);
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
  const phase = phaseAt(time);
  const items = [];
  const groundPoint = { x: cap.ground.x, y: cap.ground.y };

  // ---- ground layer: cold shadow mark + target dust ----------------------------------------------
  if (time >= HIT) {
    items.push({
      id: "scythe-reap-ground",
      layer: "ground",
      groundPoint,
      contactWorld: { x: cap.ground.x, y: cap.ground.y, z: 0 },
      capture: "target.feet@0.14",
      draw(ctx, project) {
        drawColdGround(ctx, project, cap.ground, time, seed);
      },
    });
    const targetFeetNow = queryAnchor(resolveAnchor, "target", "feet", time, facing);
    items.push({
      id: "scythe-reap-target-dust",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawTargetReaction(ctx, project, targetFeetNow, time - HIT, seed, time);
      },
    });
  }

  // ---- world layer: cold gathering, the giant crescent, its ghost echo ----------------------------
  if (time <= T3 + 0.4) {
    items.push({
      id: "scythe-reap-cold",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawColdMotes(ctx, project, cap, swing.arc, time, seed);
      },
    });
  }
  const bladeAlive = phase.head - phase.tail > 0.008 && phase.fade > 0.02;
  if (bladeAlive) {
    const hot = time >= HIT - 0.01 && time < HIT + 0.08 ? 1 : 0;
    items.push({
      id: "scythe-reap-blade",
      layer: "world",
      groundPoint,
      capture: "target.hit@0.14",
      arcCenter: { ...swing.arc.center },
      draw(ctx, project) {
        drawCrescent(ctx, project, swing.arc, phase.tail, phase.head, { alpha: phase.fade, hot, seed, w: swing.w });
        if (time < T2 + 0.1) drawGhostEcho(ctx, project, swing.arc, phase.tail, phase.head, 0.24 * phase.fade, seed);
      },
    });
  }
  // the edge's point glints cold as it sets off and where it stops
  if (time < T0 + 0.05) {
    items.push({
      id: "scythe-reap-glint",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        const k = clamp(time / 0.04) * (1 - smooth(WIND - 0.02, WIND + 0.05, time));
        const p0 = projectWorld(project, arcPoint(swing.arc, swing.arc.theta0));
        sparkle(ctx, p0.x, p0.y, Math.round(2 + 5 * k), R[6], R[5], 0.6 * k);
        glowPx(ctx, p0.x, p0.y, 12, R[5], 0.3 * k);
      },
    });
  }
  if (time >= T1 && time < T1 + 0.34) {
    items.push({
      id: "scythe-reap-stop",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        const g = time - T1 + 0.06;
        const k = ease.outBack(clamp(g / 0.06)) * (1 - g / 0.34);
        const p1 = projectWorld(project, arcPoint(swing.arc, swing.arc.theta1));
        sparkle(ctx, p1.x, p1.y, Math.round(2 + 7 * k), WHITE, R[6], 0.65 * k);
        glowPx(ctx, p1.x, p1.y, 16, R[5], 0.35 * k);
      },
    });
  }

  // ---- world layer: pale impact on the target ----------------------------------------------------
  if (time >= HIT && time - HIT <= 0.46) {
    items.push({
      id: "scythe-reap-impact",
      layer: "world",
      groundPoint: { x: cap.hit.x, y: cap.hit.y },
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
      capture: "target.hit@0.14",
      draw(ctx, project) {
        drawPaleImpact(ctx, project, cap.hit, time - HIT, seed, 1.35, 0.44);
      },
    });
  }

  // ---- world layer: the tear -> curling wisps + cold vapour --------------------------------------
  if (time >= T2 - 0.02 && time <= DURATION) {
    const wisps = wispsOf(resolveAnchor, facing, seed);
    items.push({
      id: "scythe-reap-wisps",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawWisps(ctx, project, time, wisps);
      },
    });
  }
  const mist = mistOf(resolveAnchor, facing, seed);
  items.push({
    id: "scythe-reap-mist",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      drawMistPuffs(ctx, project, time, mist, time);
    },
  });
  // a faint ground haze keeps the very last frames alive after the crescent is gone
  if (time >= T2) {
    items.push({
      id: "scythe-reap-haze",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        const k = clamp((time - T2) / 0.4) * tailFade(time);
        groundDisc(ctx, project, cap.ground, 16, {
          step: 2,
          alphaAt: (u) => 0.12 * (1 - u) * k,
          colorAt: (u) => (u > 0.65 ? R[4] : R[2]),
        });
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx scythe-reap, MIT) for the horizontal reference canvas. */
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
  const headAtHit = headProgress(HIT);
  return {
    hitT: HIT,
    capture: cap,
    center: swing.arc.center,
    radius: swing.arc.R,
    hitTheta: swing.arc.hitTheta,
    strike: { ...cap.hit },
    start: arcPoint(swing.arc, swing.arc.theta0),
    end: arcPoint(swing.arc, swing.arc.theta1),
    headAtHit,
    headThetaAtHit: angleAt(swing.arc, headAtHit),
    passThroughHit: arcPoint(swing.arc, swing.arc.hitTheta),
  };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    wind: WIND,
    sweep: SWEEP,
    hang: HANG,
    tear: TEAR,
    t0: T0,
    t1: T1,
    t2: T2,
    t3: T3,
    hit: HIT,
    stop: STOP,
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
  headProgress,
  phaseAt,
  arcGeometry,
  wispsOf,
  mistOf,
});