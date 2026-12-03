// Sample — pixelfx ice/ice-spikes, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ice/ice-spikes.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a frost line races out along the floor, clusters of
// jagged ice blades burst up behind it one after another, a glint runs down the line, the blades shiver, flash
// white together, shatter into toppling shards that fall back to the floor, and the frost melts oldest-first.
//
// Oblique rebuild:
//   * the frost line runs along the caster's ground *facing* from the caster's feet (the AoE origin is the
//     `caster.feet@0` anchor). Cluster ground positions and their spawn times are derived from the same
//     monotonically increasing "front reached distance" inverse as upstream (`arrivalTime(d)`), so cluster
//     spawn order along the ground is strictly readable;
//   * each blade is a world-space spike: its base is a ground point (x/y), its tip is base + facing*lean at a real
//     height z; the blade is rasterised through the host `project` (a row per design pixel, three facets + a rim),
//     so every ground and air position is a world coordinate, never a screen-space trick;
//   * the shatter is closed-form: blades vanish at SHATTER and every fragment is a ballistic body with a start
//     height z0 on the blade, a tumble, gravity and a landing time; from `landT` on its height is exactly z = 0
//     and it rests on the floor (the last frames draw the settled ice with a short glint tail);
//   * the frost floor is a world-space band: crust, rime tufts and the sideways bloom are placed at world points
//     along/around the line, so the oblique projection flattens it naturally;
//   * one-shot identity preserved: 3.0 s, empty at/after the duration.

import { TAU, clamp, ease, lerp, normalizeFacing, rand, randRange, rightOf, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import { ellipseFill, glowPx, linePx, projectWorld, px, sparkle, style, worldPx } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ice/ice-spikes.js";

export const id = "ice-spikes";
export const name = "冰刺阵";
export const referenceEffectId = "pixelfx:ice/ice-spikes";
export const duration = 3;
export const loop = false;
export const defaultSeed = 3;
export const description =
  "霜线沿地面朝向前进 → 冰刺簇按地面距离顺序逐簇破地而起 → 0.74s 晶光扫过、1.36s 齐闪白 → 1.42s 碎裂，冰片带着真实高度翻落回地面 → 霜面由近及远消融。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "霜线出发" },
  { t: 0.3, label: "冰刺簇依次破地" },
  { t: 0.48, label: "霜线到头" },
  { t: 0.74, label: "晶光扫过" },
  { t: 1.2, label: "颤栗" },
  { t: 1.38, label: "齐闪白" },
  { t: 1.42, label: "碎裂，冰片翻落" },
  { t: 2.2, label: "霜面消融 / 冰片落地" },
]);

// ---- timeline (seconds; mirrors the upstream file) ----------------------------------------------
const START = 0.04; // the frost line starts running
const RUN = 0.44; // ...and reaches REACH after RUN seconds
const SHIMMER = 0.74; // a glint runs down the line
const TREMBLE = 1.2; // the blades shiver
const FLASH = 1.36; // all blades flash white together
const SHATTER = 1.42; // ...and break
const MELT = 1.75; // the frost floor goes, oldest (nearest) first
const DURATION = 3;

const REACH = 168; // world units the line runs out to (upstream options.reach = 172 design px)
const SPIKE_H = 46; // world units: height of the crest cluster (upstream height 56 in a 112-px-tall frame)
const CLUSTERS = 9;
const G = 240; // world units / s^2 for the falling shards

const RAMP = Object.freeze(["#151a3d", "#212f6b", "#2c58aa", "#3a8bd8", "#62c8f4", "#a6ecff", "#dcfbff", "#ffffff"]);

/** Frost-line front distance (world units) at effect-local time t. */
export function frontRadius(t) {
  if (t < START) return 0;
  return REACH * (1 - Math.pow(1 - seg(t, START, START + RUN), 1.7));
}

/** Exact time the frost front reaches a ground distance (inverse of the 1.7-power front). */
export function arrivalTime(distance) {
  const d = clamp(distance / REACH, 0, 0.999);
  return START + RUN * (1 - Math.pow(1 - d, 1 / 1.7));
}

