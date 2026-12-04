// Sample — pixelfx explosions/barrel-explosion, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/explosions/barrel-explosion.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: the drum shudders, its lid bulges and it spits flame and
// smoke; at 0.8 s it blows — a fireball column, oily black smoke, sparks, embers, burning fuel flung across the
// floor, staves torn off and the lid launched high; the burning fuel keeps burning in pools while the debris lands,
// bounces and settles over a scorch that dies out at the end.
//
// Oblique rebuild:
//   * the barrel stands on the ground at the target's `feet@BLOW` world point and the burst centre is the target
//     `hit@BLOW` anchor — both are fixed-time anchor queries, so jumping to any t rebuilds the same blast;
//   * every particle/debris body is a closed-form ballistic function of its birth time and seed (no per-frame
//     simulation), so seek/jump-to-time returns exactly the linear-playback frame;
//   * the barrel is drawn as projected world-height rows; the fireball column, smoke column, brands and debris all
//     keep a real z; the scorch, oil pools, floor light, expanding dust ring and every landing point are world-plane
//     geometry projected through the host `project` — never a squashed side-view ellipse;
//   * debris is bucketed into ground-depth partitions so the host sorts it behind/in front of the actor like any
//     other world item (upstream `drawBack`/`draw` split);
//   * one-shot identity preserved: 5.2 s, empty at/after the duration.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  debrisChunk,
  ellipseFill,
  ease,
  fireGlow,
  firePuff,
  fitPalette,
  flameTongue,
  flashBurst,
  glowPx,
  groundDisc,
  groundItem,
  groundLightPool,
  groundNovaBand,
  groundScorch,
  hotFirst,
  landTime,
  lifeLeft,
  makeR,
  msOf,
  noiseFor,
  projectWorld,
  px,
  rand,
  randRange,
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
import * as original from "../vendor/pixelfx/src/fx/explosions/barrel-explosion.js";

export const id = "barrel-explosion";
export const name = "木桶爆炸";
export const referenceEffectId = "pixelfx:explosions/barrel-explosion";
export const duration = 5.2;
export const loop = false;
export const defaultSeed = 8;
export const description =
  "木桶在命中点颤栗、桶盖鼓起并从缝隙喷火冒烟 → 0.8s 炸开：火球柱、油黑烟、火星余烬、燃烧燃料抛洒、桶板与桶盖飞出 → 抛洒燃料落地继续燃烧、碎片弹跳落定、焦痕与火焰熄灭。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "木桶颤栗 / 缝隙喷火" },
  { t: 0.55, label: "桶盖鼓起 / 喷烟加剧" },
  { t: 0.8, label: "爆炸：火球柱与碎片" },
  { t: 1.05, label: "火球展开 / 桶板桶盖升空" },
  { t: 1.6, label: "燃料落地继续燃烧" },
  { t: 2.6, label: "碎片落定 / 烟柱上升" },
  { t: 4.4, label: "焦痕与余烬熄灭" },
]);

// ---- timeline (seconds; mirrors upstream barrel-explosion.js) ------------------------------------
const BLOW = 0.8; // the drum blows
const DURATION = 5.2;
const BW = 8; // barrel half width (world units, upstream BW = 8 px)
const BH = 22; // barrel height (world units, upstream BH = 22 px)
const G = 300; // world units / s^2 for the debris bodies
const SHOCK_R = 62; // ground dust-ring radius (upstream 100 design px remapped into the oblique frame)
const POCKET = 12; // debris depth buckets: how many ground-depth partitions debris is split into

const F = fitPalette(PAL.fire, 8);
const H = hotFirst(fitPalette(PAL.fire, 9));
const B = fitPalette(["#1c0a0e", "#4a1218", "#7c1a1e", "#b02a26", "#d8483a", "#f08a70"], 6); // barrel plates
const SM = PAL.smoke;
const DUST = ["#8a8496", "#7d7280", "#6e6470", "#5b5566", "#4a4652"];
const GRIT = ["#5a4f6b", "#3e3650", "#776c88"];
const OIL = "#221a22";
const SOOT = PAL.soot;
const N = noiseFor(DURATION);

/** The barrel site: the target's ground point at the blow time (a fixed world point once the cast happens). */
export function siteOf(resolveAnchor) {
  return targetGround(resolveAnchor, BLOW, { x: 82, y: -30, z: 0 });
}

/** The burst centre: the target's chest/hit anchor at the blow time. */
export function burstOf(resolveAnchor) {
  return targetHit(resolveAnchor, BLOW, { x: 82, y: -30, z: 13 });
}

// ---- deterministic closure tables (closed-form bodies, no per-frame simulation) -------------------

