// Sample — Pixelfx pickups/heart-pickup, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/pickups/heart-pickup.js` at 5294518c (vendored copy, see
// ../vendor/pixelfx/PROVENANCE.md). Beats kept: a plump glossy heart hovering over its shadow beats lub-dub —
// a big squash-and-stretch on the first beat, a smaller echo on the second, a swelling glow and a thin ring of
// light pulsing out on the big beat, a shoulder glint after each beat, and tiny hearts drifting off behind it.
//
// Oblique rebuild:
//   * the heart is a fixed world point: `site = target feet at t=0 + a fixed offset`; `resolveAnchor` is only
//     queried at t=0, so a moving target cannot drag the pickup;
//   * the body is a `layer:"world"` billboard around `project({ x, y, z })` with a real world-z hover bob; the floor
//     shadow is a `layer:"ground"` projected ground disc on the same (x,y), and it shrinks/fades as the heart rises;
//   * the beat's thin light ring is re-authored as a projected ground ring expanding out from the fixed ground
//     point (a real floor ring, not a screen circle), and the tiny hearts that drift off are real world points
//     whose z only grows — the whole 1.2 s loop is a pure closed-form function of the quantised loop phase, so
//     `frameAt(t) === frameAt(t + duration)` holds bit-exactly and any beat phase can be jumped to.

import { TAU, clamp, fitPalette, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, groundDisc, groundRing, px, projectWorld, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/pickups/heart-pickup.js";

export const id = "heart-pickup";
export const name = "爱心拾取";
export const referenceEffectId = "pixelfx:pickups/heart-pickup";
export const duration = 1.2;
export const loop = true;
export const defaultSeed = 4;
export const description =
  "固定世界点的饱满心形：lub-dub 大挤压回弹+小回声、光与地面细环随节拍脉动外扩、肩部闪光、小心形飘散上升；地面影随悬浮高度收缩变淡，1.2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.06, label: "第一拍大挤压" },
  { t: 0.16, label: "回弹拉伸" },
  { t: 0.28, label: "小回声" },
  { t: 0.54, label: "光晕最亮" },
  { t: 0.84, label: "小心形飘散" },
  { t: 1.14, label: "循环接缝" },
]);

// ---- timeline ------------------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe frame time: quantised to whole ms, reduced modulo the cycle. frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

// ---- palette (upstream default red ramp) ----------------------------------------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#1a0408", "#4a0a14", "#8a1222", "#d02436", "#ff4a56", "#ff8a8e", "#ffd0cc", "#ffffff"];
const C = fitPalette(REF_PALETTE, 8);
const INK = "#12060c";

// ---- fixed world site ----------------------------------------------------------------------------

/** The heart hovers this far (world units) from the target's feet *at t=0* — a fixed world point. */
export const SITE_OFFSET = Object.freeze({ x: -24, y: -16 });

/** World ground point of the heart. Only queries the anchor at t=0, so a moving actor cannot drag it. */
export function siteOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "target", "feet", 0, { x: 0, y: 0, z: 0 });
  return { x: feet.x + SITE_OFFSET.x, y: feet.y + SITE_OFFSET.y, z: 0 };
}

// ---- beat / pose / shadow (pure functions of the loop phase) -------------------------------------

const HOVER_Z = 20; // world height of the heart
const BOB = 1.2; // world z hover bob amplitude
const LUB = 0.04; // the two beats, as loop phase (upstream constants)
const DUB = 0.24;
const BEAT_SPAN = 0.3;
const MINI_COUNT = 4; // tiny hearts drifting off, four a cycle as upstream
const MINI_LIFE = 0.95 * DUR;

/** A beat: a sharp squash that springs back through a stretch (upstream `beat`). */
export function beatAt(phase, at, strength = 1) {
  const u = phase - at;
  if (u < 0 || u > BEAT_SPAN) return 0;
  return strength * Math.exp(-u * 16) * Math.cos(u * 34);
}

/** The lub-dub pulse: the big beat, its smaller echo and the wrap of the big beat from the previous cycle. */
export function pulseAt(phase) {
  return beatAt(phase, LUB, 1) + beatAt(phase, DUB, 0.55) + beatAt(phase + 1, LUB, 1);
}

/** Hover pose at a loop phase: real world z bob + the beat squash/stretch scale. */
export function poseAt(phase) {
  const b = pulseAt(phase);
  const sin = Math.sin(phase * TAU);
  return {
    z: HOVER_Z + BOB * sin,
    lift: 0.5 + 0.5 * sin,
    pulse: b,
    scaleX: 1 + 0.16 * b,
    scaleY: 1 - 0.13 * b,
  };
}

/** Floor shadow at a loop phase: the higher the heart, the smaller and fainter its shadow. */
export function shadowAt(phase) {
  const { lift } = poseAt(phase);
  return { radius: 8.5 - 1.8 * lift, alpha: 0.8 - 0.25 * lift };
}

