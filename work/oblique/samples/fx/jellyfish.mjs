// Sample — pixelfx critters/jellyfish, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/critters/jellyfish.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a see-through jellyfish pulses twice per loop
// (the bell squeezes to shove it up, then relaxes as it sinks), frilled oral arms and nine long tentacles
// trail behind every thrust with a delayed wave running down them, a glow burns inside the bell, plankton
// specks drift and bubbles wobble up past it. 3.2 s loop.
//
// Oblique rebuild (NEW-1 underwater volume):
//   * the bell is an upright design-canvas sprite drawn at project({x, y, z}) — the same squeeze/lift curve
//     as the upstream `squeeze()` / `lift()` drives width, height and the world swim height z;
//   * the oral arms and tentacles are real world-space strands: every joint is a world point hanging below
//     the bell, sampled with a lag, so they trail and billow in the oblique water column instead of in
//     screen space; they are clipped to the water body through ctx.waterAt (local fallback for old hosts);
//   * the whole animal drifts on a slow Lissajous over the seabed, which is also its depth-sort anchor: the
//     bell/strand items carry the bell's ground-contact (x, y), so the jellyfish passes behind and in front
//     of the pillar/actors as it drifts; z is visual height only;
//   * loop phase is quantized on a 240 Hz grid, so hash(t) === hash(t + duration) === hash(t + 2*duration).
//
// The jellyfish is ambient: it does not query resolveAnchor and does not depend on the caster facing.

import { TAU, clamp, ease, lerp, rand, sanitizeSeed, seg } from "../lib/math.mjs";
import { ellipseFill, glowPx, linePx, projectWorld, px } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/critters/jellyfish.js";

export const id = "jellyfish";
export const name = "水母";
export const referenceEffectId = "pixelfx:critters/jellyfish";
export const duration = 3.2;
export const loop = true;
export const defaultSeed = 1;
export const description =
  "水母每循环两次收伞上浮、放松下沉：伞盖按上游 squeeze/lift 曲线挤压变形并透出内部辉光，四条褶边口腕与九条长触手在世界空间下垂拖曳、随延迟波摆动，浮游生物与气泡缓缓上浮；整体在海底缓慢漂移，按地面接触点与石柱/角色前后排序，3.2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "第一次收伞上浮" },
  { t: 0.8, label: "伞盖放松、触手拖尾下沉" },
  { t: 1.6, label: "第二次收伞（循环中点）" },
  { t: 2.4, label: "触手/口腕波动展开" },
  { t: 3.05, label: "回到循环起点" },
]);

// ---- underwater scene descriptor (NEW-1) ----------------------------------------------------------
/** Same whole-seabed water volume as the fish school (shared underwater world). */
export const WATER = Object.freeze({
  volume: Object.freeze({ x0: -150, y0: -120, x1: 150, y1: 120, z0: 0, z1: 70 }),
  surfaceZ: 70,
  tint: "#2f7f9f",
  caustics: true,
  bubbles: true,
});
export const scene = Object.freeze({ water: WATER, poseClock: true });
const VOLUME = WATER.volume;

/** Local fallback water query (same contract as the host-injected ctx.waterAt) for older hosts. */
export function waterAt(point) {
  if (!point || typeof point !== "object" || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new TypeError("jellyfish waterAt: world point must be {x,y,z}");
  }
  const z = Number.isFinite(point.z) ? point.z : 0;
  const inside =
    point.x >= VOLUME.x0 && point.x <= VOLUME.x1 && point.y >= VOLUME.y0 && point.y <= VOLUME.y1 && z >= VOLUME.z0 && z <= WATER.surfaceZ;
  return { inside, depth: Math.max(0, WATER.surfaceZ - z), surfaceDistance: Math.abs(z - WATER.surfaceZ) };
}

/** Documented out-of-volume fallback: clamp a world point back inside the water body. */
export function constrainToWater(point) {
  const z = Number.isFinite(point?.z) ? point.z : 0;
  const clamp1 = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);
  return {
    x: clamp1(Number.isFinite(point?.x) ? point.x : 0, VOLUME.x0 + 1e-6, VOLUME.x1 - 1e-6),
    y: clamp1(Number.isFinite(point?.y) ? point.y : 0, VOLUME.y0 + 1e-6, VOLUME.y1 - 1e-6),
    z: clamp1(z, VOLUME.z0 + 1e-6, WATER.surfaceZ - 1e-6),
  };
}

