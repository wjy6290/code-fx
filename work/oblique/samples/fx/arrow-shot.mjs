// Sample — Pixelfx moves/arrow-shot, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/moves/arrow-shot.js` at 5294518c (MIT; vendored copy in
// ../vendor/pixelfx/, provenance there). Original beats kept: the archer raises the bow and draws to the cheek
// (0.08-0.56 s), looses at LOOSE = 0.56 s, the arrow crosses the floor in 0.24 s and thuds home at HIT = 0.80 s,
// then the scene settles down to 1.9 s; the hit is the upstream `impacts/hit-spark` cross flare with a cone of
// sparks and hot chips.
//
// Oblique rebuild:
//   * the bow/string/arrow are drawn around the *current* caster hand anchor while aiming, so they track the
//     caster and rotate with the selected ground facing;
//   * the loose hand, the target's hit point and the target's feet are captured by querying the scene once at the
//     fixed LOOSE / HIT times, then frozen: jumping straight to any t rebuilds the identical flight, and a caster
//     that walks after the shot cannot bend the arrow;
//   * the arrow is a world-line entity with a real height arc; its sprite (broadhead, shaft, fluttering
//     fletching) is a camera-facing pixel sprite rotated to the projected flight direction, while its shadow,
//     the aim guide and the impact dust live on the ground plane;
//   * the hit flare is the upstream cross-ray recipe (long ray along the blow, stub behind, two cross arms,
//     white diamond core) followed by a spark cone and tumbling chips; the ground keeps a dust ring + settling
//     dust so the sample still paints at duration - 1e-3 s.

import { PALETTES, TAU, clamp, ease, fitPalette, lerp, rand, randRange, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import {
  beamPx,
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  orientedSprite,
  pixel,
  projectWorld,
  sparkle,
  style,
  worldPx,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/moves/arrow-shot.js";

export const id = "arrow-shot";
export const name = "弓箭射击";
export const referenceEffectId = "pixelfx:moves/arrow-shot";
export const duration = 1.9; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 1;
export const description =
  "起手拉弓（弓弦/搭箭跟随当前手部）→ 0.56s 松弦 → 0.24s 箭矢带高度弧飞向受击点 → 0.80s 命中：沿打击方向的十字火花 + 火花锥与热屑，目标脚下尘土环；余波沉降到 1.9s。";

export const keyframes = Object.freeze([
  { t: 0.1, label: "举弓" },
  { t: 0.34, label: "拉满弓" },
  { t: 0.56, label: "松弦（取手部挂点）" },
  { t: 0.68, label: "飞行中段" },
  { t: 0.8, label: "命中（受击点）" },
  { t: 1.1, label: "火花/热屑收束" },
  { t: 1.62, label: "尘土落定" },
]);

// ---- upstream cue timing (s) ---------------------------------------------------------------------
const CHARGE_START = 0.08;
const LOOSE = 0.56; // arrow-shot.js: LOOSE
const FLY = 0.24; // arrow-shot.js: FLY
const HIT = LOOSE + FLY; // 0.80
const HIT_STOP = 0.07; // upstream hits[].stop (used for the impact freeze feel)
const DURATION = 1.9;
const ARC = 2.4; // extra world-z of the flight arc (upstream flies level; a readable small arc in oblique)
const TRAIL_STEP = 0.02; // fixed world-time emission interval for the motion streaks

const RAMP = fitPalette(PALETTES.fire, 8);
const STEEL = Object.freeze(["#2e3648", "#5a6680", "#9aa6ba", "#dfe7f2"]);
const WOOD = Object.freeze(["#3a2414", "#6e4422", "#a8723c", "#d8a868"]);
const FLETCH = Object.freeze(["#7a1f2c", "#b8323c", "#e8e2d6", "#ffffff"]);
const WHITE = "#ffffff";
const INK = "#16131c";

const EAST = Object.freeze({ x: 1, y: 0 });
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot (BATCH1 contract section 5)
const TARGET_WORLD = Object.freeze({ x: 82, y: -30 }); // built-in scene target foot

const rightOf = (facing) => ({ x: -facing.y, y: facing.x });
const normalize = (facing) => {
  const x = Number(facing?.x ?? 1);
  const y = Number(facing?.y ?? 0);
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
};

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) -----------------------
function fallbackFeet(actor, facing) {
  const f = normalize(facing);
  if (actor === "target") return { ...TARGET_WORLD, z: 0 };
  return { ...START, z: 0 };
}
function fallbackAnchor(actor, hook, facing) {
  const f = normalize(facing);
  const right = rightOf(f);
  if (actor === "target") {
    const feet = fallbackFeet("target", f);
    // the target faces the caster: its hit point sits toward the caster.
    if (hook === "feet") return feet;
    return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: 13.2 };
  }
  const feet = fallbackFeet("caster", f);
  if (hook === "feet") return feet;
  if (hook === "hand") {
    return { x: feet.x + f.x * 5.6 + right.x * 2.4, y: feet.y + f.y * 5.6 + right.y * 2.4, z: 16.2 };
  }
  return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: 13.2 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, facing));

