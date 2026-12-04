// Sample — Pixelfx ice/ice-lance, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ice/ice-lance.js` at 5294518c (vendored copy under ../vendor/pixelfx/; MIT;
// upstream adapts Sprite Fusion's open-source energy bolt). Beats kept: a faceted ice spear flies right, a pulse of
// light runs through its ridge up to the tip, a glint slides back along the top edge, rings of cold air shear off
// the point and slide back along the shaft, frost peels off into a wake and tumbling crystals are shed behind it;
// the cycle is the upstream 0.8 s loop.
//
// Oblique rebuild (FE class: flying-projectile loop filled with staggered instances):
//   * the loop is filled by TWO instances of the same spear, staggered by duration/2 = 0.4 s. Instance k has local
//     time `local = (t + k * duration / 2) mod duration`; during [0, 0.62] it flies the captured world arc from the
//     caster's hand to the target's chest, during [0.62, 0.80] it bursts on the target and a fresh instance is
//     already flying, so at least one spear is in flight at every frame (0.62 s flight > 0.4 s half-cycle);
//   * launch / hit / target-feet are captured ONCE at fixed effect-local times (`caster.hand@0 s`,
//     `target.hit@0.62 s`, `target.feet@0.62 s`), so the path is a frozen world-space arc no host movement can bend,
//     and the loop is exact: effect time is quantised to whole milliseconds and reduced modulo 0.8 s, instance
//     locals are integer milliseconds, so `frameAt(t)` === `frameAt(t + duration)` bit for bit;
//   * the spear is a camera-facing pixel sprite rotated to the *projected* flight direction (`orientedSprite`), its
//     light pulse / glint / speed lines ride the sprite, while the frost wake, the tumbling crystals and the cold
//     air rings live in world space at the points/times they were shed (a ring is a true 3D circle in the plane
//     perpendicular to the flight direction, so the projected ellipse is geometry, not a fake sprite);
//   * the spawn flash at the hand and the cold burst on the target hide the instant an instance wraps from the end
//     of its cycle back to the hand; the ground shadow + cold bounce light stay on the floor below the spear.

