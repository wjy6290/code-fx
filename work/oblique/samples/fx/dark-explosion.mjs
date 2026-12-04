// Sample — pixelfx shadow/dark-explosion, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/shadow/dark-explosion.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: motes and streaks swirl into a pulsing dark core and the
// floor darkens, a black four-point star cuts across a violet-white flash at 0.52 s, a black sphere burns at the rim
// (violet flames licking off it, lit shards, dark smoke), then the sphere collapses inward and pops at 1.84 s; the
// void stain on the floor smoulders away to the empty end frame.
//
// Oblique rebuild:
//   * the burst centre is the target's `hit@REL` world anchor (a fixed-time anchor query) and the stained floor is
//     the target's `feet@REL` ground point, so jumping to any t rebuilds the same blast;
//   * the shock that "meets the floor" is the cross-section of the spherical wave with the z=0 plane
//     (sqrt(rr^2 - zc^2)), so it even keeps its exact analytic arrival radius when the hit anchor is high;
//   * every mote/streak/shard/ember/smoke puff is a closed-form body of its own birth time and seed (no per-frame
//     state), so reverse seeks and jumps are pixel-identical to linear playback;
//   * the black sphere keeps a real height z above the floor; the violet flames are stacked world-height rows
//     (`flameTongue` with the dark heart innermost) and every shard lands with z exactly 0;
//   * the void stain, the expanding floor ring and the light pool are projected world-plane geometry, never a
//     squashed screen ellipse;
//   * one-shot identity preserved: 3.8 s, empty at/after the duration, the stain is the last content frame.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  debrisChunk,
  disc,
  ease,
  firePuff,
  fitPalette,
  flameTongue,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  hotFirst,
  linePx,
  msOf,
  noiseFor,
  projectWorld,
  px,
  rand,
  randRange,
  ringPx,
  sanitizeSeed,
  seg,
  smooth,
  smokePuff,
  sparkStreak,
  sparkle,
  style,
  tabulate,
  targetGround,
  targetHit,
  worldItem,
  xScaleOf,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/shadow/dark-explosion.js";

