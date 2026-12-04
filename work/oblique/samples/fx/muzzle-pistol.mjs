// Sample — Pixelfx projectiles/muzzle-pistol, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/muzzle-pistol.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx/, MIT — the flash/smoke/casing recipes are adapted there from Sprite Fusion's muzzle-flash).
// Beats kept: one pistol shot from a muzzle `height` above the floor — a spiky white-cored flash for the two
// upstream 1/30 s frames, a spat of sparks and unburnt powder, a chain of smoke wisps that push forward, slow,
// swell and curl up and back over the muzzle, and a brass casing thrown up and back that bounces on the floor and
// settles. Upstream is a 1.8 s one-shot; the whole timeline is kept (the last wisp dies at ~1.76 s, so the tail
// smoke itself covers the ending).
//
// Oblique rebuild:
//   * the flash is a camera-facing sprite rotated to the *projected* aim of the caster (`orientedSprite` on the
//     projected hand anchor), and it follows the CURRENT hand (`resolveAnchor("caster","hand",t)`) frame by frame,
//     so the muzzle stays glued to the hand while the caster (or the facing) changes;
//   * everything the shot leaves behind is world-space and committed at the fire beat: the ejected casing is a
//     closed-form ballistic body with real world `z` (rise, fall to the floor, one bounce, slide to a stop), the
//     powder grains bounce on the floor, and the smoke puffs use world x/y + rising world z. Emissions use the
//     hand anchor queried at the fixed fire time, so jumping to any t rebuilds exactly the same debris;
//   * the smoke chain is authored exactly like the upstream one (3 gas puffs + 14 wisps + 1 port wisp with the
//     same delays/lives, world-scaled) so the curl hooks up and back over the muzzle instead of following the gun;
//   * `debug` exposes the pure telemetry the acceptance suite needs: the current muzzle anchor, the fixed-time
//     anchors, the casing body (`zAt`/`groundAt`), the smoke puffs and the spark/grain states.

import { TAU, clamp, fitPalette, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, glowPx, groundDisc, linePx, orientedSprite, projectWorld, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/projectiles/muzzle-pistol.js";

export const id = "muzzle-pistol";
export const name = "手枪枪口焰";
export const referenceEffectId = "pixelfx:projectiles/muzzle-pistol";
export const duration = 1.8; // upstream one-shot length, unchanged
export const loop = false;
export const defaultSeed = 3; // upstream options.seed
export const description =
  "单发手枪枪口：两帧尖刺白芯闪（相机朝向精灵按投影朝向旋转，锚定当前手部）+ 前抛火星 + 上卷残烟 + " +
  "弹壳世界 z 抛出、落地反弹后停住；1.8s 余烟收尾（上游一次性完整保留）。";

export const keyframes = Object.freeze([
  { t: 0.0, label: "枪口白芯尖闪（取当前手部）" },
  { t: 0.06, label: "火星前抛" },
  { t: 0.3, label: "上卷烟钩" },
  { t: 0.82, label: "弹壳首次落地反弹" },
  { t: 1.24, label: "弹壳滑停" },
  { t: 1.76, label: "余烟收尾" },
]);

// ---- timeline (seconds) -------------------------------------------------------------------------
const DURATION = duration;
const FIRE = 0; // upstream shot fires on the first frame
const HERO_FRAME = 1 / 30; // upstream frame f=1 (white core)
const COOL_FRAME = 2 / 30; // upstream frame f=2 (cooled, smaller)
const FLASH_LIFE = 0.09; // two upstream frames + a short cooling fade
const SPARK_LIFE = 0.16;
const GRAIN_LIFE = 0.55;
const GRAVITY = 320; // world units / s^2 (same closed form the other gun samples use)
const CASING_BOUNCE = 0.42;
const CASING_FADE_START = 1.52;
const CASING_FADE_END = 1.79; // still one faint pixel before the 1.8 s end
const SMOKE_ITEM_END = 1.78; // last upstream wisp (delay 0.306 + life 1.45) dies at ~1.756 s

const EAST = Object.freeze({ x: 1, y: 0 });
const WHITE = "#ffffff";
const INK = "#0b0a10";

// ---- palettes (the upstream defaults, resampled to this rebuild's ramps) -------------------------
const REF_FIRE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const REF_BRASS = Array.isArray(original.meta.options?.brass) ? original.meta.options.brass : ["#4a2e10", "#8c5c1c", "#d9a441", "#ffe39a"];
const REF_SMOKE = Array.isArray(original.meta.options?.smoke)
  ? original.meta.options.smoke
  : ["#26222e", "#3b3644", "#544e5e", "#6f6979", "#8c8596", "#aca5b5", "#cbc4d2"];
const FIRE_RAMP = fitPalette(REF_FIRE, 9);
const BRASS = fitPalette(REF_BRASS, 4);
const SMOKE = fitPalette(REF_SMOKE, 7);
const WARM_SMOKE = mixHex(SMOKE[2], FIRE_RAMP[2], 0.18);

const rightOf = (facing) => ({ x: -facing.y, y: facing.x });

// ---- fixed-time capture -------------------------------------------------------------------------

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 16 });
const fallbackFeet = (facing) => ({ x: facing.x * 4, y: facing.y * 4, z: 0 });