// ---- timeline / phase grid ------------------------------------------------------------------------
const DURATION = 3.2;
const LOOP_FPS = 240;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS); // 768
const BEAT = DURATION / 2; // upstream: two pulses per loop

/** Loop-local time: wraps into [0, duration) and snaps onto the 240 Hz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  // +1e-6 帧的 snep：同一相位在 t / t+duration / t+2*duration 上因浮点噪声落在 0.5 帧边界时仍量化到同一帧。
  const frame = Math.round(wrapped * LOOP_FPS + 1e-6) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

// ---- upstream pulse curves (verbatim from the vendored source) ------------------------------------
/** The bell's squeeze: 1 squeezed, below 0 flared out past rest (upstream `squeeze`). */
export function squeeze(u) {
  if (u < 0.16) return ease.outCubic(u / 0.16);
  if (u < 0.22) return 1;
  if (u < 0.72) return lerp(1, -0.14, ease.inOutCubic((u - 0.22) / 0.5));
  return lerp(-0.14, 0, ease.inOutCubic((u - 0.72) / 0.28));
}
/** Height through one beat: the thrust carries it up 6 units, then it sinks back (upstream `lift`). */
export function lift(u) {
  return u < 0.42 ? -6 * ease.outCubic(seg(u, 0.04, 0.42)) : -6 + 6 * ease.inOutCubic((u - 0.42) / 0.58);
}

// ---- geometry: drift + bell -----------------------------------------------------------------------
const HOME = Object.freeze({ x: -16, y: 2 });
const BELL_REST_Z = 30; // world height of the bell rim at rest
const RISE = 13; // world units the thrust lifts the bell
const DRIFT_X = 24;
const DRIFT_Y = 13;
const W0 = 21; // design px: bell rest width
const H0 = 13; // design px: bell rest height
const TENTACLES = 9;
const ARMS = 4;
const SPECKS = 16;
const BUBBLES = 7;

const TAU_D = TAU / DURATION;

/** Complete jellyfish state at loop-local time `clock` (single source of truth for frame + tests). */
export function jellyAt(rawClock) {
  // Lagged strand samples query jellyAt(clock - lag), which is negative just after the loop wrap; wrap it
  // back into [0, DURATION) first, otherwise `clock % BEAT` is negative and the squeeze/lift state (and the
  // strand span) jumps at the seam.
  const clock = ((rawClock % DURATION) + DURATION) % DURATION;
  const a = clock * TAU_D;
  const u = (clock % BEAT) / BEAT;
  const c = squeeze(u);
  const spring = bellLift(u);
  const x = HOME.x + DRIFT_X * Math.sin(a);
  const y = HOME.y + DRIFT_Y * Math.sin(2 * a + 0.7);
  const z = clamp(BELL_REST_Z + RISE * spring + 2.5 * Math.sin(2 * a), VOLUME.z0 + 6, WATER.surfaceZ - 8);
  const W = W0 * (1 - 0.3 * c);
  const H = H0 * (1 + 0.24 * c);
  return {
    clock,
    phase: clock / DURATION,
    beat: clock < BEAT ? 0 : 1,
    u,
    squeeze: c,
    spring,
    drift: { x, y },
    world: { x, y, z },
    bell: { x, y, z, c, W, H },
  };
}

/** 0..1 lift fraction (upstream `lift` returns -6..0; normalise so 0 = rest, 1 = top of the thrust). */
function bellLift(u) {
  return -lift(u) / 6;
}

/** The bell's half-width `h` design px above its rim (upstream `halfW`). */
function halfW(h, B) {
  if (h > B.H) return -1;
  let hw = (B.W / 2) * Math.sqrt(Math.max(0, 1 - (Math.max(0, h) / B.H) ** 2));
  if (h < B.H * 0.3) hw -= B.c * 2.4 * (1 - h / (B.H * 0.3));
  return hw;
}
/** The margin hangs in little scallops (upstream `scallop`). */
const scallop = (dx, B) => 1.1 * Math.max(0, Math.sin((dx / (B.W / 2)) * Math.PI * 4 + Math.PI / 2));