export const id = "dark-explosion";
export const name = "暗影爆裂";
export const referenceEffectId = "pixelfx:shadow/dark-explosion";
export const duration = 3.8;
export const loop = false;
export const defaultSeed = 6;
export const description =
  "暗尘与流光旋入目标命中点的虚空核 → 0.52s 紫白闪爆、黑色四芒星切开闪光、地面虚空环疾驰 → 黑球燃烧（暗焰、碎片、紫烟）→ 1.84s 内爆收束、小小爆点 → 地面虚空污渍与余烬熄灭。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "暗尘旋入 / 地面变暗" },
  { t: 0.42, label: "核心搏动 / 收束蓄力" },
  { t: 0.52, label: "紫白闪爆 + 黑色星芒" },
  { t: 0.9, label: "黑球燃烧 / 碎片飞散" },
  { t: 1.62, label: "内爆收束" },
  { t: 1.9, label: "爆点 / 烟柱升起" },
  { t: 3.1, label: "虚空污渍冷却" },
  { t: 3.75, label: "余烬熄灭（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream dark-explosion.js) ----------------------------------------
const REL = 0.52; // the flash / black star / sphere release
const BURN = 1.62; // the sphere starts drawing its own fire back in
const POP = 1.84; // the collapse pops
const DURATION = 3.8;
const RS = 16; // sphere radius (world units, upstream RS = 16)
const WAVE = 104; // spherical shock radius at the end of its life (upstream r1 = 104)
const G = 300; // world units / s^2 for shards/embers
const ZC = 13; // nominal hit height of the fixed scene (used only for readable fallbacks in debug)

const VOID = fitPalette(PAL.shadow, 8); // index 0 = void black, 7 = pale lilac
const DF = hotFirst(VOID); // hot-first: index 0 = pale lilac (young flame) ... 7 = black heart
const SM = PAL.smoke;
const SOOT = PAL.soot;
const N = noiseFor(DURATION);

/** Layers outside-in: a pale violet skin, cold violet body, dark heart (the inside-out flame of shadow magic). */
const DARK_LAYERS = [
  [1, 1, 1],
  [0.78, 0.86, 3],
  [0.52, 0.66, 5],
  [0.3, 0.46, 7],
];

/** The stained floor point: the target's feet at the release time (a fixed-time anchor query). */
export function siteOf(resolveAnchor) {
  return targetGround(resolveAnchor, REL, { x: 82, y: -30, z: 0 });
}

/** The burst centre: the target's chest/hit anchor at the release time. */
export function burstOf(resolveAnchor) {
  return targetHit(resolveAnchor, REL, { x: 82, y: -30, z: ZC });
}

// ---- closed-form timeline helpers ------------------------------------------------------------------

/** Inner dark core radius while it charges (upstream `coreR`). */
export function coreRadius(t) {
  return t < REL - 0.07 ? 1.5 + 5 * ease.inQuad(clamp(t / REL)) : 1;
}

/** The black sphere radius: outBack bloom, slow burn creep, then the collapse shrink to nothing at POP. */
export function sphereRadius(t) {
  if (t < REL) return 0;
  if (t < BURN) {
    return RS * ease.outBack(clamp((t - REL) / 0.14), 2.4) * (1 + 0.06 * smooth(REL + 0.3, BURN, t) + 0.02 * Math.sin(t * 11));
  }
  if (t < POP) return RS * 1.08 * (1 - ease.inQuad((t - BURN) / (POP - BURN)));
  return 0;
}

/** The black star's arm length (0 outside its 0.26 s window). */
export function starLength(t) {
  if (t < REL || t > REL + 0.26) return 0;
  return 46 * (1 - ease.inQuad(clamp((t - REL - 0.05) / 0.21)));
}

/** Rotation of the black star (upstream `starRot`). */
export const starRotation = (t) => 0.32 + (t - REL) * 2.2;

/** Spherical shock wavefront radius from the burst centre independent of height. */
export function waveRadius(t) {
  if (t < REL) return 0;
  return RS + (WAVE - RS) * ease.outCubic(clamp((t - REL) / 0.46));
}

/** Cross-section radius where the spherical shock meets the floor plane at height `zc`. */
export function floorRadius(t, zc = ZC) {
  const rr = waveRadius(t);
  return rr > zc ? Math.sqrt(rr * rr - zc * zc) : 0;
}

/** How hard the sphere lights everything round it (upstream `burning`). */
export function burning(t) {
  if (t < REL) return clamp(t / REL) * 0.7;
  if (t < BURN) return 1;
  if (t < POP) return 1.2;
  return Math.max(0, 1 - (t - POP) / 0.35);
}

// ---- deterministic particle tables (closed-form bodies) --------------------------------------------

/** Charge motes: they spiral in from a flattened cloud of radius 40..86 around the burst centre. */
export function motesOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 46, 120, (r, i) => ({
    i,
    a: r.range(0, TAU),
    d: r.range(40, 86),
    z0: burst.z + r.range(-32, 26),
    spin: r.range(-0.9, 0.9),
    born: r.range(0, REL * 0.8),
    life: r.range(0.3, 0.85),
    col: VOID[r.range(0, 1) < 0.5 ? 6 : r.range(0, 1) < 0.7 ? 5 : 4],
  }));
}

/** Charge streaks: short hard dashes racing at the core. */
export function streaksOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 16, 160, (r, i) => ({
    i,
    a: r.range(0, TAU),
    d: r.range(30, 72),
    born: r.range(0.06, REL - 0.02),
    life: r.range(0.16, 0.26),
  }));
}

