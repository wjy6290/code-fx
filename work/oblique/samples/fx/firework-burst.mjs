// Sample — pixelfx explosions/firework-burst, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/explosions/firework-burst.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the sparkle itself is adapted from Sprite Fusion's sparkle, MIT).
// Beats kept: a shell climbs out of the ground and fizzes a gold trail, slows, and bursts into a sphere of coloured
// trailing stars round a gold core; the stars droop on glittering trails, turn from gold to their own colour,
// crackle into white pops and fade, leaving glitter drifting down (~3.6 s one-shot).
//
// Oblique rebuild:
//   * the shell is launched from the target's `feet@0` ground point (a fixed world anchor) and bursts 62 world units
//     above it — a low air burst whose *whole sphere* fits the 320x180 frame (the ground keeps only a small pool of
//     light where the shell left, per the upstream `bg: "sky"` effect's lack of ground scarring);
//   * the shell, the stars, their trails, the glitter and the falling embers are all closed-form 3D bodies: a star is
//     an exponential-drag + gravity projectile with an azimuth *and* an elevation, so its trail is a real projected
//     world polyline, never a side-view screen line;
//   * the burst flash / 8-ray flare / white heart are camera-facing light at the projection of the burst point;
//   * one-shot identity preserved: 3.6 s, empty at/after the duration, the late falling glitter keeps the tail frame
//     alive.

