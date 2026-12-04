// Sample — pixelfx status/frozen, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/frozen.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept from the original (`act.onBody`, `actorAlpha = () => 0`,
// actor 2, 2 s loop): the body is chilled to the bone (every pixel pulled toward the ice ramp, dark rim frosted
// pale), frost ferns creep in from the silhouette and shiver off again, snow settles on the head and shoulders,
// six icicles hang under the hair tips / jaw / hands, slowly grow, a drop swells, lets go and falls to the floor,
// the mouth steams between shivers, a shiver runs down the body every second, snow keeps falling and settling,
// and a frost crust spreads underfoot.
//
// Oblique rebuild:
//   * the victim is the built-in `target`; the takeover is mandatory because the original hides the stand-in for
//     the whole loop (`actorAlpha = 0`). Its visible pixels are fetched through
//     `ctx.characterPixels("target", loopLocalTime)` — the loop-local (120 Hz quantised) time, so the breathing
//     pose sampled for the takeover is periodic and `hash(t) === hash(t + duration)`;
//   * one `replaceActor: "target"` world item redraws the frozen body (chilled colours, frost front from the
//     outline inward, rim frost) and paints the actor's own ground shadow, because the host stops drawing the
//     sprite;
//   * the body is mirrored with the scene facing (`spriteFacing(sceneFacing).mirror`): the built-in `target` always
//     faces the caster, so this is the only honest way for an encasement to mirror over the eight directions —
//     `debug.bodyPixelsAt` exposes the resulting pixel set and the acceptance suite proves e/w are exact mirrors;
//   * an `actor: "target", relativeOrder: -1` item is the cold aura BOX behind the sprite (dim blue bloom + frost
//     ticks on the far/upper silhouette) and a `+1` item is the FRONT ice rim: bright frost ticks on the near/lower
//     silhouette, snow ledges and the hanging icicles (with their falling drops). Both layers exist in every frame;
//   * the floor frost is a world-space disc/ring at the target's feet, so the oblique projection squashes it for
//     free; render radius breathes with the loop and every pixel is integer;
//   * every animated quantity is a periodic function of the loop phase (or of a sub-cycle with matching endpoint
//     values), so there is no reset/jump at the 2 s seam — no "frozen at the boundary" frames and the boundary is a
//     normal step of motion;
//   * fallback host (no `characterPixels`): no actor takeover — a pure frost aura around the chest anchor, ice
//     spikes on the floor plane and the frost crust still render (`debug.snapshotOf(...).source === "fallback"`).
//
// The fallback keeps every frame non-empty, so a legacy host still plays a readable "frozen" status.

import { TAU, clamp, luma, mixHex, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, groundDisc, groundRing, linePx, pixel, px, sparkle, style, worldLine } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/frozen.js";

export const id = "frozen";
export const name = "冰冻";
export const referenceEffectId = "pixelfx:status/frozen";
export const duration = 2;
export const loop = true;
export const defaultSeed = 4; // upstream options.seed = 4
export const description =
  "全身冰壳换皮（角色像素被逐像素接管）：冰色身体 + 从轮廓向内的霜蕨、头顶积雪、下巴/手侧六根冰棱生长并滴水、每循环两次发抖、呼气白雾、雪花飘落；角色深度槽前后各一层（后层冷雾光晕/远侧霜棱，前层近侧冰棱轮廓），地面霜壳随循环呼吸。2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.1, label: "霜蕨从轮廓爬入" },
  { t: 0.42, label: "冰壳成形 / 雪落肩头" },
  { t: 0.5, label: "发抖（第一次）" },
  { t: 1.06, label: "冰棱滴水 / 呼气白雾" },
  { t: 1.5, label: "发抖（第二次）" },
  { t: 1.86, label: "霜壳回缩 / 地面霜壳呼吸" },
]);

// ---- timeline / phase grid ----------------------------------------------------------------------------
const DURATION = 2;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS);
/** Two shivers per loop (upstream: one per second), placed away from the 2 s seam so the seam is a normal step. */
const SHIVER_CENTERS = Object.freeze([0.25, 0.75]);
const SHIVER_HALF = 0.055; // loop-fraction half width of one shiver
const SNOW_FLAKES = 9;
const FERN_TICK_GATE = 0.3;

// ---- palette (upstream pixelfx status/frozen default ramp, MIT) --------------------------------------
const RAMP = Object.freeze(["#151a3d", "#212f6b", "#2c58aa", "#3a8bd8", "#62c8f4", "#a6ecff", "#dcfbff", "#ffffff"]);
const WHITE = "#ffffff";
const SHADOW = "#0a1020";

