// Sample — pixelfx explosions/grenade, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/explosions/grenade.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the blast recipe is adapted from Sprite Fusion's explosion, MIT).
// Beats kept: a grenade is lobbed in from the caster's hand, arcs across the field, lands with a clink, bounces and
// rolls to a stop with its fuse fizzing and spitting sparks, shudders in its last half second, then blows — a white
// flash, shrapnel streaks, sparks, a small fireball that cools into smoke, embers, metal shards and grit, and a
// scorch on the floor (~4.2 s one-shot).
//
// Oblique rebuild:
//   * the throw starts at the caster's `hand@0` anchor (the release beat is a fixed-time anchor query) and the blast
//     is committed to the target's `feet@BLOW` ground point, so seek/jump-to-time rebuilds the same lob and blast;
//   * the lob is a local closed-form hop body (throw arc → two damped bounces → rest), so the grenade's height z is
//     exactly 0 once it has settled; the fuse, the shards, the sparks, the embers and the grit are all closed-form
//     bodies with a real z (the shards land and stop at z = 0);
//   * the ground parts are world-plane shapes projected by the host: the expanding shock band, the scorch (glowing
//     through the fire ramp then cooling to soot) and the light pools — never a squashed side-view ellipse;
//   * debris is bucketed by its landing ground Y so the host sorts it behind/in front of the actor like any other
//     world item (upstream `drawBack`/`draw` split);
//   * this sample is genuinely direction-sensitive: the throw arc and the fuse spray ride the caster→target geometry
//     plus the scene facing (the hand anchor turns with it), so the eight ground directions produce different frames;
//   * one-shot identity preserved: 4.2 s, empty at/after the duration, the late smoulder embers keep the tail alive.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  debrisChunk,
  dustPuff,
  ease,
  fitPalette,
  fireGlow,
  firePuff,
  flameTongue,
  flashBurst,
  glowPx,
  groundDisc,
  groundItem,
  groundLightPool,
  groundNovaBand,
  groundScorch,
  hotFirst,
  linePx,
  liveAge,
  makeR,
  noiseFor,
  projectWorld,
  px,
  sanitizeSeed,
  smooth,
  smokePuff,
  sparkStreak,
  style,
  tabulate,
  targetGround,
  worldItem,
  xScaleOf,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/explosions/grenade.js";

