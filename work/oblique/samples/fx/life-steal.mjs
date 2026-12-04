// Sample — Pixelfx shadow/life-steal, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/shadow/life-steal.js` at 5294518c (vendored copy under ../vendor/pixelfx/;
// MIT). Beats kept: the target is struck at 0.01 s and bleeds seven red orbs; the orbs burst out, slow down to a
// hover, then whip home as comet streaks and flood the caster crimson; blood drops fall from the wound and stain
// the floor; the caster's own colours are pushed toward blood-red as the orbs land and the flush fades out by
// ~2.05 s, inside the upstream 2.2 s one-shot.
//
// Oblique rebuild:
//   * two anchors make the round trip: the wound is `target.hit@0.01 s` captured once, the sinks are
//     `caster.hit@<each orb's own arrival time>` captured at those fixed times. Both are world points, so the whole
//     flight can be evaluated at any t (jump-to-time) and a moving caster cannot drag an orb already in the air;
//   * every orb's 3D path is closed form: an exponentially damped burst (world x/y drift + z lift, the upstream
//     `v -= v*5*dt`) that asymptotes into the hover, then an accelerating straight whip from the frozen hover point
//     to its captured sink; the world position at the arrival time is *exactly* the captured caster chest point;
//   * the comet tail is sampled from the same closed-form path at fixed time lags (so it is world-space history, not
//     a screen-space smear), and it is swallowed after the head on arrival;
//   * blood drops are independent ballistic world points that land on the floor and leave stains; the wound bloom /
//     ring sit on the captured wound, the floor stains on the drop landing points;
//   * the caster flush is drawn on top of the host's own caster sprite with the optional `characterPixels("caster",t)`
//     capability (the same per-pixel takeover path `disintegrate` uses): each visible caster pixel is re-coloured
//     through the blood ramp. A host without the capability still gets a red aura + glow around the chest anchor
//     (see `debug.flushAt`), so the sample never throws.

import { TAU, clamp, ease, fitPalette, lerp, luma, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, ellipseRing, glowPx, groundDisc, linePx, projectWorld, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/shadow/life-steal.js";

export const id = "life-steal";
export const name = "汲取生命";
export const referenceEffectId = "pixelfx:shadow/life-steal";
export const duration = 2.2; // upstream one-shot duration, unchanged
export const loop = false;
export const defaultSeed = 11;
export const description =
  "0.01s 目标被击中迸出 7 颗血色光球，短暂悬停后以彗尾回吸到施法者胸口（固定时刻捕获 caster.hit），命中后施法者逐像素泛红；血滴落地留渍、余烬收尾，2.2s 一次性。";

export const keyframes = Object.freeze([
  { t: 0.01, label: "目标被击中 / 七颗血球迸出" },
  { t: 0.3, label: "血球减速悬停" },
  { t: 0.6, label: "第一颗回吸" },
  { t: 0.95, label: "彗尾回吸 / 施法者开始泛红" },
  { t: 1.4, label: "泛红峰值" },
  { t: 1.9, label: "血渍冷却 / 余烬" },
]);

// ---- timeline (seconds; the upstream beats are unchanged) ----------------------------------------

const DUR = duration; // 2.2
const HIT_T = 0.01; // upstream first hit
const ORB_COUNT = 7; // upstream N
const DAMP = 5; // upstream `b.vx -= b.vx * 5 * dt`
const GRAVITY = 280; // blood drops fall back to the floor
const DROP_COUNT = 14; // upstream burst calls drops.add 14 times
const STAIN_LIFE = 0.8; // upstream stains live 0.8 s
const WOUND_FADE = 0.9;
const FLUSH_DECAY = 2.6; // upstream `flush -= flush * 2.6 * dt`
const FLUSH_GAIN = 0.45; // upstream `flush = min(1.5, flush + 0.45)`
const FLUSH_MAX = 1.5;
const FLUSH_END0 = 1.5; // upstream flush starts fading at 1.5 s
const FLUSH_END1 = 2.05; // ...and is gone at 2.05 s
const FLUSH_PIXEL_ALPHA = 0.45;

// ---- palette (upstream default blood ramp, resampled to 8 steps) --------------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#14040a", "#3a0a14", "#6a101c", "#a01824", "#d42a30", "#ff5a50", "#ff9a8a", "#ffe6de"];
const BLOOD = fitPalette(REF_PALETTE, 8);
const WHITE = "#ffffff";
const WOUND_DARK = mixHex(BLOOD[2], "#0b0a10", 0.35);

// ---- fixed-time captures ------------------------------------------------------------------------

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 16 });
const fallbackHit = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 13 });
const fallbackFeet = (facing) => ({ x: facing.x * 130, y: facing.y * 130, z: 0 });

