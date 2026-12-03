// Sample — pixelfx status/stunned, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/stunned.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the shaded icons / twinkles are adapted there from Sprite Fusion's
// heal, MIT). Beats kept, straight from the original description: "three spinning stars and two little birds circle
// the head on a tilted ring, ducking behind it and sweeping round in front, trailing glitter." 2 s loop, actor 2.
//
// Oblique rebuild:
//   * the ring is anchored on the target's *hit* anchor queried at loop-local time, lifted by one head height:
//     `center = resolveAnchor("target", "hit", loopTime) + (0, 0, HEAD_LIFT)`. Looping the effect therefore follows
//     the target's breathing chest exactly, and the ring sits on the head of the rendered character;
//   * the ring is a real tilted world circle (rx in world x, ry in ground depth, rz in height), so the oblique
//     projection squashes it for free. Icons on the far half (ground y behind the target) are handed to
//     `actor: "target", relativeOrder: -1` (drawn before the sprite, ducking behind the character), icons on the
//     near half to `+1` (drawn after, sweeping in front). Each icon changes layer twice per orbit;
//   * the star / bird sprites stay upright in design-canvas space (the project's rule for screen-facing glyphs), the
//     birds flip to face their direction of travel and flap at the upstream 8 Hz, and each star drags a glitter trail
//     along the ring with its own layer sign;
//   * the loop phase is quantized on an exact 120 Hz grid before any anchor query or drawing, so frameAt(t) is
//     strictly periodic across the 2 s seam (live anchors included) and jump-safe.

import { TAU, mixHex, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, pixel, projectWorld, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/stunned.js";

export const id = "stunned";
export const name = "眩晕星鸟";
export const referenceEffectId = "pixelfx:status/stunned";
export const duration = 2;
export const loop = true;
export const defaultSeed = 2;
export const description =
  "目标头顶命中挂点上方的一圈倾斜光环：三颗旋转星星 + 两只拍翅小鸟绕头飞行，远侧图标被角色头挡住（后层）、近侧横扫到脸前（前层），星星拖出金色碎屑；2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.08, label: "星环浮现" },
  { t: 0.5, label: "星星绕到角色身后" },
  { t: 0.95, label: "星鸟扫到面前" },
  { t: 1.4, label: "第二圈 / 小鸟拍翅" },
  { t: 1.85, label: "回到循环起点" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const DURATION = 2;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS);
const LOOP_ICONS = 5;
const TURNS = 2; // ring turns per loop (upstream)
const HEAD_LIFT = 7; // world units above the hit anchor — the top of the head
const RX = 12; // orbit radius, world x
const RY = 10; // orbit radius, ground depth
const RZ = 2.4; // orbit radius, height (the tilt that makes near icons sit lower on screen)
const FLAP_HZ = 8; // upstream bird wing beat

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

const TARGET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 13.2 }); // built-in scene target hit height

const STAR = Object.freeze(["#3a1e0c", "#8a4a12", "#d88a1c", "#f5c030", "#ffe36e", "#fff6c8", "#ffffff"]);
const BIRDS = Object.freeze(["#1a1422", "#6a7fae", "#b8c8e8", "#f4f8ff"]);
const BEAK = "#ffae35";
const STAR7 = Object.freeze(["...#...", "..###..", "#######", ".#####.", "..###..", ".##.##.", ".#...#."]);
const BIRD_UP = Object.freeze(["..w....", ".ww....", "..###..", ".#####.", "..###eb", "...#...", "......."]);
const BIRD_DOWN = Object.freeze([".......", "..###..", ".#####.", "..###eb", ".ww....", "..w....", "......."]);

/** The head anchor: hit hook at loop-local time lifted to head height. */
export function headAnchorAt(resolveAnchor, t) {
  const clock = phaseTime(t); // loop-local seconds on the 120 Hz grid
  const phase = clock / DURATION; // 0..1 loop fraction
  const hit = anchorOf(resolveAnchor, "target", "hit", clock, TARGET_FALLBACK);
  return { clock, phase, hit, center: { x: hit.x, y: hit.y, z: hit.z + HEAD_LIFT } };
}

