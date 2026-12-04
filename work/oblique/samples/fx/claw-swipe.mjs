// Sample — Pixelfx melee/claw-swipe, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/melee/claw-swipe.js` at 5294518c (MIT; vendored copy in ../vendor/pixelfx/,
// provenance there). Original beats kept: three claw marks rake down one after another (index * STAGGER = 0.04 s,
// each tears open over RAKE = 0.05 s, hits at 0.04 / 0.08 / 0.12 s), the wounds cool through white-hot, orange and
// red, close up from both ends after CLOSE0 = 0.16 s over CLOSE = 0.30 s, leave a dotted red scar, and throw hot
// flecks and drips while a knee-high dust puff drifts off the floor. The whole swipe is 0.9 s, unchanged.
//
// Oblique rebuild:
//   * the target is staged GAP world units ahead of the caster along the selected ground facing (the built-in
//     target sits 152 units away, which is a projectile range, not a claw range) and is shoved back along that
//     facing by the three hits;
//   * each mark is a *world-space* rake: a three-dimensional band from an upper point to a lower point across the
//     front of the target, built from the hit point captured at that mark's fixed hit time. The band is projected
//     point by point and widened along the screen normal, so the three rakes rotate correctly for all eight facings
//     and keep their depth sorting against the target (`relativeOrder: +1`);
//   * the capture is committed once per mark at its own hit time (0.04 / 0.08 / 0.12 s); a caster or target that
//     moves afterwards cannot move the earlier marks — that is what makes jump-to-time exact;
//   * colour is the upstream fire-claw ramp: white-hot at the tearing head, then orange, then deep red as it cools;
//     the closed portions remain as a dotted scar while hot flecks and drips fall under their own gravity.

import { PALETTES, TAU, clamp, ease, fitPalette, lerp, rand, randRange, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import { disc, glowPx, groundDisc, linePx, pixel, projectWorld, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/melee/claw-swipe.js";

export const id = "claw-swipe";
export const name = "三连爪击";
export const referenceEffectId = "pixelfx:melee/claw-swipe";
export const duration = 0.9; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 8;
export const description =
  "三道爪痕依次向下撕开（0.04/0.08/0.12s 命中）：白热→橙→红冷却，0.16s 起从两端闭合留下点状红疤；热屑与滴落物随重力飞散，膝高尘土飘向施法者，目标沿朝向被三段击退。";

export const keyframes = Object.freeze([
  { t: 0, label: "起爪" },
  { t: 0.04, label: "第一道爪痕命中" },
  { t: 0.08, label: "第二道爪痕命中" },
  { t: 0.12, label: "第三道爪痕命中" },
  { t: 0.16, label: "开始从两端闭合" },
  { t: 0.46, label: "完全闭合 / 红疤" },
  { t: 0.66, label: "热屑与尘土落定" },
]);

// ---- upstream cue timing (s) ---------------------------------------------------------------------
const RAKE = 0.05; // each mark tears open over RAKE
const STAGGER = 0.04; // mark i starts at i * STAGGER
const HITS = Object.freeze([0.04, 0.08, 0.12]); // upstream hits[].t
const CLOSE0 = 0.16; // the wound starts closing
const CLOSE = 0.3; // ...over CLOSE seconds
const HEAT_LIFE = 0.42; // upstream heatAt: 1 - (t - t0) / 0.42
const DURATION = 0.9;
const GAP = 26; // melee staging: target stands this far ahead of the caster along the facing
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot (BATCH1 contract section 5)
const EAST = Object.freeze({ x: 1, y: 0 });

const RAMP = fitPalette(PALETTES.fire, 8);
const INK = "#1a1422";
const WHITE = "#ffffff";

const normalize = (facing) => {
  const x = Number(facing?.x ?? 1);
  const y = Number(facing?.y ?? 0);
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
};
const rightOf = (facing) => ({ x: -facing.y, y: facing.x });
/** Exponential ease-out (the upstream slash head whips out faster than a cubic). */
const outExpo = (k) => (k >= 1 ? 1 : 1 - Math.pow(2, -10 * Math.max(0, k)));
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalize(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalize(context);
  }
  return EAST;
}

// ---- facing-relative movement (world units) ------------------------------------------------------
// Upstream pushes 0.9 + 0.9 + 1.4 sprite px; at the oblique scale that reads as a real stagger, so each hit
// shoves the target 3 / 3 / 5 world units back along the facing (11 units total).
const SHOVES = Object.freeze([3, 3, 5]);
const KNOCKBACK = SHOVES[0] + SHOVES[1] + SHOVES[2];
const CASTER_LUNGE = 4; // the caster leans in for the swipe and settles back (upstream pose x -6 -> 3 -> -6)

/** Target foot position at t: staged ahead of the caster start, shoved by each landed hit. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  const shoved =
    SHOVES[0] * smooth(HITS[0], HITS[0] + 0.05, time) +
    SHOVES[1] * smooth(HITS[1], HITS[1] + 0.05, time) +
    SHOVES[2] * smooth(HITS[2], HITS[2] + 0.08, time);
  // a tiny vertical hop on the last, heaviest rake
  const u = seg(time, HITS[2], HITS[2] + 0.24);
  const lift = u <= 0 || u >= 1 ? 0 : 1.6 * Math.sin(Math.PI * u);
  const reach = GAP + shoved;
  return { x: START.x + facing.x * reach, y: START.y + facing.y * reach, z: lift };
}

/** Caster foot position at t: a short facing-relative lunge through the rakes, then back to the start. */
export function casterMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  const out = smooth(0, 0.12, time) * (1 - smooth(0.3, 0.56, time));
  return { x: START.x + facing.x * CASTER_LUNGE * out, y: START.y + facing.y * CASTER_LUNGE * out, z: 0 };
}

