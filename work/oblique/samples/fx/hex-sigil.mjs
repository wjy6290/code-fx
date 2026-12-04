// Sample — pixelfx shadow/hex-sigil, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/shadow/hex-sigil.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a burning pen traces a cursed sigil (outer circle, a
// seven-pointed star, inner circle and a small centre mark), seven glyphs pop in one after another, power streaks
// race into its heart while it holds, it flares white at 2.6 s and then crumbles into burning fragments that fall
// and cool.
//
// Oblique rebuild:
//   * the whole sigil is laid flat on the ground at the caster's `feet@0` anchor: every stroke is a world-space
//     polyline projected through the host, so the oblique camera squashes the circle into a true ground ellipse and
//     the seven-pointed star reads as a floor rune instead of a floating screen glyph;
//   * the pen is a closed-form arc-length traversal (`sigilStrokes` samples every stroke once with the moment the
//     pen passes each sample), so the visible arc at any t is a pure function of t and jumping is exact;
//   * the glyphs live at fixed ground positions with their own pop times; their pop rings are projected ground
//     rings, their light is a projected wash;
//   * the flare adds a short real-z light column and a violet ground ring racing outward; the crumble turns the
//     resting strokes into closed-form burning fragments with real z that land and cool on the floor;
//   * one-shot identity preserved: 4.2 s, empty at/after the duration, the last embers keep the tail readable.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  groundRuneCircle,
  hotFirst,
  linePx,
  noiseFor,
  novaOrigin,
  projectWorld,
  px,
  rand,
  randRange,
  ringPx,
  sanitizeSeed,
  smooth,
  sparkle,
  style,
  tabulate,
  worldGlowColumn,
  worldItem,
  worldPx,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/shadow/hex-sigil.js";

export const id = "hex-sigil";
export const name = "六芒咒印";
export const referenceEffectId = "pixelfx:shadow/hex-sigil";
export const duration = 4.2;
export const loop = false;
export const defaultSeed = 7;
export const description =
  "施法者脚点地面：燃笔依次描出外环/七芒星/内环/中心符 → 1.62s 起七枚符文逐个亮起 → 2.6s 整体闪白、短光柱升起 → 2.74s 咒印崩解成燃烧碎片与余烬落回地面，紫光与尘雾收尾。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "燃笔起笔" },
  { t: 0.55, label: "外环描成" },
  { t: 1.05, label: "七芒星描成" },
  { t: 1.35, label: "内环 / 中心符完成" },
  { t: 1.62, label: "符文逐个亮起" },
  { t: 2.6, label: "整体闪白 / 短光柱" },
  { t: 2.74, label: "咒印崩解" },
  { t: 3.6, label: "余烬冷却" },
]);

// ---- timeline (seconds; mirrors upstream hex-sigil.js) --------------------------------------------
const PEN_START = 0.12; // the pen starts writing
const GLYPH = 1.62; // the seven glyphs start popping
const FLARE = 2.6; // the sigil flares white
const BREAK = 2.74; // ...and crumbles
const DURATION = 4.2;
const RO = 30; // outer radius (world units; upstream RO = 28 design px)
const RI = 23; // inner circle / star radius
const RC = 6; // centre mark radius
const Z_SIGIL = 0.3; // the sigil lies a hair above the floor so it draws over the ground grid
const GRAVITY = 160; // world units / s^2 for the falling embers

const VOID = fitPalette(PAL.shadow, 8);
const HOT = hotFirst(VOID);
const N = noiseFor(DURATION);

