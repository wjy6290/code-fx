// G10 / S1 — transitions/* screen-compat cases (keep upstream UID, no new oblique card).
//
// Each transition is a `screenMeta` full-frame effect (320x180, origin [0,0], bg "sky") that inks/uncovers the
// screen. Played with background "none" the un-inked area is transparent, so the original frame is composited
// over the real oblique scene; the ink hides the scene, the uncovered/gap area shows it.
import * as blinds from "../../../samples/vendor/pixelfx/src/fx/transitions/blinds.js";
import * as burnAway from "../../../samples/vendor/pixelfx/src/fx/transitions/burn-away.js";
import * as crtOff from "../../../samples/vendor/pixelfx/src/fx/transitions/crt-off.js";
import * as diamondWipe from "../../../samples/vendor/pixelfx/src/fx/transitions/diamond-wipe.js";
import * as glitchWipe from "../../../samples/vendor/pixelfx/src/fx/transitions/glitch-wipe.js";
import * as pixelDissolve from "../../../samples/vendor/pixelfx/src/fx/transitions/pixel-dissolve.js";
import * as shatterWipe from "../../../samples/vendor/pixelfx/src/fx/transitions/shatter-wipe.js";
import * as slashWipe from "../../../samples/vendor/pixelfx/src/fx/transitions/slash-wipe.js";
import * as starIris from "../../../samples/vendor/pixelfx/src/fx/transitions/star-iris.js";
import { defineCase, phaseTable } from "../define.mjs";

const D = blinds.meta.duration; // 2.0 s

// Upstream constants (blinds.js:14): N=12 slats, SH=H/N rows each; shutters turn shut from SHUT0 with STEP
// between slats and TURN to turn; they open again from OPEN0 with OSTEP/OTURN; the whole effect fades out
// between FADE0 and FADE1. `closedAt` is the moment the last slat has finished turning shut:
//   SHUT0 + (N-1)*STEP + TURN = 0.08 + 11*0.038 + 0.42 = 0.918 s
const N = 12;
const SHUT0 = 0.08;
const OPEN0 = 1.02;
const STEP = 0.038;
const TURN = 0.42;
const OSTEP = 0.03;
const OTURN = 0.4;
const FADE0 = 1.72;
const FADE1 = 1.94;
const closedAt = SHUT0 + (N - 1) * STEP + TURN;
const openedAt = OPEN0 + (N - 1) * OSTEP + OTURN;
const INK = [11, 10, 16]; // the effect's own options.color "#0b0a10"

const isInk = (pixel) => pixel.r === INK[0] && pixel.g === INK[1] && pixel.b === INK[2];

// ---------------------------------------------------------------------------------------------
// Shared image measurements for the per-case `assertExtra` structural checks (pure, deterministic)
// ---------------------------------------------------------------------------------------------

const alphaAt = (image, x, y) => image.data[(y * image.width + x) * 4 + 3];

/** Opaque pixel counters split by "is the effect's own ink" (settled cover) vs a lit/painted pixel. */
function inkSplit(image) {
  let ink = 0;
  let nonInk = 0;
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 250) continue;
    if (data[i] === INK[0] && data[i + 1] === INK[1] && data[i + 2] === INK[2]) ink += 1;
    else nonInk += 1;
  }
  return { ink, nonInk, opaque: ink + nonInk };
}

/** Number of contiguous opaque runs in the whole frame (a smooth wipe has ~one run per row). */
function opaqueRuns(image) {
  let runs = 0;
  for (let y = 0; y < image.height; y += 1) {
    let open = false;
    for (let x = 0; x < image.width; x += 1) {
      const on = alphaAt(image, x, y) >= 250;
      if (on && !open) runs += 1;
      open = on;
    }
  }
  return runs;
}

/** Rows with at least one opaque run of `minRun` pixels (torn full-width bands). */
function rowsWithLongOpaqueRun(image, minRun) {
  let rows = 0;
  for (let y = 0; y < image.height; y += 1) {
    let run = 0;
    let longest = 0;
    for (let x = 0; x < image.width; x += 1) {
      if (alphaAt(image, x, y) >= 250) {
        run += 1;
        if (run > longest) longest = run;
      } else run = 0;
    }
    if (longest >= minRun) rows += 1;
  }
  return rows;
}

/** Opaque pixel count in one column (the CRT dark bars close on the picture from above and below). */
function opaqueRowsInColumn(image, x) {
  let rows = 0;
  for (let y = 0; y < image.height; y += 1) if (alphaAt(image, x, y) >= 250) rows += 1;
  return rows;
}

/** Mean of the opaque pixel positions. */
function opaqueCentroid(image) {
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let y = 0; y < image.height; y += 1)
    for (let x = 0; x < image.width; x += 1)
      if (alphaAt(image, x, y) >= 250) {
        n += 1;
        sx += x;
        sy += y;
      }
  return { n, x: n ? sx / n : 0, y: n ? sy / n : 0 };
}

/** Opaque pixels whose r+g+b exceeds `threshold` (white-hot lines, cracks, lit edges). */
function brightPixels(image, threshold = 500) {
  const out = [];
  for (let y = 0; y < image.height; y += 1)
    for (let x = 0; x < image.width; x += 1) {
      const i = (y * image.width + x) * 4;
      if (image.data[i + 3] >= 250 && image.data[i] + image.data[i + 1] + image.data[i + 2] > threshold) out.push({ x, y });
    }
  return out;
}

/** Bright-pixel x centroid of one row (the second cut of slash-wipe is a straight smear). */
function brightRowCentroidX(image, y) {
  let sum = 0;
  let n = 0;
  for (let x = 0; x < image.width; x += 1) {
    const i = (y * image.width + x) * 4;
    if (image.data[i] + image.data[i + 1] + image.data[i + 2] > 500) {
      sum += x;
      n += 1;
    }
  }
  return { x: n ? sum / n : NaN, n };
}

/** Rightmost opaque pixel of a row (the blade edge is the upstream SL diagonal). */
function lastOpaqueInRow(image, y) {
  let last = -1;
  for (let x = 0; x < image.width; x += 1) if (alphaAt(image, x, y) >= 250) last = x;
  return last;
}

/** Hot (red channel >= threshold) opaque pixels inside the centre box vs the border (burn-away char). */
function hotSplit(image, box = [80, 240, 40, 140], threshold = 60) {
  let centre = 0;
  let border = 0;
  for (let y = 0; y < image.height; y += 1)
    for (let x = 0; x < image.width; x += 1) {
      const i = (y * image.width + x) * 4;
      if (image.data[i + 3] < 250 || image.data[i] < threshold) continue;
      if (x >= box[0] && x < box[1] && y >= box[2] && y < box[3]) centre += 1;
      else border += 1;
    }
  return { centre, border, total: centre + border };
}

/** Fully opaque grid cells of side s (pixel-dissolve paints aligned 5/10/20 px blocks). */
function blockCells(image, size) {
  let count = 0;
  for (let y = 0; y + size <= image.height; y += size)
    for (let x = 0; x + size <= image.width; x += size) {
      let full = true;
      for (let yy = 0; yy < size && full; yy += 1) for (let xx = 0; xx < size; xx += 1) if (alphaAt(image, x + xx, y + yy) < 250) { full = false; break; }
      if (full) count += 1;
    }
  return count;
}

/** Count pixels of one exact RGB value (palette evidence: glitch RGB ghosts, star-iris gold). */
function countColour(image, r, g, b) {
  let count = 0;
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) if (data[i] === r && data[i + 1] === g && data[i + 2] === b) count += 1;
  return count;
}

/**
 * Ring analysis around (fx, fy): transparent fraction and transparent arcs (gaps of one or two samples are
 * merged so a stray mote never splits a star point). Used for the five-point star-iris hole.
 */
function ringStats(image, fx, fy, radius) {
  const samples = [];
  for (let deg = 0; deg < 360; deg += 1) {
    const angle = (deg * Math.PI) / 180;
    const x = Math.round(fx + Math.cos(angle) * radius);
    const y = Math.round(fy + Math.sin(angle) * radius);
    samples.push(x >= 0 && y >= 0 && x < image.width && y < image.height ? alphaAt(image, x, y) <= 8 : false);
  }
  const transparent = samples.filter(Boolean).length;
  const start = samples.indexOf(false);
  if (start < 0) return { transparent, fraction: 1, arcs: 1, arcDeg: [360] };
  const seq = samples.slice(start).concat(samples.slice(0, start));
  const arcs = [];
  let current = 0;
  let gap = 0;
  for (const sample of seq) {
    if (sample) {
      if (gap > 0 && current > 0 && gap <= 2 && arcs.length) current += gap;
      else if (gap > 2) {
        arcs.push(current);
        current = 0;
      }
      current += 1;
      gap = 0;
    } else if (current > 0) gap += 1;
    else gap = 0;
  }
  if (current > 0) arcs.push(current);
  return { transparent, fraction: transparent / 360, arcs: arcs.length, arcDeg: arcs };
}

// Derived bounds for the two simulations (documented in the case records).
// shatter-wipe.js:15 BOUNCES: v = GP*LAND*REST, T_k = 2*v*REST^k/GP = 2*LAND*REST^(k+1), so the pane settles at
// LAND + 2*LAND*REST*(1 + REST + REST^2) = 1.0087 s. All shards break by BREAK + hypot(W,H)/WAVE (the impact is
// inside the screen, so this is an upper bound): 1.62 + 366.9/520 = 2.3256 s.
const SH_LAND = 0.55;
const SH_REST = 0.3;
const SH_CRACK = 1.32;
const SH_BREAK = 1.62;
const SH_WAVE = 520;
const SH_BOUNCE_END = SH_LAND + 2 * SH_LAND * SH_REST * (1 + SH_REST + SH_REST ** 2);
const SH_SPREAD = SH_BREAK + Math.hypot(320, 180) / SH_WAVE;
// slash-wipe.js:19-21: the blade sweeps during T0..T0+SWEEP, the second cut lands at CUT, the cover slips at
// SLIP = CUT+0.12 and the two halves start flying apart at SPLIT = CUT+CSW+CHOLD+CTRAIL.
const SL_T0 = 0.06;
const SL_SWEEP = 0.62;
const SL_CUT = 0.84;
const SL_SLIP = SL_CUT + 0.12;
const SL_SPLIT = SL_CUT + 0.07 + 0.05 + 0.12;
const SL_SWEEP_END = SL_T0 + SL_SWEEP;

