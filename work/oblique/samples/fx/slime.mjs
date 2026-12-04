// Sample — pixelfx critters/slime, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/critters/slime.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — the puddle/gloss recipes there are in turn adapted from Sprite Fusion's MIT poison
// puddle). Beats kept: a glossy slime hops in place — it squashes to wind up, stretches into the jump, rounds
// out in the air, splats down flinging droplets that creep back to the body, then wobbles and blinks. 1.8 s loop,
// upstream `hop` option 24 (world units of real height) preserved.
//
// Oblique rebuild:
//   * the slime owns one fixed world ground point (x, y); the hop is a real world height z(t) arc (upstream
//     `by`), so the body is a `world` item that rises through the oblique camera while its wet shadow / puddle
//     is a `ground` item on the *same* (x, y) — the shadow's projected Y never moves and it is widest/most solid
//     on the landing splat;
//   * droplets are reborn from the splat point every loop as closed-form world bodies with a real z arc: they
//     are airborne `world` content while flying, then land on the ground plane and creep back to the body, where
//     their phase is recycled (no carried state, so any frame can be rendered directly from its timestamp);
//   * the puddle, splash ring, landing light and creeping droplets live on the ground plane through the host
//     projection; the spores / drips are small world-space motes above it;
//   * the loop phase is quantized on an exact millisecond grid, so `frameAt(t)` is strictly periodic and
//     jump-safe.

