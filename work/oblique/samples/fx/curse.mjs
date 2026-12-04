// Sample — pixelfx shadow/curse, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/shadow/curse.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT; the void ramp + bone palette and the skull/flood recipe come from pixelfx
// `shadow/_lib.js`, itself adapted from Sprite Fusion's poison aura, MIT). Beats kept from the original: wisps
// gather over the head, a skull stamps down with a white flash, its eyes burn as the curse floods the body from the
// crown down, then the skull cracks and crumbles into tumbling bone chunks while the violet aura ebbs away. 3.4 s
// one-shot, target-relative (upstream `act.onBody` + actor 2).
//
// Oblique rebuild:
//   * the skull is a *world-anchored billboard*: its centre is `resolveAnchor("target", "hit", t)` lifted above the
//     head (world z), so the skull hangs over the target's head in the oblique projection, drops with the stamp and
//     bobs with the target's breathing. It is always drawn upright in design space (like the C10 billboard rule),
//     never sheared by the projection;
//   * the aura is a real 3D ring of void motes around the body: far-side points (`y < target feet y`) go in the
//     `relativeOrder:-1` item (the body occludes them), near-side points in the `+1` item. Both layers are present
//     for the whole hold, and the start angle rotates with the caster's ground facing;
//   * the body flood is sampled through `ctx.characterPixels("target", t)`: the curse colour of every body pixel is
//     derived from the same luma ramp as the original, painted over the sprite in the front layer, with the flood
//     front, the running high band and the crawling violet rim. A host without the capability degrades to the
//     skull/aura/pool without the tint (no throw);
//   * the skull's glyph cells become world chunks on BREAK (each with its own z arc, gravity and ground point, so
//     they really sort against the characters), and the floor pool / shadow stain is world-plane geometry under the
//     feet. Everything is a closed-form function of (t, seed, facing, resolveAnchor, characterPixels) — no frame
//     history — and the one-shot returns `[]` from `duration` on, with the tail (ebbing aura, sinking chunks, fading
//     stain) cleaned up before then.

import { TAU, clamp, ease, luma, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, groundDisc, groundRing, linePx, projectWorld, px, ringPx, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/shadow/curse.js";

export const id = "curse";
export const name = "暗影诅咒";
export const referenceEffectId = "pixelfx:shadow/curse";
export const duration = 3.4;
export const loop = false;
export const defaultSeed = 9; // upstream `options.seed`
export const description =
  "黑雾在受击者头顶聚集，骷髅印记从高处砸落（白光冲击环），眼窝燃起紫焰并把诅咒从头顶灌满全身（暗紫贴体、亮紫边缘、下行的光带），1.72s 骷髅裂开、1.98s 崩成坠落的骨块；脚下暗影池张开，随后诅咒退去、骷髅印记淡去，地面留下暗影残渍到 3.4s 收尾。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "黑雾聚拢" },
  { t: 0.5, label: "骷髅将落" },
  { t: 0.55, label: "骷髅砸落 + 白闪冲击环" },
  { t: 0.9, label: "眼窝燃烧 / 诅咒灌注身体" },
  { t: 1.72, label: "骷髅裂开" },
  { t: 1.98, label: "骷髅崩碎 / 骨块坠落" },
  { t: 2.7, label: "诅咒退去 / 暗影残渍" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const CLEAR = duration; // 3.4 s one-shot
const STAMP = 0.55; // the skull slams down (upstream STAMP)
const STAMP_HOLD = 0.067; // white frames on impact (upstream two 30 Hz frames)
const CRACK = 1.72; // cracks run out of the crown (upstream CRACK)
const BREAK = 1.98; // the skull crumbles (upstream BREAK)
const FLOOD = [STAMP + 0.04, STAMP + 0.42]; // the curse floods the body head-down
const EBB = [BREAK + 0.15, BREAK + 0.75]; // ...and recedes
const CHUNK_LIFE = [0.8, 1.2]; // bone chunks fade before the tail
const SIGIL_FADE = [2.2, 3.1]; // the curse mark over the head fades out in the tail
const POOL_FADE = [2.6, 3.35]; // the shadow pool sinks back into the floor
const ACTOR = "target"; // upstream actor 2
const HEAD_HOOK = "hit"; // the skull hangs above the hit anchor (world z)
const FEET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 0 });
const HIT_FALLBACK = Object.freeze({ x: 82, y: -29.5, z: 13.2 });
const SKULL_LIFT = 17.5; // world units above the hit anchor: skull centre over the head
const SKULL_DROP = 17; // world units the skull falls during STAMP
const SKULL_SHIFT = 13; // the skull bobs 1 px for every ~1.3 world z units? (kept for telemetry)
const POOL_RADIUS = 21;
const WISPS = 26;
const AURA_POINTS = 26;
const CHUNKS = 18;
const GRIT = 26;
const RESIDUE = 8;

// ---- palette (pixelfx `shadow/_lib.js` VOID + curse.js bone, MIT) --------------------------------
const VOID = Object.freeze(["#06040b", "#150c26", "#2a1150", "#461a84", "#6f2cc0", "#9d5cec", "#cfa6ff", "#f6eaff"]);
const BONE = Object.freeze(["#170f26", "#4a3a6e", "#7f6ea6", "#b3a4d4", "#e2d8f6"]);
const WHITE = "#ffffff";
const SOCKET = VOID[0];

