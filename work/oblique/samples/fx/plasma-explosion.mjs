// Sample — pixelfx explosions/plasma-explosion, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/explosions/plasma-explosion.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a blue-violet energy blast with no smoke — a white flash,
// a ball of plasma that swells and hollows out into a thinning shell, shock rings racing out (and a ring seen in
// depth), lightning arcs crackling off the heart, motes and short-lived flakes flying out (~1.7 s one-shot).
//
// Oblique rebuild:
//   * the burst is committed to the target's `hit` anchor queried at the fixed blast time (HIT_T = 0);
//   * the plasma ball, the white flash, the two shock rings and the flare are camera-facing light at the projection
//     of that world point (a plasma sphere projects to a disk); the ball's banding/filaments are per-pixel closed-form
//     functions of (angle, distance, boiling frame), never per-frame state;
//   * the "ring out of depth" is a *real* projected world circle at the burst's height (its far and near halves are
//     the depth cue the side-view effect faked with a tilted band);
//   * the lightning arcs are world-space 3D bolts from the burst centre outward (jagged via `boltPath` + `drawBolt`),
//     re-struck every 1/18 s with a deterministic strike index;
//   * motes and flakes are closed-form 3D bodies flying out with a real height z; the floor only gets the small
//     cyan light pool the blast casts (upstream `lights`);
//   * one-shot identity preserved: 1.7 s, empty at/after the duration, the last flakes keep the tail frame alive.

