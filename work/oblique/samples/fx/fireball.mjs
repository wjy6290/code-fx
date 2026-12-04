// Sample — Pixelfx fire/fireball, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/fire/fireball.js` at 5294518c (vendored copy under ../vendor/pixelfx/; MIT,
// upstream adapts Sprite Fusion's open-source fire). Beats kept: a churning white-hot head with a corona of flame
// licks, long flame tails streaming back off it that swell and cool into smoke, embers and sparks shed behind, and
// the head's hot heart + warm halo; duration stays the upstream 1.2 s cycle.
//
// Oblique rebuild (FE class: flying-projectile loop):
//   * the loop is filled by THREE instances of the same fireball, staggered by duration/3. Instance k has local
//     time `local = (t + k * duration / 3) mod duration`; it is born at the captured launch hand at local 0,
//     crosses the world arc launch -> hit during [0, 1.02 s] and explodes on the captured hit point during the
//     last 0.18 s. Every frame has 2-3 bodies in the air (never an empty frame); the spawn flash at the hand and
//     the hit explosion on the target hide the instant where one instance wraps into the next;
//   * launch/hit are captured ONCE at fixed effect-local times (`caster.hand@0 s`, `target.hit@0.9 s`), so the
//     flight path is a frozen world-space arc and a jumping/moving host cannot bend it, and the loop is exact:
//     effect time is quantised to whole milliseconds and reduced modulo 1.2 s, instance locals are computed in
//     integer milliseconds, so `frameAt(t)` === `frameAt(t + duration)` bit for bit;
//   * the head sprite is camera-facing but rotated to the *projected* flight direction (`orientedSprite`), the
//     flame tail / smoke / embers / sparks are world-space points along the already-flown arc, and the ground
//     shadow + warm bounce light live on the floor below the ball.

import { TAU, clamp, fitPalette, lerp, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, ellipseRing, glowPx, groundDisc, groundRing, orientedSprite, px, rect, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/fire/fireball.js";

export const id = "fireball";
export const name = "飞行火球";
export const referenceEffectId = "pixelfx:fire/fireball";
export const duration = 1.2;
export const loop = true;
export const defaultSeed = 5;
export const description =
  "飞行火球循环：白热头+火焰冠+长尾火烟+后抛火星，三个错相实例从固定捕获的手部发射点飞向固定捕获的受击点，出生闪光与命中爆炸掩盖接缝；本体按投影飞行方向旋转。";

export const keyframes = Object.freeze([
  { t: 0.05, label: "实例在手中点燃（出生闪光）" },
  { t: 0.28, label: "白热头 + 火焰冠" },
  { t: 0.55, label: "长尾火流冷却成烟" },
  { t: 0.81, label: "接近受击点" },
  { t: 0.98, label: "命中爆炸（固定捕获受击点）" },
  { t: 1.14, label: "下一个实例接替 / 循环接缝" },
]);

// ---- timeline / loop ----------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);
const INSTANCE_COUNT = 3;
const INSTANCE_MS = DUR_MS / INSTANCE_COUNT; // 400 whole ms -> integer instance phases, exact seam
const LAUNCH_T = 0; // fixed capture times (effect-local seconds, never re-queried while flying)
const HIT_T = 0.9;
const HIT_TAIL = 0.18; // hit-explosion window at the end of an instance's cycle
const FLIGHT_END = DUR - HIT_TAIL; // 1.02 s: the ball is in the air for this long
const SPAWN_TAIL = 0.14; // muzzle/spawn flash window at the start of a cycle
const ARC = 15; // extra world-z of the flight arc over the straight launch->hit chord
const TRAIL_STEP = 0.03; // seconds between world-space tail samples (fixed in time -> trail stays put)
const TRAIL_MAX_LAG = 0.6;
const CORONA_COUNT = 6;

/** Loop-safe effect time: whole-millisecond quantisation + modulo, so frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { ms: q, time: q / 1000, phase: q / DUR_MS };
}

const mod = (v, m) => ((v % m) + m) % m;

/** Normalised travel progress of instance `index` at effect-local time t (0 = at the hand, 1 = at the chest). */
export function instanceLocalMs(t, index) {
  const { ms } = loopTime(t);
  const k = ((index % INSTANCE_COUNT) + INSTANCE_COUNT) % INSTANCE_COUNT;
  return (ms + k * INSTANCE_MS) % DUR_MS;
}

// ---- palette (upstream default fire ramp, hot-first for the flame layers) ------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const RAMP = fitPalette(REF_PALETTE, 9);
const H = [...RAMP].reverse(); // hot-first: H[0] white .. H[8] dark ember
const SMOKE = mixHex("#5b5566", RAMP[6], 0.3);
const SMOKE_DARK = mixHex("#2a2430", SMOKE, 0.45);
const GLOW = mixHex(mixHex(RAMP[4], RAMP[5], 0.5), "#ffffff", 0.25);
const SPARKS = [H[0], H[2], H[4], H[5]];
const EMBERS = [H[3], H[4], H[6], H[7]];

export const LAYER_COLORS = Object.freeze({
  core: H[0],
  hot: H[2],
  orange: H[4],
  red: H[6],
  deepRed: H[7],
  smoke: SMOKE,
  glow: GLOW,
});

// ---- fixed-time captures ------------------------------------------------------------------------

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 16 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 13 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });

