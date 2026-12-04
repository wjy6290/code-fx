// Sample - pixelfx ice/freeze, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/ice/freeze.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT - see PROVENANCE.md). Beats kept from the original: frost lines race in along the floor
// and climb the body pixel by pixel (edges first), a faceted crystal block crystallizes round the body pane by
// pane, light slides across the faces while it holds, cracks walk out from the core, a white frame, the block
// bursts into tumbling shards, the ice runs off the character top-down and the floor frost melts. 4 s one-shot,
// target-relative (upstream `act.onBody` + actor 2).
//
// Oblique rebuild:
//   * the victim's visible pixels are fetched once per frame through `ctx.characterPixels("target", SNAPSHOT_T)`
//     (the pose is committed at 0.45 s - the same "body freezes in fear" moment the original does; per-frame
//     breathing would make the frost front jitter ±1 px while the pane lattice is frozen). A single
//     `replaceActor: "target"` item redraws those pixels with the ice tint / white front / top-down thaw;
//   * the crystal block is a real world-space faceted shell around the target's feet anchor: 20 vertical panes
//     with a crown of three points, projected through the host so the oblique camera squashes the depth for free.
//     Panes behind the body (`y < 0` side) attach with `relativeOrder: -1`, panes in front (`y > 0`) with `+1`;
//     the front panes are dithered glass (opaque pixels on a Bayer mask) so the frozen body stays readable
//     through the block instead of being hidden;
//   * the floor frost / rime crystals / cold pool are ground-plane geometry at the target's feet; the racing
//     frost lines are two world streaks converging on the foot print; burst shards become world items with their
//     own ground point + z arc, so they sort against the character instead of being glued to it;
//   * every frame is a pure function of (t, seed, facing, resolveAnchor, characterPixels): the per-pixel frost
//     reach key and the crack walks are hashed from (seed, index), so jumping to any beat gives the same frame.
//
// Fallback (host without the capability): the block still forms and bursts, but the body is left to the host and
// a pure particle burst is emitted instead of the takeover (`debug.snapshotOf(...).source === "fallback"`).