import { TAU, clamp, ease, fitPalette, lerp, mixHex, normalizeFacing, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { disc, ellipseRing, glowPx, groundDisc, groundRing, linePx, orientedSprite, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ice/ice-lance.js";

export const id = "ice-lance";
export const name = "冰矛";
export const referenceEffectId = "pixelfx:ice/ice-lance";
export const duration = 0.8;
export const loop = true;
export const defaultSeed = 13;
export const description =
  "冰矛飞行循环：多棱冰矛+体内光脉+尖端冷气环+霜晶脱落与霜雾尾迹；两个错相实例从固定捕获的手部发射点飞向固定捕获的受击点，出生闪光与命中冷爆掩盖接缝。";

export const keyframes = Object.freeze([
  { t: 0.04, label: "实例在手中凝成（出生闪光）" },
  { t: 0.2, label: "冰矛飞行 / 体内光脉" },
  { t: 0.38, label: "冷气环从尖端剥落" },
  { t: 0.55, label: "霜晶脱落 / 霜雾尾迹" },
  { t: 0.63, label: "命中冷爆（固定捕获受击点）" },
  { t: 0.78, label: "下一实例接替 / 循环接缝" },
]);

// ---- timeline / loop ----------------------------------------------------------------------------

const DUR = duration; // 0.8 — upstream duration, unchanged
const DUR_MS = Math.round(DUR * 1000);
const INSTANCE_COUNT = 2; // 0.8 / 2 = 0.4 s stagger: a spear is in flight at every frame
const INSTANCE_MS = DUR_MS / INSTANCE_COUNT; // 400 whole ms -> integer instance phases, exact seam
const LAUNCH_T = 0; // fixed capture time of the launch hand (effect-local seconds)
const FLIGHT_END = 0.62; // an instance is in the air for this long (620 ms)
const HIT_T = FLIGHT_END; // fixed capture time of the target's chest / feet
const HIT_TAIL = DUR - FLIGHT_END; // 0.18 s cold burst on the target at the end of a cycle
const SPAWN_TAIL = 0.08; // spawn flash at the hand at the start of a cycle
const ARC = 7; // extra world-z at the middle of the flight (a thrown spear arcs a little in depth)
const TRAIL_STEP = 0.035; // fixed world-space frost-puff emission interval
const TRAIL_LIFE = 0.26;
const CRYSTAL_STEP = 0.075; // shed ice crystals, also fixed in time
const CRYSTAL_LIFE = 0.46;
const RING_START = 0.06; // cold air rings peel off the point at fixed local times
const RING_STEP = 0.16;
const RING_LIFE = 0.24;
const SPEAR_LEN = 20; // local -x tail
const SPEAR_NOSE = 4; // local +x point
const SPEAR_HALF = 3.4;

/** Loop-safe effect time: whole-millisecond quantisation + modulo, so frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { ms: q, time: q / 1000, phase: q / DUR_MS };
}

const mod = (value, base) => ((value % base) + base) % base;

/** Integer local time (ms) of instance `index` at effect time t: `(tt + k*D/N) mod D`, all in whole ms. */
export function instanceLocalMs(t, index) {
  const { ms } = loopTime(t);
  const k = mod(index, INSTANCE_COUNT);
  return (ms + k * INSTANCE_MS) % DUR_MS;
}

/** Overlapping (loop-seam) phase of an instance: 0 at the hand, positive around the wrap, negative before it. */
export function seamOffsetMs(localMs) {
  const half = DUR_MS / 2;
  return localMs > half ? localMs - DUR_MS : localMs;
}

// ---- palette (the upstream default ice ramp, resampled to the 8 steps this rebuild uses) ---------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#151a3d", "#212f6b", "#2c58aa", "#3a8bd8", "#62c8f4", "#a6ecff", "#dcfbff", "#ffffff"];
const ICE = fitPalette(REF_PALETTE, 8);
const WHITE = "#ffffff";
const COLD_MIST = mixHex(ICE[4], "#ffffff", 0.35);
const FROST_SOOT = mixHex(ICE[1], "#0b1020", 0.5);

// ---- fixed-time captures ------------------------------------------------------------------------

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 16 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 13 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });

/**
 * Everything the flight commits to, queried once at the fixed upstream times: the hand the spear leaves
 * (LAUNCH_T), the target's chest it bursts on and the target's feet the cold ring lands on (HIT_T). Because the
 * times are fixed, any frame (before or after the hit) rebuilds identical world geometry.
 */
export function anchorsAt(resolveAnchor, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  return {
    launch: anchorOf(resolveAnchor, "caster", "hand", LAUNCH_T, fallbackHand(f)),
    hit: anchorOf(resolveAnchor, "target", "hit", HIT_T, fallbackHit(f)),
    targetFeet: anchorOf(resolveAnchor, "target", "feet", HIT_T, fallbackFeet(f)),
  };
}
export const castAnchors = anchorsAt; // alias used by the shared test template

/** World point of the flight at normalised progress p in [0, 1] (world lerp + its own world-z arc). */
export function pathAt(anchors, p) {
  const u = clamp(p);
  return {
    x: lerp(anchors.launch.x, anchors.hit.x, u),
    y: lerp(anchors.launch.y, anchors.hit.y, u),
    z: lerp(anchors.launch.z, anchors.hit.z, u) + ARC * Math.sin(Math.PI * u),
  };
}

