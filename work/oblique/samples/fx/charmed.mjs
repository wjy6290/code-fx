// Sample — pixelfx status/charmed, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/charmed.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; its shaded, outlined hearts are adapted there from Sprite Fusion's
// heal, MIT). 2.4 s loop, actor 2. Beats kept: a big heart beats over the head and throws a heart-shaped ring with
// every thump (two beats per loop: a strong lub and a softer dub); little hearts float up, some behind the body;
// twinkles pop around the heart. Upstream also pinks the eyes and blushes the cheeks — impossible to read on the
// 20 px tall oblique pawn, so the same "lovestruck" beat is carried by the heart halo instead.
//
// Oblique rebuild:
//   * the big heart sits on a world point above the target's `hit` anchor (queried at loop-local time), so it rides
//     the target's breathing and always floats above the rendered head;
//   * six little hearts orbit the chest on a *tilted world ring* (rx in world x, ry in ground depth, rz in height):
//     the oblique projection squashes it for free, the far half (ground y behind the target) is an actor-relative
//     -1 item drawn before the sprite, the near half a +1 item drawn after it — the split follows each heart's
//     depth, exactly the C4 rule;
//   * the drifting hearts are also split by depth (every third one is behind the body), the floor blush is a
//     world-space ground item, and every icon stays an upright design-canvas glyph;
//   * the loop phase is quantized on a 120 Hz grid before any anchor query, so `frameAt(t)` is strictly periodic
//     across the 2.4 s seam and jump-safe.

import { TAU, clamp, mixHex, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { glowPx, groundDisc, groundRing, pixel, projectWorld, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/charmed.js";

export const id = "charmed";
export const name = "魅惑";
export const referenceEffectId = "pixelfx:status/charmed";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 8;
export const description =
  "贴身魅惑状态：一颗大爱心在头顶搏动，每次心跳（每循环两次）甩出一圈爱心波纹；六颗小爱心沿倾斜光环绕身、按 depth 在前/后层之间切换，另有小爱心从身侧上浮、星光点缀；2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.22, label: "大爱心浮现 / 第一次心跳" },
  { t: 0.6, label: "爱心波纹扩散" },
  { t: 0.95, label: "小爱心上浮" },
  { t: 1.42, label: "第二次心跳（较弱的 dub）" },
  { t: 2.15, label: "星光点缀（回到循环起点）" },
]);

// ---- loop phase grid ------------------------------------------------------------------------------
const DURATION = 2.4;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS);
const BEAT = DURATION / 2; // upstream: two heartbeats per loop
const HEAD_LIFT = 23.5; // world units above the hit anchor: clear above the 20 px tall pawn's head
const ORBIT_LIFT = 3; // the little hearts circle the chest, a touch above the hit anchor
const RX = 10; // orbit radius, world x
const RY = 8.5; // orbit radius, ground depth
const RZ = 2.5; // orbit tilt (near hearts sit a little lower)
const ORBIT_ICONS = 6;
const BIG_SCALE = 5.6; // upstream heart radius, design px

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseTime(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  const frame = Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
  return frame / LOOP_FPS;
}

const mod = (value, span) => ((value % span) + span) % span;

// Fallbacks so frameAt stays drawable when called outside a scene host (tests, preview boot).
const FALLBACK_FEET = Object.freeze({ x: 82, y: -30, z: 0 });
const FALLBACK_HIT = Object.freeze({ x: 82, y: -30, z: 13.2 });

// Fixed oblique camera (BATCH1-CONTRACT §5), only for placing body-attached pixels when no host projection exists.
const PROJECTION = Object.freeze({ originX: 160, originY: 112, depthY: 0.55, heightZ: 0.85 });
const screenOf = (world) => ({
  x: PROJECTION.originX + world.x,
  y: PROJECTION.originY + world.y * PROJECTION.depthY - (world.z ?? 0) * PROJECTION.heightZ,
});

