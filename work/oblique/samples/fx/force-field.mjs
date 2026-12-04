// Sample — pixelfx scifi/force-field, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/scifi/force-field.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Loop beats kept: a glassy dome of hex plates over the hero, plates
// glinting now and then, two tracers from the right slamming into the shell once a cycle (a heavy one that cracks it
// and a lighter one lower down that it shrugs off), ripples and cracks of light racing across the plates, sparks
// glancing off, a scan band of light climbing the dome once a loop, and the floor foot ring with its chasing
// emitters.
//
// Oblique rebuild:
//   * the dome is a real world-space hemisphere centred on the caster's live `feet` anchor (the host can move the
//     caster, the dome is re-derived from `resolveAnchor` at the loop-local time); its projected silhouette comes
//     from solving the view ray through the sphere, so every plate pixel knows its own world (x, y, z) and its
//     longitude/latitude on the dome;
//   * the near half of the shell is drawn on the caster's `+1` layer (it covers the sprite), the far half on the
//     `-1` layer (the sprite occludes it) — the physical front/back split the original gets from `draw`/`drawBack`;
//   * every moving part is a pure function of the loop phase: the phase is quantised to 1 ms and reduced modulo the
//     2.4 s cycle before any anchor query, hit ages use a loop-wrapped `since`, so `frameAt(t) === frameAt(t + k·D)`
//     exactly and the seam is invisible;
//   * the two shots are committed to fixed world points on the sphere: the tracer, the white impact flash, the
//     cracks, the ripple across the plates and the glancing sparks are all derived from those fixed points (the
//     sparks are closed-form bodies with a real z and a floor landing);
//   * the character itself is drawn by the scene host; this sample only draws the shell, seal, lattice, glints,
//     shots and sparks.

import {
  TAU,
  ballistic,
  clamp,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  groundRing,
  linePx,
  loopClock,
  makeR,
  projectWorld,
  px,
  rand,
  sanitizeSeed,
  smooth,
  sparkle,
  anchorAt,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/scifi/force-field.js";

export const id = "force-field";
export const name = "力场护盾";
export const referenceEffectId = "pixelfx:scifi/force-field";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 5;
export const description =
  "角色脚下的发光密封环 + 六边形板甲穹顶：后半（relativeOrder:-1）被角色遮挡、前半（+1）覆盖角色；板甲间歇反光、每循环一次扫描光带爬过穹顶 → 0.42s 重击在穹顶撕出白色裂纹与涟漪 → 1.5s 轻击被弹开；两击都有曳光、白闪与掠射火花，2.4s 严格周期循环。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "穹顶合拢 / 密封环点亮" },
  { t: 0.42, label: "重击命中穹顶（白闪/裂纹）" },
  { t: 0.7, label: "裂纹冷却 / 涟漪扩散" },
  { t: 1.1, label: "板甲反光 / 扫描带升起" },
  { t: 1.5, label: "轻击被弹开" },
  { t: 1.75, label: "涟漪收拢 / 静默反光" },
  { t: 2.1, label: "扫描带爬升" },
  { t: 2.39, label: "回到循环起点" },
]);

// ---- loop clock ---------------------------------------------------------------------------------
const DURATION = 2.4;
export const phaseTime = (t) => loopClock(t, DURATION).time;

// ---- dome geometry (world units; upstream radius 44 px remapped into the oblique frame) ----------
const RADIUS = 23.5;
const CENTER_Z = 17; // dome centre height above the caster's feet
const FLOOR_R = Math.sqrt(RADIUS * RADIUS - CENTER_Z * CENTER_Z); // where the hemisphere meets the floor
const RY = RADIUS * Math.hypot(0.55, 0.85); // projected silhouette semi-minor axis
const HEX_G = 3.4; // hex plates per radian of longitude (upstream G=6.3 on R=44 px; our dome is R≈23.5 px)
const HEX_KY = 1.12; // their stretch in latitude (upstream KY)
const S3 = Math.sqrt(3);

