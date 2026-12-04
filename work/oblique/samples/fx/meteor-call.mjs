// Sample — Pixelfx moves/meteor-call, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/moves/meteor-call.js` at 5294518c (plus its children
// arcane/magic-circle-cast.js and fire/meteor.js — vendored byte-identically under ../vendor/pixelfx, MIT; see
// PROVENANCE.md). Beats kept: a long chant draws a magic circle round the caster's feet (outer ring, ticks,
// inner ring, hexagram, runes lighting one by one), it flares and he points at 1.52 s, a burning rock falls for
// 0.62 s and at 2.05 s it hits: white-hot flash, fireball, thrown rocks and brands, a smoking crater that cools.
//
// Oblique rebuild:
//   * the magic circle is a ground-layer item pinned to a *fixed world point* — the caster's feet anchor captured
//     once at t = 0 (`resolveAnchor("caster", "feet", CAST_T)`), the moment the chant starts. It keeps spinning
//     on that point for the whole chant, so a host can scrub (or let the caster walk after the circle is drawn)
//     and the circle never follows;
//   * the circle and the meteor are two independent items, as required: `meteor-circle` is ground / fixed world
//     point, `meteor-stone` is world layer with its own live ground point at the falling rock's projected x/y;
//   * the strike point is the target's hit anchor captured at the fixed impact time (`resolveAnchor("target",
//     "hit", HIT)`); the target's feet anchor (same time) carries the crater, the shock ring and the dust. The
//     meteor starts from a point above/behind the caster that is rotated by the scene facing (it visibly
//     descends out of the sky) and its z decreases monotonically to the captured hit point at exactly 2.05 s;
//   * the impact is a white flash, an expanding fire ring and fireball at the hit anchor, a shock ring + crater on
//     the target's feet, and rock chunks on real world trajectories with gravity and floor bounces (see
//     `fragmentAt` / `bounceZ`); the smoke column and embers cool out over the compressed tail;
//   * duration: upstream is (HIT - 0.62) + 5 = 6.43 s; the aftermath is compressed to 3.6 s (see `description`)
//     while the 1.43–2.05 s fall and the 2.05 s hit are unchanged.

import { TAU, clamp, ease, fitPalette, lerp, mixHex, rand, randRange, sanitizeSeed, seg, shade, smooth } from "../lib/math.mjs";
import {
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  orientedSprite,
  projectWorld,
  px,
  sparkle,
  style,
  worldLine,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/moves/meteor-call.js";
import * as circleOriginal from "../vendor/pixelfx/src/fx/arcane/magic-circle-cast.js";
import * as meteorOriginal from "../vendor/pixelfx/src/fx/fire/meteor.js";

export const id = "meteor-call";
export const name = "召陨术";
export const referenceEffectId = "pixelfx:moves/meteor-call";
export const duration = 3.6;
export const loop = false;
export const defaultSeed = 6;
export const description =
  "施法者脚下魔法阵（ground 层、固定世界点，旋转环+符文依次点亮）→ 1.52s 指向/法阵闪白并升起光柱 → 1.43~2.05s 高 z 陨石加速坠落（拖火尾）→ 2.05s 命中：大爆炸 + 陨坑 + 碎片弹跳 + 冷却余烟；压缩尾段（上游 6.43s），命中时刻不压缩。";

export const keyframes = Object.freeze([
  { t: 0, label: "魔法阵开始绘制" },
  { t: 0.42, label: "外环/内环画出" },
  { t: 1.0, label: "符文依次点亮" },
  { t: 1.43, label: "陨石出现在高空" },
  { t: 1.52, label: "指向：法阵闪白、光柱升起" },
  { t: 2.05, label: "陨石命中（受击点 / 陨坑）" },
  { t: 2.8, label: "爆炸冷却、碎片落定" },
]);

// ---- timeline (seconds, upstream beats preserved) ------------------------------------------------
const CAST_T = 0; // the circle is anchored at the caster's feet when the chant begins
const BOLT = 1.52; // upstream BOLT: he points, the circle flares, a light column fires up
const FALL = 0.62; // upstream meteor flight time
const HIT = 2.05; // upstream HIT — the impact beat
const METEOR_START = HIT - FALL; // 1.43 — upstream starts the meteor at HIT - 0.62
const DURATION = 3.6; // upstream 6.43 s compressed (fall + hit beats unchanged)
const START_Z = 155; // world z the meteor appears at (right at/above the top edge of the design frame)
const GRAV = 400; // world units / s^2 for the bouncing rock chunks
const CIRCLE_END = 2.15; // the circle has fully broken up by here (upstream BREAK/GONE compressed)
const COLUMN_END = BOLT + 0.62;
const SMOKE_END = 3.42;
const TRAIL_STEP = 0.035; // fixed trail emission interval: every fire puff stays where it was shed
const TRAIL_LIFE = 0.5;

// the upstream palettes declared by the vendored children, resampled
const ARCANE_SRC = Array.isArray(circleOriginal.meta?.options?.palette) ? circleOriginal.meta.options.palette : ["#140a26", "#2b1252", "#481c88", "#6b2cc0", "#9a48ec", "#c684ff", "#ecc8ff", "#ffffff"];
const FIRE_SRC = Array.isArray(meteorOriginal.meta?.options?.palette)
  ? meteorOriginal.meta.options.palette
  : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const ROCK_SRC = Array.isArray(meteorOriginal.meta?.options?.rock) ? meteorOriginal.meta.options.rock : ["#120e16", "#2a2230", "#463a4a", "#6a5a66"];
const STONE_BASE = typeof meteorOriginal.meta?.options?.stone === "string" ? meteorOriginal.meta.options.stone : "#4a3f69";
const ARCANE = fitPalette(ARCANE_SRC, 8);
const FIRE = fitPalette(FIRE_SRC, 9);
const ROCK = fitPalette(ROCK_SRC, 4);
const STONE = Object.freeze({
  light: mixHex(shade(STONE_BASE, 1.35), "#ffffff", 0.08),
  body: STONE_BASE,
  shade: shade(STONE_BASE, 0.64),
  dust: mixHex(shade(STONE_BASE, 1.2), "#968c96", 0.3),
});
const SMOKE = Object.freeze(["#0e0c12", "#1d1a22", "#2e2a35", "#433e4b", "#5c5664", "#7b7484", "#a39cab"].map((c) => shade(c, 1)));
const SOOT = "#0d0a12";
const SOOT2 = "#17121d";
const WARM = "#ffb060";

const fallbackCircle = { x: -70, y: 34, z: 0 };
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 10 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });

