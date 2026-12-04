// Sample — Pixelfx moves/lightning-call, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/moves/lightning-call.js` at 5294518c (plus its child
// lightning/lightning-strike.js — vendored byte-identically under ../vendor/pixelfx, MIT; see PROVENANCE.md).
// Beats kept: an arm goes up while a sigil lights under the target, the sky flickers, at 0.76 s a thick bolt
// slams down out of the tallest part of the frame, and the target jolts through two aftershocks at 1.04 s and
// 1.26 s; the spent channel cools, the floor cracks and the scorch + smoke die out. Duration unchanged (3 s).
//
// Oblique rebuild:
//   * the sigil is a ground item pinned to the target's feet anchor captured *once* at the fixed strike time
//     (`resolveAnchor("target", "feet", BOLT)`); it is revealed before the hit, burns brightest at 0.76 s and is
//     gone afterwards, so the warning is strictly pre-impact and jump-to-time stable;
//   * the bolt is authored in world space: a jagged trunk from z ≈ 120 above the captured hit point down to the
//     hit anchor, with two forks. The anchor is `resolveAnchor("target", "hit", 0.76)`, its bottom point is copied
//     verbatim, and the top projects *off the top of the design frame* (the host clips it) — exactly the
//     "comes down out of frame" read of the side-view original;
//   * the 1.04 s / 1.26 s aftershocks are separate short bolts on their own items with their own life windows,
//     each re-igniting the scorch and the Lichtenberg cracks for a frame;
//   * the charge at the hand follows the *live* hand anchor (so it rotates with all eight facings), and after the
//     strike residual static keeps crackling around that same live hand until 1.7 s — this is also what keeps the
//     eight-direction frames visibly distinct after the hit;
//   * the floor work (scorch, cracks, embers) is world ground geometry under the target's feet anchor, while the
//     smoke column and the spark shower are world items anchored at the hit point.

import { PALETTES, TAU, clamp, ease, fitPalette, mixHex, rand, randRange, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import { disc, ellipseRing, glowPx, groundDisc, linePx, projectWorld, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/moves/lightning-call.js";
import * as strikeOriginal from "../vendor/pixelfx/src/fx/lightning/lightning-strike.js";

export const id = "lightning-call";
export const name = "召雷术";
export const referenceEffectId = "pixelfx:moves/lightning-call";
export const duration = 3;
export const loop = false;
export const defaultSeed = 5;
export const description =
  "举臂蓄力 + 目标脚下符文预警（固定脚点）→ 0.76s 从 z≈120 高处劈下分叉闪电（可出画，命中点=受击挂点）→ 命中炸点/焦痕/地裂 → 1.04s、1.26s 两次余震 → 通道冷却、余烟余电收尾；3.0s 原时长。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "施法举臂 / 符文开始显形" },
  { t: 0.48, label: "先导雷自上探下" },
  { t: 0.76, label: "落雷命中（受击点 / 脚点焦痕）" },
  { t: 1.04, label: "第一次余震" },
  { t: 1.26, label: "第二次余震" },
  { t: 1.7, label: "通道冷却 / 余电散去" },
  { t: 2.5, label: "焦痕余烟收尾" },
]);

// ---- timeline (seconds, upstream beats preserved) ------------------------------------------------
const CHARGE_START = 0.06;
const SIGIL_START = 0.12; // the warning rune circle starts drawing itself under the target
const LEAD_START = 0.48; // upstream LEAD0: the stepped leader feels down out of the sky
const BOLT = 0.76; // upstream BOLT — the target hit beat
const AFTER1 = 1.04; // upstream aftershock
const AFTER2 = 1.26; // upstream aftershock
const CHANNEL_END = 1.7;
const SMOKE_END = 2.72;
const DURATION = 3; // upstream duration unchanged
const BOLT_TOP_Z = 120; // world z of the main channel's top (off the top of the design frame)
const AFTER_TOP_Z = [BOLT_TOP_Z, 104, 92];
const FLICK = [1, 0.72, 0.3, 0.95, 0.5, 0.8, 0.22]; // upstream stroke flicker
const STROKE_LIFE = 0.24;
const WHITE = "#ffffff";

// the upstream palette (VOLT / PLASMA) declared by lightning-strike's meta.options, resampled
const VOLT_SRC = Array.isArray(strikeOriginal.meta?.options?.palette) ? strikeOriginal.meta.options.palette : ["#120a33", "#2a1b78", "#4630c0", "#5a62f0", "#58a6ff", "#9ed8ff", "#e4f6ff", "#ffffff"];
const PLASMA_SRC = Array.isArray(strikeOriginal.meta?.options?.sparks) ? strikeOriginal.meta.options.sparks : ["#ffffff", "#c8f8ff", "#7ff3ff", "#1ab8e6"];
const VOLT = fitPalette(VOLT_SRC, 8);
const PLASMA = fitPalette(PLASMA_SRC, 4);
const FIRE = fitPalette(PALETTES.fire, 8); // the scorch heat ramp (upstream lightning/_lib `heat`)
const SOOT = "#110c16";
const SOOT2 = "#1c1522";
const DUST = "#6e6382";
const ASH = "#5b5566";
const STONE = ["#655b7a", "#4a4263", "#342d45"];

const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 10 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });
const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 16 });

// ---- fixed-time anchors --------------------------------------------------------------------------

