// Sample — pixelfx melee/uppercut (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/melee/uppercut.js` (52x128-ish 132x128 stage, 0.85s one-shot, 30 fps).
// Beats kept: the fist leaves the floor at 0s, a crescent rises from the floor past the face, the blow stops the
// world on contact at 0.076s (hit-stop 0.13s, shake), a comic impact star bursts at the top with a bold outline,
// hot white core, burst lines, twinkles and sparks, the crescent hangs, then the fighter drops it and dust settles
// at 0.56-0.6s. Identity palette/outline are the upstream orange ramp with its dark ink outline.
//
// Oblique rebuild (fixed camera, world coordinates):
//   * the crescent is a circle in the vertical plane spanned by the caster's ground `facing` and world up. It
//     starts exactly on the floor and ends exactly at the caster's hand anchor at the apex time, so the arc's
//     start screen Y is much greater (lower on screen) than the apex contact screen Y.
//   * the apex contact is the fixed-time `resolveAnchor("caster", "hand", 0.076)` (the face-height strike point):
//     every impact flash, star, burst line and spark is anchored there, and jumping to any later frame keeps it.
//   * hit-stop is readable in the frame function itself: the crescent's head freezes at the apex for 0.13s and the
//     star flash holds, so an acceptance test can prove frozen geometry during the stop.
//   * 8 facings: the arc plane, the speed lines and the strike point all rotate with `facing`; the floor start and
//     the hand apex are recomputed for every direction (no cached screen layout).
//
// Determinism: pure function of (t, seed, facing, resolveAnchor); no module state, hash random only.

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
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  pixel,
  projectWorld,
  px,
  sparkle,
  style,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/melee/uppercut.js";

export const id = "uppercut";
export const name = "升龙拳·摘星";
export const referenceEffectId = "pixelfx:melee/uppercut";
export const duration = 0.85; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 11;
export const description =
  "拳锋离地 → 月牙弧沿朝向竖直上撩 → 0.076s 顶点命中：漫画冲击星爆（描边/白热核心/放射线/碎星）与 0.13s 命中停顿 → 收拳落尘。";

export const keyframes = Object.freeze([
  { t: 0, label: "起手·拳锋离地" },
  { t: 0.076, label: "顶点命中" },
  { t: 0.2, label: "命中停顿结束" },
  { t: 0.3, label: "顶点悬停" },
  { t: 0.56, label: "收拳" },
  { t: 0.72, label: "余烬消散" },
]);

// ---- upstream-derived timeline (s) --------------------------------------------------------------
const SWING_T0 = 0.02; // the blade leaves the floor
const HIT = 0.076; // upstream HIT = A.t0 + A.sweep * 0.8
const HIT_STOP = 0.13; // upstream hits[0].stop
const SWEEP = HIT - SWING_T0; // the edge reaches the apex exactly on the hit beat
const TOP_END = 0.3; // upstream TOP pose holds to 0.3
const DROP_END = 0.6; // upstream snap back to FISTS
const DURATION = 0.85;

// ---- palettes (upstream options.palette / options.outline / options.sparks) ----------------------
const RAMP = fitPalette(["#3a1408", "#7a2a10", "#c4501a", "#f08a2a", "#ffc94a", "#fff2a8", "#ffffff"], 8);
const INK = "#2a0a08";
const WHITE = "#ffffff";
const SPARKS = ["#fff3a6", "#ffe26b", "#ff8a2a", "#f2561d"];

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, facing) {
  const f = normalizeFacing(facing ?? { x: 1, y: 0 });
  const right = rightOf(f);
  const base = { x: -70, y: 34 };
  if (hook === "feet") return { ...base, z: 0 };
  if (hook === "hand") return { x: base.x + f.x * 5.7 + right.x * 2.4, y: base.y + f.y * 5.7 + right.y * 2.4, z: 16.9 };
  return { x: base.x + f.x * 1.2, y: base.y + f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, facing));

// ---- the rising arc -----------------------------------------------------------------------------
const norm3 = (a) => {
  const l = Math.hypot(a.x, a.y, a.z ?? 0) || 1;
  return { x: a.x / l, y: a.y / l, z: (a.z ?? 0) / l };
};
const cross3 = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/**
 * The rising crescent: a circular arc through three fixed points — a floor point in front of the caster, a
 * forward/up mid-bulge, and the captured apex contact `resolveAnchor("caster", "hand", HIT)` at face height. The
 * arc's lateral axis is a camera-biased blend of the ground facing (35%) and the toward-camera axis (65%), so the
 * "start low on the floor -> apex at face height" screen read survives all eight facings (a pure facing axis would
 * point away from the camera for north and hide the rise). The apex endpoint is the exact fixed-time hand anchor.
 */