/**
 * Capture the flying ball's world path once: launch = caster hand at LAUNCH_T, hit = target chest at HIT_T.
 * Both anchors are looked up at their own fixed effect-local time, so scrubbing / a moving caster cannot change
 * the committed trajectory (the acceptance suite asserts the exact times).
 */
export function captureAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  return {
    launch: anchorOf(resolveAnchor, "caster", "hand", LAUNCH_T, fallbackHand(f)),
    hit: anchorOf(resolveAnchor, "target", "hit", HIT_T, fallbackHit(f)),
    hitFeet: anchorOf(resolveAnchor, "target", "feet", HIT_T, fallbackFeet(f)),
  };
}

/** Pure world point of the flight at normalised progress p in [0, 1] (lerp + its own world-z arc). */
export function pathAt(anchors, p) {
  const t = clamp(p);
  return {
    x: lerp(anchors.launch.x, anchors.hit.x, t),
    y: lerp(anchors.launch.y, anchors.hit.y, t),
    z: lerp(anchors.launch.z, anchors.hit.z, t) + ARC * Math.sin(Math.PI * t),
  };
}

/** Pure description of every instance at effect-local time t (draw code + acceptance suite use the same data). */
export function instancesAt(t, options = {}) {
  const { time } = loopTime(t);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const anchors = captureAnchors(options.resolveAnchor, facing);
  const out = [];
  for (let k = 0; k < INSTANCE_COUNT; k += 1) {
    const local = instanceLocalMs(time, k) / 1000;
    const spawnAge = local < SPAWN_TAIL ? local : null;
    const hitAge = local >= FLIGHT_END ? local - FLIGHT_END : null;
    const inFlight = hitAge === null;
    const progress = inFlight ? local / FLIGHT_END : 1;
    out.push({
      index: k,
      local,
      progress,
      inFlight,
      spawnAge,
      hitAge,
      launched: local > 0,
      world: inFlight ? pathAt(anchors, progress) : null,
      anchors,
    });
  }
  return out;
}

/** Screen-space heading of an instance's flight at its current point (what the head sprite is rotated to). */
export function screenHeading(project, instance, anchors) {
  if (!instance.inFlight) return null;
  const p0 = project(pathAt(anchors, instance.progress));
  const p1 = project(pathAt(anchors, Math.min(1, instance.progress + 0.02)));
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  if (Math.hypot(dx, dy) < 1e-6) return 0;
  return Math.atan2(dy, dx);
}

// ---- the camera-facing head sprite (coarse pixel art, rotated to the projected flight direction) --

/**
 * Local-space fireball sprite: +x is the flight direction. A white-hot heart with a churning hot rim, a streaming
 * tail of cooling tongues behind it and a corona of licks peeling back off the head. The flicker hash is keyed on
 * the integer millisecond of the instance's local time, so it is deterministic and periodic.
 */