// the skull glyph (17 x 18), drawn from the upper left: k outline, d/m/l/h bone dark->bright, e sockets, n nose,
// t teeth, g the gaps between them (adapted from the vendored pixelfx skull, MIT)
const SKULL = Object.freeze([
  "......kkkkk......",
  "....kkhhhhlkk....",
  "...khhhhhhlllk...",
  "..khhhhhllllllk..",
  ".khhhhlllllllmmk.",
  ".khhhllllllllmmk.",
  "khhllllllllllmmdk",
  "khlldddllldddmmdk",
  "khleeeeelleeeeedk",
  "kleeeeeelleeeeedk",
  "kleeeeeemleeeeedk",
  "kmleeeelmmleeedkk",
  ".kmmlllmnnmlmddk.",
  "..kmmlmnnnnmddk..",
  "..kdmlllmmlmddk..",
  "...kgtgtgtgtgk...",
  "...kdgtgtgtgdk...",
  "....kkkkkkkkk....",
]);
const SW = SKULL[0].length;
const SH = SKULL.length;
const EYES = Object.freeze([Object.freeze({ x: -3.5, y: 1.5 }), Object.freeze({ x: 3.5, y: 1.5 })]);

/** Crack key (its turn to split, 0..1) for every skull cell: four jagged paths from the crown to the sockets. */
const CRACK_KEYS = (() => {
  const out = new Map();
  const paths = [
    [[8, 1], [7, 3], [8, 5], [6, 6], [5, 7]],
    [[9, 1], [10, 3], [10, 4], [12, 6], [12, 7]],
    [[4, 3], [3, 5], [2, 6]],
    [[13, 4], [14, 6]],
  ];
  for (const path of paths) {
    const length = path.length - 1;
    for (let k = 0; k < length; k += 1) {
      const [x0, y0] = path[k];
      const [x1, y1] = path[k + 1];
      const steps = Math.max(1, Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let s = 0; s <= steps; s += 1) {
        const x = Math.round(x0 + ((x1 - x0) * s) / steps);
        const y = Math.round(y0 + ((y1 - y0) * s) / steps);
        const key = y * SW + x;
        if (!out.has(key)) out.set(key, (k + s / Math.max(1, steps)) / length);
      }
    }
  }
  return out;
})();

const inSkull = (u, v) => u >= 0 && v >= 0 && u < SW && v < SH && SKULL[v][u] !== ".";

// ---- timeline helpers ----------------------------------------------------------------------------

/** Clamped effect time; `atEnd` is true from `duration` on (the sample then returns no items). */
export function curseTime(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  return { time, atEnd: time >= CLEAR };
}

export function timePhase(t) {
  const { time } = curseTime(t);
  return {
    time,
    flood: smooth(FLOOD[0], FLOOD[1], time),
    ebb: 1 - smooth(EBB[0], EBB[1], time),
    crack: smooth(CRACK, BREAK, time),
    stamped: time >= STAMP,
    broken: time >= BREAK,
  };
}

const facingAngleOf = (options = {}) => {
  const facing = normalizeFacing(options.facing);
  return Math.atan2(facing.y, facing.x);
};

/** The target's feet / hit (head) anchors at effect time t. */
export function anchorsAt(t, options = {}) {
  const time = curseTime(t).time;
  return {
    time,
    feet: anchorOf(options.resolveAnchor, ACTOR, "feet", time, FEET_FALLBACK),
    hit: anchorOf(options.resolveAnchor, ACTOR, HEAD_HOOK, time, HIT_FALLBACK),
  };
}

/**
 * The world-space skull state: centre (hit anchor lifted above the head, dropping during the stamp), scale, squash,
 * white-frame and crack progress. `visible` is false before STAMP and from BREAK on (the chunks take over).
 */
export function skullStateAt(t, options = {}) {
  const { time, atEnd } = curseTime(t);
  const { feet, hit } = anchorsAt(t, options);
  const visible = time >= STAMP && time < BREAK && !atEnd;
  const u = clamp((time - STAMP) / 0.1);
  const scale = time < STAMP + 0.1 ? 1.7 - 0.7 * ease.inQuad(u) : 1;
  const land = time - STAMP - 0.1;
  const squash = land > 0 ? 1 - 0.16 * Math.exp(-land * 18) * Math.cos(land * 40) : 1;
  const shake = time > CRACK ? (time - CRACK) * 4 : 0;
  const shakeX = Math.round(Math.sin(time * 61) * shake);
  const bobY = land > 0 ? Math.round(Math.sin(time * 3.4) * 1.2) : 0;
  const dropZ = time < STAMP + 0.1 ? SKULL_DROP * (1 - ease.inQuad(u)) : 0;
  const center = { x: hit.x, y: hit.y, z: hit.z + SKULL_LIFT + dropZ };
  const crack = smooth(CRACK, BREAK, time);
  return {
    time,
    visible,
    feet,
    hit,
    center,
    scale,
    squash,
    offset: { x: shakeX, y: bobY },
    white: time < STAMP + STAMP_HOLD,
    crack,
    burn: smooth(STAMP + 0.1, STAMP + 0.25, time) * (1 + 0.4 * crack),
    dropZ,
  };
}

/**
 * The skull glyph cells the frame paints: for every glyph cell its design pixel and colour (the white stamp frame,
 * the bone palette, the burned sockets and the crack split). `project` is required because the billboard position
 * is the projection of the world skull centre.
 */
