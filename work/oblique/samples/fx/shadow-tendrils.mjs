// Sample — pixelfx shadow/shadow-tendrils, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/shadow/shadow-tendrils.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a dark pool opens on the floor, seven tentacles with lit
// rims and hooked tips lash up out of it one after another with a splash, writhe, then sink back as the pool closes
// and the last ink splats dry on the floor.
//
// Oblique rebuild:
//   * the pool is committed to the caster's `feet@0` ground point; every tentacle is planted at its own fixed
//     world ground point (two rows of four/three, the far row taller and dimmer), so the host depth-sorts the
//     tentacles around the character sprite by their real ground contact points;
//   * a tentacle is a projected world-space polyline rising in real z (`tendrilRise`) with a locally drawn hooked
//     tip; its height follows a closed-form outBack rise / inOutCubic sink envelope, so any seek rebuilds the same
//     pose and the tentacles leave the floor exactly at their own sink times;
//   * the splash droplets are ballistic world-space bodies that land with z exactly 0 and leave ink splats; ripples
//     are projected ground rings on the dark pool;
//   * one-shot identity preserved: 3.2 s, empty at/after the duration, the drying ink and the closing pool keep the
//     tail readable.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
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
  tendrilRise,
  worldItem,
  xScaleOf,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/shadow/shadow-tendrils.js";

export const id = "shadow-tendrils";
export const name = "暗影触须";
export const referenceEffectId = "pixelfx:shadow/shadow-tendrils";
export const duration = 3.2;
export const loop = false;
export const defaultSeed = 3;
export const description =
  "施法者脚下裂开暗影之池 → 七根带亮边与钩状尖端的触须依次破地抽出、扭动、鞭甩 → 1.5s 起依次被拖回池中 → 池面合拢，墨滴溅斑与余辉收尾；触须按真实地面点参与深度排序。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "暗池裂开" },
  { t: 0.35, label: "首批触须抽出" },
  { t: 0.7, label: "七须齐立 / 扭动" },
  { t: 1.2, label: "鞭甩" },
  { t: 1.6, label: "开始沉回" },
  { t: 2.2, label: "末须没入" },
  { t: 2.8, label: "暗池合拢 / 墨斑" },
]);

// ---- timeline (seconds; mirrors upstream shadow-tendrils.js) --------------------------------------
const OPEN = 0.34; // the pool opens
const SHUT = 2.5; // ...and closes from here over 0.45 s
const CLOSE = 0.45;
const RISE = 0.2; // one tentacle's rise time
const SINK = 0.5; // one tentacle's sink time
const DURATION = 3.2;
const RX = 34; // pool radius in world units (upstream RX = 40 design px remapped)

const VOID = fitPalette(PAL.shadow, 8);
const HOT = hotFirst(VOID);
const DIM = [VOID[0], VOID[0], VOID[1], VOID[1], VOID[3], VOID[4], VOID[5], VOID[6]];
const N = noiseFor(DURATION);

/** The AoE origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** Pool radius at time t (open outCubic, close inCubic). */
export function poolRadius(t) {
  return RX * ease.outCubic(clamp(t / OPEN)) * (1 - ease.inCubic(clamp((t - SHUT) / CLOSE)));
}

/**
 * The seven tentacles: two rows, the far row (smaller ground y) taller and dimmer, hooks curling mostly inward.
 * `t0` is its burst time, `t1` the moment it starts sinking; the sink takes SINK seconds.
 */
export function tendrilsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  // [dx, side]; side < 0 = far row (behind the caster on screen)
  const rows = [
    [-22, -1],
    [-8, -1],
    [7, -1],
    [21, -1],
    [-28, 1],
    [-1, 1],
    [27, 1],
  ];
  const order = [3, 0, 5, 2, 4, 1, 6];
  const last = [1, 5, 0, 6, 3, 2, 4];
  return rows.map(([dx, side], i) => {
    const back = side < 0;
    const sx = Math.sign(dx) || 1;
    return {
      i,
      back,
      dx: dx * 0.88 + randRange(S, i, 1, -2, 2),
      dy: side < 0 ? -4 : 4,
      h: (back ? 52 : 40) * randRange(S, i, 2, 0.9, 1.1),
      width: back ? 3.4 : 4.2,
      lean: sx * (0.1 + Math.abs(dx) / 140) + randRange(S, i, 3, -0.06, 0.06),
      t0: 0.3 + order[i] * 0.045 + randRange(S, i, 4, 0, 0.03),
      t1: 1.5 + last[i] * 0.1 + randRange(S, i, 5, 0, 0.05),
      ph: randRange(S, i, 6, 0, TAU),
      hookDir: rand(S, i, 7) > 0.25 ? -sx : sx,
    };
  });
}

