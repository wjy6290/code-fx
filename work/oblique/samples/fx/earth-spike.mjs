// Sample — pixelfx nature/earth-spike, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/earth-spike.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the eruption with overshoot and the breaking rock are adapted there
// from Sprite Fusion's ice spikes, MIT). Beats kept: the floor cracks with light, stone spikes ram up one cluster
// after another with a white breakthrough frame, chips and dust fly, rubble rains, then the spikes flash together and
// crumble into tumbling rock that lands and settles while the stumps sink.
//
// Oblique rebuild:
//   * the wave runs along the caster's ground `facing` from the `feet@0` anchor: the front distance is the upstream
//     1.7-power ease, every cluster is planted on `origin + facing * d` and its spawn time is the analytic inverse
//     `arrivalTime(d)`, so the ground order of the eruptions is exactly readable and rotating `facing` rotates the
//     whole wave;
//   * every spike is world-space: its base is a ground point (z = 0) and its tip is base + facing*lean at real height
//     z (rasterised row by row through `project`), never a screen-space triangle;
//   * the crumble is closed-form: each spike releases 2-4 rock chunks that start at a real height on the blade, fly,
//     tumble and rest with z exactly 0, and the stumps sink back into the ground;
//   * the cracks are projected world polylines glowing from inside, so they flatten with the ground plane;
//   * one-shot identity preserved: 3.4 s, empty at/after the duration, the last settling dust keeps the tail readable.

import {
  PAL,
  TAU,
  clamp,
  debrisChunk,
  ease,
  fitPalette,
  glowPx,
  groundCracks,
  groundDisc,
  groundFrontBand,
  groundItem,
  groundRing,
  linePx,
  makeR,
  noiseFor,
  novaOrigin,
  normalizeFacing,
  projectWorld,
  px,
  rand,
  randRange,
  rightOf,
  sanitizeSeed,
  seg,
  smooth,
  smokePuff,
  spikeBlade,
  sparkle,
  style,
  tabulate,
  worldItem,
  worldLine,
  xScaleOf,
  forwardOf,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/nature/earth-spike.js";

export const id = "earth-spike";
export const name = "地刺";
export const referenceEffectId = "pixelfx:nature/earth-spike";
export const duration = 3.4;
export const loop = false;
export const defaultSeed = 5;
export const description =
  "地面沿施法朝向裂开发光 → 土石尖刺簇由近及远依次破地而起（outBack 过冲 + 白闪帧，碎石与尘土飞溅）→ 1.5s 全体闪白碎裂成翻滚落石 → 石桩下沉、落石砸地扬尘，裂痕冷却成焦黑地缝。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "地缝沿朝向裂开" },
  { t: 0.34, label: "首簇尖刺破地" },
  { t: 0.6, label: "尖刺簇依次隆起" },
  { t: 0.9, label: "前排尖刺齐立" },
  { t: 1.5, label: "齐闪白 / 碎裂" },
  { t: 1.9, label: "落石翻滚砸地" },
  { t: 2.6, label: "石桩下沉 / 扬尘" },
]);

// ---- timeline (seconds; mirrors upstream earth-spike.js) --------------------------------------------
const START = 0.04; // the cracks start running
const RUN = 0.44; // the wave reaches REACH after RUN seconds
const CRACK = 1.18; // the stone starts to crack and glow
const SPLIT = 1.5; // all spikes flash and break
const FALL = 0.42; // the stumps tip and fall
const SINK = 0.55; // ...then sink
const DURATION = 3.4;
const REACH = 108; // how far the wave runs along the facing (world units)
const SPIKE_H = 44; // crest cluster height (world units; upstream height 62 in a 150-px-tall frame)
const CLUSTERS = 6;
const G = 250; // world units / s^2 for the falling rock

// warm faceted earth-stone ramp (upstream earth-spike palette: dark umber -> pale sand)
const ROCK = fitPalette(["#120c0c", "#251917", "#3b2a24", "#553d31", "#715440", "#8f6e52", "#b8966e", "#e6d0a8"], 8);
const GLOW = fitPalette(PAL.fire, 5);
const DUST = ["#8a8496", "#7d7280", "#6e6470", "#5b5566", "#4a4652"];
const SOIL = PAL.soil;
const N = noiseFor(DURATION);

/** The AoE origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** Facing for this frame. */
export const facingOf = (options = {}) => normalizeFacing(options.facing ?? { x: 1, y: 0 });

