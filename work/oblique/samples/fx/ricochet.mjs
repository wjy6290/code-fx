// Sample — pixelfx impacts/ricochet, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/impacts/ricochet.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md there). Beats kept: a tracer streaks down onto the floor and lands
// at HIT = 0.05 s, glances off with a white-hot star that leans hard along the way out, the round skips away at
// an angle with its tail stretching behind it (upstream OUT = -0.21 rad against IN = 0.32 rad), a gouge glows
// along the floor where it dragged and cools from its far end, a thin half-ring swells and cools, sparks skitter
// along the ground skipping and bouncing, grit is kicked up and a scuff of dust drifts off. Upstream duration is
// 1.1 s, one-shot — kept unchanged.
//
// Oblique rebuild:
//   * the built-in target is 152 world units away; here the target is staged GAP = 64 world units ahead of the
//     caster along the selected ground facing so the stray round lands on the floor *next to the target* in the
//     middle of the frame (the spec's "target 附近地面").
//   * the impact point is committed once, at HIT: it is the target's feet anchor captured at HIT, offset a couple
//     of world units to the side/front (debug.hitCapture documents the offset and re-derives it). The
//     incoming/outgoing unit vectors are built in *world space* from that captured point, so the tracer, the skip,
//     the skid gouge and the spark fan all rotate with the eight-direction selector and never drift when the host
//     jumps to a frame.
//   * the incoming tracer is a world line from a point above the floor (z ~ +46) to the captured ground point: on
//     screen it comes down from the top of the frame, exactly like the side-view original. The skip is a fast
//     world-space tracer from the impact along the reflected direction: it leaves the frame.
//   * the skid is a real ground-space gouge (`layer:"ground"`, fixed groundPoint): world-space samples along the
//     outgoing ground direction, projected point by point, heating to white and cooling to soot from its far end.
//   * sparks/grit are closed-form ballistic bodies with multi-bounce z(t) and per-bounce friction, so a spark can
//     skip along the floor any number of frames and jump-to-time still reproduces it exactly.
//   * everything is a pure function of (t, seed, facing, resolveAnchor): no module state, hash random only.

