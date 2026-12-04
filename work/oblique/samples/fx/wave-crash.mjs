// Sample — pixelfx water/wave-crash, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/water/wave-crash.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the lip's crescent follows Sprite Fusion's open-source slash, MIT,
// Hugo Duprez). Beats kept: a swell rolls in and steepens, its lip throws forward and curls over, at 1.2 s the lip
// lands and the wave crashes into a burst of white foam and spray, then the whitewater surges on and fades to lace.
// The 3.2 s one-shot timeline is unchanged.
//
// Oblique rebuild:
//   * the swell runs along the caster's ground `facing` from the `caster.feet@0` anchor; every part of the wall is
//     a world-plane line band perpendicular to `facing` (a real ground width, not a screen ellipse) plus a real
//     height z, all projected through the host `project`;
//   * the reach is remapped to the frame available along the chosen direction (`reachOf`), so the wave always
//     crashes inside the visible ground area instead of running off a side of the 320x180 card;
//   * the crash spray is a set of closed-form ballistic droplets with a real z: they are born when the lip lands,
//     arc out and are at z = 0 exactly from their landing time on (asserted by the suite);
//   * the foam billows / mist are closed-form puffs (no per-frame simulation), the lacy whitewater residue is a
//     world-plane dither, and the whole effect fades out before the duration;
//   * one-shot identity preserved: empty at/after 3.2 s, the wet foam residue is the last content.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  disc,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  normalizeFacing,
  novaOrigin,
  onceClock,
  projectWorld,
  px,
  rand,
  randRange,
  rect,
  rightOf,
  sanitizeSeed,
  smooth,
  sparkle,
  tabulate,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/water/wave-crash.js";

export const id = "wave-crash";
export const name = "碎浪冲击";
export const referenceEffectId = "pixelfx:water/wave-crash";
export const duration = 3.2;
export const loop = false;
export const defaultSeed = 6;
export const description =
  "沿朝向前进的地面水墙：施法者脚下起浪、浪唇前抛翻卷 → 1.2s 浪唇砸落、白沫与水花爆开 → 白水继续前涌、泡沫billow与水雾扩散 → 退成湿痕蕾丝边；水滴真实 z 抛物线、浪墙有真实地面宽度与高度。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "脚下起涌" },
  { t: 0.62, label: "浪唇开始前抛" },
  { t: 0.95, label: "浪墙最高 / 翻卷" },
  { t: 1.2, label: "砸落崩碎：白沫与水花" },
  { t: 1.65, label: "白水继续前涌" },
  { t: 2.35, label: "泡沫消散" },
  { t: 3.1, label: "湿痕收尾" },
]);

// ---- timeline (seconds; mirrors upstream wave-crash.js) ------------------------------------------
const DURATION = 3.2;
const CRASH = 1.2; // the lip lands and the wave crashes
const LIP0 = 0.62; // the lip starts to throw
const Z = 1 / 0.85; // upstream design px of height -> world z
const GRAV = 820 * Z; // upstream G = 820 px/s^2
const HALF = 46; // lateral half width of the wall (world units)
const LAT_W = 40; // lateral sigma of the crescent (how far the crest tapers to its ends)
const SURGE = 28; // how far the whitewater runs on past the crash point
const FRAME = { x: [-152, 152], y: [-114, 114] }; // visible ground area (kept inside the 320x180 card)

const WATER = fitPalette(PAL.water, 8);
const FOAM = fitPalette(PAL.foam, 7);

const inOutSine = (u) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(u));

/** The wave's origin: the caster's feet when the cast began. */
export function originOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

/**
 * The crash distance along `facing`: remapped so the whole wall stays inside the visible ground area. A fixed
 * 3.2 s reach would run off the west side of the card from the caster's built-in feet position, so the reach is the
 * distance to the frame edge along the cast direction (clamped to 56..92 world units).
 */