/** The AoE origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return anchorOf(resolveAnchor, "caster", "feet", 0, { x: 0, y: 0, z: 0 });
}

/** Height envelope along the line: a crest a little past the middle, lower at both ends (upstream `env`). */
const env = (q) => 0.28 + 0.72 * Math.exp(-Math.pow((q - 0.64) / 0.3, 2));

/**
 * The spike clusters along the ground line, in strictly increasing ground distance *and* spawn time.
 * Each cluster: a main blade leaning into the wave, a smaller back blade leaning further, a front stub.
 */
export function clustersOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const origin = originOf(resolveAnchor);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const clusters = [];
  let d = 11;
  let i = 0;
  while (d < REACH - 6 && i < CLUSTERS) {
    const q = d / REACH;
    const H = SPIKE_H * env(q) * randRange(S, i, 1, 0.88, 1.06);
    const wPx = clamp(H * 0.85 * 0.3, 3.5, 12); // base width in design pixels
    const leanBase = H * randRange(S, i, 2, 0.2, 0.34);
    const blades = [
      {
        dx: randRange(S, i, 3, 2, 4.2), // lateral offset along the right vector
        h: H * randRange(S, i, 4, 0.5, 0.7),
        w: wPx * 0.72,
        lean: leanBase * randRange(S, i, 5, 0.8, 1.35),
        delay: randRange(S, i, 6, 0.02, 0.05),
        back: true,
        main: false,
        jag: rand(S, i, 7) > 0.5 ? randRange(S, i, 8, 0.35, 0.6) : -1,
      },
      {
        dx: 0,
        h: H,
        w: wPx,
        lean: leanBase,
        delay: 0,
        back: false,
        main: true,
        jag: rand(S, i, 9) > 0.3 ? randRange(S, i, 10, 0.32, 0.58) : -1,
      },
    ];
    if (H > 17) {
      blades.push({
        dx: -randRange(S, i, 11, 1.6, 3.4),
        h: H * randRange(S, i, 12, 0.24, 0.4),
        w: wPx * 0.55,
        lean: leanBase * randRange(S, i, 13, -0.12, 0.1),
        delay: randRange(S, i, 14, 0.03, 0.07),
        back: false,
        main: false,
        jag: -1,
      });
    }
    clusters.push({
      i,
      d,
      q,
      H,
      wPx,
      origin: { x: origin.x + f.x * d, y: origin.y + f.y * d },
      facing: f,
      right,
      t0: arrivalTime(d) + 0.012,
      blades,
    });
    d += randRange(S, i, 15, 19, 24);
    i += 1;
  }
  return clusters;
}

/** World-space blade pose at a "stood up" amount g (0..1): base on the floor, tip leaning forward at height h. */
export function bladePose(cluster, blade, g) {
  const base = {
    x: cluster.origin.x + cluster.right.x * blade.dx,
    y: cluster.origin.y + cluster.right.y * blade.dx,
    z: 0,
  };
  const tip = {
    x: base.x + cluster.facing.x * blade.lean * g,
    y: base.y + cluster.facing.y * blade.lean * g,
    z: blade.h * g,
  };
  return { base, tip };
}

// ---- the shatter: closed-form falling shards ----------------------------------------------------

/**
 * Every blade breaks into 2-4 ice chunks. Each chunk starts at a point part-way up the blade (a real
 * world-space start with z > 0), flies outwards with a tumble, falls under gravity and then rests on the
 * floor with z = 0 exactly from `landT` on.
 */