/** Pure description of every instance at effect-local time t (draw code + acceptance suite share this). */
export function instancesAt(t, options = {}) {
  const { time } = loopTime(t);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const anchors = anchorsAt(options.resolveAnchor, facing);
  const out = [];
  for (let k = 0; k < INSTANCE_COUNT; k += 1) {
    const localMs = instanceLocalMs(time, k);
    const local = localMs / 1000;
    const spawnAge = local < SPAWN_TAIL ? local : null;
    const hitAge = local >= FLIGHT_END ? local - FLIGHT_END : null;
    const inFlight = hitAge === null;
    const progress = inFlight ? clamp(local / FLIGHT_END) : 1;
    out.push({
      index: k,
      local,
      localMs,
      progress,
      inFlight,
      spawnAge,
      hitAge,
      seamOffset: seamOffsetMs(localMs),
      world: inFlight ? pathAt(anchors, progress) : null,
      anchors,
    });
  }
  return out;
}

/** Screen-space heading of the spear at normalised progress p (the projected flight direction). */
export function screenHeading(project, anchors, p) {
  const u = clamp(p);
  const a = pathAt(anchors, u);
  const b = pathAt(anchors, Math.min(1, u + 0.02));
  const p0 = project(a);
  const p1 = project(b);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  if (Math.hypot(dx, dy) < 1e-6) return 0;
  return Math.atan2(dy, dx);
}

/** Screen angle the spear sprite is rotated to for instance `index` at t (draw + assertions). */
export function bodyAngleAt(project, t, index, options = {}) {
  const instance = instancesAt(t, options)[mod(index, INSTANCE_COUNT)];
  if (!instance || !instance.inFlight) return null;
  return screenHeading(project, instance.anchors, instance.progress);
}

/** One point of a cold-air ring: a 3D circle of radius r in the plane perpendicular to the flight direction. */
export function coldRingPoint(anchors, p, radius, angle) {
  const u = clamp(p);
  const center = pathAt(anchors, u);
  const dx = anchors.hit.x - anchors.launch.x;
  const dy = anchors.hit.y - anchors.launch.y;
  const len = Math.hypot(dx, dy) || 1;
  const right = { x: -dy / len, y: dx / len };
  return {
    x: center.x + right.x * Math.cos(angle) * radius,
    y: center.y + right.y * Math.cos(angle) * radius,
    z: center.z + Math.sin(angle) * radius,
  };
}

/** The cold-air ring (world-space circle) that peeled off at progress p with the given radius. */
export function coldRingPoints(anchors, p, radius, segments = 24) {
  const points = [];
  for (let i = 0; i <= segments; i += 1) points.push(coldRingPoint(anchors, p, radius, (i / segments) * TAU));
  return points;
}

// ---- the camera-facing spear sprite (local +x is the point, rotated to the projected heading) ----

/** Faceted ice spear: white top edge, lit upper facet, bright ridge, cool lower facet, deep keel, dark rim. */
export function spearPixels(local, seed = defaultSeed, index = 0) {
  const S = sanitizeSeed(seed, defaultSeed);
  const phase = mod(local, DUR) / DUR;
  const L = SPEAR_LEN;
  const H = SPEAR_HALF;
  const nose = SPEAR_NOSE;
  // light pulse running down the ridge toward the point (upstream `pulse`)
  const pulseX = -L + mod(phase * 2, 1) * (L + nose);
  // glint sliding back along the top edge (upstream `glint`)
  const glintX = -mod(phase * 2 + 0.5, 1) * L * 1.2;
  const halfAt = (x) => {
    if (x > nose - 6) return Math.max(0.4, H * ((nose - x) / 6));
    const u = (x + L) / (nose - 6 + L);
    return H * (0.72 + 0.28 * Math.min(1, u * 1.7));
  };
  const out = [];
  for (let x = -L; x <= nose; x += 1) {
    const h = halfAt(x);
    const rows = Math.ceil(h);
    for (let y = -rows; y <= rows; y += 1) {
      if (Math.abs(y) > h + 0.4) continue;
      let color;
      if (x >= nose - 1) color = WHITE;
      else if (x >= nose - 3 && Math.abs(y) <= 1) color = ICE[7];
      else if (Math.abs(x - pulseX) < 1.4 && Math.abs(y) <= Math.max(1, h - 1)) color = WHITE;
      else if (y < 0) {
        if (Math.abs(x - glintX) < 1.1 && y <= -1) color = WHITE;
        else color = y <= -rows + 1 ? ICE[7] : ICE[5];
      } else if (y === 0) color = ICE[6];
      else color = y >= rows ? ICE[1] : y > h * 0.5 ? ICE[2] : ICE[3];
      out.push([x, y, color, 1]);
    }
  }
  // the ice fletching at the back: three shards fanning out behind the shaft
  for (const [dy, len, lift] of [[-1, 7, 1], [1, 6, 1], [-0.2, 5, 0]]) {
    for (let d = 1; d <= len; d += 1) {
      const u = d / len;
      const lx = -L + 1 - d;
      const ly = dy + Math.sign(dy || 1) * u * (2 + len * 0.35) + lift * u;
      out.push([lx, ly, u > 0.62 ? ICE[4] : ICE[3], 1]);
      if (len > 4 && d < len * 0.55) out.push([lx, ly - Math.sign(dy || 1), ICE[2], 1]);
    }
  }
  // ice dust glinting inside the shaft (seeded, keyed on the integer millisecond: deterministic + periodic)
  const ms = Math.round(mod(local, DUR) * 1000);
  for (let i = 0; i < 4; i += 1) {
    if (rand(S, ms, index * 31 + i) > 0.55) continue;
    const x = Math.round(-L + 3 + rand(S, index, i + 11) * (L - 6));
    out.push([x, Math.round(randRange(S, index, i + 21, -1.6, 1.6)), ICE[6], 0.9]);
  }
  return out;
}

