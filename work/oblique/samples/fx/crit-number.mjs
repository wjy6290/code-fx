// Sample — pixelfx ui/crit-number, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ui/crit-number.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: `CRIT 128!` slams in huge and white over a jagged
// starburst with a hard whole-pixel shake and speed lines, cools to fire, holds while a shine sweeps the word,
// then pops into a ring of sparks (1.5 s one-shot).
//
// Oblique rebuild — HUD text anchored to a world hit point:
//   * the hit instant is HIT_T = 0; `resolveAnchor("target","hit",0)` is queried once at that fixed time and only
//     turned into design pixels by the host `project` inside the item draw, so jumping to any frame yields the
//     same text anchor;
//   * the number is drawn with `lib/pixel.mjs` `pixelText` (integer 3→2 scale steps of 6/5/4 design px per font
//     pixel, dark outline + drop shadow) and the CRIT tag with a local 3x5 uppercase table (the shared font only
//     ships digits/symbols) — both are axis-aligned on the integer design grid, so the HUD text keeps its native
//     size and never shears/scales with the oblique projection;
//   * the starburst, speed lines, shake, sparks, embers and pop ring are screen-space design pixels: the whole
//     effect is a HUD composite drawn after the world pass and is readable at any of the eight facings;
//   * the number's motion (slam from above, hold, lift + fade into the pop) is a closed-form function of t.
//
// The frame is a pure function of (t, seed, facing, resolveAnchor).

import { clamp, ease, rand, randRange, sanitizeSeed, seg, smooth, TAU } from "../lib/math.mjs";
import { ellipseRing, glowPx, linePx, pixel, pixelText, px, sparkle, style, textPixelSize } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ui/crit-number.js";

export const id = "crit-number";
export const name = "暴击数字";
export const referenceEffectId = "pixelfx:ui/crit-number";
export const duration = 1.5;
export const loop = false;
export const defaultSeed = 3;
export const description =
  "命中点投影上的屏幕正立暴击文字：白色巨型数字砸下 + 锯齿星爆/速度线/整像素抖屏 → 冷却为火焰色、CRIT 标签盖章 → 高光扫过 → 1.06s 炸成星环火花；HUD 原生整数 scale，八方向字形不变。";

export const keyframes = Object.freeze([
  { t: 0.02, label: "白色巨型数字砸入" },
  { t: 0.1, label: "CRIT 标签盖章" },
  { t: 0.3, label: "星爆冷却 / 抖屏衰减" },
  { t: 0.5, label: "高光扫过" },
  { t: 0.94, label: "上浮淡出" },
  { t: 1.12, label: "炸成星环火花" },
  { t: 1.42, label: "余烬散尽" },
]);

// ---- timeline (seconds; mirrors the upstream file) ----------------------------------------------
const DURATION = 1.5;
const HIT_T = 0; // the hit itself: effect-local zero
const SLAM = 0.12; // the number drops from above and settles
const FADE = 0.94; // the number starts lifting/fading...
const POP = 1.06; // ...and pops into sparks (upstream POP)
const TAGOUT = 0.98; // the CRIT tag bursts (upstream TAGOUT)
const FOLD = 0.92; // the starburst folds away (upstream FOLD)
const SHAKE_LEN = 0.32; // hard whole-pixel shake length (upstream shake)
const BURST_R = 26; // starburst outer radius, design px
const BURST_SX = 1.3; // starburst horizontal stretch (upstream SX)
const SPARK_G = 260; // design px / s^2 for the thrown sparks
const MAX_TEXT = 9;

// A few easing shapes the shared lib does not ship (copied closed forms, used only inside this sample).
const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const easeInBack = (t, s = 1.70158) => (s + 1) * t * t * t - s * t * t;
const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;

// Upstream pixelfx `ui/crit-number.js` palette (MIT): a fire ramp, dark to white.
const FIRE = Object.freeze(["#2a0710", "#5e0f16", "#a3191c", "#e0401c", "#ff7b22", "#ffb93b", "#ffe68a", "#ffffff"]);
const WHITE = "#ffffff";
const TARGET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 13.2 });

