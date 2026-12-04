// Sample — pixelfx holy/smite, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/holy/smite.js` at 5294518c (vendored byte-identically under ../vendor/pixelfx,
// MIT — see PROVENANCE.md). Beats kept: a glint marks the spot and a ring closes on it, then a hammer of light
// drops like a hammer head (top of the sky to the target), the white hero frame, a shockwave over the floor, stone
// chips flying, cracks that glow and cool on the floor, a thread of afterimage light and a fizzing sparkle.
//
// Oblique rebuild:
//   * the strike is committed to the target's `hit` anchor captured at the landing instant (the chest contact) and
//     to its `feet` anchor for the ground halo/cracks — both fixed-time anchor queries, so any seek rebuilds the
//     same strike;
//   * the hammer is a world-space column of light: its rows are drawn at real heights above the target's ground
//     point, its tip is the exact hit anchor at the landing frame and its top leaves the top of the 320x180 frame;
//   * the floor effects (mark oval, closing ring, halo, cracks, shock ring, crater glow) are world-plane geometry
//     projected through the host; the marks under the feet are free of perspective from the fixed camera;
//   * the chips are closed-form ballistic bodies thrown from the hit anchor with a real z and an exact floor landing
//     (`debug.chipsOf(...).zAt/landT`), and the dust puffs are world points with a real height;
//   * one-shot identity preserved: 2.8 s, empty at/after the duration, the cooling floor glow is still there for the
//     last frame.