/**
 * Everything the strike commits to, queried once at the fixed upstream strike time (0.76 s): the target's hit
 * point the bolt lands on and the target's feet the sigil / scorch / cracks sit on. The bolt's top and the fork
 * geometry are derived from those two points, never from the live frame time.
 */
export function castAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  return {
    hit: anchorOf(resolveAnchor, "target", "hit", BOLT, fallbackHit(facing)),
    targetFeet: anchorOf(resolveAnchor, "target", "feet", BOLT, fallbackFeet(facing)),
  };
}

/** Live hand anchor: the charge / residual static follow it, so they rotate with the scene facing. */
export function liveHand(resolveAnchor, t, facing = { x: 1, y: 0 }) {
  return anchorOf(resolveAnchor, "caster", "hand", t, fallbackHand(facing));
}

/** World point at the top of a stroke's channel (main stroke by default). */
export function columnTop(anchors, stroke = 0) {
  const z = AFTER_TOP_Z[clamp(Math.round(stroke), 0, AFTER_TOP_Z.length - 1)] ?? BOLT_TOP_Z;
  const drift = stroke === 0 ? 0 : stroke * 6;
  return { x: anchors.hit.x + drift, y: anchors.hit.y, z: z };
}

/** Flicker brightness of a stroke `age` seconds after it lands (upstream FLICK table, 30 Hz). */
export function strikeLevel(age) {
  if (!Number.isFinite(age) || age < 0) return 0;
  return FLICK[Math.floor(age * 30 + 1e-4)] ?? 0;
}

/** The stroke beat table: which stroke is live when. */
export function strokeAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const strokes = [
    { index: 0, t: BOLT, topZ: AFTER_TOP_Z[0] },
    { index: 1, t: AFTER1, topZ: AFTER_TOP_Z[1] },
    { index: 2, t: AFTER2, topZ: AFTER_TOP_Z[2] },
  ];
  for (let i = strokes.length - 1; i >= 0; i -= 1) {
    const stroke = strokes[i];
    const age = time - stroke.t;
    if (age >= 0 && age < STROKE_LIFE) return { ...stroke, age, level: strikeLevel(age) };
  }
  return null;
}

/**
 * Build the jagged world-space trunk of a stroke with recursive midpoint displacement: the first and last points
 * are exactly the passed endpoints (the last one is the captured hit anchor), intermediate points wander in the
 * ground plane (x/y) and slightly in z. Deterministic from (seed, salt), independent of the current frame time.
 */
export function boltTrunk(anchors, stroke = 0, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const salt = 100 + stroke * 37;
  const top = columnTop(anchors, stroke);
  const bottom = anchors.hit;
  let pts = [top, bottom];
  let off = Math.hypot(top.x - bottom.x, top.y - bottom.y, top.z - bottom.z) * 0.16;
  const depth = 6;
  for (let d = 0; d < depth; d += 1) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const k = i * 31 + d * 7;
      const ox = (rand(S, k, salt) - 0.5) * 2 * off * 0.62;
      const oy = (rand(S, k, salt + 1) - 0.5) * 2 * off * 0.38;
      const oz = (rand(S, k, salt + 2) - 0.5) * 2 * off * 0.5;
      next.push({ x: (a.x + b.x) / 2 + ox, y: (a.y + b.y) / 2 + oy, z: (a.z + b.z) / 2 + oz }, b);
    }
    pts = next;
    off *= 0.55;
  }
  pts[0] = { x: top.x, y: top.y, z: top.z };
  pts[pts.length - 1] = { x: bottom.x, y: bottom.y, z: bottom.z };
  return pts;
}

/**
 * Forks off the trunk: each fork starts on a trunk point and wanders away (mostly sideways in the ground plane)
 * while dropping; thinned and shorter for the weaker aftershocks. Fork end points are not anchors — they are
 * decorative, but deterministic.
 */
export function boltForks(anchors, stroke = 0, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const trunk = boltTrunk(anchors, stroke, S);
  const salt = 500 + stroke * 53;
  const out = [];
  const count = stroke === 0 ? 3 : stroke === 1 ? 2 : 1;
  for (let f = 0; f < count; f += 1) {
    const index = Math.floor(trunk.length * (0.28 + 0.2 * f));
    const start = trunk[Math.min(trunk.length - 2, index)];
    const dir = rand(S, f, salt) < 0.5 ? -1 : 1;
    const len = (stroke === 0 ? 26 : stroke === 1 ? 18 : 12) * (0.7 + rand(S, f, salt + 1) * 0.6);
    let pts = [start];
    let cur = { ...start };
    for (let s = 0; s < 4; s += 1) {
      cur = {
        x: cur.x + dir * len * (0.16 + rand(S, f * 9 + s, salt + 2) * 0.2),
        y: cur.y + (rand(S, f * 9 + s, salt + 3) - 0.5) * len * 0.3,
        z: cur.z - len * (0.14 + rand(S, f * 9 + s, salt + 4) * 0.16),
      };
      pts.push(cur);
    }
    out.push(pts);
  }
  return out;
}

/** Movement stage id at time t. */
export function stageAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time < SIGIL_START) return "raise";
  if (time < LEAD_START) return "sigil";
  if (time < BOLT) return "leader";
  if (time < BOLT + STROKE_LIFE) return "strike";
  if (time < BOLT + 0.5) return "aftershock";
  if (time < CHANNEL_END) return "cooling";
  return "aftermath";
}

