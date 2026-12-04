// Sample — pixelfx pickups/chest-open, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/pickups/chest-open.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT; the collection pop / glints follow Sprite Fusion's pickup, MIT, Copyright (c) 2026
// Hugo Duprez). Beats kept: the banded chest rattles while gold light leaks from its seam, the lid kicks open
// with a spring, rays fan out of the mouth, twelve coins and four gems arc out, bounce, glint while they rest
// and are collected outward-in, then the empty chest dissolves from the lid down into rising gold dust.
// 4.6 s one-shot, unchanged.
//
// Oblique rebuild:
//   * the chest is a *world prop*: a fixed world ground point (victim's feet at t=0 + a fixed offset) with a
//     real 3D-ish box — the front face is drawn as a vertical quad above the ground anchor, the open top is the
//     projected top-plane and the lid swings back in height z. Everything is built from perspective-free
//     world corners projected through the host camera, so it reads as a box standing on the oblique floor;
//   * the floor shadow and the warm gold pools are `layer:"ground"` items pinned to that same world point;
//   * coins/gems are *closed-form world ballistics*: launched out of the mouth in the ground plane with a
//     vertical z velocity, gravity in z, three decaying bounces, then resting flat; their shadows stay on the
//     ground at each coin's own (x, y) and shrink as it rises; collection (fixed per-coin times, outward-in)
//     lifts them in z, flashes white, and pops a ring at the coin's ground point;
//   * the dissolve at the end is pre-computed once from the same chest rasteriser (static geometry, no state),
//     so it is jump-safe: bits rise and fade on a delay derived from each bit's row.
//
// One-shot contract: `t < 0` is treated as 0; `t >= duration` returns an empty array (the suite asserts the
// full lifecycle: rattle → open → loot → collect → dissolve → cleared).

import { TAU, clamp, ease, fitPalette, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { ellipseFill, ellipseRing, glowPx, groundDisc, px, rect, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/pickups/chest-open.js";

export const id = "chest-open";
export const name = "开宝箱";
export const referenceEffectId = "pixelfx:pickups/chest-open";
export const duration = 4.6;
export const loop = false;
export const defaultSeed = 3;
export const description =
  "固定世界点的宝箱：先是箱体带着缝里漏出的金光颤动蓄力，盖子弹簧式弹开、光扇从箱口向上散开；金币与宝石从箱口沿世界抛物线飞出、落地弹跳、静止闪亮，然后被由外向内逐枚收走（白光+地面光环）；空箱最后从上到下化成上升的金尘消散。4.6s 一次性。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "箱体颤动蓄力 / 缝光渐亮" },
  { t: 0.62, label: "最后一次震颤 / 盖子离缝" },
  { t: 0.9, label: "盖子弹开 / 光扇与光闸爆发" },
  { t: 1.35, label: "金币宝石飞出箱口" },
  { t: 2.1, label: "掉落物落地弹跳 / 静止闪亮" },
  { t: 2.62, label: "由外向内收走掉落物" },
  { t: 3.36, label: "空箱从上到下化成金尘" },
  { t: 4.5, label: "金尘散尽 / 结束清理" },
]);

// ---- fixed world anchor ---------------------------------------------------------------------------

/** The chest stands this far (world units) from the victim's feet *at t = 0* — a fixed world point. */
export const CHEST_OFFSET = Object.freeze({ x: -34, y: 14 });

/** Fixed world ground point under the chest. Queries the anchor only at t=0, so a moving actor cannot drag it. */
export function chestPointOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "target", "feet", 0, { x: 82, y: -30, z: 0 });
  return { x: feet.x + CHEST_OFFSET.x, y: feet.y + CHEST_OFFSET.y, z: 0 };
}

// ---- timeline (upstream beats, seconds) -----------------------------------------------------------

const DUR = 4.6;
const T_OPEN = 0.8;
const T_COLLECT = 2.55;
const T_POOF = 3.3;
const RATTLES = Object.freeze([
  [0.1, 0.4],
  [0.32, 0.62],
  [0.5, 0.8],
  [0.64, 1],
]);

// ---- chest geometry (world units / projected design pixels) ---------------------------------------

const HW = 14; // half width in design px (world x projects 1:1)
const HD = 8; // half depth in world y
const HH = 12; // height in world z
const FH = Math.round(0.85 * HH); // front face height in design px (10)
const DP = Math.round(0.55 * 2 * HD); // top face depth in design px (9)
const TOP_Y = -FH; // local y of the front face top / front rim
const BACK_Y = -FH - DP; // local y of the back rim (lid hinge)
const LID_LEN = 2 * HD; // lid length in world units (16)
const LID_MAX = 1.98; // upstream open angle (rad)

// palette indices (upstream defaults)
const PAL = fitPalette(original.meta.options.palette, 8); // gold ramp
const WOOD = fitPalette(original.meta.options.wood, 7);
const IRON = ["#0e0d16", "#1d1c28", "#2f2e3e", "#474658", "#6a6a7e", "#9898ac"].map((c) => c);
const INK = "#0b0810";
const DUST = "#5e5068";
const STRAPS = [-9, 7];
const GEMS = [
  ["#2a0612", "#6e0f2a", "#b81c3c", "#f0405a", "#ff8a96", "#ffd2d6"],
  ["#06200f", "#0f4a26", "#1a8040", "#34c060", "#8af0a0", "#d8ffe0"],
  ["#0a1030", "#142a70", "#2050c0", "#3a8cf0", "#8ccaff", "#dcf0ff"],
  ["#1a0a2a", "#3e1466", "#6a28a8", "#a050e0", "#d09cff", "#f0e0ff"],
].map((ramp) => ramp.map((c) => c));

