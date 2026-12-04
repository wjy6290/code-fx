// Sample — pixelfx lightning/storm-cloud, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/lightning/storm-cloud.js` at 5294518c (byte-identical vendored copy under
// ../vendor/pixelfx/; MIT — the bolt shape and its halo/body/core inking follow Sprite Fusion's open-source
// lightning, MIT, Copyright (c) 2026 Hugo Duprez).
//
// Beats kept from the original:
//   * a storm cloud boils overhead: big billows of all sizes below a tower leaning into a flat anvil sheared off
//     to the right, a flat dark base, ragged scud drifting under it;
//   * flickering discharges burn INSIDE the cloud from fixed frames of the 90-frame loop (the upstream FLASHES
//     table), lighting whole billows from the inside while a crackle crawls along the belly now and then;
//   * rain slants down out of the belly and splashes on the floor;
//   * exactly ONE bolt per loop cracks to the ground at frame 52 and flickers for 7 frames through the upstream
//     BK brightness sequence, throwing sparks off the wet floor and leaving a scorch that cools.
//
// Oblique rebuild:
//   * the cloud is a WORLD-ANCHORED billboard at the fixed world point (0,-24): every billow is a world (x,y,z)
//     ellipsoid with base z ~66 and top z ~110-114, projected through the host projection and fused into one
//     coverage field; the base is clipped flat at the projected cloud-base line and the rim is ragged with
//     scrolling noise. No cloud pixel is authored in screen coordinates — translating the host projection
//     translates every cloud pixel 1:1 (the acceptance suite proves it);
//   * rain is split into the two oblique layers: a far world-layer sheet (sorted behind the actors/pillar) and a
//     near screen-layer sheet (drawn after the actors). Both fall from the cloud base to REAL world landing
//     points; every splash is a ground-layer item at project({x, y, 0}) of its own landing point;
//   * the bolt is a jagged 3D world channel from the cloud base down to a fixed world landing point, forked at
//     several heights (fork of fork included), inked in three passes (deep halo / pale body / white core) and
//     drawn only on the upstream flicker frames; floor scorch, glow, skittering arcs and ballistic sparks all sit
//     at that fixed landing point in world coordinates;
//   * the loop keeps upstream's 3 s / 30 fps / 90-frame quantisation exactly: `frame = round(t * 30) % 90`,
//     phase = frame / 90, the internal discharge table is the upstream fixed-frame table, so frameAt(t) is
//     bit-identical for every t that rounds to the same frame and for t + 3 s.

import { TAU, clamp, fitPalette, lerp, rand, sanitizeSeed } from "../lib/math.mjs";
import { bayer, disc, glowPx, groundDisc, groundRing, linePx, px } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/lightning/storm-cloud.js";

export const id = "storm-cloud";
export const name = "斜俯视雷暴云";
export const referenceEffectId = "pixelfx:lightning/storm-cloud";
export const duration = 3;
export const loop = true;
export const defaultSeed = 8;
export const description =
  "斜俯视雷暴云：世界锚定的高 z 云团在头顶翻滚，固定帧的内部放电把云从里面照亮；雨自云底斜落到真实世界落点；每 3 秒循环恰好一次分叉闪电劈地、三层描边闪烁并在地面留下灼痕与火花。";

export const keyframes = Object.freeze([
  { t: 0.2333, label: "云团翻滚 / 第一次内部放电（第 7 帧）" },
  { t: 0.9667, label: "云底强放电把整团云从内部照亮（第 29-33 帧）" },
  { t: 1.7333, label: "分叉闪电劈地（第 52 帧，hero 帧）" },
  { t: 1.8, label: "回击闪烁 / 地面火花四溅 / 天空闪白（第 53-58 帧）" },
  { t: 2.3333, label: "落点余热冷却、云底爬行电光（第 70-72 帧）" },
  { t: 2.8667, label: "碎云与雨幕收尾，回到循环起点" },
]);

// ---- palettes (upstream defaults, resampled to the exact ramps the sample needs) ------------------
const VOLT = Object.freeze(fitPalette(original.meta.options.palette, 8)); // lightning ramp
const SPARKS = Object.freeze(fitPalette(original.meta.options.sparks, 4)); // plasma sparks
const CLOUD_BASE = Object.freeze(fitPalette(original.meta.options.cloud, 7)); // cloud mass, dark -> cool
const RAIN_RAMP = Object.freeze(fitPalette(original.meta.options.rain, 4)); // rain, dim -> bright
const CLOUD_RAMP = Object.freeze([...CLOUD_BASE, VOLT[3], VOLT[4], VOLT[5], VOLT[6]]); // + lit-from-inside
const WHITE = "#ffffff";

// ---- loop quantisation: upstream fps 30, 90-frame cycle ------------------------------------------
const FPS = 30;
const FRAMES = 90;
const DURATION = 3;

/** Frame index of effect-local time `t` (upstream: floor(t*FPS + 1e-6) % N; round keeps the seam exact). */
export function frameOf(t) {
  const raw = Math.round((Number.isFinite(t) ? t : 0) * FPS);
  return ((raw % FRAMES) + FRAMES) % FRAMES;
}
const phaseOf = (frame) => frame / FRAMES;
const mod = (v, m) => ((v % m) + m) % m;
const wrapSpan = (v, a, b) => a + mod(v - a, b - a);

// ---- upstream layout: the billows [x, y, visible radius, squash] ---------------------------------
// A tower leaning into a flat anvil sheared off to the right, big billows of all sizes below it, smaller
// shoulders and a flat run along the base (verbatim from the upstream source).
const BILLOWS = Object.freeze([
  Object.freeze([-6, -132, 17]),
  Object.freeze([18, -127, 14]),
  Object.freeze([-28, -122, 12]),
  Object.freeze([38, -118, 10]),
  Object.freeze([0, -142, 12]),
  Object.freeze([14, -149, 19, 0.38]),
  Object.freeze([40, -148, 14, 0.34]),
  Object.freeze([-48, -113, 10]),
  Object.freeze([55, -110, 9]),
  Object.freeze([-17, -115, 13]),
  Object.freeze([22, -113, 12]),
  Object.freeze([-42, -104, 11]),
  Object.freeze([-10, -104, 12]),
  Object.freeze([20, -104, 11]),
  Object.freeze([48, -103, 9]),
  Object.freeze([-63, -104, 7]),
  Object.freeze([66, -103, 6]),
]);
const UP_BASE = -100; // upstream cloud base line (canvas-local y)
const CLOUD = Object.freeze({ x: 0, y: -24, baseZ: 66, topZ: 112 });
const SX = 1.75; // upstream canvas x -> world x for the cloud silhouette (the upstream cloud spans its canvas)
const SZ = 0.82; // upstream canvas y -> world z
const SR = 1.5; // upstream visible radius -> world billow radius

