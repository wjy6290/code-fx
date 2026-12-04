// Sample — pixelfx status/sleep, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/sleep.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the shaded Z letters are adapted from Sprite Fusion's heal, MIT).
// Beats kept: "fast asleep: soft outlined Zs float up off the head one after another, swaying and growing as they
// rise, dream motes drift, a slow breathing glow." 2.4 s loop, target-relative, `act.onBody` (the pawn stays
// visible: `actorAlpha` is 1, so this is a pure C4 aura, no body takeover).
//
// Oblique rebuild:
//   * the Z letters are upright glyphs anchored on real world points above the target's head: the head point is
//     `resolveAnchor("target", "hit", loopLocalTime)` lifted by HEAD_LIFT, the letters drift up in z, sway sideways
//     and alternate their ground-depth side by index. Back letters (ground y behind the head) are handed to
//     `actor: "target", relativeOrder: -1` (drawn before the sprite, ducking behind the head), front letters to
//     `+1` (drawn after it). Their glyphs stay axis-aligned in design-canvas space (the project's rule for
//     screen-facing glyphs) so they stay readable in the oblique view;
//   * the upstream three Zs read as a continuous chain but leave the far layer empty for long stretches; the
//     rebuild uses four letters (one every 0.6 s, the same 0.6 s cadence the upstream spawns at) so the far and
//     near depth slots are both alive every frame — the visual grammar is unchanged;
//   * the breathing halo and the far dream motes are the -1 layer, the near motes and the Z letters the +1 layer;
//     the loop is quantised on an exact 120 Hz grid before any anchor query, so `hash(t) === hash(t + duration)`.
//
// Adaptation difference: the upstream `shut()` paints closed eyes over the pawn. Without a body takeover the host
// keeps drawing its own sprite, so the eyes are left to the character art here (only the halo/motes/Zs are drawn).

