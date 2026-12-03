// Sample — pixelfx nature/root-snare, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/root-snare.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the hold-then-break structure itself is adapted there from Sprite
// Fusion's ice freeze, MIT). Beats kept: the floor cracks and roots burst up round the character, spiralling round
// its legs; they cinch tight with a snap, hold (small leaves open, green motes rise), flash white and crumble into
// bark chunks, dust and a last green haze. One-shot, 2.7 s.
//
// Oblique rebuild:
//   * the snare is committed to the target's *feet ground anchor*: every root path starts at z = 0 on the target's
//     ground point (`resolveAnchor("target", "feet", t)`), climbs into a world-space helix around the legs and
//     tightens radially, so the whole trap is a real 3D volume the oblique projection squashes correctly;
//   * each root is split at the target's depth: segments whose ground y is in front of the target are handed to
//     `actor: "target", relativeOrder: +1` (drawn after the target sprite, wrapping its legs from the front), the
//     rest to `relativeOrder: -1` (drawn before the sprite, hidden behind the legs). Both halves are drawn every
//     frame, so the roots really wrap around the character;
//   * the ground layer carries the burst points / floor cracks / mossy seep / settling dust, all anchored on the
//     target's ground point; the target itself is drawn by the scene host;
//   * bark chunks are closed-form world-space bodies with a real z(t) parabola after the break, so any frame can be
//     rendered straight from its timestamp (no carried state).

import { TAU, clamp, ease, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { glowPx, groundDisc, groundRing, linePx, projectWorld, px, sparkle, style, worldLine } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/nature/root-snare.js";

export const id = "root-snare";
export const name = "缠根束缚";
export const referenceEffectId = "pixelfx:nature/root-snare";
export const duration = 2.7;
export const loop = false;
export const defaultSeed = 7;
export const description =
  "目标脚下地面开裂 → 五条树根从脚点 z=0 破土、绕腿螺旋上升（前/后双层分别包住双腿）→ 0.62s 收紧一记白光 → 绿芽与光点 → 1.75s 崩解成树皮碎块、尘雾与余辉，2.7s 清空。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "地面开裂 / 绿光渗出" },
  { t: 0.45, label: "树根破土绕腿" },
  { t: 0.62, label: "收紧（snap）" },
  { t: 1.1, label: "束缚保持 / 绿芽光点" },
  { t: 1.74, label: "崩解前闪白" },
  { t: 1.95, label: "树皮碎块飞散" },
  { t: 2.45, label: "尘雾沉降" },
]);

// ---- timeline -------------------------------------------------------------------------------------
const DURATION = 2.7;
const CINCH = 0.62; // the trap snaps tight
const BREAK = 1.75; // roots flash and crumble
const CLEAR = 2.7; // empty by contract from here on
const GROW = 0.32; // one root's growth time (upstream)
const NP = 40; // path samples per root
const ROOTS = 5;
const GRAVITY = 520; // world units / s^2 for bark chunks

const BARK = Object.freeze(["#140c08", "#2a1a10", "#46301e", "#64462a", "#86623a", "#a8824e", "#ccaa70", "#ecd6a0"]);
const MOSS = Object.freeze(["#123818", "#2f7a2a", "#6cb83a", "#c8f070"]);
const SOIL = Object.freeze({ dark: "#1a120b", mid: "#2e2114", light: "#4a3520", lip: "#6b4d2c" });

// ---- target ground point --------------------------------------------------------------------------
const TARGET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 0 }); // built-in scene target (contract section 5)

/** The trap's anchor: the target's feet on the ground plane (query time is clamped inside the one-shot). */
export function baseOf(resolveAnchor, t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const feet = anchorOf(resolveAnchor, "target", "feet", time, TARGET_FALLBACK);
  return { x: feet.x, y: feet.y, z: 0 };
}

