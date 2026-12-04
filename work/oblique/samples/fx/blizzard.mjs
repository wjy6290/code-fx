// Sample — pixelfx weather/blizzard, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/weather/blizzard.js` at 5294518c (byte-identical vendored copy under
// ../vendor/pixelfx/; MIT, upstream in turn adapts Sprite Fusion's open-source snow).
//
// Beats kept from the original:
//   * snow driven almost flat by a gale: three depth layers of streaks race past — far ones short, dim and slow,
//     the near one long, bright and fast — and every streak dips as it crosses and is stretched/brightened by
//     the gusts;
//   * one gust wave rolls left to right two whole times a loop: between gusts the far snow thins out, in a gust
//     it is everywhere; translucent sheets of blown snow race with the wind (thick in a gust, thin between);
//   * a low drift with a white crest: spindrift streams low along it and grains skip along the crest;
//   * the 8 s loop: every particle crosses a whole number of times per loop and the noise fields scroll a whole
//     number of tiles per loop, so the seam is exact.
//
// Oblique rebuild:
//   * FAR: two world-layer streak sheets anchored in the back ground band (world y ≈ [-118, -88]) plus a
//     world-anchored billboard of blown-snow haze at the very back; their projected sort Y is above (behind)
//     every actor and the pillar, so the scene occludes them;
//   * NEAR: a `layer:"screen"` whiteout sheet and a screen-space streak layer drawn after every world entry,
//     i.e. in front of the actors, with measurably bigger / faster / brighter streaks (see debug.streaksAt);
//   * GROUND: the drift is real ground geometry — its crest line is a world y(x) profile and the snow field is
//     laid out on the ground plane; spindrift and the grains that skip along the crest are drawn at their own
//     world ground points (`project({x, y, 0})`), never at screen-fixed coordinates;
//   * time is quantised to whole milliseconds before the loop phase is taken (8 s = 8000 ms), so
//     frameAt(t) === frameAt(t + 8) bit-for-bit for any float t (the acceptance suite asserts this).

import { TAU, fitPalette, lerp, rand, sanitizeSeed, smooth } from "../lib/math.mjs";
import { glowPx, linePx, px, rect, sparkle } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/weather/blizzard.js";

export const id = "blizzard";
export const name = "暴风雪";
export const referenceEffectId = "pixelfx:weather/blizzard";
export const duration = 8;
export const loop = true;
export const defaultSeed = 9;
export const description =
  "斜俯视暴风雪：三层深度雪痕被狂风吹得几乎水平，远层世界雪幕排在角色/石柱之后、近层屏幕雪片叠在角色之前；阵风每循环两次横扫并拉长雪片，雪堆沿真实世界地面线堆起、吹雪雾贴地流动，8 秒精确循环。";

export const keyframes = Object.freeze([
  { t: 0.4, label: "第一阵风从左侧推入、雪痕开始拉长" },
  { t: 1.1, label: "阵风峰值：远层雪痕最密、半透明雪片最厚" },
  { t: 2.4, label: "三层雪痕同屏、雪堆吹雪贴地流" },
  { t: 3.6, label: "阵风间隙：远层雪痕变稀变淡" },
  { t: 5.1, label: "第二阵风峰值：近景雪片被甩过画面" },
  { t: 6.6, label: "阵风扫向右场、雪堆棱线被吹亮" },
  { t: 7.6, label: "接缝前：雪雾仍在流动，落点落回起点" },
]);

// ---- tiny deterministic helpers -----------------------------------------------------------------

const mod = (v, m) => ((v % m) + m) % m;

/** Effect-local time -> whole-millisecond loop phase in [0, 1) (exact period: 8 s = 8000 whole ms). */
export function loopPhase(t) {
  const MS = 8000;
  const q = Math.round((Number.isFinite(t) ? t : 0) * 1000);
  return (((q % MS) + MS) % MS) / MS;
}

/** Integer crossings/skips per loop for one slot (upstream `trips` slot count). */
const countOf = (base, i, range) => range[0] + Math.floor(rand(base, i, 72) * (range[1] - range[0] + 1));

// ---- palette (upstream default blizzard ramp) ----------------------------------------------------

const RAMP = fitPalette(original.meta.options.palette, 8);

// ---- timeline helpers from the original ----------------------------------------------------------

// gusts: waves of wind rolling left to right, a whole number (2) a loop.
const GUSTS_PER_LOOP = 2;
const gustAt = (x, p) => 0.5 + 0.5 * Math.sin(TAU * ((x + 160) / 400 - GUSTS_PER_LOOP * p) + 0.8);

