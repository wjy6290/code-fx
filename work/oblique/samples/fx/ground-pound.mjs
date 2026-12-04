// Sample — pixelfx moves/ground-pound (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/moves/ground-pound.js`. Beats preserved exactly: he coils, leaps out of frame
// height, hangs, and comes down at 0.62 s (LAND); the floor cracks, two shock waves race out and throw the target
// about as they pass (the upstream hit shoves at LAND+0.14 = 0.76 s and LAND+0.44 = 1.06 s), debris rains and
// settles. Upstream total is 3.82 s; this adaptation compresses the recovery to 2.6 s (land and both wave beats are
// unchanged) — noted here and in the description.
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * the leap is real scene motion (`scene.caster.moveAt`): a pure world-z parabola 0 -> 44 -> 0 that touches down
//     exactly at 0.62 s and stops there ("lands like a rock"); the host draws the character and its ground shadow
//     from that anchor, so the airborne read is a real height, not a screen offset.
//   * the target is staged 30 world units in front of the caster along the selected ground facing; each shock front
//     is a real ground ring measured from the captured `caster.feet@0.62` landing anchor, and the radii are pinned
//     so front 1 reaches the captured target feet exactly at 0.76 s and front 2 at 1.06 s. `scene.target.moveAt`
//     throws the target up and back along the same facing as each front passes (facing-relative, not absolute).
//   * every wave radius, dust bank, crack, rock and impact is a closed-form function of time from the fixed landing
//     capture, so scrubbing to any frame — including moving the caster afterwards — reproduces the same world
//     geometry. Rocks have a real world-z ballistic curve with gravity, one bounce, and rest exactly on the floor.
//
// Determinism: pure frame function of (t, seed, facing, resolveAnchor); no module state, hash random only.

