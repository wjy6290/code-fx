// Sample — pixelfx moves/earth-stomp (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/moves/earth-stomp.js`. Beats preserved exactly: a knee lift and a boot slam
// at 0.06 s (STOMP), then a stone spike rams up through the target at 0.49 s (RAM = STOMP + 0.43, the
// nature/earth-spike child). Upstream is 3.46 s of tail; like the batch-1 rules allow for >3.5 s one-shots this
// adaptation compresses the recovery to 2.4 s (the ram beat is untouched) — noted here and in the description.
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * the target is staged ~88 world units in front of the caster along the selected ground facing — the earthen
//     wave has a real distance to cross. The caster's stomp is scene motion (`scene.caster.moveAt`): a small
//     world-z lift that comes back down exactly on the 0.06 s slam; the caster does not slide.
//   * the ground wave is a world-space crack front that runs from the captured `caster.feet@0.06` to the captured
//     `target.feet@0.49`: both endpoints are queried once at those fixed times, so a host can jump straight to the
//     ram frame and the front still ends on the target's real feet; moving the caster afterwards cannot bend it.
//   * the eruption (three faceted stone spikes with real world-z height, debris with gravity/bounce, grit, rolling
//     dust) is committed to the captured target feet at the ram instant; the target is then shoved 10 world units
//     further along the same facing and knocked up.
//   * the stomp ring/scar at the caster's feet, the running crack, the target crater and the post-ram dust all stay
//     at their captured world points until the 2.4 s end.
//
// Determinism: pure frame function of (t, seed, facing, resolveAnchor); no module state, hash random only.

import { TAU, clamp, ease, fitPalette, mixHex, normalizeFacing, rand, randRange, rightOf, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import {
  beamPx,
  disc,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  projectWorld,
  px,
  sparkle,
  style,
  worldLine,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/moves/earth-stomp.js";

export const id = "earth-stomp";
export const name = "大地践踏";
export const referenceEffectId = "pixelfx:moves/earth-stomp";
export const duration = 2.4; // compressed from the upstream 3.46 s tail; the beats below are unchanged
export const loop = false;
export const defaultSeed = 5;
export const description =
  "0.06s 跺地：施法者脚下尘环 + 裂纹；地面裂纹波沿朝向推进 88 世界单位，0.49s 在目标脚下爆出带高度的石刺、碎石与扬尘并击退目标。压缩尾段（上游 3.46s → 2.4s，命中拍不变）。";

export const keyframes = Object.freeze([
  { t: 0, label: "抬膝蓄力" },
  { t: 0.06, label: "跺地（脚下尘环）" },
  { t: 0.28, label: "裂纹波推进中" },
  { t: 0.49, label: "石刺在目标脚下爆出" },
  { t: 0.72, label: "碎石飞散 / 目标击退" },
  { t: 1.2, label: "裂纹冷却" },
  { t: 2.0, label: "尘土落定" },
]);

// ---- timeline (upstream cues, s) ----------------------------------------------------------------
const STOMP = 0.06;
const RAM = STOMP + 0.43; // 0.49
const DURATION = 2.4;
const UPSTREAM_DURATION = 3.46;

// ---- facing-relative staging (world units) ------------------------------------------------------
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot at t = 0
const GAP = 88; // target stands this far ahead along the facing ray (the wave has to cross it)
const KNOCKBACK = 10; // ram shove along the selected facing
const LIFT = 7; // target knock-up apex (world z)
const SPIKE_H = 56; // main spike world height
const SIDE_H = 30;
const STOMP_LIFT = 3.5; // caster's little world-z lift before the slam comes down
const EAST = Object.freeze({ x: 1, y: 0 });

// ---- palettes (upstream earth-spike ramps) ------------------------------------------------------
const STONE = fitPalette(["#120c0c", "#251917", "#3b2a24", "#553d31", "#715440", "#8f6e52", "#b8966e", "#e6d0a8"], 8);
const GLOW = fitPalette(["#4a1a0c", "#a8401a", "#ff8a2a", "#ffd27a", "#fff4d0"], 5);
const DUST = mixHex(STONE[6], "#8c8494", 0.45);
const DUST2 = mixHex(STONE[5], "#6c6474", 0.4);
const DUST_LIT = mixHex(DUST, "#ffffff", 0.25);
const SOOT = fitPalette(["#0b0a10", "#16131c", "#241f2d"], 3);
const WHITE = "#ffffff";
const G = 260; // world units / s^2 for the debris

/** Read the ground facing from the host context `{ facing }` (also tolerates a bare unit vector). */
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalizeFacing(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalizeFacing(context);
  }
  return EAST;
}

// ---- scene motion -------------------------------------------------------------------------------

/** Caster: a small world-z lift that slams back to the floor exactly at the stomp beat. */
export function moveAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  // the stomp is in place; the facing still rotates the wave and the body
  const z = time <= 0 || time >= STOMP ? 0 : STOMP_LIFT * Math.sin((Math.PI * time) / STOMP);
  return { x: START.x, y: START.y, z };
}