// ---- fixed-time anchors --------------------------------------------------------------------------

/**
 * The two world commitments of the cast, both queried at fixed times:
 *   * `circle` — the caster's feet at CAST_T (t = 0, where the magic circle is drawn and stays forever);
 *   * `hit` / `targetFeet` — the target's hit point and feet at the fixed impact time HIT (2.05 s).
 * The meteor's start point is derived from `circle` + the scene facing (above/behind the caster), never from the
 * live frame time, so jumping to any t rebuilds the identical fall.
 */
export function castAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  return {
    circle: anchorOf(resolveAnchor, "caster", "feet", CAST_T, { ...fallbackCircle, z: 0 }),
    hit: anchorOf(resolveAnchor, "target", "hit", HIT, fallbackHit(facing)),
    targetFeet: anchorOf(resolveAnchor, "target", "feet", HIT, fallbackFeet(facing)),
  };
}

/** World point the meteor appears at: high above a point behind the caster (rotates with the scene facing). */
export function meteorStart(anchors, facing = { x: 1, y: 0 }) {
  return { x: anchors.circle.x - facing.x * 34, y: anchors.circle.y - facing.y * 34, z: START_Z };
}

/** Meteor fall position at t: null outside [METEOR_START, HIT]. z decreases monotonically to the hit point. */
export function fallAt(anchors, facing, t) {
  if (t < METEOR_START || t > HIT) return null;
  const p = seg(t, METEOR_START, HIT);
  const start = meteorStart(anchors, facing);
  // exact endpoints: at METEOR_START it sits on the start point, at HIT it is the captured hit anchor bit-for-bit
  if (p >= 1) {
    const world = { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z };
    return { p: 1, world, ground: { x: world.x, y: world.y } };
  }
  if (p <= 0) {
    return { p: 0, world: { ...start }, ground: { x: start.x, y: start.y } };
  }
  const accel = p * p; // it speeds up as it falls
  const world = {
    x: lerp(start.x, anchors.hit.x, p),
    y: lerp(start.y, anchors.hit.y, p),
    z: lerp(start.z, anchors.hit.z, accel),
  };
  return { p, world, ground: { x: world.x, y: world.y } };
}

/** Screen-space heading of the falling meteor (the projected motion direction). */
export function screenHeading(project, anchors, facing, t) {
  const a = fallAt(anchors, facing, t);
  if (!a) return null;
  const b = fallAt(anchors, facing, Math.min(HIT, t + 0.016));
  const p0 = projectWorld(project, a.world);
  const p1 = projectWorld(project, b.world);
  if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1e-6) return Math.atan2(0, 1);
  return Math.atan2(p1.y - p0.y, p1.x - p0.x);
}

/** Brightness of the magic circle (0..~1.1): settled while drawn, swelling as runes light, white at BOLT. */
export function circleLevel(t) {
  if (t < 0.3) return 0.5;
  if (t < 0.9) return 0.5 + 0.22 * smooth(0.3, 0.9, t);
  if (t < BOLT) return 0.72 + 0.26 * smooth(0.9, BOLT, t);
  if (t < BOLT + 0.07) return 1.15;
  if (t < BOLT + 0.3) return 0.95;
  return 0.95 * (1 - smooth(BOLT + 0.3, CIRCLE_END, t));
}

/** Movement stage id at time t. */
export function stageAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time < 0.3) return "chant";
  if (time < METEOR_START) return "circle";
  if (time < BOLT) return "summon";
  if (time < HIT) return "fall";
  if (time < HIT + 0.2) return "impact";
  return "aftermath";
}

// ---- closed-form debris physics ------------------------------------------------------------------

/**
 * Closed-form vertical bounce on the floor (z = 0), damped at every contact — used for the thrown rock chunks
 * so a jump to any time gives the exact same bounced height (same helper as homing-missile).
 */
export function bounceZ(z0, vz, age, g = GRAV, damp = 0.42, bounces = 3) {
  let z = Math.max(0, z0);
  let v = vz;
  let a = Math.max(0, age);
  for (let b = 0; b < bounces; b += 1) {
    if (a <= 0) break;
    const disc0 = v * v + 2 * g * Math.max(0, z);
    const tHit = (v + Math.sqrt(disc0)) / g;
    if (a < tHit) {
      z += v * a - 0.5 * g * a * a;
      break;
    }
    z = 0;
    v = -(v - g * tHit) * damp;
    a -= tHit;
    if (v < 0.5) break;
  }
  return Math.max(0, z);
}

const FRAGMENTS = 14;

/**
 * One thrown rock chunk at `age` seconds after the hit: world x/y fly out from the captured hit point and slow
 * down, z follows `bounceZ` (it really leaves the floor again after each contact). `rest` means it is sitting on
 * the floor. Pure function of the seed / index / age — drawn AND asserted by the tests.
 */