// Fixed-frame internal discharges: [frame, billow index, strength]; the bolt leaves billow BOLT_B at frame BOLT.
const FLASHES = Object.freeze([
  Object.freeze([7, 2, 0.8]),
  Object.freeze([8, 9, 0.55]),
  Object.freeze([29, 1, 0.75]),
  Object.freeze([31, 10, 1]),
  Object.freeze([33, 3, 0.5]),
  Object.freeze([70, 0, 0.8]),
  Object.freeze([71, 4, 0.55]),
  Object.freeze([72, 5, 0.35]),
]);
const BOLT_FRAME = 52;
const BOLT_BILLOW = 12;
const BOLT_FLICKER = Object.freeze([1, 0.7, 0.3, 0.95, 0.5, 0.75, 0.2]);
const BOLT_END = BOLT_FRAME + BOLT_FLICKER.length; // 59
const STRIKE_HEAT_FRAMES = 30; // fresh impact glow cools over 1 s -> one contiguous ground-contact episode

// ---- deterministic helpers -----------------------------------------------------------------------
const NOISE_N = 32;
function lattice(seed, ix, iy, salt) {
  const x = ((ix % NOISE_N) + NOISE_N) % NOISE_N;
  const y = ((iy % NOISE_N) + NOISE_N) % NOISE_N;
  return rand(seed, x, y * NOISE_N + salt);
}
/** Smooth 2D value noise whose lattice repeats every NOISE_N cells in both axes (tileable). */
function noiseAt(seed, x, y, salt = 3) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = lattice(seed, ix, iy, salt);
  const b = lattice(seed, ix + 1, iy, salt);
  const c = lattice(seed, ix, iy + 1, salt);
  const d = lattice(seed, ix + 1, iy + 1, salt);
  return a + (b - a) * ux + (c - a + (a - b - c + d) * ux) * uy;
}
/** Smooth 1D value noise in [-1, 1] that repeats on its own lattice (upstream `noise`). */
function noise1(seed, x) {
  const ix = Math.floor(x);
  const f = x - ix;
  const u = f * f * (3 - 2 * f);
  return (rand(seed, ix, 11) + (rand(seed, ix + 1, 11) - rand(seed, ix, 11)) * u) * 2 - 1;
}
/** Noise that loops: the same value at phase 0 and phase 1 (upstream `loopNoise`). */
const loopNoise = (phase, radius, seed) => {
  const a = phase * TAU;
  return noise1(seed, Math.cos(a) * radius + 50) * 0.7 + noise1(seed + 101, Math.sin(a) * radius + 50) * 0.5;
};

/** Affine projection basis at the world origin (design px per world unit). Works with any host projection. */
function projectionBasis(project) {
  const o = project({ x: 0, y: 0, z: 0 });
  const ex = project({ x: 1, y: 0, z: 0 });
  const ez = project({ x: 0, y: 0, z: 1 });
  return { x: ex.x - o.x || 1, y: ex.y - o.y, depth: 0, height: ez.y - o.y || -1, originX: o.x, originY: o.y };
}

// ---- the cloud ------------------------------------------------------------------------------------
/** Billow world states for one frame: fixed world anchor, breathing/drifting on its own clock, seamless. */
function billowsOf(seed, phase) {
  const S = sanitizeSeed(seed, defaultSeed);
  return BILLOWS.map(([ux, uy, v, sq = 1], i) => {
    const top = uy < -112 && sq === 1;
    const boil = 0.82 + 0.3 * Math.sin(Math.PI * mod(phase + i * 0.37, 1)) ** 2;
    const driftX = 3.5 * loopNoise(phase, 0.7, S + i) + (sq < 1 ? 4 * loopNoise(phase, 0.5, S + i + 90) : 0);
    const driftY = 2 * loopNoise(phase, 0.7, S + i + 30) - (top ? 4 * (boil - 0.97) : 0);
    const breathe = top ? boil : 1 + 0.08 * loopNoise(phase, 0.6, S + i + 60);
    return {
      index: i,
      sq,
      boil,
      x: CLOUD.x + ux * SX + driftX,
      y: CLOUD.y + driftY,
      z: CLOUD.baseZ + (UP_BASE - uy) * SZ + driftY * 0.6,
      r: (v * breathe) * SR,
    };
  });
}

/** Fixed-frame internal discharge + bolt-root lighting of the cloud: Map(billowIndex -> strength). */
function dischargesOf(frame) {
  const map = new Map();
  for (const [ff, billow, k] of FLASHES) if (ff === frame) map.set(billow, Math.max(map.get(billow) ?? 0, k));
  const ba = frame - BOLT_FRAME;
  if (ba >= 0 && ba < BOLT_FLICKER.length) map.set(BOLT_BILLOW, Math.max(map.get(BOLT_BILLOW) ?? 0, BOLT_FLICKER[ba]));
  return map;
}