/** Deterministic per-orb timing/ballistics (seed only — the same for every frame and every resolver). */
export function orbSpecs(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < ORB_COUNT; i += 1) {
    const homeT = HIT_T + 0.36 + i * 0.05 + rand(S, i, 1) * 0.04; // upstream `home = 0.36 + i*0.05 + jitter`
    const arriveT = homeT + 0.4 + rand(S, i, 2) * 0.08;
    out.push({
      i,
      homeT,
      arriveT,
      vx: randRange(S, i, 3, -46, 46),
      vy: randRange(S, i, 4, -34, 34),
      vz: randRange(S, i, 5, 74, 128),
      size: randRange(S, i, 6, 1.6, 2.4),
      twist: rand(S, i, 7) * TAU,
    });
  }
  return out;
}

/** World hover point of one orb: the damped burst asymptote, evaluated exactly at its home time. */
export function burstWorld(wound, spec, age) {
  const k = (1 - Math.exp(-DAMP * age)) / DAMP;
  return { x: wound.x + spec.vx * k, y: wound.y + spec.vy * k, z: wound.z + spec.vz * k };
}

/**
 * Everything the cast commits to, queried at fixed effect-local times: the wound (`target.hit@0.01`), the target
 * feet (blood stains) and each orb's sink (`caster.hit@<its own arrival time>`). `homeT/arriveT` are seed-driven and
 * do not depend on the frame time, so any frame rebuilds the identical round trip.
 */
export function anchorsAt(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const f = normalizeFacing(facing);
  const wound = anchorOf(resolveAnchor, "target", "hit", HIT_T, fallbackHit(f));
  const targetFeet = anchorOf(resolveAnchor, "target", "feet", HIT_T, fallbackFeet(f));
  const specs = orbSpecs(seed).map((spec) => {
    const hover = burstWorld(wound, spec, spec.homeT - HIT_T);
    const sink = anchorOf(resolveAnchor, "caster", "hit", spec.arriveT, fallbackHit(f));
    return { ...spec, wound, targetFeet, hover, sink };
  });
  const returns = specs.map((spec) => spec.sink);
  return { wound, targetFeet, returns, orbs: specs };
}
export const castAnchors = anchorsAt; // alias used by the shared test template

/** World position of one orb at effect-local time t (null before the hit). */
export function orbAt(orb, t) {
  if (!(t >= HIT_T)) return null;
  if (t <= orb.homeT) return { phase: "burst", age: t - HIT_T, world: burstWorld(orb.wound, orb, t - HIT_T) };
  if (t <= orb.arriveT) {
    const u = clamp((t - orb.homeT) / (orb.arriveT - orb.homeT));
    const e = Math.pow(u, 1.9); // upstream: the pull grows and the orbs whip home faster and faster
    return {
      phase: "return",
      u,
      world: {
        x: lerp(orb.hover.x, orb.sink.x, e),
        y: lerp(orb.hover.y, orb.sink.y, e),
        z: lerp(orb.hover.z, orb.sink.z, e),
      },
    };
  }
  return { phase: "done", age: t - orb.arriveT, world: { ...orb.sink } };
}

/** Pure per-orb state at t: hover position, current world point and phase name. */
export function orbsAt(t, options = {}) {
  const time = Number.isFinite(t) ? Math.max(t, 0) : 0;
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const anchors = options.anchors ?? anchorsAt(options.resolveAnchor, facing, options.seed ?? defaultSeed);
  return anchors.orbs.map((orb) => ({ ...orb, state: orbAt(orb, time) }));
}

/** Comet tail samples of one orb at t (oldest last), from the same closed-form path at fixed time lags. */
export function orbTail(orb, t, lagStep = 0.022, maxLag = 0.34) {
  const out = [];
  for (let lag = lagStep; lag <= maxLag + 1e-9; lag += lagStep) {
    const te = t - lag;
    if (te < HIT_T) break;
    const state = orbAt(orb, te);
    if (!state) break;
    out.push({ lag, world: state.world });
  }
  return out;
}

