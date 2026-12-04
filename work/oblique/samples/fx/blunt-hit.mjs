// Sample — pixelfx impacts/blunt-hit, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/impacts/blunt-hit.js` at 5294518c (MIT; byte-identical vendored copy under
// ../vendor/pixelfx/src/fx/impacts/, provenance there). Original beats kept: the hit lands as a white-hot lumpy
// blob that cools to cream in a warm pool of light; inked wedges jab out around it one by one and snap back; a
// squashed ring of dust puffs swells and drifts; a few clods are knocked loose and drop to the floor, bounce once
// and settle, kicking a little dust where they land. Upstream meta.duration is 0.90 s, unchanged.
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * the impact is a *hit on the target*, so it is committed to the target's real chest anchor captured once at
//     the upstream creation beat `resolveAnchor("target", "hit", 0.03)`; the target itself is staged GAP = 28
//     world units in front of the caster along the selected ground facing (the built-in target stands 152 units
//     away — out of melee range) and is shoved 7 units along that facing after the hit;
//   * the blast item is a world-layer item sorted at the captured hit point (attached to the target's depth slot,
//     +1, so the comic burst reads over the sprite) and carries the exact `hitWorld` it was captured from;
//   * the warm floor light, the soot scuff and the squashed dust ring are ground-layer items anchored on the
//     target's *feet* captured at the same fixed beat — a world ground disc/ring is squashed by the oblique
//     projection for free, which is exactly the upstream "squashed ring";
//   * dust puffs and clods are real world-space bodies: the puffs rise off the floor (real z) while the clods are
//     closed-form ballistics spawned at chest height with a real z(t) parabola, one floor bounce and a rest pose.
//     Every frame is therefore a pure function of its timestamp (no simulation state, jump-to-time exact);
//   * the comic art (lumpy blob, inked wedges) is drawn as a camera-facing sprite at the projected hit point and
//     rotated to the *projected* blow direction, so it keeps its read for all eight facings; the sparks, clods and
//     dust live in world space and rotate with the scene;
//   * a five-frame wind-up (0 .. 0.03 s) shows the incoming blow converging into the captured contact point, so the
//     pre-hit window is not empty and the impact beat is readable.
//
// Timing note: upstream shows the lumpy blob for two frames (0.058 s) and the wedges snap back inside 0.14 s. The
// oblique frame budget is the same 30 fps, but the fixed camera needs the blob to grow a little for readability,
// so it cools over 0.09 s (still well inside the upstream wedge window) and the last cream frames fade by 0.11 s.

