// Sample — pixelfx nature/vine-whip, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/vine-whip.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a thorny vine bursts out of the floor (0-0.14 s), rears
// back with its tip coiled over, then the lash runs up its length from LASH = 0.36 s; the tip whips through last and
// cracks at the upstream CRACK ≈ 0.5556 s (`LASH + LAG*N + (pi - atan(OMEGA*TAU_S))/OMEGA`), spraying sap and
// tearing off leaves, before the vine relaxes and slides back into the ground (sunk at ~1.1 s); the effect is a
// one-shot of 1.4 s.
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * the target is staged GAP = 30 world units ahead of the caster along the selected ground facing and shoved
//     KNOCKBACK = 10 units along that same facing after the crack;
//   * the vine is a real world-space chain rooted in the ground at the caster's captured feet (t = 0): each segment's
//     angle blends standing -> reared back -> lashed out with the upstream per-segment lag, and the chain's segment
//     length is derived from the captured root->hit distance, so exactly at the crack beat every segment points at
//     the captured `resolveAnchor("target","hit",CRACK)` and the very tip *is* that hit point for every facing
//     (asserted to 1e-9 by the suite). A lateral bow that vanishes at both ends keeps the chain organic without
//     breaking that exactness;
//   * the lash smear is rebuilt from fixed-offset history poses (white leading edge, cooling green streaks), the
//     crack pop / air ring / lash mark sit on the captured tip, sap droplets and torn leaves are closed-form
//     ballistic bodies that land and leave spots/leaves in the soil, and the vine then droops, sinks back into its
//     hole and leaves the torn soil + sap spots on the ground until the end;
//   * all capture times are fixed, so a host can jump to any frame (including after the vine is gone) and see the
//     same crack tip, smear, sap arcs and floor residue.
//
// Determinism: pure function of (t, seed, facing, resolveAnchor); no module state, hash random only.

import {
  TAU,
  clamp,
  ease,
  fitPalette,
  lerp,
  normalizeFacing,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  smooth,
} from "../lib/math.mjs";
import {
  disc,
  ellipseFill,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  orientedSprite,
  projectWorld,
  px,
  sparkle,
  style,
  worldLine,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/nature/vine-whip.js";

export const id = "vine-whip";
export const name = "藤蔓鞭击";
export const referenceEffectId = "pixelfx:nature/vine-whip";
export const duration = 1.4; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 3; // upstream options.seed
export const description =
  "藤蔓从施法者脚下地面爆出（一圈土崩环绕）→ 后仰蓄力 → 0.36s 起鞭、0.556s 鞭梢精确抽到目标受击点：白色前缘 + 冷却色痕 + 汁液/落叶飞散 → 回收缩回土中留地裂与汁斑；目标编到面前 30 世界单位并沿朝向击退 10。";

export const keyframes = Object.freeze([
  { t: 0.04, label: "破土爆出" },
  { t: 0.2, label: "后仰蓄力" },
  { t: 0.36, label: "起鞭（波沿藤身传播）" },
  { t: 0.5556, label: "鞭梢抽中受击点" },
  { t: 0.72, label: "冷却色痕 / 汁液飞散" },
  { t: 1.02, label: "回收下垂" },
  { t: 1.18, label: "缩回土中" },
]);

// ---- upstream-derived timeline (s) --------------------------------------------------------------
const UP = Object.freeze({ n: 24, lag: 0.0052, tauS: 0.055, omega: TAU / 0.21 });
const LASH = 0.36; // upstream LASH: the lash starts running up the vine
/** Upstream CRACK beat: the tip whips through last. ≈ 0.555558 s. */
const CRACK = LASH + UP.lag * UP.n + (Math.PI - Math.atan(UP.omega * UP.tauS)) / UP.omega;
const GROW_END = 0.16; // the vine is fully out of the ground by this time (upstream grow 0..0.14)
const SWEEP = 0.07; // one segment's lash sweep (the per-segment lag spreads them up to CRACK)
const SEGMENTS = 18; // chain resolution for the oblique rebuild
const SEG_LAG = (CRACK - LASH - SWEEP) / (SEGMENTS - 1); // last segment finishes exactly at CRACK
const SINK_START = 0.98;
const SINK_END = 1.2;
const DURATION = 1.4;
const ROOT_OFFSET = 12; // the vine erupts from the floor this far in front of the caster's captured feet

// ---- facing-relative staging (world units) ------------------------------------------------------
const CASTER_BASE = Object.freeze({ x: -70, y: 34 });
const GAP = 30;
const KNOCKBACK = 10;
const EAST = Object.freeze({ x: 1, y: 0 });

/** Read the ground facing from the host context `{ facing }` (also tolerates a bare unit vector). */
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalizeFacing(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalizeFacing(context);
  }
  return EAST;
}

