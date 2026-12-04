// Sample — pixelfx explosions/cartoon-pow, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/explosions/cartoon-pow.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a comic-book hit lands — a white slam flash, a jagged
// two-tone burst star with boiling spikes and 16 flying action lines, a fast impact ring, then "POW!" drops in letter
// by letter inked with a deep-red extrusion, and the whole thing squeezes and snaps away into a scatter of little
// stars (~1.05 s one-shot).
//
// Oblique rebuild:
//   * the burst is committed to the target's `hit` anchor queried at the fixed slam time (HIT_T = IN = 0.05 s), so
//     jumping to any t rebuilds the same burst on the same world point;
//   * the star, the action lines and the impact ring are axis-aligned screen-facing pixels that are *placed at the
//     projection of that world point* (a comic burst does not tilt with the camera) — they still belong to the
//     `world` layer, attached to the target with `relativeOrder: +1` so the burst covers the character's chest;
//   * the "POW!" word is `layer:"screen"` UI: its origin is the projected hit anchor, its glyphs are upright 3x5
//     pixels at a native integer scale (never scaled with distance, never rotated), and it has its own local 3x5
//     uppercase font because lib/pixel.mjs only ships digits/symbols. Letter drop-in times are closed-form;
//   * upstream's last beat is a scatter of 14 little stars that outlive the squeeze (0.25–0.42 s from GO); those
//     are tabulated closed-form bodies, which also gives the one-shot a real tail frame before the empty end frame;
//   * one-shot identity preserved: 1.05 s, empty at/after the duration.

import {
  TAU,
  clamp,
  disc,
  ease,
  glowPx,
  linePx,
  makeR,
  projectWorld,
  px,
  rand,
  ringPx,
  sanitizeSeed,
  screenItem,
  sparkle,
  style,
  tabulate,
  targetHit,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/explosions/cartoon-pow.js";

export const id = "cartoon-pow";
export const name = "卡通爆字";
export const referenceEffectId = "pixelfx:explosions/cartoon-pow";
export const duration = 1.05;
export const loop = false;
export const defaultSeed = 5;
export const description =
  "命中点的漫画式爆击：白闪 → 锯齿双色爆星与 16 条速度线炸开 + 冲击环 → 「POW!」字母逐字砸落（墨边+暗红挤出，屏幕层正立像素字、世界锚定）→ 整块挤压弹散成小星。";

export const keyframes = Object.freeze([
  { t: 0.05, label: "白闪砸落 / 爆星弹出" },
  { t: 0.1, label: "速度线与冲击环" },
  { t: 0.19, label: "首字母 P 砸落" },
  { t: 0.34, label: "POW! 全部落位" },
  { t: 0.66, label: "挤压弹散" },
  { t: 0.86, label: "字形收尽，小星飞散" },
  { t: 1.04, label: "小星熄灭（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream cartoon-pow.js) -------------------------------------------
const DURATION = 1.05;
const IN = 0.05; // the slam / burst instant (upstream `IN`)
const GO = 0.66; // the squeeze-and-snap-away beat (upstream `GO`)
const END = 0.86; // ...and its length (upstream `END`)
const HIT_T = IN; // the anchor query time: the burst lands at IN
const R0 = 34; // burst-star base radius (design px; upstream 50 on a 184x144 canvas, remapped for 320x180)
const SCALE = 3; // "POW!" glyph scale (upstream font scale 3)
const SPIKE_COUNT = 28; // 14 long + 14 short spikes (upstream N * 2)
const FLASH_END = 0.14; // the white slam flash at the burst centre
const LETTER_DT = 0.05; // one letter every 50 ms
const LETTER_IN = 0.12; // ...each drops in over 0.12 s

// upstream cartoon-pow palette (MIT): ink, deep red, red, orange, gold, bright gold, white
const C = Object.freeze(["#1a0e14", "#6e1a12", "#c8361a", "#f47a24", "#ffc23c", "#fff07a", "#ffffff"]);
const INK = C[0];
const WHITE = "#ffffff";

/** The committed hit point (world space) — queried at the fixed slam time, never at the render time. */
export function hitWorldOf(options = {}) {
  return targetHit(options.resolveAnchor, HIT_T, { x: 82, y: -30, z: 13 });
}

/** The displayed word: upstream exposes `options.text` (default "POW!"). Uppercase 3x5 only. */
export function wordOf(options = {}) {
  const raw = options.text === undefined || options.text === null ? "POW!" : options.text;
  const text = String(raw).toUpperCase().slice(0, 8);
  return text.length ? text : "POW!";
}

// ---- the slam scale (upstream `s`) ----------------------------------------------------------------
const inBack = (t, s = 2) => (s + 1) * t * t * t - s * t * t;

/** Burst-star scale: punches past full size at IN, shudders/settles, then squeezes away after GO. */
export function burstScale(t) {
  if (t < IN) return 0.25 + 0.95 * ease.outCubic(clamp(t / IN));
  if (t < GO) return 1 + 0.18 * Math.exp(-(t - IN) * 18) * Math.cos((t - IN) * 40);
  return 1 - inBack(clamp((t - GO) / (END - GO)), 2);
}

/** The screen shake offset (integer design px) — screen-facing, so it does not depend on facing. */
function shakeOf(t) {
  const amp = t < 0.3 ? (1 - t / 0.3) * 2.2 : 0;
  return { x: Math.round(Math.sin(t * 97) * amp), y: Math.round(Math.cos(t * 83) * amp) };
}

/** The burst star's spikes: long/short in turn, each its own length, boiling every few frames (upstream). */
export function spikesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let i = 0; i < SPIKE_COUNT; i += 1) {
    const r = makeR(S, i, 100);
    list.push({ i, r: i % 2 ? r.range(0.5, 0.6) : r.range(0.85, 1.05), j: r.next() * 100 });
  }
  return list;
}

/** Upstream `lines`: 16 action lines flying out from the burst, staggered by 0..60 ms. */
export function linesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let i = 0; i < 16; i += 1) {
    const r = makeR(S, i, 200);
    list.push({ i, a: ((i + r.range(0.2, 0.8)) / 16) * TAU, r: r.range(0.92, 1.08), L: r.range(10, 17), t0: r.range(0, 0.06) });
  }
  return list;
}

