// Sample 3 — code-fx melee/afterimage-recall, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: this repository's `fx/melee/afterimage-recall.js` (the reference in the task). Beats kept:
// a quick cut sweeps an arc, six crescent afterimages freeze along it, then they are unstitched from the oldest
// end — each flares white, a bead of light runs back to the palm, and the fist closes on the last of its light.
//
// Oblique rebuild:
//   * the sweep arc is rebuilt from the caster's ground facing at cast time: the far tip sits on one flank, the
//     near tip in front, and the crescent plane is a world-space ellipse at hand height (projected, not a screen
//     ellipse). Rotating the facing rotates the arc around the committed hand point;
//   * each crescent's spatial anchor is the world point it was born at (the arc point the edge had reached at its
//     spawn time) and never moves afterwards, even if the caster walks away;
//   * recall beads end at the *current* hand anchor (`resolveAnchor("caster", "hand", t)`), so the last bead lands
//     in the fist wherever the hand is at that moment; the closing burst uses the same live anchor;
//   * the arc is split around the caster: the part nearer the camera (greater ground y) is handed to the scene as
//     `actor: "caster", relativeOrder: +1` (drawn after / in front of the actor), the far part as `-1` (before /
//     behind the actor). The floor glow is a plain `ground` item.
//
// The frame is a pure function of (t, seed, facing, resolveAnchor): all geometry is derived from the committed
// anchors and closed-form timing, so a host can jump to any recall beat directly.

import { PALETTES, TAU, clamp, ease, fitPalette, len3, normalizeFacing, rand, randRange, rightOf, sanitizeSeed, seg, smooth, sub3 } from "../lib/math.mjs";
import {
  beamPx,
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  pixel,
  projectWorld,
  sparkle,
  style,
  worldPx,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../../../../fx/melee/afterimage-recall.js";

export const id = "afterimage-recall";
export const name = "残影回锋";
export const referenceEffectId = "code-fx:melee/afterimage-recall";
export const duration = 1.6;
export const defaultSeed = 3;
export const description = "按朝向重建扫掠弧 → 六道月牙残影悬停 → 从最老的一道开始逐个回收，光点回到当前手部挂点 → 掌心收束。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "起手" },
  { t: 0.2, label: "扫掠命中" },
  { t: 0.33, label: "六道残影悬停" },
  { t: 0.5, label: "第一道回收" },
  { t: 0.85, label: "回收中段" },
  { t: 1.25, label: "掌心收束" },
  { t: 1.5, label: "清空" },
]);

// ---- timeline (seconds; mirrors fx/melee/afterimage-recall.js) -----------------------------------
const CHARGE = 0.12;
const SW0 = 0.12;
const SW1 = 0.22;
const HIT_T = 0.2;
const HOLD = 0.45;
const R0 = 0.45;
const RSTEP = 0.1333;
const N = 6;
const FLASH = 0.065;
const RUN = 0.075;
const BURST = 1.25;
const CLEAR = 1.5;
const DURATION = 1.6;

// ---- the cut's arc in world space -----------------------------------------------------------------
const RADIUS = 38; // ground radius of the sweep arc around the committed hand
const ARC_T0 = (-80 * Math.PI) / 180; // far flank
const ARC_T1 = (80 * Math.PI) / 180; // near flank
const CW = 3.4; // half thickness of a crescent in design pixels (screen-facing ribbon)
const GAP = 6.5; // world-space air between crescents
const HT_POW = 2.8;

const RAMP = fitPalette(PALETTES.void, 8);

/** The sweep arc: world ellipse at hand height, built from the caster's ground facing and hand anchor. */
export function buildArc(facing, base) {
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const at = (theta) => {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    return {
      x: base.x + f.x * RADIUS * c + right.x * RADIUS * s,
      y: base.y + f.y * RADIUS * c + right.y * RADIUS * s,
      z: (base.z ?? 0) + 3 + 6 * c,
    };
  };
  const STEPS = 240;
  const samples = [];
  let length = 0;
  let prev = null;
  for (let i = 0; i <= STEPS; i++) {
    const theta = ARC_T0 + ((ARC_T1 - ARC_T0) * i) / STEPS;
    const p = at(theta);
    if (prev) length += len3(sub3(p, prev));
    prev = p;
    samples.push({ theta, s: length, p });
  }
  const total = length;
  const atS = (s) => {
    const target = clamp(s, 0, total);
    let lo = 0;
    let hi = samples.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].s <= target) lo = mid;
      else hi = mid;
    }
    const a = samples[lo];
    const b = samples[hi];
    const k = (target - a.s) / (b.s - a.s || 1);
    const theta = a.theta + (b.theta - a.theta) * k;
    return { theta, s: target, p: at(theta) };
  };
  return { facing: f, right, base: { x: base.x, y: base.y, z: base.z ?? 0 }, radius: RADIUS, length: total, at, atS, samples };
}

