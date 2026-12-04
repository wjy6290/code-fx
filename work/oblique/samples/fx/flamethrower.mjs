// Sample — Pixelfx fire/flamethrower, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/fire/flamethrower.js` at 5294518c (vendored copy under ../vendor/pixelfx/;
// MIT, upstream adapts Sprite Fusion's open-source fire). Beats kept: a pressurised jet shooting forward — a blue
// pilot flame at the nozzle, a tight stream with a white core cooling through yellow and orange to a ragged red
// skin, surges racing down the stream, flames licking up off the burning fuel, a sputter (the jet coughs once a
// cycle then surges back), burning drops shaken off that fall and burn out on the floor, and a tip where the
// stream runs out of push and curls up into smoke; duration stays the upstream 1.6 s cycle.
//
// Oblique rebuild:
//   * the nozzle is the *live* hand anchor (`resolveAnchor("caster", "hand", time)`) pushed a little forward, so
//     the jet turns with the selected ground facing; the stream is authored in world space (distance along the
//     facing + lateral wobble + its own world z sag) and every pixel goes through the host projection. The ground
//     layer only carries the warm light the jet throws on the floor;
//   * the 1.6 s loop is exact: effect time is quantised to whole milliseconds and reduced modulo the cycle, the
//     cough envelope and the surge waves are functions of that phase (integer wave counts per loop), and the
//     transient curl puffs / burning drops are born at fixed loop phases with lives shorter than the cycle, so
//     `frameAt(t)` === `frameAt(t + duration)` bit for bit with no cross-frame state.

import { TAU, clamp, fitPalette, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, glowPx, groundDisc, groundRing, px, rect } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/fire/flamethrower.js";

export const id = "flamethrower";
export const name = "喷火器";
export const referenceEffectId = "pixelfx:fire/flamethrower";
export const duration = 1.6;
export const loop = true;
export const defaultSeed = 3;
export const description =
  "喷嘴持续喷射：蓝色引燃点 + 白芯紧流（黄→橙→红冷却）+ 沿长度传播的涌动 + 末端上卷成烟 + 燃滴下坠；喷嘴跟随当前手部挂点，1.6s 精确循环（含一次喷射呛咳）。";

export const keyframes = Object.freeze([
  { t: 0.16, label: "蓝色引燃点 / 主流喷出" },
  { t: 0.4, label: "涌动沿流而下" },
  { t: 0.55, label: "呛咳：流量骤降" },
  { t: 0.78, label: "反冲回涌" },
  { t: 1.06, label: "末端上卷成烟 / 燃滴下坠" },
  { t: 1.42, label: "接缝前的稳定喷射" },
]);

// ---- timeline / loop ----------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);
const REACH = 112; // world units of the jet from the nozzle (upstream `reach`)
const SPEED = 280; // world units / s the fuel travels (upstream `speed`; transit = 0.4 s)
const COUGH = 0.55; // effect-local second of the once-per-loop sputter
const NOZZLE_FWD = 3.2;
const NOZZLE_RISE = 0.8;
const GROUND_FORWARD = 30; // the floor light pool is anchored this far ahead of the nozzle along the facing
const SURGE_CYCLES = 3; // integer surges per loop -> travelling wave is loop-periodic

/** Loop-safe effect time: whole-millisecond quantisation + modulo, so frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { ms: q, time: q / 1000, phase: q / DUR_MS };
}

const mod = (v, m) => ((v % m) + m) % m;

/**
 * The upstream jet-flow envelope: a steady jet, a dip where it coughs at COUGH, then a partial surge as it
 * recovers, plus a small nozzle puff of smoke. Periodic in the effect-local phase.
 */
export function flowAt(t) {
  const u = mod(Number.isFinite(t) ? t : 0, DUR);
  const dip = smooth(COUGH, COUGH + 0.04, u) * (1 - smooth(COUGH + 0.1, COUGH + 0.16, u));
  const surge = 0.25 * Math.exp(-(((u - COUGH - 0.2) / 0.05) ** 2));
  return 1 - dip + surge;
}