/** The AoE origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

// ---- the traced strokes: sampled paths with the moment the pen passes each sample ------------------

/** Build the sigil's four strokes as flat world-space paths (offsets from the centre) with pen times. */
export function sigilStrokes(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const paths = [];
  const circle = (radius, a0 = -Math.PI / 2) => {
    const n = Math.max(28, Math.ceil(radius * TAU * 1.4));
    const pts = [];
    for (let i = 0; i <= n; i += 1) {
      const a = a0 + (i / n) * TAU;
      pts.push([Math.cos(a) * radius, Math.sin(a) * radius]);
    }
    return pts;
  };
  paths.push(circle(RO));
  // the seven-pointed star, drawn in one stroke, three points round each time
  const star = [];
  for (let i = 0; i <= 7; i += 1) {
    const a = -Math.PI / 2 + ((i * 3) % 7) * (TAU / 7);
    star.push([Math.cos(a) * RI, Math.sin(a) * RI]);
  }
  paths.push(star);
  paths.push(circle(RI));
  paths.push(circle(RC, Math.PI / 2));
  const rune = [];
  for (let i = 0; i <= 4; i += 1) {
    const a = (i / 4) * TAU + Math.PI / 4;
    rune.push([Math.cos(a) * RC * 0.45, Math.sin(a) * RC * 0.45]);
  }
  paths.push(rune);
  // sample every 0.9 world units and time the pen along it (outer circle fast, the star with more weight)
  const pts = [];
  const speeds = [450, 750, 590, 410, 320]; // world units per second (upstream pen speeds in design px/s)
  let t = PEN_START;
  paths.forEach((path, k) => {
    for (let i = 1; i < path.length; i += 1) {
      const [x0, y0] = path[i - 1];
      const [x1, y1] = path[i];
      const L = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(1, Math.ceil(L / 0.9));
      for (let d = 0; d < steps; d += 1) {
        pts.push({ x: x0 + ((x1 - x0) * d) / steps, y: y0 + ((y1 - y0) * d) / steps, t: t + (L * (d / steps)) / speeds[k] });
      }
      t += L / speeds[k];
    }
    t += 0.04;
  });
  void S;
  return { pts, end: t };
}

/** The pen position (world offset) at time t, clamped to the finished sigil. */
export function penAt(strokes, t) {
  if (t <= PEN_START) return { x: strokes.pts[0].x, y: strokes.pts[0].y, drawing: false };
  let lo = 0;
  let hi = strokes.pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (strokes.pts[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  const q = strokes.pts[lo];
  return { x: q.x, y: q.y, drawing: t < strokes.end && t > PEN_START };
}

/** Fraction of the sigil already drawn (0..1) — monotone, used by the rune circle's sweep. */
export function traceProgress(strokes, t) {
  if (t <= PEN_START) return 0;
  if (t >= strokes.end) return 1;
  let lo = 0;
  let hi = strokes.pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (strokes.pts[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo / (strokes.pts.length - 1);
}

// ---- the seven glyphs: each a small 3x3-node mark at a fixed ground position ------------------------

export function glyphsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 7 }, (_, i) => {
    const r = { a: rand(S, i, 31), b: rand(S, i, 32), c: rand(S, i, 33), d: rand(S, i, 34) };
    const segs = [[[1, 0], [1, 2]]];
    for (let k = 0; k < 2 + (r.a < 0.5 ? 1 : 0); k += 1) {
      const ax = Math.round(r.b * 2);
      const ay = Math.round(r.c * 2);
      const bx = Math.max(0, Math.min(2, ax + (Math.round(r.d * 2) - 1)));
      const by = Math.max(0, Math.min(2, ay + (Math.round(r.a * 2) - 1)));
      if (ax !== bx || ay !== by) segs.push([[ax, ay], [bx, by]]);
    }
    const ang = -Math.PI / 2 + (i * TAU) / 7 + Math.PI / 7;
    const rr = (RO + RI) / 2;
    return { i, x: Math.cos(ang) * rr, y: Math.sin(ang) * rr, segs, t: GLYPH + i * 0.07 };
  });
}

/** Embers shed by the pen while it writes (a short trail of cooling sparks). */
export function penSparksOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 30, 61, (r, i) => ({
    i,
    born: PEN_START + r.range(0, 1.9),
    life: r.range(0.18, 0.4),
    dx: r.range(-4, 4),
    dz: r.range(2, 14),
    vx: r.range(-16, 16),
    vy: r.range(-10, 10),
  }));
}