import { TAU, clamp, ease, luma, mixHex, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, ellipseFill, glowPx, groundDisc, groundRing, linePx, pixel, projectWorld, px, rect, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/ice/freeze.js";

export const id = "freeze";
export const name = "冰封";
export const referenceEffectId = "pixelfx:ice/freeze";
export const duration = 4;
export const loop = false;
export const defaultSeed = 5;
export const description =
  "目标受击点所在身体被逐像素冻住：霜线沿地面从两侧窜入脚下、霜缘从脚向头顶爬升（轮廓先冻），世界空间里 20 面冰棱窗格由下往上依次结晶把角色裹住，光在棱面上扫过、裂痕扩散、白闪后整块冰炸成带 z 弧线的碎片，冰壳自上而下融化，地面霜壳最后褪去。";

export const keyframes = Object.freeze([
  { t: 0.08, label: "霜线窜入/霜缘爬升" },
  { t: 0.66, label: "冰壳结晶" },
  { t: 1.4, label: "棱面流光/冻结保持" },
  { t: 2.28, label: "裂痕扩散" },
  { t: 2.48, label: "白闪" },
  { t: 2.72, label: "冰壳炸裂/融化" },
  { t: 3.4, label: "地面霜壳消退" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const SNAP = 0.16; // frost lines race in along the floor to the feet
const CLIMB = [0.14, 0.62]; // ...and climb the character
const SEAL = 0.6; // the block crystallizes, pane by pane
const SWEEPS = [1.12, 1.82]; // light slides across the faces while it holds
const CRACK = 2.2;
const CRACK2 = 2.34;
const FLASH = 2.46;
const BURST = 2.52;
const THAW = 0.36;
const MELT = [2.95, 3.7];
const CLEAR = duration;

/** The body pose is committed here: from now on the target is a frozen corpse and must not breathe. */
const SNAPSHOT_T = 0.45;

// ---- palette (upstream pixelfx ice/freeze default ramp, MIT) --------------------------------------
const RAMP = Object.freeze(["#151a3d", "#212f6b", "#2c58aa", "#3a8bd8", "#62c8f4", "#a6ecff", "#dcfbff", "#ffffff"]);
const WHITE = "#ffffff";
const SHADOW = "#0a1020";

// ---- world-space crystal geometry (local offsets from the target's feet anchor) --------------------
const BW = 17; // half width, world x
const BD = 10; // half depth, world y
const BH = 26; // straight wall height, world z
const CROWN_BACK = 52; // back crown apex z
const CROWN_FRONT = 48; // front crown apex z (nearer, so it reads a little shorter in the oblique view)

const v = (x, y, z) => [x, y, z];
const MIRROR_X = -1;

/** 20 panes of the faceted shell: crystallize floor-up, back panes behind the body, front panes in front. */
export const PANES = Object.freeze(
  [
    // back wall (y = -BD), four straight panes + three crown panes
    { key: "b0", verts: [v(-BW, -BD, 0), v(-6, -BD, 0), v(-6, -BD, BH), v(-BW, -BD, BH)], lit: 0.32 },
    { key: "b1", verts: [v(-6, -BD, 0), v(0, -BD, 0), v(0, -BD, BH), v(-6, -BD, BH)], lit: 0.5 },
    { key: "b2", verts: [v(0, -BD, 0), v(6, -BD, 0), v(6, -BD, BH), v(0, -BD, BH)], lit: 0.56 },
    { key: "b3", verts: [v(6, -BD, 0), v(BW, -BD, 0), v(BW, -BD, BH), v(6, -BD, BH)], lit: 0.34 },
    { key: "b4", verts: [v(-BW, -BD, BH), v(-6, -BD, BH), v(0, -BD, CROWN_BACK), v(-11, -BD, CROWN_BACK - 10)], lit: 0.62 },
    { key: "b5", verts: [v(-6, -BD, BH), v(6, -BD, BH), v(11, -BD, CROWN_BACK - 10), v(0, -BD, CROWN_BACK)], lit: 0.78 },
    { key: "b6", verts: [v(6, -BD, BH), v(BW, -BD, BH), v(11, -BD, CROWN_BACK - 10)], lit: 0.44 },
    // front wall (y = +BD)
    { key: "f0", verts: [v(-BW, BD, 0), v(-6, BD, 0), v(-6, BD, BH - 2), v(-BW, BD, BH - 2)], lit: 0.58 },
    { key: "f1", verts: [v(-6, BD, 0), v(0, BD, 0), v(0, BD, BH - 2), v(-6, BD, BH - 2)], lit: 0.74 },
    { key: "f2", verts: [v(0, BD, 0), v(6, BD, 0), v(6, BD, BH - 2), v(0, BD, BH - 2)], lit: 0.68 },
    { key: "f3", verts: [v(6, BD, 0), v(BW, BD, 0), v(BW, BD, BH - 2), v(6, BD, BH - 2)], lit: 0.52 },
    { key: "f4", verts: [v(-BW, BD, BH - 2), v(-6, BD, BH - 2), v(0, BD, CROWN_FRONT), v(-11, BD, CROWN_FRONT - 10)], lit: 0.86 },
    { key: "f5", verts: [v(-6, BD, BH - 2), v(6, BD, BH - 2), v(11, BD, CROWN_FRONT - 10), v(0, BD, CROWN_FRONT)], lit: 1 },
    { key: "f6", verts: [v(6, BD, BH - 2), v(BW, BD, BH - 2), v(11, BD, CROWN_FRONT - 10)], lit: 0.72 },
    // left / right side walls, split into a back half and a front half so the depth split stays honest
    { key: "l0", verts: [v(-BW, -BD, 0), v(-BW, 0, 0), v(-BW, 0, BH), v(-BW, -BD, BH)], lit: 0.66 },
    { key: "l1", verts: [v(-BW, 0, 0), v(-BW, BD, 0), v(-BW, BD, BH - 2), v(-BW, 0, BH)], lit: 0.9 },
    { key: "r0", verts: [v(BW, -BD, 0), v(BW, 0, 0), v(BW, 0, BH), v(BW, -BD, BH)], lit: 0.4 },
    { key: "r1", verts: [v(BW, 0, 0), v(BW, BD, 0), v(BW, BD, BH - 2), v(BW, 0, BH)], lit: 0.6 },
    // slanted top faces (the plane of the crown, read from the fixed camera)
    { key: "t0", verts: [v(-BW, -BD, BH), v(-BW, BD, BH - 2), v(0, BD, CROWN_FRONT), v(0, -BD, CROWN_BACK)], lit: 0.7 },
    { key: "t1", verts: [v(BW, -BD, BH), v(BW, BD, BH - 2), v(0, BD, CROWN_FRONT), v(0, -BD, CROWN_BACK)], lit: 0.54 },
  ].map((pane, index) => {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const [x, y, z] of pane.verts) {
      cx += x;
      cy += y;
      cz += z;
    }
    const n = pane.verts.length;
    cx /= n;
    cy /= n;
    cz /= n;
    const near = cy > 0.01;
    // crystallize from the floor up: the centroid height maps onto 0.02..0.32 s after SEAL
    return Object.freeze({
      ...pane,
      index,
      near,
      cx,
      cy,
      cz,
      at: SEAL + 0.02 + 0.3 * clamp(cz / CROWN_BACK),
      tint: RAMP[2 + Math.round(pane.lit * 3)],
      alpha: 0.16 + 0.12 * pane.lit,
      // how far the light sweep is when it crosses this pane (the upstream 2-D "d")
      sweepD: clamp((cx + 0.55 * cz) / (BW * 2 + 0.55 * CROWN_BACK) + 0.5),
    });
  }),
);

const FROST_FEATHERS = 26;

// ---- the host's character-pixel snapshot (frozen body) --------------------------------------------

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
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : RAMP[6] });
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
 * The frozen body model: every snapshot pixel gets a hash-ragged reach time (floor -> crown, rim a beat early),
 * the ice colour it turns into, and feather ticks where the frost spills over the outline.
 */
export function buildBody(options = {}) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length) return null;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { minX, minY, height, width } = snapshot.bounds;
  const cell = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
  const spanY = Math.max(1, height - 1);
  const pixels = snapshot.pixels.map((point, index) => {
    const u = (point.y - minY) / spanY; // 0 at the crown, 1 at the feet
    const down = 1 - u; // 0 at the feet, 1 at the crown
    const edge =
      !cell.has(`${point.x},${point.y - 1}`) ||
      !cell.has(`${point.x},${point.y + 1}`) ||
      !cell.has(`${point.x - 1},${point.y}`) ||
      !cell.has(`${point.x + 1},${point.y}`);
    const ragged = 0.045 * (rand(seed, index, 3) - 0.5) + 0.02 * rand(seed, index, 7);
    const reach = CLIMB[0] + (CLIMB[1] - CLIMB[0]) * Math.pow(down, 0.85) + ragged - (edge ? 0.018 : 0);
    // map the body colour onto the ice ramp by brightness (upstream `iceOf`): dark cloth -> deep blue,
    // lit skin/metal -> pale cyan, so the frozen silhouette reads as ice instead of a washed-out sprite
    const l = luma(point.color);
    const stop = clamp(1 + Math.round(l * 4.4), 1, 5);
    const ice = mixHex(RAMP[stop], RAMP[Math.min(7, stop + 1)], 0.35 + 0.3 * rand(seed, index, 11));
    const rim = mixHex(RAMP[Math.min(6, stop + 2)], WHITE, 0.35 + 0.25 * rand(seed, index, 13));
    return {
      index,
      x: point.x,
      y: point.y,
      color: point.color,
      ice,
      rim,
      edge,
      u,
      down,
      reach: clamp(reach, CLIMB[0] - 0.05, CLIMB[1] + 0.06),
    };
  });
  // rime feathers: outline pixels once the frost has passed grow 1-3 px ticks outward
  const feathers = [];
  for (const point of pixels) {
    if (!point.edge) continue;
    if (rand(seed, point.index, 17) > 0.4) continue;
    const dx = !cell.has(`${point.x - 1},${point.y}`) ? -1 : !cell.has(`${point.x + 1},${point.y}`) ? 1 : rand(seed, point.index, 19) < 0.5 ? -1 : 1;
    const dy = !cell.has(`${point.x},${point.y - 1}`) ? -1 : rand(seed, point.index, 23) < 0.5 ? -1 : 0;
    feathers.push({
      x: point.x,
      y: point.y,
      dx,
      dy,
      len: 1 + Math.floor(rand(seed, point.index, 29) * 2.6),
      at: point.reach + 0.05,
    });
  }
  return { source: snapshot.source, snapshotTime: SNAPSHOT_T, bounds: snapshot.bounds, pixels, feathers };
}