// ---- fixed-time capture -------------------------------------------------------------------------
/**
 * Everything the shot commits to, queried once at the upstream fixed times: the loose hand (0.56 s), the
 * target's hit point (0.80 s) and the target's feet (0.80 s, for the impact dust and the aim marker).
 */
export function castAnchors(resolveAnchor, facing = EAST) {
  const f = normalize(facing);
  return Object.freeze({
    loose: Object.freeze(queryAnchor(resolveAnchor, "caster", "hand", LOOSE, f)),
    looseFeet: Object.freeze(queryAnchor(resolveAnchor, "caster", "feet", LOOSE, f)),
    hit: Object.freeze(queryAnchor(resolveAnchor, "target", "hit", HIT, f)),
    targetFeet: Object.freeze(queryAnchor(resolveAnchor, "target", "feet", HIT, f)),
  });
}

/** The hand used by the draw at the *current* time (tracks the caster; not the committed loose hand). */
export function drawHand(resolveAnchor, t, facing = EAST) {
  return queryAnchor(resolveAnchor, "caster", "hand", t, normalize(facing));
}

/** Arrow world position during the flight (world space), or null outside [LOOSE, HIT]. */
export function flightAt(anchors, t) {
  if (t < LOOSE || t > HIT) return null;
  const p = seg(t, LOOSE, HIT);
  const world = {
    x: lerp(anchors.loose.x, anchors.hit.x, p),
    y: lerp(anchors.loose.y, anchors.hit.y, p),
    z: lerp(anchors.loose.z, anchors.hit.z, p) + ARC * Math.sin(Math.PI * p),
  };
  return { p, world, ground: { x: world.x, y: world.y }, arc: world.z - lerp(anchors.loose.z, anchors.hit.z, p) };
}

/** Screen-space heading of the flight at t (camera-facing sprite must face the projected direction). */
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
  if (t < 0) return "idle";
  if (t < CHARGE_START) return "idle";
  if (t < LOOSE) return "draw";
  if (t < HIT) return "flight";
  if (t < HIT + HIT_STOP + 0.06) return "impact";
  if (t < 1.3) return "sparks";
  if (t < DURATION) return "settle";
  return "done";
}

/** Test/telemetry state: committed anchors, the drawing hand, the arrow and the stage at t. */
export function stateAt({ resolveAnchor, t, facing = EAST } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const anchors = castAnchors(resolveAnchor, facing);
  return {
    t: time,
    phase: phaseAt(time),
    anchors,
    hand: drawHand(resolveAnchor, time, facing),
    arrow: flightAt(anchors, time),
  };
}

// ---- drawing helpers ----------------------------------------------------------------------------

/** Dotted world-space line on the ground plane (aim guide). */
function dottedGroundLine(ctx, project, a, b, color, alpha, step = 3.2) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.floor(len / step));
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const p = project({ x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), z: 0 });
    style(ctx, color, alpha * (0.5 + 0.5 * (1 - u)));
    pixel(ctx, p.x, p.y);
  }
}