import { TAU, clamp, ease, fitPalette, mixHex, normalizeFacing, rand, randRange, rightOf, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import {
  beamPx,
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  projectWorld,
  px,
  style,
  worldLine,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/moves/ground-pound.js";

export const id = "ground-pound";
export const name = "落地重击";
export const referenceEffectId = "pixelfx:moves/ground-pound";
export const duration = 2.6; // compressed from the upstream 3.82 s tail; land + both wave beats unchanged
export const loop = false;
export const defaultSeed = 14;
export const description =
  "起跳腾空（世界 z 抛物线 0→44→0，0.62s 落地急停）→ 落地闪白/地裂/冲击波环从脚下扩散，0.76s 与 1.06s 两道波先后扫过目标、把目标沿朝向抛起击退，碎石带高度弹跳落定。压缩尾段（上游 3.82s → 2.6s，命中拍不变）。";

export const keyframes = Object.freeze([
  { t: 0.03, label: "起跳" },
  { t: 0.32, label: "腾空最高点" },
  { t: 0.62, label: "落地（实际脚点）" },
  { t: 0.76, label: "第一道波扫过目标" },
  { t: 1.06, label: "第二道波扫过目标" },
  { t: 1.5, label: "碎石落定" },
  { t: 2.2, label: "尘土沉降" },
]);

// ---- timeline (upstream cues, s) ----------------------------------------------------------------
const TAKEOFF = 0.03;
const LAND = 0.62;
const WAVE1 = LAND + 0.14; // 0.76 upstream hit
const WAVE2 = LAND + 0.44; // 1.06 upstream hit
const DURATION = 2.6;
const UPSTREAM_DURATION = 3.82;

// ---- facing-relative staging (world units) ------------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot at t = 0
const GAP = 30; // target stands this far ahead along the facing ray
const PEAK_Z = 44; // caster leap apex (world z)
const KNOCK1 = 6; // shove of the first front along the selected facing
const KNOCK2 = 6; // shove of the second front
const LIFT1 = 7; // knock-up apex of the first front
const LIFT2 = 5; // knock-up apex of the second front
const RING0_1 = 6; // first front starts this far from the landing point
const RING0_2 = 4; // second front starts this far
const EAST = Object.freeze({ x: 1, y: 0 });

// ---- palettes -----------------------------------------------------------------------------------
const FIRE = fitPalette(["#4a1712", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"], 8);
const STONE = fitPalette(["#2a1712", "#5e2c1c", "#a4502a", "#e8893a", "#715440", "#8f6e52", "#b8966e", "#e6d0a8"], 8);
const DUST = mixHex("#8c8494", "#bdb6cc", 0.4);
const DUST_LIT = mixHex(DUST, "#ffffff", 0.3);
const SOOT = fitPalette(["#0b0a10", "#16131c", "#241f2d", "#38323f"], 4);
const WHITE = "#ffffff";
const G = 300; // world units / s^2 for the rocks

/** Read the ground facing from the host context `{ facing }` (also tolerates a bare unit vector). */
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalizeFacing(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalizeFacing(context);
  }
  return EAST;
}

// ---- scene motion -------------------------------------------------------------------------------

/** Caster: coil, pure world-z leap (0 -> 44 -> 0), hard stop on the 0.62 s landing. */
export function moveAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  // the pound stays on its spot; the facing rotates the body/debris fan
  if (time <= TAKEOFF || time >= LAND) return { x: START.x, y: START.y, z: 0 };
  const u = seg(time, TAKEOFF, LAND);
  return { x: START.x, y: START.y, z: 4 * PEAK_Z * u * (1 - u) };
}

/** Target: staged on the facing ray; each passing front throws it up and shoves it further along the facing. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = facingFrom(context);
  const shoved = KNOCK1 * smooth(WAVE1, WAVE1 + 0.18, time) + KNOCK2 * smooth(WAVE2, WAVE2 + 0.18, time);
  const arc1 = seg(time, WAVE1, WAVE1 + 0.3);
  const arc2 = seg(time, WAVE2, WAVE2 + 0.3);
  const lift1 = arc1 > 0 && arc1 < 1 ? LIFT1 * Math.sin(Math.PI * arc1) : 0;
  const lift2 = arc2 > 0 && arc2 < 1 ? LIFT2 * Math.sin(Math.PI * arc2) : 0;
  const reach = GAP + shoved;
  return { x: START.x + f.x * reach, y: START.y + f.y * reach, z: Math.max(lift1, lift2) };
}

export const scene = Object.freeze({
  caster: Object.freeze({ moveAt }),
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalizeFacing(facing ?? EAST);
  const right = rightOf(f);
  if (actor === "target") {
    const feet = targetMoveAt(time, { facing: f });
    if (hook === "feet") return { ...feet };
    if (hook === "hand") return { x: feet.x - f.x * 5.6 + right.x * 2.4, y: feet.y - f.y * 5.6 + right.y * 2.4, z: feet.z + 16.2 };
    return { x: feet.x - f.x * 1.2, y: feet.y - f.y * 1.2, z: feet.z + 13.2 };
  }
  const feet = moveAt(time, { facing: f });
  if (hook === "feet") return { ...feet };
  if (hook === "hand") return { x: feet.x + f.x * 5.7 + right.x * 2.4, y: feet.y + f.y * 5.7 + right.y * 2.4, z: feet.z + 16.9 };
  return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: feet.z + 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) => anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

/** Everything the pound commits to at fixed times (takeoff, landing, both wave passes). */
export function castAnchors(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing ?? EAST);
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, f);
  const landing = at("caster", "feet", LAND);
  return Object.freeze({
    start: Object.freeze({ ...at("caster", "feet", 0) }),
    landing: Object.freeze({ x: landing.x, y: landing.y, z: 0 }),
    handAtLand: Object.freeze({ ...at("caster", "hand", LAND) }),
    targetFeetAtWave1: Object.freeze({ ...at("target", "feet", WAVE1) }),
    targetHitAtWave1: Object.freeze({ ...at("target", "hit", WAVE1) }),
    targetFeetAtWave2: Object.freeze({ ...at("target", "feet", WAVE2) }),
    targetHitAtWave2: Object.freeze({ ...at("target", "hit", WAVE2) }),
    targetFeetEnd: Object.freeze({ ...at("target", "feet", DURATION) }),
  });
}