export function bodySprite(local, seed, index) {
  const S = sanitizeSeed(seed, defaultSeed);
  const ms = Math.round(mod(local, DUR) * 1000);
  const pxList = [];
  const headR = 4.4;
  for (let dy = -6; dy <= 6; dy += 1) {
    for (let dx = -6; dx <= 6; dx += 1) {
      const d = Math.hypot(dx, dy);
      if (d > headR + 0.35) continue;
      const swirl = rand(S, ms, index * 31 + dx * 7 + dy * 13);
      const back = clamp(-dx / headR);
      let col;
      if (d < 1.5) col = H[0];
      else if (d < 2.5) col = swirl > 0.82 ? H[2] : H[1];
      else if (d < 3.4) col = swirl > 0.62 ? H[3] : H[4];
      else col = back > 0.4 ? H[6] : swirl > 0.5 ? H[5] : H[4];
      pxList.push([dx, dy, col, 1]);
    }
  }
  // a hot nose pixel where the ball cuts the air
  pxList.push([5, 0, H[0], 1]);
  pxList.push([5, -1, H[1], 1]);
  pxList.push([5, 1, H[1], 1]);
  // streaming tail: cooling tongues behind the head (local -x), the longest on the axis
  const tails = [
    [-1, 0, 11 + Math.round(rand(S, ms, index * 17 + 1) * 5), 2],
    [-0.92, -0.38, 8 + Math.round(rand(S, ms, index * 17 + 2) * 4), 1],
    [-0.92, 0.38, 8 + Math.round(rand(S, ms, index * 17 + 3) * 4), 1],
    [-0.72, -0.7, 5 + Math.round(rand(S, ms, index * 17 + 4) * 3), 1],
    [-0.72, 0.7, 5 + Math.round(rand(S, ms, index * 17 + 5) * 3), 1],
  ];
  for (const [ux, uy, len, thick] of tails) {
    const len2 = Math.hypot(ux, uy) || 1;
    const nx = ux / len2;
    const ny = uy / len2;
    // local tail axis: n points AWAY from the nose (ux/uy are the stored -x-ish directions); perp is (-ny, nx)
    const perpX = -ny;
    const perpY = nx;
    for (let r = 5; r <= 4 + len; r += 1) {
      const u = (r - 4) / (len + 2);
      const wobble = (rand(S, ms + r, index * 23 + Math.round((uy + 1) * 10)) - 0.5) * 2.2 * u;
      const cx = nx * r + perpX * wobble;
      const cy = ny * r + perpY * wobble;
      const half = Math.max(0, Math.round((thick + 1.4) * (1 - u) - 0.2));
      for (let q = -half; q <= half; q += 1) {
        const col = u < 0.22 ? H[2] : u < 0.5 ? H[4] : u < 0.78 ? H[5] : H[6];
        pxList.push([Math.round(cx + perpX * q * 0.9), Math.round(cy + perpY * q * 0.9), col, 1]);
      }
    }
  }
  // corona: thin licks peeling back off the head at fixed angles
  for (let i = 0; i < CORONA_COUNT; i += 1) {
    const a = (i / CORONA_COUNT) * TAU + (rand(S, ms, index * 41 + i) - 0.5) * 0.3;
    const len = 2 + Math.round(rand(S, ms, index * 43 + i) * 3);
    for (let r = 4; r <= 4 + len; r += 1) {
      const u = (r - 4) / (len + 2);
      const cx = Math.cos(a) * r * 0.55 - r * 0.42; // swept back off the nose
      const cy = Math.sin(a) * r * 0.55;
      pxList.push([Math.round(cx), Math.round(cy), u < 0.4 ? H[3] : H[5], 1 - u * 0.5]);
    }
  }
  return pxList;
}

// ---- drawing: one instance's body + tail --------------------------------------------------------

