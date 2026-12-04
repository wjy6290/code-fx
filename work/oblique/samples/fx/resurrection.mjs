// Sample — pixelfx holy/resurrection, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/holy/resurrection.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: light pours down on the fallen, life climbs back up the
// body from the feet (ash -> white-hot seam -> gold -> the body's own colours), the body flashes white, wings of
// light unfold and beat once, a halo forms around the head, the wings scatter into feathers, the halo melts into
// rising motes and everything clears. 4.8 s one-shot, target-relative.
//
// Oblique rebuild:
//   * the fallen target is taken over by one `replaceActor: "target"` world item **only during the rebuild**
//     (0 -> 1.75 s): it paints the host's own committed body pixels — ash-grey while fallen, then the climbing
//     life seam (white-hot band, golden healing band, heat-cooled band, original colours at the crown), the white
//     flash and the cool-down. From 1.75 s on the takeover is gone and the scene host draws the original sprite
//     again ("the end restores the original pawn"), so the effect does not leave a recoloured corpse behind;
//   * the light column is a world item anchored on the target's feet: it is drawn as a vertical projected column
//     (the horizontal position comes straight from `project(feet)`), with the pour head descending, six shimmering
//     rays, falling light streaks and rising motes; the floor pool, the landing line and the expanding band are
//     ground-layer world content;
//   * the wings are two mirror-symmetric world items (left/right) folded at the shoulders then unfolding, with the
//     upstream one-beat downstroke and a feather-by-feather scatter; the halo is a billboard ring floating 47
//     design px above the feet (upstream `HY = -47`) — the brief's "wings/halo at z" world content;
//   * the whole frame is a pure function of (t, seed, facing, resolveAnchor, characterPixels): every phase is
//     queried analytically from t, so seeking straight to 4.2 s matches a linear replay.
//
// Fallback (host without `characterPixels`): the rebuild takeover is skipped and the light column / wings / halo /
// floor carry the effect; the host keeps drawing its sprite the whole time.

import { TAU, clamp, lerp, mixHex, luma, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { ellipseFill, glowPx, groundRing, linePx, px, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/holy/resurrection.js";

export const id = "resurrection";
export const name = "圣光复活";
export const referenceEffectId = "pixelfx:holy/resurrection";
export const duration = 4.8;
export const loop = false;
export const defaultSeed = 5;
export const description =
  "圣光自天而降落在倒下的目标脚边：生命自脚底向上爬回身体（灰烬→白热缝→金色→原色），白光一闪后身体复原；肩后展开一对光翼、头顶聚出光环，一次振翅后羽翼散成落羽，光环化为上升光点，地面留光池与光带。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "光柱倾泻/落地" },
  { t: 0.7, label: "生命自脚底爬升" },
  { t: 1.15, label: "白光复原" },
  { t: 1.6, label: "光翼展开/光环成形" },
  { t: 2.25, label: "振翅" },
  { t: 3.1, label: "羽翼散落" },
  { t: 4.5, label: "余晖散尽" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const POUR = 0.34; // the light reaches the floor
const CL0 = 0.5; // life starts climbing the body
const CL1 = 1.15; // life reaches the crown; white flash
const W0 = 1.1; // the wings start unfolding
const H0 = 1.24; // the halo starts forming
const H1 = 1.5; // the halo closes
const B0 = 1.95; // the wingbeat: raise
const B1 = 2.25;
const B2 = 2.37; // the hard downstroke
const B3 = 2.8;
const SC = 2.95; // the wings start scattering, tips first
const GONE = 3.85; // the wings / burst are gone
/** The rebuild takeover ends here (upstream stops recolouring the body at CL1 + 0.6). */
const RESTORE_T = 1.75;
const SNAPSHOT_T = 0.3;
const CLEAR = duration;

const TOP_PX = 92; // the shaft top above the feet (upstream `TOP = -140` on a canvas twice as tall)
const HALO_PX = 33; // the halo centre above the feet (upstream `HY = -47` on a taller body): just above the crown
const HALO_RX = 7;
const HALO_RY = 2.4;

// ---- palettes (upstream pixelfx holy/_lib.js GOLD / ASH, MIT) ------------------------------------
const GOLD = Object.freeze(["#3b1d2a", "#7a3a2c", "#c4652e", "#f0a040", "#ffd25e", "#fff0a0", "#fffbe0", "#ffffff"]);
const ASH = Object.freeze(["#16131c", "#26222f", "#3a3546", "#524c5e", "#6e6878", "#8c8796"]);
const WING = Object.freeze([GOLD[2], GOLD[3], GOLD[4], GOLD[5], GOLD[6], "#ffffff"]);
const WHITE = "#ffffff";

const easeInOutSine = (u) => (1 - Math.cos(Math.PI * clamp(u))) / 2;
const easeOutCubic = (u) => 1 - Math.pow(1 - clamp(u), 3);
const easeInCubic = (u) => clamp(u) * clamp(u) * clamp(u);
const easeOutBack = (u, s = 1.7) => 1 + (s + 1) * Math.pow(clamp(u) - 1, 3) + s * Math.pow(clamp(u) - 1, 2);
const easeInQuad = (u) => clamp(u) * clamp(u);

/** A colour mapped onto a ramp by its brightness (upstream `toneOf`). */
const toneOf = (ramp, color, lift = 0) => ramp[clamp(Math.floor((luma(color) * 1.1 + lift) * ramp.length), 0, ramp.length - 1)];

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
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : ASH[4] });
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
  const cell = new Set(pixels.map((point) => `${point.x},${point.y}`));
  const rim = pixels.filter(
    (point) => !cell.has(`${point.x},${point.y - 1}`) || !cell.has(`${point.x},${point.y + 1}`) || !cell.has(`${point.x - 1},${point.y}`) || !cell.has(`${point.x + 1},${point.y}`),
  );
  const out = [];
  for (const point of pixels) {
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const key = `${point.x + dx},${point.y + dy}`;
      if (!cell.has(key) && !out.some((other) => other.x === point.x + dx && other.y === point.y + dy)) out.push({ x: point.x + dx, y: point.y + dy });
    }
  }
  const rows = new Map();
  for (const point of pixels) {
    if (!rows.has(point.y)) rows.set(point.y, []);
    rows.get(point.y).push(point.x);
  }
  return {
    source: "characterPixels",
    actorId: "target",
    time: Number.isFinite(snapshot.time) ? snapshot.time : SNAPSHOT_T,
    pixels,
    rim,
    out,
    rows,
    cell,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

/** The committed fallen-body frame; a host without the capability returns a fallback marker. */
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
  return Object.freeze({ source: "fallback", actorId: "target", time: SNAPSHOT_T, pixels: Object.freeze([]), rim: Object.freeze([]), out: Object.freeze([]), rows: new Map(), cell: new Set(), bounds: null });
}