import { TAU, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/sleep.js";

export const id = "sleep";
export const name = "睡眠";
export const referenceEffectId = "pixelfx:status/sleep";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 3;
export const description =
  "目标陷入沉眠：四枚带描边的 Z 字从头顶一枚接一枚升起，边升边长大、左右摇摆并翻到头顶前后两侧（后层被头部遮挡、前层盖在头发上），升到最高处碎成光点；头周围有缓慢呼吸的梦光与上飘的梦尘。2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.02, label: "第一枚 Z 起手 / 呼吸梦光" },
  { t: 0.3, label: "Z 升起并长大" },
  { t: 0.6, label: "第二枚 Z 冒出" },
  { t: 1.2, label: "Z 链绕到头顶后侧" },
  { t: 1.8, label: "高处 Z 碎成梦尘" },
  { t: 2.2, label: "回到循环起点" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const DURATION = 2.4;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS); // 288
const Z_COUNT = 4; // one letter every 0.6 s (upstream NOD cadence); four keeps both depth layers alive
const HEAD_LIFT = 7; // world units above the hit anchor
const HEAD_RIGHT = 5; // the letters leave the head on its right side (upstream `x0 = a.x + a.w * 0.78`)
const RISE_Z = 22; // world units the letters climb over their life (about 19 design px)
const TARGET_FEET = Object.freeze({ x: 82, y: -30, z: 0 });
const TARGET_HIT = Object.freeze({ x: 80.9, y: -29.5, z: 13.2 });

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseFrame(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  return Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
}
export const phaseTime = (t) => phaseFrame(t) / LOOP_FPS;

// ---- palette (upstream pixelfx status/sleep default ramp, MIT) ------------------------------------
const C = Object.freeze(["#1a1636", "#3c3a7a", "#6f78c8", "#a9b8f0", "#dfe6ff", "#ffffff"]);

// The Z at four sizes: it grows a step at a time as it rises (upstream ZS).
const ZS = Object.freeze([
  Object.freeze(["####", "..#.", ".#..", "####"]),
  Object.freeze(["#####", "...#.", "..#..", ".#...", "#####"]),
  Object.freeze(["#######", ".....#.", "....#..", "...#...", "..#....", ".#.....", "#######"]),
  Object.freeze(["#########", "......###", "......###", ".....##..", "....##...", "...##....", "..##.....", ".##......", "#########"]),
]);

// ---- jump-safe helpers ---------------------------------------------------------------------------

/** The letter's age fraction inside the loop: 0 at birth, 0.9+ pops into motes. */
export function zAgeOf(i, frame) {
  const spawnFrame = Math.round((i / Z_COUNT) * LOOP_FRAMES);
  const ageFrames = ((frame - spawnFrame) % LOOP_FRAMES + LOOP_FRAMES) % LOOP_FRAMES;
  return ageFrames / LOOP_FRAMES;
}

/** Size bucket of a Z at age fraction u (upstream: 0 -> 1 -> 2 -> 3 as it rises). */
export const zSizeOf = (u) => (u < 0.18 ? 0 : u < 0.42 ? 1 : u < 0.68 ? 2 : 3);

/**
 * World-space origin of the i-th Z at age fraction u: it leaves the right side of the head, climbs in z, sways
 * sideways and alternates its ground-depth side (even = behind the head, odd = in front).
 */
export function zWorldAt(head, i, u, clock) {
  const side = i % 2 === 0 ? -1 : 1;
  const drift = i % 2 === 0 ? 0.6 : 1;
  const breathe = 0.8 * Math.sin(TAU * 2 * (clock / DURATION) + i * 0.7);
  return {
    x: head.x + HEAD_RIGHT + 12 * drift * u + 2.5 * Math.sin(TAU * 1.1 * u + i * 2.1),
    y: head.y + side * (1.4 + 1.2 * Math.abs(Math.sin(TAU * u + i * 1.3))),
    z: head.z + breathe + RISE_Z * (1 - Math.pow(1 - u, 1.35)),
  };
}

/** Target anchors at loop-local time t (feet on the floor, chest hit, head above the chest). */
export function resolveWorlds(options = {}, t = 0) {
  const resolveAnchor = options.resolveAnchor;
  const clock = phaseTime(t);
  const feet = anchorOf(resolveAnchor, "target", "feet", clock, TARGET_FEET);
  const hit = anchorOf(resolveAnchor, "target", "hit", clock, TARGET_HIT);
  return { clock, feet, hit, head: { x: hit.x, y: hit.y, z: hit.z + HEAD_LIFT } };
}

/** The four letters' states at time t: age, size, world origin and which depth layer they live in. */
export function zsAt(t, options = {}) {
  const frame = phaseFrame(t);
  const { head } = resolveWorlds(options, t);
  const clock = frame / LOOP_FPS;
  const out = [];
  for (let i = 0; i < Z_COUNT; i += 1) {
    const u = zAgeOf(i, frame);
    const world = zWorldAt(head, i, u, clock);
    out.push({
      i,
      u,
      size: zSizeOf(u),
      popping: u > 0.9,
      opacity: Math.min(1, u / 0.06),
      near: i % 2 === 1,
      world,
      layer: i % 2 === 1 ? 1 : -1,
    });
  }
  return out;
}

/** Dream motes drifting up round the head (split into far/near by parity so both layers get some). */
export function motesAt(t, options = {}) {
  const frame = phaseFrame(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const clock = frame / LOOP_FPS;
  const { head } = resolveWorlds(options, t);
  const out = [];
  for (let i = 0; i < 14; i += 1) {
    const spawn = (i / 14) * DURATION;
    const ageSeconds = (((clock - spawn) % DURATION) + DURATION) % DURATION;
    const life = 1 + rand(seed, i, 4) * 0.8;
    if (ageSeconds > life) continue;
    const u = ageSeconds / life;
    const twinkle = Math.sin(Math.PI * u) * (0.6 + 0.4 * Math.sin(ageSeconds * 9 + rand(seed, i, 6) * TAU));
    const near = i % 2 === 1;
    out.push({
      i,
      u,
      near,
      twinkle,
      world: {
        x: head.x + randRange(seed, i, 8, -10, 10) + Math.sin(ageSeconds * 2 + rand(seed, i, 10) * TAU) * 2,
        y: head.y + (near ? 1 : -1) * randRange(seed, i, 12, 1.4, 4.2),
        z: head.z + randRange(seed, i, 14, -3, 7) + ageSeconds * randRange(seed, i, 16, 4, 10),
      },
    });
  }
  return out;
}

/** The slow breathing glow strength (0..1) of the head halo. */
export const breathAt = (t) => 0.5 + 0.5 * Math.sin((phaseTime(t) / DURATION) * TAU * 2);

// ---- drawing -------------------------------------------------------------------------------------

function drawZ(ctx, project, state, clock, head) {
  const p = project(state.world);
  if (state.popping) {
    // it pops into motes (upstream: 7 dots fly apart and a soft glow fades)
    const k = (state.u - 0.9) / 0.1;
    for (let j = 0; j < 7; j += 1) {
      const angle = (j / 7) * TAU + state.i;
      const distance = 3 + 6 * Math.sqrt(k);
      px(ctx, p.x + Math.cos(angle) * distance, p.y + Math.sin(angle) * distance * 0.8, j % 2 ? C[4] : C[5], 1.2 - k);
    }
    glowPx(ctx, p.x, p.y, 10, C[3], 0.25 * (1 - k));
    return;
  }
  // the dotted trail where it has been (same layer only)
  for (let j = 1; j <= 6; j += 1) {
    const uj = state.u - j * 0.025;
    if (uj < 0.05) continue;
    const q = zWorldAt(head, state.i, uj, clock);
    const qp = project(q);
    px(ctx, qp.x - 1, qp.y + 3 + state.size, C[3], (1 - j / 7) * 0.5 * state.opacity);
  }
  const rows = ZS[state.size];
  const size = rows.length;
  const cols = rows[0].length;
  const old = state.u > 0.78;
  const ramp = old ? [C[0], C[1], C[2], C[3]] : [C[1], C[2], C[3], C[4]];
  const X = Math.round(p.x - (cols - 1) / 2);
  const Y = Math.round(p.y - (size - 1) / 2);
  glowPx(ctx, p.x, p.y, 7 + state.size * 3, C[3], (old ? 0.12 : 0.24) * state.opacity);
  for (let row = 0; row < size; row += 1) {
    const line = rows[row];
    for (let col = 0; col < cols; col += 1) {
      if (line[col] !== "#") continue;
      const color = row < size * 0.22 ? ramp[3] : row < size * 0.6 ? ramp[2] : ramp[1];
      px(ctx, X + col, Y + row, color, state.opacity);
    }
  }
  // the white shine on the letter's shoulder (upstream `p.px(z.x - 2 - z.size, ...)`)
  px(ctx, Math.round(p.x - 2 - state.size * 0.8), Math.round(p.y - 2 - state.size * 0.6), C[5], state.opacity);
}

function drawMotes(ctx, project, motes, near) {
  for (const mote of motes) {
    if (mote.near !== near) continue;
    if (mote.twinkle < 0.15) continue;
    const p = project(mote.world);
    if (mote.twinkle > 0.7 && mote.i % 3 === 0) sparkle(ctx, p.x, p.y, 1, C[4], C[3], 0.4 * mote.twinkle);
    px(ctx, p.x, p.y, mote.twinkle > 0.6 ? C[5] : C[4], Math.min(1, mote.twinkle * 1.3));
  }
}

/** Layered drawing: the -1 halo/motes/letters behind the actor, the +1 ones in front of it. */
function drawLayer(ctx, project, states, motes, clock, head, near) {
  for (const state of states) {
    if (state.near !== near) continue;
    drawZ(ctx, project, state, clock, head);
  }
  drawMotes(ctx, project, motes, near);
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const frame = phaseFrame(t);
  const clock = frame / LOOP_FPS;
  const { feet, hit, head } = resolveWorlds(options, t);
  const states = zsAt(t, options);
  const motes = motesAt(t, options);
  const breath = breathAt(t);
  const groundPoint = { x: feet.x, y: feet.y };

  return [
    {
      // far layer: breathing halo + the letters/motes on the back side of the head
      id: "sleep-halo",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: -1,
      draw(ctx, project) {
        const hp = project(head);
        glowPx(ctx, hp.x, hp.y, 24, C[3], 0.1 + 0.1 * breath);
        glowPx(ctx, hp.x, hp.y, 10, C[4], 0.06 + 0.06 * breath);
        drawLayer(ctx, project, states, motes, clock, head, false);
      },
    },
    {
      // near layer: the letters/motes that drift in front of the head
      id: "sleep-zzz",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawLayer(ctx, project, states, motes, clock, head, true);
        const hp = project(head);
        // the slow dream light breathing over the face
        sparkle(ctx, hp.x, hp.y - 2, breath > 0.75 ? 2 : 1, C[5], C[4], 0.16 + 0.2 * breath);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx status/sleep, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ duration: DURATION, loopFps: LOOP_FPS, loopFrames: LOOP_FRAMES, letters: Z_COUNT, headLift: HEAD_LIFT, headRight: HEAD_RIGHT, riseZ: RISE_Z }),
  phaseFrame,
  phaseTime,
  zAgeOf,
  zSizeOf,
  zWorldAt,
  resolveWorlds,
  zsAt,
  motesAt,
  breathAt,
});