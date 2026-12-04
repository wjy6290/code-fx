// Sample — Pixelfx projectiles/muzzle-shotgun, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/muzzle-shotgun.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx/, MIT — the flash/smoke/shell recipes are adapted there from Sprite Fusion's muzzle-flash).
// Beats kept: a shotgun blast out of a muzzle `height` above the floor — a wide ragged fan of flame that cools over
// the three upstream 1/30 s frames, ten pellet streaks dragging hot tails off the muzzle, sparks and burning wad
// flung wide, a heavy rolling smoke cloud that shoves forward, slows, swells and lifts (lit by the blast while it is
// young), and the red shell kicked out on the pump beat 0.42 s.
//
// Upstream runs 3.2 s; the late cooling tail is compressed into 2.4 s (§2 时长策略): the fire beat (0 s), the pump
// (0.42 s) and the pellet window (0..0.2 s) are untouched, the smoke lives are scaled into the shorter tail and the
// shell fade is pulled in so the last frame before 2.4 s is still painted. The compression is stated in
// `description` and in `debug.timeline.upstreamDuration`.
//
// Oblique rebuild:
//   * the fan is a camera-facing sprite rotated to the *projected* aim and anchored to the CURRENT hand
//     (`resolveAnchor("caster","hand",t)`), so the muzzle follows the caster / facing; `debug.fanAt` exposes the
//     axis and the 10 lobe angles (their spread is the "wide fan" the acceptance suite asserts);
//   * pellets are world-space streaks: each pellet has its own spread angle around the ground facing, a world speed
//     and a fixed-age tail, so the spray survives jump-to-time and is visibly wider than the aim line;
//   * the smoke puffs, sparks, wad embers, pump shell and the dust the bouncing shell kicks up all live in world
//     coordinates (x/y ground + rising world z for smoke); the smoke chain pushes forward, drags to a stop and lifts,
//     exactly like the upstream `Smoke` recipe, so it rolls instead of following the gun;
//   * the shell is a closed-form ballistic body with real world z: it leaves the port on the 0.42 s pump, falls,
//     bounces once, slides to a stop and keeps lying on the floor until the compressed end.

import { TAU, clamp, fitPalette, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, glowPx, groundDisc, linePx, orientedSprite, projectWorld, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/projectiles/muzzle-shotgun.js";

export const id = "muzzle-shotgun";
export const name = "霰弹枪口焰";
export const referenceEffectId = "pixelfx:projectiles/muzzle-shotgun";
export const duration = 2.4; // compressed tail: upstream 3.2 s (see debug.timeline.upstreamDuration)
export const loop = false;
export const defaultSeed = 5; // upstream options.seed
export const description =
  "霰弹枪口：宽扇火焰（三段冷却，相机朝向精灵按投影朝向旋转、锚定当前手部）+ 10 道弹丸流线 + 16 火星/7 燃烧弹垫 + " +
  "厚重滚烟 + 0.42s 泵动红壳（世界 z 落地反弹后停住）；压缩尾段（上游 3.2s → 2.4s，发射/泵动节拍不变）。";

export const keyframes = Object.freeze([
  { t: 0.0, label: "白热扇焰（取当前手部）" },
  { t: 0.05, label: "宽扇展开" },
  { t: 0.12, label: "弹丸流线离膛" },
  { t: 0.42, label: "泵动弹壳" },
  { t: 0.9, label: "浓烟翻滚" },
  { t: 1.5, label: "弹壳落定" },
  { t: 2.2, label: "余烟压尾" },
]);

// ---- timeline (seconds) -------------------------------------------------------------------------
const DURATION = duration;
const UPSTREAM_DURATION = 3.2;
const FIRE = 0; // upstream blast on the first frame
const HERO_FRAME = 1 / 30;
const COOL_FRAME = 2 / 30;
const SPREAD_FRAME = 3 / 30;
const FLASH_LIFE = 0.12; // the three upstream 1/30 s frames (0..0.1 s) + a short cooling fade
const PELLET_LIFE = 0.24; // upstream `t < 0.2` pellet window, a touch longer so the streaks read
const PUMP = 0.42; // upstream `shell.t0`: the pump throws the spent shell
const SPARK_LIFE = 0.3;
const EMBER_LIFE = 0.72;
const SMOKE_LIFE_SCALE = 0.8; // upstream puffs live 2.1..2.9 s -> 1.68..2.32 s inside the 2.4 s cut
const SMOKE_FADE_START = 1.95;
const SMOKE_FADE_END = 2.36;
const SMOKE_ITEM_END = 2.37;
const GRAVITY = 320;
const SHELL_BOUNCE = 0.35;
const SHELL_FADE_START = 2.08;
const SHELL_FADE_END = 2.39;

const EAST = Object.freeze({ x: 1, y: 0 });
const WHITE = "#ffffff";
const INK = "#0b0a10";

// ---- palettes (the upstream defaults, resampled) -------------------------------------------------
const REF_FIRE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const REF_SMOKE = Array.isArray(original.meta.options?.smoke)
  ? original.meta.options.smoke
  : ["#221e2a", "#36313f", "#4e4858", "#6a6474", "#888192", "#a8a1b1", "#c8c1cf"];
const REF_SHELL = Array.isArray(original.meta.options?.shell) ? original.meta.options.shell : ["#4a0f14", "#9a1e22", "#d8423a", "#8c5c1c", "#e9b54a"];
const FIRE_RAMP = fitPalette(REF_FIRE, 9);
const SMOKE = fitPalette(REF_SMOKE, 7);
const SHELL = fitPalette(REF_SHELL, 5);

const rightOf = (facing) => ({ x: -facing.y, y: facing.x });

// ---- fixed-time capture -------------------------------------------------------------------------

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 16 });
const fallbackFeet = (facing) => ({ x: facing.x * 4, y: facing.y * 4, z: 0 });