// ---- palette (upstream defaults) ---------------------------------------------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#4a1712", "#8a1f17", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
const REF_PILOT = Array.isArray(original.meta.options?.pilot) ? original.meta.options.pilot : ["#1b2a8a", "#3a62e0", "#a8d4ff"];
const RAMP = fitPalette(REF_PALETTE, 9);
const H = [...RAMP].reverse(); // hot-first: H[0] white .. H[8] dark ember
const PILOT = fitPalette(REF_PILOT, 3);
const SOOT = "#2a2430";
const SMOKE = mixHex(SOOT, H[7], 0.3);
const SMOKE_DARK = mixHex("#191720", SMOKE, 0.4);
const GLOW = mixHex(mixHex(H[3], H[4], 0.5), "#ffffff", 0.25);
const STREAM = [H[0], H[2], H[4], H[6], H[7]]; // upstream stream levels white -> yellow -> orange -> red -> skin

export const LAYER_COLORS = Object.freeze({
  pilotDeep: PILOT[0],
  pilotMid: PILOT[1],
  pilotLight: PILOT[2],
  core: H[0],
  yellow: H[2],
  orange: H[4],
  red: H[6],
  skin: H[7],
  smoke: SMOKE,
  glow: GLOW,
});

// ---- geometry: nozzle + stream centre line -----------------------------------------------------

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 16 });

/** The live nozzle point: the current caster hand anchor pushed a little forward/up along the facing. */
export function nozzleAt(resolveAnchor, t, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  const { time } = loopTime(t);
  const hand = anchorOf(resolveAnchor, "caster", "hand", time, fallbackHand(f));
  return { x: hand.x + f.x * NOZZLE_FWD, y: hand.y + f.y * NOZZLE_FWD, z: hand.z + NOZZLE_RISE };
}

/** Flow-free geometry of the jet: it widens and sags/rises as it runs out. World-space centre line + width. */
export function profileAt(nozzle, facing, right, d, phase) {
  const u = clamp(d / REACH);
  const wave = Math.sin(TAU * (2 * phase + u * 1.4));
  const sag = 0.9 * u * u * 5; // the fuel loses pressure: the centre line drops a little, then the curl lifts it
  const lateral = (0.5 + 3.4 * Math.pow(u, 1.5)) * 1.1 * Math.sin(TAU * (u * 1.5 - phase * 2)) + wave * 0.4 * u;
  return {
    u,
    world: {
      x: nozzle.x + facing.x * d + right.x * lateral,
      y: nozzle.y + facing.y * d + right.y * lateral,
      z: nozzle.z + 1.2 + 2.4 * u * u - sag * 0.35,
    },
    lateral,
  };
}

/** Half-width of the jet at normalised distance u (flow-free; the cough envelope multiplies this). */
export function profileWidthAt(u) {
  return 1.5 + 4.7 * Math.pow(clamp(u), 0.7);
}

/** Full half-width at world distance d at effect-local time t (includes the cough envelope at emission time). */
export function widthAt(t, d) {
  const { time } = loopTime(t);
  const u = clamp(d / REACH);
  const emitted = time - d / SPEED;
  return profileWidthAt(u) * flowAt(emitted);
}

/** Travelling surge brightness in [0, 1]: integer wave count per loop, racing downstream with time. */
export function surgeAt(t, d) {
  const { phase } = loopTime(t);
  return 0.5 + 0.5 * Math.sin(TAU * (SURGE_CYCLES * phase - clamp(d / REACH)));
}

/** Distance of the current surge crest inside [0, REACH) — it must advance downstream as t grows. */
export function crestAt(t) {
  const { phase } = loopTime(t);
  const raw = SURGE_CYCLES * phase - 0.25;
  return REACH * (raw - Math.floor(raw));
}

// ---- particles: tip curl (fire -> smoke) and cough smoke ---------------------------------------

const CURL_FIRE = 9;
const CURL_SMOKE = 11;

function curlOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return {
    fire: Array.from({ length: CURL_FIRE }, (_, i) => ({
      i,
      birth: rand(S, i, 701) * DUR,
      life: randRange(S, i, 702, 0.38, 0.62),
      a0: randRange(S, i, 703, -0.3, 0.5),
      R: randRange(S, i, 704, 9, 15),
      w: randRange(S, i, 705, 5, 7.5),
      up: randRange(S, i, 706, 4, 12),
      dx: randRange(S, i, 707, -6, 2),
      size: randRange(S, i, 708, 2.4, 4.4),
      lat: randRange(S, i, 709, -3, 3),
    })),
    smoke: Array.from({ length: CURL_SMOKE }, (_, i) => ({
      i,
      birth: rand(S, i, 721) * DUR,
      life: randRange(S, i, 722, 0.5, 1.05),
      a0: randRange(S, i, 723, -0.3, 0.5),
      R: randRange(S, i, 724, 8, 14),
      w: randRange(S, i, 725, 4.5, 7),
      size: randRange(S, i, 726, 1.6, 3.2),
      lat: randRange(S, i, 727, -3.5, 3.5),
    })),
  };
}

/** Closed-form state of one tip-curl particle; fire for `age < life`, smoke only for the smoke slots. */
export function curlParticleAt(nozzle, facing, right, q, tt) {
  const age = mod(tt - q.birth, DUR);
  if (age >= q.life) return { active: false, age, u: 0, world: null };
  const u = age / q.life;
  const a = age * q.w + q.a0;
  // round a curl: forward, up and back over the top, rising as it goes
  const forward = REACH + (q.dx ?? 0) + q.R * Math.sin(a);
  const rise = q.R * (1 - Math.cos(a)) + (q.up ?? 10) * age;
  return {
    active: true,
    age,
    u,
    world: {
      x: nozzle.x + facing.x * forward + right.x * q.lat,
      y: nozzle.y + facing.y * forward + right.y * q.lat,
      z: nozzle.z + 2.5 + rise,
    },
    forward,
  };
}

/** The cough's own smoke puff at the nozzle: a slow blob that rises the moment the jet sputters. */
export function coughSmokeAt(nozzle, facing, right, tt) {
  const u = mod(tt, DUR);
  const a = u - COUGH;
  if (!(a > 0 && a < 0.7)) return { active: false, age: 0, world: null };
  const uu = a / 0.7;
  return {
    active: true,
    age: a,
    u: uu,
    world: {
      x: nozzle.x + facing.x * (6 + uu * 22) + right.x * 2 * Math.sin(uu * 2.4),
      y: nozzle.y + facing.y * (6 + uu * 22) + right.y * 2 * Math.sin(uu * 2.4),
      z: nozzle.z + 1 + uu * 20,
    },
  };
}

// ---- particles: burning drops ------------------------------------------------------------------

function dropsOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 10 }, (_, i) => ({
    i,
    birth: rand(S, i, 801) * DUR,
    life: randRange(S, i, 802, 0.46, 0.76),
    d0: randRange(S, i, 803, 22, 98),
    vx: randRange(S, i, 804, 0.3, 0.6), // forward fraction of SPEED
    vz0: randRange(S, i, 805, -14, 26), // initial world-z velocity (up positive)
    size: randRange(S, i, 806, 1.6, 2.6),
  }));
}

/** World position of a burning drop `age` seconds after it left the stream. */
export function dropWorldAt(nozzle, facing, right, drop, age) {
  const forward = drop.d0 + SPEED * drop.vx * age;
  const z = nozzle.z + 2 + drop.vz0 * age - 0.5 * 300 * age * age;
  const lateral = Math.sin(age * 4 + drop.i) * 1.2;
  return {
    forward,
    z,
    world: {
      x: nozzle.x + facing.x * forward + right.x * lateral,
      y: nozzle.y + facing.y * forward + right.y * lateral,
      z: Math.max(0.4, z),
    },
    onFloor: z <= 0.4,
  };
}

