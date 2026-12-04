// Sample — pixelfx explosions/big-explosion, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/explosions/big-explosion.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept over its full 7.2 s one-shot: a ground blast with a
// white-hot dome / hero flash and a rolling ground ring, two later detonations climbing into the air, the fireball
// boiling up into a mushrooming smoke column, dust rolling out along the floor, rocks and burning brands thrown out
// and landing back on the ground (each with its own smoke/ember trail), the scorch mark, and the embers/smolder that
// keep glowing at the end.
//
// Oblique rebuild:
//   * the epicentre is committed to the *target's feet at t = 0* (`resolveAnchor("target", "feet", 0)`), i.e. the
//     blast goes off on the target; with no host resolver the fallback is the world origin (screen centre);
//   * every stage is closed-form and world-space: the plume puffs rise with an independent height z(t), rocks/brands
//     are ballistic bodies whose height is exactly 0 from their landing time on, and dust/ash/embers are hash-seeded
//     positions. A host can jump to any t (0.02 s flash or 6.6 s smoulder) and get the same frame;
//   * the ground shapes (flash pool, ground ring, scorch, dust band) are world discs/rings projected by the host; the
//     air rings and sparks are camera-facing primitives at projected world positions, like the fireball core in the
//     other samples;
//   * the three detonations climb along the facing/right basis, so switching the 8 ground directions changes the
//     blast pattern while the fireball and the debris stay anchored to the epicentre.
//
// The smoke/fire heights and debris landing times are exposed through `export const debug` for the acceptance tests.

import { PALETTES, TAU, clamp, ease, fitPalette, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, disc, ellipseFill, ellipseRing, glowPx, groundDisc, groundRing, projectWorld, px, sparkle, style, worldLine, worldPx } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/explosions/big-explosion.js";

export const id = "big-explosion";
export const name = "巨型爆炸";
export const referenceEffectId = "pixelfx:explosions/big-explosion";
export const duration = 7.2;
export const loop = false;
export const defaultSeed = 11;
export const description =
  "落地终点的地面爆点：白热穹顶/英雄闪白 → 火球滚起、蘑菇烟柱攀升 → 碎石与燃烧木片被抛出后落回地面（高度归零）、地面焦痕与余烬闷烧直到结束；完整 7.2s 长尾。";

export const keyframes = Object.freeze([
  { t: 0.02, label: "地面爆点 / 白热闪白" },
  { t: 0.13, label: "第二爆点爬升" },
  { t: 0.25, label: "第三爆点" },
  { t: 0.5, label: "冲击环扩散" },
  { t: 1.2, label: "火球升起" },
  { t: 2.2, label: "蘑菇烟柱 / 碎石落地" },
  { t: 3.6, label: "烟柱冷却" },
  { t: 5.4, label: "焦痕 / 余火" },
  { t: 6.8, label: "余烬闷烧" },
]);

// ---- timeline -----------------------------------------------------------------------------------
const DURATION = 7.2;
const FLASH_END = 0.045; // white hero dome
const DOME_END = 0.115; // the dome cools into fire
const FLARE_END = 0.24; // vertical hero flare
const RING_END = 0.5; // ground shock ring
const BAND_END = 0.6; // ground-hugging light band
const PLUME_RISE = 52; // world units the fireball climbs
const FIRE_END = 3.1; // the fireball is hot until ~3 s, smoke afterwards
const SMOKE_FADE1 = 6.6; // the smoke column is gone by here
const SCORCH_IN = 0.25;
const SCORCH_FADE0 = 5.6;
const SCORCH_FADE1 = 7.05;

// three detonations, a beat apart, climbing into the air (upstream BLASTS)
const BLASTS = Object.freeze([
  { t: 0, main: true, dz: 0, lateral: 0, forward: 0, rad: 30, power: 1.45 },
  { t: 0.13, main: false, dz: 22, lateral: -14, forward: 5, rad: 17, power: 0.9 },
  { t: 0.25, main: false, dz: 32, lateral: 12, forward: 9, rad: 15, power: 0.8 },
]);

// ---- composition: the detonation has to stay inside the gallery stage ----------------------------------------
// The epicentre is the target's foot anchor, and the gallery target sits right of stage centre (world x = 82 =>
// design x = 242 of 320, BATCH1 contract §5). The blast itself therefore stays committed to the epicentre, but
// the ground shock ring / light band / dome / flare are *placed per effect*: each one is capped to the room the
// 320x180 stage actually leaves around the epicentre, so every detonation beat is fully visible with a small
// margin instead of rolling off the right edge. The host projection is probed (1 world unit -> N design pixels)
// rather than a screen position hard-coded, so the clamp follows any affine host camera.
export const STAGE = Object.freeze({ width: 320, height: 180, margin: 4 });
const RING_R0 = 34; // shock-ring radius at t = 0
const RING_RMAX = 116; // ...and at the end of its 0.5 s growth (upstream's rolling ground ring)
const BAND_LEN = 66; // half-length of the floor light band
const DOME_R = 40; // white-hot hero dome radius (world units)
const FLARE_PAD = 14; // vertical headroom kept above the hero flare (sparkle + glow)

/** Ground scales of the host projection, probed through `project` (affine: 1 world unit -> fixed design pixels). */
function projectionScales(project) {
  const origin = project({ x: 0, y: 0, z: 0 });
  const xScale = Math.abs(project({ x: 1, y: 0, z: 0 }).x - origin.x) || 1;
  const depthScale = Math.abs(project({ x: 0, y: 1, z: 0 }).y - origin.y) || 0.55;
  const heightScale = Math.abs(project({ x: 0, y: 0, z: 1 }).y - origin.y) || 0.85;
  return { xScale, depthScale, heightScale };
}

/**
 * Room (world units) between the committed ground epicentre and the design frame, plus the per-effect sizes that
 * fit there while keeping STAGE.margin design pixels blank on every side of the stage.
 */