const GRAVITY = 150; // world z units / s^2 for the loot arcs
const LOOT_COINS = 12;
const LOOT_GEMS = 4;

// ---- pure time functions (the single source of truth for the sample and the tests) ----------------

/** Chest shake at effect-local time t: { dx (design px), hop (design px), lid (rad jitter) }. */
export function shakeAt(t) {
  let dx = 0;
  let hop = 0;
  let lid = 0;
  for (const [t0, s] of RATTLES) {
    const u = t - t0;
    if (u < 0 || u > 0.18) continue;
    const e = 1 - u / 0.18;
    dx += Math.sin(u * 90) * 1.6 * s * e;
    if (u < 0.06 && s > 0.5) hop = 1;
    lid = Math.max(lid, Math.max(0, Math.sin(u * 38)) * 0.13 * s * e);
  }
  if (t >= T_OPEN && t < T_OPEN + 0.08) hop = 1;
  // the last strain: the lid creeps up off the seam just before it bursts open
  const strain = smooth(T_OPEN - 0.14, T_OPEN, t);
  if (t < T_OPEN) {
    lid = Math.max(lid, 0.07 * strain);
    if (strain > 0.2) dx += (Math.floor(t * 60) % 2 ? 1 : -1) * 0.6;
  }
  return { dx: Math.round(dx), hop, lid };
}

/** Lid angle at effect-local time t (radians): rattle jitter before the burst, then a damped spring. */
export function lidAngleAt(t) {
  const shake = shakeAt(t);
  if (t < T_OPEN) return shake.lid;
  const u = t - T_OPEN;
  const w = 30;
  const z = 0.55;
  const wd = w * Math.sqrt(1 - z * z);
  return LID_MAX * (1 - Math.exp(-z * w * u) * (Math.cos(wd * u) + ((z * w) / wd) * Math.sin(wd * u)));
}

/** Strength of the light inside the chest (0..1.35): builds through the rattles, flares as the lid goes, fades. */
export function innerGlowAt(t) {
  if (t < T_OPEN) {
    let k = 0.1 + 0.45 * smooth(0, T_OPEN, t) + 0.5 * smooth(T_OPEN - 0.14, T_OPEN, t);
    for (const [t0, s] of RATTLES) if (t > t0) k += 0.45 * s * Math.exp(-(t - t0) * 9);
    return k;
  }
  return (0.62 + 0.3 * Math.exp(-(t - T_OPEN) * 5)) * (1 - smooth(T_COLLECT - 0.3, T_POOF, t)) + 0.05 * Math.sin(t * 9);
}

/** Per-seed static parameters: rays and the loot launch table (closed-form, no simulation state). */
function paramsOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const rays = Array.from({ length: 9 }, (_, i) => {
    const u = (i / 8) * 2 - 1;
    return {
      a: u * 1.05 + randRange(S, i, 40, -0.06, 0.06),
      len: randRange(S, i, 41, 46, 64) * (1.2 - 0.4 * Math.abs(u)),
      w: randRange(S, i, 42, 0.035, 0.08),
      d: randRange(S, i, 43, 0, 0.06),
      f: randRange(S, i, 44, 5, 10),
      ph: randRange(S, i, 45, 0, TAU),
    };
  });
  const loot = [];
  for (let i = 0; i < LOOT_COINS + LOOT_GEMS; i += 1) {
    const gem = i >= LOOT_COINS;
    const gemIdx = (i - LOOT_COINS) % GEMS.length;
    const s = i % 2 ? 1 : -1;
    const spread = randRange(S, i, 1, 0.18, 0.72); // radians off the forward (+y) axis
    const speedH = randRange(S, i, 2, 26, 40);
    loot.push({
      i,
      gem,
      ramp: gem ? GEMS[gemIdx] : PAL,
      x0: randRange(S, i, 3, -5, 5), // local launch offset from the mouth (world units)
      y0: 2,
      z0: HH + 1,
      vx: s * Math.sin(spread) * speedH,
      vy: Math.cos(spread) * speedH,
      vz: randRange(S, i, 4, 46, 64),
      r: gem ? 3.1 : 3.4,
      spin0: randRange(S, i, 5, 0, TAU),
      spinRate: (s > 0 ? 1 : -1) * randRange(S, i, 6, 9, 16),
      t0: T_OPEN + 0.03 + randRange(S, i, 7, 0, 0.2),
      ph: rand(S, i, 8),
    });
  }
  // collected from the outside in (upstream sorts by |horizontal speed| desc), fixed times
  [...loot]
    .sort((a, b) => Math.hypot(b.vx, b.vy) - Math.hypot(a.vx, a.vy))
    .forEach((it, k) => {
      it.pop = T_COLLECT + k * 0.04 + randRange(S, it.i, 9, 0, 0.02);
    });
  return { S, rays, loot };
}

const PROBE_SEED = defaultSeed;
const _probe = paramsOf(PROBE_SEED);

/** Closed-form loot table for a seed (exposed for tests/telemetry). */
export function lootTable(seed = defaultSeed) {
  return paramsOf(seed).loot;
}

/** Closed-form ray table for a seed. */
export function raysOf(seed = defaultSeed) {
  return paramsOf(seed).rays;
}

/** Ray visibility weight for ray r at time t. */
export function rayWeightAt(r, t) {
  const u = t - T_OPEN - r.d;
  if (u < 0) return 0;
  return ease.outCubic(clamp(u / 0.1)) * (1 - smooth(1.0, 2.1, u)) * (0.72 + 0.28 * Math.sin(t * r.f + r.ph));
}

/**
 * World state of loot item `it` at effect-local time t (closed form, jump-safe).
 * phase: "idle" | "air" | "rest" | "collect" | "gone"; world is the item centre (z included);
 * lift is the collection lift in z; white true for the collect flash.
 */