export function fragmentsOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const clusters = clustersOf(resolveAnchor, facing, S);
  const fragments = [];
  let index = 0;
  for (const cluster of clusters) {
    for (let b = 0; b < cluster.blades.length; b += 1) {
      const blade = cluster.blades[b];
      // the pose at full height: all shards are born from the standing blade
      const { base, tip } = bladePose(cluster, blade, 1);
      const pieces = 2 + (blade.main ? 1 : 0) + (blade.h > 30 ? 1 : 0);
      for (let k = 0; k < pieces; k += 1) {
        const u = (k + 0.5) / pieces;
        const x0 = lerp(base.x, tip.x, u);
        const y0 = lerp(base.y, tip.y, u);
        const z0 = Math.max(1, blade.h * u * 0.92);
        const side = rand(S, index, 21) > 0.5 ? 1 : -1;
        const out = randRange(S, index, 22, 7, 22);
        const fwd = randRange(S, index, 23, -7, 16);
        const vx = cluster.right.x * out * side + cluster.facing.x * fwd;
        const vy = cluster.right.y * out * side + cluster.facing.y * fwd;
        const vz = randRange(S, index, 24, 26, 70);
        const tg = (vz + Math.sqrt(vz * vz + 2 * G * z0)) / G;
        const land = { x: x0 + vx * tg, y: y0 + vy * tg };
        const key = index; // capture: the closures must not see the mutated loop counter
        const spawnT = SHATTER + rand(S, key, 25) * 0.03;
        fragments.push({
          i: key,
          cluster: cluster.i,
          spawnT,
          landT: spawnT + tg,
          start: { x: x0, y: y0, z: z0 },
          rest: land,
          peakZ: z0 + (vz * vz) / (2 * G),
          vx,
          vy,
          vz,
          size: 1 + (rand(S, key, 26) > 0.62 ? 1 : 0),
          spin: randRange(S, key, 27, 0, TAU),
          spinV: randRange(S, key, 28, -16, 16),
          zAt(t) {
            const age = t - spawnT;
            if (age <= 0) return z0;
            if (age >= tg) return 0;
            return Math.max(0, z0 + vz * age - 0.5 * G * age * age);
          },
          groundAt(t) {
            const age = t - spawnT;
            if (age <= 0) return { x: x0, y: y0 };
            if (age >= tg) return { x: land.x, y: land.y };
            return { x: x0 + vx * age, y: y0 + vy * age };
          },
        });
        index += 1;
      }
    }
  }
  return fragments;
}

/** Small 1-2 px splinters: the same fall, faster and shorter-lived (drawn with the shards). */
export function splintersOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const clusters = clustersOf(resolveAnchor, facing, S);
  const bits = [];
  let index = 0;
  for (const cluster of clusters) {
    const n = 3 + Math.round(cluster.H / 12);
    for (let k = 0; k < n; k += 1) {
      const side = rand(S, index, 41) > 0.5 ? 1 : -1;
      const out = randRange(S, index, 42, 14, 40);
      const z0 = randRange(S, index, 43, 2, cluster.H * 0.9);
      const vz = randRange(S, index, 44, 30, 80);
      const tg = (vz + Math.sqrt(vz * vz + 2 * G * z0)) / G;
      const x0 = cluster.origin.x + cluster.right.x * side * randRange(S, index, 45, 0, 2);
      const y0 = cluster.origin.y + cluster.right.y * side * randRange(S, index, 45, 0, 2);
      const vx = cluster.right.x * out * side + cluster.facing.x * randRange(S, index, 46, -10, 18);
      const vy = cluster.right.y * out * side + cluster.facing.y * randRange(S, index, 46, -10, 18);
      bits.push({
        i: index,
        spawnT: SHATTER,
        landT: SHATTER + tg,
        zAt(t) {
          const age = t - SHATTER;
          if (age <= 0) return z0;
          if (age >= tg) return 0;
          return Math.max(0, z0 + vz * age - 0.5 * G * age * age);
        },
        groundAt(t) {
          const age = t - SHATTER;
          if (age <= 0) return { x: x0, y: y0 };
          if (age >= tg) return { x: x0 + vx * tg, y: y0 + vy * tg };
          return { x: x0 + vx * age, y: y0 + vy * age };
        },
        color: RAMP[rand(S, index, 47) > 0.5 ? 6 : 5],
      });
      index += 1;
    }
  }
  return bits;
}

// ---- drawing ------------------------------------------------------------------------------------

