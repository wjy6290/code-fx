// Sample — pixelfx ui/level-up, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ui/level-up.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the pillar strands adapt Sprite Fusion's holy-light/power-up,
// MIT, Hugo Duprez, credited in the vendored file). Beats kept: gold gathers at the feet, the hero flashes and a
// pillar of light bursts up around it (rings climb the pillar, strands stream up, light streams in from all
// round), the hero is tinted/lit/haloed, then LEVEL UP! drops in letter by letter, a shine sweeps it and the
// letters pop away one by one (3.2 s one-shot).
//
// Oblique rebuild — the richest composite of the batch, split across the three layers:
//   * WORLD: a real light column at the target's feet (world z from 0 to PILLAR_TOP, projected through the host),
//     climbing rings (real world-space circles at height z, split into a back half drawn behind the target via
//     `relativeOrder:-1` and a front half drawn after it via `+1`), the release flare/speed-lines/sparks, rising
//     gold motes, and the gathering streaks that rush in along the floor before the release;
//   * ACTOR: the target's own body pixels (`ctx.characterPixels`) are tinted white-hot/gold and rimmed with a
//     flickering halo — a `+1` world overlay, so the sprite itself is never hidden (no replaceActor);
//   * SCREEN: the upright "LEVEL UP!" HUD word, its rays, the dropping-letter bounce, the sweeping shine and the
//     letter pop-away. Text is anchored to the projected target hit point but never scaled/sheared by the
//     projection: it keeps its native 3x5 integer HUD size at every facing.
//
// `characterPixels` is an optional host capability: without it the body tint/halo is skipped and the pillar,
// rings, motes and HUD word still draw (graceful legacy-host degradation).
//
// The frame is a pure function of (t, seed, facing, resolveAnchor, characterPixels).

import { clamp, ease, luma, rand, randRange, sanitizeSeed, seg, smooth, TAU } from "../lib/math.mjs";
import { groundDisc, groundRing, glowPx, linePx, px, sparkle, style, worldLine } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ui/level-up.js";

export const id = "level-up";
export const name = "升级光柱";
export const referenceEffectId = "pixelfx:ui/level-up";
export const duration = 3.2;
export const loop = false;
export const defaultSeed = 5;
export const description =
  "目标脚下金色流光汇聚 → 0.28s 白闪后光柱拔地而起、光环沿柱身攀爬、体表染金并描出光环边 → LEVEL UP! 逐字落下弹跳、高光扫过后逐字爆散；世界光柱/光环分前后层，HUD 字保持原生整数尺寸。";

export const keyframes = Object.freeze([
  { t: 0.14, label: "金色流光汇聚" },
  { t: 0.3, label: "释放：光柱拔起" },
  { t: 0.6, label: "光环攀爬 / 体表染金" },
  { t: 1.0, label: "LEVEL UP 落下" },
  { t: 1.24, label: "高光扫过" },
  { t: 2.3, label: "逐字爆散" },
  { t: 2.9, label: "余烬消散" },
]);

// ---- timeline (seconds; mirrors the upstream file) ----------------------------------------------
const DURATION = 3.2;
const REL = 0.28; // release: the pillar bursts up and the body flashes
const RET = 1.02; // the pillar starts lifting its foot / retracting
const GONE = 1.34; // the pillar is gone
const TOP = 72; // pillar height, world units
const PILLAR_HALF = 14; // pillar half-width at the base, world units
const HALO_STEP = 0.16; // a ring climbs the pillar every 0.16 s (upstream)
const HALO_LIFE = 0.6;
const WORD_DROP = 0.5; // the first letter starts falling
const STAG = 0.05; // ...the rest follow (upstream)
const LANDED = 1.06; // last letter has landed
const SHINE = 1.24; // a shine sweeps the word
const EXIT = 2.3; // the letters pop away one by one
const WORD_SCALE = 3; // fixed HUD font scale (design px per font pixel) — never projection-scaled
const BODY_FADE = 2.5; // the body light fades out
const MAX_TEXT = 14;

// Upstream pixelfx `ui/level-up.js` palette (MIT): a gold ramp, dark to white.
const GOLD = Object.freeze(["#2a1405", "#5c3008", "#9a5a0e", "#d48e18", "#f5b92c", "#ffde5e", "#fff4bc", "#ffffff"]);
const WHITE = "#ffffff";
const TARGET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 13.2 });
const FEET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 0 });

// A couple of easing shapes the shared lib does not ship (closed forms, local to this sample).
const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
const easeInQuad = (t) => t * t;
const easeOutQuad = (t) => t * (2 - t);
const easeInCubic = (t) => t * t * t;

// Local 3x5 uppercase table for the HUD word: lib/pixel.mjs only ships digits/symbols (see report), and this
// adaptation must still be integer-scale/axis-aligned HUD text.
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
  "!": Object.freeze(["010", "010", "010", "000", "010"]),
  ".": Object.freeze(["000", "000", "000", "000", "010"]),
  " ": Object.freeze(["000", "000", "000", "000", "000"]),
});