/** The two committed shock-front reaches (landing point -> the target feet captured at each wave beat). */
export function waveReach(resolveAnchor, facing = EAST) {
  const cap = castAnchors(resolveAnchor, facing);
  const d = (p) => Math.hypot(p.x - cap.landing.x, p.y - cap.landing.y);
  return Object.freeze({
    landing: cap.landing,
    target1: cap.targetFeetAtWave1,
    target2: cap.targetFeetAtWave2,
    reach1: d(cap.targetFeetAtWave1),
    reach2: d(cap.targetFeetAtWave2),
  });
}

/**
 * Radius of shock front `wave` (1 = fast crisp front, 2 = slow dusty front) at time t. The curve is pinned so
 * front 1 is exactly at the captured target feet at 0.76 s and front 2 exactly at 1.06 s; `reach` is the captured
 * `waveReach()` value (pass it in — the function itself stays pure and frame-order independent).
 */
export function waveRadius(wave, t, reach = null) {
  const time = Number.isFinite(t) ? t : 0;
  const start = wave === 1 ? RING0_1 : RING0_2;
  const limit = wave === 1 ? (reach?.reach1 ?? GAP) : (reach?.reach2 ?? GAP + KNOCK1);
  if (time <= LAND) return start;
  const span = wave === 1 ? WAVE1 - LAND : WAVE2 - LAND;
  const age = time - LAND;
  if (age <= span) return start + (limit - start) * ease.outCubic(clamp(age / span));
  return limit + (wave === 1 ? 90 : 55) * (age - span);
}

/** The fixed-time wave-pass record used by the acceptance suite. */
export function wavePass(resolveAnchor, facing = EAST) {
  const cap = castAnchors(resolveAnchor, facing);
  const r = waveReach(resolveAnchor, facing);
  return [
    { id: "wave1", t: WAVE1, radius: r.reach1, targetFeet: { ...cap.targetFeetAtWave1 }, targetHit: { ...cap.targetHitAtWave1 } },
    { id: "wave2", t: WAVE2, radius: r.reach2, targetFeet: { ...cap.targetFeetAtWave2 }, targetHit: { ...cap.targetHitAtWave2 } },
  ];
}

// ---- closed-form rocks --------------------------------------------------------------------------
function ballistic({ spawnT, x0, y0, vx, vy, vz, z0 = 0, g = G, bounce = 0 }) {
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * g * z0)) / g;
  const vz2 = bounce > 0 ? bounce * vz : 0;
  const tg2 = bounce > 0 ? (2 * vz2) / g : 0;
  const landT = spawnT + tg1 + tg2;
  const p1 = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: p1.x + vx * tg2, y: p1.y + vy * tg2 };
  return {
    spawnT, x0, y0, z0, vx, vy, vz, g, tg1, tg2, landT, rest, firstLand: p1,
    zAt(t) {
      const age = t - spawnT;
      if (age <= 0) return z0;
      if (age <= tg1) return Math.max(0, z0 + vz * age - 0.5 * g * age * age);
      if (age <= tg1 + tg2) {
        const a2 = age - tg1;
        return Math.max(0, vz2 * a2 - 0.5 * g * a2 * a2);
      }
      return 0;
    },
    groundAt(t) {
      const age = t - spawnT;
      if (age <= 0) return { x: x0, y: y0 };
      if (age <= tg1) return { x: x0 + vx * age, y: y0 + vy * age };
      if (age <= tg1 + tg2) return { x: p1.x + vx * (age - tg1), y: p1.y + vy * (age - tg1) };
      return { x: rest.x, y: rest.y };
    },
  };
}

/** 12 rocks thrown out of the dent (three heavy ones that bounce once). */
export function rocksOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = castAnchors(resolveAnchor, facing);
  const base = cap.landing;
  const fa = Math.atan2(normalizeFacing(facing).y, normalizeFacing(facing).x);
  return Array.from({ length: 12 }, (_, i) => {
    const big = i % 4 === 0;
    const a = fa * 0.1 + (i / 12) * TAU + randRange(S, i, 1, -0.22, 0.22);
    const speed = randRange(S, i, 2, 20, big ? 46 : 72);
    return {
      i,
      big,
      size: big ? 2 : 1,
      color: STONE[rand(S, i, 3) > 0.5 ? 5 : 4],
      heat: big ? randRange(S, i, 4, 0.2, 0.6) : 0,
      spin: randRange(S, i, 5, 0, TAU),
      ...ballistic({
        spawnT: LAND,
        x0: base.x + Math.cos(a) * randRange(S, i, 6, 1, 4),
        y0: base.y + Math.sin(a) * randRange(S, i, 7, 1, 4),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed * 0.8,
        vz: randRange(S, i, 8, 55, big ? 120 : 170),
        z0: randRange(S, i, 9, 1, 4),
        bounce: big ? 0.34 : 0,
      }),
    };
  });
}

