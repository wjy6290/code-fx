// Sample — Pixelfx water/water-orb, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/water/water-orb.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: a
// sphere of water floats and wobbles; a current circles inside it; it shines; light gathers on the floor under
// it; drips swell on its belly, fall and plink — a seamless 3 s loop.
//
// Oblique rebuild: the orb is a floating world item at a fixed site (bob in world z), its body a screen-facing
// lens drawn at the projected centre with a lit rim and a dark water interior, the current authored as streaks on
// a tilted screen plane inside it, spray motes split into far/near halves by world depth, and a light pool +
// caustic on the ground below. DRIP (1.5 s) divides the 3 s loop exactly, so two drips happen per cycle and the
// seam is exact.

import {
  clamp,
  disc,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  lightHalo,
  loopClock,
  mixHex,
  propSite,
  px,
  rand,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/water/water-orb.js";

export const id = "water-orb";
export const name = "水球";
export const referenceEffectId = "pixelfx:water/water-orb";
export const duration = 3.0;
export const loop = true;
export const defaultSeed = 2;
export const description = "悬浮的水球：中心在世界 z 上下浮动、球面有亮边与暗色水体、内部有倾斜的环流与气泡，周围水珠前后分层环绕，地面有焦散光斑，水球腹部每隔 1.5s 滴落一滴，3s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "水球上浮" },
  { t: 0.9, label: "内部环流经过亮面" },
  { t: 1.35, label: "水珠落向地面" },
  { t: 1.7, label: "地面焦散光斑" },
  { t: 2.3, label: "水球下沉" },
  { t: 2.9, label: "循环接缝" },
]);

const DUR = duration;
const RADIUS = 9; // world radius of the orb (screen px, since the camera has no z scale in the ground plane)
const CENTRE_Z = 30;
const BOB = 2;
const G = 700;
const DRIP = 1.5;
const LET = 0.5;
const SITE_OFFSET = Object.freeze({ x: 36, y: -10 });

export function waterOrbSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#061c33", "#0a3358", "#0f5580", "#1878a8", "#2fa3c8", "#62c9e0", "#a8ecf0", "#e8ffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = {
    seed,
    C,
    GLOW: mixHex(C[5], "#ffffff", 0.25),
    motes: motesOf(seed),
    bubbles: bubblesOf(seed),
    drips: dripsOf(seed),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Centre of the orb at a loop phase (world point). */
export const centreAt = (phase) => ({ x: 0, y: 0, z: CENTRE_Z + Math.sin(phase * TAU) * BOB });

/** Motes of spray on tilted orbits round the orb (world offsets + depth sign). */
function motesOf(seed) {
  return Array.from({ length: 7 }, (_, i) => ({ i, a: rand(seed, i, 10) * TAU, r: RADIUS + 5 + (i % 3) * 3, tilt: (i - 3) * 0.22 }));
}

/** Pure mote position at a loop phase; `front` is true for the near half (drawn over the orb). */
export function moteAt(seed, mote, phase) {
  const a = (mote.i / 7) * TAU + phase * TAU * (mote.i % 2 ? 1 : -1);
  const x = Math.cos(a) * mote.r;
  const zSign = Math.sin(a);
  const y = Math.sin(a) * mote.r * 0.28;
  void seed;
  return { x: x * Math.cos(mote.tilt), z: x * Math.sin(mote.tilt) + y, depth: zSign, a };
}

const BUBBLE_COUNT = 8;
function bubblesOf(seed) {
  return Array.from({ length: BUBBLE_COUNT }, (_, i) => ({ i, born: rand(seed, i, 20), life: 1 + 0.8 * rand(seed, i, 21), x: (rand(seed, i, 22) - 0.5) * 0.9, ph: rand(seed, i, 23) * TAU }));
}

function dripsOf(seed) {
  void seed;
  return [
    { id: 0, phase0: 0.05 },
    { id: 1, phase0: 0.55 }, // (0.05 + DRIP/DUR) — two drips per loop
  ];
}

/** Pure bead/drop state for the drip at loop phase `phase` (upstream DRIP/LET beat table, in world z). */
export function dripState(phase) {
  const local = phase * DUR; // 0..3
  const inCycle = local % DRIP;
  const cy = CENTRE_Z + Math.sin(phase * TAU) * BOB;
  const belly = cy - RADIUS; // the belly z (on the downward-facing side)
  if (inCycle < DRIP * LET) {
    const s = clamp(inCycle / (DRIP * LET - 0.2), 0, 1);
    return { stage: "bead", z: belly - 0.6 - s * 1.5, r: 0.8 + s * 1.2, s };
  }
  const f = inCycle - DRIP * LET;
  const z = belly - 3 - 0.5 * G * f * f;
  const land = z <= 0;
  return { stage: land ? "plink" : "fall", z: Math.max(0, z), f, since: land ? -z / (G * f) : 0, land };
}

