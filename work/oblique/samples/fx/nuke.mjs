// Sample — pixelfx explosions/nuke, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/explosions/nuke.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the fire puffs are adapted from Sprite Fusion's explosion, MIT).
// Beats kept over the full 9 s one-shot: one blinding white frame, then a fireball lifts on a thin stem into a wide
// rolling cap that glows from inside; a white condensation skirt flashes over the cap and round the stem; a dust
// surge sweeps the floor out ahead of a bright shock ring; the cap cools from fire to smoke, frays at the rim and
// thins away over the residual fire and the scorch (~9 s one-shot).
//
// Oblique rebuild:
//   * the burst is committed to the target's `feet@0.07` ground point; the cap/stem/dust volumes are closed-form
//     functions of (time, seed, anchors) — the cap's roll, growth, cooling and fray are all analytic, so any seek
//     rebuilds the same cloud;
//   * every layer is mapped into the room the 320x180 stage actually leaves around that anchor (`stageRoomOf`
//     probes the host projection and remaps the cap radius / stem height / surge and shock radii), so the mushroom
//     is fully visible instead of rolling off the right edge like the 400x320 side-view original;
//   * the cap is a real 3D torus of lobes: each lobe sits at (azimuth, roll angle) with a world x/y/z, so the host's
//     projection gives the mushroom its depth and the host's depth sort keeps the near lobes in front;
//   * the ground shock ring, the dust surge, the scorch and the light pools are world-plane geometry projected by
//     the host; the air shock ring, the fireball and the fringe glows are camera-facing light at projected points;
//   * one-shot identity preserved: 9 s, empty at/after the duration, the last dust wisps keep the tail frame alive.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  disc,
  ease,
  fitPalette,
  fireGlow,
  flameTongue,
  flashBurst,
  glowPx,
  groundDisc,
  groundItem,
  groundLightPool,
  groundNovaBand,
  groundScorch,
  hotFirst,
  liveAge,
  mixHex,
  noiseFor,
  projectWorld,
  px,
  sanitizeSeed,
  screenItem,
  smooth,
  smokePuff,
  sparkStreak,
  style,
  tabulate,
  targetGround,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/explosions/nuke.js";

export const id = "nuke";
export const name = "核爆蘑菇云";
export const referenceEffectId = "pixelfx:explosions/nuke";
export const duration = 9;
export const loop = false;
export const defaultSeed = 5;
export const description =
  "目标地面的九秒分层大爆：白闪全屏 → 火球升起 + 地面冲击环与宽尘浪 → 蘑菇柱（细颈茎 + 翻滚帽，帽内仍在发光）→ 冷凝白裙闪、帽体由火转烟、边缘碎裂飘散 → 底部残余火与焦痕慢慢熄灭；半径按 320×180 画幅重映射。";

