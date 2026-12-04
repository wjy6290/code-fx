// Sample — pixelfx explosions/small-explosion, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/explosions/small-explosion.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the particle recipe is adapted from Sprite Fusion's explosion, MIT).
// Beats kept: a ground blast — a white flash and two shock rings, fire that cools into a rolling smoke column,
// sparks, burning brands that land and keep burning, tumbling rocks, dust rolling out along the floor and a glowing
// scorch that cools to soot (~5.4 s one-shot, the tail is the smouldering floor and the last smoke).
//
// Oblique rebuild:
//   * the blast is committed to the target's `feet@0` ground point; the fireball/smoke column climb above it with a
//     real height z and every body is a closed-form function of its birth time and the seed;
//   * the sparks, embers, rocks, brands and grit are ballistic bodies whose height is exactly 0 from their landing
//     time on (rocks hop once and settle); the landing points are exposed through `debug` and each rock kicks its own
//     dust puff when it stops;
//   * the burnt floor is world-plane geometry: the scorch is a dithered projected disc that cools through the fire
//     ramp into soot, the two shock rings are projected world circles, and the light pools are projected discs;
//   * the burning brands land and keep a small blaze (`flameTongue`) at their own landing point, fading with the
//     scorch (upstream `Blazes`);
//   * debris is bucketed by ground depth so the host sorts it behind/in front of the actor;
//   * one-shot identity preserved: 5.4 s, empty at/after the duration, the late smoulder keeps the tail frame alive.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  debrisChunk,
  dustPuff,
  ease,
  fitPalette,
  fireGlow,
  firePuff,
  flameTongue,
  flashBurst,
  glowPx,
  groundDisc,
  groundItem,
  groundLightPool,
  groundNovaBand,
  groundRing,
  groundScorch,
  hotFirst,
  liveAge,
  noiseFor,
  projectWorld,
  px,
  sanitizeSeed,
  smooth,
  smokePuff,
  sparkStreak,
  style,
  tabulate,
  targetGround,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/explosions/small-explosion.js";

export const id = "small-explosion";
export const name = "小型爆炸";
export const referenceEffectId = "pixelfx:explosions/small-explosion";
export const duration = 5.4;
export const loop = false;
export const defaultSeed = 7;
export const description =
  "目标地面的标准爆点：白闪 + 快慢双冲击环 → 火球翻卷、冷却成上升烟柱（火星/余烬/碎石四散，石块弹跳落地扬尘）→ 燃烧碎片落地继续燃烧 → 地面焦痕由白热冷却成焦黑、余火与余烟慢慢熄灭。";

