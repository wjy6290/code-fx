// Sample — pixelfx nature/acid-splash, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/acid-splash.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the drops that splat where they land are adapted there from Sprite
// Fusion's blood, MIT). Beats kept: a gob of acid arcs out and lands, bursting into a crown of spikes and spatter;
// it eats a glowing pit into the floor, the acid creeps forward along the ground and boils down into the pit,
// spitting bright beads and pale steam while the etched lip cools to a burnt stain.
//
// Oblique rebuild:
//   * the effect is committed to the caster's `feet@0` anchor and advances along the caster's ground `facing`: the
//     gob's landing point and the acid front are pure functions of `origin + facing * d(t)`, so rotating `facing`
//     rotates the whole splash exactly and jumping to any t rebuilds the same pit;
//   * the pit is a projected irregular ground puddle at the landing point; the advancing front is a real world-plane
//     band perpendicular to `facing` (`groundFrontBand`) plus spatter stains, never a screen ellipse;
//   * the crown, the droplets and the corrosive bubbles all keep a real height z: droplets are closed-form ballistic
//     bodies that land with z exactly 0, crown spikes are world-space verticals, bubbles dome up out of the acid and
//     pop in projected ground rings;
//   * one-shot identity preserved: 2.8 s, empty at/after the duration, the cooling pit and the steam keep the tail
//     readable.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundFrontBand,
  groundItem,
  groundPuddle,
  groundRing,
  groundRipple,
  linePx,
  noiseFor,
  novaOrigin,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  seg,
  smooth,
  sparkle,
  style,
  tabulate,
  worldItem,
  worldLine,
  xScaleOf,
  normalizeFacing,
  forwardOf,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/nature/acid-splash.js";

export const id = "acid-splash";
export const name = "酸液泼溅";
export const referenceEffectId = "pixelfx:nature/acid-splash";
export const duration = 2.8;
export const loop = false;
export const defaultSeed = 6;
export const description =
  "酸团沿朝向抛落到地面 → 0.3s 溅起酸冠与液滴、蚀出酸洼 → 酸液前缘继续沿朝向推进、酸滴带真实 z 落下 → 0.7s 起酸液沸腾下沉，气泡鼓起破裂、酸蚀气泡与白汽升腾，洼缘冷却成焦痕。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "酸团沿朝向飞出" },
  { t: 0.3, label: "落地 / 酸冠爆开" },
  { t: 0.5, label: "酸洼成形 / 前缘推进" },
  { t: 0.7, label: "酸液沸腾" },
  { t: 1.2, label: "气泡鼓起破裂" },
  { t: 2.2, label: "酸液蒸干 / 焦痕" },
  { t: 2.7, label: "余汽收尾" },
]);

// ---- timeline (seconds; mirrors upstream acid-splash.js) -------------------------------------------
const HIT = 0.3; // the gob lands
const SPREAD = 0.4; // the front races out over this window
const DRY = 0.7; // the acid starts boiling down
const GONE = 2.2; // ...and is gone by here
const DURATION = 2.8;
const LAND_D = 34; // ground distance of the landing point along facing (world units)
const RUN_D = 34; // how much further the acid front creeps after the landing
const W = 17; // acid pit / front half width (world units; upstream W = 30 design px)
const G = 380; // world units / s^2 for droplets

const ACID = fitPalette(PAL.poison, 8);
const BURNT = ["#1a1410", "#2a2018", "#3c2f20"];
const STEAM = ["#c8d8c0", "#e8ece4"];
const N = noiseFor(DURATION);

/** The AoE origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** The facing for this frame (default +x like the rest of the line). */
export const facingOf = (options = {}) => normalizeFacing(options.facing ?? { x: 1, y: 0 });

/** The gob's landing point: `origin + facing * LAND_D` — a pure world-plane function of the facing. */
export function landPointOf(resolveAnchor, facing = { x: 1, y: 0 }) {
  return forwardOf(originOf(resolveAnchor), facing, LAND_D);
}

/** The advancing acid front's ground distance from the origin at time t. */
export function frontDistance(t) {
  if (t < HIT) return 0;
  return LAND_D + RUN_D * ease.outCubic(seg(t, HIT, HIT + SPREAD));
}

/** The acid front's world ground point at time t (`origin + facing * frontDistance(t)`). */
export function frontPointOf(origin, facing, t) {
  return forwardOf(origin, facing, frontDistance(t));
}

/** The pit radius at time t (grows with the spread and shrinks as the acid boils away). */
export function pitRadius(t) {
  if (t < HIT) return 0;
  const grow = W * ease.outCubic(clamp((t - HIT) / 0.35));
  const shrink = 1 - 0.35 * ease.inQuad(smooth(DRY, GONE, t));
  return grow * shrink;
}