/** Live burning drops of one frame (with the flow-at-emission gate the upstream drop shader uses). */
export function dropsAt(t, options = {}) {
  const { time } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const nozzle = nozzleAt(options.resolveAnchor, time, facing);
  const right = { x: -facing.y, y: facing.x };
  const out = [];
  for (const drop of dropsOf(seed)) {
    const age = mod(time - drop.birth, DUR);
    if (age >= drop.life) continue;
    if (flowAt(time - age - drop.d0 / SPEED) < 0.5) continue;
    const state = dropWorldAt(nozzle, facing, right, drop, age);
    out.push({ drop, age, u: age / drop.life, ...state });
  }
  return out;
}

/** Closed-form flames licking up off the burning fuel, riding along the stream. */
export function streamFlamesAt(t, options = {}) {
  const { time } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const nozzle = nozzleAt(options.resolveAnchor, time, facing);
  const right = { x: -facing.y, y: facing.x };
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < 13; i += 1) {
    const n = (S * 3 + i) * 19;
    const ph = mod(i * 0.618 + time / DUR, 1);
    const d = 10 + ph * (REACH - 14);
    const k = flowAt(time - d / SPEED);
    if (k < 0.35) continue;
    const jitter = 0.5 + 0.5 * (rand(S, n + 1, Math.round(time * 1000) % 997) * 2 - 1);
    const h = (2 + 11 * (d / REACH)) * (0.55 + 0.6 * jitter) * k * Math.min(1, (1 - ph) * 6);
    const centre = profileAt(nozzle, facing, right, d, time / DUR);
    out.push({ i, ph, d, h, flow: k, world: centre.world });
  }
  return out;
}

// ---- drawing: the jet --------------------------------------------------------------------------

function drawPilot(ctx, project, nozzle, facing, right, time) {
  const k = flowAt(time);
  // blue cone of gas at the nozzle: rim, body, light core
  for (let d = 0; d < 7; d += 1) {
    const u = d / 7;
    const centre = profileAt(nozzle, facing, right, 1.5 + d, time / DUR);
    const p = project(centre.world);
    const w = Math.max(0.4, (2.4 - u * 1.6) * (0.6 + 0.4 * k));
    rect(ctx, p.x - w, p.y, w * 2 + 1, 1, PILOT[0], 0.95);
    if (w > 0.9) rect(ctx, p.x - w * 0.62, p.y, w * 1.24, 1, u < 0.4 ? PILOT[2] : PILOT[1], 1);
    if (w > 1.3 && u < 0.45) rect(ctx, p.x - 0.5, p.y, 1, 1, "#ffffff", 1);
  }
  // the ignition point itself: a bright blue-white core
  const np = project(nozzle);
  disc(ctx, np.x, np.y, 1.4 + 1.2 * k, PILOT[2], 0.9);
  px(ctx, np.x, np.y, "#ffffff", 1);
}