export function lootStateAt(it, t) {
  if (t < it.t0) return { phase: "idle", world: { x: 0, y: 0, z: 0 }, lift: 0, white: false, bounces: 0 };
  if (t >= it.pop + 0.13) return { phase: "gone", world: { x: 0, y: 0, z: 0 }, lift: 0, white: false, bounces: 0 };
  const end = Math.min(t, it.pop);
  let age = end - it.t0;
  let x = it.x0;
  let y = it.y0;
  let z = it.z0;
  let vx = it.vx;
  let vy = it.vy;
  let vz = it.vz;
  let bounces = 0;
  let rest = false;
  for (;;) {
    const disc = vz * vz + 2 * GRAVITY * z;
    const tau = (vz + Math.sqrt(Math.max(0, disc))) / GRAVITY; // time until z hits 0
    if (age <= tau) {
      x += vx * age;
      y += vy * age;
      z = z + vz * age - 0.5 * GRAVITY * age * age;
      vz -= GRAVITY * age;
      break;
    }
    age -= tau;
    x += vx * tau;
    y += vy * tau;
    z = 0;
    if (bounces >= 3 || Math.abs(vz) < 7) {
      rest = true;
      z = 0.6;
      break;
    }
    vz = -vz * 0.42;
    vx *= 0.5;
    vy *= 0.5;
    bounces += 1;
  }
  const lift = t >= it.pop ? 6 * ease.outCubic(clamp((t - it.pop) / 0.1)) : 0;
  return {
    phase: t >= it.pop ? "collect" : rest ? "rest" : "air",
    world: { x, y, z: z + lift },
    lift,
    white: t >= it.pop && t < it.pop + 0.095,
    bounces,
    age: end - it.t0,
  };
}

/** Collection rings present at time t (started when a loot item vanished, 0.3 s life). */
export function collectionRingsAt(loot, t) {
  const out = [];
  for (const it of loot) {
    const t0 = it.pop + 0.13;
    const age = t - t0;
    if (age < 0 || age > 0.3) continue;
    const st = lootStateAt(it, it.pop); // state just before it vanished (its resting/flying spot)
    out.push({ i: it.i, gem: it.gem, ramp: it.ramp, t0, age, k: age / 0.3, world: { x: st.world.x, y: st.world.y, z: Math.max(0.6, st.world.z) } });
  }
  return out;
}

// ---- drawing helper: a translating context ---------------------------------------------------------
//
// Chest art is authored in local design coordinates around the projected front-bottom-centre of the chest;
// this proxy shifts every fill by the chest's integer screen origin, so the art can be written once and the
// world anchor (which a host may move) is applied at draw time. Only the 2D surface used by lib/pixel.mjs.

