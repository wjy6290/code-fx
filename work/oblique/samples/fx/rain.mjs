// Sample — pixelfx weather/rain, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/weather/rain.js` at 5294518c (byte-identical vendored copy under
// ../vendor/pixelfx/; MIT, upstream in turn adapts Sprite Fusion's open-source rain).
//
// Beats kept from the original:
//   * depth-graded rain sheets: far drops are short, dim and slow, the near ones are long, bright and fast and
//     catch the light;
//   * far drops thin out and fade into the dark before they reach the floor (upstream's two far layers end in
//     the air), while drops that do reach the wet floor splash: a white crown for a frame or two, a spreading
//     dash or puddle rings, and droplets thrown up that fall back;
//   * puddle strips hold the sky with a glint sliding along them; a low mist drifts over the wet ground;
//   * the 8 s loop: every motion is a whole number of cycles per loop, so the seam is exact.
//
// Oblique rebuild:
//   * the fixed camera looks down at the floor, so the rain must land on visible world points. Every splash is
//     drawn at `project({x, y, 0})` of its own landing spot (never at the mid-air streak position), and the
//     ground props (puddles / mist) live in world coordinates too;
//   * two clearly separated compositing layers (the case requirement):
//       - FAR rain: world-layer depth batches anchored in the back ground band (world y ≈ [-118, -64]), whose
//         projected sort Y is above (behind) every actor and the pillar, so the scene occludes it;
//       - NEAR rain: a `layer:"screen"` sheet drawn after all world entries, in front of the actors, with its
//         splashes still anchored to their foreground landing points;
//   * upstream's four depth layers are compressed into the two oblique layers above (far sheet = upstream layers
//     0-1, near sheet = upstream layers 2-3). Sizes/speeds/colours stay measurably graded between them;
//   * the 8 s duration is kept unchanged: depth is re-authored, not the timeline. Time is quantised to
//     upstream's own 1/30000 s grid before the loop phase is taken, so `frameAt(t)` and `frameAt(t + 8)` are
//     exactly equal for any float t (not just "visually close"), which the acceptance suite asserts.

import { TAU, clamp, fitPalette, lerp, rand, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, glowPx, linePx, px, sparkle, style } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/weather/rain.js";

export const id = "rain";
export const name = "斜雨";
export const referenceEffectId = "pixelfx:weather/rain";
export const duration = 8;
export const loop = true;
export const defaultSeed = 4;
export const description =
  "斜俯视雨幕：远景雨丝在角色/石柱之后，近景大雨在镜头之前；雨滴落到各自的世界落点才溅起水花，湿地水洼反光、低雾随风漂移，8 秒精确循环。";

export const keyframes = Object.freeze([
  { t: 0.6, label: "阵风掠过 / 远层雨幕最密" },
  { t: 1.7, label: "远景雨滴接连落地" },
  { t: 3.2, label: "雨势均匀（两层同屏）" },
  { t: 4.7, label: "阵风转弱，近景雨丝最亮" },
  { t: 6.1, label: "水洼反光扫过地面" },
  { t: 7.4, label: "接缝前的最后一阵" },
]);

// ---- tiny deterministic helpers ----------------------------------------------------------------

const mod = (v, m) => ((v % m) + m) % m;
const wrapSpan = (v, a, b) => a + mod(v - a, b - a);

// ---- landing points -----------------------------------------------------------------------------
//
// `rand(seed, i, salt)` takes exactly three arguments (see lib/math.mjs). The previous landing code passed a
// fourth ("axis") argument, which was silently dropped: landX and landY both read the SAME hash value, so every
// drop landed on the diagonal u_x === u_y of its layer band (a 1-D landing distribution pretending to be 2-D).
// Each axis now gets its own salt, and every consumer — the falling drop AND its splash — goes through
// `landingOf`, so a splash can only ever appear at the world point where its own drop landed.

/** Independent 2-D landing point (own x AND y hashes) for fall index `fall` of slot `slot`. */
export function landingOf(base, slot, fall, xRange, yRange) {
  return {
    x: lerp(xRange[0], xRange[1], rand(base, slot, fall * 8 + 1)),
    y: lerp(yRange[0], yRange[1], rand(base, slot, fall * 8 + 2)),
  };
}