/** Design-space curtain point of one strand joint at lag `age`: lateral offset + world z drop. */
export function strandPoint(clock, lateral, drop, wave, pull) {
  const past = jellyAt(clock);
  const B = past.bell;
  const sway = Math.sin(TAU_D * clock * 2 - drop * 0.11 + wave) * (0.3 + drop * 0.065);
  const x = B.x + lateral * (0.55 + 0.65 * (1 - clamp(B.c))) + sway + lateral * drop * (0.009 * (1 - clamp(B.c)) - 0.005 * pull * B.c);
  // Depth sway: integer turns per loop (1) so world y / projected depth closes at the seam.
  const y = past.world.y + 0.4 + Math.sin(TAU_D * clock * 1 + lateral) * 0.4;
  const z = past.world.z - drop * 0.42;
  return { x, y, z };
}

// ---- palettes (upstream ramps, verbatim) ----------------------------------------------------------
const PURPLE = Object.freeze(["#140b2b", "#2a1650", "#4b2386", "#7a3cb8", "#b066e0", "#e09cf5", "#ffd6ff", "#ffffff"]);
const GLOW = Object.freeze(["#0b3550", "#1f7fa8", "#4fd2e8", "#b8fbff"]);

// ---- drawing: bell --------------------------------------------------------------------------------
/** Upright translucent bell at its projected rim centre (design space), squeeze/lift applied. */
function drawBell(ctx, project, state) {
  const world = state.bellWorld;
  const p = projectWorld(project, world);
  const bx = Math.round(p.x);
  const by = Math.round(p.y);
  const B = { x: bx, y: by, c: state.bell.squeeze, W: state.bell.bell.W, H: state.bell.bell.H };
  const W2 = B.W / 2;
  // soft inner light first (behind the translucent body)
  glowPx(ctx, bx, by - B.H * 0.45, 15 + 4 * B.c, PURPLE[4], 0.2 + 0.12 * (0.5 + 0.5 * B.c));
  // the dome: scan rows from above the crown down past the scalloped margin
  for (let yy = Math.floor(by - B.H - 2); yy <= by + 2; yy += 1) {
    const h = by - yy; // height above the rim
    const hw = halfW(Math.max(0, h), B);
    if (hw < 0) continue;
    for (let xx = Math.floor(bx - W2 - 1); xx <= Math.ceil(bx + W2 + 1); xx += 1) {
      const dx = xx - bx;
      if (Math.abs(dx) > hw) continue;
      if (h < 0) {
        if (h < -1.2) continue;
        if (-h > scallop(dx, B)) continue;
      }
      const v = clamp(h / B.H, 0, 1);
      const edge = hw - Math.abs(dx);
      let color = PURPLE[3];
      if (v > 0.72) color = PURPLE[2];
      if (v < 0.18) color = PURPLE[4];
      if (h < 1.5) color = PURPLE[5];
      if (edge < 1.6) color = PURPLE[6];
      // gloss on the top-left of the dome (upstream `gloss`)
      const gx = dx + W2 * 0.22;
      const gy = h - B.H * 0.78;
      if (v > 0.45 && dx < -1 && gx * gx + gy * gy < 12) color = PURPLE[7];
      px(ctx, xx, yy, color, 0.74);
    }
  }
  // radial canals running down from the crown
  for (const side of [-0.62, 0.62]) {
    for (let h = 2; h < B.H - 1; h += 1) {
      const hw = halfW(h, B);
      px(ctx, bx + Math.round(side * hw * 0.9), by - h, PURPLE[4], 0.55);
    }
  }
  // the stomach / gonads: a soft glowing mass hung in the bell, brighter as it squeezes
  const pulse = 0.5 + 0.5 * B.c;
  const cy = by - B.H * 0.42;
  const rx = Math.max(1.5, B.W * 0.18);
  const ry = Math.max(1.2, B.H * 0.18);
  ellipseFill(ctx, bx, cy, rx, ry, PURPLE[5], 0.7 + 0.2 * pulse);
  ellipseFill(ctx, bx, cy, rx * 0.5, ry * 0.5, PURPLE[6], 0.85);
  glowPx(ctx, bx, cy, 7, PURPLE[6], 0.2 + 0.16 * pulse);
  // the little lamps round the margin
  for (const side of [-1, 1]) {
    for (const q of [0.14, 0.42, 0.78]) {
      const x = bx + Math.round(side * halfW(0.5, B) * q);
      const tw = 0.6 + 0.4 * Math.sin(state.bell.phase * TAU * 3 + q * 9 + side);
      px(ctx, x, by + 1, tw > 0.85 ? GLOW[3] : GLOW[2], 0.85);
      glowPx(ctx, x, by + 1, 3, GLOW[2], 0.3 * tw);
    }
  }
  // dark rim outline under the bell where it meets the water
  for (let xx = Math.floor(bx - W2); xx <= Math.ceil(bx + W2); xx += 1) {
    if (Math.abs(xx - bx) <= halfW(0, B) + 0.5) px(ctx, xx, by + 2, PURPLE[1], 0.8);
  }
}

