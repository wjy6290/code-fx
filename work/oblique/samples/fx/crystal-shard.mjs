// Sample — Pixelfx pickups/crystal-shard, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/pickups/crystal-shard.js` at 5294518c (vendored copy, see
// ../vendor/pixelfx/PROVENANCE.md). Beats kept: a broken amber shard hovers and sways over its floor shadow —
// chipped uneven faces, its top sheared off, light pulsing up through glowing cracks and flaring out of the break,
// splinters orbiting it on a tilted ring, and a warm pool of amber light on the floor.
//
// Oblique rebuild:
//   * the shard is a fixed world point: `site = target feet at t=0 + a fixed offset`; `resolveAnchor` is only
//     queried at t=0, so a moving target cannot drag the relic;
//   * the floor content (the blob shadow, the amber light pool and the pulsing floor ring) lives in
//     `layer:"ground"` at that same world (x,y) — the shadow is a projected ground disc and therefore shrinks and
//     fades as the shard rises (the bob is a real world z, asserted by the suite);
//   * the shard body is a `layer:"world"` billboard around `project({ x, y, z })`; it is not a screen sprite: all
//     of its pixels hang off the projected world point and move up/down with the world z bob. Its facets, the
//     sheared break face, the cracks and the break flare are a re-authored pixel-art solid (prism + cap + chipped
//     edges), not the upstream `drawGem` call; the crack pulse and break flare use a smooth 2-pulses-per-loop
//     function so the 3.2 s loop stays perfectly periodic;
//   * three splinters orbit on a tilted world-space ring (real world z, sorted far-to-near), and the embers thrown
//     out of the break are world points whose z only grows. Frame time is quantised to integer milliseconds and
//     reduced modulo the cycle, so `frameAt(t) === frameAt(t + duration)` holds bit-exactly.

import { TAU, clamp, fitPalette, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, groundDisc, groundRing, px, projectWorld, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/pickups/crystal-shard.js";

export const id = "crystal-shard";
export const name = "破碎晶片";
export const referenceEffectId = "pixelfx:pickups/crystal-shard";
export const duration = 3.2;
export const loop = true;
export const defaultSeed = 8;
export const description =
  "固定世界点的破碎琥珀晶片：缺口不齐的切面、削断的顶部、裂缝里的光每循环两次上爬并从断口喷出、三枚碎片绕体环绕，地面影随悬浮高度收缩变淡，贴地琥珀光池与脉动地环，3.2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.36, label: "悬浮摇摆" },
  { t: 0.94, label: "裂缝光上爬" },
  { t: 1.52, label: "断口喷光" },
  { t: 2.06, label: "碎片绕体" },
  { t: 2.62, label: "第二次脉冲" },
  { t: 3.06, label: "循环接缝" },
]);

// ---- timeline ------------------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe frame time: quantised to whole ms, reduced modulo the cycle. frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

// ---- palette (upstream default amber ramp) -------------------------------------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#1a0a04", "#3e1606", "#702a08", "#a8480c", "#e07818", "#ffa838", "#ffd890", "#ffffff"];
const C = fitPalette(REF_PALETTE, 8);
const INK = "#140804";

// ---- fixed world site ----------------------------------------------------------------------------

/** The relic hovers this far (world units) from the target's feet *at t=0* — a fixed world point. */
export const SITE_OFFSET = Object.freeze({ x: -108, y: 40 });

/** World ground point of the relic. Only queries the anchor at t=0, so a moving actor cannot drag it. */
export function siteOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "target", "feet", 0, { x: 0, y: 0, z: 0 });
  return { x: feet.x + SITE_OFFSET.x, y: feet.y + SITE_OFFSET.y, z: 0 };
}

// ---- hover pose / shadow / pulse (pure functions of the loop phase) ------------------------------

const HOVER_Z = 22; // world height of the shard's centre
const BOB = 1.8; // world z bob amplitude
const SPLINTER_COUNT = 3;
const EMBER_COUNT = 7;
const P2 = DUR / 2; // the upstream half-cycle: one pulse + one break flare
const TILT = 0.18; // the shard is seen from a little above (only used to project its own cracks)