/** One icon on the ring at angle theta (world position + the layer sign it belongs to). */
export function orbitPoint(center, theta) {
  const sin = Math.sin(theta);
  return {
    theta,
    near: sin >= 0, // ground y in front of the target => drawn after the sprite
    depth: 0.5 + 0.5 * sin,
    world: {
      x: center.x + Math.cos(theta) * RX,
      y: center.y + sin * RY,
      z: center.z + sin * RZ,
    },
  };
}

/** The five ring icons at time t (3 stars on even slots, 2 birds between them), layer split included. */
export function orbitAt(resolveAnchor, t) {
  const { clock, phase, hit, center } = headAnchorAt(resolveAnchor, t);
  const icons = [];
  for (let i = 0; i < LOOP_ICONS; i += 1) {
    const theta = TAU * (TURNS * phase + i / LOOP_ICONS);
    const point = orbitPoint(center, theta);
    const flapIndex = Math.floor(clock * FLAP_HZ + i * 0.5);
    icons.push({
      i,
      kind: i % 2 === 1 ? "bird" : "star",
      theta,
      near: point.near,
      layer: point.near ? 1 : -1,
      depth: point.depth,
      world: point.world,
      flapUp: ((flapIndex % 2) + 2) % 2 === 0,
    });
  }
  return { clock, phase, hit, center, icons, heightOffset: HEAD_LIFT, rx: RX, ry: RY, rz: RZ };
}

const iconPoint = (project, icon) => projectWorld(project, icon.world);

// ---- drawing: the icons ---------------------------------------------------------------------------
function drawStar(ctx, project, icon, front) {
  const p = iconPoint(project, icon);
  const X = Math.round(p.x);
  const Y = Math.round(p.y) - 1;
  // a soft aura first, so the far stars still read behind the head
  glowPx(ctx, X, Y, 9, STAR[4], (0.18 + 0.24 * icon.depth) * (front ? 1 : 0.55));
  glowPx(ctx, X, Y, 4, STAR[5], 0.22 * icon.depth);
  for (let row = 0; row < 7; row += 1) {
    const line = STAR7[row];
    for (let col = 0; col < 7; col += 1) {
      if (line[col] !== "#") continue;
      let color;
      if (row === 3 && col === 3) color = "#ffffff";
      else if (row <= 1) color = STAR[6];
      else if (row >= 4) color = STAR[3];
      else color = STAR[4];
      style(ctx, color, front ? 1 : 0.72);
      ctx.fillRect(X + col - 3, Y + row - 3, 1, 1);
    }
  }
  // the spinning star glints on alternate beats
  const tw = Math.sin(icon.theta * 2 + icon.i * 1.7);
  if (front && tw > 0.5) sparkle(ctx, X, Y, 1 + Math.round(2 * tw), STAR[6], STAR[3], 0.5 * tw);
  // a flare as it sweeps past the front, nearest the eye (upstream)
  if (front) {
    const d = Math.atan2(Math.sin(icon.theta - Math.PI / 2), Math.cos(icon.theta - Math.PI / 2));
    const fr = Math.exp(-((d / 0.32) ** 2));
    if (fr > 0.08) {
      glowPx(ctx, X, Y, 9 * fr, STAR[4], 0.5 * fr);
      sparkle(ctx, X, Y, 2 + Math.round(2 * fr), "#ffffff", STAR[5], 0.75 * fr);
    }
  }
}

/** The glitter a star leaves along the ring behind it (each dot stays on its own layer side). */
function drawTrail(ctx, project, centerWorld, icon, front) {
  for (let k = 1; k <= 10; k += 1) {
    const point = orbitPoint(centerWorld, icon.theta - k * 0.085);
    if (point.near !== front) continue;
    const p = projectWorld(project, point.world);
    const color = k < 4 ? STAR[6] : k < 8 ? STAR[5] : STAR[4];
    style(ctx, front ? color : mixHex(color, BIRDS[0], 0.35), (k < 10 ? 0.9 - k * 0.06 : 0.2) * (front ? 1 : 0.55));
    pixel(ctx, p.x, p.y);
    if (front && k < 5) glowPx(ctx, p.x, p.y, 3, STAR[4], 0.18 * (1 - k / 6));
  }
}