/** The cloud item's own draw: world billows -> fused field -> flat-ragged base -> shaded mass + inner light. */
function drawCloud(ctx, project, state) {
  const { billows, lit, seed, phase, drift } = state;
  const basis = projectionBasis(project);
  const baseY = project({ x: CLOUD.x, y: CLOUD.y, z: CLOUD.baseZ }).y;
  const topY = project({ x: CLOUD.x, y: CLOUD.y, z: CLOUD.topZ }).y;

  const boxes = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < billows.length; i += 1) {
    const b = billows[i];
    const c = project({ x: b.x, y: b.y, z: b.z });
    const rx = Math.max(1, Math.abs(b.r * basis.x));
    const ry = Math.max(1, Math.abs(b.r * b.sq * basis.height));
    boxes.push({ c, rx, ry, light: lit[i] ?? 0, billow: b });
    minX = Math.min(minX, c.x - rx);
    maxX = Math.max(maxX, c.x + rx);
    minY = Math.min(minY, c.y - ry);
    maxY = Math.max(maxY, c.y + ry);
  }
  if (!boxes.length) return;

  const x0 = Math.floor(minX) - 1;
  const y0 = Math.floor(minY) - 1;
  const GW = Math.max(1, Math.ceil(maxX) - x0 + 2);
  const GH = Math.max(1, Math.ceil(maxY) - y0 + 2);
  const FIELD = new Float32Array(GW * GH);
  const GX = new Float32Array(GW * GH);
  const GY = new Float32Array(GW * GH);
  const LIT = new Float32Array(GW * GH);

  for (const box of boxes) {
    const iy0 = Math.max(0, Math.floor(box.c.y - box.ry - y0));
    const iy1 = Math.min(GH - 1, Math.ceil(box.c.y + box.ry - y0));
    for (let sy = iy0; sy <= iy1; sy += 1) {
      const dy = (sy + y0 + 0.5 - box.c.y) / box.ry;
      if (Math.abs(dy) >= 1) continue;
      const half = Math.sqrt(1 - dy * dy) * box.rx;
      const sx0 = Math.max(0, Math.floor(box.c.x - half - x0));
      const sx1 = Math.min(GW - 1, Math.ceil(box.c.x + half - x0));
      for (let sx = sx0; sx <= sx1; sx += 1) {
        const dx = (sx + x0 + 0.5 - box.c.x) / box.rx;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 1) continue;
        const u = 1 - d2;
        const w = u * u;
        const j = sy * GW + sx;
        FIELD[j] += w;
        GX[j] += (-4 * u * dx) / box.rx;
        GY[j] += (-4 * u * dy) / box.ry;
        if (box.light > 0) LIT[j] += box.light * (0.25 + 0.75 * w);
      }
    }
  }

  const TH = 0.35;
  const ramp = CLOUD_RAMP;
  const n = ramp.length;
  const cut = new Float32Array(GW);
  for (let sx = 0; sx < GW; sx += 1) {
    const wx = (sx + x0 + 0.5 - basis.originX) / basis.x;
    cut[sx] = baseY + (noiseAt(seed + 5, wx * 0.12 + drift, 3.7, 9) - 0.5) * 6;
  }
  for (let sy = 0; sy < GH; sy += 1) {
    const Y = sy + y0;
    for (let sx = 0; sx < GW; sx += 1) {
      const j = sy * GW + sx;
      const f = FIELD[j];
      if (f < TH - 0.06) continue;
      const X = sx + x0;
      const cutY = cut[sx];
      if (Y > cutY) continue;
      const wx = (X + 0.5 - basis.originX) / basis.x;
      const h = clamp((cutY - Y) / Math.max(4, cutY - topY));
      const n1 = noiseAt(seed + 9, wx * 0.26 + drift, (cutY - Y) * 0.22, 3);
      const n2 = noiseAt(seed + 13, wx * 0.1 + drift * 0.5, (cutY - Y) * 0.09 + 11, 5);
      const gl = Math.hypot(GX[j], GY[j]) || 1;
      const lam = (GX[j] * 0.55 + GY[j] * 0.8) / gl; // rim light on the upper-left edge of each billow
      const edge = Math.min(1, gl * 4) * (f < TH + 0.08 ? 1 : 0.5);
      let base = 2.2 + 2.0 * h + 1.2 * lam * edge + (n1 - 0.5) * 1.1;
      if (f < TH + 0.05 && lam > 0.3 && h > -0.4) base += 1;
      if (Y > cutY - 2.5) base -= 1.2;
      base = clamp(base, 0, 6.2);
      const L = LIT[j] * (0.7 + 0.6 * n2);
      let index = base;
      if (L > 0.1) index += Math.min(4.8, L * 5.2);
      // ragged edge: dither decided on the world column / height above the base, never on the screen position
      if (f < TH + 0.055 && bayer(Math.round(wx * 4), Math.round((cutY - Y) * 4)) > 0.62) continue;
      px(ctx, X, Y, ramp[Math.max(0, Math.min(n - 1, Math.round(index)))]);
    }
  }

  // lit-from-inside flare: soft flares at the centres of billows that are burning this frame
  for (const box of boxes) {
    if (box.light <= 0.18) continue;
    disc(ctx, box.c.x, box.c.y, Math.max(1.5, box.ry * 0.55), VOLT[4], 0.1 * box.light);
    disc(ctx, box.c.x, box.c.y, Math.max(1, box.ry * 0.24), VOLT[5], 0.18 * box.light);
  }

  // the flat dark base line catches a 1 px rim of light where a discharge burns inside
  const rimK = Math.max(0, ...billows.map((_, i) => lit[i] ?? 0));
  if (rimK > 0.05) {
    for (let sx = 0; sx < GW; sx += 1) {
      const Y = Math.round(cut[sx]) - 1;
      const X = sx + x0;
      if (noiseAt(seed + 17, X * 0.5, 1.3, 7) < 0.55) continue;
      px(ctx, X, Y, ramp[Math.min(n - 1, 6 + Math.round(rimK * 3))], 0.55 + 0.35 * rimK);
    }
  }

  // ragged scud under the base: small world-anchored wisps drifting and fraying under the flat bottom
  for (let w = 0; w < 6; w += 1) {
    const r1 = rand(seed, 500 + w * 17, 1);
    const r2 = rand(seed, 500 + w * 17, 2);
    const r3 = rand(seed, 500 + w * 17, 3);
    const r4 = rand(seed, 500 + w * 17, 4);
    const r5 = rand(seed, 500 + w * 17, 5);
    const off = rand(seed, 500 + w * 17, 6);
    const u = mod(phase + off, 1);
    const a = Math.pow(Math.sin(Math.PI * u), 0.8);
    const xc = -62 + r1 * 124 + 16 * (u - 0.5);
    const zc = CLOUD.baseZ - 2 - r2 * 2.2;
    const rx = (10 + r3 * 10) * (0.6 + 0.4 * a);
    const rz = 1.3 + r4 * 1.1;
    for (let sz = -2; sz <= 2; sz += 1) {
      for (let sx = -Math.ceil(rx); sx <= Math.ceil(rx); sx += 1) {
        const dx = (sx + 0.5) / rx;
        const dz = (sz + 0.5) / rz;
        const v = (1 - dx * dx - dz * dz) * a + 0.6 * rand(seed + 20 + w, (sx + 96) * 7 + sz, 3) - 0.25;
        if (v <= 0) continue;
        const q = project({ x: xc + sx, y: CLOUD.y + r5 * 4 - 2, z: zc + sz * rz });
        if (q.y > 200 || q.x < -20 || q.x > 340) continue;
        px(ctx, q.x, q.y, v > 0.4 ? CLOUD_BASE[2] : CLOUD_BASE[3], Math.min(0.6, 0.2 + v * 0.7));
      }
    }
  }

  // a discharge crawls along the belly on the strongest fixed flash frames (upstream `crackle`)
  for (const [ff, billow, k] of FLASHES) {
    if (ff !== state.frame || k <= 0.6) continue;
    const b = billows[billow];
    const S = sanitizeSeed(seed, defaultSeed) + 700 + ff;
    const x0w = b.x - 12 - rand(S, 1, 1) * 9;
    const x1w = b.x + 12 + rand(S, 2, 1) * 9;
    const n = 6;
    let prevW = project({ x: x0w, y: b.y - 2, z: CLOUD.baseZ - 2 });
    for (let i = 1; i <= n; i += 1) {
      const t = i / n;
      const jx = (rand(S, 10 + i, ff) - 0.5) * 4;
      const jz = rand(S, 20 + i, ff) * 2;
      const q = project({ x: lerp(x0w, x1w, t) + jx, y: b.y - 2, z: CLOUD.baseZ - 2 + jz });
      linePx(ctx, prevW.x, prevW.y, q.x, q.y, VOLT[3], 0.75 * k);
      if (i % 2 === 0) px(ctx, q.x, q.y, VOLT[5], 0.85 * k);
      prevW = q;
    }
  }
}

// ---- rain: far world sheet + near screen sheet, real world landings --------------------------------
const FAR = Object.freeze({
  id: "storm-cloud-far-rain",
  salt: 11,
  n: 54,
  x: Object.freeze([-152, 152]),
  y: Object.freeze([-112, -46]),
  m: Object.freeze([3, 4]), // whole falls per 3 s loop
  len: Object.freeze([3.2, 5.2]), // world units of streak
  alpha: Object.freeze([0.3, 0.5]),
});
const NEAR = Object.freeze({
  id: "storm-cloud-near-rain",
  salt: 29,
  n: 40,
  x: Object.freeze([-152, 152]),
  y: Object.freeze([10, 105]),
  m: Object.freeze([9, 11]),
  len: Object.freeze([14, 24]), // design px of streak
  alpha: Object.freeze([0.7, 1]),
});
const SPLASH_AGE = 0.6;
const SLANT = 0.42; // upstream: screen dx per screen dy
const SLANT_WORLD = 0.36; // design px of world x drift per world unit of z (0.36 / 0.85 = 0.42 on screen)
const CLOUD_RAIN_Z = CLOUD.baseZ;