/** Telemetry/test state: committed anchors + what the sigil / bolt / cracks / scorch are doing at t. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const anchors = castAnchors(resolveAnchor, facing);
  const stroke = strokeAt(time);
  return {
    t: time,
    stage: stageAt(time),
    anchors,
    hand: liveHand(resolveAnchor, time, facing),
    sigil: time >= SIGIL_START && time < BOLT + 0.06 ? { groundPoint: anchors.targetFeet, level: clamp(seg(time, SIGIL_START, BOLT)) } : null,
    bolt: stroke ? { stroke: stroke.index, age: stroke.age, level: stroke.level, trunk: boltTrunk(anchors, stroke.index, seed), top: columnTop(anchors, stroke.index) } : null,
    top: columnTop(anchors, 0),
    scorchGroundPoint: time >= BOLT ? anchors.targetFeet : null,
    cracksGroundPoint: time >= BOLT ? anchors.targetFeet : null,
  };
}

// ---- drawing: charge (live hand) + warning sigil (fixed feet) ------------------------------------

function drawCharge(ctx, project, t, hand, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, hand);
  const k = clamp(seg(t, CHARGE_START, BOLT));
  const f = Math.floor(t * 30);
  // a violet corona with electric arcs crawling around the raised hand
  glowPx(ctx, p.x, p.y, 12 + 10 * k, VOLT[3], 0.16 + 0.24 * k);
  for (let i = 0; i < 4; i += 1) {
    if (rand(S, f, i + 10) > 0.45 + 0.5 * k) continue;
    const a = rand(S, f, i + 20) * TAU;
    const d = 3 + rand(S, f, i + 30) * 6;
    const x0 = p.x + Math.cos(a) * d;
    const y0 = p.y + Math.sin(a) * d * 0.8;
    linePx(ctx, x0, y0, x0 + Math.cos(a + 0.9) * (3 + rand(S, f, i + 40) * 5), y0 + Math.sin(a + 0.9) * (3 + rand(S, f, i + 40) * 5), i % 2 ? VOLT[5] : PLASMA[2], 0.7);
  }
  // motes spiralling in
  for (let i = 0; i < 6; i += 1) {
    const ph = ((t * 1.6 + i / 6) % 1 + 1) % 1;
    const a = rand(S, i, 50) * TAU + ph * 2.4;
    const d = 4 + 14 * (1 - ease.inQuad(ph));
    px(ctx, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d * 0.8, ph < 0.5 ? VOLT[5] : VOLT[4], 0.8 * (1 - ph * 0.5) * (0.4 + 0.6 * k));
  }
  disc(ctx, p.x, p.y, 1.4 + 1.6 * k, VOLT[6], 0.9);
  sparkle(ctx, p.x, p.y, 2 + Math.round(2 * k), WHITE, VOLT[5], 0.6 + 0.4 * k);
  // the arm's upward effort pulls a thin thread of static toward the sky
  for (let i = 0; i < 3; i += 1) {
    const ph = ((t * 2 + i / 3) % 1 + 1) % 1;
    linePx(ctx, p.x + (rand(S, i, 61) - 0.5) * 6, p.y - 2 - ph * 16, p.x + (rand(S, i, 62) - 0.5) * 8, p.y - 8 - ph * 16, VOLT[4], 0.4 * (1 - ph));
  }
}

/**
 * A small 3x3 rune glyph lying on the ground plane. It is placed on the sigil ring at `ringAngle` (world
 * radians) and its own face is turned by `glyphAngle` (the caster's ground facing), so the whole rune ring
 * rotates with the scene facing.
 */
function drawRune(ctx, project, center, ringAngle, glyphAngle, radius, glyph, color, alpha) {
  const cosG = Math.cos(glyphAngle);
  const sinG = Math.sin(glyphAngle);
  const ringX = center.x + Math.cos(ringAngle) * radius;
  const ringY = center.y + Math.sin(ringAngle) * radius;
  for (let j = 0; j < 3; j += 1) {
    for (let i = 0; i < 3; i += 1) {
      if (glyph[j][i] !== "1") continue;
      // the glyph's local 3x3 block lies flat in the ground plane, turned by the aiming facing
      const lx = (i - 1) * 1.15;
      const ly = (j - 1) * 1.15;
      const q = projectWorld(project, { x: ringX + lx * cosG - ly * sinG, y: ringY + lx * sinG + ly * cosG, z: 0 });
      px(ctx, q.x, q.y, color, alpha);
    }
  }
}

const RUNES = [
  ["101", "010", "101"],
  ["110", "010", "011"],
  ["011", "101", "110"],
  ["101", "101", "111"],
  ["010", "111", "010"],
  ["100", "111", "001"],
  ["111", "001", "111"],
  ["001", "011", "101"],
];