export const id = "grenade";
export const name = "手榴弹";
export const referenceEffectId = "pixelfx:explosions/grenade";
export const duration = 4.2;
export const loop = false;
export const defaultSeed = 6;
export const description =
  "从施法者出手点抛出的手榴弹：抛物线越场 → 落地弹跳两次后滚停（真实 z 归零）→ 引信火花/烟丝渐急、最后半秒抖动 → 目标地面爆点白闪 + 破片拖尾/火星/火球转烟/金属碎片落地/砂砾 + 冲击环与发光焦痕缓慢冷却。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "抛出 / 引信火花" },
  { t: 0.95, label: "落地弹跳" },
  { t: 1.3, label: "滚停 / 引信加速" },
  { t: 1.62, label: "目标地面爆炸" },
  { t: 1.85, label: "白闪 / 破片飞散" },
  { t: 2.4, label: "火球转烟" },
  { t: 3.2, label: "焦痕余烬冷却" },
  { t: 4.1, label: "余烬熄灭（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream grenade.js) -------------------------------------------------
const DURATION = 4.2;
const BLOW = 1.62; // the blast (upstream BLOW)
const HIT_T = BLOW; // the blast site anchor time
const T1 = 0.95; // the throw's flight time (hand -> target ground)
const GRAV = 300; // gravity for the lob
const R0 = 6.2; // the grenade's radius (world units; upstream RB = 6.2 px)
const RING_R = 70; // the blast's ground shock-ring radius (upstream 70 px)
const RING_T = 0.4; // ...and its travel time
const FUSE_R = 6.4; // the fuse tip's height over the ball

const F = fitPalette(PAL.fire, 8);
const H = hotFirst(fitPalette(PAL.fire, 9));
const BODY = fitPalette(["#141a10", "#2c3a1e", "#4a5c30", "#6e8446", "#9ab06a"], 5);
const METAL = ["#3a3c46", "#6a6e7c", "#a8acb8"];
const DUST = "#7d7280";
const GRIT = ["#5a4f6b", "#3e3650", "#776c88"];
const SOOT = PAL.soot;
const N = noiseFor(DURATION);

/** The committed blast site: the target's ground point at the blast time. */
export function siteOf(options = {}) {
  return targetGround(options.resolveAnchor, HIT_T, { x: 82, y: -30, z: 0 });
}

/**
 * The lob: a closed-form hop body from the caster's hand@0 to the target ground point.
 * Phase 1 is a plain ballistic throw; then two damped hops and a short roll bring it to rest.
 * Every value is derived from the two anchors, so the body is a pure function of (t, anchors).
 */
export function lobOf(options = {}) {
  const hand = (() => {
    // the release hand: queried at the throw time (t = 0) — a fixed-time anchor query
    const resolve = options.resolveAnchor;
    if (typeof resolve === "function") {
      try {
        const p = resolve("caster", "hand", 0);
        if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: p.x, y: p.y, z: Number.isFinite(p.z) ? p.z : 17 };
      } catch {
        /* fall through */
      }
    }
    return { x: -64, y: 36, z: 17 };
  })();
  const site = siteOf(options);
  const dx = site.x - hand.x;
  const dy = site.y - hand.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const vx = dx / T1;
  const vy = dy / T1;
  const z0 = hand.z;
  const vz = (0.5 * GRAV * T1 * T1 - z0) / T1;
  const impact = Math.max(0, -(vz - GRAV * T1)); // downward speed at the first landing
  const hop1Up = 0.36 * impact;
  const hop1Dur = (2 * hop1Up) / GRAV;
  const hop2Up = 0.36 * hop1Up;
  const hop2Dur = (2 * hop2Up) / GRAV;
  const rollSpeed = 0.03 * Math.hypot(vx, vy);
  const roll1 = rollSpeed * hop1Dur;
  const roll2 = rollSpeed * 0.06 * hop2Dur;
  const restT = T1 + hop1Dur + hop2Dur;
  const rest = { x: site.x + ux * (roll1 + roll2), y: site.y + uy * (roll1 + roll2), z: 0 };
  const spin0 = -0.6;
  const spinV = -7.5;
  return {
    hand,
    site,
    rest,
    restT,
    landing: { x: site.x, y: site.y, z: 0 },
    T1,
    hop1Dur,
    hop2Dur,
    /** World position {x,y,z} of the ball at t. */
    at(t) {
      if (t <= 0) return { x: hand.x, y: hand.y, z: z0 };
      if (t < T1) {
        return { x: hand.x + vx * t, y: hand.y + vy * t, z: Math.max(0, z0 + vz * t - 0.5 * GRAV * t * t) };
      }
      if (t < T1 + hop1Dur) {
        const a = t - T1;
        return { x: site.x + ux * rollSpeed * a, y: site.y + uy * rollSpeed * a, z: Math.max(0, hop1Up * a - 0.5 * GRAV * a * a) };
      }
      if (t < restT) {
        const a = t - T1 - hop1Dur;
        return {
          x: site.x + ux * (roll1 + rollSpeed * 0.06 * a),
          y: site.y + uy * (roll1 + rollSpeed * 0.06 * a),
          z: Math.max(0, hop2Up * a - 0.5 * GRAV * a * a),
        };
      }
      return { ...rest, z: 0 };
    },
    /** The ball's spin angle at t (it keeps turning while it rolls, then wobbles to a stop). */
    spinAt(t) {
      if (t >= restT) return spin0 + spinV * restT * 0.85;
      return spin0 + spinV * t;
    },
    /** The fuse tip: on top of the ball, turning with it (upstream `fuse`). */
    fuseAt(t) {
      const p = this.at(t);
      const a = this.spinAt(t);
      return { x: p.x + Math.sin(a) * FUSE_R * 0.22, y: p.y, z: p.z + FUSE_R };
    },
  };
}