// ---- anchors / option text -----------------------------------------------------------------------

/** The committed world points: the target's feet (pillar/rings/motes) and hit (HUD word anchor). */
export function feetWorldOf(resolveAnchor, time = 0) {
  return anchorOf(resolveAnchor, "target", "feet", time, FEET_FALLBACK);
}
export function hitWorldOf(resolveAnchor, time = 0) {
  return anchorOf(resolveAnchor, "target", "hit", time, TARGET_FALLBACK);
}

/** The HUD word: upstream default "LEVEL UP!", or the host's `options.text`. */
export function textOf(options = {}) {
  const raw = options.text === undefined || options.text === null ? "LEVEL UP!" : options.text;
  const text = String(raw).slice(0, MAX_TEXT).toUpperCase();
  return text.length ? text : "LEVEL UP!";
}

// ---- pillar / rings / light state ----------------------------------------------------------------

/** Pillar geometry at time t: it bursts up from the feet, stands, then lifts its foot and vanishes. */
export function pillarAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const age = time - REL;
  if (age < 0 || time > GONE) return { alive: false, topZ: 0, botZ: 0, halfWidth: 0, alpha: 0, widthK: 0 };
  const topZ = TOP * easeOutExpo(clamp(age / 0.14));
  const botZ = TOP * easeInCubic(seg(time, RET, GONE));
  const widthK = 12 * (1 + 0.4 * Math.exp(-age * 10)) * (1 - 0.82 * smooth(RET - 0.12, RET + 0.16, time));
  const halfWidth = (widthK / 12) * PILLAR_HALF;
  return { alive: true, topZ, botZ, halfWidth, widthK, alpha: 1 - smooth(RET, GONE, time) };
}

/** The rings climbing the pillar at time t (each one is a real world-space circle at height z). */
export function ringsAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const rings = [];
  let h0 = REL + 0.03;
  while (h0 < RET - 0.1) {
    const k = (time - h0) / HALO_LIFE;
    if (k > 0 && k < 1) {
      const width = pillarAt(time).halfWidth;
      rings.push({
        born: h0,
        k,
        z: 2 + 55 * easeOutQuad(k),
        radius: (width * 1.45 + 4) * (1 - 0.4 * k),
        alpha: clamp((1 - k) * 1.4),
        width,
      });
    }
    h0 += HALO_STEP;
  }
  return rings;
}

/** How much of the gold body light is on (0..1): it ramps in before the release and fades out afterwards. */
export function litAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  return smooth(REL - 0.02, REL + 0.04, time) * (1 - smooth(RET, BODY_FADE, time));
}

/** The white-hot release flash on the body (1 right at the release, then gone in ~0.14 s). */
export function flashAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time < REL) return 0;
  return time < REL + 0.06 ? 1 : Math.exp(-(time - REL - 0.06) / 0.07);
}

/** Rays / shine around the HUD word. */
export function raysAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  return easeOutExpo(seg(time, LANDED, LANDED + 0.2)) * (1 - easeInQuad(seg(time, EXIT - 0.15, EXIT + 0.1)));
}

// ---- HUD word state (bounce-in / shine / pop-away) -----------------------------------------------

// Falling letters: a small bounce chain, closed form (upstream letters fall with gravity 1700 and bounce 0.3).
const DROP_G = 1700;
const DROP_H0 = -18;
const DROP_V0 = 60;
const DROP_T1 = (-DROP_V0 + Math.sqrt(DROP_V0 * DROP_V0 + 2 * DROP_G * -DROP_H0)) / DROP_G;
const DROP_IMPACT = DROP_V0 + DROP_G * DROP_T1;
const DROP_B1 = DROP_IMPACT * 0.3;
const DROP_T2 = (2 * DROP_B1) / DROP_G;
const DROP_B2 = DROP_B1 * 0.3;
const DROP_T3 = (2 * DROP_B2) / DROP_G;

/** Vertical offset (design px) of a letter `age` seconds after it starts falling (+down, 0 = the word row). */
export function dropOffset(age) {
  if (age <= 0) return DROP_H0;
  if (age < DROP_T1) return DROP_H0 + DROP_V0 * age + 0.5 * DROP_G * age * age;
  if (age < DROP_T1 + DROP_T2) {
    const a = age - DROP_T1;
    return -DROP_B1 * a + 0.5 * DROP_G * a * a;
  }
  if (age < DROP_T1 + DROP_T2 + DROP_T3) {
    const a = age - DROP_T1 - DROP_T2;
    return -DROP_B2 * a + 0.5 * DROP_G * a * a;
  }
  return 0;
}

function letterLayout(text, scale, spacing = 1) {
  const chars = [...String(text)];
  const cols = chars.length ? chars.length * 3 + (chars.length - 1) * spacing : 0;
  return { chars, scale, spacing, cols, width: cols * scale, height: 5 * scale };
}

