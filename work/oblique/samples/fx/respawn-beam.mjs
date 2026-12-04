// Sample — pixelfx spawn/respawn-beam, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/spawn/respawn-beam.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see ../vendor/pixelfx/PROVENANCE.md; the beam follows Sprite Fusion's holy light,
// MIT). Beats kept: motes slide along the floor to the spot while a dotted guide line drops out of the sky; the
// pillar of light slams down on the spot, throwing floor sparks and a shock ring; a see-through column with
// hard bright edges and drifting strands stands on the spot; a white scan bar crosses the column and writes the
// body back in row by row (each row lands white-hot, edges lined with light, some rows glitching sideways for a
// frame or two before cooling to their own colours); when the body is set the beam lifts away bottom-first and
// the last motes rise out of the footprint. 2.5 s one-shot. Upstream `act.onBody`,
// `actorAlpha = t => (t < DONE + 0.04 ? 0 : 1)`, so the pawn is hidden until the write is complete.
//
// Oblique rebuild (C6 body-pixel rebuild + C2 vertical scan bar + C1 ground light):
//   * the target's visible pixels are fetched through `ctx.characterPixels("target", SNAPSHOT_T)` with the pose
//     committed at DONE + 0.04 (the exact pose the host resumes drawing when the takeover ends). One
//     `replaceActor: "target"` item owns the target slot while the pawn is hidden: blueprint outline, the
//     head→toe row write and the "set" rim flash;
//   * the scan runs **top-down** (dispatch spec): the white bar starts above the crown, crosses the body rows
//     one by one (the acceptance suite asserts `debug.scanRowAt(t)` is strictly monotone downward and that each
//     row's write time grows from crown to toe), and the column's rows are world-space billboards at
//     `project({ x: feet.x, y: feet.y, z })`, so the beam never drifts sideways with height;
//   * the column stands *behind* the target slot (upstream drawBack), the scan bar rides in front of the body
//     inside the takeover item; the floor hotspot / two shock rings / guide marker are ground-anchored on the
//     target's feet anchor; at DONE the beam lifts away bottom-first (its foot climbs off the floor) and the
//     remaining rising motes + floor glow fade out;
//   * every frame is a pure function of (t, seed, facing, resolveAnchor, characterPixels): hashed particles,
//     closed-form row times and beam geometry, so any seek gives the same frame.
//
// Fallback (host without the capability): no takeover item is emitted; the column + scan bar + particles carry
// the effect (`debug.snapshotOf(...).source === "fallback"`).

import { TAU, clamp, ease, lerp, mixHex, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, ellipseFill, glowPx, groundDisc, groundRing, linePx, pixel, px, rect, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/spawn/respawn-beam.js";

export const id = "respawn-beam";
export const name = "重生光柱";
export const referenceEffectId = "pixelfx:spawn/respawn-beam";
export const duration = 2.5;
export const loop = false;
export const defaultSeed = 12;
export const description =
  "地面光点滑向复活点、天际导引光丝落下；重生光柱砸落并炸出地面光斑与冲击环，白色扫描光带自上而下把身体逐行写回（新行白热、轮廓亮边、个别行抖动一帧再冷却成原色），1.39s 后恢复原精灵；光柱底部离地向上收走，余下上升光点与地面余光散尽。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "导引光丝/地面光点汇聚" },
  { t: 0.32, label: "光柱砸落/地面冲击环" },
  { t: 0.4, label: "扫描光带起扫（头顶）" },
  { t: 0.9, label: "身体写回过半" },
  { t: 1.35, label: "身体写完" },
  { t: 1.47, label: "光柱底部离地" },
  { t: 1.9, label: "余光/上升光点散尽" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const SLAM = 0.32; // the beam lands
const DROP = 0.07; // ...and extends down to the floor
const WRITE0 = 0.4; // the scan bar starts above the crown
const WRITE = 0.95; // writing the body takes this long
const DONE = WRITE0 + WRITE; // 1.35: the body is set
const LIFT = DONE + 0.12; // 1.47: the beam's foot lifts off the floor
const CLEAR = duration;
const BEAM_HEIGHT = 112;
const BW = 10; // beam half width in world x
/** actorAlpha turns back on at DONE + 0.04: the takeover must end exactly there. */
const RELEASE = DONE + 0.04;
/** The body pose is committed at RELEASE: the takeover ends on the pose the host resumes drawing. */
const SNAPSHOT_T = RELEASE;

// Upstream pixelfx `spawn/respawn-beam.js` default palette (MIT).
const RAMP = Object.freeze(["#061e1b", "#0c3e36", "#136a5a", "#1f9c80", "#45d1a8", "#a8f5d8", "#ffffff"]);
const WHITE = "#ffffff";
const SHADOW = "#04100e";

const easeInOutSine = (u) => (1 - Math.cos(Math.PI * clamp(u))) / 2;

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
 * The body being written back: every pixel gets the exact time the scan bar reaches its row (crown first,
 * eased like the original in-out sine bar) plus the hash glitch roll used while the row is fresh.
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
    // exact inverse of the eased top-down bar: row at body fraction u is written at WRITE0 + WRITE * asin-ish
    const rowT = WRITE0 + WRITE * (Math.acos(clamp(1 - 2 * u, -1, 1)) / Math.PI);
    return { index, x: point.x, y: point.y, color: point.color, u, edge, rowT, glitch: rand(seed, index, 3) };
  });
  return { source: snapshot.source, snapshotTime: SNAPSHOT_T, bounds: snapshot.bounds, pixels };
}