/** The snap-away scatter: 14 little stars thrown out at GO (upstream P.STAR, life 0.25..0.42 s). */
export function scatterOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 14, 300, (r, i) => {
    const a = r.range(0, TAU);
    const sp = r.range(60, 150);
    const col = [C[6], C[5], C[4]][i % 3];
    return {
      i,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.82,
      born: GO,
      life: r.range(0.34, 0.46), // upstream 0.25..0.42 s; stretched a touch so the one-shot keeps a real tail
      size: r.range(1.2, 2.4),
      col,
    };
  });
}

/** Life left of a scatter star at t (1 new -> 0 dead), plus its screen offset from the burst centre. */
export function scatterStateAt(t, seed = defaultSeed) {
  return scatterOf(seed)
    .map((star) => {
      const age = t - star.born;
      if (age < 0 || age >= star.life) return null;
      return { ...star, age, k: 1 - age / star.life, x: star.vx * age, y: star.vy * age };
    })
    .filter(Boolean);
}

// ---- the local 3x5 uppercase font (lib/pixel.mjs only ships digits/symbols) ------------------------

const FONT = Object.freeze({
  A: ["010", "101", "111", "101", "101"],
  B: ["110", "101", "110", "101", "110"],
  C: ["011", "100", "100", "100", "011"],
  D: ["110", "101", "101", "101", "110"],
  E: ["111", "100", "110", "100", "111"],
  F: ["111", "100", "110", "100", "100"],
  G: ["011", "100", "101", "101", "011"],
  H: ["101", "101", "111", "101", "101"],
  I: ["111", "010", "010", "010", "111"],
  J: ["001", "001", "001", "101", "010"],
  K: ["101", "101", "110", "101", "101"],
  L: ["100", "100", "100", "100", "111"],
  M: ["101", "111", "111", "101", "101"],
  N: ["101", "111", "111", "111", "101"],
  O: ["010", "101", "101", "101", "010"],
  P: ["111", "101", "111", "100", "100"],
  Q: ["010", "101", "101", "111", "011"],
  R: ["111", "101", "111", "110", "101"],
  S: ["011", "100", "010", "001", "110"],
  T: ["111", "010", "010", "010", "010"],
  U: ["101", "101", "101", "101", "111"],
  V: ["101", "101", "101", "101", "010"],
  W: ["101", "101", "111", "111", "101"],
  X: ["101", "101", "010", "101", "101"],
  Y: ["101", "101", "010", "010", "010"],
  Z: ["111", "001", "010", "100", "111"],
  "!": ["010", "010", "010", "000", "010"],
  "?": ["111", "001", "011", "000", "010"],
  " ": ["000", "000", "000", "000", "000"],
  ".": ["000", "000", "000", "000", "010"],
});