export function reachOf(origin, facing = { x: 1, y: 0 }) {
  const f = normalizeFacing(facing);
  let room = Infinity;
  if (Math.abs(f.x) > 1e-6) room = Math.min(room, (f.x > 0 ? FRAME.x[1] - origin.x : FRAME.x[0] - origin.x) / f.x);
  if (Math.abs(f.y) > 1e-6) room = Math.min(room, (f.y > 0 ? FRAME.y[1] - origin.y : FRAME.y[0] - origin.y) / f.y);
  return clamp(room - 18, 56, 92);
}

/** The crashing point: the lip's landing point on the ground. */
export function crashPointOf(origin, facing, reach) {
  const f = normalizeFacing(facing);
  return { x: origin.x + f.x * reach, y: origin.y + f.y * reach, z: 0 };
}

/** The advancing front distance (world units) along `facing`: roll-in before the crash, whitewater surge after. */
export function frontRadius(t, reach) {
  if (t < CRASH) return reach * inOutSine(t / CRASH);
  return reach + SURGE * ease.outCubic(clamp((t - CRASH) / 1.4));
}

/** The crest height (world z) over time — upstream `crestH`, scaled by 1/0.85 so the projected size matches. */
export function crestHeight(t) {
  if (t < CRASH) return (5 + 33 * inOutSine(clamp(t / (CRASH * 0.92)))) * Z;
  return (38 * (1 - ease.outCubic(clamp((t - CRASH) / 0.45))) + 5 * (1 - smooth(CRASH, CRASH + 1.6, t))) * Z;
}

/** The steep face width (lateral sigma) over time — upstream `faceW`. */
export function faceWidth(t) {
  return t < CRASH ? 24 - 16 * smooth(0.3, CRASH, t) : 8 + 14 * smooth(CRASH, CRASH + 0.6, t);
}

/** The lip's throw progress (0 = not thrown, 1 = tip at the water) — upstream `lipK`. */
export const lipK = (t) => clamp((t - LIP0) / (CRASH - LIP0));

/** The wall's crest height at lateral offset s at time t (a crescent: highest at the centre). */
export function wallHeight(t, s) {
  return crestHeight(t) * Math.exp(-((s / LAT_W) ** 2));
}

/** A world point on the wall's base, `back` units behind the front, at lateral offset s (used by draw + suite). */
export function wallPoint(origin, facing, reach, t, s, back = 0) {
  const f = normalizeFacing(facing);
  const r = rightOf(f);
  const d = frontRadius(t, reach) - back;
  return { x: origin.x + f.x * d + r.x * s, y: origin.y + f.y * d + r.y * s, z: 0 };
}

// ---- deterministic particle tables --------------------------------------------------------------

/** The crash spray: 46 fast droplets thrown forward/up + 14 shot straight up (upstream crash sequence). */
export function sprayOf(origin, facing, reach, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const r = rightOf(f);
  const crash = crashPointOf(origin, facing, reach);
  const out = [];
  for (let i = 0; i < 46; i += 1) {
    const a = randRange(S, i, 101, -0.9, 0.6) * Math.PI;
    const v = randRange(S, i, 102, 30, 120);
    const vf = Math.cos(a) * v * 0.85 + 18;
    const vl = Math.sin(a) * v * 0.5;
    const z0 = randRange(S, i, 103, 2, 8);
    const born = CRASH + randRange(S, i, 104, 0, 0.1);
    const body = ballistic(born, {
      x0: crash.x + r.x * randRange(S, i, 105, -6, 6),
      y0: crash.y + r.y * randRange(S, i, 105, -6, 6),
      z0,
      vx: f.x * vf + r.x * vl,
      vy: f.y * vf + r.y * vl,
      vz: randRange(S, i, 106, 120, 320) * Z,
      g: GRAV,
    });
    out.push({ kind: "spray", born, body, landT: body.landT, size: rand(S, i, 107) > 0.85 ? 2 : 1 });
  }
  for (let i = 0; i < 14; i += 1) {
    const vf = randRange(S, 60 + i, 111, -15, 25);
    const vl = randRange(S, 60 + i, 112, -8, 8);
    const z0 = randRange(S, 60 + i, 113, 2, 6);
    const born = CRASH + randRange(S, 60 + i, 114, 0.04, 0.16);
    const body = ballistic(born, {
      x0: crash.x,
      y0: crash.y,
      z0,
      vx: f.x * vf + r.x * vl,
      vy: f.y * vf + r.y * vl,
      vz: randRange(S, 60 + i, 115, 220, 300) * Z,
      g: GRAV,
    });
    out.push({ kind: "spit", born, body, landT: body.landT, size: 1 });
  }
  return out.map((q) => ({ ...q, zAt: (t) => q.body.zAt(t) }));
}

