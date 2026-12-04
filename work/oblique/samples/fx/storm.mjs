// Sample — pixelfx weather/storm, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/weather/storm.js` at 5294518c (byte-identical vendored copy under
// ../vendor/pixelfx/; MIT — upstream in turn adapts Sprite Fusion's open-source lightning and rain, MIT,
// Copyright (c) 2026 Hugo Duprez).
//
// Beats kept from the original:
//   * driving rain at two clearly graded depths under a churning cloud deck: short / dim / slow far drops and
//     long / bright / fast near drops that splash on the wet floor;
//   * the strike: a stepped leader feels its way down out of the cloud, the first stroke lands at t=3.0, a
//     restrike runs down the SAME channel 0.3 s later (the double flash), lighting the cloud deck from inside and
//     the rain and the wet floor around it; sparks skip off the ground and the scorch cools;
//   * sheet lightning swells inside the clouds at t=6.4, spider lightning crawls along the cloud base, a far
//     corner of the deck flickers at t=8.6; the 10 s loop is the upstream cycle.
//
// Oblique rebuild:
//   * the storm deck is a WORLD-ANCHORED billboard at the fixed world anchor (0,-26): five rows of rolls live at
//     world (x,y,z) with cloud-base z ~66 and cloud-top z ~110, are projected through the host projection, fused
//     into one coverage field, shaded as one mass, clipped flat at the projected cloud-base line and ragged with
//     integer-tile scrolling noise. No cloud pixel is authored in screen coordinates: translating the host
//     projection translates every cloud pixel 1:1 (the acceptance suite proves it);
//   * rain falls from the cloud base (world z = 66) to REAL world landing points. The far sheet is a world-layer
//     depth batch sorted behind every actor / the pillar, the near sheet is a `layer:"screen"` batch drawn after
//     all world entries (in front of the actors). Every splash is a ground-layer item at project({x, y, 0}) of its
//     own landing point; pools / sheen / ground mist are world ground items as well;
//   * the bolt is a jagged 3D world channel from the cloud base down to a fixed world landing point, with three
//     long forks peeling off it (and twigs of their own), inked halo / body / core, and the restrike re-uses the
//     same channel with fewer forks; the impact scorch, floor glow, skitter arcs and ballistic sparks all live at
//     that one fixed landing point (ground layer + world z);
//   * time is quantised to upstream's own 1/30000 s grid and wrapped, so frameAt(t) === frameAt(t + 10) is exact
//     for any float t (not just visually close); every gust / billow / texture drift completes whole cycles per
//     loop, so the seam is continuous as well as periodic.

import { TAU, clamp, fitPalette, lerp, rand, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, disc, glowPx, groundDisc, groundRing, linePx, px } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/weather/storm.js";

export const id = "storm";
export const name = "斜俯视风暴";
export const referenceEffectId = "pixelfx:weather/storm";
export const duration = 10;
export const loop = true;
export const defaultSeed = 5;
export const description =
  "斜俯视风暴：世界锚定的翻滚云层下两层深度的雨（远层在角色之后、近层在镜头之前）落到真实世界落点溅起水花；分叉闪电双击劈在同一条通道上，照亮云、雨与湿地，之后云中片状闪电与云底爬行电光，10 秒精确循环。";

export const keyframes = Object.freeze([
  { t: 0.7, label: "云层翻滚 / 远景雨幕最密" },
  { t: 2.2, label: "近景雨丝最亮 / 水洼反光" },
  { t: 2.62, label: "先导闪电探出云底" },
  { t: 3.0, label: "第一击：分叉闪电劈地，天空与雨被照亮" },
  { t: 3.3, label: "回击：同一通道二次闪光" },
  { t: 6.4, label: "云中片状闪电辉光 + 云底爬行电光" },
  { t: 8.6, label: "远处云际闪烁" },
]);

// ---- palettes (upstream defaults, resampled to the ramps used below) ------------------------------
const SKY = Object.freeze(fitPalette(original.meta.options.palette, 8)); // storm sky / cloud / rain ramp
const BOLT = Object.freeze(fitPalette(original.meta.options.bolt, 6)); // lightning ramp
const CLOUD_RAMP = Object.freeze([SKY[0], SKY[1], SKY[2], SKY[3], SKY[4], SKY[5], SKY[6], BOLT[3], BOLT[4], BOLT[5]]);
const WHITE = "#ffffff";

// ---- timeline: upstream event times on the 10 s loop ----------------------------------------------
const STEPS = 30000; // upstream `snap(t) = round(t * 3e4) / 3e4`
const STEPS_PER_LOOP = 300000;
const T_LEAD = 2.62;
const T1 = 3.0; // first stroke lands
const T2 = 3.3; // restrike down the same channel
const T_SHEET = 6.4; // sheet lightning inside the clouds
const T_FAR = 8.6; // far flicker
const CLOUD_BASE_Z = 66;
const CLOUD = Object.freeze({ x: 0, y: -26 });
const FLASH1 = Object.freeze([1, 0.62, 0.95, 0.4, 0.7, 0.22]);
const FLASH2 = Object.freeze([0.92, 0.5, 0.8, 0.3, 0.12]);

/** Normalised loop phase for effect-local time `t` + the quantised local time (upstream 1/30000 s grid). */
export function loopTime(t) {
  const q = Math.round((Number.isFinite(t) ? t : 0) * STEPS);
  const wrapped = ((q % STEPS_PER_LOOP) + STEPS_PER_LOOP) % STEPS_PER_LOOP;
  return { phase: wrapped / STEPS_PER_LOOP, time: wrapped / STEPS, q: wrapped };
}

const mod = (v, m) => ((v % m) + m) % m;
const wrapSpan = (v, a, b) => a + mod(v - a, b - a);

/** Upstream `env`: frame i of a 30 fps brightness envelope starting at t0. */
const env = (time, t0, E) => {
  const i = Math.floor((time - t0) * 30 + 1e-3);
  return i >= 0 && i < E.length ? E[i] : 0;
};
const flashAt = (time) => Math.max(env(time, T1, FLASH1), env(time, T2, FLASH2));
const leaderAt = (time) => (time > T_LEAD && time < T1 ? 0.25 + 0.2 * Math.sin(TAU * 55 * (time / 10)) : 0);
const preAt = (time) => (time > T_LEAD - 0.5 && time < T_LEAD ? 0.12 * Math.max(0, Math.sin((time - T_LEAD) * 41)) : 0);
function sheetAt(time) {
  const a = time - T_SHEET;
  if (a < 0 || a > 0.9) return 0;
  const p1 = Math.exp(-(((a - 0.08) / 0.05) ** 2));
  const p2 = Math.exp(-(((a - 0.3) / 0.09) ** 2));
  const tail = a > 0.3 ? Math.exp(-(a - 0.3) * 6) * 0.5 : 0;
  return Math.min(1, 0.7 * p1 + p2 + tail) * (Math.floor(a * 30) % 3 === 1 ? 0.75 : 1);
}
const blinkEnv = (a, k) => (a < 0 || a > 0.3 ? 0 : k * (Math.exp(-(((a - 0.06) / 0.04) ** 2)) + 0.65 * Math.exp(-(((a - 0.18) / 0.05) ** 2))));
const farAt = (time) => blinkEnv(time - T_FAR, 0.45);
const far2At = (time) => blinkEnv(time - 0.9, 0.3);
function heatAt(time) {
  if (time < T1) return 0;
  const a = time - T1;
  return Math.pow(clamp(1 - a / 2.0), 1.4); // ground-contact heat bridges the double flash, gone long before the seam
}
function strikeActivityAt(time) {
  return Math.max(flashAt(time), 0.55 * heatAt(time));
}