/** Target: staged on the facing ray, then shoved/knocked up at the ram instant. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = facingFrom(context);
  const shoved = KNOCKBACK * smooth(RAM, RAM + 0.22, time);
  const u = seg(time, RAM, RAM + 0.4);
  const lift = u > 0 && u < 1 ? LIFT * Math.sin(Math.PI * u) : 0;
  const reach = GAP + shoved;
  return { x: START.x + f.x * reach, y: START.y + f.y * reach, z: lift };
}

export const scene = Object.freeze({
  caster: Object.freeze({ moveAt }),
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalizeFacing(facing ?? EAST);
  const right = rightOf(f);
  if (actor === "target") {
    const feet = targetMoveAt(time, { facing: f });
    if (hook === "feet") return { ...feet };
    if (hook === "hand") return { x: feet.x - f.x * 5.6 + right.x * 2.4, y: feet.y - f.y * 5.6 + right.y * 2.4, z: feet.z + 16.2 };
    return { x: feet.x - f.x * 1.2, y: feet.y - f.y * 1.2, z: feet.z + 13.2 };
  }
  const feet = moveAt(time, { facing: f });
  if (hook === "feet") return { ...feet };
  if (hook === "hand") return { x: feet.x + f.x * 5.7 + right.x * 2.4, y: feet.y + f.y * 5.7 + right.y * 2.4, z: feet.z + 16.9 };
  return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: feet.z + 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) => anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

/** Everything the stomp commits to at fixed times (0.06 s slam, 0.49 s ram). */
export function castAnchors(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing ?? EAST);
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, f);
  const stomp = at("caster", "feet", STOMP);
  const targetFeet = at("target", "feet", RAM);
  return Object.freeze({
    start: Object.freeze({ ...at("caster", "feet", 0) }),
    stompFeet: Object.freeze({ x: stomp.x, y: stomp.y, z: 0 }),
    handAtStomp: Object.freeze({ ...at("caster", "hand", STOMP) }),
    targetFeetAtRam: Object.freeze({ x: targetFeet.x, y: targetFeet.y, z: 0 }),
    targetHitAtRam: Object.freeze({ ...at("target", "hit", RAM) }),
    targetFeetEnd: Object.freeze({ ...at("target", "feet", DURATION) }),
    handAtRam: Object.freeze({ ...at("caster", "hand", RAM) }),
  });
}

/** The committed ground-wave line: from the slam feet to the target feet captured at the ram instant. */
export function waveTrace(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing ?? EAST);
  const cap = castAnchors(resolveAnchor, f);
  const dx = cap.targetFeetAtRam.x - cap.stompFeet.x;
  const dy = cap.targetFeetAtRam.y - cap.stompFeet.y;
  const total = Math.hypot(dx, dy);
  const dir = total > 1e-6 ? { x: dx / total, y: dy / total } : { x: f.x, y: f.y };
  return Object.freeze({
    from: { x: cap.stompFeet.x, y: cap.stompFeet.y, z: 0 },
    to: { x: cap.targetFeetAtRam.x, y: cap.targetFeetAtRam.y, z: 0 },
    dir,
    side: rightOf(dir),
    total,
  });
}

/** Eased wave progress 0..1 over [0.06, 0.49]; exactly 1 at the ram beat. */
export function waveProgress(t) {
  return ease.inOutCubic(seg(Number.isFinite(t) ? t : 0, STOMP, RAM));
}

/** The crack front at time t: world position, distance travelled and the remaining gap to the target feet. */
export function frontAt(resolveAnchor, t, facing = EAST) {
  const trace = waveTrace(resolveAnchor, facing);
  const time = Number.isFinite(t) ? t : 0;
  const p = waveProgress(time);
  const front = p >= 1 ? { ...trace.to } : { x: trace.from.x + (trace.to.x - trace.from.x) * p, y: trace.from.y + (trace.to.y - trace.from.y) * p, z: 0 };
  return {
    t: time,
    progress: p,
    front,
    dir: trace.dir,
    side: trace.side,
    total: trace.total,
    distance: trace.total * p,
    remaining: trace.total * (1 - p),
    reached: p >= 1,
  };
}

