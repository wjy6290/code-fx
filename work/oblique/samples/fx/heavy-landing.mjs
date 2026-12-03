// Sample — pixelfx impacts/heavy-landing, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/impacts/heavy-landing.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: the hero arrives with a jump and slams down, the floor
// dents and cracks under the feet, a fast ring of dust rolls out along the floor followed by a slower lumpier one,
// pebbles hop away and kick dust when they bounce, the toe of the shockwave flashes white for a frame or two, then
// everything settles.
//
// Oblique rebuild:
//   * the jump/landing is scene motion, not effect pixels: `export const scene = { caster: { moveAt } }` drives the
//     real scene host, so the caster has a real world-z parabola (0 -> PEAK -> 0) and real forward ground
//     displacement. The host draws the character (and its ground shadow) from those anchors;
//   * the impact is committed to the *actual* landing foot anchor, queried with
//     `resolveAnchor("caster", "feet", LAND_T)` — so the dust wave, the shockwave, the dent/cracks, the pebbles and
//     the grit all originate from the point the character really touches down at (not from a screen coordinate and
//     not from the t=0 feet position);
//   * every dust ring, crack and pebble is authored in world coordinates (a ground ring is a world circle that the
//     oblique projection squashes for free) and drawn through the host's `project`;
//   * pebbles/grit are closed-form ballistic bodies with a real height z(t): they are spawned slightly airborne at
//     impact, arc up, bounce once (heavy pebbles) and rest with z = 0 exactly from their landing time on. That is
//     why any frame can be rendered straight from its timestamp.
//
// The jump direction is fixed to world +x (the built-in caster's default "forward" / screen-right, BATCH1 contract
// section 5): `moveAt(t)` receives time only, so scene movement cannot be rotated per facing. The facing still
// rotates the caster sprite, the crack pattern and the dust fan; the shockwave itself is omnidirectional, so the
// sample reads correctly from every direction.

import { TAU, clamp, ease, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { ellipseFill, glowPx, groundDisc, groundRing, projectWorld, px, style, worldLine, worldPx } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/impacts/heavy-landing.js";

export const id = "heavy-landing";
export const name = "沉重落地";
export const referenceEffectId = "pixelfx:impacts/heavy-landing";
export const duration = 1.6;
export const loop = false;
export const defaultSeed = 14;
export const description =
  "角色起跳（真实 z 抛物线 + 前冲位移）→ 0.50s 以实际脚点落地：落地闪白 + 冲击环 + 地面凹陷裂纹 → 两圈尘埃顺次滚出、碎石带着高度弹跳落地 → 尘土沉降收尾。";

export const keyframes = Object.freeze([
  { t: 0.08, label: "起跳" },
  { t: 0.29, label: "腾空最高点" },
  { t: 0.5, label: "落地（实际脚点）" },
  { t: 0.58, label: "落地闪白 + 冲击环" },
  { t: 0.72, label: "第一圈尘埃" },
  { t: 0.92, label: "第二圈尘埃 / 碎石弹跳" },
  { t: 1.34, label: "尘土沉降" },
]);

// ---- timeline -----------------------------------------------------------------------------------
// The upstream actor falls in from negative time and lands at t ~ 0, then the 1.6 s landing FX plays out.
// Here the jump is part of the visible timeline: takeoff at 0.08 s, touchdown at 0.50 s, impact FX 0.50-1.60 s
// (the upstream post-landing dust ring durations are kept unscaled; only the recovery pose window is dropped).
const CASTER_START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster feet (BATCH1 contract section 5)
const JUMP_DIR = Object.freeze({ x: 1, y: 0 }); // fixed world-forward: moveAt(t) has no facing argument
const JUMP_DIST = 58; // world units of forward displacement
const LAUNCH_T = 0.08;
const LAND_T = 0.5;
const AIR_T = LAND_T - LAUNCH_T;
const PEAK_Z = 46;
const DURATION = 1.6;

/** The caster's scripted world feet position (scene.caster.moveAt): a real z parabola, 0 at both ends. */
export function casterMoveAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  const land = { x: CASTER_START.x + JUMP_DIR.x * JUMP_DIST, y: CASTER_START.y + JUMP_DIR.y * JUMP_DIST, z: 0 };
  if (time <= LAUNCH_T) return { x: CASTER_START.x, y: CASTER_START.y, z: 0 };
  if (time >= LAND_T) return land;
  const p = (time - LAUNCH_T) / AIR_T;
  return { x: CASTER_START.x + JUMP_DIR.x * JUMP_DIST * p, y: CASTER_START.y + JUMP_DIR.y * JUMP_DIST * p, z: 4 * PEAK_Z * p * (1 - p) };
}