import { TAU, clamp, ease, fitPalette, mixHex, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, groundDisc, groundRing, linePx, projectWorld, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/impacts/blunt-hit.js";

export const id = "blunt-hit";
export const name = "钝击";
export const referenceEffectId = "pixelfx:impacts/blunt-hit";
export const duration = 0.9; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 9; // upstream options.seed
export const description =
  "钝击命中：0.03s 白热块状团在受击点炸开并冷却成奶油色，楔形墨刺逐个外戳回弹，暖光池 + 压扁尘环从脚下膨胀漂移，土块带真实高度弹跳落定。";

export const keyframes = Object.freeze([
  { t: 0, label: "起手（命中前 0.03s 预警）" },
  { t: 0.03, label: "钝击命中（受击点定帧）" },
  { t: 0.06, label: "白热块状团 + 楔形墨刺外戳" },
  { t: 0.12, label: "奶油色冷却 / 压扁尘环膨胀" },
  { t: 0.32, label: "尘环外扩 / 土块下落" },
  { t: 0.6, label: "土块落地弹跳" },
  { t: 0.86, label: "暖光散尽" },
]);

// ---- timeline -----------------------------------------------------------------------------------
const HIT = 0.03; // upstream creation beat of an impacts/ effect: the blow lands on the first frames
const DURATION = 0.9;
const BLAB = 0.09; // white-hot -> cream cooling window (upstream blob: 0.058 s, widened for the fixed camera)
const BLOB_END = 0.11; // last cream frame fades out by here
const RING_LIFE = 0.55; // squashed dust ring expansion
const DUST_LIFE = 0.86; // billowing puff clouds
const GAP = 28; // melee staging: target stands this far ahead of the caster along the facing
const KNOCKBACK = 7; // downstream shove along the facing after the hit
const GRAVITY = 280; // world units / s^2, tuned so the clods land inside the effect
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot (BATCH1 contract section 5)
const EAST = Object.freeze({ x: 1, y: 0 });

// ---- palette ------------------------------------------------------------------------------------
// Upstream palette (blunt-hit options.palette) resampled to the 7-step ramp the blob uses, plus the warm light
// and the pale-yellow hot rim (the upstream white-hot heart reads as a cream/yellow bloom on the dark floor).
const RAMP = fitPalette(["#1d1620", "#4a3a3c", "#7d6a66", "#b09c90", "#dccab4", "#f6ead2", "#ffffff"], 7);
const WARM = "#ffc98a"; // upstream options.warm — the pool of warm light
const ORANGE = "#ffae5c"; // warm bounce light on the floor / rim warmth
const HOT_YELLOW = "#fff3a6"; // white-hot rim just before the cream cooling
const DUST = "#b7a8a6"; // upstream options.dust
const INK = "#1a1422";
const CLOD = Object.freeze({ light: "#9c8480", body: "#6e5a5a", shade: "#4a3a3c", lip: "#b8a49e" });
const WHITE = "#ffffff";

// ---- helpers ------------------------------------------------------------------------------------
const normalize = (facing) => {
  const x = Number(facing?.x ?? 1);
  const y = Number(facing?.y ?? 0);
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
};
const rightOf = (facing) => ({ x: -facing.y, y: facing.x });
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalize(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalize(context);
  }
  return EAST;
}
/** Alpha ramp for the very last frames of the one-shot: content is still visible at duration - 1/1000 s. */
const tailFade = (t) => clamp((DURATION - t) / 0.07);
/** Screen angle of the projected world direction `dir` starting at `world`. */
function projectAngle(project, world, dir) {
  const p = projectWorld(project, world);
  const q = projectWorld(project, { x: world.x + dir.x * 10, y: world.y + dir.y * 10, z: world.z });
  return Math.atan2(q.y - p.y, q.x - p.x);
}

// ---- facing-relative movement -------------------------------------------------------------------
/** Target foot position at t: staged GAP ahead of the caster start, shoved KNOCKBACK along `facing` after the hit. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = facingFrom(context);
  const shoved = KNOCKBACK * smooth(HIT, HIT + 0.3, time);
  const reach = GAP + shoved;
  return { x: START.x + f.x * reach, y: START.y + f.y * reach, z: 0 };
}

export const scene = Object.freeze({ target: Object.freeze({ moveAt: targetMoveAt }) });

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing = EAST) {
  const f = normalize(facing);
  if (actor === "target") {
    const feet = targetMoveAt(time, { facing: f });
    const toward = { x: -f.x, y: -f.y };
    const right = { x: f.y, y: -f.x };
    if (hook === "feet") return { ...feet };
    if (hook === "hand") return { x: feet.x + toward.x * 5.6 + right.x * 2.4, y: feet.y + toward.y * 5.6 + right.y * 2.4, z: feet.z + 16.2 };
    return { x: feet.x + toward.x * 1.2, y: feet.y + toward.y * 1.2, z: feet.z + 13.2 };
  }
  const feet = { x: START.x, y: START.y, z: 0 };
  if (hook === "feet") return feet;
  const right = rightOf(f);
  if (hook === "hand") return { x: feet.x + f.x * 5.6 + right.x * 2.4, y: feet.y + f.y * 5.6 + right.y * 2.4, z: 16.9 };
  return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

// ---- fixed-time capture -------------------------------------------------------------------------
/** Everything the blow commits to, queried once at the upstream creation beat (0.03 s). */
export function hitCapture(resolveAnchor, facing = EAST) {
  const f = normalize(facing);
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, f);
  return Object.freeze({
    t: HIT,
    hit: Object.freeze(at("target", "hit", HIT)),
    targetFeet: Object.freeze(at("target", "feet", HIT)),
    casterFeet: Object.freeze(at("caster", "feet", 0)),
    casterHand: Object.freeze(at("caster", "hand", HIT)),
  });
}