// Local 3x5 uppercase table for the CRIT tag (lib/pixel.mjs only ships digits and a few symbols; a HUD label
// needs letters, and this adaptation still must stay integer-scale/axis-aligned — see the report).
const LETTERS_3X5 = Object.freeze({
  A: Object.freeze(["010", "101", "111", "101", "101"]),
  B: Object.freeze(["110", "101", "110", "101", "110"]),
  C: Object.freeze(["011", "100", "100", "100", "011"]),
  D: Object.freeze(["110", "101", "101", "101", "110"]),
  E: Object.freeze(["111", "100", "110", "100", "111"]),
  F: Object.freeze(["111", "100", "110", "100", "100"]),
  G: Object.freeze(["011", "100", "101", "101", "011"]),
  H: Object.freeze(["101", "101", "111", "101", "101"]),
  I: Object.freeze(["111", "010", "010", "010", "111"]),
  J: Object.freeze(["001", "001", "001", "101", "111"]),
  K: Object.freeze(["101", "101", "110", "101", "101"]),
  L: Object.freeze(["100", "100", "100", "100", "111"]),
  M: Object.freeze(["101", "111", "111", "101", "101"]),
  N: Object.freeze(["101", "111", "111", "111", "101"]),
  O: Object.freeze(["111", "101", "101", "101", "111"]),
  P: Object.freeze(["111", "101", "111", "100", "100"]),
  Q: Object.freeze(["111", "101", "101", "110", "011"]),
  R: Object.freeze(["111", "101", "111", "110", "101"]),
  S: Object.freeze(["011", "100", "010", "001", "110"]),
  T: Object.freeze(["111", "010", "010", "010", "010"]),
  U: Object.freeze(["101", "101", "101", "101", "111"]),
  V: Object.freeze(["101", "101", "101", "101", "010"]),
  W: Object.freeze(["101", "101", "111", "111", "101"]),
  X: Object.freeze(["101", "101", "010", "101", "101"]),
  Y: Object.freeze(["101", "101", "010", "010", "010"]),
  Z: Object.freeze(["111", "001", "010", "100", "111"]),
  " ": Object.freeze(["000", "000", "000", "000", "000"]),
});

// ---- text options --------------------------------------------------------------------------------

/** The displayed number: upstream default "128!", or the host's `options.text`. */
export function textOf(options = {}) {
  const raw = options.text === undefined || options.text === null ? "128!" : options.text;
  const text = String(raw).slice(0, MAX_TEXT);
  return text.length ? text : "128!";
}

/** The tag: upstream default "CRIT", or the host's `options.label`. */
export function labelOf(options = {}) {
  const raw = options.label === undefined || options.label === null ? "CRIT" : options.label;
  return String(raw).slice(0, 8).toUpperCase();
}

/** The committed hit point (world space) — queried at the fixed hit time, never at the current frame. */
export function hitWorldOf(options = {}) {
  return anchorOf(options.resolveAnchor, "target", "hit", HIT_T, TARGET_FALLBACK);
}

// ---- integer HUD state ---------------------------------------------------------------------------

/** The number's integer glyph scale: huge and white on the slam, then the settled 4 px/font-pixel HUD size. */
export function scaleAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= POP - 0.06) return 5; // the pop stretches it one step before it vanishes
  if (time < 0.045) return 6;
  if (time < 0.11) return 5;
  return 4;
}

/** The upward "lift into the pop" progress (0..1); the tag leaves on its own beat a little earlier. */
export const liftProgress = (t) => seg(clamp(Number.isFinite(t) ? t : 0, 0, DURATION), FADE, POP);

/**
 * Whole-pixel screen shake (integer design px): a hard decaying jitter for the first 0.32 s, then exactly zero
 * so the settled beat can be anchored precisely.
 */
export function shakeAt(t, seed = defaultSeed) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= SHAKE_LEN) return { x: 0, y: 0 };
  const S = sanitizeSeed(seed, defaultSeed);
  const amp = 4 * (1 - time / SHAKE_LEN) * 1.7;
  const ph1 = rand(S, 1, 31) * TAU;
  const ph2 = rand(S, 2, 32) * TAU;
  return {
    x: Math.round(Math.sin(time * 61 + ph1) * amp * 0.7 + Math.sin(time * 137 + ph2) * amp * 0.3),
    y: Math.round(Math.sin(time * 73 + ph2) * amp * 0.55 + Math.sin(time * 151 + ph1) * amp * 0.2),
  };
}