import { TAU, clamp, ease, fitPalette, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import {
  disc,
  ellipseFill,
  glowPx,
  groundDisc,
  linePx,
  projectWorld,
  px,
  sparkle,
  style,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/impacts/ricochet.js";

export const id = "ricochet";
export const name = "跳弹";
export const referenceEffectId = "pixelfx:impacts/ricochet";
export const duration = 1.1; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 8; // upstream options.seed
export const description =
  "曳光从画面上方斜射到目标附近地面（0.05s 命中）：白热星沿跳飞方向拉长 + 弹丸斜向跳出画外 + 地面发光擦痕从远端冷却 + 火花贴地连跳；入射/反射夹角 >90°，命中点与擦痕点固定捕获。1.1s 一次性。";

export const keyframes = Object.freeze([
  { t: 0, label: "曳光进入画面（高空斜射）" },
  { t: 0.05, label: "命中地面：白热星 + 跳飞" },
  { t: 0.09, label: "弹丸拉尾出画" },
  { t: 0.2, label: "擦痕点亮到全长" },
  { t: 0.45, label: "贴地火花连跳" },
  { t: 0.8, label: "擦痕远端冷却" },
  { t: 1.05, label: "余烬落定" },
]);

// ---- timeline -----------------------------------------------------------------------------------
const HIT = 0.05; // upstream HIT: the round lands
const SPEED = 420; // world units/s of the incoming tracer (upstream 760 px/s at the side-view scale)
const SKIP_SPEED = 1000; // world units/s of the outgoing skip (upstream 760 px/s, exits the frame)
const SKIP_LIFE = 0.26; // the skip tracer is drawn for this long (it is far out of frame by then)
const SKID_LEN = 14; // upstream skid L -> 12 px, grown to SKID_LEN world units
const SKID_GROW = 0.03; // upstream: L = 12 * min(1, u / 0.03)
const DURATION = 1.1;
const GAP = 64; // the target stands this far ahead of the caster along the facing
const FLINCH = 2; // ... and flinches this far back from the impact (facing-relative)
const IMPACT_SIDE = 6; // the round lands this far to the target's side ...
const IMPACT_FWD = 12; // ... and this far past it (away from the caster), clear of its shadow
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot (BATCH1 contract section 5)
const EAST = Object.freeze({ x: 1, y: 0 });

// fire ramp: upstream impacts/ricochet.js options.palette, resampled to 8 steps
const FIRE = fitPalette(["#4a1712", "#c9281f", "#f2561d", "#ff8a2a", "#ffe26b", "#fff3a6", "#ffffff"], 8);
const STONE = Object.freeze({ light: "#8d84ab", body: "#5b5079", shade: "#3b3450", dust: "#6f6884" });
const SOOT = "#0d0a12";
const WHITE = "#ffffff";

const normalize = (facing) => {
  const x = Number(facing?.x ?? 1);
  const y = Number(facing?.y ?? 0);
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
};
const rightOf = (facing) => ({ x: -facing.y, y: facing.x });
const norm3 = (v) => {
  const len = Math.hypot(v.x, v.y, v.z ?? 0) || 1;
  return { x: v.x / len, y: v.y / len, z: (v.z ?? 0) / len };
};
const dot3 = (a, b) => a.x * b.x + a.y * b.y + (a.z ?? 0) * (b.z ?? 0);
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalize(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalize(context);
  }
  return EAST;
}

// ---- facing-relative staging --------------------------------------------------------------------
/** Target foot position at t: staged GAP ahead of the caster's start along the facing, then a small flinch. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  const reach = GAP + FLINCH * smooth(HIT, HIT + 0.16, time);
  return { x: START.x + facing.x * reach, y: START.y + facing.y * reach, z: 0 };
}

export const scene = Object.freeze({
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalize(facing);
  const right = rightOf(f);
  const feet = actor === "target" ? targetMoveAt(time, { facing: f }) : { x: START.x, y: START.y, z: 0 };
  if (hook === "feet") return { ...feet };
  if (actor === "target") {
    const toward = { x: -f.x, y: -f.y };
    if (hook === "hand") return { x: feet.x + toward.x * 5.7 + right.x * 2.4, y: feet.y + toward.y * 5.7 + right.y * 2.4, z: 16.5 };
    return { x: feet.x + toward.x * 1.2, y: feet.y + toward.y * 1.2, z: 14.1 };
  }
  if (hook === "hand") return { x: feet.x + f.x * 6 + right.x * 2.4, y: feet.y + f.y * 6 + right.y * 2.4, z: 16.6 };
  return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: 13.4 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

// ---- fixed-time capture -------------------------------------------------------------------------
/**
 * The ricochet commits to everything below at the fixed HIT = 0.05 s beat:
 *   * `impact` — the captured target feet anchor at HIT, pushed IMPACT_SIDE to the target's side and
 *     IMPACT_FWD past it (away from the caster) on the floor (z = 0). This is the point the round touches, so
 *     the stray round really lands on the floor next to the target.
 *   * `inDir` — the incoming unit vector: from high above (z +46) and slightly behind the impact, so on screen the
 *     tracer really comes down from the top of the frame.
 *   * `outDir` — the skip direction: the round is reflected off the floor with a forward/upward bias, so it exits
 *     the frame; `angleBetween` is the deflection between the incoming and outgoing travel directions.
 * All of it is a pure function of the captured anchors, so any frame can be rendered from its timestamp alone.
 */
export function hitCapture(resolveAnchor, facing = EAST) {
  const f = normalize(facing);
  const right = rightOf(f);
  const feet = queryAnchor(resolveAnchor, "target", "feet", HIT, f);
  const impact = Object.freeze({
    x: feet.x + right.x * IMPACT_SIDE + f.x * IMPACT_FWD,
    y: feet.y + right.y * IMPACT_SIDE + f.y * IMPACT_FWD,
    z: 0,
  });
  // incoming: high above, a little behind and to the side -> a screen-down-left-to-right streak
  const fromWorld = {
    x: impact.x - f.x * 16 - right.x * 10,
    y: impact.y - f.y * 16 - right.y * 10,
    z: 46,
  };
  const inDir = norm3({ x: impact.x - fromWorld.x, y: impact.y - fromWorld.y, z: impact.z - fromWorld.z });
  // outgoing: reflect off the floor, biased along the facing and to the side, with a real upward skip
  const outDir = norm3({ x: f.x * 0.85 - right.x * 0.25, y: f.y * 0.85 - right.y * 0.25, z: 0.42 });
  const groundOut = norm3({ x: outDir.x, y: outDir.y, z: 0 });
  /** Deflection of the round: the angle between the incoming travel direction and the outgoing one. */
  const angleBetween = Math.acos(clamp(dot3(inDir, outDir), -1, 1)) * (180 / Math.PI);
  /** Elevations above the floor plane (positive = climbing), handy for the acceptance report. */
  const inElevation = Math.asin(clamp(-inDir.z, -1, 1)) * (180 / Math.PI);
  const outElevation = Math.asin(clamp(outDir.z, -1, 1)) * (180 / Math.PI);
  return Object.freeze({
    hitT: HIT,
    targetFeet: Object.freeze(feet),
    impact,
    groundPoint: Object.freeze({ x: impact.x, y: impact.y }),
    fromWorld: Object.freeze(fromWorld),
    inDir: Object.freeze(inDir),
    outDir: Object.freeze(outDir),
    groundOut: Object.freeze(groundOut),
    /** White-hot star axis on the floor: the outgoing ground direction (upstream spikes aim at OUT). */
    starAim: Math.atan2(groundOut.y, groundOut.x),
    angleBetween,
    inElevation,
    outElevation,
    skidStart: Object.freeze({ x: impact.x, y: impact.y, z: 0 }),
    skidEnd: Object.freeze({
      x: impact.x + groundOut.x * SKID_LEN,
      y: impact.y + groundOut.y * SKID_LEN,
      z: 0,
    }),
  });
}

/** Head world position of the incoming tracer at t (before HIT), or null after it landed. */
export function tracerHeadAt(capture, t) {
  const dist = (HIT - t) * SPEED;
  return {
    x: capture.impact.x - capture.inDir.x * dist,
    y: capture.impact.y - capture.inDir.y * dist,
    z: capture.impact.z - capture.inDir.z * dist,
  };
}

/** Head world position of the skipping round at effect-local t, or null outside the skip window. */
export function skipHeadAt(capture, t) {
  const age = t - HIT;
  if (age < 0 || age > SKIP_LIFE) return null;
  const d = SKIP_SPEED * age;
  return {
    x: capture.impact.x + capture.outDir.x * d,
    y: capture.impact.y + capture.outDir.y * d,
    z: capture.impact.z + Math.max(0.4, capture.outDir.z * d),
  };
}

// ---- closed-form skittering sparks -----------------------------------------------------------------
/** A ground-hugging spark that skips along the floor: multi-bounce z(t), per-bounce friction, rests at z=0. */
export function skitterSpec({ spawnT, x0, y0, vx, vy, vz, g = 320, rest = 0.42, friction = 0.82, bounces = 3 }) {
  const segments = [];
  let t0 = 0;
  let x = x0;
  let y = y0;
  let speed = vz;
  let sx = vx;
  let sy = vy;
  for (let k = 0; k <= bounces; k += 1) {
    const dur = (2 * Math.max(0.001, speed)) / g;
    segments.push({ t0, dur, x, y, vx: sx, vy: sy, vz: speed });
    x += sx * dur;
    y += sy * dur;
    t0 += dur;
    speed *= rest;
    sx *= friction;
    sy *= friction;
    if (speed < 6) break;
  }
  const end = segments[segments.length - 1];
  const restT = end.t0 + end.dur;
  return {
    spawnT,
    segments,
    restT,
    rest: { x: x, y: y, z: 0 },
    zAt(age) {
      if (age <= 0) return 0;
      for (const seg of segments) {
        if (age >= seg.t0 && age < seg.t0 + seg.dur) {
          const a = age - seg.t0;
          return seg.vz * a - 0.5 * g * a * a;
        }
      }
      return 0;
    },
    groundAt(age) {
      if (age <= 0) return { x: segments[0].x, y: segments[0].y };
      for (const seg of segments) {
        if (age >= seg.t0 && age < seg.t0 + seg.dur) {
          const a = age - seg.t0;
          return { x: seg.x + seg.vx * a, y: seg.y + seg.vy * a };
        }
      }
      return { x: x, y: y };
    },
    bounceAt(age) {
      // 1-based bounce index elapsed at `age` (0 = still in the first flight)
      let n = 0;
      for (const seg of segments) if (age >= seg.t0 + seg.dur) n += 1;
      return n;
    },
  };
}
/** The 18 skittering sparks + 7 grit chips of the upstream impact, all captured from the impact point. */
export function sparkSpecs(resolveAnchor, facing = EAST, seed = defaultSeed, precomputed = null) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalize(facing);
  const capture = precomputed ?? hitCapture(resolveAnchor, f);
  const aim = capture.starAim;
  const sparks = [];
  for (let i = 0; i < 18; i += 1) {
    const low = i < 12;
    const a = aim + (low ? randRange(S, i, 1, -0.22, 0.12) : randRange(S, i, 1, -0.7, 0.25));
    const speed = randRange(S, i, 2, 150, 320) * (low ? 1 : 0.7);
    const vz = randRange(S, i, 3, low ? 12 : 28, low ? 42 : 78);
    sparks.push({
      ...skitterSpec({
        spawnT: HIT + (low ? randRange(S, i, 4, 0, 0.05) : randRange(S, i, 4, 0.004, 0.04)),
        x0: capture.impact.x + randRange(S, i, 5, -1, 2),
        y0: capture.impact.y + randRange(S, i, 5, -1, 2),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed * 0.55,
        vz,
        g: 320,
        rest: 0.42,
        friction: 0.82,
      }),
      i,
      low,
      life: randRange(S, i, 6, 0.15, 0.42) * (low ? 1.3 : 1),
    });
  }
  const grit = [];
  for (let i = 0; i < 7; i += 1) {
    const a = -Math.PI / 2 + randRange(S, i, 11, -0.2, 0.9);
    const v = randRange(S, i, 12, 60, 170);
    grit.push({
      i,
      size: i < 2 ? 2 : 1,
      color: i % 3 === 0 ? STONE.light : i % 3 === 1 ? STONE.body : STONE.dust,
      ...skitterSpec({
        spawnT: HIT + randRange(S, i, 13, 0, 0.02),
        x0: capture.impact.x + randRange(S, i, 14, 0, 4),
        y0: capture.impact.y + randRange(S, i, 14, 0, 4),
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v * 0.7,
        vz: randRange(S, i, 15, 60, 120),
        g: 300,
        rest: 0.3,
        friction: 0.7,
        bounces: 1,
      }),
      life: randRange(S, i, 16, 0.6, 0.95),
    });
  }
  return { sparks, grit };
}

