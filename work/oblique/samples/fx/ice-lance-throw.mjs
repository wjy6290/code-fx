// Sample — Pixelfx moves/ice-lance-throw, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/moves/ice-lance-throw.js` at 5294518c (plus its children
// arcane/spell-charge, ice/ice-lance and ice/snowflake-burst — vendored byte-identically under ../vendor/pixelfx,
// MIT; see PROVENANCE.md). Beats kept: frost gathers into a spear in the hand from 0.06 s, the spear is thrown
// at 0.8 s, flies 0.34 s, and the target ices over in a snowflake burst at 1.14 s; a second, quiet hit beat at
// 2.75 s (push 0.3) closes the upstream tail.
//
// Oblique rebuild:
//   * the charge follows the *current* hand anchor (`resolveAnchor("caster", "hand", t)`), so it tracks the
//     caster and any of the eight facings; the ground frost pool sits on the caster's current feet;
//   * the launch hand (0.8 s), the target hit point and the target feet (1.14 s) are captured by querying the
//     scene at those *fixed* times. Everything after the throw is interpolated between frozen world points, so
//     jumping to any t rebuilds the same path, and a caster walking after the throw cannot bend it;
//   * the lance's ground point lerps launch hand -> hit while z is its own arc; the pixel spear is rotated to the
//     *projected* flight direction (camera-facing primitive at the projected world point), while the shadow, the
//     cold-air rings, the trail and the burst flakes all live in world space;
//   * the trail is emitted at fixed times (`TRAIL_STEP`), so every frost puff stays exactly where it was shed;
//   * the impact is a white flash + expanding cold ring at the target's hit anchor (受击点), a six-armed
//     snowflake burst whose flakes fly out on 3D trajectories and settle on the floor, and a frost patch on the
//     target's feet anchor (脚点) plus a shivering cold rim around the target sprite;
//   * duration: upstream is HIT + 3.2 = 4.34 s; the tail is compressed to 2.8 s (see `description`) while the
//     0.8 s throw and the 1.14 s hit are unchanged — 2.75 s re-hit is folded into the falling frost embers.

import { TAU, clamp, ease, fitPalette, lerp, mixHex, rand, randRange, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import {
  disc,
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
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/moves/ice-lance-throw.js";
import * as chargeOriginal from "../vendor/pixelfx/src/fx/arcane/spell-charge.js";
import * as lanceOriginal from "../vendor/pixelfx/src/fx/ice/ice-lance.js";
import * as burstOriginal from "../vendor/pixelfx/src/fx/ice/snowflake-burst.js";

export const id = "ice-lance-throw";
export const name = "冰枪投掷";
export const referenceEffectId = "pixelfx:moves/ice-lance-throw";
export const duration = 2.8;
export const loop = false;
export const defaultSeed = 4;
export const description =
  "手中冰霜蓄力（跟随当前手部，环绕霜环/碎晶）→ 0.8s 掷出 → 0.34s 冰枪按世界插值 + 独立高度弧飞行，霜雾尾迹留在空间里 → 1.14s 命中：雪花爆对齐受击点、地面霜冻对齐脚点；压缩尾段（上游 4.34s）。";

export const keyframes = Object.freeze([
  { t: 0.06, label: "冰霜开始汇聚" },
  { t: 0.72, label: "冰枪成形（满蓄力）" },
  { t: 0.8, label: "掷出（取手部挂点）" },
  { t: 0.97, label: "飞行中段（高度弧顶点）" },
  { t: 1.14, label: "命中（受击点 / 脚点霜冻）" },
  { t: 1.35, label: "雪花爆展开、冰片落地" },
  { t: 2.2, label: "霜面冷却 / 余霜收尾" },
]);

// ---- timeline (seconds, upstream beats preserved) ------------------------------------------------
const CHARGE_START = 0.06; // upstream spell-charge starts at 0.06
const THROW = 0.8; // upstream THROW
const FLY = 0.34; // upstream FLY
const HIT = THROW + FLY; // 1.14 — upstream HIT
const DURATION = 2.8; // upstream HIT + 3.2 = 4.34 s compressed (hit beat unchanged)
const ARC = 13; // extra world-z at the middle of the flight (a thrown lance arcs)
const TRAIL_STEP = 0.03; // fixed emission interval: earlier puffs never move
const TRAIL_LIFE = 0.55;
const BURST_LIFE = 1.25; // flakes / shards fly, land and melt
const MOTE_LIFE = 1.6;

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 10 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 10 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });

// ---- palettes (read from the vendored children; charge uses the ice override the chain passes) ----
const ICE_CHARGE_RAMP = ["#0c1430", "#162c5c", "#1f4f94", "#2f7fcc", "#58b4ec", "#9bdcff", "#d8f4ff", "#ffffff"]; // runtime/core PAL.ice
const ICE_LANCE_RAMP = Array.isArray(lanceOriginal.meta?.options?.palette)
  ? lanceOriginal.meta.options.palette
  : ["#151a3d", "#212f6b", "#2c58aa", "#3a8bd8", "#62c8f4", "#a6ecff", "#dcfbff", "#ffffff"];
const ICE_BURST_RAMP = Array.isArray(burstOriginal.meta?.options?.palette) ? burstOriginal.meta.options.palette : ICE_LANCE_RAMP;
const CHARGE = fitPalette(ICE_CHARGE_RAMP, 8);
const ICE = fitPalette(ICE_LANCE_RAMP, 8);
const BURST = fitPalette(ICE_BURST_RAMP, 8);
const WHITE = "#ffffff";
// the upstream sigil/ice family is cool violet-blue; the ground frost reuses the two darkest steps as its soot.
const FROST_SOOT = mixHex(ICE[1], "#0b1020", 0.55);

// ---- fixed-time anchors --------------------------------------------------------------------------

/**
 * Everything the throw commits to, queried once at the fixed upstream times: the hand the lance leaves
 * (0.8 s), the target's hit point it bursts on (1.14 s) and the target's feet (frost / shock ring, 1.14 s).
 * Because the times are fixed, any frame (before or after the hit) rebuilds identical world geometry.
 */
export function castAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  return {
    launch: anchorOf(resolveAnchor, "caster", "hand", THROW, fallbackHand(facing)),
    hit: anchorOf(resolveAnchor, "target", "hit", HIT, fallbackHit(facing)),
    targetFeet: anchorOf(resolveAnchor, "target", "feet", HIT, fallbackFeet(facing)),
  };
}

/** Hand anchor used by the charge at time t (the live hand, not the committed throw hand). */
export function chargeHand(resolveAnchor, t, facing = { x: 1, y: 0 }) {
  return anchorOf(resolveAnchor, "caster", "hand", t, fallbackHand(facing));
}

/** World position of the lance at effect-local time t, or null outside the flight. */
export function flightAt(anchors, t) {
  if (t < THROW || t > HIT) return null;
  const p = seg(t, THROW, HIT);
  const base = {
    x: lerp(anchors.launch.x, anchors.hit.x, p),
    y: lerp(anchors.launch.y, anchors.hit.y, p),
    z: lerp(anchors.launch.z, anchors.hit.z, p),
  };
  const world = { x: base.x, y: base.y, z: base.z + ARC * Math.sin(Math.PI * p) };
  return { p, world, base, ground: { x: world.x, y: world.y }, height: world.z - base.z };
}

/** Screen-space heading of the lance at t (the projected flight direction: the sprite must face this). */
export function screenHeading(project, anchors, t) {
  const a = flightAt(anchors, t);
  if (!a) return null;
  const b = flightAt(anchors, Math.min(HIT, t + 0.02));
  if (!b) return null;
  const p0 = projectWorld(project, a.world);
  const p1 = projectWorld(project, b.world);
  if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1e-6) return Math.atan2(0, 1);
  return Math.atan2(p1.y - p0.y, p1.x - p0.x);
}

/** Movement stage id at time t. */
export function stageAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time < CHARGE_START) return "idle";
  if (time < THROW) return "charge";
  if (time < HIT) return "flight";
  if (time < HIT + 0.16) return "impact";
  return "aftermath";
}

/**
 * Closed-form snowflake state: every flake is launched from the frozen hit anchor on a 3D trajectory
 * (world x/y spread, z up then gravity), lands on the floor at z = 0 and melts there. Pure function of the
 * seed and time — used by the drawing *and* by the acceptance tests.
 */
export function snowAt(anchors, seed = defaultSeed, t = 0) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  const out = [];
  if (age < 0) return out;
  const COUNT = 20;
  for (let i = 0; i < COUNT; i += 1) {
    const delay = rand(S, i, 1) * 0.1;
    const a = rand(S, i, 2) * TAU;
    const speed = randRange(S, i, 3, 34, 96);
    const vz = randRange(S, i, 4, 26, 78);
    const r = randRange(S, i, 5, 2.4, 5.4);
    const life = randRange(S, i, 6, 0.8, 1.5);
    const t0 = HIT + delay;
    const a0 = t - t0;
    if (a0 < 0) continue;
    const wx = anchors.hit.x + Math.cos(a) * speed * a0;
    const wy = anchors.hit.y + Math.sin(a) * speed * a0 * 0.82;
    const zRaw = anchors.hit.z + vz * a0 - 0.5 * 190 * a0 * a0;
    const landed = zRaw <= 0;
    const age2 = life + (landed ? 0.45 : 0);
    if (a0 > age2) continue;
    const world = { x: wx + (landed ? Math.cos(a) * speed * 0.12 : 0), y: wy, z: Math.max(0, zRaw) };
    out.push({
      i,
      t0,
      age: a0,
      world,
      ground: { x: world.x, y: world.y },
      rest: landed,
      fade: landed ? clamp(1 - (a0 - life) / 0.45) : 1,
      size: r,
      rot: rand(S, i, 7) * TAU + a0 * rand(S, i, 8) * 3.2 * (landed ? 0.2 : 1),
      tw: (Math.sin(a0 * 7 + i * 1.7) + 1) * 0.5,
    });
  }
  return out;
}