function drawSigil(ctx, project, t, feet, facing, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const reveal = clamp((t - SIGIL_START) / 0.24);
  if (reveal <= 0) return;
  const k = clamp(seg(t, SIGIL_START, BOLT));
  const facingAngle = Math.atan2(facing.y, facing.x);
  // one or two frames after the strike the whole sigil flares white, then the item is removed
  const burnt = t >= BOLT;
  const flash = burnt;
  const fade = 1;
  const spin = facingAngle + t * 0.9;
  // outer dashed ring
  const RX = 19;
  for (let i = 0; i < 20; i += 1) {
    const a = (i / 20) * TAU + spin;
    if (i / 20 > reveal) break;
    for (const da of [0, 0.018]) {
      const q = projectWorld(project, { x: feet.x + Math.cos(a + da) * RX, y: feet.y + Math.sin(a + da) * RX, z: 0 });
      const hot = flash;
      px(ctx, q.x, q.y, hot ? WHITE : k > 0.7 ? VOLT[6] : VOLT[5], fade * (0.55 + 0.45 * k));
    }
    if (i % 4 === 0) {
      const q = projectWorld(project, { x: feet.x + Math.cos(a) * RX, y: feet.y + Math.sin(a) * RX, z: 0 });
      glowPx(ctx, q.x, q.y, 4, VOLT[4], 0.18 * k * fade);
    }
  }
  // crosshair ticks
  if (reveal >= 1) {
    for (let j = 0; j < 4; j += 1) {
      const a = -spin * 0.5 + (j * TAU) / 4 + Math.PI / 4;
      const p0 = projectWorld(project, { x: feet.x + Math.cos(a) * (RX - 4), y: feet.y + Math.sin(a) * (RX - 4), z: 0 });
      const p1 = projectWorld(project, { x: feet.x + Math.cos(a) * (RX + 4), y: feet.y + Math.sin(a) * (RX + 4), z: 0 });
      linePx(ctx, p0.x, p0.y, p1.x, p1.y, flash ? WHITE : k > 0.7 ? VOLT[6] : VOLT[4], fade * 0.9);
    }
  }
  // rune ring (rotated with the facing: the sigil is drawn relative to the caster's aim)
  const RR = 13;
  for (let rune = 0; rune < 8; rune += 1) {
    const a = facingAngle + (rune / 8) * TAU;
    const when = SIGIL_START + 0.05 + (rune / 8) * 0.34;
    if (t < when) continue;
    const lit = t - when;
    const hot = flash || lit < 0.08;
    drawRune(ctx, project, feet, a, facingAngle, RR, RUNES[rune], hot ? WHITE : k > 0.7 ? VOLT[6] : VOLT[5], fade * (0.6 + 0.4 * k));
    if (hot) {
      const q = projectWorld(project, { x: feet.x + Math.cos(a) * RR, y: feet.y + Math.sin(a) * RR, z: 0 });
      sparkle(ctx, q.x, q.y, 2, WHITE, VOLT[5], 0.6);
    }
  }
  // inner ring + heart
  if (t > SIGIL_START + 0.3) {
    for (let a = 0; a < TAU; a += 0.12) {
      const q = projectWorld(project, { x: feet.x + Math.cos(a) * 8.4, y: feet.y + Math.sin(a) * 8.4, z: 0 });
      px(ctx, q.x, q.y, flash ? WHITE : VOLT[4], fade * clamp((t - SIGIL_START - 0.3) / 0.12) * 0.9);
    }
  }
  const heart = projectWorld(project, { x: feet.x, y: feet.y, z: 0 });
  px(ctx, heart.x, heart.y, k > 0.5 ? WHITE : VOLT[6], fade);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1]]) px(ctx, heart.x + dx, heart.y + dy, VOLT[5], fade);
  glowPx(ctx, heart.x, heart.y - 1, 8 + 8 * k, VOLT[5], (0.2 + 0.4 * k) * fade);
  // a dark, pre-strike "grounding" shadow under the sigil makes the warning read on the floor
  if (!burnt) {
    groundDisc(ctx, project, feet, 14, {
      step: 2,
      alphaAt: (u) => 0.08 * k * (1 - u),
      colorAt: () => "#06040e",
    });
  }
}

// ---- drawing: stepped leader + the bolt ---------------------------------------------------------

function projectPath(project, pts) {
  return pts.map((p) => projectWorld(project, p));
}

function inkPath(ctx, spts, color, alpha, step = 1) {
  for (let i = 0; i < spts.length - 1; i += step) {
    linePx(ctx, spts[i].x, spts[i].y, spts[i + 1].x, spts[i + 1].y, color, alpha);
  }
}

function drawLeader(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  if (t < LEAD_START || t >= BOLT) return;
  const u = clamp((t - LEAD_START) / (BOLT - LEAD_START));
  const f = Math.floor(t * 30);
  const top = columnTop(anchors, 0);
  const reach = clamp(0.25 + 0.7 * u);
  const bottomZ = top.z - (top.z - anchors.hit.z - 10) * reach;
  const pts = [];
  const steps = 9;
  for (let i = 0; i <= steps; i += 1) {
    const q = i / steps;
    const jitter = (rand(S, f, i + 70) - 0.5) * 8 * (1 - q * 0.4);
    pts.push({
      x: top.x + (anchors.hit.x - top.x) * q + jitter,
      y: top.y + (anchors.hit.y - top.y) * q + jitter * 0.4,
      z: top.z + (bottomZ - top.z) * q,
    });
  }
  const spts = projectPath(project, pts);
  const fresh = 1 - ((u * 6) % 1);
  inkPath(ctx, spts, VOLT[3], 0.3 + 0.3 * fresh);
  inkPath(ctx, spts, VOLT[4], 0.4 + 0.4 * fresh, 2);
  const tip = spts[spts.length - 1];
  px(ctx, tip.x, tip.y, WHITE, 0.7);
  glowPx(ctx, tip.x, tip.y, 6 + 5 * fresh, VOLT[5], 0.3 + 0.3 * fresh);
  // a streamer climbs out of the sigil to meet it
  const feetP = projectWorld(project, anchors.targetFeet);
  const h = (anchors.hit.z - 6) * ease.outQuad(clamp((t - 0.62) / (BOLT - 0.62)));
  if (t > 0.62) {
    const rise = [];
    for (let i = 0; i <= 4; i += 1) {
      const q = i / 4;
      rise.push({ x: anchors.targetFeet.x + (rand(S, f, i + 80) - 0.5) * 2, y: anchors.targetFeet.y + (rand(S, f, i + 90) - 0.5) * 2, z: q * h });
    }
    inkPath(ctx, projectPath(project, rise), VOLT[5], 0.7);
    px(ctx, feetP.x, feetP.y - 2, WHITE, 0.8);
  }
}