// the sweep edge: fast out of the far tip, a beat on the mark, then the last of the arc in one whip
const headRaw = (t) => Math.pow(clamp((t - SW0) / (SW1 - SW0)), HT_POW);
const HIT_P = headRaw(HIT_T);
const headT = (t) => (t <= HIT_T ? headRaw(t) : HIT_P + (1 - HIT_P) * ease.inCubic(clamp((t - HIT_T) / 0.018)));

const APPT = Array.from({ length: 241 }, (_, i) => ({ t: (i * SW1) / 240, h: headT((i * SW1) / 240) }));
/** First time the edge reaches normalised arc progress `progress` (0..1). */
function appearT(progress) {
  for (const e of APPT) if (e.t >= SW0 - 1e-9 && e.h >= progress) return e.t;
  return SW1;
}
/** First time the edge reaches arc length s, with the same numeric inversion the original uses. */
function timeForS(arc, s) {
  const progress = clamp(s / arc.length);
  if (progress <= 0) return SW0;
  if (progress >= 1) return SW1;
  let lo = SW0;
  let hi = SW1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (headT(mid) >= progress) hi = mid;
    else lo = mid;
  }
  return hi;
}

// ---- six crescents, oldest end first --------------------------------------------------------------
/**
 * Each crescent is born when the sweep edge reaches its far tip, so its arc is rebuilt from the hand anchor
 * queried **at that crescent's own spawn time** and the resulting world midpoint is frozen. `arcRef` is only used
 * for arc-length parameterisation (its length is translation-invariant), not as a shared position.
 */
function buildGhosts(arcRef, resolveAnchor, facing) {
  const ghosts = [];
  const seglen = (arcRef.length - GAP * (N - 1)) / N;
  for (let j = 0; j < N; j++) {
    const s0 = j * (seglen + GAP);
    const s1 = s0 + seglen;
    const ap = timeForS(arcRef, s0) + 0.006;
    const spawnBase = anchorOf(resolveAnchor, "caster", "hand", ap, { x: 0, y: 0, z: 10 });
    const arc = buildArc(facing, spawnBase);
    const mid = arc.atS(s0 + seglen / 2);
    ghosts.push({
      j,
      s0,
      s1,
      arc,
      spawnBase,
      mid: mid.p,
      midTheta: mid.theta,
      t0: timeForS(arcRef, s0),
      t1: timeForS(arcRef, s1),
      ap,
      r: R0 + j * RSTEP,
      b: 0.2 + j * 0.07,
    });
  }
  return ghosts;
}

/** A crescent's spatial anchor: the world point its middle froze at. */
export const ghostAnchor = (ghost) => ({ x: ghost.mid.x, y: ghost.mid.y, z: ghost.mid.z });

// ---- layer split: the part nearer the camera is handed to the in-front layer -----------------------

/** +1 = draw after the actor (in front, nearer camera); -1 = draw before the actor (behind). */
export function relativeOrderFor(world, feet) {
  return world.y >= feet.y ? 1 : -1;
}

// ---- drawing helpers ------------------------------------------------------------------------------

function drawFloor(ctx, project, t, feet, seed) {
  if (t < SW0 || t >= CLEAR) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const k = 1 - smooth(1.0, CLEAR, t);
  groundDisc(ctx, project, feet, 26, {
    step: 2,
    alphaAt: (u) => (0.09 + 0.16 * (1 - u)) * k,
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 71) > 0.55 ? RAMP[2] : RAMP[1]),
  });
  const r = 20 + 10 * ease.outCubic(clamp((t - SW0) / (SW1 - SW0)));
  groundRing(ctx, project, feet, { radius: r, color: RAMP[3], alpha: 0.22 * k });
}