/** The foam billows thrown out by the crash: closed-form puffs that swell, drift and settle. */
export function billowsOf(origin, facing, reach, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const r = rightOf(f);
  const crash = crashPointOf(origin, facing, reach);
  return tabulate(S, 30, 130, (rr) => {
    const lat = rr.range(-14, 12);
    const fwd = rr.range(-6, 10);
    return {
      born: CRASH + rr.range(0, 0.14),
      x0: crash.x + f.x * fwd + r.x * lat,
      y0: crash.y + f.y * fwd + r.y * lat,
      vf: rr.range(-0.5, 2.6),
      vl: rr.range(-1.6, 1.6),
      rise: rr.range(8, 22),
      life: rr.range(0.4, 0.95),
      r0: rr.range(1, 2),
      r1: rr.range(1.8, 4.2),
    };
  });
}

/** The mist that hangs over the burst. */
export function mistOf(origin, facing, reach, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const r = rightOf(f);
  const crash = crashPointOf(origin, facing, reach);
  return tabulate(S, 12, 170, (rr) => ({
    born: CRASH + rr.range(0, 0.2),
    x0: crash.x + f.x * rr.range(-10, 14) + r.x * rr.range(-10, 10),
    y0: crash.y + f.y * rr.range(-10, 14) + r.y * rr.range(-10, 10),
    vf: rr.range(-0.3, 2.2),
    vl: rr.range(-0.8, 0.8),
    life: rr.range(1.1, 1.7),
    r0: 3,
    r1: rr.range(9, 15),
  }));
}

/** The rings kicked out at the crash point (projected world circles). */
export function ringsOf() {
  return [
    { r0: 6, r1: 40, life: 1.2, delay: 0, k: 1.1, hot: 0.12 },
    { r0: 3, r1: 24, life: 0.9, delay: 0.12, k: 0.8, hot: 0.15 },
  ];
}

// ---- drawing ------------------------------------------------------------------------------------