export function blastRoomOf(epicenter, project) {
  const { xScale, depthScale, heightScale } = projectionScales(project);
  const center = project({ x: epicenter.x, y: epicenter.y, z: 0 });
  const { width, height, margin } = STAGE;
  const room = {
    left: (center.x - margin) / xScale,
    right: (width - 1 - margin - center.x) / xScale,
    up: (center.y - margin) / depthScale,
    down: (height - 1 - margin - center.y) / depthScale,
  };
  const radius = Math.max(1, Math.min(room.left, room.right, room.up, room.down));
  return {
    center,
    room,
    /** Largest ground radius whose projected ring/disc still fits the stage with the margin. */
    radius,
    ringRadius: Math.max(1, Math.min(RING_RMAX, radius)),
    bandLength: Math.max(2, Math.min(BAND_LEN, radius)),
    domeRadius: Math.max(1, Math.min(DOME_R, radius)),
    flareHeight: Math.max(8, Math.min(72, (center.y - margin) / heightScale - FLARE_PAD)),
  };
}

const RAMP = fitPalette(PALETTES.fire, 8);
const SM = Object.freeze(["#83777f", "#6e6470", "#575060", "#3f3947", "#29242f"]);
const ST = Object.freeze({ light: "#6f6395", body: "#4a3f69", shade: "#2f2a3a", dust: mixHex("#8a8496", "#bdb6cc", 0.35) });
const TAIL = (t) => clamp((DURATION - t) / 0.05); // content is still visible at duration - 1/100 s

const rightOf = (f) => ({ x: -f.y, y: f.x });
const facingAngle = (f) => Math.atan2(f.y, f.x);

/** The blast point: the target's feet when the blast goes off (neutral world origin when there is no target). */
export function epicenterOf(resolveAnchor) {
  return anchorOf(resolveAnchor, "target", "feet", 0, { x: 0, y: 0, z: 0 });
}

/** The three detonation centres in world space, climbing along the facing/right basis. */
export function blastCentersOf(epicenter, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  return BLASTS.map((b) => ({
    ...b,
    world: {
      x: epicenter.x + f.x * b.forward + right.x * b.lateral,
      y: epicenter.y + f.y * b.forward + right.y * b.lateral,
      z: b.dz,
    },
  }));
}

// ---- deterministic specs ------------------------------------------------------------------------

/** The fireball's smoke/fire puffs: each rises on its own z(t) curve and cools from fire into smoke. */
export function plumeSpecs(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 34 }, (_, i) => ({
    i,
    tb: 0.02 + randRange(S, i, 1, 0, 0.4),
    ang: rand(S, i, 2) * TAU,
    r0: randRange(S, i, 3, 2, 12),
    z0: randRange(S, i, 4, 0, 12),
    size: randRange(S, i, 5, 4, 8),
    rise: randRange(S, i, 6, 0.85, 1.15),
    phase: rand(S, i, 7) * TAU,
    life: randRange(S, i, 8, 4.4, 6.5),
    heading: randRange(S, i, 9, -1, 1),
  }));
}

/** Active fireball puffs at time t: world position, drawn size, heat (1 hot fire -> 0 smoke) and alpha. */
export function plumeState(seed, t, epicenter, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const out = [];
  for (const s of plumeSpecs(seed)) {
    const age = t - s.tb;
    if (age < 0 || t > s.life) continue;
    const prog = ease.outCubic(clamp(age / 2.6));
    const r = s.r0 * (1 + 1.6 * prog) + 10 * smooth(1.6, 3.8, age) + 5 * smooth(3.8, 5.4, age);
    const ox = Math.cos(s.ang) * r;
    const oy = Math.sin(s.ang) * r;
    const drift = 2 + 4 * prog + Math.sin(age * 0.9 + s.phase) * 2.5 + s.heading * prog * 6;
    const world = {
      x: epicenter.x + f.x * (drift + oy) + right.x * ox,
      y: epicenter.y + f.y * (drift + oy) + right.y * ox,
      z: Math.max(1.5, 5 + s.z0 + PLUME_RISE * s.rise * prog + 6 * Math.sin(age * 1.6 + s.phase) + 7 * smooth(1.2, 2.6, age)),
    };
    const heat = clamp(1.18 - 0.4 * age);
    const alpha = smooth(s.tb, s.tb + 0.12, t) * (1 - smooth(s.life - 1.15, s.life, t));
    out.push({ i: s.i, world, sizePx: s.size * (1 + 0.75 * prog) + 2.5 * smooth(2.5, 5, age), heat, alpha });
  }
  return out;
}

/** The smoke/fire that boils up from the floor into the fireball (upstream `column` + `draft`). */
export function columnSpecs(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 26 }, (_, i) => ({
    i,
    tb: 0.1 + randRange(S, i, 31, 0, 4),
    ang: rand(S, i, 32) * TAU,
    r0: randRange(S, i, 33, 1, 9),
    speed: randRange(S, i, 34, 15, 32),
    size: randRange(S, i, 35, 4, 8),
    life: randRange(S, i, 36, 1.6, 2.6),
    phase: rand(S, i, 37) * TAU,
  }));
}

/** The "column" puffs at time t (they bridge the floor and the fireball). */
export function columnState(seed, t, epicenter, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const out = [];
  for (const s of columnSpecs(seed)) {
    const age = t - s.tb;
    if (age < 0 || age > s.life) continue;
    const r = s.r0 + age * 6;
    const world = {
      x: epicenter.x + right.x * Math.cos(s.ang) * r + f.x * (Math.sin(s.ang) * r + age * 3),
      y: epicenter.y + right.y * Math.cos(s.ang) * r + f.y * (Math.sin(s.ang) * r + age * 3),
      z: 3 + s.speed * age,
    };
    out.push({
      i: s.i,
      world,
      sizePx: s.size * (1 + age * 0.5),
      heat: clamp(1.05 - age * 1.3),
      alpha: smooth(0, 0.12, age) * (1 - smooth(s.life - 0.5, s.life, age)),
    });
  }
  return out;
}

/** Burning embers shed by the fireball (short-lived, they orbit and fall around it). */
export function emberSpecs(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 16 }, (_, i) => ({
    i,
    tb: 0.25 + randRange(S, i, 41, 0, 2.4),
    ang: rand(S, i, 42) * TAU,
    r0: randRange(S, i, 43, 16, 42),
    life: randRange(S, i, 44, 0.8, 1.7),
    spin: randRange(S, i, 45, -1.4, 1.4),
    vz: randRange(S, i, 46, 20, 55),
  }));
}