/** Width/height of a local-font run in design px (upright, integer `scale`, `spacing` columns between glyphs). */
export function wordSize(text, scale = SCALE, spacing = 1) {
  const chars = [...String(text)];
  if (!chars.length) return { width: 0, height: 5 * scale };
  return { width: chars.length * 3 * scale + (chars.length - 1) * spacing * scale, height: 5 * scale };
}

/** Paint the local 3x5 font at integer design coordinates. Returns the box. */
function glyphRun(ctx, text, x, y, opts = {}) {
  const scale = Math.max(1, Math.round(opts.scale ?? SCALE));
  const spacing = Math.max(0, Math.round(opts.spacing ?? 1));
  const color = opts.color ?? WHITE;
  const alpha = opts.alpha ?? 1;
  if (alpha <= 0) return { x: Math.round(x), y: Math.round(y), width: 0, height: 0 };
  const chars = [...String(text)];
  const X = Math.round(x);
  const Y = Math.round(y);
  style(ctx, color, alpha);
  chars.forEach((ch, index) => {
    const rows = FONT[ch] ?? FONT[" "];
    const gx = X + index * (3 * scale + spacing * scale);
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 3; col += 1) {
        if (rows[row][col] !== "1") continue;
        ctx.fillRect(gx + col * scale, Y + row * scale, scale, scale);
      }
    }
  });
  const size = wordSize(text, scale, spacing);
  return { x: X, y: Y, width: size.width, height: size.height };
}

/**
 * The "POW!" letter states at t: each letter drops in on its own closed-form schedule (upstream's `u`/`drop`),
 * with the shake offset and the snap-away lift. Layout is centred on the burst centre in design px.
 */
export function wordLayoutAt(t, options = {}) {
  const text = wordOf(options);
  const sizes = [...text].map(() => wordSize("P", SCALE).width); // monospaced 3px glyphs
  const total = [...text].length * (3 * SCALE + SCALE) - SCALE;
  const shake = shakeOf(t);
  const away = clamp((t - GO) / (END - GO - 0.04));
  let cursor = -total / 2;
  const letters = [...text].map((ch, i) => {
    const u = (t - IN - 0.04 - i * LETTER_DT) / LETTER_IN;
    const visible = u > 0 && away < 1;
    const drop = (1 - ease.outBack(clamp(u), 2.4)) * -14;
    const dx = cursor + shake.x;
    const dy = Math.round(-11 + drop - i * 1.5 + shake.y + away * 6);
    cursor += sizes[i] + SCALE;
    return { ch, i, visible, u, dx: Math.round(dx), dy, alpha: 1 - away };
  });
  return { text, letters, away, shake, width: total, height: 5 * SCALE };
}

// ---- drawing --------------------------------------------------------------------------------------

/** The jagged two-tone burst star, rasterised row by row (run-length merged so the fill count stays small). */
function drawBurstStar(ctx, cx, cy, t, seed) {
  const s = burstScale(t);
  if (s <= 0.02) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const outer = R0 * s;
  const boil = Math.floor(t * 12);
  const rot = -0.1 + (t > GO ? (t - GO) * 3 : 0);
  const spikes = spikesOf(S).map((q, i) => q.r * (1 + (rand(S, i, 700 + boil) - 0.5) * 0.08));
  const M = spikes.length;
  const reach = Math.ceil(outer + 3);
  const X0 = Math.round(cx);
  const Y0 = Math.round(cy);
  const colorAt = (dx, dy) => {
    const d = Math.hypot(dx, dy / 0.82);
    let u = ((((Math.atan2(dy / 0.82, dx) - rot) / TAU) % 1) + 1) % 1;
    u *= M;
    const i = Math.floor(u) % M;
    const f = u - Math.floor(u);
    const rad = spikes[i] + (spikes[(i + 1) % M] - spikes[i]) * f;
    const e = d / rad;
    if (e > reach) return null;
    if (e > outer) return INK;
    if (e > outer * 0.66 + 2) return dx * 0.6 + dy * 0.8 > outer * 0.25 && (X0 + Math.round(dx) + (Y0 + Math.round(dy)) * 2) % 4 === 0 && (Y0 + Math.round(dy)) % 2 === 0 ? C[4] : C[5];
    if (e > outer * 0.66) return INK;
    return e > outer * 0.44 ? C[3] : C[4];
  };
  for (let dy = -reach; dy <= reach; dy += 1) {
    let runCol = null;
    let runStart = 0;
    for (let dx = -reach; dx <= reach + 1; dx += 1) {
      const col = dx <= reach ? colorAt(dx, dy) : null;
      if (col === runCol) continue;
      if (runCol !== null) {
        style(ctx, runCol, 1);
        ctx.fillRect(X0 + runStart, Y0 + dy, dx - runStart, 1);
      }
      runCol = col;
      runStart = dx;
    }
  }
  // the burst's own glow, and a white-hot heart on the slam frames so the hit pixel itself reads as a flash
  glowPx(ctx, X0, Y0, outer * 1.3, C[5], 0.3 * Math.min(1, s));
  const fk = 1 - clamp(t / FLASH_END);
  if (fk > 0) {
    disc(ctx, X0, Y0, Math.max(1, Math.round(3 + 9 * fk)), WHITE, 0.92 * fk);
    glowPx(ctx, X0, Y0, 10 + 26 * fk, C[5], 0.75 * fk);
    sparkle(ctx, X0, Y0, Math.max(1, Math.round(2 + 3 * fk)), WHITE, C[5], fk);
    px(ctx, X0, Y0, WHITE, 1);
  }
}