// the two shots per loop (upstream SHOTS): a heavy one that cracks the shell, a lighter one lower down
const SHOT_SPECS = Object.freeze([
  Object.freeze({ t: 0.42, lon: 0.66, lat: 0.62, big: true }),
  Object.freeze({ t: 1.5, lon: 0.95, lat: 0.26, big: false }),
]);
const SHOTS = SHOT_SPECS.map((s) => ({
  ...s,
  dir: { x: Math.cos(s.lat) * Math.sin(s.lon), y: Math.cos(s.lat) * Math.cos(s.lon), z: Math.sin(s.lat) },
}));

const SCIFI = ["#0b1030", "#152a63", "#1d4f9e", "#2582d2", "#36b9ee", "#8ae8ff", "#d4fbff", "#ffffff"];
const C = fitPalette(SCIFI, 8);
const SPARK = ["#fff3a6", "#ffe26b", "#ff8a2a", "#f2561d"];
const G = 260; // world units / s^2 for the glancing sparks

/** Loop-wrapped age of a beat at `t0` (pure, so the loop repeats exactly). */
export const since = (t, t0) => (((t - t0) % DURATION) + DURATION) % DURATION;

/** The dome centre for a resolver at loop-local time `time`: derived from the caster's live feet anchor. */
export function centerAt(resolveAnchor, t) {
  const time = phaseTime(t);
  const feet = anchorAt(resolveAnchor, "caster", "feet", time, { x: -70, y: 34, z: 0 });
  return { time, feet: { x: feet.x, y: feet.y, z: feet.z ?? 0 }, center: { x: feet.x, y: feet.y, z: (feet.z ?? 0) + CENTER_Z } };
}

/** World impact point of shot `k` (fixed on the sphere) — depends on the caster's feet at the shot time. */
export function impactOf(resolveAnchor, k) {
  const shot = SHOTS[k];
  const { center } = centerAt(resolveAnchor, shot.t);
  return { x: center.x + shot.dir.x * RADIUS, y: center.y + shot.dir.y * RADIUS, z: center.z + shot.dir.z * RADIUS };
}

/** Angular ripple radius across the shell for shot k (upstream `f = 0.06 + 3.1 * age`). */
export function rippleRadius(k, age) {
  if (!(age >= 0) || age >= 1) return 0;
  return 0.06 + 3.1 * age;
}

/** Scan band: a latitude band of light climbing the dome once a loop (upstream `scan`). */
export function scanBand(phase) {
  const sk = clamp((phase - 0.72) / 0.26);
  return { k: Math.sin(Math.PI * sk), lat: -0.2 + sk * 2, sk };
}