/** Sparks: fast radial streaks from the burst centre, landing quickly. */
export function sparksOf(site, burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 64, 100, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(45, 135);
    const z0 = burst.z + r.range(-2, 6);
    const vz = r.range(20, 120);
    const life = r.range(0.25, 0.6);
    const body = ballistic(BLOW, { x0: burst.x, y0: burst.y, z0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz, g: G });
    return { kind: r.next() < 0.5 ? 0 : 1, a, sp, body, life, landT: Math.min(body.landT, BLOW + life) };
  });
}

/** Embers: slower glowing bodies that arc out and land, keeping their glow for a while. */
export function embersOf(site, burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 30, 140, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(10, 55);
    const z0 = burst.z + r.range(-3, 8);
    const vz = r.range(20, 75);
    const life = r.range(1.2, 2.4);
    const body = ballistic(BLOW, { x0: burst.x, y0: burst.y, z0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz, g: 180, bounce: 1, restitution: 0.35 });
    return { a, body, life, landT: Math.min(body.landT, BLOW + life) };
  });
}

/** Burning brands: fuel flung out, landing and keeping a blaze at the landing point. */
export function brandsOf(site, burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 14, 180, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(32, 78);
    const z0 = burst.z + r.range(-3, 3);
    const vz = r.range(45, 115);
    const body = ballistic(BLOW, { x0: burst.x, y0: burst.y, z0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz, g: 260 });
    const rest = body.groundAt(body.landT + 1e-6);
    return {
      body,
      landT: body.landT,
      rest,
      burn: r.range(1.3, 2.3), // the blaze keeps burning this long after landing
      size: r.range(0.8, 1.4),
    };
  });
}

/** Grit: the floor's own dust and small stones thrown out low and fast. */
export function gritOf(site, burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 56, 220, (r) => {
    const u = r.range(-1, 1);
    const a = Math.atan2(site.y - burst.y, site.x - burst.x) + u * 0.9 + TAU * (r.next() < 0.5 ? 0 : 0.5);
    const sp = r.range(35, 120) * (1 - 0.4 * Math.abs(u));
    const z0 = r.range(1, 4);
    const vz = r.range(10, 46);
    const body = ballistic(BLOW + r.range(0, 0.05), { x0: burst.x, y0: burst.y, z0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz, g: 320 });
    return { body, color: GRIT[Math.floor(r.range(0, GRIT.length)) % GRIT.length], size: r.range(0.8, 1.4), life: r.range(0.4, 0.85) };
  });
}

/** The fireball column: hot puffs driven up out of the drum, cooling into smoke as they rise. */
export function columnOf(site, burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 18, 260, (r) => ({
    born: BLOW + r.range(0, 0.1),
    a: r.range(0, TAU),
    d: r.range(0, 5),
    rise: r.range(42, 92),
    life: r.range(0.75, 1.5),
    size: r.range(4.5, 8.5),
    drift: r.range(-4, 4),
  }));
}

/** The radial fireball puffs. */
export function radialFireOf(site, burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 26, 300, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(26, 72);
    const z0 = burst.z + r.range(-4, 4);
    const vz = r.range(15, 52);
    const body = ballistic(BLOW + r.range(0, 0.06), { x0: burst.x, y0: burst.y, z0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz, g: 150 });
    return { body, life: r.range(0.55, 1.05), size: r.range(3.5, 7.5) };
  });
}

/** Oily black smoke: stays around, rises and disperses. */
export function smokeOf(site, burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 18, 340, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(8, 30);
    const z0 = burst.z + r.range(-2, 10);
    const vz = r.range(26, 62);
    return {
      born: BLOW + r.range(0, 0.12),
      x0: burst.x + Math.cos(a) * sp * 0.2,
      y0: burst.y + Math.sin(a) * sp * 0.2,
      vx: Math.cos(a) * sp * 0.3,
      vy: Math.sin(a) * sp * 0.3,
      z0,
      vz,
      life: r.range(1.7, 2.8),
      size: r.range(7, 12.5),
    };
  });
}

/** Low floor dust puffs brushed out by the blast. */
export function floorDustOf(site, burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 12, 380, (r) => {
    const s = r.next() < 0.5 ? -1 : 1;
    const a = Math.atan2(site.y - burst.y, site.x - burst.x) + s * r.range(0.2, 1.2);
    const sp = r.range(34, 92);
    return {
      born: BLOW + r.range(0, 0.06),
      x: site.x + Math.cos(a) * r.range(0, 6),
      y: site.y + Math.sin(a) * r.range(0, 6),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      z0: r.range(1, 4),
      vz: r.range(4, 16),
      life: r.range(0.9, 1.7),
      size: r.range(6, 10),
    };
  });
}

