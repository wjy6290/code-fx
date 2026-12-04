// Sample — pixelfx scifi/warp-in, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/scifi/warp-in.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see ../vendor/pixelfx/PROVENANCE.md; the column is itself adapted from Sprite
// Fusion's holy light, MIT). Beats kept from the original: a dotted guide thread pricks down out of the sky
// while the floor target closes in and energy streaks gather on the ground; the beam slams down, pulls the
// floor into a shockwave and starts humming; the core hollows out into a tube with drifting strands; rings
// race down the shaft; a white scanline crosses the beam and writes the body in from head to toe (newest rows
// white-hot, cooling through the beam ramp to their own colours); the body is set and the pawn becomes visible
// again at 1.82 s; the beam narrows to a thread and snaps shut upward into the sky in a spray of sparks; the
// floor pool and rising motes linger. 3 s one-shot. Upstream `act.onBody`, `actorAlpha = t => t >= DONE ? 1 : 0`,
// so the character is hidden until the scan finishes.
//
// Oblique rebuild (C6 body-pixel takeover + C2/C4 vertical beam):
//   * the target's visible pixels are fetched through `ctx.characterPixels("target", SNAPSHOT_T)` with the pose
//     committed at DONE (1.82 s) — the exact pose the host resumes drawing when the takeover ends, so the hand-off
//     has no jitter. A single `replaceActor: "target"` item owns the target slot while the pawn is hidden and
//     draws the blueprint, the head→toe scan reveal and the cooling body (the muzzle of the effect: one item, one
//     sprite, no second body);
//   * the beam is a *screen-vertical billboard*: every row is drawn at `project({ x: feet.x, y: feet.y, z })` for a
//     world z, so all of its rows share one projected x (the acceptance suite asserts the painted column never
//     drifts horizontally). Its world height, overshoot width, hollow tube, strand glitter, pulse bands, downward
//     ring slides and the final upward "snap shut" (the bottom of the column lifts off the floor) all come from
//     the host projection, not from hard-coded screen offsets;
//   * the floor light pool / shockwave / landing ripples / guide target are ground-layer items anchored on the
//     target's feet anchor; the rings riding the beam are split into a far half (`relativeOrder: -1`) and a near
//     half (`+1`) so they pass around the target depth slot like the original's near/far passes;
//   * every frame is a pure function of (t, seed, facing, resolveAnchor, characterPixels): all particles are
//     closed-form in time and hashed from the seed, so seeking straight to any beat gives the same frame.
//
// Fallback (host without the capability): no `replaceActor` item is emitted; the body is left to the host and the
// beam/scan/particle column carries the effect (`debug.snapshotOf(...).source === "fallback"`).

