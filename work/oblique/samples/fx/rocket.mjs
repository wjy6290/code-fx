// Sample — Pixelfx projectiles/rocket, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/projectiles/rocket.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx/, MIT — the spark and fire-ball recipes are adapted there from Sprite Fusion's explosion).
// Beats kept: a steel rocket roars along — a flickering jet out of a dark bell with a chain of shock diamonds and a
// white-hot nozzle, a thick billowing smoke trail lit by the flame, embers carried off in the smoke, tongues of
// flame torn off the jet's tip, and sparks shed behind. The original is a 1.2 s loop of a rocket crossing a 288 px
// side view with the air streaming back.
//
// Oblique rebuild (FE class: flying-projectile loop):
//   * N = 2 instances share one pair of fixed-time anchors: the caster's hand at LAUNCH_T = 0 s and the target's hit
//     point at HIT_T = duration. Instance k's local phase is `local = ((phase + k/N) % 1) * duration` computed in
//     integer milliseconds, so `frameAt(t)` === `frameAt(t + duration)` bit for bit and the two instances are
//     always exactly half a cycle apart (one is always in the air);
//   * the anchors are captured once at those fixed times, so jumping to any t rebuilds the identical trajectory and
//     a caster that walks later cannot bend a rocket already in the air; the eight ground facings rotate the whole
//     path (launch hand and hit point both come from the host resolver);
//   * the body is a camera-facing sprite rotated to the *projected* flight direction (so it visibly pitches up over
//     the arc and noses down at the end); the jet, shock diamonds and white-hot nozzle are drawn in the same rotated
//     local frame, with a deterministic 30 Hz flicker keyed on the instance's integer local time;
//   * smoke, embers, torn-off flame tongues and sparks are shed at FIXED path fractions behind the rocket and live
//     in world space: a fraction's exhaust is a function of the time since an instance last passed it, so the trail
//     hangs in the air instead of following the body. The launch ignition flash and the impact burst at the hit
//     anchor mask the instant where an instance wraps from the hit point back to the hand.

import { TAU, clamp, fitPalette, lerp, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, ellipseRing, glowPx, groundDisc, orientedSprite, projectWorld, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/projectiles/rocket.js";

export const id = "rocket";
export const name = "飞行火箭";
export const referenceEffectId = "pixelfx:projectiles/rocket";
export const duration = 1.2; // upstream meta.duration (1.2 s loop), unchanged
export const loop = true;
export const defaultSeed = 5; // upstream options.seed
export const description =
  "飞行火箭循环：喷焰 + 激波菱形 + 白热喷口 + 浓烟拖尾 + 后抛火星，两个错相实例填满 1.2s 周期" +
  "（本体按投影飞行方向旋转，拖尾固定在世界坐标），发射/消失用闪光掩盖接缝，毫秒量化逐位循环。";

export const keyframes = Object.freeze([
  { t: 0.0, label: "实例在手中点火（出生闪光）" },
  { t: 0.13, label: "喷焰 + 激波菱形" },
  { t: 0.36, label: "浓烟拖尾拉开" },
  { t: 0.6, label: "第二实例接替（错相 1/2 周期）" },
  { t: 0.9, label: "本体俯冲 / 接近受击点" },
  { t: 1.13, label: "命中爆点（固定捕获受击点）" },
]);

// ---- timeline / loop ----------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000); // 1200 whole ms
const INSTANCES = 2;
const INSTANCE_MS = DUR_MS / INSTANCES; // 600 whole ms -> exact half-cycle phase, exact seam
const LAUNCH_T = 0; // fixed capture times (never re-queried while flying)
const HIT_T = DUR;
const ARC = 16; // extra world-z of the flight arc over the straight launch -> hit chord
const JET_BASE = 15; // mean jet length in design pixels
const SMOKE_LIFE = 0.58; // < half a cycle: every path fraction has one live exhaust puff at all times
const FLAME_LIFE = 0.16;
const SPARK_LIFE = 0.4;
const EMBER_LIFE = 0.52;
const TRAIL_SLOTS = 26; // world-fixed exhaust fractions along the flown path
const SPAWN_FLASH = 0.1; // birth ignition window at the launch hand
const IMPACT_TAIL = 0.1; // arrival burst window at the hit point

const EAST = Object.freeze({ x: 1, y: 0 });
const WHITE = "#ffffff";
const INK = "#0b0a10";
const FX_SEED = 1; // fixed seed for the short flash bursts (the trail/body already carry the sample seed)

// ---- palettes (the upstream defaults, resampled) -------------------------------------------------
const REF_FIRE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const REF_METAL = Array.isArray(original.meta.options?.metal)
  ? original.meta.options.metal
  : ["#0f0d16", "#25243a", "#3e4058", "#61667f", "#8e97b0", "#c4cce0", "#f2f6ff"];
const REF_PAINT = Array.isArray(original.meta.options?.paint) ? original.meta.options.paint : ["#3a0d14", "#7c1a22", "#bd2f2c", "#ec5a45", "#ff9b7e"];
const REF_SMOKE = Array.isArray(original.meta.options?.smoke)
  ? original.meta.options.smoke
  : ["#26222e", "#3d3846", "#5a5463", "#7e7887", "#a7a1ad", "#d0cad2", "#f1ecee"];
const RAMP = fitPalette(REF_FIRE, 9);
const METAL = fitPalette(REF_METAL, 7);
const PAINT = fitPalette(REF_PAINT, 5);
const SMOKE = fitPalette(REF_SMOKE, 7);

const rightOf = (facing) => ({ x: -facing.y, y: facing.x });
const mod = (v, m) => ((v % m) + m) % m;

/** Loop-safe effect time: whole milliseconds + modulo, so frameAt(t) === frameAt(t + k*duration) bit for bit. */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = mod(ms, DUR_MS);
  return { ms: q, time: q / 1000, phase: q / DUR_MS };
}