/**
 * The shot's committed emitters, queried once at the fixed fire time: the muzzle (the caster's hand) and the
 * caster's feet (floor light / dust). A later frame rebuilds the same casing/smoke/grain paths from these points.
 */
export function castAnchors(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing);
  return Object.freeze({
    muzzle: Object.freeze(anchorOf(resolveAnchor, "caster", "hand", FIRE, fallbackHand(f))),
    casterFeet: Object.freeze(anchorOf(resolveAnchor, "caster", "feet", FIRE, fallbackFeet(f))),
  });
}

/**
 * Current muzzle anchor at time t (the hand the flash follows) + the ground aim / right vectors. This is the
 * "live gun" query: unlike `castAnchors` it is re-evaluated on every frame so the flash tracks the hand.
 */
export function muzzleAt(resolveAnchor, facing = EAST, t = FIRE) {
  const f = normalizeFacing(facing);
  const time = Number.isFinite(t) ? t : FIRE;
  return { t: time, muzzle: anchorOf(resolveAnchor, "caster", "hand", time, fallbackHand(f)), aim: f, right: rightOf(f) };
}

/** Screen-space heading of the horizontally-aimed gun: the projected direction of the facing on the floor plane. */
export function screenHeading(project, facing = EAST, muzzle = { x: 0, y: 0, z: 0 }) {
  const f = normalizeFacing(facing);
  const a = projectWorld(project, muzzle);
  const b = projectWorld(project, { x: muzzle.x + f.x * 8, y: muzzle.y + f.y * 8, z: muzzle.z });
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) < 1e-6) return 0;
  return Math.atan2(dy, dx);
}

// ---- muzzle flash sprite (camera-facing star, local +x = projected aim) ---------------------------

/**
 * The upstream `flashShape` + `flash` recipes, rasterised into a rotated pixel list: a fat white-cored fireball at
 * the muzzle, a long spike forward, and a burst of optional rays (diagonals, crossways, blown back), each lobe
 * cooled/thinner on the second frame. `frame` is 1 (white hero) or 2 (cooled). Deterministic for (seed, frame).
 */
