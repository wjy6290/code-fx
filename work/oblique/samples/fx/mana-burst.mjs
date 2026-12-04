// Sample — pixelfx arcane/mana-burst, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/arcane/mana-burst.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: energy streaks rush in from all round and a swelling ball
// of light gathers above the caster, a white release flash throws a spray of motes/stars, two rings rip outward, and
// nine glowing runes are flung out round the burst — each one bobs while it burns and pops in its turn, leaving a
// short-lived ring and spark spray, then the whole thing clears.
//
// Oblique rebuild:
//   * the whole burst is committed to the caster's `feet@0` ground point (`novaOrigin`); the casting circle is a
//     projected world-plane sigil (radius a pure function of time) and the burst itself happens at a real world z
//     above it (BURST_Z), not at a fixed side-view screen offset;
//   * the two expanding rings are authored as ground nova bands (the floor catches the burst) plus two 3D rings in
//     the vertical casting plane around the burst point, clipped where they would sink under the floor — the
//     upstream "cut off where they meet the floor" rule becomes real geometry;
//   * the nine runes are closed-form bodies: exponential drag along the ground, gravity in z, and a fixed pop time
//     per rune, so jumping to any t rebuilds the same arcs; each pop is a flare + ring + spark spray and leaves a
//     cooling mark on the floor below it;
//   * the one-shot tail keeps a few floor embers twinkling until duration-ε, then the frame is empty at the duration.

