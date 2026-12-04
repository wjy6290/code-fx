// Sample — pixelfx lightning/thunderclap, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/lightning/thunderclap.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: sparks rush into the caster's chest, the thunderclap
// whites out the frame, eight forked bolts burst out of the clap (the lower ones stab the floor and burn it, the
// upper ones tear into the air), a heavy shock ring tears across the ground raising dust and grit, and small arcs
// keep crackling round the caster as the charge bleeds away.
//
// Oblique rebuild:
//   * the clap is committed to the caster's `feet@0` ground anchor; the shock ring is a real world-plane annulus
//     projected through the host (the near side of the ring reads as a foreground band, the far side sorts behind
//     the characters), never a squashed screen ellipse;
//   * the eight bolts are world-space 3D polylines from the captured chest anchor: the four downward bolts end
//     exactly on the floor (z === 0) at fixed world landing points, the four upper ones end in the air. Each bolt
//     flickers through the upstream BK table on consecutive 30 Hz frames and is re-inked from its fixed geometry,
//     so any seek rebuilds the same discharge;
//   * rolling arcs crawl out along the floor from the clap point (screen-facing jagged ink anchored at projected
//     world points), and the dust/grit thrown by the ring are closed-form bodies with a real height z(t) and an
//     exact floor landing (`debug.gritOf(...).zAt/landT`);
//   * one-shot identity preserved: 1.9 s, empty at/after the duration, dust still settling on the last frame.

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
  groundNovaBand,
  groundScorch,
  linePx,
  makeR,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  sparkle,
  style,
  tabulate,
  novaOrigin,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/lightning/thunderclap.js";

export const id = "thunderclap";
export const name = "雷鸣震爆";
export const referenceEffectId = "pixelfx:lightning/thunderclap";
export const duration = 1.9;
export const loop = false;
export const defaultSeed = 6;
export const description =
  "火花旋入施法者胸口 → 0.12s 雷爆白闪：八道分叉雷击自胸口炸开（下四道钉入地面、上四道撕向空中）→ 地面冲击环向外撕开、尘土碎石被抬起 → 环前缘地面电弧爬行、雷击落点焦痕冷却 → 余电小弧与落尘收尾，1.9s 清空。";

export const keyframes = Object.freeze([
  { t: 0.06, label: "电花旋入胸口" },
  { t: 0.12, label: "雷鸣白闪 / 八道雷击" },
  { t: 0.2, label: "雷击落地 / 地面灼痕" },
  { t: 0.3, label: "冲击环撕开地面" },
  { t: 0.55, label: "尘土碎石抛起 / 地面电弧" },
  { t: 1.05, label: "余电小弧" },
  { t: 1.6, label: "落尘收尾" },
  { t: 1.89, label: "清尾（结束）" },
]);

// ---- timeline (seconds; mirrors upstream thunderclap.js) -------------------------------------
const DURATION = 1.9;
const CLAP = 0.12; // upstream CLAP
const CY = 14; // chest height of the caster's `hit` hook (used through resolveAnchor, not re-derived)
const FRONT_DUR = 0.5; // the shock ring runs out in this time (upstream)
const REACH = 86; // world units — upstream options.reach 104 remapped for the 320x180 oblique frame
const BK = Object.freeze([1, 0.7, 0.95, 0.5, 0.8, 0.3]); // upstream bolt flicker
const G = 300; // world units / s^2 for the grit bodies
const HUM_END = CLAP + 0.9;

const VOLT = ["#120a33", "#2a1b78", "#4630c0", "#5a62f0", "#58a6ff", "#9ed8ff", "#e4f6ff", "#ffffff"];
const V = fitPalette(VOLT, 8);
const DUST = PAL.rock;
const SOOT = PAL.soot;

/** The clap centre: the caster's feet when the cast began (a committed world point). */
export function centerOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/** The captured chest anchor of the clap: the burst starts there. Derived from the committed feet point (a fixed
 * world offset above it, not from the hand/hit hook), so the radial burst does not rotate with the ground facing. */
export function chestOf(resolveAnchor) {
  const center = centerOf(resolveAnchor);
  return { x: center.x, y: center.y, z: (center.z ?? 0) + CY };
}