// ---- drawing: incoming tracer --------------------------------------------------------------------
function drawIncomingTracer(ctx, project, t, capture) {
  if (t >= HIT) return;
  const head = tracerHeadAt(capture, t);
  const tail = 42; // world units of streak behind the head
  const steps = 84;
  let prev = null;
  for (let k = 0; k <= steps; k += 1) {
    const u = k / steps;
    const d = u * tail;
    const wp = {
      x: head.x - capture.inDir.x * d,
      y: head.y - capture.inDir.y * d,
      z: Math.max(0.4, head.z - capture.inDir.z * d),
    };
    const p = projectWorld(project, wp);
    const col = u < 0.12 ? WHITE : u < 0.45 ? FIRE[5] : u < 0.75 ? FIRE[4] : FIRE[2];
    const alpha = u < 0.45 ? 1 : 1.25 - u;
    if (prev) linePx(ctx, prev.x, prev.y, p.x, p.y, col, alpha);
    else px(ctx, p.x, p.y, col, alpha);
    prev = p;
  }
  const hp = projectWorld(project, head);
  glowPx(ctx, hp.x, hp.y, 9, FIRE[4], 0.6);
  glowPx(ctx, hp.x, hp.y, 4, WHITE, 0.55);
  // the round's little shadow on the floor, racing toward the impact point
  const shadow = { x: head.x, y: head.y, z: 0 };
  const sp = projectWorld(project, shadow);
  const shrink = clamp(1 - head.z / 90, 0.3, 1);
  glowPx(ctx, sp.x, sp.y, 2 + 3 * shrink, SOOT, 0.3);
}