/** The drum's staves: plates torn off and thrown out, tumbling, bouncing once, then resting flat. */
export function stavesOf(site, burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 9, 420, (r, i) => {
    const side = i % 2 ? 1 : -1;
    const a = r.range(0, TAU);
    const sp = r.range(38, 92);
    const z0 = r.range(6, BH - 2);
    const vz = r.range(42, 105);
    const body = ballistic(BLOW, {
      x0: site.x + Math.cos(a) * 3,
      y0: site.y + Math.sin(a) * 3,
      z0,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      vz,
      g: 280,
      bounce: 1,
      restitution: 0.32,
    });
    return {
      body,
      rest: body.groundAt(body.landT + 1e-6),
      landT: body.landT,
      side,
      spin: r.range(0, TAU),
      spinV: r.range(-11, 11) * side,
      size: r.range(2, 3),
      heat: r.range(0.35, 0.9),
    };
  });
}

/** The lid: launched high and spinning, then it comes down, bounces once and lies flat. */
export function lidOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const r = makeR(S, 0, 460);
  const body = ballistic(BLOW, {
    x0: site.x,
    y0: site.y,
    z0: BH,
    vx: r.range(-18, 18),
    vy: r.range(-18, 18),
    vz: r.range(240, 285),
    g: 300,
    bounce: 1,
    restitution: 0.3,
  });
  return { body, spin: r.range(0, TAU), spinV: r.range(9, 14), landT: body.landT, peakZ: body.peakZ };
}

/** The spilled fuel: a few dark slicks on the floor that keep burning, shrinking as they burn off. */
export function poolsOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 7, 500, (r) => {
    const a = r.range(0, TAU);
    const d = r.range(8, 34);
    return { x: site.x + Math.cos(a) * d, y: site.y + Math.sin(a) * d * 0.8, w: r.range(5, 10), born: BLOW + r.range(0, 0.2) };
  });
}

/** Debris depth partition: split a body list into POCKET ground-depth buckets by its rest ground point. */
function partitionsOf(list, restOf, site, pockets = POCKET) {
  const pocketsArr = Array.from({ length: pockets }, () => []);
  for (const item of list) {
    const p = restOf(item);
    const u = clamp(((p.y - site.y) / 54 + 1) / 2, 0, 1);
    const b = clamp(Math.floor(u * pockets), 0, pockets - 1);
    pocketsArr[b].push(item);
  }
  return pocketsArr.map((items, b) => ({ b, items, groundPoint: { x: site.x, y: site.y - 54 + ((b + 0.5) / pockets) * 108 } }));
}

// ---- drawing ------------------------------------------------------------------------------------

/** The drum: projected world-height rows with ribs/bands, its lid bulging and jittering harder as it strains. */
function drawBarrel(ctx, project, t, site) {
  const k = clamp(t / BLOW);
  const jx = Math.sin(t * 70) * k * k * 1.4;
  const jy = Math.abs(Math.sin(t * 53)) * k * k * 0.9;
  const bulge = Math.round(k * k * 2);
  const xScale = xScaleOf(project);
  const half = BW;
  for (let z = 0; z <= BH; z += 0.5) {
    const p = project({ x: site.x + jx / xScale, y: site.y, z: z + jy });
    const Y = Math.round(p.y);
    const X = Math.round(p.x);
    const v = z / BH;
    const band = v > 0.44 && v < 0.56;
    const rib = Math.abs(v - 0.33) < 0.035 || Math.abs(v - 0.67) < 0.035;
    const ribLit = Math.abs(v - 0.31) < 0.045 || Math.abs(v - 0.65) < 0.045;
    const lit = (i) => (i < 2 ? B[4] : i < 4 ? B[3] : i < 6 ? B[3] : B[2]);
    for (let sx = -half; sx <= half; sx += 1) {
      const e = Math.abs(sx) / half;
      if (e > 0.94) {
        style(ctx, B[0], 1);
        ctx.fillRect(X + sx, Y, 1, 1);
        continue;
      }
      let col;
      if (band) col = sx < -2 ? "#e8d8b0" : sx < 1 ? "#b8a888" : "#6e6050";
      else col = lit(Math.abs(sx + 8));
      if (rib) col = z > BH * 0.5 ? B[1] : B[2];
      else if (ribLit) col = B[4];
      style(ctx, col, 1);
      ctx.fillRect(X + sx, Y, 1, 1);
    }
  }
  // the lid: a horizontal disc -> a projected ellipse, pushed up as the drum swells
  const top = project({ x: site.x, y: site.y, z: BH + jy + bulge * 0.5 });
  const rx = (BW - 0.5) * xScale;
  const ry = 2.2 + bulge * 0.4;
  style(ctx, B[0], 1);
  ctx.fillRect(Math.round(top.x - rx), Math.round(top.y - ry), 1, 1);
  for (let dy = -Math.round(ry); dy <= Math.round(ry); dy += 1) {
    const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry))));
    for (let dx = -w; dx <= w; dx += 1) {
      const d = Math.hypot(dx / Math.max(1, rx), dy / Math.max(1, ry));
      const col = d > 0.78 ? (dy < 0 ? B[4] : B[2]) : B[1];
      style(ctx, dx === -w || dx === w ? B[0] : col, 1);
      ctx.fillRect(Math.round(top.x) + dx, Math.round(top.y) + dy, 1, 1);
    }
  }
  // heat building at the seam / under the lid
  glowPx(ctx, top.x, top.y, 10 + 8 * k, fireGlow(H), 0.25 + 0.4 * k * k * (0.6 + 0.4 * Math.sin(t * 40)));
  // a floor shadow under the drum
  groundDisc(ctx, project, site, 9, { step: 2, alphaAt: (u) => 0.28 * (1 - u) * (1 - u), colorAt: () => "#000000" });
}