// ---- the precomputed shell ----------------------------------------------------------------------
//
// Six unknown per design pixel inside the projected silhouette: the view ray through the unit sphere has two
// intersections (front / back shell). Solving 0.55·y − 0.85·z = sy together with x² + y² + z² = R² gives
// z = (−1.7·sy ± √D) / 2.05 with D = 1.24025·(R² − sx²) − 1.21·sy²; the larger z is the near shell. Every shell
// pixel is then mapped to (longitude, latitude) on the dome, which places the hex plate grid and its seams.
function buildShell(R) {
  const ry = R * Math.hypot(0.55, 0.85);
  const frontPoints = [];
  const backPoints = [];
  const frontIds = new Map();
  const backIds = new Map();
  const keyOf = (sx, sy) => `${sx},${sy}`;
  const cellOf = (gx, gy) => {
    const fq = (S3 / 3) * gx - gy / 3;
    const fr = (2 / 3) * gy;
    const fs = -fq - fr;
    let q = Math.round(fq);
    let r = Math.round(fr);
    const s = Math.round(fs);
    const dq = Math.abs(q - fq);
    const dr = Math.abs(r - fr);
    const ds = Math.abs(s - fs);
    if (dq > dr && dq > ds) q = -r - s;
    else if (dr > ds) r = -q - s;
    const hx = S3 * (q + r / 2);
    const hy = 1.5 * r;
    const dx = gx - hx;
    const dy = gy - hy;
    const ax = Math.abs(dx);
    const e = Math.max(ax, Math.abs(ax / 2 + (dy * S3) / 2), Math.abs(ax / 2 - (dy * S3) / 2)) / (S3 / 2);
    const k = Math.round((Math.atan2(dy, dx) - Math.PI / 6) / (Math.PI / 3));
    const ca = Math.PI / 6 + (k * Math.PI) / 3;
    return { q, r, e, corner: Math.hypot(dx - Math.cos(ca), dy - Math.sin(ca)) };
  };
  const push = (list, ids, sx, sy, z, y) => {
    const lon = Math.atan2(sx, y);
    const lat = Math.asin(clamp(z / R, -1, 1));
    const cell = cellOf(lon * HEX_G, lat * HEX_G * HEX_KY);
    const id = cell.q * 1000 + cell.r;
    const entry = {
      sx,
      sy,
      dir: { x: sx / R, y: y / R, z: z / R },
      lon,
      lat,
      e: cell.e,
      corner: cell.corner,
      id,
      sil: (1 - Math.sqrt(Math.min(1, (sx * sx) / (R * R) + (sy * sy) / (ry * ry)))) * R, // px from the silhouette edge
      edge: 1 - z / R, // 1 at the floor rim, 0 at the top of the dome
      seam: false,
      bevel: false,
      lit: (-sx / R) * 0.55 + (z / R) * 0.85,
      dots: SHOTS.map((s) => (entryDirDot(s, sx, y, z, R))),
    };
    list.push(entry);
    ids.set(keyOf(sx, sy), id);
  };
  const entryDirDot = (s, sx, y, z, R) => clamp((sx / R) * s.dir.x + (y / R) * s.dir.y + (z / R) * s.dir.z, -1, 1);
  for (let sy = -Math.ceil(ry); sy <= Math.ceil(ry); sy += 1) {
    for (let sx = -Math.ceil(R); sx <= Math.ceil(R); sx += 1) {
      const c = R * R - sx * sx;
      if (c <= 0) continue;
      const D = 1.24025 * c - 1.21 * sy * sy;
      if (D < 0) continue;
      const sq = Math.sqrt(D);
      const zHi = (-1.7 * sy + sq) / 2.05;
      const zLo = (-1.7 * sy - sq) / 2.05;
      const roots = [zHi, zLo].map((z) => ({ z, y: (sy + 0.85 * z) / 0.55 }));
      const up = roots.filter((p) => p.z >= 0).sort((a, b) => b.y - a.y); // nearest (largest ground y) first
      if (up[0]) push(frontPoints, frontIds, sx, sy, up[0].z, up[0].y);
      if (up[1]) push(backPoints, backIds, sx, sy, up[1].z, up[1].y);
    }
  }
  const mark = (list, ids) => {
    const at = (sx, sy) => ids.get(keyOf(sx, sy));
    for (const p of list) {
      const right = at(p.sx + 1, p.sy);
      const down = at(p.sx, p.sy + 1);
      const left = at(p.sx - 1, p.sy);
      const upId = at(p.sx, p.sy - 1);
      p.seam = (right !== undefined && right !== p.id) || (down !== undefined && down !== p.id);
      p.bevel = !p.seam && ((left !== undefined && left !== p.id) || (upId !== undefined && upId !== p.id));
    }
  };
  mark(frontPoints, frontIds);
  mark(backPoints, backIds);
  return { front: frontPoints, back: backPoints };
}
const SHELL = buildShell(RADIUS);

// ---- sparks / ghosts ----------------------------------------------------------------------------