// ---- deterministic tables ---------------------------------------------------------------------------

function dir3(r) {
  const a = r.range(0, TAU);
  const el = Math.asin(r.range(-1, 1));
  return { x: Math.cos(a) * Math.cos(el), y: Math.sin(a) * Math.cos(el), z: Math.sin(el), a, el };
}

/**
 * The blast's momentum bias (world units/s added to the thrown bodies): the lobbed grenade's horizontal velocity
 * carries the dust, sparks and fragments a little along the throw axis, which is what makes this sample
 * direction-sensitive even after the ball has stopped (the hand anchor turns with the eight ground directions).
 */
export function biasOf(lob) {
  const dx = lob.site.x - lob.hand.x;
  const dy = lob.site.y - lob.hand.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: (dx / len) * 26, y: (dy / len) * 26 };
}

/** Shrapnel: 26 hot streaks flying straight and far (upstream P.MOTE), drawn along their own direction. */
export function shrapnelOf(site, seed = defaultSeed, bias = { x: 0, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 26, 100, (r) => {
    const dir = dir3(r);
    const sp = r.range(95, 175);
    return {
      born: BLOW,
      life: r.range(0.12, 0.26),
      pos: { x: site.x, y: site.y, z: 5 },
      v: { x: dir.x * sp + bias.x, y: dir.y * sp + bias.y, z: Math.abs(dir.z) * sp * 0.8 + 12 },
      col: [F[7], F[6], F[5]][Math.floor(r.range(0, 3)) % 3],
    };
  });
}

/** Sparks thrown out of the blast (upstream P.SPARK): quick ballistic arcs with a short fall. */
export function sparksOf(site, seed = defaultSeed, bias = { x: 0, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 56, 140, (r) => {
    const dir = dir3(r);
    const sp = r.range(55, 160);
    return {
      born: BLOW,
      life: r.range(0.2, 0.55),
      body: ballistic(BLOW, {
        x0: site.x,
        y0: site.y,
        z0: 5,
        vx: dir.x * sp + bias.x,
        vy: dir.y * sp + bias.y,
        vz: Math.abs(dir.z) * sp * 0.7 + 20,
        g: 300,
      }),
    };
  });
}

/** Embers that keep glowing after they land (upstream P.EMBER). */
export function embersOf(site, seed = defaultSeed, bias = { x: 0, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 30, 180, (r) => {
    const dir = dir3(r);
    const sp = r.range(18, 70);
    return {
      born: BLOW,
      life: r.range(0.8, 1.8),
      body: ballistic(BLOW, {
        x0: site.x,
        y0: site.y,
        z0: 4,
        vx: dir.x * sp + bias.x * 0.8,
        vy: dir.y * sp + bias.y * 0.8,
        vz: Math.abs(dir.z) * sp * 0.5 + 16,
        g: 180,
        bounce: 1,
        restitution: 0.35,
      }),
    };
  });
}

/** The fireball: a few fast hot puffs plus 16 slower ones that cool into smoke (upstream P.FIRE). */
export function fireOf(site, seed = defaultSeed, bias = { x: 0, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 20, 220, (r) => {
    const dir = dir3(r);
    const sp = r.range(18, 70);
    return {
      born: BLOW + r.range(0, 0.06),
      life: r.range(0.45, 0.95),
      body: ballistic(BLOW, {
        x0: site.x,
        y0: site.y,
        z0: 4,
        vx: dir.x * sp + bias.x * 0.7,
        vy: dir.y * sp + bias.y * 0.7,
        vz: Math.abs(dir.z) * sp * 0.8 + 18,
        g: 150,
      }),
      size: r.range(3.5, 7),
    };
  });
}

