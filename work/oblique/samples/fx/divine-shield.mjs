// Sample — pixelfx holy/divine-shield, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/holy/divine-shield.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a bubble of gold light enfolds the character — a bright
// rim, a thin gold film, meridians turning like a slow globe, one sheen sweeping diagonally across the loop, and
// sparkles winking on the skin as it turns. The original is a 2.4 s loop attached to actor 2.
//
// Oblique rebuild:
//   * the shield is a *world-space sphere* centred on the caster's current feet anchor: the real scene host moves the
//     caster along a closed walk (`export const scene = { caster: { moveAt } }`), and the ring centre is re-derived
//     from `resolveAnchor("caster", "feet", loopLocalTime)` so jumping to any t gives the same bubble position and
//     the bubble really follows the walking character;
//   * the floor seal is a plain world ellipse (`groundRing`/`groundDisc` on the ground plane) and the near half of its
//     rim is lit — the oblique projection produces the squash for free;
//   * the bubble is split into the far hemisphere (`actor: "caster", relativeOrder: -1` → drawn before the actor and
//     occluded by it) and the near hemisphere (`+1` → drawn after the actor and covering it). The split is physical:
//     silhouette points with a negative ground-y offset are behind the actor's depth slot, positive ones in front;
//   * the loop phase is quantized to an exact rational subdivision of 2.4 s before any drawing or anchor query, so
//     `frameAt(t)` is strictly periodic (`hash(t) === hash(t + duration)`) and jump-safe.
//
// The character itself is drawn by the scene host; this sample only draws the bubble, seal, lattice, sheen and sparks.