import {
  TAU,
  ballistic,
  clamp,
  ease,
  fitPalette,
  glowPx,
  groundCracks,
  groundDisc,
  groundItem,
  groundLightPool,
  groundNovaBand,
  groundRing,
  linePx,
  makeR,
  mixHex,
  projectWorld,
  px,
  sanitizeSeed,
  seg,
  smooth,
  sparkle,
  style,
  tabulate,
  targetGround,
  targetHit,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/holy/smite.js";

export const id = "smite";
export const name = "圣光制裁";
export const referenceEffectId = "pixelfx:holy/smite";
export const duration = 2.8;
export const loop = false;
export const defaultSeed = 9;
export const description =
  "目标脚下光斑标记、光环收束 → 0.42s 光锤自天顶加速砸下（顶端出画、锤头落在目标胸口锚点）→ 0.54s 命中：白闪、地面圣光晕与冲击环、地面裂纹与碎石、空气冲击穹顶 → 余辉光柱变细、裂纹冷却、落尘收尾，2.8s 清空。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "地面光斑标记 / 光环收束" },
  { t: 0.42, label: "光锤自天顶落下" },
  { t: 0.5, label: "光锤加速 / 拖尾" },
  { t: 0.54, label: "命中胸口：白闪 + 地面光晕" },
  { t: 0.62, label: "冲击环 / 裂纹 / 碎石" },
  { t: 1.1, label: "余辉光柱变细" },
  { t: 2.0, label: "裂纹冷却 / 落尘" },
  { t: 2.75, label: "地面余辉（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream smite.js) --------------------------------------------
const DURATION = 2.8;
const MARK = 0.42; // the mark starts pulling in / the hammer starts falling
const HIT = 0.54; // the hammer lands on the target's chest anchor
const TOP_Z = 200; // world z of the hammer's upper end: projected far above the 180 px frame
const LEN = 52; // world units — the hammer head + shaft length (upstream LEN 44 px remapped)
const SHOCK_DUR = 0.42; // the floor shock ring runs out in this time
const SHOCK_R = 66; // world units — the ring's extra reach (6 + 66 = 72 total, kept inside the oblique frame)
const G = 300; // world units / s^2 for the chips

const GOLD = ["#3b1d2a", "#7a3a2c", "#c4652e", "#f0a040", "#ffd25e", "#fff0a0", "#fffbe0", "#ffffff"];
const C = fitPalette(GOLD, 8);
const STONE = ["#5a5066", "#776e8a", "#3f3648", "#a49baa", "#c8c2d2"];
const DUST = ["#8a8094", "#7d7280", "#6e6470", "#5b5566"];

/** The chest contact: the target's `hit` anchor at the landing time. */
export function hitPointOf(resolveAnchor) {
  return targetHit(resolveAnchor, HIT, { x: 82, y: -30, z: 13 });
}

/** The ground point under the target's feet at the landing time (halo / cracks / shock centre). */
export function groundPointOf(resolveAnchor) {
  return targetGround(resolveAnchor, HIT, { x: 82, y: -30, z: 0 });
}

/** The mark ring radius on the floor before the hit: closes from 26 to 8 world units (upstream oval). */
export function markRadius(t) {
  const u = seg(t, 0, MARK);
  return 26 + (8 - 26) * ease.inOutCubic(u);
}

/** The hammer tip (world point) at time t: accelerates from the sky down to the exact chest anchor. */
export function hammerTip(resolveAnchor, t) {
  const hit = hitPointOf(resolveAnchor);
  if (!(t < HIT)) return hit;
  const u = ease.inCubic(seg(t, MARK, HIT));
  return { x: hit.x, y: hit.y, z: TOP_Z + (hit.z - TOP_Z) * u };
}

/** The floor shock radius (upstream `6 + 84 * outCubic`). */
export function shockRadius(t) {
  if (t < HIT) return 0;
  return 6 + SHOCK_R * ease.outCubic(clamp((t - HIT) / SHOCK_DUR));
}

/** The cracks' heat: cools over 1.6 s (upstream `clamp(1 - (t - HIT) / 1.6)`). */
export function heatAt(t) {
  return clamp(1 - (t - HIT) / 1.6);
}

/** Stone chips: closed-form bodies thrown from the chest anchor, landing on the floor. */
export function chipsOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const hit = hitPointOf(resolveAnchor);
  return tabulate(S, 14, 300, (r, i) => {
    const a = r.range(0, TAU);
    const sp = r.range(24, 56);
    const body = ballistic(HIT, {
      x0: hit.x + r.range(-4, 4),
      y0: hit.y + r.range(-3, 3),
      z0: Math.max(1, hit.z + r.range(-4, 4)),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.6,
      vz: r.range(40, 140),
      g: G,
    });
    return { i, body, landT: body.landT, size: r.int(1, 3), spin: r.range(0, TAU), spinV: r.range(-14, 14) };
  });
}

/** The dust the hit kicks up: world puffs at the feet with a real height. */
export function dustOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const ground = groundPointOf(resolveAnchor);
  return tabulate(S, 12, 400, (r, i) => {
    const s = r.sign();
    return {
      i,
      born: HIT + r.range(0, 0.06),
      life: r.range(0.6, 1.2),
      x: ground.x + s * r.range(2, 12),
      y: ground.y + r.range(-5, 6),
      drift: s * r.range(14, 46),
      rise: r.range(2, 14),
      size: r.range(3.2, 6),
    };
  });
}

// ---- drawing -----------------------------------------------------------------------------------