/** Scene descriptor consumed by the gallery host (`work/oblique/scene`): makes the caster really jump and land. */
export const scene = Object.freeze({ caster: Object.freeze({ moveAt: casterMoveAt }) });

/** Where the blast is committed: the caster's feet *at the landing instant* (host anchor, else the script). */
export function impactCenter(resolveAnchor) {
  return anchorOf(resolveAnchor, "caster", "feet", LAND_T, casterMoveAt(LAND_T));
}

// ---- palette / helpers --------------------------------------------------------------------------
const C = Object.freeze(["#1c1a24", "#2f2a3a", "#4a4258", "#6b6280", "#9088a4", "#bdb6cc", "#e6e1ee"]);
const STONE = Object.freeze({ body: "#4a3f69", light: "#6f6395", lip: "#9088a4", shade: "#2f2a3a" });
const DUST = mixHex("#8a8496", C[5], 0.4);
const LIT = mixHex(DUST, "#ffffff", 0.3);
const SOOT = "#0b0a10";
const G = 280; // world units / s^2 — steeper than real gravity, tuned so pebbles land inside the effect

const DUST_RINGS = Object.freeze([
  { t0: 0.01, dur: 0.45, r1: 34, bandW: 5.5, k0: 0.8 },
  { t0: 0.12, dur: 0.82, r1: 27, bandW: 7, k0: 0.72 },
]);

const rightOf = (facing) => ({ x: -facing.y, y: facing.x });
const facingAngle = (facing) => Math.atan2(facing.y, facing.x);

/** Alpha ramp for the very last frames of the one-shot: content is still visible at duration - 1/100 s. */
const tailFade = (t) => clamp((DURATION - t) / 0.06);

// ---- closed-form ballistic bodies ---------------------------------------------------------------

/**
 * A world-space ballistic body thrown from the ground plane: z(t) is a real parabola, optional one bounce,
 * then rests with z = 0 exactly. `groundAt(t)` is its ground position (x/y), which freezes on the last landing.
 */
function ballistic({ spawnT, x0, y0, vx, vy, vz, z0 = 0, g = G, bounce = 0 }) {
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * g * z0)) / g;
  const vz2 = bounce > 0 ? bounce * vz : 0;
  const tg2 = bounce > 0 ? (2 * vz2) / g : 0;
  const landT = spawnT + tg1 + tg2;
  const p1 = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: p1.x + vx * tg2, y: p1.y + vy * tg2 };
  return {
    spawnT,
    x0,
    y0,
    z0,
    vx,
    vy,
    vz,
    g,
    tg1,
    tg2,
    landT,
    peakZ: z0 + (vz * vz) / (2 * g),
    rest,
    firstLand: p1,
    zAt(t) {
      const age = t - spawnT;
      if (age <= 0) return z0;
      if (age <= tg1) return Math.max(0, z0 + vz * age - 0.5 * g * age * age);
      if (age <= tg1 + tg2) {
        const a2 = age - tg1;
        return Math.max(0, vz2 * a2 - 0.5 * g * a2 * a2);
      }
      return 0;
    },
    groundAt(t) {
      const age = t - spawnT;
      if (age <= 0) return { x: x0, y: y0 };
      if (age <= tg1) return { x: x0 + vx * age, y: y0 + vy * age };
      if (age <= tg1 + tg2) {
        const a2 = age - tg1;
        return { x: p1.x + vx * a2, y: p1.y + vy * a2 };
      }
      return { x: rest.x, y: rest.y };
    },
  };
}

