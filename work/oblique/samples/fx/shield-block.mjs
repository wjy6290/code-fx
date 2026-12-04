// Sample — pixelfx impacts/shield-block, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/impacts/shield-block.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md there). Beats kept: a blow is caught on the dome at HIT, its diamond
// lattice flashes, two ripples run over the surface from the blow, sparks glance off (mostly upward), the dome
// holds, then it blinks out cell by cell while little motes of light lift off, and the floor rim cools away.
// Upstream duration is 1.1 s, one-shot — kept unchanged.
//
// Oblique rebuild:
//   * the built-in target is 152 world units away; `scene.target.moveAt` stages it GAP = 30 world units ahead of
//     the caster along the selected ground facing and lets it brace-slide RECOIL units back after the blow.
//   * the dome is a real world-space half-dome: a hemisphere shell centred on the target's captured foot anchor at
//     HIT, cut by the floor (lat >= 0) and by the vertical plane through the target that faces the caster — it
//     bulges toward the attacker, so the shield really stands between the caster and the target for every facing.
//     Surface points are generated on a (lon, lat) grid, projected, and deduped per screen pixel (the point most
//     turned toward the camera wins), which is what makes the lattice / rim / fill read as a curved pane.
//   * the blow lands on the shield surface: impact = target.hit@HIT + (towards the caster) * frontReach, with
//     frontReach chosen so |impact - domeCentre| == R exactly (debug.impactOnDome re-derives it; the acceptance
//     suite asserts both the "in front of target.hit" rule and the on-sphere radius). The two ripples measure the
//     great-circle distance from that committed impact direction, so they always start exactly where the blow hit.
//   * the dome is split into the far half (`actor:"target", relativeOrder:-1`, occluded by the target sprite) and
//     the near half (`+1`, covering it); the floor seal + the impact dust live on the ground layer.
//   * cells blink out with their own deterministic clock (hash of the lattice cell), motes lift off as they go, and
//     the last glints keep the one-shot painted right up to duration - epsilon.
//   * everything is a pure function of (t, seed, facing, resolveAnchor): no module state, hash random only.

import { TAU, clamp, ease, fitPalette, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, disc, glowPx, groundDisc, groundRing, projectWorld, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/impacts/shield-block.js";

export const id = "shield-block";
export const name = "能量护罩格挡";
export const referenceEffectId = "pixelfx:impacts/shield-block";
export const duration = 1.1; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 12; // upstream options.seed
export const description =
  "目标面前半圆能量罩（世界半穹顶）：撞击点=target.hit 前方盾面（固定捕获，|impact-罩心|==R）——菱形网格闪光、两圈涟漪从撞击点沿球面扩散、火花斜飞、揭幕式逐格熄灭 + 光屑升腾 + 地面尘环。1.1s 一次性。";

export const keyframes = Object.freeze([
  { t: 0, label: "护罩成形（网格点亮）" },
  { t: 0.05, label: "命中盾面：白闪 + 火花斜飞" },
  { t: 0.16, label: "第二圈涟漪跑开" },
  { t: 0.5, label: "护罩保持（网格流光）" },
  { t: 0.65, label: "开始逐格熄灭" },
  { t: 0.9, label: "光屑升腾 / 罩体将尽" },
  { t: 1.05, label: "地面余光收尾" },
]);

// ---- timeline -----------------------------------------------------------------------------------
// The upstream blow lands at 0.005 s, i.e. before a one-shot can show the dome forming. The parabola is shifted
// by HIT = 0.05 s so the shield has a readable formation beat; every later beat keeps the upstream spacing
// (HOLD 0.5 s, blink-out 0.35 s spread over the cells, fade over the last 0.2 s).
const HIT = 0.05; // the blow lands on the dome
const GONE = HIT + 0.45; // upstream GONE = 0.5 (cells start blinking out)
const BLINK_SPREAD = 0.35; // upstream: gone = GONE + cell * 0.35
const DURATION = 1.1;
const GAP = 30; // the target stands this far ahead of the caster along the facing
const RECOIL = 3; // the block shoves the braced target back along the facing
const R = 25; // dome radius, world units (upstream RX = 28 px / RY = 44 px on a ~40 px character)
const CENTER_Z = 0; // the dome stands on the floor: its centre is the captured foot anchor
const GRID = 2.6; // lattice density (upstream GRID = 3.4 on a slightly smaller dome: ~5 cells across)
const HIT_LON = 0.5; // upstream HIT = { lon: 1.18, lat: 0.5 }: reference only, the real impact is anchor-derived
const HIT_LAT = 0.62;
const START = Object.freeze({ x: -70, y: 34 }); // built-in scene caster foot (BATCH1 contract section 5)
const EAST = Object.freeze({ x: 1, y: 0 });

// shield ramp: upstream impacts/shield-block.js options.palette, resampled to 8 steps
const C = fitPalette(["#151a3d", "#212f6b", "#2c58aa", "#3a8bd8", "#62c8f4", "#a6ecff", "#dcfbff", "#ffffff"], 8);
// glancing spark ramp: upstream options.sparks
const S = fitPalette(["#fff3a6", "#ffe26b", "#ff8a2a", "#f2561d"], 4);
const WHITE = "#ffffff";
const DUST = "#6f6884";

/** Camera direction in world space: the projection collapses along this axis (0.55 dy - 0.85 dz = 0). */
const CAMERA = (() => {
  const v = { x: 0, y: 1, z: 0.55 / 0.85 };
  const len = Math.hypot(v.y, v.z);
  return Object.freeze({ x: 0, y: v.y / len, z: v.z / len });
})();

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
const dot3 = (a, b) => a.x * b.x + a.y * b.y + (a.z ?? 0) * (b.z ?? 0);
const norm3 = (v) => {
  const len = Math.hypot(v.x, v.y, v.z ?? 0) || 1;
  return { x: v.x / len, y: v.y / len, z: (v.z ?? 0) / len };
};

// ---- facing-relative staging --------------------------------------------------------------------
/** Target foot position at t: staged GAP ahead of the caster along the facing, then a short brace slide back. */
export function targetMoveAt(t, context) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const facing = facingFrom(context);
  const reach = GAP + RECOIL * smooth(HIT, HIT + 0.2, time);
  return { x: START.x + facing.x * reach, y: START.y + facing.y * reach, z: 0 };
}