// ---- the rebuild (life climbs the body bottom-up) -------------------------------------------------

/** The climbing life seam in committed-body screen rows: feet row -> crown row (upstream `climbY`). */
export function climbRowAt(t, options = {}) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length) return null;
  return climbRowFrom(snapshot, clamp(t, 0, CLEAR));
}

function climbRowFrom(snapshot, time) {
  const u = easeInOutSine(clamp((time - CL0) / (CL1 - CL0)));
  return lerp(snapshot.bounds.maxY, snapshot.bounds.minY - 2, u);
}

/** Colour of one fallen-body pixel during the rebuild (upstream `body()` recolor rules). */
export function rebuildColor(pixelColor, y, t, climbRow) {
  const time = clamp(t, 0, CLEAR);
  if (time < CL1) {
    const d = y - climbRow;
    if (d < -0.5) return toneOf(ASH, pixelColor); // still dead
    if (d < 0.5) return WHITE; // the white-hot life seam
    if (d < 1.5) return GOLD[6];
    const k = Math.exp(-(d - 1.5) / 4) * 0.7;
    return k > 0.08 ? mixHex(pixelColor, GOLD[5], k) : pixelColor; // warmth fading into the healed body
  }
  // the hero frame: the body flashes white, then cools through gold back to itself
  const u = time - CL1;
  if (u < 0.06) return WHITE;
  if (u < 0.45) return mixHex(pixelColor, GOLD[5], 0.55 * Math.pow(1 - u / 0.45, 2));
  return pixelColor;
}

/** How many body pixels have been reclaimed by life at t (0 = all ash, total = fully rebuilt). */
export function rebuildStatsAt(t, options = {}) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length) return { source: "fallback", total: 0, rebuilt: 0, ash: 0, climbRow: null };
  const time = clamp(t, 0, CLEAR);
  const climbRow = climbRowAt(time, options);
  let rebuilt = 0;
  if (time >= CL0) {
    for (const point of snapshot.pixels) if (point.y > climbRow - 1.5) rebuilt += 1;
  }
  return { source: snapshot.source, total: snapshot.pixels.length, rebuilt, ash: snapshot.pixels.length - rebuilt, climbRow, flash: time >= CL1 && time < CL1 + 0.06 };
}

// ---- the wingbeat ---------------------------------------------------------------------------------

/** The one wingbeat (upstream `beat`): slow raise, hard fast downstroke, recovery that overshoots a touch. */
export function beat(t) {
  const time = clamp(t, 0, CLEAR);
  if (time < B0) return 0;
  if (time < B1) return -0.34 * easeInOutSine((time - B0) / (B1 - B0));
  if (time < B2) return lerp(-0.34, 0.66, easeInQuad((time - B1) / (B2 - B1)));
  return 0.66 * (1 - easeOutBack((time - B2) / (B3 - B2), 1.3));
}

// wing geometry, from its shoulder: the arm folded and spread, then each feather
// [where along the arm 0..1, angle spread, length, width, kind]: 0 primary, 1 secondary, 2 covert
const SHOULDER_X = 4;
const SHOULDER_Y = -20;
const ARM_OPEN = Object.freeze([[0, 0], [7, -9], [15, -19], [20, -27]]);
const ARM_FOLD = Object.freeze([[0, 0], [2, -2], [3, -3], [4, -3]]);
const QUILLS = Object.freeze([
  [0.14, 1.35, 11, 2.6, 1], [0.26, 1.12, 14, 2.8, 1], [0.38, 0.88, 17, 3, 1], [0.5, 0.62, 19, 3.1, 1], [0.62, 0.35, 21, 3.2, 1], [0.72, 0.08, 23, 3.3, 1],
  [0.8, -0.2, 26, 3.4, 0], [0.85, -0.45, 29, 3.5, 0], [0.9, -0.72, 31, 3.6, 0], [0.95, -1, 30, 3.6, 0], [1, -1.3, 26, 3.4, 0],
  [0.22, 1.2, 7, 2.2, 2], [0.34, 0.98, 8, 2.3, 2], [0.46, 0.75, 9, 2.4, 2], [0.58, 0.5, 10, 2.5, 2], [0.7, 0.22, 10, 2.5, 2], [0.81, -0.1, 11, 2.6, 2], [0.92, -0.5, 11, 2.6, 2],
]);
const FLEX = Object.freeze([1, 0.5, 0.3]);