// ---- lifecycle ----------------------------------------------------------------------------------
/** Lifecycle stage id (acceptance suite). */
export function phaseAt(t) {
  if (!Number.isFinite(t) || t < 0) return "idle";
  if (t < HIT) return "windup";
  if (t < HIT + BLAB) return "flash";
  if (t < HIT + 0.3) return "burst";
  if (t < HIT + 0.6) return "cool";
  if (t < DURATION) return "settle";
  return "done";
}

/** Screen-space radius of the expanding dust ring at age = t - HIT (0 outside its life). */
export function shockRadius(age) {
  if (!(age >= 0) || age >= RING_LIFE) return 0;
  return 9 + 32 * ease.outCubic(clamp(age / RING_LIFE));
}

// ---- closed-form ballistics ---------------------------------------------------------------------
/**
 * A world-space ballistic body thrown from a height: z(t) is a parabola, one optional floor bounce at z = 0
 * (restitution `bounce`), then it rests with z = 0 exactly. The ground path freezes on the last landing.
 */
function ballistic({ spawnT, x0, y0, z0 = 0, vx, vy, vz, g = GRAVITY, bounce = 0 }) {
  const tg1 = (vz + Math.sqrt(Math.max(0, vz * vz + 2 * g * z0))) / g;
  const impactVz = vz - g * tg1; // negative (falling) at the floor
  const vz2 = bounce > 0 && impactVz < 0 ? -impactVz * bounce : 0;
  const tg2 = vz2 > 0 ? (2 * vz2) / g : 0;
  const firstLand = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: firstLand.x + vx * tg2, y: firstLand.y + vy * tg2 };
  return {
    spawnT,
    x0,
    y0,
    z0,
    vx,
    vy,
    vz,
    g,
    tg1,
    tg2,
    peakZ: z0 + (vz * vz) / (2 * g),
    firstLandT: spawnT + tg1,
    landT: spawnT + tg1 + tg2,
    firstLand,
    rest,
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
      if (age <= tg1 + tg2) {
        const a2 = age - tg1;
        return { x: firstLand.x + vx * a2, y: firstLand.y + vy * a2 };
      }
      return { x: rest.x, y: rest.y };
    },
  };
}

// ---- deterministic particle specs (pure functions of the seed) ----------------------------------
/** The nine inked wedges: each jabs out at its own length/pace and snaps back (upstream wedges table). */
export function wedgesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Object.freeze(
    Array.from({ length: 9 }, (_, i) => ({
      i,
      angle: (i / 9) * TAU + randRange(S, i, 1, -0.2, 0.2), // relative to the projected blow direction
      len: randRange(S, i, 2, 6, 15),
      half: randRange(S, i, 3, 1.6, 2.5),
      r0: randRange(S, i, 4, 13, 16),
      t0: randRange(S, i, 5, 0.015, 0.04),
      out: randRange(S, i, 6, 0.04, 0.06),
      back: randRange(S, i, 7, 0.09, 0.14),
    })),
  );
}

