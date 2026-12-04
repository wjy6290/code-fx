// Sample — pixelfx nature/boulder, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/nature/boulder.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: the boulder is thrown from the hand at once, spins and
// flies with a real ballistic height (`X0=6, Y0=-26, VX=220, VY=-170, G=860`, so it breaks at tHit ≈ 0.479 s), then
// bursts in a white flash into tumbling chunks that bounce and settle, gravel that rains down, a floor scar and two
// dust waves rolling out along the ground; the recovery is stretched out to the upstream 2.3 s.
//
// Oblique rebuild:
//   * the loose hand and the target chest/feet are captured by querying the scene once at the fixed times
//     (`resolveAnchor("caster","hand",0.06)` / `resolveAnchor("target","hit|feet",0.479)`). The flight, the break,
//     the scars and every debris body are closed-form from those captures, so a host can jump to any t and a caster
//     that walks afterwards cannot bend the throw;
//   * the boulder's ground track is a world-space lerp launch -> hit, and its height is the same lerp plus a
//     parabolic arc (rises first, falls onto the chest) — the spin is drawn as a faceted camera-facing stone rotated
//     on the pixel grid (the upstream `drawRock` recipe rebuilt with the oblique pixel helpers), with speed lines
//     along the *projected* flight heading and dust shed at fixed path times frozen in space;
//   * the break is the upstream hero frame: the stone flashes pure white, force lines burst out, then chunks, gravel,
//     sparks and two dust waves fly in world space. Every chunk/pebble is a closed-form ballistic body with a real z
//     (z >= 0 at all times, a bounce for the heavy ones, exactly z = 0 once it rests);
//   * the impact scar, shock ring, rolling dust and the chest flash all sit on the fixed captured anchors (hit for
//     the chest flash/shrink light, target feet for the floor), so the eight ground facings only rotate the throwing
//     hand — the target keeps the built-in scene position and staggers away after the blow.
//
// Determinism: pure function of (t, seed, facing, resolveAnchor); no module state, hash random only.

import {
  TAU,
  clamp,
  ease,
  fitPalette,
  lerp,
  mixHex,
  normalizeFacing,
  rand,
  randRange,
  sanitizeSeed,
  seg,
  smooth,
} from "../lib/math.mjs";
import {
  ellipseFill,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  projectWorld,
  px,
  sparkle,
  style,
  worldLine,
  worldPx,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/nature/boulder.js";

export const id = "boulder";
export const name = "掷巨石";
export const referenceEffectId = "pixelfx:nature/boulder";
export const duration = 2.3; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 11; // upstream options.seed
export const description =
  "起手 0.06s 从手部掷出旋转巨石（世界直线 + 高度抛物线先升后落）→ 0.479s 命中目标受击点：白闪 + 碎石世界 z 弹跳落定 + 两圈尘浪 + 地面凹坑裂纹；尾段 2.3s 保留上游沉降节拍。";

export const keyframes = Object.freeze([
  { t: 0.06, label: "出手（取手部挂点）" },
  { t: 0.2, label: "飞行中段 / 高度弧" },
  { t: 0.479, label: "命中（受击点）" },
  { t: 0.62, label: "碎石展开 + 白闪消退" },
  { t: 1.05, label: "尘浪扩散" },
  { t: 1.68, label: "碎石落定" },
  { t: 2.18, label: "尘降收尾" },
]);

// ---- upstream ballistic constants (the fixed hit beat comes from them) ---------------------------
const UP = Object.freeze({ x0: 6, y0: -26, vx: 220, vy: -170, g: 860, rad: 11 });
/** Upstream impact time (float quadratic): ≈ 0.478877 s. Kept exactly as the fixed capture beat. */
const HIT = (-UP.vy + Math.sqrt(UP.vy * UP.vy - 2 * UP.g * (UP.y0 + UP.rad * 0.8))) / UP.g;
const LOOSE = 0.06; // 60 ms over-the-shoulder release before the flight (upstream already throws at t = 0)
const FLY = HIT - LOOSE;
const DURATION = 2.3;
const ARC = 34; // extra world-z of the flight arc above the launch->hit height lerp
const RAD = UP.rad; // boulder radius (upstream options.size)
const STAGGER = 3.2; // target is shoved this far away from the blast along the throw line

// ---- palette (upstream options.palette / sparks / moss colours) ---------------------------------
const ROCK = fitPalette(["#100e12", "#1e1a22", "#302a36", "#463e4c", "#5e5464", "#7c7080", "#a0949e", "#cec4c8"], 8);
const SPARKS = Object.freeze(["#fff3a6", "#ffe26b", "#ff8a2a", "#f2561d"]);
const MOSS = Object.freeze(["#1f3a1e", "#3f7a2c", "#7cb83a"]);
const DUST = mixHex(ROCK[6], "#9a8f86", 0.4);
const DUST2 = mixHex(ROCK[5], "#7a7068", 0.35);
const DUST_LIGHT = mixHex(DUST, "#ffffff", 0.28);
const WHITE = "#ffffff";
const SOOT = "#0b0a10";
const G = 360; // world units / s^2 for the debris (tuned so chunks land inside the effect)

// ---- reference scene geometry (same constants as work/oblique/scene/layout.mjs) ------------------
const CASTER_BASE = Object.freeze({ x: -70, y: 34 });
const TARGET_BASE = Object.freeze({ x: 82, y: -30 });
const AWAY_LEN = Math.hypot(TARGET_BASE.x - CASTER_BASE.x, TARGET_BASE.y - CASTER_BASE.y);
const AWAY = Object.freeze({
  x: (TARGET_BASE.x - CASTER_BASE.x) / AWAY_LEN,
  y: (TARGET_BASE.y - CASTER_BASE.y) / AWAY_LEN,
});
const EAST = Object.freeze({ x: 1, y: 0 });

// ---- fallbacks (frameAt without a host resolver still draws the same frame) ----------------------
function fallbackHand(facing) {
  const f = normalizeFacing(facing ?? EAST);
  const right = { x: -f.y, y: f.x };
  return { x: CASTER_BASE.x + f.x * 5.6 + right.x * 2.4, y: CASTER_BASE.y + f.y * 5.6 + right.y * 2.4, z: 16.2 };
}
function fallbackTargetHit(facing) {
  const f = normalizeFacing(facing ?? EAST);
  // the target faces the caster, so its chest sits toward the caster by 1.2 world units
  return { x: TARGET_BASE.x - f.x * 1.2, y: TARGET_BASE.y - f.y * 1.2, z: 13.2 + 0.9 * Math.sin(HIT * 1.7 + 1.7) };
}
function fallbackFeet(actor, facing) {
  const f = normalizeFacing(facing ?? EAST);
  if (actor === "target") return { x: TARGET_BASE.x, y: TARGET_BASE.y, z: 0 };
  return { x: CASTER_BASE.x, y: CASTER_BASE.y, z: 0 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) => {
  const fallback =
    hook === "hand"
      ? fallbackHand(facing)
      : actor === "target" && hook === "hit"
        ? fallbackTargetHit(facing)
        : fallbackFeet(actor, facing);
  return anchorOf(resolveAnchor, actor, hook, time, fallback);
};

/** The target staggers away from the blast along the throw line after the fixed hit beat. */
export function targetMoveAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const shove = STAGGER * smooth(HIT, HIT + 0.34, time);
  return { x: TARGET_BASE.x + AWAY.x * shove, y: TARGET_BASE.y + AWAY.y * shove, z: 0 };
}

/** Scene declaration: only the target's post-impact stagger; the caster keeps the reference scene's feet. */
export const scene = Object.freeze({ target: Object.freeze({ moveAt: targetMoveAt }) });

// ---- fixed-time capture -------------------------------------------------------------------------
/**
 * Everything the throw commits to, queried once at the fixed upstream times: the loose hand (0.06 s), the target's
 * hit point (0.479 s, the upstream impact beat) and the target's feet (0.479 s, for the floor scar/dust).
 */
export function castAnchors(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing);
  return Object.freeze({
    launch: Object.freeze(queryAnchor(resolveAnchor, "caster", "hand", LOOSE, f)),
    launchFeet: Object.freeze(queryAnchor(resolveAnchor, "caster", "feet", LOOSE, f)),
    hit: Object.freeze(queryAnchor(resolveAnchor, "target", "hit", HIT, f)),
    targetFeet: Object.freeze(queryAnchor(resolveAnchor, "target", "feet", HIT, f)),
  });
}

