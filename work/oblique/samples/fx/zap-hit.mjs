// Sample — pixelfx lightning/zap-hit, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/lightning/zap-hit.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: an arc snaps in from the left in two frames and its
// tip overloads the hit point into a knot of tiny crackling zigzags round a white heart; a Lichtenberg fern of
// burn marks races out over what it hit, glowing white and cooling through the palette; sparks jink away with
// bright heads and cooling tails; ozone puffs lift off; the light strobes as the charge dies.
//
// Oblique rebuild:
//   * the hit point is the target's `hit` anchor captured at the snap time (0.05 s) — a fixed world point, so any
//     seek rebuilds exactly the same contact; the effect item's ground point is that anchor's own ground position,
//     so the host sorts it at the target's real depth instead of pinning it to a screen coordinate;
//   * the incoming arc is a screen-facing jagged quad anchored at the projected world hit point: its two world
//     endpoints are derived from the anchor, so the whole arc translates with the anchor (proven by the translation
//     check in the suite) while its jitter stays screen-aligned like the original;
//   * the burn fern is drawn in screen space around the projected anchor (it is a mark on the struck surface), and
//     the sparks are closed-form world bodies thrown out of the chest anchor with a real height z(t) and an exact
//     floor landing (`debug.sparksOf(...).zAt/landT`);
//   * one-shot identity preserved: 0.9 s, empty at/after the duration, the cooling fern/ash is still on the target
//     for the last frame.