// ---- jump-safe timeline helpers ------------------------------------------------------------------

/** Eased bar progress 0..1 over WRITE0..DONE (top -> bottom). */
export const scanProgress = (t) => easeInOutSine(clamp((t - WRITE0) / WRITE));

/** Beam half width over time: appears as a lead-in, slams wide, hums, lifts and shrinks away. */
export function beamWidthAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time < SLAM - DROP) return 0;
  if (time < SLAM) return BW * 0.6;
  if (time < LIFT) return BW * (1 + 0.4 * Math.exp(-(time - SLAM) * 10)) * (0.92 + 0.08 * Math.sin(time * 40));
  return BW * (1 - ease.outCubic(clamp((time - LIFT) / 0.3)));
}

/**
 * World-space state of the column at time t: spans z ∈ [bottomZ, topZ] on the target's feet ground point.
 * After LIFT the foot of the column climbs off the floor (bottom-first retraction). Null when there is none.
 */
export function beamStateAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time < SLAM - DROP || time >= LIFT + 0.45) return null;
  const halfWidth = beamWidthAt(time);
  if (!(halfWidth > 0.2)) return null;
  const bottomZ = time < LIFT ? 0 : Math.min(BEAM_HEIGHT, 150 * ease.inCubic(clamp((time - LIFT) / 0.4)));
  if (bottomZ >= BEAM_HEIGHT - 0.5) return null;
  return { bottomZ, topZ: BEAM_HEIGHT, halfWidth };
}

/** Rising motes inside the standing column (the upstream STAR spawn). */
export function motesAt(t, seedInput, feet) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const seed = sanitizeSeed(seedInput, defaultSeed);
  const out = [];
  for (let i = 0; i < 26; i += 1) {
    const at = SLAM + rand(seed, i, 101) * (LIFT + 0.2 - SLAM);
    const age = time - at;
    const life = randRange(seed, i, 103, 0.35, 0.8);
    if (age < 0 || age > life) continue;
    const u = age / life;
    out.push({
      i,
      age,
      u,
      x: feet.x + randRange(seed, i, 105, -1.3, 1.3) * BW + Math.sin(age * 4 + rand(seed, i, 107) * TAU) * 1.2,
      y: feet.y + randRange(seed, i, 109, -2, 2),
      z: 2 + randRange(seed, i, 111, 40, 100) * u,
    });
  }
  return out;
}

// ---- target anchors ------------------------------------------------------------------------------

/** The target feet anchor at the queried time (the column stands on it). */
export function resolveWorlds(options = {}, time = 0) {
  const feet = anchorOf(options.resolveAnchor, "target", "feet", Number.isFinite(time) ? time : 0, { x: 82, y: -30, z: 0 });
  return { feet };
}

// ---- drawing: the floor (hotspot / shock rings / guide) ------------------------------------------

