// Sample — pixelfx critters/fish-school, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/critters/fish-school.js` at 5294518c (vendored byte-identically
// under ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a seven-fish school holds station in two
// depth rows (back row dimmed into the water), bodies wag along swinging tails, one fish darts ahead and
// drifts back once per loop, bubbles let go from their mouths, slanting light shafts come down, and caustic
// light ripples over the shoal. 4.8 s loop.
//
// Oblique rebuild (NEW-1 underwater volume):
//   * the school is mapped onto the ground plane: every fish has a real world home (x, y) plus a swim
//     height z, so its depth slot is its ground-contact projection; the sprite itself is drawn upright in
//     design-canvas space at project({x, y, z}) — z is visual only and never changes the sort anchor;
//   * the scene declares `scene.water` (whole seabed volume, surfaceZ 70); the real host injects
//     ctx.waterAt() and draws the basin/caustics/volume/surface/tint/bubbles around the school. Every fish
//     is constrained through ctx.waterAt (the local descriptor is the fallback for an older host); if a
//     computed position were ever out of the water it is clamped back inside — fish never float over land;
//   * two depth rows are kept: the far row has smaller y (drawn behind the pillar/actors) and is mixed
//     toward the deep water colour, the near row stays bright;
//   * loop phase is quantized on a 240 Hz grid, so hash(t) === hash(t + duration) === hash(t + 2*duration).
//
// The school is ambient: it does not query resolveAnchor and does not depend on the caster facing.

import { TAU, clamp, ease, mixHex, rand, sanitizeSeed } from "../lib/math.mjs";
import { ellipseFill, glowPx, linePx, projectWorld, px } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/critters/fish-school.js";

export const id = "fish-school";
export const name = "鱼群";
export const referenceEffectId = "pixelfx:critters/fish-school";
export const duration = 4.8;
export const loop = true;
export const defaultSeed = 1;
export const description =
  "七条鱼分前后两排顶流悬停：身体随摆尾摆动、4 号鱼每循环抢先冲刺再退回、嘴边冒气泡、光柱斜射、焦散光斑铺满水底；个体按真实世界 (x,y,z) 定位并由 waterAt 约束在水体内，斜俯视下按地面接触点与角色/石柱正确前后排序；4.8s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.15, label: "鱼群列队悬停（前后两排）" },
  { t: 0.9, label: "4 号鱼抢先冲出" },
  { t: 1.8, label: "冲出鱼逐帧退回队列" },
  { t: 2.9, label: "鱼群反向摆尾（换向）" },
  { t: 4.2, label: "回到循环起点（队列复位）" },
]);

// ---- underwater scene descriptor (NEW-1) ----------------------------------------------------------
/** Whole-seabed water volume: 30x24 tiles of ground under a 70-unit water column, surface at z=70. */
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
    throw new TypeError("fish-school waterAt: world point must be {x,y,z}");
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
const DURATION = 4.8;
const LOOP_FPS = 240;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS); // 1152