// drift crest: upstream `bank(x)` = -2 + 1.2 sin(x/20 + 2) + 0.8 sin(x*0.15 + 1); in the oblique view that bank
// becomes a world-y profile on the ground plane — the snow field is *in front of* the crest line (towards the
// camera, +y), the bare wind-scoured ground behind it.
const crestAt = (x) => 50 + 4.5 * Math.sin(x * 0.045 + 2) + 2.6 * Math.sin(x * 0.13 + 1);
/** World y of the drift's front edge (past the bottom of the visible ground, so the snow runs off screen). */
const DRIFT_FRONT_Y = 126;
/** World y of the mid-ground snow-dust sheet's sort anchor. */
const DUST_ANCHOR_Y = -40;

// ---- the three depth layers of racing snow streaks ------------------------------------------------
//
// FAR (world layer, back band): upstream layers 0-1. `y` is the world depth band the sheet lives in,
// `z` the world height band where streaks enter, `drop` how far they fall while crossing.
const FAR_SHEETS = Object.freeze([
  {
    id: "blizzard-far-0",
    salt: 11,
    n: 92,
    m: [3, 4], // crossings per 8 s loop (upstream far layer: 3-4)
    y: [-118, -108],
    z: [26, 66],
    drop: [12, 40],
    len: [1.6, 2.8], // design px of streak (upstream: 2-4 px, further shortened by the oblique distance)
    col: [3, 4, 5], // tail / body / head ramp indices
    alpha: [0.30, 0.46],
  },
  {
    id: "blizzard-far-1",
    salt: 13,
    n: 52,
    m: [4, 5], // upstream far layer: 4-5
    y: [-100, -88],
    z: [18, 56],
    drop: [14, 44],
    len: [3.2, 5.2],
    col: [4, 5, 6],
    alpha: [0.40, 0.60],
  },
]);

// NEAR (screen layer, in front of the actors): upstream layer 2 (n 34, 6-7 crossings, 10-16 px streaks).
const NEAR = Object.freeze({
  id: "blizzard-near-streak",
  salt: 29,
  n: 26,
  m: [6, 7],
  x: [-40, 360], // screen-x crossing span (upstream: -190..190 in a 320 wide canvas)
  y0: -28, // screen-y where a streak enters, plus a per-slot spread
  ySpread: 190,
  drop: [30, 70], // screen px fallen while crossing (upstream near layer)
  len: [12, 20], // screen px of streak (upstream: 10-16 px, near camera)
  col: [4, 6, 7],
  alpha: [0.72, 1],
});

// ---- the blown-snow sheets (upstream `sheets`) ---------------------------------------------------
//
// Long thin translucent wisps of blown snow race with the wind; between gusts they thin out, in a gust they are
// everywhere. The wisp alpha is modulated by a tiling noise field scrolled a WHOLE number of tiles per loop
// (upstream: far 2 tiles, near 3) and each wisp wraps its whole crossing span an integer number of times per
// loop, so p=0 and p=1 sample the identical field cells and the seam has no residue: hash(t) === hash(t + 8) is
// exact, not just visually close.
const FIELD_W = 128;
const FIELD_H = 64;
const FIELD_CELLS = Object.freeze([8, 16, 32]);

const FAR_HAZE = Object.freeze({
  id: "blizzard-far-haze",
  bandY: -122, // world depth plane of the billboard; sort Y is the furthest back of every entry
  seedSalt: 21,
  tilesPerLoop: 2,
  n: 30,
  span: 480, // screen-x wrap window (wisps fully leave before they wrap)
  pad: 90,
  m: [1, 2], // whole crossings a loop (distant, slow)
  z: [2, 56], // world height band covered by the billboard (screen y ≈ [-4, 43])
  len: [40, 110],
  slope: [-0.02, 0.06],
  wave: [0.6, 2.4],
  waveCycles: 2,
  alpha: [0.16, 0.42],
  uScale: 0.16,
  vScale: 3.2,
  vOff: 40,
  color: 5,
  veil: { strips: 8, alphaTop: 0.16, alphaBottom: 0.06 },
});

const NEAR_SHEET = Object.freeze({
  id: "blizzard-near-sheet",
  seedSalt: 23,
  tilesPerLoop: 3,
  n: 44,
  span: 480,
  pad: 110,
  m: [8, 11], // whole crossings a loop (near camera, fast)
  y: [10, 176],
  len: [50, 130],
  slope: [-0.03, 0.08],
  wave: [0.8, 2.8],
  waveCycles: 3,
  alpha: [0.12, 0.34],
  uScale: 0.16,
  vScale: 4.2,
  vOff: 12,
  color: 6,
  veil: { strips: 9, alphaTop: 0.04, alphaBottom: 0.12, y: [26, 178] },
});