// ---- deterministic helpers ------------------------------------------------------------------------
const NOISE_N = 32; // noise lattice period (texture scrolls a whole tile per loop -> seamless)
function lattice(seed, ix, iy, salt) {
  const x = ((ix % NOISE_N) + NOISE_N) % NOISE_N;
  const y = ((iy % NOISE_N) + NOISE_N) % NOISE_N;
  return rand(seed, x, y * NOISE_N + salt);
}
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
const loopSin = (phase, cycles, offset) => Math.sin(TAU * (cycles * phase + offset));

/** Affine projection basis at the world origin (design px per world unit). */
function projectionBasis(project) {
  const o = project({ x: 0, y: 0, z: 0 });
  const ex = project({ x: 1, y: 0, z: 0 });
  const ey = project({ x: 0, y: 1, z: 0 });
  const ez = project({ x: 0, y: 0, z: 1 });
  return { x: ex.x - o.x || 1, y: ex.y - o.y, depth: ey.y - o.y || 1, height: ez.y - o.y || -1, originX: o.x, originY: o.y };
}

// ---- the cloud deck: rows of rolls hanging low over the strike -------------------------------------
const CLOUD_ROWS = Object.freeze([
  Object.freeze({ dy: -9, dz: 38, n: 13, r: Object.freeze([8, 13]), sq: 0.62, salt: 1 }),
  Object.freeze({ dy: -4, dz: 31, n: 15, r: Object.freeze([12, 18]), sq: 0.82, salt: 2 }),
  Object.freeze({ dy: 2, dz: 23, n: 16, r: Object.freeze([13, 20]), sq: 0.9, salt: 3 }),
  Object.freeze({ dy: 7, dz: 14, n: 15, r: Object.freeze([11, 17]), sq: 0.95, salt: 4 }),
  Object.freeze({ dy: 9, dz: 6, n: 13, r: Object.freeze([8, 13]), sq: 1, salt: 5 }),
]);


/** Every billow of the deck at one phase: fixed world anchor, breathing / drifting on its own clock. */
function cloudBillows(seed, phase) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (const row of CLOUD_ROWS) {
    for (let i = 0; i < row.n; i += 1) {
      const salt = row.salt * 401 + i * 13;
      const n1 = rand(S, salt, 1);
      const n2 = rand(S, salt, 2);
      const n3 = rand(S, salt, 3);
      const n4 = rand(S, salt, 4);
      const n5 = rand(S, salt, 5);
      const n6 = rand(S, salt, 6);
      const n7 = rand(S, salt, 7);
      const dx = -168 + (336 * (i + 0.5 + (n1 - 0.5) * 0.55)) / row.n;
      const sag = 9 * Math.exp(-(((dx - 40) / 95) ** 2)) - 3; // the storm cell hangs lowest over the strike
      out.push({
        transient: false,
        x: CLOUD.x + dx + 2.2 * loopSin(phase, 1, n2),
        y: CLOUD.y + row.dy + (n3 - 0.5) * 5,
        z: CLOUD_BASE_Z + row.dz - sag * 0.35 + 1.8 * loopSin(phase, 2, n4),
        r: (row.r[0] + (row.r[1] - row.r[0]) * n5) * (0.9 + 0.11 * loopSin(phase, 1, n6)),
        sq: row.sq,
      });
    }
  }
  // transient rolls: a few rolls born once a loop, swinging out of the deck and dissolving on their own clock
  for (let i = 0; i < 12; i += 1) {
    const salt = 9000 + i * 17;
    const off = rand(S, salt, 1);
    const life = 3.2 + rand(S, salt, 2) * 3.4;
    const age = mod(phase + off, 1) * duration;
    if (age >= life) continue;
    const u = age / life;
    const g = Math.pow(Math.sin(Math.PI * u), 0.6);
    const drift = 5 + rand(S, salt, 3) * 6;
    out.push({
      transient: true,
      x: -180 + rand(S, salt, 4) * 360 + drift * (age - life / 2),
      y: CLOUD.y + (rand(S, salt, 5) - 0.5) * 10,
      z: CLOUD_BASE_Z + 8 + rand(S, salt, 6) * 28,
      r: (7 + rand(S, salt, 7) * 9) * g,
      sq: 0.85,
    });
  }
  return out;
}

/** Where the cloud is lit from: the bolt root, the sheet lightning, the two far flickers. */
function lightSourcesAt(seed, time) {
  const f = flashAt(time);
  const lead = leaderAt(time);
  const pre = preAt(time);
  const sheet = sheetAt(time);
  const far = farAt(time);
  const far2 = far2At(time);
  const root = boltRootOf(seed);
  const srcs = [];
  if (f + lead * 0.5 + pre > 0.01) srcs.push({ x: root.x, y: root.y, z: root.z, r: 150, k: Math.min(1, f + lead * 0.5 + pre) });
  if (sheet > 0.01) srcs.push({ x: -96, y: -30, z: 96, r: 120, k: sheet });
  if (far > 0.01) srcs.push({ x: 128, y: -34, z: 100, r: 90, k: far });
  if (far2 > 0.01) srcs.push({ x: -40, y: -32, z: 104, r: 80, k: far2 });
  return srcs;
}
function billowLit(billows, sources) {
  return billows.map((b) => {
    let L = 0;
    for (const s of sources) {
      const d = Math.hypot(b.x - s.x, b.y - s.y, (b.z - s.z) * 0.9) / s.r;
      if (d < 1) L += s.k * (1 - d) * (1 - d);
    }
    return Math.min(1, L);
  });
}