import {
  TAU,
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  linePx,
  makeR,
  projectWorld,
  px,
  sanitizeSeed,
  smooth,
  sparkle,
  style,
  tabulate,
  targetGround,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/explosions/firework-burst.js";

export const id = "firework-burst";
export const name = "烟花爆裂";
export const referenceEffectId = "pixelfx:explosions/firework-burst";
export const duration = 3.6;
export const loop = false;
export const defaultSeed = 9;
export const description =
  "目标点正上方 62 世界单位处的空中烟花：地面一点光 → 弹体拖着金色火星与烟丝升空 → 炸开成球状彩色拖尾星火 + 金色核心/八芒闪光 → 星火转色、下垂、拖尾生辉、白点噼啪 → 下坠余烬飘散。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "弹体升空 / 金色尾迹" },
  { t: 0.42, label: "空中爆裂 / 八芒闪光" },
  { t: 0.62, label: "球状星火张开" },
  { t: 1.1, label: "星火转色 / 拖尾" },
  { t: 1.9, label: "白点噼啪 / 余烬" },
  { t: 2.7, label: "星火熄灭" },
  { t: 3.55, label: "余烬散尽（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream firework-burst.js) -----------------------------------------
const DURATION = 3.6;
const HIT_T = 0.42; // the burst instant = the anchor query time (upstream RISE)
const RISE = 0.42; // the shell's climb
const BURST_Z = 62; // burst height above the target's ground point (world units; guide: z 60..90)
const DRAG = 2.6; // exponential drag of the stars (upstream DRAG)
const GRAV = 88; // gravity on the stars (upstream G)
const TRAIL = 0.34; // a star's trail length in seconds (upstream TRAIL)
const TURN = 0.22; // the gold-first beat before a star takes its own colour (upstream TURN)
const MAIN_SPEED = 130; // 66 stars' initial speed (world/s) — remapped down from 236 px/s to fit 320x180
const GOLD_SPEED = 72; // the 26 gold stars' speed
const TRAIL_STEPS = 9; // samples per trail polyline

// upstream firework-burst palettes (MIT): magenta body + gold core
const C = fitPalette(["#3d0a33", "#701560", "#b0228f", "#f53cd1", "#ff86e6", "#ffd2f6", "#ffffff"], 7);
const K = fitPalette(["#4a2c08", "#86520c", "#c48412", "#f0b424", "#ffe066", "#fff6c4", "#ffffff"], 7);
const WHITE = "#ffffff";

/** The launch ground point: the target's feet when the shell bursts (fixed world anchor). */
export function siteOf(options = {}) {
  return targetGround(options.resolveAnchor, HIT_T, { x: 82, y: -30, z: 0 });
}

/** The burst point: straight up BURST_Z world units from the launch point. */
export function burstPointOf(options = {}) {
  const site = siteOf(options);
  return { x: site.x, y: site.y, z: BURST_Z };
}

/** The shell's height (world z) during its climb (upstream y = Y0 * (1 - ease.outCubic(t / RISE))). */
export function shellZ(t) {
  return BURST_Z * ease.outCubic(clamp(t / RISE));
}

/** A unit 3D direction from a flat random stream (a sphere of stars needs an elevation too). */
function dir3(r) {
  const z = r.range(-1, 1);
  const a = r.range(0, TAU);
  const s = Math.sqrt(Math.max(0, 1 - z * z));
  return { x: Math.cos(a) * s, y: Math.sin(a) * s, z, a, el: Math.asin(z) };
}

/**
 * A star's closed-form position: exponential drag on all three axes plus gravity on z.
 * `v0` is the launch velocity; the drag solution is `v/k * (1 - e^{-kt})`, and gravity adds `g/k` terminal drop.
 */
export function starPosOf(star, age, burst) {
  if (age <= 0) return { x: burst.x, y: burst.y, z: burst.z };
  const k = DRAG;
  const ek = Math.exp(-k * age);
  const h = (v) => (v / k) * (1 - ek);
  const zV = (((star.v0.z + GRAV / k) / k) * (1 - ek) - (GRAV / k) * age);
  // the drooping stars settle on the floor instead of sinking through it
  return { x: burst.x + h(star.v0.x), y: burst.y + h(star.v0.y), z: Math.max(0.5, burst.z + zV) };
}

/** A star's closed-form velocity at `age` (used for the glitter shed velocity). */
export function starVelOf(star, age) {
  const ek = Math.exp(-DRAG * age);
  return { x: star.v0.x * ek, y: star.v0.y * ek, z: (star.v0.z + GRAV / DRAG) * ek - GRAV / DRAG };
}

/** 92 stars thrown over a sphere: 66 in the body colour (gold first), 26 gold ones inside (upstream `shell`). */
export function starsOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  const push = (count, speed, ramp, life, first, salt) => {
    for (let i = 0; i < count; i += 1) {
      const r = makeR(S, list.length, salt);
      const dir = dir3(r);
      const v = speed * r.range(0.93, 1.05);
      list.push({
        i: list.length,
        born: RISE,
        v0: { x: dir.x * v, y: dir.y * v, z: dir.z * v },
        life: r.range(life[0], life[1]),
        ramp,
        first,
        big: r.next() < 0.2,
        seed: r.range(0, 100),
      });
    }
  };
  push(66, MAIN_SPEED, C, [1.35, 1.9], K, 500);
  push(26, GOLD_SPEED, K, [1.0, 1.4], K, 700);
  return list;
}

/** The glitter each star sheds along the way: specks that hang, twinkle and fall (upstream P.STAR). */
export function glitterOf(burst, stars, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (const star of stars) {
    const n = 3;
    for (let j = 0; j < n; j += 1) {
      const r = makeR(S, star.i * 5 + j, 900);
      const born = RISE + star.life * r.range(0.22, 0.82);
      const at = starPosOf(star, born - RISE, burst);
      const vel = starVelOf(star, born - RISE);
      list.push({
        born,
        life: r.range(0.5, 0.95),
        p0: { x: at.x + r.range(-1.5, 1.5), y: at.y + r.range(-1.5, 1.5), z: Math.max(1, at.z) },
        v0: { x: vel.x * 0.15 + r.range(-6, 6), y: vel.y * 0.15 + r.range(-6, 6), z: r.range(2, 12) },
        col: r.next() < 0.5 ? K[5] : WHITE,
        size: r.next() < 0.15 ? r.range(1, 1.6) : 0.5,
        g: r.range(26, 60),
      });
    }
  }
  return list;
}

/** The crackle: white pops where a star dies (upstream the `pops` table). */
export function popsOf(burst, stars, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (const star of stars) {
    const n = 2 + (star.big ? 1 : 0);
    for (let j = 0; j < n; j += 1) {
      const r = makeR(S, star.i * 7 + j, 1100);
      const at = starPosOf(star, star.life, burst);
      list.push({
        t0: RISE + star.life + r.range(0, 0.18),
        life: r.range(0.06, 0.12),
        p: { x: at.x + r.range(-3, 3), y: at.y + r.range(-3, 3), z: Math.max(1, at.z + r.range(-3, 3)) },
        c: r.next() < 0.6 ? WHITE : star.ramp[5],
      });
    }
  }
  return list;
}

/** Late falling embers / glitter that outlive the stars — this is the effect's "下坠余烬" tail. */
export function lingerOf(burst, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 46, 1300, (r, i) => {
    const dir = dir3(r);
    const d = r.range(0, 50);
    const born = r.range(1.2, 2.5);
    return {
      born,
      life: i % 4 === 0 ? DURATION - born : r.range(0.6, 1.2),
      p0: { x: burst.x + dir.x * d, y: burst.y + dir.y * d, z: Math.max(2, burst.z + dir.z * d * 0.6) },
      v0: { x: r.range(-4, 4), y: r.range(-4, 4), z: r.range(2, 9) },
      g: r.range(10, 22),
      col: [K[5], K[4], WHITE, C[5]][i % 4],
      size: r.range(0.6, 1.3),
    };
  });
}

