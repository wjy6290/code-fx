// Sample — Pixelfx shadow/black-hole, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/shadow/black-hole.js` at 5294518c (vendored copy, MIT; see
// ../vendor/pixelfx/PROVENANCE.md). Beats kept: a black hole with a turning tilted disk of banded rings, the far
// side of the disk bent up over the top of the shadow (gravitational lensing), a pulsing photon ring, pebbles
// torn off the floor rising into the disk, and debris spiralling in on shrinking radii that stretches into hot
// streaks and is swallowed at the ring.
//
// Oblique rebuild:
//   * the hole is a *world object* hovering just above the target's feet (the target's feet anchor at t=0 is the
//     only anchor queried, so the hole stays fixed in space). Its disk is a true 3D plane: a point is
//     `centre + r*cos(theta)*ex + r*sin(theta)*(cos(TILT)*ey + sin(TILT)*ez)`. The host projection is affine, so
//     the screen-space basis of that plane is derived from `project(...)` probes and inverted per pixel — the disk
//     is rasterised by solving for (r, theta) at every design pixel, no approximated on-screen ellipse;
//   * the disk is split by the sign of `sin(theta)` into two world items: the far half (behind, drawn before the
//     scene actors, with the lensing arch) and the near half (in front, drawn after them). Each half is anchored
//     at a ground point placed behind / in front of the actors, so the host's depth sort interleaves them with
//     the caster and target sprites — the front/back structure is readable occlusion, not a flat overlay;
//   * debris orbits are closed-form functions of the loop phase: radius shrinks monotonically with phase
//     (`debug.debrisAt` exposes it), the angle winds in and the piece is swallowed at the photon ring; pebbles
//     rise from the floor into the disk plane. Everything is world-space and projected;
//   * seamless 4 s loop: frame time is quantised to whole milliseconds and reduced modulo the cycle, and every
//     persistent motion (disk rotation, pulse) uses integer frequencies per loop.

import { TAU, clamp, fitPalette, mixHex, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, disc, glowPx, groundDisc, groundRing, linePx, pixel, projectWorld, px, ringPx, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/shadow/black-hole.js";

export const id = "black-hole";
export const name = "黑洞";
export const referenceEffectId = "pixelfx:shadow/black-hole";
export const duration = 4;
export const loop = true;
export const defaultSeed = 4;
export const description = "悬浮在受击者脚点上方的黑洞：倾斜吸积盘按屏幕仿射逆映射逐像素绘制，近半在角色前、远半在角色后，碎石沿收缩半径螺旋落入并两次脉冲闪烁，4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.5, label: "吸积盘展开" },
  { t: 1.15, label: "碎石旋入" },
  { t: 2.0, label: "脉冲吞咽" },
  { t: 2.75, label: "近侧光束掠过角色" },
  { t: 3.4, label: "远侧拱起 / 透镜弧" },
  { t: 3.94, label: "循环接缝" },
]);

// ---- loop-safe frame time ------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe frame time: quantised to whole ms, reduced modulo the cycle. frameAt(t) === frameAt(t + k*duration). */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

// ---- geometry constants --------------------------------------------------------------------------
// The hole hangs this far behind / above the target's feet: it is a fixed world object, and the offset makes the
// disc's near half cross the target's legs while its far half passes behind the upper body.
const CENTER_OFFSET = Object.freeze({ y: -12, z: 6 });
const TILT = 0.22; // the disk plane is pitched up by this angle (radians) — its far side lifts toward the viewer
const CT = Math.cos(TILT);
const ST = Math.sin(TILT);
const RS = 8.5; // event-horizon (shadow) radius, world units
const RING = 9.9; // photon ring radius
const ROUT = 36; // outer disk radius
const DR = 30; // ground-point offset that puts the far/near halves behind/in front of the scene actors
const ROCK = fitPalette(
  Array.isArray(original.meta.options?.rock) ? original.meta.options.rock : ["#120d1c", "#2e2440", "#544468", "#857399"],
  4,
);
const VOID = fitPalette(
  Array.isArray(original.meta.options?.palette)
    ? original.meta.options.palette
    : ["#06040b", "#150c26", "#2a1150", "#461a84", "#6f2cc0", "#9d5cec", "#cfa6ff", "#f6eaff"],
  8,
);
const ICE = "#e4f7ff";