/** The squashed dust ring: 30 puffs flung out from the blob's rim plus five billowing up off the top. */
export function puffsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  for (let i = 0; i < 30; i += 1) {
    const a = (i / 30) * TAU + randRange(S, i, 21, -0.12, 0.12);
    const side = Math.abs(Math.cos(a));
    list.push({
      i,
      a,
      v: randRange(S, i, 22, 40, 140) * (0.6 + 0.5 * side),
      r: randRange(S, i, 23, 2.4, 6.2) * (0.75 + 0.35 * side),
      life: randRange(S, i, 24, 0.35, 0.85),
      t0: randRange(S, i, 25, 0, 0.07),
      lift: randRange(S, i, 26, 4, 16),
      billow: false,
    });
  }
  for (let i = 0; i < 5; i += 1) {
    list.push({
      i: 30 + i,
      a: randRange(S, i, 27, 0, TAU),
      v: randRange(S, i, 28, 6, 24),
      r: randRange(S, i, 29, 3.5, 5.5),
      life: randRange(S, i, 30, 0.6, 0.85),
      t0: randRange(S, i, 31, 0.02, 0.07),
      lift: randRange(S, i, 32, 14, 24),
      billow: true,
    });
  }
  return Object.freeze(list);
}

/** Five clods knocked off the victim's chest: real ballistics from chest height, one floor bounce, then rest. */
export function clodsOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const f = normalize(facing);
  const cap = hitCapture(resolveAnchor, f);
  const base = Math.atan2(f.y, f.x);
  return Object.freeze(
    Array.from({ length: 5 }, (_, i) => {
      const side = i % 2 ? 1 : -1;
      const a = base + side * randRange(S, i, 51, 0.5, 1.3) + randRange(S, i, 52, -0.2, 0.2);
      const v = randRange(S, i, 53, 70, 140);
      return {
        i,
        size: rand(S, i, 54) > 0.4 ? 2 : 1,
        light: rand(S, i, 55) > 0.5 ? CLOD.light : CLOD.lip,
        body: CLOD.body,
        shade: CLOD.shade,
        ...ballistic({
          spawnT: HIT,
          x0: cap.hit.x + f.x * 1.5 + Math.cos(a) * 0.6,
          y0: cap.hit.y + f.y * 1.5 + Math.sin(a) * 0.6,
          z0: cap.hit.z,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          vz: randRange(S, i, 56, 10, 40),
          bounce: 0.28,
        }),
      };
    }),
  );
}

// ---- drawing helpers ----------------------------------------------------------------------------

/** Integer-scanline barycentric triangle fill (comic wedge bodies). */
function fillTriangle(ctx, ax, ay, bx, by, cx, cy, color, alpha) {
  if (alpha <= 0.02) return;
  const minX = Math.floor(Math.min(ax, bx, cx));
  const maxX = Math.ceil(Math.max(ax, bx, cx));
  const minY = Math.floor(Math.min(ay, by, cy));
  const maxY = Math.ceil(Math.max(ay, by, cy));
  const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (Math.abs(det) < 1e-6) return;
  style(ctx, color, alpha);
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const sampleX = x + 0.5;
      const sampleY = y + 0.5;
      const u = ((by - cy) * (sampleX - cx) + (cx - bx) * (sampleY - cy)) / det;
      const v = ((cy - ay) * (sampleX - cx) + (ax - cx) * (sampleY - cy)) / det;
      if (u >= 0 && v >= 0 && u + v <= 1) ctx.fillRect(x, y, 1, 1);
    }
  }
}

/** One tapered comic wedge: apex at radius r0 from the centre, wide end at r0 + len, ink outline + body. */
function drawWedge(ctx, cx, cy, angle, r0, len, halfW, bodyColor, alpha) {
  if (len < 1) return;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const nx = -sa;
  const ny = ca;
  const tipX = cx + ca * Math.max(0, r0 - 1);
  const tipY = cy + sa * Math.max(0, r0 - 1);
  const endX = cx + ca * (r0 + len);
  const endY = cy + sa * (r0 + len);
  // inked outline pass (1 px wider and 1 px longer, upstream wedge(1) -> C[1])
  fillTriangle(ctx, tipX, tipY, endX + ca + nx * (halfW + 1), endY + sa + ny * (halfW + 1), endX + ca - nx * (halfW + 1), endY + sa - ny * (halfW + 1), INK, alpha);
  // bright body pass
  fillTriangle(ctx, tipX, tipY, endX + nx * halfW, endY + ny * halfW, endX - nx * halfW, endY - ny * halfW, bodyColor, alpha);
}