/** The wet ground the wave rolls over: dark water band + lit surface line + lacy residue behind it. */
function drawSea(ctx, project, origin, facing, reach, t, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const r = rightOf(f);
  const front = Math.min(frontRadius(t, reach), reach + SURGE);
  // the sea fades out with the surge but keeps a wet sheen on the trail as the last content before the clear frame
  // the cast starts from a calm sea: a short lead-in so the very first frame already has a faint swell on it
  const fade = smooth(-0.22, 0.3, t) * (1 - 0.82 * smooth(DURATION - 0.7, DURATION - 0.15, t));
  const wetEnd = Math.max(8, front + 6);
  // the wet trail: a world-plane band sampled across the direction of travel
  for (let d = 0; d <= wetEnd; d += 4) {
    const lateralEdge = 10 + d * 0.42;
    for (let s = -lateralEdge; s <= lateralEdge; s += 4) {
      const wp = { x: origin.x + f.x * d + r.x * s, y: origin.y + f.y * d + r.y * s };
      const edge = 1 - Math.abs(s) / (lateralEdge + 1);
      if (edge <= 0.05) continue;
      const n = rand(S, Math.round(wp.x * 0.5), Math.round(wp.y * 0.5), 201);
      const asurf = fade * edge * (0.55 + 0.3 * n);
      if (asurf < 0.03) continue;
      const p = projectWorld(project, { x: wp.x, y: wp.y, z: 0.2 });
      if (asurf < 0.6 && rand(S, Math.round(wp.x * 0.5), Math.round(wp.y * 0.5), 202) > asurf) continue;
      px(ctx, p.x, p.y, n > 0.72 ? WATER[3] : n > 0.3 ? WATER[2] : WATER[1], 1);
    }
  }
  // a wet sheen down the middle of the trail, the very last thing to dry
  for (let d = 0; d <= Math.min(46, front + 4); d += 1.5) {
    const wp = { x: origin.x + f.x * d, y: origin.y + f.y * d };
    const p = projectWorld(project, { x: wp.x, y: wp.y, z: 0.2 });
    px(ctx, p.x, p.y, d < 8 ? WATER[4] : WATER[3], 0.55 * fade);
  }
  // the wave's ground footprint: a crescent band of dark water with a white foam leading edge, so the swell
  // still has a readable ground shape when the cast direction points away from the camera
  if (front > 1) {
    const camber = (lat) => 3.5 * (lat / HALF) * (lat / HALF);
    for (let s = -HALF; s <= HALF; s += 2) {
      const latEnv = Math.exp(-((s / LAT_W) ** 2));
      if (latEnv < 0.08) continue;
      const lead = front + camber(s);
      for (let dd = 0; dd <= 10; dd += 2) {
        const wp = { x: origin.x + f.x * (lead - dd) + r.x * s, y: origin.y + f.y * (lead - dd) + r.y * s };
        const p = projectWorld(project, { x: wp.x, y: wp.y, z: 0.25 });
        const foamEdge = dd < 2.5;
        const n = rand(S, Math.round(s * 2), Math.round(dd), 241);
        const col = foamEdge ? (n > 0.45 ? "#ffffff" : FOAM[6]) : n > 0.7 ? WATER[4] : WATER[3];
        px(ctx, p.x, p.y, col, fade * latEnv * (dd === 0 ? 1 : 0.75));
      }
    }
  }
  // the lit surface line at the front and the glints sliding along it
  if (front > 1) {
    for (let s = -HALF * 0.92; s <= HALF * 0.92; s += 2.4) {
      const edge = 1 - Math.abs(s) / (HALF * 0.95);
      if (edge <= 0.05) continue;
      const wp = { x: origin.x + f.x * front + r.x * s, y: origin.y + f.y * front + r.y * s };
      const p = projectWorld(project, { x: wp.x, y: wp.y, z: 0.3 });
      const glitter = rand(S, Math.round(s * 2), Math.round(t * 30), 203);
      px(ctx, p.x, p.y, glitter > 0.5 ? WATER[6] : WATER[4], fade * edge);
      // lacy whitewater left behind the surge (upstream `lace`): a dither net along the trail
      if (t > CRASH) {
        for (let b = 0; b < 3; b += 1) {
          const back = 4 + b * 7;
          const dd = front - back;
          if (dd < 0) continue;
          const wp2 = { x: origin.x + f.x * dd + r.x * s, y: origin.y + f.y * dd + r.y * s };
          const net = Math.abs(Math.sin(wp2.x * 0.35 + wp2.y * 0.21 + t * 0.8) * Math.cos(wp2.y * 0.4 - t * 0.6));
          const k = (1 - smooth(CRASH + 0.4, DURATION - 0.6, t)) * 0.9;
          if (net > 0.72 - k * 0.12) {
            const q = projectWorld(project, { x: wp2.x, y: wp2.y, z: 0.3 });
            px(ctx, q.x, q.y, net > 0.82 ? "#ffffff" : FOAM[5], fade * edge * k);
          }
        }
      }
    }
  }
}