// ---- jump-safe helpers ---------------------------------------------------------------------------

/** Frost front in body-row space: 0 at the feet, 1 at the crown (analytic closed form of the climb). */
export const frostFrontAt = (t) => clamp((t - CLIMB[0]) / (CLIMB[1] - CLIMB[0]));

/** 0..1 thaw progress after the burst (ice runs off from the top down). */
const thawAt = (t) => (t < BURST ? -1 : ease.inQuad(clamp((t - BURST) / THAW)) * 1.25 - 0.08);

/** 0..1 light-sweep brightness on one pane at time t. */
const sweepAt = (t, d) => {
  let g = 0;
  for (const s0 of SWEEPS) g = Math.max(g, Math.sin(Math.PI * clamp((t - s0 - d * 0.32) / 0.13)));
  return g;
};

/** The block jolt: a single-frame shake at CRACK and an alternating shiver just before the flash. */
const joltAt = (t) => {
  if (t >= CRACK && t < CRACK + 0.06) return 1;
  if (t >= CRACK2 && t < FLASH) return Math.floor(t * 40) % 2 ? 1 : -1;
  return 0;
};

/** Target anchors at the committed snapshot time (feet on the floor, chest for the light core). */
export function resolveWorlds(options = {}) {
  const resolveAnchor = options.resolveAnchor;
  const feetFallback = { x: 82, y: -30, z: 0 };
  const feet = anchorOf(resolveAnchor, "target", "feet", SNAPSHOT_T, feetFallback);
  const core = anchorOf(resolveAnchor, "target", "hit", SNAPSHOT_T, { x: feet.x, y: feet.y, z: 14 });
  return { feet, core };
}

// ---- screen-space polygon fill / stroke helpers --------------------------------------------------

/** Fill a projected polygon with an ordered-dither coverage mask (0..1); returns painted pixel count. */
export function fillPolyDither(ctx, pts, color, coverage) {
  if (!Array.isArray(pts) || pts.length < 3 || coverage <= 0.02) return 0;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  let painted = 0;
  const y0 = Math.ceil(minY);
  const y1 = Math.floor(maxY);
  for (let y = y0; y <= y1; y += 1) {
    const xs = [];
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
        xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.ceil(xs[k]);
      const x1 = Math.floor(xs[k + 1]);
      for (let x = x0; x <= x1; x += 1) {
        if (coverage < 0.97 && bayer(x, y) >= coverage) continue;
        style(ctx, color, 1);
        ctx.fillRect(x, y, 1, 1);
        painted += 1;
      }
    }
  }
  return painted;
}

/** Stroke a projected polygon's edges with 1-px lines. */
function strokePoly(ctx, pts, color, alpha = 1) {
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    linePx(ctx, a.x, a.y, b.x, b.y, color, alpha);
  }
}

const paneToScreen = (project, base, pane, jx = 0) =>
  pane.verts.map(([x, y, z]) => project({ x: base.x + x + jx, y: base.y + y, z }));

// ---- drawing: the frozen body (replaceActor: "target") -------------------------------------------

function drawTargetShadow(ctx, project, feet, t) {
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  const fade = 1 - smooth(BURST + THAW, BURST + THAW + 0.5, t);
  if (fade <= 0.02) return;
  ellipseFill(ctx, p.x, p.y, 8, 3.5, SHADOW, 0.42 * fade);
  ellipseFill(ctx, p.x, p.y, 5, 2, SHADOW, 0.24 * fade);
}

/** Colour of one surviving body pixel (charge/frost-front/white-frame/thaw colouring). */
function survivorColor(point, t, front, aboveGone) {
  if (t < FLASH) {
    const age = t - point.reach;
    if (age < 0) return point.color;
    if (age < 0.016) return WHITE;
    if (age < 0.045) return RAMP[6];
    const d = point.down - front; // >0 means above the climbing front (frost has not reached it yet)
    if (d > 0.02) return point.color;
    if (aboveGone && d > -0.06) return RAMP[6];
    return point.edge ? point.rim : point.ice;
  }
  if (t < BURST) return point.edge ? RAMP[6] : WHITE;
  return point.edge ? RAMP[6] : point.ice; // thawing: white leading rows handled by the caller
}