const TARGET_FEET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 0 });
const TARGET_HIT_FALLBACK = Object.freeze({ x: 82, y: -30, z: 13.2 });

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid (strictly periodic). */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

const wrapSigned = (v) => ((v + 0.5) % 1 + 1) % 1 - 0.5;

/**
 * Whether the actor sprite should be mirrored for this ground facing. Mirrors the host's `spriteFacing` sector
 * table (mirror = true for the south-west / west / north-west sectors), kept local because samples may not import
 * the scene host.
 */
export function mirrorFor(facing) {
  const x = Number(facing?.x);
  const y = Number(facing?.y);
  const len = Math.hypot(x, y);
  if (!Number.isFinite(len) || len < 1e-6) return false;
  return x / len < -0.3827; // cos(112.5°) — first mirrored sector boundary
}

/** 0..1 shiver envelope (two windows per loop, smooth edges, exactly 0 at the loop seam). */
export function shiverAt(t) {
  const p = phaseTime(t) / DURATION;
  let env = 0;
  for (const center of SHIVER_CENTERS) {
    const d = Math.abs(wrapSigned(p - center));
    env = Math.max(env, 1 - d / SHIVER_HALF);
  }
  return clamp(env);
}

/** Frost-fern growth 0..1 (0.2 bare .. 0.85 covered), periodic and seam-continuous (tiny at 0 and 2 s). */
export function fernGrowAt(t) {
  const p = phaseTime(t) / DURATION;
  return 0.2 + 0.65 * (0.5 - 0.5 * Math.cos(TAU * 2 * p));
}

// ---- the host's character-pixel snapshot -------------------------------------------------------------
//
// The frozen target is a statue: upstream keeps one stiff pose for the whole loop (no breathing). The body
// takeover therefore commits the pose at the loop-local time SNAPSHOT_T = 0 (a valid loop time, constant across
// periods) instead of re-sampling the breathing pose every frame. That is both more faithful to the original
// ("frozen stiff") and keeps the loop seam a normal step of motion: a per-frame breathing re-sample moves the big
// dithered cold glow by 1 px at every integer crossing, which would make the seam frame visibly jump.

const SNAPSHOT_T = 0;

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
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : RAMP[6] });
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

/** The committed (stiff) target body frame at loop time SNAPSHOT_T; legacy hosts get a fallback marker. */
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

// ---- body model (chilled pixels + frost fields + icicles + snow ledges) -------------------------------

const OUTWARD = Object.freeze([
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]);

/** Distance (in body pixels) of every body pixel from the silhouette; edge pixels are 0. */
function outlineDepths(pixels, indexOf) {
  const depth = new Int16Array(pixels.length).fill(-1);
  const queue = [];
  for (let i = 0; i < pixels.length; i += 1) {
    const p = pixels[i];
    for (const [dx, dy] of OUTWARD) {
      if (!indexOf.has(`${p.x + dx},${p.y + dy}`)) {
        depth[i] = 0;
        queue.push(i);
        break;
      }
    }
  }
  let head = 0;
  while (head < queue.length) {
    const i = queue[head];
    head += 1;
    const p = pixels[i];
    const next = depth[i] + 1;
    for (const [dx, dy] of OUTWARD) {
      const j = indexOf.get(`${p.x + dx},${p.y + dy}`);
      if (j === undefined || depth[j] >= 0) continue;
      depth[j] = next;
      queue.push(j);
    }
  }
  return depth;
}

/** Outward (missing-neighbour) directions of every body pixel. */
function outwardDirs(pixels, indexOf) {
  const dirs = new Array(pixels.length);
  for (let i = 0; i < pixels.length; i += 1) {
    const p = pixels[i];
    const list = [];
    for (const [dx, dy] of OUTWARD) if (!indexOf.has(`${p.x + dx},${p.y + dy}`)) list.push([dx, dy]);
    dirs[i] = list.length ? list : null;
  }
  return dirs;
}

function cellHas(indexOf, x, y) {
  return indexOf.has(`${x},${y}`);
}

/**
 * Frost ferns (upstream: stems creeping in from the silhouette with fronds branching off). Six hash-picked side
 * edge roots walk inward with a wandering angle; every stem pixel and frond gets a growth key `u` (0 at the rim,
 * 1 at the deepest tip), so `u <= fernGrowAt(t)` is exactly "this fern pixel has grown in".
 */
