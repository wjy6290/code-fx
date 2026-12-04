// Sample — pixelfx critters/ghost, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/critters/ghost.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a sheet ghost bobs and drifts lazily over the floor;
// its four-lobed scalloped hem ripples lobe by lobe and the lower sheet trails *behind* the drift; little arms
// flutter; it glances about and blinks; motes trickle off its hem and fade as they sink and drift; a cold glow
// wraps it and a cold light pool lies on the floor under it. 2.4 s loop.
//
// Oblique rebuild:
//   * the lazy drift is a *world ground* path (x = sin(a), y = sin(2a), real world units) and the ghost keeps a
//     real low flight height z (hem 8.8 .. 13.2 world units), so it floats above the oblique floor instead of
//     sliding along the screen; the drifting hem lag is the projected x-delta of the path 90 ms in the past, and
//     the whole sheet is sheared along that lag (the trailing hem pixels are provably behind the drift);
//   * a separate `ground` item draws the soft shadow + cold light pool at exactly the ghost's (x, y), z = 0; the
//     shadow shrinks/fades as the ghost climbs and the two layers share one world anchor every frame;
//   * motes are closed-form world particles: each is born at the hem of `pathAt(phase - age)` and sinks toward
//     the floor in real z (they are drawn through the host projection, never at screen-fixed pixels);
//   * the loop clock is quantised on a 120 Hz grid and reduced modulo 2.4 s, so `frameAt(t)` is strictly
//     periodic (`hash(t) == hash(t + duration)`), jump-safe and non-empty at any time; every persistent motion
//     (hem ripple, arm flutter, mouth pulse) is a sine of the loop phase with an integer frequency.
//
// The ghost is ambient: it is not attached to an actor and needs no anchor queries, only the world projection.

import { TAU, clamp, fitPalette, mixHex, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { ellipseFill, glowPx, groundDisc, px } from "../lib/pixel.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/critters/ghost.js";

export const id = "ghost";
export const name = "床单鬼";
export const referenceEffectId = "pixelfx:critters/ghost";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 1;
export const description =
  "床单鬼贴地低空飘：沿世界地面 8 字漂移，扇贝下摆逐瓣波动并整片拖在漂移后方、小手臂扑动、左右张望并眨眼、下摆漏下光尘（真实 z 下沉到地面），同一 (x,y) 的地面影子/冷光池随高度缩小变淡；2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.15, label: "起手低飘（下摆向漂移反方向甩）" },
  { t: 0.5, label: "张望向右 / 下摆起伏" },
  { t: 1.2, label: "漂移折返，下摆甩在身后" },
  { t: 1.99, label: "眨眼" },
  { t: 2.15, label: "光尘从下摆漏下" },
  { t: 2.35, label: "收尾 / 回到循环起点" },
]);

// ---- timeline / loop -----------------------------------------------------------------------------

const DURATION = duration;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS); // 288 frames per loop
const mod1 = (v) => ((v % 1) + 1) % 1;

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid (strictly periodic). */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

// ---- palettes (the upstream defaults, resampled to the cold sheet ramp) ---------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#10142a", "#232c52", "#3e4f86", "#6b84bb", "#a3b8e2", "#d8e4ff", "#ffffff"];
const GHOST = fitPalette(REF_PALETTE, 7); // deep night blue -> white
const SHADOW_INK = mixHex(GHOST[0], "#05040a", 0.6);

// ---- flight path (closed world curve + real height) ----------------------------------------------

/** Lazy drift over the floor: a closed, strictly periodic 8-ish curve in world units. */
export const ORBIT = Object.freeze({ cx: -6, cy: 10, ax: 18, ay: 30 });
const HEM_Z = 11; // mean hem height above the floor (world z)
const HEM_Z_BOB = 2.2; // hem bob amplitude -> hem z stays inside [8.8, 13.2]
const HEM_Z_MIN = HEM_Z - HEM_Z_BOB;
const HEM_Z_MAX = HEM_Z + HEM_Z_BOB;
const LAG_SECONDS = 0.09; // how far the lower sheet trails behind the drift

/** World path at loop phase 0..1: ground x/y plus the hem height z. */
export function pathAt(phase) {
  const a = phase * TAU;
  return {
    a,
    x: ORBIT.cx + ORBIT.ax * Math.sin(a),
    y: ORBIT.cy + ORBIT.ay * Math.sin(2 * a),
    z: HEM_Z + HEM_Z_BOB * Math.sin(2 * a + 0.8),
  };
}