export const scene = Object.freeze({
  target: Object.freeze({ moveAt: targetMoveAt }),
});

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalize(facing);
  const right = rightOf(f);
  const feet = actor === "target" ? targetMoveAt(time, { facing: f }) : { x: START.x, y: START.y, z: 0 };
  if (hook === "feet") return { ...feet };
  if (actor === "target") {
    const toward = { x: -f.x, y: -f.y };
    if (hook === "hand") return { x: feet.x + toward.x * 5.7 + right.x * 2.4, y: feet.y + toward.y * 5.7 + right.y * 2.4, z: 16.5 };
    return { x: feet.x + toward.x * 1.2, y: feet.y + toward.y * 1.2, z: 14.1 };
  }
  if (hook === "hand") return { x: feet.x + f.x * 6 + right.x * 2.4, y: feet.y + f.y * 6 + right.y * 2.4, z: 16.6 };
  return { x: feet.x + f.x * 1.2, y: feet.y + f.y * 1.2, z: 13.4 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) =>
  anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

// ---- dome frame / world surface ------------------------------------------------------------------
/**
 * The local frame of the dome for a facing: `inward` points from the target toward the attacker (the dome
 * bulges that way), `lateral` is the ground axis of the shield face, `up` is world up.
 */
export function domeFrame(facing = EAST) {
  const f = normalize(facing);
  return Object.freeze({
    facing: f,
    inward: Object.freeze({ x: -f.x, y: -f.y, z: 0 }),
    lateral: Object.freeze({ x: -f.y, y: f.x, z: 0 }),
    up: Object.freeze({ x: 0, y: 0, z: 1 }),
  });
}

/**
 * A point on the dome surface: lon 0 = the shield's lateral edge, lon PI/2 = straight toward the attacker,
 * lon PI = the other lateral edge; lat 0 = the floor, lat PI/2 = the top. The normal is the same unit direction.
 */
export function domePointAt(center, facing, lon, lat) {
  const frame = domeFrame(facing);
  const cl = Math.cos(lat);
  const sl = Math.sin(lat);
  const sinLon = Math.sin(lon);
  const cosLon = Math.cos(lon);
  const nx = frame.inward.x * sinLon + frame.lateral.x * cosLon;
  const ny = frame.inward.y * sinLon + frame.lateral.y * cosLon;
  return {
    lon,
    lat,
    point: {
      x: center.x + nx * R * cl,
      y: center.y + ny * R * cl,
      z: center.z + sl * R,
    },
    normal: Object.freeze({ x: nx * cl, y: ny * cl, z: sl }),
  };
}