function drawStroke(ctx, project, t, anchors, stroke, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - stroke.t;
  const level = strikeLevel(age);
  if (level <= 0.03) return;
  const index = stroke.index;
  const trunk = boltTrunk(anchors, index, S);
  const forks = boltForks(anchors, index, S);
  const sTrunk = projectPath(project, trunk);
  const hero = index === 0 && age < 1 / 30;
  const lv = Math.min(1, level * (index === 0 ? 1 : 0.8));
  // deep halo behind the channel
  inkPath(ctx, sTrunk, VOLT[2], 0.55 * lv);
  inkPath(ctx, sTrunk, VOLT[3], 0.5 * lv, 1);
  for (let i = 0; i < sTrunk.length - 1; i += 2) {
    const a = sTrunk[i];
    linePx(ctx, a.x, a.y, sTrunk[i + 1].x, sTrunk[i + 1].y, VOLT[4], 0.9 * lv);
  }
  // white core on the trunk (a thicker white core on the hero frame)
  inkPath(ctx, sTrunk, hero ? "#ffffff" : VOLT[7], Math.min(1, 0.55 + 0.55 * lv));
  if (hero) {
    for (let i = 0; i < sTrunk.length - 1; i += 1) {
      linePx(ctx, sTrunk[i].x + 1, sTrunk[i].y, sTrunk[i + 1].x + 1, sTrunk[i + 1].y, WHITE, 0.8);
    }
  }
  // forks
  for (const fork of forks) {
    const sFork = projectPath(project, fork);
    inkPath(ctx, sFork, VOLT[3], 0.4 * lv);
    inkPath(ctx, sFork, index === 0 ? VOLT[5] : VOLT[4], 0.75 * lv);
    if (lv > 0.5) px(ctx, sFork[sFork.length - 1].x, sFork[sFork.length - 1].y, WHITE, lv);
  }
  // light riding the channel
  for (let i = 0; i < sTrunk.length; i += 3) {
    const q = sTrunk[i];
    glowPx(ctx, q.x, q.y, index === 0 ? 9 : 6, VOLT[4], 0.18 * lv);
  }
  // the strike point: a white-hot bead + light
  const p = projectWorld(project, anchors.hit);
  disc(ctx, p.x, p.y, 2 + 3 * lv, VOLT[6], 0.9 * lv);
  disc(ctx, p.x, p.y, 1 + 1.5 * lv, WHITE, Math.min(1, lv * 1.2));
  glowPx(ctx, p.x, p.y, 18 + 10 * lv, VOLT[5], 0.4 * lv);
  if (hero) {
    glowPx(ctx, p.x, p.y, 34, VOLT[4], 0.3);
    sparkle(ctx, p.x, p.y, 7, WHITE, VOLT[6], 0.7);
  }
}

function drawCoolingChannel(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - BOLT;
  if (age < STROKE_LIFE || age > CHANNEL_END - BOLT) return;
  const channelAge = age - STROKE_LIFE;
  const fade = 1 - smooth(0.55, CHANNEL_END - BOLT - STROKE_LIFE, channelAge);
  if (fade <= 0.02) return;
  const trunk = boltTrunk(anchors, 0, S);
  const sTrunk = projectPath(project, trunk);
  // the spent channel breaks up from the top down: each piece winks out at its own moment
  const gone = trunk.map((_, i) => STROKE_LIFE + 0.24 + 0.62 * (0.55 * rand(S, i, 5) + 0.45 * (1 - i / trunk.length)));
  for (let i = 0; i < sTrunk.length - 1; i += 2) {
    if (t - BOLT >= gone[i]) continue;
    const q = age / (CHANNEL_END - BOLT);
    style(ctx, q < 0.3 ? VOLT[3] : VOLT[2], fade * (q < 0.3 ? 0.8 : 0.5));
    ctx.fillRect(Math.round(sTrunk[i].x), Math.round(sTrunk[i].y), 1, 1);
    ctx.fillRect(Math.round(sTrunk[i + 1].x), Math.round(sTrunk[i + 1].y), 1, 1);
  }
  // the last cooling glow at the strike point
  const p = projectWorld(project, anchors.hit);
  glowPx(ctx, p.x, p.y, 10 + 8 * (1 - fade), VOLT[3], 0.14 * fade);
}

// ---- drawing: floor (scorch + Lichtenberg cracks + embers) ---------------------------------------