import { TAU, clamp, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { bayer, glowPx, groundDisc, groundRing, pixel, projectWorld, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/holy/divine-shield.js";

export const id = "divine-shield";
export const name = "圣光护盾";
export const referenceEffectId = "pixelfx:holy/divine-shield";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 8;
export const description =
  "跟随移动施法者的金色光球：地面光印 + 背面半球（角色遮挡）+ 正面半球（覆盖角色），经纬光纹缓慢旋转、对角光泽每循环扫过一次、光球表面星点闪烁；2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.1, label: "起盾（光球合拢）" },
  { t: 0.55, label: "金膜成形 / 符文点亮" },
  { t: 1.0, label: "光泽扫过球面" },
  { t: 1.55, label: "经纬旋转 / 星点闪烁" },
  { t: 2.1, label: "光泽离场（回到循环起点）" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const DURATION = 2.4;
// Internal phase grid: an exact rational subdivision of the loop, so frameAt(t) and frameAt(t + duration)
// evaluate bit-identical phases instead of drifting by float modulo.
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS);

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

// ---- the moving caster ---------------------------------------------------------------------------
const CASTER_START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster feet (BATCH1 contract section 5)
const WALK = Object.freeze({ ax: 26, ay: 16 });

/** Closed walk used by the real scene host: the caster patrols an S-curve and returns exactly at the loop seam. */
export function casterMoveAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  const a = (time / DURATION) * TAU;
  return { x: CASTER_START.x + WALK.ax * Math.sin(a), y: CASTER_START.y + WALK.ay * Math.sin(2 * a), z: 0 };
}

/** Scene descriptor consumed by the gallery host: the caster really walks while the shield follows it. */
export const scene = Object.freeze({ caster: Object.freeze({ moveAt: casterMoveAt }) });

// ---- bubble geometry -----------------------------------------------------------------------------
const RADIUS = 23; // world units — bubble radius
const CENTER_Z = 17.5; // world units above the feet — sphere centre (upstream CY = -22 px on a 29 px bubble)
const FLOOR_R = Math.sqrt(RADIUS * RADIUS - CENTER_Z * CENTER_Z); // where the sphere meets the floor
const RY = RADIUS * Math.hypot(0.55, 0.85); // projected silhouette semi-minor (depth 0.55 / height 0.85)
const N = 4; // meridian families (upstream N = 4)
const LATTICE_STEP = 0.7 / RADIUS;

const GOLD = Object.freeze(["#3b1d2a", "#7a3a2c", "#c4652e", "#f0a040", "#ffd25e", "#fff0a0", "#fffbe0", "#ffffff"]);

/** The sphere point at (lat, lon), in the sample's world frame: x ground, y ground depth, z height. */
function sphereDir(lat, lon) {
  const cl = Math.cos(lat);
  return { x: cl * Math.sin(lon), y: cl * Math.cos(lon), z: Math.sin(lat) };
}

/** Rotating meridian + equator samples (upstream `lattice`): a slow globe turn of phi per loop. */
export function latticeDirs(t) {
  const phase = t / DURATION;
  const phi = phase * (Math.PI / N);
  const dirs = [];
  for (let k = 0; k < 2 * N; k += 1) {
    const lon = phi + (k * Math.PI) / N;
    for (let lat = -Math.PI / 2; lat <= Math.PI / 2 + 1e-9; lat += LATTICE_STEP) dirs.push(sphereDir(lat, lon));
  }
  for (let lon = 0; lon < TAU; lon += LATTICE_STEP) dirs.push(sphereDir(0, lon));
  return dirs;
}

/** Diagonal sheen position across the loop: -1.7 -> +1.7 during the first 55 %, then rest (upstream). */
export const sheenAt = (t) => -1.7 + 3.4 * clamp((t / DURATION) / 0.55);

/** The shield centre / floor centre for a given resolver and loop-local time. */
export function centerAt(resolveAnchor, t) {
  const phase = phaseTime(t);
  const feet = anchorOf(resolveAnchor, "caster", "feet", phase, casterMoveAt(phase));
  return {
    phase,
    feet: { x: feet.x, y: feet.y, z: feet.z ?? 0 },
    center: { x: feet.x, y: feet.y, z: (feet.z ?? 0) + CENTER_Z },
    radius: RADIUS,
    centerZ: CENTER_Z,
    floorRadius: FLOOR_R,
  };
}

// ---- drawing: floor seal -------------------------------------------------------------------------
function drawSeal(ctx, project, t, feet, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fade = 1;
  // a pool of warm light on the floor under the character
  const p = projectWorld(project, { x: feet.x, y: feet.y, z: 0 });
  glowPx(ctx, p.x, p.y, 17, GOLD[3], 0.16 * fade);
  glowPx(ctx, p.x, p.y, 9, GOLD[4], 0.18 * fade);
  // the seal: a soft dithered gold disc, brighter towards the rim
  groundDisc(ctx, project, feet, FLOOR_R + 2, {
    step: 2,
    z: 0.2,
    alphaAt: (u) => (0.07 + 0.26 * u * u) * fade,
    colorAt: (u, wx, wy) => {
      const n = rand(S, Math.round(wx * 2), Math.round(wy * 2), 11);
      return n > 0.82 ? GOLD[4] : n > 0.42 ? GOLD[3] : GOLD[2];
    },
  });
  // crisp rings: the seal edge, a second inner ring, an outer skirt that shows below the bubble, and a hot near-side rim
  groundRing(ctx, project, feet, { radius: FLOOR_R, color: GOLD[5], alpha: 0.5 * fade });
  groundRing(ctx, project, feet, { radius: FLOOR_R * 0.82, color: GOLD[3], alpha: 0.4 * fade });
  groundRing(ctx, project, feet, { radius: FLOOR_R + 4, color: GOLD[4], alpha: 0.32 * fade });
  const rimN = 28;
  for (let i = 0; i < rimN; i += 1) {
    const a = (i / rimN) * TAU;
    const sin = Math.sin(a);
    const wp = { x: feet.x + Math.cos(a) * (FLOOR_R + 0.6), y: feet.y + sin * (FLOOR_R + 0.6), z: 0.3 };
    const q = projectWorld(project, wp);
    const nearSide = sin > 0.15;
    if (!nearSide && rand(S, i, 13) > 0.45) continue;
    style(ctx, sin > 0.55 ? GOLD[6] : GOLD[5], nearSide ? 0.85 * fade : 0.35 * fade);
    pixel(ctx, q.x, q.y);
    if (sin > 0.8 && rand(S, i, 14) > 0.5) glowPx(ctx, q.x, q.y, 3, GOLD[4], 0.22 * fade);
  }
}

// ---- drawing: bubble film ------------------------------------------------------------------------
function drawFilm(ctx, project, t, center, back) {
  const cp = projectWorld(project, center);
  const sw = sheenAt(t);
  const step = back ? 2 : 1;
  const rx = RADIUS;
  const ry = RY;
  const X0 = Math.round(cp.x);
  const Y0 = Math.round(cp.y);
  for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy += step) {
    for (let dx = -Math.ceil(rx); dx <= Math.ceil(rx); dx += step) {
      const d = Math.hypot(dx / rx, dy / ry);
      if (d >= 1) continue;
      const q = (dx - dy) / (RADIUS * 1.414);
      const hot = Math.max(0, 1 - Math.abs(q - sw) / 0.22);
      const a = (back ? 0.07 : 0.03) + 0.26 * Math.pow(d, 6) + 0.2 * hot * (back ? 0.3 : 1);
      if (a <= 0.02) continue;
      const X = X0 + dx;
      const Y = Y0 + dy;
      if (a < 0.97 && bayer(X, Y) >= a) continue;
      style(ctx, hot > 0.5 && !back ? GOLD[6] : GOLD[5], 1);
      pixel(ctx, X, Y);
    }
  }
}