/** Loop-local time: wraps into [0, duration) and snaps onto the 240 Hz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  // +1e-6 帧的 snep：同一相位在 t / t+duration / t+2*duration 上因浮点噪声落在 0.5 帧边界时仍量化到同一帧。
  const frame = Math.round(wrapped * LOOP_FPS + 1e-6) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

// ---- the school (upstream: 7 fish, 3 in the dimmed back row + 4 in front) -------------------------
// world home (x, y), swim height z, sprite scale, depth row, tail phase — mapped from the upstream local
// layout [-34..30] x [-20..14] onto the oblique seabed so the rows separate along the depth axis.
const SCHOOL = Object.freeze([
  Object.freeze({ index: 0, x: -112, y: -82, z: 48, size: 0.72, back: true, phase: 0.1 }),
  Object.freeze({ index: 1, x: -8, y: -70, z: 52, size: 0.68, back: true, phase: 0.55 }),
  Object.freeze({ index: 2, x: 74, y: -88, z: 46, size: 0.7, back: true, phase: 0.3 }),
  Object.freeze({ index: 3, x: -96, y: 26, z: 32, size: 1, back: false, phase: 0.8 }),
  Object.freeze({ index: 4, x: 18, y: -18, z: 36, size: 1, back: false, phase: 0.2 }), // the darter
  Object.freeze({ index: 5, x: 104, y: 40, z: 30, size: 0.95, back: false, phase: 0.45 }),
  Object.freeze({ index: 6, x: 52, y: -52, z: 42, size: 0.96, back: false, phase: 0.65 }),
]);
const DARTER = 4;
const SCHOOL_TAIL_BEATS = 12; // upstream: 12 tail beats per loop (18 while darting)
const DART_TIME = 0.25; // upstream ease.outCubic sprint window
const DART_RECOVER = 1.6; // upstream: drift back until t=1.6

// upstream palette (fish + stripe), verbatim ramp
const FISH = Object.freeze(["#0a1a2a", "#123552", "#1d5a7e", "#2f8aa8", "#62bccc", "#bfe8e6", "#f4fff8"]);
const STRIPE = Object.freeze(["#5a1e14", "#d8582a", "#ffa04a"]);
const WATER_DEEP = "#123552";

const TAU_D = TAU / DURATION;

/** One fish's complete state at loop-local time `clock` (single source of truth for frame + tests). */
export function fishAt(index, clock) {
  const fish = SCHOOL[index];
  const a = clock * TAU_D;
  const ph = fish.phase;
  // the darter: upstream `dt = wrap(t - (i*0.71*D)%D, D)` then sprint / drift back
  const dt = (((clock - (index * 0.71 * DURATION) % DURATION) % DURATION) + DURATION) % DURATION;
  const dartProgress = index !== DARTER ? 0 : dt < DART_TIME ? ease.outCubic(dt / DART_TIME) : dt < 1.6 ? 1 - ease.inOutCubic((dt - DART_TIME) / (DART_RECOVER - DART_TIME)) : 0;
  const darting = index === DARTER && dt < 0.6 ? 1 - dt / 0.6 : 0;
  // holding station in the current: the same small sway as upstream, in world units
  const swayX = 5 * Math.sin(a + ph * TAU);
  const swayY = 3.2 * Math.sin(2 * a + ph * 5);
  // the fish turn with the sway velocity (and with the sprint), so heading changes across the loop
  const vx = 5 * Math.cos(a + ph * TAU) + 26 * dartProgress;
  const vy = 3.2 * 2 * Math.cos(2 * a + ph * 5);
  const headingLength = Math.hypot(vx, vy);
  const heading = headingLength > 1e-6 ? { x: vx / headingLength, y: vy / headingLength } : { x: 1, y: 0 };
  const x = fish.x + swayX + 26 * dartProgress;
  const y = fish.y + swayY + 3 * dartProgress;
  // the whole shoal rides a slow depth swell (near the surface -> mid-water -> deep once per loop);
// every fish still bobs on its own 2x phase, and the darter lifts a little during the sprint
  const z = clamp(fish.z + 7 * Math.sin(a) + 2.6 * Math.sin(2 * a + ph * TAU) + 4 * dartProgress, VOLUME.z0 + 6, WATER.surfaceZ - 8);
  const beats = SCHOOL_TAIL_BEATS + (darting > 0 ? 6 : 0);
  const wave = (clock * TAU_D * beats + ph * TAU) % TAU;
  return {
    index,
    id: `fish-${index}`,
    back: fish.back,
    size: fish.size,
    phase: ph,
    ground: { x, y },
    world: { x, y, z },
    heading,
    dartProgress,
    darting,
    wave,
    beats,
  };
}

/** All seven fish at loop-local time `clock` (already constrained to the water body). */
export function schoolAt(clock) {
  return SCHOOL.map((_, index) => {
    const state = fishAt(index, clock);
    if (!waterAt(state.world).inside) {
      const fixed = constrainToWater(state.world);
      // documented fallback: never float over land — clamp the individual back into the water body
      state.world = { ...fixed };
      state.ground = { x: fixed.x, y: fixed.y };
    }
    return state;
  });
}

/** Normalized sprite rows (back row dimmed into the water like the upstream `g.recolor(mix(C[1], .42))`). */
const dim = (color, back) => (back ? mixHex(color, WATER_DEEP, 0.42) : color);