/** Sparks glancing off the shell: closed-form world bodies with a real height and a floor landing. */
export function glanceSparksOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let k = 0; k < SHOTS.length; k += 1) {
    const shot = SHOTS[k];
    const impact = impactOf(resolveAnchor, k);
    const n = shot.big ? 22 : 12;
    for (let i = 0; i < n; i += 1) {
      const r = makeR(S, i, 100 + k * 40);
      const a = (shot.big ? -0.9 : -0.55) + r.range(-0.7, 0.65);
      const sp = r.range(80, 220) * (shot.big ? 1 : 0.75);
      const born = shot.t + r.range(0, 0.02);
      const body = ballistic(born, {
        x0: impact.x,
        y0: impact.y,
        z0: impact.z,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.5,
        vz: r.range(-12, 42),
        g: G,
      });
      list.push({ k, i, born, body, life: r.range(0.28, 0.72), landT: body.landT, big: shot.big });
    }
  }
  return list;
}

/** The cracks the heavy shot leaves: screen-space fork paths anchored at the projected impact point. */
export function cracksOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < 5; i += 1) {
    const r = makeR(S, i, 500);
    let a = (i / 5) * TAU + r.range(-0.35, 0.35);
    const pts = [[0, 0, 0]];
    let x = 0;
    let y = 0;
    let d = 0;
    const len = r.range(0.42, 0.8) * 44;
    for (let step = 0; step < len; step += 2) {
      a += r.range(-0.28, 0.28);
      x += Math.cos(a) * 2;
      y += Math.sin(a) * 2;
      d += 2;
      pts.push([x, y, d / len]);
    }
    out.push({ pts, len });
    if (r.chance(0.7)) {
      const j = Math.floor(pts.length * 0.45);
      const base = pts[j];
      let fa = a + r.sign() * r.range(0.5, 1.1);
      const fork = [base];
      let fx = base[0];
      let fy = base[1];
      let fd = base[2];
      for (let step = 0; step < len * 0.4; step += 2) {
        fa += r.range(-0.3, 0.3);
        fx += Math.cos(fa) * 2;
        fy += Math.sin(fa) * 2;
        fd += 2 / len;
        fork.push([fx, fy, fd]);
      }
      out.push({ pts: fork, len });
    }
  }
  return out;
}

// ---- drawing -----------------------------------------------------------------------------------

/** The floor seal: a soft light pool, the foot ring and its chasing emitters. */
function drawSeal(ctx, project, t, feet, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const ph = t / DURATION;
  const p = projectWorld(project, { x: feet.x, y: feet.y, z: 0 });
  glowPx(ctx, p.x, p.y, 16, C[3], 0.14);
  groundDisc(ctx, project, feet, FLOOR_R + 3, {
    step: 2,
    z: 0.2,
    alphaAt: (u) => 0.06 + 0.28 * u * u,
    colorAt: (u, wx, wy) => {
      const n = rand(S, Math.round(wx * 2), Math.round(wy * 2), 11);
      return n > 0.82 ? C[5] : n > 0.42 ? C[4] : C[3];
    },
  });
  groundRing(ctx, project, feet, { radius: FLOOR_R, color: C[6], alpha: 0.55 });
  groundRing(ctx, project, feet, { radius: FLOOR_R * 0.82, color: C[4], alpha: 0.42 });
  groundRing(ctx, project, feet, { radius: FLOOR_R + 4, color: C[4], alpha: 0.28 });
  // the emitters round the foot, chasing each other once a loop
  for (let i = 0; i < 12; i += 1) {
    const g = (i / 12) * TAU + 0.31;
    const k = 0.5 + 0.5 * Math.cos(TAU * (2 * ph - i / 12));
    const q = projectWorld(project, { x: feet.x + Math.cos(g) * (FLOOR_R + 0.6), y: feet.y + Math.sin(g) * (FLOOR_R + 0.6), z: 0.3 });
    px(ctx, q.x, q.y, k > 0.6 ? "#ffffff" : C[5], 0.55 + 0.45 * k);
    if (k > 0.7) glowPx(ctx, q.x, q.y, 4 + 3 * k, C[4], 0.22 * k);
  }
}