/** Integer falls per loop for one slot (integer cycles per loop -> the fall pattern is seamless). */
export function fallCountOf(base, slot, range) {
  return range[0] + Math.floor(rand(base, slot, 72) * (range[1] - range[0] + 1));
}

// ---- palette (upstream default rain ramp) -------------------------------------------------------

const RAMP = fitPalette(original.meta.options.palette, 8);

// ---- timeline -----------------------------------------------------------------------------------

// Upstream quantises effect time to 1/30000 s (`t = Math.round(t * 3e4) / 3e4`) before using it. We quantise
// the *loop phase* the same way, which also makes the loop seam exact: round((t + 8) * 30000) = round(t*30000) +
// 240000, so the wrapped phase of t and t+8 is the same integer, not merely a nearby float.
const STEPS = 30000;
const STEPS_PER_LOOP = Math.round(duration * STEPS);

/** Normalised loop phase in [0, 1) for effect-local time `t`, quantised to upstream's 1/30000 s grid. */
export function loopPhase(t) {
  const q = Math.round((Number.isFinite(t) ? t : 0) * STEPS);
  const wrapped = ((q % STEPS_PER_LOOP) + STEPS_PER_LOOP) % STEPS_PER_LOOP;
  return wrapped / STEPS_PER_LOOP;
}

// ---- the two oblique rain layers ----------------------------------------------------------------
//
// FAR: world-layer depth batches. Each sheet is a rectangle of landing ground points in the back band; every
// drop is drawn as a short, dim world streak above its own landing spot and the whole batch is anchored at the
// sheet's far edge (`groundPoint`), so the scene sorts it behind the actors and the pillar.
const FAR_SHEETS = Object.freeze([
  {
    id: "rain-far-0",
    salt: 11,
    n: 40,
    x: [-152, 152],
    y: [-118, -93],
    m: [10, 13], // falls per 8 s loop (upstream far layers: 10-13 / 14-17)
    len: [1.8, 2.6], // world units of streak (≈1.5-2.2 design px under the scene projection)
    col: [2, 2, 3], // tail / body / head ramp indices
    alpha: [0.26, 0.42],
    fade: true, // thins out into the dark before it reaches the floor (upstream far drops end in the air)
    splash: false,
  },
  {
    id: "rain-far-1",
    salt: 13,
    n: 36,
    x: [-152, 152],
    y: [-93, -64],
    m: [10, 13],
    len: [2.2, 3.2],
    col: [2, 3, 4],
    alpha: [0.34, 0.52],
    fade: false, // these ones do reach the floor and splash
    splash: true,
  },
]);

// NEAR: one screen-layer sheet, drawn after every world entry (in front of the actors). The streaks are
// screen-space (as the layer contract allows), but each drop still has a foreground world landing point and its
// splash is painted at that point's projection.
const NEAR = Object.freeze({
  salt: 29,
  n: 56,
  x: [-152, 152],
  y: [40, 112],
  m: [24, 28], // upstream near layer: 25-29
  len: [10, 18], // design px of streak
  col: [3, 5, 7],
  alpha: [0.72, 1],
});

// Screen slant of a falling drop: upstream `SLANT = -0.2` (screen dx per screen dy).
const SLANT = -0.2;
const TOP_MARGIN = 10; // streaks enter this far above the top edge
const SPLASH_AGE = 0.7; // upstream: splash candidates older than this are skipped
const SPLASH_PROB_FAR = 0.7; // upstream: far drops only splash 70% of the time; near drops always do

// ---- projection helpers -------------------------------------------------------------------------

/**
 * The affine projection's basis at the origin (design px per world unit). Works for any host projection:
 * nothing here hard-codes the scene's depth/height constants.
 */
function projectionBasis(project) {
  const o = project({ x: 0, y: 0, z: 0 });
  const ex = project({ x: 1, y: 0, z: 0 });
  const ey = project({ x: 0, y: 1, z: 0 });
  const ez = project({ x: 0, y: 0, z: 1 });
  return { x: ex.x - o.x, y: ex.y - o.y, depth: ey.y - o.y, height: ez.y - o.y };
}

/** World x drift per world z that reproduces upstream's screen slant under this projection. */
const slantDrift = (basis) => (SLANT * basis.height) / (basis.x || 1);

// ---- drop states (pure functions of the loop phase) ---------------------------------------------