/** One ice blade: a world-space spike rasterised row by row through `project` (base -> tip). */
function drawBlade(ctx, project, pose, wPx, opts = {}) {
  const { white = false, glint = -1, jag = -1, dim = 0, alpha = 1, jitter = 0 } = opts;
  if (alpha <= 0.02) return;
  const b = projectWorld(project, pose.base);
  const t = projectWorld(project, pose.tip);
  b.x += jitter;
  t.x += jitter;
  const rows = Math.round(b.y - t.y);
  if (rows < 1) return;
  const hw = Math.max(1, wPx * 0.5);
  const K = (i) => RAMP[clamp(i - dim, 0, RAMP.length - 1)];
  for (let row = 0; row <= rows; row += 1) {
    const u = row / rows; // 0 at the base, 1 at the tip
    const cx = b.x + (t.x - b.x) * u;
    const y = Math.round(b.y - row);
    const lw = hw * (1 - u) + 0.55;
    const rw = (jag >= 0 && u > jag ? hw * 0.55 : hw) * (1 - u) + 0.55;
    const L = Math.round(cx - lw);
    const R = Math.round(cx + rw);
    if (R <= L) continue;
    const ridge = Math.round(cx - lw * 0.12);
    style(ctx, K(0), alpha);
    ctx.fillRect(L - 1, y, 1, 1);
    ctx.fillRect(R + 1, y, 1, 1);
    if (white || u > 0.9) {
      style(ctx, "#ffffff", alpha);
      ctx.fillRect(L, y, R - L + 1, 1);
      continue;
    }
    // lit left facet, bright ridge, deep right facet (three crisp spans per row)
    style(ctx, u > 0.75 ? K(6) : u > 0.45 ? K(5) : K(4), alpha);
    ctx.fillRect(L, y, Math.max(1, ridge - L), 1);
    style(ctx, K(6), alpha);
    ctx.fillRect(ridge, y, Math.max(1, Math.round(cx) - ridge + 1), 1);
    style(ctx, u > 0.6 ? K(2) : K(3), alpha);
    ctx.fillRect(Math.round(cx) + 1, y, Math.max(1, R - Math.round(cx)), 1);
    if (glint >= 0 && Math.abs(u - glint) < 0.02) {
      style(ctx, "#ffffff", alpha);
      ctx.fillRect(L, y, R - L + 1, 1);
    }
  }
  // a bright chip of light at the tip
  style(ctx, white ? "#ffffff" : RAMP[6], alpha);
  px(ctx, t.x, t.y, white ? "#ffffff" : RAMP[6], alpha);
  linePx(ctx, t.x - 1, t.y, t.x + 1, t.y, white ? "#ffffff" : RAMP[6], alpha);
}

function drawCluster(ctx, project, t, cluster, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  if (t >= SHATTER) return;
  const jitter = t >= TREMBLE && t < FLASH ? ((Math.floor(t * 40) + Math.round(cluster.origin.x + cluster.origin.y)) % 2 ? 1 : 0) : 0;
  const order = [cluster.blades.find((b) => b.back), cluster.blades.find((b) => b.main), ...cluster.blades.filter((b) => !b.back && !b.main)];
  for (const blade of order) {
    if (!blade) continue;
    const age = t - cluster.t0 - blade.delay;
    if (age <= 0) continue;
    const g = ease.outBack(clamp(age / 0.09), 2.2);
    if (g <= 0.02) continue;
    const pose = bladePose(cluster, blade, Math.min(1.15, g));
    const gl = (t - SHIMMER - cluster.q * 0.34) / 0.2;
    const white = age < 0.03 || (t >= FLASH && t < SHATTER);
    drawBlade(ctx, project, pose, blade.w, {
      white,
      glint: gl >= 0 && gl <= 1 ? gl : -1,
      jag: blade.jag,
      dim: blade.back ? 1 : 0,
      alpha: 1,
      jitter,
    });
  }
  // a small pop at the base as it bursts, then a cold glow up the cluster while it stands
  const pop = clamp(1 - (t - cluster.t0) / 0.15);
  const wh = t >= FLASH;
  const basePx = projectWorld(project, { x: cluster.origin.x, y: cluster.origin.y, z: 2 });
  const midPx = projectWorld(project, { x: cluster.origin.x, y: cluster.origin.y, z: cluster.H * 0.45 });
  glowPx(ctx, midPx.x, midPx.y, cluster.H * 0.35 + 5, RAMP[4], (0.1 + 0.3 * pop + (wh ? 0.25 : 0)) * 0.9);
  if (pop > 0.02) glowPx(ctx, basePx.x, basePx.y, 10, "#ffffff", 0.4 * pop);
  // glints wink on the standing blades between the run and the shiver
  if (t > START + RUN && t < TREMBLE) {
    for (let b = 0; b < cluster.blades.length; b += 1) {
      const frame = Math.floor(t * 12);
      if (rand(S, cluster.i * 7 + b, 51 + frame) < 0.72) continue;
      const blade = cluster.blades[b];
      const age = t - cluster.t0 - blade.delay;
      if (age <= 0) continue;
      const g = Math.min(1, ease.outBack(clamp(age / 0.09), 2.2));
      const pose = bladePose(cluster, blade, g);
      const u = randRange(S, cluster.i * 7 + b, 52 + frame, 0.3, 0.9);
      const p = projectWorld(project, { x: lerp(pose.base.x, pose.tip.x, u), y: lerp(pose.base.y, pose.tip.y, u), z: pose.tip.z * u });
      sparkle(ctx, p.x, p.y, 1, "#ffffff", RAMP[6], 0.9);
    }
  }
  // chips shaken loose at the tremble beat
  if (t >= TREMBLE && t < SHATTER) {
    for (let b = 0; b < 2; b += 1) {
      const age = t - TREMBLE;
      const life = randRange(S, cluster.i, 61 + b, 0.25, 0.45);
      if (age > life) continue;
      const u = randRange(S, cluster.i, 63 + b, 0.2, 0.9) - ease.inCubic(age / life) * 0.3;
      const p = projectWorld(project, { x: cluster.origin.x, y: cluster.origin.y, z: cluster.H * Math.max(0.1, u) });
      const fall = age * age * 90;
      px(ctx, p.x + (b % 2 ? 1 : -1) * age * 12, p.y + fall, RAMP[6], 1 - age / life);
    }
  }
}

