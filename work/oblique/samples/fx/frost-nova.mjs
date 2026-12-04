// Sample — pixelfx ice/frost-nova, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ice/frost-nova.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: frost spirals into a spinning snowflake over the caster,
// then the nova blooms — a wave rolls out and three rings of ice crystals burst up out of the ground in its wake
// (tall ones close in, small ones far out), the floor frosts over and gives off cold light, the crystals hold and
// glint, then melt back into the floor while drips and vapour lift off. The upstream 3.4 s / 0.42 s charge /
// 0.62 s spread / 1.95 s hold / 0.7 s melt timeline is unchanged.
//
// Oblique rebuild:
//   * the nova centre is the caster's `feet@0` world anchor (a cast is committed to that ground point), and the ring
//     front is a pure outCubic function of time whose analytic inverse gives every ground distance's exact arrival
//     time (the same radial maths as heal-aoe): the ring is angle-independent, so the eight ground directions are
//     swept at exactly the same instant for the same distance;
//   * every crystal is planted at a fixed world ground point and its height is a real z (a world-space spike
//     rasterised through the host `project`); it rises when the ring reaches its radius and sinks at HOLD;
//   * the frost crust, the ring band, the light pools and the melt residue are world-plane geometry; the charge
//     snowflake glyph is a screen-facing magic glyph anchored at a projected world point above the ground;
//   * one-shot identity preserved: empty at/after 3.4 s, the melting frost stain is the last content.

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
  groundRing,
  novaOrigin,
  onceClock,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  sparkle,
  spikeBlade,
  tabulate,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ice/frost-nova.js";

export const id = "frost-nova";
export const name = "霜冻新星";
export const referenceEffectId = "pixelfx:ice/frost-nova";
export const duration = 3.4;
export const loop = false;
export const defaultSeed = 4;
export const description =
  "寒霜在施法者上方凝成旋转雪花 → 0.42s 霜环从脚点等距扩散、环扫过的地面点冰晶（近高远矮三圈）破土升起 → 地面结霜泛冷光、晶体颤光与飘雪 → 1.95s 起冰晶融化下沉、滴落与蒸气收尾。";

export const keyframes = Object.freeze([
  { t: 0.16, label: "寒霜旋入凝形" },
  { t: 0.42, label: "霜环释放 / 冰晶第一圈" },
  { t: 0.72, label: "环扩散约 80%" },
  { t: 1.04, label: "外圈冰晶升起 / 地面结霜" },
  { t: 1.6, label: "冰晶颤光 / 飘雪" },
  { t: 1.95, label: "开始融化下沉" },
  { t: 2.65, label: "冰晶融尽 / 湿霜残痕" },
]);

// ---- timeline (seconds; mirrors upstream frost-nova.js) ------------------------------------------
const CHARGE = 0.42; // the nova releases
const SPREAD = 0.62; // the ring reaches REACH after SPREAD seconds
const HOLD = 1.95; // the ice starts melting
const MELT = 0.7; // ...and is gone by HOLD + MELT
const DURATION = 3.4;
const REACH = 96; // upstream options.reach = 104 design px, re-mapped into the oblique frame
const CORE_Z = 28; // upstream CORE_Y = -24 px above the floor
const Z = 1 / 0.85; // upstream design px of height -> world z
const GRAV = 220; // world units / s^2 for the ice shards / drips

const ICE = fitPalette(PAL.ice, 8);
const FROST = ["#0a1e33", "#123a55", "#1e5f7a", "#3a8fa8", "#6fc4d4", "#a8e8f0", "#ddffff", "#ffffff"];

/** The nova centre: the caster's feet when the cast began. */
export function centerOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** Ring front radius at effect-local time t — upstream `front` (outCubic), shared with heal-aoe. */
export function frontRadius(t) {
  if (t < CHARGE) return 0;
  return REACH * (1 - Math.pow(1 - clamp((t - CHARGE) / SPREAD), 3));
}
/** Exact time the ring front reaches a given ground distance — upstream `reachedAt` (analytic inverse). */
export function arrivalTime(distance) {
  const d = clamp(distance / REACH, 0, 1);
  return CHARGE + SPREAD * (1 - Math.cbrt(1 - d));
}
/** The melt fraction (0 = standing, 1 = melted away). */
export const sinkAt = (t) => smooth(HOLD, HOLD + MELT, t);

