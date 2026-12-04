// Sample — pixelfx scifi/glitch, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/scifi/glitch.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept from the original (`act.onBody`, actor 2, 2.4 s loop,
// `actorAlpha = () => 0`): in three bursts the hero's signal breaks up — an RGB split (red ghost one way, cyan the
// other), rows torn sideways, rows interlaced away, the whole body rolled, junk blocks and dead pixels thrown off,
// a posterised flash — while a calm scan bar rolls down the body between bursts and snaps back clean. 2.4 s loop.
//
// Oblique rebuild:
//   * the victim is the built-in `target`; the original hides the stand-in for the whole loop (`actorAlpha = 0`),
//     so one `replaceActor: "target"` world item always owns the sprite slot (it also paints the actor's shadow);
//   * the body pixels are fetched through `ctx.characterPixels("target", loop-local 120 Hz time)`. The corruption
//     is applied PER ROW exactly like upstream: each row is a slice of the sprite (tears shift a whole design row
//     sideways, roll offsets every row vertically, interlace drops odd rows), so the signature "some rows are
//     torn by more than 2 px, and the number/size of tears changes with the seed" is directly measurable in
//     `debug.stateAt(t)`;
//   * the 30 fps upstream frame table drives the bursts: the loop phase is quantised on the 120 Hz grid, divided
//     into the 72 upstream frames, so `frameAt(t)` is strictly periodic (`hash(t) === hash(t + 2.4)`) and the
//     seam is a normal frame step of the glitch (the frame table is unchanged at the wrap);
//   * fallback host (no `characterPixels`): no takeover — the signal-breakup noise, scan bar and split-colour
//     ghosts are drawn around the projected target hit anchor, so a legacy host still renders a readable glitch.
//
// The original's twitch poses are host-owned sprite art; the fixed-camera prototype keeps the host pixel art and
// carries the twitch through the row tears / roll / split ghosts, which is what the source effect actually draws
// on the body.

import { luma, mixHex, rand, sanitizeSeed } from "../lib/math.mjs";
import { ellipseFill, glowPx, linePx, pixel, px, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/scifi/glitch.js";

export const id = "glitch";
export const name = "故障撕裂";
export const referenceEffectId = "pixelfx:scifi/glitch";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 7; // upstream options.seed = 7
export const description =
  "角色信号故障：三段爆发里逐行切片错位、红/青 RGB 分离鬼影、隔行抽线、整身滚动、坏块与死像素甩出、海报化白闪；爆发之间一条扫描亮带缓慢滚过身体，然后瞬间恢复。2.4s 无缝循环（120Hz 相位量化，接缝即普通一步）。";

export const keyframes = Object.freeze([
  { t: 0.34, label: "爆发 1：RGB 分离 + 撕裂" },
  { t: 0.55, label: "短暂恢复/扫描带" },
  { t: 1.16, label: "爆发 2：抽线/坏块" },
  { t: 1.72, label: "爆发 3 开始：逐行错位" },
  { t: 1.95, label: "海报化白闪" },
  { t: 2.3, label: "回到干净信号（循环起点）" },
]);

// ---- timeline / frame table (matches the upstream 30 fps table) ---------------------------------
const DURATION = 2.4;
const FPS = 30;
const NF = Math.round(DURATION * FPS); // 72 upstream frames per loop
const LOOP_FPS = 120; // internal phase grid = 4 sub-frames per upstream frame
const SUBFRAMES = LOOP_FPS / FPS; // 4
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS); // 288
// the bursts: [first frame, last frame, how hard]
const BURSTS = Object.freeze([
  [9, 16, 0.8],
  [33, 37, 0.5],
  [51, 62, 1],
]);
/** The body pose is committed at loop-local time 0 (the player's signal is scanned from one frozen pose). */
const SNAPSHOT_T = 0;

// ---- palette (upstream pixelfx scifi/glitch default ramp, MIT) ----------------------------------
const RAMP = Object.freeze(["#14101f", "#3b1f5c", "#ff2e63", "#ff7aa8", "#2ef2ff", "#b4fbff", "#ffffff"]);
const WHITE = "#ffffff";
const RED = RAMP[2];
const CYAN = RAMP[4];
const SHADOW = "#07060c";

const TARGET_FEET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 0 });
const TARGET_HIT_FALLBACK = Object.freeze({ x: 82, y: -30, z: 13.2 });

