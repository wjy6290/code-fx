// Sample — pixelfx ice/blizzard-vortex, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ice/blizzard-vortex.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; its front/back particle split follows Sprite Fusion's open-source
// black hole, MIT, Hugo Duprez). Beats kept: a swirling snow tornado — wind bands spin up a leaning funnel, flakes
// and ice crystals orbit in front of and behind it, snow boils at its foot, a snow drift is swept round the floor
// and cold light fills its throat. The 2 s loop is unchanged.
//
// Oblique rebuild:
//   * the vortex stands on a *fixed world ground point* — `novaOrigin`, the caster's feet@0 — and the floor around
//     it is whitened by a ground wash; the effect never reads `facing`, so all eight directions draw the same frame;
//   * the funnel is a stack of world-space rings: each ring has a real height z, a radius that widens with height
//     and a swaying axis, and its cross-section keeps a visible (world) depth width, so the tornado is a real column
//     projected through the host `project`, never a screen sprite;
//   * streaks and orbiters are closed-form: born at fixed loop phases, their height/angle/radius are functions of
//     their age only, the far half of the funnel's circumference is dimmer and the near half brighter (the host's
//     depth sort keeps the whole column at the feet ground point);
//   * strict period: every motion is a whole number of cycles per loop, so `frameAt(t)` and `frameAt(t + 2)` are
//     bit-identical.

import {
  PAL,
  TAU,
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  loopClock,
  novaOrigin,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  worldItem,
  wrap01,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ice/blizzard-vortex.js";

export const id = "blizzard-vortex";
export const name = "暴雪旋风";
export const referenceEffectId = "pixelfx:ice/blizzard-vortex";
export const duration = 2;
export const loop = true;
export const defaultSeed = 17;
export const description =
  "施法者脚下的地面被雪白化，z 轴雪旋风柱拔地而起：漏斗随高度变宽、轴线摇摆，雪带/雪片前后分层盘旋上升，脚下雪沫翻腾、喉部冷光呼吸；2s 严格周期。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "脚下雪地白化" },
  { t: 0.55, label: "风带开始盘旋" },
  { t: 0.95, label: "雪片绕柱前后分层" },
  { t: 1.35, label: "喉部冷光最亮" },
  { t: 1.7, label: "口部扬雪" },
  { t: 1.95, label: "接缝前的同一相位" },
]);

// ---- geometry (mirrors upstream blizzard-vortex.js) ----------------------------------------------
const DUR = duration;
const H = 80 / 0.85; // upstream `height` = 80 design px above the floor, as world z
const TILT = 0.44; // world cross-section depth radius per unit of ring radius (upstream screen tilt 0.24)
const FLOOR_R = 34; // the swept snow patch under the vortex (world units)
const COUNT_STREAK = 58; // upstream cycle(t, D, 58, ...)
const COUNT_ORBITER = 76; // upstream cycle(t, D, 76, ...)
const COUNT_FOOT = 12; // upstream cycle(t, D, 12, ...)

const ICE = fitPalette(PAL.ice, 8);

/** The fixed vortex foot: the caster's feet when the cast began. */
export function centerOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** Quantised loop phase in [0, 1) — identical for t and t + duration. */
export const phaseOf = (t) => loopClock(t, DUR).phase;

/** The funnel radius at a world height h: narrow foot, wide mouth (upstream `radius`). */
export function funnelRadius(h) {
  return 4 + 28 * Math.pow(clamp(h / H), 1.35);
}
/** The swaying axis x-offset at height h for a loop phase (upstream `axis`; one sway per loop). */
export function axisAt(h, phase) {
  return (5 * Math.sin(TAU * phase + h * 0.05) + 1.5 * Math.sin(TAU * phase * 2 - h * 0.11)) * (h / H) - 2 * (h / H);
}