/** The body of the swell/wall: a crescent perpendicular to `facing`, row by row up world z. */
function drawWall(ctx, project, origin, facing, reach, t, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalizeFacing(facing);
  const front = frontRadius(t, reach);
  const fade = smooth(-0.22, 0.3, t) * (1 - smooth(DURATION - 0.7, DURATION - 0.1, t));
  if (fade <= 0.01) return;
  const A = crestHeight(t);
  // the swell: a solid water curtain standing on the ground crescent — one vertical slab per lateral sample, three
  // fills each (deep body / lit face / white crest), so the wall reads as a volume from every cast direction.
  const camber = (lat) => 3.5 * (lat / HALF) * (lat / HALF);
  const frames = Math.round(t * 30);
  for (let s = -HALF; s <= HALF; s += 2) {
    const ch = wallHeight(t, s);
    if (ch < 0.9) continue;
    const base = wallPoint(origin, facing, reach, t, s, -camber(s));
    const pFoot = projectWorld(project, { x: base.x, y: base.y, z: 0 });
    const pTop = projectWorld(project, { x: base.x, y: base.y, z: ch });
    const X = Math.round(pTop.x);
    const top = Math.round(pTop.y);
    const bottom = Math.round(pFoot.y);
    const height = bottom - top;
    if (height >= 3) {
      const mid = top + Math.round(height * 0.45);
      rect(ctx, X, mid, 1, bottom - mid, WATER[3], fade * 0.95);
      rect(ctx, X, top + 1, 1, Math.max(1, mid - top - 1), WATER[5], fade * 0.95);
      px(ctx, X, top, "#ffffff", fade);
      // churn / foam running down the lit face
      const n = rand(S, Math.round(s * 2), frames, 221);
      if (n > 0.6) px(ctx, X, mid, FOAM[6], fade * 0.9);
      if (n > 0.85) px(ctx, X + (n > 0.93 ? 1 : -1), top + Math.round(height * 0.25), WATER[6], fade * 0.8);
    } else {
      px(ctx, X, top, WATER[6], fade);
    }
  }
  // wind tears fine spray off the crest while the wave stands
  if (A > 6) {
    for (let i = 0; i < 30; i += 1) {
      const si = -HALF + (i / 29) * 2 * HALF;
      const period = 0.38 + rand(S, i, 231) * 0.18;
      const age = (((t + rand(S, i, 232) * period) % period) + period) % period;
      const h = wallHeight(t, si);
      if (h < 6) continue;
      const up = age * 26 - 0.5 * 70 * age * age;
      if (up < 0) continue;
      const wp = wallPoint(origin, facing, reach, t, si, -camber(si));
      const p = projectWorld(project, { x: wp.x, y: wp.y, z: 0.3 + h + up });
      px(ctx, p.x, p.y, age < 0.12 ? "#ffffff" : WATER[6], fade * (1 - age / 0.5));
    }
  }
  // the lip thrown forward off the crest before it lands (a thick curved arc, white outside / tinted under)
  const k = lipK(t);
  if (k > 0 && t < CRASH) {
    const lipN = 40;
    for (let i = 0; i <= lipN; i += 1) {
      const s = i / lipN;
      const dist = front + 1 + s * 30 * Math.pow(k, 0.8);
      const z = Math.max(0.4, A + 4 * s * (1 - s) * (1 + 4 * k) - s * s * A * ease.inQuad(k) * 0.98);
      const thick = Math.max(1, (11 - 8.5 * s) * (0.5 + 0.5 * k));
      const wp = { x: origin.x + f.x * dist, y: origin.y + f.y * dist };
      const p = projectWorld(project, { x: wp.x, y: wp.y, z });
      for (let th = 0; th < Math.min(4, Math.ceil(thick)); th += 1) {
        const col = th === 0 ? "#ffffff" : th < 2 ? WATER[7] : th < 3 ? WATER[5] : WATER[3];
        px(ctx, p.x, p.y - th, col, fade);
      }
      glowPx(ctx, p.x, p.y, 5, WATER[5], 0.22 * k * fade);
    }
    // the tip glints as it throws
    const tip = projectWorld(project, { x: origin.x + f.x * (front + 31 * Math.pow(k, 0.8)), y: origin.y + f.y * (front + 31 * Math.pow(k, 0.8)), z: A });
    if (k > 0.55) sparkle(ctx, tip.x, tip.y, Math.round(6 * Math.sin(Math.PI * ((k - 0.55) / 0.45))), FOAM[6], WATER[5], 0.5);
  }
  // the crash: a white burst where the lip lands
  const fAge = (t - CRASH) / 0.08;
  if (fAge >= 0 && fAge < 1) {
    const crash = crashPointOf(origin, facing, reach);
    const p = projectWorld(project, { x: crash.x, y: crash.y, z: 4 });
    disc(ctx, p.x, p.y, 8 * (1 - fAge * 0.4), "#ffffff", 1);
    groundDisc(ctx, project, crash, 14, { step: 1, alphaAt: (u) => (u < 0.6 ? 1 : 0.7), colorAt: (u) => (u < 0.6 ? "#ffffff" : WATER[6]) });
  }
}