/** The cloud item: world billows -> fused field -> flat ragged base -> shaded mass + internal light. */
function drawCloudDeck(ctx, project, state) {
  const { billows, lit, seed, phase, drift } = state;
  const basis = projectionBasis(project);
  const baseY = project({ x: CLOUD.x, y: CLOUD.y, z: CLOUD_BASE_Z }).y;
  const topY = project({ x: CLOUD.x, y: CLOUD.y, z: CLOUD_BASE_Z + 44 }).y;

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
    boxes.push({ c, rx, ry, light: lit[i] ?? 0 });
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
  const nRamp = ramp.length;
  const cut = new Float32Array(GW);
  for (let sx = 0; sx < GW; sx += 1) {
    const wx = (sx + x0 + 0.5 - basis.originX) / basis.x;
    cut[sx] = baseY + (noiseAt(seed + 5, wx * 0.1 + drift * 0.7, 3.7, 7) - 0.5) * 5;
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
      const n1 = noiseAt(seed + 9, wx * 0.24 + drift, (cutY - Y) * 0.2, 3);
      const n2 = noiseAt(seed + 13, wx * 0.09 + drift * 0.5, (cutY - Y) * 0.08 + 11, 5);
      const gl = Math.hypot(GX[j], GY[j]) || 1;
      const lam = (GX[j] * 0.55 + GY[j] * 0.8) / gl;
      const edge = Math.min(1, gl * 4) * (f < TH + 0.08 ? 1 : 0.5);
      let baseShade = 2.4 + 2.1 * h + 1.15 * lam * edge + (n1 - 0.5) * 1.1;
      if (f < TH + 0.05 && lam > 0.3 && h > -0.4) baseShade += 1;
      if (Y > cutY - 2.5) baseShade -= 1.2;
      baseShade = clamp(baseShade, 0, 6.2);
      const L = LIT[j] * (0.7 + 0.6 * n2);
      let index = baseShade;
      if (L > 0.1) index += Math.min(4.5, L * 4.8);
      // ragged edge: the dither is decided on the world column / height above the base, never on the screen
      if (f < TH + 0.055 && bayer(Math.round(wx * 4), Math.round((cutY - Y) * 4)) > 0.62) continue;
      px(ctx, X, Y, ramp[Math.max(0, Math.min(nRamp - 1, Math.round(index)))]);
    }
  }

  // internal flares on billows that are burning this frame
  for (const box of boxes) {
    if (box.light <= 0.18) continue;
    disc(ctx, box.c.x, box.c.y, Math.max(1.5, box.ry * 0.55), BOLT[4], 0.1 * box.light);
    disc(ctx, box.c.x, box.c.y, Math.max(1, box.ry * 0.24), BOLT[5], 0.18 * box.light);
  }
  // a lit rim along the flat base line
  const rimK = Math.max(0, ...lit);
  if (rimK > 0.05) {
    for (let sx = 0; sx < GW; sx += 1) {
      const X = sx + x0;
      const wx = (X + 0.5 - basis.originX) / basis.x;
      if (noiseAt(seed + 17, wx * 0.5, 1.3, 7) < 0.5) continue;
      px(ctx, X, Math.round(cut[sx]) - 1, ramp[Math.min(nRamp - 1, 7 + Math.round(rimK * 2))], 0.55 + 0.35 * rimK);
    }
  }
  // ragged scud under the base
  for (let w = 0; w < 7; w += 1) {
    const r1 = rand(seed, 600 + w * 19, 1);
    const r2 = rand(seed, 600 + w * 19, 2);
    const r3 = rand(seed, 600 + w * 19, 3);
    const r4 = rand(seed, 600 + w * 19, 4);
    const r5 = rand(seed, 600 + w * 19, 5);
    const off = rand(seed, 600 + w * 19, 6);
    const u = mod(phase + off, 1);
    const a = Math.pow(Math.sin(Math.PI * u), 0.8);
    const xc = -70 + r1 * 140 + 16 * (u - 0.5);
    const zc = CLOUD_BASE_Z - 1.5 - r2 * 2.4;
    const rx = (11 + r3 * 10) * (0.6 + 0.4 * a);
    const rz = 1.3 + r4 * 1.2;
    for (let sz = -2; sz <= 2; sz += 1) {
      for (let sx = -Math.ceil(rx); sx <= Math.ceil(rx); sx += 1) {
        const dx = (sx + 0.5) / rx;
        const dz = (sz + 0.5) / rz;
        const v = (1 - dx * dx - dz * dz) * a + 0.6 * rand(seed + 40 + w, (sx + 96) * 7 + sz, 3) - 0.25;
        if (v <= 0) continue;
        const q = project({ x: xc + sx, y: CLOUD.y + r5 * 5 - 2.5, z: zc + sz * rz });
        px(ctx, q.x, q.y, v > 0.4 ? SKY[2] : SKY[3], Math.min(0.6, 0.2 + v * 0.7));
      }
    }
  }
  // spider lightning crawling along the cloud base during the sheet lightning (upstream `crawler`)
  drawCrawler(ctx, project, state.time, seed);
}

function drawCrawler(ctx, project, time, seed) {
  const a = time - T_SHEET - 0.22;
  if (a < 0 || a > 0.17) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const reach = -150 + 130 * Math.min(1, (Math.floor(a * 30) + 1) / 3);
  const strength = a < 0.1 ? 1 : 0.5;
  const paths = worldPaths(S + 7, 3, { x: -150, y: CLOUD.y, z: CLOUD_BASE_Z + 3 }, { x: -26, y: CLOUD.y, z: CLOUD_BASE_Z + 6 }, 0.14, 0.35, 1, 0);
  for (const path of paths) {
    for (let i = 0; i < path.pts.length - 1; i += 1) {
      const pa = path.pts[i];
      const pb = path.pts[i + 1];
      if (pa.x > reach) break;
      const qa = project(pa);
      const qb = project(pb);
      linePx(ctx, qa.x, qa.y, qb.x, qb.y, path.w >= 1 && strength > 0.6 ? BOLT[4] : BOLT[3], strength);
      if (i % 3 === 0) glowPx(ctx, qa.x, qa.y, path.w >= 1 ? 7 : 4, BOLT[3], 0.16 * strength);
    }
  }
}

// ---- rain: far world sheets + near screen sheet, all landing on real world points ------------------
const FAR_SHEETS = Object.freeze([
  Object.freeze({
    id: "storm-far-rain-0",
    salt: 11,
    n: 64,
    x: Object.freeze([-152, 152]),
    y: Object.freeze([-118, -80]),
    m: Object.freeze([10, 13]),
    len: Object.freeze([2.6, 4.0]),
    alpha: Object.freeze([0.24, 0.4]),
    fade: true, // upstream's far drops thin out into the dark before they reach the floor
    splash: false,
  }),
  Object.freeze({
    id: "storm-far-rain-1",
    salt: 13,
    n: 56,
    x: Object.freeze([-152, 152]),
    y: Object.freeze([-80, -46]),
    m: Object.freeze([11, 14]),
    len: Object.freeze([3.4, 5.0]),
    alpha: Object.freeze([0.34, 0.52]),
    fade: false,
    splash: true,
  }),
]);
const NEAR = Object.freeze({
  id: "storm-near-rain",
  salt: 29,
  n: 46,
  x: Object.freeze([-152, 152]),
  y: Object.freeze([24, 108]),
  m: Object.freeze([26, 30]),
  len: Object.freeze([16, 28]),
  alpha: Object.freeze([0.72, 1]),
});
const SPLASH_AGE = 0.6;
const SLANT = 0.42; // upstream SLANT: screen dx per screen dy
const SLANT_WORLD = 0.36; // world x drift per world z (0.36 / 0.85 = 0.42 on the screen)

function landingOf(base, slot, fall, xr, yr) {
  return {
    x: lerp(xr[0], xr[1], rand(base, slot, fall * 8 + 1)),
    y: lerp(yr[0], yr[1], rand(base, slot, fall * 8 + 2)),
  };
}
function fallCountOf(base, slot, range) {
  return range[0] + Math.floor(rand(base, slot, 72) * (range[1] - range[0] + 1));
}
/** Upstream rain `litAt`: the flash lights rain with x-distance falloff from the strike. */
function rainLightIndex(flash, landingX, strikeX) {
  const L = flash * (0.3 + 0.7 * Math.max(0, 1 - Math.abs(landingX - strikeX) / 170));
  return L > 0.45 ? 2 : L > 0.15 ? 1 : 0;
}