// ---- the crystals -------------------------------------------------------------------------------
//
// Three rings of crystals round the caster (upstream RINGS): tall ones hugging the caster, smaller ones further
// out. In the side-view original they are laid out left/right; here they are spread over the whole circle so the
// equal-distance ring sweep reads in every ground direction.

const RINGS = [
  { q: [0.15, 0.24], h: [24, 32], w: [10, 13], n: 2, kids: 2 },
  { q: [0.36, 0.52], h: [13, 19], w: [7, 9], n: 3, kids: 1 },
  { q: [0.62, 0.9], h: [5, 10], w: [4, 6], n: 4, kids: 0 },
];

/** The crystal sites: fixed ground positions, ring-arrival birth times, real blade parts. */
export function crystalsOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const center = centerOf(resolveAnchor);
  const sites = [];
  let i = 0;
  RINGS.forEach((ring, ri) => {
    const sideCount = ring.n * 2; // upstream: both sides
    for (let sideIdx = 0; sideIdx < sideCount; sideIdx += 1) {
      const k = sideIdx % ring.n;
      const q = ring.q[0] + ((ring.q[1] - ring.q[0]) * (k + randRange(S, i, 1, 0.2, 0.8))) / ring.n;
      const h = randRange(S, i, 2, ring.h[0], ring.h[1]) * Z;
      const w = randRange(S, i, 3, ring.w[0], ring.w[1]);
      const angle = (sideIdx / sideCount) * TAU + randRange(S, i, 4, -0.18, 0.18) + ri * 0.21;
      const d = q * REACH;
      const side = sideIdx % 2 ? -1 : 1;
      const parts = [{ dx: 0, h, w, lean: side * h * randRange(S, i, 5, 0.1, 0.28), main: true }];
      for (let kid = 0; kid < ring.kids; kid += 1) {
        const s = kid % 2 ? -side : side;
        const kh = h * randRange(S, i, 6 + kid, 0.4, 0.62);
        parts.unshift({ dx: s * randRange(S, i, 8 + kid, 0.3, 0.5) * w, h: kh, w: w * 0.62, lean: s * kh * randRange(S, i, 10 + kid, 0.35, 0.6), main: false });
      }
      sites.push({
        i,
        x: center.x + Math.cos(angle) * d,
        y: center.y + Math.sin(angle) * d,
        distance: d,
        angle,
        dirX: Math.cos(angle),
        dirY: Math.sin(angle),
        t0: arrivalTime(d) + randRange(S, i, 12, 0, 0.03),
        up: false,
        phase: rand(S, i, 13),
        parts,
        h,
        ring: ri,
      });
      i += 1;
    }
  });
  return { center, sites };
}

/** A crystal's current stem height (world z) at time t: 0 before it rises, then outBack, then melted away. */
export function heightAt(site, t) {
  if (t < site.t0) return 0;
  const rise = Math.min(1.15, ease.outBack(clamp((t - site.t0) / 0.1), 2.6));
  return Math.max(0, site.h * rise * (1 - sinkAt(t)));
}