/** Complete ghost state at effect-local time t (single source of truth for the sample and the tests). */
export function ghostAt(t) {
  const clock = phaseTime(t);
  const phase = clock / DURATION;
  const p = pathAt(phase);
  const vx = ((ORBIT.ax * TAU) / DURATION) * Math.cos(p.a);
  const vy = ((ORBIT.ay * 2 * TAU) / DURATION) * Math.cos(2 * p.a);
  const lag = pathAt(phase - LAG_SECONDS / DURATION);
  return {
    clock,
    phase,
    a: p.a,
    x: p.x,
    y: p.y,
    z: p.z,
    vx,
    vy,
    lagX: lag.x - p.x, // < 0 when drifting +x: the hem trails opposite to the drift
    ground: { x: p.x, y: p.y },
    hemWorld: { x: p.x, y: p.y, z: p.z },
    shadowWorld: { x: p.x, y: p.y, z: 0 },
  };
}

/** Trailing-hem evidence at t: sign(dot(hem lag, drift velocity)) is negative while it drifts. */
export function hemTrailAt(t) {
  const st = ghostAt(t);
  return { lagX: st.lagX, vx: st.vx, trailing: -st.lagX * st.vx };
}

// ---- motes: closed-form world particles that sink off the hem ------------------------------------

const MOTE_COUNT = 12;

function moteTable(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: MOTE_COUNT }, (_, i) => ({
    i,
    p0: rand(S, i, 11),
    life: randRange(S, i, 12, 0.9, 1.6), // < duration: every mote is re-born once per loop
    ox: randRange(S, i, 13, -10, 10),
    drift: randRange(S, i, 14, -2.5, 2.5),
    fall: randRange(S, i, 15, 5, 11),
    sway: rand(S, i, 16) * TAU,
  }));
}

/** Alive motes at t: born at the hem `age` seconds ago, sinking in real world z toward the floor. */
export function motesAt(t, options = {}) {
  const S = sanitizeSeed(options.seed, defaultSeed);
  const clock = phaseTime(t);
  const phase = clock / DURATION;
  const out = [];
  for (const mote of moteTable(S)) {
    const age = mod1(phase - mote.p0) * DURATION;
    if (age >= mote.life) continue;
    const k = age / mote.life;
    const spawnPhase = mod1(phase - age / DURATION);
    const spawn = pathAt(spawnPhase);
    const z0 = spawn.z + 1.5;
    const z = Math.max(0.3, z0 - z0 * Math.pow(k, 1.25));
    const world = {
      x: spawn.x + mote.ox + Math.sin(age * 2.2 + mote.sway) * 2.4 + mote.drift * age,
      y: spawn.y + Math.cos(age * 1.7 + mote.sway) * 1.5,
      z,
    };
    const alpha = Math.min(1, k * 6) * Math.min(1, (1 - k) * 2.2) * (0.6 + 0.4 * Math.sin(age * 8 + mote.i * 1.7));
    out.push({ i: mote.i, world, age, life: mote.life, k, alpha: clamp(alpha), spawn: { x: spawn.x, y: spawn.y, z: z0 }, spawnPhase });
  }
  return out;
}

// ---- drawing: the sheet --------------------------------------------------------------------------

const R = 10.5; // body radius the dome is built on
const TOP = 2 * R + 9; // sheet height above the hem line (px)
const NL = 4; // hem lobes
const HW = R + 2.2; // hem half width
const LW = (2 * HW) / NL;
const LIGHT_X = -9; // gloss/light direction (local px)
const LIGHT_H = TOP + 1;

/** Half-width of the sheet h px above the hem: a dome over a body that flares toward the hem. */
function halfW(h) {
  if (h > TOP || h < -1) return -1;
  if (h > TOP - R) return Math.sqrt(Math.max(0, R * R - (h - (TOP - R)) ** 2));
  return R + 2.2 - 2.2 * Math.pow(clamp(h / (TOP - R)), 0.7);
}

/** One scalloped hem lobe: j is the lobe, u the offset inside it (-1..1), d how deep it dips below the hem. */
function lobeAt(X, ph) {
  const j = clamp(Math.floor((X + HW) / LW), 0, NL - 1);
  const c = -HW + (j + 0.5) * LW;
  const u = (X - c) / (LW / 2);
  return { j, u, d: (2.2 + 1.1 * Math.sin(ph - j * 1.5)) * Math.sqrt(Math.max(0, 1 - u * u)) };
}