function farDropStates(p, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return FAR_SHEETS.map((sheet, sheetIndex) => {
    const drops = [];
    for (let i = 0; i < sheet.n; i += 1) {
      const base = S + sheet.salt;
      const m = fallCountOf(base, i, sheet.m);
      const s = p * m + rand(base, i, 71);
      const k = Math.floor(s);
      const u = s - k;
      const j = mod(k, m);
      const landing = landingOf(base, i, j, sheet.x, sheet.y);
      const depth = (landing.y - sheet.y[0]) / (sheet.y[1] - sheet.y[0]);
      // gusts: sheets of heavier and lighter rain sweep through the far band (integer cycles per loop, so the
      // thinning pattern is periodic). Upstream thins the far layers the same way.
      const gust = 0.6 + 0.4 * Math.sin(TAU * (2 * p + rand(base, i + 5, 9)));
      const visible = rand(base, i, j * 8 + 7) < gust;
      drops.push({
        layer: "far",
        sheet,
        sheetIndex,
        i,
        m,
        k,
        u,
        j,
        depth,
        landing,
        lenWorld: lerp(sheet.len[0], sheet.len[1], depth),
        alpha: lerp(sheet.alpha[0], sheet.alpha[1], depth),
        col: sheet.col,
        visible,
      });
    }
    return drops;
  });
}

function nearDropStates(p, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + NEAR.salt;
  const drops = [];
  for (let i = 0; i < NEAR.n; i += 1) {
    const m = fallCountOf(S, i, NEAR.m);
    const s = p * m + rand(S, i, 71);
    const k = Math.floor(s);
    const u = s - k;
    const j = mod(k, m);
    const landing = landingOf(S, i, j, NEAR.x, NEAR.y);
    const depth = (landing.y - NEAR.y[0]) / (NEAR.y[1] - NEAR.y[0]);
    drops.push({
      layer: "near",
      i,
      m,
      k,
      u,
      j,
      depth,
      landing,
      lenPx: lerp(NEAR.len[0], NEAR.len[1], depth) + rand(S, i, j * 8 + 3) * 2,
      alpha: lerp(NEAR.alpha[0], NEAR.alpha[1], depth),
      col: NEAR.col,
      glow: rand(S, i, j * 8 + 5) > 0.62,
      spark: rand(S, i, j * 8 + 6) > 0.88,
    });
  }
  return drops;
}

// ---- splashes -----------------------------------------------------------------------------------

const splashColors = (h) => ({ hot: RAMP[6], cool: RAMP[4], white: RAMP[7], h });

/** Splash candidates for the landed far sheet (world landing points of drops that hit the floor). */
function farSplashStates(dropsBySheet, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  FAR_SHEETS.forEach((sheet, sheetIndex) => {
    if (!sheet.splash) return;
    const base = S + sheet.salt;
    for (const st of dropsBySheet[sheetIndex]) {
      const fall = duration / st.m; // seconds per fall
      for (let back = 1; back < 4; back += 1) {
        const age = st.u * fall + (back - 1) * fall;
        if (age >= SPLASH_AGE) break;
        const jp = mod(st.k - back, st.m); // the fall that landed `back` falls ago for this slot
        if (rand(base, st.i, jp * 8 + 5) > SPLASH_PROB_FAR) continue;
        // SAME helper as the falling drop: the splash sits on that drop's own 2-D landing point.
        const landing = landingOf(base, st.i, jp, sheet.x, sheet.y);
        const depth = (landing.y - sheet.y[0]) / (sheet.y[1] - sheet.y[0]);
        const size = lerp(0.08, 0.34, depth);
        const life = 0.22 + 0.14 * size;
        if (age >= life) continue;
        out.push({
          layer: "far",
          sheetIndex,
          slot: st.i,
          back,
          age,
          size,
          life,
          world: { x: landing.x, y: landing.y },
          colors: splashColors(rand(base, st.i, jp * 8 + 4)),
          current: st,
        });
      }
    }
  });
  return out;
}

