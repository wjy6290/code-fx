// Sample — pixelfx moves/rocket-launcher, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/moves/rocket-launcher.js` at 5294518c (vendored byte-identically, MIT; see
// ../vendor/pixelfx/PROVENANCE.md), plus its children projectiles/muzzle-shotgun, projectiles/rocket and
// explosions/small-explosion. Beats kept exactly: the launcher fires at 0.6 s (muzzle flash + a kick that shoves
// the caster back along the floor), the rocket flies for 0.56 s (its jet and smoke trail hanging in the air) and
// the target goes up at 1.16 s. Upstream runs 6.56 s; the four-second cooling tail is compressed into the remaining
// 2.04 s (duration 3.2 s) without touching the fire/hit beats.
//
// Oblique rebuild:
//   * the shot is captured at fixed times once: launch = `resolveAnchor("caster","hand",0.6)`, impact =
//     `resolveAnchor("target","hit",1.16)` and scorch/feet = `resolveAnchor("target","feet",1.16)`. The flight, the
//     muzzle flash and the whole blast rebuild from those anchors on any frame, so a caster who keeps sliding back
//     cannot bend a rocket already in the air;
//   * the caster's recoil is authored in `scene.caster.moveAt(t, { facing })`: the body slides 6 world units along
//     -facing over ~0.16 s starting on the fire beat (the captured launch hand is the pre-kick hand), then walks
//     back to the start over the aftermath, which is what the shipped scene host animates;
//   * the rocket's ground point lerps launch -> impact while z gets its own upward arc (the upstream rocket
//     "crawls out" then accelerates: u = p^1.35), the body is an oriented sprite rotated to the *projected*
//     heading, and the smoke is emitted at fixed flight times at the world point it was shed at, so earlier puffs
//     never move;
//   * the blast is a full layered hit on the target: white flash, fire rings, 3D fire puffs cooling to smoke, a
//     rising smoke column, sparks, rocks (gravity + bounce) and burning brands, a ground shock ring and a scorch
//     that keeps cooling until the very last frame; the tail is kept alive by embers + the scorch.

import { TAU, clamp, ease, fitPalette, lerp, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, seg, shade, smooth } from "../lib/math.mjs";
import {
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  orientedSprite,
  projectWorld,
  px,
  sparkle,
  style,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/moves/rocket-launcher.js";

export const id = "rocket-launcher";
export const name = "火箭筒";
export const referenceEffectId = "pixelfx:moves/rocket-launcher";
export const duration = 3.2;
export const loop = false;
export const defaultSeed = 5;
export const description =
  "保留上游 0.6s 发射 / 0.56s 火箭飞行 / 1.16s 命中节拍：枪口焰 + 后坐力沿 -facing 后退 6 世界单位、喷焰浓烟尾迹固定在空中、" +
  "命中 target.hit 后大爆炸/烟柱/碎片/焦痕；压缩尾段（上游 6.56s → 3.2s，节拍不变）。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "蹲姿举筒（瞄准）" },
  { t: 0.6, label: "发射（取手部挂点）" },
  { t: 0.9, label: "火箭飞行中段" },
  { t: 1.16, label: "命中（取受击点）" },
  { t: 1.45, label: "火球 / 烟柱" },
  { t: 2.2, label: "碎石落定 / 焦痕" },
  { t: 3.0, label: "余烬冷却" },
]);

// ---- timeline (seconds) -------------------------------------------------------------------------
const DURATION = 3.2;
const FIRE = 0.6; // upstream fire beat
const FLY = 0.56; // upstream flight time
const HIT = 1.16; // upstream impact beat (0.6 + 0.56, written out so the fixed hit frame is exact)
const END = DURATION;
const ARC = 26; // world-z height of the flight arc
const RECOIL = 6; // world units the caster slides back along -facing
const TRAIL_STEP = 0.04; // fixed emission interval: emitted puffs never move
const TRAIL_LIFE = 1.15;
const AIM_FROM = 0.12;

// ---- palettes (the upstream defaults, resampled to this rebuild's ramps) -------------------------
const REF_FIRE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#4a1712", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const FIRE_RAMP = fitPalette(REF_FIRE, 8);
const SMOKE = fitPalette(["#26222e", "#3d3846", "#5a5463", "#7e7887", "#a7a1ad", "#d0cad2"], 6);
const METAL = fitPalette(["#0f0d16", "#25243a", "#3e4058", "#61667f", "#8e97b0", "#c4cce0"], 6);
const PAINT = fitPalette(["#3a0d14", "#7c1a22", "#bd2f2c", "#ec5a45", "#ff9b7e"], 5);
const STONE_BASE = original.meta.options?.stone ?? "#4a3f69";
const STONE = Object.freeze({
  light: mixHex(shade(STONE_BASE, 1.35), "#ffffff", 0.08),
  body: STONE_BASE,
  shade: shade(STONE_BASE, 0.64),
  dust: mixHex(shade(STONE_BASE, 1.2), "#968c96", 0.3),
});

// The reference scene's built-in feet (same constants as work/oblique/scene/layout.mjs ACTORS).
const CASTER_BASE = Object.freeze({ x: -70, y: 34 });
const TARGET_BASE = Object.freeze({ x: 82, y: -30 });
const AWAY_LEN = Math.hypot(TARGET_BASE.x - CASTER_BASE.x, TARGET_BASE.y - CASTER_BASE.y);
const AWAY = Object.freeze({
  x: (TARGET_BASE.x - CASTER_BASE.x) / AWAY_LEN,
  y: (TARGET_BASE.y - CASTER_BASE.y) / AWAY_LEN,
});