/** Arrow sprite pixels: nose at local +x, tail along -x. The fletching pose flutters with the 30 fps frame. */
function arrowSprite(t, seed) {
  const pose = Math.floor(rand(seed, Math.floor(t * 30), 21) * 3);
  const pixels = [];
  // shaft (wood, lit top line)
  for (let x = -17; x <= -3; x++) pixels.push([x, 0, x % 6 === 0 ? WOOD[3] : WOOD[1]]);
  // fletching: three staggered triangles, the pose flutters frame to frame
  for (let i = 0; i < 7; i++) {
    const spread = i - 3;
    const lift = pose === 0 ? i % 2 : pose === 1 ? (i + 1) % 2 : i % 3 === 0 ? 1 : 0;
    if (Math.abs(spread) > 2) continue;
    pixels.push([-17 + i * 0.6, -1 - Math.round(Math.abs(spread) * 0.5) - lift, FLETCH[1]]);
    pixels.push([-17 + i * 0.6, 1 + Math.round(Math.abs(spread) * 0.5) + lift, FLETCH[0]]);
  }
  pixels.push([-18, -1, FLETCH[2]]);
  pixels.push([-18, 1, FLETCH[2]]);
  // binding
  for (let y = -1; y <= 1; y++) pixels.push([-6, y, WOOD[0]]);
  // broadhead: steel bevels with a white point
  pixels.push([-2, -1, STEEL[2]], [-2, 1, STEEL[1]], [-1, -1, STEEL[3]], [-1, 0, STEEL[2]], [-1, 1, STEEL[1]]);
  pixels.push([0, -1, STEEL[2]], [0, 0, STEEL[3]], [0, 1, STEEL[2]], [1, 0, WHITE]);
  return pixels;
}

/** Camera-facing pencil of air streaks behind the arrow head (design-space, rotated with the sprite). */
function drawAirStreaks(ctx, x, y, angle, t, seed, alpha) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const fr = Math.floor(t * 30);
  for (let i = 0; i < 4; i++) {
    if (rand(seed, fr, 40 + i) > 0.6) continue;
    const len = randRange(seed, i, 41, 5, 13);
    const off = randRange(seed, i, 42, -3.4, 3.4);
    const x0 = x - cos * 14 - sin * off;
    const y0 = y - sin * 14 + cos * off;
    linePx(ctx, x0, y0, x0 - cos * len, y0 - sin * len, "#b8c8e8", alpha * 0.5);
  }
}

/** The upstream hit-spark cross: long ray along the blow, stub behind, two cross arms, white diamond core. */
function drawHitCross(ctx, x, y, aim, t, seed, alpha) {
  const fr = Math.floor(t * 30);
  const tilt = rand(seed, 1, 7) * 0.16 - 0.08;
  const rays = [
    { a: aim + tilt, L: 33 + rand(seed, 2, 7) * 4, w: 2.2 },
    { a: aim + Math.PI + tilt, L: 8 + rand(seed, 3, 7) * 2, w: 2.2 },
    { a: aim - Math.PI / 2 + tilt, L: 15 + rand(seed, 4, 7) * 3, w: 2.6 },
    { a: aim + Math.PI / 2 + tilt, L: 10 + rand(seed, 5, 7) * 2, w: 2.3 },
    { a: aim - Math.PI / 4 + tilt, L: 5 + rand(seed, 6, 7) * 2, w: 1 },
  ];
  const grow = fr < 1 ? 1 : fr < 2 ? 1.2 : 1.3;
  const thin = fr < 1 ? 1 : fr < 2 ? 0.55 : 0.6;
  const from = fr < 2 ? 0 : 0.4;
  for (const ray of rays) {
    const c = Math.cos(ray.a);
    const s = Math.sin(ray.a);
    for (let d = from * ray.L * grow; d <= ray.L * grow; d += 0.5) {
      const u = d / (ray.L * grow);
      const hw = ray.w * thin * Math.pow(1 - u, 1.6);
      const col = u < 0.3 ? WHITE : u < 0.62 ? RAMP[6] : u < 0.88 ? RAMP[4] : RAMP[3];
      linePx(ctx, x + c * d, y + s * d, x + c * d, y + s * d, col, alpha);
      if (hw > 0.45) {
        for (let o = 0.5; o <= hw; o += 0.5) {
          for (const e of [-o, o]) {
            style(ctx, u < 0.3 && o < 1 ? RAMP[6] : RAMP[4], alpha);
            ctx.fillRect(Math.round(x + c * d - s * e), Math.round(y + s * d + c * e), 1, 1);
          }
        }
      }
    }
  }
  const r = fr < 1 ? 4 : fr < 2 ? 3 : 2;
  for (let dy = -r - 1; dy <= r + 1; dy++) {
    for (let dx = -r - 1; dx <= r + 1; dx++) {
      const m = Math.abs(dx) + Math.abs(dy);
      if (m <= r) style(ctx, WHITE, alpha), ctx.fillRect(Math.round(x) + dx, Math.round(y) + dy, 1, 1);
      else if (m === r + 1) style(ctx, RAMP[4], alpha), ctx.fillRect(Math.round(x) + dx, Math.round(y) + dy, 1, 1);
    }
  }
}