// ---- drawing -------------------------------------------------------------------------------------

function drawGround(ctx, project, site, phase, table) {
  const C = table.C;
  const centre = centreAt(phase);
  // light gathers on the floor under the orb, with the orb's caustic
  const p = project({ x: site.x, y: site.y, z: 0 });
  groundDisc(ctx, project, site, RADIUS * 2.2, {
    step: 1.5,
    alphaAt: (u) => 0.28 * (1 - u) * (1 - u),
    colorAt: () => table.GLOW,
  });
  disc(ctx, p.x, p.y, 4, C[5], 0.35);
  disc(ctx, p.x - 1, p.y - 1, 3, "#ffffff", 0.5);
  disc(ctx, p.x + 1, p.y + 1, 2, C[6], 0.8);
  // drip ripple on the ground
  const drip = dripState(phase);
  if (drip.stage === "plink") {
    const since = drip.since;
    if (since < 0.4) {
      groundRing(ctx, project, site, { z: 0.4, radius: 1.5 + since * 18, thickness: 1, color: since < 0.05 ? "#ffffff" : C[5], alpha: 1.1 * (1 - since / 0.4) });
    }
  }
  void centre;
}

function drawOrbBack(ctx, project, site, phase, table) {
  const C = table.C;
  const centre = centreAt(phase);
  const c = project({ x: site.x + centre.x, y: site.y + centre.y, z: centre.z });
  // far motes behind the orb
  for (const mote of table.motes) {
    const m = moteAt(table.seed, mote, phase);
    if (m.depth >= 0) continue;
    px(ctx, c.x + m.x, c.y + m.z, C[4]);
  }
  lightHalo(ctx, project, { x: site.x, y: site.y, z: centre.z }, RADIUS * 3, C[4], 0.26 + 0.05 * Math.sin(phase * TAU * 2));
}

function drawOrb(ctx, project, site, phase, table) {
  const C = table.C;
  const centre = centreAt(phase);
  const c = project({ x: site.x + centre.x, y: site.y + centre.y, z: centre.z });
  const R = RADIUS;
  const T = phase * TAU;
  // the body: see-through water, deeper toward the bottom; the floor seen upside down through its lower half
  for (let dy = -R - 1; dy <= R + 1; dy++) {
    const half = Math.floor(Math.sqrt(Math.max(0, R * R - dy * dy)));
    if (half < 1) continue;
    for (let dx = -half; dx <= half; dx++) {
      const d = Math.hypot(dx, dy);
      const q = d / R;
      const lit = (-dx - dy) / Math.SQRT2 / Math.max(0.5, d);
      let col;
      if (q > 0.88) col = lit > 0.35 ? "#ffffff" : lit > -0.2 ? C[5] : C[3];
      else {
        const gather = Math.max(0, (dx + dy) / Math.SQRT2 / R) * q;
        col = gather > 0.45 ? C[4] : gather > 0.25 ? C[3] : q > 0.7 ? C[2] : C[1];
      }
      px(ctx, c.x + dx, c.y + dy, col, q > 0.88 ? 1 : gatherAlpha(q));
    }
  }
  // the current inside: streaks circling on a tilted plane, bright where they pass in front
  for (let k = 0; k < 3; k++) {
    const rr = R * (0.4 + 0.2 * k);
    const tilt = -0.5 + k * 0.35;
    const spin = T * (k % 2 ? -2 : 3) + k * 2;
    const steps = Math.round(rr * 6.3);
    for (let sIdx = 0; sIdx < steps; sIdx++) {
      const s = sIdx / steps;
      const a = spin + s * TAU;
      const x = Math.cos(a) * rr;
      const z = Math.sin(a);
      const y = x * Math.sin(tilt) * 0.6 + z * rr * 0.62;
      const dash = (s * 3 + k * 0.3) % 1;
      if (dash > 0.62) continue;
      px(ctx, c.x + x * Math.cos(tilt), c.y + y, z > 0 ? (dash < 0.1 ? "#ffffff" : dash < 0.4 ? C[6] : C[5]) : C[3], z > 0 ? 0.9 : 0.55);
    }
  }
  // bubbles drifting up inside it
  for (const bubble of table.bubbles) {
    const age = ((((phase - bubble.born) % 1) + 1) % 1) * DUR * 0.6;
    if (age >= bubble.life) continue;
    const k = age / bubble.life;
    const x = bubble.x * R + Math.sin(age * 4 + bubble.ph) * 1.5;
    const y = R * 0.6 - k * R * 1.2;
    if (Math.hypot(x, y) > R * 0.8) continue;
    px(ctx, c.x + x, c.y + y, k < 0.8 ? C[6] : "#ffffff", 0.9);
    if (Math.sin(age * 7 + bubble.ph) > 0.6) px(ctx, c.x + x + 1, c.y + y, C[5]);
  }
  // the shine: a bright crescent up on the left, a small refracted glint low on the right
  for (let i = 0; i < 10; i++) {
    const a = Math.PI * 1.12 + (i / 10) * Math.PI * 0.28;
    px(ctx, c.x + Math.cos(a) * R * 0.74, c.y + Math.sin(a) * R * 0.74, i > 2 && i < 7 ? "#ffffff" : C[6]);
  }
  px(ctx, c.x - Math.round(R * 0.45), c.y - Math.round(R * 0.62), "#ffffff");
  px(ctx, c.x + Math.round(R * 0.48), c.y + Math.round(R * 0.5), C[6]);
  // where the lens brings the light to a point, low on the far side: a bright fleck pulsing
  const fx = c.x + Math.round(R * 0.36);
  const fy = c.y + Math.round(R * 0.4);
  disc(ctx, fx, fy, 1.6, C[6], 1);
  px(ctx, fx, fy, "#ffffff");
  glowPx(ctx, fx, fy, 7, C[5], 0.4 * (0.8 + 0.2 * Math.sin(T * 4)));
  // the drip bead swelling on its belly
  const drip = dripState(phase);
  if (drip.stage === "bead") {
    const p = project({ x: site.x, y: site.y, z: drip.z });
    disc(ctx, p.x, p.y, drip.r, C[5], 0.9);
    px(ctx, p.x - 1, p.y, C[6]);
    px(ctx, p.x, p.y, C[6]);
    glowPx(ctx, p.x, p.y, 3, C[5], 0.3);
  } else if (drip.stage === "fall") {
    const p = project({ x: site.x, y: site.y, z: drip.z });
    px(ctx, p.x, p.y, "#ffffff");
    px(ctx, p.x, p.y - 2, C[6]);
    glowPx(ctx, p.x, p.y, 3, C[5], 0.25);
  }
  glowPx(ctx, c.x, c.y, R * 1.4, C[5], 0.2);
  glowPx(ctx, c.x - R * 0.4, c.y - R * 0.5, 5, "#ffffff", 0.22);
}