// ---- tiling noise field (upstream `field`, MIT) --------------------------------------------------
//
// A pure memo: the table for a given (seed, size) is always the same, independent of how many frames were drawn
// before, so it is not cross-frame state — it just keeps the bake off the per-frame path.
const FIELD_CACHE = new Map();
function field(seed, w = FIELD_W, h = FIELD_H, cells = FIELD_CELLS) {
  const key = `${seed}|${w}|${h}|${cells.join(",")}`;
  const cached = FIELD_CACHE.get(key);
  if (cached) return cached;
  const data = new Float32Array(w * h);
  let amp = 0.5;
  let total = 0;
  for (const n of cells) {
    const cs = w / n;
    const latticeRows = Math.max(1, Math.round(h / cs));
    const at = (a, b) => rand(seed + n, mod(a, n), mod(b, latticeRows) + n * 8);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const gx = x / cs;
        const gy = (y / h) * latticeRows;
        const ix = Math.floor(gx);
        const iy = Math.floor(gy);
        const u = gx - ix;
        const v = gy - iy;
        const su = u * u * (3 - 2 * u);
        const sv = v * v * (3 - 2 * v);
        const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * su;
        const bot = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * su;
        data[y * w + x] += (top + (bot - top) * sv) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < data.length; i += 1) data[i] /= total;
  const baked = { w, h, data };
  FIELD_CACHE.set(key, baked);
  return baked;
}

/** A field at (u, v) in its own cells, bilinear, wrapping (w/h are powers of two). */
function sampleField(F, u, v) {
  const x = Math.floor(u);
  const y = Math.floor(v);
  const fx = u - x;
  const fy = v - y;
  const mx = F.w - 1;
  const my = F.h - 1;
  const D = F.data;
  const W = F.w;
  const x0 = x & mx;
  const x1 = (x + 1) & mx;
  const y0 = (y & my) * W;
  const y1 = ((y + 1) & my) * W;
  const a = D[y0 + x0];
  const b = D[y0 + x1];
  const c = D[y1 + x0];
  const e = D[y1 + x1];
  return a + (b - a) * fx + (c - a + (a - b - c + e) * fx) * fy;
}

// ---- projection helpers -------------------------------------------------------------------------

/** The affine projection's basis (design px per world unit). Works for any host projection. */
function projectionBasis(project) {
  const o = project({ x: 0, y: 0, z: 0 });
  const ex = project({ x: 1, y: 0, z: 0 });
  const ey = project({ x: 0, y: 1, z: 0 });
  const ez = project({ x: 0, y: 0, z: 1 });
  return { origin: o, x: ex.x - o.x, y: ex.y - o.y, depth: ey.y - o.y, height: ez.y - o.y };
}

// ---- streak states (pure functions of the loop phase) -------------------------------------------

/** World-layer far streaks: three per-slot randoms, crossing/dipping motion, gust thinning. */
function farStates(p, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return FAR_SHEETS.map((sheet) => {
    const base = S * 17 + sheet.salt;
    const list = [];
    for (let i = 0; i < sheet.n; i += 1) {
      const m = countOf(base, i, sheet.m);
      const s = p * m + rand(base, i, 71);
      const k = Math.floor(s);
      const u = s - k;
      const j = mod(k, m);
      const R = (salt) => rand(base, i, j * 8 + salt);
      const x = -190 + 380 * u;
      const y = lerp(sheet.y[0], sheet.y[1], R(1));
      const z0 = lerp(sheet.z[0], sheet.z[1], R(2));
      const drop = lerp(sheet.drop[0], sheet.drop[1], R(3));
      const wobFreq = 1 + R(5);
      const wobPhase = R(6) * 6;
      const z = z0 - drop * u + 2 * Math.sin(u * TAU * wobFreq + wobPhase);
      const g = gustAt(x, p);
      // between gusts the far snow thins out, in a gust it is everywhere (upstream R(7) > 0.45 + 0.75 g)
      if (R(7) > 0.45 + 0.75 * g) continue;
      // far snow thins/fades into the dark before it reaches the floor
      if (z < 2) continue;
      const baseLenPx = lerp(sheet.len[0], sheet.len[1], R(4));
      const lenPx = baseLenPx * (0.7 + 0.6 * g); // the gusts stretch the streak
      const alpha = lerp(sheet.alpha[0], sheet.alpha[1], R(8)) * (0.75 + 0.35 * g) * smooth(2, 10, z);
      if (alpha <= 0.03) continue;
      list.push({ i, m, u, j, x, y, z, z0, drop, wobFreq, wobPhase, lenPx, baseLenPx, alpha, gust: g, col: sheet.col });
    }
    return list;
  });
}

const zAt = (st, u) => st.z0 - st.drop * u + 2 * Math.sin(u * TAU * st.wobFreq + st.wobPhase);

