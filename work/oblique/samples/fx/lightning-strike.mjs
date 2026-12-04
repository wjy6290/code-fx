// Sample — pixelfx lightning/lightning-strike, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/lightning/lightning-strike.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a sigil is drawn in on the floor, the scene darkens, a
// stepped leader feels down out of the sky while a streamer climbs out of the sigil to meet it; at 0.76 s the first
// stroke slams into the sigil (white flash, sparks, arcs race out along the Lichtenberg cracks it splits in the
// floor), two more flickering strokes follow (1.04 s / 1.26 s, weaker), the channel cools, breaks up from the top
// down and crumbles into motes while the cracks cool to soot over a scorch that dies out at the end.
//
// Oblique rebuild:
//   * the strike is committed to the target's `feet@HIT` ground anchor (the AoE is fixed once the cast happens);
//     the sigil, the scorch, the cracks, the shock ring and every landing point are world-plane geometry projected
//     through the host, never a squashed side-view ellipse;
//   * the bolt is a real world-space polyline from z = TOP_Z (far above the top of the 320x180 frame) down to the
//     exact ground anchor: only interior points are displaced, so the tip equals the anchor bit for bit and a jump
//     to any time re-lands on the same point. It keeps a real z the whole way, so its bottom is planted on the floor
//     and its top leaves the canvas — exactly the "sky to floor" read of the original;
//   * branches split off the trunk in world space and arc down; the leader is the same trunk cut at a descending z,
//     so the stepped descent is a pure function of time;
//   * sparks/embers are closed-form ballistic bodies born at each stroke with a real height and a floor landing;
//     the crumble motes are placed on the trunk at the exact world height where the channel gave way;
//   * one-shot identity preserved: 3.0 s, empty at/after the duration, the scorch leaves a faint trace right up to
//     the last frame.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  ease,
  fitPalette,
  glowPx,
  groundCracks,
  groundDisc,
  groundItem,
  groundNovaBand,
  groundRing,
  groundRuneCircle,
  groundScorch,
  hotFirst,
  linePx,
  makeR,
  mixHex,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  sparkle,
  style,
  tabulate,
  targetGround,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/lightning/lightning-strike.js";

export const id = "lightning-strike";
export const name = "落雷";
export const referenceEffectId = "pixelfx:lightning/lightning-strike";
export const duration = 3;
export const loop = false;
export const defaultSeed = 5;
export const description =
  "地面符印绘制、天色压暗 → 先导自天顶逐级探下、符印升起迎击 → 0.76s 首道雷霆砸中目标地面点（白闪/雷环/裂纹放电/火花落地）→ 1.04s、1.26s 两次余雷 → 通道自上而下崩解成光尘、裂纹冷却成焦痕，3.0s 清空。";