/**
 * The one capture the shield commits to, queried at HIT:
 *   * `center` — the target's foot anchor at HIT (the dome stands on the floor around it).
 *   * `hit` — the target's chest anchor at HIT (what the blow was aimed at).
 *   * `impact` — the point on the dome in front of that chest point: hit + inward * frontReach, where frontReach
 *     is solved so |impact - center| == R exactly, i.e. the blow really lands on the shield surface. The accepted
 *     rule is "撞击点 = target.hit 前方（盾面）"; debug exposes frontReach and the radius error (should be ~0).
 */
export function impactOnDome(resolveAnchor, facing = EAST) {
  const f = normalize(facing);
  const frame = domeFrame(f);
  const center = queryAnchor(resolveAnchor, "target", "feet", HIT, f);
  const hit = queryAnchor(resolveAnchor, "target", "hit", HIT, f);
  // horizontal distance from the dome centre to the chest anchor (the target faces the caster, so its hit hook
  // leans inward by about 1.2 world units); solve the remaining reach so the impact sits exactly on the sphere
  const hitHeight = clamp(hit.z - center.z, 0, R - 0.5);
  const radial = Math.sqrt(Math.max(0.0001, R * R - hitHeight * hitHeight));
  const alongX = hit.x - center.x;
  const alongY = hit.y - center.y;
  const existing = alongX * frame.inward.x + alongY * frame.inward.y; // how far the hit anchor already reaches inward
  const frontReach = Math.max(0, radial - existing);
  const impact = Object.freeze({
    x: hit.x + frame.inward.x * frontReach,
    y: hit.y + frame.inward.y * frontReach,
    z: hit.z,
  });
  const normal = norm3({ x: impact.x - center.x, y: impact.y - center.y, z: impact.z - center.z });
  const radius = Math.hypot(impact.x - center.x, impact.y - center.y, impact.z - center.z);
  return Object.freeze({
    hitT: HIT,
    center: Object.freeze({ x: center.x, y: center.y, z: center.z }),
    hit: Object.freeze(hit),
    impact,
    normal,
    frame,
    radius: R,
    frontReach,
    radiusError: radius - R,
    groundPoint: Object.freeze({ x: center.x, y: center.y }),
    /** Great-circle distance (radians) between a surface normal and the committed impact normal. */
    surfaceDistance(normalAt) {
      return Math.acos(clamp(dot3(normalAt, normal), -1, 1));
    },
  });
}

// ---- flutter: lattice cells, ripples, blinking ----------------------------------------------------
/** The lattice cell a surface point belongs to (upstream: a = (lon+lat)*GRID, b = (lon-lat)*GRID). */
export function cellOf(lon, lat) {
  const a = (lon + lat) * GRID;
  const b = (lon - lat) * GRID;
  const fa = a - Math.floor(a);
  const fb = b - Math.floor(b);
  return {
    a,
    b,
    ia: Math.floor(a),
    ib: Math.floor(b),
    /** True on a lattice line (a thin diamond mesh, upstream threshold 0.13 of a cell). */
    line: Math.min(fa, 1 - fa, fb, 1 - fb) < 0.075,
  };
}

/** Deterministic blink-out clock of a cell: the cell is gone at GONE + cell * BLINK_SPREAD. */
export function cellGoneAt(ia, ib, seed = defaultSeed) {
  return GONE + rand(sanitizeSeed(seed, defaultSeed), ia, ib, 31) * BLINK_SPREAD;
}

/** Progress of the two ripples from the committed impact, as a great-circle front distance (radians). */
export function rippleAt(t) {
  const age = t - HIT;
  const ripples = [0, 0.12].map((t0) => {
    const k = age - t0;
    if (k < 0 || k > 0.55) return null;
    return { front: k * 3.6, strength: (t0 === 0 ? 1 : 0.55) * (1 - k / 0.55) };
  });
  return { age, ripples };
}

/** How much a surface point at great-circle distance d is lit by the ripples at time t (0..1). */
export function rippleHit(d, t) {
  const phase = rippleAt(t);
  let hit = 0;
  for (const rip of phase.ripples) {
    if (!rip) continue;
    if (Math.abs(d - rip.front) < 0.2) hit = Math.max(hit, rip.strength);
    else if (d < rip.front) hit = Math.max(hit, 0.35 * rip.strength);
  }
  return hit;
}

