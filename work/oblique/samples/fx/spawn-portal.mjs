// Sample — pixelfx spawn/spawn-portal, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/spawn/spawn-portal.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a slit tears open on the floor and the rift snaps open
// past round with a spiral of light inside a ragged white-hot lip, dust and motes are pulled in, it belches violet
// smoke twice, then erupts — a column of light fires up out of it and something heaves up through the floor amid
// rubble and wisps; it twists shut and pops, leaving specks of light twinkling where it was.
//
// Oblique rebuild:
//   * the whole portal is committed to the caster's `feet@0` ground point (`novaOrigin`); the rift is a projected
//     ground-plane void disc with three real spiral arms and a ragged lip, wrapped in a faint projected rune ring,
//     so it lies flat in the oblique plane instead of being a side-view ellipse;
//   * a rift-light column is real height (stacked world z, projecting up the canvas) and the thing that comes up
//     through the portal is a z-height silhouette: a dark monolith with violet rim light and a glowing seam that
//     rises with a real height envelope at the eruption and sinks back into the rift as it twists shut. The
//     `debug.silhouetteZ` envelope is what the suite checks;
//   * rubble chunks are closed-form ballistic bodies (real z, bounce, rest on the floor) bucketed by ground depth
//     so the host interleaves them with the actor; wisps are world-space comets with tails that arc up and burst;
//   * the one-shot tail keeps the rift scar + twinkling specks (upstream's post-pop sprites) alive until
//     duration-ε, then the frame is empty at the duration.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  debrisChunk,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundNovaBand,
  groundRuneCircle,
  linePx,
  mixHex,
  novaOrigin,
  projectWorld,
  px,
  rand,
  sanitizeSeed,
  smooth,
  smokePuff,
  sparkle,
  style,
  tabulate,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/spawn/spawn-portal.js";

export const id = "spawn-portal";
export const name = "召唤裂隙";
export const referenceEffectId = "pixelfx:spawn/spawn-portal";
export const duration = 3.8;
export const loop = false;
export const defaultSeed = 6;
export const description =
  "施法者脚下撕开裂隙：地面符文圈 + 裂隙撕开（螺旋光臂/白热锯齿唇边/吸入尘光）→ 两次喷吐紫烟与火星 → 1.0s 爆发：光柱升起、z 方向的暗色石柱轮廓从裂口顶出 + 瓦砾抛射 → 1.9s 起裂隙拧紧、石柱沉回 → 2.22s 收口白爆，地面余下裂隙焦痕与闪烁微光清尾。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "裂隙撕开 / 符文圈亮起" },
  { t: 0.52, label: "第一次喷吐烟雾火星" },
  { t: 0.76, label: "第二次喷吐" },
  { t: 1.0, label: "爆发：光柱升起 / 石柱轮廓顶出" },
  { t: 1.35, label: "石柱完全升起 / 瓦砾落地" },
  { t: 2.0, label: "裂隙拧紧 / 石柱沉回" },
  { t: 2.22, label: "收口白爆 / 微光清尾" },
]);

// ---- timeline (seconds; mirrors upstream spawn-portal.js) ----------------------------------------
const DURATION = 3.8;
const OPEN = 0.3; // the rift tears open
const BELCH = [0.52, 0.76];
const BURST = 1.0; // the eruption
const SHUT = 1.9; // the rift starts twisting shut
const POP = 2.22; // the collapse pop
const RX = 28; // rift radius (world units)
const G = 330; // world z gravity for rubble / sparks
const STONE_H = 34; // the rising monolith's height envelope (world z)
const COL_TOP = 99; // the rift-light column's top (world z; upstream 84 design px of lift)
const POCKETS = 6; // rubble depth buckets

const ARCANE = fitPalette(PAL.arcane, 8);
const VIOLET = ["#12081f", "#2a0f4d", "#481b8c", "#7330d0", "#a35cff", "#cf9bff", "#f1dcff", "#ffffff"];
const BODY = [PAL.shadow[0], PAL.shadow[1], PAL.shadow[2], PAL.shadow[3], PAL.shadow[4]];
const STONE = fitPalette(PAL.rock, 5); // torn floor rubble (same family as the scene's stone pillar)
const SMOKE_TINT = [
  mixHex(ARCANE[3], "#3a3046", 0.45),
  mixHex(ARCANE[2], "#3a3046", 0.4),
  mixHex(ARCANE[4], "#3a3046", 0.5),
];

/** The ground point the whole portal is committed to: the caster's feet at t=0. */
export function centerOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

// ---- deterministic envelopes (also the debug/test surface) ---------------------------------------