function drawFrozenBody(ctx, project, t, model, feet, core) {
  const coreP = project(core);
  drawTargetShadow(ctx, project, feet, t);
  // the cold core lights up from inside while the frost climbs
  if (t < FLASH) {
    const k = t < CLIMB[1] ? clamp((t - CLIMB[0]) / (CLIMB[1] - CLIMB[0])) : 1;
    if (k > 0) {
      glowPx(ctx, coreP.x, coreP.y, 22, RAMP[4], 0.26 * k);
      glowPx(ctx, coreP.x, coreP.y, 10, RAMP[6], 0.2 * k);
    }
  }
  const front = frostFrontAt(t);
  const thaw = thawAt(t);
  const alive = new Set();
  const surviving = [];
  for (const point of model.pixels) {
    if (point.u < thaw) continue; // melted off the top
    surviving.push(point);
    alive.add(`${point.x},${point.y}`);
  }
  const shiver = t >= FLASH && t < BURST ? (Math.floor(t * 40) % 2 ? 1 : -1) : 0;
  for (const point of surviving) {
    const aboveGone = !alive.has(`${point.x},${point.y - 1}`);
    let color = survivorColor(point, t, front, aboveGone);
    if (t >= BURST && point.u < thaw + 0.045) color = RAMP[6]; // the white leading edge of the melt
    style(ctx, color, 1);
    pixel(ctx, point.x + shiver, point.y);
    // a cold glint on the frost front and on the rim as it turns
    if (t < BURST && point.edge && Math.abs(point.u - front) < 0.05) {
      style(ctx, WHITE, 0.9);
      pixel(ctx, point.x + shiver, point.y);
    }
  }
  // rime feathers stand out from the silhouette once their pixel has frozen
  for (const feather of model.feathers) {
    if (t < feather.at || t >= BURST) break;
    const L = Math.round(feather.len * clamp((t - feather.at) / 0.08));
    for (let j = 1; j <= L; j += 1) {
      px(ctx, feather.x + feather.dx * j, feather.y + feather.dy * j, j === L ? WHITE : RAMP[6], 0.95);
    }
  }
  // light rides the climbing front up the body
  if (t >= CLIMB[0] && t < CLIMB[1]) {
    const rowY = Math.round(model.bounds.maxY - front * Math.max(1, model.bounds.height - 1));
    const k = Math.sin(Math.PI * clamp((t - CLIMB[0]) / (CLIMB[1] - CLIMB[0])));
    rect(ctx, model.bounds.minX - 3, rowY, model.bounds.width + 6, 1, RAMP[6], 0.4 * k);
    glowPx(ctx, coreP.x, rowY, 16, RAMP[4], 0.18 * k);
    // frost front sparks: a few chips thrown off the climbing edge
    for (let i = 0; i < 5; i += 1) {
      const at = CLIMB[0] + rand(model.seed ?? 0, i, 81) * (CLIMB[1] - CLIMB[0]);
      const age = t - at;
      if (age < 0 || age > 0.3) continue;
      const u = clamp((at - CLIMB[0]) / (CLIMB[1] - CLIMB[0]));
      const sx = model.bounds.minX + rand(model.seed ?? 0, i, 83) * model.bounds.width;
      const sy = model.bounds.maxY - u * model.bounds.height - age * 14;
      px(ctx, sx + age * 18, sy, age < 0.08 ? WHITE : RAMP[5], 1 - age / 0.3);
    }
  }
  // the flash: white frame before the block bursts
  if (t >= FLASH && t < BURST + 0.16) {
    const k = clamp((t - FLASH) / 0.22);
    const fade = 1 - smooth(FLASH, BURST + 0.16, t);
    glowPx(ctx, coreP.x, coreP.y, 34, RAMP[6], 0.7 * (1 - k));
    glowPx(ctx, coreP.x, coreP.y, 14, WHITE, 0.55 * (1 - k));
    sparkle(ctx, coreP.x, coreP.y, Math.max(1, Math.round(9 * fade)), RAMP[6], RAMP[4], 0.8 * fade);
  }
  // the last ice drips off the feet while the floor frost melts
  if (t >= BURST) {
    for (let i = 0; i < 8; i += 1) {
      const at = BURST + rand(model.seed ?? 0, i, 91) * THAW;
      const age = t - at;
      if (age < 0 || age > 0.5) continue;
      px(ctx, model.bounds.minX + 2 + rand(model.seed ?? 0, i, 93) * (model.bounds.width - 4), model.bounds.maxY - 2 + age * 26, RAMP[5], 1 - age / 0.5);
    }
  }
}

/** Fallback (no characterPixels): a pure frost burst around the chest anchor, no body takeover. */
function drawFallbackBody(ctx, project, t, seed, feet, core) {
  const coreP = project(core);
  const k = t < BURST ? smooth(0, CLIMB[1], t) : 1 - smooth(BURST, BURST + 0.5, t);
  if (k > 0.02) {
    glowPx(ctx, coreP.x, coreP.y, 26, RAMP[4], 0.32 * k);
    glowPx(ctx, coreP.x, coreP.y, 12, RAMP[6], 0.2 * k);
  }
  for (let i = 0; i < 70; i += 1) {
    const spawnT = rand(seed, i, 31) * CLIMB[1];
    const age = t - spawnT;
    const life = randRange(seed, i, 33, 0.6, 1.6);
    if (age < 0 || age > life) continue;
    const angle = rand(seed, i, 37) * TAU;
    const speed = randRange(seed, i, 39, 8, 30);
    const x = coreP.x + Math.cos(angle) * speed * age;
    const y = coreP.y + Math.sin(angle) * speed * 0.7 * age - 18 * age;
    const rem = 1 - age / life;
    px(ctx, x, y, rem > 0.5 ? RAMP[6] : rem > 0.25 ? RAMP[5] : RAMP[3], rem < 0.35 ? rem / 0.35 : 1);
  }
  // the white frame + shard spray still read without the body takeover
  if (t >= BURST) {
    const age = t - BURST;
    for (let i = 0; i < 40; i += 1) {
      const life = randRange(seed, i, 41, 0.5, 1.3);
      if (age > life) continue;
      const angle = rand(seed, i, 43) * TAU;
      const speed = randRange(seed, i, 47, 40, 120);
      const x = coreP.x + Math.cos(angle) * speed * age;
      const y = coreP.y + Math.sin(angle) * speed * 0.6 * age - 60 * age + 90 * age * age;
      px(ctx, x, y, age / life < 0.4 ? WHITE : RAMP[5], 1 - age / life);
    }
  }
  const feetP = project({ x: feet.x, y: feet.y, z: 0 });
  glowPx(ctx, feetP.x, feetP.y, 20, RAMP[4], 0.16 * (t < 1 ? smooth(0, 0.3, t) : 1 - smooth(MELT[0], MELT[1], t)));
}