// ---- growth / squeeze / burst helpers --------------------------------------------------------------
/** One root's grow-in progress 0..1 (upstream `grow`). */
export const growthAt = (time, at, dur = GROW) => ease.outCubic(clamp((time - at) / dur));
/** The radial squeeze applied while cinched (upstream `squeeze`). */
export function squeezeAt(time) {
  return smooth(CINCH - 0.03, CINCH + 0.05, time) * (1 - 0.4 * smooth(CINCH + 0.05, CINCH + 0.25, time));
}

/** Deterministic root parameters (same table as the upstream Rng draws, hashed per (seed, i, salt)). */
export function rootsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: ROOTS }, (_, i) => ({
    i,
    th0: (i / ROOTS) * TAU + randRange(S, i, 1, -0.3, 0.3),
    dir: i % 2 ? 1 : -1,
    turns: randRange(S, i, 2, 1.1, 1.6),
    legR: randRange(S, i, 3, 6.0, 8.0),
    h: randRange(S, i, 4, 9, 15),
    at: 0.16 + i * 0.07 + randRange(S, i, 5, 0, 0.04),
    bulge: randRange(S, i, 6, 1.2, 2.8),
    buds: [randRange(S, i, 7, 0.38, 0.55), randRange(S, i, 8, 0.63, 0.85)],
  }));
}

/**
 * One root path in world space: starts exactly at the target's ground point (radius 0.6, z = 0), bursts out and
 * spirals round the legs while climbing; `cinch` squeezes the helix radius before the break.
 */
export function rootPath(feet, root, cinch = 0) {
  const points = [];
  for (let k = 0; k <= NP; k += 1) {
    const s = k / NP;
    const radius = 0.6 + (root.legR - 0.6) * ease.outCubic(Math.min(1, s * 3.2)) + root.bulge * Math.sin(Math.PI * s);
    const squeezed = radius - 1.6 * cinch * ease.inQuad(Math.min(1, s * 2));
    const th = root.th0 + root.dir * TAU * root.turns * s;
    points.push({
      x: feet.x + Math.cos(th) * squeezed,
      y: feet.y + Math.sin(th) * squeezed,
      z: root.h * Math.pow(s, 1.05),
      s,
    });
  }
  return points;
}

// ---- bark chunks after the break -------------------------------------------------------------------
/** Closed-form bark bodies thrown off every root at BREAK (position, velocity, life). */
export function chipsOf(feet, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const roots = rootsOf(S);
  const chips = [];
  for (const root of roots) {
    const points = rootPath(feet, root, 1);
    let n = 0;
    for (let i = 2; i < NP; i += 4) {
      const q = points[i];
      const life = Math.min(randRange(S, root.i * 31 + i, 21, 0.55, 0.9), DURATION - 0.06 - BREAK);
      chips.push({
        key: `${root.i}:${i}`,
        x: q.x,
        y: q.y,
        z: Math.max(0.6, q.z),
        vx: (Math.sign(q.x - feet.x) || 1) * randRange(S, root.i * 31 + i, 22, 18, 62) + (q.x - feet.x) * 1.6,
        vy: randRange(S, root.i * 31 + i, 23, -20, 20),
        vz: randRange(S, root.i * 31 + i, 24, 26, 88),
        spin: randRange(S, root.i * 31 + i, 25, 0, TAU),
        size: clamp(1.2 + root.h * 0.08, 1.5, 2.6),
        t0: BREAK + rand(S, root.i * 31 + i, 26) * 0.03,
        life,
        color: BARK[2 + (n % 3)],
        lit: BARK[5],
      });
      n += 1;
    }
  }
  return chips;
}

/** Chunk state at time t (null when not alive). z is a real world parabola, resting exactly on the floor. */
export function chipAt(chip, t) {
  const age = t - chip.t0;
  if (age < 0 || age >= chip.life) return null;
  const z = Math.max(0, chip.z + chip.vz * age - 0.5 * GRAVITY * age * age);
  const rest = chip.z + chip.vz * age - 0.5 * GRAVITY * age * age <= 0;
  const slide = rest ? Math.max(0, age - 0.35) : 0;
  return {
    x: chip.x + chip.vx * age + (rest ? chip.vx * slide * 0.15 : 0),
    y: chip.y + chip.vy * age,
    z,
    alpha: Math.min(1, (chip.life - age) / 0.18),
    rest,
    age,
  };
}