/** Hover pose at a loop phase: real world z bob + the swaying spin of the shard. */
export function poseAt(phase) {
  const sin = Math.sin(phase * TAU);
  return { z: HOVER_Z + BOB * sin, spin: 0.3 + 0.62 * sin, lift: 0.5 + 0.5 * sin };
}

/** Floor shadow at a loop phase: higher shard => smaller, thinner shadow (inverse of the bob). */
export function shadowAt(phase) {
  const { lift } = poseAt(phase);
  return { radius: 8.4 - 2.4 * lift, alpha: 0.62 - 0.3 * lift };
}

/**
 * The light pulse inside the crystal. Upstream is a linear sawtooth that resets twice a loop; here it is a smooth
 * rise-and-fall (a full cosine) with the same two-pulses-per-cycle cadence, so the loop seam never jumps:
 * s0 climbs from below the bottom (-0.25) to past the top (1.35), and the break flare peaks twice a loop.
 */
export function pulseAt(phase) {
  const s0 = -0.25 + 1.6 * (0.5 - 0.5 * Math.cos(phase * TAU * 2));
  const inside = Math.exp(-(((s0 - 0.45) / 0.45) ** 2));
  // like upstream's sawtooth `climb`, the light only flares out of the break on the way up: one flare per pulse
  const climbing = Math.sin(phase * TAU * 2) >= 0;
  const breakFlare = climbing ? clamp(1 - Math.abs(s0 - 1.05) / 0.18) : 0;
  return { s0, inside, breakFlare };
}

/** World point of the sheared break: the light/embers leave the crystal here (real world x/z). */
export function breakWorldOf(site, phase) {
  const pose = poseAt(phase);
  const spin = pose.spin;
  return {
    x: site.x + 2.4 * Math.cos(spin) + 1.2,
    y: site.y,
    z: pose.z + 12.5 + 2.2 * Math.sin(spin),
  };
}

/** The three splinters on their tilted ring: real world points, far half first when drawn. */
export function splintersAt(site, phase) {
  const pose = poseAt(phase);
  return Array.from({ length: SPLINTER_COUNT }, (_, i) => {
    const a = phase * TAU + (i * TAU) / SPLINTER_COUNT;
    const s = Math.sin(a);
    return {
      i,
      angle: a,
      sin: s,
      front: s > 0,
      world: {
        x: site.x + Math.cos(a) * 15,
        y: site.y + s * 2.4,
        z: pose.z + s * 5 - Math.cos(a) * 1.4,
      },
      size: 3 + 1.6 * ((s + 1) / 2),
      alpha: s > 0 ? 0.95 : 0.6,
    };
  });
}

/** Seed table for the embers thrown out of the break. */
export function embersOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: EMBER_COUNT }, (_, i) => ({
    i,
    // birth time inside the half-cycle; the upstream `burst` sits at 1.27 s of its half-cycle,
    // here the smooth pulse's break flare peaks at phase 0.1787 / 0.6787 => t = 0.572 s / 2.172 s
    born: 0.572 + rand(S, i, 31) * 0.12,
    life: 0.6 + rand(S, i, 32) * 0.45,
    dx: (rand(S, i, 33) - 0.5) * 4,
    rise: 10 + rand(S, i, 34) * 12,
    sway: rand(S, i, 35) * TAU,
  }));
}

/** Pure state of one ember at a loop phase: born at a fixed phase, rises in real world z, fades. */
export function emberAt(site, ember, phase) {
  const t = phase * DUR;
  const at = (((t - ember.born) % P2) + P2) % P2;
  if (at >= ember.life) return null;
  const u = at / ember.life;
  const breakWorld = breakWorldOf(site, phase);
  return {
    age: at,
    u,
    world: {
      x: breakWorld.x + ember.dx + Math.sin(at * 5 + ember.sway) * 2 * u,
      y: site.y,
      z: breakWorld.z + ember.rise * at,
    },
    alpha: (1 - u) * (u < 0.15 ? u / 0.15 : 1),
  };
}

// ---- drawing: ground layer (shadow, amber pool, pulsing floor ring) -------------------------------