function drawTrail(ctx, project, anchors, instance, seed) {
  const local = instance.local;
  const S = sanitizeSeed(seed, defaultSeed);
  for (let lag = TRAIL_STEP; lag <= TRAIL_MAX_LAG; lag += TRAIL_STEP) {
    const te = local - lag;
    if (te < 0) break; // a freshly born ball has not shed anything yet
    const p = te / FLIGHT_END;
    if (p > 1) continue;
    const q = project(pathAt(anchors, p));
    const fade = 1 - lag / TRAIL_MAX_LAG;
    const n = rand(S, instance.index, Math.round(te * 1000) + 1);
    if (lag < 0.2) {
      // still fire: a swelling puff of flame that tears into a tongue
      const r = 1.3 + lag * 5.2;
      disc(ctx, q.x, q.y, r + 0.5, H[5], 0.82 * fade);
      disc(ctx, q.x - r * 0.1, q.y - r * 0.2, r * 0.66, lag < 0.1 ? H[3] : H[4], 0.95 * fade);
      if (r > 2.2 && n > 0.55) px(ctx, q.x + 1, q.y - Math.round(r * 0.6), H[2], fade);
    } else {
      // cooling into smoke: a dark body, a lighter core, drifting up as the head outruns it
      const u = (lag - 0.2) / (TRAIL_MAX_LAG - 0.2);
      const drift = lag * 7;
      disc(ctx, q.x, q.y - drift * 0.6, 1.4 + lag * 4.2, SMOKE_DARK, 0.3 * fade);
      disc(ctx, q.x - 0.5, q.y - drift * 0.8, 1 + lag * 2.8, SMOKE, 0.34 * fade);
      if (u < 0.5 && n > 0.6) px(ctx, q.x + 1, q.y - drift * 0.4, H[6], 0.6 * fade);
    }
  }
  // sparks/embers shed behind the head: each is a short world streak that falls as it cools
  for (let i = 0; i < 5; i += 1) {
    const lag = 0.06 + randRange(S, instance.index, i + 71, 0, 0.34);
    const te = local - lag;
    if (te < 0) continue;
    const p = clamp(te / FLIGHT_END);
    const world = pathAt(anchors, p);
    const a = rand(S, instance.index, i + 81) * TAU;
    const sp = randRange(S, instance.index, i + 91, 8, 26);
    const life = randRange(S, instance.index, i + 101, 0.18, 0.42);
    if (lag > life) continue;
    const u = lag / life;
    const q = project({
      x: world.x + Math.cos(a) * sp * lag,
      y: world.y + Math.sin(a) * sp * lag,
      z: Math.max(0.5, world.z + randRange(S, instance.index, i + 111, -8, 6) * lag - 60 * lag * lag),
    });
    const col = u < 0.4 ? H[0] : u < 0.7 ? H[2] : H[4];
    rect(ctx, q.x - 0.5, q.y, 1, 1, col, 1 - u * 0.8);
    if (u < 0.35) px(ctx, q.x, q.y - 1, H[1], 1 - u);
  }
}

function drawBody(ctx, project, anchors, instance, seed) {
  const p = project(instance.world);
  const angle = screenHeading(project, instance, anchors) ?? 0;
  glowPx(ctx, p.x, p.y, 15, GLOW, 0.24);
  glowPx(ctx, p.x, p.y, 7, H[4], 0.42);
  orientedSprite(ctx, p.x, p.y, angle, bodySprite(instance.local, seed, instance.index), 1);
  sparkle(ctx, p.x, p.y, 2, H[0], H[2], 0.9);
}

// ---- drawing: spawn flash and hit explosion -----------------------------------------------------

function drawSpawnFlash(ctx, project, anchors, age, seed) {
  const k = 1 - clamp(age / SPAWN_TAIL);
  if (k <= 0) return;
  const p = project(anchors.launch);
  glowPx(ctx, p.x, p.y, 10 + 12 * k, GLOW, 0.34 * k);
  disc(ctx, p.x, p.y, 1.5 + 4 * k, H[7], 0.7 * k);
  disc(ctx, p.x, p.y, 1 + 2.4 * k, H[3], 0.95 * k);
  if (k > 0.4) disc(ctx, p.x, p.y, 0.8 + 1.2 * k, H[0], 1);
  for (let i = 0; i < 6; i += 1) {
    const a = rand(seed, i, 21) * TAU;
    const sp = randRange(seed, i, 22, 18, 52) * age;
    px(ctx, p.x + Math.cos(a) * sp, p.y + Math.sin(a) * sp * 0.8, k > 0.5 ? H[2] : H[4], k);
  }
}