/** 12 pebbles: spawned slightly airborne at impact, hop out radially, heavy ones bounce once. */
export function pebblesOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const center = impactCenter(resolveAnchor);
  const f = normalizeFacing(facing);
  const fa = facingAngle(f);
  return Array.from({ length: 12 }, (_, i) => {
    const big = i % 4 === 0;
    const a = fa * 0.18 + (i / 12) * TAU + randRange(S, i, 1, -0.18, 0.18);
    const d0 = randRange(S, i, 2, 1.5, 4.5);
    const speed = randRange(S, i, 3, 18, big ? 34 : 46);
    const vz = randRange(S, i, 4, 68, 104);
    const bounce = i % 3 === 0 ? 0.35 : 0;
    const body = ballistic({
      spawnT: LAND_T,
      x0: center.x + Math.cos(a) * d0,
      y0: center.y + Math.sin(a) * d0,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      vz,
      z0: randRange(S, i, 5, 1.2, 5),
      bounce,
    });
    return {
      i,
      big,
      size: big ? 2 : 1,
      color: C[rand(S, i, 6) > 0.5 ? 3 : 2],
      glint: rand(S, i, 7) > 0.4,
      spin: randRange(S, i, 8, 0, TAU),
      spinV: randRange(S, i, 9, -14, 14),
      heat: big && rand(S, i, 10) > 0.55 ? randRange(S, i, 11, 0.25, 0.7) : 0,
      ...body,
    };
  });
}

/** 20 grit specks: fast low chips with the same closed-form flight, they do not bounce. */
export function gritOf(resolveAnchor, facing = { x: 1, y: 0 }, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const center = impactCenter(resolveAnchor);
  const f = normalizeFacing(facing);
  const fa = facingAngle(f);
  return Array.from({ length: 20 }, (_, i) => {
    const a = -Math.PI / 2 + fa * 0.2 + randRange(S, i, 31, -1.35, 1.35) + (i % 2 ? Math.PI : 0);
    const speed = randRange(S, i, 32, 14, 42);
    return {
      i,
      color: C[rand(S, i, 33) > 0.78 ? 4 : 3],
      ...ballistic({
        spawnT: LAND_T,
        x0: center.x + Math.cos(a) * randRange(S, i, 34, 1, 4),
        y0: center.y + Math.sin(a) * randRange(S, i, 35, 1, 4),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed * 0.8,
        vz: randRange(S, i, 36, 40, 95),
        z0: randRange(S, i, 37, 0.5, 2),
      }),
    };
  });
}

// ---- drawing: floor marks, flash, shockwave -----------------------------------------------------