/** The comic burst: warm pool of light, the lumpy white-hot -> cream blob, the inked wedges. */
function drawBurst(ctx, project, t, cap, facing, seed) {
  const age = t - HIT;
  if (age < 0 || age >= BLOB_END + 0.05) return;
  const p = projectWorld(project, cap.hit);
  const aim = projectAngle(project, cap.hit, { x: facing.x, y: facing.y, z: 0 });
  const S = sanitizeSeed(seed, defaultSeed);
  // the lumpy blob: white-hot and lumpy, cooling to cream while it swells a little
  if (age < BLOB_END) {
    const heat = age < 0.03 ? 1 : Math.max(0, 1 - (age - 0.03) / (BLAB - 0.03));
    const grow = clamp(age / BLAB);
    const R0 = (age < 0.03 ? 11.5 : 13.5) * (1 + 0.12 * grow);
    const stretch = age < 0.03 ? 1.1 : 1.25;
    const fade = age < BLAB ? 1 : Math.max(0, 1 - (age - BLAB) / (BLOB_END - BLAB));
    const PH = rand(S, 0, 61) * TAU;
    const lump = (r, a, ph) => r * (1 + 0.15 * Math.sin(5 * a + ph) + 0.08 * Math.sin(9 * a + ph * 2.3));
    const RY = R0 * stretch;
    for (let dy = -Math.ceil(RY); dy <= Math.ceil(RY); dy += 1) {
      for (let dx = -Math.ceil(R0); dx <= Math.ceil(R0); dx += 1) {
        const localY = dy / stretch;
        const d = Math.hypot(dx, localY);
        const ro = lump(R0, Math.atan2(localY, dx), PH + (1 - heat) * 0.6);
        if (d > ro) continue;
        const q = d / ro;
        const color =
          heat > 0.62
            ? q < 0.42
              ? WHITE
              : q < 0.78
                ? HOT_YELLOW
                : RAMP[4]
            : heat > 0.3
              ? q < 0.28
                ? WHITE
                : q < 0.72
                  ? HOT_YELLOW
                  : q < 0.9
                    ? RAMP[4]
                    : RAMP[3]
              : q < 0.35
                ? RAMP[5]
                : q < 0.8
                  ? RAMP[4]
                  : RAMP[3];
        px(ctx, p.x + dx, p.y + dy, color, fade);
      }
    }
  }
  // inked wedges jab out from the blob and snap back
  for (const wedge of wedgesOf(seed)) {
    const u = age - wedge.t0;
    if (u < 0 || u > wedge.out + wedge.back) continue;
    const s = u < wedge.out ? ease.outCubic(u / wedge.out) : 1 - ease.inQuad((u - wedge.out) / wedge.back);
    const len = wedge.len * s;
    if (len < 1.5) continue;
    const r0 = wedge.r0 + 2 * s;
    const halfW = (wedge.half * (0.6 + 0.4 * s)) / 2;
    drawWedge(ctx, p.x, p.y, aim + wedge.angle, r0, len, halfW, u < wedge.out + 0.02 ? WHITE : RAMP[5], 1);
  }
  // the warm pool of light and the white-hot heart are drawn last (upstream Lights), so the cream blob is
  // speckled with warm light and the orange rim stays readable on the dark floor
  const warmK = 1 - smooth(0.02, 0.34, age);
  const pop = Math.exp(-age / 0.06);
  if (warmK > 0.02) {
    glowPx(ctx, p.x, p.y, 32 + 14 * warmK, ORANGE, 0.16 * warmK);
    glowPx(ctx, p.x, p.y, 18 + 8 * warmK, WARM, 0.2 * warmK);
    glowPx(ctx, p.x, p.y, 9, HOT_YELLOW, 0.28 * warmK);
  }
  if (pop > 0.02) {
    glowPx(ctx, p.x, p.y, 24 + 8 * pop, HOT_YELLOW, 0.4 * pop);
    glowPx(ctx, p.x, p.y, 10, WHITE, 0.55 * pop);
    sparkle(ctx, p.x, p.y, 3, WHITE, HOT_YELLOW, 0.7 * pop);
  }
}