// ---- drawing --------------------------------------------------------------------------------------
/** One upright pixel fish at its projected body position; `dir` mirrors the sprite along the heading. */
function drawFish(ctx, project, state, seed, clock) {
  const p = projectWorld(project, state.world);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const s = state.size;
  const dir = state.heading.x >= 0 ? 1 : -1;
  const sx = (lx) => X + Math.round(lx * s) * dir;
  const sy = (ly) => Y + Math.round(ly * s);
  const back = state.back;
  const C = FISH.map((color) => dim(color, back));
  const Sp = STRIPE.map((color) => dim(color, back));
  const wag = Math.sin(state.wave);
  // soft caustic halo behind the fish (light coming down through the water)
  glowPx(ctx, X, Y - 1, 7 * s, C[3], back ? 0.08 : 0.14);
  // forked tail: root at the body end, two lobes swinging with the beat
  const tailRootX = sx(-5.4);
  const tailTipX = sx(-11);
  linePx(ctx, tailRootX, Y, tailTipX, sy(-3.2 + wag * 2.1), dim(C[4], back), 0.9);
  linePx(ctx, tailRootX, Y, tailTipX, sy(3.2 + wag * 2.1), dim(C[3], back), 0.9);
  linePx(ctx, tailRootX, sy(-0.6), tailTipX, sy(-2.2 + wag * 2.1), C[5], 0.5);
  // body: dark back, mid flank, pale belly, hot side stripe (upstream ramp)
  ellipseFill(ctx, X, sy(0.4), 6.2 * s, 3.1 * s, C[3], 1);
  ellipseFill(ctx, X, sy(-0.9), 5.4 * s, 2.1 * s, C[2], 0.95);
  ellipseFill(ctx, X, sy(1.7), 4.6 * s, 1.5 * s, C[4], 0.9);
  linePx(ctx, sx(3.4), sy(0.1), sx(-3.4), sy(0.1), Sp[1], 0.9);
  // dorsal fin swept back, ribbed like the upstream fin
  linePx(ctx, sx(-0.8), sy(-2.4), sx(-3.6), sy(-5.6), C[4], 0.9);
  linePx(ctx, sx(-3.6), sy(-5.6), sx(-5.0), sy(-3.0), C[3], 0.85);
  // pectoral fin paddles a little
  linePx(ctx, sx(0.6), sy(1.4), sx(-1.8), sy(3.1 + wag * 0.7), C[4], 0.85);
  // gill hint, eye (dark ring + bright glint), nose outline
  px(ctx, sx(3.9), sy(-0.6), C[0]);
  px(ctx, sx(4.8), sy(-0.7), C[6]);
  px(ctx, sx(4.2), sy(-0.7), C[0]);
  px(ctx, sx(6.1), sy(0.2), C[0], 0.8);
  // bubbles let go from the mouth now and then (deterministic, loop-periodic)
  for (let b = 0; b < 2; b += 1) {
    const off = rand(seed, state.index, 10 + b) * DURATION;
    const age = (((clock - off) % DURATION) + DURATION) % DURATION;
    if (age > 1.7) continue;
    const rise = age * 15;
    const bx = sx(5.6 + Math.sin(age * 4 + b * 2) * 0.9 * s);
    const by = sy(0.1) - Math.round(rise);
    const alpha = clamp(Math.min(age * 5, (1.7 - age) * 2), 0, 1) * 0.6;
    px(ctx, bx, by, C[5], alpha);
    if (b === 0) {
      px(ctx, bx - 1, by, C[4], alpha * 0.7);
      px(ctx, bx + 1, by, C[4], alpha * 0.7);
      px(ctx, bx, by - 1, C[5], alpha * 0.8);
    }
  }
}
/** Ground shadow of one fish: the depth sort anchor, always on the floor under the swimmer. */
function drawShadow(ctx, project, state) {
  const ground = projectWorld(project, { x: state.ground.x, y: state.ground.y, z: 0 });
  const rx = 5.2 * state.size;
  ellipseFill(ctx, ground.x, ground.y, rx, rx * 0.48, "#04121c", 0.24);
  ellipseFill(ctx, ground.x, ground.y, rx * 0.6, rx * 0.3, "#071d2b", 0.2);
  glowPx(ctx, ground.x, ground.y, rx * 1.4, FISH[3], 0.05);
}