/** Pre-blow: flame and sparks spitting out of the seam, and the smoke gathering above the lid. */
function drawVent(ctx, project, t, site, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = clamp(t / BLOW);
  if (t >= BLOW) return;
  const fireRate = (6 + 30 * k * k) / 60;
  for (let i = 0; i < 26; i += 1) {
    const born = randRange(S, i, 600, BLOW * 0.15, BLOW);
    const age = t - born;
    if (age < 0 || age > 0.28) continue;
    const side = rand(S, i, 601) < 0.5 ? -1 : 1;
    const u = clamp(age / 0.28);
    const x = site.x + side * (4 + rand(S, i, 602) * 3) + side * age * 14;
    const z = BH + 1 - age * randRange(S, i, 603, 20, 55) + 2;
    const p = projectWorld(project, { x, y: site.y, z: Math.max(0.5, z) });
    const col = u < 0.35 ? H[1] : u < 0.7 ? H[3] : H[4];
    style(ctx, col, (1 - u) * (0.7 + 0.3 * k));
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1 + (u < 0.4 ? 1 : 0), 1);
    if (u < 0.3) glowPx(ctx, p.x, p.y, 4, H[2], 0.25 * (1 - u));
    if (rand(S, i, 604) > 0.6 && u < 0.6) {
      // a spark riding the flame out of the seam
      const sp = projectWorld(project, { x, y: site.y, z: Math.max(1, z - 3) });
      px(ctx, sp.x + side * Math.round(age * 22), sp.y - Math.round(age * 12), H[0], 1 - u);
    }
  }
  // smoke collecting above the drum (thicker near the blow)
  for (let i = 0; i < 9; i += 1) {
    const born = randRange(S, i, 610, 0, BLOW);
    const age = t - born;
    const life = randRange(S, i, 611, 0.7, 1.3);
    if (age < 0 || age > life) continue;
    const u = age / life;
    const wp = {
      x: site.x + randRange(S, i, 612, -6, 6) + Math.sin(age * 3 + i) * 2,
      y: site.y + randRange(S, i, 613, -4, 4),
      z: BH + 3 + age * randRange(S, i, 614, 16, 30),
    };
    smokePuff(ctx, project, wp, 1 - u * 0.85, 3.5 + age * 3, SM, { aMul: 0.55 + 0.45 * k });
  }
  if (k > 0.85) {
    const p = projectWorld(project, { x: site.x, y: site.y, z: BH });
    glowPx(ctx, p.x, p.y, 14, H[3], 0.25 * (k - 0.85) * 6.7);
  }
  void fireRate;
}

/** The burst flash: a white-hot bloom at the chest anchor plus the floor flash under it. */
function drawFlash(ctx, project, t, site, burst) {
  const age = t - BLOW;
  if (age < 0 || age > 0.3) return;
  const k = 1 - age / 0.3;
  flashBurst(ctx, project, burst, 18 + 28 * (1 - k), H, { alpha: k, white: 0.9 });
  const bp = projectWorld(project, burst);
  // white-hot core at the hit anchor, painted last so the burst frame reads as a white flash on the chest pixel
  px(ctx, bp.x, bp.y, "#ffffff", 1);
  sparkle(ctx, bp.x, bp.y, 3, "#ffffff", H[1], k);
  const sp = projectWorld(project, { x: site.x, y: site.y, z: 1 });
  glowPx(ctx, sp.x, sp.y, 30 * k + 8, F[3], 0.7 * k);
  groundDisc(ctx, project, site, 20 + 26 * (1 - k), {
    step: 2,
    alphaAt: (u) => k * (1 - u) * 0.85,
    colorAt: (u) => (u < 0.4 ? "#ffffff" : u < 0.75 ? H[1] : H[3]),
  });
}

