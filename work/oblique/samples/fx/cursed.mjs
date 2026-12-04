// Sample — pixelfx status/cursed, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/cursed.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; its soft lit smoke puffs and shaded skull are adapted there from
// Sprite Fusion's poison, MIT). 2.4 s loop, actor 2. Beats kept: violet smoke rises off the body in winding trails,
// a dark stain creeps up from the feet with a glowing edge, the eyes burn, and a skull glitches in overhead
// (upstream timeline: IN 0.5, HOLD 0.75, OUT 1.85, GONE 2.1). Upstream also burns the pawn's 1x1 px eyes; on the
// 20 px tall oblique pawn they are not readable, so the "hexed" read is carried by the stain + skull + runes.
//
// Oblique rebuild:
//   * the stain is painted over the host's own `characterPixels("target", loopLocalTime)` silhouette: the tide line
//     is a per-column wall that creeps up from the feet, the drowned body pixels are mixed towards the violet ramp
//     and the front line burns — this is a C6-grade body treatment carried by an actor-relative +1 item;
//   * smoke trails alternate between a -1 item (drawn before the sprite) and the +1 item (drawn after it), and four
//     dark sigils orbit the chest on a tilted world ring split by depth the same way;
//   * the skull hangs above the target's `hit` anchor, bobbing, with the upstream row-tear glitch and scanlines;
//   * the floor stain pool is a world-space ground item anchored on the feet;
//   * the loop phase is quantized on a 120 Hz grid before any anchor/pixel query, so `frameAt(t)` is strictly
//     periodic across the 2.4 s seam and jump-safe.

import { TAU, clamp, luma, mixHex, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, glowPx, groundDisc, groundRing, linePx, pixel, projectWorld, px, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/cursed.js";

export const id = "cursed";
export const name = "诅咒状态";
export const referenceEffectId = "pixelfx:status/cursed";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 9;
export const description =
  "贴身诅咒状态：暗紫色污渍从脚下向上爬满身体、边缘发亮，四条紫烟贴身在前后层间升腾；胸口一圈暗色符文按 depth 绕身，头顶骷髅带行撕裂故障浮现（0.5s 进、2.1s 出），脚下暗影池发光；2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "污渍从脚下蔓延 / 紫烟升起" },
  { t: 0.62, label: "骷髅故障浮现" },
  { t: 1.2, label: "污渍爬到最高 / 符文绕身" },
  { t: 1.85, label: "潮水回落 / 骷髅开始消散" },
  { t: 2.22, label: "骷髅消失（回到循环起点）" },
]);

// ---- loop phase grid ------------------------------------------------------------------------------
const DURATION = 2.4;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS);
const IN = 0.5; // upstream skull timeline
const HOLD = 0.75;
const OUT = 1.85;
const GONE = 2.1;
const SKULL_LIFT = 23; // world units above the hit anchor: above the pawn's head
const RUNE_RX = 9; // rune orbit radius, world x
const RUNE_RY = 8; // orbit radius, ground depth
const RUNE_RZ = 2; // orbit tilt
const RUNE_LIFT = 1; // above the hit anchor
const TRAIL_LIFE = 1.6; // upstream smoke trail life

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

const mod = (value, span) => ((value % span) + span) % span;

// Fallbacks so frameAt stays drawable when called outside a scene host (tests, preview boot).
const FALLBACK_FEET = Object.freeze({ x: 82, y: -30, z: 0 });
const FALLBACK_HIT = Object.freeze({ x: 82, y: -30, z: 13.2 });

// Fixed oblique camera (BATCH1-CONTRACT §5), only for the debug/telemetry hooks (draw() uses the host projection).
const PROJECTION = Object.freeze({ originX: 160, originY: 112, depthY: 0.55, heightZ: 0.85 });
const screenOf = (world) => ({
  x: PROJECTION.originX + world.x,
  y: PROJECTION.originY + world.y * PROJECTION.depthY - (world.z ?? 0) * PROJECTION.heightZ,
});