// ---- rocket sprite (local +x = heading; a compact version of the upstream steel rocket) ----------
const ROCKET_PIXELS = (() => {
  const list = [];
  const push = (x, y, color) => list.push([x, y, color, 1]);
  for (let x = -8; x <= 5; x += 1) {
    for (let y = -2; y <= 2; y += 1) {
      const edge = Math.abs(y) === 2;
      push(x, y, edge ? (y < 0 ? METAL[4] : METAL[1]) : y < 0 ? METAL[3] : METAL[2]);
    }
    push(x, -3, METAL[3]);
    push(x, 3, METAL[0]);
  }
  for (let x = 6; x <= 12; x += 1) {
    const h = Math.max(0, 2 - Math.floor((x - 6) / 2));
    for (let y = -h; y <= h; y += 1) push(x, y, y < 0 ? PAINT[3] : y > 0 ? PAINT[1] : PAINT[2]);
  }
  // swept fins
  for (let x = -8; x <= -5; x += 1) {
    push(x, -4, x > -8 ? METAL[2] : METAL[3]);
    push(x, 4, x > -6 ? METAL[1] : METAL[0]);
  }
  // bell + glowing lip
  for (let y = -2; y <= 2; y += 1) push(-9, y, METAL[0]);
  push(-9, -3, METAL[0]);
  push(-9, 3, METAL[0]);
  return list;
})();

// ---- anchors (captured at the fixed fire / impact times) -----------------------------------------

const fallbackLaunch = (facing) => ({ x: facing.x * 8, y: facing.y * 8, z: 16 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 12 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });
const fallbackCasterFeet = () => ({ x: 0, y: 0, z: 0 });

/**
 * Everything the shot commits to, queried at the fixed fire/impact times: the hand the rocket leaves, the target's
 * hit point, the target's feet (scorch / shock ring) and the caster's feet at the fire beat (recoil dust).
 */
export function castAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  return {
    launch: anchorOf(resolveAnchor, "caster", "hand", FIRE, fallbackLaunch(f)),
    hit: anchorOf(resolveAnchor, "target", "hit", HIT, fallbackHit(f)),
    targetFeet: anchorOf(resolveAnchor, "target", "feet", HIT, fallbackFeet(f)),
    casterFeet: anchorOf(resolveAnchor, "caster", "feet", FIRE, fallbackCasterFeet()),
  };
}

/** World position of the rocket at t (null outside the flight): launch -> impact with an upward arc. */
export function flightAt(anchors, t) {
  if (!(t >= FIRE && t <= HIT)) return null;
  const p = seg(t, FIRE, HIT);
  const u = Math.pow(p, 1.35); // the upstream rocket crawls out of the tube then accelerates
  const world = {
    x: lerp(anchors.launch.x, anchors.hit.x, u),
    y: lerp(anchors.launch.y, anchors.hit.y, u),
    z: lerp(anchors.launch.z, anchors.hit.z, u) + ARC * Math.sin(Math.PI * p),
  };
  return { p, u, world, ground: { x: world.x, y: world.y } };
}

/** The extra height the arc adds over the straight launch -> impact line at t (0 outside, ARC at the apex). */
export function arcAt(anchors, t) {
  if (!(t >= FIRE && t <= HIT)) return 0;
  const p = seg(t, FIRE, HIT);
  return ARC * Math.sin(Math.PI * p);
}

/** Screen-space heading of the rocket (the projected flight direction), or null outside the flight. */
export function screenHeading(project, anchors, t) {
  if (!(t >= FIRE && t < HIT)) return null;
  const a = projectWorld(project, flightAt(anchors, t).world);
  const b = projectWorld(project, flightAt(anchors, Math.min(HIT, t + 0.02)).world);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) < 1e-6) return Math.atan2(0, 1);
  return Math.atan2(dy, dx);
}

// ---- smoke trail: emitted at fixed times, frozen in world space ----------------------------------

const TRAIL_COUNT = Math.floor(FLY / TRAIL_STEP) + 1;

/**
 * The puffs shed up to t, in world space. Every entry's `world` is a function of its own emission time and the
 * seed only — a later frame returns the exact same coordinates for every puff already shed.
 */
export function trailAt(t, anchors, seed = defaultSeed, facing = { x: 1, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const until = Math.min(Math.max(t, FIRE), HIT);
  const out = [];
  for (let i = 0; i < TRAIL_COUNT; i += 1) {
    const te = FIRE + i * TRAIL_STEP;
    if (te > until + 1e-9) break;
    const flight = flightAt(anchors, te);
    if (!flight) continue;
    out.push({
      i,
      te,
      world: {
        x: flight.world.x + randRange(S, i, 1, -1.2, 1.2),
        y: flight.world.y + randRange(S, i, 2, -1.2, 1.2),
        z: Math.max(0, flight.world.z - 2.1 + randRange(S, i, 3, -0.9, 0.9)),
      },
      // the hot gas streams back along -facing (the puffs swell and cool with age, drawn from the world point)
      drift: {
        x: -f.x * randRange(S, i, 4, 0.4, 2.4),
        y: -f.y * randRange(S, i, 4, 0.4, 2.4),
      },
    });
  }
  return out;
}

// ---- caster recoil + target push (scene movement) ------------------------------------------------

/** 0 at the fire beat, 1 after the 0.16 s kick, then back to 0 over the collected aftermath. */
export function recoilProgress(t) {
  const time = Number.isFinite(t) ? t : 0;
  if (!(time > FIRE)) return 0;
  if (time < FIRE + 0.16) return ease.outCubic((time - FIRE) / 0.16);
  if (time < 2.3) return 1;
  if (time < 2.95) return 1 - ease.inOutCubic((time - 2.3) / 0.65);
  return 0;
}

/** The caster slides back 6 world units along -facing on the fire beat, then walks back to the start. */
export function casterMoveAt(t, context = {}) {
  const f = normalizeFacing(context.facing ?? { x: 1, y: 0 });
  const back = -recoilProgress(t) * RECOIL;
  return { x: CASTER_BASE.x + f.x * back, y: CASTER_BASE.y + f.y * back, z: 0 };
}

/** The target is shoved 5.2 world units away from the blast on the impact beat, then settles. */
export function targetMoveAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  const age = time - HIT;
  if (age <= 0) return { x: TARGET_BASE.x, y: TARGET_BASE.y, z: 0 };
  const k = Math.min(1, age / 0.08) * Math.exp(-age / 0.75);
  return { x: TARGET_BASE.x + AWAY.x * 5.2 * k, y: TARGET_BASE.y + AWAY.y * 5.2 * k, z: 0 };
}

