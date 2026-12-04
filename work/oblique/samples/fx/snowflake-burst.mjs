// Sample — pixelfx ice/snowflake-burst, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ice/snowflake-burst.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the pop recipe follows Sprite Fusion's open-source sparkle, MIT,
// Hugo Duprez). Beats kept: frost gathers and flashes white in a ring (0.16 s), then nine crisp six-armed
// snowflakes spin out, slow, twinkle and drift down to settle on the floor and melt, with motes, ice bits, delayed
// sparkles and a cold light left where it burst. The upstream 3.2 s one-shot timeline is unchanged.
//
// Oblique rebuild:
//   * the burst centre is the target's `hit@POP` world anchor (a fixed-time anchor query) and the thin floor frost
//     is committed to the target's `feet@POP` ground point, so jumping to any t rebuilds the same pop;
//   * every flake has a real height z and a closed-form fall: it is at z = 0 exactly from its landing time on, then
//     lies on the floor as a sparkling smear and melts (asserted by the suite);
//   * the six-armed flakes are screen-facing glyphs anchored at projected world points (a snowflake has no ground
//     orientation); the frost ring, the thin frost and the melt stain are world-plane geometry projected by the
//     host — never a squashed screen ellipse;
//   * one-shot identity preserved: empty at/after 3.2 s, the melting frost stain is the last content.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  linePx,
  onceClock,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  sparkle,
  tabulate,
  targetGround,
  targetHit,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ice/snowflake-burst.js";

export const id = "snowflake-burst";
export const name = "雪花爆散";
export const referenceEffectId = "pixelfx:ice/snowflake-burst";
export const duration = 3.2;
export const loop = false;
export const defaultSeed = 8;
export const description =
  "目标命中点先聚霜、0.16s 白闪+霜环爆开 → 九片六角雪花带真实 z 向四周旋出、闪亮、飘落 → 雪花落地摊成闪光薄痕并融化 → 霜尘/冰屑/延时星点与地面薄霜收尾。";

export const keyframes = Object.freeze([
  { t: 0.06, label: "寒霜向命中点汇聚" },
  { t: 0.16, label: "白闪爆开 / 霜环扩散" },
  { t: 0.42, label: "雪花向四周旋出" },
  { t: 0.9, label: "雪花闪亮 / 开始飘落" },
  { t: 1.7, label: "雪花落地摊开" },
  { t: 2.5, label: "薄霜与闪光融化" },
  { t: 3.1, label: "霜痕收尾" },
]);

// ---- timeline / geometry (mirrors upstream snowflake-burst.js) ----------------------------------
const POP = 0.16; // the cold pop
const DURATION = 3.2;
const Z = 1 / 0.85; // upstream design px of height -> world z
const COUNT = 9; // upstream options.count = 9
const GRAV = 60; // world units / s^2: a slow, snowy fall
const FROST_R = 22; // the thin floor frost radius
const SIZES = [2, 0, 1, 0, 2, 0, 1, 0, 1]; // upstream: two big, a few middling, the rest small

const ICE = fitPalette(PAL.ice, 8);

/** The burst centre: the target's `hit` anchor at the pop time. */
export function burstOf(resolveAnchor) {
  return targetHit(resolveAnchor, POP, { x: 82, y: -30, z: 13 });
}
/** The floor frost point: the target's feet at the pop time. */
export function siteOf(resolveAnchor) {
  return targetGround(resolveAnchor, POP, { x: 82, y: -30, z: 0 });
}

// ---- the nine snowflakes ------------------------------------------------------------------------

/** A seeded six-armed flake design (the upstream `flakeDesign`). */
export function designOf(seed, i) {
  const S = sanitizeSeed(seed, defaultSeed);
  const n = 1 + Math.floor(rand(S, i, 501) * 3);
  const branches = [];
  for (let k = 0; k < n; k += 1) {
    branches.push([0.38 + (0.4 * (k + randRange(S, i * 5 + k, 502, 0.2, 0.8))) / n, randRange(S, i * 5 + k, 503, 0.24, 0.36) * (1 - k * 0.15)]);
  }
  return { branches, plate: rand(S, i, 504) < 0.45, fork: rand(S, i, 505) < 0.45 };
}