/** Target foot position: staged GAP ahead of the caster's start, then shoved KNOCKBACK along `facing`. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = facingFrom(context);
  const shoved = KNOCKBACK * smooth(CRACK, CRACK + 0.24, time);
  const reach = GAP + shoved;
  return { x: CASTER_BASE.x + f.x * reach, y: CASTER_BASE.y + f.y * reach, z: 0 };
}

export const scene = Object.freeze({ target: Object.freeze({ moveAt: targetMoveAt }) });

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalizeFacing(facing ?? EAST);
  const right = rightOf(f);
  if (actor === "target") {
    const base = targetMoveAt(time, { facing: f });
    // the target faces the caster: its chest sits toward the caster by 1.2 world units
    if (hook === "feet") return { ...base };
    if (hook === "hand") {
      return { x: base.x - f.x * 5.6 + right.x * 2.4, y: base.y - f.y * 5.6 + right.y * 2.4, z: 16.2 };
    }
    return { x: base.x - f.x * 1.2, y: base.y - f.y * 1.2, z: 13.2 };
  }
  const base = { x: CASTER_BASE.x, y: CASTER_BASE.y, z: 0 };
  if (hook === "feet") return { ...base };
  if (hook === "hand") return { x: base.x + f.x * 5.6 + right.x * 2.4, y: base.y + f.y * 5.6 + right.y * 2.4, z: 16.9 };
  return { x: base.x + f.x * 1.2, y: base.y + f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

// ---- palettes (upstream options.palette / thorn / soil) ------------------------------------------
const GREEN = fitPalette(["#0c1a10", "#173a1a", "#24582a", "#357a34", "#52a03e", "#86c84e", "#c4ec7a", "#f4ffd0"], 8);
const THORN = fitPalette(["#2a1410", "#5e2a1a", "#a04c2e", "#e89a6a"], 4);
const SOIL = fitPalette(["#120c0c", "#251917", "#3b2a24", "#553d31", "#715440", "#8f6e52", "#b8966e", "#e6d0a8"], 8);
const SAP = Object.freeze(["#2f5a1c", "#5e9a2c", "#a6d84a", "#e8ffb0"]);
const WHITE = "#ffffff";
const INK = "#0b0a10";

// ---- fixed-time capture -------------------------------------------------------------------------
/** Everything the whip commits to, queried once: the caster's feet @ t=0 and the chest/feet @ CRACK. */
export function capture(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing);
  const feet = queryAnchor(resolveAnchor, "caster", "feet", 0, f);
  return Object.freeze({
    feet: Object.freeze(feet),
    // the vine erupts just in front of the caster (facing-relative, derived from the captured feet)
    root: Object.freeze({ x: feet.x + f.x * ROOT_OFFSET, y: feet.y + f.y * ROOT_OFFSET, z: 0 }),
    hit: Object.freeze(queryAnchor(resolveAnchor, "target", "hit", CRACK, f)),
    targetFeet: Object.freeze(queryAnchor(resolveAnchor, "target", "feet", CRACK, f)),
  });
}

/** The vertical-plane geometry of the lash: root -> captured hit (azimuth, length, crack angle). */
export function geometryOf(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing);
  const cap = capture(resolveAnchor, f);
  const dx = cap.hit.x - cap.root.x;
  const dy = cap.hit.y - cap.root.y;
  const horiz = Math.hypot(dx, dy);
  const azim = horiz > 1e-6 ? { x: dx / horiz, y: dy / horiz } : { ...f };
  const height = cap.hit.z - cap.root.z;
  const length = Math.max(1, Math.hypot(horiz, height));
  const hitAngle = Math.atan2(height, horiz);
  return Object.freeze({
    facing: f,
    cap,
    root: { x: cap.root.x, y: cap.root.y, z: 0 },
    hit: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
    targetFeet: cap.targetFeet,
    azim,
    right: { x: -azim.y, y: azim.x },
    horiz,
    height,
    length,
    hitAngle,
    segLen: length / SEGMENTS,
  });
}

/** Effect clock: the vine freezes through the upstream hit-stop window (crack + 0.16 s) then resumes. */
export function motionTime(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time <= CRACK) return time;
  if (time <= CRACK + 0.16) return CRACK;
  return time - 0.16;
}

/** Per-segment lash progress (0 = reared, 1 = fully lashed out); the last segment locks at CRACK. */
export function lashProgressAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const out = [];
  for (let i = 0; i < SEGMENTS; i += 1) {
    const p = clamp((time - (LASH + SEG_LAG * i)) / SWEEP, 0, 1);
    out.push(p <= 0 ? 0 : ease.outBack(p));
  }
  return out;
}

/**
 * The vine's world-space chain at time t: root first, tip last. `scale` is the current length scale (grow/sink),
 * so at CRACK the chain is fully extended and its tip is exactly the captured hit point.
 */