export function skullCellsAt(t, options = {}, project = null) {
  const state = skullStateAt(t, options);
  if (!state.visible || typeof project !== "function") return { state, screen: null, cells: [] };
  const screen = projectWorld(project, state.center);
  const cx = Math.round(screen.x) + state.offset.x;
  const cy = Math.round(screen.y) + state.offset.y;
  const s = state.scale;
  // the falling skull is enlarged: draw each glyph cell as a solid block so the pixel-art stays readable
  const block = s >= 1.25 ? 2 : 1;
  const seen = new Set();
  const cells = [];
  for (let v = 0; v < SH; v += 1) {
    for (let u = 0; u < SW; u += 1) {
      const ch = SKULL[v][u];
      if (ch === ".") continue;
      const snappedU = Math.round(cx + (u - (SW - 1) / 2) * s);
      const snappedV = Math.round(cy + (v - (SH - 1) / 2) * s * state.squash);
      const crackKey = CRACK_KEYS.get(v * SW + u);
      const cracked = crackKey !== undefined && crackKey < state.crack;
      let color;
      if (state.white) color = ch === "e" || ch === "n" ? VOID[5] : WHITE;
      else if (cracked) color = state.crack > 0.55 && (u + v) % 2 ? VOID[6] : BONE[0];
      else if (ch === "e" || ch === "n") color = SOCKET;
      else if (ch === "k") color = BONE[0];
      else if (ch === "d") color = BONE[1];
      else if (ch === "m") color = BONE[2];
      else if (ch === "l") color = BONE[3];
      else color = BONE[4];
      for (let oy = 0; oy < block; oy += 1) {
        for (let ox = 0; ox < block; ox += 1) {
          const x = snappedU + ox;
          const y = snappedV + oy;
          if (x < -8 || x > 328 || y < -8 || y > 188) continue;
          const key = `${x},${y}`;
          if (seen.has(key)) continue;
          seen.add(key);
          cells.push({ x, y, color, glyph: ch, cracked });
        }
      }
    }
  }
  return { state, screen, cells };
}

// ---- wisps gathering over the head ---------------------------------------------------------------

/**
 * The void wisps spiralling into the skull position before the stamp (upstream: motes and soot gather over the head,
 * pulled in by `attract`). Near/far split sends the far half behind the target sprite.
 */
export function wispStatesAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { time, atEnd } = curseTime(t);
  if (atEnd || time >= STAMP + 0.12) return { time, center: null, wisps: [] };
  const { hit } = anchorsAt(t, options);
  const center = { x: hit.x, y: hit.y, z: hit.z + SKULL_LIFT };
  const base = facingAngleOf(options);
  const wisps = [];
  for (let i = 0; i < WISPS; i += 1) {
    const spawn = rand(seed, i, 1) * (STAMP - 0.04);
    const life = randRange(seed, i, 2, 0.35, 0.6);
    const age = time - spawn;
    if (age < 0 || age > life) continue;
    const u = age / life;
    const theta = rand(seed, i, 3) * TAU + base + u * (2.2 + rand(seed, i, 4) * 2.4);
    const radius = randRange(seed, i, 5, 24, 42) * (1 - u * 0.86);
    const z = randRange(seed, i, 6, -6, 12) * (1 - u);
    const world = { x: center.x + Math.cos(theta) * radius, y: center.y + Math.sin(theta) * radius * 0.9, z: center.z + z };
    wisps.push({
      i,
      near: Math.sin(theta) >= 0,
      world,
      u,
      color: i % 4 === 0 ? VOID[6] : i % 3 === 0 ? VOID[5] : VOID[4],
      size: i % 5 === 0 ? 2 : 1,
      alpha: 0.55 + 0.45 * Math.sin(u * Math.PI),
    });
  }
  return { time, center, wisps };
}

// ---- aura ring (C4 front/back split) -------------------------------------------------------------

/**
 * The curse aura: a ring of void motes around the body at chest height, plus a slow swirl. Points in front of the
 * actor (`y > feet.y`) belong to the front item; points behind belong to the back item. The ring orientation follows
 * the caster's facing.
 */
export function auraAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { time, atEnd } = curseTime(t);
  const { flood, ebb } = timePhase(t);
  const { feet, hit } = anchorsAt(t, options);
  const base = facingAngleOf(options);
  const strength = smooth(STAMP - 0.1, STAMP + 0.2, time) * (0.35 + 0.65 * ebb);
  const hold = time >= STAMP - 0.1 && time < CLEAR - 0.02 && !atEnd;
  const points = [];
  if (hold) {
    const chestZ = (hit.z + feet.z) / 2 + 3;
    const radius = 14.5 + 1.6 * Math.sin(time * 2.4);
    for (let i = 0; i < AURA_POINTS; i += 1) {
      const theta = (i / AURA_POINTS) * TAU + base + time * 0.7;
      const sin = Math.sin(theta);
      const jitter = rand(seed, i, 11);
      const rr = radius + (jitter - 0.5) * 3.5;
      const world = {
        x: feet.x + Math.cos(theta) * rr,
        y: feet.y + sin * rr * 0.85,
        z: chestZ + Math.sin(theta * 3 + time * 4.2) * 2.4 + (jitter - 0.5) * 2,
      };
      const lit = 0.5 + 0.5 * Math.sin(theta * 2 + time * 3.1 + i);
      points.push({
        i,
        near: sin >= 0,
        world,
        color: lit > 0.75 ? VOID[6] : lit > 0.45 ? VOID[5] : VOID[4],
        alpha: (0.28 + 0.5 * strength * lit) * (strength < 0.1 ? 0.4 : 1),
      });
    }
  }
  const glow = Math.max(0, strength);
  return {
    time,
    strength,
    flood,
    ebb,
    points,
    bodyGlow: { world: { x: hit.x, y: hit.y, z: (hit.z + feet.z) / 2 + 3 }, alpha: 0.22 * glow },
    frontGlow: { world: { x: feet.x, y: feet.y, z: hit.z }, alpha: 0.05 + 0.1 * glow },
  };
}