/** The smoke the fireball cools into (upstream P.SMOKE). */
export function smokeOf(site, seed = defaultSeed, bias = { x: 0, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 14, 260, (r) => {
    const dir = dir3(r);
    const sp = r.range(4, 18);
    return {
      born: BLOW + r.range(0.05, 0.3),
      life: r.range(1.4, 2.1),
      p0: { x: site.x + dir.x * 4, y: site.y + dir.y * 4, z: 5 },
      v: { x: dir.x * sp + bias.x * 0.35, y: dir.y * sp + bias.y * 0.35, z: r.range(8, 26) },
      size: r.range(5, 9),
    };
  });
}

/** The casing in pieces: metal shards thrown out, tumbling, landing and staying on the floor. */
export function shardsOf(site, seed = defaultSeed, bias = { x: 0, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 12, 300, (r) => {
    const dir = dir3(r);
    const sp = r.range(55, 115);
    const body = ballistic(BLOW, {
      x0: site.x,
      y0: site.y,
      z0: 4,
      vx: dir.x * sp + bias.x,
      vy: dir.y * sp + bias.y,
      vz: Math.abs(dir.z) * sp * 0.6 + 40,
      g: 280,
      bounce: 1,
      restitution: 0.3,
    });
    return {
      body,
      landT: body.landT,
      rest: body.groundAt(body.landT + 1e-6),
      spin: r.range(0, TAU),
      spinV: r.range(-24, 24),
      size: r.range(2, 3.5),
      col: METAL[Math.floor(r.range(0, 3)) % 3],
    };
  });
}

/** Grit: the floor's own chips thrown out low and fast (upstream P.GRIT). */
export function gritOf(site, seed = defaultSeed, bias = { x: 0, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 54, 340, (r) => {
    const dir = dir3(r);
    const sp = r.range(45, 135);
    return {
      life: r.range(0.5, 1.0),
      body: ballistic(BLOW, {
        x0: site.x + dir.x * 2,
        y0: site.y + dir.y * 2,
        z0: 1,
        vx: dir.x * sp + bias.x * 0.8,
        vy: dir.y * sp + bias.y * 0.8,
        vz: r.range(10, 46),
        g: 320,
      }),
      col: GRIT[Math.floor(r.range(0, 3)) % 3],
      size: r.next() < 0.35 ? 2 : 1,
    };
  });
}

/** The dust skirt rolling out along the floor (upstream the low P.SMOKE ring). */
export function dustOf(site, seed = defaultSeed, bias = { x: 0, y: 0 }) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 14, 380, (r) => {
    const a = r.range(0, TAU);
    const sp = r.range(30, 85);
    return {
      born: BLOW + r.range(0, 0.08),
      life: r.range(0.9, 1.6),
      p0: { x: site.x + Math.cos(a) * r.range(1, 4), y: site.y + Math.sin(a) * r.range(1, 4), z: r.range(1, 3) },
      v: { x: Math.cos(a) * sp + bias.x * 0.6, y: Math.sin(a) * sp + bias.y * 0.6, z: r.range(3, 10) },
      size: r.range(4.5, 7.5),
    };
  });
}

/** Fuse sparks: spit off the fuse tip as the grenade flies/rolls, quicker near the blast (upstream the fuse loop). */
export function fuseSparksOf(lob, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 30, 440, (r) => {
    const born = r.range(0.04, BLOW - 0.02);
    const tip = lob.fuseAt(born);
    return {
      born,
      life: r.range(0.08, 0.2),
      p: tip,
      v: { x: r.range(-45, 45), y: r.range(-45, 45), z: -r.range(20, 70) },
      g: 200,
    };
  });
}