/** Public loop-phase accessor (acceptance suite: phase is identical one full period later). */
export function phaseAt(t) {
  return loopTime(t);
}

/** Integer local time of instance k in whole ms: `local = ((phase + k / N) % 1) * duration`, exactly. */
export function instanceLocalMs(t, k) {
  const { ms } = loopTime(t);
  const slot = ((k % INSTANCES) + INSTANCES) % INSTANCES;
  return (ms + slot * INSTANCE_MS) % DUR_MS;
}

/** Instance local seconds (in [0, duration)). */
export function instanceLocal(t, k) {
  return instanceLocalMs(t, k) / 1000;
}

// ---- fixed-time capture -------------------------------------------------------------------------

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 16 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 13 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });

/** Capture the flight path once: launch = caster hand at LAUNCH_T, hit = target chest at HIT_T. */
export function captureAnchors(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing);
  return Object.freeze({
    launch: Object.freeze(anchorOf(resolveAnchor, "caster", "hand", LAUNCH_T, fallbackHand(f))),
    hit: Object.freeze(anchorOf(resolveAnchor, "target", "hit", HIT_T, fallbackHit(f))),
    hitFeet: Object.freeze(anchorOf(resolveAnchor, "target", "feet", HIT_T, fallbackFeet(f))),
  });
}

/** World point at normalised flight progress p in [0,1]: launch -> hit lerp + its own world-z arc. */
export function pathAt(anchors, p) {
  const u = clamp(p, 0, 1);
  return {
    x: lerp(anchors.launch.x, anchors.hit.x, u),
    y: lerp(anchors.launch.y, anchors.hit.y, u),
    z: lerp(anchors.launch.z, anchors.hit.z, u) + ARC * Math.sin(Math.PI * u),
  };
}

/** Screen-space heading of the flight at progress p (the projected direction the body sprite faces). */
export function headingAt(project, anchors, p) {
  const u = clamp(p, 0, 1);
  const p0 = Math.max(0, u - 0.012);
  const p1 = Math.min(1, u + 0.012);
  const a = projectWorld(project, pathAt(anchors, p0));
  const b = projectWorld(project, pathAt(anchors, p1));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) < 1e-6) return 0;
  return Math.atan2(dy, dx);
}