/**
 * The nine flakes: a closed-form outward spin with a real z fall to the floor. Each flake knows its birth, its
 * radial drift, its fall time (`landT`) and its rest ground point; from `landT` on its height is exactly 0.
 */
export function flakesOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const burst = burstOf(resolveAnchor);
  const list = [];
  for (let i = 0; i < COUNT; i += 1) {
    const cls = SIZES[i % SIZES.length];
    const r = cls === 2 ? randRange(S, i, 511, 9.5, 11.5) : cls === 1 ? randRange(S, i, 511, 6, 7.5) : randRange(S, i, 511, 3, 4.5);
    const a = (i / COUNT) * TAU + randRange(S, i, 512, -0.3, 0.3) + 0.4;
    const sp = randRange(S, i, 513, 80, 120) * (1.4 - r / 14);
    const vz = randRange(S, i, 514, 8, 34);
    const z0 = burst.z + randRange(S, i, 515, -3, 3);
    const landT = POP + (vz + Math.sqrt(vz * vz + 2 * GRAV * Math.max(0, z0))) / GRAV;
    const life = Math.min(landT + 0.6, POP + randRange(S, i, 516, 2.1, 2.8));
    const rest = {
      x: burst.x + Math.cos(a) * sp * ((1 - Math.exp(-2.8 * (landT - POP))) / 2.8),
      y: burst.y + Math.sin(a) * sp * 0.85 * ((1 - Math.exp(-2.8 * (landT - POP))) / 2.8),
    };
    list.push({
      i,
      r,
      a,
      sp,
      vz,
      z0,
      born: POP,
      landT,
      life,
      rest,
      design: designOf(S, i),
      rot: rand(S, i, 521) * TAU,
      w0: (rand(S, i, 522) < 0.5 ? -1 : 1) * randRange(S, i, 522, 7, 12),
      w1: (rand(S, i, 523) < 0.5 ? -1 : 1) * randRange(S, i, 523, 0.4, 1),
      tw: randRange(S, i, 524, 0.5, 0.85),
      tw0: randRange(S, i, 525, 0.15, 0.6),
      ph: rand(S, i, 526) * TAU,
      /** Height at t: the analytic fall, clamped to 0 from the landing time on. */
      zAt(t) {
        const age = t - POP;
        if (age <= 0) return z0;
        const z = z0 + vz * age - 0.5 * GRAV * age * age;
        return age >= landT - POP ? 0 : Math.max(0, z);
      },
      /** Ground point at t: drifts out with drag, then freezes at the landing point. */
      groundAt(t) {
        const age = Math.max(0, Math.min(t - POP, landT - POP));
        const drift = (1 - Math.exp(-2.8 * age)) / 2.8;
        return { x: burst.x + Math.cos(a) * sp * drift, y: burst.y + Math.sin(a) * sp * 0.85 * drift };
      },
    });
  }
  return list;
}

/** The frost motes thrown out by the pop (22 fast, 18 small snow bits): closed-form bodies with a real z. */
export function motesOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const burst = burstOf(resolveAnchor);
  const list = [];
  for (let i = 0; i < 22; i += 1) {
    const a = rand(S, i, 531) * TAU;
    const sp = randRange(S, i, 532, 80, 150);
    const life = randRange(S, i, 533, 0.25, 0.5);
    const body = ballistic(POP, { x0: burst.x, y0: burst.y, z0: burst.z, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.9, vz: randRange(S, i, 534, 30, 100) * Z, g: 300, });
    list.push({ kind: "mote", i, body, life, landT: body.landT, zAt: (t) => body.zAt(t) });
  }
  for (let i = 0; i < 18; i += 1) {
    const a = randRange(S, 40 + i, 541, -Math.PI, 0.2);
    const sp = randRange(S, 40 + i, 542, 30, 110);
    const life = randRange(S, 40 + i, 543, 0.5, 1.5);
    const body = ballistic(POP, { x0: burst.x, y0: burst.y, z0: burst.z, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.85, vz: randRange(S, 40 + i, 544, 20, 90) * Z, g: 300, });
    list.push({ kind: "bit", i, body, life, landT: body.landT, zAt: (t) => body.zAt(t) });
  }
  return list;
}