/** The hand the boulder is held in before release (follows the *current* hand anchor). */
export function holdHand(resolveAnchor, t, facing = EAST) {
  return queryAnchor(resolveAnchor, "caster", "hand", t, normalizeFacing(facing));
}

/** Boulder world position during the flight, or null outside [LOOSE, HIT]. */
export function flightAt(anchors, t) {
  if (t < LOOSE || t > HIT) return null;
  const p = seg(t, LOOSE, HIT);
  const baseX = lerp(anchors.launch.x, anchors.hit.x, p);
  const baseY = lerp(anchors.launch.y, anchors.hit.y, p);
  const baseZ = lerp(anchors.launch.z, anchors.hit.z, p);
  const arc = 4 * ARC * p * (1 - p); // parabola: 0 at both ends, ARC at the middle (先升后落)
  const world = { x: baseX, y: baseY, z: baseZ + arc };
  return { p, world, ground: { x: world.x, y: world.y }, arc, baseZ };
}

/** Screen-space heading of the flight at t (the stone's speed lines follow the projected direction). */
export function screenHeading(project, anchors, t) {
  const a = flightAt(anchors, t);
  if (!a) return null;
  const b = flightAt(anchors, Math.min(HIT, t + 0.02));
  const p0 = project({ ...a.world });
  const p1 = project({ ...b.world });
  return Math.atan2(p1.y - p0.y, p1.x - p0.x);
}

/** Lifecycle stage id at time t (used by the acceptance suite). */
export function phaseAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  if (time < 0) return "idle";
  if (time < LOOSE) return "windup";
  if (time < HIT) return "flight";
  if (time < HIT + 0.1) return "impact";
  if (time < HIT + 0.6) return "burst";
  if (time < 1.8) return "settle";
  if (time < DURATION) return "fade";
  return "done";
}

/** Test/telemetry state: committed anchors, the airborne stone and the blast at t. */
export function stateAt({ resolveAnchor, t, facing = EAST } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const anchors = castAnchors(resolveAnchor, facing);
  return {
    t: time,
    phase: phaseAt(time),
    anchors,
    hand: time < LOOSE ? holdHand(resolveAnchor, time, facing) : null,
    boulder: flightAt(anchors, time),
    blast: time >= HIT ? { hit: { ...anchors.hit }, groundPoint: { x: anchors.targetFeet.x, y: anchors.targetFeet.y } } : null,
  };
}

// ---- closed-form ballistic debris -----------------------------------------------------------------
/**
 * A world-space ballistic body with an optional single bounce, then it rests at exactly z = 0. Spawned from a
 * height z0 with (vx, vy, vz), it is a pure function of t: jump to any frame and the debris is where it should be.
 */