export function fragmentAt(anchors, seed = defaultSeed, index = 0, age = 0) {
  const S = sanitizeSeed(seed, defaultSeed);
  const i = clamp(Math.round(index), 0, FRAGMENTS - 1);
  const a = rand(S, i, 81) * TAU;
  const sp = randRange(S, i, 82, 16, 62);
  const vz = randRange(S, i, 83, 120, 190);
  const z0 = randRange(S, i, 84, 3, 7);
  const life = randRange(S, i, 85, 1.2, 1.9);
  const drag = 1 - Math.exp(-age * 1.6); // horizontal speed bleeds off
  const world = {
    x: anchors.hit.x + Math.cos(a) * sp * drag,
    y: anchors.hit.y + Math.sin(a) * sp * drag * 0.8,
    z: age >= 0 ? bounceZ(z0, vz, age) : 0,
  };
  return {
    i,
    a,
    life,
    age,
    world,
    ground: { x: world.x, y: world.y },
    size: rand(S, i, 86) > 0.7 ? 2 : 1,
    rest: age > 0.2 && world.z <= 0.35,
    fade: clamp((life - age) / 0.35),
  };
}

/** All live rock chunks at `age` seconds after the hit. */
export function fragmentsAt(anchors, seed = defaultSeed, age = 0) {
  const out = [];
  if (!(age >= 0)) return out;
  for (let i = 0; i < FRAGMENTS; i += 1) {
    const fragment = fragmentAt(anchors, seed, i, age);
    if (age > fragment.life) continue;
    out.push(fragment);
  }
  return out;
}

/** Telemetry/test state: committed anchors + circle / meteor / blast / crater state at t. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const anchors = castAnchors(resolveAnchor, facing);
  return {
    t: time,
    stage: stageAt(time),
    anchors,
    meteor: fallAt(anchors, facing, time),
    meteorStart: meteorStart(anchors, facing),
    circle: time < CIRCLE_END ? { groundPoint: anchors.circle, level: circleLevel(time) } : null,
    blast: time >= HIT ? { world: anchors.hit, groundPoint: anchors.targetFeet, age: time - HIT } : null,
    craterGroundPoint: time >= HIT ? anchors.targetFeet : null,
    fragments: time >= HIT ? fragmentsAt(anchors, seed, time - HIT) : [],
  };
}

// ---- drawing: the magic circle (ground layer, fixed world point, rotates with the facing) --------

const RUNE_ROWS = [
  ["101", "010", "101"],
  ["110", "010", "011"],
  ["011", "101", "110"],
  ["101", "101", "111"],
  ["010", "111", "010"],
  ["100", "111", "001"],
  ["111", "001", "111"],
  ["001", "011", "101"],
];
const RUNE_T0 = 0.78;
const RUNE_T1 = 1.24;

/** A 3x3 rune lying flat on the ground at (worldX, worldY), its face turned by `glyphAngle`. */
function groundGlyph(ctx, project, wx, wy, glyphAngle, glyph, color, alpha) {
  const cosG = Math.cos(glyphAngle);
  const sinG = Math.sin(glyphAngle);
  for (let j = 0; j < 3; j += 1) {
    for (let i = 0; i < 3; i += 1) {
      if (glyph[j][i] !== "1") continue;
      const lx = (i - 1) * 1.2;
      const ly = (j - 1) * 1.2;
      const q = projectWorld(project, { x: wx + lx * cosG - ly * sinG, y: wy + lx * sinG + ly * cosG, z: 0 });
      px(ctx, q.x, q.y, color, alpha);
    }
  }
}

/** One thin line on the floor plane, drawn by a "pen" that has travelled a share `reveal` (0..1) of it. */
function groundLine(ctx, project, a, b, reveal, color, alpha, step = 1.5) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.ceil(len / step));
  const upto = Math.max(1, Math.round(n * clamp(reveal)));
  let prev = projectWorld(project, { x: a.x, y: a.y, z: 0 });
  for (let i = 1; i <= upto; i += 1) {
    const q = projectWorld(project, { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n, z: 0 });
    linePx(ctx, prev.x, prev.y, q.x, q.y, color, alpha);
    prev = q;
  }
  return prev;
}