// ---- drawing: the ground layer (cracks, soil, moss, dust) -----------------------------------------
function crackOf(i, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return {
    i,
    angle: (i / 8) * TAU + randRange(S, i, 41, -0.22, 0.22),
    length: randRange(S, i, 42, 13, 26),
    wobble: randRange(S, i, 43, -1.4, 1.4),
  };
}

function drawGroundBase(ctx, project, time, feet, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const fade = 1 - smooth(CLEAR - 0.5, CLEAR - 0.08, time);
  const open = ease.outCubic(clamp(time / 0.25));
  const hold = smooth(0.3, CINCH, time) * (1 - smooth(BREAK, BREAK + 0.4, time));
  // soil and mossy light at the burst point
  groundDisc(ctx, project, feet, 8.5, {
    step: 1,
    z: 0.1,
    alphaAt: (u) => (0.5 - 0.32 * u) * (0.6 + 0.4 * clamp(time / 0.4)) * fade,
    colorAt: (u, wx, wy) => {
      const n = rand(S, Math.round(wx * 2), Math.round(wy * 2), 51);
      return n > 0.8 ? SOIL.lip : n > 0.4 ? SOIL.mid : SOIL.dark;
    },
  });
  // cracks racing out from under the target's feet, lit green from below
  const hot = smooth(0, 0.3, time) * (1 - smooth(0.5, 1.4, time));
  for (let c = 0; c < 8; c += 1) {
    const crack = crackOf(c, seed);
    const len = crack.length * open;
    if (len < 1) continue;
    let prev = { x: feet.x, y: feet.y, z: 0.15 };
    const segs = 4;
    for (let k = 1; k <= segs; k += 1) {
      const d = (len * k) / segs;
      const wob = crack.wobble * Math.sin((k / segs) * Math.PI) * 1.6;
      const wp = {
        x: feet.x + Math.cos(crack.angle) * d - Math.sin(crack.angle) * wob,
        y: feet.y + Math.sin(crack.angle) * d + Math.cos(crack.angle) * wob,
        z: 0.15,
      };
      worldLine(ctx, project, prev, { ...wp, z: 0.2 }, SOIL.dark, 0.85 * fade);
      if (hot > 0.1) worldLine(ctx, project, prev, wp, hot > 0.5 ? MOSS[3] : MOSS[2], hot * 0.8 * fade);
      if (k % 2 === 0 && hot > 0.3) {
        const p = projectWorld(project, wp);
        glowPx(ctx, p.x, p.y, 5, MOSS[2], 0.24 * hot * fade);
      }
      prev = wp;
    }
  }
  // green light seeping up while the roots hold
  if (hold > 0) {
    const p = projectWorld(project, feet);
    glowPx(ctx, p.x, p.y - 1, 26, MOSS[2], 0.22 * hold * fade);
    glowPx(ctx, p.x, p.y - 2, 12, MOSS[3], 0.16 * hold * fade);
  }
  // after the break: an expanding dust ring and settling haze
  if (time >= BREAK) {
    const age = time - BREAK;
    const g = clamp(age / 0.9);
    const k = (1 - g) * fade;
    if (k > 0) {
      groundRing(ctx, project, feet, { radius: 8 + 20 * ease.outCubic(g), color: SOIL.lip, alpha: 0.4 * k, thickness: 2 });
      groundRing(ctx, project, feet, { radius: 6 + 15 * ease.outCubic(g), color: SOIL.mid, alpha: 0.3 * k });
      groundDisc(ctx, project, feet, 14 + 10 * g, {
        step: 2,
        z: 0.3,
        alphaAt: (u) => (1 - u) * 0.28 * k,
        colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 61) > 0.6 ? SOIL.lip : SOIL.mid),
      });
    }
    // dust already in the air during the crumble
    for (let i = 0; i < 12; i += 1) {
      const t0 = BREAK + rand(S, i, 62) * 0.12;
      const life = randRange(S, i, 63, 0.5, 0.9);
      const a = age - (t0 - BREAK);
      if (a < 0 || a > life) continue;
      const u = a / life;
      const ang = rand(S, i, 64) * TAU;
      const dist = 4 + 12 * ease.outCubic(u) * randRange(S, i, 65, 0.5, 1);
      const wp = {
        x: feet.x + Math.cos(ang) * dist,
        y: feet.y + Math.sin(ang) * dist * 0.8,
        z: 0.6 + randRange(S, i, 66, 2, 9) * u,
      };
      const p = projectWorld(project, wp);
      style(ctx, u < 0.5 ? SOIL.lip : SOIL.mid, (1 - u) * 0.55 * fade);
      px(ctx, p.x, p.y);
    }
  }
  // the very last of the dust keeps the one-shot readable right up to its duration
  const tail = clamp((CLEAR - time) / 0.34);
  if (time > BREAK + 0.5 && tail > 0.02) {
    for (let i = 0; i < 7; i += 1) {
      const ang = rand(S, i, 71) * TAU;
      const dist = randRange(S, i, 72, 2, 13);
      const drift = Math.sin(time * 1.4 + i) * 1.5;
      const p = projectWorld(project, {
        x: feet.x + Math.cos(ang) * dist + drift,
        y: feet.y + Math.sin(ang) * dist * 0.6,
        z: 1 + randRange(S, i, 73, 0, 6) * (1.05 - tail),
      });
      style(ctx, MOSS[1], 0.22 * tail);
      px(ctx, p.x, p.y);
    }
    const p = projectWorld(project, feet);
    glowPx(ctx, p.x, p.y - 2, 12 + 10 * (1 - tail), MOSS[1], 0.12 * tail);
  }
}

