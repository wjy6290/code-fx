// Sample — pixelfx spawn/coin-drop, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/spawn/coin-drop.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the coin spin/glint and poof smoke follow Sprite Fusion's pickup,
// MIT, Hugo Duprez, credited in the vendored file). Beats kept: the enemy goes up in a soft smoke poof with a
// flash, seven gold coins spin out of it, arc up, bounce with a glint and a puff of dust on every hit, settle
// flat on the floor, twinkle, and wink out one by one (3 s one-shot).
//
// Oblique rebuild — real loot physics on the ground plane + in z:
//   * every coin is its own `layer:"world"` item with a real world ground point (x, y) and a real height z.
//     The arc is a closed-form ballistic flight (gravity, two damped bounces), so a coin visibly rises out of the
//     target's chest, lands on the floor with z = 0 exactly, bounces, and finally lies flat at the projected
//     ground point; the host's depth sort therefore orders the coins by their current ground y (near coins in
//     front), not by their screen height;
//   * the spin is authored on the integer design grid exactly like the original: the coin face is squashed by
//     |cos(phase)| and becomes a one-pixel rim edge-on, so the coins keep turning while they fly and while they
//     rest (the flat sprite + a travelling glint);
//   * the poof is a world-space smoke ball cluster at the target's chest (real z), the burst sparkles/dust and
//     the floor gleam are world/ground items; all drawing goes through the host projection;
//   * one-shot: 3 s, empty at/after the duration (the last wink's sparkle + the floor gleam fade carry the tail).
//
// The frame is a pure function of (t, seed, facing, resolveAnchor): all coin flight paths and poof ball lives are
// closed forms of (seed, index, time); nothing carries between frames.

import { TAU, clamp, ease, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { ellipseFill, ellipseRing, glowPx, linePx, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/spawn/coin-drop.js";

export const id = "coin-drop";
export const name = "金币喷落";
export const referenceEffectId = "pixelfx:spawn/coin-drop";
export const duration = 3;
export const loop = false;
export const defaultSeed = 23;
export const description =
  "目标胸口炸开烟团后 7 枚金币旋转着喷出：各自沿世界 z 抛物线上升、落地反弹两次并带落地光尘，按地面 y 参与场景深度排序，最终平躺在地面按序闪烁消失；末段地面余晖收尾。";

export const keyframes = Object.freeze([
  { t: 0.06, label: "烟团炸开 + 金币喷出" },
  { t: 0.4, label: "金币升至最高点" },
  { t: 0.8, label: "第一批落地反弹" },
  { t: 1.4, label: "金币落定平躺" },
  { t: 2.15, label: "第一枚金币闪没" },
  { t: 2.6, label: "金币依次消失" },
  { t: 2.95, label: "地面余晖清空" },
]);

// ---- timeline / physics constants ----------------------------------------------------------------
const DURATION = 3;
const HIT_T = 0; // the poof itself: the spawn instant (all anchor queries are committed at this time)
const COIN_COUNT = 7;
const HIT_Z = 13.2; // target chest height, world units (the coins are born here)
const G = 320; // world z gravity
const RESTITUTION = 0.45; // upstream bounce damping
const DRAG = 1.1; // horizontal easing of the thrown coins
const OUT_BASE = 2.15; // the first coin winks out (upstream out = 2.15 + i*0.07)
const OUT_STEP = 0.07;
const WINK_TIME = 0.15; // the wink flash / ring length
const POOF_LIFE = 0.9;
const TAIL = 0.12; // the floor afterglow fade length at the end of the one-shot

// Upstream pixelfx `spawn/coin-drop.js` palette (MIT): a gold ramp + the poof smoke ramp.
const GOLD = Object.freeze(["#2a1606", "#5c3208", "#9a5a0c", "#d48c14", "#f5b82a", "#ffe066", "#fff6c4", "#ffffff"]);
const COIN_PAL = Object.freeze({ o: GOLD[1], h: GOLD[6], l: GOLD[5], m: GOLD[4], d: GOLD[3] });
const SMOKE = Object.freeze(["#3a3450", "#6c6688", "#a8a2c0", "#dcd8ea"]);
const WHITE = "#ffffff";
const TARGET_FEET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 0 });