/** Late smoulder embers / wisps that outlive the fireball and keep the one-shot's tail frame alive. */
export function smoulderOf(site, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 22, 500, (r, i) => {
    const a = r.range(0, TAU);
    const d = r.range(2, 24);
    const born = r.range(2.4, 3.4);
    return {
      born,
      life: i % 3 === 0 ? DURATION - born : r.range(0.5, 1.0),
      p: { x: site.x + Math.cos(a) * d, y: site.y + Math.sin(a) * d, z: r.range(0.4, 2.2) },
      rise: r.range(2, 9),
      col: i % 2 === 0 ? F[4] : F[5],
    };
  });
}

/** The expanding ground shock band's radius (upstream `band(p, bx, 0.5, 70 * ease.outCubic(k), ...)`). */
export function ringRadius(t) {
  const u = (t - BLOW) / RING_T;
  if (u <= 0 || u >= 1) return 0;
  return RING_R * ease.outCubic(u);
}

// ---- drawing ----------------------------------------------------------------------------------------

/** The round grenade: projected world-height rows of an oval body, cap, ring pin, lever; lit from the top left. */
function drawBall(ctx, project, t, lob) {
  const p = lob.at(t);
  const a = lob.spinAt(t);
  const xScale = xScaleOf(project);
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const rows = 11;
  for (let iy = -rows; iy <= rows; iy += 1) {
    const dz = iy / rows;
    const half = Math.sqrt(Math.max(0, 1 - dz * dz)) * R0;
    const wp = projectWorld(project, { x: p.x, y: p.y, z: Math.max(0.2, p.z) + dz * R0 });
    const X = Math.round(wp.x);
    const Y = Math.round(wp.y);
    const hw = Math.max(0, Math.round(half * xScale * 0.62));
    for (let ix = -hw; ix <= hw; ix += 1) {
      const e = hw > 0 ? Math.abs(ix) / hw : 0;
      const lit = -(ix * 0.6 + dz * 0.8) / Math.max(1, R0);
      const groove = Math.abs(((iy + 30) % 3) - 1) < 0.5 || Math.abs(((ix + 30) % 4) - 2) < 0.5;
      let col;
      if (e > 0.92) col = "#10120c";
      else if (iy < -rows * 0.55 && Math.abs(ix) < Math.max(1, hw * 0.35)) col = lit > 0.1 ? METAL[2] : METAL[0];
      else col = BODY[Math.max(0, Math.min(4, Math.round(2 + lit * 1.7 - (groove ? 1 : 0))))];
      style(ctx, col, 1);
      ctx.fillRect(X + ix, Y, 1, 1);
    }
  }
  // the fuse and the lever, drawn in screen space over the ball's projection
  const top = projectWorld(project, lob.fuseAt(t));
  const capY = projectWorld(project, { x: p.x, y: p.y, z: Math.max(0.2, p.z) + R0 * 0.8 });
  linePx(ctx, capY.x, capY.y, top.x, top.y, ca > 0 ? METAL[2] : METAL[1], 1);
  px(ctx, top.x + Math.round(sa * 2), top.y, "#8a6a48", 0.9);
  const lever = projectWorld(project, { x: p.x - sa * 3, y: p.y, z: Math.max(0.2, p.z) - R0 * 0.2 });
  linePx(ctx, capY.x - Math.round(sa * 3), capY.y, lever.x, lever.y, METAL[0], 0.9);
  glowPx(ctx, top.x, top.y, 4, F[4], 0.25);
}