/** The swept snow on the floor: plane wash strength at a world offset (0 outside the patch). */
export function whiteoutAt(phase, wx, wy) {
  const r = Math.hypot(wx, wy) / FLOOR_R;
  if (r > 1) return 0;
  const a = Math.atan2(wy, wx);
  const sweep = 0.5 + 0.5 * Math.sin(a * 2 + phase * TAU * 2);
  const rim = Math.pow(Math.abs(Math.cos(a * 3 + phase * TAU)), 6);
  return clamp((0.34 + 0.26 * sweep + 0.2 * rim) * (1 - smooth(0.55, 1, r)) * (1.1 - r * 0.3));
}

/** The wind streaks of snow-laden air: born at fixed phases, spinning round the funnel and climbing it. */
export function streaksAtPhase(phase, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < COUNT_STREAK; i += 1) {
    const bornPhase = rand(S, i, 911);
    const life = randRange(S, i, 912, 0.5, 0.9);
    const age = wrap01(phase - bornPhase) * DUR;
    if (age >= life) continue;
    const h0 = randRange(S, i, 913, 2, H);
    const w = randRange(S, i, 914, 8, 12) * (1.45 - h0 / H);
    const th = randRange(S, i, 915, 0, TAU) + age * w;
    const k = age / life;
    const fade = Math.min(1, age / 0.08) * (k > 0.7 ? (1 - k) / 0.3 : 1);
    const L = randRange(S, i, 916, 0.7, 1.5);
    out.push({ i, age, life, h0, w, th, k, fade, L, front: Math.sin(th) >= 0 });
  }
  return out;
}
export const streaksAt = (t, seed = defaultSeed) => streaksAtPhase(phaseOf(t), seed);

/** The snow and ice crystals orbiting the column, rising on a spiral. */
export function orbitersAtPhase(phase, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < COUNT_ORBITER; i += 1) {
    const bornPhase = rand(S, i + 200, 911);
    const life = randRange(S, i + 200, 912, 0.9, 1.6);
    const age = wrap01(phase - bornPhase) * DUR;
    if (age >= life) continue;
    const h0 = randRange(S, i + 200, 913, 0, H * 0.6);
    const rise = randRange(S, i + 200, 914, 14, 30);
    const h = h0 + age * rise;
    if (h > H + 8) continue;
    const w = randRange(S, i + 200, 915, 7, 11) * (1.5 - h / H);
    const th = randRange(S, i + 200, 916, 0, TAU) + age * w;
    const outK = 1 + randRange(S, i + 200, 917, 0.05, 0.3) + Math.min(0.35, Math.max(0, h - H * 0.82) * 0.04);
    const k = age / life;
    const fade = Math.min(1, age / 0.1) * (k > 0.8 ? (1 - k) / 0.2 : 1);
    if (fade <= 0) continue;
    out.push({ i, age, life, h, th, radius: funnelRadius(Math.min(h, H)) * outK, fade, big: i % 5 === 0, front: Math.sin(th) >= 0 });
  }
  return out;
}
export const orbitersAt = (t, seed = defaultSeed) => orbitersAtPhase(phaseOf(t), seed);

/** The snow boiling at the foot: soft puffs spinning out round the base. */
export function footAtPhase(phase, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < COUNT_FOOT; i += 1) {
    const bornPhase = rand(S, i + 400, 911);
    const life = randRange(S, i + 400, 912, 0.8, 1.2);
    const age = wrap01(phase - bornPhase) * DUR;
    if (age >= life) continue;
    const th = randRange(S, i + 400, 913, 0, TAU) + age * randRange(S, i + 400, 914, 4, 6);
    const R = 9 + age * randRange(S, i + 400, 915, 8, 16);
    const k = age / life;
    out.push({ i, age, life, th, R, k, x: Math.cos(th) * R, y: Math.sin(th) * R * 0.2, z: 2 + age * randRange(S, i + 400, 916, 4, 10), front: Math.sin(th) >= 0 });
  }
  return out;
}
export const footAt = (t, seed = defaultSeed) => footAtPhase(phaseOf(t), seed);