/** Slanting shafts of light coming down through the water (upstream glowLine shafts), screen layer. */
function drawLightShafts(ctx, phase) {
  const bands = [
    { x0: 46, w: 22, ph: 0 },
    { x0: 150, w: 15, ph: 2.1 },
    { x0: 236, w: 26, ph: 4 },
  ];
  for (const band of bands) {
    const sway = Math.round(Math.sin(phase * TAU + band.ph) * 8);
    for (let i = 0; i < 10; i += 1) {
      const x = band.x0 + sway + i * 4;
      const top = 6 + i * 2;
      ctx.globalAlpha = 0.05;
      ctx.fillStyle = "#bfe8e6";
      ctx.fillRect(Math.round(x), top, 2, 180 - top * 2);
    }
  }
  ctx.globalAlpha = 1;
  // rising specks in the shaft light: integer rise passes per loop + soft fade at the wrap edges
  // (otherwise every speck teleports when the loop phase wraps, breaking the water seam).
  for (let i = 0; i < 12; i += 1) {
    const cycles = 1 + Math.round(rand(7, i, 22));
    const progress = (phase * cycles + rand(7, i, 23)) % 1;
    const x = 20 + Math.round(rand(7, i, 21) * 280);
    const y = 150 - Math.round(progress * 130);
    const edgeFade = Math.min(1, progress * 8, (1 - progress) * 8);
    px(ctx, x, y, "#bfe8e6", (0.28 + 0.2 * rand(7, i, 24)) * edgeFade);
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
  const school = schoolAt(clock);
  const phase = clock / DURATION;
  // constrain every individual through the water query the host injected (host wins over the local fallback)
  for (const state of school) {
    if (!hostWaterAt(state.world).inside) {
      const fixed = constrainToWater(state.world);
      state.world = fixed;
      state.ground = { x: fixed.x, y: fixed.y };
    }
  }
  const items = [];
  for (const state of school) {
    items.push({
      id: `fish-shadow-${state.index}`,
      layer: "ground",
      groundPoint: { ...state.ground },
      bodyWorld: { ...state.world },
      draw(ctx, project) {
        drawShadow(ctx, project, state);
      },
    });
  }
  for (const state of school) {
    items.push({
      id: state.id,
      layer: "world",
      groundPoint: { ...state.ground },
      bodyWorld: { ...state.world },
      depth: state.world.z,
      row: state.back ? "back" : "front",
      draw(ctx, project) {
        drawFish(ctx, project, state, seed, clock);
      },
    });
  }
  items.push({
    id: "fish-light-shafts",
    layer: "screen",
    draw(ctx) {
      drawLightShafts(ctx, phase);
    },
  });
  return items;
}

/** Side-view original player (vendored pixelfx fish-school, MIT) for the horizontal reference canvas. */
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
    school: SCHOOL.length,
    backRow: SCHOOL.filter((fish) => fish.back).length,
    tailBeats: SCHOOL_TAIL_BEATS,
    dartTime: DART_TIME,
    darter: DARTER,
  }),
  phaseTime,
  fishAt,
  schoolAt,
  waterAt,
  constrainToWater,
  /** Public individual list at t: the exact world points the fish are drawn at (containment evidence). */
  individualsAt(t) {
    const clock = phaseTime(t);
    return schoolAt(clock).map((state) => ({
      id: state.id,
      index: state.index,
      row: state.back ? "back" : "front",
      ground: { ...state.ground },
      world: { ...state.world },
      heading: { ...state.heading },
      dartProgress: state.dartProgress,
    }));
  },
  /** Three representative loop phases: shoal near the surface / mid-water / deep (AC-UW-5 evidence). */
  phaseTimes() {
    const samples = [];
    for (let i = 0; i < LOOP_FRAMES; i += 1) {
      const clock = i / LOOP_FPS;
      const meanZ = schoolAt(clock).reduce((sum, state) => sum + state.world.z, 0) / SCHOOL.length;
      samples.push({ clock, meanZ });
    }
    let deep = samples[0];
    let surface = samples[0];
    for (const sample of samples) {
      if (sample.meanZ < deep.meanZ) deep = sample;
      if (sample.meanZ > surface.meanZ) surface = sample;
    }
    const target = (deep.meanZ + surface.meanZ) / 2;
    let mid = samples[0];
    for (const sample of samples) if (Math.abs(sample.meanZ - target) < Math.abs(mid.meanZ - target)) mid = sample;
    return { surface: surface.clock, mid: mid.clock, deep: deep.clock, meanZ: { surface: surface.meanZ, mid: mid.meanZ, deep: deep.meanZ } };
  },
});