/** Splash candidates for the near sheet (their landing world points are in the foreground band). */
function nearSplashStates(drops, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + NEAR.salt;
  const out = [];
  for (const st of drops) {
    const fall = duration / st.m;
    for (let back = 1; back < 4; back += 1) {
      const age = st.u * fall + (back - 1) * fall;
      if (age >= SPLASH_AGE) break;
      const jp = mod(st.k - back, st.m);
      // SAME helper as the falling drop: the splash sits on that drop's own 2-D landing point.
      const landing = landingOf(S, st.i, jp, NEAR.x, NEAR.y);
      const depth = (landing.y - NEAR.y[0]) / (NEAR.y[1] - NEAR.y[0]);
      const size = lerp(0.35, 1, depth);
      const life = 0.22 + 0.14 * size;
      if (age >= life) continue;
      out.push({
        layer: "near",
        slot: st.i,
        back,
        age,
        size,
        life,
        world: { x: landing.x, y: landing.y },
        colors: splashColors(rand(S, st.i, jp * 8 + 4)),
        current: st,
      });
    }
  }
  return out;
}

// ---- ground props: puddles + mist ---------------------------------------------------------------

/** Puddle strips on the wet floor, in world coordinates (deterministic from the seed). */
function pools(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 5 }, (_, i) => {
    const y = -96 + i * 44 + rand(S, i, 61) * 10;
    const x0 = -140 + rand(S, i, 60) * 80;
    const w = 26 + rand(S, i, 63) * 46;
    return { i, x0, x1: x0 + w, y };
  });
}

const poolAt = (P, x, y) => P.find((p) => x >= p.x0 + 2 && x <= p.x1 - 2 && Math.abs(y - p.y) < 1.5) ?? null;

// ---- drawing primitives (screen space, integer) -------------------------------------------------

/**
 * A crisp splash on the floor, used for both layers at the drop's *projected ground point*: a crown for a few
 * frames (a white point, two arms rising), then a flat dash that spreads and breaks into two end dashes, and a
 * droplet or two arcing up and falling back. Adapted from upstream's `crown` (same timings/shape family).
 */
function drawCrown(ctx, x, y, age, size, c) {
  const L = 0.22 + 0.14 * size;
  const u = clamp(age / L);

  const X = Math.round(x);
  const Y = Math.round(y);
  if (age < 0.1) {
    const up = age < 0.033 ? 1 : age < 0.067 ? 2 : 2 + (size > 0.5 ? 1 : 0);
    px(ctx, X, Y - 1, age < 0.05 ? c.white : c.hot);
    const arm = Math.min(up, size > 0.5 ? 3 : 1);
    for (let d = 1; d <= arm; d += 1) {
      const yy = Y - 1 - (d > 1 ? d - 1 : 0);
      px(ctx, X - d, yy, d === 1 ? c.hot : c.cool);
      px(ctx, X + d, yy, d === 1 ? c.hot : c.cool);
    }
  }
  if (u > 0.15) {
    const w = Math.round(1 + (1.5 + 3.5 * size) * Math.sqrt(u));
    const gap = u > 0.55 ? Math.max(0, w - 2) : -1;
    for (let d = -w; d <= w; d += 1) {
      if (Math.abs(d) <= gap) continue;
      px(ctx, X + d, Y, Math.abs(d) >= w - 1 && u < 0.6 ? c.hot : c.cool);
    }
  }
  // droplet(s) thrown up by the impact, falling back under the same 475 px/s^2 as upstream
  const nd = size > 0.5 ? 2 : 1;
  if (age < 0.3) {
    for (let d = 0; d < nd; d += 1) {
      const vx = (rand(c.h, d, 1) - 0.5) * 2 * (20 + 30 * size);
      const vy = -(50 + rand(c.h, d, 2) * 60 * (0.4 + size));
      const yy = Y - 1 + vy * age + 475 * age * age;
      if (yy < Y - 0.5) px(ctx, X + vx * age, yy, age < 0.1 ? c.white : c.hot);
    }
  }
}

/** A drop in a puddle: a bright point, then rings seen edge-on, so two short dashes sliding apart, twice. */
function drawPuddleRipple(ctx, x, y, age, c) {
  const X = Math.round(x);
  const Y = Math.round(y);
  if (age < 0.05) px(ctx, X, Y, c.white);
  for (let r = 0; r < 2; r += 1) {
    const a = age - r * 0.16;
    const u = a / 0.5;
    if (u <= 0 || u >= 1) continue;
    const w = Math.round(1 + 7 * Math.sqrt(u));
    const col = u < 0.4 && r === 0 ? c.hot : c.cool;
    for (const s of [-1, 1]) {
      for (let d = 0; d < (u < 0.6 ? 2 : 1); d += 1) px(ctx, X + s * (w - d), Y, col);
    }
  }
}