export const keyframes = Object.freeze([
  { t: 0.16, label: "地面符印绘制" },
  { t: 0.5, label: "先导自天顶探下" },
  { t: 0.72, label: "符印迎击线升起" },
  { t: 0.76, label: "首道落雷命中 / 白闪雷环" },
  { t: 1.04, label: "第二次落雷" },
  { t: 1.26, label: "第三次落雷" },
  { t: 1.9, label: "通道冷却 / 自上崩解" },
  { t: 2.9, label: "焦痕余辉（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream lightning-strike.js) ----------------------------------
const DURATION = 3;
const CHARGE_END = 0.48; // the stepped leader starts feeling down
const HIT = 0.76; // the first stroke lands (upstream S1)
const LAST_STROKE = 1.26;
const STROKES = Object.freeze([
  Object.freeze({ t: 0.76, k: 1 }),
  Object.freeze({ t: 1.04, k: 0.8 }),
  Object.freeze({ t: 1.26, k: 0.55 }),
]);
// upsteam FLICK: the stroke flickers through these strengths on consecutive 30 Hz frames
const FLICK = Object.freeze([1, 0.72, 0.3, 0.95, 0.5, 0.8, 0.22]);
const TOP_Z = 220; // world z of the bolt's upper end: projected far above the 180 px frame
const MEET_Z = 22; // where the leader first touches the climbing streamer
const REACH = 52; // ground crack / shock-ring radius (upstream REACH, remapped into the oblique frame)
const SPREAD = 0.35; // the shock ring runs out in this time
const G = 320; // world units / s^2 for the spark bodies
const CRUMBLE_START = LAST_STROKE + 0.25;

const VOLT = ["#120a33", "#2a1b78", "#4630c0", "#5a62f0", "#58a6ff", "#9ed8ff", "#e4f6ff", "#ffffff"];
const V = fitPalette(VOLT, 8); // dark -> bright (upstream VOLT order)
const VHOT = hotFirst(V); // bright -> dark (heat lookups)
const SOOT = PAL.soot;

/** The strike's ground anchor: the target's feet at the impact time. */
export function siteOf(resolveAnchor) {
  return targetGround(resolveAnchor, HIT, { x: 82, y: -30, z: 0 });
}

/** Stroke strength at effect-local time t (upstream `level(a) * stroke.k`), 0 when no stroke is alive. */
export function strokeLevel(t) {
  for (let i = STROKES.length - 1; i >= 0; i -= 1) {
    const s = STROKES[i];
    if (t >= s.t) {
      const a = t - s.t;
      const flick = a < 0 ? 0 : FLICK[Math.floor(a * 30 + 1e-4)] ?? 0;
      return flick * s.k;
    }
  }
  return 0;
}

/** The stroke that owns time t (index), or -1 before the first stroke. */
export function strokeAt(t) {
  for (let i = STROKES.length - 1; i >= 0; i -= 1) if (t >= STROKES[i].t) return i;
  return -1;
}

/** Radial ground shock radius: upstream `REACH * outCubic((t - S1) / 0.35)`. */
export function shockRadius(t) {
  if (t < HIT) return 0;
  return REACH * ease.outCubic(clamp((t - HIT) / SPREAD));
}

/**
 * The main trunk: a world-space polyline from z = TOP_Z (off the top of the frame) to the exact ground anchor.
 * Interior points swing in the ground plane (jitter tapers in near the strike); z is strictly linear, so a prefix
 * cut by height is exact. The last point is the anchor object values, untouched by arithmetic.
 */
export function boltPathOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const n = 28;
  const top = { x: site.x + randRange(S, 0, 1, -9, 9), y: site.y + randRange(S, 0, 2, -6, 6), z: TOP_Z };
  const pts = [{ x: top.x, y: top.y, z: TOP_Z }];
  for (let k = 1; k < n; k += 1) {
    const u = k / n;
    const taper = Math.pow(Math.sin(Math.PI * u), 0.6);
    const swing = 13 * taper;
    const jx = (rand(S, k * 7 + 1, 11) - 0.5) * 2 * swing;
    const jy = (rand(S, k * 7 + 4, 17) - 0.5) * 2 * swing * 0.55;
    pts.push({
      x: site.x + (top.x - site.x) * (1 - u) + jx,
      y: site.y + (top.y - site.y) * (1 - u) + jy,
      z: TOP_Z * (1 - u),
    });
  }
  pts.push({ x: site.x, y: site.y, z: 0 }); // exact anchor: every pixel of the bottom lands on the floor point
  return pts;
}

/** Everything up to world height `zLimit`, with the crossing point interpolated (the leader cuts the trunk). */
export function pathAbove(pts, zLimit) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    if (a.z < zLimit) break;
    out.push({ x: a.x, y: a.y, z: a.z });
    if (b.z <= zLimit) {
      const s = (a.z - zLimit) / (a.z - b.z || 1);
      out.push({ x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s, z: zLimit });
      break;
    }
  }
  return out;
}

/** The stepped leader tip at time t: a descending world point (null before the leader starts). */
export function leaderTip(resolveAnchor, t) {
  if (t < CHARGE_END) return null;
  const site = siteOf(resolveAnchor);
  const u = clamp((t - CHARGE_END) / (HIT - CHARGE_END));
  const step = u <= 0 ? 0 : Math.min(9, Math.floor(u * 9) + 1);
  const reachZ = TOP_Z + (MEET_Z - TOP_Z) * Math.pow(step / 9, 1.2);
  const path = pathAbove(boltPathOf(site), reachZ);
  return path.length ? path[path.length - 1] : null;
}