export function poseAt(t, geo) {
  const time = motionTime(t);
  const grow = ease.outCubic(clamp(time / GROW_END));
  const rear = smooth(0.05, LASH, time);
  const relax = smooth(CRACK + 0.02, CRACK + 0.24, time);
  const sink = smooth(SINK_START, SINK_END, clamp(Number.isFinite(t) ? t : 0, 0, DURATION));
  const scale = grow * (1 - sink);
  const lash = lashProgressAt(time);
  const sway = 1.15 * (1 - rear * 0.35) * (1 - relax * 0.6);
  const points = [{ ...geo.root, s: 0, angle: Math.PI / 2 }];
  let along = 0;
  let up = 0;
  for (let i = 0; i < SEGMENTS; i += 1) {
    const s = i / SEGMENTS;
    const stand = Math.PI / 2 - 0.2 * s + 0.1 * Math.sin(s * 3 + time * 6) * s;
    const back = Math.PI / 2 + 0.18 + 1.0 * Math.pow(s, 1.25);
    const relaxAngle = geo.hitAngle * 0.3 - 0.5 - 0.2 * s;
    let angle = lerp(stand, back, rear);
    angle = lerp(angle, geo.hitAngle, lash[i]);
    angle = lerp(angle, relaxAngle, relax * 0.7);
    along += Math.cos(angle) * geo.segLen * scale;
    up += Math.sin(angle) * geo.segLen * scale;
    const sNext = (i + 1) / SEGMENTS;
    const lateral = Math.sin(Math.PI * sNext) * sway;
    points.push({
      x: geo.root.x + geo.azim.x * along + geo.right.x * lateral,
      y: geo.root.y + geo.azim.y * along + geo.right.y * lateral,
      z: Math.max(0, geo.root.z + up),
      s: sNext,
      angle,
    });
  }
  const tip = points[points.length - 1];
  return { points, tip, root: points[0], scale, grow, rear, relax, sink };
}

/** Lifecycle stage id at time t (used by the acceptance suite). */
export function phaseAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  if (time < 0) return "idle";
  if (time < GROW_END) return "burst";
  if (time < LASH) return "rear";
  if (time < CRACK) return "lash";
  if (time < CRACK + 0.16) return "crack";
  if (time < SINK_START) return "recover";
  if (time < SINK_END) return "sink";
  if (time < DURATION) return "residue";
  return "done";
}

/** Tip error against the captured hit point (0 exactly at the crack). */
export function tipErrorAt(t, geo) {
  const { tip } = poseAt(t, geo);
  return Math.hypot(tip.x - geo.hit.x, tip.y - geo.hit.y, tip.z - geo.hit.z);
}

/** Test/telemetry state: captures, the chain and the stage at t. */
export function stateAt({ resolveAnchor, t, facing = EAST } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const geo = geometryOf(resolveAnchor, facing);
  const pose = poseAt(time, geo);
  return {
    t: time,
    phase: phaseAt(time),
    capture: geo.cap,
    geometry: {
      root: { ...geo.root },
      hit: { ...geo.hit },
      targetFeet: { ...geo.targetFeet },
      length: geo.length,
      hitAngle: geo.hitAngle,
      segments: SEGMENTS,
    },
    tip: { x: pose.tip.x, y: pose.tip.y, z: pose.tip.z },
    tipError: tipErrorAt(time, geo),
    scale: pose.scale,
  };
}

// ---- closed-form debris -------------------------------------------------------------------------
/** A world-space ballistic body (sap droplet / soil chip): z >= 0, rests on the floor from its land time on. */
export function ballistic({ spawnT, x0, y0, z0 = 0, vx = 0, vy = 0, vz = 0, g = 320 }) {
  const tg = (vz + Math.sqrt(vz * vz + 2 * g * z0)) / g;
  const landT = spawnT + tg;
  return {
    spawnT,
    x0,
    y0,
    z0,
    vx,
    vy,
    vz,
    g,
    tg,
    landT,
    rest: { x: x0 + vx * tg, y: y0 + vy * tg },
    zAt(t) {
      const age = t - spawnT;
      if (age <= 0) return z0;
      if (age >= tg) return 0;
      return Math.max(0, z0 + vz * age - 0.5 * g * age * age);
    },
    groundAt(t) {
      const age = t - spawnT;
      if (age <= 0) return { x: x0, y: y0 };
      if (age >= tg) return { x: x0 + vx * tg, y: y0 + vy * tg };
      return { x: x0 + vx * age, y: y0 + vy * age };
    },
  };
}

/** 18 sap droplets sprayed off the whipping tip at the crack. */
export function sapOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const geo = geometryOf(resolveAnchor, facing);
  const baseAngle = Math.atan2(geo.azim.y, geo.azim.x);
  return Array.from({ length: 18 }, (_, i) => {
    const a = baseAngle + randRange(S, i, 401, -1.5, 1.5);
    const speed = randRange(S, i, 402, 16, 62);
    return {
      i,
      size: rand(S, i, 403) > 0.55 ? 2 : 1,
      ...ballistic({
        spawnT: CRACK,
        x0: geo.hit.x + randRange(S, i, 404, -2, 2),
        y0: geo.hit.y + randRange(S, i, 405, -2, 2),
        z0: geo.hit.z * randRange(S, i, 406, 0.55, 1),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        vz: randRange(S, i, 407, 24, 96),
        g: 340,
      }),
    };
  });
}

/** 5 torn leaves that flutter away from the crack and settle on the floor. */
export function leavesOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const geo = geometryOf(resolveAnchor, facing);
  const baseAngle = Math.atan2(geo.azim.y, geo.azim.x);
  return Array.from({ length: 5 }, (_, i) => {
    const a = baseAngle + randRange(S, i, 421, -1.1, 1.1);
    const speed = randRange(S, i, 422, 14, 40);
    return {
      i,
      angle: randRange(S, i, 423, 0, TAU),
      spinV: randRange(S, i, 424, -10, 10),
      flutter: rand(S, i, 425) * TAU,
      flutterV: randRange(S, i, 426, 6, 12),
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      vz: randRange(S, i, 427, 30, 70),
      drag: randRange(S, i, 428, 1.4, 2.4),
      x0: geo.hit.x,
      y0: geo.hit.y,
      z0: geo.hit.z * 0.9,
    };
  });
}