/** The expanding ground dust/heat ring of the blast (a real world-plane annulus). */
export function shockRadius(t) {
  if (t < BLOW) return 0;
  return SHOCK_R * ease.outCubic(clamp((t - BLOW) / 0.45, 0, 1));
}

function drawShock(ctx, project, t, site, seed) {
  const age = t - BLOW;
  if (age < 0 || age > 0.62) return;
  const k = clamp(1 - age / 0.62);
  const r = shockRadius(t);
  if (r < 1) return;
  const S = sanitizeSeed(seed, defaultSeed);
  groundNovaBand(ctx, project, site, {
    radius: r,
    thickness: Math.max(1.2, 4.5 * (1 - age / 0.45)),
    ramp: [SOOT[0], "#4a3f69", "#6e6390", F[2], F[4], F[6]],
    alpha: k,
    hot: false,
    layers: [
      { inset: 0, color: F[4], alpha: 0.75 * k },
      { inset: 2, color: "#6e6390", alpha: 0.6 * k },
      { inset: 4, color: "#4a3f69", alpha: 0.45 * k },
    ],
    segments: Math.max(36, Math.ceil(r * 1.6)),
  });
  // dust kicked up along the front
  for (let i = 0; i < 26; i += 1) {
    const a = (i / 26) * TAU + rand(S, i, 701) * 0.15;
    const z = 1 + rand(S, i, 702) * 4 + age * randRange(S, i, 703, 6, 16);
    const p = projectWorld(project, { x: site.x + Math.cos(a) * (r + 2), y: site.y + Math.sin(a) * (r + 2), z });
    px(ctx, p.x, p.y, DUST[i % DUST.length], k * (0.6 + 0.4 * Math.sin(a)));
  }
}

/** The fireball column / radial puffs / smoke column (fire cools into smoke as it ages). */
function drawFire(ctx, project, t, site, burst, seed) {
  const column = columnOf(site, burst, seed);
  for (const puff of column) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const z = burst.z + puff.rise * ease.outCubic(clamp(age / (puff.life * 0.8))) + age * 6;
    const world = { x: burst.x + Math.cos(puff.a) * puff.d + puff.drift * age, y: burst.y + Math.sin(puff.a) * puff.d, z };
    const k = 1 - u;
    if (u < 0.6) firePuff(ctx, project, world, k, puff.size * (1 - u * 0.3), H, { glowK: 0.18 });
    else smokePuff(ctx, project, world, k * 1.15, puff.size * 1.2, SM, { aMul: 0.9 });
  }
  for (const puff of radialFireOf(site, burst, seed)) {
    const age = t - puff.body.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const pos = puff.body.groundAt(t);
    const z = puff.body.zAt(t);
    const world = { x: pos.x, y: pos.y, z: Math.max(0.4, z) };
    if (u < 0.55) firePuff(ctx, project, world, 1 - u, puff.size * (1 - u * 0.25), H, { glowK: 0.16 });
    else smokePuff(ctx, project, world, 1 - u, puff.size, SM, { aMul: 0.8 });
  }
  for (const puff of smokeOf(site, burst, seed)) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const world = {
      x: puff.x0 + puff.vx * age + Math.sin(age * 2 + puff.vz) * 2,
      y: puff.y0 + puff.vy * age,
      z: puff.z0 + puff.vz * age - 2.5 * age * age,
    };
    smokePuff(ctx, project, world, 1 - u, puff.size * (0.8 + u * 0.8), SM, { aMul: 0.95 });
  }
  for (const puff of floorDustOf(site, burst, seed)) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const world = { x: puff.x + puff.vx * age, y: puff.y + puff.vy * age, z: puff.z0 + puff.vz * age - 4 * age * age };
    if (world.z < 0) continue;
    smokePuff(ctx, project, world, 1 - u, puff.size * (0.7 + u * 0.9), DUST, { aMul: 0.5 });
  }
}