/** Every instance at loop time t: local phase, world point, ground point and (with project) screen heading. */
export function instancesAt(t, options = {}) {
  const facing = normalizeFacing(options.facing ?? EAST);
  const anchors = options.anchors ?? captureAnchors(options.resolveAnchor, facing);
  const { ms, time, phase } = loopTime(t);
  const out = [];
  for (let k = 0; k < INSTANCES; k += 1) {
    const localMs = (ms + k * INSTANCE_MS) % DUR_MS;
    const local = localMs / 1000;
    const p = clamp(local / DUR, 0, 1);
    const world = pathAt(anchors, p);
    const entry = {
      k,
      localMs,
      local,
      progress: p,
      world,
      ground: { x: world.x, y: world.y },
      spawnAge: local < SPAWN_FLASH ? local : null,
      impactAge: local > DUR - IMPACT_TAIL ? local - (DUR - IMPACT_TAIL) : null,
      jet: jetAt(local, options.seed),
    };
    if (typeof options.project === "function") entry.heading = headingAt(options.project, anchors, p);
    out.push(entry);
  }
  return out;
}

/** Instances with an active launch ignition / impact burst (used by the draw code and the suite). */
export function spawnInstanceOf(instances) {
  return instances.find((instance) => instance.spawnAge !== null) ?? null;
}
export function impactInstanceOf(instances) {
  return instances.find((instance) => instance.impactAge !== null) ?? null;
}

// ---- the rocket sprite: steel body + painted ogive, local +x = the heading -----------------------

/** The upstream SHIP adapted to a compact 320x180 stage: steel body, painted nose/band, swept fins, dark bell. */
const ROCKET_PIXELS = (() => {
  const list = [];
  const push = (x, y, color, alpha = 1) => list.push([x, y, color, alpha]);
  for (let x = -8; x <= 4; x += 1) {
    for (let y = -2; y <= 2; y += 1) {
      const c = y === -2 ? METAL[4] : y === 2 ? METAL[1] : y < 0 ? METAL[3] : METAL[2];
      push(x, y, c);
    }
    if (x % 4 === 0) push(x, -2, METAL[5]);
    if (x === -3 || x === 0) {
      for (let y = -2; y <= 2; y += 1) push(x, y, PAINT[2]);
    }
  }
  // painted ogive nose
  const nose = [
    [5, 2],
    [6, 2],
    [7, 1],
    [8, 1],
    [9, 0],
  ];
  for (const [x, h] of nose) {
    for (let y = -h; y <= h; y += 1) push(x, y, y < 0 ? PAINT[3] : y > 0 ? PAINT[1] : PAINT[2]);
  }
  push(7, -1, PAINT[4]);
  push(8, -1, PAINT[4]);
  // swept fins, top lit / bottom in shadow
  for (let x = -8; x <= -5; x += 1) {
    push(x, -3, x >= -6 ? METAL[4] : METAL[3]);
    push(x, 3, x >= -6 ? METAL[1] : METAL[0]);
  }
  push(-8, -4, METAL[3]);
  push(-8, 4, METAL[0]);
  // the bell with the glowing lip
  for (let y = -2; y <= 2; y += 1) push(-9, y, y < 0 ? METAL[2] : METAL[1]);
  push(-10, -2, METAL[1]);
  push(-10, 2, METAL[0]);
  push(-11, -2, RAMP[4]);
  push(-11, 2, RAMP[4]);
  return list;
})();

const NOZZLE_X = -10; // local x of the bell exit: the jet starts here

// ---- the jet: flame cone + shock diamonds + white-hot nozzle (local frame, rotated with the body) --

/**
 * The upstream jet, rebuilt as a rotated pixel list in the body's local frame: clean flame bands (red rim, orange,
 * gold core), a chain of shock diamonds down the middle and a white-hot nozzle. `fr` is the 30 Hz flicker frame from
 * the instance's integer local ms, so it is deterministic and periodic. Also returns the pure geometry the
 * acceptance suite asserts (jet length, diamond chain, nozzle point).
 */