function offsetContext(ctx, ox, oy) {
  const t = {
    fillRect(x, y, w, h) {
      ctx.fillRect(Math.round(x) + ox, Math.round(y) + oy, Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
    },
    save() {
      if (typeof ctx.save === "function") ctx.save();
    },
    restore() {
      if (typeof ctx.restore === "function") ctx.restore();
    },
    beginPath() {
      if (typeof ctx.beginPath === "function") ctx.beginPath();
    },
  };
  const forward = (name, fallback) => ({
    get: () => (ctx[name] === undefined ? fallback : ctx[name]),
    set: (value) => {
      ctx[name] = value;
    },
  });
  Object.defineProperty(t, "fillStyle", forward("fillStyle", "#fff"));
  Object.defineProperty(t, "globalAlpha", forward("globalAlpha", 1));
  Object.defineProperty(t, "globalCompositeOperation", forward("globalCompositeOperation", "source-over"));
  return t;
}

/** Scanline fill of a screen-space polygon in whole design pixels. */
function fillPolygonPx(ctx, points, colorAt) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y += 1) {
    const cy = y + 0.5;
    const xs = [];
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      if ((a[1] <= cy && b[1] > cy) || (b[1] <= cy && a[1] > cy)) {
        xs.push(a[0] + ((b[0] - a[0]) * (cy - a[1])) / (b[1] - a[1]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const xa = Math.round(xs[i]);
      const xb = Math.round(xs[i + 1]);
      for (let x = xa; x <= xb; x += 1) {
        const c = colorAt(x, y);
        if (!c) continue;
        style(ctx, c.color, c.alpha ?? 1);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
}

// ---- drawing: the chest (local design coordinates) ------------------------------------------------

/** The gold hoard inside the open top: a mound that only rises above the rim as the lid opens. */
function paintHoard(ctx, glow, lidAngle) {
  const openLift = smooth(0.25, 1.2, lidAngle);
  const rise = 3 * openLift + 1.5 * clamp(glow - 0.4, 0, 1) * openLift;
  const heat = (k) => PAL[clamp(Math.round(k + glow * 2.2), 0, 7)];
  const topRow = Math.round(BACK_Y - rise);
  for (let y = topRow; y <= TOP_Y - 1; y += 1) {
    const u = (y - topRow) / Math.max(1, TOP_Y - 1 - topRow); // 0 crown .. 1 front rim
    const half = Math.round((HW - 3) * Math.sqrt(clamp(u * 0.85 + 0.15)));
    for (let x = -half; x <= half; x += 1) {
      const n = rand(x, y, 7);
      const c = u < 0.12 ? heat(5) : u < 0.5 ? heat(n < 0.18 ? 5 : 4) : heat(n < 0.3 ? 4 : 3);
      px(ctx, x, y, c);
    }
  }
  // the rim row of the mouth catches the brightest light
  for (let x = -HW + 1; x <= HW - 2; x += 1) {
    const u = (x + HW) / (2 * HW);
    px(ctx, x, TOP_Y - 1, u < 0.3 ? PAL[6] : u < 0.75 ? PAL[5] : PAL[4]);
  }
  // a few sparkles in the hoard
  for (let i = 0; i < 5; i += 1) {
    const sx = Math.round(rand(i, 11, 3) * (2 * HW - 6) - HW + 3);
    const sy = Math.round(rand(i, 12, 3) * (TOP_Y - 2 - topRow) + topRow + 1);
    px(ctx, sx, sy, PAL[6]);
    if (rand(i, 13, 3) > 0.5) px(ctx, sx + 1, sy - 1, PAL[7]);
  }
}

/** The lid: a quad from the back hinge to the free edge, wood staves + iron straps + gold lip. */
function paintLid(ctx, lidAngle) {
  // free edge in local design space: world Δy = LID_LEN*cos(θ) forward, Δz = LID_LEN*sin(θ) up
  const freeY = BACK_Y + (0.55 * LID_LEN * Math.cos(lidAngle) - 0.85 * LID_LEN * Math.sin(lidAngle));
  const points = [
    [-HW, BACK_Y],
    [HW, BACK_Y],
    [HW, freeY],
    [-HW, freeY],
  ];
  const inner = lidAngle > 0.9; // past this the inside of the lid faces the camera (lit by the hoard)
  for (let y = Math.min(BACK_Y, freeY); y <= Math.max(BACK_Y, freeY); y += 1) {
    const u = Math.abs(y - BACK_Y) / Math.max(1, Math.abs(freeY - BACK_Y)); // 0 hinge .. 1 free edge
    for (let x = -HW; x <= HW - 1; x += 1) {
      const side = (x + HW + 0.5) / (2 * HW);
      const strap = STRAPS.some((s) => x === s || x === s + 1);
      const leftStrap = x === STRAPS[0];
      const edge = x === -HW || x === HW - 1;
      let c;
      if (inner) {
        // dark inner wood, warm where the hoard light reaches deepest
        c = u < 0.25 ? WOOD[2] : u < 0.6 ? WOOD[1] : WOOD[0];
        if (u < 0.5) c = PAL[2];
        if (strap) c = IRON[2];
        if (edge) c = WOOD[0];
      } else {
        c = WOOD[u < 0.24 ? 5 : u < 0.62 ? 4 : 3];
        if (strap) c = IRON[leftStrap ? 4 : 2];
        if (edge) c = x < 0 ? WOOD[1] : WOOD[2];
        if (u > 0.86) c = PAL[5]; // gold lip at the free edge
        if (u > 0.94) c = PAL[6];
      }
      px(ctx, x, y, c);
    }
  }
  // the lip and hasp glint
  px(ctx, -1, Math.round(freeY), PAL[7]);
  if (!inner) px(ctx, 0, Math.round(freeY) - 1, PAL[6]);
}

/** The front face: gold top rim, wood planks, iron straps + rivets, corners, lock plate and keyhole glow. */
function paintFront(ctx, glow) {
  for (let y = TOP_Y; y <= -1; y += 1) {
    const back = y - TOP_Y; // 0 top .. FH-1 bottom
    for (let x = -HW; x <= HW - 1; x += 1) {
      const side = (x + HW + 0.5) / (2 * HW);
      let c;
      if (y === TOP_Y) c = side < 0.3 ? PAL[6] : side < 0.7 ? PAL[5] : PAL[4];
      else if (y === -1) c = WOOD[1];
      else if (back === FH - 4 || back === FH - 8) c = WOOD[0];
      else {
        const plankTop = back < 3;
        c = WOOD[plankTop ? (side < 0.45 ? 4 : 3) : side < 0.5 ? 3 : 2];
        if (rand(x >> 1, y, 5) < 0.18) c = WOOD[plankTop ? 3 : 1];
      }
      if (x === -HW) c = y === TOP_Y ? PAL[5] : IRON[4];
      if (x === HW - 1) c = y === TOP_Y ? PAL[3] : IRON[2];
      for (const s of STRAPS) {
        if (x === s && y > TOP_Y) c = back === 3 || back === 7 ? IRON[5] : IRON[4];
        if (x === s + 1 && y > TOP_Y) c = IRON[2];
      }
      px(ctx, x, y, c);
    }
  }
  // rivets on the straps
  for (const s of STRAPS) for (const y of [TOP_Y + 3, TOP_Y + 7]) px(ctx, s + 1, y, IRON[0]);
  // the gold lock plate, its keyhole lit from inside
  for (let y = TOP_Y + 2; y <= TOP_Y + 6; y += 1) {
    for (let x = -2; x <= 1; x += 1) {
      px(ctx, x, y, x === 1 || y === TOP_Y + 6 ? PAL[3] : x === -2 && y === TOP_Y + 2 ? PAL[7] : PAL[5]);
    }
  }
  const keyGlow = glow < 0.15 ? WOOD[0] : glow < 0.4 ? PAL[4] : glow < 0.7 ? PAL[6] : "#ffffff";
  px(ctx, -1, TOP_Y + 4, keyGlow);
  px(ctx, 0, TOP_Y + 4, keyGlow);
  px(ctx, -1, TOP_Y + 5, keyGlow);
  px(ctx, 0, TOP_Y + 5, keyGlow);
}

/** Light leaking out of the closed seam and from under the lid. */
function paintSeam(ctx, t, glow) {
  if (t >= T_OPEN) return;
  const shake = shakeAt(t);
  // the thin crack line under the lid
  if (glow > 0.35 && shake.lid < 0.015) {
    for (let x = -10; x <= 9; x += 1) {
      const u = Math.abs((x + 0.5) / 10);
      const a = (glow - 0.35) * 2.2 * (1 - u * 0.9);
      px(ctx, x + shake.dx, TOP_Y - 1 - shake.hop, u < 0.2 ? "#ffffff" : PAL[6], clamp(a, 0, 1));
    }
  }
  // each bump lifts the lid and light shoots out of the crack in thin rays
  if (shake.lid > 0.015) {
    for (let i = 0; i < 8; i += 1) {
      const x = -10.5 + i * 3 + shake.dx + (rand(i, 3, 1) - 0.5) * 1.5;
      const a = -Math.PI / 2 + (x / 11) * 1.25;
      const len = (7 + rand(i, Math.floor(t * 30), 1) * 12) * Math.min(1, shake.lid / 0.05);
      const y0 = TOP_Y - shake.hop;
      for (let d = 1; d <= len; d += 1) {
        const c = d < len * 0.25 ? "#ffffff" : d < len * 0.6 ? PAL[6] : PAL[5];
        px(ctx, x + Math.cos(a) * d, y0 + Math.sin(a) * d, c, clamp(1.15 - d / len, 0, 1));
      }
    }
  }
}

/** The chest body, lid and hoard in local design coordinates. Used live and once to pre-compute the dissolve. */
function paintChest(ctx, lidAngle, glow) {
  if (lidAngle > 1.2) {
    paintLid(ctx, lidAngle);
    paintHoard(ctx, glow, lidAngle);
  } else {
    paintHoard(ctx, glow, lidAngle);
    paintLid(ctx, lidAngle);
  }
  paintFront(ctx, glow);
}

// ---- drawing: the dissolve bits (pre-computed static geometry) ------------------------------------

/** Collect chest pixels at the poof pose once: the dissolve is fixed geometry, not per-frame state. */
const CHEST_BITS = (() => {
  const map = new Map();
  const collector = {
    _color: "#ffffff",
    _alpha: 1,
    fillRect(x, y, w, h) {
      for (let j = 0; j < Math.round(h); j += 1) {
        for (let i = 0; i < Math.round(w); i += 1) {
          map.set(`${Math.round(x) + i},${Math.round(y) + j}`, { x: Math.round(x) + i, y: Math.round(y) + j, c: this._color });
        }
      }
    },
    save() {},
    restore() {},
    beginPath() {},
  };
  Object.defineProperty(collector, "fillStyle", { get: () => collector._color, set: (v) => (collector._color = v) });
  Object.defineProperty(collector, "globalAlpha", { get: () => collector._alpha, set: (v) => (collector._alpha = v) });
  paintChest(collector, lidAngleAt(T_POOF + 0.01), 0.3);
  let top = 0;
  for (const bit of map.values()) top = Math.min(top, bit.y);
  return [...map.values()].map((bit) => ({
    ...bit,
    td: T_POOF + ((bit.y - top) / Math.max(1, -top)) * 0.32 + rand(bit.x, bit.y, 21) * 0.05,
    mote: rand(bit.x, bit.y, 23) < 0.14,
  }));
})();

/** Rising gold-dust mote schedule for the dissolve (closed form). */
function dustMotesOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 34 }, (_, i) => ({
    i,
    born: T_POOF + rand(S, i, 60) * 0.85,
    life: randRange(S, i, 61, 0.6, 1.2),
    x: randRange(S, i, 62, -HW, HW),
    y: randRange(S, i, 63, -26, -2),
    rise: randRange(S, i, 64, 16, 40),
    sway: randRange(S, i, 65, 1.5, 4),
    ph: rand(S, i, 66) * TAU,
    col: rand(S, i, 67) > 0.5 ? PAL[6] : PAL[5],
  }));
}

/** Ground dust puffs thrown out by the rattles and the lid burst. */
function puffsOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const puffs = [];
  RATTLES.forEach(([t0, s], k) => {
    if (s <= 0.5) return;
    for (let i = 0; i < 4; i += 1) {
      const side = i % 2 ? 1 : -1;
      puffs.push({
        born: t0 + 0.05,
        life: randRange(S, k * 4 + i, 70, 0.3, 0.5),
        x: side * randRange(S, k * 4 + i, 71, 8, 13),
        y: randRange(S, k * 4 + i, 72, -2, 2),
        z: 0.5,
        vx: side * randRange(S, k * 4 + i, 73, 18, 40),
        vy: randRange(S, k * 4 + i, 74, -3, 4),
        vz: randRange(S, k * 4 + i, 75, 4, 12),
        col: DUST,
        size: rand(S, k * 4 + i, 76) > 0.5 ? 2 : 1,
      });
    }
  });
  // the lid burst throws a ring of dust
  for (let i = 0; i < 8; i += 1) {
    const s = i % 2 ? 1 : -1;
    puffs.push({
      born: T_OPEN + 0.01,
      life: randRange(S, i, 80, 0.4, 0.7),
      x: s * randRange(S, i, 81, 10, 14),
      y: 0,
      z: 0.5,
      vx: s * randRange(S, i, 82, 26, 70),
      vy: randRange(S, i, 83, -6, 10),
      vz: randRange(S, i, 84, 3, 9),
      col: DUST,
      size: 2,
    });
  }
  return puffs;
}