// an original coin: a rim, a lit face, a raised mark in the middle (8x8, upstream art)
const COIN = Object.freeze(["..oooo..", ".ohhlmo.", "ohlmmmdo", "ohmdhmdo", "olmdhmdo", "olmmmmdo", ".oddddo.", "..oooo.."]);
// lying flat on the floor, seen from above/side
const FLAT = Object.freeze([".lhhhl.", "olmmmdo", ".odddo."]);

// ---- anchors / coin flight paths -----------------------------------------------------------------

/** The committed burst origin: the target's feet ground point and its chest height. */
export function originOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "target", "feet", HIT_T, TARGET_FEET_FALLBACK);
  const hit = anchorOf(resolveAnchor, "target", "hit", HIT_T, { x: feet.x, y: feet.y, z: HIT_Z });
  return { ground: { x: feet.x, y: feet.y }, z: hit.z };
}

/** One coin's closed-form flight plan (no time in here: everything is precomputed from seed/index). */
function coinPlan(index, origin, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const angle = (index / COIN_COUNT) * TAU + randRange(S, index, 1, -0.35, 0.35);
  const outward = randRange(S, index, 2, 24, 44);
  const vx = Math.cos(angle) * outward;
  const vy = Math.sin(angle) * outward;
  const z0 = origin.z - randRange(S, index, 3, 0, 2.5);
  const vz0 = randRange(S, index, 4, 95, 135);
  const born = 0.02 + rand(S, index, 5) * 0.1;
  const t1 = (vz0 + Math.sqrt(vz0 * vz0 + 2 * G * z0)) / G;
  const hitSpeed = G * t1 - vz0; // downward speed at the first floor hit
  const b1 = hitSpeed * RESTITUTION;
  const t2 = (2 * b1) / G;
  const b2 = b1 * RESTITUTION;
  const t3 = (2 * b2) / G;
  return {
    index,
    angle,
    vx,
    vy,
    z0,
    vz0,
    born,
    t1,
    t2,
    t3,
    restT: born + t1 + t2 + t3,
    firstLand: born + t1,
    secondLand: born + t1 + t2,
    bounce1: b1,
    bounce2: b2,
    peakZ: z0 + (vz0 * vz0) / (2 * G),
    bouncePeakZ: (b1 * b1) / (2 * G),
    phase0: randRange(S, index, 6, 0, TAU),
    spin: randRange(S, index, 7, 9, 15) * (rand(S, index, 8) < 0.5 ? -1 : 1),
    out: OUT_BASE + index * OUT_STEP + randRange(S, index, 9, 0, 0.04),
    glint: randRange(S, index, 10, 1.2, 1.9),
  };
}

/** The seven coins' flight plans (pure function of seed + committed origin). */
export function coinsOf(resolveAnchor, seed = defaultSeed) {
  const origin = originOf(resolveAnchor);
  return Array.from({ length: COIN_COUNT }, (_, index) => coinPlan(index, origin, seed));
}

/** World height of a coin at effect-local time t (exactly 0 on the floor after the last bounce). */
export function coinZAt(coin, t) {
  const age = t - coin.born;
  if (age <= 0) return coin.z0;
  if (age < coin.t1) return coin.z0 + coin.vz0 * age - 0.5 * G * age * age;
  const a1 = age - coin.t1;
  if (a1 < coin.t2) return coin.bounce1 * a1 - 0.5 * G * a1 * a1;
  const a2 = a1 - coin.t2;
  if (a2 < coin.t3) return coin.bounce2 * a2 - 0.5 * G * a2 * a2;
  return 0;
}

/** Ground position (world x, y) of a coin at effect-local time t. */
export function coinGroundAt(coin, origin, t) {
  const age = Math.max(0, t - coin.born);
  const stretch = (1 - Math.exp(-DRAG * age)) / DRAG;
  return { x: origin.ground.x + coin.vx * stretch, y: origin.ground.y + coin.vy * stretch };
}