// ---- body flood (C6 body pixels) -----------------------------------------------------------------

function normalizeSnapshot(snapshot, time) {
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
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : BONE[3] });
  }
  if (!pixels.length) return null;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of pixels) {
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  const cell = new Set(pixels.map((point) => `${point.x},${point.y}`));
  const edge = pixels.filter(
    (point) =>
      !cell.has(`${point.x - 1},${point.y}`) ||
      !cell.has(`${point.x + 1},${point.y}`) ||
      !cell.has(`${point.x},${point.y - 1}`) ||
      !cell.has(`${point.x},${point.y + 1}`),
  );
  return { source: "characterPixels", time, pixels, edge, bounds: { minY, maxY, height: maxY - minY + 1 } };
}

/** The target's body pixels at time t (fallback marker when the host lacks the capability). */
export function bodySnapshotAt(t, options = {}) {
  const capability = options.characterPixels;
  const { time } = curseTime(t);
  if (typeof capability !== "function") return { source: "fallback", time, pixels: [], edge: [], bounds: null };
  try {
    return normalizeSnapshot(capability(ACTOR, time), time) ?? { source: "fallback", time, pixels: [], edge: [], bounds: null };
  } catch {
    return { source: "fallback", time, pixels: [], edge: [], bounds: null };
  }
}

/**
 * The curse colour of every body pixel the flood has reached (head down), plus the crawling rim. The colour ramp is
 * the original's: body luma -> void ramp, a bright band where the flood front is, a running high band while full.
 * Returns design pixels with an alpha (painted over the sprite by the front item).
 */
export function bodyTintAt(t, options = {}) {
  const snapshot = bodySnapshotAt(t, options);
  const { time } = curseTime(t);
  const { flood, ebb } = timePhase(t);
  if (snapshot.source !== "characterPixels" || flood <= 0 || ebb <= 0) {
    return { source: snapshot.source, flood, ebb, pixels: [], rim: [] };
  }
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { minY, height } = snapshot.bounds;
  const span = Math.max(1, height - 1);
  const pulse = 0.85 + 0.15 * Math.sin(time * 9);
  const bandU = (((time - STAMP) * 1.3) % 1.4) + 0.2;
  const pixels = [];
  for (const point of snapshot.pixels) {
    const u = (point.y - minY) / span;
    if (u > flood + 0.06) continue;
    const edge = flood < 1 && Math.abs(u - flood) < 0.05;
    const band = flood >= 1 && Math.abs(u - bandU) < 0.06;
    const l = luma(point.color);
    const base = l > 0.72 ? VOID[6] : l > 0.5 ? VOID[5] : l > 0.33 ? VOID[4] : l > 0.18 ? VOID[3] : VOID[2];
    const color = edge ? VOID[7] : band ? VOID[6] : base;
    const alpha = edge ? 0.85 : band ? 0.7 * ebb : 0.6 * ebb * pulse;
    pixels.push({ x: point.x, y: point.y, u, color, alpha, edge, band });
  }
  // the crawling violet rim: edge pixels the flood has passed, lit in a travelling wave
  const rim = [];
  for (const point of snapshot.edge) {
    const u = (point.y - minY) / span;
    if (u > flood) continue;
    const wave = Math.sin(point.y * 0.7 - time * 14 + point.x * 0.3);
    rim.push({
      x: point.x,
      y: point.y,
      color: wave > 0.2 ? VOID[6] : VOID[4],
      alpha: (0.4 + 0.4 * Math.max(0, wave)) * ebb,
    });
  }
  return { source: snapshot.source, flood, ebb, pixels, rim };
}

// ---- broken skull -> bone chunks -----------------------------------------------------------------

/**
 * The bone chunks after BREAK: each is one skull glyph cell with its own closed-form ballistic arc (world space,
 * gravity, a single floor bounce) and its own ground point, so the chunks really sort against the scene. The start
 * pose is taken at BREAK so the pieces always fly from exactly where the skull was.
 */