/** Loose sparks: the lid burst, gold dust rising while open, and bounce sparks. */
function sparksOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < 7; i += 1) {
    const a = -Math.PI / 2 + randRange(S, i, 90, -1.1, 1.1);
    const sp = randRange(S, i, 91, 40, 80);
    out.push({
      born: T_OPEN,
      life: randRange(S, i, 92, 0.15, 0.3),
      x: randRange(S, i, 93, -6, 6),
      y: 1,
      z: 1,
      vx: Math.cos(a) * sp * 0.6,
      vy: -Math.sin(a) * sp * 0.25 + randRange(S, i, 94, -6, 6),
      vz: Math.abs(Math.sin(a)) * sp,
      col: i % 2 ? PAL[6] : "#ffffff",
    });
  }
  // gold dust rising out of the hoard while it holds
  for (let i = 0; i < 18; i += 1) {
    out.push({
      born: T_OPEN + randRange(S, i, 100, 0, T_COLLECT - T_OPEN),
      life: randRange(S, i, 101, 0.5, 1.0),
      x: randRange(S, i, 102, -7, 7),
      y: 2,
      z: 2,
      vx: randRange(S, i, 103, -6, 6),
      vy: randRange(S, i, 104, -3, 3),
      vz: randRange(S, i, 105, 18, 34),
      col: PAL[5],
      glow: true,
    });
  }
  return out;
}