// ---- drawing: landing scar, waves, dust ---------------------------------------------------------
function drawLandingScar(ctx, project, landing, age, facing, seed) {
  const fade = 1 - smooth(1.35, 2.15, age);
  if (fade <= 0.02) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing ?? EAST);
  groundDisc(ctx, project, landing, 8 + 3 * clamp(age / 0.15), {
    step: 1,
    alphaAt: (d) => (0.42 * (1 - d) + 0.08) * fade,
    colorAt: (d, wx, wy) => (d < 0.45 ? SOOT[1] : rand(S, Math.round(wx), Math.round(wy), 31) > 0.6 ? STONE[2] : STONE[3]),
  });
  groundRing(ctx, project, landing, { radius: 7.5, color: STONE[4], alpha: 0.3 * fade });
  // radial cracks, longer along the facing
  const grow = ease.outCubic(clamp(age / 0.12));
  for (let c = 0; c < 8; c++) {
    const ang = (c / 8) * TAU + randRange(S, c, 32, -0.22, 0.22);
    const len = randRange(S, c, 33, 7, 15) * grow * (0.7 + 0.5 * Math.cos(ang - Math.atan2(f.y, f.x)));
    let prev = { x: landing.x, y: landing.y, z: 0 };
    for (let k = 1; k <= 3; k++) {
      const d = (len * k) / 3;
      const wob = randRange(S, c * 4 + k, 34, -0.9, 0.9);
      const wp = { x: landing.x + Math.cos(ang) * d - Math.sin(ang) * wob, y: landing.y + Math.sin(ang) * d + Math.cos(ang) * wob, z: 0 };
      worldLine(ctx, project, prev, wp, STONE[1], 0.6 * fade);
      worldLine(ctx, project, { x: prev.x, y: prev.y, z: 0.25 }, { x: wp.x, y: wp.y, z: 0.25 }, STONE[5], 0.22 * fade);
      prev = wp;
    }
  }
}

function drawLandingFlash(ctx, project, landing, age) {
  if (age < 0 || age > 0.16) return;
  const k = 1 - clamp(age / 0.16);
  const p = projectWorld(project, landing);
  disc(ctx, p.x, p.y, 3 + 9 * k, WHITE, 0.6 * k);
  glowPx(ctx, p.x, p.y, 18 + 14 * k, FIRE[5], 0.5 * k);
  glowPx(ctx, p.x, p.y, 30, FIRE[4], 0.22 * k);
  // a flat white streak of the thud along the floor
  if (age < 0.06) {
    groundRing(ctx, project, landing, { radius: 4 + 20 * ease.outCubic(clamp(age / 0.06)), color: WHITE, alpha: (1 - age / 0.06) * 0.9, thickness: 2 });
  }
}