/** Complete coin state at time t (the single source of truth for the sample and the tests). */
export function coinStateAt(coin, origin, t) {
  const time = Number.isFinite(t) ? t : 0;
  const ground = coinGroundAt(coin, origin, time);
  const z = coinZAt(coin, time);
  const phase = coin.phase0 + coin.spin * Math.max(0, time - coin.born);
  const started = time >= coin.born;
  const gone = time > coin.out;
  return {
    index: coin.index,
    time,
    ground,
    world: { x: ground.x, y: ground.y, z },
    z,
    phase,
    cos: Math.cos(phase),
    born: coin.born,
    started,
    rest: time >= coin.restT,
    gone,
    out: coin.out,
    firstLand: coin.firstLand,
    secondLand: coin.secondLand,
    restT: coin.restT,
    peakZ: coin.peakZ,
    bouncePeakZ: coin.bouncePeakZ,
  };
}

// ---- drawing: the coin sprite --------------------------------------------------------------------

/** One coin, upright in design-canvas space, squashed by its spin phase (upstream drawCoin). */
function drawCoinSprite(ctx, X, Y, phase) {
  const c = Math.cos(phase);
  const sx = Math.abs(c);
  if (sx < 0.28) {
    // edge-on: a thin rim
    for (let dy = -3; dy <= 3; dy += 1) px(ctx, X, Y + dy, Math.abs(dy) === 3 ? GOLD[1] : dy < 0 ? GOLD[6] : GOLD[5]);
    if (sx > 0.12) {
      for (let dy = -2; dy <= 2; dy += 1) px(ctx, X + (c > 0 ? 1 : -1), Y + dy, GOLD[3]);
    }
    return;
  }
  const half = 4 * sx;
  for (let x = Math.floor(X - half); x < Math.ceil(X + half); x += 1) {
    let col = Math.floor((x + 0.5 - X) / sx + 4);
    if (col < 0 || col > 7) continue;
    if (c < 0) col = 7 - col;
    for (let row = 0; row < 8; row += 1) {
      const ch = COIN[row][col];
      if (ch !== ".") px(ctx, x, Y - 4 + row, COIN_PAL[ch]);
    }
  }
}

/** A resting coin: the flat 7x3 sprite on the floor, with a travelling glint. */
function drawFlatCoin(ctx, X, Y, t, coin) {
  for (let row = 0; row < FLAT.length; row += 1) {
    for (let col = 0; col < FLAT[row].length; col += 1) {
      const ch = FLAT[row][col];
      if (ch === ".") continue;
      px(ctx, X - 3 + col, Y - 2 + row, COIN_PAL[ch]);
    }
  }
  glowPx(ctx, X, Y - 1, 6, GOLD[4], 0.25 * clamp((t - (coin.restT ?? 0)) / 0.1));
  const g = ((((t - coin.restT) + coin.glint) % 0.95) + 0.95) % 0.95;
  if (g < 0.2) sparkle(ctx, X - 1, Y - 2, Math.round(3 * Math.sin((g / 0.2) * Math.PI)), WHITE, GOLD[5], 0.4);
}

/** One coin's whole life: flight + landings + rest + the wink-out flash. */
function drawCoin(ctx, project, t, origin, coin) {
  const state = coinStateAt(coin, origin, t);
  if (!state.started) return;
  if (state.gone) {
    // the wink: a last flash, sparkle and ring where the coin was
    const k = (t - coin.out) / WINK_TIME;
    if (k >= 0 && k < 1) {
      const flat = project({ x: state.ground.x, y: state.ground.y, z: 0 });
      const X = Math.round(flat.x);
      const Y = Math.round(flat.y) - 2;
      sparkle(ctx, X, Y, Math.round(5 * (1 - k)), WHITE, GOLD[5], 0.5 * (1 - k));
      ellipseRing(ctx, X, Y, 2 + 5 * ease.outCubic(k), 1 + 2.5 * ease.outCubic(k), GOLD[6], clamp(1.1 - k));
      glowPx(ctx, X, Y, 6, GOLD[5], 0.4 * (1 - k));
    }
    return;
  }
  const p = project(state.world);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  // a landing cue: a little flash and dust puff on every floor hit
  for (const landT of [coin.firstLand, coin.secondLand]) {
    const age = t - landT;
    if (age < 0 || age > 0.16) continue;
    const k = 1 - age / 0.16;
    const groundPx = project({ x: state.ground.x, y: state.ground.y, z: 0 });
    sparkle(ctx, groundPx.x, groundPx.y - 1, age < 0.05 ? 2 : 1, WHITE, GOLD[5], 0.8 * k);
    glowPx(ctx, groundPx.x, groundPx.y, 5, GOLD[4], 0.35 * k);
    px(ctx, groundPx.x - 3 - age * 10, groundPx.y, SMOKE[1], 0.6 * k);
    px(ctx, groundPx.x + 3 + age * 10, groundPx.y, SMOKE[1], 0.6 * k);
  }
  if (state.rest) {
    drawFlatCoin(ctx, X, Y, t, { ...coin, restT: coin.restT });
    return;
  }
  drawCoinSprite(ctx, X, Y, state.phase);
  glowPx(ctx, X, Y, 8, GOLD[4], 0.3);
  if (Math.abs(state.cos) > 0.96) px(ctx, X - 1, Y - 2, WHITE);
}