function gatherAlpha(q) {
  return q > 0.55 ? 0.55 + 0.25 * (q - 0.55) : 0.35 + 0.3 * q;
}

function drawOrbFront(ctx, project, site, phase, table) {
  const C = table.C;
  const centre = centreAt(phase);
  const c = project({ x: site.x, y: site.y, z: centre.z });
  // near motes in front of the orb
  for (const mote of table.motes) {
    const m = moteAt(table.seed, mote, phase);
    if (m.depth < 0) continue;
    px(ctx, c.x + m.x, c.y + m.z, "#ffffff");
    px(ctx, c.x + m.x - (mote.i % 2 ? -1 : 1), c.y + m.z, C[5]);
    glowPx(ctx, c.x + m.x, c.y + m.z, 3, C[5], 0.3);
  }
  // the drip ripple on the ground is ground layer; its white plink fleck belongs here
  const drip = dripState(phase);
  if (drip.stage === "plink" && drip.since < 0.08) {
    const p = project({ x: site.x, y: site.y, z: 0.4 });
    px(ctx, p.x, p.y, "#ffffff");
  }
}

function drawLight(ctx, project, site, phase, table) {
  const centre = centreAt(phase);
  const c = project({ x: site.x, y: site.y, z: centre.z });
  lightHalo(ctx, project, { x: site.x, y: site.y, z: centre.z - RADIUS }, 14, table.C[5], 0.16);
  // light gathers on the floor under it
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 20, table.C[4], 0.14);
  void c;
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = waterOrbSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("water-orb-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("water-orb-back", groundPoint, (ctx, project) => drawOrbBack(ctx, project, site, phase, table)),
    worldItem("water-orb-body", groundPoint, (ctx, project) => drawOrb(ctx, project, site, phase, table)),
    worldItem("water-orb-front", groundPoint, (ctx, project) => drawOrbFront(ctx, project, site, phase, table)),
    worldItem("water-orb-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, radius: RADIUS, centreZ: CENTRE_Z, bob: BOB, drip: DRIP, let: LET, gravity: G, siteOffset: SITE_OFFSET }),
  waterOrbSiteOf,
  centreAt,
  moteAt,
  dripState,
  tablesFor,
  particles: Object.freeze({ motes: 7, bubbles: BUBBLE_COUNT }),
});