/** The wave front's ground distance along the facing at time t (upstream 1.7-power ease). */
export function frontRadius(t) {
  if (t < START) return 0;
  return REACH * (1 - Math.pow(1 - seg(t, START, START + RUN), 1.7));
}

/** Exact time the front reaches a ground distance (analytic inverse of the 1.7-power front). */
export function arrivalTime(distance) {
  const d = clamp(distance / REACH, 0, 0.999);
  return START + RUN * (1 - Math.pow(1 - d, 1 / 1.7));
}

/** Height envelope along the line: a crest a little past the middle (upstream `env`). */
const env = (q) => 0.3 + 0.7 * Math.exp(-Math.pow((q - 0.62) / 0.3, 2));

/** The spike clusters along the ground line, in strictly increasing distance *and* spawn time. */
export function clustersOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const origin = originOf(resolveAnchor);
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const clusters = [];
  let d = 14;
  let i = 0;
  while (d < REACH - 6 && i < CLUSTERS) {
    const q = d / REACH;
    const H = SPIKE_H * env(q) * randRange(S, i, 1, 0.88, 1.06);
    const wPx = clamp(H * 0.85 * 0.3, 3.5, 12);
    const leanBase = H * randRange(S, i, 2, 0.2, 0.34);
    const blades = [
      {
        dx: randRange(S, i, 3, 2.4, 5), // lateral offset along the right vector
        h: H * randRange(S, i, 4, 0.5, 0.68),
        w: wPx * 0.72,
        lean: leanBase * randRange(S, i, 5, 0.8, 1.3),
        delay: randRange(S, i, 6, 0.02, 0.05),
        back: true,
        main: false,
      },
      {
        dx: 0,
        h: H,
        w: wPx,
        lean: leanBase,
        delay: 0,
        back: false,
        main: true,
      },
      {
        dx: -randRange(S, i, 7, 1.8, 3.6),
        h: H * randRange(S, i, 8, 0.24, 0.4),
        w: wPx * 0.55,
        lean: leanBase * randRange(S, i, 9, -0.14, 0.1),
        delay: randRange(S, i, 10, 0.03, 0.07),
        back: false,
        main: false,
      },
    ];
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
    d += randRange(S, i, 11, 17, 21);
    i += 1;
  }
  return clusters;
}

/** World-space spike pose at "stood up" amount g (0..1): base on the floor, tip leaning forward at height h. */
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

/** The growth envelope of a blade at time t (0 before its burst, outBack overshoot, white first frames). */
export function bladeGrowth(cluster, blade, t) {
  const age = t - cluster.t0 - blade.delay;
  if (age <= 0) return 0;
  return Math.min(1.15, ease.outBack(clamp(age / 0.12), 2.2));
}

/** Whether the whole wave should be drawn white-hot (breakthrough frames and the shared split flash). */
export function isWhiteFrame(cluster, blade, t) {
  const age = t - cluster.t0 - blade.delay;
  return (age >= 0 && age < 0.035) || (t >= SPLIT - 0.045 && t < SPLIT);
}

/** Rock rubble: each blade releases 3 chunks that start at a real height on the blade and land at z = 0. */
export function rubbleOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const clusters = clustersOf(resolveAnchor, facing, seed);
  const chunks = [];
  let index = 0;
  for (const cluster of clusters) {
    for (let b = 0; b < cluster.blades.length; b += 1) {
      const blade = cluster.blades[b];
      const { base, tip } = bladePose(cluster, blade, 1);
      const pieces = 3 + (blade.main ? 1 : 0);
      for (let k = 0; k < pieces; k += 1) {
        const u = (k + 0.5) / pieces;
        const x0 = base.x + (tip.x - base.x) * u;
        const y0 = base.y + (tip.y - base.y) * u;
        const z0 = Math.max(1, blade.h * u * 0.9);
        const side = rand(S, index, 21) > 0.5 ? 1 : -1;
        const out = randRange(S, index, 22, 8, 26);
        const fwd = randRange(S, index, 23, -8, 16);
        const vx = cluster.right.x * out * side + cluster.facing.x * fwd;
        const vy = cluster.right.y * out * side + cluster.facing.y * fwd;
        const vz = randRange(S, index, 24, 20, 62);
        const tg = (vz + Math.sqrt(vz * vz + 2 * G * z0)) / G;
        const key = index;
        const born = SPLIT + rand(S, key, 25) * 0.04;
        chunks.push({
          i: key,
          cluster: cluster.i,
          born,
          landT: born + tg,
          start: { x: x0, y: y0, z: z0 },
          rest: { x: x0 + vx * tg, y: y0 + vy * tg },
          vx,
          vy,
          vz,
          z0,
          tg,
          size: 1 + (rand(S, key, 26) > 0.6 ? 1 : 0),
          spin: randRange(S, key, 27, 0, TAU),
          spinV: randRange(S, key, 28, -16, 16),
          color: ROCK[2 + Math.round(rand(S, key, 29) * 3)],
          zAt(t) {
            const age = t - born;
            if (age <= 0) return z0;
            if (age >= tg) return 0;
            return Math.max(0, z0 + vz * age - 0.5 * G * age * age);
          },
          groundAt(t) {
            const age = t - born;
            if (age <= 0) return { x: x0, y: y0 };
            if (age >= tg) return { x: x0 + vx * tg, y: y0 + vy * tg };
            return { x: x0 + vx * age, y: y0 + vy * age };
          },
        });
        index += 1;
      }
    }
  }
  return chunks;
}