export const keyframes = Object.freeze([
  { t: 0.04, label: "白闪 / 冲击环" },
  { t: 0.2, label: "火球炸开" },
  { t: 0.55, label: "火球转烟柱" },
  { t: 1.0, label: "碎石落地 / 碎片燃烧" },
  { t: 1.8, label: "烟柱翻滚上升" },
  { t: 3.0, label: "焦痕冷却成焦黑" },
  { t: 4.6, label: "余烟 / 余烬" },
  { t: 5.35, label: "余烬熄灭（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream small-explosion.js) ---------------------------------------
const DURATION = 5.4;
const HIT_T = 0; // the blast goes off at t = 0
const RAD = 18; // the fireball radius (world units; upstream RAD = 18 * size)
const CORE_Z = 6; // the fireball centre's height (upstream Y = -RAD * 0.3)
const HOT_LIFE = 0.06; // the white flash's life (upstream `flashes`)
const RING_T = 0.34; // the outer shock ring's travel time
const RING_R = RAD * 2.7; // ...and its final radius
const RING2_R = RAD * 1.6; // the inner fast ring
const SCORCH_COOL = 2.49; // the scorch's cool time (upstream 1.2 + RAD / 14)
const BUCKETS = 6;

const F = fitPalette(PAL.fire, 8);
const H = hotFirst(fitPalette(PAL.fire, 9));
const ST = { light: "#8a7fa8", body: "#4a3f69", shade: "#2f2a3a", dust: "#8a8496" };
const SMOKE = PAL.smoke;
const DUST = ["#8a8496", "#7d7280", "#6e6470", "#5b5566"];
const SOOT = PAL.soot;
const N = noiseFor(DURATION);

/** The committed blast site: the target's ground point when the blast goes off. */
export function siteOf(options = {}) {
  return targetGround(options.resolveAnchor, HIT_T, { x: 82, y: -30, z: 0 });
}

/** The outer/inner shock ring's radius (world units) at t. */
export function ringRadius(t, outer = true) {
  if (t < 0) return 0;
  const travel = outer ? RING_T : RING_T * 0.65;
  const reach = outer ? RING_R : RING2_R;
  return reach * ease.outCubic(clamp(t / travel));
}

function dir3(r) {
  const a = r.range(0, TAU);
  const el = Math.asin(r.range(-1, 1));
  return { x: Math.cos(a) * Math.cos(el), y: Math.sin(a) * Math.cos(el), z: Math.sin(el), a, el };
}

/** The fireball: hot puffs thrown out radially from the core (upstream P.FIRE), cooling into smoke as they age. */
export function fireOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = tabulate(S, 28, 100, (r) => {
    const dir = dir3(r);
    const sp = r.range(18, 92);
    return {
      born: r.range(0, 0.05),
      life: r.range(0.55, 1.15),
      body: ballistic(0, {
        x0: site.x + dir.x * RAD * 0.3,
        y0: site.y + dir.y * RAD * 0.3,
        z0: CORE_Z + dir.z * RAD * 0.3,
        vx: dir.x * sp,
        vy: dir.y * sp,
        vz: Math.max(0, dir.z) * sp * 0.7 + 16,
        g: 150,
      }),
      size: r.range(RAD * 0.22, RAD * 0.46),
    };
  });
  // the vertical fire columns that climb out of the blast and become the smoke column
  for (let i = 0; i < 5; i += 1) {
    list.push({
      born: 0,
      life: 1.0 + i * 0.06,
      body: ballistic(0, {
        x0: site.x + (i - 2) * 3,
        y0: site.y,
        z0: CORE_Z,
        vx: 0,
        vy: 0,
        vz: 70 + i * 12,
        g: 150,
      }),
      size: RAD * 0.4 + i,
    });
  }
  return list;
}

/** Oily smoke that keeps rolling up out of the blast (upstream P.SMOKE, big). */
export function smokeOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 16, 200, (r) => {
    const a = r.range(0, TAU);
    const d = r.range(0, RAD * 0.5);
    return {
      born: r.range(0.05, 0.5),
      life: r.range(1.8, 2.8),
      p0: { x: site.x + Math.cos(a) * d, y: site.y + Math.sin(a) * d, z: CORE_Z + r.range(-2, 4) },
      v: { x: Math.cos(a) * r.range(2, 12), y: Math.sin(a) * r.range(2, 12), z: r.range(18, 46) },
      size: r.range(RAD * 0.26, RAD * 0.44),
    };
  });
}

/** Sparks: fast radial streaks (upstream 80 * POWER). */
export function sparksOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 72, 260, (r) => {
    const dir = dir3(r);
    const sp = r.range(60, 170);
    return {
      born: 0,
      life: r.range(0.18, 0.6),
      body: ballistic(0, {
        x0: site.x,
        y0: site.y,
        z0: CORE_Z,
        vx: dir.x * sp,
        vy: dir.y * sp,
        vz: Math.max(0, dir.z) * sp * 0.8 + 30,
        g: 320,
      }),
    };
  });
}

/** Embers that arc out, land and keep glowing (upstream 40 * POWER). */
export function embersOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 36, 300, (r) => {
    const dir = dir3(r);
    const sp = r.range(14, 62);
    return {
      born: r.range(0, 0.08),
      life: r.range(1.2, 2.6),
      body: ballistic(0, {
        x0: site.x,
        y0: site.y,
        z0: CORE_Z,
        vx: dir.x * sp,
        vy: dir.y * sp,
        vz: Math.max(0, dir.z) * sp * 0.6 + 28,
        g: 180,
        bounce: 1,
        restitution: 0.32,
      }),
    };
  });
}

