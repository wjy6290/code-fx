// Sample — pixelfx water/rain-splash, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/water/rain-splash.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the rain streak recipe there follows Sprite Fusion's open-source
// rain, MIT, Hugo Duprez). Beats kept: big drops fall into a close puddle, each landing throws a crown of fingers,
// the crown tears into beads that arc out and plink down with their own little rings, a rebound jet bounces back
// up the middle, the rings keep spreading and interfere, fine rain dimples the water, and a warm lamp's reflection
// shimmers on the surface. The 2.4 s cycle is unchanged.
//
// Oblique rebuild:
//   * the puddle is a *fixed world water patch* centred on `novaOrigin` (the caster's feet@0 — a cast is committed
//     to that ground point), radius ~70 world units; nothing in the effect reads `facing`, so the eight ground
//     directions draw exactly the same frame (asserted by the suite);
//   * every landing site is a fixed world (x, y) inside the patch, every crown/jet/bead carries a real height z and
//     is projected through the host `project`; the expanding rings are projected world circles (not squashed
//     screen ellipses), and the bright near half is only a lighting emphasis at the same world points;
//   * strict period: the frame is derived from `loopClock(t, 2.4)`'s quantised phase only. Each drop's age is
//     `wrap01(phase - t0Phase) * duration`, so `frameAt(t)` and `frameAt(t + 2.4)` are bit-identical and the seam
//     is just another moment of the same continuous motion;
//   * the upstream 176x80 close-up is re-authored at scene scale (z quantities are scaled by 1/0.85 so the
//     projected heights match the original design pixels).

import {
  PAL,
  TAU,
  clamp,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  loopClock,
  novaOrigin,
  projectWorld,
  px,
  rand,
  sanitizeSeed,
  sparkle,
  tabulate,
  worldItem,
  wrap01,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/water/rain-splash.js";

export const id = "rain-splash";
export const name = "雨滴溅落";
export const referenceEffectId = "pixelfx:water/rain-splash";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 9;
export const description =
  "固定水面（施法者脚下 r≈70）：大颗雨滴带真实高度落下 → 落点炸出冠状水花与回弹水柱，水珠抛物线抛洒、二次落点起涟漪 → 同心涟漪交叠、细雨点、灯影在水面晃动；2.4s 严格周期。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "第一颗雨滴入水 / 水冠张开" },
  { t: 0.62, label: "水冠撕成水珠 / 回弹水柱" },
  { t: 1.1, label: "同心涟漪交叠" },
  { t: 1.55, label: "灯影扫过水面" },
  { t: 1.95, label: "细雨点密拍水面" },
  { t: 2.38, label: "接缝前的最后一轮水冠" },
]);

// ---- timeline / geometry (seconds, world units) -------------------------------------------------
const DUR = duration;
const N = 8; // big drops per cycle (upstream N = 8)
const R = 70; // puddle radius around novaOrigin (upstream RX = 92 design px re-mapped into the frame)
const Z = 1 / 0.85; // upstream design px -> world z (the camera draws 0.85 px per world unit of height)
const GRAV = 640 * Z; // upstream G = 640 px/s^2
const FALL = 520 * Z; // upstream: drops enter ~520 px/s
const CROWN_T = 0.3; // the crown's life
const RING_LIFE = 1.8; // a ring lives 1.8 s of the 2.4 s cycle
const SPLASH_LIFE = 0.3; // upstream splash candidates older than 0.3 s are gone
const DIMPLE_N = 16; // finer rain dimpling the water (upstream cycle(t, D, 16, ...))

const WATER = fitPalette(PAL.water, 8);
const FOAM = fitPalette(PAL.foam, 7);

/** The fixed water patch centre: the caster's feet when the cast began. */
export function centerOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