// ---- drawing: the glancing star ------------------------------------------------------------------
/**
 * The white-hot glancing star (upstream draws it in screen space at the impact, aimed along OUT): the spike
 * directions are laid out in screen space around the projected out direction, so the star leans hard along the
 * way out and the spikes pointing at the camera are squashed flat (upstream `if (sin(a) > 0.2) len *= 0.3`).
 */
export function starSpikes(capture, project, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const impactPx = projectWorld(project, capture.impact);
  const outPx = projectWorld(project, {
    x: capture.impact.x + capture.groundOut.x * 10,
    y: capture.impact.y + capture.groundOut.y * 10,
    z: capture.impact.z + capture.groundOut.z * 10,
  });
  const dx = outPx.x - impactPx.x;
  const dy = outPx.y - impactPx.y;
  const aim = Math.atan2(dy, dx);
  const n = 9;
  const spikes = [];
  for (let i = 0; i < n; i += 1) {
    const a = aim + (i / n) * TAU + randRange(S, i, 21, -0.18, 0.18);
    const cb = Math.cos(a - aim);
    let len = randRange(S, i, 22, 6, 9);
    len *= 1 + 2.6 * Math.pow(Math.max(0, cb), 3) + 0.6 * Math.pow(Math.max(0, -cb), 3);
    if (i % 2) len *= 0.82;
    // the star barely digs into the floor towards the camera
    if (Math.sin(a - aim) > 0.2) len *= 0.35;
    spikes.push({ a, len, w: randRange(S, i, 23, 1.2, 1.9) * (i % 2 ? 0.8 : 1) });
  }
  return { origin: impactPx, aim, spikes };
}