function drawStream(ctx, project, nozzle, facing, right, time, seed, phase, resolveAnchor) {
  const S = sanitizeSeed(seed, defaultSeed);
  // the stream body: a row every world unit, three heat layers + the white core following the surge
  for (let d = 1; d <= REACH; d += 1) {
    const u = d / REACH;
    const k = flowAt(time - d / SPEED);
    const w = profileWidthAt(u) * k;
    if (w < 0.4) continue;
    const centre = profileAt(nozzle, facing, right, d, phase);
    const p = project(centre.world);
    const surge = surgeAt(time, d);
    // ragged red skin (upstream level 4/3), orange body, yellow band
    rect(ctx, p.x - w, p.y, w * 2 + 1, 1, H[6], 0.92);
    if (w > 0.8) rect(ctx, p.x - w * 0.7, p.y, w * 1.4 + 1, 1, H[4], 1);
    if (w > 1.1) rect(ctx, p.x - w * 0.42, p.y, w * 0.84 + 1, 1, H[2], 1);
    // the stream has body: a darker underside row where it is thick enough, and a hot upper edge
    if (w > 2.2) {
      rect(ctx, p.x - w * 0.92, p.y + 1, w * 1.84 + 1, 1, H[7], 0.9);
      rect(ctx, p.x - w * 0.5, p.y - 1, w, 1, H[5], 0.6);
    }
    // the white-hot core: brighter on the surge crests
    const coreW = Math.max(0.5, w * (surge > 0.7 ? 0.36 : 0.26));
    rect(ctx, p.x - coreW, p.y, coreW * 2 + 1, 1, surge > 0.7 ? H[0] : surge > 0.4 ? H[1] : H[2], 1);
    // two hot strands twisting through the fuel, racing downstream
    for (let s = 0; s < 2; s += 1) {
      const a = d * 0.22 - phase * TAU * 9 + s * Math.PI;
      const strand = Math.sin(a) * w * 0.55;
      const sp = project({ x: centre.world.x + right.x * strand, y: centre.world.y + right.y * strand, z: centre.world.z });
      px(ctx, sp.x, sp.y, Math.cos(a) > 0.55 ? H[0] : H[1], 0.9);
    }
    // flickering gas pockets on the edge (periodic in the loop phase via the noise hash on integer ms)
    if (rand(S, Math.round(time * 1000) % 1999, d) > 0.955) px(ctx, p.x + w * 0.9, p.y, H[7], 0.8);
  }
  // flames licking up off the fuel
  for (const flame of streamFlamesAt(time, { seed, facing, resolveAnchor })) {
    const base = { ...flame.world };
    const h = Math.round(flame.h);
    for (let kk = 1; kk <= h; kk += 1) {
      const u = kk / h;
      const q = project({ x: base.x + facing.x * u * 2.5, y: base.y + facing.y * u * 2.5, z: base.z + kk * 0.95 });
      const w = Math.max(0, Math.round((1.5 + 1.6 * (flame.d / REACH)) * (1 - u) * 2));
      if (w < 1) {
        px(ctx, q.x, q.y, u < 0.45 ? H[3] : H[5], 1 - u * 0.4);
        continue;
      }
      rect(ctx, q.x - w, q.y, w * 2 + 1, 1, u < 0.4 ? H[3] : u < 0.72 ? H[5] : H[6], 1 - u * 0.3);
    }
  }
}

function drawCurl(ctx, project, nozzle, facing, right, time, seed) {
  const { fire, smoke } = curlOf(seed);
  for (const q of smoke) {
    const st = curlParticleAt(nozzle, facing, right, q, time);
    if (!st.active) continue;
    const k = flowAt(time - st.age - REACH / SPEED);
    if (k < 0.4) continue;
    const u = st.u;
    const age = st.age;
    const world = { ...st.world, z: st.world.z + age * 9 + 6 * u };
    const p = project(world);
    const alpha = 0.3 * smooth(0, 0.2, u) * Math.pow(1 - u, 1.2) * k;
    if (alpha <= 0) continue;
    disc(ctx, p.x, p.y, q.size * (0.7 + 1.1 * u), SMOKE_DARK, alpha * 0.6);
    disc(ctx, p.x - 0.5, p.y - 0.5, q.size * (0.55 + 0.7 * u), SMOKE, alpha);
  }
  for (const q of fire) {
    const st = curlParticleAt(nozzle, facing, right, q, time);
    if (!st.active) continue;
    const k = flowAt(time - st.age - REACH / SPEED);
    if (k < 0.4) continue;
    const u = st.u;
    const p = project(st.world);
    disc(ctx, p.x, p.y, q.size * (0.85 + 0.9 * u), u < 0.3 ? H[5] : H[6], 0.85 * (1 - u * 0.6) * k);
    if (u < 0.45) disc(ctx, p.x - q.size * 0.2, p.y - q.size * 0.25, q.size * 0.5, H[4], k);
    if (u < 0.22) px(ctx, p.x, p.y - 1, H[2], k);
  }
  // the cough's own puff of smoke drifting off the nozzle
  const cough = coughSmokeAt(nozzle, facing, right, time);
  if (cough.active) {
    const p = project(cough.world);
    disc(ctx, p.x, p.y, 1.6 + cough.u * 3.2, SMOKE_DARK, 0.22 * (1 - cough.u));
    disc(ctx, p.x, p.y - 1, 1.2 + cough.u * 2.4, SMOKE, 0.28 * (1 - cough.u));
  }
}