export const keyframes = Object.freeze([
  { t: 0.04, label: "全屏白闪" },
  { t: 0.2, label: "火球升起 / 地面冲击环" },
  { t: 1.0, label: "尘浪横扫 / 冷凝白裙" },
  { t: 2.2, label: "蘑菇帽成形（内发光）" },
  { t: 3.6, label: "柱体供给 / 帽体翻滚" },
  { t: 5.4, label: "帽体由火转烟" },
  { t: 7.2, label: "帽缘碎裂 / 残余火" },
  { t: 8.8, label: "余尘散尽（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream nuke.js) ---------------------------------------------------
const DURATION = 9;
const FLASH = 0.05; // the blinding frame (upstream FLASH)
const LIFT = 0.07; // the boom (upstream LIFT)
const HIT_T = LIFT; // the anchor query time
const SKIRT0 = 0.55; // the condensation skirt flashes (upstream SKIRT = [0.55, 1.75])
const SKIRT1 = 1.75;
const CAP_FADE = [5.8, 8.35]; // the cap thins away (upstream fade [6.0, 8.3] relative to LIFT)
const FEED_END = 4.9; // the stem stops being fed
const CAP_HEAT = 1.25; // the cap's starting heat (upstream heat)
const CAP_COOL = 0.42; // ...and its cooling rate
const BUCKETS = 7; // ground-depth buckets for the cap lobes / dust
const STAGE = Object.freeze({ width: 320, height: 180, margin: 4 });

// upstream nuke.js palettes (MIT): fire ramp + a grey-brown dust
const F = fitPalette(PAL.fire, 8);
const H = hotFirst(fitPalette(PAL.fire, 9));
const DUST = fitPalette([mixHex("#8a7466", "#ffffff", 0.22), "#8a7466", mixHex("#8a7466", "#3a3040", 0.35), mixHex("#8a7466", "#2a2330", 0.6), mixHex("#8a7466", "#1c1720", 0.8)], 5);
const CAP = fitPalette(["#a0918c", "#7c6f6e", "#5f5458", "#40373f", "#271f27"], 5);
const SOOT = PAL.soot;
const N = noiseFor(DURATION);

/** The committed burst site: the target's ground point when the bomb goes off. */
export function siteOf(options = {}) {
  return targetGround(options.resolveAnchor, HIT_T, { x: 82, y: -30, z: 0 });
}

/** The host projection's ground/height scales (probed through `project`, exactly like big-explosion). */
function projectionScales(project) {
  const origin = project({ x: 0, y: 0, z: 0 });
  return {
    xScale: Math.abs(project({ x: 1, y: 0, z: 0 }).x - origin.x) || 1,
    depthScale: Math.abs(project({ x: 0, y: 1, z: 0 }).y - origin.y) || 0.55,
    heightScale: Math.abs(project({ x: 0, y: 0, z: 1 }).y - origin.y) || 0.85,
  };
}

/**
 * The room the stage leaves around the committed anchor (world units), and the radii/height the mushroom is remapped
 * to so it never runs off the 320x180 design frame.
 */
export function stageRoomOf(site, project) {
  const { xScale, depthScale, heightScale } = projectionScales(project);
  const centre = project({ x: site.x, y: site.y, z: 0 });
  const room = {
    left: (centre.x - STAGE.margin) / xScale,
    right: (STAGE.width - 1 - STAGE.margin - centre.x) / xScale,
    up: (centre.y - STAGE.margin) / depthScale,
    down: (STAGE.height - 1 - STAGE.margin - centre.y) / depthScale,
  };
  const radius = Math.max(2, Math.min(room.left, room.right, room.up, room.down));
  const topRoom = Math.max(6, (centre.y - STAGE.margin) / heightScale);
  return {
    centre,
    world: { x: site.x, y: site.y },
    room,
    radius,
    // the cap's outer radius: as wide as upstream wants (34 world units) but inside the stage
    capRadius: Math.max(8, Math.min(34, radius * 0.86)),
    tube: Math.max(2, Math.min(12, radius * 0.22)),
    // the cap's centre height, the stem's height and the fireball's rise
    capZ: Math.max(24, Math.min(78, topRoom * 0.6)),
    stemH: Math.max(10, Math.min(56, topRoom * 0.4)),
    surgeRadius: Math.max(10, Math.min(96, radius * 0.92)),
    shockRadius: Math.max(12, Math.min(120, radius * 0.95)),
    poolRadius: Math.max(12, Math.min(120, radius * 1.4)),
  };
}

/** The cap's growth factor (upstream `g = 1 - exp(-u / grow)`). */
const capGrow = (a) => 1 - Math.exp(-Math.max(0, a) / 1.6);

/** The cap's centre height above the site (world units): a lift that eases out, then a slow drift up. */
export function capZAt(a, metrics) {
  const u = Math.max(0, a);
  return 6 + (metrics.capZ - 6) * (1 - Math.exp(-u / 1.7)) + u * 0.9;
}

/** The cap's roll angle (closed-form integral of the upstream spin: `spin * (0.12 + 0.88 e^{-t/tau})`). */
export function capRollAt(a) {
  const spin = 2.4;
  const tau = 2.4;
  const u = Math.max(0, a);
  return spin * (0.12 * u + 0.88 * tau * (1 - Math.exp(-u / tau)));
}

/**
 * The mushroom cap's lobes: a 44-lobe torus. Each lobe is described by its roll angle θ, azimuth φ, size and
 * jitter; its world position is a closed-form function of the cap age (upstream `Plume.lobesAt`).
 */
export function capLobesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 44, 100, (r, i) => ({
    i,
    th: TAU * ((i * 0.618034 + r.range(-0.08, 0.08)) % 1),
    ph: (TAU * (i + r.range(-0.35, 0.35))) / 44,
    j: r.range(-0.55, 0.12),
    s: r.range(6, 10.5),
    h: r.range(-0.22, 0.08),
    dx: r.range(-1, 1),
    dy: r.range(-1, 0.4),
    f: r.range(-0.9, 0.5),
    gv: r.range(0.55, 1.15),
  }));
}

/** One cap lobe's world position, radius, fire and fade at cap age `a` (closed form, no state). */
export function capLobeStateAt(lobe, a, metrics) {
  if (a < 0) return null;
  const fade = 1 - smooth(CAP_FADE[0] + lobe.f, CAP_FADE[1] + lobe.f * 0.5, a);
  if (fade <= 0) return null;
  const g = capGrow(a);
  const ring = metrics.capRadius * (0.18 + 0.82 * g);
  const tube = metrics.tube * (0.5 + 0.5 * g);
  const roll = capRollAt(a);
  const th = lobe.th - roll;
  const rho = ring + tube * (1 + lobe.j) * Math.cos(th);
  const up = Math.sin(th);
  const baseHeat = CAP_HEAT - CAP_COOL * a;
  const heat = baseHeat + lobe.h + 0.6 * Math.max(0, -up) * clamp(baseHeat + 0.6);
  const fire = clamp((heat - 0.2) / 0.75);
  return {
    x: metrics.world.x + rho * Math.cos(lobe.ph) + lobe.dx * 2,
    y: metrics.world.y + rho * Math.sin(lobe.ph) + lobe.dy * 2,
    z: Math.max(1, capZAt(a, metrics) - tube * up * 0.7),
    r: lobe.s * (0.5 + 0.5 * g) * (1 + 0.45 * clamp(1 - clamp(baseHeat, 0, 1))),
    fire,
    fade,
    heat,
    up,
  };
}

/** Sparks thrown out by the boom (upstream 90 P.SPARK). */
export function sparksOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 64, 200, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(90, 220);
    return {
      born: LIFT,
      life: r.range(0.3, 0.8),
      body: ballistic(LIFT, {
        x0: site.x + Math.cos(a) * 6,
        y0: site.y + Math.sin(a) * 6,
        z0: 8,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        vz: r.range(20, 90),
        g: 230,
      }),
    };
  });
}