/** 10 soil chips thrown up by the burst of the vine out of the ground. */
export function chipsOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const geo = geometryOf(resolveAnchor, facing);
  return Array.from({ length: 10 }, (_, i) => {
    const a = rand(S, i, 441) * TAU;
    const speed = randRange(S, i, 442, 10, 38);
    return {
      i,
      color: SOIL[rand(S, i, 443) > 0.5 ? 5 : 4],
      ...ballistic({
        spawnT: 0,
        x0: geo.root.x + Math.cos(a) * randRange(S, i, 444, 0.4, 2.4),
        y0: geo.root.y + Math.sin(a) * randRange(S, i, 445, 0.4, 2.4),
        z0: randRange(S, i, 446, 0.4, 1.8),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        vz: randRange(S, i, 447, 44, 112),
        g: 360,
      }),
    };
  });
}

// ---- drawing helpers -----------------------------------------------------------------------------
const tailFade = (t) => clamp((DURATION - t) / 0.12);

/** The soft dirt hole the vine tears: dark throat, scuffed rim, radial cracks, torn turf. */
function drawRootHole(ctx, project, t, geo, seed) {
  const grow = ease.outCubic(clamp(t / 0.14));
  const fade = clamp((DURATION - t) / 0.3);
  const root = geo.root;
  groundDisc(ctx, project, root, 3.4 + 3.2 * grow, {
    step: 1,
    alphaAt: (u) => 0.52 * (1 - u * 0.65) * fade,
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx * 3), Math.round(wy * 3), 461) > 0.6 ? SOIL[1] : INK),
  });
  groundRing(ctx, project, root, { radius: 3.2 + 2.6 * grow, color: SOIL[5], alpha: 0.42 * fade });
  groundRing(ctx, project, root, { radius: 4.6 + 3.2 * grow, color: SOIL[3], alpha: 0.3 * fade });
  const cracks = 7;
  for (let c = 0; c < cracks; c += 1) {
    const base = rand(seed, c, 462) * TAU;
    const len = (3.5 + rand(seed, c, 463) * 5) * grow;
    let prev = { x: root.x, y: root.y, z: 0 };
    for (let s = 1; s <= 4; s += 1) {
      const k = s / 4;
      const a = base + rand(seed, c * 9 + s, 464) * 0.6 - 0.3;
      const wp = { x: root.x + Math.cos(a) * len * k, y: root.y + Math.sin(a) * len * k, z: 0 };
      worldLine(ctx, project, prev, wp, SOIL[3], 0.55 * fade);
      prev = wp;
    }
  }
}

/** The burst ring of soil thrown out when the vine breaks the floor, with dust rolling around it. */
function drawBurst(ctx, project, t, geo, seed) {
  const k = clamp(t / 0.34);
  if (k >= 1) return;
  const fade = 1 - k;
  const root = geo.root;
  const r = 3 + 13 * ease.outCubic(k);
  groundRing(ctx, project, root, { radius: r, color: SOIL[5], alpha: 0.7 * fade, thickness: 2 });
  groundRing(ctx, project, root, { radius: r * 0.8, color: SOIL[6], alpha: 0.45 * fade });
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * TAU + rand(seed, i, 471) * 0.3;
    const d = 2 + r * randRange(seed, i, 472, 0.75, 1.05);
    const wp = { x: root.x + Math.cos(a) * d, y: root.y + Math.sin(a) * d, z: 0.3 + rand(seed, i, 473) * 1.5 };
    drawDustPuff(ctx, project, wp, randRange(seed, i, 474, 1.6, 3.4) * (0.6 + k), 0.34 * fade, SOIL[4], SOIL[6]);
  }
}

/** Dithered dust puff (screen-facing) at a projected world point. */
function drawDustPuff(ctx, project, wp, r, alpha, color = SOIL[4], lit = SOIL[6]) {
  if (alpha <= 0.02 || r <= 0.5) return;
  const p = projectWorld(project, wp);
  ellipseFill(ctx, p.x, p.y, r, r * 0.8, color, Math.min(1, alpha));
  if (alpha > 0.2) ellipseFill(ctx, p.x - r * 0.24, p.y - r * 0.3, r * 0.6, r * 0.44, lit, Math.min(1, alpha * 0.6));
}

/** A small leaf drawn screen-facing at a projected world point (rotated about its midrib). */
function drawLeafScreen(ctx, p, angle, flip, length, alpha) {
  if (alpha <= 0.02) return;
  const w = Math.max(0.5, Math.abs(Math.cos(flip)) * 1.15);
  const pixels = [
    [0, 0, GREEN[3], 1],
    [length * 0.35, -w, GREEN[5], 1],
    [length * 0.35, w, GREEN[2], 1],
    [length * 0.7, -w * 0.6, GREEN[6], 1],
    [length * 0.7, w * 0.6, GREEN[3], 1],
    [length, 0, GREEN[4], 1],
    [length * 0.35, 0, GREEN[1], 1],
  ];
  orientedSprite(ctx, p.x, p.y, angle, pixels, alpha);
}