/** The rift radius envelope: snaps open past round (outBack), breathes, swells at the burst, collapses at the pop. */
export function riftRadiusAt(t) {
  if (t < OPEN) return RX * ease.outBack(clamp(t / OPEN), 2.2);
  if (t < SHUT) return RX * (1 + 0.035 * Math.sin(t * 9) + 0.1 * Math.exp(-((t - BURST - 0.05) ** 2) / 0.006));
  const k = clamp((t - SHUT) / (POP - SHUT));
  return RX * (k < 0.35 ? 1 + 0.1 * Math.sin((k / 0.35) * Math.PI * 0.5) : 1.1 * (1 - Math.pow((k - 0.35) / 0.65, 1.6)));
}

/** How far the swirl has turned: lazy, then whipping round as it shuts. */
export function spinAt(t) {
  return t * 2.4 + 1.5 * smooth(BURST - 0.1, BURST + 0.3, t) + 10 * Math.pow(clamp((t - SHUT) / (POP - SHUT)), 2.2);
}

/** The ragged lip factor of angle `th` at spin `spin` (upstream two layered noises, kept deterministic). */
export const lipAt = (th, spin) => 1 + 0.05 * Math.sin(th * 3 + spin * 0.6) + 0.035 * Math.sin(th * 8 - spin * 1.3);

/**
 * The monolith's height envelope: 0 while the rift is open, heaves up with an overshoot at BURST, holds, then
 * sinks back into the rift while it twists shut and is gone at POP. This is a real world-z height, not a sprite
 * offset — the suite checks that the projected top rises clear of the floor and comes back to it.
 */
export function silhouetteZ(t) {
  if (t < BURST) return 0;
  if (t < BURST + 0.45) return STONE_H * ease.outBack(clamp((t - BURST) / 0.45), 1.6);
  if (t < SHUT + 0.1) return STONE_H + 0.5 * Math.sin((t - BURST) * 7);
  if (t < POP) return STONE_H * (1 - ease.inCubic(clamp((t - SHUT - 0.1) / (POP - SHUT - 0.1))));
  return 0;
}

/** The rift-light column: fires up over 0.14 s and then thins and lifts away from the floor. */
export function columnOfPortal(t) {
  const b = t - BURST;
  if (b <= 0 || b >= 0.45) return null;
  const k = b / 0.45;
  const top = COL_TOP * ease.outQuad(clamp(b / 0.14));
  const bot = 1 + (COL_TOP - 6) * ease.inQuad(k);
  const half = RX * 0.55 * (1 - k * 0.8);
  return { top, bot, half, k };
}

// ---- rubble / smoke / sparks / wisps (closed-form, rebuilt from the seed every frame) --------------

function chunkAt(body, t) {
  const pos = body.groundAt(t);
  return { x: pos.x, y: pos.y, z: body.zAt(t) };
}

/** Rubble torn out of the floor by the eruption (and a few chips when it shuts). */
export function rocksOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const burst = tabulate(S, 14, 40, (r) => {
    const side = r.sign();
    const a = r.range(0, TAU);
    const sp = r.range(30, 95);
    const body = ballistic(BURST, {
      x0: center.x + side * r.range(0.55, 1.0) * RX * 0.5,
      y0: center.y + r.range(-0.4, 0.4) * RX * 0.5,
      z0: r.range(1, 5),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      vz: r.range(140, 280),
      g: G,
      bounce: 1,
      restitution: 0.3,
    });
    return { body, landT: body.landT, rest: body.groundAt(body.landT + 1e-6), size: r.range(1.2, 2.6), spin: r.range(0, TAU), spinV: r.range(-9, 9) };
  });
  const pop = tabulate(S, 8, 80, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(20, 60);
    const body = ballistic(POP, {
      x0: center.x + Math.cos(a) * RX * r.range(0.3, 0.9),
      y0: center.y + Math.sin(a) * RX * r.range(0.3, 0.9),
      z0: r.range(1, 4),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      vz: r.range(120, 220),
      g: G,
      bounce: 1,
      restitution: 0.26,
    });
    return { body, landT: body.landT, rest: body.groundAt(body.landT + 1e-6), size: r.range(1, 1.8), spin: r.range(0, TAU), spinV: r.range(-11, 11) };
  });
  return { burst, pop, all: [...burst, ...pop] };
}

