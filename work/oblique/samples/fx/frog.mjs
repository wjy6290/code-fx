// Sample — pixelfx critters/frog, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/critters/frog.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: the throat sac puffs twice, it blinks, crouches,
// leaps and snaps a buzzing fly out of the air with its tongue, lands with a squash and a puff of dust + grit,
// gulps and settles. 2.6 s loop (upstream period kept; the upstream 30 fps grid is replaced by an exact 1 kHz
// phase grid so every frame is jump-safe).
//
// Oblique rebuild:
//   * the frog is a *ground* critter pinned to one world ground point (x, y): its leap is a real world height
//     z(t) arc (upstream `by`), so the body is a `world` item that climbs through the oblique camera while its
//     shadow is a separate `ground` item anchored on the very same (x, y) — the shadow's projected Y never
//     moves, only its size/opacity follow the height, and it is biggest/most solid exactly on the landing frame;
//   * the fly is its own small world object at a real height (z ~ 24-30): it buzzes a closed little loop above
//     the frog, is eaten at the snap beat and buzzes back in from the side later, exactly like the original;
//   * the tongue is a genuine world-space line from the frog's mouth world point to the fly's world point;
//   * the landing dust / take-off dust / bouncing grit are closed-form particles (phase difference from a fixed
//     birth time, no carried state), drawn in the world layer at real world points above the floor;
//   * the loop phase is quantized on an exact millisecond grid, so `frameAt(t)` is strictly periodic for every
//     float t and arbitrary jump-to-time is bit-identical.

import { TAU, clamp, ease, rand, sanitizeSeed, seg } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, linePx, projectWorld, px, worldLine } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/critters/frog.js";