function drawCircle(ctx, project, t, center, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const lvl = circleLevel(t);
  if (t >= CIRCLE_END) return;
  const facingAngle = Math.atan2(facing.y, facing.x);
  const R = 30; // outer radius (world units)
  const R2 = 26;
  const RI = 17;
  const RR = 22;
  const spin = facingAngle + t * 0.75;
  const pen = clamp((t - 0.04) / 0.38); // outer rings draw themselves from the front round both sides
  const innerPen = clamp((t - 0.3) / 0.3);
  const starT = (t - 0.6) / 0.45;
  const flash = t >= BOLT && t < BOLT + 0.08;
  const fade = t < BOLT ? 1 : 1 - smooth(BOLT + 0.6, CIRCLE_END, t);
  if (fade <= 0.02) return;
  const lineA = clamp(lvl / 0.3) * fade;
  const col = (hot) => (hot ? "#ffffff" : lvl > 0.9 ? ARCANE[6] : lvl > 0.7 ? ARCANE[5] : lvl > 0.45 ? ARCANE[4] : ARCANE[3]);
  // ground glow under the circle
  const floor = projectWorld(project, { x: center.x, y: center.y, z: 0 });
  glowPx(ctx, floor.x, floor.y, R * 1.25, ARCANE[3], 0.2 * clamp(lvl) * fade);
  // outer rings, drawn from the front
  for (const radius of [R, R2]) {
    const n = 46;
    let prev = null;
    for (let i = 0; i <= n; i += 1) {
      const a = spin + (i / n) * TAU;
      const front = Math.sin(a) >= 0;
      const when = 0.04 + (Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2))) / Math.PI) * 0.38;
      if (t < when) {
        prev = null;
        continue;
      }
      const q = projectWorld(project, { x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius, z: 0 });
      if (prev) linePx(ctx, prev.x, prev.y, q.x, q.y, col(flash), lineA * (front ? 1 : 0.6));
      prev = q;
    }
  }
  // ticks across the band between the two outer rings
  if (pen >= 1) {
    for (let j = 0; j < 28; j += 1) {
      const g = facingAngle + ((j + 0.5) * TAU) / 28;
      const a0 = projectWorld(project, { x: center.x + Math.cos(g) * R2, y: center.y + Math.sin(g) * R2, z: 0 });
      const a1 = projectWorld(project, { x: center.x + Math.cos(g) * R, y: center.y + Math.sin(g) * R, z: 0 });
      linePx(ctx, a0.x, a0.y, a1.x, a1.y, col(flash), lineA * (j % 2 ? 0.4 : 0.7));
    }
  }
  // inner ring
  if (innerPen > 0) {
    let prev = null;
    for (let i = 0; i <= 40; i += 1) {
      const a = -spin * 1.4 + (i / 40) * TAU;
      const q = projectWorld(project, { x: center.x + Math.cos(a) * RI, y: center.y + Math.sin(a) * RI, z: 0 });
      if (i / 40 <= innerPen) {
        if (prev) linePx(ctx, prev.x, prev.y, q.x, q.y, col(flash), lineA * 0.8);
        prev = q;
      }
    }
  }
  // the hexagram: two triangles drawn edge by edge
  if (starT > 0) {
    for (const a0 of [-Math.PI / 2, Math.PI / 2]) {
      const tri = [0, 1, 2].map((k) => {
        const a = a0 + (k * TAU) / 3 + facingAngle * 0.25;
        return { x: center.x + Math.cos(a) * RI, y: center.y + Math.sin(a) * RI };
      });
      for (let k = 0; k < 3; k += 1) {
        const edge = k / 3;
        groundLine(ctx, project, tri[k], tri[(k + 1) % 3], clamp((starT - edge) * 3), col(flash), lineA * 0.85);
      }
    }
  }
  // runes on the rune ring: dim before their beat, then lit one by one
  for (let rune = 0; rune < 8; rune += 1) {
    const a = facingAngle + (rune / 8) * TAU;
    const wx = center.x + Math.cos(a) * RR;
    const wy = center.y + Math.sin(a) * RR;
    const litAt = RUNE_T0 + (rune / 8) * (RUNE_T1 - RUNE_T0);
    const lit = t - litAt;
    if (t < 0.5) continue;
    if (lit < 0) {
      groundGlyph(ctx, project, wx, wy, facingAngle, RUNE_ROWS[rune], ARCANE[2], lineA * 0.45);
      continue;
    }
    const hot = flash || lit < 0.08;
    groundGlyph(ctx, project, wx, wy, facingAngle, RUNE_ROWS[rune], hot ? "#ffffff" : lvl > 0.8 ? ARCANE[6] : ARCANE[5], lineA);
    if (hot) {
      const q = projectWorld(project, { x: wx, y: wy, z: 0 });
      sparkle(ctx, q.x, q.y, 2, "#ffffff", ARCANE[5], 0.6);
    }
  }
  // the pen heads: two white points running round while the outer ring is drawn
  if (pen > 0 && pen < 1) {
    for (const dir of [-1, 1]) {
      const g = facingAngle + Math.PI / 2 + dir * pen * Math.PI;
      const q = projectWorld(project, { x: center.x + Math.cos(g) * R, y: center.y + Math.sin(g) * R, z: 0 });
      sparkle(ctx, q.x, q.y, 2, "#ffffff", ARCANE[6], 0.7);
      glowPx(ctx, q.x, q.y, 6, ARCANE[5], 0.4);
    }
  }
  // glitter shed by the pens, and glints popping along the burning circle
  for (let i = 0; i < 6; i += 1) {
    const life = randRange(S, i, 31, 0.25, 0.55);
    const t0 = 0.1 + rand(S, i, 32) * 1.4;
    const a = t - t0;
    if (a < 0 || a > life) continue;
    const g = rand(S, i, 33) * TAU + a * 2;
    const r = R * (0.4 + rand(S, i, 34) * 0.6);
    const q = projectWorld(project, { x: center.x + Math.cos(g) * r, y: center.y + Math.sin(g) * r, z: 0.5 + a * 6 });
    px(ctx, q.x, q.y, (a / life) < 0.5 ? ARCANE[6] : ARCANE[4], (1 - a / life) * fade);
  }
  // the heart of the circle
  px(ctx, floor.x, floor.y, lvl > 0.6 ? "#ffffff" : ARCANE[6], fade);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1]]) px(ctx, floor.x + dx, floor.y + dy, ARCANE[5], fade);
  glowPx(ctx, floor.x, floor.y - 1, 10 + 10 * clamp(lvl), ARCANE[5], 0.22 * clamp(lvl) * fade);
}

/** The column of light that fires up out of the circle at BOLT (1.52 s) and breaks apart. */
function drawCircleColumn(ctx, project, t, center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - BOLT;
  if (age < -0.2 || age > COLUMN_END - BOLT) return;
  const breakage = clamp((t - (BOLT + 0.42)) / 0.5);
  const fade = 1 - smooth(COLUMN_END - 0.25, COLUMN_END, t);
  if (fade <= 0.02) return;
  const base = projectWorld(project, { x: center.x, y: center.y, z: 0 });
  if (age < 0) {
    // a thread climbs first
    const a = smooth(BOLT - 0.2, BOLT - 0.04, t);
    const top = { x: center.x, y: center.y, z: 170 * ease.outCubic(a) };
    worldLine(ctx, project, { x: center.x, y: center.y, z: 0 }, top, ARCANE[6], 0.7 * a);
    const q = projectWorld(project, top);
    glowPx(ctx, q.x, q.y, 8, ARCANE[6], 0.5 * a);
    return;
  }
  const grow = ease.outCubic(clamp(age / 0.09));
  const width = 7 * (1 + 0.4 * Math.exp(-age * 9)) * (1 - breakage * 0.8);
  const topZ = 170 * grow;
  // the beam: a dithered column of light (world line pairs at +/- width, plus a hot core)
  for (let side = -1; side <= 1; side += 1) {
    const off = side * width;
    const a0 = { x: center.x + off, y: center.y, z: 2 };
    const a1 = { x: center.x + off, y: center.y, z: topZ };
    worldLine(ctx, project, a0, a1, side === 0 ? (age < 0.07 ? "#ffffff" : ARCANE[6]) : ARCANE[4], fade * (side === 0 ? 0.9 : 0.4), 1.2);
  }
  // banded pulses climbing it
  for (let i = 0; i < 5; i += 1) {
    const k = (age - (0.06 + i * 0.14)) / 0.7;
    if (k < 0 || k > 1) continue;
    const z = 2 + ease.outQuad(k) * (topZ - 6);
    const q = projectWorld(project, { x: center.x, y: center.y, z });
    const rx = width * 1.5 * (1 + k * 0.4);
    ellipseRing(ctx, q.x, q.y, rx, rx * 0.34, k < 0.3 ? "#ffffff" : ARCANE[6], (1 - k) * 0.7 * fade);
  }
  // glints thrown off the breaking column
  for (let i = 0; i < 10; i += 1) {
    const t0 = BOLT + 0.4 + rand(S, i, 41) * 0.2;
    const life = randRange(defaultSeed, i, 42, 0.25, 0.6);
    const a = t - t0;
    if (a < 0 || a > life) continue;
    const q = projectWorld(project, { x: center.x + (rand(S, i, 43) - 0.5) * width * 2, y: center.y + (rand(S, i, 44) - 0.5) * 4, z: rand(S, i, 45) * 140 + a * 30 });
    px(ctx, q.x, q.y, ARCANE[6], (1 - a / life) * fade);
  }
  glowPx(ctx, base.x, base.y, 26, ARCANE[6], 0.4 * fade);
}

