// Sample — Pixelfx fire/spirit-flame, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/fire/spirit-flame.js` at 5294518c (vendored + PROVENANCE.md). Beats kept:
// a cold blue-teal ghost fire floating in the air, a bright rim around a hollow dark heart, a wave climbing its
// wispy body, curls breaking off the tips, thin side wisps, bright strands through the hollow centre and cold
// sparks rising — a seamless 3 s loop.
//
// Oblique rebuild: the wisp is a floating world prop (a fixed world site, no ground contact beyond a faint light
// pool), its body is rows stacked up world z around a bobbing centre, so the hollow heart reads from the fixed
// 45-degree camera; the wave that climbs the body is an integer-frequency function of the loop phase (seamless),
// curls and cold sparks are closed-form looped particles, and the cold light is a world halo plus a faint ground
// pool.

import {
  clamp,
  disc,
  fitPalette,
  glowPx,
  groundItem,
  groundLightPool,
  hotFirst,
  lightHalo,
  loopClock,
  makeR,
  mixHex,
  noiseFor,
  propSite,
  px,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/fire/spirit-flame.js";

export const id = "spirit-flame";
export const name = "幽魂火";
export const referenceEffectId = "pixelfx:fire/spirit-flame";
export const duration = 3.0;
export const loop = true;
export const defaultSeed = 7;
export const description = "悬浮的冷色鬼火：亮边包着空心的暗核，一道波沿身体向上爬，尾端不断散出卷曲与冷火星，3s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.36, label: "波沿身体爬升" },
  { t: 0.86, label: "侧翼张开" },
  { t: 1.5, label: "卷曲脱离尾端" },
  { t: 2.16, label: "空心暗核呼吸" },
  { t: 2.7, label: "冷火星上升" },
  { t: 2.94, label: "循环接缝" },
]);

const DUR = duration;
const BODY_H = 34; // world height of the ghost body
const BODY_W = 8.6; // world half width at its widest
const SITE_OFFSET = Object.freeze({ x: 42, y: -4 });
const BODY_CENTRE_Z = 26;