/** Scene declaration: the caster's facing-relative recoil and the target's post-blast push. */
export const scene = Object.freeze({
  caster: Object.freeze({ moveAt: casterMoveAt }),
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- stage / telemetry ---------------------------------------------------------------------------

export function stageAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, END);
  if (time < FIRE) return "aim";
  if (time < FIRE + 0.2) return "launch";
  if (time < HIT) return "flight";
  if (time < HIT + 0.14) return "impact";
  return "aftermath";
}

/** Pure telemetry: committed anchors, rocket/trail state and the blast age at t. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, END);
  const anchors = castAnchors(resolveAnchor, facing);
  const flight = flightAt(anchors, time);
  return {
    t: time,
    stage: stageAt(time),
    anchors,
    recoil: recoilProgress(time),
    casterFeet: casterMoveAt(time, { facing }),
    targetFeet: targetMoveAt(time),
    flight,
    arc: arcAt(anchors, time),
    trail: trailAt(time, anchors, seed, facing),
    blast: time >= HIT ? { world: anchors.hit, groundPoint: anchors.targetFeet, age: time - HIT } : null,
    scorchGroundPoint: time >= HIT ? anchors.targetFeet : null,
  };
}

// ---- closed-form debris (rocks/brands: real gravity, one bounce, then z = 0 forever) -------------

/** A world-space ballistic body with a real height z(t) and exactly one floor bounce. */
export function ballistic({ spawnT, x0, y0, vx, vy, vz, z0 = 0, g = 340, bounce = 0 }) {
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * g * Math.max(0, z0))) / g;
  const vz2 = bounce > 0 ? bounce * (vz - g * tg1) * -1 : 0;
  const tg2 = bounce > 0 ? (2 * vz2) / g : 0;
  const landT = spawnT + tg1 + tg2;
  const p1 = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: p1.x + vx * tg2, y: p1.y + vy * tg2 };
  return {
    spawnT,
    x0,
    y0,
    z0,
    vx,
    vy,
    vz,
    g,
    tg1,
    tg2,
    landT,
    peakZ: z0 + (vz * vz) / (2 * g),
    rest,
    zAt(t) {
      const age = t - spawnT;
      if (age <= 0) return z0;
      if (age <= tg1) return Math.max(0, z0 + vz * age - 0.5 * g * age * age);
      if (age <= tg1 + tg2) {
        const a = age - tg1;
        return Math.max(0, vz2 * a - 0.5 * g * a * a);
      }
      return 0;
    },
    groundAt(t) {
      const age = t - spawnT;
      if (age <= 0) return { x: x0, y: y0 };
      if (age <= tg1) return { x: x0 + vx * age, y: y0 + vy * age };
      if (age <= tg1 + tg2) {
        const a = age - tg1;
        return { x: p1.x + vx * a, y: p1.y + vy * a };
      }
      return { ...rest };
    },
  };
}

/** Rocks thrown out by the blast: they arc up and come back down (with a bounce) around the hit point. */
export function rocksFor(anchors, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const fa = Math.atan2(f.y, f.x);
  return Array.from({ length: 16 }, (_, i) => {
    const big = i < 6;
    const a = fa + randRange(S, i, 61, -2.4, 2.4);
    const speed = randRange(S, i, 62, 16, 52);
    return {
      i,
      big,
      size: big ? 3 : 2,
      color: rand(S, i, 63) > 0.5 ? STONE.light : STONE.body,
      heat: rand(S, i, 64) > 0.55 ? randRange(S, i, 65, 0.4, 1) : 0,
      ...ballistic({
        spawnT: HIT + randRange(S, i, 66, 0, 0.03),
        x0: anchors.hit.x + Math.cos(a) * randRange(S, i, 67, 1, 5),
        y0: anchors.hit.y + Math.sin(a) * randRange(S, i, 67, 1, 5),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        vz: big ? randRange(S, i, 68, 120, 180) : randRange(S, i, 69, 150, 230),
        z0: randRange(S, i, 70, 1, 3),
        bounce: big ? 0.3 : 0.16,
        g: 340,
      }),
    };
  });
}

/** Rocks from the sample's public debug view (resolves the anchors itself). */
export function rocksOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  return rocksFor(castAnchors(resolveAnchor, facing), facing, seed);
}

/** Burning brands thrown out by the blast: they land and keep a small flame burning. */
export function brandsFor(anchors, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const fa = Math.atan2(f.y, f.x);
  return Array.from({ length: 6 }, (_, i) => {
    const a = fa + Math.PI * 0.8 + randRange(S, i, 81, -0.9, 0.9) + (i - 2.5) * 0.4;
    return {
      i,
      size: 1 + (i % 2),
      ...ballistic({
        spawnT: HIT + randRange(S, i, 82, 0, 0.02),
        x0: anchors.hit.x + Math.cos(a) * randRange(S, i, 83, 1, 4),
        y0: anchors.hit.y + Math.sin(a) * randRange(S, i, 83, 1, 4),
        vx: Math.cos(a) * randRange(S, i, 84, 26, 52),
        vy: Math.sin(a) * randRange(S, i, 84, 26, 52),
        vz: randRange(S, i, 85, 100, 170),
        z0: randRange(S, i, 86, 1, 3),
        bounce: 0.22,
        g: 340,
      }),
    };
  });
}