/** Embers that arc out and land (upstream 50 P.EMBER). */
export function embersOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 40, 240, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(14, 90);
    return {
      born: LIFT,
      life: r.range(1.6, 3.4),
      body: ballistic(LIFT, {
        x0: site.x + Math.cos(a) * 10,
        y0: site.y + Math.sin(a) * 10,
        z0: 8,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        vz: r.range(30, 90),
        g: 180,
        bounce: 1,
        restitution: 0.3,
      }),
    };
  });
}

/** Grit thrown out low along the floor (upstream 40 P.GRIT). */
export function gritOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 36, 280, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(80, 200);
    return {
      life: r.range(1.2, 2.0),
      body: ballistic(LIFT, {
        x0: site.x + Math.cos(a) * 6,
        y0: site.y + Math.sin(a) * 6,
        z0: 1,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        vz: r.range(10, 50),
        g: 320,
      }),
      col: DUST[Math.floor(r.range(0, 3)) % 3],
      size: r.next() < 0.4 ? 2 : 1,
    };
  });
}

/** The base surge: low dust racing out along the floor in every direction (upstream the 120-lobe surge). */
export function surgeOf(site, metrics, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 68, 320, (r, i) => {
    const a = r.range(0, TAU);
    const slow = i >= 54;
    return {
      born: LIFT + r.range(0.05, 0.2),
      life: r.range(1.8, 3.2),
      a,
      share: slow ? r.range(0.45, 0.72) : r.range(0.78, 1),
      size: slow ? r.range(6, 9) : r.range(4, 7),
      d0: r.range(0, 8),
      rise: r.range(2, 9),
      tint: slow ? DUST[1] : DUST[2],
    };
  });
}

/** The thin stem feeding the cap: closed-form lobes rising from the floor to the cap. */
export function stemOf(site, metrics, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 26, 380, (r, i) => ({
    i,
    born: 0.22 + (i / 25) * 4.6 + r.range(0, 0.12),
    sway: r.range(0.6, 1.4),
    phase: r.range(0, TAU),
    size: r.range(4, 6.5),
    tint: i % 3 === 0 ? DUST[3] : CAP[3],
  }));
}

/** The condensation skirt: a white veil over the cap and a bell flaring round the stem (upstream `skirt`). */
export function skirtOf(metrics, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const veil = tabulate(S, 40, 420, (r) => {
    const ph = r.range(0, TAU);
    return { ph, w: r.range(0.9, 1.1), e: r.range(0.6, 1.3), s: r.range(3, 6), dx: r.range(-1, 1), dz: r.range(-1, 0.3) };
  });
  const bell = tabulate(S, 34, 460, (r) => ({
    ph: r.range(0, TAU),
    v: r.range(0, 1),
    w: r.range(0.88, 1.06),
    s: r.range(3, 6),
    e: r.range(0.6, 1.3),
  }));
  return { veil, bell, radius: metrics.capRadius };
}

/** Dust drawn in by the afterwinds (upstream `draft(... pull: 120)`): it drifts inward along the floor. */
export function afterwindOf(site, metrics, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 22, 520, (r) => {
    const side = r.next() < 0.5 ? -1 : 1;
    return {
      born: r.range(0.9, 4.4),
      life: r.range(1.2, 1.9),
      a: side > 0 ? r.range(-0.5, 0.5) : Math.PI + r.range(-0.5, 0.5),
      d0: r.range(metrics.surgeRadius * 0.6, metrics.surgeRadius),
      sp: r.range(20, 46),
      size: r.range(5, 8),
      rise: r.range(2, 8),
    };
  });
}