function drawSplash(ctx, project, splash, pool) {
  const G = project({ x: splash.world.x, y: splash.world.y, z: 0 });
  if (pool && splash.size > 0.4) {
    drawPuddleRipple(ctx, G.x, G.y, splash.age, splash.colors);
    if (splash.age < 0.12 && splash.size > 0.7) glowPx(ctx, G.x, G.y, 5, RAMP[5], 0.22 * (1 - splash.age / 0.12));
  } else {
    drawCrown(ctx, G.x, G.y, splash.age, splash.size, splash.colors);
    if (splash.layer === "near" && splash.size > 0.66 && splash.age < 0.1) {
      glowPx(ctx, G.x, G.y - 1, 4 + 4 * splash.size, RAMP[5], 0.3 * (1 - splash.age / 0.1));
    }
  }
}

// ---- item drawing -------------------------------------------------------------------------------

function farScreen(st, project, basis) {
  const G = project({ x: st.landing.x, y: st.landing.y, z: 0 });
  const zTop = Math.max(1, (G.y + TOP_MARGIN) / -basis.height);
  const zHead = zTop * (1 - st.u);
  const zMid = zHead + st.lenWorld * 0.5;
  const zTail = zHead + st.lenWorld;
  const dx = slantDrift(basis);
  const at = (z) => project({ x: st.landing.x + dx * z, y: st.landing.y, z });
  const head = at(zHead);
  const mid = at(zMid);
  const tail = at(zTail);
  return { G, head, mid, tail, zHead, lenPx: Math.hypot(tail.x - head.x, tail.y - head.y), zTop };
}

function drawFarSheet(ctx, project, basis, drops) {
  for (const st of drops) {
    if (!st.visible) continue;
    const geom = farScreen(st, project, basis);
    if (geom.head.y < -st.lenWorld * 2 && geom.tail.y < 0) continue;
    let alpha = st.alpha;
    if (st.sheet.fade) {
      // thin out into the dark before reaching the floor (upstream's far drops stop in the air)
      alpha *= smooth(1.5, 22, geom.zHead);
      if (geom.zHead > geom.zTop * 0.55) alpha *= 0.75;
    }
    if (alpha <= 0.03) continue;
    linePx(ctx, geom.tail.x, geom.tail.y, geom.mid.x, geom.mid.y, RAMP[st.col[0]], alpha * 0.72);
    linePx(ctx, geom.mid.x, geom.mid.y, geom.head.x, geom.head.y, RAMP[st.col[1]], alpha);
    px(ctx, geom.head.x, geom.head.y, RAMP[st.col[2]], Math.min(1, alpha + 0.18));
  }
}

function nearScreen(st, project) {
  const G = project({ x: st.landing.x, y: st.landing.y, z: 0 });
  const headY = lerp(-TOP_MARGIN, G.y, st.u);
  const xAt = (y) => G.x + -SLANT * (G.y - y);
  const head = { x: xAt(headY), y: headY };
  const tail = { x: xAt(headY - st.lenPx), y: headY - st.lenPx };
  const mid = { x: xAt(headY - st.lenPx * 0.45), y: headY - st.lenPx * 0.45 };
  return { G, head, mid, tail };
}

function drawNearStreaks(ctx, project, drops) {
  for (const st of drops) {
    const geom = nearScreen(st, project);
    if (geom.head.y < -st.lenPx - 4) continue;
    linePx(ctx, geom.tail.x, geom.tail.y, geom.mid.x, geom.mid.y, RAMP[st.col[0]], st.alpha * 0.85);
    linePx(ctx, geom.mid.x, geom.mid.y, geom.head.x, geom.head.y, RAMP[st.col[1]], st.alpha);
    px(ctx, geom.head.x, geom.head.y, RAMP[st.col[2]], 1);
    if (st.glow) glowPx(ctx, geom.head.x, geom.head.y, 4, RAMP[5], 0.14 * st.alpha);
    if (st.spark) sparkle(ctx, geom.head.x, geom.head.y, 1, RAMP[7], RAMP[6], 0.45);
  }
}