function drawScar(ctx, project, t, center, facing, seed) {
  const u = t - LAND_T;
  if (u < 0) return;
  const fade = tailFade(t);
  const S = sanitizeSeed(seed, defaultSeed);
  // the shallow dish under the feet, scuffed lips either side of it
  groundDisc(ctx, project, center, 7.5, {
    step: 1,
    alphaAt: (d) => (d < 0.45 ? 0.55 : 0.34) * fade,
    colorAt: (d, wx, wy) => {
      const n = rand(S, Math.round(wx * 3), Math.round(wy * 3), 41);
      return d < 0.35 ? SOOT : n > 0.7 ? C[1] : C[0];
    },
  });
  groundRing(ctx, project, center, { radius: 7.2, color: STONE.lip, alpha: 0.32 * fade });
  groundRing(ctx, project, center, { radius: 5.6, color: STONE.shade, alpha: 0.4 * fade });
  // cracks racing out from the feet (grown over the first 0.1 s); a light dust lip makes them read on the
  // dark floor, with a dark core so they still cut into the dent
  const grow = ease.outCubic(clamp(u / 0.1));
  const fa = facingAngle(normalizeFacing(facing));
  for (let c = 0; c < 6; c++) {
    const ang = fa * 0.35 + (c / 6) * TAU + randRange(S, c, 51, -0.22, 0.22);
    const len = randRange(S, c, 52, 5.5, 12.5) * grow;
    let prev = center;
    const segs = 4;
    for (let k = 1; k <= segs; k++) {
      const d = (len * k) / segs;
      const wob = randRange(S, c * 11 + k, 53, -1.1, 1.1);
      const wp = { x: center.x + Math.cos(ang) * d - Math.sin(ang) * wob, y: center.y + Math.sin(ang) * d + Math.cos(ang) * wob, z: 0 };
      worldLine(ctx, project, prev, wp, C[4], 0.5 * fade);
      worldLine(ctx, project, prev, wp, SOOT, 0.75 * fade);
      worldPx(ctx, project, wp, C[5], 0.55 * fade);
      prev = wp;
    }
  }
}

function drawLandingFlash(ctx, project, t, center, facing, seed) {
  const u = t - LAND_T;
  if (u < 0 || u > 0.22) return;
  const f = normalizeFacing(facing);
  const right = rightOf(f);
  const S = sanitizeSeed(seed, defaultSeed);
  // the thud: a flat streak of light along the floor for a frame or two
  if (u < 0.07) {
    const k = 1 - u / 0.07;
    for (let off = -2; off <= 2; off++) {
      const z = 0.3 + Math.abs(off) * 0.5;
      const len = 20 - Math.abs(off) * 2;
      worldLine(
        ctx,
        project,
        { x: center.x - right.x * len, y: center.y - right.y * len, z },
        { x: center.x + right.x * len, y: center.y + right.y * len, z },
        off === 0 ? "#ffffff" : LIT,
        (0.55 + 0.3 * k) * k,
      );
    }
    groundDisc(ctx, project, center, 5, {
      step: 1,
      alphaAt: (d) => (0.95 - 0.55 * d) * k,
      colorAt: () => "#ffffff",
    });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + rand(S, i, 61) * 0.5;
      const p = projectWorld(project, { x: center.x + Math.cos(a) * 8, y: center.y + Math.sin(a) * 8, z: 0.5 });
      px(ctx, p.x, p.y, i % 2 ? "#ffffff" : LIT, 0.9 * k);
    }
  }
  // the shockwave: one crisp white ring riding out ahead of the dust
  const q = clamp(u / 0.22);
  if (q < 1) {
    const r = 4 + 30 * ease.outCubic(q);
    groundRing(ctx, project, center, { radius: r, color: "#ffffff", alpha: (1 - q) * 0.9, thickness: 2 });
    groundRing(ctx, project, center, { radius: r * 0.82, color: LIT, alpha: (1 - q) * 0.55 });
    groundRing(ctx, project, center, { radius: r * 1.12, color: C[5], alpha: (1 - q) * 0.3 });
  }
  const g = clamp(1 - u / 0.16);
  if (g > 0) {
    const p = projectWorld(project, center);
    glowPx(ctx, p.x, p.y - 1, 4 + 10 * g, LIT, 0.5 * g);
    glowPx(ctx, p.x, p.y - 1, 2 + 4 * g, "#ffffff", 0.6 * g);
  }
}

/** A soft dust annulus hugging the floor: the oblique projection squashes the world circle for free. */
function drawFloorBand(ctx, project, center, radius, width, alpha, seed, salt) {
  if (alpha <= 0.02 || radius < 1) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const outer = radius + width * 1.4;
  groundDisc(ctx, project, center, outer, {
    step: 2,
    z: 0.2,
    alphaAt(u) {
      const d = u * outer;
      const band = Math.exp(-Math.pow((d - radius) / width, 2));
      return clamp(band * alpha * 0.72 + (d < radius ? alpha * 0.1 : 0));
    },
    colorAt(u, wx, wy) {
      const d = u * outer;
      const n = rand(S, Math.round(wx), Math.round(wy), salt);
      if (d < radius * 0.8) return n > 0.5 ? C[2] : C[1];
      return n > 0.95 ? LIT : n > 0.45 ? DUST : C[3];
    },
  });
}