/** Screen-layer near streaks: same crossing motion family, authored directly in screen space. */
function nearStates(p, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const base = S * 17 + NEAR.salt;
  const span = NEAR.x[1] - NEAR.x[0];
  const list = [];
  for (let i = 0; i < NEAR.n; i += 1) {
    const m = countOf(base, i, NEAR.m);
    const s = p * m + rand(base, i, 71);
    const k = Math.floor(s);
    const u = s - k;
    const j = mod(k, m);
    const R = (salt) => rand(base, i, j * 8 + salt);
    const yBase = NEAR.y0 + R(1) * NEAR.ySpread;
    const drop = lerp(NEAR.drop[0], NEAR.drop[1], R(3));
    const wobFreq = 1 + R(5);
    const wobPhase = R(6) * 6;
    const at = (uu) => ({
      x: NEAR.x[0] + span * uu,
      y: yBase + drop * uu + 3 * Math.sin(uu * TAU * wobFreq + wobPhase),
    });
    const head = at(u);
    const g = gustAt(head.x - 160, p); // screen x maps 1:1 to world x for this camera; same gust wave as FAR
    const baseLenPx = lerp(NEAR.len[0], NEAR.len[1], R(4));
    const lenPx = baseLenPx * (0.7 + 0.6 * g); // the gusts stretch the streak
    const speed = Math.hypot(span, drop);
    const dt = lenPx / speed;
    const tail = at(u - dt);
    const midU = u - dt * 0.5;
    const mid = at(midU);
    const alpha = lerp(NEAR.alpha[0], NEAR.alpha[1], R(8));
    list.push({ i, m, u, j, lenPx, baseLenPx, head, mid, tail, alpha, gust: g, glow: R(9) > 0.62, spark: R(10) > 0.88, col: NEAR.col });
  }
  return list;
}

// ---- drawing: far world streaks -----------------------------------------------------------------

function drawFarSheet(ctx, project, pal, states) {
  const basis = projectionBasis(project);
  for (const st of states) {
    const speed = Math.hypot(basis.x * 380, basis.height * st.drop);
    const dt = st.lenPx / Math.max(1e-6, speed);
    const uTail = st.u - dt;
    const uMid = st.u - dt * 0.5;
    const head = project({ x: st.x, y: st.y, z: st.z });
    const mid = project({ x: st.x - 380 * dt * 0.5, y: st.y, z: zAt(st, uMid) });
    const tail = project({ x: st.x - 380 * dt, y: st.y, z: zAt(st, uTail) });
    const [c0, c1, c2] = st.col.map((index) => pal[index]);
    linePx(ctx, tail.x, tail.y, mid.x, mid.y, c0, st.alpha * 0.72);
    linePx(ctx, mid.x, mid.y, head.x, head.y, c1, st.alpha);
    px(ctx, head.x, head.y, c2, Math.min(1, st.alpha + 0.18));
  }
}

// ---- drawing: near screen streaks ---------------------------------------------------------------

function drawNearStreaks(ctx, pal, states) {
  for (const st of states) {
    const [c0, c1, c2] = st.col.map((index) => pal[index]);
    linePx(ctx, st.tail.x, st.tail.y, st.mid.x, st.mid.y, c0, st.alpha * 0.8);
    linePx(ctx, st.mid.x, st.mid.y, st.head.x, st.head.y, c1, st.alpha);
    px(ctx, st.head.x, st.head.y, st.gust > 0.6 ? "#ffffff" : c2, Math.min(1, st.alpha + 0.1));
    if (st.glow) glowPx(ctx, st.head.x, st.head.y, 4, pal[5], 0.16 * st.alpha);
    if (st.spark) sparkle(ctx, st.head.x, st.head.y, 1, pal[7], pal[6], 0.4);
  }
}

// ---- drawing: blown-snow sheets -----------------------------------------------------------------

/** One tapered wisp of blown snow: a chain of short 1-2 px thick segments fading in and out at both ends. */
function drawWispChain(ctx, pal, cfg, F, shift, p, headX, baseY, len, slope, waveAmp, wavePhase, alpha, width, worldXOf) {
  const segLen = 6;
  const segments = Math.max(2, Math.ceil(len / segLen));
  for (let j = 0; j < segments; j += 1) {
    const t = (j + 0.5) / segments;
    const taper = 0.22 + 0.78 * Math.sin(Math.PI * t);
    const segX = headX + j * segLen;
    const segY = baseY + slope * (j * segLen) + waveAmp * Math.sin(j * segLen * 0.045 + wavePhase + TAU * cfg.waveCycles * p);
    const g = gustAt(worldXOf(segX), p);
    const nv = sampleField(F, segX * cfg.uScale - shift, segY * cfg.vScale + cfg.vOff);
    const mul = Math.max(0.12, Math.min(1.5, 0.3 + 1.3 * nv)) * (0.55 + 0.8 * g);
    const a = Math.min(0.55, alpha * taper * mul);
    if (a <= 0.02) continue;
    rect(ctx, segX, segY, Math.min(segLen, Math.max(2, len - j * segLen)), width, pal[cfg.color], a);
    if (width < 2 && nv > 0.58) rect(ctx, segX, segY + 1, segLen, 1, pal[6], a * 0.45);
  }
}