/** Branches splitting off the trunk: jagged world polylines falling away from a trunk point. */
export function branchesOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const trunk = boltPathOf(site, seed);
  const out = [];
  for (let b = 0; b < 3; b += 1) {
    const r = makeR(S, b, 900);
    const u = 0.26 + r.range(0, 0.46);
    const idx = Math.max(1, Math.min(trunk.length - 3, Math.round(u * (trunk.length - 1))));
    const from = trunk[idx];
    const side = r.sign();
    const ang = r.range(0.25, 1.1) * side;
    const len = r.range(26, 62);
    const drop = Math.min(from.z - 4, len * r.range(0.6, 1.05));
    const end = {
      x: from.x + Math.cos(ang) * len * 0.75,
      y: from.y + Math.sin(ang) * len * 0.4,
      z: Math.max(0, from.z - drop),
    };
    const pts = [{ x: from.x, y: from.y, z: from.z }];
    const n = 6;
    for (let k = 1; k < n; k += 1) {
      const q = k / n;
      const sway = Math.sin(Math.PI * q) * 4;
      pts.push({
        x: from.x + (end.x - from.x) * q + (rand(S, b * 13 + k, 31) - 0.5) * 2 * sway,
        y: from.y + (end.y - from.y) * q + (rand(S, b * 13 + k, 37) - 0.5) * 2 * sway * 0.5,
        z: from.z + (end.z - from.z) * q,
      });
    }
    pts.push(end);
    out.push(pts);
  }
  return out;
}

/** When each trunk segment crumbles away: from the top down, each piece at its own moment (upstream `gone`). */
export function goneTimesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const n = 28;
  const out = [];
  for (let i = 0; i <= n; i += 1) {
    const zFrac = i / n; // 0 at the floor, 1 at the sky
    out.push(CRUMBLE_START + 0.75 * (0.55 * rand(S, i, 5) + 0.45 * (1 - zFrac)));
  }
  return out;
}

/** Stroke sparks: closed-form bodies with a real height, landing on the floor (no per-frame simulation). */
export function sparksOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 54, 1200, (r, i) => {
    const stroke = i % 3;
    const born = STROKES[stroke].t + r.range(0, 0.03);
    const a = r.range(0, TAU);
    const sp = r.range(42, 150) * (0.6 + 0.4 * STROKES[stroke].k);
    const body = ballistic(born, {
      x0: site.x,
      y0: site.y,
      z0: r.range(0.5, 2.5),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      vz: r.range(30, 120),
      g: G,
    });
    return { i, stroke, born, body, life: r.range(0.25, 0.7), landT: body.landT };
  });
}

/** The scorch smoke: slow puffs rising off the burnt floor, with a real height. */
export function smokeOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 9, 1600, (r, i) => ({
    i,
    born: HIT + 0.12 + i * 0.13 + r.range(0, 0.08),
    life: r.range(0.9, 1.6),
    x: site.x + r.range(-7, 7),
    y: site.y + r.range(-5, 5),
    rise: r.range(10, 26),
    size: r.range(2.4, 4.4),
    drift: r.range(-6, 6),
  }));
}

// ---- drawing helpers ---------------------------------------------------------------------------

/** Screen-space jagged arc between two projected world points (halo + core), re-seeded by the 30 Hz frame. */
function crackle(ctx, x0, y0, x1, y1, color, alpha, seed, salt, frame, jag = 0.28) {
  if (alpha <= 0.02) return;
  let points = [
    [x0, y0],
    [x1, y1],
  ];
  for (let depth = 0; depth < 2; depth += 1) {
    const next = [points[0]];
    for (let i = 0; i < points.length - 1; i += 1) {
      const [ax, ay] = points[i];
      const [bx, by] = points[i + 1];
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const off = (rand(seed, salt + i + depth * 7, frame) - 0.5) * 2 * len * jag;
      next.push([(ax + bx) / 2 - ((by - ay) / len) * off, (ay + by) / 2 + ((bx - ax) / len) * off], [bx, by]);
    }
    points = next;
  }
  for (let i = 0; i < points.length - 1; i += 1) linePx(ctx, points[i][0], points[i][1], points[i + 1][0], points[i + 1][1], color, alpha);
}