function farDropsOf(phase, seed, flash, strike) {
  const S = sanitizeSeed(seed, defaultSeed);
  return FAR_SHEETS.map((sheet) => {
    const base = S + sheet.salt;
    const drops = [];
    for (let i = 0; i < sheet.n; i += 1) {
      const m = fallCountOf(base, i, sheet.m);
      const s = phase * m + rand(base, i, 71);
      const k = Math.floor(s);
      const u = s - k;
      const j = mod(k, m);
      const landing = landingOf(base, i, j, sheet.x, sheet.y);
      const depth = (landing.y - sheet.y[0]) / (sheet.y[1] - sheet.y[0]);
      const zHead = CLOUD_BASE_Z * (1 - u);
      const len = lerp(sheet.len[0], sheet.len[1], depth);
      const zTail = Math.min(CLOUD_BASE_Z, zHead + len);
      drops.push({
        sheet,
        slot: i,
        fallIndex: j,
        fallsPerLoop: m,
        u,
        depth,
        lit: rainLightIndex(flash, landing.x, strike.x),
        landing,
        zHead,
        zTail,
        head: { x: landing.x + SLANT_WORLD * zHead, y: landing.y, z: zHead },
        tail: { x: landing.x + SLANT_WORLD * zTail, y: landing.y, z: zTail },
        mid: { x: landing.x + SLANT_WORLD * lerp(zHead, zTail, 0.5), y: landing.y, z: lerp(zHead, zTail, 0.5) },
        alpha: lerp(sheet.alpha[0], sheet.alpha[1], depth),
        sizePx: Math.min(5.2, Math.hypot(SLANT_WORLD, 1) * Math.abs(zTail - zHead) * 0.85),
        brightness: 2 + depth,
      });
    }
    return drops;
  });
}

function nearDropsOf(phase, seed, flash, strike) {
  const S = sanitizeSeed(seed, defaultSeed) + NEAR.salt;
  const out = [];
  for (let i = 0; i < NEAR.n; i += 1) {
    const m = fallCountOf(S, i, NEAR.m);
    const s = phase * m + rand(S, i, 71);
    const k = Math.floor(s);
    const u = s - k;
    const j = mod(k, m);
    const landing = landingOf(S, i, j, NEAR.x, NEAR.y);
    const depth = (landing.y - NEAR.y[0]) / (NEAR.y[1] - NEAR.y[0]);
    const lenPx = lerp(NEAR.len[0], NEAR.len[1], depth) + rand(S, i, j * 8 + 3) * 3;
    out.push({
      slot: i,
      fallIndex: j,
      fallsPerLoop: m,
      u,
      depth,
      lit: rainLightIndex(flash, landing.x, strike.x),
      landing,
      lenPx,
      sizePx: lenPx,
      alpha: lerp(NEAR.alpha[0], NEAR.alpha[1], depth),
      brightness: 5.6 + depth * 1.4,
    });
  }
  return out;
}

function farSplashesOf(phase, seed) {
  const sheet = FAR_SHEETS[1];
  const base = sanitizeSeed(seed, defaultSeed) + sheet.salt;
  const out = [];
  for (let i = 0; i < sheet.n; i += 1) {
    const m = fallCountOf(base, i, sheet.m);
    const s = phase * m + rand(base, i, 71);
    const k = Math.floor(s);
    const u = s - k;
    const fall = duration / m;
    for (let back = 1; back < 3; back += 1) {
      const age = u * fall + (back - 1) * fall;
      if (age >= SPLASH_AGE) break;
      const jp = mod(k - back, m);
      if (rand(base, i, jp * 8 + 5) > 0.7) continue;
      const landing = landingOf(base, i, jp, sheet.x, sheet.y);
      const depth = (landing.y - sheet.y[0]) / (sheet.y[1] - sheet.y[0]);
      const size = lerp(0.08, 0.3, depth);
      const life = 0.22 + 0.14 * size;
      if (age >= life) continue;
      out.push({
        layer: "far",
        sheetIndex: 1, // only the second far sheet reaches the floor and splashes
        slot: i,
        fallIndex: jp,
        world: landing,
        age,
        size,
        life,
        colors: { hot: SKY[7], cool: SKY[5], white: WHITE, seed: rand(base, i, jp * 8 + 4) },
      });
    }
  }
  return out;
}

function nearSplashesOf(phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed) + NEAR.salt;
  const out = [];
  for (let i = 0; i < NEAR.n; i += 1) {
    const m = fallCountOf(S, i, NEAR.m);
    const s = phase * m + rand(S, i, 71);
    const k = Math.floor(s);
    const u = s - k;
    const fall = duration / m;
    for (let back = 1; back < 4; back += 1) {
      const age = u * fall + (back - 1) * fall;
      if (age >= SPLASH_AGE) break;
      const jp = mod(k - back, m);
      const landing = landingOf(S, i, jp, NEAR.x, NEAR.y);
      const depth = (landing.y - NEAR.y[0]) / (NEAR.y[1] - NEAR.y[0]);
      const size = lerp(0.32, 1, depth);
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
        colors: { hot: SKY[7], cool: BOLT[4], white: WHITE, seed: rand(S, i, jp * 8 + 4) },
      });
    }
  }
  return out;
}

/** A crisp splash crown at the projected landing point (upstream `crown` shape family). */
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

function drawFarSheet(ctx, project, drops) {
  const body = [
    [SKY[2], SKY[3], SKY[4]],
    [BOLT[3], BOLT[4], BOLT[4]],
    [BOLT[5], BOLT[5], WHITE],
  ];
  const head = [
    [SKY[3], SKY[4], SKY[5]],
    [BOLT[4], BOLT[5], BOLT[5]],
    [BOLT[5], WHITE, WHITE],
  ];
  for (const st of drops) {
    let alpha = st.alpha;
    if (st.sheet.fade) {
      // thin out into the dark before reaching the floor (upstream's far drops end in the air)
      alpha *= smooth(1.5, 18, st.zHead);
      if (alpha <= 0.03) continue;
    }
    const h = project(st.head);
    const t = project(st.tail);
    const m = project(st.mid);
    linePx(ctx, t.x, t.y, m.x, m.y, body[st.lit][0], alpha * 0.72);
    linePx(ctx, m.x, m.y, h.x, h.y, body[st.lit][1], alpha);
    px(ctx, h.x, h.y, head[st.lit][2], Math.min(1, alpha + 0.18));
  }
}