export function flashPixels(seed = defaultSeed, frame = 1) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = frame === 1 ? 1 : 0.6;
  const w = frame === 1 ? 1 : 0.72;
  const size = 0.85; // fit the 96 px upstream flash into the 320x180 oblique stage
  const lobes = [];
  lobes.push({ off: 0.6, a: randRange(S, 1, 1, -0.08, 0.08), len: randRange(S, 1, 2, 5.5, 8) * size * k, wid: randRange(S, 1, 3, 2.1, 2.6) * size * w });
  lobes.push({ off: 2, a: randRange(S, 2, 1, -0.07, 0.07), len: randRange(S, 2, 2, 15, 22) * size * k, wid: randRange(S, 2, 3, 1, 1.3) * size * w });
  const ray = (key, a, len, wid, on) => {
    if (on) lobes.push({ off: randRange(S, key, 4, 0.5, 2), a, len: len * size * k, wid: wid * size * w });
  };
  for (const side of [-1, 1]) {
    ray(10 + side, side * randRange(S, 10 + side, 1, 0.3, 0.8), randRange(S, 10 + side, 2, 5, 10), randRange(S, 10 + side, 3, 1.1, 1.5), rand(S, 10 + side, 5) < 0.85);
    ray(20 + side, side * randRange(S, 20 + side, 1, 1.15, 1.7), randRange(S, 20 + side, 2, 4.5, 8), randRange(S, 20 + side, 3, 1, 1.3), rand(S, 20 + side, 5) < 0.6);
    ray(30 + side, side * randRange(S, 30 + side, 1, 2, 2.7), randRange(S, 30 + side, 2, 3, 5.5), 1, frame === 1 && rand(S, 30 + side, 5) < 0.7);
  }
  const C = frame === 1 ? [WHITE, FIRE_RAMP[7], FIRE_RAMP[6], FIRE_RAMP[3]] : [FIRE_RAMP[7], FIRE_RAMP[6], FIRE_RAMP[4], FIRE_RAMP[2]];
  let ext = 2;
  for (const l of lobes) ext = Math.max(ext, l.off + l.len + 2);
  const profile = (l, u) => l.wid * Math.pow(Math.max(0, 1 - u / l.len), 0.8) * Math.min(1, 0.45 + (u / l.len) * 3);
  const out = [];
  const R = Math.ceil(ext);
  for (let dy = -R; dy <= R; dy += 1) {
    for (let dx = -R; dx <= R; dx += 1) {
      // lobe-local: offset along aim, then the lobe's own rotation around the aim axis
      let m = -9;
      let hot = false;
      let warm = false;
      for (const l of lobes) {
        const ca = Math.cos(l.a);
        const sa = Math.sin(l.a);
        const rx = dx - l.off;
        const lu = rx * ca + dy * sa;
        if (lu < -1.5 || lu > l.len + 1) continue;
        const lv = -rx * sa + dy * ca;
        const rr = profile(l, Math.max(0, lu));
        const mm = rr - Math.abs(lv);
        if (mm > m) m = mm;
        if (lu < l.len * 0.55 && Math.abs(lv) <= rr * 0.5) hot = true;
        if (mm > rr * 0.4) warm = true;
      }
      const dm = 1.6 - Math.hypot(dx - 0.5, dy);
      if (dm > m) m = dm;
      if (dm > 0.6) hot = true;
      m += (rand(Math.floor(dx) * 73 + Math.floor(dy) * 151, S) - 0.5) * 0.5 * Math.min(1, ext / 14);
      if (m < -0.85) continue;
      out.push([dx, dy, m < 0 ? C[3] : hot ? C[0] : warm ? C[1] : C[2], 1]);
    }
  }
  return out;
}

// ---- casing: closed-form ballistic brass (world z, one floor bounce, slide to rest) ---------------

/**
 * The ejected brass casing: thrown up and back out of the port at the fire beat, tumbling, falling under gravity
 * into the world floor (z = 0), bouncing once, then sliding to a stop and lying flat. Closed form, so a loop or a
 * jump to any t can draw it at any age. `rest` becomes true from `restT` on and the position never moves again.
 */
export function casingOf(seed = defaultSeed, anchors = castAnchors(null, EAST), facing = EAST) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const side = rand(S, 1, 301) < 0.5 ? 1 : -1;
  const back = randRange(S, 1, 302, 20, 38);
  const sideSpeed = side * randRange(S, 1, 303, 4, 16);
  const vx = -f.x * back + right.x * sideSpeed;
  const vy = -f.y * back + right.y * sideSpeed;
  const vz = randRange(S, 1, 304, 95, 130);
  const z0 = Math.max(2, anchors.muzzle.z - 1.5);
  const x0 = anchors.muzzle.x - f.x * 2;
  const y0 = anchors.muzzle.y - f.y * 2;
  const spin = randRange(S, 1, 305, 12, 20) * side;
  const spin0 = rand(S, 1, 306) * TAU;
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * GRAVITY * z0)) / GRAVITY;
  const downSpeed = Math.max(0, GRAVITY * tg1 - vz);
  let vz2 = downSpeed * CASING_BOUNCE;
  if (vz2 < 20) vz2 = 0;
  const tg2 = (2 * vz2) / GRAVITY;
  const restT = tg1 + tg2;
  const p1 = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: p1.x + vx * 0.55 * tg2, y: p1.y + vy * 0.55 * tg2 };
  const zAt = (t) => {
    const age = t - FIRE;
    if (age <= 0) return z0;
    if (age <= tg1) return Math.max(0, z0 + vz * age - 0.5 * GRAVITY * age * age);
    if (age <= restT) {
      const a = age - tg1;
      return Math.max(0, vz2 * a - 0.5 * GRAVITY * a * a);
    }
    return 0;
  };
  const groundAt = (t) => {
    const age = t - FIRE;
    if (age <= 0) return { x: x0, y: y0 };
    if (age <= tg1) return { x: x0 + vx * age, y: y0 + vy * age };
    if (age <= restT) {
      const a = age - tg1;
      return { x: p1.x + vx * 0.55 * a, y: p1.y + vy * 0.55 * a };
    }
    const a = age - restT;
    const slide = (1 - Math.exp(-14 * a)) / 14;
    return { x: rest.x + vx * 0.55 * 0.6 * slide, y: rest.y + vy * 0.55 * 0.6 * slide };
  };
  const angleAt = (t) => {
    const age = t - FIRE;
    if (age <= 0) return spin0;
    if (age <= tg1) return spin0 + spin * age;
    if (age <= restT) return spin0 + spin * tg1 + spin * 0.6 * (age - tg1);
    const settled = spin0 + spin * tg1 + spin * 0.6 * tg2;
    return Math.round(settled / Math.PI) * Math.PI; // lies flat once it stops hopping
  };
  return {
    spawnT: FIRE,
    x0,
    y0,
    z0,
    vx,
    vy,
    vz,
    spin,
    spin0,
    tg1,
    tg2,
    restT,
    landT: FIRE + tg1,
    rest,
    zAt,
    groundAt,
    angleAt,
    at(t) {
      return { z: zAt(t), ground: groundAt(t), angle: angleAt(t), rest: t >= FIRE + restT };
    },
  };
}