/** A soft translucent veil: a handful of contiguous bands with a vertical alpha gradient, gust-brightened. */
function drawVeil(ctx, pal, p, left, width, strips, topY, bottomY, alphaTop, alphaBottom, color) {
  const gust = gustAt(0, p);
  let cursor = Math.round(topY);
  for (let s = 0; s < strips; s += 1) {
    const t1 = (s + 1) / strips;
    const next = s === strips - 1 ? Math.round(bottomY) : Math.round(lerp(topY, bottomY, t1));
    const height = next - cursor;
    if (height > 0) {
      const alpha = lerp(alphaTop, alphaBottom, (s + 0.5) / strips) * (0.78 + 0.32 * gust);
      rect(ctx, left, cursor, width, height, pal[color], alpha);
    }
    cursor = next;
  }
}

/** Blown snow in front of the camera: screen-space wisps + a milky veil (layer:"screen"). */
function drawNearSheet(ctx, p, seed, pal) {
  const cfg = NEAR_SHEET;
  const S = sanitizeSeed(seed, defaultSeed) + cfg.seedSalt;
  const F = field(S);
  const shift = F.w * cfg.tilesPerLoop * p; // whole field tiles per loop -> seamless
  const [y0, y1] = cfg.y;
  drawVeil(ctx, pal, p, 0, 320, cfg.veil.strips, cfg.veil.y[0], cfg.veil.y[1], cfg.veil.alphaTop, cfg.veil.alphaBottom, cfg.color);
  const worldXOf = (screenX) => screenX - 160; // near camera: screen x maps 1:1 to world x, same gust wave as FAR
  for (let i = 0; i < cfg.n; i += 1) {
    const m = cfg.m[0] + Math.floor(rand(S, i, 72) * (cfg.m[1] - cfg.m[0] + 1));
    const headX = mod(rand(S, i, 1) * cfg.span + cfg.span * m * p, cfg.span) - cfg.pad;
    const baseY = lerp(y0, y1, rand(S, i, 2));
    const len = lerp(cfg.len[0], cfg.len[1], rand(S, i, 3));
    const slope = lerp(cfg.slope[0], cfg.slope[1], rand(S, i, 4));
    const waveAmp = lerp(cfg.wave[0], cfg.wave[1], rand(S, i, 5));
    const wavePhase = rand(S, i, 6) * TAU;
    const alpha = lerp(cfg.alpha[0], cfg.alpha[1], rand(S, i, 7));
    const width = rand(S, i, 8) > 0.72 ? 2 : 1;
    drawWispChain(ctx, pal, cfg, F, shift, p, headX, baseY, len, slope, waveAmp, wavePhase, alpha, width, worldXOf);
  }
}

/** Far blown snow: a world-anchored billboard at the back plane (world layer, behind every actor). */
function drawFarHaze(ctx, project, p, seed, pal) {
  const cfg = FAR_HAZE;
  const S = sanitizeSeed(seed, defaultSeed) + cfg.seedSalt;
  const F = field(S);
  const shift = F.w * cfg.tilesPerLoop * p;
  const basis = projectionBasis(project);
  const originX = basis.origin.x;
  const left = project({ x: -160, y: cfg.bandY, z: 0 }).x;
  const width = project({ x: 160, y: cfg.bandY, z: 0 }).x - left;
  const syTop = project({ x: 0, y: cfg.bandY, z: cfg.z[1] }).y;
  const syBottom = project({ x: 0, y: cfg.bandY, z: cfg.z[0] }).y;
  drawVeil(ctx, pal, p, left, width, cfg.veil.strips, syTop, syBottom, cfg.veil.alphaTop, cfg.veil.alphaBottom, cfg.color);
  const worldXOf = (screenX) => (screenX - originX) / basis.x;
  for (let i = 0; i < cfg.n; i += 1) {
    const m = cfg.m[0] + Math.floor(rand(S, i, 72) * (cfg.m[1] - cfg.m[0] + 1));
    const headX = mod(rand(S, i, 1) * cfg.span + cfg.span * m * p, cfg.span) - cfg.pad;
    const z = lerp(cfg.z[0], cfg.z[1], rand(S, i, 2));
    const baseY = project({ x: 0, y: cfg.bandY, z }).y;
    const len = lerp(cfg.len[0], cfg.len[1], rand(S, i, 3));
    const slope = lerp(cfg.slope[0], cfg.slope[1], rand(S, i, 4));
    const waveAmp = lerp(cfg.wave[0], cfg.wave[1], rand(S, i, 5));
    const wavePhase = rand(S, i, 6) * TAU;
    const alpha = lerp(cfg.alpha[0], cfg.alpha[1], rand(S, i, 7));
    const width = rand(S, i, 8) > 0.72 ? 2 : 1;
    drawWispChain(ctx, pal, cfg, F, shift, p, headX, baseY, len, slope, waveAmp, wavePhase, alpha, width, worldXOf);
  }
}