// ---- drawing: poof / sparkles / floor gleam ------------------------------------------------------

/** The smoke balls of the poof (world-space chest burst with drag + a slight fall). */
export function poofBallsOf(resolveAnchor, seed = defaultSeed) {
  return poofBallsAt(originOf(resolveAnchor), seed);
}

function poofBallsAt(origin, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 10 }, (_, i) => {
    const angle = (i / 10) * TAU + randRange(S, i, 21, -0.25, 0.25);
    const speed = randRange(S, i, 22, 60, 110);
    return {
      index: i,
      start: { x: origin.ground.x + Math.cos(angle) * 2, y: origin.ground.y + Math.sin(angle) * 2, z: origin.z + Math.sin(angle) * 3 },
      vx: Math.cos(angle) * speed * 0.55,
      vy: Math.sin(angle) * speed * 0.3,
      vz: 14 + randRange(S, i, 23, 0, 30),
      radius: randRange(S, i, 24, 5, 7.5),
      life: randRange(S, i, 25, 0.55, 0.85),
    };
  });
}

function poofPosAt(ball, t) {
  const age = Math.max(0, t);
  const stretch = (1 - Math.exp(-2.5 * age)) / 2.5;
  return { x: ball.start.x + ball.vx * stretch, y: ball.start.y + ball.vy * stretch, z: Math.max(0.5, ball.start.z + ball.vz * age - 0.5 * 120 * age * age) };
}

function drawPoof(ctx, project, t, origin, seed) {
  if (t > POOF_LIFE + 0.1) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const hit = project({ x: origin.ground.x, y: origin.ground.y, z: origin.z });
  // the initial pop of light + flare (upstream p.circle + flare)
  if (t < 0.07) {
    const k = t / 0.07;
    ellipseFill(ctx, hit.x, hit.y, 8 + 2 * k, 8 + 2 * k, GOLD[6], 1);
    ellipseFill(ctx, hit.x, hit.y, 6 + 2 * k, 6 + 2 * k, WHITE, 1);
    glowPx(ctx, hit.x, hit.y, 16 + 8 * k, WHITE, 0.5 * (1 - k));
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * TAU + randRange(S, i, 31, -0.2, 0.2);
      const len = (10 - 5 * k) * (i % 2 ? 0.7 : 1);
      linePx(ctx, hit.x + Math.cos(angle) * 3, hit.y + Math.sin(angle) * 3, hit.x + Math.cos(angle) * len, hit.y + Math.sin(angle) * len, i % 2 ? GOLD[6] : WHITE, 1 - k);
    }
  }
  if (t < POOF_LIFE) glowPx(ctx, hit.x, hit.y, 24, GOLD[4], 0.3 * (1 - t / POOF_LIFE));
  for (const ball of poofBallsOf(origin, seed)) {
    const age = t;
    if (age > ball.life) continue;
    const p = project(poofPosAt(ball, t));
    const grow = 0.6 + 0.6 * ease.outCubic(clamp(age / 0.2));
    const fade = clamp(1 - age / ball.life);
    const r = ball.radius * grow * (fade < 0.35 ? fade / 0.35 : 1);
    if (r < 0.8) continue;
    ellipseFill(ctx, p.x + r * 0.15, p.y + r * 0.2, r, r, SMOKE[1], 0.55 * fade);
    ellipseFill(ctx, p.x - r * 0.06, p.y - r * 0.08, r * 0.86, r * 0.86, p.y < hit.y ? SMOKE[2] : SMOKE[1], 0.6 * fade);
    if (p.y < hit.y - 2) ellipseFill(ctx, p.x - r * 0.28, p.y - r * 0.34, r * 0.4, r * 0.4, SMOKE[3], 0.65 * fade);
  }
}