/**
 * Build the sheet silhouette + shading as a local pixel map (x right, h up from the hem line). `lagX` shears the
 * lower sheet backward along the drift (the upstream `lagX` idea, but in world-projected screen x).
 */
function buildSheet(phase, lagX) {
  const ph = phase * TAU * 2;
  const off = (h) => lagX * Math.pow(1 - clamp(h / TOP), 1.4);
  const inside = (x, h) => {
    const o = off(h);
    if (h < 0) {
      const L = lobeAt(x - o, ph);
      if (-h > L.d) return false;
    }
    const hw = halfW(Math.max(0, h));
    return hw >= 0 && Math.abs(x - o) <= hw;
  };
  const arm = (x, h) => {
    for (const s of [-1, 1]) {
      const ax = s * (R + 1.2) + off(13);
      const ah = 13 + 1.6 * Math.sin(ph + s * 1.3);
      if (((x - ax) / 3) ** 2 + ((h - ah) / 2.2) ** 2 <= 1) return true;
    }
    return false;
  };
  const any = (x, h) => inside(x, h) || arm(x, h);
  const lit = (x, h, k) => any(LIGHT_X + (x - LIGHT_X) / k, LIGHT_H + (h - LIGHT_H) / k);

  const cells = new Map();
  const put = (x, h, color, alpha) => cells.set(`${x},${h}`, { x, h, color, alpha });
  for (let h = -6; h <= TOP + 2; h += 1) {
    for (let x = -18; x <= 18; x += 1) {
      const X = x + 0.5;
      const H = h + 0.5;
      if (!any(X, H)) continue;
      let ci = lit(X, H, 0.62) ? 5 : 4;
      if (!any(X + 2.4, H - 1.8)) ci = 3;
      if (!any(X + 1.2, H - 1) && X > 2) ci = 2;
      // the gloss: a thin bright arc just inside the top-left of the dome
      if (H > TOP - R - 2 && X < 1 && !any(X - 1.5, H + 1.5) && any(X - 0.6, H + 0.6)) ci = 6;
      // the hem: each lobe darker underneath, a crease where two lobes meet
      if (H < 1) {
        const L = lobeAt(X - off(H), ph);
        if (L.u > 0.1 || H < 1.2 - L.d) ci = Math.min(ci, 3);
      }
      // folds: short creases running down into the notches between the lobes, lit on their left
      if (H < 7 && H >= -0.5) {
        for (let j = 1; j < NL; j += 1) {
          const cx = -HW + j * LW + 0.6 * Math.sin(ph - j);
          const w = (7 - H) * 0.09;
          if (Math.abs(X - off(H) - cx) <= w + 0.3) ci = Math.min(ci, 3);
          else if (cx - (X - off(H)) > w + 0.3 && cx - (X - off(H)) < w + 1.3 && ci === 4) ci = 5;
        }
      }
      put(x, h, GHOST[ci], H < 2 ? 0.86 : 0.95);
    }
  }
  // 1 px outline, picked per side (dark above the folds, a shade below)
  const shell = new Map(cells);
  const has = (x, h) => shell.has(`${x},${h}`);
  for (const cell of shell.values()) {
    for (const [dx, dh] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      const nx = cell.x + dx;
      const nh = cell.h + dh;
      const key = `${nx},${nh}`;
      if (shell.has(key)) continue;
      const color = has(nx, nh + 1) ? GHOST[2] : GHOST[1];
      cells.set(key, { x: nx, h: nh, color, alpha: 1 });
    }
  }
  return cells;
}

function drawSheet(ctx, X, Y, phase, lagX) {
  // the cold glow wraps the sheet (drawn first, behind the body)
  glowPx(ctx, X, Y - Math.round(TOP * 0.55), 30, GHOST[3], 0.2);
  glowPx(ctx, X - 3, Y - Math.round(TOP * 0.72), 11, GHOST[5], 0.1);
  for (const cell of buildSheet(phase, lagX).values()) {
    px(ctx, X + cell.x, Y - cell.h, cell.color, cell.alpha);
  }
}

