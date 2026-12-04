// Sample — pixelfx ice/ice-shatter, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ice/ice-shatter.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the crack-and-burst recipe follows Sprite Fusion's open-source ice,
// MIT, Hugo Duprez). Beats kept: a block of ice stands over the target, takes a hit (it jolts), cracks race over its
// faces, it flashes white and bursts — chunks tumble, bounce and skid off in a roll of ice dust while the floor
// frost and the sliding scuffs fade. The upstream 2.8 s / 0.26 s hit / 0.68 s burst timeline is unchanged.
//
// Oblique rebuild:
//   * the block stands on the target's `feet@HIT` ground anchor and the hit point is the target's `hit@HIT` world
//     anchor (both fixed-time anchor queries), so jumping to any t rebuilds the same block, cracks and burst;
//   * the block is a real world box (front / top / side faces projected through the host `project`), the cracks grow
//     across its front face in world (x, z), and the burst chunks are closed-form bodies with a real z: they are at
//     z = 0 exactly from their landing time on and skid along the floor before they crumble (asserted by the suite);
//   * the ground frost, the scuffs, the ice dust and the cold light are world-plane / world-z content; there is no
//     squashed screen-space face anywhere;
//   * one-shot identity preserved: empty at/after 2.8 s, the melting frost stain is the last content.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  disc,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  linePx,
  onceClock,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  sparkle,
  targetGround,
  targetHit,
  worldItem,
  worldLine,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ice/ice-shatter.js";

export const id = "ice-shatter";
export const name = "冰晶碎裂";
export const referenceEffectId = "pixelfx:ice/ice-shatter";
export const duration = 2.8;
export const loop = false;
export const defaultSeed = 6;
export const description =
  "目标身上凝出的冰块先被击中震颤 → 裂纹在表面爬开、寒光渐亮 → 0.62s 齐闪白、0.68s 整体炸碎成带真实 z 的冰片，翻飞、落地、滑铲、碎裂 → 地面霜痕与冰尘收尾。";

export const keyframes = Object.freeze([
  { t: 0.1, label: "冰块立起 / 寒光" },
  { t: 0.26, label: "命中：震颤与裂口" },
  { t: 0.42, label: "第二道裂纹网" },
  { t: 0.54, label: "颤栗" },
  { t: 0.62, label: "齐闪白" },
  { t: 0.68, label: "炸碎成冰片" },
  { t: 1.3, label: "冰片落地滑铲" },
  { t: 2.3, label: "冰片碎裂 / 霜痕融化" },
]);

// ---- timeline / block geometry (mirrors upstream ice-shatter.js) --------------------------------
const HIT = 0.26; // the hit lands on the block
const CRACK2 = 0.4; // the second crack wave
const SHIVER = 0.54; // the block shivers
const FLASH = 0.62; // it flashes white
const BURST = 0.68; // ...and bursts
const DURATION = 2.8;
const BW = 8; // block half width (world x)
const BD = 6; // block half depth (world y)
const BH = 30; // block height (world z)
const Z = 1 / 0.85; // upstream design px of height -> world z
const G = 300; // world units / s^2 for the chunks
const FROST_R = 24; // the floor frost patch radius

const ICE = fitPalette(PAL.ice, 8);
const DIM = [ICE[0], ICE[0], ICE[1], ICE[2], ICE[3], ICE[4], ICE[5], ICE[6]];

/** The block's ground point: the target's feet at the hit time. */
export function siteOf(resolveAnchor) {
  return targetGround(resolveAnchor, HIT, { x: 82, y: -30, z: 0 });
}

/** The hit point: the target's `hit` world anchor at the hit time (inside the block's volume). */
export function burstOf(resolveAnchor) {
  return targetHit(resolveAnchor, HIT, { x: 82, y: -30, z: 13 });
}

/** The crack growth distance at time t (0 before the hit) — upstream `(t - HIT) * 170`. */
export function crackReach(t) {
  if (t < HIT) return 0;
  return (t - HIT) * 170;
}
/** The second crack wave's growth distance. */
export function crackReach2(t) {
  if (t < CRACK2) return 0;
  return (t - CRACK2) * 200;
}