/** The wet rings kicked out by the crash. */
function drawCrashRings(ctx, project, origin, facing, reach, t) {
  const crash = crashPointOf(origin, facing, reach);
  for (let i = 0; i < ringsOf().length; i += 1) {
    const ring = ringsOf()[i];
    const age = t - CRASH - ring.delay;
    if (age < 0 || age > ring.life) continue;
    const u = clamp(age / ring.life);
    const rad = ring.r0 + (ring.r1 - ring.r0) * (1 - Math.pow(1 - u, 2.6));
    const k = ring.k * Math.pow(1 - u, 1.7) * Math.min(1, age / 0.06);
    const m = Math.max(16, Math.ceil(rad * 1.6));
    for (let a = 0; a < m; a += 1) {
      const ang = (a / m) * TAU;
      const rr = rad + 0.8 * Math.sin(ang * 3 + i * 1.9);
      const p = projectWorld(project, { x: crash.x + Math.cos(ang) * rr, y: crash.y + Math.sin(ang) * rr, z: 0.3 });
      const lit = k * (Math.sin(ang) > 0 ? 1 : 0.7);
      if (lit < 0.1) continue;
      px(ctx, p.x, p.y, age < ring.hot && Math.sin(ang) > 0 ? "#ffffff" : lit > 0.55 ? FOAM[6] : WATER[6], Math.min(1, lit));
    }
  }
}

/** The crash spray: closed-form droplet bodies with a real z, plus their plinks. */
function drawSpray(ctx, project, origin, facing, reach, t, seed) {
  for (const q of sprayOf(origin, facing, reach, seed)) {
    if (t < q.born) continue;
    const z = q.zAt(t);
    const pos = q.body.groundAt(t);
    if (z > 0.3) {
      const p = projectWorld(project, { x: pos.x, y: pos.y, z });
      const prev = q.body.prevAt(t, 0.033);
      const qp = projectWorld(project, { x: prev.x, y: prev.y, z: Math.max(0.2, prev.z) });
      px(ctx, qp.x, qp.y, WATER[4], 0.55);
      px(ctx, p.x, p.y, q.size > 1 ? "#ffffff" : WATER[6], 1);
      if (q.size > 1) px(ctx, p.x, p.y - 1, "#ffffff", 0.9);
    } else {
      const since = t - q.landT;
      if (since < 0.12) {
        const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.3 });
        if (since < 0.05) px(ctx, p.x, p.y, "#ffffff", 1 - since / 0.05);
        glowPx(ctx, p.x, p.y, 4, WATER[5], 0.25 * (1 - since / 0.12));
      }
    }
  }
}