function buildFerns({ pixels, indexOf, seed }) {
  const roots = pixels
    .filter((point) => point.edge && point.outward && point.outward.some(([dx]) => dx !== 0))
    .map((point) => ({ point, rank: rand(seed, point.index, 61) }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 9);
  const ferns = [];
  roots.forEach(({ point: root }, i) => {
    const dx = root.outward.find(([ox]) => ox !== 0)[0];
    let x = root.x;
    let y = root.y;
    let vx = -dx;
    let vy = randRange(seed, i, 63, -0.22, 0.22);
    const steps = 14;
    for (let s = 0; s < steps; s += 1) {
      x += vx * 1.1;
      y += vy * 1.1;
      const sx = Math.round(x);
      const sy = Math.round(y);
      if (!indexOf.has(`${sx},${sy}`)) break;
      ferns.push({ x: sx, y: sy, u: s / steps, fern: i });
      if (s % 2 === 1) {
        for (const side of [-1, 1]) {
          const length = 1 + Math.round(randRange(seed, i * 97 + s, 65, 0, 2) * (1 - s / steps));
          for (let k = 1; k <= length; k += 1) {
            const bx = Math.round(x + vy * side * k);
            const by = Math.round(y - vx * side * k);
            if (indexOf.has(`${bx},${by}`)) ferns.push({ x: bx, y: by, u: (s + k * 0.6) / steps, fern: i });
          }
        }
      }
      vy += randRange(seed, i * 31 + s, 67, -0.16, 0.16);
      vy = clamp(vy, -0.9, 0.9);
    }
  });
  return ferns;
}

/** Body pixel colour for the current fern growth: grown fern pixels -> frost colour, else rim/base. */
export function bodyColorAt(pixelModel, grow) {
  if (pixelModel.frostU !== null && pixelModel.frostU <= grow) {
    return grow - pixelModel.frostU < 0.1 ? WHITE : pixelModel.frost;
  }
  if (pixelModel.edge) return pixelModel.rim;
  return pixelModel.base;
}

/**
 * The frozen body model for one frame: every snapshot pixel gets chilled colours, its distance from the
 * silhouette, the frost-fern colour, a snow-ledge flag and (from the bottom edges) the six icicles.
 */
export function buildBody(options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const phase = Number.isFinite(options.phase) ? options.phase : phaseTime(options.t ?? 0);
  const snapshot = snapshotOf({ ...options, phase });
  if (!snapshot.pixels.length) return null;
  const { minX, minY, maxX, maxY, height } = snapshot.bounds;
  const mirror = mirrorFor(options.facing);
  const spanY = Math.max(1, height - 1);
  // Build the model in the actor's own (unmirrored) sprite space first, so every derived feature — fern walks,
  // icicle picks, snow ledges, breath origin — mirrors EXACTLY when the facing mirrors the sprite.
  const raw = snapshot.pixels.map((point, index) => ({ index, x: point.x, y: point.y, color: point.color }));
  const indexOf = new Map();
  for (let i = 0; i < raw.length; i += 1) indexOf.set(`${raw[i].x},${raw[i].y}`, i);
  const depth = outlineDepths(raw, indexOf);
  const dirs = outwardDirs(raw, indexOf);
  let maxDepth = 1;
  for (let i = 0; i < depth.length; i += 1) if (depth[i] > maxDepth) maxDepth = depth[i];
  const pixels = raw.map((point, index) => {
    const l = luma(point.color);
    const iceIndex = clamp(1 + Math.round(l * 5.6), 1, 7);
    return {
      index,
      x: point.x,
      y: point.y,
      up: (maxY - point.y) / spanY,
      depth: Math.max(0, depth[index]),
      edge: depth[index] === 0,
      outward: dirs[index],
      frosted: false,
      frostU: null,
      base: mixHex(mixHex(point.color, RAMP[iceIndex], 0.6), RAMP[2], 0.3),
      // the upstream rim: dark outline pixels catch pale ice on the top half, deeper blue on the feet
      rim: l < 0.3 && ((maxY - point.y) / spanY > 0.5 || point.x < (minX + maxX) / 2) ? RAMP[5] : l < 0.3 ? RAMP[3] : mixHex(point.color, RAMP[4], 0.55),
      frost: rand(seed, index, 5) < 0.5 ? RAMP[6] : RAMP[5],
    };
  });
  // frost ferns grow in from the outline; each stem/frond pixel carries its own growth key
  const ferns = buildFerns({ pixels, indexOf, seed });
  for (const fern of ferns) {
    const index = indexOf.get(`${fern.x},${fern.y}`);
    if (index === undefined) continue;
    const pixelModel = pixels[index];
    pixelModel.frosted = true;
    if (pixelModel.frostU === null || fern.u < pixelModel.frostU) pixelModel.frostU = fern.u;
  }
  const centerX = (minX + maxX) / 2;
  // breath comes from just under the eyes: the bottom of the top fifth of the body
  const headPixels = pixels.filter((point) => point.up > 0.8);
  const mouth = headPixels.length
    ? { x: Math.round(headPixels.reduce((sum, point) => sum + point.x, 0) / headPixels.length), y: Math.max(...headPixels.map((point) => point.y)) + 1 }
    : { x: Math.round(centerX), y: minY + Math.round(height * 0.2) };
  const ledges = pixels.filter((point) => point.y < minY + height * 0.62 && !cellHas(indexOf, point.x, point.y - 1));
  const icicles = buildIcicles({ pixels, indexOf, seed, minY, height });
  const model = {
    source: snapshot.source,
    phase,
    seed,
    mirror,
    centerX,
    centerY: (minY + maxY) / 2,
    maxDepth,
    bounds: { ...snapshot.bounds },
    pixels,
    ferns,
    mouth,
    ledges,
    icicles,
  };
  return mirror ? mirrorModel(model, minX + maxX) : model;
}

/** Mirror a finished body model across the sprite's vertical axis (exact mirror of every derived feature). */
function mirrorModel(model, axis) {
  const mx = (x) => axis - x;
  return {
    ...model,
    pixels: model.pixels.map((point) => ({
      ...point,
      x: mx(point.x),
      outward: point.outward ? point.outward.map(([dx, dy]) => [-dx, dy]) : null,
    })),
    ferns: model.ferns.map((fern) => ({ ...fern, x: mx(fern.x) })),
    ledges: model.ledges.map((point) => ({ ...point, x: mx(point.x) })),
    icicles: model.icicles.map((icicle) => ({ ...icicle, x: mx(icicle.x), pickX: mx(icicle.pickX) })),
    mouth: { ...model.mouth, x: mx(model.mouth.x) },
  };
}

/** Six icicles under the hair tips / jaw / hands (two extreme-x picks per height band, like the original). */
function buildIcicles({ pixels, indexOf, seed, minY, height }) {
  const candidates = [];
  for (const point of pixels) {
    if (cellHas(indexOf, point.x, point.y + 1)) continue; // a bottom edge
    let clear = 0;
    while (clear < 6 && !cellHas(indexOf, point.x, point.y + 1 + clear)) clear += 1;
    if (clear < 4) continue;
    const fromTop = (point.y - minY) / Math.max(1, height - 1);
    if (fromTop < 0.04 || fromTop > 0.72) continue;
    candidates.push({ x: point.x, y: point.y, fromTop, clear });
  }
  const bands = [
    [0, 0.36], // hair tips
    [0.36, 0.5], // jaw
    [0.5, 0.72], // hands
  ];
  const out = [];
  let slot = 0;
  for (const [lo, hi] of bands) {
    const inBand = candidates.filter((point) => point.fromTop >= lo && point.fromTop < hi);
    if (!inBand.length) continue;
    const picks = [inBand.reduce((a, b) => (b.x < a.x ? b : a)), inBand.reduce((a, b) => (b.x > a.x ? b : a))];
    for (const pick of picks) {
      if (out.some((icicle) => icicle.pickX === pick.x && icicle.pickY === pick.y)) continue;
      out.push({
        index: slot,
        pickX: pick.x,
        pickY: pick.y,
        x: pick.x,
        baseY: pick.y + 1,
        len: Math.min(pick.clear - 1, randRange(seed, slot, 43, 3, 5.5)),
        phase: rand(seed, slot, 41),
        period: slot % 2 ? 1 : 2, // seconds; both divide the 2 s loop exactly
        fromTop: pick.fromTop,
      });
      slot += 1;
    }
  }
  return out;
}

/** Icicle state at loop time `phase`: visible length and the falling drop (null when no drop is out). */
export function icicleStateAt(model, phase) {
  if (!model) return [];
  return model.icicles.map((icicle) => {
    const u = (((phase / icicle.period + icicle.phase) % 1) + 1) % 1;
    const L = icicle.len * (0.55 + 0.45 * Math.sin(Math.PI * u));
    let drop = null;
    if (u > 0.7 && u < 0.86) drop = { x: icicle.x, y: icicle.baseY + Math.round(L), alpha: 1, u };
    else if (u >= 0.86) {
      const f = (u - 0.86) * icicle.period;
      const y = icicle.baseY + Math.round(L) + 0.5 * 760 * f * f * 0.6;
      drop = { x: icicle.x, y, alpha: Math.sin(Math.PI * ((u - 0.86) / 0.14)), u };
    }
    return { index: icicle.index, x: icicle.x, baseY: icicle.baseY, u, len: L, drop };
  });
}

/** Seam-continuous 9-flake snowfall: each flake is a closed-form function of the loop phase. */
export function snowAt(phase, model, seed) {
  const p = phase / DURATION;
  const out = [];
  for (let i = 0; i < SNOW_FLAKES; i += 1) {
    const born = i / SNOW_FLAKES;
    const life = randRange(seed, i, 31, 1.2, 1.8) / DURATION;
    const age = ((p - born + 1) % 1);
    if (age > life) continue;
    const u = age / life;
    const ageSec = age * DURATION;
    const x = model.centerX + randRange(seed, i, 33, -11, 11) + Math.sin(ageSec * 3 + rand(seed, i, 35) * TAU) * 1.5;
    const y = model.bounds.minY - 9 + u * (model.bounds.height + 12);
    const alpha = 0.85 * Math.min(1, ageSec * 4) * (1 - u * u);
    if (alpha <= 0.03) continue;
    out.push({ index: i, x, y, alpha, color: rand(seed, i, 37) < 0.5 ? WHITE : RAMP[6], size: rand(seed, i, 39) > 0.82 ? 2 : 1 });
  }
  return out;
}

/** The shiver flings a handful of flakes off the body (upstream: only during the first half of each shiver). */
export function shiverFlakesAt(phase, model, seed) {
  const env = shiverAt(phase);
  if (env <= 0.05) return [];
  const p = phase / DURATION;
  const out = [];
  for (let i = 0; i < 8; i += 1) {
    const side = i % 2 ? 1 : -1;
    const vx = side * (20 + 30 * rand(seed, i, 4));
    const vy = -(20 + 30 * rand(seed, i, 5));
    const x = model.centerX + side * (7 + 6 * rand(seed, i, 6)) + vx * env * (1 / 30) * 9;
    const y = model.centerY + 3 * rand(seed, i, 7) + vy * env * (1 / 30) * 9 + 0.5 * 300 * Math.pow(env / 30, 2);
    out.push({ index: i, x, y, alpha: 1.2 - env * 1.4, color: i % 3 ? RAMP[6] : WHITE });
  }
  return out;
}

// ---- drawing: the frozen body takeover (replaceActor: "target") --------------------------------------

function drawShadow(ctx, project, feet) {
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  ellipseFill(ctx, p.x, p.y, 8, 3.5, SHADOW, 0.45);
  ellipseFill(ctx, p.x, p.y, 5, 2, SHADOW, 0.24);
}

function drawBreath(ctx, phase, model) {
  const bph = (((phase / 1) % 1) + 1) % 1; // one breath cycle per second -> two per loop
  for (let i = 0; i < 4; i += 1) {
    const age = bph - 0.35 - i * 0.05;
    if (age < 0 || age > 0.65) continue;
    const u = age / 0.65;
    const alpha = 0.32 * (1 - u) * Math.min(1, u * 8);
    if (alpha <= 0.03) continue;
    const x = model.mouth.x + 1 + age * 8 + i;
    const y = model.mouth.y - age * 6 - i * 0.5;
    const rad = 0.7 + 2.1 * Math.sqrt(u);
    disc(ctx, x, y, rad, RAMP[7], alpha);
    disc(ctx, x - rad * 0.2, y - rad * 0.3, rad * 0.5, WHITE, alpha * 0.8);
  }
}

function drawFrozenBody(ctx, project, phase, model, seed, feet) {
  drawShadow(ctx, project, feet);
  const grow = fernGrowAt(phase);
  const shake = shiverAt(phase) > 0 ? (Math.floor(phase * 50) % 2 ? 1 : -1) : 0;
  // cold light lifting off the body
  glowPx(ctx, model.centerX, model.centerY, 30, RAMP[4], 0.16 + 0.05 * Math.cos(TAU * (phase / DURATION)));
  glowPx(ctx, model.centerX, model.centerY + 8, 16, RAMP[5], 0.08);
  for (const point of model.pixels) {
    style(ctx, bodyColorAt(point, grow), 1);
    pixel(ctx, point.x + shake, point.y);
  }
  // breath steams from under the eyes between shivers
  drawBreath(ctx, phase, model);
  // snow falling and settling
  for (const flake of snowAt(phase, model, seed)) {
    style(ctx, flake.color, flake.alpha);
    ctx.fillRect(Math.round(flake.x), Math.round(flake.y), flake.size, flake.size);
  }
}

// ---- drawing: the far-layer cold aura (relativeOrder -1) ---------------------------------------------

function drawColdAura(ctx, phase, model, seed) {
  const grow = fernGrowAt(phase);
  glowPx(ctx, model.centerX - 2, model.centerY - 2, 26, RAMP[2], 0.16 + 0.04 * Math.cos(TAU * (phase / DURATION)));
  glowPx(ctx, model.centerX + 3, model.centerY + 4, 18, RAMP[3], 0.1);
  // dim frost ticks on the far / upper silhouette: reads as rime growing behind the body
  for (const point of model.pixels) {
    if (!point.edge || !point.outward || point.frostU === null || point.frostU > grow) continue;
    const far = point.outward.filter(([dx, dy]) => dy < 0 || dx < 0);
    if (!far.length) continue;
    const [dx, dy] = far[0];
    const len = 1 + Math.floor(grow * randRange(seed, point.index, 25, 1, 2.6));
    for (let j = 1; j <= len; j += 1) {
      px(ctx, point.x + dx * j, point.y + dy * j, j === len ? mixHex(RAMP[4], RAMP[2], 0.4) : RAMP[3], 0.55 + 0.25 * grow);
    }
  }
}

// ---- drawing: the near-layer ice rim + icicles (relativeOrder +1) ------------------------------------

function drawIceFront(ctx, phase, model, seed) {
  const grow = fernGrowAt(phase);
  const shake = shiverAt(phase) > 0 ? (Math.floor(phase * 50) % 2 ? 1 : -1) : 0;
  // bright frost ticks spilling out of the near / lower silhouette (the "front ice rim")
  for (const point of model.pixels) {
    if (!point.edge || !point.outward || point.frostU === null || point.frostU > grow) continue;
    const near = point.outward.filter(([dx, dy]) => dy > 0 || dx > 0);
    if (!near.length) continue;
    const [dx, dy] = near[0];
    const len = 1 + Math.floor(grow * randRange(seed, point.index, 49, 1, 2.4));
    for (let j = 1; j <= len; j += 1) {
      px(ctx, point.x + dx * j + shake, point.y + dy * j, j === len ? WHITE : RAMP[6], 0.9);
    }
  }
  // snow settled on the head and shoulders
  for (const point of model.ledges) {
    const h = rand(model.seed, point.index, 53);
    px(ctx, point.x + shake, point.y - 1, RAMP[7], 1);
    if (h > 0.55) px(ctx, point.x + shake, point.y - 2, h > 0.8 ? RAMP[6] : RAMP[7], 1);
  }
  // a jagged ice casing: spikes off the head/shoulder ledges and off the side silhouette
  for (const point of model.ledges) {
    const h = rand(model.seed, point.index, 57);
    if (h < 0.4) continue;
    const len = 1 + Math.floor(h * 2.6);
    for (let j = 1; j <= len; j += 1) px(ctx, point.x + shake, point.y - 1 - j, j === len ? WHITE : RAMP[5], 0.9);
  }
  // the hanging icicles: grow, a drop gathers and falls
  for (const state of icicleStateAt(model, phase)) {
    const L = Math.round(state.len);
    for (let j = 0; j < L; j += 1) {
      const v = j / Math.max(1, L);
      const color = v > 0.75 ? WHITE : v < 0.3 ? RAMP[7] : RAMP[6];
      px(ctx, state.x + shake, state.baseY + j, color, 1);
      if (v < 0.5) px(ctx, state.x + 1 + shake, state.baseY + j, RAMP[4], 0.85);
    }
    glowPx(ctx, state.x + shake, state.baseY + L * 0.6, 4, RAMP[5], 0.18);
    if (state.drop) {
      if (state.drop.alpha > 0.05) {
        px(ctx, state.drop.x + shake, state.drop.y, RAMP[6], state.drop.alpha);
        px(ctx, state.drop.x + shake, state.drop.y - 1, RAMP[5], state.drop.alpha * 0.8);
      }
      if (state.drop.u > 0.86) {
        // the drop hits the floor frost under the body: a tiny splash at the bottom edge
        const splash = Math.sin(Math.PI * ((state.drop.u - 0.86) / 0.14));
        glowPx(ctx, state.drop.x, model.bounds.maxY + 2, 3, RAMP[5], 0.25 * splash);
      }
    }
  }
  // the shiver throws a few flakes off
  for (const flake of shiverFlakesAt(phase, model, seed)) {
    if (flake.alpha <= 0.05) continue;
    px(ctx, flake.x, flake.y, flake.color, flake.alpha);
  }
  if (shiverAt(phase) > 0.6) {
    sparkle(ctx, model.centerX + 8, model.bounds.minY + 4, 1 + Math.round(2 * shiverAt(phase)), RAMP[6], RAMP[5], 0.4);
  }
}

// ---- drawing: the floor frost (world space) ----------------------------------------------------------

function drawFloorFrost(ctx, project, phase, seed, feet) {
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  const reach = 13 + 3.5 * Math.sin(TAU * (phase / DURATION));
  groundDisc(ctx, project, feet, reach + 4, {
    step: 2,
    z: 0.05,
    alphaAt: (u) => 0.06 + 0.18 * (1 - u) * (1 - u),
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx * 2), Math.round(wy * 2), 11) > 0.62 ? RAMP[4] : RAMP[3]),
  });
  for (let i = 0; i < 44; i += 1) {
    const a = rand(seed, i, 13) * TAU;
    const r = reach * (0.55 + 0.45 * rand(seed, i, 15));
    const q = project({ x: feet.x + Math.cos(a) * r, y: feet.y + Math.sin(a) * r * 0.85, z: 0 });
    const twinkle = Math.sin(TAU * 2 * (phase / DURATION) + rand(seed, i, 17) * TAU) > 0.9;
    px(ctx, q.x, q.y, twinkle ? WHITE : rand(seed, i, 19) > 0.5 ? RAMP[6] : RAMP[5], 0.5 + 0.4 * rand(seed, i, 21));
  }
  // rime crystals standing out of the crust (real height above the floor plane)
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * TAU + rand(seed, i, 51) * 0.4;
    const r = 4 + randRange(seed, i, 53, 3, 13);
    const h = 1.5 + randRange(seed, i, 55, 1, 4.5) * (0.7 + 0.3 * Math.sin(TAU * (phase / DURATION) + i));
    const base = project({ x: feet.x + Math.cos(a) * r, y: feet.y + Math.sin(a) * r * 0.8, z: 0 });
    const top = project({ x: feet.x + Math.cos(a) * r, y: feet.y + Math.sin(a) * r * 0.8, z: h });
    linePx(ctx, base.x, base.y, top.x, top.y, i % 3 ? RAMP[5] : RAMP[6], 0.55);
    if (h > 2.5) px(ctx, top.x, top.y, WHITE, 0.7);
  }
  groundRing(ctx, project, feet, { radius: reach * 0.62, color: RAMP[5], alpha: 0.3, thickness: 1 });
  groundRing(ctx, project, feet, { radius: reach, color: RAMP[4], alpha: 0.22, thickness: 1 });
  glowPx(ctx, p.x, p.y, reach * 0.85, RAMP[3], 0.12);
}