const RAMP = Object.freeze(["#0c0612", "#1f0f2e", "#3a1a55", "#5e2a85", "#8a3fc0", "#b86ef0", "#e0b0ff", "#ffffff"]);
const SKULL = Object.freeze([
  "...#####...",
  ".#########.",
  "###########",
  "##eee#eee##",
  "##eEe#eEe##",
  "##eee#eee##",
  "#####.#####",
  ".####.####.",
  "..#######..",
  "..#.#.#.#..",
  "...#####...",
]);

/** The skull's state at loop-local time: presence, glitch strength, screen row-tear frame, bob. */
export function skullAt(t, options = {}) {
  const phase = phaseTime(t);
  const hit = anchorOf(options.resolveAnchor, "target", "hit", phase, FALLBACK_HIT);
  const world = { x: hit.x, y: hit.y, z: hit.z + SKULL_LIFT };
  let glitch = 0;
  if (phase >= IN && phase < GONE) {
    if (phase < HOLD) glitch = 1 - (phase - IN) / (HOLD - IN);
    else if (phase > OUT) glitch = (phase - OUT) / (GONE - OUT);
  }
  const f = Math.floor(phase * 30);
  const on = glitch < 0.15 || rand(f, 3) > glitch * 0.6;
  return {
    phase,
    world,
    screen: screenOf(world),
    glitch,
    f,
    on,
    visible: phase >= IN && phase < GONE && on,
    bob: Math.sin((phase / DURATION) * TAU * 2) * 1.2,
  };
}

/** How high the stain has crept at loop-local time (upstream tide) and its per-column reach. */
export const tideAt = (t) => 0.3 + 0.12 * Math.sin((phaseTime(t) / DURATION) * TAU);
export function reachAt(column, t, seed = defaultSeed) {
  const phase = phaseTime(t);
  const phaseT = phase / DURATION;
  const noise =
    Math.sin(column * 0.37 + phaseT * TAU * 1.5 + rand(seed, column, 3) * TAU) +
    0.5 * Math.sin(column * 0.83 - phaseT * TAU * 3 + rand(seed, column, 4) * TAU);
  return tideAt(phase) + 0.09 * noise;
}

/** The target's visible body pixels at loop-local time, or null on a host without the capability. */
function bodyOf(options, phase) {
  if (typeof options.characterPixels !== "function") return null;
  try {
    const snapshot = options.characterPixels("target", phase);
    return snapshot && Array.isArray(snapshot.pixels) && snapshot.pixels.length ? snapshot : null;
  } catch {
    return null;
  }
}

/**
 * The body stain at loop-local time: one entry per drown body pixel with its painted colour, plus the burning tide
 * line. `up` runs 0 at the crown to 1 at the feet, exactly like the upstream `up = 1 - (my + 0.5) / h`.
 */
export function stainAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const snapshot = bodyOf(options, phase);
  const tide = tideAt(phase);
  if (!snapshot) return { source: "fallback", phase, tide, pixels: [], line: [] };
  const { minY, height } = snapshot.bounds;
  const pixels = [];
  const line = [];
  for (const point of snapshot.pixels) {
    const up = 1 - (point.y - minY + 0.5) / height;
    const reach = reachAt(point.x, phase, seed);
    if (up > reach + 0.035) continue;
    let color;
    let edge = false;
    if (up > reach - 0.02) {
      color = RAMP[6];
      edge = true;
    } else if (up > reach - 0.06) {
      color = RAMP[4];
      edge = true;
    } else {
      color = mixHex(RAMP[1], RAMP[3], clamp(luma(point.color) * 1.6));
    }
    pixels.push({ x: point.x, y: point.y, up, reach, edge, color });
    if (edge) line.push({ x: point.x, y: point.y });
  }
  return { source: "characterPixels", phase, tide, pixels, line };
}

/**
 * The four smoke trails (two behind the body, two in front) and their live puffs at loop-local time. Spots are
 * sampled off the body silhouette; each trail is a ribbon of soft puffs winding up and cooling, born on a closed
 * loop stagger so a jump lands on the same frame.
 */