/** Deterministic crack tree in the ground plane around the target's feet (world x/y, z = 0). */
export function cracksAround(feet, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  const grow = (x, y, a, len, w, depth) => {
    const pts = [[x, y]];
    for (let s = 0; s < len; s += 1.5) {
      a += rand(S, Math.round(x * 7 + y * 13), Math.round(s) + depth * 31) * 1.2 - 0.6;
      x += Math.cos(a) * 1.5;
      y += Math.sin(a) * 1.5 * 0.62;
      pts.push([x, y]);
      if (depth < 2 && s > 3 && rand(S, Math.round(x * 11), Math.round(y * 17) + depth) < 0.08) {
        grow(x, y, a + (rand(S, Math.round(x), Math.round(y)) < 0.5 ? -1 : 1) * (0.5 + rand(S, 1, 2) * 0.7), (len - s) * 0.45, w * 0.6, depth + 1);
      }
    }
    out.push({ pts, w });
  };
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * TAU + rand(S, i, 3) * 0.7;
    grow(feet.x, feet.y, a, 24 + rand(S, i, 4) * 14, 1, 0);
  }
  return out;
}

function drawScorch(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - BOLT;
  if (age < 0) return;
  const feet = anchors.targetFeet;
  const fade = 1 - smooth(2.3, 2.96, age);
  if (fade <= 0.02) return;
  const heat = Math.max(
    Math.max(0, 1 - clamp(age / 1.5)) * 0.9,
    Math.max(0, 1 - clamp((t - AFTER1) / 0.5)) * 0.7,
    Math.max(0, 1 - clamp((t - AFTER2) / 0.5)) * 0.55,
  );
  // the scorch: a soot disc with a heat rim that cools through the fire ramp
  groundDisc(ctx, project, feet, 13, {
    step: 2,
    alphaAt(u) {
      return clamp((0.5 + 0.4 * (1 - u)) * fade);
    },
    colorAt(u, wx, wy) {
      const n = rand(S, Math.round(wx), Math.round(wy), 41);
      const T = heat * (1.25 - u) - n * 0.35;
      if (T > 0.06) return FIRE[Math.min(FIRE.length - 1, Math.floor((1 - Math.min(1, T)) * (FIRE.length - 1)))];
      return u < 0.6 ? SOOT : SOOT2;
    },
  });
  // cracks: bright tips while hot, cooling to a dark engraved soot, gone by the end
  const front = 24 + 14 * ease.outCubic(clamp(age / 0.3));
  const tree = cracksAround(feet, S);
  for (const branch of tree) {
    let d = 0;
    const pts = branch.pts;
    for (let i = 1; i < pts.length; i += 1) {
      d += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (d > front) break;
      const a = projectWorld(project, { x: pts[i - 1][0], y: pts[i - 1][1], z: 0 });
      const b = projectWorld(project, { x: pts[i][0], y: pts[i][1], z: 0 });
      const fresh = d > front - 5;
      style(ctx, fresh || heat > 0.45 ? VOLT[5] : FIRE[Math.min(2, FIRE.length - 1)], fade * (fresh ? 0.95 : 0.55));
      linePx(ctx, a.x, a.y + 1, b.x, b.y + 1, SOOT, fade);
      linePx(ctx, a.x, a.y, b.x, b.y, fresh || heat > 0.45 ? (d < 9 ? WHITE : VOLT[6]) : VOLT[3], fade * (fresh ? 0.95 : 0.6));
      if (fresh && (Math.round(d) & 3) === 0) glowPx(ctx, b.x, b.y, 6, VOLT[5], 0.35 * fade);
    }
  }
  // embers + tiny rising sparks off the hot floor, seeded and time-closed
  for (let i = 0; i < 8; i += 1) {
    const life = randRange(S, i, 51, 0.5, 1.4);
    const t0 = rand(S, i, 52) * 0.4;
    const a = age - t0;
    if (a < 0 || a > life) continue;
    const ang = rand(S, i, 53) * TAU;
    const r = 2 + rand(S, i, 54) * 9;
    const wx = feet.x + Math.cos(ang) * r;
    const wy = feet.y + Math.sin(ang) * r;
    const wz = 1 + a * (10 + i * 2);
    const q = projectWorld(project, { x: wx, y: wy, z: wz });
    const u = a / life;
    px(ctx, q.x, q.y, u < 0.5 ? FIRE[5] : FIRE[2], (1 - u) * fade);
    if (u < 0.4) glowPx(ctx, q.x, q.y, 3, FIRE[3], 0.14 * (1 - u) * fade);
  }
}

// ---- drawing: impact burst + smoke column --------------------------------------------------------