// ---- drawing: the crystal block ------------------------------------------------------------------

function drawPane(ctx, project, base, pane, t) {
  if (t >= BURST) return;
  if (t < pane.at - 0.08) return;
  const jx = joltAt(t) * 0.6;
  const pts = paneToScreen(project, base, pane, jx);
  // a face seen edge-on (the left/right walls under an x-preserving projection) has no area: only outline it
  let span = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    span += a.x * b.y - b.x * a.y;
  }
  const edgeOn = Math.abs(span) < 12;
  const white = t >= FLASH;
  if (t >= pane.at && !edgeOn) {
    const age = t - pane.at;
    const fresh = 1 - clamp((age - 0.03) / 0.1);
    const g = sweepAt(t, pane.sweepD) * (0.35 + 0.65 * pane.lit);
    const color = white ? WHITE : g > 0.72 ? RAMP[6] : pane.tint;
    const coverage = white ? 0.9 : clamp(pane.alpha + 0.18 * fresh + 0.1 * g, 0.14, 0.62);
    fillPolyDither(ctx, pts, color, coverage);
    // the pane's edges: outline lit where it faces up/left, pale inner edges, white while fresh
    for (let i = 0; i < pane.verts.length; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pane.verts.length];
      const edgeLit = pane.near ? pane.lit : pane.lit * 0.72;
      const edgeColor = white ? WHITE : fresh > 0.6 || g > 0.55 ? WHITE : edgeLit > 0.62 ? RAMP[6] : edgeLit > 0.36 ? RAMP[5] : RAMP[4];
      linePx(ctx, a.x, a.y, b.x, b.y, edgeColor, white ? 1 : 0.9);
    }
    if (g > 0.06 && !edgeOn) {
      // the light sweep leaves a hot glint in the middle of the pane
      const c = pts.reduce((acc, p) => ({ x: acc.x + p.x / pts.length, y: acc.y + p.y / pts.length }), { x: 0, y: 0 });
      sparkle(ctx, c.x, c.y, Math.round(2 + 3 * g), RAMP[6], RAMP[5], 0.5 * g);
    }
  } else if (t < pane.at) {
    // a pane about to set: its first corner traces the outline, a bead of light runs round it
    const prog = clamp((t - (pane.at - 0.08)) / 0.08);
    const left = prog * pane.verts.reduce((s, p, i) => s + Math.hypot(p[0] - pane.verts[(i + 1) % pane.verts.length][0], p[2] - pane.verts[(i + 1) % pane.verts.length][2]), 0);
    let acc = 0;
    let head = pts[0];
    for (let i = 0; i < pane.verts.length && acc < left; i += 1) {
      const a = pane.verts[i];
      const b = pane.verts[(i + 1) % pane.verts.length];
      const L = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      const take = Math.min(L, left - acc);
      const pa = pts[i];
      const pb = pts[(i + 1) % pts.length];
      const q = { x: pa.x + ((pb.x - pa.x) * take) / L, y: pa.y + ((pb.y - pa.y) * take) / L };
      linePx(ctx, pa.x, pa.y, q.x, q.y, WHITE, 1);
      head = q;
      acc += L;
    }
    glowPx(ctx, head.x, head.y, 6, RAMP[6], 0.55);
  }
}

/** The crack walks out from the front-face core: hash-random 2-D walks in the pane plane. */
export function crackLines(seed, count, steps, stepLen, startZ) {
  const out = [];
  for (let c = 0; c < count; c += 1) {
    let x = randRange(seed, c, 101, -2.5, 2.5);
    let z = startZ + randRange(seed, c, 103, -2, 2);
    let angle = rand(seed, c, 105) * TAU;
    const points = [{ x, z }];
    for (let s = 0; s < steps; s += 1) {
      angle += randRange(seed, c * 37 + s, 107, -0.9, 0.9);
      const len = stepLen * randRange(seed, c * 41 + s, 109, 0.7, 1.3);
      x += Math.cos(angle) * len;
      z += Math.sin(angle) * len * 0.9;
      points.push({ x: clamp(x, -BW + 1, BW - 1), z: clamp(z, 2, BH + 4) });
    }
    out.push(points);
  }
  return out;
}