export function trailsAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const snapshot = bodyOf(options, phase);
  const feet = anchorOf(options.resolveAnchor, "target", "feet", phase, FALLBACK_FEET);
  const foot = screenOf(feet);
  const defs = [
    [0.12, -1],
    [0.1, 1],
    [0.5, -1],
    [0.48, 1],
  ];
  const spots = defs.map(([q, side]) => {
    if (snapshot && snapshot.bounds) {
      const { minX, maxX, minY, height } = snapshot.bounds;
      const row = Math.round(minY + height * q);
      let best = null;
      for (const point of snapshot.pixels) {
        if (point.y !== row) continue;
        if (!best || (side < 0 ? point.x < best.x : point.x > best.x)) best = point;
      }
      if (best) return { x: side < 0 ? best.x : best.x + 1, y: best.y, side };
    }
    return { x: foot.x + side * 5, y: foot.y - 20 + q * 20, side };
  });
  const trails = [];
  spots.forEach((spot, j) => {
    const puffs = [];
    const n = 8;
    for (let i = n - 1; i >= 0; i -= 1) {
      const age = mod(phase - (i / n) * DURATION - j * 0.37, DURATION);
      const u = age / TRAIL_LIFE;
      if (u >= 1) continue;
      const tb = phase - age;
      const sway = Math.sin((tb / DURATION) * TAU * 2 + j * 1.7) * 2.4 * Math.min(1, u * 1.6);
      const x = spot.x + spot.side * u * 4 + sway + (rand(seed, i, 71) - 0.5) * 1.6 * u;
      const y = spot.y - age * 19 - 5 * u * u;
      const radius = (1.1 + 2.6 * (1 - Math.pow(1 - u, 3))) * (0.75 + 0.5 * rand(seed, i, 72));
      const k = smooth(0, 0.12, u) * (1 - smooth(0.45, 1, u));
      const color = mixHex(rand(seed, i, 70) < 0.5 ? RAMP[4] : mixHex(RAMP[4], RAMP[3], 0.4), RAMP[1], u * 0.85);
      puffs.push({ i, age, u, x, y, radius, k, color });
    }
    trails.push({ j, front: j % 2 === 1, spot, puffs });
  });
  return { phase, seed, trails };
}

/** The four dark sigils orbiting the chest: tilted world ring, layer sign by ground depth. */
export function runesAt(t, options = {}) {
  const phase = phaseTime(t);
  const hit = anchorOf(options.resolveAnchor, "target", "hit", phase, FALLBACK_HIT);
  const centre = { x: hit.x, y: hit.y, z: hit.z + RUNE_LIFT };
  const runes = [];
  for (let i = 0; i < 4; i += 1) {
    const theta = TAU * ((phase / DURATION) * 2 + i / 4);
    const sin = Math.sin(theta);
    runes.push({
      i,
      theta,
      near: sin >= 0,
      layer: sin >= 0 ? 1 : -1,
      depth: 0.5 + 0.5 * sin,
      world: { x: centre.x + Math.cos(theta) * RUNE_RX, y: centre.y + sin * RUNE_RY, z: centre.z - sin * RUNE_RZ },
    });
  }
  return { phase, centre, runes };
}

// ---- drawing --------------------------------------------------------------------------------------
function drawRune(ctx, x, y, front) {
  const alpha = front ? 1 : 0.7;
  px(ctx, x, y - 1, RAMP[5], alpha);
  px(ctx, x - 1, y, RAMP[4], alpha);
  px(ctx, x + 1, y, RAMP[4], alpha);
  px(ctx, x, y + 1, RAMP[3], alpha);
  px(ctx, x, y, front ? RAMP[7] : RAMP[4], alpha);
  glowPx(ctx, x, y, 3, RAMP[3], front ? 0.3 : 0.18);
}