import {
  PAL,
  TAU,
  clamp,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundNovaBand,
  groundRing,
  groundRuneCircle,
  linePx,
  novaOrigin,
  projectWorld,
  px,
  rand,
  sanitizeSeed,
  smooth,
  sparkle,
  style,
  tabulate,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/arcane/mana-burst.js";

export const id = "mana-burst";
export const name = "法力爆发";
export const referenceEffectId = "pixelfx:arcane/mana-burst";
export const duration = 1.8;
export const loop = false;
export const defaultSeed = 9;
export const description =
  "脚下法阵亮起、能量从四周地面与空中汇入胸口上方的聚能点 → 0.22s 白闪爆发：地面冲击环 + 竖直能量环 + 微粒迸散 → 9 枚符文带着阻尼径向飞出、逐枚炸成火花并在地面留光斑 → 余烬清尾。";

export const keyframes = Object.freeze([
  { t: 0.08, label: "法阵亮起 / 能量汇聚" },
  { t: 0.22, label: "白闪爆发" },
  { t: 0.32, label: "冲击环扩散" },
  { t: 0.62, label: "符文飞出减速" },
  { t: 0.9, label: "符文逐枚炸开" },
  { t: 1.32, label: "余波 / 地面光斑冷却" },
]);

// ---- timeline (seconds; mirrors upstream mana-burst.js) ------------------------------------------
const GATHER = 0.22; // release
const SIGIL = 30; // casting-circle radius on the ground (world units)
const BURST_Z = 20; // burst height above the caster's feet (a real world z)
const DRAG = 4.2; // upstream exponential drag on the flung runes
const RUNE_GRAVITY = 90; // world z gravity on the rune bodies
const DURATION = 1.8;
const NRUNE = 9;
const FLASH_END = GATHER + 0.6;

const ARCANE = fitPalette(PAL.arcane, 8);
const LEVELS = ["#ffffff", ARCANE[6], ARCANE[5], ARCANE[4], ARCANE[3]];
// 5x7 sigils for the runes that fly out on their own (upstream arcane/_lib SIGILS, MIT).
const SIGILS = Object.freeze([
  ["..#..", ".#.#.", "#.#.#", "..#..", ".###.", "..#..", ".#.#."],
  ["#...#", ".#.#.", "..#..", ".###.", "..#..", ".#.#.", "#...#"],
  ["#....", "##...", "#.#..", "#..#.", "#.#..", "##...", "#...."],
  ["..#..", "#.#.#", ".###.", "..#..", "..#..", ".#.#.", "#...#"],
  ["#.#.#", "#.#.#", "#####", "..#..", "..#..", "..#..", ".###."],
  ["#...#", "##.##", "#.#.#", "#...#", "#.#.#", "##.##", "#...#"],
  ["..#..", ".#.#.", "#...#", ".#.#.", "..#..", "..#..", "..#.."],
  ["#..#.", "#.#..", "##...", "#....", "##...", "#.#..", "#..#."],
]);

/** The ground point the whole burst is committed to: the caster's feet at t=0. */
export function centerOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** The gather/ burst point: straight above the committed ground point at the release height. */
export function burstPoint(resolveAnchor) {
  const c = centerOf(resolveAnchor);
  return { x: c.x, y: c.y, z: BURST_Z };
}

// ---- deterministic envelopes (debug + tests) -----------------------------------------------------

/** Casting-circle radius envelope: it is written in quickly, holds, then flares a touch at the release. */
export function sigilRadiusAt(t) {
  if (t <= 0) return 0;
  if (t < 0.14) return SIGIL * ease.outCubic(clamp(t / 0.14));
  if (t < GATHER) return SIGIL;
  return SIGIL * (1 + 0.1 * Math.exp(-(t - GATHER) * 9));
}

/** Casting-circle alpha: draws in, holds, then dies away after the burst. */
export function sigilAlphaAt(t) {
  if (t < 0) return 0;
  if (t < GATHER) {
    const draw = smooth(0, 0.16, t);
    return draw * (0.55 + 0.45 * clamp(t / GATHER));
  }
  return clamp(1 - (t - GATHER) / 1.15);
}

/** Radius of the two expanding rings (ground band radius), pure `outCubic` of the release progress. */
export function ringRadiusAt(t, index = 0) {
  if (t < GATHER) return 0;
  const q = (t - GATHER) / 0.6;
  if (q >= 1) return index === 0 ? 4 + 66 : 2 + 40;
  const e = ease.outCubic(q);
  return index === 0 ? 4 + 66 * e : 2 + 38 * ease.outCubic(Math.min(1, q * 1.4));
}

/** The swelling gather ball radius (design px): grows from a spark to a bright ball by the release. */
export function gatherBallRadius(t) {
  if (t < 0 || t > GATHER) return 0;
  const k = clamp(t / GATHER);
  return 1 + 4.5 * k * k;
}

/**
 * The nine flung runes: launch angle, closed-form ground/z path (exponential drag + gravity) and its fixed pop
 * time. The pop times strictly increase with the index, exactly like the upstream `pop` chain.
 */
export function runesOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, NRUNE, 60, (r, i) => {
    const a = (i / NRUNE) * TAU + r.range(-0.25, 0.25) - Math.PI / 2;
    const sp = r.range(150, 210);
    const vz = r.range(6, 46);
    const life = i * 0.065 + r.range(0, 0.05); // pop = GATHER + 0.42 + this
    const pop = GATHER + 0.42 + life;
    const travel = (age) => (sp * (1 - Math.exp(-DRAG * Math.max(0, age)))) / DRAG;
    return {
      i,
      angle: a,
      sp,
      vz,
      pop,
      life,
      /** World position of the rune at time t (ground offset from the centre, real z). */
      at(t) {
        const age = t - GATHER;
        if (age <= 0) return { x: center.x, y: center.y, z: BURST_Z };
        const d = travel(Math.min(age, pop - GATHER));
        return {
          x: center.x + Math.cos(a) * d,
          y: center.y + Math.sin(a) * d,
          z: Math.max(1, BURST_Z + vz * age - 0.5 * RUNE_GRAVITY * age * age),
        };
      },
      /** The ground point below the rune where its cooling mark lands. */
      ground(i2 = this) {
        const end = i2.at(i2.pop);
        return { x: end.x, y: end.y, z: 0 };
      },
    };
  });
}

/** Motes and stars sprayed out of the release (a real z arc, they fall back to the floor). */
export function sprayOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 64, 120, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(55, 135);
    const vz = r.range(10, 95);
    const life = r.range(0.3, 0.7);
    return {
      angle: a,
      sp,
      vz,
      life,
      star: r.chance(0.35),
      size: r.range(0.8, 1.8),
      at(t) {
        const age = clamp(t - GATHER, 0, 9);
        const z = BURST_Z + vz * age - 0.5 * 260 * age * age;
        const travel = Math.min(age, (vz + Math.sqrt(vz * vz + 2 * 260 * BURST_Z)) / 260);
        return {
          x: center.x + Math.cos(a) * sp * travel,
          y: center.y + Math.sin(a) * sp * travel,
          z: Math.max(0, BURST_Z + vz * travel - 0.5 * 260 * travel * travel),
        };
      },
    };
  });
}

