// Sample — pixelfx fire/fire-ring, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/fire/fire-ring.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: embers/streaks spiral into the caster's feet while the
// floor heats up, a white flash at the feet, then flames race outward across the floor in a ring and flare as the
// front passes; the rim keeps burning and sinks down behind the front over a smouldering scorch that slowly dies.
//
// Oblique rebuild:
//   * the nova centre is the caster's `feet@0` anchor (a cast is committed to that ground point), so jumping to any
//     t gives the same circle; the ring front radius is a pure function of time (upstream `outCubic` front), and its
//     analytic inverse gives every ground distance's exact ignition time — eight ground directions are covered at
//     the same instant for the same distance;
//   * every flame tongue is planted at a fixed ground coordinate (x, y) and rises in z; the ring, scorch, light
//     pools and all embers are world-plane geometry projected through the host `project`, never a squashed
//     screen-space ellipse;
//   * the front is a projected world-plane band of several metres' ground width; the flames are bucketed into
//     ground-depth bands so the host's depth sort interleaves them with the actor/pillar correctly;
//   * the white flash rides the ground plane (a projected disc + expanding hot ring) instead of the side-view
//     screen ellipse;
//   * one-shot identity preserved: 3.9 s, empty at/after the duration, the scorch fades out before the end.

import {
  PAL,
  TAU,
  clamp,
  ease,
  fireGlow,
  fitPalette,
  flameTongue,
  glowPx,
  groundDisc,
  groundItem,
  groundNovaBand,
  groundRing,
  groundScorch,
  hotFirst,
  makeR,
  msOf,
  noiseFor,
  novaOrigin,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  seg,
  smooth,
  sparkStreak,
  sparkle,
  style,
  worldItem,
  worldLine,
  worldPx,
  xScaleOf,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/fire/fire-ring.js";

export const id = "fire-ring";
export const name = "烈焰火环";
export const referenceEffectId = "pixelfx:fire/fire-ring";
export const duration = 3.9;
export const loop = false;
export const defaultSeed = 6;
export const description =
  "火星从四周旋入脚点蓄力 → 0.32s 脚点白闪、地面火环向外疾驰 → 环前缘扫过的地面点依次窜起火焰并燃烧下沉 → 焦痕与余烬缓慢熄灭。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "火星旋入蓄力" },
  { t: 0.32, label: "脚点白闪 / 火环释放" },
  { t: 0.62, label: "环扩散约 62%" },
  { t: 0.9, label: "环前缘火舌齐燃" },
  { t: 1.6, label: "环外圈燃烧 / 下沉" },
  { t: 2.8, label: "焦痕余烬冷却" },
  { t: 3.8, label: "余烬熄灭（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream fire-ring.js) -------------------------------------------
const CHARGE = 0.32; // the feet flash / ring release
const SPREAD = 0.75; // ring reaches REACH after SPREAD seconds
const REACH = 86; // world units — upstream options.reach = 92 design px, remapped for the 320x180 oblique frame
const BANDS = 7; // ground-depth buckets used for depth sorting the flame tongues
const G = 190; // world units / s^2 for the shed sparks/embers
const DURATION = 3.9;

const F = fitPalette(PAL.fire, 9);
const H = hotFirst(F); // index 0 = white-hot, 8 = dark ember (upstream `hotFirst`)
const SOOT = PAL.soot;
const GLOW = fireGlow(H);
const N = noiseFor(DURATION);

/** Ring front radius (world units) at effect-local time t: upstream `REACH * ease.outCubic(seg(t, CHARGE, +SPREAD))`. */
export function frontRadius(t) {
  if (t < CHARGE) return 0;
  return REACH * ease.outCubic(seg(t, CHARGE, CHARGE + SPREAD));
}

/** Exact time the ring front reaches a ground distance (analytic inverse of the outCubic front). */
export function arrivalTime(distance) {
  const d = clamp(distance / REACH, 0, 1);
  return CHARGE + SPREAD * (1 - Math.cbrt(1 - d));
}

/** The nova centre: the caster's feet when the cast began. */
export function centerOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/**
 * The flame sites: concentric rows of tongues planted at fixed ground coordinates. Each site is lit when the ring
 * front reaches its radius (plus a 0..0.04 s flicker delay); the rim (outer rows) burns longest.
 */
export function sitesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const sites = [];
  let i = 0;
  for (let r = 10; r <= REACH; r += 9) {
    const n = Math.max(4, Math.round(r * 0.42));
    for (let k = 0; k < n; k += 1) {
      const a = ((k + rand(S, i, 1) * 0.7) / n) * TAU;
      const rr = Math.min(REACH + 3, r + randRange(S, i, 2, -3, 3));
      const q = Math.min(1, rr / REACH);
      sites.push({
        i,
        // ground position (x/y never change; z is animated by the tongue height)
        x: Math.cos(a) * rr,
        y: Math.sin(a) * rr,
        r: rr,
        q,
        back: Math.sin(a) < 0,
        t0: arrivalTime(rr) + rand(S, i, 3) * 0.04,
        life: (0.3 + 1.0 * q * q) * randRange(S, i, 4, 0.85, 1.2),
        h: randRange(S, i, 5, 9, 15) * (0.6 + 0.55 * q),
        w: randRange(S, i, 6, 1.8, 2.7) * (0.75 + 0.3 * q),
        n: rand(S, i, 7),
      });
      i += 1;
    }
  }
  return sites;
}

/** The charge: streaks of fire spiralling in to the feet (0..CHARGE), closed-form on their own birth times. */
export function chargeStreaksOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let i = 0; i < 14; i += 1) {
    const a = rand(S, i, 11) * TAU;
    const d = randRange(S, i, 12, 26, 54);
    const t0 = randRange(S, i, 13, 0, CHARGE * 0.82);
    const life = randRange(S, i, 14, 0.16, 0.26);
    list.push({ i, a, d, t0, life });
  }
  return list;
}