/** The mark under the feet: a spinning dashed oval + closing rings + crosshair ticks + a sky thread. */
function drawMark(ctx, project, t, ground, seed) {
  const k = smooth(0, 0.08, t);
  const spin = t * 3;
  const rr = markRadius(t);
  // the dashed oval: alternating hot/dim dashes on the ground plane
  for (let i = 0; i < 26; i += 1) {
    const a = (i / 26) * TAU;
    if (Math.sin(a * 4 + spin) < 0) continue;
    const p = projectWorld(project, { x: ground.x + Math.cos(a) * rr, y: ground.y + Math.sin(a) * rr, z: 0.3 });
    px(ctx, p.x, p.y, i % 2 ? "#ffffff" : C[5], k * (0.65 + 0.35 * Math.sin(t * 40)));
  }
  groundRing(ctx, project, ground, { radius: rr * 0.94, color: C[4], alpha: 0.35 * k, segments: 34 });
  // crosshair ticks, longer on the axes, growing as the hammer nears
  const L = (3 + 8 * ease.outBack(clamp(t / 0.2), 2)) * (t > MARK ? 1 + 0.6 * seg(t, MARK, HIT) : 1);
  for (let i = 0; i < 8; i += 1) {
    const a = spin * 0.3 + (i * Math.PI) / 4;
    const len = i % 2 ? L * 0.6 : L;
    const a0 = projectWorld(project, { x: ground.x + Math.cos(a) * 2, y: ground.y + Math.sin(a) * 2, z: 0.4 });
    const a1 = projectWorld(project, { x: ground.x + Math.cos(a) * len, y: ground.y + Math.sin(a) * len, z: 0.4 });
    linePx(ctx, a0.x, a0.y, a1.x, a1.y, i % 4 === 0 ? "#ffffff" : C[5], 0.9 * k);
  }
  const p = projectWorld(project, { x: ground.x, y: ground.y, z: 0.5 });
  px(ctx, p.x, p.y, "#ffffff", k);
  glowPx(ctx, p.x, p.y, 14 + 10 * seg(t, 0, MARK), C[5], 0.5 * k);
  // a faint thread of light already coming down from the sky to the mark
  const top = projectWorld(project, { x: ground.x, y: ground.y, z: TOP_Z - 40 });
  linePx(ctx, top.x, top.y, p.x, p.y, C[4], 0.1 * seg(t, 0, MARK));
}

/** The hammer of light: a world-space column whose head accelerates down to the exact chest anchor. */
function drawHammer(ctx, project, t, hit, seed) {
  if (t < MARK || t >= HIT + 0.06) return;
  const landed = t >= HIT;
  const tipZ = landed ? hit.z : TOP_Z + (hit.z - TOP_Z) * ease.inCubic(seg(t, MARK, HIT));
  const tipWorld = { x: hit.x, y: hit.y, z: tipZ };
  const y1 = projectWorld(project, tipWorld);
  const headTopZ = tipZ + LEN;
  const headBottomZ = tipZ;
  const shaftBottomZ = headTopZ;
  const shaftTopZ = Math.min(TOP_Z, shaftBottomZ + Math.max(10, LEN * 1.6));
  const white = landed || t < MARK + 0.1;
  // the shaft: rows of light stacked up world z
  for (let z = shaftBottomZ; z <= shaftTopZ; z += 1.5) {
    const p = projectWorld(project, { x: hit.x, y: hit.y, z });
    const u = (z - shaftBottomZ) / Math.max(1e-6, shaftTopZ - shaftBottomZ);
    const half = Math.max(1, Math.round(3.4 * (1 - u * 0.5)));
    for (let dx = -half; dx <= half; dx += 1) px(ctx, p.x + dx, p.y, dx === 0 ? "#ffffff" : u < 0.35 ? C[6] : C[5], 1 - u * 0.5);
    if (Math.round(z) % 9 === 0) glowPx(ctx, p.x, p.y, 4, C[4], 0.18);
  }
  // the head: a wide, blunt, white-hot block (upstream beam 13 px)
  for (let z = headBottomZ; z <= headTopZ; z += 1.5) {
    const p = projectWorld(project, { x: hit.x, y: hit.y, z });
    const row = white ? 6 : 5;
    for (let dx = -row; dx <= row; dx += 1) {
      px(ctx, p.x + dx, p.y, white || Math.abs(dx) < 3 ? "#ffffff" : C[6], 1);
    }
    if (Math.round(z) % 4 === 0) glowPx(ctx, p.x, p.y, 8, C[5], 0.2);
  }
  // speed lines above the falling hammer
  if (!landed) {
    for (const [dx, kk] of [
      [-5, 0.6],
      [-2, 0.9],
      [2, 0.8],
      [5, 0.5],
    ]) {
      for (let d = 0; d < 26; d += 3) {
        const p = projectWorld(project, { x: hit.x + dx, y: hit.y, z: shaftTopZ + d });
        px(ctx, p.x, p.y, d < 9 ? C[6] : C[4], kk * (1 - d / 30));
      }
    }
  }
  glowPx(ctx, y1.x, y1.y, landed ? 22 : 14, "#ffffff", 0.5);
  sparkle(ctx, y1.x, y1.y, landed ? 4 : 2, "#ffffff", C[6], 0.6);
}