import {
  TAU,
  boltPath,
  clamp,
  disc,
  drawBolt,
  ease,
  fitPalette,
  glowPx,
  groundItem,
  groundLightPool,
  hotFirst,
  lightHalo,
  pnoise,
  projectWorld,
  px,
  ringPx,
  sanitizeSeed,
  smooth,
  starGlyph,
  style,
  tabulate,
  targetHit,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/explosions/plasma-explosion.js";

export const id = "plasma-explosion";
export const name = "等离子爆炸";
export const referenceEffectId = "pixelfx:explosions/plasma-explosion";
export const duration = 1.7;
export const loop = false;
export const defaultSeed = 7;
export const description =
  "命中点的蓝紫等离子爆：白闪 + 八芒星耀 → 等离子球膨胀-中空成薄壳（涌动光带/丝状亮纹）→ 快慢双冲击环 + 一道真实高度上的纵深环 → 球心向外炸出 3D 电弧；碎片/光斑四散，地面只留一小片青色光池。";

export const keyframes = Object.freeze([
  { t: 0.03, label: "白闪 / 八芒星耀" },
  { t: 0.14, label: "等离子球膨胀" },
  { t: 0.3, label: "薄壳中空 / 冲击环" },
  { t: 0.5, label: "电弧炸开" },
  { t: 0.7, label: "球壳消散 / 碎片飞散" },
  { t: 1.05, label: "余晖与光斑" },
  { t: 1.69, label: "光斑熄灭（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream plasma-explosion.js) ---------------------------------------
const DURATION = 1.7;
const HIT_T = 0; // the blast instant: upstream spawns the burst at creation
const BALL = 0.55; // the plasma ball's growth window (upstream `BALL`)
const RING_FAST = 0.42; // the fast bright shock ring
const RING_SLOW = 0.6; // the slower violet ring
const DEPTH_RING = 0.5; // the ring racing round the blast on a horizontal world plane
const ARC_END = 0.85; // the lightning stops
const BALL_R = 35; // the plasma ball's full radius in design px (upstream 5 + 30)

// upstream plasma-explosion palette (MIT): blue-violet body + violet accent
const C = fitPalette(["#0a0828", "#1a1c6e", "#2c3cc0", "#4a7cf0", "#7cc0ff", "#c8ecff", "#ffffff"], 7);
const V = fitPalette(["#1c0a30", "#4a1a8c", "#8a3ce0", "#c48cff", "#f0d8ff"], 5);
const H = hotFirst(C); // hot-first ramp for the bolts / flares (index 0 = white)
const WHITE = "#ffffff";

/** The committed burst centre (world space) — queried at the fixed blast time. */
export function burstOf(options = {}) {
  return targetHit(options.resolveAnchor, HIT_T, { x: 82, y: -30, z: 13 });
}

/** The plasma ball's radius (design px) at t (upstream `shell`). */
export function shellRadius(t) {
  return 5 + (BALL_R - 5) * ease.outCubic(clamp(t / BALL));
}

/** The fast bright shock ring's radius (design px), or 0 once it is done. */
export function ringRadiusFast(t) {
  const u = t / RING_FAST;
  return u < 0 || u >= 1 ? 0 : 8 + 84 * ease.outCubic(u);
}

/** The slower violet shock ring's radius (design px), or 0 when it is not alive. */
export function ringRadiusSlow(t) {
  const u = (t - 0.06) / RING_SLOW;
  return u <= 0 || u >= 1 ? 0 : 6 + 60 * ease.outCubic(u);
}

/** The depth ring's radius (world units) on its horizontal plane, or 0 when it is not alive. */
export function depthRingRadius(t) {
  const u = (t - 0.03) / DEPTH_RING;
  return u <= 0 || u >= 1 ? 0 : 12 + 40 * ease.outCubic(u);
}

/** How strongly the lightning is still crackling (1 at the burst -> 0 at ARC_END). */
export function arcAmount(t) {
  return 1 - smooth(0.15, ARC_END, t);
}

/** A unit 3D direction from a flat random stream. */
function dir3(r) {
  const a = r.range(0, TAU);
  const el = Math.asin(r.range(-1, 1));
  return { x: Math.cos(a) * Math.cos(el), y: Math.sin(a) * Math.cos(el), z: Math.sin(el), a, el };
}

/** The 46 fast motes thrown out of the heart (upstream P.MOTE). */
export function motesOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 46, 100, (r) => {
    const dir = dir3(r);
    const sp = r.range(50, 150);
    return {
      born: 0,
      life: r.range(0.2, 0.42),
      vx: dir.x * sp,
      vy: dir.y * sp,
      vz: dir.z * sp * 0.6 + 6,
      cols: [C[6], C[5], C[4], V[3]],
      start: { x: burst.x + dir.x * 2, y: burst.y + dir.y * 2, z: burst.z + dir.z * 2 },
    };
  });
}

/** The 26 short-lived flakes (upstream P.FLAKE): bright four-point stars drifting out, some burning to the end. */
export function flakesOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 26, 160, (r, i) => {
    const dir = dir3(r);
    const sp = r.range(18, 60);
    return {
      born: 0,
      // the last few burn right up to the duration so duration - 1/1000 s still has visible content
      life: i % 4 === 0 ? DURATION : r.range(0.8, 1.5),
      vx: dir.x * sp,
      vy: dir.y * sp,
      vz: dir.z * sp * 0.8 + 4,
      g: 18,
      size: r.range(0.6, 1.6),
      col: [C[5], V[3], V[4]][i % 3],
      start: { x: burst.x + dir.x * 4, y: burst.y + dir.y * 4, z: burst.z + dir.z * 4 },
    };
  });
}

/** One mote/flake position at age (linear + a small gravity sink, so no per-frame state). */
function bodyAt(body, age) {
  return {
    x: body.start.x + body.vx * age,
    y: body.start.y + body.vy * age,
    z: Math.max(0.3, body.start.z + body.vz * age - 0.5 * (body.g || 0) * age * age),
  };
}

// ---- drawing ----------------------------------------------------------------------------------------