function particleWorld(p, project, base, pt) {
  const wx = base.x + pt.x + pt.vx * p;
  const wy = base.y + pt.y + pt.vy * p;
  const wz = pt.z + pt.vz * p - 0.5 * GRAVITY * 0.35 * p * p;
  return project({ x: wx, y: wy, z: Math.max(0, wz) });
}

/** All the chest's dust/sparks for one time, drawn at their projected world positions (closed form). */
function drawParticles(ctx, project, base, t, seed) {
  for (const pt of puffsOf(seed)) {
    const age = t - pt.born;
    if (age < 0 || age > pt.life) continue;
    const u = age / pt.life;
    const p = particleWorld(age, project, base, pt);
    const size = Math.max(1, Math.round(pt.size * (1 - u)));
    rect(ctx, p.x - size / 2, p.y, size, size, pt.col, 0.7 * (1 - u));
  }
  for (const pt of sparksOf(seed)) {
    const age = t - pt.born;
    if (age < 0 || age > pt.life) continue;
    const u = age / pt.life;
    const p = particleWorld(age, project, base, pt);
    const col = u < 0.4 ? "#ffffff" : pt.col;
    px(ctx, p.x, p.y, col, 0.9 * (1 - u));
    if (pt.glow && u < 0.6) glowPx(ctx, p.x, p.y, 2, pt.col, 0.2 * (1 - u));
  }
  for (const mote of dustMotesOf(seed)) {
    const age = t - mote.born;
    if (age < 0 || age > mote.life) continue;
    const u = age / mote.life;
    const p = project({
      x: base.x + mote.x + Math.sin(age * mote.sway + mote.ph) * 1.6,
      y: base.y + mote.y * 0.15,
      z: 2 + mote.rise * ease.outQuad(u),
    });
    px(ctx, p.x, p.y, u < 0.3 ? "#ffffff" : mote.col, 0.85 * (1 - u));
  }
}

// ---- drawing: loot ------------------------------------------------------------------------------

function screenCoin(ctx, X, Y, r, spin, ramp) {
  const face = Math.abs(Math.cos(spin));
  const rx = Math.max(0.6, r * face);
  ellipseFill(ctx, X, Y, rx + 1, r + 1, "#0d0910");
  ellipseFill(ctx, X, Y, rx, r, ramp[2]);
  ellipseFill(ctx, X, Y, rx - 0.8, r - 0.9, ramp[4]);
  if (face > 0.4) {
    // an embossed 4-point star
    px(ctx, X, Y, ramp[2]);
    px(ctx, X + 1, Y, ramp[3]);
    px(ctx, X - 1, Y, ramp[3]);
    px(ctx, X, Y + 1, ramp[3]);
    px(ctx, X, Y - 1, ramp[3]);
    if (r > 2.6) {
      px(ctx, X, Y - 2, ramp[3]);
      px(ctx, X, Y + 2, ramp[3]);
      px(ctx, X - 2, Y, ramp[3]);
      px(ctx, X + 2, Y, ramp[3]);
    }
  }
  // lit rim on the upper-left
  for (let dy = -Math.round(r); dy <= 0; dy += 1) px(ctx, X - Math.round(rx), Y + dy, ramp[6]);
  if (face > 0.2) glowPx(ctx, X, Y, 4, ramp[5], 0.25);
}

/** A small cut gem: crown + table over a pointed pavilion, lit facets. */
function screenGem(ctx, X, Y, r, spin, ramp) {
  const ca = Math.cos(spin);
  const halfW = Math.max(1, Math.round(r * (0.55 + 0.45 * Math.abs(ca))));
  const cy = Y - 1;
  // crown (top trapezoid)
  for (let dy = -Math.round(r); dy <= 0; dy += 1) {
    const u = (dy + r) / r; // 0 halo .. 1 girdle
    const w = Math.round(1 + (halfW - 1) * u);
    for (let dx = -w; dx <= w; dx += 1) {
      let c = ramp[4];
      if (dx < -w * 0.35) c = ramp[5];
      else if (dx < 0) c = ramp[3];
      else if (dx > w * 0.55) c = ramp[2];
      const lit = dy === -Math.round(r) && Math.abs(dx) <= Math.max(1, w - 2);
      px(ctx, X + dx, cy + dy, lit ? ramp[5] : c);
    }
  }
  // pavilion (downwards point)
  for (let dy = 1; dy <= Math.round(r * 1.1); dy += 1) {
    const u = dy / (r * 1.1);
    const w = Math.round(halfW * (1 - u));
    for (let dx = -w; dx <= w; dx += 1) px(ctx, X + dx, cy + dy, dx < 0 ? ramp[3] : ramp[1]);
  }
  px(ctx, X, cy, ramp[5]);
  px(ctx, X - 1, cy - 1, "#ffffff");
  glowPx(ctx, X, Y, 5, ramp[4], 0.3);
}