/** The frosted floor: crust + rime tufts + a bloom spilling sideways, melting oldest (nearest) first. */
function drawFrost(ctx, project, t, origin, facing, seed) {
  if (t < START) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const fr = frontRadius(t);
  const end = Math.min(fr, REACH);
  for (let s = -2; s <= end; s += 1) {
    const q = clamp(s / REACH);
    const age = t - arrivalTime(Math.max(0, s));
    if (age < 0) continue;
    const fade = 1 - smooth(MELT + q * 0.35, MELT + q * 0.35 + 0.6, t);
    if (fade <= 0.015) continue;
    const bx = origin.x + f.x * s;
    const by = origin.y + f.y * s;
    const h = rand(S, Math.round(s) + 128, 17);
    const grow = smooth(0, 0.3, age);
    const head = fr - s < 3 && fr < REACH;
    const crust = head || age < 0.06 || h < 0.3 ? "#ffffff" : RAMP[6];
    worldPx(ctx, project, { x: bx, y: by, z: 0 }, crust, fade);
    // rime tufts standing up off the crust
    const L = h < 0.45 ? Math.round(grow * (1 + rand(S, Math.round(s) + 128, 5) * 2.6)) : 0;
    for (let j = 1; j <= L; j += 1) {
      worldPx(ctx, project, { x: bx, y: by, z: j }, j === L ? "#ffffff" : RAMP[5], fade);
    }
    if (L > 1 && rand(S, Math.round(s) + 128, 9) < 0.5) worldPx(ctx, project, { x: bx + right.x, y: by + right.y, z: L - 1 }, RAMP[6], fade);
    // the bloom spills sideways across the floor (world offset along the line normal)
    const D = grow * (2 + rand(S, Math.round(s) + 128, 11) * 4) * (1 - q * 0.3);
    const side = rand(S, Math.round(s) * 31 + 7, 7) < 0.5 ? 1 : -1;
    for (let j = 1; j <= D; j += 1) {
      const c = j < 2 ? RAMP[5] : j < 4 ? RAMP[4] : RAMP[3];
      worldPx(ctx, project, { x: bx + right.x * side * j * 0.9, y: by + right.y * side * j * 0.9, z: 0 }, c, fade * (1.1 - j / (D + 1)));
    }
    if (head && rand(S, Math.round(s), 19) > 0.6) worldPx(ctx, project, { x: bx, y: by, z: 1 }, "#ffffff", fade);
  }
  // cold light the frosted floor gives off, in pools along the line
  const glowK = (1 - smooth(MELT, MELT + 0.9, t)) * smooth(START, START + 0.3, t);
  if (glowK > 0.02) {
    for (let i = 0; i < 6; i += 1) {
      const d = (end * (i + 0.5)) / 6;
      const p = projectWorld(project, { x: origin.x + f.x * d, y: origin.y + f.y * d, z: 1 });
      glowPx(ctx, p.x, p.y, 14, RAMP[4], 0.1 * glowK);
    }
  }
}