/** One solid crescent of the arc: a screen-facing ribbon with a bright outer rim, a body and a dark lip. */
function drawCrescent(ctx, project, arc, ghost, hot) {
  const K = 18;
  const center = projectWorld(project, { x: arc.base.x, y: arc.base.y, z: arc.base.z + 4 });
  const bodyC = hot > 0.1 ? RAMP[6] : RAMP[3 + Math.round(ghost.b * 2.2)];
  const rimC = hot > 0.1 ? RAMP[7] : RAMP[6];
  const darkC = hot > 0.1 ? RAMP[5] : RAMP[2];
  let prev = null;
  for (let i = 0; i <= K; i++) {
    const u = i / K;
    const s = ghost.s0 + (ghost.s1 - ghost.s0) * u;
    const { p } = arc.atS(s);
    const q = projectWorld(project, p);
    if (prev) {
      const dx = q.x - prev.x;
      const dy = q.y - prev.y;
      const d = Math.hypot(dx, dy) || 1;
      const hw = 0.7 + CW * Math.pow(Math.sin(Math.PI * u), 0.65);
      // screen-space ribbon normal: radial from the projected hand, fallback to the curve normal
      let nx = q.x - center.x;
      let ny = q.y - center.y;
      const nd = Math.hypot(nx, ny);
      if (nd < 0.5) {
        nx = -dy / d;
        ny = dx / d;
      } else {
        nx /= nd;
        ny /= nd;
      }
      const n = Math.max(1, Math.round(hw));
      for (let k = -n; k <= n; k++) {
        const rel = k / n;
        const c = rel > 0.45 ? rimC : rel > -0.35 ? bodyC : darkC;
        style(ctx, c, hot > 0.1 ? 1 : 0.82 + 0.18 * ghost.b);
        pixel(ctx, q.x + nx * k, q.y + ny * k);
      }
      if (i % 4 === 1) glowPx(ctx, q.x + nx * (n + 1), q.y + ny * (n + 1), 4, hot > 0.1 ? RAMP[6] : RAMP[5], hot > 0.1 ? 0.5 : 0.06 + 0.12 * ghost.b);
    }
    prev = q;
  }
  // light on the bright edge, stronger for newer crescents
  for (let k = 1; k <= 3; k++) {
    const s = ghost.s0 + (ghost.s1 - ghost.s0) * (k / 4);
    const q = projectWorld(project, arc.atS(s).p);
    glowPx(ctx, q.x, q.y, hot > 0.1 ? 6 : 3.5, hot > 0.1 ? RAMP[6] : RAMP[5], hot > 0.1 ? 0.4 : 0.06 + 0.1 * ghost.b);
  }
}

function drawCharge(ctx, project, t, base) {
  if (t >= CHARGE + 0.06) return;
  const p = projectWorld(project, base);
  const k = smooth(0, CHARGE, t) * (1 - smooth(CHARGE, CHARGE + 0.05, t));
  if (k > 0.02) {
    glowPx(ctx, p.x, p.y, 7 + 10 * k, RAMP[4], 0.35 * k);
    glowPx(ctx, p.x, p.y, 3.5, RAMP[6], 0.5 * k);
    disc(ctx, p.x, p.y, 1.2, RAMP[7], 0.6 * k);
    if (k > 0.3) ellipseRing(ctx, p.x, p.y, 3 + 8 * (1 - k), (3 + 8 * (1 - k)) * 0.7, RAMP[5], 0.6 * k);
  }
}

/** Which actor-relative layer a world point belongs to: +1 nearer the camera than the current feet, else -1. */
function sweepSide(point, feet) {
  return point.y >= feet.y ? 1 : -1;
}

/**
 * Split an arc-length span at every place the arc's ground position crosses the caster's current feet depth.
 * Runs keep their order; the live blade is drawn per run so the crossing is a real split, not a per-frame guess.
 */
function splitArcSpanByDepth(arc, feet, s0, s1) {
  if (s1 - s0 <= 0.05) return [];
  const sideAt = (s) => sweepSide(arc.atS(s).p, feet);
  const step = 2;
  const runs = [];
  let start = s0;
  let order = sideAt(s0);
  let prevS = s0;
  const n = Math.max(1, Math.ceil((s1 - s0) / step));
  for (let i = 1; i <= n; i++) {
    const s = i === n ? s1 : s0 + ((s1 - s0) * i) / n;
    const side = sideAt(s);
    if (side !== order) {
      // bisect the sign change so the split is exact at the actor's depth
      let lo = prevS;
      let hi = s;
      for (let k = 0; k < 32; k++) {
        const mid = (lo + hi) / 2;
        if (sideAt(mid) === order) lo = mid;
        else hi = mid;
      }
      const boundary = (lo + hi) / 2;
      runs.push({ order, s0: start, s1: boundary });
      start = boundary;
      order = side;
    }
    prevS = s;
  }
  runs.push({ order, s0: start, s1 });
  return runs.filter((run) => run.s1 - run.s0 > 0.05);
}