export function ballistic({ spawnT, x0, y0, z0 = 0, vx = 0, vy = 0, vz = 0, g = G, bounce = 0 }) {
  const tg1 = (vz + Math.sqrt(vz * vz + 2 * g * z0)) / g;
  const vz2 = bounce > 0 ? bounce * vz : 0;
  const tg2 = bounce > 0 ? (2 * vz2) / g : 0;
  const landT1 = spawnT + tg1;
  const restT = spawnT + tg1 + tg2;
  const p1 = { x: x0 + vx * tg1, y: y0 + vy * tg1 };
  const rest = { x: p1.x + vx * tg2, y: p1.y + vy * tg2 };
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
    landT: landT1,
    restT,
    peakZ: z0 + (vz * vz) / (2 * g),
    rest,
    firstLand: p1,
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
        return { x: p1.x + vx * a2, y: p1.y + vy * a2 };
      }
      return { x: rest.x, y: rest.y };
    },
  };
}

/** 12 chunks of the burst boulder: tumbling stones that hop away and mostly settle inside the effect. */
export function chunksOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const anchors = castAnchors(resolveAnchor, facing);
  const hit = anchors.hit;
  const away = Math.atan2(AWAY.y, AWAY.x);
  return Array.from({ length: 12 }, (_, i) => {
    const big = i % 4 === 0;
    const a = away + randRange(S, i, 201, -1.5, 1.5);
    const speed = randRange(S, i, 202, 16, big ? 44 : 58);
    const vz = randRange(S, i, 203, 62, big ? 132 : 108);
    const bounce = i % 3 === 0 ? 0.34 : 0;
    const body = ballistic({
      spawnT: HIT,
      x0: hit.x + randRange(S, i, 204, -3.5, 3.5),
      y0: hit.y + randRange(S, i, 205, -3.5, 3.5),
      z0: randRange(S, i, 206, 1.2, 4.6),
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      vz,
      bounce,
    });
    return {
      i,
      big,
      size: big ? 3 : 2,
      color: ROCK[rand(S, i, 207) > 0.5 ? 4 : 3],
      glint: rand(S, i, 208) > 0.4,
      spin: randRange(S, i, 209, 0, TAU),
      spinV: randRange(S, i, 210, -16, 16),
      ...body,
    };
  });
}

/** 26 gravel specks: the small stuff that rains down around the break and stops on the floor. */
export function gritOf(resolveAnchor, facing = EAST, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const anchors = castAnchors(resolveAnchor, facing);
  const hit = anchors.hit;
  const away = Math.atan2(AWAY.y, AWAY.x);
  return Array.from({ length: 26 }, (_, i) => {
    const a = away + randRange(S, i, 231, -1.7, 1.7) + (i % 2 ? Math.PI : 0) * 0.35;
    const speed = randRange(S, i, 232, 12, 46);
    return {
      i,
      color: ROCK[rand(S, i, 233) > 0.72 ? 5 : 4],
      ...ballistic({
        spawnT: HIT,
        x0: hit.x + Math.cos(a) * randRange(S, i, 234, 0.5, 3),
        y0: hit.y + Math.sin(a) * randRange(S, i, 234.5, 0.5, 3),
        z0: randRange(S, i, 235, 0.5, 2.4),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed * 0.85,
        vz: randRange(S, i, 236, 38, 108),
      }),
    };
  });
}

// ---- faceted stone pixels (the upstream drawRock recipe on the oblique pixel grid) ---------------
const LIGHT_X = -0.6;
const LIGHT_Y = -0.8;

function rockCorners(size, spin, seed, salt) {
  const count = 7;
  const pts = [];
  const a0 = spin + rand(seed, salt, 11) * TAU;
  const squash = 0.84 + rand(seed, salt, 12) * 0.16;
  for (let i = 0; i < count; i += 1) {
    const a = a0 + ((i + randRange(seed, i, salt + 13, -0.26, 0.26)) * TAU) / count;
    const r = size * randRange(seed, i, salt + 14, 0.72, 1.1);
    pts.push([Math.cos(a) * r, Math.sin(a) * r * squash]);
  }
  return pts;
}