function drawCracks(ctx, project, base, t, seed) {
  if (t < CRACK || t >= BURST) return;
  const sets = [
    { start: CRACK, speed: 150, count: 4, steps: 5, len: 4.5, z: BH * 0.62, color: RAMP[6] },
    { start: CRACK2, speed: 190, count: 7, steps: 8, len: 5.5, z: CROWN_FRONT - 8, color: WHITE },
  ];
  for (const set of sets) {
    if (t < set.start) continue;
    const grow = (t - set.start) * set.speed;
    for (const walk of crackLines(seed, set.count, set.steps, set.len, set.z)) {
      let acc = 0;
      let px0 = null;
      for (let i = 0; i < walk.length; i += 1) {
        const p = walk[i];
        const q = project({ x: base.x + p.x, y: base.y + BD, z: p.z });
        if (px0) {
          const segLen = Math.hypot(q.x - px0.x, q.y - px0.y);
          if (acc + segLen > grow) {
            const u = (grow - acc) / (segLen || 1);
            const end = { x: px0.x + (q.x - px0.x) * u, y: px0.y + (q.y - px0.y) * u };
            linePx(ctx, px0.x, px0.y, end.x, end.y, set.color, 1);
            acc = grow;
            break;
          }
          linePx(ctx, px0.x, px0.y, q.x, q.y, set.color, 1);
          acc += segLen;
        }
        px0 = q;
      }
    }
    // light leaks out of the cracks
    const leak = clamp((t - set.start) / 0.2);
    if (leak > 0) glowPx(ctx, project({ x: base.x, y: base.y + BD, z: set.z }).x, project({ x: base.x, y: base.y + BD, z: set.z }).y, 20, RAMP[5], 0.3 * leak * (1 - smooth(BURST, BURST + 0.2, t)));
  }
}

// ---- drawing: burst shards (world items, z arc + gravity) ----------------------------------------

/** State of one burst shard at time t: translation, in-plane spin, remaining life. */
export function shardAt(pane, t, seed) {
  const age = t - BURST;
  const life = randRange(seed, pane.index, 61, 0.95, 1.4);
  if (age < 0 || age > life) return null;
  const dx = pane.cx;
  const d = Math.hypot(dx, pane.cz - BH * 0.45) || 1;
  const speed = randRange(seed, pane.index, 63, 24, 62) * (1.25 - Math.min(0.45, Math.abs(pane.cy) / BD) * 0.2);
  const vx = (dx / d) * speed + randRange(seed, pane.index, 67, -10, 10);
  const vz = randRange(seed, pane.index, 69, 30, 70);
  const vy = pane.cy * randRange(seed, pane.index, 71, 0.8, 1.6);
  const g = 200;
  // the pane centre falls back to the floor: z(t) = z0 + vz t - g t^2 / 2, landing at z = 3
  const tLand = (vz + Math.sqrt(Math.max(0, vz * vz + 2 * g * (pane.cz - 3)))) / g;
  const landed = age >= tLand;
  const flight = Math.min(age, tLand);
  return {
    pane,
    age,
    life,
    landed,
    x: pane.cx + vx * flight,
    y: pane.cy + vy * flight,
    z: Math.max(3, pane.cz + vz * flight - 0.5 * g * flight * flight),
    spin: randRange(seed, pane.index, 73, -2.6, 2.6) * age,
    alpha: age > life - 0.3 ? clamp((life - age) / 0.3) : 1,
  };
}

const rotateXZ = (x, z, a) => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - z * s, x * s + z * c];
};

function drawShard(ctx, project, base, pane, state) {
  const pts = pane.verts.map(([x, y, z]) => {
    const [rx, rz] = rotateXZ(x - pane.cx, z - pane.cz, state.spin);
    return project({ x: base.x + pane.cx + rx + state.x, y: base.y + pane.cy + state.y + y * 0.15, z: Math.max(0, state.z + rz) });
  });
  fillPolyDither(ctx, pts, pane.near ? pane.tint : RAMP[3], pane.near ? 0.9 : 0.7);
  strokePoly(ctx, pts, state.age < 0.12 ? WHITE : RAMP[6], state.alpha);
}

/** The particle spray of the burst (sparks, flakes, vapour, glints) as one world item. */
function drawBurstSpray(ctx, project, base, t, seed) {
  const age = t - BURST;
  if (age < 0 || age > 1.5) return;
  const origin = project({ x: base.x, y: base.y, z: BH * 0.5 });
  // 40 sparks / shards skipping over the floor
  for (let i = 0; i < 40; i += 1) {
    const life = randRange(seed, i, 111, 0.4, 1.2);
    if (age > life) continue;
    const a = rand(seed, i, 113) * TAU;
    const sp = randRange(seed, i, 115, 40, 130);
    const x = base.x + Math.cos(a) * sp * age;
    const y = base.y + Math.sin(a) * sp * 0.5 * age;
    const z = randRange(seed, i, 117, 6, BH + 12) + randRange(seed, i, 119, 20, 90) * age - 120 * age * age;
    const p = project({ x, y, z: Math.max(0, z) });
    px(ctx, p.x, p.y, age / life < 0.35 ? WHITE : age / life < 0.7 ? RAMP[6] : RAMP[5], 1 - age / life);
  }
  // the white flash light
  const k = clamp(1 - age / 0.3);
  if (k > 0) {
    glowPx(ctx, origin.x, origin.y, 54, WHITE, 0.7 * k);
    glowPx(ctx, origin.x, origin.y, 30, RAMP[5], 0.5 * k);
  }
  // flakes drifting down
  for (let i = 0; i < 22; i += 1) {
    const life = randRange(seed, i, 121, 0.8, 1.5);
    if (age > life) continue;
    const a = rand(seed, i, 123) * TAU;
    const sp = randRange(seed, i, 125, 10, 50);
    const x = base.x + Math.cos(a) * sp * age;
    const y = base.y + Math.sin(a) * sp * 0.6 * age;
    const z = randRange(seed, i, 127, 8, BH + 6) - randRange(seed, i, 129, 14, 40) * age;
    const p = project({ x, y, z: Math.max(0, z) });
    px(ctx, p.x, p.y, i % 3 ? RAMP[6] : WHITE, 0.8 * (1 - age / life));
  }
  // vapour puffs rolling off the foot print
  for (let i = 0; i < 14; i += 1) {
    const at = BURST + rand(seed, i, 131) * 0.25;
    const a = t - at;
    if (a < 0 || a > 0.9) continue;
    const s = rand(seed, i, 133) < 0.5 ? -1 : 1;
    const x = base.x + s * randRange(seed, i, 135, 2, 20) + s * 26 * a;
    const y = base.y + randRange(seed, i, 137, -3, 3);
    const z = randRange(seed, i, 139, 1, 6) + 8 * a;
    const p = project({ x, y, z });
    glowPx(ctx, p.x, p.y, 4 + 4 * a, RAMP[5], 0.12 * (1 - a / 0.9));
  }
}