// ---- drawing: the drift (ground layer) ----------------------------------------------------------

/** The snow drift: a white crest line in world coordinates and the snow field in front of it. */
function drawDrift(ctx, project, p, seed, pal) {
  const S = sanitizeSeed(seed, defaultSeed);
  const step = 2;
  for (let wx = -172; wx <= 172; wx += step) {
    const crest = crestAt(wx);
    const lip = project({ x: wx, y: crest, z: 0 });
    const front = project({ x: wx, y: DRIFT_FRONT_Y, z: 0 });
    const sx = Math.round(lip.x);
    const y0 = Math.round(lip.y);
    const y1 = Math.round(front.y);
    if (y1 - y0 < 3) continue;
    // crest light, wind-packed lip, then the snow body deepening into blue shadow (upstream ground ramp)
    rect(ctx, sx, y0, step, 1, pal[7]);
    rect(ctx, sx, y0 + 1, step, 2, pal[6]);
    rect(ctx, sx, y0 + 3, step, 3, pal[5]);
    rect(ctx, sx, y0 + 6, step, Math.max(1, y1 - y0 - 6), pal[4]);
    // sparse wind-brightened grains in the packed snow (texture, not a second field layer)
    if (rand(S, wx + 200, 3) > 0.58) {
      const yy = y0 + 2 + Math.floor(rand(S, wx + 200, 4) * Math.max(1, y1 - y0 - 4));
      rect(ctx, sx, yy, step, 1, pal[6], 0.32 + 0.34 * rand(S, wx + 200, 5));
    }
  }
  // wind-carved streaks running along the drift surface at three depths below the crest
  for (const [offset, salt] of [
    [4, 11],
    [9, 12],
    [15, 13],
  ]) {
    for (let wx = -168; wx <= 168; wx += 6) {
      if (rand(S, wx + offset * 37, salt) < 0.45) continue;
      const q = project({ x: wx, y: crestAt(wx) + offset, z: 0 });
      rect(ctx, q.x, q.y, 4, 1, pal[6], 0.24 + 0.22 * rand(S, wx + offset * 31, salt + 5));
    }
  }
}

/** Snow dusting over the mid ground: translucent ground-plane sheets + dithered grains (all world-anchored). */
function drawDust(ctx, project, p, seed, pal) {
  const S = sanitizeSeed(seed, defaultSeed);
  const basis = projectionBasis(project);
  const left = project({ x: -160, y: 0, z: 0 }).x;
  const width = project({ x: 160, y: 0, z: 0 }).x - left;
  // the whole visible ground is snow-covered: a distance gradient, whitest far away (whiteout), thinner near
  const bands = [
    { y0: -124, y1: -92, alpha: 0.26, color: pal[5] },
    { y0: -92, y1: -64, alpha: 0.2, color: pal[5] },
    { y0: -64, y1: -34, alpha: 0.14, color: pal[4] },
    { y0: -34, y1: -6, alpha: 0.1, color: pal[4] },
  ];
  for (const band of bands) {
    const top = project({ x: 0, y: band.y0, z: 0 }).y;
    const bottom = project({ x: 0, y: band.y1, z: 0 }).y;
    rect(ctx, left, top, width, bottom - top, band.color, band.alpha);
  }
  // sparse grains blown across the scoured ground between the sheets
  for (let i = 0; i < 210; i += 1) {
    const wx = lerp(-158, 158, rand(S, i, 41));
    const wy = lerp(-116, 30, rand(S, i, 42));
    if (wy > crestAt(wx) - 5) continue;
    const q = project({ x: wx, y: wy, z: 0 });
    const a = 0.14 + 0.26 * rand(S, i, 43);
    rect(ctx, q.x, q.y, basis.x >= 2 ? 2 : 1, 1, rand(S, i, 44) > 0.5 ? pal[6] : pal[5], a);
  }
}