// ---- loop-local time / frame index -------------------------------------------------------------

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid (strictly periodic). */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

/** Upstream 30 fps frame index at loop time t (0..71). */
export function frameIndexAt(t) {
  const phase = phaseTime(t);
  const sub = Math.round(phase * LOOP_FPS) % LOOP_FRAMES;
  return Math.floor(sub / SUBFRAMES) % NF;
}

// ---- the host's character-pixel snapshot -------------------------------------------------------

function normalizeSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.pixels) || !snapshot.pixels.length) return null;
  const seen = new Set();
  const pixels = [];
  for (const point of snapshot.pixels) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const x = Math.round(point.x);
    const y = Math.round(point.y);
    const key = `${x},${y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : RAMP[5] });
  }
  if (!pixels.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of pixels) {
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }
  return {
    source: "characterPixels",
    actorId: "target",
    time: Number.isFinite(snapshot.time) ? snapshot.time : 0,
    pixels,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

/**
 * The committed body frame. Fetched at loop-local time SNAPSHOT_T (a valid loop time, constant across periods):
 * the glitch rows must be sliced out of one stable bitmap, otherwise the per-row tears would fight the breathing
 * pose and the seam could not be a normal step of the same corruption.
 */
export function snapshotOf(options = {}) {
  const capability = options.characterPixels;
  const time = phaseTime(SNAPSHOT_T);
  if (typeof capability === "function") {
    try {
      const snapshot = normalizeSnapshot(capability("target", time));
      if (snapshot) return snapshot;
    } catch {
      /* unknown actor / missing capability falls through to the fallback */
    }
  }
  return Object.freeze({ source: "fallback", actorId: "target", time, pixels: Object.freeze([]), bounds: null });
}

// ---- per-frame corruption state -----------------------------------------------------------------

/**
 * Everything the glitch draws for one upstream frame: the split, the torn rows (y band + dx + tint), interlace /
 * roll / poster flags, the calm scan bar, junk blocks and dead pixels. Pure function of (frame, seed, snapshot).
 */
export function stateAt(t, options = {}) {
  const snapshot = snapshotOf(options);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const phase = phaseTime(t);
  const f = frameIndexAt(phase);
  // upstream uses one variadic deterministic hash per frame: r(1), r(4, i), ...
  const r = (...ns) => {
    let salt = 17;
    for (const n of ns) salt = (Math.imul(salt, 131) + (n | 0) + 0x9e37) | 0;
    return rand(seed, f, salt);
  };
  const burst = BURSTS.find(([a, b]) => f >= a && f <= b) ?? null;
  const k = burst ? burst[2] : 0;
  const bounds = snapshot.bounds;
  if (!bounds) return { source: "fallback", phase, frame: f, burst, k: 0, split: 0, tears: [], interlace: false, roll: 0, poster: false, bar: null, junk: [], dead: [], body: [] };
  const { minX, minY, maxX, maxY, width, height } = bounds;
  const split = burst ? Math.round(1 + r(1) * 3 * k) * (r(2) < 0.5 ? -1 : 1) : 0;
  const tears = [];
  if (burst) {
    const count = 1 + Math.floor(r(3) * 4 * k);
    for (let i = 0; i < count; i += 1) {
      tears.push({
        y0: minY + Math.floor(r(4, i) * height),
        h: 1 + Math.floor(r(5, i) * 5),
        dx: Math.round((r(6, i) - 0.5) * 16 * k),
        tint: r(7, i),
      });
    }
  }
  // a lone row slips now and then even when the signal is calm
  if (!burst && r(8) < 0.07) tears.push({ y0: minY + Math.floor(r(9) * height), h: 1, dx: r(10) < 0.5 ? -2 : 2, tint: 1 });
  const interlace = Boolean(burst) && r(11) < 0.3;
  const roll = burst && r(12) < 0.15 ? -2 - Math.floor(r(13) * 2) : 0;
  const poster = Boolean(burst) && r(14) < 0.15 * k;
  // the calm signal: a faint bar rolling down the body (two sweeps per loop)
  const bar = minY + (((phase / DURATION) * 2 * (height + 12)) % (height + 12)) - 6;
  const tearAt = (y) => {
    for (const tear of tears) if (y >= tear.y0 && y < tear.y0 + tear.h) return tear;
    return null;
  };
  // junk blocks round the body
  const junk = [];
  if (burst) {
    const count = 2 + Math.floor(r(20) * 5 * k);
    for (let i = 0; i < count; i += 1) {
      const w = 2 + Math.floor(r(21, i) * 9);
      const h = 1 + Math.floor(r(22, i) * 3);
      const x = minX - 6 + Math.floor(r(23, i) * (width + 12));
      const y = minY + Math.floor(r(24, i) * height);
      const colors = [WHITE, RED, CYAN, RAMP[5], RAMP[3]];
      junk.push({ x, y, w, h, color: colors[Math.floor(r(25, i) * colors.length)], checker: r(26, i) < 0.4 });
    }
  }
  // dead pixels thrown off by a burst, drifting and blinking out
  const dead = [];
  for (const [a, b, kk] of BURSTS) {
    const age = (f - a + NF) % NF;
    if (age > b - a + 8) continue;
    for (let i = 0; i < Math.round(10 * kk); i += 1) {
      const life = 4 + Math.floor(rand(seed, a, i * 17 + 1) * 6);
      const at = Math.floor(rand(seed, a, i * 17 + 3) * (b - a + 1));
      const q = age - at;
      if (q < 0 || q > life || (q > life / 2 && (q & 1))) continue;
      const x0 = minX + rand(seed, a, i * 17 + 5) * width;
      const y0 = minY + rand(seed, a, i * 17 + 7) * height;
      const side = rand(seed, a, i * 17 + 9) < 0.5 ? -1 : 1;
      dead.push({
        x: x0 + side * q * (1 + rand(seed, a, i * 17 + 11) * 2),
        y: y0 - q * 0.5,
        color: [WHITE, RED, CYAN][i % 3],
        alive: true,
      });
    }
  }
  // the sliced body: one entry per committed pixel with its torn/decorated output
  const barNear = (y) => Math.abs(y - bar) < 1;
  const body = snapshot.pixels.map((point) => {
    const tear = tearAt(point.y);
    const dx = tear ? tear.dx : 0;
    let color = point.color;
    if (poster) color = luma(point.color) > 0.32 ? RAMP[5] : RAMP[1];
    else if (tear && tear.tint < 0.35) color = mixHex(point.color, tear.tint < 0.18 ? RED : CYAN, 0.6);
    else if (barNear(point.y)) color = mixHex(point.color, RAMP[5], 0.35);
    return {
      x: point.x,
      y: point.y,
      drawX: point.x + dx,
      drawY: point.y + roll,
      dx,
      row: point.y,
      source: point.color,
      color,
      skipped: interlace && (point.y - minY) % 2 === 1,
      tear,
    };
  });
  return {
    source: snapshot.source,
    phase,
    frame: f,
    burst,
    k,
    split,
    tears,
    interlace,
    roll,
    poster,
    bar,
    junk,
    dead,
    body,
    bounds: { ...bounds },
    tearAt,
  };
}

// ---- drawing: the glitched body takeover (replaceActor: "target") --------------------------------

function drawShadow(ctx, project, feet) {
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  ellipseFill(ctx, p.x, p.y, 8, 3.5, SHADOW, 0.45);
  ellipseFill(ctx, p.x, p.y, 5, 2, SHADOW, 0.24);
}

function drawSplitGhosts(ctx, state) {
  if (!state.split) return;
  for (const point of state.body) {
    if (point.skipped) continue;
    px(ctx, point.drawX - state.split, point.drawY, RED, 0.9);
    px(ctx, point.drawX + state.split, point.drawY, CYAN, 0.9);
  }
}

function drawSlicedBody(ctx, state) {
  const { bounds } = state;
  for (const point of state.body) {
    if (point.skipped) continue;
    style(ctx, point.color, 1);
    pixel(ctx, point.drawX, point.drawY);
  }
  // a torn row smears its edge pixel out sideways, fading (upstream)
  for (const tear of state.tears) {
    if (Math.abs(tear.dx) <= 2) continue;
    const row = state.body.filter((point) => point.y >= tear.y0 && point.y < tear.y0 + tear.h && !point.skipped);
    if (!row.length) continue;
    const right = tear.dx > 0;
    const edge = right ? row.reduce((a, b) => (b.x > a.x ? b : a)) : row.reduce((a, b) => (b.x < a.x ? b : a));
    const length = 4 + Math.floor(rand(state.frame, tear.y0, 1) * 10);
    for (let i = 1; i <= length; i += 1) {
      const alpha = 1 - i / (length + 1);
      px(ctx, edge.drawX + (right ? i : -i), edge.drawY, edge.source, alpha);
    }
  }
  // a roll leaves the top slice repeated at the bottom (checkerboard, faded)
  if (state.roll) {
    for (let my = 0; my < -state.roll; my += 1) {
      const row = state.body.filter((point) => point.y === bounds.minY + my);
      for (const point of row) {
        if (((point.x + my) & 1) === 0) continue;
        px(ctx, point.x, bounds.maxY + state.roll + my, mixHex(point.source, RAMP[1], 0.5), 0.85);
      }
    }
  }
}

function drawJunk(ctx, state) {
  for (const block of state.junk) {
    if (block.checker) {
      for (let y = 0; y < block.h; y += 1) {
        for (let x = 0; x < block.w; x += 1) px(ctx, block.x + x, block.y + y, (x + y) & 1 ? block.color : RAMP[0], 1);
      }
    } else {
      style(ctx, block.color, 1);
      ctx.fillRect(block.x, block.y, block.w, block.h);
    }
  }
}

function drawDeadPixels(ctx, state) {
  for (const point of state.dead) px(ctx, point.x, point.y, point.color, 1);
}

/** The calm scan bar + the burst lights (cold flicker, split-coloured glows at the edges). */
function drawSignal(ctx, state, feet) {
  const { bounds } = state;
  if (state.bar !== null && bounds && state.bar > bounds.minY - 6 && state.bar < bounds.maxY + 6) {
    const x0 = bounds.minX - 2;
    const x1 = bounds.maxX + 2;
    const y = Math.round(state.bar);
    linePx(ctx, x0, y, x1, y, RAMP[4], 0.35);
    for (let x = x0; x <= x1; x += 2) px(ctx, x, y, RAMP[5], 0.22);
    glowPx(ctx, bounds.minX + bounds.width / 2, y, 12, RAMP[4], 0.12);
  }
  if (state.burst) {
    const cx = bounds.minX + bounds.width / 2;
    const cy = bounds.minY + bounds.height / 2;
    if (state.frame === state.burst[0]) {
      glowPx(ctx, cx, cy, 26, RAMP[5], 0.4);
      glowPx(ctx, cx, cy, 10, WHITE, 0.3);
    }
    glowPx(ctx, cx - state.split * 4, cy, 18, RED, 0.18 * state.k);
    glowPx(ctx, cx + state.split * 4, cy, 18, CYAN, 0.18 * state.k);
    if (state.poster) glowPx(ctx, cx, cy, 22, RAMP[5], 0.2);
  }
}

/** Legacy host: the signal-breakup noise around the projected target hit anchor (no body takeover). */
function drawFallback(ctx, project, t, options, state) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const hit = project(anchorOf(options.resolveAnchor, "target", "hit", phaseTime(t), TARGET_HIT_FALLBACK));
  const f = state.frame;
  const r = (salt) => rand(seed, f, salt);
  const burst = state.burst;
  const k = burst ? burst[2] : 0;
  const split = burst ? Math.round(1 + r(1) * 3 * k) : 0;
  // a torn silhouette made of horizontal dashes
  for (let i = 0; i < 14; i += 1) {
    const y = hit.y - 20 + i * 3;
    const width = 8 + Math.floor(r(31 + i) * 16);
    const x = hit.x - width / 2 + (burst ? (r(41 + i) - 0.5) * 14 * k : 0);
    const color = i % 4 === 0 ? RAMP[5] : i % 3 === 0 ? RAMP[3] : RAMP[4];
    style(ctx, color, burst ? 0.85 : 0.5);
    ctx.fillRect(Math.round(x), Math.round(y), width, 1);
    if (split && i % 2 === 0) {
      px(ctx, x - split, y, RED, 0.8);
      px(ctx, x + width + split, y, CYAN, 0.8);
    }
  }
  // a rolling scan bar
  const bar = hit.y - 22 + (((t / DURATION) * 2 * 40) % 40);
  linePx(ctx, hit.x - 14, bar, hit.x + 14, bar, RAMP[4], 0.4);
  for (let i = 0; i < 10; i += 1) px(ctx, hit.x - 14 + i * 3, bar, RAMP[5], 0.3);
  // dead pixels
  for (let i = 0; i < 8; i += 1) {
    const side = r(51 + i) < 0.5 ? -1 : 1;
    px(ctx, hit.x + side * r(61 + i) * 18, hit.y - 16 + r(71 + i) * 30, [WHITE, RED, CYAN][i % 3], 0.9);
  }
  if (burst) {
    glowPx(ctx, hit.x - split * 3, hit.y, 16, RED, 0.18 * k);
    glowPx(ctx, hit.x + split * 3, hit.y, 16, CYAN, 0.18 * k);
    if (f === burst[0]) glowPx(ctx, hit.x, hit.y, 22, RAMP[5], 0.35);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // A loop: every time wraps onto the exact 120 Hz phase grid, so t, t+duration and negative times are identical.
  const phase = phaseTime(t);
  const state = stateAt(phase, options);
  const resolveAnchor = options.resolveAnchor;
  const feet = anchorOf(resolveAnchor, "target", "feet", phase, TARGET_FEET_FALLBACK);

  if (state.source !== "characterPixels") {
    // legacy host: no actor takeover, the glitch noise is drawn around the target hit anchor
    return [
      {
        id: "glitch-signal",
        layer: "world",
        groundPoint: { x: feet.x, y: feet.y },
        draw(ctx, project) {
          drawFallback(ctx, project, phase, options, state);
        },
      },
    ];
  }

  return [
    {
      // the original hides the stand-in for the whole loop (`actorAlpha = 0`): the takeover owns the slot
      id: "glitch-body",
      layer: "world",
      replaceActor: "target",
      draw(ctx, project) {
        drawShadow(ctx, project, feet);
        drawSplitGhosts(ctx, state);
        drawSlicedBody(ctx, state);
        drawJunk(ctx, state);
        drawDeadPixels(ctx, state);
        drawSignal(ctx, state, feet);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx scifi/glitch, MIT) for the horizontal reference canvas. */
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

// ---- test/telemetry hooks (not part of the sample interface) ------------------------------------

function stateFor(t, options = {}) {
  return stateAt(phaseTime(t), options);
}

/** Rows whose whole slice is displaced by |dx| > 2 px at time t (the "a few rows must be off by > 2 px" proof). */
function tornRowsAt(t, options = {}) {
  return stateFor(t, options).tears.map((tear) => ({ ...tear, rows: Array.from({ length: tear.h }, (_, i) => tear.y0 + i) }));
}

/** What the corruption does to the body at time t: per-pixel drawn x/y + whether the pixel is sliced out. */
function bodySlicesAt(t, options = {}) {
  const state = stateFor(t, options);
  return {
    source: state.source,
    phase: state.phase,
    frame: state.frame,
    burst: state.burst,
    split: state.split,
    interlace: state.interlace,
    roll: state.roll,
    poster: state.poster,
    tears: state.tears,
    bar: state.bar,
    pixels: state.body,
  };
}

/** Collect the corruption repertoire over one loop (for "interlace/roll/poster/split all happen" checks). */
function repertoire(seed = defaultSeed, options = {}) {
  const flags = { split: 0, interlace: 0, roll: 0, poster: 0, burst: 0, calm: 0, torn: 0 };
  for (let f = 0; f < NF; f += 1) {
    const state = stateAt((f * duration) / NF, { ...options, seed });
    if (state.burst) flags.burst += 1;
    else flags.calm += 1;
    if (state.split) flags.split += 1;
    if (state.interlace) flags.interlace += 1;
    if (state.roll) flags.roll += 1;
    if (state.poster) flags.poster += 1;
    if (state.tears.some((tear) => Math.abs(tear.dx) > 2)) flags.torn += 1;
  }
  return flags;
}

function resolveWorlds(options = {}) {
  const resolveAnchor = options.resolveAnchor;
  return {
    feet: anchorOf(resolveAnchor, "target", "feet", SNAPSHOT_T, TARGET_FEET_FALLBACK),
    core: anchorOf(resolveAnchor, "target", "hit", SNAPSHOT_T, TARGET_HIT_FALLBACK),
  };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    fps: FPS,
    frames: NF,
    loopFps: LOOP_FPS,
    subframes: SUBFRAMES,
    bursts: BURSTS,
    snapshotTime: SNAPSHOT_T,
    palette: RAMP,
  }),
  phaseTime,
  frameIndexAt,
  snapshotOf,
  stateAt,
  stateFor,
  tornRowsAt,
  bodySlicesAt,
  repertoire,
  resolveWorlds,
  /** Which upstream frame table entry is active at time t (null between bursts). */
  burstAt(t) {
    return stateFor(t).burst;
  },
});