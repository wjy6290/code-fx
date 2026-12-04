// Sample — Pixelfx projectiles/magic-missile, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/magic-missile.js` at 5294518c (vendored copy under
// ../vendor/pixelfx/; MIT, upstream adapts Sprite Fusion's energy-bolt recipe). Beats kept: motes spiral into an
// arcane orb at the hand for 0.2 s, the orb weaves to the target trailing a twisting ribbon for 0.62 s, and it
// bursts into a star of light at 0.82 s; the afterglow drifts for the rest of the (unchanged) 1.9 s.
//
// Oblique rebuild (FA class — one-shot homing projectile):
//   * the gathering motes follow the *current* hand anchor (`resolveAnchor("caster","hand",t)`), so the charge
//     tracks a walking caster and any facing; the committed flight instead uses anchors captured once at the fixed
//     charge-end / hit times (`caster.hand@0.2`, `target.hit@0.82`), so scrubbing to any t rebuilds the same path
//     and a caster who walks after casting cannot bend the missile;
//   * the flight is an eased world chord plus a lateral weave along the right-of-facing axis and a vertical z
//     weave (upstream `pos()`: forward bulge + two vertical waves), ending exactly on the captured hit point;
//   * the twisting ribbon is emitted at fixed times along the already-flown path (`ribbonAt`) and stays in the
//     air where it was shed; shed motes are keyed to their emission time too;
//   * the burst is centred on the captured hit anchor (受击点): white flash, radial rays, expanding ring, then
//     stars/motes/sparks thrown out in world space, and a faint cooling glow keeps the very last frame alive.

import {
  TAU,
  clamp,
  ease,
  fitPalette,
  lerp,
  mixHex,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  seg,
} from "../lib/math.mjs";
import {
  beamPx,
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  px,
  sparkle,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/projectiles/magic-missile.js";

export const id = "magic-missile";
export const name = "魔法飞弹";
export const referenceEffectId = "pixelfx:projectiles/magic-missile";
export const duration = 1.9;
export const loop = false;
export const defaultSeed = 6;
export const description =
  "0.2s 手部聚能（光点汇聚，跟随当前手部）→ 0.2~0.82s 编织飞行（扭转光带尾迹，固定时刻发射）→ 0.82s 命中受击点：星爆 + 光环 + 飞散星点，余波到 1.9s（上游时长保留）。";

export const keyframes = Object.freeze([
  { t: 0.1, label: "手部聚能" },
  { t: 0.2, label: "聚满 / 出手（固定捕获手部）" },
  { t: 0.45, label: "编织飞行中段" },
  { t: 0.66, label: "接近受击点" },
  { t: 0.82, label: "命中星爆（固定捕获受击点）" },
  { t: 1.2, label: "星点余波" },
  { t: 1.85, label: "尾段冷却 / 结束清空" },
]);

// ---- timeline -----------------------------------------------------------------------------------
const DURATION = duration;
const CHARGE = 0.2; // upstream CHARGE
const FLY = 0.62; // upstream FLY
const HIT = 0.82; // CHARGE + FLY — written out as a literal so the 0.2+0.62 float sum cannot shift the beat
const BURST_LIFE = 0.5; // upstream burst drawing window (q < 0.5)
const RIBBON_LIFE = 0.32; // upstream trail keep window
const RIBBON_STEP = 0.025;
const BULGE = 6; // upstream forward bulge `sin(u*pi)*6`
const WEAVE_LAT = 6.5; // lateral ground weave (oblique readability of the upstream vertical weave)
const WEAVE_Z = 9; // upstream vertical weave amplitude `sin(u*TAU*1.5)*9*sin(u*pi)`
const CHARGE_RADIUS = 7; // world radius of the gathering motes
const STAR_COUNT = 16;
const MOTE_COUNT = 18;
const SPARK_COUNT = 22;

// ---- palette: the upstream default violet ramp --------------------------------------------------
const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#140a26", "#2b1252", "#481c88", "#6b2cc0", "#9a48ec", "#c684ff", "#ecc8ff", "#ffffff"];
const PURPLE = fitPalette(REF_PALETTE, 8);
const WHITE = "#ffffff";
const MOTE_GLOW = mixHex(PURPLE[4], PURPLE[6], 0.45);
const RIBBON_FACE = Object.freeze([PURPLE[5], PURPLE[4], PURPLE[2], PURPLE[6]]);

export const palettes = Object.freeze({ arcane: PURPLE, ribbonFace: RIBBON_FACE, white: WHITE });

// ---- anchors (captured once at fixed effect-local times) ----------------------------------------
const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 10 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 13 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });
const fallbackCasterFeet = (facing) => ({ x: -70 * facing.x, y: 34 * facing.y, z: 0 });