function pointInPoly(V, x, y) {
  let inside = false;
  for (let i = 0, j = V.length - 1; i < V.length; j = i, i += 1) {
    const [xi, yi] = V[i];
    const [xj, yj] = V[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Pixels of one tumbling faceted stone: an irregular rounded heptagon rasterised on the design grid, each wedge
 * shaded by how squarely it faces the top-left light, a bright/dark rim, two shallow pits and a mossy rim. `white`
 * returns the same silhouette flat white (the break flash).
 */
export function rockPixels(size, spin, seed, salt, white = false) {
  const out = [];
  if (size < 1.5) {
    out.push([0, 0, white ? WHITE : ROCK[6], 1], [1, 0, white ? WHITE : ROCK[4], 1]);
    return out;
  }
  const V = rockCorners(size, spin, seed, salt);
  const ang = V.map(([vx, vy]) => Math.atan2(vy, vx));
  const lit = V.map(([ax, ay], i) => {
    const [bx, by] = V[(i + 1) % V.length];
    const ex = bx - ax;
    const ey = by - ay;
    const l = Math.hypot(ex, ey) || 1;
    let nx = ey / l;
    let ny = -ex / l;
    if (nx * (ax + bx) + ny * (ay + by) < 0) {
      nx = -nx;
      ny = -ny;
    }
    return nx * LIGHT_X + ny * LIGHT_Y;
  });
  const R = Math.ceil(size * 1.15) + 1;
  const N = R * 2 + 1;
  const X0 = -R;
  const Y0 = -R;
  const mask = new Uint8Array(N * N);
  const face = new Int8Array(N * N);
  for (let j = 0; j < N; j += 1) {
    for (let i = 0; i < N; i += 1) {
      const dx = X0 + i + 0.5;
      const dy = Y0 + j + 0.5;
      if (!pointInPoly(V, dx, dy)) continue;
      const k = j * N + i;
      mask[k] = 1;
      const g = Math.atan2(dy, dx);
      for (let q = 0; q < ang.length; q += 1) {
        const a0 = ang[q];
        const a1 = ang[(q + 1) % ang.length];
        let d = (g - a0) % TAU;
        let span = (a1 - a0) % TAU;
        if (d < 0) d += TAU;
        if (span < 0) span += TAU;
        if (d <= span) {
          face[k] = q;
          break;
        }
      }
    }
  }
  const at = (i, j) => i >= 0 && j >= 0 && i < N && j < N && mask[j * N + i] === 1;
  const top = ROCK.length - 2;
  for (let j = -1; j <= N; j += 1) {
    for (let i = -1; i <= N; i += 1) {
      const X = X0 + i;
      const Y = Y0 + j;
      if (!at(i, j)) {
        if (at(i - 1, j) || at(i + 1, j) || at(i, j - 1) || at(i, j + 1)) {
          out.push([X, Y, white ? WHITE : ROCK[0], 1]);
        }
        continue;
      }
      if (white) {
        out.push([X, Y, WHITE, 1]);
        continue;
      }
      const L = lit[face[j * N + i]] ?? 0;
      const edge = !at(i - 1, j) || !at(i + 1, j) || !at(i, j - 1) || !at(i, j + 1);
      let c = L > 0.55 ? ROCK[top] : L > 0.15 ? ROCK[top - 1] : L > -0.3 ? ROCK[top - 2] : ROCK[top - 3];
      if (edge) c = L > 0.3 ? ROCK[top + 1] : L < -0.2 ? ROCK[Math.max(1, top - 4)] : c;
      out.push([X, Y, c, 1]);
    }
  }
  if (!white) {
    for (const [u, v] of [[0.42, 0.12], [-0.3, 0.38]]) {
      out.push([Math.round(u * size * 0.85), Math.round(v * size * 0.85), ROCK[3], 1]);
    }
    for (let k = 0; k < 6; k += 1) {
      const g = 3.6 + (k / 5) * 1.3;
      const rr = k % 3 === 1 ? 0.78 : 0.92;
      out.push([Math.round(Math.cos(g) * rr * size), Math.round(Math.sin(g) * rr * size * 0.9), MOSS[k % 3], 1]);
    }
  }
  return out;
}

// ---- drawing helpers -----------------------------------------------------------------------------
const tailFade = (t) => clamp((DURATION - t) / 0.1);

function drawPuff(ctx, project, wp, r, alpha, color = DUST, lit = DUST_LIGHT) {
  if (alpha <= 0.02 || r <= 0.5) return;
  const p = projectWorld(project, wp);
  ellipseFill(ctx, p.x, p.y, r, r * 0.8, color, Math.min(1, alpha));
  if (alpha > 0.22) ellipseFill(ctx, p.x - r * 0.22, p.y - r * 0.28, r * 0.62, r * 0.46, lit, Math.min(1, alpha * 0.65));
}

function drawBoulderPixels(ctx, p, pixels, alpha = 1) {
  for (const [ox, oy, color] of pixels) px(ctx, p.x + ox, p.y + oy, color, alpha);
}

/** Wind-up: the stone is hauled up at the throwing hand (hand anchor tracks the caster). */
function drawWindup(ctx, project, t, hand, seed) {
  const k = seg(t, 0, LOOSE);
  const p = projectWorld(project, hand);
  const spin = rand(seed, 0, 51) * TAU + t * 2;
  // dust shaken off the stone / the hand
  for (let i = 0; i < 5; i += 1) {
    const a = rand(seed, i, 52) * TAU;
    const d = 2 + k * (3 + rand(seed, i, 53) * 7);
    style(ctx, i % 2 ? DUST : DUST2, 0.6 * k + 0.1);
    ctx.fillRect(Math.round(p.x + Math.cos(a) * d), Math.round(p.y + Math.sin(a) * d * 0.8), 1, 1);
  }
  const r = 3 + RAD * 0.8 * ease.outCubic(k);
  drawBoulderPixels(ctx, p, rockPixels(r, spin, seed, 54));
  glowPx(ctx, p.x, p.y, 7 + 8 * k, ROCK[6], 0.16 * k);
}

/** The boulder's ground shadow + the dust it sheds along the floor (all positions fixed in time). */
function drawFlightGround(ctx, project, t, anchors, seed) {
  const f = flightAt(anchors, t);
  if (!f) return;
  const shrink = clamp(1 - f.world.z / 170, 0.3, 1);
  groundDisc(ctx, project, f.ground, 2.5 + 4.5 * shrink, {
    step: 1,
    alphaAt: (u) => 0.36 * (1 - u * 0.6),
    colorAt: () => SOOT,
  });
  for (let te = LOOSE; te < t; te += 0.045) {
    const age = t - te;
    if (age > 0.55) continue;
    const tf = flightAt(anchors, te);
    if (!tf) continue;
    const fade = 1 - age / 0.55;
    drawPuff(ctx, project, { x: tf.ground.x, y: tf.ground.y, z: 0.4 }, 1.6 + age * 5, 0.26 * fade * (0.4 + 0.6 * shrink), DUST2, DUST);
    const key = Math.floor(te * 100);
    if (rand(seed, key, 61) > 0.6) {
      const q = projectWorld(project, {
        x: tf.ground.x + randRange(seed, key, 62, -2, 2),
        y: tf.ground.y + randRange(seed, key, 63, -2, 2),
        z: 0.5,
      });
      style(ctx, ROCK[5], 0.6 * fade);
      ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
    }
  }
}

/** The airborne stone itself: speed lines along the projected heading, sheared dust, faceted rock. */
function drawFlightBody(ctx, project, t, anchors, seed) {
  const f = flightAt(anchors, t);
  if (!f) return;
  const p = projectWorld(project, f.world);
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const heading = screenHeading(project, anchors, t) ?? 0;
  const ux = Math.cos(heading);
  const uy = Math.sin(heading);
  // speed lines trailing behind the stone
  for (let i = 0; i < 4; i += 1) {
    const off = (i - 1.5) * RAD * 0.55;
    const nx = -uy * off;
    const ny = ux * off;
    const L = 10 + (i % 2) * 6;
    linePx(
      ctx,
      X - ux * (RAD + 2) + nx,
      Y - uy * (RAD + 2) + ny,
      X - ux * (RAD + 2 + L) + nx,
      Y - uy * (RAD + 2 + L) + ny,
      i % 2 ? ROCK[5] : ROCK[6],
      0.7,
    );
  }
  // dust left hanging in the air at fixed path times (it does not follow the stone)
  for (let te = LOOSE; te < t; te += 0.028) {
    const age = t - te;
    if (age > 0.4) continue;
    const tf = flightAt(anchors, te);
    if (!tf) continue;
    drawPuff(ctx, project, tf.world, 1.8 + age * 6, 0.28 * (1 - age / 0.4), DUST2, DUST);
  }
  const spin = rand(seed, 0, 71) * TAU + (t - LOOSE) * 13; // upstream `t * 13` tumble
  drawBoulderPixels(ctx, p, rockPixels(RAD, spin, seed, 72));
  glowPx(ctx, X, Y, RAD * 2, ROCK[6], 0.1);
}

/** The upstream hero frame: the stone flashes white as it breaks, force lines burst out. */
function drawImpactFlash(ctx, project, t, anchors, seed) {
  const age = t - HIT;
  if (age < 0 || age > 0.1) return;
  const p = projectWorld(project, anchors.hit);
  const k = 1 - age / 0.1;
  const whiteRock = rockPixels(RAD * 0.94, rand(seed, 0, 71) * TAU + (HIT - LOOSE) * 13, seed, 72, true);
  drawBoulderPixels(ctx, p, whiteRock, k);
  // radial lines of force, expanding
  for (let i = 0; i < 9; i += 1) {
    const a = -Math.PI + (i / 8) * Math.PI;
    const r0 = RAD + 4 + 16 * (1 - k);
    const r1 = r0 + 8 * k + 2;
    linePx(ctx, p.x + Math.cos(a) * r0, p.y + Math.sin(a) * r0, p.x + Math.cos(a) * r1, p.y + Math.sin(a) * r1, k > 0.5 ? WHITE : ROCK[6], k);
  }
  glowPx(ctx, p.x, p.y, 26 + 12 * (1 - k), WHITE, 0.4 * k);
  discSafe(ctx, p.x, p.y, 3 + 6 * k, WHITE, 0.55 * k);
}

function discSafe(ctx, x, y, r, color, alpha) {
  if (alpha <= 0 || r <= 0) return;
  const R = Math.max(0, Math.round(r));
  style(ctx, color, Math.min(1, alpha));
  for (let dy = -R; dy <= R; dy += 1) {
    const w = Math.floor(Math.sqrt(Math.max(0, R * R - dy * dy)));
    ctx.fillRect(Math.round(x) - w, Math.round(y) + dy, w * 2 + 1, 1);
  }
}

/** Hit star + sparks thrown off the chest, then gravity pulls them down. */
function drawHitSparks(ctx, project, t, anchors, seed) {
  const age = t - HIT;
  if (age < 0 || age > 0.62) return;
  const p = projectWorld(project, anchors.hit);
  if (age < 0.14) {
    sparkle(ctx, p.x, p.y, 5 + Math.round(6 * (1 - age / 0.14)), WHITE, ROCK[6], 1 - age / 0.14);
    glowPx(ctx, p.x, p.y, 18, WHITE, 0.5 * (1 - age / 0.14));
  }
  for (let i = 0; i < 18; i += 1) {
    const life = randRange(seed, i, 111, 0.22, 0.58);
    if (age > life) continue;
    const a = rand(seed, i, 112) * TAU;
    const sp = randRange(seed, i, 113, 24, 78);
    const vz = randRange(seed, i, 114, 18, 92);
    const wx = anchors.hit.x + Math.cos(a) * sp * age;
    const wy = anchors.hit.y + Math.sin(a) * sp * age;
    const wz = Math.max(0, anchors.hit.z + vz * age - 300 * age * age);
    const q = projectWorld(project, { x: wx, y: wy, z: wz });
    const u = age / life;
    style(ctx, u < 0.4 ? WHITE : u < 0.7 ? SPARKS[1] : SPARKS[2], 1 - u * u);
    ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
  }
}

/** Expanding ground shock ring + the flash of shrink light at the feet. */
function drawShockRing(ctx, project, t, anchors) {
  const age = t - HIT;
  if (age < 0 || age > 0.46) return;
  const feet = anchors.targetFeet;
  const u = clamp(age / 0.46);
  const r = 4 + 46 * ease.outCubic(u);
  groundRing(ctx, project, feet, { radius: r, color: WHITE, alpha: (1 - u) * 0.9, thickness: 2 });
  groundRing(ctx, project, feet, { radius: r * 0.82, color: ROCK[6], alpha: (1 - u) * 0.55 });
}

/** The dent/cracks the boulder leaves in the floor; it cools from lit rock to soot but survives to the end. */
function drawScar(ctx, project, t, anchors, seed) {
  const age = t - HIT;
  if (age < 0) return;
  const feet = anchors.targetFeet;
  const fade = clamp((DURATION - t) / 0.4);
  const grow = ease.outCubic(clamp(age / 0.12));
  groundDisc(ctx, project, feet, 5 + 8 * grow, {
    step: 1,
    alphaAt: (u) => 0.44 * (1 - u * 0.7) * fade,
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx * 3), Math.round(wy * 3), 81) > 0.62 ? ROCK[2] : SOOT),
  });
  groundRing(ctx, project, feet, { radius: 5 + 7 * grow, color: ROCK[5], alpha: 0.3 * fade });
  groundRing(ctx, project, feet, { radius: 3.6 + 4.4 * grow, color: SOOT, alpha: 0.42 * fade });
  const heat = 1 - smooth(0.05, 0.85, age);
  for (let c = 0; c < 7; c += 1) {
    const base = rand(seed, c, 82) * TAU;
    const len = (6 + rand(seed, c, 83) * 11) * grow;
    let prev = { x: feet.x, y: feet.y, z: 0 };
    for (let s = 1; s <= 4; s += 1) {
      const k = s / 4;
      const a = base + rand(seed, c * 9 + s, 84) * 0.7 - 0.35;
      const wp = { x: feet.x + Math.cos(a) * len * k, y: feet.y + Math.sin(a) * len * k, z: 0 };
      worldLine(ctx, project, prev, wp, c % 3 === 0 ? ROCK[4] : ROCK[2], 0.55 * fade);
      if (heat > 0.2) worldPx(ctx, project, wp, ROCK[6], 0.55 * heat * fade);
      prev = wp;
    }
  }
}