/** The blast's committed emitters, queried once at the fixed fire time (muzzle hand + caster feet). */
export function castAnchors(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing);
  return Object.freeze({
    muzzle: Object.freeze(anchorOf(resolveAnchor, "caster", "hand", FIRE, fallbackHand(f))),
    casterFeet: Object.freeze(anchorOf(resolveAnchor, "caster", "feet", FIRE, fallbackFeet(f))),
  });
}

/** Current muzzle anchor at t (the live muzzle the fan follows) + ground aim / right vectors. */
export function muzzleAt(resolveAnchor, facing = EAST, t = FIRE) {
  const f = normalizeFacing(facing);
  const time = Number.isFinite(t) ? t : FIRE;
  return { t: time, muzzle: anchorOf(resolveAnchor, "caster", "hand", time, fallbackHand(f)), aim: f, right: rightOf(f) };
}

/** Screen-space heading of the horizontally-aimed gun (projected facing direction on the floor plane). */
export function screenHeading(project, facing = EAST, muzzle = { x: 0, y: 0, z: 0 }) {
  const f = normalizeFacing(facing);
  const a = projectWorld(project, muzzle);
  const b = projectWorld(project, { x: muzzle.x + f.x * 8, y: muzzle.y + f.y * 8, z: muzzle.z });
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) < 1e-6) return 0;
  return Math.atan2(dy, dx);
}

// ---- the wide fan sprite (camera-facing, local +x = projected aim) -------------------------------

/**
 * The upstream `fan()` recipe: a fat fireball at the muzzle plus nine ragged tongues across a ±0.575 rad cone,
 * with two side flares on the hero frame. Frame 1 is the white-hot hero, 2 the cooling fan, 3 the spreading gas.
 * Angles are relative to the aim; `debug.fanAt` exposes them so the acceptance suite can assert the cone width.
 */
export function fanLobes(seed = defaultSeed, frame = 1) {
  const S = sanitizeSeed(seed, defaultSeed);
  const kScale = frame === 1 ? 1 : frame === 2 ? 0.82 : 0.55;
  const wScale = frame === 1 ? 1 : 1.25;
  const size = 0.9;
  const list = [{ off: 0.5, a: 0, len: 11 * kScale * size, wid: 3.6 * wScale * size, core: frame === 1 ? 0.5 : 0.24 }];
  for (let i = 0; i < 9; i += 1) {
    const u = i / 8 - 0.5;
    const a = u * 1.15 + (rand(S, i, 1) - 0.5) * 0.12;
    const len = (17 + 11 * (1 - Math.abs(u) * 1.4) + rand(S, i, 2) * 7) * kScale * size;
    const wid = (1.7 + rand(S, i, 3)) * wScale * size;
    list.push({ off: 2, a, len, wid, core: frame === 1 ? 0.32 : 0 });
  }
  if (frame === 1) {
    for (const side of [-1, 1]) {
      list.push({ off: 1, a: side * (1.6 + rand(S, 27 + (side > 0 ? 1 : 0), 1) * 0.4), len: (5 + rand(S, 29, 1) * 3) * size, wid: 1.2 * size, core: 0 });
    }
  }
  return list;
}