// ---- drawing: the floor frost --------------------------------------------------------------------

function drawFloor(ctx, project, t, seed, feet) {
  const out = 1 - smooth(MELT[0], MELT[1], t);
  if (out <= 0.02) return;
  // the cold bloom under the ice: a dithered disc on the floor plane
  const cold = smooth(0.02, SEAL, t) * out;
  const bloom = smooth(CLIMB[0], SEAL, t) * (1 - smooth(BURST, BURST + 0.6, t));
  if (cold > 0) {
    groundDisc(ctx, project, feet, 30, {
      step: 2,
      alphaAt: (u) => (0.1 + 0.12 * (1 - u)) * cold,
      colorAt: (u) => (u < 0.45 ? RAMP[2] : RAMP[3]),
    });
  }
  // frost crust on the floor: a ragged ring at the feet, rime dots spilling outward
  const crust = smooth(0.02, SEAL, t) * out;
  if (crust > 0) {
    const radius = 6 + 16 * smooth(0.02, SNAP + 0.3, t);
    for (let i = 0; i < 40; i += 1) {
      const a = rand(seed, i, 141) * TAU;
      const r = radius * (0.55 + 0.45 * rand(seed, i, 143));
      const q = project({ x: feet.x + Math.cos(a) * r, y: feet.y + Math.sin(a) * r * 0.85, z: 0 });
      const c = rand(seed, i, 145);
      px(ctx, q.x, q.y, c < 0.3 ? WHITE : c < 0.7 ? RAMP[6] : RAMP[5], crust * (0.55 + 0.45 * rand(seed, i, 147)));
    }
    groundRing(ctx, project, feet, { radius: 12, color: RAMP[5], alpha: 0.34 * crust, thickness: 1 });
    groundRing(ctx, project, feet, { radius: 20, color: RAMP[3], alpha: 0.22 * crust, thickness: 1 });
  }
  // the two frost lines race in from both sides during SNAP
  if (t < SNAP) {
    const d = 38 * (1 - t / SNAP);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i += 1) {
        const trail = d + i * 2.4;
        const z = 0;
        const q = project({ x: feet.x + side * trail, y: feet.y + rand(seed, i + (side > 0 ? 10 : 0), 151) * 6 - 3, z });
        px(ctx, q.x, q.y, i === 0 ? WHITE : i < 3 ? RAMP[6] : RAMP[5], 1 - i * 0.12);
      }
    }
  }
  // the cold light pool brightens while the block holds
  if (bloom > 0) {
    const p = project({ x: feet.x, y: feet.y, z: 0 });
    glowPx(ctx, p.x, p.y, 30, RAMP[4], 0.18 * bloom * (0.85 + 0.15 * Math.sin(t * 3)));
    glowPx(ctx, p.x, p.y, 14, RAMP[6], 0.12 * bloom);
  }
}

/** Rime crystals standing up from the crust (world layer: they have height). */
function drawRime(ctx, project, t, seed, feet) {
  if (t < 0.06 || t >= BURST + 0.4) return;
  const out = 1 - smooth(BURST, BURST + 0.4, t);
  const crust = smooth(0.02, SEAL, t) * out;
  if (crust <= 0.02) return;
  for (let i = 0; i < FROST_FEATHERS; i += 1) {
    const a = (i / FROST_FEATHERS) * TAU + rand(seed, i, 161) * 0.4;
    const r = randRange(seed, i, 163, 5, 19);
    const h = randRange(seed, i, 165, 1, 4) * crust;
    const x = feet.x + Math.cos(a) * r;
    const y = feet.y + Math.sin(a) * r * 0.85;
    const top = project({ x, y, z: h });
    const base = project({ x, y, z: 0 });
    linePx(ctx, base.x, base.y, top.x, top.y, i % 3 ? RAMP[5] : RAMP[6], 0.55 * crust);
    if (h > 2) px(ctx, top.x, top.y, WHITE, 0.6 * crust);
  }
}

// ---- sample contract -----------------------------------------------------------------------------