function drawWetFloor(ctx, project, p, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const P = pools(S);
  for (const pool of P) {
    const left = Math.ceil(pool.x0);
    const right = Math.floor(pool.x1);
    for (let wx = left; wx <= right; wx += 1) {
      const q = project({ x: wx, y: pool.y, z: 0 });
      const edge = wx < pool.x0 + 2 || wx > pool.x1 - 2;
      if (edge) {
        px(ctx, q.x, q.y, RAMP[3], 0.9);
      } else {
        const n = rand(S, wx, pool.i * 8 + 3);
        px(ctx, q.x, q.y, n > 0.62 ? RAMP[2] : RAMP[1], 0.72);
        if (n > 0.9) px(ctx, q.x, q.y - 1, RAMP[4], 0.46);
      }
    }
    // the glint that slides slowly along each puddle (whole cycles per loop -> seamless)
    const gx = pool.x0 + 3 + (pool.x1 - pool.x0 - 6) * (0.5 + 0.5 * Math.sin(TAU * (2 * p + pool.i * 0.37)));
    const gq = project({ x: gx, y: pool.y, z: 0 });
    px(ctx, gq.x, gq.y, RAMP[6], 0.9);
    glowPx(ctx, gq.x, gq.y, 4, RAMP[5], 0.16);
  }
  // sparse wet sheen over the rest of the floor (dithered single pixels, behind the actors)
  for (let i = 0; i < 26; i += 1) {
    if (rand(S, i, 33) > 0.5) continue;
    const wx = lerp(-150, 150, rand(S, i, 31));
    const wy = lerp(-112, 112, rand(S, i, 32));
    const q = project({ x: wx, y: wy, z: 0 });
    px(ctx, q.x, q.y, RAMP[1], 0.42 + rand(S, i, 34) * 0.2);
    if (rand(S, i, 35) > 0.6) px(ctx, q.x + 1, q.y, RAMP[2], 0.32);
  }
}

const MIST_X = Object.freeze([-160, 160]);
/** Width of the mist wrap window in world units (x projects 1:1 to design px, so 320 px = the whole screen). */
const MIST_WRAP = MIST_X[1] - MIST_X[0]; // 320