function drawFloor(ctx, project, t, seed, feet) {
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  // the guiding light: motes drawn along the floor and a small marker before the slam
  if (t < SLAM) {
    const k = smooth(0, SLAM * 0.7, t) * (1 - smooth(SLAM - DROP, SLAM, t) * 0.5);
    for (let i = 0; i < 8; i += 1) {
      const side = i % 2 ? -1 : 1;
      const d = randRange(seed, i, 41, 14, 30) * (1 - clamp(t / SLAM) * 0.4);
      const q = project({ x: feet.x + side * d, y: feet.y + randRange(seed, i, 43, -3, 3), z: 0 });
      px(ctx, q.x, q.y, RAMP[5], k * (0.5 + 0.5 * rand(seed, i, 45)));
    }
    groundRing(ctx, project, feet, { radius: 10 - 4 * k, color: RAMP[5], alpha: 0.8 * k, thickness: 1 });
    glowPx(ctx, base.x, base.y, 16, RAMP[4], 0.4 * k);
  }
  // the slam: a hot elliptical spot, a two-band shock ring and a short vertical glare
  const sk = (t - SLAM) / 0.45;
  if (sk > 0 && sk < 1) {
    const rx = 14 + 18 * ease.outCubic(sk);
    const ry = 3 + 1.5 * sk;
    for (let i = 0; i < 3; i += 1) {
      const rr = rx - i * 3;
      if (rr < 2) continue;
      ellipseFill(ctx, base.x, base.y + 0.5, rr, (rr / rx) * ry, i === 0 ? WHITE : i === 1 ? RAMP[6] : RAMP[5], (1 - sk) * (0.5 - i * 0.12));
    }
    glowPx(ctx, base.x, base.y - 2, Math.round(rx * 1.3), RAMP[5], 0.5 * (1 - sk));
  }
  for (let i = 0; i < 2; i += 1) {
    const k = (t - SLAM - 0.08 * i) / 0.5;
    if (k <= 0 || k >= 1) continue;
    const radius = 8 + (i ? 22 : 34) * ease.outCubic(k);
    groundRing(ctx, project, feet, { radius, color: i ? RAMP[5] : RAMP[6], alpha: 1.15 - k, thickness: Math.max(1, Math.round(3 * (1 - k))) });
  }
  // the lit pool under the standing column
  const on = smooth(SLAM, SLAM + 0.2, t) * (1 - smooth(LIFT + 0.2, CLEAR, t));
  if (on > 0.02) {
    groundDisc(ctx, project, feet, 26, {
      step: 2,
      alphaAt: (u) => 0.26 * on * (1 - u) * (1 - u),
      colorAt: () => RAMP[4],
    });
    groundDisc(ctx, project, feet, 9, { step: 1, alphaAt: (u) => 0.4 * on * (1 - u), colorAt: () => RAMP[5] });
    glowPx(ctx, base.x, base.y, 20, RAMP[5], 0.2 * on);
  }
  // residual glow after the column lifts away
  if (t > LIFT + 0.2) {
    const k = 1 - smooth(LIFT + 0.2, CLEAR, t);
    glowPx(ctx, base.x, base.y, 14, RAMP[3], 0.16 * k);
  }
}

// ---- drawing: the vertical column (screen-vertical billboard of world rows) -----------------------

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
  const half = Math.ceil(w) + 1;
  const writing = smooth(WRITE0 - 0.05, WRITE0 + 0.1, t) * (1 - smooth(DONE, LIFT, t));
  for (let Y = bottomY; Y >= topY; Y -= 1) {
    const z = (base.y - Y) / pxPerZ;
    const fill = 0.2 - 0.1 * writing;
    for (let dx = -half; dx <= half; dx += 1) {
      const q = Math.abs(dx + 0.5) / w;
      if (q > 1) continue;
      let color;
      let alpha = 1;
      if (q > 0.86) {
        // hard bright edges, shimmering white glints
        color = q > 0.94 && rand(seed, Math.round(z + dx * 7), Math.floor(t * 30)) < 0.7 ? WHITE : RAMP[5];
      } else {
        // the white-hot core only right at the slam, then a see-through column with dark strands
        const core = 1 - smooth(SLAM + 0.06, WRITE0 + 0.08, t);
        if (q < 0.7 * core) {
          let hot = q < 0.35 * core;
          for (let s = 0; s < 3; s += 1) {
            const off = (rand(seed, s, 113) - 0.5) * 0.9;
            if (Math.abs(dx / w - off - 0.05 * Math.sin(t * (1 + s) + z * 0.05)) < 0.05) hot = false;
          }
          color = hot ? WHITE : q < 0.5 * core ? RAMP[6] : RAMP[5];
        } else {
          let a = fill * (1.2 - q);
          color = RAMP[4];
          for (let s = 0; s < 3; s += 1) {
            const off = (rand(seed, s, 115) - 0.5) * 0.9;
            if (Math.abs(dx / w - off - 0.06 * Math.sin(t * (1 + s) + s * 7)) < 0.05) {
              a = 0.55 - 0.25 * writing;
              color = RAMP[5];
            }
          }
          alpha = a;
        }
      }
      if (alpha <= 0.03) continue;
      ditheredPx(ctx, centerX + dx, Y, color, alpha);
    }
  }
}