/** Point at fraction s along a polyline (upstream `along`). */
function along(points, s) {
  let total = 0;
  const lengths = [];
  for (let i = 1; i < points.length; i += 1) {
    lengths[i - 1] = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    total += lengths[i - 1];
  }
  let d = s * total;
  for (let i = 0; i < lengths.length; i += 1) {
    if (d <= lengths[i] || i === lengths.length - 1) {
      const f = lengths[i] ? clamp(d / lengths[i]) : 0;
      return [lerp(points[i][0], points[i + 1][0], f), lerp(points[i][1], points[i + 1][1], f)];
    }
    d -= lengths[i];
  }
  return points[points.length - 1];
}

/** Per-quill scatter beat: outer feathers leave last (upstream `off`). */
export function quillScatterAt() {
  const reach = QUILLS.map(([s, ang, len]) => {
    const base = along(ARM_OPEN, s);
    return Math.hypot(base[0] + Math.cos(ang) * len, base[1] + Math.sin(ang) * len);
  });
  const far = Math.max(...reach);
  return QUILLS.map(([s, ang, len, wid, kind], i) => ({
    s,
    ang,
    len,
    wid,
    kind,
    fold: 1.45 + (i % 6) * 0.04,
    open: kind === 0 ? 0.06 + (s - 0.8) * 0.45 : kind === 1 ? s * 0.06 : 0.03 + s * 0.05,
    off: [SC + (1 - reach[i] / far) * 0.2, SC + (1 - reach[i] / far) * 0.2],
  }));
}

/** The quill state of one wing at t: base point, angle, length, whether it is still attached. */
export function quillsAt(t, side, options = {}) {
  const time = clamp(t, 0, CLEAR);
  if (time < W0) return [];
  const oa = easeOutBack(clamp((time - W0) / 0.4), 1.6);
  const rot = beat(time);
  const om = (beat(time) - beat(time - 0.03)) / 0.03;
  const arm = ARM_FOLD.map((fold, i) => [lerp(fold[0], ARM_OPEN[i][0], oa), lerp(fold[1], ARM_OPEN[i][1], oa)]);
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const place = ([x, y]) => [side * (SHOULDER_X + x * cr - y * sr), SHOULDER_Y + x * sr + y * cr];
  const scatter = quillScatterAt();
  const a0 = smooth(W0, W0 + 0.1, time);
  const out = [];
  for (let i = 0; i < QUILLS.length; i += 1) {
    const quill = QUILLS[i];
    const meta = scatter[i];
    const off = meta.off[side > 0 ? 0 : 1];
    const attached = time < off + 0.05;
    const openness = easeOutBack(clamp((time - (W0 + meta.open)) / 0.42), 2);
    const base = place(along(arm, quill[0]));
    const angle = lerp(meta.fold, quill[1], openness) + rot - clamp(om * 0.045 * FLEX[quill[4]], -0.5, 0.5);
    out.push({
      i,
      kind: quill[4],
      baseX: base[0],
      baseY: base[1],
      angle: side > 0 ? angle : Math.PI - angle,
      len: quill[2] * lerp(0.3, 1, openness),
      wid: quill[3],
      alpha: a0,
      hot: time < W0 + meta.open + 0.07 || time >= off,
      attached,
      arm,
    });
  }
  return out;
}

/** A feather of light in design space (simplified from the upstream `feather` helper). */
function drawFeather(ctx, x, y, angle, len, wid, ramp, alpha, side, hot) {
  if (len < 1.5 || alpha <= 0.02) return;
  const n = ramp.length;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const x1 = x + ca * len;
  const y1 = y + sa * len;
  const pad = wid + 1.2;
  const h = hot > 0.5;
  const edge = h ? ramp[n - 3] : ramp[n - 5];
  const lead = h ? WHITE : ramp[n - 2];
  const B = h ? [WHITE, WHITE, ramp[n - 2]] : [ramp[n - 2], ramp[n - 3], ramp[n - 4]];
  for (let py = Math.round(Math.min(y, y1) - pad); py <= Math.round(Math.max(y, y1) + pad); py += 1) {
    for (let pxx = Math.round(Math.min(x, x1) - pad); pxx <= Math.round(Math.max(x, x1) + pad); pxx += 1) {
      const dx = pxx - x;
      const dy = py - y;
      const u = (dx * ca + dy * sa) / len;
      if (u < 0 || u > 1.05) continue;
      const v = (-dx * sa + dy * ca) * side;
      const av = Math.abs(v);
      const w = wid * Math.sqrt(clamp((u - 0.02) / 0.22)) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (u - 0.55) / 0.47), 2)));
      const lim = v < 0 ? w * 0.42 : w;
      const fade = u < 0.72 ? 1 : 1 - (u - 0.72) * 1.6;
      if (av < 0.5 && u < 0.9) {
        px(ctx, pxx, py, u < 0.5 ? WHITE : B[0], alpha);
        continue;
      }
      if (av > lim + 0.05 || w < 0.5) continue;
      if (lim - av < 1) {
        px(ctx, pxx, py, v > 0 ? (u > 0.85 ? B[2] : edge) : lead, alpha * Math.max(0, fade));
        continue;
      }
      if (u < 0.72) {
        px(ctx, pxx, py, u < 0.38 ? B[0] : B[1], alpha);
        continue;
      }
      px(ctx, pxx, py, B[2], alpha * Math.max(0, fade));
    }
  }
}

