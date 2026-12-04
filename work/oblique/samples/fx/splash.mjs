// Sample — pixelfx water/splash, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/water/splash.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the droplet recipe there follows Sprite Fusion's open-source blood,
// MIT, Hugo Duprez). Beats kept: a stone drops into still water (0.16 s) with a white surface hit, a crown leaps
// up and tears into droplets that arc out and plink down with rings of their own, a rebound jet bounces back up the
// middle and pinches off a bead, foam lace, drifting mist, and a few bubbles glug up from the sunken stone before
// the disturbed water settles. The 2.5 s one-shot timeline is unchanged.
//
// Oblique rebuild:
//   * the impact ground point is the target's `feet@HIT` world anchor (a fixed-time anchor query); the effect never
//     re-derives it from the render time, and the small water patch is committed to that point;
//   * the crown, the rebound jet and every droplet keep a real height z; the droplets are closed-form ballistic
//     bodies (`zAt`/`landT`), so jumping to any t rebuilds exactly the same flight and every droplet sits at z = 0
//     from its landing time on (asserted by the suite);
//   * the rings, the foam lace, the cavity and the wet residue are world-plane geometry projected through the host
//     `project` — never squashed screen ellipses; the crown/jet/lace heights are scaled by 1/0.85 so their
//     projected size matches the upstream design pixels;
//   * one-shot identity preserved: empty at/after 2.5 s, the wet residue is the last content.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  onceClock,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  sparkle,
  targetGround,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/water/splash.js";

export const id = "splash";
export const name = "水花溅落";
export const referenceEffectId = "pixelfx:water/splash";
export const duration = 2.5;
export const loop = false;
export const defaultSeed = 3;
export const description =
  "石头砸进目标脚下的小水洼 → 0.16s 水面白闪、水冠张开并撕成水珠/回弹水柱 → 水珠真实 z 抛物线抛出，落点起涟漪与二次水花 → 泡沫网、水雾、气泡上浮，最后只剩湿痕淡出。";

export const keyframes = Object.freeze([
  { t: 0.08, label: "石头坠落 / 水面将破" },
  { t: 0.16, label: "命中：白闪与水冠" },
  { t: 0.27, label: "水冠撕成水珠" },
  { t: 0.46, label: "回弹水柱竖起" },
  { t: 0.62, label: "水珠接连落水" },
  { t: 1.2, label: "泡沫网 / 水雾扩散" },
  { t: 2.1, label: "湿痕收尾" },
]);

// ---- timeline (seconds; mirrors upstream splash.js) ---------------------------------------------
const HIT = 0.16; // the stone hits the surface
const JET = 0.3; // the rebound jet starts this long after the hit
const TEAR = 0.11; // the crown's finger beads tear off
const DURATION = 2.5;
const Z = 1 / 0.85; // upstream design px of height -> world z
const GRAV = 820 * Z; // upstream G = 820 px/s^2
const FINGERS = 12; // upstream FINGERS = 12
const POOL_R = 24; // the small water patch under the impact (world units)
const STONE_H = 70 * Z; // upstream stone falls 70 px

const WATER = fitPalette(PAL.water, 8);
const FOAM = fitPalette(PAL.foam, 7);
const STONE = ["#1a1620", "#2d2735", "#453c4e", "#5f5468", "#7d7290", "#a296b0"];

/** The impact ground point: the target's feet at the hit time. */
export function siteOf(resolveAnchor) {
  return targetGround(resolveAnchor, HIT, { x: 82, y: -30, z: 0 });
}

// ---- upstream crown / jet curves, in world units ------------------------------------------------