/** Dust puffs kicked up where the spikes break and where rubble lands. */
export function dustOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const clusters = clustersOf(resolveAnchor, facing, seed);
  const puffs = [];
  for (const cluster of clusters) {
    for (let k = 0; k < 4; k += 1) {
      puffs.push({
        x: cluster.origin.x + randRange(S, cluster.i * 5 + k, 31, -6, 6),
        y: cluster.origin.y + randRange(S, cluster.i * 5 + k, 32, -4, 4),
        born: cluster.t0 + rand(S, cluster.i * 5 + k, 33) * 0.1,
        life: randRange(S, cluster.i * 5 + k, 34, 0.8, 1.4),
        rise: randRange(S, cluster.i * 5 + k, 35, 6, 18),
        size: randRange(S, cluster.i * 5 + k, 36, 3, 6),
        drift: randRange(S, cluster.i * 5 + k, 37, -14, 14),
      });
    }
  }
  return puffs;
}

// ---- drawing --------------------------------------------------------------------------------------

/** The ground layer: the glowing seam running along the facing, the cracks, and the settling dust ring. */
function drawGround(ctx, project, t, origin, facing, clusters, gseed) {
  const S = sanitizeSeed(gseed, defaultSeed);
  const fr = frontRadius(t);
  const heat = t < SPLIT ? smooth(0, 0.3, t) * (1 - smooth(SPLIT, SPLIT + 0.9, t)) : Math.max(0, 1 - (t - SPLIT) / 0.5) * 0.5;
  const fade = 1 - smooth(DURATION - 0.55, DURATION - 0.08, t);
  const front = forwardOf(origin, facing, Math.max(0, Math.min(fr, REACH)));
  // the first frame: the ground is already trembling where the wave will break through
  if (fr < 2) {
    const k = clamp(t / 0.12);
    const p = projectWorld(project, origin);
    glowPx(ctx, p.x, p.y, 6 + 8 * k, GLOW[2], 0.22 + 0.2 * k);
    groundDisc(ctx, project, origin, 3 + 4 * k, { step: 2, alphaAt: (u) => 0.4 * (1 - u), colorAt: () => ROCK[1] });
  }
  // the seam: a dark split with a hot glow inside it, running out with the front
  if (fr > 1) {
    const right = rightOf(facing);
    for (let s = 0; s <= Math.min(fr, REACH); s += 2.4) {
      const wob = Math.sin(s * 0.21) * 1.4;
      const wp = forwardOf(origin, facing, s, wob);
      const near = clamp(1 - (fr - s) / 16);
      worldLine(ctx, project, { x: wp.x, y: wp.y, z: 0.1 }, { x: wp.x, y: wp.y, z: 0.2 }, heat > 0.4 ? "#ffffff" : heat > 0.12 ? GLOW[2] : ROCK[1], clamp(0.35 + 0.65 * near) * fade);
      if (near > 0.4 && heat > 0.3 && s % 4.8 < 2.4) {
        const p = projectWorld(project, { x: wp.x, y: wp.y, z: 0.4 });
        glowPx(ctx, p.x, p.y, 5, GLOW[2], 0.3 * near * heat * fade);
      }
      // lateral hair cracks
      if (s % 7.2 < 2.4) {
        const side = rand(S, Math.round(s), 41) > 0.5 ? 1 : -1;
        const q = { x: wp.x + right.x * side * (2 + rand(S, Math.round(s), 42) * 4), y: wp.y + right.y * side * (2 + rand(S, Math.round(s), 43) * 4), z: 0.12 };
        worldLine(ctx, project, { x: wp.x, y: wp.y, z: 0.1 }, q, ROCK[1], 0.6 * fade);
      }
    }
    // the hot head of the front
    if (fr < REACH - 0.5) {
      const p = projectWorld(project, { x: front.x, y: front.y, z: 0.6 });
      glowPx(ctx, p.x, p.y, 14, GLOW[2], 0.45 * fade);
      sparkle(ctx, p.x, p.y, 2, "#ffffff", GLOW[3], 0.8 * fade);
    }
  }
  // radial crack burst under the origin (the floor first gives way there)
  groundCracks(ctx, project, origin, {
    reach: 26 * ease.outCubic(clamp((t - START) / 0.35)),
    count: 8,
    seed: gseed,
    alpha: 0.9 * fade,
    color: ROCK[0],
    hotColor: heat > 0.2 ? GLOW[2] : null,
    width: 1.4,
  });
  // the slabs of floor shoved up around the first clusters: dark patches under each cluster
  for (const cluster of clusters) {
    if (t < cluster.t0) continue;
    const k = smooth(cluster.t0, cluster.t0 + 0.3, t);
    groundDisc(ctx, project, cluster.origin, cluster.wPx * 1.35, {
      step: 2,
      alphaAt: (u) => 0.5 * k * fade * (1 - u) * (1 - u),
      colorAt: () => (rand(S, cluster.i, 51) > 0.5 ? SOIL[1] : ROCK[1]),
    });
    if (heat > 0.15) {
      const p = projectWorld(project, cluster.origin);
      glowPx(ctx, p.x, p.y, 10, GLOW[2], 0.16 * heat * k * fade);
    }
  }
  // the settling dust ring after the split
  if (t >= SPLIT) {
    const age = t - SPLIT;
    const k = clamp(1 - age / 1.1);
    const mid = forwardOf(origin, facing, REACH * 0.55);
    groundRing(ctx, project, mid, { radius: 12 + 60 * ease.outCubic(clamp(age / 0.9)), color: DUST[2], alpha: 0.35 * k, segments: 48 });
    groundRing(ctx, project, origin, { radius: 8 + 20 * ease.outCubic(clamp(age / 0.7)), color: SOIL[3], alpha: 0.4 * k, segments: 30 });
  }
}