import {
  TAU,
  ballistic,
  clamp,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  linePx,
  makeR,
  mixHex,
  projectWorld,
  px,
  rand,
  sanitizeSeed,
  smooth,
  sparkle,
  style,
  tabulate,
  targetGround,
  targetHit,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/lightning/zap-hit.js";

export const id = "zap-hit";
export const name = "电击命中";
export const referenceEffectId = "pixelfx:lightning/zap-hit";
export const duration = 0.9;
export const loop = false;
export const defaultSeed = 3;
export const description =
  "电弧自左侧两帧内弹入目标胸口（世界锚定的屏幕朝向电弧）→ 命中点过载成一小团抖动电弧与白心 → 焦痕蕨状纹向外爆开、由白热冷却成灰紫 → 带电火花带真实高度甩出并落地、臭氧烟升起、光晕频闪熄灭，0.9s 清空。";

export const keyframes = Object.freeze([
  { t: 0.02, label: "电弧弹入（进行中）" },
  { t: 0.05, label: "命中胸口 / 白心过载" },
  { t: 0.1, label: "焦痕蕨纹爆发 / 火花甩出" },
  { t: 0.2, label: "电弧频闪" },
  { t: 0.42, label: "白心坍缩 / 蕨纹冷却" },
  { t: 0.7, label: "余辉频闪" },
  { t: 0.89, label: "灰烬余痕（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream zap-hit.js) -------------------------------------------
const DURATION = 0.9;
const SNAP = 0.05; // the arc touches: upstream SNAP
const HIT = SNAP;
const ARC_END = 0.32; // the arc lets go
const KNOT_END = 0.5;
const G = 360; // world units / s^2 for the jinked spark bodies
const FERN_FADE = 0.9; // the burn mark cools to ash right at the end of the one-shot

const VOLT = ["#120a33", "#2a1b78", "#4630c0", "#5a62f0", "#58a6ff", "#9ed8ff", "#e4f6ff", "#ffffff"];
const V = fitPalette(VOLT, 8);
const ASH = ["#16131c", "#26222f", "#3a3546", "#524c5e", "#6e6878", "#8c8796"];

/** The contact point: the target's chest/hit anchor at the snap time. */
export function hitPointOf(resolveAnchor) {
  return targetHit(resolveAnchor, HIT, { x: 82, y: -30, z: 13 });
}

/** The struck body's ground point at the snap time (the item's depth anchor). */
export function groundPointOf(resolveAnchor) {
  return targetGround(resolveAnchor, HIT, { x: 82, y: -30, z: 0 });
}

/** The arc's far end in world space: a fixed offset from the captured hit anchor (screen-left and a bit high). */
export function arcStartOf(resolveAnchor) {
  const hit = hitPointOf(resolveAnchor);
  return { x: hit.x - 46, y: hit.y - 9, z: hit.z + 7 };
}

/** How far the arc has leapt (0..1): it snaps in during the first two 30 Hz frames. */
export function arcProgress(t) {
  return clamp(t / SNAP);
}

/** The projected screen points of the incoming arc at time t (prefix while it is still leaping). */
export function arcPointsAt(resolveAnchor, t, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const hit = hitPointOf(resolveAnchor);
  const start = arcStartOf(resolveAnchor);
  const frame = Math.floor(t * 30);
  const u = arcProgress(t);
  const end =
    u >= 1
      ? { x: hit.x, y: hit.y, z: hit.z } // the arc tip is the anchor itself, bit for bit
      : {
          x: start.x + (hit.x - start.x) * u,
          y: start.y + (hit.y - start.y) * u,
          z: start.z + (hit.z - start.z) * u,
        };
  const n = 9;
  const pts = [];
  for (let i = 0; i <= n; i += 1) {
    const q = i / n;
    const jitter = Math.sin(Math.PI * q) * 5;
    pts.push({
      x: start.x + (end.x - start.x) * q + (rand(S, 11 + i, frame) - 0.5) * 2 * jitter,
      y: start.y + (end.y - start.y) * q + (rand(S, 21 + i, frame) - 0.5) * 2 * jitter * 0.6,
      z: start.z + (end.z - start.z) * q + (rand(S, 31 + i, frame) - 0.5) * 2 * jitter * 0.5,
    });
  }
  return { start, end, hit, pts };
}

/** The Lichtenberg burn fern: screen-space branches around the projected anchor, each point carries its distance. */
export function fernOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < 6; i += 1) {
    const r = makeR(S, i, 120);
    let a = (i / 6) * TAU + r.range(-0.35, 0.35);
    const pts = [[0, 0, 0]];
    let x = 0;
    let y = 0;
    let d = 0;
    const len = r.range(18, 32);
    let side = r.sign();
    let fork = null;
    for (let step = 0; step < len; step += 1.4) {
      a += r.range(-0.3, 0.3);
      x += Math.cos(a) * 1.4;
      y += Math.sin(a) * 1.4;
      d += 1.4;
      pts.push([x, y, d]);
      if (!fork && step > 6 && r.chance(0.5)) {
        side = -side;
        const fa = a + side * r.range(0.55, 1.05);
        const flen = (len - step) * r.range(0.3, 0.55);
        const fpts = [[x, y, d]];
        let fx = x;
        let fy = y;
        let fd = d;
        let fang = fa;
        for (let fs = 0; fs < flen; fs += 1.4) {
          fang += r.range(-0.3, 0.3);
          fx += Math.cos(fang) * 1.4;
          fy += Math.sin(fang) * 1.4;
          fd += 1.4;
          fpts.push([fx, fy, fd]);
        }
        fork = fpts;
      }
    }
    out.push({ pts, fork });
  }
  return out;
}

/** Jinked sparks: closed-form world bodies thrown from the chest anchor, each with a real z and a floor landing. */
export function sparksOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const hit = hitPointOf(resolveAnchor);
  return tabulate(S, 18, 300, (r, i) => {
    const a = r.range(-1.2, 1.2) + (r.chance(0.7) ? 0 : Math.PI);
    const sp = r.range(80, 170);
    const born = HIT + r.range(0, 0.02);
    const body = ballistic(born, {
      x0: hit.x,
      y0: hit.y,
      z0: hit.z + r.range(-1.5, 1.5),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.8,
      vz: r.range(6, 58),
      g: G,
    });
    const life = r.range(0.42, 0.8);
    return { i, born, body, life, landT: body.landT };
  });
}

/** Ozone puffs lifting off the contact. */
export function ozoneOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const hit = hitPointOf(resolveAnchor);
  return tabulate(S, 4, 400, (r, i) => ({
    i,
    born: HIT + 0.01 + i * 0.03,
    life: r.range(0.4, 0.62),
    x: hit.x + r.range(-3, 5),
    y: hit.y + r.range(-4, 2),
    z0: hit.z + r.range(-2, 2),
    rise: r.range(6, 14),
    size: r.range(2.2, 3.6),
  }));
}

// ---- drawing -----------------------------------------------------------------------------------