/** The three faceted stone spikes that ram up from the captured target feet (world z heights). */
export function spikeGeometry(resolveAnchor, facing = EAST) {
  const cap = castAnchors(resolveAnchor, facing);
  const base = { x: cap.targetFeetAtRam.x, y: cap.targetFeetAtRam.y, z: 0 };
  return Object.freeze({
    base,
    main: Object.freeze({ base, height: SPIKE_H, halfWidth: 5.4, lean: 1.2, offset: 0 }),
    sides: Object.freeze([
      Object.freeze({ base: { x: base.x - 5.5, y: base.y + 1.5, z: 0 }, height: SIDE_H, halfWidth: 3.6, lean: -3.2, offset: -5.5 }),
      Object.freeze({ base: { x: base.x + 5.8, y: base.y - 1.2, z: 0 }, height: SIDE_H * 0.8, halfWidth: 3.1, lean: 3.6, offset: 5.8 }),
    ]),
    /** Apex world point of the main spike (base height + SPIKE_H). */
    apex: Object.freeze({ x: base.x + 1.2, y: base.y, z: SPIKE_H }),
    height: SPIKE_H,
    sideHeight: SIDE_H,
  });
}

// ---- closed-form debris -------------------------------------------------------------------------
function ballistic({ spawnT, x0, y0, vx, vy, vz, z0 = 0, g = G, bounce = 0 }) {
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * g * z0)) / g;
  const vz2 = bounce > 0 ? bounce * vz : 0;
  const tg2 = bounce > 0 ? (2 * vz2) / g : 0;
  const landT = spawnT + tg1 + tg2;
  const p1 = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: p1.x + vx * tg2, y: p1.y + vy * tg2 };
  return {
    spawnT, x0, y0, z0, vx, vy, vz, g, tg1, tg2, landT, rest, firstLand: p1,
    zAt(t) {
      const age = t - spawnT;
      if (age <= 0) return z0;
      if (age <= tg1) return Math.max(0, z0 + vz * age - 0.5 * g * age * age);
      if (age <= tg1 + tg2) {
        const a2 = age - tg1;
        return Math.max(0, vz2 * a2 - 0.5 * g * a2 * a2);
      }
      return 0;
    },
    groundAt(t) {
      const age = t - spawnT;
      if (age <= 0) return { x: x0, y: y0 };
      if (age <= tg1) return { x: x0 + vx * age, y: y0 + vy * age };
      if (age <= tg1 + tg2) return { x: p1.x + vx * (age - tg1), y: p1.y + vy * (age - tg1) };
      return { x: rest.x, y: rest.y };
    },
  };
}

/** 12 stone chips thrown out of the eruption, three heavy ones with one bounce. */
export function debrisOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cap = castAnchors(resolveAnchor, facing);
  const base = cap.targetFeetAtRam;
  return Array.from({ length: 12 }, (_, i) => {
    const big = i % 4 === 0;
    const a = (i / 12) * TAU + randRange(S, i, 1, -0.25, 0.25);
    const speed = randRange(S, i, 2, 22, big ? 58 : 90);
    return {
      i,
      big,
      size: big ? 2 : 1,
      color: STONE[rand(S, i, 3) > 0.55 ? 5 : 4],
      spin: randRange(S, i, 4, 0, TAU),
      ...ballistic({
        spawnT: RAM,
        x0: base.x + Math.cos(a) * randRange(S, i, 5, 1, 4),
        y0: base.y + Math.sin(a) * randRange(S, i, 6, 1, 4),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed * 0.8,
        vz: randRange(S, i, 7, 60, big ? 130 : 190),
        z0: randRange(S, i, 8, 1, 4),
        bounce: big ? 0.32 : 0,
      }),
    };
  });
}

// ---- drawing: stomp ring, running crack front ---------------------------------------------------
function drawStompRing(ctx, project, center, age, seed) {
  const fade = 1 - smooth(0.35, 0.95, age);
  if (fade <= 0.02) return;
  const u = clamp(age / 0.34);
  const r = 4 + 18 * ease.outCubic(u);
  groundRing(ctx, project, center, { radius: r, color: WHITE, alpha: (1 - u) * 0.9 * fade, thickness: 2 });
  groundRing(ctx, project, center, { radius: r * 0.82, color: GLOW[3], alpha: (1 - u) * 0.55 * fade });
  groundDisc(ctx, project, center, 5 + 6 * ease.outCubic(u), {
    step: 1,
    z: 0.2,
    alphaAt: (d) => 0.32 * (1 - d) * fade,
    colorAt: () => DUST,
  });
  // floor cracks racing out from the boot
  const S = sanitizeSeed(seed, defaultSeed);
  const grow = ease.outCubic(clamp(age / 0.12));
  for (let c = 0; c < 6; c++) {
    const ang = (c / 6) * TAU + randRange(S, c, 11, -0.2, 0.2);
    const len = randRange(S, c, 12, 5, 11) * grow;
    let prev = center;
    for (let k = 1; k <= 3; k++) {
      const d = (len * k) / 3;
      const wob = randRange(S, c * 5 + k, 13, -0.8, 0.8);
      const wp = { x: center.x + Math.cos(ang) * d - Math.sin(ang) * wob, y: center.y + Math.sin(ang) * d + Math.cos(ang) * wob, z: 0 };
      worldLine(ctx, project, prev, wp, GLOW[2], 0.55 * fade);
      worldLine(ctx, project, prev, wp, SOOT[0], 0.7 * fade);
      prev = wp;
    }
  }
}