/** The delayed sparkles twinkling round the pop. */
export function starsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 12, 560, (r, i) => {
    const a = r.range(0, TAU);
    const d = r.range(10, 44);
    return {
      i,
      born: POP + r.range(0.08, 1.6),
      life: r.range(0.3, 0.6),
      x: Math.cos(a) * d,
      y: Math.sin(a) * d * 0.85,
      z: r.range(-24, 4),
      drift: r.range(2, 6),
    };
  });
}

/** The gathering frost streaks spiralling in to the burst centre (0..POP). */
export function gatherOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 16, 580, (r, i) => ({ i, a: r.range(0, TAU), D: r.range(22, 44), T: r.range(0.12, 0.16), born: r.range(0, POP - 0.06) }));
}

/** The frost ring's radius at time t (upstream: 5 + 34 * outCubic(q / 0.4)). */
export function frostRingRadius(t) {
  const q = t - POP;
  if (q < 0 || q >= 0.4) return 0;
  return 5 + 34 * ease.outCubic(q / 0.4);
}

// ---- drawing ------------------------------------------------------------------------------------

/** A six-armed snowflake glyph drawn around a projected world point (screen-facing, quantised rotation). */
function drawSnowflakeGlyph(ctx, cx, cy, r, rot, design, hot) {
  if (r < 1.2) {
    px(ctx, cx, cy, "#ffffff", 1);
    return;
  }
  const step = Math.PI / 18;
  const turn = Math.round(rot / step) * step; // turn in 10-degree ticks, like sprite frames
  if (r < 2.6) {
    const pose = Math.floor((((turn % (Math.PI / 3)) + Math.PI / 3) / (Math.PI / 6)) % 2);
    const pts = pose ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [[1, 1], [-1, -1], [1, -1], [-1, 1]];
    for (const [dx, dy] of pts) px(ctx, cx + dx, cy + dy, hot > 0.5 ? "#ffffff" : ICE[5], 1);
    px(ctx, cx, cy, "#ffffff", 1);
    glowPx(ctx, cx, cy, 4, ICE[5], 0.2);
    return;
  }
  const arm = hot > 0.5 ? "#ffffff" : ICE[6];
  const br = hot > 0.5 ? ICE[6] : ICE[5];
  const big = r >= 7;
  const branches = r < 4 ? [] : big ? design.branches.slice(0, 2) : [[0.58, 0.36]];
  for (let k = 0; k < 6; k += 1) {
    const g = turn + (k * TAU) / 6;
    const ca = Math.cos(g);
    const sa = Math.sin(g);
    linePx(ctx, cx, cy, cx + ca * r, cy + sa * r, arm, 1);
    for (const [u, l] of branches) {
      const bx = cx + ca * r * u;
      const by = cy + sa * r * u;
      const bl = Math.max(1, r * l);
      for (const s of [-1, 1]) linePx(ctx, bx, by, bx + Math.cos(g + (s * Math.PI) / 3) * bl, by + Math.sin(g + (s * Math.PI) / 3) * bl, br, 1);
    }
    if (design.fork && big && !design.plate) {
      for (const s of [-1, 1]) px(ctx, cx + ca * r + Math.cos(g + s * 0.9) * 1.2, cy + sa * r + Math.sin(g + s * 0.9) * 1.2, br, 1);
    }
    px(ctx, cx + ca * r, cy + sa * r, "#ffffff", 1);
  }
  if (design.plate && big) {
    const q = r * 0.34;
    for (let k = 0; k < 6; k += 1) {
      const g0 = turn + Math.PI / 6 + (k * TAU) / 6;
      const g1 = g0 + TAU / 6;
      linePx(ctx, cx + Math.cos(g0) * q, cy + Math.sin(g0) * q, cx + Math.cos(g1) * q, cy + Math.sin(g1) * q, ICE[5], 1);
    }
  }
  px(ctx, cx, cy, "#ffffff", 1);
  glowPx(ctx, cx, cy, 3 + r * 1.2, ICE[4], 0.14 + 0.35 * hot);
  if (hot > 0.3) glowPx(ctx, cx, cy, 2 + r * 0.5, "#ffffff", 0.3 * hot);
}