/** Shards of the void: weighty slivers flung out of the sphere rim, landing on the floor. */
export function shardsOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 34, 200, (r, i) => {
    const big = i < 20;
    const a = r.range(0, TAU);
    const sp = big ? r.range(80, 170) : r.range(130, 220);
    const x0 = burst.x + Math.cos(a) * RS * 0.7;
    const y0 = burst.y + Math.sin(a) * RS * 0.7;
    const z0 = Math.max(1, burst.z + r.range(-4, 8));
    const body = ballistic(REL, {
      x0,
      y0,
      z0,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.75,
      vz: r.range(-40, 110),
      g: G,
      bounce: 1,
      restitution: 0.32,
    });
    return {
      i,
      big,
      body,
      landT: body.landT,
      rest: body.groundAt(body.landT + 1e-6),
      spin: r.range(0, TAU),
      spinV: r.range(-16, 16),
      size: big ? r.range(2, 3) : r.range(1, 1.8),
      life: r.range(1.6, 2.6),
    };
  });
}

/** Embers: slower glowing bodies that bounce and cool on the floor. */
export function embersOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 28, 240, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(30, 130);
    const body = ballistic(REL, {
      x0: burst.x + Math.cos(a) * RS * 0.9,
      y0: burst.y + Math.sin(a) * RS * 0.9,
      z0: Math.max(1, burst.z + r.range(-4, 6)),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.7,
      vz: r.range(-20, 80),
      g: 180,
      bounce: 1,
      restitution: 0.4,
    });
    return { body, life: r.range(1.3, 2.5) };
  });
}

/** Sparks: fast radial streaks from the rim (drawn for their short life). */
export function sparksOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 84, 280, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(120, 235);
    const body = ballistic(REL, {
      x0: burst.x + Math.cos(a) * RS * 0.8,
      y0: burst.y + Math.sin(a) * RS * 0.8,
      z0: Math.max(1, burst.z + r.range(-3, 5)),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.7,
      vz: r.range(-50, 40),
      g: 260,
    });
    return { body, life: r.range(0.2, 0.7) };
  });
}

/** Oily dark smoke: gathers above the sphere, then rolls away and climbs. */
export function smokeOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 24, 320, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(14, 66);
    const x0 = burst.x + Math.cos(a) * r.range(0, RS * 0.8);
    const y0 = burst.y + Math.sin(a) * r.range(0, RS * 0.5);
    const z0 = Math.max(2, burst.z + r.range(-4, 8));
    return {
      born: REL + r.range(0, 0.28),
      x0,
      y0,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.6,
      z0,
      vz: r.range(12, 40),
      life: r.range(1.8, 2.9),
      size: r.range(4, 8),
    };
  });
}

/** Flame sites on the sphere rim (the violet tongues licking off it while it burns). */
export function flameSitesOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 9, 360, (r, i) => ({
    i,
    a: (i / 9) * TAU + r.range(-0.2, 0.2),
    h: r.range(7, 17),
    w: r.range(1.8, 3.4),
    ph: r.range(0, TAU),
  }));
}

// ---- drawing: the ground layer --------------------------------------------------------------------