/** Violet smoke: the open puff, the two belches, the eruption column and the post-pop wisps. */
export function smokeOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  const add = (born, count, salt, spread, speed, size, rise) => {
    for (let i = 0; i < count; i += 1) {
      const r = (k) => rand(S, i, salt + k);
      const a = r(1) * TAU;
      const d = r(2) * spread;
      list.push({
        born: born + r(3) * 0.06,
        life: 0.9 + r(4) * 0.9,
        x: center.x + Math.cos(a) * d,
        y: center.y + Math.sin(a) * d,
        vx: Math.cos(a) * speed * (0.4 + r(5) * 0.8),
        vy: Math.sin(a) * speed * (0.4 + r(5) * 0.8),
        z0: 1 + r(6) * 3,
        vz: rise * (0.6 + r(7) * 0.8),
        size,
        tint: Math.floor(r(8) * SMOKE_TINT.length) % SMOKE_TINT.length,
      });
    }
  };
  add(OPEN * 0.7, 7, 100, RX * 0.8, 30, 3.0, 26);
  add(BELCH[0], 6, 200, RX * 0.5, 36, 3.2, 34);
  add(BELCH[1], 9, 300, RX * 0.6, 42, 3.6, 40);
  add(BURST, 16, 400, RX * 0.75, 62, 4.2, 54);
  add(POP, 7, 500, RX * 0.5, 40, 3.4, 26);
  for (let i = 0; i < 12; i += 1) {
    add(BURST + 0.15 + i * 0.13, 1, 600 + i * 9, RX * 0.5, 20, 2.4, 22);
  }
  return list;
}

/** Sparks: belch spit, the eruption fountain and the closing pop. */
export function sparksOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  const add = (born, count, salt, up, spread) => {
    for (let i = 0; i < count; i += 1) {
      const r = (k) => rand(S, i, salt + k);
      const a = -Math.PI / 2 + (r(1) - 0.5) * 2 * spread;
      const sp = r(2);
      const body = ballistic(born + r(3) * 0.05, {
        x0: center.x + (r(4) - 0.5) * RX,
        y0: center.y + (r(5) - 0.5) * RX * 0.6,
        z0: 1,
        vx: Math.cos(a) * up * (0.4 + sp),
        vy: Math.sin(a) * up * 0.5 * (0.4 + sp),
        vz: up * (0.4 + sp),
        g: 260,
      });
      list.push({ body, life: 0.35 + r(6) * 0.45 });
    }
  };
  add(BELCH[0], 8, 700, 130, 0.55);
  add(BELCH[1], 12, 800, 150, 0.6);
  add(BURST, 30, 900, 240, 0.8);
  add(POP, 18, 1000, 160, 1.1);
  return list;
}

/** The five wisps: world-space comets that arc up out of the rift and burst. */
export function wispsOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 5, 1200, (r, i) => {
    const a = -Math.PI / 2 + (i - 2) * 0.27 + r.range(-0.08, 0.08);
    const sp = r.range(150, 200);
    const life = r.range(0.75, 1.0);
    const body = ballistic(BURST, {
      x0: center.x + r.range(-4, 4),
      y0: center.y + r.range(-3, 3),
      z0: 2,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.7,
      vz: sp * 1.05,
      g: 360,
    });
    return { i, body, life, peakZ: body.peakZ, endT: BURST + life };
  });
}

/** Motes riding the swirl on the floor plane, spiralling in (closed-form, no per-frame state). */
export function swirlOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 46, 1400, (r) => ({
    born: 0.12 + r.range(0, POP - 0.2),
    life: r.range(0.45, 1.0),
    angle: r.range(0, TAU),
    radius: r.range(1.05, 1.5) * RX,
    spin: r.range(1.6, 3.2),
    hot: r.range(0, 1),
  }));
}

/** The post-pop specks on the floor: the one-shot tail that twinkles out before the duration. */
export function specksOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 16, 1600, (r, i) => ({
    born: 2.7 + i * 0.075,
    life: 0.12 + 0.05 * (i % 3),
    x: center.x + r.range(-RX * 0.9, RX * 0.9),
    y: center.y + r.range(-RX * 0.7, RX * 0.7),
    tint: r.range(0, 1),
  }));
}

/** The floor shock rings: the open, the eruption, the second burst ring and the closing pop. */
export const RING_EVENTS = Object.freeze([
  { t0: OPEN * 0.7, life: 0.42, r0: RX * 0.8, r1: RX * 1.9, th: 2.5, hot: true },
  { t0: BURST, life: 0.55, r0: RX * 1.0, r1: RX * 2.5, th: 3.5, hot: true },
  { t0: BURST + 0.06, life: 0.45, r0: RX * 0.8, r1: RX * 1.8, th: 2, hot: false },
  { t0: POP, life: 0.35, r0: 2, r1: RX * 1.9, th: 2.5, hot: true },
]);

// ---- drawing ------------------------------------------------------------------------------------