/** Falling-glitter position (linear fall under a small constant gravity). */
function fallPos(ember, age) {
  return { x: ember.p0.x + ember.v0.x * age, y: ember.p0.y + ember.v0.y * age, z: Math.max(0.4, ember.p0.z + ember.v0.z * age - 0.5 * ember.g * age * age) };
}

/** The fizz the climbing shell sheds: gold sparks and a thread of vapour (upstream during `t < RISE`). */
export function fizzOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const sparks = tabulate(S, 30, 1500, (r) => ({
    born: r.range(0, RISE),
    life: r.range(0.15, 0.35),
    vx: r.range(-25, 25),
    vy: r.range(-25, 25),
    vz: r.range(8, 42),
  }));
  const puffs = tabulate(S, 9, 1600, (r) => ({
    born: r.range(0, RISE),
    life: r.range(0.5, 0.85),
    dx: r.range(-1.5, 1.5),
    dz: r.range(2, 8),
    size: r.range(1.5, 2.8),
  }));
  return { sparks, puffs };
}

// ---- drawing ----------------------------------------------------------------------------------------

/** The shell's climb: a hot dot with a short tail, fizzing gold sparks and a thread of vapour. */
function drawShell(ctx, project, t, site, seed) {
  if (t >= RISE) return;
  const u = t / RISE;
  const z = shellZ(t);
  const head = projectWorld(project, { x: site.x, y: site.y, z });
  const tail = projectWorld(project, { x: site.x, y: site.y, z: Math.max(0, z - 4 - 6 * (1 - u)) });
  linePx(ctx, head.x, head.y, tail.x, tail.y, u < 0.3 ? K[5] : K[3], 1);
  px(ctx, head.x, head.y, WHITE, 1);
  glowPx(ctx, head.x, head.y, 7, K[4], 0.5);
  const { sparks, puffs } = fizzOf(seed);
  for (const spark of sparks) {
    const age = t - spark.born;
    if (age < 0 || age > spark.life) continue;
    const k = 1 - age / spark.life;
    const origin = shellZ(spark.born);
    const wp = {
      x: site.x + spark.vx * age * 0.5,
      y: site.y + spark.vy * age * 0.5,
      z: Math.max(0.5, origin + spark.vz * age - 0.5 * 60 * age * age),
    };
    const p = projectWorld(project, wp);
    px(ctx, p.x, p.y, k > 0.5 ? K[5] : K[3], k);
  }
  for (const puff of puffs) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const k = 1 - age / puff.life;
    const wp = { x: site.x + puff.dx, y: site.y, z: Math.max(0.5, shellZ(puff.born) + puff.dz * age * 2) };
    const p = projectWorld(project, wp);
    const r = Math.round(puff.size * (0.6 + age * 2));
    if (r < 1) continue;
    style(ctx, "#4a4458", 0.3 * k);
    ctx.fillRect(Math.round(p.x) - r, Math.round(p.y), r * 2 + 1, 1);
    style(ctx, "#5c5666", 0.2 * k);
    ctx.fillRect(Math.round(p.x), Math.round(p.y) - 1, r + 1, 1);
  }
}