import { TAU, clamp, ease, lerp, rand, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import {
  ellipseFill,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  projectWorld,
  px,
  rect,
  sparkle,
} from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/critters/slime.js";

export const id = "slime";
export const name = "弹跳史莱姆";
export const referenceEffectId = "pixelfx:critters/slime";
export const duration = 1.8;
export const loop = true;
export const defaultSeed = 1;
export const description =
  "史莱姆原地跳（hop 24）：压扁蓄力 → 拉伸离地（真实 z 弧）→ 空中变圆 → 1.44s 拍地压扁、地面湿洼扩散并溅出 12 颗液滴（空中 world 液滴随后落地、沿地面爬回本体、相位回收）→ 回弹晃动 → 眨眼，1.8s 严格闭环；影子始终钉在同一地面点、拍地帧最大最实。";

export const keyframes = Object.freeze([
  { t: 0.15, label: "静止呼吸 / 气泡上升" },
  { t: 0.26, label: "休息眨眼" },
  { t: 0.65, label: "压扁蓄力" },
  { t: 0.92, label: "拉伸离地" },
  { t: 1.17, label: "空中变圆（最高点）" },
  { t: 1.44, label: "拍地压扁 / 溅出液滴" },
  { t: 1.66, label: "回弹晃动" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const easeInOutSine = (u) => 0.5 - 0.5 * Math.cos(Math.PI * u);
const DURATION = 1.8;
const LOOP_MS = Math.round(DURATION * 1000);
const T_SQ = 0.5; // starts winding up
const T_UP = 0.84; // pushes off
const T_LIFT = 0.9; // leaves the floor
const T_LAND = 1.44; // splats down
const POP = 0.4; // the resting bubble pops
const HOP = 24; // upstream `hop` option: real world height at the top of the jump
const W0 = 26; // body width at rest (design px)
const H0 = 17; // body height at rest (design px)
const VC = 0.4; // dome / foot split
const GRAVITY = 640;
const DROP_N = 12;
const DRIPS = Object.freeze([
  Object.freeze({ t0: 1.02, dx: -4 }),
  Object.freeze({ t0: 1.18, dx: 3 }),
]);

const GROUND = Object.freeze({ x: 128, y: 58 });

const SLIME = Object.freeze(["#061412", "#0b2f2b", "#12594a", "#1f8f4f", "#47c752", "#a6f06a", "#f0ffd2"]);

const wrapTime = (value, period) => ((value % period) + period) % period;

/** Loop-local time: wraps into [0, duration) and snaps to the exact 1 kHz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const q = Math.round(raw * 1000);
  return (((q % LOOP_MS) + LOOP_MS) % LOOP_MS) / 1000;
}

/** Upstream `curve`: smoothstep between keyframes, flat outside. */
function curveAt(x, list) {
  if (x <= list[0][0]) return list[0][1];
  for (let i = 1; i < list.length; i += 1) {
    const [x0, v0] = list[i - 1];
    const [x1, v1] = list[i];
    if (x <= x1) {
      const u = (x - x0) / (x1 - x0 || 1);
      return v0 + (v1 - v0) * u * u * (3 - 2 * u);
    }
  }
  return list[list.length - 1][1];
}

const spring = (age, hz, damp) => (age < 0 ? 0 : Math.exp(-age * damp) * Math.cos(age * hz * TAU));

// ---- pose (upstream pose()) -----------------------------------------------------------------------
export function poseOf(clock) {
  const age = wrapTime(clock - T_LAND, DURATION);
  let s;
  let z = 0;
  let lean = 0;
  let round = 0.1;
  let q = -1;
  if (clock >= T_LIFT && clock < T_LAND) {
    q = (clock - T_LIFT) / (T_LAND - T_LIFT);
    z = HOP * 4 * q * (1 - q);
    s = curveAt(q, [
      [0, 0.36],
      [0.4, 0.02],
      [0.55, -0.05],
      [0.85, 0.08],
      [1, 0.16],
    ]);
    round = 0.1 + 0.8 * smooth(0, 0.16, q) * (1 - smooth(0.86, 1, q));
  } else if (clock >= T_UP && clock < T_LIFT) {
    s = -0.3 + 0.66 * ease.outCubic(seg(clock, T_UP, T_LIFT));
  } else if (clock >= T_SQ && clock < T_UP) {
    const u = seg(clock, T_SQ, T_UP);
    s = -0.3 * easeInOutSine(u) + 0.018 * Math.sin(clock * TAU * 16) * smooth(0.55, 1, u);
  } else {
    // the splat holds for a beat, then rings out into a wobble; the top sways as it settles
    s = age < 0.06 ? -0.46 : -0.46 * spring(age - 0.06, 2.1, 4.6);
    lean = 0.07 * Math.exp(-age * 4) * Math.sin(age * TAU * 1.9);
    if (clock < T_SQ) s += 0.02 * Math.sin((clock / T_SQ) * TAU);
  }
  return { s, z, lean, round, q, age, W: W0 / Math.sqrt(1 + s), H: H0 * (1 + s) };
}

// ---- half width of the dome (upstream halfW) ------------------------------------------------------
function halfWidth(v, P) {
  if (v < 0 || v > 1) return -1;
  if (v >= VC) {
    const q = (v - VC) / (1 - VC);
    return (P.W / 2) * Math.sqrt(Math.max(0, 1 - q * q));
  }
  const q = (VC - v) / VC;
  const hb = v * P.H;
  const rc = 3;
  let hw = (P.W / 2) * Math.sqrt(Math.max(0, 1 - P.round * q * q));
  if (hb < rc) hw -= rc - Math.sqrt(Math.max(0, rc * rc - (rc - hb) ** 2));
  return hw;
}

// ---- shadow / puddle -----------------------------------------------------------------------------
export function shadowOf(pose) {
  const h = clamp(pose.z / HOP);
  const rx = pose.W * 0.42 + 2 - 1.5 * h;
  return { rx, ry: Math.max(1.6, rx * 0.3), alpha: 0.55 - 0.28 * h, h };
}

export function puddleRadiusOf(clock, pose) {
  if (pose.q >= 0) return (W0 / Math.sqrt(1.36) / 2 + 3) * (1 - 0.22 * pose.q);
  return (
    pose.W / 2 + 3 + 9 * Math.exp(-pose.age * 5) * (1 - Math.exp(-pose.age * 40)) * (clock >= T_LAND || clock < T_SQ ? 1 : 0)
  );
}

// ---- droplets (upstream droplet(): tossed from the splat, landing and creeping home) ---------------
/** Static parameters of droplet i (deterministic per seed, no frame-to-frame state). */
export function dropInfo(i, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const base = i * 13;
  const th = rand(S, base, 1) * TAU;
  const vh = 26 + 46 * rand(S, base, 2);
  const vz = 66 + 84 * rand(S, base, 3);
  const size = rand(S, base, 4) < 0.35 ? 1 : rand(S, base, 5) < 0.7 ? 2 : 3;
  const z0 = 6 + 2 * rand(S, base, 6);
  const r0 = 6 + 4 * rand(S, base, 7);
  const x0 = GROUND.x + Math.cos(th) * r0;
  const y0 = GROUND.y + Math.sin(th) * r0 * 0.6;
  const vx = Math.cos(th) * vh;
  const vy = Math.sin(th) * vh * 0.5;
  const tf = (vz + Math.sqrt(vz * vz + 2 * GRAVITY * z0)) / GRAVITY;
  const lx = x0 + vx * tf;
  const ly = y0 + vy * tf;
  const side = lx >= GROUND.x ? 1 : -1;
  const home = { x: GROUND.x + side * (W0 * 0.5 - 4), y: GROUND.y + (ly - GROUND.y) * 0.15 };
  const creepDur = Math.min(0.55, 0.22 + Math.hypot(lx - home.x, ly - home.y) / 60);
  return { i, x0, y0, z0, vx, vy, vz, tf, lx, ly, home, creepDur, life: tf + 0.14 + creepDur, size };
}

/** Droplet i's state at loop-local time: airborne arc, splat hold, then a creep back home. */
export function dropAt(i, clock, seed = defaultSeed) {
  const info = dropInfo(i, seed);
  const age = wrapTime(clock - T_LAND, DURATION);
  if (age >= info.life) {
    return { ...info, age, alive: false, landed: true, gone: true, x: info.home.x, y: info.home.y, z: 0, u: 1, splat: 0 };
  }
  if (age < info.tf) {
    const u = age / info.tf;
    return {
      ...info,
      age,
      alive: true,
      landed: false,
      gone: false,
      x: info.x0 + info.vx * age,
      y: info.y0 + info.vy * age,
      z: info.z0 + info.vz * age - 0.5 * GRAVITY * age * age,
      u,
      splat: 0,
    };
  }
  if (age < info.tf + 0.14) {
    const k = (age - info.tf) / 0.14;
    return {
      ...info,
      age,
      alive: true,
      landed: true,
      gone: false,
      x: info.lx,
      y: info.ly,
      z: 0,
      u: 1,
      splat: 1 - k,
      creeping: 0,
    };
  }
  const u = seg(age - info.tf - 0.14, 0, info.creepDur);
  return {
    ...info,
    age,
    alive: true,
    landed: true,
    gone: u >= 1,
    x: lerp(info.lx, info.home.x, u),
    y: lerp(info.ly, info.home.y, u),
    z: 0,
    u,
    splat: 0,
    creeping: u,
  };
}

export function dropsAtClock(clock, seed = defaultSeed) {
  const out = [];
  for (let i = 0; i < DROP_N; i += 1) out.push(dropAt(i, clock, seed));
  return out;
}

// ---- spores / drips (small world-space motes above the puddle) ------------------------------------
const SPORES = 7;
export function sporesAtClock(clock, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let i = 0; i < SPORES; i += 1) {
    const life = 1.2 + 0.6 * rand(S, i, 31);
    const t0 = rand(S, i, 32) * DURATION;
    const age = wrapTime(clock - t0, DURATION);
    if (age >= life || age < 0.02) continue;
    const u = age / life;
    list.push({
      i,
      age,
      u,
      x: GROUND.x + (rand(S, i, 33) - 0.5) * 44 + Math.sin(age * 2.1 + i * 1.7) * 3,
      y: GROUND.y + (rand(S, i, 34) - 0.5) * 26,
      z: 1.5 + (6 + 6 * rand(S, i, 35)) * age - 3 * age * age,
      big: rand(S, i, 36) < 0.35,
      tw: 0.6 + 0.4 * Math.sin(age * 7 + i * 2.3),
      alpha: Math.min(1, age * 4) * Math.min(1, (1 - u) * 2.5) * 0.75,
    });
  }
  return list;
}

/** Two drips let go of the underside while it is in the air (upstream DRIPS). */
export function dripsAtClock(clock) {
  const list = [];
  for (const drip of DRIPS) {
    const age = wrapTime(clock - drip.t0, DURATION);
    if (age > 0.5) continue;
    const start = poseOf(drip.t0);
    const z = start.z + 1.2 - 0.5 * GRAVITY * age * age;
    if (z < 0) continue;
    list.push({ i: drip.dx, age, x: GROUND.x + drip.dx, y: GROUND.y, z, alpha: clamp(1 - age / 0.5, 0, 1) });
  }
  return list;
}

// ---- full state -----------------------------------------------------------------------------------
export function slimeAtClock(clock, seed = defaultSeed) {
  const pose = poseOf(clock);
  const splatAge = clock >= T_LAND || clock < T_SQ + 0.3 ? pose.age : -1;
  return {
    clock,
    phase: clock / DURATION,
    seed: sanitizeSeed(seed, defaultSeed),
    ground: { ...GROUND },
    bodyWorld: { x: GROUND.x, y: GROUND.y, z: pose.z },
    pose,
    z: pose.z,
    air: pose.q >= 0,
    shadow: shadowOf(pose),
    shadowGround: { ...GROUND },
    puddleR: puddleRadiusOf(clock, pose),
    splatAge: clock >= T_LAND ? pose.age : clock < 0.4 ? DURATION - (T_LAND - clock) : -1,
    blink: clock > 0.22 && clock < 0.29,
    drops: dropsAtClock(clock, seed),
    spores: sporesAtClock(clock, seed),
    drips: dripsAtClock(clock),
  };
}

// ---- drawing: glints on wet ground ---------------------------------------------------------------
function drawGroundGlints(ctx, project, state) {
  const R = state.puddleR;
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * TAU + state.clock * 0.9;
    const rad = R * (0.5 + 0.18 * Math.sin(state.clock * 1.7 + i));
    const p = projectWorld(project, {
      x: state.ground.x + Math.cos(a) * rad,
      y: state.ground.y + Math.sin(a) * rad * 0.55,
      z: 0.2,
    });
    px(ctx, p.x, p.y, SLIME[6], 0.4 + 0.25 * Math.sin(state.clock * 5 + i));
  }
}

// ---- drawing: puddle + shadow + landed droplets (ground layer) ------------------------------------
function drawPuddle(ctx, project, state) {
  const S = state.seed;
  const p = projectWorld(project, state.ground);
  const R = state.puddleR;
  glowPx(ctx, p.x, p.y, R * 1.35, SLIME[3], 0.12);
  groundDisc(ctx, project, state.ground, Math.max(3, R), {
    step: 2,
    z: 0.06,
    alphaAt: (u) => (1 - u) * (0.55 + 0.08 * Math.sin(state.clock * TAU * 2)),
    colorAt: (u, wx, wy) => {
      const n = rand(S, Math.round(wx * 2), Math.round(wy * 2), 77);
      return u > 0.82 ? SLIME[2] : n > 0.72 ? SLIME[5] : n > 0.4 ? SLIME[4] : SLIME[3];
    },
  });
  drawGroundGlints(ctx, project, state);
  // the wet shadow directly under the body — widest/most solid on the landing splat
  const sh = state.shadow;
  ellipseFill(ctx, p.x, p.y, sh.rx, sh.ry, "#04100c", sh.alpha);
  ellipseFill(ctx, p.x, p.y + 0.5, sh.rx * 0.6, sh.ry * 0.6, "#020a07", sh.alpha * 0.8);
  // splash ring + landing flash just after the splat
  if (state.splatAge >= 0 && state.splatAge < 0.36) {
    const k = state.splatAge / 0.36;
    groundRing(ctx, project, state.ground, {
      radius: (W0 / 2) * 0.7 + 20 * ease.outCubic(k),
      color: SLIME[5],
      alpha: 0.5 * (1 - k),
      thickness: 2,
    });
    groundRing(ctx, project, state.ground, {
      radius: (W0 / 2) * 0.55 + 13 * ease.outCubic(k),
      color: SLIME[6],
      alpha: 0.4 * (1 - k),
    });
    glowPx(ctx, p.x, p.y, 20 + 14 * k, SLIME[5], 0.34 * (1 - k));
  }
  // landed / creeping droplets: a bead of goo with a wet trail behind it
  for (const d of state.drops) {
    if (!d.alive || !d.landed) continue;
    const q = projectWorld(project, { x: d.x, y: d.y, z: 0 });
    const w = d.size + (d.splat > 0 ? 1 : 0);
    for (let j = 0; j < w; j += 1) px(ctx, q.x - (w >> 1) + j, q.y, j === 0 ? SLIME[5] : SLIME[4]);
    px(ctx, q.x, q.y + 1, SLIME[3]);
    if (d.size >= 2 && d.splat <= 0) px(ctx, q.x, q.y - 1, SLIME[5]);
    // trail back along the creep path
    if (d.creeping > 0) {
      const dir = Math.sign(d.lx - d.x) || 1;
      const steps = Math.min(7, Math.max(1, Math.round(Math.abs(d.lx - d.x))));
      for (let j = 1; j <= steps; j += 2) px(ctx, q.x + dir * j, q.y, SLIME[2], 0.6 - j * 0.06);
    }
    glowPx(ctx, q.x, q.y, 4, SLIME[4], 0.18 + 0.1 * (1 - d.u));
  }
}

// ---- drawing: the body (upright in design space at the projected body point) -----------------------
function drawFace(ctx, X, Y, state) {
  const P = state.pose;
  const ev = 0.47;
  const ey = Y - Math.round(P.H * ev);
  const ex = Math.max(3, Math.round(P.W * 0.16));
  const xc = Math.round(P.lean * ev * P.H);
  const air = P.q >= 0;
  const shut = P.age < 0.16 && !air;
  const blink = state.blink;
  const wind = state.clock >= T_SQ && state.clock < T_LIFT ? seg(state.clock, T_SQ, T_UP) : 0;
  const look = air ? (P.q < 0.45 ? -1 : P.q > 0.7 ? 1 : 0) : 0;
  const eh = clamp(Math.round(4 * (1 + P.s * 0.8) - wind * 2 + (air && P.q < 0.6 ? 1 : 0)), 1, 5);
  for (const side of [-1, 1]) {
    const x = X + xc + side * ex - (side > 0 ? 1 : 0);
    if (shut) {
      const a = side < 0 ? 0 : 1;
      const b = 1 - a;
      px(ctx, x + a, ey - 1, SLIME[0]);
      px(ctx, x + b, ey, SLIME[0]);
      px(ctx, x + a, ey + 1, SLIME[0]);
      continue;
    }
    if (blink) {
      px(ctx, x, ey + 1, SLIME[0]);
      px(ctx, x + 1, ey + 1, SLIME[0]);
      continue;
    }
    const top = ey + 2 - eh + look;
    for (let k = 0; k < eh; k += 1) {
      px(ctx, x, top + k, SLIME[0]);
      px(ctx, x + 1, top + k, SLIME[0]);
    }
    px(ctx, x + (look > 0 ? 1 : 0), top + (look > 0 ? 1 : 0), SLIME[6]);
    if (eh >= 4) px(ctx, x + 1, top + eh - 1, SLIME[2]);
  }
  const my = Y - Math.round(P.H * 0.31);
  if (air && P.q < 0.75) {
    px(ctx, X + xc, my, SLIME[0]);
    px(ctx, X + xc - 1, my, SLIME[0]);
    px(ctx, X + xc, my + 1, SLIME[1]);
    px(ctx, X + xc - 1, my + 1, SLIME[1]);
  } else if (!shut) {
    px(ctx, X + xc, my, SLIME[1]);
    px(ctx, X + xc - 1, my, SLIME[1]);
  }
}

function drawBodySprite(ctx, X, Y, state) {
  const P = state.pose;
  const xc = Math.round(P.lean * 0.45 * P.H);
  const rows = Math.max(3, Math.round(P.H));
  for (let r = 0; r <= rows; r += 1) {
    const v = r / rows;
    const hw = halfWidth(v, P);
    if (hw < 0.5) continue;
    const hwi = Math.max(0, Math.round(hw));
    const y = Y - r;
    const base = v > 0.78 ? SLIME[2] : v > 0.45 ? SLIME[3] : v > 0.2 ? SLIME[4] : SLIME[5];
    rect(ctx, X + xc - hwi, y, hwi * 2 + 1, 1, base);
    // rounded rim, darker along the contour
    px(ctx, X + xc - hwi, y, v > 0.24 ? SLIME[2] : SLIME[1]);
    px(ctx, X + xc + hwi, y, v > 0.24 ? SLIME[2] : SLIME[1]);
    // glossy streak hugging the top-left contour
    if (v > 0.42 && v < 0.9) {
      const k = Math.round(hwi * 0.2) + 1;
      px(ctx, X + xc - hwi + k, y, SLIME[5]);
      if (v < 0.8) px(ctx, X + xc - hwi + k + 1, y, SLIME[4]);
    }
    // light pooled along the bottom inside the rim
    if (v < 0.16) {
      for (let dx = -hwi + 1; dx <= hwi - 1; dx += 2) px(ctx, X + xc + dx, y, SLIME[5]);
    }
  }
  // the hot spot: a tiny bright window reflection under the streak
  const hx = X + xc - Math.round(P.W * 0.27);
  const hy = Y - Math.round(P.H * 0.33);
  px(ctx, hx, hy, SLIME[6]);
  px(ctx, hx, hy + 1, SLIME[5]);
  drawFace(ctx, X, Y, state);
  // bubble works its way up through the jelly and pops at the top
  if (state.clock < POP) {
    const alpha = Math.min(1, state.clock / 0.05);
    if (alpha > 0.04) {
      const t = state.clock / POP;
      const v = lerp(0.18, 0.86, ease.inQuad(t));
      const bw = halfWidth(v, P);
      const bx = X + xc + Math.round(P.lean * v * P.H - bw * lerp(0.35, 0.05, t));
      const by = Y - Math.round(v * P.H);
      px(ctx, bx, by, SLIME[6], alpha);
      px(ctx, bx + 1, by, SLIME[5], alpha);
      px(ctx, bx, by + 1, SLIME[5], alpha);
      px(ctx, bx + 1, by + 1, SLIME[4], alpha);
    }
  }
  // a glint on the dome at the top of the hop
  if (P.q > 0.4 && P.q < 0.64) {
    const k = Math.sin(Math.PI * seg(P.q, 0.4, 0.64));
    sparkle(
      ctx,
      X + xc - P.W * 0.21,
      Y - P.H * 0.8,
      1 + 2.5 * k,
      SLIME[6],
      SLIME[5],
      0.5 * k,
    );
  }
  // body light: the slime glows through and tints the air round it
  glowPx(ctx, X + xc, Y - P.H * 0.45, 26 + P.W * 0.3, SLIME[4], 0.17);
  glowPx(ctx, X + xc, Y - P.H * 0.5, 12, SLIME[5], 0.14);
}

// ---- drawing: airborne droplets + spores + drips (world layer) ------------------------------------
function drawAir(ctx, project, state) {
  for (const d of state.drops) {
    if (!d.alive || d.landed) continue;
    const p = projectWorld(project, { x: d.x, y: d.y, z: d.z });
    const prev = projectWorld(project, {
      x: d.x - d.vx * 0.012,
      y: d.y - d.vy * 0.012,
      z: Math.max(0.2, d.z - d.vz * 0.012 + 0.5 * GRAVITY * 0.012 * 0.012),
    });
    linePx(ctx, prev.x, prev.y, p.x, p.y, SLIME[3], 0.7);
    glowPx(ctx, p.x, p.y, 4 + d.size, SLIME[4], 0.3);
    px(ctx, p.x, p.y, d.size >= 2 ? SLIME[6] : SLIME[5]);
    if (d.size >= 2) {
      px(ctx, p.x - 1, p.y, SLIME[4]);
      px(ctx, p.x, p.y + 1, SLIME[3]);
    }
    if (d.size >= 3) {
      px(ctx, p.x + 1, p.y, SLIME[3]);
      px(ctx, p.x - 1, p.y - 1, SLIME[5]);
    }
  }
  // spores drifting up out of the puddle
  for (const s of state.spores) {
    const p = projectWorld(project, s);
    const color = s.tw > 0.8 ? SLIME[6] : SLIME[5];
    px(ctx, p.x, p.y, color, s.alpha);
    if (s.big) {
      px(ctx, p.x + 1, p.y, SLIME[5], s.alpha);
      px(ctx, p.x, p.y + 1, SLIME[4], s.alpha * 0.6);
    }
    glowPx(ctx, p.x, p.y, s.big ? 7 : 4, SLIME[5], (s.big ? 0.4 : 0.28) * s.alpha * s.tw);
  }
  // drips let go of the underside while it is in the air
  for (const d of state.drips) {
    const p = projectWorld(project, d);
    px(ctx, p.x, p.y, SLIME[5], d.alpha);
    px(ctx, p.x, p.y - 1, SLIME[4], d.alpha);
    glowPx(ctx, p.x, p.y, 3, SLIME[4], 0.25 * d.alpha);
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
  const state = slimeAtClock(clock, seed);
  const groundPoint = { x: state.ground.x, y: state.ground.y };
  return [
    {
      // puddle + wet shadow + splash ring + landed droplets, all on the world ground plane
      id: "slime-puddle",
      layer: "ground",
      groundPoint: { ...groundPoint },
      shadowGround: { ...groundPoint },
      shadowAlpha: state.shadow.alpha,
      shadowRadius: state.shadow.rx,
      puddleRadius: state.puddleR,
      draw(ctx, project) {
        drawPuddle(ctx, project, state);
      },
    },
    {
      // the body hops on a real world z arc above the very same ground point
      id: "slime-body",
      layer: "world",
      groundPoint: { ...groundPoint },
      bodyWorld: { ...state.bodyWorld },
      z: state.z,
      air: state.air,
      squash: state.pose.s,
      draw(ctx, project) {
        const p = projectWorld(project, state.bodyWorld);
        drawBodySprite(ctx, Math.round(p.x), Math.round(p.y), state);
      },
    },
    {
      // airborne droplets / spores / drips are world content above the floor
      id: "slime-air",
      layer: "world",
      groundPoint: { ...groundPoint },
      airborne: state.drops.filter((d) => d.alive && !d.landed).length,
      draw(ctx, project) {
        drawAir(ctx, project, state);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx slime, MIT) for the horizontal reference canvas. */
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
    squash: T_SQ,
    up: T_UP,
    lift: T_LIFT,
    land: T_LAND,
    pop: POP,
    hop: HOP,
    width: W0,
    height: H0,
    dropCount: DROP_N,
    gravity: GRAVITY,
    ground: GROUND,
    drips: DRIPS.map((d) => d.t0),
  }),
  phaseTime,
  poseAt: (t) => {
    const clock = phaseTime(t);
    return { clock, ...poseOf(clock) };
  },
  slimeAt: (t, seed = defaultSeed) => slimeAtClock(phaseTime(t), seed),
  shadowAt: (t) => shadowOf(poseOf(phaseTime(t))),
  puddleAt: (t) => {
    const clock = phaseTime(t);
    const pose = poseOf(clock);
    return { radius: puddleRadiusOf(clock, pose), ...pose };
  },
  dropsAt: (t, seed = defaultSeed) => dropsAtClock(phaseTime(t), seed),
  dropInfo,
  dropAt: (i, t, seed = defaultSeed) => dropAt(i, phaseTime(t), seed),
  sporesAt: (t, seed = defaultSeed) => sporesAtClock(phaseTime(t), seed),
  dripsAt: (t) => dripsAtClock(phaseTime(t)),
});