/** Dust carried up the stem by the draft (upstream `draft`): it hugs the axis and climbs. */
export function draftOf(site, metrics, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 18, 560, (r) => ({
    born: r.range(0.4, 4.3),
    life: r.range(1.4, 2.4),
    dx: r.range(-6, 6),
    dy: r.range(-6, 6),
    rise: r.range(0.5, 1),
    size: r.range(4, 7),
  }));
}

/** The last dust wisps: they keep the one-shot's tail frame alive after the cap has gone. */
export function lateWispsOf(site, metrics, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 20, 620, (r, i) => {
    const a = r.range(0, TAU);
    const d = r.range(4, metrics.capRadius * 1.1);
    const born = r.range(6.6, 8.3);
    return {
      born,
      life: i % 3 === 0 ? DURATION - born : r.range(0.4, 0.9),
      x: site.x + Math.cos(a) * d,
      y: site.y + Math.sin(a) * d,
      z: r.range(4, metrics.capZ * 0.8),
      vx: r.range(1, 5),
      vz: r.range(1, 5),
      size: r.range(2.5, 5),
    };
  });
}

// ---- drawing ----------------------------------------------------------------------------------------

/** The blinding frame: a white wash over the whole design canvas, fading out within ~0.16 s. */
function drawWhiteout(ctx, t) {
  const k = Math.max(0, Math.exp(-(t - FLASH) / 0.13));
  if (k < 0.02) return;
  const alpha = Math.min(1, 0.95 * k + (t < FLASH ? 0.6 : 0));
  const W = STAGE.width;
  const Hh = STAGE.height;
  // horizontal bands: the whole canvas is washed white but the flash fades away from its centre
  const bands = 12;
  for (let i = 0; i < bands; i += 1) {
    const y = Math.round((i * Hh) / bands);
    const y1 = Math.round(((i + 1) * Hh) / bands);
    const d = Math.abs(i + 0.5 - bands / 2) / (bands / 2);
    const a = alpha * (1 - smooth(0.35, 1, d));
    if (a <= 0.03) continue;
    style(ctx, "#ffffff", a);
    ctx.fillRect(0, y, W, y1 - y);
  }
  // the hot core of the flash
  const core = Math.max(2, Math.round(90 * k));
  disc(ctx, Math.round(W / 2), Math.round(Hh * 0.42), core, "#ffffff", Math.min(1, alpha));
}

/** The fireball out of the white: a crisp white-hot sphere cooling into fire (upstream `f = (t - FLASH) / 0.13`). */
function drawFireball(ctx, project, t, site, metrics) {
  const f = (t - FLASH) / 0.13;
  if (f < 0 || f >= 1) return;
  const z = Math.max(4, capZAt(t - LIFT, metrics) * 0.35);
  const p = projectWorld(project, { x: site.x, y: site.y, z });
  const r = 12 + 6 * f;
  flashBurst(ctx, project, { x: site.x, y: site.y, z }, r, H, { alpha: 1 - f * 0.6, white: f < 0.5 ? 1 : 0.6 });
  px(ctx, p.x, p.y, "#ffffff", 1);
  glowPx(ctx, p.x, p.y, 30 * (1 - f), H[2], 0.5 * (1 - f));
}

/** The air shock ring racing out from the fireball (upstream `u = (t - FLASH) / 0.7`). */
function drawShockAir(ctx, project, t, site, metrics) {
  const u = (t - FLASH) / 0.7;
  if (u < 0 || u >= 1) return;
  const r = 16 + metrics.shockRadius * 1.4 * ease.outCubic(u);
  const p = projectWorld(project, { x: site.x, y: site.y, z: Math.max(4, capZAt(t - LIFT, metrics) * 0.35) });
  const ring = Math.max(1, Math.round(2.5 * (1 - u)));
  // the ring is cut off by the floor, like the side-view original
  for (let i = 0; i < Math.max(24, Math.ceil(r * 1.4)); i += 1) {
    const a = (i / Math.max(24, Math.ceil(r * 1.4))) * TAU;
    const y = p.y + Math.sin(a) * r;
    if (y > 112 + 34) continue;
    const x = p.x + Math.cos(a) * r;
    style(ctx, u < 0.3 ? "#ffffff" : H[1], 1.1 - u);
    ctx.fillRect(Math.round(x), Math.round(y), ring, 1);
  }
  glowPx(ctx, p.x, p.y, 6 + r * 0.3, H[2], 0.2 * (1 - u));
}