export function chunkStatesAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { time } = curseTime(t);
  const age = time - BREAK;
  if (age < 0) return { time, age, chunks: [] };
  const { hit } = anchorsAt(BREAK, options);
  const center = { x: hit.x, y: hit.y, z: hit.z + SKULL_LIFT };
  const chunks = [];
  for (let i = 0; i < CHUNKS; i += 1) {
    // pick a real skull cell so the pieces visibly come off the skull glyph
    let cell = null;
    for (let attempt = 0; attempt < 12 && !cell; attempt += 1) {
      const u = Math.floor(rand(seed, i, 21 + attempt) * SW);
      const v = Math.floor(rand(seed, i, 41 + attempt) * SH);
      if (inSkull(u, v)) cell = { u, v };
    }
    if (!cell) cell = { u: 8, v: 8 };
    const life = randRange(seed, i, 51, CHUNK_LIFE[0], CHUNK_LIFE[1]);
    if (age > life) continue;
    const vx = randRange(seed, i, 53, -22, 22);
    const vy = randRange(seed, i, 55, -9, 9);
    const vz = randRange(seed, i, 57, -4, 46);
    const g = 190;
    const start = { x: center.x + (cell.u - (SW - 1) / 2), y: center.y + (rand(seed, i, 59) - 0.5) * 2, z: center.z + ((SH - 1) / 2 - cell.v) };
    const flight = Math.min(age, (vz + Math.sqrt(Math.max(0, vz * vz + 2 * g * start.z))) / g);
    const z = Math.max(0, start.z + vz * flight - 0.5 * g * flight * flight);
    const landed = z <= 0.001;
    const world = { x: start.x + vx * flight, y: start.y + vy * flight, z };
    const remaining = 1 - age / life;
    chunks.push({
      i,
      u: cell.u,
      v: cell.v,
      start,
      world,
      z,
      landed,
      age,
      life,
      remaining,
      alpha: remaining < 0.35 ? remaining / 0.35 : 1,
      size: rand(seed, i, 61) > 0.6 ? 2 : 1,
      color: i % 3 === 0 ? BONE[2] : i % 3 === 1 ? BONE[1] : BONE[0],
      groundPoint: { x: world.x, y: world.y },
    });
  }
  return { time, age, chunks };
}

/** Grit / soot thrown off the breaking skull (design space, front layer). */
export function gritStatesAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { time } = curseTime(t);
  const age = time - BREAK;
  if (age < 0 || age > 1.3) return { time, grit: [] };
  const { hit } = anchorsAt(BREAK, options);
  const center = { x: hit.x, y: hit.y, z: hit.z + SKULL_LIFT };
  const grit = [];
  for (let i = 0; i < GRIT; i += 1) {
    const life = randRange(seed, i, 71, 0.8, 1.3);
    if (age > life) continue;
    const angle = rand(seed, i, 73) * TAU;
    const speed = randRange(seed, i, 75, 12, 42);
    const vx = Math.cos(angle) * speed;
    const vz = randRange(seed, i, 77, -6, 30);
    grit.push({
      i,
      offset: { x: (rand(seed, i, 79) - 0.5) * 14, y: (rand(seed, i, 81) - 0.5) * 10 },
      center,
      dx: vx * age,
      dz: vz * age - 90 * age * age,
      remaining: 1 - age / life,
      color: i % 4 === 0 ? VOID[6] : i % 4 === 1 ? BONE[3] : BONE[1],
    });
  }
  return { time, grit };
}

// ---- residual sparks / sigil (the one-shot tail) -------------------------------------------------

/** Faint curse residue that keeps floating up while the effect fades (guarantees a painted tail frame). */
export function residueStatesAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { time, atEnd } = curseTime(t);
  if (atEnd || time < BREAK) return { time, sparks: [] };
  const { hit } = anchorsAt(t, options);
  const sparks = [];
  for (let i = 0; i < RESIDUE; i += 1) {
    const spawn = BREAK + rand(seed, i, 91) * 0.7;
    const life = randRange(seed, i, 93, 0.9, 1.5);
    const age = time - spawn;
    if (age < 0 || age > life) continue;
    const angle = rand(seed, i, 95) * TAU;
    const radius = randRange(seed, i, 97, 2, 11) + age * 2;
    sparks.push({
      i,
      world: {
        x: hit.x + Math.cos(angle) * radius,
        y: hit.y + Math.sin(angle) * radius * 0.7,
        z: hit.z - 2 + age * randRange(seed, i, 99, 6, 14),
      },
      remaining: 1 - age / life,
      color: i % 2 ? VOID[5] : VOID[6],
    });
  }
  return { time, sparks };
}

// ---- floor: the shadow pool + stain --------------------------------------------------------------

/**
 * The shadow pool under the target: opens with the stamp, holds through the curse, sinks away in the tail and leaves
 * a faint stain until `duration` (so the one-shot's very last frame still paints).
 */
export function poolStateAt(t) {
  const { time } = curseTime(t);
  const open = smooth(0.02, STAMP + 0.18, time);
  const fade = 1 - smooth(POOL_FADE[0], POOL_FADE[1], time);
  const stain = smooth(2.4, 2.9, time);
  const radius = 4 + (POOL_RADIUS - 4) * open * (0.86 + 0.14 * fade);
  return {
    time,
    open,
    fade,
    stain,
    radius,
    // the pool's visible darkness: opens, holds, then sinks (the centre stain survives to the end)
    alpha: 0.42 * open * fade,
    stainAlpha: 0.1 * stain,
    pulse: 0.85 + 0.15 * Math.sin(time * 5.5),
  };
}

// ---- drawing -------------------------------------------------------------------------------------