/** The 16 action lines flying out and the ring of impact (both are radial/axis-aligned, so facing-invariant). */
function drawActionLines(ctx, cx, cy, t, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const q of linesOf(S)) {
    const u = (t - IN - q.t0) / 0.32;
    if (u <= 0 || u >= 1) continue;
    const r0 = (46 + 22 * ease.outCubic(u)) * q.r;
    const L = q.L * 0.7 * (1 - u);
    const ca = Math.cos(q.a);
    const sa = Math.sin(q.a) * 0.82;
    const x0 = cx + ca * r0;
    const y0 = cy + sa * r0;
    const x1 = cx + ca * (r0 + L);
    const y1 = cy + sa * (r0 + L);
    const xm = cx + ca * (r0 + L * 0.5);
    const ym = cy + sa * (r0 + L * 0.5);
    linePx(ctx, x0, y0, xm, ym, WHITE, 1);
    linePx(ctx, xm, ym, x1, y1, C[5], 0.9);
  }
  const ru = (t - IN) / 0.24;
  if (ru > 0 && ru < 1) {
    const r = 30 + 34 * ease.outCubic(ru);
    const thick = Math.max(1, Math.round(2.5 * (1 - ru)));
    ringPx(ctx, cx, cy, r, ru < 0.4 ? WHITE : C[5], 1.1 - ru, thick);
    if (thick > 1) ringPx(ctx, cx, cy, r - thick, C[3], 0.55 * (1 - ru), 1);
  }
}

/** The word: inked, deep-red extruded, warm-faced glyphs, drawn upright at the projected anchor + integer offsets. */
function drawWord(ctx, project, t, options) {
  const hit = hitWorldOf(options);
  const anchor = projectWorld(project, hit);
  const layout = wordLayoutAt(t, options);
  if (layout.away >= 1) return;
  const cx = Math.round(anchor.x);
  const cy = Math.round(anchor.y);
  for (const letter of layout.letters) {
    if (!letter.visible || letter.alpha <= 0) continue;
    const x = cx + letter.dx;
    const y = cy + letter.dy;
    // a thick ink edge and a deep red extrusion, then the ink outline and the warm face (upstream draw order)
    for (let d = 4; d >= 1; d -= 1) {
      glyphRun(ctx, letter.ch, x + d, y + d, { scale: SCALE, color: d >= 3 ? INK : C[1], alpha: letter.alpha });
    }
    for (const [ox, oy] of [
      [-2, 0],
      [2, 0],
      [0, -2],
      [0, 2],
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      glyphRun(ctx, letter.ch, x + ox, y + oy, { scale: SCALE, color: INK, alpha: letter.alpha });
    }
    // the face: white-hot on top, warm gold toward the foot of each glyph (row-major, integer rows)
    const rows = FONT[letter.ch] ?? FONT[" "];
    for (let row = 0; row < 5; row += 1) {
      const color = row < 2 ? C[6] : row < 3 ? C[5] : C[4];
      style(ctx, color, letter.alpha);
      for (let col = 0; col < 3; col += 1) {
        if (rows[row][col] !== "1") continue;
        ctx.fillRect(x + col * SCALE, y + row * SCALE, SCALE, SCALE);
      }
    }
  }
}

/** The snap-away scatter: little four-point stars flying out from the burst centre and dying. */
function drawScatter(ctx, project, t, options, seed) {
  const hit = hitWorldOf(options);
  const anchor = projectWorld(project, hit);
  for (const star of scatterStateAt(t, seed)) {
    const x = anchor.x + star.x;
    const y = anchor.y + star.y;
    const size = Math.max(0, Math.round(star.size * star.k));
    const a = Math.min(1, star.k * 1.6);
    style(ctx, star.col, a);
    if (size >= 1) {
      ctx.fillRect(Math.round(x - size), Math.round(y), size * 2 + 1, 1);
      ctx.fillRect(Math.round(x), Math.round(y - size), 1, size * 2 + 1);
      px(ctx, x - 1, y - 1, WHITE, a * 0.8);
      px(ctx, x + 1, y + 1, WHITE, a * 0.8);
    } else {
      px(ctx, x, y, star.col, a);
    }
    if (star.k > 0.5) glowPx(ctx, x, y, 4, star.col, 0.25 * a);
  }
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, text?:string}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const hit = hitWorldOf(options);
  const groundPoint = { x: hit.x, y: hit.y };
  const items = [];

  // The burst (star + flash + action lines + impact ring) rides the target's depth slot in front of the character.
  if (time < END) {
    items.push(
      worldItem(
        "cartoon-pow-burst",
        groundPoint,
        (ctx, project) => {
          const anchor = projectWorld(project, hit);
          const shake = shakeOf(time);
          const cx = Math.round(anchor.x + shake.x);
          const cy = Math.round(anchor.y + shake.y);
          drawBurstStar(ctx, cx, cy, time, seed);
          drawActionLines(ctx, cx, cy, time, seed);
        },
        { actor: "target", relativeOrder: 1 },
      ),
    );
  }

  // The word is screen-layer UI anchored to the projected hit point: upright, native integer size.
  if (time > IN + 0.03 && time < GO + (END - GO - 0.04)) {
    items.push(screenItem("cartoon-pow-word", (ctx, project) => drawWord(ctx, project, time, { ...options, seed })));
  }

  // The snap-away scatter outlives the squeeze and is the one-shot's tail content.
  if (time >= GO && time < GO + 0.43) {
    items.push(
      worldItem("cartoon-pow-scatter", groundPoint, (ctx, project) => drawScatter(ctx, project, time, options, seed), {
        actor: "target",
        relativeOrder: 1,
      }),
    );
  }
  return items;
}