/** Burst sparkles + the coins' wink sparkles + the end-of-life tail shimmer. */
function drawSparkles(ctx, project, t, coins, origin, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const hit = project({ x: origin.ground.x, y: origin.ground.y, z: origin.z });
  // the initial burst of stars out of the poof
  for (let i = 0; i < 8; i += 1) {
    const life = randRange(S, i, 41, 0.3, 0.6);
    if (t > life) continue;
    const angle = randRange(S, i, 42, 0, TAU);
    const speed = randRange(S, i, 43, 50, 120);
    const x = hit.x + Math.cos(angle) * speed * t * 0.6;
    const y = hit.y + Math.sin(angle) * speed * 0.5 * t - 20 * t + 0.5 * 180 * t * t;
    sparkle(ctx, x, y, i % 3 ? 0 : 1, i % 3 ? GOLD[5] : WHITE, GOLD[4], clamp(1 - t / life));
  }
  // each coin's wink sparkles (they leave last, so the one-shot ends on the floor sparkle)
  for (const coin of coins) {
    const age = t - coin.out;
    if (age < 0 || age > 0.55) continue;
    const rest = coinGroundAt(coin, origin, coin.restT);
    const p = project({ x: rest.x, y: rest.y, z: 0 });
    for (let j = 0; j < 5; j += 1) {
      const life = randRange(S, coin.index * 5 + j, 51, 0.3, 0.55);
      if (age > life) continue;
      const angle = randRange(S, coin.index * 5 + j, 52, -Math.PI, 0);
      const speed = randRange(S, coin.index * 5 + j, 53, 25, 60);
      const x = p.x + Math.cos(angle) * speed * age;
      const y = p.y - 2 + Math.sin(angle) * speed * age + 0.5 * 200 * age * age;
      sparkle(ctx, x, y, j ? 0 : 1, j ? GOLD[6] : WHITE, GOLD[5], clamp(1 - age / life));
    }
    // the last coin's wink keeps a faint floor shimmer alive until the very end of the one-shot
    if (coin.index === COIN_COUNT - 1) {
      const tail = clamp(age / 0.55);
      if (tail < 1) glowPx(ctx, p.x, p.y - 1, 7, GOLD[5], 0.28 * (1 - tail));
    }
  }
  // the floor afterglow fade carries the very last frames (one-shot tail)
  if (t > 2.6) {
    const tail = clamp((DURATION - t) / TAIL);
    for (const coin of coins) {
      if (t < coin.out) continue;
      const rest = coinGroundAt(coin, origin, coin.restT);
      const p = project({ x: rest.x, y: rest.y, z: 0 });
      px(ctx, p.x, p.y, GOLD[5], 0.35 * tail);
      px(ctx, p.x - 1, p.y + 1, GOLD[4], 0.25 * tail);
    }
  }
}