/** Ash flakes drifting down out of the cooling cloud (t 1.5-4.4 upstream, fading by the end). */
export function ashSpecs(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 14 }, (_, i) => ({
    i,
    tb: 1.5 + randRange(S, i, 51, 0, 2.6),
    ang: rand(S, i, 52) * TAU,
    r0: randRange(S, i, 53, 0, 34),
    life: randRange(S, i, 54, 1.3, 2.1),
    z0: randRange(S, i, 55, 46, 88),
    fall: randRange(S, i, 56, 9, 18),
    drift: randRange(S, i, 57, -4, 4),
  }));
}

/**
 * A world-space ballistic body: real height z(t), optional one bounce, and z = 0 exactly from `landT` on.
 * (Same closed-form helper the heavy-landing sample uses; debris/brands must land back on the floor.)
 */
function ballistic({ spawnT, x0, y0, vx, vy, vz, z0 = 0, g = 340, bounce = 0 }) {
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * g * z0)) / g;
  const vz2 = bounce > 0 ? bounce * vz : 0;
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
        const a2 = age - tg1;
        return Math.max(0, vz2 * a2 - 0.5 * g * a2 * a2);
      }
      return 0;
    },
    groundAt(t) {
      const age = t - spawnT;
      if (age <= 0) return { x: x0, y: y0 };
      if (age <= tg1) return { x: x0 + vx * age, y: y0 + vy * age };
      if (age <= tg1 + tg2) {
        const a2 = age - tg1;
        return { x: p1.x + vx * a2, y: p1.y + vy * a2 };
      }
      return { x: rest.x, y: rest.y };
    },
  };
}

/** 20 rocks (8 heavy) thrown out by the main blast: they arc out and land back on the floor. */
export function rocksOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const epicenter = epicenterOf(resolveAnchor);
  const f = normalizeFacing(facing);
  const fa = facingAngle(f);
  return Array.from({ length: 20 }, (_, i) => {
    const big = i < 8;
    const a = (i / 20) * TAU + randRange(S, i, 61, -0.17, 0.17);
    const speed = big ? randRange(S, i, 62, 14, 34) : randRange(S, i, 63, 22, 50);
    const body = ballistic({
      spawnT: randRange(S, i, 64, 0, 0.03),
      x0: epicenter.x + Math.cos(a) * randRange(S, i, 65, 1, 5),
      y0: epicenter.y + Math.sin(a) * randRange(S, i, 65, 1, 5),
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      vz: big ? randRange(S, i, 66, 130, 190) : randRange(S, i, 67, 150, 230),
      z0: randRange(S, i, 68, 1, 3),
      bounce: big ? 0.3 : 0.15,
      g: 340,
    });
    const hot = rand(S, i, 69);
    return {
      i,
      big,
      size: big ? 3 : 2,
      color: rand(S, i, 70) > 0.5 ? ST.light : ST.body,
      heat: hot > (big ? 0.45 : 0.78) ? randRange(S, i, 71, 0.45, 1) : 0,
      fa,
      ...body,
    };
  });
}

/** 6 burning brands: thrown out, they land and leave a small fire burning on the floor until the end. */
export function brandsOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const epicenter = epicenterOf(resolveAnchor);
  const f = normalizeFacing(facing);
  const fa = facingAngle(f);
  return Array.from({ length: 6 }, (_, i) => {
    const a = fa + Math.PI * 0.8 + randRange(S, i, 81, -0.7, 0.7) + (i - 2.5) * 0.5;
    const body = ballistic({
      spawnT: randRange(S, i, 82, 0, 0.02),
      x0: epicenter.x + Math.cos(a) * randRange(S, i, 83, 1, 4),
      y0: epicenter.y + Math.sin(a) * randRange(S, i, 83, 1, 4),
      vx: Math.cos(a) * randRange(S, i, 84, 26, 52),
      vy: Math.sin(a) * randRange(S, i, 84, 26, 52),
      vz: randRange(S, i, 85, 100, 170),
      z0: randRange(S, i, 86, 1, 3),
      bounce: 0.2,
      g: 340,
    });
    return { i, size: 1 + (i % 2), ...body };
  });
}

/** Grit and sparks (1 px, cheap): they stay grouped in one item each but keep real world positions. */
export function gritOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const epicenter = epicenterOf(resolveAnchor);
  const f = normalizeFacing(facing);
  return Array.from({ length: 40 }, (_, i) => {
    const a = rand(S, i, 91) * TAU;
    const speed = randRange(S, i, 92, 18, 62);
    return {
      i,
      color: rand(S, i, 93) > 0.55 ? ST.dust : ST.light,
      ...ballistic({
        spawnT: randRange(S, i, 94, 0, 0.06),
        x0: epicenter.x + Math.cos(a) * randRange(S, i, 95, 1, 6),
        y0: epicenter.y + Math.sin(a) * randRange(S, i, 95, 1, 6),
        vx: Math.cos(a) * speed + f.x * 4,
        vy: Math.sin(a) * speed + f.y * 4,
        vz: randRange(S, i, 96, 70, 160),
        z0: randRange(S, i, 97, 1, 3),
        g: 340,
      }),
    };
  });
}

/** Hot sparks spat by each detonation (short, fast, 1 px). */
export function sparksOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  let index = 0;
  for (const blast of BLASTS) {
    for (let i = 0; i < 14; i += 1) {
      const a = rand(S, index, 101) * TAU;
      const sp = randRange(S, index, 102, 60, 160);
      list.push({
        i: index,
        blast: blast.t,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.8,
        vz: randRange(S, index, 103, 20, 90),
        life: randRange(S, index, 104, 0.22, 0.62),
        zAt(age) {
          return blast.dz + 3 + this.vz * age - 0.5 * 380 * age * age;
        },
      });
      index += 1;
    }
  }
  return list;
}

// ---- drawing: epicentre flash, dome, flare, ring, band ------------------------------------------