function drawNearRain(ctx, project, drops, flash) {
  const body = [
    [SKY[6], SKY[6], BOLT[4]],
    [BOLT[4], BOLT[4], BOLT[5]],
    [BOLT[5], WHITE, WHITE],
  ];
  for (const st of drops) {
    const G = project({ x: st.landing.x, y: st.landing.y, z: 0 });
    const tailY = G.y - st.lenPx;
    if (tailY > 186) continue;
    const tail = { x: G.x - SLANT * st.lenPx, y: tailY };
    const mid = { x: G.x - SLANT * st.lenPx * 0.45, y: G.y - st.lenPx * 0.45 };
    linePx(ctx, tail.x, tail.y, mid.x, mid.y, body[st.lit][0], st.alpha * 0.85);
    linePx(ctx, mid.x, mid.y, G.x, G.y, body[st.lit][1], st.alpha);
    px(ctx, G.x, G.y, body[st.lit][2], 1);
    if (flash > 0.3) glowPx(ctx, G.x, G.y, 4, BOLT[4], 0.14 * Math.min(1, flash));
  }
}

// ---- the bolt: 3D world channel, leader -> first stroke -> restrike -> cooling trace ----------------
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

/** The fixed world landing point of this seed's strike (never time dependent). */
function strikeLandingOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return { x: 44 + (rand(S, 41, 1) - 0.5) * 56, y: 20 + (rand(S, 42, 1) - 0.5) * 18, z: 0 };
}
function boltRootOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const landing = strikeLandingOf(S);
  return {
    x: landing.x + (rand(S, 43, 1) - 0.5) * 56,
    y: CLOUD.y + (rand(S, 44, 1) - 0.5) * 12,
    z: CLOUD_BASE_Z - 2,
  };
}
/** The strike channel: a trunk with three long forks peeling off (restrike: fewer, shorter forks). */
function boltChannelOf(seed, variant) {
  const S = sanitizeSeed(seed, defaultSeed);
  const root = boltRootOf(S);
  const landing = strikeLandingOf(S);
  const trunk = worldPaths(S + 300 + variant * 31, 17, root, landing, variant === 1 ? 0.2 : 0.26, 0.0, 1, 0)[0];
  const paths = [trunk];
  const L = Math.hypot(landing.x - root.x, landing.y - root.y, landing.z - root.z) || 1;
  const forkUs = variant === 1 ? [0.2, 0.38, 0.55] : [0.3, 0.52];
  const n = trunk.pts.length;
  for (let i = 0; i < forkUs.length; i += 1) {
    const u = forkUs[i];
    const k = Math.max(1, Math.min(n - 2, Math.floor(u * (n - 1))));
    const a = trunk.pts[k];
    const b = trunk.pts[Math.min(n - 1, k + 3)];
    const d = unit3(sub3(b, a));
    const frame = perpendicularFrame(a, b);
    const side = i % 2 ? -1 : 1;
    const ang = side * (0.65 + rand(S, 260 + i + variant * 10, 1) * 0.35);
    const dir = unit3({
      x: d.x * Math.cos(ang) + frame.u.x * Math.sin(ang),
      y: d.y * Math.cos(ang) + frame.u.y * Math.sin(ang),
      z: d.z * Math.cos(ang) + frame.u.z * Math.sin(ang),
    });
    const len = L * (1 - u * 0.45) * (0.26 + rand(S, 270 + i + variant * 10, 1) * 0.14) * (variant === 1 ? 1 : 0.6);
    paths.push(
      ...worldPaths(S + 500 + i * 37 + variant * 7, 29, a, { x: a.x + dir.x * len, y: a.y + dir.y * len, z: Math.max(0.6, a.z + dir.z * len) }, 0.3, 0.55, 0.6, 1),
    );
  }
  return paths;
}
/** Project a polyline, optionally cut at a world z limit (the stepped leader's growing tip). */
function projectPath(project, pts, zLimit) {
  const out = [];
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i];
    if (zLimit !== null && p.z < zLimit) {
      if (out.length && i > 0) {
        const prev = pts[i - 1];
        const t = (prev.z - zLimit) / (prev.z - p.z || 1);
        out.push(project({ x: prev.x + (p.x - prev.x) * t, y: prev.y + (p.y - prev.y) * t, z: zLimit }));
      }
      break;
    }
    out.push(project(p));
  }
  return out;
}
/** Ink projected bolt paths: deep halo, pale body, white-hot core, light along the channel. */
function drawBoltPaths(ctx, project, paths, k, opts = {}) {
  if (k <= 0.04) return;
  const { hero = false, zLimit = null, width = 1 } = opts;
  const projected = paths.map((path) => ({ pts: projectPath(project, path.pts, zLimit), w: path.w }));
  for (const path of projected) {
    if (path.pts.length < 2) continue;
    if (path.w < 1 && k < 0.45) continue;
    const spread = path.w >= 1 ? (k > 0.6 ? 2 : 1.5) * width : 1;
    for (let i = 0; i < path.pts.length - 1; i += 1) {
      const a = path.pts[i];
      const b = path.pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      for (let step = 1; step <= Math.round(spread); step += 1) {
        linePx(ctx, a.x + nx * step, a.y + ny * step, b.x + nx * step, b.y + ny * step, BOLT[2], 0.32 * k * (1 - (step - 1) / (spread + 1)));
        linePx(ctx, a.x - nx * step, a.y - ny * step, b.x - nx * step, b.y - ny * step, BOLT[2], 0.32 * k * (1 - (step - 1) / (spread + 1)));
      }
    }
  }
  for (const path of projected) {
    if (path.pts.length < 2) continue;
    if (path.w < 1 && k < 0.4) continue;
    for (let i = 0; i < path.pts.length - 1; i += 1) {
      linePx(ctx, path.pts[i].x, path.pts[i].y, path.pts[i + 1].x, path.pts[i + 1].y, hero ? BOLT[5] : BOLT[4], 0.92 * k);
    }
  }
  for (const path of projected) {
    if (path.w < 1 || path.pts.length < 2) continue;
    for (let i = 0; i < path.pts.length - 1; i += 1) {
      linePx(ctx, path.pts[i].x, path.pts[i].y, path.pts[i + 1].x, path.pts[i + 1].y, hero || k > 0.85 ? WHITE : BOLT[5], k);
    }
  }
  for (const path of projected) {
    const stride = Math.max(2, Math.floor(path.pts.length / 4));
    for (let i = 1; i < path.pts.length - 1; i += stride) {
      glowPx(ctx, path.pts[i].x, path.pts[i].y, path.w >= 1 ? 9 : 5, BOLT[4], 0.13 * k * Math.max(0.5, path.w));
    }
  }
}

/** What the bolt item paints at this time (leader / first stroke / restrike / cooling trace), or null. */
function boltStateAt(time, seed) {
  if (time > T_LEAD - 0.5 && time < T1) {
    // the stepped leader feels its way down out of the cloud, a little further each frame
    const progress = clamp((time - T_LEAD) / (T1 - T_LEAD));
    const reach = Math.pow(Math.floor(progress * 9) / 9, 1.25);
    const zLimit = CLOUD_BASE_Z - 2 - (CLOUD_BASE_Z - 2) * reach;
    const k1 = env(time, T1, FLASH1);
    return { kind: "leader", variant: 1, k: Math.max(0.36, k1), hero: false, zLimit };
  }
  const k1 = env(time, T1, FLASH1);
  if (k1 > 0.04) return { kind: "stroke", variant: 1, k: k1, hero: k1 > 0.85, zLimit: null };
  const k2 = env(time, T2, FLASH2);
  if (k2 > 0.04) return { kind: "stroke", variant: 2, k: k2, hero: k2 > 0.85, zLimit: null };
  const spent = time - T1;
  if (spent >= 0 && spent < 0.5) return { kind: "spent", variant: 1, k: (1 - spent / 0.5) * 0.7, hero: false, zLimit: null };
  return null;
}