// ---- drawing: the falling meteor -----------------------------------------------------------------

const METEOR_ROWS = ["...oo.....", "..olho....", ".olllhho..", "ollhhhho..", "olhhhhho..", "ohhsssho..", ".osssso...", "..oooo...."];
const METEOR_PIXELS = (() => {
  const out = [];
  METEOR_ROWS.forEach((row, j) => {
    for (let i = 0; i < row.length; i += 1) {
      const ch = row[i];
      if (ch === ".") continue;
      const color = ch === "o" ? ROCK[0] : ch === "l" ? ROCK[3] : ch === "h" ? FIRE[5] : ch === "s" ? STONE.shade : ROCK[2];
      out.push([i - 4.5, j - 3.5, color, 1]);
    }
  });
  return out;
})();

/** The meteor sprite: the upstream lumpy rock, white-hot on its leading face, with a torn flame tail. */
function meteorSprite(t, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = Math.floor(t * 30);
  const pixels = METEOR_PIXELS.slice();
  // tongues of flame streaming back off the rock (local -x is behind)
  const tail = 8 + Math.round(rand(S, f, 1) * 6);
  for (let i = 2; i <= tail; i += 1) {
    const taper = 1 - i / tail;
    const w = Math.round(taper * 2.6);
    for (let j = -w; j <= w; j += 1) {
      if (Math.abs(j) === w && rand(S, f, i * 7 + j + 40) > 0.55) continue;
      const hot = 1 - i / tail;
      pixels.push([-4 - i, j + (rand(S, f, i * 3 + j) - 0.5) * 2, hot > 0.55 ? FIRE[6] : hot > 0.28 ? FIRE[4] : FIRE[2], 0.9]);
    }
  }
  for (let i = 0; i < 3; i += 1) {
    if (rand(S, f, i, 9) > 0.5) continue;
    pixels.push([-tail - 5 - Math.round(rand(S, f, i, 10) * 5), Math.round((rand(S, f, i, 11) - 0.5) * 6), FIRE[3], 0.7]);
  }
  return pixels;
}

function drawMeteor(ctx, project, t, anchors, facing, seed) {
  const fall = fallAt(anchors, facing, t);
  if (!fall) return;
  const p = projectWorld(project, fall.world);
  const angle = screenHeading(project, anchors, facing, t) ?? 0;
  // heat bloom around the rock, strongest as it nears the ground
  glowPx(ctx, p.x, p.y, 22 + 16 * fall.p, FIRE[4], 0.3 + 0.2 * fall.p);
  glowPx(ctx, p.x, p.y, 10, FIRE[6], 0.4);
  orientedSprite(ctx, p.x, p.y, angle, meteorSprite(t, seed), 1);
  sparkle(ctx, p.x, p.y, 3, "#ffffff", FIRE[5], 0.8);
}

function drawMeteorTrail(ctx, project, t, anchors, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const end = Math.min(t, HIT);
  for (let te = METEOR_START, i = 0; te < end; te += TRAIL_STEP, i += 1) {
    const age = t - te;
    if (age <= 0 || age > TRAIL_LIFE) continue;
    const f = fallAt(anchors, facing, te);
    if (!f) continue;
    const p = projectWorld(project, f.world);
    const fade = 1 - age / TRAIL_LIFE;
    // fire first, cooling into smoke as it ages; each puff is frozen at the world point it was shed at
    if (age < 0.12) {
      disc(ctx, p.x, p.y, 1.6 + 2 * (1 - age / 0.12), FIRE[5], fade * 0.7);
      px(ctx, p.x, p.y, FIRE[7], fade);
    } else {
      disc(ctx, p.x, p.y, 1.4 + 2.2 * Math.min(1, age / 0.3), SMOKE[2], fade * 0.4);
      if (rand(S, i, 21) > 0.5) px(ctx, p.x + 1, p.y - 1, SMOKE[3], fade * 0.35);
    }
    if (rand(S, i, 22) > 0.75) px(ctx, p.x + randRange(S, i, 23, -2, 2), p.y + randRange(S, i, 24, -2, 2), age < 0.2 ? FIRE[4] : SMOKE[1], fade * 0.5);
  }
}