/** Pre-hit wind-up: five speed lines of the incoming blow converge into the captured contact point. */
function drawPreHit(ctx, project, t, cap, facing) {
  const k = clamp(t / HIT);
  const p = projectWorld(project, cap.hit);
  const back = projectAngle(project, cap.hit, { x: -facing.x, y: -facing.y, z: 0 });
  const ca = Math.cos(back);
  const sa = Math.sin(back);
  for (let i = 0; i < 5; i += 1) {
    const spread = (i - 2) * 2.1;
    const len = (6 + 22 * (1 - k)) * (1 - Math.abs(i - 2) * 0.12);
    linePx(ctx, p.x + ca * len - sa * spread, p.y + sa * len + ca * spread, p.x - sa * spread * 0.4, p.y + ca * spread * 0.4, i % 2 ? HOT_YELLOW : WHITE, 0.42 + 0.5 * k);
  }
  sparkle(ctx, p.x, p.y, Math.round(1 + 2 * k), WHITE, HOT_YELLOW, 0.55 + 0.45 * k);
  disc(ctx, p.x, p.y, 1 + 1.8 * k, WHITE, 0.65 * k);
}

/** Ground layer: warm pool of light, soot scuff, and the squashed dust ring on the captured feet. */
function drawGroundPool(ctx, project, t, feet, seed) {
  if (t < HIT) return;
  const age = t - HIT;
  const fade = 1 - smooth(DURATION - 0.2, DURATION - 0.03, t);
  if (fade <= 0) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const warm = 1 - smooth(0.04, 0.46, age);
  if (warm > 0.02) {
    groundDisc(ctx, project, feet, 22, {
      step: 2,
      alphaAt: (u) => 0.2 * warm * (1 - u * 0.75),
      colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 41) > 0.55 ? WARM : ORANGE),
    });
    groundRing(ctx, project, feet, { radius: 20, color: WARM, alpha: 0.24 * warm });
  }
  // soot scuff under the feet, kept to the end of the one-shot
  groundDisc(ctx, project, feet, 7.5, {
    step: 1,
    alphaAt: (u) => (0.28 * (1 - u) + 0.1) * fade,
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx * 3), Math.round(wy * 3), 42) > 0.72 ? RAMP[1] : "#241f27"),
  });
  // the squashed dust ring swelling and drifting out along the floor
  if (age < RING_LIFE) {
    const u = clamp(age / RING_LIFE);
    const radius = 9 + 32 * ease.outCubic(u);
    const width = 4 + 5 * u;
    const outer = radius + width * 1.6;
    const band = 1 - u;
    groundDisc(ctx, project, feet, outer, {
      step: 2,
      z: 0.2,
      alphaAt: (d) => {
        const dist = d * outer;
        return clamp(0.42 * Math.exp(-Math.pow((dist - radius) / width, 2)) * band);
      },
      colorAt: (d, wx, wy) => {
        const dist = d * outer;
        const n = rand(S, Math.round(wx), Math.round(wy), 43);
        if (dist < radius * 0.8) return n > 0.5 ? RAMP[2] : RAMP[1];
        return n > 0.9 ? RAMP[5] : n > 0.45 ? DUST : RAMP[3];
      },
    });
    groundRing(ctx, project, feet, { radius: radius + 2, color: RAMP[5], alpha: 0.4 * band });
    groundRing(ctx, project, feet, { radius: radius + 1, color: DUST, alpha: 0.25 * band });
  }
}