/** One cluster: its blades rise in order (back, main, front), flash white and stand. */
function drawCluster(ctx, project, t, cluster, seed) {
  if (t >= SPLIT) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const order = [cluster.blades[0], cluster.blades[1], cluster.blades[2]];
  for (const blade of order) {
    if (!blade) continue;
    const g = bladeGrowth(cluster, blade, t);
    if (g <= 0.02) continue;
    const pose = bladePose(cluster, blade, Math.min(1.1, g));
    spikeBlade(ctx, project, {
      base: pose.base,
      tip: pose.tip,
      width: blade.w,
      palette: ROCK,
      alpha: 1,
      dim: blade.back ? 1 : 0,
      white: isWhiteFrame(cluster, blade, t),
      jag: rand(S, cluster.i * 7 + (blade.main ? 0 : 1), 61) > 0.45 ? randRange(S, cluster.i, 62, 0.35, 0.6) : -1,
      glint: t > CRACK && t < SPLIT ? ((t - CRACK) * 0.8) % 1 : -1,
    });
    // chips shed at the breakout
    const age = t - cluster.t0 - blade.delay;
    if (age >= 0 && age < 0.18) {
      const k = 1 - age / 0.18;
      const p = projectWorld(project, { x: pose.base.x, y: pose.base.y, z: 2 });
      glowPx(ctx, p.x, p.y, 10, "#ffffff", 0.4 * k);
      for (let i = 0; i < 3; i += 1) {
        const a = rand(S, cluster.i * 13 + i, 63) * TAU;
        const q = projectWorld(project, { x: pose.base.x + Math.cos(a) * age * 40, y: pose.base.y + Math.sin(a) * age * 24, z: 2 + age * 60 });
        px(ctx, q.x, q.y, ROCK[5], k);
      }
    }
  }
  // the cracking glow along the main blade's ridge
  const crackK = t > CRACK ? smooth(CRACK, SPLIT - 0.05, t) : 0;
  if (crackK > 0) {
    const main = cluster.blades[1];
    const pose = bladePose(cluster, main, Math.min(1.1, bladeGrowth(cluster, main, t)));
    for (let u = 0.1; u < 0.9; u += 0.12) {
      const p = projectWorld(project, {
        x: pose.base.x + (pose.tip.x - pose.base.x) * u,
        y: pose.base.y + (pose.tip.y - pose.base.y) * u,
        z: Math.max(0.4, main.h * u),
      });
      px(ctx, p.x, p.y, crackK > 0.6 && rand(S, cluster.i, 71) > 0.4 ? GLOW[3] : GLOW[2], 0.8 * crackK);
      if (u < 0.5) glowPx(ctx, p.x, p.y, 4, GLOW[1], 0.2 * crackK);
    }
  }
  // chips trickling off while it stands
  if (t > cluster.t0 + 0.25 && t < SPLIT) {
    const main = cluster.blades[1];
    const pose = bladePose(cluster, main, 1);
    for (let i = 0; i < 2; i += 1) {
      const cycle = ((t - cluster.t0) * 0.8 + i * 0.5) % 1;
      const u = 0.2 + 0.7 * cycle;
      const p = projectWorld(project, {
        x: pose.base.x + (pose.tip.x - pose.base.x) * u + Math.sin(t * 4 + i) * 2,
        y: pose.base.y + Math.sin(t * 3 + i) * 1.5,
        z: Math.max(0.3, main.h * u - cycle * cycle * main.h * 0.7),
      });
      px(ctx, p.x, p.y, ROCK[4], 0.7 * (1 - cycle));
    }
  }
}