function drawMeteorShadow(ctx, project, t, anchors, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fall = fallAt(anchors, facing, t);
  if (!fall) return;
  const shrink = clamp(1 - fall.world.z / 260, 0.3, 1);
  groundDisc(ctx, project, fall.ground, 2.5 + 7 * shrink, {
    step: 1,
    alphaAt: (u) => (0.28 + 0.16 * shrink) * (1 - u * 0.6),
    colorAt: () => "#0b0a10",
  });
  groundDisc(ctx, project, fall.ground, 8 + 7 * shrink, {
    step: 2,
    alphaAt: (u) => 0.14 * shrink * (1 - u) * (0.5 + 0.5 * fall.p),
    colorAt: () => FIRE[3],
  });
  for (let i = 0; i < 3; i += 1) {
    if (rand(S, Math.floor(t * 30), i, 31) > 0.55) continue;
    const a = rand(S, i, 32) * TAU;
    const d = 3 + rand(S, i, 33) * 5;
    const q = projectWorld(project, { x: fall.ground.x + Math.cos(a) * d, y: fall.ground.y + Math.sin(a) * d, z: 0 });
    px(ctx, q.x, q.y, "#241f2d", 0.4);
  }
}

// ---- drawing: the impact (blast / crater / shock / smoke) ----------------------------------------

function drawBlast(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0 || age > 1.5) return;
  const c = anchors.hit;
  const p = projectWorld(project, c);
  const punch = 1 - smooth(0, 0.14, age);
  // white-hot hero flash
  if (punch > 0.02) {
    disc(ctx, p.x, p.y, 3 + 14 * punch, FIRE[8], 0.9 * punch);
    disc(ctx, p.x, p.y, 2 + 8 * punch, "#ffffff", 1);
    glowPx(ctx, p.x, p.y, 22 + 20 * punch, FIRE[5], 0.5 * punch);
    glowPx(ctx, p.x, p.y, 40 + 16 * punch, WARM, 0.22 * punch);
  }
  // the fire ring expanding in the air around the hit point
  const q = clamp(age / 0.32);
  if (q < 1) {
    const rr = 6 + 40 * ease.outCubic(q);
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.72, q < 0.25 ? "#ffffff" : FIRE[6], 1 - q);
    ellipseRing(ctx, p.x, p.y, rr * 0.78, rr * 0.56, FIRE[3], (1 - q) * 0.8);
    if (q < 0.2) glowPx(ctx, p.x, p.y, rr + 10, FIRE[4], 0.3 * (1 - q / 0.2));
  }
  // fire puffs thrown out in 3D: ground x/y spread, z up with gravity, cooling as they rise
  for (let i = 0; i < 22; i += 1) {
    const life = randRange(S, i, 61, 0.32, 0.85);
    if (age > life) continue;
    const a = rand(S, i, 62) * TAU;
    const speed = randRange(S, i, 63, 40, 160);
    const up = randRange(S, i, 64, 20, 90);
    const u = age / life;
    const world = {
      x: c.x + Math.cos(a) * speed * age,
      y: c.y + Math.sin(a) * speed * age * 0.78,
      z: Math.max(0, c.z + up * age - 170 * age * age),
    };
    const q2 = projectWorld(project, world);
    const color = u < 0.22 ? FIRE[8] : u < 0.45 ? FIRE[6] : u < 0.7 ? FIRE[4] : FIRE[2];
    px(ctx, q2.x, q2.y, color, 1 - u * 0.7);
    if (u < 0.4) glowPx(ctx, q2.x, q2.y, 4 + 4 * (1 - u), FIRE[4], 0.18 * (1 - u));
  }
  // fast sparks, screen-space gravity
  for (let i = 0; i < 20; i += 1) {
    const life = randRange(S, i, 71, 0.3, 0.75);
    if (age > life) continue;
    const a = rand(S, i, 72) * TAU;
    const sp = randRange(S, i, 73, 60, 180);
    const up = randRange(S, i, 74, 10, 80);
    const u = age / life;
    style(ctx, u < 0.4 ? FIRE[8] : u < 0.7 ? FIRE[6] : FIRE[3], 1 - u * u);
    ctx.fillRect(Math.round(p.x + Math.cos(a) * sp * age), Math.round(p.y + Math.sin(a) * sp * age * 0.7 - up * age + 160 * age * age), 1, 1);
  }
  // rock chunks: world trajectories with real floor bounces
  for (const fragment of fragmentsAt(anchors, S, age)) {
    const q2 = projectWorld(project, fragment.world);
    const fade = fragment.fade;
    if (q2.y < -4 || q2.y > 184 || q2.x < -4 || q2.x > 324) continue;
    px(ctx, q2.x, q2.y, STONE.body, fade);
    if (fragment.size === 2) {
      px(ctx, q2.x + 1, q2.y, STONE.shade, fade);
      px(ctx, q2.x, q2.y + 1, STONE.shade, fade * 0.8);
      px(ctx, q2.x - 1, q2.y - 1, STONE.light, fade * 0.9);
    } else {
      px(ctx, q2.x + 1, q2.y, STONE.light, fade * 0.8);
    }
    if (fragment.rest) px(ctx, q2.x, q2.y - 1, STONE.dust, fade * 0.5);
  }
  // embers drifting off the fireball
  for (let i = 0; i < 10; i += 1) {
    const life = randRange(S, i, 91, 0.7, 1.4);
    if (age > life) continue;
    const a = rand(S, i, 92) * TAU;
    const sp = randRange(S, i, 93, 10, 40);
    const u = age / life;
    const q2 = projectWorld(project, { x: c.x + Math.cos(a) * sp * age, y: c.y + Math.sin(a) * sp * age * 0.7, z: Math.max(0, c.z + randRange(S, i, 94, 8, 34) * age - 150 * age * age) });
    px(ctx, q2.x, q2.y, u < 0.45 ? FIRE[5] : FIRE[2], 1 - u);
  }
}