/** Crown height over time u after the hit — upstream `height`. */
export function crownHeight(u) {
  return 19 * Z * ease.outCubic(clamp(u / 0.09)) * (1 - ease.inQuad(clamp((u - 0.12) / 0.3)));
}
/** The crown's foot radius — upstream `foot`. */
export function crownFoot(u) {
  return 3 + 7.5 * ease.outCubic(clamp(u / 0.45));
}
/** The crown's rolled lip radius — upstream `lip`. */
export function crownLip(u) {
  return crownFoot(u) + crownHeight(u) * 0.42 + 3 * ease.outCubic(clamp(u / 0.25));
}
/** The rebound jet's height over time u after HIT + JET — upstream `jetH`. */
export function jetHeight(u) {
  return 26 * Z * (ease.outCubic(clamp(u / 0.12)) - ease.inQuad(clamp((u - 0.15) / 0.28)));
}
/** The stone's height above the surface at effect time t (0 before it lands) — upstream stone drop. */
export function stoneHeight(t) {
  if (t >= HIT) return 0;
  const v = clamp(t / HIT);
  return STONE_H * (1 - (0.4 * v + 0.6 * v * v));
}
/** The foam lace patch's radius and strength at time t (upstream `lace(...)` call in draw). */
export function foamAt(t) {
  const u = t - HIT;
  if (u <= 0.2) return { rx: 0, k: 0 };
  const rx = 4 + 11 * ease.outCubic(clamp((u - 0.2) / 0.7));
  const k = smooth(0.2, 0.32, u) * (1 - smooth(0.5, 2.0, u)) * 0.9;
  return { rx, k };
}

/** A ring thrown out by the impact or a plink: projected world circle that spreads and fades. */
export function ringRadius(ring, age) {
  const u = clamp(age / ring.life);
  return ring.r0 + (ring.r1 - ring.r0) * (1 - Math.pow(1 - u, 2.6));
}
export function ringStrength(ring, age) {
  const u = clamp(age / ring.life);
  return ring.k * Math.pow(1 - u, 1.7) * Math.min(1, age / 0.06);
}

/** The main impact rings (upstream: two `rings.add` at the hit). */
export function ringsOf() {
  return [
    { r0: 8, r1: 56, life: 2.0, delay: 0, k: 1.35, n: 2, gap: 3.4, hot: 0.16, glint: 1 },
    { r0: 5, r1: 38, life: 1.7, delay: 0.14, k: 0.9, n: 1, gap: 2.6, hot: 0.2, glint: 0.6 },
  ];
}

// ---- closed-form droplet bodies -----------------------------------------------------------------
//
// The crown tears at HIT + TEAR: its finger-tip beads arc out with a real parabola. The crown keeps shedding
// drops while it gives way, and the falling wall sheds a few heavy ones. Everything is tabulated once from the
// seed and is a pure function of t.

/** Every droplet body of the effect: tear beads + shed drops + the jet's pinched-off bead. */
export function beadsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  // 1) the beads on the crown's finger tips tear off at HIT + TEAR
  const tearH = crownHeight(TEAR);
  const tearLip = crownLip(TEAR);
  for (let f = 0; f < FINGERS; f += 1) {
    const a = rand(S, f, 1) * TAU;
    const L = tearH * randRange(S, f, 2, 0.2, 0.36);
    const v = randRange(S, f, 3, 32, 88);
    const vz = randRange(S, f, 4, 90, 190) * Z;
    const z0 = tearH + L + 1 * Z;
    const born = HIT + TEAR;
    list.push({
      kind: "tear",
      born,
      z0,
      body: ballistic(born, {
        x0: Math.cos(a) * tearLip,
        y0: Math.sin(a) * tearLip,
        z0,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        vz,
        g: GRAV,
      }),
      size: rand(S, f, 5) > 0.7 ? 2 : 1,
    });
  }
  // 2) the crown keeps coming apart while it gives way (upstream spawns these per frame; tabulated here)
  for (let i = 0; i < 10; i += 1) {
    const u = 0.13 + (i / 10) * 0.17; // the window the crown gives way
    const a = rand(S, 20 + i, 6) * TAU;
    const rr = crownLip(u);
    const v = randRange(S, 20 + i, 7, 15, 45);
    const vz = randRange(S, 20 + i, 8, -10, 45) * Z;
    const z0 = crownHeight(u) * randRange(S, 20 + i, 9, 0.6, 1);
    const born = HIT + u;
    list.push({
      kind: "shed",
      born,
      z0,
      body: ballistic(born, { x0: Math.cos(a) * rr, y0: Math.sin(a) * rr, z0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz, g: GRAV }),
      size: 1,
    });
  }
  // 3) the falling crown sheds a few heavy drops close in (HIT + 0.3)
  const fallLip = crownLip(0.3);
  for (let i = 0; i < 8; i += 1) {
    const a = rand(S, 40 + i, 10) * TAU;
    const v = randRange(S, 40 + i, 11, 15, 40);
    const vz = randRange(S, 40 + i, 12, 30, 80) * Z;
    const z0 = randRange(S, 40 + i, 13, 3, 7) * Z;
    const born = HIT + 0.3;
    list.push({
      kind: "fall",
      born,
      z0,
      body: ballistic(born, { x0: Math.cos(a) * fallLip, y0: Math.sin(a) * fallLip, z0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz, g: GRAV }),
      size: rand(S, 40 + i, 14) > 0.6 ? 2 : 1,
    });
  }
  // 4) the jet's tip pinches off into a heavy bead that hangs and drops back
  const beadBorn = HIT + JET + 0.12;
  const beadZ = jetHeight(0.12) + 1 * Z;
  list.push({
    kind: "jet",
    born: beadBorn,
    z0: beadZ,
    body: ballistic(beadBorn, { x0: 0, y0: 0.2, z0: beadZ, vx: randRange(S, 60, 15, -6, 6), vy: 0, vz: 55 * Z, g: GRAV }),
    size: 2,
  });
  return list.map((b) => ({ ...b, landT: b.body.landT, zAt: (t) => b.body.zAt(t) }));
}