/** The gathering: a tiny flake spins up at the heart while frost streaks spiral in. */
function drawGather(ctx, project, burst, t, seed) {
  const k = clamp(t / POP);
  const c = projectWorld(project, burst);
  drawSnowflakeGlyph(ctx, c.x, c.y, 1 + 3.2 * k * k, t * 20, { branches: [[0.55, 0.3]], plate: false, fork: false }, k);
  glowPx(ctx, c.x, c.y, 8 + 14 * k, ICE[5], 0.3 + 0.4 * k);
  for (const st of gatherOf(seed)) {
    const age = t - st.born;
    if (age < 0 || age > st.T) continue;
    const u = age / st.T; // 0 far -> 1 at the heart
    const d = st.D * (1 - ease.inCubic(u));
    const wx = burst.x + Math.cos(st.a) * d;
    const wy = burst.y + Math.sin(st.a) * d;
    const wz = burst.z + Math.sin(st.a * 2.3) * d * 0.7;
    const p = projectWorld(project, { x: wx, y: wy, z: wz });
    const prev = projectWorld(project, { x: wx + Math.cos(st.a) * 3, y: wy + Math.sin(st.a) * 2, z: wz });
    px(ctx, prev.x, prev.y, ICE[4], 0.5);
    px(ctx, p.x, p.y, u > 0.6 ? "#ffffff" : ICE[6], 0.9);
  }
}

/** The pop: a white flash on the hit point, a flare and a frost ring running out over the floor. */
function drawPop(ctx, project, burst, site, t) {
  const q = t - POP;
  if (q < 0 || q >= 0.4) return;
  if (q < 0.07) {
    const c = projectWorld(project, burst);
    disc(ctx, c.x, c.y, 6 * (1 - q / 0.07) + 1, "#ffffff", 1);
  }
  // the pop's flare: a four-armed white sparkle + a soft cold bloom (upstream `flare` + glow), not a solid disc
  const c0 = projectWorld(project, burst);
  const flareK = Math.max(0, 1 - q / 0.26);
  const reach = 6 + 20 * Math.pow(flareK, 1.5);
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [0.7, 0.7],
    [-0.7, 0.7],
    [0.7, -0.7],
    [-0.7, -0.7],
  ]) {
    for (let d = 2; d <= reach; d += 1) {
      const X = Math.round(c0.x + dx * d);
      const Y = Math.round(c0.y + dy * d);
      const k = 1 - d / (reach + 1);
      px(ctx, X, Y, d < reach * 0.35 ? "#ffffff" : k > 0.55 ? ICE[7] : ICE[6], flareK * (0.4 + 0.6 * k));
    }
  }
  disc(ctx, c0.x, c0.y, 3 + 4 * flareK, ICE[7], flareK);
  glowPx(ctx, c0.x, c0.y, 10 + 18 * flareK, ICE[5], 0.5 * flareK);
  const e = ease.outCubic(q / 0.4);
  const r = 5 + 34 * e;
  // the frost ring: projected world circles over the floor + a bright ring round the burst point
  for (let i = 0; i < 2; i += 1) {
    const rr = r - i * 1.6;
    if (rr < 2) break;
    const m = Math.max(20, Math.ceil(rr * 1.6));
    for (let a = 0; a < m; a += 1) {
      const ang = (a / m) * TAU;
      const p = projectWorld(project, { x: site.x + Math.cos(ang) * rr, y: site.y + Math.sin(ang) * rr, z: 0.3 });
      const col = q < 0.08 ? "#ffffff" : q < 0.2 ? ICE[6] : ICE[5];
      px(ctx, p.x, p.y, col, (1.15 - e) * (i === 0 ? 1 : 0.7));
    }
  }
  const c = projectWorld(project, burst);
  for (let i = 0; i < 10; i += 1) {
    const ang = (i / 10) * TAU;
    const p = projectWorld(project, { x: burst.x + Math.cos(ang) * (r * 0.35), y: burst.y + Math.sin(ang) * (r * 0.35), z: burst.z + Math.sin(ang) * 3 });
    px(ctx, p.x, p.y, ICE[6], 1.15 - e);
  }
  glowPx(ctx, c.x, c.y, 12 + 20 * (1 - e), ICE[4], 0.5 * (1 - e));
}