/** The ice shards: thrown out of the core at the release and out of each crystal as it bursts up. */
export function shardsOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const { center, sites } = crystalsOf(resolveAnchor, seed);
  const list = [];
  // the release: a fan of shards out of the core
  for (let i = 0; i < 22; i += 1) {
    const a = randRange(S, 300 + i, 21, -Math.PI, 0.25);
    const sp = randRange(S, 300 + i, 22, 60, 220);
    const body = ballistic(CHARGE + randRange(S, 300 + i, 23, 0, 0.03), {
      x0: center.x + randRange(S, 300 + i, 24, -3, 3),
      y0: center.y + randRange(S, 300 + i, 25, -3, 3),
      z0: CORE_Z * 0.8,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.85,
      vz: randRange(S, 300 + i, 26, 40, 170),
      g: GRAV,
    });
    list.push({ kind: "core", i, body, landT: body.landT, size: randRange(S, 300 + i, 27, 1.5, 3.5), colour: randRange(S, 300 + i, 28, 0, 1) > 0.5 ? ICE[7] : ICE[6], zAt: (t) => body.zAt(t) });
  }
  // each crystal punches up with a spray of shards
  for (const site of sites) {
    const n = 2 + Math.round(site.h / 8);
    for (let j = 0; j < n; j += 1) {
      const a = -Math.PI / 2 + randRange(S, 500 + site.i * 7 + j, 31, -1.3, 1.3);
      const sp = randRange(S, 500 + site.i * 7 + j, 32, 60, 200) * (0.5 + site.h / 40);
      const body = ballistic(site.t0, {
        x0: site.x + randRange(S, 500 + site.i * 7 + j, 33, -3, 3),
        y0: site.y + randRange(S, 500 + site.i * 7 + j, 34, -3, 3),
        z0: 0.5,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.85,
        vz: randRange(S, 500 + site.i * 7 + j, 35, 60, 210),
        g: GRAV,
      });
      list.push({ kind: "crystal", i: site.i, body, landT: body.landT, size: randRange(S, 500 + site.i * 7 + j, 36, 1.2, 2.6), colour: ICE[6], zAt: (t) => body.zAt(t) });
    }
  }
  return list;
}

/** The melt drips: a few drops running off the crystals as they sink. */
export function dripsOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const { sites } = crystalsOf(resolveAnchor, seed);
  const list = [];
  for (let i = 0; i < 14; i += 1) {
    const site = sites[Math.floor(rand(S, 700 + i, 41) * sites.length) % sites.length];
    const born = HOLD + randRange(S, 700 + i, 42, 0, MELT * 0.75);
    const z0 = Math.max(1, site.h * randRange(S, 700 + i, 43, 0.2, 0.6));
    const body = ballistic(born, { x0: site.x + randRange(S, 700 + i, 44, -3, 3), y0: site.y + randRange(S, 700 + i, 45, -3, 3), z0, vx: 0, vy: 0, vz: 8, g: GRAV });
    list.push({ i, born, body, landT: body.landT, zAt: (t) => body.zAt(t) });
  }
  return list;
}

/** The drifting snow: real z, falls to the floor and melts away in place. */
export function snowOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const { center } = crystalsOf(resolveAnchor, seed);
  return tabulate(S, 18, 800, (r, i) => {
    const a = r.range(0, TAU);
    const d = REACH * Math.sqrt(r.range(0, 0.85));
    const born = 0.55 + r.range(0, 1.5);
    const z0 = r.range(40, 92);
    const fall = r.range(16, 30);
    const landT = born + z0 / fall;
    return {
      i,
      born,
      x: center.x + Math.cos(a) * d,
      y: center.y + Math.sin(a) * d,
      z0,
      fall,
      landT,
      sway: r.range(0, TAU),
      size: r.range(1, 2.8),
      zAt(t) {
        const age = t - born;
        if (age <= 0) return z0;
        return Math.max(0, z0 - fall * age);
      },
    };
  });
}

/** The charge cloud: frost streaks spiralling in to the core and ground vapour sliding in. */
export function chargeStreaksOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 22, 900, (r, i) => ({
    i,
    a: r.range(0, TAU),
    D: r.range(26, 58),
    T: r.range(0.2, 0.3),
    born: r.range(0, CHARGE - 0.1),
    upper: r.next() > 0.35,
  }));
}

// ---- drawing ------------------------------------------------------------------------------------

/** The spinning snowflake the cold gathers into (a screen-facing magic glyph at a world point). */
function drawSnowflakeGlyph(ctx, cx, cy, L, spin, k) {
  if (L < 0.8) return;
  for (let i = 0; i < 6; i += 1) {
    const a = spin + (i * TAU) / 6;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let d = 0; d <= L; d += 1) px(ctx, cx + ca * d, cy + sa * d, d < L * 0.4 ? "#ffffff" : FROST[6], Math.min(1, k + 0.25));
    if (L > 3) {
      for (const s of [-1, 1]) {
        const bx = cx + ca * L * 0.6;
        const by = cy + sa * L * 0.6;
        const ba = a + s * 0.9;
        for (let d = 0; d <= L * 0.35; d += 1) px(ctx, bx + Math.cos(ba) * d, by + Math.sin(ba) * d, FROST[5], k);
      }
    }
  }
  px(ctx, Math.round(cx), Math.round(cy), "#ffffff", 1);
  glowPx(ctx, cx, cy, 10 + L * 3, FROST[5], 0.35 + 0.5 * k);
}