/** The void stain / floor scorch under the blast: it grows out of the release and cools to the end. */
function drawStain(ctx, project, t, site, seed) {
  if (t < REL) {
    // the floor darkens while the core charges
    const k = clamp(t / REL);
    if (k > 0.02) {
      const p = projectWorld(project, site);
      glowPx(ctx, p.x, p.y, 9 + 12 * k, VOID[3], 0.12 + 0.22 * k);
      groundDisc(ctx, project, site, 6 + 16 * k, {
        step: 3,
        alphaAt: (u) => (0.14 + 0.3 * k) * (1 - u) * (1 - u),
        colorAt: () => VOID[0],
      });
    }
    return;
  }
  const age = t - REL;
  const grow = smooth(REL, REL + 0.24, t);
  const fade = 0.16 + 0.84 * (1 - smooth(DURATION - 1.5, DURATION - 0.12, t));
  const R = (24 + 5 * smooth(REL, REL + 0.9, t)) * (0.5 + 0.5 * grow);
  const p = projectWorld(project, site);
  glowPx(ctx, p.x, p.y, 18, VOID[4], 0.2 * fade * grow);
  groundDisc(ctx, project, site, R, {
    step: 3,
    alphaAt: (u) => (0.72 - 0.42 * u) * fade,
    colorAt: (u, wx, wy) => {
      const n = rand(seed, Math.round(wx * 0.8), Math.round(wy * 0.8), 3);
      if (n < 0.05 + 0.05 * clamp(1 - age / 1.6)) return VOID[4];
      if (n < 0.16) return VOID[3];
      return n < 0.62 ? VOID[1] : VOID[0];
    },
  });
  groundRing(ctx, project, site, { radius: R + 1.5, color: VOID[3], alpha: 0.5 * fade * grow, segments: 44 });
  // the floor ring where the spherical shock had reached the ground (a projected world circle)
  const fr = floorRadius(t, Math.max(1, ZC));
  if (fr > 1 && t < REL + 0.7) {
    const k = clamp(1 - (t - REL) / 0.62);
    groundRing(ctx, project, site, { radius: Math.max(1, fr * 0.6), color: VOID[6], alpha: 0.5 * k, segments: 44 });
    groundRing(ctx, project, site, { radius: Math.max(1, fr * 0.6 - 3), color: VOID[4], alpha: 0.35 * k, segments: 44 });
  }
  // cooling embers still glimmering in the stain
  const cool = clamp(1 - age / 2.6);
  if (cool > 0.02) {
    for (let i = 0; i < 18; i += 1) {
      const a = rand(seed, i, 11) * TAU;
      const d = R * (0.12 + 0.78 * rand(seed, i, 12));
      if (Math.sin(t * 6.5 + i * 1.7) < -0.3) continue;
      const wp = projectWorld(project, { x: site.x + Math.cos(a) * d, y: site.y + Math.sin(a) * d, z: 0.5 });
      px(ctx, wp.x, wp.y, cool > 0.5 ? VOID[6] : VOID[4], fade * cool * 0.9);
    }
  }
}

// ---- drawing: the charge / the release / the burning sphere ---------------------------------------

/** The charge: motes and hard streaks spiral into the pulsing core; the core itself beats. */
function drawCharge(ctx, project, t, burst, seed) {
  const q = clamp(t / REL);
  const p = projectWorld(project, burst);
  // the contracting ritual ring (a real world-space ring around the burst height, screen-facing around it)
  const ring = 3 + 74 * (1 - ease.inQuad(q));
  ringPx(ctx, p.x, p.y, ring, q > 0.7 ? VOID[6] : VOID[5], 0.2 + 0.7 * q);
  ringPx(ctx, p.x, p.y, ring + 1, VOID[3], 0.12 + 0.4 * q);
  // the pulsing core
  const beat = 1 + 0.3 * Math.exp(-Math.pow((t - REL * 0.5) / 0.039, 2)) + 0.4 * Math.exp(-Math.pow((t - REL * 0.8) / 0.039, 2));
  const cr = coreRadius(t) * beat;
  glowPx(ctx, p.x, p.y, 14 + 18 * q, VOID[4], 0.18 + 0.3 * q);
  disc(ctx, p.x, p.y, cr + 2, VOID[2], 0.8);
  disc(ctx, p.x, p.y, cr, VOID[0], 1);
  px(ctx, p.x, p.y, q > 0.85 ? "#ffffff" : VOID[6], 1);
  // the motes / streaks
  for (const mote of motesOf(burst, seed)) {
    const age = t - mote.born;
    if (age < 0 || age > mote.life) continue;
    const u = clamp(age / mote.life);
    const d = mote.d * (1 - ease.inCubic(u));
    const a = mote.a + u * mote.spin * 2.2;
    const z = burst.z + (mote.z0 - burst.z) * (1 - u);
    const wp = projectWorld(project, { x: burst.x + Math.cos(a) * d, y: burst.y + Math.sin(a) * d * 0.7, z });
    px(ctx, wp.x, wp.y, mote.col, (1 - u) * 0.95);
    if (u > 0.55) {
      const q2 = projectWorld(project, { x: burst.x + Math.cos(a) * d * 0.7, y: burst.y + Math.sin(a) * d * 0.5, z });
      px(ctx, q2.x, q2.y, VOID[6], (1 - u) * 0.55);
    }
  }
  for (const s of streaksOf(burst, seed)) {
    const age = t - s.born;
    if (age < 0 || age > s.life) continue;
    const u = clamp(age / s.life);
    const d = s.d * (1 - u * u);
    const wp = projectWorld(project, { x: burst.x + Math.cos(s.a) * d, y: burst.y + Math.sin(s.a) * d * 0.7, z: burst.z + Math.sin(s.a) * d * 0.25 });
    linePx(ctx, wp.x + Math.cos(s.a) * 5, wp.y + Math.sin(s.a) * 3, wp.x, wp.y, u < 0.5 ? VOID[7] : VOID[6], 1 - u);
  }
}