/** Warm gleam pools under the resting coins (ground layer, painted before the actors). */
function drawGleam(ctx, project, t, origin, coins) {
  for (const coin of coins) {
    if (t < coin.restT) continue;
    const rest = coinGroundAt(coin, origin, coin.restT);
    const p = project({ x: rest.x, y: rest.y, z: 0 });
    const k = clamp((t - coin.restT) / 0.1) * clamp((coin.out + WINK_TIME - t) / 0.3);
    if (k <= 0.02) continue;
    glowPx(ctx, p.x, p.y - 1, 7, GOLD[4], 0.18 * k);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the one-shot is empty from its duration on, by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const origin = originOf(resolveAnchor);
  const coins = coinsOf(resolveAnchor, seed);
  const originGround = { x: origin.ground.x, y: origin.ground.y };
  const items = [
    {
      id: "coin-drop-gleam",
      layer: "ground",
      groundPoint: { ...originGround },
      draw(ctx, project) {
        drawGleam(ctx, project, time, origin, coins);
      },
    },
    {
      id: "coin-drop-poof",
      layer: "world",
      groundPoint: { ...originGround },
      draw(ctx, project) {
        drawPoof(ctx, project, time, origin, seed);
      },
    },
  ];
  // one world item per coin, each sorted by its *current* ground point (near coins in front of far ones)
  for (const coin of coins) {
    if (time < coin.born) continue;
    if (time > coin.out + WINK_TIME) continue;
    const state = coinStateAt(coin, origin, time);
    items.push({
      id: `coin-drop-coin-${coin.index}`,
      layer: "world",
      groundPoint: { ...state.ground },
      coinIndex: coin.index,
      coinZ: state.z,
      draw(ctx, project) {
        drawCoin(ctx, project, time, origin, coin);
      },
    });
  }
  items.push({
    id: "coin-drop-sparkles",
    layer: "world",
    groundPoint: { ...originGround },
    draw(ctx, project) {
      drawSparkles(ctx, project, time, coins, origin, seed);
    },
  });
  return items;
}

/** Side-view original player (vendored pixelfx spawn/coin-drop, MIT) for the horizontal reference canvas. */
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

// ---- test/telemetry hooks (not part of the sample interface) -------------------------------------

/** Ordered fills of one coin item at time t (needs the host projection). */
function paintCoinAt(t, index, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const resolveAnchor = options.resolveAnchor;
  const origin = originOf(resolveAnchor);
  const coins = coinsOf(resolveAnchor, sanitizeSeed(options.seed, defaultSeed));
  const coin = coins[index];
  const recorder = recorderCtx();
  drawCoin(recorder, projectFn(project), time, origin, coin);
  return { coin, state: coinStateAt(coin, origin, time), calls: recorder.calls.filter((call) => call.w > 0 && call.h > 0) };
}

/** Ordered fills of just the spinning coin sprite (no glow/landing cue), for the edge-on/face-on checks. */
function paintCoinSpriteAt(t, index, options = {}, project) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const origin = originOf(options.resolveAnchor);
  const coins = coinsOf(options.resolveAnchor, sanitizeSeed(options.seed, defaultSeed));
  const coin = coins[index];
  const state = coinStateAt(coin, origin, time);
  const recorder = recorderCtx();
  if (state.started && !state.gone && !state.rest) {
    const p = projectFn(project)(state.world);
    drawCoinSprite(recorder, Math.round(p.x), Math.round(p.y), state.phase);
  }
  return { coin, state, calls: recorder.calls };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    hitTime: HIT_T,
    hitZ: HIT_Z,
    gravity: G,
    restitution: RESTITUTION,
    drag: DRAG,
    outBase: OUT_BASE,
    outStep: OUT_STEP,
    winkTime: WINK_TIME,
    poofLife: POOF_LIFE,
    tail: TAIL,
    coins: COIN_COUNT,
  }),
  originOf,
  coinsOf,
  coinZAt,
  coinGroundAt,
  coinStateAt,
  poofBallsOf,
  paintCoinAt,
  paintCoinSpriteAt,
  palette: GOLD,
  smoke: SMOKE,
  coinSprite: COIN,
  flatSprite: FLAT,
});

function recorderCtx() {
  const calls = [];
  let fillStyle = "#000000";
  let globalAlpha = 1;
  return {
    calls,
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(value) {
      fillStyle = String(value);
    },
    get globalAlpha() {
      return globalAlpha;
    },
    set globalAlpha(value) {
      globalAlpha = Number.isFinite(value) ? value : 1;
    },
    set globalCompositeOperation(_value) {},
    fillRect(x, y, w, h) {
      calls.push({ x, y, w, h, color: fillStyle, alpha: globalAlpha });
    },
  };
}

function projectFn(project) {
  return typeof project === "function" ? project : ({ x, y, z = 0 }) => ({ x: 160 + x, y: 112 + y * 0.55 - z * 0.85 });
}