/** Spindrift streaming low along the drift + grains skipping along the crest (world ground points). */
function drawSpindrift(ctx, project, p, seed, pal) {
  const S = sanitizeSeed(seed, defaultSeed);
  const F = field(S * 5 + 1);
  const shift = F.w * 4 * p; // upstream ground sheet: 4 whole tiles a loop
  for (let wx = -168; wx <= 168; wx += 3) {
    const crest = crestAt(wx);
    const g = gustAt(wx, p);
    for (let d = -8; d <= 2; d += 1) {
      const wy = crest + d;
      const fade = smooth(crest - 9, crest - 1, wy);
      const n = sampleField(F, wx * 0.5 - shift, wy * 3 + 9);
      const s = (n - 0.5) * 3 * fade * (0.4 + g);
      if (s <= 0.02) continue;
      const q = project({ x: wx, y: wy, z: 0 });
      px(ctx, q.x, q.y, pal[6], Math.min(0.6, s));
      if (rand(S, wx + 300, d + 40) > 0.82) px(ctx, q.x, q.y - 1, pal[7], Math.min(0.4, s));
    }
  }
  // grains skipping along the crest, a whole number (8-10) of skips a loop per slot
  const base = S * 23;
  for (let i = 0; i < 40; i += 1) {
    const m = 8 + Math.floor(rand(base, i, 72) * 3);
    const s = p * m + rand(base, i, 71);
    const k = Math.floor(s);
    const u = s - k;
    const j = mod(k, m);
    const R = (salt) => rand(base, i, j * 8 + salt);
    const wx = -175 + 350 * u;
    const hop = Math.abs(Math.sin(u * 9 + i)) * R(1);
    const q = project({ x: wx, y: crestAt(wx) - hop * 3, z: 0 });
    px(ctx, q.x, q.y, R(2) < 0.5 ? "#ffffff" : pal[6]);
    px(ctx, q.x - 1, q.y, pal[5]);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + 8))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const p = loopPhase(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const far = farStates(p, seed);
  const near = nearStates(p, seed);
  const driftAnchor = { x: 0, y: crestAt(0) };
  return [
    // ---- ground layer: snow dusting, the drift, spindrift (drawn before the actors) --------------
    {
      id: "blizzard-dust",
      layer: "ground",
      groundPoint: { x: 0, y: DUST_ANCHOR_Y },
      draw(ctx, project) {
        drawDust(ctx, project, p, seed, RAMP);
      },
    },
    {
      id: "blizzard-drift",
      layer: "ground",
      groundPoint: { ...driftAnchor }, // real world crest point, also the item's depth sort anchor
      draw(ctx, project) {
        drawDrift(ctx, project, p, seed, RAMP);
      },
    },
    {
      id: "blizzard-spindrift",
      layer: "ground",
      groundPoint: { ...driftAnchor },
      draw(ctx, project) {
        drawSpindrift(ctx, project, p, seed, RAMP);
      },
    },
    // ---- world layer: far snow, sorted behind every actor/pillar by its back-band anchor --------
    {
      id: FAR_HAZE.id,
      layer: "world",
      groundPoint: { x: 0, y: FAR_HAZE.bandY },
      draw(ctx, project) {
        drawFarHaze(ctx, project, p, seed, RAMP);
      },
    },
    {
      id: FAR_SHEETS[0].id,
      layer: "world",
      groundPoint: { x: 0, y: FAR_SHEETS[0].y[0] },
      draw(ctx, project) {
        drawFarSheet(ctx, project, RAMP, far[0]);
      },
    },
    {
      id: FAR_SHEETS[1].id,
      layer: "world",
      groundPoint: { x: 0, y: FAR_SHEETS[1].y[0] },
      draw(ctx, project) {
        drawFarSheet(ctx, project, RAMP, far[1]);
      },
    },
    // ---- screen layer: near whiteout sheet + near streaks, in front of everything ---------------
    {
      id: NEAR_SHEET.id,
      layer: "screen",
      draw(ctx) {
        drawNearSheet(ctx, p, seed, RAMP);
      },
    },
    {
      id: NEAR.id,
      layer: "screen",
      draw(ctx) {
        drawNearStreaks(ctx, RAMP, near);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx weather/blizzard, MIT) for the horizontal reference canvas. */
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

// ---- test / telemetry hooks (not part of the sample interface) -----------------------------------

/** Annotate one far streak with its world footprint and (optionally) its projected screen geometry. */
function annotateFar(st, sheetIndex, project) {
  const info = {
    layer: "far",
    sheetIndex,
    slot: st.i,
    crossingsPerLoop: st.m,
    u: st.u,
    world: { x: st.x, y: st.y, z: st.z },
    gust: st.gust,
    alpha: st.alpha,
    brightness: st.col[1], // ramp index of the streak body (higher = brighter)
    lenPx: st.lenPx,
    baseLenPx: st.baseLenPx,
    gustStretch: 0.7 + 0.6 * st.gust,
    sizePx: st.lenPx,
  };
  if (typeof project === "function") {
    const basis = projectionBasis(project);
    const speed = Math.hypot(basis.x * 380, basis.height * st.drop);
    const dt = st.lenPx / Math.max(1e-6, speed);
    const head = project({ x: st.x, y: st.y, z: st.z });
    const tail = project({ x: st.x - 380 * dt, y: st.y, z: zAt(st, st.u - dt) });
    info.headScreen = head;
    info.tailScreen = tail;
    info.sizePx = Math.hypot(head.x - tail.x, head.y - tail.y);
    info.groundScreen = project({ x: st.x, y: st.y, z: 0 });
  }
  return info;
}

function annotateNear(st) {
  return {
    layer: "near",
    slot: st.i,
    crossingsPerLoop: st.m,
    u: st.u,
    headScreen: { ...st.head },
    tailScreen: { ...st.tail },
    sizePx: Math.hypot(st.head.x - st.tail.x, st.head.y - st.tail.y),
    gust: st.gust,
    alpha: st.alpha,
    brightness: st.col[1],
  };
}

export const debug = Object.freeze({
  palette: RAMP,
  timeline: Object.freeze({ duration, loop, msPerLoop: 8000 }),
  stepMs: 1000,
  loopPhase,
  gustsPerLoop: GUSTS_PER_LOOP,
  gustAt,
  crestAt,
  driftFrontY: DRIFT_FRONT_Y,
  layers: Object.freeze({ far: FAR_SHEETS, near: NEAR }),
  sheets: Object.freeze({ far: FAR_HAZE, near: NEAR_SHEET }),
  fieldWidth: FIELD_W,
  /** Field shift in cells for a raw loop phase (1 phase unit = one whole loop). */
  sheetShift(phase) {
    return {
      far: FIELD_W * FAR_HAZE.tilesPerLoop * phase,
      near: FIELD_W * NEAR_SHEET.tilesPerLoop * phase,
      spindrift: FIELD_W * 4 * phase,
    };
  },
  /** The real world ground points every ground-layer item is anchored to. */
  groundAnchors: Object.freeze({
    dust: Object.freeze({ x: 0, y: DUST_ANCHOR_Y }),
    drift: Object.freeze({ x: 0, y: crestAt(0) }),
    spindrift: Object.freeze({ x: 0, y: crestAt(0) }),
  }),
  farStates,
  nearStates,
  /** { far: [...annotated streaks], near: [...] } at one time; `project` adds screen geometry + lengths. */
  streaksAt(t, options = {}) {
    const p = loopPhase(t);
    const seed = sanitizeSeed(options.seed, defaultSeed);
    const project = options.project;
    const far = farStates(p, seed).flatMap((list, sheetIndex) => list.map((st) => annotateFar(st, sheetIndex, project)));
    const near = nearStates(p, seed).map(annotateNear);
    return { far, near };
  },
  /** Ground-layer geometry: the crest probes, spindrift samples and the drift anchor, all real world points. */
  driftAt(t, options = {}) {
    const p = loopPhase(t);
    const seed = sanitizeSeed(options.seed, defaultSeed);
    const project = options.project;
    const probes = [-150, -104, -56, 12, 72, 136];
    const crest = probes.map((x) => {
      const world = { x, y: crestAt(x), z: 0 };
      return { world, screen: typeof project === "function" ? project(world) : null, color: RAMP[7] };
    });
    const spindrift = [];
    for (let wx = -144; wx <= 144; wx += 48) {
      const world = { x: wx, y: crestAt(wx) + 1, z: 0 };
      spindrift.push({ world, screen: typeof project === "function" ? project(world) : null });
    }
    return {
      phase: p,
      seed,
      anchor: { world: { x: 0, y: crestAt(0), z: 0 }, screen: typeof project === "function" ? project({ x: 0, y: crestAt(0), z: 0 }) : null },
      crest,
      spindrift,
    };
  },
  /** Gust roll count over one loop (sampled) — the wind wave keeps the upstream two rolls a loop. */
  gustRolls(seed = defaultSeed) {
    const x = 0;
    const values = Array.from({ length: 400 }, (_, i) => gustAt(x, i / 400));
    let peaks = 0;
    for (let i = 0; i < values.length; i += 1) {
      const prev = values[(i + values.length - 1) % values.length];
      const next = values[(i + 1) % values.length];
      if (values[i] > prev && values[i] >= next) peaks += 1;
    }
    return peaks;
  },
});