/** Draw one wing (world item): feathers, the bone of light along the arm, the wing tip glow. */
function drawWing(ctx, project, t, feet, side) {
  const time = clamp(t, 0, CLEAR);
  if (time < W0) return;
  const foot = project({ x: feet.x, y: feet.y, z: 0 });
  const quills = quillsAt(time, side);
  if (!quills.length) return;
  const order = [...quills].sort((a, b) => b.angle - a.angle);
  for (const feather of order) if (feather.kind !== 2 && feather.attached) drawFeather(ctx, foot.x + feather.baseX, foot.y + feather.baseY, feather.angle, feather.len, feather.wid, WING, feather.alpha, side, feather.hot ? 1 : 0);
  for (const feather of order) if (feather.kind === 2 && feather.attached) drawFeather(ctx, foot.x + feather.baseX, foot.y + feather.baseY, feather.angle, feather.len, feather.wid, WING, feather.alpha, side, feather.hot ? 1 : 0);
  // the leading edge: a white bone of light with a gold underside
  const attached = quills.filter((feather) => feather.attached);
  if (!attached.length) return;
  if (attached.length > quills.length * 0.5) {
    const arm = attached[0].arm;
    let prev = null;
    for (const [lx, ly] of arm) {
      const point = { x: foot.x + side * (SHOULDER_X + lx), y: foot.y + SHOULDER_Y + ly };
      if (prev) linePx(ctx, prev.x, prev.y, point.x, point.y, GOLD[5], attached[0].alpha);
      prev = point;
    }
    if (prev) px(ctx, prev.x, prev.y, WHITE, attached[0].alpha);
  }
  // the wing light
  const k = attached.length / quills.length;
  glowPx(ctx, foot.x + side * 28, foot.y - 36, 34, GOLD[4], 0.2 * attached[0].alpha * k);
  // the tips leave trails of light as the wing comes down
  if (time > B1 + 0.03 && time < B2 + 0.14) {
    for (const index of [6, 8, 10]) {
      const feather = quills[index];
      if (!feather) continue;
      const fade = 1 - smooth(B2, B2 + 0.14, time);
      for (let j = 0; j < 8; j += 1) {
        const tt = Math.max(B1 + 0.01, time - j * 0.012);
        const past = quillsAt(tt, side)[index];
        if (!past) continue;
        const x = foot.x + past.baseX + Math.cos(past.angle) * (past.len - 1);
        const y = foot.y + past.baseY + Math.sin(past.angle) * (past.len - 1);
        px(ctx, x, y, j < 2 ? WHITE : j < 4 ? GOLD[6] : GOLD[4], fade * (1.1 - j / 8) * 0.8);
      }
    }
  }
}

// ---- loose feathers (after the downstroke and the scatter, they sink and settle) -----------------

/** Count of quills still attached to a wing at t (the wing really unfolds and then scatters). */
export function featherCountAt(t) {
  return quillsAt(clamp(t, 0, CLEAR), 1).filter((quill) => quill.attached).length;
}

/** Closed-form loose feathers: thrown off the tips, braked, rocking as they sink, lying flat on the floor. */
export function looseFeathersAt(t, options = {}, project) {
  const time = clamp(t, 0, CLEAR);
  if (time < B2 || typeof project !== "function") return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const feet = resolveWorlds(options).feet;
  const foot = project({ x: feet.x, y: feet.y, z: 0 });
  const out = [];
  for (let i = 0; i < 22; i += 1) {
    const side = i % 2 === 0 ? 1 : -1;
    const spawn = i < 10 ? B2 + 0.03 + rand(seed, i, 201) * 0.1 : SC + rand(seed, i, 203) * 0.35;
    const delay = spawn;
    const age = time - delay;
    const life = randRange(seed, i, 205, 1.2, 1.65);
    if (age < 0 || age > life) continue;
    const len = randRange(seed, i, 207, 8, 11);
    const wid = randRange(seed, i, 209, 2.1, 2.7);
    const x0 = side * SHOULDER_X + side * randRange(seed, i, 211, 20, 30);
    const y0 = -randRange(seed, i, 213, 28, 40);
    const vx = side * randRange(seed, i, 215, 20, 70);
    const vy = randRange(seed, i, 217, 10, 50);
    const drag = 3.4;
    const decay = 1 - Math.exp(-drag * age);
    const sink = randRange(seed, i, 219, 14, 24);
    const ph = randRange(seed, i, 221, 0, TAU);
    const grow = smooth(0.1, 0.6, age);
    const flutterX = Math.sin(age * 3.4 + ph) * randRange(seed, i, 223, 6, 11) * grow * 0.5;
    const x = x0 + vx * (decay / drag) + flutterX;
    let y = y0 + vy * (decay / drag) + sink * age + Math.sin(age * 3.4 + ph) * 4 * grow;
    const landed = y >= -0.5;
    if (landed) y = -0.5;
    const ang = landed ? Math.round(randRange(seed, i, 225, -0.6, 0.6) / Math.PI) * Math.PI : randRange(seed, i, 227, -1.2, 1.2) + Math.sin(age * 3.4 + ph) * 0.6;
    const k = life - age;
    const alpha = Math.min(1, k / 0.45) * Math.min(1, age / 0.06);
    out.push({ i, x: foot.x + x, y: foot.y + y, ang, len, wid, alpha, landed, side });
  }
  return out;
}