/** The charge (0..CHARGE): the snowflake gathering, streaks spiralling in, vapour along the floor. */
function drawCharge(ctx, project, site, t, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = clamp(t / CHARGE);
  const core = projectWorld(project, { x: site.x, y: site.y, z: CORE_Z });
  // the core snowflake grows and pulses, with two beats before the release
  const beat = 1 + 0.25 * Math.exp(-((t - CHARGE * 0.55) ** 2) / 0.002) + 0.3 * Math.exp(-((t - CHARGE * 0.85) ** 2) / 0.002);
  drawSnowflakeGlyph(ctx, core.x, core.y, (2 + 5.5 * k * k) * beat, t * 4, k);
  // streaks of cold spiralling in to the core
  for (const st of chargeStreaksOf(seed)) {
    const age = t - st.born;
    if (age < 0 || age > st.T) continue;
    const u = ease.inCubic(age / st.T);
    const ang = st.a + (1 - u) * 1.2;
    const dist = st.D * (1 - u);
    const z = st.upper ? CORE_Z + Math.sin(st.a) * dist * 0.8 : 2 + (1 - u) * 4;
    const wx = site.x + Math.cos(ang) * dist;
    const wy = site.y + Math.sin(st.a) * dist * 0.8;
    const p0 = projectWorld(project, { x: wx, y: wy, z: Math.max(1, z) });
    const prev = projectWorld(project, { x: wx - Math.cos(ang) * 4, y: wy - Math.sin(st.a) * 3, z: Math.max(1, z) });
    px(ctx, prev.x, prev.y, ICE[4], 0.6);
    px(ctx, p0.x, p0.y, u < 0.5 ? ICE[6] : "#ffffff", 0.95);
  }
  // vapour sliding in along the floor
  for (let i = 0; i < 8; i += 1) {
    const age = t - randRange(S, i + 60, 51, 0, CHARGE * 0.6);
    if (age < 0) continue;
    const u = clamp(age / (CHARGE * 0.8));
    const d = randRange(S, i + 60, 52, 28, 60) * (1 - u);
    const a = rand(S, i + 60, 53) * TAU;
    const p = projectWorld(project, { x: site.x + Math.cos(a) * d, y: site.y + Math.sin(a) * d * 0.8, z: 1 + u * 2 });
    px(ctx, p.x, p.y, ICE[5], 0.5 * (1 - u));
  }
  glowPx(ctx, core.x, core.y, 10 + 8 * k, ICE[4], 0.3 + 0.4 * k);
}

/** The release flash at the core. */
function drawRelease(ctx, project, site, t) {
  const age = t - CHARGE;
  if (age < 0 || age > 0.3) return;
  const k = 1 - age / 0.3;
  const core = projectWorld(project, { x: site.x, y: site.y, z: CORE_Z });
  glowPx(ctx, core.x, core.y, 14 + 16 * (1 - k), "#ffffff", 0.6 * k);
  disc(ctx, core.x, core.y, 4 + 10 * k, ICE[7], k);
  sparkle(ctx, core.x, core.y, Math.round(2 + 6 * k), "#ffffff", ICE[6], k);
  // ground flash where the wave is born
  const g = projectWorld(project, { x: site.x, y: site.y, z: 0.2 });
  glowPx(ctx, g.x, g.y, 10 * k + 4, ICE[5], 0.5 * k);
}