export function buildArc(resolveAnchor, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  const apex = queryAnchor(resolveAnchor, "caster", "hand", HIT, f);
  const feet = queryAnchor(resolveAnchor, "caster", "feet", 0, f);
  const feetZ = feet.z ?? 0;
  const az = Math.max(7, apex.z - feetZ);
  const blend = normalizeFacing({ x: f.x * 0.35, y: f.y * 0.35 + 0.65 }); // rotates with facing, keeps a camera bias
  const sf = clamp(az * 1.15, 10, 26); // floor start point forward offset
  const origin = { x: apex.x, y: apex.y, z: feetZ }; // plane origin: the apex' ground point
  // 2-D circle in the (lateral, up) plane: start (sf, 0) -> apex (0, az), bulging out on the far side
  const S = { a: sf, z: 0 };
  const A = { a: 0, z: az };
  const chordA = A.a - S.a;
  const chordZ = A.z - S.z;
  const chord = Math.max(4, Math.hypot(chordA, chordZ));
  const dir = { a: chordA / chord, z: chordZ / chord };
  const perp = { a: dir.z, z: -dir.a }; // away from the body (forward/up on the swing's opening side)
  const sag = chord * 0.3;
  const mid = { a: (S.a + A.a) / 2, z: (S.z + A.z) / 2 };
  const bulge = { a: mid.a + perp.a * sag, z: mid.z + perp.z * sag };
  const vS = { a: S.a - mid.a, z: S.z - mid.z };
  const tC = (sag * sag - (vS.a * vS.a + vS.z * vS.z)) / (2 * (sag - (perp.a * vS.a + perp.z * vS.z) || 1e-6));
  const center2 = { a: mid.a + perp.a * tC, z: mid.z + perp.z * tC };
  const R = Math.hypot(S.a - center2.a, S.z - center2.z);
  const thetaS = Math.atan2(S.z - center2.z, S.a - center2.a);
  const thetaA = Math.atan2(A.z - center2.z, A.a - center2.a);
  const thetaM = Math.atan2(bulge.z - center2.z, bulge.a - center2.a);
  const norm = (d) => {
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };
  const diffTo = (angle) => Math.abs(norm(angle - thetaM));
  const d1 = norm(thetaA - thetaS);
  const d2 = d1 > 0 ? d1 - Math.PI * 2 : d1 + Math.PI * 2;
  const delta = diffTo(thetaS + d1 / 2) <= diffTo(thetaS + d2 / 2) ? d1 : d2;
  const thetaApex = thetaS + delta;
  const at2 = (a, z) => ({ x: origin.x + blend.x * a, y: origin.y + blend.y * a, z: origin.z + z });
  const start = at2(S.a, S.z);
  const center = at2(center2.a, center2.z);
  const axis = { x: blend.x, y: blend.y, z: 0 };
  const lift = { x: 0, y: 0, z: 1 };
  return Object.freeze({
    apex: Object.freeze({ ...apex }),
    start: Object.freeze({ ...start }),
    center: Object.freeze({ ...center }),
    feet: { x: feet.x, y: feet.y, z: feetZ },
    facing: f,
    lateral: blend,
    axis: Object.freeze({ ...axis }),
    lift: Object.freeze({ ...lift }),
    normal: norm3(cross3(axis, lift)),
    R,
    forwardStart: sf,
    sag,
    thetaStart: thetaS,
    thetaApex,
    hitT: HIT,
    hitStop: HIT_STOP,
  });
}

/**
 * World point on the arc for a normalised rise `progress` (0 = floor start, 1 = apex contact). The arc is the
 * parametric circle `center + (axis*cos + lift*sin) * R` in the vertical plane through the start and the apex.
 */
export function arcPoint(arc, progress) {
  const theta = arc.thetaStart + (arc.thetaApex - arc.thetaStart) * clamp(progress);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return {
    x: arc.center.x + (arc.axis.x * c + arc.lift.x * s) * arc.R,
    y: arc.center.y + (arc.axis.y * c + arc.lift.y * s) * arc.R,
    z: Math.max(0, arc.center.z + (arc.axis.z * c + arc.lift.z * s) * arc.R),
  };
}