function drawGlanceStar(ctx, project, t, capture, seed) {
  const age = t - HIT;
  if (age < 0 || age > 0.06) return;
  const first = age < 0.03;
  const lift = first ? 1 : 1.25;
  const thin = first ? 1 : 0.55;
  const cols = first ? [FIRE[6], WHITE, WHITE] : [FIRE[2], FIRE[4], FIRE[5]];
  const geo = starSpikes(capture, project, seed);
  for (const s of geo.spikes) {
    const L = s.len * lift;
    const ca = Math.cos(s.a);
    const sa = Math.sin(s.a);
    for (let d = 0; d <= L; d += 0.5) {
      const hw0 = s.w * thin * (1 - d / L) * Math.min(1, 0.5 + d / 3);
      if (hw0 < 0.05) continue;
      for (let o = -hw0 - 0.8; o <= hw0 + 0.8; o += 0.5) {
        const inner = Math.abs(o) <= hw0;
        if (!inner && Math.abs(o) > hw0 + 0.4) continue;
        px(ctx, geo.origin.x + ca * d - sa * o, geo.origin.y + sa * d + ca * o, inner ? cols[1] : cols[0], inner ? 1 : 0.9);
      }
    }
  }
  const ip = projectWorld(project, capture.impact);
  disc(ctx, ip.x, ip.y, 2 + 2 * (1 - age / 0.06), WHITE, 0.9);
  glowPx(ctx, ip.x, ip.y, 13, FIRE[4], 0.5 * (1 - age / 0.06));
}