export function jetAt(local, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fr = Math.floor(mod(local, DUR) * 30 + 1e-6);
  const flick = 0.84 + 0.32 * rand(fr, S, 1);
  const length = JET_BASE * flick;
  const wob = 0.92 + 0.16 * rand(fr, S, 2);
  const diamonds = [];
  for (let i = 0; i < 4; i += 1) {
    const d = (3.6 + i * 4.3) * 0.72; // upstream spacing, scaled with the jet
    if (d > length * 0.72) break;
    diamonds.push({ i, d, size: 1.5 - i * 0.22 });
  }
  const pixels = [];
  const J = length;
  const ext = Math.ceil(J + 4);
  for (let u = 0; u <= ext; u += 1) {
    const behind = -u; // local x (negative = behind the bell)
    const q = u / J;
    if (q > 1.06) break;
    const qq = Math.min(q, 1);
    const w = (2 + 1.9 * Math.pow(qq, 0.7)) * (1 - qq * qq) * wob;
    for (let dy = -4; dy <= 4; dy += 1) {
      const ady = Math.abs(dy);
      // ragged flickering rim
      const jitter = (rand(Math.round(u) * 7 + dy * 131 + fr, S) - 0.5) * 0.9 * Math.min(1, 0.25 + q * 2);
      const m = w - ady + jitter;
      if (m < -0.5) continue;
      let color;
      if (m < 0.5) {
        color = RAMP[q < 0.45 ? 3 : 2];
      } else {
        let diamond = null;
        for (const d of diamonds) {
          const dd = Math.abs(u - d.d) / d.size + ady / (d.size * 1.15);
          if (dd < 1) {
            diamond = dd < 0.55 ? WHITE : RAMP[8];
            break;
          }
        }
        if (diamond) color = diamond;
        else if (u < 1.6 && ady < 1.6) color = WHITE;
        else {
          const lvl = (1 - ady / Math.max(0.6, w)) * (1 - Math.pow(qq, 1.5));
          color = lvl > 0.62 ? (u < 3 ? RAMP[8] : RAMP[6]) : lvl > 0.38 ? RAMP[6] : lvl > 0.16 ? RAMP[5] : RAMP[4];
        }
      }
      pixels.push([behind, dy, color, 1]);
    }
  }
  // white-hot nozzle: a couple of pure white pixels right at the bell exit
  pixels.push([NOZZLE_X, 0, WHITE, 1]);
  pixels.push([NOZZLE_X - 1, 0, WHITE, 1]);
  pixels.push([NOZZLE_X, -1, RAMP[8], 1]);
  pixels.push([NOZZLE_X, 1, RAMP[7], 1]);
  return { local, frame: fr, flick, length, wobble: wob, diamonds, nozzle: { x: NOZZLE_X, white: true }, pixels };
}

// ---- world-fixed exhaust: smoke / flame tongues / sparks / embers ---------------------------------

/**
 * Seconds since any instance last passed path fraction q (the exhaust at q is a function of this age only). With N=2
 * instances the ages are half a cycle apart, so the minimum is always < duration/2: every fraction keeps a live puff.
 */
export function shedAgeAt(t, q) {
  const { ms } = loopTime(t);
  let age = DUR_MS;
  for (let k = 0; k < INSTANCES; k += 1) {
    const localMs = (ms + k * INSTANCE_MS) % DUR_MS;
    const a = mod(localMs - q * DUR_MS, DUR_MS);
    if (a < age) age = a;
  }
  return age / 1000;
}

/**
 * The exhaust hanging in world space at loop time t: one entry per path fraction with its age and the (fixed) world
 * anchor it was shed at. A later frame only advances the ages — the anchors never move.
 */