function drawWaveCrack(ctx, project, trace, front, time, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const travel = front.distance;
  if (travel < 0.5) return;
  const heat = 1 - smooth(RAM, RAM + 0.8, time);
  const fade = 1 - smooth(RAM + 1.0, DURATION - 0.02, time);
  if (fade <= 0.02) return;
  const n = 16;
  for (let i = 0; i < n; i++) {
    const u0 = i / n;
    const u1 = (i + 1) / n;
    if (u0 * trace.total > travel) break;
    const cut1 = Math.min(u1, travel / Math.max(trace.total, 1e-6));
    const wob0 = randRange(S, i, 21, -1.6, 1.6);
    const wob1 = randRange(S, i + 1, 21, -1.6, 1.6);
    const p0 = { x: trace.from.x + trace.dir.x * trace.total * u0 + trace.side.x * wob0, y: trace.from.y + trace.dir.y * trace.total * u0 + trace.side.y * wob0, z: 0 };
    const p1u = Math.min(u1, cut1);
    const p1 = { x: trace.from.x + trace.dir.x * trace.total * p1u + trace.side.x * wob1, y: trace.from.y + trace.dir.y * trace.total * p1u + trace.side.y * wob1, z: 0 };
    // the seam itself: a hot core, a dark cut either side and a faint raised dirt lip
    linePxWorld(ctx, project, p0, p1, heat > 0.45 ? GLOW[4] : heat > 0.18 ? GLOW[2] : GLOW[1], 0.85 * fade);
    for (const off of [-1, 1]) {
      linePxWorld(
        ctx,
        project,
        { x: p0.x + trace.side.x * off, y: p0.y + trace.side.y * off, z: 0 },
        { x: p1.x + trace.side.x * off, y: p1.y + trace.side.y * off, z: 0 },
        SOOT[0],
        0.6 * fade,
      );
      linePxWorld(
        ctx,
        project,
        { x: p0.x + trace.side.x * off * 2, y: p0.y + trace.side.y * off * 2, z: 0 },
        { x: p1.x + trace.side.x * off * 2, y: p1.y + trace.side.y * off * 2, z: 0 },
        i % 3 === 0 ? STONE[5] : STONE[4],
        0.4 * fade,
      );
    }
    // chunks of the floor shoved up along the running crack
    if (i % 2 === 0 && rand(S, i, 26) > 0.35) {
      const bump = projectWorld(project, {
        x: p1.x + trace.side.x * randRange(S, i, 27, -2.4, 2.4),
        y: p1.y + trace.side.y * randRange(S, i, 27, -2.4, 2.4),
        z: 0.8 + rand(S, i, 28) * 1.6,
      });
      px(ctx, bump.x, bump.y, rand(S, i, 29) > 0.5 ? STONE[5] : STONE[3], 0.8 * fade);
    }
  }
  // the front itself: a heaving lip of soil, glowing while hot
  if (front.reached || time < RAM) {
    const p = projectWorld(project, front.front);
    const glow = time < RAM + 0.4 ? 1 - smooth(RAM, RAM + 0.4, time) : 0;
    groundDisc(ctx, project, front.front, 4.5, {
      step: 1,
      alphaAt: (d) => 0.45 * (1 - d) * fade,
      colorAt: (d) => (d < 0.4 ? STONE[4] : d < 0.75 ? STONE[3] : STONE[2]),
    });
    groundRing(ctx, project, front.front, { radius: 4.5, color: STONE[5], alpha: 0.45 * fade });
    if (glow > 0) {
      glowPx(ctx, p.x, p.y, 6 + 6 * glow, GLOW[2], 0.35 * glow);
      for (let i = 0; i < 4; i++) {
        const a = rand(S, i, 22) * TAU;
        px(ctx, p.x + Math.cos(a) * (3 + rand(S, i, 23) * 4), p.y + Math.sin(a) * (3 + rand(S, i, 24) * 3), i % 2 ? GLOW[3] : GLOW[2], 0.8 * fade);
      }
    }
  }
}
function linePxWorld(ctx, project, a, b, color, alpha) {
  const pa = projectWorld(project, a);
  const pb = projectWorld(project, b);
  linePx(ctx, pa.x, pa.y, pb.x, pb.y, color, alpha);
}