/**
 * Build the live sweep as per-depth layer groups. The blade edge span is split at the actor-depth crossing; every
 * short wake dash and every shed spark is assigned by its own world ground position.
 */
function buildSweepLayers(t, arc, feet, seed) {
  if (t < SW0 || t > SW1 + 0.05) return null;
  const fade = 1 - smooth(SW1, SW1 + 0.045, t);
  const sHead = headT(t) * arc.length;
  if (sHead < 1 || fade <= 0.02) return null;
  const S = sanitizeSeed(seed, defaultSeed);
  const layers = new Map();
  const ensure = (order) => {
    let layer = layers.get(order);
    if (!layer) {
      layer = { order, spans: [], wakes: [], sparks: [], tip: false, groundPoint: null };
      layers.set(order, layer);
    }
    return layer;
  };
  const rememberPoint = (layer, point) => {
    if (!layer.groundPoint) layer.groundPoint = { x: point.x, y: point.y };
  };
  // the white-hot edge span, split where it crosses the actor depth
  for (const run of splitArcSpanByDepth(arc, feet, Math.max(0, sHead - 8), sHead)) {
    const layer = ensure(run.order);
    layer.spans.push(run);
    rememberPoint(layer, arc.atS((run.s0 + run.s1) / 2).p);
  }
  // wake dashes: each dash sits at its own arc position
  for (let k = 1; k <= 4; k++) {
    const sk = sHead - 14 - k * 9;
    if (sk < 1) break;
    const skEnd = sk + 3.5 - k * 0.4;
    const mid = arc.atS((sk + skEnd) / 2).p;
    const layer = ensure(sweepSide(mid, feet));
    layer.wakes.push({ sk, skEnd, k });
    rememberPoint(layer, mid);
  }
  // sparks shaken off the blade: ballistic world positions, each layered by where it currently is
  const head = arc.atS(sHead).p;
  for (let i = 0; i < 4; i++) {
    const life = 0.1 + rand(S, 60 + i, 91) * 0.1;
    const t0 = SW0 + 0.02 + i * 0.018;
    const age = t - t0;
    if (age < 0 || age > life) continue;
    const dir = rand(S, 60 + i, 92) * TAU;
    const sp = 20 + rand(S, 60 + i, 93) * 30;
    const wp = {
      x: head.x + Math.cos(dir) * sp * age,
      y: head.y + Math.sin(dir) * sp * age,
      z: (head.z ?? 0) + 12 * age - 70 * age * age,
    };
    const layer = ensure(sweepSide(wp, feet));
    layer.sparks.push({ wp, life, age });
    rememberPoint(layer, wp);
  }
  // The tip is layered on its own anchor (`arc.atS(sHead).p`), NOT on whether the split retained a last arc run.
  // A run shorter than the split threshold used to take the tip with it, so it vanished from both layers when the
  // blade tip was right on the depth crossing; now exactly one layer owns the tip in every valid sweep frame.
  const tipWorld = arc.atS(sHead).p;
  const tipLayer = ensure(sweepSide(tipWorld, feet));
  tipLayer.tip = true;
  rememberPoint(tipLayer, tipWorld);
  return { fade, sHead, layers, tipWorld, tipOrder: tipLayer.order };
}