/** The hit: the white hero frame, the air shock dome and the afterimage thread. */
function drawImpact(ctx, project, t, hit, ground, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const hp = projectWorld(project, hit);
  // the white hero frame: a soft white bloom over the whole contact
  if (age < 0.1) {
    const k = 1 - age / 0.1;
    glowPx(ctx, hp.x, hp.y, 20 + 26 * k, C[5], 0.55 * k);
    glowPx(ctx, hp.x, hp.y, 10 + 12 * k, "#ffffff", 0.7 * k);
    sparkle(ctx, hp.x, hp.y, Math.round(9 * k) + 2, "#ffffff", C[6], 0.7 * k);
    px(ctx, hp.x, hp.y, "#ffffff", 1);
  }
  // the air shock: a dome of light thrown up over the hit (arcs in a projected fan)
  const d = seg(t, HIT, HIT + 0.28);
  if (d < 1) {
    const r = 8 + 42 * ease.outCubic(d);
    for (let g = Math.PI * 1.05; g < TAU - 0.15; g += 0.32) {
      const p = projectWorld(project, { x: hit.x + Math.cos(g) * r, y: hit.y + Math.sin(g) * r, z: hit.z + Math.sin(g) * r * 0.8 });
      px(ctx, p.x, p.y, d < 0.2 ? "#ffffff" : C[6], 1.05 - d);
      if (Math.round(g * 10) % 20 === 0) glowPx(ctx, p.x, p.y, 5, C[5], 0.25 * (1 - d));
    }
  }
  // the afterimage thread: a thin beam from the sky to the mark, thinning out
  const ai = seg(t, HIT + 0.04, HIT + 0.55);
  if (t > HIT + 0.04 && ai < 1) {
    const top = projectWorld(project, { x: hit.x, y: hit.y, z: TOP_Z - 20 });
    const bot = projectWorld(project, { x: hit.x, y: hit.y, z: hit.z });
    const width = Math.max(1, Math.round(1 + 4 * Math.pow(1 - ai, 2)));
    for (let dx = -width; dx <= width; dx += 1) {
      if (Math.abs(dx) > 1 && (Math.round(t * 30) + dx) % 2 !== 0) continue;
      linePx(ctx, top.x + dx, top.y, bot.x + dx, bot.y, dx === 0 ? "#ffffff" : C[5], (0.35 + 0.5 * (1 - ai)) * (1 - ai * 0.5));
    }
    glowPx(ctx, bot.x, bot.y, 8, C[5], 0.3 * (1 - ai));
  }
  // the last crackle of light at the mark
  if (age < 0.2) {
    const k = 1 - age / 0.2;
    for (let i = 0; i < 4; i += 1) {
      const r = makeR(S, i, 700 + Math.floor(t * 30));
      const a = r.range(0, TAU);
      const p0 = projectWorld(project, { x: ground.x, y: ground.y, z: 0.4 });
      linePx(ctx, p0.x, p0.y, p0.x + Math.cos(a) * 12 * k, p0.y + Math.sin(a) * 8 * k, C[5], 0.8 * k);
    }
  }
}