// ---- sparks / powder grains (world-space, committed at the fire beat) ----------------------------

const SPARK_COUNT = 6;
const GRAIN_COUNT = 5;

/** The 6 sparks spat forward along the aim, falling as they cool: world points as a function of age only. */
export function sparkAt(anchors, facing, t, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const age = t - FIRE;
  const out = [];
  if (age < 0) return out;
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    const life = randRange(S, i, 401, 0.06, SPARK_LIFE);
    if (age > life) continue;
    const ang = randRange(S, i, 402, -0.3, 0.3);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const speed = randRange(S, i, 403, 70, 160); // world units / s
    const dx = f.x * ca - f.y * sa;
    const dy = f.y * ca + f.x * sa;
    const world = {
      x: anchors.muzzle.x + dx * speed * age,
      y: anchors.muzzle.y + dy * speed * age,
      z: Math.max(0.4, anchors.muzzle.z + randRange(S, i, 404, -4, 14) * age - 0.5 * GRAVITY * 0.9 * age * age),
    };
    const backAge = Math.max(0, age - 0.018);
    const tail = {
      x: anchors.muzzle.x + dx * speed * backAge,
      y: anchors.muzzle.y + dy * speed * backAge,
      z: Math.max(0.4, anchors.muzzle.z + randRange(S, i, 404, -4, 14) * backAge - 0.5 * GRAVITY * 0.9 * backAge * backAge),
    };
    out.push({ i, age, life, u: age / life, world, tail });
  }
  return out;
}

/** A generic world-space ballistic body with up to `maxHops` floor bounces (grit / powder grains). */
export function ballisticBody(spec, age, gravity = GRAVITY, bounce = 0.4, maxHops = 4) {
  let x = spec.x0;
  let y = spec.y0;
  let z = Math.max(0, spec.z0);
  let vx = spec.vx;
  let vy = spec.vy;
  let vz = spec.vz;
  let a = Math.max(0, age);
  let hops = 0;
  for (let hop = 0; hop <= maxHops; hop += 1) {
    const disc = vz * vz + 2 * gravity * Math.max(0, z);
    const tHit = (vz + Math.sqrt(disc)) / gravity;
    if (a < tHit) {
      x += vx * a;
      y += vy * a;
      z = Math.max(0, z + vz * a - 0.5 * gravity * a * a);
      return { x, y, z, hops };
    }
    x += vx * tHit;
    y += vy * tHit;
    a -= tHit;
    z = 0;
    vz = -Math.max(0, vz - gravity * tHit) * bounce;
    vx *= 0.55;
    vy *= 0.55;
    hops += 1;
    if (vz < 8) {
      // too slow to hop again: slide to a stop on the floor
      const s = (1 - Math.exp(-7 * a)) / 7;
      x += vx * 0.6 * s;
      y += vy * 0.6 * s;
      return { x, y, z: 0, hops };
    }
  }
  return { x, y, z: 0, hops };
}