function drawDustWaveGround(ctx, project, t, center, facing, seed) {
  const u = t - LAND_T;
  if (u < 0) return;
  const fade = tailFade(t);
  DUST_RINGS.forEach((ring, ri) => {
    const g = (u - ring.t0) / ring.dur;
    if (g <= 0 || g >= 1) return;
    const r = 6 + ring.r1 * ease.outCubic(g);
    const k = ring.k0 * Math.pow(1 - g, 1.2) * Math.min(1, g / 0.06) * fade;
    drawFloorBand(ctx, project, center, r, ring.bandW * (1 + g * 0.7), k * 0.95, seed, 71 + ri * 10);
    // the fast ring's leading edge is a crisp lit band on the floor
    if (ri === 0 && g < 0.8) {
      const a = Math.pow(1 - g / 0.8, 1.2) * 0.55 * fade;
      groundRing(ctx, project, center, { radius: r + 2, color: LIT, alpha: a });
      groundRing(ctx, project, center, { radius: r + 1, color: DUST, alpha: a * 0.7 });
    }
  });
}

// ---- drawing: dust puffs / grit / pebbles ------------------------------------------------------

function drawPuff(ctx, project, wp, r, alpha, color = DUST, lit = LIT) {
  if (alpha <= 0.02 || r <= 0.5) return;
  const p = projectWorld(project, wp);
  ellipseFill(ctx, p.x, p.y, r, r * 0.8, color, Math.min(1, alpha));
  if (alpha > 0.25) ellipseFill(ctx, p.x - r * 0.22, p.y - r * 0.28, r * 0.6, r * 0.45, lit, Math.min(1, alpha * 0.7));
}