// ---- drawing: bark strokes -------------------------------------------------------------------------
/** One thick bark stroke from world a -> world b, lit on its upper side and dark underneath. */
function barkStroke(ctx, project, a, b, width, seed, key) {
  const pa = projectWorld(project, a);
  const pb = projectWorld(project, b);
  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const n = Math.max(1, Math.round(width));
  const up = ny > 0 ? -1 : 1; // sign that moves towards smaller screen y (the lit side)
  const grain = rand(seed, key, 81);
  for (let k = -n; k <= n; k += 1) {
    const q = Math.abs(k) / n;
    const litSide = k * up > 0;
    let color;
    if (litSide) color = q > 0.7 ? BARK[7] : q > 0.3 ? BARK[6] : BARK[5];
    else color = q > 0.6 ? BARK[1] : BARK[2];
    if (grain > 0.72 && q < 0.25) color = BARK[4];
    const ox = k * nx;
    const oy = k * ny;
    linePx(ctx, pa.x + ox, pa.y + oy, pb.x + ox, pb.y + oy, color);
  }
  // rootlet hairs off the underside now and then
  if (key % 7 === 3 && width > 1.4) {
    const hx = (pa.x + pb.x) / 2 - nx * up * (n + 1);
    const hy = (pa.y + pb.y) / 2 - ny * up * (n + 1);
    px(ctx, hx, hy, BARK[2], 1);
    px(ctx, hx + nx * 2, hy + ny * 2, BARK[3], 0.8);
  }
}

function drawLeaf(ctx, x, y, size, alpha) {
  if (alpha <= 0.02) return;
  const s = Math.max(1, Math.round(size));
  const X = Math.round(x);
  const Y = Math.round(y);
  style(ctx, MOSS[3], alpha);
  ctx.fillRect(X, Y - 1, 1, 1);
  style(ctx, MOSS[2], alpha);
  ctx.fillRect(X - s, Y - 1, 1, 1);
  ctx.fillRect(X + s, Y - 1, 1, 1);
  ctx.fillRect(X, Y, s * 2 + 1, 1);
  style(ctx, MOSS[1], alpha * 0.85);
  ctx.fillRect(X, Y + 1, Math.max(1, s - 1), 1);
}