/** Rasterise the fan lobes into a rotated pixel list (same profile-based fill the pistol flash uses). */
export function fanPixels(seed = defaultSeed, frame = 1) {
  const S = sanitizeSeed(seed, defaultSeed);
  const lobes = fanLobes(S, frame);
  const C =
    frame === 1 ? [WHITE, FIRE_RAMP[7], FIRE_RAMP[6], FIRE_RAMP[3]] : frame === 2 ? [FIRE_RAMP[7], FIRE_RAMP[6], FIRE_RAMP[4], FIRE_RAMP[2]] : [FIRE_RAMP[5], FIRE_RAMP[4], FIRE_RAMP[3], FIRE_RAMP[1]];
  let ext = 2;
  for (const l of lobes) ext = Math.max(ext, l.off + Math.abs(Math.cos(l.a)) * l.len + Math.abs(Math.sin(l.a)) * l.wid + 2);
  const profile = (l, u) => l.wid * Math.pow(Math.max(0, 1 - u / Math.max(0.001, l.len)), 0.8) * Math.min(1, 0.45 + (u / Math.max(0.001, l.len)) * 3);
  const out = [];
  const R = Math.ceil(ext);
  for (let dy = -R; dy <= R; dy += 1) {
    for (let dx = -R; dx <= R; dx += 1) {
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
        if (lu < l.len * Math.max(0.2, l.core) && Math.abs(lv) <= rr * 0.5) hot = true;
        if (mm > rr * 0.4) warm = true;
      }
      const dm = 2.2 - Math.hypot(dx - 0.5, dy);
      if (dm > m) m = dm;
      if (dm > 0.8) hot = true;
      if (m < -0.85) continue;
      out.push([dx, dy, m < 0 ? C[3] : hot ? C[0] : warm ? C[1] : C[2], 1]);
    }
  }
  return out;
}

/** Fan geometry at a given frame: axis/heading (screen), the lobe angles, and the forward cone width. */
export function fanAt(project, facing = EAST, muzzle = { x: 0, y: 0, z: 0 }, frame = 1, seed = defaultSeed) {
  const lobes = fanLobes(seed, frame);
  const axis = screenHeading(project, facing, muzzle);
  const angles = lobes.map((lobe) => lobe.a);
  // the "wide fan" is the forward cone of ragged tongues; the two far side flares / back rays are not part of it
  const forwardAngles = angles.filter((a) => Math.abs(a) <= 1.3);
  return {
    axis,
    center: projectWorld(project, muzzle),
    angles,
    forwardAngles,
    screenAngles: angles.map((a) => axis + a),
    spread: Math.max(...angles) - Math.min(...angles),
    forwardSpread: Math.max(...forwardAngles) - Math.min(...forwardAngles),
    reach: Math.max(...lobes.map((lobe) => lobe.off + lobe.len)),
    lobes,
  };
}

// ---- pellet streaks (world-space, committed at the fire beat) ------------------------------------

const PELLET_COUNT = 10;

/** The ten pellets: a tight spray around the ground facing, each with its own speed and hot tail. */
export function pelletSpecs(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: PELLET_COUNT }, (_, i) => ({
    i,
    a: randRange(S, i, 601, -0.13, 0.13),
    speed: randRange(S, i, 602, 320, 400),
    d0: randRange(S, i, 603, 0, 4),
    z0: randRange(S, i, 604, -0.5, 0.7),
    drop: randRange(S, i, 605, 4, 12),
  }));
}

/** World head/tail of pellet i at effect-local time t (null outside the pellet window). */
export function pelletAt(spec, anchors, facing, t) {
  const age = t - FIRE;
  if (age < 0 || age > PELLET_LIFE) return null;
  const f = normalizeFacing(facing);
  const ca = Math.cos(spec.a);
  const sa = Math.sin(spec.a);
  const dx = f.x * ca - f.y * sa;
  const dy = f.y * ca + f.x * sa;
  const headDist = 6 + spec.d0 + spec.speed * age;
  const tailDist = Math.max(4, headDist - 26);
  const at = (dist) => ({
    x: anchors.muzzle.x + dx * dist,
    y: anchors.muzzle.y + dy * dist,
    z: Math.max(0.4, anchors.muzzle.z + spec.z0 - spec.drop * age - 0.5 * 60 * age * age),
  });
  return { age, u: age / PELLET_LIFE, head: at(headDist), tail: at(tailDist), dist: headDist };
}

// ---- sparks / burning wad (world space) ---------------------------------------------------------

const SPARK_COUNT = 16;
const EMBER_COUNT = 7;