// ---- drawing: legacy-host fallback (no characterPixels) ----------------------------------------------

function drawFallbackAura(ctx, project, phase, seed, feet, core) {
  const c = project(core);
  glowPx(ctx, c.x, c.y, 24, RAMP[3], 0.3);
  glowPx(ctx, c.x, c.y, 12, RAMP[5], 0.2);
  for (let i = 0; i < 18; i += 1) {
    const a = TAU * (i / 18) + phase * 1.4;
    const r = 8 + rand(seed, i, 33) * 8;
    const alpha = 0.45 + 0.35 * Math.sin(TAU * (phase / DURATION) + i);
    if (alpha <= 0.05) continue;
    px(ctx, c.x + Math.cos(a) * r, c.y + Math.sin(a) * r * 0.6, i % 3 ? RAMP[6] : WHITE, alpha);
  }
  for (let i = 0; i < 10; i += 1) {
    const a = rand(seed, i, 35) * TAU;
    const r = 3 + rand(seed, i, 37) * 10;
    const base = { x: feet.x + Math.cos(a) * r, y: feet.y + Math.sin(a) * r * 0.8, z: 0 };
    const top = { x: base.x, y: base.y, z: 2 + rand(seed, i, 39) * 4 };
    worldLine(ctx, project, base, top, i % 2 ? RAMP[5] : RAMP[6], 0.7);
  }
  groundRing(ctx, project, feet, { radius: 10 + 2 * Math.sin(TAU * (phase / DURATION)), color: RAMP[5], alpha: 0.25 });
}