/** A cap lobe: a cel-shaded smoke ball with the fire still burning in its heart (upstream `lobe`). */
function drawCapLobe(ctx, x, y, r, fire, fade, back) {
  if (r < 1 || fade <= 0.02) return;
  const X = Math.round(x);
  const Y = Math.round(y);
  const smokeShift = back ? 1 : 0;
  const D = (i) => CAP[clamp(i + smokeShift, 0, CAP.length - 1)];
  if (fire > 0.35) {
    // a hot heart: the fire shows through the smoke, brighter toward the middle
    const fr = r * (0.35 + 0.3 * clamp(fire));
    disc(ctx, X, Y, fr, H[clamp(Math.round(6 - fire * 4), 2, 7)], fade * 0.85);
    disc(ctx, X - fr * 0.15, Y - fr * 0.2, fr * 0.6, H[clamp(Math.round(7 - fire * 4), 3, 8)], fade * 0.9);
    glowPx(ctx, X, Y, r * 1.4, H[3], 0.12 * fire * fade);
  }
  disc(ctx, X, Y, r, D(4), fade * 0.5);
  disc(ctx, X - r * 0.1, Y - r * 0.12, r * 0.84, D(3), fade * 0.72);
  disc(ctx, X - r * 0.26, Y - r * 0.34, r * 0.52, D(1 + (fire > 0.2 ? 1 : 0)), fade * 0.8);
  disc(ctx, X + r * 0.22, Y + r * 0.3, r * 0.4, CAP[4], fade * 0.45);
}

/** The mushroom cap: the torus of lobes sorted far-to-near so the near rim draws last. */
function drawCap(ctx, project, t, site, metrics, seed) {
  const a = t - LIFT;
  if (a < 0) return;
  const lobes = capLobesOf(seed);
  const live = [];
  for (const lobe of lobes) {
    const state = capLobeStateAt(lobe, a, metrics);
    if (!state) continue;
    live.push({ lobe, state });
  }
  if (!live.length) return;
  live.sort((p, q) => p.state.y - q.state.y);
  for (const { state } of live) {
    const p = projectWorld(project, { x: state.x, y: state.y, z: state.z });
    drawCapLobe(ctx, p.x, p.y, state.r, state.fire, state.fade, state.y > site.y);
  }
  // the dark hollow under the cap where the stem goes in
  const y0 = projectWorld(project, { x: site.x, y: site.y, z: capZAt(a, metrics) - metrics.tube * 1.1 });
  const gone = smooth(CAP_FADE[0], CAP_FADE[1] - 0.6, a);
  if (gone < 1) {
    for (let i = 0; i < 12; i += 1) {
      const ang = (i / 12) * TAU;
      const rPix = metrics.capRadius * 0.55 * (1 - gone * 0.4);
      style(ctx, CAP[4], 0.5 * (1 - gone));
      ctx.fillRect(Math.round(y0.x + Math.cos(ang) * rPix), Math.round(y0.y + Math.sin(ang) * rPix * 0.3), 1, 1);
    }
  }
}

/** The thin stem between the floor and the cap (upstream `Column`). */
function drawStem(ctx, project, t, site, metrics, seed) {
  const a = t - LIFT;
  const capTop = capZAt(a, metrics);
  for (const lobe of stemOf(site, metrics, seed)) {
    const age = t - lobe.born;
    if (age < 0) continue;
    if (t > FEED_END + 1.2) continue;
    const z = Math.min(capTop * 0.9, age * (metrics.stemH / 0.55));
    const u = clamp(z / Math.max(10, capTop));
    const foot = Math.pow(1 - u, 4);
    const r = lobe.size * (0.75 + 0.5 * foot + 0.35 * u);
    const alpha = Math.min(1, age * 6) * (1 - smooth(CAP_FADE[0] - 0.6, CAP_FADE[1] - 1.2, a)) * (t > FEED_END ? Math.max(0, 1 - smooth(FEED_END, FEED_END + 1.2, t)) : 1);
    if (alpha <= 0.02) continue;
    const x = site.x + Math.sin(age * 1.7 + lobe.phase) * 2.4 * u * lobe.sway;
    const y = site.y + Math.sin(age * 1.1 + lobe.phase * 1.7) * 1.4 * u * lobe.sway;
    const p = projectWorld(project, { x, y, z });
    const back = y > site.y;
    drawCapLobe(ctx, p.x, p.y, r, 0, alpha * 0.9, back);
  }
}