/** The snow thrown off the funnel's mouth, spreading into a thin cloud. */
export function mouthAtPhase(phase, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < 10; i += 1) {
    const bornPhase = rand(S, i + 600, 911);
    const life = randRange(S, i + 600, 912, 0.9, 1.3);
    const age = wrap01(phase - bornPhase) * DUR;
    if (age >= life) continue;
    const th = randRange(S, i + 600, 913, 0, TAU);
    const k = age / life;
    const R = Math.min(funnelRadius(H) * (0.6 + age * 0.9), 36);
    out.push({ i, age, life, k, x: Math.cos(th) * R, y: Math.sin(th) * R * TILT, z: H + 2 + age * 4, radius: (3 + 6 * k) * 0.8 });
  }
  return out;
}
export const mouthAt = (t, seed = defaultSeed) => mouthAtPhase(phaseOf(t), seed);

// ---- drawing ------------------------------------------------------------------------------------

/** The swept snow on the floor: a dithered white-out with a drifted rim and a bright foot ring. */
function drawFloor(ctx, project, site, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  groundDisc(ctx, project, site, FLOOR_R, {
    step: 2,
    alphaAt: (u, wx, wy) => whiteoutAt(phase, wx, wy),
    colorAt: (u, wx, wy) => {
      const n = rand(S, Math.round(wx), Math.round(wy), 41);
      if (n > 0.82) return "#ffffff";
      return n > 0.4 ? ICE[6] : ICE[5];
    },
  });
  // the drift banked round the swept patch (a world-space rim of little white rows)
  for (let i = 0; i < 30; i += 1) {
    const a = (i / 30) * TAU;
    const rr = FLOOR_R * (0.86 + rand(S, i, 42) * 0.12);
    const wx = site.x + Math.cos(a) * rr;
    const wy = site.y + Math.sin(a) * rr;
    const hgt = 1 + Math.round(rand(S, i, 43) * 2);
    for (let j = 0; j <= hgt; j += 1) {
      const p = projectWorld(project, { x: wx, y: wy, z: j * 0.8 });
      px(ctx, p.x, p.y, j === hgt ? "#ffffff" : ICE[5], 0.85);
    }
  }
  // the cold light the snow gives off
  const c = projectWorld(project, { x: site.x, y: site.y, z: 0 });
  glowPx(ctx, c.x, c.y, 40, ICE[4], 0.16);
  // the bright foot ring the wind cuts round the base
  for (let i = 0; i < 26; i += 1) {
    const a = (i / 26) * TAU;
    const rr = 9 + Math.sin(a * 3 + phase * TAU * 2) * 1.6;
    const p = projectWorld(project, { x: site.x + Math.cos(a) * rr, y: site.y + Math.sin(a) * rr, z: 0.3 });
    px(ctx, p.x, p.y, i % 4 === 0 ? "#ffffff" : ICE[6], 0.8);
  }
}

