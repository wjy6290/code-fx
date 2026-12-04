// Sample — pixelfx shadow/grasping-hands, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/shadow/grasping-hands.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a dark pool tears open on the floor with a splash, four
// shadow arms burst up out of it, clench their hands into claws, strain for a while, then are dragged back under
// with the fingers clawing at the air while the pool closes.
//
// Oblique rebuild:
//   * the pool is committed to the caster's `feet@0` ground point (fixed-time anchor query), so jumping to any t
//     rebuilds exactly the same pool and arm layout; the arms are planted at fixed world (x, y) offsets around it;
//   * each arm is a real z column: it emerges from z = 0 at its own ground point (`handRise`-style world-height rows
//     plus a locally drawn hooked claw), rises with an outBack overshoot, clenches, strains and sinks back — the
//     height envelope is a closed-form function of time, never integrated;
//   * the two far arms are handed to `{ actor: "caster", relativeOrder: -1 }` and the two near arms to
//     `{ actor: "caster", relativeOrder: +1 }`, so the shadow arms really wrap around the character sprite;
//   * the splash droplets are ballistic world-space bodies that land with z exactly 0 and leave a splash spot; the
//     ripples are world-plane rings on the dark pool (projected circles, never a screen ellipse);
//   * one-shot identity preserved: 3.1 s, empty at/after the duration, the last wisp of the closing pool keeps the
//     tail readable.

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
  groundPuddle,
  groundRing,
  hotFirst,
  linePx,
  makeR,
  noiseFor,
  novaOrigin,
  projectWorld,
  px,
  rand,
  randRange,
  ringPx,
  sanitizeSeed,
  smooth,
  smokePuff,
  sparkle,
  style,
  tabulate,
  worldItem,
  xScaleOf,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/shadow/grasping-hands.js";

export const id = "grasping-hands";
export const name = "暗影抓攫之手";
export const referenceEffectId = "pixelfx:shadow/grasping-hands";
export const duration = 3.1;
export const loop = false;
export const defaultSeed = 5;
export const description =
  "施法者脚下撕开暗影之池并溅起墨滴 → 四只暗影手臂从 z=0 破地而出（前后两层分别绕到角色身后/身前）→ 0.66s 前后手爪依次收紧成爪、紧绷颤抖 → 1.45s 起被拖回池中，池面合拢、涟漪与墨斑收尾。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "暗池撕开" },
  { t: 0.3, label: "首臂破地 / 墨滴飞溅" },
  { t: 0.5, label: "四臂升起" },
  { t: 0.7, label: "手爪收紧（clench）" },
  { t: 1.2, label: "紧绷颤抖" },
  { t: 1.8, label: "被拖回池中" },
  { t: 2.5, label: "暗池合拢 / 墨斑" },
]);

// ---- timeline (seconds; mirrors upstream grasping-hands.js) ---------------------------------------
const OPEN = 0.3; // the pool tears open
const SHUT = 2.4; // ...and closes from here over 0.45 s
const CLOSE = 0.45;
const RISE = 0.22; // one arm's rise time
const SINK = 0.34; // one arm's sink time
const CLENCH = 0.36; // clench after an arm's own burst time
const DURATION = 3.1;
const RX = 36; // pool radius in world units (upstream RX = 42 design px, remapped to the 320x180 camera)

const VOID = fitPalette(PAL.shadow, 8); // index 0 = void black, 7 = pale lilac
const HOT = hotFirst(VOID);
const N = noiseFor(DURATION);

/** The AoE origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** Pool radius at time t (open outCubic, close inCubic). */
export function poolRadius(t) {
  const open = ease.outCubic(clamp(t / OPEN));
  const close = ease.inCubic(clamp((t - SHUT) / CLOSE));
  return RX * open * (1 - close);
}

/**
 * The four arms: two far (smaller ground y, drawn behind the caster) and two near. Each has its own burst time
 * `t0`, its own drag-down time `td`, its full height and its sideways lean.
 */
export function armsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  // [dx, dy, back]; elbows bend towards the middle (upstream LAY)
  const layout = [
    [-16, -5, true],
    [14, -5, true],
    [-25, 6, false],
    [22, 6, false],
  ];
  return layout.map(([dx, dy, back], i) => ({
    i,
    dx: dx + randRange(S, i, 1, -2, 2),
    dy: dy + randRange(S, i, 2, -1, 1),
    back,
    h: (back ? 40 : 34) * randRange(S, i, 3, 0.9, 1.1),
    lean: (dx < 0 ? 1 : -1) * randRange(S, i, 4, 0.1, 0.28),
    t0: 0.3 + [1, 3, 0, 2][i] * 0.06 + randRange(S, i, 5, 0, 0.03),
    td: 1.45 + [2, 0, 3, 1][i] * 0.09 + randRange(S, i, 6, 0, 0.05),
    ph: randRange(S, i, 7, 0, TAU),
    tall: randRange(S, i, 8, 0.6, 1),
  }));
}