// ---- drawing: turning lattice --------------------------------------------------------------------
function drawLattice(ctx, project, t, center, dirs, back) {
  const cp = projectWorld(project, center);
  const sw = sheenAt(t);
  const seen = new Map();
  for (const d of dirs) {
    if (d.y < 0 !== back) continue;
    const wp = { x: center.x + d.x * RADIUS, y: center.y + d.y * RADIUS, z: center.z + d.z * RADIUS };
    const p = projectWorld(project, wp);
    const X = Math.round(p.x);
    const Y = Math.round(p.y);
    const key = `${X},${Y}`;
    const f = Math.abs(d.y);
    const prev = seen.get(key);
    if (prev && prev.f <= f) continue;
    const q = (X - Math.round(cp.x) - (Y - Math.round(cp.y))) / (RADIUS * 1.414);
    seen.set(key, { X, Y, f, hot: Math.abs(q - sw) < 0.12 });
  }
  for (const e of seen.values()) {
    if (back) {
      px(ctx, e.X, e.Y, GOLD[4], 0.32);
    } else if (e.hot) {
      px(ctx, e.X, e.Y, "#ffffff", 1);
    } else if (e.f < 0.4) {
      px(ctx, e.X, e.Y, GOLD[6], 1);
    } else {
      px(ctx, e.X, e.Y, e.f < 0.7 ? GOLD[6] : GOLD[5], e.f < 0.7 ? 0.8 : 0.55);
    }
  }
}

// ---- drawing: the rim, split behind / in front ---------------------------------------------------
// Silhouette basis: e1 = world x, e2 = the direction in the y/z plane perpendicular to the view. The projected
// silhouette is the ellipse (RADIUS, RADIUS * |(depth, height)|); sin(alpha) > 0 is the far/back half.
function drawRim(ctx, project, t, center, back) {
  const cp = projectWorld(project, center);
  const sw = sheenAt(t);
  const L = Math.hypot(0.55, 0.85);
  const steps = 260;
  for (let i = 0; i < steps; i += 1) {
    const a = (i / steps) * TAU;
    const sin = Math.sin(a);
    const cos = Math.cos(a);
    if (sin > 0 !== back) continue;
    const dx = cos * RADIUS;
    const dy = -sin * RADIUS * L;
    const X = cp.x + dx;
    const Y = cp.y + dy;
    const q = (dx - dy) / (RADIUS * 1.414);
    const lit = Math.cos(a + 2.36);
    const hot = Math.abs(q - sw) < 0.15;
    style(ctx, hot || lit > 0.75 ? "#ffffff" : lit > -0.2 ? GOLD[6] : GOLD[5], back ? 0.55 : 1);
    pixel(ctx, X, Y);
    // a dimmer inner lip makes the rim read as a sphere edge
    const k = (RADIUS - 1) / RADIUS;
    style(ctx, GOLD[4], (0.35 + 0.3 * lit) * (back ? 0.6 : 1));
    pixel(ctx, cp.x + dx * k, cp.y + dy * k);
  }
  // two glints chase each other round the rim
  if (!back) {
    for (const off of [0, Math.PI]) {
      const g = (t / DURATION) * TAU + off + 0.8;
      sparkle(ctx, cp.x + Math.cos(g) * RADIUS, cp.y + Math.sin(g) * RADIUS * L, 2, "#ffffff", GOLD[6], 0.55);
    }
  }
}