/** Draw exactly one depth layer of the live sweep (edge spans + tip + that layer's wake dashes + sparks). */
function drawSweepLayer(ctx, project, arc, layer, fade, sHead) {
  for (const span of layer.spans) {
    const n = Math.max(2, Math.ceil((span.s1 - span.s0) / 1.5));
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const s = span.s0 + ((span.s1 - span.s0) * i) / n;
      const q = projectWorld(project, arc.atS(s).p);
      if (prev) {
        beamPx(ctx, prev.x, prev.y, q.x, q.y, 2, RAMP[7], fade);
        beamPx(ctx, prev.x, prev.y, q.x, q.y, 4, RAMP[6], fade * 0.35);
      }
      prev = q;
    }
  }
  if (layer.tip) {
    const b = projectWorld(project, arc.atS(sHead).p);
    sparkle(ctx, b.x, b.y, 2, RAMP[7], RAMP[6], fade);
    glowPx(ctx, b.x, b.y, 9, RAMP[5], 0.5 * fade);
  }
  for (const wake of layer.wakes) {
    const q0 = projectWorld(project, arc.atS(wake.sk).p);
    const q1 = projectWorld(project, arc.atS(wake.skEnd).p);
    const lf = 1 - (wake.k - 1) / 4;
    linePx(ctx, q0.x, q0.y, q1.x, q1.y, wake.k < 2 ? RAMP[6] : wake.k < 3 ? RAMP[5] : RAMP[4], fade * 0.65 * lf);
    if (wake.k < 3) glowPx(ctx, q1.x, q1.y, 3, RAMP[5], 0.14 * fade * lf);
  }
  for (const spark of layer.sparks) {
    const q = projectWorld(project, spark.wp);
    style(ctx, spark.age < spark.life * 0.5 ? RAMP[6] : RAMP[4], 1 - spark.age / spark.life);
    pixel(ctx, q.x, q.y);
  }
}

/** The mark: one hit, white-hot X, where the edge bit the arc. */
function drawHit(ctx, project, t, arc, seed) {
  const age = t - HIT_T;
  if (age < 0 || age > 0.42) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const { p } = arc.atS(HIT_P * arc.length);
  const q = projectWorld(project, p);
  const tangent = (() => {
    const a = projectWorld(project, arc.atS(HIT_P * arc.length - 3).p);
    const b = projectWorld(project, arc.atS(HIT_P * arc.length + 3).p);
    return Math.atan2(b.y - a.y, b.x - a.x);
  })();
  const hot = 1 - smooth(0, 0.1, age);
  if (hot > 0.02) {
    for (const sgn of [1, -1]) {
      const ang = tangent + Math.PI / 2 + sgn * 0.62;
      const L = 10 + 6 * hot;
      const ax = Math.cos(ang) * L;
      const ay = Math.sin(ang) * L;
      beamPx(ctx, q.x - ax, q.y - ay, q.x + ax, q.y + ay, 2, RAMP[7], hot);
      beamPx(ctx, q.x - ax, q.y - ay, q.x + ax, q.y + ay, 4, RAMP[6], hot * 0.3);
      sparkle(ctx, q.x + ax, q.y + ay, 1, RAMP[7], RAMP[6], hot);
      sparkle(ctx, q.x - ax, q.y - ay, 1, RAMP[7], RAMP[6], hot);
    }
    disc(ctx, q.x, q.y, 1.2 + 2.2 * hot, RAMP[7], hot);
    glowPx(ctx, q.x, q.y, 16, RAMP[5], 0.7 * hot);
    glowPx(ctx, q.x, q.y, 7, RAMP[7], 0.8 * hot);
  }
  const rq = clamp(age / 0.2);
  if (rq < 1) ellipseRing(ctx, q.x, q.y, 2 + 12 * ease.outCubic(rq), (2 + 12 * ease.outCubic(rq)) * 0.75, rq < 0.35 ? RAMP[7] : RAMP[6], 1 - rq);
  // sparks falling through the hold
  for (let i = 0; i < 8; i++) {
    const t0 = HIT_T + rand(S, i, 94) * 0.014;
    const life = 0.14 + rand(S, i, 95) * 0.18;
    const a = age - (t0 - HIT_T);
    if (a <= 0 || a > life) continue;
    const dir = rand(S, i, 96) * TAU;
    const sp = 40 + rand(S, i, 97) * 60;
    const wx = p.x + Math.cos(dir) * sp * a * 0.5;
    const wy = p.y + Math.sin(dir) * sp * a * 0.5;
    const wz = p.z + 10 * a - 140 * a * a;
    const qq = projectWorld(project, { x: wx, y: wy, z: Math.max(0, wz) });
    const lf = a / life;
    style(ctx, lf < 0.34 ? RAMP[7] : lf < 0.68 ? RAMP[5] : RAMP[3], 1 - lf * lf);
    pixel(ctx, qq.x, qq.y);
  }
}

/** A bead on its slightly bowed way from a crescent's middle back into the palm. */
function beadAt(ghost, hand, q) {
  const a = ghost.mid;
  const b = hand;
  const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 + Math.min(11, Math.hypot(b.x - a.x, b.y - a.y) * 0.14) };
  const v = 1 - q;
  return {
    x: v * v * a.x + 2 * v * q * c.x + q * q * b.x,
    y: v * v * a.y + 2 * v * q * c.y + q * q * b.y,
    z: v * v * a.z + 2 * v * q * c.z + q * q * b.z,
  };
}