/** Local x of the travelling light pulse at a given local time (debug + drawing the pulse glow). */
export function pulseAt(local) {
  const phase = mod(local, DUR) / DUR;
  return -SPEAR_LEN + mod(phase * 2, 1) * (SPEAR_LEN + SPEAR_NOSE);
}

// ---- drawing: floor shadow, cold bounce light, hit frost -------------------------------------------------

function drawSpearShadow(ctx, project, anchors, instance, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const world = instance.world;
  const ground = { x: world.x, y: world.y };
  const shrink = clamp(1 - world.z / 110, 0.34, 1);
  groundDisc(ctx, project, ground, 2.4 + 3.6 * shrink, {
    step: 1,
    alphaAt: (u) => (0.3 + 0.14 * shrink) * (1 - u * 0.6),
    colorAt: () => "#0b0a10",
  });
  // cold light pooling on the floor below the spear
  groundDisc(ctx, project, ground, 6 + 4 * shrink, {
    step: 2,
    alphaAt: (u) => 0.11 * shrink * (1 - u),
    colorAt: () => ICE[2],
  });
  // rime flecks shaken off onto the floor
  for (let i = 0; i < 3; i += 1) {
    if (rand(S, instance.localMs, i + 31) > 0.55) continue;
    const a = rand(S, instance.index, i + 32) * TAU;
    const d = 2 + rand(S, instance.index, i + 33) * 4;
    const q = project({ x: ground.x + Math.cos(a) * d, y: ground.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, ICE[3], 0.5);
  }
}

function drawFrostGround(ctx, project, anchors, age, seed) {
  if (age < 0 || age > HIT_TAIL) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const u = clamp(age / HIT_TAIL);
  const feet = anchors.targetFeet;
  groundRing(ctx, project, feet, { radius: 4 + 26 * ease.outCubic(u), color: u < 0.4 ? ICE[6] : ICE[4], alpha: (1 - u) * 0.8, thickness: 2 });
  groundRing(ctx, project, feet, { radius: 3 + 18 * ease.outCubic(u), color: ICE[5], alpha: (1 - u) * 0.45 });
  groundDisc(ctx, project, feet, 4 + 9 * u, {
    step: 2,
    alphaAt: (v) => 0.3 * (1 - v) * (1 - u),
    colorAt: (v, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 61) > 0.65 ? ICE[5] : FROST_SOOT),
  });
  for (let i = 0; i < 6; i += 1) {
    const a = rand(S, i, 63) * TAU;
    const d = (4 + 22 * ease.outCubic(u)) * Math.sqrt(rand(S, i, 64));
    const q = project({ x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, u < 0.45 ? WHITE : ICE[5], (1 - u) * 0.8);
  }
}

// ---- drawing: frost wake, shed crystals, cold air rings -----------------------------------------

function drawTrail(ctx, project, anchors, instance, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const local = instance.local;
  const slots = Math.floor(FLIGHT_END / TRAIL_STEP) + 1;
  for (let e = 0; e < slots; e += 1) {
    const te = e * TRAIL_STEP;
    const age = local - te;
    if (age <= 0 || age > TRAIL_LIFE) continue;
    const p = pathAt(anchors, te / FLIGHT_END);
    const q = project(p);
    const fade = 1 - age / TRAIL_LIFE;
    const key = instance.localMs + e * 13 + instance.index * 97;
    // frost puffs: a soft blue speck plus a white glint, frozen at the world point they were shed at
    px(ctx, q.x + randRange(S, key, 1, -1, 1), q.y + randRange(S, key, 2, -1, 1), age < 0.16 ? ICE[6] : ICE[4], fade * 0.8);
    if (rand(S, key, 3) > 0.45) px(ctx, q.x + randRange(S, key, 4, -1.5, 1.5), q.y + randRange(S, key, 5, -1.5, 1.5), ICE[3], fade * 0.5);
    if (rand(S, key, 6) > 0.7) px(ctx, q.x, q.y - 1 - age * 7, WHITE, fade * 0.45);
  }
  // tumbling ice crystals shed along the way: short shards with a white edge, falling back under gravity
  const crystals = Math.floor(FLIGHT_END / CRYSTAL_STEP) + 1;
  for (let e = 0; e < crystals; e += 1) {
    const te = e * CRYSTAL_STEP;
    const age = local - te;
    if (age <= 0 || age > CRYSTAL_LIFE) continue;
    const base = pathAt(anchors, te / FLIGHT_END);
    const key = instance.index * 401 + e;
    const a = rand(S, key, 7) * TAU;
    const lat = randRange(S, key, 8, 5, 22);
    const vz = randRange(S, key, 9, 4, 26);
    const world = {
      x: base.x + Math.cos(a) * lat * age,
      y: base.y + Math.sin(a) * lat * age * 0.8,
      z: Math.max(0, base.z + vz * age - 90 * age * age),
    };
    const q = project(world);
    const u = age / CRYSTAL_LIFE;
    if (u > 0.85 && (instance.localMs + e) % 2 === 0) continue;
    const ang = rand(S, key, 10) * TAU + age * randRange(S, key, 11, 10, 18);
    const l = randRange(S, key, 12, 1.2, 2.2);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    linePx(ctx, q.x - ca * l, q.y - sa * l, q.x + ca * l, q.y + sa * l, ICE[5], 1 - u * 0.7);
    px(ctx, q.x + ca * l, q.y + sa * l, WHITE, 1 - u * 0.7);
    if (rand(S, key, 13) > 0.72) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) px(ctx, q.x + dx, q.y + dy, ICE[6], (1 - u) * 0.8);
    }
  }
  // rings of cold air shearing off the point: a true world-space circle in the plane perpendicular to the flight
  const ringSlots = Math.floor((FLIGHT_END - RING_START) / RING_STEP) + 1;
  for (let e = 0; e < ringSlots; e += 1) {
    const te = RING_START + e * RING_STEP;
    const age = local - te;
    if (age <= 0 || age > RING_LIFE) continue;
    const u = age / RING_LIFE;
    const radius = 1.6 + 10 * ease.outCubic(u);
    const pts = coldRingPoints(anchors, te / FLIGHT_END, radius, 20);
    let prev = project(pts[0]);
    for (let i = 1; i < pts.length; i += 1) {
      const cur = project(pts[i]);
      const a = (i / (pts.length - 1)) * TAU;
      const front = Math.cos(a) > 0;
      const color = front ? (u < 0.3 ? WHITE : ICE[6]) : u < 0.45 ? ICE[5] : ICE[4];
      linePx(ctx, prev.x, prev.y, cur.x, cur.y, color, (1 - u) * (front ? 0.6 : 0.4));
      prev = cur;
    }
  }
}