/** Sparks and embers, clipped to their landing time; the streaks are drawn along the projected velocity. */
function drawSparksEmbers(ctx, project, t, site, burst, seed) {
  const sparkCols = [H[0], H[1], H[3], H[4]];
  for (const spark of sparksOf(site, burst, seed)) {
    const age = t - BLOW;
    if (age < 0 || age > spark.life) continue;
    const pos = spark.body.groundAt(t);
    const z = spark.body.zAt(t);
    const k = 1 - age / spark.life;
    const prev = spark.body.prevAt(t, 0.033);
    if (z > 0.3) sparkStreak(ctx, project, { x: pos.x, y: pos.y, z }, prev, k, sparkCols);
    else {
      const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.4 });
      px(ctx, p.x, p.y, k > 0.4 ? H[2] : H[4], k);
    }
  }
  for (const ember of embersOf(site, burst, seed)) {
    const age = t - BLOW;
    if (age < 0 || age > ember.life) continue;
    const pos = ember.body.groundAt(t);
    const z = ember.body.zAt(t);
    const u = age / ember.life;
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.3, z) });
    if (u < 0.15) {
      px(ctx, p.x, p.y, H[0], 1);
      glowPx(ctx, p.x, p.y, 5, H[2], 0.35);
    } else if (u < 0.8) {
      const flick = Math.sin(t * 21 + ember.body.born * 17) > -0.3;
      if (flick) {
        px(ctx, p.x, p.y, u < 0.4 ? H[2] : H[4], 1 - (u - 0.15) * 0.8);
        if (z < 0.5) px(ctx, p.x + 1, p.y, H[5], 0.6 * (1 - u));
      }
    }
  }
  // grit: fast low chips
  for (const g of gritOf(site, burst, seed)) {
    const age = t - g.body.born;
    if (age < 0 || age > g.life) continue;
    const k = 1 - age / g.life;
    const pos = g.body.groundAt(t);
    const z = g.body.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.2, z) });
    style(ctx, g.color, k);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
  }
}

/** Staves and the lid: closed-form bodies with tumble, one bounce, then resting flat on the floor. */
function drawStaves(ctx, project, t, site, burst, seed) {
  for (const stave of stavesOf(site, burst, seed)) {
    const body = stave.body;
    if (t < body.born) continue;
    const pos = body.groundAt(t);
    const z = body.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.4, z) });
    const age = t - body.born;
    const ang = stave.spin + stave.spinV * age;
    const flying = z > 0.5;
    debrisChunk(ctx, project, t, body, {
      shape: "stave",
      size: stave.size,
      colors: B,
      heat: Math.max(0, stave.heat - age * 0.25),
      spin: stave.spin,
      spinV: stave.spinV,
      seed,
      i: stave.side,
    });
    if (flying && Math.sin(ang) < 0.2) {
      // the hot torn edge glints as the plate turns
      px(ctx, p.x + 1, p.y - 1, H[1], 0.7);
    }
  }
  const lid = lidOf(site, seed);
  if (t >= lid.body.born) {
    const z = lid.body.zAt(t);
    const pos = lid.body.groundAt(t);
    const rest = z < 0.5;
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(rest ? 0.5 : 0.4, z) });
    const age = t - lid.body.born;
    const rx = rest ? 7.5 : Math.max(0.8, Math.abs(Math.cos(lid.spin + lid.spinV * age)) * 7.5);
    const ry = rest ? 1.6 : Math.max(1.2, Math.abs(Math.sin(lid.spin + lid.spinV * age)) * 7.5);
    ellipseFill(ctx, p.x, p.y - (rest ? 0 : 0), rx + 0.8, ry + 0.8, B[0], 1);
    ellipseFill(ctx, p.x, p.y, rx, ry, B[3], 1);
    ellipseFill(ctx, p.x - rx * 0.25, p.y - ry * 0.25, rx * 0.55, ry * 0.55, B[4], 0.9);
    if (!rest) glowPx(ctx, p.x, p.y, 4, H[2], 0.2);
  }
}

/** The spilled fuel: dark slicks + their blazes, shrinking as they burn off. */
function drawPools(ctx, project, t, site, seed) {
  if (t < BLOW) return;
  const u = t - BLOW;
  const left = 1 - smooth(1.6, 3.4, u);
  const pools = poolsOf(site, seed);
  for (const pool of pools) {
    if (u < pool.born - BLOW) continue;
    for (let x = -Math.ceil(pool.w * Math.max(0.2, left)); x <= Math.ceil(pool.w * Math.max(0.2, left)); x += 1) {
      const e = Math.abs(x) / (pool.w + 0.01);
      const n = rand(seed, Math.round(pool.x + x), Math.floor(t * 12), 9);
      const bp = projectWorld(project, { x: pool.x + x, y: pool.y, z: 0.2 });
      px(ctx, bp.x, bp.y, n < 0.25 ? F[4] : OIL, Math.min(1, left * 1.4) * (e < 0.8 ? 1 : 0.6));
      if (e < 0.55) {
        const bp2 = projectWorld(project, { x: pool.x + x, y: pool.y + 1, z: 0.2 });
        px(ctx, bp2.x, bp2.y, OIL, Math.min(1, left * 1.2) * 0.8);
      }
    }
  }
  // burning fuel keeps a low flame on each slick
  for (const pool of pools) {
    const born = BLOW + rand(seed, Math.round(pool.x * 7 + pool.y), 8) * 0.2;
    const age = t - born;
    if (age < 0) continue;
    const burn = 1 - smooth(1.4, 2.9, u);
    if (burn <= 0.02) continue;
    const h = (4 + rand(seed, Math.round(pool.x), 11) * 7) * burn * (0.8 + 0.2 * Math.sin(t * 13 + pool.x));
    flameTongue(ctx, project, {
      site: { x: pool.x, y: pool.y },
      h,
      w: 1.6 + burn,
      N,
      t,
      seed,
      i: Math.round(pool.x),
      H,
      layers: [
        [1, 1, 8],
        [0.7, 0.8, 7],
        [0.42, 0.55, 6],
      ],
    });
    groundLightPool(ctx, project, pool, 9 * burn, F[3], 0.28 * burn);
  }
}