/** Burning brands: thrown out, they land and keep a small blaze at the landing point (upstream P.BRAND/Blazes). */
export function brandsOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 12, 340, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(40, 95);
    const body = ballistic(0, {
      x0: site.x,
      y0: site.y,
      z0: CORE_Z,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      vz: r.range(55, 115),
      g: 280,
    });
    return {
      body,
      landT: body.landT,
      rest: body.groundAt(body.landT + 1e-6),
      burn: r.range(1.1, 1.9),
      size: r.range(0.8, 1.4),
    };
  });
}

/** Tumbling rocks: real z bodies that land, hop and settle; each kicks dust when it stops (upstream Bits CHUNK). */
export function rocksOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 26, 380, (r) => {
    const dir = dir3(r);
    const sp = r.range(18, 70);
    const body = ballistic(0, {
      x0: site.x + dir.x * RAD * 0.25,
      y0: site.y + dir.y * RAD * 0.25,
      z0: 3,
      vx: dir.x * sp,
      vy: dir.y * sp,
      vz: r.range(45, 105),
      g: 300,
      bounce: 1,
      restitution: 0.3,
    });
    return {
      body,
      landT: body.landT,
      rest: body.groundAt(body.landT + 1e-6),
      size: 1 + Math.floor(r.range(0, 3)),
      spin: r.range(0, TAU),
      spinV: r.range(-16, 16),
      heat: r.range(0, 0.5),
    };
  });
}

/** Grit thrown up by the blast, settling into the dirt (upstream P.GRIT, thinned). */
export function gritOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 96, 420, (r) => {
    const dir = dir3(r);
    const sp = r.range(25, 95);
    return {
      life: r.range(0.6, 1.2),
      body: ballistic(0, {
        x0: site.x,
        y0: site.y,
        z0: 1,
        vx: dir.x * sp,
        vy: dir.y * sp,
        vz: r.range(15, 70),
        g: 320,
      }),
      col: [ST.light, ST.body, ST.body, ST.shade][Math.floor(r.range(0, 4)) % 4],
      size: r.next() < 0.45 ? 2 : 1,
    };
  });
}

/** The dust skirt rolling out along the floor and the dust column punched up (upstream the P.SMOKE ring/column). */
export function dustOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const skirt = tabulate(S, 14, 460, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(RAD * 1.2, RAD * 4.5);
    return {
      born: r.range(0, 0.07),
      life: r.range(1.1, 2.0),
      p0: { x: site.x + Math.cos(a) * r.range(1, RAD * 0.4), y: site.y + Math.sin(a) * r.range(1, RAD * 0.4), z: r.range(1, 4) },
      v: { x: Math.cos(a) * sp * 0.012, y: Math.sin(a) * sp * 0.012, z: r.range(2, 14) },
      size: r.range(4, 7) + RAD / 6,
    };
  });
  const column = tabulate(S, 16, 500, (r) => {
    const a = r.range(0, TAU);
    return {
      born: r.range(0, 0.16),
      life: r.range(1.6, 2.6),
      p0: { x: site.x + Math.cos(a) * r.range(0, RAD * 0.3), y: site.y + Math.sin(a) * r.range(0, RAD * 0.3), z: r.range(2, RAD * 0.6) },
      v: { x: r.range(-6, 6), y: r.range(-6, 6), z: r.range(36, 105) },
      size: r.range(5, 9),
    };
  });
  return { skirt, column };
}

/** The late smoulder: embers and thin smoke that outlive the column and keep the one-shot's tail frame alive. */
export function lingerOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 24, 560, (r, i) => {
    const a = r.range(0, TAU);
    const d = r.range(1, RAD * 0.8);
    const born = r.range(2.6, 3.6);
    return {
      born,
      life: i % 3 === 0 ? DURATION - born : r.range(0.6, 1.2),
      p: { x: site.x + Math.cos(a) * d, y: site.y + Math.sin(a) * d, z: r.range(0.5, 2.5) },
      rise: r.range(3, 12),
      size: r.range(2.5, 5),
      col: i % 2 === 0 ? F[4] : F[5],
    };
  });
}

// ---- drawing ----------------------------------------------------------------------------------------