/** The translucent snow-filled air of the funnel: one projected world sample per cross-section cell. */
function drawBody(ctx, project, site, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const rows = 22;
  for (let ri = 0; ri <= rows; ri += 1) {
    const h = (ri / rows) * H;
    const R = funnelRadius(h);
    const cx = axisAt(h, phase);
    const n = Math.max(10, Math.ceil(R * 0.9));
    for (let ai = 0; ai < n; ai += 1) {
      const a = (ai / n) * TAU;
      const u = Math.cos(a);
      const rim = Math.pow(Math.abs(u), 3);
      const swirl = 0.5 + 0.5 * Math.sin(Math.asin(clamp(u, -1, 1)) * 3 - TAU * phase * 2 + h * 0.2);
      const k = h / H;
      const alpha = (0.07 + 0.24 * rim + 0.12 * swirl) * clamp((1 - Math.abs(u)) / 0.18) * (k > 0.7 ? Math.max(0, (1 - k) / 0.3) : 1) * (h < 4 ? h / 4 : 1);
      if (alpha < 0.03) continue;
      if (rand(S, ri, ai, 51) > alpha * 3.6) continue; // dither the translucent volume
      const wx = site.x + cx + u * R;
      const wy = site.y + Math.sin(a) * R * TILT;
      const p = projectWorld(project, { x: wx, y: wy, z: h });
      px(ctx, p.x, p.y, rim > 0.5 ? ICE[6] : swirl > 0.6 ? ICE[5] : ICE[4], 0.75);
    }
  }
  // the bright rim of the funnel mouth and the throat's cold light
  for (let i = 0; i < 28; i += 1) {
    const a = (i / 28) * TAU;
    const R = funnelRadius(H) * 1.02;
    const p = projectWorld(project, { x: site.x + axisAt(H, phase) + Math.cos(a) * R, y: site.y + Math.sin(a) * R * TILT, z: H });
    px(ctx, p.x, p.y, i % 3 === 0 ? "#ffffff" : ICE[6], 0.9);
  }
  for (let i = 0; i < 8; i += 1) {
    const h = 6 + i * 4;
    const p = projectWorld(project, { x: site.x + axisAt(h, phase), y: site.y, z: h });
    glowPx(ctx, p.x, p.y, 6, i < 4 ? ICE[5] : ICE[4], 0.24);
  }
  const throat = projectWorld(project, { x: site.x + axisAt(H * 0.45, phase), y: site.y, z: H * 0.45 });
  glowPx(ctx, throat.x, throat.y, 40, ICE[4], 0.28);
  const low = projectWorld(project, { x: site.x + axisAt(H * 0.15, phase), y: site.y, z: H * 0.15 });
  glowPx(ctx, low.x, low.y, 18, ICE[5], 0.4 + 0.1 * Math.sin(TAU * phase * 4));
}

/** The wind streaks: bright heads with fading tails, spinning round and climbing the funnel. */
function drawStreaks(ctx, project, site, phase, seed, front) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const st of streaksAtPhase(phase, S)) {
    if (st.front !== front) continue;
    const m = Math.ceil(st.L / 0.07);
    for (let j = 0; j <= m; j += 1) {
      const a = st.th - j * 0.07;
      const s = Math.sin(a);
      if (s >= 0 !== front) continue;
      const h = Math.min(H + 4, st.h0 + st.age * 16 - j * 0.25);
      const R = funnelRadius(Math.min(h, H)) * (1 + Math.min(0.3, Math.max(0, h - H * 0.84) * 0.03));
      const wx = site.x + axisAt(Math.min(h, H), phase) + Math.cos(a) * R;
      const wy = site.y + s * R * TILT;
      const p = projectWorld(project, { x: wx, y: wy, z: Math.max(0.3, h) });
      const u = j / Math.max(1, m);
      const col = front ? (u < 0.15 ? "#ffffff" : u < 0.5 ? ICE[6] : ICE[5]) : u < 0.3 ? ICE[5] : u < 0.6 ? ICE[4] : ICE[3];
      px(ctx, p.x, p.y, col, st.fade * (u < 0.6 ? 1 : 1.5 - u * 1.2) * (front ? 1 : 0.85));
    }
  }
}