function drawDrops(ctx, project, nozzle, facing, right, time, seed, resolveAnchor) {
  for (const entry of dropsAt(time, { seed, facing, resolveAnchor })) {
    const { drop, age, u } = entry;
    const st = dropWorldAt(nozzle, facing, right, drop, age);
    // the little trail of flame behind the drop
    for (let j = 4; j >= 1; j -= 1) {
      const a = age - j * 0.035;
      if (a < 0) continue;
      const trail = dropWorldAt(nozzle, facing, right, drop, a);
      const q = project(trail.world);
      const fade = 1 - Math.min(0.99, j * 0.18 + u * 0.4);
      disc(ctx, q.x, q.y, Math.max(0.6, 1.8 - j * 0.25), j < 2 ? H[4] : H[6], fade);
    }
    const p = project(st.world);
    const k = 1 - u;
    px(ctx, p.x, p.y, k > 0.5 ? H[0] : H[2], 1);
    px(ctx, p.x + 1, p.y, H[3], 1);
    disc(ctx, p.x, p.y, st.onFloor ? 1.6 : 1.2, st.onFloor ? H[4] : H[2], Math.max(0.2, k));
    if (!st.onFloor && u < 0.6) glowPx(ctx, p.x, p.y, 5, H[3], 0.4 * k);
    // a landing burn mark once it hits the floor
    if (st.onFloor) {
      const g = project({ x: st.world.x, y: st.world.y, z: 0 });
      px(ctx, g.x - 1, g.y, H[6], 0.5);
      px(ctx, g.x + 1, g.y, H[6], 0.4);
    }
  }
}

function drawLight(ctx, project, nozzle, facing, time) {
  const k = flowAt(time);
  const np = project(nozzle);
  // pilot light (blue) + hot ignition at the nozzle
  glowPx(ctx, np.x, np.y, 20 * k, GLOW, 0.42 * k);
  glowPx(ctx, np.x, np.y, 7, PILOT[2], 0.5 * k);
  // light running down the jet + a broad glow where it curls up
  for (let d = 10; d <= REACH; d += 14) {
    const centre = profileAt(nozzle, facing, { x: -facing.y, y: facing.x }, d, time / DUR);
    const p = project(centre.world);
    const kk = flowAt(time - d / SPEED);
    glowPx(ctx, p.x, p.y, 5 + d * 0.12, GLOW, 0.09 * kk * (1 - d / REACH));
  }
  const tip = profileAt(nozzle, facing, { x: -facing.y, y: facing.x }, REACH, time / DUR);
  const tp = project(tip.world);
  const tipK = flowAt(time - REACH / SPEED);
  glowPx(ctx, tp.x, tp.y - 10, 26, GLOW, 0.16 * tipK);
}

// ---- drawing: floor light / scorch -------------------------------------------------------------

