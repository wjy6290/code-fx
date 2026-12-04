// Sample — pixelfx scifi/emp-blast, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/scifi/emp-blast.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a disc charge ticks and swells just off the floor, pops
// white (a fast ring races out ahead of it) and a bubble of rolling scanlines swells out with arcs crawling its skin;
// it strobes, tears sideways, and at 1.58 s shorts out into falling dead pixels, a last crackle and smoke.
//
// Oblique rebuild:
//   * the emitter is the caster's `feet@0` ground anchor: the charge mote hovers above it, the pop ring is a real
//     world-plane annulus and the bubble is a world-space hemisphere (rows of constant z, each a projected world
//     ring) centred on that committed point;
//   * the near half of the bubble is drawn on the caster's `+1` layer (covers the sprite) and the far half on the
//     `-1` layer (behind the sprite), so the character reads as standing inside the expanding burst;
//   * the discharges that crackle out of the pop are short world-space arcs with a real z; after the break the skin
//     bursts into closed-form ballistic dead pixels that fall with a real height and land exactly on the floor
//     (`debug.deadPixelsOf(...).zAt/landT`);
//   * no terrain deformation at all: the floor only receives light (charge disc, pop flash, EMP ring, glitch bands);
//     there are no cracks, dents, craters or debris chunks, which the suite asserts on the frame's item ids;
//   * one-shot identity preserved: 3.2 s, empty at/after the duration, the dead-charge residue still glitches on the
//     last frame.

import {
  TAU,
  ballistic,
  clamp,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundNovaBand,
  groundRing,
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
import * as original from "../vendor/pixelfx/src/fx/scifi/emp-blast.js";

export const id = "emp-blast";
export const name = "电磁脉冲";
export const referenceEffectId = "pixelfx:scifi/emp-blast";
export const duration = 3.2;
export const loop = false;
export const defaultSeed = 33;
export const description =
  "施法者脚点上方蓄能盘闪烁、裂纹电弧外放 → 0.42s 白爆：地面冲击环先行、球形扫描线护罩膨胀并在角色前后分层 → 护罩表面爬行电弧、横向撕裂/故障带 → 1.25s 起频闪、1.58s 崩解成下坠死像素与短弧、余电滋滋作响 → 3.2s 清尾（全程不形变地形）。";

export const keyframes = Object.freeze([
  { t: 0.1, label: "蓄能盘点亮 / 电弧外放" },
  { t: 0.3, label: "蓄能加速 / 地面光晕" },
  { t: 0.42, label: "白爆 + 冲击环" },
  { t: 0.74, label: "护罩膨胀到最大 / 扫描线滚动" },
  { t: 1.25, label: "开始频闪 / 横向撕裂" },
  { t: 1.58, label: "崩解：死像素下坠 / 短弧" },
  { t: 2.4, label: "余电滋滋" },
  { t: 3.1, label: "故障残光（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream emp-blast.js) ------------------------------------------
const DURATION = 3.2;
const POP = 0.42; // the charge pops
const GROW = 0.32; // the bubble reaches full radius in this time
const STROBE = 1.25; // it starts cutting out
const BREAK = 1.58; // it shorts out
const RM = 56; // bubble radius (world units; upstream options.radius = 56)
const MOTE_Z = 7; // the charge mote hovers above the emitter (upstream y = -7 px)

const EMP_PAL = ["#0d0820", "#1c1658", "#2d2aa0", "#3f55e8", "#5a8eff", "#9cc4ff", "#dceaff", "#ffffff"];
const C = fitPalette(EMP_PAL, 8);
const FRINGE = "#ff5ad8";
const G = 120; // world units / s^2 for the dead-pixel fall

/** The emitter: the caster's feet when the cast began (a committed world point). */
export function centerOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

const outExpo = (a) => (a >= 1 ? 1 : 1 - Math.pow(2, -10 * a));

/** Bubble radius (world units) at effect-local time t (upstream `radius`). */
export function radiusAt(t) {
  if (t < POP) return 0;
  const a = clamp((t - POP) / GROW);
  return RM * (0.12 + 0.88 * outExpo(a)) * (1 + 0.04 * clamp((t - POP - GROW) / 0.8));
}

/** Which 30 Hz frames the failing bubble cuts out on (upstream `off`). */
export function strobeOff(t, seed = defaultSeed) {
  if (!(t > STROBE && t < BREAK)) return false;
  const S = sanitizeSeed(seed, defaultSeed);
  return rand(S, Math.floor(t * 30)) < 0.2 + 0.5 * ((t - STROBE) / (BREAK - STROBE));
}

/** The short arcs crawling over the bubble's skin: fixed world directions, alive from their birth. */
export function arcsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 14, 500, (r, i) => {
    const lat0 = r.range(0.08, 1.25);
    const lon0 = r.range(0.15, Math.PI - 0.15);
    const dlon = r.sign() * r.range(0.25, 0.6);
    const lat1 = clamp(lat0 + r.range(-0.25, 0.25), 0.05, 1.45);
    const lon1 = lon0 + dlon;
    return {
      i,
      born: POP + 0.08 + (i / 14) * (BREAK - POP - 0.2),
      life: r.range(0.05, 0.1),
      // unit sphere directions; the radius is applied at draw time so the arc rides the swelling bubble
      from: { x: Math.cos(lat0) * Math.sin(lon0), y: Math.cos(lat0) * Math.cos(lon0), z: Math.sin(lat0) },
      to: { x: Math.cos(lat1) * Math.sin(lon1), y: Math.cos(lat1) * Math.cos(lon1), z: Math.sin(lat1) },
    };
  });
}

/** Dead pixels burst out of the failing skin: closed-form ballistic bodies with a real height and a floor landing. */
export function deadPixelsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 54, 700, (r, i) => {
    const lat = r.range(0.12, 1.25);
    const lon = r.range(0.05, Math.PI - 0.05);
    const dir = { x: Math.cos(lat) * Math.sin(lon), y: Math.cos(lat) * Math.cos(lon), z: Math.sin(lat) };
    const born = BREAK + r.range(0, 0.1);
    const body = ballistic(born, {
      x0: dir.x * RM * r.range(0.75, 1),
      y0: dir.y * RM * r.range(0.75, 1),
      z0: Math.max(1, dir.z * RM * r.range(0.75, 1)),
      vx: dir.x * r.range(6, 26),
      vy: dir.y * r.range(6, 26),
      vz: r.range(-2, 16),
      g: G,
    });
    return {
      i,
      born,
      dir,
      body,
      life: r.range(0.5, 1.1),
      landT: body.landT,
      size: r.chance(0.3) ? 2 : 1,
      color: r.chance(0.45) ? "#ffffff" : r.chance(0.5) ? C[6] : C[4],
      phase: r.range(0, 9),
    };
  });
}