function drawWaveFront(ctx, project, landing, wave, t, facing, seed, reach) {
  const waveStart = wave === 1 ? WAVE1 : WAVE2;
  const age = t - LAND;
  if (age < 0) return;
  const radius = waveRadius(wave, t, reach);
  const span = waveStart - LAND;
  const lead = clamp(age / span);
  const fade = wave === 1 ? 1 - smooth(span + 0.02, span + 0.34, age) : 1 - smooth(span + 0.02, span + 0.55, age);
  if (fade <= 0.02) return;
  const S = sanitizeSeed(seed, defaultSeed);
  // the rings are radial; the facing already rotated the target staging and the debris fan
  if (wave === 1) {
    // crisp white front riding out ahead of the dust, slowing and cooling
    groundRing(ctx, project, landing, { radius, color: age < 0.1 ? WHITE : FIRE[6], alpha: (1 - lead * 0.7) * fade, thickness: 2 });
    groundRing(ctx, project, landing, { radius: radius * 0.86, color: FIRE[4], alpha: (1 - lead) * 0.55 * fade });
    groundRing(ctx, project, landing, { radius: radius + 2, color: DUST_LIT, alpha: (1 - lead) * 0.3 * fade });
    // the floor flashes along the front
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU + rand(S, i, 41) * 0.2;
      const wp = { x: landing.x + Math.cos(a) * radius, y: landing.y + Math.sin(a) * radius, z: 0.3 };
      const p = projectWorld(project, wp);
      px(ctx, p.x, p.y, i % 3 === 0 ? WHITE : FIRE[5], 0.75 * fade);
    }
  } else {
    // slower, lumpier dusty front
    groundRing(ctx, project, landing, { radius, color: STONE[4], alpha: 0.55 * (1 - lead) * fade, thickness: 2 });
    groundRing(ctx, project, landing, { radius: radius * 0.9, color: DUST, alpha: 0.4 * (1 - lead) * fade });
  }
  // rolling dust bank riding the front: a band of world-space puffs with real height
  const n = wave === 1 ? 26 : 22;
  for (let i = 0; i < n; i++) {
    const salt = 50 + wave * 40;
    const a = (i / n) * TAU + randRange(S, i, salt, -0.1, 0.1);
    const rr = radius * randRange(S, i, salt + 1, 0.9, 1.06);
    const billow = randRange(S, i, salt + 2, 0.35, 1);
    const z = 0.8 + billow * (2 + 7 * lead) + randRange(S, i, salt + 3, 0, 2);
    const p = projectWorld(project, { x: landing.x + Math.cos(a) * rr, y: landing.y + Math.sin(a) * rr, z });
    const r = Math.max(1, Math.round((wave === 1 ? 2.2 : 2.8) * (1 + lead * 0.7) * randRange(S, i, salt + 4, 0.6, 1.2)));
    const alpha = (wave === 1 ? 0.5 : 0.42) * (1 - lead) * fade * randRange(S, i, salt + 5, 0.55, 1);
    if (alpha <= 0.03) continue;
    style(ctx, rand(S, i, salt + 6) > 0.45 ? DUST_LIT : DUST, Math.min(1, alpha));
    ctx.fillRect(Math.round(p.x), Math.round(p.y), r, Math.max(1, r - 1));
  }
}

/** The dust column that shoots up at the landing point (world z, closed form). */
function drawDustColumn(ctx, project, landing, age, seed) {
  const fade = 1 - smooth(0.7, 1.5, age);
  if (fade <= 0.02) return;
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 14; i++) {
    const t0 = 0.012 + rand(S, i, 61) * 0.2;
    const a = age - t0;
    if (a < 0) continue;
    const life = randRange(S, i, 62, 0.5, 1.1);
    if (a > life) continue;
    const u = a / life;
    const side = randRange(S, i, 63, -1, 1);
    const wp = {
      x: landing.x + side * randRange(S, i, 64, 1, 8) + side * a * 4,
      y: landing.y + randRange(S, i, 65, -4, 4),
      z: 1 + ease.outCubic(clamp(a / 0.5)) * randRange(S, i, 66, 8, 24),
    };
    const p = projectWorld(project, wp);
    const r = Math.max(1, Math.round(randRange(S, i, 67, 2, 4.5) * (1 + a)));
    style(ctx, rand(S, i, 68) > 0.5 ? DUST_LIT : DUST, (1 - u) * 0.5 * fade);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), r, Math.max(1, r - 1));
  }
}