/** The white condensation skirt: a veil over the cap and a bell flaring round the stem (upstream `skirtDraw`). */
function drawSkirt(ctx, project, t, site, metrics, seed) {
  const u = (t - SKIRT0) / (SKIRT1 - SKIRT0);
  if (u <= 0 || u >= 1) return;
  const skirt = skirtOf(metrics, seed);
  const a = Math.min(1, u / 0.06) * Math.pow(1 - u, 1.5) * 0.6;
  const capR = (metrics.capRadius + metrics.tube) * 1.05;
  const capZ = capZAt(t - LIFT, metrics);
  const bellTop = capZ * 0.55;
  for (const q of skirt.veil) {
    const ev = u * u * q.e;
    const rw = capR * q.w * (1 + ev * 0.2);
    const p = projectWorld(project, {
      x: site.x - Math.cos(q.ph) * rw,
      y: site.y + Math.sin(q.ph) * rw,
      z: capZ + Math.sin(q.ph) * metrics.tube * 0.4 + q.dz * ev * 5,
    });
    disc(ctx, p.x, p.y, q.s * (1 - 0.5 * u), "#ffffff", a * 0.34);
  }
  for (const q of skirt.bell) {
    const rw = (capR * 0.72 + (metrics.capRadius * 0.25 - capR * 0.72) * Math.pow(q.v, 0.6)) * q.w;
    const ev = u * u * q.e;
    const p = projectWorld(project, {
      x: site.x + Math.cos(q.ph) * rw * (1 + ev * 0.25),
      y: site.y + Math.sin(q.ph) * rw * (1 + ev * 0.25),
      z: bellTop + (capZ - bellTop) * (1 - q.v) * 0.5,
    });
    disc(ctx, p.x, p.y, q.s * (1 - 0.55 * u), "#ffffff", a * 0.42 * (1 - q.v * 0.3));
  }
  // the bell's crisp lower edge, dithering away as it evaporates
  if (u < 0.7) {
    const k = 1 - u / 0.7;
    for (let i = 0; i < 36; i += 1) {
      const ang = (i / 36) * TAU;
      const p = projectWorld(project, {
        x: site.x + Math.cos(ang) * metrics.capRadius * 0.3 * (1 + u * 0.6),
        y: site.y + Math.sin(ang) * metrics.capRadius * 0.3 * (1 + u * 0.6),
        z: bellTop,
      });
      px(ctx, p.x, p.y, "#ffffff", k * 0.8);
    }
  }
}

/** The base surge: the ground dust wash + its low puffs + the bright ground shock ring. */
function drawSurge(ctx, project, t, site, metrics, seed) {
  const age = t - LIFT;
  if (age < 0) return;
  const k = clamp(age / 0.8);
  // the bright ring racing out along the floor ahead of the dust
  if (k > 0 && k < 1) {
    const r = metrics.shockRadius * ease.outCubic(k);
    if (r > 1) {
      groundNovaBand(ctx, project, site, {
        radius: r,
        thickness: Math.max(1.5, 5 * (1 - k)),
        alpha: 1.15 - k,
        hot: false,
        layers: [
          { inset: 0, color: F[7], alpha: 0.9 * (1.15 - k) },
          { inset: 2, color: H[1], alpha: 0.8 * (1.15 - k) },
          { inset: 4, color: DUST[0], alpha: 0.7 * (1.15 - k) },
          { inset: 6, color: DUST[2], alpha: 0.5 * (1.15 - k) },
        ],
        segments: Math.max(40, Math.ceil(r * 1.5)),
      });
    }
  }
  // the dust wash rolling out (a projected disc whose radius eases to the remapped surge radius)
  const grow = ease.outCubic(clamp(age / 1.3));
  const fade = 1 - smooth(DURATION - 2.6, DURATION - 0.5, t);
  groundDisc(ctx, project, site, Math.max(2, metrics.surgeRadius * grow), {
    step: 3,
    alphaAt: (u, wx, wy) => {
      const n = randNoise(wx, wy, t);
      return 0.3 * (1 - u) * (1 - u) * fade * (0.55 + 0.6 * n);
    },
    colorAt: (u, wx, wy) => (randNoise(wx, wy, t) < 0.45 ? DUST[2] : DUST[1]),
  });
  // the low puffs of the surge
  for (const puff of surgeOf(site, metrics, seed)) {
    const pa = t - puff.born;
    if (pa < 0 || pa > puff.life) continue;
    const u = pa / puff.life;
    // the puff races out to its own share of the remapped surge radius, then stops and fades
    const d = puff.d0 + (metrics.surgeRadius * puff.share - puff.d0) * ease.outCubic(clamp(pa / (puff.life * 0.7)));
    smokePuff(
      ctx,
      project,
      { x: site.x + Math.cos(puff.a) * d, y: site.y + Math.sin(puff.a) * d, z: Math.max(1, 1 + puff.rise * ease.outQuad(clamp(pa / puff.life))) },
      1 - u,
      puff.size * (0.7 + u),
      DUST,
      { aMul: 0.6, tint: puff.tint },
    );
  }
}