/** Landed brands: a small blaze at each landing point that burns down. */
function drawBrandBlazes(ctx, project, t, site, burst, seed) {
  for (const brand of brandsOf(site, burst, seed)) {
    if (t < brand.landT) continue;
    const age = t - brand.landT;
    const k = 1 - age / (brand.burn + 0.5);
    if (k <= 0.02) continue;
    const h = (3 + 7 * brand.size) * k * (0.85 + 0.15 * Math.sin(t * 16 + brand.rest.x * 3));
    flameTongue(ctx, project, {
      site: brand.rest,
      h: Math.max(0.8, h),
      w: 1.2 + 1.4 * brand.size * k,
      N,
      t,
      seed,
      i: Math.round(brand.rest.x * 5 + brand.rest.y),
      H,
      layers: [
        [1, 1, 8],
        [0.72, 0.82, 7],
        [0.42, 0.55, 5],
      ],
    });
    const p = projectWorld(project, { x: brand.rest.x, y: brand.rest.y, z: 1 });
    glowPx(ctx, p.x, p.y, 5 + 6 * k, F[4], 0.25 * k);
  }
}

/** The scorch + smoke-stained floor light, dying out near the end (upstream `out` fade). */
function drawScorchAndLight(ctx, project, t, site, burst, seed) {
  const age = t - BLOW;
  if (age < 0) return;
  const out = 1 - smooth(DURATION - BLOW - 1, DURATION - BLOW - 0.2, age);
  if (out > 0.01) {
    groundScorch(ctx, project, site, 30, {
      t,
      t0: BLOW,
      seed,
      alpha: 0.95,
      fade: out,
      ramp: SOOT,
      emberRamp: H,
      embers: 1,
      hotLife: 1.4,
    });
  }
  // the burning fuel lights the floor (bright at first, then the pools' light)
  const early = 1 - smooth(0, 0.9, age);
  groundLightPool(ctx, project, site, 26, F[3], 0.4 * early);
  groundLightPool(ctx, project, site, 40, F[4], 0.18 * Math.max(0, 1 - age / 1.6));
  void burst;
}

// ---- sample contract ---------------------------------------------------------------------------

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
  const items = [];

  // ---- ground layer: scorch, oil slicks, floor light, expanding dust ring --------------------------
  if (time >= BLOW) {
    items.push(groundItem("barrel-scorch", groundPoint, (ctx, project) => drawScorchAndLight(ctx, project, time, site, burst, seed)));
  }
  if (time >= BLOW && time < BLOW + 3.2) {
    items.push(groundItem("barrel-pools", groundPoint, (ctx, project) => drawPools(ctx, project, time, site, seed)));
  }
  if (time >= BLOW && time < BLOW + 0.62) {
    items.push(groundItem("barrel-shock", groundPoint, (ctx, project) => drawShock(ctx, project, time, site, seed)));
  }

  // ---- world layer: the drum, the flash, the fire column and debris -------------------------------
  if (time < BLOW) {
    items.push(
      worldItem("barrel-prop", groundPoint, (ctx, project) => {
        drawBarrel(ctx, project, time, site);
        drawVent(ctx, project, time, site, seed);
      }),
    );
  }
  if (time >= BLOW && time < BLOW + 0.3) {
    items.push(worldItem("barrel-flash", { x: burst.x, y: burst.y }, (ctx, project) => drawFlash(ctx, project, time, site, burst)));
  }
  if (time >= BLOW && time < BLOW + 2.9) {
    items.push(worldItem("barrel-fire", groundPoint, (ctx, project) => drawFire(ctx, project, time, site, burst, seed)));
  }
  if (time >= BLOW && time < BLOW + 2.6) {
    items.push(worldItem("barrel-sparks", groundPoint, (ctx, project) => drawSparksEmbers(ctx, project, time, site, burst, seed)));
  }
  if (time >= BLOW && time < DURATION) {
    // debris split into ground-depth buckets so it sorts behind/in front of the actor (upstream drawBack/draw)
    const staves = partitionsOf(stavesOf(site, burst, seed), (stave) => stave.rest, site);
    for (const part of staves) {
      if (!part.items.length) continue;
      items.push(
        worldItem(`barrel-staves-${part.b}`, part.groundPoint, (ctx, project) => {
          for (const stave of part.items) drawStave(ctx, project, time, stave, seed);
        }),
      );
    }
    const lid = lidOf(site, seed);
    if (time >= lid.body.born) {
      const rest = lid.body.groundAt(lid.body.landT + 1e-6);
      items.push(worldItem("barrel-lid", { x: rest.x, y: rest.y }, (ctx, project) => drawLidItem(ctx, project, time, site, seed)));
    }
    const brands = partitionsOf(brandsOf(site, burst, seed), (brand) => brand.rest, site);
    for (const part of brands) {
      if (!part.items.length) continue;
      items.push(
        worldItem(`barrel-brands-${part.b}`, part.groundPoint, (ctx, project) => {
          for (const brand of part.items) drawBrand(ctx, project, time, brand, seed);
        }),
      );
    }
    items.push(worldItem("barrel-blazes", groundPoint, (ctx, project) => drawBrandBlazes(ctx, project, time, site, burst, seed)));
  }
  return items;
}