/** Ink a world polyline as a bolt: wide dim halo, pale body, white-hot core, glows along it. */
function drawBoltPath(ctx, project, worldPoints, k, opts = {}) {
  if (k <= 0.02 || worldPoints.length < 2) return;
  const { thin = false, light = true, core = k > 0.6 } = opts;
  const screen = worldPoints.map((p) => projectWorld(project, p));
  const halo = thin ? 0 : k > 0.7 ? 2 : 1;
  for (let i = 1; i < screen.length; i += 1) {
    const a = screen[i - 1];
    const b = screen[i];
    if (halo > 0) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      for (let w = -halo; w <= halo; w += 1) {
        if (w === 0) continue;
        linePx(ctx, a.x + nx * w * 0.9, a.y + ny * w * 0.9, b.x + nx * w * 0.9, b.y + ny * w * 0.9, V[2], 0.5 * k);
      }
    }
  }
  for (let i = 1; i < screen.length; i += 1) linePx(ctx, screen[i - 1].x, screen[i - 1].y, screen[i].x, screen[i].y, V[4], 0.9 * k);
  if (core) {
    for (let i = 1; i < screen.length; i += 1) linePx(ctx, screen[i - 1].x, screen[i - 1].y, screen[i].x, screen[i].y, V[7], k);
  }
  if (!light) return;
  const stride = Math.max(2, Math.floor(screen.length / 8));
  for (let i = 2; i < screen.length - 1; i += stride) glowPx(ctx, screen[i].x, screen[i].y, thin ? 5 : 9, V[4], 0.16 * k);
}

/** The charge: the sigil drawing in on the floor, the scene darkening, static climbing off the ring. */
function drawCharge(ctx, project, t, site, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = clamp(t / CHARGE_END);
  const runeAlpha = 0.16 + 0.84 * Math.pow(k, 0.8);
  groundRuneCircle(ctx, project, site, 26, V, { phase: t * 0.32, alpha: runeAlpha, ticks: 16, inner: 0.6, glow: 0.2 });
  // a closing outer ring: the sigil is drawn in from the front
  groundRing(ctx, project, site, { radius: 26 + 10 * (1 - k), color: V[4], alpha: 0.5 * k, segments: 42 });
  // the heart of the sigil
  const q = projectWorld(project, { x: site.x, y: site.y, z: 0.2 });
  glowPx(ctx, q.x, q.y, 7 + 9 * k, V[4], 0.28 + 0.4 * k);
  px(ctx, q.x, q.y, k > 0.5 ? "#ffffff" : V[6], 0.8 + 0.2 * k);
  // the scene darkens a beat before the strike (upstream drawBack veil): a dark ground wash, deepest round the sigil
  const dark = 0.5 * smooth(0.46, 0.66, t) * (1 - smooth(HIT - 0.01, HIT + 0.02, t));
  if (dark > 0.01) {
    groundDisc(ctx, project, site, 54, {
      step: 3,
      alphaAt: (u) => dark * (1 - smooth(0.35, 1, u)) * 0.85,
      colorAt: () => "#04030a",
    });
  }
  // static rises off the charging ring: screen-facing crackles anchored at world ring points
  if (t > 0.15 && t < HIT) {
    const frame = Math.floor(t * 30);
    const n = Math.round(1 + 4 * k);
    for (let i = 0; i < n; i += 1) {
      const a = rand(S, i, 61) * TAU + t * 0.8;
      const r = 26;
      const p = projectWorld(project, { x: site.x + Math.cos(a) * r, y: site.y + Math.sin(a) * r, z: 0.2 });
      const l = randRange(S, i, 62, 4, 9) * (0.6 + k);
      crackle(ctx, p.x, p.y, p.x + randRange(S, i, 63, -2.5, 2.5), p.y - l, V[6], 0.45 + 0.4 * k, S, 70 + i * 11, frame, 0.3);
    }
  }
}