const DUST_RINGS = Object.freeze([
  { t0: 0.01, dur: 0.55, r1: 44, bandW: 6, k0: 0.85 },
  { t0: 0.12, dur: 0.95, r1: 34, bandW: 8, k0: 0.72 },
]);

/** A soft dust annulus hugging the floor (the oblique projection squashes the world circle for free). */
function drawFloorBand(ctx, project, center, radius, width, alpha, seed, salt) {
  if (alpha <= 0.02 || radius < 1) return;
  const outer = radius + width * 1.4;
  groundDisc(ctx, project, center, outer, {
    step: 2,
    z: 0.2,
    alphaAt(u) {
      const d = u * outer;
      const band = Math.exp(-Math.pow((d - radius) / width, 2));
      return clamp(band * alpha * 0.72 + (d < radius ? alpha * 0.1 : 0));
    },
    colorAt(u, wx, wy) {
      const d = u * outer;
      const n = rand(seed, Math.round(wx), Math.round(wy), salt);
      if (d < radius * 0.8) return n > 0.5 ? ROCK[2] : ROCK[1];
      return n > 0.94 ? DUST_LIGHT : n > 0.45 ? DUST : ROCK[3];
    },
  });
}

function drawDustWaveGround(ctx, project, t, anchors, seed) {
  const u = t - HIT;
  if (u < 0) return;
  const feet = anchors.targetFeet;
  const life = clamp((DURATION - t) / 0.45);
  DUST_RINGS.forEach((ring, ri) => {
    const g = (u - ring.t0) / ring.dur;
    if (g <= 0 || g >= 1) return;
    const r = 5 + ring.r1 * ease.outCubic(g);
    const k = ring.k0 * Math.pow(1 - g, 1.2) * Math.min(1, g / 0.05) * Math.min(1, 0.25 + life);
    drawFloorBand(ctx, project, feet, r, ring.bandW * (1 + g * 0.7), k * 0.92, seed, 91 + ri * 10);
    if (ri === 0 && g < 0.8) {
      const a = Math.pow(1 - g / 0.8, 1.2) * 0.55 * Math.min(1, 0.25 + life);
      groundRing(ctx, project, feet, { radius: r + 2, color: DUST_LIGHT, alpha: a });
      groundRing(ctx, project, feet, { radius: r + 1, color: DUST, alpha: a * 0.7 });
    }
  });
}