/** The acid's remaining heat / brightness 0..1 (the pit glows while it eats, then cools). */
export function heatAt(t) {
  return smooth(HIT, HIT + 0.3, t) * (1 - smooth(GONE - 0.3, GONE + 0.25, t));
}

/** While the gob is airborne: its ground distance and height (a closed-form drop along the facing). */
export function gobAt(t) {
  const u = clamp(t / HIT);
  const d = LAND_D * u;
  const z = Math.max(0, 18 - 3 * t - 190 * t * t);
  return { d, z, moving: t < HIT };
}

/** The crown of acid spikes thrown up at the landing (13 world-space verticals around the pit rim). */
export function crownOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 13 }, (_, i) => ({
    i,
    a: (i / 13) * TAU + randRange(S, i, 1, -0.18, 0.18),
    h: randRange(S, i, 2, 4, 10),
    r: randRange(S, i, 3, 0.85, 1.12),
    shed: randRange(S, i, 4, 0.6, 1),
  }));
}

/** Crown height envelope (up and down over 0.26 s). */
export const crownHeight = (t) => 7 * Math.sin(Math.PI * clamp((t - HIT) / 0.26));
export const crownRadius = (t) => 5 + 12 * ease.outCubic(clamp((t - HIT) / 0.16));

/** Crown / bubble droplets: ballistic bodies that land with z exactly 0. */
export function dropsOf(land, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 34, 21, (r, i) => {
    const a = r.range(0, TAU);
    const sp = r.range(20, 78);
    const born = HIT + r.range(0, 0.08) + (i > 25 ? r.range(0.4, 1.2) : 0);
    const body = ballistic(born, {
      x0: land.x + Math.cos(a) * r.range(0, 3),
      y0: land.y + Math.sin(a) * r.range(0, 3),
      z0: r.range(0.5, 3),
      vx: Math.cos(a) * sp + facing.x * r.range(-10, 30),
      vy: Math.sin(a) * sp + facing.y * r.range(-10, 30),
      vz: r.range(30, 110) * (i > 25 ? 0.6 : 1),
      g: G,
    });
    return { i, body, life: r.range(0.4, 0.8), size: r.range(1, 2) };
  });
}

/** Corrosive bubbles doming out of the acid and popping (each with a closed-form swell/pop window). */
export function bubblesOf(land, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 12, 61, (r, i) => {
    const a = r.range(0, TAU);
    const d = r.range(0.08, 0.82) * W;
    return {
      i,
      x: land.x + Math.cos(a) * d,
      y: land.y + Math.sin(a) * d * 0.85,
      born: HIT + 0.16 + r.range(0, 1.35),
      life: r.range(0.5, 0.95),
      swell: r.range(0.28, 0.4),
      rmax: r.range(1.4, 3.1),
      drift: r.range(-3, 3),
    };
  });
}

/** Bubble state at t: dome height z and pop progress (null when dormant). */
export function bubbleState(bubble, t) {
  const age = t - bubble.born;
  if (age < 0 || age >= bubble.life) return null;
  const u = age / bubble.life;
  if (age < bubble.swell) {
    const k = age / bubble.swell;
    return { x: bubble.x + bubble.drift * k, y: bubble.y, z: bubble.rmax * 1.7 * ease.outCubic(k), r: bubble.rmax * k, pop: 0, u };
  }
  const pop = (age - bubble.swell) / Math.max(0.001, bubble.life - bubble.swell);
  return { x: bubble.x + bubble.drift, y: bubble.y, z: 0, r: bubble.rmax, pop, u };
}

/** Pale steam wisps curling up off the acid and the cooling pit. */
export function steamOf(land, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 16, 81, (r, i) => ({
    i,
    dx: r.range(-0.9, 0.9) * W,
    dy: r.range(-0.6, 0.6) * W,
    born: HIT + 0.05 + r.range(0, 2.1),
    life: r.range(0.5, 0.95),
    rise: r.range(22, 34),
    amp: r.range(1, 2.6),
    k: r.range(0.35, 0.6),
    ph: r.range(0, TAU),
  }));
}

// ---- drawing --------------------------------------------------------------------------------------