/** Marching dust/grit along the wave line (world, z small). */
function drawWaveDust(ctx, project, trace, front, time, seed) {
  if (front.distance < 2) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const fade = time > RAM ? 1 - smooth(RAM + 0.4, RAM + 1.4, time) : 1;
  if (fade <= 0.02) return;
  const puffs = 10;
  for (let i = 0; i < puffs; i++) {
    const along = front.distance * randRange(S, i, 31, 0.45, 1);
    const side = randRange(S, i, 32, -1, 1) * (1.5 + rand(S, i, 33) * 3);
    const wp = {
      x: trace.from.x + trace.dir.x * along + trace.side.x * side,
      y: trace.from.y + trace.dir.y * along + trace.side.y * side,
      z: 0.8 + rand(S, i, 34) * (2.5 + 4 * (along / Math.max(front.distance, 1))),
    };
    const p = projectWorld(project, wp);
    const r = 1 + Math.round(rand(S, i, 35) * 2);
    style(ctx, rand(S, i, 36) > 0.5 ? DUST : DUST2, 0.4 * fade);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), r, Math.max(1, r - 1));
  }
  // grit kicked out of the running crack
  for (let i = 0; i < 6; i++) {
    const life = randRange(S, i, 41, 0.15, 0.38);
    const spawn = time - rand(S, i, 42) * 0.4;
    if (spawn < STOMP) continue;
    const age = time - spawn;
    if (age < 0 || age > life) continue;
    const at = frontAtOffset(trace, Math.min(1, waveProgress(spawn) + 0.02));
    const a = rand(S, i, 43) * TAU;
    const wp = { x: at.x + Math.cos(a) * 7 * age * 6, y: at.y + Math.sin(a) * 7 * age * 6, z: 1 + 40 * age - 150 * age * age };
    if (wp.z <= 0) continue;
    const p = projectWorld(project, { ...wp, z: Math.max(0, wp.z) });
    style(ctx, rand(S, i, 44) > 0.5 ? STONE[5] : GLOW[2], (1 - age / life) * fade);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
  }
}
function frontAtOffset(trace, p) {
  return { x: trace.from.x + (trace.to.x - trace.from.x) * p, y: trace.from.y + (trace.to.y - trace.from.y) * p };
}

// ---- drawing: stone spikes + debris + impact ----------------------------------------------------
/** A faceted stone spike: world-space base/tip projected, filled row by row with a lit and a shaded facet. */
function drawSpike(ctx, project, spike, rise, opts = {}) {
  if (rise <= 0.02) return;
  const h = spike.height * rise;
  const base = spike.base;
  const tip = { x: base.x + spike.lean * rise, y: base.y, z: h };
  const pb = projectWorld(project, base);
  const pt = projectWorld(project, tip);
  // world half-width at the base -> design half-width (ground x/y is 1 px per unit; height is z*0.85)
  const leftBase = projectWorld(project, { x: base.x - spike.halfWidth, y: base.y, z: 0 });
  const baseHalf = Math.max(2, Math.round(Math.abs(pb.x - leftBase.x)));
  const height = Math.round(pb.y - pt.y);
  if (height < 2) return;
  const white = opts.white === true;
  const S = STONE;
  for (let row = 0; row <= height; row++) {
    const u = row / height; // 0 at base, 1 at tip
    const halfW = Math.max(1, Math.round(baseHalf * Math.pow(1 - u, 0.9)));
    const cx = Math.round(pt.x + (pb.x - pt.x) * (1 - u));
    const y = Math.round(pb.y - height * u);
    style(ctx, white ? WHITE : u > 0.82 ? S[7] : u > 0.55 ? S[6] : S[4], 1);
    ctx.fillRect(cx - halfW, y, halfW * 2, 1);
    if (halfW > 2) {
      style(ctx, white ? WHITE : u < 0.35 ? S[3] : S[5], 1);
      ctx.fillRect(cx - halfW, y, Math.max(1, halfW), 1);
      style(ctx, white ? WHITE : S[7], 1);
      ctx.fillRect(cx + halfW - Math.max(1, Math.round(halfW * 0.4)), y, Math.max(1, Math.round(halfW * 0.4)), 1);
    }
  }
  // glints running up the ridge while hot
  if (opts.glow > 0.02) {
    for (let k = 0; k < 4; k++) {
      const u = 0.2 + k * 0.2;
      const p = projectWorld(project, { x: tip.x + (base.x - tip.x) * (1 - u), y: base.y, z: h * u });
      px(ctx, p.x, p.y, GLOW[4], opts.glow * (1 - u * 0.5));
    }
  }
}