/** Ink a screen-space arc (halo + pale body + white-hot head). */
function drawArc(ctx, pts, k, opts = {}) {
  if (k <= 0.02 || pts.length < 2) return;
  const { hero = false } = opts;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    linePx(ctx, a.x + nx, a.y + ny, b.x + nx, b.y + ny, V[2], 0.5 * k);
    linePx(ctx, a.x - nx, a.y - ny, b.x - nx, b.y - ny, V[2], 0.5 * k);
  }
  for (let i = 1; i < pts.length; i += 1) linePx(ctx, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, V[5], 0.9 * k);
  for (let i = 1; i < pts.length; i += 1) linePx(ctx, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, hero ? "#ffffff" : V[7], k);
  for (let i = 0; i < pts.length; i += 3) glowPx(ctx, pts[i].x, pts[i].y, 6, V[4], 0.18 * k);
}

/** The knot: tiny zigzags re-struck every frame round a white heart. */
function drawKnot(ctx, project, t, hit, seed) {
  const age = t - HIT;
  if (age < 0 || age > KNOT_END - HIT) return;
  const a = age / (KNOT_END - HIT);
  const frame = Math.floor(t * 30);
  const S = sanitizeSeed(seed, defaultSeed);
  const c = projectWorld(project, hit);
  const R0 = 8 * (1 - a * 0.6);
  const m = Math.round(11 * (1 - a * 0.5));
  for (let i = 0; i < m; i += 1) {
    const r = makeR(S, i, 500 + frame * 3);
    const ang = r.range(0, TAU);
    const d0 = r.range(0.5, R0 * 0.5);
    const ang2 = ang + r.range(-1.2, 1.2);
    const d1 = r.range(R0 * 0.55, R0 + 0.5);
    const x0 = c.x + Math.cos(ang) * d0;
    const y0 = c.y + Math.sin(ang) * d0;
    const x1 = c.x + Math.cos(ang2) * d1;
    const y1 = c.y + Math.sin(ang2) * d1;
    // midpoint-displaced crackle between (x0,y0) and (x1,y1)
    let pts = [
      [x0, y0],
      [x1, y1],
    ];
    for (let depth = 0; depth < 2; depth += 1) {
      const next = [pts[0]];
      for (let q = 0; q < pts.length - 1; q += 1) {
        const [ax, ay] = pts[q];
        const [bx, by] = pts[q + 1];
        const len = Math.hypot(bx - ax, by - ay) || 1;
        const off = (rand(S, 600 + i * 7 + q + depth * 11, frame) - 0.5) * 2 * len * 0.45;
        next.push([(ax + bx) / 2 - ((by - ay) / len) * off, (ay + by) / 2 + ((bx - ax) / len) * off], [bx, by]);
      }
      pts = next;
    }
    for (let q = 1; q < pts.length; q += 1) linePx(ctx, pts[q - 1][0], pts[q - 1][1], pts[q][0], pts[q][1], V[6], 0.75 * (1 - a) + 0.2);
  }
  // the white heart
  const r = 3 * (1 - a) + 1;
  for (let dy = -Math.round(r); dy <= Math.round(r); dy += 1) {
    const w = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    style(ctx, V[6], 0.9);
    ctx.fillRect(Math.round(c.x) - w, Math.round(c.y) + dy, w * 2 + 1, 1);
  }
  px(ctx, c.x, c.y, "#ffffff", 1);
  glowPx(ctx, c.x, c.y, 20, V[4], 0.55 * (1 - a));
  if (age < 0.07) glowPx(ctx, c.x, c.y, 9, "#ffffff", 0.4);
}