/** The split: a white flash along the whole line as every spike breaks. */
function drawSplitFlash(ctx, project, t, clusters) {
  const age = t - SPLIT;
  if (age < 0 || age > 0.24) return;
  const k = 1 - age / 0.24;
  for (const cluster of clusters) {
    const main = cluster.blades[1];
    const pose = bladePose(cluster, main, 1.1);
    const tip = projectWorld(project, pose.tip);
    glowPx(ctx, tip.x, tip.y, 6 + 5 * k, GLOW[2], 0.4 * k);
    px(ctx, tip.x, tip.y, "#ffffff", 0.9 * k);
    for (let i = 0; i < 3; i += 1) {
      const a = (i / 3) * TAU + cluster.i;
      const p = projectWorld(project, { x: pose.tip.x + Math.cos(a) * 4, y: pose.tip.y + Math.sin(a) * 3, z: main.h + 2 });
      px(ctx, p.x, p.y, "#ffffff", k);
    }
  }
}

/** Rock rubble + dust (chunks land at z exactly 0; a short glint on the resting stones). */
function drawRubble(ctx, project, t, chunks, puffs, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const chunk of chunks) {
    if (t < chunk.born) continue;
    const z = chunk.zAt(t);
    const pos = chunk.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.4, z) });
    const alpha = clamp((DURATION - t) / 0.4);
    const X = Math.round(p.x);
    const Y = Math.round(p.y);
    if (z > 0.5) {
      const age = t - chunk.born;
      const ang = chunk.spin + chunk.spinV * age;
      style(ctx, ROCK[1], alpha);
      ctx.fillRect(X, Y, 1, 1);
      style(ctx, chunk.color, alpha);
      ctx.fillRect(X + Math.round(Math.cos(ang) * 2), Y + Math.round(Math.sin(ang)), 1, 1);
      if (chunk.size > 1) {
        style(ctx, ROCK[5], alpha);
        ctx.fillRect(X + Math.round(Math.cos(ang) * 2) , Y - 1, 1, 1);
      }
    } else {
      // resting stone: a low lump with a lit top
      style(ctx, ROCK[1], alpha);
      ctx.fillRect(X - chunk.size, Y, chunk.size * 2 + 1, 1);
      style(ctx, chunk.color, alpha);
      ctx.fillRect(X - chunk.size + 1, Y - 1, Math.max(1, chunk.size * 2 - 1), 1);
      if (rand(S, chunk.i, Math.floor(t * 8)) > 0.7) px(ctx, X, Y - 2, ROCK[6], 0.8 * alpha);
    }
  }
  // dust puffs
  for (const puff of puffs) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const wp = {
      x: puff.x + puff.drift * age,
      y: puff.y + puff.drift * 0.4 * age,
      z: 1 + puff.rise * u,
    };
    smokePuff(ctx, project, wp, 1 - u, puff.size * (0.7 + u * 1.1), DUST, { aMul: 0.55 });
  }
}