export const scene = Object.freeze({
  caster: Object.freeze({ moveAt: casterMoveAt }),
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) -----------------------
function fallbackAnchor(actor, hook, time, facing = EAST) {
  const f = normalize(facing);
  const feet = actor === "target" ? targetMoveAt(time, { facing: f }) : casterMoveAt(time, { facing: f });
  if (hook === "feet") return { ...feet };
  const toward = actor === "target" ? { x: -f.x, y: -f.y } : { x: f.x, y: f.y };
  if (hook === "hand") return { x: feet.x + toward.x * 5.6, y: feet.y + toward.y * 5.6, z: feet.z + 16.2 };
  return { x: feet.x + toward.x * 1.2, y: feet.y + toward.y * 1.2, z: feet.z + 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

// ---- fixed-time capture -------------------------------------------------------------------------
// Each mark is captured at its own hit time: the target hit point (where the rake tears in), the target feet
// (dust) and the caster hand (the rake's upper end is built relative to the hand so it reads as a claw).
const MARK_LATERAL = Object.freeze([-4.4, 0, 4.4]); // sideways spread across the target's chest
const MARK_DROP = Object.freeze([0, 2.2, 4.4]); // each rake ends a little lower than the last
const MARK_LEN = Object.freeze([34, 32, 30]); // world-space length of the rake band

/** Everything the swipe commits to, queried at the three fixed hit times. */
export function castAnchors(resolveAnchor, facing = EAST) {
  const f = normalize(facing);
  const right = rightOf(f);
  const marks = HITS.map((hitT, index) => {
    const hit = queryAnchor(resolveAnchor, "target", "hit", hitT, f);
    const feet = queryAnchor(resolveAnchor, "target", "feet", hitT, f);
    const hand = queryAnchor(resolveAnchor, "caster", "hand", hitT, f);
    const strike = {
      x: hit.x + right.x * MARK_LATERAL[index],
      y: hit.y + right.y * MARK_LATERAL[index],
      z: hit.z - MARK_DROP[index],
    };
    // the rake travels from above the strike point down through it, tilted slightly along the facing
    const half = MARK_LEN[index] / 2;
    const start = { x: strike.x + f.x * 2.4, y: strike.y + f.y * 2.4, z: strike.z + half };
    const end = { x: strike.x - f.x * 3.6, y: strike.y - f.y * 3.6, z: Math.max(0.4, strike.z - half) };
    return Object.freeze({
      index,
      t0: index * STAGGER,
      hitT,
      hit: Object.freeze(hit),
      feet: Object.freeze(feet),
      hand: Object.freeze(hand),
      strike: Object.freeze(strike),
      start: Object.freeze(start),
      end: Object.freeze(end),
      lateral: MARK_LATERAL[index],
    });
  });
  return Object.freeze({
    marks: Object.freeze(marks),
    targetFeet: Object.freeze(queryAnchor(resolveAnchor, "target", "feet", HITS[2], f)),
    casterFeet: Object.freeze(queryAnchor(resolveAnchor, "caster", "feet", 0, f)),
  });
}

/** World point at progress u (0 = upper end, 1 = lower end) along a mark's rake, with a slight claw curve. */
export function markPoint(mark, u) {
  const t = clamp(u);
  const bulge = Math.sin(Math.PI * t) * 1.5;
  const dx = mark.end.x - mark.start.x;
  const dy = mark.end.y - mark.start.y;
  const len = Math.hypot(dx, dy) || 1;
  const right = { x: -dy / len, y: dx / len };
  return {
    x: lerp(mark.start.x, mark.end.x, t) + right.x * bulge,
    y: lerp(mark.start.y, mark.end.y, t) + right.y * bulge,
    z: Math.max(0.2, lerp(mark.start.z, mark.end.z, t)),
  };
}

/** Open / close / heat phase of one mark at time t. */
export function markPhase(mark, t) {
  const u = t - mark.t0;
  if (u < 0) return { open: 0, close: 0, heat: 0, alive: false };
  const open = outExpo(clamp(u / RAKE));
  const close = smooth(CLOSE0, CLOSE0 + CLOSE, u);
  const heat = clamp(1 - u / HEAT_LIFE);
  return { open, close, heat, alive: true };
}

/** Lifecycle stage id (acceptance suite). */
export function phaseAt(t) {
  if (t < 0) return "idle";
  if (t < HITS[0]) return "ready";
  if (t < HITS[2]) return "rakes";
  if (t < CLOSE0) return "open";
  if (t < CLOSE0 + CLOSE) return "closing";
  if (t < 0.66) return "scar";
  if (t < DURATION) return "settle";
  return "done";
}

/** Test/telemetry state: committed anchors + every mark's phase at t. */
export function stateAt({ resolveAnchor, t, facing = EAST } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const anchors = castAnchors(resolveAnchor, facing);
  return {
    t: time,
    phase: phaseAt(time),
    anchors,
    marks: anchors.marks.map((mark) => ({ index: mark.index, t0: mark.t0, hitT: mark.hitT, ...markPhase(mark, time) })),
  };
}

// ---- drawing ------------------------------------------------------------------------------------

/** Project a world point and its screen-space normal along the rake direction. */
function bandFrame(project, mark, u) {
  const p = projectWorld(project, markPoint(mark, u));
  const q = projectWorld(project, markPoint(mark, Math.min(1, u + 0.02)));
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const len = Math.hypot(dx, dy) || 1;
  return { p, nx: -dy / len, ny: dx / len };
}

/**
 * One claw mark: a lens-shaped world-space band from `u0` to `u1`, cooling from white-hot at the tearing head
 * to deep red at the settled tail, plus the dotted scar that remains once the wound has closed.
 */
function drawRake(ctx, project, mark, t, seed, fade) {
  const { open, close, heat } = markPhase(mark, t);
  if (!open) return;
  const closed = 0.5 * close;
  const lo = closed;
  const hi = Math.min(open, 1 - closed);
  const age = t - mark.t0;
  if (hi - lo > 0.015) {
    const steps = Math.max(18, Math.ceil(((hi - lo) * MARK_LEN[mark.index]) / 0.8));
    const fadeIn = smooth(0, 0.01, age);
    for (let i = 0; i <= steps; i += 1) {
      const u = lo + ((hi - lo) * i) / steps;
      const { p, nx, ny } = bandFrame(project, mark, u);
      // lens profile: sharp at both ends of the rake, thickest in the middle
      const lens = Math.pow(Math.sin(Math.PI * clamp(u)), 0.9);
      const halfW = Math.max(0, 4.6 * lens * (1 - 0.55 * close));
      if (halfW < 0.4) continue;
      // heat is hottest at the tearing head and fades along the band as it cools
      const headHot = clamp(1 - (open - u) / 0.24);
      const hot = clamp(heat * 0.75 + headHot * 0.55);
      for (let o = -Math.ceil(halfW); o <= Math.ceil(halfW); o += 1) {
        const rel = Math.abs(o) / (halfW + 0.001);
        if (rel > 1) continue;
        const color =
          rel > 0.78 ? RAMP[2] : rel > 0.46 ? RAMP[hot > 0.5 ? 4 : 3] : rel > 0.18 ? RAMP[hot > 0.42 ? 6 : 5] : RAMP[7];
        style(ctx, color, fadeIn * fade * (0.72 + 0.28 * Math.sin(u * Math.PI * 2 + mark.index)));
        ctx.fillRect(Math.round(p.x + nx * o), Math.round(p.y + ny * o), 1, 1);
      }
    }
    // white-hot leading edge glint where the claw is tearing in
    if (open < 1) {
      const { p, nx, ny } = bandFrame(project, mark, open);
      disc(ctx, p.x, p.y, 1.6, WHITE, 0.85 * fade);
      glowPx(ctx, p.x, p.y, 9 + 4 * (1 - open), RAMP[5], 0.4 * fade);
      for (let k = 0; k < 3; k += 1) {
        const a = Math.atan2(ny, nx) + Math.PI / 2 + (k - 1) * 0.5;
        linePx(ctx, p.x, p.y, p.x + Math.cos(a) * (2 + 3 * open), p.y + Math.sin(a) * (2 + 3 * open), WHITE, 0.6);
      }
    }
  }
  // dotted scar where the wound has closed (upstream: trace of the closed portions, cooling red, fading)
  const scarK = 0.8 * (1 - clamp((age - CLOSE0 - CLOSE * 0.5) / 0.35)) * fade;
  if (close > 0.05 && scarK > 0.02) {
    const dotStep = 0.035;
    for (let u = 0.02; u < closed; u += dotStep) {
      const { p } = bandFrame(project, mark, u);
      style(ctx, RAMP[2], scarK * (0.35 + 0.65 * (1 - u / (closed + 0.001))));
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
    for (let u = 0.98; u > 1 - closed; u -= dotStep) {
      const { p } = bandFrame(project, mark, u);
      style(ctx, RAMP[2], scarK * 0.7);
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
  }
}

/** Hot flecks thrown along each rake as it tears open (screen-space ballistic spray from the projected head). */
function drawFlecks(ctx, project, mark, t, seed, fade) {
  const age = t - mark.hitT;
  if (age < 0 || age > 0.34) return;
  const { p, nx, ny } = bandFrame(project, mark, 0.62);
  const down = Math.atan2(ny, nx);
  for (let i = 0; i < 7; i += 1) {
    const life = randRange(seed, mark.index, i + 601, 0.12, 0.32);
    if (age > life) continue;
    const a = down + randRange(seed, mark.index, i + 611, -0.7, 0.7) + Math.PI / 2;
    const v = randRange(seed, mark.index, i + 621, 40, 120);
    const x = p.x + Math.cos(a) * v * age;
    const y = p.y + Math.sin(a) * v * age + 260 * age * age;
    const u = age / life;
    style(ctx, u < 0.4 ? RAMP[6] : u < 0.7 ? RAMP[4] : RAMP[2], (1 - u) * fade);
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
}

/** Drips running off the wound: slow red drops that fall, stretch and fade. */
function drawDrips(ctx, project, mark, t, seed, fade) {
  const age = t - mark.hitT;
  if (age < 0 || age > 0.62) return;
  for (let i = 0; i < 2; i += 1) {
    const t0 = 0.06 + rand(seed, mark.index, i + 631) * 0.12;
    const a = age - t0;
    if (a <= 0) continue;
    const u0 = 0.25 + rand(seed, mark.index, i + 641) * 0.45;
    const { p } = bandFrame(project, mark, u0);
    const vx = randRange(seed, mark.index, i + 651, -12, 12);
    const vy = randRange(seed, mark.index, i + 661, 20, 55);
    const x = p.x + vx * a;
    const y = p.y + vy * a + 210 * a * a;
    const u = clamp(a / 0.34);
    style(ctx, INK, fade * 0.85);
    ctx.fillRect(Math.round(x), Math.round(y), 1, 2);
    style(ctx, RAMP[2], fade * (1 - u * 0.6));
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
}

/** Small knee-high dust puff drifting toward the caster (upstream dust { t: 0.1, x: 12, n: 6 }). */
function drawDust(ctx, project, point, t, seed) {
  const age = t - 0.1;
  if (age < 0 || age > 0.6) return;
  const fade = 1 - smooth(0.35, 0.6, age);
  if (fade <= 0.02) return;
  const grow = ease.outCubic(clamp(age / 0.2));
  groundDisc(ctx, project, point, 3 + 9 * grow, {
    step: 2,
    alphaAt: (u) => (0.2 + 0.16 * (1 - u)) * fade * (1 - smooth(0.45, 0.9, u)),
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 701) > 0.55 ? "#6b5c4c" : "#8a7660"),
  });
}

/** Settling ember motes + dust that keep the sample painted right up to the end of the one-shot. */
function drawSettle(ctx, project, point, t, seed) {
  if (t < 0.28) return;
  const fade = clamp((DURATION - t) / 0.1);
  if (fade <= 0) return;
  for (let i = 0; i < 7; i += 1) {
    const life = randRange(seed, i, 711, 0.3, 0.5);
    const t0 = 0.28 + rand(seed, i, 712) * 0.3;
    const a = t - t0;
    if (a <= 0 || a > life) continue;
    const u = a / life;
    const wx = point.x + randRange(seed, i, 713, -8, 8);
    const wy = point.y + randRange(seed, i, 714, -5, 5);
    const wz = 0.5 + a * randRange(seed, i, 715, 2, 7);
    const p = projectWorld(project, { x: wx, y: wy, z: wz });
    style(ctx, u < 0.5 ? "#6b5c4c" : "#3e352c", (1 - u) * 0.4 * fade);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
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
  const anchors = castAnchors(resolveAnchor, facing);
  const fade = 1 - smooth(0.58, 0.78, time);
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  // dust puff kicked off the target's feet by the rake, drifting toward the caster
  if (time >= 0.1 && time < 0.72) {
    const point = { x: anchors.targetFeet.x, y: anchors.targetFeet.y };
    items.push({
      id: "claw-dust",
      layer: "ground",
      groundPoint: point,
      capture: "target.feet@last hit",
      draw(ctx, project) {
        drawDust(ctx, project, point, time, seed);
      },
    });
  }
  // settling motes after the swipe so the tail of the one-shot is never empty
  items.push({
    id: "claw-settle",
    layer: "ground",
    groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
    draw(ctx, project) {
      drawSettle(ctx, project, anchors.targetFeet, time, seed);
    },
  });

  // ---- world layer ------------------------------------------------------------------------------
  // the ready claw glint before the first rake tears in
  if (time < HITS[0] + 0.02) {
    const hand = queryAnchor(resolveAnchor, "caster", "hand", Math.min(time, HITS[0]), facing);
    items.push({
      id: "claw-ready-glint",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      actor: "caster",
      relativeOrder: 1,
      capture: "caster.hand@current",
      draw(ctx, project) {
        const p = projectWorld(project, hand);
        const k = time < HITS[0] ? smooth(0, 0.04, time) : 1 - smooth(HITS[0], HITS[0] + 0.02, time);
        if (k <= 0.02) return;
        for (let i = 0; i < 3; i += 1) {
          const a = -2.4 + i * 0.22;
          linePx(ctx, p.x, p.y, p.x + Math.cos(a) * 8, p.y + Math.sin(a) * 8, RAMP[6], 0.55 * k);
        }
        sparkle(ctx, p.x, p.y, 2, WHITE, RAMP[5], 0.5 * k);
      },
    });
  }
  // the three world-space claw marks
  for (const mark of anchors.marks) {
    const phase = markPhase(mark, time);
    if (!phase.alive) continue;
    const alpha = 1 - smooth(DURATION - 0.12, DURATION - 0.02, time);
    items.push({
      id: `claw-mark-${mark.index}`,
      layer: "world",
      groundPoint: { x: mark.strike.x, y: mark.strike.y },
      actor: "target",
      relativeOrder: 1,
      capture: `target.hit@${mark.hitT.toFixed(2)}`,
      mark,
      draw(ctx, project) {
        drawRake(ctx, project, mark, time, seed, fade * alpha);
      },
    });
    // hot flecks + drips are separate items so they draw independently of the band
    items.push({
      id: `claw-flecks-${mark.index}`,
      layer: "world",
      groundPoint: { x: mark.strike.x, y: mark.strike.y },
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawFlecks(ctx, project, mark, time, seed, fade);
        drawDrips(ctx, project, mark, time, seed, fade);
      },
    });
    // the little white flash at each landed hit (upstream hits[].flash = 0.03)
    if (time >= mark.hitT && time < mark.hitT + 0.07) {
      items.push({
        id: `claw-hit-flash-${mark.index}`,
        layer: "world",
        groundPoint: { x: mark.hit.x, y: mark.hit.y },
        actor: "target",
        relativeOrder: 1,
        hitWorld: { x: mark.hit.x, y: mark.hit.y, z: mark.hit.z },
        capture: `target.hit@${mark.hitT.toFixed(2)}`,
        draw(ctx, project) {
          const age = time - mark.hitT;
          const k = 1 - clamp(age / 0.07);
          const p = projectWorld(project, mark.hit);
          glowPx(ctx, p.x, p.y, 10, RAMP[6], 0.45 * k);
          disc(ctx, p.x, p.y, 1.4, WHITE, 0.85 * k);
          for (let i = 0; i < 3; i += 1) {
            const a = (i / 3) * TAU + mark.index;
            linePx(ctx, p.x, p.y, p.x + Math.cos(a) * (6 + 6 * (1 - k)), p.y + Math.sin(a) * (6 + 6 * (1 - k)), RAMP[4], 0.6 * k);
          }
        },
      });
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx melee/claw-swipe, MIT) for the horizontal reference canvas. */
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

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    rake: RAKE,
    stagger: STAGGER,
    hits: HITS,
    closeStart: CLOSE0,
    close: CLOSE,
    heatLife: HEAT_LIFE,
    duration: DURATION,
    gap: GAP,
    knockback: KNOCKBACK,
    casterLunge: CASTER_LUNGE,
  }),
  castAnchors,
  markPoint,
  markPhase,
  phaseAt,
  stateAt,
  targetMoveAt,
  casterMoveAt,
  /** Fixed world rake segments for the acceptance suite (captured at the three hit times). */
  rakes(resolveAnchor, facing = EAST) {
    const anchors = castAnchors(resolveAnchor, facing);
    return anchors.marks.map((mark) => ({
      index: mark.index,
      t0: mark.t0,
      hitT: mark.hitT,
      start: mark.start,
      end: mark.end,
      strike: mark.strike,
      hit: mark.hit,
      feet: mark.feet,
      lateral: mark.lateral,
      length: Math.hypot(mark.end.x - mark.start.x, mark.end.y - mark.start.y, mark.end.z - mark.start.z),
    }));
  },
});