/** White ground flash + the hot shock ring riding out from the strike point. */
function drawShock(ctx, project, t, site, seed) {
  const age = t - HIT;
  if (age < 0 || age > 0.6) return;
  const k = 1 - age / 0.6;
  const S = sanitizeSeed(seed, defaultSeed);
  const fr = shockRadius(t);
  // the floor itself flashes white under the bolt
  groundDisc(ctx, project, site, 10 + 18 * (1 - k), {
    step: 2,
    alphaAt: (u) => clamp(k * (1 - u)) * 0.95,
    colorAt: (u) => (u < 0.4 ? "#ffffff" : u < 0.75 ? V[6] : V[4]),
  });
  // the thunder ring: a real ground-width annulus of several projected world rings
  if (fr > 1) {
    groundNovaBand(ctx, project, site, {
      radius: fr,
      thickness: Math.max(2, 7 * (1 - age / SPREAD)),
      alpha: clamp(k * 1.2),
      hot: true,
      ramp: V,
      layers: [
        { inset: 0, color: "#ffffff", alpha: 0.85 * k },
        { inset: 2, color: V[6], alpha: 0.75 * k },
        { inset: 4, color: V[5], alpha: 0.6 * k },
        { inset: 6, color: V[3], alpha: 0.4 * k },
      ],
      segments: Math.max(40, Math.ceil(fr * 1.8)),
    });
  }
  // arcs racing out along the cracks it splits (every stroke re-ignites this)
  const strokeAge = t - HIT;
  if (strokeAge < 0.35) {
    const run = REACH * ease.outCubic(clamp(strokeAge / 0.35));
    const frame = Math.floor(t * 30);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * TAU + rand(S, i, 81) * 0.5;
      const p0 = projectWorld(project, { x: site.x + Math.cos(a) * 2, y: site.y + Math.sin(a) * 2, z: 0.4 });
      const p1 = projectWorld(project, { x: site.x + Math.cos(a) * run, y: site.y + Math.sin(a) * run, z: 0.4 });
      crackle(ctx, p0.x, p0.y, p1.x, p1.y, V[6], 0.75 * (1 - strokeAge / 0.35) + 0.1, S, 90 + i * 13, frame, 0.24);
    }
  }
  }