/** Cheap deterministic value noise for the dust wash's patches (a pure function of the world cell and time). */
function randNoise(wx, wy, t) {
  const a = Math.sin(wx * 0.41 + wy * 0.73 + Math.floor(t * 3) * 0.37) * 0.5 + 0.5;
  return a;
}

/** Sparks, embers, grit and the residual fire at the base. */
function drawDebris(ctx, project, t, site, seed) {
  for (const spark of sparksOf(site, seed)) {
    const age = liveAge(t, spark.born, spark.life);
    if (age === null) continue;
    const k = 1 - age / spark.life;
    const pos = spark.body.groundAt(t);
    const z = spark.body.zAt(t);
    const prev = spark.body.prevAt(t, 0.03);
    if (z > 0.4) sparkStreak(ctx, project, { x: pos.x, y: pos.y, z }, prev, k, [H[0], H[1], H[4], H[3]]);
  }
  for (const ember of embersOf(site, seed)) {
    const age = liveAge(t, ember.born, ember.life);
    if (age === null) continue;
    const u = age / ember.life;
    const pos = ember.body.groundAt(t);
    const z = ember.body.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.3, z) });
    if (Math.sin(t * 21 + ember.born * 40) > -0.3) {
      px(ctx, p.x, p.y, u < 0.4 ? H[2] : H[4], Math.min(1, 1 - (u - 0.15) * 0.7));
      if (z < 0.5 && u < 0.6) px(ctx, p.x + 1, p.y, H[5], 0.5);
    }
  }
  for (const g of gritOf(site, seed)) {
    const age = liveAge(t, g.body.born, g.life);
    if (age === null) continue;
    const k = 1 - age / g.life;
    const pos = g.body.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.2, g.body.zAt(t)) });
    style(ctx, g.col, k);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), g.size, 1);
  }
}

/** The residual fire at the base, dying out over the second half of the shot. */
function drawResidualFire(ctx, project, t, site, seed) {
  if (t < 0.5 || t > 6.6) return;
  const k = 1 - smooth(1.6, 6.6, t);
  if (k <= 0.02) return;
  for (let i = 0; i < 4; i += 1) {
    const a = i * 1.9 + 0.7;
    flameTongue(ctx, project, {
      site: { x: site.x + Math.cos(a) * (3 + i * 2), y: site.y + Math.sin(a) * (2 + i) },
      h: (3 + 9 * k) * (0.7 + 0.3 * Math.sin(t * 8 + i)),
      w: 1.6 + 2.2 * k,
      N,
      t,
      seed,
      i,
      H,
      layers: [
        [1, 1, 8],
        [0.7, 0.8, 7],
        [0.42, 0.55, 5],
      ],
    });
  }
  const p = projectWorld(project, { x: site.x, y: site.y, z: 1 });
  glowPx(ctx, p.x, p.y, 10 + 14 * k, fireGlow(H), 0.24 * k);
}

/** Dust drawn in by the afterwinds and carried up the stem (upstream `draft`). */
function drawDraft(ctx, project, t, site, metrics, seed) {
  const capTop = capZAt(t - LIFT, metrics);
  for (const puff of afterwindOf(site, metrics, seed)) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const d = puff.d0 - puff.sp * u;
    if (d < 2) continue;
    smokePuff(
      ctx,
      project,
      { x: site.x + Math.cos(puff.a) * d, y: site.y + Math.sin(puff.a) * d, z: 1 + puff.rise * u },
      1 - u,
      puff.size,
      DUST,
      { aMul: 0.35, tint: DUST[1] },
    );
  }
  for (const puff of draftOf(site, metrics, seed)) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const z = 2 + (capTop - 2) * ease.outCubic(clamp((age / puff.life) * 1.4)) * puff.rise;
    smokePuff(
      ctx,
      project,
      { x: site.x + puff.dx * (1 - u), y: site.y + puff.dy * (1 - u), z: Math.min(capTop, z) },
      1 - u,
      puff.size * (0.8 + u * 0.7),
      DUST,
      { aMul: 0.4, tint: DUST[2] },
    );
  }
  for (const wisp of lateWispsOf(site, metrics, seed)) {
    const age = t - wisp.born;
    if (age < 0 || age > wisp.life) continue;
    const k = 1 - age / wisp.life;
    smokePuff(
      ctx,
      project,
      { x: wisp.x + wisp.vx * age, y: wisp.y, z: Math.max(1, wisp.z + wisp.vz * age - 1.5 * age * age) },
      k,
      wisp.size * (0.7 + age * 0.5),
      DUST,
      { aMul: 0.35, tint: DUST[1] },
    );
  }
}