function drawPool(ctx, project, t, feet, seed) {
  const state = poolStateAt(t);
  const facing = facingAngleOf({ facing: seed.facing });
  const center = { x: feet.x, y: feet.y, z: 0 };
  const centerP = projectWorld(project, center);
  if (state.alpha > 0.01) {
    groundDisc(ctx, project, feet, state.radius, {
      step: 2,
      alphaAt: (u) => state.alpha * (1 - u) * (1 - u) * 1.3,
      colorAt: (u, wx, wy) => (rand(seed.seed, Math.round(wx), Math.round(wy), 31) > 0.72 ? VOID[2] : VOID[1]),
    });
    groundDisc(ctx, project, feet, state.radius * 0.72, {
      step: 2,
      alphaAt: (u) => state.alpha * 1.1 * (1 - u),
      colorAt: () => VOID[0],
    });
    // the pool's lip: a violet ring, brighter on the near half
    const segments = 48;
    let prev = null;
    for (let i = 0; i <= segments; i += 1) {
      const angle = (i / segments) * TAU + facing;
      const sin = Math.sin(angle);
      const p = projectWorld(project, { x: feet.x + Math.cos(angle) * state.radius, y: feet.y + sin * state.radius * 0.86, z: 0 });
      const point = { x: Math.round(p.x), y: Math.round(p.y) };
      if (prev && sin > -0.2) linePx(ctx, prev.x, prev.y, point.x, point.y, sin > 0.4 ? VOID[5] : VOID[3], state.alpha * (sin > 0.4 ? 1.6 : 1));
      prev = point;
    }
    // shadow tendrils crawling out of the pool
    for (let i = 0; i < 9; i += 1) {
      const angle = (i / 9) * TAU + facing + rand(seed.seed, i, 121) * 0.4;
      const r0 = state.radius * 0.55;
      const r1 = state.radius * (1 + 0.12 + 0.16 * rand(seed.seed, i, 123));
      const a = projectWorld(project, { x: feet.x + Math.cos(angle) * r0, y: feet.y + Math.sin(angle) * r0 * 0.86, z: 0 });
      const b = projectWorld(project, { x: feet.x + Math.cos(angle + 0.12) * r1, y: feet.y + Math.sin(angle + 0.12) * r1 * 0.86, z: 0 });
      linePx(ctx, a.x, a.y, b.x, b.y, VOID[2], state.alpha * 1.4);
    }
  }
  // the curse runes round the pool: short violet strokes that stay legible while the pool holds
  const runeAlpha = state.alpha * 1.5;
  if (runeAlpha > 0.02) {
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * TAU + facing + 0.2;
      const r = state.radius * 0.82;
      const base = projectWorld(project, { x: feet.x + Math.cos(angle) * r, y: feet.y + Math.sin(angle) * r * 0.86, z: 0 });
      const tangent = { x: -Math.sin(angle), y: Math.cos(angle) * 0.86 };
      const normal = { x: Math.cos(angle), y: Math.sin(angle) * 0.86 };
      const P = (k, m) => projectWorld(project, { x: feet.x + normal.x * (r + k) + tangent.x * m, y: feet.y + normal.y * (r + k) + tangent.y * m, z: 0 });
      const a = P(0, -2.4);
      const b = P(0, 2.4);
      const c = P(1.4, 0);
      linePx(ctx, a.x, a.y, c.x, c.y, VOID[4], runeAlpha);
      linePx(ctx, c.x, c.y, b.x, b.y, VOID[4], runeAlpha);
      const dot = P(0, 0);
      px(ctx, dot.x, dot.y, VOID[5], Math.min(1, runeAlpha * 1.4));
    }
  }
  // the stain left once the pool sinks: a dark seep ring that survives to the last frame
  if (state.stainAlpha > 0.005) {
    groundDisc(ctx, project, feet, 13, {
      step: 2,
      alphaAt: (u) => state.stainAlpha * (1 - u * 0.7),
      colorAt: () => VOID[1],
    });
    groundRing(ctx, project, feet, { radius: 7.5, color: VOID[3], alpha: state.stainAlpha * 1.6, segments: 32 });
    glowPx(ctx, centerP.x, centerP.y, 14, VOID[2], state.stainAlpha * 0.8);
    // a couple of ink beads still glinting in the stain
    for (let i = 0; i < 3; i += 1) {
      const angle = facing + rand(seed.seed, i, 131) * TAU;
      const p = projectWorld(project, { x: feet.x + Math.cos(angle) * (3 + i * 2), y: feet.y + Math.sin(angle) * (3 + i * 2) * 0.8, z: 0 });
      px(ctx, p.x, p.y, i === 0 ? VOID[4] : VOID[2], 0.35 + 0.25 * state.stainAlpha * 10);
    }
  }
}

function drawWisps(ctx, project, wisps, near) {
  for (const wisp of wisps) {
    if (wisp.near !== near) continue;
    const p = projectWorld(project, wisp.world);
    if (wisp.size === 2) {
      px(ctx, p.x, p.y, wisp.color, wisp.alpha);
      px(ctx, p.x + 1, p.y, wisp.color, wisp.alpha * 0.6);
    } else {
      px(ctx, p.x, p.y, wisp.color, wisp.alpha);
    }
    if (wisp.u > 0.55) glowPx(ctx, p.x, p.y, 3, VOID[4], 0.2 * wisp.alpha);
  }
}

function drawAura(ctx, project, aura, near) {
  for (const point of aura.points) {
    if (point.near !== near) continue;
    const p = projectWorld(project, point.world);
    px(ctx, p.x, p.y, point.color, point.alpha);
    if (point.alpha > 0.45) px(ctx, p.x, p.y + 1, VOID[3], point.alpha * 0.5);
  }
}

function drawSkull(ctx, project, t, options) {
  const { state, cells } = skullCellsAt(t, options, project);
  if (!state.visible) return { state, cells };
  for (const cell of cells) px(ctx, cell.x, cell.y, cell.color, 1);
  return { state, cells };
}