export function spiritSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#040a16", "#08203a", "#0b3a52", "#0f5e6e", "#16908e", "#2cc4b4", "#7ef0dc", "#c8fff2", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const F = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 9);
  const H = hotFirst(F);
  const COLD = mixHex(H[3], "#ffffff", 0.15);
  tables = {
    seed,
    F,
    H,
    COLD,
    N: noiseFor(DUR),
    curls: curlsOf(seed),
    sparks: sparksOf(seed),
    flicker(t) {
      return 0.9 + 0.1 * noiseFor(DUR)(t, 2, seed + 4);
    },
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Bob of the floating body (world z offset) — one whole bob per loop. */
export const bobAt = (phase) => Math.sin(phase * TAU) * 1.5;

/** Centre-line wave climbing the body (u = 0 root .. 1 tip; r = world height above the root). */
export function waveAt(seed, phase, u, r, k = 0) {
  const table = tablesFor(seed);
  const lean = table.N(phase * DUR, 0.67, seed + 2) * 3;
  return (Math.sin(r * 0.24 - phase * TAU * 2 + k) * 2.2 + Math.sin(r * 0.11 - phase * TAU + k * 0.5) * 3.2) * u * u + lean * u * u;
}

const CURL_COUNT = 40;
function curlsOf(seed) {
  const out = [];
  for (let i = 0; i < CURL_COUNT; i++) {
    const r = makeR(seed, i, 300);
    out.push({ i, born: r.next(), life: r.range(1, 1.9), x: r.range(-4, 4), u: r.range(0.55, 0.95), vx: r.range(-7, 7), vz: r.range(10, 22), size: r.range(1.4, 2.8), a: r.range(0, TAU), w: r.range(2, 3.5) });
  }
  return out;
}

const SPARK_COUNT = 34;
function sparksOf(seed) {
  const out = [];
  for (let i = 0; i < SPARK_COUNT; i++) {
    const r = makeR(seed, i, 400);
    out.push({ i, born: r.next(), life: r.range(0.9, 1.8), x: r.range(-7, 7), z: r.range(4, 28), vx: r.range(-12, 12), vz: r.range(14, 34), a: r.range(0, TAU) });
  }
  return out;
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

// ---- drawing: the ghost body ---------------------------------------------------------------------

function ghostTongue(ctx, project, site, phase, table, cxOffset, rootZ, h, w, k, layers = 1) {
  const { H } = table;
  const root = project({ x: site.x + cxOffset, y: site.y, z: rootZ });
  const xScale = project({ x: 1, y: 0, z: 0 }).x - project({ x: 0, y: 0, z: 0 }).x;
  const rows = Math.max(6, Math.round(h / 0.7));
  for (let r = 0; r <= rows; r++) {
    const u = r / rows;
    const rr = h * u;
    const half = w * (1 - u) ** 0.75 * Math.min(1, (rr + 1.5) / 4);
    if (half < 0.3) continue;
    const wave = waveAt(table.seed, phase, u, rr, k);
    const p = project({ x: site.x + cxOffset + wave, y: site.y, z: rootZ + rr });
    const halfPx = half * xScale;
    for (let dx = -Math.floor(halfPx); dx <= Math.floor(halfPx); dx++) {
      const q = Math.abs(dx) / halfPx;
      let col;
      if (q > 0.78) col = H[1]; // the bright outer rim
      else if (q > 0.52) col = H[3]; // the teal band inside it
      else col = H[6]; // the hollow dark heart
      if (u < 0.28 && q < 0.32) col = H[2]; // the pale core low in the flame
      if (u > 0.9 && q < 0.5) col = H[4];
      px(ctx, p.x + dx, p.y, col);
    }
    void root;
  }
  // two bright strands drifting up through the hollow heart
  for (let rr = 4; rr < h * 0.72; rr += 1) {
    const u = rr / h;
    const x = site.x + cxOffset + waveAt(table.seed, phase, u, rr, 0) + Math.sin(rr * 0.35 - phase * TAU * 3) * 2.2 * (1 - u);
    const p = project({ x, y: site.y, z: rootZ + rr });
    if (Math.sin(rr * 0.2 - phase * TAU * 4) > 0.2) px(ctx, p.x, p.y, (Math.floor(rr) & 1) ? H[2] : H[1]);
  }
  if (layers > 1) ghostTongue(ctx, project, site, phase, table, cxOffset - 1.5, rootZ + 3, h * 0.55, w * 0.4, k + 2.1, 1);
}

function drawBody(ctx, project, site, phase, table) {
  const bob = bobAt(phase);
  const rootZ = BODY_CENTRE_Z + bob;
  // side wisps first (behind the body)
  const wl = Math.max(0, 0.25 + 0.55 * table.N(phase * DUR, 1.7, table.seed + 6));
  const wr = Math.max(0, 0.25 + 0.55 * table.N(phase * DUR, 1.7, table.seed + 7));
  if (wl > 0.12) ghostTongue(ctx, project, site, phase, table, -4, rootZ - 3, BODY_H * wl, 2.4, 2.1 + Math.PI);
  if (wr > 0.12) ghostTongue(ctx, project, site, phase, table, 4.2, rootZ - 3, BODY_H * wr, 2.4, -1.8 + Math.PI);
  ghostTongue(ctx, project, site, phase, table, 0, rootZ, BODY_H, BODY_W, 0);
  // the pale heart breathing low in the flame
  const heart = project({ x: site.x, y: site.y, z: rootZ + 4 });
  glowPx(ctx, heart.x, heart.y, 8, table.H[1], 0.2 + 0.06 * table.N(phase * DUR, 3, table.seed + 5));
}

function drawCurls(ctx, project, site, phase, table) {
  const bob = bobAt(phase);
  const rootZ = BODY_CENTRE_Z + bob;
  const t = phase * DUR;
  for (const curl of table.curls) {
    const age = loopAge(phase, curl.born, curl.life);
    if (age === null) continue;
    const k = 1 - age / curl.life;
    const x = site.x + curl.x + curl.vx * age + Math.sin(age * curl.w + curl.a) * 3 * (age + 0.2);
    const z = rootZ + BODY_H * curl.u + curl.vz * age;
    const p = project({ x, y: site.y, z });
    const size = curl.size * (0.8 + age * 0.8);
    const alpha = Math.min(1, age * 5) * k * 0.32;
    disc(ctx, p.x, p.y, size, table.H[4], alpha);
    disc(ctx, p.x - 0.4, p.y - 0.6, size * 0.5, table.H[2], alpha * 1.1);
    glowPx(ctx, p.x, p.y, 4, table.H[3], 0.12 * k);
  }
  for (const spark of table.sparks) {
    const age = loopAge(phase, spark.born, spark.life);
    if (age === null) continue;
    const k = 1 - age / spark.life;
    const tw = 0.5 + 0.5 * Math.sin(age * 14 + spark.a);
    const x = site.x + spark.x + spark.vx * age + Math.sin(age * 3 + spark.a) * 3;
    const z = rootZ + spark.z + spark.vz * age;
    if (k * (0.4 + 0.6 * tw) < 0.2) continue;
    const p = project({ x, y: site.y, z });
    px(ctx, p.x, p.y, tw > 0.7 && k > 0.5 ? table.H[0] : k > 0.5 ? table.H[1] : table.H[3]);
    if (tw > 0.85 && k > 0.6) {
      px(ctx, p.x - 1, p.y, table.H[3]);
      px(ctx, p.x + 1, p.y, table.H[3]);
      px(ctx, p.x, p.y - 1, table.H[3]);
    }
    glowPx(ctx, p.x, p.y, 3, table.H[2], 0.24 * k);
  }
  void t;
}

function drawLight(ctx, project, site, phase, table) {
  const bob = bobAt(phase);
  const br = 0.9 + 0.1 * table.N(phase * DUR, 2, table.seed + 4);
  const centreZ = BODY_CENTRE_Z + bob + BODY_H * 0.45;
  lightHalo(ctx, project, { x: site.x, y: site.y, z: centreZ }, 34, table.COLD, 0.3 * br);
  lightHalo(ctx, project, { x: site.x, y: site.y, z: BODY_CENTRE_Z + bob + BODY_H * 0.25 }, 16, table.H[2], 0.16 * br);
  // cold light along the body
  for (const u of [0.2, 0.45, 0.7]) {
    const z = BODY_CENTRE_Z + bob + BODY_H * u;
    lightHalo(ctx, project, { x: site.x + waveAt(table.seed, phase, u, BODY_H * u), y: site.y, z }, 8, table.H[2], 0.14 * br);
  }
}

function drawGround(ctx, project, site, phase, table) {
  // the wisp barely touches the floor: just a faint cold light pool
  const br = 0.9 + 0.1 * table.N(phase * DUR, 2, table.seed + 4);
  groundLightPool(ctx, project, site, 12, table.COLD, 0.05 * br, 3);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = spiritSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("spirit-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("spirit-body", groundPoint, (ctx, project) => drawBody(ctx, project, site, phase, table)),
    worldItem("spirit-curls", groundPoint, (ctx, project) => drawCurls(ctx, project, site, phase, table)),
    worldItem("spirit-light", groundPoint, (ctx, project) => drawLight(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, bodyHeight: BODY_H, bodyWidth: BODY_W, centreZ: BODY_CENTRE_Z, siteOffset: SITE_OFFSET }),
  spiritSiteOf,
  bobAt,
  waveAt,
  tablesFor,
  particles: Object.freeze({ curls: CURL_COUNT, sparks: SPARK_COUNT }),
});