/** The fuse: sparking tip, a thread of smoke, and a small shudder in the last half second. */
function drawFuse(ctx, project, t, lob) {
  const tip = lob.fuseAt(t);
  const hurry = smooth(BLOW - 0.5, BLOW, t);
  const shake = smooth(BLOW - 0.45, BLOW, t);
  const jx = shake * Math.sin(t * 90) * 0.8;
  const p = projectWorld(project, { x: tip.x + jx, y: tip.y, z: tip.z });
  px(ctx, p.x, p.y, Math.sin(t * 50) > 0 ? F[6] : F[5], 1);
  glowPx(ctx, p.x, p.y, 6 + 3 * shake, F[4], 0.5 + 0.3 * Math.sin(t * 37) + 0.2 * hurry);
  for (const spark of fuseSparksOf(lob)) {
    const age = t - spark.born;
    if (age < 0 || age > spark.life) continue;
    const k = 1 - age / spark.life;
    const q = projectWorld(project, {
      x: spark.p.x + spark.v.x * age + jx,
      y: spark.p.y + spark.v.y * age,
      z: Math.max(0.4, spark.p.z + spark.v.z * age - 0.5 * spark.g * age * age),
    });
    px(ctx, q.x, q.y, k > 0.5 ? "#ffffff" : F[6], k);
  }
  // a thread of smoke off the burning fuse
  for (let i = 0; i < 3; i += 1) {
    const age = (t * 12 + i * 0.37) % 1;
    const k = 1 - age;
    smokePuff(ctx, project, { x: tip.x + N(t, 3, 41 + i) * 2, y: tip.y, z: tip.z + age * 6 }, k, 1.2 + age * 1.6, ["#8a8494", "#a49baa"], { aMul: 0.32 });
  }
}

/** The blast flash: a white-hot core at the blast centre plus the floor flash under it. */
function drawFlash(ctx, project, t, site) {
  const age = t - BLOW;
  if (age < 0 || age > 0.22) return;
  const k = 1 - age / 0.22;
  flashBurst(ctx, project, { x: site.x, y: site.y, z: 4 }, 9 + 20 * (1 - k), H, { alpha: k, white: 0.95 });
  const gp = projectWorld(project, { x: site.x, y: site.y, z: 1 });
  glowPx(ctx, gp.x, gp.y, 26 * k + 8, fireGlow(H), 0.7 * k);
  groundDisc(ctx, project, site, 16 + 22 * (1 - k), {
    step: 2,
    alphaAt: (u) => k * (1 - u) * 0.9,
    colorAt: (u) => (u < 0.4 ? "#ffffff" : u < 0.75 ? H[1] : H[3]),
  });
}

/** Shrapnel streaks, sparks, embers, grit and the flying metal shards. */
function drawBlastDebris(ctx, project, t, site, seed, bias) {
  for (const s of shrapnelOf(site, seed, bias)) {
    const age = liveAge(t, s.born, s.life);
    if (age === null) continue;
    const k = 1 - age / s.life;
    const head = { x: s.pos.x + s.v.x * age, y: s.pos.y + s.v.y * age, z: Math.max(0.6, s.pos.z + s.v.z * age - 0.5 * 120 * age * age) };
    const tail = { x: head.x - s.v.x * 0.05, y: head.y - s.v.y * 0.05, z: head.z - s.v.z * 0.05 };
    sparkStreak(ctx, project, head, tail, k, [s.col, s.col, F[4], F[2]]);
  }
  for (const spark of sparksOf(site, seed, bias)) {
    const age = liveAge(t, spark.born, spark.life);
    if (age === null) continue;
    const k = 1 - age / spark.life;
    const pos = spark.body.groundAt(t);
    const z = spark.body.zAt(t);
    const prev = spark.body.prevAt(t, 0.03);
    if (z > 0.4) sparkStreak(ctx, project, { x: pos.x, y: pos.y, z }, prev, k, [H[1], H[2], H[4], H[3]]);
    else {
      const p = projectWorld(project, { x: pos.x, y: pos.y, z: 0.4 });
      px(ctx, p.x, p.y, k > 0.4 ? H[2] : H[4], k);
    }
  }
  for (const ember of embersOf(site, seed, bias)) {
    const age = liveAge(t, ember.born, ember.life);
    if (age === null) continue;
    const u = age / ember.life;
    const pos = ember.body.groundAt(t);
    const z = ember.body.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.3, z) });
    if (u < 0.15) {
      px(ctx, p.x, p.y, H[0], 1);
      glowPx(ctx, p.x, p.y, 4, H[2], 0.3);
    } else if (Math.sin(t * 21 + ember.born * 17) > -0.3) {
      px(ctx, p.x, p.y, u < 0.4 ? H[2] : H[4], 1 - (u - 0.15) * 0.8);
      if (z < 0.5) px(ctx, p.x + 1, p.y, H[5], 0.6 * (1 - u));
    }
  }
  for (const g of gritOf(site, seed, bias)) {
    const age = liveAge(t, g.body.born, g.life);
    if (age === null) continue;
    const k = 1 - age / g.life;
    const pos = g.body.groundAt(t);
    const z = g.body.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.2, z) });
    style(ctx, g.col, k);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), g.size, 1);
  }
  for (const shard of shardsOf(site, seed, bias)) {
    if (t < shard.body.born) continue;
    debrisChunk(ctx, project, t, shard.body, {
      shape: "shard",
      size: shard.size,
      colors: [shard.col, METAL[0], METAL[2], METAL[1]],
      heat: 0.3,
      spin: shard.spin,
      spinV: shard.spinV,
      seed,
      i: 0,
    });
  }
}