const RAMP = Object.freeze(["#3a0a1e", "#7a1238", "#c4245a", "#f04e86", "#ff8ab0", "#ffc8da", "#ffffff"]);
const HEART5 = Object.freeze([".#.#.", "#####", "#####", ".###.", "..#.."]);
const HEART7 = Object.freeze([".##.##.", "#######", "#######", ".#####.", "..###..", "...#..."]);

/** Upstream heart in unit space: two lobes up, a point down (design-space y grows down). */
export const heartShape = (u, v) =>
  (u + 0.5) ** 2 + (v + 0.32) ** 2 <= 0.55 ** 2 ||
  (u - 0.5) ** 2 + (v + 0.32) ** 2 <= 0.55 ** 2 ||
  (v >= -0.32 && v <= 1 && Math.abs(u) <= 1.04 * Math.pow(1 - (v + 0.32) / 1.32, 0.75));

/** The heartbeat: a strong lub at ph 0.04 and a softer dub at ph 0.26 (upstream thump). */
export function thumpAt(t) {
  const phase = phaseTime(t);
  const ph = mod(phase, BEAT);
  const thump =
    Math.exp(-(((ph - 0.04) / 0.07) ** 2)) + 0.6 * Math.exp(-(((ph - 0.26) / 0.07) ** 2));
  return { phase, beat: Math.floor(phase / BEAT) % 2, ph, thump };
}

/** Big-heart radius at loop-local time (upstream: 5.6 * (1 + 0.24 * thump)). */
export function heartScaleAt(t) {
  return BIG_SCALE * (1 + 0.24 * thumpAt(t).thump);
}

/** The two heart-shaped rings thrown off per heartbeat, with their expansion progress. */
export function ringsAt(t) {
  const { ph } = thumpAt(t);
  const rings = [];
  for (const [t0, strength] of [
    [0.04, 1],
    [0.26, 0.6],
  ]) {
    const u = (ph - t0) / 0.5;
    if (u < 0 || u > 1) continue;
    rings.push({ u, strength, scale: BIG_SCALE * (1.25 + 1.3 * u) });
  }
  return rings;
}

/** The target's visible body pixels at loop-local time, or null on a host without the capability. */
function bodyOf(options, phase) {
  if (typeof options.characterPixels !== "function") return null;
  try {
    const snapshot = options.characterPixels("target", phase);
    return snapshot && Array.isArray(snapshot.pixels) && snapshot.pixels.length ? snapshot : null;
  } catch {
    return null;
  }
}

/** World centre of the big heart / of the little-heart ring, at loop-local time. */
export function anchorsAt(resolveAnchor, t) {
  const phase = phaseTime(t);
  const hit = anchorOf(resolveAnchor, "target", "hit", phase, FALLBACK_HIT);
  const feet = anchorOf(resolveAnchor, "target", "feet", phase, FALLBACK_FEET);
  return {
    phase,
    hit,
    feet,
    big: { x: hit.x, y: hit.y, z: hit.z + HEAD_LIFT },
    orbit: { x: hit.x, y: hit.y, z: hit.z + ORBIT_LIFT },
  };
}

/**
 * The six little hearts at loop-local time. Each carries its tilted-ring world point and the layer sign the depth
 * rule gives it: ground-y in front of the target => +1 (drawn after the sprite), behind => -1 (drawn before it).
 */
export function orbitAt(t, options = {}) {
  const { phase, orbit, hit } = anchorsAt(options.resolveAnchor, t);
  const icons = [];
  for (let i = 0; i < ORBIT_ICONS; i += 1) {
    const theta = TAU * ((phase / DURATION) + i / ORBIT_ICONS);
    const sin = Math.sin(theta);
    icons.push({
      i,
      theta,
      near: sin >= 0,
      depth: 0.5 + 0.5 * sin,
      layer: sin >= 0 ? 1 : -1,
      world: {
        x: orbit.x + Math.cos(theta) * RX,
        y: orbit.y + sin * RY,
        z: orbit.z - sin * RZ,
      },
      centre: { ...hit },
    });
  }
  return { phase, orbit, icons };
}