// ---- the light column + floor pool ---------------------------------------------------------------

const RAYS = Object.freeze([
  { o: -0.75, w: 0.16, b: 0.8, f: 2.1, ph: 0.4 },
  { o: -0.45, w: 0.12, b: 1.0, f: 2.8, ph: 1.9 },
  { o: -0.15, w: 0.2, b: 0.7, f: 1.6, ph: 3.1 },
  { o: 0.15, w: 0.11, b: 0.95, f: 3.3, ph: 0.9 },
  { o: 0.45, w: 0.18, b: 0.75, f: 2.4, ph: 2.5 },
  { o: 0.75, w: 0.14, b: 0.85, f: 1.9, ph: 4.2 },
]);

export const shaftKAt = (t) => smooth(0, 0.12, t) * (1 - smooth(3.0, 3.75, t));
export const shaftWidthAt = (t) => lerp(0.4, 1, easeOutCubic(clamp(t / 0.6))) * lerp(1, 0.12, easeInCubic(clamp((t - 2.9) / 0.7)));

/** The pour head's normalised descent [0 = top of shaft, 1 = the floor] in the first POUR seconds. */
export const pourAt = (t) => (t < POUR ? 1 - easeInQuad(clamp(t / POUR)) : 0);

function drawShaft(ctx, project, t, seed, feet) {
  const time = clamp(t, 0, CLEAR);
  const k = shaftKAt(time);
  if (k <= 0) return;
  const foot = project({ x: feet.x, y: feet.y, z: 0 });
  const topY = foot.y - TOP_PX;
  const front = foot.y - TOP_PX * pourAt(time);
  const widthScale = shaftWidthAt(time);
  // per-column intensity profile of the shimmering rays
  const profile = new Array(81);
  for (let i = 0; i <= 80; i += 1) {
    const q = (i - 40) / 40;
    let intensity = 0;
    for (const ray of RAYS) {
      const d = (q - ray.o) / ray.w;
      intensity += ray.b * Math.exp(-d * d) * (0.72 + 0.28 * Math.sin(time * ray.f + ray.ph));
    }
    profile[i] = (intensity * 0.6 + 0.35 * Math.max(0, 1 - q * q)) * smooth(1.25, 0.7, Math.abs(q));
  }
  // the shaft: a vertical projected column. It is drawn as a handful of shimmering ray lines plus a sparse
  // dithered edge skirt (a solid dithered band would read as a wall, not as light at this resolution).
  const maxY = Math.round(Math.min(front, foot.y + 1));
  for (let y = Math.ceil(topY); y <= maxY; y += 1) {
    const v = (y - topY) / Math.max(1, foot.y - topY); // 0 at the top, 1 at the floor
    const halfW = lerp(6, 18, v) * widthScale;
    if (halfW < 0.5) continue;
    const head = 0.75 + 0.25 * smooth(topY, foot.y, y);
    for (let x = Math.round(-halfW); x <= Math.round(halfW); x += 1) {
      const q = x / halfW;
      const intensity = profile[Math.round(q * 40) + 40] * k * head;
      if (intensity <= 0.1) continue;
      if (bayerPx(x, y) >= intensity * 0.2) continue;
      px(ctx, foot.x + x, y, GOLD[4], 0.18 + intensity * 0.3);
    }
  }
  // the brightest rays show as fine vertical lines, light running down them
  for (const ray of RAYS) {
    const shimmer = 0.72 + 0.28 * Math.sin(time * ray.f + ray.ph);
    for (let y = Math.floor(topY); y < maxY; y += 1) {
      const v = (y - topY) / Math.max(1, foot.y - topY);
      const halfW = lerp(6, 18, v) * widthScale;
      const pulse = 0.5 + 0.5 * Math.sin(y * 0.13 - time * 11 + ray.ph);
      const intensity = ray.b * k * shimmer * headFactor(v) * (0.2 + 0.8 * pulse);
      if (intensity < 0.18) continue;
      const x = foot.x + ray.o * halfW;
      px(ctx, x, y, intensity > 0.72 ? WHITE : intensity > 0.45 ? GOLD[6] : GOLD[5], Math.min(1, intensity * 1.2));
      if (ray.b > 0.9) {
        px(ctx, x - 1, y, GOLD[5], intensity * 0.4);
        px(ctx, x + 1, y, GOLD[5], intensity * 0.4);
      }
    }
  }
  // the head of the pour
  if (time < POUR + 0.05 && front > topY + 14) {
    glowPx(ctx, foot.x, Math.min(front, foot.y), 14, GOLD[5], 0.65 * k);
    for (let dy = -6; dy <= 0; dy += 1) px(ctx, foot.x, Math.min(front, foot.y) + dy, dy > -3 ? WHITE : GOLD[6], 1 + dy / 7);
  }
  // falling light streaks inside the shaft
  for (let i = 0; i < 22; i += 1) {
    const spawn = 0.05 + rand(seed, i, 231) * 2.85;
    const life = randRange(seed, i, 233, 0.3, 0.5);
    const age = time - spawn;
    if (age < 0 || age > life) continue;
    const u = age / life;
    const q = randRange(seed, i, 235, -0.85, 0.85);
    const y = topY + (foot.y - topY) * Math.pow(u, 1.4);
    const v = (y - topY) / Math.max(1, foot.y - topY);
    const halfW = lerp(6, 18, v) * widthScale;
    px(ctx, foot.x + q * halfW, y, u < 0.4 ? WHITE : GOLD[6], k * (1 - u) * 0.9);
    if (u < 0.5) px(ctx, foot.x + q * halfW, y - 2, GOLD[5], k * (1 - u) * 0.45);
  }
  // dust motes lit where they cross a ray
  for (let i = 0; i < 18; i += 1) {
    const phase = (time * randRange(seed, i, 237, 0.5, 1.1) + rand(seed, i, 239)) % 1;
    const y = topY + (foot.y - topY) * phase;
    const v = (y - topY) / Math.max(1, foot.y - topY);
    const halfW = lerp(6, 18, v) * widthScale;
    const q = randRange(seed, i, 241, -0.9, 0.9) + Math.sin(time * 2 + i) * 0.08;
    const intensity = profile[Math.round(clamp(q, -1, 1) * 40) + 40] * k;
    if (intensity < 0.22) continue;
    px(ctx, foot.x + q * halfW, y, intensity > 0.6 ? WHITE : GOLD[5], Math.min(1, intensity * 1.3) * 0.9);
  }
}