/** The fireball cooling into smoke, and the low dust skirt rolling out along the floor. */
function drawFireSmoke(ctx, project, t, site, seed, bias) {
  for (const puff of fireOf(site, seed, bias)) {
    const age = liveAge(t, puff.born, puff.life);
    if (age === null) continue;
    const u = age / puff.life;
    const pos = puff.body.groundAt(t);
    const z = Math.max(0.4, puff.body.zAt(t));
    const world = { x: pos.x, y: pos.y, z };
    if (u < 0.55) firePuff(ctx, project, world, 1 - u, puff.size * (1 - u * 0.25), H, { glowK: 0.16 });
    else smokePuff(ctx, project, world, 1 - u, puff.size, PAL.smoke, { aMul: 0.85 });
  }
  for (const puff of smokeOf(site, seed, bias)) {
    const age = liveAge(t, puff.born, puff.life);
    if (age === null) continue;
    const u = age / puff.life;
    const world = { x: puff.p0.x + puff.v.x * age, y: puff.p0.y + puff.v.y * age, z: Math.max(0.5, puff.p0.z + puff.v.z * age - 1.5 * age * age) };
    smokePuff(ctx, project, world, 1 - u, puff.size * (0.8 + u * 0.8), PAL.smoke, { aMul: 0.95 });
  }
  for (const puff of dustOf(site, seed, bias)) {
    const age = liveAge(t, puff.born, puff.life);
    if (age === null) continue;
    const u = age / puff.life;
    const world = { x: puff.p0.x + puff.v.x * age, y: puff.p0.y + puff.v.y * age, z: Math.max(0.4, puff.p0.z + puff.v.z * age - 3 * age * age) };
    dustPuff(ctx, project, world, 1 - u, puff.size * (0.7 + u * 0.9), [DUST, DUST, "#9a93a6", "#b0a8b8"], { alpha: 0.55 });
  }
  // the last of the fire licks the floor while the pools still glow
  if (t > BLOW + 0.1 && t < BLOW + 0.9) {
    const k = 1 - smooth(BLOW + 0.1, BLOW + 0.9, t);
    flameTongue(ctx, project, {
      site: { x: site.x, y: site.y },
      h: 3 + 7 * k,
      w: 2.4 + 1.6 * k,
      N,
      t,
      seed,
      i: 3,
      H,
      layers: [
        [1, 1, 8],
        [0.7, 0.8, 7],
        [0.42, 0.55, 6],
      ],
    });
  }
}

/** The scorch: glowing white-hot then cooling through the fire ramp to soot, fading out at the end. */
function drawScorch(ctx, project, t, site, seed) {
  const age = t - BLOW;
  if (age < 0) return;
  const out = Math.max(0.05, 1 - smooth(DURATION - BLOW - 0.9, DURATION - BLOW - 0.06, age));
  groundScorch(ctx, project, site, 26, {
    t,
    t0: BLOW,
    seed,
    alpha: 0.95,
    fade: out,
    ramp: SOOT,
    emberRamp: H,
    embers: 1,
    hotLife: 1.6,
  });
  groundLightPool(ctx, project, site, 24, F[3], 0.4 * Math.max(0, 1 - age / 0.7));
  groundLightPool(ctx, project, site, 34, F[4], 0.16 * Math.max(0, 1 - age / 1.4));
}