/** The ground layer: the etched pit, the advancing front band, spatter stains, rim glow. */
function drawGround(ctx, project, t, origin, facing, land, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const r = pitRadius(t);
  const heat = heatAt(t);
  const fade = 1 - smooth(DURATION - 0.55, DURATION - 0.08, t);
  if (t >= HIT) {
    // the pit: an irregular acid puddle with a glowing etched lip
    groundPuddle(ctx, project, land, Math.max(1, r), ACID, {
      phase: (t / DURATION) % 1,
      alpha: 0.85,
      seed,
      bubbles: 6,
      t,
      thin: 0.62,
    });
    groundRing(ctx, project, land, { radius: r + 1, color: heat > 0.3 ? ACID[6] : ACID[3], alpha: 0.7 * fade, segments: 40 });
    groundDisc(ctx, project, land, r * 0.9, {
      step: 3,
      alphaAt: (u) => 0.22 * heat * (1 - u),
      colorAt: () => ACID[5],
    });
    // the burnt lip that remains after the acid is gone
    if (t > GONE - 0.5) {
      groundRing(ctx, project, land, { radius: r + 2, color: BURNT[1], alpha: 0.55 * fade, segments: 36 });
      groundDisc(ctx, project, land, r * 1.05, {
        step: 4,
        alphaAt: (u) => 0.2 * fade * (1 - u),
        colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 9) > 0.6 ? BURNT[2] : BURNT[0]),
      });
    }
    // spatter stains thrown forward of the pit
    for (let i = 0; i < 22; i += 1) {
      const born = HIT + rand(S, i, 11) * 0.5;
      if (t < born) continue;
      const age = t - born;
      const k = 1 - smooth(1.1, 1.9, age);
      if (k <= 0.02) continue;
      const along = randRange(S, i, 12, 0.1, 1.5) * (runEnd() - LAND_D + 10) + LAND_D;
      const lateral = randRange(S, i, 13, -1, 1) * W * 0.9;
      const sp = forwardOf(origin, facing, along, lateral);
      const sx = projectWorld(project, sp, 0.3);
      px(ctx, sx.x, sx.y, age < 0.15 ? ACID[7] : age < 0.5 ? ACID[6] : ACID[3], k * fade);
      if (age < 0.5) glowPx(ctx, sx.x, sx.y, 4, ACID[5], 0.24 * (1 - age / 0.5));
    }
  }
}

const runEnd = () => LAND_D + RUN_D;

/** The acid front: a real world-plane band perpendicular to `facing`, hot at the leading edge. */
function drawFront(ctx, project, t, origin, facing, seed) {
  if (t < HIT) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const d = frontDistance(t);
  const k = 1 - smooth(HIT + SPREAD, GONE, t);
  if (k <= 0.02) return;
  const width = W * (0.85 + 0.15 * noiseFor(DURATION)(t * 2, 5, seed));
  groundFrontBand(ctx, project, origin, facing, {
    distance: d,
    length: width,
    thickness: 3,
    palette: ACID,
    alpha: 0.95 * k,
  });
  // the leading edge spits bright beads and a white-hot line
  const run = (Math.round(d) * 2 + 1) | 0;
  const n = Math.max(8, Math.ceil(width / 2.4));
  const tip = forwardOf(origin, facing, d);
  const hot = clamp(1 - (t - HIT) / 0.5);
  for (let i = 0; i < n; i += 1) {
    const lateral = ((i / (n - 1)) * 2 - 1) * width;
    const wp = forwardOf(origin, facing, d + rand(S, i, 21) * 1.5, lateral);
    const p = projectWorld(project, { x: wp.x, y: wp.y, z: 0.4 + rand(S, i, 22) * 1.4 });
    px(ctx, p.x, p.y, hot > 0.3 && rand(S, i, 23) > 0.4 ? "#ffffff" : ACID[6], 0.9 * k);
    if (hot > 0.2) glowPx(ctx, p.x, p.y, 4, ACID[4], 0.2 * hot);
  }
  // the front's own ground light
  const foot = projectWorld(project, tip);
  glowPx(ctx, foot.x, foot.y, 12, ACID[4], 0.22 * k);
  void run;
}