// ---- sample contract ---------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // A loop: every time wraps onto the exact 120 Hz phase grid, so t, t+duration and negative times are identical.
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const feet = anchorOf(resolveAnchor, "target", "feet", phase, TARGET_FEET_FALLBACK);
  const core = anchorOf(resolveAnchor, "target", "hit", phase, { ...TARGET_HIT_FALLBACK, z: feet.z + 13.2 });
  const groundPoint = { x: feet.x, y: feet.y };
  const model = buildBody({ characterPixels: options.characterPixels, seed, phase, facing: options.facing });

  const items = [
    {
      id: "frozen-floor",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawFloorFrost(ctx, project, phase, seed, feet);
      },
    },
  ];

  if (!model) {
    // legacy host: no actor takeover, a pure frost aura around the chest anchor carries the status
    items.push({
      id: "frozen-aura",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFallbackAura(ctx, project, phase, seed, feet, core);
      },
    });
    return items;
  }

  items.push(
    {
      // far half of the encasement: cold aura behind the sprite, occluded by the frozen body
      id: "frozen-shell-back",
      layer: "world",
      actor: "target",
      relativeOrder: -1,
      draw(ctx) {
        drawColdAura(ctx, phase, model, seed);
      },
    },
    {
      // the takeover: the original hides the stand-in for the whole loop (`actorAlpha = 0`)
      id: "frozen-body",
      layer: "world",
      replaceActor: "target",
      draw(ctx, project) {
        drawFrozenBody(ctx, project, phase, model, seed, feet);
      },
    },
    {
      // near half: the front ice rim (bright frost spikes, snow ledges, hanging icicles and their drops)
      id: "frozen-ice-front",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx) {
        drawIceFront(ctx, phase, model, seed);
      },
    },
  );
  return items;
}