/** The unburnt powder grains: they arc forward, tick off the floor and settle. */
export function grainsOf(seed = defaultSeed, anchors = castAnchors(null, EAST), facing = EAST) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  return Array.from({ length: GRAIN_COUNT }, (_, i) => {
    const ang = randRange(S, i, 411, -0.35, 0.25);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const speed = randRange(S, i, 412, 18, 55);
    return {
      i,
      x0: anchors.muzzle.x + f.x * 2,
      y0: anchors.muzzle.y + f.y * 2,
      z0: anchors.muzzle.z - 1,
      vx: (f.x * ca - f.y * sa) * speed,
      vy: (f.y * ca + f.x * sa) * speed,
      vz: randRange(S, i, 413, 20, 70),
      life: randRange(S, i, 414, 0.3, GRAIN_LIFE),
    };
  });
}

export function grainStates(t, seed = defaultSeed, anchors = castAnchors(null, EAST), facing = EAST) {
  return grainsOf(seed, anchors, facing).map((grain) => ({ ...grain, body: ballisticBody(grain, t - FIRE) }));
}

// ---- smoke chain (upstream puffs: push forward, slow, swell, lift and curl up/back) --------------

const GAS_COUNT = 3;
const WISP_COUNT = 14;
const PORT_COUNT = 1;

/**
 * The upstream smoke emission table (3 gas puffs + 14 wisps + 1 port wisp, same delays and lives), with screen px/s
 * converted to world units/s and screen fall replaced by world-z lift. Each puff is a closed-form world path:
 * it is pushed forward, drags to a stop, drifts back over the muzzle, swells and lifts.
 */
export function smokePuffs(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let i = 0; i < GAS_COUNT; i += 1) {
    list.push({
      i: list.length,
      kind: "gas",
      delay: i * 0.012,
      life: randRange(S, i, 501, 0.8, 1.05),
      forward: randRange(S, i, 502, 26, 46),
      up: randRange(S, i, 503, 2, 10),
      lift: randRange(S, i, 504, 6, 10),
      drag: 3.2,
      r0: 1.6,
      r1: randRange(S, i, 505, 4.5, 6),
      side0: randRange(S, i, 506, -1.2, 1.2),
      sideSpeed: randRange(S, i, 507, -2, 2),
      curl: randRange(S, i, 508, 5, 9),
      warm: 0.9,
    });
  }
  for (let i = 0; i < WISP_COUNT; i += 1) {
    const k = i / (WISP_COUNT - 1);
    list.push({
      i: list.length,
      kind: "wisp",
      delay: 0.02 + i * 0.022,
      life: 1.15 + k * 0.3,
      forward: (115 - 75 * k) * 0.42 + randRange(S, i, 511, -5, 5),
      up: 0.42 * (6 + 10 * k + randRange(S, i, 512, -2, 2)),
      lift: 0.42 * (6 + randRange(S, i, 513, 0, 6)) + 3,
      drag: 2.2,
      r0: 1.4,
      r1: (3.6 + k * 2.6) * randRange(S, i, 514, 0.75, 1.25),
      side0: randRange(S, i, 515, -2.5, 2.5),
      sideSpeed: randRange(S, i, 516, -1.5, 1.5),
      curl: 0.42 * (-4.4 + k * 1.8 + randRange(S, i, 517, -0.5, 0.5)),
      warm: 0.7,
    });
  }
  for (let i = 0; i < PORT_COUNT; i += 1) {
    list.push({
      i: list.length,
      kind: "port",
      delay: 0.03,
      life: 1.05,
      forward: -3,
      up: 0.42 * (18 + randRange(S, i, 521, -2, 2)),
      lift: 2,
      drag: 2,
      r0: 1.2,
      r1: 4,
      side0: randRange(S, i, 522, -1, 1),
      sideSpeed: randRange(S, i, 523, -1.5, 1.5),
      curl: 0,
      warm: 0.35,
    });
  }
  return list;
}