// ---- drawing ------------------------------------------------------------------------------------

/** The dark water patch + the drying wet residue left at the end. */
function drawPool(ctx, project, site, t, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const dry = smooth(1.4, 2.42, t);
  const r = POOL_R * (1 - dry * 0.25);
  groundDisc(ctx, project, site, r, {
    step: 2,
    alphaAt: (u, wx, wy) => {
      const n = rand(S, Math.round(wx), Math.round(wy), 21);
      return (0.6 - dry * 0.48) * (1 - u * 0.7) * (0.85 + 0.15 * n);
    },
    colorAt: (u, wx, wy) => {
      const n = rand(S, Math.round(wx), Math.round(wy), 22);
      return n > 0.8 ? WATER[2] : WATER[1];
    },
  });
  // the wet rim / residue ring
  const n = 40;
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * TAU;
    const p = projectWorld(project, { x: site.x + Math.cos(a) * r, y: site.y + Math.sin(a) * r, z: 0.2 });
    px(ctx, p.x, p.y, WATER[2], 0.7 - dry * 0.45);
  }
  // the impact cavity: dark inside the crown's foot (upstream drawBack)
  const u = t - HIT;
  if (u > 0 && u < 0.26) {
    const cr = crownFoot(u) * 0.85 * (1 - smooth(0.12, 0.26, u));
    if (cr > 1) {
      groundDisc(ctx, project, site, cr, {
        step: 1,
        alphaAt: (uu) => 0.75 * (1 - uu * 0.5),
        colorAt: (uu) => (uu < 0.5 ? WATER[0] : WATER[1]),
      });
    }
  }
  // a cool light on the disturbed water while it settles (upstream draws two glows)
  const p = projectWorld(project, { x: site.x, y: site.y, z: 0.2 });
  if (u > 0) {
    glowPx(ctx, p.x, p.y, 34, WATER[4], 0.2 * (1 - smooth(0, 1.6, u)));
    glowPx(ctx, p.x, p.y + 2, 64, WATER[3], 0.16 * (1 - smooth(0.1, 2.1, u)));
  }
}