// banded rings of the accretion disk: inner rings hotter, each turns a whole number of times per loop
const BANDS = Object.freeze([
  Object.freeze({ r0: 10.0, r1: 14.5, n: 5, hot: 1.35, k: 0.3 }),
  Object.freeze({ r0: 15.0, r1: 20.5, n: 3, hot: 0.92, k: 1.9 }),
  Object.freeze({ r0: 21.5, r1: 28.0, n: 2, hot: 0.64, k: 3.7 }),
  Object.freeze({ r0: 29.0, r1: ROUT, n: 1, hot: 0.42, k: 5.2 }),
]);

// ---- world-space disk ----------------------------------------------------------------------------

const fallbackFeet = { x: 60, y: -20, z: 0 };

/** Fixed world centre of the hole: the target's feet at t=0, shifted back and lifted. */
export function centerOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "target", "feet", 0, fallbackFeet);
  return { x: feet.x, y: feet.y + CENTER_OFFSET.y, z: CENTER_OFFSET.z };
}

/** A point on the tilted disk plane: r world units out at disk angle theta (theta=+pi/2 = near side). */
export function discPoint(center, r, theta) {
  const u = r * Math.cos(theta);
  const v = r * Math.sin(theta);
  return { x: center.x + u, y: center.y + v * CT, z: center.z + v * ST };
}

/**
 * Screen-space basis of the disk plane, derived from the host `project` (affine): screen = p0 + u*U + v*V, where
 * u = r*cos(theta), v = r*sin(theta). Also returns the inverse `det` used to solve (u, v) for every design pixel.
 */
export function discFrame(project, center) {
  const p0 = projectWorld(project, center);
  const ax = projectWorld(project, { x: center.x + 1, y: center.y, z: center.z });
  const ay = projectWorld(project, { x: center.x, y: center.y + 1, z: center.z });
  const az = projectWorld(project, { x: center.x, y: center.y, z: center.z + 1 });
  const sx = { x: ax.x - p0.x, y: ax.y - p0.y };
  const sy = { x: ay.x - p0.x, y: ay.y - p0.y };
  const sz = { x: az.x - p0.x, y: az.y - p0.y };
  const U = sx;
  const V = { x: sy.x * CT + sz.x * ST, y: sy.y * CT + sz.y * ST };
  return { p0, U, V, det: U.x * V.y - U.y * V.x };
}

/** Invert the disk plane at a design pixel centre: returns { u, v, r, theta } or null when degenerate. */
export function discSolve(frame, screenX, screenY) {
  if (!(Math.abs(frame.det) > 1e-9)) return null;
  const dx = screenX + 0.5 - frame.p0.x;
  const dy = screenY + 0.5 - frame.p0.y;
  const u = (dx * frame.V.y - dy * frame.V.x) / frame.det;
  const v = (frame.U.x * dy - frame.U.y * dx) / frame.det;
  return { u, v, r: Math.hypot(u, v), theta: Math.atan2(v, u) };
}

// ---- disk tone (upstream band/streak recipe, in disk-plane coordinates) ---------------------------

/** Brightness of the disk at disk-plane radius r / angle theta / loop phase; null where there is no band. */
export function discTone(r, theta, phase) {
  for (const band of BANDS) {
    if (r < band.r0 || r > band.r1) continue;
    const w = (r - band.r0) / (band.r1 - band.r0);
    const ph = theta - TAU * band.n * phase; // whole turns per loop: the pattern closes on the seam
    const streak = 0.62 + 0.22 * Math.cos(7 * ph + r * 0.8 + band.k) + 0.16 * Math.cos(13 * ph - r * 1.6 + band.k * 2);
    const lane = 0.72 + 0.28 * Math.cos(r * 2.3 + band.k);
    const edge = smooth(0, 0.18, w) * (1 - smooth(0.78, 1, w));
    return { i: band.hot * streak * lane * (0.35 + 0.65 * edge), dop: -Math.cos(theta) };
  }
  return null;
}