function drawDebris(ctx, project, t, specs, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (const spec of specs) {
    if (t < spec.spawnT) continue;
    const pos = spec.groundAt(t);
    const z = spec.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    const X = Math.round(p.x);
    const Y = Math.round(p.y);
    const fade = 1 - smooth(spec.landT + 0.5, spec.landT + 1.3, t);
    if (fade <= 0.02) continue;
    if (z > 0.6) {
      style(ctx, spec.color, fade);
      const s = spec.size;
      ctx.fillRect(X - (s > 1 ? 1 : 0), Y - s, s * 2, s + 1);
      style(ctx, STONE[7], 0.8 * fade);
      ctx.fillRect(X, Y - s, 1, 1);
      const prev = projectWorld(project, { x: pos.x - spec.vx * 0.02, y: pos.y - spec.vy * 0.02, z: z + spec.vz * 0.02 });
      style(ctx, spec.color, 0.3 * fade);
      ctx.fillRect(Math.round(prev.x), Math.round(prev.y), 1, 1);
    } else {
      style(ctx, STONE[1], fade);
      ctx.fillRect(X - spec.size, Y - 1, spec.size * 2 + 1, 2);
      style(ctx, spec.color, fade);
      ctx.fillRect(X - spec.size + 1, Y - 2, Math.max(1, spec.size * 2 - 1), 1);
      if (rand(S, spec.i, 51) > 0.5) px(ctx, X, Y - 2, STONE[7], 0.8 * fade);
    }
  }
}

function drawRamImpact(ctx, project, hitWorld, feetWorld, age, seed) {
  const p = projectWorld(project, hitWorld);
  const punch = 1 - smooth(0, 0.1, age);
  if (punch > 0.02) {
    disc(ctx, p.x, p.y, 3 + 9 * punch, WHITE, 0.7 * punch);
    glowPx(ctx, p.x, p.y, 14 + 10 * punch, GLOW[3], 0.5 * punch);
    glowPx(ctx, p.x, p.y, 26, GLOW[2], 0.22 * punch);
  }
  const pop = ease.outBack(clamp(age / 0.06)) * (1 - smooth(0.1, 0.3, age));
  if (pop > 0.03) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + rand(seed, i, 61) * 0.6;
      const len = (5 + rand(seed, i, 62) * 9) * pop;
      beamPx(ctx, p.x + Math.cos(a) * 2, p.y + Math.sin(a) * 2, p.x + Math.cos(a) * (2 + len), p.y + Math.sin(a) * (2 + len), age < 0.05 ? 3 : 2, age < 0.05 ? WHITE : GLOW[3], pop);
    }
  }
  // grit sparks off the ram point
  for (let i = 0; i < 10; i++) {
    const life = randRange(seed, i, 63, 0.15, 0.4);
    if (age > life) continue;
    const a = rand(seed, i, 64) * TAU;
    const sp = randRange(seed, i, 65, 30, 100);
    const u = age / life;
    px(ctx, p.x + Math.cos(a) * sp * age, p.y + Math.sin(a) * sp * age * 0.8 + 120 * age * age, u < 0.4 ? WHITE : u < 0.7 ? GLOW[3] : STONE[5], 1 - u);
  }
}

function drawTargetCrater(ctx, project, center, age, seed) {
  const fade = 1 - smooth(1.4, 2.1, age);
  if (fade <= 0.02) return;
  groundDisc(ctx, project, center, 7 + 2 * clamp(age / 0.2), {
    step: 1,
    alphaAt: (d) => (0.36 * (1 - d) + 0.08) * fade,
    colorAt: (d) => (d < 0.4 ? SOOT[0] : d < 0.7 ? STONE[2] : STONE[3]),
  });
  const heat = 1 - smooth(0.05, 1.0, age);
  if (heat > 0.03) {
    const S = sanitizeSeed(seed, defaultSeed);
    for (let i = 0; i < 7; i++) {
      const a = rand(S, i, 71) * TAU;
      const d = 3 + rand(S, i, 72) * 6;
      const q = projectWorld(project, { x: center.x + Math.cos(a) * d, y: center.y + Math.sin(a) * d, z: 0 });
      px(ctx, q.x, q.y, heat > 0.5 ? GLOW[3] : GLOW[1], heat * fade);
    }
  }
}