/** A projected world ripple ring with dashes and a hot white crest while it is young. */
function drawRipple(ctx, project, center, ring, age, seedKey) {
  const k = ringStrength(ring, age);
  if (!(k > 0.02)) return;
  for (let j = 0; j < ring.n; j += 1) {
    const rr = ringRadius(ring, age) - j * ring.gap * (0.55 + 0.6 * clamp(age / ring.life));
    if (rr < 1) break;
    const kj = k * (1 - j * 0.35);
    const m = Math.max(10, Math.ceil(rr * 1.6));
    for (let i = 0; i < m; i += 1) {
      const a = (i / m) * TAU;
      const lit = kj * (Math.sin(a) > 0 ? 1 : 0.7);
      if (lit < 0.06) continue;
      const ro = rr + 0.5 * Math.sin(a * 2.6 + seedKey * 1.9);
      const p = projectWorld(project, { x: center.x + Math.cos(a) * ro, y: center.y + Math.sin(a) * ro, z: 0.2 });
      const hot = ring.hot > 0 && age < ring.hot && j === 0;
      px(ctx, p.x, p.y, hot && Math.sin(a) > 0 ? WATER[7] : lit > 0.55 ? WATER[6] : WATER[5], Math.min(1, lit * 1.1));
    }
  }
  // the glint on the near side (upstream ring(... glint))
  if (ring.glint > 0 && age > 0.1) {
    const rad = ringRadius(ring, age);
    const g = projectWorld(project, { x: center.x + Math.cos(2.05) * rad, y: center.y + Math.sin(2.05) * rad, z: 0.2 });
    px(ctx, g.x, g.y, "#ffffff", 1);
    glowPx(ctx, g.x, g.y, 3 + ring.glint * 2, WATER[5], 0.35 * k);
  }
}

/** Every ripple in the frame: main impact rings, beads' plink rings and the bubbles' pop rings. */
function drawRings(ctx, project, site, t, seed) {
  const rings = ringsOf();
  for (let i = 0; i < rings.length; i += 1) {
    const age = t - HIT - rings[i].delay;
    if (age < 0 || age > rings[i].life) continue;
    drawRipple(ctx, project, site, rings[i], age, i + 1);
  }
  for (const bead of beadsOf(seed)) {
    const since = t - bead.landT;
    if (since < 0 || since > 0.45) continue;
    const pos = bead.body.groundAt(bead.landT + 1e-6);
    const center = { x: site.x + pos.x, y: site.y + pos.y };
    const tiny = { r0: 0.6, r1: 2 + bead.size * 1.8, life: 0.34 + bead.size * 0.1, delay: 0, k: 0.95, n: 1, gap: 2, hot: 0.06, glint: 0 };
    if (since < 0.06) {
      const p = projectWorld(project, { x: center.x, y: center.y, z: 0.2 });
      px(ctx, p.x, p.y, "#ffffff", 1);
      glowPx(ctx, p.x, p.y, 4, WATER[5], 0.3 * (1 - since / 0.06));
    }
    drawRipple(ctx, project, center, tiny, since, bead.born * 100);
  }
  // the bubbles glug up from the sunken stone, then pop into a ring
  for (let i = 0; i < 3; i += 1) {
    const at = HIT + [0.95, 1.2, 1.5][i];
    const age = t - at;
    if (age < 0 || age > 0.6) continue;
    const S = sanitizeSeed(seed, defaultSeed);
    const bx = site.x + randRange(S, 60 + i, 21, -5, 5);
    const by = site.y + randRange(S, 60 + i, 22, -6, 6);
    if (age < 0.2) {
      const p = projectWorld(project, { x: bx, y: by, z: 0.2 });
      if (age < 0.045) px(ctx, p.x, p.y, WATER[7], 1);
      drawRipple(ctx, project, { x: bx, y: by }, { r0: 1, r1: 7, life: 0.6, delay: 0, k: 0.9, n: 1, gap: 2, hot: 0.1, glint: 0 }, age + 0.2, i * 7);
      glowPx(ctx, p.x, p.y, 4, WATER[5], 0.25 * (1 - age / 0.2));
    }
  }
}

/** The foam lace and the cold light on the disturbed surface. */
function drawFoam(ctx, project, site, t) {
  const { rx, k } = foamAt(t);
  if (rx < 1 || k <= 0.01) return;
  groundDisc(ctx, project, site, rx, {
    step: 2,
    alphaAt: (u, wx, wy) => {
      const net = Math.abs(Math.sin(wx * 0.9 + t * 3.1) * Math.cos(wy * 0.8 - t * 2.3));
      const need = 1.02 - k * (1.15 - u * 0.9);
      return net * 1.25 < need ? 0 : k * (1 - u * u) * 0.9;
    },
    colorAt: (u, wx, wy) => (Math.sin(wx * 1.3 + wy * 1.1 + t * 2) > 0.5 ? "#ffffff" : FOAM[5]),
  });
}