/** The little hearts drifting up (12 per loop; every third one is behind the body). */
export function driftAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { big, feet } = anchorsAt(options.resolveAnchor, t);
  const foot = screenOf(feet);
  const snapshot = bodyOf(options, phase);
  const centreX = snapshot?.bounds ? Math.round((snapshot.bounds.minX + snapshot.bounds.maxX) / 2) : Math.round(foot.x);
  const bounds = snapshot?.bounds;
  const midY = bounds ? Math.round((bounds.minY + bounds.maxY) / 2) : Math.round(foot.y - 10);
  const hearts = [];
  for (let i = 0; i < 12; i += 1) {
    const t0 = (i / 12) * DURATION;
    const life = 1.3 + rand(seed, i, 4) * 0.6;
    const age = mod(phase - t0, DURATION);
    if (age > life) continue;
    const u = age / life;
    const side = rand(seed, i, 5) < 0.5 ? -1 : 1;
    const around = rand(seed, i, 6) * TAU;
    const bigHeart = rand(seed, i, 7) < 0.3;
    const x = centreX + side * randRange(seed, i, 8, 4, 15) + Math.sin(age * 4 + around) * 2.2;
    const y = midY + randRange(seed, i, 9, -2, 8) - age * randRange(seed, i, 10, 14, 22);
    hearts.push({
      i,
      age,
      life,
      u,
      back: i % 3 === 0,
      layer: i % 3 === 0 ? -1 : 1,
      big: bigHeart,
      x,
      y,
      pop: u > 0.88,
    });
  }
  return { phase, centreX, midY, hearts, big: screenOf(big) };
}

// ---- drawing: the heart glyphs --------------------------------------------------------------------
function drawHeartGlyph(ctx, cx, cy, big, palette, alpha = 1) {
  const rows = big ? HEART7 : HEART5;
  const w = rows[0].length;
  const h = rows.length;
  const X = Math.round(cx);
  const Y = Math.round(cy);
  const filled = (dx, dy) => {
    const row = rows[dy];
    return !!row && row[dx] === "#";
  };
  for (let dy = 0; dy < h; dy += 1) {
    for (let dx = 0; dx < w; dx += 1) {
      if (!filled(dx, dy)) continue;
      const edge = !filled(dx - 1, dy) || !filled(dx + 1, dy) || !filled(dx, dy - 1) || !filled(dx, dy + 1);
      const color = edge ? palette[0] : dy <= 1 ? palette[3] : dy < h - 2 ? palette[2] : palette[1];
      px(ctx, X + dx - Math.floor(w / 2), Y + dy - Math.floor(h / 2), color, alpha);
    }
  }
}

/** A big shaded heart from the upstream unit-space shape. */
function drawBigHeart(ctx, cx, cy, scale, palette, alpha = 1) {
  const ext = Math.ceil(scale * 1.2) + 1;
  const X = Math.round(cx);
  const Y = Math.round(cy);
  const inside = (dx, dy) => heartShape((dx + 0.5) / scale, (dy + 0.5) / scale);
  for (let dy = -ext; dy <= ext; dy += 1) {
    for (let dx = -ext; dx <= ext; dx += 1) {
      if (!inside(dx, dy)) continue;
      const edge = !inside(dx - 1, dy) || !inside(dx + 1, dy) || !inside(dx, dy - 1) || !inside(dx, dy + 1);
      const color = edge ? palette[0] : dy < -1 ? palette[3] : dy <= 1 ? palette[2] : palette[1];
      px(ctx, X + dx, Y + dy, color, alpha);
    }
  }
}

