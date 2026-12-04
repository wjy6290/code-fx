// Sample — pixelfx weather/fireflies, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/weather/fireflies.js` at 5294518c (byte-identical vendored copy under
// ../vendor/pixelfx/; MIT, upstream in turn adapts Sprite Fusion's open-source fireflies).
//
// Beats kept from the original:
//   * a meadow at night where every firefly wanders on its own closed course: far ones are faint points, middle
//     ones are bright points trailing a short streak of light, near ones show a dark body, blurring wings and a
//     lantern that throws a big soft glow with a glint at the peak of the flash;
//   * each firefly has its OWN rhythm — a quick rise, a short hold, a slow fade, then dark — and some flash twice;
//   * the grass still sways in two rows as the breeze rolls across it and the blade tips nearest a lit firefly
//     catch its light; a few seed heads stand above the meadow; a cool night haze hangs over everything;
//   * the 12 s loop: every path, sway and flash is a whole number of cycles per loop, so the seam is exact.
//
// Oblique rebuild:
//   * fireflies are real WORLD POINTS with a height z (never screen sprites pasted on the camera): each one owns a
//     ground (x, y) that wanders on closed Lissajous orbits inside its own depth band and a z bob above the
//     floor, so the oblique camera really shows them hovering over the meadow at three depths;
//   * the three depth bands are three world-layer batches anchored in the back / middle / front ground bands:
//     far and middle sort behind the actors, the near band sorts in front of the caster, i.e. the depth is real
//     and participates in the scene's painter sort;
//   * the light each firefly throws down is drawn where it really falls: dithered ground glow pools on the floor
//     (`layer:"ground"`) and blade tips whose projected tip is under a lit firefly brighten (upstream's tip
//     lighting test, lifted to the oblique screen projection);
//   * the light trail is the firefly's own past WORLD path (the closed path sampled a few 50 ms steps back), never
//     a screen-space smear; its height is the past z, so the trail hangs in the air behind the body;
//   * a very faint screen-layer night haze is kept (C7 evidence: near-screen content painted after every world
//     entry, i.e. in front of the actors);
//   * time is quantised to a 1 ms grid before the loop phase is taken, so `frameAt(t)` and `frameAt(t + 12)` are
//     exactly equal (not just visually close), which the acceptance suite asserts at several phases.

import { TAU, clamp, fitPalette, lerp, mixHex, rand, sanitizeSeed } from "../lib/math.mjs";
import { bayer, glowPx, groundDisc, px } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/weather/fireflies.js";

export const id = "fireflies";
export const name = "斜俯视萤火虫";
export const referenceEffectId = "pixelfx:weather/fireflies";
export const duration = 12;
export const loop = true;
export const defaultSeed = 2;
export const description =
  "斜俯视夜草地萤火虫：每只是带高度 z 的世界点，在各自深度带里沿闭合航线游走、按自己的节奏亮灭、拖出空中光尾；下方草尖与地面被真实照亮；远景/中景在角色后、近景在角色前，极淡夜色微光在 screen 层；12 秒精确循环。";

export const keyframes = Object.freeze([
  { t: 0.6, label: "群萤初亮：远层先起微光" },
  { t: 2.4, label: "中景萤火拖出光尾" },
  { t: 4.2, label: "近景大萤振翅，光晕最盛" },
  { t: 6.8, label: "大半熄灭，草浪与夜色微光" },
  { t: 9.4, label: "第二波亮起（部分双闪）" },
  { t: 11.4, label: "接缝前回到相位起点" },
]);

// ---- timeline (exact loop phase) ---------------------------------------------------------------

const DUR = 12;
const STEPS = 12000; // 1 ms grid; round((t+12)*1000) = round(t*1000) + 12000 exactly
const mod = (v, m) => ((v % m) + m) % m;

/** Normalised loop phase in [0, 1) for effect-local time `t`, quantised to a 1 ms grid. */
export function loopPhase(t) {
  const q = Math.round((Number.isFinite(t) ? t : 0) * 1000);
  const wrapped = ((q % STEPS) + STEPS) % STEPS;
  return wrapped / STEPS;
}

// ---- palette (upstream default firefly + grass ramps) ------------------------------------------

const RAMP = fitPalette(original.meta.options.palette, 6);
const GRASS = fitPalette(original.meta.options.grass, 6);
const NIGHT = "#1c2a4a";
const WING = mixHex(RAMP[1], "#ffffff", 0.4);

// ---- the three depth bands (counts match upstream: 14 far / 12 mid / 6 near) --------------------