/** Fast white sparks of the release (low, they die on the floor). */
export function sparksOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 22, 160, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(85, 175);
    return { angle: a, sp, life: r.range(0.2, 0.42) };
  });
}

/** Pop sparks: thrown from each rune when it bursts. */
export function popSparksOf(rune, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 10, 220 + rune.i * 7, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(35, 95);
    return { angle: a, sp, vz: r.range(20, 80), life: r.range(0.16, 0.36) };
  });
}

/** The cooling tail: floor embers flickering out until just before the duration. */
export function tailOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 14, 420, (r, i) => ({
    born: 1.42 + i * 0.024,
    life: 0.07 + 0.03 * (i % 2),
    angle: r.range(0, TAU),
    dist: r.range(SIGIL * 0.3, SIGIL * 1.6),
    hot: r.range(0, 1),
  }));
}

// ---- drawing ------------------------------------------------------------------------------------

/** The casting circle on the floor: rune ring + a light ring contracting in while the ball gathers. */
function drawSigil(ctx, project, t, center, seed) {
  const a = sigilAlphaAt(t);
  if (a <= 0.01) return;
  const radius = sigilRadiusAt(t);
  if (radius > 1) {
    groundRuneCircle(ctx, project, center, radius, ARCANE, {
      phase: t * 0.7,
      alpha: a,
      ticks: 12,
      glow: 0.22,
      inner: 0.58,
      spin: 0.65,
    });
  }
  // the floor under it warms up
  groundDisc(ctx, project, center, radius * 1.15, {
    step: 4,
    alphaAt: (u) => 0.16 * a * (1 - u) * (1 - u),
    colorAt: () => ARCANE[3],
  });
  // a ring of light contracting to the heart of the circle while it gathers
  if (t < GATHER) {
    const k = clamp(t / GATHER);
    groundRing(ctx, project, center, {
      radius: radius + 2 + 16 * (1 - ease.outCubic(k)),
      color: k > 0.6 ? "#ffffff" : ARCANE[6],
      alpha: (0.5 + 0.5 * k) * a,
      segments: 40,
    });
  }
  // glints running round the rim after the release
  if (t >= GATHER) {
    const left = clamp(1 - (t - GATHER) / 1.15);
    for (let i = 0; i < 12; i += 1) {
      const g = (i / 12) * TAU + t * 1.6;
      const p = projectWorld(project, { x: center.x + Math.cos(g) * radius, y: center.y + Math.sin(g) * radius, z: 0.6 });
      if (Math.sin(t * 23 + i * 2.1) > 0) sparkle(ctx, p.x, p.y, 1, "#ffffff", ARCANE[6], left);
    }
  }
}

/** The gather: streaks of light rushing in from all round and the swelling ball at the burst point. */
function drawGather(ctx, project, t, center, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const burst = { x: center.x, y: center.y, z: BURST_Z };
  const bp = projectWorld(project, burst);
  if (t < GATHER) {
    const k = clamp(t / GATHER);
    for (let i = 0; i < 16; i += 1) {
      const born = rand(S, i, 401) * GATHER * 0.7;
      const age = t - born;
      if (age < 0) continue;
      const u = clamp(age / (GATHER * 0.6));
      const a = rand(S, i, 402) * TAU;
      const d0 = rand(S, i, 403) * 34 + 14;
      const d = d0 * (1 - ease.inCubic(u));
      const from = { x: center.x + Math.cos(a) * d, y: center.y + Math.sin(a) * d, z: 2 + (1 - u) * (BURST_Z - 2) };
      const p = projectWorld(project, from);
      linePx(ctx, p.x, p.y, bp.x, bp.y, ARCANE[5], 0.35 * (1 - u) * k);
      px(ctx, p.x, p.y, u < 0.5 ? ARCANE[6] : ARCANE[4], (1 - u) * 0.9);
    }
    const r = gatherBallRadius(t);
    px(ctx, bp.x, bp.y, "#ffffff", 1);
    glowPx(ctx, bp.x, bp.y, 5 + r * 2, ARCANE[5], 0.32 + 0.45 * k);
    sparkle(ctx, bp.x, bp.y, Math.max(1, Math.round(r * 0.6)), ARCANE[6], ARCANE[5], 0.5 + 0.4 * k);
    return;
  }
  // the instant of release: a white bloom swallowing the gather point
  const age = t - GATHER;
  if (age < 0.3) {
    const k = 1 - age / 0.3;
    glowPx(ctx, bp.x, bp.y, 16 + 18 * (1 - k), "#ffffff", 0.9 * k);
    glowPx(ctx, bp.x, bp.y, 26 + 14 * (1 - k), ARCANE[5], 0.55 * k);
    px(ctx, bp.x, bp.y, "#ffffff", k);
    sparkle(ctx, bp.x, bp.y, 3 + Math.round(3 * k), "#ffffff", ARCANE[6], k);
  }
}