function paneGroupItems(t) {
  if (t < SEAL - 0.08 || t >= BURST) return { back: null, front: null };
  return {
    back: PANES.filter((pane) => !pane.near),
    front: PANES.filter((pane) => pane.near),
  };
}

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet, core } = resolveWorlds(options);
  const model = buildBody({ ...options, seed });
  if (model) model.seed = seed;
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [];

  // ---- ground layer: cold bloom / frost crust / racing lines / melting pool
  items.push({
    id: "freeze-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFloor(ctx, project, time, seed, feet);
    },
  });

  // ---- rime crystals (height above the floor)
  items.push({
    id: "freeze-rime",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      drawRime(ctx, project, time, seed, feet);
    },
  });

  // ---- the frozen body takeover (or the legacy-host fallback burst)
  if (model) {
    items.push({
      id: "freeze-body",
      layer: "world",
      replaceActor: "target",
      draw(ctx, project) {
        drawFrozenBody(ctx, project, time, model, feet, core);
      },
    });
  } else {
    items.push({
      id: "freeze-body-burst",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFallbackBody(ctx, project, time, seed, feet, core);
      },
    });
  }

  // ---- the crystal block: far panes behind the body, near panes in front of it
  const groups = paneGroupItems(time);
  if (groups.back) {
    items.push({
      id: "freeze-block-back",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: -1,
      draw(ctx, project) {
        for (const pane of groups.back) drawPane(ctx, project, feet, pane, time);
      },
    });
  }
  if (groups.front) {
    items.push({
      id: "freeze-block-front",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        for (const pane of groups.front) drawPane(ctx, project, feet, pane, time);
      },
    });
  }

  // ---- cracks on the front face (after SEAL, before the burst)
  if (time >= CRACK && time < BURST) {
    items.push({
      id: "freeze-cracks",
      layer: "world",
      groundPoint,
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawCracks(ctx, project, feet, time, seed);
      },
    });
  }

  // ---- burst: one world item per shard, plus the particle spray
  if (time >= BURST) {
    for (const pane of PANES) {
      const state = shardAt(pane, time, seed);
      if (!state) continue;
      items.push({
        id: `freeze-shard-${pane.key}`,
        layer: "world",
        groundPoint: { x: feet.x + state.x, y: feet.y + state.y },
        draw(ctx, project) {
          drawShard(ctx, project, feet, pane, state);
        },
      });
    }
    if (time < BURST + 1.5) {
      items.push({
        id: "freeze-burst-spray",
        layer: "world",
        groundPoint,
        draw(ctx, project) {
          drawBurstSpray(ctx, project, feet, time, seed);
        },
      });
    }
  }

  return items;
}

/** Side-view original player (vendored pixelfx ice/freeze, MIT) for the horizontal reference canvas. */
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

function reproduceModel(options) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  return buildBody({ ...options, seed });
}

/** Frost-reach time for one body pixel (telemetry: the climb is bottom-up). */
function reachTimes(options = {}) {
  const model = reproduceModel(options);
  if (!model) return [];
  return model.pixels.map((point) => ({ index: point.index, x: point.x, y: point.y, u: point.u, reach: point.reach, edge: point.edge }));
}

/** How much of the frozen body is left at time t (thaw runs top-down after the burst). */
function survivalAt(t, options = {}) {
  const model = reproduceModel(options);
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const thaw = thawAt(time);
  if (!model) return { source: "fallback", t: time, count: 0, pixels: [], minY: null, maxY: null };
  const pixels = model.pixels.filter((point) => point.u >= thaw);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of pixels) {
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  return { source: model.source, t: time, thaw, count: pixels.length, minY: pixels.length ? minY : null, maxY: pixels.length ? maxY : null };
}

/** Colours the body takeover paints for one pixel (before the block covers it). */
function bodyPixelsAt(t, options = {}) {
  const model = reproduceModel(options);
  if (!model) return [];
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const thaw = thawAt(time);
  const front = frostFrontAt(time);
  const alive = new Set(model.pixels.map((p) => `${p.x},${p.y}`));
  return model.pixels
    .filter((point) => point.u >= thaw)
    .map((point) => {
      const aboveGone = !alive.has(`${point.x},${point.y - 1}`);
      return { x: point.x, y: point.y, u: point.u, color: survivorColor(point, time, front, aboveGone) };
    });
}

/** Shard states at time t (world offsets from the feet anchor + landing state). */
function shardsAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  return PANES.map((pane) => {
    const state = shardAt(pane, t, seed);
    return state ? { key: pane.key, near: pane.near, x: state.x, y: state.y, z: state.z, landed: state.landed, age: state.age } : null;
  }).filter(Boolean);
}

function crackCountAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const sets = [
    { start: CRACK, speed: 150, count: 4, steps: 5, len: 4.5, z: BH * 0.62 },
    { start: CRACK2, speed: 190, count: 7, steps: 8, len: 5.5, z: CROWN_FRONT - 8 },
  ];
  let points = 0;
  for (const set of sets) {
    if (time < set.start) continue;
    const grow = (time - set.start) * set.speed;
    for (const walk of crackLines(seed, set.count, set.steps, set.len, set.z)) {
      let acc = 0;
      for (let i = 0; i < walk.length; i += 1) {
        if (i > 0) {
          const a = walk[i - 1];
          const b = walk[i];
          acc += Math.hypot(b.x - a.x, b.z - a.z);
        }
        if (acc <= grow) points += 1;
        else break;
      }
    }
  }
  return points;
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    snap: SNAP,
    climbStart: CLIMB[0],
    climbEnd: CLIMB[1],
    seal: SEAL,
    sweeps: SWEEPS,
    crack: CRACK,
    crack2: CRACK2,
    flash: FLASH,
    burst: BURST,
    thaw: THAW,
    melt: MELT,
    snapshotTime: SNAPSHOT_T,
  }),
  panes: PANES,
  snapshotTime: SNAPSHOT_T,
  snapshotOf,
  buildBody,
  frostFrontAt,
  thawAt,
  resolveWorlds,
  fillPolyDither,
  crackLines,
  shardAt,
  reachTimes,
  survivalAt,
  bodyPixelsAt,
  shardsAt,
  crackCountAt,
  /** Which panes belong to which side of the target depth slot at time t. */
  paneGroups(t) {
    const groups = paneGroupItems(t);
    return { back: groups.back ? groups.back.map((p) => p.key) : [], front: groups.front ? groups.front.map((p) => p.key) : [] };
  },
  /** The committed body snapshot exactly as the sample sees it (host capability required). */
  snapshotBounds(options = {}) {
    const model = reproduceModel(options);
    return model ? model.bounds : null;
  },
});