/** Cone of sparks + hot chips sprayed along the blow (screen-space ballistics from the projected hit point). */
function drawImpactSparks(ctx, x, y, aim, age, seed) {
  // sparks
  for (let i = 0; i < 9; i++) {
    const life = randRange(seed, i, 61, 0.25, 0.45);
    if (age > life) continue;
    const a = aim + randRange(seed, i, 62, -0.6, 0.6) - 0.15;
    const v = randRange(seed, i, 63, 170, 360);
    const px = x + Math.cos(a) * v * age;
    const py = y + Math.sin(a) * v * age - 40 * age + 150 * age * age;
    const u = age / life;
    style(ctx, u < 0.4 ? WHITE : u < 0.7 ? RAMP[6] : RAMP[4], 1 - u);
    ctx.fillRect(Math.round(px), Math.round(py), 1, 1);
  }
  // hot chips: slower, heavier, tumble down
  for (let i = 0; i < 6; i++) {
    const life = randRange(seed, i, 71, 0.3, 0.5);
    if (age > life) continue;
    const a = aim + randRange(seed, i, 72, -1.1, 0.5) - 0.3;
    const v = randRange(seed, i, 73, 70, 170);
    const px = x + Math.cos(a) * v * age;
    const py = y + Math.sin(a) * v * age - randRange(seed, i, 74, 30, 80) * age + 320 * age * age;
    const u = age / life;
    style(ctx, u < 0.5 ? RAMP[5] : RAMP[3], 1 - u * 0.8);
    ctx.fillRect(Math.round(px), Math.round(py), 1, 1);
  }
}