/** Two gulps per loop (integer frequency), used to brighten the ring/disk as debris is swallowed. */
export function pulseAt(phase) {
  return Math.max(0, Math.cos(TAU * 2 * phase)) ** 12;
}

// ---- debris / pebbles ----------------------------------------------------------------------------

const DEBRIS_COUNT = 14;
const frac = (x) => ((x % 1) + 1) % 1;

/**
 * The spiralling debris at a loop phase. radius = RS + 1.2 + (rho0 - RS - 1.2) * (1-u)^1.5 shrinks strictly with
 * the debris' own progress u, and u advances linearly with the loop phase (no state, no cross-frame history).
 */
export function debrisState(center, phase, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < DEBRIS_COUNT; i += 1) {
    const spawns = rand(S, i, 1) > 0.5 ? 2 : 1; // how many times this piece is re-born per loop
    const offset = randRange(S, i, 2, 0.12, 0.55);
    const u = frac(phase * spawns + offset);
    const rho0 = randRange(S, i, 3, RS + 19, RS + 27);
    const turns = randRange(S, i, 4, 0.72, 1.5);
    const theta0 = rand(S, i, 5) * TAU;
    const height = randRange(S, i, 6, -4.5, 5.5);
    const r = RS + 1.2 + (rho0 - RS - 1.2) * Math.pow(1 - u, 1.5);
    const theta = theta0 + TAU * turns * u;
    const world = discPoint(center, r, theta);
    world.z += height * (1 - u);
    out.push({
      i,
      u,
      radius: r,
      theta,
      v: r * Math.sin(theta), // > 0 = near half (in front of the scene actors)
      world,
      size: 1.6 + rand(S, i, 7) * 1.3,
      hot: r < RS + 13,
      seedA: rand(S, i, 8),
    });
  }
  return out;
}

/** Debris at effect time t (debug helper with the same numbers the frame draws). */
export function debrisAt(t, options = {}) {
  const { phase } = loopTime(t);
  const center = centerOf(options.resolveAnchor);
  return debrisState(center, phase, options.seed);
}

const PEBBLE_COUNT = 8;

/** Pebbles torn off the floor, rising from the ground into the disk plane. */
export function pebbleState(center, phase, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const out = [];
  for (let i = 0; i < PEBBLE_COUNT; i += 1) {
    const offset = rand(S, i, 21);
    const u = frac(phase + offset);
    const a = rand(S, i, 22) * TAU;
    const ground = { x: center.x + Math.cos(a) * randRange(S, i, 23, 36, 50), y: center.y + Math.sin(a) * randRange(S, i, 24, 28, 42), z: 0 };
    const target = discPoint(center, randRange(S, i, 25, RS + 12, ROUT - 3), rand(S, i, 26) * TAU);
    const k = Math.pow(u, 1.4);
    const lift = Math.sin(Math.PI * u) * 6; // small arc as it is pulled up
    const world = {
      x: ground.x + (target.x - ground.x) * k,
      y: ground.y + (target.y - ground.y) * k,
      z: ground.z + (target.z - ground.z) * k + lift,
    };
    out.push({ i, u, world, v: world.y - center.y, seedA: rand(S, i, 27) });
  }
  return out;
}

// ---- telemetry bundle ----------------------------------------------------------------------------

/** Geometry of the frame: centre, radii, depth anchors and the two sampled half-planes. */
export function geometryAt(t, options = {}) {
  const { time, phase } = loopTime(t);
  const center = centerOf(options.resolveAnchor);
  return {
    time,
    phase,
    center,
    radius: ROUT,
    shadowRadius: RS,
    ringRadius: RING,
    tilt: TILT,
    depthRadius: DR,
    nearGroundPoint: { x: center.x, y: center.y + DR },
    farGroundPoint: { x: center.x, y: center.y - DR },
    coreGroundPoint: { x: center.x, y: center.y },
    nearSample: discPoint(center, ROUT * 0.6, Math.PI / 2),
    farSample: discPoint(center, ROUT * 0.6, -Math.PI / 2),
    pulse: pulseAt(phase),
  };
}