/** The blast flash + the two shock rings (screen-facing white core + projected ground rings). */
function drawFlash(ctx, project, t, site) {
  if (t < HOT_LIFE) {
    const k = 1 - t / HOT_LIFE;
    flashBurst(ctx, project, { x: site.x, y: site.y, z: CORE_Z }, 14 + 8 * k, F, { alpha: k, white: 0.95 });
    groundDisc(ctx, project, site, 12 + 10 * (1 - k), {
      step: 2,
      alphaAt: (u) => k * (1 - u) * 0.9,
      colorAt: (u) => (u < 0.45 ? "#ffffff" : u < 0.8 ? F[6] : F[4]),
    });
  }
  const gp = projectWorld(project, { x: site.x, y: site.y, z: 2 });
  glowPx(ctx, gp.x, gp.y, 26 + 20 * Math.max(0, 1 - t / 0.5), fireGlow(H), 0.55 * Math.max(0, 1 - t / 0.5));
  // the outer and inner shock rings are real world circles on the ground
  const outer = ringRadius(t, true);
  const inner = ringRadius(t, false);
  if (outer > 1) {
    const u = clamp(t / RING_T);
    groundRing(ctx, project, site, { radius: outer, color: u < 0.3 ? "#ffffff" : F[5], alpha: 1.05 - u, segments: Math.max(32, Math.ceil(outer * 1.6)) });
    groundRing(ctx, project, site, { radius: outer - 1.5, color: F[6], alpha: 0.5 * (1 - u), segments: Math.max(32, Math.ceil(outer * 1.6)) });
  }
  if (inner > 1) {
    const u = clamp(t / (RING_T * 0.65));
    groundRing(ctx, project, site, { radius: inner, color: F[3], alpha: 0.85 - u, segments: Math.max(28, Math.ceil(inner * 1.7)) });
  }
}

/** The fireball: fire puffs cooling into smoke, plus the smoke column and the dust volumes. */
function drawFire(ctx, project, t, site, seed, dust) {
  for (const puff of fireOf(site, seed)) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const pos = puff.body.groundAt(t);
    const z = Math.max(0.4, puff.body.zAt(t));
    const world = { x: pos.x, y: pos.y, z };
    if (u < 0.55) firePuff(ctx, project, world, 1 - u, puff.size * (1 - u * 0.2), H, { glowK: 0.17 });
    else smokePuff(ctx, project, world, 1 - u, puff.size * 1.1, SMOKE, { aMul: 0.8 });
  }
  for (const puff of smokeOf(site, seed)) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const world = {
      x: puff.p0.x + puff.v.x * age + Math.sin(age * 2 + puff.v.z) * 2,
      y: puff.p0.y + puff.v.y * age,
      // the column is capped inside the design frame (the 320x180 stage is shorter than the side-view original)
      z: Math.max(0.5, Math.min(74, puff.p0.z + puff.v.z * age - 2.5 * age * age)),
    };
    smokePuff(ctx, project, world, 1 - u, puff.size * (0.8 + u * 0.9), SMOKE, { aMul: 0.95 });
  }
  for (const puff of dust.column) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const world = {
      x: puff.p0.x + puff.v.x * age,
      y: puff.p0.y + puff.v.y * age,
      z: Math.max(0.5, Math.min(76, puff.p0.z + puff.v.z * age - 3 * age * age)),
    };
    dustPuff(ctx, project, world, 1 - u, puff.size * (0.7 + u * 0.9), DUST, { alpha: 0.7 });
  }
  for (const puff of dust.skirt) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    // the skirt spreads with an exponential (it stops at the stage edge instead of racing off it)
    const spread = 1 - Math.exp(-age * 1.5);
    const world = {
      x: puff.p0.x + puff.v.x * 46 * spread,
      y: puff.p0.y + puff.v.y * 46 * spread,
      z: Math.max(0.4, puff.p0.z + puff.v.z * age - 4 * age * age),
    };
    dustPuff(ctx, project, world, 1 - u, puff.size * (0.7 + u), DUST, { alpha: 0.55 });
  }
}