/**
 * Everything the cast commits to, queried at the fixed charge-end / impact times: the hand the orb leaves (0.2 s),
 * the target chest it bursts on (0.82 s) and the target feet under it.
 */
export function castAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  return {
    launch: anchorOf(resolveAnchor, "caster", "hand", CHARGE, fallbackHand(facing)),
    hit: anchorOf(resolveAnchor, "target", "hit", HIT, fallbackHit(facing)),
    targetFeet: anchorOf(resolveAnchor, "target", "feet", HIT, fallbackFeet(facing)),
    casterFeet: anchorOf(resolveAnchor, "caster", "feet", 0, fallbackCasterFeet(facing)),
  };
}

/** Current hand of the charge at time t (before the throw) — tracks a walking caster. */
export function chargeHand(resolveAnchor, t, facing = { x: 1, y: 0 }) {
  return anchorOf(resolveAnchor, "caster", "hand", t, fallbackHand(facing));
}

/** Current caster feet for the charge light pool (before the throw). */
export function chargeFeet(resolveAnchor, t, facing = { x: 1, y: 0 }) {
  return anchorOf(resolveAnchor, "caster", "feet", t, fallbackCasterFeet(facing));
}

/** Unit ground direction of the shot, used for the forward bulge and the lateral weave axis. */
export function shotDirection(anchors, facing = { x: 1, y: 0 }) {
  const dx = anchors.hit.x - anchors.launch.x;
  const dy = anchors.hit.y - anchors.launch.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: facing.x, y: facing.y };
  return { x: dx / len, y: dy / len };
}

/** Upstream `progress()` uses ease.inOutSine; the shared ease table only has the polynomial easings. */
const inOutSine = (t) => -(Math.cos(Math.PI * clamp(t)) - 1) / 2;

/** World position of the missile at effect-local time t, or null outside the flight window. */
export function flightAt(anchors, t, facing = { x: 1, y: 0 }) {
  if (t < CHARGE - 1e-9 || t > HIT + 1e-9) return null;
  const p = seg(t, CHARGE, HIT);
  const u = inOutSine(p); // upstream progress()
  const dir = shotDirection(anchors, facing);
  const right = rightOf(dir);
  const bulge = BULGE * Math.sin(Math.PI * u);
  const lateral = WEAVE_LAT * Math.sin(u * TAU * 2) * Math.sin(Math.PI * u);
  const world = {
    x: lerp(anchors.launch.x, anchors.hit.x, u) + dir.x * bulge + right.x * lateral,
    y: lerp(anchors.launch.y, anchors.hit.y, u) + dir.y * bulge + right.y * lateral,
    z: lerp(anchors.launch.z, anchors.hit.z, u) + WEAVE_Z * Math.sin(u * TAU * 1.5) * Math.sin(Math.PI * u),
  };
  return { p, u, world, ground: { x: world.x, y: world.y }, bulge, lateral };
}