/** The release: a violet-white bloom with a black four-point star cut across it. */
function drawRelease(ctx, project, t, burst) {
  const p = projectWorld(project, burst);
  const fu = (t - REL) / 0.14;
  if (fu >= 0 && fu < 1) {
    const r = 34 * (1 - 0.3 * fu);
    glowPx(ctx, p.x, p.y, r * 1.5, VOID[4], 0.55 * (1 - fu));
    disc(ctx, p.x, p.y, r + 1.5, VOID[5], 1.2 - fu);
    disc(ctx, p.x, p.y, r, fu < 0.35 ? "#ffffff" : VOID[6], 1.1 - fu);
    if (fu < 0.6) disc(ctx, p.x, p.y, r * 0.62, "#ffffff", 1);
    sparkle(ctx, p.x, p.y, 3 + Math.round(6 * (1 - fu)), "#ffffff", VOID[6], 1);
  }
  // the in-air shock rings
  if (t >= REL && t < REL + 0.62) {
    const q = clamp(1 - (t - REL) / 0.62);
    for (const spec of [
      [RS, WAVE, 0.46, 3.6],
      [RS * 0.8, 62, 0.3, 1.6],
      [RS, 124, 0.62, 1.2],
    ]) {
      const rr = spec[0] + (spec[1] - spec[0]) * (1 - q * q * q);
      const th = Math.max(1, Math.round(spec[3] * q + 0.4));
      ringPx(ctx, p.x, p.y, rr, VOID[6], q * 0.8, th);
      ringPx(ctx, p.x, p.y, Math.max(1, rr - th), VOID[4], q * 0.5, 1);
      glowPx(ctx, p.x, p.y, 8, VOID[5], 0.16 * q);
    }
  }
  // the black star, burning at the edge where its arms leave the flash
  const L = starLength(t);
  if (L > 2) {
    const rot = starRotation(t);
    const k2 = clamp(L / 46);
    for (let arm = 0; arm < 4; arm += 1) {
      const ang = rot + (arm * Math.PI) / 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      for (let d = -L; d <= L; d += 1) {
        const w = 2.2 * (1 - Math.abs(d) / L) + 0.4;
        for (let o = -w; o <= w; o += 1) {
          if (Math.abs(o) > w) continue;
          px(ctx, p.x + ca * d - sa * o, p.y + sa * d + ca * o, VOID[0], 1);
        }
      }
      for (let d = -L; d <= L; d += 2) {
        const w = 2.2 * (1 - Math.abs(d) / L) + 1.3;
        px(ctx, p.x + ca * d - sa * w, p.y + sa * d + ca * w, VOID[5], 0.8 * k2);
        px(ctx, p.x + ca * d + sa * w, p.y + sa * d - ca * w, VOID[5], 0.8 * k2);
      }
    }
    disc(ctx, p.x, p.y, 3 + 3 * k2, VOID[2], 0.95);
    px(ctx, p.x, p.y, "#ffffff", 1);
    glowPx(ctx, p.x, p.y, 10 + 8 * k2, VOID[4], 0.3 * k2);
  }
}