/** Head (leading edge) rise progress: eased to the apex on the hit beat, then frozen for the hit-stop. */
export function headProgress(t) {
  if (t < SWING_T0) return 0;
  const clamped = Math.min(t, HIT);
  return ease.outCubic(seg(clamped, SWING_T0, HIT));
}
/** Tail follows the head only after the apex hold, as the fighter drops the fist (0.3 -> 0.62s). */
export function tailProgress(t) {
  return smooth(TOP_END, DROP_END + 0.02, t);
}

// ---- drawing helpers ----------------------------------------------------------------------------
/**
 * Projected crescent ribbon between rise progress p0 (tail) and p1 (head). The ribbon thickens and heats toward
 * the leading edge and dissolves into the dither at the tail, so a still frame still reads as an upward sweep.
 */
function drawRibbon(ctx, project, arc, p0, p1, opts) {
  const span = p1 - p0;
  if (span < 0.01 || opts.alpha <= 0.02) return;
  const R = opts.ramp;
  const hot = opts.hot ?? 0;
  const center = projectWorld(project, arc.center);
  const arcSpan = Math.abs((arc.thetaApex - arc.thetaStart) * (p1 - p0));
  const steps = Math.max(14, Math.ceil((arcSpan * arc.R) / 1.0));
  let prev = null;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const p = p0 + span * u;
    const q = projectWorld(project, arcPoint(arc, p));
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
      // teardrop: thin, dissolving tail -> fat, white-hot head
      const prof = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.62)), 0.55);
      const hw = Math.max(1, Math.round(1 + opts.w * prof));
      const heat = Math.pow(u, 0.7);
      const body = hot > 0.1 ? R[6] : heat > 0.72 ? R[4] : heat > 0.38 ? R[3] : R[2];
      const rim = hot > 0.1 ? WHITE : heat > 0.72 ? R[6] : heat > 0.38 ? R[5] : R[4];
      const dark = hot > 0.1 ? R[4] : R[1];
      const tailDissolve = opts.alpha * (hot > 0.1 ? 1 : 0.3 + 0.7 * Math.pow(u, 0.5));
      for (let k = -hw; k <= hw; k++) {
        const rel = k / (hw + 1);
        const c = rel > 0.42 ? rim : rel > -0.3 ? body : dark;
        style(ctx, c, tailDissolve);
        pixel(ctx, q.x + nx * k, q.y + ny * k);
      }
      if (i % 5 === 2 && hw > 2) glowPx(ctx, q.x + nx * (hw + 1), q.y + ny * (hw + 1), 3 + opts.w * 0.5, hot > 0.1 ? R[6] : R[4], (hot > 0.1 ? 0.5 : 0.25) * opts.alpha * Math.pow(u, 0.8));
    }
    prev = q;
  }
  // dotted trace of where the edge has just been (upstream slash dotted trace), brightest at the head
  for (let i = 1; i <= 7; i++) {
    const p = Math.max(0, p1 - i * 0.035);
    if (p < p0) break;
    const q = projectWorld(project, arcPoint(arc, p));
    style(ctx, i < 3 ? R[6] : R[4], opts.alpha * (1 - i / 8) * 0.8);
    pixel(ctx, q.x, q.y);
  }
  // bright leading edge riding the hand
  const headP = projectWorld(project, arcPoint(arc, p1));
  if (hot > 0.1) {
    disc(ctx, headP.x, headP.y, 2, WHITE, 0.9 * opts.alpha);
    glowPx(ctx, headP.x, headP.y, 12, R[6], 0.5 * opts.alpha);
  } else {
    sparkle(ctx, headP.x, headP.y, 2, R[5], R[3], 0.75 * opts.alpha);
    glowPx(ctx, headP.x, headP.y, 6, R[4], 0.35 * opts.alpha);
  }
}

/** Rising speed lines beside the crescent (upstream: dashed light columns while the fist goes up). */
function drawSpeedLines(ctx, project, arc, u, seed) {
  if (u <= 0 || u >= 0.2) return;
  const k = u / 0.2;
  for (let i = 0; i < 3; i++) {
    const p0 = 0.18 + i * 0.22;
    const base = arcPoint(arc, p0);
    const xs = projectWorld(project, { x: base.x + arc.facing.x * (i - 1) * 5, y: base.y + arc.facing.y * (i - 1) * 5, z: 1 });
    const len = 12 + i * 5;
    const rise = 32 * k;
    for (let d = 0; d < len; d += 2) {
      const t = d / len;
      const q = projectWorld(project, {
        x: base.x + arc.facing.x * (i - 1) * 5,
        y: base.y + arc.facing.y * (i - 1) * 5,
        z: 1 + Math.max(0, d + rise),
      });
      style(ctx, d < 2 ? WHITE : d < len * 0.5 ? RAMP[5] : RAMP[3], (1 - t) * (1 - k) * 0.85);
      pixel(ctx, xs.x, q.y);
      if (rand(seed, i, d) > 0.7) pixel(ctx, xs.x + 1, q.y);
    }
  }
}