/** A solid world-space dome (the white-hot hero dome that cools into the fire). */
function drawDome(ctx, project, epicenter, R, white, alpha) {
  // per-effect placement: never let the dome cross the stage edge (no-op on the gallery's target anchor)
  const radius = Math.min(R, blastRoomOf(epicenter, project).domeRadius);
  if (radius < 2 || alpha <= 0.02) return;
  for (let u = -Math.round(radius); u <= Math.round(radius); u += 1) {
    const top = Math.sqrt(Math.max(0, radius * radius - u * u));
    if (top < 1) continue;
    const baseP = projectWorld(project, { x: epicenter.x + u, y: epicenter.y, z: 0 });
    const topP = projectWorld(project, { x: epicenter.x + u, y: epicenter.y, z: top });
    const y0 = Math.round(topP.y);
    const y1 = Math.round(baseP.y);
    const span = y1 - y0 || 1;
    for (let y = y0; y <= y1; y += 1) {
      const z = ((y1 - y) / span) * top;
      const q = Math.hypot(u, z) / radius;
      if (q > 1) continue;
      if (alpha < 0.95 && bayer(Math.round(baseP.x), y) >= alpha) continue;
      const c = white
        ? q < 0.55
          ? "#ffffff"
          : RAMP[7]
        : q < 0.3
          ? RAMP[7]
          : q < 0.55
            ? RAMP[6]
            : q < 0.78
              ? RAMP[5]
              : RAMP[3];
      style(ctx, c, 1);
      ctx.fillRect(Math.round(baseP.x), y, 1, 1);
    }
  }
}

/** The vertical hero flare that leaps out of the ground with the first beat. */
function drawFlare(ctx, project, t, epicenter) {
  if (t > FLARE_END) return;
  const k = 1 - t / FLARE_END;
  // per-effect placement: clamp the flare height to the headroom above the epicentre (no-op on the gallery anchor)
  const H = Math.max(2, Math.min(38 + 34 * k, blastRoomOf(epicenter, project).flareHeight));
  const flick = 0.8 + 0.2 * Math.sin(t * 60);
  for (let z = 0; z <= H; z += 1) {
    const u = z / H;
    const p = projectWorld(project, { x: epicenter.x, y: epicenter.y, z });
    const halfW = Math.round((1 - u) * 7 * flick * (0.4 + 0.6 * k) + 0.5);
    const c = u < 0.25 ? "#ffffff" : u < 0.55 ? RAMP[7] : u < 0.8 ? RAMP[5] : RAMP[3];
    style(ctx, c, 1 - u * 0.55);
    ctx.fillRect(Math.round(p.x) - halfW, Math.round(p.y), halfW * 2 + 1, 1);
  }
  const top = projectWorld(project, { x: epicenter.x, y: epicenter.y, z: H });
  sparkle(ctx, top.x, top.y, 3, "#ffffff", RAMP[7], k);
  glowPx(ctx, top.x, top.y, 10, RAMP[6], 0.4 * k);
}

/** Ground flash pool + expanding ground shock ring + the ground-hugging light band. */
function drawGroundFlash(ctx, project, t, epicenter, facing, seed) {
  if (t > BAND_END) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const room = blastRoomOf(epicenter, project);
  const center = projectWorld(project, epicenter);
  // white-hot point on the floor
  const flash = clamp(1 - t / 0.14);
  if (flash > 0.02) {
    groundDisc(ctx, project, epicenter, Math.min(6 + 10 * flash, room.radius), {
      step: 1,
      alphaAt: (d) => (0.95 - 0.6 * d) * flash,
      colorAt: () => "#ffffff",
    });
    glowPx(ctx, center.x, center.y, Math.min(12 + 22 * flash, room.radius), RAMP[5], 0.45 * flash);
  }
  // the ground ring that rolls out with the first beat: it grows from RING_R0 to the room the stage leaves around
  // the epicentre (on the gallery target anchor that is the right edge, not the upstream 116-unit maximum)
  if (t < RING_END) {
    const u = clamp(t / RING_END);
    const ringMax = room.ringRadius;
    const r = Math.min(RING_R0, ringMax) + Math.max(0, ringMax - Math.min(RING_R0, ringMax)) * ease.outCubic(u);
    groundRing(ctx, project, epicenter, { radius: r, color: u < 0.3 ? RAMP[6] : u < 0.6 ? RAMP[5] : RAMP[3], alpha: (1 - u) * 0.85, thickness: Math.max(1, Math.round(3 * (1 - u) + 0.5)) });
    groundRing(ctx, project, epicenter, { radius: r * 0.85, color: RAMP[4], alpha: (1 - u) * 0.4 });
    // near half hotter
    const n = 96;
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * TAU;
      if (Math.sin(a) < 0.1) continue;
      const p = projectWorld(project, { x: epicenter.x + Math.cos(a) * r, y: epicenter.y + Math.sin(a) * r, z: 0.5 });
      style(ctx, Math.sin(a) > 0.7 ? RAMP[7] : RAMP[6], (1 - u) * (0.35 + 0.6 * Math.sin(a)));
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
  }
  // the flat band of light along the floor (a screen-horizontal streak => the world +x axis in this projection)
  if (t < BAND_END) {
    const k = t / BAND_END;
    const len = room.bandLength * ease.outCubic(k);
    const along = { x: 1, y: 0 };
    for (let off = -2; off <= 2; off += 1) {
      const z = 0.4 + Math.abs(off) * 0.9;
      worldLine(
        ctx,
        project,
        { x: epicenter.x - along.x * len, y: epicenter.y - along.y * len, z },
        { x: epicenter.x + along.x * len, y: epicenter.y + along.y * len, z },
        off === 0 ? RAMP[7] : Math.abs(off) === 1 ? RAMP[5] : ST.light,
        (1 - k) * (0.8 - Math.abs(off) * 0.15),
      );
    }
    // grit lifted along the band
    for (let i = 0; i < 12; i += 1) {
      const u = rand(S, i, 111);
      const d = len * (u * 2 - 1) * 0.9;
      const p = projectWorld(project, { x: epicenter.x + d, y: epicenter.y, z: 1 + rand(S, i, 113) * 3 });
      style(ctx, ST.light, (1 - k) * 0.8);
      ctx.fillRect(Math.round(p.x), Math.round(p.y) + Math.round(k * 6), 1, 1);
    }
  }
}

/** The warm light the fireball throws on the floor below it while it burns. */
function drawFloorPool(ctx, project, t, epicenter, seed) {
  const heat = clamp(1.12 - 0.34 * t);
  const flash = Math.max(0, 1 - t / 0.9);
  const a = 0.2 * heat + 0.5 * flash * flash;
  if (a <= 0.03) return;
  const S = sanitizeSeed(seed, defaultSeed);
  groundDisc(ctx, project, epicenter, 24 + 18 * clamp(t / 2.5), {
    step: 2,
    alphaAt: (u) => (0.16 + 0.5 * (1 - u) * (1 - u)) * a,
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 121) > 0.6 ? RAMP[3] : RAMP[2]),
  });
}