/** The break smoke. */
export function breakSmokeOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 8, 900, (r, i) => ({
    i,
    born: BREAK + r.range(0, 0.08),
    life: r.range(0.7, 1.2),
    x: r.range(-3, 3),
    y: r.range(-2, 4),
    z0: r.range(2, 8),
    rise: r.range(8, 20),
    size: r.range(2.5, 4.2),
  }));
}

// ---- drawing -----------------------------------------------------------------------------------

/** Screen-space jagged arc between two projected points (halo + core). */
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

/** The emitter mote: a swelling, blinking point of light with arcs spitting off it (world layer). */
function drawChargeMote(ctx, project, t, center, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const k = clamp(t / POP);
  const mote = { x: center.x, y: center.y, z: MOTE_Z };
  const p = projectWorld(project, mote);
  const frame = Math.floor(t * 30);
  const tick = Math.sin(TAU * (2 * t + 10 * t * t)) > 0;
  const r = 1 + 3.2 * k * k;
  for (let dy = -Math.round(r + 1); dy <= Math.round(r + 1); dy += 1) {
    const w = Math.floor(Math.sqrt(Math.max(0, (r + 1) * (r + 1) - dy * dy)));
    style(ctx, dy < 0 ? C[6] : C[4], 0.9);
    ctx.fillRect(Math.round(p.x) - w, Math.round(p.y) + dy, w * 2 + 1, 1);
  }
  for (let dy = -Math.round(r); dy <= Math.round(r); dy += 1) {
    const w = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    style(ctx, tick ? "#ffffff" : C[6], 0.95);
    ctx.fillRect(Math.round(p.x) - w, Math.round(p.y) + dy, w * 2 + 1, 1);
  }
  glowPx(ctx, p.x, p.y, 8 + 16 * k, C[4], 0.4 + 0.5 * k * (tick ? 1 : 0.6));
  // arcs spitting off the mote (screen-facing, anchored at the projected world point)
  const n = 1 + Math.floor(k * 3);
  for (let i = 0; i < n; i += 1) {
    const r0 = makeR(S, i, 100 + frame);
    const a = r0.range(0, TAU);
    const l = r + 2 + r0.range(2, 6) * k;
    crackle(ctx, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, p.x + Math.cos(a) * l, p.y + Math.sin(a) * l, C[5], 0.7, S, 120 + i * 13, frame, 0.4);
  }
}