/** The expanding heart-shaped ring thrown off with a beat (outline of two nested heart fields). */
function drawHeartRing(ctx, cx, cy, scale, palette, alpha) {
  const ext = Math.ceil(scale * 1.2) + 1;
  const X = Math.round(cx);
  const Y = Math.round(cy);
  const inside = (dx, dy, s) => heartShape((dx + 0.5) / s, (dy + 0.5) / s);
  for (let dy = -ext; dy <= ext; dy += 1) {
    for (let dx = -ext; dx <= ext; dx += 1) {
      if (!inside(dx, dy, scale) || inside(dx, dy, scale - 1.3)) continue;
      px(ctx, X + dx, Y + dy, palette[alpha > 0.75 ? 5 : 4], alpha);
    }
  }
}

function drawDrift(ctx, phase, seed, drift, back, big) {
  for (const heart of drift.hearts) {
    if (heart.back !== back) continue;
    if (heart.pop) {
      // it pops into a twinkle
      const q = (heart.u - 0.88) / 0.12;
      if (q > 1) continue;
      sparkle(ctx, heart.x, heart.y, Math.max(0, Math.round(2 * (1 - q))), RAMP[5], RAMP[4], 0.4 * (1 - q));
      continue;
    }
    const k = Math.min(1, heart.u * 6);
    if (k <= 0.02) continue;
    const palette = back ? [RAMP[0], RAMP[1], RAMP[2], RAMP[3]] : [RAMP[0], RAMP[2], RAMP[3], RAMP[4]];
    drawHeartGlyph(ctx, heart.x, heart.y, heart.big, palette, k);
    if (!back) px(ctx, heart.x - (heart.big ? 2 : 1), heart.y - 1, RAMP[6], k);
    glowPx(ctx, heart.x, heart.y, 5, RAMP[3], (back ? 0.12 : 0.22) * k);
  }
}

function drawBack(ctx, phase, seed, data) {
  const { foot, bigWorld, orbitIcons, drift } = data;
  const bigScreen = screenOf(bigWorld);
  glowPx(ctx, bigScreen.x, bigScreen.y, 22, RAMP[3], 0.14 + 0.16 * thumpAt(phase).thump);
  for (const icon of orbitIcons) {
    if (icon.layer > 0) continue;
    const p = screenOf(icon.world);
    drawHeartGlyph(ctx, p.x, p.y, false, [RAMP[0], RAMP[1], RAMP[2], RAMP[3]], 0.78);
    glowPx(ctx, p.x, p.y, 5, RAMP[2], 0.13);
  }
  drawDrift(ctx, phase, seed, drift, true);
}