/** World layer: dust puffs swelling, lifting and drifting off the floor. */
function drawDustPuffs(ctx, project, t, feet, facing, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const fade = clamp((DURATION - t) / 0.1);
  if (fade <= 0.01) return;
  for (const puff of puffsOf(seed)) {
    const aa = age - puff.t0;
    if (aa <= 0 || aa >= puff.life) continue;
    const k = 1 - aa / puff.life;
    const dist = (puff.v / 4.5) * (1 - Math.exp(-4.5 * aa));
    const z = 1 + puff.lift * aa;
    const world = { x: feet.x + Math.cos(puff.a) * dist, y: feet.y + Math.sin(puff.a) * dist, z };
    const p = projectWorld(project, world);
    const size = Math.min(7.5, puff.r * (0.7 + (1 - k) * 0.85));
    const alpha = Math.pow(k, 1.25) * Math.min(1, aa / 0.03) * fade;
    if (alpha <= 0.02) continue;
    const color = mixHex(DUST, WARM, clamp(1 - (aa - 0.03) / 0.25) * 0.45);
    ellipseFill(ctx, p.x, p.y, size, size * 0.8, color, Math.min(1, alpha * 0.62));
    if (alpha > 0.3) {
      ellipseFill(ctx, p.x - size * 0.22, p.y - size * 0.32, size * 0.58, size * 0.46, mixHex(color, WHITE, 0.55), Math.min(1, alpha * 0.4));
    }
  }
}