/** The hero: the gob in flight and the crown of spikes at the landing frame. */
function drawGobAndCrown(ctx, project, t, origin, facing, land, seed) {
  // the gob: a teardrop stretched by its fall, with a trail of droplets above it
  if (t < HIT) {
    const gob = gobAt(t);
    const gp = forwardOf(origin, facing, gob.d);
    const p = projectWorld(project, { x: gp.x, y: gp.y, z: gob.z });
    const stretch = 1 + (3 + 380 * t) * 0.0022;
    const rx = 2.4 / Math.sqrt(stretch);
    const ry = 2.6 * stretch;
    for (let dy = -Math.round(ry); dy <= Math.round(ry); dy += 1) {
      const w = Math.max(0, Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry)))));
      for (let dx = -w; dx <= w; dx += 1) {
        const col = dx < -0.3 ? ACID[7] : dy > ry * 0.45 ? ACID[4] : ACID[5];
        px(ctx, p.x + dx, p.y + dy, col, 1);
      }
    }
    px(ctx, p.x - 1, p.y - Math.round(ry * 0.3), "#ffffff", 1);
    for (let i = 1; i <= 3; i += 1) {
      px(ctx, p.x, p.y - ry - 2 - i * 3, ACID[5], 1 - i * 0.22);
    }
    glowPx(ctx, p.x, p.y, 9, ACID[5], 0.4);
  }
  // the crown: a thin cup of acid and its spikes with beads on the tips
  if (t >= HIT && t < HIT + 0.28) {
    const r = crownRadius(t);
    const h = crownHeight(t);
    const crown = crownOf(seed);
    for (const spike of crown) {
      const rr = r * spike.r;
      const bx = land.x + Math.cos(spike.a) * rr;
      const by = land.y + Math.sin(spike.a) * rr * 0.85;
      const sh = spike.h * (h / 7);
      const tx = bx + Math.cos(spike.a) * sh * 0.5;
      const ty = by + Math.sin(spike.a) * sh * 0.5;
      worldLine(ctx, project, { x: bx, y: by, z: 0.4 }, { x: tx, y: ty, z: Math.max(0.6, sh) }, ACID[6], 0.95);
      worldLine(ctx, project, { x: bx + 1, y: by, z: 0.4 }, { x: (bx + tx) / 2, y: (by + ty) / 2, z: Math.max(0.6, sh * 0.5) }, ACID[4], 0.8);
      const tip = projectWorld(project, { x: tx, y: ty, z: Math.max(0.7, sh) });
      px(ctx, tip.x, tip.y - 1, ACID[7], 0.95);
    }
    // the cup wall itself
    for (let i = 0; i < 18; i += 1) {
      const a = (i / 18) * TAU;
      const rr = r * (0.86 + 0.14 * Math.sin(a * 3 + t * 20));
      const wp = { x: land.x + Math.cos(a) * rr, y: land.y + Math.sin(a) * rr * 0.85, z: Math.max(0.4, h * 0.35) };
      const p = projectWorld(project, wp);
      px(ctx, p.x, p.y, i % 3 === 0 ? ACID[7] : ACID[5], 0.9);
    }
    // the white burst where it lands
    const e = t - HIT;
    if (e < 0.07) {
      const k = 1 - e / 0.07;
      const p = projectWorld(project, { x: land.x, y: land.y, z: 1 });
      glowPx(ctx, p.x, p.y, 14, ACID[6], 0.7 * k);
      sparkle(ctx, p.x, p.y, Math.round(2 + 5 * k), "#ffffff", ACID[7], 0.9 * k);
      px(ctx, p.x, p.y, "#ffffff", k);
    }
  }
}