/** Brands from the sample's public debug view (resolves the anchors itself). */
export function brandsOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  return brandsFor(castAnchors(resolveAnchor, facing), facing, seed);
}

// ---- drawing: aim / muzzle flash / recoil dust ---------------------------------------------------

function drawAim(ctx, project, t, hand, hit, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const a = projectWorld(project, hand);
  const b = projectWorld(project, hit);
  const k = clamp(seg(t, AIM_FROM, FIRE));
  const dots = 26;
  for (let i = 0; i < dots; i += 1) {
    const u = i / dots;
    const x = lerp(a.x, b.x, u);
    const y = lerp(a.y, b.y, u);
    const blink = 0.25 + 0.35 * Math.sin(t * 10 - i * 0.7);
    if (rand(S, i, 801) > 0.35 + 0.4 * k) continue;
    px(ctx, x, y, FIRE_RAMP[5], (0.16 + 0.2 * k) * blink);
  }
  glowPx(ctx, a.x, a.y, 5 + 3 * k, FIRE_RAMP[4], 0.2 + 0.2 * k);
  px(ctx, a.x, a.y, FIRE_RAMP[7], 0.6 + 0.3 * k);
  // a faint range ring on the floor under the target hit
  const g = projectWorld(project, { x: hit.x, y: hit.y, z: 0 });
  groundRing(ctx, project, { x: hit.x, y: hit.y }, { radius: 6 + 2 * Math.sin(t * 6), color: FIRE_RAMP[3], alpha: 0.16 + 0.14 * k });
  px(ctx, g.x, g.y, FIRE_RAMP[5], 0.35);
}

function drawMuzzleFlash(ctx, project, age, launch, heading, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, launch);
  const pop = 1 - clamp(age / 0.11);
  if (pop <= 0.02) return;
  glowPx(ctx, p.x, p.y, 16 + 20 * pop, FIRE_RAMP[4], 0.6 * pop);
  glowPx(ctx, p.x, p.y, 6 + 8 * pop, "#ffffff", 0.7 * pop);
  // wide ragged fan of flame lobes (the upstream shotgun muzzle)
  const lobes = 11;
  for (let i = 0; i < lobes; i += 1) {
    const spread = (i / (lobes - 1) - 0.5) * 1.15;
    const a = heading + spread;
    const L = (10 + rand(S, i * 3, 811) * 13) * (0.7 + 0.3 * pop);
    for (let d = 0; d <= L; d += 1) {
      const u = d / L;
      const x = p.x + Math.cos(a) * d;
      const y = p.y + Math.sin(a) * d * 0.8;
      const color = u < 0.25 ? "#ffffff" : u < 0.6 ? FIRE_RAMP[6] : u < 0.85 ? FIRE_RAMP[4] : FIRE_RAMP[2];
      px(ctx, x, y, color, pop * (1 - u * 0.55));
      if (u < 0.4) px(ctx, x, y + 1, FIRE_RAMP[3], pop * 0.5);
    }
  }
  // sparks spat down the cone
  for (let i = 0; i < 10; i += 1) {
    const a = heading + randRange(S, i, 812, -0.55, 0.55);
    const sp = randRange(S, i, 813, 80, 220);
    const x = p.x + Math.cos(a) * sp * age;
    const y = p.y + Math.sin(a) * sp * age + 220 * age * age;
    px(ctx, x, y, i % 2 ? FIRE_RAMP[7] : FIRE_RAMP[5], 1 - clamp(age / 0.16));
  }
  // heavy smoke shoved forward
  for (let i = 0; i < 8; i += 1) {
    const drift = 16 * age;
    const a = heading + randRange(S, i, 814, -0.4, 0.4);
    const x = p.x + Math.cos(a) * (8 + drift * (0.6 + rand(S, i, 815)));
    const y = p.y + Math.sin(a) * (8 + drift * 0.4) - 16 * age + randRange(S, i, 816, -2, 2);
    px(ctx, x, y, i < 3 ? SMOKE[1] : SMOKE[2], (1 - clamp(age / 0.3)) * 0.5);
  }
}

function drawRecoilDust(ctx, project, t, anchors, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - FIRE;
  if (age < 0 || age > 0.85) return;
  const f = normalizeFacing(facing);
  const u = clamp(age / 0.85);
  const grow = ease.outCubic(clamp(age / 0.12));
  const center = { x: anchors.casterFeet.x - f.x * 2.5, y: anchors.casterFeet.y - f.y * 2.5 };
  groundDisc(ctx, project, center, 4 + 15 * grow, {
    step: 2,
    alphaAt: (d) => (0.45 - 0.32 * d) * (1 - u),
    colorAt: (d, wx, wy) => (rand(S, Math.round(wx) * 7 + 13, Math.round(wy), 821) > 0.55 ? STONE.dust : "#8a8496"),
  });
  groundRing(ctx, project, center, { radius: 5 + 18 * grow, color: "#b2acb8", alpha: (1 - u) * 0.35 });
  // dust kicked up behind the boots
  for (let i = 0; i < 9; i += 1) {
    const life = randRange(S, i, 822, 0.3, 0.8);
    if (age > life) continue;
    const k = age / life;
    const side = randRange(S, i, 823, -1.4, 1.4);
    const right = { x: -f.y, y: f.x };
    const dist = (2 + 12 * ease.outCubic(k)) * (0.5 + rand(S, i, 824));
    const wp = {
      x: center.x - f.x * dist + right.x * side * 3,
      y: center.y - f.y * dist + right.y * side * 3,
      z: 1 + 10 * k * (0.5 + rand(S, i, 825)),
    };
    const q = projectWorld(project, wp);
    px(ctx, q.x, q.y, i % 3 ? STONE.dust : "#b2acb8", (1 - k) * 0.55);
  }
}