function drawBird(ctx, project, icon, front, t) {
  const p = iconPoint(project, icon);
  const bob = Math.round(Math.sin((t / DURATION) * TAU * 4 + icon.i) * 0.7);
  const X = Math.round(p.x);
  const Y = Math.round(p.y) - 3 + bob;
  const rows = icon.flapUp ? BIRD_UP : BIRD_DOWN;
  const dim = (color) => (front ? color : mixHex(color, BIRDS[0], 0.4));
  const wing = dim(BIRDS[1]);
  const body = dim(BIRDS[0]);
  const lit = dim(BIRDS[2]);
  const beak = dim(BEAK);
  for (let row = 0; row < 7; row += 1) {
    const line = rows[row];
    for (let col = 0; col < 7; col += 1) {
      const ch = line[col];
      if (ch === ".") continue;
      const dx = front ? col - 3 : 3 - col; // near-side birds face their direction of travel
      let color;
      if (ch === "w") color = wing;
      else if (ch === "b") color = beak;
      else if (ch === "e") color = "#f4f8ff";
      else color = row <= 2 ? lit : body;
      style(ctx, color, front ? 1 : 0.78);
      ctx.fillRect(X + dx, Y + row - 3, 1, 1);
    }
  }
  glowPx(ctx, X, Y + 1, 4, STAR[4], 0.14 * (front ? 1 : 0.5));
}

// ---- drawing: layer groups -------------------------------------------------------------------------
function drawLayer(ctx, project, t, centerWorld, icons, front, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const icon of icons) {
    if ((icon.layer > 0) !== front) continue;
    if (icon.kind === "star") drawTrail(ctx, project, centerWorld, icon, front);
    if (icon.kind === "bird") drawBird(ctx, project, icon, front, t);
    else drawStar(ctx, project, icon, front);
  }
  // little twinkles popping round the ring (front only, like the original)
  if (front) {
    for (let i = 0; i < 10; i += 1) {
      const t0 = (i / 10) * DURATION;
      const life = 0.25 + rand(S, i, 61) * 0.25;
      const age = ((((t - t0) % DURATION) + DURATION) % DURATION);
      if (age > life) continue;
      const u = age / life;
      const th = rand(S, i, 62) * TAU;
      const cp = projectWorld(project, centerWorld);
      const x = cp.x + Math.cos(th) * RX * randRange(S, i, 63, 0.45, 0.95);
      const y = cp.y + Math.sin(th) * 7 - randRange(S, i, 64, 0, 9);
      const k = Math.sin(Math.PI * u);
      const arm = Math.round(randRange(S, i, 65, 1, 2.6) * k);
      if (arm < 1) px(ctx, x, y, STAR[6], k);
      sparkle(ctx, x, y, arm, STAR[5], STAR[4], 0.45 * k);
    }
    // the warm daze glow around the head
    const cp = projectWorld(project, centerWorld);
    glowPx(ctx, cp.x, cp.y, 24, STAR[4], 0.12);
  }
}

// ---- sample contract -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const orbit = orbitAt(resolveAnchor, t);
  const clock = orbit.clock;
  const groundPoint = { x: orbit.center.x, y: orbit.center.y };
  const items = [
    {
      // far half of the ring: drawn before the target sprite, so the head really occludes it
      id: "stunned-back",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: -1,
      orbitCenter: { ...orbit.center },
      orbitHeight: HEAD_LIFT,
      draw(ctx, project) {
        drawLayer(ctx, project, clock, orbit.center, orbit.icons, false, seed);
      },
    },
    {
      // near half: drawn after the target sprite, sweeping in front of the face
      id: "stunned-front",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: 1,
      orbitCenter: { ...orbit.center },
      orbitHeight: HEAD_LIFT,
      draw(ctx, project) {
        drawLayer(ctx, project, clock, orbit.center, orbit.icons, true, seed);
      },
    },
  ];
  return items;
}

/** Side-view original player (vendored pixelfx stunned, MIT) for the horizontal reference canvas. */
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
    duration: DURATION,
    loopFps: LOOP_FPS,
    loopFrames: LOOP_FRAMES,
    icons: LOOP_ICONS,
    turns: TURNS,
    headLift: HEAD_LIFT,
    rx: RX,
    ry: RY,
    rz: RZ,
    flapHz: FLAP_HZ,
  }),
  phaseTime,
  headAnchorAt,
  orbitPoint,
  orbitAt,
  iconKinds() {
    return Array.from({ length: LOOP_ICONS }, (_, i) => (i % 2 === 1 ? "bird" : "star"));
  },
});