// ---- drawing: the skip away ----------------------------------------------------------------------
function drawSkip(ctx, project, t, capture, seed) {
  const age = t - HIT;
  if (age < 0 || age > SKIP_LIFE) return;
  const head = skipHeadAt(capture, t);
  if (!head) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const tailLen = Math.min(18 + age * 300, 52);
  const steps = Math.ceil(tailLen / 0.75);
  let prev = null;
  for (let k = 0; k <= steps; k += 1) {
    const u = k / steps;
    const d = u * tailLen;
    const wp = {
      x: head.x - capture.outDir.x * d,
      y: head.y - capture.outDir.y * d,
      z: head.z - capture.outDir.z * d,
    };
    const p = projectWorld(project, wp);
    const col = u < 0.12 ? WHITE : u < 0.45 ? FIRE[5] : u < 0.75 ? FIRE[4] : FIRE[2];
    const alpha = u < 0.45 ? 1 : (1.25 - u) * (1 - age / SKIP_LIFE);
    if (prev) linePx(ctx, prev.x, prev.y, p.x, p.y, col, alpha);
    else px(ctx, p.x, p.y, col, alpha);
    prev = p;
  }
  const hp = projectWorld(project, head);
  glowPx(ctx, hp.x, hp.y, 8, FIRE[4], 0.55 * (1 - age / SKIP_LIFE));
  glowPx(ctx, hp.x, hp.y, 3, WHITE, 0.5);
  // stray sparks dragged off the skip
  for (let i = 0; i < 4; i += 1) {
    if (rand(S, i, 31) > 0.7) continue;
    const d = randRange(S, i, 32, 0, tailLen * 0.9);
    const wp = {
      x: head.x - capture.outDir.x * d + randRange(S, i, 33, -3, 3),
      y: head.y - capture.outDir.y * d + randRange(S, i, 33, -3, 3),
      z: Math.max(0.4, head.z - capture.outDir.z * d + randRange(S, i, 34, -4, 4)),
    };
    const p = projectWorld(project, wp);
    px(ctx, p.x, p.y, FIRE[4], 0.5 * (1 - age / SKIP_LIFE));
  }
}

// ---- drawing: the glowing skid on the floor -------------------------------------------------------
export function skidProgressAt(t) {
  const age = t - HIT;
  if (age < 0) return null;
  return { age, grow: clamp(age / SKID_GROW), heat: Math.pow(clamp(1 - age / 0.85), 1.2) };
}

function drawSkid(ctx, project, t, capture) {
  const phase = skidProgressAt(t);
  if (!phase) return;
  const fade = 1 - smooth(DURATION - 0.14, DURATION - 0.02, t);
  const { grow, heat } = phase;
  const len = SKID_LEN * grow;
  const steps = Math.max(1, Math.ceil(len / 0.6));
  for (let k = 0; k <= steps; k += 1) {
    const u = len === 0 ? 0 : (k / steps) * len;
    const q = u / SKID_LEN; // 0 at the impact, 1 at the far end
    const h = heat * (1.15 - q * 0.6);
    const col = h > 0.8 ? WHITE : h > 0.55 ? FIRE[5] : h > 0.35 ? FIRE[4] : h > 0.18 ? FIRE[3] : h > 0.08 ? FIRE[2] : SOOT;
    const wp = { x: capture.impact.x + capture.groundOut.x * u, y: capture.impact.y + capture.groundOut.y * u, z: 0.25 };
    const p = projectWorld(project, wp);
    px(ctx, p.x, p.y, col, fade);
    // a second row of pixels on the camera side makes the gouge read as a dragged groove
    if (k % 2 === 0 && u > 0.5 && u < len - 1.5) {
      const wp2 = { x: wp.x + capture.groundOut.y * 0.9, y: wp.y - capture.groundOut.x * 0.9, z: 0.2 };
      const p2 = projectWorld(project, wp2);
      px(ctx, p2.x, p2.y, h > 0.4 ? FIRE[3] : SOOT, fade * 0.75);
    }
  }
  if (heat > 0.02) {
    const a = projectWorld(project, { x: capture.impact.x, y: capture.impact.y, z: 0.3 });
    const b = projectWorld(project, { x: capture.skidEnd.x, y: capture.skidEnd.y, z: 0.3 });
    linePx(ctx, a.x, a.y, b.x, b.y, FIRE[3], 0.35 * heat * fade);
  }
}