/** Dome fade: full through the hold, gone by the end of the one-shot. */
export function domeFadeAt(t) {
  return 1 - smooth(GONE + 0.35, DURATION - 0.02, t);
}

// ---- drawing: the dome shell ---------------------------------------------------------------------
//
// The pane is sampled in *screen space*: for every design pixel of the dome's screen box we shoot the camera
// ray back into the world, intersect the sphere analytically, keep the near root (the outer shell we see) and
// reject the parts of the sphere that are not part of the half dome (the half that bulges toward the attacker).
// That is what makes the projected lattice / rim / fill continuous and hole-free, and it is the exact analogue
// of the upstream mapping (screen pixel -> (lon, lat) on the dome). The sample is split into two halves by the
// target's depth plane (world y) so the host can draw the far half before the sprite and the near half after it.
const CAM_UP = (() => {
  const a = norm3({ x: 0, y: CAMERA.z, z: -CAMERA.y }); // any unit vector perpendicular to CAMERA
  return a;
})();
const CAM_RIGHT = (() => {
  const a = CAM_UP;
  return norm3({ x: CAMERA.y * a.z - CAMERA.z * a.y, y: CAMERA.z * a.x - CAMERA.x * a.z, z: CAMERA.x * a.y - CAMERA.y * a.x });
})();

/** Screen-space bounds of the dome (silhouette circle + the forward-most point), in design pixels. */
export function domeScreenBox(project, center) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (wp) => {
    const p = project(wp);
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };
  for (let k = 0; k < 32; k += 1) {
    const a = (k / 32) * TAU;
    const u = {
      x: CAM_UP.x * Math.cos(a) + CAM_RIGHT.x * Math.sin(a),
      y: CAM_UP.y * Math.cos(a) + CAM_RIGHT.y * Math.sin(a),
      z: CAM_UP.z * Math.cos(a) + CAM_RIGHT.z * Math.sin(a),
    };
    add({ x: center.x + u.x * R, y: center.y + u.y * R, z: center.z + u.z * R });
  }
  add(center);
  return { minX: Math.floor(minX) - 1, minY: Math.floor(minY) - 1, maxX: Math.ceil(maxX) + 1, maxY: Math.ceil(maxY) + 1 };
}

/**
 * The visible dome shell pixels of one half at time t. Each entry is a design pixel with its surface metadata.
 * `back` selects the half behind the target's depth slot (world y smaller than the captured foot y).
 */
export function domeSamples(project, resolveAnchor, facing, t, seed, back) {
  const cap = impactOnDome(resolveAnchor, facing);
  const fade = domeFadeAt(t);
  if (fade <= 0.001) return { pixels: [], cap, fade };
  const S_ = sanitizeSeed(seed, defaultSeed);
  const box = domeScreenBox(project, cap.center);
  const out = [];
  // The projection is affine: recover the pixel -> floor-plane (z = 0) mapping from three projections once, then
  // every pixel's camera ray is (wx, wy, 0) + u * CAMERA (the direction the projection collapses).
  const o = project({ x: 0, y: 0, z: 0 });
  const ex = project({ x: 1, y: 0, z: 0 });
  const ey = project({ x: 0, y: 1, z: 0 });
  const spanX = ex.x - o.x || 1;
  const spanY = ey.y - o.y || 1;
  const a2 = CAMERA.x * CAMERA.x + CAMERA.y * CAMERA.y + CAMERA.z * CAMERA.z;
  for (let Y = box.minY; Y <= box.maxY; Y += 1) {
    const wy = (Y - o.y) / spanY;
    const dy = wy - cap.center.y;
    for (let X = box.minX; X <= box.maxX; X += 1) {
      const wx = (X - o.x) / spanX;
      const dx = wx - cap.center.x;
      const dz = -cap.center.z;
      const b = 2 * (dx * CAMERA.x + dy * CAMERA.y + dz * CAMERA.z);
      const c = dx * dx + dy * dy + dz * dz - R * R;
      const disc = b * b - 4 * a2 * c;
      if (disc < 0) continue;
      const sq = Math.sqrt(disc);
      const u1 = (-b - sq) / (2 * a2);
      const u2 = (-b + sq) / (2 * a2);
      // the near root is the one closer to the camera (larger u along CAMERA)
      const u = Math.max(u1, u2);
      const px3 = wx + CAMERA.x * u;
      const py3 = wy + CAMERA.y * u;
      const pz3 = CAMERA.z * u;
      const normal = { x: (px3 - cap.center.x) / R, y: (py3 - cap.center.y) / R, z: (pz3 - cap.center.z) / R };
      if (normal.z < 0) continue; // the dome is cut by the floor (lat >= 0)
      const towardCamera = dot3(normal, CAMERA);
      if (towardCamera <= 0.02) continue; // back-facing: invisible on a shell
      const inward = dot3(normal, cap.frame.inward);
      if (inward < 0) continue; // not part of the half dome that faces the attacker
      const lat = Math.asin(clamp(normal.z, -1, 1));
      const cosLat = Math.max(1e-6, Math.cos(lat));
      const sinLon = clamp(inward / cosLat, -1, 1);
      const cosLon = clamp(dot3(normal, cap.frame.lateral) / cosLat, -1, 1);
      const lon = Math.atan2(sinLon, cosLon);
      const isBack = py3 < cap.center.y;
      if (isBack !== back) continue;
      const cell = cellOf(lon, lat);
      const gone = cellGoneAt(cell.ia, cell.ib, S_);
      if (t > gone) continue;
      const d = cap.surfaceDistance(normal);
      const hit = rippleHit(d, t);
      const blink = t > gone - 0.06;
      const sheen = Math.abs(((lat * 0.8 - lon * 0.3 - t * 1.6) % 1 + 1) % 1 - 0.5) < 0.05;
      const rim = Math.max(1 - towardCamera, 1 - sinLon);
      out.push({ X, Y, world: { x: px3, y: py3, z: pz3 }, normal, towardCamera, rim, line: cell.line, hit, blink, sheen, lon, lat, gone, alpha: fade });
    }
  }
  return { pixels: out, cap, fade };
}