/** The sparks flung wide by the blast: fast, short-lived, falling as they cool. */
export function sparksAt(anchors, facing, t, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const age = t - FIRE;
  const out = [];
  if (age < 0) return out;
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    const life = randRange(S, i, 701, 0.08, SPARK_LIFE);
    if (age > life) continue;
    const ang = randRange(S, i, 702, -0.55, 0.55);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const speed = randRange(S, i, 703, 72, 184);
    const dx = f.x * ca - f.y * sa;
    const dy = f.y * ca + f.x * sa;
    out.push({
      i,
      u: age / life,
      world: {
        x: anchors.muzzle.x + dx * speed * age,
        y: anchors.muzzle.y + dy * speed * age,
        z: Math.max(0.4, anchors.muzzle.z + randRange(S, i, 704, -6, 20) * age - 0.5 * 240 * age * age),
      },
    });
  }
  return out;
}

/** The burning wad / slow embers: they fall to the floor and bounce before cooling out. */
export function embersAt(anchors, facing, t, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const age = t - FIRE;
  const out = [];
  if (age < 0) return out;
  for (let i = 0; i < EMBER_COUNT; i += 1) {
    const life = randRange(S, i, 711, 0.4, EMBER_LIFE);
    if (age > life) continue;
    const ang = randRange(S, i, 712, -0.5, 0.3);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const speed = randRange(S, i, 713, 28, 80);
    const body = ballisticBody(
      {
        x0: anchors.muzzle.x,
        y0: anchors.muzzle.y,
        z0: anchors.muzzle.z - 1,
        vx: (f.x * ca - f.y * sa) * speed,
        vy: (f.y * ca + f.x * sa) * speed,
        vz: randRange(S, i, 714, 10, 46),
      },
      age,
      GRAVITY,
      0.3,
    );
    out.push({ i, u: age / life, body });
  }
  return out;
}

/** A generic world-space ballistic body with up to `maxHops` floor bounces (shared by embers / dust). */
export function ballisticBody(spec, age, gravity = GRAVITY, bounce = 0.35, maxHops = 4) {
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
      const s = (1 - Math.exp(-7 * a)) / 7;
      x += vx * 0.6 * s;
      y += vy * 0.6 * s;
      return { x, y, z: 0, hops };
    }
  }
  return { x, y, z: 0, hops };
}

// ---- heavy rolling smoke ------------------------------------------------------------------------

const BLAST_PUFFS = 26;
const WISP_PUFFS = 6;

/**
 * The upstream smoke cloud: 26 heavy puffs shoved forward that slow, roll, swell and lift (lit by the blast while
 * young), plus 6 late wisps that curl up. Lifetimes are scaled by SMOKE_LIFE_SCALE so the whole cloud is gone before
 * the compressed 2.4 s end; the emission times are untouched.
 */
export function smokePuffs(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let i = 0; i < BLAST_PUFFS; i += 1) {
    const a = randRange(S, i, 801, -0.45, 0.35);
    const sp = randRange(S, i, 802, 25, 97) * (i < 8 ? 1.15 : 0.8);
    list.push({
      i: list.length,
      kind: "blast",
      delay: randRange(S, i, 803, 0, 0.04),
      life: randRange(S, i, 804, 2.1, 2.9) * SMOKE_LIFE_SCALE,
      a,
      forward: Math.cos(a) * sp,
      side: Math.sin(a) * sp * 0.6,
      up: randRange(S, i, 805, -8, 8),
      lift: 0.42 * randRange(S, i, 806, 9, 15) + 3,
      drag: randRange(S, i, 807, 2.6, 3.6),
      r0: randRange(S, i, 808, 2.5, 3.5),
      r1: randRange(S, i, 809, 7, 12.5),
      grow: randRange(S, i, 810, 1.8, 2.8),
      alpha: randRange(S, i, 811, 0.5, 0.66),
      warm: 1,
      sway: randRange(S, i, 812, 0, 1),
      phase: rand(S, i, 813) * TAU,
    });
  }
  for (let i = 0; i < WISP_PUFFS; i += 1) {
    const a = randRange(S, i, 821, -0.5, 0.3);
    const sp = randRange(S, i, 822, 18, 66);
    list.push({
      i: list.length,
      kind: "wisp",
      delay: 0.08 + i * 0.05,
      life: randRange(S, i, 823, 1.8, 2.4) * SMOKE_LIFE_SCALE,
      a,
      forward: Math.cos(a) * sp,
      side: Math.sin(a) * sp * 0.7,
      up: randRange(S, i, 824, 6, 18),
      lift: 0.42 * randRange(S, i, 825, 8, 14) + 2,
      drag: 2,
      r0: 1.5,
      r1: randRange(S, i, 826, 4, 6),
      grow: 1.5,
      alpha: 0.46,
      warm: 0.6,
      sway: randRange(S, i, 827, 0, 1.2),
      phase: rand(S, i, 828) * TAU,
    });
  }
  return list;
}