/** The air detonations: a white flash, two expanding air rings, and fire puffs thrown out in 3D. */
function drawAirBurst(ctx, project, t, epicenter, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const centers = blastCentersOf(epicenter, facing);
  for (let b = 1; b < centers.length; b += 1) {
    const blast = centers[b];
    const age = t - blast.t;
    if (age < 0 || age > 0.75) continue;
    const p = projectWorld(project, blast.world);
    const punch = clamp(1 - age / 0.08);
    if (punch > 0.02) {
      disc(ctx, p.x, p.y, 3 + 10 * punch, punch > 0.5 ? "#ffffff" : RAMP[6], 1);
      glowPx(ctx, p.x, p.y, 16 + 12 * punch, RAMP[5], 0.5 * punch);
    }
    const q = clamp(age / 0.36);
    if (q < 1) {
      const r = 4 + 26 * ease.outCubic(q);
      ellipseRing(ctx, p.x, p.y, r, r * 0.68, q < 0.3 ? RAMP[7] : RAMP[5], (1 - q) * 0.9);
      ellipseRing(ctx, p.x, p.y, r * 0.8, r * 0.55, RAMP[3], (1 - q) * 0.7);
    }
    // fire puffs thrown out of the detonation, cooling to smoke as they fly
    const n = Math.round(10 * blast.power) + 4;
    for (let i = 0; i < n; i += 1) {
      const key = b * 100 + i;
      const dir = rand(S, key, 131) * TAU;
      const phi = randRange(S, key, 132, -0.2, 1.2);
      const sp = randRange(S, key, 133, 30, 90);
      const life = randRange(S, key, 134, 0.4, 0.9);
      if (age > life) continue;
      const v = Math.cos(phi) * sp;
      const hsp = Math.sin(phi) * sp;
      const wp = {
        x: blast.world.x + Math.cos(dir) * hsp * age,
        y: blast.world.y + Math.sin(dir) * hsp * age * 0.9,
        z: Math.max(1, blast.world.z + v * age - 0.5 * 150 * age * age),
      };
      const u = age / life;
      const size = (3 + 3 * (1 - u)) * (0.6 + 0.4 * rand(S, key, 135));
      const heat = clamp(1.1 - u * 1.3);
      const p2 = projectWorld(project, wp);
      drawPuff(ctx, project, wp, size, heat, (1 - u) * 0.85, p2);
    }
  }
}

// ---- drawing: puffs ----------------------------------------------------------------------------

/** A fire/smoke puff: a sooty body, a warm core whose strength follows the heat, then a white heart. */
function drawPuff(ctx, project, wp, size, heat, alpha, preprojected = null) {
  if (alpha <= 0.03 || size < 0.6) return;
  const p = preprojected ?? projectWorld(project, wp);
  const r = Math.max(1, Math.round(size));
  const warm = clamp(heat);
  // dark smoke body: fire puffs still grow out of a sooty shell (upstream cools fire into smoke)
  ellipseFill(ctx, p.x, p.y, r, r * 0.82, SM[3], alpha * (0.42 + 0.18 * warm));
  if (warm > 0.16) {
    const mid = warm > 0.72 ? RAMP[4] : warm > 0.46 ? RAMP[3] : RAMP[2];
    ellipseFill(ctx, p.x - r * 0.16, p.y - r * 0.2, r * 0.74, r * 0.58, mid, alpha * (0.22 + 0.55 * warm));
    if (warm > 0.82) {
      ellipseFill(ctx, p.x - r * 0.2, p.y - r * 0.28, r * 0.46, r * 0.34, RAMP[6], alpha * 0.75 * (warm - 0.82) / 0.18);
      if (warm > 1.02) ellipseFill(ctx, p.x - r * 0.22, p.y - r * 0.3, r * 0.24, r * 0.18, RAMP[7], alpha * 0.7);
    }
  } else {
    ellipseFill(ctx, p.x - r * 0.2, p.y - r * 0.24, r * 0.6, r * 0.42, SM[1], alpha * 0.5);
  }
}

// ---- drawing: the fireball item -----------------------------------------------------------------