function drawShadow(ctx, project, site, phase) {
  const shadow = shadowAt(phase);
  groundDisc(ctx, project, site, shadow.radius, {
    step: 1,
    alphaAt: (u) => shadow.alpha * 1.15 * (1 - u * u),
    colorAt: () => INK,
  });
}

function drawFloor(ctx, project, site, phase) {
  const pulse = pulseAt(phase);
  // the amber light the shard throws on the floor
  groundDisc(ctx, project, site, 21, {
    step: 2,
    alphaAt: (u) => 0.26 * (1 - u) * (1 - u),
    colorAt: () => C[4],
  });
  groundDisc(ctx, project, site, 9, {
    step: 1,
    alphaAt: (u) => 0.4 * (1 - u),
    colorAt: (u) => (u < 0.5 ? C[5] : C[4]),
  });
  // a thin floor ring breathing with the crack pulse
  groundRing(ctx, project, site, {
    radius: 6.4 + 1.6 * pulse.inside,
    color: pulse.inside > 0.6 ? C[6] : C[5],
    alpha: 0.3 * (0.35 + 0.65 * pulse.inside),
    segments: 40,
  });
  // light caught in front of the relic
  groundDisc(ctx, project, { x: site.x, y: site.y + 8 }, 12, {
    step: 2,
    alphaAt: (u) => 0.16 * (1 - u) * (1 - u),
    colorAt: () => C[5],
  });
}

// ---- drawing: the shard body (world billboard) ---------------------------------------------------

const TOP = -19;
const CAP = -9;
const WAIST = 6;
const BOT = 15;

function halfWidth(ly) {
  if (ly <= CAP) {
    const u = (ly - TOP) / (CAP - TOP);
    return 1.2 + 4.8 * u;
  }
  if (ly <= WAIST) return 7.0 + 0.5 * Math.cos(ly * 0.8);
  const u = (ly - WAIST) / (BOT - WAIST);
  return Math.max(2.1, 7.0 * (1 - u * 0.82));
}

/** Project a crack point from the shard's own frame (x right, y up, z towards viewer) to billboard pixels. */
function crackScreen(point, spin) {
  const [u, v, w] = point;
  const ca = Math.cos(spin);
  const sa = Math.sin(spin);
  const xr = u * ca - w * sa;
  const zr = u * sa + w * ca;
  return { x: xr, y: -(v * Math.cos(TILT) - zr * Math.sin(TILT)), v };
}

const CRACKS = [
  [
    [0.5, -9, 0.3],
    [-0.8, -5, 0.5],
    [0.6, -1, 0.2],
    [-0.4, 3, 0.6],
    [1.4, 6.5, 0.4],
    [2.2, 8.5, 0.6],
  ],
  [
    [0.6, -1, 0.2],
    [2.4, 1.5, 1],
    [3.4, 4.2, 1.2],
  ],
  [
    [-0.4, 3, 0.6],
    [-2, 6.5, 0.4],
    [-2.6, 10.5, 0.2],
    [-2.4, 14.5, 0.1],
  ],
  [
    [-0.8, -5, 0.5],
    [-2.8, -3, 0.8],
  ],
];

/**
 * Rasterise the broken shard into a local pixel mask (offset from the projected body centre), then paint the dark
 * outline, the facet shading, the sheared break face and the pulsing cracks. Everything is whole design pixels.
 */