/** Small drifting frost motes left over the frozen floor after the burst; fade out by the end of the sample. */
export function frostMotesAt(anchors, seed = defaultSeed, t = 0) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0) return [];
  const out = [];
  for (let i = 0; i < 10; i += 1) {
    const life = randRange(S, i, 21, 0.9, MOTE_LIFE);
    const t0 = rand(S, i, 22) * 0.22;
    const a = age - t0;
    if (a < 0 || a > life) continue;
    const rad = randRange(S, i, 23, 2, 12);
    const ang = rand(S, i, 24) * TAU + a * randRange(S, i, 25, 1.2, 3.2) * (rand(S, i, 26) > 0.5 ? 1 : -1);
    const z = 0.6 + rand(S, i, 27) * 3.4 + Math.sin(a * 2.4 + i) * 0.8;
    const world = { x: anchors.targetFeet.x + Math.cos(ang) * rad, y: anchors.targetFeet.y + Math.sin(ang) * rad * 0.8, z };
    out.push({ i, world, ground: { x: world.x, y: world.y }, fade: Math.sin((a / life) * Math.PI), tw: (Math.sin(a * 6 + i * 2.1) + 1) * 0.5 });
  }
  return out;
}

/** Telemetry/test state: committed anchors + where the charge, the lance, the burst and the frost are at t. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const anchors = castAnchors(resolveAnchor, facing);
  return {
    t: time,
    stage: stageAt(time),
    anchors,
    hand: chargeHand(resolveAnchor, time, facing),
    lance: flightAt(anchors, time),
    burst: time >= HIT ? { world: anchors.hit, groundPoint: anchors.targetFeet, age: time - HIT } : null,
    frostGroundPoint: time >= HIT ? anchors.targetFeet : null,
    snow: snowAt(anchors, seed, time),
  };
}

// ---- drawing: charge ----------------------------------------------------------------------------

function drawChargeOrb(ctx, project, t, hand, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, hand);
  const k = seg(t, CHARGE_START, THROW);
  const r = 2.2 + 3.4 * ease.outCubic(k) + 0.3 * Math.sin(t * 36);
  // collapsing frost rings, each tilted its own way (screen-facing sprite around the hand)
  for (let i = 0; i < 4; i += 1) {
    const q = (((t - CHARGE_START) / 0.42 + i / 4) % 1 + 1) % 1;
    if (q <= 0 || q >= 1) continue;
    const rr = r + 2 + 17 * (1 - ease.inQuad(q));
    const tilt = [1, 0.36, 1, 0.42][i];
    ellipseRing(ctx, p.x, p.y, rr, rr * tilt, q > 0.72 ? CHARGE[6] : CHARGE[5], (1 - q) * 0.85 * (0.3 + 0.7 * k));
  }
  // shards + motes spiralling into the orb
  for (let i = 0; i < 8; i += 1) {
    const ph = ((t * 1.5 + i / 8) % 1 + 1) % 1;
    const a = rand(S, i, 2) * TAU + ph * 2.6;
    const d = 4 + 18 * (1 - ease.inQuad(ph));
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d * 0.8;
    const x2 = p.x + Math.cos(a) * (r + 1);
    const y2 = p.y + Math.sin(a) * (r + 1) * 0.8;
    if (i % 2 === 0) linePx(ctx, x, y, x2, y2, CHARGE[5], 0.4 * (1 - ph * 0.7) * (0.4 + 0.6 * k));
    else px(ctx, x, y, CHARGE[6], 0.7 * (1 - ph * 0.6) * (0.4 + 0.6 * k));
  }
  // the gathered spear-head: a white-hot heart inside a blue shell
  disc(ctx, p.x, p.y, r + 1.2, CHARGE[3], 0.6 * (0.4 + 0.6 * k));
  disc(ctx, p.x, p.y, r, CHARGE[4], 0.95);
  disc(ctx, p.x - r * 0.15, p.y - r * 0.15, r * 0.7, CHARGE[6], 1);
  disc(ctx, p.x, p.y, r * 0.34, WHITE, 1);
  glowPx(ctx, p.x, p.y, r + 12, CHARGE[4], 0.2 + 0.16 * k);
  // orbiting ice crystals (small ticks)
  const fr = Math.floor(t * 30);
  for (let i = 0; i < 3; i += 1) {
    const a = rand(S, fr, i + 300) * TAU + t * 2.2;
    const d = r + 3 + rand(S, fr, i + 310) * 3;
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d * 0.78;
    linePx(ctx, x - Math.cos(a) * 2, y - Math.sin(a) * 2, x + Math.cos(a) * 2, y + Math.sin(a) * 2, CHARGE[6], 0.8);
    px(ctx, x + Math.cos(a) * 2, y + Math.sin(a) * 2, WHITE);
  }
  sparkle(ctx, p.x, p.y, Math.round(r) + 1, WHITE, CHARGE[6], 0.5 + 0.4 * k);
}

function drawChargePool(ctx, project, t, feet, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = seg(t, CHARGE_START, THROW);
  if (k <= 0) return;
  groundDisc(ctx, project, feet, 10 + 7 * k, {
    step: 2,
    alphaAt: (u) => 0.06 + 0.22 * k * (1 - u) * (0.7 + 0.3 * Math.sin(t * 16)),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 7) > 0.55 ? CHARGE[4] : CHARGE[2]),
  });
  groundRing(ctx, project, feet, { radius: 10 + 7 * k, color: CHARGE[4], alpha: 0.24 * k });
  // riming crystal ticks under the hand
  for (let i = 0; i < 6; i += 1) {
    const a = rand(S, i, 5) * TAU;
    const d = 3 + rand(S, i, 6) * 7;
    const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, CHARGE[5], 0.5 * k);
  }
}

function drawThrowFlick(ctx, project, age, launch, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = 1 - clamp(age / 0.14);
  if (k <= 0) return;
  const p = projectWorld(project, launch);
  sparkle(ctx, p.x, p.y, 2 + Math.round(4 * k), WHITE, CHARGE[6], k);
  glowPx(ctx, p.x, p.y, 12 + 12 * k, CHARGE[4], 0.45 * k);
  for (let i = 0; i < 9; i += 1) {
    const a = rand(S, i, 11) * TAU;
    const sp = randRange(S, i, 12, 18, 62);
    const x = p.x + Math.cos(a) * sp * age;
    const y = p.y + Math.sin(a) * sp * age * 0.7 + 55 * age * age;
    style(ctx, k > 0.45 ? CHARGE[6] : CHARGE[3], k * 0.9);
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
}

// ---- drawing: the lance, its shadow, its trail, its cold rings ------------------------------------

const SPEAR_LEN = 20;
const SPEAR_PIXELS = (() => {
  const out = [];
  for (let x = -SPEAR_LEN; x <= 3; x += 1) {
    const h = x > -4 ? Math.max(0.4, 1.9 - (x + 4) * 0.34) : 2;
    for (let y = -2; y <= 2; y += 1) {
      if (Math.abs(y) > h + 0.35) continue;
      let c;
      if (x >= 2) c = WHITE;
      else if (y <= -Math.ceil(h)) c = ICE[7];
      else if (y < 0) c = ICE[5];
      else if (y === 0) c = ICE[6];
      else if (y >= Math.ceil(h)) c = ICE[1];
      else c = ICE[3];
      out.push([x, y, c, 1]);
    }
  }
  // three ice fletching shards fanning out behind the shaft
  for (const [dy, l, w] of [[-2, 6, 3], [2, 5, 3], [0, 4, 2]]) {
    for (let d = 0; d <= l; d += 1) {
      const t = d / l;
      out.push([-SPEAR_LEN + 1 - d, dy * (1 + t * 0.9), t > 0.6 ? ICE[4] : ICE[3], 1]);
      if (w > 2 && d < l * 0.6) out.push([-SPEAR_LEN + 1 - d, dy * (1 + t * 0.9) + (dy < 0 ? 1 : -1), ICE[2], 1]);
    }
  }
  return out;
})();

/** The spear with a light pulse running down its ridge; nose is local +x so `orientedSprite` can aim it. */
function spearPixels(t) {
  const pulse = -SPEAR_LEN + ((t * 2) % 1) * (SPEAR_LEN + 5);
  return SPEAR_PIXELS.map(([x, y, c, a]) => (Math.abs(x - pulse) < 1.4 && Math.abs(y) <= 1 ? [x, y, WHITE, 1] : [x, y, c, a]));
}