/** The vine body: a world-space chain drawn as a tapering pixel stroke with a lit upper edge and bark notches. */
function drawVineBody(ctx, project, geo, pose, t, seed) {
  const points = pose.points;
  const n = points.length - 1;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const qa = projectWorld(project, a);
    const qb = projectWorld(project, b);
    const u = (i - 0.5) / n;
    const width = 1.0 + 2.2 * Math.pow(1 - u, 0.7);
    const dx = qb.x - qa.x;
    const dy = qb.y - qa.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const steps = Math.max(1, Math.ceil(len));
    const hw = Math.round(width);
    for (let k = 0; k <= steps; k += 1) {
      const cx = qa.x + (dx * k) / steps;
      const cy = qa.y + (dy * k) / steps;
      for (let o = -hw; o <= hw; o += 1) {
        const rel = o / (hw + 0.001);
        let c = rel > 0.52 ? GREEN[5] : rel > 0.05 ? GREEN[4] : rel > -0.5 ? GREEN[3] : GREEN[1];
        const arc = (u * n + k / steps) * geo.segLen;
        if (width > 1.6 && Math.abs((arc % 5) - 2.5) < 0.5 && rel > -0.6 && rel < 0.6) c = GREEN[2];
        px(ctx, cx + nx * o, cy + ny * o, c, 1);
      }
    }
  }
  // thorns on alternating sides, hooked back toward the root
  for (let i = 2; i < n - 1; i += 3) {
    const a = points[i];
    const b = points[i + 1];
    if (a.z < 1.5) continue;
    const qa = projectWorld(project, a);
    const qb = projectWorld(project, b);
    const dx = qb.x - qa.x;
    const dy = qb.y - qa.y;
    const L = Math.hypot(dx, dy) || 1;
    const side = (i / 3) % 2 ? 1 : -1;
    const nx = (-dy / L) * side;
    const ny = (dx / L) * side;
    const w = 1.2 + 1.8 * Math.pow(1 - i / n, 0.8);
    const lenT = 2 + 2.4 * Math.pow(1 - i / n, 0.9);
    const tx0 = qa.x + nx * w;
    const ty0 = qa.y + ny * w;
    const tx = tx0 + nx * lenT - (dx / L) * lenT * 0.7;
    const ty = ty0 + ny * lenT - (dy / L) * lenT * 0.7;
    linePx(ctx, tx0, ty0, tx, ty, THORN[1]);
    px(ctx, tx, ty, THORN[2], 0.95);
    px(ctx, tx0, ty0, THORN[3], 0.8);
  }
  // leaves on short stalks, swaying with the effect clock
  for (const i of [6, 10, 14]) {
    const a = points[i];
    if (a.z < 2) continue;
    const q = projectWorld(project, a);
    const angle = Math.atan2(a.y - points[0].y, a.x - points[0].x) + Math.sin(t * 9 + i) * 0.25;
    drawLeafScreen(ctx, q, angle, Math.sin(t * 5 + i) * 1.4, 4.2, 0.95);
  }
  // hot lash glow running up the vine just before the crack, and a lit tip
  const lashHeat = smooth(LASH, CRACK, t) * (1 - smooth(CRACK, CRACK + 0.3, t));
  if (lashHeat > 0.02) {
    for (let i = Math.floor(n * 0.55); i <= n; i += 2) {
      const q = projectWorld(project, points[i]);
      glowPx(ctx, q.x, q.y, 10, GREEN[5], 0.16 * lashHeat);
    }
    const tipPx = projectWorld(project, points[n]);
    glowPx(ctx, tipPx.x, tipPx.y, 9, GREEN[6], 0.3 * lashHeat);
  }
}

/** The lash smear: streaks swept by the outer vine over the last fixed-offset poses (white edge, cooling ramp). */
function drawLashSmear(ctx, project, geo, t, seed) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const age = time - CRACK;
  const fade = age >= 0 ? 1 - smooth(0, 0.13, age) : 1;
  if (fade <= 0.02) return;
  const mot = motionTime(time);
  const hist = [];
  for (let k = 0; k < 10; k += 1) hist.push(poseAt(mot - k * 0.0045, geo));
  const n = SEGMENTS;
  for (let k = 0; k < 9; k += 1) {
    const kFade = (1 - k / 9) * fade;
    for (let i = n - 8; i <= n; i += 1) {
      const q0 = projectWorld(project, hist[k].points[i]);
      const q1 = projectWorld(project, hist[k + 1].points[i]);
      const q = (n - i) / 8;
      const hot = q < 0.25 && k < 3;
      const color = hot ? WHITE : q < 0.4 && k < 5 ? GREEN[7] : k < 6 ? GREEN[6] : GREEN[5];
      linePx(ctx, q0.x, q0.y, q1.x, q1.y, color, kFade);
    }
  }
  // the leading edge itself: the newest pose's outer third, drawn white over the body
  const latest = hist[0];
  const lead = 0.9 * fade;
  for (let i = Math.floor(n * 0.55); i < n; i += 1) {
    const qa = projectWorld(project, latest.points[i]);
    const qb = projectWorld(project, latest.points[i + 1]);
    linePx(ctx, qa.x, qa.y, qb.x, qb.y, i > n - 5 ? WHITE : GREEN[7], lead);
    if (i % 2 === 0 || i > n - 3) {
      linePx(ctx, qa.x, qa.y + 1, qb.x, qb.y + 1, i > n - 3 ? WHITE : GREEN[6], lead * 0.8);
    }
  }
  const tipPx = projectWorld(project, latest.points[n]);
  glowPx(ctx, tipPx.x, tipPx.y, 14, GREEN[6], 0.32 * fade);
  sparkle(ctx, tipPx.x, tipPx.y, 2, WHITE, GREEN[7], 0.6 * fade);
}