function drawFront(ctx, phase, seed, data) {
  const { foot, bigWorld, orbitIcons, drift } = data;
  const bigScreen = screenOf(bigWorld);
  const beat = thumpAt(phase);
  // the big heart, beating
  const scale = heartScaleAt(phase);
  drawBigHeart(ctx, bigScreen.x, bigScreen.y, scale, [RAMP[0], RAMP[2], RAMP[3], RAMP[4]]);
  // a glint on the left lobe
  px(ctx, bigScreen.x - Math.round(scale * 0.55), bigScreen.y - Math.round(scale * 0.45), RAMP[6]);
  px(ctx, bigScreen.x - Math.round(scale * 0.55) + 1, bigScreen.y - Math.round(scale * 0.45), RAMP[5]);
  px(ctx, bigScreen.x - Math.round(scale * 0.55), bigScreen.y - Math.round(scale * 0.45) + 1, RAMP[5]);
  glowPx(ctx, bigScreen.x, bigScreen.y, 12 + 6 * beat.thump, RAMP[4], 0.28 + 0.38 * beat.thump);
  if (beat.thump > 0.5) sparkle(ctx, bigScreen.x + scale * 0.9, bigScreen.y - scale * 0.8, Math.round(3 * beat.thump), RAMP[5], RAMP[4], 0.4 * beat.thump);
  // the heart-shaped rings thrown off with each beat
  for (const ring of ringsAt(phase)) {
    const alpha = (1 - ring.u) * ring.strength;
    if (alpha <= 0.02) continue;
    drawHeartRing(ctx, bigScreen.x, bigScreen.y, ring.scale, RAMP, alpha);
  }
  for (const icon of orbitIcons) {
    if (icon.layer < 0) continue;
    const p = screenOf(icon.world);
    drawHeartGlyph(ctx, p.x, p.y, false, [RAMP[0], RAMP[2], RAMP[3], RAMP[4]]);
    glowPx(ctx, p.x, p.y, 5, RAMP[3], 0.2 * icon.depth);
  }
  drawDrift(ctx, phase, seed, drift, false);
  // twinkles round the heart (8 per loop)
  for (let i = 0; i < 8; i += 1) {
    const t0 = (i / 8) * DURATION;
    const life = 0.3 + rand(seed, i, 2) * 0.2;
    const age = mod(phase - t0, DURATION);
    if (age > life) continue;
    const u = age / life;
    const angle = rand(seed, i, 3) * TAU;
    const distance = randRange(seed, i, 4, 8, 15);
    sparkle(
      ctx,
      bigScreen.x + Math.cos(angle) * distance,
      bigScreen.y + Math.sin(angle) * distance * 0.8,
      Math.round(1.6 * Math.sin(Math.PI * u)),
      RAMP[5],
      RAMP[4],
      0.3 * Math.sin(Math.PI * u),
    );
  }
}

function drawFloor(ctx, project, phase, seed, feet) {
  const thump = thumpAt(phase).thump;
  groundDisc(ctx, project, feet, 7, {
    step: 2,
    z: 0.1,
    alphaAt: (u) => (0.1 + 0.12 * thump) * (1 - u) * (1 - u),
    colorAt: (u, wx) => (rand(seed, Math.round(wx), 0, 21) > 0.5 ? RAMP[3] : RAMP[2]),
  });
  groundRing(ctx, project, feet, { radius: 6, z: 0.15, color: RAMP[3], alpha: 0.18 + 0.14 * thump });
}

// ---- sample contract -------------------------------------------------------------------------------
/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const phase = phaseTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const anchors = anchorsAt(options.resolveAnchor, phase);
  const snapshot = bodyOf(options, phase);
  const foot = screenOf(anchors.feet);
  const orbit = orbitAt(phase, options);
  const drift = driftAt(phase, options);
  const data = { phase, seed, foot, snapshot, bigWorld: anchors.big, feet: anchors.feet, orbitIcons: orbit.icons, drift };
  const groundPoint = { x: anchors.feet.x, y: anchors.feet.y };
  return [
    {
      id: "charmed-blush",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawFloor(ctx, project, phase, seed, anchors.feet);
      },
    },
    {
      // far hearts: drawn before the target sprite, so the body occludes them as they pass behind
      id: "charmed-back",
      layer: "world",
      actor: "target",
      relativeOrder: -1,
      draw(ctx) {
        drawBack(ctx, phase, seed, data);
      },
    },
    {
      // near hearts: drawn after the target sprite, sweeping across the chest
      id: "charmed-front",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx) {
        drawFront(ctx, phase, seed, data);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx charmed, MIT) for the horizontal reference canvas. */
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
    beat: BEAT,
    headLift: HEAD_LIFT,
    orbitLift: ORBIT_LIFT,
    rx: RX,
    ry: RY,
    rz: RZ,
    orbitIcons: ORBIT_ICONS,
    bigScale: BIG_SCALE,
  }),
  phaseTime,
  thumpAt,
  heartScaleAt,
  ringsAt,
  heartShape,
  anchorsAt,
  orbitAt,
  driftAt,
  orbitIconsAt(t, options = {}) {
    return orbitAt(t, options).icons;
  },
});