/** The block's jolt offset in world x (upstream `jolt`). */
export function joltAt(t) {
  if (t >= HIT && t < HIT + 0.05) return 2;
  if (t >= HIT + 0.05 && t < HIT + 0.12) return 1;
  if (t >= SHIVER && t < FLASH) return Math.floor(t * 40) % 2 ? 1 : 0;
  return 0;
}

/**
 * The cracks on the block's front face, grown from the hit point in world (x, z): two waves of jagged polylines
 * that fork once and stop at the face's edge. Each point is {x, y, z, d} (d = distance from the hit along the crack).
 */
export function cracksOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const site = siteOf(resolveAnchor);
  const hit = burstOf(resolveAnchor);
  const faceY = site.y + BD; // the front face (towards the camera)
  const face = { x0: site.x - BW, x1: site.x + BW, z0: 0, z1: BH };
  const inside = (x, z) => x >= face.x0 + 0.5 && x <= face.x1 - 0.5 && z >= face.z0 + 0.5 && z <= face.z1 - 0.5;
  const walk = (x, z, d, a, len, depth, out) => {
    const pts = [{ x, y: faceY, z, d }];
    for (let s = 0; s < len; s += 1) {
      a += (rand(S, Math.round(x * 7 + z * 13 + s), depth, 71) - 0.5) * 1.1;
      const st = 1.5 + rand(S, Math.round(x * 7 + z * 13 + s), depth, 72) * 1.2;
      const nx = x + Math.cos(a) * st;
      const nz = z + Math.sin(a) * st;
      if (!inside(nx, nz)) break;
      x = nx;
      z = nz;
      d += st;
      pts.push({ x, y: faceY, z, d });
      if (depth < 1 && pts.length > 2 && rand(S, Math.round(x + z * 3), depth, 73) > 0.7) {
        walk(x, z, d, a + (rand(S, Math.round(x), depth, 74) > 0.5 ? 1 : -1) * randRange(S, Math.round(z), depth, 75, 0.6, 1.1), Math.ceil(len * 0.5), depth + 1, out);
      }
    }
    if (pts.length > 1) out.push(pts);
  };
  const out1 = [];
  const out2 = [];
  for (let i = 0; i < 4; i += 1) walk(hit.x + 1, hit.z, 0, -0.9 + (i / 4) * 1.9, 8, 0, out1);
  for (let i = 0; i < 6; i += 1) walk(hit.x + 1, hit.z, 0, -1.3 + (i / 6) * 2.7, 18, 0, out2);
  return { faceY, cracks: out1, cracks2: out2 };
}

/** Draw one crack wave up to `reach` world units (an engraved line over a dark one, a white-hot tip). */
function drawCracks(ctx, project, cracks, reach, colour, alpha) {
  if (reach <= 0) return;
  for (const pts of cracks) {
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1];
      const b = pts[i];
      if (a.d >= reach) break;
      if (b.d > reach) {
        // clip the last segment at the crack's running tip
        const u = (reach - a.d) / Math.max(0.01, b.d - a.d);
        const ex = a.x + (b.x - a.x) * u;
        const ez = a.z + (b.z - a.z) * u;
        const p0 = projectWorld(project, { x: a.x, y: a.y, z: a.z });
        const p1 = projectWorld(project, { x: ex, y: a.y, z: ez });
        linePx(ctx, p0.x, p0.y + 1, p1.x, p1.y + 1, ICE[2], alpha);
        linePx(ctx, p0.x, p0.y, p1.x, p1.y, "#ffffff", alpha);
        px(ctx, p1.x, p1.y, "#ffffff", alpha);
        break;
      }
      const p0 = projectWorld(project, { x: a.x, y: a.y, z: a.z });
      const p1 = projectWorld(project, { x: b.x, y: b.y, z: b.z });
      linePx(ctx, p0.x, p0.y + 1, p1.x, p1.y + 1, ICE[2], alpha);
      linePx(ctx, p0.x, p0.y, p1.x, p1.y, i % 2 ? colour : "#ffffff", alpha);
      if (b.d > reach - 3) glowPx(ctx, p1.x, p1.y, 4, ICE[5], 0.5 * alpha);
    }
  }
}