export const cases = [
  defineCase({
    uid: "pixelfx:transitions/blinds",
    group: "transitions",
    module: blinds,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/transitions/blinds.js",
    referencePath: "references/pixelfx/src/fx/transitions/blinds.js",
    seed: 1,
    keyTimes: [
      { t: 0, label: "start: edge-on slats, dust in the light" },
      { t: SHUT0, label: "shutters begin tilting shut" },
      { t: closedAt, label: "all 12 slats turned shut (fully inked)" },
      { t: OPEN0, label: "slats begin tilting open again" },
      { t: openedAt, label: "all slats open" },
      { t: FADE1, label: "fade complete (overlay cleared)" },
    ],
    timings: Object.freeze({ duration: D, slats: N, shut0: SHUT0, open0: OPEN0, step: STEP, turn: TURN, ostep: OSTEP, oturn: OTURN, fade0: FADE0, fade1: FADE1, closedAt, openedAt }),
    sourceConstants: [
      { key: "N", value: N },
      { key: "SHUT0", value: SHUT0 },
      { key: "OPEN0", value: OPEN0 },
      { key: "STEP", value: STEP },
      { key: "TURN", value: TURN },
      { key: "OSTEP", value: OSTEP },
      { key: "OTURN", value: OTURN },
      { key: "FADE0", value: FADE0 },
      { key: "FADE1", value: FADE1 },
    ],
    phases: phaseTable(D, [
      ["settle", SHUT0],
      ["shutters-close", closedAt],
      ["hold-closed", OPEN0],
      ["uncover", openedAt],
      ["fade-out", FADE1],
    ]),
    record: {
      category: "transitions",
      tags: ["blinds", "slats", "light", "wipe"],
      derivation: "closedAt = SHUT0 + (N-1)*STEP + TURN; openedAt = OPEN0 + (N-1)*OSTEP + OTURN",
      evidence: "slat rows are opaque, the lit gaps between them are translucent light (scene shows through at 1-alpha)",
    },
    expectations: [
      {
        t: 0,
        label: "start: overlay empty, scene untouched",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        probes: [
          { x: 8, y: 8, alpha: [0, 0] },
          { x: 160, y: 90, alpha: [0, 0] },
        ],
        composite: { exactSceneRatio: [0.999, 1] },
      },
      {
        t: 0.2,
        label: "shutters closing: slat rows inked, the middle gap still open",
        coverage: { opaqueRatio: [0.26, 0.29], translucentRatio: [0.03, 0.05] },
        probes: [
          { x: 160, y: 18, alpha: [250, 255] },
          { x: 160, y: 90, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.26, 0.29], sceneVisibleRatio: [0.66, 0.70] },
      },
      {
        t: 0.5,
        label: "shutters nearly closed: ink covers most of the screen, gaps glow",
        coverage: { opaqueRatio: [0.86, 0.90], translucentRatio: [0.04, 0.05] },
        probes: [
          { x: 160, y: 18, alpha: [250, 255] },
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 160, y: 162, alpha: [55, 90] },
        ],
        composite: { hiddenRatio: [0.86, 0.90], sceneVisibleRatio: [0.06, 0.09] },
      },
      {
        t: closedAt,
        label: "all slats shut: fully inked screen, no scene visible",
        coverage: { opaqueRatio: [1, 1], translucentRatio: [0, 0] },
        probes: [
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 311, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: OPEN0,
        label: "hold-closed ends: still fully inked at OPEN0 (slats start opening)",
        coverage: { opaqueRatio: [1, 1] },
        composite: { hiddenRatio: [1, 1], sceneVisibleRatio: [0, 0] },
      },
      {
        t: 1.4,
        label: "uncovering: top rows open (scene visible), bottom slats still shut",
        coverage: { opaqueRatio: [0.55, 0.60], translucentRatio: [0.08, 0.11] },
        probes: [
          { x: 160, y: 18, alpha: [0, 0] },
          { x: 160, y: 162, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.55, 0.60] },
      },
      {
        t: 1.8,
        label: "fade-out: only a few edge rows left",
        coverage: { opaqueRatio: [0.06, 0.075], translucentRatio: [0, 0] },
        composite: { sceneVisibleRatio: [0.92, 0.94] },
      },
      {
        t: 1.99,
        label: "end: overlay cleared before duration (fade complete)",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [0.999, 1] },
      },
    ],
    assertExtra(h, env) {
      // Slats close progressively and open progressively (direction of travel, not just endpoints).
      const coverTimes = [0.1, 0.2, 0.35, 0.5, 0.7];
      const cover = coverTimes.map((t) => env.render(t).bundle.alpha.opaqueRatio);
      h.check(cover.every((value, index) => index === 0 || value > cover[index - 1] + 0.03), `blinds: slat coverage rises monotonically while closing (${cover.map((value) => `${(value * 100).toFixed(0)}%`).join(" -> ")})`);
      const openTimes = [1.3, 1.4, 1.5, 1.6, 1.8];
      const open = openTimes.map((t) => env.render(t).bundle.alpha.opaqueRatio);
      h.check(open.every((value, index) => index === 0 || value < open[index - 1]), `blinds: slat coverage falls monotonically while opening (${open.map((value) => `${(value * 100).toFixed(0)}%`).join(" -> ")})`);
      // The middle gap is open at t=0.2 and inked shut at t=0.5 (upstream slat geometry, not a global fade).
      const gapEarly = env.compat.probe(env.render(0.2).bundle.placed, 160, 90);
      const gapLate = env.compat.probe(env.render(0.5).bundle.placed, 160, 90);
      h.check(gapEarly.a === 0, `blinds: the middle slat gap is still open at t=0.2s (alpha ${gapEarly.a})`);
      h.check(gapLate.a >= 250 && isInk(gapLate), `blinds: the same gap is inked shut at t=0.5s (alpha ${gapLate.a}, rgb ${gapLate.r},${gapLate.g},${gapLate.b} = upstream ink #0b0a10)`);
      // A lit gap keeps the scene visible through the light (partial alpha, not opaque ink).
      const gapGlow = env.compat.probe(env.render(0.5).bundle.placed, 160, 162);
      h.check(gapGlow.a > 8 && gapGlow.a < 250, `blinds: the lit gap under the last slat is translucent light at t=0.5s (alpha ${gapGlow.a}/255, scene shows through at ${(env.compat.sceneWeightAt(gapGlow.a) * 100).toFixed(0)}%)`);
      // Opening at t=1.4 shows the warm light through the gap, not ink.
      const openingCenter = env.compat.probe(env.render(1.4).bundle.placed, 160, 90);
      h.check(openingCenter.a >= 250 && !isInk(openingCenter), `blinds: at t=1.4s the centre is lit (rgb ${openingCenter.r},${openingCenter.g},${openingCenter.b}, not ink) as the slats tilt open`);
    },
  }),
  defineCase({
    uid: "pixelfx:transitions/burn-away",
    group: "transitions",
    module: burnAway,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/transitions/burn-away.js",
    referencePath: "references/pixelfx/src/fx/transitions/burn-away.js",
    seed: burnAway.meta.options.seed, // 3
    // burn-away.js:14: CLOSE (last of the picture gone), COVER (black fully sealed), SMOULDER (char cracks),
    // POP (hole bursts open at the heart), OPEN (cover fully burned away), SC/HALO/POOL (field sizes).
    // burn-away.js:6: duration 3 s. Bounds: the burn front stops at COVER; the hole opens between POP and OPEN.
    keyTimes: [
      { t: 0, label: "start: fire already lights the screen edges" },
      { t: 0.6, label: "fire eats inward from the edges, centre still clear" },
      { t: 1.18, label: "close: last of the picture burns in, cover fully opaque" },
      { t: 1.35, label: "cover sealed to the effect's ink" },
      { t: 1.7, label: "smoulder: char cracks glow in the middle" },
      { t: 1.8, label: "pop: the hole bursts open at the heart" },
      { t: 2.62, label: "open: cover fully burned away" },
      { t: 2.9, label: "last embers die out" },
      { t: 3, label: "end: overlay cleared at the effect duration" },
    ],
    timings: Object.freeze({ duration: 3, close: 1.18, cover: 1.35, smoulder: 1.5, pop: 1.8, open: 2.62, fieldScale: 90, halo: 24, pool: 48 }),
    sourceConstants: [
      { key: "CLOSE", value: 1.18 },
      { key: "COVER", value: 1.35 },
      { key: "SMOULDER", value: 1.5 },
      { key: "POP", value: 1.8 },
      { key: "OPEN", value: 2.62 },
      { key: "SC", value: 90 },
      { key: "HALO", value: 24 },
      { key: "POOL", value: 48 },
    ],
    phases: phaseTable(3, [
      ["burn-in", 1.18],
      ["seal", 1.35],
      ["hold", 1.5],
      ["smoulder", 1.8],
      ["burn-open", 2.62],
      ["afterglow", 3],
    ]),
    record: {
      category: "transitions",
      tags: ["burn", "fire", "embers", "smoke", "wipe"],
      derivation: "phase bounds are the upstream CLOSE/COVER/SMOULDER/POP/OPEN thresholds; the cover is a plain ink fill between COVER and SMOULDER, the hole field kOut rides from B.lo at POP to B.hi+16 at OPEN",
      evidence: "the in-phase covers edge-first (all corners opaque at t=0.6s while the centre is still clear), then the out-phase opens centre-first (centre translucent at t=2.0s while all four corners stay opaque ink)",
    },
    expectations: [
      {
        t: 0,
        label: "start: no cover, only warm ember light along the edges",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0.0075, 0.0085] },
        probes: [
          { x: 160, y: 90, alpha: [0, 0] },
          { x: 8, y: 8, alpha: [2, 4] },
          { x: 8, y: 171, alpha: [14, 20] },
        ],
        composite: { exactSceneRatio: [0.845, 0.862] },
      },
      {
        t: 0.4,
        label: "burning inward: the edges are painted (hot), the centre is untouched",
        coverage: { opaqueRatio: [0.091, 0.097], translucentRatio: [0.312, 0.319] },
        probes: [
          { x: 160, y: 90, alpha: [0, 0] },
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 311, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.091, 0.097], sceneVisibleRatio: [0.588, 0.596] },
      },
      {
        t: 0.8,
        label: "the picture is nearly gone: thick ember border, last open patch in the middle",
        coverage: { opaqueRatio: [0.770, 0.777], translucentRatio: [0.157, 0.164] },
        probes: [
          { x: 160, y: 90, alpha: [0, 0] },
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 311, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.770, 0.777], sceneVisibleRatio: [0.063, 0.069] },
      },
      {
        t: 1.18,
        label: "close: every pixel inked, the last patch flares white-hot",
        coverage: { opaqueRatio: [1, 1], translucentRatio: [0, 0] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 8, y: 8, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1], sceneVisibleRatio: [0, 0] },
      },
      {
        t: 1.35,
        label: "cover sealed: full-frame ink with embers on top",
        coverage: { opaqueRatio: [1, 1] },
        probes: [
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 311, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: 2.0,
        label: "hole opening: centre burns through while the corners are still covered",
        coverage: { opaqueRatio: [0.598, 0.605], translucentRatio: [0.334, 0.341] },
        probes: [
          { x: 160, y: 90, alpha: [25, 40] },
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 311, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.598, 0.605], sceneVisibleRatio: [0.058, 0.064] },
      },
      {
        t: 2.3,
        label: "uncovering outward: only a ragged burning rim is left",
        coverage: { opaqueRatio: [0.010, 0.013], translucentRatio: [0.152, 0.159] },
        probes: [
          { x: 160, y: 90, alpha: [15, 25] },
          { x: 8, y: 171, alpha: [250, 255] },
        ],
        composite: { sceneVisibleRatio: [0.828, 0.838] },
      },
      {
        t: 2.62,
        label: "open: the cover is gone, a last ember line glows",
        coverage: { opaqueRatio: [0.0005, 0.001], translucentRatio: [0.077, 0.083] },
        probes: [{ x: 160, y: 90, alpha: [0, 0] }],
        composite: { sceneVisibleRatio: [0.915, 0.923] },
      },
      {
        t: 2.8,
        label: "afterglow: sparse embers over the restored picture",
        coverage: { opaqueRatio: [0.0002, 0.0005], translucentRatio: [0.041, 0.047] },
        probes: [{ x: 8, y: 171, alpha: [8, 14] }],
        composite: { sceneVisibleRatio: [0.951, 0.961] },
      },
    ],
    assertExtra(h, env) {
      const render = env.render;
      const placedProbe = (t, x, y) => env.compat.probe(render(t).bundle.placed, x, y);

      // The fire eats the picture from its edges inward (not a global fade): coverage rises and the centre
      // stays clear until the very end of the in-phase.
      const closeTimes = [0.2, 0.4, 0.6, 0.8, 1.0];
      const closeCover = closeTimes.map((t) => render(t).bundle.alpha.opaqueRatio);
      h.check(closeCover.every((value, index) => index === 0 || value > closeCover[index - 1] + 0.02), `burn-away: the burn front advances inward monotonically (${closeCover.map((value) => env.pct(value)).join(" -> ")} opaque)`);
      const edgeFrame = render(0.6).bundle;
      const corners = [[8, 8], [311, 8], [8, 171], [311, 171]].map(([x, y]) => env.compat.probe(edgeFrame.placed, x, y));
      const middleEarly = env.compat.probe(edgeFrame.placed, 160, 90);
      h.check(corners.every((pixel) => pixel.a >= 250) && middleEarly.a === 0, `burn-away: at t=0.6s all four corners are painted while the centre is still clear (corner alphas ${corners.map((pixel) => pixel.a).join(",")}, centre ${middleEarly.a}) — edge-first, not a global fade`);

      // The sealed cover is exactly the upstream ink (#0b0a10) with embers painted over it.
      const sealed = render(1.7).overlay;
      const sealedSplit = inkSplit(sealed);
      h.check(sealedSplit.ink / Math.max(1, sealedSplit.opaque) >= 0.95, `burn-away: the sealed cover is the upstream ink #0b0a10 (${(100 * sealedSplit.ink / Math.max(1, sealedSplit.opaque)).toFixed(1)}% of ${sealedSplit.opaque} opaque px at t=1.7s)`);

      // The smouldering cracks start around the heart of the cover, before the hole bursts open.
      const smoulder = hotSplit(render(1.75).overlay);
      h.check(smoulder.centre >= 200 && smoulder.centre >= 0.85 * smoulder.total, `burn-away: the smouldering cracks glow in the middle of the cover (${smoulder.centre}/${smoulder.total} hot px inside the centre box at t=1.75s)`);

      // After POP the hole opens centre-first: the centre goes translucent while the corners stay sealed.
      const openFrame = render(2.0).bundle;
      const openMiddle = env.compat.probe(openFrame.placed, 160, 90);
      const openCorners = [[8, 8], [311, 8], [8, 171], [311, 171]].map(([x, y]) => env.compat.probe(openFrame.placed, x, y));
      h.check(openCorners.every((pixel) => pixel.a >= 250) && openMiddle.a > 8 && openMiddle.a <= 60, `burn-away: after POP the hole opens from the middle (centre alpha ${openMiddle.a} at t=2.0s while all four corners stay opaque)`);
      const openTimes = [1.9, 2.0, 2.1, 2.2];
      const openCover = openTimes.map((t) => render(t).bundle.alpha.opaqueRatio);
      h.check(openCover.every((value, index) => index === 0 || value < openCover[index - 1]), `burn-away: the uncovered area grows monotonically as the cover burns outward (${openCover.map((value) => env.pct(value)).join(" -> ")} opaque)`);

      // The scene still shows through the char far from the burning line: the overlay is translucent there.
      h.check(placedProbe(2.62, 160, 90).a === 0 && render(2.62).bundle.stats.sceneVisibleRatio > 0.9, "burn-away: at OPEN the picture is restored (centre transparent and >90% of the scene shows through)");
    },
  }),
  defineCase({
    uid: "pixelfx:transitions/crt-off",
    group: "transitions",
    module: crtOff,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/transitions/crt-off.js",
    referencePath: "references/pixelfx/src/fx/transitions/crt-off.js",
    seed: crtOff.meta.options.seed, // 1
    // crt-off.js:17: SQ0/SQ1 squeeze the picture into a line, LN1 the line into a dot, DOT1 the dot fades out,
    // ON0/ON1 switch back on (dot -> line), OPEN1 the picture is restored. crt-off.js:16: the warm-up glow runs
    // from OPEN1+0.02 to OPEN1+0.6 (the 0.02 / 0.6 literals are in draw()).
    keyTimes: [
      { t: 0, label: "start: picture intact, overlay empty" },
      { t: 0.2, label: "squeeze: dark bars close in on the bright strip" },
      { t: 0.34, label: "squeezed to a single white-hot scanline" },
      { t: 0.7, label: "the line has shrunk to a dot" },
      { t: 0.86, label: "dot afterglow gone: black hold" },
      { t: 1.06, label: "switch-on glint at the centre" },
      { t: 1.42, label: "picture restored (overlay cleared)" },
      { t: 1.7, label: "warm-up glow and refresh band over the picture" },
      { t: 2, label: "end: overlay cleared at the effect duration" },
    ],
    timings: Object.freeze({ duration: 2, sq0: 0.06, sq1: 0.34, ln1: 0.56, dot1: 0.86, on0: 1.06, on1: 1.16, open1: 1.42, warmupStart: 1.44, warmupEnd: 2.02 }),
    sourceConstants: [
      { key: "SQ0", value: 0.06 },
      { key: "SQ1", value: 0.34 },
      { key: "LN1", value: 0.56 },
      { key: "DOT1", value: 0.86 },
      { key: "ON0", value: 1.06 },
      { key: "ON1", value: 1.16 },
      { key: "OPEN1", value: 1.42 },
      { key: "YC", expr: "H / 2" },
      { key: "XC", expr: "W / 2" },
    ],
    phases: phaseTable(2, [
      ["standby", 0.06],
      ["squeeze", 0.34],
      ["line-to-dot", 0.56],
      ["dot", 1.06],
      ["dot-to-line", 1.16],
      ["reopen", 1.42],
      ["warm-up", 2],
    ]),
    record: {
      category: "transitions",
      tags: ["crt", "tv", "retro", "scanline", "wipe"],
      derivation: "phase bounds are SQ0/SQ1/LN1/ON0/ON1/OPEN1; the dot hold spans LN1..ON0 (DOT1 is the fade inside it); the warm-up glow runs OPEN1+0.02 .. OPEN1+0.6",
      evidence: "the dark ink bars grow down/up around the mid-row (opaque rows in column x=8: 0 -> 22 -> 114 -> 180), collapse to a white-hot scanline on the mid-row, hold as a dot at (160,90), then reopen; the warm-up band adds a translucent light over the whole frame",
    },
    expectations: [
      {
        t: 0,
        label: "start: picture intact, overlay empty",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        probes: [
          { x: 160, y: 90, alpha: [0, 0] },
          { x: 8, y: 8, alpha: [0, 0] },
        ],
        composite: { exactSceneRatio: [1, 1] },
      },
      {
        t: 0.2,
        label: "squeeze: ink bars top and bottom, bright squeezed strip in the middle",
        coverage: { opaqueRatio: [0.120, 0.125], translucentRatio: [0.054, 0.058] },
        probes: [
          { x: 160, y: 4, alpha: [250, 255] },
          { x: 160, y: 20, alpha: [0, 2] },
          { x: 160, y: 176, alpha: [250, 255] },
          { x: 8, y: 8, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.118, 0.127], sceneVisibleRatio: [0.815, 0.828] },
      },
      {
        t: 0.5,
        label: "squeezed to a white-hot line on the mid-row (99.7% opaque)",
        coverage: { opaqueRatio: [0.996, 1], translucentRatio: [0, 0.0003] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 160, y: 4, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.996, 1] },
      },
      {
        t: 0.7,
        label: "dot: the whole screen is ink except a white dot at the centre",
        coverage: { opaqueRatio: [1, 1] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 160, y: 20, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: 0.86,
        label: "dot afterglow gone: pure ink hold at DOT1",
        coverage: { opaqueRatio: [1, 1], translucentRatio: [0, 0] },
        probes: [{ x: 160, y: 90, alpha: [250, 255] }],
        composite: { hiddenRatio: [1, 1], sceneVisibleRatio: [0, 0] },
      },
      {
        t: 1.2,
        label: "switching on: the strip reopens, ink still above and below",
        coverage: { opaqueRatio: [0.609, 0.613], translucentRatio: [0.387, 0.390] },
        probes: [
          { x: 160, y: 90, alpha: [35, 50] },
          { x: 160, y: 20, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.609, 0.613] },
      },
      {
        t: 1.3,
        label: "almost open: thin dark bars remain at the very top and bottom",
        coverage: { opaqueRatio: [0.098, 0.102], translucentRatio: [0.054, 0.058] },
        probes: [
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 160, y: 90, alpha: [0, 3] },
        ],
        composite: { hiddenRatio: [0.098, 0.102], sceneVisibleRatio: [0.840, 0.848] },
      },
      {
        t: 1.42,
        label: "picture restored: overlay cleared exactly at OPEN1",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [1, 1] },
      },
      {
        t: 1.5,
        label: "warm-up glow: every pixel is a translucent light over the picture",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [1, 1] },
        probes: [
          { x: 160, y: 90, alpha: [33, 45] },
          { x: 8, y: 8, alpha: [78, 94] },
        ],
        composite: { partialRatio: [1, 1], hiddenRatio: [0, 0] },
      },
      {
        t: 1.9,
        label: "warm-up fading: only a trace of light is left",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0.035, 0.043] },
        composite: { sceneVisibleRatio: [0.955, 0.967] },
      },
    ],
    assertExtra(h, env) {
      const render = env.render;
      // The dark bars close the picture from above and below, then reopen it: the opaque row count in an edge
      // column is 0 -> 22 -> 114 -> 180 while squeezing and 180 -> 110 -> 18 -> 0 while reopening.
      const squeezeTimes = [0.1, 0.2, 0.3, 0.5];
      const squeeze = squeezeTimes.map((t) => opaqueRowsInColumn(render(t).overlay, 8));
      h.check(squeeze.every((rows, index) => index === 0 || rows > squeeze[index - 1]), `crt-off: the dark bars close in from above and below (opaque rows in column x=8: ${squeeze.map((rows, index) => `${squeezeTimes[index]}s:${rows}`).join(" -> ")})`);
      const openTimes = [1.16, 1.2, 1.3, 1.4];
      const reopen = openTimes.map((t) => opaqueRowsInColumn(render(t).overlay, 8));
      h.check(reopen.every((rows, index) => index === 0 || rows < reopen[index - 1]), `crt-off: the picture reopens from the centre outward (opaque rows in column x=8: ${reopen.map((rows, index) => `${openTimes[index]}s:${rows}`).join(" -> ")})`);

      // The squeezed picture is one white-hot horizontal scanline on the mid-row: all bright pixels sit in a
      // thin band around y=90 and the lightest of them are pure white.
      const line = render(0.5).overlay;
      const lit = [];
      const white = [];
      for (let y = 0; y < line.height; y += 1)
        for (let x = 0; x < line.width; x += 1) {
          const i = (y * line.width + x) * 4;
          if (line.data[i + 3] < 250) continue;
          if (line.data[i] === 255 && line.data[i + 1] === 255 && line.data[i + 2] === 255) white.push({ x, y });
          if (line.data[i] + line.data[i + 1] + line.data[i + 2] > 380) lit.push({ x, y });
        }
      const litRows = lit.map((pixel) => pixel.y);
      const whiteRows = white.map((pixel) => pixel.y);
      const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
      h.check(lit.length >= 300 && Math.max(...litRows) - Math.min(...litRows) <= 20 && Math.abs(mean(litRows) - 90) <= 6, `crt-off: the squeezed picture is a single bright scanline on the mid-row (${lit.length} lit px spanning rows ${Math.min(...litRows)}..${Math.max(...litRows)}, mean row ${mean(litRows).toFixed(1)})`);
      h.check(white.length >= 80 && Math.max(...whiteRows) - Math.min(...whiteRows) <= 8 && Math.abs(mean(whiteRows) - 90) <= 5, `crt-off: its white-hot core is horizontal (${white.length} pure-white px on rows ${Math.min(...whiteRows)}..${Math.max(...whiteRows)})`);

      // Dot stage: everything except a small bright blob at the centre is plain ink.
      const dot = render(0.7).overlay;
      const dotSplit = inkSplit(dot);
      let outside = 0;
      for (let y = 0; y < dot.height; y += 1)
        for (let x = 0; x < dot.width; x += 1) {
          const i = (y * dot.width + x) * 4;
          if (dot.data[i + 3] < 250) continue;
          if (dot.data[i] === INK[0] && dot.data[i + 1] === INK[1] && dot.data[i + 2] === INK[2]) continue;
          if (Math.abs(x - 160) > 50 || Math.abs(y - 90) > 50) outside += 1;
        }
      h.check(dotSplit.nonInk <= 1200 && outside === 0, `crt-off: the line has shrunk to a dot at the centre (only ${dotSplit.nonInk} non-ink px, none outside a 50 px radius of (160,90))`);

      // Warm-up: the refresh band rolls down the frame (argmax row of the per-row mean alpha moves down).
      const rowMeanAlpha = (t) => {
        const image = render(t).overlay;
        const means = [];
        for (let y = 0; y < image.height; y += 1) {
          let sum = 0;
          for (let x = 0; x < image.width; x += 1) sum += alphaAt(image, x, y);
          means.push(sum / image.width);
        }
        return means.indexOf(Math.max(...means));
      };
      const bandEarly = rowMeanAlpha(1.5);
      const bandLate = rowMeanAlpha(1.7);
      h.check(bandEarly <= 40 && bandLate >= 55 && bandLate > bandEarly + 25, `crt-off: the warm-up refresh band rolls down the frame (brightest row ${bandEarly} at t=1.5s -> ${bandLate} at t=1.7s)`);
      h.check(render(1.5).bundle.alpha.opaque === 0 && render(1.5).bundle.alpha.translucent === 320 * 180, "crt-off: the warm-up glow is light-only (every pixel translucent, no opaque cover)");
    },
  }),
  defineCase({
    uid: "pixelfx:transitions/diamond-wipe",
    group: "transitions",
    module: diamondWipe,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/transitions/diamond-wipe.js",
    referencePath: "references/pixelfx/src/fx/transitions/diamond-wipe.js",
    seed: diamondWipe.meta.options.seed, // 1
    // diamond-wipe.js:15: S=32 px lattice cells, HD=S/2+1 the half-diagonal, GROW=0.24 s per diamond swell;
    // the wave runs in over IN0..IN1 and back out over OUT0..OUT1 (each diamond shifted by its
    // u=(cx+0.45cy)/(W+0.45H) position and a small per-cell jitter of 0.08 of the range).
    keyTimes: [
      { t: 0, label: "start: no diamonds yet" },
      { t: 0.2, label: "first faceted diamonds swell in at the left" },
      { t: 0.66, label: "the growing wave reaches the far corner" },
      { t: 0.9, label: "all facets have locked to black" },
      { t: 1.05, label: "hold ends (OUT0): facets rise again" },
      { t: 1.5, label: "out-wave: left is clear, bottom right still locked" },
      { t: 1.8, label: "last glints wink out" },
      { t: 1.9, label: "overlay cleared before the declared duration" },
    ],
    timings: Object.freeze({ duration: 2, cell: 32, halfDiagonal: 17, grow: 0.24, in0: 0.04, in1: 0.66, out0: 1.05, out1: 1.56, lockedAt: 0.9, clearedAt: 1.8 }),
    sourceConstants: [
      { key: "S", value: 32 },
      { key: "HD", expr: "S / 2 + 1" },
      { key: "GROW", value: 0.24 },
      { key: "IN0", value: 0.04 },
      { key: "IN1", value: 0.66 },
      { key: "OUT0", value: 1.05 },
      { key: "OUT1", value: 1.56 },
    ],
    phases: phaseTable(2, [
      ["wave-in", 0.66],
      ["settle", 0.9],
      ["hold", 1.05],
      ["wave-out", 1.56],
      ["settle-out", 2],
    ]),
    record: {
      category: "transitions",
      tags: ["diamond", "lattice", "geometric", "wipe"],
      derivation: "settle = IN1+GROW = 0.9 s (last diamond has swollen in); settle-out = OUT1+GROW = 1.8 s (last diamond has shrunk away); the wave coordinate u = (cx + 0.45*cy) / (W + 0.45*H)",
      evidence: "the wave is a diagonal front: the top-left corner is inked before the bottom-left and the far bottom-right is last (and clears last in the out-wave); at the hold the lattice is a solid ink fill",
    },
    expectations: [
      {
        t: 0,
        label: "start: overlay empty, scene untouched",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [1, 1] },
      },
      {
        t: 0.2,
        label: "wave in from the left: top-left diamonds in, bottom-right still clear",
        coverage: { opaqueRatio: [0.126, 0.131], translucentRatio: [0.022, 0.026] },
        probes: [
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 8, y: 171, alpha: [3, 8] },
          { x: 311, y: 171, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.126, 0.131], sceneVisibleRatio: [0.845, 0.855] },
      },
      {
        t: 0.5,
        label: "wave midway: the diagonal front is at the middle of the screen",
        coverage: { opaqueRatio: [0.728, 0.737], translucentRatio: [0.018, 0.022] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 311, y: 171, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.728, 0.737] },
      },
      {
        t: 1.0,
        label: "hold: the whole lattice is solid ink",
        coverage: { opaqueRatio: [1, 1], translucentRatio: [0, 0] },
        probes: [
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 311, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1], sceneVisibleRatio: [0, 0] },
      },
      {
        t: 1.05,
        label: "OUT0: still fully locked",
        coverage: { opaqueRatio: [1, 1] },
        probes: [{ x: 8, y: 171, alpha: [250, 255] }],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: 1.5,
        label: "uncovering wave: left cleared, bottom right still inked",
        coverage: { opaqueRatio: [0.508, 0.517], translucentRatio: [0.091, 0.097] },
        probes: [
          { x: 8, y: 8, alpha: [0, 0] },
          { x: 311, y: 171, alpha: [250, 255] },
          { x: 8, y: 171, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.508, 0.517], sceneVisibleRatio: [0.388, 0.398] },
      },
      {
        t: 1.8,
        label: "last glints: only sparkles are left",
        coverage: { opaqueRatio: [0.0028, 0.0038], translucentRatio: [0.026, 0.030] },
        composite: { sceneVisibleRatio: [0.964, 0.972] },
      },
      {
        t: 1.9,
        label: "cleared before the declared duration",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [1, 1] },
      },
    ],
    assertExtra(h, env) {
      const render = env.render;
      const placedProbe = (t, x, y) => env.compat.probe(render(t).bundle.placed, x, y);

      // The wave runs left -> right on the upstream +0.45 slant: at t=0.2s the top-left corner is already a
      // faceted diamond, the bottom-left is just being reached and the bottom-right is still untouched.
      h.check(placedProbe(0.2, 8, 8).a >= 250 && placedProbe(0.2, 8, 171).a <= 8 && placedProbe(0.2, 311, 8).a <= 8, `diamond-wipe: the wave sweeps left -> right on the upstream +0.45 slant (alphas TL ${placedProbe(0.2, 8, 8).a}, BL ${placedProbe(0.2, 8, 171).a}, TR ${placedProbe(0.2, 311, 8).a} at t=0.2s)`);

      const inTimes = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6];
      const inCover = inTimes.map((t) => render(t).bundle.alpha.opaqueRatio);
      h.check(inCover.every((value, index) => index === 0 || value > inCover[index - 1] + 0.02), `diamond-wipe: the growing lattice covers monotonically (${inCover.map((value) => env.pct(value)).join(" -> ")})`);
      const outTimes = [1.2, 1.3, 1.4, 1.5, 1.6, 1.7];
      const outCover = outTimes.map((t) => render(t).bundle.alpha.opaqueRatio);
      h.check(outCover.every((value, index) => index === 0 || value < outCover[index - 1]), `diamond-wipe: the out-wave uncovers monotonically (${outCover.map((value) => env.pct(value)).join(" -> ")})`);

      // At the hold every facet is locked to the effect's own ink (no lit rim left).
      const locked = inkSplit(render(1.05).overlay);
      h.check(locked.ink === 320 * 180 && locked.nonInk === 0, `diamond-wipe: at OUT0 the whole lattice is locked to the upstream ink #0b0a10 (${locked.ink}/57600 ink px)`);

      // While growing the facets carry lit rims/ridges (pure white lines), and the out-wave moves the same way.
      const rimWhite = countColour(render(0.5).overlay, 255, 255, 255);
      h.check(rimWhite >= 600, `diamond-wipe: the fresh facets carry lit white rims and ridges while growing (${rimWhite} pure-white px at t=0.5s)`);
      h.check(placedProbe(1.5, 8, 8).a === 0 && placedProbe(1.5, 311, 171).a >= 250, "diamond-wipe: the out-wave also runs left -> right (bottom-left clear, bottom-right still locked at t=1.5s)");
    },
  }),
  defineCase({
    uid: "pixelfx:transitions/glitch-wipe",
    group: "transitions",
    module: glitchWipe,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/transitions/glitch-wipe.js",
    referencePath: "references/pixelfx/src/fx/transitions/glitch-wipe.js",
    seed: glitchWipe.meta.options.seed, // 1
    // glitch-wipe.js:14: TICK=1/18 s (the bands only move on ticks), IN0/IN1 tear the black in, OUT0/OUT1 tear
    // it back out; the torn edge is a white line with a magenta ghost on the open side and a cyan ghost in the
    // black (options.split "#ff2d6f").
    keyTimes: [
      { t: 0, label: "start: no bands torn yet" },
      { t: 0.18, label: "first band torn from the left" },
      { t: 0.45, label: "torn edges split into magenta/cyan ghosts" },
      { t: 0.72, label: "nearly all bands black" },
      { t: 0.78, label: "IN1: fully inked" },
      { t: 1.0, label: "signal still spits in the black hold" },
      { t: 1.35, label: "out-wave: bands tear back out" },
      { t: 1.66, label: "overlay cleared at OUT1" },
    ],
    timings: Object.freeze({ duration: 1.8, tick: 1 / 18, in0: 0.03, in1: 0.78, out0: 0.98, out1: 1.66 }),
    sourceConstants: [
      { key: "TICK", expr: "1 / 18" },
      { key: "IN0", value: 0.03 },
      { key: "IN1", value: 0.78 },
      { key: "OUT0", value: 0.98 },
      { key: "OUT1", value: 1.66 },
    ],
    phases: phaseTable(1.8, [
      ["armed", 0.03],
      ["tear-in", 0.78],
      ["black-hold", 0.98],
      ["tear-out", 1.66],
      ["done", 1.8],
    ]),
    record: {
      category: "transitions",
      tags: ["glitch", "digital", "rgb", "bands", "wipe"],
      derivation: "phase bounds are IN0/IN1/OUT0/OUT1; each band tears over its own sub-window of [IN0,IN1]/[OUT0,OUT1] (span 0.32..0.44 s) and only moves on TICK=1/18 s",
      evidence: "torn strips are horizontal bands (some rows are a full-width opaque run while the frame is only ~28% covered); moving edges show the upstream magenta #ff2d6f / cyan #4ce8d8 / white split ghosts; the cover is pure ink between IN1 and OUT0",
    },
    expectations: [
      {
        t: 0,
        label: "start: scene untouched",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [1, 1] },
      },
      {
        t: 0.18,
        label: "first band torn: one strip inked, the rest of the scene visible",
        coverage: { opaqueRatio: [0.0115, 0.0135], translucentRatio: [0.0015, 0.0022] },
        probes: [
          { x: 8, y: 171, alpha: [250, 255] },
          { x: 160, y: 90, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.0115, 0.0135], sceneVisibleRatio: [0.983, 0.989] },
      },
      {
        t: 0.45,
        label: "RGB split: moving torn edges show white/magenta/cyan ghosts",
        coverage: { opaqueRatio: [0.278, 0.286], translucentRatio: [0.027, 0.031] },
        probes: [
          { x: 8, y: 171, alpha: [250, 255] },
          { x: 160, y: 90, alpha: [0, 0] },
          { x: 311, y: 8, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.278, 0.286], sceneVisibleRatio: [0.685, 0.695] },
      },
      {
        t: 0.72,
        label: "almost all bands inked, a few rows still open",
        coverage: { opaqueRatio: [0.930, 0.936], translucentRatio: [0.010, 0.013] },
        composite: { hiddenRatio: [0.930, 0.936], sceneVisibleRatio: [0.052, 0.060] },
      },
      {
        t: 0.78,
        label: "IN1: fully inked (only stray data specks are not ink)",
        coverage: { opaqueRatio: [1, 1], translucentRatio: [0, 0] },
        probes: [
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 311, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1], sceneVisibleRatio: [0, 0] },
      },
      {
        t: 0.98,
        label: "OUT0: black hold ends, still fully inked",
        coverage: { opaqueRatio: [1, 1] },
        probes: [{ x: 160, y: 90, alpha: [250, 255] }],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: 1.35,
        label: "tearing back out: a quarter of the frame is open again",
        coverage: { opaqueRatio: [0.730, 0.738], translucentRatio: [0.026, 0.029] },
        probes: [
          { x: 8, y: 171, alpha: [0, 0] },
          { x: 311, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.730, 0.738], sceneVisibleRatio: [0.235, 0.243] },
      },
      {
        t: 1.62,
        label: "almost clear: last torn strips",
        coverage: { opaqueRatio: [0.020, 0.024], translucentRatio: [0.0095, 0.0115] },
        composite: { sceneVisibleRatio: [0.965, 0.970] },
      },
      {
        t: 1.66,
        label: "OUT1: overlay cleared",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [1, 1] },
      },
    ],
    assertExtra(h, env) {
      const render = env.render;
      // Horizontal torn bands, not a uniform fade: at t=0.45s ~28% of the frame is covered but 25+ rows are
      // already a nearly full-width opaque band (each strip tears independently across the screen).
      const bands = rowsWithLongOpaqueRun(render(0.45).overlay, 300);
      h.check(bands >= 25 && render(0.45).bundle.alpha.opaqueRatio < 0.35, `glitch-wipe: the cover is torn horizontal bands (${bands} rows with a full-width opaque run at t=0.45s while only ${env.pct(render(0.45).bundle.alpha.opaqueRatio)} of the frame is covered)`);

      // The moving edges are split into the upstream RGB ghosts (white line, magenta on the open side, cyan in
      // the black); once the tear stops the frame is pure ink and the ghosts are gone.
      const moving = render(0.45).overlay;
      const magenta = countColour(moving, 255, 45, 111);
      const cyan = countColour(moving, 76, 232, 216);
      const white = countColour(moving, 255, 255, 255);
      h.check(magenta >= 150 && cyan >= 120 && white >= 180, `glitch-wipe: moving torn edges split into the upstream RGB ghosts (magenta #ff2d6f ${magenta} px, cyan #4ce8d8 ${cyan} px, white ${white} px at t=0.45s)`);
      const held = render(1.08).overlay;
      h.check(countColour(held, 255, 45, 111) === 0 && countColour(held, 76, 232, 216) === 0 && countColour(held, 255, 255, 255) === 0, "glitch-wipe: once every band has stopped moving the cover is pure ink (no split ghosts at t=1.08s)");
      h.check(inkSplit(render(0.98).overlay).ink === 320 * 180, "glitch-wipe: the black hold is the full upstream ink frame (57600 ink px at OUT0)");

      // Tick quantization: the bands freeze between ticks (TICK = 1/18 s), so 0.45s and 0.451s are the same
      // frame while 0.455s has crossed into the next tick.
      const tickHash = render(0.45).hash;
      h.check(tickHash === render(0.451).hash, "glitch-wipe: the bands only move on the upstream 1/18 s ticks (identical frames at t=0.450s and t=0.451s)");
      h.check(tickHash !== render(0.455).hash, "glitch-wipe: the next tick produces a different torn frame (t=0.455s hash differs)");
    },
  }),
  defineCase({
    uid: "pixelfx:transitions/pixel-dissolve",
    group: "transitions",
    module: pixelDissolve,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/transitions/pixel-dissolve.js",
    referencePath: "references/pixelfx/src/fx/transitions/pixel-dissolve.js",
    seed: pixelDissolve.meta.options.seed, // 1
    // pixel-dissolve.js:14: P=0.17 s per block wink, IN0/IN1 wink in, OUT0/OUT1 wink out, CELL=20 px blocks cut
    // into 1/4/16 sub-blocks; the block order is a clumpy field rank (+0.12 for 20 px blocks, -0.08 for 5 px
    // blocks) so the fine blocks scatter first and the big ones fill in later.
    keyTimes: [
      { t: 0, label: "start: empty" },
      { t: 0.22, label: "fine blocks scatter in" },
      { t: 0.55, label: "blocks gather into growing patches" },
      { t: 0.8, label: "IN1: the last cells wink in" },
      { t: 0.97, label: "all blocks settled to ink" },
      { t: 1.12, label: "OUT0: the blocks start winking out" },
      { t: 1.45, label: "big blocks are gone, fine dust remains" },
      { t: 1.9, label: "last small blocks sparkle away" },
      { t: 2.2, label: "end: overlay cleared at the effect duration" },
    ],
    timings: Object.freeze({ duration: 2.2, wink: 0.17, in0: 0.04, in1: 0.8, out0: 1.12, out1: 1.85, cell: 20, lockedAt: 0.97, clearedAt: 2.02 }),
    sourceConstants: [
      { key: "P", value: 0.17 },
      { key: "IN0", value: 0.04 },
      { key: "IN1", value: 0.8 },
      { key: "OUT0", value: 1.12 },
      { key: "OUT1", value: 1.85 },
      { key: "CELL", value: 20 },
    ],
    phases: phaseTable(2.2, [
      ["armed", 0.04],
      ["wink-in", 0.8],
      ["lock", 0.97],
      ["hold", 1.12],
      ["wink-out", 1.85],
      ["tail", 2.2],
    ]),
    record: {
      category: "transitions",
      tags: ["dissolve", "pixel", "blocks", "glint"],
      derivation: "lock = IN1+P = 0.97 s (last block painted); tail starts at OUT1=1.85 s; the out-glints live until OUT1+1.5*P = 2.105 s",
      evidence: "the cover is built from aligned 5/10/20 px blocks: at 14% coverage there are 600+ separate opaque runs and no large 20 px block share yet, by the hold every 5 px cell is solid upstream ink, and the out-wave breaks it back into dust",
    },
    expectations: [
      {
        t: 0,
        label: "start: overlay empty",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [1, 1] },
      },
      {
        t: 0.22,
        label: "fine blocks scatter in: sparse square dust with white wink-in outlines",
        coverage: { opaqueRatio: [0.140, 0.147], translucentRatio: [0.094, 0.100] },
        probes: [
          { x: 160, y: 90, alpha: [8, 13] },
          { x: 8, y: 8, alpha: [0, 0] },
          { x: 311, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.140, 0.147], sceneVisibleRatio: [0.755, 0.765] },
      },
      {
        t: 0.55,
        label: "the blocks gather into patches",
        coverage: { opaqueRatio: [0.582, 0.590], translucentRatio: [0.097, 0.103] },
        probes: [
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 160, y: 90, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.582, 0.590] },
      },
      {
        t: 1.1,
        label: "hold: every cell is solid ink",
        coverage: { opaqueRatio: [1, 1], translucentRatio: [0, 0] },
        probes: [
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 311, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1], sceneVisibleRatio: [0, 0] },
      },
      {
        t: 1.32,
        label: "winking out: big blocks drop out first, the cover breaks up",
        coverage: { opaqueRatio: [0.730, 0.739], translucentRatio: [0.188, 0.198] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 311, y: 171, alpha: [0, 3] },
        ],
        composite: { hiddenRatio: [0.730, 0.739], sceneVisibleRatio: [0.068, 0.076] },
      },
      {
        t: 1.6,
        label: "only scattered blocks left",
        coverage: { opaqueRatio: [0.348, 0.358], translucentRatio: [0.184, 0.194] },
        composite: { hiddenRatio: [0.348, 0.358], sceneVisibleRatio: [0.452, 0.464] },
      },
      {
        t: 1.9,
        label: "last small blocks sparkle away",
        coverage: { opaqueRatio: [0.036, 0.043], translucentRatio: [0.146, 0.158] },
        probes: [{ x: 8, y: 171, alpha: [98, 108] }],
        composite: { sceneVisibleRatio: [0.803, 0.813] },
      },
      {
        t: 2.1,
        label: "a last glint before the overlay clears",
        coverage: { opaqueRatio: [0.0003, 0.0008], translucentRatio: [0.0045, 0.0065] },
        composite: { sceneVisibleRatio: [0.989, 0.995] },
      },
    ],
    assertExtra(h, env) {
      const render = env.render;
      // Block dust, not a wipe: at 14% coverage the frame is split into hundreds of separate opaque runs.
      const scattered = render(0.22).bundle;
      const runs = opaqueRuns(scattered.overlay);
      h.check(runs >= 400 && scattered.alpha.opaqueRatio < 0.16, `pixel-dissolve: the cover is built from scattered pixel blocks, not a wipe (${runs} separate opaque runs while only ${env.pct(scattered.alpha.opaqueRatio)} of the frame is covered at t=0.22s)`);

      // Granularity order: early on only the fine 5 px blocks are a visible share; by the hold aligned 20 px
      // blocks dominate the lattice (20px-cell / 5px-cell ratio 0.02 -> 0.06).
      const early = render(0.22).overlay;
      const late = render(0.9).overlay;
      const early5 = blockCells(early, 5);
      const early20 = blockCells(early, 20);
      const late5 = blockCells(late, 5);
      const late20 = blockCells(late, 20);
      h.check(early5 >= 250 && early20 <= 8 && early20 / Math.max(1, early5) < 0.025, `pixel-dissolve: at 14% coverage only fine 5 px blocks are visible (${early5} full 5 px cells, ${early20} full 20 px cells, ratio ${(early20 / Math.max(1, early5)).toFixed(3)})`);
      h.check(late5 >= 2200 && late20 >= 130 && late20 / Math.max(1, late5) > 0.055, `pixel-dissolve: by the hold the big 20 px blocks have filled in (${late20} full 20 px cells of ${late5} 5 px cells, ratio ${(late20 / Math.max(1, late5)).toFixed(3)} at t=0.9s)`);

      // The hold is the effect's own ink everywhere.
      const locked = inkSplit(render(1.1).overlay);
      h.check(locked.ink === 320 * 180 && locked.nonInk === 0, `pixel-dissolve: the locked cover is the full upstream ink frame (${locked.ink}/57600 ink px at t=1.1s)`);

      // Out order: the remaining structure gets finer as the big blocks wink out.
      const tail = render(1.75).overlay;
      h.check(blockCells(tail, 20) <= 15 && blockCells(tail, 5) >= 300, `pixel-dissolve: the last blocks are the fine ones (${blockCells(tail, 5)} full 5 px cells vs ${blockCells(tail, 20)} full 20 px cells at t=1.75s)`);
    },
  }),
  defineCase({
    uid: "pixelfx:transitions/shatter-wipe",
    group: "transitions",
    module: shatterWipe,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/transitions/shatter-wipe.js",
    referencePath: "references/pixelfx/src/fx/transitions/shatter-wipe.js",
    seed: shatterWipe.meta.options.seed, // 2
    // shatter-wipe.js:15: LAND=0.55 s (glass pane lands), GP=(2*H)/(LAND*LAND) the gravity of the bounce,
    // REST=0.3 the bounce restitution, CRACK=1.32 s (impact flash, cracks race), BREAK=1.62 s (pane bursts),
    // WAVE=520 px/s the speed the burst spreads through the shards.
    keyTimes: [
      { t: 0, label: "start: pane falling above the screen" },
      { t: 0.3, label: "pane covers the top of the picture" },
      { t: 0.55, label: "land: pane fully covers the screen" },
      { t: 0.7, label: "first bounce: the bottom strip shows through again" },
      { t: 1.1, label: "bounces settled: full dark pane" },
      { t: 1.32, label: "crack: impact flash, cracks race out" },
      { t: 1.62, label: "break: the pane bursts into shards" },
      { t: 2.0, label: "shards tumbling and falling" },
      { t: 2.5, label: "last shards drop off the screen" },
      { t: 2.8, label: "end: overlay cleared at the effect duration" },
    ],
    timings: Object.freeze({ duration: 2.8, land: SH_LAND, rest: SH_REST, crack: SH_CRACK, break: SH_BREAK, wave: SH_WAVE, bounceEnd: SH_BOUNCE_END, burstSpreadEnd: SH_SPREAD }),
    sourceConstants: [
      { key: "LAND", value: 0.55 },
      { key: "REST", value: 0.3 },
      { key: "CRACK", value: 1.32 },
      { key: "BREAK", value: 1.62 },
      { key: "WAVE", value: 520 },
      { key: "GP", expr: "(2 * H) / (LAND * LAND)" },
    ],
    phases: phaseTable(2.8, [
      ["pane-fall", SH_LAND],
      ["pane-bounce", SH_BOUNCE_END],
      ["rest", SH_CRACK],
      ["cracks-race", SH_BREAK],
      ["burst", SH_SPREAD],
      ["fall-away", 2.8],
    ]),
    record: {
      category: "transitions",
      tags: ["shatter", "glass", "break", "shards", "wipe"],
      derivation: "bounceEnd = LAND + 2*LAND*REST*(1 + REST + REST^2) = 1.0087 s (three bounces at restitution REST); burstSpreadEnd = BREAK + hypot(W,H)/WAVE = 2.3256 s (upper bound: every shard has broken by then)",
      evidence: "the pane drops progressively (top rows inked, bottom clear), lands fully inked, bounces (the bottom rows turn translucent as the lit edge rebounds), then cracks race out and the pane bursts into tumbling shards that fall: opaque centroid y rises 99 -> 158 as the frame empties",
    },
    expectations: [
      {
        t: 0,
        label: "start: pane above the screen, overlay empty",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [1, 1] },
      },
      {
        t: 0.3,
        label: "falling: the pane covers the top third, the bottom still shows the scene",
        coverage: { opaqueRatio: [0.290, 0.300], translucentRatio: [0.043, 0.050] },
        probes: [
          { x: 160, y: 8, alpha: [250, 255] },
          { x: 160, y: 90, alpha: [0, 0] },
          { x: 160, y: 171, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.290, 0.300], sceneVisibleRatio: [0.650, 0.665] },
      },
      {
        t: 0.55,
        label: "land: the pane fully covers the screen",
        coverage: { opaqueRatio: [0.992, 1], translucentRatio: [0.003, 0.006] },
        probes: [
          { x: 160, y: 178, alpha: [250, 255] },
          { x: 160, y: 90, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.992, 1], sceneVisibleRatio: [0, 0] },
      },
      {
        t: 0.7,
        label: "first bounce: the bottom strip rebounds and shows through",
        coverage: { opaqueRatio: [0.902, 0.911], translucentRatio: [0.089, 0.097] },
        probes: [
          { x: 160, y: 178, alpha: [28, 48] },
          { x: 160, y: 90, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.902, 0.911], sceneVisibleRatio: [0, 0.001] },
      },
      {
        t: 1.1,
        label: "bounces settled: full dark pane again",
        coverage: { opaqueRatio: [1, 1], translucentRatio: [0, 0] },
        probes: [{ x: 160, y: 178, alpha: [250, 255] }],
        composite: { hiddenRatio: [1, 1], sceneVisibleRatio: [0, 0] },
      },
      {
        t: 1.4,
        label: "cracks race out from the impact as bright fracture lines",
        coverage: { opaqueRatio: [1, 1], translucentRatio: [0, 0] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 8, y: 8, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1], sceneVisibleRatio: [0, 0] },
      },
      {
        t: 1.62,
        label: "break: cracks flare white a beat before the pane bursts",
        coverage: { opaqueRatio: [1, 1] },
        probes: [{ x: 160, y: 90, alpha: [250, 255] }],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: 2.0,
        label: "falling shards: the pane is broken into disconnected fragments",
        coverage: { opaqueRatio: [0.468, 0.478], translucentRatio: [0.090, 0.100] },
        probes: [{ x: 160, y: 90, alpha: [22, 35] }],
        composite: { hiddenRatio: [0.468, 0.478], sceneVisibleRatio: [0.425, 0.440] },
      },
      {
        t: 2.5,
        label: "last shards: a few pieces at the bottom of the screen",
        coverage: { opaqueRatio: [0.050, 0.058], translucentRatio: [0.0095, 0.0115] },
        composite: { sceneVisibleRatio: [0.929, 0.940] },
      },
      {
        t: 2.7,
        label: "cleared before the declared duration",
        coverage: { opaqueRatio: [0.0002, 0.0005], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [0.995, 1] },
      },
    ],
    assertExtra(h, env) {
      const render = env.render;
      const placedProbe = (t, x, y) => env.compat.probe(render(t).bundle.placed, x, y);

      // The pane drops progressively from above: coverage rises and the top is inked while the bottom still
      // shows the scene; then it lands as one fully inked frame.
      const fallTimes = [0.1, 0.2, 0.28, 0.4];
      const fallCover = fallTimes.map((t) => render(t).bundle.alpha.opaqueRatio);
      h.check(fallCover.every((value, index) => index === 0 || value > fallCover[index - 1] + 0.05), `shatter-wipe: the dark pane drops progressively from above (${fallCover.map((value) => env.pct(value)).join(" -> ")} opaque)`);
      h.check(placedProbe(0.3, 160, 8).a >= 250 && placedProbe(0.3, 160, 171).a === 0, `shatter-wipe: at t=0.3s the pane covers only the top (row 8 alpha ${placedProbe(0.3, 160, 8).a}, row 171 alpha ${placedProbe(0.3, 160, 171).a})`);

      // It bounces: the bottom row goes from covered (land) to translucent (the lit edge rebounds and the
      // scene shows through) and back to covered once the bounces settle.
      const bounce = [placedProbe(0.55, 160, 178).a, placedProbe(0.7, 160, 178).a, placedProbe(1.1, 160, 178).a];
      h.check(bounce[0] >= 250 && bounce[1] > 8 && bounce[1] < 120 && bounce[2] >= 250, `shatter-wipe: the pane bounces off the bottom edge (bottom-row alpha ${bounce[0]} land -> ${bounce[1]} bounce -> ${bounce[2]} settled)`);

      // The impact sends white fracture lines racing across the still-dark pane, and a beat before the burst
      // the cracks flare white (more bright pixels).
      const crackBright = brightPixels(render(1.4).overlay).length;
      h.check(crackBright >= 800, `shatter-wipe: cracks race out from the impact as bright fracture lines over the dark pane (${crackBright} bright px at t=1.4s)`);
      const flareBright = brightPixels(render(1.62).overlay).length;
      h.check(flareBright >= 1800 && flareBright > crackBright * 1.2, `shatter-wipe: the cracks flare white just before the burst (${crackBright} bright px at t=1.4s -> ${flareBright} at t=1.62s)`);

      // Burst: the frame breaks into many disconnected fragments that then fall (the opaque centroid moves
      // down and the covered area collapses).
      const shardFrame = render(2.0).bundle;
      h.check(shardFrame.alpha.opaqueRatio < 0.5 && opaqueRuns(shardFrame.overlay) >= 1000, `shatter-wipe: after BREAK the pane is many disconnected tumbling shards (${opaqueRuns(shardFrame.overlay)} opaque runs, ${env.pct(shardFrame.alpha.opaqueRatio)} covered at t=2.0s)`);
      const fall0 = opaqueCentroid(render(2.0).overlay);
      const fall1 = opaqueCentroid(render(2.5).overlay);
      h.check(fall1.y > fall0.y + 30, `shatter-wipe: the shards fall with gravity (opaque centroid y ${fall0.y.toFixed(1)} at t=2.0s -> ${fall1.y.toFixed(1)} at t=2.5s)`);
    },
  }),
  defineCase({
    uid: "pixelfx:transitions/slash-wipe",
    group: "transitions",
    module: slashWipe,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/transitions/slash-wipe.js",
    referencePath: "references/pixelfx/src/fx/transitions/slash-wipe.js",
    seed: slashWipe.meta.options.seed, // 2
    // slash-wipe.js:19-21: SL=0.55 is the blade's diagonal slope, T0=0.06/SWEEP=0.62 the sweep window,
    // E0..E1 the edge travel, CUT=0.84 s (second cut), CSW/CHOLD/CTRAIL the second-cut smear, SLIP = CUT+0.12
    // the cover slip and SPLIT = CUT+CSW+CHOLD+CTRAIL (the two halves break apart).
    keyTimes: [
      { t: 0, label: "start: only a glint at the screen corner" },
      { t: 0.17, label: "blade mid-sweep: a diagonal edge cuts the frame" },
      { t: 0.68, label: "the cover is complete" },
      { t: 0.84, label: "second cut: a smear rips along the '\\' diagonal" },
      { t: 1.08, label: "split: the cover breaks into two halves" },
      { t: 1.275, label: "halves fly apart, corner wedges remain" },
      { t: 1.53, label: "last shard" },
      { t: 1.66, label: "overlay cleared" },
    ],
    timings: Object.freeze({ duration: 1.7, slope: 0.55, t0: SL_T0, sweep: SL_SWEEP, cut: SL_CUT, cutWidth: 0.07, castHold: 0.05, cutTrail: 0.12, slip: SL_SLIP, split: SL_SPLIT, sweepEnd: SL_SWEEP_END, halo: 18 }),
    sourceConstants: [
      { key: "SL", value: 0.55 },
      { key: "HALO", value: 18 },
      { key: "T0", value: 0.06 },
      { key: "SWEEP", value: 0.62 },
      { key: "CUT", value: 0.84 },
      { key: "CSW", value: 0.07 },
      { key: "CHOLD", value: 0.05 },
      { key: "CTRAIL", value: 0.12 },
      { key: "SLIP", expr: "CUT + 0.12" },
      { key: "SPLIT", expr: "CUT + CSW + CHOLD + CTRAIL" },
      { key: "CS", expr: "1 / Math.hypot(1, SL)" },
      { key: "E0", expr: "-(H / 2) * SL - 4" },
      { key: "E1", expr: "W + (H / 2) * SL + 24" },
    ],
    phases: phaseTable(1.7, [
      ["wind-up", SL_T0],
      ["blade-sweep", SL_SWEEP_END],
      ["cover", SL_CUT],
      ["second-cut", SL_SPLIT],
      ["split-apart", 1.7],
    ]),
    record: {
      category: "transitions",
      tags: ["slash", "blade", "cut", "sparks", "wipe"],
      derivation: "coverComplete = T0+SWEEP = 0.68 s; SLIP = CUT+0.12 = 0.96 s; SPLIT = CUT+CSW+CHOLD+CTRAIL = 1.08 s; the blade edge is x = e + (H/2 - y)*SL, i.e. a -0.55 diagonal, the second cut a '\\\\' diagonal of slope ux/uy = cot(theta)",
      evidence: "the blade edge is a straight -0.55 diagonal (last opaque x 176@y30 -> 99@y170 at t=0.17s); the second cut smear runs at +1.73 (bright centroid 56@y30 -> 263@y150 at t=1.0s); after SPLIT the cover parts along that cut and the corner wedges fly off",
    },
    expectations: [
      {
        t: 0,
        label: "start: only a corner glint, no cover",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0.0008, 0.002] },
        probes: [{ x: 8, y: 8, alpha: [0, 2] }],
        composite: { exactSceneRatio: [0.995, 0.999] },
      },
      {
        t: 0.17,
        label: "blade mid-sweep: ink behind the diagonal edge, light ahead",
        coverage: { opaqueRatio: [0.448, 0.457], translucentRatio: [0.039, 0.045] },
        probes: [
          { x: 8, y: 171, alpha: [250, 255] },
          { x: 311, y: 8, alpha: [0, 0] },
          { x: 160, y: 90, alpha: [0, 5] },
        ],
        composite: { hiddenRatio: [0.448, 0.457], sceneVisibleRatio: [0.500, 0.510] },
      },
      {
        t: 0.3,
        label: "the blade has cut most of the frame",
        coverage: { opaqueRatio: [0.898, 0.906], translucentRatio: [0.028, 0.032] },
        probes: [
          { x: 311, y: 171, alpha: [0, 0] },
          { x: 8, y: 8, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.898, 0.906], sceneVisibleRatio: [0.063, 0.073] },
      },
      {
        t: 0.5,
        label: "cover complete: full dark frame",
        coverage: { opaqueRatio: [1, 1], translucentRatio: [0, 0] },
        probes: [
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 311, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1], sceneVisibleRatio: [0, 0] },
      },
      {
        t: 0.84,
        label: "CUT: the second cut starts on a pure ink frame",
        coverage: { opaqueRatio: [1, 1], translucentRatio: [0, 0] },
        probes: [{ x: 160, y: 90, alpha: [250, 255] }],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: 1.0,
        label: "second-cut smear rips along the '\\' diagonal",
        coverage: { opaqueRatio: [1, 1] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 8, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: 1.08,
        label: "SPLIT: the halves start breaking apart",
        coverage: { opaqueRatio: [1, 1] },
        probes: [{ x: 160, y: 90, alpha: [250, 255] }],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: 1.15,
        label: "the seam opens: the middle of the cut turns transparent",
        coverage: { opaqueRatio: [0.924, 0.932], translucentRatio: [0.068, 0.075] },
        probes: [{ x: 160, y: 90, alpha: [18, 32] }],
        composite: { hiddenRatio: [0.924, 0.932] },
      },
      {
        t: 1.275,
        label: "halves flying apart: corner wedges still covered",
        coverage: { opaqueRatio: [0.609, 0.618], translucentRatio: [0.076, 0.084] },
        probes: [
          { x: 8, y: 171, alpha: [250, 255] },
          { x: 160, y: 90, alpha: [0, 6] },
          { x: 311, y: 171, alpha: [3, 8] },
        ],
        composite: { hiddenRatio: [0.609, 0.618], sceneVisibleRatio: [0.300, 0.311] },
      },
      {
        t: 1.4,
        label: "only two corner wedges left",
        coverage: { opaqueRatio: [0.200, 0.211], translucentRatio: [0, 0.0005] },
        probes: [
          { x: 8, y: 171, alpha: [250, 255] },
          { x: 311, y: 8, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.200, 0.211], sceneVisibleRatio: [0.788, 0.800] },
      },
      {
        t: 1.53,
        label: "last shard flying off",
        coverage: { opaqueRatio: [0.0015, 0.0025], translucentRatio: [0, 0] },
        composite: { sceneVisibleRatio: [0.9965, 0.9985] },
      },
      {
        t: 1.66,
        label: "overlay cleared",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [1, 1] },
      },
    ],
    assertExtra(h, env) {
      const render = env.render;
      // The blade edge is the upstream diagonal x = e + (H/2 - y)*SL: the last opaque x per row moves by
      // -SL = -0.55 px per row (176@y30 -> 99@y170 at t=0.17s).
      const blade = render(0.17).overlay;
      const x0 = lastOpaqueInRow(blade, 30);
      const x1 = lastOpaqueInRow(blade, 170);
      const bladeSlope = (x1 - x0) / 140;
      h.check(Math.abs(bladeSlope + 0.55) <= 0.02, `slash-wipe: the blade edge is the upstream SL=0.55 diagonal (last opaque x ${x0}@y30 -> ${x1}@y170, slope ${bladeSlope.toFixed(3)})`);

      // The second cut is the "\\" smear: the bright pixels' x centroid advances by ~cot(theta) = 1.73 px per
      // row (56@y30 -> 263@y150 at t=1.0s).
      const cutFrame = render(1.0).overlay;
      const cutRows = [30, 60, 90, 120, 150];
      const centroids = cutRows.map((y) => brightRowCentroidX(cutFrame, y));
      const cutSlope = (centroids[centroids.length - 1].x - centroids[0].x) / (cutRows[cutRows.length - 1] - cutRows[0]);
      h.check(cutSlope >= 1.6 && cutSlope <= 1.9 && centroids.every((entry) => entry.n > 0), `slash-wipe: the second cut is the '\\\\' diagonal of the upstream theta (bright centroid ${centroids[0].x.toFixed(1)}@y30 -> ${centroids[centroids.length - 1].x.toFixed(1)}@y150, slope ${cutSlope.toFixed(3)})`);

      // The blade sweeps left -> right: coverage rises monotonically until the cover is complete.
      const sweepTimes = [0.1, 0.17, 0.25, 0.35, 0.45, 0.55, 0.65];
      const sweepCover = sweepTimes.map((t) => render(t).bundle.alpha.opaqueRatio);
      h.check(sweepCover.every((value, index) => index === 0 || value > sweepCover[index - 1] - 1e-9), `slash-wipe: the blade sweeps the frame monotonically (${sweepCover.map((value) => env.pct(value)).join(" -> ")} opaque)`);

      // The complete cover before the second cut is the effect's own ink.
      h.check(inkSplit(render(0.84).overlay).ink === 320 * 180, "slash-wipe: the complete cover before CUT is the full upstream ink frame (57600 ink px)");

      // After SPLIT the halves part along the cut: the frame empties progressively and the middle stays clear.
      const splitTimes = [1.15, 1.275, 1.4, 1.53];
      const splitCover = splitTimes.map((t) => render(t).bundle.alpha.opaqueRatio);
      h.check(splitCover.every((value, index) => index === 0 || value < splitCover[index - 1]), `slash-wipe: the split halves fly apart monotonically (${splitCover.map((value) => env.pct(value)).join(" -> ")} opaque)`);
      h.check(env.compat.probe(render(1.275).bundle.placed, 160, 90).a <= 8, "slash-wipe: at t=1.275s the seam is open (centre transparent) while the corner wedges are still over the picture");
    },
  }),
  defineCase({
    uid: "pixelfx:transitions/star-iris",
    group: "transitions",
    module: starIris,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/transitions/star-iris.js",
    referencePath: "references/pixelfx/src/fx/transitions/star-iris.js",
    seed: starIris.meta.options.seed, // 1
    // star-iris.js:14: CLOSE=0.98 s (star iris shuts), OPEN0=1.16 s (it pops open again), OPEN1=2.0 s (fully
    // open), RMAX=430 the star's outer radius, INNER=0.46 the inner/outer radius ratio, RW=4 the rim width;
    // the focus is options.focus [160,96].
    keyTimes: [
      { t: 0, label: "start: star open wide, picture untouched" },
      { t: 0.22, label: "only the dark notches at the screen edges" },
      { t: 0.5, label: "five-point star hole spinning shut" },
      { t: 0.7, label: "star shrunk to a pale pool" },
      { t: 0.98, label: "shut: fully inked with a closing glint" },
      { t: 1.16, label: "reopen flash at the heart" },
      { t: 1.6, label: "star sweeping open across the frame" },
      { t: 1.9, label: "hole up to the screen edges" },
      { t: 2, label: "end: star past RMAX-2, overlay cleared at OPEN1" },
    ],
    timings: Object.freeze({ duration: 2.2, close: 0.98, open0: 1.16, open1: 2, maxRadius: 430, inner: 0.46, rimWidth: 4, focus: [...starIris.meta.options.focus] }),
    sourceConstants: [
      { key: "CLOSE", value: 0.98 },
      { key: "OPEN0", value: 1.16 },
      { key: "OPEN1", expr: "2.0" },
      { key: "RMAX", value: 430 },
      { key: "INNER", value: 0.46 },
      { key: "RW", value: 4 },
    ],
    phases: phaseTable(2.2, [
      ["closing", 0.98],
      ["shut", 1.16],
      ["reopening", 2],
      ["afterglow", 2.2],
    ]),
    record: {
      category: "transitions",
      tags: ["iris", "star", "gold", "wipe"],
      derivation: "phase bounds are CLOSE/OPEN0/OPEN1; the star radius rides RMAX*(1-inOutQuad(t/CLOSE))^1.3 while closing and RMAX*inOutCubic((t-OPEN0)/(OPEN1-OPEN0))^1.15 while reopening; the hole is a 5-point star (INNER=0.46) around focus (160,96)",
      evidence: "at t=0.5s the transparent hole on the R=80 ring is exactly five arcs (53-55 deg each) around (160,96) while R=55 is fully transparent and R=140 is nearly all inked: a spinning five-point star iris, not a circular iris",
    },
    expectations: [
      {
        t: 0,
        label: "start: star radius > RMAX-2, nothing drawn",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [1, 1] },
      },
      {
        t: 0.22,
        label: "the star is wider than the screen: only dark notches at the edges",
        coverage: { opaqueRatio: [0.0038, 0.0046], translucentRatio: [0, 0] },
        probes: [
          { x: 311, y: 8, alpha: [250, 255] },
          { x: 160, y: 96, alpha: [0, 0] },
          { x: 8, y: 8, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.0038, 0.0046], sceneVisibleRatio: [0.994, 0.997] },
      },
      {
        t: 0.5,
        label: "five-point star hole: ink outside the star, scene visible inside",
        coverage: { opaqueRatio: [0.488, 0.497], translucentRatio: [0, 0] },
        probes: [
          { x: 160, y: 96, alpha: [0, 0] },
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 20, y: 96, alpha: [250, 255] },
          { x: 300, y: 96, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.488, 0.497], sceneVisibleRatio: [0.503, 0.512] },
      },
      {
        t: 0.7,
        label: "star shrunk: 98% inked, a pale pool left at the focus",
        coverage: { opaqueRatio: [0.974, 0.980], translucentRatio: [0.018, 0.023] },
        probes: [{ x: 160, y: 96, alpha: [50, 70] }],
        composite: { hiddenRatio: [0.974, 0.980], sceneVisibleRatio: [0, 0.003] },
      },
      {
        t: 0.98,
        label: "CLOSE: fully inked, the shut glint sits on the focus",
        coverage: { opaqueRatio: [1, 1], translucentRatio: [0, 0] },
        probes: [
          { x: 160, y: 96, alpha: [250, 255] },
          { x: 8, y: 8, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1], sceneVisibleRatio: [0, 0] },
      },
      {
        t: 1.16,
        label: "OPEN0: the star pops open from a flash at the heart",
        coverage: { opaqueRatio: [1, 1] },
        probes: [{ x: 160, y: 96, alpha: [250, 255] }],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: 1.4,
        label: "reopening: the star is a small bright hole in the ink",
        coverage: { opaqueRatio: [0.990, 1], translucentRatio: [0.006, 0.009] },
        probes: [{ x: 160, y: 96, alpha: [85, 105] }],
        composite: { hiddenRatio: [0.990, 1] },
      },
      {
        t: 1.6,
        label: "star sweeping open: the hole reaches most of the frame",
        coverage: { opaqueRatio: [0.230, 0.239], translucentRatio: [0.008, 0.011] },
        probes: [
          { x: 160, y: 96, alpha: [0, 0] },
          { x: 20, y: 96, alpha: [250, 255] },
          { x: 300, y: 96, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.230, 0.239], sceneVisibleRatio: [0.755, 0.765] },
      },
      {
        t: 1.8,
        label: "hole up to the edges: only a few rim pixels are left at the borders",
        coverage: { opaqueRatio: [0.0005, 0.0013], translucentRatio: [0.0010, 0.0020] },
        composite: { sceneVisibleRatio: [0.997, 0.999] },
      },
      {
        t: 2,
        label: "OPEN1: the star has grown past RMAX-2, overlay cleared",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [1, 1] },
      },
    ],
    assertExtra(h, env) {
      const render = env.render;
      const [fx, fy] = starIris.meta.options.focus;

      // The hole is a five-point star: on the R=80 ring around the focus it shows exactly five transparent
      // arcs (~54 deg each), the R=55 disc inside it is fully open and the R=140 ring is almost all inked.
      const ring80 = ringStats(render(0.5).overlay, fx, fy, 80);
      const ring55 = ringStats(render(0.5).overlay, fx, fy, 55);
      const ring140 = ringStats(render(0.5).overlay, fx, fy, 140);
      h.check(ring80.arcs === 5 && ring80.fraction >= 0.70 && ring80.fraction <= 0.78 && ring80.arcDeg.every((deg) => deg >= 40 && deg <= 65), `star-iris: at t=0.5s the transparent hole is a five-point star (${ring80.arcs} arcs on the R=80 ring: ${ring80.arcDeg.join(",")} deg, transparent fraction ${ring80.fraction.toFixed(2)})`);
      h.check(ring55.fraction === 1 && ring140.fraction <= 0.08, `star-iris: the star hole is wide at the focus and narrow at its tips (R=55 transparent fraction ${ring55.fraction.toFixed(2)}, R=140 ${ring140.fraction.toFixed(2)})`);

      // Closing and reopening are monotonic: the ink closes on the centre and then races back out.
      const closeTimes = [0.22, 0.35, 0.5, 0.7, 0.9];
      const closeCover = closeTimes.map((t) => render(t).bundle.alpha.opaqueRatio);
      h.check(closeCover.every((value, index) => index === 0 || value > closeCover[index - 1]), `star-iris: the star iris closes monotonically (${closeCover.map((value) => env.pct(value)).join(" -> ")} opaque)`);
      const openTimes = [1.3, 1.4, 1.5, 1.6, 1.8];
      const openCover = openTimes.map((t) => render(t).bundle.alpha.opaqueRatio);
      h.check(openCover.every((value, index) => index === 0 || value < openCover[index - 1]), `star-iris: the star iris reopens monotonically (${openCover.map((value) => env.pct(value)).join(" -> ")} opaque)`);

      // The star rim is the upstream gold palette (PAL.gold), and it twinkles with glints while it turns.
      const rim = render(0.5).overlay;
      const goldDeep = countColour(rim, 196, 132, 18);
      const goldMid = countColour(rim, 240, 180, 36);
      const goldLight = countColour(rim, 255, 224, 102);
      const white = countColour(rim, 255, 255, 255);
      h.check(goldDeep >= 500 && goldMid >= 400 && goldLight >= 300 && white >= 100, `star-iris: the spinning rim is the upstream gold palette with white glints (${goldDeep} #c48412 + ${goldMid} #f0b424 + ${goldLight} #ffe066 + ${white} white px at t=0.5s)`);

      // The shut glint and the reopen flash both land on the focus.
      const shut = env.compat.probe(render(0.98).bundle.placed, fx, fy);
      h.check(shut.a >= 250 && shut.r >= 250 && shut.g >= 250 && shut.b >= 250, `star-iris: the star shuts on a white glint at the focus (rgba ${shut.r},${shut.g},${shut.b},${shut.a} at t=0.98s)`);
      const flash = env.compat.probe(render(1.16).bundle.placed, fx, fy);
      h.check(flash.a >= 250 && flash.r >= 250 && flash.g >= 250 && flash.b >= 250, `star-iris: the star pops open from a white flash at the focus (rgba ${flash.r},${flash.g},${flash.b},${flash.a} at t=1.16s)`);
    },
  }),
];