/** Airborne dust: puffs riding the rings out, plus a low cloud climbing off the break. */
function drawDustAir(ctx, project, t, anchors, seed) {
  const u = t - HIT;
  if (u < 0) return;
  const feet = anchors.targetFeet;
  const hit = anchors.hit;
  const life = clamp((DURATION - t) / 0.45);
  DUST_RINGS.forEach((ring, ri) => {
    const g = (u - ring.t0) / ring.dur;
    if (g <= 0 || g >= 1) return;
    const r = 5 + ring.r1 * ease.outCubic(g);
    const n = ri === 0 ? 34 : 26;
    for (let i = 0; i < n; i += 1) {
      const salt = 100 + ri * 60;
      const a = ri * 0.4 + (i / n) * TAU + randRange(seed, i, salt, -0.12, 0.12);
      const rr = r * randRange(seed, i, salt + 1, 0.86, 1.16);
      const billow = randRange(seed, i, salt + 2, 0.4, 1.15);
      const z = 1 + billow * (2.5 + 9 * g) + randRange(seed, i, salt + 3, 0, 2.5);
      const size = (ri === 0 ? 2.6 : 3.4) * (1 + 0.55 * g) * randRange(seed, i, salt + 4, 0.65, 1.25);
      const alpha = ring.k0 * Math.pow(1 - g, 1.05) * Math.min(1, g / 0.08) * Math.min(1, 0.25 + life) * randRange(seed, i, salt + 6, 0.55, 1);
      drawPuff(
        ctx,
        project,
        { x: feet.x + Math.cos(a) * rr, y: feet.y + Math.sin(a) * rr, z },
        size,
        alpha,
        rand(seed, i, salt + 5) > 0.42 ? DUST : DUST2,
        DUST_LIGHT,
      );
    }
  });
  // dust kicked up off the chest break, rising and cooling
  for (let i = 0; i < 14; i += 1) {
    const t0 = 0.02 + rand(seed, i, 140) * 0.12;
    const age = u - t0;
    if (age < 0) continue;
    const l = randRange(seed, i, 141, 0.6, 1.05);
    if (age > l) continue;
    const k = (1 - age / l) * Math.min(1, 0.25 + life);
    const wp = {
      x: hit.x + randRange(seed, i, 142, -7, 7) + Math.sin(age * 3 + i) * 1.5,
      y: hit.y + randRange(seed, i, 143, -5, 5),
      z: 1.5 + ease.outCubic(age / 0.7) * randRange(seed, i, 144, 10, 26),
    };
    drawPuff(ctx, project, wp, randRange(seed, i, 145, 3, 5.6) * (1 + age * 0.6), k * 0.6, DUST, DUST_LIGHT);
  }
}