// ---- impact: scorch, floor glow, skittering arcs, ballistic sparks ---------------------------------
function drawStrikeGround(ctx, project, landing, time, seed, flash) {
  const heat = heatAt(time);
  // a permanent charred patch (identical at both loop ends -> the seam stays continuous)
  groundDisc(ctx, project, landing, 13, {
    step: 1,
    alphaAt(u, wx, wy) {
      const n = rand(seed, Math.round(wx * 11) + 977, Math.round(wy * 11) + 41);
      return (0.55 + 0.35 * heat) * (1 - u) * (0.5 + 0.5 * n);
    },
    colorAt(u, wx, wy) {
      const n = rand(seed, Math.round(wx * 11) + 977, Math.round(wy * 11) + 41);
      return n > 0.5 ? "#120d16" : "#221b29";
    },
  });
  if (heat <= 0.02 && flash <= 0.02) return;
  if (heat > 0.02) {
    groundDisc(ctx, project, landing, 10, {
      step: 1,
      alphaAt(u) {
        return heat * (1.15 - u) * 0.9;
      },
      colorAt(u) {
        const T = heat * (1.25 - u);
        if (T > 0.75) return WHITE;
        if (T > 0.5) return "#ffe9a8";
        if (T > 0.3) return "#ffb648";
        if (T > 0.15) return BOLT[3];
        return BOLT[2];
      },
    });
    groundRing(ctx, project, landing, { radius: 3 + 10 * (1 - heat), color: BOLT[4], alpha: 0.38 * heat, segments: 30 });
    const ember = Math.max(0, heat - 0.1);
    if (ember > 0.02) {
      for (let i = 0; i < 11; i += 1) {
        const a = rand(seed, 300 + i, 9) * TAU;
        const d = 12 * Math.sqrt(rand(seed, 310 + i, 9));
        const q = project({ x: landing.x + Math.cos(a) * d, y: landing.y + Math.sin(a) * d * 0.6, z: 0 });
        px(ctx, q.x, q.y, ember > 0.5 ? "#ffd27a" : BOLT[3], ember * (0.4 + 0.6 * rand(seed, 320 + i, 9)));
      }
    }
  }
  if (flash > 0.05) {
    const G = project(landing);
    disc(ctx, G.x, G.y - 1, 2 + 3 * flash, BOLT[5], 0.9 * flash);
    disc(ctx, G.x, G.y - 1, 1 + 2 * flash, WHITE, flash);
    glowPx(ctx, G.x, G.y - 8, 22, BOLT[4], 0.32 * flash);
  }
}

/** Ballistic sparks (upstream's `flight` physics: gravity + floor bounce) + floor arcs at the landing. */
function drawStrikeSparks(ctx, project, landing, time, seed, flash) {
  const S = sanitizeSeed(seed, defaultSeed);
  // arcs skittering out over the wet floor on every flash frame
  if (flash > 0.05) {
    const frame = Math.floor(time * 30);
    for (let i = 0; i < 4; i += 1) {
      const side = i % 2 ? 1 : -1;
      const len = (10 + rand(S + 977, i, frame) * 20) * (0.6 + 0.4 * flash);
      const paths = worldPaths(S + 40 + i, frame + i * 17, { x: landing.x + side, y: landing.y, z: 0.8 }, {
        x: landing.x + side * len,
        y: landing.y + (rand(S + 13, i, frame) - 0.5) * 6,
        z: 0.2,
      }, 0.35, 0, 1, 0);
      for (const path of paths) {
        for (let n = 0; n < path.pts.length - 1; n += 1) {
          const a = project(path.pts[n]);
          const b = project(path.pts[n + 1]);
          linePx(ctx, a.x, a.y, b.x, b.y, i % 2 ? BOLT[4] : BOLT[3], 0.75 * flash);
        }
        const mid = project(path.pts[path.pts.length >> 1]);
        glowPx(ctx, mid.x, mid.y, 6, BOLT[3], 0.16 * flash);
      }
    }
  }
  // two bursts of 16 sparks each (first stroke + restrike), each spark a closed-form ballistic arc
  for (let burst = 0; burst < 2; burst += 1) {
    const born = burst === 0 ? T1 : T2;
    const age = time - born;
    if (age < 0 || age > 0.75) continue;
    for (let j = 0; j < 16; j += 1) {
      const salt = burst * 100 + j;
      const life = 0.2 + rand(S, 31 + salt, 1) * 0.4;
      if (age >= life) continue;
      const ang = -Math.PI / 2 + (rand(S, 31 + salt, 2) - 0.5) * 2.6;
      const sp = 50 + rand(S, 31 + salt, 3) * 130;
      const vx = Math.cos(ang) * sp * 0.6;
      const vz = Math.sin(ang) * sp;
      const vy = (rand(S, 31 + salt, 4) - 0.5) * 34;
      const t = age;
      const z = Math.max(0, 0.5 + vz * t - 0.5 * 520 * t * t);
      const prevZ = Math.max(0, 0.5 + vz * Math.max(0, t - 0.03) - 0.5 * 520 * Math.max(0, t - 0.03) ** 2);
      const a = project({ x: landing.x + vx * t, y: landing.y + vy * t, z });
      const b = project({ x: landing.x + vx * Math.max(0, t - 0.03), y: landing.y + vy * Math.max(0, t - 0.03), z: prevZ });
      const fade = 1 - t / life;
      const head = fade > 0.6 ? WHITE : fade > 0.3 ? BOLT[4] : BOLT[3];
      linePx(ctx, b.x, b.y, a.x, a.y, BOLT[2], 0.65 * fade);
      px(ctx, a.x, a.y, head, fade);
    }
  }
}

// ---- wet floor + ground mist ----------------------------------------------------------------------
function poolsOf(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 5 }, (_, i) => ({
    i,
    y: -102 + i * 46 + (rand(S, i, 61) - 0.5) * 12,
    x0: -142 + rand(S, i, 60) * 88,
    w: 30 + rand(S, i, 63) * 48,
  }));
}