/** The plasma ball: per-pixel banded shell with filaments, hollowing out as it swells. */
function drawBall(ctx, cx, cy, t) {
  if (t >= BALL) return;
  const u = t / BALL;
  const r = shellRadius(t);
  const hollow = smooth(0.35, 1, u);
  const boil = Math.floor(t * 20);
  const R = Math.ceil(r);
  const X = Math.round(cx);
  const Y = Math.round(cy);
  for (let dy = -R; dy <= R; dy += 1) {
    for (let dx = -R; dx <= R; dx += 1) {
      const d = Math.hypot(dx, dy);
      if (d > R) continue;
      const a = Math.atan2(dy, dx);
      const edge = r * (1 + 0.1 * pnoise(a * 3 + boil * 0.7, 3, 11));
      if (d > edge) continue;
      const v = d / edge;
      if (v < hollow * 0.92) continue;
      // turbulent bands swirling round the heart, and bright filaments twisting through them
      const n = pnoise(a * 4 + d * 0.25 + boil * 0.5, 5, 17);
      const w = v + n * 0.14;
      const fil = Math.abs(Math.sin(a * 5 + d * 0.32 - t * 14 + n * 2.5)) < 0.1;
      let col;
      if (v > 0.9) col = V[2];
      else if (fil && v > 0.3) col = u < 0.5 ? WHITE : C[5];
      else if (w < 0.32 - u * 0.25) col = WHITE;
      else if (w < 0.52) col = C[5];
      else if (w < 0.72) col = C[4];
      else if (w < 0.86) col = u < 0.5 ? C[3] : V[3];
      else col = V[2];
      px(ctx, X + dx, Y + dy, col, 0.85 + 0.15 * (1 - v));
    }
  }
  glowPx(ctx, X, Y, r * 1.6 + 6, C[4], 0.6 * (1 - u));
}

/** The white flash, the 8-ray flare and the two camera-facing shock rings. */
function drawFlashAndRings(ctx, cx, cy, t) {
  const X = Math.round(cx);
  const Y = Math.round(cy);
  if (t < 0.07) disc(ctx, X, Y, 9 - t * 60, WHITE);
  if (t < 0.25) {
    const k = 1 - t / 0.25;
    const L = 52 * Math.pow(k, 1.3);
    for (let i = 0; i < 8; i += 1) {
      const diag = i % 2 === 1;
      const an = (i * TAU) / 8;
      const len = diag ? L * 0.42 : L;
      const ca = Math.cos(an);
      const sa = Math.sin(an);
      for (let d = 0; d <= len; d += 0.5) {
        const v = len > 0 ? d / len : 0;
        px(ctx, X + ca * d, Y + sa * d, diag ? (v < 0.5 ? C[5] : C[4]) : v < 0.3 ? WHITE : v < 0.65 ? C[5] : C[4], v < 0.7 ? 1 : 1 - (v - 0.7) / 0.35);
      }
    }
    glowPx(ctx, X, Y, 4 + L * 1.2, C[4], 0.3 * k);
    glowPx(ctx, X, Y, 2 + L * 0.3, WHITE, 0.25 * k);
  }
  const u1 = t / RING_FAST;
  if (u1 < 1) {
    const r = 8 + 84 * ease.outCubic(u1);
    ringPx(ctx, X, Y, r, u1 < 0.25 ? WHITE : C[5], 1.15 - u1, Math.max(1, Math.round(3 * (1 - u1))));
    ringPx(ctx, X, Y, r - 2, C[4], 0.3 * (1 - u1), 1);
  }
  const u2 = (t - 0.06) / RING_SLOW;
  if (u2 > 0 && u2 < 1) ringPx(ctx, X, Y, 6 + 60 * ease.outCubic(u2), V[3], 1.1 - u2, Math.max(1, Math.round(2 * (1 - u2))));
}