const BANDS = Object.freeze([
  Object.freeze({ id: "fireflies-far", depth: 0, count: 14, first: 0, y: [-118, -72], z: [9, 16], k: 0.5, anchorY: -118 }),
  Object.freeze({ id: "fireflies-mid", depth: 1, count: 12, first: 14, y: [-70, -18], z: [14, 22], k: 0.8, anchorY: -70 }),
  Object.freeze({ id: "fireflies-near", depth: 2, count: 6, first: 26, y: [40, 96], z: [24, 32], k: 1, anchorY: 40 }),
]);
const FLY_COUNT = 32;
const LIGHT_RADIUS = 28; // design px, upstream's blade-tip lighting radius
const TRAIL_STEP = 0.05; // seconds between past path samples (upstream)
const TRAIL_LEN = 4;
const BLADE_COUNT = 300; // a dense-enough meadow at 320x180 (upstream: 230 back + 150 front)
const MEADOW = Object.freeze({ x: [-158, 158], y: [-112, 118] });

// ---- per-firefly closed state ------------------------------------------------------------------

/** Upstream's flash envelope: a quick rise, a hold, a slow fade, then dark. */
function pulse(v) {
  if (v < 0) return 0;
  if (v < 0.06) return v / 0.06;
  if (v < 0.14) return 1;
  if (v < 0.4) return 1 - (v - 0.14) / 0.26;
  return 0;
}

/** Static, seed-derived parameters of one firefly (position orbit + flash rhythm). */
function flyDef(base, i) {
  const depth = i < 14 ? 0 : i < 26 ? 1 : 2;
  const band = BANDS[depth];
  const R = (n) => rand(base, i, n);
  const k = band.k;
  return {
    i,
    depth,
    band,
    k,
    kx: -150 + R(1) * 300,
    ky: lerp(band.y[0], band.y[1], R(2)),
    ax: (14 + R(3) * 26) * k,
    ay: (8 + R(4) * 14) * k,
    n1: 1 + Math.floor(R(5) * 2),
    n2: 1 + Math.floor(R(6) * 3),
    ph1: R(7) * TAU,
    ph2: R(8) * TAU,
    ph4: R(16) * TAU,
    ph5: R(17) * TAU,
    pulses: 3 + Math.floor(R(9) * 4),
    rhythm: R(10),
    two: R(11) < 0.35,
    zBase: lerp(band.z[0], band.z[1], R(12)),
    zAmp: (2 + R(13) * 3) * k,
    n3: 1 + Math.floor(R(14) * 2),
    ph3: R(15) * TAU,
  };
}

/** World position of one firefly at loop phase p (closed: every term is a whole cycle per loop). */
function flyPos(def, p) {
  const x =
    def.kx +
    def.ax * Math.sin(TAU * def.n1 * p + def.ph1) +
    4 * def.k * Math.sin(TAU * (def.n1 + def.n2) * p + def.ph4);
  const y =
    def.ky +
    def.ay * Math.sin(TAU * def.n2 * p + def.ph2) +
    3 * def.k * Math.sin(TAU * (def.n2 + 1) * p + def.ph5);
  const z = def.zBase + def.zAmp * Math.sin(TAU * def.n3 * p + def.ph3);
  return { x, y, z };
}

/** Complete public state of one firefly: world point, glow amount, flash phase, screen direction. */
function flyState(def, p) {
  const world = flyPos(def, p);
  const u = mod(p * def.pulses + def.rhythm, 1);
  const glow = clamp(Math.max(pulse(u), def.two ? pulse(u - 0.22) * 0.8 : 0), 0, 1);
  const ahead = flyPos(def, mod(p + 1 / STEPS, 1));
  return {
    i: def.i,
    depth: def.depth,
    bandId: def.band.id,
    k: def.k,
    world,
    ground: { x: world.x, y: world.y },
    glow,
    u,
    pulses: def.pulses,
    two: def.two,
    dir: ahead.x >= world.x ? 1 : -1,
  };
}

/** Trail world points for one firefly: its own past path while it is lit (never a screen smear). */
function trailOf(def, p, glow) {
  if (glow <= 0.3 || def.depth === 0) return [];
  const out = [];
  for (let j = 1; j <= TRAIL_LEN; j += 1) {
    const past = mod(p - (j * TRAIL_STEP) / DUR, 1);
    const world = flyPos(def, past);
    out.push({ world, alpha: clamp((glow - 0.3) * (1 - j / 5) * 1.3, 0, 1) });
  }
  return out;
}