export function trailAt(anchors, t, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const dir = { x: anchors.hit.x - anchors.launch.x, y: anchors.hit.y - anchors.launch.y };
  const len = Math.hypot(dir.x, dir.y) || 1;
  const d = { x: dir.x / len, y: dir.y / len };
  const right = { x: -d.y, y: d.x };
  const out = [];
  for (let j = 0; j < TRAIL_SLOTS; j += 1) {
    const q = (j + 0.5) / TRAIL_SLOTS;
    const age = shedAgeAt(t, q);
    const anchor = pathAt(anchors, q);
    const entry = { j, q, age, anchor, dir: d, right, smoke: false, flame: false, spark: false, ember: false };
    if (age < SMOKE_LIFE) {
      const k = age / SMOKE_LIFE;
      const back = age * 15;
      const rise = 0.5 * randRange(S, j, 201, 7, 15) * age * age;
      const sway = Math.sin(age * 2.3 + rand(S, j, 202) * TAU) * age * 2;
      const rad = randRange(S, j, 203, 2.2, 3) + (rand(S, j, 204) > 0.75 ? randRange(S, j, 205, 10, 13) : randRange(S, j, 205, 6, 10)) * (1 - Math.exp(-2.2 * age));
      entry.smoke = true;
      entry.smokeWorld = {
        x: anchor.x - d.x * back + right.x * (sway + randRange(S, j, 206, -1.6, 1.6)),
        y: anchor.y - d.y * back + right.y * (sway + randRange(S, j, 206, -1.6, 1.6)),
        z: Math.max(1, anchor.z - 2.5 + rise + Math.sin(age * 1.7 + j) * 1.2),
      };
      entry.smokeR = rad;
      entry.smokeU = k;
      entry.smokeLit = Math.exp(-age * 4.6);
    }
    if (age < FLAME_LIFE) {
      const k = age / FLAME_LIFE;
      entry.flame = true;
      entry.flameWorld = {
        x: anchor.x - d.x * (2 + age * 27) + right.x * randRange(S, j, 211, -1.2, 1.2),
        y: anchor.y - d.y * (2 + age * 27) + right.y * randRange(S, j, 211, -1.2, 1.2),
        z: Math.max(1.2, anchor.z - 1 + randRange(S, j, 212, -1.5, 1.5) - age * 10),
      };
      entry.flameR = randRange(S, j, 213, 1.2, 2.1) * (1 - k * 0.6);
      entry.flameU = k;
    }
    if (age < SPARK_LIFE && rand(S, j, 221) < 0.6) {
      entry.spark = true;
      entry.sparkWorld = {
        x: anchor.x - d.x * (age * randRange(S, j, 222, 30, 120)) + right.x * randRange(S, j, 223, -8, 8) * age * 3,
        y: anchor.y - d.y * (age * randRange(S, j, 222, 30, 120)) + right.y * randRange(S, j, 223, -8, 8) * age * 3,
        z: Math.max(0.8, anchor.z - 1 + randRange(S, j, 224, -20, 20) * age - 60 * age * age),
      };
      entry.sparkU = age / SPARK_LIFE;
    }
    if (age < EMBER_LIFE && rand(S, j, 231) < 0.45) {
      const k = age / EMBER_LIFE;
      entry.ember = true;
      entry.emberWorld = {
        x: anchor.x - d.x * (4 + age * 24) + right.x * randRange(S, j, 232, -3, 3) * age * 4,
        y: anchor.y - d.y * (4 + age * 24) + right.y * randRange(S, j, 232, -3, 3) * age * 4,
        z: Math.max(1, anchor.z + 1 + randRange(S, j, 233, 6, 18) * age),
      };
      entry.emberU = k;
    }
    out.push(entry);
  }
  return out;
}

// ---- drawing ------------------------------------------------------------------------------------

function drawSmokeTrail(ctx, project, trail, time) {
  for (const part of trail) {
    if (!part.smoke) continue;
    const p = projectWorld(project, part.smokeWorld);
    const r = part.smokeR;
    if (r < 0.8) continue;
    const u = part.smokeU;
    const lit = part.smokeLit;
    const a = Math.min(1, part.age * 18) * Math.pow(1 - u, 1.25) * 0.6;
    if (a <= 0.015) continue;
    disc(ctx, p.x, p.y, r, SMOKE[2], a * 0.6);
    disc(ctx, p.x - r * 0.18, p.y - r * 0.22, r * 0.72, lit > 0.3 ? mixHex(SMOKE[3], RAMP[3], Math.min(0.5, lit * 0.5)) : SMOKE[3], a * 0.8);
    if (r > 2.2) disc(ctx, p.x - r * 0.3, p.y - r * 0.34, r * 0.46, lit > 0.4 ? mixHex(SMOKE[4], RAMP[4], Math.min(0.55, lit * 0.55)) : SMOKE[4], a * 0.65);
  }
}