function drawFireball(ctx, project, t, epicenter, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const puffs = plumeState(seed, t, epicenter, facing);
  for (const puff of puffs) drawPuff(ctx, project, puff.world, puff.sizePx, puff.heat, puff.alpha);
  const col = columnState(seed, t, epicenter, facing);
  for (const puff of col) drawPuff(ctx, project, puff.world, puff.sizePx, puff.heat * 0.8, puff.alpha * 0.8);
  // embers shed by the fireball
  for (const e of emberSpecs(seed)) {
    const age = t - e.tb;
    if (age < 0 || age > e.life) continue;
    const u = age / e.life;
    const ang = e.ang + e.spin * age;
    const r = e.r0 * (1 + u * 0.8);
    const wp = {
      x: epicenter.x + Math.cos(ang) * r,
      y: epicenter.y + Math.sin(ang) * r * 0.8,
      z: 12 + e.vz * age - 55 * age * age,
    };
    if (wp.z < 0.5) continue;
    const p = projectWorld(project, wp);
    style(ctx, u < 0.45 ? RAMP[6] : u < 0.75 ? RAMP[4] : RAMP[2], (1 - u) * 0.95);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    if (u < 0.4) glowPx(ctx, p.x, p.y, 4, RAMP[4], 0.18 * (1 - u));
  }
  // ash drifting down out of the cooling cloud
  for (const a of ashSpecs(seed)) {
    const age = t - a.tb;
    if (age < 0 || age > a.life) continue;
    const u = age / a.life;
    const wp = {
      x: epicenter.x + Math.cos(a.ang) * a.r0 + a.drift * age,
      y: epicenter.y + Math.sin(a.ang) * a.r0,
      z: Math.max(1, a.z0 - a.fall * age),
    };
    const p = projectWorld(project, wp);
    style(ctx, u < 0.4 ? SM[1] : SM[2], (1 - u) * 0.6);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    if (rand(S, a.i, Math.floor(t * 6)) > 0.75) ctx.fillRect(Math.round(p.x) + 1, Math.round(p.y), 1, 1);
  }
  // the first detonation's fire puffs boiling off the ground
  for (let i = 0; i < 12; i += 1) {
    const tb = 0.01 + rand(S, i, 141) * 0.1;
    const age = t - tb;
    if (age < 0 || age > 1.0) continue;
    const u = age / 1.0;
    const ang = rand(S, i, 142) * TAU;
    const sp = randRange(S, i, 143, 20, 62);
    const wp = {
      x: epicenter.x + Math.cos(ang) * sp * age,
      y: epicenter.y + Math.sin(ang) * sp * age * 0.9,
      z: 3 + randRange(S, i, 144, 20, 70) * age - 0.5 * 150 * age * age,
    };
    if (wp.z < 1) continue;
    drawPuff(ctx, project, wp, (3.4 + 4 * (1 - u)) * (0.7 + 0.3 * rand(S, i, 145)), clamp(1.2 - u * 1.4), (1 - u) * 0.9);
  }
  // ground dust rolling out along the floor + the dust column at the base of the plume
  for (let i = 0; i < 16; i += 1) {
    const tb = 0.02 + rand(S, i, 151) * 0.14;
    const age = t - tb;
    const life = randRange(S, i, 152, 1.2, 2.1);
    if (age < 0 || age > life) continue;
    const u = age / life;
    const ang = rand(S, i, 153) * TAU;
    const r = 5 + randRange(S, i, 154, 6, 34) * ease.outCubic(clamp(age / (life * 0.8)));
    const wp = { x: epicenter.x + Math.cos(ang) * r, y: epicenter.y + Math.sin(ang) * r, z: 1.4 + rand(S, i, 155) * 2.5 };
    drawPuff(ctx, project, wp, 2.4 + age * 4, u < 0.2 ? 0.8 : 0, (1 - u) * 0.55);
  }
  for (let i = 0; i < 8; i += 1) {
    const tb = 0.06 + rand(S, i, 161) * 0.3;
    const age = t - tb;
    const life = randRange(S, i, 162, 0.8, 1.5);
    if (age < 0 || age > life) continue;
    const u = age / life;
    const ang = rand(S, i, 163) * TAU;
    const wp = {
      x: epicenter.x + Math.cos(ang) * (2 + age * 8),
      y: epicenter.y + Math.sin(ang) * (2 + age * 8),
      z: 2 + age * randRange(S, i, 164, 16, 30),
    };
    drawPuff(ctx, project, wp, 2.6 + age * 4, u < 0.25 ? 0.7 : 0, (1 - u) * 0.5);
  }
}

// ---- drawing: debris ---------------------------------------------------------------------------

function drawRock(ctx, project, t, rock, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  if (t < rock.spawnT) return;
  const pos = rock.groundAt(t);
  const z = rock.zAt(t);
  const p = projectWorld(project, { x: pos.x, y: pos.y, z });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const tail = TAIL(t);
  const heat = rock.heat > 0 ? clamp(rock.heat - (t - rock.spawnT) * 0.22) : 0;
  if (z > 0.5) {
    // airborne rock with its smoke/fire trail
    if (heat > 0.05) {
      for (let k = 1; k <= 3; k += 1) {
        const age = k * 0.07;
        const wp = {
          x: pos.x - rock.vx * age,
          y: pos.y - rock.vy * age,
          z: Math.max(0, z - rock.vz * age + 0.5 * 340 * age * age),
        };
        if (wp.z < 0.3) continue;
        const q = projectWorld(project, wp);
        style(ctx, k === 1 ? RAMP[4] : SM[2], (1 - k / 4) * 0.6);
        ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
      }
      glowPx(ctx, X, Y, 2 + 3 * heat, RAMP[4], 0.22 * heat);
    }
    style(ctx, ST.shade, tail);
    ctx.fillRect(X - rock.size + 1, Y - 1, rock.size * 2 - 1, 2);
    style(ctx, rock.color, tail);
    ctx.fillRect(X - rock.size + 1, Y - 2, rock.size * 2 - 2, 1);
    if (heat > 0.3) {
      style(ctx, RAMP[6], 0.85 * heat * tail);
      ctx.fillRect(X, Y - 1, 1, 1);
    }
  } else {
    // resting rubble: a dark chunk with a lit facet, plus an ember / smoke wisp if it is still hot
    style(ctx, ST.shade, tail);
    ctx.fillRect(X - rock.size, Y - 1, rock.size * 2 + 1, 2);
    style(ctx, rock.color, tail * 0.95);
    ctx.fillRect(X - rock.size + 1, Y - 2, Math.max(1, rock.size * 2 - 1), 1);
    if (heat > 0.02) {
      glowPx(ctx, X, Y - 1, 2 + 3 * heat, RAMP[4], 0.2 * heat * tail);
      style(ctx, RAMP[5], 0.7 * heat * tail);
      ctx.fillRect(X, Y - 1, 1, 1);
      // a thin smoke wisp off the cooling rock
      const age = t - rock.landT;
      if (age > 0 && age < 2.2 && rand(S, rock.i, Math.floor(t * 5)) > 0.4) {
        const wy = projectWorld(project, { x: pos.x, y: pos.y, z: 4 + age * 13 });
        style(ctx, SM[2], 0.3 * (1 - age / 2.2) * tail);
        ctx.fillRect(Math.round(wy.x), Math.round(wy.y), 1, 1);
      }
    }
  }
  // the dust the rock kicks up when it slams back into the floor
  if (t >= rock.landT && t < rock.landT + 0.55) {
    const age = t - rock.landT;
    const k = (1 - age / 0.55) * tail;
    for (let j = 0; j < 3; j += 1) {
      const ang = rand(S, rock.i * 5 + j, 171) * TAU;
      const r = randRange(S, rock.i * 5 + j, 172, 2, 10) * age * 2.4;
      const wp = { x: pos.x + Math.cos(ang) * r, y: pos.y + Math.sin(ang) * r, z: 1 + age * 10 };
      drawPuff(ctx, project, wp, 1.6 + age * 5, 0, k * 0.5);
    }
  }
}