/** Power streaks racing into the sigil's heart while it is written and held. */
export function streaksOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 22, 71, (r, i) => ({
    i,
    a: r.range(0, TAU),
    d0: r.range(38, 60),
    born: 0.2 + r.range(0, FLARE - 0.3),
    life: r.range(0.3, 0.46),
    z0: r.range(2, 22),
  }));
}

/** Floating motes drifting up off the rune all through the effect. */
export function motesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 26, 81, (r, i) => ({
    i,
    a: r.range(0, TAU),
    d: r.range(3, RO),
    born: r.range(0.1, BREAK + 0.4),
    life: r.range(0.6, 1.1),
    rise: r.range(8, 26),
    col: VOID[r.range(0, 1) < 0.5 ? 6 : 4],
  }));
}

/** Burning fragments of the crumbled sigil: real-z bodies born on the resting strokes at BREAK. */
export function fragmentsOf(origin, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const strokes = sigilStrokes(seed);
  const list = [];
  for (let i = 0; i < strokes.pts.length; i += 9) {
    const q = strokes.pts[i];
    const key = i;
    const body = ballistic(BREAK + rand(S, key, 91) * 0.05, {
      x0: origin.x + q.x,
      y0: origin.y + q.y,
      z0: Z_SIGIL + randRange(S, key, 92, 0.5, 2.5),
      vx: randRange(S, key, 93, -10, 10),
      vy: randRange(S, key, 94, -8, 8),
      vz: randRange(S, key, 95, 8, 26),
      g: GRAVITY,
      bounce: 1,
      restitution: 0.3,
    });
    list.push({ key, body, life: randRange(S, key, 96, 0.7, 1.2), size: rand(S, key, 97) > 0.6 ? 2 : 1 });
  }
  return list;
}

// ---- drawing --------------------------------------------------------------------------------------