// ---- drawing: floor shadow ----------------------------------------------------------------------

function drawFloor(ctx, project, center, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const ground = { x: center.x, y: center.y };
  const pulse = pulseAt(phase);
  groundDisc(ctx, project, ground, 27, {
    step: 2,
    alphaAt: (u) => 0.3 * (1 - u) * (1 - u),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 31) > 0.7 ? VOID[1] : "#06040b"),
  });
  groundDisc(ctx, project, ground, 34, {
    step: 3,
    alphaAt: (u) => 0.08 * (1 - u),
    colorAt: () => VOID[2],
  });
  // gravity shear: faint radial lanes pulled toward the hole
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * TAU + phase * TAU;
    const r0 = 33;
    const r1 = 20 + 6 * Math.sin(TAU * (phase * 2 + i / 10));
    const p0 = projectWorld(project, { x: ground.x + Math.cos(a) * r0, y: ground.y + Math.sin(a) * r0, z: 0 });
    const p1 = projectWorld(project, { x: ground.x + Math.cos(a) * r1, y: ground.y + Math.sin(a) * r1, z: 0 });
    linePx(ctx, p0.x, p0.y, p1.x, p1.y, VOID[2], 0.28);
  }
  groundRing(ctx, project, ground, { radius: 29 + 2 * pulse, color: VOID[4], alpha: 0.3 + 0.2 * pulse, segments: 56 });
}

// ---- drawing: the disk halves -------------------------------------------------------------------

function drawDebrisPiece(ctx, project, center, piece, phase) {
  const S = piece.seedA;
  const p = projectWorld(project, piece.world);
  if (piece.radius < RS + 2.6) {
    // swallowed at the photon ring: a white gulp
    sparkle(ctx, p.x, p.y, 1 + Math.round(2 * (1 - (piece.radius - RS) / 2.6)), "#ffffff", VOID[6], 0.9);
    glowPx(ctx, p.x, p.y, 5, VOID[5], 0.5);
    return;
  }
  if (piece.hot) {
    // stretched into a hot streak along its orbit: the piece trails a wake toward larger radii (behind it)
    const hot = 1 - smooth(RS + 2.6, RS + 13, piece.radius);
    const tailR = Math.min(ROUT, piece.radius + 3.5 + 5 * hot);
    const tail = projectWorld(project, discPoint(center, tailR, piece.theta - 0.035 - 0.09 * hot));
    linePx(ctx, tail.x, tail.y, p.x, p.y, hot > 0.6 ? "#ffffff" : hot > 0.3 ? VOID[6] : VOID[4], 0.9);
    px(ctx, p.x, p.y, "#ffffff", 1);
    if (hot > 0.2) glowPx(ctx, p.x, p.y, 4, VOID[5], 0.35 * hot);
    return;
  }
  // a lump of rock: dark body, a violet face lit by the hole, a fading wake along the orbit
  const wakeA = piece.theta - 0.1;
  const wake = projectWorld(project, discPoint(center, piece.radius + 2.5, wakeA));
  px(ctx, wake.x, wake.y, VOID[3], 0.7);
  const size = piece.size > 2.2 ? 2 : 1;
  px(ctx, p.x, p.y, ROCK[1], 1);
  px(ctx, p.x + 1, p.y, ROCK[0], 1);
  px(ctx, p.x, p.y + 1, ROCK[0], 0.9);
  if (size === 2) {
    px(ctx, p.x + 1, p.y + 1, ROCK[0], 0.9);
    px(ctx, p.x - 1, p.y, ROCK[2], 0.9);
  }
  px(ctx, p.x - Math.round((piece.v > 0 ? 0 : 1)), p.y, VOID[5], 0.8);
  if (S > 0.6) glowPx(ctx, p.x, p.y, 3, VOID[4], 0.14);
}