/** The burst: 8-ray flare with a white heart (screen-facing light at the projected burst point). */
function drawBurstFlash(ctx, project, t, burst) {
  const b = t - RISE;
  if (b < 0 || b >= 0.3) return;
  const u = b / 0.3;
  const L = 32 * Math.pow(1 - u, 1.3);
  const p = projectWorld(project, burst);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  if (L >= 1) {
    const ang = u * 0.6;
    for (let i = 0; i < 8; i += 1) {
      const diag = i % 2 === 1;
      const an = ang + (i * TAU) / 8;
      const len = diag ? L * 0.42 : L;
      const ca = Math.cos(an);
      const sa = Math.sin(an);
      for (let d = 0; d <= len; d += 0.5) {
        const v = len > 0 ? d / len : 0;
        px(ctx, X + ca * d, Y + sa * d, diag ? (v < 0.5 ? K[5] : K[4]) : v < 0.3 ? WHITE : v < 0.65 ? C[5] : C[4], v < 0.7 ? 1 : 1 - (v - 0.7) / 0.35);
      }
    }
    glowPx(ctx, X, Y, 4 + L * 1.2, C[4], 0.3);
    glowPx(ctx, X, Y, 2 + L * 0.3, WHITE, 0.25);
  }
  if (b < 0.07) disc(ctx, X, Y, Math.max(1, 2.6 - b * 20), WHITE);
}

/** The stars: hot heads, projected 3D trails (gold while they burn gold, then their own ramp), white pops. */
function drawStars(ctx, project, t, burst, seed) {
  const stars = starsOf(burst, seed);
  for (const star of stars) {
    const age = t - RISE;
    if (age < 0 || age > star.life) continue;
    const k = age / star.life;
    if (k > 0.72 && Math.sin(t * 60 + star.seed) < -0.2) continue;
    const ramp = age < TURN ? star.first : star.ramp;
    const flick = k > 0.72 ? Math.max(0.15, 0.55 + 0.45 * Math.sin(t * 60 + star.seed)) : 1;
    // the trail: a real projected world polyline (the star's own closed-form path)
    let prev = null;
    for (let j = 0; j <= TRAIL_STEPS; j += 1) {
      const a = age - (TRAIL * j) / TRAIL_STEPS;
      if (a <= 0) break;
      const wp = starPosOf(star, a, burst);
      const p = projectWorld(project, wp);
      if (prev) {
        const u = (TRAIL * (j - 1)) / TRAIL_STEPS / TRAIL;
        const col = u < 0.3 ? ramp[5] : u < 0.6 ? ramp[4] : ramp[3];
        style(ctx, col, Math.pow(1 - u, 0.8) * (1.3 - k * 0.6) * flick);
        linePx(ctx, prev.x, prev.y, p.x, p.y, col, Math.pow(1 - u, 0.8) * (1.3 - k * 0.6) * flick);
      }
      prev = p;
    }
    const head = projectWorld(project, starPosOf(star, age, burst));
    const col = age < 0.04 ? WHITE : k < 0.55 ? ramp[age < TURN ? 5 : 6] : ramp[5];
    px(ctx, head.x, head.y, col, flick);
    if (star.big && k < 0.6 && age > 0.06) {
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        px(ctx, head.x + dx, head.y + dy, ramp[5], 0.9 * flick);
      }
    }
    glowPx(ctx, head.x, head.y, star.big ? 7 : 5, ramp[4], (star.big ? 0.7 : 0.5) * (1 - k * 0.6) * Math.min(1, age / 0.2));
  }
  for (const pop of popsOf(burst, stars, seed)) {
    const u = (t - pop.t0) / pop.life;
    if (u < 0 || u > 1) continue;
    const p = projectWorld(project, pop.p);
    sparkle(ctx, p.x, p.y, 2.6 * Math.sin(Math.PI * u), pop.c, pop.c, 0.5);
  }
}