function drawRocks(ctx, project, t, specs, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const spec of specs) {
    if (t < spec.spawnT) continue;
    const pos = spec.groundAt(t);
    const z = spec.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    const X = Math.round(p.x);
    const Y = Math.round(p.y);
    const fade = 1 - smooth(spec.landT + 0.5, spec.landT + 1.4, t);
    if (fade <= 0.02) continue;
    if (z > 0.6) {
      style(ctx, spec.color, fade);
      const s = spec.size;
      ctx.fillRect(X - (s > 1 ? 1 : 0), Y - s, s * 2, s + 1);
      style(ctx, STONE[6], 0.85 * fade);
      ctx.fillRect(X, Y - s, 1, 1);
      const prev = projectWorld(project, { x: pos.x - spec.vx * 0.025, y: pos.y - spec.vy * 0.025, z: z + spec.vz * 0.025 });
      style(ctx, spec.color, 0.28 * fade);
      ctx.fillRect(Math.round(prev.x), Math.round(prev.y), 1, 1);
      if (spec.heat > 0) {
        const heat = clamp(spec.heat - (t - spec.spawnT) * 0.4);
        if (heat > 0.05) glowPx(ctx, X, Y, 3 + 3 * heat, FIRE[3], 0.3 * heat);
      }
    } else {
      style(ctx, SOOT[1], fade);
      ctx.fillRect(X - spec.size, Y - 1, spec.size * 2 + 1, 2);
      style(ctx, spec.color, fade);
      ctx.fillRect(X - spec.size + 1, Y - 2, Math.max(1, spec.size * 2 - 1), 1);
      if (rand(S, spec.i, 70) > 0.5) px(ctx, X, Y - 2, STONE[7], 0.8 * fade);
    }
  }
}

function drawTargetImpact(ctx, project, hitWorld, feetWorld, age, light, seed) {
  const p = projectWorld(project, hitWorld);
  const punch = 1 - smooth(0, 0.09, age);
  if (punch > 0.02) {
    disc(ctx, p.x, p.y, 2 + (light ? 7 : 5) * punch, WHITE, 0.7 * punch);
    glowPx(ctx, p.x, p.y, 12 + 8 * punch, FIRE[5], 0.45 * punch);
  }
  const pop = ease.outBack(clamp(age / 0.05)) * (1 - smooth(0.08, 0.26, age));
  if (pop > 0.03) {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + rand(seed, i, 81) * 0.5;
      const len = (4 + rand(seed, i, 82) * 8) * pop * (light ? 1.2 : 0.9);
      beamPx(ctx, p.x + Math.cos(a) * 2, p.y + Math.sin(a) * 2, p.x + Math.cos(a) * (2 + len), p.y + Math.sin(a) * (2 + len), age < 0.04 ? 3 : 1, age < 0.04 ? WHITE : FIRE[5], pop);
    }
  }
  // dust kicked off the target's feet as the front passes
  if (age < 0.5) {
    const ff = projectWorld(project, feetWorld);
    const rr = 4 + 10 * ease.outCubic(clamp(age / 0.25));
    ellipseRing(ctx, ff.x, ff.y, rr, rr * 0.55, DUST_LIT, (1 - clamp(age / 0.25)) * 0.5);
  }
  for (let i = 0; i < 8; i++) {
    const life = randRange(seed, i, 83, 0.15, 0.4);
    if (age > life) continue;
    const a = rand(seed, i, 84) * TAU;
    const sp = randRange(seed, i, 85, 25, 90);
    const u = age / life;
    px(ctx, p.x + Math.cos(a) * sp * age, p.y + Math.sin(a) * sp * age * 0.8 + 120 * age * age, u < 0.4 ? WHITE : u < 0.7 ? FIRE[5] : FIRE[3], 1 - u);
  }
}