/**
 * The comic impact star: bold ink outline, hot core, alternating spikes, burst lines and a ring.
 * `q` is seconds since the apex hit; the star pops past full size, holds through the hit-stop, then shrinks.
 */
function drawComicStar(ctx, project, apexWorld, q, seed) {
  const p = projectWorld(project, apexWorld);
  if (q < 0 || q > 0.4) return;
  const pop = ease.outBack(clamp(q / 0.05), 2.6);
  const out = 1 - smooth(0.16, 0.38, q);
  const sc = pop * (0.35 + 0.65 * out);
  const turn = q * 1.2;
  const shake = q < HIT_STOP ? Math.round(Math.sin(q * 240) * 1.2) : 0;
  const cx = p.x + shake;
  const cy = p.y;
  if (sc > 0.08) {
    const spikes = 10;
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * TAU + rand(seed, i, 301) * 0.24 - Math.PI / 2 + turn;
      const len = (i % 2 ? 10 : 18) + rand(seed, i, 302) * 6;
      const w = i % 2 ? 2.2 : 3;
      for (const pass of [0, 1, 2]) {
        const L = len * sc * (pass === 2 ? 0.55 : 1);
        for (let d = 0; d <= L; d += 0.5) {
          const hw0 = w * (1 - d / Math.max(L, 0.001)) * Math.min(1, 0.5 + d / 3) * (0.8 + 0.2 * sc);
          const hw = pass === 0 ? hw0 + 0.8 : pass === 1 ? hw0 : hw0 * 0.45;
          for (let o = -hw; o <= hw; o += 0.5) {
            const color = pass === 0 ? INK : pass === 1 ? (d < L * 0.35 ? RAMP[5] : RAMP[3]) : q < 0.05 ? WHITE : RAMP[6];
            px(ctx, cx + Math.cos(a) * d - Math.sin(a) * o, cy + Math.sin(a) * d + Math.cos(a) * o, color, 1);
          }
        }
      }
    }
    const core = 2.4 * sc * (q < 0.05 ? 1.15 : 1);
    disc(ctx, cx, cy, core + 1, RAMP[5], 1);
    disc(ctx, cx, cy, core, q < 0.05 ? WHITE : RAMP[6], 1);
    glowPx(ctx, cx, cy, 20 + 8 * sc, RAMP[4], 0.4 * out);
    glowPx(ctx, cx, cy, 8, RAMP[6], 0.5 * out);
  }
  // ring bursting out round the star, breaking into dots
  const rq = q - 0.02;
  if (rq >= 0 && rq < 0.22) {
    const k = rq / 0.22;
    const r = 7 + 17 * ease.outCubic(k);
    const col = k < 0.25 ? WHITE : k < 0.5 ? RAMP[5] : k < 0.75 ? RAMP[4] : RAMP[3];
    ellipseRing(ctx, cx, cy, r, r, col, 1.05 - k);
    if (k > 0.45) ellipseRing(ctx, cx, cy, r - 1, r - 1, RAMP[3], (1 - k) * 0.6);
  }
  // radial burst lines
  const bq = q - 0.02;
  if (bq >= 0 && bq < 0.2) {
    const k = bq / 0.18;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2 + rand(seed, i, 303) * 0.3;
      const r0 = randRange(seed, i, 304, 15, 18) + 10 * ease.outCubic(k);
      const L = randRange(seed, i, 305, 5, 9) * (1 - k);
      linePx(ctx, cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * (r0 + L), cy + Math.sin(a) * (r0 + L), k < 0.4 ? WHITE : RAMP[5], 1 - k);
    }
  }
  // twinkles around the star
  for (let i = 0; i < 6; i++) {
    const t0 = HIT + rand(seed, i, 306) * 0.04;
    const age = q - (t0 - HIT);
    const life = randRange(seed, i, 307, 0.12, 0.3);
    if (age <= 0 || age > life) continue;
    const a = rand(seed, i, 308) * TAU;
    const d = randRange(seed, i, 309, 12, 24);
    const x = cx + Math.cos(a) * d;
    const y = cy + Math.sin(a) * d * 0.85;
    const u = age / life;
    sparkle(ctx, x, y, 1 + (u < 0.4 ? 1 : 0), u < 0.4 ? WHITE : RAMP[5], RAMP[3], 1 - u);
  }
}