function drawRimArcs(ctx, project, center, phase, near) {
  const theta0 = near ? 0.03 : Math.PI + 0.03;
  const theta1 = near ? Math.PI - 0.03 : TAU - 0.03;
  for (const band of BANDS) {
    for (const [radius, color, alpha] of [
      [band.r0 + 0.2, VOID[5], 0.55],
      [band.r1 - 0.2, VOID[4], 0.35],
    ]) {
      const steps = Math.max(14, Math.ceil((radius * (theta1 - theta0)) / 2.4));
      for (let i = 0; i <= steps; i += 1) {
        const theta = theta0 + ((theta1 - theta0) * i) / steps;
        const p = projectWorld(project, discPoint(center, radius, theta));
        const twinkle = 0.7 + 0.3 * Math.sin(theta * 3 - TAU * band.n * phase);
        px(ctx, p.x, p.y, color, alpha * twinkle);
      }
    }
  }
}

/** Lensing: the far edge of the disk is bent up over the top of the shadow, drawn as a bright arch. */
function drawLensArch(ctx, project, center, phase) {
  const frame = discFrame(project, center);
  const cx = frame.p0.x;
  const cy = frame.p0.y;
  const pulse = pulseAt(phase);
  for (let a = Math.PI * 1.06; a <= Math.PI * 1.94; a += 0.055) {
    const rr = RING + 3.4 + 0.7 * Math.sin(a * 3 + TAU * phase);
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr * 0.92;
    px(ctx, x, y, mixHex(VOID[6], "#ffffff", 0.35 + 0.3 * pulse), 0.85);
    if (((Math.floor(x) + Math.floor(y)) & 1) === 0) px(ctx, x, y - 1, VOID[5], 0.45);
  }
}

/** Draw one half of the disk: rasterise the tilted plane by inverse-mapping each design pixel centre. */
function drawDiscHalf(ctx, project, center, phase, seed, near) {
  const S = sanitizeSeed(seed, defaultSeed);
  const frame = discFrame(project, center);
  if (!(Math.abs(frame.det) > 1e-9)) return;
  const pulse = pulseAt(phase);
  const extX = (Math.abs(frame.U.x) + Math.abs(frame.V.x)) * ROUT + 2;
  const extY = (Math.abs(frame.U.y) + Math.abs(frame.V.y)) * ROUT + 2;
  const minX = Math.floor(frame.p0.x - extX);
  const maxX = Math.ceil(frame.p0.x + extX);
  const minY = Math.floor(frame.p0.y - extY);
  const maxY = Math.ceil(frame.p0.y + extY);
  const ramp = VOID;
  const last = ramp.length - 1;
  for (let Y = minY; Y <= maxY; Y += 1) {
    for (let X = minX; X <= maxX; X += 1) {
      const solved = discSolve(frame, X, Y);
      if (!solved) continue;
      // near half = sin(theta) > 0 = v > 0; the boundary line belongs to the far half (single owner, no gap)
      if (near ? solved.v <= 0 : solved.v > 0) continue;
      const { r, theta } = solved;
      if (r < RS + 0.9 || r > ROUT) continue;
      const tone = discTone(r, theta, phase);
      if (!tone) continue;
      const I = tone.i * 1.3 * (1 + 0.55 * tone.dop) * (1 + 0.25 * pulse);
      const f = clamp(I) * last;
      let idx = Math.floor(f);
      if (f - idx > bayer(X, Y)) idx = Math.min(last, idx + 1);
      if (idx === 0 && I < 0.12) continue;
      let color = ramp[idx];
      if (tone.dop > 0.35 && idx >= 5) color = mixHex(color, ICE, Math.min(1, (tone.dop - 0.35) * 2));
      else if (tone.dop < -0.4 && idx >= 2 && idx < 6) color = mixHex(color, ramp[3], 0.35);
      px(ctx, X, Y, color, 1);
    }
  }
  drawRimArcs(ctx, project, center, phase, near);
  if (!near) drawLensArch(ctx, project, center, phase);
  // debris in this half, plus the pebbles rising from the floor toward it
  for (const piece of debrisState(center, phase, S)) {
    if ((piece.v > 0) !== near) continue;
    drawDebrisPiece(ctx, project, center, piece, phase);
  }
  for (const pebble of pebbleState(center, phase, S)) {
    const p = projectWorld(project, pebble.world);
    const color = pebble.u < 0.5 ? VOID[3] : ROCK[2];
    px(ctx, p.x, p.y, color, 0.5 + 0.5 * Math.min(1, pebble.u * 4));
    if (pebble.u < 0.2) px(ctx, p.x + 1, p.y, ROCK[3], 0.5 * (1 - pebble.u / 0.2));
  }
}