function drawHitBlast(ctx, project, anchors, age, seed) {
  const u = clamp(age / HIT_TAIL);
  if (u >= 1) return;
  const p = project(anchors.hit || { x: 0, y: 0, z: 0 });
  const punch = 1 - smooth(0, 0.1, age);
  if (punch > 0.02) {
    disc(ctx, p.x, p.y, 2 + 11 * punch, H[8], 0.6 * punch);
    disc(ctx, p.x, p.y, 1.4 + 7 * punch, H[3], 0.95 * punch);
    if (punch > 0.5) disc(ctx, p.x, p.y, 0.9 + 3.4 * punch, H[0], 1);
    glowPx(ctx, p.x, p.y, 16 + 12 * punch, GLOW, 0.45 * punch);
  }
  const rq = clamp(age / 0.24);
  if (rq < 1) {
    ellipseRing(ctx, p.x, p.y, 4 + 24 * rq, (4 + 24 * rq) * 0.7, rq < 0.32 ? H[0] : H[4], 1 - rq);
    ellipseRing(ctx, p.x, p.y, (4 + 24 * rq) * 0.76, (4 + 24 * rq) * 0.53, H[6], (1 - rq) * 0.8);
  }
  // fire puffs thrown out in 3D, cooling as they rise and fall back
  for (let i = 0; i < 16; i += 1) {
    const life = randRange(seed, i, 31, 0.1, HIT_TAIL);
    if (age > life) continue;
    const a = rand(seed, i, 32) * TAU;
    const sp = randRange(seed, i, 33, 26, 110);
    const vz = randRange(seed, i, 34, 5, 42);
    const q = project({
      x: anchors.hit.x + Math.cos(a) * sp * age,
      y: anchors.hit.y + Math.sin(a) * sp * age,
      z: Math.max(0.5, anchors.hit.z + vz * age - 130 * age * age),
    });
    const fu = age / life;
    disc(ctx, q.x, q.y, 1.6 + 2.6 * (1 - fu), fu < 0.25 ? H[1] : fu < 0.55 ? H[4] : H[6], 1 - fu * 0.75);
  }
  // smoke puffs lifting off the hit point + sparks
  for (let i = 0; i < 6; i += 1) {
    const q = project({
      x: anchors.hit.x + randRange(seed, i, 41, -8, 8) * age * 6,
      y: anchors.hit.y + randRange(seed, i, 42, -6, 6) * age * 6,
      z: anchors.hit.z + 4 + 16 * age,
    });
    disc(ctx, q.x, q.y, 1.4 + 2.2 * age * 6, SMOKE, 0.22 * (1 - u));
  }
  for (let i = 0; i < 8; i += 1) {
    const a = rand(seed, i, 51) * TAU;
    const sp = randRange(seed, i, 52, 40, 130);
    const q = project({
      x: anchors.hit.x + Math.cos(a) * sp * age,
      y: anchors.hit.y + Math.sin(a) * sp * age,
      z: Math.max(0, anchors.hit.z + 30 * age - 220 * age * age),
    });
    px(ctx, q.x, q.y, u < 0.5 ? SPARKS[0] : SPARKS[2], 1 - u * 0.8);
  }
}

// ---- drawing: ground shadows, warm bounce light, hit ground ring --------------------------------