/** The ice block: front / top / side faces drawn as projected world rows, plus the frost veins inside. */
function drawBlock(ctx, project, site, t, seed, cracks) {
  if (t >= BURST) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const jx = joltAt(t);
  const white = t >= FLASH;
  const sweep = -40 + 70 * clamp((t - 0.04) / 0.26);
  // --- the front face (world y = site.y + BD), row by row up world z
  for (let z = 0; z <= BH; z += 0.8) {
    for (let x = -BW; x <= BW; x += 1) {
      const p = projectWorld(project, { x: site.x + x + jx, y: site.y + BD, z });
      let col;
      if (white) col = "#ffffff";
      else {
        const d = x + z * 0.8;
        const n = rand(S, Math.round(x + 20), Math.round(z), 81);
        if (Math.abs(d - sweep) < 1.4 && z < BH - 6) col = "#ffffff";
        else if (z > BH - 5) col = ICE[5];
        else if (z > BH * 0.6) col = n > 0.8 ? ICE[5] : ICE[4];
        else if (z > BH * 0.25) col = n > 0.5 ? ICE[4] : ICE[3];
        else col = n > 0.6 ? ICE[3] : ICE[2];
        if (Math.abs(x + 2) < 1 && z < BH * 0.6 && n > 0.72) col = ICE[6];
        if (Math.abs(x - 5) < 0.6 && z < BH - 4) col = ICE[2];
      }
      px(ctx, p.x, p.y, col, 1);
    }
  }
  // --- the top face (a projected world plane at z = BH)
  for (let y = -BD; y <= BD; y += 1.2) {
    for (let x = -BW; x <= BW; x += 1) {
      const p = projectWorld(project, { x: site.x + x + jx, y: site.y + y, z: BH });
      const n = rand(S, Math.round(x + 20), Math.round(y + 20), 82);
      px(ctx, p.x, p.y, white ? "#ffffff" : n > 0.78 ? ICE[6] : ICE[5], 1);
    }
  }
  // --- the right side face (world x = site.x + BW)
  for (let z = 0; z <= BH; z += 1) {
    for (let y = -BD; y <= BD; y += 1.2) {
      const p = projectWorld(project, { x: site.x + BW + jx, y: site.y + y, z });
      const n = rand(S, Math.round(y + 20), Math.round(z), 83);
      px(ctx, p.x, p.y, white ? "#ffffff" : z > BH * 0.7 ? ICE[3] : n > 0.6 ? ICE[2] : ICE[1], 1);
    }
  }
  // --- the lit edges of the box
  if (!white) {
    const edge = (ax, ay, az, bx, by, bz, col) => worldLine(ctx, project, { x: ax + jx, y: ay, z: az }, { x: bx + jx, y: by, z: bz }, col, 0.95, 0.8);
    edge(site.x - BW, site.y + BD, 0, site.x - BW, site.y + BD, BH, ICE[5]);
    edge(site.x - BW, site.y + BD, BH, site.x + BW, site.y + BD, BH, "#ffffff");
    edge(site.x + BW, site.y + BD, 0, site.x + BW, site.y + BD, BH, ICE[6]);
    edge(site.x - BW, site.y + BD, 0, site.x + BW, site.y + BD, 0, ICE[4]);
    edge(site.x + BW, site.y - BD, 0, site.x + BW, site.y - BD, BH, ICE[2]);
    edge(site.x - BW, site.y - BD, BH, site.x + BW, site.y - BD, BH, ICE[5]);
  }
  // --- frost veins and trapped bubbles inside the front face (upstream `veins` / `bubbles`)
  for (let i = 0; i < 3; i += 1) {
    let x = randRange(S, 90 + i, 84, -6, 4);
    let z = randRange(S, 90 + i, 85, 6, 24);
    let a = rand(S, 90 + i, 86) * TAU;
    for (let k = 0; k < 8; k += 1) {
      a += (rand(S, 90 + i, 87 + k) - 0.5) * 1.2;
      x += Math.cos(a) * 1.5;
      z += Math.sin(a) * 1.2;
      if (x < -BW + 1 || x > BW - 1 || z < 2 || z > BH - 2) break;
      const p = projectWorld(project, { x: site.x + Math.floor(x) + jx, y: site.y + BD, z: Math.floor(z) });
      px(ctx, p.x, p.y, white ? "#ffffff" : ICE[5], 0.9);
    }
  }
  for (let i = 0; i < 5; i += 1) {
    const x = randRange(S, 120 + i, 88, -6, 5);
    const z = randRange(S, 120 + i, 89, 3, BH - 4);
    const p = projectWorld(project, { x: site.x + Math.round(x) + jx, y: site.y + BD, z: Math.round(z) });
    px(ctx, p.x, p.y, white ? "#ffffff" : ICE[6], 0.9);
  }
  // --- the crack waves growing over the face
  drawCracks(ctx, project, cracks.cracks, crackReach(t), ICE[6], 0.95);
  drawCracks(ctx, project, cracks.cracks2, crackReach2(t), ICE[5], 0.9);
  // --- the cold light inside the ice, brighter as it cracks, and the flash light
  const k = 1 - smooth(BURST, BURST + 0.4, t);
  const crk = smooth(HIT, FLASH, t);
  if (k > 0) {
    const mid = projectWorld(project, { x: site.x + jx, y: site.y, z: BH * 0.55 });
    glowPx(ctx, mid.x, mid.y, 12, ICE[4], (0.16 + 0.22 * crk) * k);
    const foot = projectWorld(project, { x: site.x, y: site.y, z: 1 });
    glowPx(ctx, foot.x, foot.y, 10, ICE[4], 0.14 * k);
  }
  if (t >= FLASH && t < BURST + 0.12) {
    const p = projectWorld(project, { x: site.x, y: site.y, z: BH * 0.55 });
    const a = 1 - clamp((t - FLASH) / 0.18);
    px(ctx, p.x, p.y, "#ffffff", a);
    sparkle(ctx, p.x, p.y, Math.round(2 + 3 * a), "#ffffff", ICE[6], a);
  }
}