function drawGrit(ctx, project, t, specs) {
  const fade = tailFade(t);
  for (const spec of specs) {
    if (t < spec.spawnT) continue;
    const pos = spec.groundAt(t);
    const z = spec.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z });
    const k = z > 0.3 ? 1 : 0.45;
    style(ctx, spec.color, k * fade);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    if (z > 2) {
      style(ctx, ROCK[6], 0.3 * fade);
      ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) + 1, 1, 1);
    }
  }
}

function drawChunk(ctx, project, t, spec, seed) {
  if (t < spec.spawnT) return;
  const fade = tailFade(t);
  const pos = spec.groundAt(t);
  const z = spec.zAt(t);
  const p = projectWorld(project, { x: pos.x, y: pos.y, z });
  const X = Math.round(p.x);
  const Y = Math.round(p.y);
  const groundPx = projectWorld(project, { x: pos.x, y: pos.y, z: 0 });
  if (z > 0.6) {
    // airborne: ground shadow + the tumbling stone
    ellipseFill(ctx, groundPx.x, groundPx.y, Math.max(1, spec.size * 0.9), Math.max(1, spec.size * 0.42), SOOT, 0.28 * fade);
    const spin = spec.spin + spec.spinV * (t - spec.spawnT);
    for (const [ox, oy, color] of rockPixels(spec.size, spin, seed, 300 + spec.i)) {
      style(ctx, color, fade);
      ctx.fillRect(X + ox, Y + oy, 1, 1);
    }
  } else {
    // resting: a small flattened stone with a lit top facet
    style(ctx, SOOT, 0.7 * fade);
    ctx.fillRect(X - spec.size, Y - 1, spec.size * 2 + 1, 2);
    style(ctx, spec.color, fade);
    ctx.fillRect(X - spec.size + 1, Y - 2, spec.size * 2 - 1, 1);
    if (spec.glint) {
      style(ctx, ROCK[6], 0.8 * fade);
      ctx.fillRect(X, Y - 2, 1, 1);
    }
  }
  // landing puff: dust pops where the chunk hits
  if (t >= spec.landT && t < spec.landT + 0.3) {
    const age = t - spec.landT;
    const k = (1 - age / 0.3) * fade;
    drawPuff(ctx, project, { x: pos.x, y: pos.y, z: 0.8 + age * 3 }, 2 + age * 6, 0.42 * k, DUST);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {Array} oblique draw items
 */
export function frameAt(t, options = {}) {
  // Negative time clamps to the first frame; the one-shot is empty from its duration on.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const anchors = castAnchors(resolveAnchor, facing);
  const hitGround = { x: anchors.hit.x, y: anchors.hit.y };
  const feetGround = { x: anchors.targetFeet.x, y: anchors.targetFeet.y };
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  if (time < LOOSE) {
    const feet = queryAnchor(resolveAnchor, "caster", "feet", time, facing);
    items.push({
      id: "boulder-windup-dust",
      layer: "ground",
      groundPoint: { x: feet.x, y: feet.y },
      draw(ctx, project) {
        const k = seg(time, 0, LOOSE);
        groundDisc(ctx, project, { x: feet.x, y: feet.y }, 3 + 4 * k, {
          step: 1,
          alphaAt: (u) => 0.24 * k * (1 - u),
          colorAt: () => SOOT,
        });
      },
    });
  }
  if (time >= LOOSE && time < HIT) {
    const f = flightAt(anchors, time);
    items.push({
      id: "boulder-flight-shadow",
      layer: "ground",
      groundPoint: { x: f.ground.x, y: f.ground.y },
      capture: "caster.hand@0.06 -> target.hit@0.479",
      draw(ctx, project) {
        drawFlightGround(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT) {
    const age = time - HIT;
    if (age < 0.46) {
      items.push({
        id: "boulder-shock-ring",
        layer: "ground",
        groundPoint: { x: feetGround.x, y: feetGround.y },
        capture: "target.feet@0.479",
        draw(ctx, project) {
          drawShockRing(ctx, project, time, anchors);
        },
      });
    }
    items.push({
      id: "boulder-scar",
      layer: "ground",
      groundPoint: { x: feetGround.x, y: feetGround.y },
      capture: "target.feet@0.479",
      draw(ctx, project) {
        drawScar(ctx, project, time, anchors, seed);
      },
    });
    if (age < 1.4) {
      items.push({
        id: "boulder-dust-wave",
        layer: "ground",
        groundPoint: { x: feetGround.x, y: feetGround.y },
        draw(ctx, project) {
          drawDustWaveGround(ctx, project, time, anchors, seed);
        },
      });
    }
  }

  // ---- world layer ------------------------------------------------------------------------------
  if (time < LOOSE) {
    const hand = holdHand(resolveAnchor, time, facing);
    items.push({
      id: "boulder-grip",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      actor: "caster",
      relativeOrder: 1, // the stone is in front of the throwing hand
      draw(ctx, project) {
        drawWindup(ctx, project, time, hand, seed);
      },
    });
  }
  if (time >= LOOSE && time < HIT) {
    const f = flightAt(anchors, time);
    items.push({
      id: "boulder-flight",
      layer: "world",
      groundPoint: { x: f.ground.x, y: f.ground.y },
      capture: "caster.hand@0.06 -> target.hit@0.479",
      draw(ctx, project) {
        drawFlightBody(ctx, project, time, anchors, seed);
      },
    });
  }
  if (time >= HIT) {
    const age = time - HIT;
    if (age < 0.1) {
      items.push({
        id: "boulder-impact-flash",
        layer: "world",
        groundPoint: { x: hitGround.x, y: hitGround.y },
        hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
        actor: "target",
        relativeOrder: 1,
        capture: "target.hit@0.479",
        draw(ctx, project) {
          drawImpactFlash(ctx, project, time, anchors, seed);
        },
      });
    }
    if (age < 0.62) {
      items.push({
        id: "boulder-hit-sparks",
        layer: "world",
        groundPoint: { x: hitGround.x, y: hitGround.y },
        hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
        draw(ctx, project) {
          drawHitSparks(ctx, project, time, anchors, seed);
        },
      });
    }
    if (age < 1.4) {
      items.push({
        id: "boulder-dust-air",
        layer: "world",
        groundPoint: { x: feetGround.x, y: feetGround.y },
        draw(ctx, project) {
          drawDustAir(ctx, project, time, anchors, seed);
        },
      });
    }
    if (age < 0.95) {
      const grit = gritOf(resolveAnchor, facing, seed);
      items.push({
        id: "boulder-grit",
        layer: "world",
        groundPoint: { x: hitGround.x, y: hitGround.y },
        draw(ctx, project) {
          drawGrit(ctx, project, time, grit);
        },
      });
    }
    const chunks = chunksOf(resolveAnchor, facing, seed);
    for (const spec of chunks) {
      if (time < spec.spawnT) continue;
      const pos = spec.groundAt(time);
      items.push({
        id: `boulder-chunk-${spec.i}`,
        layer: "world",
        groundPoint: { x: pos.x, y: pos.y },
        draw(ctx, project) {
          drawChunk(ctx, project, time, spec, seed);
        },
      });
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx boulder, MIT) for the horizontal reference canvas. */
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
    looseT: LOOSE,
    fly: FLY,
    hitT: HIT,
    duration: DURATION,
    arc: ARC,
    radius: RAD,
    stagger: STAGGER,
    /** Upstream ballistic constants the fixed hit beat is derived from. */
    upstream: UP,
    debrisGravity: G,
  }),
  castAnchors,
  holdHand,
  flightAt,
  screenHeading,
  phaseAt,
  stateAt,
  ballistic,
  chunksOf,
  gritOf,
  rockPixels,
  targetMoveAt,
  /** The fixed-time hit capture only (chest + feet), for hit-alignment acceptance hooks. */
  hitCapture(resolveAnchor, facing = EAST) {
    const f = normalizeFacing(facing);
    return {
      hit: queryAnchor(resolveAnchor, "target", "hit", HIT, f),
      targetFeet: queryAnchor(resolveAnchor, "target", "feet", HIT, f),
      launch: queryAnchor(resolveAnchor, "caster", "hand", LOOSE, f),
    };
  },
  /** Foot positions over time (target stagger for assertions). */
  positions(t, facing = EAST) {
    return { caster: { ...CASTER_BASE, z: 0 }, target: targetMoveAt(t), facing: normalizeFacing(facing) };
  },
  /** Debris telemetry for one facing: rest times / peaks, so tests can assert z never dips under the floor. */
  debrisTelemetry(resolveAnchor, facing = EAST, seed = defaultSeed) {
    const chunks = chunksOf(resolveAnchor, facing, seed);
    const grit = gritOf(resolveAnchor, facing, seed);
    return {
      chunks: chunks.map((spec) => ({ i: spec.i, landT: spec.landT, restT: spec.restT, peakZ: spec.peakZ, rest: spec.rest })),
      grit: grit.map((spec) => ({ i: spec.i, landT: spec.landT, restT: spec.restT, rest: spec.rest })),
      maxPeakZ: Math.max(...chunks.map((spec) => spec.peakZ)),
    };
  },
});