/** The ground frost crust that keeps pace with the front and melts back inwards. */
function drawFrostFloor(ctx, project, site, t, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = 1 - smooth(HOLD + 0.2, HOLD + MELT + 0.6, t);
  const fr = frontRadius(t);
  const rad = Math.max(12, Math.min(REACH, fr + 1));
  if (out > 0.02) {
    groundDisc(ctx, project, site, rad, {
      step: 3,
      alphaAt: (u, wx, wy) => {
        const q = u;
        const k = clamp((out * 1.15 - q) / 0.15);
        if (k <= 0) return 0;
        const n = rand(S, Math.round(wx), Math.round(wy), 61);
        return k * (0.4 + 0.4 * n);
      },
      colorAt: (u, wx, wy) => {
        const n = rand(S, Math.round(wx), Math.round(wy), 62);
        const fresh = fr > 1 && u * rad > fr - 3;
        return fresh || n < 0.25 ? "#ffffff" : n > 0.7 ? ICE[6] : ICE[5];
      },
    });
    // rime tufts standing off the frozen floor (sparse real-z bits)
    const tufts = 34;
    for (let i = 0; i < tufts; i += 1) {
      const a = rand(S, i + 70, 63) * TAU;
      const d = Math.sqrt(rand(S, i + 70, 64)) * rad * 0.92;
      const hgt = 1 + Math.round(rand(S, i + 70, 65) * 3 * (1 - d / rad));
      if (hgt < 1 || d > rad) continue;
      for (let j = 1; j <= hgt; j += 1) {
        const p = projectWorld(project, { x: site.x + Math.cos(a) * d, y: site.y + Math.sin(a) * d, z: j });
        px(ctx, p.x, p.y, j === hgt ? "#ffffff" : ICE[5], out);
      }
    }
    // a cold light pooling along the frosted ring
    const glowK = (1 - smooth(HOLD, HOLD + MELT + 0.3, t)) * smooth(CHARGE, CHARGE + 0.3, t);
    if (glowK > 0.02) {
      for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * TAU;
        const p = projectWorld(project, { x: site.x + Math.cos(a) * fr, y: site.y + Math.sin(a) * fr, z: 0.4 });
        glowPx(ctx, p.x, p.y, 8, ICE[4], 0.12 * glowK);
      }
    }
  }
  // the melting stain left at the end (the last content before the empty frame)
  const residue = 0.12 + 0.5 * (1 - smooth(2.5, 3.2, t));
  if (residue > 0.02) {
    groundDisc(ctx, project, site, 22, {
      step: 3,
      alphaAt: (u, wx, wy) => residue * (1 - u) * (0.5 + 0.5 * rand(S, Math.round(wx), Math.round(wy), 66)),
      colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 67) > 0.8 ? ICE[5] : ICE[3]),
    });
  }
}

/** The expanding nova ring: a world-plane band of several projected rings. */
function drawNovaRing(ctx, project, site, t) {
  if (t < CHARGE) return;
  const u = clamp((t - CHARGE) / (SPREAD + 0.15));
  if (u >= 1) return;
  const fr = frontRadius(t);
  if (fr < 1) return;
  const thick = Math.max(2, 10 * Math.pow(1 - u, 0.7));
  const k = u < 0.75 ? 1 : (1 - u) / 0.25;
  for (let i = 0; i < thick; i += 1) {
    const rr = fr - i * 0.9;
    if (rr < 1) break;
    const col = i < 1 ? ICE[7] : i < 3 ? ICE[6] : ICE[5];
    groundRing(ctx, project, site, { radius: rr, color: col, alpha: k * (1 - i / (thick + 1)), segments: Math.max(28, Math.ceil(rr * 1.4)) });
  }
  // the near side of the front catches the light
  const rimN = Math.max(20, Math.ceil(fr * 1.1));
  for (let i = 0; i < rimN; i += 1) {
    const a = (i / rimN) * TAU;
    const sin = Math.sin(a);
    if (sin < 0.25) continue;
    const p = projectWorld(project, { x: site.x + Math.cos(a) * (fr + 1), y: site.y + sin * (fr + 1), z: 0.5 });
    px(ctx, p.x, p.y, sin > 0.75 ? "#ffffff" : ICE[6], k * (0.55 + 0.45 * sin));
    if (sin > 0.8) glowPx(ctx, p.x, p.y, 4, ICE[5], 0.2 * k);
  }
  // cold light thrown ahead of the running front
  const head = projectWorld(project, { x: site.x, y: site.y + fr, z: 1 });
  glowPx(ctx, head.x, head.y, 6, ICE[5], 0.32 * k);
}