/** The shine sweep position across the word (0..1), or null when no shine is active. */
export function shineProgress(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const k = seg(time, 0.36, 0.62);
  return k > 0 && k < 1 ? easeInOutSine(k) : null;
}

/** Complete HUD state at effect-local time t (the single source of truth for the sample and the tests). */
export function stateAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const outFade = liftProgress(time);
  const scale = scaleAt(time);
  const dy = -10 * (1 - ease.outCubic(seg(time, 0, SLAM))) - 16 * ease.inQuad(outFade);
  const alpha = 1 - outFade;
  const white = time < 0.035 ? 1 : time < 0.07 ? 0.5 : 0;
  const labelOn = time >= 0.09 && time < TAGOUT;
  const labelScale = time < 0.125 ? 3 : 2;
  // Keep the plate/label offset on the integer pixel grid: labelDy is added to an already-rounded anchor
  // y before the tag's 1-px row fills, so a fractional offset would leak half-pixel rows (integration gate).
  const labelDy = Math.round(-4 * seg(time, TAGOUT - 0.06, TAGOUT));
  return {
    time,
    scale,
    dy,
    dx: 0,
    alpha,
    outFade,
    white,
    shake: shakeAt(time),
    shine: shineProgress(time),
    visible: alpha > 0.01,
    labelOn,
    labelScale,
    labelDy,
  };
}

// ---- 3x5 letter runs (CRIT tag) ------------------------------------------------------------------

function letterLayout(text, scale, spacing = 1) {
  const chars = [...String(text)];
  return {
    chars,
    scale,
    spacing,
    cols: chars.length ? chars.length * 3 + (chars.length - 1) * spacing : 0,
    width: chars.length ? (chars.length * 3 + (chars.length - 1) * spacing) * scale : 0,
    height: 5 * scale,
  };
}

function letterCells(layout) {
  const cells = new Map();
  layout.chars.forEach((ch, index) => {
    const rows = LETTERS_3X5[ch] ?? LETTERS_3X5[" "];
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 3; col += 1) {
        if (rows[row][col] !== "1") continue;
        const cx = index * (3 + layout.spacing) + col;
        cells.set(`${cx},${row}`, { cx, row, col, index });
      }
    }
  });
  return cells;
}

/** The CRIT tag plate box at time t, in design pixels (null when the tag is off). */
export function labelBoxAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const state = stateAt(time);
  if (!state.labelOn) return null;
  const anchor = projectFn(project)(hitWorldOf(options));
  const layout = letterLayout(labelOf(options), state.labelScale);
  const cx = Math.round(anchor.x + state.dx + state.shake.x) + 2;
  const cy = Math.round(anchor.y + state.dy + state.shake.y) - 32 + state.labelDy;
  return {
    x: cx - Math.floor(layout.width / 2) - 4,
    y: cy - Math.floor(layout.height / 2) - 3,
    width: layout.width + 8,
    height: layout.height + 5,
    layout,
    cx,
    cy,
  };
}

function drawTag(ctx, options, state, anchor, alpha) {
  const layout = letterLayout(labelOf(options), state.labelScale);
  const cx = Math.round(anchor.x + state.dx + state.shake.x) + 2;
  const cy = Math.round(anchor.y + state.dy + state.shake.y) - 32 + state.labelDy;
  const x0 = cx - Math.floor(layout.width / 2) - 4;
  const y0 = cy - Math.floor(layout.height / 2) - 3;
  const w = layout.width + 8;
  const h = layout.height + 5;
  // a leaning dark plate with a lit top edge (upstream `tag`)
  const lean = 3;
  for (let y = y0 - 1; y <= y0 + h; y += 1) {
    const shift = Math.round((lean * (y0 + h - y)) / Math.max(1, h));
    style(ctx, FIRE[0], alpha);
    ctx.fillRect(x0 - 1 + shift, y, w + 2, 1);
    style(ctx, y === y0 || y === y0 + 1 ? FIRE[4] : y === y0 + h ? FIRE[1] : FIRE[2], alpha);
    ctx.fillRect(x0 + shift, y, w, 1);
  }
  // the letters: white-hot top, gold bottom
  const cells = letterCells(layout);
  const s = state.labelScale;
  const has = (x, y) => cells.has(`${x},${y}`);
  for (const cell of cells.values()) {
    const x = x0 + 4 + cell.cx * s;
    const y = y0 + 3 + cell.row * s;
    const color = cell.row === 0 ? WHITE : cell.row === 4 ? FIRE[4] : cell.row === 1 ? FIRE[6] : FIRE[5];
    style(ctx, color, alpha);
    ctx.fillRect(x, y, s, s);
    if (!has(cell.cx - 1, cell.row)) {
      style(ctx, FIRE[6], alpha);
      ctx.fillRect(x, y, s, s);
    }
  }
}