// ---- drawing: the spear body + its cold jet + speed lines ---------------------------------------

function drawSpear(ctx, project, anchors, instance, seed) {
  const p = project(instance.world);
  const angle = screenHeading(project, anchors, instance.progress) ?? 0;
  const cx = Math.cos(angle);
  const cy = Math.sin(angle);
  // a short cold jet off the tail
  for (let d = 0; d < 5; d += 1) {
    const v = d / 5;
    px(ctx, p.x - cx * (SPEAR_LEN + 1 + d), p.y - cy * (SPEAR_LEN + 1 + d), v < 0.4 ? ICE[6] : ICE[4], 0.6 * (1 - v * 0.6));
  }
  glowPx(ctx, p.x, p.y, 14, ICE[3], 0.2);
  glowPx(ctx, p.x + cx * 3, p.y + cy * 3, 7, ICE[5], 0.34);
  // the travelling light pulse glows through the shaft
  const pulseX = pulseAt(instance.local);
  glowPx(ctx, p.x + cx * pulseX, p.y + cy * pulseX, 5, COLD_MIST, 0.4);
  orientedSprite(ctx, p.x, p.y, angle, spearPixels(instance.local, seed, instance.index), 1);
  sparkle(ctx, p.x + cx * (SPEAR_NOSE + 1), p.y + cy * (SPEAR_NOSE + 1), 2, WHITE, ICE[6], 0.85);
  // speed lines: air streaming past above and below, swept back along the heading
  const key = instance.localMs + instance.index * 131;
  for (let i = 0; i < 6; i += 1) {
    if (rand(sanitizeSeed(seed, defaultSeed), key, i + 41) > 0.62) continue;
    const side = i % 2 === 0 ? -1 : 1;
    const offset = side * randRange(seed, instance.index, i + 42, 4.5, 11);
    const len = randRange(seed, instance.index, i + 43, 5, 14);
    const x0 = p.x - cx * (6 + randRange(seed, instance.index, i + 44, 0, 8)) - cy * offset;
    const y0 = p.y - cy * (6 + randRange(seed, instance.index, i + 44, 0, 8)) + cx * offset;
    linePx(ctx, x0, y0, x0 + cx * len, y0 + cy * len, i % 3 === 0 ? ICE[6] : ICE[4], 0.5);
  }
}