// the face: two eyes that glance about and blink, a little mouth that oohs (upstream beats, loop-local clock)
function drawFace(ctx, X, Y, clock) {
  const look = clock < 0.7 ? 0 : clock < 1.3 ? 1 : clock < 1.9 ? -1 : 0;
  const blink = clock > 1.95 && clock < 2.03;
  const eyeH = Math.round(TOP - R + 1); // ~21 px above the hem line
  const mo = 0.5 + 0.5 * Math.sin((clock / DURATION) * TAU * 2); // integer frequency: 2 oohs per loop
  for (const s of [-1, 1]) {
    const ex = Math.round(s * 4 - (s > 0 ? 1 : 0) + look);
    if (blink) {
      px(ctx, X + ex, Y - (eyeH - 2), GHOST[1]);
      px(ctx, X + ex + 1, Y - (eyeH - 2), GHOST[1]);
    } else {
      for (let k = 0; k < 4; k += 1) {
        px(ctx, X + ex, Y - (eyeH - k), GHOST[0]);
        px(ctx, X + ex + 1, Y - (eyeH - k), GHOST[0]);
      }
      px(ctx, X + ex + (look < 0 ? 0 : 1), Y - eyeH, GHOST[2]);
    }
  }
  const my = eyeH - 6;
  const mx = Math.round(look);
  px(ctx, X + mx - 1, Y - my, GHOST[1]);
  px(ctx, X + mx, Y - my, GHOST[1]);
  if (mo > 0.4) {
    px(ctx, X + mx - 1, Y - (my - 1), GHOST[0]);
    px(ctx, X + mx, Y - (my - 1), GHOST[0]);
  }
}

// ---- drawing: motes off the hem ------------------------------------------------------------------

function drawMotes(ctx, project, state, motes) {
  for (const mote of motes) {
    const p = project(mote.world);
    const tw = 0.5 + 0.5 * Math.sin(mote.age * 8 + mote.i * 1.7);
    px(ctx, p.x, p.y, tw > 0.8 ? GHOST[6] : GHOST[5], mote.alpha);
    if (mote.k < 0.45) {
      glowPx(ctx, p.x, p.y, 3.2, GHOST[4], 0.14 * mote.alpha);
      px(ctx, p.x, p.y - 1, GHOST[4], mote.alpha * 0.7);
    }
  }
}

// ---- drawing: ground layer (shadow + cold light pool, always at the same world (x, y)) -----------

function drawGround(ctx, project, state) {
  const g = project(state.shadowWorld);
  const hgt = clamp((state.z - HEM_Z_MIN) / (HEM_Z_MAX - HEM_Z_MIN));
  const rx = 11 - 3 * hgt;
  ellipseFill(ctx, g.x, g.y, rx, rx * 0.45, GHOST[0], 0.55 - 0.2 * hgt);
  ellipseFill(ctx, g.x, g.y, rx * 0.6, rx * 0.6 * 0.45, SHADOW_INK, 0.4 - 0.12 * hgt);
  groundDisc(ctx, project, { x: state.x, y: state.y }, 24, {
    step: 3,
    alphaAt: (u) => (0.09 + 0.05 * (1 - hgt)) * (1 - u) * (1 - u),
    colorAt: () => GHOST[4],
  });
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const state = ghostAt(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const motes = motesAt(state.clock, { seed });
  const groundPoint = { x: state.x, y: state.y };
  return [
    {
      // the shadow + cold floor light live on the ground layer at the ghost's current (x, y)
      id: "ghost-ground",
      layer: "ground",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        drawGround(ctx, project, state);
      },
    },
    {
      // the sheet is a world item one real height above that same ground point
      id: "ghost-body",
      layer: "world",
      groundPoint: { ...groundPoint },
      hemWorld: { ...state.hemWorld },
      draw(ctx, project) {
        const p = project(state.hemWorld);
        const X = Math.round(p.x);
        const Y = Math.round(p.y);
        drawSheet(ctx, X, Y, state.phase, state.lagX);
        drawFace(ctx, X, Y, state.clock);
      },
    },
    {
      // motes fall off the hem in real world z; they are drawn after the sheet (in front of it)
      id: "ghost-motes",
      layer: "world",
      groundPoint: { ...groundPoint },
      draw(ctx, project) {
        drawMotes(ctx, project, state, motes);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx ghost, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: original.meta.bg ?? "ground",
  });
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DURATION, loopFps: LOOP_FPS, loopFrames: LOOP_FRAMES, orbit: ORBIT, hemZ: HEM_Z, hemZBob: HEM_Z_BOB, lagSeconds: LAG_SECONDS, motes: MOTE_COUNT }),
  phaseTime,
  pathAt,
  ghostAt,
  hemTrailAt,
  motesAt,
  sheet: Object.freeze({ r: R, top: TOP, lobes: NL, halfWidth: HW }),
});