/** The floor: slit, void rift + spiral arms + ragged lip, the projected rune ring, swirl motes, floor glow. */
function drawRift(ctx, project, t, center, seed) {
  if (t > POP) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const rx = riftRadiusAt(t);
  const spin = spinAt(t);
  const heat = 0.85 + 0.15 * Math.sin(t * 7) + 0.6 * Math.exp(-((t - BURST) ** 2) / 0.01);
  // the floor glows violet round the hole and light wells up out of it
  if (rx > 1) {
    groundDisc(ctx, project, center, rx * 1.8 + 6, {
      step: 4,
      alphaAt: (u) => 0.2 * clamp(rx / RX) * (1 - u) * (1 - u),
      colorAt: () => ARCANE[3],
    });
    glowPx(ctx, projectWorld(project, { x: center.x, y: center.y, z: 0 }).x, projectWorld(project, { x: center.x, y: center.y, z: 0 }).y, 12, ARCANE[4], 0.22 * clamp(rx / RX));
  }
  // the slit it tears open from
  if (t < OPEN * 0.6) {
    const k = t / (OPEN * 0.6);
    const L = RX * 1.1 * ease.outCubic(k);
    linePx(ctx, projectWorld(project, { x: center.x - L, y: center.y, z: 0.5 }).x, projectWorld(project, { x: center.x - L, y: center.y, z: 0.5 }).y, projectWorld(project, { x: center.x + L, y: center.y, z: 0.5 }).x, projectWorld(project, { x: center.x + L, y: center.y, z: 0.5 }).y, "#ffffff", 1);
    for (let i = -Math.ceil(L); i <= Math.ceil(L); i += 2) {
      const q = projectWorld(project, { x: center.x + i, y: center.y, z: 0.6 });
      px(ctx, q.x, q.y, Math.abs(i) < L * 0.4 ? "#ffffff" : ARCANE[6], 0.8);
    }
  }
  // the projected rune ring around the rift (a faint cast ring that spins with the swirl)
  if (t > OPEN * 0.3 && t < POP - 0.2) {
    const ringA = smooth(OPEN * 0.3, OPEN + 0.1, t) * (1 - smooth(SHUT + 0.1, POP - 0.2, t));
    groundRuneCircle(ctx, project, center, RX * 1.42, ARCANE, {
      phase: spin * 0.08,
      alpha: ringA * 0.85,
      ticks: 10,
      glow: 0.15,
      inner: 0.8,
      spin: 0.4,
    });
  }
  // the hole: a void with a lit far wall, three arms of light spiralling down into it
  if (t > OPEN * 0.35 && rx > 1) {
    groundDisc(ctx, project, center, rx, {
      step: 2,
      alphaAt: () => 1,
      colorAt: (u, wx, wy) => {
        if (u > 0.98) return VIOLET[0];
        const far = wy < 0;
        if (far && u > 0.72) return u > 0.86 ? VIOLET[3] : VIOLET[2];
        return u > 0.55 ? VIOLET[1] : VIOLET[0];
      },
    });
    const n = Math.max(40, Math.round(rx * 5));
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j <= n; j += 1) {
        const q = 0.14 + 0.82 * (j / n);
        const th = spin + (i * TAU) / 3 - 2.3 * Math.log(q);
        const lip = lipAt(th, spin);
        const p = projectWorld(project, { x: center.x + Math.cos(th) * q * lip * rx, y: center.y + Math.sin(th) * q * lip * rx, z: 0.3 });
        const col = q > 0.8 ? (heat > 1.1 ? "#ffffff" : VIOLET[6]) : q > 0.55 ? VIOLET[5] : q > 0.32 ? VIOLET[4] : VIOLET[3];
        px(ctx, p.x, p.y, col, q > 0.3 ? 1 : q / 0.3);
        if (q > 0.4 && j % 2 === 0) {
          const th2 = th - 0.32;
          const p2 = projectWorld(project, { x: center.x + Math.cos(th2) * q * 0.94 * lip * rx, y: center.y + Math.sin(th2) * q * 0.94 * lip * rx, z: 0.3 });
          px(ctx, p2.x, p2.y, q > 0.7 ? VIOLET[4] : VIOLET[3], 0.85);
        }
      }
    }
    glowPx(ctx, projectWorld(project, { x: center.x, y: center.y, z: 1 }).x, projectWorld(project, { x: center.x, y: center.y, z: 1 }).y, Math.min(14, 6 + rx * 0.2), VIOLET[3], 0.3 * heat);
  }
  // the lip: a ragged ring of white-hot light (far half dimmer, near half hot), sampled on the ground plane
  if (t > OPEN * 0.35 && rx > 1) {
    const n = Math.ceil(rx * 7);
    for (let j = 0; j < n; j += 1) {
      const th = (j / n) * TAU;
      const sin = Math.sin(th);
      const l = lipAt(th, spin);
      const p = projectWorld(project, { x: center.x + Math.cos(th) * rx * l, y: center.y + sin * rx * l, z: 0.5 });
      const f = Math.sin(th * 9 + spin * 3);
      const near = sin >= 0;
      px(ctx, p.x, p.y, near ? (f > -0.3 || heat > 1.1 ? "#ffffff" : VIOLET[6]) : f > 0.2 ? VIOLET[6] : VIOLET[5]);
      if (j % 6 === 0) glowPx(ctx, p.x, p.y, 5, VIOLET[5], (near ? 0.24 : 0.14) * Math.min(1.4, heat));
    }
  }
  // motes riding the swirl on the floor plane
  for (const s of swirlOf(center, seed)) {
    const age = t - s.born;
    if (age < 0 || age > s.life) continue;
    const u = age / s.life;
    const radius = s.radius * (1 - u);
    const a = s.angle + spin * 0.5 + u * (2.2 + s.spin);
    const z = 0.4 + 0.6 * u;
    const p = projectWorld(project, { x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius, z });
    px(ctx, p.x, p.y, u < 0.3 ? "#ffffff" : s.hot > 0.5 ? VIOLET[6] : VIOLET[5], 1);
    if (u < 0.35) glowPx(ctx, p.x, p.y, 3, VIOLET[5], 0.16);
  }
}