/** The black sphere: void body, pale rim, violet tongues licking off it, lit crescent/glint. */
function drawSphere(ctx, project, t, burst, seed) {
  const sr = sphereRadius(t);
  const k = burning(t);
  if (sr < 0.6) return;
  const p = projectWorld(project, burst);
  const flick = 0.86 + 0.14 * Math.sin(t * 37) * Math.sin(t * 23);
  const heat = t < BURN ? 1 : 1 + 0.5 * clamp((t - BURN) / (POP - BURN));
  // the violet flames first (behind the body): real z columns rising off the rim
  for (const site of flameSitesOf(burst, seed)) {
    const wob = N(t * 5, 7, seed + site.i);
    const h = site.h * flick * (1 + 0.35 * wob) * (0.65 + 0.55 * Math.min(1, k)) * (1 - 0.35 * clamp((t - BURN) / (POP - BURN)));
    if (h < 1.2) continue;
    flameTongue(ctx, project, {
      site: { x: burst.x, y: burst.y },
      dx: Math.cos(site.a) * sr * 0.85,
      dy: Math.sin(site.a) * sr * 0.45,
      baseZ: burst.z + Math.sin(site.a) * sr * 0.32 - 3,
      h,
      w: site.w * (0.8 + 0.3 * Math.min(1, k)),
      N,
      t,
      seed,
      i: site.i,
      H: DF,
      layers: DARK_LAYERS,
      sweep: Math.cos(site.a) * 2.4,
    });
  }
  // the void body with its pale burning rim
  disc(ctx, p.x, p.y, sr + 1.5, VOID[1], 0.85 * k);
  disc(ctx, p.x, p.y, sr, VOID[0], 1);
  const rimN = Math.max(24, Math.ceil(sr * 4));
  for (let i = 0; i < rimN; i += 1) {
    const a = (i / rimN) * TAU;
    const hot = Math.sin(a * 7 + t * 9) > -0.6;
    px(ctx, p.x + Math.cos(a) * sr, p.y + Math.sin(a) * sr, hot ? "#ffffff" : VOID[7], 0.75 * k * flick);
  }
  // a faint crescent of reflected light low on the right and a dull glint high on the left
  for (let i = 0; i < 26; i += 1) {
    const a = 0.5 + (i / 26) * 0.9;
    const rr = sr * 0.82;
    px(ctx, p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr, VOID[2], 0.8);
  }
  if (sr > 8) {
    const gx = p.x - sr * 0.45;
    const gy = p.y - sr * 0.45;
    px(ctx, gx, gy, VOID[3], 0.9);
    px(ctx, gx + 1, gy, VOID[2], 0.7);
  }
  // corona: pale violet halo hugging the void (light that the black body takes back)
  glowPx(ctx, p.x, p.y, sr + 16, VOID[6], 0.35 * flick * Math.min(1, k));
  glowPx(ctx, p.x, p.y, sr + 40, VOID[4], 0.22 * flick * Math.min(1, k));
  void heat;
}

/** Waterfall of debris: shards, embers and sparks (sorted into ground-depth partitions by the caller). */
function drawShards(ctx, project, t, list, seed) {
  for (const shard of list) {
    const body = shard.body;
    if (t < body.born) continue;
    const age = t - body.born;
    const z = body.zAt(t);
    debrisChunk(ctx, project, t, body, {
      shape: "shard",
      size: shard.size,
      colors: VOID,
      heat: Math.max(0, 0.8 - age * 0.4),
      spin: shard.spin,
      spinV: shard.spinV,
      seed,
      i: shard.i,
    });
    // a wisp once it has rested a while (upstream: a resting shard dissolves into soot)
    if (z <= 0.01 && age > 1.1) {
      const pos = body.groundAt(t);
      const k = clamp(1 - (age - 1.1) / 0.5);
      if (k > 0.05) {
        const wp = projectWorld(project, { x: pos.x, y: pos.y, z: 1.5 });
        px(ctx, wp.x, wp.y, VOID[3], 0.5 * k);
        glowPx(ctx, wp.x, wp.y, 3, VOID[4], 0.15 * k);
      }
    }
  }
}