/** The burst chunks: closed-form world bodies with a tumble, a landing, a skid and a crumble. */
export function panesOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const site = siteOf(resolveAnchor);
  const hit = burstOf(resolveAnchor);
  const list = [];
  // the face a chunk came from: front (y = +BD), top (z = BH) or side (x = +BW)
  const chunk = (kind, x0, x1, z0, z1, cy, tone) => {
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const dx = cx - hit.x;
    const dz = cz - hit.z;
    const len = Math.hypot(dx, dz, 1) || 1;
    const i = list.length;
    const speed = randRange(S, i, 31, 50, 150) * (0.7 + 0.3 * (1 - Math.min(1, len / 40)));
    const dirSign = rand(S, i, 32) > 0.45 ? 1 : -1;
    const vx = (dx / len) * speed * 0.9 + randRange(S, i, 33, 40, 110) + dirSign * 12;
    const vy = (cy - site.y) * 0.6 + randRange(S, i, 34, -20, 40);
    const vz = randRange(S, i, 35, 60, 200);
    const born = BURST + randRange(S, i, 36, 0, 0.03);
    const x0c = site.x + cx;
    const y0c = cy;
    const body = ballistic(born, { x0: x0c, y0: y0c, z0: Math.max(1, cz), vx, vy, vz, g: G });
    const land = body.groundAt(body.landT + 1e-6);
    const slideDir = Math.hypot(vx, vy) || 1;
    const skid = randRange(S, i, 37, 2, 9);
    list.push({
      i,
      kind,
      born,
      body,
      landT: body.landT,
      rest: { x: land.x + (vx / slideDir) * skid, y: land.y + (vy / slideDir) * skid },
      skid,
      // the chunk's own outline in world (u = x, v = z), centred on 0
      pts: [
        { u: x0 - cx, v: z0 - cz },
        { u: x1 - cx, v: z0 - cz },
        { u: x1 - cx, v: z1 - cz },
        { u: x0 - cx, v: z1 - cz },
      ],
      tone,
      spin: rand(S, i, 38) * TAU,
      spinV: randRange(S, i, 39, -9, 9),
      tumble: rand(S, i, 40) * 0.9,
      tumbleV: randRange(S, i, 41, -6, 6),
      crumbleT: body.landT + randRange(S, i, 42, 0.25, 0.6),
      size: Math.min(4, Math.max(2, Math.round(Math.max(x1 - x0, z1 - z0) / 3))),
      /** Height at t (the analytic fall, clamped to 0 from the landing time on). */
      zAt(t) {
        return body.zAt(t);
      },
    });
  };
  // front face: 4 columns x 3 rows
  for (let ix = 0; ix < 4; ix += 1) {
    for (let iz = 0; iz < 3; iz += 1) {
      chunk("front", -BW + ix * (BW / 2), -BW + (ix + 1) * (BW / 2), iz * (BH / 3), (iz + 1) * (BH / 3), site.y + BD, ix < 2 ? 4 : 3);
    }
  }
  // top face: 3 slabs
  for (let ix = 0; ix < 3; ix += 1) {
    chunk("top", -BW + ix * ((2 * BW) / 3), -BW + ((ix + 1) * 2 * BW) / 3, BH, BH, site.y, 5);
  }
  // side face: 2 slabs
  for (let iz = 0; iz < 2; iz += 1) {
    chunk("side", BW, BW, iz * (BH / 2), (iz + 1) * (BH / 2), site.y - BD, 2);
  }
  return list;
}