/** The nine flakes: spinning out, twinkling, drifting down, settling as a sparkling smear and melting. */
function drawFlakes(ctx, project, flakes, t) {
  for (const f of flakes) {
    if (t < f.born || t >= f.life) continue;
    const age = t - f.born;
    const z = f.zAt(t);
    const pos = f.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    const rot = f.rot + (f.w1 + (f.w0 - f.w1) * Math.exp(-age * 2.5)) * age;
    const tw = age > f.tw0 ? Math.pow(Math.max(0, Math.sin(((age - f.tw0) / f.tw) * TAU)), 8) : 0;
    if (t >= f.landT) {
      // lying on the floor: a flattened sparkling smear that shrinks away as it melts
      const r = f.r * Math.min(1, (f.life - t) / 0.6);
      const L = Math.max(1, Math.round(r * 1.2 * Math.min(1, (f.life - t) / 0.6)));
      for (let i = -L; i <= L; i += 1) px(ctx, p.x + i, p.y, Math.abs(i) === L ? ICE[5] : i === 0 ? "#ffffff" : ICE[6], 0.95);
      glowPx(ctx, p.x, p.y, 3 + L, ICE[4], 0.3);
      continue;
    }
    const hot = Math.max(tw, 1 - clamp(age / 0.12));
    drawSnowflakeGlyph(ctx, p.x, p.y, f.r * Math.min(1, ease.outBack(clamp(age / 0.18), 2)) * Math.min(1, (f.life - age) / 0.35), rot, f.design, hot);
    glowPx(ctx, p.x, p.y, 6 + f.r * 1.4, ICE[4], 0.12);
    if (tw > 0.5) sparkle(ctx, p.x, p.y, Math.round((3 + f.r * 0.7) * tw), "#ffffff", ICE[6], tw);
  }
}