function drawMist(ctx, project, p, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + 57;
  const bands = [
    { y: -58, cycles: 1, n: 34, dense: 0.9 },
    { y: -10, cycles: 2, n: 38, dense: 1 },
    { y: 40, cycles: 1, n: 30, dense: 0.8 },
  ];
  bands.forEach((band, bi) => {
    // Horizontal drift must advance an EXACT integer number of wraps per 8 s loop, otherwise the sawtooth wrap
    // of every mist point lands on a different offset at p=1 than at p=0 and the whole mist layer shifts by
    // -20 / -40 world px at the loop boundary (a visible jump while every other layer is seamless). The wrap
    // window is MIST_WRAP world units wide, so one full wrap per loop is MIST_WRAP * band.cycles; at p->1 the
    // wrapped drift is exactly p=0's drift, and the same-phase frames (t, t+8, t+16) are bit-identical.
    // (The old 300/loop speed left a 20-unit residue = 20 design px — x projects 1:1.)
    const drift = MIST_WRAP * p * band.cycles;
    for (let k = 0; k < band.n; k += 1) {
      const noise = (salt) => rand(S, bi, k * 8 + salt); // distinct hash per property (rand takes 3 args)
      const base = -150 + noise(1) * 300;
      const wx = wrapSpan(base + drift, MIST_X[0], MIST_X[1]);
      const wy = band.y + (noise(2) - 0.5) * 26 + Math.sin(TAU * (band.cycles * p + noise(3))) * 3;
      const q = project({ x: wx, y: wy, z: 1 + noise(4) * 2 });
      const a = band.dense * (0.2 + 0.32 * noise(5));
      if (bayer(q.x, q.y) < a) px(ctx, q.x, q.y, RAMP[3], a * 0.75);
      if (noise(6) > 0.72) px(ctx, q.x + 1, q.y, RAMP[2], a * 0.6);
      if (noise(7) > 0.9) px(ctx, q.x, q.y - 1, RAMP[4], a * 0.5);
    }
  });
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + 8))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const phase = loopPhase(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const farStates = farDropStates(phase, seed);
  const nearStates = nearDropStates(phase, seed);
  const farSplashes = farSplashStates(farStates, seed);
  const nearSplashes = nearSplashStates(nearStates, seed);
  const S = sanitizeSeed(seed, defaultSeed);
  const P = pools(S);

  const items = [];

  // ---- ground layer: wet puddles and low mist (drawn before the actors) ------------------------
  items.push({
    id: "rain-wet-floor",
    layer: "ground",
    groundPoint: { x: 0, y: 112 },
    draw(ctx, project) {
      drawWetFloor(ctx, project, phase, seed);
    },
  });
  items.push({
    id: "rain-mist",
    layer: "ground",
    groundPoint: { x: 0, y: 40 },
    draw(ctx, project) {
      drawMist(ctx, project, phase, seed);
    },
  });

  // ---- world layer: far rain sheets (sorted behind the actors by their back-band anchor) -------
  FAR_SHEETS.forEach((sheet, sheetIndex) => {
    items.push({
      id: sheet.id,
      layer: "world",
      groundPoint: { x: 0, y: sheet.y[0] },
      draw(ctx, project) {
        drawFarSheet(ctx, project, projectionBasis(project), farStates[sheetIndex]);
      },
    });
  });
  // the far splashes are their own world item so the splash pixels can be isolated/asserted; anchored in the
  // same back band, so they are behind the actors as well.
  items.push({
    id: "rain-far-splash",
    layer: "world",
    groundPoint: { x: 0, y: FAR_SHEETS[0].y[0] },
    draw(ctx, project) {
      for (const splash of farSplashes) drawSplash(ctx, project, splash, poolAt(P, splash.world.x, splash.world.y));
    },
  });

  // ---- screen layer: near rain in front of everything (host draws it after all world entries) --
  items.push({
    id: "rain-near-streak",
    layer: "screen",
    draw(ctx, project) {
      drawNearStreaks(ctx, project, nearStates);
    },
  });
  items.push({
    id: "rain-near-splash",
    layer: "screen",
    draw(ctx, project) {
      for (const splash of nearSplashes) drawSplash(ctx, project, splash, poolAt(P, splash.world.x, splash.world.y));
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx weather/rain, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg, // "sky", the original backdrop
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

/**
 * The drops of one frame with their per-layer measurements. `project` is optional; when passed, each drop also
 * carries its projected ground landing point and mid-air head/tail screen points.
 */
function annotate(drop, project, layer) {
  const info = {
    layer,
    slot: drop.i,
    fallsPerLoop: drop.m,
    speed: drop.m / duration, // falls per second
    depth: drop.depth,
    alpha: drop.alpha,
    colours: drop.col.map((index) => RAMP[index]),
    brightness: drop.col[1], // ramp index of the streak body (higher = brighter)
    landing: { ...drop.landing },
    u: drop.u,
  };
  if (layer === "far") {
    info.streakLenWorld = drop.lenWorld;
    info.sizePx = drop.lenWorld * 0.85; // nominal projected length under the scene projection
  } else {
    info.sizePx = drop.lenPx;
  }
  if (typeof project === "function") {
    if (layer === "far") {
      const basis = projectionBasis(project);
      const geom = farScreen(drop, project, basis);
      info.groundScreen = { x: geom.G.x, y: geom.G.y };
      info.headScreen = { x: geom.head.x, y: geom.head.y };
      info.tailScreen = { x: geom.tail.x, y: geom.tail.y };
      info.sizePx = geom.lenPx;
    } else {
      const geom = nearScreen(drop, project);
      info.groundScreen = { x: geom.G.x, y: geom.G.y };
      info.headScreen = { x: geom.head.x, y: geom.head.y };
      info.tailScreen = { x: geom.tail.x, y: geom.tail.y };
    }
  }
  return info;
}

function splashDescriptor(splash, project) {
  const cur = splash.current;
  const info = {
    layer: splash.layer,
    sheetIndex: splash.sheetIndex ?? null,
    slot: splash.slot,
    back: splash.back,
    age: splash.age,
    size: splash.size,
    life: splash.life,
    // the fall index whose landing point this splash stands on, and the fall still in the air for that slot
    fallIndex: mod(cur.k - splash.back, cur.m),
    currentFallIndex: mod(cur.k, cur.m),
    fallsPerLoop: cur.m,
    world: { ...splash.world },
    colours: { hot: splash.colors.hot, cool: splash.colors.cool, white: splash.colors.white },
  };
  if (typeof project === "function") {
    const ground = project({ x: splash.world.x, y: splash.world.y, z: 0 });
    info.groundScreen = { x: ground.x, y: ground.y };
    // where the *current* fall of the same slot is: if a splash were drawn at the mid-air drop it would land
    // near this point instead of the ground point.
    if (splash.layer === "far") {
      const basis = projectionBasis(project);
      const geom = farScreen(splash.current, project, basis);
      info.headScreen = { x: geom.head.x, y: geom.head.y };
      info.midAir = geom.head.y < ground.y - 12;
    } else {
      const geom = nearScreen(splash.current, project);
      info.headScreen = { x: geom.head.x, y: geom.head.y };
      info.midAir = geom.head.y < ground.y - 12;
    }
    info.currentLanding = { ...splash.current.landing };
  }
  return info;
}

export const debug = Object.freeze({
  palette: RAMP,
  steps: STEPS,
  stepsPerLoop: STEPS_PER_LOOP,
  loopPhase,
  layers: Object.freeze({ far: FAR_SHEETS, near: NEAR }),
  slant: SLANT,
  topMargin: TOP_MARGIN,
  splashAge: SPLASH_AGE,
  landingOf,
  fallCountOf,
  /** Absolute 2-D landing point of one slot's fall `fallIndex` (the same helper the drops and splashes use). */
  farLanding(sheetIndex, slot, fallIndex, seed = defaultSeed) {
    const sheet = FAR_SHEETS[sheetIndex];
    if (!sheet) throw new Error(`rain: no far sheet ${sheetIndex}`);
    return landingOf(sanitizeSeed(seed, defaultSeed) + sheet.salt, slot, fallIndex, sheet.x, sheet.y);
  },
  nearLanding(slot, fallIndex, seed = defaultSeed) {
    return landingOf(sanitizeSeed(seed, defaultSeed) + NEAR.salt, slot, fallIndex, NEAR.x, NEAR.y);
  },
  /** Integer falls per loop for one far slot (same value farDropStates uses). */
  farFallCount(sheetIndex, slot, seed = defaultSeed) {
    const sheet = FAR_SHEETS[sheetIndex];
    if (!sheet) throw new Error(`rain: no far sheet ${sheetIndex}`);
    return fallCountOf(sanitizeSeed(seed, defaultSeed) + sheet.salt, slot, sheet.m);
  },
  /** Integer falls per loop for one near slot (same value nearDropStates uses). */
  nearFallCount(slot, seed = defaultSeed) {
    return fallCountOf(sanitizeSeed(seed, defaultSeed) + NEAR.salt, slot, NEAR.m);
  },
  pools,
  poolAt,
  projectionBasis,
  farDropStates,
  nearDropStates,
  farSplashStates,
  nearSplashStates,
  /** { far: [...drops], near: [...drops] } for one time, optionally with projected screen data. */
  dropsAt(t, options = {}) {
    const phase = loopPhase(t);
    const seed = sanitizeSeed(options.seed, defaultSeed);
    const project = options.project;
    const far = farDropStates(phase, seed).flat().filter((drop) => drop.visible).map((drop) => annotate(drop, project, "far"));
    const near = nearDropStates(phase, seed).map((drop) => annotate(drop, project, "near"));
    return { far, near };
  },
  /** { far: [...splashes], near: [...splashes] } that are present in this frame. */
  splashesAt(t, options = {}) {
    const phase = loopPhase(t);
    const seed = sanitizeSeed(options.seed, defaultSeed);
    const project = options.project;
    const farStates = farDropStates(phase, seed);
    const nearStates = nearDropStates(phase, seed);
    return {
      far: farSplashStates(farStates, seed).map((splash) => splashDescriptor(splash, project)),
      near: nearSplashStates(nearStates, seed).map((splash) => splashDescriptor(splash, project)),
    };
  },
  /** Determinism/seam helper: hash of the effect's draw commands for one frame (no scene art). */
  timeline: Object.freeze({ duration, loop, steps: STEPS, stepsPerLoop: STEPS_PER_LOOP }),
});