/** Fill a small screen-space polygon with integer pixels (used for the tumbling ice chunks). */
function fillPolyPx(ctx, pts, colour, alpha) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const x0 = Math.round(minX);
  const x1 = Math.round(maxX);
  const y0 = Math.round(minY);
  const y1 = Math.round(maxY);
  if (x1 - x0 > 24 || y1 - y0 > 24) return; // safety: never a giant fill
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const pi = pts[i];
        const pj = pts[j];
        if (pi.y > y !== pj.y > y && x < ((pj.x - pi.x) * (y - pi.y)) / (pj.y - pi.y || 1e-9) + pi.x) inside = !inside;
      }
      if (inside) px(ctx, x, y, colour, alpha);
    }
  }
}

/** Draw one chunk at time t: tumbling in the air, then lying flat on the floor as a skidding streak. */
function drawPane(ctx, project, pane, t, seed) {
  if (t < pane.born) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const size = pane.size;
  const crumble = pane.crumbleT;
  if (t >= crumble) {
    // crumbled: a couple of splinters where it lay
    const since = t - crumble;
    if (since > 0.45) return;
    const p = projectWorld(project, { x: pane.rest.x, y: pane.rest.y, z: 0.3 });
    px(ctx, p.x, p.y, ICE[2], 1 - since / 0.45);
    px(ctx, p.x + 1, p.y - 1, ICE[4], 0.8 * (1 - since / 0.45));
    return;
  }
  const z = pane.body.zAt(t);
  const flying = z > 0.6;
  const age = t - pane.born;
  if (flying) {
    const pos = pane.body.groundAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    const ang = pane.spin + pane.spinV * age;
    const tumble = pane.tumble + pane.tumbleV * age;
    const squash = Math.abs(Math.cos(tumble)) * 0.85 + 0.15;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const pts = pane.pts.map((q) => {
      const u = q.u;
      const v = -q.v * 0.85 * squash;
      return { x: p.x + u * ca - v * sa, y: p.y + u * sa + v * ca };
    });
    const tone = pane.tone;
    fillPolyPx(ctx, pts, ICE[Math.min(6, tone + 1)], 0.95);
    // a bright top edge and a white glint as it turns
    const top = pts.reduce((best, q) => (q.y < best.y ? q : best), pts[0]);
    px(ctx, top.x, top.y, "#ffffff", 0.9);
    px(ctx, top.x + 1, top.y, ICE[6], 0.8);
    if (Math.abs(Math.cos(tumble)) > 0.85 && rand(S, pane.i, Math.floor(t * 30)) > 0.6) {
      sparkle(ctx, top.x, top.y, 1, "#ffffff", ICE[6], 0.9);
    }
  } else {
    // lying on the floor: a flattened streak that slides and shrinks to nothing as it melts
    const sinceLand = t - pane.landT;
    const u = clamp(sinceLand / Math.max(0.01, crumble - pane.landT));
    const pos = pane.rest;
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.3 });
    const w = Math.max(1, Math.round(size * (1 - u * 0.5)));
    for (let d = -w; d <= w; d += 1) px(ctx, p.x + d, p.y, d === 0 ? "#ffffff" : d < 0 ? ICE[6] : ICE[4], 0.92 - u * 0.5);
    for (let d = -Math.max(1, w - 1); d <= Math.max(1, w - 1); d += 1) px(ctx, p.x + d, p.y - 1, ICE[5], 0.85 - u * 0.5);
    if (u < 0.5 && rand(S, pane.i, Math.floor(t * 10)) > 0.7) sparkle(ctx, p.x, p.y - 1, 1, "#ffffff", ICE[6], 0.8);
    // the skid scuff on the floor
    if (sinceLand < 0.6) {
      for (let d = 0; d < pane.skid; d += 2) {
        const q = projectWorld(project, { x: pos.x - d, y: pos.y, z: 0.2 });
        px(ctx, q.x, q.y, ICE[4], (1 - sinceLand / 0.6) * 0.6);
      }
    }
  }
}