// ---- drawing: the rocket, its jet and its trail ---------------------------------------------------

const JET_LEN = 15;

function drawRocket(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const flight = flightAt(anchors, t);
  if (!flight) return;
  const p = projectWorld(project, flight.world);
  const angle = screenHeading(project, anchors, t) ?? 0;
  const cx = Math.cos(angle);
  const cy = Math.sin(angle);
  const fr = Math.floor(t * 30);
  // the jet: a flickering cone behind the bell, white-hot at the nozzle
  const J = JET_LEN * (0.85 + 0.3 * rand(S, fr, 831));
  for (let d = 0; d <= J; d += 0.5) {
    const u = d / J;
    const color = u < 0.18 ? "#ffffff" : u < 0.42 ? FIRE_RAMP[7] : u < 0.7 ? FIRE_RAMP[5] : FIRE_RAMP[3];
    px(ctx, p.x - cx * (8 + d), p.y - cy * (8 + d), color, 1 - u * 0.5);
    if (u < 0.55) px(ctx, p.x - cx * (8 + d) - cy * 0.8, p.y - cy * (8 + d) + cx * 0.8, FIRE_RAMP[5], 0.7 * (1 - u));
  }
  glowPx(ctx, p.x - cx * 10, p.y - cy * 10, 11, FIRE_RAMP[4], 0.45);
  glowPx(ctx, p.x - cx * 8, p.y - cy * 8, 5, "#ffffff", 0.5);
  orientedSprite(ctx, p.x, p.y, angle, ROCKET_PIXELS, 1);
  sparkle(ctx, p.x + cx * 12, p.y + cy * 12, 1, FIRE_RAMP[7], FIRE_RAMP[5], 0.55);
}

function drawTrail(ctx, project, t, anchors, seed, facing) {
  const pts = trailAt(t, anchors, seed, facing);
  const S = sanitizeSeed(seed, defaultSeed);
  for (const point of pts) {
    const age = t - point.te;
    if (age < 0 || age > TRAIL_LIFE) continue;
    const fade = 1 - age / TRAIL_LIFE;
    const grow = Math.min(1, age / 0.22);
    const base = projectWorld(project, {
      x: point.world.x + point.drift.x * age,
      y: point.world.y + point.drift.y * age,
      z: Math.max(0.4, point.world.z + 12 * age * (0.5 + rand(S, point.i, 841))),
    });
    if (age < 0.14) {
      disc(ctx, base.x, base.y, 1.4 + 1.6 * grow, FIRE_RAMP[5], fade * 0.75);
      px(ctx, base.x, base.y, FIRE_RAMP[7], fade);
    } else {
      disc(ctx, base.x, base.y, 1.6 + 3.2 * grow, SMOKE[2], fade * 0.5);
      if (rand(S, point.i, 842) > 0.45) px(ctx, base.x - 1, base.y - 1, SMOKE[3], fade * 0.4);
      if (rand(S, point.i, 843) > 0.7) px(ctx, base.x + 1, base.y, SMOKE[1], fade * 0.4);
    }
  }
}

function drawRocketShadow(ctx, project, t, anchors) {
  const flight = flightAt(anchors, t);
  if (!flight) return;
  const shrink = clamp(1 - flight.world.z / 170, 0.35, 1);
  groundDisc(ctx, project, flight.ground, 3 + 6 * shrink, {
    step: 1,
    alphaAt: (u) => (0.3 + 0.2 * shrink) * (1 - u * 0.6),
    colorAt: () => "#0b0a10",
  });
  groundDisc(ctx, project, flight.ground, 7 + 5 * shrink, {
    step: 2,
    alphaAt: (u) => 0.1 * shrink * (1 - u),
    colorAt: () => FIRE_RAMP[2],
  });
}

// ---- drawing: the blast --------------------------------------------------------------------------