/** The expanding rings: ground bands + the vertical casting-plane rings clipped above the floor. */
function drawRings(ctx, project, t, center) {
  if (t < GATHER || t > GATHER + 0.62) return;
  const q = (t - GATHER) / 0.6;
  const k = clamp(1 - q);
  // the floor catches the burst
  for (let idx = 0; idx < 2; idx += 1) {
    const radius = ringRadiusAt(t, idx);
    if (radius < 1) continue;
    groundNovaBand(ctx, project, center, {
      radius,
      thickness: Math.max(1, (idx === 0 ? 5 : 3) * (1 - q)),
      ramp: [ARCANE[3], ARCANE[4], ARCANE[5], ARCANE[6], "#ffffff"],
      alpha: idx === 0 ? k : k * 0.8,
      hot: false,
      layers: [
        { inset: 0, color: idx === 0 ? "#ffffff" : ARCANE[6], alpha: k * 0.85 },
        { inset: Math.max(1, (idx === 0 ? 2.5 : 1.5) * (1 - q)), color: ARCANE[5], alpha: k * 0.55 },
      ],
      segments: Math.max(28, Math.ceil(radius * 1.5)),
    });
  }
  // vertical rings in the casting plane around the burst point (real world circles; clipped under the floor)
  for (let idx = 0; idx < 2; idx += 1) {
    const radius = ringRadiusAt(t, idx) * 0.9;
    if (radius < 1) continue;
    const n = Math.max(24, Math.ceil(radius * 2.2));
    let prev = null;
    for (let j = 0; j <= n; j += 1) {
      const g = (j / n) * TAU;
      const z = BURST_Z + Math.sin(g) * radius;
      if (z < 0.5) {
        prev = null;
        continue;
      }
      const p = projectWorld(project, { x: center.x + Math.cos(g) * radius, y: center.y, z });
      const col = idx === 0 ? (q < 0.2 ? "#ffffff" : ARCANE[6]) : ARCANE[5];
      if (prev) linePx(ctx, prev.x, prev.y, p.x, p.y, col, (1.15 - q) * (idx === 0 ? 1 : 0.8));
      else px(ctx, p.x, p.y, col, (1.15 - q) * (idx === 0 ? 1 : 0.8));
      prev = p;
      if (j % 5 === 0) glowPx(ctx, p.x, p.y, 4, ARCANE[5], 0.18 * k);
    }
  }
}

