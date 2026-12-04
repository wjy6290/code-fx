// Sample — pixelfx weather/fog, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/weather/fog.js` at 5294518c (byte-identical vendored copy under
// ../vendor/pixelfx/; MIT, upstream in turn adapts Sprite Fusion's open-source fog).
//
// Beats kept from the original:
//   * three slow banks of fog at three different depths, drifting past each other, each a baked tiling noise
//     warped and cut into a few translucent tones;
//   * a lit crest, one pixel thick, wherever a bank's dense top edge meets thinner fog, and dense fog scattering
//     the most moonlight (the brightest tone);
//   * thin streaks of mist sliding by faster than the banks (upstream draws some behind the near bank and some in
//     front of it); the whole field scrolls an exact whole tile per loop, so the seam is exact;
//   * the 12 s period is kept unchanged: only the space is re-authored.
//
// Oblique rebuild:
//   * each bank is a real WORLD band: a fog slab standing on the ground at its own depth (a world y range) and
//     rising to a noise-shaped top z. It is a `layer:"world"` item anchored at the GROUND POINT of its back edge,
//     so the scene's painter sort puts the far bank behind the target, the middle bank between target and pillar,
//     and the near bank in front of the caster — three genuinely different scene depths, not three screen strips;
//   * every fog pixel is generated from the projected world column: the bank's screen band runs from
//     project({x, yBack, zTop(x)}) down to project({x, yFront, 0}), and the lit crest of each column sits exactly
//     on project({x, yBack, zTop(x)}) — the acceptance suite can therefore re-derive the crest from the world;
//   * the noise field tiles in the world: its u coordinate advances an EXACT integer number of tiles per loop
//     (cycle counts 1 / 2 / 3 for far / mid / near), so same-phase frames are bit-identical and the boundary is
//     just one more step of drift; the vertical boil is a closed sine, not a scroll;
//   * foreground thin mist is a `layer:"screen"` item painted after all world entries, i.e. in front of the
//     actors;
//   * time is quantised to a 1 ms grid before the loop phase, so frameAt(t) === frameAt(t + 12) exactly.

import { TAU, clamp, fitPalette, mixHex, rand, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, px, rect } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/weather/fog.js";

export const id = "fog";
export const name = "斜俯视雾堤";
export const referenceEffectId = "pixelfx:weather/fog";
export const duration = 12;
export const loop = true;
export const defaultSeed = 5;
export const description =
  "斜俯视月光雾：三团不同深度的雾堤各自占据真实世界带（后/中/前带）并缓慢相互错位漂移，噪声每循环整数个 tile、顶部棱线受光；前景细薄雾丝在 screen 层、画在角色之后；12 秒精确循环。";

export const keyframes = Object.freeze([
  { t: 0.8, label: "远堤先漫过，棱线初亮" },
  { t: 2.6, label: "中堤与远堤错位漂移" },
  { t: 4.6, label: "近堤压到镜头前，月光明亮" },
  { t: 7.2, label: "三带错位最大、前景雾丝滑过" },
  { t: 9.4, label: "雾体变薄，棱线最亮" },
  { t: 11.3, label: "接缝前回到相位起点" },
]);

// ---- timeline (exact loop phase) ---------------------------------------------------------------

const DUR = 12;
const STEPS = 12000; // 1 ms grid
const mod = (v, m) => ((v % m) + m) % m;

/** Normalised loop phase in [0, 1) for effect-local time `t`, quantised to a 1 ms grid. */
export function loopPhase(t) {
  const q = Math.round((Number.isFinite(t) ? t : 0) * 1000);
  const wrapped = ((q % STEPS) + STEPS) % STEPS;
  return wrapped / STEPS;
}

// ---- palette (upstream default fog ramp) -------------------------------------------------------

const RAMP = fitPalette(original.meta.options.palette, 8);