/** Blood drops: independent ballistic world points that land on the floor and leave stains. */
export function dropsAt(seed = defaultSeed, t = 0) {
  const S = sanitizeSeed(seed, defaultSeed);
  const anchors = anchorsAt(undefined, { x: 1, y: 0 }, S); // fallback wound: drops are only drawn with the real one
  return dropsFrom(anchors.wound, S, t);
}

/** Ballistic blood drops from a given wound at time t. */
export function dropsFrom(wound, seed = defaultSeed, t = 0) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age0 = t - HIT_T;
  const out = [];
  if (age0 < 0) return out;
  for (let i = 0; i < DROP_COUNT; i += 1) {
    const vx = randRange(S, i, 11, -55, 85);
    const vy = randRange(S, i, 12, -42, 42);
    const vz = randRange(S, i, 13, 20, 120);
    const size = rand(S, i, 14) > 0.45 ? 2 : 1;
    // solve z0 + vz*t - g/2*t^2 = 0 for the landing time
    const landT = (vz + Math.sqrt(vz * vz + 2 * GRAVITY * Math.max(0.5, wound.z))) / GRAVITY;
    const land = { x: wound.x + vx * landT, y: wound.y + vy * landT, z: 0 };
    const life = landT + STAIN_LIFE;
    if (age0 > life) continue;
    const falling = age0 <= landT;
    const age = falling ? age0 : landT;
    out.push({
      i,
      vx,
      vy,
      vz,
      size,
      landT,
      land,
      life,
      falling,
      u: clamp(age0 / life),
      world: falling
        ? { x: wound.x + vx * age, y: wound.y + vy * age, z: Math.max(0, wound.z + vz * age - 0.5 * GRAVITY * age * age) }
        : { ...land },
      stainAge: falling ? 0 : age0 - landT,
    });
  }
  return out;
}

/** Caster crimson flush intensity (0..~1) at t — upstream `flush` accumulator, closed form. */
export function flushAt(t, seed = defaultSeed) {
  const specs = orbSpecs(seed);
  const time = Number.isFinite(t) ? t : 0;
  let flush = 0;
  for (const spec of specs) {
    if (time < spec.arriveT) continue;
    flush += FLUSH_GAIN * Math.exp(-FLUSH_DECAY * (time - spec.arriveT));
  }
  flush = Math.min(FLUSH_MAX, flush);
  const fade = 1 - smooth(FLUSH_END0, FLUSH_END1, time);
  return clamp(Math.min(1, flush) * fade, 0, 1);
}

// ---- drawing: the wound, the burst flash, drops, stains -----------------------------------------

function drawWound(ctx, project, anchors, time, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const wound = anchors.wound;
  const p = project(wound);
  const age = time - HIT_T;
  // the wound: a dark red bloom that swells then thins away (upstream drawBack)
  const k = 1 - smooth(0.1, WOUND_FADE, time);
  if (k > 0.02) {
    disc(ctx, p.x, p.y, 2 + 4 * clamp(k), WOUND_DARK, 0.35 * k);
    disc(ctx, p.x, p.y, 1 + 2 * clamp(k), BLOOD[2], 0.4 * k);
    glowPx(ctx, p.x, p.y, 12 + 8 * k, BLOOD[4], 0.28 * k);
  }
  // the strike flash + fast shock ring (upstream sparkle + ringFast)
  if (age < 0.12) {
    const q = 1 - age / 0.12;
    sparkle(ctx, p.x, p.y, 3 + Math.round(6 * q), BLOOD[7], BLOOD[5], 0.7 * q);
    glowPx(ctx, p.x, p.y, 16 + 8 * q, BLOOD[5], 0.3 * q);
  }
  const ru = age / 0.28;
  if (ru >= 0 && ru < 1) {
    const rr = 4 + 15 * ease.outCubic(ru);
    ellipseRing(ctx, p.x, p.y, rr, rr * 0.72, ru < 0.4 ? BLOOD[7] : BLOOD[5], 1 - ru);
  }
  // blood drops in flight (world-space ballistic points)
  for (const drop of dropsFrom(wound, S, time)) {
    if (!drop.falling) continue;
    const q = project(drop.world);
    const speedStreak = Math.abs(drop.vz - GRAVITY * (time - HIT_T));
    px(ctx, q.x, q.y, BLOOD[5], 0.95);
    if (drop.size === 2) {
      px(ctx, q.x + 1, q.y, BLOOD[4], 0.9);
      px(ctx, q.x, q.y - (speedStreak > 120 ? 1 : 0), BLOOD[6], 0.8);
    } else if (speedStreak > 160) {
      px(ctx, q.x, q.y - 1, BLOOD[3], 0.7);
    }
  }
}