function letterCells(layout) {
  const cells = new Map();
  let visible = 0;
  layout.chars.forEach((ch, charIndex) => {
    const rows = LETTERS_3X5[ch] ?? LETTERS_3X5[" "];
    const isSpace = ch === " ";
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 3; col += 1) {
        if (rows[row][col] !== "1") continue;
        const cx = charIndex * (3 + layout.spacing) + col;
        cells.set(`${cx},${row}`, { cx, row, col, charIndex, visibleIndex: isSpace ? -1 : visible });
      }
    }
    if (!isSpace) visible += 1;
  });
  return { cells, visible };
}

/** Complete HUD word state at effect-local time t (single source of truth for the sample and the tests). */
export function wordStateAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const text = textOf(options);
  const layout = letterLayout(text, WORD_SCALE);
  const { cells, visible } = letterCells(layout);
  const letters = [];
  let visibleIndex = 0;
  for (const ch of layout.chars) {
    if (ch === " ") continue;
    const born = WORD_DROP + visibleIndex * STAG;
    const age = time - born;
    const on = age >= 0;
    const popT = EXIT + visibleIndex * 0.04;
    const popU = clamp((time - popT) / 0.07);
    const gone = popU >= 1;
    let off = 0;
    let flash = 0;
    let alpha = 1;
    if (on) {
      off = dropOffset(age);
      if (age >= DROP_T1) flash = clamp(1 - (age - DROP_T1) / 0.12);
      if (popU > 0) {
        off -= 4 * popU;
        alpha = 1 - popU;
      }
    }
    letters.push({ index: visibleIndex, ch, born, on: on && !gone, alpha: on ? alpha : 0, off, flash, popU, gone });
    visibleIndex += 1;
  }
  const shineK = seg(time, SHINE, SHINE + 0.34);
  return {
    time,
    text,
    layout,
    letters,
    width: layout.width,
    height: layout.height,
    scale: WORD_SCALE,
    shineProgress: shineK > 0 && shineK < 1 ? easeInOutSine(shineK) : null,
    lettersOn: letters.filter((letter) => letter.on).length,
    lettersTotal: visible,
    cells,
  };
}

/** The upright HUD word's integer box at time t (needs the host projection for its world anchor). */
export function wordBoxAt(t, options = {}, project) {
  const state = wordStateAt(t, options);
  const anchor = projectFn(project)(hitWorldOf(options.resolveAnchor, clamp(Number.isFinite(t) ? t : 0, 0, DURATION)));
  const x0 = Math.round(anchor.x) - Math.floor(state.width / 2);
  const y0 = Math.round(anchor.y) - 30;
  return { x: x0, y: y0, width: state.width, height: state.height, scale: state.scale, center: { x: x0 + Math.floor(state.width / 2), y: y0 + Math.floor(state.height / 2) } };
}

/**
 * Draw the upright HUD word: per-cell integer fills with a 1-font-pixel outline/shadow, a row gradient, a lit
 * top edge, a shaded underside, a sweeping shine and the per-letter flash/alpha. No fractional coordinates ever
 * reach fillRect, and the glyph pattern never depends on facing or projection.
 */
function drawWord(ctx, state, shineX) {
  const { cells, scale } = state;
  const on = (cx, cy) => {
    const cell = cells.get(`${cx},${cy}`);
    if (!cell) return null;
    const letter = state.letters[cell.visibleIndex];
    return letter && letter.on ? { cell, letter } : null;
  };
  for (let cy = -1; cy <= 5; cy += 1) {
    for (let cx = -1; cx <= state.layout.cols; cx += 1) {
      const base = on(cx, cy);
      if (base) {
        const { cell, letter } = base;
        const v = (cy + 0.5) / 5;
        const idx = clamp(Math.floor((1 - v) * 4), 0, 3);
        let color = [GOLD[3], GOLD[4], GOLD[5], GOLD[6]][idx];
        if (cy === 0 && !on(cx, -1)) color = WHITE;
        else if (cy === 4 && !on(cx, 5)) color = GOLD[2];
        else if (!on(cx - 1, cy)) color = [GOLD[4], GOLD[5], GOLD[6], WHITE][idx];
        if (letter.flash > 0.6 || (letter.flash > 0.25 && cy < 2)) color = WHITE;
        if (shineX !== null) {
          const cellCx = state.wordX + cx * scale + scale / 2;
          const d = Math.abs(cellCx + cy * scale * 0.35 - shineX);
          if (d < scale * 0.75) color = WHITE;
          else if (d < scale * 1.6) color = GOLD[6];
        }
        style(ctx, color, letter.alpha);
        ctx.fillRect(state.wordX + cx * scale, state.wordY + Math.round(letter.off) + cy * scale, scale, scale);
        continue;
      }
      // outline: any 4-neighbour glyph cell keeps its letter's alpha
      let neighbor = null;
      for (const [dx, dy] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        const n = on(cx + dx, cy + dy);
        if (n) {
          neighbor = n;
          break;
        }
      }
      if (neighbor) {
        style(ctx, GOLD[0], neighbor.letter.alpha);
        ctx.fillRect(state.wordX + cx * scale, state.wordY + Math.round(neighbor.letter.off) + cy * scale, scale, scale);
        continue;
      }
      // drop shadow below-right
      const s = on(cx - 1, cy - 1);
      if (s) {
        style(ctx, GOLD[0], s.letter.alpha * 0.85);
        ctx.fillRect(state.wordX + cx * scale, state.wordY + Math.round(s.letter.off) + cy * scale, scale, scale);
      }
    }
  }
}