/** The shell half (near or far) with its scan band, ripples, glints and impact hot spots. */
function drawShell(ctx, project, t, center, seed, back) {
  const phase = t / DURATION;
  const scan = scanBand(phase);
  const ages = SHOTS.map((s) => since(t, s.t));
  const points = back ? SHELL.back : SHELL.front;
  const cp = projectWorld(project, center);
  const ph = phase * TAU;
  for (const p of points) {
    const edge = p.edge;
    const ff = edge * edge;
    let rp = 0;
    let hot = 0;
    for (let i = 0; i < SHOTS.length; i += 1) {
      const age = ages[i];
      if (age >= 1) continue;
      const shot = SHOTS[i];
      const d = Math.acos(clamp(p.dots[i], -1, 1));
      const f = 0.06 + 3.1 * age;
      const k = (1 - age) * (shot.big ? 1 : 0.7);
      rp = Math.max(rp, Math.exp(-(((d - f) / 0.15) ** 2)) * k, d < f ? 0.22 * k * k * (1 - d / f) : 0);
      const hr = shot.big ? 0.3 : 0.17;
      if (age < 0.55 && d < hr) hot = Math.max(hot, age < 0.07 && d < hr * 0.75 ? 2 : (1 - age / 0.55) ** 1.5 * (1.1 - (0.6 * d) / hr));
    }
    // plate glints: which plates catch the light and when is seed-dependent (so a different seed is a different frame)
    let gl = 0;
    if (rand(seed, p.id, 3) < 0.2) {
      const g = 1.62 + rand(seed, p.id, 5) * 0.55;
      const age = since(t, g);
      if (age < 0.45) gl = 1 - age / 0.45;
    }
    const sc = scan.k * Math.exp(-(((p.lat - scan.lat) / 0.09) ** 2));
    const X = cp.x + p.sx;
    const Y = cp.y + p.sy;
    if (back) {
      if (p.seam) px(ctx, X, Y, rp > 0.3 ? C[5] : C[3], clamp(0.16 + 0.25 * ff + 0.6 * rp + 0.3 * sc));
      else px(ctx, X, Y, C[2], clamp(0.04 + 0.06 * ff + 0.15 * rp));
      continue;
    }
    if (p.sil < 1.15) {
      // the hard bright silhouette edge, whiter where the light catches it
      px(ctx, X, Y, rp > 0.4 || p.lit > 0.8 ? "#ffffff" : p.lit > 0.3 ? C[6] : C[5], 0.95);
      continue;
    }
    if (hot >= 2) {
      px(ctx, X, Y, p.seam ? C[6] : "#ffffff", 1);
      continue;
    }
    if (p.seam) {
      const I = 0.12 + 0.5 * ff + 0.08 * Math.sin(p.lon * 2.3 + p.lat * 3 - ph) + (p.corner < 0.32 ? 0.18 : 0) + 0.9 * gl + 0.7 * sc + 1.3 * rp + hot;
      if (I > 0.36) px(ctx, X, Y, gl > 0.6 || rp > 0.55 || hot > 0.5 ? "#ffffff" : I > 0.8 ? C[6] : I > 0.55 ? C[5] : C[4], clamp(I));
      else px(ctx, X, Y, C[4], clamp(0.3 + I));
      continue;
    }
    // the glass face: thin face-on, thicker toward the rim, a lit top-left edge on every plate.
    // The film is dithered like real glass (the original blends it over the scene): the caster stays readable
    // behind the near half while the plate seams still read as a shell.
    const a = 0.04 + 0.3 * ff * edge + 0.1 * p.e ** 4 + (p.bevel ? 0.1 + 0.18 * ff : 0) + 0.3 * gl + 0.08 * sc + 0.28 * rp + 0.55 * hot;
    if (a <= 0.05) continue;
    if (a < 0.95 && rand(seed, Math.round(X), Math.round(Y), 99) >= a) continue;
    const color = hot > 0.6 ? "#ffffff" : hot > 0.3 || gl > 0.5 ? C[6] : rp > 0.4 || p.bevel ? C[5] : ff > 0.5 ? C[4] : C[3];
    px(ctx, X, Y, color, clamp(a));
  }
}