/** Pure state of one smoke puff at effect-local time `t` (world position / radius / alpha / u), or inactive. */
export function smokeAt(anchors, puff, t) {
  const age = t - FIRE - puff.delay;
  if (age <= 0 || age >= puff.life) return { active: false, age, u: 0, world: null, r: 0, alpha: 0, warm: 0 };
  const u = age / puff.life;
  const push = (puff.forward * (1 - Math.exp(-puff.drag * age))) / puff.drag;
  const curl = (puff.curl * age * age) / 2;
  const lift = (puff.up * (1 - Math.exp(-2.4 * age))) / 2.4 + (puff.lift * age * age) / 2;
  const world = {
    x: anchors.muzzle.x + anchors.aim.x * (push - curl) + rightOf(anchors.aim).x * (puff.side0 + puff.sideSpeed * age),
    y: anchors.muzzle.y + anchors.aim.y * (push - curl) + rightOf(anchors.aim).y * (puff.side0 + puff.sideSpeed * age),
    z: anchors.muzzle.z + lift,
  };
  const r = puff.r0 + (puff.r1 - puff.r0) * (1 - Math.exp(-1.7 * age));
  const alpha = 0.62 * Math.min(1, age * 12) * Math.pow(1 - u, 1.3);
  const warm = puff.warm * Math.pow(1 - u, 2.4);
  return { active: true, age, u, world, r, alpha, warm };
}

/** Smoke item anchored to the fixed fire point (acceptance: smoke only rises, never follows the hand). */
export function smokeStates(t, seed = defaultSeed, anchors = castAnchors(null, EAST), facing = EAST) {
  const emitter = { muzzle: anchors.muzzle, aim: normalizeFacing(facing) };
  return smokePuffs(seed)
    .map((puff) => ({ puff, state: smokeAt(emitter, puff, t) }))
    .filter((entry) => entry.state.active);
}

// ---- drawing ------------------------------------------------------------------------------------

function drawMuzzleFlash(ctx, project, muzzle, heading, pixels, alpha) {
  const p = projectWorld(project, muzzle);
  glowPx(ctx, p.x, p.y, 14, FIRE_RAMP[4], 0.32 * alpha);
  glowPx(ctx, p.x, p.y, 6, WHITE, 0.4 * alpha);
  orientedSprite(ctx, p.x, p.y, heading, pixels, alpha);
  sparkle(ctx, p.x, p.y, 2, WHITE, FIRE_RAMP[7], 0.9 * alpha);
}

function drawFloorLight(ctx, project, muzzle, age) {
  const k = clamp(1 - age / 0.24);
  if (k <= 0.02) return;
  const floor = { x: muzzle.x, y: muzzle.y };
  groundDisc(ctx, project, floor, 7 + 4 * k, {
    step: 2,
    alphaAt: (u) => 0.18 * k * (1 - u) * (1 - u),
    colorAt: () => FIRE_RAMP[3],
  });
  const p = projectWorld(project, { x: floor.x, y: floor.y, z: 0.4 });
  glowPx(ctx, p.x, p.y, 10 + 8 * k, FIRE_RAMP[3], 0.16 * k);
}

function drawSparks(ctx, project, sparks) {
  for (const spark of sparks) {
    const p = projectWorld(project, spark.world);
    const u = spark.u;
    // a short screen-space streak back along the spark's own motion (a camera-facing speed line)
    const tail = projectWorld(project, spark.tail);
    linePx(ctx, tail.x, tail.y, p.x, p.y, u < 0.45 ? WHITE : FIRE_RAMP[6], 1 - u * 0.8);
    px(ctx, p.x, p.y, u < 0.4 ? WHITE : FIRE_RAMP[5], 1 - u * 0.6);
  }
}

function drawSmoke(ctx, project, anchors, time, seed, facing) {
  for (const { puff, state } of smokeStates(time, seed, anchors, facing)) {
    const p = projectWorld(project, state.world);
    const r = state.r;
    if (r < 0.6) continue;
    disc(ctx, p.x, p.y, r, state.warm > 0.45 ? WARM_SMOKE : SMOKE[2], state.alpha * 0.5);
    disc(ctx, p.x - r * 0.2, p.y - r * 0.22, r * 0.72, state.warm > 0.45 ? mixHex(SMOKE[3], FIRE_RAMP[3], 0.3) : SMOKE[3], state.alpha * 0.66);
    if (puff.kind === "gas" && state.u < 0.45) {
      disc(ctx, p.x - r * 0.1, p.y - r * 0.3, r * 0.42, FIRE_RAMP[4], state.alpha * 0.6 * (1 - state.u / 0.45));
    } else if (state.u < 0.3) {
      disc(ctx, p.x - r * 0.15, p.y - r * 0.25, r * 0.4, SMOKE[4], state.alpha * 0.5);
    }
    if (r > 2.4 && state.u < 0.5) {
      // the cap of the curl catches the muzzle light while it is young
      px(ctx, p.x - r * 0.4, p.y - r * 0.6, mixHex(SMOKE[4], FIRE_RAMP[3], state.warm * 0.6), state.alpha * 0.6);
    }
  }
}