/** The running head of the frost line: white-hot glow + streaks thrown ahead. */
function drawFront(ctx, project, t, origin, facing, seed) {
  if (t < START || t > START + RUN + 0.1) return;
  const fr = frontRadius(t);
  if (fr >= REACH - 0.5) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const fade = 1 - seg(t, START + RUN, START + RUN + 0.1);
  const p = projectWorld(project, { x: origin.x + f.x * fr, y: origin.y + f.y * fr, z: 1.5 });
  glowPx(ctx, p.x, p.y, 16, RAMP[5], 0.45 * fade);
  glowPx(ctx, p.x, p.y, 7, "#ffffff", 0.5 * fade);
  sparkle(ctx, p.x, p.y, 2, "#ffffff", RAMP[6], fade);
  for (let i = 0; i < 6; i += 1) {
    const ahead = fr + 1 + i * 3 + rand(S, i, 71) * 2;
    if (ahead > REACH) break;
    const stray = randRange(S, i, 72, -2.5, 2.5);
    const q = projectWorld(project, { x: origin.x + f.x * ahead + right.x * stray, y: origin.y + f.y * ahead + right.y * stray, z: 0.4 + rand(S, i, 73) * 1.5 });
    style(ctx, rand(S, i, 74) > 0.5 ? "#ffffff" : RAMP[6], fade * (0.9 - i * 0.12));
    ctx.fillRect(Math.round(q.x), Math.round(q.y), rand(S, i, 75) > 0.5 ? 2 : 1, 1);
  }
}

/** The moment the blades break: white light along the whole line. */
function drawShatterFlash(ctx, project, t, clusters) {
  const age = t - SHATTER;
  if (age < 0 || age > 0.26) return;
  const k = clamp(1 - age / 0.26);
  for (const cluster of clusters) {
    const u = Math.min(1.1, ease.outBack(clamp((SHATTER - cluster.t0) / 0.09), 2.2));
    const blade = cluster.blades.find((b) => b.main) ?? cluster.blades[0];
    const pose = bladePose(cluster, blade, u);
    const tip = projectWorld(project, pose.tip);
    glowPx(ctx, tip.x, tip.y, 5 + 4 * k, RAMP[5], 0.4 * k);
    glowPx(ctx, tip.x, tip.y, 3, "#ffffff", 0.55 * k);
    sparkle(ctx, tip.x, tip.y, Math.round(1 + 3 * k), "#ffffff", RAMP[6], k);
    // ice dust puff at the base
    const base = projectWorld(project, { x: cluster.origin.x, y: cluster.origin.y, z: 2 });
    ellipseFill(ctx, base.x, base.y - 1, 2.5 + 2.5 * (1 - k), 1.8 + 2 * (1 - k), RAMP[6], 0.3 * k);
  }
}