// ---- starburst -----------------------------------------------------------------------------------

/** Upstream `starburst()`: a spiky polygon sampled on the integer design grid, cooling by heat. */
function drawStarburst(ctx, cx, cy, radius, rot, tips, heat, boil, alpha) {
  if (radius < 2 || alpha <= 0) return;
  const n = tips.length;
  const vertices = [];
  for (let i = 0; i < n * 2; i += 1) {
    const angle = rot + (i * Math.PI) / n;
    const r = radius * (i % 2 ? 0.6 + tips[i >> 1].dip : tips[i >> 1].len * (1 + 0.14 * (rand(boil, i) - 0.5)));
    vertices.push([Math.cos(angle) * r, Math.sin(angle) * r]);
  }
  const step = Math.PI / n;
  const edge = (dx, dy) => {
    let angle = Math.atan2(dy, dx) - rot;
    angle -= Math.floor(angle / TAU) * TAU;
    const i = Math.min(vertices.length - 1, Math.floor(angle / step));
    const [x0, y0] = vertices[i];
    const [x1, y1] = vertices[(i + 1) % vertices.length];
    const ex = x1 - x0;
    const ey = y1 - y0;
    const den = dx * ey - dy * ex;
    return Math.abs(den) < 1e-9 ? Math.hypot(x0, y0) : (x0 * ey - y0 * ex) / den;
  };
  const M = Math.ceil(radius * 1.15 + 2);
  const spanX = Math.ceil(M * BURST_SX);
  for (let oy = -M; oy <= M; oy += 1) {
    for (let ox = -spanX; ox <= spanX; ox += 1) {
      const dx = ox / BURST_SX;
      const dy = oy;
      const d = Math.hypot(dx, dy);
      if (d < 0.01) {
        px(ctx, cx, cy, WHITE, alpha);
        continue;
      }
      const L = edge(dx / d, dy / d);
      const gap = (L - d) * (1 + 0.3 * Math.abs(dx / d));
      if (gap < 0) continue;
      let color;
      if (heat > 0.85) color = gap < 1 ? FIRE[6] : WHITE;
      else if (gap < 1) color = FIRE[1];
      else if (gap < 2.2) color = heat > 0.3 ? WHITE : FIRE[6];
      else if (gap < 3.4) color = heat > 0.3 ? FIRE[6] : FIRE[5];
      else if (gap >= 6 && gap < 7) color = heat > 0.5 ? WHITE : FIRE[4];
      else {
        const angle = Math.atan2(dy, dx) - rot;
        const spoke = Math.abs((((angle / TAU) * n + 0.5) % 1) - 0.5) * (TAU / n) * d;
        const q = d / L;
        if (spoke < 0.6 && q > 0.25) color = heat > 0.5 ? WHITE : q > 0.6 ? FIRE[5] : FIRE[4];
        else {
          const idx = Math.round((q > 0.72 ? 3 : q > 0.45 ? 4 : 5) - heat * 5);
          color = idx <= 0 ? WHITE : [WHITE, FIRE[6], FIRE[5], FIRE[4], FIRE[3], FIRE[2]][idx];
        }
      }
      px(ctx, cx + ox, cy + oy, color, alpha);
    }
  }
}