function drawBeads(ctx, project, q, ghost, hand) {
  if (q < 0 || q > 1) return;
  const eased = ease.inQuad(q);
  const head = beadAt(ghost, hand, eased);
  for (let k = 1; k <= 4; k++) {
    const qq = clamp(eased - k * 0.055);
    const b = beadAt(ghost, hand, qq);
    const p = projectWorld(project, b);
    style(ctx, k <= 2 ? RAMP[7] : RAMP[6], (1 - k * 0.18) * 0.85);
    pixel(ctx, p.x, p.y);
  }
  const hp = projectWorld(project, head);
  sparkle(ctx, hp.x, hp.y, 1, RAMP[7], RAMP[7], 1);
  glowPx(ctx, hp.x, hp.y, 5, RAMP[6], 0.55);
  glowPx(ctx, hp.x, hp.y, 2.5, RAMP[7], 0.6);
}

/** The palm: light gathers, jumps as each afterimage lands, then the fist closes. */
function drawPalm(ctx, project, t, hand, ghosts, seed) {
  if (t >= BURST + 0.28) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, hand);
  const absorbed = clamp((t - R0) / (BURST - R0));
  let base;
  if (t < CHARGE) base = 0.55 * smooth(0, CHARGE, t);
  else if (t < HOLD) base = 0.2 + 0.35 * (1 - smooth(CHARGE, CHARGE + 0.1, t));
  else base = 0.22 + 0.6 * absorbed;
  if (base > 0.02 && t < BURST) {
    glowPx(ctx, p.x, p.y, 6 + 7 * absorbed, RAMP[4], 0.35 * base);
    glowPx(ctx, p.x, p.y, 3.2, RAMP[6], 0.45 * base);
    pixel(ctx, p.x, p.y);
  }
  // one little jump for every afterimage that lands in the fist
  for (const ghost of ghosts) {
    const arrive = ghost.r + RUN;
    const b = Math.sin(Math.PI * clamp((t - arrive) / 0.08));
    if (b <= 0.02) continue;
    const arm = Math.round(1 + b * (1.7 + ghost.j * 0.5));
    glowPx(ctx, p.x, p.y, 4.5 + ghost.j * 0.8, RAMP[6], 0.6 * b);
    style(ctx, b > 0.6 ? RAMP[7] : RAMP[6], 0.95 * b);
    ctx.fillRect(Math.round(p.x - arm - 1), Math.round(p.y), arm * 2 + 3, 1);
    ctx.fillRect(Math.round(p.x), Math.round(p.y - arm - 1), 1, arm * 2 + 3);
    if (b > 0.55) ellipseRing(ctx, p.x, p.y, 2 + arm, (2 + arm) * 0.8, RAMP[5], 0.4 * b);
  }
  // the fist closes
  if (t >= BURST - 0.08) {
    if (t < BURST) {
      const u = clamp((t - (BURST - 0.08)) / 0.08);
      disc(ctx, p.x, p.y, 3.2 - 1.8 * u, RAMP[7], 0.9);
      glowPx(ctx, p.x, p.y, 7 + 7 * u, RAMP[5], 0.4 + 0.4 * u);
      for (let i = 0; i < 4; i++) {
        const an = (i / 4) * TAU + rand(S, i, 51) * 0.6;
        const d = 12 - 5 * u;
        linePx(ctx, p.x + Math.cos(an) * d, p.y + Math.sin(an) * d, p.x + Math.cos(an) * (d - 4), p.y + Math.sin(an) * (d - 4), RAMP[6], 0.7 * (0.35 + 0.65 * u));
      }
    } else {
      const age = t - BURST;
      const k = clamp(1 - age / 0.2);
      if (k > 0.02) {
        disc(ctx, p.x, p.y, 1.1 + 2.4 * k, RAMP[7], k);
        glowPx(ctx, p.x, p.y, 13, RAMP[5], 0.6 * k);
        glowPx(ctx, p.x, p.y, 5.5, RAMP[7], 0.8 * k);
        ellipseRing(ctx, p.x, p.y, 6 * (1 - ease.inCubic(clamp(age / 0.12))), 4.5 * (1 - ease.inCubic(clamp(age / 0.12))), RAMP[6], k);
      }
      // cooling embers
      for (let i = 0; i < 3; i++) {
        const life = 0.16 + rand(S, i, 98) * 0.1;
        if (age > life) continue;
        const dir = -Math.PI * 0.95 + rand(S, i, 99) * TAU * 0.5 + i * TAU * 0.33;
        const sp = 22 + rand(S, i, 100) * 30;
        const x = p.x + Math.cos(dir) * sp * age;
        const y = p.y + Math.sin(dir) * sp * age * 0.8 + 70 * age * age;
        const lf = age / life;
        style(ctx, lf < 0.4 ? RAMP[7] : lf < 0.75 ? RAMP[6] : RAMP[3], 1 - lf * lf);
        pixel(ctx, x, y);
      }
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
  // Negative times are clamped to the first frame; the sample is empty from CLEAR (1.5s) on, like the original.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION || time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const fallbackFacing = options.facing ?? (typeof options.resolveAnchor === "function" ? { x: 1, y: 0 } : { x: 1, y: 0 });
  const facing = normalizeFacing(fallbackFacing);
  const base = anchorOf(resolveAnchor, "caster", "hand", 0, { x: 0, y: 0, z: 10 });
  const feet0 = anchorOf(resolveAnchor, "caster", "feet", 0, { x: 0, y: 0, z: 0 });
  const feetNow = anchorOf(resolveAnchor, "caster", "feet", time, { x: feet0.x, y: feet0.y, z: feet0.z });
  const handNow = anchorOf(resolveAnchor, "caster", "hand", time, { x: base.x, y: base.y, z: base.z });
  const refArc = buildArc(facing, base); // length/segment parameterisation only (translation-invariant)
  const ghosts = buildGhosts(refArc, resolveAnchor, facing);
  const items = [];

  // ---- ground layer: the floor remembers the cut ------------------------------------------------
  if (time >= SW0 && time < CLEAR) {
    items.push({
      id: "recall-floor",
      layer: "ground",
      groundPoint: { x: feet0.x, y: feet0.y },
      draw(ctx, project) {
        drawFloor(ctx, project, time, feet0, seed);
      },
    });
  }

  // ---- world layer: crescents, sweep, hit, beads, palm ------------------------------------------
  // frozen crescents, oldest first; the one being recalled flares over the others.
  // Layer split is measured against the actor's *current* feet slot (the host inserts these items at the actor's
  // current depth), even though each crescent's own spatial anchor stays where it was born.
  let flashing = null;
  for (const ghost of ghosts) {
    if (time < ghost.ap || time >= ghost.r + FLASH) continue;
    if (time >= ghost.r) {
      flashing = ghost;
      continue;
    }
    items.push({
      id: `recall-ghost-${ghost.j}`,
      layer: "world",
      groundPoint: { x: ghost.mid.x, y: ghost.mid.y },
      actor: "caster",
      relativeOrder: relativeOrderFor(ghost.mid, feetNow),
      draw(ctx, project) {
        drawCrescent(ctx, project, ghost.arc, ghost, 0);
      },
    });
  }
  if (flashing) {
    items.push({
      id: `recall-ghost-${flashing.j}-flash`,
      layer: "world",
      groundPoint: { x: flashing.mid.x, y: flashing.mid.y },
      actor: "caster",
      relativeOrder: relativeOrderFor(flashing.mid, feetNow),
      draw(ctx, project) {
        drawCrescent(ctx, project, flashing.arc, flashing, 1);
      },
    });
  }
  if (time >= SW0 - 0.01 && time <= SW1 + 0.05) {
    // the visible edge follows the live hand through the sweep (each crescent snapped its own arc at birth).
    // The sweep itself is layered per arc segment / wake / spark against the caster's CURRENT feet depth: segments
    // behind the actor draw before its sprite, segments in front draw after it, and a crossing is split mid-arc.
    const sweepArc = buildArc(facing, anchorOf(resolveAnchor, "caster", "hand", time, { x: handNow.x, y: handNow.y, z: handNow.z }));
    const sweep = buildSweepLayers(time, sweepArc, feetNow, seed);
    if (sweep) {
      const layers = [...sweep.layers.values()].sort((a, b) => a.order - b.order);
      for (const layer of layers) {
        const gp = layer.groundPoint ?? { x: feetNow.x, y: feetNow.y };
        items.push({
          id: `recall-sweep-${layer.order > 0 ? "front" : "back"}`,
          layer: "world",
          groundPoint: { x: gp.x, y: gp.y },
          actor: "caster",
          relativeOrder: layer.order,
          tip: layer.tip, // diagnostic: exactly one live-sweep item owns the blade tip per frame
          draw(ctx, project) {
            drawSweepLayer(ctx, project, sweepArc, layer, sweep.fade, sweep.sHead);
          },
        });
      }
    }
  }
  if (time >= HIT_T && time < HIT_T + 0.42) {
    const hitArc = buildArc(facing, anchorOf(resolveAnchor, "caster", "hand", HIT_T, { x: base.x, y: base.y, z: base.z }));
    const { p } = hitArc.atS(HIT_P * hitArc.length);
    items.push({
      id: "recall-hit",
      layer: "world",
      groundPoint: { x: p.x, y: p.y },
      draw(ctx, project) {
        drawHit(ctx, project, time, hitArc, seed);
      },
    });
  }
  // recall beads: each one ends at the current hand anchor
  for (const ghost of ghosts) {
    const raw = (time - ghost.r) / RUN;
    if (raw < -1e-9 || raw > 1 + 1e-9) continue;
    const q = clamp(raw);
    const head = beadAt(ghost, handNow, ease.inQuad(q));
    items.push({
      id: `recall-bead-${ghost.j}`,
      layer: "world",
      groundPoint: { x: head.x, y: head.y },
      actor: "caster",
      relativeOrder: relativeOrderFor(head, feetNow),
      draw(ctx, project) {
        drawBeads(ctx, project, q, ghost, handNow);
      },
    });
  }
  if (time < BURST + 0.28) {
    items.push({
      id: "recall-palm",
      layer: "world",
      groundPoint: { x: handNow.x, y: handNow.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawPalm(ctx, project, time, handNow, ghosts, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (this repo's fx/melee/afterimage-recall.js) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "sky",
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ charge: CHARGE, sw0: SW0, sw1: SW1, hitT: HIT_T, hold: HOLD, r0: R0, rstep: RSTEP, n: N, flash: FLASH, run: RUN, burst: BURST, clear: CLEAR, duration: DURATION }),
  buildArc,
  buildGhosts,
  relativeOrderFor,
  headT,
  appearT,
  beadAt,
  /** Layering breakdown of the live swinging blade at time t (edge spans split at the actor-depth crossing). */
  sweepSplit(resolveAnchor, facing, time) {
    const f = normalizeFacing(facing);
    const hand = anchorOf(resolveAnchor, "caster", "hand", time, { x: 0, y: 0, z: 10 });
    const feet = anchorOf(resolveAnchor, "caster", "feet", time, { x: 0, y: 0, z: 0 });
    const arc = buildArc(f, hand);
    const sweep = buildSweepLayers(time, arc, feet, defaultSeed);
    if (!sweep) return null;
    return {
      time,
      sHead: sweep.sHead,
      fade: sweep.fade,
      feet: { x: feet.x, y: feet.y },
      tip: {
        world: { x: sweep.tipWorld.x, y: sweep.tipWorld.y, z: sweep.tipWorld.z ?? 0 },
        order: sweep.tipOrder,
        expectedOrder: sweep.tipWorld.y >= feet.y ? 1 : -1,
      },
      layers: [...sweep.layers.values()]
        .sort((a, b) => a.order - b.order)
        .map((layer) => ({
          order: layer.order,
          spans: layer.spans.map((span) => ({ s0: span.s0, s1: span.s1, order: span.order })),
          wakes: layer.wakes.length,
          sparks: layer.sparks.length,
          tip: layer.tip,
          groundPoint: layer.groundPoint,
        })),
    };
  },
  baseOf(resolveAnchor) {
    return anchorOf(resolveAnchor, "caster", "hand", 0, { x: 0, y: 0, z: 10 });
  },
  handAt(resolveAnchor, time) {
    return anchorOf(resolveAnchor, "caster", "hand", time, { x: 0, y: 0, z: 10 });
  },
  ghostAnchors(resolveAnchor, facing) {
    return buildGhosts(buildArc(facing, debug.baseOf(resolveAnchor)), resolveAnchor, normalizeFacing(facing));
  },
  recallSchedule() {
    return Array.from({ length: N }, (_, j) => ({ j, recall: R0 + j * RSTEP, flareEnd: R0 + j * RSTEP + FLASH, arrival: R0 + j * RSTEP + RUN }));
  },
});