/** The burst sparks: a radial fan flung out at the release, with a real height arc and a floor landing. */
export function sparksOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let i = 0; i < 44; i += 1) {
    const a = rand(S, i, 21) * TAU;
    const sp = randRange(S, i, 22, 40, 105);
    const vz = randRange(S, i, 23, 24, 74);
    const life = randRange(S, i, 24, 0.2, 0.5);
    const land = (vz + Math.sqrt(vz * vz)) / G; // launched from z=0
    list.push({ i, a, sp, vz, life, landT: Math.min(life, land) });
  }
  return list;
}

/** Embers shed off the burning ring while it runs, and from the rim afterwards. */
export function embersOf(sites, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (const site of sites) {
    if (rand(S, site.i, 31) > 0.34) continue;
    const life = randRange(S, site.i, 32, 0.5, 1.2);
    list.push({
      i: site.i,
      r: site.r,
      a: Math.atan2(site.y, site.x),
      t0: site.t0 + rand(S, site.i, 33) * 0.25,
      life,
      rise: randRange(S, site.i, 34, 4, 14),
      drift: randRange(S, site.i, 35, -3, 3),
    });
  }
  return list;
}

// ---- drawing ------------------------------------------------------------------------------------

/** The charge: fire streaks spiral into the feet and the floor under them heats up. */
function drawCharge(ctx, project, t, center, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = clamp(t / CHARGE);
  if (t < CHARGE + 0.02) {
    // motes of heat gathering at the feet
    for (let i = 0; i < 10; i += 1) {
      const age = t - randRange(S, i, 41, 0, CHARGE * 0.7);
      if (age < 0) continue;
      const u = clamp(age / 0.24);
      const a = rand(S, i, 42) * TAU;
      const d = randRange(S, i, 43, 18, 44) * (1 - ease.inCubic(u));
      const p = projectWorld(project, { x: center.x + Math.cos(a) * d, y: center.y + Math.sin(a) * d, z: 1 + (1 - u) * 3 });
      px(ctx, p.x, p.y, u < 0.4 ? H[2] : H[4], (1 - u) * 0.9);
      if (u < 0.5) glowPx(ctx, p.x, p.y, 5, H[4], 0.18 * (1 - u));
    }
    for (const s of chargeStreaksOf(seed)) {
      const age = t - s.t0;
      if (age < 0 || age > s.life) continue;
      const u = clamp(age / s.life);
      const r = s.d * (1 - ease.inCubic(u));
      const a = s.a + u * 1.9; // spirals inward
      const pos = { x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r, z: 1 + (1 - u) * 4 };
      const prevR = s.d * (1 - ease.inCubic(Math.max(0, u - 0.14)));
      const prevA = s.a + Math.max(0, u - 0.14) * 1.9;
      sparkStreak(ctx, project, pos, { x: center.x + Math.cos(prevA) * prevR, y: center.y + Math.sin(prevA) * prevR, z: 1 + (1 - u) * 4 }, 1 - u * 0.4, [H[1], H[2], H[4], H[3]]);
    }
    // the floor under the feet heats up: a growing warm pool + a ring drawing in
    const heat = 0.35 + 0.55 * k * k;
    const p = projectWorld(project, { x: center.x, y: center.y, z: 0 });
    glowPx(ctx, p.x, p.y, 10 + 16 * k, GLOW, heat * 0.7);
    groundDisc(ctx, project, center, 10 + 20 * k, {
      step: 2,
      alphaAt: (u) => 0.35 * heat * (1 - u) * (1 - u),
      colorAt: (u) => (u < 0.35 ? H[4] : H[3]),
    });
    if (k > 0.25) {
      groundRing(ctx, project, center, { radius: 30 * (1.05 - k * 0.5), color: H[2], alpha: 0.5 * (k - 0.25), segments: 26 });
    }
  }
}