/** Speed lines thrown out round the slam (screen design px). */
function drawSpeedLines(ctx, cx, cy, t, seed, alpha) {
  const k = t / 0.24;
  if (k <= 0 || k >= 1) return;
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 18; i += 1) {
    const angle = (i / 18) * TAU + randRange(S, i, 41, -0.1, 0.1);
    const r0 = randRange(S, i, 42, 31, 34) * (1 + 0.5 * easeOutExpo(k));
    const length = randRange(S, i, 43, 8, 15) * (1 - k) + 2;
    const ca = Math.cos(angle) * 1.2;
    const sa = Math.sin(angle) * 0.92;
    linePx(ctx, cx + ca * r0, cy + sa * r0, cx + ca * (r0 + length * 0.5), cy + sa * (r0 + length * 0.5), k < 0.3 ? WHITE : FIRE[6], alpha);
    linePx(ctx, cx + ca * (r0 + length * 0.5), cy + sa * (r0 + length * 0.5), cx + ca * (r0 + length), cy + sa * (r0 + length), FIRE[6], alpha * 0.8);
  }
}

// ---- particle field (slam sparks / shards / embers / pop sparks) ----------------------------------

function drawStar(ctx, x, y, arm, color, tip, alpha) {
  if (alpha <= 0.01) return;
  if (arm < 1) {
    px(ctx, x, y, color, alpha);
    return;
  }
  sparkle(ctx, x, y, arm, color, tip, alpha);
}

function drawParticles(ctx, cx, cy, t, seed, alpha) {
  const S = sanitizeSeed(seed, defaultSeed);
  // the slam: 30 sparks thrown out (upstream 30 P.SPARK) — ballistic design pixels
  if (t < 0.9) {
    for (let i = 0; i < 30; i += 1) {
      const life = randRange(S, i, 51, 0.12, 0.32);
      if (t > life) continue;
      const angle = randRange(S, i, 52, 0, TAU);
      const speed = randRange(S, i, 53, 140, 260);
      const age = t;
      const x = cx + Math.cos(angle) * speed * 1.1 * age;
      const y = cy + Math.sin(angle) * speed * 0.9 * age + 0.5 * SPARK_G * age * age;
      const fade = clamp(1 - age / life);
      linePx(ctx, x, y, x - Math.cos(angle) * speed * 0.012, y - Math.sin(angle) * speed * 0.012, i % 4 ? FIRE[5] : WHITE, fade * alpha);
      px(ctx, x, y, WHITE, fade * alpha);
    }
  }
  // 10 spinning shards (upstream Bits.SHARD)
  if (t < 0.6) {
    for (let i = 0; i < 10; i += 1) {
      const life = randRange(S, i, 61, 0.3, 0.5);
      if (t > life) continue;
      const angle = randRange(S, i, 62, 0, TAU);
      const speed = randRange(S, i, 63, 90, 170);
      const age = t;
      const x = cx + Math.cos(angle) * speed * 1.1 * age;
      const y = cy + Math.sin(angle) * speed * age + 0.5 * (SPARK_G * 1.4) * age * age;
      const spin = randRange(S, i, 64, 0, TAU) + age * randRange(S, i, 65, -24, 24);
      const dx = Math.cos(spin) * 2;
      const dy = Math.sin(spin) * 2;
      linePx(ctx, x - dx, y - dy, x + dx, y + dy, i % 2 ? FIRE[6] : FIRE[5], clamp(1 - age / life) * alpha);
    }
  }
  // embers lift off the burst while it holds (upstream EMBER spawner)
  for (let i = 0; i < 16; i += 1) {
    const t0 = 0.12 + i * 0.05;
    const life = randRange(S, i, 71, 0.5, 0.9);
    const age = t - t0;
    if (age <= 0 || age >= life) continue;
    const angle = randRange(S, i, 72, -Math.PI * 0.85, -Math.PI * 0.15);
    const dist = randRange(S, i, 73, 14, 28);
    const speed = randRange(S, i, 74, 18, 45);
    const x = cx + Math.cos(angle) * dist * BURST_SX + randRange(S, i, 75, -6, 6) * age;
    const y = cy + Math.sin(angle) * dist + age * -speed;
    px(ctx, x, y, i % 3 ? FIRE[5] : FIRE[6], clamp(1 - age / life) * 0.9 * alpha);
  }
  // the pop at POP: 14 stars + 8 sparks + a ring, then a cool ring of dust
  const popAge = t - POP;
  if (popAge >= 0 && popAge < 0.44) {
    for (let i = 0; i < 14; i += 1) {
      const life = i === 0 ? 0.44 : 0.44 - i * 0.008;
      if (popAge > life) continue;
      const angle = (i / 14) * TAU + randRange(S, i, 81, -0.15, 0.15);
      const speed = randRange(S, i, 82, 60, 130);
      const bx = cx + Math.cos(angle) * 10 * BURST_SX;
      const by = cy + Math.sin(angle) * 7;
      const x = bx + Math.cos(angle) * speed * BURST_SX * popAge;
      const y = by + Math.sin(angle) * speed * popAge + 0.5 * SPARK_G * popAge * popAge;
      drawStar(ctx, x, y, i % 3 ? 0 : 2, i % 3 ? FIRE[6] : WHITE, FIRE[5], clamp(1 - popAge / life) * alpha);
    }
    for (let i = 0; i < 8; i += 1) {
      const life = randRange(S, i, 83, 0.15, 0.3);
      if (popAge > life) continue;
      const angle = randRange(S, i, 84, 0, TAU);
      const speed = randRange(S, i, 85, 120, 240);
      const x = cx + Math.cos(angle) * speed * popAge;
      const y = cy + Math.sin(angle) * speed * popAge - 30 * popAge + 0.5 * SPARK_G * popAge * popAge;
      px(ctx, x, y, WHITE, clamp(1 - popAge / life) * alpha);
    }
    const ringK = popAge / 0.26;
    if (ringK > 0 && ringK < 1) {
      ellipseRing(ctx, cx, cy, (6 + 22 * ease.outCubic(ringK)) * BURST_SX, 6 + 22 * ease.outCubic(ringK), ringK < 0.4 ? WHITE : FIRE[6], clamp(1.2 - ringK) * alpha);
    }
  }
  // the CRIT tag bursting into sparkles at TAGOUT (upstream)
  const tagAge = t - TAGOUT;
  if (tagAge >= 0 && tagAge < 0.22) {
    for (let i = 0; i < 6; i += 1) {
      const life = randRange(S, i, 91, 0.25, 0.4);
      if (tagAge > life) continue;
      const angle = randRange(S, i, 92, 0, TAU);
      const speed = randRange(S, i, 93, 20, 55);
      const x = cx - 10 + Math.cos(angle) * speed * tagAge;
      const y = cy - 20 + Math.sin(angle) * speed * tagAge - 15 * tagAge;
      drawStar(ctx, x, y, i ? 0 : 1, i ? FIRE[6] : WHITE, FIRE[5], clamp(1 - tagAge / life) * alpha);
    }
  }
}