/** The orbiting snow/ice crystals: a streak back along the path + a bright head, dim behind the funnel. */
function drawOrbiters(ctx, project, site, phase, seed, front) {
  for (const o of orbitersAtPhase(phase, seed)) {
    if (o.front !== front) continue;
    const hh = Math.min(o.h, H);
    const cx = axisAt(hh, phase);
    const x = site.x + cx + Math.cos(o.th) * o.radius;
    const y = site.y + Math.sin(o.th) * o.radius * TILT;
    const th2 = o.th - 0.25;
    const x2 = site.x + cx + Math.cos(th2) * o.radius;
    const y2 = site.y + Math.sin(th2) * o.radius * TILT;
    const p = projectWorld(project, { x, y, z: Math.max(0.3, o.h) });
    const q = projectWorld(project, { x: x2, y: y2, z: Math.max(0.3, o.h) + 2 });
    if (front) {
      px(ctx, q.x, q.y, ICE[4], o.fade * 0.7);
      px(ctx, p.x, p.y, o.big ? "#ffffff" : ICE[6], o.fade);
      if (o.big) {
        px(ctx, p.x + 1, p.y, ICE[6], o.fade);
        px(ctx, p.x - 1, p.y, ICE[6], o.fade);
        px(ctx, p.x, p.y + 1, ICE[6], o.fade);
        px(ctx, p.x, p.y - 1, ICE[6], o.fade);
        glowPx(ctx, p.x, p.y, 5, ICE[5], 0.35 * o.fade);
      }
    } else {
      px(ctx, q.x, q.y, ICE[3], o.fade * 0.55);
      px(ctx, p.x, p.y, o.big ? ICE[5] : ICE[4], o.fade);
    }
  }
}

/** Snow boiling at the foot: soft puffs spinning out round the base. */
function drawFoot(ctx, project, site, phase, seed, front) {
  for (const f of footAtPhase(phase, seed)) {
    if (f.front !== front) continue;
    const p = projectWorld(project, { x: site.x + f.x, y: site.y + f.y, z: f.z });
    const rad = 2 + 4 * f.k;
    const a = 0.5 * Math.pow(1 - f.k, 1.2) * Math.min(1, f.age / 0.1);
    disc(ctx, p.x, p.y, rad, front ? ICE[6] : ICE[5], a);
    disc(ctx, p.x - rad * 0.25, p.y - rad * 0.3, rad * 0.5, "#ffffff", a * 0.5 * (1 - f.k));
  }
}

/** The snow thrown off the mouth, spreading into a thin cloud. */
function drawMouth(ctx, project, site, phase, seed) {
  for (const m of mouthAtPhase(phase, seed)) {
    const wx = site.x + axisAt(H, phase) + m.x;
    const wy = site.y + m.y;
    const p = projectWorld(project, { x: wx, y: wy, z: m.z });
    const a = 0.24 * (1 - m.k) * Math.min(1, m.age / 0.15);
    disc(ctx, p.x, p.y, m.radius, ICE[6], a);
    glowPx(ctx, p.x, p.y, m.radius * 1.5, ICE[4], 0.08 * (1 - m.k));
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + 2))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const phase = phaseOf(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = centerOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const items = [
    groundItem("blizzard-floor", groundPoint, (ctx, project) => drawFloor(ctx, project, site, phase, seed)),
    // the back half of the column (behind the caster's feet ground point)
    worldItem("blizzard-column-back", { x: site.x, y: site.y - FLOOR_R * 0.6 }, (ctx, project) => {
      drawFoot(ctx, project, site, phase, seed, false);
      drawStreaks(ctx, project, site, phase, seed, false);
      drawOrbiters(ctx, project, site, phase, seed, false);
      drawBody(ctx, project, site, phase, seed);
    }),
    // the near half of the column (drawn in front)
    worldItem("blizzard-column-front", { x: site.x, y: site.y + FLOOR_R * 0.6 }, (ctx, project) => {
      drawStreaks(ctx, project, site, phase, seed, true);
      drawOrbiters(ctx, project, site, phase, seed, true);
      drawFoot(ctx, project, site, phase, seed, true);
      drawMouth(ctx, project, site, phase, seed);
    }),
  ];
  return items;
}

/** Side-view original player (vendored pixelfx ice/blizzard-vortex, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg,
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, height: H, tilt: TILT, floorRadius: FLOOR_R, streakCount: COUNT_STREAK, orbiterCount: COUNT_ORBITER, footCount: COUNT_FOOT }),
  phaseOf,
  centerOf,
  funnelRadius,
  axisAt,
  whiteoutAt,
  streaksAt,
  streaksAtPhase,
  orbitersAt,
  orbitersAtPhase,
  footAt,
  footAtPhase,
  mouthAt,
  mouthAtPhase,
});