function drawShard(ctx, cx, cy, spin, pulse, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const mask = new Map();
  const b1 = 0.5 * Math.sin(spin);
  const b2 = 0.5 * Math.sin(spin + 2.2);
  const lo = Math.min(b1, b2);
  const hi = Math.max(b1, b2);
  for (let ly = TOP; ly <= BOT; ly += 1) {
    const hw = halfWidth(ly);
    const hwL = Math.max(1, Math.round(hw * (1 + 0.1 * Math.sin(ly * 1.3 + spin * 0.7))));
    const hwR = Math.max(1, Math.round(hw * (1 + 0.11 * Math.cos(ly * 1.05 - spin * 0.5))));
    for (let lx = -hwL; lx <= hwR; lx += 1) {
      // the sheared top: the cap is cut off along a slanted fracture line
      const cut = TOP + 4 + (lx + hwL) * 0.42;
      if (ly < cut) continue;
      // chipped corners: whole pixels bitten out of the side edges
      if ((lx === -hwL || lx === hwR) && rand(S, ly + 60, 7) > 0.8) continue;
      let color;
      if (ly <= CAP) {
        // the cap: three facets, the one turned to the light is brightest
        const zone = lx < lo * hw ? 0 : lx < hi * hw ? 1 : 2;
        color = zone === 0 ? C[5] : zone === 1 ? C[2] : C[4];
        if (Math.abs(ly - cut) < 1.4) color = C[6]; // the fresh break catches the light
      } else if (ly <= WAIST) {
        // the prism body: a dark left facet, a lit middle facet and a mid right facet, all moving with the spin
        const zone = lx < lo * hw ? 0 : lx < hi * hw ? 1 : 2;
        color = zone === 0 ? C[2] : zone === 1 ? C[5] : C[3];
        // the lit ridge where the middle facet turns away
        if (Math.abs(lx - lo * hw) < 0.8) color = C[7];
        else if (Math.abs(lx - hi * hw) < 0.8) color = C[4];
      } else {
        // the pointed pavilion: darker, light bouncing up through the stone
        const u = (ly - WAIST) / (BOT - WAIST);
        color = u > 0.55 ? C[1] : lx < lo * hw ? C[2] : C[3];
        if (Math.abs(lx) < 1 && u < 0.6) color = C[4];
      }
      mask.set(`${lx},${ly}`, color);
    }
  }
  // dark ink outline around everything the body covers (1 px, 4-neighbour, corners filled by the facet pass)
  const outline = [];
  for (const key of mask.keys()) {
    const [lx, ly] = key.split(",").map(Number);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nk = `${lx + dx},${ly + dy}`;
      if (!mask.has(nk)) outline.push(nk);
    }
  }
  for (const key of outline) {
    const [lx, ly] = key.split(",").map(Number);
    px(ctx, cx + lx, cy + ly, INK);
  }
  // the sheared break face: a bright, slightly noisy fracture line across the cut
  for (const [key, color] of mask) {
    const [lx, ly] = key.split(",").map(Number);
    px(ctx, cx + lx, cy + ly, color);
    if (color === C[6] && rand(S, lx + 40, ly + 80) > 0.35) px(ctx, cx + lx, cy + ly, C[7]);
  }
  // the cracks: only inside the silhouette, brightest where the pulse is (two pulses a loop)
  const s0 = pulse.s0;
  for (const crack of CRACKS) {
    for (let i = 1; i < crack.length; i += 1) {
      const a = crackScreen(crack[i - 1], spin);
      const b = crackScreen(crack[i], spin);
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
      for (let j = 0; j <= n; j += 1) {
        const u = j / n;
        const x = Math.round(a.x + (b.x - a.x) * u);
        const y = Math.round(a.y + (b.y - a.y) * u);
        if (!mask.has(`${x},${y}`)) continue;
        const h = a.v + (b.v - a.v) * u;
        const bright = 0.3 + Math.exp(-((((h + 9) / 22 - s0) / 0.14) ** 2));
        px(ctx, cx + x, cy + y, bright > 0.9 ? "#ffffff" : bright > 0.55 ? C[6] : C[5]);
        if (j % 4 === 0 && bright > 0.5) glowPx(ctx, cx + x, cy + y, 2 + 3 * bright, C[5], 0.16 * bright);
      }
    }
  }
  // lit from within: the heart of the stone glows while the pulse passes through it
  glowPx(ctx, cx, cy - 1, 9, C[5], 0.24 * pulse.inside);
}

function drawBody(ctx, project, site, phase, seed) {
  const pose = poseAt(phase);
  const pulse = pulseAt(phase);
  const center = project({ x: site.x, y: site.y, z: pose.z });
  drawShard(ctx, Math.round(center.x), Math.round(center.y), pose.spin, pulse, seed);
  // when the pulse reaches the break it flares out of the sheared face
  const flare = pulse.breakFlare;
  if (flare > 0) {
    const bp = projectWorld(project, breakWorldOf(site, phase));
    sparkle(ctx, bp.x, bp.y, Math.max(1, Math.round(3.5 * flare)), "#ffffff", C[6], 0.8 * flare);
    glowPx(ctx, bp.x, bp.y, 5 + 7 * flare, C[5], 0.42 * flare);
  }
}