// ---- drawing: roots (split into the actor's back/front slots) --------------------------------------
function drawRoots(ctx, project, time, feet, roots, front, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cinch = squeezeAt(time);
  const flashT = BREAK - time;
  const snapAge = time - CINCH;
  // the roots themselves exist only until the break; from BREAK on only bark debris survives
  if (time < BREAK) {
    for (const root of roots) {
      const g = growthAt(time, root.at);
      if (g <= 0) continue;
      const points = rootPath(feet, root, cinch);
      const n = Math.min(NP, Math.floor(NP * g));
      for (let k = 0; k < n; k += 1) {
        const a = points[k];
        const b = points[k + 1];
        const midY = (a.y + b.y) * 0.5;
        if ((midY >= feet.y) !== front) continue;
        const taper = 0.9 + 2.1 * Math.pow(1 - a.s, 0.8);
        barkStroke(ctx, project, a, b, taper, S, root.i * 97 + k);
      }
      // buds open into small leaves while the trap holds
      if (time >= CINCH + 0.1) {
        for (let bi = 0; bi < root.buds.length; bi += 1) {
          const b = root.buds[bi];
          if (b > g) continue;
          const q = points[Math.min(NP, Math.floor(b * NP))];
          if (q.z < 0.5) continue;
          if ((q.y >= feet.y) !== front) continue;
          const lk = clamp((time - CINCH - 0.1 - bi * 0.2) / 0.25);
          if (lk <= 0.02) continue;
          const p = projectWorld(project, q);
          drawLeaf(ctx, p.x + (bi === 0 ? 2 : -2), p.y - 2, 1.6 * lk, 0.9 * lk);
          glowPx(ctx, p.x, p.y, 4, MOSS[2], 0.16 * lk);
        }
      }
      // the snap as they cinch: a few hard white/green sparks on the front half
      if (front && snapAge > 0 && snapAge < 0.14) {
        for (let s = 0; s < 3; s += 1) {
          const q = points[Math.min(n, Math.floor((0.55 + s * 0.14) * NP))];
          if (!q) continue;
          const p = projectWorld(project, q);
          const k = 1 - snapAge / 0.14;
          sparkle(ctx, p.x, p.y, 2 + Math.round(3 * k), "#f8ffe0", MOSS[3], 0.8 * k);
          glowPx(ctx, p.x, p.y, 6, MOSS[2], 0.3 * k);
        }
      }
      // the white flash just before they go: every visible root pixel turns white
      if (front && flashT > 0 && flashT < 0.05) {
        const k = 1 - flashT / 0.05;
        for (let j = 0; j <= n; j += 2) {
          const q = points[j];
          if (q.z <= 0.2 || q.y < feet.y) continue;
          const p = projectWorld(project, q);
          style(ctx, k > 0.5 ? "#f4ffe8" : MOSS[3], 0.9 * k);
          px(ctx, p.x, p.y);
        }
      }
    }
  }
  // green motes rising while the roots hold
  if (time > CINCH && time < BREAK + 0.2) {
    const k = smooth(CINCH, CINCH + 0.2, time) * (1 - smooth(BREAK, BREAK + 0.2, time));
    for (let i = 0; i < 10; i += 1) {
      const t0 = CINCH + (i / 10) * (BREAK - CINCH);
      const age = time - t0;
      if (age < 0 || age > 0.7) continue;
      const u = age / 0.7;
      const ang = rand(S, i, 91) * TAU;
      const rad = randRange(S, i, 92, 2, 8);
      const wp = {
        x: feet.x + Math.cos(ang) * rad,
        y: feet.y + Math.sin(ang) * rad,
        z: 2 + u * randRange(S, i, 93, 6, 16),
      };
      if ((wp.y >= feet.y) !== front) continue;
      const p = projectWorld(project, wp);
      const a = Math.sin(u * Math.PI) * k;
      style(ctx, MOSS[3], a);
      px(ctx, p.x, p.y);
      if (a > 0.4) glowPx(ctx, p.x, p.y, 3, MOSS[2], 0.2 * a);
    }
  }
  // a faint green ambience so the front/back slots read even between root strokes
  if (time < BREAK) {
    const p = projectWorld(project, feet);
    glowPx(ctx, p.x, p.y - 2, front ? 9 : 14, MOSS[1], front ? 0.1 : 0.14);
  }
}