/** The white release flash at the feet, then a hot ring riding out with the front. */
function drawFlash(ctx, project, t, center) {
  const age = t - CHARGE;
  if (age < 0 || age > 0.34) return;
  const k = 1 - age / 0.34;
  const p = projectWorld(project, { x: center.x, y: center.y, z: 1 });
  // a projected ground flash disc (the floor itself lights up, no floating screen ellipse)
  groundDisc(ctx, project, center, 12 + 16 * (1 - k), {
    step: 2,
    alphaAt: (u) => clamp(k * (1 - u)) * 0.9,
    colorAt: (u) => (u < 0.45 ? "#ffffff" : u < 0.8 ? H[1] : H[3]),
  });
  const fr = frontRadius(t);
  if (fr > 2) {
    // a fast hot ring running out with the front
    groundRing(ctx, project, center, { radius: fr + 2, color: "#ffffff", alpha: 0.55 * k, segments: Math.max(32, Math.ceil(fr * 1.6)) });
    groundRing(ctx, project, center, { radius: fr - 1, color: H[1], alpha: 0.4 * k, segments: Math.max(32, Math.ceil(fr * 1.6)) });
  }
  glowPx(ctx, p.x, p.y, 20 + 30 * k, GLOW, 0.75 * k);
  glowPx(ctx, p.x, p.y, 9, "#ffffff", 0.9 * k);
  // the white-hot core is painted last, on the ground plane at the feet (the floor itself flashes)
  const gp = projectWorld(project, { x: center.x, y: center.y, z: 0 });
  px(ctx, gp.x, gp.y, "#ffffff", k);
  sparkle(ctx, gp.x, gp.y, 2 + Math.round(2 * k), "#ffffff", H[1], k);
}

/** The rolling band: several projected world rings = a real ground-width wall of fire, hot at the near side. */
function drawBand(ctx, project, t, center, seed) {
  if (t < CHARGE) return;
  const u = seg(t, CHARGE, CHARGE + SPREAD + 0.1);
  const fr = frontRadius(t);
  const k = u < 0.75 ? 1 : (1 - u) / 0.25;
  if (fr < 1 || k <= 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const thick = Math.max(2, 7 * (1 - u * 0.7));
  groundNovaBand(ctx, project, center, {
    radius: fr,
    thickness: thick,
    ramp: [H[8], H[7], H[6], H[5], H[4], H[3], H[2], H[1], H[0]],
    alpha: k,
    hot: false,
    layers: [
      { inset: 0, color: H[1], alpha: 0.9 * k },
      { inset: thick * 0.25, color: H[2], alpha: 0.8 * k },
      { inset: thick * 0.5, color: H[3], alpha: 0.7 * k },
      { inset: thick * 0.75, color: H[5], alpha: 0.55 * k },
    ],
    segments: Math.max(36, Math.ceil(fr * 1.7)),
  });
  // near-side rim is hotter (screen-facing emphasis at projected world points)
  const rimN = Math.max(28, Math.ceil(fr * 1.4));
  for (let i = 0; i < rimN; i += 1) {
    const a = (i / rimN) * TAU;
    const sin = Math.sin(a);
    if (sin < 0.2) continue;
    const wp = { x: center.x + Math.cos(a) * (fr + 1), y: center.y + sin * (fr + 1), z: 0 };
    const p = projectWorld(project, wp);
    const hot = sin > 0.7 && rand(S, i, 51) > 0.4;
    style(ctx, hot ? "#ffffff" : H[6], k * (0.55 + 0.45 * sin));
    px(ctx, p.x, p.y);
    if (hot && rand(S, i, 52) > 0.55) glowPx(ctx, p.x, p.y, 4, H[4], 0.22 * k);
  }
  // the fire sheds puffs that rise and cool into smoke, and embers
  for (let j = 0; j < 18; j += 1) {
    const frame = msOf(t) / 1000;
    if (rand(S, j, 53) > 0.5) continue;
    const a = rand(S, j, 54) * TAU;
    const age = 0.25 * rand(S, j, 55);
    const born = Math.max(CHARGE, t - age);
    if (born < CHARGE) continue;
    const rb = frontRadius(born);
    if (rb < 2) continue;
    const z = 2 + age * randRange(S, j, 56, 14, 30);
    const p = projectWorld(project, { x: center.x + Math.cos(a) * rb, y: center.y + Math.sin(a) * rb, z });
    const kk = 1 - age / 0.25;
    if (kk > 0) {
      style(ctx, z > 6 ? H[4] : H[5], 0.75 * kk * k);
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 1);
      if (rand(S, j, 57 + Math.floor(frame * 10)) > 0.6) px(ctx, p.x, p.y - 1, H[6], 0.5 * kk * k);
    }
  }
}