export const id = "frog";
export const name = "鼓喉青蛙";
export const referenceEffectId = "pixelfx:critters/frog";
export const duration = 2.6;
export const loop = true;
export const defaultSeed = 1;
export const description =
  "青蛙固定在世界地面一点：两次鼓喉囊 → 眨眼 → 下蹲蓄力 → 0.95-1.2s 蹬地跃起（真实 z 高度弧，身体投影升高而地面影子钉在同一点）→ 1.4s 伸舌咬住盘旋的苍蝇 → 1.62s 落地压扁、扬尘与弹跳砂砾（影子最大最实）→ 吞咽恢复，2.6s 严格闭环。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "喉囊鼓起（第一次）" },
  { t: 0.9, label: "眨眼 / 蓄力前" },
  { t: 1.05, label: "下蹲压扁" },
  { t: 1.3, label: "蹬地跃起（z 上升）" },
  { t: 1.4, label: "伸舌咬住苍蝇" },
  { t: 1.62, label: "落地压扁扬尘（影子最实）" },
  { t: 1.82, label: "吞咽恢复" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const easeInOutSine = (u) => 0.5 - 0.5 * Math.cos(Math.PI * u);
const DURATION = 2.6;
const LOOP_MS = Math.round(DURATION * 1000);
const T_CROUCH = 0.95; // starts to squat
const T_UP = 1.2; // leaves the floor
const T_SNAP = 1.4; // tongue snaps the fly
const T_LAND = 1.62; // hits the floor again
const T_BACK = 1.95; // the fly buzzes back in
const GRAVITY = 1000;
const HOP = (GRAVITY * (T_LAND - T_UP) ** 2) / 8; // 22.05 world units of real height (upstream)

// the frog owns this one world ground point for the whole loop (leap is purely vertical z)
const GROUND = Object.freeze({ x: -102, y: 56 });
const MOUTH_UP = 7; // world height of the mouth above the frog's feet (sprite local -6 px / 0.85)
const FLY_HOVER_Z = 27; // the fly buzzes at a real height above the floor
const FLY_BOB = 2.5;

const FROG = Object.freeze(["#0a160c", "#173a18", "#256024", "#3a8a2e", "#62b440", "#a8e070", "#e8ffc0"]);
const BELLY = Object.freeze(["#5e5a24", "#bdb45a", "#efe9a8"]);
const EYE = Object.freeze(["#3a2a08", "#c89420", "#ffd860"]);
const TONGUE_COLOR = "#e8607a";
const FLY_BODY = "#141018";
const FLY_WING = "#c8d0e0";
const DUST = Object.freeze(["#8a7f92", "#6a6074", "#9a90a4"]);

const wrapTime = (value, period) => ((value % period) + period) % period;

/** Loop-local time: wraps into [0, duration) and snaps to the exact 1 kHz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const q = Math.round(raw * 1000);
  return (((q % LOOP_MS) + LOOP_MS) % LOOP_MS) / 1000;
}

// ---- pose (upstream pose()) -----------------------------------------------------------------------
/** Damped spring used for the landing squash (upstream critters/_lib spring). */
const spring = (age, hz, damp) => (age < 0 ? 0 : Math.exp(-age * damp) * Math.cos(age * hz * TAU));

function poseOf(clock) {
  let z = 0;
  let rot = 0;
  let sq = 0;
  let leg = 0;
  let throat = 0;
  let shut = 0;
  const age = wrapTime(clock - T_LAND, DURATION);
  for (const [a, b] of [
    [0.05, 0.45],
    [0.5, 0.85],
    [1.75, 1.95],
  ]) {
    if (clock > a && clock < b) throat = Math.sin(Math.PI * ((clock - a) / (b - a))) ** 0.7 * (a > 1 ? 0.6 : 1);
  }
  if (clock > 0.88 && clock < 0.95) shut = 1;
  if (clock >= T_CROUCH && clock < T_UP) {
    const u = easeInOutSine(seg(clock, T_CROUCH, T_UP));
    sq = -0.18 * u;
    rot = -0.12 * u;
  } else if (clock >= T_UP && clock < T_LAND) {
    const q = (clock - T_UP) / (T_LAND - T_UP);
    z = HOP * 4 * q * (1 - q);
    rot = 0.42 + (-0.25 - 0.42) * q;
    sq = 0.18 + (0.02 - 0.18) * Math.min(1, q * 2);
    leg = q < 0.75 ? 1 : 1 - (q - 0.75) / 0.25;
  } else {
    sq = -0.24 * spring(age, 2.4, 6.5);
    rot = -0.08 * Math.exp(-age * 6);
  }
  return { z, rot, sq, leg, throat, shut, air: clock >= T_UP && clock < T_LAND, age };
}

// ---- the fly (its own world object) ---------------------------------------------------------------
/** The fly's world point at loop-local time, or null while it is being eaten (T_SNAP .. T_BACK). */
export function flyAtClock(clock) {
  if (clock > T_SNAP && clock < T_BACK) return null;
  const a = (clock / DURATION) * TAU * 3;
  const home = {
    x: GROUND.x + 16 + 6 * Math.sin(a),
    y: GROUND.y - 24 + 3 * Math.sin(2 * a),
  };
  const inn = wrapTime(clock - T_BACK, DURATION);
  if (inn < 0.45) {
    const u = ease.outCubic(inn / 0.45);
    return {
      x: GROUND.x - 52 + (home.x - (GROUND.x - 52)) * u,
      y: GROUND.y - 34 + (home.y - (GROUND.y - 34)) * u + Math.sin(inn * 30) * 1.5,
      z: FLY_HOVER_Z + FLY_BOB * Math.sin(2 * a),
      returning: true,
    };
  }
  return { x: home.x, y: home.y, z: FLY_HOVER_Z + FLY_BOB * Math.sin(2 * a), returning: false };
}

/** Where the tongue bites: the fly's position just before the snap (upstream `fly(T_SNAP - 0.001)`). */
const SNAP_FLY = Object.freeze(flyAtClock(T_SNAP - 0.001));

/** Tongue state: extension 0..1 (twice per loop) from the mouth to the snapped fly. */
export function tongueAtClock(clock) {
  const ts = (clock - (T_SNAP - 0.06)) / 0.14;
  if (!(ts > 0 && ts < 1)) return null;
  const e = Math.sin(Math.PI * ts);
  const mouth = mouthAtClock(clock);
  return {
    e,
    from: mouth,
    tip: {
      x: mouth.x + (SNAP_FLY.x - mouth.x) * e,
      y: mouth.y + (SNAP_FLY.y - mouth.y) * e,
      z: mouth.z + (SNAP_FLY.z - mouth.z) * e,
    },
  };
}

function mouthAtClock(clock) {
  const pose = poseOf(clock);
  return { x: GROUND.x + 9, y: GROUND.y - 0.6, z: pose.z + MOUTH_UP };
}

// ---- dust (closed-form particles, upstream dust + grit) -------------------------------------------
const DUST_BURSTS = Object.freeze([
  Object.freeze({ t0: T_UP, n: 7, pow: 0.6, salt: 1 }), // take-off scuff
  Object.freeze({ t0: T_LAND, n: 18, pow: 1, salt: 2 }), // landing puff
]);
const GRIT_COUNT = 8;

/** Smoke puffs alive at loop-local time (world points, z above the floor). */
export function smokeAtClock(clock, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (const burst of DUST_BURSTS) {
    const age = wrapTime(clock - burst.t0, DURATION);
    for (let i = 0; i < burst.n; i += 1) {
      const base = i * 7 + burst.salt * 31;
      const life = (0.6 + 0.5 * rand(S, base, 1)) * burst.pow;
      if (age >= life) continue;
      const sign = rand(S, base, 2) < 0.5 ? -1 : 1;
      const speed = (24 + 46 * rand(S, base, 3)) * burst.pow;
      const spread = 7 + (speed / 3.5) * (1 - Math.exp(-age * 3.5));
      const rise = (1 + 4 * rand(S, base, 4)) * age;
      const depth = (rand(S, base, 5) - 0.5) * 2.4;
      const tone = rand(S, base, 6);
      list.push({
        i,
        burst: burst.salt,
        age,
        life,
        u: age / life,
        x: GROUND.x + sign * spread + (rand(S, base, 7) - 0.5) * 1.6,
        y: GROUND.y + depth * age * 3,
        z: 1 + rise,
        size: (2.2 + 2 * rand(S, base, 8)) * (0.65 + 0.35 * burst.pow),
        color: tone > 0.62 ? DUST[2] : tone > 0.28 ? DUST[0] : DUST[1],
        alpha: 0.55 * Math.pow(1 - age / life, 0.8),
        grit: false,
      });
    }
  }
  return list;
}

/** Grit bouncing off the floor on the landing frame (upstream toss with g = 700). */
export function gritAtClock(clock, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const age = wrapTime(clock - T_LAND, DURATION);
  if (age > 0.72) return [];
  const list = [];
  for (let i = 0; i < GRIT_COUNT; i += 1) {
    const base = 400 + i * 11;
    const vz = 30 + 40 * rand(S, base, 1);
    const vx = (rand(S, base, 2) - 0.5) * 46;
    const vy = (rand(S, base, 3) - 0.5) * 22;
    const z = 0.3 + vz * age - 0.5 * 700 * age * age;
    if (z < 0) continue;
    list.push({
      i: GRIT_COUNT + i,
      age,
      life: 0.72,
      u: age / 0.72,
      x: GROUND.x + (rand(S, base, 4) - 0.5) * 16 + vx * age,
      y: GROUND.y + (rand(S, base, 5) - 0.5) * 5 + vy * age,
      z,
      size: 1,
      color: i % 2 ? DUST[1] : DUST[2],
      alpha: clamp(1 - age / 0.72, 0, 1),
      grit: true,
    });
  }
  return list;
}

// ---- shadow (ground item; pinned on the frog's own ground point) ----------------------------------
export function shadowAtClock(clock) {
  const pose = poseOf(clock);
  const h = clamp(pose.z / HOP);
  const rx = 10 - 3.2 * h;
  return { rx, ry: Math.max(1.6, rx * 0.42), alpha: 0.6 - 0.32 * h, h };
}

// ---- full state (single source of truth for the draw code and the tests) --------------------------
export function frogAtClock(clock, seed) {
  const pose = poseOf(clock);
  const fly = flyAtClock(clock);
  const shadow = shadowAtClock(clock);
  const dust = [...smokeAtClock(clock, seed), ...gritAtClock(clock, seed)];
  return {
    clock,
    phase: clock / DURATION,
    ground: { ...GROUND },
    bodyWorld: { x: GROUND.x, y: GROUND.y, z: pose.z },
    mouthWorld: mouthAtClock(clock),
    z: pose.z,
    air: pose.air,
    pose,
    shadow,
    shadowGround: { ...GROUND },
    fly,
    tongue: tongueAtClock(clock),
    dust,
  };
}

// ---- drawing: the frog sprite (upright in design space at the projected body point) --------------
function drawFrogSprite(ctx, X0, Y0, state) {
  const P = state.pose;
  const sx = 1 - P.sq * 0.6;
  const sy = 1 + P.sq;
  const headTilt = -P.rot * 7;
  // local (sprite px, feet at 0,0, -y up) -> design canvas
  const L = (lx, ly) => [X0 + lx * sx, Y0 + ly * sy];
  const H = (lx, ly) => [X0 + lx * sx, Y0 + ly * sy + headTilt];

  // 1. hind leg behind the body: folded thigh at rest, kicked straight out in the air
  if (P.leg < 0.5) {
    const [hx, hy] = L(-6.8, -3.6);
    ellipseFill(ctx, hx, hy, 5.2 * sx, 3.4 * sy, FROG[2]);
    ellipseFill(ctx, hx - 0.4 * sx, hy - 0.6 * sy, 3.4 * sx, 2.1 * sy, FROG[3]);
    const [tx, ty] = L(-3.6, -1.1);
    px(ctx, tx, ty, FROG[1]);
    px(ctx, tx + 1, ty + 1, FROG[1]);
  } else {
    const [ax, ay] = L(-5, -5);
    const [bx, by] = L(-10.5, -1.5);
    const [cx, cy] = L(-14.5, 0.6);
    linePx(ctx, ax, ay, bx, by, FROG[2]);
    linePx(ctx, ax, ay - 1, bx, by - 1, FROG[3]);
    linePx(ctx, bx, by, cx, cy, FROG[2]);
    linePx(ctx, bx, by - 1, cx, cy - 1, FROG[3]);
    const [fx, fy] = L(-15.8, 0.2);
    px(ctx, fx, fy, FROG[3]);
    px(ctx, fx, fy + 1, FROG[3]);
    px(ctx, fx + 1, fy - 1, FROG[3]);
  }

  // 2. body: dark rim, mid green, lit top, pale belly, dark spots
  ellipseFill(ctx, X0, Y0 - 6.5 * sy, 10 * sx, 7 * sy, FROG[1]);
  ellipseFill(ctx, X0, Y0 - 6.5 * sy, 9 * sx, 6.2 * sy, FROG[3]);
  ellipseFill(ctx, X0 - 1.2 * sx, Y0 - 8.8 * sy, 6.6 * sx, 3.2 * sy, FROG[4]);
  ellipseFill(ctx, X0 - 2.6 * sx, Y0 - 9.8 * sy, 3.4 * sx, 1.6 * sy, FROG[5]);
  ellipseFill(ctx, X0 + 2.4 * sx, Y0 - 3.4 * sy, 5.4 * sx, 3 * sy, BELLY[1]);
  ellipseFill(ctx, X0 + 3.2 * sx, Y0 - 3.7 * sy, 3.6 * sx, 1.6 * sy, BELLY[2]);
  for (const [sx0, sy0] of [
    [-5, -10],
    [-0.8, -11.2],
    [-7.4, -7],
    [2.6, -12],
  ]) {
    const [x, y] = L(sx0, sy0);
    px(ctx, x, y, FROG[2]);
  }

  // 3. head plate + two eye bumps on top (oblique camera sees both)
  {
    const [hx, hy] = H(0.6, -10.4);
    ellipseFill(ctx, hx, hy, 7.4 * sx, 3.6 * sy, FROG[3]);
    const [lx, ly] = H(-1.6, -10.9);
    ellipseFill(ctx, lx, ly, 3.4 * sx, 2.2 * sy, FROG[4]);
  }
  for (const [ex, ey] of [
    [-3.4, -12.4],
    [5.2, -12.6],
  ]) {
    const [cx, cy] = H(ex, ey);
    disc(ctx, cx, cy, Math.max(2, Math.round(2.8 * Math.max(0.85, sy))), FROG[1]);
    if (P.shut) {
      linePx(ctx, cx - 1, cy, cx + 1, cy, FROG[1]);
      linePx(ctx, cx - 1, cy + 1, cx + 1, cy + 1, FROG[2]);
      px(ctx, cx, cy, FROG[0]);
      continue;
    }
    disc(ctx, cx, cy, Math.max(1, Math.round(2.1 * Math.max(0.8, sy))), EYE[1]);
    px(ctx, cx - 1, cy, EYE[0]);
    px(ctx, cx, cy, EYE[0]);
    px(ctx, cx - 1, cy - 1, EYE[2]);
    px(ctx, cx + 1, cy + 1, EYE[0], 0.7);
  }
  // 4. mouth line + nostril
  const [m0x, m0y] = H(2.6, -5.6);
  const [m1x, m1y] = H(10, -6.2);
  linePx(ctx, m0x, m0y, m1x, m1y, FROG[1]);
  const [nlx, nly] = H(8.2, -9.4);
  px(ctx, nlx, nly, FROG[1]);

  // 5. front leg propping it up
  const [f0x, f0y] = L(6.2, -4.8);
  const [f1x, f1y] = L(7.6, -1.4);
  linePx(ctx, f0x, f0y, f1x, f1y, FROG[2]);
  linePx(ctx, f0x + 1, f0y, f1x + 1, f1y, FROG[3]);
  px(ctx, f1x + 1, f1y, FROG[3]);
  px(ctx, f1x + 3, f1y - 1, FROG[3]);
  px(ctx, f1x + 2, f1y, FROG[2]);

  // 6. throat sac swells into a glossy bubble under the chin
  if (P.throat > 0.05) {
    const r = 0.8 + 2.8 * P.throat;
    const [gx, gy] = H(6.4, -4.2 + r * 0.55);
    ellipseFill(ctx, gx, gy, r * 1.1, r, BELLY[1]);
    ellipseFill(ctx, gx - r * 0.2, gy - r * 0.25, r * 0.8, r * 0.75, BELLY[2]);
    px(ctx, gx - 1, gy - 1, "#f4ffd0");
  }
}

// ---- drawing: the fly ----------------------------------------------------------------------------
function drawFly(ctx, project, state) {
  const world = state.fly;
  if (!world) return;
  const p = projectWorld(project, world);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const flap = Math.sin(state.clock * 90) > 0;
  glowPx(ctx, X, Y, 3.4, FLY_WING, 0.14);
  px(ctx, X, Y, FLY_BODY);
  px(ctx, X + 1, Y, FLY_BODY);
  px(ctx, X + 1, Y + 1, FLY_BODY, 0.8);
  if (flap) {
    px(ctx, X, Y - 1, FLY_WING, 0.9);
    px(ctx, X + 1, Y - 1, FLY_WING, 0.9);
  } else {
    px(ctx, X - 1, Y, FLY_WING, 0.8);
    px(ctx, X + 2, Y, FLY_WING, 0.8);
  }
  // a short buzzing streak behind it
  const prev = flyAtClock(state.clock - 0.03);
  if (prev) {
    const q = projectWorld(project, prev);
    px(ctx, q.x, q.y, FLY_WING, 0.22);
  }
}

// ---- drawing: the tongue (a genuine world-space line out of the mouth) ----------------------------
function drawTongue(ctx, project, state) {
  const tongue = state.tongue;
  if (!tongue) return;
  const { from, tip, e } = tongue;
  worldLine(ctx, project, from, tip, "#7a2038", 0.85 * e);
  worldLine(ctx, project, { ...from, z: from.z + 0.45 }, { ...tip, z: tip.z + 0.45 }, TONGUE_COLOR, e);
  const p = projectWorld(project, tip);
  disc(ctx, p.x, p.y, 1.4 * e + 0.4, TONGUE_COLOR, 0.95);
}

// ---- drawing: ground shadow ----------------------------------------------------------------------
function drawShadow(ctx, project, state) {
  const p = projectWorld(project, { x: state.ground.x, y: state.ground.y, z: 0 });
  const sh = state.shadow;
  ellipseFill(ctx, p.x, p.y, sh.rx, sh.ry, "#0b1410", sh.alpha);
  ellipseFill(ctx, p.x, p.y + 0.5, sh.rx * 0.62, sh.ry * 0.62, "#060b08", sh.alpha * 0.85);
  glowPx(ctx, p.x, p.y, sh.rx * 1.5, "#0a160c", sh.alpha * 0.16);
}

// ---- drawing: dust + grit ------------------------------------------------------------------------
function drawDust(ctx, project, state) {
  for (const d of state.dust) {
    if (d.alpha <= 0.02) continue;
    const p = projectWorld(project, d);
    if (d.grit) {
      px(ctx, p.x, p.y, d.color, d.alpha);
      continue;
    }
    const r = Math.max(1, d.size * (0.7 + 0.4 * d.u));
    glowPx(ctx, p.x, p.y, r * 1.5, d.color, d.alpha * 0.5);
    px(ctx, p.x, p.y, d.color, d.alpha);
    px(ctx, p.x - 1, p.y - 1, d.color, d.alpha * 0.6);
  }
}

// ---- sample contract -----------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const clock = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const state = frogAtClock(clock, seed);
  const groundPoint = { x: state.ground.x, y: state.ground.y };
  const items = [
    {
      // the shadow never leaves the frog's own world ground point: it only shrinks/fades with the height
      id: "frog-shadow",
      layer: "ground",
      groundPoint: { ...groundPoint },
      shadowGround: { ...groundPoint },
      height: state.z,
      shadowAlpha: state.shadow.alpha,
      shadowRadius: state.shadow.rx,
      draw(ctx, project) {
        drawShadow(ctx, project, state);
      },
    },
    {
      // the body climbs through the camera on a real z arc; same (x, y) as the shadow
      id: "frog-body",
      layer: "world",
      groundPoint: { ...groundPoint },
      bodyWorld: { ...state.bodyWorld },
      shadowGround: { ...state.shadowGround },
      z: state.z,
      air: state.air,
      squash: state.pose.sq,
      draw(ctx, project) {
        const p = projectWorld(project, state.bodyWorld);
        drawFrogSprite(ctx, Math.round(p.x), Math.round(p.y), state);
        drawTongue(ctx, project, state);
      },
    },
    {
      // dust / grit are their own world-space particles above the floor
      id: "frog-dust",
      layer: "world",
      groundPoint: { ...groundPoint },
      dustCount: state.dust.length,
      draw(ctx, project) {
        drawDust(ctx, project, state);
      },
    },
  ];
  if (state.fly) {
    items.push({
      // the fly is its own small world object, one real height above the floor
      id: "frog-fly",
      layer: "world",
      groundPoint: { x: state.fly.x, y: state.fly.y },
      flyWorld: { ...state.fly },
      draw(ctx, project) {
        drawFly(ctx, project, state);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx frog, MIT) for the horizontal reference canvas. */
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
    loopMs: LOOP_MS,
    crouch: T_CROUCH,
    up: T_UP,
    snap: T_SNAP,
    land: T_LAND,
    back: T_BACK,
    hop: HOP,
    flyHoverZ: FLY_HOVER_Z,
    flyBob: FLY_BOB,
    ground: GROUND,
    mouthUp: MOUTH_UP,
    dustBursts: DUST_BURSTS.length,
    gritCount: GRIT_COUNT,
  }),
  phaseTime,
  poseAt: (t) => {
    const clock = phaseTime(t);
    return { clock, ...poseOf(clock) };
  },
  frogAt: (t, seed = defaultSeed) => {
    const clock = phaseTime(t);
    return frogAtClock(clock, seed);
  },
  shadowAt: (t) => shadowAtClock(phaseTime(t)),
  flyAt: (t) => flyAtClock(phaseTime(t)),
  tongueAt: (t) => tongueAtClock(phaseTime(t)),
  smokeAt: (t, seed = defaultSeed) => smokeAtClock(phaseTime(t), seed),
  gritAt: (t, seed = defaultSeed) => gritAtClock(phaseTime(t), seed),
  mouthAt: (t) => mouthAtClock(phaseTime(t)),
});