/** Light thrown by the column (kept out of the billboard item so its painted pixels stay an exact column). */
function drawBeamLight(ctx, project, t, feet) {
  const beam = beamStateAt(t);
  if (!beam) {
    if (t < SLAM && t > 0.04) {
      const head = BEAM_HEIGHT * (1 - ease.outCubic(clamp(t / (SLAM * 0.6))));
      const q = project({ x: feet.x, y: feet.y, z: head });
      glowPx(ctx, q.x, q.y, 10, RAMP[5], 0.5 * smooth(0.04, SLAM * 0.7, t));
    }
    return;
  }
  for (let z = beam.bottomZ; z <= beam.topZ; z += 8) {
    const p = project({ x: feet.x, y: feet.y, z });
    glowPx(ctx, p.x, p.y, Math.min(22, beam.halfWidth * 1.4 + 5), RAMP[4], 0.18);
  }
  const foot = project({ x: feet.x, y: feet.y, z: beam.bottomZ + 3 });
  glowPx(ctx, foot.x, foot.y, 16, RAMP[5], 0.4);
  // the vertical glare of the leading edges while it stands
  if (t >= SLAM && t - SLAM < 0.1) {
    const mid = project({ x: feet.x, y: feet.y, z: 40 });
    glowPx(ctx, mid.x, mid.y, 26, WHITE, 0.45 * (1 - (t - SLAM) / 0.1));
  }
}

// ---- drawing: the body written back (replaceActor: "target") --------------------------------------

function writeColor(point, age) {
  if (age < 0) return null;
  if (age < 0.05) return WHITE;
  if (age < 0.14) return RAMP[5];
  if (age < 0.3) return mixHex(point.color, RAMP[5], 0.5 * (1 - (age - 0.14) / 0.16));
  return point.color;
}

function drawScanBar(ctx, project, t, model, seed, feet) {
  const progress = scanProgress(t);
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const rowY = Math.round(model.bounds.minY - 2 + progress * (Math.max(1, model.bounds.height - 1) + 3));
  const w = Math.max(3, Math.round(beamWidthAt(t) * 1.1));
  // the bright rule across the column, hottest over the body, plus a glow line riding under it
  for (let dx = -w - 2; dx <= w + 2; dx += 1) {
    const X = Math.round(base.x) + dx;
    const u = Math.abs(dx) / (w + 3);
    ditheredPx(ctx, X, rowY, u < 0.35 ? WHITE : RAMP[5], 1 - u);
  }
  ditheredPx(ctx, base.x - w, rowY + 1, RAMP[4], 0.5);
  ditheredPx(ctx, base.x + w, rowY + 1, RAMP[4], 0.5);
  glowPx(ctx, base.x, rowY, 14, RAMP[5], 0.5);
  // a couple of glints jump off the bar
  for (let i = 0; i < 3; i += 1) {
    if (rand(seed, i, Math.floor(t * 30)) < 0.5) continue;
    sparkle(ctx, base.x + randRange(seed, i, 47, -w, w), rowY, 1 + (i === 0 ? 1 : 0), RAMP[6], RAMP[5], 0.5);
  }
}