/** Screen-space heading of the orb (rotated to the projected flight direction), or null outside the flight. */
export function screenHeading(project, anchors, t, facing = { x: 1, y: 0 }) {
  if (t < CHARGE || t >= HIT) return null;
  const a = flightAt(anchors, t, facing);
  const b = flightAt(anchors, Math.min(HIT, t + 0.02), facing);
  const p0 = project(a.world);
  const p1 = project(b.world);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  if (Math.hypot(dx, dy) < 1e-6) return 0;
  return Math.atan2(dy, dx);
}

// ---- the twisting ribbon: emitted at fixed times, frozen in world space --------------------------
const RIBBON_COUNT = Math.floor(FLY / RIBBON_STEP) + 2;

/**
 * Ribbon samples shed up to t. Each sample's `world` depends only on its own emission time (and seed), never on the
 * frame time — a later frame returns the same coordinates for every sample already shed.
 */
export function ribbonAt(t, anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  const limit = Math.min(t, HIT);
  for (let i = 0; i < RIBBON_COUNT; i += 1) {
    const te = CHARGE + i * RIBBON_STEP;
    if (te > limit + 1e-9) break;
    const f = flightAt(anchors, te, facing);
    if (!f) continue;
    out.push({
      i,
      te,
      u: f.u,
      world: {
        x: f.world.x + randRange(S, i, 3, -0.5, 0.5),
        y: f.world.y + randRange(S, i, 4, -0.5, 0.5),
        z: f.world.z + randRange(S, i, 5, -0.7, 0.7),
      },
      twist: Math.sin(te * 26), // upstream `sin(tt * 26)`: the band turns its face to the camera
      width: 3.2 * (1 - 0) + 0.4,
      shed: rand(S, i, 6) > 0.55,
    });
  }
  return out;
}

/** Motes shed off the weaving missile (fixed emission times -> they stay where they were left). */
export function shedMotesOf(anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < RIBBON_COUNT; i += 2) {
    const te = CHARGE + i * RIBBON_STEP;
    const f = flightAt(anchors, te, facing);
    if (!f) continue;
    out.push({
      i,
      te,
      world: {
        x: f.world.x + randRange(S, i, 11, -2.4, 2.4),
        y: f.world.y + randRange(S, i, 12, -2.4, 2.4),
        z: f.world.z + randRange(S, i, 13, -2, 2),
      },
      life: randRange(S, i, 14, 0.18, 0.42),
      rise: randRange(S, i, 15, 1, 5),
    });
  }
  return out;
}

// ---- burst debris: stars / motes / sparks with world trajectories --------------------------------
export function starsOf(anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < STAR_COUNT; i += 1) {
    const a = rand(S, i, 21) * TAU;
    const sp = randRange(S, i, 22, 8, 26);
    const delay = (i / STAR_COUNT) * 0.42;
    out.push({
      i,
      delay,
      life: 0.7 + rand(S, i, 23) * 0.6,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      vz: randRange(S, i, 24, -2, 8),
      color: rand(S, i, 25) > 0.6 ? WHITE : i % 2 ? PURPLE[6] : PURPLE[5],
      worldAt(age) {
        return {
          x: anchors.hit.x + this.vx * age,
          y: anchors.hit.y + this.vy * age,
          z: anchors.hit.z + this.vz * age - 6 * age * age,
        };
      },
    });
  }
  return out;
}

export function motesOf(anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < MOTE_COUNT; i += 1) {
    const a = rand(S, i, 31) * TAU;
    const d = randRange(S, i, 32, 3, 20);
    out.push({
      i,
      x: anchors.hit.x + Math.cos(a) * d,
      y: anchors.hit.y + Math.sin(a) * d,
      z: anchors.hit.z + randRange(S, i, 33, -3, 5),
      delay: rand(S, i, 34) * 0.12,
      life: randRange(S, i, 35, 0.3, 0.7),
      drift: { x: Math.cos(a) * 5, y: Math.sin(a) * 5 },
      color: i % 3 ? PURPLE[5] : WHITE,
    });
  }
  return out;
}