/** Sinking stumps after the split: short broken bases that slide back under the floor. */
function drawStumps(ctx, project, t, clusters, seed) {
  if (t < SPLIT) return;
  const S = sanitizeSeed(seed, defaultSeed);
  for (const cluster of clusters) {
    const age = t - SPLIT - FALL * 0.4;
    if (age < 0) continue;
    const main = cluster.blades[1];
    const u = clamp(age / (FALL + SINK));
    const h = main.h * 0.22 * (1 - u);
    if (h < 1) continue;
    const base = { x: cluster.origin.x, y: cluster.origin.y, z: 0 };
    const tip = { x: base.x + cluster.facing.x * main.lean * 0.3, y: base.y + cluster.facing.y * main.lean * 0.3, z: h };
    spikeBlade(ctx, project, { base, tip, width: main.w * 0.8, palette: ROCK, alpha: 1 - u * 0.5, dim: 1, jag: -1, glint: -1 });
    if (u < 0.15) {
      const p = projectWorld(project, { x: base.x, y: base.y, z: 1 });
      glowPx(ctx, p.x, p.y, 8, DUST[3], 0.3 * (1 - u / 0.15));
    }
    void S;
  }
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = facingOf(options);
  const origin = originOf(options.resolveAnchor);
  const groundPoint = { x: origin.x, y: origin.y };
  const clusters = clustersOf(options.resolveAnchor, facing, seed);
  const items = [];

  // ---- ground layer: the glowing seam, cracks, floor patches, settling dust --------------------------
  items.push(groundItem("earth-spike-ground", groundPoint, (ctx, project) => drawGround(ctx, project, time, origin, facing, clusters, seed)));

  // ---- world layer: the spike clusters in ground order, the split flash, the rubble -----------------
  if (time >= START && time < SPLIT) {
    for (const cluster of clusters) {
      if (time < cluster.t0) continue;
      items.push(
        worldItem(`earth-spike-cluster-${cluster.i}`, { x: cluster.origin.x, y: cluster.origin.y }, (ctx, project) => drawCluster(ctx, project, time, cluster, seed)),
      );
    }
  }
  if (time >= SPLIT) {
    items.push(worldItem("earth-spike-rubble", groundPoint, (ctx, project) => drawRubble(ctx, project, time, rubbleOf(options.resolveAnchor, facing, seed), dustOf(options.resolveAnchor, facing, seed), seed)));
    items.push(worldItem("earth-spike-stumps", groundPoint, (ctx, project) => drawStumps(ctx, project, time, clusters, seed)));
  }
  if (time >= SPLIT && time < SPLIT + 0.24) {
    items.push(worldItem("earth-spike-split", groundPoint, (ctx, project) => drawSplitFlash(ctx, project, time, clusters)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx earth-spike, MIT) for the horizontal reference canvas. */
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
    start: START,
    run: RUN,
    crack: CRACK,
    split: SPLIT,
    fall: FALL,
    sink: SINK,
    duration: DURATION,
    reach: REACH,
    spikeH: SPIKE_H,
    clusters: CLUSTERS,
    gravity: G,
  }),
  originOf,
  facingOf,
  frontRadius,
  arrivalTime,
  clustersOf,
  bladePose,
  bladeGrowth,
  isWhiteFrame,
  rubbleOf,
  dustOf,
  palettes: Object.freeze({ rock: ROCK, glow: GLOW, soil: SOIL, dust: DUST }),
  /** The wave front's world point at time t (the `origin + facing * d(t)` assertion). */
  frontPoint(resolveAnchor, facing, t) {
    return forwardOf(originOf(resolveAnchor), facing, frontRadius(t));
  },
  frontSamples(resolveAnchor, facing, times) {
    return times.map((time) => ({ t: time, d: frontRadius(time), point: forwardOf(originOf(resolveAnchor), facing, frontRadius(time)) }));
  },
});