// ---- deterministic tables -----------------------------------------------------------------------
//
// Every big drop is a fixed world landing point with a fixed landing phase; the crown, the rebound jet, the beads
// and the beads' own plinks are all functions of that drop's age, so the whole patch is a pure function of the loop
// phase (no per-frame state, no ordering-dependent randomness).

/** The N big drops: fixed landing site inside the patch, fixed landing time, fixed crown/jet heights. */
export function dropsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let i = 0; i < N; i += 1) {
    const a = rand(S, i, 1) * TAU;
    const d = R * 0.8 * Math.sqrt(rand(S, i, 2));
    const t0 = ((i + 0.25 * rand(S, i, 3)) / N) * DUR; // upstream: ((i + .25 rand) / N) * D
    list.push({
      i,
      x: Math.cos(a) * d,
      y: Math.sin(a) * d,
      r: d,
      t0,
      t0Phase: t0 / DUR,
      H: (10 + 4 * rand(S, i, 4)) * Z, // crown height, upstream 10-14 px
      J: (7 + 4 * rand(S, i, 5)) * Z, // rebound jet, upstream 7-11 px
      spin: rand(S, i, 6) * TAU,
    });
  }
  return list;
}

/** The finer rain dimples: fixed world landing sites with fixed landing phases. */
export function dimplesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, DIMPLE_N, 30, (r, i) => {
    const a = r.range(0, TAU);
    const d = R * 0.86 * Math.sqrt(r.next());
    return { i, x: Math.cos(a) * d, y: Math.sin(a) * d, born: r.next(), seed: r.next() };
  });
}

/** A crown's height at its age (0..0.3) — upstream `crownH`. */
export function crownHeight(age, H) {
  return age < CROWN_T ? H * Math.pow(Math.sin(Math.PI * clamp(age / CROWN_T)), 0.8) * (age < 0.12 ? 1 : 1) : 0;
}
/** The crown's foot radius at its age — upstream `crownR`. */
export function crownFoot(age) {
  return 1.5 + 4.5 * Math.sqrt(clamp(age / CROWN_T));
}
/** The rebound jet's height at its age (0.26..0.56) — upstream `jetH`. */
export function jetHeight(age, J) {
  return age > 0.26 && age < 0.56 ? J * Math.sin((Math.PI * (age - 0.26)) / 0.3) : 0;
}
/** A main ring's radius at its age — upstream `ringR`. */
export function ringRadius(age) {
  return 3 + 34 * Math.pow(clamp(age / RING_LIFE), 0.7);
}
/** A main ring's strength at its age — upstream `ringK` (0 before the hit, fades out over the 1.8 s life). */
export function ringPower(age) {
  return age < RING_LIFE ? 1.3 * Math.pow(1 - age / RING_LIFE, 1.3) * Math.min(1, age / 0.06) : 0;
}
/** The beads torn off a crown, per drop: they arc out under gravity and plink back down. */
export function beadsOf(drop, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let f = 0; f < 10; f += 2) {
    const k = drop.i * 10 + f;
    const a = drop.spin + (f / 10) * TAU;
    const tipH = crownHeight(0.16, drop.H) * (0.75 + 0.25 * rand(S, k, 7));
    const r0 = crownFoot(0.16) + tipH * 0.35;
    const v = (22 + 18 * rand(S, k, 8)) * (1 + Z * 0.1);
    const vh = (40 + 30 * rand(S, k, 9)) * Z;
    const land = (vh + Math.sqrt(vh * vh + 2 * GRAV * tipH)) / GRAV; // from z = tipH at t = 0.16
    out.push({ f, a, tipH, r0, v, vh, land, born: 0.16, life: 0.16 + land + 0.35 });
  }
  return out;
}

/** Age of a drop at loop phase `phase` (seconds since its landing). */
export const ageOf = (phase, drop) => wrap01(phase - drop.t0Phase) * DUR;