function drawDustPuffs(ctx, project, t, center, facing, seed, half = "both") {
  const u = t - LAND_T;
  if (u < 0 || u > 1.02) return;
  const fade = tailFade(t);
  const S = sanitizeSeed(seed, defaultSeed);
  const fa = facingAngle(normalizeFacing(facing));
  const pick = (wp) => half === "both" || (half === "far" ? wp.y < center.y : wp.y >= center.y);
  // puffs riding each ring out along the floor: a rolling wall of dust with real height
  DUST_RINGS.forEach((ring, ri) => {
    const g = (u - ring.t0) / ring.dur;
    if (g <= 0 || g >= 1) return;
    const r = 6 + ring.r1 * ease.outCubic(g);
    const n = ri === 0 ? 40 : 32;
    for (let i = 0; i < n; i++) {
      const salt = 100 + ri * 60;
      const a = ri * 0.4 + (i / n) * TAU + fa * 0.08 + randRange(S, i, salt, -0.1, 0.1);
      const rr = r * randRange(S, i, salt + 1, 0.86, 1.16);
      const billow = randRange(S, i, salt + 2, 0.4, 1.15);
      const z = 1 + billow * (2.5 + 9 * g) + randRange(S, i, salt + 3, 0, 2.5);
      const size = (ri === 0 ? 2.6 : 3.4) * (1 + 0.55 * g) * randRange(S, i, salt + 4, 0.65, 1.25);
      const lit = rand(S, i, salt + 5) > 0.42;
      const alpha = ring.k0 * Math.pow(1 - g, 1.05) * Math.min(1, g / 0.08) * fade * randRange(S, i, salt + 6, 0.55, 1);
      const wp = { x: center.x + Math.cos(a) * rr, y: center.y + Math.sin(a) * rr, z };
      if (!pick(wp)) continue;
      drawPuff(ctx, project, wp, size, alpha, lit ? LIT : DUST);
    }
    // a lower trailing haze behind the wall
    for (let i = 0; i < 14; i++) {
      const salt = 240 + ri * 30;
      const a = ri * 0.4 + (i / 14) * TAU + randRange(S, i, salt, -0.25, 0.25);
      const rr = r * randRange(S, i, salt + 1, 0.55, 0.88);
      const z = 0.8 + randRange(S, i, salt + 2, 0, 3.5);
      const wp = { x: center.x + Math.cos(a) * rr, y: center.y + Math.sin(a) * rr, z };
      if (!pick(wp)) continue;
      const alpha = ring.k0 * Math.pow(1 - g, 1.3) * Math.min(1, g / 0.12) * fade * 0.35;
      drawPuff(ctx, project, wp, randRange(S, i, salt + 3, 2.2, 4.2) * (1 + g), alpha, DUST);
    }
  });
  // a low cloud at the feet that rises a little and hangs
  for (let i = 0; i < 16; i++) {
    const t0 = 0.012 + rand(S, i, 140) * 0.09;
    const age = u - t0;
    if (age < 0) continue;
    const life = randRange(S, i, 141, 0.5, 0.9);
    if (age > life) continue;
    const k = (1 - age / life) * fade;
    const s = rand(S, i, 142) > 0.5 ? 1 : -1;
    const up = i < 9;
    const wp = {
      x: center.x + s * randRange(S, i, 143, 1, 9) + s * age * 5,
      y: center.y + randRange(S, i, 144, -5, 5) + age * 3,
      z: 1.2 + (up ? ease.outCubic(age / 0.5) * randRange(S, i, 145, 8, 22) : randRange(S, i, 146, 1, 5)),
    };
    if (!pick(wp)) continue;
    drawPuff(ctx, project, wp, randRange(S, i, 147, 3.4, 6.2) * (1 + age * 0.5), k * 0.62, rand(S, i, 148) > 0.55 ? LIT : DUST);
  }
}

function drawGrit(ctx, project, t, specs) {
  const fade = tailFade(t);
  for (const spec of specs) {
    if (t < spec.spawnT) continue;
    const pos = spec.groundAt(t);
    const z = spec.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    const k = z > 0.3 ? 1 : 0.45;
    style(ctx, spec.color, k * fade);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    if (z > 2) {
      style(ctx, C[5], 0.35 * fade);
      ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) + 1, 1, 1);
    }
  }
}

function drawPebble(ctx, project, t, spec, seed) {
  if (t < spec.spawnT) return;
  const fade = tailFade(t);
  const S = sanitizeSeed(seed, defaultSeed);
  const pos = spec.groundAt(t);
  const z = spec.zAt(t);
  const p = projectWorld(project, { x: pos.x, y: pos.y, z });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const size = spec.size;
  if (z > 0.6) {
    // airborne pebble with a little motion streak for the fast ones
    style(ctx, spec.color, fade);
    ctx.fillRect(X - (size > 1 ? 1 : 0), Y - size, size * 2, size + 1);
    style(ctx, C[5], 0.85 * fade);
    ctx.fillRect(X, Y - size, 1, 1);
    const prev = projectWorld(project, { x: pos.x - spec.vx * 0.02, y: pos.y - spec.vy * 0.02, z: z + spec.vz * 0.02 });
    style(ctx, spec.color, 0.35 * fade);
    ctx.fillRect(Math.round(prev.x), Math.round(prev.y), 1, 1);
    if (spec.heat > 0) {
      const heat = clamp(spec.heat - (t - spec.spawnT) * 0.35);
      if (heat > 0.05) glowPx(ctx, X, Y, 3 + 3 * heat, "#ffc23d", 0.28 * heat);
    }
  } else {
    // resting: a small chipped stone with a lit top facet
    style(ctx, C[0], fade);
    ctx.fillRect(X - size, Y - 1, size * 2 + 1, 2);
    style(ctx, spec.color, fade);
    ctx.fillRect(X - size + 1, Y - 2, size * 2 - 1, 1);
    if (spec.glint) {
      style(ctx, C[5], 0.8 * fade);
      ctx.fillRect(X, Y - 2, 1, 1);
    }
    if (spec.heat > 0) {
      const heat = clamp(spec.heat - (t - spec.landT) * 0.25);
      if (heat > 0.03) {
        glowPx(ctx, X, Y - 1, 2 + 3 * heat, "#ff8a2a", 0.22 * heat);
        style(ctx, "#ff8a2a", 0.6 * heat * fade);
        ctx.fillRect(X, Y - 1, 1, 1);
      }
    }
  }
  // landing puff: the pebble kicks a little dust when it comes back down
  if (t >= spec.landT && t < spec.landT + 0.35) {
    const age = t - spec.landT;
    const k = (1 - age / 0.35) * fade;
    const lift = randRange(S, spec.i, 160, 0.6, 2.4) * age;
    drawPuff(ctx, project, { x: pos.x, y: pos.y, z: 0.8 + lift }, 2 + age * 7, 0.5 * k, DUST);
  }
}