function drawFlames(ctx, project, trail) {
  for (const part of trail) {
    if (!part.flame) continue;
    const p = projectWorld(project, part.flameWorld);
    const u = part.flameU;
    disc(ctx, p.x, p.y, part.flameR + 1, RAMP[4], 0.55 * (1 - u));
    disc(ctx, p.x, p.y, part.flameR, u < 0.4 ? RAMP[8] : RAMP[6], 0.85 * (1 - u));
    if (u < 0.4) glowPx(ctx, p.x, p.y, part.flameR * 2.4 + 2, RAMP[6], 0.18 * (1 - u));
  }
}

function drawSparks(ctx, project, trail) {
  for (const part of trail) {
    if (part.spark) {
      const p = projectWorld(project, part.sparkWorld);
      const u = part.sparkU;
      px(ctx, p.x, p.y, u < 0.4 ? WHITE : u < 0.7 ? RAMP[7] : RAMP[5], 1 - u * 0.9);
      if (u < 0.3) glowPx(ctx, p.x, p.y, 3, RAMP[5], 0.16 * (1 - u));
    }
    if (part.ember) {
      const p = projectWorld(project, part.emberWorld);
      const u = part.emberU;
      const k = 1 - u;
      px(ctx, p.x, p.y, k > 0.6 ? RAMP[7] : k > 0.3 ? RAMP[5] : RAMP[3], 0.55 + 0.45 * k);
      if (k > 0.35) glowPx(ctx, p.x, p.y, 3, RAMP[4], 0.22 * k);
    }
  }
}

function drawIgnition(ctx, project, launch, age) {
  if (age < 0 || age > SPAWN_FLASH) return;
  const k = 1 - age / SPAWN_FLASH;
  const p = projectWorld(project, launch);
  disc(ctx, p.x, p.y, 2 + 8 * k, RAMP[7], 0.7 * k);
  disc(ctx, p.x, p.y, 1.2 + 4 * k, WHITE, 0.95 * k);
  glowPx(ctx, p.x, p.y, 14 + 16 * k, RAMP[6], 0.45 * k);
  glowPx(ctx, p.x, p.y, 30, RAMP[4], 0.2 * k);
  // flame blown back out of the tube and a burst of sparks
  for (let i = 0; i < 7; i += 1) {
    const a = rand(FX_SEED, i, 301) * TAU;
    const sp = randRange(FX_SEED, i, 302, 14, 42) * age;
    px(ctx, p.x + Math.cos(a) * sp, p.y + Math.sin(a) * sp * 0.7 + 10 * age, k > 0.5 ? RAMP[7] : RAMP[5], k);
  }
}

function drawImpact(ctx, project, hit, age) {
  if (age < 0 || age > IMPACT_TAIL) return;
  const k = 1 - age / IMPACT_TAIL;
  const p = projectWorld(project, hit);
  const punch = 1 - smooth(0, 0.05, age);
  disc(ctx, p.x, p.y, 2 + 10 * punch, RAMP[8], 0.7 * punch);
  disc(ctx, p.x, p.y, 1.4 + 6.5 * punch, WHITE, 0.95 * punch);
  glowPx(ctx, p.x, p.y, 16 + 14 * k, RAMP[5], 0.45 * k);
  const rq = clamp(age / 0.1);
  if (rq < 1) {
    ellipseRing(ctx, p.x, p.y, 5 + 20 * rq, (5 + 20 * rq) * 0.7, rq < 0.3 ? WHITE : RAMP[6], 1 - rq);
    ellipseRing(ctx, p.x, p.y, (5 + 20 * rq) * 0.74, (5 + 20 * rq) * 0.52, RAMP[4], (1 - rq) * 0.7);
  }
  for (let i = 0; i < 8; i += 1) {
    const a = rand(FX_SEED, i, 401) * TAU;
    const sp = randRange(FX_SEED, i, 402, 26, 100) * age;
    px(ctx, p.x + Math.cos(a) * sp, p.y + Math.sin(a) * sp * 0.7 + 120 * age * age, age < 0.05 ? WHITE : RAMP[5], k);
  }
}