/** The "in and out of depth" ring: a real horizontal world circle at the burst's height (near/far halves read apart). */
function drawDepthRing(ctx, project, t, burst) {
  const u = (t - 0.03) / DEPTH_RING;
  if (u <= 0 || u >= 1) return;
  const radius = 12 + 40 * ease.outCubic(u);
  const z = burst.z - 2;
  const alpha = 1.15 - u;
  for (let k = 0; k < 2; k += 1) {
    const rr = radius - k * 2;
    if (rr < 1) break;
    const n = Math.max(28, Math.ceil(rr * 2.2));
    let prev = null;
    for (let i = 0; i <= n; i += 1) {
      const a = (i / n) * TAU;
      const p = projectWorld(project, { x: burst.x + Math.cos(a) * rr, y: burst.y + Math.sin(a) * rr, z: z + k * 3 });
      if (prev) {
        const sin = Math.sin(a);
        // the near half of the ring (sin > 0, toward the camera) is brighter
        style(ctx, k === 0 ? (sin > 0 ? C[5] : V[3]) : C[4], alpha * (sin > 0 ? 1 : 0.55) * (k === 0 ? 1 : 0.6));
        ctx.fillRect(Math.round(prev.x), Math.round(prev.y), 1, 1);
      }
      prev = p;
    }
  }
}

/** Lightning arcs crackling out of the heart: world-space 3D bolts, re-struck every 1/18 s. */
function drawArcs(ctx, project, t, burst, seed) {
  const left = 1 - smooth(0.15, ARC_END, t);
  if (left <= 0.02) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const strike = Math.floor(t * 18);
  const n = 2 + Math.round(4 * left);
  for (let i = 0; i < n; i += 1) {
    const a = 2.399963229728653 * (i + 1) + strike * 0.7;
    const el = Math.sin(i * 2.3 + strike * 1.1) * 0.7;
    const L = (26 + (i % 3) * 12) * (0.45 + 0.55 * left);
    const to = {
      x: burst.x + Math.cos(a) * Math.cos(el) * L,
      y: burst.y + Math.sin(a) * Math.cos(el) * L,
      z: burst.z + Math.sin(el) * L,
    };
    const pts = boltPath(project, burst, to, S, 300 + i * 7 + strike, { amp: 3.2, segments: 5, t, wobble: 1.1 });
    drawBolt(ctx, pts, H, { width: 1, glow: 0.4, core: 0.4, alpha: 0.85 * left });
  }
  // little arcs crawling over the shell rim (screen-facing sparkles on the projected ball edge)
  if (t < BALL) {
    const r = shellRadius(t);
    const p = projectWorld(project, burst);
    for (let i = 0; i < 3; i += 1) {
      const a = 2.1 * (i + 1) + strike * 0.9;
      const b = a + 0.4;
      px(ctx, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, WHITE, 0.75 * left);
      px(ctx, p.x + Math.cos(b) * r, p.y + Math.sin(b) * r, C[5], 0.6 * left);
      px(ctx, p.x + Math.cos((a + b) / 2) * (r - 1), p.y + Math.sin((a + b) / 2) * (r - 1), C[4], 0.5 * left);
    }
  }
}

/** Motes and flakes: closed-form 3D bodies flying out (streaks for the fast motes, star glyphs for the flakes). */
function drawBodies(ctx, project, t, burst, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const mote of motesOf(burst, S)) {
    const age = t - mote.born;
    if (age < 0 || age > mote.life) continue;
    const k = 1 - age / mote.life;
    const now = bodyAt(mote, age);
    const prev = bodyAt(mote, Math.max(0, age - 0.035));
    const nowPx = projectWorld(project, now);
    const prevPx = projectWorld(project, prev);
    const col = k > 0.6 ? mote.cols[0] : k > 0.3 ? mote.cols[1] : mote.cols[2];
    style(ctx, col, Math.min(1, k * 1.4));
    ctx.fillRect(Math.round(nowPx.x), Math.round(nowPx.y), 1, 1);
    if (age < mote.life - 0.05) {
      style(ctx, mote.cols[3], 0.6 * k);
      const n = Math.max(2, Math.ceil(Math.abs(nowPx.x - prevPx.x) + Math.abs(nowPx.y - prevPx.y)));
      for (let i = 1; i < n; i += 1) {
        ctx.fillRect(Math.round(prevPx.x + ((nowPx.x - prevPx.x) * i) / n), Math.round(prevPx.y + ((nowPx.y - prevPx.y) * i) / n), 1, 1);
      }
    }
    if (k > 0.7) glowPx(ctx, nowPx.x, nowPx.y, 4, col, 0.25 * k);
  }
  for (const flake of flakesOf(burst, S)) {
    const age = t - flake.born;
    if (age < 0 || age > flake.life) continue;
    const k = 1 - age / flake.life;
    const now = bodyAt(flake, age);
    const p = projectWorld(project, now);
    const size = Math.max(0.5, flake.size * Math.min(1, k * 3));
    starGlyph(ctx, p.x, p.y, size, flake.col, Math.min(1, 0.35 + k * 1.2), WHITE);
    if (k > 0.55) lightHalo(ctx, project, now, 4, flake.col, 0.2 * k);
  }
}