function drawTrails(ctx, trails, front) {
  for (const trail of trails) {
    if (trail.front !== front) continue;
    for (const puff of trail.puffs) {
      const alpha = puff.k * (front ? 0.8 : 1);
      disc(ctx, puff.x, puff.y, puff.radius * 1.05, puff.color, alpha * 0.28);
      disc(ctx, puff.x + puff.radius * 0.05, puff.y + puff.radius * 0.08, puff.radius * 0.72, puff.color, alpha * 0.45);
      disc(ctx, puff.x - puff.radius * 0.2, puff.y - puff.radius * 0.28, puff.radius * 0.42, mixHex(puff.color, RAMP[6], 0.3), alpha * 0.4);
      if (puff.u < 0.6) glowPx(ctx, puff.x, puff.y, puff.radius * 1.5, RAMP[4], alpha * 0.1 * (1 - puff.u));
    }
  }
}

function drawSkull(ctx, project, skull, seed) {
  if (!skull.visible) return;
  const p = projectWorld(project, skull.world);
  const X = Math.round(p.x);
  const Y = Math.round(p.y + skull.bob);
  const glitch = skull.glitch;
  const f = skull.f;
  // glitch ghosts, then the real skull (upstream: two torn copies while it fades in/out)
  if (glitch > 0) {
    drawSkullGlyph(ctx, X - 2, Y, glitch, f, [null, RAMP[2], RAMP[2], RAMP[3]], 0.7 * glitch);
    drawSkullGlyph(ctx, X + 2, Y, glitch, f, [null, RAMP[6], RAMP[6], RAMP[6]], 0.5 * glitch);
  }
  drawSkullGlyph(ctx, X, Y, glitch, f, [RAMP[0], RAMP[4], RAMP[6], RAMP[7]], 1);
  glowPx(ctx, X - 3, Y - 1, 4, RAMP[5], 0.5);
  glowPx(ctx, X + 3, Y - 1, 4, RAMP[5], 0.5);
  glowPx(ctx, X, Y, 14, RAMP[4], 0.2 + 0.28 * glitch);
  // scanlines fizzing as it comes and goes
  if (glitch > 0.1) {
    for (let k = 0; k < 3; k += 1) {
      const ly = Y - 5 + Math.floor(rand(f, k, 11) * 11);
      const lx = Math.round((rand(f, k, 12) - 0.5) * 10);
      const length = 3 + Math.floor(rand(f, k, 13) * 8);
      linePx(ctx, lx - length / 2, ly, lx + length / 2, ly, k % 2 ? RAMP[6] : RAMP[4], glitch);
    }
  }
}

/** Shaded skull glyph with the upstream horizontal row tears. */
function drawSkullGlyph(ctx, cx, cy, glitch, f, palette, alpha) {
  const h = SKULL.length;
  const w = SKULL[0].length;
  const X = Math.round(cx);
  const Y = Math.round(cy);
  const filled = (dx, dy) => {
    const row = SKULL[dy];
    return !!row && row[dx] !== "." && row[dx] !== undefined;
  };
  const shiftOf = (row) =>
    glitch > 0 && rand(f, row >> 1, 7) < glitch * 0.8 ? Math.round((rand(f, row, 9) - 0.5) * 6 * glitch) : 0;
  for (let dy = -1; dy <= h; dy += 1) {
    const shift = shiftOf(Math.max(0, Math.min(h - 1, dy)));
    for (let dx = -1; dx <= w; dx += 1) {
      const ch = SKULL[dy]?.[dx] ?? ".";
      if (ch !== "." && ch !== undefined) {
        const top = !filled(dx, dy - 1);
        const left = !filled(dx - 1, dy);
        const bottom = !filled(dx, dy + 1);
        const right = !filled(dx + 1, dy);
        let color;
        if (ch === "e") color = palette[0];
        else if (ch === "E") color = palette[3];
        else if (top || left) color = palette[3];
        else if (bottom || right) color = palette[1];
        else color = palette[2];
        px(ctx, X + dx - 5 + shift, Y + dy - 5, color, alpha);
      } else if (
        palette[0] &&
        (filled(dx - 1, dy) || filled(dx + 1, dy) || filled(dx, dy - 1) || filled(dx, dy + 1))
      ) {
        px(ctx, X + dx - 5 + shift, Y + dy - 5, palette[0], alpha);
      }
    }
  }
}