// ---- drawing: spawn flash at the hand, cold burst on the target ----------------------------------

function drawSpawn(ctx, project, anchors, age, seed) {
  const k = 1 - clamp(age / SPAWN_TAIL);
  if (k <= 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const p = project(anchors.launch);
  glowPx(ctx, p.x, p.y, 10 + 12 * k, COLD_MIST, 0.34 * k);
  disc(ctx, p.x, p.y, 1.6 + 4 * k, ICE[4], 0.7 * k);
  disc(ctx, p.x, p.y, 1 + 2.2 * k, WHITE, 0.95 * k);
  for (let i = 0; i < 7; i += 1) {
    const a = rand(S, i, 21) * TAU;
    const sp = randRange(S, i, 22, 16, 50) * age;
    px(ctx, p.x + Math.cos(a) * sp, p.y + Math.sin(a) * sp * 0.8, k > 0.5 ? ICE[6] : ICE[3], k);
  }
  sparkle(ctx, p.x, p.y, 2 + Math.round(3 * k), WHITE, ICE[6], k);
}

function drawHit(ctx, project, anchors, age, seed) {
  if (age < 0 || age > HIT_TAIL) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const p = project(anchors.hit);
  const u = clamp(age / HIT_TAIL);
  // white flash for the first frames
  if (age < 0.07) {
    const k = 1 - age / 0.07;
    disc(ctx, p.x, p.y, 2 + 12 * k, ICE[4], 0.7 * k);
    disc(ctx, p.x, p.y, 1 + 6 * k, WHITE, 0.95 * k);
    glowPx(ctx, p.x, p.y, 18 + 14 * k, COLD_MIST, 0.5 * k);
    // a camera-facing six-armed snowflake flash
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * TAU + 0.26;
      linePx(ctx, p.x, p.y, p.x + Math.cos(a) * (4 + 9 * k), p.y + Math.sin(a) * (4 + 9 * k), WHITE, k);
    }
  }
  // cold shock ring expanding in screen space + a world-space ring peeling off the hit point
  const rq = clamp(age / 0.2);
  if (rq < 1) {
    const rr = 4 + 24 * ease.outCubic(rq);
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.7, rq < 0.3 ? WHITE : ICE[6], 1 - rq);
    ellipseRing(ctx, p.x, p.y, rr * 0.74, rr * 0.52, ICE[4], (1 - rq) * 0.75);
  }
  // frost shards thrown out on 3D trajectories, falling back to the floor
  for (let i = 0; i < 10; i += 1) {
    const life = randRange(S, i, 31, 0.1, HIT_TAIL);
    if (age > life) continue;
    const a = rand(S, i, 32) * TAU;
    const sp = randRange(S, i, 33, 26, 105);
    const vz = randRange(S, i, 34, 6, 44);
    const q = project({
      x: anchors.hit.x + Math.cos(a) * sp * age,
      y: anchors.hit.y + Math.sin(a) * sp * age * 0.85,
      z: Math.max(0, anchors.hit.z + vz * age - 120 * age * age),
    });
    const fu = age / life;
    const ang = rand(S, i, 35) * TAU + age * randRange(S, i, 36, 8, 16);
    const l = 1.4 + rand(S, i, 37) * 1.4;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    linePx(ctx, q.x - ca * l, q.y - sa * l, q.x + ca * l, q.y + sa * l, fu < 0.5 ? ICE[6] : ICE[3], 1 - fu * 0.75);
    px(ctx, q.x + ca * l, q.y + sa * l, WHITE, 1 - fu);
  }
  // cold mist puffs settling around the hit point
  for (let i = 0; i < 7; i += 1) {
    const delay = rand(S, i, 41) * 0.05;
    const life = randRange(S, i, 42, 0.08, HIT_TAIL);
    const a0 = age - delay;
    if (a0 < 0 || a0 > life) continue;
    const a = rand(S, i, 43) * TAU;
    const sp = randRange(S, i, 44, 10, 40);
    const fu = a0 / life;
    const q = project({ x: anchors.hit.x + Math.cos(a) * sp * a0, y: anchors.hit.y + Math.sin(a) * sp * a0 * 0.8, z: Math.max(0.6, anchors.hit.z + 8 * a0) });
    disc(ctx, q.x, q.y, 1.4 + 2.2 * fu, fu < 0.4 ? COLD_MIST : ICE[2], (1 - fu) * 0.4);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + duration))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const instances = instancesAt(t, { seed, facing, resolveAnchor: options.resolveAnchor });
  const anchors = instances[0].anchors;
  const items = [];

  // ---- ground layer: shadow + cold light per flying spear, frost ring under each hit -------------
  for (const instance of instances) {
    const { index } = instance;
    if (instance.inFlight) {
      items.push({
        id: `ice-lance-shadow-${index}`,
        layer: "ground",
        groundPoint: { x: instance.world.x, y: instance.world.y },
        instanceIndex: index,
        local: instance.local,
        launchWorld: anchors.launch,
        hitWorld: anchors.hit,
        capture: `caster.hand@${LAUNCH_T} -> target.hit@${HIT_T}`,
        draw(ctx, project) {
          drawSpearShadow(ctx, project, anchors, instance, seed);
        },
      });
    }
    if (instance.hitAge !== null) {
      items.push({
        id: `ice-lance-frost-ground-${index}`,
        layer: "ground",
        groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
        instanceIndex: index,
        hitAge: instance.hitAge,
        hitWorld: anchors.hit,
        capture: `target.feet@${HIT_T}`,
        draw(ctx, project) {
          drawFrostGround(ctx, project, anchors, instance.hitAge, seed);
        },
      });
    }
  }

  // ---- world layer: rising spear body, its frozen wake, spawn flashes, hits ---------------------
  for (const instance of instances) {
    const { index } = instance;
    if (instance.inFlight) {
      items.push({
        id: `ice-lance-flight-${index}`,
        layer: "world",
        groundPoint: { x: instance.world.x, y: instance.world.y },
        instanceIndex: index,
        local: instance.local,
        progress: instance.progress,
        bodyWorld: instance.world,
        launchWorld: anchors.launch,
        hitWorld: anchors.hit,
        capture: `caster.hand@${LAUNCH_T} -> target.hit@${HIT_T}`,
        draw(ctx, project) {
          drawTrail(ctx, project, anchors, instance, seed);
          drawSpear(ctx, project, anchors, instance, seed);
        },
      });
    }
    if (instance.spawnAge !== null) {
      items.push({
        id: `ice-lance-spawn-${index}`,
        layer: "world",
        groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
        actor: "caster",
        relativeOrder: 1, // the birth flash is in front of the casting hand
        instanceIndex: index,
        spawnAge: instance.spawnAge,
        launchWorld: anchors.launch,
        draw(ctx, project) {
          drawSpawn(ctx, project, anchors, instance.spawnAge, seed);
        },
      });
    }
    if (instance.hitAge !== null) {
      items.push({
        id: `ice-lance-hit-${index}`,
        layer: "world",
        groundPoint: { x: anchors.hit.x, y: anchors.hit.y },
        actor: "target",
        relativeOrder: 1, // the cold burst wraps in front of the target sprite
        instanceIndex: index,
        hitAge: instance.hitAge,
        hitWorld: anchors.hit,
        capture: `target.hit@${HIT_T}`,
        draw(ctx, project) {
          drawHit(ctx, project, anchors, instance.hitAge, seed);
        },
      });
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx ice/ice-lance, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "dark",
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

/** Loop phase in [0, 1) at effect time t (phaseAt(t) === phaseAt(t + k*duration)). */
export function phaseAt(t) {
  return loopTime(t).phase;
}

/** Pure state bundle: committed anchors + every instance's world point / heading. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed, project = null } = {}) {
  const instances = instancesAt(t, { resolveAnchor, facing, seed });
  return {
    t,
    phase: phaseAt(t),
    anchors: instances[0].anchors,
    instances: instances.map((instance) => ({
      ...instance,
      heading: instance.inFlight && project ? screenHeading(project, instance.anchors, instance.progress) : null,
    })),
  };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    loop: true,
    instanceCount: INSTANCE_COUNT,
    instanceMs: INSTANCE_MS,
    launchT: LAUNCH_T,
    flightEnd: FLIGHT_END,
    hitT: HIT_T,
    hitTail: HIT_TAIL,
    spawnTail: SPAWN_TAIL,
    arc: ARC,
    trailStep: TRAIL_STEP,
    trailLife: TRAIL_LIFE,
    crystalStep: CRYSTAL_STEP,
    crystalLife: CRYSTAL_LIFE,
    ringStart: RING_START,
    ringStep: RING_STEP,
    ringLife: RING_LIFE,
    spearLength: SPEAR_LEN,
    spearNose: SPEAR_NOSE,
    upstreamDuration: original.meta.duration,
  }),
  palette: ICE,
  loopTime,
  phaseAt,
  instanceLocalMs,
  seamOffsetMs,
  anchorsAt,
  captureAnchors: anchorsAt,
  castAnchors,
  pathAt,
  instancesAt,
  screenHeading,
  bodyAngleAt,
  coldRingPoint,
  coldRingPoints,
  spearPixels,
  pulseAt,
  stateAt,
});