/** Side-view original player (vendored pixelfx status/frozen, MIT) for the horizontal reference canvas. */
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

// ---- test/telemetry hooks (not part of the sample interface) -----------------------------------------

function modelAt(t, options = {}) {
  return buildBody({ ...options, seed: sanitizeSeed(options.seed, defaultSeed), phase: phaseTime(t) });
}

/** The frozen-body pixel colours the takeover actually paints at t (no shiver offset; see `shiverAt`). */
function bodyPixelsAt(t, options = {}) {
  const model = modelAt(t, options);
  const grow = fernGrowAt(t);
  if (!model) return { source: "fallback", mirror: false, phase: phaseTime(t), grow, pixels: [], bounds: null, ferns: [] };
  return {
    source: model.source,
    mirror: model.mirror,
    phase: phaseTime(t),
    grow,
    shake: shiverAt(t) > 0 ? (Math.floor(phaseTime(t) * 50) % 2 ? 1 : -1) : 0,
    bounds: model.bounds,
    frostCount: model.pixels.filter((point) => point.frostU !== null && point.frostU <= grow).length,
    ferns: model.ferns.map((fern) => ({ x: fern.x, y: fern.y, u: fern.u, fern: fern.fern })),
    pixels: model.pixels.map((point) => ({
      index: point.index,
      x: point.x,
      y: point.y,
      depth: point.depth,
      edge: point.edge,
      frostU: point.frostU,
      color: bodyColorAt(point, grow),
    })),
  };
}