function drawDomeHalf(ctx, project, resolveAnchor, facing, t, seed, back) {
  const { pixels, cap, fade } = domeSamples(project, resolveAnchor, facing, t, seed, back);
  if (!pixels.length) return;
  const flash = t < HIT + 0.04;
  for (const sample of pixels) {
    const fadeNow = sample.alpha;
    if (flash) {
      // the dome flashes solid white for the first frames after the blow
      px(ctx, sample.X, sample.Y, sample.hit > 0.35 ? WHITE : C[6], 0.92 * fadeNow);
      continue;
    }
    if (sample.rim > 0.93) {
      // crisp silhouette: the glass turning away from the camera
      px(ctx, sample.X, sample.Y, sample.hit > 0.5 || sample.blink ? WHITE : C[6], fadeNow);
      continue;
    }
    if (sample.line) {
      // the diamond lattice, heating up with the ripples / as a cell blinks out
      const col = sample.blink || sample.hit > 0.55 ? WHITE : sample.hit > 0.3 || sample.sheen ? C[5] : C[4];
      px(ctx, sample.X, sample.Y, col, 0.9 * fadeNow);
      continue;
    }
    // glassy fill: ordered-dither coverage instead of a flat alpha (crisp pixel-art glass)
    const a = Math.min(0.62, 0.05 + 0.16 * sample.rim * sample.rim + sample.hit * 0.42);
    if (bayer(sample.X, sample.Y) >= a) continue;
    px(ctx, sample.X, sample.Y, sample.hit > 0.35 ? C[4] : C[1], 0.95 * fadeNow);
  }
  // dense sparkles in the lit lattice where the blow and the ripples pass
  for (const sample of pixels) {
    if (sample.hit <= 0.3) continue;
    if (((sample.X * 7 + sample.Y * 3) & 7) !== 0) continue;
    px(ctx, sample.X, sample.Y, C[4], Math.min(1, 0.35 + sample.hit) * fade);
  }
  // the glare on the pane: a soft pool of light on the side the blow hit
  if (!back && fade > 0.02) {
    const ip = projectWorld(project, cap.impact);
    glowPx(ctx, ip.x, ip.y, 14, C[4], 0.16 * fade);
  }
}