/** The floor shock rings, drawn as real ground-plane annuli. */
function drawRings(ctx, project, t, center) {
  for (const ring of RING_EVENTS) {
    const k = (t - ring.t0) / ring.life;
    if (k < 0 || k >= 1) continue;
    const radius = ring.r0 + (ring.r1 - ring.r0) * ease.outCubic(k);
    groundNovaBand(ctx, project, center, {
      radius,
      thickness: Math.max(1, ring.th * (1 - k)),
      ramp: [VIOLET[2], VIOLET[3], VIOLET[4], VIOLET[5], "#ffffff"],
      alpha: 1.15 - k,
      hot: false,
      layers: [
        { inset: 0, color: ring.hot && k < 0.15 ? "#ffffff" : VIOLET[6], alpha: 1.1 - k },
        { inset: Math.max(1, ring.th * (1 - k) * 0.5), color: VIOLET[5], alpha: 0.8 - k },
        { inset: Math.max(1, ring.th * (1 - k) * 0.9), color: VIOLET[3], alpha: 0.55 - k },
      ],
      segments: Math.max(28, Math.ceil(radius * 1.6)),
    });
  }
}

/** The rising monolith: dark z rows with a violet rim and a glowing seam, plus horns at the crown. */
function drawSilhouette(ctx, project, t, center, seed) {
  const h = silhouetteZ(t);
  if (h < 0.6) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const baseY = projectWorld(project, { x: center.x, y: center.y, z: 0 }).y;
  const halfBase = 9;
  const rows = Math.max(2, Math.round(h / 1));
  for (let r = 0; r < rows; r += 1) {
    const z = ((r + 0.5) / rows) * h;
    const u = z / Math.max(1, STONE_H);
    const p = projectWorld(project, { x: center.x, y: center.y, z });
    const Y = Math.round(p.y);
    const half = halfBase * (1 - u * 0.28);
    const X = Math.round(p.x);
    // dark body
    rect(ctx, X - half, Y, half * 2 + 1, 1, BODY[Math.min(BODY.length - 1, 2 + (r % 2))], 1);
    // violet rim light from the rift below
    const rim = Math.max(0, 1 - z / (STONE_H * 0.9));
    style(ctx, rim > 0.55 ? ARCANE[5] : rim > 0.25 ? ARCANE[4] : ARCANE[3], 0.85);
    ctx.fillRect(Math.round(X - half), Y, 1, 1);
    ctx.fillRect(Math.round(X + half), Y, 1, 1);
    // the glowing seam down the middle
    if (r % 2 === 0) px(ctx, X, Y, rim > 0.4 ? ARCANE[6] : ARCANE[4], 0.8);
    if (z < 6) px(ctx, X - 1, Y, ARCANE[5], 0.8);
  }
  // crown: two horns that only read once the monolith is nearly up
  const topZ = h;
  const crownK = clamp((topZ - STONE_H * 0.55) / (STONE_H * 0.35));
  if (crownK > 0.01) {
    const top = projectWorld(project, { x: center.x, y: center.y, z: topZ });
    for (const side of [-1, 1]) {
      const tip = projectWorld(project, { x: center.x + side * 7, y: center.y, z: topZ + 6 * crownK });
      linePx(ctx, top.x + side * 4, top.y, tip.x, tip.y, ARCANE[4], crownK);
      linePx(ctx, top.x + side * 5, top.y, tip.x + side, tip.y + 1, ARCANE[3], crownK * 0.7);
      px(ctx, tip.x, tip.y, ARCANE[5], crownK);
    }
  }
  // light pooling at its base and the dust skirt it drags up with it
  glowPx(ctx, projectWorld(project, { x: center.x, y: center.y, z: 1 }).x, baseY - 1, 12, ARCANE[4], 0.32 * clamp(h / STONE_H));
  // shedding dust while it is still moving
  for (let i = 0; i < 8; i += 1) {
    const u = (t * 3 + rand(S, i, 1700)) % 1;
    const p = projectWorld(project, { x: center.x + (rand(S, i, 1701) - 0.5) * 18, y: center.y + (rand(S, i, 1702) - 0.5) * 10, z: 1 + u * 3 });
    px(ctx, p.x, p.y, BODY[2], 0.5 * (1 - u));
  }
}