// ---- drawing: front-face details -----------------------------------------------------------------
function drawFaceDetails(ctx, project, t, center, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cp = projectWorld(project, center);
  const phase = t / DURATION;
  // the pole where all meridians turn round
  const pole = { x: center.x, y: center.y, z: center.z + RADIUS };
  const pp = projectWorld(project, pole);
  const poleGlint = 2 + Math.round(1.5 + 1.5 * Math.sin(phase * TAU * 2));
  sparkle(ctx, pp.x, pp.y, poleGlint, "#ffffff", GOLD[6], 0.55);
  glowPx(ctx, pp.x, pp.y, 4, GOLD[5], 0.2);
  // where the rotating meridians cross the equator in front, the lattice catches the light
  const phi = phase * (Math.PI / N);
  for (let k = 0; k < 2 * N; k += 1) {
    const d = sphereDir(0, phi + (k * Math.PI) / N);
    if (d.y < 0.15) continue;
    const p = projectWorld(project, { x: center.x + d.x * RADIUS, y: center.y + d.y * RADIUS, z: center.z });
    px(ctx, p.x, p.y, "#ffffff", 1);
    if (d.y > 0.45) {
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) px(ctx, p.x + ox, p.y + oy, GOLD[6], 0.7);
    }
    glowPx(ctx, p.x, p.y, 4, GOLD[5], 0.3);
  }
  // a bubble's shine: a bright curl up on the left, a dot under it, a faint one low on the right
  for (let g = 3.55; g < 4.2; g += 0.04) {
    px(ctx, cp.x + Math.cos(g) * RADIUS * 0.74, cp.y + Math.sin(g) * RADIUS * 0.74, g > 3.7 && g < 4.05 ? "#ffffff" : GOLD[6], 1);
  }
  px(ctx, cp.x + Math.cos(3.4) * RADIUS * 0.62, cp.y + Math.sin(3.4) * RADIUS * 0.62, "#ffffff", 1);
  for (let g = 0.45; g < 0.8; g += 0.05) {
    px(ctx, cp.x + Math.cos(g) * RADIUS * 0.8, cp.y + Math.sin(g) * RADIUS * 0.8, GOLD[5], 0.6);
  }
  // sparkles winking on the skin as it turns (9 cycle particles per loop, closed-form)
  for (let i = 0; i < 9; i += 1) {
    const t0 = (i / 9) * DURATION;
    const life = 0.35 + rand(S, i, 31) * 0.25;
    const age = ((((t - t0) % DURATION) + DURATION) % DURATION);
    if (age > life) continue;
    const k = Math.sin((age / life) * Math.PI);
    if (k <= 0.05) continue;
    const d = sphereDir(randRange(S, i, 32, -1.2, 1.3), rand(S, i, 33) * TAU + phi);
    if (d.y <= 0) continue;
    const p = projectWorld(project, { x: center.x + d.x * RADIUS, y: center.y + d.y * RADIUS, z: center.z + d.z * RADIUS });
    sparkle(ctx, p.x, p.y, 1 + Math.round(2.5 * k * randRange(S, i, 34, 0.6, 1)), "#ffffff", GOLD[6], 0.5 * k);
  }
  // motes rising inside the bubble (12 per loop, each born at its own fraction of the loop)
  for (let i = 0; i < 12; i += 1) {
    const t0 = (i / 12) * DURATION;
    const life = 0.72 + rand(S, i, 41) * 0.28;
    const age = ((((t - t0) % DURATION) + DURATION) % DURATION);
    if (age > life) continue;
    const u = age / life;
    const x0 = randRange(S, i, 42, -0.7, 0.7) * RADIUS;
    const x = x0 + Math.sin(u * 6 + rand(S, i, 43) * 6) * 2;
    const y = cp.y + RADIUS * 0.75 - u * RADIUS * 1.4;
    if (Math.hypot(x, y - cp.y) > RADIUS - 2) continue;
    const k = Math.sin(u * Math.PI);
    style(ctx, u < 0.5 ? GOLD[6] : GOLD[5], k);
    pixel(ctx, cp.x + x, y);
    if (k > 0.4) glowPx(ctx, cp.x + x, y, 3, GOLD[5], 0.22 * k);
  }
}