/** One crystal site: its main blade + kids, with real z and the glint sweep. */
function drawCrystalSite(ctx, project, crystals, t, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const m = sinkAt(t);
  for (const site of crystals.sites) {
    if (t < site.t0 || m >= 1) continue;
    const age = t - site.t0;
    const g = ease.outBack(clamp(age / 0.1), 2.6);
    const white = age < 0.03;
    const sw = ((((t - site.t0) * 0.7 + site.phase * 3) % 1.6) / 0.5);
    for (let p = site.parts.length - 1; p >= 0; p -= 1) {
      const part = site.parts[p];
      const h = part.h * g * (1 - m);
      const w = part.w * (1 - m * 0.3);
      if (h < 0.8) continue;
      const tx = site.x + site.dirX * part.lean * g * (1 - m) + site.dirY * part.dx;
      const ty = site.y + site.dirY * part.lean * g * (1 - m) - site.dirX * part.dx;
      spikeBlade(ctx, project, {
        base: { x: site.x + site.dirY * part.dx, y: site.y - site.dirX * part.dx, z: 0 },
        tip: { x: tx, y: ty, z: h },
        width: Math.max(2, w),
        palette: ICE,
        alpha: 1,
        white,
        glint: sw >= 0 && sw <= 1 ? sw : -1,
        jag: site.ring === 2 ? 0.55 : -1,
      });
    }
    // a pop of light as each crystal bursts up, and a cold glow while it stands
    const pop = clamp(1 - age / 0.15);
    if (pop > 0.02) {
      const p = projectWorld(project, { x: site.x, y: site.y, z: 1.5 });
      glowPx(ctx, p.x, p.y, 5, "#ffffff", 0.4 * pop);
      sparkle(ctx, p.x, p.y, Math.round(1 + 2 * pop), "#ffffff", ICE[6], pop);
    }
    const mid = projectWorld(project, { x: site.x, y: site.y, z: site.h * 0.45 * (1 - m) });
    glowPx(ctx, mid.x, mid.y, 4, ICE[5], 0.16 * (1 - m));
    // glints running over the standing ice
    if (t > CHARGE + 0.2 && t < HOLD + 0.2 && sw > 0 && sw < 1) {
      const gp = projectWorld(project, { x: site.x, y: site.y, z: site.h * (0.25 + sw * 0.55) * (1 - m) });
      if (rand(S, site.i, Math.floor(t * 10)) > 0.45) sparkle(ctx, gp.x, gp.y, 1, "#ffffff", ICE[6], 0.8);
    }
  }
}

/** The charge/release shards and the drifting snow: closed-form bodies with a real z. */
function drawShards(ctx, project, t, shards, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const shard of shards) {
    if (t < shard.body.born) continue;
    const z = shard.zAt(t);
    const pos = shard.body.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.3, z) });
    if (z > 0.3) {
      const prev = shard.body.prevAt(t, 0.033);
      const q = projectWorld(project, { x: prev.x, y: prev.y, z: Math.max(0.2, prev.z) });
      px(ctx, q.x, q.y, ICE[4], 0.5);
      px(ctx, p.x, p.y, shard.colour, 1);
      if (shard.size > 2) px(ctx, p.x + 1, p.y - 1, "#ffffff", 0.85);
    } else {
      // settled ice chips on the floor: a short white dash that slowly fades
      const since = t - shard.landT;
      if (since > 1.4) continue;
      const a = 1 - since / 1.4;
      px(ctx, p.x, p.y, ICE[6], a);
      px(ctx, p.x + 1, p.y, ICE[4], a * 0.8);
      if (rand(S, shard.i + 7, Math.floor(t * 8)) > 0.8) px(ctx, p.x, p.y - 1, "#ffffff", a);
    }
  }
}

function drawSnow(ctx, project, t, snow, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const f of snow) {
    const age = t - f.born;
    if (age < 0) continue;
    const z = f.zAt(t);
    const sway = Math.sin(age * 1.8 + f.sway) * 2;
    const p = projectWorld(project, { x: f.x + sway, y: f.y, z });
    if (z > 0.2) {
      px(ctx, p.x, p.y, f.size > 2 ? "#ffffff" : ICE[6], 0.9);
      if (f.size > 2.2) {
        px(ctx, p.x - 1, p.y, ICE[6], 0.8);
        px(ctx, p.x + 1, p.y, ICE[6], 0.8);
        px(ctx, p.x, p.y - 1, "#ffffff", 0.8);
      }
      if (rand(S, f.i, Math.floor(t * 12)) > 0.92) glowPx(ctx, p.x, p.y, 2, ICE[5], 0.16);
    } else {
      const melt = t - f.landT;
      if (melt < 0 || melt > 0.45) continue;
      px(ctx, p.x, p.y, ICE[5], 1 - melt / 0.45);
    }
  }
}