function drawLanceShadow(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = flightAt(anchors, t);
  if (!f) return;
  const shrink = clamp(1 - f.world.z / 130, 0.4, 1);
  groundDisc(ctx, project, f.ground, 2.6 + 4.2 * shrink, {
    step: 1,
    alphaAt: (u) => (0.3 + 0.14 * shrink) * (1 - u * 0.6),
    colorAt: () => "#0b0a10",
  });
  // cold light pooling on the floor under the lance
  groundDisc(ctx, project, f.ground, 6 + 4 * shrink, {
    step: 2,
    alphaAt: (u) => 0.11 * shrink * (1 - u),
    colorAt: () => ICE[2],
  });
  // rime flecks
  for (let i = 0; i < 3; i += 1) {
    if (rand(S, Math.floor(t * 30), i, 31) > 0.55) continue;
    const a = rand(S, i, 32) * TAU;
    const d = 2 + rand(S, i, 33) * 4;
    const q = projectWorld(project, { x: f.ground.x + Math.cos(a) * d, y: f.ground.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, ICE[3], 0.5);
  }
}

function drawLanceTrail(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const end = Math.min(t, HIT);
  for (let te = THROW, i = 0; te < end; te += TRAIL_STEP, i += 1) {
    const age = t - te;
    if (age <= 0 || age > TRAIL_LIFE) continue;
    const tf = flightAt(anchors, te);
    if (!tf) continue;
    const p = projectWorld(project, tf.world);
    const fade = 1 - age / TRAIL_LIFE;
    // frost puffs: a soft blue speck plus a white glint, frozen at the world point they were shed at
    px(ctx, p.x + randRange(S, i, 1, -1, 1), p.y + randRange(S, i, 2, -1, 1), age < 0.2 ? ICE[6] : ICE[4], fade * 0.8);
    if (i % 2 === 0) {
      px(ctx, p.x + randRange(S, i, 3, -1.5, 1.5), p.y + randRange(S, i, 4, -1.5, 1.5), ICE[3], fade * 0.5);
    }
    if (rand(S, i, 5) > 0.72) px(ctx, p.x + randRange(S, i, 6, -1, 1), p.y - 1 - age * 6, WHITE, fade * 0.5);
  }
  // cold-air rings shearing off, also emitted at fixed times
  for (let j = 0; j < 4; j += 1) {
    const te = THROW + j * 0.075;
    if (te > end) break;
    const age = t - te;
    if (age <= 0 || age > 0.34) continue;
    const tf = flightAt(anchors, te);
    if (!tf) continue;
    const p = projectWorld(project, tf.world);
    const q = clamp(age / 0.34);
    const rr = 3 + 12 * ease.outCubic(q);
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.7, q > 0.6 ? ICE[5] : ICE[4], (1 - q) * 0.55);
  }
}