// ---- drawing: the floor half-ring + dust ---------------------------------------------------------
function drawHalfRing(ctx, project, t, capture) {
  const age = t - HIT;
  if (age < 0 || age > 0.22) return;
  const g = clamp((age - 0.02) / 0.2);
  if (g < 0 || g >= 1) return;
  const r = 5 + 12 * ease.outCubic(g);
  const col = g < 0.3 ? FIRE[5] : g < 0.6 ? FIRE[4] : FIRE[3];
  const span = Math.PI * 1.3;
  const n = Math.ceil(r * Math.PI * 1.3);
  for (let j = 0; j <= n; j += 1) {
    const a = capture.starAim - span / 2 + (j / n) * span;
    const wp = { x: capture.impact.x + Math.cos(a) * r, y: capture.impact.y + Math.sin(a) * r, z: 0.2 };
    const p = projectWorld(project, wp);
    px(ctx, p.x, p.y, col, 1.15 - g);
  }
}

function drawDust(ctx, project, t, capture, seed) {
  const age = t - HIT;
  if (age < 0 || age > 0.6) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const fade = 1 - smooth(0.3, 0.6, age);
  if (fade <= 0.02) return;
  groundDisc(ctx, project, { x: capture.impact.x, y: capture.impact.y, z: 0 }, 4 + 6 * ease.outCubic(clamp(age / 0.2)), {
    step: 2,
    alphaAt: (u) => clamp(0.28 * (1 - u) * fade),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx * 2), Math.round(wy * 2), 41) > 0.55 ? STONE.dust : STONE.shade),
  });
  for (let i = 0; i < 4; i += 1) {
    const delay = randRange(S, i, 42, 0, 0.03);
    const a = age - delay;
    if (a <= 0 || a > 0.45) continue;
    const u = a / 0.45;
    const dir = capture.starAim + randRange(S, i, 43, -0.7, 0.7);
    const speed = randRange(S, i, 44, 20, 70);
    const wp = {
      x: capture.impact.x + Math.cos(dir) * speed * a,
      y: capture.impact.y + Math.sin(dir) * speed * a * 0.6,
      z: 1 + 4 * u,
    };
    const p = projectWorld(project, wp);
    ellipseFill(ctx, p.x, p.y, 1.5 + 2.5 * u, (1.5 + 2.5 * u) * 0.8, STONE.dust, 0.4 * (1 - u));
  }
}