function drawSkullEffects(ctx, project, t, skull) {
  const { state } = skull;
  if (!state.visible || !skull.screen) return;
  const cx = Math.round(skull.screen.x) + state.offset.x;
  const cy = Math.round(skull.screen.y) + state.offset.y;
  // the stamp's shock ring and flash
  const ringAge = (t - STAMP - 0.08) / 0.3;
  if (ringAge > 0 && ringAge < 1) {
    ringPx(ctx, cx, cy + 2, 10 + 26 * ease.outCubic(ringAge), ringAge > 0.5 ? VOID[6] : WHITE, 1.2 - ringAge);
  }
  if (state.white) {
    glowPx(ctx, cx, cy, 30, WHITE, 0.7);
    sparkle(ctx, cx, cy, 6, WHITE, VOID[6], 0.9);
  }
  // the sockets burn: two violet tongues licking up out of the eyes
  if (state.burn > 0.02) {
    for (let i = 0; i < EYES.length; i += 1) {
      const eye = EYES[i];
      const ex = Math.round(cx + eye.x);
      const ey = Math.round(cy + eye.y);
      for (const j of [-0.6, 0.7]) {
        const h = (1.5 + 3 * (0.5 + 0.5 * Math.sin(t * 8 + j * 3.1 + i * 7))) * state.burn;
        const sway = Math.sin(t * 4 + j * 2 + i * 3) * 1.2;
        for (let d = 1; d <= h; d += 0.5) {
          const u = d / h;
          const color = u < 0.3 ? VOID[7] : u < 0.6 ? VOID[6] : u < 0.85 ? VOID[5] : VOID[4];
          px(ctx, ex + j + sway * u * u, ey - d, color, u < 0.75 ? 1 : (1 - u) * 4);
        }
      }
      px(ctx, ex, ey, WHITE, 1);
      px(ctx, ex - 1, ey, VOID[6], 1);
      glowPx(ctx, ex, ey, 8, VOID[5], 0.5 * state.burn);
    }
    glowPx(ctx, cx, cy, 24, VOID[5], 0.18 * state.burn);
  }
  // bone keeps its own colours under the glow: unlight the skull cells after the effects (upstream `unlight`)
  if (!state.white) {
    for (const cell of skull.cells) {
      if (cell.glyph === "e" || cell.glyph === "n") continue;
      px(ctx, cell.x, cell.y, cell.color, 1);
    }
  }
}

function drawBodyCurse(ctx, t, tint, aura) {
  if (tint.source !== "characterPixels") return;
  const { time } = curseTime(t);
  for (const point of tint.pixels) px(ctx, point.x, point.y, point.color, point.alpha);
  for (const point of tint.rim) px(ctx, point.x, point.y, point.color, point.alpha);
  // a violet bloom inside the cursed body while the flood holds
  const k = tint.ebb * (0.35 + 0.65 * Math.sin(time * 9) ** 2);
  if (k > 0.02 && tint.pixels.length) {
    let sumX = 0;
    let sumY = 0;
    for (const point of tint.pixels) {
      sumX += point.x;
      sumY += point.y;
    }
    glowPx(ctx, sumX / tint.pixels.length, sumY / tint.pixels.length, 24, VOID[4], 0.2 * k);
  }
  if (aura.bodyGlow.alpha > 0.02) {
    // (the aura's own glow is a world point; the caller passes it in)
  }
}

function drawChunk(ctx, project, chunk, t) {
  const p = projectWorld(project, chunk.world);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  if (chunk.size === 2) {
    px(ctx, X, Y, chunk.color, chunk.alpha);
    px(ctx, X + 1, Y, BONE[1], chunk.alpha * 0.9);
    px(ctx, X, Y + 1, chunk.color, chunk.alpha * 0.8);
  } else {
    px(ctx, X, Y, chunk.color, chunk.alpha);
  }
  if (chunk.age < 0.14) px(ctx, X, Y, WHITE, chunk.alpha);
  if (chunk.landed) {
    const feetP = projectWorld(project, { x: chunk.world.x, y: chunk.world.y, z: 0 });
    px(ctx, feetP.x, feetP.y, VOID[2], 0.5 * chunk.alpha);
  }
}

function drawGrit(ctx, project, t, options) {
  const { grit } = gritStatesAt(t, options);
  if (!grit.length) return;
  for (const piece of grit) {
    const p = projectWorld(project, {
      x: piece.center.x + piece.offset.x + piece.dx,
      y: piece.center.y + piece.offset.y,
      z: Math.max(0, piece.center.z + piece.dz),
    });
    px(ctx, p.x, p.y, piece.color, Math.max(0.05, piece.remaining));
  }
}

function drawResidue(ctx, project, t, options) {
  for (const spark of residueStatesAt(t, options).sparks) {
    const p = projectWorld(project, spark.world);
    px(ctx, p.x, p.y, spark.color, Math.max(0.02, spark.remaining * 0.8));
    if (spark.i % 3 === 0) glowPx(ctx, p.x, p.y, 3, VOID[4], 0.16 * spark.remaining);
  }
}