/** The burn fern: races out over the struck surface, white-hot then cooling step by step to ash. */
function drawFern(ctx, project, t, hit, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const fade = Math.max(0.05, 1 - smooth(0.8, FERN_FADE, t));
  const cool = smooth(0.45, 0.85, t);
  const c = projectWorld(project, hit);
  for (const br of fernOf(seed)) {
    for (const path of br.fork ? [br.pts, br.fork] : [br.pts]) {
      for (let i = 1; i < path.length; i += 1) {
        const [x0, y0] = path[i - 1];
        const [x, y, d] = path[i];
        const a = age - d / 260;
        if (a < 0) break;
        const k = Math.exp(-a / 0.22) - cool * 0.3;
        const color = k > 0.75 ? "#ffffff" : k > 0.45 ? V[6] : k > 0.25 ? V[5] : k > 0.1 ? V[4] : k > -0.05 ? ASH[3] : ASH[2];
        linePx(ctx, c.x + x0, c.y + y0, c.x + x, c.y + y, color, fade);
        if (i % 3 === 0 && k > 0) glowPx(ctx, c.x + x, c.y + y, 5, V[4], 0.3 * k * fade);
      }
    }
  }
  // the fresh edge of the mark: a short bright rim around the contact while it is white hot
  if (age < 0.16) {
    const k = 1 - age / 0.16;
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * TAU + 0.4;
      px(ctx, c.x + Math.cos(a) * 4, c.y + Math.sin(a) * 4, "#ffffff", k);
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
  const resolveAnchor = options.resolveAnchor;
  const hit = hitPointOf(resolveAnchor);
  const ground = groundPointOf(resolveAnchor);
  const groundPoint = { x: hit.x, y: hit.y };
  const frame = Math.floor(time * 30);
  const items = [];

  // ---- ground layer: the ozone burn / light pool under the struck body (depth of the hit point) -----
  items.push(
    groundItem("zap-hit-ground", { x: ground.x, y: ground.y }, (ctx, project) => {
      const age = time - HIT;
      if (age < 0) return;
      const fade = Math.max(0.06, 1 - smooth(0.6, 0.88, time));
      const heat = Math.pow(clamp(1 - age / 0.7), 1.3);
      groundDisc(ctx, project, ground, 10, {
        step: 2,
        alphaAt: (u) => fade * (0.28 + 0.45 * heat) * (1 - u) * (1 - u),
        colorAt: (u, wx, wy) => {
          if (heat > 0.25 && rand(seed, Math.round(wx * 3), Math.round(wy * 3), 7) < 0.22) return V[4];
          return rand(seed, Math.round(wx), Math.round(wy), 3) > 0.5 ? ASH[1] : ASH[0];
        },
      });
      if (heat > 0.03) glowPx(ctx, projectWorld(project, { x: ground.x, y: ground.y, z: 0.4 }).x, projectWorld(project, { x: ground.x, y: ground.y, z: 0.4 }).y, 10, V[4], 0.3 * heat * fade);
    }),
  );

  // ---- world layer: the incoming arc (screen-facing quad anchored at the captured hit point) -------
  if (time < ARC_END) {
    items.push(
      worldItem("zap-hit-arc", groundPoint, (ctx, project) => {
        const { start, end, hit: anchor, pts } = arcPointsAt(resolveAnchor, time, seed);
        const u = arcProgress(time);
        const screen = pts.map((p) => projectWorld(project, p));
        // the arc holds and flickers after it touches, then lets go
        const k = time < SNAP ? 1 : time < 0.2 ? (frame % 2 ? 0.7 : 1) : 0.55 * (1 - (time - 0.2) / 0.12);
        drawArc(ctx, screen, k, { hero: time >= SNAP && time < SNAP + 0.034 });
        const tip = projectWorld(project, u < 1 ? end : anchor);
        if (u < 1) {
          for (let dy = -2; dy <= 2; dy += 1) {
            const w = Math.floor(Math.sqrt(Math.max(0, 4 - dy * dy)));
            style(ctx, "#ffffff", 0.95);
            ctx.fillRect(Math.round(tip.x) - w, Math.round(tip.y) + dy, w * 2 + 1, 1);
          }
          glowPx(ctx, tip.x, tip.y, 14, V[5], 0.6);
        }
        // ozone streaks shed off the arc's tail
        const startPx = projectWorld(project, start);
        for (let i = 0; i < 3; i += 1) {
          const r = makeR(seed, i, 900 + frame);
          px(ctx, startPx.x + r.range(-14, 14), startPx.y + r.range(-6, 6), V[5], 0.5 * k);
        }
      }),
    );
  }

  // ---- world layer: the overloaded knot at the hit point -------------------------------------------
  if (time >= HIT && time < KNOT_END) {
    items.push(worldItem("zap-hit-knot", groundPoint, (ctx, project) => drawKnot(ctx, project, time, hit, seed)));
  }

  // ---- world layer: the burn fern cooling toward ash -----------------------------------------------
  if (time >= HIT) {
    items.push(worldItem("zap-hit-fern", groundPoint, (ctx, project) => drawFern(ctx, project, time, hit, seed)));
  }

  // ---- world layer: jinked sparks with a real height, landing on the floor --------------------------
  if (time >= HIT && time < 0.85) {
    const sparks = sparksOf(resolveAnchor, seed);
    items.push(
      worldItem("zap-hit-sparks", groundPoint, (ctx, project) => {
        for (const spark of sparks) {
          const age = time - spark.born;
          if (age < 0 || age > spark.life) continue;
          const k = 1 - age / spark.life;
          const pos = spark.body.groundAt(time);
          const z = spark.body.zAt(time);
          const head = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.3, z) });
          if (z > 0.3) {
            const prev = spark.body.prevAt(time, 0.033);
            const tail = projectWorld(project, prev);
            linePx(ctx, tail.x, tail.y, head.x, head.y, k > 0.5 ? V[4] : V[3], 0.7 * k);
            px(ctx, head.x, head.y, k > 0.5 ? "#ffffff" : V[6], k);
            if (k > 0.4) glowPx(ctx, head.x, head.y, 4, V[5], 0.35 * k);
          } else {
            px(ctx, head.x, head.y, k > 0.4 ? V[4] : V[2], 0.85 * k);
            if (k > 0.6) glowPx(ctx, head.x, head.y, 2, V[5], 0.25 * k);
          }
        }
      }),
    );
  }

  // ---- world layer: ozone puffs ---------------------------------------------------------------------
  if (time >= HIT && time < 0.75) {
    const ozone = ozoneOf(resolveAnchor, seed);
    items.push(
      worldItem("zap-hit-ozone", groundPoint, (ctx, project) => {
        for (const puff of ozone) {
          const age = time - puff.born;
          if (age < 0 || age > puff.life) continue;
          const u = age / puff.life;
          const world = { x: puff.x, y: puff.y, z: puff.z0 + puff.rise * ease.outCubic(clamp(age / puff.life)) };
          const p = projectWorld(project, world);
          const r = puff.size * (0.7 + u * 1.1);
          const a = Math.min(1, age * 10) * (1 - u) * 0.4;
          for (let dy = -Math.round(r); dy <= Math.round(r); dy += 1) {
            const w = Math.floor(r * Math.sqrt(Math.max(0, 1 - (dy * dy) / (r * r))));
            style(ctx, dy < 0 ? mixHex("#6a6680", V[4], 0.25) : "#3a3546", a);
            ctx.fillRect(Math.round(p.x) - w, Math.round(p.y) + dy, w * 2 + 1, 1);
          }
        }
      }),
    );
  }

  // ---- world layer: the strobe light as the charge dies --------------------------------------------
  if (time >= HIT && time < 0.86) {
    items.push(
      worldItem("zap-hit-strobe", groundPoint, (ctx, project) => {
        const p = projectWorld(project, hit);
        const k = Math.exp(-(time - HIT) * 5) * (frame % 2 ? 0.7 : 1);
        glowPx(ctx, p.x, p.y, 30 * Math.max(0, 1 - time / 0.85), V[3], 0.35 * k);
        // a tiny rising ember motes trail so the tail still has content right before the end
        for (let i = 0; i < 5; i += 1) {
          const r = makeR(seed, i, 700);
          const born = 0.35 + i * 0.09;
          const age = time - born;
          if (age < 0 || age > 0.4) continue;
          const u = age / 0.4;
          const world = { x: hit.x + r.range(-4, 4), y: hit.y + r.range(-3, 3), z: hit.z + 2 + age * 8 };
          const q = projectWorld(project, world);
          px(ctx, q.x, q.y, u < 0.4 ? V[6] : ASH[4], (1 - u) * 0.8);
        }
        sparkle(ctx, p.x, p.y, 1, V[6], V[4], 0.2 * k);
      }),
    );
  }

  return items;
}

/** Side-view original player (vendored pixelfx zap-hit, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "dark",
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ snap: SNAP, hit: HIT, arcEnd: ARC_END, knotEnd: KNOT_END, fernFade: FERN_FADE, gravity: G, duration: DURATION }),
  hitPointOf,
  groundPointOf,
  arcStartOf,
  arcProgress,
  arcPointsAt,
  fernOf,
  sparksOf,
  ozoneOf,
});