// ---- drawing: the floor seal ---------------------------------------------------------------------
function drawFloorSeal(ctx, project, t, cap, seed) {
  const S_ = sanitizeSeed(seed, defaultSeed);
  const fade = clamp(domeFadeAt(t));
  if (fade <= 0.02) return;
  const frame = cap.frame;
  // the half circle where the dome meets the floor (upstream draws the CX..CX+RX floor line)
  const steps = 64;
  for (let i = 0; i <= steps; i += 1) {
    const lon = (i / steps) * Math.PI;
    const nx = frame.inward.x * Math.sin(lon) + frame.lateral.x * Math.cos(lon);
    const ny = frame.inward.y * Math.sin(lon) + frame.lateral.y * Math.cos(lon);
    const wp = { x: cap.center.x + nx * R, y: cap.center.y + ny * R, z: 0.3 };
    const p = projectWorld(project, wp);
    const k = 0.6 + 0.4 * Math.sin(lon);
    px(ctx, p.x, p.y, t < HIT + 0.04 ? WHITE : C[5], fade * k);
  }
  // a faint glassy pool inside the footprint
  groundDisc(ctx, project, { x: cap.center.x, y: cap.center.y, z: 0 }, R * 0.9, {
    step: 3,
    alphaAt: (u) => 0.05 * fade * (1 - u),
    colorAt: (u, wx, wy) => (rand(S_, Math.round(wx), Math.round(wy), 41) > 0.5 ? C[2] : C[1]),
  });
  groundRing(ctx, project, { x: cap.center.x, y: cap.center.y, z: 0 }, { radius: R, color: C[3], alpha: 0.22 * fade });
}

// ---- drawing: the blow ---------------------------------------------------------------------------
/** Screen-facing white/spark star at the committed shield impact (the blow itself). */
function drawImpactStar(ctx, project, t, cap, seed) {
  const age = t - HIT;
  if (age < 0 || age > 0.07) return;
  const S_ = sanitizeSeed(seed, defaultSeed);
  if (age < 0.03) {
    // white star aimed along the projected surface normal
    const origin = projectWorld(project, cap.impact);
    const outPx = projectWorld(project, {
      x: cap.impact.x + cap.normal.x * 10,
      y: cap.impact.y + cap.normal.y * 10,
      z: cap.impact.z + cap.normal.z * 10,
    });
    const aim = Math.atan2(outPx.y - origin.y, outPx.x - origin.x);
    const lift = age < 0.015 ? 1 : 1.25;
    const thin = age < 0.015 ? 1 : 0.55;
    const cols = age < 0.015 ? [S[3], S[0], WHITE] : [S[3], S[1], S[2]];
    for (let i = 0; i < 8; i += 1) {
      const a = aim + (i / 8) * TAU + randRange(S_, i, 21, -0.15, 0.15);
      const len = (5 + rand(S_, i, 22) * 3) * lift * (i % 2 ? 0.7 : 1);
      const hw = (1.5 + rand(S_, i, 23)) * thin;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (let d = 0; d <= len; d += 0.5) {
        const hw0 = hw * (1 - d / len) * (0.5 + Math.min(1, d / 3));
        if (hw0 < 0.05) continue;
        for (let o = -hw0 - 0.8; o <= hw0 + 0.8; o += 0.5) {
          const inner = Math.abs(o) <= hw0;
          if (!inner && Math.abs(o) > hw0 + 0.4) continue;
          px(ctx, origin.x + ca * d - sa * o, origin.y + sa * d + ca * o, inner ? cols[1] : cols[0], inner ? 1 : 0.9);
        }
      }
    }
    disc(ctx, origin.x, origin.y, 2.2, WHITE, 0.95);
  }
  const ip = projectWorld(project, cap.impact);
  const pop = Math.exp(-age / 0.05);
  if (pop > 0.02) {
    glowPx(ctx, ip.x, ip.y, 16, S[1], 0.5 * pop);
    glowPx(ctx, ip.x, ip.y, 7, WHITE, 0.45 * pop);
  }
}