function drawBloodGround(ctx, project, anchors, time, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const wound = anchors.wound;
  const age = time - HIT_T;
  if (age < 0) return;
  // the pool directly under the wound (on the target's feet anchor)
  const feet = anchors.targetFeet;
  const grow = ease.outCubic(clamp(age / 0.12));
  const k = 1 - smooth(0.25, 1.1, time);
  if (k > 0.02) {
    groundDisc(ctx, project, feet, 4 + 7 * grow, {
      step: 2,
      alphaAt: (u) => 0.35 * k * (1 - u * 0.7),
      colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 21) > 0.66 ? BLOOD[3] : BLOOD[2]),
    });
    for (let i = 0; i < 5; i += 1) {
      const a = rand(S, i, 22) * TAU;
      const d = (2 + 5 * grow) * Math.sqrt(rand(S, i, 23));
      const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
      px(ctx, q.x, q.y, i % 2 === 0 ? BLOOD[4] : BLOOD[3], k * 0.8);
    }
  }
  // landed drops leave stains that dry out (upstream: stains removed after 0.8 s)
  for (const drop of dropsFrom(wound, S, time)) {
    if (drop.falling) continue;
    const fade = 1 - clamp(drop.stainAge / STAIN_LIFE);
    if (fade <= 0.02) continue;
    const q = projectWorld(project, { x: drop.land.x, y: drop.land.y, z: 0 });
    px(ctx, q.x, q.y, BLOOD[3], fade);
    if (drop.size === 2) {
      px(ctx, q.x + 1, q.y, BLOOD[2], fade * 0.9);
      px(ctx, q.x, q.y + 1, BLOOD[2], fade * 0.7);
    }
  }
}

// ---- drawing: orbs (comet heads + tails) --------------------------------------------------------

function drawOrb(ctx, project, orb, time) {
  const state = orbAt(orb, time);
  if (!state) return;
  const done = state.phase === "done";
  const doneAge = done ? state.age : 0;
  if (done && doneAge > 0.2) return;
  const head = project(state.world);
  // the tail: closed-form world history; after arrival it is swallowed rather than faded (upstream)
  const tail = orbTail(orb, time);
  const keep = done ? Math.floor(tail.length * (1 - doneAge / 0.2)) : tail.length;
  let prev = null;
  for (let i = 0; i < keep; i += 1) {
    const q = project(tail[i].world);
    if (i === 0) {
      prev = q;
      continue;
    }
    const u = i / keep;
    const color = u < 0.15 ? BLOOD[7] : u < 0.35 ? BLOOD[6] : u < 0.6 ? BLOOD[5] : u < 0.8 ? BLOOD[4] : BLOOD[2];
    linePx(ctx, prev.x, prev.y, q.x, q.y, color, 1 - u * 0.3);
    if (i < 7) disc(ctx, q.x, q.y, (orb.size + 0.4) * (1 - i / 7), i < 2 ? BLOOD[6] : BLOOD[5], 0.8);
    if (i % 6 === 3) glowPx(ctx, q.x, q.y, 5, BLOOD[5], 0.18 * (1 - u));
    prev = q;
  }
  if (done) return; // the head has landed: only the swallowed tail is still on screen
  // the head: a pulsing crimson core with a white pin-light (upstream circle stack + px)
  const pulse = state.phase === "burst" ? 0.8 + 0.2 * Math.sin(time * 30 + orb.size * 9) : 1;
  disc(ctx, head.x, head.y, orb.size + 0.9, BLOOD[4], 1);
  disc(ctx, head.x, head.y, orb.size * pulse, BLOOD[6], 1);
  px(ctx, head.x - 0.5, head.y - 0.5, WHITE, 1);
  glowPx(ctx, head.x, head.y, 9, BLOOD[5], 0.42);
  if (state.phase === "return" && state.u > 0.72) {
    // the whip home: a fast streak behind the head
    const back = orbAt(orb, Math.max(HIT_T, time - 0.03));
    if (back) {
      const q = project(back.world);
      linePx(ctx, q.x, q.y, head.x, head.y, BLOOD[6], 0.8);
    }
  }
}

// ---- drawing: caster crimson flush (per-pixel takeover or fallback aura) -------------------------