/** The ice dust and the small splinters thrown by the burst. */
function drawDust(ctx, project, t, site, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = t - BURST;
  if (age < 0 || age > 1.4) return;
  // vapour / dust puffs rolling out low along the floor
  for (let i = 0; i < 16; i += 1) {
    const born = BURST + randRange(S, 200 + i, 91, 0, 0.12);
    const life = randRange(S, 200 + i, 92, 0.5, 1.1);
    const a2 = age - (born - BURST);
    if (a2 < 0 || a2 > life) continue;
    const g = a2 / life;
    const ang = rand(S, 200 + i, 93) * TAU;
    const sp = randRange(S, 200 + i, 94, 10, 80);
    const drift = (1 - Math.exp(-a2 * 2.2)) / 2.2;
    const wx = site.x + Math.cos(ang) * sp * drift;
    const wy = site.y + Math.sin(ang) * sp * drift;
    const z = Math.max(0.6, 2 + randRange(S, 200 + i, 95, 2, 12) * Math.sin(Math.min(1, g * 1.6) * Math.PI * 0.5) - a2 * a2 * 8);
    const p = projectWorld(project, { x: wx, y: wy, z });
    const rad = 2 + 3 * g;
    disc(ctx, p.x, p.y, rad, ICE[5], 0.3 * (1 - g));
    disc(ctx, p.x, p.y - 1, rad * 0.5, "#ffffff", 0.2 * (1 - g));
  }
  // fine splinters: fast 1-px chips with real z that fall and rest
  for (let i = 0; i < 22; i += 1) {
    const born = BURST + randRange(S, 300 + i, 96, 0, 0.05);
    if (t < born) continue;
    const a2 = t - born;
    const z0 = randRange(S, 300 + i, 97, 3, 26);
    const vz = randRange(S, 300 + i, 98, 30, 120);
    const ang = rand(S, 300 + i, 99) * TAU;
    const sp = randRange(S, 300 + i, 100, 30, 120);
    const tg = (vz + Math.sqrt(vz * vz + 2 * G * z0)) / G;
    const z = a2 >= tg ? 0 : Math.max(0, z0 + vz * a2 - 0.5 * G * a2 * a2);
    const px0 = site.x + Math.cos(ang) * sp * Math.min(a2, tg);
    const py0 = site.y + Math.sin(ang) * sp * Math.min(a2, tg);
    if (a2 > tg + 0.6) continue;
    const fade = a2 > tg ? 1 - (a2 - tg) / 0.6 : 1;
    const p = projectWorld(project, { x: px0, y: py0, z: Math.max(0.3, z) });
    px(ctx, p.x, p.y, rand(S, 300 + i, 101) > 0.5 ? "#ffffff" : ICE[6], fade);
  }
}