function drawLance(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = flightAt(anchors, t);
  if (!f) return;
  const p = projectWorld(project, f.world);
  const angle = screenHeading(project, anchors, t) ?? 0;
  const cx = Math.cos(angle);
  const cy = Math.sin(angle);
  // a short cold jet off the tail
  for (let d = 0; d < 5; d += 1) {
    const v = d / 5;
    px(ctx, p.x - cx * (SPEAR_LEN + 1 + d), p.y - cy * (SPEAR_LEN + 1 + d), v < 0.4 ? ICE[6] : ICE[4], 0.6 * (1 - v * 0.6));
  }
  glowPx(ctx, p.x, p.y, 13, ICE[3], 0.22);
  glowPx(ctx, p.x + cx * 3, p.y + cy * 3, 7, ICE[5], 0.35);
  orientedSprite(ctx, p.x, p.y, angle, spearPixels(t), 1);
  sparkle(ctx, p.x + cx * 4, p.y + cy * 4, 2, WHITE, ICE[6], 0.85);
  // trail-breath sparkles that flicker with the frame but stay near the lance
  const fr = Math.floor(t * 30);
  for (let i = 0; i < 2; i += 1) {
    if (rand(S, fr, i + 40) > 0.5) continue;
    const a = angle + Math.PI + randRange(S, fr, i + 41, -0.5, 0.5);
    const d = 6 + rand(S, fr, i + 42) * 8;
    px(ctx, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, ICE[6], 0.7);
  }
}

// ---- drawing: impact (snowflake burst + frost + shiver) ------------------------------------------

function drawSnowflake(ctx, x, y, r, rot, hot, alpha) {
  const X = Math.round(x);
  const Y = Math.round(y);
  if (r < 1.4) {
    px(ctx, X, Y, WHITE, alpha);
    return;
  }
  const arm = hot > 0.5 ? WHITE : BURST[6];
  const branch = hot > 0.5 ? BURST[6] : BURST[5];
  const n = r >= 4 ? 6 : 4;
  for (let k = 0; k < 6; k += 1) {
    const g = rot + (k * TAU) / 6;
    const ca = Math.cos(g);
    const sa = Math.sin(g);
    linePx(ctx, X, Y, X + ca * r, Y + sa * r, arm, alpha);
    if (n === 6) {
      const bx = X + ca * r * 0.58;
      const by = Y + sa * r * 0.58;
      for (const s of [-1, 1]) linePx(ctx, bx, by, bx + Math.cos(g + (s * Math.PI) / 3) * Math.max(1, r * 0.3), by + Math.sin(g + (s * Math.PI) / 3) * Math.max(1, r * 0.3), branch, alpha);
      px(ctx, X + ca * r, Y + sa * r, WHITE, alpha);
    }
  }
  px(ctx, X, Y, WHITE, alpha);
}