function drawBlast(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0 || age > 1.6) return;
  const c = anchors.hit;
  const p = projectWorld(project, c);
  // the white-hot hero flash
  if (age < 0.09) {
    const k = 1 - age / 0.09;
    disc(ctx, p.x, p.y, 4 + 13 * k, FIRE_RAMP[7], 0.5 + 0.5 * k);
    disc(ctx, p.x, p.y, 2 + 9 * k, "#ffffff", 0.85);
    glowPx(ctx, p.x, p.y, 20 + 22 * k, FIRE_RAMP[4], 0.5);
    glowPx(ctx, p.x, p.y, 34, FIRE_RAMP[3], 0.22);
  }
  // expanding fire rings in the camera plane, centred on the hit anchor
  const q = age / 0.36;
  if (q < 1) {
    const rr = 6 + 30 * ease.outCubic(q);
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.72, q < 0.3 ? FIRE_RAMP[7] : FIRE_RAMP[5], 1 - q);
    ellipseRing(ctx, p.x, p.y, rr * 0.78, rr * 0.56, FIRE_RAMP[3], (1 - q) * 0.8);
    if (q < 0.25) glowPx(ctx, p.x, p.y, rr + 10, FIRE_RAMP[4], 0.3 * (1 - q / 0.25));
  }
  // fire puffs thrown out in 3D (ground x/y spread, z up with gravity), cooling as they fly
  const PUFFS = 24;
  for (let i = 0; i < PUFFS; i += 1) {
    const life = randRange(S, i, 61, 0.3, 0.85);
    if (age > life) continue;
    const a = rand(S, i, 62) * TAU;
    const speed = randRange(S, i, 63, 26, 150);
    const up = randRange(S, i, 64, 14, 92);
    const u = age / life;
    const wp = {
      x: c.x + Math.cos(a) * speed * age,
      y: c.y + Math.sin(a) * speed * age * 0.8,
      z: Math.max(0.4, c.z + up * age - 150 * age * age),
    };
    const wq = projectWorld(project, wp);
    const color = u < 0.25 ? FIRE_RAMP[7] : u < 0.5 ? FIRE_RAMP[5] : u < 0.75 ? FIRE_RAMP[3] : FIRE_RAMP[1];
    px(ctx, wq.x, wq.y, color, 1 - u * 0.75);
    if (u < 0.4) glowPx(ctx, wq.x, wq.y, 4, FIRE_RAMP[4], 0.15 * (1 - u));
  }
  // sparks (fast, gravity, camera-plane)
  for (let i = 0; i < 18; i += 1) {
    const life = randRange(S, i, 71, 0.25, 0.8);
    if (age > life) continue;
    const a = rand(S, i, 72) * TAU;
    const sp = randRange(S, i, 73, 60, 180);
    const up = randRange(S, i, 74, 10, 90);
    const u = age / life;
    px(ctx, p.x + Math.cos(a) * sp * age, p.y + Math.sin(a) * sp * age * 0.72 - up * age + 220 * age * age, u < 0.4 ? FIRE_RAMP[7] : u < 0.7 ? FIRE_RAMP[5] : FIRE_RAMP[3], 1 - u * u);
  }
  // hot embers falling around the blast
  for (let i = 0; i < 10; i += 1) {
    const life = randRange(S, i, 81, 0.5, 1.4);
    if (age > life) continue;
    const a = rand(S, i, 82) * TAU;
    const sp = randRange(S, i, 83, 10, 55);
    const u = age / life;
    const wp = {
      x: c.x + Math.cos(a) * sp * age,
      y: c.y + Math.sin(a) * sp * age * 0.8,
      z: Math.max(0.5, c.z + randRange(S, i, 84, 20, 60) * age - 130 * age * age),
    };
    const wq = projectWorld(project, wp);
    px(ctx, wq.x, wq.y, u < 0.5 ? FIRE_RAMP[5] : FIRE_RAMP[2], 1 - u);
  }
}

function drawSmokeColumn(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0) return;
  const c = anchors.hit;
  // puffs boil up out of the hit point; they keep drifting until they cool into the background
  for (let i = 0; i < 14; i += 1) {
    const t0 = rand(S, i, 101) * 0.16;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(S, i, 102, 1.2, 2.0);
    if (a > life) continue;
    const u = a / life;
    const wp = {
      x: c.x + (rand(S, i, 103) - 0.5) * 18 + Math.sin(a * 1.7 + i) * 2.5,
      y: c.y + (rand(S, i, 104) - 0.5) * 12,
      z: 4 + a * randRange(S, i, 105, 16, 34),
    };
    const wq = projectWorld(project, wp);
    const color = u < 0.3 ? SMOKE[3] : u < 0.65 ? SMOKE[2] : SMOKE[1];
    disc(ctx, wq.x, wq.y, 1.6 + 3.4 * u, color, (1 - u) * 0.6);
    if (rand(S, i, Math.floor(a * 30) + 106) > 0.6) px(ctx, wq.x - 1, wq.y - 1, SMOKE[4], (1 - u) * 0.4);
  }
  // the dust column at the base of the smoke (kicked up by the blast)
  for (let i = 0; i < 8; i += 1) {
    const t0 = rand(S, i, 111) * 0.12;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(S, i, 112, 0.7, 1.3);
    if (a > life) continue;
    const u = a / life;
    const ang = rand(S, i, 113) * TAU;
    const r = 2 + a * randRange(S, i, 114, 6, 16);
    const wp = { x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r, z: 1 + a * randRange(S, i, 115, 8, 20) };
    const wq = projectWorld(project, wp);
    disc(ctx, wq.x, wq.y, 2 + 3.5 * u, STONE.dust, (1 - u) * 0.5);
  }
}

function drawShockRing(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0 || age > 0.5) return;
  const u = clamp(age / 0.5);
  const r = 4 + 72 * ease.outCubic(u);
  groundRing(ctx, project, anchors.targetFeet, { radius: r, color: FIRE_RAMP[4], alpha: (1 - u) * 0.9, thickness: 2 });
  groundRing(ctx, project, anchors.targetFeet, { radius: r * 0.82, color: FIRE_RAMP[5], alpha: (1 - u) * 0.5 });
  for (let i = 0; i < 8; i += 1) {
    if (rand(S, i, Math.floor(age * 30) + 121) > 0.5) continue;
    const a = rand(S, i, 122) * TAU;
    const d = r * (0.85 + rand(S, i, 123) * 0.2);
    const q = projectWorld(project, { x: anchors.targetFeet.x + Math.cos(a) * d, y: anchors.targetFeet.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, u < 0.4 ? FIRE_RAMP[6] : FIRE_RAMP[3], (1 - u) * 0.8);
  }
}

function drawScorch(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0) return;
  const fade = 1 - smooth(2.6, 3.46, t); // still visible at duration - 1e-3
  if (fade <= 0.02) return;
  const feet = anchors.targetFeet;
  const grow = ease.outCubic(clamp(age / 0.15));
  const radius = 8 + 22 * grow;
  groundDisc(ctx, project, feet, radius, {
    step: 2,
    alphaAt(u) {
      const rim = 1 - smooth(0.55, 1, u);
      return clamp((0.32 + 0.45 * rim) * fade);
    },
    colorAt(u, wx, wy) {
      const n = rand(S, Math.round(wx), Math.round(wy), 131);
      if (n > 0.82) return "#241f2d";
      return n > 0.45 ? "#16131c" : "#0b0a10";
    },
  });
  const heat = 1 - smooth(0.1, 1.5, age);
  if (heat > 0.02) {
    for (let i = 0; i < 10; i += 1) {
      const a = rand(S, i, 132) * TAU;
      const d = radius * Math.sqrt(rand(S, i, 133));
      const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
      px(ctx, q.x, q.y, heat > 0.55 ? FIRE_RAMP[3] : FIRE_RAMP[2], heat * (0.45 + 0.5 * rand(S, i, 134)) * fade);
    }
  }
}