/** The foam billows and the mist of the crash. */
function drawFoamClouds(ctx, project, origin, facing, reach, t, seed) {
  for (const b of billowsOf(origin, facing, reach, seed)) {
    const age = t - b.born;
    if (age < 0 || age > b.life) continue;
    const g = age / b.life;
    const k = ease.outCubic(g);
    const fwd = b.vf * age * 6;
    const lat = b.vl * age * 4;
    const f = normalizeFacing(facing);
    const r = rightOf(f);
    const wx = b.x0 + f.x * fwd + r.x * lat;
    const wy = b.y0 + f.y * fwd + r.y * lat;
    const z = Math.max(0.6, 1 + b.rise * Math.sin(Math.min(1, g * 1.4) * Math.PI * 0.6) - age * age * 26);
    const rad = (b.r0 + (b.r1 - b.r0) * k) * (1 - smooth(0.7, 1, g));
    if (rad < 0.6) continue;
    const p = projectWorld(project, { x: wx, y: wy, z });
    const a = 0.42 * (1 - g);
    disc(ctx, p.x, p.y, rad * 1.5, WATER[4], a * 0.6);
    disc(ctx, p.x, p.y, rad, FOAM[5], a);
    disc(ctx, p.x - rad * 0.3, p.y - rad * 0.32, rad * 0.5, "#ffffff", a * 0.7);
  }
  for (const m of mistOf(origin, facing, reach, seed)) {
    const age = t - m.born;
    if (age < 0 || age > m.life) continue;
    const g = age / m.life;
    const f = normalizeFacing(facing);
    const r = rightOf(f);
    const wx = m.x0 + f.x * m.vf * age * 6 + r.x * m.vl * age * 4;
    const wy = m.y0 + f.y * m.vf * age * 6 + r.y * m.vl * age * 4;
    const rad = m.r0 + (m.r1 - m.r0) * (1 - Math.pow(1 - g, 2.2));
    const p = projectWorld(project, { x: wx, y: wy, z: 3 + age * 5 });
    disc(ctx, p.x, p.y, rad, FOAM[4], 0.2 * (1 - g) * Math.min(1, age / 0.15));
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
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const origin = originOf(options.resolveAnchor);
  const reach = reachOf(origin, facing);
  const front = frontRadius(time, reach);
  const anchor = { x: origin.x + facing.x * front, y: origin.y + facing.y * front };
  const items = [];

  // ---- ground layer: the sea it rolls over, then the crash rings ----------------------------------
  items.push(groundItem("wave-crash-sea", { x: origin.x, y: origin.y }, (ctx, project) => drawSea(ctx, project, origin, facing, reach, time, seed)));
  items.push(groundItem("wave-crash-rings", { x: origin.x, y: origin.y }, (ctx, project) => drawCrashRings(ctx, project, origin, facing, reach, time)));

  // ---- world layer: the wall, the spray, the foam clouds ------------------------------------------
  items.push(worldItem("wave-crash-wall", anchor, (ctx, project) => drawWall(ctx, project, origin, facing, reach, time, seed)));
  if (time >= CRASH && time < DURATION - 0.6) {
    items.push(worldItem("wave-crash-spray", anchor, (ctx, project) => drawSpray(ctx, project, origin, facing, reach, time, seed)));
  }
  if (time >= CRASH && time < CRASH + 1.9) {
    items.push(worldItem("wave-crash-foam", anchor, (ctx, project) => drawFoamClouds(ctx, project, origin, facing, reach, time, seed)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx water/wave-crash, MIT) for the horizontal reference canvas. */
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
  timeline: Object.freeze({ duration: DURATION, crash: CRASH, lip0: LIP0, surge: SURGE, halfWidth: HALF, gravity: GRAV }),
  originOf,
  reachOf,
  crashPointOf,
  frontRadius,
  crestHeight,
  faceWidth,
  lipK,
  wallHeight,
  wallPoint,
  sprayOf,
  billowsOf,
  mistOf,
  ringsOf,
});