function drawCasing(ctx, project, time, casing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = time - casing.spawnT;
  const fade = 1 - 0.75 * smooth(CASING_FADE_START, CASING_FADE_END, time);
  if (fade <= 0.05) return;
  const z = casing.zAt(time);
  const ground = casing.groundAt(time);
  const angle = casing.angleAt(time);
  const shell = [
    [-1.2, 0, BRASS[3], 1],
    [0, 0, BRASS[2], 1],
    [1.2, 0, BRASS[1], 1],
    [0, 1, BRASS[0], 0.9],
  ];
  if (z > 0.5) {
    const p = projectWorld(project, { x: ground.x, y: ground.y, z });
    orientedSprite(ctx, p.x, p.y, angle, shell, fade);
    // one pixel of warm air drag behind the tumbling shell
    if (rand(S, Math.floor(time * 30), 601) > 0.55) px(ctx, p.x - 1, p.y - 1, FIRE_RAMP[4], 0.35 * fade);
    if (age > 0 && age < 0.05) glowPx(ctx, p.x, p.y, 4, FIRE_RAMP[5], 0.4 * fade);
    // landing glints (first floor touch, then the settle)
    for (const hitT of [casing.landT, casing.spawnT + casing.restT]) {
      const hitAge = time - hitT;
      if (hitAge >= 0 && hitAge < 0.09) {
        const k = 1 - hitAge / 0.09;
        sparkle(ctx, p.x, p.y, 1, WHITE, BRASS[3], 0.8 * k * fade);
        glowPx(ctx, p.x, p.y, 5, BRASS[3], 0.4 * k * fade);
      }
    }
  } else {
    const p = projectWorld(project, { x: ground.x, y: ground.y, z: 0.4 });
    px(ctx, p.x, p.y, BRASS[2], fade);
    px(ctx, p.x + 1, p.y, BRASS[1], fade * 0.9);
    px(ctx, p.x, p.y + 1, INK, fade * 0.5);
    const landAge = time - (casing.spawnT + casing.restT);
    if (landAge >= 0 && landAge < 0.22) {
      const k = (1 - landAge / 0.22) * fade;
      px(ctx, p.x - 1, p.y + 1, SMOKE[3], 0.4 * k);
      px(ctx, p.x + 2, p.y + 1, SMOKE[2], 0.32 * k);
    }
  }
}

function drawCasingDust(ctx, project, time, casing) {
  // the floor dust the bouncing shell kicks up at each floor touch
  for (const hitT of [casing.landT, casing.spawnT + casing.restT]) {
    const age = time - hitT;
    if (age < 0 || age > 0.32) continue;
    const u = age / 0.32;
    const ground = casing.groundAt(hitT);
    groundDisc(ctx, project, ground, 2 + 5 * Math.min(1, age / 0.12), {
      step: 1,
      alphaAt: (d) => 0.3 * (1 - u) * (1 - d),
      colorAt: () => SMOKE[3],
    });
    const p = projectWorld(project, { x: ground.x, y: ground.y, z: 0.6 + age * 6 });
    px(ctx, p.x, p.y, SMOKE[4], 0.3 * (1 - u));
  }
}