function drawKnockDust(ctx, project, center, age, seed) {
  const fade = 1 - smooth(0.25, 0.95, age);
  if (fade <= 0.02) return;
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 9; i++) {
    const life = randRange(S, i, 81, 0.2, 0.6);
    if (age > life) continue;
    const a = rand(S, i, 82) * TAU;
    const d = randRange(S, i, 83, 3, 13) * age * 6;
    const q = projectWorld(project, { x: center.x + Math.cos(a) * d, y: center.y + Math.sin(a) * d * 0.8, z: 1 + 6 * age });
    px(ctx, q.x, q.y, i % 2 ? DUST_LIT : DUST, (1 - age / life) * fade * 0.75);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {Array} oblique draw items
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const cap = castAnchors(resolveAnchor, facing);
  const trace = waveTrace(resolveAnchor, facing);
  const front = frontAt(resolveAnchor, time, facing);
  const spikes = spikeGeometry(resolveAnchor, facing);
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  if (time >= STOMP) {
    const age = time - STOMP;
    items.push({
      id: "earth-stomp-slam",
      layer: "ground",
      groundPoint: { x: cap.stompFeet.x, y: cap.stompFeet.y },
      capture: "caster.feet@" + STOMP,
      draw(ctx, project) {
        drawStompRing(ctx, project, cap.stompFeet, age, seed);
      },
    });
  }
  if (time >= STOMP) {
    items.push({
      id: "earth-stomp-wave",
      layer: "ground",
      groundPoint: { x: front.front.x, y: front.front.y },
      trace: { from: trace.from, to: trace.to, dir: trace.dir },
      draw(ctx, project) {
        drawWaveCrack(ctx, project, trace, front, time, seed);
        drawWaveDust(ctx, project, trace, front, time, seed);
      },
    });
  }
  if (time >= RAM) {
    const age = time - RAM;
    items.push({
      id: "earth-stomp-target-crater",
      layer: "ground",
      groundPoint: { x: cap.targetFeetAtRam.x, y: cap.targetFeetAtRam.y },
      capture: "target.feet@" + RAM,
      draw(ctx, project) {
        drawTargetCrater(ctx, project, cap.targetFeetAtRam, age, seed);
      },
    });
    items.push({
      id: "earth-stomp-knock-dust",
      layer: "ground",
      groundPoint: { x: cap.targetFeetAtRam.x, y: cap.targetFeetAtRam.y },
      capture: "target.feet@" + RAM,
      draw(ctx, project) {
        drawKnockDust(ctx, project, cap.targetFeetAtRam, age, seed);
      },
    });
  }
  // boot scar persists for the whole compressed tail
  if (time >= STOMP) {
    const age = time - STOMP;
    items.push({
      id: "earth-stomp-boot-scar",
      layer: "ground",
      groundPoint: { x: cap.stompFeet.x, y: cap.stompFeet.y },
      capture: "caster.feet@" + STOMP,
      draw(ctx, project) {
        const fade = 1 - smooth(1.1, 1.8, age);
        if (fade <= 0.02) return;
        groundDisc(ctx, project, cap.stompFeet, 6, {
          step: 1,
          alphaAt: (d) => (0.28 * (1 - d) + 0.06) * fade,
          colorAt: () => SOOT[1],
        });
        groundRing(ctx, project, cap.stompFeet, { radius: 5.5, color: STONE[3], alpha: 0.25 * fade });
      },
    });
  }

  // ---- world layer: wave glow, spikes, debris, ram impact ---------------------------------------
  if (time >= RAM) {
    const age = time - RAM;
    const rise = ease.outBack(clamp(age / 0.09), 1.6);
    const glow = 1 - smooth(0.1, 0.75, age);
    if (rise > 0 && rise < 2.2) {
      const heights = [spikes.main, ...spikes.sides];
      items.push({
        id: "earth-stomp-spikes",
        layer: "world",
        groundPoint: { x: spikes.base.x, y: spikes.base.y },
        capture: "target.feet@" + RAM,
        spike: { base: spikes.base, apex: spikes.apex, height: SPIKE_H },
        draw(ctx, project) {
          heights.forEach((spike, index) => {
            const k = index === 0 ? 1 : 0.75;
            drawSpike(ctx, project, spike, Math.min(1.15, rise) * k, { glow: index === 0 ? glow : glow * 0.5 });
          });
        },
      });
    }
    if (age < 0.2 && rise > 0) {
      items.push({
        id: "earth-stomp-spike-flash",
        layer: "world",
        groundPoint: { x: spikes.base.x, y: spikes.base.y },
        capture: "target.feet@" + RAM,
        draw(ctx, project) {
          const fade = 1 - clamp(age / 0.2);
          const p = projectWorld(project, { x: spikes.base.x, y: spikes.base.y, z: spikes.apex.z });
          sparkle(ctx, p.x, p.y, 3 + Math.round(5 * fade), WHITE, GLOW[3], fade);
          glowPx(ctx, p.x, p.y, 10 + 8 * fade, GLOW[2], 0.4 * fade);
        },
      });
    }
    if (age < 1.9) {
      const debris = debrisOf(resolveAnchor, facing, seed);
      items.push({
        id: "earth-stomp-debris",
        layer: "world",
        groundPoint: { x: cap.targetFeetAtRam.x, y: cap.targetFeetAtRam.y },
        draw(ctx, project) {
          drawDebris(ctx, project, time, debris, seed);
        },
      });
    }
    if (age < 0.5) {
      items.push({
        id: "earth-stomp-ram-impact",
        layer: "world",
        groundPoint: { x: cap.targetHitAtRam.x, y: cap.targetHitAtRam.y },
        actor: "target",
        relativeOrder: 1,
        hitWorld: { x: cap.targetHitAtRam.x, y: cap.targetHitAtRam.y, z: cap.targetHitAtRam.z },
        capture: "target.hit@" + RAM,
        draw(ctx, project) {
          drawRamImpact(ctx, project, cap.targetHitAtRam, cap.targetFeetAtRam, age, seed);
        },
      });
    }
  } else if (time >= STOMP) {
    // the soil heaves in front of the running crack (world-z little bumps)
    if (front.distance > 3) {
      items.push({
        id: "earth-stomp-wave-heave",
        layer: "world",
        groundPoint: { x: front.front.x, y: front.front.y },
        draw(ctx, project) {
          const S = sanitizeSeed(seed, defaultSeed);
          for (let i = 0; i < 5; i++) {
            const side = randRange(S, i, 91, -1, 1) * 4;
            const p = projectWorld(project, { x: front.front.x + front.side.x * side, y: front.front.y + front.side.y * side, z: 1 + rand(S, i, 92) * 3 });
            px(ctx, p.x, p.y, rand(S, i, 93) > 0.5 ? STONE[4] : GLOW[2], 0.8);
          }
        },
      });
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx earth-stomp chain, MIT) for the horizontal reference canvas. */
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

// ---- telemetry / acceptance hooks ---------------------------------------------------------------
export const debug = Object.freeze({
  timeline: Object.freeze({
    stompT: STOMP,
    ramT: RAM,
    duration: DURATION,
    upstreamDuration: UPSTREAM_DURATION,
    compressed: true,
    gap: GAP,
    knockback: KNOCKBACK,
    lift: LIFT,
    spikeHeight: SPIKE_H,
    sideSpikeHeight: SIDE_H,
    stompLift: STOMP_LIFT,
    waveTravel: GAP,
  }),
  moveAt,
  targetMoveAt,
  castAnchors,
  waveTrace,
  waveProgress,
  frontAt,
  spikeGeometry,
  debrisOf,
  ballistic,
  /** Runner state at any t: both actors, the wave front and the committed anchors. */
  stateAt({ resolveAnchor, t, facing = EAST } = {}) {
    const f = normalizeFacing(facing ?? EAST);
    const cap = castAnchors(resolveAnchor, f);
    return {
      t,
      facing: f,
      caster: moveAt(t, { facing: f }),
      target: targetMoveAt(t, { facing: f }),
      phase: t < STOMP ? "windup" : t < RAM ? "wave" : t < RAM + 0.4 ? "erupt" : "aftermath",
      anchors: cap,
      wave: frontAt(resolveAnchor, t, f),
      spikes: t >= RAM ? spikeGeometry(resolveAnchor, f) : null,
    };
  },
  hitBeats(resolveAnchor, facing = EAST) {
    const cap = castAnchors(resolveAnchor, facing);
    return [
      { id: "stomp", t: STOMP, sourceActor: "caster", sourceHook: "feet", point: { x: cap.stompFeet.x, y: cap.stompFeet.y, z: 0 } },
      { id: "ram", t: RAM, sourceActor: "target", sourceHook: "hit", point: cap.targetHitAtRam },
    ];
  },
  /** Fixed ground traces: the boot scar and the target crater (both captured, both stay put for the tail). */
  scarGroundPoints(resolveAnchor, facing = EAST) {
    const cap = castAnchors(resolveAnchor, facing);
    return [
      { id: "boot-scar", t: STOMP, groundPoint: { x: cap.stompFeet.x, y: cap.stompFeet.y } },
      { id: "target-crater", t: RAM, groundPoint: { x: cap.targetFeetAtRam.x, y: cap.targetFeetAtRam.y } },
    ];
  },
});