function landingOf(base, slot, fall, xr, yr) {
  return {
    x: lerp(xr[0], xr[1], rand(base, slot, fall * 8 + 1)),
    y: lerp(yr[0], yr[1], rand(base, slot, fall * 8 + 2)),
  };
}
function fallCountOf(base, slot, range) {
  return range[0] + Math.floor(rand(base, slot, 72) * (range[1] - range[0] + 1));
}
/** Upstream storm-cloud lights rain only while a flash burns: 0 = dim, 1 = lit, 2 = white-hot. */
function rainLight(flash) {
  return flash > 0.75 ? 2 : flash > 0.4 ? 1 : 0;
}

function farDropsOf(frame, seed, flash) {
  const S = sanitizeSeed(seed, defaultSeed);
  const base = S + FAR.salt;
  const ph = phaseOf(frame);
  const lit = rainLight(flash);
  const out = [];
  for (let i = 0; i < FAR.n; i += 1) {
    const m = fallCountOf(base, i, FAR.m);
    const s = ph * m + rand(base, i, 71);
    const k = Math.floor(s);
    const u = s - k;
    const j = mod(k, m);
    const landing = landingOf(base, i, j, FAR.x, FAR.y);
    const depth = (landing.y - FAR.y[0]) / (FAR.y[1] - FAR.y[0]);
    const zHead = CLOUD_RAIN_Z * (1 - u);
    const len = lerp(FAR.len[0], FAR.len[1], depth);
    const zTail = Math.min(CLOUD_RAIN_Z, zHead + len);
    out.push({
      slot: i,
      fallIndex: j,
      fallsPerLoop: m,
      u,
      depth,
      lit,
      landing,
      zHead,
      zTail,
      head: { x: landing.x + SLANT_WORLD * zHead, y: landing.y, z: zHead },
      tail: { x: landing.x + SLANT_WORLD * zTail, y: landing.y, z: zTail },
      mid: { x: landing.x + SLANT_WORLD * lerp(zHead, zTail, 0.5), y: landing.y, z: lerp(zHead, zTail, 0.5) },
      alpha: lerp(FAR.alpha[0], FAR.alpha[1], depth),
      sizePx: Math.min(6.4, Math.hypot(SLANT_WORLD, 1) * Math.abs(zTail - zHead) * 0.85),
      brightness: 1.4 + depth,
    });
  }
  return out;
}

function nearDropsOf(frame, seed, flash) {
  const S = sanitizeSeed(seed, defaultSeed) + NEAR.salt;
  const ph = phaseOf(frame);
  const lit = rainLight(flash);
  const out = [];
  for (let i = 0; i < NEAR.n; i += 1) {
    const m = fallCountOf(S, i, NEAR.m);
    const s = ph * m + rand(S, i, 71);
    const k = Math.floor(s);
    const u = s - k;
    const j = mod(k, m);
    const landing = landingOf(S, i, j, NEAR.x, NEAR.y);
    const depth = (landing.y - NEAR.y[0]) / (NEAR.y[1] - NEAR.y[0]);
    out.push({
      slot: i,
      fallIndex: j,
      fallsPerLoop: m,
      u,
      depth,
      lit,
      landing,
      lenPx: lerp(NEAR.len[0], NEAR.len[1], depth) + rand(S, i, j * 8 + 3) * 3,
      alpha: lerp(NEAR.alpha[0], NEAR.alpha[1], depth),
      sizePx: 0,
      brightness: 5.4 + depth * 1.4,
    });
    out[out.length - 1].sizePx = out[out.length - 1].lenPx;
  }
  return out;
}

function farSplashesOf(frame, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const base = S + FAR.salt;
  const ph = phaseOf(frame);
  const out = [];
  for (let i = 0; i < FAR.n; i += 1) {
    const m = fallCountOf(base, i, FAR.m);
    const s = ph * m + rand(base, i, 71);
    const k = Math.floor(s);
    const u = s - k;
    const fall = DURATION / m;
    for (let back = 1; back < 3; back += 1) {
      const age = u * fall + (back - 1) * fall;
      if (age >= SPLASH_AGE) break;
      const jp = mod(k - back, m);
      if (rand(base, i, jp * 8 + 5) > 0.72) continue;
      const landing = landingOf(base, i, jp, FAR.x, FAR.y);
      const depth = (landing.y - FAR.y[0]) / (FAR.y[1] - FAR.y[0]);
      const size = lerp(0.08, 0.3, depth);
      const life = 0.22 + 0.14 * size;
      if (age >= life) continue;
      out.push({
        layer: "far",
        slot: i,
        fallIndex: jp,
        world: landing,
        age,
        size,
        life,
        colors: { hot: RAIN_RAMP[3], cool: RAIN_RAMP[2], white: WHITE },
        seed: rand(base, i, jp * 8 + 4),
      });
    }
  }
  return out;
}

function nearSplashesOf(frame, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + NEAR.salt;
  const ph = phaseOf(frame);
  const out = [];
  for (let i = 0; i < NEAR.n; i += 1) {
    const m = fallCountOf(S, i, NEAR.m);
    const s = ph * m + rand(S, i, 71);
    const k = Math.floor(s);
    const u = s - k;
    const fall = DURATION / m;
    for (let back = 1; back < 4; back += 1) {
      const age = u * fall + (back - 1) * fall;
      if (age >= SPLASH_AGE) break;
      const jp = mod(k - back, m);
      const landing = landingOf(S, i, jp, NEAR.x, NEAR.y);
      const depth = (landing.y - NEAR.y[0]) / (NEAR.y[1] - NEAR.y[0]);
      const size = lerp(0.34, 1, depth);
      const life = 0.22 + 0.14 * size;
      if (age >= life) continue;
      out.push({
        layer: "near",
        slot: i,
        fallIndex: jp,
        world: landing,
        age,
        size,
        life,
        colors: { hot: RAIN_RAMP[3], cool: VOLT[4], white: WHITE },
        seed: rand(S, i, jp * 8 + 4),
      });
    }
  }
  return out;
}