/** The burnt floor: Lichtenberg cracks glowing hot then cooling to soot, over a scorch that fades out. */
function drawScorch(ctx, project, t, site, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const fade = Math.max(0.05, 1 - smooth(2.35, 2.96, t));
  const heat = Math.pow(clamp(1 - age / 1.35), 1.5);
  const grow = ease.outCubic(clamp(age / 0.2));
  groundScorch(ctx, project, site, 27, {
    t,
    t0: HIT,
    seed,
    alpha: 0.95,
    fade,
    ramp: SOOT,
    emberRamp: V,
    embers: 1,
    hotLife: 1.5,
  });
  groundCracks(ctx, project, site, {
    reach: Math.max(6, REACH * grow),
    count: 9,
    seed,
    alpha: fade * 0.9,
    color: "#2a2432",
    hotColor: heat > 0.05 ? mixHex(V[6], "#ffffff", heat * 0.6) : null,
    width: 1.6,
  });
  // the strike point itself keeps a hot pool while the channel cools
  if (heat > 0.03) {
    groundDisc(ctx, project, site, 8 * grow, {
      step: 2,
      alphaAt: (u) => 0.5 * heat * (1 - u),
      colorAt: (u) => (u < 0.35 ? "#ffffff" : V[5]),
    });
    groundRing(ctx, project, site, { radius: 12 * grow, color: V[6], alpha: 0.4 * heat, segments: 30 });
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
  const site = siteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const items = [];

  // ---- ground layer: sigil / dark veil / shock ring / crack-scorch ---------------------------------
  if (time < HIT + 0.35) {
    items.push(groundItem("lightning-strike-charge", groundPoint, (ctx, project) => drawCharge(ctx, project, time, site, seed)));
  }
  if (time >= HIT && time < HIT + 0.6) {
    items.push(groundItem("lightning-strike-shock", groundPoint, (ctx, project) => drawShock(ctx, project, time, site, seed)));
  }
  if (time >= HIT) {
    items.push(groundItem("lightning-strike-scorch", groundPoint, (ctx, project) => drawScorch(ctx, project, time, site, seed)));
  }

  // ---- world layer: the stepped leader feeling down out of the sky ---------------------------------
  if (time >= CHARGE_END && time < HIT) {
    const u = clamp((time - CHARGE_END) / (HIT - CHARGE_END));
    const step = u <= 0 ? 0 : Math.min(9, Math.floor(u * 9) + 1);
    const reachZ = TOP_Z + (MEET_Z - TOP_Z) * Math.pow(step / 9, 1.2);
    const path = pathAbove(boltPathOf(site, seed), reachZ);
    const fresh = 1 - ((u * 9) % 1);
    const frame = Math.floor(time * 30);
    items.push(
      worldItem("lightning-strike-leader", groundPoint, (ctx, project) => {
        drawBoltPath(ctx, project, path, 0.55 + 0.35 * fresh, { thin: true, core: false });
        const tip = path[path.length - 1];
        if (!tip) return;
        const p = projectWorld(project, tip);
        px(ctx, p.x, p.y, "#ffffff", 0.9);
        glowPx(ctx, p.x, p.y, 8 + 6 * fresh, V[5], 0.4);
        // the streamer climbing out of the sigil to meet it
        if (time > 0.62) {
          const h = MEET_Z * ease.outQuad(clamp((time - 0.62) / (HIT - 0.62)));
          const base = projectWorld(project, { x: site.x, y: site.y, z: 0.5 });
          const top = projectWorld(project, { x: site.x, y: site.y, z: Math.max(1, h) });
          crackle(ctx, base.x, base.y, top.x, top.y, V[6], 0.7, seed, 200, frame, 0.34);
          px(ctx, top.x, top.y, "#ffffff", 1);
          glowPx(ctx, top.x, top.y, 9, V[5], 0.5);
        }
      }),
    );
  }

  // ---- world layer: the strokes, the cooling channel and the crumbling motes ------------------------
  if (time >= HIT && time < 2.62) {
    const level = strokeLevel(time);
    const index = strokeAt(time);
    const frame = Math.floor(time * 30);
    items.push(
      worldItem("lightning-strike-bolt", groundPoint, (ctx, project) => {
        const trunk = boltPathOf(site, seed);
        const branches = branchesOf(site, seed);
        if (level > 0.02) {
          drawBoltPath(ctx, project, trunk, level, { core: level > 0.6 });
          for (const branch of branches) drawBoltPath(ctx, project, branch, level * 0.6, { thin: true, core: false, light: false });
          // the ground contact: white core + glow + sparkle (upstream circle + white dot)
          const p = projectWorld(project, { x: site.x, y: site.y, z: 0.6 });
          px(ctx, p.x, p.y, "#ffffff", 1);
          sparkle(ctx, p.x, p.y - 2, Math.round(8 * level), V[6], V[4], 0.4);
          glowPx(ctx, p.x, p.y, 22, V[5], 0.4 * level);
          // a faint sky glow at the top of the stroke (the bolt lights the clouds above the frame edge)
          const sky = projectWorld(project, { x: site.x, y: site.y, z: TOP_Z - 40 });
          glowPx(ctx, sky.x, sky.y, 26, V[3], 0.12 * level);
          // arcs crawl round the strike point while the stroke runs
          const a0 = rand(seed, 300 + index, frame) * TAU;
          const p0 = projectWorld(project, { x: site.x, y: site.y, z: 0.5 });
          crackle(ctx, p0.x, p0.y, p0.x + Math.cos(a0) * 14, p0.y + Math.sin(a0) * 9, V[6], 0.8 * level, seed, 400 + index, frame, 0.4);
          return;
        }
        // the spent channel: cool, then break up from the top down into falling motes
        const last = STROKES[STROKES.length - 1];
        const cool = index === STROKES.length - 1 ? clamp((time - last.t - 0.23) / 0.45) : clamp((time - STROKES[index].t - 0.23) / 0.45);
        const gone = goneTimesOf(seed);
        const crumble = index === STROKES.length - 1;
        const screen = trunk.map((p) => projectWorld(project, p));
        for (let i = 0; i < screen.length - 1; i += 1) {
          const h = crumble ? 1 - clamp((time - CRUMBLE_START) / Math.max(1e-3, gone[i] - CRUMBLE_START)) : 1 - cool;
          if (h <= 0.02) continue;
          const c = h > 0.7 ? V[5] : h > 0.4 ? V[4] : h > 0.15 ? V[3] : V[2];
          linePx(ctx, screen[i].x, screen[i].y, screen[i + 1].x, screen[i + 1].y, c, h);
          if (i % 6 === 0 && h > 0.3) glowPx(ctx, screen[i].x, screen[i].y, 6, V[4], 0.15 * h);
        }
        // motes shed where the channel gave way (real world height on the trunk)
        for (let i = 0; i <= 28; i += 1) {
          const age = time - gone[i];
          if (age < 0 || age > 0.7) continue;
          const u = clamp(age / 0.7);
          const p = projectWorld(project, { x: trunk[i].x, y: trunk[i].y, z: Math.max(0, trunk[i].z - age * 26) });
          px(ctx, p.x, p.y, u < 0.4 ? V[6] : V[4], (1 - u) * 0.9);
          if (u < 0.25) glowPx(ctx, p.x, p.y, 4, V[4], 0.3 * (1 - u * 4));
        }
      }),
    );
  }

  // ---- world layer: sparks / embers thrown off the strike ------------------------------------------
  if (time >= HIT && time < 2.3) {
    const sparks = sparksOf(site, seed);
    const colors = [V[7], V[6], V[4], V[3]];
    items.push(
      worldItem("lightning-strike-sparks", groundPoint, (ctx, project) => {
        for (const spark of sparks) {
          const age = time - spark.born;
          if (age < 0 || age > spark.life) continue;
          const k = 1 - age / spark.life;
          const pos = spark.body.groundAt(time);
          const z = spark.body.zAt(time);
          const prev = spark.body.prevAt(time, 0.03);
          if (z > 0.3) {
            linePx(ctx, projectWorld(project, prev).x, projectWorld(project, prev).y, projectWorld(project, { x: pos.x, y: pos.y, z }).x, projectWorld(project, { x: pos.x, y: pos.y, z }).y, k > 0.5 ? colors[1] : colors[2], 0.8 * k);
            const head = projectWorld(project, { x: pos.x, y: pos.y, z });
            px(ctx, head.x, head.y, k > 0.6 ? colors[0] : colors[1], k);
            if (k > 0.5) glowPx(ctx, head.x, head.y, 3, colors[2], 0.3 * k);
          } else {
            const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.4 });
            px(ctx, p.x, p.y, k > 0.4 ? colors[2] : colors[3], k * 0.9);
          }
        }
      }),
    );
  }

  // ---- world layer: the scorch's smoke column -----------------------------------------------------
  if (time >= HIT + 0.12 && time < DURATION) {
    const smoke = smokeOf(site, seed);
    items.push(
      worldItem("lightning-strike-smoke", groundPoint, (ctx, project) => {
        for (const puff of smoke) {
          const age = time - puff.born;
          if (age < 0 || age > puff.life) continue;
          const u = age / puff.life;
          const world = {
            x: puff.x + puff.drift * age,
            y: puff.y,
            z: 2 + puff.rise * ease.outCubic(clamp(age / (puff.life * 0.7))),
          };
          const p = projectWorld(project, world);
          const r = puff.size * (0.7 + u * 0.9);
          const a = Math.min(1, age * 8) * (1 - u) * 0.42;
          for (let dy = -Math.round(r); dy <= Math.round(r); dy += 1) {
            const w = Math.floor(r * Math.sqrt(Math.max(0, 1 - (dy * dy) / (r * r))));
            style(ctx, dy < -r * 0.2 ? "#6b6270" : "#3a3340", a * 0.7);
            ctx.fillRect(Math.round(p.x) - w, Math.round(p.y) + dy, w * 2 + 1, 1);
          }
          if (u < 0.3) px(ctx, p.x, p.y, V[4], (1 - u / 0.3) * 0.4);
        }
      }),
    );
  }

  return items;
}

/** Side-view original player (vendored pixelfx lightning-strike, MIT) for the horizontal reference canvas. */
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
    chargeEnd: CHARGE_END,
    hit: HIT,
    lastStroke: LAST_STROKE,
    strokes: STROKES,
    topZ: TOP_Z,
    meetZ: MEET_Z,
    reach: REACH,
    spread: SPREAD,
    gravity: G,
    crumbleStart: CRUMBLE_START,
    duration: DURATION,
  }),
  siteOf,
  strokeLevel,
  strokeAt,
  shockRadius,
  boltPathOf,
  pathAbove,
  leaderTip,
  branchesOf,
  goneTimesOf,
  sparksOf,
  smokeOf,
});