// ---- drawing: strands (world-space tentacles / oral arms) -----------------------------------------
/** One strand of world-space joints drawn as projected pixel segments. */
function drawStrand(ctx, project, points, colors, width) {
  for (let k = 1; k < points.length; k += 1) {
    const a = projectWorld(project, points[k - 1]);
    const b = projectWorld(project, points[k]);
    const u = k / (points.length - 1);
    const color = u < 0.22 ? colors[0] : u < 0.46 ? colors[1] : u < 0.78 ? colors[2] : colors[3];
    linePx(ctx, a.x, a.y, b.x, b.y, color, 0.9);
    if (width > 1) linePx(ctx, a.x + 1, a.y, b.x + 1, b.y, color, 0.55);
  }
  // stinging cells glinting along the front strands
  for (let k = 3; k < points.length; k += 4) {
    const p = projectWorld(project, points[k]);
    glowPx(ctx, p.x, p.y, 2, GLOW[2], 0.22);
    px(ctx, p.x, p.y, GLOW[3], 0.7);
  }
}

/** One oral arm ribbon: a two/three-pixel frill lit down its left edge. */
function drawArm(ctx, project, points, back) {
  const alpha = back ? 0.55 : 0.85;
  for (let k = 1; k < points.length; k += 1) {
    const a = projectWorld(project, points[k - 1]);
    const b = projectWorld(project, points[k]);
    const u = k / (points.length - 1);
    const width = Math.max(1, Math.round(lerp(2.2, 0.8, u)));
    for (let i = -width; i <= width; i += 1) {
      const color = i < 0 ? PURPLE[back ? 4 : 6] : i > 0 ? PURPLE[back ? 2 : 4] : PURPLE[back ? 3 : 5];
      linePx(ctx, a.x + i, a.y, b.x + i, b.y, color, alpha);
    }
    if (k % 3 === 0) {
      const color = PURPLE[back ? 4 : 6];
      linePx(ctx, a.x + width + 2, a.y, b.x + width + 2, b.y, color, alpha * 0.8);
      linePx(ctx, a.x - width - 2, a.y, b.x - width - 2, b.y, color, alpha * 0.8);
    }
  }
}

/** Build every strand's world joints for this frame (already clipped into the water body). */
function strandsAt(clock, waterAtFn, seed = defaultSeed) {
  const bell = jellyAt(clock);
  const tentacles = [];
  for (let i = 0; i < TENTACLES; i += 1) {
    const q = -0.88 + (1.76 * i) / (TENTACLES - 1);
    const length = 34 + (i % 5) * 4;
    const points = [];
    for (let s = 0; s <= length; s += 2) {
      const world = strandPoint(clock - s * 0.022, q * (bell.bell.W / 2), s, rand(seed, i, 4) * TAU, 1);
      points.push(clip(world, waterAtFn));
    }
    tentacles.push({ back: i % 2 === 1, index: i, points });
  }
  const arms = [];
  for (let i = 0; i < ARMS; i += 1) {
    const q = [-0.32, -0.1, 0.12, 0.3][i];
    const length = 20 + i * 2;
    const points = [];
    for (let s = 0; s <= length; s += 2) {
      const world = strandPoint(clock - s * 0.03, q * bell.bell.W, s, rand(seed, i, 9) * TAU, 0.4);
      points.push(clip(world, waterAtFn));
    }
    arms.push({ back: i === 1 || i === 2, index: i, points });
  }
  return { bell, tentacles, arms };
}