/** The stone falling in (with an air streak), before the hit. */
function drawStone(ctx, project, site, t) {
  if (t >= HIT) return;
  const z = stoneHeight(t);
  const p = projectWorld(project, { x: site.x, y: site.y, z });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  // a streak of air behind it
  const q = projectWorld(project, { x: site.x, y: site.y, z: z + 12 * Z });
  px(ctx, q.x, q.y, STONE[3], 0.6);
  px(ctx, q.x + 1, q.y, STONE[2], 0.5);
  // the pebble: lit upper left, shaded lower right, a dark rim
  px(ctx, X, Y, STONE[3], 1);
  px(ctx, X + 1, Y, STONE[2], 1);
  px(ctx, X, Y - 1, STONE[4], 1);
  px(ctx, X - 1, Y, STONE[1], 1);
  px(ctx, X + 1, Y + 1, STONE[1], 0.9);
}

/** The crown: a thin sheet from its foot to a rolled lip, its fingers, and the rebound jet. */
function drawCrown(ctx, project, site, t, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const u = t - HIT;
  if (u < 0 || u > 0.5) return;
  const h = crownHeight(u);
  const r0 = crownFoot(u);
  const rt = crownLip(u);
  if (h > 0.8) {
    // the sheet: three projected world rings up the wall (bottom, waist, lip) + a few vertical connectors
    const white = u < 0.045;
    const rings = [
      { rad: r0, z: 0.4, col: white ? WATER[7] : WATER[5], a: 0.9 },
      { rad: r0 + (rt - r0) * 0.55, z: 0.4 + h * 0.55, col: white ? WATER[7] : WATER[6], a: 1 },
      { rad: rt, z: 0.4 + h, col: white ? "#ffffff" : WATER[7], a: 1 },
    ];
    for (let ri = 0; ri < rings.length; ri += 1) {
      const ring = rings[ri];
      const m = Math.max(12, Math.ceil(ring.rad * TAU * 0.8));
      for (let i = 0; i < m; i += 1) {
        const a = (i / m) * TAU;
        const near = Math.sin(a) > 0;
        // the far wall is the shadowed inside, the near wall the see-through lit face
        const col = near ? ring.col : ri === 2 ? WATER[4] : WATER[3];
        const p = projectWorld(project, { x: site.x + Math.cos(a) * ring.rad, y: site.y + Math.sin(a) * ring.rad, z: ring.z });
        if (i % 2 === 0 || near) px(ctx, p.x, p.y, col, near ? ring.a : 0.8);
        if (near && ri === 2) {
          const p2 = projectWorld(project, { x: site.x + Math.cos(a) * ring.rad, y: site.y + Math.sin(a) * ring.rad, z: ring.z - 1 });
          px(ctx, p2.x, p2.y, WATER[6], 0.6);
        }
      }
    }
    // vertical connectors so the sheet reads as a wall
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * TAU + 0.13;
      for (let k = 0; k < 3; k += 1) {
        const v = (k + 0.5) / 3;
        const rad = r0 + (rt - r0) * Math.pow(v, 2.2);
        const p = projectWorld(project, { x: site.x + Math.cos(a) * rad, y: site.y + Math.sin(a) * rad, z: 0.4 + h * v });
        px(ctx, p.x, p.y, Math.sin(a) > 0 ? WATER[6] : WATER[3], 0.9);
      }
    }
    // the fingers running on up and out from the lip, a bead on each until it tears off
    const reach = 1 - smooth(TEAR, TEAR + 0.1, u);
    if (reach > 0) {
      for (let f = 0; f < FINGERS; f += 1) {
        const a = rand(S, f, 1) * TAU;
        const L = h * randRange(S, f, 2, 0.2, 0.36) * reach;
        if (L < 1) continue;
        const x0 = site.x + Math.cos(a) * rt;
        const y0 = site.y + Math.sin(a) * rt;
        const z0 = 0.4 + h;
        const p0 = projectWorld(project, { x: x0, y: y0, z: z0 });
        const p1 = projectWorld(project, { x: x0 + Math.cos(a) * L * 0.45, y: y0 + Math.sin(a) * L * 0.45, z: z0 + L });
        const near = Math.sin(a) > 0;
        px(ctx, p0.x, p0.y, white ? "#ffffff" : near ? WATER[6] : WATER[4], 1);
        px(ctx, p1.x, p1.y, white ? "#ffffff" : near ? WATER[7] : WATER[5], 1);
        px(ctx, p1.x, p1.y - 1, near ? "#ffffff" : WATER[6], 1);
        if (u > 0.04 && u < TEAR) px(ctx, p1.x, p1.y - 2, near ? "#ffffff" : WATER[6], 1);
        if (near && Math.sin(a) > 0.3) glowPx(ctx, p0.x, p0.y, 6, WATER[5], 0.22 * reach);
      }
    }
  }
  // the hit: a flat white flash on the surface for two frames, plus a sparkle
  if (u >= 0 && u < 0.07) {
    const k = 1 - u / 0.07;
    groundDisc(ctx, project, site, 10 * (0.4 + 0.6 * k), {
      step: 1,
      alphaAt: (uu) => (uu < 0.6 ? 1 : 0.7),
      colorAt: (uu) => (uu < 0.55 ? "#ffffff" : WATER[6]),
    });
    const p = projectWorld(project, { x: site.x, y: site.y, z: 3 });
    sparkle(ctx, p.x, p.y, Math.round(5 * k), WATER[6], WATER[5], 1);
  }
}