function drawSigil(ctx, project, t, options) {
  const { time } = curseTime(t);
  if (time < BREAK) return;
  const fade = 1 - smooth(SIGIL_FADE[0], SIGIL_FADE[1], time);
  if (fade <= 0.02) return;
  const { hit } = anchorsAt(t, options);
  const p = projectWorld(project, { x: hit.x, y: hit.y, z: hit.z + SKULL_LIFT - 3 });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  // a small cursed eye rune: diamond outline + burning pupil
  for (let i = -4; i <= 4; i += 1) {
    const w = 4 - Math.abs(i);
    px(ctx, X + w, Y + i, VOID[4], fade);
    px(ctx, X - w, Y + i, VOID[4], fade);
  }
  px(ctx, X, Y, VOID[7], fade);
  px(ctx, X + 1, Y, VOID[6], fade * 0.9);
  px(ctx, X, Y + 1, VOID[5], fade * 0.8);
  glowPx(ctx, X, Y, 6, VOID[5], 0.3 * fade);
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { time, atEnd } = curseTime(t);
  if (atEnd) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet, hit } = anchorsAt(t, options);
  const skull = skullStateAt(t, options);
  const wisps = wispStatesAt(t, options);
  const aura = auraAt(t, options);
  const tint = bodyTintAt(t, options);
  const chunks = chunkStatesAt(t, options);
  const groundPoint = { x: feet.x, y: feet.y };
  const context = { time, seed, feet, hit, skull, wisps, aura, tint, chunks };

  const items = [
    {
      id: "curse-pool",
      layer: "ground",
      groundPoint,
      feetWorld: { ...feet },
      draw(ctx, project) {
        drawPool(ctx, project, context.time, context.feet, { seed: context.seed, facing: options.facing });
      },
    },
    {
      // behind the body: the far half of the aura and the wisps that are gathering from behind
      id: "curse-back",
      layer: "world",
      groundPoint,
      actor: ACTOR,
      relativeOrder: -1,
      draw(ctx, project) {
        const { aura: frameAura, wisps: frameWisps } = context;
        if (frameAura.bodyGlow.alpha > 0.02) {
          const p = projectWorld(project, frameAura.bodyGlow.world);
          glowPx(ctx, p.x, p.y, 26, VOID[3], frameAura.bodyGlow.alpha);
        }
        drawAura(ctx, project, frameAura, false);
        drawWisps(ctx, project, frameWisps.wisps, false);
      },
    },
    {
      // in front of the body: the near aura, the curse flood, the burning skull and its debris
      id: "curse-front",
      layer: "world",
      groundPoint,
      actor: ACTOR,
      relativeOrder: 1,
      draw(ctx, project) {
        const { aura: frameAura, wisps: frameWisps, tint: frameTint, skull: frameSkull } = context;
        drawWisps(ctx, project, frameWisps.wisps, true);
        drawAura(ctx, project, frameAura, true);
        if (frameAura.frontGlow.alpha > 0.02) {
          const p = projectWorld(project, frameAura.frontGlow.world);
          glowPx(ctx, p.x, p.y, 18, VOID[3], frameAura.frontGlow.alpha);
        }
        drawBodyCurse(ctx, context.time, frameTint, frameAura);
        const drawnSkull = drawSkull(ctx, project, context.time, options);
        drawSkullEffects(ctx, project, context.time, drawnSkull);
        drawGrit(ctx, project, context.time, options);
        drawSigil(ctx, project, context.time, options);
        drawResidue(ctx, project, context.time, options);
      },
    },
  ];
  // ---- the broken skull: one world item per bone chunk (own z arc + own ground point, real depth sort)
  for (const chunk of chunks.chunks) {
    items.push({
      id: `curse-chunk-${chunk.i}`,
      layer: "world",
      groundPoint: chunk.groundPoint,
      chunkIndex: chunk.i,
      draw(ctx, project) {
        drawChunk(ctx, project, chunk, context.time);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx curse, MIT) for the horizontal reference canvas. */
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

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    stamp: STAMP,
    stampHold: STAMP_HOLD,
    crack: CRACK,
    break: BREAK,
    flood: FLOOD,
    ebb: EBB,
    chunkLife: CHUNK_LIFE,
    sigilFade: SIGIL_FADE,
    poolFade: POOL_FADE,
    skullLift: SKULL_LIFT,
    skullDrop: SKULL_DROP,
    poolRadius: POOL_RADIUS,
    glyph: { width: SW, height: SH },
  }),
  curseTime,
  timePhase,
  anchorsAt,
  skullStateAt,
  skullCellsAt,
  wispStatesAt,
  auraAt,
  bodySnapshotAt,
  bodyTintAt,
  chunkStatesAt,
  gritStatesAt,
  residueStatesAt,
  poolStateAt,
  /** The skull billboard in design space (needs `project`) + its painted cells. */
  skullAt(t, options = {}, project = null) {
    return skullCellsAt(t, options, project);
  },
  /** Skull cells currently painted in the crack colour (the crack walk), for the lifecycle assertion. */
  crackedCellsAt(t, options = {}, project = null) {
    const { cells } = skullCellsAt(t, options, project);
    return cells.filter((cell) => cell.cracked);
  },
  /** Bounding box of the skull cells (design pixels) — the head-over billboard anchor assertion. */
  skullBoundsAt(t, options = {}, project = null) {
    const { cells } = skullCellsAt(t, options, project);
    if (!cells.length) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const cell of cells) {
      minX = Math.min(minX, cell.x);
      minY = Math.min(minY, cell.y);
      maxX = Math.max(maxX, cell.x);
      maxY = Math.max(maxY, cell.y);
    }
    return { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
  },
});