// ---- drawing: the shadow + photon ring ----------------------------------------------------------

function drawCore(ctx, project, center, phase, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, center);
  const pulse = pulseAt(phase);
  // light bent around the shadow
  glowPx(ctx, p.x, p.y, 22 + 8 * pulse, VOID[5], 0.26 + 0.2 * pulse);
  glowPx(ctx, p.x, p.y, 12, VOID[4], 0.3);
  // event horizon
  disc(ctx, p.x, p.y, RS, "#000000", 1);
  disc(ctx, p.x, p.y, RS * 0.62, "#06040b", 1);
  // photon ring: a hot lilac circle, brighter in two pulses per loop
  ringPx(ctx, p.x, p.y, RING, VOID[6], 0.85, 1);
  ringPx(ctx, p.x, p.y, RING + 0.9, VOID[5], 0.35 + 0.25 * pulse, 1);
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * TAU + TAU * phase;
    const tw = 0.5 + 0.5 * Math.sin(a * 3 + TAU * 2 * phase);
    if (tw < 0.55) continue;
    px(ctx, p.x + Math.cos(a) * (RING + 1.2), p.y + Math.sin(a) * (RING + 1.2), tw > 0.85 ? "#ffffff" : VOID[7], tw);
  }
  // the inner lip of the disk, swallowed light
  ringPx(ctx, p.x, p.y, RING + 2.2, VOID[4], 0.3, 1);
  for (let i = 0; i < 4; i += 1) {
    if (rand(S, i, Math.floor(phase * 16) + 41) > 0.6) continue;
    const a = rand(S, i, 42) * TAU;
    px(ctx, p.x + Math.cos(a) * (RING + 2.5), p.y + Math.sin(a) * (RING + 2.5), VOID[6], 0.7);
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { time, phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const center = centerOf(resolveAnchor);
  const farGroundPoint = { x: center.x, y: center.y - DR };
  const nearGroundPoint = { x: center.x, y: center.y + DR };
  const coreGroundPoint = { x: center.x, y: center.y };

  return [
    // ---- ground layer: the hole's shadow / light drain on the floor ------------------------------
    {
      id: "blackhole-floor",
      layer: "ground",
      groundPoint: { x: center.x, y: center.y },
      draw(ctx, project) {
        drawFloor(ctx, project, center, phase, seed);
      },
    },
    // ---- far half of the disk: drawn BEFORE the scene actors (they occlude it) -------------------
    {
      id: "blackhole-disc-far",
      layer: "world",
      groundPoint: farGroundPoint,
      draw(ctx, project) {
        drawDiscHalf(ctx, project, center, phase, seed, false);
      },
    },
    // ---- the shadow + photon ring: behind the actors as well (they are in front of the hole) -----
    {
      id: "blackhole-core",
      layer: "world",
      groundPoint: coreGroundPoint,
      draw(ctx, project) {
        drawCore(ctx, project, center, phase, seed);
      },
    },
    // ---- near half of the disk: drawn AFTER the scene actors (it crosses in front of them) ------
    {
      id: "blackhole-disc-near",
      layer: "world",
      groundPoint: nearGroundPoint,
      draw(ctx, project) {
        drawDiscHalf(ctx, project, center, phase, seed, true);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx black-hole, MIT) for the horizontal reference canvas. */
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
    duration: DUR,
    durationMs: DUR_MS,
    centerOffset: CENTER_OFFSET,
    tilt: TILT,
    shadowRadius: RS,
    ringRadius: RING,
    outerRadius: ROUT,
    depthRadius: DR,
    bands: BANDS.map((band) => ({ ...band })),
  }),
  loopTime,
  centerOf,
  discPoint,
  discFrame,
  discSolve,
  discTone,
  pulseAt,
  debrisState,
  debrisAt,
  pebbleState,
  geometryAt,
  palettes: Object.freeze({ void: VOID, rock: ROCK }),
});