function drawWetFloor(ctx, project, phase, seed, flash, landing) {
  const S = sanitizeSeed(seed, defaultSeed);
  const pools = poolsOf(S);
  for (const pool of pools) {
    const right = pool.x0 + pool.w;
    for (let wx = Math.ceil(pool.x0); wx <= Math.floor(right); wx += 1) {
      const q = project({ x: wx, y: pool.y, z: 0 });
      const edge = wx < pool.x0 + 2 || wx > right - 2;
      const n = rand(S, wx, pool.i * 8 + 3);
      const d = Math.abs(wx - landing.x) / 150;
      const litAlpha = clamp(flash * (1.35 - d));
      if (litAlpha > 0.03) px(ctx, q.x, q.y, d < 0.25 && flash > 0.5 ? BOLT[4] : BOLT[3], litAlpha);
      else if (edge) px(ctx, q.x, q.y, SKY[3], 0.9);
      else {
        px(ctx, q.x, q.y, n > 0.62 ? SKY[2] : SKY[1], 0.72);
        if (n > 0.9) px(ctx, q.x, q.y - 1, SKY[4], 0.46);
      }
    }
    const gx = pool.x0 + 3 + (pool.w - 6) * (0.5 + 0.5 * Math.sin(TAU * (2 * phase + pool.i * 0.37)));
    const gq = project({ x: gx, y: pool.y, z: 0 });
    px(ctx, gq.x, gq.y, SKY[6], 0.9);
    glowPx(ctx, gq.x, gq.y, 4, SKY[5], 0.16);
  }
  // sparse wet sheen over the rest of the floor (world samples, no screen-locked pattern)
  for (let i = 0; i < 80; i += 1) {
    if (rand(S, i, 33) > 0.55) continue;
    const wx = lerp(-150, 150, rand(S, i, 31));
    const wy = lerp(-112, 112, rand(S, i, 32));
    const q = project({ x: wx, y: wy, z: 0 });
    const a = 0.16 + rand(S, i, 34) * 0.22;
    px(ctx, q.x, q.y, flash > 0.4 ? BOLT[3] : SKY[2], a + flash * 0.2);
  }
  // the bolt's reflection in the pools, broken by ripples
  if (flash > 0.2) {
    for (let j = 0; j < 10; j += 1) {
      if (rand(S, j, Math.floor(phase * 300)) > 0.82) continue;
      const wob = Math.sin(j * 1.7 + TAU * 17 * phase) * 1.5;
      const q = project({ x: landing.x + wob, y: landing.y + 5 + j * 3.4, z: 1 });
      px(ctx, q.x, q.y, j < 4 ? WHITE : BOLT[4], flash * (1.05 - j / 13));
    }
  }
}

/** Ground mist kicked up by the rain: three depth bands drifting whole wrap windows per loop. */
function drawMist(ctx, project, phase, seed, flash) {
  const S = sanitizeSeed(seed, defaultSeed) + 57;
  const WRAP = 300; // world width of the wrap window (x projects 1:1, so 300 design px)
  const bands = [
    { y: -64, cycles: 1, n: 28, dense: 0.85 },
    { y: -4, cycles: 2, n: 32, dense: 1 },
    { y: 56, cycles: 1, n: 24, dense: 0.8 },
  ];
  bands.forEach((band, bi) => {
    const drift = WRAP * phase * band.cycles; // whole wraps per loop -> seamless
    for (let k = 0; k < band.n; k += 1) {
      const n1 = rand(S, bi * 97 + k, 1);
      const n2 = rand(S, bi * 97 + k, 2);
      const n3 = rand(S, bi * 97 + k, 3);
      const n4 = rand(S, bi * 97 + k, 4);
      const wx = wrapSpan(-150 + n1 * 300 + drift, -150, 150);
      const wy = band.y + (n2 - 0.5) * 26 + Math.sin(TAU * (band.cycles * phase + n3)) * 3;
      const q = project({ x: wx, y: wy, z: 1 + n4 * 2 });
      const a = band.dense * (0.18 + 0.3 * rand(S, bi * 97 + k, 5)) * (1 + flash * 0.5);
      if (bayer(Math.round(wx * 4), Math.round(wy * 4)) >= a) continue;
      px(ctx, q.x, q.y, flash > 0.2 ? BOLT[3] : SKY[3], a * 0.75 + flash * 0.1);
      if (rand(S, bi * 97 + k, 6) > 0.72) px(ctx, q.x + 1, q.y, SKY[2], a * 0.6);
    }
  });
}