/** Upstream "straw": a few pale flecks knocked off the target, thrown along the blow. */
function drawStrawFlecks(ctx, x, y, aim, age, seed) {
  for (let i = 0; i < 14; i++) {
    const life = randRange(seed, i, 81, 0.35, 0.7);
    if (age > life) continue;
    const a = aim + randRange(seed, i, 82, -0.9, 0.9);
    const v = randRange(seed, i, 83, 30, 110);
    const u = age / life;
    const px = x + Math.cos(a) * v * age;
    const py = y + Math.sin(a) * v * age + 260 * age * age;
    style(ctx, u < 0.5 ? "#e8e2d6" : "#a8916a", (1 - u) * 0.9);
    ctx.fillRect(Math.round(px), Math.round(py), 1, 1);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalize(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const f = facing;
  const right = rightOf(f);
  const anchors = castAnchors(resolveAnchor, f);
  const phase = phaseAt(time);
  const items = [];

  const feetNow = () => queryAnchor(resolveAnchor, "caster", "feet", time, f);
  const targetFeetNow = () => queryAnchor(resolveAnchor, "target", "feet", time, f);
  const handNow = () => drawHand(resolveAnchor, time, f);

  // ---- ground layer -----------------------------------------------------------------------------
  if (time >= CHARGE_START && time < HIT) {
    // aim guide: dotted line on the floor from the caster's feet to the target's feet, plus the target marker.
    const from = anchors.looseFeet;
    const to = anchors.targetFeet;
    items.push({
      id: "arrow-aim-guide",
      layer: "ground",
      groundPoint: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
      capture: "caster.feet@LOOSE + target.feet@HIT",
      draw(ctx, project) {
        const k = time < LOOSE ? smooth(CHARGE_START, CHARGE_START + 0.16, time) : 1 - smooth(LOOSE, LOOSE + 0.3, time);
        if (k <= 0.02) return;
        dottedGroundLine(ctx, project, from, to, RAMP[5], 0.5 * k);
        // target marker: a pulsing ground ring under the target
        const pulse = 0.5 + 0.5 * Math.sin(time * 16);
        groundRing(ctx, project, to, { radius: 9 + 2.5 * pulse, color: RAMP[3], alpha: 0.55 * k });
        groundRing(ctx, project, to, { radius: 5 + 1.5 * pulse, color: RAMP[4], alpha: 0.35 * k });
      },
    });
  }
  if (time >= LOOSE && time < HIT) {
    const flight = flightAt(anchors, time);
    items.push({
      id: "arrow-shadow",
      layer: "ground",
      groundPoint: flight.ground,
      capture: "flight",
      draw(ctx, project) {
        const z = flight.world.z;
        const shrink = clamp(1 - z / 120, 0.4, 1);
        groundDisc(ctx, project, flight.ground, 2.6 + 3.4 * shrink, {
          step: 1,
          alphaAt: (u) => 0.34 * (1 - u * 0.6),
          colorAt: () => INK,
        });
        groundDisc(ctx, project, flight.ground, 6 + 4 * shrink, {
          step: 2,
          alphaAt: (u) => 0.08 * (1 - u),
          colorAt: () => RAMP[2],
        });
      },
    });
  }
  if (time >= HIT) {
    // impact dust ring on the target's feet + a little skid of dust toward the caster (blow direction).
    items.push({
      id: "arrow-impact-dust",
      layer: "ground",
      groundPoint: anchors.targetFeet,
      capture: "target.feet@HIT",
      draw(ctx, project) {
        const age = time - HIT;
        const fade = 1 - smooth(0.9, 1.7, age);
        if (fade <= 0.02) return;
        const grow = ease.outCubic(clamp(age / 0.18));
        const drift = { x: -f.x, y: -f.y };
        const c = { x: anchors.targetFeet.x + drift.x * 6 * grow, y: anchors.targetFeet.y + drift.y * 6 * grow };
        groundDisc(ctx, project, c, 4 + 12 * grow, {
          step: 2,
          alphaAt: (u) => (0.24 + 0.16 * (1 - u)) * fade * (1 - smooth(0.5, 0.9, u)),
          colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 91) > 0.55 ? "#5a4a3c" : "#8a7660"),
        });
        groundRing(ctx, project, anchors.targetFeet, { radius: 4 + 16 * grow, color: RAMP[3], alpha: 0.35 * fade });
      },
    });
    // settling dust/motes that keep the sample painted right up to the end of the one-shot.
    items.push({
      id: "arrow-settle",
      layer: "ground",
      groundPoint: anchors.targetFeet,
      capture: "target.feet@HIT",
      draw(ctx, project) {
        const age = time - HIT;
        for (let i = 0; i < 8; i++) {
          const life = randRange(seed, i, 101, 0.6, 1.05);
          const t0 = rand(seed, i, 102) * 0.35;
          const a = age - t0;
          if (a <= 0 || a > life) continue;
          const u = a / life;
          const wx = anchors.targetFeet.x + randRange(seed, i, 103, -9, 9) + driftX(seed, i) * a;
          const wy = anchors.targetFeet.y + randRange(seed, i, 104, -6, 6) + driftY(seed, i) * a;
          const wz = 1 + a * randRange(seed, i, 105, 4, 12);
          const p = projectWorld(project, { x: wx, y: wy, z: wz });
          style(ctx, u < 0.4 ? "#6b5c4c" : "#3e352c", (1 - u) * 0.4);
          pixel(ctx, p.x, p.y);
        }
      },
    });
  }

  // ---- world layer ------------------------------------------------------------------------------
  // the bow is drawn around the current hand while aiming (idle keeps a faint resting glint)
  if (time < LOOSE) {
    const hand = handNow();
    items.push({
      id: "arrow-bow",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      actor: "caster",
      relativeOrder: 1,
      capture: "caster.hand@current",
      draw(ctx, project) {
        const p = projectWorld(project, hand);
        const ahead = projectWorld(project, { x: hand.x + f.x, y: hand.y + f.y, z: hand.z });
        const angle = Math.atan2(ahead.y - p.y, ahead.x - p.x);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const drawK = seg(time, CHARGE_START, 0.36);
        const grip = { x: p.x, y: p.y };
        // limbs: perpendicular to the aim, curving forward (a shallow bow arc).
        const limbs = [-1, 1];
        for (const side of limbs) {
          const tipX = grip.x - cos * 1.6 - sin * 11 * side;
          const tipY = grip.y - sin * 1.6 + cos * 11 * side;
          const midX = grip.x - cos * 3.4 - sin * 5.6 * side;
          const midY = grip.y - sin * 3.4 + cos * 5.6 * side;
          linePx(ctx, grip.x, grip.y, midX, midY, WOOD[2], 1);
          linePx(ctx, midX, midY, tipX, tipY, WOOD[1], 1);
        }
        // string: from both tips back to the nock point (pulled toward the archer as the draw completes)
        const pullBack = 2 + 6.2 * ease.outCubic(drawK) + 0.35 * Math.sin(time * 20);
        const nockX = grip.x - cos * pullBack;
        const nockY = grip.y - sin * pullBack;
        for (const side of limbs) {
          const tipX = grip.x - cos * 1.6 - sin * 11 * side;
          const tipY = grip.y - sin * 1.6 + cos * 11 * side;
          linePx(ctx, tipX, tipY, nockX, nockY, "#d8d2c4", 0.85);
        }
        // nocked arrow along the aim direction
        if (time >= CHARGE_START + 0.04) {
          beamPx(ctx, nockX, nockY, nockX + cos * 12, nockY + sin * 12, 2, WOOD[2], 0.9);
          linePx(ctx, nockX + cos * 12, nockY + sin * 12, nockX + cos * 15, nockY + sin * 15, STEEL[3], 0.95);
          // the fletching near the nock
          linePx(ctx, nockX + cos * 2 - sin * 1.6, nockY + sin * 2 + cos * 1.6, nockX + cos * 4 - sin * 1.6, nockY + sin * 4 + cos * 1.6, FLETCH[1], 0.9);
          linePx(ctx, nockX + cos * 2 + sin * 1.6, nockY + sin * 2 - cos * 1.6, nockX + cos * 4 + sin * 1.6, nockY + sin * 4 - cos * 1.6, FLETCH[1], 0.9);
        }
        // drawn energy: a bright nock glint that grows with the draw
        if (drawK > 0.05) {
          sparkle(ctx, nockX, nockY, 1 + Math.round(2 * drawK), RAMP[6], RAMP[4], 0.35 + 0.4 * drawK);
          glowPx(ctx, nockX, nockY, 5 + 6 * drawK, RAMP[4], 0.16 * drawK);
        }
        if (time < CHARGE_START) {
          // idle: only the resting bow plus a tiny glint on the upper limb
          const tipX = grip.x - cos * 1.6 - sin * 11;
          const tipY = grip.y - sin * 1.6 + cos * 11;
          sparkle(ctx, tipX, tipY, 1, STEEL[3], STEEL[2], 0.4);
        }
      },
    });
  }
  // dotted aim line in the air (hand -> hit point) right before the loose
  if (time >= CHARGE_START + 0.1 && time < LOOSE + 0.04) {
    const hand = handNow();
    items.push({
      id: "arrow-aim-line",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      capture: "caster.hand@current",
      draw(ctx, project) {
        const k = smooth(CHARGE_START + 0.1, 0.3, time) * (1 - smooth(LOOSE - 0.02, LOOSE + 0.04, time));
        if (k <= 0.02) return;
        const a = projectWorld(project, hand);
        const b = projectWorld(project, anchors.hit);
        const n = 26;
        for (let i = 1; i < n; i++) {
          const u = i / n;
          style(ctx, RAMP[5], 0.28 * k * (1 - u * 0.4));
          ctx.fillRect(Math.round(lerp(a.x, b.x, u)), Math.round(lerp(a.y, b.y, u)), 1, 1);
        }
      },
    });
  }
  if (time >= LOOSE && time < HIT) {
    const flight = flightAt(anchors, time);
    items.push({
      id: "arrow-flight",
      layer: "world",
      groundPoint: flight.ground,
      capture: "flight",
      draw(ctx, project) {
        const p = projectWorld(project, flight.world);
        const angle = screenHeading(project, anchors, time) ?? 0;
        // faint speed wake behind the head
        glowPx(ctx, p.x, p.y, 7, RAMP[3], 0.14);
        drawAirStreaks(ctx, p.x, p.y, angle, time, seed, 0.9);
        orientedSprite(ctx, p.x, p.y, angle, arrowSprite(time, seed), 1);
        // leading glint on the broadhead
        const tip = { x: p.x + Math.cos(angle) * 1.5, y: p.y + Math.sin(angle) * 1.5 };
        sparkle(ctx, tip.x, tip.y, 1, WHITE, STEEL[3], 0.5);
      },
    });
    // arrow trail points shed at fixed world times (they stay exactly where they were shed)
    items.push({
      id: "arrow-trail",
      layer: "world",
      groundPoint: { x: flight.ground.x, y: flight.ground.y },
      capture: "flight",
      draw(ctx, project) {
        for (let te = LOOSE; te < time; te += TRAIL_STEP) {
          const age = time - te;
          if (age <= 0 || age > 0.14) continue;
          const tf = flightAt(anchors, te);
          if (!tf) continue;
          const q = projectWorld(project, tf.world);
          const u = age / 0.14;
          style(ctx, u < 0.5 ? "#b8c8e8" : "#6b7a99", (1 - u) * 0.4);
          pixel(ctx, q.x, q.y);
        }
      },
    });
  }
  // the loose snap + bowstring flick in the first frames after the loose
  if (time >= LOOSE && time < LOOSE + 0.12) {
    items.push({
      id: "arrow-loose-flick",
      layer: "world",
      groundPoint: { x: anchors.loose.x, y: anchors.loose.y },
      actor: "caster",
      relativeOrder: 1,
      capture: "caster.hand@LOOSE",
      draw(ctx, project) {
        const age = time - LOOSE;
        const k = 1 - clamp(age / 0.12);
        const p = projectWorld(project, anchors.loose);
        const tgt = projectWorld(project, anchors.hit);
        const angle = Math.atan2(tgt.y - p.y, tgt.x - p.x);
        glowPx(ctx, p.x, p.y, 14, RAMP[4], 0.3 * k);
        for (let i = 0; i < 5; i++) {
          const a = angle + randRange(seed, i, 111, -0.5, 0.5);
          const d = randRange(seed, i, 112, 4, 16) * (1 - k);
          linePx(ctx, p.x + Math.cos(a) * 3, p.y + Math.sin(a) * 3, p.x + Math.cos(a) * (3 + d), p.y + Math.sin(a) * (3 + d), RAMP[5], k * 0.7);
        }
      },
    });
  }
  if (time >= HIT) {
    const age = time - HIT;
    const flash = Math.exp(-age / 0.045);
    if (age < 0.2) {
      items.push({
        id: "arrow-hit-flash",
        layer: "world",
        groundPoint: { x: anchors.hit.x, y: anchors.hit.y },
        actor: "target",
        relativeOrder: 1,
        hitWorld: { x: anchors.hit.x, y: anchors.hit.y, z: anchors.hit.z },
        capture: "target.hit@HIT",
        draw(ctx, project) {
          const p = projectWorld(project, anchors.hit);
          const tgt = projectWorld(project, anchors.hit);
          const launchP = projectWorld(project, anchors.loose);
          const aim = Math.atan2(tgt.y - launchP.y, tgt.x - launchP.x);
          const k = 1 - smooth(0.12, 0.2, age);
          if (k <= 0.02) return;
          drawHitCross(ctx, p.x, p.y, aim, age, seed, k);
          glowPx(ctx, p.x, p.y, 22, RAMP[4], 0.3 * flash);
          glowPx(ctx, p.x, p.y, 7, WHITE, 0.15 * flash);
        },
      });
    }
    if (age < 0.5) {
      items.push({
        id: "arrow-hit-sparks",
        layer: "world",
        groundPoint: { x: anchors.hit.x, y: anchors.hit.y },
        actor: "target",
        relativeOrder: 1,
        capture: "target.hit@HIT",
        draw(ctx, project) {
          const p = projectWorld(project, anchors.hit);
          const launchP = projectWorld(project, anchors.loose);
          const aim = Math.atan2(p.y - launchP.y, p.x - launchP.x);
          drawImpactSparks(ctx, p.x, p.y, aim, age, seed);
          drawStrawFlecks(ctx, p.x, p.y, aim, age, seed);
        },
      });
    }
    // smouldering wisp at the hit that hangs in the air, cooling
    if (age > 0.06 && age < 1.1) {
      items.push({
        id: "arrow-hit-smoke",
        layer: "world",
        groundPoint: { x: anchors.hit.x, y: anchors.hit.y },
        actor: "target",
        relativeOrder: 1,
        capture: "target.hit@HIT",
        draw(ctx, project) {
          const k = (1 - smooth(0.6, 1.1, age)) * smooth(0.06, 0.2, age);
          if (k <= 0.02) return;
          for (let i = 0; i < 5; i++) {
            const a = age - 0.06;
            const u = clamp(a / 0.9);
            const wob = Math.sin(a * 5 + i * 1.7) * 1.6;
            const q = projectWorld(project, { x: anchors.hit.x + wob, y: anchors.hit.y + i * 0.4, z: anchors.hit.z + 2 + a * (16 + i * 3) });
            style(ctx, u < 0.4 ? "#4a3f4a" : "#2a2430", k * (1 - u) * 0.5);
            ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
          }
        },
      });
    }
  }

  return items;
}

function driftX(seed, i) {
  return (rand(seed, i, 106) - 0.5) * 5;
}
function driftY(seed, i) {
  return (rand(seed, i, 107) - 0.5) * 4;
}

/** Side-view original player (vendored pixelfx arrow-shot chain, MIT) for the horizontal reference canvas. */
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
    chargeStart: CHARGE_START,
    loose: LOOSE,
    fly: FLY,
    hit: HIT,
    hitStop: HIT_STOP,
    duration: DURATION,
    arc: ARC,
    trailStep: TRAIL_STEP,
  }),
  castAnchors,
  drawHand,
  flightAt,
  screenHeading,
  phaseAt,
  stateAt,
  /** The three upstream kick-back shoves are not used here, but the fixed hit capture is: expose it for tests. */
  hitCapture(resolveAnchor, facing = EAST) {
    const anchors = castAnchors(resolveAnchor, facing);
    return { t: HIT, sourceActor: "target", sourceHook: "hit", world: anchors.hit, feet: anchors.targetFeet };
  },
  /** The aim-guide / marker beat window (used by the lifecycle assertions). */
  aimWindow: Object.freeze({ start: CHARGE_START, end: HIT + 0.42 }),
});