/** Airborne speed lines while the caster hangs and falls. */
function drawAirLines(ctx, project, t, seed) {
  const feet = moveAt(t, { facing: EAST });
  if (feet.z <= 2) return;
  const p = projectWorld(project, feet);
  const S = sanitizeSeed(seed, defaultSeed);
  const falling = t > (TAKEOFF + LAND) / 2;
  for (let i = 0; i < 6; i++) {
    const x = p.x + randRange(S, i, 91, -10, 10);
    const h = randRange(S, i, 92, 10, 26);
    const y0 = p.y - randRange(S, i, 93, 8, 30);
    linePx(ctx, x, y0, x, y0 + (falling ? h : -h), i % 2 ? DUST_LIT : DUST, 0.35);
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
  const facing = normalizeFacing(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const cap = castAnchors(resolveAnchor, facing);
  const reach = waveReach(resolveAnchor, facing);
  const items = [];

  // ---- the leap: anticipation ring under the falling body + speed lines --------------------------
  if (time > TAKEOFF && time < LAND) {
    items.push({
      id: "ground-pound-anticipation",
      layer: "ground",
      groundPoint: { x: cap.landing.x, y: cap.landing.y },
      draw(ctx, project) {
        const u = seg(time, TAKEOFF, LAND);
        groundRing(ctx, project, cap.landing, { radius: 4 + 12 * u, color: FIRE[4], alpha: 0.25 + 0.3 * u, thickness: 1 });
        groundDisc(ctx, project, cap.landing, 5 + 5 * u, {
          step: 2,
          alphaAt: (d) => 0.22 * u * (1 - d),
          colorAt: () => SOOT[1],
        });
      },
    });
    items.push({
      id: "ground-pound-air",
      layer: "world",
      groundPoint: { x: cap.landing.x, y: cap.landing.y },
      draw(ctx, project) {
        drawAirLines(ctx, project, time, seed);
      },
    });
  }

  // ---- ground layer: landing crater/flash, two shock fronts, dust column, fixed target dust ------
  if (time >= LAND) {
    const age = time - LAND;
    items.push({
      id: "ground-pound-crater",
      layer: "ground",
      groundPoint: { x: cap.landing.x, y: cap.landing.y },
      capture: "caster.feet@" + LAND,
      draw(ctx, project) {
        drawLandingScar(ctx, project, cap.landing, age, facing, seed);
      },
    });
    items.push({
      id: "ground-pound-flash",
      layer: "ground",
      groundPoint: { x: cap.landing.x, y: cap.landing.y },
      capture: "caster.feet@" + LAND,
      draw(ctx, project) {
        drawLandingFlash(ctx, project, cap.landing, age);
      },
    });
    items.push({
      id: "ground-pound-wave-1",
      layer: "ground",
      groundPoint: { x: cap.landing.x, y: cap.landing.y },
      capture: "caster.feet@" + LAND,
      draw(ctx, project) {
        drawWaveFront(ctx, project, cap.landing, 1, time, facing, seed, reach);
      },
    });
    items.push({
      id: "ground-pound-wave-2",
      layer: "ground",
      groundPoint: { x: cap.landing.x, y: cap.landing.y },
      capture: "caster.feet@" + LAND,
      draw(ctx, project) {
        drawWaveFront(ctx, project, cap.landing, 2, time, facing, seed, reach);
      },
    });
    items.push({
      id: "ground-pound-dust-column",
      layer: "world",
      groundPoint: { x: cap.landing.x, y: cap.landing.y },
      capture: "caster.feet@" + LAND,
      draw(ctx, project) {
        drawDustColumn(ctx, project, cap.landing, age, seed);
      },
    });
    if (age < 1.8) {
      const rocks = rocksOf(resolveAnchor, facing, seed);
      items.push({
        id: "ground-pound-rocks",
        layer: "world",
        groundPoint: { x: cap.landing.x, y: cap.landing.y },
        capture: "caster.feet@" + LAND,
        draw(ctx, project) {
          drawRocks(ctx, project, time, rocks, seed);
        },
      });
    }
  }
  if (time >= WAVE1) {
    const age = time - WAVE1;
    items.push({
      id: "ground-pound-dust-1",
      layer: "ground",
      groundPoint: { x: cap.targetFeetAtWave1.x, y: cap.targetFeetAtWave1.y },
      capture: "target.feet@" + WAVE1,
      draw(ctx, project) {
        const fade = 1 - smooth(0.25, 0.9, age);
        if (fade <= 0.02) return;
        groundDisc(ctx, project, cap.targetFeetAtWave1, 8 + 6 * ease.outCubic(clamp(age / 0.35)), {
          step: 2,
          alphaAt: (d) => 0.26 * (1 - d) * fade,
          colorAt: () => DUST,
        });
      },
    });
  }
  if (time >= WAVE2) {
    const age = time - WAVE2;
    items.push({
      id: "ground-pound-dust-2",
      layer: "ground",
      groundPoint: { x: cap.targetFeetAtWave2.x, y: cap.targetFeetAtWave2.y },
      capture: "target.feet@" + WAVE2,
      draw(ctx, project) {
        const fade = 1 - smooth(0.25, 0.9, age);
        if (fade <= 0.02) return;
        groundDisc(ctx, project, cap.targetFeetAtWave2, 7 + 5 * ease.outCubic(clamp(age / 0.3)), {
          step: 2,
          alphaAt: (d) => 0.24 * (1 - d) * fade,
          colorAt: () => DUST,
        });
      },
    });
  }

  // ---- world layer: the two wave hits on the target, at the captured chest anchors ---------------
  if (time >= WAVE1 && time < WAVE1 + 0.42) {
    const age = time - WAVE1;
    items.push({
      id: "ground-pound-hit-1",
      layer: "world",
      groundPoint: { x: cap.targetHitAtWave1.x, y: cap.targetHitAtWave1.y },
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.targetHitAtWave1.x, y: cap.targetHitAtWave1.y, z: cap.targetHitAtWave1.z },
      capture: "target.hit@" + WAVE1,
      draw(ctx, project) {
        drawTargetImpact(ctx, project, cap.targetHitAtWave1, cap.targetFeetAtWave1, age, true, seed);
      },
    });
  }
  if (time >= WAVE2 && time < WAVE2 + 0.36) {
    const age = time - WAVE2;
    items.push({
      id: "ground-pound-hit-2",
      layer: "world",
      groundPoint: { x: cap.targetHitAtWave2.x, y: cap.targetHitAtWave2.y },
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.targetHitAtWave2.x, y: cap.targetHitAtWave2.y, z: cap.targetHitAtWave2.z },
      capture: "target.hit@" + WAVE2,
      draw(ctx, project) {
        drawTargetImpact(ctx, project, cap.targetHitAtWave2, cap.targetFeetAtWave2, age, false, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx ground-pound chain, MIT) for the horizontal reference canvas. */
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
    takeoffT: TAKEOFF,
    landT: LAND,
    wave1T: WAVE1,
    wave2T: WAVE2,
    duration: DURATION,
    upstreamDuration: UPSTREAM_DURATION,
    compressed: true,
    gap: GAP,
    peakZ: PEAK_Z,
    knock1: KNOCK1,
    knock2: KNOCK2,
    knockback: KNOCK1 + KNOCK2,
    lift1: LIFT1,
    lift2: LIFT2,
    ringStart1: RING0_1,
    ringStart2: RING0_2,
  }),
  moveAt,
  targetMoveAt,
  castAnchors,
  waveReach,
  waveRadius,
  wavePass,
  rocksOf,
  ballistic,
  /** Runner state at any t: both actors, wave radii and the committed anchors. */
  stateAt({ resolveAnchor, t, facing = EAST } = {}) {
    const f = normalizeFacing(facing ?? EAST);
    const cap = castAnchors(resolveAnchor, f);
    const reach = waveReach(resolveAnchor, f);
    return {
      t,
      facing: f,
      caster: moveAt(t, { facing: f }),
      target: targetMoveAt(t, { facing: f }),
      phase: t < TAKEOFF ? "coil" : t < LAND ? "air" : "landed",
      anchors: cap,
      wave1Radius: waveRadius(1, t, reach),
      wave2Radius: waveRadius(2, t, reach),
    };
  },
  hitBeats(resolveAnchor, facing = EAST) {
    const cap = castAnchors(resolveAnchor, facing);
    return [
      { id: "land", t: LAND, sourceActor: "caster", sourceHook: "feet", point: { x: cap.landing.x, y: cap.landing.y, z: 0 } },
      { id: "wave1", t: WAVE1, sourceActor: "target", sourceHook: "hit", point: cap.targetHitAtWave1 },
      { id: "wave2", t: WAVE2, sourceActor: "target", sourceHook: "hit", point: cap.targetHitAtWave2 },
    ];
  },
  /** Fixed ground traces: the landing crater plus the two target dust marks (both stay put). */
  scarGroundPoints(resolveAnchor, facing = EAST) {
    const cap = castAnchors(resolveAnchor, facing);
    return [
      { id: "crater", t: LAND, groundPoint: { x: cap.landing.x, y: cap.landing.y } },
      { id: "dust-1", t: WAVE1, groundPoint: { x: cap.targetFeetAtWave1.x, y: cap.targetFeetAtWave1.y } },
      { id: "dust-2", t: WAVE2, groundPoint: { x: cap.targetFeetAtWave2.x, y: cap.targetFeetAtWave2.y } },
    ];
  },
});