// ---- sample contract ---------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the one-shot is empty from its duration on.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const resolveAnchor = options.resolveAnchor;
  const center = impactCenter(resolveAnchor);
  const groundPoint = { x: center.x, y: center.y };
  const items = [];

  // The effect owns the landing onward: before touchdown the host plays the caster's jump from scene.moveAt.
  if (time < LAND_T) return items;
  const u = time - LAND_T;

  // ---- ground layer: dent/cracks, landing flash + shockwave, rolling dust bands --------------------
  items.push({
    id: "heavy-landing-scar",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawScar(ctx, project, time, center, facing, seed);
    },
  });
  if (u <= 0.22) {
    items.push({
      id: "heavy-landing-flash",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawLandingFlash(ctx, project, time, center, facing, seed);
      },
    });
  }
  if (u <= 0.98) {
    items.push({
      id: "heavy-landing-dust-wave",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawDustWaveGround(ctx, project, time, center, facing, seed);
      },
    });
  }

  // ---- world layer: airborne dust, grit, pebbles --------------------------------------------------
  // The far half of the rolling dust is handed to the caster's back layer (drawn before the sprite), the
  // near half stays a normal world item, so the character reads as standing inside the dust wave.
  if (u <= 1.02) {
    items.push({
      id: "heavy-landing-dust-back",
      layer: "world",
      groundPoint,
      actor: "caster",
      relativeOrder: -1,
      draw(ctx, project) {
        drawDustPuffs(ctx, project, time, center, facing, seed, "far");
      },
    });
    items.push({
      id: "heavy-landing-dust",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawDustPuffs(ctx, project, time, center, facing, seed, "near");
      },
    });
  }
  if (u <= 0.9) {
    const grit = gritOf(resolveAnchor, facing, seed);
    items.push({
      id: "heavy-landing-grit",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawGrit(ctx, project, time, grit);
      },
    });
  }
  const pebbles = pebblesOf(resolveAnchor, facing, seed);
  for (const spec of pebbles) {
    if (time < spec.spawnT) continue;
    const pos = spec.groundAt(time);
    items.push({
      id: `heavy-landing-pebble-${spec.i}`,
      layer: "world",
      groundPoint: { x: pos.x, y: pos.y },
      draw(ctx, project) {
        drawPebble(ctx, project, time, spec, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx heavy-landing, MIT) for the horizontal reference canvas. */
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
    casterStart: CASTER_START,
    jumpDir: JUMP_DIR,
    jumpDist: JUMP_DIST,
    launchT: LAUNCH_T,
    landT: LAND_T,
    airT: AIR_T,
    peakZ: PEAK_Z,
    duration: DURATION,
    dustRings: DUST_RINGS,
  }),
  moveAt: casterMoveAt,
  impactCenter,
  pebblesOf,
  gritOf,
  ballistic,
});