function drawBody(ctx, project, anchors, instance, seed) {
  const p = projectWorld(project, instance.world);
  const angle = headingAt(project, anchors, instance.progress);
  // the flame lights the air around the tail, the body sits on top
  glowPx(ctx, p.x, p.y, 16, RAMP[4], 0.24);
  glowPx(ctx, p.x, p.y, 7, RAMP[6], 0.4);
  orientedSprite(ctx, p.x, p.y, angle, ROCKET_PIXELS, 1);
  // rotate the jet with the body: orientedSprite draws local +x = the projected heading
  orientedSprite(ctx, p.x, p.y, angle, instance.jet.pixels, 1);
  const nozzle = { x: p.x + Math.cos(angle) * NOZZLE_X, y: p.y + Math.sin(angle) * NOZZLE_X };
  glowPx(ctx, nozzle.x, nozzle.y, 9, WHITE, 0.45);
  sparkle(ctx, p.x, p.y, 2, WHITE, RAMP[7], 0.8);
  // soot specks shed off the bell now and then (camera-facing flicker)
  const fr = Math.floor(instance.local * 30 + 1e-6);
  if (rand(fr, sanitizeSeed(seed, defaultSeed), 411) > 0.6) {
    px(ctx, p.x + Math.cos(angle + Math.PI) * 13, p.y + Math.sin(angle + Math.PI) * 13, INK, 0.5);
  }
}

function drawGroundFx(ctx, project, anchors, instances, time) {
  // shadows + warm floor bounce light under each rocket
  for (const instance of instances) {
    const p = projectWorld(project, { x: instance.ground.x, y: instance.ground.y, z: 0 });
    const z = instance.world.z;
    const shrink = clamp(1 - z / 120, 0.4, 1);
    groundDisc(ctx, project, instance.ground, 2.4 + 3.4 * shrink, {
      step: 1,
      alphaAt: (u) => 0.3 * shrink * (1 - u * 0.6),
      colorAt: () => INK,
    });
    groundDisc(ctx, project, instance.ground, 5 + 5 * shrink, {
      step: 2,
      alphaAt: (u) => 0.1 * shrink * (1 - u),
      colorAt: () => RAMP[2],
    });
    glowPx(ctx, p.x, p.y, 6, RAMP[3], 0.12);
  }
  // the launch and impact flashes light the floor too
  for (const instance of instances) {
    if (instance.spawnAge !== null) {
      const k = 1 - instance.spawnAge / SPAWN_FLASH;
      const q = projectWorld(project, anchors.launch);
      glowPx(ctx, q.x, q.y, 12 + 10 * k, RAMP[3], 0.18 * k);
    }
    if (instance.impactAge !== null) {
      const q = projectWorld(project, anchors.hitFeet);
      const k = 1 - instance.impactAge / IMPACT_TAIL;
      groundDisc(ctx, project, anchors.hitFeet, 4 + 9 * (1 - k), {
        step: 2,
        alphaAt: (u) => 0.22 * k * (1 - u),
        colorAt: () => RAMP[2],
      });
      glowPx(ctx, q.x, q.y, 14, RAMP[4], 0.2 * k);
    }
  }
  void time;
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const anchors = captureAnchors(resolveAnchor, facing);
  const instances = instancesAt(t, { anchors, facing, seed });
  const trail = trailAt(anchors, t, seed);
  const spawn = spawnInstanceOf(instances);
  const impact = impactInstanceOf(instances);
  const items = [];

  // ---- ground layer: shadows / warm floor light / flash pools ----------------------------------
  items.push({
    id: "rocket-ground",
    layer: "ground",
    groundPoint: { x: anchors.hit.x, y: anchors.hit.y },
    draw(ctx, project) {
      drawGroundFx(ctx, project, anchors, instances, loopTime(t).time);
    },
  });

  // ---- world layer: the world-fixed exhaust (smoke, torn-off flame, sparks, embers) -------------
  items.push({
    id: "rocket-trail",
    layer: "world",
    groundPoint: { x: (anchors.launch.x + anchors.hit.x) / 2, y: (anchors.launch.y + anchors.hit.y) / 2 },
    draw(ctx, project) {
      drawSmokeTrail(ctx, project, trail, loopTime(t).time);
      drawFlames(ctx, project, trail);
      drawSparks(ctx, project, trail);
    },
  });

  // ---- world layer: the rocket bodies (rotated to the projected flight direction) ---------------
  for (const instance of instances) {
    items.push({
      id: `rocket-body-${instance.k}`,
      layer: "world",
      groundPoint: instance.ground,
      modelWorld: instance.world,
      heading: headingAt(projectSafe(), anchors, instance.progress),
      local: instance.local,
      progress: instance.progress,
      draw(ctx, project) {
        drawBody(ctx, project, anchors, instance, seed);
      },
    });
  }

  // ---- world layer: the birth ignition and the arrival burst mask the wrap ----------------------
  if (spawn) {
    items.push({
      id: "rocket-launch-flash",
      layer: "world",
      groundPoint: { x: anchors.launch.x, y: anchors.launch.y },
      actor: "caster",
      relativeOrder: 1,
      flashAge: spawn.spawnAge,
      draw(ctx, project) {
        drawIgnition(ctx, project, anchors.launch, spawn.spawnAge);
      },
    });
  }
  if (impact) {
    items.push({
      id: "rocket-impact-flash",
      layer: "world",
      groundPoint: { x: anchors.hitFeet.x, y: anchors.hitFeet.y },
      actor: "target",
      relativeOrder: 1,
      flashAge: impact.impactAge,
      hitWorld: { ...anchors.hit },
      draw(ctx, project) {
        drawImpact(ctx, project, anchors.hit, impact.impactAge);
      },
    });
  }
  return items;
}