/** A tracer streaking in from the right, the white impact flash and the light it throws. */
function drawShot(ctx, project, t, resolveAnchor, k, seed) {
  const shot = SHOTS[k];
  const impact = impactOf(resolveAnchor, k);
  const ip = projectWorld(project, impact);
  const S = sanitizeSeed(seed, defaultSeed);
  const age = since(t, shot.t);
  const n = shot.big ? 1 : 0.6;
  // the tracer: from the right edge of the world, it enters ~0.1 s before the hit and reaches it exactly at the hit
  const tk = (t - (shot.t - 0.1)) / 0.1;
  if (tk >= 0 && tk < 1) {
    const startW = { x: impact.x + RADIUS * 2.2, y: impact.y - RADIUS * 0.7, z: impact.z + RADIUS * 0.5 };
    const sp = projectWorld(project, startW);
    const sx = sp.x;
    const sy = sp.y;
    const L = Math.hypot(sx - ip.x, sy - ip.y) || 1;
    const at = (d) => [sx + ((ip.x - sx) * Math.max(0, d)) / L, sy + ((ip.y - sy) * Math.max(0, d)) / L];
    const h = L * tk;
    const [x, y] = at(h);
    const [x2, y2] = at(h - 2);
    const [x7, y7] = at(h - 7);
    const [x16, y16] = at(h - 16);
    linePx(ctx, x16, y16, x7, y7, SPARK[3], 0.85);
    linePx(ctx, x7, y7, x2, y2, SPARK[1], 0.9);
    linePx(ctx, x2, y2, x, y, SPARK[0], 1);
    px(ctx, x, y, "#ffffff", 1);
    glowPx(ctx, x, y, 8, SPARK[1], 0.5);
  }
  // the impact: a white star, light that flares and dies
  if (age < 0.14) {
    const q = 1 - age / 0.14;
    sparkle(ctx, ip.x, ip.y, Math.round((7 * q + 1) * n), C[6], C[5], 0.5);
    glowPx(ctx, ip.x, ip.y, (14 + 42 * q) * n, C[4], 0.4 * q);
    glowPx(ctx, ip.x, ip.y, (8 + 12 * q) * n, "#ffffff", 0.5 * q);
    px(ctx, ip.x, ip.y, "#ffffff", 1);
  }
  // the fractures race out white-hot, then cool down the ramp and fade
  if (shot.big && age < 0.9) {
    const fade = 1 - smooth(0.35, 0.9, age);
    const reach = clamp(age / 0.09);
    for (const crack of cracksOf(seed)) {
      for (let i = 1; i < crack.pts.length; i += 1) {
        const [x0, y0, u0] = crack.pts[i - 1];
        const [x1, y1, u1] = crack.pts[i];
        if (u1 > reach) break;
        const k = fade * (1.2 - u1 * 0.4);
        if (k <= 0.02) continue;
        const c = age < 0.12 + u1 * 0.08 ? "#ffffff" : age < 0.3 + u1 * 0.1 ? C[6] : C[5];
        linePx(ctx, ip.x + x0, ip.y + y0, ip.x + x1, ip.y + y1, c, k);
        if (i % 3 === 0 && u0 < 0.6) glowPx(ctx, ip.x + x1, ip.y + y1, 4, C[4], 0.25 * k);
      }
    }
  }
  // a soft light thrown on the floor under the impact
  if (age < 0.5) {
    const q = 1 - age / 0.5;
    const gp = projectWorld(project, { x: impact.x, y: impact.y, z: 0 });
    glowPx(ctx, gp.x, gp.y, 14 * n + 6, SPARK[1], 0.22 * q);
  }
}