/** Ground shock front radius (world units) at effect-local time t (upstream `front`). */
export function frontRadius(t) {
  if (t < CLAP) return 0;
  return 8 + (REACH - 8) * ease.outCubic(clamp((t - CLAP) / FRONT_DUR));
}

/** How far the ground crawling arcs have run out (same front, throttled to the first 0.8 s). */
export function arcReach(t) {
  if (t < CLAP) return 0;
  return REACH * clamp((t - CLAP) / 0.8);
}

/** Deterministic jagged 3D polyline; only the interior moves, the final point equals `b` exactly. */
export function jaggedPath(a, b, seed, salt, opts = {}) {
  const { swing = 7, n = 8 } = opts;
  const pts = [{ x: a.x, y: a.y, z: a.z ?? 0 }];
  for (let k = 1; k < n; k += 1) {
    const u = k / n;
    const taper = Math.sin(Math.PI * u);
    pts.push({
      x: a.x + (b.x - a.x) * u + (rand(seed, salt + k * 5, 1) - 0.5) * 2 * swing * taper,
      y: a.y + (b.y - a.y) * u + (rand(seed, salt + k * 5 + 2, 2) - 0.5) * 2 * swing * 0.6 * taper,
      z: (a.z ?? 0) + ((b.z ?? 0) - (a.z ?? 0)) * u + (rand(seed, salt + k * 5 + 4, 3) - 0.5) * 2 * swing * 0.5 * taper,
    });
  }
  pts.push({ x: b.x, y: b.y, z: b.z ?? 0 });
  return pts;
}

/**
 * The eight bolts: the lower ones stab the floor (endpoint z === 0 at a fixed ground landing point), the upper
 * ones tear into the air. `t0` staggers the strikes by up to 0.06 s like upstream.
 */
export function boltsOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const center = centerOf(resolveAnchor);
  const chest = chestOf(resolveAnchor);
  const out = [];
  for (let i = 0; i < 8; i += 1) {
    const r = makeR(S, i, 300);
    const down = i % 2 === 0;
    const side = i % 4 < 2 ? -1 : 1;
    // an angle measured from the screen-right ground axis; the lower bolts aim below the horizon of the chest
    const a = down
      ? side > 0
        ? r.range(-0.75, -0.35)
        : Math.PI + r.range(0.35, 0.75)
      : side > 0
        ? -r.range(0.15, 1.2)
        : Math.PI + r.range(0.15, 1.2);
    let end;
    if (down) {
      const groundDist = r.range(30, 64);
      const px0 = center.x + Math.cos(a) * groundDist * 0.9;
      const py0 = center.y + Math.sin(a) * groundDist * 0.55;
      end = { x: px0, y: py0, z: 0 };
    } else {
      const groundDist = r.range(22, 52);
      end = { x: center.x + Math.cos(a) * groundDist, y: center.y + Math.sin(a) * groundDist * 0.6, z: r.range(30, 58) };
    }
    out.push({
      i,
      down,
      a,
      t0: CLAP + r.range(0, 0.06),
      end,
      path: jaggedPath(chest, end, S, 400 + i * 23, { swing: down ? 6.5 : 9, n: 8 }),
    });
  }
  return out;
}

/** Ground landing points of the downward bolts (fixed world points; z === 0 exactly). */
export function landingPointsOf(resolveAnchor, seed = defaultSeed) {
  return boltsOf(resolveAnchor, seed)
    .filter((b) => b.down)
    .map((b) => ({ x: b.end.x, y: b.end.y, z: 0 }));
}

/** Grit tossed up by the running shock front: closed-form bodies with a real height and a floor landing. */
export function gritOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const center = centerOf(resolveAnchor);
  return tabulate(S, 32, 800, (r, i) => {
    const born = CLAP + r.range(0, 0.42);
    const a = (i / 32) * TAU + r.range(-0.2, 0.2);
    const rr = Math.max(10, frontRadius(born) + r.range(-2, 4));
    const sp = r.range(24, 80);
    const body = ballistic(born, {
      x0: center.x + Math.cos(a) * rr,
      y0: center.y + Math.sin(a) * rr,
      z0: r.range(0.6, 2.2),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.8,
      vz: r.range(24, 74),
      g: G,
    });
    return { i, born, body, life: r.range(0.5, 1.05), landT: body.landT };
  });
}