/** The rift-light column: world-z rows, white core, violet edge, thinning and lifting after the burst. */
function drawColumn(ctx, project, t, center, seed) {
  const col = columnOfPortal(t);
  if (!col) return;
  const { top, bot, half, k } = col;
  const rows = Math.max(3, Math.round((top - bot) / 1.2));
  const base = projectWorld(project, { x: center.x, y: center.y, z: 0 });
  for (let r = 0; r <= rows; r += 1) {
    const z = bot + ((top - bot) * r) / rows;
    const u = (z - bot) / Math.max(1, top - bot);
    const p = projectWorld(project, { x: center.x, y: center.y, z });
    const ww = Math.max(1, half * Math.pow(1 - u, 0.8) * (0.85 + 0.15 * Math.sin(z * 0.7 + t * 40)));
    const Y = Math.round(p.y);
    const X = Math.round(p.x);
    rect(ctx, X - ww, Y, ww * 2 + 1, 1, u < 0.35 ? "#ffffff" : ARCANE[6], 0.9 * (1 - k));
    rect(ctx, X - ww * 0.5, Y, Math.max(1, Math.round(ww)), 1, "#ffffff", 0.9 * (1 - k));
  }
  glowPx(ctx, base.x, base.y - 4, 14, ARCANE[5], 0.5 * (1 - k));
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 10; i += 1) {
    const u = rand(S, i, 1800);
    const wp = { x: center.x + (rand(S, i, 1801) - 0.5) * half * 2.2, y: center.y + (rand(S, i, 1802) - 0.5) * 6, z: bot + (top - bot) * u };
    const p = projectWorld(project, wp);
    sparkle(ctx, p.x, p.y, 1, "#ffffff", ARCANE[6], 0.7 * (1 - k));
  }
}

/** The eruption flash: a white bloom just above the rift. */
function drawBurst(ctx, project, t, center) {
  const age = t - BURST;
  if (age < 0 || age > 0.2) return;
  const k = 1 - age / 0.2;
  const p = projectWorld(project, { x: center.x, y: center.y, z: 4 });
  glowPx(ctx, p.x, p.y, 16 + 12 * k, "#ffffff", 0.85 * k);
  glowPx(ctx, p.x, p.y - 10, 22 + 14 * k, ARCANE[5], 0.4 * k);
  px(ctx, p.x, p.y, "#ffffff", k);
  sparkle(ctx, p.x, p.y, 2 + Math.round(4 * k), "#ffffff", ARCANE[6], k);
}

/** The collapse pop: a white point that pops, a spark spray and drifting glints. */
function drawPop(ctx, project, t, center, seed) {
  const q = t - POP;
  if (q < -0.08 || q > 0.5) return;
  const S = sanitizeSeed(seed, defaultSeed);
  if (q >= 0) {
    const k = clamp(1 - q / 0.25);
    const p = projectWorld(project, { x: center.x, y: center.y, z: 2 });
    sparkle(ctx, p.x, p.y, Math.round((q < 0.08 ? 4 : 12) * (1 - clamp(q / 0.25))), "#ffffff", ARCANE[5], 0.7 * k);
    glowPx(ctx, p.x, p.y, 14, ARCANE[5], 0.5 * k);
    glowPx(ctx, p.x, p.y, 7, "#ffffff", 0.6 * k);
  }
  for (let i = 0; i < 14; i += 1) {
    const born = POP + rand(S, i, 1900) * 0.12;
    const age = t - born;
    if (age < 0 || age > 0.7) continue;
    const u = age / 0.7;
    const a = rand(S, i, 1901) * TAU;
    const sp = rand(S, i, 1902) * 40 + 12;
    const p = projectWorld(project, {
      x: center.x + Math.cos(a) * sp * u,
      y: center.y + Math.sin(a) * sp * 0.6 * u,
      z: 1 + rand(S, i, 1903) * 20 + 16 * u,
    });
    sparkle(ctx, p.x, p.y, u < 0.3 ? 2 : 1, u < 0.3 ? "#ffffff" : ARCANE[6], ARCANE[5], 1 - u);
  }
}