/** Ballistic sparks + rising embers of the strike; the particle clock freezes during the hit-stop. */
function drawSparks(ctx, project, apexWorld, t, seed) {
  const age = t - HIT;
  if (age < 0 || age > 0.8) return;
  const motion = Math.max(0, t - HIT - HIT_STOP); // frozen during the hit-stop
  for (let i = 0; i < 16; i++) {
    const life = randRange(seed, i, 321, 0.16, 0.5);
    if (motion > life) continue;
    const a = -Math.PI / 2 + randRange(seed, i, 322, -1.9, 1.9);
    const speed = randRange(seed, i, 323, 60, 170);
    const vx = Math.cos(a) * speed;
    const vy = Math.sin(a) * speed;
    const wz = apexWorld.z + vy * motion - 240 * motion * motion;
    const q = projectWorld(project, {
      x: apexWorld.x + vx * motion,
      y: apexWorld.y + vx * 0.0 + (rand(seed, i, 324) - 0.5) * 8 * motion,
      z: Math.max(0, wz),
    });
    const u = motion / life;
    style(ctx, u < 0.35 ? WHITE : u < 0.65 ? SPARKS[1] : u < 0.85 ? SPARKS[2] : SPARKS[3], 1 - u * u);
    pixel(ctx, q.x, q.y);
    if (u < 0.2) glowPx(ctx, q.x, q.y, 3, SPARKS[1], 0.25);
  }
  // embers drifting off the strike until the sample end (closed form: they never depend on frame order)
  for (let i = 0; i < 7; i++) {
    const t0 = HIT + 0.18 + rand(seed, i, 331) * 0.2;
    const a = age - (t0 - HIT);
    const life = randRange(seed, i, 332, 0.2, 0.5);
    if (a <= 0 || a > life) continue;
    const u = a / life;
    const q = projectWorld(project, {
      x: apexWorld.x + (rand(seed, i, 333) - 0.5) * 14 + a * 6,
      y: apexWorld.y + (rand(seed, i, 334) - 0.5) * 8,
      z: apexWorld.z + 2 + a * (14 + i * 2),
    });
    style(ctx, u < 0.4 ? RAMP[5] : u < 0.75 ? RAMP[3] : RAMP[1], 1 - u);
    pixel(ctx, q.x, q.y);
  }
}