// ---- sample contract -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // A loop: every time wraps onto the exact 120 Hz phase grid, so t, t+duration and negative times are identical.
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const feet = anchorOf(resolveAnchor, "caster", "feet", phase, casterMoveAt(phase));
  const groundPoint = { x: feet.x, y: feet.y };
  const center = { x: feet.x, y: feet.y, z: (feet.z ?? 0) + CENTER_Z };
  const dirs = latticeDirs(phase);

  const items = [
    {
      id: "divine-shield-seal",
      layer: "ground",
      groundPoint,
      segment: "seal",
      centerWorld: { x: center.x, y: center.y, z: 0 },
      draw(ctx, project) {
        drawSeal(ctx, project, phase, feet, seed);
      },
    },
    {
      // far hemisphere: drawn before the actor, so the caster's sprite occludes every back-side pixel
      id: "divine-shield-back",
      layer: "world",
      groundPoint,
      actor: "caster",
      relativeOrder: -1,
      segment: "back",
      centerWorld: { ...center },
      ringRadius: RADIUS,
      draw(ctx, project) {
        drawFilm(ctx, project, phase, center, true);
        drawLattice(ctx, project, phase, center, dirs, true);
        drawRim(ctx, project, phase, center, true);
      },
    },
    {
      // near hemisphere: drawn after the actor, so the front rim / sheen really covers the character
      id: "divine-shield-front",
      layer: "world",
      groundPoint,
      actor: "caster",
      relativeOrder: 1,
      segment: "front",
      centerWorld: { ...center },
      ringRadius: RADIUS,
      draw(ctx, project) {
        drawFilm(ctx, project, phase, center, false);
        drawLattice(ctx, project, phase, center, dirs, false);
        drawRim(ctx, project, phase, center, false);
        drawFaceDetails(ctx, project, phase, center, seed);
        // a soft halo hugging the bubble so it reads over any floor
        const cp = projectWorld(project, center);
        glowPx(ctx, cp.x, cp.y, RADIUS * 1.12, GOLD[4], 0.1);
      },
    },
  ];
  return items;
}

/** Side-view original player (vendored pixelfx divine-shield, MIT) for the horizontal reference canvas. */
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
    loopFps: LOOP_FPS,
    loopFrames: LOOP_FRAMES,
    radius: RADIUS,
    centerZ: CENTER_Z,
    floorRadius: FLOOR_R,
    silhouetteRy: RY,
    walk: WALK,
    casterStart: CASTER_START,
  }),
  phaseTime,
  casterMoveAt,
  centerAt,
  sheenAt,
  latticeDirs,
  sphereDir,
  /** The far/near split rule for a silhouette point: negative ground-y offset is behind the actor. */
  segmentOf(worldOffsetY) {
    return worldOffsetY < 0 ? "back" : "front";
  },
});