// ---- frame assembly -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds (periodic: frameAt(t) === frameAt(t + 10))
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 */
export function frameAt(t, options = {}) {
  const lt = loopTime(t);
  const phase = lt.phase;
  const time = lt.time;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const flash = flashAt(time);
  const landing = strikeLandingOf(seed);
  const billows = cloudBillows(seed, phase);
  const sources = lightSourcesAt(seed, time);
  const lit = billowLit(billows, sources);
  const boltState = boltStateAt(time, seed);
  const boltPaths = boltState ? (boltState.kind === "spent" ? boltChannelOf(seed, 1) : boltChannelOf(seed, boltState.variant)) : null;
  const farStates = farDropsOf(phase, seed, flash, landing);
  const nearStates = nearDropsOf(phase, seed, flash, landing);
  const farSplashes = farSplashesOf(phase, seed);
  const nearSplashes = nearSplashesOf(phase, seed);
  const drift = NOISE_N * phase; // texture scrolls exactly one lattice tile per loop

  const items = [];

  // ---- ground layer: wet floor, mist, splashes, the strike's scorch -------------------------------
  items.push({
    id: "storm-floor",
    layer: "ground",
    groundPoint: { x: 0, y: -120 },
    draw(ctx, project) {
      drawWetFloor(ctx, project, phase, seed, flash, landing);
    },
  });
  items.push({
    id: "storm-far-splash",
    layer: "ground",
    groundPoint: { x: 0, y: FAR_SHEETS[1].y[0] },
    draw(ctx, project) {
      for (const splash of farSplashes) {
        const G = project({ x: splash.world.x, y: splash.world.y, z: 0 });
        drawCrown(ctx, G.x, G.y, splash.age, splash.size, splash.colors);
      }
    },
  });
  items.push({
    id: "storm-strike-ground",
    layer: "ground",
    groundPoint: { x: landing.x, y: landing.y },
    draw(ctx, project) {
      drawStrikeGround(ctx, project, landing, time, seed, flash);
    },
  });
  items.push({
    id: "storm-mist",
    layer: "ground",
    groundPoint: { x: 0, y: 40 },
    draw(ctx, project) {
      drawMist(ctx, project, phase, seed, flash);
    },
  });
  items.push({
    id: "storm-near-splash",
    layer: "ground",
    groundPoint: { x: 0, y: 112 },
    draw(ctx, project) {
      for (const splash of nearSplashes) {
        const G = project({ x: splash.world.x, y: splash.world.y, z: 0 });
        drawCrown(ctx, G.x, G.y, splash.age, splash.size, splash.colors);
      }
    },
  });

  // ---- world layer: far rain sheets (behind every actor/pillar), cloud deck, bolt, sparks --------
  FAR_SHEETS.forEach((sheetDef, index) => {
    items.push({
      id: sheetDef.id,
      layer: "world",
      groundPoint: { x: 0, y: sheetDef.y[0] },
      draw(ctx, project) {
        drawFarSheet(ctx, project, farStates[index]);
      },
    });
  });
  items.push({
    id: "storm-cloud-deck",
    layer: "world",
    groundPoint: { x: CLOUD.x, y: CLOUD.y },
    draw(ctx, project) {
      drawCloudDeck(ctx, project, { billows, lit, seed, phase, frame: Math.floor(time * 30), time, drift });
    },
  });
  items.push({
    id: "storm-bolt",
    layer: "world",
    groundPoint: { x: landing.x, y: landing.y },
    draw(ctx, project) {
      if (!boltState || !boltPaths) return;
      if (boltState.kind === "spent") {
        // the spent channel cools as a dotted trace (upstream `trace`)
        const k = boltState.k;
        const trunk = boltPaths[0];
        for (let i = 0; i < trunk.pts.length; i += 2) {
          const q = project(trunk.pts[i]);
          px(ctx, q.x, q.y, k > 0.35 ? BOLT[4] : BOLT[2], k);
        }
        return;
      }
      drawBoltPaths(ctx, project, boltPaths, boltState.k, {
        hero: boltState.hero,
        zLimit: boltState.kind === "leader" ? boltState.zLimit : null,
        width: boltState.hero ? 1.2 : 1,
      });
      if (boltState.kind === "leader") {
        // a hot tip on the leader
        const tip = project({ x: landing.x, y: landing.y, z: boltState.zLimit });
        disc(ctx, tip.x, tip.y, 2, BOLT[5], 0.9);
        glowPx(ctx, tip.x, tip.y, 8, BOLT[4], 0.4);
      }
    },
  });
  items.push({
    id: "storm-strike-spark",
    layer: "world",
    groundPoint: { x: landing.x, y: landing.y },
    draw(ctx, project) {
      drawStrikeSparks(ctx, project, landing, time, seed, flash);
    },
  });

  // ---- screen layer: near rain in front of the actors, then the controlled full-screen flash -----
  items.push({
    id: "storm-near-rain",
    layer: "screen",
    draw(ctx, project) {
      drawNearRain(ctx, project, nearStates, flash);
    },
  });
  items.push({
    id: "storm-flash",
    layer: "screen",
    draw(ctx) {
      // controlled alpha: sky and rain light up with each stroke, the scene stays readable
      if (flash <= 0.04) return;
      ctx.globalAlpha = 0.12 * flash;
      ctx.fillStyle = BOLT[5];
      ctx.globalCompositeOperation = "source-over";
      ctx.fillRect(0, 0, 320, 180);
      ctx.globalAlpha = 0.08 * flash;
      ctx.fillStyle = WHITE;
      ctx.fillRect(0, 0, 320, 58);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx weather/storm, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({
    duration,
    loop,
    steps: STEPS,
    stepsPerLoop: STEPS_PER_LOOP,
    lead: T_LEAD,
    strike1: T1,
    strike2: T2,
    sheet: T_SHEET,
    far: T_FAR,
    cloudBaseZ: CLOUD_BASE_Z,
  }),
  loopTime,
  cloud: Object.freeze({
    anchor: Object.freeze({ x: CLOUD.x, y: CLOUD.y, baseZ: CLOUD_BASE_Z, topZ: CLOUD_BASE_Z + 44 }),
    ramp: CLOUD_RAMP,
    rows: CLOUD_ROWS,
    billowsAt(t, seed = defaultSeed) {
      return cloudBillows(sanitizeSeed(seed, defaultSeed), loopTime(t).phase);
    },
    litAt(t, seed = defaultSeed) {
      const lt = loopTime(t);
      const billows = cloudBillows(sanitizeSeed(seed, defaultSeed), lt.phase);
      return billowLit(billows, lightSourcesAt(sanitizeSeed(seed, defaultSeed), lt.time));
    },
    /** Strength of each lighting source for one time (bolt root / sheet / far flickers). */
    sourcesAt(t, seed = defaultSeed) {
      return lightSourcesAt(sanitizeSeed(seed, defaultSeed), loopTime(t).time);
    },
  }),
  bolt: Object.freeze({
    flashAt(t) {
      return flashAt(loopTime(t).time);
    },
    leaderAt(t) {
      return leaderAt(loopTime(t).time);
    },
    sheetAt(t) {
      return sheetAt(loopTime(t).time);
    },
    farAt(t) {
      return farAt(loopTime(t).time);
    },
    landingOf(seed = defaultSeed) {
      return strikeLandingOf(sanitizeSeed(seed, defaultSeed));
    },
    rootOf(seed = defaultSeed) {
      return boltRootOf(sanitizeSeed(seed, defaultSeed));
    },
    channelOf(seed = defaultSeed, variant = 1) {
      return boltChannelOf(sanitizeSeed(seed, defaultSeed), variant);
    },
    stateAt(t, seed = defaultSeed) {
      return boltStateAt(loopTime(t).time, sanitizeSeed(seed, defaultSeed));
    },
  }),
  strike: Object.freeze({
    landingOf(seed = defaultSeed) {
      return strikeLandingOf(sanitizeSeed(seed, defaultSeed));
    },
    heatAt(t) {
      return heatAt(loopTime(t).time);
    },
    flashAt(t) {
      return flashAt(loopTime(t).time);
    },
    activityAt(t) {
      return strikeActivityAt(loopTime(t).time);
    },
    /** Colours the fresh impact paints (absent on a quiet frame -> pixel-level strike evidence). */
    hotColors: Object.freeze([WHITE, "#ffe9a8", "#ffb648", "#ffd27a", BOLT[2], BOLT[3], BOLT[4], BOLT[5]]),
    /** Cloud ramp index from which a pixel can only be reached while a discharge burns inside the cloud. */
    cloudBrightFrom: 7,
  }),
  rain: Object.freeze({
    far: FAR_SHEETS,
    near: NEAR,
    splashAge: SPLASH_AGE,
    slant: SLANT,
    landingOf,
    fallCountOf,
    farLandingAt(sheetIndex, slot, fall, seed = defaultSeed) {
      const sheet = FAR_SHEETS[sheetIndex];
      return landingOf(sanitizeSeed(seed, defaultSeed) + sheet.salt, slot, fall, sheet.x, sheet.y);
    },
    nearLandingAt(slot, fall, seed = defaultSeed) {
      return landingOf(sanitizeSeed(seed, defaultSeed) + NEAR.salt, slot, fall, NEAR.x, NEAR.y);
    },
    farFallCountAt(sheetIndex, slot, seed = defaultSeed) {
      return fallCountOf(sanitizeSeed(seed, defaultSeed) + FAR_SHEETS[sheetIndex].salt, slot, FAR_SHEETS[sheetIndex].m);
    },
    nearFallCountAt(slot, seed = defaultSeed) {
      return fallCountOf(sanitizeSeed(seed, defaultSeed) + NEAR.salt, slot, NEAR.m);
    },
    farDropsAt(t, options = {}) {
      const lt = loopTime(t);
      const seed = sanitizeSeed(options.seed, defaultSeed);
      return farDropsOf(lt.phase, seed, flashAt(lt.time), strikeLandingOf(seed));
    },
    nearDropsAt(t, options = {}) {
      const lt = loopTime(t);
      const seed = sanitizeSeed(options.seed, defaultSeed);
      return nearDropsOf(lt.phase, seed, flashAt(lt.time), strikeLandingOf(seed));
    },
    farSplashesAt(t, options = {}) {
      return farSplashesOf(loopTime(t).phase, sanitizeSeed(options.seed, defaultSeed));
    },
    nearSplashesAt(t, options = {}) {
      return nearSplashesOf(loopTime(t).phase, sanitizeSeed(options.seed, defaultSeed));
    },
  }),
  floor: Object.freeze({
    poolsOf(seed = defaultSeed) {
      return poolsOf(sanitizeSeed(seed, defaultSeed));
    },
  }),
  projectionBasis,
});