/** The flame tongues: each site rises when the front reaches it, flares, and burns down behind the front. */
function drawSites(ctx, project, t, center, sites, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const site of sites) {
    const age = t - site.t0;
    if (age < 0 || age > site.life) continue;
    const u = age / site.life;
    const rise = ease.outBack(clamp(age / 0.08), 2);
    const fade = 1 - Math.pow(Math.max(0, (u - 0.1) / 0.9), 1.3);
    const h = site.h * rise * fade * (0.85 + 0.15 * N(t * 3.3, site.n * 10 + 3)) * (1 + 0.5 * Math.max(0, N(t * 2.6, site.n * 10 + 7) - 0.55));
    if (h < 1) continue;
    // fresh flames white-hot, then cooling as they burn down
    const layers =
      u < 0.3
        ? [
            [1, 1, 8],
            [0.8, 0.88, 7],
            [0.58, 0.7, 5],
            [0.32, 0.44, 3],
          ]
        : u < 0.65
          ? [
              [1, 1, 8],
              [0.74, 0.84, 7],
              [0.5, 0.62, 6],
              [0.26, 0.36, 5],
            ]
          : [
              [1, 1, 8],
              [0.68, 0.8, 7],
              [0.42, 0.55, 6],
            ];
    flameTongue(ctx, project, {
      site: { x: center.x + site.x, y: center.y + site.y },
      h,
      w: site.w * (0.6 + 0.4 * fade),
      N,
      t,
      seed: S,
      i: site.i,
      H,
      layers,
      sweep: N(t * 2.2, site.n * 10 + 40) * 1.4 - site.x * 0.02,
    });
  }
}

/** The scorch left behind the front: soot with sparse embers cooling, fading out at the tail. */
function drawScorch(ctx, project, t, center, seed) {
  const fr = frontRadius(t);
  if (fr < 1) return;
  const end = 1 - smooth(DURATION - 1.2, DURATION - 0.15, t);
  if (end <= 0) return;
  groundScorch(ctx, project, center, Math.min(REACH, fr + 2), {
    t,
    t0: CHARGE,
    seed,
    alpha: 0.9,
    fade: end,
    ramp: SOOT,
    emberRamp: H,
    embers: 1,
    hotLife: 1.2,
  });
  // the floor still glows warm behind the front for a while
  const gk = smooth(CHARGE, CHARGE + 0.2, t) * (1 - smooth(CHARGE + SPREAD * 0.5, CHARGE + SPREAD + 1.4, t)) * end;
  if (gk > 0.02) {
    groundDisc(ctx, project, center, Math.min(REACH, fr), {
      step: 3,
      alphaAt: (u) => 0.12 * gk * (1 - u),
      colorAt: () => H[4],
    });
  }
}