function drawCrater(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0) return;
  const feet = anchors.targetFeet;
  const end = 1 - smooth(DURATION - HIT - 0.2, DURATION - HIT + 0.2, age);
  if (end <= 0.02) return;
  const grow = clamp(age / 0.1);
  const rx = 26 * ease.outCubic(grow);
  if (!(rx > 0.5)) return;
  // the dent: hot rock pooled in it cooling to soot, with a lip of broken floor
  groundDisc(ctx, project, feet, rx, {
    step: 2,
    alphaAt(u) {
      return clamp((0.92 - u * 0.7) * end);
    },
    colorAt(u, wx, wy) {
      const n = rand(S, Math.round(wx), Math.round(wy), 111);
      const T = Math.pow(clamp(1 - age / 2.1), 1.3) * (1.25 - u) - n * 0.35;
      if (T > 0.06) {
        const idx = Math.min(8, Math.floor((1 - Math.min(1, T)) * 8));
        return FIRE[idx];
      }
      return u < 0.55 ? SOOT : SOOT2;
    },
  });
  // the lip: broken floor heaped round the rim, lit by the glow inside
  for (let i = 0; i < 14; i += 1) {
    const a = rand(S, i, 121) * TAU;
    const r = rx * (0.92 + rand(S, i, 122) * 0.16);
    const h = 1 + Math.round(rand(S, i, 123) * 2);
    const q = projectWorld(project, { x: feet.x + Math.cos(a) * r, y: feet.y + Math.sin(a) * r, z: 0 });
    for (let j = 0; j < h; j += 1) px(ctx, q.x, q.y - j, j === h - 1 ? mixHex(STONE.light, FIRE[4], 0.5 * clamp(1 - age / 2)) : STONE.shade, end);
    px(ctx, q.x, q.y, SOOT, end);
  }
  // heat cracks radiating out of the crater
  const heat = 1 - smooth(0.1, 1.6, age);
  if (heat > 0.03) {
    for (let i = 0; i < 9; i += 1) {
      const a = rand(S, i, 131) * TAU;
      let x = feet.x + Math.cos(a) * rx * 0.75;
      let y = feet.y + Math.sin(a) * rx * 0.75;
      let prev = projectWorld(project, { x, y, z: 0 });
      const len = 4 + Math.round(rand(S, i, 132) * 7);
      for (let j = 0; j < len; j += 1) {
        x += Math.cos(a + (rand(S, i * 13 + j, 133) - 0.5) * 0.9) * 2;
        y += Math.sin(a + (rand(S, i * 13 + j, 134) - 0.5) * 0.9) * 2;
        const q = projectWorld(project, { x, y, z: 0 });
        linePx(ctx, prev.x, prev.y, q.x, q.y, j < len * 0.4 ? mixHex(FIRE[6], "#ffffff", 0.3) : FIRE[3], (1 - j / len) * heat * end);
        prev = q;
      }
    }
  }
}

function drawShock(ctx, project, t, anchors, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0 || age > 0.5) return;
  const u = clamp(age / 0.5);
  const r = 5 + 60 * ease.outCubic(u);
  groundRing(ctx, project, anchors.targetFeet, { radius: r, color: FIRE[4], alpha: (1 - u) * 0.9, thickness: 2 });
  groundRing(ctx, project, anchors.targetFeet, { radius: r * 0.82, color: FIRE[6], alpha: (1 - u) * 0.45 });
  for (let i = 0; i < 8; i += 1) {
    if (rand(S, i, Math.floor(age * 30) + 141) > 0.5) continue;
    const a = rand(S, i, 142) * TAU;
    const q = projectWorld(project, { x: anchors.targetFeet.x + Math.cos(a) * r, y: anchors.targetFeet.y + Math.sin(a) * r, z: 0 });
    px(ctx, q.x, q.y, u < 0.4 ? FIRE[7] : FIRE[3], (1 - u) * 0.8);
  }
}

function drawSmoke(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - HIT;
  if (age < 0.06) return;
  const end = SMOKE_END - HIT;
  const fade = 1 - smooth(end - 0.5, end, age);
  if (fade <= 0.02) return;
  const c = anchors.hit;
  for (let i = 0; i < 12; i += 1) {
    const t0 = rand(S, i, 151) * 0.24;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(S, i, 152, 1.0, 1.9);
    if (a > life) continue;
    const u = a / life;
    const world = {
      x: c.x + (rand(S, i, 153) - 0.5) * 16 + Math.sin(a * 1.5 + i) * 3,
      y: c.y + (rand(S, i, 154) - 0.5) * 10,
      z: 6 + a * randRange(S, i, 155, 14, 30),
    };
    const q = projectWorld(project, world);
    const color = u < 0.3 ? SMOKE[3] : u < 0.65 ? SMOKE[2] : SMOKE[1];
    disc(ctx, q.x, q.y, 1.4 + 3 * u, color, (1 - u) * 0.5 * fade);
    if (rand(S, i, Math.floor(a * 24) + 156) > 0.6) px(ctx, q.x - 1, q.y - 1, SMOKE[4], (1 - u) * 0.32 * fade);
  }
  // last embers on the crater floor keep the tail alive until the very end
  for (let i = 0; i < 6; i += 1) {
    const t0 = 0.35 + rand(S, i, 161) * 0.8;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(S, i, 162, 0.6, 1.4);
    if (a > life) continue;
    const u = a / life;
    const q = projectWorld(project, { x: anchors.targetFeet.x + (rand(S, i, 163) - 0.5) * 18, y: anchors.targetFeet.y + (rand(S, i, 164) - 0.5) * 12, z: 1 + a * (8 + i * 2) });
    px(ctx, q.x, q.y, u < 0.5 ? FIRE[4] : FIRE[2], (1 - u) * 0.7 * fade);
  }
}

/** The caster's pointing beat: a bright glint on the live hand plus a thread of light up to the falling rock. */
function drawCasterPoint(ctx, project, t, hand, anchors, facing, seed) {
  const age = t - BOLT;
  if (age < -0.08 || age > 0.42) return;
  const p = projectWorld(project, hand);
  const k = 1 - clamp(Math.abs(age) / 0.35);
  glowPx(ctx, p.x, p.y, 10 + 10 * k, ARCANE[5], 0.35 * k);
  sparkle(ctx, p.x, p.y, 2 + Math.round(3 * k), "#ffffff", ARCANE[6], 0.7 * k);
  const fall = fallAt(anchors, facing, Math.max(METEOR_START, Math.min(HIT, t)));
  if (fall) {
    const q = projectWorld(project, fall.world);
    linePx(ctx, p.x, p.y, p.x + (q.x - p.x) * 0.35, p.y + (q.y - p.y) * 0.35, ARCANE[6], 0.35 * k);
  }
}