/** Floor dust: the fist leaving the floor at 0.02s and the landing at 0.56s. */
function drawDust(ctx, project, feet, t, seed) {
  for (const [t0, shake] of [[0.02, 0], [0.56, 1]]) {
    const age = t - t0;
    if (age < 0 || age > 0.5) continue;
    const k = 1 - age / 0.5;
    groundDisc(ctx, project, feet, 6 + 9 * ease.outCubic(clamp(age / 0.4)), {
      step: 2,
      alphaAt: (u) => clamp(0.24 * k * (1 - u)),
      colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 341 + shake) > 0.55 ? "#6a6080" : "#4a4458"),
    });
    groundRing(ctx, project, feet, { radius: 5 + 9 * ease.outCubic(clamp(age / 0.4)), color: "#6a6080", alpha: 0.28 * k });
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
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const resolveAnchor = options.resolveAnchor;
  const arc = buildArc(resolveAnchor, facing);
  const hitWorld = arc.apex;
  const items = [];

  // ---- ground layer: floor dust on the take-off and the landing --------------------------------
  {
    const feet = arc.feet;
    items.push({
      id: "uppercut-floor",
      layer: "ground",
      groundPoint: { x: feet.x, y: feet.y },
      draw(ctx, project) {
        drawDust(ctx, project, feet, time, seed);
      },
    });
  }

  // ---- world layer: the rising crescent -------------------------------------------------------
  const head = headProgress(time);
  const tail = tailProgress(time);
  const lifeFade = 1 - smooth(DROP_END + 0.02, DROP_END + 0.14, time);
  if (time >= SWING_T0 && head > tail + 0.01 && lifeFade > 0.02) {
    items.push({
      id: "uppercut-arc",
      layer: "world",
      groundPoint: { x: hitWorld.x, y: hitWorld.y },
      actor: "caster",
      relativeOrder: 1, // the rising blade is between the caster and the camera
      draw(ctx, project) {
        const hot = time >= HIT && time < HIT + 0.03 ? 1 : 0;
        drawRibbon(ctx, project, arc, tail, head, { ramp: RAMP, w: 5, alpha: lifeFade, hot });
        // a thinner echo just inside the main crescent (upstream slash echo)
        const echoTail = Math.max(0, tail - 0.05);
        const echoHead = Math.max(echoTail, head - 0.04);
        drawRibbon(ctx, project, arc, echoTail, echoHead, { ramp: RAMP.slice(0, 6), w: 2.2, alpha: lifeFade * 0.55, hot });
        drawSpeedLines(ctx, project, arc, time - SWING_T0, seed);
      },
    });
  }

  // ---- world layer: apex impact feedback ------------------------------------------------------
  const q = time - HIT;
  if (q >= 0 && q < 0.4) {
    items.push({
      id: "uppercut-impact",
      layer: "world",
      groundPoint: { x: hitWorld.x, y: hitWorld.y },
      actor: "caster",
      relativeOrder: 1,
      hitWorld: { x: hitWorld.x, y: hitWorld.y, z: hitWorld.z },
      capture: "caster.hand@" + HIT,
      draw(ctx, project) {
        // the white-hot freeze frame of the blow: a flash that holds for the whole hit-stop
        const flash = 1 - smooth(HIT_STOP, HIT_STOP + 0.08, q);
        if (flash > 0.02) {
          const p = projectWorld(project, hitWorld);
          disc(ctx, p.x, p.y, 2 + 3 * flash, WHITE, 0.9 * flash);
          glowPx(ctx, p.x, p.y, 18, RAMP[5], 0.5 * flash);
          glowPx(ctx, p.x, p.y, 9, WHITE, 0.6 * flash);
        }
        drawComicStar(ctx, project, hitWorld, q, seed);
        drawSparks(ctx, project, hitWorld, time, seed);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx uppercut, MIT) for the horizontal reference canvas. */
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
export const debug = Object.freeze({
  timeline: Object.freeze({
    swingStart: SWING_T0,
    hit: HIT,
    hitStop: HIT_STOP,
    sweep: SWEEP,
    topEnd: TOP_END,
    dropEnd: DROP_END,
    duration: DURATION,
  }),
  buildArc,
  arcPoint,
  headProgress,
  tailProgress,
  /** The fixed-time strike point: resolveAnchor("caster", "hand", 0.076) — the face-height apex contact. */
  apexAnchor(resolveAnchor, facing = { x: 1, y: 0 }) {
    return queryAnchor(resolveAnchor, "caster", "hand", HIT, facing);
  },
  /** Arc start (floor) / apex (contact) with optional projection so tests can assert the screen delta. */
  arcGeometry(resolveAnchor, facing = { x: 1, y: 0 }, project = null) {
    const arc = buildArc(resolveAnchor, facing);
    const start = { ...arc.start };
    const apex = { ...arc.apex };
    const out = { arc, start, apex, apexZ: apex.z, startZ: start.z, radius: arc.R, facing: arc.facing };
    if (typeof project === "function") {
      const startScreen = project(start);
      const apexScreen = project(apex);
      out.startScreen = startScreen;
      out.apexScreen = apexScreen;
      out.deltaY = startScreen.y - apexScreen.y;
    }
    return out;
  },
  /** Hit-stop telemetry: the edge/hand geometry is frozen from `hit` to `hit + hitStop`. */
  hitStopState(t) {
    return { active: t >= HIT && t < HIT + HIT_STOP, head: headProgress(t), frozenUntil: HIT + HIT_STOP };
  },
  /** Arc span currently painted (used to prove the crescent has real length at the hit beat). */
  spanAt(t) {
    const head = headProgress(t);
    const tail = tailProgress(t);
    return { head, tail, span: Math.max(0, head - tail) };
  },
  /** The apex contact's fixed world point and its offset from the caster feet (face height, forward of the body). */
  strikeOffset(resolveAnchor, facing = { x: 1, y: 0 }) {
    const apex = queryAnchor(resolveAnchor, "caster", "hand", HIT, facing);
    const feet = queryAnchor(resolveAnchor, "caster", "feet", 0, facing);
    return { apex, feet, dz: apex.z - feet.z, len: len3({ x: apex.x - feet.x, y: apex.y - feet.y, z: apex.z - feet.z }) };
  },
});