/** One-letter position in design px (used by tests/telemetry). */
export function letterBoxAt(t, index, options = {}, project) {
  const state = wordStateAt(t, options);
  const box = wordBoxAt(t, options, project);
  const letter = state.letters[index];
  if (!letter) return null;
  let cellCx = -1;
  for (const cell of state.cells.values()) {
    if (cell.visibleIndex === index) {
      cellCx = Math.min(cellCx === -1 ? Infinity : cellCx, cell.cx);
    }
  }
  if (cellCx < 0) return null;
  return {
    x: box.x + cellCx * state.scale,
    y: box.y + Math.round(letter.off),
    width: 3 * state.scale,
    height: 5 * state.scale,
    on: letter.on,
    alpha: letter.alpha,
    born: letter.born,
  };
}

// ---- drawing: world pillar / rings / gather / release / motes ------------------------------------

function drawPillar(ctx, project, t, seed, feet) {
  const pillar = pillarAt(t);
  if (!pillar.alive) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const zStep = 0.85;
  const top = Math.ceil(pillar.topZ);
  for (let z = Math.ceil(pillar.botZ); z <= top; z += 1) {
    const heightK = z / TOP;
    const center = project({ x: feet.x, y: feet.y, z });
    const fade = clamp((pillar.topZ - z) / 12) * (z > pillar.botZ ? 1 : 0.4) * pillar.alpha;
    if (fade <= 0.02) continue;
    const jitter = 0.9 * Math.sin(z * 0.2 + t * 12) + 0.6 * (rand(S, Math.round(z), 3) - 0.5);
    const wr = pillar.halfWidth * (1 - 0.3 * heightK) + jitter;
    const head = pillar.topZ - z < 3 && t - REL < 0.16;
    // the two flowing walls and the white core
    for (const side of [-1, 1]) {
      const wall = project({ x: feet.x + side * wr, y: feet.y, z });
      const run = ((z * 0.06 + t * 3.4 + (side > 0 ? 0.5 : 0)) % 1 + 1) % 1 < 0.78;
      const color = head ? WHITE : run ? GOLD[6] : GOLD[5];
      style(ctx, color, fade);
      ctx.fillRect(Math.round(wall.x), Math.round(wall.y), 1, 1);
      style(ctx, GOLD[4], fade * (run ? 0.5 : 0.25));
      ctx.fillRect(Math.round(wall.x) + side, Math.round(wall.y), 1, 1);
      if (run) {
        style(ctx, GOLD[5], fade * 0.8);
        ctx.fillRect(Math.round(wall.x) - side, Math.round(wall.y), 1, 1);
      }
    }
    // the core column
    style(ctx, WHITE, fade * 0.9);
    ctx.fillRect(Math.round(center.x), Math.round(center.y), 1, 1);
    style(ctx, GOLD[6], fade * 0.7);
    ctx.fillRect(Math.round(center.x) - 1, Math.round(center.y), 1, 1);
    if (rand(S, Math.round(z), 9) > 0.62) {
      style(ctx, GOLD[6], fade * 0.6);
      ctx.fillRect(Math.round(center.x) + 1, Math.round(center.y), 1, 1);
    }
    // strands of light streaming up in dashes
    if (heightK < 0.5 + rand(S, 7, 11) * 0.42) {
      for (let s = 0; s < 3; s += 1) {
        const ph = ((z + t * (170 + s * 50)) / (10 + s * 6) + rand(S, s, 12)) % 1;
        if (ph > 0.34) continue;
        const sx = (s - 1) * 0.55 * wr;
        const p = project({ x: feet.x + sx, y: feet.y, z });
        style(ctx, ph < 0.07 ? WHITE : GOLD[6 - (s % 2)], fade * 0.9);
        ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
      }
    }
  }
  // the glow the column throws
  const mid = project({ x: feet.x, y: feet.y, z: pillar.topZ * 0.45 });
  glowPx(ctx, mid.x, mid.y, 16, GOLD[5], 0.14 * pillar.alpha);
  const base = project({ x: feet.x, y: feet.y, z: 2 });
  glowPx(ctx, base.x, base.y, 12, WHITE, 0.16 * pillar.alpha);
}