/** All 32 fireflies' states at loop phase p. */
function fliesAtPhase(base, p) {
  const out = [];
  for (let i = 0; i < FLY_COUNT; i += 1) {
    const def = flyDef(base, i);
    const state = flyState(def, p);
    state.trail = trailOf(def, p, state.glow);
    out.push(state);
  }
  return out;
}

// ---- the meadow floor: swaying blades, lips lit by the fireflies above --------------------------

/**
 * Blade states for one frame. Lighting follows upstream exactly: a blade TIP is lit when its projected tip
 * sits within LIGHT_RADIUS design px of a lit firefly's projected position AND below it (the light comes from
 * above), with the amount falling off with the distance and scaling with the flash.
 */
function bladeStates(base, p, flies, project) {
  const seed = base + 91;
  const lit = flies
    .filter((fly) => fly.glow > 0.25 && fly.depth > 0)
    .map((fly) => ({ i: fly.i, glow: fly.glow, world: fly.world, screen: project(fly.world) }));
  const out = [];
  for (let i = 0; i < BLADE_COUNT; i += 1) {
    const R = (n) => rand(seed, i, n);
    const front = R(1) < 0.42;
    const x = lerp(MEADOW.x[0], MEADOW.x[1], R(2));
    const y = front ? lerp(6, MEADOW.y[1], R(3)) : lerp(MEADOW.y[0], 12, R(4));
    const tall = R(5) < 0.08 ? 3 : 0;
    const h = (front ? 4 : 3) + Math.round(R(6) * (front ? 5 : 4)) + tall;
    const tone = (front ? 2 : 1) + Math.floor(R(7) * 2);
    const wide = front && R(11) < 0.5; // near blades read two pixels wide
    const swayAmp = 1.2 + R(8) * 1.1;
    const swayPh = R(9) * TAU;
    // upstream: two- and five-cycle breeze waves, so the sway closes with the loop
    const sway =
      swayAmp * Math.sin(TAU * 2 * p - x * 0.03 + swayPh) + 0.6 * Math.sin(TAU * 5 * p + x * 0.07);
    const seedHead = R(10) < 0.07;
    const ground = project({ x, y, z: 0 });
    const tip = { x: ground.x + sway, y: ground.y - h };
    let tipLight = 0;
    let litSource = -1;
    for (const fly of lit) {
      const d = Math.hypot(tip.x - fly.screen.x, tip.y - fly.screen.y);
      if (d >= LIGHT_RADIUS || fly.screen.y >= tip.y - 0.5) continue;
      const amount = fly.glow * (1 - d / LIGHT_RADIUS);
      if (amount > tipLight) {
        tipLight = amount;
        litSource = fly.i;
      }
    }
    out.push({
      i,
      front,
      wide,
      world: { x, y, z: 0 },
      h,
      tone,
      sway,
      groundScreen: { x: ground.x, y: ground.y },
      tipScreen: tip,
      tipLight,
      litSource,
      seedHead,
    });
  }
  return out;
}

function drawBlades(ctx, blades) {
  for (const blade of blades) {
    for (let r = 0; r < blade.h; r += 1) {
      const u = r / blade.h;
      let color;
      if (u > 0.8 && blade.tipLight > 0.18) color = blade.tipLight > 0.55 && u > 0.9 ? RAMP[3] : RAMP[2];
      else if (u > 0.7) color = GRASS[Math.min(5, blade.tone + 1)];
      else color = GRASS[Math.min(5, blade.tone)];
      px(ctx, blade.groundScreen.x + blade.sway * u * u, blade.groundScreen.y - r, color);
      if (blade.wide && u < 0.65) {
        px(ctx, blade.groundScreen.x + blade.sway * u * u + 1, blade.groundScreen.y - r, GRASS[Math.min(5, blade.tone - 1)]);
      }
    }
    if (blade.seedHead) {
      const sx = blade.groundScreen.x + blade.sway;
      const sy = blade.groundScreen.y - blade.h;
      px(ctx, sx, sy - 1, blade.tipLight > 0.2 ? RAMP[3] : GRASS[5]);
      px(ctx, sx - 1, sy, GRASS[4]);
      px(ctx, sx + 1, sy, GRASS[4]);
    }
  }
}

/** Dithered moonlight the lit fireflies drop on the meadow right under their own world points. */
function drawLightPools(ctx, project, flies) {
  for (const fly of flies) {
    if (fly.glow < 0.3 || fly.depth === 0) continue;
    const radius = (fly.depth === 2 ? 8 : 5) * (0.8 + 0.4 * fly.glow);
    groundDisc(ctx, project, fly.ground, radius, {
      z: 0,
      step: 2,
      colorAt: () => RAMP[2],
      alphaAt: (u) => 0.24 * fly.glow * (1 - u),
    });
  }
}