/** The emitter's floor ring: ticks and a slow pulse under the charge (ground layer). */
function drawChargeGround(ctx, project, t, center) {
  const k = clamp(t / POP);
  groundRing(ctx, project, center, { radius: 6 + 6 * k, color: k > 0.6 ? C[6] : C[4], alpha: 0.25 + 0.4 * k, segments: 30 });
}

/** The pop: white disc at the mote, the forward ground ring, a burst star of short world arcs. */
function drawPop(ctx, project, t, center, seed) {
  const age = t - POP;
  if (age < 0 || age > 0.4) return;
  const k = 1 - age / 0.4;
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, { x: center.x, y: center.y, z: MOTE_Z });
  // white disc + a ring racing out ahead of the bubble
  if (age < 0.06) {
    const q = age / 0.06;
    const rr = Math.max(1, 12 * (1 - q) + 3);
    for (let dy = -Math.round(rr); dy <= Math.round(rr); dy += 1) {
      const w = Math.floor(Math.sqrt(Math.max(0, rr * rr - dy * dy)));
      style(ctx, q < 0.5 ? "#ffffff" : C[6], 1);
      ctx.fillRect(Math.round(p.x) - w, Math.round(p.y) + dy, w * 2 + 1, 1);
    }
  }
  sparkle(ctx, p.x, p.y, Math.round(10 * (1 - age / 0.16)), C[6], C[5], age < 0.16 ? 0.6 : 0);
  glowPx(ctx, p.x, p.y, 18 + 30 * k, C[4], 0.4 * k);
  // a star of short thick arcs out of the pop, jittering every frame while it shrinks
  if (age < 0.26) {
    const len = age < 0.05 ? ease.outBack(age / 0.05, 2) : 1 - (age - 0.05) / 0.26;
    const frame = Math.floor(t * 30);
    for (let i = 0; i < 7; i += 1) {
      const a = Math.PI + (i / 6) * Math.PI + rand(S, i, 3) * 0.3 - 0.15;
      const L = (20 + 16 * rand(S, i, 5)) * Math.max(0.15, len);
      const start = { x: center.x, y: center.y, z: MOTE_Z };
      const end = { x: center.x + Math.cos(a) * L, y: center.y + Math.sin(a) * L * 0.55, z: Math.max(0.6, MOTE_Z + Math.sin(a) * L * 0.6) };
      const s = projectWorld(project, start);
      const e = projectWorld(project, end);
      crackle(ctx, s.x, s.y, e.x, e.y, C[6], 0.9 * (1 - age / 0.3), S, 300 + i * 17, frame, 0.26);
      glowPx(ctx, e.x, e.y, 5, C[5], 0.3 * (1 - age / 0.3));
    }
  }
}