function drawBurst(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0) return;
  const c = anchors.hit;
  const p = projectWorld(project, c);
  // the pop: white flash (the hero frame) then an expanding cold ring
  if (age < 0.1) {
    const k = 1 - age / 0.1;
    disc(ctx, p.x, p.y, 2 + 10 * k, BURST[6], 0.7 * k);
    disc(ctx, p.x, p.y, 1 + 5 * k, WHITE, 1);
    glowPx(ctx, p.x, p.y, 18 + 16 * k, BURST[4], 0.5 * k);
  }
  const q = clamp(age / 0.34);
  if (q < 1) {
    const rr = 5 + 30 * ease.outCubic(q);
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.74, q < 0.28 ? WHITE : BURST[5], 1 - q);
    ellipseRing(ctx, p.x, p.y, rr * 0.78, rr * 0.58, BURST[3], (1 - q) * 0.8);
    if (q < 0.2) glowPx(ctx, p.x, p.y, rr + 8, BURST[4], 0.28 * (1 - q / 0.2));
  }
  // the flakes: 3D trajectories, six-armed sprites at their projected world points, settling flat on the floor
  for (const flake of snowAt(anchors, S, t)) {
    const q2 = projectWorld(project, flake.world);
    const hot = flake.tw > 0.72 ? 1 : 0;
    if (flake.rest) {
      // lying on the floor: a flattened sparkling smear that melts away
      const L = Math.max(0, Math.round(flake.size * 0.7 * flake.fade));
      for (let i = -L; i <= L; i += 1) px(ctx, q2.x + i, q2.y, Math.abs(i) === L ? BURST[5] : i === 0 ? WHITE : BURST[6], flake.fade);
      if (flake.fade > 0.3) glowPx(ctx, q2.x, q2.y, 3 + L, BURST[4], 0.22 * flake.fade);
    } else {
      drawSnowflake(ctx, q2.x, q2.y, flake.size, flake.rot, hot, 0.95);
      if (hot > 0) glowPx(ctx, q2.x, q2.y, 5 + flake.size, BURST[4], 0.18);
    }
  }
  // ice shards thrown with the flakes: tumbling ticks with a white tip, falling back to the floor
  for (let i = 0; i < 12; i += 1) {
    const delay = rand(S, i, 41) * 0.08;
    const life = randRange(S, i, 42, 0.5, 0.95);
    const a0 = age - delay;
    if (a0 < 0 || a0 > life) continue;
    const a = rand(S, i, 43) * TAU;
    const sp = randRange(S, i, 44, 40, 130);
    const vz = randRange(S, i, 45, 10, 60);
    const wx = c.x + Math.cos(a) * sp * a0;
    const wy = c.y + Math.sin(a) * sp * a0 * 0.8;
    const wz = Math.max(0, c.z + vz * a0 - 150 * a0 * a0);
    const q2 = projectWorld(project, { x: wx, y: wy, z: wz });
    const u = a0 / life;
    const ang = rand(S, i, 46) * TAU + a0 * randRange(S, i, 47, 9, 20);
    const l = 1.4 + rand(S, i, 48) * 1.2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    linePx(ctx, q2.x - ca * l, q2.y - sa * l, q2.x + ca * l, q2.y + sa * l, u < 0.5 ? BURST[6] : BURST[3], 1 - u * 0.8);
    px(ctx, q2.x + ca * l, q2.y + sa * l, WHITE, 1 - u);
    if (u < 0.45) glowPx(ctx, q2.x, q2.y, 4, BURST[4], 0.16 * (1 - u));
  }
  // cold mist puffs settling around the hit point
  for (let i = 0; i < 8; i += 1) {
    const delay = rand(S, i, 51) * 0.12;
    const life = randRange(S, i, 52, 0.5, 0.95);
    const a0 = age - delay;
    if (a0 < 0 || a0 > life) continue;
    const a = rand(S, i, 53) * TAU;
    const sp = randRange(S, i, 54, 12, 46);
    const u = a0 / life;
    const q2 = projectWorld(project, { x: c.x + Math.cos(a) * sp * a0, y: c.y + Math.sin(a) * sp * a0 * 0.8, z: 2 + 6 * a0 });
    disc(ctx, q2.x, q2.y, 1.5 + 2.4 * u, u < 0.4 ? BURST[5] : BURST[2], (1 - u) * 0.4);
  }
  // lingering cold light where it burst
  if (age < BURST_LIFE) {
    glowPx(ctx, p.x, p.y, 16 + 10 * (1 - clamp(age / BURST_LIFE)), BURST[3], 0.12 * (1 - clamp(age / BURST_LIFE)));
  }
}