// ---- the three world banks (far -> near) -------------------------------------------------------
//
// y0/y1: the world depth band the bank stands in (back edge / front edge); zBase/zVar: how tall its top is;
// period/cycles: the world-space noise period and how many whole tiles it slides per 12 s loop (which is also
// the bank's drift speed: near banks slide the most, so they visibly overtake the far ones);
// alpha / tone / crest / crestFrom: upstream's opacity, body tones and lit-crest rule.
const BANKS = Object.freeze([
  Object.freeze({
    id: "fog-bank-far",
    index: 0,
    y0: -120,
    y1: -88,
    zBase: 20,
    zVar: 9,
    period: 160,
    cycles: 1,
    vScale: 0.02,
    alpha: 0.22,
    tone: [2, 3, 4],
    crest: 5,
    crestFrom: 2,
    salt: 3,
  }),
  Object.freeze({
    id: "fog-bank-mid",
    index: 1,
    y0: -52,
    y1: -10,
    zBase: 30,
    zVar: 12,
    period: 120,
    cycles: 2,
    vScale: 0.024,
    alpha: 0.28,
    tone: [3, 4, 5],
    crest: 6,
    crestFrom: 2,
    salt: 19,
  }),
  Object.freeze({
    id: "fog-bank-near",
    index: 2,
    y0: 40,
    y1: 96,
    zBase: 42,
    zVar: 16,
    period: 106.6666667,
    cycles: 3,
    vScale: 0.028,
    alpha: 0.34,
    tone: [4, 5, 6],
    crest: 7,
    crestFrom: 1,
    salt: 37,
  }),
]);

// upstream: density thresholds [thin, body, dense] and the Bayer band width
const THIN = 0.3;
const BODY = 0.5;
const DENSE = 0.7;
const BAND_DITHER = 0.06;
const THRESHOLDS = Object.freeze([THIN, BODY, DENSE]);

// ---- the baked tiling noise (one 128x64 field per seed, memoised; it is content, not frame state) --

const FIELD_W = 128;
const FIELD_H = 64;
const FIELDS = new Map();

/**
 * A fractal noise field that tiles seamlessly in its own [0,1) x [0,1) space. `sampleField` wraps, so scrolling
 * the sampling u coordinate by ANY whole number keeps the pattern identical — that is what makes the loop seam
 * exact without any special-casing.
 */