// ---- drawing: the two screen items ---------------------------------------------------------------

function drawBurstItem(ctx, project, t, seed, hitWorld) {
  const anchor = project(hitWorld);
  const cx = Math.round(anchor.x);
  const cy = Math.round(anchor.y);
  const S = sanitizeSeed(seed, defaultSeed);
  // jagged starburst: grows on the slam, cools from white to fire, folds away at FOLD
  const grow = t < 0.04 ? 1.25 : 1 + 0.1 * Math.exp(-(t - 0.04) * 14);
  const fold = 1 - easeInBack(clamp(seg(t, FOLD - 0.12, FOLD)), 2.4);
  const heat = t < 0.035 ? 1 : clamp(1 - (t - 0.035) / 0.12);
  const breathe = 1 + 0.04 * Math.sin(t * 16);
  if (fold > 0.02) {
    const tips = Array.from({ length: 13 }, (_, i) => ({ len: randRange(S, i, 101, 0.86, 1.12), dip: randRange(S, i, 102, -0.06, 0.06) }));
    drawStarburst(ctx, cx, cy, BURST_R * grow * fold * breathe, -Math.PI / 2 + 0.25 * t, tips, heat, t < 0.2 ? 0 : Math.floor(t * 10), 1);
  }
  // speed lines + the slam ring
  drawSpeedLines(ctx, cx, cy, t, seed, 1);
  const ringK = t / 0.26;
  if (ringK > 0 && ringK < 1) {
    const rr = 30 + 22 * ease.outCubic(ringK);
    ellipseRing(ctx, cx, cy, rr * BURST_SX, rr, ringK < 0.35 ? WHITE : FIRE[6], clamp(1.2 - ringK));
  }
  // white flash of the slam (upstream lights) then a hot pulse while it holds
  if (t < 0.12) glowPx(ctx, cx, cy, 26, WHITE, 0.5 * (1 - t / 0.12));
  const hold = smooth(0, 0.1, t) * (1 - smooth(FOLD - 0.1, POP + 0.1, t));
  if (hold > 0.02) glowPx(ctx, cx, cy, 30, FIRE[4], 0.14 * hold * (1 + 0.2 * Math.sin(t * 16)));
  // the shake is applied to the burst and the text together (upstream shakes both)
  drawParticles(ctx, cx, cy, t, seed, 1);
  // the cool-down dust the pop leaves behind: it keeps fading until the very end of the one-shot, so the last
  // frame before `duration` still paints (one-shot tail, BATCH1-CONTRACT §7)
  if (t >= POP) {
    const settle = seg(t, POP, DURATION);
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * TAU + 0.4;
      const x = cx + Math.cos(angle) * (10 + 20 * settle);
      const y = cy + Math.sin(angle) * (6 + 12 * settle) + 8 * settle;
      px(ctx, x, y, i % 2 ? FIRE[4] : FIRE[5], clamp(0.55 * (1 - settle) + 0.05));
      if (i % 3 === 0) glowPx(ctx, x, y, 4, FIRE[3], 0.12 * (1 - settle));
    }
  }
}