/** 0 before the arm's burst time, 1 once fully risen, 0 again after it is dragged under. */
export function riseAt(arm, t) {
  if (t < arm.t0) return 0;
  const up = ease.outBack(clamp((t - arm.t0) / RISE), 1.6);
  const down = 1 - ease.inQuad(clamp((t - arm.td) / SINK));
  return clamp(up * down, 0, 1.06);
}

/** Current arm height in world units; 0 when the arm is not out. */
export function heightAt(arm, t) {
  return arm.h * riseAt(arm, t);
}

/** Claw clench amount 0 (open) .. 1 (fist): it snaps shut CLENCH seconds after the arm bursts, then splays. */
export function gripAt(arm, t) {
  const shut = ease.outBack(clamp((t - arm.t0 - 0.3) / 0.12), 2.2);
  const splay = smooth(arm.td, arm.td + 0.12, t);
  return clamp(shut * (1 - splay) - 0.35 * splay, 0, 1);
}

/** The world ground point an arm bursts out of. */
export function armBase(origin, arm) {
  return { x: origin.x + arm.dx, y: origin.y + arm.dy, z: 0 };
}

/** Splash drops thrown out when an arm bursts (closed-form ballistic bodies). */
export function splashOf(origin, arms, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const drops = [];
  for (const arm of arms) {
    const base = armBase(origin, arm);
    for (let k = 0; k < 9; k += 1) {
      const key = arm.i * 13 + k;
      const a = rand(S, key, 21) * TAU;
      const sp = randRange(S, key, 22, 16, 52);
      const body = ballistic(arm.t0 + rand(S, key, 23) * 0.02, {
        x0: base.x + randRange(S, key, 24, -1.5, 1.5),
        y0: base.y + randRange(S, key, 25, -1, 1),
        z0: 0.4,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.7,
        vz: randRange(S, key, 26, 40, 95),
        g: 420,
      });
      drops.push({ key, arm: arm.i, body, life: randRange(S, key, 27, 0.5, 0.9), size: rand(S, key, 28) > 0.6 ? 2 : 1 });
    }
  }
  return drops;
}

/** Ripples: one per burst, plus a slow breathing set while the pool is open. */
export function ripplesOf(origin, arms, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = arms.map((arm) => ({ x: arm.dx, y: arm.dy, t0: arm.t0, life: 0.7, w: 1 }));
  for (let i = 0; i < 7; i += 1) {
    const a = rand(S, i, 31) * TAU;
    const d = randRange(S, i, 32, 4, 22);
    out.push({ x: Math.cos(a) * d, y: Math.sin(a) * d * 0.8, t0: 0.4 + rand(S, i, 33) * (SHUT - 0.6), life: 0.6, w: 0.5 });
  }
  return out;
}

/** Motes and dark breath rising off the pool while it is open. */
export function motesOf(origin, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 26, 41, (r, i) => ({
    i,
    a: r.range(0, TAU),
    d: r.range(2, 26),
    born: r.range(0.32, SHUT - 0.2),
    life: r.range(0.5, 0.95),
    rise: r.range(26, 68),
    col: VOID[r.range(0, 1) < 0.5 ? 6 : 5],
  }));
}

// ---- drawing --------------------------------------------------------------------------------------