function drawBodyTakeover(ctx, project, t, model, seed, feet) {
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  // the takeover owns the shadow while the host stops drawing the sprite
  const shadowK = smooth(WRITE0 - 0.15, DONE, t);
  if (shadowK > 0.02) {
    ellipseFill(ctx, base.x, base.y, 8, 3.5, SHADOW, 0.42 * shadowK);
    ellipseFill(ctx, base.x, base.y, 5, 2, SHADOW, 0.24 * shadowK);
  }
  // blueprint: the rows the bar has not reached yet show a faint silhouette, brightening as it approaches
  const progress = scanProgress(t);
  const rowY = model.bounds.minY + progress * Math.max(1, model.bounds.height - 1);
  for (const point of model.pixels) {
    const age = t - point.rowT;
    if (age < 0) {
      const lead = clamp(1 - (point.y - rowY) / 7);
      if (lead > 0.05) ditheredPx(ctx, point.x, point.y, RAMP[2], 0.35 * lead);
      continue;
    }
    // rows jump sideways for a frame or two as they land
    const glitch = age < 0.12 && rand(seed, point.y, Math.floor(t * 30) + 9) < 0.3 ? (rand(seed, point.y, 4) < 0.5 ? -2 : 2) : 0;
    const color = writeColor(point, age);
    if (!color) continue;
    style(ctx, color, 1);
    pixel(ctx, point.x + glitch, point.y);
    if (age < 0.3 && point.edge) {
      // a lit rim on the freshly written rows
      px(ctx, point.x + glitch, point.y, RAMP[6], 1);
    }
  }
  if (t >= WRITE0 && t <= DONE) drawScanBar(ctx, project, t, model, seed, feet);
  // set: the finished body flares round its rim
  const fk = (t - DONE) / 0.25;
  if (fk > 0 && fk < 1) {
    for (const point of model.pixels) {
      if (!point.edge) continue;
      if (rand(seed, point.index, 61) < 0.4) px(ctx, point.x, point.y, fk < 0.4 ? WHITE : RAMP[5], 1.2 - fk);
    }
    sparkle(ctx, model.bounds.minX + 6, model.bounds.minY + 6, Math.max(1, Math.round(6 * (1 - fk))), WHITE, RAMP[5], 0.5);
    glowPx(ctx, base.x, model.bounds.minY + 12, 22, RAMP[5], 0.3 * (1 - fk));
  }
}

/** Fallback (no characterPixels): the beam writes a light silhouette; no body takeover. */
function drawFallbackBody(ctx, project, t, seed, feet) {
  const base = project({ x: feet.x, y: feet.y, z: 0 });
  const k = t < RELEASE ? 1 : 1 - smooth(RELEASE, RELEASE + 0.4, t);
  if (k <= 0.02) return;
  if (t >= WRITE0 && t <= DONE) {
    const rowY = Math.round(base.y - 44 + scanProgress(t) * 44);
    rect(ctx, base.x - 8, rowY, 17, 1, WHITE, 0.7 * k);
    glowPx(ctx, base.x, rowY, 10, RAMP[5], 0.4 * k);
  }
  for (let i = 0; i < 42; i += 1) {
    const at = WRITE0 + rand(seed, i, 71) * (DONE - WRITE0);
    const age = t - at;
    const life = randRange(seed, i, 73, 0.25, 0.7);
    if (age < 0 || age > life) continue;
    const u = age / life;
    px(ctx, base.x + randRange(seed, i, 75, -8, 8), base.y - 2 - randRange(seed, i, 77, 8, 44) * u, u < 0.3 ? WHITE : RAMP[5], 1 - u);
  }
}

// ---- drawing: particles (slam sparks / dust / rising motes) --------------------------------------