function drawGround(ctx, project, anchors, instances, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const instance of instances) {
    if (instance.inFlight) {
      const world = instance.world;
      const shrink = clamp(1 - world.z / 120, 0.3, 1);
      groundDisc(ctx, project, { x: world.x, y: world.y }, 3 + 4 * shrink, {
        step: 1,
        alphaAt: (u) => (0.28 + 0.16 * shrink) * (1 - u * 0.6),
        colorAt: () => "#0b0a10",
      });
      groundDisc(ctx, project, { x: world.x, y: world.y }, 7 + 5 * shrink, {
        step: 2,
        alphaAt: (u) => 0.09 * shrink * (1 - u),
        colorAt: () => RAMP[2],
      });
      // soot flecks shaken off the ball, landing on the floor
      for (let i = 0; i < 2; i += 1) {
        if (rand(S, instance.index, Math.round(instance.local * 1000) + i) > 0.5) continue;
        const a = rand(S, instance.index, i + 61) * TAU;
        const d = 3 + rand(S, instance.index, i + 62) * 5;
        const q = project({ x: world.x + Math.cos(a) * d, y: world.y + Math.sin(a) * d, z: 0 });
        px(ctx, q.x, q.y, SMOKE_DARK, 0.5);
      }
    } else if (instance.hitAge !== null) {
      const age = instance.hitAge;
      const u = clamp(age / HIT_TAIL);
      const r = 4 + 26 * u;
      groundRing(ctx, project, anchors.hitFeet, { radius: r, color: u < 0.4 ? H[4] : H[6], alpha: (1 - u) * 0.75 });
      groundDisc(ctx, project, anchors.hitFeet, 6 + 12 * u, {
        step: 2,
        alphaAt: (uu) => 0.3 * (1 - uu) * (1 - u),
        colorAt: (uu, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 63) > 0.7 ? RAMP[2] : "#16131c"),
      });
    }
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
  const items = [
    {
      id: "fireball-ground",
      layer: "ground",
      groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
      draw(ctx, project) {
        drawGround(ctx, project, anchors, instances, seed);
      },
    },
  ];

  for (const instance of instances) {
    const { index } = instance;
    if (!instance.inFlight) continue;
    const ground = { x: instance.world.x, y: instance.world.y };
    items.push({
      id: `fireball-trail-${index}`,
      layer: "world",
      groundPoint: ground,
      instanceIndex: index,
      local: instance.local,
      launchWorld: anchors.launch,
      hitWorld: anchors.hit,
      draw(ctx, project) {
        drawTrail(ctx, project, anchors, instance, seed);
      },
    });
    items.push({
      id: `fireball-body-${index}`,
      layer: "world",
      groundPoint: ground,
      instanceIndex: index,
      local: instance.local,
      bodyWorld: instance.world,
      launchWorld: anchors.launch,
      hitWorld: anchors.hit,
      draw(ctx, project) {
        drawBody(ctx, project, anchors, instance, seed);
      },
    });
  }

  // Spawn / hit flashes are pushed AFTER every body and trail so the moment an instance wraps in (spawn) or dies
  // (hit explosion) is never covered by another instance's tail: that flash is what hides the loop seam.
  for (const instance of instances) {
    const { index } = instance;
    if (instance.spawnAge !== null) {
      items.push({
        id: `fireball-spawn-${index}`,
        layer: "world",
        groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
        instanceIndex: index,
        spawnAge: instance.spawnAge,
        launchWorld: anchors.launch,
        hitWorld: anchors.hit,
        draw(ctx, project) {
          drawSpawnFlash(ctx, project, anchors, instance.spawnAge, seed);
        },
      });
    }
    if (instance.hitAge !== null) {
      items.push({
        id: `fireball-hit-${index}`,
        layer: "world",
        groundPoint: { x: anchors.hit.x, y: anchors.hit.y },
        instanceIndex: index,
        hitAge: instance.hitAge,
        launchWorld: anchors.launch,
        hitWorld: anchors.hit,
        draw(ctx, project) {
          drawHitBlast(ctx, project, anchors, instance.hitAge, seed);
        },
      });
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx fire/fireball, MIT) for the horizontal reference canvas. */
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

/** Screen angle the head sprite is rotated to for instance `index` at time t (draw + assertions). */
export function bodyAngleAt(project, t, index, options = {}) {
  const { time } = loopTime(t);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const anchors = captureAnchors(options.resolveAnchor, facing);
  const instance = instancesAt(time, { seed: options.seed, facing, resolveAnchor: options.resolveAnchor })[index];
  if (!instance || !instance.inFlight) return null;
  return screenHeading(project, instance, anchors);
}

/** How much of the short trail is already behind the ball at time t (lag samples actually emitted). */
export function trailPointCount(t, index, options = {}) {
  const { time } = loopTime(t);
  const instance = instancesAt(time, options)[index];
  if (!instance || !instance.inFlight) return 0;
  return Math.max(0, Math.floor((instance.local - 1e-9) / TRAIL_STEP));
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    loop: true,
    instanceCount: INSTANCE_COUNT,
    instanceMs: INSTANCE_MS,
    launchT: LAUNCH_T,
    hitT: HIT_T,
    hitTail: HIT_TAIL,
    flightEnd: FLIGHT_END,
    spawnTail: SPAWN_TAIL,
    arc: ARC,
    trailStep: TRAIL_STEP,
    trailMaxLag: TRAIL_MAX_LAG,
  }),
  palette: RAMP,
  colors: LAYER_COLORS,
  /** Loop phase in [0, 1) for effect-local time t (quantised; seam-exact). */
  phaseAt(t) {
    return loopTime(t).phase;
  },
  /** Committed launch/hit world points (fixed-time capture) — alias of captureAnchors for the debug contract. */
  anchorsAt(resolveAnchor, facing = { x: 1, y: 0 }) {
    return captureAnchors(resolveAnchor, facing);
  },
  loopTime,
  instanceLocalMs,
  captureAnchors,
  pathAt,
  instancesAt,
  screenHeading,
  bodyAngleAt,
  bodySprite,
  trailPointCount,
});