/** The dark pool: an irregular void patch with a violet lip, ripples, and the splash spots of landing drops. */
function drawPool(ctx, project, t, origin, seed, drops) {
  const r = poolRadius(t);
  const S = sanitizeSeed(seed, defaultSeed);
  if (r <= 1) {
    // the first frame: the darkness is already gathering under the feet
    const k = clamp(t / OPEN);
    const p = projectWorld(project, origin);
    glowPx(ctx, p.x, p.y, 5 + 9 * k, VOID[3], 0.18 + 0.28 * k);
    groundDisc(ctx, project, origin, 2 + 4 * k, { step: 2, alphaAt: (u) => 0.4 * (1 - u), colorAt: () => VOID[1] });
  }
  if (r > 1) {
    groundPuddle(ctx, project, origin, r, VOID, {
      phase: (t / DURATION) % 1,
      alpha: 0.9,
      seed,
      bubbles: 4,
      t,
      thin: 0.7,
    });
    groundRing(ctx, project, origin, { radius: r, color: VOID[3], alpha: 0.6, segments: 44 });
    groundRing(ctx, project, origin, { radius: r * 0.72, color: VOID[2], alpha: 0.45, segments: 36 });
    // violet light from inside the pool (a projected wash, not a screen glow)
    groundDisc(ctx, project, origin, r * 0.8, {
      step: 4,
      alphaAt: (u) => 0.16 * (1 - u),
      colorAt: () => VOID[4],
    });
    // ripples running out from each burst
    for (const ripple of ripplesOf(origin, armsOf(seed), seed)) {
      const age = t - ripple.t0;
      if (age < 0 || age > ripple.life) continue;
      const rr = 2 + age * 46 * ripple.w;
      if (rr > r * 1.05) continue;
      groundRing(ctx, project, { x: origin.x + ripple.x, y: origin.y + ripple.y }, {
        radius: rr,
        color: age < ripple.life * 0.5 ? VOID[4] : VOID[3],
        alpha: 0.55 * (1 - age / ripple.life),
        segments: 20,
      });
    }
  }
  // splash spots where the drops land: a dark ring etched round the pool
  for (const drop of drops) {
    if (t < drop.body.landT) continue;
    const age = t - drop.body.landT;
    const k = 1 - smooth(1.0, 1.8, age);
    if (k <= 0.02) continue;
    const rest = drop.body.groundAt(t);
    const wp = projectWorld(project, { x: rest.x, y: rest.y, z: 0.3 });
    px(ctx, wp.x, wp.y, age < 0.15 ? VOID[6] : VOID[1], k);
    if (drop.size > 1) px(ctx, wp.x + 1, wp.y, VOID[2], k * 0.8);
    if (age < 0.5) glowPx(ctx, wp.x, wp.y, 4, VOID[4], 0.3 * (1 - age / 0.5));
  }
  // closing pool: the last violet wisps
  if (t > SHUT + CLOSE * 0.5) {
    const tail = 0.14 + 0.86 * clamp((DURATION - t) / 0.5);
    if (tail > 0.02) {
      const p = projectWorld(project, origin);
      glowPx(ctx, p.x, p.y, 10 + 8 * (1 - tail), VOID[2], 0.18 * tail);
      for (let i = 0; i < 5; i += 1) {
        const a = rand(S, i, 51) * TAU;
        const d = randRange(S, i, 52, 2, 10);
        const wp = projectWorld(project, { x: origin.x + Math.cos(a) * d, y: origin.y + Math.sin(a) * d * 0.8, z: 1 + randRange(S, i, 53, 0, 4) * (1.05 - tail) });
        px(ctx, wp.x, wp.y, VOID[3], 0.4 * tail);
      }
    }
  }
}

/**
 * One shadow arm: world-height rows from the ground base up to `height`, plus a hooked four-finger claw on top.
 * The claw curls inward with `grip` (0 open .. 1 fist) and flexes with the phase.
 */