function drawGround(ctx, project, nozzle, facing, time, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const right = { x: -facing.y, y: facing.x };
  for (const d of [26, 58, 88]) {
    const world = profileAt(nozzle, facing, right, d, time / DUR).world;
    const ground = { x: world.x, y: world.y, z: 0 };
    const k = flowAt(time - d / SPEED);
    groundDisc(ctx, project, ground, 12 + d * 0.12, {
      step: 3,
      alphaAt: (u) => 0.06 * k * (1 - u) * (1 - u),
      colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 901 + d) > 0.7 ? H[6] : GLOW),
    });
  }
  // the tip's soot ring on the floor where the burning drops land
  const tipWorld = profileAt(nozzle, facing, right, REACH, time / DUR).world;
  const tipGround = { x: tipWorld.x, y: tipWorld.y, z: 0 };
  groundDisc(ctx, project, tipGround, 9, {
    step: 2,
    alphaAt: (u) => 0.16 * (1 - u) * (0.5 + 0.5 * flowAt(time - REACH / SPEED)),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 951) > 0.62 ? H[7] : SOOT),
  });
  groundRing(ctx, project, tipGround, { radius: 8, color: H[6], alpha: 0.16 * flowAt(time - REACH / SPEED) });
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + duration))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { time, phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const right = { x: -facing.y, y: facing.x };
  const nozzle = nozzleAt(options.resolveAnchor, time, facing);
  const groundPoint = { x: nozzle.x, y: nozzle.y };

  return [
    {
      id: "flamethrower-ground",
      layer: "ground",
      groundPoint: { x: nozzle.x + facing.x * GROUND_FORWARD, y: nozzle.y + facing.y * GROUND_FORWARD },
      draw(ctx, project) {
        drawGround(ctx, project, nozzle, facing, time, seed);
      },
    },
    {
      id: "flamethrower-smoke",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawCurl(ctx, project, nozzle, facing, right, time, seed);
      },
    },
    {
      id: "flamethrower-stream",
      layer: "world",
      groundPoint,
      actor: "caster",
      relativeOrder: 1, // in front of the caster sprite: the jet leaves the hand
      draw(ctx, project) {
        drawStream(ctx, project, nozzle, facing, right, time, seed, phase, options.resolveAnchor);
        drawPilot(ctx, project, nozzle, facing, right, time);
        drawLight(ctx, project, nozzle, facing, time);
      },
    },
    {
      id: "flamethrower-drops",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawDrops(ctx, project, nozzle, facing, right, time, seed, options.resolveAnchor);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx fire/flamethrower, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "dark",
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

/** Stream axis of one frame: nozzle origin, ground facing axis, tip and reach (direction assertions). */
export function streamAt(t, options = {}) {
  const { time } = loopTime(t);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const nozzle = nozzleAt(options.resolveAnchor, time, facing);
  const right = { x: -facing.y, y: facing.x };
  const tip = profileAt(nozzle, facing, right, REACH, time / DUR).world;
  return { origin: nozzle, axis: { x: facing.x, y: facing.y, z: 0 }, tip, reach: REACH, speed: SPEED, flow: flowAt(time) };
}

/** The centre-line world point at world distance d (used by the surge-travel assertions). */
export function streamPointAt(t, d, options = {}) {
  const { time } = loopTime(t);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const right = { x: -facing.y, y: facing.x };
  const nozzle = nozzleAt(options.resolveAnchor, time, facing);
  return profileAt(nozzle, facing, right, d, time / DUR).world;
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    loop: true,
    reach: REACH,
    speed: SPEED,
    cough: COUGH,
    nozzleForward: NOZZLE_FWD,
    nozzleRise: NOZZLE_RISE,
    groundForward: GROUND_FORWARD,
    surgeCycles: SURGE_CYCLES,
    pilot: PILOT,
  }),
  palette: RAMP,
  pilot: PILOT,
  colors: LAYER_COLORS,
  /** Loop phase in [0, 1) for effect-local time t (quantised; seam-exact). */
  phaseAt(t) {
    return loopTime(t).phase;
  },
  /** Anchor telemetry: the live nozzle/hand point and the stream axis at time t. */
  anchorsAt(resolveAnchor, facing = { x: 1, y: 0 }, t = 0) {
    const f = normalizeFacing(facing);
    const time = loopTime(t).time;
    return {
      nozzle: nozzleAt(resolveAnchor, time, f),
      hand: anchorOf(resolveAnchor, "caster", "hand", time, fallbackHand(f)),
      stream: streamAt(time, { facing: f, resolveAnchor }),
    };
  },
  /** A point on the jet's centre line at world distance `distance` (the FD-class `flowPoint` hook). */
  flowPoint(t, distance, options = {}) {
    return streamPointAt(t, distance, options);
  },
  loopTime,
  flowAt,
  nozzleAt,
  profileAt,
  profileWidthAt,
  widthAt,
  surgeAt,
  crestAt,
  curlOf,
  curlParticleAt,
  coughSmokeAt,
  dropsOf,
  dropWorldAt,
  dropsAt,
  streamFlamesAt,
  streamAt,
  streamPointAt,
});