// ---- drawing: bark chunks -------------------------------------------------------------------------
function drawChips(ctx, project, time, feet, chips, front) {
  for (const chip of chips) {
    const state = chipAt(chip, time);
    if (!state) continue;
    const onFront = state.y >= feet.y;
    if (onFront !== front) continue;
    const p = projectWorld(project, state);
    const X = Math.round(p.x);
    const Y = Math.round(p.y);
    const s = chip.size;
    style(ctx, BARK[0], state.alpha);
    ctx.fillRect(X - (s > 1.7 ? 1 : 0), Y, s > 1.7 ? 3 : 2, 1);
    style(ctx, chip.color, state.alpha);
    ctx.fillRect(X - (s > 1.7 ? 1 : 0), Y - 1, s > 1.7 ? 3 : 2, 1);
    if (state.rest) {
      style(ctx, chip.lit, state.alpha * 0.8);
      ctx.fillRect(X, Y - 1, 1, 1);
    } else {
      // a short motion streak behind the chunk while it tumbles
      const prev = chipAt(chip, time - 0.02);
      if (prev) {
        const q = projectWorld(project, prev);
        style(ctx, chip.color, state.alpha * 0.35);
        ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
      }
    }
    // landing puff
    if (state.rest && state.age > 0.35 && state.age < 0.55) {
      const k = 1 - (state.age - 0.35) / 0.2;
      glowPx(ctx, X, Y, 3, SOIL.lip, 0.25 * k);
    }
  }
}

// ---- sample contract -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the one-shot is empty from its duration on.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const feet = baseOf(resolveAnchor, time);
  const groundPoint = { x: feet.x, y: feet.y };
  const roots = rootsOf(seed);
  const chips = time >= BREAK ? chipsOf(feet, seed) : [];
  const items = [];

  // ---- ground layer: cracks / soil / mossy seep / settling dust ------------------------------------
  items.push({
    id: "root-snare-ground",
    layer: "ground",
    groundPoint,
    baseWorld: { ...feet },
    draw(ctx, project) {
      drawGroundBase(ctx, project, time, feet, seed);
    },
  });

  // ---- the roots themselves, wrapped round the target's legs ---------------------------------------
  const firstBurst = roots.reduce((min, root) => Math.min(min, root.at), Infinity);
  if (time >= firstBurst) {
    items.push({
      id: "root-snare-back",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: -1,
      baseWorld: { ...feet },
      draw(ctx, project) {
        drawRoots(ctx, project, time, feet, roots, false, seed);
        drawChips(ctx, project, time, feet, chips, false);
      },
    });
    items.push({
      id: "root-snare-front",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: 1,
      baseWorld: { ...feet },
      draw(ctx, project) {
        drawRoots(ctx, project, time, feet, roots, true, seed);
        drawChips(ctx, project, time, feet, chips, true);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx root-snare, MIT) for the horizontal reference canvas. */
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
    cinch: CINCH,
    break: BREAK,
    clear: CLEAR,
    grow: GROW,
    pathSamples: NP,
    rootCount: ROOTS,
    gravity: GRAVITY,
  }),
  baseOf,
  rootsOf,
  rootPath,
  chipsOf,
  chipAt,
  growthAt,
  squeezeAt,
  palettes: Object.freeze({ bark: BARK, moss: MOSS, soil: SOIL }),
  /** Every root's world-space base point (z = 0, on the target's ground point) — the root-base assertion. */
  basePoints(resolveAnchor, t, seed = defaultSeed) {
    const feet = baseOf(resolveAnchor, t);
    return rootsOf(seed).map((root) => {
      const path = rootPath(feet, root, 0);
      return { root: root.i, at: root.at, x: path[0].x, y: path[0].y, z: path[0].z };
    });
  },
});