/** Pure state of one smoke puff at effect-local time t (world point, radius, alpha), or inactive. */
export function smokeAt(anchors, puff, t) {
  const age = t - FIRE - puff.delay;
  if (age <= 0 || age >= puff.life) return { active: false, age, u: 0, world: null, r: 0, alpha: 0, warm: 0 };
  const u = age / puff.life;
  const forward = (puff.forward * (1 - Math.exp(-puff.drag * age))) / puff.drag;
  const right = (puff.side * (1 - Math.exp(-puff.drag * age))) / puff.drag;
  const sway = Math.sin(age * 1.3 + puff.phase) * puff.sway * Math.min(1, age * 0.8);
  const lift = (puff.up * (1 - Math.exp(-2.4 * age))) / 2.4 + (puff.lift * age * age) / 2;
  const world = {
    x: anchors.muzzle.x + anchors.aim.x * forward + rightOf(anchors.aim).x * (right + sway),
    y: anchors.muzzle.y + anchors.aim.y * forward + rightOf(anchors.aim).y * (right + sway),
    z: anchors.muzzle.z + lift,
  };
  const r = puff.r0 + (puff.r1 - puff.r0) * (1 - Math.exp(-puff.grow * age));
  const tailFade = 1 - smooth(SMOKE_FADE_START, SMOKE_FADE_END, t);
  const alpha = puff.alpha * Math.min(1, age * 10) * Math.pow(1 - u, 1.25) * tailFade;
  const warm = puff.warm * Math.exp(-age * 3.2);
  return { active: true, age, u, world, r, alpha, warm };
}

export function smokeStates(t, seed = defaultSeed, anchors = castAnchors(null, EAST), facing = EAST) {
  const emitter = { muzzle: anchors.muzzle, aim: normalizeFacing(facing) };
  return smokePuffs(seed)
    .map((puff) => ({ puff, state: smokeAt(emitter, puff, t) }))
    .filter((entry) => entry.state.active);
}

// ---- pump shell: closed-form ballistic body (world z, one floor bounce, slide to rest) ------------

/**
 * The red hull with its brass head, kicked out when the pump cycles at 0.42 s: up and back, tumbling, falling to
 * the world floor, one bounce, then lying on the floor. Closed form in the shell's own AGE (seconds since the pump),
 * so any t can be reconstructed. `at(t)` takes absolute effect time.
 */
export function shellOf(seed = defaultSeed, anchors = castAnchors(null, EAST), facing = EAST) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const side = rand(S, 2, 901) < 0.5 ? 1 : -1;
  const back = randRange(S, 2, 902, 26, 48);
  const sideSpeed = side * randRange(S, 2, 903, 5, 16);
  const vx = -f.x * back + right.x * sideSpeed;
  const vy = -f.y * back + right.y * sideSpeed;
  const vz = randRange(S, 2, 904, 110, 150);
  const z0 = Math.max(2, anchors.muzzle.z - 1);
  const x0 = anchors.muzzle.x - f.x * 5 + right.x * side * 2;
  const y0 = anchors.muzzle.y - f.y * 5 + right.y * side * 2;
  const spin = randRange(S, 2, 905, 16, 26) * side;
  const spin0 = rand(S, 2, 906) * TAU;
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * GRAVITY * z0)) / GRAVITY;
  const downSpeed = Math.max(0, GRAVITY * tg1 - vz);
  let vz2 = downSpeed * SHELL_BOUNCE;
  if (vz2 < 20) vz2 = 0;
  const tg2 = (2 * vz2) / GRAVITY;
  const restT = tg1 + tg2;
  const p1 = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: p1.x + vx * 0.55 * tg2, y: p1.y + vy * 0.55 * tg2 };
  const zAt = (age) => {
    if (age <= 0) return z0;
    if (age <= tg1) return Math.max(0, z0 + vz * age - 0.5 * GRAVITY * age * age);
    if (age <= restT) {
      const a = age - tg1;
      return Math.max(0, vz2 * a - 0.5 * GRAVITY * a * a);
    }
    return 0;
  };
  const groundAt = (age) => {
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
  const angleAt = (age) => {
    if (age <= 0) return spin0;
    if (age <= tg1) return spin0 + spin * age;
    if (age <= restT) return spin0 + spin * tg1 + spin * 0.6 * (age - tg1);
    const settled = spin0 + spin * tg1 + spin * 0.6 * tg2;
    return Math.round(settled / Math.PI) * Math.PI;
  };
  const spawnT = FIRE + PUMP;
  return {
    spawnT,
    pumpT: PUMP,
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
    landT: spawnT + tg1,
    rest,
    zAt,
    groundAt,
    angleAt,
    at(t) {
      const age = t - spawnT;
      return { z: zAt(age), ground: groundAt(age), angle: angleAt(age), rest: age >= restT, pumped: age >= 0, age };
    },
  };
}