function drawSparksEmbers(ctx, project, t, burst, seed) {
  const sparkCols = [VOID[7], VOID[6], VOID[5], VOID[4]];
  for (const spark of sparksOf(burst, seed)) {
    const age = t - spark.body.born;
    if (age < 0 || age > spark.life) continue;
    const z = spark.body.zAt(t);
    const pos = spark.body.groundAt(t);
    const k = 1 - age / spark.life;
    if (z > 0.3) sparkStreak(ctx, project, { x: pos.x, y: pos.y, z }, spark.body.prevAt(t, 0.033), k, sparkCols);
    else {
      const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.4 });
      px(ctx, p.x, p.y, k > 0.4 ? VOID[6] : VOID[4], k);
    }
  }
  for (const ember of embersOf(burst, seed)) {
    const age = t - ember.body.born;
    if (age < 0 || age > ember.life) continue;
    const z = ember.body.zAt(t);
    const pos = ember.body.groundAt(t);
    const u = age / ember.life;
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.3, z) });
    if (u < 0.15) {
      px(ctx, p.x, p.y, VOID[7], 1);
      glowPx(ctx, p.x, p.y, 4, VOID[5], 0.28);
    } else if (Math.sin(t * 21 + ember.body.born * 17) > -0.35) {
      px(ctx, p.x, p.y, u < 0.45 ? VOID[6] : VOID[4], 1 - (u - 0.15) * 0.8);
      if (z < 0.5) px(ctx, p.x + 1, p.y, VOID[5], 0.5 * (1 - u));
    }
  }
  // fire puffs shed by the burning sphere (they cool into smoke as they rise)
  for (let i = 0; i < 10; i += 1) {
    const born = REL + rand(seed, i, 41) * (BURN - REL);
    const life = randRange(seed, i, 42, 0.3, 0.6);
    const age = t - born;
    if (age < 0 || age > life) continue;
    const a = -Math.PI / 2 + randRange(seed, i, 43, -1.4, 1.4);
    const sp = randRange(seed, i, 44, 10, 35);
    const u = age / life;
    const wp = {
      x: burst.x + Math.cos(a) * sp * age,
      y: burst.y + Math.sin(a) * sp * age * 0.6,
      z: burst.z + RS * 0.8 + 20 * age,
    };
    firePuff(ctx, project, wp, 1 - u, randRange(seed, i, 45, 2, 3.6) * (1 - u * 0.3), DF, { glowK: 0.14 });
  }
}