/** Per-drop pure state at a loop phase: age, falling streak height, crown, jet, ring — used by draw + suite. */
export function dropStatesAt(t, seed = defaultSeed) {
  const phase = phaseOf(t);
  const drops = dropsOf(seed);
  return drops.map((drop) => {
    const age = ageOf(phase, drop);
    const pre = DUR - age; // time until it lands again
    return {
      i: drop.i,
      age,
      pre,
      fallingZ: pre < 0.14 ? pre * FALL : null,
      crownH: crownHeight(age, drop.H),
      foot: crownFoot(age),
      jetH: jetHeight(age, drop.J),
      ringR: ringRadius(age),
      ringK: ringPower(age),
    };
  });
}

/** Quantised loop clock (same value for t and t + duration). */
export const phaseOf = (t) => loopClock(t, DUR).phase;

// ---- drawing: the water patch + the shimmering lamp reflection -----------------------------------

function drawPool(ctx, project, site, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const breathe = 0.5 + 0.5 * Math.sin(phase * TAU * 2 + rand(S, 1, 40) * TAU);
  // dark see-through water: the far part holds a little of the sky
  groundDisc(ctx, project, site, R, {
    step: 3,
    alphaAt: (u, wx, wy) => {
      const far = clamp(0.5 - wy / (2 * R), 0, 1);
      const n = rand(S, Math.round(wx), Math.round(wy), 41);
      return (0.78 + 0.16 * far) * (1 - u) * (0.92 + 0.08 * n);
    },
    colorAt: (u, wx, wy) => {
      const far = clamp(0.5 - wy / (2 * R), 0, 1);
      const n = rand(S, Math.round(wx), Math.round(wy), 42);
      if (far < 0.42 && n > 0.45) return WATER[3];
      return n > 0.78 ? WATER[2] : WATER[1];
    },
  });
  // a lit swell ring breathing on the surface (a world circle, so it flattens with the camera)
  groundDisc(ctx, project, site, R * 0.42, {
    step: 3,
    alphaAt: (u) => 0.08 * breathe * (1 - u),
    colorAt: () => WATER[3],
  });
  // the far rim catches the light (upstream draws the far rim white over the dark water)
  for (let i = 0; i < 46; i += 1) {
    const a = Math.PI + (i / 45) * Math.PI;
    const wx = site.x + Math.cos(a) * R * 0.985;
    const wy = site.y + Math.sin(a) * R * 0.985;
    const p = projectWorld(project, { x: wx, y: wy, z: 0.2 });
    px(ctx, p.x, p.y, i % 7 === 0 ? WATER[6] : WATER[4], 0.92);
  }
  // the lamp's reflection: a warm dash cluster that shimmers and is pushed about by the swell
  for (let k = 0; k < 6; k += 1) {
    const wob = Math.sin(phase * TAU * 3 + k * 1.73 + Math.sin(k * 0.61) * 3);
    const wx = site.x - 24 + k * 10 + wob * 2.4;
    const wy = site.y + 9 + Math.sin(phase * TAU * 2 + k * 0.9) * 1.6;
    const width = 1.5 + 2.4 * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(phase * TAU * 4 + k)));
    const p = projectWorld(project, { x: wx, y: wy, z: 0.2 });
    for (let d = 0; d < Math.round(width); d += 1) {
      const q = projectWorld(project, { x: wx + d, y: wy, z: 0.2 });
      px(ctx, q.x, q.y, d === 0 ? WATER[7] : WATER[6], 0.95 - d * 0.2);
    }
    if (width > 2.2) glowPx(ctx, p.x, p.y, 4, WATER[5], 0.16 * width);
  }
}

// ---- drawing: the splash rings (main rings + dimples + bead plinks) ------------------------------