/** The floor: a frost patch under the block, the scuff marks of the sliding chunks, and the melt stain. */
function drawFloor(ctx, project, site, t, seed, panes) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = 1 - smooth(BURST + 0.6, BURST + 1.5, t);
  const residue = 0.1 + 0.4 * (1 - smooth(2.1, 2.7, t));
  const alpha = Math.max(out * 0.8, residue);
  groundDisc(ctx, project, site, FROST_R * (out > 0.03 ? 1 : 0.4), {
    step: 2,
    alphaAt: (u, wx, wy) => {
      const d = u;
      const a0 = clamp((alpha * 1.2 - d) / 0.25);
      if (a0 <= 0) return 0;
      return a0 * (0.35 + 0.45 * rand(S, Math.round(wx), Math.round(wy), 111));
    },
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 112) > 0.72 ? "#ffffff" : ICE[6]),
  });
  // frost tufts off the frozen floor
  if (out > 0.05) {
    for (let i = 0; i < 16; i += 1) {
      const a = rand(S, 140 + i, 113) * TAU;
      const d = Math.sqrt(rand(S, 140 + i, 114)) * FROST_R * 0.85;
      const hgt = 1 + Math.round(rand(S, 140 + i, 115) * 2);
      for (let j = 1; j <= hgt; j += 1) {
        const p = projectWorld(project, { x: site.x + Math.cos(a) * d, y: site.y + Math.sin(a) * d, z: j });
        px(ctx, p.x, p.y, j === hgt ? "#ffffff" : ICE[5], out);
      }
    }
  }
  // the sliding chunks scuff frost along the floor
  if (t >= BURST) {
    for (const pane of panes) {
      if (t < pane.landT) continue;
      const scuff = 1 - smooth(pane.landT, pane.landT + 0.9, t);
      if (scuff <= 0.03) continue;
      for (let d = 0; d < pane.skid; d += 1.5) {
        const p = projectWorld(project, { x: pane.rest.x - d, y: pane.rest.y, z: 0.2 });
        px(ctx, p.x, p.y, d < 1.5 ? "#ffffff" : ICE[5], scuff * 0.8);
      }
    }
  }
  // the cold light the ice kept on the floor
  const lightK = 1 - smooth(BURST, BURST + 0.5, t);
  if (lightK > 0.02) {
    const p = projectWorld(project, { x: site.x, y: site.y, z: 0.2 });
    glowPx(ctx, p.x, p.y, 18, ICE[4], 0.22 * lightK);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const clock = onceClock(Number.isFinite(t) ? t : 0, DURATION);
  if (!clock) return [];
  const time = clock.time;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const site = siteOf(resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const items = [];

  // ---- ground layer: the frost patch, scuffs and cold light ---------------------------------------
  const panes = time >= BURST ? panesOf(resolveAnchor, seed) : [];
  items.push(groundItem("ice-shatter-frost", groundPoint, (ctx, project) => drawFloor(ctx, project, site, time, seed, panes)));

  // ---- world layer: the block (with its cracks), the chunks, the dust ------------------------------
  if (time < BURST) {
    const crackGeom = cracksOf(resolveAnchor, seed);
    items.push(worldItem("ice-shatter-block", groundPoint, (ctx, project) => drawBlock(ctx, project, site, time, seed, crackGeom)));
    // the crack waves are drawn on the block's front face, in world (x, z)
    if (time >= HIT) {
      const { cracks, cracks2 } = crackGeom;
      items.push(
        worldItem("ice-shatter-cracks", groundPoint, (ctx, project) => {
          drawCracks(ctx, project, cracks, crackReach(time), ICE[6], 0.95);
          drawCracks(ctx, project, cracks2, crackReach2(time), ICE[5], 0.9);
        }),
      );
    }
  } else {
    // the chunks split into ground-depth buckets so the host interleaves them with the actor
    const BANDS = 3;
    const bands = Array.from({ length: BANDS }, (_, b) => ({ b, panes: [] }));
    for (const pane of panes) {
      const b = clamp(Math.floor(((pane.rest.y - site.y) / 90 + 0.5) * BANDS), 0, BANDS - 1);
      bands[b].panes.push(pane);
    }
    for (const band of bands) {
      if (!band.panes.length) continue;
      const bandY = site.y + ((band.b + 0.5) / BANDS - 0.5) * 90;
      items.push(
        worldItem(`ice-shatter-panes-${band.b}`, { x: site.x, y: bandY }, (ctx, project) => {
          for (const pane of band.panes) drawPane(ctx, project, pane, time, seed);
        }),
      );
    }
    items.push(worldItem("ice-shatter-dust", groundPoint, (ctx, project) => drawDust(ctx, project, time, site, seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx ice/ice-shatter, MIT) for the horizontal reference canvas. */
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

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ hit: HIT, crack2: CRACK2, shiver: SHIVER, flash: FLASH, burst: BURST, duration: DURATION, halfWidth: BW, halfDepth: BD, height: BH, gravity: G, frostRadius: FROST_R }),
  siteOf,
  burstOf,
  crackReach,
  crackReach2,
  joltAt,
  cracksOf,
  panesOf,
  fillPolyPx,
});