// ---- the fireflies themselves (world-layer batches, one per depth band) ------------------------

/** A short trail of world points behind a lit firefly: dimmer and shorter with every step back. */
function drawTrail(ctx, project, fly) {
  for (const point of fly.trail) {
    const screen = project(point.world);
    px(ctx, screen.x, screen.y, RAMP[2], point.alpha);
    if (fly.depth === 2 && point.alpha > 0.35) {
      px(ctx, screen.x + 1, screen.y, RAMP[1], point.alpha * 0.6);
      px(ctx, screen.x, screen.y + 1, RAMP[3], point.alpha * 0.5);
    }
  }
}

/** Far / middle firefly: a point with its own halo; the far one only shows while it is really lit. */
function drawFirefly(ctx, project, fly) {
  const screen = project(fly.world);
  const X = Math.round(screen.x);
  const Y = Math.round(screen.y);
  const g = fly.glow;
  drawTrail(ctx, project, fly);
  if (fly.depth === 0) {
    // far: just a faint point with the weakest glow
    if (g < 0.08) return;
    px(ctx, X, Y, g > 0.6 ? RAMP[4] : RAMP[3], Math.min(1, g * 1.6));
    glowPx(ctx, screen.x, screen.y, 6, RAMP[2], 0.45 * g);
    return;
  }
  // middle: a bright point with a lantern under it and a compact halo
  px(ctx, X, Y, g > 0.5 ? RAMP[5] : g > 0.15 ? RAMP[3] : RAMP[1]);
  if (g > 0.4) px(ctx, X, Y + 1, RAMP[2]);
  glowPx(ctx, screen.x, screen.y, 9, RAMP[2], 0.5 * g);
  glowPx(ctx, screen.x, screen.y, 3, RAMP[4], 0.5 * g);
}

// ---- the very faint screen-layer night haze ----------------------------------------------------

function drawNightGlow(ctx) {
  for (let y = 0; y < 54; y += 1) {
    const density = 0.14 * (1 - y / 54);
    for (let x = 0; x < 320; x += 2) {
      if (bayer(x, y) < density) px(ctx, x, y, NIGHT, 0.06 + 0.05 * (1 - y / 54));
    }
  }
}

// ---- wing beat cadence for the near sprites (whole frames per loop, upstream 30 fps) ------------

const WING_FRAMES = 360; // 30 fps * 12 s: an even number, so the beat closes with the loop

function wingBeatAt(p) {
  return Math.floor(((p * WING_FRAMES) % WING_FRAMES)) % 2;
}

// ---- sample contract ---------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + 12))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const phase = loopPhase(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const flies = fliesAtPhase(seed, phase);
  const beat = wingBeatAt(phase);

  const items = [];

  // ---- ground layer: the moonlight pools first, then the grass blades that stand in them ------
  items.push({
    id: "fireflies-meadow-light",
    layer: "ground",
    groundPoint: { x: 0, y: MEADOW.y[0] - 4 },
    draw(ctx, project) {
      drawLightPools(ctx, project, flies);
    },
  });
  items.push({
    id: "fireflies-meadow",
    layer: "ground",
    groundPoint: { x: 0, y: MEADOW.y[0] + 8 },
    draw(ctx, project) {
      drawBlades(ctx, bladeStates(seed, phase, flies, project));
    },
  });

  // ---- world layer: the fireflies themselves, one batch per real depth band -------------------
  for (const band of BANDS) {
    const bandFlies = flies.filter((fly) => fly.depth === band.depth);
    items.push({
      id: band.id,
      layer: "world",
      groundPoint: { x: 0, y: band.anchorY },
      draw(ctx, project) {
        for (const fly of bandFlies) {
          if (fly.depth === 2) flyNearGlint(ctx, project, fly, beat);
          else drawFirefly(ctx, project, fly);
        }
      },
    });
  }

  // ---- screen layer: the palest possible night air, painted after every world entry -----------
  items.push({
    id: "fireflies-night-glow",
    layer: "screen",
    draw(ctx) {
      drawNightGlow(ctx);
    },
  });

  return items;
}