/** The floor: ground halo, shock ring, cracks, crater glow and dust. */
function drawFloor(ctx, project, t, ground, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const fade = Math.max(0.05, 1 - smooth(DURATION - 0.8, DURATION - 0.05, t));
  const heat = heatAt(t);
  const S = sanitizeSeed(seed, defaultSeed);
  // warm light pooled on the floor at the feet (the holy halo)
  const pool = 0.5 * (1 - smooth(0.1, 1.4, age)) + 0.08;
  groundLightPool(ctx, project, ground, 30, C[3], pool * 0.7 * fade, 2);
  groundLightPool(ctx, project, ground, 14, C[5], pool * 0.8 * fade, 2);
  // the shock ring over the floor
  const sr = shockRadius(t);
  if (sr > 1.5 && age < SHOCK_DUR + 0.1) {
    const k = clamp(1 - age / (SHOCK_DUR + 0.08));
    groundNovaBand(ctx, project, ground, {
      radius: sr,
      thickness: Math.max(1, 5 * (1 - age / SHOCK_DUR)),
      alpha: k,
      hot: false,
      ramp: C,
      layers: [
        { inset: 0, color: "#ffffff", alpha: 0.7 * k },
        { inset: 2, color: C[5], alpha: 0.6 * k },
        { inset: 4, color: C[3], alpha: 0.45 * k },
      ],
      segments: Math.max(40, Math.ceil(sr * 1.7)),
    });
  }
  // the crater glow at the heart, cooling
  if (heat > 0.01) {
    const rr = 5 + 2 * (1 - heat);
    groundDisc(ctx, project, ground, rr, {
      step: 2,
      alphaAt: (u) => Math.min(1, heat * 3) * (1 - u) * (1 - u),
      colorAt: (u) => (u < 0.4 ? "#ffffff" : C[4]),
    });
    glowPx(ctx, projectWorld(project, { x: ground.x, y: ground.y, z: 0.5 }).x, projectWorld(project, { x: ground.x, y: ground.y, z: 0.5 }).y, 14 * heat + 4, C[4], 0.4 * heat);
  }
  // the cracks: grow in 0.1 s, glow hot then cool through the ramp to stone grey
  const grow = ease.outCubic(seg(t, HIT, HIT + 0.1));
  const crackHeat = Math.pow(heat, 1.2);
  groundCracks(ctx, project, ground, {
    reach: Math.max(6, 46 * grow),
    count: 7,
    seed,
    alpha: fade,
    color: "#2a2432",
    hotColor: crackHeat > 0.03 ? (crackHeat > 0.75 ? "#ffffff" : crackHeat > 0.45 ? C[5] : C[3]) : null,
    width: 1.6,
    fork: 0.5,
  });
  // dust rolls out along the floor
  for (const puff of dustOf({ x: ground.x, y: ground.y, z: 0 }, seed)) {
    const a = t - puff.born;
    if (a < 0 || a > puff.life) continue;
    const u = a / puff.life;
    const world = { x: puff.x + puff.drift * a, y: puff.y, z: 1 + puff.rise * ease.outCubic(clamp(a / puff.life)) };
    const p = projectWorld(project, world);
    const r = puff.size * (0.6 + u * 1.1);
    const alpha = Math.min(1, a * 8) * (1 - u) * 0.32;
    if (r < 0.5) continue;
    for (let dy = -Math.round(r); dy <= Math.round(r); dy += 1) {
      const w = Math.floor(r * Math.sqrt(Math.max(0, 1 - (dy * dy) / (r * r))));
      style(ctx, dy < 0 ? mixHex(DUST[0], C[3], 0.25) : DUST[2], alpha * 0.8);
      ctx.fillRect(Math.round(p.x) - w, Math.round(p.y) + dy, w * 2 + 1, 1);
    }
  }
  // fine sparkles shed off the cooling cracks (upstream emits embers/star particles)
  if (t > HIT && t < HIT + 1.3 && heat > 0.05) {
    for (let i = 0; i < 6; i += 1) {
      const r = makeR(S, i, 900);
      const a = r.range(0, TAU);
      const d = r.range(6, 40);
      const p = projectWorld(project, { x: ground.x + Math.cos(a) * d, y: ground.y + Math.sin(a) * d, z: 0.5 + r.range(0, 8) * (1 - heat) });
      px(ctx, p.x, p.y, heat * (0.6 + 0.4 * Math.sin(t * 22 + i)) > 0.4 ? C[5] : C[3], heat * 0.8);
    }
  }
}