function drawArm(ctx, project, t, origin, arm, grip, seed) {
  const h = heightAt(arm, t);
  if (h < 0.6) return;
  const base = armBase(origin, arm);
  const xScale = xScaleOf(project);
  const flex = Math.sin(t * 3.4 + arm.ph) * 0.5 + 0.5;
  const sway = Math.sin(t * 1.9 + arm.ph) * 0.8;
  const rows = Math.max(3, Math.round(h / 1.2));
  for (let r = 0; r <= rows; r += 1) {
    const u = r / rows;
    const x = base.x + arm.lean * u * u * 3 + sway * u * 0.6;
    const p = projectWorld(project, { x, y: base.y, z: h * u });
    const wide = (arm.back ? 1.6 : 1.9) * (1 - u * 0.25);
    const lit = u > 0.82 ? VOID[6] : u > 0.55 ? VOID[4] : VOID[2];
    style(ctx, lit, 1);
    ctx.fillRect(Math.round(p.x - wide * xScale), Math.round(p.y), Math.max(1, Math.round(wide * 2 * xScale)), 1);
    // a lit rim down the side that faces the pool's glow
    px(ctx, p.x - wide * xScale - 1, p.y, u > 0.35 ? VOID[5] : VOID[3], 0.85);
    if (u > 0.6) px(ctx, p.x + wide * xScale + 1, p.y, VOID[3], 0.7);
  }
  // where it breaks the surface: a lit collar of ink
  const surf = projectWorld(project, { x: base.x, y: base.y, z: 0.4 });
  linePx(ctx, surf.x - 5, surf.y, surf.x + 5, surf.y, VOID[5], 0.9);
  px(ctx, surf.x - 6, surf.y + 1, VOID[3], 0.8);
  px(ctx, surf.x + 6, surf.y + 1, VOID[3], 0.8);
  // the hand / claw at the tip
  const tip = projectWorld(project, { x: base.x + arm.lean * 3 + sway * 0.6, y: base.y, z: h });
  const dir = arm.lean >= 0 ? 1 : -1;
  // palm: a pale-violet knuckle so the claw reads against the dark pool
  disc(ctx, tip.x, tip.y - 2, 2.8, VOID[2], 0.95);
  disc(ctx, tip.x - dir * 0.5, tip.y - 3, 1.8, VOID[4], 0.95);
  px(ctx, tip.x - dir, tip.y - 4, VOID[6], 0.9);
  px(ctx, tip.x + dir, tip.y - 1, VOID[1], 0.9);
  // four fingers + a thumb; the curl follows grip, the tips are pale claws
  const fingers = 4;
  for (let f = 0; f < fingers; f += 1) {
    const spread = (f - (fingers - 1) / 2) * 2.1;
    const curl = grip * 3.1 * flex + 0.4;
    const x0 = tip.x + spread * 0.8;
    const y0 = tip.y - 3;
    const x1 = x0 + dir * (1.2 + grip * 1.2) + spread * 0.25;
    const y1 = y0 - 2.4 - curl * 0.7;
    const x2 = x1 + dir * (1.4 + grip * 1.6);
    const y2 = y1 + curl * 1.15 - 0.6;
    linePx(ctx, x0, y0, x1, y1, VOID[1], 0.95);
    linePx(ctx, x0, y0 + 1, x1, y1 + 1, VOID[3], 0.8);
    linePx(ctx, x1, y1, x2, y2, VOID[5], 0.9);
    linePx(ctx, x1 + dir, y1, x2 + dir, y2, VOID[3], 0.75);
    px(ctx, x2, y2, VOID[7], 0.95);
    px(ctx, x2 + dir, y2 - 1, VOID[6], 0.8);
  }
  const thumbX = tip.x - dir * 3.4;
  linePx(ctx, thumbX, tip.y - 2, thumbX - dir * 0.8, tip.y - 5 + grip * 1.4, VOID[1], 0.9);
  linePx(ctx, thumbX + 1, tip.y - 2, thumbX - dir * 0.8 + 1, tip.y - 5 + grip * 1.4, VOID[2], 0.8);
  px(ctx, thumbX - dir * 0.8, tip.y - 5 + grip * 1.4, VOID[6], 0.85);
  // clench snap: a small hard ring of light at the fist
  const snapAge = t - arm.t0 - CLENCH;
  if (snapAge >= 0 && snapAge < 0.18) {
    const k = 1 - snapAge / 0.18;
    ringPx(ctx, tip.x, tip.y - 3, 2 + 4 * (1 - k), VOID[6], 0.7 * k);
    glowPx(ctx, tip.x, tip.y - 3, 7, VOID[4], 0.3 * k);
  }
  // strain shiver while it holds
  if (t > arm.t0 + 0.5 && t < arm.td && Math.sin(t * 47 + arm.ph) > 0.7) {
    px(ctx, tip.x + arm.ph * 2, tip.y - 6, VOID[6], 0.7);
  }
  glowPx(ctx, tip.x, tip.y - 2, 5, VOID[4], 0.16);
  void seed;
}