/** Frost coverage telemetry: how much of the fern field (and of the rim/core bands) has grown in at t. */
function frostCoverageAt(t, options = {}) {
  const model = modelAt(t, options);
  const grow = fernGrowAt(t);
  if (!model) return { source: "fallback", grow, reached: 0, total: 0, fernPixels: 0 };
  const fernPixels = model.pixels.filter((point) => point.frostU !== null);
  const reached = fernPixels.filter((point) => point.frostU <= grow).length;
  const rim = model.pixels.filter((point) => point.depth === 0);
  const core = model.pixels.filter((point) => point.depth >= model.maxDepth);
  const frozen = (point) => point.frostU !== null && point.frostU <= grow;
  return {
    source: model.source,
    grow,
    reached,
    fernPixels: fernPixels.length,
    total: model.pixels.length,
    rimFrozen: rim.length ? rim.filter(frozen).length / rim.length : 0,
    coreFrozen: core.length ? core.filter(frozen).length / core.length : 0,
    deepest: fernPixels.reduce((max, point) => Math.max(max, frozen(point) ? point.depth : 0), 0),
    maxDepth: model.maxDepth,
  };
}

function iciclesAt(t, options = {}) {
  const model = modelAt(t, options);
  if (!model) return [];
  return icicleStateAt(model, phaseTime(t)).map((state) => ({ ...state, drop: state.drop ? { x: state.drop.x, y: state.drop.y, alpha: state.drop.alpha } : null }));
}

function snowAtTime(t, options = {}) {
  const model = modelAt(t, options);
  if (!model) return [];
  return snowAt(phaseTime(t), model, sanitizeSeed(options.seed, defaultSeed));
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    loopFps: LOOP_FPS,
    loopFrames: LOOP_FRAMES,
    shiverCenters: SHIVER_CENTERS,
    shiverHalf: SHIVER_HALF,
    snowFlakes: SNOW_FLAKES,
    snapshotTime: SNAPSHOT_T,
    palette: RAMP,
  }),
  phaseTime,
  mirrorFor,
  shiverAt,
  fernGrowAt,
  snapshotOf,
  buildBody,
  bodyColorAt,
  icicleStateAt,
  snowAt,
  shiverFlakesAt,
  bodyPixelsAt,
  frostCoverageAt,
  iciclesAt,
  snowAtTime,
  /** Which pixels are edge / where the six icicles are anchored (geometry assertions). */
  icicleAnchors(t, options = {}) {
    const model = modelAt(t, options);
    return model ? model.icicles.map((icicle) => ({ ...icicle })) : [];
  },
});