function drawEmbers(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0) return;
  const u = clamp(age / (END - HIT));
  const fade = clamp(0.3 + 0.6 * (1 - u) * (1 - u));
  const feet = anchors.targetFeet;
  const f = Math.floor(t * 30);
  for (let i = 0; i < 7; i += 1) {
    if (rand(S, f, i + 141) > 0.5) continue;
    const a = rand(S, i, 142) * TAU;
    const d = 2 + rand(S, i, 143) * (7 + 9 * (1 - u));
    const wz = 1 + rand(S, i, 144) * 6 * (1 - u) + Math.sin(t * 2.4 + i) * 1.2;
    const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: wz });
    px(ctx, q.x, q.y, u > 0.7 ? FIRE_RAMP[2] : FIRE_RAMP[3], fade * (0.5 + 0.5 * rand(S, f, i + 145)));
  }
  const q = projectWorld(project, { x: feet.x, y: feet.y, z: 1 });
  glowPx(ctx, q.x, q.y, 6 + 8 * (1 - u), FIRE_RAMP[2], 0.1 * (1 - u) + 0.04);
}

// ---- drawing: debris -----------------------------------------------------------------------------

function drawRock(ctx, project, t, rock, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  if (t < rock.spawnT) return;
  const pos = rock.groundAt(t);
  const z = rock.zAt(t);
  const p = projectWorld(project, { x: pos.x, y: pos.y, z });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const heat = rock.heat > 0 ? clamp(rock.heat - (t - rock.spawnT) * 0.3) : 0;
  if (z > 0.5) {
    if (heat > 0.05) glowPx(ctx, X, Y, 2 + 3 * heat, FIRE_RAMP[4], 0.22 * heat);
    style(ctx, STONE.shade, 1);
    ctx.fillRect(X - rock.size + 1, Y - 1, rock.size * 2 - 1, 2);
    style(ctx, rock.color, 1);
    ctx.fillRect(X - rock.size + 1, Y - 2, Math.max(1, rock.size * 2 - 2), 1);
    if (heat > 0.3) px(ctx, X, Y - 1, FIRE_RAMP[6], 0.8 * heat);
  } else {
    style(ctx, STONE.shade, 1);
    ctx.fillRect(X - rock.size - 1, Y - 1, rock.size * 2 + 1, 2);
    style(ctx, rock.color, 0.95);
    ctx.fillRect(X - rock.size, Y - 2, rock.size * 2, 1);
    if (heat > 0.02) {
      glowPx(ctx, X, Y - 1, 2 + 3 * heat, FIRE_RAMP[4], 0.18 * heat);
      px(ctx, X, Y - 1, FIRE_RAMP[5], 0.7 * heat);
    }
  }
  if (t >= rock.landT && t < rock.landT + 0.5) {
    const age = t - rock.landT;
    const k = 1 - age / 0.5;
    for (let j = 0; j < 3; j += 1) {
      const ang = rand(S, rock.i * 5 + j, 151) * TAU;
      const r = randRange(S, rock.i * 5 + j, 152, 2, 9) * age * 2.2;
      const wq = projectWorld(project, { x: pos.x + Math.cos(ang) * r, y: pos.y + Math.sin(ang) * r, z: 1 + age * 8 });
      px(ctx, wq.x, wq.y, STONE.dust, k * 0.45);
    }
  }
}