/** White pop of the crack: radial spokes, ring of air, sparkle, and the cooling lash mark left on the target. */
function drawCrackPop(ctx, project, t, geo, seed) {
  const age = t - CRACK;
  if (age < 0) return;
  const p = projectWorld(project, geo.hit);
  if (age < 0.12) {
    const k = 1 - age / 0.12;
    for (let j = 0; j < 7; j += 1) {
      const a = (j / 7) * TAU + 0.3;
      const r0 = 4 + 10 * (1 - k);
      const r1 = r0 + 5 * k;
      linePx(ctx, p.x + Math.cos(a) * r0, p.y + Math.sin(a) * r0, p.x + Math.cos(a) * r1, p.y + Math.sin(a) * r1, k > 0.5 ? WHITE : GREEN[6]);
    }
    glowPx(ctx, p.x, p.y, 12 + 16 * k, GREEN[6], 0.5 * k);
    disc(ctx, p.x, p.y, 2 + 3 * k, WHITE, 0.8 * k);
    sparkle(ctx, p.x, p.y, 3 + Math.round(4 * k), GREEN[7], WHITE, k);
  }
  // ring of air expanding out of the tip
  if (age >= 0.015 && age < 0.18) {
    const q = (age - 0.015) / 0.165;
    const r = 4 + 15 * ease.outCubic(q);
    ellipseRing(ctx, p.x, p.y, r, r * 0.8, q < 0.2 ? WHITE : q < 0.5 ? GREEN[6] : GREEN[4], (1 - q) * 0.9);
  }
  // the cooling lash mark: a hot slash through the hit point that cools to green then fades
  if (age < 0.5) {
    const heat = 1 - smooth(0.02, 0.34, age);
    const a = Math.atan2(geo.azim.y, geo.azim.x) + 0.5;
    const len = 13;
    const x0 = p.x - Math.cos(a) * len;
    const y0 = p.y - Math.sin(a) * len * 0.8;
    const x1 = p.x + Math.cos(a) * len;
    const y1 = p.y + Math.sin(a) * len * 0.8;
    linePx(ctx, x0, y0, x1, y1, heat > 0.55 ? WHITE : heat > 0.2 ? GREEN[6] : GREEN[4], 0.9 * (1 - smooth(0.34, 0.5, age)) + 0.1);
    if (heat > 0.2) {
      glowPx(ctx, p.x, p.y, 12, GREEN[5], 0.3 * heat);
      for (let i = 0; i < 4; i += 1) {
        const t2 = rand(seed, i, 481);
        const qx = x0 + (x1 - x0) * t2;
        const qy = y0 + (y1 - y0) * t2;
        px(ctx, qx, qy, GREEN[7], 0.7 * heat);
      }
    }
  }
}

/** Sap droplets in flight (bright bead + short tail along the velocity). */
function drawSap(ctx, project, t, specs) {
  for (const spec of specs) {
    if (t < spec.spawnT) continue;
    const z = spec.zAt(t);
    if (z <= 0.1) continue;
    const age = t - spec.spawnT;
    const pos = spec.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    const vz = spec.vz - spec.g * age;
    const tail = projectWorld(project, { x: pos.x - spec.vx * 0.014, y: pos.y - spec.vy * 0.014, z: Math.max(0, z - vz * 0.014) });
    linePx(ctx, tail.x, tail.y, p.x, p.y, SAP[1], 0.75);
    px(ctx, p.x, p.y, SAP[2], 0.95);
    if (spec.size > 1) px(ctx, p.x + 1, p.y, SAP[1], 0.8);
    if (age < 0.25) glowPx(ctx, p.x, p.y, 3, SAP[2], 0.22);
  }
}

/** Sap spots left where droplets land (persist to the end of the effect). */
function drawSapSpots(ctx, project, t, specs) {
  const fade = clamp((DURATION - t) / 0.35);
  for (const spec of specs) {
    if (t < spec.landT) continue;
    const age = t - spec.landT;
    const p = projectWorld(project, { x: spec.rest.x, y: spec.rest.y, z: 0 });
    const grow = Math.min(1, age / 0.08);
    const w = 0.7 + grow * spec.size;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        if (dx * dx * 0.5 + dy * dy > w * w) continue;
        style(ctx, dy === 0 ? SAP[3] : SAP[1], (dy === 0 ? 0.85 : 0.6) * fade);
        ctx.fillRect(Math.round(p.x) + dx, Math.round(p.y) + dy, 1, 1);
      }
    }
  }
}