/** Oily smoke: the column above the burning sphere, the floor shove and the post-pop column. */
function drawSmoke(ctx, project, t, site, burst, seed) {
  // the shock shoved smoke out along the floor
  for (let i = 0; i < 12; i += 1) {
    const s = i % 2 ? 1 : -1;
    const born = REL + rand(seed, i, 51) * 0.2;
    const life = randRange(seed, i, 52, 1.6, 2.4);
    const age = t - born;
    if (age < 0 || age > life) continue;
    const u = age / life;
    const dist = randRange(seed, i, 53, 10, 40) + age * randRange(seed, i, 54, 50, 120);
    const wp = { x: site.x + s * dist, y: site.y + randRange(seed, i, 55, -5, 5), z: 1 + age * 8 };
    smokePuff(ctx, project, wp, 1 - u, randRange(seed, i, 56, 4, 8), SM, { aMul: 0.8 });
  }
  // the main body of smoke
  for (const puff of smokeOf(burst, seed)) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const wp = {
      x: puff.x0 + puff.vx * age,
      y: puff.y0 + puff.vy * age,
      z: puff.z0 + puff.vz * age - 2.2 * age * age,
    };
    if (wp.z < 0.4) continue;
    smokePuff(ctx, project, wp, 1 - u, puff.size * (0.75 + u * 0.8), SM, { aMul: 0.95 });
  }
  // what is left climbs away as a column after the pop
  if (t > POP) {
    const age = t - POP;
    for (let i = 0; i < 10; i += 1) {
      const born = POP + rand(seed, i, 61) * 0.24;
      const life = randRange(seed, i, 62, 1.1, 1.6);
      const a = age - (born - POP);
      if (a < 0 || a > life) continue;
      const u = a / life;
      const wp = {
        x: burst.x + randRange(seed, i, 63, -6, 6) + Math.sin(a * 1.6 + i) * 2,
        y: burst.y + randRange(seed, i, 64, -4, 4),
        z: Math.max(1, burst.z * 0.4 + a * randRange(seed, i, 65, 18, 34)),
      };
      smokePuff(ctx, project, wp, 1 - u, randRange(seed, i, 66, 3, 6) * (0.8 + u), SM, { aMul: 0.85 });
    }
  }
  // the pop flash / sparkle
  if (t >= POP && t < POP + 0.2) {
    const age = t - POP;
    const k = 1 - age / 0.2;
    const p = projectWorld(project, burst);
    glowPx(ctx, p.x, p.y, 20, VOID[6], 0.5 * k);
    sparkle(ctx, p.x, p.y, Math.round(4 + 8 * k), VOID[6], VOID[5], 0.7 * k);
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
  const resolveAnchor = options.resolveAnchor;
  const site = siteOf(resolveAnchor);
  const burst = burstOf(resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const burstGround = { x: burst.x, y: burst.y };
  const items = [];

  // ---- ground layer: the void stain + the floor shock cross-section ---------------------------------
  items.push(groundItem("dark-explosion-stain", groundPoint, (ctx, project) => drawStain(ctx, project, time, site, seed)));

  // ---- world layer: charge -> release -> burning sphere -> debris -> smoke ---------------------------
  if (time < REL + 0.03) {
    items.push(worldItem("dark-explosion-core", burstGround, (ctx, project) => drawCharge(ctx, project, time, burst, seed)));
  }
  if (time >= REL && time <= REL + 0.62) {
    items.push(worldItem("dark-explosion-release", burstGround, (ctx, project) => drawRelease(ctx, project, time, burst)));
  }
  if (time >= REL && time < POP + 0.02) {
    items.push(worldItem("dark-explosion-sphere", burstGround, (ctx, project) => drawSphere(ctx, project, time, burst, seed)));
  }
  if (time >= REL && time < REL + 3.1) {
    // debris split into ground-depth buckets by its landing point so the host sorts it around the actors
    const shards = shardsOf(burst, seed);
    const bands = 3;
    const buckets = Array.from({ length: bands }, () => []);
    for (const shard of shards) {
      const u = clamp((shard.rest.y - burst.y) / 70 + 0.5, 0, 0.999);
      buckets[Math.floor(u * bands)].push(shard);
    }
    for (let b = 0; b < bands; b += 1) {
      if (!buckets[b].length) continue;
      const gp = { x: burst.x, y: burst.y - 35 + ((b + 0.5) / bands) * 70 };
      items.push(worldItem(`dark-explosion-shards-${b}`, gp, (ctx, project) => drawShards(ctx, project, time, buckets[b], seed)));
    }
  }
  if (time >= REL && time < DURATION - 0.04) {
    items.push(worldItem("dark-explosion-sparks", burstGround, (ctx, project) => drawSparksEmbers(ctx, project, time, burst, seed)));
    items.push(worldItem("dark-explosion-smoke", groundPoint, (ctx, project) => drawSmoke(ctx, project, time, site, burst, seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx dark-explosion, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ rel: REL, burn: BURN, pop: POP, duration: DURATION, sphereRadius: RS, wave: WAVE, gravity: G, hitZ: ZC }),
  siteOf,
  burstOf,
  coreRadius,
  sphereRadius,
  starLength,
  starRotation,
  waveRadius,
  floorRadius,
  burning,
  motesOf,
  streaksOf,
  shardsOf,
  embersOf,
  sparksOf,
  smokeOf,
  flameSitesOf,
  palettes: Object.freeze({ void: VOID, flame: DF }),
  /** The world-space ground points of a plan's ground/world items (anchor assertions). */
  groundPointsOf(items) {
    return items.filter((item) => item.groundPoint).map((item) => ({ id: item.id, x: item.groundPoint.x, y: item.groundPoint.y }));
  },
  /** Convenience for pixel assertions: screen radius of the blast at time t. */
  visualRadius(t) {
    const m = Math.min(1, Math.max(0, t));
    return sphereRadius(m) + starLength(m) * 0.5;
  },
});