/** The dust lifted behind the ring: puffs with a real height that roll out and settle. */
export function dustOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const center = centerOf(resolveAnchor);
  return tabulate(S, 26, 900, (r, i) => {
    const born = CLAP + r.range(0, 0.4);
    const a = (i / 26) * TAU + r.range(-0.25, 0.25);
    const rr = Math.max(9, frontRadius(born) + r.range(-4, 3));
    return {
      i,
      born,
      life: r.range(0.55, 1.15),
      base: { x: center.x + Math.cos(a) * rr, y: center.y + Math.sin(a) * rr },
      rise: r.range(4, 16),
      size: r.range(3, 6),
      drift: r.range(-8, 8),
    };
  });
}

// ---- drawing -----------------------------------------------------------------------------------

/** Screen-space jagged arc between two projected world points. */
function crackle(ctx, x0, y0, x1, y1, color, alpha, seed, salt, frame, jag = 0.3) {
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

/** Ink a world bolt (halo + body + white core), level k. */
function drawBolt(ctx, project, worldPoints, k) {
  if (k <= 0.02) return;
  const screen = worldPoints.map((p) => projectWorld(project, p));
  for (let i = 1; i < screen.length; i += 1) {
    const a = screen[i - 1];
    const b = screen[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    for (const w of [-1, 1]) linePx(ctx, a.x + nx * w, a.y + ny * w, b.x + nx * w, b.y + ny * w, V[2], 0.5 * k);
  }
  for (let i = 1; i < screen.length; i += 1) linePx(ctx, screen[i - 1].x, screen[i - 1].y, screen[i].x, screen[i].y, V[5], 0.9 * k);
  for (let i = 1; i < screen.length; i += 1) linePx(ctx, screen[i - 1].x, screen[i - 1].y, screen[i].x, screen[i].y, k > 0.6 ? V[7] : V[6], k);
  for (let i = 2; i < screen.length - 1; i += 3) glowPx(ctx, screen[i].x, screen[i].y, 7, V[4], 0.15 * k);
}

/** Pre-clap: sparks rush into the chest and the air charges. */
function drawCharge(ctx, project, t, center, chest, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = clamp(t / CLAP);
  const cp = projectWorld(project, chest);
  for (let i = 0; i < 12; i += 1) {
    const phase = ((t / Math.max(1e-3, CLAP)) * 1.9 + i / 12) % 1;
    const d = 8 + 20 * (1 - phase);
    const a = rand(S, i, 11) * TAU + phase * 1.6;
    const from = projectWorld(project, { x: chest.x + Math.cos(a) * d, y: chest.y + Math.sin(a) * d * 0.8, z: chest.z + Math.sin(a) * d * 0.35 });
    const to = projectWorld(project, { x: chest.x + Math.cos(a) * (d - 5), y: chest.y + Math.sin(a) * (d - 5) * 0.8, z: chest.z + Math.sin(a) * (d - 5) * 0.35 });
    linePx(ctx, from.x, from.y, to.x, to.y, i % 2 ? V[6] : V[5], 0.55 * (1 - phase * 0.5));
    px(ctx, to.x, to.y, V[7], 0.9);
  }
  const r = 1.5 + 3.2 * k + Math.sin(t * 60) * 0.4;
  discRing(ctx, cp.x, cp.y, r, k);
  glowPx(ctx, cp.x, cp.y, 8 + 14 * k, V[5], 0.3 + 0.4 * k);
  // the floor under the caster picks up a faint charge
  groundDisc(ctx, project, center, 10 + 10 * k, { step: 2, alphaAt: (u) => 0.16 * k * (1 - u), colorAt: () => V[4] });
}

/** A tiny helper to avoid importing disc separately: a dithered two-tone ball. */
function discRing(ctx, x, y, r, k) {
  for (let dy = -Math.round(r); dy <= Math.round(r); dy += 1) {
    const w = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    style(ctx, dy < 0 ? V[7] : V[5], 0.9);
    ctx.fillRect(Math.round(x) - w, Math.round(y) + dy, w * 2 + 1, 1);
  }
  px(ctx, x, y, "#ffffff", k);
}

/** The clap flash: a white bloom at the chest and a hot ring bursting out of it. */
function drawFlash(ctx, project, t, center, chest, seed) {
  const age = t - CLAP;
  if (age < 0 || age > 0.22) return;
  const k = 1 - age / 0.22;
  const cp = projectWorld(project, chest);
  sparkle(ctx, cp.x, cp.y, Math.round(7 * k) + 1, "#ffffff", V[6], k);
  glowPx(ctx, cp.x, cp.y, 18 + 26 * k, V[5], 0.5 * k);
  glowPx(ctx, cp.x, cp.y, 8 + 12 * k, "#ffffff", 0.6 * k);
  px(ctx, cp.x, cp.y, "#ffffff", 1);
  // the air shock ring around the clap
  const ua = age / 0.26;
  if (ua < 1) {
    const ra = 8 + 52 * ease.outCubic(ua);
    const cp0 = projectWorld(project, { x: chest.x, y: chest.y, z: chest.z });
    const cy = cp0.y;
    for (let i = 0; i < 44; i += 1) {
      const a = (i / 44) * TAU;
      const p = projectWorld(project, { x: chest.x + Math.cos(a) * ra, y: chest.y + Math.sin(a) * ra * 0.55, z: chest.z + Math.sin(a) * ra * 0.6 });
      if (p.y > cy + ra * 0.55) continue;
      px(ctx, p.x, p.y, ua < 0.25 ? V[6] : ua < 0.6 ? V[5] : V[3], (1 - ua) * 0.85);
    }
  }
  // the floor flash under the clap
  groundDisc(ctx, project, center, 22 + 26 * (1 - k), {
    step: 2,
    alphaAt: (u) => clamp(k * (1 - u)) * 0.85,
    colorAt: (u) => (u < 0.35 ? "#ffffff" : u < 0.7 ? V[6] : V[4]),
  });
}

/** The shock ring tearing across the floor + the hot scorch under each bolt landing. */
function drawRing(ctx, project, t, center, landings, seed) {
  const age = t - CLAP;
  if (age < 0 || age > FRONT_DUR + 0.12) return;
  const u = clamp(age / (FRONT_DUR + 0.1));
  const fr = frontRadius(t);
  const k = u < 0.75 ? 1 : (1 - u) / 0.25;
  if (fr > 1) {
    groundNovaBand(ctx, project, center, {
      radius: fr,
      thickness: Math.max(2, 15 * (1 - u)),
      alpha: k,
      hot: false,
      ramp: V,
      layers: [
        { inset: 0, color: V[6], alpha: 0.85 * k },
        { inset: 3, color: V[4], alpha: 0.7 * k },
        { inset: 7, color: V[3], alpha: 0.5 * k },
        { inset: 11, color: V[2], alpha: 0.35 * k },
      ],
      segments: Math.max(44, Math.ceil(fr * 1.8)),
    });
    // dust kicked up along the front (world-plane points with a little height)
    const S = sanitizeSeed(seed, defaultSeed);
    for (let i = 0; i < 28; i += 1) {
      const a = (i / 28) * TAU + rand(S, i, 21) * 0.2;
      const rr = fr + randRange(S, i, 22, -2, 3);
      const z = 1 + rand(S, i, 23) * 3 + age * randRange(S, i, 24, 5, 14);
      const p = projectWorld(project, { x: center.x + Math.cos(a) * rr, y: center.y + Math.sin(a) * rr, z });
      px(ctx, p.x, p.y, i % 3 === 0 ? "#bdb6cc" : DUST[3], (0.4 + 0.6 * Math.sin(a + 1)) * k * 0.8);
    }
  }
  // scorch at the fixed bolt landings (upstream per-bolt scorch, cooling over 1.1 s)
  const fade = 1 - smooth(1.4, 1.85, t);
  if (fade > 0.02) {
    for (const p of landings) {
      const heat = Math.pow(clamp(1 - (t - CLAP - 0.06) / 1.1), 1.3);
      groundScorch(ctx, project, p, 9, { t, t0: CLAP, seed, alpha: 0.9, fade, ramp: SOOT, emberRamp: V, embers: heat > 0.1 ? 1 : 0, hotLife: 0.9 });
    }
  }
}

/** Ground crawling arcs racing out from the clap along the floor. */
function drawCrawlArcs(ctx, project, t, center, seed) {
  const age = t - CLAP;
  if (age < 0 || age > 1.25) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const frame = Math.floor(t * 30);
  const reach = arcReach(t);
  if (reach < 2) return;
  const k = 1 - smooth(0.55, 1.25, t);
  for (let i = 0; i < 9; i += 1) {
    const r = makeR(S, i, 1500);
    const a = (i / 9) * TAU + r.range(-0.25, 0.25);
    const run = reach * r.range(0.55, 1);
    const p0 = projectWorld(project, { x: center.x + Math.cos(a) * 3, y: center.y + Math.sin(a) * 3, z: 0.5 });
    const p1 = projectWorld(project, { x: center.x + Math.cos(a + 0.12) * run, y: center.y + Math.sin(a + 0.12) * run, z: 0.5 });
    crackle(ctx, p0.x, p0.y, p1.x, p1.y, V[6], k * (0.6 + 0.3 * Math.sin(i + t * 20)), S, 1600 + i * 17, frame, 0.22);
    if (i % 2 === 0) glowPx(ctx, p1.x, p1.y, 4, V[5], 0.25 * k);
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
  const center = centerOf(resolveAnchor);
  const chest = chestOf(resolveAnchor);
  const groundPoint = { x: center.x, y: center.y };
  const items = [];

  // ---- ground layer: the shock ring + bolt-landing scorch, the crawling arcs ------------------------
  const bolts = time >= CLAP && time < CLAP + 0.3 ? boltsOf(resolveAnchor, seed) : null;
  const landings = bolts ? bolts.filter((b) => b.down).map((b) => b.end) : [];
  if (time >= CLAP && time < CLAP + FRONT_DUR + 0.15) {
    items.push(groundItem("thunderclap-ring", groundPoint, (ctx, project) => drawRing(ctx, project, time, center, landings, seed)));
  }
  if (time >= CLAP && time < 1.3) {
    items.push(groundItem("thunderclap-crawl", groundPoint, (ctx, project) => drawCrawlArcs(ctx, project, time, center, seed)));
  }

  // ---- world layer: the pre-clap charge, then the clap flash --------------------------------------
  if (time < CLAP) {
    items.push(worldItem("thunderclap-charge", groundPoint, (ctx, project) => drawCharge(ctx, project, time, center, chest, seed)));
  }
  if (time >= CLAP && time < CLAP + 0.22) {
    items.push(worldItem("thunderclap-flash", groundPoint, (ctx, project) => drawFlash(ctx, project, time, center, chest, seed)));
  }

  // ---- world layer: the eight bolts, flickering on consecutive 30 Hz frames -----------------------
  if (time >= CLAP && time < CLAP + 0.26) {
    items.push(
      worldItem("thunderclap-bolts", groundPoint, (ctx, project) => {
        for (const bolt of bolts) {
          const ba = Math.floor((time - bolt.t0) * 30 + 1e-4);
          if (time < bolt.t0 || ba >= BK.length) continue;
          const k = BK[ba];
          drawBolt(ctx, project, bolt.path, k);
          if (bolt.down) {
            const p = projectWorld(project, { x: bolt.end.x, y: bolt.end.y, z: 0.6 });
            px(ctx, p.x, p.y, "#ffffff", 1);
            sparkle(ctx, p.x, p.y, Math.round(4 * k) + 1, V[6], V[4], 0.6 * k);
            glowPx(ctx, p.x, p.y, 12 + 8 * k, V[5], 0.45 * k);
          } else if (ba < 2) {
            const p = projectWorld(project, bolt.end);
            sparkle(ctx, p.x, p.y, 3, V[6], V[4], 0.5);
          }
        }
      }),
    );
  }

  // ---- world layer: the dust / grit thrown up by the ring -----------------------------------------
  if (time >= CLAP && time < 1.72) {
    const grit = gritOf(resolveAnchor, seed);
    const dust = dustOf(resolveAnchor, seed);
    items.push(
      worldItem("thunderclap-dust", groundPoint, (ctx, project) => {
        for (const puff of dust) {
          const age = time - puff.born;
          if (age < 0 || age > puff.life) continue;
          const u = age / puff.life;
          const world = {
            x: puff.base.x + puff.drift * age,
            y: puff.base.y,
            z: 1.4 + puff.rise * ease.outCubic(clamp(age / (puff.life * 0.75))),
          };
          const p = projectWorld(project, world);
          const r = puff.size * (0.6 + u * 1.1) * (1 - u * 0.25);
          const a = Math.min(1, age * 10) * (1 - u) * 0.42;
          if (r < 0.5) continue;
          for (let dy = -Math.round(r); dy <= Math.round(r); dy += 1) {
            const w = Math.floor(r * Math.sqrt(Math.max(0, 1 - (dy * dy) / (r * r))));
            style(ctx, dy < 0 ? "#a49baa" : DUST[2], a * 0.75);
            ctx.fillRect(Math.round(p.x) - w, Math.round(p.y) + dy, w * 2 + 1, 1);
          }
        }
      }),
    );
    items.push(
      worldItem("thunderclap-grit", groundPoint, (ctx, project) => {
        for (const g of grit) {
          const age = time - g.born;
          if (age < 0 || age > g.life) continue;
          const k = 1 - age / g.life;
          const pos = g.body.groundAt(time);
          const z = g.body.zAt(time);
          const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.2, z) });
          style(ctx, z > 0.3 ? DUST[4] : DUST[2], k);
          ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
          if (z > 2) {
            style(ctx, "#bdb6cc", 0.4 * k);
            ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) + 1, 1, 1);
          }
        }
      }),
    );
  }

  // ---- world layer: small arcs crackling round the caster as the charge bleeds away ----------------
  if (time > CLAP + 0.2 && time < HUM_END) {
    const frame = Math.floor(time * 30);
    const k = 1 - (time - CLAP - 0.2) / (HUM_END - CLAP - 0.2);
    items.push(
      worldItem("thunderclap-hum", groundPoint, (ctx, project) => {
        const S = sanitizeSeed(seed, defaultSeed);
        const base = projectWorld(project, { x: chest.x, y: chest.y, z: chest.z - 8 });
        for (let i = 0; i < 3; i += 1) {
          const r = makeR(S, i, 2000 + frame);
          const x0 = base.x + r.range(-13, 13);
          const y0 = base.y + r.range(-22, 4);
          const ang = r.range(0, TAU);
          const len = r.range(6, 13);
          crackle(ctx, x0, y0, x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len, V[5], 0.75 * k + 0.08, S, 2100 + i * 31, frame, 0.35);
        }
        glowPx(ctx, base.x, base.y, 10, V[3], 0.12 * k);
      }),
    );
  }

  // ---- world layer: the settling dust / last sparks on the floor until the end ---------------------
  if (time >= 1.3) {
    const S = sanitizeSeed(seed, defaultSeed);
    items.push(
      worldItem("thunderclap-settle", groundPoint, (ctx, project) => {
        const fade = Math.max(0.28, 1 - smooth(1.35, 1.86, time));
        for (let i = 0; i < 12; i += 1) {
          const r = makeR(S, i, 2600);
          const fall = clamp((time - 1.3 - r.range(0, 0.3)) / 0.6);
          const world = {
            x: center.x + r.range(-34, 34) + r.range(-2, 2) * fall,
            y: center.y + r.range(-20, 20),
            z: Math.max(0.4, 4 + r.range(0, 18) * (1 - fall)),
          };
          const p = projectWorld(project, world);
          px(ctx, p.x, p.y, fall > 0.6 ? "#bdb6cc" : DUST[3], fade * (0.4 + 0.6 * (1 - fall)));
        }
        groundDisc(ctx, project, center, 26, {
          step: 3,
          alphaAt: (u) => 0.16 * fade * (1 - u) * (1 - u),
          colorAt: () => V[3],
        });
      }),
    );
  }

  return items;
}

/** Side-view original player (vendored pixelfx thunderclap, MIT) for the horizontal reference canvas. */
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
    clap: CLAP,
    frontDur: FRONT_DUR,
    reach: REACH,
    boltFrames: BK.length,
    humEnd: HUM_END,
    gravity: G,
    duration: DURATION,
  }),
  centerOf,
  chestOf,
  frontRadius,
  arcReach,
  boltsOf,
  landingPointsOf,
  gritOf,
  dustOf,
  jaggedPath,
});