/** A near firefly drawn upright in design space: body + wings at the projected world point. */
function flyNearGlint(ctx, project, fly, beat) {
  const screen = project(fly.world);
  const X = Math.round(screen.x);
  const Y = Math.round(screen.y);
  const g = fly.glow;
  drawTrail(ctx, project, fly);
  const dir = fly.dir;
  // dark abdomen / thorax, two blurred wings a frame apart (the beat is a whole number of frames per loop)
  px(ctx, X + dir, Y, RAMP[0]);
  px(ctx, X + dir * 2, Y, RAMP[0]);
  px(ctx, X, Y - 1 - beat, WING);
  px(ctx, X + dir, Y - 1 - beat, WING);
  px(ctx, X, Y, g > 0.3 ? RAMP[5] : RAMP[1]);
  px(ctx, X - dir, Y, g > 0.5 ? RAMP[4] : g > 0.15 ? RAMP[3] : RAMP[1]);
  if (g > 0.6) px(ctx, X - dir, Y + 1, RAMP[3]);
  if (g > 0.7)
    for (const [dx, dy] of [
      [0, -2],
      [0, 2],
      [-2, 0],
      [2, 0],
    ])
      px(ctx, X - dir + dx, Y + dy, RAMP[3], (g - 0.7) * 3);
  glowPx(ctx, screen.x, screen.y, 12, RAMP[2], 0.45 * g);
  glowPx(ctx, screen.x, screen.y, 5, RAMP[4], 0.5 * g);
  glowPx(ctx, screen.x, screen.y, 2.5, RAMP[5], 0.5 * g);
}

/** Side-view original player (vendored pixelfx fireflies, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg, // "sky", the original night backdrop
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

function annotate(fly, project) {
  const info = {
    i: fly.i,
    depth: fly.depth,
    bandId: fly.bandId,
    world: { ...fly.world },
    ground: { ...fly.ground },
    z: fly.world.z,
    glow: fly.glow,
    lit: fly.glow > 0.25,
    dark: fly.glow < 0.15,
    pulses: fly.pulses,
    two: fly.two,
    trail: fly.trail.map((point) => ({ ...point.world })),
    dir: fly.dir,
  };
  if (typeof project === "function") {
    info.screen = project(fly.world);
    info.groundScreen = project(fly.ground);
  }
  return info;
}

export const debug = Object.freeze({
  palette: RAMP,
  grassPalette: GRASS,
  steps: STEPS,
  stepsPerLoop: STEPS,
  loopPhase,
  bands: BANDS,
  lightRadius: LIGHT_RADIUS,
  trailStep: TRAIL_STEP,
  trailLength: TRAIL_LEN,
  pulse,
  /** Every firefly's state at one time (optionally with projected screen points). */
  fliesAt(t, options = {}) {
    const flies = fliesAtPhase(sanitizeSeed(options.seed, defaultSeed), loopPhase(t));
    return flies.map((fly) => annotate(fly, options.project));
  },
  /** One firefly's closed world path at an arbitrary loop fraction (for path-closure checks). */
  pathAt(t, slot, options = {}) {
    const def = flyDef(sanitizeSeed(options.seed, defaultSeed), slot);
    return flyPos(def, loopPhase(t));
  },
  /** The trail of one firefly (world points of its own past path). */
  trailAt(t, slot, options = {}) {
    const flies = fliesAtPhase(sanitizeSeed(options.seed, defaultSeed), loopPhase(t));
    const fly = flies[slot];
    return fly ? fly.trail.map((point) => ({ ...point.world, alpha: point.alpha })) : [];
  },
  /** The swaying blades + their tip lighting for one frame (needs the host projection). */
  bladesAt(t, options = {}) {
    const project = options.project;
    if (typeof project !== "function") throw new Error("fireflies.debug.bladesAt: options.project is required");
    const seed = sanitizeSeed(options.seed, defaultSeed);
    const phase = loopPhase(t);
    const flies = fliesAtPhase(seed, phase);
    return bladeStates(seed, phase, flies, project);
  },
  /** Dithered moonlight pools: their world ground point, glow and radius. */
  poolsAt(t, options = {}) {
    const project = options.project;
    return fliesAtPhase(sanitizeSeed(options.seed, defaultSeed), loopPhase(t))
      .filter((fly) => fly.glow >= 0.3 && fly.depth > 0)
      .map((fly) => ({
        i: fly.i,
        depth: fly.depth,
        world: { ...fly.ground },
        glow: fly.glow,
        radius: (fly.depth === 2 ? 8 : 5) * (0.8 + 0.4 * fly.glow),
        screen: typeof project === "function" ? project(fly.ground) : null,
      }));
  },
  timeline: Object.freeze({ duration, loop, steps: STEPS, stepsPerLoop: STEPS, wingFrames: WING_FRAMES }),
});