/** Sparks: world-space streaks that fall and die on the floor. */
function drawSparks(ctx, project, t, center, seed) {
  for (const spark of sparksOf(center, seed)) {
    const born = spark.body.born;
    const age = t - born;
    if (age < 0 || age > spark.life) continue;
    const k = 1 - age / spark.life;
    const pos = chunkAt(spark.body, t);
    if (pos.z > 0.3) {
      const prev = chunkAt(spark.body, t - 0.03);
      const p = projectWorld(project, pos);
      const q = projectWorld(project, prev);
      linePx(ctx, q.x, q.y, p.x, p.y, k > 0.5 ? "#ffffff" : ARCANE[5], k);
      px(ctx, p.x, p.y, "#ffffff", k);
      if (k > 0.4) glowPx(ctx, p.x, p.y, 3, ARCANE[5], 0.18 * k);
    } else {
      const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.4 });
      px(ctx, p.x, p.y, k > 0.4 ? ARCANE[6] : ARCANE[4], k);
    }
  }
}

/** Wisps: world-space comets with smoky tails that arc up and burst. */
function drawWisps(ctx, project, t, center, seed) {
  for (const w of wispsOf(center, seed)) {
    const age = t - BURST;
    if (age < 0) continue;
    if (age > w.life) {
      // the burst: a ring of sparks when the wisp pops
      const bt = t - w.endT;
      if (bt < 0 || bt > 0.3) continue;
      const pos = chunkAt(w.body, w.endT);
      const p = projectWorld(project, pos);
      const k = 1 - bt / 0.3;
      sparkle(ctx, p.x, p.y, 2 + Math.round(3 * k), "#ffffff", ARCANE[5], k);
      glowPx(ctx, p.x, p.y, 10, ARCANE[5], 0.4 * k);
      const S = sanitizeSeed(seed, defaultSeed);
      for (let j = 0; j < 6; j += 1) {
        const a = rand(S, w.i * 7 + j, 2000) * TAU;
        const sp = rand(S, w.i * 7 + j, 2001) * 30 + 6;
        const q = projectWorld(project, {
          x: pos.x + Math.cos(a) * sp * bt,
          y: pos.y + Math.sin(a) * sp * bt,
          z: Math.max(0.5, pos.z + 10 * bt - 60 * bt * bt),
        });
        px(ctx, q.x, q.y, k > 0.5 ? "#ffffff" : ARCANE[5], k);
      }
      continue;
    }
    const pos = chunkAt(w.body, t);
    // the tail: the last few positions on the closed-form path
    for (let j = 1; j <= 5; j += 1) {
      const prev = chunkAt(w.body, t - j * 0.028);
      const p = projectWorld(project, prev);
      const q = projectWorld(project, chunkAt(w.body, t - (j - 1) * 0.028));
      linePx(ctx, p.x, p.y, q.x, q.y, j < 2 ? "#ffffff" : j < 4 ? ARCANE[6] : ARCANE[4], (1 - j / 6) * 0.9);
    }
    const p = projectWorld(project, pos);
    px(ctx, p.x, p.y, "#ffffff", 1);
    glowPx(ctx, p.x, p.y, 8, ARCANE[5], 0.45);
  }
}

/** Violet smoke puffs (world z, rising and dispersing). */
function drawSmoke(ctx, project, t, center, seed) {
  for (const puff of smokeOf(center, seed)) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const world = {
      x: puff.x + puff.vx * age,
      y: puff.y + puff.vy * age,
      z: puff.z0 + puff.vz * age - 6 * age * age,
    };
    if (world.z < 0.2) continue;
    smokePuff(ctx, project, world, 1 - u, puff.size * (0.7 + u * 0.8), SMOKE_TINT, { aMul: 0.4, tint: SMOKE_TINT[puff.tint] });
  }
}

/** Rubble, split into ground-depth buckets so the host sorts it around the actor. */
function drawRocks(ctx, project, t, rocks, seed) {
  for (const rock of rocks) {
    if (t < rock.body.born) continue;
    const age = t - rock.body.born;
    debrisChunk(ctx, project, t, rock.body, {
      shape: "rock",
      size: rock.size,
      colors: STONE,
      spin: rock.spin,
      spinV: rock.spinV,
      seed,
      i: Math.round(rock.rest.x + rock.rest.y),
    });
    if (rock.body.zAt(t) === 0 && age < 1.2) {
      // a puff of dust where it hit
      const p = projectWorld(project, { x: rock.rest.x, y: rock.rest.y, z: 1 });
      px(ctx, p.x, p.y, BODY[3], 0.35 * (1 - age / 1.2));
    }
  }
}