/** Falling shards + splinters + settling ice + the cold dust of the shatter. */
function drawFragments(ctx, project, t, fragments, splinters, clusters, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const tail = clamp((DURATION - t) / 0.08);
  // ice dust / vapour puffs boiling off each shattered cluster
  for (const cluster of clusters) {
    for (let i = 0; i < 2; i += 1) {
      const t0 = SHATTER + rand(S, cluster.i, 81 + i) * 0.08;
      const age = t - t0;
      const life = randRange(S, cluster.i, 83 + i, 0.6, 1.05);
      if (age < 0 || age > life) continue;
      const u = age / life;
      const drift = randRange(S, cluster.i, 85 + i, -8, 8);
      const wp = {
        x: cluster.origin.x + cluster.right.x * drift + cluster.facing.x * age * 10,
        y: cluster.origin.y + cluster.right.y * drift + cluster.facing.y * age * 10,
        z: 1 + age * randRange(S, cluster.i, 87 + i, 9, 20),
      };
      const p = projectWorld(project, wp);
      ellipseFill(ctx, p.x, p.y, 2.5 + age * 6, 2 + age * 4.5, RAMP[5], (1 - u) * 0.3);
      if (u < 0.4) glowPx(ctx, p.x, p.y, 8, RAMP[4], 0.2 * (1 - u));
    }
  }
  // splinters: fast 1 px chips that fall and rest
  for (const bit of splinters) {
    if (t < bit.spawnT) continue;
    const pos = bit.groundAt(t);
    const z = bit.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    style(ctx, bit.color, 0.95 * tail * (z > 0.4 ? 1 : 0.7));
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
  }
  // the shards themselves
  for (const frag of fragments) {
    if (t < frag.spawnT) continue;
    const pos = frag.groundAt(t);
    const z = frag.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    const X = Math.round(p.x);
    const Y = Math.round(p.y);
    const s = frag.size;
    const alpha = tail * (z > 0.5 ? 1 : 0.62);
    if (z > 0.5) {
      // a tumbling sliver: a short diagonal of ice pixels whose lean follows the spin
      const age = t - frag.spawnT;
      const ang = frag.spin + frag.spinV * age;
      const cx = Math.cos(ang);
      const sy = Math.sin(ang);
      style(ctx, RAMP[2], alpha);
      px(ctx, X - cx * (s + 1), Y + sy * (s + 1), RAMP[2], alpha);
      style(ctx, RAMP[4], alpha);
      px(ctx, X, Y, RAMP[4], alpha);
      style(ctx, RAMP[5], alpha);
      px(ctx, X + cx, Y - sy, RAMP[5], alpha);
      if (s > 1) {
        style(ctx, RAMP[6], alpha);
        px(ctx, X + cx * 2, Y - sy * 2, RAMP[6], alpha);
      }
      style(ctx, "#ffffff", alpha * 0.8);
      px(ctx, X - cx, Y + sy, "#ffffff", alpha * 0.8);
    } else {
      // settled ice chunk, glinting in the melt light
      style(ctx, RAMP[2], alpha);
      ctx.fillRect(X - s, Y, s * 2 + 1, 1);
      style(ctx, RAMP[4], alpha);
      ctx.fillRect(X - s + 1, Y - 1, Math.max(1, s * 2 - 1), 1);
      if (rand(S, frag.i, Math.floor(t * 8)) > 0.72) {
        style(ctx, "#ffffff", alpha * 0.9);
        ctx.fillRect(X, Y - 1, 1, 1);
      }
    }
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
  const origin = originOf(resolveAnchor);
  const groundPoint = { x: origin.x, y: origin.y };
  const clusters = clustersOf(resolveAnchor, facing, seed);
  const items = [];

  // ---- ground layer: the frosted line (crust, rime, bloom, melt) ---------------------------------
  if (time >= START) {
    items.push({
      id: "ice-spikes-frost",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawFrost(ctx, project, time, origin, facing, seed);
      },
    });
  }

  // ---- world layer: running head, the cluster wave, the shatter, the falling ice ------------------
  if (time >= START && time <= START + RUN + 0.1) {
    items.push({
      id: "ice-spikes-front",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFront(ctx, project, time, origin, facing, seed);
      },
    });
  }
  if (time >= START && time < SHATTER) {
    for (const cluster of clusters) {
      if (time < cluster.t0) continue;
      items.push({
        id: `ice-spikes-cluster-${cluster.i}`,
        layer: "world",
        groundPoint: { x: cluster.origin.x, y: cluster.origin.y },
        draw(ctx, project) {
          drawCluster(ctx, project, time, cluster, seed);
        },
      });
    }
  }
  if (time >= SHATTER && time <= SHATTER + 0.26) {
    items.push({
      id: "ice-spikes-shatter",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawShatterFlash(ctx, project, time, clusters);
      },
    });
  }
  if (time >= SHATTER) {
    const fragments = fragmentsOf(resolveAnchor, facing, seed);
    const splinters = splintersOf(resolveAnchor, facing, seed);
    items.push({
      id: "ice-spikes-fragments",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFragments(ctx, project, time, fragments, splinters, clusters, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx ice-spikes, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ start: START, run: RUN, shimmer: SHIMMER, tremble: TREMBLE, flash: FLASH, shatter: SHATTER, melt: MELT, duration: DURATION, reach: REACH, spikeH: SPIKE_H, clusters: CLUSTERS }),
  frontRadius,
  arrivalTime,
  originOf,
  clustersOf,
  fragmentsOf,
  splintersOf,
  bladePose,
});