function ringHalf(ctx, project, centerGround, ring, front, color, alpha) {
  if (alpha <= 0.02 || ring.radius < 1) return;
  const n = Math.max(24, Math.ceil(ring.radius * 4));
  let prev = null;
  for (let i = 0; i <= n; i += 1) {
    const a = (i / n) * TAU;
    const near = Math.sin(a) >= 0;
    if (near !== front) {
      prev = null;
      continue;
    }
    const q = project({ x: centerGround.x + Math.cos(a) * ring.radius, y: centerGround.y + Math.sin(a) * ring.radius, z: ring.z });
    if (prev) linePx(ctx, prev.x, prev.y, q.x, q.y, color, alpha);
    prev = q;
  }
}

function drawRings(ctx, project, t, feet, front) {
  const rings = ringsAt(t);
  for (let i = 0; i < rings.length; i += 1) {
    const ring = rings[i];
    const color = i % 2 === (front ? 0 : 1) ? WHITE : GOLD[5];
    ringHalf(ctx, project, feet, ring, front, color, ring.alpha * (front ? 1 : 0.75));
  }
}

/** Gold streaks gathering along the floor / in the air toward the target before the release. */
function drawGather(ctx, project, t, seed, feet) {
  if (t >= REL + 0.08) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const k = seg(t, 0.02, REL);
  // the floor spark gathering at the feet (upstream sparkle)
  const base = project({ x: feet.x, y: feet.y, z: 1 });
  const beat = 1 + 0.4 * Math.exp(-((t - REL * 0.6) ** 2) / 0.001);
  sparkle(ctx, base.x, base.y, (1 + 4 * k * k) * beat, GOLD[6], GOLD[5], 0.3 + 0.4 * k);
  glowPx(ctx, base.x, base.y, 10 + 8 * k, GOLD[4], 0.15 + 0.25 * k);
  // 26 streaks rush in from rings on the floor and in the air, then climb the hero in the last beat
  for (let i = 0; i < 26; i += 1) {
    const t0 = (i / 26) * (REL + 0.04);
    const u = clamp((t - t0) / 0.24);
    if (u <= 0 || u >= 1) continue;
    const angle = randRange(S, i, 21, 0, TAU);
    const radius = randRange(S, i, 22, 22, 60);
    const air = i % 3 === 2;
    const z0 = air ? randRange(S, i, 23, 2, 22) : 0.5;
    const start = { x: feet.x + Math.cos(angle) * radius, y: feet.y + Math.sin(angle) * radius, z: z0 };
    const target = air
      ? { x: feet.x + Math.cos(angle) * 2, y: feet.y + Math.sin(angle) * 2, z: 3 + randRange(S, i, 24, 4, 14) }
      : { x: feet.x + Math.cos(angle) * 1.5, y: feet.y + Math.sin(angle) * 1.5, z: 1 };
    const e = easeInQuad(u);
    const head = { x: start.x + (target.x - start.x) * e, y: start.y + (target.y - start.y) * e, z: start.z + (target.z - start.z) * e };
    const tailE = Math.max(0, e - 0.22);
    const tail = { x: start.x + (target.x - start.x) * tailE, y: start.y + (target.y - start.y) * tailE, z: start.z + (target.z - start.z) * tailE };
    const headPx = project(head);
    if (tailE > 0) worldLine(ctx, project, tail, head, rand(S, i, 25) > 0.5 ? GOLD[6] : GOLD[5], 0.5 + 0.5 * u);
    px(ctx, headPx.x, headPx.y, WHITE, 0.6 + 0.4 * u);
  }
}

/** The release: white flash, flare, speed lines and sparks thrown out round the hero. */
function drawRelease(ctx, project, t, seed, feet) {
  const age = t - REL;
  if (age < 0 || age > 0.32) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const hit = project({ x: feet.x, y: feet.y, z: 14 });
  const k = clamp(1 - age / 0.22);
  glowPx(ctx, hit.x, hit.y, 26 + 16 * k, WHITE, 0.35 * k);
  glowPx(ctx, hit.x, hit.y, 14, GOLD[5], 0.4 * k);
  // flare arms
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * TAU + 0.2;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const len = (12 + 10 * k) * (i % 2 ? 0.6 : 1);
    linePx(ctx, hit.x + ca * 4, hit.y + sa * 3, hit.x + ca * len, hit.y + sa * len * 0.8, i % 2 ? GOLD[6] : WHITE, 0.7 * k);
  }
  // 18 speed lines flung out horizontally along the floor
  for (let i = 0; i < 18; i += 1) {
    const angle = (i / 18) * TAU + randRange(S, i, 31, -0.12, 0.12);
    const speed = randRange(S, i, 32, 60, 110);
    const x = feet.x + Math.cos(angle) * speed * age;
    const y = feet.y + Math.sin(angle) * speed * age;
    const p = project({ x, y, z: 1 + randRange(S, i, 33, 0, 6) });
    const q = project({ x: x - Math.cos(angle) * 6, y: y - Math.sin(angle) * 6, z: 1 });
    linePx(ctx, q.x, q.y, p.x, p.y, i % 2 ? GOLD[6] : WHITE, 0.8 * k);
  }
  // 22 sparks thrown up out of the burst (world z ballistic)
  for (let i = 0; i < 22; i += 1) {
    const life = randRange(S, i, 34, 0.18, 0.32);
    if (age > life) continue;
    const angle = randRange(S, i, 35, -Math.PI * 0.9, -Math.PI * 0.1);
    const speed = randRange(S, i, 36, 40, 90);
    const wx = feet.x + Math.cos(angle) * speed * age * 0.6;
    const wy = feet.y + Math.sin(angle) * speed * age * 0.25;
    const wz = 4 + speed * 0.7 * age - 0.5 * 240 * age * age;
    if (wz < 0) continue;
    const p = project({ x: wx, y: wy, z: wz });
    px(ctx, p.x, p.y, i % 3 ? GOLD[5] : WHITE, clamp(1 - age / life));
  }
  // the floor ring the release throws
  const ringK = age / 0.3;
  if (ringK < 1) {
    ringHalf(
      ctx,
      project,
      feet,
      { z: 0.5, radius: 6 + 30 * ease.outCubic(ringK), alpha: 1 - ringK },
      true,
      GOLD[6],
      (1 - ringK) * 0.9,
    );
    ringHalf(
      ctx,
      project,
      feet,
      { z: 0.5, radius: 6 + 30 * ease.outCubic(ringK), alpha: 1 - ringK },
      false,
      GOLD[6],
      (1 - ringK) * 0.9,
    );
  }
}