function drawGrains(ctx, project, time, seed, anchors, facing) {
  for (const grain of grainStates(time, seed, anchors, facing)) {
    const body = grain.body;
    const u = clamp((time - FIRE) / grain.life);
    const fade = 1 - smooth(0.7, 1, u);
    if (fade <= 0.02) continue;
    const p = projectWorld(project, body);
    if (body.z > 0.5) {
      px(ctx, p.x, p.y, u < 0.4 ? FIRE_RAMP[6] : FIRE_RAMP[4], fade);
    } else {
      px(ctx, p.x, p.y, u < 0.45 ? FIRE_RAMP[3] : SMOKE[3], fade * 0.9);
      if (body.hops > 0 && rand(seed, grain.i, Math.floor(time * 8) + 611) > 0.5) px(ctx, p.x + 1, p.y, FIRE_RAMP[2], fade * 0.6);
    }
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the one-shot is empty from its duration on.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const anchors = castAnchors(resolveAnchor, facing);
  const live = muzzleAt(resolveAnchor, facing, time);
  const muzzle = live.muzzle;
  const casing = casingOf(seed, anchors, facing);
  const items = [];

  // ---- ground layer: muzzle floor light + casing landing dust -----------------------------------
  if (time < 0.26) {
    items.push({
      id: "pistol-floor-light",
      layer: "ground",
      groundPoint: { x: muzzle.x, y: muzzle.y },
      draw(ctx, project) {
        drawFloorLight(ctx, project, muzzle, time);
      },
    });
  }
  if (time >= casing.landT - 0.01) {
    items.push({
      id: "pistol-casing-dust",
      layer: "ground",
      groundPoint: { x: casing.rest.x, y: casing.rest.y },
      draw(ctx, project) {
        drawCasingDust(ctx, project, time, casing);
      },
    });
  }

  // ---- world layer: flash (follows the current hand), sparks, smoke, casing, grains --------------
  if (time < FLASH_LIFE) {
    const age = time - FIRE;
    const frame = age < HERO_FRAME ? 1 : 2;
    const pixels = flashPixels(seed, frame);
    const alpha = frame === 1 ? 1 : 1 - 0.65 * clamp((age - HERO_FRAME) / (FLASH_LIFE - HERO_FRAME - COOL_FRAME * 0.4));
    items.push({
      id: "pistol-muzzle",
      layer: "world",
      groundPoint: { x: muzzle.x, y: muzzle.y },
      actor: "caster",
      relativeOrder: 1, // the flash wraps in front of the caster sprite
      muzzleWorld: { ...muzzle },
      fireAge: age,
      flashFrame: frame,
      draw(ctx, project) {
        const heading = screenHeading(project, facing, muzzle);
        drawMuzzleFlash(ctx, project, muzzle, heading, pixels, clamp(alpha));
      },
    });
  }
  const sparks = sparkAt(anchors, facing, time, seed);
  if (sparks.length) {
    items.push({
      id: "pistol-sparks",
      layer: "world",
      groundPoint: { x: anchors.muzzle.x, y: anchors.muzzle.y },
      draw(ctx, project) {
        drawSparks(ctx, project, sparks);
      },
    });
  }
  if (time < SMOKE_ITEM_END) {
    items.push({
      id: "pistol-smoke",
      layer: "world",
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawSmoke(ctx, project, anchors, time, seed, facing);
      },
    });
  }
  items.push({
    id: "pistol-casing",
    layer: "world",
    groundPoint: casing.groundAt(time),
    draw(ctx, project) {
      drawCasing(ctx, project, time, casing, seed);
    },
  });
  if (time < GRAIN_LIFE + 0.4) {
    items.push({
      id: "pistol-grains",
      layer: "world",
      groundPoint: { x: anchors.muzzle.x, y: anchors.muzzle.y },
      draw(ctx, project) {
        drawGrains(ctx, project, time, seed, anchors, facing);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx projectiles/muzzle-pistol, MIT) for the horizontal reference canvas. */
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

// ---- telemetry -----------------------------------------------------------------------------------

/** Pure state at effect-local time t (acceptance suite: muzzle / casing / smoke / sparks). */
export function stateAt({ resolveAnchor, t, facing = EAST, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = normalizeFacing(facing);
  const anchors = castAnchors(resolveAnchor, f);
  const casing = casingOf(seed, anchors, f);
  return {
    t: time,
    muzzle: muzzleAt(resolveAnchor, f, time).muzzle,
    anchors,
    casing: casing.at(time),
    casingSpec: casing,
    sparks: sparkAt(anchors, f, time, seed),
    smoke: smokeStates(time, seed, anchors, f),
    grains: grainStates(time, seed, anchors, f),
    flashActive: time < FLASH_LIFE,
  };
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    fireT: FIRE,
    heroFrame: HERO_FRAME,
    coolFrame: COOL_FRAME,
    flashLife: FLASH_LIFE,
    sparkLife: SPARK_LIFE,
    grainLife: GRAIN_LIFE,
    smokeItemEnd: SMOKE_ITEM_END,
    casingBounce: CASING_BOUNCE,
    casingFadeStart: CASING_FADE_START,
    casingFadeEnd: CASING_FADE_END,
    gravity: GRAVITY,
  }),
  castAnchors,
  muzzleAt,
  screenHeading,
  flashPixels,
  casingOf,
  sparkAt,
  grainsOf,
  grainStates,
  ballisticBody,
  smokePuffs,
  smokeAt,
  smokeStates,
  stateAt,
  palettes: Object.freeze({ fire: FIRE, brass: BRASS, smoke: SMOKE }),
});