/** The bubble shell: rows of constant world z (each a projected world ring) + meridians + glitch tears. */
function drawShell(ctx, project, t, center, seed, back) {
  const r = radiusAt(t);
  if (r <= 1 || t >= BREAK) return;
  if (strobeOff(t, seed)) return;
  const age = t - POP;
  const roll = age * 40;
  const S = sanitizeSeed(seed, defaultSeed);
  const frame = Math.floor(t * 30);
  const rows = 15;
  const rimK = 1 - clamp((t - STROBE) / (BREAK - STROBE)) * 0.4;
  for (let i = 1; i <= rows; i += 1) {
    const u = i / rows;
    const z = r * u;
    const rho = r * Math.sqrt(Math.max(0, 1 - u * u));
    if (rho < 0.9) continue;
    const line = ((((z - roll) % 4) + 4) % 4) < 1;
    const band = ((((z - roll * 0.5) % 22) + 22) % 22) < 4;
    // a tear is a whole row shifted sideways this frame, burning bright
    const tear = rand(S, i, frame) < 0.16 ? (rand(S, i + 40, frame) < 0.5 ? -1 : 1) * (2 + Math.floor(rand(S, i + 80, frame) * 4)) : 0;
    const segs = Math.max(24, Math.ceil(rho * 1.3));
    for (let k = 0; k <= segs; k += 1) {
      const a = (k / segs) * TAU;
      const sin = Math.sin(a);
      if (sin >= 0 !== !back) continue; // near side = world y > 0 (front layer)
      const q = projectWorld(project, { x: center.x + Math.cos(a) * rho, y: center.y + sin * rho, z });
      const x = q.x + tear;
      if (u < 0.1) {
        // the foot of the dome: a hard bright edge
        px(ctx, x, q.y, tear ? "#ffffff" : sin > 0.6 ? C[6] : C[4], 0.9 * rimK);
      } else if (tear) {
        px(ctx, x, q.y, Math.abs(tear) > 3 ? FRINGE : frame % 2 ? C[6] : C[5], 0.95);
      } else if (line) {
        px(ctx, x, q.y, band ? C[6] : C[5], 0.75 * rimK);
      } else if (band) {
        px(ctx, x, q.y, C[4], 0.5 * rimK);
      } else if (rand(S, k + i * 91, frame) < 0.32) {
        px(ctx, x, q.y, sin > 0 ? C[5] : C[3], (0.16 + 0.24 * (1 - u)) * rimK);
      }
    }
    if (i % 5 === 0) {
      // a meridian thread over the shell so the dome reads in 3D
      const lon = (i / rows) * TAU + 0.3;
      const dir = { x: Math.cos(lon), y: Math.sin(lon) };
      const near = dir.y >= 0;
      if (near !== !back) {
        let prev = null;
        for (let s = 0; s <= 8; s += 1) {
          const lat = (s / 8) * Math.PI * 0.5;
          const wp = {
            x: center.x + Math.cos(lat) * dir.x * r,
            y: center.y + Math.cos(lat) * dir.y * r,
            z: Math.sin(lat) * r,
          };
          const q = projectWorld(project, wp);
          if (prev) linePx(ctx, prev.x, prev.y, q.x, q.y, C[4], 0.3 * rimK);
          prev = q;
        }
      }
    }
    if (tear) {
      const gw = projectWorld(project, { x: center.x + tear, y: center.y + (back ? -rho * 0.5 : rho * 0.5), z });
      glowPx(ctx, gw.x, gw.y, 5, C[5], 0.25);
    }
  }
  // junk blocks flicker on inside the near shell
  if (!back) {
    for (let i = 0; i < 3; i += 1) {
      const k = rand(S, frame, i, 7);
      if (k > 0.5) continue;
      const a = rand(S, frame, i, 8) * Math.PI;
      const lat = rand(S, frame, i, 9) * 1.1;
      const wp = {
        x: center.x + Math.cos(lat) * Math.cos(a) * r * 0.85,
        y: center.y + Math.cos(lat) * Math.sin(a) * r * 0.85,
        z: Math.sin(lat) * r * 0.85,
      };
      const q = projectWorld(project, wp);
      const w = 2 + Math.floor(k * 8);
      style(ctx, k < 0.2 ? "#ffffff" : C[5], 0.8);
      ctx.fillRect(Math.round(q.x), Math.round(q.y), w, 1 + Math.floor(k * 4));
    }
  }
}

/** The arcs crawling over the shell (drawn on the near/far half according to their world y). */
function drawSkinArcs(ctx, project, t, center, seed, back) {
  const r = radiusAt(t);
  if (r <= 2 || t >= BREAK || strobeOff(t, seed)) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const frame = Math.floor(t * 30);
  for (const arc of arcsOf(seed)) {
    const age = t - arc.born;
    if (age < 0 || age > arc.life + 0.03) continue;
    const k = 1 - age / (arc.life + 0.03);
    const from = { x: center.x + arc.from.x * r, y: center.y + arc.from.y * r, z: Math.max(0.5, arc.from.z * r) };
    const to = { x: center.x + arc.to.x * r, y: center.y + arc.to.y * r, z: Math.max(0.5, arc.to.z * r) };
    const midY = (from.y + to.y) * 0.5 - center.y;
    if (midY >= 0 !== !back) continue;
    const a = projectWorld(project, from);
    const b = projectWorld(project, to);
    crackle(ctx, a.x, a.y, b.x, b.y, C[6], 0.85 * k + 0.1, S, 600 + arc.i * 23, frame, 0.3);
    if (arc.i % 3 === 0) px(ctx, b.x, b.y, "#ffffff", k);
  }
}