function drawFrostGround(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0) return;
  const feet = anchors.targetFeet;
  const grow = ease.outCubic(clamp(age / 0.14));
  const radius = 5 + 11 * grow;
  groundDisc(ctx, project, feet, radius, {
    step: 2,
    alphaAt(u) {
      const rim = 1 - smooth(0.55, 1, u);
      return clamp(0.16 + 0.34 * rim + 0.18 * Math.sin(t * 6 + u * 5));
    },
    colorAt(u, wx, wy) {
      const n = rand(S, Math.round(wx), Math.round(wy), 61);
      if (n > 0.86) return ICE[6];
      if (n > 0.58) return ICE[5];
      if (n > 0.24) return ICE[3];
      return ICE[2];
    },
  });
  // rime ring + riming crystal ticks
  groundRing(ctx, project, feet, { radius: radius, color: ICE[5], alpha: 0.5 });
  groundRing(ctx, project, feet, { radius: radius * 0.72, color: ICE[4], alpha: 0.35 });
  for (let i = 0; i < 8; i += 1) {
    const a = rand(S, i, 63) * TAU;
    const d = radius * Math.sqrt(rand(S, i, 64));
    const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
    const h = 1 + Math.round(rand(S, i, 65) * 2);
    linePx(ctx, q.x, q.y, q.x, q.y - h, ICE[6], 0.8);
    px(ctx, q.x, q.y - h, WHITE);
  }
  // a few dark melt cracks through the rime as it cools
  const cool = 1 - smooth(0.9, 1.66, age);
  if (cool > 0.02) {
    for (let i = 0; i < 5; i += 1) {
      const a = rand(S, i, 66) * TAU;
      const d = radius * 0.55 * Math.sqrt(rand(S, i, 67));
      const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
      style(ctx, FROST_SOOT, 0.4 * cool);
      ctx.fillRect(Math.round(q.x), Math.round(q.y), 2, 1);
    }
  }
}

/** Drifting frost motes over the frozen floor: seeded, closed-form, keeps the last frames alive. */
function drawFrostMotes(ctx, project, t, anchors, seed) {
  for (const mote of frostMotesAt(anchors, seed, t)) {
    const p = projectWorld(project, mote.world);
    px(ctx, p.x, p.y, mote.fade > 0.5 ? BURST[6] : BURST[4], mote.fade * (0.35 + 0.5 * mote.tw));
    if (mote.tw > 0.8) sparkle(ctx, p.x, p.y, 1, WHITE, BURST[5], mote.fade * 0.6);
  }
}

/** The target ices over: a shivering cold rim around the torso (procedural, anchored on the target's hooks). */
function drawTargetChill(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0 || age > 1.15) return;
  const hitP = projectWorld(project, anchors.hit);
  const feetP = projectWorld(project, anchors.targetFeet);
  const shake = Math.floor(t * 30) % 2 ? 1 : -1;
  const fade = 1 - smooth(0.35, 1.15, age);
  if (fade <= 0.02) return;
  // a thin rim of frost clinging to the silhouette (screen-facing, centred on the live hit/feet anchors)
  ellipseRing(ctx, hitP.x + shake, hitP.y - 1, 10, 12, ICE[6], 0.35 * fade);
  ellipseRing(ctx, hitP.x - shake, hitP.y, 8, 14, ICE[4], 0.22 * fade);
  for (let i = 0; i < 7; i += 1) {
    const a = rand(S, i, 71) * TAU;
    const rx = 8 + rand(S, i, 72) * 4;
    const ry = 10 + rand(S, i, 73) * 5;
    const x = hitP.x + Math.cos(a) * rx + shake * (i % 2);
    const y = hitP.y + Math.sin(a) * ry;
    px(ctx, x, y, i % 3 === 0 ? WHITE : ICE[5], fade * 0.8);
  }
  // cold vapour sliding down the body
  for (let i = 0; i < 3; i += 1) {
    const ph = ((age * 1.5 + i / 3) % 1 + 1) % 1;
    const y = lerp(hitP.y - 6, feetP.y + 1, ph);
    px(ctx, hitP.x + Math.sin(age * 8 + i) * 6, y, ICE[4], (1 - ph) * 0.4 * fade);
  }
}