/** The rebound jet heaving up out of the middle once the crown has fallen. */
function drawJet(ctx, project, site, t) {
  const u = t - HIT - JET;
  if (u <= 0 || u >= 0.44) return;
  const h = jetHeight(u);
  if (h < 1) return;
  // a mound of water heaves up under it
  groundDisc(ctx, project, site, 5, { step: 1, alphaAt: (d) => 1 - d * 0.6, colorAt: (d) => (d < 0.5 ? "#ffffff" : WATER[6]) });
  // the column: rows of width growing towards the base, white down its lit side
  for (let z = 0; z <= h; z += 0.8) {
    const v = clamp(z / h);
    const width = 1.15 + 1.5 * v * v * v;
    const p = projectWorld(project, { x: site.x, y: site.y, z });
    const half = Math.max(1, Math.round(width));
    for (let d = -half; d <= half; d += 1) {
      const col = d < -half * 0.3 ? WATER[6] : d < half * 0.2 ? "#ffffff" : d < half * 0.7 ? WATER[5] : WATER[4];
      px(ctx, p.x + d, p.y, col, 0.95);
    }
  }
  const top = projectWorld(project, { x: site.x, y: site.y, z: h });
  // the bulb at its tip, about to pinch off
  if (u < 0.12) {
    px(ctx, top.x, top.y, WATER[5], 1);
    px(ctx, top.x - 1, top.y - 1, WATER[6], 1);
    px(ctx, top.x - 1, top.y, "#ffffff", 1);
    px(ctx, top.x, top.y - 2, WATER[7], 1);
  }
  glowPx(ctx, top.x, top.y, 6, WATER[5], 0.3);
}

/** Every droplet in flight, its streak, and its plink (rings are handled by drawRings). */
function drawDroplets(ctx, project, site, t, seed) {
  for (const bead of beadsOf(seed)) {
    if (t < bead.born) continue;
    const z = bead.zAt(t);
    const pos = bead.body.groundAt(t);
    const X = site.x + pos.x;
    const Y = site.y + pos.y;
    if (z > 0.3) {
      const p = projectWorld(project, { x: X, y: Y, z });
      const prev = bead.body.prevAt(t, 0.03);
      const q = projectWorld(project, { x: site.x + prev.x, y: site.y + prev.y, z: Math.max(0.1, prev.z) });
      px(ctx, q.x, q.y, WATER[4], 0.55);
      px(ctx, p.x, p.y, bead.size > 1 ? WATER[7] : WATER[6], 1);
      if (bead.size > 1) {
        px(ctx, p.x + 1, p.y, WATER[6], 0.9);
        px(ctx, p.x, p.y - 1, "#ffffff", 0.9);
      }
      if (z > 12) glowPx(ctx, p.x, p.y, 3, WATER[5], 0.18);
    }
  }
}