function drawLoot(ctx, project, base, it, st, time) {
  const wp = { x: base.x + st.world.x, y: base.y + st.world.y, z: st.world.z };
  const p = project(wp);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const ramp = st.white
    ? ["#ffffff", "#ffffff", "#ffffff", "#ffffff", "#ffffff", "#ffffff", "#ffffff", "#ffffff"]
    : it.ramp;
  const spin = it.spin0 + it.spinRate * (st.age ?? 0);
  if (it.gem) screenGem(ctx, X, Y, it.r, spin, ramp);
  else screenCoin(ctx, X, Y, it.r, spin, ramp);
  if (st.white) glowPx(ctx, X, Y, 6, "#ffffff", 0.5);
  // resting loot glints in turn (a fixed per-item phase, not accumulated state)
  if (st.phase === "rest") {
    const u = ((time * 0.9 + it.ph) % 1 + 1) % 1;
    if (u < 0.16) {
      sparkle(ctx, X - 1, Y - 1, Math.max(1, Math.round(2.6 * Math.sin((u / 0.16) * Math.PI))), "#ffffff", it.ramp[it.ramp.length - 2], 0.6);
    }
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (one-shot: cleared at/after `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = Number.isFinite(t) && t > 0 ? t : 0;
  if (time >= DUR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const base = chestPointOf(options.resolveAnchor);
  const { rays, loot } = paramsOf(seed);
  const glow = innerGlowAt(time);
  const sealShake = shakeAt(time);
  const lidAngle = lidAngleAt(time);
  const groundPoint = { x: base.x, y: base.y };
  const items = [];

  // ---- ground: chest shadow + gold pools -------------------------------------------------------
  items.push({
    id: "chest-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      const g = project({ x: base.x, y: base.y, z: 0 });
      const fade = time >= T_POOF ? 1 - smooth(T_POOF, T_POOF + 0.5, time) : 1;
      ellipseFill(ctx, g.x, g.y + 1, 19, 9, "#0b0812", 0.5 * fade);
      ellipseFill(ctx, g.x, g.y + 2, 13, 6, "#060409", 0.6 * fade);
      // the light inside spills onto the floor and swells when the lid opens
      const open = time >= T_OPEN ? 1 : 0;
      groundDisc(ctx, project, { x: base.x, y: base.y }, 30 + 10 * glow, {
        step: 2,
        alphaAt: (u) => (0.1 + 0.2 * open) * glow * (1 - u) * (1 - u),
        colorAt: () => PAL[4],
      });
      groundDisc(ctx, project, { x: base.x, y: base.y + 6 }, 18, {
        step: 1,
        alphaAt: (u) => 0.18 * glow * (1 - u),
        colorAt: () => PAL[5],
      });
      glowPx(ctx, g.x, g.y, 8, PAL[5], 0.18 * glow * fade);
    },
  });

  // ---- ground: loot shadows (each coin/gem has its own world (x, y)) -------------------------
  const activeLoot = [];
  for (const it of loot) {
    const st = lootStateAt(it, time);
    if (st.phase === "idle" || st.phase === "gone") continue;
    activeLoot.push({ it, st });
  }
  items.push({
    id: "chest-loot-shadow",
    layer: "ground",
    groundPoint: { x: base.x, y: base.y + 6 },
    draw(ctx, project) {
      for (const { it, st } of activeLoot) {
        const g = project({ x: base.x + st.world.x, y: base.y + st.world.y, z: 0 });
        const h = clamp(st.world.z / 22);
        const rx = Math.max(1.5, it.r * (1.05 - 0.5 * h));
        const ry = rx * 0.55;
        ellipseFill(ctx, g.x, g.y, rx + 1, ry + 1, "#0b0812", 0.45 * (1 - 0.5 * h));
        ellipseFill(ctx, g.x, g.y, rx, ry, "#050408", 0.55 * (1 - 0.4 * h));
      }
    },
  });
  // collection ground rings (the pop's ground light at each collected item's own (x,y))
  const rings = collectionRingsAt(loot, time);
  if (rings.length) {
    items.push({
      id: "chest-collect-rings",
      layer: "ground",
      groundPoint: { x: base.x, y: base.y + 6 },
      draw(ctx, project) {
        for (const ring of rings) {
          const g = project({ x: base.x + ring.world.x, y: base.y + ring.world.y, z: 0 });
          const r = 2 + 7 * ease.outCubic(ring.k);
          ellipseRing(ctx, g.x, g.y, r, Math.max(1, r * 0.55), ring.k < 0.3 ? "#ffffff" : ring.ramp[6], 0.9 * (1 - ring.k));
          glowPx(ctx, g.x, g.y, 5, ring.ramp[5], 0.35 * (1 - ring.k));
        }
      },
    });
  }

  // ---- world: the chest itself (body, lid, hoard, seam light, rays, flare, dust) ---------------
  items.push({
    id: "chest-body",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      const g = project({ x: base.x, y: base.y + HD, z: 0 });
      const ox = Math.round(g.x + sealShake.dx);
      const oy = Math.round(g.y - sealShake.hop);
      const local = offsetContext(ctx, ox, oy);
      // floor light around the chest lives on the ground item; here only its own art
      if (time < T_POOF) {
        local.save();
        local.fillStyle = "#fff";
        local.globalAlpha = 1;
        paintChest(local, lidAngle, Math.min(1.2, glow));
        // a 1px dark rim so the chest reads over the lit floor
        paintChestOutline(local, lidAngle);
        local.restore();
        paintSeam(local, time, glow);
        // the light fan: wedges of light rising out of the mouth
        const mouth = { x: 0, y: BACK_Y + 2 };
        for (const r of rays) {
          const k = rayWeightAt(r, time);
          if (k <= 0.01) continue;
          drawRay(local, mouth, r, k);
        }
        // the release flare out of the mouth
        if (time >= T_OPEN && time < T_OPEN + 0.2) {
          const a = (time - T_OPEN) / 0.2;
          glowPx(local, 0, mouth.y, 22 * Math.pow(1 - a, 1.4), a < 0.35 ? "#ffffff" : PAL[6], 1 - a);
        }
        // the last strain: motes of light squeeze out of the seam
        if (time < T_OPEN) {
          for (let i = 0; i < 4; i += 1) {
            const u = ((time * 2 + i * 0.25) % 1);
            if (rand(i, Math.floor(time * 20), 31) > glow * 0.5) continue;
            px(local, -11 + i * 7, TOP_Y - 1 - u * 4, u < 0.4 ? "#ffffff" : PAL[6], glow * (1 - u));
          }
        }
      } else {
        // the dissolve: pre-computed chest pixels rise as gold dust (top of the chest first)
        for (const bit of CHEST_BITS) {
          const age = time - bit.td;
          if (age < 0) {
            px(local, bit.x, bit.y, bit.y > -12 ? bit.c : PAL[5], 0.9);
            continue;
          }
          if (age > 0.5) continue;
          const u = age / 0.5;
          px(local, bit.x, bit.y - ease.outQuad(u) * 22, u < 0.2 ? "#ffffff" : u < 0.55 ? PAL[6] : bit.c, 1 - u);
        }
      }
      // dust puffs / sparks / rising motes in world space (not local)
      drawParticles(ctx, project, base, time, seed);
    },
  });

  // ---- world: each flying/resting loot item (own ground point -> real depth sorting) -----------
  for (const { it, st } of activeLoot) {
    items.push({
      id: `chest-loot-${it.i}`,
      layer: "world",
      groundPoint: { x: base.x + st.world.x, y: base.y + st.world.y },
      draw(ctx, project) {
        drawLoot(ctx, project, base, it, st, time);
      },
    });
  }

  return items;
}

/** 1px dark rim around the chest silhouette (front face + lid) so it stays readable at 1x. */
function paintChestOutline(ctx, lidAngle) {
  // front face outline
  for (let x = -HW; x <= HW - 1; x += 1) px(ctx, x, TOP_Y - 1, INK, 0.85);
  for (let y = TOP_Y; y <= 0; y += 1) {
    px(ctx, -HW - 1, y, INK, 0.85);
    px(ctx, HW, y, INK, 0.85);
  }
  for (let x = -HW - 1; x <= HW; x += 1) px(ctx, x, 0, INK, 0.85);
  // lid outline
  const freeY = BACK_Y + (0.55 * LID_LEN * Math.cos(lidAngle) - 0.85 * LID_LEN * Math.sin(lidAngle));
  const loY = Math.min(BACK_Y, freeY);
  const hiY = Math.max(BACK_Y, freeY);
  for (let y = Math.floor(loY); y <= Math.ceil(hiY); y += 1) {
    px(ctx, -HW - 1, y, INK, 0.8);
    px(ctx, HW, y, INK, 0.8);
  }
  for (let x = -HW - 1; x <= HW; x += 1) {
    px(ctx, x, Math.round(loY) - 1, INK, 0.8);
    px(ctx, x, Math.round(hiY) + 1, INK, 0.6);
  }
}

/** One fan ray: a widening wedge of light rising from the chest mouth (drawn in whole-pixel row runs). */
function drawRay(ctx, mouth, r, k) {
  const steps = Math.round(r.len);
  const tan = Math.tan(r.w);
  for (let d = 1; d <= steps; d += 1) {
    const x = mouth.x + Math.sin(r.a) * d;
    const y = Math.round(mouth.y - Math.cos(r.a) * d);
    if (y < -92 || y > -1) continue;
    const half = 0.6 + d * tan;
    const u = clamp(d / r.len, 0, 1);
    const alpha = k * 0.8 * Math.pow(1 - u, 1.2) * smooth(3, 12, d);
    if (!(alpha > 0.015)) continue;
    const left = Math.round(x - half);
    const right = Math.round(x + half);
    const coreL = Math.round(x - half * 0.42);
    const coreR = Math.round(x + half * 0.42);
    ctx.fillStyle = PAL[5];
    ctx.globalAlpha = Math.min(1, alpha * 0.8);
    ctx.fillRect(left, y, right - left + 1, 1);
    ctx.fillStyle = PAL[6];
    ctx.globalAlpha = Math.min(1, alpha * 1.15);
    ctx.fillRect(coreL, y, coreR - coreL + 1, 1);
  }
}

/** Side-view original player (vendored pixelfx chest-open, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg,
    options: { coins: LOOT_COINS },
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, openAt: T_OPEN, collectAt: T_COLLECT, poofAt: T_POOF, rattles: RATTLES, lidMax: LID_MAX }),
  palette: PAL,
  geometry: Object.freeze({ HW, HD, HH, FH, DP, TOP_Y, BACK_Y, LID_LEN }),
  lootCount: LOOT_COINS + LOOT_GEMS,
  chestPointOf,
  shakeAt,
  lidAngleAt,
  innerGlowAt,
  raysOf,
  rayWeightAt,
  lootTable,
  lootStateAt,
  collectionRingsAt,
  dissolve: Object.freeze({ bits: CHEST_BITS.length, firstDelay: CHEST_BITS[0]?.td ?? 0 }),
  /** Number of bits still visible at time t (for lifecycle tests). */
  bitsVisibleAt(t) {
    return CHEST_BITS.filter((bit) => t >= bit.td).length;
  },
  /** Chest-local pixel count at the poof pose (static artwork size). */
  chestArtPixels: CHEST_BITS.length,
  _probe,
});