/** A glint around the live hand while the chant is up (also keeps pre-hit frames direction-sensitive). */
function drawChantGlow(ctx, project, t, hand, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  if (t < 0.1 || t > BOLT + 0.1) return;
  const k = clamp(seg(t, 0.1, 0.8)) * (1 - smooth(BOLT, BOLT + 0.1, t));
  if (k <= 0.02) return;
  const p = projectWorld(project, hand);
  const f = Math.floor(t * 30);
  glowPx(ctx, p.x, p.y, 10 + 8 * k, ARCANE[4], 0.18 + 0.2 * k);
  for (let i = 0; i < 3; i += 1) {
    if (rand(S, f, i + 50) > 0.4) continue;
    const a = rand(S, f, i + 60) * TAU;
    const d = 3 + rand(S, f, i + 70) * 5;
    px(ctx, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d * 0.8, i % 2 ? ARCANE[6] : ARCANE[5], 0.7 * k);
  }
  sparkle(ctx, p.x, p.y, 1 + Math.round(2 * k), "#ffffff", ARCANE[5], 0.4 + 0.4 * k);
}

// ---- sample contract ---------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times are clamped to the first frame; the end of the timeline is an empty frame by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = options.facing ?? { x: 1, y: 0 };
  const resolveAnchor = options.resolveAnchor;

  // Committed anchors: the circle world point captured at CAST_T, the impact points captured at HIT.
  const anchors = castAnchors(resolveAnchor, facing);
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  if (time < CIRCLE_END) {
    items.push({
      id: "meteor-circle",
      layer: "ground",
      groundPoint: { x: anchors.circle.x, y: anchors.circle.y },
      capture: "caster.feet@" + CAST_T,
      draw(ctx, project) {
        drawCircle(ctx, project, time, anchors.circle, facing, seed);
      },
    });
  }
  if (time >= METEOR_START && time < HIT) {
    const fall = fallAt(anchors, facing, time);
    items.push({
      id: "meteor-shadow",
      layer: "ground",
      groundPoint: fall.ground,
      draw(ctx, project) {
        drawMeteorShadow(ctx, project, time, anchors, facing, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + 0.5) {
    items.push({
      id: "meteor-shock",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
      capture: "target.feet@" + HIT,
      draw(ctx, project) {
        drawShock(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT) {
    items.push({
      id: "meteor-crater",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
      capture: "target.feet@" + HIT,
      draw(ctx, project) {
        drawCrater(ctx, project, time, anchors, seed);
      },
    });
  }

  // ---- world layer ------------------------------------------------------------------------------
  if (time < BOLT + 0.1) {
    const hand = anchorOf(resolveAnchor, "caster", "hand", time, { x: anchors.circle.x + 6, y: anchors.circle.y, z: 16 });
    items.push({
      id: "meteor-chant-glow",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawChantGlow(ctx, project, time, hand, seed);
      },
    });
  }
  if (time >= BOLT - 0.2 && time < COLUMN_END) {
    items.push({
      id: "meteor-circle-column",
      layer: "world",
      groundPoint: { x: anchors.circle.x, y: anchors.circle.y },
      draw(ctx, project) {
        drawCircleColumn(ctx, project, time, anchors.circle, seed);
      },
    });
  }
  if (time >= BOLT - 0.08 && time < BOLT + 0.42) {
    const hand = anchorOf(resolveAnchor, "caster", "hand", BOLT, { x: anchors.circle.x + 6, y: anchors.circle.y, z: 16 });
    items.push({
      id: "meteor-caster-point",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawCasterPoint(ctx, project, time, hand, anchors, facing, seed);
      },
    });
  }
  if (time >= METEOR_START && time < HIT) {
    const fall = fallAt(anchors, facing, time);
    items.push({
      id: "meteor-stone",
      layer: "world",
      groundPoint: { x: fall.ground.x, y: fall.ground.y },
      stoneWorld: { x: fall.world.x, y: fall.world.y, z: fall.world.z },
      capture: "impact target.hit@" + HIT,
      draw(ctx, project) {
        drawMeteorTrail(ctx, project, time, anchors, facing, seed);
        drawMeteor(ctx, project, time, anchors, facing, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + 1.4) {
    items.push({
      id: "meteor-blast",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: 1, // the blast wraps around the target sprite
      hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
      capture: "target.hit@" + HIT,
      draw(ctx, project) {
        drawBlast(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT + 0.08 && time < SMOKE_END) {
    items.push({
      id: "meteor-smoke",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: -1, // the smoke column rises behind the target sprite
      draw(ctx, project) {
        drawSmoke(ctx, project, time, anchors, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx meteor-call chain, MIT) for the horizontal reference canvas. */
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

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    castT: CAST_T,
    boltT: BOLT,
    meteorStart: METEOR_START,
    fall: FALL,
    hitT: HIT,
    duration: DURATION,
    upstreamDuration: original.meta.duration,
    startZ: START_Z,
    circleEnd: CIRCLE_END,
    columnEnd: COLUMN_END,
    smokeEnd: SMOKE_END,
    trailStep: TRAIL_STEP,
    gravity: GRAV,
  }),
  stageAt,
  castAnchors,
  meteorStart,
  fallAt,
  screenHeading,
  circleLevel,
  fragmentAt,
  fragmentsAt,
  bounceZ,
  stateAt,
  palettes: Object.freeze({ arcane: ARCANE, fire: FIRE, rock: ROCK, stone: STONE, smoke: SMOKE }),
});