/** Torn leaves tumbling through the air (flutter + drag, closed form). */
function drawLeaves(ctx, project, t, leaves) {
  for (const leaf of leaves) {
    const age = t - CRACK;
    if (age < 0 || age > 0.8) continue;
    const damp = (1 - Math.exp(-leaf.drag * age)) / leaf.drag;
    const x = leaf.x0 + leaf.vx * damp + Math.sin(age * leaf.flutterV + leaf.flutter) * 1.6 * Math.min(1, age * 6);
    const y = leaf.y0 + leaf.vy * damp;
    const z = Math.max(0, leaf.z0 + leaf.vz * damp - 0.5 * 150 * age * age);
    const p = projectWorld(project, { x, y, z });
    const alpha = 1 - smooth(0.55, 0.8, age);
    const angle = leaf.angle + leaf.spinV * age;
    drawLeafScreen(ctx, p, angle, leaf.flutter + age * leaf.flutterV, 3.4, alpha);
    if (z > 0.5) {
      const ground = projectWorld(project, { x, y, z: 0 });
      ellipseFill(ctx, ground.x, ground.y, 1.4, 0.7, INK, 0.2 * alpha);
    }
  }
}

/** Soil chips thrown up by the burst, tumbling and settling. */
function drawChips(ctx, project, t, chips) {
  for (const chip of chips) {
    if (t < chip.spawnT) continue;
    const z = chip.zAt(t);
    const pos = chip.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    if (z > 0.4) {
      style(ctx, chip.color, 0.95);
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
      style(ctx, SOIL[6], 0.6);
      ctx.fillRect(Math.round(p.x) + 1, Math.round(p.y) + 1, 1, 1);
    } else {
      style(ctx, SOIL[2], 0.6);
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 1);
      style(ctx, chip.color, 0.85);
      ctx.fillRect(Math.round(p.x), Math.round(p.y) - 1, 1, 1);
    }
  }
}

/** Dust puffs rolling at the root while the vine bursts / sinks back in. */
function drawRootDust(ctx, project, t, geo, seed) {
  const burst = t < 0.3 ? 1 - t / 0.3 : 0;
  const sink = t > SINK_START - 0.06 && t < SINK_END + 0.25 ? 1 - Math.abs((t - (SINK_START + SINK_END) / 2) / ((SINK_END - SINK_START) / 2 + 0.3)) : 0;
  const k = Math.max(burst, Math.max(0, sink));
  if (k <= 0.02) return;
  for (let i = 0; i < 10; i += 1) {
    const a = rand(seed, i, 491) * TAU;
    const d = 2 + rand(seed, i, 492) * 6;
    const z = 0.6 + rand(seed, i, 493) * 3;
    drawDustPuff(
      ctx,
      project,
      { x: geo.root.x + Math.cos(a) * d, y: geo.root.y + Math.sin(a) * d, z },
      randRange(seed, i, 494, 2, 4.2) * (0.8 + 0.5 * k),
      0.3 * k,
      SOIL[4],
      SOIL[6],
    );
  }
}