export function sparksOf(anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: SPARK_COUNT }, (_, i) => {
    const a = rand(S, i, 41) * TAU;
    const sp = randRange(S, i, 42, 60, 150);
    return {
      i,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      vz: randRange(S, i, 43, 10, 65),
      life: randRange(S, i, 44, 0.14, 0.34),
      color: i % 2 ? PURPLE[6] : PURPLE[4],
      screenAt(age) {
        return { x: this.vx * age, y: this.vy * age * 0.72 + 90 * age * age - this.vz * age * 0.4 };
      },
    };
  });
}

/** Burst envelope for the flash / rays / ring (upstream q = t - CHARGE - FLY, q in [0, 0.5]). */
export function burstStateAt(t) {
  const age = t - HIT;
  const q = age / BURST_LIFE;
  return { age, q, flash: age >= 0 && age < BURST_LIFE };
}

/** Stage of the one-shot at time t (charge -> flight -> burst -> aftermath). */
export function phaseAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time < CHARGE) return "charge";
  if (time < HIT) return "flight";
  if (time < HIT + BURST_LIFE) return "burst";
  return "aftermath";
}

/** Pure telemetry: committed anchors + what the missile is doing at t. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const anchors = castAnchors(resolveAnchor, facing);
  const flight = flightAt(anchors, time, facing);
  return {
    t: time,
    phase: phaseAt(time),
    anchors,
    hand: time < CHARGE ? chargeHand(resolveAnchor, time, facing) : null,
    flight,
    ribbon: ribbonAt(time, anchors, seed, facing),
    shedMotes: shedMotesOf(anchors, seed, facing),
    burst: burstStateAt(time),
    stars: starsOf(anchors, seed, facing),
    motes: motesOf(anchors, seed, facing),
    sparks: sparksOf(anchors, seed, facing),
  };
}

// ---- drawing: charge ----------------------------------------------------------------------------

function drawChargePool(ctx, project, t, feet, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = seg(t, 0, CHARGE);
  if (k <= 0) return;
  groundDisc(ctx, project, feet, CHARGE_RADIUS + 8, {
    step: 2,
    alphaAt: (u) => 0.05 + 0.2 * k * (1 - u) * (0.75 + 0.25 * Math.sin(t * 20)),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 7) > 0.6 ? PURPLE[4] : PURPLE[3]),
  });
  groundRing(ctx, project, feet, { radius: CHARGE_RADIUS + 7, color: PURPLE[4], alpha: 0.26 * k });
}

function drawCharge(ctx, project, t, hand, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const p = project(hand);
  const k = seg(t, 0, CHARGE);
  const f = 1 - ease.inCubic(k);
  const r = 1.2 + 3.8 * ease.outBack(clamp(k * 1.1));
  // collapsing arcane rings around the gathering orb
  for (let i = 0; i < 4; i += 1) {
    const q = ((t / CHARGE) * 0.9 + i / 4) % 1;
    const rr = r + 3 + 20 * (1 - ease.inQuad(q)) * (0.4 + 0.6 * f);
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.7, q > 0.7 ? PURPLE[6] : PURPLE[5], (1 - q) * (0.25 + 0.6 * k));
  }
  // motes spiralling in to the hand (deterministic: angle seeded per mote, radius shrinks with charge)
  for (let i = 0; i < 9; i += 1) {
    const a = rand(S, i, 61) * TAU + t * 3.4 * (i % 2 ? 1 : -1);
    const d = 2 + (18 + rand(S, i, 62) * 8) * (1 - ease.inCubic(k)) * (1 - k * 0.35);
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d * 0.75;
    beamPx(ctx, x, y, p.x + Math.cos(a) * (r + 2), p.y + Math.sin(a) * (r + 2) * 0.75, 1, i % 3 ? PURPLE[5] : PURPLE[6], 0.25 + 0.65 * k);
  }
  // the orb: dark rim, violet body, pale core, white heart
  disc(ctx, p.x, p.y, r + 1.4, PURPLE[3], 0.9);
  disc(ctx, p.x, p.y, r + 0.4, PURPLE[5], 0.95);
  disc(ctx, p.x - 0.4, p.y - 0.4, r * 0.55, PURPLE[6], 1);
  disc(ctx, p.x, p.y, r * 0.3, WHITE, 1);
  glowPx(ctx, p.x, p.y, 16 + 10 * k, PURPLE[4], 0.4 + 0.3 * k);
  glowPx(ctx, p.x, p.y, 6 + 4 * k, PURPLE[6], 0.45);
  // three orbiting light points
  for (let i = 0; i < 3; i += 1) {
    const a = t * 14 + (i * TAU) / 3;
    px(ctx, p.x + Math.cos(a) * (r + 3.5), p.y + Math.sin(a) * (r + 3.5) * 0.65, i ? PURPLE[6] : WHITE, 0.9);
  }
  sparkle(ctx, p.x, p.y, Math.round(1 + 2 * k), WHITE, PURPLE[6], 0.5 + 0.45 * k);
}

// ---- drawing: twisting ribbon + shed motes ------------------------------------------------------

function drawRibbon(ctx, project, t, anchors, seed, facing) {
  const S = sanitizeSeed(seed, defaultSeed);
  const points = ribbonAt(t, anchors, S, facing);
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const pa = project(a.world);
    const pb = project(b.world);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const steps = Math.max(1, Math.round(len / 0.5));
    for (let f = 0; f <= steps; f += 1) {
      const u = f / steps;
      const tt = a.te + (b.te - a.te) * u;
      const k = 1 - (t - tt) / RIBBON_LIFE;
      const tw = Math.sin(tt * 26);
      const w = 3.2 * clamp(k) * Math.abs(tw) + 0.4;
      const face = tw > 0;
      const x = pa.x + dx * u;
      const y = pa.y + dy * u;
      const nSteps = Math.max(1, Math.round(w * 2));
      for (let s = -nSteps; s <= nSteps; s += 1) {
        const off = (s / nSteps) * w;
        const edge = Math.abs(off) > w - 0.8;
        const color = face ? (edge ? PURPLE[6] : k > 0.6 ? PURPLE[5] : PURPLE[4]) : edge ? PURPLE[4] : PURPLE[2];
        px(ctx, x + nx * off, y + ny * off, color, k > 0.35 ? 1 : k / 0.35);
      }
    }
    if (i % 3 === 0) glowPx(ctx, pb.x, pb.y, 6, PURPLE[4], 0.22 * clamp(1 - (t - b.te) / RIBBON_LIFE));
  }
  // motes shed along the weave, frozen at their emission times
  for (const mote of shedMotesOf(anchors, S, facing)) {
    const age = t - mote.te;
    if (age < 0 || age > mote.life) continue;
    const u = age / mote.life;
    const q = project({ x: mote.world.x, y: mote.world.y, z: mote.world.z + mote.rise * age });
    px(ctx, q.x, q.y, u < 0.5 ? PURPLE[6] : PURPLE[4], 1 - u);
  }
}

// ---- drawing: the flying orb --------------------------------------------------------------------

function drawOrb(ctx, project, t, anchors, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = flightAt(anchors, t, facing);
  if (!f) return;
  const p = project(f.world);
  const angle = screenHeading(project, anchors, t, facing) ?? 0;
  const spin = t * 14;
  const r = 1 + 3 * ease.outBack(clamp(seg(t, CHARGE, CHARGE + 0.12)));
  disc(ctx, p.x, p.y, r + 1.4, PURPLE[3], 0.9);
  disc(ctx, p.x, p.y, r + 0.4, PURPLE[5], 0.95);
  disc(ctx, p.x - 0.4, p.y - 0.4, r * 0.55, PURPLE[6], 1);
  // the white heart trails a little behind the projected heading (it is a comet, not a ball)
  px(ctx, p.x - Math.cos(angle) * 0.6, p.y - Math.sin(angle) * 0.6, WHITE, 1);
  for (let i = 0; i < 3; i += 1) {
    const a = spin + (i * TAU) / 3;
    px(ctx, p.x + Math.cos(a) * (r + 3), p.y + Math.sin(a) * (r + 3) * 0.6, i ? PURPLE[6] : WHITE, 0.9);
  }
  glowPx(ctx, p.x, p.y, 20, PURPLE[4], 0.5);
  glowPx(ctx, p.x, p.y, 8, PURPLE[6], 0.4);
  sparkle(ctx, p.x, p.y, 2, WHITE, PURPLE[5], 0.8);
  const fr = Math.floor(t * 30);
  for (let i = 0; i < 2; i += 1) {
    if (rand(S, fr, i + 71) > 0.55) continue;
    const a = rand(S, i, 72) * TAU;
    px(ctx, p.x + Math.cos(a) * (r + 1 + rand(S, i, 73) * 4), p.y + Math.sin(a) * (r + 1 + rand(S, i, 73) * 4) * 0.8, PURPLE[5], 0.7);
  }
}

function drawShadow(ctx, project, t, anchors, facing, seed) {
  const f = flightAt(anchors, t, facing);
  if (!f) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const shrink = clamp(1 - f.world.z / 140, 0.3, 1);
  groundDisc(ctx, project, f.ground, 2 + 4.4 * shrink, {
    step: 1,
    alphaAt: (u) => (0.26 + 0.16 * shrink) * (1 - u * 0.6),
    colorAt: () => "#0b0a10",
  });
  groundDisc(ctx, project, f.ground, 6 + 4 * shrink, {
    step: 2,
    alphaAt: (u) => 0.08 * shrink * (1 - u),
    colorAt: () => PURPLE[2],
  });
  for (let i = 0; i < 2; i += 1) {
    if (rand(S, i, Math.floor(t * 30) + 81) > 0.5) continue;
    const a = rand(S, i, 82) * TAU;
    const d = 2 + rand(S, i, 83) * 4;
    const q = project({ x: f.ground.x + Math.cos(a) * d, y: f.ground.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, PURPLE[3], 0.4);
  }
}

// ---- drawing: burst + aftermath -----------------------------------------------------------------

function drawBurst(ctx, project, t, anchors, seed) {
  const { age, q } = burstStateAt(t);
  if (!(age >= 0) || q >= 1) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const p = project(anchors.hit);
  const e = clamp(q);
  // radial star flare: rays opening out and fading (upstream flare() for e < 0.5, q < 0.5)
  if (e < 0.5) {
    const rays = 12;
    const open = 1 - e * 2;
    for (let i = 0; i < rays; i += 1) {
      const a = (i / rays) * TAU + (i % 2 ? Math.PI / rays : 0);
      const inner = 2 + 2 * (1 - open);
      const len = 2 + 26 * Math.pow(open, 1.2);
      const x0 = p.x + Math.cos(a) * inner;
      const y0 = p.y + Math.sin(a) * inner * 0.85;
      const x1 = p.x + Math.cos(a) * (inner + len);
      const y1 = p.y + Math.sin(a) * (inner + len) * 0.85;
      const c = i % 3 === 0 ? WHITE : e < 0.2 ? PURPLE[6] : PURPLE[5];
      linePx(ctx, x0, y0, x1, y1, c, (1 - e * 2) * 0.9);
      if (i % 2 === 0) sparkle(ctx, x1, y1, 1, WHITE, PURPLE[5], (1 - e * 2) * 0.7);
    }
  }
  if (e < 0.12) disc(ctx, p.x, p.y, 6 * (1 - e / 0.12) + 1, WHITE, 1);
  // expanding ring
  const rr = 4 + 20 * ease.outCubic(e);
  ellipseRing(ctx, p.x, p.y, rr, rr * 0.78, e < 0.3 ? PURPLE[6] : PURPLE[5], Math.min(1, (1 - e) * 1.5));
  // spark fan
  for (const spark of sparksOf(anchors, S)) {
    if (age > spark.life) continue;
    const u = age / spark.life;
    const off = spark.screenAt(age);
    px(ctx, p.x + off.x, p.y + off.y, u < 0.5 ? spark.color : PURPLE[4], 1 - u * u);
  }
  // thrown motes / stars
  for (const mote of motesOf(anchors, S)) {
    const a = age - mote.delay;
    if (a < 0 || a > mote.life) continue;
    const u = a / mote.life;
    const wp = { x: mote.x + mote.drift.x * a, y: mote.y + mote.drift.y * a, z: mote.z + a * 3 };
    const q2 = project(wp);
    px(ctx, q2.x, q2.y, mote.color, 1 - u);
    if (u < 0.4) glowPx(ctx, q2.x, q2.y, 3, PURPLE[4], 0.2 * (1 - u));
  }
  sparkle(ctx, p.x, p.y, 3, WHITE, PURPLE[6], 1 - e);
}

function drawAftermath(ctx, project, t, anchors, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const u = seg(t, HIT, DURATION);
  // drifting stars with a little gravity: the last embers keep the final frame alive
  for (const star of starsOf(anchors, S)) {
    const a = age - star.delay;
    if (a < 0 || a > star.life) continue;
    const k = a / star.life;
    const fade = (1 - k) * (0.55 + 0.45 * (1 - u));
    const wp = star.worldAt(a);
    const q = project({ x: wp.x, y: wp.y, z: Math.max(0, wp.z) });
    px(ctx, q.x, q.y, k < 0.4 ? star.color : PURPLE[4], fade);
    if (k < 0.35) px(ctx, q.x, q.y - 1, PURPLE[5], fade * 0.6);
  }
  // slow cooling light on the target feet (keeps painting until the very last frame)
  if (t < DURATION) {
    const fade = 0.1 + 0.35 * (1 - u) * (1 - u);
    for (let i = 0; i < 5; i += 1) {
      const a = rand(S, i, Math.floor(t * 30) + 91);
      if (a > 0.55) continue;
      const ang = rand(S, i, 92) * TAU;
      const d = 2 + rand(S, i, 93) * (6 + 12 * (1 - u));
      const q = project({ x: anchors.targetFeet.x + Math.cos(ang) * d, y: anchors.targetFeet.y + Math.sin(ang) * d, z: 1 + rand(S, i, 94) * 4 * (1 - u) });
      px(ctx, q.x, q.y, i % 2 ? PURPLE[4] : PURPLE[3], fade * (0.5 + 0.5 * (1 - u)));
    }
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the end of the timeline clears by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = options.facing ?? { x: 1, y: 0 };
  const resolveAnchor = options.resolveAnchor;

  const anchors = castAnchors(resolveAnchor, facing);
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  if (time < CHARGE + 0.04) {
    const feet = chargeFeet(resolveAnchor, time, facing);
    items.push({
      id: "magic-charge-pool",
      layer: "ground",
      groundPoint: { x: feet.x, y: feet.y },
      casterFeetWorld: feet,
      draw(ctx, project) {
        drawChargePool(ctx, project, time, feet, seed);
      },
    });
  }
  if (time >= HIT) {
    items.push({
      id: "magic-hit-glow",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      feetWorld: anchors.targetFeet,
      draw(ctx, project) {
        const u = seg(time, HIT, DURATION);
        groundDisc(ctx, project, anchors.targetFeet, 8 + 14 * ease.outCubic(clamp((time - HIT) / 0.12)), {
          step: 2,
          alphaAt: (v) => (0.24 * (1 - v) * (1 - u) * (1 - u) + 0.04) * (1 - 0.5 * v),
          colorAt: (v, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 101) > 0.62 ? PURPLE[4] : PURPLE[3]),
        });
        groundRing(ctx, project, anchors.targetFeet, { radius: 10 + 26 * ease.outCubic(clamp((time - HIT) / 0.45)), color: PURPLE[4], alpha: (1 - clamp((time - HIT) / 0.45)) * 0.6 });
      },
    });
  }

  // ---- world layer: charge ----------------------------------------------------------------------
  if (time < CHARGE) {
    const hand = chargeHand(resolveAnchor, time, facing);
    items.push({
      id: "magic-charge",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      handWorld: hand,
      actor: "caster",
      relativeOrder: 1, // the gathered light is in front of the casting hand
      draw(ctx, project) {
        drawCharge(ctx, project, time, hand, seed);
      },
    });
  }
  if (time >= CHARGE && time < CHARGE + 0.08) {
    const hand = chargeHand(resolveAnchor, time, facing);
    items.push({
      id: "magic-charge-flash",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      handWorld: hand,
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        const age = time - CHARGE;
        if (age < 0) return;
        const k = 1 - clamp(age / 0.08);
        const p = project(anchors.launch);
        sparkle(ctx, p.x, p.y, Math.round(1 + 4 * k), WHITE, PURPLE[6], k);
        glowPx(ctx, p.x, p.y, 10 + 8 * k, PURPLE[4], 0.4 * k);
      },
    });
  }

  // ---- world layer: flight (ribbon first so it stays behind the orb) -----------------------------
  if (time >= CHARGE && time < HIT + RIBBON_LIFE) {
    const f = flightAt(anchors, Math.min(time, HIT), facing);
    items.push({
      id: "magic-ribbon",
      layer: "world",
      groundPoint: f ? f.ground : { x: anchors.hit.x, y: anchors.hit.y },
      launchWorld: anchors.launch,
      hitWorld: anchors.hit,
      draw(ctx, project) {
        drawRibbon(ctx, project, time, anchors, seed, facing);
      },
    });
  }
  if (time >= CHARGE && time < HIT) {
    const f = flightAt(anchors, time, facing);
    items.push({
      id: "magic-orb",
      layer: "world",
      groundPoint: f.ground,
      bodyWorld: f.world,
      progress: f.p,
      launchWorld: anchors.launch,
      hitWorld: anchors.hit,
      draw(ctx, project) {
        drawShadow(ctx, project, time, anchors, facing, seed);
        drawOrb(ctx, project, time, anchors, facing, seed);
      },
    });
  }

  // ---- world layer: burst + aftermath -----------------------------------------------------------
  if (time >= HIT) {
    const ground = { x: anchors.targetFeet.x, y: anchors.targetFeet.y };
    if (time < HIT + BURST_LIFE) {
      items.push({
        id: "magic-burst",
        layer: "world",
        groundPoint: ground,
        hitWorld: anchors.hit,
        feetWorld: anchors.targetFeet,
        actor: "target",
        relativeOrder: 1, // the burst wraps in front of the target sprite
        draw(ctx, project) {
          drawBurst(ctx, project, time, anchors, seed);
        },
      });
    }
    items.push({
      id: "magic-aftermath",
      layer: "world",
      groundPoint: ground,
      hitWorld: anchors.hit,
      feetWorld: anchors.targetFeet,
      draw(ctx, project) {
        drawAftermath(ctx, project, time, anchors, seed);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx projectiles/magic-missile, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "ground",
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    charge: CHARGE,
    fly: FLY,
    hitT: HIT,
    burstLife: BURST_LIFE,
    ribbonLife: RIBBON_LIFE,
    ribbonStep: RIBBON_STEP,
    bulge: BULGE,
    weaveLat: WEAVE_LAT,
    weaveZ: WEAVE_Z,
    chargeRadius: CHARGE_RADIUS,
    starCount: STAR_COUNT,
    moteCount: MOTE_COUNT,
    sparkCount: SPARK_COUNT,
  }),
  palettes,
  castAnchors,
  chargeHand,
  chargeFeet,
  shotDirection,
  flightAt,
  phaseAt,
  screenHeading,
  ribbonAt,
  shedMotesOf,
  starsOf,
  motesOf,
  sparksOf,
  burstStateAt,
  stateAt,
});