function drawCasterFlush(ctx, project, anchors, time, flush, snapshot) {
  if (flush <= 0.03) return;
  const fk = flush;
  // heat at the caster's chest + a red floor bounce
  const chest = project(anchors.orbs[0].sink);
  glowPx(ctx, chest.x, chest.y, 26, BLOOD[5], 0.42 * fk);
  glowPx(ctx, chest.x, chest.y, 11, BLOOD[6], 0.4 * fk);
  // arrival sparks / embers at the chest (upstream: 6 sparks + 3 embers per landing)
  const ageTail = time - anchors.orbs[0].arriveT;
  if (ageTail > 0 && ageTail < 0.4) {
    const k = 1 - ageTail / 0.4;
    ellipseRing(ctx, chest.x, chest.y, 4 + 10 * (1 - k), 4 + 10 * (1 - k) * 0.7, BLOOD[6], 0.5 * k);
  }
  // the caster's visible pixels pushed through the blood ramp (host capability), or a fallback aura
  if (snapshot && Array.isArray(snapshot.pixels) && snapshot.pixels.length) {
    for (const point of snapshot.pixels) {
      const c0 = point.color;
      const l = luma(c0);
      const color = l > 0.6 ? BLOOD[6] : l > 0.4 ? BLOOD[5] : l > 0.2 ? BLOOD[4] : BLOOD[3];
      px(ctx, point.x, point.y, color, FLUSH_PIXEL_ALPHA * fk);
    }
  } else {
    const base = project({ x: anchors.orbs[0].sink.x, y: anchors.orbs[0].sink.y, z: 0 });
    ellipseRing(ctx, base.x, base.y - 2, 10, 16, BLOOD[5], 0.4 * fk);
    ellipseRing(ctx, base.x, base.y - 2, 7, 13, BLOOD[4], 0.3 * fk);
  }
}

/** Rising blood embers around the caster after the feed: keeps the tail alive until the end. */
function drawEmbers(ctx, project, anchors, time, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const u = clamp((time - 1.0) / (DUR - 1.0));
  const chest = anchors.orbs[0].sink;
  for (let i = 0; i < 10; i += 1) {
    const ph = (u * 1.6 + i / 10) % 1;
    const a = rand(S, i, 31) * TAU + time * 0.7 + ph * 1.2;
    const d = 2 + rand(S, i, 32) * 7;
    const rise = ph * (8 + rand(S, i, 33) * 10);
    const q = projectWorld(project, { x: chest.x + Math.cos(a) * d, y: chest.y + Math.sin(a) * d * 0.7, z: chest.z + rise });
    const fade = (1 - u) * 0.7 * (1 - ph * 0.35) + 0.05;
    px(ctx, q.x, q.y, ph < 0.5 ? BLOOD[6] : BLOOD[3], fade);
    if (i % 3 === 0 && ph < 0.5) sparkle(ctx, q.x, q.y, 1, WHITE, BLOOD[5], fade * 0.7);
  }
}

// ---- drawing: the caster's red floor pool (always there from the first landing) ------------------