/** The blast's ground shock band (a real world-plane annulus) plus the late smoulder embers. */
function drawRingAndSmoulder(ctx, project, t, site, seed) {
  const r = ringRadius(t);
  if (r > 1) {
    const u = (t - BLOW) / RING_T;
    const k = 1.1 - u;
    groundNovaBand(ctx, project, site, {
      radius: r,
      thickness: Math.max(1.2, 3.5 * (1 - u)),
      alpha: k,
      hot: false,
      layers: [
        { inset: 0, color: F[4], alpha: 0.7 * k },
        { inset: 2, color: "#6e6390", alpha: 0.55 * k },
        { inset: 4, color: "#4a3f69", alpha: 0.4 * k },
      ],
      segments: Math.max(36, Math.ceil(r * 1.6)),
    });
  }
  for (const ember of smoulderOf(site, seed)) {
    const age = t - ember.born;
    if (age < 0 || age > ember.life) continue;
    const k = 1 - age / ember.life;
    const p = projectWorld(project, { x: ember.p.x, y: ember.p.y, z: ember.p.z + ember.rise * age });
    px(ctx, p.x, p.y, k > 0.5 ? ember.col : F[3], Math.min(1, 0.35 + k * 1.5));
    if (k > 0.4) glowPx(ctx, p.x, p.y, 2, ember.col, 0.16 * k);
  }
}

// ---- sample contract --------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const lob = lobOf(options);
  const site = lob.site;
  const bias = biasOf(lob);
  const groundPoint = { x: site.x, y: site.y };
  const items = [];

  // ---- ground layer ------------------------------------------------------------------------------
  if (time >= BLOW) {
    items.push(groundItem("grenade-scorch", groundPoint, (ctx, project) => drawScorch(ctx, project, time, site, seed)));
    items.push(groundItem("grenade-shock", groundPoint, (ctx, project) => drawRingAndSmoulder(ctx, project, time, site, seed)));
  }
  items.push(
    groundItem("grenade-flash-ground", groundPoint, (ctx, project) => {
      if (time >= BLOW && time < BLOW + 0.22) drawFlash(ctx, project, time, site);
    }),
  );

  // ---- world layer -------------------------------------------------------------------------------
  if (time < BLOW) {
    items.push(
      worldItem("grenade-ball", groundPoint, (ctx, project) => {
        drawBall(ctx, project, time, lob);
        drawFuse(ctx, project, time, lob);
      }),
    );
  } else {
    items.push(worldItem("grenade-flash", { x: site.x, y: site.y }, (ctx, project) => drawFlash(ctx, project, time, site)));
    items.push(worldItem("grenade-fire", groundPoint, (ctx, project) => drawFireSmoke(ctx, project, time, site, seed, bias)));
    items.push(worldItem("grenade-blast", groundPoint, (ctx, project) => drawBlastDebris(ctx, project, time, site, seed, bias)));
  }
  return items;
}

/** Side-view original player (vendored pixelfx explosions/grenade, MIT) for the horizontal reference canvas. */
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
    hitTime: HIT_T,
    blow: BLOW,
    flight: T1,
    gravity: GRAV,
    ballRadius: R0,
    ringRadius: RING_R,
    ringTime: RING_T,
    fuseHeight: FUSE_R,
    duration: DURATION,
  }),
  siteOf,
  lobOf,
  biasOf,
  ringRadius,
  shrapnelOf,
  sparksOf,
  embersOf,
  fireOf,
  smokeOf,
  shardsOf,
  gritOf,
  dustOf,
  fuseSparksOf,
  smoulderOf,
  palette: F,
});