/** 14 sparks glancing off the dome: outward along the surface normal with an upward bias. */
export function sparkSpecs(resolveAnchor, facing = EAST, seed = defaultSeed, precomputed = null) {
  const S_ = sanitizeSeed(seed, defaultSeed);
  const cap = precomputed ?? impactOnDome(resolveAnchor, facing);
  const G = 340;
  const specs = [];
  for (let i = 0; i < 14; i += 1) {
    const spread = randRange(S_, i, 1, -1.2, 0.9);
    const n = cap.normal;
    const dir = norm3({
      x: n.x * Math.cos(spread) - n.y * Math.sin(spread),
      y: n.x * Math.sin(spread) + n.y * Math.cos(spread),
      z: n.z + 0.55,
    });
    const speed = randRange(S_, i, 2, 130, 300);
    const vz = dir.z * speed - 30;
    const vx = dir.x * speed;
    const vy = dir.y * speed;
    const z0 = cap.impact.z;
    const t1 = (vz + Math.sqrt(Math.max(0, vz * vz + 2 * G * z0))) / G;
    const land = { x: cap.impact.x + vx * t1, y: cap.impact.y + vy * t1 };
    const vz2 = Math.max(0, vz - G * t1) * 0.4;
    const t2 = (2 * vz2) / G;
    const life = i > 10 ? randRange(S_, i, 3, 0.3, 0.55) : randRange(S_, i, 3, 0.15, 0.42);
    specs.push({
      i,
      spawnT: HIT + (i > 10 ? randRange(S_, i, 4, 0.01, 0.04) : 0),
      life,
      vx,
      vy,
      vz,
      g: G,
      t1,
      vz2,
      t2,
      land,
      restT: t1 + t2,
      rest: { x: land.x + vx * t2 * 0.55, y: land.y + vy * t2 * 0.55 },
      dir,
      posAt(age) {
        if (age <= 0) return { x: cap.impact.x, y: cap.impact.y, z: z0 };
        if (age <= t1) {
          return { x: cap.impact.x + vx * age, y: cap.impact.y + vy * age, z: z0 + vz * age - 0.5 * G * age * age };
        }
        const a2 = age - t1;
        if (a2 <= t2) {
          return { x: land.x + vx * a2 * 0.55, y: land.y + vy * a2 * 0.55, z: Math.max(0, vz2 * a2 - 0.5 * G * a2 * a2) };
        }
        return { x: land.x + vx * 0.55 * t2, y: land.y + vy * 0.55 * t2, z: 0 };
      },
    });
  }
  return specs;
}

function drawSparks(ctx, project, t, cap, seed) {
  const specs = sparkSpecs(null, EAST, seed, cap);
  const age = t - HIT;
  if (age < 0) return;
  for (const spec of specs) {
    const a = t - spec.spawnT;
    if (a < 0 || a > spec.life) continue;
    const pos = spec.posAt(a);
    const p = projectWorld(project, pos);
    const u = a / spec.life;
    px(ctx, p.x, p.y, u < 0.25 ? WHITE : u < 0.5 ? S[1] : u < 0.75 ? S[2] : S[3], 1 - u * u);
    if (u < 0.25) glowPx(ctx, p.x, p.y, 3, S[1], 0.2 * (1 - u * 4));
    // a spark that hits the floor flashes
    if (a > spec.t1 && a - spec.t1 < 0.04) sparkle(ctx, p.x, p.y, 1, WHITE, S[1], 0.7 * (1 - u));
  }
}

/** Motes of light lifting off the cells as they blink out (upstream: P.STAR motes during the blink-out). */
function drawMotes(ctx, project, t, cap, seed) {
  const age = t - GONE;
  if (age < 0 || age > 0.45) return;
  const S_ = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 12; i += 1) {
    const born = rand(S_, i, 51) * 0.24;
    const a = age - born;
    if (a < 0) continue;
    const life = randRange(S_, i, 52, 0.18, 0.34);
    if (a > life) continue;
    const lon = rand(S_, i, 53) * Math.PI;
    const lat = 0.05 + rand(S_, i, 54) * 1.35;
    const surf = domePointAt(cap.center, cap.frame.facing, lon, lat);
    const u = a / life;
    const wp = {
      x: surf.point.x + randRange(S_, i, 55, -1.5, 1.5) * u,
      y: surf.point.y + randRange(S_, i, 56, -1.5, 1.5) * u,
      z: surf.point.z + u * randRange(S_, i, 57, 8, 26),
    };
    const p = projectWorld(project, wp);
    const k = Math.sin(u * Math.PI);
    if (k <= 0.05) continue;
    sparkle(ctx, p.x, p.y, 1 + Math.round(k * randRange(S_, i, 58, 0.5, 1.5)), rand(S_, i, 59) > 0.5 ? C[6] : C[5], C[4], 0.7 * k);
  }
}