/** Side-view original player (vendored pixelfx explosions/cartoon-pow, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "dark",
  });
}

// ---- recorder (debug parity: the recorded plan is byte-identical to what the host draws) ------------

function recorderCtx() {
  const calls = [];
  let fillStyle = "#000000";
  let globalAlpha = 1;
  return {
    calls,
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(value) {
      fillStyle = String(value);
    },
    get globalAlpha() {
      return globalAlpha;
    },
    set globalAlpha(value) {
      globalAlpha = Number.isFinite(value) ? value : 1;
    },
    set globalCompositeOperation(_value) {},
    fillRect(x, y, w, h) {
      calls.push({ x, y, w, h, color: fillStyle, alpha: globalAlpha });
    },
  };
}

function projectFn(project) {
  return typeof project === "function" ? project : ({ x, y, z = 0 }) => ({ x: 160 + x, y: 112 + y * 0.55 - z * 0.85 });
}

/** Ordered screen fills the burst item paints at t (needs the host projection). */
export function paintBurstAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const recorder = recorderCtx();
  const anchor = projectFn(project)(hitWorldOf(options));
  const shake = shakeOf(time);
  const cx = Math.round(anchor.x + shake.x);
  const cy = Math.round(anchor.y + shake.y);
  drawBurstStar(recorder, cx, cy, time, seed);
  drawActionLines(recorder, cx, cy, time, seed);
  return { calls: recorder.calls, centre: { x: cx, y: cy } };
}

/** Ordered screen fills the word item paints at t, plus its layout box (needs the host projection). */
export function paintWordAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const recorder = recorderCtx();
  const anchor = projectFn(project)(hitWorldOf(options));
  const layout = wordLayoutAt(time, options);
  drawWord(recorder, projectFn(project), time, options);
  const box = wordSize(layout.text, SCALE);
  return {
    calls: recorder.calls,
    layout,
    anchor: { x: Math.round(anchor.x), y: Math.round(anchor.y) },
    box,
  };
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    slam: IN,
    go: GO,
    end: END,
    duration: DURATION,
    hitTime: HIT_T,
    starRadius: R0,
    spikes: SPIKE_COUNT,
    letterDt: LETTER_DT,
    letterIn: LETTER_IN,
    wordScale: SCALE,
    flashEnd: FLASH_END,
  }),
  burstScale,
  shakeOf,
  hitWorldOf,
  wordOf,
  wordSize,
  wordLayoutAt,
  spikesOf,
  linesOf,
  scatterOf,
  scatterStateAt,
  paintBurstAt,
  paintWordAt,
  font: FONT,
  palette: C,
});