/** Sparks glancing off the curved shell. */
function drawSparks(ctx, project, t, resolveAnchor, seed) {
  const sparks = glanceSparksOf(resolveAnchor, seed);
  for (const spark of sparks) {
    const age = since(t, spark.born); // loop-wrapped: same phase renders the same spark on every cycle
    if (age >= spark.life) continue;
    const k = 1 - age / spark.life;
    const pos = spark.body.groundAt(spark.born + age);
    const z = spark.body.zAt(spark.born + age);
    const head = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.3, z) });
    if (z > 0.3) {
      const prev = spark.body.prevAt(spark.born + age, 0.033);
      const tail = projectWorld(project, prev);
      linePx(ctx, tail.x, tail.y, head.x, head.y, k > 0.5 ? SPARK[1] : SPARK[3], 0.75 * k);
      px(ctx, head.x, head.y, k > 0.4 ? "#ffffff" : SPARK[0], k);
      if (k > 0.5) glowPx(ctx, head.x, head.y, 3, SPARK[1], 0.3 * k);
    } else {
      px(ctx, head.x, head.y, k > 0.4 ? SPARK[2] : SPARK[3], 0.85 * k);
    }
  }
}

// ---- sample contract ---------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = phaseTime(t); // 1 ms-quantised, reduced into [0, duration)
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const { feet } = centerAt(resolveAnchor, time);
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [];

  // ---- ground layer: the floor seal + chasing emitters ---------------------------------------------
  items.push(groundItem("force-field-seal", groundPoint, (ctx, project) => drawSeal(ctx, project, time, feet, seed)));

  // ---- shooting FX: tracers, flashes, fractures, glancing sparks (normal world items) -------------
  items.push(
    worldItem("force-field-shots", groundPoint, (ctx, project) => {
      for (let k = 0; k < SHOTS.length; k += 1) drawShot(ctx, project, time, resolveAnchor, k, seed);
    }),
  );
  items.push(worldItem("force-field-sparks", groundPoint, (ctx, project) => drawSparks(ctx, project, time, resolveAnchor, seed)));

  // ---- the dome, split behind / in front of the caster --------------------------------------------
  items.push({
    id: "force-field-back",
    layer: "world",
    actor: "caster",
    relativeOrder: -1,
    draw(ctx, project) {
      drawShell(ctx, project, time, centerAt(resolveAnchor, time).center, seed, true);
    },
  });
  items.push({
    id: "force-field-front",
    layer: "world",
    actor: "caster",
    relativeOrder: 1,
    draw(ctx, project) {
      const { center } = centerAt(resolveAnchor, time);
      drawShell(ctx, project, time, center, seed, false);
      // a soft halo hugging the bubble so it reads over any floor
      const cp = projectWorld(project, center);
      glowPx(ctx, cp.x, cp.y, RADIUS * 1.1, C[4], 0.08);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx force-field, MIT) for the horizontal reference canvas. */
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
    duration: DURATION,
    radius: RADIUS,
    centerZ: CENTER_Z,
    floorRadius: FLOOR_R,
    silhouetteRy: RY,
    hexG: HEX_G,
    hexKy: HEX_KY,
    shots: SHOTS.map((s) => Object.freeze({ t: s.t, lon: s.lon, lat: s.lat, big: s.big })),
    gravity: G,
  }),
  phaseTime,
  centerAt,
  impactOf,
  rippleRadius,
  scanBand,
  since,
  glances: glanceSparksOf,
  glanceSparksOf,
  cracksOf,
  shellSize: Object.freeze({ front: SHELL.front.length, back: SHELL.back.length }),
});