/** World layer: one clod with its own ballistic z(t), resting pose and landing puff. */
function drawClod(ctx, project, t, spec, seed) {
  if (t < spec.spawnT) return;
  const fade = tailFade(t);
  if (fade <= 0.02) return;
  const pos = spec.groundAt(t);
  const z = spec.zAt(t);
  const p = projectWorld(project, { x: pos.x, y: pos.y, z });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const size = spec.size;
  if (z > 0.8) {
    // airborne chunk with a lit top facet and a short motion streak
    style(ctx, spec.shade, fade);
    ctx.fillRect(X - size, Y - 1, size * 2 + 1, 2);
    style(ctx, spec.body, fade);
    ctx.fillRect(X - size + 1, Y - 2, size * 2 - 1, 1);
    style(ctx, spec.light, fade);
    ctx.fillRect(X, Y - 2, 1, 1);
    const prev = projectWorld(project, { x: pos.x - spec.vx * 0.02, y: pos.y - spec.vy * 0.02, z: Math.max(0, z + spec.vz * 0.02) });
    style(ctx, spec.body, fade * 0.35);
    ctx.fillRect(Math.round(prev.x), Math.round(prev.y), 1, 1);
  } else {
    // resting: a small chipped stone with a lit top facet
    style(ctx, "#2a2328", fade);
    ctx.fillRect(X - size, Y - 1, size * 2 + 1, 2);
    style(ctx, spec.body, fade);
    ctx.fillRect(X - size + 1, Y - 2, size * 2 - 1, 1);
    style(ctx, spec.light, fade * 0.9);
    ctx.fillRect(X, Y - 2, 1, 1);
  }
  // the landing puff: the clod kicks a little dust where it comes down
  if (t >= spec.firstLandT && t < spec.firstLandT + 0.32) {
    const aa = t - spec.firstLandT;
    const k = 1 - aa / 0.32;
    const q = projectWorld(project, { x: pos.x, y: pos.y, z: 0.6 + aa * 4 });
    ellipseFill(ctx, q.x, q.y, 2 + aa * 8, (2 + aa * 8) * 0.7, DUST, 0.4 * k * fade);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {Array} oblique draw items
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the one-shot is empty from its duration on.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalize(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const cap = hitCapture(resolveAnchor, facing);
  const hitGround = { x: cap.hit.x, y: cap.hit.y };
  const feetGround = { x: cap.targetFeet.x, y: cap.targetFeet.y };
  const items = [];

  // ---- ground layer: warm light pool / soot / squashed dust ring (captured target feet) ----------
  items.push({
    id: "blunt-pool",
    layer: "ground",
    groundPoint: feetGround,
    capture: "target.feet@0.03",
    draw(ctx, project) {
      drawGroundPool(ctx, project, time, cap.targetFeet, seed);
    },
  });

  // ---- pre-hit wind-up: the incoming blow converging into the contact point ---------------------
  if (time < HIT) {
    items.push({
      id: "blunt-preimpact",
      layer: "world",
      groundPoint: hitGround,
      capture: "target.hit@0.03",
      draw(ctx, project) {
        drawPreHit(ctx, project, time, cap, facing);
      },
    });
  }

  // ---- the comic burst at the captured hit point ------------------------------------------------
  if (time >= HIT && time < HIT + BLOB_END + 0.04) {
    items.push({
      id: "blunt-burst",
      layer: "world",
      groundPoint: hitGround,
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
      capture: "target.hit@0.03",
      draw(ctx, project) {
        drawBurst(ctx, project, time, cap, facing, seed);
      },
    });
  }

  // ---- world layer: dust puffs, clods -----------------------------------------------------------
  if (time >= HIT) {
    items.push({
      id: "blunt-dust",
      layer: "world",
      groundPoint: feetGround,
      draw(ctx, project) {
        drawDustPuffs(ctx, project, time, cap.targetFeet, facing, seed);
      },
    });
  }
  for (const spec of clodsOf(resolveAnchor, facing, seed)) {
    if (time < spec.spawnT) continue;
    const pos = spec.groundAt(time);
    items.push({
      id: `blunt-clod-${spec.i}`,
      layer: "world",
      groundPoint: { x: pos.x, y: pos.y },
      debris: true,
      draw(ctx, project) {
        drawClod(ctx, project, time, spec, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx impacts/blunt-hit, MIT) for the horizontal reference canvas. */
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
/** Test/telemetry state: committed anchors, lifecycle stage, ring radius and debris at time t. */
export function stateAt({ resolveAnchor, t, facing = EAST, seed = defaultSeed } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const f = normalize(facing);
  const cap = hitCapture(resolveAnchor, f);
  const age = time - HIT;
  return {
    t: time,
    phase: phaseAt(time),
    age,
    hit: { ...cap.hit },
    targetFeet: { ...cap.targetFeet },
    hitGround: { x: cap.hit.x, y: cap.hit.y },
    shockRadius: shockRadius(age),
    wedgeCount: wedgesOf(seed).length,
    puffCount: puffsOf(seed).length,
    debris: clodsOf(resolveAnchor, f, seed).map((spec) => ({ i: spec.i, z: spec.zAt(time), landT: spec.landT, peakZ: spec.peakZ, rest: { ...spec.rest } })),
  };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    hit: HIT,
    duration: DURATION,
    pre: HIT,
    blobCool: BLAB,
    blobEnd: BLOB_END,
    ringLife: RING_LIFE,
    dustLife: DUST_LIFE,
    gap: GAP,
    knockback: KNOCKBACK,
    gravity: GRAVITY,
  }),
  targetMoveAt,
  hitCapture,
  phaseAt,
  stateAt,
  shockRadius,
  wedgesOf,
  puffsOf,
  clodsOf,
  ballistic,
  /** Foot positions over time along a facing (for staging / knock-back assertions). */
  positions(t, facing = EAST) {
    return { caster: { x: START.x, y: START.y, z: 0 }, target: targetMoveAt(t, { facing }) };
  },
});