/** Splash droplets (real z, land at z = 0) + dark breath puffs + rising motes over the pool. */
function drawAir(ctx, project, t, origin, drops, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const drop of drops) {
    const age = t - drop.body.born;
    if (age < 0 || age > drop.life) continue;
    const z = drop.body.zAt(t);
    const pos = drop.body.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.2, z) });
    if (z > 0.3) {
      const prev = drop.body.prevAt(t, 0.03);
      const q = projectWorld(project, prev);
      linePx(ctx, q.x, q.y, p.x, p.y, VOID[3], 0.55);
      px(ctx, p.x, p.y, VOID[6], 0.9);
    } else {
      px(ctx, p.x, p.y, VOID[2], 0.7);
    }
  }
  // dark breath puffs hanging over the pool
  for (let i = 0; i < 14; i += 1) {
    const born = 0.36 + rand(S, i, 61) * (SHUT - 0.7);
    const life = randRange(S, i, 62, 0.6, 0.9);
    const age = t - born;
    if (age < 0 || age > life) continue;
    const u = age / life;
    const a = rand(S, i, 63) * TAU;
    const d = randRange(S, i, 64, 3, poolRadius(t) * 0.8);
    const wp = { x: origin.x + Math.cos(a) * d, y: origin.y + Math.sin(a) * d * 0.8, z: 1 + age * randRange(S, i, 65, 10, 24) };
    smokePuff(ctx, project, wp, 1 - u, randRange(S, i, 66, 2.4, 4.2), VOID.slice(1, 5), { aMul: 0.8 });
  }
  // motes climbing out of the pool
  for (const mote of motesOf(origin, seed)) {
    const age = t - mote.born;
    if (age < 0 || age > mote.life) continue;
    const u = age / mote.life;
    const a = mote.a + u * 1.6;
    const d = mote.d * (1 - u * 0.25);
    const wp = { x: origin.x + Math.cos(a) * d, y: origin.y + Math.sin(a) * d * 0.8, z: 1 + mote.rise * u };
    const p = projectWorld(project, wp);
    px(ctx, p.x, p.y, mote.col, Math.sin(Math.PI * u) * 0.9);
    if (u < 0.5) glowPx(ctx, p.x, p.y, 3, VOID[4], 0.16 * (1 - u));
  }
  // violet haze over the pool while the arms hold
  const hold = smooth(0.42, 0.8, t) * (1 - smooth(SHUT, SHUT + 0.5, t));
  if (hold > 0.02) {
    const p = projectWorld(project, origin);
    glowPx(ctx, p.x, p.y - 2, 22, VOID[4], 0.16 * hold);
  }
  // hero frames: a white-violet flash at each burst point
  for (const arm of armsOf(seed)) {
    const age = t - arm.t0;
    if (age < 0 || age > 0.16) continue;
    const k = 1 - age / 0.16;
    const base = armBase(origin, arm);
    const p = projectWorld(project, { x: base.x, y: base.y, z: 2 });
    glowPx(ctx, p.x, p.y, 12, VOID[4], 0.4 * k);
    sparkle(ctx, p.x, p.y, Math.round(2 + 3 * k), VOID[6], VOID[5], 0.8 * k);
    px(ctx, p.x, p.y, "#ffffff", k);
  }
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const origin = originOf(options.resolveAnchor);
  const groundPoint = { x: origin.x, y: origin.y };
  const arms = armsOf(seed);
  const drops = splashOf(origin, arms, seed);
  const items = [];

  // ---- ground layer: the dark pool, ripples, splash spots -------------------------------------------
  items.push(groundItem("grasping-hands-pool", groundPoint, (ctx, project) => drawPool(ctx, project, time, origin, seed, drops)));

  // ---- world layer: the arms, split into the caster's back / front slots ----------------------------
  const back = arms.filter((arm) => arm.back);
  const front = arms.filter((arm) => !arm.back);
  items.push(
    worldItem(
      "grasping-hands-arms-back",
      groundPoint,
      (ctx, project) => {
        for (const arm of back) drawArm(ctx, project, time, origin, arm, gripAt(arm, time), seed);
        drawAir(ctx, project, time, origin, drops, seed);
      },
      { actor: "caster", relativeOrder: -1 },
    ),
  );
  items.push(
    worldItem(
      "grasping-hands-arms-front",
      groundPoint,
      (ctx, project) => {
        for (const arm of front) drawArm(ctx, project, time, origin, arm, gripAt(arm, time), seed);
      },
      { actor: "caster", relativeOrder: 1 },
    ),
  );
  return items;
}

/** Side-view original player (vendored pixelfx grasping-hands, MIT) for the horizontal reference canvas. */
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
    open: OPEN,
    shut: SHUT,
    close: CLOSE,
    rise: RISE,
    sink: SINK,
    clench: CLENCH,
    duration: DURATION,
    poolRadius: RX,
  }),
  originOf,
  poolRadius,
  armsOf,
  riseAt,
  heightAt,
  gripAt,
  armBase,
  splashOf,
  ripplesOf,
  motesOf,
  palettes: Object.freeze({ void: VOID, hot: HOT }),
  /** Every arm's ground base point at any time (x/y offsets from the committed feet@0 anchor). */
  basePoints(resolveAnchor) {
    const origin = originOf(resolveAnchor);
    return armsOf(defaultSeed).map((arm) => ({ arm: arm.i, back: arm.back, ...armBase(origin, arm) }));
  },
});