/**
 * Draw integer-scale pixel text with a thin (1 design px) dark rim: the shared `pixelText` outline is one font
 * pixel thick (scale design px), which is far too heavy on the huge slam glyphs, so the rim is built from eight
 * offset copies of the same integer-glyph run instead. Every fill stays a scale x scale cell.
 */
function pixelTextRimmed(ctx, text, x, y, opts) {
  const scale = opts.scale;
  const base = { scale, spacing: opts.spacing ?? 1, color: opts.rim, alpha: opts.alpha, shadow: null, outline: null, align: "left" };
  for (const [dx, dy] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    pixelText(ctx, text, x + dx, y + dy, base);
  }
  return pixelText(ctx, text, x, y, { scale, spacing: opts.spacing ?? 1, color: opts.color, alpha: opts.alpha, shadow: opts.shadow ?? null, outline: null, align: "left" });
}

/** The integer integer cell box of the number's glyph run at time t (shared by drawing + telemetry). */
function numberGlyphRun(t, options, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const state = stateAt(time);
  const text = textOf(options);
  const size = textPixelSize(text, { scale: state.scale, spacing: 1 });
  const anchor = projectFn(project)(hitWorldOf(options));
  const x = Math.round(anchor.x + state.dx + state.shake.x) - Math.floor(size.width / 2);
  const y = Math.round(anchor.y + state.dy + state.shake.y) - Math.floor(size.height / 2);
  return {
    state,
    text,
    size,
    box: { x, y, width: size.width, height: size.height, scale: state.scale, center: { x: x + Math.floor(size.width / 2), y: y + Math.floor(size.height / 2) } },
  };
}

/** The number's integer text box + its pixelText call, recorded so tests can verify the exact fills. */
function drawNumberText(ctx, t, options, project, state, anchor) {
  const run = numberGlyphRun(t, options, project);
  const { box, size } = run;
  if (!state.visible) return box;
  // a warm under-glow keeps the fire text readable over the starburst
  glowPx(ctx, box.center.x, box.center.y, 20, FIRE[3], 0.12 * state.alpha);
  const color = state.white >= 1 ? WHITE : state.white > 0 ? FIRE[6] : FIRE[4];
  pixelTextRimmed(ctx, run.text, box.x, box.y, {
    scale: box.scale,
    color,
    rim: FIRE[0],
    shadow: box.scale <= 4 ? FIRE[0] : null,
    alpha: state.alpha,
  });
  // the shine sweep: a thin diagonal glare crossing the word (upstream drawWord shine)
  if (state.shine !== null) {
    const shineX = box.x - 10 + (size.width + 26) * state.shine;
    const halfH = Math.floor(size.height / 2) + 5;
    for (let oy = -halfH; oy <= halfH; oy += 1) {
      const sx = shineX + oy * 0.35;
      if (sx < box.x - 3 || sx > box.x + size.width + 3) continue;
      px(ctx, sx, box.center.y + oy, WHITE, 0.5 * state.alpha);
      px(ctx, sx - 1, box.center.y + oy, FIRE[6], 0.35 * state.alpha);
    }
  }
  return box;
}