/** A crisp splash crown at the projected landing point (same shape family as the upstream `splash`). */
function drawCrown(ctx, x, y, age, size, c) {
  const life = 0.22 + 0.14 * size;
  const u = clamp(age / life);
  if (u >= 1) return;
  const X = Math.round(x);
  const Y = Math.round(y);
  if (age < 0.1) {
    const up = age < 0.033 ? 1 : age < 0.067 ? 2 : 2 + (size > 0.5 ? 1 : 0);
    px(ctx, X, Y - 1, age < 0.05 ? c.white : c.hot);
    const arm = Math.min(up, size > 0.5 ? 3 : 1);
    for (let d = 1; d <= arm; d += 1) {
      const yy = Y - 1 - (d > 1 ? d - 1 : 0);
      px(ctx, X - d, yy, d === 1 ? c.hot : c.cool);
      px(ctx, X + d, yy, d === 1 ? c.hot : c.cool);
    }
  }
  if (u > 0.15) {
    const w = Math.round(1 + (1.5 + 3.5 * size) * Math.sqrt(u));
    const gap = u > 0.55 ? Math.max(0, w - 2) : -1;
    for (let d = -w; d <= w; d += 1) {
      if (Math.abs(d) <= gap) continue;
      px(ctx, X + d, Y, Math.abs(d) >= w - 1 && u < 0.6 ? c.hot : c.cool);
    }
  }
  const nd = size > 0.5 ? 2 : 1;
  if (age < 0.3) {
    for (let d = 0; d < nd; d += 1) {
      const vx = (rand(c.seed, d, 1) - 0.5) * 2 * (20 + 30 * size);
      const vy = -(50 + rand(c.seed, d, 2) * 60 * (0.4 + size));
      const yy = Y - 1 + vy * age + 475 * age * age;
      if (yy < Y - 0.5) px(ctx, X + vx * age, yy, age < 0.1 ? c.white : c.hot);
    }
  }
}

function drawFarRain(ctx, project, drops) {
  const body = [
    [RAIN_RAMP[1], RAIN_RAMP[1], RAIN_RAMP[2]],
    [VOLT[3], VOLT[3], VOLT[4]],
    [VOLT[5], VOLT[5], WHITE],
  ];
  const head = [
    [RAIN_RAMP[2], RAIN_RAMP[2], RAIN_RAMP[3]],
    [VOLT[4], VOLT[4], VOLT[5]],
    [VOLT[6], WHITE, WHITE],
  ];
  for (const st of drops) {
    // the last sub-pixel just before the landing point fades into the splash (no state mutation in draw)
    const alpha = st.alpha * (st.zHead < 0.6 ? 0.4 : 1);
    if (alpha <= 0.02) continue;
    const h = project(st.head);
    const t = project(st.tail);
    const m = project(st.mid);
    linePx(ctx, t.x, t.y, m.x, m.y, body[st.lit][0], alpha * 0.7);
    linePx(ctx, m.x, m.y, h.x, h.y, body[st.lit][1], alpha);
    px(ctx, h.x, h.y, head[st.lit][2], Math.min(1, alpha + 0.2));
  }
}

function drawNearRain(ctx, project, drops, flash) {
  const body = [
    [RAIN_RAMP[2], RAIN_RAMP[3], RAIN_RAMP[3]],
    [VOLT[3], VOLT[4], VOLT[4]],
    [VOLT[5], VOLT[5], WHITE],
  ];
  for (const st of drops) {
    const G = project({ x: st.landing.x, y: st.landing.y, z: 0 });
    const tailY = G.y - st.lenPx;
    if (tailY > 186) continue;
    const tail = { x: G.x - SLANT * st.lenPx, y: tailY };
    const mid = { x: G.x - SLANT * st.lenPx * 0.45, y: G.y - st.lenPx * 0.45 };
    linePx(ctx, tail.x, tail.y, mid.x, mid.y, body[st.lit][0], st.alpha * 0.8);
    linePx(ctx, mid.x, mid.y, G.x, G.y, body[st.lit][1], st.alpha);
    px(ctx, G.x, G.y, body[st.lit][2], 1);
    if (flash > 0.35) glowPx(ctx, G.x, G.y, 4, VOLT[4], 0.16 * Math.min(1, flash));
  }
}

// ---- the bolt: jagged 3D channel from the cloud base to a fixed world landing point -----------------
const sub3 = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) });
const unit3 = (v) => {
  const l = Math.hypot(v.x, v.y, v.z ?? 0) || 1;
  return { x: v.x / l, y: v.y / l, z: (v.z ?? 0) / l };
};
const cross3 = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
function perpendicularFrame(a, b) {
  const d = unit3(sub3(b, a));
  const ref = Math.abs(d.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
  const u = unit3(cross3(d, ref));
  const v = unit3(cross3(d, u));
  return { u, v };
}

/** A branching jagged 3D bolt path from a to b (midpoint displacement + forks, forks of forks). */
function worldPaths(seed, salt, a, b, jag, forks, w, depth) {
  const out = [];
  const { u, v } = perpendicularFrame(a, b);
  const L = Math.hypot(b.x - a.x, b.y - a.y, (b.z ?? 0) - (a.z ?? 0)) || 1;
  let pts = [{ x: a.x, y: a.y, z: a.z ?? 0 }, { x: b.x, y: b.y, z: b.z ?? 0 }];
  let off = L * jag;
  let gen = 0;
  const target = 2 + L / 3.5;
  while (pts.length < target && gen < 6) {
    const nxt = [pts[0]];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const o1 = (rand(seed, salt + i * 7 + gen * 131, 3) - 0.5) * 2 * off;
      const o2 = (rand(seed, salt + i * 7 + gen * 131 + 2, 5) - 0.5) * 2 * off;
      nxt.push(
        {
          x: (p0.x + p1.x) / 2 + u.x * o1 + v.x * o2,
          y: (p0.y + p1.y) / 2 + u.y * o1 + v.y * o2,
          z: (p0.z + p1.z) / 2 + u.z * o1 + v.z * o2,
        },
        p1,
      );
    }
    pts = nxt;
    off *= 0.55;
    gen += 1;
  }
  out.push({ pts, w, depth });
  if (depth < 2) {
    for (let i = 2; i < pts.length - 3; i += 1) {
      if (rand(seed, salt + i * 11 + depth * 17, 7) > forks / (1 + depth) / Math.max(4, pts.length / 6)) continue;
      const p0 = pts[i];
      const p1 = pts[Math.min(pts.length - 1, i + 3)];
      const d = unit3(sub3(p1, p0));
      const ang = rand(seed, salt + i * 13 + depth * 19, 9) * TAU;
      const dir = unit3({
        x: Math.cos(ang) + d.x * 0.6,
        y: Math.sin(ang) * 0.7 + d.y * 0.6,
        z: -0.5 - rand(seed, salt + i * 17 + depth * 23, 11) * 0.7,
      });
      const len = L * (1 - i / pts.length) * (0.25 + rand(seed, salt + i * 19 + depth * 29, 13) * 0.3);
      out.push(
        ...worldPaths(
          seed,
          salt + 1000 + i * 37,
          p0,
          { x: p0.x + dir.x * len, y: p0.y + dir.y * len, z: p0.z + dir.z * len },
          jag * 1.1,
          forks,
          w * 0.55,
          depth + 1,
        ),
      );
    }
  }
  return out;
}

/** The fixed world landing point of this seed's bolt (never time dependent). */
function landingPointOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const rootBillow = BILLOWS[BOLT_BILLOW];
  return {
    x: rootBillow[0] * SX + (rand(S, 61, 1) - 0.5) * 10 + (rand(S, 62, 1) - 0.5) * 48,
    y: 18 + (rand(S, 63, 1) - 0.5) * 16,
    z: 0,
  };
}