function drawImpact(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - BOLT;
  if (age < 0 || age > 0.6) return;
  const p = projectWorld(project, anchors.hit);
  const punch = 1 - smooth(0, 0.14, age);
  if (punch > 0.02) {
    disc(ctx, p.x, p.y, 3 + 13 * punch, VOLT[6], 0.6 * punch);
    disc(ctx, p.x, p.y, 2 + 6 * punch, WHITE, 0.9 * punch);
    glowPx(ctx, p.x, p.y, 20 + 16 * punch, VOLT[5], 0.5 * punch);
    glowPx(ctx, p.x, p.y, 34 + 12 * punch, VOLT[3], 0.22 * punch);
  }
  // an electric ring races out along the floor at the target's feet
  const q = clamp(age / 0.36);
  if (q < 1) {
    const feetP = projectWorld(project, anchors.targetFeet);
    const rr = 5 + 34 * ease.outCubic(q);
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.72, q < 0.3 ? WHITE : VOLT[5], 1 - q);
    ellipseRing(ctx, feetP.x, feetP.y, rr, rr * 0.55, VOLT[3], (1 - q) * 0.6);
    if (q < 0.2) glowPx(ctx, p.x, p.y, rr + 8, VOLT[4], 0.3 * (1 - q / 0.2));
  }
  // plasma sparks thrown up and out
  for (let i = 0; i < 18; i += 1) {
    const life = randRange(S, i, 61, 0.3, 0.7);
    if (age > life) continue;
    const a = rand(S, i, 62) * TAU;
    const sp = randRange(S, i, 63, 50, 190);
    const up = randRange(S, i, 64, 20, 90);
    const u = age / life;
    style(ctx, u < 0.45 ? WHITE : u < 0.7 ? PLASMA[2] : VOLT[4], 1 - u * u);
    ctx.fillRect(Math.round(p.x + Math.cos(a) * sp * age), Math.round(p.y + Math.sin(a) * sp * age * 0.72 - up * age + 170 * age * age), 1, 1);
  }
  // stone grit kicked up and bouncing off the floor
  for (let i = 0; i < 10; i += 1) {
    const life = randRange(S, i, 71, 0.5, 1.1);
    if (age > life) continue;
    const a = rand(S, i, 72) * TAU;
    const sp = randRange(S, i, 73, 20, 70);
    const vz = randRange(S, i, 74, 60, 150);
    const g = 260;
    const land = (2 * vz) / g;
    const aa = age % Math.max(0.12, land);
    const wz = Math.max(0, vz * aa - 0.5 * g * aa * aa);
    const q2 = projectWorld(project, { x: anchors.targetFeet.x + Math.cos(a) * sp * age, y: anchors.targetFeet.y + Math.sin(a) * sp * age * 0.8, z: wz });
    const u = age / life;
    px(ctx, q2.x, q2.y, u < 0.5 ? STONE[0] : STONE[1], 1 - u * 0.8);
    if (wz <= 0.3) px(ctx, q2.x, q2.y - 1, "#b8aecf", 0.3 * (1 - u));
  }
  // dust ring puffing out low across the floor
  for (let i = 0; i < 8; i += 1) {
    const a = rand(S, i, 81) * TAU;
    const sp = randRange(S, i, 82, 12, 40);
    const u = clamp(age / 0.6);
    const q2 = projectWorld(project, { x: anchors.targetFeet.x + Math.cos(a) * sp * u, y: anchors.targetFeet.y + Math.sin(a) * sp * u * 0.7, z: 1 + 3 * u });
    disc(ctx, q2.x, q2.y, 1.4 + 2.2 * u, DUST, (1 - u) * 0.28);
  }
}

function drawSmoke(ctx, project, t, anchors, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - BOLT;
  if (age < 0.08) return;
  const end = SMOKE_END - BOLT;
  if (age > end + 0.4) return;
  const fade = 1 - smooth(end - 0.4, end, age);
  // a thin column rising off the hit point (violet-grey, seeded)
  for (let i = 0; i < 10; i += 1) {
    const t0 = 0.1 + rand(S, i, 91) * 0.3;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(S, i, 92, 0.9, 1.8);
    if (a > life) continue;
    const u = a / life;
    const wx = anchors.hit.x + (rand(S, i, 93) - 0.5) * 12 + Math.sin(a * 2 + i) * 2.4;
    const wy = anchors.hit.y + (rand(S, i, 94) - 0.5) * 8;
    const wz = anchors.hit.z * 0.4 + 4 + a * (16 + i * 2);
    const q = projectWorld(project, { x: wx, y: wy, z: wz });
    const color = u < 0.35 ? mixHex(ASH, VOLT[2], 0.35) : u < 0.7 ? "#332c44" : "#231e30";
    style(ctx, color, (1 - u) * 0.42 * fade);
    ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
    if (u < 0.3) {
      style(ctx, "#41395a", (1 - u) * 0.3 * fade);
      ctx.fillRect(Math.round(q.x) + 1, Math.round(q.y) + 1, 1, 1);
    }
  }
  // last motes of the charged air drifting up off the floor
  for (let i = 0; i < 6; i += 1) {
    const t0 = 0.4 + rand(S, i, 101) * 1.2;
    if (age < t0) continue;
    const a = age - t0;
    const life = randRange(S, i, 102, 0.4, 0.9);
    if (a > life) continue;
    const u = a / life;
    const q = projectWorld(project, { x: anchors.targetFeet.x + (rand(S, i, 103) - 0.5) * 14, y: anchors.targetFeet.y + (rand(S, i, 104) - 0.5) * 10, z: 2 + a * (12 + i * 3) });
    px(ctx, q.x, q.y, u < 0.5 ? VOLT[5] : VOLT[3], (1 - u) * 0.7 * fade);
  }
}