/** The acid's airborne life: droplets, bubble domes/pops, spit beads, steam. */
function drawAcidAir(ctx, project, t, land, drops, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  // droplets
  for (const drop of drops) {
    const age = t - drop.body.born;
    if (age < 0 || age > drop.life) continue;
    const z = drop.body.zAt(t);
    const pos = drop.body.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.2, z) });
    if (z > 0.3) {
      const prev = drop.body.prevAt(t, 0.03);
      const q = projectWorld(project, prev);
      linePx(ctx, q.x, q.y, p.x, p.y, ACID[4], 0.7);
      px(ctx, p.x, p.y, ACID[7], 0.95);
      if (drop.size > 1) px(ctx, p.x + 1, p.y, ACID[5], 0.8);
      glowPx(ctx, p.x, p.y, 3, ACID[5], 0.22);
    } else {
      px(ctx, p.x, p.y, ACID[3], 0.7);
    }
  }
  // corrosive bubbles: a dome swelling out of the acid, then a pop ring and a spatter of bright beads
  for (const bubble of bubblesOf(land, seed)) {
    const state = bubbleState(bubble, t);
    if (!state) continue;
    const p = projectWorld(project, { x: state.x, y: state.y, z: 0.4 });
    if (state.pop === 0) {
      const dome = Math.max(0, state.z);
      if (dome > 0.2) {
        for (let row = 0; row <= Math.round(dome); row += 1) {
          const u = row / Math.max(1, dome);
          const w = Math.max(0, Math.round(state.r * Math.sqrt(Math.max(0, 1 - u * u))));
          const q = projectWorld(project, { x: state.x, y: state.y, z: 0.4 + dome * u });
          const col = u > 0.75 ? ACID[7] : u > 0.45 ? ACID[5] : ACID[2];
          for (let dx = -w; dx <= w; dx += 1) px(ctx, q.x + dx, q.y, col, 0.9);
        }
        px(ctx, p.x - Math.round(state.r * 0.4), p.y - 1, "#ffffff", 0.85);
        glowPx(ctx, p.x, p.y, 3 + state.r, ACID[5], 0.2);
      }
    } else {
      const k = 1 - state.pop;
      const rr = 2 + 9 * ease.outCubic(state.pop);
      groundRing(ctx, project, { x: state.x, y: state.y }, { radius: rr, color: state.pop < 0.4 ? "#ffffff" : ACID[6], alpha: 0.7 * k, segments: 20 });
      if (state.pop < 0.25) glowPx(ctx, p.x, p.y, 10, ACID[6], 0.4 * (1 - state.pop / 0.25));
      // the pop spits beads
      if (state.pop < 0.6) {
        for (let j = 0; j < 3; j += 1) {
          const a = rand(S, bubble.i * 3 + j, 71) * TAU;
          const bb = projectWorld(project, { x: state.x + Math.cos(a) * rr, y: state.y + Math.sin(a) * rr * 0.5, z: 0.6 + j });
          px(ctx, bb.x, bb.y, j === 0 ? "#ffffff" : ACID[6], k);
        }
      }
    }
  }
  // steam wisps curling up off the pit
  for (const wisp of steamOf(land, seed)) {
    const age = t - wisp.born;
    if (age < 0 || age > wisp.life) continue;
    const u = age / wisp.life;
    const head = wisp.rise * age;
    const tail = Math.max(0, head - 9);
    const fade = smooth(0, 0.18, u) * (1 - smooth(0.45, 1, u));
    if (fade <= 0.02) continue;
    for (let h = tail; h <= head; h += 2) {
      const s = (h - tail) / Math.max(1, head - tail);
      const x = wisp.dx + wisp.amp * Math.sin(h * wisp.k + wisp.ph) * (0.2 + s);
      const y = wisp.dy + Math.sin(h * 0.1 + wisp.ph) * 1.2;
      const p = projectWorld(project, { x: land.x + x, y: land.y + y, z: Math.max(0.2, h) });
      px(ctx, p.x, p.y, h > 12 ? STEAM[0] : STEAM[1], fade * Math.sin(Math.PI * s) * 0.5);
    }
  }
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = facingOf(options);
  const origin = originOf(options.resolveAnchor);
  const land = landPointOf(options.resolveAnchor, facing);
  const groundPoint = { x: origin.x, y: origin.y };
  const drops = time >= HIT ? dropsOf(land, facing, seed) : [];
  const items = [];

  // ---- ground layer: the etched pit, the burnt lip and the spatter stains --------------------------
  items.push(groundItem("acid-splash-pit", { x: land.x, y: land.y }, (ctx, project) => drawGround(ctx, project, time, origin, facing, land, seed)));

  // ---- world layer: the acid front band, the gob/crown hero, then the airborne acid -----------------
  if (time >= HIT) {
    items.push(worldItem("acid-splash-front", { x: land.x, y: land.y }, (ctx, project) => drawFront(ctx, project, time, origin, facing, seed)));
  }
  items.push(worldItem("acid-splash-gob", { x: land.x, y: land.y }, (ctx, project) => drawGobAndCrown(ctx, project, time, origin, facing, land, seed)));
  if (time >= HIT) {
    items.push(worldItem("acid-splash-air", { x: land.x, y: land.y }, (ctx, project) => drawAcidAir(ctx, project, time, land, drops, seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx acid-splash, MIT) for the horizontal reference canvas. */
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
    hit: HIT,
    spread: SPREAD,
    dry: DRY,
    gone: GONE,
    duration: DURATION,
    landDistance: LAND_D,
    runDistance: RUN_D,
    halfWidth: W,
    gravity: G,
  }),
  originOf,
  facingOf,
  landPointOf,
  frontDistance,
  frontPointOf,
  pitRadius,
  heatAt,
  gobAt,
  crownOf,
  crownHeight,
  crownRadius,
  dropsOf,
  bubblesOf,
  bubbleState,
  steamOf,
  palettes: Object.freeze({ acid: ACID, burnt: BURNT, steam: STEAM }),
  /** The fresh front point at a sample of times (for the `origin + facing * d(t)` assertion). */
  frontSamples(resolveAnchor, facing, times) {
    const origin = originOf(resolveAnchor);
    return times.map((time) => ({ t: time, d: frontDistance(time), point: frontPointOf(origin, facing, time) }));
  },
});