/** Fan sparks from the release + embers shed by the burning ring. */
function drawSparks(ctx, project, t, center, sparks, embers, sites) {
  const cols = [H[0], H[1], H[3], H[5]];
  if (t >= CHARGE) {
    for (const s of sparks) {
      const age = t - CHARGE;
      if (age < 0 || age > s.life) continue;
      const gt = Math.min(age, s.landT);
      const z = Math.max(0, s.vz * gt - 0.5 * G * gt * gt);
      const d = s.sp * gt;
      const pos = { x: center.x + Math.cos(s.a) * d, y: center.y + Math.sin(s.a) * d, z };
      const prevT = Math.max(0, gt - 0.03);
      const prev = {
        x: center.x + Math.cos(s.a) * s.sp * prevT,
        y: center.y + Math.sin(s.a) * s.sp * prevT,
        z: Math.max(0, s.vz * prevT - 0.5 * G * prevT * prevT),
      };
      const k = 1 - age / s.life;
      if (z > 0.2) sparkStreak(ctx, project, pos, prev, k, cols);
      else {
        const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.3 });
        px(ctx, p.x, p.y, k > 0.4 ? H[2] : H[4], k * 0.9);
      }
    }
  }
  for (const e of embers) {
    const age = t - e.t0;
    if (age < 0 || age > e.life) continue;
    const u = age / e.life;
    const d = e.r + e.drift * u;
    const z = 1 + e.rise * ease.outQuad(u) - (e.rise + 1) * u * u * 0.65;
    const wp = { x: center.x + Math.cos(e.a) * d, y: center.y + Math.sin(e.a) * d, z: Math.max(0.5, z) };
    const p = projectWorld(project, wp);
    if (u < 0.2) {
      px(ctx, p.x, p.y, H[0], 1);
      glowPx(ctx, p.x, p.y, 4, H[3], 0.3);
    } else if (u < 0.75) {
      px(ctx, p.x, p.y, u < 0.45 ? H[2] : H[4], 1 - (u - 0.2) * 0.7);
      if (u < 0.4) px(ctx, p.x + 1, p.y, H[5], 0.8);
    } else if (Math.sin(t * 22 + e.i) > -0.2) {
      px(ctx, p.x, p.y, H[5], 1 - u);
    }
  }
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
  const center = centerOf(options.resolveAnchor);
  const groundPoint = { x: center.x, y: center.y };
  const S = sanitizeSeed(seed, defaultSeed);
  const sites = sitesOf(S);
  const items = [];

  // ---- ground layer: flash pool, running band, floor light, scorch ---------------------------------
  if (time >= CHARGE && time < CHARGE + 0.34) {
    items.push(groundItem("fire-ring-flash-ground", groundPoint, (ctx, project) => drawFlash(ctx, project, time, center)));
  }
  if (time >= CHARGE && time < CHARGE + SPREAD + 0.12) {
    items.push(groundItem("fire-ring-band", groundPoint, (ctx, project) => drawBand(ctx, project, time, center, seed)));
  }
  if (time >= CHARGE) {
    items.push(groundItem("fire-ring-scorch", groundPoint, (ctx, project) => drawScorch(ctx, project, time, center, seed)));
  }

  // ---- world layer: charge, release flash, flames (bucketed by ground depth), sparks/embers --------
  if (time < CHARGE + 0.05) {
    items.push(worldItem("fire-ring-charge", groundPoint, (ctx, project) => drawCharge(ctx, project, time, center, seed)));
  }
  if (time >= CHARGE && time < CHARGE + 0.2) {
    items.push(worldItem("fire-ring-flash", groundPoint, (ctx, project) => drawFlash(ctx, project, time, center)));
  }

  // bucket the live tongues by ground depth so the host interleaves them with the actor/pillar correctly
  const bands = Array.from({ length: BANDS }, () => []);
  for (const site of sites) {
    const age = time - site.t0;
    if (age < 0 || age > site.life) continue;
    const band = clamp(Math.floor(((site.y / REACH) * 0.5 + 0.5) * BANDS), 0, BANDS - 1);
    bands[band].push(site);
  }
  for (let b = 0; b < BANDS; b += 1) {
    if (!bands[b].length) continue;
    const bandY = -REACH + ((b + 0.5) / BANDS) * 2 * REACH;
    items.push(
      worldItem(
        `fire-ring-flames-${b}`,
        { x: center.x, y: center.y + bandY },
        (ctx, project) => drawSites(ctx, project, time, center, bands[b], seed),
      ),
    );
  }

  if (time >= CHARGE && time < DURATION - 0.03) {
    items.push(
      worldItem("fire-ring-sparks", groundPoint, (ctx, project) => drawSparks(ctx, project, time, center, sparksOf(S), embersOf(sites, S), sites)),
    );
  }
  return items;
}

/** Side-view original player (vendored pixelfx fire-ring, MIT) for the horizontal reference canvas. */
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
    charge: CHARGE,
    spread: SPREAD,
    reach: REACH,
    duration: DURATION,
    bands: BANDS,
    gravity: G,
  }),
  frontRadius,
  arrivalTime,
  centerOf,
  sitesOf,
  chargeStreaksOf,
  sparksOf,
  embersOf,
});