function fieldOf(seed) {
  let field = FIELDS.get(seed);
  if (field) return field;
  const data = new Float32Array(FIELD_W * FIELD_H);
  let amp = 0.5;
  let total = 0;
  for (let octave = 0; octave < 3; octave += 1) {
    const cells = 4 << octave; // 4, 8, 16 lattice cells across the tile
    const cellW = FIELD_W / cells;
    const cellH = Math.max(1, Math.round(FIELD_H / cellW));
    const octaveSeed = seed + octave * 101;
    const lattice = (ix, iy) => rand(octaveSeed, mod(ix, cells), mod(iy, cellH));
    for (let y = 0; y < FIELD_H; y += 1) {
      const gy = (y / FIELD_H) * cellH;
      const iy = Math.floor(gy);
      const fy = gy - iy;
      const sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < FIELD_W; x += 1) {
        const gx = x / cellW;
        const ix = Math.floor(gx);
        const fx = gx - ix;
        const sx = fx * fx * (3 - 2 * fx);
        const a = lattice(ix, iy);
        const b = lattice(ix + 1, iy);
        const c = lattice(ix, iy + 1);
        const d = lattice(ix + 1, iy + 1);
        const top = a + (b - a) * sx;
        const bot = c + (d - c) * sx;
        data[y * FIELD_W + x] += (top + (bot - top) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < data.length; i += 1) data[i] /= total;
  field = { w: FIELD_W, h: FIELD_H, data };
  FIELDS.set(seed, field);
  return field;
}

/** Bilinear, wrapping sample of the tiling field at (u, v); any whole-number shift in u or v is invisible. */
function sampleField(field, u, v) {
  const x = u * field.w;
  const y = v * field.h;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const x0 = mod(ix, field.w);
  const x1 = (x0 + 1) % field.w;
  const row0 = mod(iy, field.h) * field.w;
  const row1 = ((mod(iy, field.h) + 1) % field.h) * field.w;
  const a = field.data[row0 + x0];
  const b = field.data[row0 + x1];
  const c = field.data[row1 + x0];
  const d = field.data[row1 + x1];
  return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
}

const fieldNoise = (seed, u, v) => sampleField(fieldOf(seed), u, v);

// ---- the bank shape: a noise-shaped top z that drifts a whole tile per loop ---------------------

/** World top height of bank `n` above world x at loop phase p. */
function bankTopZ(bank, x, p, seed) {
  const s = seed + bank.salt;
  const u = x / bank.period + bank.cycles * p; // whole cycles per loop -> whole tiles per loop
  const v = 0.37 + 0.11 * Math.sin(TAU * p + bank.index * 1.7);
  const bump = fieldNoise(s, u, v);
  // the slow swell is also periodic in world x with a whole number of wavelengths per noise period, so one
  // whole-tile drift reproduces the bank shape exactly (not merely a similar-looking noise pattern)
  const swell = Math.sin(TAU * (2 * x) / bank.period + TAU * bank.cycles * p + bank.index * 1.9);
  return clamp(bank.zBase + bank.zVar * (bump - 0.5) * 2 + 0.45 * bank.zVar * swell, 5, bank.zBase + 2 * bank.zVar);
}

const TOP_PROBE_X = Object.freeze([-150, -110, -70, -30, 10, 50, 90, 130]);

/** Per-pixel density of a bank at world x / screen row sy (upstream's `f`, driven by the tiling field). */
function bankDensity(bank, x, sy, uRow, p, seed) {
  const s = seed + bank.salt;
  const u = x / bank.period + bank.cycles * p;
  const v = sy * bank.vScale + 0.1 * Math.sin(TAU * p + bank.index * 1.3);
  const profile = smooth(0, 0.34, uRow) * (1 - smooth(0.78, 1, uRow));
  if (profile <= 0.01) return 0;
  // a cheap closed sine warp instead of a second field lookup: it keeps the fog blobby (and stays periodic,
  // because every sine runs a whole number of cycles across one noise tile and one loop)
  const warp = 0.055 * Math.sin(TAU * 3 * u + TAU * bank.cycles * p + bank.index) + 0.035 * Math.sin(TAU * 7 * u + v * 3.7);
  const n = fieldNoise(s + 11, u, v + warp);
  return (profile * 0.72 + (n - 0.5) * 1.9) * (0.6 + 0.5 * profile);
}

// ---- drawing one world bank --------------------------------------------------------------------

/** Draw one fog bank from its real world band. Every column is anchored to its own projected world points. */
function drawBank(ctx, project, bank, p, seed) {
  const tones = bank.tone.map((index) => RAMP[index]);
  const crestColor = mixHex(RAMP[bank.crest], "#ffffff", 0.12 + 0.08 * bank.index);
  const bottom = project({ x: 0, y: bank.y1, z: 0 }).y;
  const columns = 321; // world x -160..160
  // Per-column projected top screen Y from the real world crest: this is the bank's lit silhouette edge.
  const tops = new Float32Array(columns);
  let minTop = Infinity;
  for (let c = 0; c < columns; c += 1) {
    const top = project({ x: -160 + c, y: bank.y0, z: bankTopZ(bank, -160 + c, p, seed) }).y;
    tops[c] = top;
    if (top < minTop) minTop = top;
  }
  // Two previous rows of density per body column, exactly like upstream's `prev1` / `prev2` crest test.
  // The body is sampled every 2 design px (fog is a soft field; the crest below still gets a pixel per column),
  // which halves the per-frame shader cost while keeping every emitted run on whole design pixels.
  const bodyColumns = 161;
  let prev1 = new Float32Array(bodyColumns);
  let prev2 = new Float32Array(bodyColumns);
  const rowFrom = Math.ceil(minTop);
  const rowTo = Math.floor(bottom);
  // Row-major sweep: within a row, consecutive cells of the same tone are emitted as ONE fillRect run. Fog is a
  // wide translucent field, so run grouping is the difference between a five-digit and a four-digit fill count.
  for (let sy = rowFrom; sy <= rowTo; sy += 1) {
    let run = null;
    for (let bc = 0; bc < bodyColumns; bc += 1) {
      const c = bc * 2;
      const x = -160 + c;
      const top = tops[c];
      let cls = 0; // 0 nothing, 1 thin, 2 body, 3 dense, 4 lit crest
      let f = 0;
      if (sy >= top) {
        const span = bottom - top;
        const uRow = span > 0 ? (sy - top) / span : 0;
        f = bankDensity(bank, x, sy, uRow, p, seed);
        if (f > THIN) {
          const solid = f > DENSE ? 2 : f > BODY ? 1 : 0;
          const above = prev2[bc];
          const th = bayer(160 + x, sy) * BAND_DITHER;
          const band = f > DENSE + th ? 2 : f > BODY + th ? 1 : 0;
          cls = solid >= bank.crestFrom && above < THRESHOLDS[solid] ? 4 : band + 1;
        }
      }
      prev2[bc] = prev1[bc];
      prev1[bc] = f;
      if (run && run.cls === cls) {
        run.to = bc;
        continue;
      }
      if (run) emitRun(ctx, run, sy, tones, crestColor, bank);
      run = cls === 0 ? null : { cls, from: bc, to: bc };
    }
    if (run) emitRun(ctx, run, sy, tones, crestColor, bank);
  }
  // The lit crest is drawn last, one pixel per column, at the column's own projected world top
  // project({x, yBack, zTop(x)}). That makes the moonlit ridge line an exact function of real world points
  // (the acceptance suite re-derives it), and keeps the silhouette crisp even where the dither is sparse.
  for (let c = 0; c < columns; c += 1) {
    const top = tops[c];
    if (!(top >= 0 && top < 180)) continue;
    px(ctx, c, top, crestColor, Math.min(1, bank.alpha * 1.15)); // screen x = 160 + (-160 + c) = c
  }
}

function emitRun(ctx, run, sy, tones, crestColor, bank) {
  const alpha = run.cls === 4 ? bank.alpha * 0.95 : bank.alpha * (0.55 + 0.25 * (run.cls - 1));
  const color = run.cls === 4 ? crestColor : tones[run.cls - 1];
  // body columns are 2 design px apart, so one run covers 2 px per column and starts at screen x = 2*from
  rect(ctx, run.from * 2, sy, (run.to - run.from + 1) * 2, 1, color, alpha);
}

// ---- foreground thin mist streaks (screen layer) -----------------------------------------------

// thin streaks of mist sliding by faster than the banks, in front of everything (upstream's front streaks,
// lifted to a screen-space near layer). Whole cycles per loop, so the wrap is exact.
const STREAKS = Object.freeze([
  Object.freeze({ y: 84, cycles: 2, len: 100, amp: 3, alpha: 0.1, color: 5, salt: 1 }),
  Object.freeze({ y: 106, cycles: 1, len: 150, amp: 3.5, alpha: 0.14, color: 4, salt: 5 }),
  Object.freeze({ y: 130, cycles: 2, len: 120, amp: 4, alpha: 0.18, color: 5, salt: 9 }),
  Object.freeze({ y: 152, cycles: 1, len: 180, amp: 5, alpha: 0.12, color: 4, salt: 13 }),
]);
const STREAK_SPAN = 320;
const STREAK_MARGIN = 12;

function drawStreaks(ctx, p, seed) {
  const base = seed + 57;
  for (let i = 0; i < STREAKS.length; i += 1) {
    const streak = STREAKS[i];
    const offset = rand(base, i, 3) * (STREAK_SPAN + streak.len);
    const travel = mod(offset + p * streak.cycles * (STREAK_SPAN + streak.len), STREAK_SPAN + streak.len);
    const start = -streak.len + travel;
    for (let k = 0; k < streak.len; k += 1) {
      const x = start + k;
      if (x < -STREAK_MARGIN || x > STREAK_SPAN + STREAK_MARGIN) continue;
      const taper = Math.sin((Math.PI * k) / streak.len);
      if (taper <= 0.06) continue;
      const X = Math.round(x);
      const y = streak.y + Math.sin(x * 0.03 + TAU * streak.cycles * p * 2 + i * 1.7) * streak.amp;
      const Y = Math.round(y);
      if (bayer(X, Y) > 0.42) continue; // thin, broken wisps rather than solid lines
      const a = streak.alpha * taper;
      if (a <= 0.015) continue;
      px(ctx, X, Y, RAMP[streak.color], a);
      if (bayer(X + 2, Y + 1) < 0.35) px(ctx, X, Y + 1, RAMP[streak.color - 1], a * 0.6);
    }
  }
}

// ---- sample contract ---------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + 12))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const phase = loopPhase(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const items = [];
  for (const bank of BANKS) {
    // the item's ground point is the back edge of its world band: that is what the scene sorts by
    items.push({
      id: bank.id,
      layer: "world",
      groundPoint: { x: 0, y: bank.y0 },
      draw(ctx, project) {
        drawBank(ctx, project, bank, phase, seed);
      },
    });
  }
  items.push({
    id: "fog-front-streaks",
    layer: "screen",
    draw(ctx) {
      drawStreaks(ctx, phase, seed);
    },
  });
  return items;
}

/** Side-view original player (vendored pixelfx fog, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg, // "sky", the original night backdrop
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

function bankState(bank, t, seed, project) {
  const p = loopPhase(t);
  const tops = TOP_PROBE_X.map((x) => bankTopZ(bank, x, p, seed));
  const zTopMean = tops.reduce((sum, value) => sum + value, 0) / tops.length;
  const groundPoint = { x: 0, y: bank.y0 };
  const info = {
    id: bank.id,
    index: bank.index,
    y0: bank.y0,
    y1: bank.y1,
    yRange: [bank.y0, bank.y1],
    groundPoint,
    zTopMean,
    zTopMin: Math.min(...tops),
    zTopMax: Math.max(...tops),
    topScreen: project({ x: 0, y: bank.y0, z: bankTopZ(bank, 0, p, seed) }),
    bottomScreen: project({ x: 0, y: bank.y1, z: 0 }),
    sortY: project(groundPoint).y,
    period: bank.period,
    cycles: bank.cycles,
    driftPerLoop: bank.period * bank.cycles,
    alpha: bank.alpha,
    tones: bank.tone.map((index) => RAMP[index]),
    crestColor: mixHex(RAMP[bank.crest], "#ffffff", 0.12 + 0.08 * bank.index),
  };
  info.topScreenY = info.topScreen.y;
  info.bottomScreenY = info.bottomScreen.y;
  return info;
}

export const debug = Object.freeze({
  palette: RAMP,
  steps: STEPS,
  stepsPerLoop: STEPS,
  loopPhase,
  banks: BANKS,
  thresholds: THRESHOLDS,
  fieldSize: Object.freeze({ width: FIELD_W, height: FIELD_H }),
  /** Baked-field sample; the field always tiles, so noiseAt(seed, u + 1, v) === noiseAt(seed, u, v). */
  noiseAt(seed, u, v) {
    return fieldNoise(sanitizeSeed(seed, defaultSeed), u, v);
  },
  /** World top height of one bank at world x. */
  bankTopZ(bankIndex, x, t, options = {}) {
    const bank = BANKS[bankIndex];
    if (!bank) throw new Error(`fog: no bank ${bankIndex}`);
    return bankTopZ(bank, x, loopPhase(t), sanitizeSeed(options.seed, defaultSeed));
  },
  /** World point + projected screen point of one bank's lit crest at world x. */
  bankTopAt(bankIndex, x, t, options = {}) {
    const bank = BANKS[bankIndex];
    if (!bank) throw new Error(`fog: no bank ${bankIndex}`);
    const project = options.project;
    if (typeof project !== "function") throw new Error("fog.debug.bankTopAt: options.project is required");
    const z = bankTopZ(bank, x, loopPhase(t), sanitizeSeed(options.seed, defaultSeed));
    const world = { x, y: bank.y0, z };
    return { world, z, ground: { x, y: bank.y0 }, screen: project(world) };
  },
  /** Per-bank geometry/state for one frame (world bands, sort positions, drift, live crest heights). */
  bankStates(t, options = {}) {
    const project = options.project;
    if (typeof project !== "function") throw new Error("fog.debug.bankStates: options.project is required");
    const seed = sanitizeSeed(options.seed, defaultSeed);
    return BANKS.map((bank) => bankState(bank, t, seed, project));
  },
  /** One frame of foreground mist streaks (debug only: their screen extents and speeds). */
  streaksAt(t) {
    const p = loopPhase(t);
    return STREAKS.map((streak, i) => ({
      index: i,
      cycles: streak.cycles,
      alpha: streak.alpha,
      len: streak.len,
      y: streak.y,
      start: -streak.len + mod(rand(sanitizeSeed(defaultSeed, defaultSeed) + 57, i, 3) * 440 + p * streak.cycles * 440, 440),
    }));
  },
  timeline: Object.freeze({ duration, loop, steps: STEPS, stepsPerLoop: STEPS }),
});