// ---- sample contract --------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const burst = burstOf(options);
  const groundPoint = { x: burst.x, y: burst.y };
  const items = [];

  // the floor: only the small cyan light pool the blast casts (plus a faint rim as it dies)
  items.push(
    groundItem("plasma-ground-light", groundPoint, (ctx, project) => {
      const k = 1 - smooth(0.15, DURATION - 0.02, time);
      groundLightPool(ctx, project, groundPoint, 22, C[4], 0.42 * k);
      groundLightPool(ctx, project, groundPoint, 11, C[5], 0.3 * k * k);
    }),
  );

  // the burst itself: camera-facing light at the projection of the committed hit point
  items.push(
    worldItem(
      "plasma-burst",
      groundPoint,
      (ctx, project) => {
        const p = projectWorld(project, burst);
        const cx = Math.round(p.x);
        const cy = Math.round(p.y);
        drawBall(ctx, cx, cy, time);
        drawFlashAndRings(ctx, cx, cy, time);
        drawDepthRing(ctx, project, time, burst);
        drawArcs(ctx, project, time, burst, seed);
      },
      { actor: "target", relativeOrder: 1 },
    ),
  );

  // motes + flakes are real 3D bodies (they keep flying after the ball is gone)
  if (time < DURATION) {
    items.push(
      worldItem("plasma-debris", groundPoint, (ctx, project) => drawBodies(ctx, project, time, burst, seed), {
        actor: "target",
        relativeOrder: 1,
      }),
    );
  }
  return items;
}

/** Side-view original player (vendored pixelfx explosions/plasma-explosion, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "dark",
  });
}

// ---- recorder (debug parity: the recorded ball is byte-identical to what the host draws) -----------------

function recorderCtx() {
  const calls = [];
  let fillStyle = "#000000";
  let globalAlpha = 1;
  return {
    calls,
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(value) {
      fillStyle = String(value);
    },
    get globalAlpha() {
      return globalAlpha;
    },
    set globalAlpha(value) {
      globalAlpha = Number.isFinite(value) ? value : 1;
    },
    set globalCompositeOperation(_value) {},
    fillRect(x, y, w, h) {
      calls.push({ x, y, w, h, color: fillStyle, alpha: globalAlpha });
    },
  };
}

/** Ordered screen fills the plasma ball alone paints at t (needs the host projection; debug/test hook). */
export function paintBallAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const proj = typeof project === "function" ? project : ({ x, y, z = 0 }) => ({ x: 160 + x, y: 112 + y * 0.55 - z * 0.85 });
  const p = proj(burstOf(options));
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const recorder = recorderCtx();
  drawBall(recorder, X, Y, time);
  return { calls: recorder.calls, centre: { x: X, y: Y } };
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    hitTime: HIT_T,
    ball: BALL,
    ringFast: RING_FAST,
    ringSlow: RING_SLOW,
    depthRing: DEPTH_RING,
    arcEnd: ARC_END,
    ballRadius: BALL_R,
    duration: DURATION,
  }),
  burstOf,
  shellRadius,
  ringRadiusFast,
  ringRadiusSlow,
  depthRingRadius,
  arcAmount,
  motesOf,
  flakesOf,
  paintBallAt,
  bodyAt,
  palette: C,
  accent: V,
});