/** The bolt's fixed cloud-base root and its forked channel (fixed by the seed, re-used by every flash frame). */
function boltOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const rootBillow = BILLOWS[BOLT_BILLOW];
  const root = {
    x: rootBillow[0] * SX + (rand(S, 51, 1) - 0.5) * 8,
    y: CLOUD.y + (rand(S, 52, 1) - 0.5) * 6,
    z: CLOUD.baseZ + (UP_BASE - rootBillow[1]) * SZ - 2,
  };
  const landing = landingPointOf(S);
  const paths = worldPaths(S + 300, 17, root, landing, 0.2, 0.7, 1, 0);
  return { root, landing, paths };
}

/** Ink a projected bolt: deep halo, pale body, white-hot core, light along the channel. */
function drawBoltPaths(ctx, project, paths, k, opts = {}) {
  if (k <= 0.04) return;
  const { hero = false, width = 1 } = opts;
  const projected = paths.map((path) => ({ pts: path.pts.map((p) => project(p)), w: path.w }));
  // halo
  for (const path of projected) {
    if (path.w < 1 && k < 0.5) continue;
    const spread = path.w >= 1 ? (k > 0.6 ? 2 : 1.5) * width : 1;
    for (let i = 0; i < path.pts.length - 1; i += 1) {
      const a = path.pts[i];
      const b = path.pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      for (let s = -1; s <= 1; s += 2) {
        for (let step = 1; step <= Math.round(spread); step += 1) {
          linePx(ctx, a.x + nx * step, a.y + ny * step, b.x + nx * step, b.y + ny * step, VOLT[2], 0.32 * k * (1 - (step - 1) / (spread + 1)));
        }
        void s;
      }
    }
  }
  // body
  for (const path of projected) {
    if (path.w < 1 && k < 0.45) continue;
    for (let i = 0; i < path.pts.length - 1; i += 1) {
      linePx(ctx, path.pts[i].x, path.pts[i].y, path.pts[i + 1].x, path.pts[i + 1].y, hero ? VOLT[5] : VOLT[4], 0.92 * k);
    }
  }
  // white-hot core on the trunk
  for (const path of projected) {
    if (path.w < 1) continue;
    for (let i = 0; i < path.pts.length - 1; i += 1) {
      linePx(ctx, path.pts[i].x, path.pts[i].y, path.pts[i + 1].x, path.pts[i + 1].y, hero || k > 0.85 ? WHITE : VOLT[6], k);
    }
  }
  // light along the channel
  for (const path of projected) {
    const stride = Math.max(2, Math.floor(path.pts.length / 4));
    for (let i = 1; i < path.pts.length - 1; i += stride) {
      glowPx(ctx, path.pts[i].x, path.pts[i].y, path.w >= 1 ? 9 : 5, VOLT[4], 0.14 * k * Math.max(0.5, path.w));
    }
  }
}

// ---- strike state (one contiguous ground-contact episode per loop) --------------------------------
/** Ground-contact activity of one frame: 0 outside the single strike episode, else 0..1. */
function strikeHeatOf(frame) {
  const since = frame - BOLT_FRAME;
  if (since < 0 || since > STRIKE_HEAT_FRAMES) return 0;
  return Math.pow(clamp(1 - since / STRIKE_HEAT_FRAMES), 1.5);
}
function strikeKOf(frame) {
  const since = frame - BOLT_FRAME;
  return since >= 0 && since < BOLT_FLICKER.length ? BOLT_FLICKER[since] : 0;
}
function strikeActivityOf(frame) {
  return Math.max(strikeKOf(frame), strikeHeatOf(frame) * 0.55);
}

/** Ground scorch + heat + strike light + cooling embers, all at the fixed world landing point. */
function drawStrikeGround(ctx, project, landing, frame, seed) {
  const heat = strikeHeatOf(frame);
  const k = strikeKOf(frame);
  // a permanent charred patch (identical at the loop start and end, so the seam stays continuous)
  groundDisc(ctx, project, landing, 11, {
    step: 1,
    alphaAt(u, wx, wy) {
      const n = rand(seed, Math.round(wx * 11) + 977, Math.round(wy * 11) + 41);
      return (0.5 + 0.35 * heat) * (1 - u) * (0.55 + 0.45 * n);
    },
    colorAt(u, wx, wy) {
      const n = rand(seed, Math.round(wx * 11) + 977, Math.round(wy * 11) + 41);
      return n > 0.5 ? "#140f18" : "#241d2b";
    },
  });
  if (heat <= 0.02 && k <= 0.02) return;
  // white-hot centre cooling through the fire ramp to soot
  groundDisc(ctx, project, landing, 9, {
    step: 1,
    alphaAt(u) {
      return heat * (1.2 - u) * 0.9;
    },
    colorAt(u) {
      const T = heat * (1.25 - u);
      if (T > 0.75) return WHITE;
      if (T > 0.5) return "#ffe9a8";
      if (T > 0.3) return "#ffb648";
      if (T > 0.15) return VOLT[3];
      return VOLT[2];
    },
  });
  groundRing(ctx, project, landing, {
    radius: 3 + 9 * (1 - heat),
    color: VOLT[4],
    alpha: 0.4 * heat,
    segments: 30,
  });
  // embers still glowing in the scorch
  const ember = Math.max(0, heat - 0.12);
  if (ember > 0.02) {
    for (let i = 0; i < 9; i += 1) {
      const a = rand(seed, 300 + i, 9) * TAU;
      const d = 10 * Math.sqrt(rand(seed, 310 + i, 9));
      const q = project({ x: landing.x + Math.cos(a) * d, y: landing.y + Math.sin(a) * d * 0.6, z: 0 });
      px(ctx, q.x, q.y, ember > 0.5 ? "#ffd27a" : VOLT[3], ember * (0.4 + 0.6 * rand(seed, 320 + i, 9)));
    }
  }
  // the wet floor throws the flash back up
  if (k > 0.05) {
    const G = project(landing);
    disc(ctx, G.x, G.y - 1, 2 + 4 * k, VOLT[5], 0.85 * k);
    disc(ctx, G.x, G.y - 1, 1 + 2 * k, WHITE, k);
    glowPx(ctx, G.x, G.y - 6, 20, VOLT[4], 0.3 * k);
  }
}