/** One stave body (split out of the partitioned item so the partition helper stays pure). */
function drawStave(ctx, project, t, stave, seed) {
  const body = stave.body;
  if (t < body.born) return;
  const pos = body.groundAt(t);
  const z = body.zAt(t);
  const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.4, z) });
  const age = t - body.born;
  const ang = stave.spin + stave.spinV * age;
  debrisChunk(ctx, project, t, body, {
    shape: "stave",
    size: stave.size,
    colors: B,
    heat: Math.max(0, stave.heat - age * 0.25),
    spin: stave.spin,
    spinV: stave.spinV,
    seed,
    i: stave.side,
  });
  if (z > 0.5 && Math.sin(ang) < 0.2) px(ctx, p.x + 1, p.y - 1, H[1], 0.7);
}

/** The lid item (same drawing as the shared helper, anchored at its rest point for depth sorting). */
function drawLidItem(ctx, project, t, site, seed) {
  const lid = lidOf(site, seed);
  if (t < lid.body.born) return;
  const z = lid.body.zAt(t);
  const pos = lid.body.groundAt(t);
  const rest = z < 0.5;
  const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(rest ? 0.5 : 0.4, z) });
  const age = t - lid.body.born;
  const rx = rest ? 7.5 : Math.max(0.8, Math.abs(Math.cos(lid.spin + lid.spinV * age)) * 7.5);
  const ry = rest ? 1.6 : Math.max(1.2, Math.abs(Math.sin(lid.spin + lid.spinV * age)) * 7.5);
  ellipseFill(ctx, p.x, p.y, rx + 0.8, ry + 0.8, B[0], 1);
  ellipseFill(ctx, p.x, p.y, rx, ry, B[3], 1);
  ellipseFill(ctx, p.x - rx * 0.25, p.y - ry * 0.25, rx * 0.55, ry * 0.55, B[4], 0.9);
  if (!rest) glowPx(ctx, p.x, p.y, 4, H[2], 0.2);
}

/** One flying brand (before it lands); after landing the blaze item takes over. */
function drawBrand(ctx, project, t, brand, seed) {
  const body = brand.body;
  if (t < body.born) return;
  if (t >= brand.landT) {
    // a glowing lump of fuel where it landed (the blaze is drawn by drawBrandBlazes)
    const p = projectWorld(project, { x: brand.rest.x, y: brand.rest.y, z: 0.5 });
    px(ctx, p.x, p.y, H[3], 0.85);
    px(ctx, p.x + 1, p.y, H[5], 0.6);
    return;
  }
  const pos = body.groundAt(t);
  const z = body.zAt(t);
  const p = projectWorld(project, { x: pos.x, y: pos.y, z });
  const age = t - body.born;
  const spin = Math.sin(age * 15 + brand.rest.x) * 1.5;
  px(ctx, p.x, p.y - 1, H[2], 1);
  px(ctx, p.x + Math.round(spin), p.y, H[4], 0.95);
  glowPx(ctx, p.x, p.y, 4, H[3], 0.3);
  void seed;
}

/** Side-view original player (vendored pixelfx barrel-explosion, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ blow: BLOW, duration: DURATION, barrelHalfWidth: BW, barrelHeight: BH, gravity: G, shockRadius: SHOCK_R, pockets: POCKET }),
  siteOf,
  burstOf,
  sparksOf,
  embersOf,
  brandsOf,
  gritOf,
  columnOf,
  radialFireOf,
  smokeOf,
  floorDustOf,
  stavesOf,
  lidOf,
  poolsOf,
  shockRadius,
});