// ---- drawing ------------------------------------------------------------------------------------

function drawFan(ctx, project, muzzle, heading, pixels, alpha) {
  const p = projectWorld(project, muzzle);
  glowPx(ctx, p.x, p.y, 20, FIRE_RAMP[4], 0.34 * alpha);
  glowPx(ctx, p.x, p.y, 9, WHITE, 0.44 * alpha);
  orientedSprite(ctx, p.x, p.y, heading, pixels, alpha);
  sparkle(ctx, p.x, p.y, 2, WHITE, FIRE_RAMP[7], 0.85 * alpha);
}

function drawFloorLight(ctx, project, anchors, time) {
  const k = clamp(1 - time / 0.34);
  if (k <= 0.01) return;
  const floor = { x: anchors.muzzle.x, y: anchors.muzzle.y };
  groundDisc(ctx, project, floor, 12 + 7 * k, {
    step: 2,
    alphaAt: (u) => 0.22 * k * (1 - u) * (1 - u),
    colorAt: () => FIRE_RAMP[3],
  });
  const p = projectWorld(project, { x: floor.x, y: floor.y, z: 0.5 });
  glowPx(ctx, p.x, p.y, 14 + 10 * k, FIRE_RAMP[3], 0.18 * k);
}

function drawPellets(ctx, project, anchors, facing, time, seed) {
  for (const spec of pelletSpecs(seed)) {
    const shot = pelletAt(spec, anchors, facing, time);
    if (!shot) continue;
    const head = projectWorld(project, shot.head);
    const tail = projectWorld(project, shot.tail);
    const u = shot.u;
    const color = u < 0.25 ? WHITE : u < 0.5 ? FIRE_RAMP[7] : u < 0.78 ? FIRE_RAMP[5] : FIRE_RAMP[3];
    linePx(ctx, tail.x, tail.y, head.x, head.y, color, 1 - u * 0.55);
    px(ctx, head.x, head.y, u < 0.4 ? WHITE : FIRE_RAMP[6], 1 - u * 0.4);
    if (u < 0.5) glowPx(ctx, head.x, head.y, 4 + 3 * (1 - u), FIRE_RAMP[5], 0.3 * (1 - u));
  }
}

function drawSparks(ctx, project, sparks) {
  for (const spark of sparks) {
    const p = projectWorld(project, spark.world);
    px(ctx, p.x, p.y, spark.u < 0.4 ? WHITE : spark.u < 0.72 ? FIRE_RAMP[6] : FIRE_RAMP[4], 1 - spark.u * 0.85);
    if (spark.u < 0.3) glowPx(ctx, p.x, p.y, 3, FIRE_RAMP[5], 0.18 * (1 - spark.u / 0.3));
  }
}

function drawEmbers(ctx, project, embers) {
  for (const ember of embers) {
    const p = projectWorld(project, ember.body);
    const u = ember.u;
    if (ember.body.z > 0.5) {
      px(ctx, p.x, p.y, u < 0.5 ? FIRE_RAMP[6] : FIRE_RAMP[4], 1 - u * 0.7);
    } else {
      px(ctx, p.x, p.y, u < 0.6 ? FIRE_RAMP[3] : SMOKE[3], 1 - u * 0.8);
      if (ember.body.hops > 0 && u < 0.6) px(ctx, p.x + 1, p.y, FIRE_RAMP[2], (1 - u) * 0.7);
    }
  }
}

function drawSmoke(ctx, project, time, seed, anchors, facing) {
  for (const { puff, state } of smokeStates(time, seed, anchors, facing)) {
    const p = projectWorld(project, state.world);
    const r = state.r;
    if (r < 0.6 || state.alpha <= 0.015) continue;
    const lit = state.warm;
    // a heavy rolling cloud: dark body, mid body, lit crown while the blast is still hot
    disc(ctx, p.x, p.y, r, SMOKE[1], state.alpha * 0.5);
    disc(ctx, p.x - r * 0.1, p.y - r * 0.14, r * 0.78, lit > 0.2 ? mixHex(SMOKE[2], FIRE_RAMP[3], Math.min(0.4, lit * 0.4)) : SMOKE[2], state.alpha * 0.62);
    if (r > 2) {
      disc(ctx, p.x - r * 0.24, p.y - r * 0.3, r * 0.52, lit > 0.35 ? mixHex(SMOKE[4], FIRE_RAMP[4], Math.min(0.5, lit * 0.5)) : SMOKE[4], state.alpha * 0.55);
    }
    if (lit > 0.5 && r > 1.6) {
      disc(ctx, p.x - r * 0.3, p.y - r * 0.36, r * 0.3, FIRE_RAMP[4], state.alpha * 0.5 * (lit - 0.5) * 2);
    }
    if (puff.kind === "wisp" && state.u < 0.35) {
      px(ctx, p.x - r * 0.5, p.y - r * 0.7, SMOKE[5], state.alpha * 0.5);
    }
  }
}