/** Ballistic sparks + skittering floor arcs at the bolt's landing point (world geometry). */
function drawSparks(ctx, project, landing, frame, seed) {
  const since = frame - BOLT_FRAME;
  if (since < 0 || since > 24) return;
  const k = strikeKOf(frame);
  const age = since / FPS;
  const S = sanitizeSeed(seed, defaultSeed);
  // arcs skittering out over the wet floor while the channel still burns
  if (k > 0.05) {
    const arcs = 4;
    for (let i = 0; i < arcs; i += 1) {
      const side = i % 2 ? 1 : -1;
      const fr = rand(S + 977, i, frame);
      const len = (8 + fr * 14) * (0.6 + 0.4 * k);
      const pts = worldPaths(S + 40 + i, frame + i * 17, { x: landing.x + side, y: landing.y, z: 0.6 }, {
        x: landing.x + side * len,
        y: landing.y + (rand(S + 13, i, frame) - 0.5) * 6,
        z: 0.2,
      }, 0.35, 0, 1, 0);
      for (const path of pts) {
        for (let n = 0; n < path.pts.length - 1; n += 1) {
          const a = project(path.pts[n]);
          const b = project(path.pts[n + 1]);
          linePx(ctx, a.x, a.y, b.x, b.y, i % 2 ? VOLT[5] : VOLT[3], 0.8 * k);
        }
      }
    }
  }
  // sparks thrown off the floor (upstream flight(): gravity + drag + a floor bounce)
  for (let j = 0; j < 16; j += 1) {
    const q = rand(S, 31 + j, 1);
    const life = 0.25 + q * 0.4;
    if (age >= life) continue;
    const ang = -Math.PI / 2 + (rand(S, 31 + j, 2) - 0.5) * 2.6;
    const sp = 40 + rand(S, 31 + j, 3) * 110;
    const vx = Math.cos(ang) * sp * 0.55;
    const vz = Math.sin(ang) * sp;
    const vy = (rand(S, 31 + j, 4) - 0.5) * 30;
    const t = age;
    let z = 0.4 + vz * t - 0.5 * 520 * t * t;
    if (z < 0) z = 0;
    const x = landing.x + vx * t;
    const y = landing.y + vy * t;
    const prevZ = 0.4 + vz * Math.max(0, t - 0.03) - 0.5 * 520 * Math.max(0, t - 0.03) ** 2;
    const a = project({ x, y, z });
    const b = project({ x: landing.x + vx * Math.max(0, t - 0.03), y: landing.y + vy * Math.max(0, t - 0.03), z: Math.max(0, prevZ) });
    const fade = 1 - t / life;
    const head = fade > 0.6 ? SPARKS[0] : fade > 0.3 ? SPARKS[1] : SPARKS[2];
    linePx(ctx, b.x, b.y, a.x, a.y, SPARKS[3], 0.7 * fade);
    px(ctx, a.x, a.y, head, fade);
  }
}

// ---- wet floor: sheen, pools, flash-lit patches, rain splash rings --------------------------------
function poolsOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 5 }, (_, i) => ({
    i,
    y: -100 + i * 46 + (rand(S, i, 61) - 0.5) * 12,
    x0: -140 + rand(S, i, 60) * 86,
    w: 30 + rand(S, i, 63) * 46,
  }));
}

function drawWetFloor(ctx, project, frame, seed, flash, landing) {
  const S = sanitizeSeed(seed, defaultSeed);
  const ph = phaseOf(frame);
  const pools = poolsOf(S);
  for (const pool of pools) {
    const right = pool.x0 + pool.w;
    for (let wx = Math.ceil(pool.x0); wx <= Math.floor(right); wx += 1) {
      const q = project({ x: wx, y: pool.y, z: 0 });
      const edge = wx < pool.x0 + 2 || wx > right - 2;
      const n = rand(S, wx, pool.i * 8 + 3);
      const d = Math.abs(wx - landing.x) / 150;
      const litAlpha = clamp(flash * (1.35 - d));
      if (litAlpha > 0.03) px(ctx, q.x, q.y, d < 0.25 && flash > 0.5 ? VOLT[4] : VOLT[3], litAlpha);
      else if (edge) px(ctx, q.x, q.y, RAIN_RAMP[2], 0.9);
      else {
        px(ctx, q.x, q.y, n > 0.62 ? RAIN_RAMP[0] : "#171d2b", 0.72);
        if (n > 0.9) px(ctx, q.x, q.y - 1, RAIN_RAMP[2], 0.46);
      }
    }
    const gx = pool.x0 + 3 + (pool.w - 6) * (0.5 + 0.5 * Math.sin(TAU * (2 * ph + pool.i * 0.37)));
    const gq = project({ x: gx, y: pool.y, z: 0 });
    px(ctx, gq.x, gq.y, RAIN_RAMP[3], 0.9);
    glowPx(ctx, gq.x, gq.y, 4, RAIN_RAMP[2], 0.16);
  }
  // sparse wet sheen over the rest of the floor (world samples, no screen-locked pattern)
  for (let i = 0; i < 60; i += 1) {
    if (rand(S, i, 33) > 0.55) continue;
    const wx = lerp(-150, 150, rand(S, i, 31));
    const wy = lerp(-112, 112, rand(S, i, 32));
    const q = project({ x: wx, y: wy, z: 0 });
    const a = 0.16 + rand(S, i, 34) * 0.22;
    px(ctx, q.x, q.y, flash > 0.4 ? VOLT[3] : "#1b2434", a + flash * 0.2);
  }
  // the bolt's reflection in the wet floor, broken by ripples
  if (flash > 0.25) {
    for (let j = 0; j < 9; j += 1) {
      if (rand(S, j, frame) > 0.8) continue;
      const wob = Math.sin(j * 1.7 + TAU * 5 * ph) * 1.4;
      const q = project({ x: landing.x + wob, y: landing.y + 5 + j * 3.2, z: 1 });
      px(ctx, q.x, q.y, j < 4 ? WHITE : VOLT[4], flash * (1.05 - j / 12));
    }
  }
}