/** The host projection is only available inside `draw`; item-level headings use the reference projection. */
function projectSafe() {
  return (point) => ({ x: 160 + point.x, y: 112 + point.y * 0.55 - (point.z ?? 0) * 0.85 });
}

/** Side-view original player (vendored pixelfx projectiles/rocket, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "sky",
  });
}

// ---- telemetry -----------------------------------------------------------------------------------

/** Pure state at loop time t (acceptance suite: instances / heading / jet / exhaust / flashes). */
export function stateAt({ resolveAnchor, t, facing = EAST, seed = defaultSeed, project = null } = {}) {
  const { time, ms, phase } = loopTime(t);
  const f = normalizeFacing(facing);
  const anchors = captureAnchors(resolveAnchor, f);
  const instances = instancesAt(t, { anchors, facing: f, seed, project });
  return {
    t: time,
    ms,
    phase,
    anchors,
    instances,
    spawn: spawnInstanceOf(instances),
    impact: impactInstanceOf(instances),
    trail: trailAt(anchors, t, seed),
  };
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    instances: INSTANCES,
    instanceMs: INSTANCE_MS,
    phaseStep: 1 / INSTANCES,
    launchT: LAUNCH_T,
    hitT: HIT_T,
    arc: ARC,
    jetBase: JET_BASE,
    smokeLife: SMOKE_LIFE,
    flameLife: FLAME_LIFE,
    sparkLife: SPARK_LIFE,
    emberLife: EMBER_LIFE,
    trailSlots: TRAIL_SLOTS,
    spawnFlash: SPAWN_FLASH,
    impactTail: IMPACT_TAIL,
  }),
  loopTime,
  phaseAt,
  instanceLocalMs,
  instanceLocal,
  captureAnchors,
  pathAt,
  headingAt,
  instancesAt,
  spawnInstanceOf,
  impactInstanceOf,
  jetAt,
  shedAgeAt,
  trailAt,
  stateAt,
  rocketPixels: ROCKET_PIXELS,
  nozzleX: NOZZLE_X,
  palettes: Object.freeze({ fire: RAMP, metal: METAL, paint: PAINT, smoke: SMOKE }),
});