/** Rising gold motes (they carry the tail of the one-shot, alive until just before the duration). */
function drawMotes(ctx, project, t, seed, feet) {
  if (t < 0.1) return;
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 30; i += 1) {
    const born = 0.15 + (i / 29) * 2.7;
    const life = 0.45 + rand(S, i, 41) * 0.4;
    const age = t - born;
    if (age <= 0 || age >= life) continue;
    const angle = randRange(S, i, 42, 0, TAU);
    const radius = randRange(S, i, 43, 3, 20);
    const rise = randRange(S, i, 44, 12, 40);
    const p = project({
      x: feet.x + Math.cos(angle) * radius * (1 - 0.3 * (age / life)),
      y: feet.y + Math.sin(angle) * radius * (1 - 0.3 * (age / life)),
      z: 1 + rise * (age / life),
    });
    const alpha = clamp(1 - age / life) * 0.9;
    px(ctx, p.x + Math.sin(age * 6 + i) * 1.2, p.y, i % 3 ? GOLD[5] : GOLD[6], alpha);
    if (i % 5 === 0) glowPx(ctx, p.x, p.y, 4, GOLD[4], 0.12 * alpha);
  }
}

/** The light plate the pillar stands on (ground layer, dithered world disc + a crisp rim). */
function drawPlate(ctx, project, t, feet) {
  const k = t < REL ? 0.55 * seg(t, 0.05, REL) : 1 - smooth(RET - 0.1, GONE + 0.2, t);
  if (k <= 0.02) return;
  const rx = 9 + 9 * k + Math.sin(t * 9) * 1.2;
  groundDisc(ctx, project, feet, rx, {
    step: 1,
    alphaAt: (u) => (u < 0.55 ? 1 : u < 0.85 ? (0.85 - u) * 2.8 : 0),
    colorAt: (u) => (u < 0.3 ? WHITE : u < 0.55 ? GOLD[6] : u < 0.75 ? GOLD[5] : GOLD[4]),
  });
  const rimColor = k > 0.5 ? WHITE : GOLD[5];
  groundRing(ctx, project, feet, { radius: rx, z: 0.5, color: rimColor, alpha: clamp(k * 0.9) });
  // the gathering band closing in on the feet (upstream drawBack band, flipped to the floor plane)
  if (t < REL + 0.05) {
    const gk = seg(t, 0.02, REL);
    groundRing(ctx, project, feet, { radius: 6 + 50 * (1 - easeInQuad(gk)), z: 0.5, color: gk < 0.6 ? GOLD[6] : WHITE, alpha: clamp(0.25 + 0.75 * gk) });
  }
  const center = project({ x: feet.x, y: feet.y, z: 0.5 });
  glowPx(ctx, center.x, center.y, rx * 1.2, GOLD[4], 0.22 * k);
}

// ---- drawing: body tint / halo (needs ctx.characterPixels) ---------------------------------------