/** The dust ring the blow kicks off the target's feet (ground layer). */
function drawImpactDust(ctx, project, t, cap, seed) {
  const age = t - HIT;
  if (age < 0 || age > 0.5) return;
  const S_ = sanitizeSeed(seed, defaultSeed);
  const grow = ease.outCubic(clamp(age / 0.2));
  const fade = 1 - smooth(0.2, 0.5, age);
  if (fade <= 0.02) return;
  groundDisc(ctx, project, { x: cap.center.x, y: cap.center.y, z: 0 }, 4 + 9 * grow, {
    step: 2,
    alphaAt: (u) => clamp(0.24 * (1 - u) * fade),
    colorAt: (u, wx, wy) => (rand(S_, Math.round(wx * 2), Math.round(wy * 2), 61) > 0.55 ? DUST : "#4a4258"),
  });
  groundRing(ctx, project, { x: cap.center.x, y: cap.center.y, z: 0 }, { radius: 5 + 12 * grow, color: C[4], alpha: 0.3 * fade });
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
  const cap = impactOnDome(resolveAnchor, facing);
  const groundPoint = { x: cap.center.x, y: cap.center.y };
  const items = [];

  // ---- ground layer: floor seal + the blow's dust ring -------------------------------------------
  items.push({
    id: "shield-floor-seal",
    layer: "ground",
    groundPoint,
    capture: "target.feet@0.05",
    draw(ctx, project) {
      drawFloorSeal(ctx, project, time, cap, seed);
    },
  });
  if (time >= HIT && time < HIT + 0.52) {
    items.push({
      id: "shield-dust",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawImpactDust(ctx, project, time, cap, seed);
      },
    });
  }

  // ---- world layer: the dome split behind / in front of the target sprite -------------------------
  items.push({
    id: "shield-dome-back",
    layer: "world",
    groundPoint,
    actor: "target",
    relativeOrder: -1,
    capture: "target.feet@0.05 (dome centre)",
    domeCenter: { ...cap.center },
    domeRadius: R,
    draw(ctx, project) {
      drawDomeHalf(ctx, project, resolveAnchor, facing, time, seed, true);
    },
  });
  items.push({
    id: "shield-dome-front",
    layer: "world",
    groundPoint,
    actor: "target",
    relativeOrder: 1,
    capture: "target.feet@0.05 (dome centre)",
    domeCenter: { ...cap.center },
    domeRadius: R,
    draw(ctx, project) {
      drawDomeHalf(ctx, project, resolveAnchor, facing, time, seed, false);
    },
  });
  if (time >= HIT) {
    items.push({
      id: "shield-impact",
      layer: "world",
      groundPoint,
      impactWorld: { ...cap.impact },
      impactNormal: { ...cap.normal },
      draw(ctx, project) {
        drawImpactStar(ctx, project, time, cap, seed);
        drawSparks(ctx, project, time, cap, seed);
        drawMotes(ctx, project, time, cap, seed);
      },
    });
  }
  return items;
}

/** Side-view original player (vendored pixelfx impacts/shield-block, MIT) for the horizontal reference canvas. */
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

/** Lifecycle stage id (acceptance suite). */
export function phaseAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  if (time < 0) return "idle";
  if (time < HIT) return "forming";
  if (time < GONE) return "hold";
  if (time < GONE + BLINK_SPREAD + 0.05) return "blink";
  if (time < DURATION) return "fade";
  return "done";
}

/** Test/telemetry state: captured dome geometry + current ripple / lifecycle numbers at t. */
export function stateAt({ resolveAnchor, t, facing = EAST, project = null } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const cap = impactOnDome(resolveAnchor, facing);
  const phase = rippleAt(time);
  const domeFrontPixels = project ? domeSamples(project, resolveAnchor, facing, time, defaultSeed, false).pixels.length : null;
  return {
    t: time,
    phase: phaseAt(time),
    cap,
    ripples: phase.ripples,
    domeFrontPixels,
    fade: domeFadeAt(time),
    blinkProgress: clamp((time - GONE) / BLINK_SPREAD),
  };
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    hitT: HIT,
    goneT: GONE,
    blinkSpread: BLINK_SPREAD,
    radius: R,
    centerZ: CENTER_Z,
    grid: GRID,
    gap: GAP,
    recoil: RECOIL,
    upstreamHit: Object.freeze({ lon: HIT_LON, lat: HIT_LAT }),
    /** The dome is sampled in screen space (camera ray -> sphere -> (lon, lat)), like the upstream pixel loop. */
    sampleMode: "screen-ray",
    /** The impact is committed at HIT on the shield surface in front of the captured target chest. */
    impactRule: "target.hit@HIT + inward * frontReach, with |impact - centre| == R",
    captureT: HIT,
  }),
  impactOnDome,
  domePointAt,
  domeFrame,
  domeScreenBox,
  domeSamples,
  cellOf,
  cellGoneAt,
  rippleAt,
  rippleHit,
  domeFadeAt,
  sparkSpecs,
  phaseAt,
  stateAt,
  targetMoveAt,
  CENTER_Z,
});