function drawDrips(ctx, project, t, drips) {
  for (const d of drips) {
    if (t < d.born) continue;
    const z = d.zAt(t);
    const pos = d.body.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.2, z) });
    px(ctx, p.x, p.y, ICE[6], 0.95);
    if (z > 0.3) px(ctx, p.x, p.y - 1, "#ffffff", 0.8);
    else if (t - d.landT < 0.2) glowPx(ctx, p.x, p.y, 4, ICE[5], 0.25 * (1 - (t - d.landT) / 0.2));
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
  const center = centerOf(options.resolveAnchor);
  const groundPoint = { x: center.x, y: center.y };
  const crystals = crystalsOf(options.resolveAnchor, seed);
  const items = [];

  // ---- ground layer: the frosted floor and the rolling nova ring --------------------------------
  items.push(groundItem("frost-nova-frost", groundPoint, (ctx, project) => drawFrostFloor(ctx, project, center, time, seed)));
  if (time >= CHARGE && time < CHARGE + SPREAD + 0.15) {
    items.push(groundItem("frost-nova-ring", groundPoint, (ctx, project) => drawNovaRing(ctx, project, center, time)));
  }

  // ---- world layer: charge, release, crystals, shards, snow, drips -------------------------------
  if (time < CHARGE + 0.55) {
    items.push(worldItem("frost-nova-charge", groundPoint, (ctx, project) => drawCharge(ctx, project, center, time, seed)));
  }
  if (time >= CHARGE && time < CHARGE + 0.3) {
    items.push(worldItem("frost-nova-release", groundPoint, (ctx, project) => drawRelease(ctx, project, center, time)));
  }
  // the crystals are split into ground-depth bands so the host interleaves them with the actor
  const BANDS = 4;
  const bands = Array.from({ length: BANDS }, (_, b) => ({ b, sites: [] }));
  for (const site of crystals.sites) {
    const b = clamp(Math.floor(((site.y - center.y) / (REACH * 2) + 0.5) * BANDS), 0, BANDS - 1);
    bands[b].sites.push(site);
  }
  for (const band of bands) {
    const live = band.sites.some((site) => time >= site.t0 && sinkAt(time) < 1);
    if (!live) continue;
    const bandY = center.y + ((band.b + 0.5) / BANDS - 0.5) * REACH * 2;
    items.push(
      worldItem(`frost-nova-crystals-${band.b}`, { x: center.x, y: bandY }, (ctx, project) => {
        const sub = { center: crystals.center, sites: band.sites };
        drawCrystalSite(ctx, project, sub, time, seed);
      }),
    );
  }
  if (time >= CHARGE) {
    const shards = shardsOf(options.resolveAnchor, seed);
    items.push(worldItem("frost-nova-shards", groundPoint, (ctx, project) => drawShards(ctx, project, time, shards, seed)));
  }
  if (time >= 0.55 && time < 2.95) {
    const snow = snowOf(options.resolveAnchor, seed);
    items.push(worldItem("frost-nova-snow", groundPoint, (ctx, project) => drawSnow(ctx, project, time, snow, seed)));
  }
  if (time >= HOLD && time < HOLD + MELT + 0.4) {
    const drips = dripsOf(options.resolveAnchor, seed);
    items.push(worldItem("frost-nova-drips", groundPoint, (ctx, project) => drawDrips(ctx, project, time, drips)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx ice/frost-nova, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ charge: CHARGE, spread: SPREAD, hold: HOLD, melt: MELT, duration: DURATION, reach: REACH, coreZ: CORE_Z, gravity: GRAV, rings: RINGS }),
  centerOf,
  frontRadius,
  arrivalTime,
  sinkAt,
  crystalsOf,
  heightAt,
  shardsOf,
  dripsOf,
  snowOf,
  chargeStreaksOf,
});