function drawParticles(ctx, project, t, seed, feet) {
  // slam: hard sparks ripped along the floor and a couple of stars thrown high
  for (let i = 0; i < 40; i += 1) {
    const at = SLAM + rand(seed, i, 81) * 0.03;
    const age = t - at;
    const life = randRange(seed, i, 83, 0.25, 0.7);
    if (age < 0 || age > life) continue;
    const side = rand(seed, i, 85) < 0.5 ? -1 : 1;
    const speed = randRange(seed, i, 87, 35, 90);
    const x = feet.x + side * speed * age;
    const y = feet.y + randRange(seed, i, 89, -6, 6) * age;
    const z = 1 + randRange(seed, i, 91, 10, 90) * age - 190 * age * age;
    if (z < 0) continue;
    const q = project({ x, y, z });
    const u = age / life;
    px(ctx, q.x, q.y, u < 0.4 ? WHITE : u < 0.7 ? RAMP[6] : RAMP[5], 1 - u);
  }
  for (let i = 0; i < 12; i += 1) {
    const at = SLAM + rand(seed, i, 93) * 0.04;
    const age = t - at;
    const life = randRange(seed, i, 95, 0.5, 1);
    if (age < 0 || age > life) continue;
    const u = age / life;
    const x = feet.x + randRange(seed, i, 97, -BW, BW);
    const y = feet.y + randRange(seed, i, 99, -2, 2);
    const z = 2 + randRange(seed, i, 101, 20, 70) * age;
    const q = project({ x, y, z });
    sparkle(ctx, q.x, q.y, u < 0.5 ? 2 : 1, RAMP[6], RAMP[5], 1 - u);
  }
  // the motes rising inside the standing column
  for (const mote of motesAt(t, seed, feet)) {
    const q = project({ x: mote.x, y: mote.y, z: mote.z });
    px(ctx, q.x, q.y, mote.u < 0.3 ? WHITE : RAMP[5], 0.9 * (1 - mote.u * 0.6));
  }
  // after the column lifts: the last motes drift up out of the footprint
  if (t > LIFT) {
    for (let i = 0; i < 14; i += 1) {
      const at = LIFT + rand(seed, i, 111) * 0.3;
      const age = t - at;
      const life = randRange(seed, i, 113, 0.4, 0.8);
      if (age < 0 || age > life) continue;
      const u = age / life;
      const x = feet.x + randRange(seed, i, 115, -7, 7);
      const y = feet.y + randRange(seed, i, 117, -5, 5);
      const z = 2 + randRange(seed, i, 119, 10, 30) * age + 3;
      const q = project({ x, y, z });
      px(ctx, q.x, q.y, u < 0.3 ? RAMP[5] : RAMP[3], 1 - u);
    }
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet } = resolveWorlds(options, time);
  const model = buildBody({ ...options, seed });
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [];

  // ---- ground: guide marker, slam hotspot, shock rings, lit pool, residual glow
  items.push({
    id: "respawn-beam-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFloor(ctx, project, time, seed, feet);
    },
  });

  // ---- the column stands behind the target slot (upstream drawBack)
  items.push({
    id: "respawn-beam-column",
    layer: "world",
    actor: "target",
    relativeOrder: -1,
    groundPoint,
    draw(ctx, project) {
      drawBeamColumn(ctx, project, time, seed, feet);
    },
  });
  items.push({
    id: "respawn-beam-light",
    layer: "world",
    actor: "target",
    relativeOrder: -1,
    groundPoint,
    draw(ctx, project) {
      drawBeamLight(ctx, project, time, feet);
    },
  });

  // ---- the body being written back: takeover item while the host must not draw the pawn
  if (time < RELEASE) {
    if (model) {
      items.push({
        id: "respawn-beam-body",
        layer: "world",
        replaceActor: "target",
        draw(ctx, project) {
          drawBodyTakeover(ctx, project, time, model, seed, feet);
        },
      });
    } else {
      items.push({
        id: "respawn-beam-body-fallback",
        layer: "world",
        groundPoint,
        draw(ctx, project) {
          drawFallbackBody(ctx, project, time, seed, feet);
        },
      });
    }
  }

  // ---- slam sparks, rising motes, trailing light
  items.push({
    id: "respawn-beam-sparks",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      drawParticles(ctx, project, time, seed, feet);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx spawn/respawn-beam, MIT) for the horizontal reference canvas. */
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

/** Screen row the scan bar is crossing at time t (crown -> toe: it must only move down). */
function scanRowAt(t, options = {}) {
  const model = buildBody(options);
  if (!model) return null;
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  return Math.round(model.bounds.minY - 2 + scanProgress(time) * (Math.max(1, model.bounds.height - 1) + 3));
}

/** Per-pixel write times (the crown is written first, the toe last). */
function rowTimes(options = {}) {
  const model = buildBody(options);
  if (!model) return [];
  return model.pixels.map((point) => ({ index: point.index, x: point.x, y: point.y, u: point.u, edge: point.edge, rowT: point.rowT }));
}

/** Written body pixels at time t with the colour the takeover paints them. */
function bodyPixelsAt(t, options = {}) {
  const model = buildBody(options);
  if (!model) return [];
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  return model.pixels
    .map((point) => {
      const age = time - point.rowT;
      if (age < 0) return null;
      return { index: point.index, x: point.x, y: point.y, rowT: point.rowT, color: writeColor(point, age) };
    })
    .filter(Boolean);
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    slam: SLAM,
    drop: DROP,
    writeStart: WRITE0,
    write: WRITE,
    done: DONE,
    lift: LIFT,
    release: RELEASE,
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
  motesAt,
  rowTimes,
  bodyPixelsAt,
  writeColor,
  /** Mean write time per screen row, sorted crown -> toe (the write must be top-down). */
  writeTrend(options = {}) {
    const times = rowTimes(options);
    if (!times.length) return null;
    const rows = new Map();
    for (const point of times) {
      const row = rows.get(point.y) ?? { sum: 0, n: 0 };
      row.sum += point.rowT;
      row.n += 1;
      rows.set(point.y, row);
    }
    const list = [...rows.entries()].map(([y, row]) => ({ y, rowT: row.sum / row.n })).sort((a, b) => a.y - b.y);
    return { rows: list.length, topWrite: list[0].rowT, bottomWrite: list.at(-1).rowT, delta: list.at(-1).rowT - list[0].rowT };
  },
});