/** The flat sigil on the ground: cooled strokes, glyphs, the pen and its sparks. */
function drawSigil(ctx, project, t, origin, strokes, glyphs, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const white = t >= FLARE;
  const hold = t > strokes.end ? 0.5 + 0.5 * Math.sin((t - strokes.end) * 9) : 0;
  // the drawn strokes (they stop existing once the sigil crumbles)
  if (t < BREAK) {
    for (const q of strokes.pts) {
      if (q.t > t) break;
      const age = t - q.t;
      const col = white ? "#ffffff" : age < 0.05 ? "#ffffff" : age < 0.15 ? VOID[7] : age < 0.35 ? VOID[6] : hold > 0.75 ? VOID[6] : VOID[5];
      worldPx(ctx, project, { x: origin.x + q.x, y: origin.y + q.y, z: Z_SIGIL }, col, 1);
    }
    // the glow running through the finished sigil at the flare
    if (white) {
      for (let i = 0; i < strokes.pts.length; i += 5) {
        const q = strokes.pts[i];
        const p = projectWorld(project, { x: origin.x + q.x, y: origin.y + q.y, z: Z_SIGIL });
        glowPx(ctx, p.x, p.y, 4, VOID[5], 0.22);
      }
    }
    // the glyphs: each pops in white and settles, with a projected ground pop ring
    for (const g of glyphs) {
      if (t < g.t) continue;
      const age = t - g.t;
      const col = white || age < 0.06 ? "#ffffff" : age < 0.2 ? VOID[7] : hold > 0.75 ? VOID[7] : VOID[6];
      for (const [a, b] of g.segs) {
        const x0 = g.x - 2 + a[0] * 2;
        const y0 = g.y - 2 + a[1] * 2;
        const x1 = g.x - 2 + b[0] * 2;
        const y1 = g.y - 2 + b[1] * 2;
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.75));
        for (let k = 0; k <= n; k += 1) {
          const u = k / n;
          worldPx(ctx, project, { x: origin.x + x0 + (x1 - x0) * u, y: origin.y + y0 + (y1 - y0) * u, z: Z_SIGIL }, col, 1);
        }
      }
      if (age < 0.18) {
        const p = projectWorld(project, { x: origin.x + g.x, y: origin.y + g.y, z: Z_SIGIL });
        ringPx(ctx, p.x, p.y, 2 + 5 * (age / 0.18), age < 0.09 ? VOID[7] : VOID[5], 0.9);
      }
      const gp = projectWorld(project, { x: origin.x + g.x, y: origin.y + g.y, z: Z_SIGIL });
      glowPx(ctx, gp.x, gp.y, 6, VOID[5], 0.24);
    }
    // the pen: a white-hot point with a little cross of light
    const pen = penAt(strokes, t);
    if (pen.drawing) {
      const p = projectWorld(project, { x: origin.x + pen.x, y: origin.y + pen.y, z: Z_SIGIL + 1.5 });
      sparkle(ctx, p.x, p.y, 2 + Math.round(1 + Math.sin(t * 60)), VOID[7], VOID[6], 0.8);
      glowPx(ctx, p.x, p.y, 12, VOID[6], 0.45);
      px(ctx, p.x, p.y, "#ffffff", 1);
      // pen sparks drip behind the pen
      for (const spark of penSparksOf(seed)) {
        const age = t - spark.born;
        if (age < 0 || age > spark.life) continue;
        const u = age / spark.life;
        const q = projectWorld(project, {
          x: origin.x + pen.x + spark.vx * age,
          y: origin.y + pen.y + spark.vy * age,
          z: Z_SIGIL + 3 + spark.dz * u - 30 * age * age,
        });
        px(ctx, q.x, q.y, u < 0.5 ? VOID[7] : VOID[5], 1 - u);
      }
    }
  }
  // power streaks racing in (they converge on the heart at z ≈ 4)
  for (const streak of streaksOf(seed)) {
    const age = t - streak.born;
    if (age < 0 || age > streak.life) continue;
    if (t > FLARE - 0.05) continue;
    const u = clamp(age / streak.life);
    const d = streak.d0 * (1 - ease.inCubic(u));
    const wp = { x: origin.x + Math.cos(streak.a) * d, y: origin.y + Math.sin(streak.a) * d * 0.8, z: streak.z0 * (1 - u) + 3 * u };
    const p = projectWorld(project, wp);
    const q = projectWorld(project, { x: origin.x + Math.cos(streak.a) * (d + 6), y: origin.y + Math.sin(streak.a) * (d + 6) * 0.8, z: streak.z0 * (1 - u) + 3 * u });
    linePx(ctx, q.x, q.y, p.x, p.y, u < 0.5 ? VOID[7] : VOID[6], 1 - u);
  }
  // floating motes: they rise off the rune all through the effect
  for (const mote of motesOf(seed)) {
    const age = t - mote.born;
    if (age < 0 || age > mote.life) continue;
    const u = age / mote.life;
    const a = mote.a + u * 1.2;
    const d = mote.d * (1 - u * 0.15);
    const wp = { x: origin.x + Math.cos(a) * d, y: origin.y + Math.sin(a) * d * 0.8, z: 1 + mote.rise * u };
    const p = projectWorld(project, wp);
    px(ctx, p.x, p.y, mote.col, Math.sin(Math.PI * u) * 0.9);
    if (u < 0.5) glowPx(ctx, p.x, p.y, 3, VOID[4], 0.14 * (1 - u));
  }
  void S;
}