/** A cheap deterministic 4x4 Bayer threshold for the shaft dithering. */
const BAYER4 = Object.freeze([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]);
const bayerPx = (x, y) => (BAYER4[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
/** The light is brighter near the floor than at the top of the shaft. */
const headFactor = (v) => 0.75 + 0.25 * clamp(v);

function drawFloorPool(ctx, project, t, seed, feet) {
  const time = clamp(t, 0, CLEAR);
  const foot = project({ x: feet.x, y: feet.y, z: 0 });
  const k = shaftKAt(time) * smooth(POUR - 0.05, POUR + 0.1, time);
  if (k > 0.02) {
    const width = 18 * shaftWidthAt(time) * 1.25;
    glowPx(ctx, foot.x, foot.y - 2, width * 1.6, GOLD[4], 0.26 * k);
    for (let row = 0; row <= 3; row += 1) {
      for (let x = Math.floor(-width); x <= width; x += 1) {
        const u = Math.hypot(x / width, row / 4);
        if (u >= 1) continue;
        const alpha = k * (row === 0 ? Math.sqrt(1 - u) * 1.2 : (1 - u) * 0.9);
        if (alpha < 0.04) continue;
        px(ctx, foot.x + x, foot.y + row, u < 0.3 ? (row ? GOLD[5] : WHITE) : u < 0.6 ? GOLD[5] : u < 0.85 ? GOLD[4] : GOLD[3], alpha);
      }
    }
  }
  // a ring of light across the floor as the light lands
  const band = (time - POUR) / 0.4;
  if (band > 0 && band < 1) {
    groundRing(ctx, project, feet, { radius: 4 + 32 * easeOutCubic(band), color: band < 0.3 ? WHITE : GOLD[5], alpha: 1.1 - band, thickness: Math.max(1, Math.round(2.5 * (1 - band) + 0.5)) });
  }
  // dust settling on the floor
  const settled = smooth(0.1, 1.2, time) * (1 - smooth(CLEAR - 1.2, CLEAR - 0.4, time));
  if (settled > 0.02) {
    for (let i = 0; i < 14; i += 1) {
      const x = foot.x + randRange(seed, i, 243, -22, 22);
      const y = foot.y + randRange(seed, i, 245, -3, 3);
      px(ctx, x, y, i % 3 ? GOLD[4] : GOLD[5], 0.4 * settled);
    }
  }
  // the last glow fades with the effect (content on the final frame)
  const tail = clamp((time - (CLEAR - 1.1)) / 0.4) * (1 - smooth(CLEAR - 0.12, CLEAR, time));
  if (tail > 0) {
    glowPx(ctx, foot.x, foot.y - 2, 16, GOLD[4], Math.max(0.1, 0.4 * tail));
    for (let i = 0; i < 6; i += 1) px(ctx, foot.x + randRange(seed, i, 247, -10, 10), foot.y - randRange(seed, i, 249, 0, 3), i % 2 ? GOLD[5] : WHITE, Math.max(0.12, 0.5 * tail));
  }
}

function drawHalo(ctx, project, t, feet) {
  const time = clamp(t, 0, CLEAR);
  const form = easeOutCubic(clamp((time - H0) / (H1 - H0)));
  const fade = 1 - smooth(3.35, 3.9, time);
  if (form <= 0 || fade <= 0) return;
  const foot = project({ x: feet.x, y: feet.y, z: 0 });
  const cx = foot.x;
  const cy = foot.y - HALO_PX;
  const white = time >= H1 && time < H1 + 0.06;
  const glint = (time - H1) * 4.2 + Math.PI / 2;
  const n = 96;
  for (let j = 0; j < n; j += 1) {
    const g = (j / n) * TAU;
    const fromFront = Math.abs(((((g - Math.PI / 2 + Math.PI) % TAU) + TAU) % TAU) - Math.PI);
    if (fromFront > form * Math.PI + 0.02) continue;
    const x = cx + Math.cos(g) * HALO_RX * (0.9 + 0.1 * form);
    const y = cy + Math.sin(g) * HALO_RY;
    const near = Math.sin(g) >= 0;
    const dg = Math.abs(((((g - glint + Math.PI) % TAU) + TAU) % TAU) - Math.PI);
    const hot = white || dg < 0.22 || fromFront > form * Math.PI - 0.3;
    if (near) {
      px(ctx, x, y, hot ? WHITE : GOLD[6], fade);
      px(ctx, x, y + 1, hot ? GOLD[6] : GOLD[4], fade);
    } else {
      px(ctx, x, y, hot ? GOLD[6] : GOLD[5], fade * 0.9);
    }
  }
  glowPx(ctx, cx, cy, 20, GOLD[4], 0.4 * fade * form);
  glowPx(ctx, cx, cy + 1, 9, WHITE, 0.2 * fade * form);
  const gx = cx + Math.cos(glint) * HALO_RX;
  const gy = cy + Math.sin(glint) * HALO_RY;
  if (time > H1 && Math.sin(glint) > 0.2) {
    const size = Math.max(1, Math.round(2 + 2 * Math.sin(glint)));
    style(ctx, GOLD[4], 0.35 * fade);
    ctx.fillRect(Math.round(gx) - size, Math.round(gy), 1, 1);
    ctx.fillRect(Math.round(gx) + size, Math.round(gy), 1, 1);
    ctx.fillRect(Math.round(gx), Math.round(gy) - size, 1, 1);
    ctx.fillRect(Math.round(gx), Math.round(gy) + size, 1, 1);
    px(ctx, gx, gy, GOLD[6], 0.8 * fade);
  }
  if (time >= H1 && time < H1 + 0.3) {
    const size = Math.max(1, Math.round(7 * (1 - (time - H1) / 0.3)));
    style(ctx, GOLD[5], 0.6 * fade);
    // The halo centre is projected from a world point and stays fractional; the four 1-px ticks use direct
    // fillRect calls, so round the centre once here to keep every fill on the integer design grid.
    const tickX = Math.round(cx);
    const tickY = Math.round(cy + HALO_RY);
    ctx.fillRect(tickX - size, tickY, 1, 1);
    ctx.fillRect(tickX + size, tickY, 1, 1);
    ctx.fillRect(tickX, tickY - size, 1, 1);
    ctx.fillRect(tickX, tickY + size, 1, 1);
    px(ctx, tickX, tickY, WHITE, 0.9 * fade);
  }
}

/** Rising motes: gold dust lifts inside the shaft and off the halo when it melts. */
function drawMotes(ctx, project, t, seed, feet) {
  const time = clamp(t, 0, CLEAR);
  const foot = project({ x: feet.x, y: feet.y, z: 0 });
  const shaftK = shaftKAt(time);
  if (shaftK > 0.05) {
    for (let i = 0; i < 16; i += 1) {
      const phase = (time * randRange(seed, i, 251, 0.3, 0.8) + rand(seed, i, 253)) % 1;
      const x = foot.x + randRange(seed, i, 255, -18, 18) + Math.sin(time * 2 + i) * 3;
      const y = foot.y - phase * 70;
      px(ctx, x, y, phase < 0.4 ? WHITE : GOLD[5], (1 - phase) * shaftK * 0.9);
    }
  }
  if (time > 3.3 && time < 4.6) {
    const k = smooth(3.3, 3.5, time) * (1 - smooth(4.3, 4.6, time));
    for (let i = 0; i < 12; i += 1) {
      const phase = (time * 0.5 + rand(seed, i, 257)) % 1;
      const g = rand(seed, i, 259) * TAU;
      const x = foot.x + Math.cos(g) * HALO_RX + Math.sin(time * 3 + i) * 4;
      const y = foot.y - HALO_PX + Math.sin(g) * HALO_RY - phase * 44;
      px(ctx, x, y, phase < 0.35 ? WHITE : GOLD[5], (1 - phase) * k * 0.85);
    }
  }
}

// ---- target anchors ------------------------------------------------------------------------------

export function resolveWorlds(options = {}) {
  const fallbackFeet = { x: 82, y: -30, z: 0 };
  const feet = anchorOf(options.resolveAnchor, "target", "feet", SNAPSHOT_T, fallbackFeet);
  return { feet };
}

/** Takeover window: the rebuild owns the target sprite from 0 until RESTORE_T, then the host sprite is back. */
export const takeoverActiveAt = (t) => clamp(t, 0, CLEAR) < RESTORE_T;

// ---- drawing: the rebuilding body (replaceActor during the rebuild only) --------------------------

function drawRebuildingBody(ctx, project, t, model, feetWorld) {
  // the replacement item has to paint the character's own shadow: the host stops drawing the sprite
  const foot = project({ x: feetWorld.x, y: feetWorld.y, z: 0 });
  ellipseFill(ctx, foot.x, foot.y, 8, 4, "#04070b", 0.5);
  ellipseFill(ctx, foot.x, foot.y, 5, 2, "#04070b", 0.3);
  const time = clamp(t, 0, CLEAR);
  const climbRow = climbRowFrom(model, time);
  for (const point of model.pixels) {
    px(ctx, point.x, point.y, rebuildColor(point.color, point.y, time, climbRow), 1);
  }
  // the outline catches the light where the glow has been
  const outRing = model.out;
  if (time < CL1) {
    for (const point of outRing) {
      const d = point.y - climbRow;
      if (d < -0.5 || d > 12) continue;
      px(ctx, point.x, point.y, d < 1 ? WHITE : d < 5 ? GOLD[5] : GOLD[4], d < 1 ? 1 : Math.max(0.2, 1.1 - d / 12));
    }
    if (time > CL0) {
      const cx = model.bounds.minX + model.bounds.width / 2;
      glowPx(ctx, cx, climbRow, 26, GOLD[4], 0.45);
      glowPx(ctx, cx, climbRow, 8, WHITE, 0.3);
    }
    return;
  }
  // the hero frame: the body flashes white, then cools back to itself
  const u = time - CL1;
  if (u < 0.25) {
    for (const point of outRing) px(ctx, point.x, point.y, u < 0.08 ? WHITE : GOLD[5], Math.max(0, 1 - u / 0.25));
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet } = resolveWorlds(options);
  const snapshot = snapshotOf(options);
  const model = snapshot.pixels.length ? snapshot : null;
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [];

  // ---- ground layer: the pool of light / landing line / band / settling dust -----------------------
  items.push({
    id: "resurrection-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFloorPool(ctx, project, time, seed, feet);
    },
  });

  // ---- the rebuild takeover: only until RESTORE_T, then the host draws the original sprite again ----
  if (model && takeoverActiveAt(time)) {
    items.push({
      id: "resurrection-body",
      layer: "world",
      replaceActor: "target",
      draw(ctx, project) {
        drawRebuildingBody(ctx, project, time, model, feet);
      },
    });
  }

  // ---- the light column (world item behind the body: it is the light the character is raised from) --
  items.push({
    id: "resurrection-shaft",
    layer: "world",
    // a little behind the target's depth slot so the re-formed body reads in front of the light
    groundPoint: { x: feet.x, y: feet.y - 24 },
    draw(ctx, project) {
      drawShaft(ctx, project, time, seed, feet);
    },
  });

  // ---- the two wings: mirror-symmetric world items -----------------------------------------------
  items.push({
    id: "resurrection-wing-left",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      drawWing(ctx, project, time, feet, -1);
    },
  });
  items.push({
    id: "resurrection-wing-right",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      drawWing(ctx, project, time, feet, 1);
    },
  });

  // ---- the halo (billboard ring 47 px above the feet) --------------------------------------------
  items.push({
    id: "resurrection-halo",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      drawHalo(ctx, project, time, feet);
    },
  });

  // ---- loose feathers + rising motes (world content, sorted by the host) ---------------------------
  items.push({
    id: "resurrection-feathers",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      for (const feather of looseFeathersAt(time, { seed }, project)) {
        drawFeather(ctx, feather.x - (Math.cos(feather.ang) * feather.len) / 2, feather.y - (Math.sin(feather.ang) * feather.len) / 2, feather.ang, feather.len, feather.wid, WING, feather.alpha, feather.side, 0);
        if (!feather.landed) glowPx(ctx, feather.x, feather.y, 4 + feather.len * 0.4, GOLD[4], 0.16 * feather.alpha);
      }
      drawMotes(ctx, project, time, seed, feet);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx holy/resurrection, MIT) for the horizontal reference canvas. */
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

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    pour: POUR,
    climb0: CL0,
    climb1: CL1,
    wings0: W0,
    halo0: H0,
    halo1: H1,
    beat0: B0,
    beat1: B1,
    beat2: B2,
    beat3: B3,
    scatter: SC,
    gone: GONE,
    restore: RESTORE_T,
    snapshotTime: SNAPSHOT_T,
    topPx: TOP_PX,
    haloPx: HALO_PX,
    haloRx: HALO_RX,
    haloRy: HALO_RY,
  }),
  snapshotTime: SNAPSHOT_T,
  snapshotOf,
  rebuildColor,
  climbRowAt,
  rebuildStatsAt,
  takeoverActiveAt,
  beat,
  quillsAt,
  quillScatterAt,
  looseFeathersAt,
  shaftKAt,
  shaftWidthAt,
  pourAt,
  resolveWorlds,
  /** Number of attached quills per wing at t (the wing really unfolds and then scatters). */
  attachedQuillCountAt(t) {
    return quillsAt(clamp(t, 0, CLEAR), 1).filter((quill) => quill.attached).length;
  },
  /** The halo's phase: form progress and fade (used to assert the halo appears/closes and melts). */
  haloAt(t) {
    const time = clamp(t, 0, CLEAR);
    return {
      form: easeOutCubic(clamp((time - H0) / (H1 - H0))),
      fade: 1 - smooth(3.35, 3.9, time),
      centerLiftPx: HALO_PX,
      rx: HALO_RX,
      ry: HALO_RY,
      active: time >= H0 && time < 3.9,
    };
  },
});