/** The world ground point a tentacle breaks out of. */
export function baseOf(origin, tendril) {
  return { x: origin.x + tendril.dx, y: origin.y + tendril.dy, z: 0 };
}

/** Rise envelope 0..1: outBack overshoot, lifted a little while sinking, then down. */
export function riseAt(tendril, t) {
  if (t < tendril.t0) return 0;
  const up = ease.outBack(clamp((t - tendril.t0) / RISE), 1.8);
  const lift = 1 + 0.07 * Math.sin(Math.PI * clamp((t - tendril.t1) / (SINK * 0.3)));
  const down = 1 - ease.inOutCubic(clamp((t - tendril.t1) / SINK));
  return clamp(up * lift * down, 0, 1.08);
}

/** Current tentacle height (world units); 0 when it is under the floor. */
export function heightAt(tendril, t) {
  return tendril.h * riseAt(tendril, t);
}

/** Ink splash droplets thrown up when a tentacle bursts (closed-form ballistic bodies). */
export function splashOf(origin, tendrils, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const drops = [];
  for (const tendril of tendrils) {
    const base = baseOf(origin, tendril);
    for (let k = 0; k < 7; k += 1) {
      const key = tendril.i * 11 + k;
      const a = rand(S, key, 21) * TAU;
      const sp = randRange(S, key, 22, 14, 48);
      const body = ballistic(tendril.t0 + rand(S, key, 23) * 0.02, {
        x0: base.x + randRange(S, key, 24, -1.2, 1.2),
        y0: base.y + randRange(S, key, 25, -0.8, 0.8),
        z0: 0.4,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.6,
        vz: randRange(S, key, 26, 46, 105),
        g: 420,
      });
      drops.push({ key, tendril: tendril.i, body, life: randRange(S, key, 27, 0.55, 0.95), size: rand(S, key, 28) > 0.6 ? 2 : 1 });
    }
  }
  return drops;
}

/** Ripples: one per burst plus a slow breathing set while the pool is open. */
export function ripplesOf(origin, tendrils, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = tendrils.map((tendril) => ({ x: tendril.dx, y: tendril.dy, t0: tendril.t0, life: 0.7, w: 1 }));
  for (let i = 0; i < 6; i += 1) {
    const a = rand(S, i, 31) * TAU;
    const d = randRange(S, i, 32, 3, 20);
    out.push({ x: Math.cos(a) * d, y: Math.sin(a) * d * 0.8, t0: 0.4 + rand(S, i, 33) * (SHUT - 0.7), life: 0.6, w: 0.5 });
  }
  return out;
}

/** Motes / violet haze rising off the open pool. */
export function motesOf(origin, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 24, 41, (r, i) => ({
    i,
    a: r.range(0, TAU),
    d: r.range(2, 24),
    born: r.range(0.36, SHUT - 0.2),
    life: r.range(0.5, 1),
    rise: r.range(28, 74),
    col: VOID[r.range(0, 1) < 0.5 ? 6 : 5],
  }));
}

// ---- drawing --------------------------------------------------------------------------------------