// ---- drawing: splinters / embers / halo (world layer) ---------------------------------------------

function drawSplinter(ctx, project, item) {
  const p = projectWorld(project, item.world);
  const sa = Math.sin(item.angle * 2 + item.i * 1.7);
  const ca = Math.cos(item.angle * 2 + item.i * 1.7);
  const len = Math.max(2, Math.round(item.size));
  for (let d = -len; d <= len; d += 1) {
    const side = d < 0 ? -1 : 1;
    const color = item.front ? (side > 0 ? C[6] : C[4]) : Math.abs(d) > len - 1 ? C[1] : C[3];
    px(ctx, p.x + ca * d * 0.9, p.y + sa * d * 0.9, color, item.alpha);
  }
  px(ctx, p.x, p.y, item.front ? C[7] : C[4], item.alpha);
  glowPx(ctx, p.x, p.y, 5 + 3 * ((item.sin + 1) / 2), C[5], (item.front ? 0.3 : 0.16) * (0.6 + 0.4 * ((item.sin + 1) / 2)));
}

function drawSplinters(ctx, project, site, phase, front) {
  for (const item of splintersAt(site, phase)) {
    if (item.front !== front) continue;
    drawSplinter(ctx, project, item);
    if (front && item.sin > 0.92) {
      const p = projectWorld(project, item.world);
      sparkle(ctx, p.x - 1, p.y - 1, Math.round(((item.sin - 0.92) / 0.08) * 2.5), "#ffffff", C[6], 0.5);
    }
  }
}

function drawEmbers(ctx, project, site, phase, seed) {
  for (const ember of embersOf(seed)) {
    const st = emberAt(site, ember, phase);
    if (!st) continue;
    const p = projectWorld(project, st.world);
    const color = st.u < 0.3 ? "#ffffff" : st.u < 0.6 ? C[6] : C[5];
    px(ctx, p.x, p.y, color, clamp(st.alpha));
    px(ctx, p.x, p.y - 1, C[5], clamp(st.alpha * 0.6));
    glowPx(ctx, p.x, p.y, 3, C[5], 0.3 * clamp(st.alpha));
  }
}

function drawLight(ctx, project, site, phase) {
  const pose = poseAt(phase);
  const pulse = pulseAt(phase);
  const center = project({ x: site.x, y: site.y, z: pose.z });
  glowPx(ctx, center.x, center.y, 16, C[4], 0.12 + 0.08 * pulse.inside);
  glowPx(ctx, center.x, center.y, 26, C[3], 0.06);
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { time, phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const site = siteOf(resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  return [
    {
      id: "crystal-shadow",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawShadow(ctx, project, site, phase);
      },
    },
    {
      id: "crystal-floor",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawFloor(ctx, project, site, phase);
      },
    },
    {
      id: "crystal-splinters-back",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawSplinters(ctx, project, site, phase, false);
      },
    },
    {
      id: "crystal-body",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawBody(ctx, project, site, phase, seed);
      },
    },
    {
      id: "crystal-embers",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawEmbers(ctx, project, site, phase, seed);
      },
    },
    {
      id: "crystal-splinters-front",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawSplinters(ctx, project, site, phase, true);
      },
    },
    {
      id: "crystal-light",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawLight(ctx, project, site, phase);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx crystal-shard, MIT) for the horizontal reference canvas. */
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
    duration: DUR,
    durationMs: DUR_MS,
    loop: true,
    siteOffset: SITE_OFFSET,
    hoverZ: HOVER_Z,
    bob: BOB,
    halfCycle: P2,
    splinterCount: SPLINTER_COUNT,
    emberCount: EMBER_COUNT,
    bodyRows: Object.freeze({ top: TOP, cap: CAP, waist: WAIST, bottom: BOT }),
  }),
  loopTime,
  siteOf,
  poseAt,
  shadowAt,
  pulseAt,
  breakWorldOf,
  splintersAt,
  embersOf,
  emberAt,
});