function drawShell(ctx, project, time, shell, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fade = 1 - 0.8 * smooth(SHELL_FADE_START, SHELL_FADE_END, time);
  if (fade <= 0.04 || time < shell.spawnT) return;
  const age = time - shell.spawnT;
  const z = shell.zAt(age);
  const ground = shell.groundAt(age);
  const angle = shell.angleAt(age);
  // red hull + brass head, local +x = the hull's long axis
  const hull = [
    [-2, 0, SHELL[1], 1],
    [-1, 0, SHELL[2], 1],
    [0, 0, SHELL[0], 1],
    [1, 0, SHELL[3], 1],
    [2, 0, SHELL[4], 1],
  ];
  if (z > 0.5) {
    const p = projectWorld(project, { x: ground.x, y: ground.y, z });
    orientedSprite(ctx, p.x, p.y, angle, hull, fade);
    if (rand(S, Math.floor(time * 30), 911) > 0.5) px(ctx, p.x - 1, p.y - 1, SHELL[2], 0.3 * fade);
    for (const hitT of [shell.landT, shell.spawnT + shell.restT]) {
      const hitAge = time - hitT;
      if (hitAge >= 0 && hitAge < 0.08) {
        const k = 1 - hitAge / 0.08;
        sparkle(ctx, p.x, p.y, 1, WHITE, SHELL[4], 0.8 * k * fade);
        glowPx(ctx, p.x, p.y, 5, SHELL[4], 0.4 * k * fade);
      }
    }
  } else {
    const p = projectWorld(project, { x: ground.x, y: ground.y, z: 0.4 });
    px(ctx, p.x - 1, p.y, SHELL[2], fade);
    px(ctx, p.x, p.y, SHELL[1], fade);
    px(ctx, p.x + 1, p.y, SHELL[3], fade);
    px(ctx, p.x + 2, p.y, SHELL[4], fade);
    px(ctx, p.x, p.y + 1, INK, fade * 0.5);
    const landAge = time - (shell.spawnT + shell.restT);
    if (landAge >= 0 && landAge < 0.25) {
      const k = (1 - landAge / 0.25) * fade;
      px(ctx, p.x - 2, p.y + 1, SMOKE[3], 0.4 * k);
      px(ctx, p.x + 3, p.y + 1, SMOKE[2], 0.32 * k);
    }
  }
}