/** Low mist rolling out along the surface (screen-facing soft puffs at projected world points). */
function drawMist(ctx, project, site, t, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 9; i += 1) {
    const born = HIT + randRange(S, 70 + i, 31, 0, 0.1);
    const age = t - born;
    const life = randRange(S, 70 + i, 32, 0.9, 1.5);
    if (age < 0 || age > life) continue;
    const side = i % 2 ? 1 : -1;
    const x0 = side * randRange(S, 70 + i, 33, 4, 12);
    const y0 = randRange(S, 70 + i, 34, 1, 7);
    const vx = side * randRange(S, 70 + i, 35, 8, 24);
    const k = age / life;
    const wx = site.x + x0 + vx * (1 - Math.exp(-age * 2.4)) / 2.4;
    const wy = site.y + y0 + Math.sin(age * 1.6 + i) * 2;
    const r = 2.5 + (randRange(S, 70 + i, 36, 5, 8) - 2.5) * ease.outCubic(k);
    const p = projectWorld(project, { x: wx, y: wy, z: 1 + age * 6 });
    disc(ctx, p.x, p.y, r, WATER[5], 0.26 * (1 - k) * Math.min(1, age / 0.12));
    disc(ctx, p.x - r * 0.3, p.y - r * 0.3, r * 0.5, WATER[7], 0.2 * (1 - k) * Math.min(1, age / 0.12));
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const clock = onceClock(Number.isFinite(t) ? t : 0, DURATION);
  if (!clock) return [];
  const time = clock.time;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = siteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const items = [];

  // ---- ground layer: the water patch, the ripples, the foam lace -----------------------------------
  items.push(groundItem("splash-pool", groundPoint, (ctx, project) => drawPool(ctx, project, site, time, seed)));
  items.push(groundItem("splash-rings", groundPoint, (ctx, project) => drawRings(ctx, project, site, time, seed)));
  items.push(
    groundItem("splash-foam", groundPoint, (ctx, project) => {
      drawFoam(ctx, project, site, time);
      // a little lingering foam on the wet mark so the tail still reads as disturbed water
      if (time > HIT + 0.4) {
        const k = 0.35 * (1 - smooth(0.6, 2.4, time - HIT));
        if (k > 0.02) {
          groundDisc(ctx, project, site, Math.max(3, POOL_R * 0.7), {
            step: 2,
            alphaAt: (u, wx, wy) => {
              const n = rand(sanitizeSeed(seed, defaultSeed), Math.round(wx), Math.round(wy), 55);
              return n > 0.82 ? k * (1 - u) : 0;
            },
            colorAt: () => "#ffffff",
          });
        }
      }
    }),
  );

  // ---- world layer: the falling stone, the crown/jet, the droplets, the mist ----------------------
  if (time < HIT) {
    items.push(worldItem("splash-stone", { x: site.x, y: site.y }, (ctx, project) => drawStone(ctx, project, site, time)));
  }
  if (time >= HIT && time < HIT + 0.55) {
    items.push(worldItem("splash-crown", groundPoint, (ctx, project) => drawCrown(ctx, project, site, time, seed)));
  }
  if (time >= HIT + JET && time < HIT + JET + 0.45) {
    items.push(worldItem("splash-jet", groundPoint, (ctx, project) => drawJet(ctx, project, site, time)));
  }
  if (time >= HIT + 0.1 && time < HIT + 2.0) {
    items.push(worldItem("splash-drops", groundPoint, (ctx, project) => drawDroplets(ctx, project, site, time, seed)));
  }
  if (time >= HIT && time < HIT + 1.7) {
    items.push(worldItem("splash-mist", groundPoint, (ctx, project) => drawMist(ctx, project, site, time, seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx water/splash, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ hit: HIT, jet: JET, tear: TEAR, duration: DURATION, gravity: GRAV, fingers: FINGERS, poolRadius: POOL_R, stoneHeight: STONE_H }),
  siteOf,
  crownHeight,
  crownFoot,
  crownLip,
  jetHeight,
  stoneHeight,
  foamAt,
  ringsOf,
  ringRadius,
  ringStrength,
  beadsOf,
});