/** Sparks, embers, grit, rocks and their landing thuds. */
function drawDebris(ctx, project, t, site, seed) {
  for (const spark of sparksOf(site, seed)) {
    const age = liveAge(t, spark.born, spark.life);
    if (age === null) continue;
    const k = 1 - age / spark.life;
    const pos = spark.body.groundAt(t);
    const z = spark.body.zAt(t);
    const prev = spark.body.prevAt(t, 0.03);
    if (z > 0.4) sparkStreak(ctx, project, { x: pos.x, y: pos.y, z }, prev, k, [H[0], H[1], H[4], H[3]]);
    else {
      const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.4 });
      px(ctx, p.x, p.y, k > 0.4 ? H[2] : H[4], k);
    }
  }
  for (const ember of embersOf(site, seed)) {
    const age = liveAge(t, ember.born, ember.life);
    if (age === null) continue;
    const u = age / ember.life;
    const pos = ember.body.groundAt(t);
    const z = ember.body.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.3, z) });
    if (u < 0.15) {
      px(ctx, p.x, p.y, H[0], 1);
      glowPx(ctx, p.x, p.y, 4, H[3], 0.3);
    } else if (Math.sin(t * 21 + ember.born * 40) > -0.3) {
      px(ctx, p.x, p.y, u < 0.4 ? H[2] : H[4], 1 - (u - 0.15) * 0.7);
      if (z < 0.5) px(ctx, p.x + 1, p.y, H[5], 0.6 * (1 - u));
    }
  }
  for (const g of gritOf(site, seed)) {
    const age = liveAge(t, g.body.born, g.life);
    if (age === null) continue;
    const k = 1 - age / g.life;
    const z = g.body.zAt(t);
    const pos = g.body.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.2, z) });
    style(ctx, g.col, k);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), g.size, 1);
  }
  for (const rock of rocksOf(site, seed)) {
    if (t < rock.body.born) continue;
    debrisChunk(ctx, project, t, rock.body, {
      shape: "rock",
      size: rock.size,
      colors: [ST.shade, ST.shade, ST.body, ST.light, ST.light, "#c8c0d8"],
      heat: Math.max(0, rock.heat - t * 0.3),
      spin: rock.spin,
      spinV: rock.spinV,
      seed,
      i: 0,
    });
    // the thud dust when it has just landed
    const thudAge = t - rock.landT;
    if (thudAge >= 0 && thudAge < 0.5) {
      const k = 1 - thudAge / 0.5;
      dustPuff(ctx, project, { x: rock.rest.x, y: rock.rest.y, z: 0.8 + thudAge * 8 }, k, 1.6 + rock.size, DUST, { alpha: 0.5 });
    }
  }
}