/** A projected world-circle ripple with a wobbling crest and dashes that break as it weakens. */
function drawWorldRipple(ctx, project, site, radius, colour, alpha, seedKey, wob) {
  if (!(alpha > 0.02) || radius < 0.6) return;
  const n = Math.max(20, Math.ceil(radius * 1.5));
  let prev = null;
  for (let i = 0; i <= n; i += 1) {
    const a = (i / n) * TAU;
    const rr = radius + wob * Math.sin(a * 2.6 + seedKey * 1.9);
    const p = projectWorld(project, { x: site.x + Math.cos(a) * rr, y: site.y + Math.sin(a) * rr, z: 0 });
    if (prev) {
      const near = Math.sin(a) > 0;
      const lit = alpha * (near ? 1 : 0.62);
      if (i % 2 === 0 || lit > 0.35) {
        const col = lit > 0.62 ? colour[6] : lit > 0.34 ? colour[5] : colour[4];
        px(ctx, p.x, p.y, col, lit);
      }
    }
    prev = p;
  }
}

function drawRings(ctx, project, site, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const drops = dropsOf(S);
  // main rings: crisp, near half a touch brighter; each has its own wobble so crossings beat
  for (const drop of drops) {
    const age = ageOf(phase, drop);
    const k = ringPower(age);
    if (k <= 0.02) continue;
    drawWorldRipple(ctx, project, site, ringRadius(age), WATER, 0.82 * k, drop.i + 1, 0.5 + age);
    // the ring crest is brightest on the side facing the light (upper left)
    const n = Math.max(14, Math.ceil(ringRadius(age)));
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * TAU;
      const lit = k * (0.88 - 0.12 * Math.cos(a)) * (Math.sin(a) > 0 ? 1 : 0.7);
      if (lit < 0.22) continue;
      const p = projectWorld(project, {
        x: site.x + Math.cos(a) * ringRadius(age),
        y: site.y + Math.sin(a) * ringRadius(age),
        z: 0.3,
      });
      if (i % 3 === 0) px(ctx, p.x, p.y, lit > 0.62 ? WATER[7] : WATER[6], lit);
    }
  }
  // the finer rain dimples: fall in, fleck, then a tiny ring
  for (const d of dimplesOf(S)) {
    const age = wrap01(phase - d.born) * DUR;
    const wx = site.x + d.x;
    const wy = site.y + d.y;
    if (age < 0.1) {
      const z = (0.1 - age) * 600 * Z;
      const p0 = projectWorld(project, { x: wx, y: wy, z });
      const p1 = projectWorld(project, { x: wx, y: wy, z: z + 11 * Z });
      px(ctx, p0.x, p0.y, WATER[5], 0.85);
      px(ctx, p1.x, p1.y, WATER[4], 0.65);
    } else if (age < 0.5) {
      const s = age - 0.1;
      if (s < 0.04) px(ctx, projectWorld(project, { x: wx, y: wy, z: 0 }).x, projectWorld(project, { x: wx, y: wy, z: 0 }).y, WATER[7], 1);
      drawWorldRipple(ctx, project, { x: wx, y: wy }, 1 + s * 9, WATER, 0.7 * (1 - s / 0.4), 40, 0);
    }
  }
  // bead plinks: the little rings where the thrown beads came down
  for (const drop of drops) {
    const age = ageOf(phase, drop);
    for (const bead of beadsOf(drop, S)) {
      const since = age - bead.life + 0.35; // the bead's landing time is bead.life - 0.35
      if (since < 0 || since > 0.35) continue;
      const bx = site.x + drop.x + Math.cos(bead.a) * (bead.r0 + bead.v * bead.land);
      const by = site.y + drop.y + Math.sin(bead.a) * (bead.r0 + bead.v * bead.land);
      if (since < 0.05) px(ctx, projectWorld(project, { x: bx, y: by, z: 0.2 }).x, projectWorld(project, { x: bx, y: by, z: 0.2 }).y, WATER[7], 1);
      drawWorldRipple(ctx, project, { x: bx, y: by }, 1 + since * 7, WATER, 0.8 * (1 - since / 0.35), 61, 0);
    }
  }
}

// ---- drawing: crowns, rebound jets, torn-off beads -----------------------------------------------