import { TAU, clamp, ease, lerp, mixHex, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, ellipseFill, glowPx, groundDisc, groundRing, linePx, pixel, px, rect, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/scifi/warp-in.js";

export const id = "warp-in";
export const name = "跃迁抵达";
export const referenceEffectId = "pixelfx:scifi/warp-in";
export const duration = 3;
export const loop = false;
export const defaultSeed = 7;
export const description =
  "天际导引光丝落下、地面靶环收拢，光柱砸在目标脚下：管状光柱里光带脉冲、光环顺柱而下，白色扫描线自上而下把身体逐行写亮（新行白热、经光色冷却回本体色），1.82s 后恢复原精灵；光柱收细后向上收束消失，地面光池与上升光点散尽。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "导引光丝下落/靶环收拢" },
  { t: 0.34, label: "光柱砸落/地面冲击波" },
  { t: 0.62, label: "扫描线起扫（头顶）" },
  { t: 1.1, label: "身体显形过半" },
  { t: 1.82, label: "身体成形/恢复原精灵" },
  { t: 2.16, label: "光柱向上收束" },
  { t: 2.72, label: "余光/光点散尽" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const SLAM = 0.34; // the beam lands
const OPEN = 0.52; // the core hollows out into a tube
const SCAN0 = 0.62; // the scanline starts at the crown
const SCAN1 = 1.4; // ...and reaches the feet
const COOL = 0.42; // white-hot row -> own colour
const DONE = SCAN1 + COOL; // 1.82: body set, the host draws the pawn again
const CLOSE = 1.9; // the beam stops spawning rings and narrows
const SNAP = 2.16; // the beam pinches shut upward into the sky
const SNAP_END = SNAP + 0.14; // 2.3: the column is gone
const CLEAR = duration;
const BEAM_HEIGHT = 112; // world z of the column (the top leaves the 320x180 design frame, like upstream)
const BW = 9; // beam half width in world x (the oblique projection keeps ground x at 1 screen px per unit)
/** The body pose is committed at DONE: the takeover ends exactly on this pose. */
const SNAPSHOT_T = DONE;

// Upstream pixelfx `scifi/warp-in.js` default palette (MIT).
const RAMP = Object.freeze(["#0b1030", "#152a63", "#1d4f9e", "#2582d2", "#36b9ee", "#8ae8ff", "#d4fbff", "#ffffff"]);
const WHITE = "#ffffff";
const SHADOW = "#070b10";

const easeInOutSine = (u) => (1 - Math.cos(Math.PI * clamp(u))) / 2;
const easeOutExpo = (u) => (u >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(u)));

/** Opaque pixel with Bayer-dithered coverage (keeps every fill on the design grid). */
function ditheredPx(ctx, x, y, color, alpha) {
  if (alpha <= 0.02) return;
  const X = Math.round(x);
  const Y = Math.round(y);
  if (alpha < 0.97 && bayer(X, Y) >= alpha) return;
  style(ctx, color, 1);
  ctx.fillRect(X, Y, 1, 1);
}

// ---- the host's character-pixel snapshot ---------------------------------------------------------

function normalizeSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.pixels) || !snapshot.pixels.length) return null;
  const seen = new Set();
  const pixels = [];
  for (const point of snapshot.pixels) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const x = Math.round(point.x);
    const y = Math.round(point.y);
    const key = `${x},${y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : RAMP[3] });
  }
  if (!pixels.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of pixels) {
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }
  return {
    source: "characterPixels",
    actorId: "target",
    time: Number.isFinite(snapshot.time) ? snapshot.time : SNAPSHOT_T,
    pixels,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

/** The committed target body frame; a host without the capability returns a fallback marker. */
export function snapshotOf(options = {}) {
  const capability = options.characterPixels;
  if (typeof capability === "function") {
    try {
      const snapshot = normalizeSnapshot(capability("target", SNAPSHOT_T));
      if (snapshot) return snapshot;
    } catch {
      /* unknown actor / missing capability falls through to the fallback */
    }
  }
  return Object.freeze({ source: "fallback", actorId: "target", time: SNAPSHOT_T, pixels: Object.freeze([]), bounds: null });
}

/**
 * The arriving body model: every snapshot pixel gets the exact time the scanline crosses its row (head first,
 * eased like the original in-out sine scan) and the hash jitter/hot-row offset used while it is being written.
 */
export function buildBody(options = {}) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length) return null;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { minY, height } = snapshot.bounds;
  const spanY = Math.max(1, height - 1);
  const cell = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
  const pixels = snapshot.pixels.map((point, index) => {
    const u = (point.y - minY) / spanY; // 0 at the crown, 1 at the feet
    const edge =
      !cell.has(`${point.x},${point.y - 1}`) ||
      !cell.has(`${point.x},${point.y + 1}`) ||
      !cell.has(`${point.x - 1},${point.y}`) ||
      !cell.has(`${point.x + 1},${point.y}`);
    // exact inverse of the eased scanline: row at body fraction u is crossed at SCAN0 + (SCAN1-SCAN0) * asin-ish
    const rowT = SCAN0 + (SCAN1 - SCAN0) * (Math.acos(clamp(1 - 2 * u, -1, 1)) / Math.PI);
    return { index, x: point.x, y: point.y, color: point.color, u, edge, rowT, j: rand(seed, index, 3) };
  });
  return { source: snapshot.source, snapshotTime: SNAPSHOT_T, bounds: snapshot.bounds, pixels };
}

// ---- jump-safe timeline helpers ------------------------------------------------------------------

/** Eased scan progress 0..1 over SCAN0..SCAN1. */
export const scanProgress = (t) => easeInOutSine(clamp((t - SCAN0) / (SCAN1 - SCAN0)));

/** Beam half width over time: overshoots when it lands, hums, then narrows to a thread before the snap. */
export function beamWidthAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time < SLAM) return 0;
  if (time < CLOSE) return BW * (1 + 0.45 * Math.exp(-(time - SLAM) * 14) + 0.03 * Math.sin(time * 31));
  return lerp(BW, 0.7, ease.outCubic(clamp((time - CLOSE) / (SNAP - CLOSE))));
}

/**
 * World-space state of the column at time t: the beam spans z ∈ [bottomZ, topZ] at the target's feet ground
 * point. It grows downward out of the sky at the slam and its bottom lifts back up into the sky at the snap.
 * Returns null when there is no column.
 */
export function beamStateAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time < SLAM || time >= SNAP_END) return null;
  const halfWidth = beamWidthAt(time);
  if (!(halfWidth > 0.05)) return null;
  let bottomZ = 0;
  if (time - SLAM < 0.06) {
    // slams down: the column first appears high in the sky and reaches the floor 60 ms later
    bottomZ = lerp(BEAM_HEIGHT, 0, ease.inCubic(clamp((time - SLAM) / 0.06) * 0.5 + 0.5));
  } else if (time > SNAP) {
    // snaps shut: the bottom of the column lifts off the floor and is swallowed by the sky
    bottomZ = lerp(0, BEAM_HEIGHT, easeOutExpo((time - SNAP) / 0.14));
  }
  return { bottomZ, topZ: BEAM_HEIGHT, halfWidth };
}

/** Rings that ride down the shaft (one leaves the top every 0.17 s between the slam and CLOSE). */
export function ringsAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const out = [];
  for (let t0 = SLAM + 0.08; t0 < CLOSE; t0 += 0.17) {
    const k = (time - t0) / 0.5;
    if (k < 0 || k >= 1) continue;
    out.push({ t0, k, z: lerp(BEAM_HEIGHT - 8, 0, ease.inQuad(k)) });
  }
  return out;
}

// ---- target anchors ------------------------------------------------------------------------------

/** The target feet anchor at the queried time (the column stands on it). */
export function resolveWorlds(options = {}, time = 0) {
  const feet = anchorOf(options.resolveAnchor, "target", "feet", Number.isFinite(time) ? time : 0, { x: 82, y: -30, z: 0 });
  return { feet };
}

// ---- drawing: the floor (pool / guide target / shockwaves / landing ripples) ----------------------

function drawFloor(ctx, project, t, seed, feet) {
  const on = t < SLAM ? smooth(0, SLAM, t) * 0.5 : 1 - smooth(SNAP, SNAP + 0.5, t);
  if (on > 0.01) {
    const rx = BW * 1.9 + (t < SLAM ? 0 : 2 * Math.sin(t * 6));
    groundDisc(ctx, project, feet, rx, {
      step: 2,
      alphaAt: (u) => on * clamp((1.05 - u) * 2.4),
      colorAt: (u) => (u < 0.35 ? RAMP[7] : u < 0.6 ? RAMP[6] : u < 0.85 ? RAMP[5] : RAMP[4]),
    });
    for (const x of [-rx * 0.6, 0, rx * 0.6]) {
      const p = project({ x: feet.x + x, y: feet.y, z: 0 });
      glowPx(ctx, p.x, p.y, Math.max(4, rx * 1.3), RAMP[4], 0.3 * on);
    }
  }
  // the landing ripples where rings reach the floor
  for (const ring of ringsAt(t)) {
    const k2 = (t - ring.t0 - 0.5) / 0.35;
    if (k2 < 0 || k2 >= 1) continue;
    const radius = BW * (1.2 + 1.3 * ease.outCubic(k2));
    groundRing(ctx, project, feet, { radius, color: RAMP[5], alpha: 0.9 * (1 - k2), thickness: 2 });
    groundRing(ctx, project, feet, { radius: Math.max(1, radius - 2), color: RAMP[6], alpha: 0.8 * (1 - k2) });
  }
  // the slam shockwave (two bands) and the snap ring
  for (const [d, s] of [
    [0, 1],
    [0.08, 0.65],
  ]) {
    const k = (t - SLAM - d) / 0.55;
    if (k < 0 || k >= 1) continue;
    const radius = 58 * s * ease.outCubic(k);
    if (radius < 1) continue;
    groundRing(ctx, project, feet, { radius, color: k < 0.25 ? WHITE : RAMP[6], alpha: 1.15 - k, thickness: Math.max(1, Math.round(5 * (1 - k))) });
  }
  const kSnap = (t - SNAP) / 0.45;
  if (kSnap >= 0 && kSnap < 1) {
    const radius = 10 + 26 * ease.outCubic(kSnap);
    groundRing(ctx, project, feet, { radius, color: RAMP[6], alpha: 1.1 - kSnap, thickness: 2 * (1 - kSnap) + 0.5 });
  }
  // before the slam: a dashed target ring closing in on the arrival spot
  if (t < SLAM) {
    const radius = lerp(34, 12, ease.outCubic(t / SLAM));
    const k = smooth(0, 0.15, t);
    const n = 48;
    for (let i = 0; i < n; i += 1) {
      if (Math.floor(i / 4) % 2) continue;
      const a = (i / n) * TAU + t * 3;
      const q = project({ x: feet.x + Math.cos(a) * radius, y: feet.y + Math.sin(a) * radius, z: 0 });
      px(ctx, q.x, q.y, i % 4 === 0 ? WHITE : RAMP[5], k);
    }
    // a faint moth of vapour sliding along the floor toward the spot
    for (let i = 0; i < 6; i += 1) {
      const side = rand(seed, i, 21) < 0.5 ? -1 : 1;
      const d = 40 * (1 - clamp(t / SLAM)) + 4;
      const q = project({ x: feet.x + side * d, y: feet.y + randRange(seed, i, 23, -3, 3), z: 0 });
      px(ctx, q.x, q.y, RAMP[4], 0.3 * k * (1 - i / 8));
    }
  }
}

// ---- drawing: the guide thread / the vertical beam -----------------------------------------------

function drawGuide(ctx, project, t, feet) {
  if (t >= SLAM) return;
  const a = smooth(0, SLAM * 0.8, t) * 0.8;
  const headZ = BEAM_HEIGHT * (1 - ease.outCubic(clamp(t / (SLAM * 0.6))));
  for (let z = BEAM_HEIGHT; z > headZ; z -= 2) {
    const q = project({ x: feet.x, y: feet.y, z });
    const rel = (z - headZ) / Math.max(1, BEAM_HEIGHT - headZ);
    px(ctx, q.x, q.y, Math.floor(z) % 4 === 0 ? RAMP[6] : RAMP[5], a * (0.35 + 0.65 * rel));
  }
  const head = project({ x: feet.x, y: feet.y, z: headZ });
  glowPx(ctx, head.x, head.y, 10, RAMP[5], 0.5 * a);
}

/**
 * The vertical column. Every screen row is drawn at the projected world row `project({x: feet.x, y: feet.y, z})`,
 * so the whole column shares one projected x (asserted by the acceptance suite: no horizontal drift with height).
 */
function drawBeamColumn(ctx, project, t, seed, feet) {
  const beam = beamStateAt(t);
  if (!beam) return;
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const unit = project({ x: feet.x, y: feet.y, z: 1 });
  const pxPerZ = Math.max(0.2, base.y - unit.y);
  const centerX = Math.round(base.x);
  const bottomY = Math.round(project({ x: feet.x, y: feet.y, z: beam.bottomZ }).y);
  const topY = Math.round(project({ x: feet.x, y: feet.y, z: beam.topZ }).y);
  const w = beam.halfWidth;
  const hollow = 0.78 * smooth(OPEN - 0.16, OPEN, t);
  const hero = t - SLAM < 0.07; // the first frames are a solid white-hot slam
  const thin = 1 - clamp((w - 1.5) / (BW - 1.5));
  const half = Math.ceil(w * 1.35);
  for (let Y = bottomY; Y >= topY; Y -= 1) {
    const z = (base.y - Y) / pxPerZ;
    const pulse = ((((z * 0.028 - t * 2.6) % 1) + 1) % 1) < 0.09 ? 1 : 0;
    for (let dx = -half; dx <= half; dx += 1) {
      const q = Math.abs(dx + 0.5) / w;
      if (q > 1.35) continue;
      let color;
      let alpha = 1;
      if (hero) {
        color = q < 0.55 ? WHITE : q < 0.8 ? RAMP[6] : q < 1 ? RAMP[5] : RAMP[4];
        alpha = q < 1 ? 1 : (1.35 - q) / 0.35;
      } else if (w < 2.4) {
        color = q < 0.7 ? WHITE : RAMP[6];
        alpha = q < 1 ? 1 : (1.35 - q) / 0.35;
      } else {
        // drifting strands of brighter light inside the column
        let strand = 0;
        for (let s = 0; s < 5; s += 1) {
          const sx = (rand(seed, s, 7) - 0.5) * 1.3 + 0.06 * Math.sin(t * (1.5 + s) + s * 2);
          if (Math.abs((dx + 0.5) / w - sx) < 0.05) strand = 1;
        }
        if (q < hollow) {
          // the hollow tube is faintly lit so the body being written inside stays readable
          color = strand || pulse ? RAMP[6] : RAMP[5];
          alpha = clamp(0.12 + 0.3 * q * q + 0.3 * strand + 0.25 * pulse + 0.7 * thin);
        } else if (q < 0.78) {
          const lvl = Math.max(0, (q < 0.22 ? 0 : q < 0.45 ? 1 : 2) - pulse - strand);
          color = lvl === 0 ? WHITE : RAMP[7 - lvl];
        } else if (q < 0.96) {
          color = q > 0.86 && q < 0.93 ? WHITE : RAMP[6];
        } else {
          color = q < 1.1 ? RAMP[5] : RAMP[4];
          alpha = (1.35 - q) / 0.39;
        }
      }
      if (alpha <= 0.03) continue;
      ditheredPx(ctx, centerX + dx, Y, color, alpha);
    }
  }
}

/** Light thrown by the column (kept out of the column item so its painted pixels stay an exact billboard). */
function drawBeamLight(ctx, project, t, feet) {
  const beam = beamStateAt(t);
  if (!beam) {
    // the guide head glows before the slam
    if (t < SLAM && t > 0.05) {
      const headZ = BEAM_HEIGHT * (1 - ease.outCubic(clamp(t / (SLAM * 0.6))));
      const head = project({ x: feet.x, y: feet.y, z: headZ });
      glowPx(ctx, head.x, head.y, 8, RAMP[5], 0.3 * smooth(0.05, SLAM * 0.5, t));
    }
    return;
  }
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  for (let z = beam.bottomZ; z <= beam.topZ; z += 8) {
    const u = z / beam.topZ;
    const p = project({ x: feet.x, y: feet.y, z });
    const w = beam.halfWidth * (1 - 0.35 * u) + 2;
    glowPx(ctx, p.x, p.y, Math.min(24, w * 2.2 + 4), RAMP[4], 0.14 + 0.1 * (1 - u));
  }
  glowPx(ctx, base.x, base.y, 14, RAMP[6], 0.35);
  glowPx(ctx, base.x, base.y, 26, RAMP[4], 0.18);
}

/** The far / near halves of the rings riding the beam (drawn around the target depth slot). */
function drawBeamRings(ctx, project, t, feet, near) {
  const w = beamWidthAt(t);
  if (!(w > 0.05)) return;
  for (const ring of ringsAt(t)) {
    const rx = w * 1.18 + 1;
    const color = ring.k < 0.25 ? WHITE : RAMP[6];
    const segments = Math.max(18, Math.ceil(rx * 2.4));
    let prev = null;
    for (let i = 0; i <= segments; i += 1) {
      const a = (i / segments) * TAU;
      const keep = Math.sin(a) >= 0 === near;
      if (!keep) {
        prev = null;
        continue;
      }
      const q = project({ x: feet.x + Math.cos(a) * rx, y: feet.y + Math.sin(a) * rx, z: ring.z });
      if (prev) linePx(ctx, prev.x, prev.y, q.x, q.y, color, 1);
      prev = q;
    }
    if (near) {
      const c = project({ x: feet.x, y: feet.y, z: ring.z });
      glowPx(ctx, c.x, c.y, Math.round(rx + 6), RAMP[5], 0.25);
    }
  }
}

// ---- drawing: the arriving body (replaceActor: "target") -----------------------------------------

function bodyColorAt(point, age) {
  const k = age / COOL;
  if (k < 0.18) return WHITE;
  if (k < 0.45) return mixHex(point.color, RAMP[6], 0.72);
  if (k < 0.75) return mixHex(point.color, RAMP[5], 0.38);
  return point.color;
}

function drawScanline(ctx, project, t, model, seed, feet) {
  const progress = scanProgress(t);
  const rowY = Math.round(model.bounds.minY + progress * Math.max(1, model.bounds.height - 1));
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const half = Math.ceil(beamWidthAt(t) * 1.5) + 1;
  const bodyRow = new Set();
  for (const point of model.pixels) if (Math.abs(point.y - rowY) <= 1) bodyRow.add(point.x);
  for (let dx = -half; dx <= half; dx += 1) {
    const X = Math.round(base.x) + dx;
    const inside = bodyRow.has(X);
    const alpha = inside ? 1 : 1 - Math.abs(dx) / (half + 1);
    ditheredPx(ctx, X, rowY, inside ? WHITE : RAMP[6], alpha);
  }
  glowPx(ctx, base.x, rowY, 16, RAMP[4], 0.35);
  glowPx(ctx, base.x, rowY, 6, RAMP[6], 0.5);
  for (const X of bodyRow) {
    if (rand(seed, X, rowY, 31) < 0.28) sparkle(ctx, X, rowY, 2, RAMP[6], RAMP[5], 0.3);
  }
}

function drawBodyTakeover(ctx, project, t, model, seed, feet) {
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  // the takeover owns the shadow while the host stops drawing the sprite
  const shadowK = smooth(SCAN0 - 0.2, SCAN1, t);
  if (shadowK > 0.02) {
    ellipseFill(ctx, base.x, base.y, 8, 3.5, SHADOW, 0.42 * shadowK);
    ellipseFill(ctx, base.x, base.y, 5, 2, SHADOW, 0.24 * shadowK);
  }
  // blueprint: before the beam opens, the silhouette answers in flickering dark-blue edges
  if (t >= SCAN0 - 0.26 && t < SCAN0) {
    const k = smooth(SCAN0 - 0.26, SCAN0 - 0.06, t);
    const blink = Math.floor(t * 24);
    for (const point of model.pixels) {
      if (!point.edge) continue;
      if (rand(seed, point.index, blink + 11) > 0.6) continue;
      ditheredPx(ctx, point.x, point.y, rand(seed, point.index, 13) < 0.5 ? RAMP[1] : RAMP[2], 0.8 * k);
    }
  }
  // the body is written in from head to toe: each row lands white-hot and cools to its own colours
  for (const point of model.pixels) {
    const age = t - point.rowT;
    if (age < 0) continue;
    const dx = age < 0.06 && point.j < 0.3 ? (point.j < 0.15 ? -1 : 1) : 0;
    style(ctx, bodyColorAt(point, age), 1);
    pixel(ctx, point.x + dx, point.y);
    if (age < 0.35 && point.edge && rand(seed, point.index, 17) < 0.3) {
      glowPx(ctx, point.x + dx, point.y, 2, RAMP[5], 0.16 * (1 - age / 0.35));
    }
  }
  if (t >= SCAN0 && t <= SCAN1) drawScanline(ctx, project, t, model, seed, feet);
  // once the scan is done the set body glints before the host takes the sprite back
  if (t >= SCAN1) {
    const k = 1 - smooth(SCAN1, DONE + 0.1, t);
    for (let i = 0; i < 6; i += 1) {
      const point = model.pixels[Math.min(model.pixels.length - 1, Math.floor(rand(seed, i, 41) * model.pixels.length))];
      sparkle(ctx, point.x, point.y - 1, Math.max(1, Math.round(1 + 2 * k)), RAMP[6], RAMP[5], 0.7 * k);
    }
    glowPx(ctx, base.x, base.y - 16, 24, RAMP[5], 0.22 * k);
  }
}

/** Fallback (no characterPixels): the beam scans a light silhouette and throws particles; no body takeover. */
function drawFallbackBody(ctx, project, t, seed, feet) {
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const k = t < DONE ? 1 : 1 - smooth(DONE, DONE + 0.5, t);
  if (k <= 0.02) return;
  glowPx(ctx, base.x, base.y - 16, 24, RAMP[4], 0.3 * k);
  if (t >= SCAN0 && t <= SCAN1) {
    const rowY = Math.round(lerp(base.y - 42, base.y - 2, scanProgress(t)));
    rect(ctx, base.x - 8, rowY, 17, 1, WHITE, 0.7 * k);
  }
  for (let i = 0; i < 46; i += 1) {
    const at = SCAN0 - 0.2 + rand(seed, i, 51) * (DONE - SCAN0 + 0.2);
    const age = t - at;
    const life = randRange(seed, i, 53, 0.3, 0.8);
    if (age < 0 || age > life) continue;
    const u = age / life;
    const x = base.x + randRange(seed, i, 55, -9, 9);
    const y = base.y - 2 - randRange(seed, i, 57, 6, 44) * u;
    px(ctx, x, y, u < 0.3 ? WHITE : u < 0.65 ? RAMP[6] : RAMP[4], 1 - u);
  }
}

// ---- drawing: sparks / gathering streaks / aftermath ---------------------------------------------

function drawParticles(ctx, project, t, seed, feet, model) {
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  // gathering: energy streaks drag in toward the arrival spot before the slam
  if (t < SLAM) {
    for (let i = 0; i < 22; i += 1) {
      const t0 = rand(seed, i, 61) * (SLAM - 0.06);
      const life = randRange(seed, i, 63, 0.16, 0.26);
      const age = t - t0;
      if (age < 0 || age > life) continue;
      const a = rand(seed, i, 65) * TAU;
      const distance = randRange(seed, i, 67, 26, 48);
      const q = (Math.exp(3 * (age / life)) - 1) / (Math.exp(3) - 1);
      const start = { x: feet.x + Math.cos(a) * distance, y: feet.y + Math.sin(a) * distance * 0.8, z: randRange(seed, i, 69, 2, 18) };
      const pos = { x: lerp(start.x, feet.x, q), y: lerp(start.y, feet.y, q), z: lerp(start.z, 1, q) };
      const tail = { x: lerp(pos.x, start.x, 0.18), y: lerp(pos.y, start.y, 0.18), z: lerp(pos.z, start.z, 0.18) };
      const head = project(pos);
      const back = project(tail);
      linePx(ctx, back.x, back.y, head.x, head.y, i % 2 ? RAMP[5] : RAMP[6], 0.75);
      px(ctx, head.x, head.y, i % 2 ? RAMP[6] : WHITE, 0.9);
    }
  }
  // the slam: sparks thrown up and out along the floor, plus a few slow rising stars
  for (let i = 0; i < 34; i += 1) {
    const at = SLAM + rand(seed, i, 71) * 0.02;
    const age = t - at;
    const life = randRange(seed, i, 73, 0.25, 0.75);
    if (age < 0 || age > life) continue;
    const a = -Math.PI / 2 + randRange(seed, i, 75, -1.45, 1.45);
    const speed = randRange(seed, i, 77, 55, 135);
    const x = feet.x + Math.cos(a) * speed * age;
    const y = feet.y + Math.sin(a) * speed * age;
    const z = 1 + randRange(seed, i, 79, 20, 90) * age - 260 * age * age;
    if (z < 0) continue;
    const p = project({ x, y, z });
    const u = age / life;
    px(ctx, p.x, p.y, u < 0.35 ? WHITE : u < 0.7 ? RAMP[6] : RAMP[5], 1 - u);
  }
  // motes keep rising out of the column after the snap
  for (let i = 0; i < 18; i += 1) {
    const at = SNAP + rand(seed, i, 81) * 0.12;
    const age = t - at;
    const life = randRange(seed, i, 83, 0.45, 0.8);
    if (age < 0 || age > life) continue;
    const u = age / life;
    const x = feet.x + randRange(seed, i, 85, -6, 6);
    const y = feet.y + randRange(seed, i, 87, -6, 6);
    const z = randRange(seed, i, 89, 8, 96) + randRange(seed, i, 91, 10, 34) * age;
    const p = project({ x, y, z });
    px(ctx, p.x, p.y, u < 0.3 ? WHITE : RAMP[5], 1 - u);
  }
  // the set body throws a handful of glints as it lands
  if (model && t >= DONE) {
    const k = 1 - smooth(DONE, CLEAR, t);
    for (let i = 0; i < 8; i += 1) {
      const point = model.pixels[Math.min(model.pixels.length - 1, Math.floor(rand(seed, i, 93) * model.pixels.length))];
      const age = t - DONE;
      const life = randRange(seed, i, 95, 0.4, 0.9);
      if (age > life) continue;
      const u = age / life;
      sparkle(ctx, point.x, point.y - 1 - age * 10, Math.max(1, Math.round(2 * k * (1 - u))), RAMP[6], RAMP[5], 0.7 * (1 - u));
    }
  }
  // residual tip of the snapped column: a last few motes drift off the floor
  const tail = (t - SNAP) / (CLEAR - SNAP);
  if (t > SNAP && tail < 1) {
    for (let i = 0; i < 10; i += 1) {
      const at = SNAP + rand(seed, i, 97) * 0.3;
      const age = t - at;
      const life = randRange(seed, i, 99, 0.3, 0.7);
      if (age < 0 || age > life) continue;
      const x = feet.x + randRange(seed, i, 101, -8, 8);
      const y = feet.y + randRange(seed, i, 103, -8, 8);
      const z = 2 + 30 * age;
      const p = project({ x, y, z });
      px(ctx, p.x, p.y, RAMP[4], 0.7 * (1 - age / life));
    }
  }
  glowPx(ctx, base.x, base.y, 10, RAMP[4], 0.12 * (1 - smooth(SNAP, CLEAR, t)));
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times are clamped to the first frame; the one-shot is empty from its duration on, by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet } = resolveWorlds(options, time);
  const model = buildBody({ ...options, seed });
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [];

  // ---- ground: light pool, landing ripples, shockwaves, guide target
  items.push({
    id: "warp-in-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFloor(ctx, project, time, seed, feet);
    },
  });

  // ---- the column lives *behind* the target depth slot (upstream draws it in drawBack), so the body being
  // written inside it stays readable: far half of the rings, guide thread, column, column light, all at -1.
  items.push({
    id: "warp-in-rings-back",
    layer: "world",
    actor: "target",
    relativeOrder: -1,
    groundPoint,
    draw(ctx, project) {
      drawBeamRings(ctx, project, time, feet, false);
    },
  });
  items.push({
    id: "warp-in-guide",
    layer: "world",
    actor: "target",
    relativeOrder: -1,
    groundPoint,
    draw(ctx, project) {
      drawGuide(ctx, project, time, feet);
    },
  });
  items.push({
    id: "warp-in-beam",
    layer: "world",
    actor: "target",
    relativeOrder: -1,
    groundPoint,
    draw(ctx, project) {
      drawBeamColumn(ctx, project, time, seed, feet);
    },
  });
  items.push({
    id: "warp-in-beam-light",
    layer: "world",
    actor: "target",
    relativeOrder: -1,
    groundPoint,
    draw(ctx, project) {
      drawBeamLight(ctx, project, time, feet);
    },
  });
  // ---- near half of the rings rides in front of the target slot
  items.push({
    id: "warp-in-rings-front",
    layer: "world",
    actor: "target",
    relativeOrder: 1,
    groundPoint,
    draw(ctx, project) {
      drawBeamRings(ctx, project, time, feet, true);
    },
  });

  // ---- the arriving body: one takeover item while the host must not draw the pawn (upstream actorAlpha = 0)
  if (time < DONE) {
    if (model) {
      items.push({
        id: "warp-in-body",
        layer: "world",
        replaceActor: "target",
        draw(ctx, project) {
          drawBodyTakeover(ctx, project, time, model, seed, feet);
        },
      });
    } else {
      items.push({
        id: "warp-in-body-fallback",
        layer: "world",
        groundPoint,
        draw(ctx, project) {
          drawFallbackBody(ctx, project, time, seed, feet);
        },
      });
    }
  }

  // ---- gathering streaks, slam sparks, snap motes and the set-body glints
  items.push({
    id: "warp-in-sparks",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      drawParticles(ctx, project, time, seed, feet, model);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx scifi/warp-in, MIT) for the horizontal reference canvas. */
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

// ---- test/telemetry hooks (not part of the sample interface) -------------------------------------

/** Index of the screen row the scanline is crossing at time t (head -> feet). */
function scanRowAt(t, options = {}) {
  const model = buildBody(options);
  if (!model) return null;
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  return Math.round(model.bounds.minY + scanProgress(time) * Math.max(1, model.bounds.height - 1));
}

/** Per-pixel scan times, for the "written head -> toe" assertion. */
function rowTimes(options = {}) {
  const model = buildBody(options);
  if (!model) return [];
  return model.pixels.map((point) => ({ index: point.index, x: point.x, y: point.y, u: point.u, edge: point.edge, rowT: point.rowT }));
}

/** Visible takeover pixels at time t with the colour the takeover paints them (null = not yet written). */
function bodyPixelsAt(t, options = {}) {
  const model = buildBody(options);
  if (!model) return [];
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  return model.pixels
    .map((point) => {
      const age = time - point.rowT;
      return age < 0 ? null : { index: point.index, x: point.x, y: point.y, rowT: point.rowT, color: bodyColorAt(point, age) };
    })
    .filter(Boolean);
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    slam: SLAM,
    open: OPEN,
    scanStart: SCAN0,
    scanEnd: SCAN1,
    cool: COOL,
    done: DONE,
    close: CLOSE,
    snap: SNAP,
    snapEnd: SNAP_END,
    snapshotTime: SNAPSHOT_T,
    beamHeight: BEAM_HEIGHT,
    beamHalfWidth: BW,
  }),
  snapshotTime: SNAPSHOT_T,
  snapshotOf,
  buildBody,
  resolveWorlds,
  scanProgress,
  scanRowAt,
  beamWidthAt,
  beamStateAt,
  ringsAt,
  rowTimes,
  bodyPixelsAt,
  bodyColorAt,
  /** The screen x the column is drawn at (it must not change with z: that is the verticality invariant). */
  beamCenterX(options = {}, time = 0) {
    const { feet } = resolveWorlds(options, time);
    return { world: { x: feet.x, y: feet.y }, feet };
  },
  /** Every ring segment belongs to the far (<0) or near (>0) half of the target depth slot. */
  ringHalves(t) {
    return ringsAt(t).map((ring) => ({ t0: ring.t0, k: ring.k, z: ring.z }));
  },
});