/** The thin light ring snapping out on the big beat, as a world floor ring. */
export function ringAt(phase) {
  const u = ((((phase - LUB) % 1) + 1) % 1);
  const active = u < 0.28;
  const k = u / 0.28;
  return {
    active,
    u,
    k: clamp(k),
    radius: active ? 9 + 8 * (1 - (1 - k) ** 3) : 0,
    alpha: active ? 0.85 * (1 - k) : 0,
  };
}

/** Seed table for the tiny hearts drifting off behind the pickup. */
export function minisOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: MINI_COUNT }, (_, i) => ({
    i,
    spawn: i / MINI_COUNT + rand(S, i, 51) * 0.04,
    side: i % 2 ? 1 : -1,
    x0: randRange(S, i, 52, 2, 5),
    driftX: randRange(S, i, 53, 9, 15),
    driftZ: randRange(S, i, 54, 14, 19),
    sway: randRange(S, i, 55, 0, TAU),
    swayX: randRange(S, i, 56, 1.5, 2.5),
  }));
}

/** Pure state of one drifting tiny heart at a loop phase: a real world point whose z only grows. */
export function miniAt(site, mini, phase) {
  const age = ((((phase - mini.spawn) % 1) + 1) % 1) * DUR;
  if (age >= MINI_LIFE) return null;
  const u = age / MINI_LIFE;
  const alpha = Math.min(1, age / 0.12) * (1 - u * u);
  return {
    age,
    u,
    alpha,
    world: {
      x: site.x + mini.side * (mini.x0 + age * mini.driftX) + Math.sin(age * 7 + mini.sway) * mini.swayX,
      y: site.y,
      z: HOVER_Z + 4 + age * mini.driftZ,
    },
  };
}

// ---- drawing: ground layer (shadow + light pool + beat ring) --------------------------------------

function drawShadow(ctx, project, site, phase) {
  const shadow = shadowAt(phase);
  groundDisc(ctx, project, site, shadow.radius, {
    step: 1,
    alphaAt: (u) => shadow.alpha * 1.15 * (1 - u * u),
    colorAt: () => INK,
  });
}

function drawFloor(ctx, project, site, phase) {
  const pose = poseAt(phase);
  const beat = Math.max(0, pose.pulse);
  // pink light the heart throws on the floor, swelling on each beat
  groundDisc(ctx, project, site, 20, {
    step: 2,
    alphaAt: (u) => (0.2 + 0.12 * beat) * (1 - u) * (1 - u),
    colorAt: () => C[4],
  });
  groundDisc(ctx, project, site, 8, {
    step: 1,
    alphaAt: (u) => (0.36 + 0.18 * beat) * (1 - u),
    colorAt: (u) => (u < 0.5 ? C[5] : C[4]),
  });
  // the thin ring of light snapping out on the big beat: a real projected floor ring
  const ring = ringAt(phase);
  if (ring.active && ring.radius > 1) {
    groundRing(ctx, project, site, {
      radius: ring.radius,
      color: ring.k < 0.2 ? C[6] : C[5],
      alpha: ring.alpha,
      segments: Math.max(28, Math.ceil(ring.radius * 2)),
    });
    const q = projectWorld(project, { x: site.x, y: site.y + ring.radius, z: 0 });
    glowPx(ctx, q.x, q.y, 4, C[4], 0.2 * (1 - ring.k));
  }
}

// ---- drawing: the heart body (world billboard) ----------------------------------------------------

const HEART_W = 7.2; // upstream `W`
const HEART_BEVEL = 3.6; // upstream pillow bevel
const MINI_SPRITE = [".a.a.", "abbba", ".aba.", "..a.."];

/** Signed distance (px) to a heart of half-width w centred at (cx, cy): the classic sextic curve. */
function heartSdf(x, y, cx, cy, w, h = w) {
  const S = w / 1.14;
  const X = (x - cx) / S;
  const Y = -(y - cy) / (h / 1.14) + 0.12;
  const q = X * X + Y * Y - 1;
  const f = q * q * q - X * X * Y * Y * Y;
  const gx = 6 * X * q * q - 2 * X * Y * Y * Y;
  const gy = 6 * Y * q * q - 3 * X * X * Y * Y;
  return (f / Math.max(Math.hypot(gx, gy), 0.6)) * S;
}

/** The glossy pillow shading of the upstream `pillow()`: flat interior, rounded bevel edge, lit top-left. */
function pillowColor(sdfAt, cx, cy, px_, py_) {
  const d = sdfAt(px_, py_);
  if (d > 0) return null;
  const e = -d;
  const gx = sdfAt(px_ + 0.5, py_) - sdfAt(px_ - 0.5, py_);
  const gy = sdfAt(px_, py_ + 0.5) - sdfAt(px_, py_ - 0.5);
  const gl = Math.hypot(gx, gy) || 1;
  const k = Math.max(0, 1 - e / HEART_BEVEL) * 1.25;
  const sn = Math.sin(k);
  const cs = Math.cos(k);
  const lt = (gx / gl) * sn * -0.5 + (gy / gl) * sn * -0.6 + cs * 0.62;
  if (lt > 0.92 && e > 1.2) return "#ffffff";
  return lt > 0.8 ? C[6] : lt > 0.6 ? C[5] : lt > 0.38 ? C[4] : lt > 0.12 ? C[3] : C[2];
}