/** Keep a strand joint inside the water body (documented out-of-volume fallback). */
function clip(world, waterAtFn) {
  if (waterAtFn(world).inside) return world;
  return constrainToWater(world);
}

/**
 * Drifting plankton speck states at loop-local `clock` (position + brightness + colour + glow), pure and
 * loop-periodic. Every cycle-dependent factor is an integer number of turns per loop:
 *   * rise: 1–2 full passes (position closes);
 *   * `tw` twinkle: exactly 2 cycles/loop (brightness/colour/glow phase closes; the old 2.2 cycles left a
 *     boundary alpha step up to ~0.3 on lit specks).
 */
export function speckStates(clock, seed = defaultSeed) {
  const phase = clock / DURATION;
  const out = [];
  for (let i = 0; i < SPECKS; i += 1) {
    const cycles = 1 + Math.round(rand(seed, i, 35));
    const progress = (phase * cycles + rand(seed, i, 33)) % 1;
    const x = 18 + Math.round(rand(seed, i, 31) * 284);
    const y = 168 - Math.round(progress * 150);
    const edgeFade = Math.min(1, progress * 8, (1 - progress) * 8);
    const tw = Math.sin(phase * TAU * 2 + rand(seed, i, 34) * TAU);
    out.push({
      i,
      x: x + Math.round(Math.sin(phase * TAU + i) * 2),
      y,
      progress,
      edgeFade,
      twinkle: tw,
      alpha: (0.3 + 0.3 * tw) * edgeFade,
      color: tw > 0.8 ? GLOW[3] : GLOW[2],
      glow: tw > 0.6 && edgeFade > 0.5,
      glowAlpha: 0.12 * edgeFade,
    });
  }
  return out;
}

/** Drifting plankton specks (screen layer, drawn under the near-camera water tint). */
function drawSpecks(ctx, clock, seed) {
  for (const speck of speckStates(clock, seed)) {
    px(ctx, speck.x, speck.y, speck.color, speck.alpha);
    if (speck.glow) glowPx(ctx, speck.x, speck.y, 3, GLOW[2], speck.glowAlpha);
  }
}

/** Bubbles wobbling up past the bell (screen layer). */
function drawBubbles(ctx, clock, seed) {
  const phase = clock / DURATION;
  for (let i = 0; i < BUBBLES; i += 1) {
    // 整数个完整行程/循环：progress 在 phase=0/1 连续；顶端/底端由下面的 alpha 边缘淡出淡入。
    const cycles = 1 + Math.round(rand(seed, i, 41));
    const progress = (phase * cycles + rand(seed, i, 42)) % 1;
    const x0 = 40 + Math.round(rand(seed, i, 43) * 240);
    const radius = 1 + Math.round(rand(seed, i, 44) * 1.4);
    const y = Math.round(170 - progress * 150 + Math.sin(progress * TAU * 3 + i) * 3);
    const alpha = 0.35 * Math.min(1, progress * 8, (1 - progress) * 8);
    px(ctx, x0, y, GLOW[3], alpha);
    for (let k = 0; k < 8; k += 1) {
      const a = (k / 8) * TAU;
      px(ctx, x0 + Math.round(Math.cos(a) * radius), y + Math.round(Math.sin(a) * radius), GLOW[2], alpha * 0.8);
    }
  }
}