function drawStain(ctx, stain) {
  for (const point of stain.pixels) px(ctx, point.x, point.y, point.color);
  // the tide line burns
  for (const point of stain.line) glowPx(ctx, point.x, point.y, 3, RAMP[5], 0.16);
}

function drawPool(ctx, project, phase, seed, feet) {
  const tide = tideAt(phase);
  groundDisc(ctx, project, feet, 8.5, {
    step: 2,
    z: 0.15,
    alphaAt: (u) => 0.5 * (1 - u * 0.6),
    colorAt: (u, wx) => (rand(seed, Math.round(wx), Math.round(wx * 0.5), 31) > 0.2 ? RAMP[2] : RAMP[1]),
  });
  groundRing(ctx, project, feet, { radius: 8 + 1.5 * Math.sin((phase / DURATION) * TAU), z: 0.2, color: RAMP[4], alpha: 0.4 });
  groundRing(ctx, project, feet, { radius: 5.5, z: 0.2, color: RAMP[3], alpha: 0.3 });
  const p = projectWorld(project, feet);
  glowPx(ctx, p.x, p.y, 16, RAMP[3], 0.16 + 0.1 * tide);
}

// ---- sample contract -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const feet = anchorOf(options.resolveAnchor, "target", "feet", phase, FALLBACK_FEET);
  const hit = anchorOf(options.resolveAnchor, "target", "hit", phase, FALLBACK_HIT);
  const snapshot = bodyOf(options, phase);
  const skull = skullAt(phase, options);
  const stain = stainAt(phase, options);
  const trails = trailsAt(phase, options);
  const runes = runesAt(phase, options);
  const data = { phase, seed, feet, hit, snapshot, skull, stain, trails, runes };
  const groundPoint = { x: feet.x, y: feet.y };
  return [
    {
      id: "cursed-pool",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawPool(ctx, project, phase, seed, feet);
      },
    },
    {
      // far side: two smoke trails and the far runes are drawn before the target sprite
      id: "cursed-back",
      layer: "world",
      actor: "target",
      relativeOrder: -1,
      draw(ctx) {
        const centre = screenOf({ x: hit.x, y: hit.y, z: hit.z + RUNE_LIFT });
        glowPx(ctx, centre.x, centre.y, 16, RAMP[3], 0.12);
        drawTrails(ctx, trails.trails, false);
        for (const rune of runes.runes) {
          if (rune.layer > 0) continue;
          const p = screenOf(rune.world);
          drawRune(ctx, p.x, p.y, false);
        }
      },
    },
    {
      // near side: the body stain, the near smoke/runes and the skull all cover the sprite
      id: "cursed-front",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawStain(ctx, stain);
        drawTrails(ctx, trails.trails, true);
        for (const rune of runes.runes) {
          if (rune.layer < 0) continue;
          const p = screenOf(rune.world);
          drawRune(ctx, p.x, p.y, true);
        }
        drawSkull(ctx, project, skull, seed);
        glowPx(ctx, screenOf({ x: hit.x, y: hit.y, z: hit.z + 4 }).x, screenOf({ x: hit.x, y: hit.y, z: hit.z + 4 }).y, 22, RAMP[3], 0.1);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx cursed, MIT) for the horizontal reference canvas. */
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
    skullIn: IN,
    skullHold: HOLD,
    skullOut: OUT,
    skullGone: GONE,
    skullLift: SKULL_LIFT,
    trailLife: TRAIL_LIFE,
    runeRx: RUNE_RX,
    runeRy: RUNE_RY,
    runeRz: RUNE_RZ,
  }),
  phaseTime,
  skullAt,
  tideAt,
  reachAt,
  stainAt,
  trailsAt,
  runesAt,
  screenOf,
});