/** The ground layer: the rune circle's wash, the violet light pool and the flare ring. */
function drawGround(ctx, project, t, origin, strokes) {
  const progress = traceProgress(strokes, t);
  // the first frame: the pen's light is already gathering at the centre of the future sigil
  if (progress < 0.12) {
    const p = projectWorld(project, origin);
    glowPx(ctx, p.x, p.y, 5 + 8 * clamp(t / 0.3), VOID[3], 0.2 + 0.2 * clamp(t / 0.3));
    groundDisc(ctx, project, origin, 2 + 3 * clamp(t / 0.3), { step: 2, alphaAt: (u) => 0.35 * (1 - u), colorAt: () => VOID[1] });
  }
  const runeK = clamp(progress * 1.2) * (t < BREAK ? 1 : clamp(1 - (t - BREAK) / 0.3));
  if (runeK > 0.02) {
    groundRuneCircle(ctx, project, origin, RO, VOID, {
      phase: (t / DURATION) % 1,
      alpha: 0.55 * runeK,
      ticks: 14,
      spin: 0.25,
      inner: RI / RO,
    });
  }
  const pulse = 0.8 + 0.2 * Math.sin((TAU * t) / 1.1);
  const lightK = smooth(0.1, 0.6, t) * (t < BREAK ? 1 : 1 - smooth(BREAK, BREAK + 0.6, t)) * pulse;
  if (lightK > 0.02) {
    groundDisc(ctx, project, origin, RO * 0.9, {
      step: 4,
      alphaAt: (u) => 0.13 * lightK * (1 - u),
      colorAt: () => VOID[3],
    });
    const p = projectWorld(project, origin);
    glowPx(ctx, p.x, p.y, 24, VOID[4], 0.18 * lightK);
  }
  // the flare ring: a projected ground ring racing outward from the sigil
  const fu = (t - FLARE) / 0.35;
  if (fu > 0 && fu < 1) {
    const rr = RO + 4 + 16 * ease.outCubic(fu);
    const k = fu < 0.4 ? 1 : fu < 0.7 ? 0.7 : 0.4;
    groundRing(ctx, project, origin, { radius: rr, color: fu < 0.4 ? "#ffffff" : fu < 0.7 ? VOID[7] : VOID[5], alpha: 0.85 * (1 - fu), segments: 48 });
    groundRing(ctx, project, origin, { radius: Math.max(1, rr - 2), color: VOID[5], alpha: 0.5 * (1 - fu), segments: 44 });
  }
  // the sigil's scorch after the break (so the tail is grounded)
  if (t >= BREAK) {
    const fade = 0.14 + 0.86 * (1 - smooth(DURATION - 0.9, DURATION - 0.1, t));
    groundDisc(ctx, project, origin, RO, {
      step: 4,
      alphaAt: (u) => 0.18 * fade * (1 - u),
      colorAt: () => VOID[1],
    });
    groundRing(ctx, project, origin, { radius: RO * 0.7, color: VOID[2], alpha: 0.3 * fade, segments: 40 });
  }
}

/** The flare: a white bloom on the ground plus a short real-z light column. */
function drawFlare(ctx, project, t, origin) {
  const age = t - FLARE;
  if (age < 0 || age > 0.5) return;
  const k = 1 - age / 0.5;
  const p = projectWorld(project, { x: origin.x, y: origin.y, z: 2 });
  glowPx(ctx, p.x, p.y, 26 + 20 * k, VOID[4], 0.6 * k);
  sparkle(ctx, p.x, p.y, Math.round(4 + 6 * k), "#ffffff", VOID[6], 0.9 * k);
  px(ctx, p.x, p.y, "#ffffff", k);
  worldGlowColumn(ctx, project, origin, {
    z0: 1,
    z1: 12 + 20 * ease.outCubic(clamp(age / 0.3)),
    radius: 2.6,
    color: VOID[6],
    alpha: 0.5 * k,
    rows: 8,
  });
  worldGlowColumn(ctx, project, origin, {
    z0: 1,
    z1: 8 + 12 * ease.outCubic(clamp(age / 0.25)),
    radius: 1.2,
    color: "#ffffff",
    alpha: 0.55 * k,
    rows: 6,
  });
}