/** The spray: motes / stars / sparks flung out of the release. */
function drawSpray(ctx, project, t, center, seed) {
  if (t < GATHER) return;
  for (const s of sprayOf(center, seed)) {
    const age = t - GATHER;
    if (age > s.life) continue;
    const u = age / s.life;
    const pos = s.at(t);
    const prev = s.at(t - 0.03);
    const p = projectWorld(project, pos);
    if (pos.z > 0.4) {
      const q = projectWorld(project, prev);
      linePx(ctx, q.x, q.y, p.x, p.y, u < 0.4 ? "#ffffff" : ARCANE[5], 1 - u);
    }
    if (s.star) sparkle(ctx, p.x, p.y, Math.max(1, Math.round(s.size * (1 - u * 0.4))), u < 0.35 ? "#ffffff" : ARCANE[6], ARCANE[5], 1 - u);
    else px(ctx, p.x, p.y, u < 0.4 ? "#ffffff" : ARCANE[5], 1 - u);
    if (u < 0.35) glowPx(ctx, p.x, p.y, 3, ARCANE[5], 0.16 * (1 - u));
  }
  for (const s of sparksOf(center, seed)) {
    const age = t - GATHER;
    if (age > s.life) continue;
    const k = 1 - age / s.life;
    const d = s.sp * age;
    const pos = { x: center.x + Math.cos(s.angle) * d, y: center.y + Math.sin(s.angle) * d, z: Math.max(0.4, BURST_Z - 60 * age * age) };
    const p = projectWorld(project, pos);
    const prev = projectWorld(project, { x: center.x + Math.cos(s.angle) * s.sp * Math.max(0, age - 0.03), y: center.y + Math.sin(s.angle) * s.sp * Math.max(0, age - 0.03), z: pos.z + 2 });
    linePx(ctx, prev.x, prev.y, p.x, p.y, k > 0.5 ? "#ffffff" : ARCANE[5], k);
    px(ctx, p.x, p.y, "#ffffff", k);
  }
}

/** The nine flung runes + their pop flares + the cooling floor marks they leave. */
function drawRunes(ctx, project, t, center, seed) {
  for (const rune of runesOf(center, seed)) {
    const age = t - GATHER;
    if (age < 0) continue;
    if (t < rune.pop) {
      const pos = rune.at(t);
      const p = projectWorld(project, pos);
      const bob = Math.sin(t * 9 + rune.i) * 0.6;
      const hot = age < 0.08 || rune.pop - t < 0.06;
      const glyph = SIGILS[rune.i % SIGILS.length];
      const body = hot ? "#ffffff" : ARCANE[6];
      const edge = hot ? ARCANE[5] : ARCANE[3];
      const X = Math.round(p.x);
      const Y = Math.round(p.y + bob);
      for (let row = 0; row < glyph.length; row += 1) {
        for (let col = 0; col < 5; col += 1) {
          if (glyph[row][col] !== "#") continue;
          px(ctx, X + col - 2 + 1, Y + row - 3 + 1, edge, 0.85);
        }
      }
      for (let row = 0; row < glyph.length; row += 1) {
        for (let col = 0; col < 5; col += 1) {
          if (glyph[row][col] !== "#") continue;
          px(ctx, X + col - 2, Y + row - 3, body, 1);
        }
      }
      glowPx(ctx, p.x, p.y + bob, 8, ARCANE[5], hot ? 0.55 : 0.28);
      if (rune.pop - t < 0.06) sparkle(ctx, p.x, p.y + bob, 3 + Math.round(4 * (1 - (rune.pop - t) / 0.06)), ARCANE[6], ARCANE[5], 0.5);
      continue;
    }
    // the pop: a flare and a small ring in the air, sparks flung out
    const k = (t - rune.pop) / 0.32;
    if (k < 0 || k >= 1) continue;
    const pos = rune.at(rune.pop);
    const p = projectWorld(project, pos);
    if (k < 0.35) {
      glowPx(ctx, p.x, p.y, Math.round(8 * (1 - k / 0.35)) + 2, ARCANE[6], (1 - k / 0.35) * 0.7);
    }
    const ringR = 2 + 11 * ease.outCubic(k);
    const n = Math.max(16, Math.ceil(ringR * 3));
    let prev = null;
    for (let j = 0; j <= n; j += 1) {
      const g = (j / n) * TAU;
      // a screen-facing ring around the pop point, anchored at its projected world position
      const q = projectWorld(project, { x: pos.x + Math.cos(g) * ringR, y: pos.y, z: Math.max(0.5, pos.z + Math.sin(g) * ringR) });
      if (prev) linePx(ctx, prev.x, prev.y, q.x, q.y, k < 0.3 ? "#ffffff" : ARCANE[6], 1.15 - k);
      prev = q;
    }
    for (const s of popSparksOf(rune, seed)) {
      const sAge = (t - rune.pop) * 3.2;
      if (sAge < 0 || sAge > s.life) continue;
      const sk = 1 - sAge / s.life;
      const d = s.sp * sAge;
      const q = projectWorld(project, {
        x: pos.x + Math.cos(s.angle) * d,
        y: pos.y + Math.sin(s.angle) * d,
        z: Math.max(0.5, pos.z + s.vz * sAge - 0.5 * 220 * sAge * sAge),
      });
      px(ctx, q.x, q.y, sk > 0.5 ? "#ffffff" : ARCANE[5], sk);
    }
    // the cooling mark on the floor beneath the pop
    const ground = rune.ground();
    const gp = projectWorld(project, { x: ground.x, y: ground.y, z: 0.4 });
    glowPx(ctx, gp.x, gp.y, 6, ARCANE[4], 0.3 * (1 - k));
    px(ctx, gp.x, gp.y, k < 0.3 ? "#ffffff" : ARCANE[5], (1 - k) * 0.9);
  }
}