function drawTextItem(ctx, project, t, options, seed, hitWorld) {
  const state = stateAt(t);
  const anchor = project(hitWorld);
  if (!state.visible) return;
  // the word flashes white on the slam, then settles into fire; the label stamps a beat later
  drawNumberText(ctx, t, options, project, state, anchor);
  if (state.labelOn) {
    glowPx(ctx, Math.round(anchor.x + state.shake.x), Math.round(anchor.y + state.dy + state.shake.y) - 32, 16, FIRE[5], 0.25);
    drawTag(ctx, options, state, anchor, state.alpha);
  }
  void seed;
}

// ---- recorder + projection helpers ---------------------------------------------------------------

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

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, text?:string, label?:string}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the one-shot is empty from its duration on, by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const hitWorld = hitWorldOf(options);
  return [
    {
      // the starburst / speed lines / sparks behind the word
      id: "crit-number-burst",
      layer: "screen",
      draw(ctx, project) {
        drawBurstItem(ctx, project, time, seed, hitWorld);
      },
    },
    {
      // the upright HUD word + tag, drawn after the burst (and after the whole world pass)
      id: "crit-number-text",
      layer: "screen",
      draw(ctx, project) {
        drawTextItem(ctx, project, time, options, seed, hitWorld);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx ui/crit-number, MIT) for the horizontal reference canvas. */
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

// ---- test/telemetry hooks (not part of the sample interface) -------------------------------------

/** Ordered fills of only the integer pixelText glyph run (no glow/shine), for upright-pattern assertions. */
function paintGlyphsAt(t, options = {}, project) {
  const run = numberGlyphRun(t, options, project);
  const recorder = recorderCtx();
  if (run.state.visible) {
    const color = run.state.white >= 1 ? WHITE : run.state.white > 0 ? FIRE[6] : FIRE[4];
    pixelTextRimmed(recorder, run.text, run.box.x, run.box.y, {
      scale: run.box.scale,
      color,
      rim: FIRE[0],
      shadow: run.box.scale <= 4 ? FIRE[0] : null,
      alpha: run.state.alpha,
    });
  }
  return { state: run.state, box: run.box, calls: recorder.calls };
}

/** Ordered fills of only the pixelText number (integer-scale glyph cells), plus its integer box. */
function paintNumberAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const state = stateAt(time);
  const recorder = recorderCtx();
  const anchor = projectFn(project)(hitWorldOf(options));
  const box = drawNumberText(recorder, time, options, projectFn(project), state, anchor);
  return { state, box, calls: recorder.calls.filter((call) => call.w > 0) };
}

/** The number's integer text box at time t (anchor/centre assertions). */
function textBoxAt(t, options = {}, project) {
  return paintNumberAt(t, options, project).box;
}

/** Ordered fills of the whole text item (number + tag + shine). */
function paintTextAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const recorder = recorderCtx();
  drawTextItem(recorder, projectFn(project), time, options, sanitizeSeed(options.seed, defaultSeed), hitWorldOf(options));
  return { state: stateAt(time), calls: recorder.calls };
}

/** Ordered fills of the burst item. */
function paintBurstAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const recorder = recorderCtx();
  drawBurstItem(recorder, projectFn(project), time, sanitizeSeed(options.seed, defaultSeed), hitWorldOf(options));
  return { calls: recorder.calls };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    hitTime: HIT_T,
    slam: SLAM,
    fade: FADE,
    pop: POP,
    tagout: TAGOUT,
    fold: FOLD,
    shakeLen: SHAKE_LEN,
    burstRadius: BURST_R,
    burstStretch: BURST_SX,
  }),
  hitTime: HIT_T,
  hitWorldOf,
  textOf,
  labelOf,
  scaleAt,
  shakeAt,
  shineProgress,
  stateAt,
  labelBoxAt,
  paintGlyphsAt,
  paintNumberAt,
  paintTextAt,
  paintBurstAt,
  textBoxAt,
  palette: FIRE,
  letters: LETTERS_3X5,
  /** Local 3x5 uppercase table (the shared lib font is digits/symbols only) — documented adaptation. */
  layoutOf: letterLayout,
});