/** Residual static crawling around the live hand after the strike (direction-sensitive tail content). */
function drawHandStatic(ctx, project, t, hand, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - BOLT;
  if (age < 0) return;
  const life = 1.7 - BOLT;
  if (age > life) return;
  const fade = 1 - smooth(0.6, life, age);
  if (fade <= 0.02) return;
  const p = projectWorld(project, hand);
  const f = Math.floor(t * 30);
  glowPx(ctx, p.x, p.y, 9 + 4 * (1 - fade), VOLT[3], 0.2 * fade);
  for (let i = 0; i < 3; i += 1) {
    if (rand(S, f, i + 20) > 0.4 + 0.6 * fade) continue;
    const a = rand(S, f, i + 30) * TAU;
    const d = 2 + rand(S, f, i + 40) * 5;
    const x0 = p.x + Math.cos(a) * d;
    const y0 = p.y + Math.sin(a) * d * 0.8;
    linePx(ctx, x0, y0, x0 + Math.cos(a + 1.1) * (2 + rand(S, f, i + 50) * 4), y0 + Math.sin(a + 1.1) * (2 + rand(S, f, i + 50) * 4), i % 2 ? VOLT[6] : PLASMA[2], 0.7 * fade);
  }
  sparkle(ctx, p.x, p.y, 2, WHITE, VOLT[5], 0.5 * fade);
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

  // Committed anchors are queried at the fixed strike time, so any t rebuilds the same impact geometry.
  const anchors = castAnchors(resolveAnchor, facing);
  const items = [];
  const stroke = strokeAt(time);

  // ---- ground layer -----------------------------------------------------------------------------
  if (time >= SIGIL_START && time < BOLT + 0.06) {
    items.push({
      id: "lightning-sigil",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      capture: "target.feet@" + BOLT,
      draw(ctx, project) {
        drawSigil(ctx, project, time, anchors.targetFeet, facing, seed);
      },
    });
  }
  if (time >= BOLT) {
    items.push({
      id: "lightning-scorch",
      layer: "ground",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
      capture: "target.feet@" + BOLT,
      draw(ctx, project) {
        drawScorch(ctx, project, time, anchors, seed);
      },
    });
  }

  // ---- world layer ------------------------------------------------------------------------------
  if (time >= CHARGE_START && time < BOLT) {
    const hand = liveHand(resolveAnchor, time, facing);
    items.push({
      id: "lightning-charge",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawCharge(ctx, project, time, hand, seed);
      },
    });
  }
  if (time >= LEAD_START && time < BOLT) {
    items.push({
      id: "lightning-leader",
      layer: "world",
      groundPoint: { x: anchors.hit.x, y: anchors.hit.y },
      draw(ctx, project) {
        drawLeader(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= BOLT && time < BOLT + STROKE_LIFE) {
    items.push({
      id: "lightning-bolt",
      layer: "world",
      groundPoint: { x: anchors.hit.x, y: anchors.hit.y },
      hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
      topWorld: columnTop(anchors, 0),
      capture: "target.hit@" + BOLT,
      draw(ctx, project) {
        drawStroke(ctx, project, time, anchors, { index: 0, t: BOLT }, seed);
      },
    });
  }
  if (time >= BOLT && time < BOLT + 0.6) {
    items.push({
      id: "lightning-impact",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
      draw(ctx, project) {
        drawImpact(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= AFTER1 && time < AFTER1 + STROKE_LIFE) {
    items.push({
      id: "lightning-aftershock-1",
      layer: "world",
      groundPoint: { x: anchors.hit.x, y: anchors.hit.y },
      hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
      topWorld: columnTop(anchors, 1),
      draw(ctx, project) {
        drawStroke(ctx, project, time, anchors, { index: 1, t: AFTER1 }, seed);
      },
    });
  }
  if (time >= AFTER2 && time < AFTER2 + STROKE_LIFE) {
    items.push({
      id: "lightning-aftershock-2",
      layer: "world",
      groundPoint: { x: anchors.hit.x, y: anchors.hit.y },
      hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
      topWorld: columnTop(anchors, 2),
      draw(ctx, project) {
        drawStroke(ctx, project, time, anchors, { index: 2, t: AFTER2 }, seed);
      },
    });
  }
  if (time >= BOLT + STROKE_LIFE && time < CHANNEL_END) {
    items.push({
      id: "lightning-channel",
      layer: "world",
      groundPoint: { x: anchors.hit.x, y: anchors.hit.y },
      draw(ctx, project) {
        drawCoolingChannel(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= BOLT + 0.8 && time < SMOKE_END) {
    items.push({
      id: "lightning-smoke",
      layer: "world",
      groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
      actor: "target",
      relativeOrder: -1, // the smoke column rises behind the target sprite
      draw(ctx, project) {
        drawSmoke(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= BOLT && time < CHANNEL_END) {
    const hand = liveHand(resolveAnchor, time, facing);
    items.push({
      id: "lightning-hand-static",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawHandStatic(ctx, project, time, hand, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx lightning-call chain, MIT) for the horizontal reference canvas. */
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
    chargeStart: CHARGE_START,
    sigilStart: SIGIL_START,
    leadStart: LEAD_START,
    boltT: BOLT,
    after1: AFTER1,
    after2: AFTER2,
    strokeLife: STROKE_LIFE,
    channelEnd: CHANNEL_END,
    smokeEnd: SMOKE_END,
    topZ: BOLT_TOP_Z,
    duration: DURATION,
    upstreamDuration: original.meta.duration,
  }),
  stageAt,
  strokeAt,
  strikeLevel,
  castAnchors,
  liveHand,
  columnTop,
  boltTrunk,
  boltForks,
  cracksAround,
  stateAt,
  palettes: Object.freeze({ volt: VOLT, plasma: PLASMA, fire: FIRE }),
});