/** Floor marks that keep cooling after each pop (a ground item, sorted with the scene). */
function drawPopMarks(ctx, project, t, center, seed) {
  for (const rune of runesOf(center, seed)) {
    const age = t - rune.pop;
    if (age < 0 || age > 0.4) continue;
    const k = 1 - age / 0.4;
    const ground = rune.ground();
    const gp = projectWorld(project, { x: ground.x, y: ground.y, z: 0.3 });
    const r = 3 + 4 * age;
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy += 1) {
      const w = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy)));
      rect(ctx, gp.x - w, gp.y + dy, w * 2 + 1, 1, ARCANE[3], 0.35 * k);
    }
    px(ctx, gp.x, gp.y, k > 0.5 ? ARCANE[6] : ARCANE[4], k * 0.9);
  }
}

/** The cooling tail: embers on the dish flickering out until just before the duration. */
function drawTail(ctx, project, t, center, seed) {
  for (const e of tailOf(center, seed)) {
    const age = t - e.born;
    if (age < 0 || age > e.life) continue;
    const u = age / e.life;
    const p = projectWorld(project, { x: center.x + Math.cos(e.angle) * e.dist, y: center.y + Math.sin(e.angle) * e.dist, z: 0.4 });
    px(ctx, p.x, p.y, e.hot > 0.6 ? ARCANE[5] : ARCANE[4], (1 - u) * 0.9);
  }
}

function rect(ctx, x, y, w, h, color, alpha) {
  if (!(w > 0) || !(h > 0) || alpha <= 0) return;
  style(ctx, color, alpha);
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const center = centerOf(options.resolveAnchor);
  const groundPoint = { x: center.x, y: center.y };
  const items = [];

  items.push(groundItem("mana-burst-sigil", groundPoint, (ctx, project) => drawSigil(ctx, project, time, center, seed)));
  if (time >= GATHER && time < FLASH_END) {
    items.push(groundItem("mana-burst-rings", groundPoint, (ctx, project) => drawRings(ctx, project, time, center)));
  }
  if (time >= GATHER && time < 1.5) {
    items.push(groundItem("mana-burst-marks", groundPoint, (ctx, project) => drawPopMarks(ctx, project, time, center, seed)));
  }
  items.push(groundItem("mana-burst-tail", groundPoint, (ctx, project) => drawTail(ctx, project, time, center, seed)));

  items.push(
    worldItem("mana-burst-gather", { x: center.x, y: center.y }, (ctx, project) => drawGather(ctx, project, time, center, seed)),
  );
  if (time >= GATHER && time < FLASH_END) {
    items.push(worldItem("mana-burst-spray", groundPoint, (ctx, project) => drawSpray(ctx, project, time, center, seed)));
  }
  items.push(worldItem("mana-burst-runes", groundPoint, (ctx, project) => drawRunes(ctx, project, time, center, seed)));
  return items;
}

/** Side-view original player (vendored pixelfx mana-burst, MIT) for the horizontal reference canvas. */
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
    gather: GATHER,
    duration: DURATION,
    sigilRadius: SIGIL,
    burstZ: BURST_Z,
    drag: DRAG,
    runeGravity: RUNE_GRAVITY,
    runeCount: NRUNE,
    flashEnd: FLASH_END,
  }),
  centerOf,
  burstPoint,
  sigilRadiusAt,
  sigilAlphaAt,
  ringRadiusAt,
  gatherBallRadius,
  runesOf,
  sprayOf,
  sparksOf,
  popSparksOf,
  tailOf,
});