/**
 * Rasterise the heart at the projected body centre with the beat's squash/stretch, then paint a 1 px dark outline
 * around it. Whole design pixels only.
 */
function drawHeart(ctx, cx, cy, scaleX, scaleY) {
  const w = HEART_W * scaleX;
  const h = HEART_W * scaleY;
  const sdfAt = (x, y) => heartSdf(x, y, cx, cy, w, h);
  const mask = new Map();
  for (let dy = -12; dy <= 12; dy += 1) {
    for (let dx = -13; dx <= 13; dx += 1) {
      const color = pillowColor(sdfAt, cx, cy, cx + dx + 0.5, cy + dy + 0.5);
      if (color) mask.set(`${dx},${dy}`, color);
    }
  }
  // 1 px dark rim around the silhouette (8-neighbour, so the heart reads over its own glow)
  const outline = new Set();
  for (const key of mask.keys()) {
    const [dx, dy] = key.split(",").map(Number);
    for (let oy = -1; oy <= 1; oy += 1) {
      for (let ox = -1; ox <= 1; ox += 1) {
        const nk = `${dx + ox},${dy + oy}`;
        if (!mask.has(nk)) outline.add(nk);
      }
    }
  }
  for (const key of outline) {
    const [dx, dy] = key.split(",").map(Number);
    px(ctx, cx + dx, cy + dy, INK);
  }
  for (const [key, color] of mask) {
    const [dx, dy] = key.split(",").map(Number);
    px(ctx, cx + dx, cy + dy, color);
  }
}

function drawBody(ctx, project, site, phase) {
  const pose = poseAt(phase);
  const center = project({ x: site.x, y: site.y, z: pose.z });
  const cx = Math.round(center.x);
  const cy = Math.round(center.y);
  drawHeart(ctx, cx, cy, pose.scaleX, pose.scaleY);
  // a glint on the shoulder after each beat
  const g = ((((phase - LUB - 0.08) % 0.5) + 0.5) % 0.5);
  if (g < 0.12) {
    const arm = Math.max(0, Math.round(2.6 * Math.sin((g / 0.12) * Math.PI)));
    if (arm > 0) sparkle(ctx, cx - 3, cy - 4, arm, "#ffffff", C[6], 0.5);
  }
}

// ---- drawing: drifting tiny hearts + halo (world layer) ------------------------------------------

function drawMinis(ctx, project, site, phase, seed) {
  for (const mini of minisOf(seed)) {
    const st = miniAt(site, mini, phase);
    if (!st) continue;
    const p = projectWorld(project, st.world);
    const bodyColor = st.u < 0.5 ? C[5] : C[4];
    const hiColor = st.u < 0.3 ? "#ffffff" : C[6];
    const X = Math.round(p.x) - 2;
    const Y = Math.round(p.y) - 2;
    for (let row = 0; row < MINI_SPRITE.length; row += 1) {
      const line = MINI_SPRITE[row];
      for (let col = 0; col < line.length; col += 1) {
        const ch = line[col];
        if (ch === ".") continue;
        px(ctx, X + col, Y + row, ch === "a" ? bodyColor : hiColor, clamp(st.alpha));
      }
    }
    glowPx(ctx, p.x, p.y, 4, C[4], 0.24 * clamp(st.alpha));
  }
}

function drawLight(ctx, project, site, phase) {
  const pose = poseAt(phase);
  const center = project({ x: site.x, y: site.y, z: pose.z });
  const swell = Math.max(0, pose.pulse);
  glowPx(ctx, center.x, center.y, 22 + 6 * swell, C[4], 0.26 + 0.3 * swell);
  glowPx(ctx, center.x, center.y, 30, C[3], 0.08 + 0.06 * swell);
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const site = siteOf(resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  return [
    {
      id: "heart-shadow",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawShadow(ctx, project, site, phase);
      },
    },
    {
      id: "heart-floor",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawFloor(ctx, project, site, phase);
      },
    },
    {
      id: "heart-body",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawBody(ctx, project, site, phase);
      },
    },
    {
      id: "heart-minis",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawMinis(ctx, project, site, phase, seed);
      },
    },
    {
      id: "heart-light",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawLight(ctx, project, site, phase);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx heart-pickup, MIT) for the horizontal reference canvas. */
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
    duration: DUR,
    durationMs: DUR_MS,
    loop: true,
    siteOffset: SITE_OFFSET,
    hoverZ: HOVER_Z,
    bob: BOB,
    lub: LUB,
    dub: DUB,
    beatSpan: BEAT_SPAN,
    miniCount: MINI_COUNT,
    miniLife: MINI_LIFE,
    heartWidth: HEART_W,
  }),
  loopTime,
  siteOf,
  beatAt,
  pulseAt,
  poseAt,
  shadowAt,
  ringAt,
  minisOf,
  miniAt,
});