function drawGrit(ctx, project, t, grit) {
  const tail = TAIL(t);
  for (const g of grit) {
    if (t < g.spawnT) continue;
    const pos = g.groundAt(t);
    const z = g.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    style(ctx, g.color, tail * (z > 0.4 ? 0.95 : 0.6));
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
  }
}

function drawSparks(ctx, project, t, sparks, blastCenters) {
  for (const s of sparks) {
    const blast = blastCenters.find((b) => b.t === s.blast);
    if (!blast) continue;
    const age = t - blast.t;
    if (age < 0 || age > s.life) continue;
    const u = age / s.life;
    const wp = {
      x: blast.world.x + s.vx * age,
      y: blast.world.y + s.vy * age,
      z: blast.world.z + 3 + s.vz * age - 0.5 * 380 * age * age,
    };
    if (wp.z < 0) continue;
    const p = projectWorld(project, wp);
    style(ctx, u < 0.4 ? "#ffffff" : u < 0.7 ? RAMP[6] : RAMP[4], (1 - u * u) * 0.95);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
  }
}

function drawBrands(ctx, project, t, brands, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const tail = TAIL(t);
  for (const brand of brands) {
    if (t < brand.spawnT) continue;
    const z = brand.zAt(t);
    const pos = brand.groundAt(t);
    if (z > 0.5) {
      // the brand itself: a small flaming stick
      const p = projectWorld(project, { x: pos.x, y: pos.y, z });
      style(ctx, RAMP[4], tail);
      ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y), 2, 2);
      style(ctx, RAMP[6], tail);
      ctx.fillRect(Math.round(p.x), Math.round(p.y) - 1, 1, 1);
      glowPx(ctx, p.x, p.y, 5, RAMP[4], 0.25);
      continue;
    }
    // landed: a small fire burning on the floor until late in the timeline
    const rest = brand.rest;
    const ignite = smooth(brand.landT, brand.landT + 0.2, t);
    const burn = 1 - smooth(5.3, 6.85, t);
    const I = ignite * burn;
    if (I <= 0.02) continue;
    // warm light pooling on the floor under the fire
    groundDisc(ctx, project, rest, 4.5, {
      step: 1,
      alphaAt: (d) => (0.22 - 0.16 * d) * I,
      colorAt: () => RAMP[2],
    });
    // floor soot under the fire
    groundDisc(ctx, project, rest, 3, {
      step: 1,
      alphaAt: (d) => (0.4 - 0.3 * d) * I,
      colorAt: () => "#0b0a10",
    });
    // flame tongue: rows with a flickering width
    const H = (5 + 8 * randRange(S, brand.i, 181, 0.5, 1)) * I;
    for (let zz = 0; zz <= H; zz += 1) {
      const u = zz / H;
      const fwp = projectWorld(project, { x: rest.x, y: rest.y, z: zz });
      const wob = Math.round(Math.sin(t * 7 + zz * 0.85 + brand.i * 1.7) * 0.7);
      const halfW = Math.max(0, Math.round((1 - u) * (1.7 + rand(S, brand.i * 13 + zz, 182) * 0.9)));
      const c = u < 0.22 ? RAMP[6] : u < 0.5 ? RAMP[5] : u < 0.8 ? RAMP[4] : RAMP[2];
      style(ctx, c, (1 - u * 0.45) * (0.5 + 0.4 * I));
      ctx.fillRect(Math.round(fwp.x) + wob - halfW, Math.round(fwp.y), Math.max(1, halfW * 2 + 1), 1);
    }
    // a bright ember at the fire's heart and one spat above it
    const corePx = projectWorld(project, { x: rest.x, y: rest.y, z: 1.2 });
    style(ctx, RAMP[7], 0.9 * I);
    ctx.fillRect(Math.round(corePx.x), Math.round(corePx.y), 1, 1);
    if (rand(S, brand.i, Math.floor(t * 7)) > 0.55) {
      const e = projectWorld(project, { x: rest.x, y: rest.y, z: H * 0.8 + randRange(S, brand.i, 183, 2, 9) });
      style(ctx, RAMP[6], 0.8 * I);
      ctx.fillRect(Math.round(e.x) + (((Math.floor(t * 11) + brand.i) % 2) ? 1 : -1), Math.round(e.y), 1, 1);
    }
    // a wisp of smoke above the fire
    const smokeAge = ((t * 0.9 + brand.i * 0.37) % 1.6);
    const smoke = projectWorld(project, { x: rest.x + smokeAge * 3, y: rest.y, z: H + 2 + smokeAge * 9 });
    style(ctx, SM[2], 0.35 * I * (1 - smokeAge / 1.6));
    ctx.fillRect(Math.round(smoke.x), Math.round(smoke.y), 1, 1);
    // an ember on the floor
    if (rand(S, brand.i, Math.floor(t * 9)) > 0.45) {
      const ember = projectWorld(project, { x: rest.x + randRange(S, brand.i, 184, -2, 2), y: rest.y + randRange(S, brand.i, 185, -2, 2), z: 0.4 });
      style(ctx, RAMP[5], 0.8 * I * tail);
      ctx.fillRect(Math.round(ember.x), Math.round(ember.y), 1, 1);
    }
  }
}

// ---- drawing: scorch + late smoulder -----------------------------------------------------------