/** The crumble: burning fragments with real z, landing spots, dust and the last embers. */
function drawFragments(ctx, project, t, origin, fragments, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const tail = 0.16 + 0.84 * clamp((DURATION - t) / 0.5);
  if (t >= BREAK) {
    for (const frag of fragments) {
      const age = t - frag.body.born;
      if (age < 0 || age > frag.life) continue;
      const z = frag.body.zAt(t);
      const pos = frag.body.groundAt(t);
      const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.2, z) });
      const alpha = clamp((frag.life - age) / 0.18) * tail;
      if (z > 0.4) {
        const ang = frag.key * 1.7 + age * 9;
        const cx = Math.cos(ang);
        const sy = Math.sin(ang);
        style(ctx, VOID[2], alpha);
        ctx.fillRect(Math.round(p.x - cx * 2), Math.round(p.y + sy * 2), 1, 1);
        style(ctx, VOID[5], alpha);
        ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
        style(ctx, VOID[7], alpha);
        ctx.fillRect(Math.round(p.x + cx * 2), Math.round(p.y - sy * 2), 1, 1);
        if (frag.size > 1) glowPx(ctx, p.x, p.y, 3, VOID[4], 0.14 * alpha);
      } else {
        style(ctx, VOID[1], alpha);
        ctx.fillRect(Math.round(p.x) - frag.size, Math.round(p.y), frag.size * 2 + 1, 1);
        style(ctx, VOID[3], alpha * 0.9);
        ctx.fillRect(Math.round(p.x), Math.round(p.y) - 1, 1, 1);
        if (Math.sin(t * 9 + frag.key) > 0.5) px(ctx, p.x, p.y - 1, VOID[6], 0.7 * tail);
      }
    }
    // embers rising off the crumbled strokes
    for (let i = 0; i < 16; i += 1) {
      const born = BREAK + rand(S, i, 101) * 0.6;
      const life = randRange(S, i, 102, 0.6, 1.1);
      const age = t - born;
      if (age < 0 || age > life) continue;
      const u = age / life;
      const a = rand(S, i, 103) * TAU;
      const d = randRange(S, i, 104, 0, RO * 0.85);
      const p = projectWorld(project, { x: origin.x + Math.cos(a) * d, y: origin.y + Math.sin(a) * d * 0.8, z: 1 + u * randRange(S, i, 105, 6, 22) });
      px(ctx, p.x, p.y, u < 0.4 ? VOID[7] : VOID[5], (1 - u) * 0.9);
      if (u < 0.4) glowPx(ctx, p.x, p.y, 3, VOID[4], 0.16 * (1 - u));
    }
    // a last violet haze over the scorch
    const haze = smooth(BREAK + 0.2, BREAK + 0.8, t) * tail;
    if (haze > 0.02) {
      const p = projectWorld(project, origin);
      glowPx(ctx, p.x, p.y - 1, 18, VOID[2], 0.16 * haze);
    }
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
  const origin = originOf(options.resolveAnchor);
  const groundPoint = { x: origin.x, y: origin.y };
  const strokes = sigilStrokes(seed);
  const glyphs = glyphsOf(seed);
  const items = [];

  // ---- ground layer: the rune circle, light, flare ring, scorch --------------------------------------
  items.push(groundItem("hex-sigil-ground", groundPoint, (ctx, project) => drawGround(ctx, project, time, origin, strokes)));

  // ---- world layer: the flat sigil itself (z ≈ 0.3), the flare column, the crumble ------------------
  if (time < BREAK + 0.02) {
    items.push(worldItem("hex-sigil-sigil", groundPoint, (ctx, project) => drawSigil(ctx, project, time, origin, strokes, glyphs, seed)));
  }
  if (time >= FLARE && time < FLARE + 0.5) {
    items.push(worldItem("hex-sigil-flare", groundPoint, (ctx, project) => drawFlare(ctx, project, time, origin)));
  }
  if (time >= BREAK) {
    items.push(worldItem("hex-sigil-fragments", groundPoint, (ctx, project) => drawFragments(ctx, project, time, origin, fragmentsOf(origin, seed), seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx hex-sigil, MIT) for the horizontal reference canvas. */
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
    penStart: PEN_START,
    glyph: GLYPH,
    flare: FLARE,
    break: BREAK,
    duration: DURATION,
    outer: RO,
    inner: RI,
    centre: RC,
    gravity: GRAVITY,
  }),
  originOf,
  sigilStrokes,
  penAt,
  traceProgress,
  glyphsOf,
  penSparksOf,
  streaksOf,
  motesOf,
  fragmentsOf,
  palettes: Object.freeze({ void: VOID, hot: HOT }),
  /** The seven glyph ground positions relative to the anchor. */
  glyphPoints(seed = defaultSeed) {
    return glyphsOf(seed).map((g) => ({ i: g.i, x: g.x, y: g.y, t: g.t }));
  },
});