// ---- frame assembly -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + 3))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 */
export function frameAt(t, options = {}) {
  const frame = frameOf(t);
  const phase = phaseOf(frame);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const discharges = dischargesOf(frame);
  const billows = billowsOf(seed, phase);
  const lit = billows.map((b) => discharges.get(b.index) ?? 0);
  const flash = Math.max(0, ...discharges.values());
  const landing = landingPointOf(seed);
  const bolt = boltOf(seed);
  const farDrops = farDropsOf(frame, seed, flash);
  const nearDrops = nearDropsOf(frame, seed, flash);
  const farSplashes = farSplashesOf(frame, seed);
  const nearSplashes = nearSplashesOf(frame, seed);
  const strikeK = strikeKOf(frame);
  // the noise texture scrolls exactly one full lattice tile per loop
  const drift = NOISE_N * phase;

  const items = [];

  // ---- ground layer: wet floor, rain splashes, the bolt's scorch --------------------------------
  items.push({
    id: "storm-cloud-floor",
    layer: "ground",
    groundPoint: { x: 0, y: -120 },
    draw(ctx, project) {
      drawWetFloor(ctx, project, frame, seed, flash, landing);
    },
  });
  items.push({
    id: "storm-cloud-rain-splash",
    layer: "ground",
    groundPoint: { x: 0, y: 106 },
    draw(ctx, project) {
      for (const splash of farSplashes) {
        const G = project({ x: splash.world.x, y: splash.world.y, z: 0 });
        drawCrown(ctx, G.x, G.y, splash.age, splash.size, splash.colors);
      }
      for (const splash of nearSplashes) {
        const G = project({ x: splash.world.x, y: splash.world.y, z: 0 });
        drawCrown(ctx, G.x, G.y, splash.age, splash.size, splash.colors);
      }
    },
  });
  items.push({
    id: "storm-cloud-strike-ground",
    layer: "ground",
    groundPoint: { x: landing.x, y: landing.y },
    draw(ctx, project) {
      drawStrikeGround(ctx, project, landing, frame, seed);
    },
  });

  // ---- world layer: far rain sheet (behind every actor/pillar), cloud, bolt, sparks -------------
  items.push({
    id: "storm-cloud-far-rain",
    layer: "world",
    groundPoint: { x: 0, y: FAR.y[0] },
    draw(ctx, project) {
      drawFarRain(ctx, project, farDrops);
    },
  });
  items.push({
    id: "storm-cloud-deck",
    layer: "world",
    groundPoint: { x: CLOUD.x, y: CLOUD.y },
    draw(ctx, project) {
      drawCloud(ctx, project, { billows, lit, seed, phase, frame, drift });
    },
  });
  items.push({
    id: "storm-cloud-bolt",
    layer: "world",
    groundPoint: { x: landing.x, y: landing.y },
    draw(ctx, project) {
      if (strikeK <= 0.04) return;
      drawBoltPaths(ctx, project, bolt.paths, strikeK, { hero: frame === BOLT_FRAME, width: frame === BOLT_FRAME ? 1.15 : 1 });
      // the node where the channel meets the floor
      const G = project(landing);
      const k = strikeK;
      disc(ctx, G.x, G.y, 3 * k + 1.5, VOLT[2], 0.9);
      disc(ctx, G.x, G.y, 3 * k + 0.5, VOLT[5], 0.95);
      disc(ctx, G.x, G.y, 2 * k, WHITE, 1);
      glowPx(ctx, G.x, G.y - 10, 22, VOLT[4], 0.4 * k);
    },
  });
  items.push({
    id: "storm-cloud-sparks",
    layer: "world",
    groundPoint: { x: landing.x, y: landing.y },
    draw(ctx, project) {
      drawSparks(ctx, project, landing, frame, seed);
    },
  });

  // ---- screen layer: near rain in front of the actors, then the controlled full-screen flash -----
  items.push({
    id: "storm-cloud-near-rain",
    layer: "screen",
    draw(ctx, project) {
      drawNearRain(ctx, project, nearDrops, flash);
    },
  });
  items.push({
    id: "storm-cloud-flash",
    layer: "screen",
    draw(ctx) {
      // controlled alpha: a subtle full-frame cool wash only on the bolt's flicker frames
      if (strikeK <= 0.04) return;
      const a = 0.1 * strikeK;
      ctx.globalAlpha = a;
      ctx.fillStyle = VOLT[5];
      ctx.globalCompositeOperation = "source-over";
      ctx.fillRect(0, 0, 320, 180);
      if (strikeK > 0.8) {
        ctx.globalAlpha = 0.08 * strikeK;
        ctx.fillStyle = WHITE;
        ctx.fillRect(0, 0, 320, 54);
      }
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx lightning/storm-cloud, MIT) for the horizontal reference. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg,
  });
}

// ---- test / telemetry hooks (not part of the sample interface) -------------------------------------
export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DURATION, loop: true, fps: FPS, frames: FRAMES }),
  frameOf,
  loopTime(t) {
    const frame = frameOf(t);
    return { frame, phase: phaseOf(frame), time: frame / FPS };
  },
  cloud: Object.freeze({
    anchor: Object.freeze({ x: CLOUD.x, y: CLOUD.y, baseZ: CLOUD.baseZ, topZ: CLOUD.topZ }),
    ramp: CLOUD_RAMP,
    billows: BILLOWS,
    billowsAt(t, seed = defaultSeed) {
      return billowsOf(sanitizeSeed(seed, defaultSeed), phaseOf(frameOf(t)));
    },
    /** Billow index -> discharge strength for one frame (the upstream fixed-frame table + bolt root). */
    litAt(t) {
      const frame = frameOf(t);
      return Object.fromEntries(dischargesOf(frame));
    },
    flashAt(t) {
      return Math.max(0, ...dischargesOf(frameOf(t)).values());
    },
    discharges: FLASHES,
  }),
  bolt: Object.freeze({
    frame: BOLT_FRAME,
    billow: BOLT_BILLOW,
    flicker: BOLT_FLICKER,
    endFrame: BOLT_END,
    strikeHeatFrames: STRIKE_HEAT_FRAMES,
    landingOf(seed = defaultSeed) {
      return landingPointOf(sanitizeSeed(seed, defaultSeed));
    },
    pathsOf(seed = defaultSeed) {
      return boltOf(sanitizeSeed(seed, defaultSeed)).paths;
    },
    rootOf(seed = defaultSeed) {
      return boltOf(sanitizeSeed(seed, defaultSeed)).root;
    },
  }),
  strike: Object.freeze({
    landingOf(seed = defaultSeed) {
      return landingPointOf(sanitizeSeed(seed, defaultSeed));
    },
    heatAt(t) {
      return strikeHeatOf(frameOf(t));
    },
    kAt(t) {
      return strikeKOf(frameOf(t));
    },
    activityAt(t) {
      return strikeActivityOf(frameOf(t));
    },
    /** Colours the fresh impact paints (absent on a quiet frame -> pixel-level strike evidence). */
    hotColors: Object.freeze([WHITE, "#ffe9a8", "#ffb648", "#ffd27a", VOLT[2], VOLT[3], VOLT[4], VOLT[5]]),
    /** Cloud ramp index from which a pixel can only be reached while a discharge burns inside the cloud. */
    cloudBrightFrom: 7,
  }),
  rain: Object.freeze({
    far: FAR,
    near: NEAR,
    splashAge: SPLASH_AGE,
    slant: SLANT,
    landingOf,
    fallCountOf,
    farLandingAt(slot, fall, seed = defaultSeed) {
      return landingOf(sanitizeSeed(seed, defaultSeed) + FAR.salt, slot, fall, FAR.x, FAR.y);
    },
    nearLandingAt(slot, fall, seed = defaultSeed) {
      return landingOf(sanitizeSeed(seed, defaultSeed) + NEAR.salt, slot, fall, NEAR.x, NEAR.y);
    },
    farFallCountAt(slot, seed = defaultSeed) {
      return fallCountOf(sanitizeSeed(seed, defaultSeed) + FAR.salt, slot, FAR.m);
    },
    nearFallCountAt(slot, seed = defaultSeed) {
      return fallCountOf(sanitizeSeed(seed, defaultSeed) + NEAR.salt, slot, NEAR.m);
    },
    farDropsAt(t, options = {}) {
      const frame = frameOf(t);
      const seed = sanitizeSeed(options.seed, defaultSeed);
      const flash = Math.max(0, ...dischargesOf(frame).values());
      return farDropsOf(frame, seed, flash);
    },
    nearDropsAt(t, options = {}) {
      const frame = frameOf(t);
      const seed = sanitizeSeed(options.seed, defaultSeed);
      const flash = Math.max(0, ...dischargesOf(frame).values());
      return nearDropsOf(frame, seed, flash);
    },
    farSplashesAt(t, options = {}) {
      return farSplashesOf(frameOf(t), sanitizeSeed(options.seed, defaultSeed));
    },
    nearSplashesAt(t, options = {}) {
      return nearSplashesOf(frameOf(t), sanitizeSeed(options.seed, defaultSeed));
    },
  }),
  floor: Object.freeze({
    poolsOf(seed = defaultSeed) {
      return poolsOf(sanitizeSeed(seed, defaultSeed));
    },
  }),
  projectionBasis,
});