function drawScorch(ctx, project, t, epicenter, seed) {
  if (t < SCORCH_IN) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const grow = ease.outCubic(clamp((t - SCORCH_IN) / 0.5));
  const fade = 1 - smooth(SCORCH_FADE0, SCORCH_FADE1, t);
  const R = 40 * grow;
  if (fade > 0.01) {
    groundDisc(ctx, project, epicenter, R, {
      step: 2,
      alphaAt(u) {
        const rim = 1 - smooth(0.55, 1, u);
        return clamp((0.32 + 0.45 * rim) * fade);
      },
      colorAt(u, wx, wy) {
        const n = rand(S, Math.round(wx), Math.round(wy), 191);
        if (n > 0.82) return "#241f2d";
        return n > 0.45 ? "#16131c" : "#0b0a10";
      },
    });
    // cooling ember cracks
    const heat = 1 - smooth(0.5, 3.6, t);
    if (heat > 0.02) {
      for (let i = 0; i < 12; i += 1) {
        const a = rand(S, i, 192) * TAU;
        const d = R * Math.sqrt(rand(S, i, 193));
        const p = projectWorld(project, { x: epicenter.x + Math.cos(a) * d, y: epicenter.y + Math.sin(a) * d, z: 0 });
        style(ctx, heat > 0.55 ? RAMP[3] : RAMP[2], heat * (0.4 + 0.6 * rand(S, i, 194)) * fade);
        ctx.fillRect(Math.round(p.x), Math.round(p.y), rand(S, i, 195) > 0.5 ? 2 : 1, 1);
      }
    }
  }
  // the last embers keep glowing until the very end of the 7.2 s timeline
  const tail = TAIL(t);
  const flick = Math.floor(t * 10);
  for (let i = 0; i < 7; i += 1) {
    const a = rand(S, i, 201) * TAU;
    const d = R * Math.sqrt(rand(S, i, 202)) * 0.9;
    const p = projectWorld(project, { x: epicenter.x + Math.cos(a) * d, y: epicenter.y + Math.sin(a) * d, z: 0.4 });
    const glow = rand(S, i, 203 + flick) > 0.35;
    if (!glow) continue;
    style(ctx, i % 2 ? RAMP[3] : RAMP[4], (0.45 + 0.45 * rand(S, i, 204)) * tail);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    if (rand(S, i, 205) > 0.6) glowPx(ctx, p.x, p.y, 3, RAMP[3], 0.15 * tail);
  }
}

// ---- sample contract ---------------------------------------------------------------------------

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
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const resolveAnchor = options.resolveAnchor;
  const epicenter = epicenterOf(resolveAnchor);
  const groundPoint = { x: epicenter.x, y: epicenter.y };
  const items = [];

  // ---- ground layer: floor flash/pool, scorch + smoulder ----------------------------------------
  if (time <= BAND_END) {
    items.push({
      id: "big-explosion-ground-flash",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawGroundFlash(ctx, project, time, epicenter, facing, seed);
      },
    });
  }
  if (time > 0.05) {
    items.push({
      id: "big-explosion-floor-light",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawFloorPool(ctx, project, time, epicenter, seed);
      },
    });
  }
  items.push({
    id: "big-explosion-scorch",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawScorch(ctx, project, time, epicenter, seed);
    },
  });

  // ---- world layer: dome, flare, air bursts, fireball/smoke column --------------------------------
  if (time <= DOME_END) {
    const white = time < FLASH_END;
    const alpha = white ? 1 : 1 - (time - FLASH_END) / (DOME_END - FLASH_END);
    const radius = white ? 40 : 40 - ((time - FLASH_END) / (DOME_END - FLASH_END)) * 12;
    items.push({
      id: "big-explosion-dome",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawDome(ctx, project, epicenter, radius, white, alpha);
      },
    });
  }
  if (time <= FLARE_END) {
    items.push({
      id: "big-explosion-flare",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFlare(ctx, project, time, epicenter);
      },
    });
  }
  if (time >= 0.1 && time <= 1.05) {
    items.push({
      id: "big-explosion-bursts",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawAirBurst(ctx, project, time, epicenter, facing, seed);
      },
    });
  }
  if (time >= 0.02 && time <= SMOKE_FADE1) {
    items.push({
      id: "big-explosion-fireball",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFireball(ctx, project, time, epicenter, facing, seed);
      },
    });
  }

  // ---- world layer: debris (rocks land back on the floor; brands leave fires burning) ------------
  if (time >= 0.02 && time <= 2.1) {
    const sparks = sparksOf(seed);
    const centers = blastCentersOf(epicenter, facing);
    items.push({
      id: "big-explosion-sparks",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawSparks(ctx, project, time, sparks, centers);
      },
    });
  }
  if (time >= 0.02 && time <= 2.5) {
    const grit = gritOf(resolveAnchor, facing, seed);
    items.push({
      id: "big-explosion-grit",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawGrit(ctx, project, time, grit);
      },
    });
  }
  const rocks = rocksOf(resolveAnchor, facing, seed);
  for (const rock of rocks) {
    if (time < rock.spawnT) continue;
    items.push({
      id: `big-explosion-rock-${rock.i}`,
      layer: "world",
      groundPoint: rock.zAt(time) > 0.5 ? rock.groundAt(time) : rock.rest,
      draw(ctx, project) {
        drawRock(ctx, project, time, rock, seed);
      },
    });
  }
  const brands = brandsOf(resolveAnchor, facing, seed);
  for (const brand of brands) {
    if (time < brand.spawnT) continue;
    items.push({
      id: `big-explosion-brand-${brand.i}`,
      layer: "world",
      groundPoint: brand.zAt(time) > 0.5 ? brand.groundAt(time) : brand.rest,
      draw(ctx, project) {
        drawBrands(ctx, project, time, [brand], seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx big-explosion, MIT) for the horizontal reference canvas. */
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
    flashEnd: FLASH_END,
    domeEnd: DOME_END,
    flareEnd: FLARE_END,
    ringEnd: RING_END,
    bandEnd: BAND_END,
    plumeRise: PLUME_RISE,
    fireEnd: FIRE_END,
    smokeFade1: SMOKE_FADE1,
    scorchIn: SCORCH_IN,
    scorchFade0: SCORCH_FADE0,
    scorchFade1: SCORCH_FADE1,
    blasts: BLASTS,
  }),
  epicenterOf,
  blastCentersOf,
  stage: STAGE,
  blastRoomOf,
  plumeSpecs,
  plumeState,
  columnSpecs,
  columnState,
  emberSpecs,
  ashSpecs,
  rocksOf,
  brandsOf,
  gritOf,
  sparksOf,
  ballistic,
  /** Fireball/smoke summary at time t (fire vs smoke counts and the world-z range of the plume). */
  fireballAt(epicenter, facing, seed, t) {
    const puffs = plumeState(seed, t, epicenter, facing).filter((p) => p.alpha > 0.02);
    if (!puffs.length) return { count: 0, hot: 0, minZ: 0, maxZ: 0, centerZ: 0 };
    const zs = puffs.map((p) => p.world.z);
    return {
      count: puffs.length,
      hot: puffs.filter((p) => p.heat > 0.5).length,
      minZ: Math.min(...zs),
      maxZ: Math.max(...zs),
      centerZ: zs.reduce((a, b) => a + b, 0) / zs.length,
    };
  },
});