/** The frost motes / ice bits / delayed sparkles of the pop. */
function drawMotes(ctx, project, motes, stars, burst, t) {
  for (const m of motes) {
    const born = m.body.born;
    const age = t - born;
    if (age < 0 || age > m.life) continue;
    const z = m.zAt(t);
    const pos = m.body.groundAt(t);
    if (z <= 0.2) continue;
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    if (m.kind === "mote") {
      px(ctx, p.x, p.y, ICE[6], 1 - age / m.life);
      px(ctx, p.x + 1, p.y, ICE[4], 0.7 * (1 - age / m.life));
    } else {
      px(ctx, p.x, p.y, age < 0.2 ? "#ffffff" : ICE[5], 1 - age / m.life);
    }
  }
  for (const s of stars) {
    const age = t - s.born;
    if (age < 0 || age > s.life) continue;
    const lifeK = Math.sin((Math.PI * age) / s.life);
    const p = projectWorld(project, { x: burst.x + s.x, y: burst.y + s.y, z: burst.z + s.z - age * s.drift });
    sparkle(ctx, p.x, p.y, 1, "#ffffff", ICE[6], lifeK);
    if (lifeK > 0.55) {
      px(ctx, p.x + 1, p.y, ICE[6], lifeK);
      px(ctx, p.x - 1, p.y, ICE[6], lifeK);
      px(ctx, p.x, p.y + 1, ICE[6], lifeK);
      px(ctx, p.x, p.y - 1, ICE[6], lifeK);
    }
    glowPx(ctx, p.x, p.y, 4, ICE[5], 0.3 * lifeK);
  }
}

/** The thin floor frost under the pop: grows out, fades, and leaves a melting stain to the end. */
function drawFrost(ctx, project, site, t, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const q = t - POP;
  if (q < 0) return;
  const out = 1 - smooth(POP + 1.6, POP + 2.3, t);
  const residue = 0.1 + 0.35 * (1 - smooth(2.5, 3.05, t));
  const alpha = Math.max(out * 0.7, residue);
  const grow = clamp(q / 0.4);
  groundDisc(ctx, project, site, FROST_R * (0.35 + 0.65 * ease.outCubic(grow)), {
    step: 2,
    alphaAt: (u, wx, wy) => alpha * (1 - u * 0.6) * (0.4 + 0.5 * rand(S, Math.round(wx), Math.round(wy), 601)),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 602) > 0.7 ? "#ffffff" : ICE[6]),
  });
  // the cold light left where it burst, fading
  const c = projectWorld(project, { x: site.x, y: site.y, z: 0.3 });
  glowPx(ctx, c.x, c.y, 20, ICE[4], 0.16 * (1 - smooth(POP, POP + 1.6, t)));
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const clock = onceClock(Number.isFinite(t) ? t : 0, DURATION);
  if (!clock) return [];
  const time = clock.time;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const burst = burstOf(resolveAnchor);
  const site = siteOf(resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const items = [];

  // ---- ground layer: the thin frost (and its melting stain) --------------------------------------
  items.push(groundItem("snowflake-burst-frost", groundPoint, (ctx, project) => drawFrost(ctx, project, site, time, seed)));

  // ---- world layer: gather, pop, flakes, motes ----------------------------------------------------
  if (time < POP + 0.02) {
    items.push(worldItem("snowflake-burst-gather", { x: burst.x, y: burst.y }, (ctx, project) => drawGather(ctx, project, burst, time, seed)));
  }
  if (time >= POP && time < POP + 0.4) {
    items.push(worldItem("snowflake-burst-pop", { x: burst.x, y: burst.y }, (ctx, project) => drawPop(ctx, project, burst, site, time)));
  }
  if (time >= POP) {
    const flakes = flakesOf(resolveAnchor, seed);
    items.push(worldItem("snowflake-burst-flakes", { x: burst.x, y: burst.y }, (ctx, project) => drawFlakes(ctx, project, flakes, time)));
  }
  if (time >= POP && time < POP + 1.9) {
    const motes = motesOf(resolveAnchor, seed);
    const stars = starsOf(seed);
    items.push(worldItem("snowflake-burst-motes", { x: burst.x, y: burst.y }, (ctx, project) => drawMotes(ctx, project, motes, stars, burst, time)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx ice/snowflake-burst, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg,
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ pop: POP, duration: DURATION, count: COUNT, gravity: GRAV, frostRadius: FROST_R, sizes: SIZES }),
  burstOf,
  siteOf,
  designOf,
  flakesOf,
  motesOf,
  starsOf,
  gatherOf,
  frostRingRadius,
});