function drawCasterGround(ctx, project, anchors, time, flush, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const feet = { x: anchors.orbs[0].sink.x, y: anchors.orbs[0].sink.y };
  const u = clamp((time - 0.9) / (DUR - 0.9));
  const k = flush > 0.02 ? flush : 0.16 * (1 - u);
  groundDisc(ctx, project, feet, 7 + 5 * flush, {
    step: 2,
    alphaAt: (v) => 0.24 * k * (1 - v),
    colorAt: (v, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 41) > 0.6 ? BLOOD[3] : BLOOD[2]),
  });
  if (time > 0.9) {
    for (let i = 0; i < 4; i += 1) {
      const a = rand(S, i, 42) * TAU + time * 0.5;
      const d = 4 + rand(S, i, 43) * 7;
      const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
      px(ctx, q.x, q.y, BLOOD[4], 0.5 * k);
    }
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/** Optional host capability: the caster's visible design pixels at `time` (null when unavailable). */
function casterSnapshotOf(capability, time) {
  if (typeof capability !== "function") return null;
  try {
    const snapshot = capability("caster", time);
    if (!snapshot || !Array.isArray(snapshot.pixels)) return null;
    return snapshot;
  } catch {
    return null;
  }
}

/**
 * @param {number} t effect-local seconds (one-shot: t < 0 is clamped to 0, t >= duration is an empty frame)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times are clamped to the first frame; the end of the timeline is an empty frame by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DUR);
  if (time >= DUR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const anchors = anchorsAt(options.resolveAnchor, facing, seed);
  const flush = flushAt(time, seed);
  const snapshot = flush > 0.03 ? casterSnapshotOf(options.characterPixels, time) : null;
  const items = [];

  // ---- ground layer: wound pool / dried stains, caster's red floor bounce ----------------------
  items.push({
    id: "life-steal-blood-ground",
    layer: "ground",
    groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y },
    draw(ctx, project) {
      drawBloodGround(ctx, project, anchors, time, seed);
    },
  });
  items.push({
    id: "life-steal-caster-ground",
    layer: "ground",
    groundPoint: { x: anchors.orbs[0].sink.x, y: anchors.orbs[0].sink.y },
    draw(ctx, project) {
      drawCasterGround(ctx, project, anchors, time, flush, seed);
    },
  });

  // ---- world layer: the wound + drops, the seven orbs, the fed caster -------------------------
  if (time >= HIT_T && time < WOUND_FADE) {
    items.push({
      id: "life-steal-wound",
      layer: "world",
      groundPoint: { x: anchors.wound.x, y: anchors.wound.y },
      actor: "target",
      relativeOrder: 1, // the wound bloom / drops read in front of the target sprite
      hitWorld: anchors.wound,
      capture: `target.hit@${HIT_T}`,
      draw(ctx, project) {
        drawWound(ctx, project, anchors, time, seed);
      },
    });
  }
  for (const orb of anchors.orbs) {
    const state = orbAt(orb, time);
    if (!state) continue;
    if (state.phase === "done" && state.age > 0.2) continue;
    const ground = { x: state.world.x, y: state.world.y };
    items.push({
      id: `life-steal-orb-${orb.i}`,
      layer: "world",
      groundPoint: ground,
      orbIndex: orb.i,
      phase: state.phase,
      worldPoint: state.world,
      hoverPoint: orb.hover,
      sinkWorld: orb.sink,
      returnT: orb.arriveT,
      homeT: orb.homeT,
      capture: `target.hit@${HIT_T} -> caster.hit@${orb.arriveT}`,
      draw(ctx, project) {
        drawOrb(ctx, project, orb, time);
      },
    });
  }
  if (flush > 0.03) {
    items.push({
      id: "life-steal-flush",
      layer: "world",
      groundPoint: { x: anchors.orbs[0].sink.x, y: anchors.orbs[0].sink.y },
      actor: "caster",
      relativeOrder: 1, // the crimson tint is painted over the caster sprite
      flush,
      source: snapshot ? "characterPixels" : "fallback",
      capture: `caster.hit@${anchors.orbs[0].arriveT}`,
      draw(ctx, project) {
        drawCasterFlush(ctx, project, anchors, time, flush, snapshot);
      },
    });
  }
  if (time > 1.0) {
    items.push({
      id: "life-steal-embers",
      layer: "world",
      groundPoint: { x: anchors.orbs[0].sink.x, y: anchors.orbs[0].sink.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawEmbers(ctx, project, anchors, time, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx shadow/life-steal, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "ground",
  });
}

// ---- test / telemetry hooks (not part of the sample interface) ----------------------------------

/** Normalised one-shot progress in [0, 1] at effect time t. */
export function phaseAt(t) {
  return clamp((Number.isFinite(t) ? t : 0) / DUR);
}

/** Pure state bundle: captured anchors + every orb + the flush intensity. */
export function stateAt({ resolveAnchor, t, facing = { x: 1, y: 0 }, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DUR);
  const anchors = anchorsAt(resolveAnchor, facing, seed);
  return { t: time, phase: phaseAt(time), anchors, orbs: orbsAt(time, { anchors }), flush: flushAt(time, seed) };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    loop: false,
    hitT: HIT_T,
    orbCount: ORB_COUNT,
    damp: DAMP,
    gravity: GRAVITY,
    dropCount: DROP_COUNT,
    stainLife: STAIN_LIFE,
    woundFade: WOUND_FADE,
    flushGain: FLUSH_GAIN,
    flushDecay: FLUSH_DECAY,
    flushEnd: FLUSH_END1,
    upstreamDuration: original.meta.duration,
  }),
  palette: BLOOD,
  phaseAt,
  orbSpecs,
  anchorsAt,
  captureAnchors: anchorsAt,
  castAnchors,
  burstWorld,
  orbAt,
  orbsAt,
  instancesAt: orbsAt, // generic debug alias: the seven orbs' per-instance state
  orbTail,
  dropsAt,
  dropsFrom,
  flushAt,
  stateAt,
});