/** The rift scar + twinkling specks that survive the pop (the one-shot tail). */
function drawTail(ctx, project, t, center, seed) {
  const scar = 1 - smooth(POP + 0.05, DURATION - 0.05, t);
  if (scar > 0.02) {
    groundDisc(ctx, project, center, RX * 0.95, {
      step: 4,
      alphaAt: (u) => 0.14 * scar * (1 - u),
      colorAt: () => VIOLET[1],
    });
  }
  for (const speck of specksOf(center, seed)) {
    const age = t - speck.born;
    if (age < 0 || age > speck.life) continue;
    const u = age / speck.life;
    const p = projectWorld(project, { x: speck.x, y: speck.y, z: 0.5 });
    px(ctx, p.x, p.y, speck.tint > 0.5 ? ARCANE[6] : ARCANE[4], (1 - u) * (0.6 + 0.4 * Math.sin(age * 40 + speck.tint * 6)));
  }
}

function rect(ctx, x, y, w, h, color, alpha) {
  if (!(w > 0) || !(h > 0) || alpha <= 0) return;
  style(ctx, color, alpha);
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

/** Depth buckets: split a body list into POCKETS ground-depth slices by its rest point. */
function partitionsOf(list, center) {
  const pockets = Array.from({ length: POCKETS }, () => []);
  for (const item of list) {
    const u = clamp((item.rest.y - center.y) / (RX * 2.2) + 0.5, 0, 1);
    const b = clamp(Math.floor(u * POCKETS), 0, POCKETS - 1);
    pockets[b].push(item);
  }
  return pockets.map((items, b) => ({
    b,
    items,
    groundPoint: { x: center.x, y: center.y - RX * 1.1 + ((b + 0.5) / POCKETS) * RX * 2.2 },
  }));
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const center = centerOf(options.resolveAnchor);
  const groundPoint = { x: center.x, y: center.y };
  const items = [];

  // ---- ground layer: the rift, the shock rings, the post-pop scar / tail ------------------------------
  if (time < POP) {
    items.push(groundItem("spawn-portal-rift", groundPoint, (ctx, project) => drawRift(ctx, project, time, center, seed)));
  }
  items.push(groundItem("spawn-portal-rings", groundPoint, (ctx, project) => drawRings(ctx, project, time, center)));
  if (time > POP) {
    items.push(groundItem("spawn-portal-scar", groundPoint, (ctx, project) => drawTail(ctx, project, time, center, seed)));
  }

  // ---- world layer: the monolith, the rift-light column, the flash / pop ------------------------------
  if (silhouetteZ(time) > 0.05) {
    items.push(worldItem("spawn-portal-emerge", groundPoint, (ctx, project) => drawSilhouette(ctx, project, time, center, seed)));
  }
  if (columnOfPortal(time)) {
    items.push(worldItem("spawn-portal-column", groundPoint, (ctx, project) => drawColumn(ctx, project, time, center, seed)));
  }
  if (time >= BURST && time < BURST + 0.2) {
    items.push(worldItem("spawn-portal-burst", { x: center.x, y: center.y }, (ctx, project) => drawBurst(ctx, project, time, center)));
  }
  if (time >= POP - 0.08) {
    items.push(worldItem("spawn-portal-pop", groundPoint, (ctx, project) => drawPop(ctx, project, time, center, seed)));
  }
  if (time >= BURST - 0.02 && time < 3.2) {
    items.push(worldItem("spawn-portal-smoke", groundPoint, (ctx, project) => drawSmoke(ctx, project, time, center, seed)));
  }
  if (time >= BURST) {
    items.push(worldItem("spawn-portal-wisps", groundPoint, (ctx, project) => drawWisps(ctx, project, time, center, seed)));
    items.push(worldItem("spawn-portal-sparks", groundPoint, (ctx, project) => drawSparks(ctx, project, time, center, seed)));
    const rocks = rocksOf(center, seed);
    for (const part of partitionsOf(rocks.all, center)) {
      if (!part.items.length) continue;
      items.push(
        worldItem(`spawn-portal-rocks-${part.b}`, part.groundPoint, (ctx, project) => drawRocks(ctx, project, time, part.items, seed)),
      );
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx spawn-portal, MIT) for the horizontal reference canvas. */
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
    belch: BELCH,
    burst: BURST,
    shut: SHUT,
    pop: POP,
    duration: DURATION,
    riftRadius: RX,
    stoneHeight: STONE_H,
    columnTop: COL_TOP,
    gravity: G,
    pockets: POCKETS,
  }),
  centerOf,
  riftRadiusAt,
  spinAt,
  lipAt,
  silhouetteZ,
  columnOfPortal,
  rocksOf,
  smokeOf,
  sparksOf,
  wispsOf,
  swirlOf,
  specksOf,
  ringEvents: RING_EVENTS,
});