/** The scorch + the long-lived warm light under the fireball (upstream `pool` + the burn). */
function drawScorch(ctx, project, t, site, seed, metrics) {
  const age = t - LIFT;
  if (age < 0) return;
  const fade = Math.max(0.06, 1 - smooth(DURATION - 2.4, DURATION - 0.1, t));
  groundScorch(ctx, project, site, Math.min(34, 20 + metrics.capRadius * 0.3), {
    t,
    t0: LIFT,
    seed,
    alpha: 0.9,
    fade,
    ramp: SOOT,
    emberRamp: H,
    embers: 1,
    hotLife: 2.2,
  });
  const hot = collapseLight(t);
  if (hot > 0.01) groundLightPool(ctx, project, site, metrics.poolRadius * 0.6, F[3], 0.32 * hot);
}

/** The warm light at the base while the cap is still burning (upstream `pool(0, 1, 140, 16, F[3], 0.3 * hot)`). */
export const collapseLight = (t) => clamp((CAP_HEAT - CAP_COOL * Math.max(0, t - LIFT)) / CAP_HEAT);

/** The ground flash of the boom: the floor lights up white-hot for a moment. */
function drawGroundFlash(ctx, project, t, site) {
  if (t >= 0.22) return;
  const k = 1 - t / 0.22;
  groundDisc(ctx, project, site, 14 + 30 * (1 - k), {
    step: 2,
    alphaAt: (u) => k * (1 - u) * 0.9,
    colorAt: (u) => (u < 0.4 ? "#ffffff" : u < 0.75 ? H[1] : H[3]),
  });
  glowPx(ctx, projectWorld(project, { x: site.x, y: site.y, z: 1 }).x, projectWorld(project, { x: site.x, y: site.y, z: 1 }).y, 34 * k + 8, fireGlow(H), 0.6 * k);
}

// ---- sample contract --------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = siteOf(options);
  const groundPoint = { x: site.x, y: site.y };
  const items = [];

  // The stage-remapped metrics need the host projection: defer to the first draw call (the same projection is passed
  // to every item), and cache it per frame inside the item closures.
  let metrics = null;
  const metricsOf = (project) => {
    if (!metrics) metrics = stageRoomOf(site, project);
    return metrics;
  };

  // ---- screen layer: the blinding frame ----------------------------------------------------------
  if (time < 0.3) items.push(screenItem("nuke-whiteout", (ctx) => drawWhiteout(ctx, time)));

  // ---- ground layer: the boom flash, shock ring + surge, scorch/light ----------------------------
  items.push(
    groundItem("nuke-ground", groundPoint, (ctx, project) => {
      const m = metricsOf(project);
      drawGroundFlash(ctx, project, time, site);
      drawSurge(ctx, project, time, site, m, seed);
      drawScorch(ctx, project, time, site, seed, m);
    }),
  );

  // ---- world layer: fireball + air shock, cap/stem/skirt, debris, draft ---------------------------
  if (time >= FLASH && time < FLASH + 0.5) {
    items.push(worldItem("nuke-air", groundPoint, (ctx, project) => {
      const m = metricsOf(project);
      drawFireball(ctx, project, time, site, m);
      drawShockAir(ctx, project, time, site, m);
    }));
  }
  if (time >= LIFT) {
    items.push(worldItem("nuke-column", groundPoint, (ctx, project) => {
      const m = metricsOf(project);
      drawStem(ctx, project, time, site, m, seed);
      drawCap(ctx, project, time, site, m, seed);
    }));
    items.push(worldItem("nuke-skirt", groundPoint, (ctx, project) => {
      const m = metricsOf(project);
      drawSkirt(ctx, project, time, site, m, seed);
    }));
    items.push(worldItem("nuke-debris", groundPoint, (ctx, project) => drawDebris(ctx, project, time, site, seed)));
    items.push(worldItem("nuke-draft", groundPoint, (ctx, project) => {
      const m = metricsOf(project);
      drawDraft(ctx, project, time, site, m, seed);
    }));
  }
  if (time >= 0.5) {
    items.push(worldItem("nuke-residual", groundPoint, (ctx, project) => drawResidualFire(ctx, project, time, site, seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx explosions/nuke, MIT) for the horizontal reference canvas. */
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
    hitTime: HIT_T,
    flash: FLASH,
    lift: LIFT,
    skirt0: SKIRT0,
    skirt1: SKIRT1,
    capFade0: CAP_FADE[0],
    capFade1: CAP_FADE[1],
    feedEnd: FEED_END,
    capHeat: CAP_HEAT,
    capCool: CAP_COOL,
    buckets: BUCKETS,
    duration: DURATION,
    stage: STAGE,
  }),
  siteOf,
  stageRoomOf,
  capZAt,
  capRollAt,
  capLobesOf,
  capLobeStateAt,
  sparksOf,
  embersOf,
  gritOf,
  surgeOf,
  stemOf,
  skirtOf,
  afterwindOf,
  draftOf,
  lateWispsOf,
  collapseLight,
  palette: F,
});