function drawBrands(ctx, project, t, brand, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  if (t < brand.spawnT) return;
  const z = brand.zAt(t);
  const pos = brand.groundAt(t);
  if (z > 0.5) {
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    style(ctx, FIRE_RAMP[4], 1);
    ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y), 2, 2);
    style(ctx, FIRE_RAMP[6], 1);
    ctx.fillRect(Math.round(p.x), Math.round(p.y) - 1, 1, 1);
    glowPx(ctx, p.x, p.y, 5, FIRE_RAMP[4], 0.25);
    return;
  }
  const landAge = t - brand.landT;
  if (landAge < 0) return;
  const I = smooth(brand.landT, brand.landT + 0.15, t) * (1 - smooth(2.7, 3.25, t));
  if (I <= 0.02) return;
  const rest = brand.rest;
  groundDisc(ctx, project, rest, 4.5, { step: 1, alphaAt: (d) => (0.22 - 0.16 * d) * I, colorAt: () => FIRE_RAMP[2] });
  groundDisc(ctx, project, rest, 3, { step: 1, alphaAt: (d) => (0.4 - 0.3 * d) * I, colorAt: () => "#0b0a10" });
  const H = (5 + 7 * randRange(S, brand.i, 161, 0.5, 1)) * I;
  for (let zz = 0; zz <= H; zz += 1) {
    const u = zz / H;
    const p = projectWorld(project, { x: rest.x, y: rest.y, z: zz });
    const wob = Math.round(Math.sin(t * 7 + zz * 0.85 + brand.i * 1.7) * 0.7);
    const halfW = Math.max(0, Math.round((1 - u) * (1.7 + rand(S, brand.i * 13 + zz, 162) * 0.9)));
    const color = u < 0.22 ? FIRE_RAMP[6] : u < 0.5 ? FIRE_RAMP[5] : u < 0.8 ? FIRE_RAMP[4] : FIRE_RAMP[2];
    style(ctx, color, (1 - u * 0.45) * (0.5 + 0.4 * I));
    ctx.fillRect(Math.round(p.x) + wob - halfW, Math.round(p.y), Math.max(1, halfW * 2 + 1), 1);
  }
  const core = projectWorld(project, { x: rest.x, y: rest.y, z: 1.2 });
  px(ctx, core.x, core.y, FIRE_RAMP[7], 0.9 * I);
  if (rand(S, brand.i, Math.floor(t * 7)) > 0.55) {
    const e = projectWorld(project, { x: rest.x, y: rest.y, z: H * 0.8 + randRange(S, brand.i, 163, 2, 8) });
    px(ctx, e.x, e.y, FIRE_RAMP[6], 0.8 * I);
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the end of the timeline is an empty frame by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, END);
  if (time >= END) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const resolveAnchor = options.resolveAnchor;

  // Fixed-time captures: the same anchor pair for every frame, whatever the current body positions are.
  const anchors = castAnchors(resolveAnchor, facing);
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  if (time < FIRE) {
    const hand = anchorOf(resolveAnchor, "caster", "hand", time, { x: facing.x * 8, y: facing.y * 8, z: 16 });
    items.push({
      id: "rocket-aim-floor",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      draw(ctx, project) {
        drawAim(ctx, project, time, hand, anchors.hit, seed);
      },
    });
  }
  if (time >= FIRE && time < FIRE + 0.85) {
    items.push({
      id: "rocket-recoil-dust",
      layer: "ground",
      groundPoint: { x: anchors.casterFeet.x, y: anchors.casterFeet.y },
      draw(ctx, project) {
        drawRecoilDust(ctx, project, time, anchors, facing, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + 0.5) {
    items.push({
      id: "rocket-shock",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      draw(ctx, project) {
        drawShockRing(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT) {
    items.push({
      id: "rocket-scorch",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      draw(ctx, project) {
        drawScorch(ctx, project, time, anchors, seed);
      },
    });
  }

  // ---- world layer: rocket flight ---------------------------------------------------------------
  const flying = time >= FIRE && time < HIT;
  const flight = flying ? flightAt(anchors, time) : null;
  if (flying) {
    items.push({
      id: "rocket-shadow",
      layer: "ground",
      groundPoint: { x: flight.ground.x, y: flight.ground.y },
      draw(ctx, project) {
        drawRocketShadow(ctx, project, time, anchors);
      },
    });
  }
  if (time >= FIRE && time < HIT + 0.3) {
    items.push({
      id: "rocket-trail",
      layer: "world",
      groundPoint: flying ? { x: flight.ground.x, y: flight.ground.y } : { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      draw(ctx, project) {
        drawTrail(ctx, project, time, anchors, seed, facing);
      },
    });
  }
  if (flying) {
    items.push({
      id: "rocket",
      layer: "world",
      groundPoint: { x: flight.ground.x, y: flight.ground.y },
      launchWorld: { ...anchors.launch },
      hitWorld: { ...anchors.hit },
      draw(ctx, project) {
        drawRocket(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= FIRE && time < FIRE + 0.3) {
    items.push({
      id: "rocket-muzzle",
      layer: "world",
      groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
      actor: "caster",
      relativeOrder: 1,
      launchWorld: { ...anchors.launch },
      draw(ctx, project) {
        const from = projectWorld(project, anchors.launch);
        const to = projectWorld(project, anchors.hit);
        drawMuzzleFlash(ctx, project, time - FIRE, anchors.launch, Math.atan2(to.y - from.y, to.x - from.x), seed);
      },
    });
  }

  // ---- world layer: impact + aftermath ----------------------------------------------------------
  if (time >= HIT && time < HIT + 1.6) {
    items.push({
      id: "rocket-blast",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: 1, // fire, sparks and embers wrap in front of the target sprite
      hitWorld: { ...anchors.hit },
      draw(ctx, project) {
        drawBlast(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT && time < 2.9) {
    items.push({
      id: "rocket-smoke",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: -1, // the smoke column boils up behind the target
      draw(ctx, project) {
        drawSmokeColumn(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT) {
    items.push({
      id: "rocket-embers",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawEmbers(ctx, project, time, anchors, seed);
      },
    });
  }
  for (const rock of rocksFor(anchors, facing, seed)) {
    if (time < rock.spawnT) continue;
    items.push({
      id: `rocket-rock-${rock.i}`,
      layer: "world",
      groundPoint: rock.zAt(time) > 0.5 ? rock.groundAt(time) : rock.rest,
      draw(ctx, project) {
        drawRock(ctx, project, time, rock, seed);
      },
    });
  }
  for (const brand of brandsFor(anchors, facing, seed)) {
    if (time < brand.spawnT) continue;
    items.push({
      id: `rocket-brand-${brand.i}`,
      layer: "world",
      groundPoint: brand.zAt(time) > 0.5 ? brand.groundAt(time) : brand.rest,
      draw(ctx, project) {
        drawBrands(ctx, project, time, brand, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx rocket-launcher chain, MIT). */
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
    duration: DURATION,
    fireT: FIRE,
    fly: FLY,
    hitT: HIT,
    end: END,
    arc: ARC,
    recoil: RECOIL,
    trailStep: TRAIL_STEP,
    trailLife: TRAIL_LIFE,
    aimFrom: AIM_FROM,
  }),
  stageAt,
  castAnchors,
  flightAt,
  arcAt,
  screenHeading,
  trailAt,
  recoilProgress,
  casterMoveAt,
  targetMoveAt,
  stateAt,
  ballistic,
  rocksFor,
  brandsFor,
  rocksOf,
  brandsOf,
});