// ---- sample contract -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, waterAt?:Function, facing?:{x:number,y:number}}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const clock = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const hostWaterAt = typeof options.waterAt === "function" ? options.waterAt : waterAt;
  const { bell, tentacles, arms } = strandsAt(clock, hostWaterAt, seed);
  const groundPoint = { x: bell.world.x, y: bell.world.y };
  const state = {
    clock,
    bell,
    tentacles,
    arms,
    bellWorld: bell.world,
  };
  // sanity: the bell must be inside the water body (out-of-volume => clamp, never float over land)
  if (!hostWaterAt(state.bellWorld).inside) {
    const fixed = constrainToWater(state.bellWorld);
    state.bellWorld = fixed;
    state.bell = { ...bell, world: fixed };
    groundPoint.x = fixed.x;
    groundPoint.y = fixed.y;
  }
  return [
    {
      id: "jelly-tentacles-back",
      layer: "world",
      groundPoint: { ...groundPoint },
      bodyWorld: { ...state.bellWorld },
      draw(ctx, project) {
        for (const tentacle of tentacles) if (tentacle.back) drawStrand(ctx, project, tentacle.points, [PURPLE[3], PURPLE[2], PURPLE[1], PURPLE[1]], 1);
        for (const arm of arms) if (arm.back) drawArm(ctx, project, arm.points, true);
      },
    },
    {
      id: "jelly-bell",
      layer: "world",
      groundPoint: { ...groundPoint },
      bodyWorld: { ...state.bellWorld },
      squeeze: bell.squeeze,
      draw(ctx, project) {
        drawBell(ctx, project, state);
      },
    },
    {
      id: "jelly-tentacles-front",
      layer: "world",
      groundPoint: { ...groundPoint },
      bodyWorld: { ...state.bellWorld },
      draw(ctx, project) {
        for (const tentacle of tentacles) if (!tentacle.back) drawStrand(ctx, project, tentacle.points, [PURPLE[5], PURPLE[4], PURPLE[3], PURPLE[2]], 1);
        for (const arm of arms) if (!arm.back) drawArm(ctx, project, arm.points, false);
      },
    },
    {
      id: "jelly-specks",
      layer: "screen",
      draw(ctx) {
        drawSpecks(ctx, clock, seed);
      },
    },
    {
      id: "jelly-bubbles",
      layer: "screen",
      draw(ctx) {
        drawBubbles(ctx, clock, seed);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx jellyfish, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "dark",
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  water: WATER,
  timeline: Object.freeze({
    duration: DURATION,
    loopFps: LOOP_FPS,
    loopFrames: LOOP_FRAMES,
    beat: BEAT,
    pulses: 2,
    tentacles: TENTACLES,
    arms: ARMS,
    bellW: W0,
    bellH: H0,
    rise: RISE,
  }),
  phaseTime,
  jellyAt,
  squeeze,
  speckStates,
  strandPoint,
  lift,
  waterAt,
  constrainToWater,
  /** Public individual points at t: bell + every strand joint, for containment evidence. */
  individualsAt(t, waterAtFn = waterAt) {
    const clock = phaseTime(t);
    const { bell, tentacles, arms } = strandsAt(clock, typeof waterAtFn === "function" ? waterAtFn : waterAt, defaultSeed);
    const list = [{ id: "jelly-bell", world: { ...bell.world } }];
    for (const tentacle of tentacles) list.push({ id: `jelly-tentacle-${tentacle.index}`, world: { ...tentacle.points[tentacle.points.length - 1] } });
    for (const arm of arms) list.push({ id: `jelly-arm-${arm.index}`, world: { ...arm.points[arm.points.length - 1] } });
    return list;
  },
  /** Three representative loop phases: bell at the top of a thrust / mid-water / lowest sink (AC-UW-5). */
  phaseTimes() {
    const samples = [];
    for (let i = 0; i < LOOP_FRAMES; i += 1) {
      const clock = i / LOOP_FPS;
      samples.push({ clock, z: jellyAt(clock).world.z });
    }
    let deep = samples[0];
    let surface = samples[0];
    for (const sample of samples) {
      if (sample.z < deep.z) deep = sample;
      if (sample.z > surface.z) surface = sample;
    }
    const target = (deep.z + surface.z) / 2;
    let mid = samples[0];
    for (const sample of samples) if (Math.abs(sample.z - target) < Math.abs(mid.z - target)) mid = sample;
    return { surface: surface.clock, mid: mid.clock, deep: deep.clock, worldZ: { surface: surface.z, mid: mid.z, deep: deep.z } };
  },
});