/** The break: a last flash, dead pixels falling, short arcs, smoke, and the residue fizz. */
function drawBreak(ctx, project, t, center, seed) {
  const age = t - BREAK;
  if (age < 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const frame = Math.floor(t * 30);
  const r = radiusAt(BREAK);
  // the last flare where the shell was
  if (age < 0.3) {
    const k = 1 - age / 0.3;
    const p = projectWorld(project, { x: center.x, y: center.y, z: r * 0.4 });
    glowPx(ctx, p.x, p.y, 10 + r * 0.8, C[5], 0.35 * k);
    for (let i = 0; i < 6; i += 1) {
      const a0 = rand(S, i, 3) * Math.PI;
      const a1 = a0 + randRange(S, i, 4, -0.5, 0.5);
      const p0 = projectWorld(project, { x: center.x + Math.cos(a0) * r, y: center.y + Math.sin(a0) * r, z: Math.max(0.6, Math.sin(a0) * r) });
      const p1 = projectWorld(project, { x: center.x + Math.cos(a1) * r * 0.6, y: center.y + Math.sin(a1) * r * 0.6, z: Math.max(0.6, Math.sin(a1) * r * 0.6) });
      crackle(ctx, p0.x, p0.y, p1.x, p1.y, C[5], 0.85 * k, S, 800 + i * 11, frame, 0.35);
    }
  }
  // dead pixels: drift down, blink, go out
  for (const d of deadPixelsOf(seed)) {
    const a = t - d.born;
    if (a < 0 || a > d.life) continue;
    if (a > d.life * 0.6 && Math.sin(t * 40 + d.phase) < -0.3) continue;
    const pos = d.body.groundAt(t);
    const z = d.body.zAt(t);
    const p = projectWorld(project, { x: center.x + pos.x, y: center.y + pos.y, z: Math.max(0.3, z) });
    style(ctx, a < d.life * 0.55 ? d.color : C[3], a < d.life * 0.7 ? 1 : 0.6);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), d.size, d.size);
  }
  // short arcs snapping off the dying charge
  if (age > 0.05 && age < 0.9) {
    const k = 1 - age / 0.9;
    for (let i = 0; i < 4; i += 1) {
      const r0 = makeR(S, i, 1000 + frame);
      const x0 = projectWorld(project, { x: center.x, y: center.y, z: 2 + r0.range(0, 10) }).x;
      const y0 = projectWorld(project, { x: center.x, y: center.y, z: 2 }).y - r0.range(0, 12);
      const ang = r0.range(0, TAU);
      const len = r0.range(6, 16);
      crackle(ctx, x0, y0, x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len, C[5], 0.8 * k, S, 1100 + i * 29, frame, 0.35);
    }
  }
  // smoke
  for (const puff of breakSmokeOf(seed)) {
    const a = t - puff.born;
    if (a < 0 || a > puff.life) continue;
    const u = a / puff.life;
    const world = { x: center.x + puff.x, y: center.y + puff.y, z: puff.z0 + puff.rise * ease.outCubic(clamp(a / puff.life)) };
    const p = projectWorld(project, world);
    const rr = puff.size * (0.7 + u * 1.1);
    const alpha = Math.min(1, a * 8) * (1 - u) * 0.4;
    for (let dy = -Math.round(rr); dy <= Math.round(rr); dy += 1) {
      const w = Math.floor(rr * Math.sqrt(Math.max(0, 1 - (dy * dy) / (rr * rr))));
      style(ctx, dy < 0 ? "#4f4858" : "#29242f", alpha * 0.8);
      ctx.fillRect(Math.round(p.x) - w, Math.round(p.y) + dy, w * 2 + 1, 1);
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
  const center = centerOf(options.resolveAnchor);
  const groundPoint = { x: center.x, y: center.y };
  const items = [];
  const bubbleAlive = time >= POP && time < BREAK;

  // ---- ground layer: charge light, pop flash + forward ring, EMP floor pulse (no deformation) ------
  if (time < POP + 0.04) {
    items.push(groundItem("emp-charge-ground", groundPoint, (ctx, project) => drawChargeGround(ctx, project, time, center)));
  }
  if (time >= POP) {
    items.push(
      groundItem("emp-floor", groundPoint, (ctx, project) => {
        const age = time - POP;
        const fade = Math.max(0.06, 1 - smooth(BREAK, DURATION - 0.05, time));
        const early = 1 - smooth(0, 0.9, age);
        groundDisc(ctx, project, center, 14 + 16 * early, {
          step: 2,
          alphaAt: (u) => 0.34 * early * fade * (1 - u) * (1 - u),
          colorAt: () => C[4],
        });
        // the ring that races out ahead of the bubble
        if (age < 0.4) {
          const k = 1 - age / 0.4;
          const rr = 6 + (RM + 14) * ease.outCubic(age / 0.4);
          groundNovaBand(ctx, project, center, {
            radius: rr,
            thickness: Math.max(1, 3 * k),
            alpha: k,
            hot: false,
            ramp: C,
            layers: [
              { inset: 0, color: C[6], alpha: 0.9 * k },
              { inset: 1.5, color: C[5], alpha: 0.7 * k },
              { inset: 3, color: C[3], alpha: 0.5 * k },
            ],
            segments: Math.max(40, Math.ceil(rr * 1.7)),
          });
        }
        // the standing footprint of the bubble, pulsing while it holds
        if (bubbleAlive) {
          const r = radiusAt(time);
          groundRing(ctx, project, center, { radius: r, color: C[5], alpha: 0.4, segments: Math.max(40, Math.ceil(r * 1.6)) });
          groundRing(ctx, project, center, { radius: r * 0.96, color: C[3], alpha: 0.3, segments: 40 });
        }
        // after the break the charge fizzes on the floor and goes out
        if (time >= BREAK && (time < DURATION - 0.8 || time > DURATION - 1.1)) {
          const fizz = 1 - smooth(DURATION - 1.1, DURATION - 0.05, time);
          const frame = Math.floor(time * 30);
          for (let i = 0; i < 5; i += 1) {
            const r0 = makeR(seed, i, 1200 + frame);
            if (r0.chance(0.55)) continue;
            const a = r0.range(0, TAU);
            const d = r0.range(2, 16);
            const p = projectWorld(project, { x: center.x + Math.cos(a) * d, y: center.y + Math.sin(a) * d, z: 0.4 });
            px(ctx, p.x, p.y, r0.chance(0.5) ? C[6] : FRINGE, 0.7 * fizz);
          }
        }
        // residual cyan haze + a couple of dying glitch pixels so the very last frame still has content
        const tail = Math.max(0.3, 1 - smooth(DURATION - 0.9, DURATION - 0.02, time));
        groundDisc(ctx, project, center, 22, { step: 3, alphaAt: (u) => 0.16 * tail * (1 - u), colorAt: () => C[3] });
        if (time > DURATION - 0.25) {
          const frame = Math.floor(time * 30);
          for (let i = 0; i < 3; i += 1) {
            const r0 = makeR(seed, i, 1500 + frame);
            const p = projectWorld(project, { x: center.x + r0.range(-14, 14), y: center.y + r0.range(-9, 9), z: 0.4 });
            px(ctx, p.x, p.y, i % 2 ? FRINGE : C[4], 0.8 * tail);
          }
        }
      }),
    );
  }

  // ---- world layer: the charge mote and its crackles -----------------------------------------------
  if (time < POP) {
    items.push(worldItem("emp-charge-mote", groundPoint, (ctx, project) => drawChargeMote(ctx, project, time, center, seed)));
  }

  // ---- world layer: the pop flash + burst star -----------------------------------------------------
  if (time >= POP && time < POP + 0.4) {
    items.push(worldItem("emp-pop", groundPoint, (ctx, project) => drawPop(ctx, project, time, center, seed)));
  }

  // ---- world layer: the bubble shell split into the caster's back (-1) / front (+1) layers --------
  if (bubbleAlive) {
    items.push({
      id: "emp-bubble-back",
      layer: "world",
      actor: "caster",
      relativeOrder: -1,
      draw(ctx, project) {
        drawShell(ctx, project, time, center, seed, true);
        drawSkinArcs(ctx, project, time, center, seed, true);
      },
    });
    items.push({
      id: "emp-bubble-front",
      layer: "world",
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawShell(ctx, project, time, center, seed, false);
        drawSkinArcs(ctx, project, time, center, seed, false);
      },
    });
  }

  // ---- world layer: the break / falling dead pixels / smoke, out to the end ------------------------
  if (time >= BREAK) {
    items.push(worldItem("emp-break", groundPoint, (ctx, project) => drawBreak(ctx, project, time, center, seed)));
  }

  return items;
}

/** Side-view original player (vendored pixelfx emp-blast, MIT) for the horizontal reference canvas. */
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
    pop: POP,
    grow: GROW,
    strobe: STROBE,
    break: BREAK,
    radius: RM,
    moteZ: MOTE_Z,
    gravity: G,
    duration: DURATION,
  }),
  centerOf,
  radiusAt,
  strobeOff,
  arcsOf,
  deadPixelsOf,
  breakSmokeOf,
  outExpo,
  fringe: FRINGE,
});