function bodyOverlayItem(snapshot, t) {
  if (!snapshot || !Array.isArray(snapshot.pixels) || !snapshot.pixels.length) return null;
  const lit = litAt(t);
  const flash = flashAt(t);
  if (lit <= 0.02 && flash <= 0.02) return null;
  return {
    id: "level-up-body",
    layer: "world",
    actor: "target",
    relativeOrder: 1,
    draw(ctx) {
      const body = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
      const bounds = snapshot.bounds ?? null;
      const alpha = clamp(Math.max(flash, lit * 0.9));
      const flicker = 0.75 + 0.25 * Math.sin(t * 9);
      for (const point of snapshot.pixels) {
        const l = luma(point.color);
        let color;
        if (flash > 0.8) color = WHITE;
        else if (l > 0.5) color = flash > 0.35 ? WHITE : lit > 0.6 ? GOLD[6] : GOLD[5];
        else if (l > 0.22) color = flash > 0.35 ? GOLD[6] : GOLD[4];
        else color = GOLD[3];
        style(ctx, color, alpha * (l > 0.22 ? 1 : 0.8));
        ctx.fillRect(point.x, point.y, 1, 1);
      }
      // the flickering halo just outside the body silhouette (checkerboard-sparse so it stays a rim)
      if (lit > 0.04) {
        const minX = bounds ? bounds.minX : Math.min(...snapshot.pixels.map((point) => point.x));
        const maxX = bounds ? bounds.maxX : Math.max(...snapshot.pixels.map((point) => point.x));
        const minY = bounds ? bounds.minY : Math.min(...snapshot.pixels.map((point) => point.y));
        const maxY = bounds ? bounds.maxY : Math.max(...snapshot.pixels.map((point) => point.y));
        for (const point of snapshot.pixels) {
          for (const [dx, dy] of [
            [-1, 0],
            [1, 0],
            [0, -1],
            [0, 1],
          ]) {
            const x = point.x + dx;
            const y = point.y + dy;
            if (x < minX - 1 || x > maxX + 1 || y < minY - 1 || y > maxY + 1) continue;
            if (body.has(`${x},${y}`)) continue;
            if (((x + y) & 1) === 0) continue;
            style(ctx, GOLD[5], lit * flicker * 0.7);
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
    },
  };
}

// ---- drawing: HUD rays + word --------------------------------------------------------------------

function drawRays(ctx, project, t, options, wordState) {
  const k = raysAt(t);
  if (k <= 0.02) return;
  const anchor = project(hitWorldOf(options.resolveAnchor, t));
  const cx = Math.round(anchor.x);
  const cy = Math.round(anchor.y) - 30 + Math.floor(wordState.height / 2);
  const S = sanitizeSeed(options.seed, defaultSeed);
  for (let i = 0; i < 20; i += 1) {
    const angle = (i / 20) * TAU + 0.08;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    if (Math.abs(sa) < 0.4) continue;
    const long = i % 2 === 0;
    const r0 = 1 / Math.sqrt((ca / 58) ** 2 + (sa / 13) ** 2) + 2 * k;
    const len = (long ? 15 + 7 * rand(S, i, 51) : 7 + 4 * rand(S, i, 52)) * k;
    if (len < 1) continue;
    const x0 = cx + ca * r0;
    const y0 = cy + sa * r0;
    linePx(ctx, x0, y0, x0 + ca * len * 0.4, y0 + sa * len * 0.4, WHITE, clamp(0.8 * k + 0.2));
    linePx(ctx, x0 + ca * len * 0.4, y0 + sa * len * 0.4, x0 + ca * len, y0 + sa * len, GOLD[5], clamp(0.6 * k + 0.1));
  }
  // the soft glow behind the title
  glowPx(ctx, cx, cy, 26, GOLD[5], 0.16 * k);
  // sparkles popping round the word while it holds (upstream sats)
  const satBase = SHINE - 0.1;
  for (let i = 0; i < 8; i += 1) {
    const t0 = satBase + i * 0.13 + rand(S, i, 61) * 0.05;
    const dur = 0.32 + rand(S, i, 62) * 0.18;
    const u = (t - t0) / dur;
    if (u <= 0 || u >= 1) continue;
    const side = i % 2 ? 1 : -1;
    const dist = 30 + rand(S, i, 63) * 34;
    const x = cx + side * dist;
    const y = cy + (Math.abs(dist) < 50 ? (rand(S, i, 64) > 0.5 ? 1 : -1) * (11 + rand(S, i, 65) * 8) : -rand(S, i, 66) * 16);
    sparkle(ctx, x, y, (3 + rand(S, i, 67) * 3) * Math.sin(u * Math.PI), GOLD[6], GOLD[5], 0.5 * Math.sin(u * Math.PI));
  }
}

// ---- recorder / projection helpers ---------------------------------------------------------------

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

/** Snapshot the target body pixels if the host injects the capability (null for legacy hosts). */
export function bodySnapshotOf(options = {}, time = 0) {
  if (typeof options.characterPixels !== "function") return null;
  try {
    const snapshot = options.characterPixels("target", time);
    if (!snapshot || !Array.isArray(snapshot.pixels) || !snapshot.pixels.length) return null;
    return snapshot;
  } catch {
    return null;
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function, text?:string}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the one-shot is empty from its duration on, by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const feet = feetWorldOf(resolveAnchor, time);
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [];

  // ---- ground: the plate of light the pillar stands on -------------------------------------------
  if (time >= 0.05) {
    items.push({
      id: "level-up-plate",
      layer: "ground",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        drawPlate(ctx, project, time, feet);
      },
    });
  }

  // ---- world (behind the target): gather streaks, the pillar itself, the far halves of the rings ----
  if (time < REL + 0.1) {
    items.push({
      id: "level-up-gather",
      layer: "world",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        drawGather(ctx, project, time, seed, feet);
      },
    });
  }
  if (pillarAt(time).alive) {
    items.push({
      id: "level-up-pillar",
      layer: "world",
      actor: "target",
      relativeOrder: -1,
      draw(ctx, project) {
        drawPillar(ctx, project, time, seed, feet);
      },
    });
  }
  if (ringsAt(time).length) {
    items.push({
      id: "level-up-rings-back",
      layer: "world",
      actor: "target",
      relativeOrder: -1,
      draw(ctx, project) {
        drawRings(ctx, project, time, feet, false);
      },
    });
  }

  // ---- world (in front of the target): body tint + halo, the near halves of the rings --------------
  const snapshot = bodySnapshotOf(options, time);
  const overlay = bodyOverlayItem(snapshot, time);
  if (overlay) items.push(overlay);
  if (ringsAt(time).length) {
    items.push({
      id: "level-up-rings-front",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawRings(ctx, project, time, feet, true);
      },
    });
  }

  // ---- world: the release burst + rising motes ----------------------------------------------------
  if (time >= REL && time < REL + 0.34) {
    items.push({
      id: "level-up-release",
      layer: "world",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        drawRelease(ctx, project, time, seed, feet);
      },
    });
  }
  const state = wordStateAt(time, options);
  items.push({
    id: "level-up-motes",
    layer: "world",
    groundPoint: { ...groundPoint },
    draw(ctx, project) {
      drawMotes(ctx, project, time, seed, feet);
    },
  });

  // ---- screen: rays behind the upright HUD word, then the word itself (last = always on top) ------
  if (raysAt(time) > 0.02 && time < EXIT + 0.3) {
    items.push({
      id: "level-up-rays",
      layer: "screen",
      draw(ctx, project) {
        drawRays(ctx, project, time, options, state);
      },
    });
  }
  if (time < EXIT + 0.7) {
    items.push({
      id: "level-up-word",
      layer: "screen",
      draw(ctx, project) {
        // the word is screen-fixed size, only its world anchor is projected
        const anchor = project(hitWorldOf(resolveAnchor, time));
        const hud = wordStateAt(time, options);
        const box = wordBoxAt(time, options, project);
        hud.wordX = box.x;
        hud.wordY = box.y;
        hud.anchorX = Math.round(anchor.x);
        hud.anchorY = Math.round(anchor.y);
        const shineX = hud.shineProgress === null ? null : box.x - 14 + (box.width + 30) * hud.shineProgress;
        drawWord(ctx, hud, shineX);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx ui/level-up, MIT) for the horizontal reference canvas. */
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

// ---- test/telemetry hooks (not part of the sample interface) -------------------------------------

/** Ordered fills of the HUD word item at time t (needs the host projection for its anchor). */
function paintWordAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const recorder = recorderCtx();
  const hud = wordStateAt(time, options);
  const box = wordBoxAt(time, options, project);
  hud.wordX = box.x;
  hud.wordY = box.y;
  const shineX = hud.shineProgress === null ? null : box.x - 14 + (box.width + 30) * hud.shineProgress;
  drawWord(recorder, hud, shineX);
  return { state: hud, box, calls: recorder.calls };
}

/** Ordered fills of the body tint/halo overlay at time t (null when the capability is absent). */
function paintBodyAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const snapshot = bodySnapshotOf(options, time);
  const item = bodyOverlayItem(snapshot, time);
  if (!item) return { item: null, calls: [] };
  const recorder = recorderCtx();
  item.draw(recorder, projectFn(project));
  return { item, calls: recorder.calls };
}

/** Ordered fills of the rays item at time t. */
function paintRaysAt(t, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const recorder = recorderCtx();
  drawRays(recorder, projectFn(project), time, options, wordStateAt(time, options));
  return { calls: recorder.calls };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    release: REL,
    retract: RET,
    gone: GONE,
    pillarTop: TOP,
    pillarHalf: PILLAR_HALF,
    haloStep: HALO_STEP,
    haloLife: HALO_LIFE,
    wordDrop: WORD_DROP,
    stagger: STAG,
    landed: LANDED,
    shine: SHINE,
    exit: EXIT,
    wordScale: WORD_SCALE,
    dropLand: DROP_T1,
  }),
  feetWorldOf,
  hitWorldOf,
  textOf,
  pillarAt,
  ringsAt,
  litAt,
  flashAt,
  raysAt,
  wordStateAt,
  wordBoxAt,
  letterBoxAt,
  dropOffset,
  bodySnapshotOf,
  paintWordAt,
  paintBodyAt,
  paintRaysAt,
  palette: GOLD,
  letters: LETTERS_3X5,
  layoutOf: letterLayout,
});