function drawSparksAndGrit(ctx, project, t, capture, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const specs = sparkSpecs(null, EAST, seed, capture);
  for (const spec of specs.sparks) {
    const a = t - spec.spawnT;
    if (a < 0 || a > spec.life) continue;
    const pos = spec.groundAt(a);
    const z = spec.zAt(a);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0, z) });
    const u = a / spec.life;
    px(ctx, p.x, p.y, u < 0.35 ? WHITE : u < 0.7 ? FIRE[5] : FIRE[3], 1 - u * u);
    // each floor bounce flashes the spark
    const bounces = spec.bounceAt(a);
    if (bounces > 0 && z < 2 && rand(seed, spec.i, 51 + bounces) > 0.4) {
      sparkle(ctx, p.x, p.y, 1, WHITE, FIRE[4], 1 - u);
    }
  }
  for (const spec of specs.grit) {
    const a = t - spec.spawnT;
    if (a < 0 || a > spec.life) continue;
    const pos = spec.groundAt(a);
    const z = spec.zAt(a);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0, z) });
    const fade = 1 - smooth(spec.life * 0.7, spec.life, a);
    style(ctx, spec.color, fade);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), spec.size, Math.max(1, spec.size > 1 ? 2 : 1));
  }
  // last embers cooling on the floor keep the tail of the one-shot painted
  const fade = clamp((DURATION - t) / 0.06);
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 9; i += 1) {
    const rel = rand(S, i, 61);
    const twinkle = 0.5 + 0.5 * Math.sin(t * 15 + rel * TAU);
    const alpha = (0.12 + 0.4 * twinkle) * fade * clamp((t - HIT - 0.2) / 0.3);
    if (alpha <= 0.02) continue;
    const d = rand(S, i, 62) * SKID_LEN;
    const wp = {
      x: capture.impact.x + capture.groundOut.x * d + (rel - 0.5) * 2.5,
      y: capture.impact.y + capture.groundOut.y * d + (rel - 0.5) * 2.5,
      z: 0.3,
    };
    const p = projectWorld(project, wp);
    px(ctx, p.x, p.y, i % 2 ? FIRE[3] : FIRE[2], alpha);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalize(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const capture = hitCapture(resolveAnchor, facing);
  const groundPoint = { x: capture.impact.x, y: capture.impact.y };
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  items.push({
    id: "ricochet-skid",
    layer: "ground",
    groundPoint,
    skidStart: { ...capture.skidStart },
    skidEnd: { ...capture.skidEnd },
    capture: "target.feet@0.05 + offset",
    draw(ctx, project) {
      drawSkid(ctx, project, time, capture);
    },
  });
  if (time >= HIT && time < HIT + 0.24) {
    items.push({
      id: "ricochet-half-ring",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawHalfRing(ctx, project, time, capture);
      },
    });
  }
  if (time >= HIT && time < HIT + 0.62) {
    items.push({
      id: "ricochet-dust",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawDust(ctx, project, time, capture, seed);
      },
    });
  }

  // ---- world layer ------------------------------------------------------------------------------
  if (time < HIT) {
    items.push({
      id: "ricochet-tracer",
      layer: "world",
      groundPoint,
      headWorld: tracerHeadAt(capture, time),
      draw(ctx, project) {
        drawIncomingTracer(ctx, project, time, capture);
      },
    });
  }
  if (time >= HIT && time < HIT + 0.07) {
    items.push({
      id: "ricochet-glance-star",
      layer: "world",
      groundPoint,
      impactWorld: { ...capture.impact },
      draw(ctx, project) {
        drawGlanceStar(ctx, project, time, capture, seed);
      },
    });
  }
  if (time >= HIT && time < HIT + SKIP_LIFE) {
    items.push({
      id: "ricochet-skip",
      layer: "world",
      groundPoint,
      headWorld: skipHeadAt(capture, time),
      draw(ctx, project) {
        drawSkip(ctx, project, time, capture, seed);
      },
    });
  }
  if (time >= HIT) {
    items.push({
      id: "ricochet-sparks",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawSparksAndGrit(ctx, project, time, capture, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx impacts/ricochet, MIT) for the horizontal reference canvas. */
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

/** Lifecycle stage id (acceptance suite). */
export function phaseAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  if (time < 0) return "idle";
  if (time < HIT) return "incoming";
  if (time < HIT + SKIP_LIFE) return "skip";
  if (time < HIT + 0.85) return "skid";
  if (time < DURATION) return "settle";
  return "done";
}

/** Test/telemetry state: the captured hit/skid geometry + the current tracer/skip heads at t. */
export function stateAt({ resolveAnchor, t, facing = EAST } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const capture = hitCapture(resolveAnchor, facing);
  const skid = skidProgressAt(time);
  return {
    t: time,
    phase: phaseAt(time),
    capture,
    impact: capture.impact,
    tracerHead: time < HIT ? tracerHeadAt(capture, time) : null,
    skipHead: skipHeadAt(capture, time),
    skidLen: skid ? SKID_LEN * skid.grow : 0,
    skidHeat: skid ? skid.heat : 0,
    angleBetween: capture.angleBetween,
  };
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    hitT: HIT,
    speed: SPEED,
    skipSpeed: SKIP_SPEED,
    skipLife: SKIP_LIFE,
    skidLen: SKID_LEN,
    skidGrow: SKID_GROW,
    gap: GAP,
    flinch: FLINCH,
    impactSide: IMPACT_SIDE,
    impactFwd: IMPACT_FWD,
    /** Incoming/outgoing unit vectors are built in world space from the captured impact point. */
    captureT: HIT,
  }),
  hitCapture,
  tracerHeadAt,
  skipHeadAt,
  skidProgressAt,
  skidPoints(resolveAnchor, facing = EAST) {
    const capture = hitCapture(resolveAnchor, facing);
    return { start: capture.skidStart, end: capture.skidEnd, groundPoint: capture.groundPoint, dir: capture.groundOut };
  },
  starSpikes,
  sparkSpecs,
  phaseAt,
  stateAt,
  targetMoveAt,
});