// ---- sample contract ---------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times are clamped to the first frame; the end of the timeline is an empty frame by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = options.facing ?? { x: 1, y: 0 };
  const resolveAnchor = options.resolveAnchor;

  // Every committed anchor is captured at its fixed cast time, so any t rebuilds the same trajectory.
  const anchors = castAnchors(resolveAnchor, facing);
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  if (time >= CHARGE_START && time < THROW + 0.05) {
    const feet = anchorOf(resolveAnchor, "caster", "feet", time, { x: 0, y: 0, z: 0 });
    items.push({
      id: "ice-charge-ground",
      layer: "ground",
      groundPoint: { x: feet.x, y: feet.y },
      draw(ctx, project) {
        drawChargePool(ctx, project, time, feet, seed);
      },
    });
  }
  if (time >= THROW && time < HIT) {
    const f = flightAt(anchors, time);
    items.push({
      id: "ice-lance-shadow",
      layer: "ground",
      groundPoint: f.ground,
      draw(ctx, project) {
        drawLanceShadow(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + 0.44) {
    items.push({
      id: "ice-cold-shock",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
      capture: "target.hit@" + HIT,
      draw(ctx, project) {
        drawColdShock(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT) {
    items.push({
      id: "ice-frost-ground",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
      capture: "target.feet@" + HIT,
      draw(ctx, project) {
        drawFrostGround(ctx, project, time, anchors, seed);
      },
    });
  }

  // ---- world layer ------------------------------------------------------------------------------
  if (time >= CHARGE_START && time < THROW) {
    const hand = chargeHand(resolveAnchor, time, facing);
    items.push({
      id: "ice-charge-orb",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      actor: "caster",
      relativeOrder: 1, // the gathered ice is in front of the hand
      draw(ctx, project) {
        drawChargeOrb(ctx, project, time, hand, seed);
      },
    });
  }
  if (time >= THROW && time < THROW + 0.16) {
    items.push({
      id: "ice-throw-flick",
      layer: "world",
      groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawThrowFlick(ctx, project, time - THROW, anchors.launch, seed);
      },
    });
  }
  if (time >= THROW && time < HIT) {
    const f = flightAt(anchors, time);
    items.push({
      id: "ice-lance-trail",
      layer: "world",
      groundPoint: f.ground,
      draw(ctx, project) {
        drawLanceTrail(ctx, project, time, anchors, seed);
      },
    });
    items.push({
      id: "ice-lance",
      layer: "world",
      groundPoint: { x: f.ground.x, y: f.ground.y },
      lanceWorld: { x: f.world.x, y: f.world.y, z: f.world.z },
      capture: "caster.hand@" + THROW + " -> target.hit@" + HIT,
      draw(ctx, project) {
        drawLance(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + BURST_LIFE) {
    items.push({
      id: "ice-snow-burst",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: 1, // the burst wraps around the target sprite
      hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
      capture: "target.hit@" + HIT,
      draw(ctx, project) {
        drawBurst(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + 1.15) {
    items.push({
      id: "ice-target-chill",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawTargetChill(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT) {
    items.push({
      id: "ice-frost-motes",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawFrostMotes(ctx, project, time, anchors, seed);
      },
    });
  }
  return items;
}

/** Cooling ring of cold air on the floor under the burst. */
function drawColdShock(ctx, project, t, anchors, seed = defaultSeed) {
  const age = t - HIT;
  if (age < 0 || age > 0.44) return;
  const u = clamp(age / 0.44);
  const r = 4 + 34 * ease.outCubic(u);
  groundRing(ctx, project, anchors.targetFeet, { radius: r, color: BURST[5], alpha: (1 - u) * 0.8, thickness: 2 });
  groundRing(ctx, project, anchors.targetFeet, { radius: r * 0.8, color: BURST[6], alpha: (1 - u) * 0.4 });
  // frost crystals popping out along the ring
  for (let i = 0; i < 7; i += 1) {
    const a = rand(sanitizeSeed(seed, defaultSeed), i, 81) * TAU;
    const q = projectWorld(project, { x: anchors.targetFeet.x + Math.cos(a) * r, y: anchors.targetFeet.y + Math.sin(a) * r, z: 0 });
    px(ctx, q.x, q.y, u < 0.4 ? WHITE : BURST[5], (1 - u) * 0.8);
  }
}

/** Side-view original player (vendored pixelfx ice-lance-throw chain, MIT) for the horizontal reference canvas. */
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
    chargeStart: CHARGE_START,
    throwT: THROW,
    fly: FLY,
    hitT: HIT,
    burstLife: BURST_LIFE,
    arc: ARC,
    trailStep: TRAIL_STEP,
    trailLife: TRAIL_LIFE,
    duration: DURATION,
    upstreamDuration: original.meta.duration,
  }),
  stageAt,
  castAnchors,
  chargeHand,
  flightAt,
  screenHeading,
  snowAt,
  frostMotesAt,
  stateAt,
  palettes: Object.freeze({ charge: CHARGE, ice: ICE, burst: BURST }),
});