/** The glitter shed by the stars, and the late falling embers (real 3D specks). */
function drawGlitter(ctx, project, t, burst, seed) {
  const stars = starsOf(burst, seed);
  for (const speck of glitterOf(burst, stars, seed)) {
    const age = t - speck.born;
    if (age < 0 || age > speck.life) continue;
    const k = 1 - age / speck.life;
    const wp = fallPos(speck, age);
    const p = projectWorld(project, wp);
    const twinkle = 0.55 + 0.45 * Math.sin(t * 40 + speck.born * 90);
    px(ctx, p.x, p.y, speck.col, k * twinkle);
    if (speck.size > 1) {
      px(ctx, p.x - 1, p.y, speck.col, 0.6 * k);
      px(ctx, p.x + 1, p.y, speck.col, 0.6 * k);
    }
  }
  for (const ember of lingerOf(burst, seed)) {
    const age = t - ember.born;
    if (age < 0 || age > ember.life) continue;
    const k = 1 - age / ember.life;
    const wp = fallPos(ember, age);
    const p = projectWorld(project, wp);
    const twinkle = 0.5 + 0.5 * Math.sin(t * 33 + ember.life * 120);
    px(ctx, p.x, p.y, k > 0.45 ? ember.col : K[4], Math.min(1, (0.3 + k) * twinkle));
    if (k > 0.5) glowPx(ctx, p.x, p.y, 2, ember.col, 0.16 * k);
  }
}

// ---- sample contract --------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number;y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = siteOf(options);
  const burst = burstPointOf(options);
  const groundPoint = { x: site.x, y: site.y };
  const items = [];

  // the floor keeps only a small pool of light where the shell left
  items.push(
    groundItem("firework-ground-light", groundPoint, (ctx, project) => {
      const launch = 1 - smooth(0.1, 1.1, time);
      groundDisc(ctx, project, groundPoint, 16, {
        step: 3,
        alphaAt: (u) => 0.28 * launch * (1 - u) * (1 - u),
        colorAt: () => K[3],
      });
      // the burst's own faint light touches the floor late
      const lit = smooth(RISE, RISE + 0.2, time) * (1 - smooth(RISE + 0.4, RISE + 1.6, time));
      if (lit > 0.01) {
        groundDisc(ctx, project, groundPoint, 30, {
          step: 3,
          alphaAt: (u) => 0.1 * lit * (1 - u),
          colorAt: () => C[3],
        });
      }
    }),
  );

  if (time < RISE) items.push(worldItem("firework-shell", groundPoint, (ctx, project) => drawShell(ctx, project, time, site, seed)));
  if (time >= RISE && time < RISE + 0.3) {
    items.push(worldItem("firework-flash", { x: burst.x, y: burst.y }, (ctx, project) => drawBurstFlash(ctx, project, time, burst)));
  }
  if (time >= RISE) {
    items.push(worldItem("firework-stars", groundPoint, (ctx, project) => drawStars(ctx, project, time, burst, seed)));
  }
  if (time >= RISE) {
    items.push(worldItem("firework-glitter", groundPoint, (ctx, project) => drawGlitter(ctx, project, time, burst, seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx explosions/firework-burst, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "sky",
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    hitTime: HIT_T,
    rise: RISE,
    burstZ: BURST_Z,
    drag: DRAG,
    gravity: GRAV,
    trail: TRAIL,
    turn: TURN,
    mainSpeed: MAIN_SPEED,
    goldSpeed: GOLD_SPEED,
    duration: DURATION,
    trailSteps: TRAIL_STEPS,
  }),
  siteOf,
  burstPointOf,
  shellZ,
  starPosOf,
  starVelOf,
  starsOf,
  glitterOf,
  popsOf,
  lingerOf,
  fizzOf,
  palette: C,
  core: K,
});