function drawShellDust(ctx, project, time, shell) {
  for (const hitT of [shell.landT, shell.spawnT + shell.restT]) {
    const age = time - hitT;
    if (age < 0 || age > 0.4) continue;
    const u = age / 0.4;
    const ground = shell.groundAt(hitT - shell.spawnT);
    groundDisc(ctx, project, ground, 2 + 6 * Math.min(1, age / 0.14), {
      step: 1,
      alphaAt: (d) => 0.32 * (1 - u) * (1 - d),
      colorAt: () => SMOKE[3],
    });
    const p = projectWorld(project, { x: ground.x, y: ground.y, z: 0.6 + age * 7 });
    px(ctx, p.x, p.y, SMOKE[4], 0.32 * (1 - u));
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const anchors = castAnchors(resolveAnchor, facing);
  const muzzle = muzzleAt(resolveAnchor, facing, time).muzzle;
  const shell = shellOf(seed, anchors, facing);
  const items = [];

  // ---- ground layer: floor light flood + shell landing dust -------------------------------------
  if (time < 0.36) {
    items.push({
      id: "shotgun-floor-light",
      layer: "ground",
      groundPoint: { x: muzzle.x, y: muzzle.y },
      draw(ctx, project) {
        drawFloorLight(ctx, project, anchors, time);
      },
    });
  }
  if (time >= shell.landT - 0.01) {
    items.push({
      id: "shotgun-shell-dust",
      layer: "ground",
      groundPoint: { x: shell.rest.x, y: shell.rest.y },
      draw(ctx, project) {
        drawShellDust(ctx, project, time, shell);
      },
    });
  }

  // ---- world layer: fan, pellets, sparks/embers, smoke, pump shell -------------------------------
  if (time < FLASH_LIFE) {
    const age = time - FIRE;
    const frame = age < HERO_FRAME ? 1 : age < COOL_FRAME ? 2 : 3;
    const pixels = fanPixels(seed, frame);
    const alpha = frame === 1 ? 1 : frame === 2 ? 0.95 : 1 - 0.6 * clamp((age - COOL_FRAME) / (SPREAD_FRAME - COOL_FRAME + 0.01));
    items.push({
      id: "shotgun-fan",
      layer: "world",
      groundPoint: { x: muzzle.x, y: muzzle.y },
      actor: "caster",
      relativeOrder: 1,
      muzzleWorld: { ...muzzle },
      fireAge: age,
      fanFrame: frame,
      draw(ctx, project) {
        const heading = screenHeading(project, facing, muzzle);
        drawFan(ctx, project, muzzle, heading, pixels, clamp(alpha));
      },
    });
  }
  if (time < PELLET_LIFE + 0.02) {
    items.push({
      id: "shotgun-pellets",
      layer: "world",
      groundPoint: { x: anchors.muzzle.x, y: anchors.muzzle.y },
      draw(ctx, project) {
        drawPellets(ctx, project, anchors, facing, time, seed);
      },
    });
  }
  const sparks = sparksAt(anchors, facing, time, seed);
  if (sparks.length) {
    items.push({
      id: "shotgun-sparks",
      layer: "world",
      groundPoint: { x: anchors.muzzle.x, y: anchors.muzzle.y },
      draw(ctx, project) {
        drawSparks(ctx, project, sparks);
      },
    });
  }
  const embers = embersAt(anchors, facing, time, seed);
  if (embers.length) {
    items.push({
      id: "shotgun-embers",
      layer: "world",
      groundPoint: { x: anchors.muzzle.x, y: anchors.muzzle.y },
      draw(ctx, project) {
        drawEmbers(ctx, project, embers);
      },
    });
  }
  if (time < SMOKE_ITEM_END) {
    items.push({
      id: "shotgun-smoke",
      layer: "world",
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawSmoke(ctx, project, time, seed, anchors, facing);
      },
    });
  }
  if (time >= shell.spawnT) {
    items.push({
      id: "shotgun-shell",
      layer: "world",
      groundPoint: shell.groundAt(time - shell.spawnT),
      pumped: true,
      draw(ctx, project) {
        drawShell(ctx, project, time, shell, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx projectiles/muzzle-shotgun, MIT) for the horizontal reference canvas. */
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

/** Pure state at effect-local time t (acceptance suite: muzzle / fan / pellets / smoke / shell). */
export function stateAt({ resolveAnchor, t, facing = EAST, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = normalizeFacing(facing);
  const anchors = castAnchors(resolveAnchor, f);
  const shell = shellOf(seed, anchors, f);
  return {
    t: time,
    muzzle: muzzleAt(resolveAnchor, f, time).muzzle,
    anchors,
    fanActive: time < FLASH_LIFE,
    pellets: pelletSpecs(seed)
      .map((spec) => ({ spec, shot: pelletAt(spec, anchors, f, time) }))
      .filter((entry) => entry.shot),
    smoke: smokeStates(time, seed, anchors, f),
    sparks: sparksAt(anchors, f, time, seed),
    embers: embersAt(anchors, f, time, seed),
    shell: shell.at(time),
    shellSpec: shell,
  };
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    upstreamDuration: UPSTREAM_DURATION,
    fireT: FIRE,
    heroFrame: HERO_FRAME,
    coolFrame: COOL_FRAME,
    spreadFrame: SPREAD_FRAME,
    flashLife: FLASH_LIFE,
    pelletLife: PELLET_LIFE,
    pumpT: PUMP,
    sparkLife: SPARK_LIFE,
    emberLife: EMBER_LIFE,
    smokeLifeScale: SMOKE_LIFE_SCALE,
    smokeFadeStart: SMOKE_FADE_START,
    smokeFadeEnd: SMOKE_FADE_END,
    smokeItemEnd: SMOKE_ITEM_END,
    shellBounce: SHELL_BOUNCE,
    shellFadeStart: SHELL_FADE_START,
    shellFadeEnd: SHELL_FADE_END,
    gravity: GRAVITY,
  }),
  castAnchors,
  muzzleAt,
  screenHeading,
  fanLobes,
  fanPixels,
  fanAt,
  pelletSpecs,
  pelletAt,
  sparksAt,
  embersAt,
  ballisticBody,
  smokePuffs,
  smokeAt,
  smokeStates,
  shellOf,
  stateAt,
  palettes: Object.freeze({ fire: FIRE, smoke: SMOKE, shell: SHELL }),
});