/** The dark pool + its ripples + the drying ink splats. */
function drawPool(ctx, project, t, origin, tendrils, drops, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const r = poolRadius(t);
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
      alpha: 0.92,
      seed,
      bubbles: 5,
      t,
      thin: 0.72,
    });
    groundRing(ctx, project, origin, { radius: r, color: VOID[3], alpha: 0.6, segments: 44 });
    groundRing(ctx, project, origin, { radius: r * 0.74, color: VOID[2], alpha: 0.45, segments: 36 });
    groundDisc(ctx, project, origin, r * 0.82, {
      step: 4,
      alphaAt: (u) => 0.17 * (1 - u),
      colorAt: () => VOID[4],
    });
    for (const ripple of ripplesOf(origin, tendrils, seed)) {
      const age = t - ripple.t0;
      if (age < 0 || age > ripple.life) continue;
      const rr = 2 + age * 46 * ripple.w;
      if (rr > r * 1.1) continue;
      groundRing(ctx, project, { x: origin.x + ripple.x, y: origin.y + ripple.y }, {
        radius: rr,
        color: age < ripple.life * 0.5 ? VOID[4] : VOID[3],
        alpha: 0.55 * (1 - age / ripple.life),
        segments: 20,
      });
    }
  }
  // where ink drops land: dark splats that dry out
  for (const drop of drops) {
    if (t < drop.body.landT) continue;
    const age = t - drop.body.landT;
    const k = 1 - smooth(1.1, 1.9, age);
    if (k <= 0.02) continue;
    const rest = drop.body.groundAt(t);
    const wp = projectWorld(project, { x: rest.x, y: rest.y, z: 0.3 });
    px(ctx, wp.x, wp.y, age < 0.15 ? VOID[6] : VOID[1], k);
    if (drop.size > 1) {
      px(ctx, wp.x + 1, wp.y, VOID[2], k * 0.8);
      px(ctx, wp.x, wp.y - 1, VOID[3], k * 0.7);
    }
    if (age < 0.5) glowPx(ctx, wp.x, wp.y, 4, VOID[4], 0.28 * (1 - age / 0.5));
  }
  // closing pool: the last violet wisps
  if (t > SHUT + CLOSE * 0.4) {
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

/** A hooked tip curling off the top of a tentacle (world-anchored, real z). */
function drawHook(ctx, project, t, origin, tendril, height, seed) {
  const sway = Math.sin(t * 2.1 + tendril.ph) * (height * 0.05);
  const tip = { x: baseOf(origin, tendril).x + tendril.lean * height * 0.35 + sway, y: baseOf(origin, tendril).y, z: height };
  const dir = tendril.hookDir;
  let prev = projectWorld(project, tip);
  const pts = [prev];
  for (let k = 1; k <= 4; k += 1) {
    const ang = (k / 4) * Math.PI * 0.75;
    const q = projectWorld(project, {
      x: tip.x + dir * Math.cos(ang) * (2.4 + k * 0.6),
      y: tip.y,
      z: height - Math.sin(ang) * (1.6 + k * 0.5),
    });
    linePx(ctx, prev.x, prev.y, q.x, q.y, VOID[3], 0.95);
    px(ctx, q.x, q.y, k < 3 ? VOID[5] : VOID[6], 0.9);
    prev = q;
    pts.push(q);
  }
  // suckers inside the hook and a bright tip
  for (let k = 0; k < 3; k += 1) {
    const q = projectWorld(project, {
      x: tip.x + dir * (1.6 + k * 1.2),
      y: tip.y,
      z: height - 1.2 - k * 0.9,
    });
    px(ctx, q.x, q.y, VOID[5], 0.8);
  }
  px(ctx, pts[pts.length - 1].x, pts[pts.length - 1].y, VOID[7], 1);
  sparkle(ctx, pts[pts.length - 1].x, pts[pts.length - 1].y, 1, VOID[7], VOID[5], 0.55);
  glowPx(ctx, pts[0].x, pts[0].y, 6, VOID[4], 0.25);
  void seed;
}

/** One tentacle: the world-height tendril body plus its hooked tip. */
function drawTendril(ctx, project, t, origin, tendril, seed) {
  const h = heightAt(tendril, t);
  if (h < 0.8) {
    return;
  }
  const base = baseOf(origin, tendril);
  const ramp = tendril.back ? DIM : VOID;
  const sway = Math.sin(t * 2.1 + tendril.ph) * (h * 0.05);
  tendrilRise(ctx, project, base, {
    height: h,
    phase: (t * 0.55 + tendril.ph / TAU) % 1,
    alpha: tendril.back ? 0.85 : 1,
    ramp,
    seed,
    i: tendril.i,
    lean: tendril.lean * h * 1.6 + sway,
    width: tendril.width,
  });
  drawHook(ctx, project, t, origin, tendril, h, seed);
  // a lit collar of ink where it breaks the surface
  const surf = projectWorld(project, { x: base.x, y: base.y, z: 0.4 });
  const w = tendril.width * 1.2;
  linePx(ctx, surf.x - w, surf.y, surf.x + w, surf.y, VOID[5], 0.9);
  px(ctx, surf.x - w - 1, surf.y + 1, VOID[3], 0.8);
  px(ctx, surf.x + w + 1, surf.y + 1, VOID[3], 0.8);
  // burst flash at the hero moment
  const age = t - tendril.t0;
  if (age >= 0 && age < 0.16) {
    const k = 1 - age / 0.16;
    glowPx(ctx, surf.x, surf.y, 12, VOID[4], 0.4 * k);
    sparkle(ctx, surf.x, surf.y, Math.round(2 + 3 * k), VOID[6], VOID[5], 0.8 * k);
    px(ctx, surf.x, surf.y, "#ffffff", k);
  }
  // glints running over the rims while it stands
  if (t > tendril.t0 + 0.2 && t < tendril.t1) {
    for (let k = 0; k < 2; k += 1) {
      const u = (Math.sin(t * 3.1 + tendril.i + k * 2.1) * 0.5 + 0.5) * 0.85;
      const q = projectWorld(project, { x: base.x + tendril.lean * h * u * 0.3 + sway * u, y: base.y, z: h * u });
      px(ctx, q.x, q.y, VOID[7], 0.55);
      if (k === 0) glowPx(ctx, q.x, q.y, 3, VOID[4], 0.14);
    }
  }
}

/** Splash droplets + dark breath puffs + rising motes. */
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
      linePx(ctx, q.x, q.y, p.x, p.y, VOID[3], 0.5);
      px(ctx, p.x, p.y, VOID[6], 0.9);
    } else {
      px(ctx, p.x, p.y, VOID[2], 0.7);
    }
  }
  // wisps of shadow breath hanging over the pool
  for (let i = 0; i < 12; i += 1) {
    const born = 0.4 + rand(S, i, 61) * (SHUT - 0.8);
    const life = randRange(S, i, 62, 0.6, 0.9);
    const age = t - born;
    if (age < 0 || age > life) continue;
    const u = age / life;
    const a = rand(S, i, 63) * TAU;
    const d = randRange(S, i, 64, 3, Math.max(4, poolRadius(t) * 0.8));
    const wp = { x: origin.x + Math.cos(a) * d, y: origin.y + Math.sin(a) * d * 0.8, z: 1 + age * randRange(S, i, 65, 10, 26) };
    smokePuff(ctx, project, wp, 1 - u, randRange(S, i, 66, 2.4, 4.2), VOID.slice(1, 5), { aMul: 0.8 });
  }
  // motes climbing out of the pool
  for (const mote of motesOf(origin, seed)) {
    const age = t - mote.born;
    if (age < 0 || age > mote.life) continue;
    const u = age / mote.life;
    const a = mote.a + u * 1.5;
    const d = mote.d * (1 - u * 0.2);
    const p = projectWorld(project, { x: origin.x + Math.cos(a) * d, y: origin.y + Math.sin(a) * d * 0.8, z: 1 + mote.rise * u });
    px(ctx, p.x, p.y, mote.col, Math.sin(Math.PI * u) * 0.9);
    if (u < 0.5) glowPx(ctx, p.x, p.y, 3, VOID[4], 0.15 * (1 - u));
  }
  // violet haze over the pool while the tentacles hold
  const hold = smooth(0.44, 0.85, t) * (1 - smooth(SHUT, SHUT + 0.55, t));
  if (hold > 0.02) {
    const p = projectWorld(project, origin);
    glowPx(ctx, p.x, p.y - 2, 22, VOID[4], 0.16 * hold);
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
  const tendrils = tendrilsOf(seed);
  const drops = splashOf(origin, tendrils, seed);
  const items = [];

  // ---- ground layer: the dark pool, ripples, ink splats ---------------------------------------------
  items.push(groundItem("shadow-tendrils-pool", groundPoint, (ctx, project) => drawPool(ctx, project, time, origin, tendrils, drops, seed)));

  // ---- world layer: one item per tentacle, sorted by its real ground contact point ------------------
  for (const tendril of tendrils) {
    if (heightAt(tendril, time) < 0.8) continue;
    items.push(
      worldItem(`shadow-tendrils-${tendril.i}`, { x: origin.x + tendril.dx, y: origin.y + tendril.dy }, (ctx, project) =>
        drawTendril(ctx, project, time, origin, tendril, seed),
      ),
    );
  }
  items.push(worldItem("shadow-tendrils-air", groundPoint, (ctx, project) => drawAir(ctx, project, time, origin, drops, seed)));
  return items;
}

/** Side-view original player (vendored pixelfx shadow-tendrils, MIT) for the horizontal reference canvas. */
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
    duration: DURATION,
    poolRadius: RX,
  }),
  originOf,
  poolRadius,
  tendrilsOf,
  riseAt,
  heightAt,
  baseOf,
  splashOf,
  ripplesOf,
  motesOf,
  palettes: Object.freeze({ void: VOID, hot: HOT, dim: DIM }),
  /** Every tentacle's ground base point (asserts it is a real ground point at z = 0). */
  basePoints(resolveAnchor) {
    const origin = originOf(resolveAnchor);
    return tendrilsOf(defaultSeed).map((tendril) => ({ tendril: tendril.i, back: tendril.back, ...baseOf(origin, tendril) }));
  },
});