/** The burning brands: flying while they arc, then a small blaze at their landing point. */
function drawBrands(ctx, project, t, site, seed) {
  for (const brand of brandsOf(site, seed)) {
    if (t < brand.body.born) continue;
    if (t < brand.landT) {
      const pos = brand.body.groundAt(t);
      const z = brand.body.zAt(t);
      const p = projectWorld(project, { x: pos.x, y: pos.y, z });
      const spin = Math.sin((t - brand.body.born) * 15 + brand.rest.x) * 1.5;
      px(ctx, p.x, p.y - 1, H[2], 1);
      px(ctx, p.x + Math.round(spin), p.y, H[4], 0.95);
      glowPx(ctx, p.x, p.y, 4, H[3], 0.3);
      continue;
    }
    const age = t - brand.landT;
    const k = 1 - age / (brand.burn + 0.5);
    if (k <= 0.02) continue;
    flameTongue(ctx, project, {
      site: { x: brand.rest.x, y: brand.rest.y },
      h: Math.max(0.8, (2.5 + 6 * brand.size) * k * (0.85 + 0.15 * Math.sin(t * 16 + brand.rest.x * 3))),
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

/** The glowing scorch cooling to soot, the light the fire throws, and the late smoulder embers. */
function drawScorch(ctx, project, t, site, seed) {
  const fade = Math.max(0.06, 1 - smooth(DURATION - 1.2, DURATION - 0.06, t));
  groundScorch(ctx, project, site, RAD * 1.24, {
    t,
    t0: 0,
    seed,
    alpha: 0.95,
    fade,
    ramp: SOOT,
    emberRamp: H,
    embers: 1,
    hotLife: SCORCH_COOL * 0.6,
  });
  groundLightPool(ctx, project, site, RAD * 2.2, F[3], 0.4 * Math.max(0, 1 - t / 0.7));
  groundLightPool(ctx, project, site, RAD * 3.4, F[4], 0.18 * Math.max(0, 1 - t / 1.6));
  for (const ember of lingerOf(site, seed)) {
    const age = t - ember.born;
    if (age < 0 || age > ember.life) continue;
    const k = 1 - age / ember.life;
    const p = projectWorld(project, { x: ember.p.x, y: ember.p.y, z: ember.p.z + ember.rise * age });
    px(ctx, p.x, p.y, k > 0.5 ? ember.col : F[3], Math.min(1, 0.35 + k * 1.5));
    if (k > 0.4) glowPx(ctx, p.x, p.y, 2, ember.col, 0.16 * k);
  }
}

/** The dust ring the blast brushes out along the floor (upstream `band`, both halves). */
function drawDustWave(ctx, project, t, site) {
  const u = t / 0.5;
  if (u >= 1) return;
  const r = RAD * 4.4 * ease.outCubic(u);
  if (r < 1) return;
  const k = 1.1 - u;
  groundNovaBand(ctx, project, site, {
    radius: r,
    thickness: Math.max(1.2, (2 + RAD / 9) * (1 - u)),
    alpha: k,
    hot: false,
    layers: [
      { inset: 0, color: F[5], alpha: 0.5 * k },
      { inset: 2, color: ST.light, alpha: 0.6 * k },
      { inset: 3, color: ST.body, alpha: 0.5 * k },
    ],
    segments: Math.max(36, Math.ceil(r * 1.6)),
  });
}

// ---- sample contract --------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = siteOf(options);
  const groundPoint = { x: site.x, y: site.y };
  const items = [];
  const dust = dustOf(site, seed);

  // ---- ground layer: flash/rings, dust wave, scorch, light pools ------------------------------------
  items.push(groundItem("small-ground", groundPoint, (ctx, project) => {
    drawFlash(ctx, project, time, site);
    drawDustWave(ctx, project, time, site);
    drawScorch(ctx, project, time, site, seed);
  }));

  // ---- world layer: fireball/smoke column, debris, burning brands -----------------------------------
  items.push(worldItem("small-fire", groundPoint, (ctx, project) => drawFire(ctx, project, time, site, seed, dust)));
  if (time < 2.6) items.push(worldItem("small-debris", groundPoint, (ctx, project) => drawDebris(ctx, project, time, site, seed)));
  if (time < 4.6) items.push(worldItem("small-brands", groundPoint, (ctx, project) => drawBrands(ctx, project, time, site, seed)));

  // debris buckets by ground depth so the rocks sort behind/in front of the actor
  const rocks = rocksOf(site, seed);
  const buckets = Array.from({ length: BUCKETS }, () => []);
  for (const rock of rocks) {
    const u = clamp((rock.rest.y - site.y) / 60 + 0.5, 0, 0.999);
    buckets[Math.min(BUCKETS - 1, Math.floor(u * BUCKETS))].push(rock);
  }
  for (let b = 0; b < BUCKETS; b += 1) {
    if (!buckets[b].length) continue;
    items.push(
      worldItem(`small-rocks-${b}`, { x: site.x, y: site.y - 30 + ((b + 0.5) / BUCKETS) * 60 }, (ctx, project) => {
        for (const rock of buckets[b]) {
          if (time < rock.body.born) continue;
          debrisChunk(ctx, project, time, rock.body, {
            shape: "rock",
            size: rock.size,
            colors: [ST.shade, ST.shade, ST.body, ST.light, ST.light, "#c8c0d8"],
            heat: Math.max(0, rock.heat - time * 0.3),
            spin: rock.spin,
            spinV: rock.spinV,
            seed,
            i: 0,
          });
        }
      }),
    );
  }
  return items;
}

/** Side-view original player (vendored pixelfx explosions/small-explosion, MIT) for the horizontal reference canvas. */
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
    hitTime: HIT_T,
    radius: RAD,
    coreZ: CORE_Z,
    hotLife: HOT_LIFE,
    ringTime: RING_T,
    ringRadius: RING_R,
    ring2Radius: RING2_R,
    scorchCool: SCORCH_COOL,
    buckets: BUCKETS,
    duration: DURATION,
  }),
  siteOf,
  ringRadius,
  fireOf,
  smokeOf,
  sparksOf,
  embersOf,
  brandsOf,
  rocksOf,
  gritOf,
  dustOf,
  lingerOf,
  palette: F,
});