function drawDropBody(ctx, project, site, phase, drop, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const wx = site.x + drop.x;
  const wy = site.y + drop.y;
  const age = ageOf(phase, drop);
  const pre = DUR - age;
  // falling in: a streak dropping into the frame just before it lands
  if (pre < 0.14) {
    const z = pre * FALL;
    const p0 = projectWorld(project, { x: wx, y: wy, z });
    const p1 = projectWorld(project, { x: wx, y: wy, z: z + 9 * Z });
    px(ctx, p0.x, p0.y, WATER[6], 1);
    px(ctx, p1.x, p1.y, WATER[4], 0.75);
    px(ctx, p0.x, p0.y - 1, WATER[5], 0.7);
  }
  // the hit: a white fleck and a flash of light on the surface
  if (age < 0.05) {
    const g = projectWorld(project, { x: wx, y: wy, z: 0.2 });
    px(ctx, g.x, g.y, "#ffffff", 1);
    glowPx(ctx, g.x, g.y, 12, WATER[5], 0.5 * (1 - age / 0.05));
    sparkle(ctx, g.x, g.y, 1, "#ffffff", WATER[6], 0.9 * (1 - age / 0.05));
  }
  // the crown: fingers of water standing round the drop's hole, a bead on each tip
  const h = crownHeight(age, drop.H);
  if (h > 0.6) {
    const r0 = crownFoot(age);
    for (let f = 0; f < 10; f += 1) {
      const a = drop.spin + (f / 10) * TAU;
      const tip = h * (0.75 + 0.25 * rand(S, drop.i * 10 + f, 7));
      const lean = 0.35 * tip;
      const base = { x: wx + Math.cos(a) * r0, y: wy + Math.sin(a) * r0, z: 0.4 };
      const mid = { x: wx + Math.cos(a) * (r0 + lean * 0.45), y: wy + Math.sin(a) * (r0 + lean * 0.45), z: 0.4 + tip * 0.55 };
      const top = { x: wx + Math.cos(a) * (r0 + lean), y: wy + Math.sin(a) * (r0 + lean), z: 0.4 + tip };
      const pb = projectWorld(project, base);
      const pm = projectWorld(project, mid);
      const pt = projectWorld(project, top);
      px(ctx, pb.x, pb.y, WATER[4], 0.9);
      px(ctx, pm.x, pm.y, WATER[6], 1);
      px(ctx, pt.x, pt.y, WATER[7], 1);
      if (tip > 4) px(ctx, pt.x, pt.y - 1, "#ffffff", 0.95);
      if (age > 0.08 && age < 0.17 && f % 2 === 0) px(ctx, pt.x, pt.y - 1, "#ffffff", 1);
    }
    const c = projectWorld(project, { x: wx, y: wy, z: h * 0.6 });
    glowPx(ctx, c.x, c.y, 6 + h * 0.5, WATER[5], 0.3 * (h / drop.H));
  }
  // the rebound jet, with a bead that pinches off its top and drops back
  const jh = jetHeight(age, drop.J);
  if (jh > 0.8) {
    for (let z = 0; z <= jh; z += 1.2) {
      const v = z / jh;
      const width = 1 + 1.5 * v * v * v;
      const p = projectWorld(project, { x: wx, y: wy, z });
      for (let d = -Math.floor(width); d <= Math.floor(width); d += 1) {
        px(ctx, p.x + d, p.y, d === 0 ? "#ffffff" : v > 0.6 ? WATER[6] : WATER[5], 0.95 - v * 0.3);
      }
    }
    const top = projectWorld(project, { x: wx, y: wy, z: jh });
    px(ctx, top.x, top.y, "#ffffff", 1);
    if (age < 0.41) {
      px(ctx, top.x - 1, top.y, WATER[6], 1);
      px(ctx, top.x + 1, top.y, WATER[6], 1);
    }
    glowPx(ctx, top.x, top.y, 6, WATER[5], 0.3);
  }
  // the bead pinched off the jet's tip: hangs, then drops back to the surface
  const ba = age - 0.41;
  if (ba > 0) {
    const bh = drop.J + 1 - 0.5 * (420 * Z) * ba * ba + 10 * Z * ba;
    if (bh > 0) {
      const p = projectWorld(project, { x: wx, y: wy, z: bh });
      px(ctx, p.x, p.y, WATER[6], 1);
      px(ctx, p.x, p.y - 1, "#ffffff", 1);
    }
  }
  // the beads torn off the crown: a real z parabola out and down, then a plink
  if (age > 0.16) {
    for (const bead of beadsOf(drop, S)) {
      const tt = age - bead.born;
      if (tt <= 0) continue;
      const hh = bead.tipH + bead.vh * tt - 0.5 * GRAV * tt * tt;
      const bx = wx + Math.cos(bead.a) * (bead.r0 + bead.v * tt);
      const by = wy + Math.sin(bead.a) * (bead.r0 + bead.v * tt);
      if (hh > 0) {
        const p = projectWorld(project, { x: bx, y: by, z: hh });
        px(ctx, p.x, p.y, tt < 0.14 ? "#ffffff" : WATER[6], 1);
        const prevZ = bead.tipH + bead.vh * Math.max(0, tt - 0.03) - 0.5 * GRAV * Math.max(0, tt - 0.03) ** 2;
        const prevB = projectWorld(project, { x: bx, y: by, z: Math.max(0.2, prevZ) });
        px(ctx, prevB.x, prevB.y, WATER[4], 0.6);
        if (tt < 0.1) glowPx(ctx, p.x, p.y, 3, WATER[5], 0.25);
      } else {
        const since = tt - bead.land;
        if (since > 0 && since < 0.05) {
          const p = projectWorld(project, { x: bx, y: by, z: 0.2 });
          px(ctx, p.x, p.y, "#ffffff", 1);
          glowPx(ctx, p.x, p.y, 4, WATER[5], 0.3 * (1 - since / 0.05));
        }
      }
    }
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + 2.4))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { phase } = loopClock(Number.isFinite(t) ? t : 0, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = centerOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const drops = dropsOf(seed);
  const items = [];

  // ---- ground layer: the puddle + its reflections, then every ripple ------------------------------
  items.push(groundItem("rain-splash-pool", groundPoint, (ctx, project) => drawPool(ctx, project, site, phase, seed)));
  items.push(groundItem("rain-splash-rings", groundPoint, (ctx, project) => drawRings(ctx, project, site, phase, seed)));

  // ---- world layer: drop bodies/crowns split by ground depth so the host interleaves the actor ----
  const back = drops.filter((drop) => drop.y < 0);
  const front = drops.filter((drop) => drop.y >= 0);
  if (back.length) {
    items.push(
      worldItem("rain-splash-crowns-back", { x: site.x, y: site.y - R * 0.5 }, (ctx, project) => {
        for (const drop of back) drawDropBody(ctx, project, site, phase, drop, seed);
      }),
    );
  }
  if (front.length) {
    items.push(
      worldItem("rain-splash-crowns-front", { x: site.x, y: site.y + R * 0.5 }, (ctx, project) => {
        for (const drop of front) drawDropBody(ctx, project, site, phase, drop, seed);
      }),
    );
  }
  return items;
}

/** Side-view original player (vendored pixelfx water/rain-splash, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg,
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, drops: N, patchRadius: R, crownTime: CROWN_T, ringLife: RING_LIFE, gravity: GRAV, dimples: DIMPLE_N }),
  phaseOf,
  centerOf,
  dropsOf,
  dimplesOf,
  beadsOf,
  ageOf,
  dropStatesAt,
  crownHeight,
  crownFoot,
  jetHeight,
  ringRadius,
  ringPower,
});