/** Small dust ring where the whip lands on the target (target feet). */
function drawTargetDust(ctx, project, t, geo) {
  const age = t - CRACK;
  if (age < 0 || age > 0.42) return;
  const k = 1 - age / 0.42;
  const q = clamp(age / 0.42);
  groundRing(ctx, project, geo.targetFeet, { radius: 3 + 12 * ease.outCubic(q), color: SOIL[6], alpha: 0.55 * k });
  groundDisc(ctx, project, geo.targetFeet, 4 + 7 * ease.outCubic(q), {
    step: 1,
    alphaAt: (u) => 0.3 * k * (1 - u),
    colorAt: () => SOIL[4],
  });
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {Array} oblique draw items
 */
export function frameAt(t, options = {}) {
  // Negative time clamps to the first frame; the one-shot is empty from its duration on.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const geo = geometryOf(resolveAnchor, facing);
  const pose = poseAt(time, geo);
  const rootGround = { x: geo.root.x, y: geo.root.y };
  const hitGround = { x: geo.hit.x, y: geo.hit.y };
  const feetGround = { x: geo.targetFeet.x, y: geo.targetFeet.y };
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  items.push({
    id: "vine-root-hole",
    layer: "ground",
    groundPoint: rootGround,
    capture: "caster.feet@0",
    draw(ctx, project) {
      drawRootHole(ctx, project, time, geo, seed);
    },
  });
  if (time < 0.36) {
    items.push({
      id: "vine-burst-ring",
      layer: "ground",
      groundPoint: rootGround,
      capture: "caster.feet@0",
      draw(ctx, project) {
        drawBurst(ctx, project, time, geo, seed);
      },
    });
  }
  if (time >= CRACK && time < CRACK + 0.42) {
    items.push({
      id: "vine-target-dust",
      layer: "ground",
      groundPoint: feetGround,
      capture: "target.feet@CRACK",
      draw(ctx, project) {
        drawTargetDust(ctx, project, time, geo);
      },
    });
  }
  if (time >= CRACK) {
    const sap = sapOf(resolveAnchor, facing, seed);
    items.push({
      id: "vine-sap-spots",
      layer: "ground",
      groundPoint: rootGround,
      capture: "sap landings",
      draw(ctx, project) {
        drawSapSpots(ctx, project, time, sap);
      },
    });
  }

  // ---- world layer ------------------------------------------------------------------------------
  if (pose.sink < 1) {
    items.push({
      id: "vine-body",
      layer: "world",
      groundPoint: rootGround,
      capture: "caster.feet@0 -> target.hit@CRACK",
      tipWorld: { x: pose.tip.x, y: pose.tip.y, z: pose.tip.z },
      draw(ctx, project) {
        drawVineBody(ctx, project, geo, pose, time, seed);
      },
    });
  }
  if (time > LASH + 0.01 && time < CRACK + 0.13) {
    items.push({
      id: "vine-lash-smear",
      layer: "world",
      groundPoint: rootGround,
      capture: "tip sweep history",
      draw(ctx, project) {
        drawLashSmear(ctx, project, geo, time, seed);
      },
    });
  }
  if (time >= CRACK) {
    if (time < CRACK + 0.55) {
      items.push({
        id: "vine-crack-flash",
        layer: "world",
        groundPoint: hitGround,
        hitWorld: { x: geo.hit.x, y: geo.hit.y, z: geo.hit.z },
        actor: "target",
        relativeOrder: 1, // the crack burst wraps around the target sprite
        capture: "target.hit@CRACK",
        draw(ctx, project) {
          drawCrackPop(ctx, project, time, geo, seed);
        },
      });
    }
    const sap = sapOf(resolveAnchor, facing, seed);
    if (time < CRACK + 0.95) {
      items.push({
        id: "vine-sap",
        layer: "world",
        groundPoint: hitGround,
        draw(ctx, project) {
          drawSap(ctx, project, time, sap);
        },
      });
    }
    if (time < CRACK + 0.8) {
      const leaves = leavesOf(resolveAnchor, facing, seed);
      items.push({
        id: "vine-leaves",
        layer: "world",
        groundPoint: hitGround,
        draw(ctx, project) {
          drawLeaves(ctx, project, time, leaves);
        },
      });
    }
  }
  const chips = chipsOf(resolveAnchor, facing, seed);
  if (time < 0.95) {
    items.push({
      id: "vine-burst-chips",
      layer: "world",
      groundPoint: rootGround,
      capture: "caster.feet@0",
      draw(ctx, project) {
        drawChips(ctx, project, time, chips);
      },
    });
  }
  if (time < SINK_END + 0.3) {
    items.push({
      id: "vine-root-dust",
      layer: "world",
      groundPoint: rootGround,
      draw(ctx, project) {
        drawRootDust(ctx, project, time, geo, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx vine-whip, MIT) for the horizontal reference canvas. */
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
    burst: 0,
    growEnd: GROW_END,
    lash: LASH,
    /** How long after the lash start the tip cracks (upstream spring lag). */
    lashToCrack: CRACK - LASH,
    crack: CRACK,
    sweep: SWEEP,
    segmentLag: SEG_LAG,
    segments: SEGMENTS,
    sinkStart: SINK_START,
    sinkEnd: SINK_END,
    duration: DURATION,
    targetGap: GAP,
    knockback: KNOCKBACK,
    rootOffset: ROOT_OFFSET,
    upstream: { segments: UP.n, lag: UP.lag, tauS: UP.tauS, omega: UP.omega },
  }),
  targetMoveAt,
  capture,
  geometryOf,
  poseAt,
  lashProgressAt,
  tipErrorAt,
  motionTime,
  phaseAt,
  stateAt,
  ballistic,
  sapOf,
  leavesOf,
  chipsOf,
  /** The vine chain at t (world points root -> tip), for shape acceptance hooks. */
  vineShapeAt(t, resolveAnchor, facing = EAST) {
    const geo = geometryOf(resolveAnchor, facing);
    const pose = poseAt(t, geo);
    return {
      t,
      root: { ...geo.root },
      hit: { ...geo.hit },
      targetFeet: { ...geo.targetFeet },
      tip: { x: pose.tip.x, y: pose.tip.y, z: pose.tip.z },
      points: pose.points.map((p) => ({ x: p.x, y: p.y, z: p.z, s: p.s })),
      scale: pose.scale,
    };
  },
  /** The fixed-time hit capture only (root + chest + feet), for hit-alignment acceptance hooks. */
  hitCapture(resolveAnchor, facing = EAST) {
    const geo = geometryOf(resolveAnchor, facing);
    return { root: { ...geo.root }, hit: { ...geo.hit }, targetFeet: { ...geo.targetFeet } };
  },
  /** The chain's tip / root at t (world space), plus how far the tip is from the captured hit. */
  tipTelemetry(t, resolveAnchor, facing = EAST) {
    const geo = geometryOf(resolveAnchor, facing);
    const pose = poseAt(t, geo);
    return {
      t,
      root: { ...geo.root },
      hit: { ...geo.hit },
      targetFeet: { ...geo.targetFeet },
      length: geo.length,
      segments: SEGMENTS,
      tip: { x: pose.tip.x, y: pose.tip.y, z: pose.tip.z },
      tipError: Math.hypot(pose.tip.x - geo.hit.x, pose.tip.y - geo.hit.y, pose.tip.z - geo.hit.z),
      scale: pose.scale,
    };
  },
  /** Foot positions over time along a facing (staging / knock-back assertions). */
  positions(t, facing = EAST) {
    return { caster: { ...CASTER_BASE, z: 0 }, target: targetMoveAt(t, { facing }) };
  },
});