/** Chip bodies: tumble up, land, settle, cool. */
function drawChips(ctx, project, t, chips, seed) {
  for (const chip of chips) {
    if (t < chip.body.born) continue;
    const fade = 1 - smooth(DURATION - 0.6, DURATION - 0.05, t);
    const pos = chip.body.groundAt(t);
    const z = chip.body.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.3, z) });
    const X = Math.round(p.x);
    const Y = Math.round(p.y);
    const flying = z > 0.5;
    const ang = chip.spin + chip.spinV * (t - HIT);
    const s = Math.max(1, Math.round(chip.size));
    if (flying) {
      px(ctx, X, Y, STONE[3], fade);
      px(ctx, X + Math.round(Math.cos(ang) * s), Y + Math.round(Math.sin(ang) * s), STONE[1], fade);
      if (s > 1) px(ctx, X - Math.round(Math.cos(ang) * s), Y - Math.round(Math.sin(ang) * s), STONE[0], fade);
      if ((Math.round(t * 30) + chip.i) % 3 === 0) glowPx(ctx, X, Y, 2, C[4], 0.2 * fade);
    } else {
      style(ctx, STONE[2], fade);
      ctx.fillRect(X - s, Y - 1, s * 2 + 1, 2);
      style(ctx, STONE[3], fade);
      ctx.fillRect(X - s + 1, Y - 2, s * 2 - 1, 1);
      if (chip.i % 3 === 0) px(ctx, X, Y - 2, "#ffffff", 0.7 * fade);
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
  const groundPoint = { x: ground.x, y: ground.y };
  const items = [];

  // ---- ground layer: the mark before the hit, the halo / shock / cracks / dust after ---------------
  if (time < HIT) {
    items.push(groundItem("smite-mark", groundPoint, (ctx, project) => drawMark(ctx, project, time, ground, seed)));
  }
  if (time >= HIT) {
    items.push(groundItem("smite-ground", groundPoint, (ctx, project) => drawFloor(ctx, project, time, ground, seed)));
  }

  // ---- world layer: the hammer of light (off the top of the frame down to the chest anchor) -------
  if (time >= MARK && time < HIT + 0.06) {
    items.push(worldItem("smite-hammer", groundPoint, (ctx, project) => drawHammer(ctx, project, time, hit, seed)));
  }

  // ---- world layer: the impact flash / air shock / afterimage thread -------------------------------
  if (time >= HIT && time < HIT + 0.56) {
    items.push(worldItem("smite-impact", groundPoint, (ctx, project) => drawImpact(ctx, project, time, hit, ground, seed)));
  }

  // ---- world layer: the stone chips (real z, exact landing) ---------------------------------------
  if (time >= HIT) {
    const chips = chipsOf(resolveAnchor, seed);
    items.push(worldItem("smite-chips", groundPoint, (ctx, project) => drawChips(ctx, project, time, chips, seed)));
  }

  return items;
}

/** Side-view original player (vendored pixelfx smite, MIT) for the horizontal reference canvas. */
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
    mark: MARK,
    hit: HIT,
    topZ: TOP_Z,
    len: LEN,
    shockDur: SHOCK_DUR,
    shockRadius: SHOCK_R,
    gravity: G,
    duration: DURATION,
  }),
  hitPointOf,
  groundPointOf,
  markRadius,
  hammerTip,
  shockRadius,
  heatAt,
  chipsOf,
  dustOf,
});